/* Sofa Fluff Denial — a proud golden retriever, an exploded cushion,
   and absolutely no regrets. Pure Node rasterizer, deterministic. */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024, H = 1024, SS = 2;               // supersample x2, box-downsample
const CW = W * SS, CH = H * SS;
const buf = new Uint8Array(CW * CH * 3);

type C = [number, number, number];
const hex = (s: string): C => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const mix = (a: C, b: C, t: number): C => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function px(x: number, y: number, c: C) {
  if (x < 0 || y < 0 || x >= CW || y >= CH) return;
  const i = (y * CW + x) * 3;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
}
function span(y: number, x0: number, x1: number, c: C) {
  if (y < 0 || y >= CH) return;
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(CW - 1, Math.round(x1));
  for (let x = x0; x <= x1; x++) px(x, y, c);
}
/* vertical-gradient rect in logical coords */
function gradRect(x: number, y: number, w: number, h: number, top: C, bot: C) {
  for (let j = 0; j < h * SS; j++) {
    const c = mix(top, bot, j / (h * SS));
    span(Math.round(y * SS) + j, x * SS, (x + w) * SS, c);
  }
}
function rect(x: number, y: number, w: number, h: number, c: C) { gradRect(x, y, w, h, c, c); }

function ellipse(cx: number, cy: number, rx: number, ry: number, c: C, rot = 0) {
  const R = Math.max(rx, ry) * SS, cos = Math.cos(-rot), sin = Math.sin(-rot);
  const x0 = Math.floor(cx * SS - R), x1 = Math.ceil(cx * SS + R);
  const y0 = Math.floor(cy * SS - R), y1 = Math.ceil(cy * SS + R);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = x - cx * SS, dy = y - cy * SS;
    const u = (dx * cos - dy * sin) / (rx * SS), v = (dx * sin + dy * cos) / (ry * SS);
    if (u * u + v * v <= 1) px(x, y, c);
  }
}
/* ellipse with a dark cartoon outline */
function oEllipse(cx: number, cy: number, rx: number, ry: number, c: C, ink: C, lw = 5, rot = 0) {
  ellipse(cx, cy, rx + lw, ry + lw, ink, rot);
  ellipse(cx, cy, rx, ry, c, rot);
}
function poly(pts: [number, number][], c: C) {
  const ys = pts.map(p => p[1]);
  const y0 = Math.floor(Math.min(...ys) * SS), y1 = Math.ceil(Math.max(...ys) * SS);
  for (let y = y0; y <= y1; y++) {
    const ly = y / SS, xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      if ((ay <= ly && by > ly) || (by <= ly && ay > ly)) xs.push(ax + (ly - ay) / (by - ay) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) span(y, xs[i] * SS, xs[i + 1] * SS, c);
  }
}
function capsule(x1: number, y1: number, x2: number, y2: number, w: number, c: C) {
  const r = w / 2 * SS, dx = (x2 - x1) * SS, dy = (y2 - y1) * SS, len2 = dx * dx + dy * dy || 1;
  const x0 = Math.floor(Math.min(x1, x2) * SS - r), x1b = Math.ceil(Math.max(x1, x2) * SS + r);
  const y0 = Math.floor(Math.min(y1, y2) * SS - r), y1b = Math.ceil(Math.max(y1, y2) * SS + r);
  for (let y = y0; y <= y1b; y++) for (let x = x0; x <= x1b; x++) {
    let t = ((x - x1 * SS) * dx + (y - y1 * SS) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const ex = x - (x1 * SS + t * dx), ey = y - (y1 * SS + t * dy);
    if (ex * ex + ey * ey <= r * r) px(x, y, c);
  }
}
function oCapsule(x1: number, y1: number, x2: number, y2: number, w: number, c: C, ink: C, lw = 5) {
  capsule(x1, y1, x2, y2, w + lw * 2, ink);
  capsule(x1, y1, x2, y2, w, c);
}
function rrect(x: number, y: number, w: number, h: number, r: number, c: C) {
  rect(x + r, y, w - 2 * r, h, c); rect(x, y + r, w, h - 2 * r, c);
  for (const [cx, cy] of [[x + r, y + r], [x + w - r, y + r], [x + r, y + h - r], [x + w - r, y + h - r]])
    ellipse(cx, cy, r, r, c);
}
function oRrect(x: number, y: number, w: number, h: number, r: number, c: C, ink: C, lw = 5) {
  rrect(x - lw, y - lw, w + 2 * lw, h + 2 * lw, r + lw, ink);
  rrect(x, y, w, h, r, c);
}
/* stroked arc (angles in radians, y-down) */
function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, c: C) {
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * Math.max(rx, ry) / 3));
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * i / steps;
    const p: [number, number] = [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
    if (prev) capsule(prev[0], prev[1], p[0], p[1], w, c);
    prev = p;
  }
}

