import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { createSession, setSessionCookie, clearSessionCookie, requireAuth } from '../auth.js';
import { round } from '../amm.js';

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

export function authRoutes(db) {
  const r = Router();

  r.post('/register', (req, res) => {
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
    const { lastInsertRowid } = db
      .prepare('INSERT INTO users (username, password_hash, aura, starting_aura) VALUES (?, ?, ?, ?)')
      .run(username, hash, config.startingAura, config.startingAura);
    const userId = Number(lastInsertRowid);
    setSessionCookie(res, createSession(db, userId));
    res.status(201).json({ user: publicUser(db, userId) });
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

  return r;
}

function publicUser(db, id) {
  const u = db.prepare('SELECT id, username, aura, created_at FROM users WHERE id = ?').get(id);
  return { ...u, aura: round(u.aura, 2) };
}
