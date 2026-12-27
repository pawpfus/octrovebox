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
  // clean console bevel: lit from the top left, corners notched
  default: { n: 4, t: 4, r: 4, c: { d: '#050510', h: '#4a4a92', p: '#2e2e63', s: '#15153a' },
    edge: ['d', 'h', '.', '.'], far: ['d', 's', '.', '.'],
    tl: ['.ddd', 'dhhh', 'dhp.', 'dh..'], tr: ['ddd.', 'hhsd', '.psd', '..sd'], bl: ['dh..', 'dhp.', 'dsss', '.ddd'], br: ['..sd', '.psd', 'sssd', 'ddd.'] },
  // thick LCD bezel
  gameboy: { n: 6, t: 4, r: 4, c: { d: '#061a08', h: '#c3e02e', l: '#86a51a', m: '#4c7d2c', p: '#0d290e' },
    edge: ['d', 'l', 'm', 'p', '.', '.'], far: ['d', 'm', 'm', 'p', '.', '.'],
    tl: ['.ddddd', 'dhhlll', 'dhddmm', 'dldlpp', 'dlmp..', 'dlmp..'], tr: ['ddddd.', 'lllhmd', 'mmddmd', 'pplдmd', '..pmmd', '..pmmd'].map((s) => s.replace('д', 'd')),
    bl: ['dlmp..', 'dlmp..', 'dldlpp', 'dhddmm', 'dmmmmm', '.ddddd'], br: ['..pmmd', '..pmmd', 'ppldmd', 'mmddmd', 'mmmmmd', 'ddddd.'] },
  // rounded double line, like a 16-bit RPG window
  snes: { n: 6, t: 4, r: 7, c: { d: '#0b0718', l: '#e6dfff', p: '#8f7fd0', q: '#5b4c9c', g: '#7ff0e0', k: '#2b8f94' },
    edge: ['d', 'l', 'p', '.', '.', '.'], far: ['d', 'q', 'p', '.', '.', '.'],
    tl: ['..dddd', '.dllll', 'dllppp', 'dlpgk.', 'dlpk..', 'dlp...'], tr: ['dddd..', 'llllq.'.replace('q.', 'd.'), 'pppqqd', '.kgpqd', '..kpqd', '...pqd'],
    bl: ['dlp...', 'dlpk..', 'dlpgk.', 'dqqppp', '.dqqqq', '..dddd'], br: ['...pqd', '..kpqd', '.kgpqd', 'pppqqd', 'qqqqd.', 'dddd..'] },
  // cabinet corners: cyan and magenta brackets on a thin line
  arcade: { n: 8, t: 4, r: 0, c: { d: '#000006', l: '#3a3f78', C: '#2ff0ff', M: '#ff2fd0' },
    edge: ['d', 'l', '.', '.', '.', '.', '.', '.'],
    tl: pad(['dddddddd', 'dCCCCCCC', 'dCCCCCCC', 'dCC.....', 'dCC.....', 'dCC.....', 'dCC.....', 'dCC.....'], 8, ''),
    swap: { tr: { C: 'M' }, bl: { C: 'M' } } },
  // carved sandstone with a turquoise tile in each corner
  mario: { n: 6, t: 8, r: 0, c: { s: '#1a0812', h: '#f0bf86', b: '#c98a56', e: '#8a5238', t: '#4fc4b8', u: '#1f6f70', w: '#c8fff2' },
    edge: ['ssssssss', 'hhhhhhhh', 'bbebbbeb', 'eeeeeeee', '.', '.'], far: ['ssssssss', 'eeeeeeee', 'bbebbbeb', 'hhhhhhhh', '.', '.'],
    tl: ['ssssss', 'shhhhh', 'shsssb', 'shswts', 'shsttu', 'shbsus'], tr: ['ssssss', 'hhhhes', 'bssses', 'swtses', 'sttues', 'susbes'].map((r) => r),
    bl: ['shbsts', 'shswtu', 'shstus', 'shsssb', 'seeeee', 'ssssss'], br: ['stsbes', 'swtues', 'stuses', 'bssses', 'eeeees', 'ssssss'] },
  // rounded shell with coral growing out of the bottom corners
  undersea: { n: 12, t: 4, r: 7, c: { d: '#02141c', l: '#4fc9bd', p: '#16687e', c: '#ff6bc4', e: '#c23f8f', k: '#ff9f5a', w: '#ffd0a8' },
    edge: ['d', 'l', 'p', '.', '.', '.', '.', '.', '.', '.', '.', '.'], tl: pad(ROUND, 12, ['d', 'l', 'p']),
    over: {
      bl: ['............', '..cc........', '..ce........', '.cce.cc.....', '.cee.ce.....', '.ccccce.....', '..ccee..kk..',
        '...cce..kw..', '...cceckkk..', '...ccekk....', '..cccckk....', '............'],
      br: ['............', '............', '............', '............', '............', '......kk....', '......kw.kk.',
        '......kk.kw.', '......kkkkk.', '.......kkk..', '......kkkk..', '............'] } },
  // engraved gold: lit from the top-left, a stud in each corner
  midas: { n: 8, t: 8, r: 0, c: { d: '#0a0700', h: '#ffe08a', m: '#a87c24', o: '#4a3410' },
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
  ...Object.entries(FRAMES).map(([id, f]) => `body[data-theme="${id}"] { --frame: var(--fr-${id}); --frame-n: ${f.n * 2}; --frame-r: ${f.r}px; --frame-fit: ${[...f.edge, ...(f.far || [])].some((e) => e.length > 1) ? 'repeat' : 'stretch'}; }`)].join('\n');
const file = path.join(__dirname, '..', 'styles.css');
const raw = fs.readFileSync(file, 'utf8'), crlf = raw.includes('\r\n');
const out = raw.replace(/\r\n/g, '\n').replace(/(\/\* FRAMES:START[^\n]*\n)[\s\S]*?(\/\* FRAMES:END \*\/)/, (_, a, b) => a + css + '\n' + b);
if (!out.includes(css)) throw new Error('FRAMES markers not found in styles.css');
fs.writeFileSync(file, crlf ? out.replace(/\n/g, '\r\n') : out);
console.log(Object.keys(FRAMES).length + ' frames, ' + css.length + ' bytes');
