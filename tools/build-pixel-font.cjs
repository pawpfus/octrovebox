/* Compiles pixel-icons.txt into fonts/octro-pixels.woff2: a tiny colour font
   (COLR v0 + CPAL) that maps to the same characters as the emoji the app
   already uses, so every icon renders as pixel art with no markup changes.
   No dependencies.   Usage: node tools/build-pixel-font.cjs  */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const PX = 125, UPM = 1000;                       // 1em = 8 pixels, same grid as Press Start 2P
const PALETTE = {
  k: '1a1433', w: 'ffffff', l: 'c9d0e4', s: '8a93b2', d: '4b5272', r: 'ff5d5d', R: 'b02340',
  o: 'ff9f1c', y: 'ffd23f', Y: 'c98a00', O: 'b85f10', c: 'fff0b8', g: '4be35a', G: '1f8a37',
  b: '4fa9ff', B: '2560b8', p: 'b06bff', P: '6a3ab8', m: 'ff6bc4', M: 'b8368a', n: 'a5663a',
  N: '6b3d20', t: '2fd0c0', T: '15807a', h: 'e8c49a',
};
const OUTLINE = '#', letters = Object.keys(PALETTE);

/* ---- parse ---- */
const icons = [];
let curIcon = null;
for (const line of fs.readFileSync(path.join(__dirname, 'pixel-icons.txt'), 'utf8').split(/\r?\n/)) {
  if (line.startsWith('= ')) {
    const [, ch, flag] = line.split(' ');
    icons.push(curIcon = { ch, cp: ch.codePointAt(0), flag, rows: [] });
  } else if (curIcon && line && !line.startsWith('# ')) curIcon.rows.push(line);
}
for (const ic of icons) {
  if (ic.flag === 'm') ic.rows = ic.rows.map((r) => r + [...r].reverse().join(''));
  const w = ic.flag === 's' ? 8 : 12;
  ic.rows.forEach((r, i) => {
    if (r.length !== w) throw new Error(`${ic.ch} row ${i + 1}: ${r.length} wide, expected ${w}`);
    for (const c of r) if (c !== '.' && !(ic.flag === 's' ? c === '#' : PALETTE[c])) throw new Error(`${ic.ch}: bad "${c}"`);
  });
  if (ic.rows.length > w) throw new Error(`${ic.ch}: ${ic.rows.length} rows, max ${w}`);
}
if (new Set(icons.map((i) => i.cp)).size !== icons.length) throw new Error('duplicate icon');

/* ---- pixels -> merged rectangles -> glyph outlines ---- */
function rects(on, w, h) {
  const out = [], open = new Map();
  for (let y = 0; y <= h; y++) {
    const runs = new Map();
    if (y < h) for (let x = 0; x < w;) {
      if (!on(x, y)) { x++; continue; }
      const s = x; while (x < w && on(x, y)) x++;
      runs.set(s + ',' + x, [s, x]);
    }
    for (const [k, r] of open) if (!runs.has(k)) { out.push([r.x0, r.y0, r.x1, y]); open.delete(k); }
    for (const [k, [a, b]] of runs) if (!open.has(k)) open.set(k, { x0: a, x1: b, y0: y });
  }
  return out;
}
const i16 = (n) => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const glyphs = [{ data: Buffer.alloc(0), adv: UPM, lsb: 0, n: 0 }];
const bbox = { x0: 0, y0: 0, x1: 0, y1: 0 };
let maxPts = 0, maxCont = 0;
function addGlyph(rs, ox, top, adv) {                // ox/top in font units
  if (!rs.length) { glyphs.push({ data: Buffer.alloc(0), adv, lsb: 0 }); return glyphs.length - 1; }
  const pts = [], ends = [];
  for (const [x0, y0, x1, y1] of rs) {
    const X0 = ox + x0 * PX, X1 = ox + x1 * PX, Y0 = top - y0 * PX, Y1 = top - y1 * PX;
    pts.push([X0, Y1], [X0, Y0], [X1, Y0], [X1, Y1]); ends.push(pts.length - 1);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  bbox.x0 = Math.min(bbox.x0, b[0]); bbox.y0 = Math.min(bbox.y0, b[1]);
  bbox.x1 = Math.max(bbox.x1, b[2]); bbox.y1 = Math.max(bbox.y1, b[3]);
  maxPts = Math.max(maxPts, pts.length); maxCont = Math.max(maxCont, ends.length);
  const d = (k) => pts.map((p, i) => i16(p[k] - (i ? pts[i - 1][k] : 0)));
  let data = Buffer.concat([i16(ends.length), ...b.map(i16), ...ends.map(u16), u16(0), Buffer.alloc(pts.length, 1), ...d(0), ...d(1)]);
  if (data.length % 4) data = Buffer.concat([data, Buffer.alloc(4 - data.length % 4)]);
  glyphs.push({ data, adv, lsb: b[0] });
  return glyphs.length - 1;
}

icons.sort((a, b) => a.cp - b.cp);
const cmap = [[0xFE0F, 0]], layers = [], bases = [];
cmap[0][1] = addGlyph([], 0, 0, 0);                  // invisible emoji variation selector
for (const ic of icons) {
  const h = ic.rows.length, at = (x, y) => (ic.rows[y] || '')[x] || '.';
  if (ic.flag === 's') {
    cmap.push([ic.cp, addGlyph(rects((x, y) => at(x, y) !== '.', 8, h), 0, UPM - Math.floor((8 - h) / 2) * PX, UPM)]);
    continue;
  }
  const W = 14, H = h + 2, top = 500 + Math.round(h / 2) * PX + PX;   // centred on the capital letters
  const solid = (x, y) => at(x - 1, y - 1) !== '.';
  const sil = (x, y) => solid(x, y) || solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1);
  ic.base = addGlyph(rects(solid, W, H), 0, top, W * PX);
  cmap.push([ic.cp, ic.base]);
  ic.layers = [[rects(sil, W, H), 0]];
  for (const c of letters) {
    const r = rects((x, y) => at(x - 1, y - 1) === c, W, H);
    if (r.length) ic.layers.push([r, letters.indexOf(c) + 1]);
  }
  ic.top = top; bases.push(ic);
}
for (const ic of bases) {
  ic.first = layers.length;
  for (const [r, pal] of ic.layers) layers.push([addGlyph(r, 0, ic.top, 14 * PX), pal]);
}

