/* Christmas decorations that swing at the top left, with snow that bounces off
   them or breaks. Everything is measured in pixels of a 1920 x 1080 screen and
   scaled to the window, so it looks the same on every screen.

   snow/index.html uses this too, for snow over the whole screen and nothing else. */

const canvas = document.querySelector("canvas");
const SNOW_ONLY = canvas.hasAttribute("data-snow-only");
const COLUMN = 520; // the width of the snow beside the decorations, from the left edge

/* Snow. Each range goes from far flakes to near ones. `count` is how many fall
   behind the decorations, hit them, and fall in front of them. Only the middle
   ones touch anything; the others also keep snow below the decorations. With snow
   only, the counts are for a 1920 x 1080 screen: 100 snowflakes and 160 dots. */
const SNOWFLAKES = {
  count: SNOW_ONLY ? { behind: 33, hits: 48, front: 19 } : { behind: 18, hits: 26, front: 10 },
  size: [22, 50],
  speed: [38, 92], // pixels per second
  opacity: [0.8, 1],
  sway: 14, // sideways speed
  spin: 0.5, // fastest turn, in radians per second
  breaks: true,
};
const DOTS = {
  count: SNOW_ONLY ? { behind: 67, hits: 67, front: 26 } : { behind: 45, hits: 45, front: 18 },
  size: [6.5, 16],
  speed: [43, 97],
  opacity: [0.7, 0.95],
  sway: 12,
  spin: 0,
  breaks: false,
};
const PACE = SNOW_ONLY ? 0.8 : 1; // snow over the whole screen falls more slowly
const NEAR = { behind: [0, 0.4], hits: [0, 1], front: [0.35, 1] }; // 0 is far, 1 near
const FADE = 0.25; // share of the width over which snow fades at the right
const BREAK_AT = 45; // a snowflake hit faster than this breaks; slower, it bounces
const BOUNCE = 0.6; // how much of the hit's speed it bounces away with
const HELD = 0.8; // seconds snow can stay caught on something before it crumbles

/* The decorations, from back to front. Each hangs on a chain and swings like a
   pendulum, once every SWING seconds. ornaments.webp has 95 pictures of each,
   from one end of its swing to the other, in rows of `columns` starting at `top`.

   `path` gives x, y, scale, angle and chain angle for a place in the swing, as
   [a, b, c, d] in a + b*q + c*q^2 + d*q^3, where q goes from -1 to 1 and back.
   `center` is the point in the picture that follows the path, and `hook` is how
   far above it the chain starts. Snow hits the `radius` or the `outline`. All of
   it is for the original artwork, and SIZE shrinks it towards the corner. */
const SIZE = 0.54; // of the decorations and their swing; 1 is the original artwork
const SWING = 5.4;
const PICTURES = 95;
const ORNAMENTS = [
  {
    name: "gift",
    top: 2824, width: 144, height: 146, columns: 28,
    center: [72, 70], hook: 50, chain: "silver", phase: 0.0377,
    path: [
      [112.285, 83.204, 23.771, 0.869],
      [175.442, 31.578, -15.191, -0.494],
      [1, 0, 0, 0],
      [0.0158, -0.2319, -0.0315, -0.0076],
      [0.0208, -0.1451, -0.0404, 0],
    ],
    outline: [[-19, -57], [-42, -37], [-50, -21], [-45, 49], [-11, 58], [31, 59], [47, 28], [52, -42], [27, -49], [-8, -57]],
  },
  {
    name: "patterned ball",
    top: 2080, width: 166, height: 186, columns: 24,
    center: [83, 103], hook: 95, chain: "silver", phase: 0.2866,
    path: [
      [136.911, 102.687, 41.504, -1.109],
      [280.982, 3.957, -15.052, -0.872],
      [1.0053, 0.0224, -0.0044, 0.0208],
      [-0.0102, -0.1456, -0.0543, 0],
      [-0.011, -0.1427, -0.0586, -0.0017],
    ],
    radius: 78,
  },
  {
    name: "silver ball",
    top: 1392, width: 152, height: 172, columns: 26,
    center: [76, 96], hook: 88, chain: "silver", phase: 0.4772,
    path: [
      [197.328, 134.687, -3.776, -18.137],
      [354.149, -3.113, -22.133, 0.51],
      [1.0197, -0.0141, -0.0377, 0.0098],
      [-0.0039, -0.1805, 0.0039, 0],
      [-0.0071, -0.1897, 0.0039, 0.0137],
    ],
    radius: 71.5,
  },
  {
    name: "striped ball",
    top: 688, width: 156, height: 176, columns: 26,
    center: [78, 98], hook: 90, chain: "silver", phase: -0.0698,
    path: [
      [224.106, 122.962, 12.061, -17.041],
      [443.193, -2.863, -21.323, 1.526],
      [1.0099, -0.0039, -0.0176, 0.0143],
      [-0.0359, -0.162, -0.0174, 0],
      [-0.0367, -0.1796, -0.0212, 0.0239],
    ],
    radius: 73,
  },
  {
    name: "bell",
    top: 0, width: 152, height: 172, columns: 26,
    center: [76, 84], hook: 79, chain: "red", phase: -0.2835,
    path: [
      [248.053, 119.734, -0.172, -0.991],
      [520.777, 0.681, -11.63, 1.827],
      [1, 0, 0, 0],
      [-0.0451, -0.2114, 0.0137, 0.0012],
      [-0.0344, -0.2127, 0.0038, -0.0003],
    ],
    outline: [[-12, -79], [-20, -49], [-33, -36], [-38, -24], [-42, 24], [-63, 55], [-67, 71], [-4, 81], [5, 81], [65, 72], [64, 59], [43, 27], [38, -24], [33, -36], [21, -48], [15, -77]],
  },
];

