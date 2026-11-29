import { createHash, createHmac, randomBytes } from 'node:crypto';

// Tests of unrelated features can seed a challenge with a known answer. The
// registration endpoint still performs its normal checks and consumes it.
export function captchaFixture(db, { session = randomBytes(32).toString('hex'), expiresAt = Date.now() + 300_000 } = {}) {
  const id = randomBytes(32).toString('hex');
  const answer = 'ACDEFG';
  const sessionHash = createHash('sha256').update(session).digest('hex');
  const answerHash = createHmac('sha256', Buffer.from(session, 'hex')).update(`${id}:${answer}`).digest('hex');
  db.prepare(`
    INSERT INTO captcha_challenges (session_hash, id, answer_hash, expires_ms) VALUES (?, ?, ?, ?)
    ON CONFLICT(session_hash) DO UPDATE SET id = excluded.id, answer_hash = excluded.answer_hash, expires_ms = excluded.expires_ms
  `).run(sessionHash, id, answerHash, expiresAt);
  return { cookie: `aura_captcha=${session}`, captchaId: id, captchaAnswer: answer };
}

export function captchaRequest(db, body, cookie = '') {
  const challenge = captchaFixture(db);
  return {
    body: { ...body, captchaId: challenge.captchaId, captchaAnswer: challenge.captchaAnswer },
    cookie: cookie ? `${cookie}; ${challenge.cookie}` : challenge.cookie,
  };
}
