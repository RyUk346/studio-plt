import {
  ALIGNMENTS,
  ANIMATIONS,
  BACKGROUNDS,
  COLOR_PATTERN,
  FONTS,
  MAX_LINES,
  MAX_LINE_LENGTH,
  SHOW_ON,
  SIZES,
} from "./messageOptions.js";
import { daysUntil } from "../src/utils/ukTime.js";

/* Messages staff put on the screens, each for a chosen time: along the bottom
   of the reception screen, the studio screen or both. If two overlap on the same
   screen, the one that starts later shows.

   A line is a list of pieces of text, each with its own look:
   [{ text, bold, italic, underline, color, size }] */

const MAX_SPAN_MS = 366 * 24 * 60 * 60 * 1000;
const MAX_NAME_LENGTH = 40;
const MAX_LINK_LENGTH = 500;

const isRealDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().startsWith(value);

function cleanPiece(piece) {
  const clean = { text: String(piece?.text ?? "").replace(/\s+/g, " ") };
  for (const style of ["bold", "italic", "underline"]) {
    if (piece?.[style] === true) clean[style] = true;
  }
  if (COLOR_PATTERN.test(piece?.color)) clean.color = piece.color;
  if (Object.hasOwn(SIZES, piece?.size)) clean.size = piece.size;
  return clean;
}

function cleanLine(line) {
  const pieces = (Array.isArray(line) ? line : []).map(cleanPiece).filter((p) => p.text);
  if (pieces.length) {
    pieces[0].text = pieces[0].text.trimStart();
    pieces.at(-1).text = pieces.at(-1).text.trimEnd();
  }
  return pieces.filter((p) => p.text);
}

export const lineText = (line) => line.map((piece) => piece.text).join("");

const pick = (options, value, fallback) => (Object.hasOwn(options, value) ? value : fallback);

function cleanLink(value) {
  try {
    const url = new URL(String(value).trim());
    return ["https:", "http:"].includes(url.protocol) && url.href.length <= MAX_LINK_LENGTH
      ? url.href
      : null;
  } catch {
    return null;
  }
}

// Checks and tidies what the editor sends. Times are in ms.
export function validateMessage(body = {}) {
  const lines = (Array.isArray(body.lines) ? body.lines : [])
    .map(cleanLine)
    .filter((line) => line.length);
  const message = {
    lines,
    screen: pick(SHOW_ON, body.screen, "reception"),
    font: pick(FONTS, body.font, "classic"),
    animation: pick(ANIMATIONS, body.animation, "rise"),
    align: pick(ALIGNMENTS, body.align, "right"),
    background: pick(BACKGROUNDS, body.background, "none"),
    countdown: null,
    link: null,
    from: Math.round(Number(body.from)),
    to: Math.round(Number(body.to)),
  };

  if (!lines.length && !body.countdown) return { error: "Type a message or add a countdown." };
  if (lines.length > MAX_LINES) return { error: `Use up to ${MAX_LINES} lines.` };
  if (lines.some((line) => lineText(line).length > MAX_LINE_LENGTH)) {
    return { error: `Use up to ${MAX_LINE_LENGTH} characters per line.` };
  }

  if (body.countdown) {
    const name = String(body.countdown.name ?? "").replace(/\s+/g, " ").trim();
    const date = String(body.countdown.date ?? "");
    if (!name) return { error: "Say what the countdown is for." };
    if (name.length > MAX_NAME_LENGTH) {
      return { error: `Use up to ${MAX_NAME_LENGTH} characters for what the countdown is for.` };
    }
    if (!isRealDate(date)) return { error: "Pick the date to count down to." };
    if (message.from > 0 && daysUntil(date, message.from) < 0) {
      return { error: "The countdown date has to be after the message starts." };
    }
    message.countdown = { name, date };
  }

  if (body.link) {
    message.link = cleanLink(body.link);
    if (!message.link) {
      return { error: "The QR code needs a full web address, starting with https://" };
    }
  }

  const { from, to } = message;
  if (!(from > 0) || !(to > 0)) return { error: "Pick when it starts and ends." };
  if (to <= from) return { error: "It has to end after it starts." };
  if (to <= Date.now()) return { error: "That time is already over." };
  if (to - from > MAX_SPAN_MS) return { error: "Use up to a year at a time." };

  return { message };
}

/* What the screen gets. The QR code goes through our own address so scans can
   be counted, unless this server has no public address for phones to reach. */
export function messageForScreen(message, appUrl) {
  if (!message) return null;
  const { link, scans: _, ...rest } = message;
  const isPublic = !/^https?:\/\/(localhost|127\.|\[::1\])/.test(appUrl);
  return { ...rest, qr: link && isPublic ? `${appUrl}/api/go/${message.id}` : link };
}