/* chains.webp has both chains side by side, at twice their size. It is halved once
   while loading, because shrinking it that much in every frame makes it flicker. */
const CHAINS = { red: 0, silver: 14 };
const CHAIN = { width: 14, height: 580, radius: 3 };

if (SNOW_ONLY) ORNAMENTS.length = 0; // nothing to draw or hit

const ctx = canvas.getContext("2d");
const between = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

let scale = 1; // window pixels for one pixel of the 1920 x 1080 layout
let width = COLUMN; // of the snow, in layout pixels
let floor = 1080; // the bottom of the window, in layout pixels
const resize = () => {
  const sharpness = Math.min(devicePixelRatio || 1, 2);
  scale = (Math.min(innerWidth, (innerHeight * 16) / 9) / 1920) * sharpness;
  if (SNOW_ONLY) width = (innerWidth * sharpness) / scale;
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(innerHeight * sharpness);
  floor = canvas.height / scale;
};
addEventListener("resize", resize);
resize();

// ---------- Decorations ----------

// Unpacked once and kept: a plain <img> this large may be unpacked again for
// every frame, which is far too slow.
const load = async (src, options) => {
  const response = await fetch(src);
  if (!response.ok) throw new Error(`${src}: ${response.status}`);
  return createImageBitmap(await response.blob(), options);
};

const place = (ornament, seconds) => {
  const q = Math.cos(2 * Math.PI * (seconds / SWING - ornament.phase));
  const [pathX, pathY, pathSize, angle, chainAngle] = ornament.path.map(
    ([a, b, c, d]) => a + q * (b + q * (c + q * d)),
  );
  const [x, y, size] = [pathX * SIZE, pathY * SIZE, pathSize * SIZE];
  // Where the chain meets the ornament, and a point far above on the chain.
  const hookX = x + Math.sin(angle) * ornament.hook * size;
  const hookY = y - Math.cos(angle) * ornament.hook * size;
  return { q, x, y, size, angle, chainAngle, hookX, hookY };
};

const moveOrnaments = (seconds, step) => {
  for (const ornament of ORNAMENTS) {
    const now = place(ornament, seconds);
    const before = place(ornament, seconds - step);
    now.vx = (now.x - before.x) / step;
    now.vy = (now.y - before.y) / step;
    now.turn = (now.angle - before.angle) / step;
    now.chainTurn = (now.chainAngle - before.chainAngle) / step;
    now.hookVx = (now.hookX - before.hookX) / step;
    now.hookVy = (now.hookY - before.hookY) / step;
    ornament.now = now;
  }
};

// Each ornament is a mix of the two pictures nearest to this moment. All of them
// are mixed on one canvas, side by side, because switching canvases is slow.
const mix = document.createElement("canvas");
const MIX_WIDTH = 170; // room for one ornament
mix.width = MIX_WIDTH * ORNAMENTS.length;
mix.height = 190;
const mixer = mix.getContext("2d");
mixer.globalCompositeOperation = "lighter";

