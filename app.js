/* ============================================================
   OCTROVEBOX — game logic
   State persists in localStorage. No backend, no tracking.
============================================================ */

const STORE_KEY = 'coinQuest.v1';
const BACKUP_KEY = 'coinQuest.v1.bak';   // rolling last-known-good copy, for recovery
const SLOTS_KEY = 'coinQuest.slots';     // memory card: [slot|null ×3], sealed with the PIN when one is set
const SCHEMA = 4;               // data schema version (bump when the save shape changes)

const CATEGORIES = {
  expense: [
    { id: 'food',     name: 'FOOD',      icon: '🍔' },
    { id: 'home',     name: 'HOME',      icon: '🏠' },
    { id: 'transit',  name: 'TRANSIT',   icon: '🚗' },
    { id: 'fun',      name: 'FUN',       icon: '🎮' },
    { id: 'shop',     name: 'SHOPPING',  icon: '🛒' },
    { id: 'health',   name: 'HEALTH',    icon: '❤️' },
    { id: 'bills',    name: 'BILLS',     icon: '⚡' },
    { id: 'other',    name: 'OTHER',     icon: '❓' },
  ],
  income: [
    { id: 'salary',   name: 'SALARY',    icon: '💼' },
    { id: 'bonus',    name: 'BONUS',     icon: '⭐' },
    { id: 'gift',     name: 'GIFT',      icon: '🎁' },
    { id: 'side',     name: 'SIDE QUEST',icon: '⚔️' },
    { id: 'invest',   name: 'INVEST',    icon: '📈' },
    { id: 'other',    name: 'OTHER',     icon: '❓' },
  ],
};

const CAT_COLORS = {
  food: '#ff6bc4', home: '#4fa9ff', transit: '#4be35a', fun: '#b06bff',
  shop: '#ffd23f', health: '#ff5d5d', bills: '#ff9f1c', other: '#9a9ad0',
};

/* ============================================================
   SMART AUTO-CATEGORIZATION — guess a category from the entry's
   description. Built-in keyword dictionary (English + Indonesian)
   plus a learned word→category memory that adapts to your habits.
============================================================ */
const CAT_KEYWORDS = {
  expense: {
    food: ['food', 'makan', 'makanan', 'lunch', 'dinner', 'breakfast', 'sarapan', 'eat', 'resto', 'restaurant', 'cafe', 'coffee', 'kopi', 'snack', 'jajan', 'grocery', 'groceries', 'supermarket', 'warung', 'gofood', 'grabfood', 'mcd', 'kfc', 'pizza', 'burger', 'nasi', 'ayam', 'bakso', 'mie', 'minum', 'starbucks', 'teh', 'dessert'],
    home: ['home', 'rumah', 'rent', 'sewa', 'kontrakan', 'kost', 'kos', 'mortgage', 'cicilan rumah', 'furniture', 'perabot', 'ikea', 'kitchen', 'dapur', 'laundry', 'deterjen', 'cleaning'],
    transit: ['transit', 'transport', 'transportasi', 'gojek', 'grab', 'gocar', 'taxi', 'taksi', 'ojek', 'ojol', 'bus', 'train', 'kereta', 'krl', 'mrt', 'fuel', 'bensin', 'pertamax', 'parking', 'parkir', 'toll', 'tol', 'flight', 'pesawat', 'tiket', 'angkot', 'commute'],
    fun: ['fun', 'game', 'gaming', 'steam', 'movie', 'bioskop', 'cinema', 'netflix', 'spotify', 'disney', 'concert', 'konser', 'hobby', 'hobi', 'vacation', 'liburan', 'travel', 'holiday', 'hiburan', 'club', 'karaoke', 'nonton'],
    shop: ['shop', 'shopping', 'belanja', 'beli', 'tokopedia', 'shopee', 'lazada', 'amazon', 'clothes', 'baju', 'pakaian', 'sepatu', 'shoes', 'fashion', 'gadget', 'electronics', 'elektronik', 'mall', 'toko', 'tas'],
    health: ['health', 'kesehatan', 'doctor', 'dokter', 'hospital', 'rumah sakit', 'clinic', 'klinik', 'medicine', 'obat', 'pharmacy', 'apotek', 'apotik', 'gym', 'fitness', 'dental', 'gigi', 'vitamin', 'bpjs'],
    bills: ['bill', 'bills', 'tagihan', 'electric', 'listrik', 'pln', 'water', 'pdam', 'internet', 'wifi', 'indihome', 'phone', 'pulsa', 'telkom', 'subscription', 'langganan', 'tax', 'pajak', 'token', 'premi'],
  },
  income: {
    salary: ['salary', 'gaji', 'payroll', 'wage', 'upah', 'payday'],
    bonus: ['bonus', 'thr', 'incentive', 'insentif', 'commission', 'komisi', 'reward'],
    gift: ['gift', 'hadiah', 'present', 'angpao', 'angpau', 'kado'],
    side: ['side', 'freelance', 'project', 'proyek', 'sampingan', 'jualan', 'jual', 'sell', 'honor', 'fee', 'side quest'],
    invest: ['invest', 'investment', 'investasi', 'dividend', 'dividen', 'interest', 'bunga', 'profit', 'saham', 'crypto', 'stock', 'reksadana', 'return', 'deposito'],
  },
};
// guess a category id from a free-text description (null when nothing matches)
function guessCategory(desc, type) {
  const raw = (desc || '').toLowerCase().trim();
  if (!raw) return null;
  const text = ' ' + raw + ' ';
  const tokens = raw.split(/[^a-z0-9]+/i).filter(Boolean);
  // 1) learned corrections win — a distinctive word you've categorised before
  const mem = (state.catMemory && state.catMemory[type]) || {};
  for (const w of tokens) { if (w.length >= 3 && mem[w]) return mem[w]; }
  // 2) built-in dictionary, scored (longer/more specific keywords weigh more)
  const dict = CAT_KEYWORDS[type] || {};
  let best = null, bestScore = 0;
  for (const cat in dict) {
    let score = 0;
    for (const kw of dict[cat]) {
      if (kw.indexOf(' ') >= 0) { if (text.indexOf(' ' + kw + ' ') >= 0 || raw.indexOf(kw) >= 0) score += kw.length; }
      else if (tokens.some((t) => t === kw || (kw.length >= 4 && t.startsWith(kw)))) score += kw.length;
    }
    if (score > bestScore) { bestScore = score; best = cat; }
  }
  return best;
}
// generic words that make poor memory keys (they don't identify a category)
const CAT_STOPWORDS = new Set([
  'bayar', 'beli', 'untuk', 'dari', 'bulan', 'bulanan', 'harian', 'mingguan', 'tahunan',
  'online', 'delivery', 'langganan', 'lagi', 'malam', 'pagi', 'siang', 'sore', 'hari',
  'biaya', 'uang', 'total', 'order', 'pesan', 'kirim', 'cicilan', 'angsuran',
  'payment', 'monthly', 'weekly', 'daily', 'yearly', 'subscription', 'this', 'that', 'with', 'from',
]);
// remember the user's choice so future similar entries auto-fill correctly
function learnCategory(desc, type, cat) {
  if (!cat || cat === 'other') return;
  const tokens = (desc || '').toLowerCase().split(/[^a-z0-9]+/i)
    .filter((w) => w.length >= 4 && !CAT_STOPWORDS.has(w));
  if (!tokens.length) return;
  const key = tokens.sort((a, b) => b.length - a.length)[0];   // most distinctive word
  if (!state.catMemory) state.catMemory = { expense: {}, income: {} };
  if (!state.catMemory[type]) state.catMemory[type] = {};
  state.catMemory[type][key] = cat;
}

/* ============================================================
   AMOUNT PARSING — turn human money strings into numbers.
   Handles k/rb/ribu (×1e3), jt/juta/m (×1e6), thousand
   separators (. or ,) and a decimal part. Bilingual EN/ID.
============================================================ */
function parseMoney(raw) {
  if (raw == null) return NaN;
  let s = String(raw).toLowerCase().replace(/\s/g, '').replace(/rp|idr|usd|\$|€|£/g, '');
  if (!s) return NaN;
  let mult = 1, mm;
  if ((mm = s.match(/(juta|jt|m)$/))) { mult = 1e6; s = s.slice(0, -mm[1].length); }
  else if ((mm = s.match(/(ribu|rb|k)$/))) { mult = 1e3; s = s.slice(0, -mm[1].length); }
  if (!/\d/.test(s)) return NaN;
  if (mult !== 1) {
    // small decimal like 1,5 / 1.5 / 8 — comma or dot is the decimal point
    s = s.replace(',', '.');
    const parts = s.split('.');
    if (parts.length > 2) s = parts.slice(0, -1).join('') + '.' + parts[parts.length - 1];
    const n = parseFloat(s);
    return isFinite(n) ? n * mult : NaN;
  }
  // no multiplier: decide whether the last separator is a decimal point or a grouping mark
  const lastSep = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  if (lastSep >= 0) {
    const sepChar = s[lastSep];
    const decimals = s.length - lastSep - 1;
    const occ = s.split(sepChar).length - 1;
    if (decimals >= 1 && decimals <= 2 && occ === 1) {
      const n = parseFloat(s.slice(0, lastSep).replace(/[.,]/g, '') + '.' + s.slice(lastSep + 1));
      return isFinite(n) ? n : NaN;
    }
  }
  const n = parseFloat(s.replace(/[.,]/g, ''));
  return isFinite(n) ? n : NaN;
}

// build a transaction object
function makeTx(o) {
  return {
    id: newId(), date: o.date || Date.now(), type: o.type,
    desc: (o.desc || '').replace(/\s+/g, ' ').trim().slice(0, 28), amount: o.amount,
    category: o.category || 'other', owner: o.owner || activePlayer(),
    ...(manyWallets() ? { wallet: walletOf(o) } : {}),
  };
}

/* lightweight date parser for imports/receipts. Accepts YYYY-MM-DD, DD/MM/YYYY,
   DD-MM-YYYY, D.M.YY, etc. Indonesian day-first when ambiguous. → ms ts (local
   noon) or NaN. */
function parseDateLoose(str) {
  if (!str) return NaN;
  const s = String(str).trim();
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) {
    return new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
  }
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    let a = +m[1], b = +m[2], y = +m[3];
    if (y < 100) y += 2000;
    // day-first unless the first field can't be a day but the second can
    let day = a, mon = b;
    if (a > 12 && b <= 12) { day = a; mon = b; }
    else if (b > 12 && a <= 12) { day = b; mon = a; }
    return new Date(y, mon - 1, day, 12).getTime();
  }
  const t = Date.parse(s);
  return isNaN(t) ? NaN : t;
}

/* ---------------- state ---------------- */
let state = {
  transactions: [],
  openingBalance: 0,    // money in the first wallet before any logged entries
  wallets: [],          // empty = one pot. Else [{ id:'main', name }, { id, name, opening }]; entries carry `wallet`
  lastWallet: '',       // the wallet a new entry starts on
  soundOn: true,
  musicOn: false,
  musicTrack: 0,
  sfxVol: 7,            // 1–10; 7 is the level everything was mixed at
  musicVol: 7,
  budget: 0,            // monthly spending limit (0 = none)
  goal: null,           // { name, target }
  budgetBreached: false,// fired the "over budget" warning already?
  goalCelebrated: false,// fired the "quest complete" jingle already?
  catBudgets: {},       // { categoryId: monthlyLimit } — mini-bosses
  catMemory: { expense: {}, income: {} }, // learned word→category map for smart auto-categorization
  questsDone: [],       // ids of completed side quests
  theme: 'default',     // unlockable skin
  themesSeen: [],       // skins already announced as unlocked
  lastChest: null,      // YYYY-MM-DD of last daily-chest open
  chestStreak: 0,       // consecutive days opening the chest
  bonusXp: 0,           // XP earned by habits: logging, chests, quests, months under budget
  budgetXp: 0,          // last month (year * 12 + month) rewarded for staying under budget
  rainbow: false,       // cheat-code rainbow mode
  bounties: null,       // { week:'YYYY-MM-DD'(Monday), done:[ids] } — weekly bounty progress
  bountyStreak: 0,      // weeks where all bounties were cleared
  bountyClaimed: '',    // week key already celebrated as complete
  pinHash: null,        // hash of the app-lock PIN (null = no lock)
  pinLen: 0,            // digits in that PIN (0 = an older 4-digit one)
  schema: SCHEMA,       // data schema version (for backups / migrations)
  currency: 'IDR',      // active currency code (see CURRENCIES)
  recurring: [],        // auto-pilot templates: { id, type, desc, amount, category, freq, nextDue, lastRun }
  lastBackup: 0,        // ts of the last exported backup (0 = never)
  onboarded: false,     // has the first-run tour been seen/dismissed?
  effects: 'auto',      // ambient animation: 'auto' (follow system) | 'on' | 'off'
  // THE GUILD — local 2-player household co-op (one install, no backend).
  // off by default so solo players are untouched; entries carry an `owner`.
  guild: { on: false, active: 'p1', names: { p1: 'PLAYER 1', p2: 'PLAYER 2' } },
  // BOT LAB — last paper-trading config (real market data, no real orders)
  bots: { market: 'gold', coin: 'GC=F', strat: 'sma', range: 365 },
  // INVESTMENT FLOOR — manual portfolio (farm): { id, name, kind, invested, value }
  invest: [],
  // DEBT DUNGEON — debts as monsters: { id, name, kind, total, paid, apr, min }
  debts: [],
  debtBudget: 0,          // monthly amount earmarked for debt payoff (Battle Plan)
  jars: [],               // SAVINGS JARS — envelopes: { id, name, target, saved }
  nwHistory: [],          // NET WORTH snapshots over time: { d:'YYYY-MM-DD', v, t }
  deepFloor: 'trading',   // last-opened floor in The Deep
};
let levelsChanged = false;       // an older save just moved to habit levels: say so once
const BLANK_SAVE = JSON.stringify(state);   // what a brand-new game looks like (see resetAll)
let appReady = false;   // true after init, so quests don't celebrate on load
let currentType = 'expense';
let currentFilter = 'all';      // type filter: all / income / expense
let catFilterVal = 'all';       // quest-log category filter
let logQuery = '';              // quest-log name search, lower case
let monthFilterVal = 'all';     // quest-log month filter (y*12+m, or 'all')
let playerFilterVal = 'all';    // quest-log player filter (all / p1 / p2) — Guild mode
let editingId = null; // id of the transaction being edited (null = adding new)
let catTouched = false; // did the user manually pick a category? (stops auto-categorization fighting them)

/* ---------------- elements ---------------- */
const $ = (id) => document.getElementById(id);
const els = {
  balance: $('balanceValue'), income: $('incomeValue'), expense: $('expenseValue'),
  balanceCard: document.querySelector('.balance'),
  streak: $('streakDisplay'),
  form: $('txForm'), desc: $('descInput'), amount: $('amountInput'), category: $('categoryInput'),
  catAutoHint: $('catAutoHint'),
  dateField: $('dateField'), dateLabel: $('dateLabel'),
  calOverlay: $('calOverlay'), calPrev: $('calPrev'), calNext: $('calNext'), calTitle: $('calTitle'), calGrid: $('calGrid'), calToday: $('calToday'),
  btnExpense: $('btnExpense'), btnIncome: $('btnIncome'), submit: $('submitBtn'),
  list: $('txList'), emptyState: $('emptyState'), logMore: $('logMore'),
  recent: $('recentList'), recentEmpty: $('recentEmpty'), seeAll: $('seeAll'),
  catPick: $('catPick'), amountRead: $('amountRead'), againBox: $('againBox'), againList: $('againList'),
  undoBar: $('undoBar'), undoText: $('undoText'), undoBtn: $('undoBtn'),
  sheet: $('entrySheet'), sheetCard: $('entryCard'), sheetTitle: $('entryTitle'),
  entryMore: $('entryMore'), entryWhen: $('entryWhen'), repeatField: $('repeatField'), entryDelete: $('entryDelete'),
  budgetLeft: $('budgetLeft'), backupLine: $('backupLine'), logQuery: $('logQuery'),
  catFilter: $('catFilter'), monthFilter: $('monthFilter'), logSummary: $('logSummary'),
  catBars: $('catBars'), catEmpty: $('catEmpty'),
  filters: $('logFilters'), mute: $('muteBtn'), music: $('musicBtn'),
  editStartBtn: $('editStartBtn'), walletLine: $('walletLine'),
  sfxVol: $('sfxVol'), musicVol: $('musicVol'),
  reset: $('resetBtn'), toast: $('toast'),
  exportBtn: $('exportBtn'), printReport: $('printReport'),
  updateBar: $('updateBar'), updateBtn: $('updateBtn'),
  installBar: $('installBar'), installBarBtn: $('installBarBtn'), installBarX: $('installBarX'),
  backupBtn: $('backupBtn'), restoreBtn: $('restoreBtn'), restoreInput: $('restoreInput'),
  // boss / budget
  bossPanel: $('bossPanel'), bossTitle: $('bossTitle'), bossSprite: $('bossSprite'),
  bossName: $('bossName'), hpFill: $('hpFill'), hpText: $('hpText'),
  editBudgetBtn: $('editBudgetBtn'), budgetEditor: $('budgetEditor'),
  budgetInput: $('budgetInput'), saveBudgetBtn: $('saveBudgetBtn'), clearBudgetBtn: $('clearBudgetBtn'),
  // savings goal
  goalPanel: $('goalPanel'), goalChest: $('goalChest'), goalName: $('goalName'),
  goalFill: $('goalFill'), goalText: $('goalText'),
  editGoalBtn: $('editGoalBtn'), goalEditor: $('goalEditor'),
  goalNameInput: $('goalNameInput'), goalTargetInput: $('goalTargetInput'),
  saveGoalBtn: $('saveGoalBtn'), clearGoalBtn: $('clearGoalBtn'),
  // category mini-bosses
  mbossList: $('mbossList'), mbossEmpty: $('mbossEmpty'),
  mbossToggle: $('mbossToggle'), mbossBody: $('mbossBody'), mbossSub: $('mbossSub'),
  catBudgetSelect: $('catBudgetSelect'), catBudgetInput: $('catBudgetInput'), catBudgetSave: $('catBudgetSave'),
  // world map chart + streak
  chart: $('chart'), monthStreak: $('monthStreak'),
  // xp
  xpFill: $('xpFill'), xpNext: $('xpNext'),
  // oracle
  oracleText: $('oracleText'), oracleStage: $('oracleStage'), oracleMore: $('oracleMore'),
  // side quests
  questList: $('questList'),
  questToggle: $('questToggle'), questScroll: $('questScroll'), questProgress: $('questProgress'),
  deedsToggle: $('deedsToggle'), deedsCount: $('deedsCount'),
  // chest + themes
  chestBtn: $('chestBtn'), chestStreak: $('chestStreak'), chestSay: $('chestSay'),
  themeGrid: $('themeGrid'),
  vaultToggle: $('vaultToggle'), vaultScroll: $('vaultScroll'), vaultDial: $('vaultDial'),
  optToggle: $('optToggle'), optScroll: $('optScroll'),
  // monthly recap
  recapBtn: $('recapBtn'), recapOverlay: $('recapOverlay'), recapClose: $('recapClose'),
  recapMonth: $('recapMonth'), recapGrade: $('recapGrade'), recapRows: $('recapRows'),
  // weekly bounties
  bountyList: $('bountyList'), bountyReset: $('bountyReset'), bountyReward: $('bountyReward'),
  // PIN lock
  lockOverlay: $('lockOverlay'), lockSub: $('lockSub'), lockDots: $('lockDots'), lockPad: $('lockPad'),
  lockForgot: $('lockForgot'), lockCancel: $('lockCancel'),
  pinSetBtn: $('pinSetBtn'), pinOffBtn: $('pinOffBtn'),
  // currency + effects
  currencySelect: $('currencySelect'), fxBtn: $('fxBtn'),
  // recurring (auto-pilot)
  repeatInput: $('repeatInput'),
  recurInline: $('recurInline'), recurList: $('recurList'), recurSub: $('recurSub'),
  recurHead: $('recurHead'),
  // onboarding tour
  onboardOverlay: $('onboardOverlay'), obArt: $('obArt'), obTitle: $('obTitle'), obBody: $('obBody'),
  obDots: $('obDots'), obNext: $('obNext'), obBack: $('obBack'), obSkip: $('obSkip'), obSample: $('obSample'),
  // PWA install
  installBtn: $('installBtn'), installDone: $('installDone'),
  // THE GUILD (2-player co-op)
  playerTag: $('playerTag'),
  guildToggle: $('guildToggle'), guildScroll: $('guildScroll'),
  guildDial: $('guildDial'), guildSub: $('guildSub'), guildArrow: $('guildArrow'),
  guildDash: $('guildDash'), guildCards: $('guildCards'), guildTeam: $('guildTeam'),
  guildFilters: $('guildFilters'), goalCoop: $('goalCoop'),
  guildBtn: $('guildBtn'), guildSetup: $('guildSetup'),
  guildP1: $('guildP1'), guildP2: $('guildP2'), guildSave: $('guildSave'),
};

/* ============================================================
   SOUND — tiny Web Audio chiptune blips, no assets needed
============================================================ */
let audioCtx, sfxOut, musicOut;   // effects and music each have their own volume
function getAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    sfxOut = audioCtx.createGain(); sfxOut.connect(audioCtx.destination);
    musicOut = audioCtx.createGain(); musicOut.connect(audioCtx.destination);
    setVolumes();
  }
  if (audioCtx.state !== 'running') audioCtx.resume();
  return audioCtx;
}
const cleanVol = (v) => clamp(Math.round(Number(v)) || 7, 1, 10);
const volGain = (v) => Math.pow(cleanVol(v) / 7, 2);
function setVolumes() {
  if (!audioCtx) return;
  sfxOut.gain.value = 1.5 * volGain(state.sfxVol);
  musicOut.gain.value = volGain(state.musicVol);
}
function showAudio() {
  els.mute.textContent = '♪ SOUND: ' + (state.soundOn ? 'ON' : 'OFF');
  els.sfxVol.value = cleanVol(state.sfxVol);
  els.musicVol.value = cleanVol(state.musicVol);
}
function beep(freqs, dur = 0.09, type = 'square', gain = 0.05) {
  if (!state.soundOn) return;
  // before the first tap the browser holds sounds back, then plays them all at once
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try {
    getAudio();
    let t = audioCtx.currentTime;
    freqs.forEach((f) => {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type; osc.frequency.value = f;
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(sfxOut);
      osc.start(t); osc.stop(t + dur);
      t += dur;
    });
  } catch (e) { /* audio not available */ }
}
// haptic buzz on supporting devices (Android); a no-op on iOS/desktop
const vibe = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* unsupported */ } };
const sfx = {
  coin:    () => { beep([1568, 1175, 1760], 0.05, 'square', 0.055); vibe(15); },  // earn — a coin bouncing once
  spend:   () => { beep([330, 247], 0.1, 'triangle', 0.06); vibe(12); },       // spend
  click:   () => beep([660], 0.04, 'square', 0.03),                            // (no haptic — too frequent)
  delete:  () => { beep([200, 140], 0.08, 'sawtooth', 0.05); vibe(10); },
  levelup: () => { beep([523, 659, 784, 1047], 0.1, 'square', 0.06); vibe([15, 40, 15, 40, 30]); },
  error:   () => { beep([160, 120], 0.12, 'sawtooth', 0.06); vibe([20, 40, 20]); },
  roar:    () => { beep([180, 130, 90], 0.14, 'sawtooth', 0.07); vibe([40, 30, 50]); },       // boss enraged
  victory: () => { beep([698, 880, 1047, 880, 1175, 1397], 0.11, 'square', 0.06); vibe([15, 40, 15, 40, 30]); }, // milestone
};

/* ============================================================
   PERSISTENCE
============================================================ */
// when a PIN is set we encrypt the whole save at rest with AES-GCM, keyed by a
// PBKDF2 hash of the PIN. WebCrypto is async, so save() chains writes; load()
// stashes the encrypted blob until the PIN unlocks it (see attemptUnlock).
const CRYPTO_OK = !!(window.crypto && window.crypto.subtle);
let cryptoKey = null;          // derived AES-GCM key (set once a PIN is active)
let cryptoSalt = null;         // Uint8Array salt paired with the key
let encryptedWrapper = null;   // parsed { enc } blob from disk, awaiting the PIN
let saveChain = Promise.resolve();
// chunked: spreading a whole save into one call overflows the stack on big ledgers
const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return btoa(s);
};
const unb64 = (str) => Uint8Array.from(atob(str), (ch) => ch.charCodeAt(0));

const KDF_ROUNDS = 600000;     // new PINs; saves without an `it` field used 150000
let cryptoRounds = KDF_ROUNDS; // what the active key was made with
async function deriveKey(pin, saltBytes, rounds = KDF_ROUNDS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('octrovebox:' + pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: rounds, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}
async function seal(plaintext, key, salt) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ctBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { v: 1, enc: 'aesgcm', salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ctBuf)) };
}
async function unseal(wrapper, key) {
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(wrapper.iv) }, key, unb64(wrapper.ct));
  return new TextDecoder().decode(buf);
}
async function encryptAndStore(plaintext) {
  const box = await seal(plaintext, cryptoKey, cryptoSalt);
  writeStore(JSON.stringify({ ...box, it: cryptoRounds, len: pinLen() }));
}

// Durable write: keep the previous good copy as a rollback point, and surface
// (never swallow) a full-storage failure so the user can export before losing
// anything. Purely local — no network, no effect on offline behaviour.
let saveWarned = false;
function writeStore(value) {
  let prev = null;
  try { prev = localStorage.getItem(STORE_KEY); } catch (e) {}
  try {
    localStorage.setItem(STORE_KEY, value);
  } catch (e) {
    // setItem is atomic — on quota failure the primary keeps its last good
    // value, so nothing is corrupted. Warn once so the user can free space.
    if (!saveWarned) {
      saveWarned = true;
      setTimeout(() => { try { showToast('⚠ STORAGE FULL — EXPORT A BACKUP NOW'); } catch (e2) {} }, 0);
    }
    return false;
  }
  // stash the PREVIOUS good copy for recovery (best-effort; never block the save)
  if (prev != null && prev !== value) { try { localStorage.setItem(BACKUP_KEY, prev); } catch (e) {} }
  return true;
}
// Read + parse a save slot; null if it's empty or unparseable.
function readSave(key) {
  let raw = null;
  try { raw = localStorage.getItem(key); } catch (e) { return null; }
  if (!raw) return null;
  try { return { raw, parsed: JSON.parse(raw) }; } catch (e) { return null; }
}
function applyLoaded(parsed) {
  if (parsed && parsed.enc === 'aesgcm') { encryptedWrapper = parsed; return; } // need the PIN first
  state = { ...state, schema: 1, ...parsed };
}
function load() {
  const primary = readSave(STORE_KEY);
  if (primary) { applyLoaded(primary.parsed); return; }
  // primary missing or corrupt — recover from the rolling backup instead of
  // silently booting empty (which would wipe the ledger)
  const backup = readSave(BACKUP_KEY);
  if (!backup) return;                                        // fresh install → normal empty start
  applyLoaded(backup.parsed);
  try { localStorage.setItem(STORE_KEY, backup.raw); } catch (e) {}   // heal the primary slot
  setTimeout(() => { try { showToast('✓ RECOVERED YOUR LAST SAVE'); } catch (e2) {} }, 1200);
}
function save() {
  if (!cryptoKey) { writeStore(JSON.stringify(state)); return; }
  // snapshot now (state may mutate before the async write lands) and chain the
  // writes so concurrent saves can't race — last write wins
  const snapshot = JSON.stringify(state);
  saveChain = saveChain.then(() => encryptAndStore(snapshot)).catch(() => {});
}

/* ---------------- memory card (save slots) ----------------
   A slot is { meta, data }, or that same object sealed with the PIN key. The
   whole card is one localStorage value, so re-sealing it is all-or-nothing. */
const SLOT_COUNT = 3;
function readSlots() {
  let list = null;
  try { list = JSON.parse(localStorage.getItem(SLOTS_KEY)); } catch (e) {}
  return Array.from({ length: SLOT_COUNT }, (_, i) => (Array.isArray(list) && list[i]) || null);
}
// Slots must never crowd out the live save, so a write only stands if there is
// still room for the save to grow; otherwise the old card is put back.
function writeSlots(list) {
  if (!list.some(Boolean)) { localStorage.removeItem(SLOTS_KEY); return true; }
  const prev = localStorage.getItem(SLOTS_KEY), probe = SLOTS_KEY + '.room';
  try {
    localStorage.setItem(SLOTS_KEY, JSON.stringify(list));
    localStorage.setItem(probe, 'x'.repeat((localStorage.getItem(STORE_KEY) || '').length + 100000));
    localStorage.removeItem(probe);
    return true;
  } catch (e) {
    localStorage.removeItem(probe);
    localStorage.removeItem(SLOTS_KEY);
    if (prev != null) localStorage.setItem(SLOTS_KEY, prev);
    return false;
  }
}
// → null (empty) · { meta, data } · { locked: true } when it can't be read
async function openSlot(slot, key) {
  if (!slot) return null;
  try {
    const o = slot.enc ? JSON.parse(await unseal(slot, key)) : slot;
    return o && o.data && Array.isArray(o.data.transactions) ? o : { locked: true };
  } catch (e) { return { locked: true }; }
}
// Move every slot to a new PIN key (or to plain text when key is null). Returns
// false, with nothing changed, if there isn't room.
async function resealSlots(key, salt) {
  const list = readSlots();
  if (!list.some(Boolean)) return true;
  const out = [];
  for (const slot of list) {
    const o = await openSlot(slot, cryptoKey);
    out.push(!o || o.locked ? slot : key ? await seal(JSON.stringify(o), key, salt) : o);
  }
  return writeSlots(out);
}
// what goes into a slot or a backup file: everything except the PIN's own hash
function saveData() {
  const data = { ...state, schema: SCHEMA };
  delete data.pinHash;
  delete data.pinLen;
  return data;
}

/* ============================================================
   HELPERS
============================================================ */
// supported currencies — symbol drives the prefix, locale drives digit grouping,
// frac = how many decimal places to show (0 for zero-decimal currencies)
const CURRENCIES = {
  IDR: { symbol: 'Rp',  locale: 'id-ID', frac: 0, name: 'INDONESIAN RUPIAH' },
  USD: { symbol: '$',   locale: 'en-US', frac: 2, name: 'US DOLLAR' },
  EUR: { symbol: '€',   locale: 'de-DE', frac: 2, name: 'EURO' },
  GBP: { symbol: '£',   locale: 'en-GB', frac: 2, name: 'BRITISH POUND' },
  JPY: { symbol: '¥',   locale: 'ja-JP', frac: 0, name: 'JAPANESE YEN' },
  INR: { symbol: '₹',   locale: 'en-IN', frac: 0, name: 'INDIAN RUPEE' },
  CNY: { symbol: '¥',   locale: 'zh-CN', frac: 2, name: 'CHINESE YUAN' },
  KRW: { symbol: '₩',   locale: 'ko-KR', frac: 0, name: 'KOREAN WON' },
  SGD: { symbol: 'S$',  locale: 'en-SG', frac: 2, name: 'SINGAPORE DOLLAR' },
  MYR: { symbol: 'RM',  locale: 'ms-MY', frac: 2, name: 'MALAYSIAN RINGGIT' },
  PHP: { symbol: '₱',   locale: 'en-PH', frac: 2, name: 'PHILIPPINE PESO' },
  THB: { symbol: '฿',   locale: 'th-TH', frac: 2, name: 'THAI BAHT' },
  VND: { symbol: '₫',   locale: 'vi-VN', frac: 0, name: 'VIETNAMESE DONG' },
  AUD: { symbol: 'A$',  locale: 'en-AU', frac: 2, name: 'AUSTRALIAN DOLLAR' },
  CAD: { symbol: 'C$',  locale: 'en-CA', frac: 2, name: 'CANADIAN DOLLAR' },
  BRL: { symbol: 'R$',  locale: 'pt-BR', frac: 2, name: 'BRAZILIAN REAL' },
  ZAR: { symbol: 'R',   locale: 'en-ZA', frac: 2, name: 'SOUTH AFRICAN RAND' },
  NGN: { symbol: '₦',   locale: 'en-NG', frac: 0, name: 'NIGERIAN NAIRA' },
};
const cur = () => CURRENCIES[state.currency] || CURRENCIES.IDR;
// Roughly what Rp1 million buys, as a tidy number in each currency (never above the
// Dec 2026 rate, so converting from rupiah doesn't lock a skin again). Skins, deeds
// and the BIG MOVE bounty are all set in multiples of this.
const MILESTONE = {
  IDR: 1000000, USD: 50, EUR: 50, GBP: 40, JPY: 8000, INR: 5000, CNY: 360, KRW: 72000, SGD: 70,
  MYR: 200, PHP: 3200, THB: 1800, VND: 1400000, AUD: 80, CAD: 72, BRL: 300, ZAR: 960, NGN: 72000,
};
const goalAmt = (x) => x * (MILESTONE[state.currency] || MILESTONE.IDR);
// short label for it: Rp50jt, $2.5K, ₩3.6M
function goalLabel(x) {
  const c = cur(), n = goalAmt(x), idr = c === CURRENCIES.IDR;
  const [div, unit] = n >= 1e6 ? [1e6, idr ? 'jt' : 'M'] : n >= 1000 ? [1000, 'K'] : [1, ''];
  return c.symbol + (n / div).toLocaleString(c.locale, { maximumFractionDigits: 2 }) + unit;
}
const fmt = (n) => fmtIn(n, cur());
const numFmt = new Map();          // one formatter per currency: making them is the slow part
const fmtIn = (n, c) => {
  const neg = n < 0;
  let f = numFmt.get(c);
  if (!f) numFmt.set(c, f = new Intl.NumberFormat(c.locale, { minimumFractionDigits: 0, maximumFractionDigits: c.frac }));
  const v = f.format(Math.abs(n));
  return (neg ? '-' + c.symbol : c.symbol) + v;
};
// monotonic unique id — never collides even when several entries are created in the
// same millisecond (e.g. recurring catch-up)
let lastId = 0;
function newId() { let id = Date.now(); if (id <= lastId) id = lastId + 1; lastId = id; return id; }
function catInfo(type, id) {
  // Known categories are trusted (hard-coded). The fallback name is an unknown
  // id that could arrive from an imported CSV or a tampered backup, so strip
  // HTML metacharacters here — this name flows into many innerHTML sinks
  // (quest log, spending map, PDF, tips) and is the one untrusted path.
  return (CATEGORIES[type] || []).find((c) => c.id === id)
    || { name: String(id == null ? '?' : id).replace(/[<>&"']/g, '').slice(0, 40), icon: '❓' };
}
const LOG_XP = 10, BUDGET_XP = 200;      // for logging an entry; for a month under budget
// Level n takes 100 × n XP to finish: quick at first, slower later
const xpToReach = (level) => 50 * level * (level - 1);
function levelFor(xp) {
  return Math.floor((1 + Math.sqrt(1 + 0.08 * Math.max(0, xp))) / 2 + 1e-9);
}
// XP comes from habits only. Income doesn't count: it would tie levels to
// salary and currency instead of to keeping track.
function totalXp() { return Math.max(0, state.bonusXp || 0); }
// silent XP bump + floating "+N XP" — the following renderStats handles any level-up
function addXp(amount) {
  if (!(amount > 0)) return;
  state.bonusXp = (state.bonusXp || 0) + amount;
  floatXp(amount);
}
// XP bump that immediately re-checks for a level-up — use OUTSIDE the add-entry flow
// (chest, bounties, quests) where no renderAll(prevLevel) follows
function gainXp(amount) {
  if (!(amount > 0)) return;
  const prev = levelFor(totalXp());
  addXp(amount); save();
  renderStats(prev);
}
// Meters are drawn as 8px blocks with 2px gaps. Snap a fill to whole blocks so it
// never ends mid-cell; browsers without CSS round() just get the plain width.
const BLOCKS_OK = !!(window.CSS && CSS.supports && CSS.supports('width', 'round(up, 50%, 10px)'));
const barW = (pct) => (BLOCKS_OK && pct > 0 && pct < 100 ? 'round(up, ' + pct + '%, 10px)' : pct + '%');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
// effective date of an entry — uses the editable `date`, falling back to id (old entries)
const txDate = (t) => t.date || t.id;
// ms timestamp for a YYYY-MM-DD string at local noon (avoids timezone day-shift)
const ymdToTs = (s) => (s ? new Date(s + 'T12:00:00').getTime() : Date.now());
const tsToYmd = (ts) => { const d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

/* ---------------- THE GUILD (2-player co-op) ---------------- */
// each player gets a distinct colour so badges/bars read at a glance
const GUILD_COLORS = { p1: 'var(--gold)', p2: '#4fa9ff' };
const GUILD_ICONS  = { p1: '🕹️', p2: '🕹️' };
// guards — `state.guild` may be missing/partial on old saves
function guildOn() { return !!(state.guild && state.guild.on); }
function activePlayer() { return (state.guild && state.guild.active === 'p2') ? 'p2' : 'p1'; }
function playerName(k) {
  const n = state.guild && state.guild.names && state.guild.names[k];
  return (n && String(n).trim()) || (k === 'p2' ? 'PLAYER 2' : 'PLAYER 1');
}
const txOwner = (t) => (t.owner === 'p2' ? 'p2' : 'p1');
// keep state.guild well-formed and stamp legacy entries with an owner (schema<3)
const isTs = (v) => typeof v === 'number' && v !== 0 && Math.abs(v) < 8.64e15;   // something Date can show
function migrate() {
  // Normalise the ledger first: a corrupt localStorage or a hand-edited backup
  // could carry a non-array `transactions`, or rows with a non-numeric amount —
  // either would crash boot (.forEach on a non-array) or poison every total with
  // NaN. Coerce here so the rest of the app can trust the shape.
  if (!Array.isArray(state.transactions)) state.transactions = [];
  state.transactions = state.transactions
    .filter((t) => t && typeof t === 'object')
    .map((t) => {
      t.amount = Math.abs(Number(t.amount)) || 0;
      t.type = t.type === 'income' ? 'income' : 'expense';
      if (typeof t.desc !== 'string') t.desc = t.desc == null ? '' : String(t.desc);
      // very old entries kept their time in the id
      if (!isTs(t.date)) t.date = [Number(t.date), Date.parse(t.date), Number(t.id)].find((v) => isTs(v) && v > 9e11) || Date.now();
      return t;
    });
  state.recurring = (Array.isArray(state.recurring) ? state.recurring : []).filter((r) => r && typeof r === 'object' && isTs(r.nextDue));
  state.recurring.forEach((r) => {
    r.amount = Math.abs(Number(r.amount)) || 0;
    if (!r.day) r.day = Math.max(new Date(r.nextDue).getDate(), isTs(r.lastRun) ? new Date(r.lastRun).getDate() : 0);
  });
  if (!state.guild || typeof state.guild !== 'object') state.guild = {};
  if (state.guild.active !== 'p2') state.guild.active = 'p1';
  state.guild.on = !!state.guild.on;
  if (!state.guild.names || typeof state.guild.names !== 'object') state.guild.names = {};
  state.guild.names.p1 = state.guild.names.p1 || 'PLAYER 1';
  state.guild.names.p2 = state.guild.names.p2 || 'PLAYER 2';
  if (Number(state.schema) < 3) {
    state.transactions.forEach((t) => { if (t.owner !== 'p1' && t.owner !== 'p2') t.owner = 'p1'; });
    (state.recurring || []).forEach((r) => { if (r.owner !== 'p1' && r.owner !== 'p2') r.owner = 'p1'; });
  }
  // guard the Deep's new ledgers against malformed restores
  if (!Array.isArray(state.invest)) state.invest = [];
  if (!Array.isArray(state.debts)) state.debts = [];
  if (!Array.isArray(state.jars)) state.jars = [];
  if (!Array.isArray(state.nwHistory)) state.nwHistory = [];
  if (typeof state.bonusXp !== 'number' || !isFinite(state.bonusXp)) state.bonusXp = 0;
  state.wallets = cleanWallets(state.wallets);
  if (Number(state.schema) < 4) {
    // Income used to count as XP, and changing currency hid some of it in bonusXp.
    // Rebuild what the habits were worth when the stored figure can't be right.
    const earned = state.transactions.filter((t) => !t.auto).length * LOG_XP
      + (Array.isArray(state.questsDone) ? state.questsDone.length : 0) * 40
      + (Number(state.chestStreak) || 0) * 25 + (Number(state.bountyStreak) || 0) * 160;
    const kept = state.bonusXp >= 0 && state.bonusXp <= Math.max(5000, earned * 3) ? state.bonusXp : 0;
    state.bonusXp = Math.max(kept, earned);
    levelsChanged = state.transactions.length > 0;
  }
  state.schema = SCHEMA;
}
// per-player income/expense/net split
function guildSplit() {
  const out = { p1: { income: 0, expense: 0 }, p2: { income: 0, expense: 0 } };
  state.transactions.forEach((t) => {
    const o = txOwner(t);
    if (t.type === 'income') out[o].income += t.amount; else out[o].expense += t.amount;
  });
  out.p1.net = out.p1.income - out.p1.expense;
  out.p2.net = out.p2.income - out.p2.expense;
  return out;
}

const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

// income + expense totals for a given year/month (optionally a single category)
function monthTotals(y, m, category) {
  let income = 0, expense = 0;
  state.transactions.forEach((t) => {
    const d = new Date(txDate(t));
    if (d.getFullYear() !== y || d.getMonth() !== m) return;
    if (category && t.category !== category) return;
    if (t.type === 'income') income += t.amount; else expense += t.amount;
  });
  return { income, expense };
}
// total expenses logged in the current calendar month
function monthSpend() {
  const now = new Date();
  return monthTotals(now.getFullYear(), now.getMonth()).expense;
}
// expenses this month for one category (mini-boss)
function catSpend(category) {
  const now = new Date();
  return monthTotals(now.getFullYear(), now.getMonth(), category).expense;
}

/* ============================================================
   RENDER
============================================================ */
/* ---- WALLETS: optional pots (cash, bank, e-wallet). One pot until a second is added;
   the first keeps openingBalance and every entry that names no other wallet. ---- */
const MAIN = 'main', MAX_WALLETS = 5;
function cleanWallets(list) {
  const seen = new Set();
  const ok = (Array.isArray(list) ? list : []).filter((w) => w && typeof w === 'object' && /^\w{1,20}$/.test(w.id) && !seen.has(w.id) && seen.add(w.id))
    .map((w) => ({ id: w.id, name: String(w.name || 'WALLET').slice(0, 12), opening: w.id === MAIN ? 0 : Number(w.opening) || 0 }));
  return seen.has(MAIN) && ok.length > 1 ? ok.slice(0, MAX_WALLETS) : [];
}
const manyWallets = () => state.wallets.length > 1;
const walletOf = (t) => (state.wallets.some((w) => w.id === t.wallet) ? t.wallet : MAIN);
const walletName = (id) => (state.wallets.find((w) => w.id === id) || { name: 'MY MONEY' }).name;
function openingOf(id) { return (id === MAIN ? state.openingBalance : state.wallets.find((w) => w.id === id).opening) || 0; }
function setOpening(id, v) { if (id === MAIN) state.openingBalance = v; else state.wallets.find((w) => w.id === id).opening = v; }
const openingTotal = () => state.wallets.reduce((s, w) => s + (w.id === MAIN ? 0 : w.opening), state.openingBalance || 0);
function walletBalance(id) {
  return state.transactions.reduce((s, t) => (walletOf(t) !== id ? s : s + (t.type === 'income' ? t.amount : -t.amount)), openingOf(id));
}
// money sums in whole currency units (no 0.30000000000000004)
const money = (v) => { const p = Math.pow(10, cur().frac || 0); return Math.round(v * p) / p; };

function totals() {
  let income = 0, expense = 0;
  state.transactions.forEach((t) => {
    if (t.type === 'income') income += t.amount; else expense += t.amount;
  });
  return { income, expense, balance: openingTotal() + income - expense };
}

const prevStat = { income: 0, expense: 0, balance: 0 };
// shrink the stat font as the Rupiah figure grows (lots of zeros = long string)
// Hero figures past ~Rp100M get shrunk to fit, which makes them hard to read.
// Above that threshold we abbreviate (Rp1,25B / Rp320M) so the number stays
// bold; tapping any stat toggles back to the exact figure.
let statsExpanded = false;
const ABBREV_AT = 100000000;   // 100 million
function statFmt(n) {
  const a = Math.abs(n);
  if (statsExpanded || a < ABBREV_AT) return fmt(n);
  const c = cur();
  const sign = n < 0 ? '-' : '';
  if (a >= 1e9) return sign + c.symbol + (a / 1e9).toLocaleString(c.locale, { maximumFractionDigits: 2 }) + 'B';
  return sign + c.symbol + (a / 1e6).toLocaleString(c.locale, { maximumFractionDigits: 1 }) + 'M';
}
function fitStat(el, a, b) {
  const len = Math.max(statFmt(a).length, statFmt(b).length);
  el.classList.remove('len-m', 'len-l', 'len-xl', 'len-xxl');
  if (len >= 14) el.classList.add('len-xxl');        // Rp1.000.000.000+
  else if (len >= 12) el.classList.add('len-xl');     // Rp100.000.000+
  else if (len >= 10) el.classList.add('len-l');      // Rp1.000.000+
  else if (len >= 8) el.classList.add('len-m');       // Rp10.000+
  // a pointer cue only when there's an abbreviated figure to expand
  el.classList.toggle('abbrev', !statsExpanded && Math.max(Math.abs(a), Math.abs(b)) >= ABBREV_AT);
}
function animateValue(el, from, to, dur = 650) {
  const run = el._run = {};       // a newer figure cancels this count-up
  if (from === to) { el.textContent = statFmt(to); return; }
  const start = performance.now();
  function frame(t) {
    if (el._run !== run) return;
    const k = Math.min(1, (t - start) / dur);
    const eased = 1 - Math.pow(1 - k, 3);
    el.textContent = statFmt(Math.round(from + (to - from) * eased));
    if (k < 1) requestAnimationFrame(frame); else el.textContent = statFmt(to);
  }
  requestAnimationFrame(frame);
}
/* ---- which month INCOME, SPENT and the SPENDING MAP show ---- */
let viewMonth = null;          // year * 12 + month; null = this month, so it rolls over by itself
function thisMonth() { const d = new Date(); return d.getFullYear() * 12 + d.getMonth(); }
function shownMonth() { return viewMonth === null ? thisMonth() : viewMonth; }
function monthName(k) { return MONTHS[k % 12] + ' ' + Math.floor(k / 12); }
function monthRange() {
  const now = thisMonth();
  return state.transactions.reduce((r, t) => { const k = txMonthKey(t); return [Math.min(r[0], k), Math.max(r[1], k)]; }, [now, now]);
}
// balance is all-time; income and spent belong to the month on show
function shownStats() {
  const k = shownMonth();
  const { income, expense } = monthTotals(Math.floor(k / 12), k % 12);
  return { income, expense, balance: totals().balance };
}
function renderMonthBars() {
  const [first, last] = monthRange();
  if (viewMonth !== null && (viewMonth < first || viewMonth > last)) viewMonth = null;
  const k = shownMonth(), now = thisMonth();
  document.querySelectorAll('.month-bar').forEach((bar) => {
    bar.querySelector('b').textContent = monthName(k);
    bar.querySelector('small').textContent = k === now ? 'THIS MONTH' : 'BACK TO THIS MONTH';
    bar.querySelector('.month-now').disabled = k === now;
    bar.querySelector('[data-step="-1"]').disabled = k <= first;
    bar.querySelector('[data-step="1"]').disabled = k >= last;
  });
}
// only for this month: a past month has nothing left to spend
function renderBudgetLeft() {
  const now = new Date(), left = state.budget - monthSpend();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;     // today included
  els.budgetLeft.hidden = !state.budget || viewMonth !== null;
  els.budgetLeft.classList.toggle('over', left < 0);
  els.budgetLeft.innerHTML = `<span>${left < 0 ? 'OVER BUDGET' : 'BUDGET LEFT'}</span><b>${fmt(Math.abs(left))}</b><span>${days} ${days === 1 ? 'DAY' : 'DAYS'}</span>`;
}
function stepMonth(step) {
  const next = step ? shownMonth() + step : thisMonth();
  viewMonth = next === thisMonth() ? null : next;
  renderMonthBars(); repaintStats(); renderBudgetLeft(); renderCats();
}

// repaint the three stats in place (no count-up) — used by the tap-to-expand toggle
function repaintStats() {
  const { income, expense, balance } = shownStats();
  [['income', income], ['expense', expense], ['balance', balance]].forEach(([k, v]) => {
    if (!els[k]) return;
    fitStat(els[k], v, v);
    els[k]._run = null;
    els[k].textContent = statFmt(v);
    prevStat[k] = v;
  });
}

function renderStats(prevLevel) {
  renderMonthBars(); renderBudgetLeft();
  const { income, expense, balance } = shownStats();
  fitStat(els.income, prevStat.income, income);
  fitStat(els.expense, prevStat.expense, expense);
  fitStat(els.balance, prevStat.balance, balance);
  animateValue(els.income, prevStat.income, income);  prevStat.income = income;
  animateValue(els.expense, prevStat.expense, expense); prevStat.expense = expense;
  animateValue(els.balance, prevStat.balance, balance); prevStat.balance = balance;
  els.balanceCard.classList.toggle('negative', balance < 0);


  els.walletLine.hidden = !manyWallets();
  els.walletLine.innerHTML = manyWallets() ? state.wallets.map((w) => `<span>${escapeHtml(w.name)} <b>${fmt(walletBalance(w.id))}</b></span>`).join('') : '';
  // once there is a balance, tapping it corrects it
  els.editStartBtn.hidden = !!openingTotal() || state.transactions.length >= 8;

  const level = levelFor(totalXp());
  els.streak.textContent = 'LV.' + level;

  // XP bar: progress through the current level
  const xpInto = totalXp() - xpToReach(level), xpNeed = 100 * level;
  els.xpFill.style.width = barW(xpInto / xpNeed * 100);
  els.xpNext.textContent = Math.floor(xpInto) + ' / ' + xpNeed + ' XP';

  [els.balance, els.income, els.expense].forEach((el) => {
    el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  });

  if (prevLevel !== undefined && level > prevLevel) {
    sfx.levelup();
    showToast('🍄 LEVEL UP! LV.' + level, true);
    levelUpPop();
  }
}

function txMonthKey(t) { const d = new Date(txDate(t)); return d.getFullYear() * 12 + d.getMonth(); }
function matchesFilters(t) {
  if (logQuery && !String(t.desc).toLowerCase().includes(logQuery)) return false;
  if (currentFilter !== 'all' && t.type !== currentFilter) return false;
  if (catFilterVal !== 'all' && t.category !== catFilterVal) return false;
  if (monthFilterVal !== 'all' && txMonthKey(t) !== Number(monthFilterVal)) return false;
  if (guildOn() && playerFilterVal !== 'all' && txOwner(t) !== playerFilterVal) return false;
  return true;
}

function clearSearch() { logQuery = els.logQuery.value = ''; }

const byNewest = (a, b) => txDate(b) - txDate(a) || b.id - a.id;   // newest date first (handles backdated entries)
const LATEST = 5, LOG_STEP = 50;
let logRows = LOG_STEP;        // rows drawn on the QUEST LOG page; SHOW MORE adds another step

function renderLatest() {
  const items = state.transactions.slice().sort(byNewest).slice(0, LATEST);
  els.recent.replaceChildren(...items.map(txRow));
  els.recentEmpty.hidden = items.length > 0;
  els.seeAll.hidden = !items.length;
}

function renderList() {
  renderLatest();
  whenOn('log', renderLog);
}
function renderLog() {
  fillMonthFilter();
  const items = state.transactions.filter(matchesFilters).sort(byNewest);

  els.emptyState.style.display = items.length ? 'none' : 'block';

  // filtered summary: count + net (income − expense of shown)
  let inc = 0, exp = 0;
  items.forEach((t) => { if (t.type === 'income') inc += t.amount; else exp += t.amount; });
  const net = inc - exp;
  const anyFilter = logQuery || currentFilter !== 'all' || catFilterVal !== 'all' || monthFilterVal !== 'all';
  els.logSummary.innerHTML = state.transactions.length
    ? `${items.length} ${anyFilter ? 'MATCH' : 'ENTR' + (items.length === 1 ? 'Y' : 'IES')} · <span class="sum-net ${net >= 0 ? 'pos' : 'neg'}">${net >= 0 ? '+' : ''}${fmt(net)}</span>`
    : '';

  // under one heading per day, with what that day added up to
  const days = {};
  items.forEach((t) => { const d = days[tsToYmd(txDate(t))] ||= { n: 0, net: 0 }; d.n += 1; d.net += t.type === 'income' ? t.amount : -t.amount; });
  let day = '';
  els.list.replaceChildren(...items.slice(0, logRows).flatMap((t) => {
    const d = tsToYmd(txDate(t));
    if (d === day) return [txRow(t, true)];
    day = d;
    return [dayHead(t, days[d]), txRow(t, true)];
  }));
  els.logMore.hidden = items.length <= logRows;
  els.logMore.textContent = 'SHOW MORE (' + (items.length - logRows) + ')';
}

function dayName(ts) {
  const d = tsToYmd(ts), y = new Date(); y.setDate(y.getDate() - 1);
  return d === todayStr() ? 'TODAY' : d === tsToYmd(y.getTime()) ? 'YESTERDAY' : fmtDateLabel(ts);
}
function dayHead(t, { n, net }) {
  const li = document.createElement('li');
  li.className = 'day-head';
  // a single entry already shows its own amount
  li.innerHTML = `<span>${dayName(txDate(t))}</span>` + (n > 1 ? `<span>${net > 0 ? '+' : ''}${fmt(net)}</span>` : '');
  return li;
}

// one entry, as drawn on HOME and on the QUEST LOG page (there the date is in the day heading)
function txRow(t, underDay) {
  const c = catInfo(t.type, t.category);
  const li = document.createElement('li');
  li.className = 'tx-item';
  const dObj = new Date(txDate(t));
  const sameYear = dObj.getFullYear() === new Date().getFullYear();
  const date = (sameYear ? dShort : dLong)(dObj);
  const o = txOwner(t);
  const ownerBadge = guildOn()
    ? `<span class="tx-owner" style="color:${GUILD_COLORS[o]};border-color:${GUILD_COLORS[o]}">${escapeHtml(playerName(o))}</span>`
    : '';
  // the whole row opens the entry; DELETE is in there too
  li.innerHTML = `<button type="button" class="tx-open" data-id="${t.id}">
      <span class="tx-icon" aria-hidden="true">${c.icon}</span>
      <span class="tx-desc">${escapeHtml(t.desc)}</span>
      <span class="tx-meta">${c.name}${manyWallets() ? ' · ' + escapeHtml(walletName(walletOf(t))) : ''}${underDay === true ? '' : ' · ' + date}${ownerBadge}</span>
      <span class="tx-amount ${t.type}">${t.type === 'income' ? '+' : '-'}${fmt(t.amount).replace('-','')}</span>
    </button>`;
  return li;
}

function fillCatFilter() {
  const seen = new Set();
  const opts = ['<option value="all">ALL CATEGORIES</option>'];
  [...CATEGORIES.expense, ...CATEGORIES.income].forEach((c) => {
    if (seen.has(c.id)) return; seen.add(c.id);
    opts.push(`<option value="${c.id}">${c.icon} ${c.name}</option>`);
  });
  els.catFilter.innerHTML = opts.join('');
}
function fillMonthFilter() {
  const keys = new Set();
  state.transactions.forEach((t) => keys.add(txMonthKey(t)));
  const sorted = [...keys].sort((a, b) => b - a);
  const opts = ['<option value="all">ALL MONTHS</option>'];
  sorted.forEach((k) => { opts.push(`<option value="${k}">${MONTHS[k % 12]} ${Math.floor(k / 12)}</option>`); });
  els.monthFilter.innerHTML = opts.join('');
  if (monthFilterVal !== 'all' && !keys.has(Number(monthFilterVal))) monthFilterVal = 'all';
  els.monthFilter.value = monthFilterVal;
}

function renderCats() {
  const spend = {}, month = shownMonth();
  state.transactions.forEach((t) => {
    if (t.type === 'expense' && txMonthKey(t) === month) spend[t.category] = (spend[t.category] || 0) + t.amount;
  });
  const entries = Object.entries(spend).sort((a, b) => b[1] - a[1]);
  const max = Math.max(...entries.map((e) => e[1]), 1);

  els.catBars.innerHTML = '';
  els.catEmpty.style.display = entries.length ? 'none' : 'block';
  els.catEmpty.querySelector('p').textContent = 'NO SPENDING IN ' + monthName(month);

  const total = entries.reduce((s, e) => s + e[1], 0);
  entries.forEach(([id, amt], i) => {
    const c = catInfo('expense', id);
    const pct = Math.round((amt / max) * 100);
    const share = total > 0 ? Math.round((amt / total) * 100) : 0;
    const color = CAT_COLORS[id] || '#9a9ad0';
    const row = document.createElement('div');
    row.className = 'cat-row';
    row.innerHTML = `
      <span class="cat-name"><span class="cat-slot">${c.icon}</span><span class="cat-label">${c.name}${i === 0 ? ' <span class="cat-crown">👑</span>' : ''}</span></span>
      <span class="cat-track"><span class="cat-fill" style="background-color:${color}"></span></span>
      <span class="cat-amt">${fmt(amt)}<span class="cat-share">${share}%</span></span>
    `;
    els.catBars.appendChild(row);
    requestAnimationFrame(() => { row.querySelector('.cat-fill').style.width = barW(pct); });
  });
}

/* ---------------- BUDGET BOSS ---------------- */
function renderBudget() {
  const monthLabel = MONTHS[new Date().getMonth()];
  els.bossTitle.textContent = 'BUDGET BOSS · ' + monthLabel;

  if (!state.budget) {
    els.bossPanel.classList.remove('enraged');
    els.bossSprite.textContent = '👾';
    els.bossName.textContent = 'NO BUDGET YET';
    els.hpFill.className = 'hpbar-fill';
    els.hpFill.style.width = '0%';
    els.hpText.className = 'bar-text';
    els.hpText.textContent = '';
    return;
  }

  const spent = monthSpend();
  const remaining = state.budget - spent;
  const pct = clamp((remaining / state.budget) * 100, 0, 100);

  els.hpFill.style.width = barW(remaining <= 0 ? 100 : pct);

  let cls, sprite, name, text, over = false;
  if (remaining <= 0) {
    cls = 'hp-dead'; over = true;
    sprite = '💀'; name = 'BOSS ENRAGED!';
    text = 'OVER BUDGET BY ' + fmt(Math.abs(remaining));
  } else if (pct <= 20) {
    cls = 'hp-danger'; sprite = '😡'; name = 'THE SPEND DRAGON';
    text = fmt(remaining) + ' LEFT';
  } else if (pct <= 50) {
    cls = 'hp-warn'; sprite = '😈'; name = 'THE SPEND DRAGON';
    text = fmt(remaining) + ' / ' + fmt(state.budget) + ' LEFT';
  } else {
    cls = 'hp-ok'; sprite = '🐲'; name = 'THE SPEND DRAGON';
    text = fmt(remaining) + ' / ' + fmt(state.budget) + ' LEFT';
  }

  els.hpFill.className = 'hpbar-fill ' + cls;
  els.bossSprite.textContent = sprite;
  els.bossName.textContent = name;
  els.hpText.textContent = text;
  els.hpText.className = 'bar-text' + (over ? ' over' : '');
  els.bossPanel.classList.toggle('enraged', over);

  // one-shot roar when first crossing over budget
  if (over && !state.budgetBreached) {
    state.budgetBreached = true; save();
    sfx.roar(); showToast('💀 OVER BUDGET!', true);
  } else if (!over && state.budgetBreached) {
    state.budgetBreached = false; save();
  }
}

/* ---------------- SAVINGS QUEST ---------------- */
// co-op savings: show each partner's net contribution under the quest bar
/* ---------------- the world behind each skin ----------------
   One painter per zone, drawn cell by cell on a small canvas that CSS scales
   up. Everything is placed outwards from the middle with fixed "random"
   numbers, so resizing only adds or drops the ends and nothing is reshuffled.
   A scene is painted once per change and costs nothing at rest. */
const scene = (() => {
  const rnd = (a, b, c) => {
    let n = Math.imul(a, 374761393) ^ Math.imul(b + 1, 668265263) ^ Math.imul(c + 1, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1103515245); n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + .5) / 16);
  const bay = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
  const inks = new Map();
  const ink = (c) => {                       // '#rrggbb' → the canvas's own byte order
    if (!inks.has(c)) { const n = parseInt(c.slice(1), 16); inks.set(c, (255 << 24 | (n & 255) << 16 | (n & 0xff00) | n >> 16) >>> 0); }
    return inks.get(c);
  };
  function raster(W, H) {
    const a = new Uint32Array(W * H);
    const r = {
      W, H, mid: W >> 1,
      u: clamp(H / 190, .34, 1.25),                         // size of things, so thumbnails work too
      px(x, y, c) { x = Math.floor(x); y = Math.floor(y); if (x >= 0 && y >= 0 && x < W && y < H) a[y * W + x] = ink(c); },
      dot(x, y, c, f) { if (bay(x, y) < f) r.px(x, y, c); },     // dithered: f is how much of it shows
      box(c, x, y, w, h) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) r.px(x + i, y + j, c); },
      copy(x, y, sy) { if (sy >= 0 && sy < H) a[y * W + x] = a[sy * W + x]; },
      put(cv) { cv.width = W; cv.height = H; cv.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(a.buffer), W, H), 0, 0); },
    };
    return r;
  }
  // smooth noise along x, 0–1
  const wave = (seed, x, len) => {
    const t = x / len, i = Math.floor(t), f = t - i, s = f * f * (3 - 2 * f);
    return rnd(seed, i, 7) * (1 - s) + rnd(seed, i + 1, 7) * s;
  };
  const S = (r, n) => Math.max(1, Math.round(n * r.u));

  // flat bands of colour with a dithered seam between them
  function sky(r, cols, end = 1) {
    const n = cols.length - 1;
    for (let y = 0; y < r.H; y++) {
      const t = Math.min(n - .001, y / (r.H * end) * n), i = Math.floor(t), f = clamp((t - i - .3) / .4, 0, 1);
      for (let x = 0; x < r.W; x++) r.px(x, y, bay(x, y) < f ? cols[i + 1] : cols[i]);
    }
  }
  // a rolling strip of land; returns its height at every x
  function land(r, o) {
    const top = [];
    for (let x = 0; x < r.W + 4; x++) {
      const X = x - r.mid;
      top.push(Math.round(o.base - o.amp * (wave(o.seed, X, o.len) * .75 + wave(o.seed + 1, X, o.len / 3.3) * .25)));
    }
    for (let x = 0; x < r.W; x++) for (let y = Math.max(0, top[x]); y < r.H; y++) {
      const d = y - top[x];
      let c = o.body;
      if (d < 1) c = o.rim;
      else if (o.lit && d < S(r, 26) && bay(x, y) < clamp((top[x] - top[Math.min(x + 4, r.W + 3)]) / 3 + .2 - d / S(r, 26), 0, 1)) c = o.lit;
      else if (o.deep && bay(x, y) < clamp((d - 3) / S(r, 26), 0, 1)) c = o.deep;
      r.px(x, y, c);
    }
    return top;
  }
  // a shaded ball: colours run light → dark, lit from the top left
  function ball(r, cx, cy, rad, cols, squash = 1) {
    for (let y = -Math.ceil(rad * squash); y <= rad * squash; y++) for (let x = -Math.ceil(rad); x <= rad; x++) {
      const v = y / squash;
      if (x * x + v * v > rad * rad + rad * .5) continue;
      const t = clamp((x * .62 + v * .78) / rad * .55 + .5, 0, .999);
      const X = Math.round(cx + x), Y = Math.round(cy + y);
      r.px(X, Y, cols[clamp(Math.floor(t * cols.length + (bay(X, Y) - .5) * .9), 0, cols.length - 1)]);
    }
  }
  const line = (r, x0, y0, x1, y1, c, w = 1) => {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) r.box(c, Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), w, w);
  };
  // things in a row, spreading out from the middle: fn(x, i)
  function scatter(r, seed, gap, fn) {
    const n = Math.ceil(r.mid / gap) + 1;
    for (let i = -n; i <= n; i++) fn(Math.round(r.mid + (i + (rnd(seed, i, 0) - .5) * .7) * gap), i);
  }
  // where the landmark stands: beside the panels on wide screens
  const spot = (r, side = 1) => (r.W > 290 ? r.mid + side * Math.round((r.mid + 116) / 2) : Math.round(r.W * (side > 0 ? .7 : .26)));

  /* NEON CITY: every building has a fixed plot, so saving only makes it taller and lights more windows */
  const LAYERS = [
    { id: 47, w: 9, dw: 8, gap: 1, top: .95, fill: 'far', lit: 0 },
    { id: 11, w: 7, dw: 6, gap: 2, top: .85, fill: 'back', lit: .25 },
    { id: 29, w: 6, dw: 5, gap: 4, top: .62, fill: 'front', lit: 1 },
  ];
  function towers(r, rows, p, pal, layers) {
    const ground = Math.max(2, Math.round(rows * .16)), high = rows - ground - 1, foot = r.H - ground;
    const tower = (L, i, x, w) => {
      const h = rnd(L.id, i, 1), house = 3 + Math.floor(rnd(L.id, i, 2) * 3), roof = rnd(L.id, i, 6);
      const full = Math.max(house, high * L.top * (.3 + .7 * h));
      const grow = clamp((p - rnd(L.id, i, 3) * .5) / .5, 0, 1);     // each one starts at its own moment
      const tall = Math.min(high, Math.round(house + (full - house) * grow)), y = foot - tall;
      r.box(pal[L.fill], x, y, w, tall);
      if (L.lit === 1 && pal.rim) r.box(pal.rim, x, y, 1, tall);                                // moonlit edge
      if (tall <= house + 1) r.box(pal[L.fill], x + 1, y - 1, w - 2, 1);                        // little roof
      else if (h > .7) { r.box(pal[L.fill], x + (w >> 1), y - 3, 1, 3); if (p >= 1) r.px(x + (w >> 1), y - 3, pal.beacon); }
      else if (roof > .55 && w > 6) { r.box(pal[L.fill], x + 2, y - 3, 3, 2); r.px(x + 2, y - 1, pal[L.fill]); r.px(x + 4, y - 1, pal[L.fill]); }   // water tank
      else if (roof < .25) r.box(pal[L.fill], x + 1, y - 2, w - 3, 2);                          // step
      if (!L.lit) return;
      for (let wy = tall - 2; wy >= 1; wy -= 2) for (let wx = L.lit === 1 ? 2 : 1; wx < w - 1; wx += 2) {
        const on = rnd(i * 97 + wx, wy, 5 + L.id) < (.12 + .58 * p) * L.lit;
        if (on) r.px(x + wx, y + tall - 1 - wy, L.lit === 1 && pal.neon && rnd(i, wy, 9) > .93 ? pal.neon : L.lit === 1 ? pal.lit : pal.dim);
        else if (L.lit === 1) r.px(x + wx, y + tall - 1 - wy, pal.dark);
      }
    };
    for (const L of layers) {
      for (let x = r.mid, i = 0; x < r.W; i++) { const w = L.w + Math.floor(rnd(L.id, i, 0) * L.dw); tower(L, i, x, w); x += w + Math.floor(rnd(L.id, i, 4) * L.gap); }
      for (let x = r.mid, i = -1; x > 0; i--) { const w = L.w + Math.floor(rnd(L.id, i, 0) * L.dw); x -= w + Math.floor(rnd(L.id, i, 4) * L.gap); tower(L, i, x, w); }
    }
    r.box(pal.ground, 0, foot, r.W, ground);
    return foot;
  }

  // a cut gem: a long slanted point, three flat faces and a bright edge between them
  const crystal = (r, x, base, h, w, lean, [hi, mid, lo]) => {
    const tip = Math.min(h * .55, w * 2.6);
    for (let y = 0; y < h; y++) {
      const k = Math.min(1, (y + .5) / tip), cx = x + lean * (h - y);
      const L = Math.round(cx - w * Math.min(1, k * 1.25)), R = Math.round(cx + w * k), ridge = Math.round(cx - w * .25 * k), back = Math.round(cx + w * .45);
      for (let i = L; i <= R; i++) r.px(i, base - h + y, i === ridge ? hi : i < ridge ? mid : i < back ? lo : r.u > .5 && y > tip * .8 && (y + i) % 9 === 0 ? mid : lo);
      if (y < tip) r.px(L, base - h + y, hi);
      if (y > tip && y < tip + (h - tip) * .4) r.px(L + 1, base - h + y, '#ffffff');
    }
  };
  const mountain = (r, cx, base, h, seed, c) => {
    for (let y = 0; y < h; y++) {
      const L = Math.round(y * 1.05 + wave(seed, y, 5) * 4), R = Math.round(y * 1.15 + wave(seed + 1, y, 6) * 4);
      const ridge = Math.round((wave(seed + 2, y, 7) - .5) * 7);
      const snow = h * .36;
      for (let x = -L; x <= R; x++) {
        const lit = x < ridge, cap = y < snow + (wave(seed + 4, x, 4) - .5) * h * .3;
        const edge = lit && x < -L + 2;
        r.px(cx + x, base - h + y, edge ? c.edge : cap ? (lit ? c.snow : c.snow2) : lit ? c.lit : c.dark);
      }
    }
  };
  const palm = (r, x, base, h, lean, c) => {
    let tx = x;
    for (let y = 0; y < h; y++) { tx = x + lean * (y / h) * (y / h) * h * .3; r.box(y % 3 ? c.trunk : c.trunk2, Math.round(tx), base - y, 2, 1); }
    const top = base - h, n = Math.max(3, Math.round(h * .42));
    for (const [dx, dy] of [[-1, .05], [1, .05], [-.8, -.5], [.8, -.5], [-.55, .55], [.6, .55]]) {
      for (let i = 0; i <= n; i++) r.box(i < n * .5 ? c.leaf : c.leaf2, Math.round(tx + dx * i), Math.round(top + dy * i + i * i / n * .45), 2, 1);
    }
  };

  const PAINT = {
    city(r, p) {
      sky(r, ['#0b0b1f', '#0f0f28', '#15153a', '#1d1b49', '#2a2459'], .92);
      const foot = towers(r, Math.round(r.H * .42), p,
        { far: '#19183f', back: '#141433', front: '#25254f', rim: '#35356b', ground: '#0f0f27', lit: '#b08f4c', dim: '#4d4461', dark: '#1c1c40', neon: '#b14f9c', beacon: '#ffd23f' }, LAYERS);
      // wet street: the lights above, broken up by ripples
      for (let y = foot + 1; y < r.H; y++) for (let x = 0; x < r.W; x++) {
        const d = y - foot;
        if (rnd(5, x >> 1, y) < .5 - d / (r.H - foot) * .35) r.copy(x, y, foot - Math.round(d * 1.6));
        if (rnd(6, x, y) < .42) r.px(x, y, '#0f0f27');
      }
      r.box('#1c1c40', 0, foot, r.W, 1);
    },
    // a four-shade LCD, plus one step between them for depth
    meadow(r) {
      const [a, b, c, d, e] = ['#0f2e10', '#17421a', '#265a26', '#3f7a2c', '#86a51a'];
      sky(r, [a, a, b, b, c], .95);
      const cloud = (x, y, w) => { for (const [dx, dy, l] of [[2, 0, .45], [0, 2, 1], [-2, 4, 1.15]]) r.box(dy ? b : c, Math.round(x + dx * r.u), Math.round(y + dy * r.u), S(r, w * l), S(r, 2)); r.box(c, x, Math.round(y + 2 * r.u), S(r, w * .7), 1); };
      scatter(r, 61, S(r, 74), (x, i) => cloud(x, Math.round(r.H * (.16 + .3 * rnd(61, i, 1))), 16 + 14 * rnd(61, i, 2)));
      land(r, { seed: 3, base: r.H * .76, amp: r.H * .13, len: S(r, 70), body: b, rim: c });
      const mid = land(r, { seed: 8, base: r.H * .83, amp: r.H * .1, len: S(r, 48), body: c, rim: d, deep: b });
      const mill = (x) => {
        x = clamp(x, 0, r.W - 1);
        const h = S(r, 32), y = (mid[x] || r.H * .8) + 3, w = S(r, 7);
        for (let i = 0; i < h; i++) { const half = Math.round(w * (.62 + .38 * i / h)); r.box(b, x - half, y - h + i, half * 2 + 1, 1); r.box(d, x - half, y - h + i, Math.max(1, half - 1), 1); }
        ball(r, x, y - h, w * .8, [e, d, b]);
        r.box(a, x - 1, y - S(r, 6), S(r, 3), S(r, 6));
        const n = S(r, 19);
        for (const [dx, dy] of [[.87, .5], [-.5, .87], [-.87, -.5], [.5, -.87]]) {
          line(r, x, y - h, x + dx * n, y - h + dy * n, e);
          for (let k = Math.round(n * .3); k <= n; k++) for (let j = 1; j <= S(r, 4); j++) if ((k + j) % 2) r.px(x + dx * k - dy * j, y - h + dy * k + dx * j, d);
        }
      };
      mill(spot(r, 1));
      const near = land(r, { seed: 14, base: r.H * .92, amp: r.H * .07, len: S(r, 40), body: b, rim: d, deep: a });
      const tree = (x, s) => {
        const y = near[clamp(x, 0, r.W - 1)] + 1;
        r.box(a, x - 1, y - s, S(r, 3), s);
        ball(r, x, y - s * 1.7, s, [e, d, c, b], .9); ball(r, x - s * .7, y - s * 1.1, s * .66, [d, c, b, a]); ball(r, x + s * .7, y - s * 1.05, s * .7, [d, c, b, a]);
      };
      scatter(r, 71, S(r, 42), (x, i) => { if (rnd(71, i, 3) > .25) tree(x, S(r, 7 + 5 * rnd(71, i, 1))); });
      scatter(r, 72, 5, (x, i) => { const y = near[clamp(x, 0, r.W - 1)]; r.px(x, y - 1, d); r.px(x + 1, y - 2, rnd(72, i, 1) > .7 ? e : d); r.dot(x, y + 4 + Math.floor(rnd(72, i, 2) * 14), c, .6); });
    },
    cave(r) {
      sky(r, ['#120d24', '#1a1335', '#251b4c', '#32265f'], .9);
      const rock = (seed, len, amp, body, rim) => { for (let x = 0; x < r.W; x++) {
        const X = x - r.mid, spike = Math.pow(wave(seed + 2, X, S(r, 7)), 3);
        const d = Math.round(amp * (.25 + .5 * wave(seed, X, len) + .9 * spike));
        for (let y = 0; y < d; y++) r.px(x, y, y > d - 2 ? rim : body);
      } };
      rock(21, S(r, 60), r.H * .17, '#1d1539', '#3a2c6b'); rock(24, S(r, 44), r.H * .1, '#0e0a1d', '#251b4c');
      land(r, { seed: 31, base: r.H * .82, amp: r.H * .16, len: S(r, 52), body: '#211842', rim: '#3a2c6b', deep: '#1a1335' });
      const near = land(r, { seed: 36, base: r.H * .9, amp: r.H * .07, len: S(r, 38), body: '#171029', rim: '#46367f', deep: '#0e0a1d' });
      const HUES = [['#d9ccff', '#8f74e8', '#4b3a99'], ['#c0fff2', '#3fb8b0', '#1d6472'], ['#ffd3ec', '#d767ac', '#7a3277']];
      scatter(r, 41, S(r, 46), (x, i) => {
        const base = near[clamp(x, 0, r.W - 1)] + 3, k = .7 + .6 * rnd(41, i, 1), hue = HUES[Math.floor(rnd(41, i, 2) * 2.6) % 3];
        // light it throws on the wall behind
        const g = S(r, 30 * k);
        for (let y = -g; y <= 0; y++) for (let q = -g; q <= g; q++) { const f = 1 - Math.hypot(q, y) / g; if (f > 0) r.dot(x + q, base + y, hue[2], f * .3); }
        for (const [dx, len, wide, lean, dy] of [[-4, 22, 3, -.62, 0], [5, 24, 3.2, .58, 0], [-3, 33, 3.6, -.27, 1], [4, 29, 3.4, .22, 1], [0, 44, 5, .03, 2], [-5, 12, 2.6, -.4, 3], [6, 13, 2.8, .38, 3]]) {
          crystal(r, x + dx * k * r.u, base + dy, S(r, len * k), Math.max(1.4, wide * k * r.u), lean, hue);
        }
      });
      // a still pool that mirrors the crystals
      const pool = Math.round(r.H * .93);
      for (let y = pool; y < r.H; y++) for (let x = 0; x < r.W; x++) {
        const d = y - pool;
        r.copy(x, y, pool - 1 - Math.round(d * 2.2));
        r.dot(x, y, '#1a1335', .45 + d / (r.H - pool) * .3);
        if (d === 0) r.px(x, y, '#5a479c');
        else if (d % 4 === 2 && rnd(44, x >> 3, y) > .8) r.px(x, y, '#46367f');
      }
    },
    peak(r) {
      sky(r, ['#05050c', '#090a1a', '#0e0f28', '#161538'], .85);
      // northern lights: two curtains that thin out upwards
      [['#12586a', 51, .3], ['#5c1a5c', 57, .4]].forEach(([c, seed, at]) => {
        for (let x = 0; x < r.W; x++) {
          const X = x - r.mid, foot = r.H * (at + .12 * wave(seed, X, S(r, 62))), len = r.H * (.1 + .14 * wave(seed + 1, X, S(r, 9)));
          for (let y = 0; y < len; y++) r.dot(x, Math.round(foot - y), c, (1 - y / len) * .62);
        }
      });
      const far = { edge: '#2a3c66', snow: '#33507a', snow2: '#23305a', lit: '#1a2046', dark: '#121633' };
      const near = { edge: '#2ff0ff', snow: '#bfeaf5', snow2: '#5f6fae', lit: '#27305f', dark: '#171a3b' };
      scatter(r, 81, S(r, 58), (x, i) => mountain(r, x, Math.round(r.H * .86), S(r, 46 + 26 * rnd(81, i, 1)), 90 + i * 5, far));
      scatter(r, 83, S(r, 104), (x, i) => mountain(r, x, Math.round(r.H * .9), S(r, 40 + 30 * rnd(83, i, 1)), 190 + i * 5, near));
      const top = land(r, { seed: 87, base: r.H * .9, amp: r.H * .06, len: S(r, 50), body: '#3d4d86', rim: '#cfeff7', deep: '#1b2148', lit: '#7f95c8' });
      scatter(r, 89, S(r, 13), (x, i) => {
        if (rnd(89, i, 1) < .35) return;
        const h = S(r, 13 + 9 * rnd(89, i, 2)), y = top[clamp(x, 0, r.W - 1)] + 3;
        for (let k = 0; k < h; k++) { const half = Math.floor((k % S(r, 5)) * .7 + k * .22); r.box('#0c1029', x - half, y - h + k, half * 2 + 1, 1); if (k % S(r, 5) === 0 || !k) r.box('#8fb6d8', x - half, y - h + k, Math.max(1, half), 1); }
      });
    },
    // a desert kingdom at sunset
    desert(r) {
      sky(r, ['#1c1030', '#32173f', '#57234a', '#8a3a4c', '#c4604d', '#ec9a5c'], .82);
      const sx = spot(r, -1), sy = Math.round(r.H * .7);
      for (let g = S(r, 42), y = -g; y <= g; y++) for (let x = -g; x <= g; x++) { const f = 1 - Math.hypot(x, y) / g; if (f > 0) r.dot(sx + x, sy + y, '#f2a765', f * .55); }
      ball(r, sx, sy, S(r, 17), ['#fff0b8', '#ffdc8a', '#ffc46b']);
      land(r, { seed: 101, base: r.H * .8, amp: r.H * .07, len: S(r, 80), body: '#8c3d49', rim: '#c4604d', deep: '#743142' });
      const px = spot(r, 1), base = Math.round(r.H * .81), wall = '#4a1d38', lit = '#7a3247', gold = '#ffcf7a', tile = '#2f8f8c';
      const tower = (x, w, h, dome) => {
        x = Math.round(px + x * r.u); w = S(r, w); h = S(r, h);
        r.box(wall, x - w, base - h, w * 2 + 1, h + S(r, 10)); r.box(lit, x - w, base - h, Math.max(1, w >> 1), h + S(r, 10));
        r.box(lit, x - w - 1, base - h, w * 2 + 3, 1);
        if (dome) {
          const R = w + S(r, dome);
          ball(r, x, base - h - R * .75, R, ['#8fe0d2', '#4fb8ae', tile, '#1d5a62'], 1.02);
          r.box(lit, x - w, base - h - 1, w * 2 + 1, 1);
          r.box(gold, x, base - h - Math.round(R * 1.8) - S(r, 4), 1, S(r, 5));
        } else for (let i = -w; i <= w; i += 2) r.px(x + i, base - h - 1, wall);
        for (let y = base - h + S(r, 5), k = 0; y < base - 3; y += S(r, 8), k++) if (rnd(107, x, k) > .25) { r.box(gold, x, y, S(r, 1.6), S(r, 3)); }
      };
      tower(-30, 4, 24, 0); tower(30, 4, 26, 0); tower(-19, 3, 40, 2); tower(20, 3, 44, 2); tower(0, 13, 26, 2);
      r.box(wall, px - S(r, 30), base - S(r, 14), S(r, 60), S(r, 24));
      for (let i = -S(r, 30); i < S(r, 30); i += 3) r.box(wall, px + i, base - S(r, 14) - 1, 2, 1);
      const gate = S(r, 5); ball(r, px, base - S(r, 7), gate, [gold, '#f2a765']); r.box(gold, px - gate, base - S(r, 7), gate * 2 + 1, S(r, 16));
      land(r, { seed: 111, base: r.H * .88, amp: r.H * .08, len: S(r, 66), body: '#7a3142', rim: '#e08a5e', lit: '#b9574c', deep: '#5c2338' });
      const near = land(r, { seed: 117, base: r.H * .96, amp: r.H * .09, len: S(r, 58), body: '#4a1b30', rim: '#a24a4a', lit: '#73303f', deep: '#32122a' });
      scatter(r, 119, S(r, 88), (x, i) => {
        const y = near[clamp(x, 0, r.W - 1)] + 2, c = { trunk: '#32122a', trunk2: '#5c2338', leaf: '#1f4a4a', leaf2: '#2f7a6c' };
        palm(r, x, y, S(r, 26 + 8 * rnd(119, i, 1)), rnd(119, i, 2) > .5 ? 1 : -1, c);
        if (rnd(119, i, 3) > .4) palm(r, x + S(r, 8), y + 1, S(r, 17), 1, c);
      });
    },
    undersea(r) {
      sky(r, ['#11607a', '#0c4c64', '#083a50', '#052c3f', '#04202f'], .95);
      for (let y = 0; y < r.H * .62; y++) for (let x = 0; x < r.W; x++) {       // shafts of light from the surface
        const s = wave(131, x + y * .55 - r.mid, S(r, 17));
        if (s > .6) r.dot(x, y, '#1d7b93', (s - .6) * 1.7 * (1 - y / (r.H * .62)));
      }
      land(r, { seed: 134, base: r.H * .84, amp: r.H * .2, len: S(r, 46), body: '#06303f', rim: '#0c4c5c', deep: '#052636' });
      // the kraken, half lost in the dark
      const kx = spot(r, 1), ky = Math.round(r.H * .62), R = S(r, 17), skin = ['#2f8ea3', '#1a6d85', '#125468', '#0c4152'];
      for (let i = 0; i < 8; i++) {
        const side = i < 4 ? -1 : 1, k = i % 4, n = S(r, 40 - k * 3), out = (.95 - k * .27) * side;
        for (let q = 0; q < n; q++) {
          const t = q / n, w = Math.max(1, Math.round(S(r, 5) * (1 - t * .8)));
          const x = kx + side * R * (.75 - k * .2) + out * q * .8 + Math.sin(t * 6 + k * 1.4) * S(r, 5) * t * side, y = ky + R * .5 + q * (.42 + k * .17) - (k === 0 ? Math.sin(t * 3.1) * S(r, 14) : 0);
          r.box(skin[2], Math.round(x), Math.round(y), w, w); r.px(x, y, skin[1]);
          if (q % 4 === 0 && w > 2) r.px(x + w - 1, y + w - 1, '#3fa9b5');
        }
      }
      ball(r, kx, ky - R * .25, R, skin, 1.18);
      for (const s of [-1, 1]) { const w = Math.max(1, S(r, 3)), h = S(r, 4), ex = Math.round(kx + s * R * .45); r.box('#04202f', ex - w - 1, ky - 1, w * 2 + 3, h + 2); r.box('#ffd23f', ex - w, ky, w * 2 + 1, h); r.box('#04202f', ex, ky, 1, h); for (let q = 0; q <= w * 2; q++) if (s > 0 ? q < w : q > w) r.px(ex - w + q, ky, '#04202f'); }
      const floor = land(r, { seed: 139, base: r.H * .94, amp: r.H * .06, len: S(r, 44), body: '#1b4d57', rim: '#4f8f8c', lit: '#2f6d70', deep: '#0c3340' });
      scatter(r, 141, S(r, 15), (x, i) => {
        const y = floor[clamp(x, 0, r.W - 1)] + 2, kind = rnd(141, i, 1);
        if (kind < .5) {                                                          // kelp
          const h = S(r, 24 + 36 * rnd(141, i, 2)), c = kind < .25 ? ['#1c7a5a', '#35b27a'] : ['#155f55', '#25917a'];
          for (let k = 0; k < h; k++) { const sx = Math.round(x + Math.sin(k / S(r, 6) + i) * S(r, 2)); r.box(c[0], sx, y - k, S(r, 2), 1); if (k % S(r, 5) < 2 && k > 3) r.box(c[1], sx + (Math.floor(k / S(r, 5)) % 2 ? S(r, 2) : -S(r, 3)), y - k, S(r, 3), 1); }
        } else if (kind < .8) {                                                   // branching coral
          const c = kind < .65 ? ['#c4488f', '#ff8fcb'] : ['#c9683c', '#ffb27a'];
          const grow = (bx, by, len, dir, n) => { for (let k = 0; k < len; k++) { r.box(c[0], Math.round(bx + dir * k * .55), by - k, S(r, 2), 1); } const ex = Math.round(bx + dir * len * .55), ey = by - len; r.box(c[1], ex, ey, S(r, 2), S(r, 2)); if (n) { grow(ex, ey, Math.ceil(len * .7), dir - .9, n - 1); grow(ex, ey, Math.ceil(len * .75), dir + .9, n - 1); } };
          grow(x, y, S(r, 7), 0, 2);
        } else ball(r, x, y, S(r, 5 + 4 * rnd(141, i, 3)), ['#3f7478', '#28585f', '#174049', '#0c3340'], .7);      // boulder
      });
    },
    // gold ruins on a small moon, facing a ringed world
    cosmos(r) {
      sky(r, ['#06040c', '#0a0712', '#110b15', '#1b1210'], .9);
      for (let y = 0; y < r.H * .85; y++) for (let x = 0; x < r.W; x++) {       // a faint band of dust
        const X = x - r.mid, d = Math.abs(y - r.H * .42 + X * .32 - (wave(151, X, S(r, 40)) - .5) * r.H * .16) / (r.H * .2);
        if (d < 1) r.dot(x, y, d < .45 ? '#3a2614' : '#221426', (1 - d) * (.35 + .5 * wave(153, X + y * 2, S(r, 13))));
      }
      scatter(r, 155, 3, (x, i) => { const y = rnd(155, i, 1) * r.H * .8; r.px(x, y, rnd(155, i, 2) > .85 ? '#ffe9a8' : '#6b5a3a'); });
      const cx = spot(r, 1), cy = Math.round(r.H * .3), R = S(r, 21), tilt = -.3;
      const ring = (front) => { for (let a = 0; a < 720; a++) for (const [k, c] of [[1.45, '#8a6420'], [1.56, '#d9a83a'], [1.67, '#f0cf78'], [1.83, '#8a6420']]) {
        const t = a / 720 * Math.PI * 2, sy = Math.sin(t) * R * k * .24, x = Math.cos(t) * R * k;
        if ((sy > 0) === front) r.px(Math.round(cx + x), Math.round(cy + sy + x * tilt), c);
      } };
      ring(false);
      ball(r, cx, cy, R, ['#ffeeb0', '#ffd86b', '#e0a93a', '#a87422', '#6b4416', '#3a240e']);
      for (let y = -R; y < R; y++) if ([-9, -8, -2, 5, 6, 7, 13].includes(Math.round(y / r.u))) { const half = Math.floor(Math.sqrt(R * R - y * y)); for (let x = -half; x < half * .55; x++) r.dot(cx + x, Math.round(cy + y + x * tilt * .35), '#b07a26', .5); }
      ring(true);
      ball(r, spot(r, -1), Math.round(r.H * .2), S(r, 7), ['#e9dcff', '#a995d6', '#5e4c8a', '#2c2347']);
      land(r, { seed: 161, base: r.H * .86, amp: r.H * .07, len: S(r, 62), body: '#2c200c', rim: '#6b4f1a', deep: '#1b1408' });
      const top = land(r, { seed: 165, base: r.H * .94, amp: r.H * .06, len: S(r, 50), body: '#463410', rim: '#c4962f', lit: '#77591c', deep: '#241a08' });
      scatter(r, 167, S(r, 21), (x, i) => {
        const y = top[clamp(x, 0, r.W - 1)] + 2, k = rnd(167, i, 1);
        if (k < .5) {                                                             // column, whole or broken
          const h = S(r, k < .25 ? 32 : 9 + 14 * rnd(167, i, 2)), w = S(r, 3);
          for (let q = 0; q < h; q++) for (let j = -w; j <= w; j++) r.px(x + j, y - q, j === -w ? '#ffe9a8' : j === w ? '#5c4312' : (j + w) % 2 ? '#d4a437' : '#a87d24');
          r.box('#f0cf78', x - w - 1, y - 1, w * 2 + 3, 2);
          if (k < .25) { r.box('#f0cf78', x - w - 1, y - h - 1, w * 2 + 3, 2); r.box('#a87d24', x - w - 2, y - h - 2, w * 2 + 5, 1); }
          else for (let j = -w; j <= w; j += 2) r.px(x + j, y - h, '#d4a437');
        } else if (k < .8) {                                                      // crater
          const w = S(r, 4 + 5 * rnd(167, i, 3)), cyy = y + S(r, 5);
          for (let q = -w; q <= w; q++) { r.px(x + q, cyy, '#1b1408'); if (Math.abs(q) < w * .7) r.px(x + q, cyy + 1, '#1b1408'); r.px(x + q, cyy + (Math.abs(q) < w * .7 ? 2 : 1), '#8f6b20'); }
        }
      });
    },
  };

  const cv = document.getElementById('sceneBg'), strip = document.getElementById('cityStrip');
  let shown = null, target = 0, timer = 0, drawn = '';
  const zone = () => document.documentElement.dataset.zone || 'city';
  function paintWorld() {
    if (!cv || !window.innerWidth || !window.innerHeight) return;
    const z = PAINT[zone()] ? zone() : 'city', p = shown || 0, cell = window.innerWidth <= 600 ? 3 : 4;
    const W = Math.ceil(window.innerWidth / cell), H = Math.ceil(window.innerHeight / cell);
    const key = [z, W, H, cell, z === 'city' ? p : 0].join();
    if (key === drawn) return;
    drawn = key;
    const r = raster(W, H);
    PAINT[z](r, p);
    r.put(cv);
    cv.style.width = W * cell + 'px'; cv.style.height = H * cell + 'px';
  }
  function paintStrip() {
    if (shown == null || !strip || strip.hidden || !strip.clientWidth) return;
    const v = getComputedStyle(document.body), c = (n) => v.getPropertyValue(n).trim();
    const r = raster(Math.ceil(strip.clientWidth / 3), 20);
    r.box(c('--bg-2'), 0, 0, r.W, r.H);
    towers(r, 20, shown, { back: c('--panel'), front: c('--panel-lt'), ground: c('--shadow'), lit: c('--gold'), dim: c('--panel-lt'), dark: c('--bg-2'), beacon: c('--gold') }, LAYERS.slice(1).map((L) => ({ ...L, top: L.lit === 1 ? .8 : 1, lit: L.lit === 1 ? 1 : 0 })));
    r.put(strip);
  }
  const paint = () => { paintWorld(); paintStrip(); };
  function step() {
    const d = target - shown;
    shown = Math.abs(d) < .02 ? target : shown + d * .25;
    paint();
    timer = shown === target ? 0 : setTimeout(step, 90);      // a few chunky frames, like a sprite
  }
  window.addEventListener('resize', paint);
  if (strip && window.ResizeObserver) new ResizeObserver(paintStrip).observe(strip);   // also fires when its tab opens
  const thumbs = {};
  return {
    paint,
    thumb(z) {                                                 // small picture of a world for the skin picker
      if (!thumbs[z]) { const r = raster(112, 64), c = document.createElement('canvas'); PAINT[z](r, .8); r.put(c); thumbs[z] = c.toDataURL(); }
      return thumbs[z];
    },
    set(p, hasGoal) {
      target = clamp(p, 0, 1);
      if (strip) { strip.hidden = !hasGoal; strip.setAttribute('aria-label', 'City ' + Math.floor(target * 100) + '% built'); }
      if (shown == null || !fxAnimate()) shown = target;      // first paint is already built
      if (timer) return;
      if (shown === target) paint(); else step();
    },
  };
})();

function renderGoalCoop(active) {
  if (!els.goalCoop) return;
  if (!active || !guildOn()) { els.goalCoop.hidden = true; els.goalCoop.innerHTML = ''; return; }
  const s = guildSplit();
  els.goalCoop.hidden = false;
  els.goalCoop.innerHTML = ['p1', 'p2'].map((k) =>
    `<span class="coop-chip" style="border-color:${GUILD_COLORS[k]}">
       <span class="coop-ico">${GUILD_ICONS[k]}</span>
       <span class="coop-who" style="color:${GUILD_COLORS[k]}">${escapeHtml(playerName(k))}</span>
       <span class="coop-net ${s[k].net >= 0 ? 'pos' : 'neg'}">${s[k].net >= 0 ? '+' : ''}${fmt(s[k].net)}</span>
     </span>`).join('');
}

function renderGoal() {
  if (!state.goal) {
    els.goalPanel.classList.remove('complete');
    els.goalChest.textContent = '🗝️';
    els.goalName.textContent = 'NO GOAL YET';
    els.goalFill.style.width = '0%';
    els.goalText.className = 'bar-text';
    els.goalText.textContent = '';
    scene.set(0, false);
    renderGoalCoop(false);
    return;
  }

  const saved = Math.max(0, totals().balance);
  const target = state.goal.target;
  const pct = clamp((saved / target) * 100, 0, 100);
  const done = saved >= target;

  els.goalFill.style.width = barW(pct);
  scene.set(pct / 100, true);
  els.goalName.textContent = (guildOn() ? '⚔ ' : '') + state.goal.name;
  els.goalPanel.classList.toggle('complete', done);
  renderGoalCoop(true);

  if (done) {
    els.goalChest.textContent = '🏆';
    els.goalText.textContent = 'QUEST COMPLETE! ' + fmt(target) + ' SAVED ★';
    els.goalText.className = 'bar-text win';
    if (!state.goalCelebrated) {
      state.goalCelebrated = true; save();
      sfx.victory(); coinRain(24); showToast('🏆 QUEST COMPLETE: ' + state.goal.name + '!', true);
      if (appReady) gainXp(200);
    }
  } else {
    els.goalChest.textContent = '💰';
    els.goalText.textContent = fmt(saved) + ' / ' + fmt(target) + '  (' + Math.floor(pct) + '%)';
    els.goalText.className = 'bar-text';
    if (state.goalCelebrated) { state.goalCelebrated = false; save(); }
  }
}

/* ---------------- THE GUILD — render ---------------- */
// HUD tag: who is logging right now (tap to swap in Guild mode)
function renderPlayerTag() {
  if (!els.playerTag) return;
  const on = guildOn();
  const k = activePlayer();
  els.playerTag.textContent = on ? (GUILD_ICONS[k] + ' ' + playerName(k)) : 'PLAYER 1';
  els.playerTag.style.color = on ? GUILD_COLORS[k] : '';
  els.playerTag.classList.toggle('switchable', on);
  els.playerTag.title = on ? 'Tap to switch active player' : '';
}
// household dashboard: per-player earned/spent/net + who's carrying the team
function renderGuild() {
  const on = guildOn();
  if (els.guildSub) els.guildSub.textContent = on ? 'TWO PLAYERS' : 'ONE PLAYER';
  if (els.guildSetup) els.guildSetup.hidden = !on;
  if (!els.guildDash) return;
  if (!on) { els.guildDash.hidden = true; return; }
  els.guildDash.hidden = false;
  const s = guildSplit();
  els.guildCards.innerHTML = ['p1', 'p2'].map((k) => {
    const active = activePlayer() === k;
    return `<div class="guild-card${active ? ' active' : ''}" style="border-color:${GUILD_COLORS[k]}">
      <div class="gc-head"><span class="gc-ico">${GUILD_ICONS[k]}</span><span class="gc-name" style="color:${GUILD_COLORS[k]}">${escapeHtml(playerName(k))}</span>${active ? '<span class="gc-now">LOGGING</span>' : ''}</div>
      <div class="gc-row"><span class="gc-lbl">▲ EARN</span><span class="gc-val pos">${fmt(s[k].income)}</span></div>
      <div class="gc-row"><span class="gc-lbl">▼ SPENT</span><span class="gc-val neg">${fmt(s[k].expense)}</span></div>
      <div class="gc-row gc-net"><span class="gc-lbl">NET</span><span class="gc-val ${s[k].net >= 0 ? 'pos' : 'neg'}">${s[k].net >= 0 ? '+' : ''}${fmt(s[k].net)}</span></div>
    </div>`;
  }).join('');
  // team line: combined net + who contributed more this far
  const teamNet = s.p1.net + s.p2.net;
  let lead = 'EVEN MATCH';
  if (s.p1.net > s.p2.net) lead = escapeHtml(playerName('p1')) + ' LEADS';
  else if (s.p2.net > s.p1.net) lead = escapeHtml(playerName('p2')) + ' LEADS';
  els.guildTeam.innerHTML = `TEAM NET <span class="${teamNet >= 0 ? 'pos' : 'neg'}">${teamNet >= 0 ? '+' : ''}${fmt(teamNet)}</span> · ${lead}`;
}
// quest-log player filter chips (BOTH / P1 / P2)
function renderPlayerFilter() {
  if (!els.guildFilters) return;
  if (!guildOn()) { els.guildFilters.hidden = true; els.guildFilters.innerHTML = ''; return; }
  els.guildFilters.hidden = false;
  const chip = (val, label, color) =>
    `<button type="button" class="gfilter-btn${playerFilterVal === val ? ' active' : ''}" data-player="${val}"${color ? ` style="--gf:${color}"` : ''}>${escapeHtml(label)}</button>`;
  els.guildFilters.innerHTML =
    chip('all', 'BOTH', '') +
    chip('p1', playerName('p1'), GUILD_COLORS.p1) +
    chip('p2', playerName('p2'), GUILD_COLORS.p2);
}
function setGuildLabel() {
  if (els.guildBtn) els.guildBtn.textContent = '🛡 GUILD MODE: ' + (guildOn() ? 'ON' : 'OFF');
}

/* ---------------- CATEGORY MINI-BOSSES ---------------- */
// shared HP threshold -> {class, hex} for any drainable bar
function hpState(pct, over) {
  if (over)      return { cls: 'hp-dead',   hex: '#ff5d5d' };
  if (pct <= 20) return { cls: 'hp-danger', hex: '#ff5d5d' };
  if (pct <= 50) return { cls: 'hp-warn',   hex: '#ff9f1c' };
  return                { cls: 'hp-ok',     hex: '#4be35a' };
}

function renderMiniBosses() {
  const entries = Object.entries(state.catBudgets);
  els.mbossEmpty.style.display = entries.length ? 'none' : 'block';
  els.mbossList.innerHTML = '';
  // keep the collapsed header informative (how many limits, any over budget)
  if (els.mbossSub) {
    const over = entries.filter(([id, lim]) => catSpend(id) > lim).length;
    els.mbossSub.textContent = !entries.length ? ''
      : entries.length + ' LIMIT' + (entries.length > 1 ? 'S' : '') + (over ? ' · ' + over + ' OVER' : '');
  }

  // order by how close to the limit (most threatened first)
  entries
    .map(([id, limit]) => ({ id, limit, spent: catSpend(id) }))
    .sort((a, b) => (b.spent / b.limit) - (a.spent / a.limit))
    .forEach(({ id, limit, spent }) => {
      const c = catInfo('expense', id);
      const remaining = limit - spent;
      const over = remaining < 0;
      const pct = clamp((remaining / limit) * 100, 0, 100);
      const st = hpState(pct, over);

      const row = document.createElement('div');
      row.className = 'mboss-row';
      row.innerHTML = `
        <span class="mboss-icon">${over ? '💀' : c.icon}</span>
        <span class="mboss-mid">
          <span class="mboss-name">
            <span>${c.name}</span>
            <span class="mb-amt ${over ? 'over' : ''}">${over ? 'OVER ' + fmt(Math.abs(remaining)) : fmt(spent) + ' / ' + fmt(limit)}</span>
          </span>
          <span class="mboss-bar-track"><span class="mboss-bar-fill" style="background-color:${st.hex}"></span></span>
        </span>
        <button class="mb-del" title="Remove limit" data-cat="${id}">✕</button>
      `;
      els.mbossList.appendChild(row);
      requestAnimationFrame(() => {
        row.querySelector('.mboss-bar-fill').style.width = barW(over ? 100 : pct);
      });
    });
}

/* ---------------- STREAK (consecutive months under budget) ---------------- */
function streakMonths() {
  if (!state.budget || state.transactions.length === 0) return 0;
  const now = new Date();
  const curIdx = now.getFullYear() * 12 + now.getMonth();
  let earliest = Infinity;
  state.transactions.forEach((t) => {
    const d = new Date(txDate(t));
    earliest = Math.min(earliest, d.getFullYear() * 12 + d.getMonth());
  });
  let streak = 0;
  for (let idx = curIdx - 1; idx >= earliest; idx--) {
    const y = Math.floor(idx / 12), m = idx % 12;
    if (monthTotals(y, m).expense <= state.budget) streak++; else break;
  }
  return streak;
}
// last month stayed within the budget: worth more than any single entry
function rewardBudgetMonth() {
  const last = thisMonth() - 1, { expense } = monthTotals(Math.floor(last / 12), last % 12);
  if (!state.budget || state.budgetXp >= last || !expense || expense > state.budget) return;
  state.budgetXp = last;
  showToast('🛡️ ' + MONTHS[last % 12] + ' UNDER BUDGET! +' + BUDGET_XP + ' XP', true);
  gainXp(BUDGET_XP);
}
function renderStreak() {
  const s = streakMonths();
  els.monthStreak.hidden = !s;
  els.monthStreak.textContent = '🔥 ' + s + (s === 1 ? ' MONTH' : ' MONTHS') + ' UNDER BUDGET';
}

/* ---------------- WORLD MAP CHART (last 6 months) ---------------- */
function kfmt(n) {
  const c = cur();
  if (n >= 1000000) return c.symbol + (n / 1000000).toLocaleString(c.locale, { maximumFractionDigits: 1 }) + 'M';
  if (n >= 1000) return c.symbol + (n / 1000).toLocaleString(c.locale, { maximumFractionDigits: 1 }) + 'K';
  return c.symbol + Math.round(n).toLocaleString(c.locale);
}
function renderChart() {
  const now = new Date();
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const idx = now.getFullYear() * 12 + now.getMonth() - i;
    const y = Math.floor(idx / 12), m = idx % 12;
    const { income, expense } = monthTotals(y, m);
    months.push({ y, m, income, expense, current: i === 0 });
  }
  const max = Math.max(...months.flatMap((d) => [d.income, d.expense]), 1);

  els.chart.innerHTML = '';
  months.forEach((d) => {
    const col = document.createElement('div');
    col.className = 'chart-col' + (d.current ? ' current' : '');
    col.innerHTML = `
      <div class="chart-bars">
        <div class="cbar cbar-in" title="EARN ${fmt(d.income)}">${d.income ? `<span class="cbar-val">${kfmt(d.income)}</span>` : ''}</div>
        <div class="cbar cbar-out" title="SPEND ${fmt(d.expense)}">${d.expense ? `<span class="cbar-val">${kfmt(d.expense)}</span>` : ''}</div>
      </div>
      <div class="chart-label ${d.current ? 'current' : ''}">${d.current ? '🚩 ' : ''}${MONTHS[d.m]}</div>
    `;
    els.chart.appendChild(col);
    requestAnimationFrame(() => {
      col.querySelector('.cbar-in').style.height = Math.max(3, (d.income / max) * 100) + '%';
      col.querySelector('.cbar-out').style.height = Math.max(3, (d.expense / max) * 100) + '%';
    });
  });
}

/* ---------------- THE ORACLE (educational tips from your data) ---------------- */
const EDU_TIPS = [
  '💡 Pay off high-interest debt first. Clearing a 20% card is like a sure 20% return.',
  '💡 Build a 3–6 month emergency fund before buying riskier assets like stocks.',
  '💡 Invest a fixed amount on a regular schedule to smooth out ups and downs.',
  '💡 Diversify: spread across stocks, bonds, gold and cash.',
  '💡 Index funds own hundreds of companies at once, with low fees.',
  '💡 Only put money in stocks that you won\'t need for 5+ years.',
  '💡 Gold can hedge inflation, but it pays no interest or dividends.',
  '💡 Idle cash loses value to inflation every year.',
  // the player's own line: keep the wording
  '💡 All good until our daily caffeine spending & government boondoggle foreshadows doom.',
  '💡 The 50/30/20 rule: 50% needs, 30% wants, 20% savings.',
  '💡 Schedule a savings transfer on payday, before you spend.',
  '💡 Wait 24 hours before buying any big "want".',
  '💡 Check your subscriptions every month.',
  '💡 When your income rises, save the raise first.',
  // inspired by "The Psychology of Money" (Morgan Housel)
  '📖 Wealth is the money you don\'t spend.',
  '📖 Your savings rate matters more than your income.',
  '📖 Know how much is enough.',
  '📖 A plan you can stick with beats a perfect one you abandon.',
  '📖 Leave room for error.',
  '📖 Compounding rewards patience, not big returns.',
];

function distinctMonths() {
  const set = new Set();
  state.transactions.forEach((t) => { const d = new Date(txDate(t)); set.add(d.getFullYear() * 12 + d.getMonth()); });
  return Math.max(1, set.size);
}

function oracleTips() {
  const { income, expense, balance } = totals();
  const tips = [];

  // the Oracle's forward-looking foresight leads, then the analysis below
  forecastProphecies().forEach((p) => tips.push(p));

  if (state.transactions.length === 0) {
    tips.push('🔮 Log your income and expenses to get tips here.');
  }

  if (income > 0) {
    const rate = Math.round(((income - expense) / income) * 100);
    if (rate < 0) tips.push('⚠ You\'re spending more than you earn.');
    else if (rate < 20) tips.push('You\'re saving ' + rate + '% of your income. Aim for 20%.');
    else tips.push('🔥 You\'re saving ' + rate + '% of your income.');

    // specific target: how much to trim to reach a 20% savings rate
    if (rate >= 0 && rate < 20) {
      const cut = expense - income * 0.8;
      if (cut > 0) tips.push('💸 To save 20%, spend ' + fmt(cut) + ' less.');
    }
  }

  // month-over-month spending trend
  const now = new Date();
  const curSpend = monthTotals(now.getFullYear(), now.getMonth()).expense;
  const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastSpend = monthTotals(lm.getFullYear(), lm.getMonth()).expense;
  if (lastSpend > 0 && curSpend > 0) {
    const diff = Math.round(((curSpend - lastSpend) / lastSpend) * 100);
    if (diff > 5) tips.push('📈 Spending is up ' + diff + '% vs last month (' + fmt(curSpend) + ' vs ' + fmt(lastSpend) + ').');
    else if (diff < -5) tips.push('📉 Spending is down ' + Math.abs(diff) + '% vs last month.');
  }

  // top spending category + its share
  const spend = {};
  state.transactions.forEach((t) => { if (t.type === 'expense') spend[t.category] = (spend[t.category] || 0) + t.amount; });
  const top = Object.entries(spend).sort((a, b) => b[1] - a[1])[0];
  if (top) {
    const share = expense > 0 ? Math.round((top[1] / expense) * 100) : 0;
    tips.push('Your biggest spend is ' + catInfo('expense', top[0]).name + ' (' + fmt(top[1]) + ', ' + share + '% of spending).');
  }

  // emergency fund coverage
  const avgMonthly = expense / distinctMonths();
  if (avgMonthly > 0) {
    const months = balance / avgMonthly;
    if (balance <= 0) tips.push('You have no emergency fund yet. Aim for 3–6 months of spending.');
    else if (months < 3) tips.push('Your savings cover ~' + months.toFixed(1) + ' months of spending. Aim for 3–6.');
    else tips.push('💪 Your savings cover ~' + Math.floor(months) + ' months of spending.');
  }

  // budget adherence
  if (state.budget) {
    const remaining = state.budget - monthSpend();
    if (remaining < 0) tips.push('You\'re over budget this month by ' + fmt(Math.abs(remaining)) + '.');
  }

  // month-end projection — current pace extrapolated over the whole month
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  if (dayOfMonth >= 5 && curSpend > 0 && dayOfMonth < daysInMonth) {
    const proj = (curSpend / dayOfMonth) * daysInMonth;
    if (state.budget) {
      tips.push(proj > state.budget
        ? '📅 At this pace you\'ll spend ~' + fmt(proj) + ' this month, over your ' + fmt(state.budget) + ' budget.'
        : '📅 At this pace you\'ll spend ~' + fmt(proj) + ' this month, inside your budget.');
    } else {
      tips.push('📅 At this pace you\'ll spend ~' + fmt(proj) + ' this month.');
    }
  }

  // goal ETA at the actual saving pace (only when the forecast says nothing about it)
  const fc = forecast() || {};
  if (state.goal && fc.goalReachable !== false && !fc.goalEta && Math.max(0, balance) < state.goal.target) {
    const monthlySave = (income - expense) / distinctMonths();
    if (monthlySave > 0) {
      const eta = Math.ceil((state.goal.target - Math.max(0, balance)) / monthlySave);
      tips.push('🗺️ Saving ~' + fmt(monthlySave) + '/month, "' + state.goal.name + '" is about ' + eta + ' month' + (eta > 1 ? 's' : '') + ' away.');
    }
  }

  // biggest single expense ever
  const expenses = state.transactions.filter((t) => t.type === 'expense');
  if (expenses.length >= 3) {
    const big = expenses.reduce((a, b) => (b.amount > a.amount ? b : a));
    tips.push('💥 Your biggest expense: ' + big.desc + ' (' + fmt(big.amount) + ').');
  }

  // no-spend days this month
  if (dayOfMonth >= 7) {
    const spendDays = new Set();
    state.transactions.forEach((t) => {
      const d = new Date(txDate(t));
      if (t.type === 'expense' && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) spendDays.add(d.getDate());
    });
    const noSpend = dayOfMonth - spendDays.size;
    if (noSpend > 0) tips.push('🛡️ ' + noSpend + ' no-spend day' + (noSpend > 1 ? 's' : '') + ' this month.');
  }

  // the latte factor — many small purchases (under half the average expense)
  if (expenses.length >= 8) {
    const avgExp = expense / expenses.length;
    const small = expenses.filter((t) => t.amount < avgExp * 0.5);
    const smallTotal = small.reduce((s, t) => s + t.amount, 0);
    const smallShare = expense > 0 ? Math.round((smallTotal / expense) * 100) : 0;
    if (small.length >= 5 && smallShare >= 15) {
      tips.push('🧋 ' + small.length + ' small purchases add up to ' + fmt(smallTotal) + ' (' + smallShare + '% of all spending).');
    }
  }

  // weekend spending share
  if (expenses.length >= 8) {
    let we = 0;
    expenses.forEach((t) => { const dw = new Date(txDate(t)).getDay(); if (dw === 0 || dw === 6) we += t.amount; });
    const weShare = expense > 0 ? Math.round((we / expense) * 100) : 0;
    if (weShare >= 40) tips.push('🎉 ' + weShare + '% of your spending is on weekends.');
  }

  // best savings month on record
  const monthKeys = new Set();
  state.transactions.forEach((t) => { const d = new Date(txDate(t)); monthKeys.add(d.getFullYear() * 12 + d.getMonth()); });
  if (monthKeys.size >= 2) {
    let best = null;
    monthKeys.forEach((k) => {
      const y = Math.floor(k / 12), m = k % 12;
      const mt = monthTotals(y, m);
      const net = mt.income - mt.expense;
      if (!best || net > best.net) best = { y, m, net };
    });
    if (best && best.net > 0) tips.push('🏅 Your best month: ' + MONTHS[best.m] + ' ' + best.y + ' (saved ' + fmt(best.net) + ').');
  }

  // income concentration — nudge toward a second stream
  const incomeCats = new Set(state.transactions.filter((t) => t.type === 'income').map((t) => t.category));
  if (incomeCats.size === 1 && state.transactions.filter((t) => t.type === 'income').length >= 3) {
    tips.push('💼 All your income comes from one source.');
  }

  // daily spending allowance for the rest of the month
  if (state.budget) {
    const remaining = state.budget - monthSpend();
    const daysLeft = daysInMonth - dayOfMonth + 1;
    if (remaining > 0 && daysLeft > 0) {
      tips.push('🪙 ' + fmt(remaining) + ' budget left over ' + daysLeft + ' day' + (daysLeft > 1 ? 's' : '') + ' = ~' + fmt(remaining / daysLeft) + '/day.');
    }
  }

  // this month's net so far
  const mtNow = monthTotals(now.getFullYear(), now.getMonth());
  if (mtNow.income > 0 || mtNow.expense > 0) {
    const net = mtNow.income - mtNow.expense;
    tips.push((net >= 0 ? '🟢' : '🔴') + ' This month: earned ' + fmt(mtNow.income) + ', spent ' + fmt(mtNow.expense) + ' → ' + (net >= 0 ? 'saved ' : 'down ') + fmt(Math.abs(net)) + '.');
  }

  return tips.concat(EDU_TIPS);
}

/* ============================================================
   THE ORACLE'S FORESIGHT — a forward-looking forecast of your
   actual balance, not just a recap. Projects your run-rate ahead,
   flags a run-dry date, dates your savings goal, and surfaces the
   single biggest anomaly. Pure on-device math over logged data.
============================================================ */
function forecast() {
  const txs = state.transactions || [];
  if (txs.length < 6) return null;                  // too little to trend honestly
  const now = Date.now(), day = 86400000;
  const earliest = Math.min.apply(null, txs.map(txDate));
  const span = (now - earliest) / day;
  if (span < 14) return null;                        // need ~2 weeks of history

  // run-rate: average daily net flow over the trailing window (≤90d)
  const windowDays = Math.min(90, Math.max(14, Math.round(span)));
  const since = now - windowDays * day;
  let net = 0;
  txs.forEach((t) => { if (txDate(t) >= since) net += (t.type === 'income' ? t.amount : -t.amount); });
  const perDay = net / windowDays;
  const balance = totals().balance;
  const proj30 = balance + perDay * 30;

  // run-dry date if the balance is bleeding down
  let dryDate = null, dryDays = null;
  if (perDay < 0 && balance > 0) {
    dryDays = balance / -perDay;
    if (dryDays <= 540) dryDate = new Date(now + dryDays * day);
  }

  // upcoming recurring obligations in the next 30 days (informational)
  let billsOut = 0, billsIn = 0;
  (state.recurring || []).forEach((r) => {
    let due = r.nextDue, guard = 0;
    const cap = now + 30 * day;
    while (due && due <= cap && guard < 60) {
      if (due >= now) { if (r.type === 'expense') billsOut += r.amount; else billsIn += r.amount; }
      due = addPeriod(due, r.freq, r.day); guard += 1;
    }
  });

  // anomaly: this month's spend vs the average of the prior 3 months
  const d = new Date();
  const curM = monthTotals(d.getFullYear(), d.getMonth()).expense;
  let prior = 0, pc = 0;
  for (let k = 1; k <= 3; k++) {
    const m = new Date(d.getFullYear(), d.getMonth() - k, 1);
    const e = monthTotals(m.getFullYear(), m.getMonth()).expense;
    if (e > 0) { prior += e; pc += 1; }
  }
  const avgPrior = pc ? prior / pc : 0;
  let spendDiff = null;
  if (avgPrior > 0 && curM > 0 && d.getDate() >= 8) spendDiff = Math.round((curM / avgPrior - 1) * 100);

  // savings-goal ETA at the real pace
  let goalEta = null, goalReachable = null;
  if (state.goal && balance < state.goal.target) {
    goalReachable = perDay > 0;
    if (goalReachable) {
      const gd = (state.goal.target - Math.max(0, balance)) / perDay;
      if (gd <= 3650) goalEta = new Date(now + gd * day);
    }
  }
  return { perDay, balance, proj30, dryDate, dryDays, billsOut, billsIn, spendDiff, goalEta, goalReachable, windowDays };
}
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const dateFmt = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
const dShort = (dt) => dayFmt.format(dt), dLong = (dt) => dateFmt.format(dt);
const dMonth = (dt) => dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
// The Oracle's foresight, spoken in her own voice. These fold into the single
// dialogue bubble (no separate banner box) and lead the insight rotation.
// Plain text — the bubble types them out, so no HTML markup here.
function forecastProphecies() {
  const f = forecast();
  if (!f) return [];
  const out = [];
  // forward balance trajectory
  if (f.dryDate) {
    out.push('🔮 At this pace your money runs out around ' + dShort(f.dryDate) + ', in ' + Math.round(f.dryDays) + ' days.');
  } else if (f.perDay < 0) {
    out.push('🔮 At this pace your balance drops to ' + fmt(Math.round(f.proj30)) + ' in 30 days.');
  } else {
    out.push('🔮 At this pace your balance grows to ' + fmt(Math.round(f.proj30)) + ' in 30 days.');
  }
  // (recurring obligations now live concretely in the "On the Horizon" list under
  // the New Entry panel — no longer echoed here to avoid saying it twice)
  // savings-goal divination
  if (f.goalEta) {
    out.push('🎯 You\'ll reach "' + state.goal.name + '" around ' + dMonth(f.goalEta) + '.');
  } else if (f.goalReachable === false) {
    out.push('🎯 "' + state.goal.name + '" is out of reach until you spend less than you earn.');
  }
  // spending-anomaly omen
  if (f.spendDiff != null) {
    if (f.spendDiff >= 15) out.push('📊 This month\'s spending is ' + f.spendDiff + '% above your 3-month average.');
    else if (f.spendDiff <= -15) out.push('📊 This month\'s spending is ' + Math.abs(f.spendDiff) + '% below your 3-month average.');
  }
  return out;
}

/* ============================================================
   SAVINGS JARS — envelope budgeting. Split savings into named
   jars (Emergency, Vacation, …), each with its own target and
   progress. Manual deposits/withdrawals; nothing is auto-moved.
============================================================ */
function renderJars() {
  const host = document.getElementById('jarsList');
  if (!host) return;
  const empty = document.getElementById('jarsEmpty');
  const totalEl = document.getElementById('jarsTotal');
  const ccyEl = document.getElementById('jarCcy');
  const sym = cur().symbol;
  if (ccyEl) ccyEl.textContent = sym;
  const jars = state.jars || [];
  if (empty) empty.hidden = jars.length > 0;
  const totalSaved = jars.reduce((s, j) => s + (Number(j.saved) || 0), 0);
  if (totalEl) totalEl.textContent = jars.length ? '🪙 ' + fmt(totalSaved) : '';
  host.innerHTML = jars.map((j) => {
    const target = Number(j.target) || 0;
    const saved = Math.max(0, Number(j.saved) || 0);
    const pct = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
    const done = target > 0 && saved >= target;
    return `<div class="jar-card${done ? ' done' : ''}" data-id="${j.id}">
      <div class="jar-row-head">
        <span class="jar-ico">${done ? '✨' : '💰'}</span>
        <span class="jar-name">${escapeHtml(j.name)}</span>
        <span class="jar-pct">${Math.round(pct)}%</span>
        <button type="button" class="jar-del" data-id="${j.id}" title="Remove">✕</button>
      </div>
      <div class="jar-bar"><span class="jar-fill" style="width:${barW(pct)}"></span><span class="jar-txt">${fmt(saved)} / ${fmt(target)}</span></div>
      <div class="jar-actions">
        <div class="jar-amt"><span class="dollar2">${sym}</span><input type="number" min="0.01" step="0.01" class="jar-dep-input" placeholder="AMOUNT" /></div>
        <button type="button" class="jar-dep" data-id="${j.id}">＋ FILL</button>
        <button type="button" class="jar-wd" data-id="${j.id}" title="Take out">－</button>
      </div>
    </div>`;
  }).join('');
}
(function savingsJars() {
  const form = document.getElementById('jarForm');
  const host = document.getElementById('jarsList');
  if (!form || !host) return;
  // collapsible "nest eggs" dropdown inside the Savings Quest
  const toggle = document.getElementById('nestToggle');
  const body = document.getElementById('nestBody');
  if (toggle && body) toggle.addEventListener('click', () => {
    const open = body.hidden;
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.classList.toggle('open', open);
    if (sfx.click) sfx.click();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('jarName').value.trim();
    const target = parseFloat(document.getElementById('jarTarget').value);
    if (!name || !(target > 0)) { sfx.error(); shake(form); return; }
    state.jars.push({ id: newId(), name, target, saved: 0 });
    save(); sfx.coin(); form.reset(); renderJars();
    showToast('💰 SINKING FUND CREATED: ' + name);
  });
  host.addEventListener('click', (e) => {
    const del = e.target.closest('.jar-del');
    if (del) { state.jars = (state.jars || []).filter((j) => j.id !== Number(del.dataset.id)); save(); sfx.delete(); renderJars(); return; }
    const card = e.target.closest('.jar-card'); if (!card) return;
    const j = (state.jars || []).find((x) => x.id === Number(card.dataset.id)); if (!j) return;
    const input = card.querySelector('.jar-dep-input');
    const amt = parseFloat(input && input.value);
    if (e.target.closest('.jar-dep')) {
      if (!(amt > 0)) { sfx.error(); return; }
      const wasDone = (Number(j.saved) || 0) >= (Number(j.target) || 0);
      j.saved = (Number(j.saved) || 0) + amt; save();
      if (!wasDone && j.saved >= (Number(j.target) || 0)) { sfx.victory(); showToast('✨ SINKING FUND FULL: ' + j.name + ' ★', true); }
      else { sfx.coin(); showToast('🪙 +' + fmt(amt) + ' → ' + j.name); }
      renderJars();
    } else if (e.target.closest('.jar-wd')) {
      if (!(amt > 0)) { sfx.error(); return; }
      j.saved = Math.max(0, (Number(j.saved) || 0) - amt); save(); sfx.click(); renderJars();
      showToast('↩ -' + fmt(amt) + ' from ' + j.name);
    }
  });
})();

/* ============================================================
   CSV PARSING — delimiter sniff + quote-aware splitter, then a
   column classifier (date / description / amount, or debit+credit
   merged into a synthetic NET column). Bilingual EN/ID headers.
============================================================ */
function detectDelimiter(text) {
  const line = (text.split(/\r?\n/).find((l) => l.trim()) || '');
  const counts = { ',': (line.match(/,/g) || []).length, ';': (line.match(/;/g) || []).length, '\t': (line.match(/\t/g) || []).length };
  let best = ',', n = -1;
  for (const d in counts) if (counts[d] > n) { n = counts[d]; best = d; }
  return n > 0 ? best : ',';
}
function parseCSV(text) {
  const delim = detectDelimiter(text);
  const s = String(text).replace(/\r\n?/g, '\n');
  const rows = []; let row = [], field = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}
function isDateCell(v) { return /\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(v) && !isNaN(parseDateLoose(v)); }
// returns { headers, rows, dateIdx, descIdx, amtIdx, signMode } or null
function classifyColumns(raw) {
  if (!raw.length) return null;
  const head = raw[0].map((h) => h.toLowerCase());
  const hasLabels = head.some((h) => /date|tanggal|tgl|waktu|amount|jumlah|nominal|debit|debet|kredit|credit|desc|keterangan|uraian|mutasi|saldo|balance|narasi|memo|transaksi|detail/.test(h));
  const dataStart = hasLabels ? 1 : 0;
  const data = raw.slice(dataStart);
  if (!data.length) return null;
  const ncol = Math.max.apply(null, raw.map((r) => r.length));
  const headers = [];
  const stat = [];
  for (let c = 0; c < ncol; c++) {
    let dates = 0, nums = 0, len = 0, cells = 0;
    for (const r of data) {
      const v = (r[c] || '').trim(); if (!v) continue; cells++;
      if (isDateCell(v)) dates++;
      if (isFinite(parseMoney(v))) nums++;
      len += v.length;
    }
    stat.push({ c, dateF: cells ? dates / cells : 0, numF: cells ? nums / cells : 0, avgLen: cells ? len / cells : 0, cells });
    headers.push(hasLabels ? (raw[0][c] || ('COL ' + (c + 1))) : ('COL ' + (c + 1)));
  }
  const hname = (c) => hasLabels ? head[c] || '' : '';
  // date: header match first, else highest date fraction
  let dateIdx = stat.findIndex((s) => /date|tanggal|tgl|waktu/.test(hname(s.c)));
  if (dateIdx < 0) { const d = stat.filter((s) => s.dateF > 0.5).sort((a, b) => b.dateF - a.dateF)[0]; dateIdx = d ? d.c : -1; }
  // debit / credit columns
  const debIdx = stat.findIndex((s) => /debit|debet|keluar|pengeluaran|withdraw/.test(hname(s.c)));
  const creIdx = stat.findIndex((s) => /kredit|credit|masuk|pemasukan|deposit/.test(hname(s.c)));
  let amtIdx = -1, signMode = 'auto';
  let rows = data;
  if (debIdx >= 0 && creIdx >= 0) {
    // synthesize a NET column = credit − debit (pad short rows so it lands at ncol)
    rows = data.map((r) => {
      const rr = r.slice(); rr.length = ncol;
      const out = parseMoney(r[debIdx]) || 0, inc = parseMoney(r[creIdx]) || 0;
      rr[ncol] = String(inc - out);
      return rr;
    });
    headers.push('⟐ NET (CR−DB)');
    amtIdx = ncol; signMode = 'auto';
  } else {
    // single amount column — prefer header, skip running-balance columns
    let cand = stat.filter((s) => s.c !== dateIdx && s.numF > 0.6 && !/saldo|balance/.test(hname(s.c)));
    const named = cand.find((s) => /amount|jumlah|nominal|mutasi|nilai|value|harga|total/.test(hname(s.c)));
    const pick = named || cand.sort((a, b) => b.numF - a.numF)[0];
    amtIdx = pick ? pick.c : -1;
    // any negatives → signed; otherwise treat the column as spending by default
    let neg = false;
    if (amtIdx >= 0) for (const r of rows) { const v = parseMoney(r[amtIdx]); if (isFinite(v) && v < 0) { neg = true; break; } }
    signMode = neg ? 'auto' : 'spend';
  }
  // description: header match, else longest text column that isn't date/amount
  let descIdx = stat.findIndex((s) => /desc|keterangan|uraian|narasi|memo|note|transaksi|detail|description|berita/.test(hname(s.c)));
  if (descIdx < 0) {
    const t = stat.filter((s) => s.c !== dateIdx && s.c !== amtIdx && s.numF < 0.5).sort((a, b) => b.avgLen - a.avgLen)[0];
    descIdx = t ? t.c : -1;
  }
  return { headers, rows, dateIdx, descIdx, amtIdx, signMode };
}

/* ============================================================
   📥 IMPORT — paste/upload, auto-map, dedupe, preview, commit.
============================================================ */
(function importTool() {
  const ov = document.getElementById('importOverlay');
  if (!ov) return;
  const elText = document.getElementById('importText');
  const elFile = document.getElementById('importFile');
  const elDetect = document.getElementById('importDetect');
  const elHint = document.getElementById('importHint');
  const elMap = document.getElementById('importMap');
  const mapDate = document.getElementById('mapDate'), mapDesc = document.getElementById('mapDesc'),
    mapAmt = document.getElementById('mapAmt'), mapSign = document.getElementById('mapSign');
  const elSummary = document.getElementById('importSummary');
  const elPreview = document.getElementById('importPreview');
  const elCommit = document.getElementById('importCommit');
  let model = null;     // { headers, rows, ... }
  let built = [];       // candidate {tx, dup, valid}

  function open() { ov.hidden = false; }
  function close() { ov.hidden = true; }
  document.getElementById('openImport').addEventListener('click', open);
  document.getElementById('importClose').addEventListener('click', close);

  function hint(msg, kind) { elHint.hidden = false; elHint.className = 'import-hint ' + (kind || ''); elHint.textContent = msg; }
  function fillSel(sel, headers, chosen) {
    sel.innerHTML = headers.map((h, i) => `<option value="${i}">${escapeHtml(h)}</option>`).join('') + '<option value="-1">— none —</option>';
    sel.value = String(chosen);
  }
  function existingKeys() {
    const set = new Set();
    (state.transactions || []).forEach((t) => set.add(dedupKey(t.type, t.amount, txDate(t), t.desc)));
    return set;
  }
  function dedupKey(type, amount, ts, desc) {
    return type + '|' + Number(amount).toFixed(2) + '|' + tsToYmd(ts) + '|' + String(desc || '').toLowerCase().slice(0, 16);
  }
  function build() {
    const di = +mapDate.value, ci = +mapDesc.value, ai = +mapAmt.value, sign = mapSign.value;
    const keys = existingKeys();
    const seen = new Set();
    built = model.rows.map((r) => {
      const amtRaw = parseMoney(r[ai]);
      const desc = ci >= 0 ? (r[ci] || '') : '';
      const ts = di >= 0 ? parseDateLoose(r[di]) : Date.now();
      let type, amount;
      if (sign === 'spend') { type = 'expense'; amount = Math.abs(amtRaw); }
      else if (sign === 'earn') { type = 'income'; amount = Math.abs(amtRaw); }
      else { type = amtRaw < 0 ? 'expense' : 'income'; amount = Math.abs(amtRaw); }
      const valid = isFinite(amount) && amount > 0;
      const date = isFinite(ts) ? ts : Date.now();
      const category = guessCategory(desc, type) || 'other';
      const key = dedupKey(type, amount, date, desc);
      const dup = !valid ? false : (keys.has(key) || seen.has(key));
      if (valid && !dup) seen.add(key);
      return { type, amount, desc, date, category, valid, dup };
    });
    render();
  }
  function render() {
    const ok = built.filter((b) => b.valid && !b.dup).length;
    const dups = built.filter((b) => b.valid && b.dup).length;
    const bad = built.filter((b) => !b.valid).length;
    elSummary.textContent = `${ok} new · ${dups} duplicate${dups !== 1 ? 's' : ''}` + (bad ? ` · ${bad} skipped` : '');
    elPreview.innerHTML = built.slice(0, 80).map((b) => {
      const ci = catInfo(b.type, b.category);
      const flag = !b.valid ? '<span class="imp-flag" title="invalid">⚠</span>' : b.dup ? '<span class="imp-flag" title="duplicate">⊘</span>' : '<span class="imp-flag" title="new">✓</span>';
      const d = isFinite(b.date) ? new Date(b.date) : null;
      const ds = d ? (d.getMonth() + 1) + '/' + d.getDate() : '—';
      return `<div class="imp-row${b.dup || !b.valid ? ' dup' : ''}">
        <span class="imp-date">${ds}</span>
        <span class="imp-cat">${ci.icon}</span>
        <span class="imp-desc">${escapeHtml(b.desc || '—')}</span>
        <span class="imp-amt ${b.type === 'income' ? 'in' : 'out'}">${b.type === 'income' ? '+' : '−'}${fmt(b.amount)}</span>
        ${flag}</div>`;
    }).join('');
    elCommit.textContent = ok ? `IMPORT ${ok} ENTR${ok > 1 ? 'IES' : 'Y'}` : 'NOTHING TO IMPORT';
    elCommit.disabled = !ok;
  }
  function detect() {
    const text = elText.value.trim();
    if (!text) { hint('Paste some CSV rows or choose a file first.', 'err'); elMap.hidden = true; return; }
    const raw = parseCSV(text);
    model = classifyColumns(raw);
    if (!model || model.amtIdx < 0) { hint("Couldn't find an amount column. Check the data and try again.", 'err'); elMap.hidden = true; return; }
    elHint.hidden = true;
    fillSel(mapDate, model.headers, model.dateIdx);
    fillSel(mapDesc, model.headers, model.descIdx);
    fillSel(mapAmt, model.headers, model.amtIdx);
    mapSign.value = model.signMode;
    $('mapWalletRow').hidden = !manyWallets();
    $('mapWallet').innerHTML = state.wallets.map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`).join('');
    $('mapWallet').value = walletOf({ wallet: state.lastWallet });
    elMap.hidden = false;
    build();
  }
  elDetect.addEventListener('click', detect);
  [mapDate, mapDesc, mapAmt, mapSign].forEach((s) => s.addEventListener('change', () => { if (model) build(); }));
  elFile.addEventListener('change', () => {
    const f = elFile.files && elFile.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { elText.value = String(rd.result || ''); detect(); };
    rd.readAsText(f);
    elFile.value = '';   // allow choosing the same file again
  });
  elCommit.addEventListener('click', () => {
    const add = built.filter((b) => b.valid && !b.dup);
    if (!add.length) { sfx.error(); return; }
    add.forEach((b) => { state.transactions.push(makeTx({ ...b, wallet: $('mapWallet').value })); learnCategory(b.desc, b.type, b.category); });
    save(); sfx.coin(); renderAll();
    showToast('📥 IMPORTED ' + add.length + ' ENTR' + (add.length > 1 ? 'IES' : 'Y'));
    close();
    elText.value = ''; elMap.hidden = true; model = null; built = [];
  });
})();

/* ============================================================
   NET WORTH — cash + farm assets − debts, snapshotted over time
   so you can watch the real number trend. Snapshots are taken once
   per day (the latest each day wins).
============================================================ */
function netWorth() {
  const cash = totals().balance;
  const assets = (state.invest || []).reduce((s, h) => s + (Number(h.value) || 0), 0);
  const debts = (state.debts || []).reduce((s, d) => s + Math.max(0, (Number(d.total) || 0) - (Number(d.paid) || 0)), 0);
  return { cash, assets, debts, total: cash + assets - debts };
}
function recordNetWorth() {
  if (!Array.isArray(state.nwHistory)) state.nwHistory = [];
  const v = netWorth().total;
  const key = todayStr();
  const last = state.nwHistory[state.nwHistory.length - 1];
  if (last && last.d === key) {
    if (last.v !== v) last.v = v;           // keep today's point current (no save needed; persists on next save)
  } else {
    state.nwHistory.push({ d: key, v, t: Date.now() });
    if (state.nwHistory.length > 400) state.nwHistory = state.nwHistory.slice(-400);
    save();                                  // a brand-new day's point is worth persisting
  }
}
// Build the net-worth curve. Daily snapshots (nwHistory) only grow one point
// per calendar day, so a fresh user never sees a curve no matter how many
// transactions they log. Reconstruct the trajectory straight from the ledger:
// cash at each dated transaction = opening + running income − expense, plus the
// current assets−debts offset (those have no per-day history, so hold constant).
// This gives a real curve the moment there are ≥2 dated points. Fall back to
// stored snapshots only when the ledger is too thin to draw.
let nwRangeDays = 0;   // 0 = ALL, otherwise trailing window (7 / 30 days) for the chart
// keep only the points inside the selected trailing window (the synthetic
// '__open' anchor has no date, so it's dropped whenever a window is active)
function clampSeriesToRange(series) {
  if (!nwRangeDays) return series;
  const cutoff = Date.now() - nwRangeDays * 86400000;
  const inRange = series.filter((p) => p.d !== '__open' && new Date(p.d + 'T00:00').getTime() >= cutoff);
  return inRange.length >= 2 ? inRange : series;   // too sparse for the window → show everything
}
function netWorthSeries() {
  const txs = (state.transactions || []).slice().sort((a, b) => txDate(a) - txDate(b));
  if (txs.length >= 2) {
    const nw = netWorth();
    const offset = nw.assets - nw.debts;          // vertical shift; trend is in the cash flow
    let running = openingTotal();
    const byDay = new Map();
    byDay.set('__open', running);                  // anchor: balance before the first entry
    txs.forEach((t) => {
      running += (t.type === 'income' ? t.amount : -t.amount);
      byDay.set(tsToYmd(txDate(t)), running);       // last running balance for that day wins
    });
    const series = [];
    byDay.forEach((cash, d) => series.push({ d, v: cash + offset }));
    return series;
  }
  return (state.nwHistory || []).map((p) => ({ d: p.d, v: p.v }));
}
function drawNetWorthSpark(hist) {
  const cv = document.getElementById('nwSpark');
  if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = cv.clientWidth || 600, H = 120;
  cv.width = W * dpr; cv.height = H * dpr;
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  const pts = hist.map((p) => p.v);
  if (pts.length < 2) return;
  let lo = Math.min.apply(null, pts), hi = Math.max.apply(null, pts);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = 6, plotH = H - pad * 2;
  const xy = (i) => ({ x: (i / (pts.length - 1)) * W, y: pad + plotH - ((pts[i] - lo) / (hi - lo)) * plotH });
  // zero baseline if it falls inside the range
  if (lo < 0 && hi > 0) {
    const yz = pad + plotH - ((0 - lo) / (hi - lo)) * plotH;
    c.strokeStyle = 'rgba(255,255,255,.15)'; c.setLineDash([3, 3]); c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, yz); c.lineTo(W, yz); c.stroke(); c.setLineDash([]);
  }
  const up = pts[pts.length - 1] >= pts[0];
  // area fill
  c.beginPath();
  for (let i = 0; i < pts.length; i++) { const p = xy(i); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
  const lastP = xy(pts.length - 1), firstP = xy(0);
  c.lineTo(lastP.x, H); c.lineTo(firstP.x, H); c.closePath();
  c.fillStyle = up ? 'rgba(95,230,168,.14)' : 'rgba(255,111,145,.14)';
  c.fill();
  // line
  c.strokeStyle = up ? '#5fe6a8' : '#ff6f8c'; c.lineWidth = 2; c.beginPath();
  for (let i = 0; i < pts.length; i++) { const p = xy(i); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
  c.stroke();
  // last dot
  c.fillStyle = up ? '#5fe6a8' : '#ff6f8c';
  c.beginPath(); c.arc(lastP.x, lastP.y, 2.5, 0, Math.PI * 2); c.fill();
}
function renderNetWorth() {
  const host = document.getElementById('networthPanel');
  if (!host) return;
  recordNetWorth();
  const nw = netWorth();
  const totalEl = document.getElementById('nwTotal');
  totalEl.textContent = fmt(nw.total);
  totalEl.className = 'nw-tg-total' + (nw.total < 0 ? ' neg' : '');
  // compact one-line breakdown caption under the chart (graph is the star now)
  const seg = (ico, val, cls) => `<span class="nw-seg ${cls}">${ico} ${fmt(val)}</span>`;
  document.getElementById('nwBreakdown').innerHTML =
    seg('💵', nw.cash, nw.cash >= 0 ? 'pos' : 'neg') +
    seg('🌾', nw.assets, 'pos') +
    seg('🐉', nw.debts, nw.debts > 0 ? 'neg' : '');
  const full = netWorthSeries();
  const hist = clampSeriesToRange(full);
  // hide the range switch until there's enough history for windows to matter
  const rangeBox = document.getElementById('nwRange');
  if (rangeBox) rangeBox.style.display = full.length >= 3 ? '' : 'none';
  const spark = document.getElementById('nwSpark');
  const foot = document.getElementById('nwFoot');
  if (hist.length >= 2) {
    if (spark) spark.hidden = false;
    drawNetWorthSpark(hist);
    foot.hidden = true;            // trend insight now lives in the Oracle
  } else {
    if (spark) spark.hidden = true;   // nothing to chart yet — don't leave an empty box
    foot.hidden = false;
    foot.textContent = 'The graph builds as you log.';
  }
}

/* ============================================================
   SPENDING HEATMAP — a GitHub-style calendar of daily expense
   intensity, so spending patterns (paydays, weekends) pop out.
============================================================ */
function renderHeatmap() {
  const panel = document.getElementById('heatmapPanel');
  if (!panel) return;
  // daily expense totals
  const spend = {};
  let days = 0;
  (state.transactions || []).forEach((t) => {
    if (t.type !== 'expense') return;
    const d = new Date(txDate(t));
    const k = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    if (!spend[k]) days += 1;
    spend[k] = (spend[k] || 0) + t.amount;
  });
  if (days < 3) { panel.hidden = true; return; }   // too sparse to be a "map"
  panel.hidden = false;

  const weeks = 18;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setDate(start.getDate() - ((weeks - 1) * 7 + today.getDay()));   // Sunday of the earliest week
  let max = 0;
  Object.keys(spend).forEach((k) => { if (spend[k] > max) max = spend[k]; });
  const key = (dt) => dt.getFullYear() + '-' + dt.getMonth() + '-' + dt.getDate();
  const lvl = (v) => { if (!v) return 0; const r = v / max; return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1; };

  // month labels aligned to week columns
  let months = '';
  const seen = {};
  for (let w = 0; w < weeks; w++) {
    const col = new Date(start); col.setDate(col.getDate() + w * 7);
    let lab = '';
    if (col.getDate() <= 7 && !seen[col.getFullYear() + '-' + col.getMonth()]) { lab = MONTHS[col.getMonth()].slice(0, 3); seen[col.getFullYear() + '-' + col.getMonth()] = 1; }
    months += `<span class="hm-month">${lab}</span>`;
  }
  // cells, row-major: 7 weekday rows × weeks columns
  let cells = '', peakV = 0, peakD = null;
  for (let d = 0; d < 7; d++) {
    for (let w = 0; w < weeks; w++) {
      const cell = new Date(start); cell.setDate(cell.getDate() + w * 7 + d);
      if (cell > today) { cells += '<span class="hm-cell empty"></span>'; continue; }
      const v = spend[key(cell)] || 0;
      if (v > peakV) { peakV = v; peakD = new Date(cell); }
      const lab = dShort(cell);
      cells += `<span class="hm-cell l${lvl(v)}" title="${lab}: ${v ? fmt(v) : 'no spend'}"></span>`;
    }
  }
  document.getElementById('hmMonths').innerHTML = months;
  document.getElementById('hmGrid').innerHTML = cells;
  const peakEl = document.getElementById('hmPeak');
  if (peakEl) peakEl.textContent = peakD ? '🔥 ' + peakD.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' · ' + fmt(peakV) : '';
}

/* ---------------- SIDE QUESTS (challenges) ---------------- */
const CHALLENGES = [
  { id: 'first',    icon: '🐣', name: 'FIRST STEPS',     desc: 'Log your first entry',     check: () => ({ cur: Math.min(state.transactions.length, 1), goal: 1 }) },
  { id: 'five',     icon: '📜', name: 'GETTING STARTED', desc: 'Log 5 entries',            check: () => ({ cur: Math.min(state.transactions.length, 5), goal: 5 }) },
  { id: 'log25',    icon: '📚', name: 'BOOKKEEPER',      desc: 'Log 25 entries',           check: () => ({ cur: Math.min(state.transactions.length, 25), goal: 25 }) },
  { id: 'budget',   icon: '🛡️', name: 'BUDGET KEEPER',   desc: 'Set a monthly budget',     check: () => ({ cur: state.budget ? 1 : 0, goal: 1 }) },
  { id: 'minib',    icon: '👾', name: 'BOSS HUNTER',     desc: 'Set a category limit',     check: () => ({ cur: Object.keys(state.catBudgets || {}).length ? 1 : 0, goal: 1 }) },
  { id: 'goalset',  icon: '🗺️', name: 'DREAMER',         desc: 'Set a savings quest',      check: () => ({ cur: state.goal ? 1 : 0, goal: 1 }) },
  { id: 'diverse',  icon: '🎨', name: 'DIVERSIFIER',     desc: 'Spend in 3 categories',    check: () => ({ cur: Math.min(new Set(state.transactions.filter((t) => t.type === 'expense').map((t) => t.category)).size, 3), goal: 3 }) },
  { id: 'diverse5', icon: '🌈', name: 'WELL-ROUNDED',    desc: 'Spend in 5 categories',    check: () => ({ cur: Math.min(new Set(state.transactions.filter((t) => t.type === 'expense').map((t) => t.category)).size, 5), goal: 5 }) },
  { id: 'months3',  icon: '🗓️', name: 'CONSISTENT',      desc: 'Track across 3 months',    check: () => ({ cur: Math.min(distinctMonths(), 3), goal: 3 }) },
  { id: 'saver20',  icon: '📈', name: 'DISCIPLINED',     desc: 'Reach a 20% savings rate', check: () => { const { income, expense } = totals(); const r = income > 0 ? (income - expense) / income : 0; return { cur: clamp(Math.round(r * 100), 0, 20), goal: 20 }; } },
  { id: 'earn1m',   icon: '💰', name: 'BIG EARNER',      get desc() { return 'Earn ' + goalLabel(10) + ' total'; }, check: () => ({ cur: Math.min(totals().income, goalAmt(10)), goal: goalAmt(10) }) },
  { id: 'save5',    icon: '🥚', name: 'NEST EGG',        get desc() { return 'Reach a ' + goalLabel(5) + ' balance'; }, check: () => ({ cur: clamp(totals().balance, 0, goalAmt(5)), goal: goalAmt(5) }) },
  { id: 'streak3',  icon: '🔥', name: 'ON A ROLL',       desc: '3-month budget streak',    check: () => ({ cur: Math.min(streakMonths(), 3), goal: 3 }) },
  { id: 'chest7',   icon: '🎁', name: 'DAILY HABIT',     desc: '7-day chest streak',       check: () => ({ cur: Math.min(state.chestStreak || 0, 7), goal: 7 }) },
  { id: 'wealth50', icon: '👑', name: 'WEALTHY',         get desc() { return 'Reach a ' + goalLabel(50) + ' balance'; }, check: () => ({ cur: clamp(totals().balance, 0, goalAmt(50)), goal: goalAmt(50) }) },
  { id: 'quest',    icon: '⭐', name: 'DREAM ACHIEVED',  desc: 'Complete a savings quest', check: () => ({ cur: (state.goal && totals().balance >= state.goal.target) ? 1 : 0, goal: 1 }) },
];

function renderQuests() {
  els.questList.innerHTML = '';
  const won = [];
  CHALLENGES.forEach((c) => {
    const { cur, goal } = c.check();
    const done = cur >= goal;
    const pct = Math.min(100, Math.round((cur / goal) * 100));
    const row = document.createElement('div');
    row.className = 'quest-item' + (done ? ' done' : '');
    row.innerHTML = `
      <span class="q-ico">${done ? '✅' : c.icon}</span>
      <span class="q-body">
        <span class="q-name">${c.name}</span>
        <span class="q-desc">${c.desc}</span>
        <span class="q-track"><span class="q-fill" style="width:${barW(pct)}"></span></span>
      </span>
      <span class="q-status">${done ? 'DONE' : pct + '%'}</span>`;
    els.questList.appendChild(row);

    // record completion; celebrate only for quests finished during this session
    if (done && !state.questsDone.includes(c.id)) {
      state.questsDone.push(c.id);
      save();
      if (appReady) won.push(c.name);
    }
  });
  if (won.length) {          // several at once share one message
    sfx.victory();
    showToast(won.length > 1 ? '🗺️ ' + won.length + ' QUESTS COMPLETE!' : '🗺️ QUEST COMPLETE: ' + won[0] + '!', true);
    gainXp(40 * won.length);
  }

  // guild banner progress
  const doneCount = CHALLENGES.filter((c) => { const { cur, goal } = c.check(); return cur >= goal; }).length;
  els.questProgress.textContent = doneCount + ' / ' + CHALLENGES.length + ' DEEDS';
  els.deedsCount.textContent = doneCount + ' / ' + CHALLENGES.length;
}

/* show/hide the deeds list inside the quest board */
function toggleDeeds() {
  const opening = els.questList.hidden;
  els.questList.hidden = !opening;
  els.deedsToggle.classList.toggle('open', opening);
  if (opening) beep([523, 659], 0.06, 'triangle', 0.04); else sfx.click();
}

/* quest board open/close with a little guild-horn flourish */
function toggleQuestBoard() {
  const opening = els.questScroll.hidden;
  els.questScroll.hidden = !opening;
  els.questToggle.classList.toggle('open', opening);
  if (opening) beep([523, 659, 784], 0.07, 'triangle', 0.04); // unroll fanfare
  else sfx.click();
}

/* the guild: collapsible party panel (matches the Vault/Options style) */
function toggleGuild() {
  const opening = els.guildScroll.hidden;
  els.guildScroll.hidden = !opening;
  els.guildToggle.classList.toggle('open', opening);
  if (opening) beep([392, 523, 659], 0.07, 'triangle', 0.04); // party-up fanfare
  else sfx.click();
}

/* the vault: heavy door over the skins + audio settings */
function toggleVault() {
  const opening = els.vaultScroll.hidden;
  els.vaultScroll.hidden = !opening;
  els.vaultToggle.classList.toggle('open', opening);
  els.vaultDial.textContent = opening ? '🔓' : '🔒';
  if (opening) beep([98, 131, 196], 0.07, 'square', 0.05); // tumbler clunk
  else sfx.click();
}

let oracleIdx = 0;
let typeTimer = null;
let typingFull = '';                 // full text of the tip currently being typed (for tap-to-skip)
function typeBlip() { if (audioCtx && audioCtx.state === 'running') beep([1180], 0.012, 'square', 0.013); }
function typewrite(el, text) {
  if (typeTimer) { clearInterval(typeTimer); typeTimer = null; }
  typingFull = text;
  els.oracleMore.hidden = true;      // hide the continue arrow while typing
  el.textContent = '';
  let i = 0;
  typeTimer = setInterval(() => {
    el.textContent = text.slice(0, i + 1);
    if (text[i] && text[i] !== ' ' && i % 2 === 0) typeBlip(); // soft RPG-textbox blip
    i += 1;
    if (i >= text.length) { clearInterval(typeTimer); typeTimer = null; els.oracleMore.hidden = false; }
  }, 26);
}
function currentTip() {
  const list = oracleTips();
  if (oracleIdx >= list.length) oracleIdx = 0;
  return list[oracleIdx] || '';
}
function renderOracle() {            // instant update from renderAll — don't interrupt active typing
  if (typeTimer) return;
  els.oracleText.textContent = currentTip();
  els.oracleMore.hidden = false;
}
function typeOracle() { typewrite(els.oracleText, currentTip()); } // animated (tap / first load)

/* tap the dialogue: skip the typing if mid-sentence, otherwise next insight */
function oracleTap() {
  if (typeTimer) {                   // skip — reveal the full line instantly
    clearInterval(typeTimer); typeTimer = null;
    els.oracleText.textContent = typingFull;
    els.oracleMore.hidden = false;
    sfx.click();
  } else {
    oracleIdx += 1;
    sfx.click();
    typeOracle();
  }
}

/* ---------------- DAILY CHEST ---------------- */
const todayStr = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD (local)
const chestAvailable = () => state.lastChest !== todayStr();
const CHEST_REWARDS = [
  'Automate your savings.',
  'Small daily habits beat big rare efforts.',
  'Track every expense for one week.',
  'Pay yourself first, then spend the rest.',
];
function renderChest() {
  const avail = chestAvailable();
  els.chestBtn.classList.toggle('ready', avail);
  els.chestBtn.disabled = !avail;
  els.chestStreak.textContent = state.chestStreak > 0 ? 'DAY ' + state.chestStreak + ' STREAK 🔥' : 'NO STREAK';
  els.chestSay.textContent = avail ? 'TAP TO OPEN' : 'NEXT ONE TOMORROW';
}
function openChest() {
  if (!chestAvailable()) { sfx.error(); return; }
  const yest = new Date(); yest.setDate(yest.getDate() - 1);
  state.chestStreak = (state.lastChest === yest.toLocaleDateString('en-CA')) ? state.chestStreak + 1 : 1;
  state.lastChest = todayStr();
  save();
  sfx.victory();
  coinRain(12);
  showToast('🎁 ' + CHEST_REWARDS[Math.floor(Math.random() * CHEST_REWARDS.length)]);
  renderChest();
  gainXp(25);   // +25 XP for showing up daily
}

/* ---------------- UNLOCKABLE THEMES ---------------- */
// Each theme unlocks by level (lv), by balance (bal, see MILESTONE) or by a rule (req). How to unlock one is kept secret in the app.
const THEMES = [
  { id: 'default', name: 'CLASSIC',  lv: 1, sw: ['#0b0b1f', '#ffd23f'] },
  { id: 'gameboy', name: 'HANDHELD', bal: 50,  sw: ['#0f2e10', '#c3e02e'] },
  { id: 'snes',    name: '16-BIT',   bal: 75,  sw: ['#120d24', '#c4a0ff'] },
  { id: 'arcade',  name: 'ARCADE',   bal: 100, sw: ['#05050c', '#ff5cd6'] },
  { id: 'mario',   name: 'FANTASY',  bal: 125, sw: ['#1c1030', '#62d6ca'] },
  { id: 'undersea', name: 'UNDERSEA', bal: 150, sw: ['#04202f', '#4fe0d2'] },
  { id: 'midas',   name: 'MIDAS',    req: () => state.questsDone.length >= CHALLENGES.length, sw: ['#0a0712', '#ffd54a'] },
];
function themeUnlocked(t) {
  if (t.bal) return totals().balance >= goalAmt(t.bal);
  if (t.req) return t.req();
  return levelFor(totalXp()) >= (t.lv || 1);
}
function applyTheme(id) {
  const skin = THEMES.find((t) => t.id === id) || THEMES[0];
  // on <html> too: the page's own background and the scrollbar live up there
  document.body.dataset.theme = document.documentElement.dataset.theme = skin.id;
  const bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.content = skin.sw[0];
}
// when the player picks a skin that has its own theme song, switch the jukebox
// to it — but only if music is already playing, so we never start audio uninvited
function playSkinTrack(id) {
  if (!state.musicOn) return;
  const i = TRACKS.findIndex((t) => t.skin === id);
  if (i < 0 || i === state.musicTrack) return;
  state.musicTrack = i; save(); setMusicLabel();
  syncMusic();
  showToast('♫ ' + TRACKS[i].name + ' THEME');
}
function renderThemes() {
  els.themeGrid.innerHTML = '';
  THEMES.forEach((t) => {
    const unlocked = themeUnlocked(t);
    // celebrate the moment a skin unlocks (but not silently on first load)
    if (unlocked && !state.themesSeen.includes(t.id)) {
      state.themesSeen.push(t.id);
      save();
      if (appReady) { coinRain(32); sfx.victory(); showToast('🎨 NEW SKIN UNLOCKED: ' + t.name + '!', true); }
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-btn' + (state.theme === t.id ? ' active' : '') + (unlocked ? '' : ' locked');
    const world = (ZONES.find((z) => z.skin === t.id) || ZONES[0]).id;
    btn.innerHTML = `<img src="${scene.thumb(world)}" alt=""><span class="theme-name">${t.name}</span><span class="lock">${state.theme === t.id ? '✓ ON' : unlocked ? 'WEAR' : '🔒 LOCKED'}</span>`;
    if (state.theme === t.id) btn.setAttribute('aria-current', 'true');
    if (unlocked) {
      btn.addEventListener('click', () => {
        state.theme = t.id; save(); applyTheme(t.id); sfx.click(); renderThemes();
        renderZone();          // skin, zone, and music all move together
        showToast('🎨 SKIN: ' + t.name);
        playSkinTrack(t.id);
      });
    } else {
      btn.addEventListener('click', () => { sfx.error(); showToast('🔒 ' + t.name + ' IS LOCKED'); });
    }
    els.themeGrid.appendChild(btn);
  });
}

/* ============================================================
   WORLD ZONES — your net worth is a journey across biomes,
   and reaching THE COSMOS (the full starfield) is the endgame.
============================================================ */
// Each zone is paired with a skin, so reaching a milestone unlocks a skin,
// its zone, and its music together (see THEMES + TRACKS). The balance-gated
// zones run City -> ... -> Whisper Woods; THE COSMOS is the endgame, earned
// by completing every deed (the same condition as the secret MIDAS skin).
const ZONES = [
  { id: 'city',   name: 'NEON CITY',     icon: '🏙️', min: 0,         skin: 'default' },
  { id: 'meadow', name: 'GREEN MEADOW',  icon: '🌱', min: 50000000,  skin: 'gameboy' },
  { id: 'cave',   name: 'CRYSTAL CAVE',  icon: '💎', min: 75000000,  skin: 'snes' },
  { id: 'peak',   name: 'FROZEN PEAK',   icon: '🏔️', min: 100000000, skin: 'arcade' },
  { id: 'desert', name: 'GOLDEN DUNES',  icon: '🏜️', min: 125000000, skin: 'mario' },
  { id: 'undersea', name: 'KRAKEN DEEP', icon: '🐙', min: 150000000, skin: 'undersea' },
  { id: 'cosmos', name: 'THE COSMOS',    icon: '🌌', allDeeds: true,  skin: 'midas' },
];
// how brightly the starfield burns in each zone — dim in the city, blazing in space
// how much of the real time of day reaches each world; no sun or moon where it is 0
const ZONE_SKY = { city: 1, meadow: 0.25, peak: 0.55, desert: 0, cave: 0, undersea: 0, cosmos: 0 };
const ZONE_STAR = { city: 0.12, meadow: 0.22, cave: 0.38, peak: 0.52, desert: 0.68, undersea: 0.4, cosmos: 1.5 };
function renderZone() {
  // your ACTIVE SKIN decides which realm you stand in — skin, zone, and music
  // all switch together when you pick a skin in the Vault. Drives the
  // biome background + starfield brightness via data-zone (no header UI).
  const z = ZONES.find((zz) => zz.skin === state.theme) || ZONES[0];
  document.documentElement.dataset.zone = z.id;
  scene.paint();
  // arm the zone cross-fade only AFTER the first paint, so the initial biome
  // background snaps into place instead of animating in (the "flying" skyline)
  if (!renderZone._armed) {
    renderZone._armed = true;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document.documentElement.classList.add('zones-ready');
    }));
  }
}

/* ============================================================
   WEEKLY BOUNTIES — three rotating challenges that reset every
   week, computed live from this week's entries.
============================================================ */
// Monday-anchored week so bounties reset on a clean weekly boundary
function weekStart(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // back up to Monday
  return x;
}
const weekKey = () => tsToYmd(weekStart().getTime());
function weekTx() {
  const s = weekStart().getTime(), e = s + 7 * 86400000;
  return state.transactions.filter((t) => { const d = txDate(t); return d >= s && d < e; });
}
const BOUNTIES = [
  { id: 'b_log5',  icon: '📝', name: 'BUSY WEEK',    desc: 'Log 5 entries this week',   prog: () => ({ cur: Math.min(weekTx().length, 5), goal: 5 }) },
  { id: 'b_log10', icon: '📚', name: 'GRINDER',      desc: 'Log 10 entries this week',  prog: () => ({ cur: Math.min(weekTx().length, 10), goal: 10 }) },
  { id: 'b_inc',   icon: '💰', name: 'PAYDAY',       desc: 'Log income this week',      prog: () => ({ cur: weekTx().some((t) => t.type === 'income') ? 1 : 0, goal: 1 }) },
  { id: 'b_days3', icon: '📅', name: 'STEADY HAND',  desc: 'Log on 3 separate days',    prog: () => ({ cur: Math.min(new Set(weekTx().map((t) => tsToYmd(txDate(t)))).size, 3), goal: 3 }) },
  { id: 'b_cat3',  icon: '🎨', name: 'EXPLORER',     desc: 'Spend in 3 categories',     prog: () => ({ cur: Math.min(new Set(weekTx().filter((t) => t.type === 'expense').map((t) => t.category)).size, 3), goal: 3 }) },
  { id: 'b_save',  icon: '📈', name: 'IN THE GREEN', desc: 'Earn more than you spend',  prog: () => { let i = 0, e = 0; weekTx().forEach((t) => t.type === 'income' ? i += t.amount : e += t.amount); return { cur: (i > e && i > 0) ? 1 : 0, goal: 1 }; } },
  { id: 'b_chest', icon: '🎁', name: 'LOOT HOUND',   desc: 'Open the daily chest',      prog: () => { const s = weekStart().getTime(), e = s + 7 * 86400000, lc = state.lastChest ? ymdToTs(state.lastChest) : 0; return { cur: (lc >= s && lc < e) ? 1 : 0, goal: 1 }; } },
  { id: 'b_big',   icon: '⭐', name: 'BIG MOVE',     get desc() { return 'Log an entry of ' + goalLabel(1) + ' or more'; }, prog: () => ({ cur: weekTx().some((t) => t.amount >= goalAmt(1)) ? 1 : 0, goal: 1 }) },
];
// deterministically pick 3 bounties for the current week (seeded shuffle so the
// set is stable all week and rotates from week to week)
function weekBounties() {
  const wk = weekKey();
  let seed = 0; for (let i = 0; i < wk.length; i++) seed = (seed * 31 + wk.charCodeAt(i)) >>> 0;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const idx = BOUNTIES.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, 3).map((i) => BOUNTIES[i]);
}
function ensureBountyWeek() {
  const wk = weekKey();
  if (!state.bounties || state.bounties.week !== wk) { state.bounties = { week: wk, done: [] }; save(); }
}
function renderBounties() {
  ensureBountyWeek();
  const picks = weekBounties();
  els.bountyList.innerHTML = '';
  let doneCount = 0;
  const won = [];
  picks.forEach((b) => {
    const { cur, goal } = b.prog();
    const done = cur >= goal;
    const pct = Math.min(100, Math.round((cur / goal) * 100));
    if (done) {
      doneCount++;
      if (!state.bounties.done.includes(b.id)) {
        state.bounties.done.push(b.id); save();
        if (appReady) won.push(b.name);
      }
    }
    const row = document.createElement('div');
    row.className = 'bounty-item' + (done ? ' done' : '');
    row.innerHTML = `
      <span class="bn-ico">${done ? '✅' : b.icon}</span>
      <span class="bn-body">
        <span class="bn-name">${b.name}</span>
        <span class="bn-desc">${b.desc}</span>
        <span class="bn-track"><span class="bn-fill" style="width:${barW(pct)}"></span></span>
      </span>
      <span class="bn-status">${done ? 'DONE' : pct + '%'}</span>`;
    els.bountyList.appendChild(row);
  });
  // countdown to the next Monday reset
  const days = Math.max(1, Math.ceil((weekStart().getTime() + 7 * 86400000 - Date.now()) / 86400000));
  els.bountyReset.textContent = 'RESETS IN ' + days + 'D';
  // all cleared → reward + weekly streak (celebrated once per week)
  if (doneCount >= picks.length) {
    els.bountyReward.textContent = '🏆 ALL CLEARED';
    els.bountyReward.classList.add('claimed');
    if (state.bountyClaimed !== state.bounties.week) {
      state.bountyClaimed = state.bounties.week;
      state.bountyStreak = (state.bountyStreak || 0) + 1; save();
      if (appReady) { coinRain(24); sfx.victory(); showToast('🏆 ALL BOUNTIES DONE! WEEK ' + state.bountyStreak, true); gainXp(100 + 20 * won.length); won.length = 0; }
    }
  } else {
    els.bountyReward.textContent = doneCount + ' / ' + picks.length + ' CLEARED';
    els.bountyReward.classList.remove('claimed');
  }
  if (won.length) {
    sfx.victory();
    showToast('⚔ BOUNTY DONE: ' + won.join(', ') + '!', true);
    gainXp(20 * won.length);
  }
}

/* ============================================================
   COMBO — logging entries in quick succession: rising blips, and a
   message at every fifth. Session-only (not saved).
============================================================ */
const combo = { count: 0, timer: null };
const COMBO_WINDOW = 9000; // ms before the chain breaks
function bumpCombo() {
  combo.count += 1;
  clearTimeout(combo.timer);
  combo.timer = setTimeout(endCombo, COMBO_WINDOW);
  const c = combo.count;
  if (c >= 2) {
    if (state.soundOn) { try { beep([300 + Math.min(c, 14) * 70], 0.05, 'square', 0.045); } catch (e) {} }
    if (c % 5 === 0) showToast('🔥 COMBO ×' + c, true);
  }
}
function endCombo() { combo.count = 0; }
/* ============================================================
   BUDGET-DRIVEN WEATHER — the sky reacts to your Budget Boss:
   clear when healthy, clouding over as you near the limit, rain
   in the danger zone, and a storm once you blow the budget.
============================================================ */
function weatherMode() {
  // rain/storm weather is a Classic-skin (NEON CITY) effect only — other skins
  // keep their own ambient (snow, fish, motes) with no rain
  if (document.documentElement.dataset.zone !== 'city') return 'clear';
  if (!state.budget) return 'clear';
  const spent = monthSpend();
  if (spent > state.budget) return 'storm';
  const remain = 1 - spent / state.budget;
  if (remain <= 0.2) return 'rain';
  if (remain <= 0.5) return 'cloud';
  return 'clear';
}
function renderWeather() { document.documentElement.dataset.weather = weatherMode(); }

/* ---------------- COIN RAIN + CHEAT CODE ---------------- */
function coinRain(n = 24) {
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'coin-rain';
    c.textContent = '🪙';
    c.style.left = (Math.random() * 100) + 'vw';
    c.style.fontSize = (16 + Math.random() * 18) + 'px';
    c.style.animationDuration = (1.6 + Math.random() * 1.6) + 's';
    c.style.animationDelay = (Math.random() * 0.6) + 's';
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 3800);
  }
}
// floating "+N XP" pop near the XP bar — a visible reward for an action
function floatXp(amount) {
  if (!appReady || !(amount > 0)) return;
  const row = document.querySelector('.xp-row');
  if (!row) return;
  const pop = document.createElement('span');
  pop.className = 'xp-pop';
  pop.textContent = '+' + amount + ' XP';
  row.appendChild(pop);
  setTimeout(() => pop.remove(), 1200);
}
// 🍄 power-up burst on level-up — the classic 8-bit "you grew" beat
function levelUpPop() {
  const row = document.querySelector('.xp-row');
  if (!row) return;
  const pop = document.createElement('span');
  pop.className = 'lvlup-pop';
  pop.textContent = '🍄';
  row.appendChild(pop);
  setTimeout(() => pop.remove(), 1100);
}
// coins fly from the form area up into the balance card (on income)
function flyCoinsTo(el, n = 6) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const tx = r.left + r.width / 2, ty = r.top + r.height / 2;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'fly-coin';
    c.textContent = '🪙';
    const sx = window.innerWidth / 2 + (Math.random() * 90 - 45);
    const sy = window.innerHeight - 70 + (Math.random() * 30 - 15);
    c.style.left = sx + 'px';
    c.style.top = sy + 'px';
    document.body.appendChild(c);
    const delay = i * 55;
    setTimeout(() => { c.style.transform = `translate(${tx - sx}px,${ty - sy}px) scale(0.4)`; c.style.opacity = '0'; }, 20 + delay);
    setTimeout(() => c.remove(), 760 + delay);
  }
}
function activateCheat() {
  state.rainbow = !state.rainbow;
  save();
  document.body.classList.toggle('rainbow', state.rainbow);
  if (state.rainbow) { coinRain(44); sfx.victory(); showToast('🌈 CHEAT ACTIVATED — RAINBOW MODE!'); }
  else { sfx.click(); showToast('RAINBOW MODE OFF'); }
}

/* ---------------- RANDOM ENCOUNTERS ---------------- */
const ENCOUNTERS = [
  '🪙 LUCKY COIN!',
  '✨ SHOOTING STAR!',
  '📦 MYSTERY CRATE!',
];
function maybeEncounter() {
  if (Math.random() > 0.05) return; // now and then, and only into a quiet moment
  setTimeout(() => {
    if (!msgs.now && !undo && els.sheet.hidden) showToast(ENCOUNTERS[Math.floor(Math.random() * ENCOUNTERS.length)]);
  }, 3500);
}

/* ============================================================
   RECURRING TRANSACTIONS (AUTO-PILOT) — templates that auto-log
   themselves on a weekly / monthly schedule, catching up on boot.
============================================================ */
// advance a timestamp by one period; monthly clamps to the month's last day
// (e.g. Jan 31 -> Feb 28). `anchor` is the rule's own day of the month, so a
// "31st" rule goes back to the 31st after a short month
function addPeriod(ts, freq, anchor) {
  const d = new Date(ts);
  if (freq === 'weekly') { d.setDate(d.getDate() + 7); return d.getTime(); }
  const day = anchor || d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + 1);
  const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, dim));
  return d.getTime();
}
const freqLabel = (f) => (f === 'weekly' ? 'WEEKLY' : 'MONTHLY');
// log any recurring entries whose next-due date has arrived. Returns how many
// were added. A guard caps catch-up so a long-dormant rule can't loop forever.
function runRecurring() {
  const list = state.recurring || [];
  if (!list.length) return 0;
  const end = new Date(); end.setHours(23, 59, 59, 999);
  const cap = end.getTime();
  let added = 0;
  list.forEach((r) => {
    let guard = 0;
    while (r.nextDue <= cap && guard < 240) {
      state.transactions.push({
        id: newId(), date: r.nextDue, type: r.type,
        desc: r.desc, amount: r.amount, category: r.category, auto: true,
        owner: (r.owner === 'p2' ? 'p2' : 'p1'), wallet: r.wallet,
      });
      r.lastRun = r.nextDue;
      r.nextDue = addPeriod(r.nextDue, r.freq, r.day);
      added += 1; guard += 1;
    }
  });
  if (added) save();
  return added;
}
function renderRecurring() {
  if (!els.recurList) return;
  const list = state.recurring || [];
  // the panel only appears once there's at least one rule
  if (els.recurInline) els.recurInline.hidden = list.length === 0;
  if (els.recurSub) els.recurSub.textContent = list.length ? ' · ' + list.length + ' ACTIVE' : '';
  els.recurList.innerHTML = '';
  list.slice().sort((a, b) => a.nextDue - b.nextDue).forEach((r) => {
    const next = new Date(r.nextDue).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const row = document.createElement('div');
    row.className = 'recur-row';
    row.innerHTML = `
      <span class="rc-ico">${r.freq === 'weekly' ? '📅' : '🗓️'}</span>
      <span class="rc-body">
        <span class="rc-name">${escapeHtml(r.desc)}</span>
        <span class="rc-meta">${freqLabel(r.freq)} ▸ ${next}</span>
      </span>
      <span class="rc-amt ${r.type}">${r.type === 'income' ? '+' : '-'}${fmt(r.amount).replace('-', '')}</span>
      <button class="rc-del" title="Stop repeating" data-id="${r.id}">✕</button>`;
    els.recurList.appendChild(row);
  });
  renderHorizon();
}

// Forward-looking projection: walk every recurring rule out 30 days, sort the
// occurrences by date, and show the running balance AFTER each one — so a dip
// ("⚡ Rent in 4 days → Rp200k left") is concrete instead of a vague Oracle line.
function renderHorizon() {
  const box = document.getElementById('horizonList');
  if (!box) return;
  const now = Date.now(), day = 86400000, cap = now + 30 * day;
  const events = [];
  (state.recurring || []).forEach((r) => {
    let due = r.nextDue, guard = 0;
    while (due && due <= cap && guard < 60) {
      if (due >= now) events.push({ due, type: r.type, amount: r.amount, desc: r.desc });
      due = addPeriod(due, r.freq, r.day); guard += 1;
    }
  });
  if (!events.length) { box.hidden = true; box.innerHTML = ''; return; }
  // fold away with the rest of the panel when the "ON REPEAT" head is collapsed
  if (els.recurInline && els.recurInline.classList.contains('collapsed')) { box.hidden = true; return; }
  events.sort((a, b) => a.due - b.due);
  let bal = totals().balance;
  let html = '<div class="horizon-head">📅 ON THE HORIZON · 30 DAYS</div>';
  events.slice(0, 8).forEach((e) => {
    bal += (e.type === 'income' ? e.amount : -e.amount);
    const days = Math.max(0, Math.round((e.due - now) / day));
    const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + 'd';
    const low = bal < 0;
    html += `<div class="horizon-row${low ? ' danger' : ''}">
      <span class="hz-ico">${e.type === 'income' ? '💰' : '⚡'}</span>
      <span class="hz-body"><span class="hz-name">${escapeHtml(e.desc)}</span><span class="hz-when">${when}</span></span>
      <span class="hz-amt ${e.type}">${e.type === 'income' ? '+' : '−'}${fmt(e.amount).replace('-', '')}</span>
      <span class="hz-bal${low ? ' neg' : ''}">${fmt(Math.round(bal))}</span>
    </div>`;
  });
  box.innerHTML = html;
  box.hidden = false;
}
function removeRecurring(id) {
  state.recurring = (state.recurring || []).filter((r) => r.id !== Number(id));
  save(); sfx.delete(); renderRecurring();
  showToast('🔁 RECURRING RULE STOPPED');
}

/* ============================================================
   BACKUP LINE — a quiet line on HOME once entries have gone two
   weeks without a backup file. It stays until one is made.
============================================================ */
const BACKUP_DAYS = 14, NEW_DAYS = 3;
function renderBackupLine() {
  const now = Date.now(), last = state.lastBackup || 0;
  // ids are creation times, so a brand-new or sample game isn't bothered yet
  const since = last || state.transactions.reduce((m, t) => Math.min(m, t.id), now) + (BACKUP_DAYS - NEW_DAYS) * -86400000;
  const days = Math.floor((now - last) / 86400000);
  els.backupLine.hidden = state.transactions.length < 8 || now - since < BACKUP_DAYS * 86400000;
  $('backupAge').textContent = last ? 'BACKUP: ' + days + ' DAYS AGO' : 'NO BACKUP YET';
  $('backupNote').textContent = state.pinHash ? 'The file is not PIN-locked.' : 'Saved only on this device.';
}

/* ============================================================
   ONBOARDING — a short first-run tour for brand-new players, with
   an option to load explorable sample data.
============================================================ */
const OB_STEPS = [
  { art: '<img class="ob-logo" src="logo.png?v=1" alt="Octrovebox" />', title: 'WELCOME TO OCTROVEBOX', body: 'Track your money like a retro RPG. Everything stays on your device.' },
  { art: '★',  title: 'SET YOUR BALANCE',     body: 'Tap START ✎ next to BALANCE and enter how much money you have now. Tap the balance later if it drifts from the real thing.' },
  { art: '+',  title: 'LOG AN ENTRY',         body: 'Tap + at the bottom and record what you SPEND or EARN. Use REPEAT for salary, rent or subscriptions.' },
  { art: '⚔️', title: 'BEAT THE BOSS',        body: 'Set a monthly budget and stay under it. New skins unlock as your savings grow.' },
];
let obIdx = 0;
function renderOnboard() {
  const s = OB_STEPS[obIdx];
  els.obArt.innerHTML = s.art;   // art may be an emoji or the logo <img>
  els.obTitle.textContent = s.title;
  els.obBody.textContent = s.body;
  els.obBack.hidden = obIdx === 0;
  const last = obIdx === OB_STEPS.length - 1;
  els.obNext.textContent = last ? '▶ START' : 'NEXT ▶';
  els.obSample.hidden = !last;
  els.obDots.innerHTML = OB_STEPS.map((_, i) => `<span class="ob-dot${i === obIdx ? ' on' : ''}"></span>`).join('');
}
function showOnboard() { obIdx = 0; renderOnboard(); els.onboardOverlay.hidden = false; }
function finishOnboard(sample) {
  state.onboarded = true; save();
  els.onboardOverlay.hidden = true;
  if (sample) loadSampleData(); else sfx.click();
}
function maybeOnboard() {
  if (!state.onboarded && state.transactions.length === 0) showOnboard();
}
function loadSampleData() {
  const now = Date.now(), day = 86400000;
  state.openingBalance = 2000000;
  state.budget = 3000000;
  state.budgetBreached = false;
  state.goal = { name: 'NEW LAPTOP', target: 15000000 };
  state.goalCelebrated = false;
  const samp = [
    ['income',  'MONTHLY SALARY', 'salary',  8000000, 28],
    ['expense', 'GROCERIES',      'food',     350000, 25],
    ['expense', 'BUS PASS',       'transit',  200000, 24],
    ['expense', 'MOVIE NIGHT',    'fun',      120000, 20],
    ['expense', 'ELECTRIC BILL',  'bills',    450000, 18],
    ['income',  'FREELANCE GIG',  'side',    1500000, 15],
    ['expense', 'MORNING COFFEE', 'food',      45000, 12],
    ['expense', 'NEW SHOES',      'shop',     600000,  8],
    ['expense', 'PHARMACY',       'health',    90000,  5],
    ['expense', 'LUNCH OUT',      'food',      75000,  2],
  ];
  samp.forEach(([type, desc, category, amount, ago]) => {
    state.transactions.push({ id: newId(), date: now - ago * day, type, desc, amount, category });
  });
  save(); sfx.victory(); coinRain(24);
  renderAll();
  showToast('🎁 SAMPLE DATA LOADED');
}

/* reflect the chosen currency everywhere: the symbol prefixes on inputs and the
   amount placeholder. Number rendering itself flows through fmt()/kfmt(). */
function applyCurrency() {
  const c = cur();
  document.querySelectorAll('.dollar, .dollar2').forEach((el) => { el.textContent = c.symbol; });
  if (els.amount) els.amount.placeholder = c.frac ? '0.00' : '0';
  if (els.currencySelect) els.currencySelect.value = state.currency;
}
function fillCurrencySelect() {
  if (!els.currencySelect) return;
  els.currencySelect.innerHTML = Object.entries(CURRENCIES)
    .map(([code, c]) => `<option value="${code}">${c.symbol} ${code} · ${c.name}</option>`).join('');
  els.currencySelect.value = state.currency;
}

// big parts of a screen you are not on wait until you open it
const waiting = new Map();
function whenOn(tab, draw) {
  if (document.querySelector('.screen').dataset.tab === tab) { waiting.delete(draw); draw(); }
  else waiting.set(draw, tab);
}
function renderAll(prevLevel) {
  renderStats(prevLevel);
  renderPlayerTag();
  renderGuild();
  renderPlayerFilter();
  renderList();
  renderCats();
  renderBackupLine();
  renderBudget();
  renderGoal();
  renderJars();
  renderNetWorth();
  renderMiniBosses();
  renderStreak();
  renderChart();
  whenOn('map', renderHeatmap);
  renderQuests();
  renderBounties();
  renderOracle();
  renderThemes();
  renderChest();
  renderRecurring();
  renderZone();
  renderWeather();
  renderAilments();
  renderCatRing();
  renderQuestBoard();
}

// First-run coaching: a short checklist that ticks off as a new player takes
// their first actions, then retires itself for good. Established players (lots
// of history) skip it silently — it only ever shows for genuine newcomers.
const FIRST_QUESTS = [
  { icon: '⚔️', label: 'Log your first expense',   done: () => (state.transactions || []).some((t) => t.type === 'expense') },
  { icon: '💰', label: 'Record your first income', done: () => (state.transactions || []).some((t) => t.type === 'income') },
  { icon: '🛡️', label: 'Set a monthly budget',     done: () => !!state.budget },
  { icon: '🎯', label: 'Set a savings goal',        done: () => !!state.goal },
];
function renderQuestBoard() {
  const board = document.getElementById('questBoard');
  if (!board) return;
  if (state.questBoardDone) { board.hidden = true; return; }
  // veteran data → never tutorialise; bow out quietly
  if ((state.transactions || []).length >= 8) { state.questBoardDone = true; save(); board.hidden = true; return; }
  const results = FIRST_QUESTS.map((q) => ({ icon: q.icon, label: q.label, ok: q.done() }));
  const doneCount = results.filter((r) => r.ok).length;
  if (doneCount === FIRST_QUESTS.length) {     // all cleared → celebrate once, then retire
    state.questBoardDone = true; save();
    board.hidden = true;
    if (sfx.victory) sfx.victory();
    showToast('🏆 ALL FIRST QUESTS COMPLETE!', true);
    return;
  }
  document.getElementById('questBoardList').innerHTML = results.map((r) => `
    <div class="qboard-item${r.ok ? ' done' : ''}">
      <span class="qbi-check">${r.ok ? '✓' : ''}</span>
      <span class="qbi-icon">${r.icon}</span>
      <span class="qbi-label">${r.label}</span>
    </div>`).join('');
  document.getElementById('questBoardSub').textContent = doneCount + ' / ' + FIRST_QUESTS.length + ' DONE';
  board.hidden = false;
}

/* ============================================================
   CATEGORY DROPDOWN
============================================================ */
const HABIT_DAYS = 90;            // "often" means within this many days
const recentOfType = () => {
  const since = Date.now() - HABIT_DAYS * 86400000;
  return state.transactions.filter((t) => t.type === currentType && txDate(t) >= since);
};
// the categories you use most come first; the first one is preselected
function fillCategories() {
  const uses = {};
  recentOfType().forEach((t) => { uses[t.category] = (uses[t.category] || 0) + 1; });
  const cats = CATEGORIES[currentType].slice().sort((a, b) => (uses[b.id] || 0) - (uses[a.id] || 0));
  els.category.replaceChildren(...cats.map((c) => new Option(c.name, c.id)));
  els.catPick.classList.toggle('by-three', cats.length === 6);
  els.catPick.innerHTML = cats.map((c) =>
    `<button type="button" class="cat-btn" data-cat="${c.id}"><span class="cat-ico" aria-hidden="true">${c.icon}</span>${c.name}</button>`).join('');
  markCategory();
}
function markCategory() {
  els.catPick.querySelectorAll('.cat-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === els.category.value)));
}

/* ---- RECENT: the last entries you made, one tap logs one again ---- */
const AGAIN_MAX = 4;
function againEntries() {
  const auto = new Set((state.recurring || []).filter((r) => r.type === currentType).map((r) => String(r.desc).toLowerCase()));
  const seen = new Set();
  // ids grow as you log, so this is the order of input even for backdated entries
  return recentOfType().sort((a, b) => b.id - a.id).filter((t) => {
    const name = String(t.desc).toLowerCase(), key = t.category + '|' + name + '|' + t.amount;
    if (auto.has(name) || t.fix || seen.has(key)) return false;   // REPEAT already logs the first kind
    seen.add(key);
    return true;
  }).slice(0, AGAIN_MAX);
}
function renderAgain() {
  const list = editingId == null ? againEntries() : [];
  els.againBox.hidden = !list.length;
  els.againBox.classList.toggle('typed', !!els.amount.value);
  els.againList.innerHTML = list.map((t) => `<button type="button" class="again-btn" data-id="${t.id}">
      <span class="cat-ico" aria-hidden="true">${catInfo(t.type, t.category).icon}</span>
      <span class="again-text"><span class="again-name">${escapeHtml(t.desc)}</span><span>${fmt(t.amount)}</span></span>
    </button>`).join('');
}
// take a just-logged entry out again, with the XP it gave
function takeBack(tx, xp) {
  state.transactions = state.transactions.filter((t) => t !== tx);
  state.bonusXp = Math.max(0, (state.bonusXp || 0) - xp);
}
// the same name and amount on the same day is often a double entry
function warnTwice(tx, xp) {
  const day = tsToYmd(txDate(tx)), name = tx.desc.toLowerCase();
  if (state.transactions.some((t) => t !== tx && t.type === tx.type && t.amount === tx.amount
    && String(t.desc).toLowerCase() === name && tsToYmd(txDate(t)) === day)) {
    offerUndo('ENTERED TWICE? · ' + tx.desc, () => takeBack(tx, xp));
  }
}
function logAgain(id) {
  const from = state.transactions.find((t) => t.id === Number(id));
  if (!from) return;
  const prevLevel = levelFor(totalXp());
  const tx = makeTx({ type: from.type, desc: from.desc, amount: from.amount, category: from.category, wallet: from.wallet });
  state.transactions.push(tx);
  afterLog(tx, prevLevel);
  offerUndo((tx.type === 'income' ? '▲ ' : '▼ ') + fmt(tx.amount) + ' · ' + tx.desc, () => takeBack(tx, LOG_XP));
}

/* ---- UNDO: a few seconds to take back a delete or a one-tap entry ---- */
const UNDO_MS = 8000;
let undo = null;                 // { txs, run, gone, timer }
function offerUndo(text, run, gone) {
  dropUndo();
  // txs: a loaded slot, backup or new game replaces the list, and then there is nothing to undo
  undo = { txs: state.transactions, run, gone };
  els.undoText.textContent = text;
  els.undoBar.hidden = false;
  hushToast();
  holdUndo();
}
// the seconds start once nothing covers the bar
function holdUndo() {
  if (!undo) return;
  clearTimeout(undo.timer);
  if (!msgs.now) undo.timer = setTimeout(dropUndo, UNDO_MS);
}
function dropUndo() {
  if (undo) clearTimeout(undo.timer);
  undo = null;
  els.undoBar.hidden = true;
}
function takeUndo() {
  const u = undo;
  dropUndo();
  if (!u || u.txs !== state.transactions) return;
  u.run();
  save(); sfx.click();
  renderAll();
}

/* ============================================================
   ACTIONS
============================================================ */
function setType(type) {
  currentType = type;
  els.btnExpense.classList.toggle('active', type === 'expense');
  els.btnIncome.classList.toggle('active', type === 'income');
  els.submit.textContent = type === 'income' ? '⮞ COLLECT GOLD' : '⮞ ADD ENTRY';
  fillCategories();
  catTouched = false;       // fresh type → let auto-categorization take over again
  applyAutoCat();
  renderCatRing();
  renderAgain();
  renderWalletPick();
  sfx.click();
}
// auto-pick a category from the current description, unless the user picked one
// themselves or we're editing an existing entry. Shows a small ✨ AUTO hint.
function applyAutoCat() {
  if (editingId != null || catTouched) return;
  const g = guessCategory(els.desc.value, currentType);
  const hit = g && CATEGORIES[currentType].some((c) => c.id === g);
  if (hit && els.category.value !== g) els.category.value = g;
  if (els.catAutoHint) els.catAutoHint.hidden = !hit;
  renderCatRing();
}

// Live budget ring under the CATEGORY field: when the chosen expense category
// has a monthly limit (a mini-boss), show how much of it is already spent so the
// decision happens at the moment of logging, not after the fact.
const CAT_RING_CIRC = 2 * Math.PI * 15.5;   // r=15.5 in the SVG
function renderCatRing() {
  markCategory();
  const box = document.getElementById('catRing');
  if (!box) return;
  const id = els.category.value;
  const limit = (state.catBudgets || {})[id];
  if (currentType !== 'expense' || !(limit > 0)) { box.hidden = true; return; }
  const spent = catSpend(id);
  const ratio = spent / limit;
  const over = spent > limit;
  const hex = over ? '#ff5d5d' : ratio > 0.8 ? '#ffd23f' : '#4be35a';
  const fill = document.getElementById('catRingFill');
  fill.style.strokeDasharray = CAT_RING_CIRC.toFixed(2);
  fill.style.strokeDashoffset = (CAT_RING_CIRC * (1 - Math.min(ratio, 1))).toFixed(2);
  fill.style.stroke = hex;
  const pctEl = document.getElementById('catRingPct');
  // "OVER" is too wide for the 34px dial — show a bold "!" alert instead
  // (the red ring + "… over budget" text beside it already say what's wrong)
  pctEl.textContent = over ? '!' : Math.round(ratio * 100) + '%';
  pctEl.classList.toggle('alert', over);
  pctEl.style.color = hex;
  const remaining = limit - spent;
  // the CATEGORY dropdown right above already names the category, so the ring
  // just states the budget standing (% lives in the ring itself)
  document.getElementById('catRingText').innerHTML = over
    ? `<span class="crt-sub over">${fmt(Math.abs(remaining))} over budget</span>`
    : `<span class="crt-sub">${fmt(remaining)} left of ${fmt(limit)}</span>`;
  box.hidden = false;
}

function submitLabel() { return currentType === 'income' ? '⮞ COLLECT GOLD' : '⮞ ADD ENTRY'; }

/* ---- custom date picker ---- */
let pickerDate = Date.now();          // the date chosen for the form
let calView = { y: 0, m: 0 };         // month currently shown in the popup
function fmtDateLabel(ts) {
  return dLong(new Date(ts)).toUpperCase();
}
function setPickerDate(ts) { pickerDate = ts; els.dateLabel.textContent = fmtDateLabel(ts); showWhen(); }
// the amount as it will be saved, so a missing or extra zero stands out
function showAmount() {
  const v = parseFloat(els.amount.value);
  els.amountRead.textContent = v >= 1000 ? fmt(v) : '';
}
// the folded MORE line still says what is set inside
function showWhen() {
  const rep = editingId == null ? els.repeatInput.value : 'off';
  showAmount();
  const name = els.desc.value.trim();
  els.entryWhen.textContent = (name ? name + ' · ' : '') + (tsToYmd(pickerDate) === todayStr() ? 'TODAY' : fmtDateLabel(pickerDate)) + (rep === 'off' ? '' : ' · ' + rep.toUpperCase());
}
function setDateToday() { setPickerDate(Date.now()); }
function renderCal() {
  els.calTitle.textContent = MONTHS[calView.m] + ' ' + calView.y;
  const daysIn = new Date(calView.y, calView.m + 1, 0).getDate();
  const firstDow = new Date(calView.y, calView.m, 1).getDay();
  const sel = new Date(pickerDate), now = new Date();
  let html = '';
  for (let i = 0; i < firstDow; i++) html += '<span class="cal-cell blank"></span>';
  for (let d = 1; d <= daysIn; d++) {
    const isSel = sel.getFullYear() === calView.y && sel.getMonth() === calView.m && sel.getDate() === d;
    const isToday = now.getFullYear() === calView.y && now.getMonth() === calView.m && now.getDate() === d;
    html += `<button type="button" class="cal-cell${isSel ? ' sel' : ''}${isToday ? ' today' : ''}" data-d="${d}">${d}</button>`;
  }
  els.calGrid.innerHTML = html;
}
function openCal() {
  const d = new Date(pickerDate);
  calView = { y: d.getFullYear(), m: d.getMonth() };
  renderCal();
  els.calOverlay.hidden = false;
  sfx.click();
}
function shiftCal(delta) {
  calView.m += delta;
  if (calView.m < 0) { calView.m = 11; calView.y -= 1; }
  else if (calView.m > 11) { calView.m = 0; calView.y += 1; }
  renderCal();
}

/* ---- the entry panel: + opens it empty, ✎ opens it on an entry ---- */
let sheetFrom = null;              // what to focus again once it closes
// keep every panel in the space above the phone keyboard (--see-top, --see-h in styles.css)
const LOW = 560;                   // less height than this: panels tighten up
let fitted = '';
function fitPanels() {
  const v = window.visualViewport;
  if (!v) return;
  const zoomed = v.scale > 1.01, now = zoomed ? '' : v.offsetTop + 'px ' + v.height + 'px';
  if (now === fitted) return;
  const [top, h] = now.split(' '), resized = h !== fitted.split(' ')[1], root = document.documentElement.style;
  fitted = now;
  if (zoomed) { root.removeProperty('--see-top'); root.removeProperty('--see-h'); return; }
  root.setProperty('--see-top', top);
  root.setProperty('--see-h', h);
  document.body.classList.toggle('low', v.height < LOW);
  if (resized) showField();
}
// scroll a panel so the field being typed in shows, with its form's button when both fit
function showField() {
  const el = document.activeElement, box = el && el.matches('input:not([type=checkbox]), textarea') && el.closest('#entryCard, .tool-overlay, .deep-body');
  if (!box) return;
  const r = el.getBoundingClientRect(), view = box.getBoundingClientRect(), gap = 12;
  const send = el.form && el.form.querySelector('[type=submit]');
  const sticky = box === els.sheetCard, end = send ? send.getBoundingClientRect() : r;
  const floor = (sticky ? end.top : view.bottom) - gap;
  let by = Math.max(0, r.bottom - floor);
  if (!sticky) by = Math.max(by, Math.min(end.bottom - floor, r.top - view.top - gap * 3));
  if (r.top - by < view.top + gap) by = r.top - view.top - gap * 3;
  box.scrollTop += by;
}
function openEntry() {
  const editing = editingId != null;
  sheetFrom = document.activeElement;
  hushToast();
  els.sheetTitle.textContent = editing ? 'EDIT ENTRY' : 'NEW ENTRY';
  els.repeatField.hidden = editing;
  els.entryDelete.hidden = !editing;
  els.entryMore.open = editing;
  // a fresh entry starts as SPEND, whatever was added or edited last; a half-typed one is left alone
  if (!editing && currentType !== 'expense' && !els.amount.value && !els.desc.value) setType('expense');
  if (!editing && !catTouched) { fillCategories(); applyAutoCat(); }
  if (!editing && tsToYmd(pickerDate) === todayStr()) setDateToday();     // the time decides the order in LATEST
  if (!editing && !els.amount.value) entryWallet = walletOf({ wallet: state.lastWallet });
  renderCatRing();
  renderAgain();
  renderWalletPick();
  showWhen();
  els.sheet.hidden = false;
  document.body.classList.add('sheet-open');
  els.sheetCard.scrollTop = 0;
  (editing ? els.sheetCard : els.amount).focus({ preventScroll: true });
  showField();
}
function closeEntry() {
  if (els.sheet.hidden) return;
  if (editingId != null) resetForm();       // an unsaved edit is dropped; a half-typed new entry is kept
  els.sheet.hidden = true;
  document.body.classList.remove('sheet-open');
  if (sheetFrom && sheetFrom.isConnected) sheetFrom.focus({ preventScroll: true });
  else document.activeElement.blur();
}

// FROM / INTO: which wallet the entry touches
let entryWallet = MAIN;
function renderWalletPick() {
  $('walletField').hidden = !manyWallets();
  $('walletLabel').textContent = currentType === 'income' ? 'INTO' : 'FROM';
  $('walletPick').innerHTML = state.wallets.map((w) => `<button type="button" class="wallet-btn" data-id="${w.id}" aria-pressed="${w.id === entryWallet}">${escapeHtml(w.name)}</button>`).join('');
}

function startEdit(id) {
  const tx = state.transactions.find((t) => t.id === Number(id));
  if (!tx) return;
  editingId = tx.id;
  entryWallet = walletOf(tx);
  setType(tx.type);
  els.desc.value = tx.desc === catInfo(tx.type, tx.category).name ? '' : tx.desc;   // named after its category
  els.amount.value = tx.amount;
  els.category.value = tx.category;
  setPickerDate(txDate(tx));
  els.submit.textContent = '✓ SAVE EDIT';
  openEntry();
}

// drop whatever is in the entry form, including an edit in progress
function resetForm() {
  editingId = null;
  els.form.reset(); setDateToday();
  catTouched = false; if (els.catAutoHint) els.catAutoHint.hidden = true;
  els.submit.textContent = submitLabel();
}

// everything that follows a new entry, however it was logged
function afterLog(tx, prevLevel) {
  addXp(LOG_XP);
  save();
  closeEntry();
  tx.type === 'income' ? sfx.coin() : sfx.spend();
  renderAll(prevLevel);
  if (tx.type === 'income') flyCoinsTo(els.balanceCard);   // coins fly into the balance
  else hitBoss(tx.amount);                                 // boss takes a hit
  bumpCombo();       // rapid-logging combo multiplier
  maybeEncounter();  // a chance at a random RPG event
  if (window.maybeShowInstallBanner) window.maybeShowInstallBanner(); // nudge to install once engaged
}

function addTx(e) {
  e.preventDefault();
  const named = els.desc.value.trim();
  const desc = named || catInfo(currentType, els.category.value).name;     // no name → the category's
  const amount = parseFloat(els.amount.value);
  if (!(amount > 0)) { sfx.error(); shake(els.form); els.amount.focus(); return; }

  // edit mode: update the existing entry and exit
  if (editingId != null) {
    const tx = state.transactions.find((t) => t.id === editingId);
    if (tx) { tx.type = currentType; tx.desc = desc; tx.amount = amount; tx.category = els.category.value; tx.date = pickerDate; if (manyWallets()) tx.wallet = entryWallet; }
    learnCategory(named, currentType, els.category.value);
    editingId = null;
    save(); sfx.click();
    renderAll();
    els.form.reset(); setDateToday();
    catTouched = false; if (els.catAutoHint) els.catAutoHint.hidden = true;
    els.submit.textContent = submitLabel();
    closeEntry();
    showToast('✓ ENTRY UPDATED');
    return;
  }

  const prevLevel = levelFor(totalXp());

  const category = els.category.value;
  learnCategory(named, currentType, category);   // adapt future guesses to your wording
  const owner = activePlayer();
  state.lastWallet = entryWallet;
  const tx = makeTx({ date: pickerDate, type: currentType, desc, amount, category, owner, wallet: entryWallet });
  state.transactions.push(tx);

  showToast((currentType === 'income' ? '▲ ' : '▼ ') + fmt(amount) + ' · ' + desc);   // the panel can be open on any tab
  // "repeat" set → also create an auto-pilot rule, due one period from this entry
  const rep = els.repeatInput ? els.repeatInput.value : 'off';
  if (rep === 'weekly' || rep === 'monthly') {
    state.recurring.push({
      id: newId(), type: currentType, desc, amount, category, owner, wallet: tx.wallet,
      freq: rep, nextDue: addPeriod(pickerDate, rep), lastRun: pickerDate, day: new Date(pickerDate).getDate(),
    });
    showToast('🔁 REPEAT SET: ' + freqLabel(rep) + ' "' + desc + '"');
  }
  if (els.repeatInput) els.repeatInput.value = 'off';
  afterLog(tx, prevLevel);
  if (rep === 'off') warnTwice(tx, LOG_XP);

  els.form.reset();
  setDateToday();
  catTouched = false; if (els.catAutoHint) els.catAutoHint.hidden = true;
  renderCatRing();
}

function deleteTx(id) {
  const tx = state.transactions.find((t) => t.id === Number(id));
  if (!tx) return;
  // deleting several in a row adds them to the same UNDO
  const gone = undo && undo.gone && undo.txs === state.transactions ? [...undo.gone, tx] : [tx];
  state.transactions = state.transactions.filter((t) => t !== tx);
  save();
  sfx.delete();
  renderAll();
  offerUndo(gone.length > 1 ? gone.length + ' ENTRIES DELETED' : 'DELETED · ' + tx.desc, () => state.transactions.push(...gone), gone);
}

/* ---- MY MONEY: match the balance to real money, wallets, moving between them ---- */
const pot = { id: MAIN, mode: 'fix' };       // the wallet on show, and which form is open
function openMoney() {
  sfx.click();
  if (!state.wallets.some((w) => w.id === pot.id)) pot.id = MAIN;
  pot.mode = 'fix';
  $('moneyOverlay').hidden = false;
  renderMoney();
  $('fixInput').focus({ preventScroll: true }); $('fixInput').select();
}
function closeMoney() { $('moneyOverlay').hidden = true; }
function renderMoney() {
  const many = manyWallets(), fix = pot.mode === 'fix';
  $('moneyTitle').textContent = pot.mode === 'add' ? '+ NEW WALLET' : pot.mode === 'move' ? '⇄ MOVE MONEY' : pot.mode === 'name' ? '✎ RENAME' : 'MY MONEY';
  $('moneyList').hidden = !many || !fix;
  $('moneyList').innerHTML = state.wallets.map((w) => `<button type="button" class="money-row" data-id="${w.id}" aria-pressed="${w.id === pot.id}"><span>${escapeHtml(w.name)}</span><b>${fmt(walletBalance(w.id))}</b></button>`).join('');
  $('fixForm').hidden = !fix; $('walletForm').hidden = pot.mode !== 'add' && pot.mode !== 'name';
  $('walletNew').hidden = pot.mode !== 'add';
  $('walletSave').textContent = pot.mode === 'name' ? 'SAVE NAME' : 'ADD WALLET';
  if (pot.mode === 'name') $('walletName').value = walletName(pot.id);
  $('moveForm').hidden = pot.mode !== 'move';
  $('fixLabel').textContent = many ? 'HOW MUCH IS IN ' + walletName(pot.id) + ' NOW?' : 'HOW MUCH DO YOU HAVE NOW?';
  $('fixInput').value = state.transactions.length || openingTotal() ? money(walletBalance(pot.id)) : '';
  $('moneyTabs').hidden = !fix;
  $('walletAdd').hidden = !fix || state.wallets.length >= MAX_WALLETS;
  $('walletMove').hidden = !fix || !many;
  $('walletRename').hidden = !fix || !many;
  $('walletRemove').hidden = !fix || !many || pot.id === MAIN;
  if (pot.mode === 'move') {
    const opts = state.wallets.map((w) => `<option value="${w.id}">${escapeHtml(w.name)}</option>`).join('');
    $('moveFrom').innerHTML = $('moveTo').innerHTML = opts;
    $('moveFrom').value = pot.id; $('moveTo').value = state.wallets.find((w) => w.id !== pot.id).id;
  }
  showFix();
}
// how far the app is off, and what each button will do about it
function fixDiff() {
  const v = parseFloat($('fixInput').value);
  return Number.isFinite(v) ? money(v - walletBalance(pot.id)) : null;
}
function showFix() {
  const d = fixDiff(), fresh = !state.transactions.length;       // nothing logged yet: just set it
  $('fixLog').hidden = fresh || !d;               // nothing to correct, nothing to press
  $('fixOnly').hidden = !fresh && !d;
  $('fixOnly').textContent = fresh ? 'SAVE' : 'ONLY CHANGE THE BALANCE';
  $('fixOnly').classList.toggle('main', fresh);
  $('fixOnly').disabled = !d;
  $('fixDiff').textContent = d === null ? (fresh ? 'Count everything you want to track.' : '')
    : !d ? (fresh ? '' : 'It matches. Nothing to change.')
    : fresh ? fmt(parseFloat($('fixInput').value))
    : fmt(Math.abs(d)) + (d < 0 ? ' less' : ' more') + ' than the app says. Log it if you forgot to write ' + (d < 0 ? 'spending' : 'income') + ' down.';
}
function applyFix(log) {
  const id = pot.id, d = fixDiff();
  if (!d) return;
  if (log) {
    const tx = { ...makeTx({ type: d > 0 ? 'income' : 'expense', desc: 'UNTRACKED', amount: Math.abs(d), category: 'other', wallet: id }), fix: true };
    state.transactions.push(tx);
    moneyDone('BALANCE CORRECTED', () => takeBack(tx, 0));
  } else {
    setOpening(id, money(openingOf(id) + d));
    moneyDone('BALANCE SET', () => { if (id === MAIN || state.wallets.some((w) => w.id === id)) setOpening(id, money(openingOf(id) - d)); });
  }
}
function moneyDone(text, back) {
  save(); sfx.coin(); closeMoney(); renderAll();
  offerUndo(text, back);
}
function addWallet(name, amount, part) {
  if (!state.wallets.length) state.wallets = [{ id: MAIN, name: 'CASH', opening: 0 }];
  const id = 'w' + newId();
  state.wallets.push({ id, name, opening: money(amount) });
  if (part) state.openingBalance = money(openingOf(MAIN) - amount);     // it was in the balance already
  pot.id = id; pot.mode = 'fix';
  save(); sfx.coin(); renderAll(); renderMoney();
}
// its entries and money go back to the first wallet, so the total stays the same
function removeWallet(id) {
  state.openingBalance = money(openingOf(MAIN) + openingOf(id));
  [state.transactions, state.recurring].forEach((l) => l.forEach((t) => { if (t.wallet === id) t.wallet = MAIN; }));
  state.wallets = cleanWallets(state.wallets.filter((w) => w.id !== id));
  pot.id = MAIN;
  dropUndo(); save(); sfx.delete(); renderAll(); renderMoney();
}
function moveMoney(from, to, amount) {
  if (from === to || !(amount > 0)) { sfx.error(); shake($('moveForm')); return; }
  const shift = (a, b) => { setOpening(a, money(openingOf(a) - amount)); setOpening(b, money(openingOf(b) + amount)); };
  shift(from, to);
  moneyDone('MOVED ' + fmt(amount) + ' TO ' + walletName(to), () => { if ([from, to].every((id) => state.wallets.some((w) => w.id === id))) shift(to, from); });
}

/* ---- budget boss editor ---- */
function toggleBudgetEditor() {
  const open = els.budgetEditor.classList.toggle('hidden') === false;
  if (open) { els.budgetInput.value = state.budget || ''; els.budgetInput.focus(); }
  sfx.click();
}
function saveBudget() {
  const v = parseFloat(els.budgetInput.value);
  if (!(v > 0)) { sfx.error(); shake(els.budgetEditor); return; }
  state.budget = v;
  state.budgetBreached = false; // re-arm warning for the new limit
  save(); sfx.coin();
  els.budgetEditor.classList.add('hidden');
  showToast('⚔️ BOSS SPAWNED: ' + fmt(v) + ' / MONTH');
  renderAll();
}
function clearBudget() {
  state.budget = 0; state.budgetBreached = false;
  save(); sfx.delete();
  els.budgetEditor.classList.add('hidden');
  renderAll();
}

/* ---- savings quest editor ---- */
function toggleGoalEditor() {
  const open = els.goalEditor.classList.toggle('hidden') === false;
  if (open) {
    els.goalNameInput.value = state.goal ? state.goal.name : '';
    els.goalTargetInput.value = state.goal ? state.goal.target : '';
    els.goalNameInput.focus();
  }
  sfx.click();
}
function saveGoal() {
  const name = els.goalNameInput.value.trim() || 'SAVINGS QUEST';
  const target = parseFloat(els.goalTargetInput.value);
  if (!(target > 0)) { sfx.error(); shake(els.goalEditor); return; }
  state.goal = { name, target };
  state.goalCelebrated = false; // re-arm victory for the new goal
  save(); sfx.coin();
  els.goalEditor.classList.add('hidden');
  showToast('🗺️ NEW QUEST: SAVE ' + fmt(target));
  renderAll();
}
function clearGoal() {
  state.goal = null; state.goalCelebrated = false;
  save(); sfx.delete();
  els.goalEditor.classList.add('hidden');
  renderAll();
}

/* ---- category mini-boss budgets ---- */
function fillCatBudgetSelect() {
  els.catBudgetSelect.innerHTML = '';
  CATEGORIES.expense.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.icon + '  ' + c.name;
    els.catBudgetSelect.appendChild(opt);
  });
}
function saveCatBudget() {
  const id = els.catBudgetSelect.value;
  const v = parseFloat(els.catBudgetInput.value);
  if (!(v > 0)) { sfx.error(); shake(els.catBudgetSave.parentElement); return; }
  state.catBudgets[id] = v;
  save(); sfx.coin();
  els.catBudgetInput.value = '';
  const c = catInfo('expense', id);
  showToast('👾 MINI-BOSS SET: ' + c.name + ' ' + fmt(v));
  renderAll();
}
function removeCatBudget(id) {
  delete state.catBudgets[id];
  save(); sfx.delete();
  renderAll();
}

/* ---- PDF export (print-to-PDF of a clean report) ---- */
function buildReport() {
  const { income, expense, balance } = totals();
  const now = new Date();
  const dateStr = now.toLocaleString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const sign = (n) => (n >= 0 ? 'pr-pos' : 'pr-neg');

  // summary
  let html = `<div class="pr-doc">
    <div class="pr-head">
      <div class="pr-title">OCTROVEBOX</div>
      <div class="pr-sub">Financial Report</div>
      <div class="pr-date">Generated ${dateStr}</div>
    </div>

    <div class="pr-section">
      <div class="pr-h2">SUMMARY</div>
      <div class="pr-line"><span class="k">Balance</span><span class="v pr-big ${sign(balance)}">${fmt(balance)}</span></div>
      <div class="pr-grid">
        <div class="pr-line"><span class="k">Total Income</span><span class="v pr-pos">${fmt(income)}</span></div>
        <div class="pr-line"><span class="k">Total Spent</span><span class="v pr-neg">${fmt(expense)}</span></div>
        <div class="pr-line"><span class="k">Level</span><span class="v">LV.${levelFor(totalXp())}</span></div>
        <div class="pr-line"><span class="k">Budget Streak</span><span class="v">${state.budget ? streakMonths() + ' months' : '—'}</span></div>
      </div>
    </div>`;

  // budget (current month)
  if (state.budget) {
    const spent = monthSpend();
    const remaining = state.budget - spent;
    html += `<div class="pr-section">
      <div class="pr-h2">BUDGET · ${MONTHS[now.getMonth()]} ${now.getFullYear()}</div>
      <div class="pr-grid">
        <div class="pr-line"><span class="k">Monthly Limit</span><span class="v">${fmt(state.budget)}</span></div>
        <div class="pr-line"><span class="k">Spent</span><span class="v">${fmt(spent)}</span></div>
        <div class="pr-line"><span class="k">Remaining</span><span class="v ${sign(remaining)}">${fmt(remaining)}</span></div>
        <div class="pr-line"><span class="k">Status</span><span class="v">${remaining < 0 ? 'OVER BUDGET' : 'ON TRACK'}</span></div>
      </div>
    </div>`;
  }

  // savings quest
  if (state.goal) {
    const saved = Math.max(0, balance);
    const pct = Math.min(100, Math.floor((saved / state.goal.target) * 100));
    html += `<div class="pr-section">
      <div class="pr-h2">SAVINGS QUEST</div>
      <div class="pr-grid">
        <div class="pr-line"><span class="k">Goal</span><span class="v">${escapeHtml(state.goal.name)}</span></div>
        <div class="pr-line"><span class="k">Target</span><span class="v">${fmt(state.goal.target)}</span></div>
        <div class="pr-line"><span class="k">Saved</span><span class="v">${fmt(saved)}</span></div>
        <div class="pr-line"><span class="k">Progress</span><span class="v">${pct}%${saved >= state.goal.target ? ' · COMPLETE' : ''}</span></div>
      </div>
    </div>`;
  }

  // spending by category (all-time)
  const spend = {};
  state.transactions.forEach((t) => { if (t.type === 'expense') spend[t.category] = (spend[t.category] || 0) + t.amount; });
  const cats = Object.entries(spend).sort((a, b) => b[1] - a[1]);
  if (cats.length) {
    html += `<div class="pr-section"><div class="pr-h2">SPENDING BY CATEGORY</div>
      <table class="pr-table"><thead><tr><th>Category</th><th class="num">Amount</th><th class="num">Share</th></tr></thead><tbody>`;
    cats.forEach(([id, amt]) => {
      html += `<tr><td>${catInfo('expense', id).name}</td><td class="num">${fmt(amt)}</td><td class="num">${Math.round((amt / expense) * 100)}%</td></tr>`;
    });
    html += `</tbody></table></div>`;
  }

  // transactions
  html += `<div class="pr-section"><div class="pr-h2">TRANSACTIONS (${state.transactions.length})</div>`;
  if (state.transactions.length) {
    html += `<table class="pr-table"><thead><tr><th>Date</th><th>Description</th><th>Category</th><th class="num">Amount</th></tr></thead><tbody>`;
    state.transactions.slice().sort((a, b) => txDate(b) - txDate(a)).forEach((t) => {
      const d = new Date(txDate(t)).toLocaleDateString('en-US', { year: '2-digit', month: 'short', day: 'numeric' });
      const c = catInfo(t.type, t.category);
      const amt = (t.type === 'income' ? '+' : '-') + fmt(t.amount).replace('-', '');
      html += `<tr><td>${d}</td><td>${escapeHtml(t.desc)}</td><td>${c.name}</td><td class="num ${t.type === 'income' ? 'pr-pos' : 'pr-neg'}">${amt}</td></tr>`;
    });
    html += `</tbody></table>`;
  } else {
    html += `<p>No transactions recorded.</p>`;
  }
  html += `</div>`;

  html += `<div class="pr-foot">Generated by OCTROVEBOX · 8-bit personal finance tracker</div></div>`;
  return html;
}

/* ---- backup (export JSON) & restore (import JSON) ---- */
const backupJson = () => JSON.stringify({ ...saveData(), schema: SCHEMA, lastBackup: Date.now() }, null, 2);
const backupName = (ext) => 'octrovebox-backup-' + todayStr() + '.' + ext;
function backupDone(msg) {
  state.lastBackup = Date.now(); state.schema = SCHEMA; save();
  showToast(msg);
  renderMemFile(); renderBackupLine();
}
// On a phone: hand the file to the share menu (Drive, WhatsApp, Files…).
// Some browsers refuse to share .json, so the same text goes as .txt there.
async function shareBackup() {
  if (navigator.canShare && window.matchMedia('(pointer: coarse)').matches) {
    const file = [['json', 'application/json'], ['txt', 'text/plain']]
      .map(([ext, type]) => new File([backupJson()], backupName(ext), { type }))
      .find((f) => navigator.canShare({ files: [f] }));
    if (file) {
      sfx.click();
      try { await navigator.share({ files: [file] }); backupDone('💾 BACKUP SENT'); return; }
      catch (e) { if (e.name === 'AbortError') return; }      // closed the menu: nothing was saved
    }
  }
  exportBackup();
}
function exportBackup() {
  sfx.click();
  const blob = new Blob([backupJson()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = backupName('json');
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupDone('💾 BACKUP SAVED');
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    let data;
    try {
      data = JSON.parse(reader.result);
    } catch (e) { sfx.error(); showToast('⚠ INVALID BACKUP FILE'); return; }
    if (!data || !Array.isArray(data.transactions)) {
      sfx.error(); showToast('⚠ NOT AN OCTROVEBOX BACKUP'); return;
    }
    if (Number(data.schema) > SCHEMA && !confirm('This backup is from a NEWER version of Octrovebox.\nSome data may not load correctly. Restore anyway?')) return;
    if (!confirm('RESTORE THIS BACKUP?\nIt will REPLACE your current data.')) return;
    applySave(data);
    closeMemCard();
    showToast('📂 BACKUP RESTORED! ' + state.transactions.length + ' ENTRIES');
  };
  reader.onerror = () => { sfx.error(); showToast('⚠ COULD NOT READ FILE'); };
  reader.readAsText(file);
}
// Replace the current game with a saved one (backup file or memory card slot).
function applySave(data) {
  const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  // whatever is open or can be undone belongs to the game being replaced
  closeEntry(); dropUndo(); closeMoney();
  // ids are numbers everywhere (and end up in markup), so anything else gets a new one
  const rows = (v) => (Array.isArray(v) ? v : []).filter(obj)
    .map((r) => ({ ...r, id: Number.isFinite(r.id) ? r.id : newId() }));
  state.transactions = rows(data.transactions);
  state.openingBalance = Number(data.openingBalance) || 0;
  state.wallets = cleanWallets(data.wallets);
  state.lastWallet = String(data.lastWallet || '');
  state.budgetXp = Number(data.budgetXp) || 0;
  state.budget = Number(data.budget) || 0;
  state.goal = (data.goal && data.goal.target)
    ? { name: String(data.goal.name || 'SAVINGS QUEST'), target: Number(data.goal.target) }
    : null;
  state.catBudgets = {};
  CATEGORIES.expense.forEach((c) => {
    const lim = obj(data.catBudgets) ? Number(data.catBudgets[c.id]) : 0;
    if (lim > 0) state.catBudgets[c.id] = lim;
  });
  state.questsDone = Array.isArray(data.questsDone) ? data.questsDone : [];
  state.theme = data.theme || 'default';
  state.themesSeen = Array.isArray(data.themesSeen) ? data.themesSeen : [];
  state.lastChest = data.lastChest || null;
  state.chestStreak = Number(data.chestStreak) || 0;
  state.bonusXp = Number(data.bonusXp) || 0;
  state.rainbow = !!data.rainbow;
  applyTheme(state.theme);
  document.body.classList.toggle('rainbow', state.rainbow);
  state.soundOn = data.soundOn !== false;
  state.musicOn = !!data.musicOn;
  state.musicTrack = Number(data.musicTrack) || 0;
  if (data.sfxVol != null) state.sfxVol = cleanVol(data.sfxVol);
  if (data.musicVol != null) state.musicVol = cleanVol(data.musicVol);
  setVolumes();
  setMusicLabel();
  syncMusic();
  state.budgetBreached = !!data.budgetBreached;
  state.goalCelebrated = !!data.goalCelebrated;
  state.bounties = (data.bounties && typeof data.bounties === 'object') ? data.bounties : null;
  state.bountyStreak = Number(data.bountyStreak) || 0;
  state.bountyClaimed = data.bountyClaimed || '';
  state.currency = (data.currency && CURRENCIES[data.currency]) ? data.currency : 'IDR';
  state.recurring = rows(data.recurring);
  state.invest = rows(data.invest);
  state.debts = rows(data.debts);
  state.debtBudget = Math.max(0, Number(data.debtBudget) || 0);
  state.jars = rows(data.jars);
  state.nwHistory = (Array.isArray(data.nwHistory) ? data.nwHistory : []).filter(obj);
  state.catMemory = {
    expense: obj(data.catMemory) && obj(data.catMemory.expense) ? data.catMemory.expense : {},
    income: obj(data.catMemory) && obj(data.catMemory.income) ? data.catMemory.income : {},
  };
  state.questBoardDone = !!data.questBoardDone;
  // when this device last made a file matters more than what the save remembers
  state.lastBackup = Math.max(state.lastBackup || 0, Number(data.lastBackup) || 0);
  state.schema = Number(data.schema) || 1;
  state.onboarded = true; // an imported save means an existing player — skip the tour
  state.effects = ['auto', 'on', 'off'].includes(data.effects) ? data.effects : 'auto';
  // THE GUILD — restore co-op roster (owners travel inside each transaction)
  state.guild = (data.guild && typeof data.guild === 'object') ? data.guild : { on: false, active: 'p1', names: {} };
  // NOTE: pinHash is intentionally NOT imported, so a backup never locks this device
  migrate();   // normalise guild + stamp any owner-less entries from older saves
  setGuildLabel();
  if (els.guildSetup) els.guildSetup.hidden = !guildOn();
  if (els.guildP1) els.guildP1.value = playerName('p1');
  if (els.guildP2) els.guildP2.value = playerName('p2');
  save();
  sfx.coin();
  showAudio();
  applyCurrency();
  renderAll();
}

/* ============================================================
   CHANGING CURRENCY — convert every saved amount, or only swap the symbol
============================================================ */
const OWN_PROXY = 'https://octrovebox-proxy.nightshifter.workers.dev/?url=';  // private Cloudflare Worker
function hasAmounts() {
  return !!(state.transactions.length || openingTotal() || state.budget || state.goal || state.debtBudget
    || Object.keys(state.catBudgets || {}).length || (state.recurring || []).length
    || state.invest.length || state.debts.length || state.jars.length);
}
// how many of each currency one US dollar buys → units of `to` per unit of `from`
async function fetchRate(from, to) {
  const perUsd = async (code) => {
    if (code === 'USD') return 1;
    const url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + code + '=X?range=5d&interval=1d';
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 11000);
    try {
      const r = await fetch(OWN_PROXY + encodeURIComponent(url), { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
      const m = (await r.json()).chart.result[0].meta;
      if (m.currency !== code || !(m.regularMarketPrice > 0)) throw new Error('no rate');
      return m.regularMarketPrice;
    } finally { clearTimeout(timer); }
  };
  const [a, b] = await Promise.all([perUsd(from), perUsd(to)]);
  return b / a;
}
// Rewrite every stored amount. Any new money field in `state` must be added here.
function convertAmounts(rate, to) {
  const p = Math.pow(10, CURRENCIES[to].frac);
  const x = (n) => Math.round((Number(n) || 0) * rate * p) / p;
  const each = (list, ...keys) => (list || []).forEach((o) => keys.forEach((k) => { if (o[k] != null) o[k] = x(o[k]); }));
  each(state.transactions, 'amount');
  each(state.recurring, 'amount');
  each(state.invest, 'invested', 'value');
  each(state.debts, 'total', 'paid', 'min');
  each(state.jars, 'target', 'saved');
  each(state.wallets, 'opening');
  each(state.nwHistory, 'v');
  if (state.goal) each([state.goal], 'target');
  each([state], 'openingBalance', 'budget', 'debtBudget');
  Object.keys(state.catBudgets || {}).forEach((k) => { state.catBudgets[k] = x(state.catBudgets[k]); });
}
function switchCurrency(to, rate) {
  // anything half-typed or just deleted is still in the old currency
  dropUndo(); closeMoney();
  if (editingId != null || els.amount.value) resetForm();
  [els.budgetEditor, els.goalEditor].forEach((e) => e.classList.add('hidden'));
  ['catBudgetInput', 'jarTarget', 'farmInvested', 'farmValue', 'debtTotal', 'debtMin'].forEach((id) => { const i = memEl(id); if (i) i.value = ''; });
  if (rate) convertAmounts(rate, to);
  state.currency = to;
  const budget = memEl('bpBudget');
  if (budget) budget.value = state.debtBudget || '';
  save(); sfx.coin();
  applyCurrency();
  renderAll();
  showToast('💱 ' + (rate ? 'CONVERTED TO ' : 'CURRENCY: ') + to + ' ' + cur().symbol);
}
// The rate is shown the way round that reads as 1 or more (1 USD = 18,425 IDR).
const curDlg = { to: '', flip: false, typed: false, run: 0, note: '' };
const curName = (code) => CURRENCIES[code].name.toLowerCase().replace(/(^|\s)\S/g, (s) => s.toUpperCase()).replace('Us ', 'US ');
function curDlgRate() {
  const v = parseFloat(memEl('curRate').value);
  return v > 0 && isFinite(v) ? (curDlg.flip ? 1 / v : v) : 0;
}
function renderCurrency() {
  const from = state.currency, to = curDlg.to, rate = curDlgRate(), b = totals().balance;
  memEl('curFrom').textContent = '1 ' + (curDlg.flip ? to : from) + ' =';
  memEl('curTo').textContent = curDlg.flip ? from : to;
  memEl('curNote').textContent = curDlg.typed ? 'Using the rate you typed.' : curDlg.note;
  memEl('curPreview').textContent = rate ? 'BALANCE ' + fmt(b) + ' → ' + fmtIn(b * rate, CURRENCIES[to]) : '';
  memEl('curConvert').disabled = !rate;
}
function openCurrency(to) {
  const from = state.currency, run = ++curDlg.run;
  // MILESTONE is close enough to tell which currency has the smaller unit
  Object.assign(curDlg, { to, typed: false, flip: MILESTONE[from] > MILESTONE[to], note: 'Getting today\'s rate…' });
  memEl('curSub').textContent = curName(from) + ' → ' + curName(to);
  memEl('curRate').value = '';
  memEl('curOverlay').hidden = false;
  renderCurrency();
  fetchRate(from, to).then((r) => {
    if (run !== curDlg.run || curDlg.typed) return;
    memEl('curRate').value = String(Number((curDlg.flip ? 1 / r : r).toPrecision(7)));
    curDlg.note = 'Today\'s rate. You can change it.';
  }, () => { if (run === curDlg.run) curDlg.note = 'Couldn\'t get today\'s rate. Type one to convert.'; })
    .then(() => { if (run === curDlg.run) renderCurrency(); });
}
function closeCurrency() { curDlg.run++; memEl('curOverlay').hidden = true; }

/* ============================================================
   MEMORY CARD — three save slots, plus the backup file
============================================================ */
const mem = { ask: null, busy: false, wait: false };   // ask: { i, act } awaiting a yes/no
const memEl = (id) => document.getElementById(id);
const memStamp = (ts) => {
  const d = new Date(Number(ts) || 0), two = (n) => String(n).padStart(2, '0');
  return two(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes());
};
function renderMemFile() {
  memEl('memLast').textContent = 'LAST FILE SAVED: ' + (state.lastBackup ? memStamp(state.lastBackup) : 'NEVER');
}
async function renderMemCard() {
  renderMemFile();
  const slots = [];
  for (const s of readSlots()) slots.push(await openSlot(s, cryptoKey));
  memEl('memSlots').innerHTML = slots.map((o, i) => {
    const btn = (act, label, cls) => `<button type="button" class="mem-btn ${cls || ''}" data-i="${i}" data-act="${act}">${label}</button>`;
    if (mem.ask && mem.ask.i === i) {
      const text = {
        load: 'LOAD SLOT ' + (i + 1) + '? IT REPLACES WHAT YOU HAVE NOW.',
        save: 'SAVE OVER SLOT ' + (i + 1) + '? THE OLD SAVE WILL BE GONE.',
        del: 'DELETE SLOT ' + (i + 1) + '? THIS CANNOT BE UNDONE.',
      }[mem.ask.act];
      return `<div class="mem-slot"><div class="mem-ask"><p>${text}</p><div class="mem-acts">${btn('no', 'NO')}${btn('yes', 'YES', 'main')}</div></div></div>`;
    }
    if (!o) return `<div class="mem-slot empty"><span class="mem-ico"></span><div class="mem-info"><b>SLOT ${i + 1}</b><span>EMPTY</span></div><div class="mem-acts">${btn('save', 'SAVE', 'main')}</div></div>`;
    if (o.locked) return `<div class="mem-slot"><span class="mem-ico">🔒</span><div class="mem-info"><b>SLOT ${i + 1}</b><span class="mem-meta">Can't be read. Maybe a different PIN.</span></div><div class="mem-acts">${btn('del', 'DELETE', 'bad')}</div></div>`;
    const m = o.meta || {}, bal = Number(m.bal) || 0;
    const skin = THEMES.find((t) => t.id === m.theme) || THEMES[0], zone = ZONES.find((z) => z.skin === skin.id) || ZONES[0];
    return `<div class="mem-slot">
      <span class="mem-ico" style="background:${skin.sw[0]}">${zone.icon}</span>
      <div class="mem-info">
        <b>SLOT ${i + 1} · LV.${Number(m.lv) || 1}</b>
        <span class="mem-bal${bal < 0 ? ' neg' : ''}">${fmtIn(bal, CURRENCIES[m.cur] || CURRENCIES.IDR)}</span>
        <span class="mem-meta">${memStamp(m.ts)} · ${Number(m.n) || 0} ${Number(m.n) === 1 ? 'entry' : 'entries'}</span>
      </div>
      <div class="mem-acts">${btn('load', 'LOAD', 'main')}${btn('save', 'SAVE')}${btn('del', 'DELETE', 'bad')}</div>
    </div>`;
  }).join('');
}
function openMemCard() {
  if (lockOpen()) { mem.wait = true; return; }     // hideLock() opens it after the PIN
  mem.ask = null;
  memEl('memOverlay').hidden = false;
  renderMemCard();
}
function closeMemCard() { mem.ask = null; memEl('memOverlay').hidden = true; }
async function memAction(i, act) {
  if (act === 'no') { sfx.click(); mem.ask = null; return renderMemCard(); }
  const confirmed = act === 'yes';
  if (confirmed) act = mem.ask.act;
  const list = readSlots();
  if (!confirmed && list[i]) { sfx.click(); mem.ask = { i, act }; return renderMemCard(); }
  mem.ask = null;
  if (act === 'load') {
    const o = await openSlot(list[i], cryptoKey);
    if (!o || o.locked) { sfx.error(); showToast('⚠ COULD NOT READ SLOT ' + (i + 1)); return renderMemCard(); }
    applySave(o.data);
    closeMemCard();
    showToast('💾 SLOT ' + (i + 1) + ' LOADED! ' + state.transactions.length + ' ENTRIES');
    return;
  }
  if (act === 'del') {
    list[i] = null;
  } else {
    const o = { meta: { ts: Date.now(), lv: levelFor(totalXp()), bal: totals().balance, cur: state.currency, n: state.transactions.length, theme: state.theme }, data: saveData() };
    list[i] = cryptoKey ? await seal(JSON.stringify(o), cryptoKey, cryptoSalt) : o;
  }
  if (writeSlots(list)) {
    if (act === 'del') { sfx.delete(); showToast('SLOT ' + (i + 1) + ' DELETED'); }
    else { sfx.coin(); saveBlink(); showToast('💾 SAVED TO SLOT ' + (i + 1)); }
  } else { sfx.error(); showToast('⚠ NOT ENOUGH SPACE — SAVE TO A FILE INSTEAD'); }
  return renderMemCard();
}

/* ---- monthly recap card ---- */
function openRecap() {
  sfx.click();
  const now = new Date();
  const { income, expense } = monthTotals(now.getFullYear(), now.getMonth());
  const net = income - expense;
  const rate = income > 0 ? Math.round((net / income) * 100) : 0;

  let grade = 'C';
  if (income === 0 && expense === 0) grade = '—';
  else if (rate >= 40) grade = 'S';
  else if (rate >= 25) grade = 'A';
  else if (rate >= 10) grade = 'B';
  else if (rate >= 0) grade = 'C';
  else grade = 'D';

  // top spending category this month
  const spend = {};
  state.transactions.forEach((t) => {
    const d = new Date(txDate(t));
    if (t.type === 'expense' && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) {
      spend[t.category] = (spend[t.category] || 0) + t.amount;
    }
  });
  const top = Object.entries(spend).sort((a, b) => b[1] - a[1])[0];
  const budgetResult = state.budget ? ((state.budget - expense) >= 0 ? 'UNDER ✓' : 'OVER ✗') : '—';

  els.recapMonth.textContent = MONTHS[now.getMonth()] + ' ' + now.getFullYear();
  els.recapGrade.textContent = grade;
  els.recapGrade.className = 'recap-grade g-' + grade.toLowerCase();
  const rows = [
    ['▲ EARNED', fmt(income)],
    ['▼ SPENT', fmt(expense)],
    ['★ SAVED', fmt(net)],
    ['SAVINGS RATE', rate + '%'],
    ['BUDGET BOSS', budgetResult],
    ['TOP SPEND', top ? catInfo('expense', top[0]).name + ' (' + fmt(top[1]) + ')' : '—'],
    ['LEVEL', 'LV.' + levelFor(totalXp())],
  ];
  els.recapRows.innerHTML = rows.map((r) => `<div class="recap-row"><span>${r[0]}</span><span>${r[1]}</span></div>`).join('');
  els.recapOverlay.hidden = false;
  if (grade === 'S' || grade === 'A') { sfx.victory(); coinRain(28); }
}
function closeRecap() { els.recapOverlay.hidden = true; }

function exportPDF() {
  sfx.click();
  // Build synchronously and call print() directly inside the tap handler —
  // mobile browsers block print() if it is deferred out of the user gesture.
  els.printReport.innerHTML = buildReport();
  window.print();
}

function resetAll() {
  if (!confirm('ERASE YOUR ENTIRE SAVE FILE?\n\nThis deletes all entries, budgets, goals, debts, investments, savings and game progress. It cannot be undone.\n\nKept: your currency, sound and effects settings' + (state.pinHash ? ', and your PIN' : '') + '.' + (readSlots().some(Boolean) ? '\n\nYour Memory Card slots are kept too. Delete them there if you want them gone.' : ''))) return;
  const keep = {};
  ['soundOn', 'musicOn', 'sfxVol', 'musicVol', 'effects', 'currency', 'pinHash', 'pinLen'].forEach((k) => { keep[k] = state[k]; });
  state = { ...JSON.parse(BLANK_SAVE), ...keep, onboarded: true };
  save();
  // the screen still holds the old game: form, filters, names, skin and song
  resetForm(); dropUndo(); closeMoney();
  currentFilter = 'all'; catFilterVal = 'all'; monthFilterVal = 'all'; playerFilterVal = 'all';
  els.catFilter.value = 'all'; clearSearch();
  document.querySelectorAll('.filter-btn').forEach((b) => b.classList.toggle('active', b.dataset.filter === 'all'));
  applyTheme(state.theme);
  document.body.classList.remove('rainbow');
  setGuildLabel();
  if (els.guildSetup) els.guildSetup.hidden = true;
  if (els.guildP1) els.guildP1.value = playerName('p1');
  if (els.guildP2) els.guildP2.value = playerName('p2');
  setMusicLabel();
  syncMusic();
  sfx.delete();
  renderAll();
  // an explicit erase must not be resurrected from the rolling backup — drop it now
  // (plaintext writes are sync) and again once any encrypted writes have landed
  const dropBackup = () => { try { localStorage.removeItem(BACKUP_KEY); } catch (e) {} };
  dropBackup();
  saveChain.then(dropBackup);
  showToast('SAVE FILE ERASED');
}

/* ============================================================
   UI FX
============================================================ */
let toastTimer;
/* ONE MESSAGE AT A TIME. Milestones (big) wait their turn; of the small ones only
   the latest is shown, after any milestone. UNDO shares the same spot and steps
   aside until the message is gone. */
const msgs = { now: null, big: [], small: null };
function showToast(msg, big) {
  if (big) { if (!msgs.big.includes(msg)) msgs.big.push(msg); } else msgs.small = msg;
  if (!msgs.now || !msgs.now.big) nextToast();
}
function nextToast() {
  clearTimeout(toastTimer);
  const big = msgs.big.length > 0;
  const text = big ? msgs.big.shift() : msgs.small;
  if (!big) msgs.small = null;
  msgs.now = text ? { big } : null;
  if (text) { els.toast.textContent = text; toastTimer = setTimeout(nextToast, big ? 3000 : 2600); }
  els.toast.classList.toggle('show', !!text);
  document.body.classList.toggle('has-toast', !!text);
  if (!text) holdUndo();
}
// a small message has said enough: the panel opens, or UNDO takes its place
function hushToast() {
  msgs.small = null;
  if (msgs.now && !msgs.now.big) nextToast();
}
// memory-card blink when a slot is saved
function saveBlink() {
  const el = document.getElementById('saveBlink');
  if (!el) return;
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}
function shake(el) {
  el.animate(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' },
     { transform: 'translateX(6px)' }, { transform: 'translateX(0)' }],
    { duration: 250 }
  );
}
// flash the Budget Boss + float a damage number when an expense lands
function hitBoss(amount) {
  if (!state.budget) return;
  els.bossPanel.classList.remove('hit');
  void els.bossPanel.offsetWidth;
  els.bossPanel.classList.add('hit');
  const pop = document.createElement('span');
  pop.className = 'dmg-pop';
  pop.textContent = '-' + fmt(amount);
  els.bossPanel.appendChild(pop);
  setTimeout(() => pop.remove(), 900);
}
function escapeHtml(s) {
  // coerce first: an imported/corrupt backup could carry a non-string name/desc,
  // and calling .replace on a number/object would throw and break rendering.
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

/* ============================================================
   PIN LOCK — a fully-offline privacy gate. The PIN itself is never
   stored; with WebCrypto available the save is AES-GCM encrypted with
   a PBKDF2 key derived from the PIN (a cyrb53 hash is kept only as a
   fast in-session re-lock marker). Without WebCrypto it degrades to a
   hash-only UI gate over a plaintext save.
============================================================ */
const PIN_LEN = 6;                      // new PINs; older ones have 4 digits and still open
const LOCK_KEY = 'coinQuest.lock';      // wrong guesses { n, until }, kept across reloads
const FREE_TRIES = 5;
const WAITS = [30, 60, 300, 900, 3600]; // seconds after the 5th, 6th, 7th… wrong guess
// digits in the PIN that is set now
function pinLen() { return (encryptedWrapper ? encryptedWrapper.len : state.pinLen) === PIN_LEN ? PIN_LEN : 4; }
function readTries() {
  let t = null;
  try { t = JSON.parse(localStorage.getItem(LOCK_KEY)); } catch (e) {}
  return { n: Math.max(0, Number(t && t.n) || 0), until: Number(t && t.until) || 0 };
}
// Counted BEFORE a guess is checked, so reloading mid-check can't dodge it.
function countTry() {
  const n = readTries().n + 1;
  const wait = n < FREE_TRIES ? 0 : WAITS[Math.min(n - FREE_TRIES, WAITS.length - 1)];
  try { localStorage.setItem(LOCK_KEY, JSON.stringify({ n, until: wait ? Date.now() + wait * 1000 : 0 })); } catch (e) {}
}
function clearTries() { try { localStorage.removeItem(LOCK_KEY); } catch (e) {} }
// seconds left to wait; capped so a changed clock can't lock anyone out for good
function waitLeft() { return clamp(Math.ceil((readTries().until - Date.now()) / 1000), 0, WAITS[WAITS.length - 1]); }
let waitTimer = null;
function showWait() {
  clearTimeout(waitTimer);
  const s = waitLeft(), on = s > 0 && lock.mode === 'unlock' && lockOpen();
  els.lockPad.classList.toggle('waiting', on);
  if (on) {
    els.lockSub.textContent = 'TOO MANY WRONG PINS. TRY AGAIN IN ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    waitTimer = setTimeout(showWait, 500);
  } else if (lock.waiting) { els.lockSub.textContent = 'ENTER PIN'; }
  lock.waiting = on;
  return on;
}
const AUTO_LOCK_MS = 90000;             // re-lock after this long in the background
const lock = { mode: 'unlock', len: 4, buf: '', first: '', hiddenAt: 0, onSet: null, waiting: false, busy: false };
// lightweight salted hash (cyrb53) — privacy gate only, not cryptographic security
function pinHashOf(pin) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = 'octrovebox:' + pin;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
function renderLockDots() {
  els.lockDots.innerHTML = Array.from({ length: lock.len }, (_, i) => `<span class="lock-dot${i < lock.buf.length ? ' on' : ''}"></span>`).join('');
}
function lockShake() {
  els.lockDots.animate(
    [{ transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(0)' }],
    { duration: 260 }
  );
}
// open the overlay. mode 'unlock' (startup/resume) or 'set' (from Options).
function showLock(mode, onSet) {
  lock.mode = mode; lock.buf = ''; lock.first = ''; lock.onSet = onSet || null;
  lock.len = mode === 'set' ? PIN_LEN : pinLen();
  els.lockSub.textContent = mode === 'set' ? 'SET A ' + PIN_LEN + '-DIGIT PIN' : 'ENTER PIN';
  els.lockForgot.hidden = mode !== 'unlock';
  els.lockCancel.style.visibility = mode === 'set' ? 'visible' : 'hidden';
  els.lockOverlay.hidden = false;
  renderLockDots();
  showWait();
}
function hideLock() {
  els.lockOverlay.hidden = true; lock.buf = ''; lock.first = '';
  if (mem.wait) { mem.wait = false; setTimeout(openMemCard, 0); }
}
// true while the PIN overlay is up — used to keep music silent so the keypad
// clicks aren't drowned out behind the lock screen
function lockOpen() { return !!(els.lockOverlay && !els.lockOverlay.hidden); }
// verify an entered PIN. In encrypted mode, success == the blob decrypts; in the
// legacy hash-only mode (or no WebCrypto), success == the salted hash matches.
async function attemptUnlock(pin) {
  if (encryptedWrapper) {
    try {
      const salt = unb64(encryptedWrapper.salt);
      const rounds = clamp(Number(encryptedWrapper.it) || 150000, 100000, 5000000);
      const key = await deriveKey(pin, salt, rounds);
      state = { ...state, schema: 1, ...JSON.parse(await unseal(encryptedWrapper, key)) };
      cryptoKey = key; cryptoSalt = salt; cryptoRounds = rounds; encryptedWrapper = null;
      return true;
    } catch (e) { return false; }
  }
  // legacy hash-gate (plaintext save): verify the PIN…
  if (pinHashOf(pin) !== state.pinHash) return false;
  // …then transparently UPGRADE to real encryption so the data is no longer
  // stored in plain text and "Forgot PIN" becomes genuinely unrecoverable.
  if (CRYPTO_OK && !cryptoKey) {
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await deriveKey(pin, salt);
      if (!(await resealSlots(key, salt))) return true;   // no room: stay on the hash gate for now
      cryptoSalt = salt; cryptoKey = key; cryptoRounds = KDF_ROUNDS;
      save();   // rewrites the save ENCRYPTED from now on
    } catch (e) { /* fall back to the hash gate if crypto is unavailable */ }
  }
  return true;
}
// turn the lock on: derive a key (so the next save() encrypts) and store a marker hash
async function enablePin(pin) {
  if (CRYPTO_OK) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(pin, salt);
    await saveChain;
    // the slots hold the same data, so a PIN that can't cover them isn't set at all
    if (!(await resealSlots(key, salt))) {
      sfx.error(); hideLock(); showToast('⚠ NOT ENOUGH SPACE — DELETE A MEMORY CARD SLOT FIRST');
      return;
    }
    cryptoSalt = salt; cryptoKey = key; cryptoRounds = KDF_ROUNDS;
  }
  state.pinHash = pinHashOf(pin);          // marker + fast in-session re-lock check
  state.pinLen = pin.length;
  clearTries();
  save();                                   // encrypts now if a key was derived
  // the first encrypted save copies the OLD plaintext primary into the backup —
  // purge it so no readable copy of the data lingers at rest
  if (cryptoKey) saveChain.then(() => { try { localStorage.removeItem(BACKUP_KEY); } catch (e) {} });
  sfx.victory(); hideLock(); renderPinButtons();
  showToast(CRYPTO_OK ? '🔒 PIN LOCK ON — DATA ENCRYPTED' : '🔒 PIN LOCK ON');
  if (lock.onSet) lock.onSet();
}
// turn the lock off: drop the key so the next save() writes plain text
async function disablePin() {
  await saveChain;                          // a late encrypted write must not land after the plain one
  if (!(await resealSlots(null))) { sfx.error(); showToast('⚠ NOT ENOUGH SPACE — DELETE A MEMORY CARD SLOT FIRST'); return false; }
  state.pinHash = null; state.pinLen = 0; cryptoKey = null; cryptoSalt = null;
  save();
  try { localStorage.removeItem(BACKUP_KEY); } catch (e) {}  // drop the now-stale encrypted backup
  renderPinButtons();
  return true;
}
function lockKey(k) {
  if (k === 'cancel') { if (lock.mode !== 'unlock' && !lock.busy) { hideLock(); sfx.click(); } return; }
  if (lock.busy || (lock.mode === 'unlock' && waitLeft() > 0)) return;
  if (k === 'del') { lock.buf = lock.buf.slice(0, -1); renderLockDots(); return; }
  if (lock.buf.length >= lock.len) return;
  if (state.soundOn) { try { beep([880], 0.03, 'square', 0.03); } catch (e) {} }
  lock.buf += k;
  renderLockDots();
  if (lock.buf.length < lock.len) return;
  lock.busy = true;      // a full PIN: hold the keypad until it has been dealt with
  // a full PIN was entered — act on it
  setTimeout(() => {
    if (lock.mode === 'unlock') {
      els.lockSub.textContent = 'CHECKING…';
      countTry();
      attemptUnlock(lock.buf).then((ok) => {
        lock.busy = false;
        if (ok) {
          clearTries();
          sfx.click(); hideLock();
          if (pinLen() < PIN_LEN) setTimeout(() => showToast('🔒 YOUR 4-DIGIT PIN IS WEAK. CHANGE IT IN MORE ▸ OPTIONS'), 1500);
          if (!appReady) {                  // first unlock after an encrypted boot
            finishBoot();
            setMusicLabel();
          }
          // resume music only now that the lock is gone (kept silent behind it)
          syncMusic();
        } else {
          lockShake(); sfx.error(); els.lockSub.textContent = 'WRONG PIN — TRY AGAIN';
          lock.buf = ''; renderLockDots(); showWait();
        }
      });
    } else if (lock.mode === 'set') {
      lock.busy = false;
      lock.first = lock.buf; lock.buf = ''; lock.mode = 'confirm';
      els.lockSub.textContent = 'CONFIRM PIN'; renderLockDots();
    } else { // confirm
      if (lock.buf === lock.first) {
        els.lockSub.textContent = 'LOCKING…';
        enablePin(lock.first).finally(() => { lock.busy = false; });
      } else {
        lock.busy = false;
        lockShake(); sfx.error(); lock.mode = 'set'; lock.first = ''; lock.buf = '';
        els.lockSub.textContent = "PINS DIDN'T MATCH — SET PIN"; renderLockDots();
      }
    }
  }, 90);
}
// reflect the current lock state in the Options buttons
function renderPinButtons() {
  els.pinSetBtn.textContent = state.pinHash ? '🔒 CHANGE PIN' : '🔒 SET PIN LOCK';
  els.pinOffBtn.hidden = !state.pinHash;
}

/* ============================================================
   WIRING
============================================================ */
els.form.addEventListener('submit', addTx);
els.btnExpense.addEventListener('click', () => setType('expense'));
els.btnIncome.addEventListener('click', () => setType('income'));
// smart auto-categorization: guess from the description as you type
els.desc.addEventListener('input', () => { applyAutoCat(); showWhen(); });
els.category.addEventListener('change', () => { catTouched = true; if (els.catAutoHint) els.catAutoHint.hidden = true; renderCatRing(); });
els.reset.addEventListener('click', resetAll);
els.exportBtn.addEventListener('click', exportPDF);
els.backupBtn.addEventListener('click', exportBackup);
$('backupNow').addEventListener('click', shareBackup);
memEl('memBtn').addEventListener('click', () => { sfx.click(); openMemCard(); });
memEl('memClose').addEventListener('click', () => { sfx.click(); closeMemCard(); });
memEl('memSlots').addEventListener('click', async (e) => {
  const b = e.target.closest('.mem-btn');
  if (!b || mem.busy) return;
  const i = Number(b.dataset.i);
  mem.busy = true;
  try { await memAction(i, b.dataset.act); } finally { mem.busy = false; }
  const next = memEl('memSlots').querySelector('.mem-btn[data-i="' + i + '"]');
  if (next && !memEl('memOverlay').hidden) next.focus();
});
els.recapBtn.addEventListener('click', openRecap);
els.recapClose.addEventListener('click', closeRecap);
els.recapOverlay.addEventListener('click', (e) => { if (e.target === els.recapOverlay) closeRecap(); });
els.oracleStage.addEventListener('click', oracleTap);
els.questToggle.addEventListener('click', toggleQuestBoard);
if (els.mbossToggle) els.mbossToggle.addEventListener('click', () => {
  const opening = els.mbossBody.hidden;
  els.mbossBody.hidden = !opening;
  els.mbossToggle.classList.toggle('open', opening);
  els.mbossToggle.setAttribute('aria-expanded', opening ? 'true' : 'false');
  sfx.click();
});
if (els.guildToggle) els.guildToggle.addEventListener('click', toggleGuild);
els.deedsToggle.addEventListener('click', toggleDeeds);
els.vaultToggle.addEventListener('click', toggleVault);
els.optToggle.addEventListener('click', () => {
  const opening = els.optScroll.hidden;
  els.optScroll.hidden = !opening;
  els.optToggle.classList.toggle('open', opening);
  if (opening) beep([392, 523], 0.05, 'square', 0.04); else sfx.click();
});
els.chestBtn.addEventListener('click', openChest);

// PIN lock wiring
els.lockPad.addEventListener('click', (e) => { const b = e.target.closest('button[data-k]'); if (b) lockKey(b.dataset.k); });
els.lockForgot.addEventListener('click', () => {
  // A real lock can't be skipped: the only way past a forgotten PIN is to wipe.
  // (If you kept a backup file, you can restore it after starting fresh.)
  if (confirm('Forgot your PIN?\n\nYour save is locked for your privacy and CANNOT be opened without it.\nThe only option is to ERASE this save, with its Memory Card slots, and start fresh.\n\nErase now?')) {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(BACKUP_KEY);   // else the encrypted backup re-gates on reload
    clearTries();
    localStorage.removeItem(SLOTS_KEY);    // sealed with the same PIN, so unreadable anyway
    location.reload();
  }
});
els.pinSetBtn.addEventListener('click', () => showLock('set'));
els.pinOffBtn.addEventListener('click', () => {
  if (state.pinHash && confirm('Turn off the PIN lock?' + (CRYPTO_OK ? '\nYour data will be decrypted and stored as plain text.' : ''))) {
    disablePin().then((ok) => { if (ok) { sfx.click(); showToast('🔓 PIN LOCK OFF'); } });
  }
});

// currency picker — re-render everything so all figures pick up the new format
if (els.currencySelect) els.currencySelect.addEventListener('change', () => {
  const to = els.currencySelect.value;
  if (!CURRENCIES[to] || to === state.currency) return;
  if (!hasAmounts()) { switchCurrency(to); return; }
  els.currencySelect.value = state.currency;      // nothing changes until the dialog is answered
  openCurrency(to);
});
memEl('curClose').addEventListener('click', () => { sfx.click(); closeCurrency(); });
memEl('curRate').addEventListener('input', () => { curDlg.typed = true; renderCurrency(); });
memEl('curKeep').addEventListener('click', () => { const to = curDlg.to; closeCurrency(); switchCurrency(to); });
memEl('curConvert').addEventListener('click', () => {
  const to = curDlg.to, rate = curDlgRate();
  if (!rate) return;
  closeCurrency(); switchCurrency(to, rate);
});

// ambient effects override (auto → on → off)
if (els.fxBtn) els.fxBtn.addEventListener('click', () => {
  const order = ['auto', 'on', 'off'];
  state.effects = order[(order.indexOf(state.effects || 'auto') + 1) % order.length];
  save(); sfx.click(); setFxLabel();
  showToast('✨ EFFECTS: ' + state.effects.toUpperCase());
});

/* ---- THE GUILD (2-player co-op) controls ---- */
// tap the HUD player tag to swap who's logging
if (els.playerTag) els.playerTag.addEventListener('click', () => {
  if (!guildOn()) return;
  state.guild.active = activePlayer() === 'p1' ? 'p2' : 'p1';
  save(); sfx.click();
  renderPlayerTag(); renderGuild();
  showToast('🎮 NOW LOGGING AS ' + playerName(activePlayer()));
});
// enable/disable Guild mode from Options
if (els.guildBtn) els.guildBtn.addEventListener('click', () => {
  state.guild.on = !guildOn();
  save(); sfx.click(); setGuildLabel();
  if (els.guildSetup) els.guildSetup.hidden = !guildOn();
  if (guildOn()) {
    if (els.guildP1) els.guildP1.value = playerName('p1');
    if (els.guildP2) els.guildP2.value = playerName('p2');
  } else { playerFilterVal = 'all'; }
  renderAll();
  showToast(guildOn() ? '👥 TWO PLAYERS' : '👤 ONE PLAYER');
});
// save the two player names
if (els.guildSave) els.guildSave.addEventListener('click', () => {
  const n1 = (els.guildP1.value || '').trim().slice(0, 14);
  const n2 = (els.guildP2.value || '').trim().slice(0, 14);
  state.guild.names.p1 = n1 || 'PLAYER 1';
  state.guild.names.p2 = n2 || 'PLAYER 2';
  save(); sfx.coin();
  renderAll();
  showToast('✓ PLAYERS SAVED');
});
// quest-log player filter chips
if (els.guildFilters) els.guildFilters.addEventListener('click', (e) => {
  const btn = e.target.closest('.gfilter-btn');
  if (!btn) return;
  playerFilterVal = btn.dataset.player;
  sfx.click();
  renderPlayerFilter(); renderList();
});

// auto-pilot (recurring) — collapse/expand the rules list
if (els.recurHead) els.recurHead.addEventListener('click', () => {
  const opening = els.recurList.hidden;
  els.recurList.hidden = !opening;
  els.recurInline.classList.toggle('collapsed', !opening);
  renderHorizon();   // fold/unfold the forecast along with the rules list
  if (opening) beep([330, 440, 587], 0.06, 'square', 0.04); else sfx.click();
});
// stop a rule from the list
if (els.recurList) els.recurList.addEventListener('click', (e) => {
  const btn = e.target.closest('.rc-del');
  if (btn) removeRecurring(btn.dataset.id);
});

// onboarding tour
if (els.obNext) els.obNext.addEventListener('click', () => {
  if (obIdx >= OB_STEPS.length - 1) { finishOnboard(false); return; }
  obIdx += 1; renderOnboard(); sfx.click();
});
if (els.obBack) els.obBack.addEventListener('click', () => { if (obIdx > 0) { obIdx -= 1; renderOnboard(); sfx.click(); } });
if (els.obSkip) els.obSkip.addEventListener('click', () => finishOnboard(false));
if (els.obSample) els.obSample.addEventListener('click', () => finishOnboard(true));

/* ---- pokeable sprites: little reactive easter-eggs for extra game feel ---- */
function wiggle(el) {
  if (!el) return;
  el.animate(
    [{ transform: 'rotate(0) scale(1)' }, { transform: 'rotate(-12deg) scale(1.2)' },
     { transform: 'rotate(12deg) scale(1.2)' }, { transform: 'rotate(0) scale(1)' }],
    { duration: 360, easing: 'ease-in-out' }
  );
}
// poke the Budget Boss → it flinches and growls
els.bossSprite.addEventListener('click', () => {
  wiggle(els.bossSprite);
  if (state.budget) { sfx.roar(); } else { sfx.click(); }
  vibe(12);
});
// poke the Savings chest → a hopeful little jingle + sparkle
els.goalChest.addEventListener('click', () => {
  wiggle(els.goalChest);
  beep([784, 1047, 1319], 0.06, 'square', 0.05); vibe(10);
});
// poke the title mascot → squish + friendly blip, with the odd cheeky quip
const OCTO_QUIPS = [
  '🐙 blub blub!',
  '🐙 keep stacking those coins!',
  '🐙 you got this, captain!',
  '🐙 *happy little wiggle*',
  '🐙 to the moon… responsibly.',
  '🐙 every coin counts!',
];
const logoOcto = document.getElementById('logoOcto');
let octoTaps = 0;
if (logoOcto) logoOcto.addEventListener('click', () => {
  logoOcto.classList.remove('squish'); void logoOcto.offsetWidth; logoOcto.classList.add('squish');
  setTimeout(() => logoOcto.classList.remove('squish'), 360);
  sfx.coin();
  if (++octoTaps % 4 === 0) showToast(OCTO_QUIPS[Math.floor(Math.random() * OCTO_QUIPS.length)]);
});

// cheat code (keyboard) → rainbow cheat
const CHEAT_KEYS = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];
let kbuf = [];
window.addEventListener('keydown', (e) => {
  kbuf.push(e.key.toLowerCase());
  if (kbuf.length > CHEAT_KEYS.length) kbuf.shift();
  if (CHEAT_KEYS.length === kbuf.length && CHEAT_KEYS.every((k, i) => kbuf[i] === k)) { kbuf = []; activateCheat(); }
});
// mobile secret: tap the title 8 times quickly
let titleTaps = 0, titleTimer;
const h1 = document.querySelector('h1');
if (h1) h1.addEventListener('click', () => {
  titleTaps += 1;
  clearTimeout(titleTimer);
  titleTimer = setTimeout(() => { titleTaps = 0; }, 1500);
  if (titleTaps >= 8) { titleTaps = 0; activateCheat(); }
});
els.restoreBtn.addEventListener('click', () => els.restoreInput.click());
els.restoreInput.addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) importBackup(f);
  e.target.value = ''; // allow re-importing the same file
});

els.editStartBtn.addEventListener('click', openMoney);
$('moneyClose').addEventListener('click', () => { sfx.click(); if (pot.mode === 'fix') closeMoney(); else { pot.mode = 'fix'; renderMoney(); } });
$('moneyList').addEventListener('click', (e) => { const b = e.target.closest('.money-row'); if (b) { sfx.click(); pot.id = b.dataset.id; renderMoney(); } });
$('fixInput').addEventListener('input', showFix);
$('fixForm').addEventListener('submit', (e) => { e.preventDefault(); applyFix(state.transactions.length > 0); });
$('fixOnly').addEventListener('click', () => applyFix(false));
$('moneyTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) { sfx.click(); pot.mode = b.dataset.mode; renderMoney(); } });
$('walletForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('walletName').value.trim().toUpperCase();
  if (!name) { sfx.error(); return; }
  if (pot.mode === 'name') {
    state.wallets.find((w) => w.id === pot.id).name = name;
    pot.mode = 'fix'; save(); renderAll(); renderMoney();
  } else addWallet(name, parseFloat($('walletAmount').value) || 0, $('walletPart').checked);
  e.target.reset();
});
$('moveForm').addEventListener('submit', (e) => { e.preventDefault(); moveMoney($('moveFrom').value, $('moveTo').value, parseFloat($('moveAmount').value)); $('moveAmount').value = ''; });
$('walletRemove').addEventListener('click', () => {
  if (confirm('Remove the wallet ' + walletName(pot.id) + '?\n\nIts money and entries move to ' + walletName(MAIN) + '. Your total stays the same.')) removeWallet(pot.id);
});
$('walletPick').addEventListener('click', (e) => { const b = e.target.closest('.wallet-btn'); if (b) { entryWallet = b.dataset.id; sfx.click(); renderWalletPick(); } });

// tap a figure to flip between abbreviated (Rp1,25B) and exact display;
// on HOME the balance opens MY MONEY instead
[els.balance, els.income, els.expense].forEach((el) => {
  el.addEventListener('click', () => {
    if (el === els.balance && document.querySelector('.screen').dataset.tab === 'home') { openMoney(); return; }
    statsExpanded = !statsExpanded; repaintStats(); sfx.click();
  });
});

// dismiss the first-run quest board for good
const questBoardDismiss = document.getElementById('questBoardDismiss');
if (questBoardDismiss) questBoardDismiss.addEventListener('click', () => {
  state.questBoardDone = true; save();
  document.getElementById('questBoard').hidden = true;
  if (sfx.click) sfx.click();
});

// net worth — folds out on MAP
(() => {
  const toggle = document.getElementById('nwToggle');
  const panel = document.getElementById('networthPanel');
  if (!toggle || !panel) return;
  toggle.addEventListener('click', () => {
    const open = panel.hidden;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.classList.toggle('open', open);
    if (sfx.click) sfx.click();
    // redraw the sparkline now the panel has real width (canvas was 0-sized while hidden)
    if (open) renderNetWorth();
  });
  // 7D · 30D · ALL range switch
  const range = document.getElementById('nwRange');
  if (range) range.addEventListener('click', (e) => {
    const btn = e.target.closest('.nw-range-btn');
    if (!btn) return;
    nwRangeDays = Number(btn.dataset.range) || 0;
    range.querySelectorAll('.nw-range-btn').forEach((b) => b.classList.toggle('is-on', b === btn));
    if (sfx.click) sfx.click();
    renderNetWorth();
  });
})();

// custom date picker
els.dateField.addEventListener('click', openCal);
els.calPrev.addEventListener('click', () => shiftCal(-1));
els.calNext.addEventListener('click', () => shiftCal(1));
els.calToday.addEventListener('click', () => { setPickerDate(Date.now()); sfx.click(); els.calOverlay.hidden = true; });
els.calGrid.addEventListener('click', (e) => {
  const cell = e.target.closest('.cal-cell[data-d]');
  if (!cell) return;
  setPickerDate(new Date(calView.y, calView.m, Number(cell.dataset.d), 12).getTime());
  sfx.click();
  els.calOverlay.hidden = true;
});
els.calOverlay.addEventListener('click', (e) => { if (e.target === els.calOverlay) els.calOverlay.hidden = true; });

els.editBudgetBtn.addEventListener('click', toggleBudgetEditor);
els.saveBudgetBtn.addEventListener('click', saveBudget);
els.clearBudgetBtn.addEventListener('click', clearBudget);
els.budgetInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveBudget(); });

els.editGoalBtn.addEventListener('click', toggleGoalEditor);
els.saveGoalBtn.addEventListener('click', saveGoal);
els.clearGoalBtn.addEventListener('click', clearGoal);
els.goalTargetInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveGoal(); });

els.catBudgetSave.addEventListener('click', saveCatBudget);
els.catBudgetInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveCatBudget(); });
els.mbossList.addEventListener('click', (e) => {
  const btn = e.target.closest('.mb-del');
  if (btn) removeCatBudget(btn.dataset.cat);
});

[els.list, els.recent].forEach((list) => list.addEventListener('click', (e) => {
  const row = e.target.closest('.tx-open');
  if (row) startEdit(row.dataset.id);
}));
els.entryDelete.addEventListener('click', () => { const id = editingId; closeEntry(); deleteTx(id); });
els.seeAll.addEventListener('click', () => { sfx.click(); clearSearch(); logRows = LOG_STEP; renderList(); window.goToTab('log'); });
$('logBack').addEventListener('click', () => { sfx.click(); window.goToTab('home'); });
els.budgetLeft.addEventListener('click', () => { sfx.click(); window.goToTab('quests'); els.bossPanel.scrollIntoView({ block: 'center' }); });
els.logQuery.addEventListener('input', () => { logQuery = els.logQuery.value.trim().toLowerCase(); logRows = LOG_STEP; renderList(); });
els.logMore.addEventListener('click', () => { sfx.click(); logRows += LOG_STEP; renderList(); });

els.undoBtn.addEventListener('click', takeUndo);
els.againList.addEventListener('click', (e) => { const b = e.target.closest('.again-btn'); if (b) logAgain(b.dataset.id); });
els.catPick.addEventListener('click', (e) => {
  const b = e.target.closest('.cat-btn');
  if (!b) return;
  els.category.value = b.dataset.cat;
  els.category.dispatchEvent(new Event('change'));
  sfx.click();
});

// the entry panel
$('addBtn').addEventListener('click', () => { sfx.click(); openEntry(); });
$('entryClose').addEventListener('click', () => { sfx.click(); closeEntry(); });
els.sheet.addEventListener('click', (e) => { if (e.target === els.sheet) closeEntry(); });
els.repeatInput.addEventListener('change', showWhen);
els.amount.addEventListener('input', () => {
  showAmount();
  els.againBox.classList.toggle('typed', !!els.amount.value);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || els.sheet.hidden || lockOpen()) return;
  if (els.calOverlay.hidden) closeEntry(); else els.calOverlay.hidden = true;
});
if (window.visualViewport) ['resize', 'scroll'].forEach((n) => window.visualViewport.addEventListener(n, fitPanels));
document.addEventListener('focusin', () => { if (document.body.classList.contains('low')) showField(); });   // moving to the next field with the keyboard already open
fitPanels();

// month picker (HOME and SPENDING MAP share the same month)
document.addEventListener('click', (e) => {
  const b = e.target.closest('.month-bar button');
  if (b) { sfx.click(); stepMonth(Number(b.dataset.step)); }
});

/* ---- swipe a ledger row: left → delete, right → edit (touch only) ---- */
[els.list, els.recent].forEach(function swipeRows(list) {
  const THRESH = 72;              // px past which the gesture commits
  let row = null, startX = 0, startY = 0, dx = 0, decided = false, horiz = false;
  list.addEventListener('touchstart', (e) => {
    const li = e.target.closest('.tx-item');
    if (!li) { row = null; return; }
    row = li; startX = e.touches[0].clientX; startY = e.touches[0].clientY;
    dx = 0; decided = false; horiz = false;
    row.style.transition = 'none';
  }, { passive: true });
  list.addEventListener('touchmove', (e) => {
    if (!row) return;
    const ddx = e.touches[0].clientX - startX;
    const ddy = e.touches[0].clientY - startY;
    if (!decided) {
      if (Math.abs(ddx) < 8 && Math.abs(ddy) < 8) return;
      horiz = Math.abs(ddx) > Math.abs(ddy);
      decided = true;
      if (!horiz) { row.style.transition = ''; row = null; return; }  // let the page scroll
    }
    dx = ddx;
    row.style.transform = 'translateX(' + dx + 'px)';
    row.classList.toggle('swipe-del', dx < -20);
    row.classList.toggle('swipe-edit', dx > 20);
  }, { passive: true });
  function endSwipe() {
    if (!row) return;
    const r = row, moved = dx;
    const id = r.querySelector('.tx-open').dataset.id;
    r.style.transition = 'transform .18s ease';
    r.classList.remove('swipe-del', 'swipe-edit');
    if (moved <= -THRESH && id) {
      r.style.transform = 'translateX(-110%)';
      sfx.delete && sfx.delete();
      setTimeout(() => deleteTx(id), 150);
    } else if (moved >= THRESH && id) {
      r.style.transform = '';
      startEdit(id);
    } else {
      r.style.transform = '';
    }
    row = null; dx = 0;
  }
  list.addEventListener('touchend', endSwipe, { passive: true });
  list.addEventListener('touchcancel', endSwipe, { passive: true });
});

els.filters.addEventListener('click', (e) => {
  const btn = e.target.closest('.filter-btn');
  if (!btn) return;
  currentFilter = btn.dataset.filter;
  [...els.filters.children].forEach((b) => b.classList.toggle('active', b === btn));
  sfx.click();
  logRows = LOG_STEP; renderList();
});
els.catFilter.addEventListener('change', () => { catFilterVal = els.catFilter.value; sfx.click(); logRows = LOG_STEP; renderList(); });
els.monthFilter.addEventListener('change', () => { monthFilterVal = els.monthFilter.value; sfx.click(); logRows = LOG_STEP; renderList(); });

els.mute.addEventListener('click', () => {
  state.soundOn = !state.soundOn;
  showAudio();
  save();
  if (state.soundOn) sfx.click();
});
[['sfxVol', els.sfxVol], ['musicVol', els.musicVol]].forEach(([key, el]) => {
  el.addEventListener('input', () => { state[key] = cleanVol(el.value); setVolumes(); });
  el.addEventListener('change', () => { save(); if (key === 'sfxVol') sfx.coin(); });   // let them hear the new level
});

/* ============================================================
   BOOT
============================================================ */
// everything that needs the real (decrypted) state — runs immediately for a
// plaintext save, or only after a correct PIN unlocks an encrypted one
function finishBoot() {
  migrate();   // normalise the guild + stamp legacy entries with an owner
  showAudio();
  applyTheme(state.theme);
  applyCurrency();
  setFxLabel();
  setGuildLabel();
  if (els.guildSetup) els.guildSetup.hidden = !guildOn();
  if (els.guildP1) els.guildP1.value = playerName('p1');
  if (els.guildP2) els.guildP2.value = playerName('p2');
  document.body.classList.toggle('rainbow', !!state.rainbow);
  fillCategories();
  fillCatBudgetSelect();
  fillCatFilter();
  setDateToday();
  const added = runRecurring();          // auto-log any due recurring entries
  renderAll();
  if (added) showToast('🔁 ' + added + ' RECURRING ENTR' + (added > 1 ? 'IES' : 'Y') + ' LOGGED');
  appReady = true; // from now on, completing a side quest celebrates
  // type out the first Oracle tip once the boot screen (if any) has cleared
  const boot = document.getElementById('boot');
  if (boot && !fxAnimate()) boot.remove();
  setTimeout(typeOracle, boot && boot.isConnected ? 1200 : 0);
  if (levelsChanged) { save(); showToast('★ LEVELS NOW COME FROM HABITS, NOT INCOME', true); }
  rewardBudgetMonth();
  maybeOnboard();
}
function init() {
  load();
  fillCurrencySelect();
  renderPinButtons();
  if (encryptedWrapper) {
    // the save is encrypted — gate first; finishBoot() runs after a correct PIN
    showAudio();
    showLock('unlock');
    return;
  }
  finishBoot();
  if (state.pinHash) showLock('unlock'); // legacy hash-gate (plaintext save + PIN)
}
init();

/* ---- A phone can keep the app open for days: on the first look of a new day,
   move the form to today, log what fell due and refresh the monthly numbers. */
let shownDay = todayStr();
document.addEventListener('visibilitychange', () => {
  const today = todayStr();
  if (document.hidden || !appReady || today === shownDay) return;
  if (!editingId && tsToYmd(pickerDate) === shownDay) setDateToday();
  shownDay = today;
  const added = runRecurring();
  renderAll();
  rewardBudgetMonth();
  if (added) showToast('🔁 ' + added + ' RECURRING ENTR' + (added > 1 ? 'IES' : 'Y') + ' LOGGED');
});

/* ---- Durability: ask the browser to KEEP our data ----
   Guards against eviction under storage pressure and Safari's 7-day clear of
   un-installed sites — the biggest cause of silent data loss for a local-only
   app. Auto-granted once installed as a PWA. Local API: no network, no effect
   on the offline cache. */
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted()
    .then((already) => already || navigator.storage.persist())
    .catch(() => {});
}

/* ---- PWA: service worker + "update ready" banner ---- */
if ('serviceWorker' in navigator) {
  let userWantsUpdate = false;
  let reloading = false;

  // show the banner; `worker` is the installed-but-waiting service worker
  const showBanner = (worker) => {
    if (!worker || !navigator.serviceWorker.controller) return; // first install, not an update
    els.updateBar.hidden = false;
    els.updateBtn.onclick = () => {
      userWantsUpdate = true;
      els.updateBtn.textContent = '⟳ UPDATING…';
      worker.postMessage('SKIP_WAITING');
    };
  };

  // when the new SW takes control (after the user taps refresh), reload once
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (userWantsUpdate && !reloading) { reloading = true; window.location.reload(); }
  });

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');

      // Case A: an update finished in a PREVIOUS session and is already waiting.
      // reg.waiting can be null right when register() resolves, so re-check a few times.
      const checkWaiting = () => { if (reg.waiting) { showBanner(reg.waiting); return true; } return false; };
      if (!checkWaiting()) [800, 2000, 4000].forEach((t) => setTimeout(checkWaiting, t));

      // Case B: an update installs while this page is open.
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed') showBanner(nw);  // use the worker directly (avoids reg.waiting race)
        });
      });

      // periodically look for a new deploy even without a reload
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    } catch (e) { /* unsupported / file:// */ }
  });
}

/* ============================================================
   PWA INSTALL — capture the browser's install prompt and surface
   a tidy "INSTALL APP" button inside Options. Hidden when the app
   is already installed / running standalone (or the browser can't
   install it, e.g. iOS Safari, where we leave a hint instead).
============================================================ */
(function pwaInstall() {
  const btn = els.installBtn, done = els.installDone;
  const bar = els.installBar, barBtn = els.installBarBtn, barX = els.installBarX;
  if (!btn) return;

  // already running as an installed app?
  const standalone = () =>
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;

  let deferred = null;
  const DISMISS_KEY = 'octroInstallHidden';
  const dismissed = () => { try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch (e) { return false; } };

  // Surface the banner only to an ENGAGED player (logged ≥1 entry) who hasn't
  // dismissed it — never nag a brand-new visitor or stack on the update bar.
  // Exposed so the add-entry flow can re-check the moment they log something.
  function maybeShowInstallBanner() {
    if (!bar || !deferred || standalone() || dismissed()) return;
    if (!(state.transactions && state.transactions.length >= 1)) return;
    if (els.updateBar && !els.updateBar.hidden) return;
    bar.hidden = false;
  }
  window.maybeShowInstallBanner = maybeShowInstallBanner;

  async function runInstall(trigger) {
    if (!deferred) return;
    if (trigger) trigger.disabled = true;
    deferred.prompt();
    try { await deferred.userChoice; } catch (_) {}
    deferred = null;
    btn.hidden = true;
    if (bar) bar.hidden = true;
    if (trigger) trigger.disabled = false;
  }

  // chromium fires this when the app meets installability criteria
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();          // stop the mini-infobar; we drive it ourselves
    deferred = e;
    if (!standalone()) btn.hidden = false;
    maybeShowInstallBanner();
  });

  btn.addEventListener('click', () => runInstall(btn));
  if (barBtn) barBtn.addEventListener('click', () => runInstall(barBtn));
  if (barX) barX.addEventListener('click', () => {
    if (bar) bar.hidden = true;
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch (e) {}
    if (sfx.click) sfx.click();
  });

  // fired after a successful install (button + browser UI)
  window.addEventListener('appinstalled', () => {
    deferred = null;
    btn.hidden = true;
    if (bar) bar.hidden = true;
    if (done) done.hidden = false;
    if (typeof showToast === 'function') showToast('📲 OCTROVEBOX INSTALLED!');
  });

  // iOS Safari has no beforeinstallprompt — show an Add-to-Home-Screen hint
  const ua = navigator.userAgent || '';
  const isIOS = /iphone|ipad|ipod/i.test(ua) && !window.MSStream;
  if (isIOS && !standalone() && done) {
    done.hidden = false;
    done.textContent = '📲 TO INSTALL: SHARE → ADD TO HOME SCREEN';
  } else if (standalone() && done) {
    done.hidden = false; // already installed
  }
})();

/* ---- launch shortcuts (manifest "shortcuts" deep-links) ---- */
(function handleLaunchShortcut() {
  let go;
  try { go = new URLSearchParams(location.search).get('go'); } catch (_) { return; }
  if (!go) return;
  // run after first paint so panels/handlers are wired
  window.addEventListener('load', () => setTimeout(() => {
    if (go === 'add') {
      openEntry();
    } else if (go === 'quests') {
      if (els.questScroll && els.questScroll.hidden && els.questToggle) els.questToggle.click();
      const panel = document.querySelector('.quests-panel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (go === 'backup') {
      openMemCard();
    }
    // tidy the URL so a reload doesn't repeat the action
    if (history.replaceState) history.replaceState(history.state, '', location.pathname);
  }, 350));
})();

/* ============================================================
   AMBIENT EFFECTS GATE — the starfield, weather, and floats all
   consult this. 'auto' honours the system "reduce motion" setting;
   'on'/'off' (from Options) let the user override it either way.
============================================================ */
function prefersReduce() { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
function fxAnimate() {
  const m = state.effects || 'auto';
  if (m === 'on') return true;
  if (m === 'off') return false;
  return !prefersReduce();
}
function setFxLabel() {
  if (els.fxBtn) els.fxBtn.textContent = '✨ EFFECTS: ' + (state.effects || 'auto').toUpperCase();
}

/* ============================================================
   LOW-END PERFORMANCE BUDGET — sniff weak hardware once, then let
   the canvas loops dial themselves down (fewer particles, capped
   frame rate, lighter pixel ratio) so cheap phones / old laptops
   stay smooth. Desktops with unknown specs stay full-power.
============================================================ */
const lowEnd = (() => {
  const mem = navigator.deviceMemory || 8;            // GiB, Chrome/Android only
  const cores = navigator.hardwareConcurrency || 8;
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  return mem <= 4 || cores <= 4 || (coarse && cores <= 6);
})();
// The three full-screen background canvases only need to paint when someone
// can actually see them. Skip while the tab is hidden or a full-screen mode
// (The Deep) covers them — every skipped frame is one fewer full-screen CRT
// recomposite, which is what makes scrolling feel heavy on phones.
function bgVisible() {
  return !document.hidden && !document.body.classList.contains('deep-open');
}
// Paces a background loop: on weak devices caps to `lowFps`, desktops stay
// uncapped. Returns a motion multiplier (`step`) so frame-based particle
// speed stays constant at any frame rate — 0 means "skip this frame".
function makeBgPacer(lowFps) {
  const fps = lowEnd ? lowFps : 0;                  // desktops: full-speed
  const interval = fps ? 1000 / fps : 0;
  let prev = -1e9;
  return (now) => {
    if (now - prev < interval) return 0;            // too soon → skip
    const step = prev < 0 ? 1 : Math.min(3, (now - prev) / 16.6667);
    prev = now;
    return step;
  };
}
// Backing-store scale for the full-screen background canvases: crisp on hi-DPI
// screens, but pinned to 1x on weak hardware so the extra fill-rate never
// reintroduces the lag the pacing above exists to prevent. The canvases keep
// drawing in CSS pixels; a setTransform(dpr,…) in each resize() maps those onto
// the denser backing store, and the self-heal checks compare the logical size.
function bgDpr() {
  return lowEnd ? 1 : Math.min(2, window.devicePixelRatio || 1);
}

/* ============================================================
   THEMED AMBIENT FLOATS — particles that match the active zone:
   city rain, frozen-peak snow, undersea fish, and twinkling motes
   tinted to each other biome. Replaces the old roaming buddies.
============================================================ */
(function ambientFloats() {
  const cv = document.getElementById('ambient');
  if (!cv) return;
  const ctx = cv.getContext('2d');

  // zone -> particle mode (+ palette for motes / fish). NEON CITY (Classic skin)
  // gets a driving rainstorm as its signature ambient effect.
  const MODES = {
    city:     { kind: 'rain' },
    peak:     { kind: 'snow' },
    undersea: { kind: 'fish',  cols: ['#ff9f1c', '#2fd0c0', '#ff6bc4', '#ffd23f'] },
    meadow:   { kind: 'mote',  cols: ['#86a51a', '#a9c95a', '#c3e02e'] },   // pollen, in LCD greens
    cave:     { kind: 'mote',  cols: ['#b06bff', '#2fd0c0', '#ff6bc4'] },   // crystal sparks
    desert:   { kind: 'mote',  cols: ['#ffcf7a', '#f2a765', '#ffe9c0'] },   // blowing sand
    cosmos:   { kind: 'mote',  cols: ['#ffd23f', '#ffffff', '#b06bff'] },   // stardust
  };
  let w, h, mode = null, key = '', parts = [], flash = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  // density scales with viewport AREA; phones get fewer (but bolder — see paint)
  // particles so the effect reads clearly without cluttering a small screen
  const dens = (div, min) => {
    let n = Math.max(min, Math.round((w * h) / div));
    if (w <= 600) n = Math.max(10, Math.round(n * 0.5));
    if (lowEnd) n = Math.max(8, Math.round(n * 0.55));   // thin out on weak hardware
    return n;
  };
  function build() {
    parts = [];
    if (!mode) return;
    const mob = w <= 600;
    if (mode.kind === 'rain') {                  // driving rainstorm (Classic / city)
      const n = dens(24000, 24);
      for (let i = 0; i < n; i++) parts.push({ x: Math.random() * w, y: Math.random() * h, len: rnd(10, 16), sp: rnd(4, 7) });
    } else if (mode.kind === 'snow') {
      const n = dens(14000, 38);
      for (let i = 0; i < n; i++) parts.push({ x: Math.random() * w, y: Math.random() * h, sz: rnd(mob ? 3 : 2, mob ? 6 : 4) | 0, sp: rnd(0.5, 1.6), ph: Math.random() * 6.28 });
    } else if (mode.kind === 'fish') {
      const n = mob ? 3 : Math.max(6, Math.round((w * h) / 80000));
      for (let i = 0; i < n; i++) { const dir = Math.random() < 0.5 ? 1 : -1; parts.push({ x: Math.random() * w, y: rnd(h * 0.2, h * 0.9), sp: dir * rnd(0.4, 1.1), sz: rnd(5, 9) | 0, col: pick(mode.cols), ph: Math.random() * 6.28 }); }
    } else { // mote
      const n = dens(26000, 24);
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28; const s = rnd(0.15, 0.5); parts.push({ x: Math.random() * w, y: Math.random() * h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, sz: rnd(mob ? 3 : 2, mob ? 6 : 4) | 0, col: pick(mode.cols), tw: Math.random() * 6.28 }); }
    }
  }
  function resize() {
    const W = window.innerWidth, H = window.innerHeight;
    if (!W || !H) { setTimeout(resize, 250); return; }
    const dpr = bgDpr();
    w = W; h = H; cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build();
  }
  function drawFish(p) {
    const d = p.sp > 0 ? 1 : -1, x = p.x | 0, y = p.y | 0, s = p.sz;
    ctx.fillStyle = p.col;
    ctx.fillRect(x, y, s * 2, s);                                   // body
    ctx.beginPath();                                               // tail
    if (d > 0) { ctx.moveTo(x, y + s / 2); ctx.lineTo(x - s, y); ctx.lineTo(x - s, y + s); }
    else { ctx.moveTo(x + s * 2, y + s / 2); ctx.lineTo(x + s * 2 + s, y); ctx.lineTo(x + s * 2 + s, y + s); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';                                     // eye
    ctx.fillRect(d > 0 ? x + s * 1.4 : x + s * 0.4, y + 1, 2, 2);
  }
  let painted = false;   // did we draw last frame? lets us stop clearing when idle
  function paint(step) {
    step = step || 1;
    if (w !== window.innerWidth || h !== window.innerHeight) { resize(); painted = true; }
    const off = !fxAnimate();
    const z = document.documentElement.dataset.zone || '';
    if (!off && z !== key) { key = z; mode = MODES[z] || null; build(); }
    if (off || !mode) {                          // nothing to animate — clear once, then rest
      if (painted) { ctx.clearRect(0, 0, w, h); painted = false; }
      return;
    }
    ctx.clearRect(0, 0, w, h);
    painted = true;
    if (mode.kind === 'rain') {                  // fast diagonal rain + occasional lightning
      ctx.strokeStyle = 'rgba(150,185,255,.32)';
      ctx.lineWidth = 2; ctx.beginPath();
      for (const p of parts) { p.y += p.sp * step; p.x += p.sp * 0.28 * step; if (p.y > h) { p.y = -p.len; p.x = Math.random() * w; } ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.sp * 0.5, p.y - p.len); }
      ctx.stroke();
      if (flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.12).toFixed(3) + ')'; ctx.fillRect(0, 0, w, h); flash -= 0.05 * step; }
      else if (Math.random() < 0.0006 * step) flash = 1;
    } else if (mode.kind === 'snow') {
      ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.85;
      for (const p of parts) { p.ph += 0.02 * step; p.y += p.sp * step; p.x += Math.sin(p.ph) * 0.4 * step; if (p.y > h) { p.y = -4; p.x = Math.random() * w; } ctx.fillRect(p.x | 0, p.y | 0, p.sz, p.sz); }
      ctx.globalAlpha = 1;
    } else if (mode.kind === 'fish') {
      for (const p of parts) { p.ph += 0.03 * step; p.x += p.sp * step; p.y += Math.sin(p.ph) * 0.3 * step; if (p.sp > 0 && p.x > w + 24) p.x = -24; else if (p.sp < 0 && p.x < -24) p.x = w + 24; drawFish(p); }
    } else { // mote
      for (const p of parts) {
        p.tw += 0.04 * step; p.x += p.vx * step; p.y += p.vy * step;
        if (p.x < 0) p.x = w; else if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h; else if (p.y > h) p.y = 0;
        ctx.globalAlpha = 0.35 + 0.6 * Math.abs(Math.sin(p.tw));
        ctx.fillStyle = p.col; ctx.fillRect(p.x | 0, p.y | 0, p.sz, p.sz);
      }
      ctx.globalAlpha = 1;
    }
  }
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 300));
  const pace = makeBgPacer(30);
  function loop(now) {
    if (bgVisible()) { const step = pace(now); if (step) paint(step); }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();

/* ============================================================
   CHIPTUNE BACKGROUND MUSIC (generated live, looping)
   A song is a few 32-step parts played in the order of `form`, so it runs
   30 seconds or more before it repeats. Each part is a melody ("." rest,
   "-" hold the last note) over eight chords of four steps each.
============================================================ */
const N2F = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI note -> frequency
const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (s) => PITCH[s[0]] + (s[1] === '#' ? 1 : s[1] === 'b' ? -1 : 0);
const PART_STEPS = 32;
// "C5 . E5 -" → one [midi note, length in steps] per step, or null
function readLead(str) {
  const out = [];
  let last = null;
  str.split(/[\s|]+/).filter(Boolean).forEach((s) => {
    if (s === '-') { if (last) last[1] += 1; out.push(null); return; }
    last = s === '.' ? null : [12 * (Number(s.slice(-1)) + 1) + pitch(s), 1];
    out.push(last);
  });
  return out;
}
// "Am" → bass root (E2–D#3) and the chord's third
function readChord(s) {
  const low = 36 + ((pitch(s) + 12) % 12);
  return { root: low < 40 ? low + 12 : low, third: s.endsWith('m') ? 3 : 4 };
}
function song(o) {
  const parts = {};
  Object.keys(o.parts).forEach((k) => {
    const [chords, lead] = o.parts[k];
    parts[k] = { chords: chords.split(/[\s|]+/).filter(Boolean).map(readChord), lead: readLead(lead) };
  });
  return { ...o, parts, steps: o.form.length * PART_STEPS };
}
// One original theme PER unlockable skin, in the same order as THEMES.
// Each `skin` id ties a track to its palette so picking a skin auto-plays its song.
// `vol` evens out the loudness between songs.
const TRACKS = [
  { // CLASSIC (default skin): heroic 8-bit overworld march
    name: 'CLASSIC', skin: 'default', stepMs: 170, vol: 2.7, form: 'AABACB', back: 'oompah',
    leadType: 'square', leadDur: 0.15, leadVol: 0.04,
    parts: {
      A: ['C Em F C | Am F G G', 'C5 . C5 D5  E5 . G5 .  F5 . E5 D5  C5 . G4 . | A4 . C5 E5  F5 . E5 D5  D5 . G5 F5  D5 - - .'],
      B: ['F G Em Am | F G C C', 'A5 . G5 F5  G5 . F5 D5  E5 . D5 B4  C5 - - . | A4 . C5 F5  G5 . F5 D5  E5 - D5 -  C5 - - .'],
      C: ['Am Em F C | Dm Am F G', 'E5 - - C5  B4 - - G4  A4 - C5 -  G4 - - . | D5 - - F5  E5 - - C5  A4 - C5 D5  B4 - D5 G5'],
    },
  },
  { // HANDHELD skin: bouncy lo-fi blips in A minor, thin pulse sound
    name: 'HANDHELD', skin: 'gameboy', stepMs: 140, vol: 3.4, form: 'AABBACAB', back: 'pulse',
    leadType: 'pulse25', leadDur: 0.11, leadVol: 0.045,
    parts: {
      A: ['Am Dm C Am | Am Dm G Am', 'A4 C5 E5 C5  D5 C5 A4 .  G4 A4 C5 A4  E5 D5 C5 . | A4 C5 E5 G5  F5 E5 D5 .  B4 D5 G5 D5  A4 - - .'],
      B: ['F G C Am | F G Am Am', 'C5 . A4 C5  D5 . B4 D5  E5 G5 E5 C5  A4 - . A4 | C5 . A4 C5  D5 . G5 D5  E5 D5 C5 B4  A4 - - .'],
      C: ['Dm Am Dm Am | F C E E', 'F5 . D5 .  E5 . C5 .  D5 F5 A5 F5  E5 - - . | A4 . C5 F5  G4 . C5 E5  E5 D5 B4 G#4  B4 - E5 -'],
    },
  },
  { // 16-BIT skin: lush, slow dream with sustained chords
    name: '16-BIT', skin: 'snes', stepMs: 230, vol: 2.2, form: 'AABACB', back: 'pad',
    leadType: 'triangle', leadDur: 0.5, leadVol: 0.05,
    parts: {
      A: ['F F Bb Dm | Bb C F C', '. . F5 A5  C6 . A5 F5  . . D5 F5  A5 . F5 D5 | . . D5 F5  G5 - E5 C5  F5 - - A5  G5 - - .'],
      B: ['Dm Am Bb F | Gm Dm C C', 'A5 - - F5  E5 - - C5  D5 - F5 -  C5 - - . | Bb4 - D5 G5  F5 - - D5  E5 - G5 -  C6 - - .'],
      C: ['Bb C Am Dm | Gm C F F', 'D5 - F5 Bb5  G5 - - E5  A5 - - E5  F5 - - D5 | G5 - Bb5 -  E5 - G5 -  A5 - - -  F5 - - .'],
    },
  },
  { // ARCADE skin: neon coin-op attract mode, chords sliding down by half steps
    name: 'ARCADE', skin: 'arcade', stepMs: 130, vol: 3.9, form: 'AABBACAB', back: 'drive',
    leadType: 'pulse25', leadDur: 0.1, leadVol: 0.045,
    parts: {
      A: ['Am Am G#m G#m | G G E E', 'A5 . C6 A5  E6 . C6 A5  G#5 . B5 G#5  D#6 . B5 G#5 | G5 . B5 G5  D6 . B5 G5  G#5 . B5 E6  D6 B5 G#5 .'],
      B: ['Am F C G | Am F E E', 'E5 A5 C6 A5  F5 A5 C6 A5  E5 G5 C6 G5  D5 G5 B5 . | E5 A5 C6 E6  C6 A5 F5 .  E5 G#5 B5 E6  B5 - - .'],
      C: ['Dm Dm Am Am | F G Am Am', 'D6 - A5 F5  D6 - A5 .  C6 - A5 E5  C6 - A5 . | A5 C6 F5 A5  B5 D6 G5 B5  A5 . E5 .  A5 - - .'],
    },
  },
  { // FANTASY skin: bouncy storybook romp
    name: 'FANTASY', skin: 'mario', stepMs: 150, vol: 2.8, form: 'AABACABC', back: 'oompah',
    leadType: 'square', leadDur: 0.12, leadVol: 0.04,
    parts: {
      A: ['C Am F G | C Am Dm G', 'C5 E5 G5 .  E5 C5 A4 .  F5 A5 C6 .  G5 D5 G4 . | C5 E5 G5 .  A5 G5 E5 .  F5 . D5 F5  G5 - B4 .'],
      B: ['F C G C | F C D G', 'A5 . F5 A5  G5 . E5 .  F5 D5 B4 D5  E5 - C5 . | A5 . F5 A5  G5 . E5 C5  D5 F#5 A5 F#5  G5 - - .'],
      C: ['Am Em F C | F C G C', 'C5 . A4 C5  B4 . G4 .  A4 C5 F5 .  E5 - C5 . | F5 A5 F5 C5  E5 G5 E5 .  D5 G5 B4 D5  C5 - - .'],
    },
  },
  { // UNDERSEA skin: slow, mysterious deep water, with a sparse drifting melody
    name: 'UNDERSEA', skin: 'undersea', stepMs: 185, vol: 2.1, form: 'AABACB', back: 'open',
    leadType: 'triangle', leadDur: 0.55, leadVol: 0.045,
    parts: {
      A: ['Dm Dm C Am | Bb C Dm Dm', '. . A4 C5  . D5 C5 A4  . . G4 A4  . C5 A4 G4 | . . F4 Bb4  . C5 G4 E4  A4 - - -  . . . .'],
      B: ['Gm Dm Bb C | Gm Bb Am Am', 'D5 - - Bb4  A4 - - F4  . . D5 F5  E5 - - C5 | Bb4 - D5 -  F5 - D5 -  E5 - C5 -  A4 - - .'],
      C: ['Dm F Gm Bb | C Am Dm Dm', 'A5 - - F5  . . C5 F5  D5 - - G5  . . F5 D5 | E5 - G5 -  C5 - E5 -  D5 - - -  . . . .'],
    },
  },
  { // MIDAS skin: regal golden fanfare over held chords
    name: 'MIDAS', skin: 'midas', stepMs: 195, vol: 2.4, form: 'AABACB', back: 'pad',
    leadType: 'square', leadDur: 0.2, leadVol: 0.04,
    parts: {
      A: ['C G F C | Am F G G', 'C5 E5 G5 C6  . B5 G5 E5  F5 A5 C6 F6  . C6 G5 C6 | E5 A5 C6 E6  . C6 A5 F5  D5 G5 B5 D6  . B5 G5 .'],
      B: ['F C F G | F Em Dm G', 'A5 - F5 A5  G5 - E5 G5  F5 - A5 C6  B5 - - . | C6 - A5 F5  B5 - G5 E5  A5 - F5 D5  G5 - - .'],
      C: ['Am Em F C | F G C C', 'C6 - - A5  B5 - - G5  A5 - F5 -  G5 - - . | A5 C6 F5 A5  B5 D6 G5 B5  C6 - - G5  C6 - - .'],
    },
  },
].map(song);
// The Deep has its own slow song per floor
const DEEP_TRACKS = {
  trading: song({
    stepMs: 380, vol: 2.5, form: 'AAB', back: 'open', leadType: 'triangle', leadDur: 0.5, leadVol: 0.045,
    parts: {
      A: ['C C G Am | F C Dm G', 'C5 E5 G5 C6  . G5 E5 C5  . . D5 G5  E5 - C5 . | F5 - A5 .  G5 - E5 .  D5 F5 A5 -  G5 - - .'],
      B: ['Am Em F C | Dm Am G G', 'E5 - - C5  B4 - - G4  A4 - C5 -  E5 - - . | F5 - D5 .  C5 - E5 .  D5 - B4 -  G4 - - .'],
    },
  }),
  invest: song({
    stepMs: 420, vol: 2.5, form: 'AAB', back: 'open', leadType: 'triangle', leadDur: 0.5, leadVol: 0.045,
    parts: {
      A: ['Em C G D | Em C D D', 'E5 G5 B5 D6  C6 B5 G5 E5  D5 - G5 .  A5 - F#5 . | E5 G5 B5 -  C6 - G5 E5  F#5 - A5 -  D5 - - .'],
      B: ['G D Am Em | C G D B', 'B5 - - G5  A5 - - F#5  E5 - A5 C6  B5 - - . | G5 - E5 -  D5 - G5 -  F#5 - D5 -  B4 - D#5 F#5'],
    },
  }),
  debt: song({
    stepMs: 470, vol: 2.5, form: 'AAB', back: 'open', leadType: 'triangle', leadDur: 0.6, leadVol: 0.045,
    parts: {
      A: ['Gm Gm Eb D | Gm Cm D D', 'G4 - Bb4 -  D5 - Bb4 -  G4 - Eb4 .  F#4 - A4 . | G4 - Bb4 D5  Eb5 - C5 .  D5 - - C5  A4 - F#4 .'],
      B: ['Cm Gm Ab Eb | Cm Gm D D', 'Eb5 - - C5  D5 - - Bb4  C5 - Ab4 -  Bb4 - G4 . | C5 - Eb5 G5  D5 - Bb4 .  A4 - C5 -  F#4 - - .'],
    },
  }),
};
function curTrack() { return TRACKS[state.musicTrack] || TRACKS[0]; }

// a thin 25% pulse wave: its overtones are what a phone speaker can still play
const pulseWaves = new WeakMap();
function pulse25(ctx) {
  let w = pulseWaves.get(ctx);
  if (!w) {
    const re = new Float32Array(32), im = new Float32Array(32);
    for (let n = 1; n < 32; n++) re[n] = Math.sin(Math.PI * n / 4) * 2 / (n * Math.PI);
    w = ctx.createPeriodicWave(re, im);
    pulseWaves.set(ctx, w);
  }
  return w;
}
function mNote(out, t, midi, dur, type, vol) {
  const ctx = out.context, osc = ctx.createOscillator(), g = ctx.createGain();
  if (type === 'pulse25') osc.setPeriodicWave(pulse25(ctx)); else osc.type = type;
  osc.frequency.value = N2F(midi);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(out);
  osc.start(t); osc.stop(t + dur + 0.03);
}
function playStep(s, step, t, out) {
  const part = s.parts[s.form[Math.floor(step / PART_STEPS)]];
  const i = step % PART_STEPS, beat = i % 4, sec = s.stepMs / 1000;
  const { root, third } = part.chords[i >> 2];
  // every low note also sounds an octave or more up, so small speakers carry it
  if (s.back === 'pad' || s.back === 'open') {
    if (beat === 0) {
      const dur = sec * 4 * 1.15;
      const notes = s.back === 'pad' ? [12, 12 + third, 19] : [12, 19, 24];
      mNote(out, t, root, dur, 'triangle', 0.04);
      notes.forEach((n) => mNote(out, t, root + n, dur, 'pulse25', 0.02));
    }
  } else {
    const up = s.back === 'drive' ? 0 : s.back === 'pulse' ? (beat === 2 ? 7 : 0) : (beat % 2 ? 7 : 0);
    mNote(out, t, root + up, sec * 0.85, 'triangle', 0.05);
    mNote(out, t, root + up + 12, sec * 0.7, 'pulse25', 0.028);
  }
  const m = part.lead[i];
  if (m) mNote(out, t, m[0], s.leadDur + (m[1] - 1) * sec, s.leadType, s.leadVol);
  // now and then a high sparkle, always a note of the current chord
  if (Math.random() < 0.15) mNote(out, t, root + 48 + [0, third, 7][Math.floor(Math.random() * 3)], 0.3, 'sine', 0.018);
}

// Notes are booked a little ahead on the audio clock, so a busy screen can't make the beat stumble.
const player = { song: null, timer: null, out: null, step: 0, next: 0 };
function pumpSong() {
  const p = player, now = audioCtx.currentTime;
  if (p.next < now) p.next = now + 0.05;
  while (p.next < now + 0.25) {
    playStep(p.song, p.step, p.next, p.out);
    p.step = (p.step + 1) % p.song.steps;
    p.next += p.song.stepMs / 1000;
  }
}
function stopSong() {
  const { out, timer } = player;
  if (!player.song) return;
  clearInterval(timer);
  player.song = player.timer = player.out = null;
  out.gain.setTargetAtTime(0, audioCtx.currentTime, 0.03);   // fade, so held notes don't click or linger
  setTimeout(() => out.disconnect(), 400);
}
// One place decides what should be playing: nothing, the skin's song, or The Deep's.
function syncMusic() {
  const want = !state.musicOn || document.hidden || lockOpen() ? null
    : document.body.classList.contains('deep-open') ? (DEEP_TRACKS[state.deepFloor] || DEEP_TRACKS.trading)
      : curTrack();
  if (want === player.song) return;
  stopSong();
  if (!want) return;
  try {
    const ctx = getAudio();
    const out = ctx.createGain();
    out.gain.value = want.vol;
    out.connect(musicOut);
    Object.assign(player, { song: want, out, step: 0, next: 0 });
    pumpSong();
    player.timer = setInterval(pumpSong, 60);
  } catch (e) { /* audio unavailable */ }
}
function setMusicLabel() { els.music.textContent = state.musicOn ? ('♫ ' + curTrack().name) : '♫ MUSIC: OFF'; }
// a track is locked until its related skin is unlocked (CLASSIC/default is always free)
function trackUnlocked(tk) {
  if (!tk || !tk.skin || tk.skin === 'default') return true;
  const th = THEMES.find((t) => t.id === tk.skin);
  return th ? themeUnlocked(th) : true;
}
function cycleMusic() {
  if (!state.musicOn) {
    state.musicOn = true;
    state.musicTrack = 0; // CLASSIC (default skin) is always available
  } else {
    // advance to the next UNLOCKED track; wrap round to OFF past the last one
    let i = state.musicTrack;
    do { i += 1; } while (i < TRACKS.length && !trackUnlocked(TRACKS[i]));
    if (i >= TRACKS.length) { state.musicOn = false; state.musicTrack = 0; }
    else state.musicTrack = i;
  }
  save();
  setMusicLabel();
  syncMusic();
}
els.music.addEventListener('click', cycleMusic);
// if a saved track points at a now-locked skin (e.g. after a restore), fall back to CLASSIC
if (!trackUnlocked(curTrack())) state.musicTrack = 0;
setMusicLabel();

// stop the music loop when the app is hidden/backgrounded; resume if it was on
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    syncMusic();
    if (audioCtx && audioCtx.state === 'running') audioCtx.suspend();
    lock.hiddenAt = Date.now();
  } else {
    // re-lock if a PIN is set and we were away long enough
    if (state.pinHash && els.lockOverlay.hidden && lock.hiddenAt && Date.now() - lock.hiddenAt > AUTO_LOCK_MS) {
      showLock('unlock');
    }
    syncMusic();   // stays silent behind the lock screen; resumes after unlock
  }
});
// browsers block audio until a gesture — if music was on last session, start on
// first interaction, but NOT while the PIN screen is up (taps there are for the
// keypad; we don't want music kicking in over the click sounds)
if (state.musicOn) {
  const kick = () => {
    if (lockOpen()) return;   // ignore PIN-pad taps; wait for a gesture after unlock
    syncMusic();
    window.removeEventListener('pointerdown', kick);
    window.removeEventListener('keydown', kick);
  };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
}

/* ============================================================
   PARALLAX STARFIELD (behind everything)
============================================================ */
(function starfield() {
  const cv = document.getElementById('stars');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const COLORS = ['#ffffff', '#ffffff', '#ffd23f', '#4fa9ff', '#b06bff'];
  let w, h, stars, needPaint = true;
  function resize() {
    const W = window.innerWidth, H = window.innerHeight;
    if (!W || !H) { setTimeout(resize, 250); return; } // mobile viewport not ready yet — retry
    const dpr = bgDpr();
    w = W; h = H; cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    needPaint = true;
    let count = Math.max(28, Math.round((w * h) / 14000));
    if (lowEnd) count = Math.max(18, Math.round(count * 0.55));
    stars = [];
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * w, y: Math.random() * h,
        s: Math.random() < 0.85 ? 1 : 2,
        sp: 0.12 + Math.random() * 0.5,
        c: COLORS[Math.floor(Math.random() * COLORS.length)],
        tw: Math.random() * Math.PI * 2,
      });
    }
  }
  // day/night phase from the user's real local time
  function phaseInfo() {
    const d = new Date();
    const hf = d.getHours() + d.getMinutes() / 60;
    let p;
    if (hf >= 5 && hf < 7.5) p = 'dawn';
    else if (hf >= 7.5 && hf < 17) p = 'day';
    else if (hf >= 17 && hf < 19.5) p = 'dusk';
    else p = 'night';
    const cfg = {
      dawn:  { sky: '255,158,107', skyA: 0.34, starMul: 0.5,  body: 'sun',  bodyCol: '#ffd27a' },
      day:   { sky: '91,139,224',  skyA: 0.30, starMul: 0.16, body: 'sun',  bodyCol: '#fff1a8' },
      dusk:  { sky: '255,111,145', skyA: 0.34, starMul: 0.55, body: 'sun',  bodyCol: '#ff9e6b' },
      night: { sky: '26,26,85',    skyA: 0.22, starMul: 1,    body: 'moon', bodyCol: '#e8e8ff' },
    }[p];
    return Object.assign({ hf, name: p }, cfg);
  }
  // a pixel sun or moon, 7×7 cells
  const DISC = ['..xxx..', '.xxxxx.', 'xxxxxxx', 'xxxxxxx', 'xxxxxxx', '.xxxxx.', '..xxx..'];
  const MOON = ['..xxx..', '.xxsxx.', 'xsxxxxs', 'xxxxsxx', 'xxsxxxx', '.xxxxs.', '..xxx..'];
  function drawBody(type, x, y, col) {
    (type === 'moon' ? MOON : DISC).forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch === '.') return;
      ctx.fillStyle = ch === 's' ? '#a9a9d0' : col;
      ctx.fillRect(Math.round(x) + (i - 3) * 4, Math.round(y) + (j - 3) * 4, 4, 4);
    }));
  }
  let lastPhase = '', lastZone = '';
  function paint(animate, step) {
    step = step || 1;
    ctx.clearRect(0, 0, w, h);
    const ph = phaseInfo();
    // tag the page so CSS can tint the whole background by phase (visible on mobile
    // where panels cover most of the canvas)
    if (ph.name !== lastPhase) { lastPhase = ph.name; document.documentElement.dataset.daynight = ph.name; }
    // sky tint (top glow) for the time of day
    const open = ZONE_SKY[document.documentElement.dataset.zone] ?? 1;
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.5);
    g.addColorStop(0, `rgba(${ph.sky},${ph.skyA * open})`);
    g.addColorStop(1, `rgba(${ph.sky},0)`);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h * 0.5);
    // sun / moon positioned by time of day
    const frac = ph.hf / 24;
    // it climbs on the left before noon and sinks on the right after, clear of the title
    // (phones have no room beside the title, so there it stays in the corner)
    const side = w < 700 ? Math.round(frac) : frac < .5 ? .03 + .3 * frac : .82 + .3 * (frac - .5);
    if (open) drawBody(ph.body, clamp(side * w, 22, w - 22), 66 + 26 * Math.cos(frac * 2 * Math.PI), document.documentElement.dataset.zone === 'meadow' ? '#a9c95a' : ph.bodyCol);
    // stars (dimmer by day, and dimmer in low zones — they blaze in THE COSMOS)
    const zmul = ZONE_STAR[document.documentElement.dataset.zone] || 1;
    for (const st of stars) {
      if (animate) { st.y += st.sp * step; if (st.y > h) { st.y = -2; st.x = Math.random() * w; } st.tw += 0.05 * step; }
      ctx.globalAlpha = Math.min(1, (animate ? 0.45 + 0.55 * Math.abs(Math.sin(st.tw)) : 0.8) * (open ? ph.starMul : 1) * zmul);
      ctx.fillStyle = st.c;
      ctx.fillRect(st.x | 0, st.y | 0, st.s, st.s);
    }
    ctx.globalAlpha = 1;
  }
  const pace = makeBgPacer(30);
  function loop(now) {
    // nothing to show while hidden or diving — skip the full-screen repaint
    if (!bgVisible()) { requestAnimationFrame(loop); return; }
    // self-heal: mobile browsers can settle the viewport after load without a
    // usable resize event, leaving the canvas 0x0 or stale — fix it every frame
    if (w !== window.innerWidth || h !== window.innerHeight) resize();
    if (fxAnimate()) {
      const step = pace(now);      // capped/scaled twinkle+drift (uncapped on desktop)
      if (step) paint(true, step);
    } else {
      // static stars: they only change with the skin, when the day/night phase flips or
      // on resize, so redraw then instead of burning a full repaint each frame
      const z = document.documentElement.dataset.zone;
      if (needPaint || z !== lastZone || phaseInfo().name !== lastPhase) { paint(false, 1); needPaint = false; lastZone = z; }
    }
    requestAnimationFrame(loop);
  }
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 300));
  requestAnimationFrame(loop);
})();

/* ============================================================
   BUDGET WEATHER (foreground particles, driven by data-weather)
============================================================ */
(function weather() {
  const cv = document.getElementById('weather');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  let w, h, mode = '', drops = [], clouds = [], flash = 0;
  function newDrop() {
    return { x: Math.random() * w, y: Math.random() * -h, len: (mode === 'storm' ? 14 : 9) + Math.random() * 8, sp: (mode === 'storm' ? 10 : 6) + Math.random() * 5 };
  }
  function build() {
    let rain = mode === 'rain' ? Math.round(w / 14) : mode === 'storm' ? Math.round(w / 7) : 0;
    if (lowEnd) rain = Math.round(rain * 0.6);
    drops = []; for (let i = 0; i < rain; i++) { const d = newDrop(); d.y = Math.random() * h; drops.push(d); }
    const cloud = mode === 'cloud' ? 3 : mode === 'storm' ? 5 : 0;
    clouds = []; for (let i = 0; i < cloud; i++) clouds.push({ x: Math.random() * w, y: 20 + Math.random() * h * 0.28, sp: 0.08 + Math.random() * 0.18, s: 46 + Math.random() * 70 });
  }
  function resize() {
    const W = window.innerWidth, H = window.innerHeight;
    if (!W || !H) { setTimeout(resize, 250); return; }
    const dpr = bgDpr();
    w = W; h = H; cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    build();
  }
  let painted = false;   // did we draw last frame? lets us stop clearing when idle
  function paint(step) {
    step = step || 1;
    if (w !== window.innerWidth || h !== window.innerHeight) { resize(); painted = true; }
    const off = !fxAnimate();
    const m = document.documentElement.dataset.weather || 'clear';
    if (!off && m !== mode) { mode = m; build(); }
    if (off || m === 'clear') {                  // nothing to draw — clear once, then rest
      if (painted) { ctx.clearRect(0, 0, w, h); painted = false; }
      return;
    }
    ctx.clearRect(0, 0, w, h);
    painted = true;
    // drifting pixel clouds
    if (clouds.length) {
      ctx.fillStyle = mode === 'storm' ? 'rgba(70,78,104,0.16)' : 'rgba(150,160,190,0.12)';
      clouds.forEach((c) => {
        c.x += c.sp * step; if (c.x - c.s > w) c.x = -c.s;
        ctx.fillRect(c.x | 0, c.y | 0, c.s, (c.s * 0.4) | 0);
        ctx.fillRect((c.x + c.s * 0.3) | 0, (c.y - c.s * 0.16) | 0, (c.s * 0.5) | 0, (c.s * 0.34) | 0);
      });
    }
    // falling pixel rain
    if (drops.length) {
      ctx.strokeStyle = mode === 'storm' ? 'rgba(150,185,255,0.5)' : 'rgba(130,170,255,0.38)';
      ctx.lineWidth = 2; ctx.beginPath();
      drops.forEach((d) => {
        d.y += d.sp * step; d.x += d.sp * 0.3 * step;
        if (d.y > h) { d.y = -d.len; d.x = Math.random() * w; }
        ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.sp * 0.6, d.y - d.len);
      });
      ctx.stroke();
    }
    // storm lightning flash (visual only — never plays uninvited audio)
    if (mode === 'storm') {
      if (flash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.22).toFixed(3) + ')'; ctx.fillRect(0, 0, w, h); flash -= 0.06 * step; }
      else if (Math.random() < 0.004 * step) flash = 1;
    }
  }
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 300));
  // loop skips while hidden/diving and idle-clears on clear weather; paces on
  // weak devices (desktops stay full-speed) with time-scaled motion
  const pace = makeBgPacer(30);
  function loop(now) {
    if (bgVisible()) { const step = pace(now); if (step) paint(step); }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();


/* ============================================================
   BOT LAB — paper-trading bots on REAL market data
   --------------------------------------------------------------
   A self-contained module: pick an instrument + a bot strategy, pull five
   years of real daily prices from Yahoo Finance, then run the strategy as
   a paper trader from a virtual 10,000. Kept honest on purpose:
   - signals warm up on older prices, so a short range still trades;
   - a signal at one close is only traded at the NEXT close;
   - both sides pay fees and get dividends (adjusted close);
   - every reading comes with how often it was right before.
   Strictly simulated — it never places a real order or moves money.
============================================================ */
(function botLab() {
  const runBtn = document.getElementById('botRun');
  if (!runBtn) return;

  const elMarket = document.getElementById('botMarket');
  const elCoin = document.getElementById('botCoin');
  const elStrat = document.getElementById('botStrat');
  const elRange = document.getElementById('botRange');
  const elCcy = document.getElementById('botCcy');
  const elCcyWrap = document.getElementById('botCcyWrap');
  const elParams = document.getElementById('botParams');
  const elStatus = document.getElementById('botStatus');
  const elResult = document.getElementById('botResult');
  const elPrice = document.getElementById('botPrice');
  const elSignal = document.getElementById('botSignal');
  const elChart = document.getElementById('botChart');
  const elStats = document.getElementById('botStats');
  const elStatsMore = document.getElementById('botStatsMore');
  const elVerdict = document.getElementById('botVerdict');
  const elTrack = document.getElementById('botTrack');
  const elOutlook = document.getElementById('botOutlook');
  const elRisk = document.getElementById('botRisk');
  const elLog = document.getElementById('botLog');

  const START_CASH = 10000;     // virtual paper capital
  const FEES = { gold: [0.001, 0.001], id: [0.0015, 0.0025] };   // buy, sell; an IDX sale includes 0.1% tax
  const DAY = 864e5;
  const QUARTER = 63, AHEAD = 20, READ_BARS = 120;               // in trading days
  const FALLBACK_IDR = 16000;   // approx USD→IDR used only if the FX feed is unreachable
  let runToken = 0;             // guards against a stale fetch overwriting a newer run

  // Yahoo blocks direct browser calls, so requests go through our own
  // private Cloudflare Worker (cloudflare-worker.js), locked to this site's origin
  // and to Yahoo only. If it fails, the lab shows labelled synthetic data.
  const PROXIES = [OWN_PROXY];

  // two markets: gold & precious metals (USD) and Indonesia / IHSG (IDR).
  // both pull real candles from Yahoo Finance via a CORS proxy (Yahoo blocks
  // direct browser calls); keyless on our side.
  const MARKETS = {
    // Yahoo quotes precious metals per troy ounce and copper per pound; `g` is
    // the grams in that native unit so we can show a per-gram price (divide).
    gold: { label: '🪙 GOLD & METALS', ccy: 'USD', items: [
      { id: 'GC=F', sym: 'GOLD',  name: 'Gold / g', g: 31.1035 },
      { id: 'SI=F', sym: 'SILVER', name: 'Silver / g', g: 31.1035 },
      { id: 'PL=F', sym: 'PLATINUM', name: 'Platinum / g', g: 31.1035 },
      { id: 'PA=F', sym: 'PALLADIUM', name: 'Palladium / g', g: 31.1035 },
      { id: 'HG=F', sym: 'COPPER', name: 'Copper / g', g: 453.592 },
    ] },
    id: { label: '📈 INDONESIA', ccy: 'IDR', items: [
      { id: '^JKSE',   sym: 'IHSG', name: 'Jakarta Composite', index: true },
      { id: 'BBCA.JK', sym: 'BBCA', name: 'Bank Central Asia' },
      { id: 'BBRI.JK', sym: 'BBRI', name: 'Bank Rakyat Indonesia' },
      { id: 'BMRI.JK', sym: 'BMRI', name: 'Bank Mandiri' },
      { id: 'TLKM.JK', sym: 'TLKM', name: 'Telkom Indonesia' },
      { id: 'ASII.JK', sym: 'ASII', name: 'Astra International' },
      { id: 'GOTO.JK', sym: 'GOTO', name: 'GoTo Gojek Tokopedia' },
      { id: 'ANTM.JK', sym: 'ANTM', name: 'Aneka Tambang' },
    ] },
  };
  const findItem = (mkt, id) => (MARKETS[mkt] ? MARKETS[mkt].items : []).find((i) => i.id === id);
  const RANGES = [
    { v: 30,  label: '30 DAYS' },
    { v: 90,  label: '90 DAYS' },
    { v: 365, label: '1 YEAR' },
  ];
  // each strategy declares its tunable params (label + default + min/max)
  const STRATS = {
    sma:      { name: 'SMA CROSSOVER', params: [
      { k: 'fast', label: 'FAST', def: 10, min: 2, max: 60 },
      { k: 'slow', label: 'SLOW', def: 30, min: 5, max: 200 } ] },
    rsi:      { name: 'RSI REVERSION', params: [
      { k: 'low',  label: 'BUY <',  def: 30, min: 5,  max: 49 },
      { k: 'high', label: 'SELL >', def: 70, min: 51, max: 95 } ] },
    breakout: { name: 'BREAKOUT', params: [
      { k: 'look', label: 'LOOKBACK', def: 20, min: 3, max: 90 } ] },
    dip:      { name: 'BUY THE DIP', params: [
      { k: 'dip', label: 'DIP %', def: 5, min: 1, max: 30 },
      { k: 'rip', label: 'TAKE %', def: 8, min: 1, max: 40 } ] },
  };

  /* ---- price formatting by market currency (app currency is separate) ---- */
  function money(v, ccy, isIndex) {
    if (ccy === 'IDR') {
      if (isIndex) return v.toLocaleString('id-ID', { maximumFractionDigits: 0 });   // index points
      return 'Rp' + v.toLocaleString('id-ID', { maximumFractionDigits: v < 100 ? 2 : 0 });
    }
    if (v >= 1000) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 0 });
    if (v >= 1)    return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 6 });
  }
  const pct = (v) => (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
  const dstr = (t) => { const d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate(); };

  /* ---- indicators ---- */
  function smaAt(p, i, n) { if (i + 1 < n) return null; let s = 0; for (let k = i - n + 1; k <= i; k++) s += p[k]; return s / n; }
  function rsiSeries(p, period) {
    const out = new Array(p.length).fill(null);
    let gain = 0, loss = 0;
    for (let i = 1; i < p.length; i++) {
      const ch = p[i] - p[i - 1], g = Math.max(0, ch), l = Math.max(0, -ch);
      if (i <= period) {
        gain += g; loss += l;
        if (i === period) { gain /= period; loss /= period; out[i] = 100 - 100 / (1 + (loss === 0 ? 100 : gain / loss)); }
      } else {
        gain = (gain * (period - 1) + g) / period; loss = (loss * (period - 1) + l) / period;
        out[i] = 100 - 100 / (1 + (loss === 0 ? 100 : gain / loss));
      }
    }
    return out;
  }

  /* ---- strategies: price[] -> desired position[] (0 flat, 1 long) ---- */
  function signals(strat, prices, prm) {
    const pos = new Array(prices.length).fill(0);
    let cur = 0;
    if (strat === 'sma') {
      for (let i = 0; i < prices.length; i++) {
        const f = smaAt(prices, i, prm.fast), s = smaAt(prices, i, prm.slow);
        if (f != null && s != null) cur = f > s ? 1 : 0;
        pos[i] = cur;
      }
    } else if (strat === 'rsi') {
      const r = rsiSeries(prices, 14);
      for (let i = 0; i < prices.length; i++) {
        if (r[i] != null) { if (r[i] < prm.low) cur = 1; else if (r[i] > prm.high) cur = 0; }
        pos[i] = cur;
      }
    } else if (strat === 'breakout') {
      for (let i = 0; i < prices.length; i++) {
        if (i >= prm.look) {
          let hi = -Infinity, lo = Infinity;
          for (let k = i - prm.look; k < i; k++) { if (prices[k] > hi) hi = prices[k]; if (prices[k] < lo) lo = prices[k]; }
          if (prices[i] > hi) cur = 1; else if (prices[i] < lo) cur = 0;
        }
        pos[i] = cur;
      }
    } else if (strat === 'dip') {
      for (let i = 0; i < prices.length; i++) {
        const m = smaAt(prices, i, 20);
        if (m != null) { if (prices[i] < m * (1 - prm.dip / 100)) cur = 1; else if (prices[i] > m * (1 + prm.rip / 100)) cur = 0; }
        pos[i] = cur;
      }
    }
    return pos;
  }

  /* ---- paper trading from bar `from` to bar `to`. pos[i] is what the bot wants
     after seeing close i, so it can act at close i+1 at the earliest.
     p = price as quoted, a = price with dividends put back in. ---- */
  function backtest(series, pos, from, to, fees) {
    const [buyFee, sellFee] = fees;
    let cash = START_CASH, units = 0, entry = null, wins = 0, rt = 0;
    const trades = [], equity = [], hold = [];
    const holdUnits = START_CASH * (1 - buyFee) / series[from].a;
    for (let i = from; i <= to; i++) {
      const { t, p, a } = series[i], want = pos[i - 1];
      if (want === 1 && units === 0) {
        entry = { cash, p };
        units = cash * (1 - buyFee) / a; cash = 0;
        trades.push({ t, side: 'BUY', price: p });
      } else if (want === 0 && units > 0) {
        cash = units * a * (1 - sellFee); units = 0;
        rt++; if (cash > entry.cash) wins++;
        trades.push({ t, side: 'SELL', price: p, pnl: (cash / entry.cash - 1) * 100 });
      }
      equity.push(cash + units * a);
      hold.push(holdUnits * a);
    }
    const gain = (e) => (e[e.length - 1] / START_CASH - 1) * 100;
    return {
      equity, hold, trades, ret: gain(equity), holdRet: gain(hold),
      nTrades: trades.length, winRate: rt ? (wins / rt) * 100 : 0, rt,
      mdd: worstFall(equity), holdMdd: worstFall(hold), inPosition: units > 0,
    };
  }
  function worstFall(line) {
    let peak = -Infinity, worst = 0;
    for (const v of line) { if (v > peak) peak = v; worst = Math.max(worst, (peak - v) / peak); }
    return worst * 100;
  }
  // bars a strategy needs before its first signal means anything
  const warmup = (strat, prm) => (strat === 'sma' ? prm.slow : strat === 'breakout' ? prm.look + 1 : 21);

  /* ---- the bot over all the history we have: once end to end, and quarter by
     quarter, because one lucky stretch can carry a whole backtest ---- */
  function trackRecord(series, pos, first, fees) {
    const end = series.length - 1;
    let quarters = 0, better = 0;
    for (let to = end; to - QUARTER >= first; to -= QUARTER) {
      const q = backtest(series, pos, to - QUARTER, to, fees);
      quarters++; if (q.ret > q.holdRet + 0.05) better++;
    }
    const all = backtest(series, pos, first, end, fees);
    return { ...all, quarters, better, years: (series[end].t - series[first].t) / DAY / 365.25 };
  }
  // what the price did after this same reading in the past, next to any other day
  function readRecord(series, bias) {
    let n = 0, up = 0, all = 0, allUp = 0;
    for (let e = READ_BARS; e + AHEAD < series.length; e += 5) {
      const rose = series[e + AHEAD].a > series[e].a;
      all++; if (rose) allUp++;
      if (analyze(series.slice(e - READ_BARS + 1, e + 1)).bias === bias) { n++; if (rose) up++; }
    }
    return { n, up: n ? up / n * 100 : 0, any: all ? allUp / all * 100 : 0 };
  }

  /* ---- on-device trend analysis: a plain-language read of PAST price action.
     Not a forecast — it just summarises trend, momentum, volatility and the
     nearest support/resistance into a bullish/neutral/bearish bias. ---- */
  function stdev(arr) {
    const n = arr.length;
    if (n < 2) return 0;
    const m = arr.reduce((s, v) => s + v, 0) / n;
    return Math.sqrt(arr.reduce((s, v) => s + (v - m) * (v - m), 0) / (n - 1));
  }
  function analyze(series) {
    const prices = series.map((d) => d.p);
    const n = prices.length;
    const last = prices[n - 1];
    // shrink the MA windows for short histories so they always resolve
    const wS = Math.min(20, Math.max(5, Math.floor(n / 3)));
    const wL = Math.min(50, Math.max(wS + 5, Math.floor(n / 1.5)));
    const smaS = smaAt(prices, n - 1, wS);
    const smaL = smaAt(prices, n - 1, wL);
    // trend slope: % change of the short MA over its recent half
    const back = Math.min(n - 1, Math.max(3, Math.round(wS / 2)));
    const smaSPrev = smaAt(prices, n - 1 - back, wS);
    const slopePct = (smaS != null && smaSPrev) ? (smaS / smaSPrev - 1) * 100 : 0;
    // momentum: latest RSI(14) + last-week push
    const rsiArr = rsiSeries(prices, 14);
    let rsi = null;
    for (let i = rsiArr.length - 1; i >= 0; i--) { if (rsiArr[i] != null) { rsi = rsiArr[i]; break; } }
    const wk = Math.min(n - 1, 5);
    const recRet = (last / prices[n - 1 - wk] - 1) * 100;
    // volatility: stdev of daily returns over the last ~30 bars
    const rets = [];
    for (let i = Math.max(1, n - 30); i < n; i++) rets.push(prices[i] / prices[i - 1] - 1);
    const volPct = stdev(rets) * 100;
    // support / resistance from the fetched window
    let hi = -Infinity, lo = Infinity;
    for (const p of prices) { if (p > hi) hi = p; if (p < lo) lo = p; }
    const toHi = (hi / last - 1) * 100;   // upside room to resistance
    const toLo = (1 - lo / last) * 100;   // downside room to support

    // combine the signals into a -100..100 bias score
    let score = 0;
    if (smaS != null) score += last > smaS ? 18 : -18;
    if (smaL != null) score += last > smaL ? 16 : -16;
    if (smaS != null && smaL != null) score += smaS > smaL ? 14 : -14;  // golden / death alignment
    score += clamp(slopePct * 6, -22, 22);                              // trend steepness
    score += clamp(recRet * 1.5, -16, 16);                             // recent push
    if (rsi != null) {
      if (rsi >= 70) score -= 8;          // overbought — chasing risk
      else if (rsi >= 55) score += 10;    // healthy momentum
      else if (rsi <= 30) score += 4;     // oversold — possible bounce
      else if (rsi < 45) score -= 10;     // weak
    }
    score = clamp(score, -100, 100);
    const bias = score > 22 ? 'BULLISH' : score < -22 ? 'BEARISH' : 'NEUTRAL';
    return { last, smaS, smaL, wS, wL, slopePct, rsi, recRet, volPct, hi, lo, toHi, toLo, score, bias };
  }
  function trendWord(a) {
    // the average lags: when price has already crossed it, say it is turning
    if (a.slopePct > 0.4) return a.bias === 'BEARISH' ? ['TURNING DOWN', 'bad', '📉', 'turning down'] : ['UPTREND', 'good', '📈', 'in an uptrend'];
    if (a.slopePct < -0.4) return a.bias === 'BULLISH' ? ['TURNING UP', 'good', '📈', 'turning up'] : ['DOWNTREND', 'bad', '📉', 'in a downtrend'];
    return ['SIDEWAYS', 'warn', '➡️', 'moving sideways'];
  }
  function rsiWord(r) {
    if (r == null) return ['—', ''];
    if (r >= 70) return ['OVERBOUGHT', 'warn'];
    if (r >= 55) return ['STRONG', 'good'];
    if (r <= 30) return ['OVERSOLD', 'warn'];
    if (r < 45) return ['WEAK', 'bad'];
    return ['NEUTRAL', ''];
  }
  function volWord(v) {
    if (v >= 3) return ['HIGH', 'bad'];
    if (v >= 1.5) return ['MEDIUM', 'warn'];
    return ['LOW', 'good'];
  }
  // Checks every 5 days look 20 days ahead, so about four of them share one stretch
  // of prices: the gap must beat what luck gives that smaller number of tries.
  function readVerdict(a, rec) {
    if (!rec) return 'Sample data: nothing to check this against.';
    if (rec.n < 20) return 'Too few similar moments in the past to judge this reading.';
    const base = `After ${rec.n} readings like this, the price was higher 20 trading days later ${rec.up.toFixed(0)}% of the time. On any day: ${rec.any.toFixed(0)}%. `;
    if (a.bias === 'NEUTRAL') return base;
    const edge = a.bias === 'BULLISH' ? rec.up - rec.any : rec.any - rec.up;
    const luck = 100 / Math.sqrt(rec.n / 4);
    return base + (edge > luck ? 'More than luck usually gives, but only in the past.' : 'No better than chance.');
  }
  function renderOutlook(a, fmtP, sym, rec) {
    const [tw, ttone, tico, tphrase] = trendWord(a);
    const [rw, rtone] = rsiWord(a.rsi);
    const [vw, vtone] = volWord(a.volPct);
    const biasTone = a.bias === 'BULLISH' ? 'good' : a.bias === 'BEARISH' ? 'bad' : 'warn';
    const aboveBoth = a.smaS != null && a.smaL != null && a.last > a.smaS && a.last > a.smaL;
    const belowBoth = a.smaS != null && a.smaL != null && a.last < a.smaS && a.last < a.smaL;
    const maPhrase = aboveBoth ? `trading above both its ${a.wS}- and ${a.wL}-day averages`
      : belowBoth ? `trading below both its ${a.wS}- and ${a.wL}-day averages`
      : 'hovering around its moving averages';
    const guidance = a.bias === 'BULLISH' ? 'The trend leans up.'
      : a.bias === 'BEARISH' ? 'The trend leans down.' : 'No clear direction.';
    const summary =
      `${sym} is ${tphrase}, ${maPhrase}. ` +
      `${a.recRet >= 0 ? 'Up' : 'Down'} ${Math.abs(a.recRet).toFixed(1)}% over the last week. ` +
      `Six-month high ${fmtP(a.hi)} (+${a.toHi.toFixed(1)}%), low ${fmtP(a.lo)} (−${a.toLo.toFixed(1)}%). ` +
      guidance;
    elOutlook.innerHTML =
      `<div class="bo-head"><span class="bo-title">📈 TREND READING</span>` +
      `<span class="bo-bias ${biasTone}">${a.bias}</span></div>` +
      `<div class="bo-factors">` +
        `<span class="bo-f ${ttone}">${tico} ${tw}</span>` +
        `<span class="bo-f ${rtone}">RSI ${a.rsi == null ? '—' : a.rsi.toFixed(0)} · ${rw}</span>` +
        `<span class="bo-f ${vtone}">VOL ${vw}</span>` +
      `</div>` +
      `<p class="bo-read">${escapeHtml(summary)}</p>` +
      `<p class="bo-check"><b>WAS IT RIGHT BEFORE?</b> ${escapeHtml(readVerdict(a, rec))}</p>`;
  }

  /* ---- BOT REPORT CARD: the whole history, not just the range on the chart ---- */
  function renderTrack(tr) {
    elTrack.hidden = elVerdict.hidden = !tr;
    if (!tr) return;
    const ahead = tr.ret > tr.holdRet, calmer = tr.holdMdd - tr.mdd;
    const yrs = tr.years.toFixed(1).replace('.0', '');
    const cmp = `${pct(tr.ret)} against ${pct(tr.holdRet)}`;
    elVerdict.textContent = `Over ${yrs} years ` +
      (ahead ? `the bot came out ahead of holding (${cmp})` : `simply holding did better than the bot (${pct(tr.holdRet)} against ${pct(tr.ret)})`) +
      (calmer >= 3 ? (ahead ? ' and fell less on the way.' : ', but the bot fell less on the way.') : calmer <= -3 ? (ahead ? ', but fell harder on the way.' : ', and the bot fell harder too.') : '.');
    elTrack.innerHTML =
      `<div class="bo-head"><span class="bo-title">🤖 BOT REPORT CARD</span>` +
      `<span class="bo-bias ${ahead ? 'good' : 'warn'}">${yrs} YEARS</span></div>` +
      `<table class="bt-table"><tr><td></td><th scope="col">BOT</th><th scope="col">HOLD</th></tr>` +
      `<tr><th scope="row">Result</th><td>${pct(tr.ret)}</td><td>${pct(tr.holdRet)}</td></tr>` +
      `<tr><th scope="row">Worst fall</th><td>-${tr.mdd.toFixed(0)}%</td><td>-${tr.holdMdd.toFixed(0)}%</td></tr></table>` +
      (tr.quarters >= 4 ? `<p class="bo-read">Quarter by quarter, it beat holding ${tr.better} times out of ${tr.quarters}.</p>` : '');
  }

  /* ---- RISK LENS: translates the raw volatility / drawdown numbers into a
     plain-language read of how risky this looks, in everyday money terms, so a
     beginner can actually feel the risk. Educational only — reinforces that the
     Bot Lab is paper trading, never real orders. ---- */
  function riskRule(lvl) {
    if (lvl >= 3) return "🎯 Never put in money you'll need within 3–5 years.";
    if (lvl >= 2) return '🎯 Bigger possible gains come with bigger possible drops.';
    if (lvl >= 1) return "🎯 Don't put everything in one basket.";
    return "🎯 Past results don't predict the future.";
  }
  function renderRiskLens(a, res, fall, ccy) {
    if (!elRisk) return;
    const fmtMoney = (v) => money(v, ccy, false);   // always plain cash, even for an index
    const vol = a.volPct;        // typical daily move, %
    const dd = fall.pct;         // worst peak-to-trough fall of the price itself, %
    // combined 0..100 risk score: how bouncy day-to-day + how deep the worst fall
    const score = clamp(vol * 13 + dd * 0.9, 0, 100);
    const lvl = score >= 75 ? 3 : score >= 50 ? 2 : score >= 25 ? 1 : 0;  // LOW·MODERATE·HIGH·VERY HIGH
    const LABELS = ['LOW RISK', 'MODERATE RISK', 'HIGH RISK', 'VERY HIGH RISK'];
    const TONES = ['good', 'warn', 'bad', 'bad'];
    const MEAN = [
      'Small, slow moves.',
      'Real ups and downs. For money you can leave alone.',
      "Big, fast swings. Only money you won't miss for years.",
      'It can fall hard and stay down a long time.',
    ];
    // everyday-money translation on a relatable stake
    const stake = ccy === 'IDR' ? 1000000 : 1000;
    const swing = stake * vol / 100;
    const worstLeft = stake * (1 - dd / 100);
    const factors = [
      ['🎢', 'DAY-TO-DAY SWING',
        `About ${vol.toFixed(1)}% a day: ±${fmtMoney(swing)} on ${fmtMoney(stake)}.`,
        volWord(vol)[1] || 'good'],
      ['🕳️', 'WORST FALL IN ' + fall.span,
        `${dd.toFixed(0)}% down: ${fmtMoney(stake)} would have shrunk to ${fmtMoney(worstLeft)}.`,
        dd >= 25 ? 'bad' : dd >= 12 ? 'warn' : 'good'],
    ];
    if (res.rt) {
      const perTen = Math.max(0, Math.min(10, Math.round(res.winRate / 10)));
      factors.push(['🎯', 'BOT HIT RATE',
        `About ${perTen} of every 10 trades made a profit after fees (${res.rt} closed).`,
        res.winRate >= 50 ? 'good' : 'warn']);
    }
    elRisk.innerHTML =
      `<div class="br-head"><span class="br-title">🛡️ RISK LENS</span>` +
      `<span class="br-level ${TONES[lvl]}">${LABELS[lvl]}</span></div>` +
      `<div class="br-meter"><i class="${TONES[lvl]}" style="width:${score.toFixed(0)}%"></i></div>` +
      `<p class="br-mean">${escapeHtml(MEAN[lvl])}</p>` +
      `<div class="br-factors">` +
        factors.map(([ico, k, txt, tone]) =>
          `<div class="br-f"><span class="br-f-ico ${tone}">${ico}</span>` +
          `<span class="br-f-txt"><b>${k}</b>: ${escapeHtml(txt)}</span></div>`).join('') +
      `</div>` +
      `<p class="br-rule">${escapeHtml(riskRule(lvl))}</p>`;
  }

  /* ---- data: real history per market, synthetic fallback when unreachable ---- */
  async function timedFetch(url, opts) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 11000);
    // never attach cookies/credentials or a referrer to the relay calls
    const base = { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors' };
    try { return await fetch(url, Object.assign(base, opts || {})); }
    finally { clearTimeout(timer); }
  }
  async function fetchHistory(id) {
    // Five years of Yahoo daily candles whatever the range on show: the older ones
    // warm the signals up and give the report card. Try each relay in turn (only
    // our own today); the caller goes synthetic if all fail.
    const yahoo = 'https://query1.finance.yahoo.com/v8/finance/chart/' + id + '?range=5y&interval=1d';
    let lastErr;
    for (const prox of PROXIES) {
      try {
        const r = await timedFetch(prox + encodeURIComponent(yahoo));
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        const res = j && j.chart && j.chart.result && j.chart.result[0];
        if (!res || !res.timestamp) throw new Error('no data');
        const close = res.indicators.quote[0].close || [];
        const adj = (res.indicators.adjclose && res.indicators.adjclose[0].adjclose) || close;
        const series = res.timestamp.map((t, i) => ({ t: t * 1000, p: close[i], a: adj[i] })).filter((d) => d.p > 0 && d.a > 0);
        if (series.length < 30) throw new Error('no data');
        return { live: true, series };
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('no relay');
  }
  // USD→IDR daily candles (Yahoo "IDR=X"), used to price metals in rupiah.
  // Returns a date→rate map (+ first/latest) or null if the feed is unreachable.
  async function fetchFx() {
    const yahoo = 'https://query1.finance.yahoo.com/v8/finance/chart/IDR=X?range=5y&interval=1d';
    for (const prox of PROXIES) {
      try {
        const r = await timedFetch(prox + encodeURIComponent(yahoo));
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        const res = j && j.chart && j.chart.result && j.chart.result[0];
        if (!res || !res.timestamp) throw new Error('no data');
        const close = res.indicators.quote[0].close || [];
        const map = new Map(); let first = null, latest = null;
        res.timestamp.forEach((t, i) => {
          const v = close[i];
          if (v == null) return;
          map.set(new Date(t * 1000).toISOString().slice(0, 10), v);
          if (first == null) first = v;
          latest = v;
        });
        if (map.size) return { map, first, latest };
      } catch (e) { /* try next relay */ }
    }
    return null;
  }
  // convert a USD price series to IDR, carrying the last known rate forward over gaps
  function toIdr(series, fx) {
    let rate = (fx && fx.first) || FALLBACK_IDR;
    return series.map((d) => {
      const r = fx && fx.map.get(new Date(d.t).toISOString().slice(0, 10));
      if (r != null) rate = r;
      return { t: d.t, p: d.p * rate, a: d.a * rate };
    });
  }
  // deterministic-ish random walk so the lab still works with no network
  function syntheticHistory(id) {
    const n = 500;
    const bases = { 'GC=F': 2300, 'SI=F': 30, 'PL=F': 1000, 'PA=F': 1100, 'HG=F': 4.5,
      '^JKSE': 7000, 'BBCA.JK': 9000, 'BBRI.JK': 4200, 'BMRI.JK': 6000, 'TLKM.JK': 2800, 'ASII.JK': 4800, 'GOTO.JK': 70, 'ANTM.JK': 1600 };
    const base = bases[id] || 100;
    const series = []; let price = base * 0.85; const now = Date.now(); const stepMs = DAY * 365 / 250;
    for (let i = 0; i < n; i++) {
      price *= 1 + (Math.random() - 0.485) * 0.04;
      const p = Math.max(price, base * 0.01);
      series.push({ t: now - (n - 1 - i) * stepMs, p, a: p });
    }
    return { live: false, series };
  }

  /* ---- chart: bot equity vs buy & hold ---- */
  function drawChart(eq, hold) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = elChart.clientWidth || 600, Hh = 170;
    elChart.width = W * dpr; elChart.height = Hh * dpr;
    const c = elChart.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, Hh);
    const all = eq.concat(hold);
    let lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    if (hi === lo) hi = lo + 1;
    const pad = 8, plotH = Hh - pad * 2;
    const xy = (arr, i) => ({ x: (i / (arr.length - 1)) * W, y: pad + plotH - ((arr[i] - lo) / (hi - lo)) * plotH });
    // baseline (starting capital)
    const y0 = pad + plotH - ((START_CASH - lo) / (hi - lo)) * plotH;
    c.strokeStyle = 'rgba(255,255,255,0.18)'; c.setLineDash([4, 4]); c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, y0); c.lineTo(W, y0); c.stroke(); c.setLineDash([]);
    const line = (arr, col, w) => {
      c.strokeStyle = col; c.lineWidth = w; c.beginPath();
      for (let i = 0; i < arr.length; i++) { const p = xy(arr, i); i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y); }
      c.stroke();
    };
    line(hold, 'rgba(95,208,255,0.55)', 1.5);
    line(eq, '#ffd23f', 2.2);
  }

  /* ---- UI wiring ---- */
  function buildSelects() {
    elMarket.innerHTML = Object.entries(MARKETS).map(([k, m]) => `<option value="${k}">${m.label}</option>`).join('');
    elStrat.innerHTML = Object.entries(STRATS).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('');
    elRange.innerHTML = RANGES.map((r) => `<option value="${r.v}">${r.label}</option>`).join('');
    buildInstruments();
  }
  function buildInstruments() {
    const m = MARKETS[elMarket.value] || MARKETS.gold;
    elCoin.innerHTML = m.items.map((c) => `<option value="${c.id}">${c.sym} · ${c.name}</option>`).join('');
  }
  // the price-currency toggle only makes sense for the USD-priced gold market
  function syncCcyVis() {
    if (elCcyWrap) elCcyWrap.hidden = (elMarket.value !== 'gold');
  }
  function buildParams() {
    const s = STRATS[elStrat.value];
    elParams.innerHTML = s.params.map((p) =>
      `<label class="bot-param"><span>${p.label}</span>` +
      `<input type="number" id="bp_${p.k}" value="${p.def}" min="${p.min}" max="${p.max}" step="1"></label>`).join('');
  }
  function readParams() {
    const s = STRATS[elStrat.value], prm = {};
    for (const p of s.params) {
      const el = document.getElementById('bp_' + p.k);
      let v = parseFloat(el && el.value);
      if (!isFinite(v)) v = p.def;
      prm[p.k] = clamp(v, p.min, p.max);
    }
    // guard: SMA fast must be < slow
    if (elStrat.value === 'sma' && prm.fast >= prm.slow) prm.slow = prm.fast + 5;
    return prm;
  }
  function statCard(label, val, cls) {
    return `<div class="bot-stat ${cls || ''}"><span class="bs-val">${val}</span><span class="bs-k">${label}</span></div>`;
  }

  async function run() {
    if (typeof sfx !== 'undefined' && sfx.click) sfx.click();
    const market = elMarket.value, id = elCoin.value, strat = elStrat.value, days = parseInt(elRange.value, 10);
    const mkt = MARKETS[market] || MARKETS.gold;
    const item = findItem(market, id) || mkt.items[0];
    const useIdr = (market === 'gold' && elCcy && elCcy.value === 'idr');
    const prm = readParams();
    // persist config
    state.bots = { market, coin: id, strat, range: days, ccy: elCcy ? elCcy.value : 'usd' };
    if (typeof save === 'function') save();

    runBtn.disabled = true;
    elResult.hidden = true;
    elStatus.hidden = false;
    elStatus.className = 'bot-status';
    elStatus.textContent = '📡 FETCHING ' + item.sym + ' MARKET DATA…';

    const myRun = ++runToken;
    let data;
    try {
      data = await fetchHistory(id);
    } catch (e) {
      data = syntheticHistory(id);
    }
    // metals quote per troy ounce (copper per lb) — show a per-gram price
    if (item.g) data = { live: data.live, series: data.series.map((d) => ({ t: d.t, p: d.p / item.g, a: d.a / item.g })) };
    // price metals in rupiah on request, converting each candle by that day's FX
    if (useIdr) {
      let fx = null;
      try { fx = await fetchFx(); } catch (e) { /* flat fallback below */ }
      if (myRun !== runToken) return;
      data = { live: data.live, series: toIdr(data.series, fx) };
    }
    if (myRun !== runToken) return;   // a newer run started — drop this stale result
    runBtn.disabled = false;

    const ccy = useIdr ? 'IDR' : mkt.ccy;
    const fmtP = (v) => money(v, ccy, item.index);
    const series = data.series;
    const end = series.length - 1, fees = FEES[market] || FEES.gold;
    const pos = signals(strat, series.map((d) => d.a), prm);
    const first = Math.min(warmup(strat, prm), end - 1);
    // the range on show, never earlier than the first usable signal
    const start = Math.max(first, series.findIndex((d) => d.t >= series[end].t - days * DAY));
    const res = backtest(series, pos, start, end, fees);
    const last = series[end].p;

    // header: live price + current bot stance
    const chg = (last / series[end - 1].p - 1) * 100;
    elPrice.innerHTML = `<b>${item.sym}</b> ${fmtP(last)} <span class="${chg >= 0 ? 'up' : 'down'}">${pct(chg)}</span>`;
    const holding = res.inPosition;
    elSignal.className = 'bot-signal ' + (holding ? 'long' : 'flat');
    elSignal.textContent = pos[end] === 1
      ? (holding ? '🟢 BOT IS HOLDING' : '🟢 BOT BUYS NEXT DAY')
      : (holding ? '⚪ BOT SELLS NEXT DAY' : '⚪ BOT IS WAITING');

    // stat grid
    elStats.innerHTML =
      statCard('BOT RETURN', pct(res.ret), res.ret >= 0 ? 'good' : 'bad') +
      statCard('BUY &amp; HOLD', pct(res.holdRet), res.holdRet >= 0 ? 'good' : 'bad');
    elStatsMore.innerHTML =
      statCard('TRADES', String(res.nTrades)) +
      statCard('WIN RATE', res.rt ? Math.round(res.winRate) + '%' : '—') +
      statCard('MAX DROP', res.mdd < 0.5 ? '0%' : '-' + res.mdd.toFixed(0) + '%', res.mdd < 0.5 ? '' : 'bad');

    // the report card and past accuracy need real prices; sample data gets neither
    const track = data.live && end - first >= QUARTER ? trackRecord(series, pos, first, fees) : null;
    renderTrack(track);
    const outlook = analyze(series.slice(-READ_BARS));
    renderOutlook(outlook, fmtP, item.sym, data.live ? readRecord(series, outlook.bias) : null);
    const years = Math.round((series[end].t - series[0].t) / DAY / 365.25);
    renderRiskLens(outlook, res, { pct: worstFall(series.map((d) => d.a)), span: years > 1 ? years + ' YEARS' : '1 YEAR' }, ccy);

    // recent trade log (latest first)
    const recent = res.trades.slice(-6).reverse();
    elLog.innerHTML = recent.length
      ? '<div class="bl-title">RECENT PAPER TRADES</div>' + recent.map((t) =>
          `<div class="bl-row"><span class="bl-side ${t.side === 'BUY' ? 'buy' : 'sell'}">${t.side}</span>` +
          `<span class="bl-d">${dstr(t.t)}</span><span class="bl-p">${fmtP(t.price)}</span>` +
          `<span class="bl-pnl ${t.pnl == null ? '' : t.pnl >= 0 ? 'good' : 'bad'}">${t.pnl == null ? '' : pct(t.pnl)}</span></div>`).join('')
      : '<div class="bl-title">NO TRADES IN THIS PERIOD</div>';

    elStatus.hidden = true;
    elResult.hidden = false;
    drawChart(res.equity, res.hold);
    if (!data.live) {
      elStatus.hidden = false;
      elStatus.className = 'bot-status warn';
      elStatus.textContent = '⚠ OFFLINE: SAMPLE DATA, NOT REAL PRICES';
    }
    if (typeof sfx !== 'undefined' && sfx.coin) sfx.coin();
  }

  function restore() {
    const b = state.bots || {};
    // use the saved market if it still exists, else default to gold
    let mkt = (b.market && MARKETS[b.market]) ? b.market : 'gold';
    elMarket.value = mkt;
    buildInstruments();
    if (b.coin && findItem(mkt, b.coin)) elCoin.value = b.coin;
    if (b.strat && STRATS[b.strat]) elStrat.value = b.strat;
    if (b.range) elRange.value = String(b.range);
    if (b.ccy && elCcy) elCcy.value = b.ccy;
    syncCcyVis();
  }

  buildSelects();
  restore();
  buildParams();
  elMarket.addEventListener('change', () => { buildInstruments(); syncCcyVis(); });
  elStrat.addEventListener('change', buildParams);
  runBtn.addEventListener('click', () => run());
})();

/* ============================================================
   STATUS AILMENTS — classic RPG debuffs mirrored from real finances.
   Poisoned   : too many recurring subscriptions (screen flickers green)
   Frozen     : no income toward savings in 7 days (icy tint)
   Overburdened: heavy debt vs. income (the world drags / slows)
============================================================ */
function ailStatus() {
  const now = Date.now();
  const subCount = (state.recurring || []).filter((r) => r.type === 'expense').length;
  const poisoned = subCount >= 4;
  const recentIncome = state.transactions.some((t) => t.type === 'income' && t.date >= now - 7 * 86400000);
  const frozen = !!state.goal && !recentIncome;
  const outstanding = (state.debts || []).reduce((s, d) => s + Math.max(0, (Number(d.total) || 0) - (Number(d.paid) || 0)), 0);
  const income30 = state.transactions
    .filter((t) => t.type === 'income' && t.date >= now - 30 * 86400000)
    .reduce((s, t) => s + t.amount, 0);
  const overburdened = outstanding > 0 && (income30 <= 0 || outstanding > income30 * 3);
  return { poisoned, frozen, overburdened, subCount, outstanding };
}
function renderAilments() {
  const host = document.getElementById('statusAilments');
  if (!host) return;
  const a = ailStatus();
  document.body.classList.toggle('ail-poisoned', a.poisoned);
  document.body.classList.toggle('ail-frozen', a.frozen);
  document.body.classList.toggle('ail-overburdened', a.overburdened);
  const badges = [];
  if (a.poisoned) badges.push(['poisoned', '🤢', 'POISONED', a.subCount + ' repeating expenses. Stop one.']);
  if (a.frozen) badges.push(['frozen', '❄️', 'FROZEN', 'No income in 7 days.']);
  if (a.overburdened) badges.push(['overburdened', '⛓️', 'OVERBURDENED', 'Debt is high for your income. Pay one down.']);
  const panel = document.getElementById('ailmentsPanel');
  if (panel) panel.hidden = badges.length === 0;
  const hint = document.getElementById('ailmentsHint');
  if (hint) hint.textContent = badges.map((b) => b[3]).join(' ');
  host.innerHTML = badges
    .map(([cls, ico, name, desc]) => `<span class="ailment-badge ${cls}" title="${escapeHtml(desc)}"><span class="ab-ico">${ico}</span>${name}</span>`)
    .join('');
}

/* ============================================================
   THE DEEP — three descending floors (Trading / Investment / Debt).
   Floor renderers are assigned by their modules below.
============================================================ */
let renderFarm = () => {};
let renderDungeon = () => {};

/* ---------------- FLOOR 2 — Investment Floor (farm) ---------------- */
(function investmentFloor() {
  const form = document.getElementById('farmForm');
  const field = document.getElementById('farmField');
  if (!form || !field) return;
  const sumEl = document.getElementById('farmSummary');
  const listEl = document.getElementById('farmList');
  const KIND_ICON = { fund: '🌾', stock: '🌽', crypto: '🍄', gold: '🌻', other: '🌿' };
  // plant sprite by performance: wilting → blooming the better it does
  function plantFor(perf) {
    if (perf <= -0.2) return '🥀';
    if (perf < -0.05) return '🌱';
    if (perf <= 0.05) return '🌿';
    if (perf <= 0.2) return '🌾';
    return '🌻';
  }
  const sign = (n) => (n >= 0 ? '+' : '');

  renderFarm = function () {
    const list = state.invest || [];
    const sym = cur().symbol;
    const a = document.getElementById('farmCcyA'); if (a) a.textContent = sym;
    const b = document.getElementById('farmCcyB'); if (b) b.textContent = sym;
    let totInv = 0, totVal = 0;
    field.innerHTML = '';
    if (!list.length) {
      field.innerHTML = '<span class="farm-empty-note">NOTHING PLANTED YET</span>';
    } else {
      list.forEach((h) => {
        const inv = Number(h.invested) || 0, val = Number(h.value) || 0;
        totInv += inv; totVal += val;
        const perf = inv > 0 ? (val - inv) / inv : 0;
        const plot = document.createElement('div');
        plot.className = 'farm-plot';
        plot.innerHTML = `<span class="farm-plant">${plantFor(perf)}</span>
          <span class="farm-plot-name">${escapeHtml(h.name)}</span>
          <span class="farm-plot-pct ${perf >= 0 ? 'up' : 'down'}">${sign(perf) + (perf * 100).toFixed(0)}%</span>`;
        field.appendChild(plot);
      });
    }
    const totPerf = totInv > 0 ? (totVal - totInv) / totInv : 0;
    field.classList.toggle('lush', totPerf > 0.05);
    field.classList.toggle('wilt', totPerf < -0.05);
    const pl = totVal - totInv, plCls = pl >= 0 ? 'up' : 'down';
    if (sumEl) sumEl.innerHTML = `
      <div class="farm-sum-card"><span class="fs-val">${fmt(totInv)}</span><span class="fs-k">INVESTED</span></div>
      <div class="farm-sum-card"><span class="fs-val ${plCls}">${fmt(totVal)}</span><span class="fs-k">VALUE</span></div>
      <div class="farm-sum-card"><span class="fs-val ${plCls}">${sign(pl) + fmt(Math.abs(pl)).replace('-', '')}</span><span class="fs-k">${totInv > 0 ? sign(totPerf) + (totPerf * 100).toFixed(1) + '%' : 'P / L'}</span></div>`;
    if (listEl) {
      listEl.innerHTML = '';
      list.forEach((h) => {
        const inv = Number(h.invested) || 0, val = Number(h.value) || 0;
        const perf = inv > 0 ? (val - inv) / inv : 0;
        const row = document.createElement('div');
        row.className = 'farm-row';
        row.innerHTML = `<span class="fr-ico">${KIND_ICON[h.kind] || '🌿'}</span>
          <span><span class="fr-name">${escapeHtml(h.name)}</span><span class="fr-meta">${fmt(inv)} → ${fmt(val)}</span></span>
          <span class="fr-pl ${perf >= 0 ? 'up' : 'down'}">${sign(perf) + (perf * 100).toFixed(1)}%</span>
          <button class="fr-del" data-id="${h.id}" title="Remove">✕</button>`;
        listEl.appendChild(row);
      });
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('farmName').value.trim();
    const inv = parseFloat(document.getElementById('farmInvested').value);
    const val = parseFloat(document.getElementById('farmValue').value);
    if (!name || !(inv >= 0) || !(val >= 0)) { sfx.error(); return; }
    state.invest.push({ id: newId(), name, kind: document.getElementById('farmKind').value, invested: inv, value: val });
    save(); sfx.coin(); form.reset();
    renderFarm();
    showToast('🌱 PLANTED: ' + name);
  });
  if (listEl) listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.fr-del'); if (!btn) return;
    state.invest = (state.invest || []).filter((h) => h.id !== Number(btn.dataset.id));
    save(); sfx.delete(); renderFarm();
  });
})();

/* ---------------- FLOOR 3 — Debt Dungeon (each debt = a monster) ---------------- */
/* ============================================================
   DEBT PAYOFF STRATEGIST — simulate clearing all debts month by
   month under a fixed monthly budget. Snowball pays the smallest
   balance first (quick wins); avalanche pays the highest APR first
   (cheapest). Returns months, payoff date, total interest and the
   order debts fall. Pure math over the debts list.
============================================================ */
function payoffPlan(debts, budget, strategy) {
  const items = (debts || []).map((d) => ({
    name: d.name,
    bal: Math.max(0, (Number(d.total) || 0) - (Number(d.paid) || 0)),
    apr: Math.max(0, Number(d.apr) || 0),
    min: Math.max(0, Number(d.min) || 0),
    m: null,
  })).filter((d) => d.bal > 0.005);
  if (!items.length) return null;

  const totalMin = items.reduce((s, d) => s + d.min, 0);
  const monthlyInterest = items.reduce((s, d) => s + d.bal * (d.apr / 100 / 12), 0);
  // budget must beat the interest the debt generates, or it never clears
  if (!(budget > 0) || budget <= monthlyInterest + 0.001) {
    return { feasible: false, monthlyInterest: Math.ceil(monthlyInterest), totalMin: Math.ceil(totalMin) };
  }

  const rank = (a, b) => (strategy === 'avalanche'
    ? (b.apr - a.apr) || (a.bal - b.bal)
    : (a.bal - b.bal) || (b.apr - a.apr));

  let months = 0, totalInterest = 0;
  const guard = 1200;
  while (items.some((d) => d.bal > 0.005) && months < guard) {
    months += 1;
    // 1) accrue this month's interest
    items.forEach((d) => { if (d.bal > 0.005) { const it = d.bal * (d.apr / 100 / 12); d.bal += it; totalInterest += it; } });
    let pool = budget;
    // 2) cover minimums on every active debt first
    items.filter((d) => d.bal > 0.005).forEach((d) => { const p = Math.min(d.min, d.bal, pool); d.bal -= p; pool -= p; });
    // 3) hurl whatever's left at the strategy's top target
    const targets = items.filter((d) => d.bal > 0.005).sort(rank);
    for (const d of targets) { if (pool <= 0.005) break; const p = Math.min(pool, d.bal); d.bal -= p; pool -= p; }
    // 4) record any debt that just fell
    items.forEach((d) => { if (d.bal <= 0.005 && d.m == null) d.m = months; });
  }
  const order = items.slice().sort((a, b) => (a.m || 9999) - (b.m || 9999)).map((d) => ({ name: d.name, month: d.m }));
  const payoffDate = new Date();
  payoffDate.setDate(1);
  payoffDate.setMonth(payoffDate.getMonth() + months);
  return { feasible: true, months, totalInterest: Math.round(totalInterest), payoffDate, order, budget };
}

(function debtDungeon() {
  const form = document.getElementById('debtForm');
  const host = document.getElementById('dungeonFloors');
  if (!form || !host) return;
  const empty = document.getElementById('dungeonEmpty');
  const KIND_ICON = { card: '💳', loan: '🏦', paylater: '📱', other: '📜' };
  const KIND_MON = { card: '👹', loan: '🐉', paylater: '👾', other: '👻' };

  renderDungeon = function () {
    const list = state.debts || [];
    const sym = cur().symbol;
    const ccy = document.getElementById('debtCcy'); if (ccy) ccy.textContent = sym;
    if (empty) empty.hidden = list.length > 0;
    host.innerHTML = '';
    list.forEach((d) => {
      const total = Number(d.total) || 0;
      const paid = Math.min(total, Number(d.paid) || 0);
      const remain = Math.max(0, total - paid);
      const cleared = remain <= 0;
      const hpPct = total > 0 ? (remain / total) * 100 : 0;
      const card = document.createElement('div');
      card.className = 'debt-card' + (cleared ? ' cleared' : '');
      card.dataset.id = d.id;
      card.innerHTML = `
        <div class="debt-head">
          <span class="debt-monster">${cleared ? '☠️' : (KIND_MON[d.kind] || '👻')}</span>
          <div class="debt-info">
            <div class="debt-name">${escapeHtml(d.name)}</div>
            <div class="debt-kind">${KIND_ICON[d.kind] || '📜'} ${cleared ? 'DEFEATED' : fmt(remain) + ' LEFT'}</div>
          </div>
          <button class="debt-del" data-id="${d.id}" title="Remove">✕</button>
        </div>
        <div class="debt-hpbar"><span class="debt-hpfill" style="width:${barW(hpPct)}"></span><span class="debt-hptext">${fmt(remain)} / ${fmt(total)}</span></div>
        ${cleared
          ? '<span class="debt-cleared-tag">★ FLOOR CLEARED ★</span>'
          : `<div class="debt-strike"><div class="debt-amt"><span class="dollar2">${sym}</span><input type="number" min="0.01" step="0.01" class="debt-pay-input" placeholder="PAYMENT" /></div><button type="button" class="debt-pay" data-id="${d.id}">🗡 STRIKE</button></div>`}`;
      host.appendChild(card);
    });
    renderBattlePlan();
  };

  // ⚔ BATTLE PLAN — compare snowball vs avalanche for the active debts
  const bpPanel = document.getElementById('battlePlan');
  const bpBudget = document.getElementById('bpBudget');
  const bpResult = document.getElementById('bpResult');
  const bpRun = document.getElementById('bpRun');
  function renderBattlePlan() {
    if (!bpPanel) return;
    const active = (state.debts || []).filter((d) => (Number(d.total) || 0) - (Number(d.paid) || 0) > 0.005);
    bpPanel.hidden = active.length === 0;
    if (active.length === 0) return;
    const sym = cur().symbol;
    const bpc = document.getElementById('bpCcy'); if (bpc) bpc.textContent = sym;
    if (bpBudget && state.debtBudget && !bpBudget.value) bpBudget.value = state.debtBudget;

    const budget = parseFloat(bpBudget && bpBudget.value);
    if (!(budget > 0)) {
      const totalMin = active.reduce((s, d) => s + (Number(d.min) || 0), 0);
      const totalRemain = active.reduce((s, d) => s + ((Number(d.total) || 0) - (Number(d.paid) || 0)), 0);
      bpResult.innerHTML = `<p class="bp-hint">Total debt: <b>${fmt(totalRemain)}</b>.` +
        (totalMin > 0 ? ` Minimums: <b>${fmt(totalMin)}</b>/mo.` : '') + '</p>';
      return;
    }

    const snow = payoffPlan(state.debts, budget, 'snowball');
    const aval = payoffPlan(state.debts, budget, 'avalanche');
    if (!snow || !aval) { bpResult.innerHTML = ''; return; }
    if (!snow.feasible || !aval.feasible) {
      const need = Math.max(snow.monthlyInterest || 0, aval.monthlyInterest || 0);
      bpResult.innerHTML = `<p class="bp-warn">⚠ Too low: interest alone is <b>${fmt(need)}</b>/mo.</p>`;
      return;
    }
    const saved = snow.totalInterest - aval.totalInterest;       // avalanche is always ≤ snowball on interest
    const best = aval.totalInterest <= snow.totalInterest ? 'avalanche' : 'snowball';
    const firstSnow = snow.order[0], firstAval = aval.order[0];

    const planCard = (title, ico, p, isBest) =>
      `<div class="bp-card${isBest ? ' best' : ''}">
        <div class="bp-card-head">${ico} ${title}${isBest ? ' <span class="bp-tag">PICK</span>' : ''}</div>
        <div class="bp-stat"><span class="bps-v">${p.months}</span><span class="bps-k">MONTHS</span></div>
        <div class="bp-stat"><span class="bps-v">${dMonth(p.payoffDate)}</span><span class="bps-k">DEBT-FREE</span></div>
        <div class="bp-stat"><span class="bps-v">${fmt(p.totalInterest)}</span><span class="bps-k">INTEREST</span></div>
      </div>`;

    let verdict;
    if (saved > 0) {
      verdict = `🏆 <b>Avalanche</b> (highest APR first) saves you <b>${fmt(saved)}</b> in interest. ` +
        (firstSnow && firstAval && firstSnow.name !== firstAval.name
          ? `<b>Snowball</b> clears “${escapeHtml(firstSnow.name)}” first (month ${firstSnow.month}).`
          : `Both clear “${escapeHtml((firstAval || {}).name || '')}” first.`);
    } else {
      verdict = `Both cost the same interest. <b>Snowball</b> clears “${escapeHtml((firstSnow || {}).name || '')}” first.`;
    }

    bpResult.innerHTML =
      `<div class="bp-cards">${planCard('SNOWBALL', '⛄', snow, best === 'snowball')}${planCard('AVALANCHE', '🏔️', aval, best === 'avalanche')}</div>` +
      `<p class="bp-verdict">${verdict}</p>` +
      `<div class="bp-order"><span class="bp-order-k">PAY ORDER (${best}):</span> ${(best === 'avalanche' ? aval : snow).order.map((o, i) => `${i + 1}. ${escapeHtml(o.name)}`).join('  ›  ')}</div>`;
  }
  if (bpRun) bpRun.addEventListener('click', () => {
    state.debtBudget = Math.max(0, parseFloat(bpBudget && bpBudget.value) || 0);
    save(); if (sfx.click) sfx.click();
    renderBattlePlan();
  });

  host.addEventListener('click', (e) => {
    const delBtn = e.target.closest('.debt-del');
    if (delBtn) {
      state.debts = (state.debts || []).filter((x) => x.id !== Number(delBtn.dataset.id));
      save(); sfx.delete(); renderDungeon(); renderAilments(); return;
    }
    const payBtn = e.target.closest('.debt-pay');
    if (!payBtn) return;
    const card = payBtn.closest('.debt-card');
    const input = card.querySelector('.debt-pay-input');
    const amt = parseFloat(input.value);
    const d = (state.debts || []).find((x) => x.id === Number(payBtn.dataset.id));
    if (!d || !(amt > 0)) { sfx.error(); return; }
    const total = Number(d.total) || 0;
    d.paid = Math.min(total, (Number(d.paid) || 0) + amt);
    save();
    const remain = Math.max(0, total - d.paid);
    // strike the monster on the live card, then refresh once the shake settles
    const fill = card.querySelector('.debt-hpfill');
    const txt = card.querySelector('.debt-hptext');
    if (fill) fill.style.width = barW(total > 0 ? (remain / total) * 100 : 0);
    if (txt) txt.textContent = fmt(remain) + ' / ' + fmt(total);
    card.classList.add('hit');
    if (remain <= 0) { sfx.victory(); showToast('☠️ ' + d.name + ' DEFEATED ★', true); }
    else { sfx.spend(); showToast('🗡 HIT ' + d.name + ' FOR ' + fmt(amt)); }
    setTimeout(() => { renderDungeon(); renderAilments(); }, 360);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('debtName').value.trim();
    const total = parseFloat(document.getElementById('debtTotal').value);
    if (!name || !(total > 0)) { sfx.error(); return; }
    const apr = Math.max(0, parseFloat(document.getElementById('debtApr').value) || 0);
    const min = Math.max(0, parseFloat(document.getElementById('debtMin').value) || 0);
    state.debts.push({ id: newId(), name, kind: document.getElementById('debtKind').value, total, paid: 0, apr, min });
    save(); sfx.roar(); form.reset();
    renderDungeon(); renderAilments();
    showToast('👹 ' + name + ' · ' + fmt(total));
  });
})();

/* ---------------- THE DEEP — portal, elevator & floor switching ---------------- */
(function theDeep() {
  const enterBtn = document.getElementById('palaceEnter');
  const overlay = document.getElementById('deepOverlay');
  if (!enterBtn || !overlay) return;
  const exitBtn = document.getElementById('deepExit');
  const nav = document.getElementById('deepFloorsNav');
  const FLOORS = {
    trading: document.getElementById('floorTrading'),
    invest:  document.getElementById('floorInvest'),
    debt:    document.getElementById('floorDebt'),
  };

  function showFloor(f) {
    if (!FLOORS[f]) f = 'trading';
    state.deepFloor = f; save();
    Object.keys(FLOORS).forEach((k) => { if (FLOORS[k]) FLOORS[k].hidden = k !== f; });
    overlay.classList.remove('floor-trading', 'floor-invest', 'floor-debt');
    overlay.classList.add('floor-' + f);
    // title stays just "THE DEEP" — the floor is shown by the active tab
    if (nav) nav.querySelectorAll('.df-tab').forEach((b) => b.classList.toggle('active', b.dataset.floor === f));
    syncMusic();
    if (f === 'invest') renderFarm();
    if (f === 'debt') renderDungeon();
  }

  function open() {
    if (sfx.coin) sfx.coin();
    overlay.hidden = false;
    document.body.classList.add('deep-open');
    showFloor(state.deepFloor || 'trading');
  }
  function close() {
    if (sfx.click) sfx.click();
    overlay.hidden = true;
    document.body.classList.remove('deep-open');
    syncMusic();
  }
  enterBtn.addEventListener('click', open);
  if (exitBtn) exitBtn.addEventListener('click', close);
  if (nav) nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.df-tab'); if (!btn) return;
    if (sfx.click) sfx.click();
    showFloor(btn.dataset.floor);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !overlay.hidden) close(); });
})();

/* dismiss the power-tool modals on backdrop tap or Escape */
(function toolOverlayDismiss() {
  const ovs = ['importOverlay', 'memOverlay', 'curOverlay', 'moneyOverlay'].map((id) => document.getElementById(id)).filter(Boolean);
  ovs.forEach((ov) => ov.addEventListener('click', (e) => { if (e.target === ov) ov.hidden = true; }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ovs.forEach((ov) => { ov.hidden = true; }); });
})();

/* ============================================================
   BOTTOM NAV — split the long column into four screens.
   Panels are tagged data-screen; the active one lives on
   .screen[data-tab], and CSS hides the rest. The header (HUD)
   and footer are untagged, so they show on every screen.
============================================================ */
(function tabNav() {
  const bar = document.getElementById('tabbar');
  const screen = document.querySelector('.screen');
  if (!bar || !screen) return;
  const btns = Array.from(bar.querySelectorAll('.tab-btn'));
  const TABS = btns.map((b) => b.dataset.tab);
  const KEY = 'octroTab';

  function setTab(tab, remember) {
    if (tab !== 'log' && !TABS.includes(tab)) tab = 'home';     // 'log' is a page of HOME, without a button
    screen.dataset.tab = tab;
    waiting.forEach((on, draw) => { if (on === tab) whenOn(tab, draw); });
    if (tab === 'log') { tab = 'home'; remember = false; }
    btns.forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('is-on', on);
      if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    if (remember) { try { localStorage.setItem(KEY, tab); } catch (e) {} }
    if (screen.dataset.tab === 'map' && !document.getElementById('networthPanel').hidden) renderNetWorth();   // drawn at no width while hidden
    window.scrollTo(0, 0);
  }

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.tab-btn');
    if (!b) return;
    if (sfx.click) sfx.click();
    setTab(b.dataset.tab, true);
  });

  // let other code jump screens (e.g. deep-links) without knowing internals
  window.goToTab = (tab) => setTab(tab, true);

  let start = 'home';
  try { start = localStorage.getItem(KEY) || 'home'; } catch (e) {}
  setTab(start, false);
})();

/* ============================================================
   BACK BUTTON — Back closes the top window, then returns to HOME,
   and only then leaves the app. Each thing that can be backed out
   of owns one history entry; sync() keeps the two counts equal.
============================================================ */
(function backButton() {
  const el = (id) => document.getElementById(id);
  const win = (id, close) => ({ count: () => (el(id).hidden ? 0 : 1), close });
  const screen = document.querySelector('.screen');
  // top layer first
  const LAYERS = [
    { count: () => (lockOpen() && lock.mode !== 'unlock' ? 1 : 0), close: () => lockKey('cancel') },
    { count: () => (el('onboardOverlay').hidden ? 0 : obIdx), close: () => els.obBack.click() },
    win('curOverlay', closeCurrency),
    win('memOverlay', closeMemCard),
    { count: () => (el('moneyOverlay').hidden ? 0 : pot.mode === 'fix' ? 1 : 2), close: () => el('moneyClose').click() },
    win('importOverlay', () => el('importClose').click()),
    win('calOverlay', () => { el('calOverlay').hidden = true; }),
    win('recapOverlay', closeRecap),
    win('entrySheet', closeEntry),
    win('deepOverlay', () => el('deepExit').click()),
    { count: () => (screen.dataset.tab === 'home' ? 0 : 1), close: () => window.goToTab('home') },
  ];
  const open = () => LAYERS.reduce((n, l) => n + l.count(), 0);
  const saved = () => Number(history.state && history.state.octro) || 0;
  let depth = saved(), moving = 0;

  function sync() {
    if (moving) return;
    const want = open();
    if (want > depth) {
      // Chrome skips entries added without a tap, so wait for the first one
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      while (depth < want) history.pushState({ octro: ++depth }, '');
    } else if (want < depth) {
      moving = setTimeout(() => { moving = 0; depth = saved(); }, 600);   // in case go() has nowhere to go
      history.go(want - depth);
    }
  }
  window.addEventListener('popstate', () => {
    depth = saved();
    if (moving) { clearTimeout(moving); moving = 0; sync(); return; }
    for (let i = 0; i < 20 && open() > depth; i++) LAYERS.find((l) => l.count()).close();
    sync();
  });
  const watch = new MutationObserver(sync);
  ['lockOverlay', 'onboardOverlay', 'curOverlay', 'memOverlay', 'moneyOverlay', 'importOverlay', 'calOverlay', 'recapOverlay', 'entrySheet', 'deepOverlay']
    .forEach((id) => watch.observe(el(id), { attributes: true, attributeFilter: ['hidden'] }));
  watch.observe(screen, { attributes: true, attributeFilter: ['data-tab'] });
  document.addEventListener('click', () => setTimeout(sync, 0));   // onboarding steps, and the first tap
  sync();
})();
