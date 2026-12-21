import crypto from "crypto";
import express from "express";
import rateLimit from "express-rate-limit";
import { hashPassword, passwordProblem, verifyPassword } from "./password.js";

const SESSION_COOKIE = "studio_plt_admin";
const GOOGLE_COOKIE = "studio_plt_google";
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SESSION_MS = 7 * DAY_MS;
const GOOGLE_MS = 10 * MINUTE_MS;
const INVITE_DAYS = 3;
const CODE_MINUTES = 10;

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "strict",
  // Browsers also accept secure cookies on http://localhost.
  secure: true,
  path: "/",
};
// Has to survive the trip back from accounts.google.com, which strict wouldn't.
const GOOGLE_COOKIE_OPTIONS = { ...COOKIE_OPTIONS, sameSite: "lax" };

const newToken = () => crypto.randomBytes(32).toString("base64url");
const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

// The tidied email, or null if it isn't one.
export function cleanEmail(value) {
  const email = String(value ?? "").trim().toLowerCase();
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
}

export const cleanName = (value) =>
  String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

const limiter = (limit, options) =>
  rateLimit({
    windowMs: 15 * MINUTE_MS,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many attempts. Try again in 15 minutes." },
    ...options,
  });

function startSession(res, store, user) {
  const token = newToken();
  store.addSession(user.id, hashToken(token), Date.now() + SESSION_MS);
  res.cookie(SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_MS });
}

