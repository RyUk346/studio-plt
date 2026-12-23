import { isFor } from "../../server/messageOptions";
import { fromUkInput, toUkInput } from "../utils/ukTime";

const DAY_MS = 24 * 60 * 60 * 1000;

/* A draft is a message as the editor holds it: the same fields the server
   stores, except that times are the values of datetime-local inputs. */
const LOOK = {
  screen: "both",
  font: "classic",
  animation: "rise",
  align: "right",
  background: "none",
  countdown: null,
  link: null,
};

const line = (text, look) => [{ text, bold: true, ...look }];
const GOLD = "#ffd700";

// `messages` is sorted newest start first, and the latest to start wins.
export const currentOn = (messages, screen, now) =>
  messages.find((m) => isFor(m, screen) && m.from <= now && m.to > now);

export const blankDraft = (now) => ({
  ...LOOK,
  lines: [],
  from: toUkInput(now),
  to: toUkInput(now + DAY_MS),
});

export const draftFrom = (message) => ({
  ...LOOK,
  screen: message.screen,
  lines: message.lines,
  font: message.font,
  animation: message.animation,
  align: message.align,
  background: message.background,
  countdown: message.countdown,
  link: message.link,
  from: toUkInput(message.from),
  to: toUkInput(message.to),
});

export const payloadFrom = (draft) => ({
  ...draft,
  from: fromUkInput(draft.from),
  to: fromUkInput(draft.to),
});

// "2026-12-21" → "2026-12-22T00:00", so a message stays up for all of that day.
export const endOfDay = (date) =>
  `${new Date(Date.parse(date) + DAY_MS).toISOString().slice(0, 10)}T00:00`;

/* Ready-made messages. Each returns what differs from a blank draft. */
export const TEMPLATES = {
  "New Year countdown": (now) => {
    const year = Number(toUkInput(now).slice(0, 4)) + 1;
    return {
      lines: [line("Don’t count the days."), line("Make the days count.")],
      countdown: { name: String(year), date: `${year}-01-01` },
      to: endOfDay(`${year}-01-01`),
    };
  },
  Offer: () => ({
    lines: [
      line("New Year offers are live", { size: "large" }),
      [{ text: "Scan to see them" }],
    ],
    background: "red",
    animation: "slide",
    link: "https://studioplt.com/",
  }),
  Birthday: () => ({
    lines: [line("Happy birthday, NAME!", { size: "large" }), [{ text: "From all of us at Studio PLT" }]],
    font: "handwritten",
    animation: "pop",
  }),
  "Bring a friend": () => ({
    lines: [line("Bring a friend this week"), [{ text: "Ask at the desk to find out more" }]],
    font: "modern",
  }),
  "Ask for a review": () => ({
    lines: [line("Enjoyed your class?"), [{ text: "Scan to leave us a review" }]],
    font: "modern",
    link: "https://",
  }),
};

// The screen is public, so it only gets a first name and an initial.
export const screenName = ({ firstName, lastName }) =>
  lastName ? `${firstName} ${lastName[0].toUpperCase()}.` : firstName;

export const congratulation = (member) => ({
  lines: [
    line(`Well done, ${screenName(member)}!`, { size: "large", color: GOLD }),
    [{ text: `${member.milestone} visits and counting` }],
  ],
  animation: "shine",
});

/* ── The text editor's document ⇄ lines ─────────────────────────────── */
export const docFromLines = (lines) => ({
  type: "doc",
  content: (lines.length ? lines : [[]]).map((pieces) => ({
    type: "paragraph",
    content: pieces.map(({ text, bold, italic, underline, color, size }) => ({
      type: "text",
      text,
      marks: [
        bold && { type: "bold" },
        italic && { type: "italic" },
        underline && { type: "underline" },
        (color || size) && {
          type: "textStyle",
          attrs: { color: color ?? null, size: size ?? null },
        },
      ].filter(Boolean),
    })),
  })),
});

export const linesFromDoc = (doc) =>
  (doc.content ?? [])
    .map((paragraph) =>
      (paragraph.content ?? []).map(({ text, marks = [] }) => {
        const piece = { text };
        for (const { type, attrs } of marks) {
          if (type !== "textStyle") piece[type] = true;
          else {
            if (attrs.color) piece.color = attrs.color;
            if (attrs.size) piece.size = attrs.size;
          }
        }
        return piece;
      }),
    )
    .filter((pieces) => pieces.some((piece) => piece.text.trim()));
