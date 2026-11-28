import { Router } from 'express';
import { requireAuth } from '../auth.js';
import { drawQuestions, scoreAnswers, titleFor } from '../brainrotQuiz.js';
import { memeAge } from '../memeAge.js';

// Game layer: Brainrot Test, XP and levels, daily reward with streak, daily quests and a
// friends leaderboard. Everything here is additive: it creates its own tables and derives XP
// and quest progress from existing activity (trades, reactions, messages) without changing
// any other route.

const GAME_SCHEMA = `
CREATE TABLE IF NOT EXISTS quiz_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  score      INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  xp         INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_quiz_user ON quiz_attempts(user_id, created_at);

CREATE TABLE IF NOT EXISTS daily_claims (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT    NOT NULL, -- YYYY-MM-DD (UTC)
  streak     INTEGER NOT NULL,
  xp         INTEGER NOT NULL,
  aura       REAL    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS quest_claims (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT    NOT NULL,
  quest_id   TEXT    NOT NULL,
  xp         INTEGER NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day, quest_id)
);
`;

// XP for actions that already exist elsewhere in the app.
export const XP = { trade: 10, reaction: 2, message: 3 };

// Level n needs 50·n·(n−1) XP in total: L2 = 100, L3 = 300, L4 = 600, L5 = 1000…
export function levelFor(xp) {
  const level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * xp) / 100)) / 2));
  const floor = 50 * level * (level - 1);
  const next = 50 * (level + 1) * level;
  return { level, levelXp: xp - floor, levelSize: next - floor, nextLevelAt: next };
}

// Daily quests. Progress is counted from today's activity (UTC).
const QUESTS = {
  quiz: { title: 'Take the Brainrot Test', target: 1, xp: 30 },
  trade3: { title: 'Make 3 trades', target: 3, xp: 40 },
  penny: { title: 'Buy a meme priced under 10 aura', target: 1, xp: 25 },
  react2: { title: "React to 2 friends' trades", target: 2, xp: 30 },
  message: { title: 'Roast or toast a friend', target: 1, xp: 20 },
  sell: { title: 'Sell some shares', target: 1, xp: 25 },
  whale: { title: 'Spend 5,000+ aura in one buy', target: 1, xp: 50 },
  diversify: { title: 'Hold 5 different memes', target: 5, xp: 40 },
};
const ROTATING = Object.keys(QUESTS).filter((id) => id !== 'quiz');

const today = () => new Date().toISOString().slice(0, 10);
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

