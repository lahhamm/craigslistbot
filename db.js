const path = require('path');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data.sqlite');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS seen_listings (
    id TEXT PRIMARY KEY,
    seen_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS feed_health (
    url TEXT PRIMARY KEY,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    skip_until TEXT
  )
`);

const hasSeenStmt = db.prepare('SELECT 1 FROM seen_listings WHERE id = ?');
const markSeenStmt = db.prepare('INSERT OR IGNORE INTO seen_listings (id) VALUES (?)');

const getFeedHealthStmt = db.prepare('SELECT * FROM feed_health WHERE url = ?');
const upsertFeedHealthStmt = db.prepare(`
  INSERT INTO feed_health (url, consecutive_failures, skip_until)
  VALUES (@url, @consecutiveFailures, @skipUntil)
  ON CONFLICT(url) DO UPDATE SET
    consecutive_failures = excluded.consecutive_failures,
    skip_until = excluded.skip_until
`);

function hasSeen(id) {
  return !!hasSeenStmt.get(id);
}

function markSeen(id) {
  markSeenStmt.run(id);
}

function getFeedHealth(url) {
  return getFeedHealthStmt.get(url) || { url, consecutive_failures: 0, skip_until: null };
}

function recordFeedFailure(url, consecutiveFailures, skipUntil) {
  upsertFeedHealthStmt.run({ url, consecutiveFailures, skipUntil });
}

function recordFeedSuccess(url) {
  upsertFeedHealthStmt.run({ url, consecutiveFailures: 0, skipUntil: null });
}

module.exports = {
  db,
  hasSeen,
  markSeen,
  getFeedHealth,
  recordFeedFailure,
  recordFeedSuccess,
};
