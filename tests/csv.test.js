import assert from "node:assert/strict";
import test from "node:test";
import {
  formatTime12,
  parseCsv,
  parseLeaderboardRows,
  parseRoutineRows,
  parseTime,
  toCsv,
} from "../server/csv.js";

const leaderboard = (text) => parseLeaderboardRows(parseCsv(text));
const routine = (text) => parseRoutineRows(parseCsv(text));

test("reads a Momence report and skips the tier dividers", () => {
  const { members, errors } = leaderboard(
    "First name,Last name,Total visits\n100+,,\nAnn,Lee,129\n50+,,\nSu Vern , De Costa ,97\n",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(members, [
    { firstName: "Ann", lastName: "Lee", visits: 129 },
    { firstName: "Su Vern", lastName: "De Costa", visits: 97 },
  ]);
});

test("accepts the sheet layout, a BOM, CRLF and quoted cells", () => {
  const { members, errors } = leaderboard(
    '\uFEFFHEADER1,Leaderboard\r\nHEADER2,Milestones\r\n\r\nFirst Name,Last Name,Total Visits\r\n"Ann ""Annie""","Lee, Jr",5\r\n',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(members, [{ firstName: 'Ann "Annie"', lastName: "Lee, Jr", visits: 5 }]);
});

test("rejects a wrong file and reports the row of a bad value", () => {
  assert.match(leaderboard("a,b\n1,2\n").errors[0], /needs these columns/);
  assert.match(leaderboard("First name,Last name,Total visits\n").errors[0], /no members/);
  assert.match(
    leaderboard("First name,Last name,Total visits\nAnn,Lee,many\n").errors[0],
    /^Row 2: "many"/,
  );
});

test("reads class times", () => {
  assert.equal(parseTime("6:00 AM"), "06:00");
  assert.equal(parseTime("12:30 PM"), "12:30");
  assert.equal(parseTime("12:05am"), "00:05");
  assert.equal(parseTime("18:30"), "18:30");
  for (const bad of ["", "25:00", "13:00 PM", "6:75 AM", "6:00m", "noon"]) {
    assert.equal(parseTime(bad), null, bad);
  }
  assert.equal(formatTime12("00:05"), "12:05 AM");
  assert.equal(formatTime12("18:30"), "6:30 PM");
});

test("reads a routine, skipping blank rows but not incomplete ones", () => {
  const header = "DayOfWeek,ClassName,Instructor,StartTime,Duration\n";
  const good = routine(`${header}Monday,Soul,Amy,6:00 AM,50\n,,,,\nsat,Origins,,9:00 AM,45\n`);
  assert.deepEqual(good.errors, []);
  assert.equal(good.classes.length, 2);
  assert.equal(good.classes[1].dayOfWeek, "Saturday");

  const bad = routine(`${header}Mondey,Soul,Amy,6:00 AM,50\nMonday,Soul,Amy,6:00 AM,0\n`);
  assert.equal(bad.errors.length, 2);
  assert.match(bad.errors[0], /^Row 2: "Mondey"/);
});

test("CSV output reads back unchanged", () => {
  const rows = [["a,b", 'say "hi"', "plain"]];
  assert.deepEqual(parseCsv(toCsv(rows)), rows);
});
