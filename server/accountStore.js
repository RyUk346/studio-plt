/* Admin accounts in the database. A master manages the team; staff can use
   everything else. Invitation tokens, reset codes and sessions are only kept
   as hashes, so a leaked database lets nobody in. */

export const ACCOUNT_SCHEMA = `
  CREATE TABLE IF NOT EXISTS admin_users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    role          TEXT NOT NULL CHECK (role IN ('master', 'staff')),
    password_hash TEXT,
    google_id     TEXT UNIQUE,
    disabled      INTEGER NOT NULL DEFAULT 0,
    created_at    INTEGER NOT NULL,
    last_login_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS admin_invites (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    email      TEXT NOT NULL UNIQUE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_reset_codes (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    code_hash     TEXT NOT NULL,
    attempts_left INTEGER NOT NULL,
    sent_at       INTEGER NOT NULL,
    expires_at    INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
`;

const DAY_MS = 24 * 60 * 60 * 1000;
const CODE_MS = 10 * 60 * 1000;
const CODE_ATTEMPTS = 5;
const CODE_COOLDOWN_MS = 60 * 1000;
// With 5 attempts each, this keeps guessing a 6-digit code hopeless.
const CODES_PER_DAY = 10;

const USER_COLUMNS = `u.id, u.email, u.name, u.role, u.disabled,
  u.password_hash AS passwordHash, u.google_id AS googleId,
  u.last_login_at AS lastLoginAt`;

