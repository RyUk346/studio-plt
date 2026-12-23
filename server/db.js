import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import Database from "better-sqlite3";
import { ACCOUNT_SCHEMA, createAccountStore } from "./accountStore.js";

const PROJECT_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// On the VPS set DB_PATH to somewhere outside the project folder (for example
// /var/lib/studio-plt/studio-plt.sqlite) so a redeploy can never overwrite it.
export const DEFAULT_DB_PATH = path.join(PROJECT_ROOT, "data", "studio-plt.sqlite");

// Older leaderboard uploads are kept so the last one can be undone.
const UPLOADS_KEPT = 10;

const DEFAULT_SETTINGS = {
  heading: "Leaderboard",
  subheading: "Member Milestones",
  gold: 100,
  silver: 50,
  bronze: 25,
};

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS leaderboard_uploads (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    filename     TEXT NOT NULL,
    uploaded_at  INTEGER NOT NULL,
    member_count INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS leaderboard_entries (
    id         INTEGER PRIMARY KEY,
    upload_id  INTEGER NOT NULL REFERENCES leaderboard_uploads(id) ON DELETE CASCADE,
    first_name TEXT NOT NULL,
    last_name  TEXT NOT NULL,
    visits     INTEGER NOT NULL CHECK (visits > 0)
  );
  CREATE INDEX IF NOT EXISTS idx_entries_upload ON leaderboard_entries(upload_id);
  CREATE TABLE IF NOT EXISTS routine_classes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    day_of_week TEXT NOT NULL,
    class_name  TEXT NOT NULL,
    instructor  TEXT NOT NULL,
    start_time  TEXT NOT NULL,
    duration    INTEGER NOT NULL CHECK (duration > 0)
  );
  CREATE TABLE IF NOT EXISTS messages (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    text    TEXT NOT NULL,
    from_ms INTEGER NOT NULL,
    to_ms   INTEGER NOT NULL,
    options TEXT NOT NULL DEFAULT '{}',
    scans   INTEGER NOT NULL DEFAULT 0
  );
