/* Paw Over Heart: The Cat Did It — a golden retriever buried to the
   waist in sofa stuffing, wearing a stuffing wig and beard, one paw
   solemnly over his heart and the other pointing at a tiny clean cat.
   Dependency-free Node rasterizer, deterministic, no text. */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024, H = 1024, SS = 2;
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
function gradRect(x: number, y: number, w: number, h: number, top: C, bot: C) {
  for (let j = 0; j < h * SS; j++)
    span(Math.round(y * SS) + j, x * SS, (x + w) * SS, mix(top, bot, j / (h * SS)));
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
function oEllipse(cx: number, cy: number, rx: number, ry: number, c: C, ink: C, lw = 6, rot = 0) {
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
function oCapsule(x1: number, y1: number, x2: number, y2: number, w: number, c: C, ink: C, lw = 6) {
  capsule(x1, y1, x2, y2, w + lw * 2, ink);
  capsule(x1, y1, x2, y2, w, c);
}
function rrect(x: number, y: number, w: number, h: number, r: number, c: C) {
  rect(x + r, y, w - 2 * r, h, c); rect(x, y + r, w, h - 2 * r, c);
  for (const [cx, cy] of [[x + r, y + r], [x + w - r, y + r], [x + r, y + h - r], [x + w - r, y + h - r]])
    ellipse(cx, cy, r, r, c);
}
function oRrect(x: number, y: number, w: number, h: number, r: number, c: C, ink: C, lw = 6) {
  rrect(x - lw, y - lw, w + 2 * lw, h + 2 * lw, r + lw, ink);
  rrect(x, y, w, h, r, c);
}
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

let seed = 0xCA7D1D;
function rnd() { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }

/* palette: deep teal wall, warm gold dog, white fluff, grey cat */
const INK = hex("#33200f");
const WALL_T = hex("#0d4f4f"), WALL_B = hex("#17706a");
const FLOOR = hex("#8a5a33"), FLOOR_D = hex("#6e4525");
const FRAME = hex("#5d3d22"), FRAME_D = hex("#452c16");
const SKIN = hex("#2e8f86"), SKIN_D = hex("#1f6a63"), SKIN_L = hex("#45b3a6");
const GOLD = hex("#f0a832"), GOLD_L = hex("#f8c95e"), GOLD_D = hex("#c97a1d"), CREAM = hex("#fff1cf");
const FLUFF = hex("#ffffff"), FLUFF_S = hex("#d9e6ee"), FLUFF_D = hex("#aec6d4");
const CAT = hex("#7d8a99"), CAT_D = hex("#5b6877"), CAT_L = hex("#a7b4c2");
const RED = hex("#d23b2e"), PINK = hex("#f4a79d");

/* a puff of cushion stuffing */
function fluff(cx: number, cy: number, r: number, n = 8) {
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * r * 0.55;
    blobs.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7, r * (0.44 + rnd() * 0.38)]);
  }
  blobs.push([cx, cy, r * 0.64]);
  for (const [x, y, br] of blobs) ellipse(x + 4, y + 6, br, br * 0.85, FLUFF_D);
  for (const [x, y, br] of blobs) ellipse(x, y, br, br * 0.85, FLUFF_S);
  for (const [x, y, br] of blobs) ellipse(x - br * 0.15, y - br * 0.24, br * 0.8, br * 0.64, FLUFF);
  if (r > 36) {
    arc(cx - r * 0.3, cy + r * 0.16, r * 0.34, r * 0.2, 0.2, Math.PI * 0.85, 6, FLUFF_S);
    arc(cx + r * 0.34, cy + r * 0.3, r * 0.28, r * 0.16, 0.2, Math.PI * 0.85, 6, FLUFF_S);
  }
}

/* ---------- room ---------- */
gradRect(0, 0, W, 900, WALL_T, WALL_B);
for (let x = 48; x < W; x += 96) rect(x, 0, 4, 900, mix(WALL_B, WALL_T, 0.55));
gradRect(0, 900, W, H - 900, FLOOR, FLOOR_D);
rect(0, 892, W, 10, FRAME_D);

