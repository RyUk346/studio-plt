import assert from "node:assert/strict";
import test from "node:test";
import { daysUntil, formatUkRange, fromUkInput, minutesUntil, toUkInput } from "../src/utils/ukTime.js";

test("reads and writes UK time in winter, summer and around clock changes", () => {
  for (const [input, utc] of [
    ["2026-12-21T17:00", "2026-12-21T17:00Z"],
    ["2026-07-01T17:00", "2026-07-01T16:00Z"],
    ["2026-03-29T00:30", "2026-03-29T00:30Z"], // clocks go forward at 01:00
    ["2026-03-29T02:30", "2026-03-29T01:30Z"],
    ["2026-10-25T00:30", "2026-10-24T23:30Z"], // clocks go back at 02:00
    ["2026-10-25T03:00", "2026-10-25T03:00Z"],
  ]) {
    assert.equal(fromUkInput(input), Date.parse(utc), input);
    assert.equal(toUkInput(Date.parse(utc)), input);
  }
  assert.ok(Number.isNaN(fromUkInput("")));
});

test("only repeats the day when the range crosses midnight", () => {
  const start = Date.parse("2026-12-21T17:00Z");
  assert.equal(formatUkRange(start, start + 3_600_000), "Mon 21 Dec, 5:00 PM to 6:00 PM");
  assert.equal(
    formatUkRange(start, start + 86_400_000),
    "Mon 21 Dec, 5:00 PM to Tue 22 Dec, 5:00 PM",
  );
});

test("counts days down at UK midnight, whatever the season", () => {
  const until = (date, iso) => daysUntil(date, Date.parse(iso));
  assert.equal(until("2027-01-01", "2026-12-21T12:00Z"), 11);
  assert.equal(until("2027-01-01", "2026-12-31T23:59Z"), 1);
  assert.equal(until("2027-01-01", "2027-01-01T00:00Z"), 0);
  assert.equal(until("2027-01-01", "2027-01-02T00:00Z"), -1);
  // In summer, UK midnight is 11pm UTC.
  assert.equal(until("2026-07-10", "2026-07-08T22:59Z"), 2);
  assert.equal(until("2026-07-10", "2026-07-08T23:00Z"), 1);
  assert.equal(until("2026-11-01", "2026-10-24T12:00Z"), 8);
});

test("counts the last day down in minutes to UK midnight", () => {
  const until = (date, iso) => minutesUntil(date, Date.parse(iso));
  assert.equal(until("2027-01-01", "2026-12-31T00:00Z"), 24 * 60);
  assert.equal(until("2027-01-01", "2026-12-31T18:40Z"), 5 * 60 + 20);
  assert.equal(until("2027-01-01", "2026-12-31T23:59:59Z"), 1);
  assert.equal(until("2027-01-01", "2027-01-01T00:00Z"), 0);
  assert.equal(until("2026-07-10", "2026-07-09T22:00Z"), 60); // summer time
  assert.equal(until("2026-10-26", "2026-10-24T23:00Z"), 25 * 60); // clocks go back
});
