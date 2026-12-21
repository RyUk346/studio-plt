// Creates the master admin, or resets their password: npm run admin:master
import "dotenv/config";
import readline from "readline/promises";
import { Writable } from "stream";
import { cleanEmail, cleanName } from "../server/auth.js";
import { openDatabase } from "../server/db.js";
import { MIN_PASSWORD_LENGTH, hashPassword, passwordProblem } from "../server/password.js";

// Discards what readline prints while a password is being typed.
let hidden = false;
const output = new Writable({
  write(chunk, encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = readline.createInterface({
  input: process.stdin,
  output,
  terminal: process.stdin.isTTY,
});
const lines = rl[Symbol.asyncIterator]();

async function ask(label, { hide = false } = {}) {
  hidden = false;
  rl.setPrompt(label);
  rl.prompt();
  hidden = hide;
  const { value = "" } = await lines.next();
  if (hide) process.stdout.write("\n");
  return value;
}

async function readMaster() {
  const email = cleanEmail(await ask("Master admin's email: "));
  if (!email) throw new Error("that isn't a valid email address.");
  const name = cleanName(await ask("Their name: "));
  if (!name) throw new Error("a name is needed.");
  const password = await ask(`Password (at least ${MIN_PASSWORD_LENGTH} characters): `, {
    hide: true,
  });
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  if (password !== (await ask("Type it again: ", { hide: true }))) {
    throw new Error("the two passwords don't match.");
  }
  return { email, name, passwordHash: await hashPassword(password) };
}

try {
  const master = await readMaster();
  const store = openDatabase();
  store.saveMaster(master);
  store.close();
  console.log(`Saved. ${master.email} can now sign in as the master admin.`);
} catch (error) {
  console.error(`Not saved: ${error.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
