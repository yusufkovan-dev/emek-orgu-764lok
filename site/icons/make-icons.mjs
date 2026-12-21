// Dev-only icon generator: node site/icons/make-icons.mjs
// White yarn ball with three curved strokes and a hook stroke on black.
// Minimal PNG encoder (8-bit grayscale) on Node zlib; no external tool.
import { deflateSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export function encodePng(size, gray) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const raw = Buffer.alloc((size + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size + 1)] = 0; // filter: none
    gray.copy(raw, y * (size + 1) + 1, y * size, (y + 1) * size);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// geometry in unit square coordinates
function bezier(p0, p1, p2, n = 28) {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
  });
}
function distToPolyline(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
  }
  return best;
}

function scene(scale) {
  // scale shrinks everything toward the centre (maskable keeps content in the safe zone)
  const s = (v) => 0.5 + (v - 0.5) * scale;
  const pt = ([x, y]) => [s(x), s(y)];
  const ball = { c: [0.5, 0.5], r: 0.3 * scale };
  const strokes = [
    bezier(pt([0.24, 0.42]), pt([0.5, 0.3]), pt([0.76, 0.46])),
    bezier(pt([0.21, 0.55]), pt([0.5, 0.42]), pt([0.79, 0.6])),
    bezier(pt([0.26, 0.69]), pt([0.5, 0.56]), pt([0.74, 0.74])),
  ].map((pts) => pts);
  // hook: shaft from the ball to the top right, small curl at the end
  const shaft = [pt([0.66, 0.66]), pt([0.86, 0.2])];
  const curl = bezier(pt([0.86, 0.2]), pt([0.86, 0.11]), pt([0.78, 0.1]), 10);
  const hook = [...shaft, ...curl.slice(1)];
  return { ball, strokes, hook, line: 0.016 * scale, hookW: 0.022 * scale, halo: 0.04 * scale };
}

export function drawIcon(size, scale = 1) {
  const sc = scene(scale);
  const gray = Buffer.alloc(size * size);
  const ss = 2; // 2x2 supersampling
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const px = (x + (sx + 0.5) / ss) / size;
          const py = (y + (sy + 0.5) / ss) / size;
          let v = 0; // black
          const inBall = Math.hypot(px - sc.ball.c[0], py - sc.ball.c[1]) <= sc.ball.r;
          if (inBall) {
            v = 255;
            for (const st of sc.strokes) if (distToPolyline(px, py, st) <= sc.line) v = 0;
          }
          const dh = distToPolyline(px, py, sc.hook);
          if (dh <= sc.hookW) v = 255;
          else if (dh <= sc.halo && inBall) v = 0; // black gap where the hook crosses the ball
          acc += v;
        }
      }
      gray[y * size + x] = Math.round(acc / (ss * ss));
    }
  }
  return encodePng(size, gray);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(join(here, "icon-192.png"), drawIcon(192));
  writeFileSync(join(here, "icon-512.png"), drawIcon(512));
  writeFileSync(join(here, "maskable-512.png"), drawIcon(512, 0.8));
  console.log("icons written");
}