/* ---------- gutted sofa skeleton behind ---------- */
/* back frame: posts, top rail, bare slats where cushions used to be */
oRrect(84, 288, 856, 40, 18, FRAME, INK, 5);            // top rail
rect(100, 288, 36, 430, FRAME); rect(888, 288, 36, 430, FRAME);
for (const sx of [210, 320, 660, 770]) rect(sx, 328, 26, 330, FRAME_D);
oRrect(84, 640, 856, 38, 16, FRAME, INK, 5);            // seat rail
/* armrests: teal fabric shells, torn open and hollow */
oRrect(48, 500, 146, 246, 44, SKIN_D, INK, 6);
oRrect(830, 500, 146, 246, 44, SKIN_D, INK, 6);
ellipse(121, 548, 46, 72, hex("#123f3c"));
ellipse(903, 548, 46, 72, hex("#123f3c"));
fluff(121, 540, 34, 7);
fluff(903, 536, 32, 7);
arc(121, 512, 58, 20, Math.PI * 1.05, Math.PI * 1.95, 8, SKIN_L);
arc(903, 512, 58, 20, Math.PI * 1.05, Math.PI * 1.95, 8, SKIN_L);
/* exposed seat springs poking up either side of the dog */
for (const sx of [212, 700]) {
  let px0 = sx, py0 = 644;
  for (let i = 1; i <= 6; i++) {
    const nx = sx + (i % 2 ? 22 : -6), ny = 644 - i * 15;
    capsule(px0, py0, nx, ny, 7, hex("#9fb4c0"));
    px0 = nx; py0 = ny;
  }
  ellipse(px0, py0 - 6, 13, 9, hex("#9fb4c0"));
}
/* one cushion skin draped over the top rail like a surrender flag:
   a big sagging rectangle with piping, torn down the middle */
poly([[92, 288], [318, 272], [340, 468], [282, 428], [244, 500], [194, 436], [142, 492], [106, 410]], INK);
poly([[102, 296], [310, 282], [330, 456], [280, 416], [242, 486], [194, 424], [144, 478], [114, 406]], SKIN);
poly([[124, 316], [292, 304], [304, 410], [276, 384], [238, 440], [196, 388], [152, 432], [132, 386]], SKIN_L);
poly([[168, 336], [234, 330], [254, 398], [202, 424], [164, 388]], hex("#123f3c")); // tear hole
fluff(208, 378, 38, 7);
capsule(114, 300, 306, 288, 7, SKIN_D);                       // piping
/* a second skin scrap hanging on the right */
poly([[726, 286], [896, 298], [878, 442], [824, 398], [782, 456], [744, 392]], INK);
poly([[736, 294], [886, 304], [870, 430], [822, 388], [784, 442], [752, 388]], SKIN);
poly([[776, 330], [838, 336], [830, 396], [788, 384]], hex("#123f3c"));
fluff(810, 362, 30, 6);
capsule(744, 298, 882, 308, 7, SKIN_D);

/* floating fluff, still settling */
const airBack: [number, number, number][] = [
  [120, 150, 34], [300, 90, 26], [520, 70, 22], [740, 100, 30], [920, 170, 36],
  [70, 330, 24], [950, 360, 26], [420, 140, 18], [640, 180, 20], [190, 470, 20],
];
for (const [x, y, r] of airBack) fluff(x, y, r, 7);

/* ---------- the fluff mountain (lower half) ---------- */
ellipse(470, 1010, 560, 330, FLUFF_D);
ellipse(470, 985, 560, 330, FLUFF_S);
ellipse(300, 900, 330, 220, FLUFF_S);
ellipse(680, 915, 320, 205, FLUFF_S);
ellipse(470, 800, 360, 190, FLUFF);
ellipse(215, 845, 230, 150, FLUFF);
ellipse(725, 850, 235, 145, FLUFF);
ellipse(470, 930, 430, 190, FLUFF);
/* shading scoops so it reads as stuffing, not snow */
for (const [x, y, rx, ry] of [[250, 900, 120, 42], [560, 960, 150, 46], [760, 905, 105, 38],
                              [400, 830, 110, 36], [130, 970, 110, 40], [880, 985, 120, 42]] as const)
  arc(x, y, rx, ry, 0.15, Math.PI - 0.15, 9, FLUFF_S);
fluff(150, 790, 62, 9); fluff(330, 745, 54, 8); fluff(640, 750, 56, 8);
fluff(830, 800, 58, 9); fluff(90, 920, 70, 10); fluff(940, 930, 72, 10);
fluff(260, 985, 66, 9); fluff(700, 990, 68, 9);

/* ---------- the accused, enthroned on the evidence ---------- */
const DX = 452; // dog centre x
/* tail sticking out of the fluff, wagging */
oCapsule(640, 760, 760, 700, 54, GOLD, INK, 6);
oCapsule(760, 700, 812, 640, 44, GOLD_L, INK, 6);
fluff(820, 632, 30, 6);