export function createAccountStore(db) {
  /* ── Accounts ─────────────────────────────────────────────────────── */
  const findUser = (where, value) =>
    db.prepare(`SELECT ${USER_COLUMNS} FROM admin_users u WHERE ${where} = ?`).get(value);
  const getUserByEmail = (email) => findUser("u.email", email);
  const getUserByGoogleId = (googleId) => findUser("u.google_id", googleId);

  const hasUsers = () => Boolean(db.prepare("SELECT 1 FROM admin_users LIMIT 1").get());

  const listUsers = () =>
    db
      .prepare(`SELECT ${USER_COLUMNS} FROM admin_users u ORDER BY u.role = 'master' DESC, u.name`)
      .all();

  const renameUser = (id, name) =>
    db.prepare("UPDATE admin_users SET name = ? WHERE id = ?").run(name, id);

  const linkGoogle = (id, googleId) =>
    db.prepare("UPDATE admin_users SET google_id = ? WHERE id = ?").run(googleId, id);

  // Creates a master, or turns an existing account into one. Used by the
  // command line only, which is also the way back in if nobody can sign in.
  const saveMaster = db.transaction(({ email, name, passwordHash }) => {
    db.prepare(
      `INSERT INTO admin_users (email, name, role, password_hash, created_at)
       VALUES (@email, @name, 'master', @passwordHash, @now)
       ON CONFLICT(email) DO UPDATE SET
         name = @name, role = 'master', password_hash = @passwordHash, disabled = 0`,
    ).run({ email, name, passwordHash, now: Date.now() });
    db.prepare("DELETE FROM admin_invites WHERE email = ?").run(email);
    signOutEverywhere(getUserByEmail(email).id);
  });

  // The team page can only change staff, so a master is never locked out by it.
  const setStaffDisabled = db.transaction((id, disabled) => {
    const { changes } = db
      .prepare("UPDATE admin_users SET disabled = ? WHERE id = ? AND role = 'staff'")
      .run(disabled ? 1 : 0, id);
    if (changes && disabled) signOutEverywhere(id);
    return changes > 0;
  });

  const deleteStaff = (id) =>
    db.prepare("DELETE FROM admin_users WHERE id = ? AND role = 'staff'").run(id).changes > 0;

  /* ── Invitations ──────────────────────────────────────────────────── */
  // Inviting the same email again replaces the old link.
  const saveInvite = (email, tokenHash, expiresAt) =>
    db
      .prepare(
        `INSERT INTO admin_invites (email, token_hash, created_at, expires_at)
         VALUES (@email, @tokenHash, @now, @expiresAt)
         ON CONFLICT(email) DO UPDATE SET
           token_hash = @tokenHash, created_at = @now, expires_at = @expiresAt`,
      )
      .run({ email, tokenHash, expiresAt, now: Date.now() });

  const listInvites = () =>
    db
      .prepare("SELECT id, email, expires_at AS expiresAt FROM admin_invites ORDER BY created_at DESC")
      .all();

  const getInvite = (tokenHash) =>
    db
      .prepare("SELECT id, email FROM admin_invites WHERE token_hash = ? AND expires_at > ?")
      .get(tokenHash, Date.now());

  const deleteInvite = (id) =>
    db.prepare("DELETE FROM admin_invites WHERE id = ?").run(id).changes > 0;

  // Uses the invitation up. Returns the new account, or null if it's gone.
  const acceptInvite = db.transaction((tokenHash, { name, passwordHash = null, googleId = null }) => {
    const invite = getInvite(tokenHash);
    if (!invite) return null;
    deleteInvite(invite.id);
    db.prepare(
      `INSERT INTO admin_users (email, name, role, password_hash, google_id, created_at)
       VALUES (?, ?, 'staff', ?, ?, ?)`,
    ).run(invite.email, name, passwordHash, googleId, Date.now());
    return getUserByEmail(invite.email);
  });

  /* ── Password reset codes ─────────────────────────────────────────── */
  // Returns false when the last code is too recent or today's limit is reached.
  const addResetCode = db.transaction((userId, codeHash) => {
    const now = Date.now();
    db.prepare("DELETE FROM admin_reset_codes WHERE sent_at <= ?").run(now - DAY_MS);
    const { count, last } = db
      .prepare(
        "SELECT COUNT(*) AS count, MAX(sent_at) AS last FROM admin_reset_codes WHERE user_id = ?",
      )
      .get(userId);
    if (count >= CODES_PER_DAY || (last && now - last < CODE_COOLDOWN_MS)) return false;
    db.prepare(
      `INSERT INTO admin_reset_codes (user_id, code_hash, attempts_left, sent_at, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(userId, codeHash, CODE_ATTEMPTS, now, now + CODE_MS);
    return true;
  });

  // Only the newest code counts. Taking the attempt before checking the code
  // means guesses sent at the same moment can't share one.
  const takeResetAttempt = (userId) =>
    db
      .prepare(
        `UPDATE admin_reset_codes SET attempts_left = attempts_left - 1
         WHERE id = (SELECT MAX(id) FROM admin_reset_codes WHERE user_id = ?)
           AND attempts_left > 0 AND expires_at > ?
         RETURNING code_hash AS codeHash`,
      )
      .get(userId, Date.now())?.codeHash;

  // Uses up any code and signs every device out.
  const setPassword = db.transaction((userId, passwordHash) => {
    db.prepare("UPDATE admin_users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
    db.prepare("UPDATE admin_reset_codes SET attempts_left = 0 WHERE user_id = ?").run(userId);
    signOutEverywhere(userId);
  });

  /* ── Sessions ─────────────────────────────────────────────────────── */
  const signOutEverywhere = (userId) =>
    db.prepare("DELETE FROM admin_sessions WHERE user_id = ?").run(userId);

  const addSession = db.transaction((userId, tokenHash, expiresAt) => {
    const now = Date.now();
    db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?").run(now);
    db.prepare(
      "INSERT INTO admin_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
    ).run(tokenHash, userId, expiresAt);
    db.prepare("UPDATE admin_users SET last_login_at = ? WHERE id = ?").run(now, userId);
  });

  const getSessionUser = (tokenHash) =>
    db
      .prepare(
        `SELECT ${USER_COLUMNS} FROM admin_sessions s JOIN admin_users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0`,
      )
      .get(tokenHash, Date.now());

  const deleteSession = (tokenHash) =>
    db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(tokenHash);

  return {
    getUserByEmail,
    getUserByGoogleId,
    hasUsers,
    listUsers,
    renameUser,
    linkGoogle,
    saveMaster,
    setStaffDisabled,
    deleteStaff,
    saveInvite,
    listInvites,
    getInvite,
    deleteInvite,
    acceptInvite,
    addResetCode,
    takeResetAttempt,
    setPassword,
    addSession,
    getSessionUser,
    deleteSession,
  };
}
