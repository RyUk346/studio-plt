import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import cookieParser from "cookie-parser";
import express from "express";
import { createAdminRouter } from "../server/admin.js";
import { openDatabase } from "../server/db.js";
import { createGoogle } from "../server/google.js";
import { hashPassword } from "../server/password.js";

const MASTER = "master@example.com";
const PASSWORD = "only-for-tests";
const MINUTE = 60_000;

let store;
let servers;
let base;
let master; // session cookie
let mails = [];
let profile = {}; // who the fake Google says is signing in
let lastExchange;

const listen = (app) =>
  new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });

// Answers like Google's token endpoint.
function fakeGoogle() {
  const app = express();
  app.post("/token", express.urlencoded({ extended: false }), (req, res) => {
    lastExchange = req.body;
    const claims = {
      iss: "https://accounts.google.com",
      aud: "client",
      exp: Date.now() / 1000 + 60,
      email_verified: true,
      ...profile,
    };
    const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
    res.json({ id_token: `x.${body}.x` });
  });
  return app;
}

before(async () => {
  store = openDatabase(":memory:");
  store.saveMaster({ email: MASTER, name: "Mia", passwordHash: await hashPassword(PASSWORD) });
  const googleServer = await listen(fakeGoogle());
  const google = createGoogle({
    clientId: "client",
    clientSecret: "secret",
    redirectUri: "https://screen.test/api/admin/google/callback",
    tokenUrl: `http://localhost:${googleServer.address().port}/token`,
  });
  const mail = {
    enabled: true,
    sendInvite: async (message) => mails.push(message),
    sendResetCode: async (message) => mails.push(message),
  };
  const app = express();
  app.set("trust proxy", "loopback");
  app.use(express.json());
  app.use(cookieParser());
  app.use(
    "/api/admin",
    createAdminRouter(store, { google, mail, appUrl: "https://screen.test" }),
  );
  const server = await listen(app);
  servers = [server, googleServer];
  base = `http://localhost:${server.address().port}/api/admin`;
  master = (await call("POST", "/login", { email: MASTER, password: PASSWORD })).cookie;
});

after(() => {
  servers.forEach((server) => server.close());
  store.close();
});

// Each call comes from its own address, so the rate limits don't interfere.
let visitor = 0;
async function call(method, path, json, { cookie = "", ip } = {}) {
  visitor += 1;
  const res = await fetch(base + path, {
    method,
    redirect: "manual",
    headers: {
      cookie,
      "X-Forwarded-For": ip ?? `10.0.${visitor >> 8}.${visitor & 255}`,
      ...(json && { "Content-Type": "application/json" }),
    },
    body: json && JSON.stringify(json),
  });
  const setCookies = res.headers.getSetCookie();
  const pick = (name) =>
    setCookies.map((c) => c.split(";")[0]).find((c) => c.startsWith(`${name}=`) && !c.endsWith("="));
  return {
    status: res.status,
    body: await res.json().catch(() => null),
    location: res.headers.get("location"),
    setCookies,
    cookie: pick("studio_plt_admin"),
    googleCookie: pick("studio_plt_google"),
  };
}

const statusOf = async (cookie) => (await call("GET", "/overview", undefined, { cookie })).status;

async function invite(email) {
  const res = await call("POST", "/team/invites", { email }, { cookie: master });
  return { ...res, token: res.body?.invited?.link.split("#invite=")[1] };
}

async function join(email) {
  const { token } = await invite(email);
  return call("POST", "/invite/accept", { token, name: "Sam", password: PASSWORD });
}

async function googleSignIn(who, { inviteToken, tamper = {} } = {}) {
  const started = await call("POST", "/google/start", { invite: inviteToken });
  const params = new URL(started.body.url).searchParams;
  profile = { nonce: params.get("nonce"), ...who };
  const query = new URLSearchParams({ state: params.get("state"), code: "abc", ...tamper });
  return call("GET", `/google/callback?${query}`, undefined, { cookie: started.googleCookie });
}

