import { formatTime12 } from "./csv.js";

/* Shapes the stored data exactly as the board's hooks expect it, i.e. the same
   JSON /api/sheets returned when it read from Google Sheets. */

// This endpoint is public, so it only sends what the board shows: first name
// plus the initial of the last word of the full name.
function publicName({ firstName, lastName }) {
  const parts = `${firstName} ${lastName}`.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || "";
  return `${parts[0]} ${[...parts[parts.length - 1]][0]}`;
}

export function leaderboardForScreen(store) {
  const { heading, subheading, gold, silver, bronze } = store.getSettings();
  return {
    heading,
    subheading,
    leaders: store
      .getMembers()
      .map((m) => ({ id: m.id, name: publicName(m), visits: m.visits })),
    milestones: { gold, silver, bronze },
  };
}

export function routineForScreen(store) {
  return store.getRoutine().map((item) => ({
    id: item.id,
    dayOfWeek: item.dayOfWeek,
    title: item.className,
    instructor: item.instructor,
    startTime: formatTime12(item.startTime),
    duration: item.duration,
  }));
}
