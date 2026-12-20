// World's Worst Guard Dog: The Snack Heist
// Wordless comedy image, drawn deterministically with signed-distance shapes.
// A proud guard dog boosts a tiny raccoon up to the kitchen counter snacks.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { deflateSync } from "node:zlib";

const W = 1024, H = 1024, SS = 2;
const SW = W * SS, SH = H * SS;
const px = new Uint8ClampedArray(SW * SH * 3);

type Col = [number, number, number];
const INK: Col = [38, 34, 48];
const hex = (s: string): Col => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

function blend(x: number, y: number, c: Col, a: number) {
  if (a <= 0) return;
  const i = (y * SW + x) * 3;
  px[i] = px[i] + (c[0] - px[i]) * a;
  px[i + 1] = px[i + 1] + (c[1] - px[i + 1]) * a;
  px[i + 2] = px[i + 2] + (c[2] - px[i + 2]) * a;
}

// ---- signed distance primitives (in 1024-space) ----
type Prim = { d: (x: number, y: number) => number; box: [number, number, number, number] };
const rot = (x: number, y: number, cx: number, cy: number, a: number): [number, number] => {
  const dx = x - cx, dy = y - cy, c = Math.cos(a), s = Math.sin(a);
  return [dx * c + dy * s, -dx * s + dy * c];
};
function ell(cx: number, cy: number, rx: number, ry: number, a = 0): Prim {
  const r = Math.max(rx, ry);
  return {
    box: [cx - r, cy - r, cx + r, cy + r],
    d: (x, y) => {
      const [u, v] = rot(x, y, cx, cy, a);
      const k0 = Math.hypot(u / rx, v / ry), k1 = Math.hypot(u / (rx * rx), v / (ry * ry));
      return k1 === 0 ? -Math.min(rx, ry) : (k0 * (k0 - 1)) / k1;
    },
  };
}
const circ = (cx: number, cy: number, r: number) => ell(cx, cy, r, r);
function rrect(cx: number, cy: number, hw: number, hh: number, r: number, a = 0): Prim {
  const m = Math.hypot(hw, hh);
  return {
    box: [cx - m, cy - m, cx + m, cy + m],
    d: (x, y) => {
      const [u, v] = rot(x, y, cx, cy, a);
      const qx = Math.abs(u) - hw + r, qy = Math.abs(v) - hh + r;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    },
  };
}
function capsule(x1: number, y1: number, x2: number, y2: number, r: number): Prim {
  return {
    box: [Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r],
    d: (x, y) => {
      const vx = x2 - x1, vy = y2 - y1;
      const t = Math.max(0, Math.min(1, ((x - x1) * vx + (y - y1) * vy) / (vx * vx + vy * vy || 1)));
      return Math.hypot(x - x1 - vx * t, y - y1 - vy * t) - r;
    },
  };
}
function poly(pts: [number, number][]): Prim {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return {
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
    d: (x, y) => {
      let dist = 1e9, inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        const vx = xj - xi, vy = yj - yi;
        const t = Math.max(0, Math.min(1, ((x - xi) * vx + (y - yi) * vy) / (vx * vx + vy * vy || 1)));
        dist = Math.min(dist, Math.hypot(x - xi - vx * t, y - yi - vy * t));
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside ? -dist : dist;
    },
  };
}
function union(ps: Prim[]): Prim {
  return {
    box: [Math.min(...ps.map(p => p.box[0])), Math.min(...ps.map(p => p.box[1])),
          Math.max(...ps.map(p => p.box[2])), Math.max(...ps.map(p => p.box[3]))],
    d: (x, y) => Math.min(...ps.map(p => p.d(x, y))),
  };
}
// quadratic bezier as one smooth union of capsules (single outline)
function curve(p0: [number, number], p1: [number, number], p2: [number, number], r: number): Prim[] {
  const out: Prim[] = [];
  let prev = p0;
  for (let i = 1; i <= 14; i++) {
    const t = i / 14, u = 1 - t;
    const p: [number, number] = [
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ];
    out.push(capsule(prev[0], prev[1], p[0], p[1], r));
    prev = p;
  }
  return [union(out)];
}
function star(cx: number, cy: number, r: number, a = -Math.PI / 2): Prim {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r, t = a + (i * Math.PI) / 5;
    pts.push([cx + rr * Math.cos(t), cy + rr * Math.sin(t)]);
  }
  return poly(pts);
}
function heart(cx: number, cy: number, s: number): Prim[] {
  return [union([
    circ(cx - s * 0.45, cy - s * 0.25, s * 0.52),
    circ(cx + s * 0.45, cy - s * 0.25, s * 0.52),
    poly([[cx - s * 0.92, cy - s * 0.05], [cx + s * 0.92, cy - s * 0.05], [cx, cy + s * 1.05]]),
  ])];
}