const mixPictures = (pictures) => {
  mixer.clearRect(0, 0, mix.width, mix.height);
  ORNAMENTS.forEach(({ now, width, height, columns, top }, i) => {
    const at = ((now.q + 1) / 2) * (PICTURES - 1);
    const first = Math.min(Math.floor(at), PICTURES - 2);
    const part = at - first;
    for (const [picture, share] of [[first, 1 - part], [first + 1, part]]) {
      mixer.globalAlpha = share;
      mixer.drawImage(
        pictures,
        (picture % columns) * width, top + Math.floor(picture / columns) * height, width, height,
        i * MIX_WIDTH, 0, width, height,
      );
    }
  });
};

const drawOrnaments = (pictures, chains) => {
  mixPictures(pictures);
  ORNAMENTS.forEach(({ now, width, height, center, chain }, i) => {
    ctx.setTransform(scale, 0, 0, scale, now.hookX * scale, now.hookY * scale);
    ctx.rotate(now.chainAngle);
    ctx.scale(SIZE, SIZE);
    ctx.drawImage(
      chains, CHAINS[chain], 0, CHAIN.width, chains.height,
      -CHAIN.width / 2, -CHAIN.height, CHAIN.width, CHAIN.height,
    );
    ctx.setTransform(scale, 0, 0, scale, now.x * scale, now.y * scale);
    ctx.rotate(now.angle);
    ctx.scale(now.size, now.size);
    ctx.drawImage(mix, i * MIX_WIDTH, 0, width, height, -center[0], -center[1], width, height);
  });
};

// ---------- Snow pictures ----------

// Each shape is drawn once, 128 x 128 around its centre, and reused. The blue
// edges keep the white visible on light backgrounds.
const shape = (paint) => {
  const image = document.createElement("canvas");
  image.width = image.height = 128;
  const pen = image.getContext("2d");
  pen.translate(64, 64);
  paint(pen);
  return image;
};

const dot = shape((pen) => {
  pen.shadowColor = "rgba(60, 105, 155, 0.75)";
  pen.shadowBlur = 16;
  pen.fillStyle = "#fff";
  pen.beginPath();
  pen.arc(0, 0, 42, 0, Math.PI * 2);
  pen.fill();
});

const ARM = 52; // length of a snowflake's arm in its picture

// Each branch of an arm is [distance from the centre, length].
const snowflake = (branches) => {
  const arm = new Path2D();
  arm.moveTo(0, 0);
  arm.lineTo(0, -ARM);
  for (const [at, length] of branches) {
    arm.moveTo(-length * 0.8, -at - length * 0.6);
    arm.lineTo(0, -at);
    arm.lineTo(length * 0.8, -at - length * 0.6);
  }
  const whole = new Path2D();
  for (let i = 0; i < 6; i++) whole.addPath(arm, new DOMMatrix().rotate(i * 60));

  const paint = (path, up) =>
    shape((pen) => {
      pen.translate(0, up);
      pen.lineCap = pen.lineJoin = "round";
      pen.lineWidth = 13;
      pen.strokeStyle = "rgba(95, 145, 195, 0.5)";
      pen.stroke(path);
      pen.lineWidth = 7;
      pen.strokeStyle = "#fff";
      pen.stroke(path);
    });
  // The single arm is what a broken snowflake leaves six of.
  return { whole: paint(whole, 0), arm: paint(arm, ARM / 2) };
};

const snowflakes = [
  snowflake([[22, 16], [36, 14]]),
  snowflake([[30, 20]]),
  snowflake([[16, 12], [28, 16], [41, 10]]),
];

// ---------- Snow ----------

// Near flakes are bigger, faster and clearer. Most are far away.
const newFlake = (kind, look, layer) => {
  const [farthest, nearest] = NEAR[layer];
  const near = farthest + Math.random() ** 2 * (nearest - farthest);
  const pick = ([far, close]) => far + near * (close - far);
  const size = pick(kind.size);
  const speed = pick(kind.speed) * PACE;
  return {
    kind,
    look,
    layer,
    image: look ? look.whole : dot,
    size,
    radius: size * 0.36,
    speed,
    opacity: pick(kind.opacity),
    x: Math.random() * width,
    y: -size - Math.random() * 120,
    vx: 0,
    vy: speed,
    angle: between(0, Math.PI * 2),
    spin: between(-kind.spin, kind.spin),
    turn: 0, // extra spin after a hit
    held: 0,
    swaySpeed: between(0.4, 1),
    phase: between(0, Math.PI * 2),
  };
};

const flakes = [];
let pieces = []; // what is left of broken snow, for a second or two

