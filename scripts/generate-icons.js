const fs = require('fs');
const zlib = require('zlib');

// ---- минимальный PNG-энкодер ----
var CRC_TABLE = (function () {
  var t = new Uint32Array(256);
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  var c = 0xFFFFFFFF;
  for (var i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  var len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  var td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  var crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  var sig = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  var ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  var raw = Buffer.alloc((w * 4 + 1) * h);
  for (var y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  var idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---- тёмный радар: фон #0a0e1a, ярко-синие кольца, зелёная стрелка ----
var BG = [10, 14, 26];
var BLUE = [96, 165, 250];
var GREEN = [52, 211, 153];

function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
function distToSegment(px, py, x1, y1, x2, y2) {
  var dx = x2 - x1, dy = y2 - y1;
  var t = ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy);
  t = Math.max(0, Math.min(1, t));
  var cx = x1 + t * dx, cy = y1 + t * dy;
  return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
}

function drawIcon(size) {
  var buf = Buffer.alloc(size * size * 4);
  var k = size / 64;
  var cx = 32 * k, cy = 32 * k;
  var rings = [
    { r: 28 * k, a: 0.45 },
    { r: 18 * k, a: 0.65 },
    { r: 8 * k, a: 0.95 }
  ];
  var ringHalf = Math.max(0.9, 1.1 * k);
  var sweepHalf = Math.max(1.1, 1.4 * k);
  var dots = [
    { x: 32 * k, y: 32 * k, r: 2.8 * k, c: GREEN },
    { x: 44 * k, y: 22 * k, r: 2.4 * k, c: GREEN },
    { x: 22 * k, y: 40 * k, r: 2.4 * k, c: BLUE }
  ];

  for (var y = 0; y < size; y++) {
    for (var x = 0; x < size; x++) {
      var idx = (y * size + x) * 4;
      var r = BG[0], g = BG[1], b = BG[2];
      var px = x + 0.5, py = y + 0.5;
      var dc = Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));

      for (var ri = 0; ri < rings.length; ri++) {
        var ring = rings[ri];
        var cov = clamp01(ringHalf + 0.75 - Math.abs(dc - ring.r));
        if (cov > 0) {
          var a = ring.a * cov;
          r = r * (1 - a) + BLUE[0] * a;
          g = g * (1 - a) + BLUE[1] * a;
          b = b * (1 - a) + BLUE[2] * a;
        }
      }

      var dSweep = distToSegment(px, py, cx, cy, cx, 6 * k);
      var covS = clamp01(sweepHalf + 0.75 - dSweep);
      if (covS > 0) {
        r = r * (1 - covS) + GREEN[0] * covS;
        g = g * (1 - covS) + GREEN[1] * covS;
        b = b * (1 - covS) + GREEN[2] * covS;
      }

      for (var di = 0; di < dots.length; di++) {
        var dot = dots[di];
        var dd = Math.sqrt((px - dot.x) * (px - dot.x) + (py - dot.y) * (py - dot.y));
        var covD = clamp01(dot.r + 0.75 - dd);
        if (covD > 0) {
          r = r * (1 - covD) + dot.c[0] * covD;
          g = g * (1 - covD) + dot.c[1] * covD;
          b = b * (1 - covD) + dot.c[2] * covD;
        }
      }

      buf[idx] = Math.round(r);
      buf[idx + 1] = Math.round(g);
      buf[idx + 2] = Math.round(b);
      buf[idx + 3] = 255;
    }
  }
  return encodePNG(size, size, buf);
}

var manifest = {
  name: 'CoinRadar — курсы криптовалют',
  short_name: 'CoinRadar',
  description: 'Мониторинг криптовалют в реальном времени: курсы, графики, новости.',
  lang: 'ru',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#f8fafc',
  theme_color: '#ffffff',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }
  ]
};

fs.writeFileSync('apple-touch-icon.png', drawIcon(180));
fs.writeFileSync('icon-192.png', drawIcon(192));
fs.writeFileSync('icon-512.png', drawIcon(512));
fs.writeFileSync('manifest.json', JSON.stringify(manifest, null, 2));
console.log('PWA icons (dark) + manifest.json generated');