/* ── Signing in: open to visitors ───────────────────────────────────── */
export function createAuthRouter(store, { google, mail, appUrl }) {
  const router = express.Router();
  const failuresOnly = { skipSuccessfulRequests: true };

  // What the sign-in page can offer.
  router.get("/auth", (req, res) =>
    res.json({ google: google.enabled, email: mail.enabled, ready: store.hasUsers() }),
  );

  router.post("/login", limiter(10, failuresOnly), async (req, res) => {
    const user = store.getUserByEmail(cleanEmail(req.body?.email));
    const matches = await verifyPassword(String(req.body?.password ?? ""), user?.passwordHash);
    if (!matches) return res.status(401).json({ error: "Wrong email or password." });
    if (user.disabled) {
      return res.status(403).json({ error: "This account is switched off. Ask the master admin." });
    }
    startSession(res, store, user);
    return res.json({ success: true });
  });

  router.post("/logout", (req, res) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) store.deleteSession(hashToken(token));
    res.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS);
    return res.json({ success: true });
  });

  /* ── Forgotten password ───────────────────────────────────────────── */
  // The answer, and how long it takes, is the same for every email, so it
  // can't be used to find out who has an account.
  router.post("/password/code", limiter(5), async (req, res) => {
    if (!mail.enabled) {
      return res.status(503).json({
        error: "Codes can't be sent because email isn't set up on the server.",
      });
    }
    const email = cleanEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "Enter a valid email address." });

    const code = String(crypto.randomInt(1_000_000)).padStart(6, "0");
    const codeHash = await hashPassword(code);
    const user = store.getUserByEmail(email);
    if (user && !user.disabled && store.addResetCode(user.id, codeHash)) {
      mail
        .sendResetCode({ to: email, code, minutes: CODE_MINUTES })
        .catch((error) => console.error("Sending a password code failed:", error.message));
    }
    return res.json({ success: true });
  });

  router.post("/password/reset", limiter(10, failuresOnly), async (req, res) => {
    // Checked first so a password that's too short doesn't cost an attempt.
    const problem = passwordProblem(req.body?.password);
    if (problem) return res.status(400).json({ error: problem });

    const user = store.getUserByEmail(cleanEmail(req.body?.email));
    const codeHash = user && !user.disabled ? store.takeResetAttempt(user.id) : undefined;
    const code = String(req.body?.code ?? "").replace(/\s/g, "");
    if (!(await verifyPassword(code, codeHash))) {
      return res.status(400).json({ error: "That code is wrong or has expired." });
    }
    store.setPassword(user.id, await hashPassword(req.body.password));
    startSession(res, store, user);
    return res.json({ success: true });
  });

  /* ── Accepting an invitation ──────────────────────────────────────── */
  const inviteGone = (res) =>
    res.status(410).json({
      error: "This invitation has expired or was already used. Ask the master admin for a new one.",
    });

  const inviteLimiter = limiter(20, failuresOnly);

  router.post("/invite", inviteLimiter, (req, res) => {
    const invite = store.getInvite(hashToken(req.body?.token));
    return invite ? res.json({ email: invite.email }) : inviteGone(res);
  });

  router.post("/invite/accept", inviteLimiter, async (req, res) => {
    const name = cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: "Enter your name." });
    const problem = passwordProblem(req.body?.password);
    if (problem) return res.status(400).json({ error: problem });

    const user = store.acceptInvite(hashToken(req.body?.token), {
      name,
      passwordHash: await hashPassword(req.body.password),
    });
    if (!user) return inviteGone(res);
    startSession(res, store, user);
    return res.json({ success: true });
  });

  /* ── Google ───────────────────────────────────────────────────────── */
  router.post("/google/start", (req, res) => {
    if (!google.enabled) return res.status(404).json({ error: "Google sign-in isn't set up." });
    const token = req.body?.invite ? String(req.body.invite) : undefined;
    const invite = token && store.getInvite(hashToken(token));
    if (token && !invite) return inviteGone(res);

    const { url, pending } = google.start(invite?.email);
    res.cookie(GOOGLE_COOKIE, JSON.stringify({ ...pending, invite: token }), {
      ...GOOGLE_COOKIE_OPTIONS,
      maxAge: GOOGLE_MS,
    });
    return res.json({ url });
  });

  // Signs in an existing account or uses up an invitation. A Google account on
  // its own never gets in. Returns { user } or a reason the page can explain.
  function findGoogleUser(profile, inviteToken) {
    const linked = store.getUserByGoogleId(profile.id);

    if (inviteToken) {
      const tokenHash = hashToken(inviteToken);
      const invite = store.getInvite(tokenHash);
      if (!invite) return { problem: "invite-gone" };
      if (invite.email !== profile.email || linked) return { problem: "wrong-email" };
      const { name, id: googleId } = profile;
      return { user: store.acceptInvite(tokenHash, { name, googleId }) };
    }

    const user = linked || store.getUserByEmail(profile.email);
    if (!user) return { problem: "no-account" };
    if (user.disabled) return { problem: "disabled" };
    if (!user.googleId) store.linkGoogle(user.id, profile.id);
    // Same address but another Google account, for example a reused work email.
    else if (user.googleId !== profile.id) return { problem: "no-account" };
    return { user };
  }

  router.get("/google/callback", limiter(30), async (req, res) => {
    let pending = null;
    try {
      pending = JSON.parse(req.cookies[GOOGLE_COOKIE]);
    } catch {
      // No sign-in in progress in this browser.
    }
    res.clearCookie(GOOGLE_COOKIE, GOOGLE_COOKIE_OPTIONS);

    const goBack = (problem) => {
      const query = problem ? `?google=${problem}` : "";
      const hash = problem && pending?.invite ? `#invite=${encodeURIComponent(pending.invite)}` : "";
      return res.redirect(`${appUrl}/Admin${query}${hash}`);
    };

    if (!google.enabled || !pending?.state || req.query.state !== pending.state) {
      return goBack("failed");
    }
    if (typeof req.query.code !== "string") return goBack("cancelled");

    try {
      const profile = await google.finish(req.query.code, pending);
      const { user, problem } = findGoogleUser(profile, pending.invite);
      if (problem) return goBack(problem);
      startSession(res, store, user);
      return goBack();
    } catch (error) {
      console.error("Google sign-in failed:", error.message);
      return goBack("failed");
    }
  });

  return router;
}

