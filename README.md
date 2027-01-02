# 🪙 OCTROVEBOX — 8-Bit Personal Finance Tracker

> Track your money like it's a retro 8-bit adventure. Earn gold, fight the Budget Boss, complete savings quests, and keep your spending streak alive.

A fully client-side personal finance tracker with a retro 8-bit theme. No backend, no sign-up, no tracking — everything lives in your browser's `localStorage`. Built with plain HTML, CSS, and vanilla JavaScript. Zero dependencies.

---

## ✨ Features

### 💰 Core tracking
- Log **income** ("EARN") and **expenses** ("SPEND") with emoji categories
- Live **HUD** showing Balance, Income, and Spent — styled like a game heads-up display
- **New entry** — the **+** button in the bottom menu opens the entry panel on any tab: amount, category buttons (most used first) with the name (optional), date and repeat folded under MORE; RECENT shows your last four entries and logs one again in one tap
- **By month** — income, spent and the Spending Map show the current month, with a picker for earlier ones; the balance is all-time
- **Quest Log** — HOME shows the latest 5 entries; **SEE ALL** opens the full history, one line per entry, grouped by day with daily totals; tap a line to edit or delete it; it has a name search and type, category and month filters; a deleted entry can be taken back with UNDO for a few seconds
- **Spending Map** — animated XP-style bars showing where your money goes
- **Leveling + XP bar** — levels come from habits, not income: logging entries, the daily chest, quests, bounties and every month under budget, with a live XP bar filling toward the next level and a level-up jingle

### 🗺️ Side Quests (Deeds)
A set of auto-tracked challenges (log 5 entries, spend in 3 categories, reach a $5,000 balance, hit a 3-month budget streak, complete a savings quest, and more). Each shows live progress and fires a celebration when you complete it. They live behind a collapsible **📜 DEEDS** toggle on the Quest Board (with a live done/total count) so the board stays tidy. Completing *every* deed unlocks the secret MIDAS skin and the final COSMOS zone.

### 🎲 Random encounters
Logging an entry has a small chance to trigger a pixel event (a lucky coin, a shooting star or a mystery crate).

### ⚔️ Budget Boss
A monthly spending limit rendered as a boss fight. The HP bar **drains as you spend** each month:
- 🐲 Green (>50% left) → 😈 Yellow (20–50%) → 😡 Red flashing (<20%) → 💀 **ENRAGED** (over budget)
- Going over budget triggers a screen-shake, a boss roar, and a warning toast
- Resets automatically each calendar month

### 👾 Category Bosses (mini-bosses)
Per-category monthly limits, each with its own small HP bar:
- Assign a limit to any expense category (Food, Fun, Bills, etc.)
- Auto-sorted **most-threatened first**
- Same color states as the main boss, with a 💀 when a category blows its cap

### 🗺️ Savings Quest
Set a named savings goal and watch a golden treasure bar fill toward it:
- Progress tracks your balance vs. the target
- 🏆 Completing a quest fires a victory jingle and celebration toast
- The goal also builds a city. It appears as a strip in the Savings Quest and, with the Classic skin, as the skyline behind the app: towers rise and windows light up as you get closer, and beacons switch on when you finish.

### 📜 Monthly Recap
A "LEVEL COMPLETE" results card for the current month — earned, spent, saved, savings-rate grade (S/A/B/C/D), budget result, and top category — styled to screenshot and share.

### 🔎 Filter the log
Filter entries by category and by month, and see a live count + net total of whatever's shown — so you can answer "how much did I spend on Food in April?" at a glance.

### ✏️ Edit entries & 🗓️ backdate
Tap any entry to edit its name, amount, category, type, or **date**. Every entry has a date field (defaults to today) so you can **backdate** old transactions — the Quest Log, monthly streak, World Map history, and all trends use the entry's real date.