// paint a prim: ink outline dilated by ow, then fill; alpha = overall opacity
function paint(p: Prim, fill: Col, ow = 7, alpha = 1, ocol: Col = INK) {
  const pad = ow + 3;
  const x0 = Math.max(0, Math.floor((p.box[0] - pad) * SS)), x1 = Math.min(SW - 1, Math.ceil((p.box[2] + pad) * SS));
  const y0 = Math.max(0, Math.floor((p.box[1] - pad) * SS)), y1 = Math.min(SH - 1, Math.ceil((p.box[3] + pad) * SS));
  for (let y = y0; y <= y1; y++) {
    const wy = (y + 0.5) / SS;
    for (let x = x0; x <= x1; x++) {
      const d = p.d((x + 0.5) / SS, wy);
      if (d > ow + 1) continue;
      if (ow > 0) blend(x, y, ocol, alpha * Math.max(0, Math.min(1, ow - d + 0.5)));
      blend(x, y, fill, alpha * Math.max(0, Math.min(1, 0.5 - d)));
    }
  }
}
const P = (p: Prim, c: string, ow = 7, a = 1) => paint(p, hex(c), ow, a);
const Ps = (ps: Prim[], c: string, ow = 7, a = 1) => ps.forEach(p => P(p, c, ow, a));
// stroke-only: paint prim in ink with no fill distinction (thin prims)
const stroke = (ps: Prim[], c: string, a = 1) => ps.forEach(p => paint(p, hex(c), 0, a));

// ---- background: night kitchen ----
for (let y = 0; y < SH; y++) {
  const t = y / SH;
  const c: Col = [26 + 30 * t, 92 + 40 * t, 102 + 34 * t];
  for (let x = 0; x < SW; x++) { const i = (y * SW + x) * 3; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; }
}
// wall tiles (subtle)
for (let gx = 0; gx <= 1024; gx += 128) stroke([capsule(gx, 0, gx, 880, 2)], "#1d5a63", 0.55);
for (let gy = 64; gy <= 880; gy += 128) stroke([capsule(0, gy, 1024, gy, 2)], "#1d5a63", 0.55);
// floor checker
P(rrect(512, 962, 540, 70, 0), "#8a5a34", 0);
for (let i = 0; i < 8; i++) if (i % 2 === 0) P(rrect(64 + i * 128, 962, 64, 70, 0), "#a06a3c", 0);
stroke([capsule(0, 894, 1024, 894, 5)], "#5d3a1e");
// rug
P(ell(330, 968, 300, 42), "#c94f4f", 6);
P(ell(330, 968, 240, 30), "#e07a5f", 0);

// window with moon (the intruder's entrance), top-left
P(rrect(172, 196, 138, 150, 26), "#f2e3c6", 8);
P(rrect(172, 196, 118, 130, 18), "#14264d", 0);
P(circ(228, 128, 40), "#ffe9a8", 0);
P(circ(248, 116, 36), "#14264d", 0);
for (const [sx, sy, sr] of [[96, 104, 6], [140, 170, 5], [104, 252, 6], [262, 226, 5], [196, 286, 5], [84, 318, 4]] as const)
  Ps([star(sx, sy, sr * 2.2)], "#fff6d8", 0);
stroke([capsule(172, 66, 172, 326, 7), capsule(54, 196, 290, 196, 7)], "#f2e3c6");
P(rrect(172, 352, 152, 14, 8), "#e8d3ac", 6);
// potted plant on the sill
P(poly([[84, 352], [132, 352], [124, 306], [92, 306]]), "#c94f4f", 6);
for (const a of [-0.7, -0.25, 0.25, 0.7]) Ps(curve([108, 308], [108 + a * 44, 272], [108 + a * 66, 244], 10), "#4caf7d", 5);

// security camera, top-right, watching everything (dog does not care)
stroke([capsule(968, 8, 968, 44, 9)], "#334155");
P(rrect(922, 72, 62, 30, 14, 0.42), "#e8e4da", 7);
P(ell(872, 94, 24, 24, 0.42), "#334155", 6);
P(circ(872, 94, 10), "#7dd3fc", 0);
P(circ(872, 94, 4), "#ffffff", 0);
P(circ(962, 52, 8), "#ef4444", 3);

