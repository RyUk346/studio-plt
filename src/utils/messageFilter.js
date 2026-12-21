/* Review text check: split into words, then flag a word only if it STARTS with
   a core profanity. That still catches "fucking" and "shitty" without tripping
   on ordinary words such as "absolutely" or "legit". OpenAI moderation on the
   server sits behind this.

   Duplicated in server.js. Keep the two lists in step. */
const coreProfanity = [
  "fuck",
  "fuk",
  "shit",
  "bitch",
  "bastard",
  "asshole",
  "arsehole",
  "ashole",
  "cunt",
  "dick",
  "piss",
  "slut",
  "whore",
];

export function isReviewTextSafe(text = "") {
  const words = String(text)
    .toLowerCase()
    // Leetspeak, but WITHOUT collapsing word boundaries.
    .replace(/[@4]/g, "a")
    .replace(/[!1|]/g, "i")
    .replace(/[$5]/g, "s")
    .replace(/[0]/g, "o")
    .replace(/[3]/g, "e")
    .replace(/[7]/g, "t")
    .split(/[^a-z]+/)
    .filter(Boolean)
    // Collapse stretched letters per word: "fuuuuck" → "fuck".
    .map((word) => word.replace(/(.)\1+/g, "$1"));

  return !words.some((word) =>
    coreProfanity.some((bad) =>
      word.startsWith(bad.replace(/(.)\1+/g, "$1")),
    ),
  );
}
