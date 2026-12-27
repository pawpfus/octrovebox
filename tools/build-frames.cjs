/* Pixel frames for the skins. Each skin gets its own 9-slice border, drawn on a
   grid of 2px cells and written into styles.css between the FRAMES markers.
   Run: node tools/build-frames.cjs

   n     corner size in cells        t   length of the repeating edge tile
   edge  outer→inner colour keys; a string per row, repeated along the edge
   far   same for the bottom/right edges (default: same as edge)
   tl    top-left corner, mirrored to the others; tr / bl / br override it
   over  cells painted on top of one corner ('.' = leave alone)               */
const fs = require('fs');
const path = require('path');

const ROUND = ['..dd', '.dll', 'dllp', 'dlp.'];
const pad = (rows, n, edge) => Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) =>
  (rows[y] && rows[y][x]) || edge[Math.min(x, y)] || '.').join(''));

const FRAMES = {
  // thick LCD bezel
  gameboy: { n: 4, t: 4, r: 4, c: { d: '#04140a', l: '#7d9a10', p: '#0b2a0b' },
    edge: ['d', 'l', 'l', 'p'], tl: ['.ddd', 'dlll', 'dlll', 'dllp'] },
  // rounded double line, like a 16-bit RPG window
  snes: { n: 4, t: 4, r: 7, c: { d: '#120d24', l: '#b3a6e0', p: '#6f5fc0' },
    edge: ['d', 'l', 'p', '.'], tl: ROUND },
  // cabinet corners: cyan and magenta brackets on a thin line
  arcade: { n: 8, t: 4, r: 0, c: { d: '#000006', l: '#34346e', C: '#2ff0ff', M: '#ff2fd0' },
    edge: ['d', 'l', '.', '.', '.', '.', '.', '.'],
    tl: pad(['dddddddd', 'dCCCCCCC', 'dCCCCCCC', 'dCC.....', 'dCC.....', 'dCC.....', 'dCC.....', 'dCC.....'], 8, ''),
    swap: { tr: { C: 'M' }, bl: { C: 'M' } } },
  // brick wall with a block in each corner
  mario: { n: 4, t: 8, r: 0, c: { s: '#2e1000', h: '#c86a2c', b: '#a04a18', y: '#c89400' },
    edge: ['ssssssss', 'hhhhhhhs', 'bbbsbbbb', 'ssssssss'], tl: ['ssss', 'syys', 'syys', 'ssss'] },
  // rounded shell with coral growing out of the bottom corners
  undersea: { n: 12, t: 4, r: 7, c: { d: '#02141c', l: '#2ba89c', p: '#126a82', c: '#ff6bc4', e: '#c23f8f', k: '#ff9f5a', w: '#ffd0a8' },
    edge: ['d', 'l', 'p', '.', '.', '.', '.', '.', '.', '.', '.', '.'], tl: pad(ROUND, 12, ['d', 'l', 'p']),
    over: {
      bl: ['............', '..cc........', '..ce........', '.cce.cc.....', '.cee.ce.....', '.ccccce.....', '..ccee..kk..',
        '...cce..kw..', '...cceckkk..', '...ccekk....', '..cccckk....', '............'],
      br: ['............', '............', '............', '............', '............', '......kk....', '......kw.kk.',
        '......kk.kw.', '......kkkkk.', '.......kkk..', '......kkkk..', '............'] } },
  // engraved gold: lit from the top-left, a stud in each corner
  midas: { n: 8, t: 8, r: 0, c: { d: '#0a0700', h: '#e8c45a', m: '#8a6d10', o: '#3d2c06' },
    edge: ['d', 'hhhhhhhh', 'mmmommmm', 'o', '.', '.', '.', '.'], far: ['d', 'o', 'mmmommmm', 'h', '.', '.', '.', '.'],
    tl: ['dddddddd', 'dhhhhhhh', 'dhmmmmmm', 'dhmhhhoo', 'dhmhmmo.', 'dhmhmmo.', 'dhmooo..', 'dhmo....'],
    tr: ['dddddddd', 'hhhhhhod', 'mmmmmmod', 'oohhhmod', '.hmmomod', '.hmmomod', '..ooomod', '....hmod'],
    bl: ['dhmo....', 'dhmhhh..', 'dhmhmmo.', 'dhmhmmo.', 'dhmoooHH', 'dhmmmmmm', 'dooooooo', 'dddddddd'],
    br: ['....hmod', '..hhhmod', '.hmmomod', '.hmmomod', 'hhooomod', 'mmmmmmod', 'oooooood', 'dddddddd'] },
};

