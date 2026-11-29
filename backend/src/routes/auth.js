import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { createSession, setSessionCookie, clearSessionCookie, requireAuth } from '../auth.js';
import { round } from '../amm.js';
import { captchaHandlers } from '../captcha.js';
import { transaction } from '../db.js';

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
export const MAX_DISPLAY_NAME = 30;
export const MAX_BIO = 160;

// Trim, collapse whitespace runs (bio keeps nothing fancier than single spaces), empty → null.
const clean = (s) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t || null;
};

export function authRoutes(db) {
  const r = Router();
  const captcha = captchaHandlers(db);
  r.post('/captcha', captcha.issue);

  r.post('/register', captcha.verify, (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-20 letters, numbers or underscores' });
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 72) {
      return res.status(400).json({ error: 'Password must be 6-72 characters' });
    }
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
      return res.status(409).json({ error: 'That username is taken' });
    }
    const hash = bcrypt.hashSync(password, 10);
    const account = transaction(db, () => {
      const row = db.prepare(`
        INSERT INTO users (username, password_hash, aura, starting_aura) VALUES (?, ?, ?, ?)
        ON CONFLICT(username) DO NOTHING RETURNING id`).get(username, hash, config.startingAura, config.startingAura);
      if (!row) return null;
      return { session: createSession(db, row.id), user: publicUser(db, row.id) };
    });
    if (!account) return res.status(409).json({ error: 'That username is taken' });
    setSessionCookie(res, account.session);
    res.status(201).json({ user: account.user });
  });

  r.post('/login', (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username and password are required' });
    }
    const user = db.prepare('SELECT id, password_hash FROM users WHERE username = ?').get(username);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Wrong username or password' });
    }
    setSessionCookie(res, createSession(db, user.id));
    res.json({ user: publicUser(db, user.id) });
  });

  r.post('/logout', (req, res) => {
    if (req.sessionToken) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.sessionToken);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  r.get('/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(db, req.user.id) });
  });

  // Edit your profile. Send only the fields you want to change:
  // { username?, displayName?, bio? } (displayName/bio: empty string or null clears them).
  r.patch('/me', requireAuth, (req, res) => {
    const body = req.body ?? {};
    const changes = {};
    if ('username' in body) {
      const { username } = body;
      if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
        return res.status(400).json({ error: 'Username must be 3-20 letters, numbers or underscores' });
      }
      const taken = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
      if (taken && taken.id !== req.user.id) return res.status(409).json({ error: 'That username is taken' });
      changes.username = username;
    }
    for (const [key, col, max, label] of [
      ['displayName', 'display_name', MAX_DISPLAY_NAME, 'Display name'],
      ['bio', 'bio', MAX_BIO, 'Bio'],
    ]) {
      if (!(key in body)) continue;
      const v = body[key];
      if (v !== null && typeof v !== 'string') return res.status(400).json({ error: `${label} must be text` });
      const c = v === null ? null : clean(v);
      if (c && c.length > max) return res.status(400).json({ error: `${label} can be at most ${max} characters` });
      changes[col] = c;
    }
    const cols = Object.keys(changes);
    if (cols.length) {
      db.prepare(`UPDATE users SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(
        ...cols.map((c) => changes[c]),
        req.user.id,
      );
    }
    res.json({ user: publicUser(db, req.user.id) });
  });

  // Change your password. Signs out your other sessions; this one stays logged in.
  r.post('/password', requireAuth, (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Current and new password are required' });
    }
    const { password_hash } = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!bcrypt.compareSync(currentPassword, password_hash)) {
      return res.status(403).json({ error: 'Your current password is wrong' });
    }
    if (newPassword.length < 6 || newPassword.length > 72) {
      return res.status(400).json({ error: 'Password must be 6-72 characters' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(newPassword, 10), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, req.sessionToken ?? '');
    res.json({ ok: true });
  });

  return r;
}

function publicUser(db, id) {
  const u = db.prepare('SELECT id, username, display_name, bio, aura, created_at FROM users WHERE id = ?').get(id);
  const { display_name, ...rest } = u;
  return { ...rest, displayName: display_name, aura: round(u.aura, 2) };
}