// hanging lamp glow over the counter
P(ell(800, 340, 340, 240), "#ffd97a", 0, 0.15);

// shelf with jars above counter
P(rrect(760, 268, 210, 13, 6), "#8a5a34", 6);
for (const [jx, jc] of [[612, "#f4a261"], [700, "#e9c46a"], [906, "#90be6d"]] as const) {
  P(rrect(jx, 216, 34, 40, 12), jc, 6);
  P(rrect(jx, 172, 36, 10, 5), "#8a5a34", 5);
}
P(rrect(800, 222, 30, 34, 10), "#f28482", 6);
P(rrect(800, 184, 32, 9, 5), "#8a5a34", 5);

// ---- kitchen counter (right) ----
P(rrect(728, 762, 300, 172, 10), "#2a7f7f", 8);           // cabinets
P(rrect(728, 596, 312, 30, 12), "#e9c48f", 8);            // countertop
for (const dx of [548, 728, 908]) {
  P(rrect(dx, 770, 78, 132, 12), "#35918f", 6);
  stroke([capsule(dx - 34, 668, dx + 34, 668, 7)], "#f2e3c6");
}
P(rrect(728, 920, 300, 16, 6), "#1d5a63", 5);

// snacks on the counter
// tipped cookie jar, lid off, cookies spilling left toward the raccoon
P(rrect(908, 486, 74, 62, 26, 0.55), "#bfe3ec", 7, 0.95);
P(rrect(908, 486, 52, 42, 20, 0.55), "#8ec9d8", 0, 0.75);
P(ell(852, 440, 34, 24, 0.55), "#5d3a1e", 6);              // jar mouth shadow
cookie(884, 478, 26); cookie(930, 512, 24);                // cookies still inside
stroke(curve([884, 436], [928, 452], [958, 492], 7), "#ffffff", 0.65);
P(circ(820, 560, 26), "#c94f4f", 6);                       // lid on counter
P(circ(820, 560, 10), "#e07a5f", 0);
function cookie(cx: number, cy: number, r: number, biteBg = "") {
  P(circ(cx, cy, r), "#d99a4e", 5);
  for (const [ox, oy] of [[-0.4, -0.3], [0.35, -0.45], [0.1, 0.25], [-0.45, 0.4], [0.5, 0.35]] as const)
    P(circ(cx + ox * r, cy + oy * r, r * 0.16), "#5d3a1e", 0);
  if (biteBg) { P(circ(cx + r * 0.85, cy - r * 0.55, r * 0.45), biteBg, 0); }
}
cookie(768, 556, 24); cookie(884, 556, 22);
// donut stack
for (const [dx, dy, dc] of [[742, 556, "#f28482"], [782, 558, "#8a5527"], [762, 526, "#f4a261"]] as const) {
  P(circ(dx, dy, 30), "#e8b06a", 6);
  P(ell(dx, dy - 6, 27, 20), dc, 0);
  P(circ(dx, dy - 2, 10), "#e9c48f", 4);
  for (const [ox, oy] of [[-14, -14], [10, -18], [16, 2], [-18, 0]] as const)
    stroke([capsule(dx + ox, dy + oy, dx + ox + 7, dy + oy + 3, 3)], "#ffffff");
}
// cake slice on a plate, far right
P(ell(962, 568, 54, 12), "#f2e3c6", 5);
P(poly([[922, 562], [1002, 562], [1002, 498]]), "#f7cad9", 6);
P(poly([[922, 562], [1002, 562], [1002, 540], [948, 540]]), "#c94f7c", 0);
P(circ(992, 492, 13), "#c9184a", 4);
stroke(curve([992, 482], [1000, 468], [1010, 470], 3), "#2d6a4f");
// banana bunch


// paw-print trail from window to counter (the heist route)
for (const [tx, ty, ta] of [[96, 856, 0.4], [150, 896, 0.2], [560, 862, 0.1], [648, 896, 0]] as const) {
  P(ell(tx, ty, 17, 13, ta), "#5d3a1e", 0, 0.5);
  for (const o of [-16, 0, 16]) P(circ(tx + o, ty - 20, 6), "#5d3a1e", 0, 0.5);
}