/* deterministic rng */
let seed = 0x50FA;
function rnd() { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }

/* palette */
const INK = hex("#4a2a16"), WALL_T = hex("#f9e7c8"), WALL_B = hex("#f3cf9f");
const FLOOR = hex("#b57e4e"), FLOOR_D = hex("#96653a"), RUG = hex("#b84a3f"), RUG_D = hex("#93382f");
const SOFA = hex("#4f7d7a"), SOFA_L = hex("#679a94"), SOFA_D = hex("#3c615e"), SOFA_XD = hex("#2c4a47");
const GOLD = hex("#eda93f"), GOLD_L = hex("#f7c66b"), GOLD_D = hex("#cf8427"), CREAM = hex("#fdf0d2");
const FLUFF = hex("#ffffff"), FLUFF_S = hex("#d8e2ea"), FLUFF_D = hex("#b9c9d6");
const RED = hex("#c63b31"), PINK = hex("#f2a49b");

/* a puff of cushion stuffing: shadowed cluster of circles */
function fluff(cx: number, cy: number, r: number, n = 7) {
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.55;
    blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.72, r * (0.42 + rnd() * 0.4)]);
  }
  blobs.push([cx, cy, r * 0.62]);
  for (const [x, y, br] of blobs) ellipse(x + 3, y + 5, br, br * 0.86, FLUFF_D);
  for (const [x, y, br] of blobs) ellipse(x, y, br, br * 0.86, FLUFF_S);
  for (const [x, y, br] of blobs) ellipse(x - br * 0.16, y - br * 0.22, br * 0.8, br * 0.66, FLUFF);
  /* soft inner shading arcs so big piles read as stuffing, not snowballs */
  if (r > 34) {
    arc(cx - r * 0.3, cy + r * 0.18, r * 0.34, r * 0.2, 0.2, Math.PI * 0.85, 5, FLUFF_S);
    arc(cx + r * 0.34, cy + r * 0.3, r * 0.28, r * 0.16, 0.2, Math.PI * 0.85, 5, FLUFF_S);
  }
}

/* ---------- room ---------- */
gradRect(0, 0, W, 660, WALL_T, WALL_B);
for (let x = 32; x < W; x += 64) rect(x, 0, 3, 660, mix(WALL_B, WALL_T, 0.45)); // wallpaper stripes
rect(0, 646, W, 16, hex("#e0b47e"));                                            // skirting
gradRect(0, 662, W, H - 662, FLOOR, FLOOR_D);
for (let i = 0; i < 5; i++) rect(0, 700 + i * 68, W, 4, FLOOR_D);               // floorboards
for (let i = 0; i < 14; i++) rect((i * 173) % W, 662 + (i % 5) * 68, 4, 68, FLOOR_D);

