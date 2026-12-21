import express from "express";
import { createAccountRouter, createAuthRouter, createTeamRouter, requireAdmin, teamOverview } from "./auth.js";
import {
  ROUTINE_COLUMNS,
  formatTime12,
  parseCsv,
  parseLeaderboardRows,
  parseRoutineRows,
  toCsv,
  validateClass,
} from "./csv.js";
import { compareMembers, memberInsights } from "./insights.js";
import { validateMessage } from "./messages.js";

const cleanText = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

function validateSettings(body = {}) {
  const settings = {
    heading: cleanText(body.heading),
    subheading: cleanText(body.subheading),
    gold: Number(body.gold),
    silver: Number(body.silver),
    bronze: Number(body.bronze),
  };
  const { heading, subheading, gold, silver, bronze } = settings;

  if (!heading) return { error: "The heading can't be empty." };
  if (heading.length > 60 || subheading.length > 60) {
    return { error: "Headings can be at most 60 characters." };
  }
  if (![gold, silver, bronze].every((n) => Number.isInteger(n) && n > 0)) {
    return { error: "Milestones must be whole numbers above 0." };
  }
  if (!(gold > silver && silver > bronze)) {
    return { error: "Gold must be higher than silver, and silver higher than bronze." };
  }
  return { settings };
}

// `google` and `mail` come from google.js and mail.js; `appUrl` is the public
// address of the site, used in links.
export function createAdminRouter(store, { google, mail, appUrl }) {
  const router = express.Router();
  const csvBody = express.text({ type: "text/csv", limit: "1mb" });

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.use(createAuthRouter(store, { google, mail, appUrl }));

  // Everything below needs a signed-in admin.
  router.use(requireAdmin(store));

  // Every change answers with the full, fresh state.
  const sendOverview = (req, res, extra) =>
    res.json({
      user: {
        name: req.admin.name,
        email: req.admin.email,
        role: req.admin.role,
        hasPassword: Boolean(req.admin.passwordHash),
      },
      team: req.admin.role === "master" ? teamOverview(store, mail) : null,
      settings: store.getSettings(),
      uploads: store.listUploads(),
      members: store.getMembers(),
      routine: store.getRoutine(),
      messages: store.listMessages(),
      insights: memberInsights(store),
      now: Date.now(),
      ...extra,
    });

  router.get("/overview", (req, res) => sendOverview(req, res));

  router.use("/account", createAccountRouter(store, { sendOverview }));
  router.use("/team", createTeamRouter(store, { mail, appUrl, sendOverview }));

  router.put("/settings", (req, res) => {
    const { settings, error } = validateSettings(req.body);
    if (error) return res.status(400).json({ error });
    store.saveSettings(settings);
    return sendOverview(req, res);
  });

  /* ── Leaderboard ──────────────────────────────────────────────────── */
  router.post("/leaderboard/preview", csvBody, (req, res) => {
    const { members, errors } = parseLeaderboardRows(parseCsv(req.body));
    return res.json({
      errors,
      count: members.length,
      changes: errors.length ? null : compareMembers(store.getMembers(), members),
    });
  });

  router.post("/leaderboard/import", csvBody, (req, res) => {
    const { members, errors } = parseLeaderboardRows(parseCsv(req.body));
    if (errors.length) return res.status(400).json({ error: errors[0], errors });
    store.addUpload(cleanText(req.query.filename).slice(0, 200) || "upload.csv", members);
    return sendOverview(req, res);
  });

  router.post("/leaderboard/undo", (req, res) => {
    if (!store.undoUpload(Number(req.body?.uploadId))) {
      return res.status(409).json({ error: "That upload can't be undone." });
    }
    return sendOverview(req, res);
  });

  /* ── Class routine ────────────────────────────────────────────────── */
  router.post("/routine/preview", csvBody, (req, res) => {
    const { classes, errors } = parseRoutineRows(parseCsv(req.body));
    return res.json({ errors, count: classes.length, classes });
  });

  router.post("/routine/import", csvBody, (req, res) => {
    const { classes, errors } = parseRoutineRows(parseCsv(req.body));
    if (errors.length) return res.status(400).json({ error: errors[0], errors });
    store.replaceRoutine(classes);
    return sendOverview(req, res);
  });

  router.get("/routine/export", (req, res) => {
    const rows = store
      .getRoutine()
      .map((c) => [
        c.dayOfWeek,
        c.className,
        c.instructor,
        formatTime12(c.startTime),
        c.duration,
      ]);
    res.attachment("class-routine.csv").type("text/csv");
    return res.send(toCsv([ROUTINE_COLUMNS, ...rows]));
  });

  router.post("/routine", (req, res) => {
    const { item, error } = validateClass(req.body);
    if (error) return res.status(400).json({ error });
    store.addClass(item);
    return sendOverview(req, res);
  });

  router.put("/routine/:id", (req, res) => {
    const { item, error } = validateClass(req.body);
    if (error) return res.status(400).json({ error });
    if (!store.updateClass(Number(req.params.id), item)) {
      return res.status(404).json({ error: "That class no longer exists." });
    }
    return sendOverview(req, res);
  });

  router.delete("/routine/:id", (req, res) => {
    if (!store.deleteClass(Number(req.params.id))) {
      return res.status(404).json({ error: "That class no longer exists." });
    }
    return sendOverview(req, res);
  });

  /* ── Messages ─────────────────────────────────────────────────────── */
  const messageMissing = (res) =>
    res.status(404).json({ error: "That message no longer exists." });

  router.post("/messages", (req, res) => {
    const { message, error } = validateMessage(req.body);
    if (error) return res.status(400).json({ error });
    store.addMessage(message);
    return sendOverview(req, res);
  });

  router.put("/messages/:id", (req, res) => {
    const { message, error } = validateMessage(req.body);
    if (error) return res.status(400).json({ error });
    if (!store.updateMessage(Number(req.params.id), message)) return messageMissing(res);
    return sendOverview(req, res);
  });

  router.post("/messages/:id/stop", (req, res) => {
    if (!store.stopMessage(Number(req.params.id))) return messageMissing(res);
    return sendOverview(req, res);
  });

  router.delete("/messages/:id", (req, res) => {
    if (!store.deleteMessage(Number(req.params.id))) return messageMissing(res);
    return sendOverview(req, res);
  });

  router.use((req, res) => res.status(404).json({ error: "Not found." }));

  // Keeps errors as JSON, e.g. a file over the size limit.
  router.use((error, req, res, _next) => {
    const status = error.status || 500;
    if (status >= 500) console.error("admin api error:", error);
    return res.status(status).json({
      error:
        status === 413 ? "That file is too large." : "Something went wrong. Please try again.",
    });
  });

  return router;
}
