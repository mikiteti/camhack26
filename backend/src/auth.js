import crypto from 'node:crypto';
import { config } from './config.js';

// Sessions are random tokens stored in the `sessions` table and sent to the
// browser as an httpOnly cookie, so the frontend never touches them directly.

export function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + config.sessionDays * 24 * 60 * 60 * 1000);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expires.toISOString(),
  );
  return { token, expires };
}

export function setSessionCookie(res, { token, expires }) {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    expires,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(config.cookieName, { path: '/' });
}

// Attaches req.user if a valid session cookie is present. Never blocks.
export function loadUser(db) {
  const findSession = db.prepare(`
    SELECT u.id, u.username, u.aura, u.created_at, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ?`);
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token = ?');

  return (req, _res, next) => {
    const token = req.cookies?.[config.cookieName];
    if (token) {
      const row = findSession.get(token);
      if (row && new Date(row.expires_at) > new Date()) {
        req.user = { id: row.id, username: row.username, aura: row.aura, created_at: row.created_at };
        req.sessionToken = token;
      } else if (row) {
        deleteSession.run(token);
      }
    }
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'You need to be logged in' });
  next();
}