/* crooked picture frame, knocked askew by the blast */
function rotPt(cx: number, cy: number, x: number, y: number, a: number): [number, number] {
  const c = Math.cos(a), s = Math.sin(a);
  return [cx + x * c - y * s, cy + x * s + y * c];
}
{
  const cx = 196, cy = 168, a = -0.14;
  const frame: [number, number][] = [[-118, -92], [118, -92], [118, 92], [-118, 92]].map(([x, y]) => rotPt(cx, cy, x, y, a));
  poly(frame, INK);
  const inner: [number, number][] = [[-102, -76], [102, -76], [102, 76], [-102, 76]].map(([x, y]) => rotPt(cx, cy, x, y, a));
  poly(inner, hex("#8a5a33"));
  const art: [number, number][] = [[-90, -64], [90, -64], [90, 64], [-90, 64]].map(([x, y]) => rotPt(cx, cy, x, y, a));
  poly(art, hex("#bfe0ea"));
  const hill: [number, number][] = [[-90, 64], [-30, 6], [26, 34], [58, 2], [90, 30], [90, 64]].map(([x, y]) => rotPt(cx, cy, x, y, a));
  poly(hill, hex("#7fae6d"));
  const [sx, sy] = rotPt(cx, cy, 52, -36, a); ellipse(sx, sy, 20, 20, hex("#f7c948"));
  capsule(...rotPt(cx, cy, -16, 66, a), ...rotPt(cx, cy, -16, 92, a), 5, INK); // dangling wire
}
/* small round clock, also crooked */
ellipse(856, 150, 58, 58, INK); ellipse(856, 150, 50, 50, CREAM);
capsule(856, 150, 856, 116, 7, INK); capsule(856, 150, 884, 162, 7, INK); ellipse(856, 150, 7, 7, RED);

/* rug */
ellipse(512, 918, 452, 128, RUG_D);
ellipse(512, 910, 452, 128, RUG);
ellipse(512, 910, 392, 102, hex("#c85a4c"));
ellipse(512, 910, 320, 78, RUG);
for (let i = 0; i < 24; i++) {
  const a = i / 24 * Math.PI * 2;
  ellipse(512 + Math.cos(a) * 420, 910 + Math.sin(a) * 114, 9, 6, hex("#f2c063"));
}

/* ---------- sofa ---------- */
ellipse(512, 782, 430, 46, hex("#8a5a33"));                       // ground shadow
oRrect(128, 348, 768, 300, 56, SOFA, INK, 6);                     // back
oRrect(160, 380, 328, 210, 40, SOFA_L, SOFA_D, 4);                // left back cushion
oRrect(536, 380, 328, 210, 40, SOFA_L, SOFA_D, 4);                // right back cushion
for (const bx of [242, 406, 618, 782]) for (const by of [438, 528])
  ellipse(bx, by, 9, 9, SOFA_D);                                  // tuft buttons
oRrect(96, 500, 150, 262, 52, SOFA, INK, 6);                      // left arm
oRrect(778, 500, 150, 262, 52, SOFA, INK, 6);                     // right arm
ellipse(171, 512, 62, 30, SOFA_L); ellipse(853, 512, 62, 30, SOFA_L);
oRrect(226, 592, 286, 128, 34, SOFA_L, INK, 5);                   // left seat cushion (intact)
oRrect(512, 592, 286, 128, 34, SOFA_L, INK, 5);                   // right seat cushion (doomed)
rect(150, 752, 26, 44, hex("#6e4525")); rect(848, 752, 26, 44, hex("#6e4525")); // legs

/* the crime scene: jagged tear in the right cushion, stuffing erupting */
poly([[560, 606], [622, 636], [664, 606], [716, 644], [758, 612], [788, 668], [742, 700], [688, 672], [636, 706], [588, 668], [548, 690]], SOFA_XD);
poly([[596, 624], [650, 650], [706, 626], [748, 662], [700, 684], [640, 686], [592, 660]], hex("#1e3331"));
fluff(655, 640, 74, 10); fluff(735, 622, 52, 8); fluff(580, 626, 44, 7);
/* peeled fabric flaps */
poly([[560, 606], [622, 636], [588, 668]], SOFA_D);
poly([[758, 612], [788, 668], [716, 644]], SOFA_D);
poly([[636, 706], [688, 672], [668, 724]], SOFA_D);
/* smaller tear on the left arm */
poly([[128, 560], [168, 578], [150, 612], [116, 596]], SOFA_XD);
fluff(142, 586, 30, 6);
/* second, unmissable wound: the right BACK cushion, beside his halo */
poly([[700, 404], [756, 428], [800, 402], [838, 452], [806, 502], [748, 482], [706, 512], [682, 456]], SOFA_XD);
poly([[722, 430], [768, 448], [806, 432], [798, 478], [748, 466], [716, 478]], hex("#1e3331"));
fluff(762, 452, 58, 9); fluff(700, 492, 36, 7); fluff(826, 500, 34, 7);
poly([[700, 404], [756, 428], [706, 456]], SOFA_D);
poly([[838, 452], [806, 502], [800, 402]], SOFA_D);
/* and the left seat cushion is split open too — nobody is innocent here */
poly([[252, 620], [322, 640], [372, 618], [398, 664], [340, 692], [282, 668], [244, 686]], SOFA_XD);
fluff(322, 650, 50, 8); fluff(262, 668, 32, 6);

