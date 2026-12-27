/* Draws every app icon from one pixel map: an octopus with eight arms in a
   treasure chest (OCTRO · TROVE · BOX).   Run: node tools/build-icons.cjs
   Rows are the LEFT half and get mirrored; the light always comes from the left. */
const fs = require('fs'), path = require('path'), zlib = require('zlib');

const COLORS = {
  X: '#6b3f00', B: '#ffd23f', H: '#fff0a8', D: '#d99a12',   // octopus: outline, body, shine, shade
  W: '#ffffff', K: '#2b1a00', C: '#ff9a5c',                 // eyes and mouth, cheeks
  N: '#3a1d08', M: '#8f4a1e', m: '#b8692c', Y: '#ffd23f',   // chest: edge, wood, lit wood, lock
};
const HALF = `
........XXXXX
......XXBBBBB
.....XBHHBBBB
.....XBHBBBBB
.XXX.XBBBBBBB
XBBBXXBBWKBBB
XBXBBXBBKKBBB
XDXXXXBCBBBKB
XBBXXXXBBBBBK
.XBBBBXBBBBBB
.XXXBBBBBBBBB
XBBBBBBXXBBXN
XDDBXBBXmXBBX
.XXXXBBXmXBDX
XNNNNXBBXNXXN
XNmmmXBBXmNYY
XNMMXBBXMMNYK
XNMMXDXMMMNNN
XNMMMXMMMMMMM
XNNNNNNNNNNNN`.trim().split('\n');
const SPRITE = HALF.map((r) => r + [...r].reverse().join('').replace(/H/g, 'B').replace(/KW/g, 'WK'));
const W = SPRITE[0].length, H = SPRITE.length;
if (SPRITE.some((r) => r.length !== W || /[^.A-Za-z]/.test(r))) throw new Error('uneven or unknown pixels');

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]), sum = Buffer.alloc(4);
  len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
// cell = whole screen pixels per sprite pixel, so every edge stays sharp
function icon(file, size, cell, bg, tall = size) {
  const row = size * 4 + 1, raw = Buffer.alloc(row * tall);
  const put = (x, y, hex) => { const i = y * row + 1 + x * 4; raw.writeUInt32BE((parseInt(hex.slice(1), 16) * 256 + 255) >>> 0, i); };
  if (bg) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) put(x, y, bg);
  const ox = Math.floor((size - W * cell) / 2), oy = Math.floor((tall - H * cell) / 2);
  SPRITE.forEach((r, j) => [...r].forEach((c, i) => {
    if (c !== '.') for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) put(ox + i * cell + x, oy + j * cell + y, COLORS[c]);
  }));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(tall, 4); head[8] = 8; head[9] = 6;
  fs.writeFileSync(path.join(OUT, file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
const OUT = process.argv[2] || path.join(__dirname, '..');
icon('logo.png', W * 8, 8, null, H * 8);               // in-app logo, no margin: show it at multiples of 26x20
icon('icon-512.png', 512, 19);
icon('icon-192.png', 192, 7);
icon('apple-touch-icon.png', 180, 6, '#0b0b1f');       // iOS fills see-through icons with black
icon('favicon-32.png', 32, 1);
icon('icon-maskable-512.png', 512, 12, '#0b0b1f');     // Android may crop these to a circle
icon('icon-maskable-192.png', 192, 4, '#0b0b1f');
console.log('icons written to ' + OUT);