/* ---- tables ---- */
const T = {};
const glyf = Buffer.concat(glyphs.map((g) => g.data));
let off = 0; const loca = [u32(0)]; for (const g of glyphs) loca.push(u32(off += g.data.length));
T['glyf'] = glyf; T['loca'] = Buffer.concat(loca);
T['head'] = Buffer.concat([u32(0x10000), u32(0x10000), u32(0), u32(0x5F0F3CF5), u16(3), u16(UPM), Buffer.alloc(16),
  i16(bbox.x0), i16(bbox.y0), i16(bbox.x1), i16(bbox.y1), u16(0), u16(8), i16(2), i16(1), i16(0)]);
const maxAdv = Math.max(...glyphs.map((g) => g.adv));
T['hhea'] = Buffer.concat([u32(0x10000), i16(UPM), i16(0), i16(0), u16(maxAdv), i16(0), i16(0), i16(bbox.x1), i16(1), i16(0), i16(0), Buffer.alloc(8), i16(0), u16(glyphs.length)]);
T['hmtx'] = Buffer.concat(glyphs.flatMap((g) => [u16(g.adv), i16(g.lsb)]));
T['maxp'] = Buffer.concat([u32(0x10000), u16(glyphs.length), u16(maxPts), u16(maxCont), u16(0), u16(0), u16(1), ...Array(8).fill(u16(0))]);
T['post'] = Buffer.concat([u32(0x30000), u32(0), i16(0), i16(0), u32(0), Buffer.alloc(16)]);
cmap.sort((a, b) => a[0] - b[0]);
const bmp = cmap.filter(([c]) => c < 0x10000);
const segs = bmp.map(([c, g]) => [c, (g - c) & 0xFFFF]).concat([[0xFFFF, 1]]), n = segs.length;
const p2 = 2 ** Math.floor(Math.log2(n));
const f4 = Buffer.concat([u16(n * 2), u16(p2 * 2), u16(Math.log2(p2)), u16((n - p2) * 2), ...segs.map((s) => u16(s[0])), u16(0), ...segs.map((s) => u16(s[0])), ...segs.map((s) => u16(s[1])), ...segs.map(() => u16(0))]);
const sub4 = Buffer.concat([u16(4), u16(f4.length + 6), u16(0), f4]);
const sub12 = Buffer.concat([u16(12), u16(0), u32(16 + cmap.length * 12), u32(0), u32(cmap.length), ...cmap.flatMap(([c, g]) => [u32(c), u32(c), u32(g)])]);
T['cmap'] = Buffer.concat([u16(0), u16(2), u16(3), u16(1), u32(20), u16(3), u16(10), u32(20 + sub4.length), sub4, sub12]);
const names = [[1, 'Octro Pixels'], [2, 'Regular'], [3, 'OctroPixels-1'], [4, 'Octro Pixels'], [5, 'Version 1.0'], [6, 'OctroPixels']]
  .map(([id, s]) => [id, Buffer.from(s, 'utf16le').swap16()]);