/* airborne fluff behind the dog */
const airBack: [number, number, number][] = [
  [150, 300, 30], [300, 210, 24], [430, 150, 20], [700, 170, 26], [850, 280, 32],
  [920, 430, 24], [96, 460, 22], [240, 420, 18], [790, 400, 18], [620, 110, 16],
  [360, 320, 16], [880, 600, 20], [130, 640, 18],
];
for (const [x, y, r] of airBack) fluff(x, y, r, 6);

/* ---------- the innocent party ---------- */
/* tail, wagging with pride, fluff on the tip */
oCapsule(668, 838, 772, 884, 56, GOLD, INK, 5);
oCapsule(772, 884, 838, 842, 48, GOLD_L, INK, 5);
fluff(846, 836, 30, 6);

/* haunches + body, sitting bolt upright */
oEllipse(512, 824, 216, 142, GOLD, INK, 6);
oEllipse(512, 686, 158, 196, GOLD, INK, 6);
ellipse(512, 716, 98, 150, CREAM);                                // chest bib
for (let i = 0; i < 5; i++)                                       // chest fur zigzag
  poly([[452 + i * 30, 606], [467 + i * 30, 640], [482 + i * 30, 606]], CREAM);
/* hind paws splayed */
oEllipse(330, 928, 72, 36, GOLD_L, INK, 5, -0.15);
oEllipse(694, 928, 72, 36, GOLD_L, INK, 5, 0.15);
for (const px0 of [306, 336, 670, 700]) capsule(px0, 908, px0 - 4, 934, 5, GOLD_D);
/* front legs, ramrod straight, paws planted on the evidence;
   shoulder caps painted over so the legs grow out of the chest */
oCapsule(448, 716, 448, 902, 64, GOLD, INK, 5);
oCapsule(576, 716, 576, 902, 64, GOLD, INK, 5);
ellipse(448, 706, 34, 30, GOLD); ellipse(576, 706, 34, 30, GOLD);
ellipse(512, 700, 62, 74, CREAM);
oEllipse(448, 922, 52, 30, GOLD_L, INK, 5);
oEllipse(576, 922, 52, 30, GOLD_L, INK, 5);
for (const px0 of [428, 452, 556, 580]) capsule(px0, 902, px0, 928, 5, GOLD_D);

/* collar + tag */
arc(512, 512, 118, 92, 0.25, Math.PI - 0.25, 30, RED);
arc(512, 512, 118, 92, 0.25, Math.PI - 0.25, 30, RED);
ellipse(512, 618, 21, 21, INK); ellipse(512, 618, 16, 16, hex("#f7c948"));
ellipse(512, 618, 6, 6, hex("#d99a26"));

/* ears first, then the noble head held high */
oEllipse(362, 448, 56, 122, GOLD_D, INK, 5, 0.32);
oEllipse(662, 448, 56, 122, GOLD_D, INK, 5, -0.32);
ellipse(368, 462, 30, 88, hex("#b96f1e"), 0.32);
ellipse(656, 462, 30, 88, hex("#b96f1e"), -0.32);
oEllipse(512, 412, 168, 152, GOLD, INK, 6);
ellipse(512, 330, 74, 52, GOLD_L);                                // forehead sheen
ellipse(512, 372, 40, 66, CREAM);                                 // blaze
/* cheeks */
ellipse(404, 500, 52, 40, GOLD_L); ellipse(620, 500, 52, 40, GOLD_L);

/* muzzle, smug and serene */
oEllipse(512, 496, 98, 68, CREAM, INK, 5);
ellipse(512, 466, 36, 26, hex("#3a2418"));                        // nose
ellipse(499, 457, 12, 8, hex("#7a5a44"));
capsule(512, 490, 512, 512, 6, INK);
arc(512, 506, 42, 26, 0.15, Math.PI * 0.62, 7, INK);              // one-sided smirk
ellipse(438, 516, 22, 13, PINK); ellipse(586, 516, 22, 13, PINK); // blush

