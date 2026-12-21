// One-time copy of the Google Sheet into SQLite: npm run db:import-sheet
// Refuses to run on a database that already has data unless --force is added.
import "dotenv/config";
import { openDatabase } from "../server/db.js";
import { parseLeaderboardRows, parseRoutineRows } from "../server/csv.js";

const { GOOGLE_API_KEY, BRANCH_SHEET_ID } = process.env;

async function readTab(range) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${BRANCH_SHEET_ID}/values/${encodeURIComponent(range)}?key=${GOOGLE_API_KEY}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || `Google Sheets HTTP ${res.status}`);
  return (data.values || []).map((row) =>
    row.map((cell) => String(cell).replace(/\s+/g, " ").trim()),
  );
}

const [leaderboardRows, routineRows] = await Promise.all([
  readTab("Leaderboard!A:F"),
  readTab("Class Routine!A:E"),
]);

// The sheet has leftover names with no visit count below the real list. The
// board always ignored them, so they are left out here (dividers like "100+"
// are not counted).
const hasVisits = (row) => Boolean(row[2]);
const leftovers = leaderboardRows
  .slice(4)
  .filter((row) => row[0] && !hasVisits(row) && !/^\d+\+$/.test(row[0]));

const { members, errors: memberErrors } = parseLeaderboardRows(
  leaderboardRows.filter((row, i) => i < 4 || hasVisits(row)),
);
const { classes, errors: classErrors } = parseRoutineRows(routineRows);
const errors = [
  ...memberErrors.map((e) => `Leaderboard: ${e}`),
  ...classErrors.map((e) => `Class Routine: ${e}`),
];

const store = openDatabase();
const hasData = store.listUploads().length > 0 || store.getRoutine().length > 0;

if (errors.length) {
  console.error("Nothing imported. Fix these in the sheet first:\n" + errors.join("\n"));
  process.exitCode = 1;
} else if (hasData && !process.argv.includes("--force")) {
  console.error("Nothing imported: the database already has data. Add --force to replace it.");
  process.exitCode = 1;
} else {
  const cell = (row, column) => leaderboardRows[row]?.[column] || undefined;
  const milestone = (row) => (Number(cell(row, 5)) > 0 ? Number(cell(row, 5)) : undefined);
  store.saveSettings({
    heading: cell(0, 1),
    subheading: cell(1, 1),
    gold: milestone(0),
    silver: milestone(1),
    bronze: milestone(2),
  });
  store.addUpload("Google Sheet", members);
  store.replaceRoutine(classes);
  console.log(`Imported ${members.length} members and ${classes.length} classes.`);
  if (leftovers.length) {
    console.log(`Skipped ${leftovers.length} names that have no visit count.`);
  }
  console.log("Settings:", store.getSettings());
}
store.close();
