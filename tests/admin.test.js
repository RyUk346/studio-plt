import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import Database from "better-sqlite3";
import cookieParser from "cookie-parser";
import express from "express";
import { createAdminRouter } from "../server/admin.js";
import { openDatabase } from "../server/db.js";
import { memberInsights } from "../server/insights.js";
import { lineText, messageForScreen, validateMessage } from "../server/messages.js";
import { hashPassword } from "../server/password.js";
import { leaderboardForScreen, routineForScreen } from "../server/screenData.js";

const EMAIL = "master@example.com";
const PASSWORD = "only-for-tests";
let store;
let server;
let base;
let cookie = "";

before(async () => {
  store = openDatabase(":memory:");
  store.saveMaster({ email: EMAIL, name: "Mia", passwordHash: await hashPassword(PASSWORD) });
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/admin", createAdminRouter(store, { google: {}, mail: {}, appUrl: "" }));
  await new Promise((resolve) => (server = app.listen(0, resolve)));
  base = `http://localhost:${server.address().port}/api/admin`;
});

after(() => {
  server.close();
  store.close();
});

async function call(method, path, { json, csv, signedIn = true } = {}) {
  const headers = signedIn ? { cookie } : {};
  if (json) headers["Content-Type"] = "application/json";
  if (csv !== undefined) headers["Content-Type"] = "text/csv";
  const res = await fetch(base + path, {
    method,
    headers,
    body: json ? JSON.stringify(json) : csv,
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: safeJson(text) };
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const report = (...rows) => `First name,Last name,Total visits\n${rows.join("\n")}\n`;

test("every endpoint after signing in refuses visitors", async () => {
  for (const [method, path] of [
    ["GET", "/overview"],
    ["PUT", "/settings"],
    ["POST", "/leaderboard/preview"],
    ["POST", "/leaderboard/import"],
    ["POST", "/leaderboard/undo"],
    ["GET", "/routine/export"],
    ["POST", "/routine"],
    ["POST", "/routine/import"],
    ["PUT", "/routine/1"],
    ["DELETE", "/routine/1"],
    ["POST", "/messages"],
    ["PUT", "/messages/1"],
    ["POST", "/messages/1/stop"],
    ["DELETE", "/messages/1"],
    ["PUT", "/account"],
    ["PUT", "/account/password"],
    ["POST", "/team/invites"],
    ["DELETE", "/team/invites/1"],
    ["PUT", "/team/users/1"],
    ["DELETE", "/team/users/1"],
  ]) {
    assert.equal((await call(method, path, { signedIn: false })).status, 401, path);
  }
});

test("login sets a locked-down cookie", async () => {
  assert.equal((await call("POST", "/login", { json: { email: EMAIL, password: "nope" } })).status, 401);
  const res = await call("POST", "/login", { json: { email: EMAIL, password: PASSWORD } });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  assert.match(setCookie, /SameSite=Strict/);
  cookie = setCookie.split(";")[0];
  assert.equal((await call("GET", "/overview")).status, 200);
});

test("leaderboard: preview saves nothing, import replaces, undo restores", async () => {
  const first = report("Ann,Lee,30", "Ann,Lee,12", "Bo,Ray,40");
  await call("POST", "/leaderboard/import?filename=one.csv", { csv: first });

  const second = report("Ann,Lee,31", "Ann,Lee,12", "Cy,Fox,99");
  const preview = await call("POST", "/leaderboard/preview", { csv: second });
  assert.deepEqual(preview.body.changes, {
    unchanged: 1,
    changed: 1,
    added: [{ name: "Cy Fox", visits: 99 }],
    removed: [{ name: "Bo Ray", visits: 40 }],
    decreased: [],
  });
  assert.equal(store.getMembers()[0].firstName, "Bo");

  const imported = await call("POST", "/leaderboard/import?filename=two.csv", { csv: second });
  assert.equal(imported.body.members[0].firstName, "Cy");
  assert.equal(imported.body.uploads[0].filename, "two.csv");

  const uploadId = imported.body.uploads[0].id;
  const undone = await call("POST", "/leaderboard/undo", { json: { uploadId } });
  assert.equal(undone.body.members[0].firstName, "Bo");
  // A repeated click, and undoing the only upload, are both refused.
  assert.equal((await call("POST", "/leaderboard/undo", { json: { uploadId } })).status, 409);
  const last = undone.body.uploads[0].id;
  assert.equal((await call("POST", "/leaderboard/undo", { json: { uploadId: last } })).status, 409);
});

test("a bad file changes nothing", async () => {
  const before = store.getMembers();
  const res = await call("POST", "/leaderboard/import", { csv: report("Ann,Lee,x") });
  assert.equal(res.status, 400);
  assert.deepEqual(store.getMembers(), before);
  const tooBig = await call("POST", "/leaderboard/import", { csv: "x".repeat(1_100_000) });
  assert.equal(tooBig.status, 413);
});

test("settings are validated and reach the screen", async () => {
  const good = { heading: "Top", subheading: "", gold: 90, silver: 40, bronze: 20 };
  assert.equal((await call("PUT", "/settings", { json: { ...good, gold: 30 } })).status, 400);
  assert.equal((await call("PUT", "/settings", { json: good })).status, 200);
  const screen = leaderboardForScreen(store);
  assert.equal(screen.heading, "Top");
  assert.deepEqual(screen.milestones, { gold: 90, silver: 40, bronze: 20 });
  // The public endpoint never sends full surnames.
  assert.deepEqual(screen.leaders.map((m) => m.name), ["Bo R", "Ann L", "Ann L"]);
});

test("routine: add, edit, delete, export and re-import", async () => {
  const item = {
    dayOfWeek: "Monday",
    className: "Soul",
    instructor: "Amy",
    startTime: "18:30",
    duration: 50,
  };
  const added = await call("POST", "/routine", { json: item });
  const { id } = added.body.routine[0];
  assert.equal((await call("POST", "/routine", { json: { ...item, duration: 0 } })).status, 400);
  await call("PUT", `/routine/${id}`, { json: { ...item, className: "Soul, slow" } });
  assert.deepEqual(routineForScreen(store), [
    {
      id,
      dayOfWeek: "Monday",
      title: "Soul, slow",
      instructor: "Amy",
      startTime: "6:30 PM",
      duration: 50,
    },
  ]);

  const { text } = await call("GET", "/routine/export");
  assert.equal((await call("DELETE", `/routine/${id}`)).body.routine.length, 0);
  assert.equal((await call("DELETE", `/routine/${id}`)).status, 404);
  const restored = await call("POST", "/routine/import", { csv: text });
  assert.equal(restored.body.routine[0].className, "Soul, slow");
});

const linesOf = (text) => text.split("\n").map((line) => [{ text: line }]);

test("messages: validated, the latest to start shows, and they end on time", async () => {
  const now = Date.now();
  const minute = 60_000;
  const add = (text, from, to) =>
    call("POST", "/messages", { json: { lines: linesOf(text), from, to } });
  const shownAt = (ms = now) => {
    const message = store.getCurrentMessage(ms);
    return message && message.lines.map(lineText).join("\n");
  };

  for (const [text, from, to] of [
    [" \n ", now, now + minute],
    ["a\nb\nc\nd", now, now + minute],
    ["x".repeat(81), now, now + minute],
    ["Hi", now + minute, now],
    ["Hi", now - 2 * minute, now - minute],
    ["Hi", now, now + 367 * 24 * 60 * minute],
    ["Hi", undefined, now + minute],
  ]) {
    assert.equal((await add(text, from, to)).status, 400, JSON.stringify([text, from, to]));
  }
  assert.equal(shownAt(), null);

  await add("  First   one \n\n second line ", now - 10 * minute, now + 60 * minute);
  assert.equal(shownAt(), "First one\nsecond line");
  await add("Later one", now - minute, now + 5 * minute);
  assert.equal(shownAt(), "Later one");
  assert.equal(shownAt(now + 6 * minute), "First one\nsecond line");
  assert.equal(shownAt(now + 60 * minute), null);

  const { id } = store.getCurrentMessage();
  await call("PUT", `/messages/${id}`, {
    json: { lines: linesOf("Changed"), from: now - minute, to: now + 5 * minute },
  });
  assert.equal(shownAt(), "Changed");
  await call("POST", `/messages/${id}/stop`);
  assert.equal(shownAt(Date.now()), "First one\nsecond line");

  const future = (await add("Soon", now + minute, now + 2 * minute)).body.messages[0];
  await call("POST", `/messages/${future.id}/stop`);
  assert.notEqual(shownAt(now + 1.5 * minute), "Soon");

  for (const m of store.listMessages()) await call("DELETE", `/messages/${m.id}`);
  assert.equal(shownAt(), null);
  assert.equal((await call("DELETE", `/messages/${id}`)).status, 404);
});

test("each screen gets its own messages, or shares one", async () => {
  const now = Date.now();
  const add = (text, screen, from) =>
    call("POST", "/messages", { json: { lines: linesOf(text), screen, from, to: now + 60_000 } });
  const on = (screen) => {
    const message = store.getCurrentMessage(now, screen);
    return message && lineText(message.lines[0]);
  };

  await add("Reception only", "reception", now - 3000);
  assert.deepEqual([on("reception"), on("studio")], ["Reception only", null]);
  await add("Both", "both", now - 2000);
  assert.deepEqual([on("reception"), on("studio")], ["Both", "Both"]);
  await add("Studio only", "studio", now - 1000);
  assert.deepEqual([on("reception"), on("studio")], ["Both", "Studio only"]);
  // Screens and admin pages opened before this choice existed.
  assert.equal(lineText(store.getCurrentMessage(now).lines[0]), "Both");
  await add("No screen", undefined, now - 500);
  assert.deepEqual([on("reception"), on("studio")], ["No screen", "Studio only"]);

  for (const m of store.listMessages()) await call("DELETE", `/messages/${m.id}`);
});

test("messages keep allowed styles, a countdown and a counted QR link", async () => {
  const now = Date.now();
  const check = (extra) => validateMessage({ from: now, to: now + 60_000, ...extra });

  const { message } = check({
    lines: [
      [
        { text: "Make ", bold: true, onclick: "x" },
        { text: "days count", color: "#ffd700", size: "large" },
        { text: "!", color: "url(evil)", size: "9999px", italic: "yes" },
      ],
    ],
    font: "poster",
    animation: "constructor",
    background: "red",
  });
  assert.deepEqual(message.lines, [
    [
      { text: "Make ", bold: true },
      { text: "days count", color: "#ffd700", size: "large" },
      { text: "!" },
    ],
  ]);
  assert.equal(message.font, "poster");
  assert.equal(message.animation, "rise");

  const day = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  assert.deepEqual(check({ countdown: { name: " 2027 ", date: day } }).message.countdown, {
    name: "2027",
    date: day,
  });
  for (const countdown of [
    { name: "", date: day },
    { name: "2027", date: "" },
    { name: "2027", date: "2027-02-30" },
    { name: "Past", date: "2020-01-01" },
  ]) {
    assert.ok(check({ countdown }).error, JSON.stringify(countdown));
  }

  const lines = [[{ text: "Scan" }]];
  for (const link of ["javascript:alert(1)", "https://", "studioplt.com"]) {
    assert.ok(check({ lines, link }).error, link);
  }

  const link = "https://studioplt.com/2027/";
  store.addMessage(check({ lines, link }).message);
  const saved = store.getCurrentMessage();
  assert.equal(store.scanMessage(saved.id), link);
  assert.equal(store.getCurrentMessage().scans, 1);
  assert.equal(store.scanMessage(9999), null);

  // Phones can't reach a server on localhost, so there the code is the link itself.
  assert.equal(messageForScreen(saved, "http://localhost:3000/x").qr, link);
  const shown = messageForScreen(saved, "https://screen.example/x");
  assert.equal(shown.qr, `https://screen.example/x/api/go/${saved.id}`);
  assert.equal("scans" in shown || "link" in shown, false);
  store.deleteMessage(saved.id);
});

test("messages from before styles existed still show", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "studio-plt-"));
  const file = join(dir, "old.sqlite");
  const old = new Database(file);
  old.exec(`CREATE TABLE messages (
    id INTEGER PRIMARY KEY, text TEXT NOT NULL, from_ms INTEGER NOT NULL, to_ms INTEGER NOT NULL
  )`);
  old.prepare("INSERT INTO messages VALUES (1, ?, 1, 100)").run("One\nTwo");
  old.close();

  // Opening twice checks the change is only made once.
  openDatabase(file).close();
  const upgraded = openDatabase(file);
  t.after(() => {
    upgraded.close();
    rmSync(dir, { recursive: true });
  });
  const message = upgraded.getCurrentMessage(50);
  assert.deepEqual(message.lines.map(lineText), ["One", "Two"]);
  assert.equal(message.countdown, null);
  assert.equal(message.scans, 0);
  assert.equal(upgraded.getCurrentMessage(50, "studio"), null);
});

