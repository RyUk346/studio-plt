/* What a message can look like. Used by the server to check messages and by
   the admin panel to offer the choices. The looks themselves are in
   src/component/messageStrip.css. */

export const MAX_LINES = 3;
export const MAX_LINE_LENGTH = 80;

export const FONTS = {
  classic: "Classic",
  modern: "Modern",
  elegant: "Elegant",
  handwritten: "Handwritten",
  poster: "Poster",
};

export const ANIMATIONS = {
  rise: "Rise",
  fade: "Fade",
  slide: "Slide in",
  pop: "Pop",
  typewriter: "Typewriter",
  shine: "Shine",
  pulse: "Pulse",
};

export const ALIGNMENTS = { left: "Left", center: "Center", right: "Right" };

export const BACKGROUNDS = { none: "None", dark: "Dark", light: "Light", red: "Red" };

// Compared with normal text.
export const SIZES = { small: "Small", large: "Large", huge: "Extra large" };

export const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
