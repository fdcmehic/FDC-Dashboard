// Generates the bar-chart tray/app icons with no image dependencies — a
// hand-rolled PNG encoder (zlib + CRC32). Writes a 32px tray icon and a 256px
// app icon (electron-builder needs >=256 for the Windows .ico).
// Re-run with:  node assets/make-icon.cjs
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(w, h, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    raw[y * stride] = 0; // filter: none
    rgba.copy(raw, y * stride + 1, y * w * 4, y * w * 4 + w * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Three ascending bars (a mini Pace Preview) in FDCDash purple, drawn from
// 32px reference coordinates and scaled to any size S.
function drawIcon(S) {
  const rgba = Buffer.alloc(S * S * 4, 0);
  const set = (x, y, r, g, b, a) => {
    if (x < 0 || y < 0 || x >= S || y >= S) return;
    const i = (y * S + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  };
  const rect = (x0, y0, x1, y1, r, g, b) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, r, g, b, 255);
  };
  const f = (v) => Math.round((v / 32) * S); // scale 32-based coords to S
  const P = [175, 135, 255]; // ~ANSI 256 #135 / #af87ff
  rect(f(6), f(18), f(11), f(27), P[0], P[1], P[2]);
  rect(f(13), f(12), f(18), f(27), P[0], P[1], P[2]);
  rect(f(20), f(6), f(25), f(27), P[0], P[1], P[2]);
  rect(f(5), f(27), f(26), f(29), 158, 158, 170); // baseline
  return encodePng(S, S, rgba);
}

for (const [name, size] of [['icon.png', 32], ['icon-256.png', 256]]) {
  const out = path.join(__dirname, name);
  fs.writeFileSync(out, drawIcon(size));
  console.log('wrote', out, `(${size}x${size})`);
}
