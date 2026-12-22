/* 生成扩展图标 PNG（无第三方依赖）：node tools/make-icons.js */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function inRoundedRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

// 返回 [r,g,b,a]
function sample(x, y) {
  // 背景圆角方块
  if (!inRoundedRect(x, y, 0.02, 0.02, 0.98, 0.98, 0.22)) return [0, 0, 0, 0];
  const t = Math.min(1, Math.max(0, (x + y) / 2));
  let r = 124 + (168 - 124) * t;
  let g = 58 + (85 - 58) * t;
  let b = 237 + (247 - 237) * t;

  // 文档图标
  const inDoc = inRoundedRect(x, y, 0.28, 0.2, 0.72, 0.8, 0.045);
  const folded = (y - 0.2) + (0.72 - x) < 0.145;
  if (inDoc && !folded) {
    r = g = b = 255;
    // 三条紫色横线
    const lines = [
      [0.38, 0.45, 0.34, 0.62],
      [0.5, 0.57, 0.34, 0.62],
      [0.62, 0.69, 0.34, 0.56]
    ];
    for (const [y0, y1, x0, x1] of lines) {
      if (y >= y0 && y <= y1 && x >= x0 && x <= x1) {
        r = 124; g = 58; b = 237;
        break;
      }
    }
  }
  return [r, g, b, 255];
}

function render(size) {
  const SS = 4;
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let ar = 0, ag = 0, ab = 0, aa = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          const [r, g, b, a] = sample(x, y);
          const af = a / 255;
          ar += r * af; ag += g * af; ab += b * af; aa += af;
        }
      }
      const n = SS * SS;
      const a = aa / n;
      const i = (py * size + px) * 4;
      out[i] = aa > 0 ? Math.round(ar / aa) : 0;
      out[i + 1] = aa > 0 ? Math.round(ag / aa) : 0;
      out[i + 2] = aa > 0 ? Math.round(ab / aa) : 0;
      out[i + 3] = Math.round(a * 255);
    }
  }
  return encodePng(size, size, out);
}

const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = render(size);
  fs.writeFileSync(path.join(dir, `icon${size}.png`), png);
  console.log(`icons/icon${size}.png (${png.length} bytes)`);
}