test("an invitation works once and gives staff access without the team", async () => {
  const { body, token } = await invite(" Staff@Example.com ");
  assert.equal(body.invited.email, "staff@example.com");
  assert.equal(mails.at(-1).link, body.invited.link);
  assert.ok(!JSON.stringify(body.team).includes(token));
  assert.ok(!JSON.stringify(body.team).toLowerCase().includes("hash"));

  assert.equal((await call("POST", "/invite", { token })).body.email, "staff@example.com");
  const accept = (json) => call("POST", "/invite/accept", { token, name: "Sam", ...json });
  assert.equal((await accept({ password: "short" })).status, 400);
  const accepted = await accept({ password: PASSWORD });
  assert.equal(accepted.status, 200);
  assert.equal((await accept({ password: PASSWORD })).status, 410);

  const { cookie } = accepted;
  const overview = await call("GET", "/overview", undefined, { cookie });
  assert.equal(overview.body.user.role, "staff");
  assert.equal(overview.body.team, null);
  for (const [method, path] of [
    ["POST", "/team/invites"],
    ["DELETE", "/team/invites/1"],
    ["PUT", "/team/users/1"],
    ["DELETE", "/team/users/1"],
  ]) {
    assert.equal((await call(method, path, undefined, { cookie })).status, 403, path);
  }
  assert.equal((await invite("staff@example.com")).status, 409);
});

test("replaced, cancelled and expired invitations stop working", async (t) => {
  const check = async ({ token }) => (await call("POST", "/invite", { token })).status;
  const first = await invite("late@example.com");
  const second = await invite("late@example.com");
  assert.equal(await check(first), 410);
  assert.equal(await check(second), 200);

  const { id } = second.body.team.invites.find((i) => i.email === "late@example.com");
  await call("DELETE", `/team/invites/${id}`, undefined, { cookie: master });
  assert.equal(await check(second), 410);

  const third = await invite("late@example.com");
  assert.equal(await check(third), 200);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 3 * 24 * 60 * MINUTE });
  assert.equal(await check(third), 410);
});

test("switching off or removing staff signs them out at once", async () => {
  const email = "off@example.com";
  const { cookie } = await join(email);
  const { id } = store.getUserByEmail(email);
  const login = () => call("POST", "/login", { email, password: PASSWORD });
  const asMaster = (method, userId, json) =>
    call(method, `/team/users/${userId}`, json, { cookie: master });

  assert.equal(await statusOf(cookie), 200);
  await asMaster("PUT", id, { disabled: true });
  assert.equal(await statusOf(cookie), 401);
  assert.equal((await login()).status, 403);
  await asMaster("PUT", id, { disabled: false });
  assert.equal(await statusOf(cookie), 401); // the old session stays ended

  const back = await login();
  assert.equal(await statusOf(back.cookie), 200);
  await asMaster("DELETE", id);
  assert.equal(await statusOf(back.cookie), 401);
  assert.equal((await login()).status, 401);

  // The master can't be switched off or removed from the page.
  const masterId = store.getUserByEmail(MASTER).id;
  assert.equal((await asMaster("PUT", masterId, { disabled: true })).status, 404);
  assert.equal((await asMaster("DELETE", masterId)).status, 404);
});

test("a password code works once, and signs other devices out", async () => {
  const email = "forgot@example.com";
  const { cookie: oldDevice } = await join(email);
  mails = [];

  const known = await call("POST", "/password/code", { email });
  const unknown = await call("POST", "/password/code", { email: "nobody@example.com" });
  assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
  await call("POST", "/password/code", { email }); // too soon: sends nothing more
  assert.equal(mails.length, 1);
  const { to, code } = mails[0];
  assert.equal(to, email);
  assert.match(code, /^\d{6}$/);

  const password = "a-new-password";
  const reset = (json) => call("POST", "/password/reset", { email, code, password, ...json });
  assert.equal((await reset({ password: "short" })).status, 400);
  assert.equal((await reset({ email: MASTER })).status, 400);
  const done = await reset();
  assert.equal(done.status, 200);
  assert.equal(await statusOf(done.cookie), 200);
  assert.equal(await statusOf(oldDevice), 401);
  assert.equal((await reset()).status, 400);
  assert.equal((await call("POST", "/login", { email, password: PASSWORD })).status, 401);
  assert.equal((await call("POST", "/login", { email, password })).status, 200);
});