### ★ Starting balance
Tap **START ✎** next to BALANCE and enter how much you have. When the balance drifts from the real thing, tap it, enter what you have now, and either log the difference or only correct the balance.

The same screen splits your money into up to five **wallets** (cash, bank, e-wallet). Entries then say which wallet they touch, and moving money between wallets is neither income nor spending.

### 🔥 Streak Tracking
A `🔥 X MO` counter in the HUD counts consecutive completed months you stayed under your Budget Boss limit.

### 📊 World Map — 6-Month History
A pixel bar chart of the last six months, with paired green (earn) / red (spend) columns and the current month highlighted.

### 🔒 PIN lock + at-rest encryption
An optional 6-digit app lock (set it in Options; older 4-digit PINs still open). After five wrong guesses the keypad makes you wait, from 30 seconds up to an hour, and the count survives a reload. A pixel keypad gates the app on launch and re-locks after the app has been backgrounded for a while. Setting a PIN also **encrypts your save at rest** — the whole data store is sealed with AES-GCM, keyed by a slow PBKDF2 hash of your PIN (600,000 rounds), using the browser's built-in WebCrypto (still **100% offline**, no libraries). On disk your entries become unreadable ciphertext, and entering the correct PIN is what decrypts them. Because of that, **a forgotten PIN means the data cannot be recovered** — so keep a backup. (On older browsers without WebCrypto it falls back to a salted-hash UI gate without encryption.)

### 🔁 Repeat (recurring entries)
Tick **🔁 REPEAT** when adding an entry to turn it into a recurring rule — perfect for salary, rent, or subscriptions. Octrovebox then **auto-logs it every week or month**, even catching up on any occurrences you missed while away (monthly rules clamp cleanly to short months, so a "31st" rule never skips February). View or stop your rules anytime from the **ON REPEAT** list right under the New Entry form.