function grid(f) {
  const { n, t } = f, size = 2 * n + t;
  const g = Array.from({ length: size }, () => Array(size).fill('.'));
  const at = (e, i, j) => (e[i].length > 1 ? e[i][j % e[i].length] : e[i]);
  const far = f.far || f.edge;
  for (let i = 0; i < n; i++) for (let j = 0; j < t; j++) {
    g[i][n + j] = at(f.edge, i, j); g[n + j][i] = at(f.edge, i, j);
    g[size - 1 - i][n + j] = at(far, i, j); g[n + j][size - 1 - i] = at(far, i, j);
  }
  const flipX = (r) => r.map((s) => [...s].reverse().join('')), flipY = (r) => [...r].reverse();
  const corner = { tl: f.tl, tr: f.tr || flipX(f.tl), bl: f.bl || flipY(f.tl), br: f.br || flipY(flipX(f.tl)) };
  for (const k of Object.keys(corner)) {
    const ox = k[1] === 'l' ? 0 : n + t, oy = k[0] === 't' ? 0 : n + t;
    const swap = (f.swap && f.swap[k]) || {}, over = f.over && f.over[k];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let ch = corner[k][y][x]; ch = swap[ch] || ch;
      if (over && over[y][x] !== '.') ch = over[y][x];
      g[oy + y][ox + x] = ch === 'H' ? 'h' : ch;
    }
  }
  return g;
}
function svg(f) {
  const g = grid(f), size = g.length, paths = {};
  g.forEach((row, y) => { for (let x = 0; x < size;) {
    const ch = row[x]; let w = 1; while (x + w < size && row[x + w] === ch) w++;
    if (ch !== '.') { if (!f.c[ch]) throw new Error('no colour for ' + ch); (paths[ch] = paths[ch] || []).push(`M${x} ${y}h${w}v1h-${w}z`); }
    x += w;
  } });
  const body = Object.entries(paths).map(([k, d]) => `<path fill='${f.c[k].replace('#', '%23')}' d='${d.join('')}'/>`).join('');
  return `<svg xmlns='http://www.w3.org/2000/svg' width='${size * 2}' height='${size * 2}' viewBox='0 0 ${size} ${size}' shape-rendering='crispEdges'>${body}</svg>`;
}

const css = [':root {', ...Object.entries(FRAMES).map(([id, f]) => `  --fr-${id}: url("data:image/svg+xml,${svg(f)}");`), '}',
  ...Object.entries(FRAMES).map(([id, f]) => `body[data-theme="${id}"] { --frame: var(--fr-${id}); --frame-n: ${f.n * 2}; --frame-r: ${f.r}px; --frame-fit: ${[...f.edge, ...(f.far || [])].some((e) => e.length > 1) ? 'round' : 'stretch'}; }`)].join('\n');
const file = path.join(__dirname, '..', 'styles.css');
const raw = fs.readFileSync(file, 'utf8'), crlf = raw.includes('\r\n');
const out = raw.replace(/\r\n/g, '\n').replace(/(\/\* FRAMES:START[^\n]*\n)[\s\S]*?(\/\* FRAMES:END \*\/)/, (_, a, b) => a + css + '\n' + b);
if (!out.includes(css)) throw new Error('FRAMES markers not found in styles.css');
fs.writeFileSync(file, crlf ? out.replace(/\n/g, '\r\n') : out);
console.log(Object.keys(FRAMES).length + ' frames, ' + css.length + ' bytes');