/* body, waist-deep in stuffing */
oEllipse(DX, 700, 196, 190, GOLD, INK, 7);
ellipse(DX, 724, 116, 150, CREAM);                       // chest bib
/* collar */
arc(DX, 540, 128, 96, 0.3, Math.PI - 0.3, 34, RED);
ellipse(DX, 642, 20, 20, INK); ellipse(DX, 642, 15, 15, hex("#f7c948"));

/* pointing arm (viewer right): straight out, accusing the cat */
oCapsule(590, 620, 748, 688, 66, GOLD, INK, 6);
ellipse(596, 616, 40, 38, GOLD);                          // shoulder cap
oEllipse(772, 696, 46, 38, GOLD_L, INK, 6, 0.35);         // paw
oCapsule(800, 686, 852, 700, 26, GOLD_L, INK, 5);         // one accusing toe
capsule(762, 668, 748, 700, 6, GOLD_D);
capsule(786, 716, 766, 736, 6, GOLD_D);

/* paw over heart (viewer left): bent arm, paw pressed to chest */
oCapsule(322, 620, 330, 726, 66, GOLD, INK, 6);
oCapsule(330, 726, 428, 668, 60, GOLD, INK, 6);
ellipse(326, 614, 40, 38, GOLD);
/* little red heart on his chest, peeking out from under the paw */
ellipse(492, 694, 20, 20, RED); ellipse(526, 694, 20, 20, RED);
poly([[472, 702], [546, 702], [509, 752]], RED);
oEllipse(448, 662, 52, 44, GOLD_L, INK, 6, -0.4);         // paw flat over the heart
for (const [tx, ty] of [[424, 634], [452, 628], [478, 640]] as const)
  capsule(tx, ty, tx - 6, ty + 26, 6, GOLD_D);

/* ears */
oEllipse(DX - 168, 400, 62, 138, GOLD_D, INK, 6, 0.3);
oEllipse(DX + 168, 400, 62, 138, GOLD_D, INK, 6, -0.3);
ellipse(DX - 160, 416, 32, 96, hex("#a8641a"), 0.3);
ellipse(DX + 160, 416, 32, 96, hex("#a8641a"), -0.3);

/* head: huge, front-facing, eyes locked on the viewer */
oEllipse(DX, 392, 184, 168, GOLD, INK, 7);
ellipse(DX, 306, 84, 54, GOLD_L);
ellipse(DX - 118, 478, 56, 42, GOLD_L);
ellipse(DX + 118, 478, 56, 42, GOLD_L);

/* stuffing BEARD: white mass around the chin and jaw sides */
fluff(DX - 128, 520, 56, 8);
fluff(DX + 128, 520, 56, 8);
fluff(DX - 74, 574, 58, 8);
fluff(DX + 74, 574, 58, 8);
fluff(DX, 600, 62, 9);

/* muzzle over the beard */
oEllipse(DX, 478, 104, 72, CREAM, INK, 6);
ellipse(DX, 444, 40, 29, hex("#2c1a0e"));                  // nose
ellipse(DX - 14, 434, 13, 9, hex("#8a6a52"));
capsule(DX, 470, DX, 492, 7, INK);
ellipse(DX, 512, 17, 21, INK);                            // small solemn "o" mouth
ellipse(DX, 518, 9, 11, hex("#7a3b2e"));
ellipse(DX - 92, 500, 24, 14, PINK);
ellipse(DX + 92, 500, 24, 14, PINK);

/* huge pleading eyes, straight at viewer */
for (const ex of [DX - 76, DX + 76]) {
  oEllipse(ex, 382, 42, 50, hex("#ffffff"), INK, 5);
  ellipse(ex, 390, 21, 27, hex("#2c1a0e"));
  ellipse(ex - 8, 376, 8, 10, hex("#ffffff"));
  ellipse(ex + 9, 404, 5, 6, hex("#ffffff"));
}
/* raised innocent brows, high and arched */
arc(DX - 76, 318, 52, 26, Math.PI * 1.1, Math.PI * 1.9, 11, GOLD_D);
arc(DX + 76, 318, 52, 26, Math.PI * 1.1, Math.PI * 1.9, 11, GOLD_D);

/* stuffing WIG: powdered curls piled on top, side rolls by the ears */
fluff(DX, 196, 84, 10);
fluff(DX - 108, 238, 62, 8);
fluff(DX + 108, 238, 62, 8);
fluff(DX - 158, 320, 48, 7);
fluff(DX + 158, 320, 48, 7);
fluff(DX - 52, 160, 52, 8);
fluff(DX + 56, 164, 50, 8);
/* one tuft stuck to the nose — the smoking gun */
fluff(DX + 44, 452, 20, 5);