// The Brainrot Test is always on the list, plus two quests picked by the date.
export function questIdsFor(day) {
  const seed = [...day].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const first = ROTATING[seed % ROTATING.length];
  const rest = ROTATING.filter((id) => id !== first);
  const second = rest[(seed >>> 3) % rest.length];
  return ['quiz', first, second];
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function gameRoutes(db) {
  db.exec(GAME_SCHEMA);
  const r = Router();
  r.use('/game', requireAuth);

  const findUser = db.prepare('SELECT id, username FROM users WHERE username = ?');
  const friendship = db.prepare(`SELECT 1 FROM friendships WHERE status = 'accepted'
    AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))`);
  const friendIds = (me) =>
    db
      .prepare(`SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS id
        FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)`)
      .all(me, me, me)
      .map((row) => row.id);

  const xpRow = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM trades    WHERE user_id = ?)      AS trades,
      (SELECT COUNT(*) FROM reactions WHERE user_id = ?)      AS reactions,
      (SELECT COUNT(*) FROM messages  WHERE from_user_id = ?) AS messages,
      (SELECT COALESCE(SUM(xp), 0) FROM quiz_attempts WHERE user_id = ?) AS quiz_xp,
      (SELECT COALESCE(SUM(xp), 0) FROM daily_claims  WHERE user_id = ?) AS daily_xp,
      (SELECT COALESCE(SUM(xp), 0) FROM quest_claims  WHERE user_id = ?) AS quest_xp`);
  const lastClaim = db.prepare('SELECT day, streak FROM daily_claims WHERE user_id = ? ORDER BY day DESC LIMIT 1');
  const quizStats = db.prepare(`SELECT MAX(score) AS best,
      (SELECT score FROM quiz_attempts WHERE user_id = ? ORDER BY id DESC LIMIT 1) AS last,
      (SELECT COUNT(*) FROM quiz_attempts WHERE user_id = ? AND date(created_at) = date('now')) AS today,
      COUNT(*) AS attempts
    FROM quiz_attempts WHERE user_id = ?`);

  function profileOf(userId, username) {
    const x = xpRow.get(userId, userId, userId, userId, userId, userId);
    const xp = x.trades * XP.trade + x.reactions * XP.reaction + x.messages * XP.message + x.quiz_xp + x.daily_xp + x.quest_xp;
    const claim = lastClaim.get(userId);
    const claimedToday = claim?.day === today();
    const streak = claim && (claimedToday || claim.day === yesterday()) ? claim.streak : 0;
    const q = quizStats.get(userId, userId, userId);
    return {
      username,
      xp,
      ...levelFor(xp),
      streak,
      claimedToday,
      brainrot: q.attempts
        ? { best: q.best, last: q.last, attempts: q.attempts, takenToday: q.today > 0, ...titleFor(q.best) }
        : null,
      breakdown: { trades: x.trades, reactions: x.reactions, messages: x.messages, quizXp: x.quiz_xp, dailyXp: x.daily_xp, questXp: x.quest_xp },
      age: ageSummary(userId),
    };
  }

  // Meme Age (see memeAge.js): a just-for-fun stat.
  function ageSummary(userId) {
    const a = memeAge(db, userId);
    return { years: a.years, returnPct: a.returnPct };
  }

  // ---------- profile ----------

  // XP, level, streak and best Brainrot score. ?user=username for a friend (defaults to you).
  r.get('/game/profile', (req, res) => {
    const me = req.user.id;
    if (typeof req.query.user === 'string' && req.query.user.toLowerCase() !== req.user.username.toLowerCase()) {
      const other = findUser.get(req.query.user);
      if (!other) throw new HttpError(404, 'No user with that username');
      if (!friendship.get(me, other.id, other.id, me)) throw new HttpError(403, 'You can only see friends’ game profiles');
      return res.json({ profile: profileOf(other.id, other.username) });
    }
    res.json({ profile: profileOf(me, req.user.username) });
  });

  // ---------- Meme Age ----------

  // How good a trader you are, as an age: years, trading return, per-holding gains and today's top risers.
  r.get('/game/age', (req, res) => {
    res.json({ age: memeAge(db, req.user.id) });
  });

  // ---------- Brainrot Test ----------

  r.get('/game/quiz', (_req, res) => {
    res.json({ questions: drawQuestions() });
  });

  // Body: { answers: { questionId: optionIndex } }. The first test each day earns XP.
  r.post('/game/quiz', (req, res) => {
    const me = req.user.id;
    const score = scoreAnswers(req.body?.answers);
    if (score == null) throw new HttpError(400, 'Answer at least 8 questions with valid options');
    const first = quizStats.get(me, me, me).today === 0;
    const xp = first ? 20 + Math.round(score / 5) : 0;
    const before = profileOf(me, req.user.username);
    db.prepare('INSERT INTO quiz_attempts (user_id, score, xp) VALUES (?, ?, ?)').run(me, score, xp);
    const after = profileOf(me, req.user.username);
    res.status(201).json({
      result: { score, ...titleFor(score), xpEarned: xp, best: after.brainrot.best, newBest: score > (before.brainrot?.best ?? -1) },
      profile: after,
      leveledUp: after.level > before.level,
    });
  });

  // ---------- daily reward + streak ----------

  // Once per UTC day. Streak continues if you claimed yesterday.
  // Reward: 25 XP + 5 per extra streak day (up to +50), and 1,000 aura per streak day (up to 7,000).
  r.post('/game/daily', (req, res) => {
    const me = req.user.id;
    const claim = lastClaim.get(me);
    if (claim?.day === today()) throw new HttpError(409, 'Already claimed today. Come back tomorrow.');
    const streak = claim?.day === yesterday() ? claim.streak + 1 : 1;
    const xp = 25 + 5 * Math.min(streak - 1, 10);
    const aura = 250 * Math.min(streak, 7); // 0.25% of a starting balance a day, up to 1.75% on a week streak
    const before = profileOf(me, req.user.username);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT INTO daily_claims (user_id, day, streak, xp, aura) VALUES (?, ?, ?, ?, ?)').run(me, today(), streak, xp, aura);
      db.prepare('UPDATE users SET aura = aura + ? WHERE id = ?').run(aura, me);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const after = profileOf(me, req.user.username);
    const { aura: balance } = db.prepare('SELECT aura FROM users WHERE id = ?').get(me);
    res.json({ reward: { streak, xp, aura }, aura: Math.round(balance * 100) / 100, profile: after, leveledUp: after.level > before.level });
  });

  // ---------- daily quests ----------

  const progressQueries = {
    quiz: db.prepare("SELECT COUNT(*) AS n FROM quiz_attempts WHERE user_id = ? AND date(created_at) = date('now')"),
    trade3: db.prepare("SELECT COUNT(*) AS n FROM trades WHERE user_id = ? AND date(created_at) = date('now')"),
    penny: db.prepare("SELECT COUNT(*) AS n FROM trades WHERE user_id = ? AND side = 'buy' AND price_per_share < 10 AND date(created_at) = date('now')"),
    react2: db.prepare("SELECT COUNT(*) AS n FROM reactions WHERE user_id = ? AND date(created_at) = date('now')"),
    message: db.prepare("SELECT COUNT(*) AS n FROM messages WHERE from_user_id = ? AND date(created_at) = date('now')"),
    sell: db.prepare("SELECT COUNT(*) AS n FROM trades WHERE user_id = ? AND side = 'sell' AND date(created_at) = date('now')"),
    whale: db.prepare("SELECT COUNT(*) AS n FROM trades WHERE user_id = ? AND side = 'buy' AND aura_amount >= 5000 AND date(created_at) = date('now')"),
    diversify: db.prepare('SELECT COUNT(*) AS n FROM holdings WHERE user_id = ? AND shares > 0'),
  };
  const claimedQuest = db.prepare('SELECT 1 FROM quest_claims WHERE user_id = ? AND day = ? AND quest_id = ?');

  function questsFor(userId) {
    const day = today();
    return questIdsFor(day).map((id) => {
      const q = QUESTS[id];
      const progress = Math.min(q.target, progressQueries[id].get(userId).n);
      return { id, title: q.title, target: q.target, progress, xp: q.xp, done: progress >= q.target, claimed: Boolean(claimedQuest.get(userId, day, id)) };
    });
  }

  r.get('/game/quests', (req, res) => {
    res.json({ day: today(), quests: questsFor(req.user.id) });
  });

  r.post('/game/quests/:id/claim', (req, res) => {
    const me = req.user.id;
    const quest = questsFor(me).find((q) => q.id === req.params.id);
    if (!quest) throw new HttpError(404, "That quest isn't on today's list");
    if (quest.claimed) throw new HttpError(409, 'Already claimed');
    if (!quest.done) throw new HttpError(400, `Not done yet: ${quest.progress}/${quest.target}`);
    const before = profileOf(me, req.user.username);
    db.prepare('INSERT INTO quest_claims (user_id, day, quest_id, xp) VALUES (?, ?, ?, ?)').run(me, today(), quest.id, quest.xp);
    const after = profileOf(me, req.user.username);
    res.json({ quests: questsFor(me), xpEarned: quest.xp, profile: after, leveledUp: after.level > before.level });
  });

  // ---------- leaderboard ----------

  // You and your friends with XP, level, streak and best Brainrot score (highest XP first).
  r.get('/game/leaderboard', (req, res) => {
    const me = req.user.id;
    const nameOf = db.prepare('SELECT username FROM users WHERE id = ?');
    const players = [me, ...friendIds(me)].map((id) => {
      const p = profileOf(id, nameOf.get(id).username);
      return { id, username: p.username, isMe: id === me, xp: p.xp, level: p.level, streak: p.streak, brainrotBest: p.brainrot?.best ?? null, brainrotTitle: p.brainrot?.title ?? null };
    });
    players.sort((a, b) => b.xp - a.xp);
    res.json({ leaderboard: players });
  });

  return r;
}
