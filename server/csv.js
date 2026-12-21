/* CSV reading and validation for the admin uploads. Nothing here touches the
   database: a file is either fully understood or rejected with row numbers. */

const DAYS = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

const HEADER_SEARCH_ROWS = 10;

// Splits CSV text into rows of trimmed cells, honouring quoted cells.
export function parseCsv(text = "") {
  const input = String(text).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) {
      cell = "";
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell]);

  return rows.map((r) => r.map((c) => c.replace(/\s+/g, " ").trim()));
}

export function toCsv(rows) {
  const escape = (value) => {
    const text = String(value ?? "");
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return rows.map((r) => r.map(escape).join(",")).join("\r\n") + "\r\n";
}

const normaliseHeader = (cell = "") => cell.toLowerCase().replace(/[^a-z]/g, "");

// Finds the header row and returns a reader for the named columns. Matching
// ignores case and spaces: Momence writes "First name", the sheet "First Name".
function locateColumns(rows, columns) {
  for (let i = 0; i < Math.min(rows.length, HEADER_SEARCH_ROWS); i++) {
    const headers = rows[i].map(normaliseHeader);
    const indexes = columns.map((c) => headers.indexOf(normaliseHeader(c)));
    if (indexes.every((index) => index !== -1)) {
      return { headerRow: i, read: (row) => indexes.map((index) => row[index] || "") };
    }
  }
  return null;
}

const missingColumns = (columns) => ({
  errors: [`The file needs these columns: ${columns.join(", ")}.`],
});

const LEADERBOARD_COLUMNS = ["First name", "Last name", "Total visits"];

export function parseLeaderboardRows(rows) {
  const located = locateColumns(rows, LEADERBOARD_COLUMNS);
  if (!located) return { members: [], ...missingColumns(LEADERBOARD_COLUMNS) };

  const members = [];
  const errors = [];

  rows.slice(located.headerRow + 1).forEach((row, i) => {
    const rowNumber = located.headerRow + i + 2;
    const [firstName, lastName, visitsText] = located.read(row);

    if (!firstName && !lastName && !visitsText) return;
    if (/^\d+\s*\+$/.test(firstName) && !lastName && !visitsText) return; // "100+" divider

    if (!firstName && !lastName) {
      errors.push(`Row ${rowNumber}: the name is missing.`);
    } else if (!/^\d+$/.test(visitsText)) {
      errors.push(`Row ${rowNumber}: "${visitsText}" is not a valid number of visits.`);
    } else if (Number(visitsText) > 0) {
      members.push({ firstName, lastName, visits: Number(visitsText) });
    }
  });

  if (!members.length && !errors.length) errors.push("The file has no members in it.");
  return { members, errors };
}

export const ROUTINE_COLUMNS = [
  "DayOfWeek",
  "ClassName",
  "Instructor",
  "StartTime",
  "Duration",
];

// Accepts "6:00 AM", "6:00am", "18:30" and "18:30:00". Returns "HH:MM" or null.
export function parseTime(text = "") {
  const match = String(text)
    .trim()
    .match(/^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([ap])\.?m\.?)?$/i);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toLowerCase();

  if (minute > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23) return null;

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

// "18:30" → "6:30 PM", the format the sheet used and the screen reads.
export function formatTime12(time) {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

// Validates one class, from a CSV row or the admin form.
export function validateClass(input = {}) {
  const text = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const dayText = text(input.dayOfWeek).toLowerCase();
  const day = DAYS[dayText.slice(0, 3)];
  const dayOfWeek =
    day && (dayText.length === 3 || dayText === day.toLowerCase()) ? day : null;
  const className = text(input.className);
  const startTime = parseTime(input.startTime);
  const durationText = text(input.duration);
  const duration = /^\d+$/.test(durationText) ? Number(durationText) : 0;

  if (!dayOfWeek) return { error: `"${text(input.dayOfWeek)}" is not a day of the week.` };
  if (!className) return { error: "The class name is missing." };
  if (!startTime) {
    return { error: `"${text(input.startTime)}" is not a valid start time, e.g. 6:30 PM.` };
  }
  if (duration < 1 || duration > 600) {
    return { error: `"${durationText}" is not a valid duration in minutes.` };
  }

  return {
    item: { dayOfWeek, className, instructor: text(input.instructor), startTime, duration },
  };
}

export function parseRoutineRows(rows) {
  const located = locateColumns(rows, ROUTINE_COLUMNS);
  if (!located) return { classes: [], ...missingColumns(ROUTINE_COLUMNS) };

  const classes = [];
  const errors = [];

  rows.slice(located.headerRow + 1).forEach((row, i) => {
    const cells = located.read(row);
    if (cells.every((cell) => !cell)) return;

    const [dayOfWeek, className, instructor, startTime, duration] = cells;
    const { item, error } = validateClass({
      dayOfWeek,
      className,
      instructor,
      startTime,
      duration,
    });
    if (error) errors.push(`Row ${located.headerRow + i + 2}: ${error}`);
    else classes.push(item);
  });

  if (!classes.length && !errors.length) errors.push("The file has no classes in it.");
  return { classes, errors };
}