let no = 0;
T['name'] = Buffer.concat([u16(0), u16(names.length), u16(6 + names.length * 12),
  ...names.flatMap(([id, b]) => { const r = [u16(3), u16(1), u16(0x409), u16(id), u16(b.length), u16(no)]; no += b.length; return r; }), ...names.map((x) => x[1])]);
T['OS/2'] = Buffer.concat([u16(4), i16(UPM), u16(400), u16(5), u16(0), ...Array(10).fill(i16(0)), i16(0), Buffer.alloc(10), Buffer.alloc(16), Buffer.from('OCTR'),
  u16(0x40), u16(bmp[0][0]), u16(0xFFFF), i16(UPM), i16(0), i16(0), u16(1500), u16(500), u32(1), u32(0), i16(500), i16(UPM), u16(0), u16(32), u16(1)]);
T['COLR'] = Buffer.concat([u16(0), u16(bases.length), u32(14), u32(14 + bases.length * 6), u16(layers.length),
  ...bases.flatMap((b) => [u16(b.base), u16(b.first), u16(b.layers.length)]), ...layers.flatMap(([g, p]) => [u16(g), u16(p)])]);
const colours = ['12102a', ...letters.map((l) => PALETTE[l])];
T['CPAL'] = Buffer.concat([u16(0), u16(colours.length), u16(1), u16(colours.length), u32(14), u16(0),
  ...colours.map((h) => Buffer.from([parseInt(h.slice(4, 6), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(0, 2), 16), 255]))]);

/* ---- wrap as WOFF2 (glyf/loca use the null transform) ---- */
const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca'];
const pad4 = (len) => (4 - len % 4) % 4;
const sum = (b) => { b = Buffer.concat([b, Buffer.alloc(pad4(b.length))]); let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + b.readUInt32BE(i)) >>> 0; return s; };
const tags = Object.keys(T).sort((a, b) => (a < b ? -1 : 1));
const sfnt = () => {
  const e = 2 ** Math.floor(Math.log2(tags.length)); let o = 12 + tags.length * 16; const dir = [], body = [];
  for (const t of tags) { dir.push(Buffer.from(t), u32(sum(T[t])), u32(o), u32(T[t].length)); body.push(T[t], Buffer.alloc(pad4(T[t].length))); o += T[t].length + pad4(T[t].length); }
  return Buffer.concat([u32(0x10000), u16(tags.length), u16(e * 16), u16(Math.log2(e)), u16((tags.length - e) * 16), ...dir, ...body]);
};
T['head'].writeUInt32BE((0xB1B0AFBA - sum(sfnt())) >>> 0, 8);
const full = sfnt();
const b128 = (v) => { const o = [v & 127]; while (v >>>= 7) o.unshift((v & 127) | 128); return Buffer.from(o); };
const order = tags.filter((t) => t !== 'loca'); order.splice(order.indexOf('glyf') + 1, 0, 'loca');
const dir = Buffer.concat(order.flatMap((t) => {
  const k = KNOWN.indexOf(t), tr = t === 'glyf' || t === 'loca' ? 0xC0 : 0;
  return [k >= 0 ? Buffer.from([k | tr]) : Buffer.concat([Buffer.from([63]), Buffer.from(t)]), b128(T[t].length)];
}));
const comp = zlib.brotliCompressSync(Buffer.concat(order.map((t) => T[t])), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
let total = 48 + dir.length + comp.length; const tail = pad4(total); total += tail;
const out = Buffer.concat([Buffer.from('wOF2'), u32(0x10000), u32(total), u16(order.length), u16(0), u32(full.length), u32(comp.length), u16(1), u16(0), Buffer.alloc(20), dir, comp, Buffer.alloc(tail)]);
fs.writeFileSync(path.join(__dirname, '..', 'fonts', 'octro-pixels.woff2'), out);

/* ---- report anything the app uses that has no drawing yet ---- */
const have = new Set(icons.map((i) => i.cp)), miss = new Set();
for (const f of ['index.html', 'app.js']) for (const c of fs.readFileSync(path.join(__dirname, '..', f), 'utf8')) {
  if (/\p{Extended_Pictographic}/u.test(c) && !have.has(c.codePointAt(0))) miss.add(c);
}
console.log(`${icons.length} icons, ${glyphs.length} glyphs, ${out.length} bytes. Not drawn: ${[...miss].join(' ') || 'none'}`);
console.log('unicode-range: ' + ['U+FE0F', ...icons.map((i) => 'U+' + i.cp.toString(16).toUpperCase())].join(', '));