test("insights: milestones reached, close ones, and quiet regulars", (t) => {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  assert.equal(memberInsights(db), null);
  db.saveSettings({ heading: "H", subheading: "", gold: 100, silver: 50, bronze: 20 });
  const member = (firstName, visits) => ({ firstName, lastName: "Lee", visits });

  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-01T12:00Z") });
  db.addUpload("one.csv", [member("Ann", 48), member("Bo", 30), member("Cy", 3), member("Di", 97)]);
  const first = memberInsights(db);
  assert.equal(first.changes, null);
  assert.equal(first.quiet, null);
  assert.deepEqual(first.close.map((m) => [m.firstName, m.milestone]), [["Di", 100], ["Ann", 50]]);

  t.mock.timers.setTime(Date.parse("2026-12-16T12:00Z"));
  db.addUpload("two.csv", [member("Ann", 51), member("Bo", 30), member("Cy", 3), member("Ed", 60)]);
  const { changes, quiet } = memberInsights(db);
  assert.equal(changes.visits, 3);
  assert.equal(changes.newMembers, 1);
  // Ed is new, so nothing was reached between the two uploads.
  assert.deepEqual(changes.reached.map((m) => [m.firstName, m.milestone]), [["Ann", 50]]);
  // Cy has too few visits to be a regular.
  assert.deepEqual(quiet.members.map((m) => m.firstName), ["Bo"]);
});

test("your account: rename, and changing the password signs other devices out", async () => {
  const renamed = await call("PUT", "/account", { json: { name: " Mia  Stone " } });
  assert.equal(renamed.body.user.name, "Mia Stone");
  assert.equal((await call("PUT", "/account", { json: { name: " " } })).status, 400);

  const other = await call("POST", "/login", { json: { email: EMAIL, password: PASSWORD } });
  const change = (current, password) =>
    call("PUT", "/account/password", { json: { current, password } });
  assert.equal((await change("wrong", "a-new-password")).status, 400);
  assert.equal((await change(PASSWORD, "short")).status, 400);

  const changed = await change(PASSWORD, "a-new-password");
  assert.equal(changed.status, 200);
  assert.equal((await call("GET", "/overview")).status, 401);
  cookie = other.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("GET", "/overview")).status, 401);
  cookie = changed.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("GET", "/overview")).status, 200);
});

test("signing out ends the session, and repeated wrong passwords are blocked", async () => {
  await call("POST", "/logout");
  assert.equal((await call("GET", "/overview")).status, 401);
  let status;
  for (let i = 0; i < 11; i++) {
    status = (await call("POST", "/login", { json: { email: EMAIL, password: "nope" } })).status;
  }
  assert.equal(status, 429);
});