// overflowing loot sack already bagged on the floor
P(ell(620, 852, 66, 74, -0.1), "#b08954", 8);
P(ell(620, 788, 54, 19), "#5d3a1e", 6);
cookie(594, 776, 22); cookie(644, 772, 20);
P(circ(620, 760, 19), "#f28482", 5); P(circ(620, 758, 7), "#b08954", 3);
stroke(curve([576, 830], [620, 852], [664, 828], 5), "#8a6a3c");

// ================= THE DOG =================
const TAN = "#e8a94e", CREAM = "#fff1d6", BROWN = "#8a5527";
// wagging tail + motion arcs
Ps(curve([196, 780], [92, 760], [74, 636], 30), TAN, 8);
P(circ(74, 630, 30), CREAM, 7);
stroke(curve([30, 486], [58, 452], [92, 480], 6), "#ffe9a8", 0.9);
// hind legs + big feet
Ps(curve([268, 830], [252, 900], [252, 932], 44), TAN, 8);
Ps(curve([428, 830], [446, 900], [446, 932], 44), TAN, 8);
P(ell(244, 946, 72, 30), CREAM, 7);
P(ell(456, 946, 72, 30), CREAM, 7);
for (const fx of [216, 248, 428, 460]) stroke(curve([fx, 928], [fx, 944], [fx, 958], 4), "#262230");
// body
P(ell(348, 712, 172, 226, -0.06), TAN, 9);
P(ell(372, 748, 112, 162, -0.06), CREAM, 0);
P(ell(268, 640, 44, 62, 0.4), BROWN, 0, 0.85);           // spot
// left arm: enthusiastic thumbs-up to the viewer
Ps(curve([206, 668], [110, 646], [84, 560], 40), TAN, 8);
P(circ(82, 544, 48), CREAM, 8);
P(rrect(56, 476, 18, 48, 17, -0.18), CREAM, 7);           // thumb up
for (const fy of [522, 548, 574]) stroke(curve([50, fy], [74, fy + 8], [100, fy], 4), "#c9a876");
// right arm: raised flat paw boosting the raccoon (the crime)
Ps(curve([478, 668], [556, 620], [604, 568], 42), TAN, 8);
P(ell(634, 552, 66, 30, -0.1), CREAM, 8);                 // paw platform
for (const fx of [600, 630, 660]) P(circ(fx, 530, 15), CREAM, 6); // toe beans up
// head
P(ell(176, 404, 62, 128, 0.35), BROWN, 8);                // ears
P(ell(512, 404, 62, 128, -0.35), BROWN, 8);
P(ell(344, 382, 186, 168, 0.03), TAN, 9);
P(ell(462, 300, 58, 72, -0.4), BROWN, 0, 0.9);            // eye patch spot
// muzzle, nose, huge grin, tongue out
P(ell(384, 466, 112, 78, 0.05), CREAM, 7);
P(ell(424, 428, 44, 32, 0.1), "#33304a", 6);
P(ell(410, 418, 14, 9, -0.4), "#ffffff", 0, 0.85);
stroke(curve([322, 472], [398, 536], [482, 466], 8), "#33304a");
P(rrect(404, 524, 32, 50, 28, 0.1), "#f2849b", 7);        // tongue
stroke(curve([404, 492], [406, 528], [408, 560], 4), "#d95f7e");
P(circ(268, 470, 26), "#f4a261", 0, 0.75);                // blush
P(circ(520, 462, 24), "#f4a261", 0, 0.75);
// eyes looking up-right at his tiny partner, dopey pride
for (const [ex, ey] of [[298, 372], [440, 364]] as const) {
  P(ell(ex, ey, 42, 50), "#ffffff", 7);
  P(circ(ex + 15, ey - 14, 18), "#262230", 0);
  P(circ(ex + 21, ey - 21, 6), "#ffffff", 0);
}

// guard cap, worn proudly, gold star badge (no lettering)
P(ell(344, 222, 162, 84, 0.02), "#24406e", 8);
P(rrect(344, 272, 170, 24, 12), "#1b3054", 7);
P(ell(492, 284, 84, 20, 0.1), "#1b3054", 7);              // brim toward raccoon
Ps([star(344, 208, 32)], "#ffd23f", 5);
// collar + badge
Ps(curve([238, 532], [344, 584], [452, 528], 20), "#c94f4f", 6);
P(circ(356, 584, 30), "#ffd23f", 6);
Ps([star(356, 584, 17)], "#e8a94e", 0);
// adoring hearts + sparkles
Ps(heart(150, 238, 30), "#f2849b", 5);
Ps(heart(566, 196, 22), "#f2849b", 5);
Ps([star(96, 420, 20)], "#ffe9a8", 0);
Ps([star(560, 300, 16)], "#ffe9a8", 0);