test("password codes stop after 5 guesses, 10 minutes, or 10 a day", async (t) => {
  const email = "guess@example.com";
  await join(email);
  mails = [];
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const send = async () => {
    t.mock.timers.tick(MINUTE);
    await call("POST", "/password/code", { email });
    return mails.at(-1).code;
  };
  const tryCode = async (code) =>
    (await call("POST", "/password/reset", { email, code, password: "a-new-password" })).status;

  const code = await send();
  const wrong = code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) assert.equal(await tryCode(wrong), 400);
  assert.equal(await tryCode(code), 400);

  const expired = await send();
  t.mock.timers.tick(10 * MINUTE);
  assert.equal(await tryCode(expired), 400);

  const replaced = await send();
  const newest = await send();
  if (replaced !== newest) assert.equal(await tryCode(replaced), 400);

  for (let i = 0; i < 10; i++) await send();
  assert.equal(mails.length, 10);
});

test("repeated requests from one address are blocked", async () => {
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    const res = await call(
      "POST",
      "/password/code",
      { email: "nobody@example.com" },
      { ip: "192.0.2.1" },
    );
    statuses.push(res.status);
  }
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);
});

test("Google signs in existing accounts only", async () => {
  const email = "google@example.com";
  await join(email);
  const signedIn = await googleSignIn({ sub: "g-1", email: "Google@Example.com" });
  assert.equal(signedIn.location, "https://screen.test/Admin");
  assert.equal(await statusOf(signedIn.cookie), 200);
  assert.ok(lastExchange.code_verifier);
  const session = signedIn.setCookies.find((c) => c.startsWith("studio_plt_admin="));
  assert.match(session, /HttpOnly; Secure; SameSite=Strict/);

  const problemWith = async (who, options) => {
    const res = await googleSignIn(who, options);
    assert.equal(res.cookie, undefined);
    return new URL(res.location).searchParams.get("google");
  };
  const good = { sub: "g-1", email };
  assert.equal(await problemWith({ sub: "g-9", email: "stranger@example.com" }), "no-account");
  // Another Google account that has taken over the address.
  assert.equal(await problemWith({ sub: "g-2", email }), "no-account");
  assert.equal(await problemWith({ ...good, email_verified: false }), "failed");
  assert.equal(await problemWith({ ...good, aud: "someone-else" }), "failed");
  assert.equal(await problemWith({ ...good, iss: "https://evil.test" }), "failed");
  assert.equal(await problemWith({ ...good, nonce: "replayed" }), "failed");
  assert.equal(await problemWith({ ...good, exp: 1 }), "failed");
  assert.equal(await problemWith(good, { tamper: { state: "forged" } }), "failed");

  const { id } = store.getUserByEmail(email);
  await call("PUT", `/team/users/${id}`, { disabled: true }, { cookie: master });
  assert.equal(await problemWith(good), "disabled");
});

test("Google can accept an invitation, but only for the invited email", async () => {
  const { token: inviteToken } = await invite("new@example.com");
  const wrong = await googleSignIn({ sub: "g-5", email: "eve@example.com" }, { inviteToken });
  assert.equal(wrong.location, `https://screen.test/Admin?google=wrong-email#invite=${inviteToken}`);
  assert.equal(wrong.cookie, undefined);

  const who = { sub: "g-6", email: "new@example.com", name: "New Person" };
  const joined = await googleSignIn(who, { inviteToken });
  assert.equal(await statusOf(joined.cookie), 200);
  const user = store.getUserByEmail("new@example.com");
  assert.deepEqual([user.name, user.role], ["New Person", "staff"]);
  // No password was chosen, so none works.
  const login = await call("POST", "/login", { email: "new@example.com", password: "" });
  assert.equal(login.status, 401);
});