### 💱 Currency & locale
Pick your currency in Options — Rupiah, US Dollar, Euro, Pound, Yen, Rupee, Won, and many more. Every figure, chart, and input re-formats instantly with the right symbol and digit grouping for that locale. If you already have amounts saved, the app asks whether to **convert** them (at today's market rate, or one you type) or keep the same numbers and only swap the symbol. Skins, deeds and bounties use a sensible target for each currency.

### 🎓 First-run tour
Brand-new players get a short pixel onboarding walkthrough — set your balance, log an entry, meet the Budget Boss — with a one-tap **LOAD SAMPLE DATA** option so you can explore a fully populated app before committing your own numbers.

### 💾 Backup line & versioning
Backups carry a schema version (so future format changes import safely), and once entries have gone two weeks without a backup file, a quiet line on HOME says so and saves one in a tap (through the share menu on a phone).

### 💾 Memory Card
Options ▸ **MEMORY CARD** holds three save slots, each showing its date, level, balance and number of entries. Save, load or delete a slot in place; anything that would replace data asks first. Slots live in this browser only, so the backup file below is still the real safety copy. With a PIN set, slots are encrypted with the same key as the save, and changing or removing the PIN re-seals them.

### 💾 Backup & Restore
Export all your data to a `.json` file you can save anywhere, and import it back later — so you can move data between devices or keep it safe before clearing your browser. (Your data lives only in this browser's `localStorage`; clearing site data deletes it, so back up first.)

### 📄 Export to PDF
One click generates a clean, printable financial report — summary, budget status, savings quest, category breakdown, and a full transaction table — then opens your browser's print dialog so you can **Save as PDF**. Works offline and on mobile; no libraries.

### 🔮 The Oracle (insights & education)
A retro advisor that reads **your own tracked data** and gives personalised tips — savings rate, biggest spending category, emergency-fund coverage, budget and goal nudges — plus rotating general education on stocks & gold (diversification, dollar-cost averaging, gold as a hedge). Tips type out character-by-character with RPG-textbox blips. Works offline. *Educational only — not financial advice.*

### 📳 Haptic feedback
A tiny buzz on supported devices (Android) for key actions and milestones — earning, spending, level-ups, and quest/skin unlocks.

### 🎁 Daily chest
A daily bounty on the Quest Board — open it once per day for a coin-shower animation and a random tip, building a daily-login streak.

### ⚔️ Weekly bounties
Three rotating challenges on the Quest Board that **reset every Monday**, computed live from the current week's entries (log 5 entries, log income, spend across 3 categories, open the chest, and more). The set is seeded by the week so it's stable all week and rotates afterward. Clear all three for a celebration and a weekly-clear streak, with a live "resets in N days" countdown.

### 🔥 Combos
Logging several entries in quick succession plays rising chiptune blips, with a message at every fifth. The chain breaks after a short idle gap (session-only, never saved).

### 🎨 Unlockable skins
Retro theme palettes that re-skin the whole app — Classic, Handheld, 16-Bit, Arcade, **Fantasy** (a desert kingdom at sunset) and **Undersea** (abyssal navy & bioluminescent teal) unlock as your balance grows, and a secret **Midas** gold skin unlocks only after you complete every Side Quest.

Each skin also has its own pixel frame: a clean Classic bevel, a Handheld bezel, a rounded 16-Bit window, arcade corner brackets, Fantasy sandstone and tile, Undersea coral and Midas engraving. The drawings are in `tools/build-frames.cjs`; run `node tools/build-frames.cjs` after changing one.

### 🌈 Secret cheat
Enter the classic cheat code (↑↑↓↓←→←→ B A) on a keyboard, or tap the title 8 times on mobile, to toggle rainbow mode with a coin rain.

### 🌧️ Themed ambient floats
Each zone has its own drifting ambience that changes with your active skin: **slow rain** in Neon City, **snow** on the Frozen Peak, **fish** swimming through Kraken Deep, and twinkling **motes** tinted to each other biome (green pollen in the meadow, crystal sparks in the cave, gold fairy-dust in the dunes, stardust in the cosmos). They never block clicks, and they respect your "reduced motion" setting.

### 🎶 Chiptune jukebox
Looping 8-bit tracks, 30 seconds or longer, generated live with the Web Audio API (no audio files) — **one original theme per skin, locked behind that skin**. The MUSIC button cycles OFF → Classic → Handheld → 16-Bit → Arcade → Fantasy → Undersea → Midas, **skipping any track whose skin you haven't unlocked yet** (Classic is always free). Every track is an original chiptune tune written to match its skin's mood (heroic 8-bit march, lo-fi handheld, lush 16-bit pads, neon arcade pulse, bouncy storybook romp, deep-water mystery, regal golden fanfare), and selecting any unlocked skin auto-plays its theme while music is on.

### 🗺️ World zones
Every skin is paired with a biome, and **your active skin decides which realm you stand in** — picking a skin in the Vault switches the palette, the world behind the app, and the theme music all at once: **🏙️ NEON CITY (Classic) · 🌱 GREEN MEADOW (Handheld) · 💎 CRYSTAL CAVE (16-Bit) · 🏔️ FROZEN PEAK (Arcade) · 🏜️ GOLDEN DUNES (Fantasy) · 🐙 KRAKEN DEEP (Undersea) · 🌌 THE COSMOS (Midas)**. Each biome is a layered pixel scene painted in code (a windmill in LCD greens, mirrored crystals, northern lights over neon peaks, a desert palace at sunset, a kraken in the kelp, gold ruins under a ringed planet), and the skin picker shows a small picture of every world. Skins unlock as your balance grows (Midas only after completing *every* deed). The starfield is the reward: stars are dim in the city and grow brighter in each later realm, blazing in full only once you don the Midas skin and ascend to THE COSMOS.

### 🌧️ Budget-driven weather
The sky reacts to your Budget Boss. Stay healthy and it's **clear**; as you approach the limit it **clouds over**, then **rains** in the danger zone, and breaks into a **lightning storm** once you blow the budget — wordless, ambient feedback on how the month is going (respects reduced-motion).

### ✨ Parallax starfield + day/night
Slow-drifting pixel stars twinkle behind the panels, and the sky shifts with your real local time — warm dawn, bright day, dusk, and a deep starry night with a moon (respects reduced-motion).

### 🪙 Juicy numbers
The Balance/Income/Spent figures animate counting up and down, and coins fly into the balance when you log income.

### 🎵 Chiptune sound effects
Coin pickups, spend blips, error buzzes, boss roars, and victory fanfares — all generated live with the Web Audio API (no audio files). Toggle with the SOUND button; sound and music each have a volume slider in the Vault.

---

## 🚀 Getting started

### Just open it
Download or clone the repo and open **`index.html`** in any modern browser. That's it — no build step, no server.

```bash
git clone https://github.com/<your-username>/coin-quest.git
cd coin-quest
# then double-click index.html, or:
start index.html      # Windows
open index.html       # macOS
```

### Single-file version
Prefer one portable file you can email or drop anywhere? Run the build to inline the CSS and JS into a single HTML file:

```powershell
pwsh ./build.ps1      # outputs dist/coin-quest.html
```

`dist/coin-quest.html` is completely self-contained (the only external request is the Google Fonts pixel typeface).

---

## 📱 Install as an app (PWA)

Octrovebox is a **Progressive Web App** — install it for a home-screen icon, a fullscreen view with no browser chrome, and full **offline** support (a service worker caches the app shell). No app store required.

**Android (Chrome):** open the site → menu (⋮) → **Install app** / **Add to Home screen**.

**iPhone/iPad (Safari):** open the site → Share button → **Add to Home Screen**.

**Desktop (Chrome/Edge):** open the site → click the **install icon** in the address bar.

> The service worker requires HTTPS, so install from the deployed site (e.g. GitHub Pages), not from a local `file://` path.

When a new version is deployed, the app shows a **"★ NEW VERSION READY"** banner — tap **REFRESH** to update instantly. No cache-clearing needed.

---

## 🗂️ Project structure

```
coin-quest/
├── index.html             # markup / structure
├── privacy.html           # privacy policy (English and Indonesian)
├── styles.css             # the 8-bit theme (palette, pixel bevels, CRT overlay)
├── app.js                 # all logic (state, persistence, rendering, sound)
├── manifest.webmanifest   # PWA manifest (name, icons, theme)
├── sw.js                  # service worker (offline app-shell cache)
├── logo.png               # in-app logo (octopus in a treasure chest)
├── icon-192.png           # app icons; all drawn by tools/build-icons.cjs
├── icon-512.png
├── apple-touch-icon.png
├── favicon-32.png
├── build.ps1              # inlines CSS/JS into dist/coin-quest.html
├── tools/build-icons.cjs  # regenerates the app icons and logo
├── README.md
└── LICENSE
```

---

## 🛠️ Tech

- **HTML + CSS + vanilla JS** — no frameworks, no build tooling required
- **localStorage** for persistence (key: `coinQuest.v1`)
- **Web Audio API** for procedurally generated chiptune SFX
- **Press Start 2P** + **VT323** pixel fonts via Google Fonts

## 🎨 Design notes

The theme leans into a real 8-bit console aesthetic rather than a generic "dashboard" look: a deep navy void background, candy-bright accents, chunky beveled "sprite" panels with hard pixel shadows, animated scanlines and a CRT vignette overlay, and a bobbing pixel title.

---

## 📦 Data & privacy

All data stays on your device in `localStorage`. Your entries are never sent anywhere (see `privacy.html`). **ERASE SAVE FILE** wipes every entry and all progress, but keeps your settings, PIN and Memory Card slots; clearing the site data removes everything.

## 📄 License

[MIT](LICENSE)

---

*© OCTROVEBOX*