`;

export function openDatabase(dbPath = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA + ACCOUNT_SCHEMA);
  addMissingColumns(db);
  return createStore(db);
}

// For databases made before messages had styles.
function addMissingColumns(db) {
  const existing = db.pragma("table_info(messages)").map((column) => column.name);
  if (!existing.includes("options")) {
    db.exec("ALTER TABLE messages ADD COLUMN options TEXT NOT NULL DEFAULT '{}'");
  }
  if (!existing.includes("scans")) {
    db.exec("ALTER TABLE messages ADD COLUMN scans INTEGER NOT NULL DEFAULT 0");
  }
}

function createStore(db) {
  /* ── Settings ─────────────────────────────────────────────────────── */
  function getSettings() {
    const saved = Object.fromEntries(
      db.prepare("SELECT key, value FROM settings").all().map((r) => [r.key, r.value]),
    );
    const merged = { ...DEFAULT_SETTINGS, ...saved };
    return {
      heading: merged.heading,
      subheading: merged.subheading,
      gold: Number(merged.gold),
      silver: Number(merged.silver),
      bronze: Number(merged.bronze),
    };
  }

  const saveSettings = db.transaction((settings) => {
    const upsert = db.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (settings[key] !== undefined) upsert.run(key, String(settings[key]));
    }
  });

  /* ── Leaderboard ──────────────────────────────────────────────────────
     Every upload is stored whole. The newest one is live, so undoing an
     upload just means deleting it. */
  const listUploads = () =>
    db
      .prepare(
        `SELECT id, filename, uploaded_at AS uploadedAt, member_count AS memberCount
         FROM leaderboard_uploads ORDER BY id DESC`,
      )
      .all();

  // The live list, or the one from an older upload.
  const getMembers = (uploadId = null) =>
    db
      .prepare(
        `SELECT id, first_name AS firstName, last_name AS lastName, visits
         FROM leaderboard_entries
         WHERE upload_id = COALESCE(?, (SELECT MAX(id) FROM leaderboard_uploads))
         ORDER BY visits DESC, id`,
      )
      .all(uploadId);

  const addUpload = db.transaction((filename, members) => {
    const { lastInsertRowid } = db
      .prepare(
        "INSERT INTO leaderboard_uploads (filename, uploaded_at, member_count) VALUES (?, ?, ?)",
      )
      .run(filename, Date.now(), members.length);

    const insert = db.prepare(
      "INSERT INTO leaderboard_entries (upload_id, first_name, last_name, visits) VALUES (?, ?, ?, ?)",
    );
    for (const m of members) {
      insert.run(lastInsertRowid, m.firstName, m.lastName, m.visits);
    }

    db.prepare(
      `DELETE FROM leaderboard_uploads WHERE id NOT IN
         (SELECT id FROM leaderboard_uploads ORDER BY id DESC LIMIT ?)`,
    ).run(UPLOADS_KEPT);
  });

  // Never removes the only upload: that would blank the leaderboard. The
  // caller names the upload it means, so a double click can't undo two.
  const undoUpload = db.transaction((id) => {
    const uploads = listUploads();
    if (uploads.length < 2 || uploads[0].id !== id) return false;
    db.prepare("DELETE FROM leaderboard_uploads WHERE id = ?").run(id);
    return true;
  });

  /* ── Class routine ────────────────────────────────────────────────── */
  const dayOrder = `CASE day_of_week ${DAYS.map((d, i) => `WHEN '${d}' THEN ${i}`).join(" ")} END`;

  // start_time is stored as 24-hour HH:MM, which sorts correctly as text.
  const getRoutine = () =>
    db
      .prepare(
        `SELECT id, day_of_week AS dayOfWeek, class_name AS className, instructor,
                start_time AS startTime, duration
         FROM routine_classes ORDER BY ${dayOrder}, start_time, id`,
      )
      .all();

  const insertClass = db.prepare(
    `INSERT INTO routine_classes (day_of_week, class_name, instructor, start_time, duration)
     VALUES (@dayOfWeek, @className, @instructor, @startTime, @duration)`,
  );

  const addClass = (item) => Number(insertClass.run(item).lastInsertRowid);

  const updateClass = (id, item) =>
    db
      .prepare(
        `UPDATE routine_classes
         SET day_of_week = @dayOfWeek, class_name = @className, instructor = @instructor,
             start_time = @startTime, duration = @duration
         WHERE id = @id`,
      )
      .run({ ...item, id }).changes > 0;

  const deleteClass = (id) =>
    db.prepare("DELETE FROM routine_classes WHERE id = ?").run(id).changes > 0;

  const replaceRoutine = db.transaction((items) => {
    db.prepare("DELETE FROM routine_classes").run();
    for (const item of items) insertClass.run(item);
  });

  /* ── Messages ─────────────────────────────────────────────────────── */
  // `text` is the plain words; `options` is JSON with the lines and the look.
  const MESSAGE_COLUMNS = 'id, text, from_ms AS "from", to_ms AS "to", options, scans';

  const readMessage = ({ text, options, ...row }) => ({
    // Messages from before styles existed were always bold.
    lines: text ? text.split("\n").map((line) => [{ text: line, bold: true }]) : [],
    font: "classic",
    animation: "rise",
    align: "right",
    background: "none",
    countdown: null,
    link: null,
    screen: "reception", // the only one there was at first
    ...JSON.parse(options),
    ...row,
  });

  const writeMessage = ({ from, to, ...options }) => ({
    text: options.lines.map((line) => line.map((piece) => piece.text).join("")).join("\n"),
    from,
    to,
    options: JSON.stringify(options),
  });

  const listMessages = () =>
    db
      .prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages ORDER BY from_ms DESC, id DESC`)
      .all()
      .map(readMessage);

  // The latest to start wins if times overlap on the same screen.
  const getCurrentMessage = (now = Date.now(), screen = "reception") => {
    const row = db
      .prepare(
        `SELECT ${MESSAGE_COLUMNS} FROM messages
         WHERE from_ms <= @now AND to_ms > @now
           AND COALESCE(json_extract(options, '$.screen'), 'reception') IN ('both', @screen)
         ORDER BY from_ms DESC, id DESC LIMIT 1`,
      )
      .get({ now, screen });
    return row ? readMessage(row) : null;
  };

  const addMessage = (message) =>
    db
      .prepare(
        "INSERT INTO messages (text, from_ms, to_ms, options) VALUES (@text, @from, @to, @options)",
      )
      .run(writeMessage(message));

  const updateMessage = (id, message) =>
    db
      .prepare(
        `UPDATE messages SET text = @text, from_ms = @from, to_ms = @to, options = @options
         WHERE id = @id`,
      )
      .run({ ...writeMessage(message), id }).changes > 0;

  // Where a message's QR code leads. Counts the scan.
  const scanMessage = (id) => {
    const row = db
      .prepare(`UPDATE messages SET scans = scans + 1 WHERE id = ? RETURNING ${MESSAGE_COLUMNS}`)
      .get(id);
    return row ? readMessage(row).link : null;
  };

  // Ends a message now. One that hasn't started yet will never show.
  const stopMessage = (id, now = Date.now()) =>
    db
      .prepare(
        `UPDATE messages SET from_ms = MIN(from_ms, @now), to_ms = MIN(to_ms, @now)
         WHERE id = @id`,
      )
      .run({ id, now }).changes > 0;

  const deleteMessage = (id) =>
    db.prepare("DELETE FROM messages WHERE id = ?").run(id).changes > 0;

  return {
    getSettings,
    saveSettings,
    listUploads,
    getMembers,
    addUpload,
    undoUpload,
    getRoutine,
    addClass,
    updateClass,
    deleteClass,
    replaceRoutine,
    listMessages,
    getCurrentMessage,
    addMessage,
    updateMessage,
    scanMessage,
    stopMessage,
    deleteMessage,
    ...createAccountStore(db),
    backup: (destination) => db.backup(destination),
    close: () => db.close(),
  };
}