const startSnow = () => {
  const share = SNOW_ONLY ? width / 1920 : 1; // more on a wider window
  for (const kind of [SNOWFLAKES, DOTS]) {
    for (const [layer, count] of Object.entries(kind.count)) {
      for (let i = 0; i < Math.round(count * share); i++) {
        const look = kind === SNOWFLAKES ? snowflakes[i % snowflakes.length] : null;
        const flake = newFlake(kind, look, layer);
        do {
          flake.x = Math.random() * width;
          flake.y = Math.random() * floor;
        } while (layer === "hits" && ORNAMENTS.some((ornament) => touch(ornament, flake)));
        flakes.push(flake);
      }
    }
  }
};

const breakFlake = (flake, hit) => {
  const lifetime = () => between(0.9, 1.7);
  const piece = (angle, away, extra) => {
    // They fly off the surface, never into it.
    let vx = hit.vx * 0.5 + hit.nx * 45 + Math.sin(angle) * away;
    let vy = hit.vy * 0.5 + hit.ny * 45 - Math.cos(angle) * away;
    const into = (vx - hit.vx) * hit.nx + (vy - hit.vy) * hit.ny;
    if (into < 20) {
      vx += hit.nx * (20 - into);
      vy += hit.ny * (20 - into);
    }
    const life = lifetime();
    pieces.push({
      vx, vy, life, left: life, speed: 95, swaySpeed: 0, phase: 0, spin: 0,
      opacity: flake.opacity, kind: null, ...extra,
    });
  };
  for (let i = 0; flake.look && i < 6; i++) {
    const angle = flake.angle + (i * Math.PI) / 3;
    const out = (flake.size * ARM) / 256;
    piece(angle, between(35, 95), {
      image: flake.look.arm,
      size: flake.size,
      radius: flake.size * 0.1,
      x: flake.x + Math.sin(angle) * out,
      y: flake.y - Math.cos(angle) * out,
      angle,
      turn: between(-7, 7),
    });
  }
  for (let i = 0; i < (flake.look ? 7 : 3); i++) {
    const size = between(3.5, 7.5);
    piece(between(0, Math.PI * 2), between(40, 140), {
      image: dot, size, radius: size * 0.36, x: flake.x, y: flake.y, angle: 0, turn: 0,
    });
  }
};

// ---------- Hits ----------

const nearestOnLine = (x, y, ax, ay, bx, by) => {
  const dx = bx - ax;
  const dy = by - ay;
  const along = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return [ax + dx * along, ay + dy * along];
};

// How deep a flake is in an ornament, with the direction out of it (nx, ny) and
// the speed of the surface there (vx, vy). Nothing if they don't touch.
const touch = ({ now, radius, outline }, flake) => {
  const dx = flake.x - now.x;
  const dy = flake.y - now.y;
  let nx, ny, gap;
  if (radius) {
    const distance = Math.hypot(dx, dy) || 1;
    [nx, ny] = [dx / distance, dy / distance];
    gap = distance - radius * now.size;
  } else {
    if (Math.hypot(dx, dy) > 110 * now.size + flake.radius) return null;
    const cos = Math.cos(now.angle);
    const sin = Math.sin(now.angle);
    const x = (dx * cos + dy * sin) / now.size;
    const y = (dy * cos - dx * sin) / now.size;
    let inside = false;
    let best = Infinity;
    let bx, by;
    outline.forEach(([ax, ay], i) => {
      const [cx, cy] = outline[(i + 1) % outline.length];
      if (ay > y !== cy > y && x < ((cx - ax) * (y - ay)) / (cy - ay) + ax) inside = !inside;
      const [px, py] = nearestOnLine(x, y, ax, ay, cx, cy);
      const distance = Math.hypot(x - px, y - py);
      if (distance < best) [best, bx, by] = [distance, x - px, y - py];
    });
    const side = (inside ? -1 : 1) / (best || 1);
    nx = (bx * cos - by * sin) * side;
    ny = (bx * sin + by * cos) * side;
    gap = (inside ? -best : best) * now.size;
  }
  const depth = flake.radius - gap;
  if (depth <= 0) return null;
  return { nx, ny, depth, vx: now.vx - now.turn * dy, vy: now.vy + now.turn * dx };
};

const touchChain = ({ now }, flake) => {
  if (flake.y > now.hookY + flake.radius) return null;
  const topX = now.hookX + Math.sin(now.chainAngle) * CHAIN.height * SIZE;
  const topY = now.hookY - Math.cos(now.chainAngle) * CHAIN.height * SIZE;
  const [px, py] = nearestOnLine(flake.x, flake.y, now.hookX, now.hookY, topX, topY);
  const distance = Math.hypot(flake.x - px, flake.y - py) || 1;
  const depth = flake.radius + CHAIN.radius * SIZE - distance;
  if (depth <= 0) return null;
  return {
    nx: (flake.x - px) / distance,
    ny: (flake.y - py) / distance,
    depth,
    vx: now.hookVx - now.chainTurn * (py - now.hookY),
    vy: now.hookVy + now.chainTurn * (px - now.hookX),
  };
};

