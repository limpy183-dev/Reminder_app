// Generates assets/icon.png + assets/icon.ico from code, so the repo carries no binary blobs.
// Run: npm run icon
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;

/* ---------- tiny PNG encoder ---------- */
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePNG(rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- draw ---------- */
const px = Buffer.alloc(SIZE * SIZE * 4);

function blend(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || a <= 0) return;
  const i = (y * SIZE + x) * 4;
  const sa = Math.min(1, a);
  const da = px[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  if (oa === 0) return;
  px[i] = (r * sa + px[i] * da * (1 - sa)) / oa;
  px[i + 1] = (g * sa + px[i + 1] * da * (1 - sa)) / oa;
  px[i + 2] = (b * sa + px[i + 2] * da * (1 - sa)) / oa;
  px[i + 3] = oa * 255;
}

// rounded-rect background with a blue -> violet gradient (One UI flavoured)
const R = 58;
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const dx = Math.max(R - x, x - (SIZE - 1 - R), 0);
    const dy = Math.max(R - y, y - (SIZE - 1 - R), 0);
    const d = Math.hypot(dx, dy);
    const a = Math.max(0, Math.min(1, R - d + 0.5));
    const t = (x + y) / (SIZE * 2);
    blend(x, y, 30 + 90 * t, 120 + 20 * t, 250 - 20 * t, a);
  }
}

function ring(cx, cy, radius, width, r, g, b) {
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const d = Math.abs(Math.hypot(x - cx, y - cy) - radius);
      const a = Math.max(0, Math.min(1, width / 2 - d + 0.5));
      blend(x, y, r, g, b, a);
    }
}

function line(x1, y1, x2, y2, width, r, g, b) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  for (let s = 0; s <= len; s += 0.25) {
    const x = x1 + ((x2 - x1) * s) / len;
    const y = y1 + ((y2 - y1) * s) / len;
    for (let oy = -width; oy <= width; oy++)
      for (let ox = -width; ox <= width; ox++) {
        const a = Math.max(0, Math.min(1, width / 2 - Math.hypot(ox, oy) + 0.7));
        blend(Math.round(x + ox), Math.round(y + oy), r, g, b, a);
      }
  }
}

const C = SIZE / 2;
ring(C, C, 78, 13, 255, 255, 255);
line(C, C, C, C - 46, 6, 255, 255, 255); // minute hand
line(C, C, C + 34, C + 16, 6, 255, 255, 255); // hour hand
ring(C, C, 4, 12, 255, 255, 255);

/* ---------- write ---------- */
const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
const png = encodePNG(px, SIZE, SIZE);
fs.writeFileSync(path.join(out, 'icon.png'), png);

// ICO with a single PNG-compressed entry (supported since Vista)
const dir = Buffer.alloc(6 + 16);
dir.writeUInt16LE(0, 0);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(1, 4);
dir[6] = 0; // 0 means 256
dir[7] = 0;
dir.writeUInt16LE(1, 10);
dir.writeUInt16LE(32, 12);
dir.writeUInt32LE(png.length, 14);
dir.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([dir, png]));

console.log('wrote assets/icon.png and assets/icon.ico');
