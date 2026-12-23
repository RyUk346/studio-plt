/* Snow over the whole screen. Everything is measured in pixels of a 1920 x 1080
   screen and scaled to the window, so it looks the same on every screen. */

/* Each range goes from far flakes to near ones. `groups` says how many there are
   on a 1920 x 1080 screen, as [count, farthest, nearest], where 0 is far and 1 is
   near. That makes 100 snowflakes and 160 dots. */
const SNOWFLAKES = {
  groups: [[33, 0, 0.4], [48, 0, 1], [19, 0.35, 1]],
  size: [22, 50],
  speed: [30, 74], // pixels per second
  opacity: [0.8, 1],
  sway: 13, // sideways speed
  spin: 0.5, // fastest turn, in radians per second
};
const DOTS = {
  groups: [[67, 0, 0.4], [67, 0, 1], [26, 0.35, 1]],
  size: [6.5, 16],
  speed: [34, 78],
  opacity: [0.7, 0.95],
  sway: 11,
  spin: 0,
};

const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
const between = (min, max) => min + Math.random() * (max - min);

let scale = 1; // window pixels for one pixel of the 1920 x 1080 layout
let width = 1920; // of the window, in layout pixels
let height = 1080;
const resize = () => {
  const sharpness = Math.min(devicePixelRatio || 1, 2);
  scale = (Math.min(innerWidth, (innerHeight * 16) / 9) / 1920) * sharpness;
  canvas.width = Math.round(innerWidth * sharpness);
  canvas.height = Math.round(innerHeight * sharpness);
  width = canvas.width / scale;
  height = canvas.height / scale;
};
addEventListener("resize", resize);
resize();

// ---------- Pictures ----------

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

  return shape((pen) => {
    pen.lineCap = pen.lineJoin = "round";
    pen.lineWidth = 13;
    pen.strokeStyle = "rgba(95, 145, 195, 0.5)";
    pen.stroke(whole);
    pen.lineWidth = 7;
    pen.strokeStyle = "#fff";
    pen.stroke(whole);
  });
};

const snowflakes = [
  snowflake([[22, 16], [36, 14]]),
  snowflake([[30, 20]]),
  snowflake([[16, 12], [28, 16], [41, 10]]),
];

// ---------- Snow ----------

// Near flakes are bigger, faster and clearer. Most are far away.
const newFlake = (kind, image, farthest, nearest) => {
  const near = farthest + Math.random() ** 2 * (nearest - farthest);
  const pick = ([far, close]) => far + near * (close - far);
  return {
    image,
    size: pick(kind.size),
    speed: pick(kind.speed),
    opacity: pick(kind.opacity),
    x: Math.random() * width,
    y: Math.random() * height,
    angle: between(0, Math.PI * 2),
    spin: between(-kind.spin, kind.spin),
    sway: kind.sway,
    swaySpeed: between(0.4, 1),
    phase: between(0, Math.PI * 2),
  };
};

const flakes = [];
for (const kind of [DOTS, SNOWFLAKES]) {
  for (const [count, farthest, nearest] of kind.groups) {
    const total = Math.round((count * width) / 1920); // more on a wider window
    for (let i = 0; i < total; i++) {
      const image = kind === DOTS ? dot : snowflakes[i % snowflakes.length];
      flakes.push(newFlake(kind, image, farthest, nearest));
    }
  }
}

const move = (flake, seconds, step) => {
  flake.x += Math.sin(seconds * flake.swaySpeed + flake.phase) * flake.sway * step;
  flake.y += flake.speed * step;
  flake.angle += flake.spin * step;
  if (flake.y > height + flake.size) {
    // Back to the top, somewhere else.
    flake.x = Math.random() * width;
    flake.y = -flake.size - Math.random() * 120;
  }
};

const draw = ({ image, size, x, y, angle, opacity }) => {
  ctx.globalAlpha = opacity;
  ctx.setTransform(scale, 0, 0, scale, x * scale, y * scale);
  ctx.rotate(angle);
  ctx.drawImage(image, -size / 2, -size / 2, size, size);
};

let clock = 0;
let last = null;
const frame = (ms) => {
  // After a pause (a hidden tab, say) it continues where it was.
  const step = Math.min((ms - (last ?? ms)) / 1000, 0.1);
  last = ms;
  clock += step;
  ctx.resetTransform();
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (const flake of flakes) {
    move(flake, clock, step);
    draw(flake);
  }
  requestAnimationFrame(frame);
};
requestAnimationFrame(frame);