// Returns the hit that breaks the flake, if there is one.
const collide = (flake, step) => {
  let caught = null;
  for (const ornament of ORNAMENTS) {
    for (const find of [touch, touchChain]) {
      const hit = find(ornament, flake);
      if (!hit) continue;
      const relX = flake.vx - hit.vx;
      const relY = flake.vy - hit.vy;
      const speed = -(relX * hit.nx + relY * hit.ny);
      if (flake.kind?.breaks && find === touch && speed > BREAK_AT) return hit;
      caught = hit;
      flake.x += hit.nx * hit.depth;
      flake.y += hit.ny * hit.depth;
      if (speed > 0) {
        const push = speed * (1 + BOUNCE) + 12;
        flake.vx += hit.nx * push;
        flake.vy += hit.ny * push;
        const slide = relY * hit.nx - relX * hit.ny;
        if (flake.look) flake.turn = clamp(flake.turn + slide * 0.03, -5, 5);
      }
    }
  }
  flake.held = caught ? flake.held + step : Math.max(0, flake.held - step / 2);
  return flake.kind && flake.held > HELD ? caught : null;
};

// Air: after a hit, everything slowly returns to its own way of falling.
const fall = (flake, seconds, step) => {
  const sway = Math.sin(seconds * flake.swaySpeed + flake.phase) * (flake.kind?.sway ?? 0);
  const drag = Math.min(1, step * 1.7);
  flake.vx += (sway - flake.vx) * drag;
  flake.vy += (flake.speed - flake.vy) * drag;
  flake.x += flake.vx * step;
  flake.y += flake.vy * step;
  flake.turn *= 1 - Math.min(1, step * 0.9);
  flake.angle += (flake.spin + flake.turn) * step;
};

const moveSnow = (seconds, step) => {
  flakes.forEach((flake, i) => {
    fall(flake, seconds, step);
    const hit = flake.layer === "hits" ? collide(flake, step) : null;
    if (hit) breakFlake(flake, hit);
    const gone = flake.y > floor + flake.size || flake.x < -flake.size || flake.x > width + flake.size;
    if (hit || gone) flakes[i] = newFlake(flake.kind, flake.look, flake.layer);
  });
  for (const piece of pieces) {
    fall(piece, seconds, step);
    collide(piece, step);
    piece.left -= step;
  }
  pieces = pieces.filter((piece) => piece.left > 0);
};

const drawFlake = ({ image, size, x, y, angle, opacity, life, left }) => {
  // Gone before the column's right edge, so the snow has no visible border.
  const edge = SNOW_ONLY ? 1 : clamp((width - x - size / 2) / (width * FADE), 0, 1);
  const age = life ? Math.min(1, (left / life) * 1.6) : 1;
  ctx.globalAlpha = opacity * edge * age;
  ctx.setTransform(scale, 0, 0, scale, x * scale, y * scale);
  ctx.rotate(angle);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
};

const drawSnow = (layer) => {
  for (const flake of flakes) if (flake.layer === layer) drawFlake(flake);
};

// ---------- Run ----------

const start = async () => {
  const [pictures, chains] = SNOW_ONLY ? [] : await Promise.all([
    load("ornaments.webp"),
    load("chains.webp", { resizeHeight: CHAIN.height, resizeQuality: "high" }),
  ]);
  let clock = 0;
  let last = null;
  moveOrnaments(clock, 1 / 60);
  startSnow();

  const frame = (ms) => {
    // After a pause (a hidden tab, say) it continues where it was.
    const passed = Math.min((ms - (last ?? ms)) / 1000, 0.1);
    last = ms;
    const steps = Math.ceil(passed * 60 - 0.2);
    for (let i = 0; i < steps; i++) {
      clock += passed / steps;
      moveOrnaments(clock, passed / steps);
      moveSnow(clock, passed / steps);
    }

    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawSnow("behind");
    ctx.globalAlpha = 1;
    if (!SNOW_ONLY) drawOrnaments(pictures, chains);
    drawSnow("hits");
    for (const piece of pieces) drawFlake(piece);
    drawSnow("front");
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};
start();
