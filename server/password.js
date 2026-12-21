import crypto from "crypto";
import { promisify } from "util";

const scrypt = promisify(crypto.scrypt);
const KEY_LENGTH = 64;

export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 200;

export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) return "That password is too long.";
  return null;
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEY_LENGTH);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

// With nothing stored it still does the work and then fails, so the time taken
// doesn't reveal which emails have an account.
const NOTHING_STORED = `${"0".repeat(32)}:${"0".repeat(KEY_LENGTH * 2)}`;

export async function verifyPassword(password, stored) {
  const [salt, key] = (stored || NOTHING_STORED).split(":").map((part) => Buffer.from(part, "hex"));
  const candidate = await scrypt(password, salt, KEY_LENGTH);
  return crypto.timingSafeEqual(candidate, key) && Boolean(stored);
}