/* ── Guards for everything after signing in ─────────────────────────── */
export function signedInAdmin(store, req) {
  const token = req.cookies[SESSION_COOKIE];
  return token ? store.getSessionUser(hashToken(token)) : undefined;
}

export const requireAdmin = (store) => (req, res, next) => {
  const user = signedInAdmin(store, req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  req.admin = user;
  return next();
};

const requireMaster = (req, res, next) =>
  req.admin.role === "master"
    ? next()
    : res.status(403).json({ error: "Only the master admin can manage the team." });

/* ── Your own account ───────────────────────────────────────────────── */
export function createAccountRouter(store, { sendOverview }) {
  const router = express.Router();
  const sendUpdated = (req, res) => {
    req.admin = store.getUserByEmail(req.admin.email);
    return sendOverview(req, res);
  };

  router.put("/", (req, res) => {
    const name = cleanName(req.body?.name);
    if (!name) return res.status(400).json({ error: "Enter your name." });
    store.renameUser(req.admin.id, name);
    return sendUpdated(req, res);
  });

  // Other devices are signed out; this one gets a new session.
  router.put("/password", limiter(10, { skipSuccessfulRequests: true }), async (req, res) => {
    const problem = passwordProblem(req.body?.password);
    if (problem) return res.status(400).json({ error: problem });
    const { passwordHash, id } = req.admin;
    if (passwordHash && !(await verifyPassword(String(req.body?.current ?? ""), passwordHash))) {
      return res.status(400).json({ error: "Your current password is wrong." });
    }
    store.setPassword(id, await hashPassword(req.body.password));
    startSession(res, store, req.admin);
    return sendUpdated(req, res);
  });

  return router;
}

/* ── Team: master admin only ────────────────────────────────────────── */
export function teamOverview(store, mail) {
  return {
    emailEnabled: mail.enabled,
    users: store.listUsers().map(({ passwordHash: _, googleId, disabled, ...user }) => ({
      ...user,
      google: Boolean(googleId),
      disabled: Boolean(disabled),
    })),
    invites: store.listInvites(),
  };
}

export function createTeamRouter(store, { mail, appUrl, sendOverview }) {
  const router = express.Router();
  router.use(requireMaster);

  const notFound = (res, what) => res.status(404).json({ error: `That ${what} no longer exists.` });

  // Inviting the same email again sends a new link and ends the old one.
  router.post("/invites", limiter(30), async (req, res) => {
    const email = cleanEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "Enter a valid email address." });
    if (store.getUserByEmail(email)) {
      return res.status(409).json({ error: "That person already has an account." });
    }

    const token = newToken();
    store.saveInvite(email, hashToken(token), Date.now() + INVITE_DAYS * DAY_MS);
    // After the #, so the token never reaches server logs.
    const link = `${appUrl}/Admin#invite=${token}`;

    let emailed = false;
    if (mail.enabled) {
      try {
        await mail.sendInvite({ to: email, link, invitedBy: req.admin.name, days: INVITE_DAYS });
        emailed = true;
      } catch (error) {
        console.error("Sending an invitation failed:", error.message);
      }
    }
    return sendOverview(req, res, { invited: { email, link, emailed } });
  });

  router.delete("/invites/:id", (req, res) =>
    store.deleteInvite(Number(req.params.id))
      ? sendOverview(req, res)
      : notFound(res, "invitation"),
  );

  router.put("/users/:id", (req, res) => {
    if (typeof req.body?.disabled !== "boolean") {
      return res.status(400).json({ error: "Say whether the account is switched off." });
    }
    return store.setStaffDisabled(Number(req.params.id), req.body.disabled)
      ? sendOverview(req, res)
      : notFound(res, "staff account");
  });

  router.delete("/users/:id", (req, res) =>
    store.deleteStaff(Number(req.params.id))
      ? sendOverview(req, res)
      : notFound(res, "staff account"),
  );

  return router;
}
