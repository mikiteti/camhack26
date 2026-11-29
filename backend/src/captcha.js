import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { CAPTCHA_ALPHABET, captchaPng, captchaWav } from './captchaMedia.js';

export const CAPTCHA_COOKIE = 'aura_captcha';
export const CAPTCHA_TTL_MS = 300_000;
const COOKIE_PATH = '/api/auth';
const TOKEN = /^[a-f0-9]{64}$/;

const digest = (value) => createHash('sha256').update(value).digest('hex');
// The cookie is the 256-bit HMAC key. SQLite holds only its digest, so the
// database alone cannot be used to brute-force the short answer.
const answerHash = (session, id, answer) => createHmac('sha256', Buffer.from(session, 'hex'))
  .update(`${id}:${answer}`).digest('hex');

function sessionOf(req) {
  const cookie = req.cookies?.[CAPTCHA_COOKIE];
  return typeof cookie === 'string' && TOKEN.test(cookie) ? cookie : null;
}

export function captchaHandlers(db) {
  const charge = db.prepare(`
    INSERT INTO captcha_rate_limits (scope, client, count, reset_ms) VALUES (?, ?, 1, ?)
    ON CONFLICT (scope, client) DO UPDATE SET
      count = CASE WHEN reset_ms <= ? THEN 1 ELSE count + 1 END,
      reset_ms = CASE WHEN reset_ms <= ? THEN excluded.reset_ms ELSE reset_ms END
    WHERE reset_ms <= ? OR count < ?
    RETURNING count`);
  const rateWindow = db.prepare('SELECT reset_ms FROM captcha_rate_limits WHERE scope = ? AND client = ?');
  const save = db.prepare(`
    INSERT INTO captcha_challenges (session_hash, id, answer_hash, expires_ms) VALUES (?, ?, ?, ?)
    ON CONFLICT (session_hash) DO UPDATE SET
      id = excluded.id, answer_hash = excluded.answer_hash, expires_ms = excluded.expires_ms`);
  const consume = db.prepare(`
    DELETE FROM captcha_challenges WHERE session_hash = ? AND id = ?
    RETURNING answer_hash, expires_ms`);

  function allow(req, res, scope, limit, now) {
    // Honor forwarded addresses only when the backend is behind the trusted ingress.
    const address = (config.captchaTrustProxy ? req.ip : req.socket.remoteAddress) ?? 'unknown';
    const client = digest(address.replace(/^::ffff:/, ''));
    const end = now + config.captchaWindowSeconds * 1000;
    if (charge.get(scope, client, end, now, now, now, limit)) return true;
    const retryAt = rateWindow.get(scope, client)?.reset_ms ?? now;
    const retry = Math.max(1, Math.ceil((retryAt - now) / 1000));
    res.set('Retry-After', String(retry)).status(429).json({ error: 'Too many attempts. Please wait before trying again.' });
    return false;
  }

  async function issue(req, res) {
    res.set('Cache-Control', 'no-store');
    if (!allow(req, res, 'generate', config.captchaGenerationLimit, Date.now())) return;
    const session = sessionOf(req) ?? randomBytes(32).toString('hex');
    const id = randomBytes(32).toString('hex');
    const code = Array.from({ length: 6 }, () => CAPTCHA_ALPHABET[randomInt(CAPTCHA_ALPHABET.length)]).join('');
    save.run(digest(session), id, answerHash(session, id, code), Date.now() + CAPTCHA_TTL_MS);
    const audio = req.body?.format === 'audio';
    const challenge = audio ? captchaWav(code) : await captchaPng(code);
    res.cookie(CAPTCHA_COOKIE, session, {
      httpOnly: true, secure: config.cookieSecure, sameSite: 'strict', path: COOKIE_PATH, maxAge: CAPTCHA_TTL_MS,
    });
    const key = audio ? 'audio' : 'image';
    res.json({ id, [key]: challenge.toString('base64') });
  }

  function verify(req, res, next) {
    const now = Date.now();
    if (!allow(req, res, 'verify', config.captchaVerificationLimit, now)) return;
    const session = sessionOf(req);
    const { captchaId, captchaAnswer } = req.body ?? {};
    // DELETE ... RETURNING claims the challenge once, including when the answer is wrong.
    const challenge = session && typeof captchaId === 'string' && TOKEN.test(captchaId)
      ? consume.get(digest(session), captchaId)
      : null;
    const answer = typeof captchaAnswer === 'string' && /^[a-z0-9]{6}$/i.test(captchaAnswer.trim())
      ? captchaAnswer.trim().toUpperCase()
      : '';
    if (!challenge || challenge.expires_ms <= Date.now() || !answer ||
        !timingSafeEqual(Buffer.from(challenge.answer_hash, 'hex'), Buffer.from(answerHash(session, captchaId, answer), 'hex'))) {
      return res.status(400).json({ field: 'captcha', error: 'The code is incorrect or expired. Try a new code.' });
    }
    if (allow(req, res, 'register', config.captchaRegistrationLimit, now)) next();
  }

  return { issue, verify };
}

export function startCaptchaCleanup(db) {
  const challenges = db.prepare('DELETE FROM captcha_challenges WHERE expires_ms <= ?');
  const limits = db.prepare('DELETE FROM captcha_rate_limits WHERE reset_ms <= ?');
  const sweep = () => {
    const now = Date.now();
    challenges.run(now);
    limits.run(now);
  };
  sweep();
  const timer = setInterval(sweep, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