// ================= THE RACCOON =================
// striped tail curling down behind
const tailPts: [number, number][] = [[620, 462], [566, 516], [548, 584], [578, 640]];
for (let i = 0; i < tailPts.length - 1; i++)
  Ps(curve(tailPts[i], [(tailPts[i][0] + tailPts[i + 1][0]) / 2 - 14, (tailPts[i][1] + tailPts[i + 1][1]) / 2], tailPts[i + 1], 28 - i * 3),
    i % 2 ? "#5b6b82" : "#aeb9c9", 7);
for (const [bx, by] of [[556, 548], [552, 600]] as const)
  stroke(curve([bx - 24, by - 8], [bx, by + 8], [bx + 24, by - 10], 9), "#5b6b82");
// legs standing on the dog's paw
Ps(curve([640, 486], [628, 520], [624, 540], 24), "#8d99ae", 7);
Ps(curve([696, 482], [700, 516], [702, 538], 24), "#8d99ae", 7);
P(ell(618, 548, 30, 15), "#5b6b82", 6);
P(ell(706, 546, 30, 15), "#5b6b82", 6);
// body leaning into the heist
P(ell(668, 420, 84, 102, 0.22), "#8d99ae", 8);
P(ell(684, 446, 52, 68, 0.22), "#e8ecf2", 0);
// arm reaching right, grabbing a donut mid-air
Ps(curve([724, 402], [786, 388], [826, 404], 22), "#8d99ae", 7);
P(circ(852, 412, 34), "#e8b06a", 6);
P(ell(852, 404, 30, 22), "#f28482", 0);
P(circ(852, 410, 11), "#2a7f7f", 4);
P(circ(830, 408, 20), "#5b6b82", 6);                      // grabbing paw
// other arm hugging a cookie to its chest
Ps(curve([612, 416], [584, 452], [600, 486], 22), "#8d99ae", 7);
cookie(612, 492, 30, "#e8ecf2");
P(circ(596, 478, 18), "#5b6b82", 6);
// head: mask, bulging stuffed cheeks, cookie in mouth
P(circ(596, 300, 26), "#8d99ae", 6);                      // ears
P(circ(700, 292, 26), "#8d99ae", 6);
P(circ(596, 300, 13), "#f2b8c6", 0);
P(circ(700, 292, 13), "#f2b8c6", 0);
P(circ(648, 332, 80), "#aeb9c9", 8);
P(ell(648, 322, 78, 36, -0.05), "#334155", 0);            // bandit mask
for (const ex of [618, 678]) {                            // gleeful eyes in mask
  P(ell(ex, 322, 17, 21), "#ffffff", 4);
  P(circ(ex + 6, 316, 8), "#262230", 0);
  P(circ(ex + 9, 312, 3), "#ffffff", 0);
}
P(ell(588, 386, 36, 34), "#e8ecf2", 6);                   // stuffed cheeks
P(ell(710, 382, 36, 34), "#e8ecf2", 6);
P(ell(650, 392, 40, 32), "#f4f6fa", 6);                   // snout
P(ell(652, 376, 15, 11), "#262230", 4);                   // nose
cookie(650, 424, 26, "#f4f6fa");                               // cookie in mouth
stroke(curve([612, 402], [650, 428], [688, 400], 6), "#334155");
// crumbs flying
for (const [cx, cy] of [[560, 440], [742, 470], [700, 300], [580, 350], [770, 330]] as const)
  P(circ(cx, cy, 7), "#d99a4e", 3);
Ps([star(770, 250, 18)], "#ffe9a8", 0);
Ps(heart(548, 268, 20), "#f2849b", 5);

// ---- downsample + PNG encode ----
const out = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  let r = 0, g = 0, b = 0;
  for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
    const i = ((y * SS + dy) * SW + x * SS + dx) * 3;
    r += px[i]; g += px[i + 1]; b += px[i + 2];
  }
  const o = (y * W + x) * 3, n = SS * SS;
  out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
}
const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  Buffer.from(out.buffer, y * W * 3, W * 3).copy(raw, y * (1 + W * 3) + 1);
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
const dest = process.argv[2] ?? "/output/entry.png";
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, png);
console.log(`wrote ${dest} ${png.length} bytes`);