/* side-eye: pupils slid hard left, toward the wreckage he "never touched" */
for (const ex of [448, 576]) {
  oEllipse(ex, 404, 31, 36, hex("#ffffff"), INK, 4);
  ellipse(ex - 16, 396, 14, 18, hex("#33200f"));   /* pupils slid hard left */
  ellipse(ex - 21, 388, 6, 7, hex("#ffffff"));
  arc(ex, 398, 32, 34, Math.PI * 1.08, Math.PI * 1.92, 10, GOLD); /* smug half-lids */
  arc(ex, 398, 32, 34, Math.PI * 1.15, Math.PI * 1.85, 5, INK);
}
/* raised innocent brows */
arc(448, 356, 38, 20, Math.PI * 1.12, Math.PI * 1.88, 9, GOLD_D);
arc(576, 356, 38, 20, Math.PI * 1.12, Math.PI * 1.88, 9, GOLD_D);

/* halo of innocence, slightly tilted, fluff stuck to it */
arc(512, 232, 96, 24, 0, Math.PI * 2, 13, hex("#f7c948"));
arc(512, 232, 96, 24, Math.PI * 0.9, Math.PI * 1.7, 13, hex("#ffe08a"));
/* fluff on his head and one piece on his nose — the smoking gun */
fluff(430, 282, 42, 7);
fluff(556, 478, 18, 5);   /* one piece stuck to his muzzle, by the nose */

/* the murdered cushion itself, dragged onto the rug at his left paw */
{
  const cx = 196, cy = 806, a = 0.22;
  const body: [number, number][] = [[-96, -52], [96, -52], [96, 52], [-96, 52]].map(([x, y]) => rotPt(cx, cy, x, y, a));
  poly(body.map(([x, y]): [number, number] => [x, y + 6]), INK);
  poly(body, SOFA_L);
  const gash: [number, number][] = [[-58, -18], [-8, 6], [34, -22], [66, 12], [20, 34], [-34, 26]].map(([x, y]) => rotPt(cx, cy, x, y, a));
  poly(gash, SOFA_XD);
  fluff(cx + 6, cy - 6, 46, 8); fluff(cx - 62, cy + 22, 30, 6);
}

/* ---------- foreground evidence ---------- */
fluff(180, 892, 62, 10); fluff(300, 948, 50, 9); fluff(864, 902, 66, 10);
fluff(724, 958, 48, 8); fluff(512, 976, 54, 9); fluff(96, 770, 44, 7);
fluff(928, 768, 46, 7); fluff(392, 862, 40, 7); fluff(640, 856, 38, 7);
const airFront: [number, number, number][] = [
  [210, 540, 20], [820, 520, 22], [700, 300, 18], [320, 140, 16],
  [940, 180, 20], [70, 220, 18], [760, 720, 20], [258, 720, 18],
];
for (const [x, y, r] of airFront) fluff(x, y, r, 6);
/* scattered single wisps */
for (let i = 0; i < 46; i++) {
  const x = 50 + rnd() * 924, y = 90 + rnd() * 850, r = 5 + rnd() * 10;
  ellipse(x + 2, y + 3, r, r * 0.8, FLUFF_S);
  ellipse(x, y, r, r * 0.8, FLUFF);
}

/* soft vignette border */
for (let i = 0; i < 10; i++) {
  const c = mix(hex("#e8bd85"), WALL_T, i / 10);
  rect(0, i * 2, W, 2, c); rect(0, H - i * 2 - 2, W, 2, c);
  rect(i * 2, 0, 2, H, c); rect(W - i * 2 - 2, 0, 2, H, c);
}

/* ---------- downsample + PNG encode ---------- */
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const o = y * (1 + W * 3) + 1 + x * 3;
    for (let ch = 0; ch < 3; ch++) {
      let s = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++)
        s += buf[((y * SS + dy) * CW + x * SS + dx) * 3 + ch];
      raw[o + ch] = Math.round(s / (SS * SS));
    }
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
function crc32(b: Buffer): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), png);
console.log(`entry.png ${W}x${H} ${png.length} bytes -> ${join(outDir, "entry.png")}`);