/* fluff burying his waist, in front of the body */
fluff(300, 830, 74, 10); fluff(470, 862, 82, 10); fluff(640, 836, 72, 10);
fluff(180, 900, 66, 9); fluff(780, 905, 64, 9);

/* ---------- the real culprit (allegedly): tiny, clean, unimpressed ---------- */
const CX = 884, CY = 806;
/* tail curled around, spotless */
oCapsule(CX + 52, CY + 96, CX + 104, CY + 60, 30, CAT, INK, 5);
oCapsule(CX + 104, CY + 60, CX + 96, CY + 6, 26, CAT_D, INK, 5);
/* sitting body */
oEllipse(CX, CY + 66, 64, 72, CAT, INK, 6);
ellipse(CX, CY + 84, 34, 48, CAT_L);
oEllipse(CX - 44, CY + 128, 34, 17, CAT_L, INK, 5);
oEllipse(CX + 44, CY + 128, 34, 17, CAT_L, INK, 5);
oCapsule(CX - 26, CY + 66, CX - 28, CY + 122, 26, CAT, INK, 5);
oCapsule(CX + 26, CY + 66, CX + 28, CY + 122, 26, CAT, INK, 5);
/* ears + head */
poly([[CX - 56, CY - 38], [CX - 64, CY - 104], [CX - 12, CY - 66]], INK);
poly([[CX + 56, CY - 38], [CX + 64, CY - 104], [CX + 12, CY - 66]], INK);
poly([[CX - 50, CY - 46], [CX - 56, CY - 92], [CX - 18, CY - 62]], CAT);
poly([[CX + 50, CY - 46], [CX + 56, CY - 92], [CX + 18, CY - 62]], CAT);
poly([[CX - 46, CY - 54], [CX - 50, CY - 80], [CX - 28, CY - 60]], PINK);
poly([[CX + 46, CY - 54], [CX + 50, CY - 80], [CX + 28, CY - 60]], PINK);
oEllipse(CX, CY - 22, 66, 58, CAT, INK, 6);
for (const sx of [-30, 0, 30]) capsule(CX + sx, CY - 76, CX + sx, CY - 56, 7, CAT_D); // forehead stripes
/* half-lidded eyes, sideways at the dog: heavy lids drawn as bands */
for (const ex of [CX - 28, CX + 28]) {
  oEllipse(ex, CY - 24, 16, 18, hex("#ffffff"), INK, 4);
  ellipse(ex - 6, CY - 18, 7, 10, hex("#22303c"));
  ellipse(ex - 8, CY - 22, 3, 4, hex("#ffffff"));
  poly([[ex - 17, CY - 44], [ex + 17, CY - 44], [ex + 17, CY - 28], [ex - 17, CY - 28]], CAT);
  capsule(ex - 16, CY - 28, ex + 16, CY - 28, 6, INK);    // lid line
}
/* ONE eyebrow raised high at the accusation, the other flat */
arc(CX - 28, CY - 62, 21, 11, Math.PI * 1.08, Math.PI * 1.92, 7, CAT_D);
capsule(CX + 10, CY - 50, CX + 46, CY - 48, 7, CAT_D);
/* flat unimpressed mouth + nose + whiskers */
ellipse(CX, CY + 4, 14, 10, CAT_L);
poly([[CX - 9, CY - 2], [CX + 9, CY - 2], [CX, CY + 9]], hex("#e06a7a"));
capsule(CX - 20, CY + 26, CX + 20, CY + 26, 7, INK);
for (const s of [-1, 1]) for (const dy of [-4, 6, 16])
  capsule(CX + s * 34, CY + 8 + dy, CX + s * 86, CY + dy, 4, hex("#e8eef2"));

/* foreground drifting fluff */
const airFront: [number, number, number][] = [
  [150, 600, 26], [880, 540, 24], [700, 380, 20], [240, 300, 20],
  [960, 700, 22], [60, 720, 24], [560, 120, 18],
];
for (const [x, y, r] of airFront) fluff(x, y, r, 7);
for (let i = 0; i < 40; i++) {
  const x = 40 + rnd() * 944, y = 60 + rnd() * 880, r = 5 + rnd() * 10;
  if (x > 770 && y > 640) continue;          // keep the cat spotless
  if (x > 300 && x < 620 && y > 300 && y < 560) continue; // keep the face clear
  ellipse(x + 2, y + 3, r, r * 0.8, FLUFF_S);
  ellipse(x, y, r, r * 0.8, FLUFF);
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
