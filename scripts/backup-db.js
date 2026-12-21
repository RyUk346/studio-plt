// Safe copy of the live database: npm run db:backup -- /path/to/backups
// Keeps the newest 14 copies in that folder.
import "dotenv/config";
import fs from "fs";
import path from "path";
import { DEFAULT_DB_PATH, openDatabase } from "../server/db.js";

const KEEP = 14;
const folder =
  process.argv[2] ||
  path.join(path.dirname(process.env.DB_PATH || DEFAULT_DB_PATH), "backups");
fs.mkdirSync(folder, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const file = path.join(folder, `studio-plt-${stamp}.sqlite`);

const store = openDatabase();
await store.backup(file);
store.close();

const copies = fs
  .readdirSync(folder)
  .filter((name) => /^studio-plt-\d{4}-.*\.sqlite$/.test(name))
  .sort();
for (const name of copies.slice(0, -KEEP)) fs.unlinkSync(path.join(folder, name));

console.log(`Backed up to ${file}`);
