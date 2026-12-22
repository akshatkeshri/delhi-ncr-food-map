// Generates the PWA PNG icons at build time so the repo stays text-only.
// Draws a simple map-pin mark matching public/icons/icon.svg.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function pixel(x, y, size) {
  const u = x / size;
  const v = y / size;
  // Rounded-square background (#c2410c), transparent corners.
  const r = 0.22;
  const dx = Math.max(r - u, u - (1 - r), 0);
  const dy = Math.max(r - v, v - (1 - r), 0);
  if (dx * dx + dy * dy > r * r) return [0, 0, 0, 0];
  // White pin: circle plus triangle tail.
  const pinCx = 0.5;
  const pinCy = 0.4;
  const dist = Math.hypot(u - pinCx, v - pinCy);
  const inTail = v > pinCy && v < 0.88 && Math.abs(u - pinCx) < (0.88 - v) * 0.55;
  if (dist < 0.28 || inTail) {
    // Amber centre.
    if (dist < 0.16) return [245, 158, 11, 255];
    return [255, 247, 237, 255];
  }
  return [194, 65, 12, 255];
}

function makePng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  let offset = 0;
  for (let y = 0; y < size; y++) {
    raw[offset++] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y, size);
      raw[offset++] = r;
      raw[offset++] = g;
      raw[offset++] = b;
      raw[offset++] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(`${root}/public/icons`, { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(`${root}/public/icons/icon-${size}.png`, makePng(size));
}
console.log('Generated PWA icons: icon-192.png, icon-512.png');
