const ADAPT_KEY = "sora-drift-adaptive-v1";
let adaptLv = levelOf(loadAdaptive(ADAPT_KEY));
let adaptRes: AdaptResult | null = null;
import "./style.css";
import { Game, MODES, type Mode, type HudState } from "./game/game";
import { audio } from "./game/audio";
import { AdaptResult, loadAdaptive, levelOf, recordRun } from "./game/adaptive";
import { BOOKS, coverHTML, readerHTML, vaultHTML, shelfHTML, loadUnlocked, saveUnlocked, unlockNext, type Book } from "./ui/books";

const ui = document.getElementById("ui")!;
const canvas = document.getElementById("gl") as HTMLCanvasElement;

const I = {
  sound: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a8.5 8.5 0 0 1 0 12"/></svg>`,
  mute: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.5"/><rect x="14" y="5" width="4" height="14" rx="1.5"/></svg>`,
  book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16"/><path d="M9 7h7"/></svg>`,
  sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  storm: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16a4 4 0 0 1-.5-8A5.5 5.5 0 0 1 17 7.5 4 4 0 0 1 17.5 16"/><path d="M13 12l-2.5 4.5H13L11 21"/></svg>`,
  leaf: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19c0-8 5-14 14-14 0 9-5 14-14 14z"/><path d="M5 19c3-4 6-7 10-9"/></svg>`,
  down: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v14M6 13l6 6 6-6"/></svg>`,
};

let unlocked = loadUnlocked();
let fresh: number[] = [];
let muted = false;
try { muted = localStorage.getItem("sora-muted") === "1"; } catch { /* */ }
let selected: Mode = "senja";
const bestKey = (m: Mode) => "sora-best-" + m;
const getBest = (m: Mode) => { try { return Number(localStorage.getItem(bestKey(m)) || 0); } catch { return 0; } };

ui.innerHTML = `
  <section class="title" id="title">
    <div class="title-top">
      <span class="brand-chip"><i></i>SEMUAIDE GITHUB</span>
      <div style="display:flex;gap:8px">
        <button class="round-btn" id="t-sound" aria-label="Suara"></button>
        <button class="round-btn" id="t-rak" aria-label="Rak Pustaka">${I.book}</button>
      </div>
    </div>
    <div class="title-hero">
      <div class="eyebrow">Meluncur di Lautan Awan</div>
      <h1>Sora<br /><em>Drift</em></h1>
      <p class="tagline">Menyelam mengumpulkan kecepatan, lalu tarik naik menembus Cincin Angin menuju Kuil Langit.</p>
      <span class="adapt-chip"><i></i>Tingkat Adaptif ${adaptLv}/10</span>
    </div>
    <div class="title-bottom">
      <div class="panel">
        <div class="panel-label"><span>Pilih Penerbangan</span><span id="rak-mini"></span></div>
        <div class="modes" id="modes"></div>
        <div class="cta-row">
          <button class="btn primary" id="t-start">MULAI TERBANG</button>
          <button class="btn ghost" id="t-rak2" aria-label="Rak Pustaka">${I.book}&nbsp;Rak Pustaka</button>
        </div>
      </div>
      <div class="hint">Geser satu jari untuk mengarahkan · Tahan tombol Menyelam untuk menambah kecepatan</div>
    </div>
  </section>

  <section class="hud hidden" id="hud">
    <div class="hud-top">
      <div class="stat dist"><small>Jarak / Target</small><b id="h-dist">0 <span>/ 0 m</span></b><div class="prog"><i id="h-prog"></i></div></div>
      <div class="stat chain"><small>Rantai Kombo</small><b id="h-chain">×0</b></div>
      <div class="stat"><small>Perisai</small><div class="shields" id="h-shield"></div></div>
      <div class="hud-btns">
        <button class="round-btn" id="h-sound" aria-label="Suara"></button>
        <button class="round-btn" id="h-pause" aria-label="Jeda">${I.pause}</button>
      </div>
    </div>
    <div class="bless-row" id="h-bless"></div>
    <div class="energy"><small>ENERGI ANGIN</small><div class="bar"><i id="h-energy"></i></div></div>
    <button class="dive-btn" id="dive" aria-label="Menyelam">${I.down}<span>MENYELAM</span></button>
    <div class="controls-hint" id="hint">Geser untuk mengarahkan · tahan MENYELAM lalu tarik naik lewat cincin</div>
  </section>
  <div class="toast" id="toast"><b></b><span></span></div>
  <div class="banner" id="banner"><b></b><span></span></div>
  <div id="layer"></div>
`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const layer = $("layer");

function renderModes() {
  const icons: Record<Mode, string> = { senja: I.sun, badai: I.storm, santai: I.leaf };
  $("modes").innerHTML = MODES.map((m) => `<button class="mode${m.id === selected ? " on" : ""}" data-mode="${m.id}">
    <span class="ico">${icons[m.id]}</span>
    <span><b>${m.name}</b><small>${m.desc}</small></span>
    <span class="best">Terbaik<b>${getBest(m.id) ? getBest(m.id) + " m" : "—"}</b></span>
  </button>`).join("");
  $("rak-mini").textContent = `Pustaka ${unlocked.length}/${BOOKS.length}`;
}
renderModes();

function renderSound() {
  for (const id of ["t-sound", "h-sound"]) $(id).innerHTML = muted ? I.mute : I.sound;
}
renderSound();
function toggleSound() {
  muted = !muted; audio.setMuted(muted); renderSound();
  try { localStorage.setItem("sora-muted", muted ? "1" : "0"); } catch { /* */ }
}

// ---------------- game ----------------
let toastT = 0, bannerT = 0;
function toast(title: string, sub: string) {
  const el = $("toast");
  el.querySelector("b")!.textContent = title;
  el.querySelector("span")!.textContent = sub;
  el.classList.add("show");
  window.clearTimeout(toastT);
  toastT = window.setTimeout(() => el.classList.remove("show"), 2400);
}
function banner(text: string, sub?: string) {
  const el = $("banner");
  el.querySelector("b")!.textContent = text;
  el.querySelector("span")!.textContent = sub || "";
  el.classList.add("show");
  window.clearTimeout(bannerT);
  bannerT = window.setTimeout(() => el.classList.remove("show"), 1800);
}

function hud(h: HudState) {
  $("h-dist").innerHTML = `${Math.round(h.dist)} <span>/ ${h.target} m</span>`;
  ($("h-prog") as HTMLElement).style.width = Math.min(100, (h.dist / h.target) * 100) + "%";
  $("h-chain").textContent = h.mult && h.chain >= 2 ? (h.chain >= 12 ? "ARUS EMAS!" : "RANTAI x" + h.chain) : "×" + h.chain;
  ($("h-chain") as HTMLElement).style.fontSize = h.chain >= 12 ? "15px" : "";
  $("h-shield").innerHTML = [0, 1, 2, 3].map((i) => `<i class="${i < h.shield ? "on" : ""}"></i>`).join("");
  ($("h-energy") as HTMLElement).style.width = Math.round(h.energy * 100) + "%";
  const bl = $("h-bless");
  const html = h.blessings.map((b) => `<span class="bless-pill">${b}</span>`).join("");
  if (bl.innerHTML !== html) bl.innerHTML = html;
}

const game = new Game(canvas, {
  hud,
  toast,
  banner,
  end: (win, stats) => showResult(win, stats),
});

let last = performance.now();
let frozen = false;
function loop(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!frozen) game.update(dt);
  else game.composer.render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
window.addEventListener("resize", () => game.resize());

// ---------------- flow ----------------
function showTitle() {
  $("title").classList.remove("hidden");
  $("hud").classList.add("hidden");
  layer.innerHTML = "";
  unlocked = loadUnlocked();
  renderModes();
  game.toTitle();
}
function startGame(mode: Mode) {
  audio.unlock(); audio.setMuted(muted);
  selected = mode;
  $("title").classList.add("hidden");
  $("hud").classList.remove("hidden");
  layer.innerHTML = "";
  $("hint").style.opacity = "1";
  window.setTimeout(() => { $("hint").style.opacity = "0"; }, 6500);
  adaptRes = null;
  game.adapt = loadAdaptive(ADAPT_KEY);
  game.start(mode);
}

function showResult(win: boolean, stats: { dist: number; rings: number; bestChain: number; orbs: number; mode: Mode; shield: number; hits: number }) {
  {
    const target = (MODES.find((m) => m.id === stats.mode) || MODES[0]).target;
    const progress = Math.min(1, stats.dist / Math.max(1, target));
    const perf = win ? Math.min(1, 0.35 + Math.max(0, stats.shield) / 3 * 0.4 + Math.min(stats.bestChain, 12) / 12 * 0.25) : Math.min(1, progress * 0.6 + Math.min(stats.bestChain, 10) / 10 * 0.2);
    adaptRes = recordRun(ADAPT_KEY, { win, perf, progress: win ? 1 : progress });
    adaptLv = adaptRes.level;
  }
  const n = win ? 3 + Math.floor(Math.random() * 2) : 1;
  const got = unlockNext(unlocked, n);
  unlocked = [...unlocked, ...got.map((b) => b.id)];
  saveUnlocked(unlocked);
  fresh = got.map((b) => b.id);
  const best = getBest(stats.mode);
  if (stats.dist > best) { try { localStorage.setItem(bestKey(stats.mode), String(stats.dist)); } catch { /* */ } }
  if (got.length) window.setTimeout(() => audio.book(), 500);
  $("hud").classList.add("hidden");
  const consolation = got[0];
  layer.innerHTML = `<div class="overlay" id="result">
    <div class="card-panel">
      <div class="eyebrow2">${win ? "Kuil Langit" : "Mendarat di Awan"}</div>
      <h2>${win ? "Penerbangan Sempurna" : "Perjalanan Berakhir"}</h2>
      <p class="sub">${win ? "Kamu tiba di Kuil Langit. Pustaka Langit membuka hadiah untukmu." : "Angin membawamu turun lebih awal — tetap ada satu buku penghibur untukmu."}</p>
      ${adaptRes ? `<div class="adapt-note ${adaptRes.dir}" role="status"><b>${adaptRes.dir === "up" ? "▲ " : adaptRes.dir === "down" ? "♥ " : "✦ "}${adaptRes.title}</b><span>${adaptRes.sub}</span><small>Tingkat Adaptif ${adaptRes.level}/10</small></div>` : ""}
      <div class="stats-grid">
        <div><small>Jarak</small><b>${stats.dist} m</b></div>
        <div><small>Cincin</small><b>${stats.rings}</b></div>
        <div><small>Rantai</small><b>x${stats.bestChain}</b></div>
      </div>
      ${got.length ? `<div class="award-title">${win ? "Hadiah Pustaka Langit" : "Buku Penghibur"}</div>
      <div class="award${got.length === 4 ? " award-four" : ""}">${got.map((b, i) => `<button data-book="${b.id}" style="animation-delay:${i * 0.12}s" aria-label="${b.title}">${coverHTML(b)}</button>`).join("")}</div>
      <div class="tap">Ketuk sampul untuk membaca kerangka &amp; ringkasan bab</div>`
      : `<div class="award-title">Semua ${BOOKS.length} buku sudah terbuka!</div>`}
      <div class="stack">
        <button class="btn primary" id="r-again">TERBANG LAGI</button>
        <div class="row"><button class="btn ghost" id="r-rak" style="flex:1">${I.book}&nbsp;Pustaka Langit</button><button class="btn ghost" id="r-menu" style="flex:1">Menu</button></div>
      </div>
    </div>
  </div>`;
  void consolation;
}

function showPause() {
  if (game.state !== "play") return;
  game.pause();
  layer.innerHTML = `<div class="overlay" id="pause"><div class="card-panel pause-list">
    <div class="eyebrow2">Jeda</div><h2>Angin Menunggu</h2><p class="sub">${game.mode.name}</p>
    <div class="stack">
      <button class="btn primary" id="p-resume">LANJUTKAN</button>
      <button class="btn ghost" id="p-restart">Ulangi Penerbangan</button>
      <button class="btn ghost" id="p-menu">Kembali ke Menu</button>
    </div></div></div>`;
}

let vaultCat = "Semua", vaultQ = "";
function openVault() {
  audio.unlock();
  $("title").classList.add("hidden");
  layer.innerHTML = vaultHTML(unlocked, fresh);
  renderShelf();
}
function renderShelf() {
  const shelf = layer.querySelector("[data-shelf]");
  if (shelf) shelf.innerHTML = shelfHTML(unlocked, fresh, vaultCat, vaultQ);
}
function openReader(id: number) {
  const b = BOOKS.find((x) => x.id === id) as Book | undefined;
  if (!b || !unlocked.includes(id)) return;
  audio.click();
  const wrap = document.createElement("div");
  wrap.innerHTML = readerHTML(b);
  (layer.querySelector(".overlay") || layer.querySelector(".vault") || layer).appendChild(wrap.firstElementChild!);
}

// ---------------- events ----------------
ui.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest("button, [data-close-reader]") as HTMLElement | null;
  if (!t) return;
  if (t.dataset.mode) { selected = t.dataset.mode as Mode; audio.unlock(); audio.click(); renderModes(); return; }
  if (t.dataset.cat) { vaultCat = t.dataset.cat; vaultQ = ""; audio.click(); layer.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", (c as HTMLElement).dataset.cat === vaultCat)); renderShelf(); return; }
  if (t.dataset.book) { openReader(Number(t.dataset.book)); return; }
  if (t.hasAttribute("data-close-reader")) {
    if (t.classList.contains("reader-wrap") && (e.target as HTMLElement).closest(".reader") && !(e.target as HTMLElement).closest(".reader-x")) return;
    t.closest(".reader-wrap")?.remove(); return;
  }
  if (t.hasAttribute("data-vault-back")) { layer.innerHTML = ""; $("title").classList.remove("hidden"); fresh = []; if (game.state !== "title") game.toTitle(); return; }
  switch (t.id) {
    case "t-sound": case "h-sound": audio.unlock(); toggleSound(); break;
    case "t-rak": case "t-rak2": openVault(); break;
    case "t-start": startGame(selected); break;
    case "h-pause": showPause(); break;
    case "p-resume": layer.innerHTML = ""; game.resume(); break;
    case "p-restart": startGame(game.mode.id); break;
    case "p-menu": showTitle(); break;
    case "r-again": startGame(game.mode.id); break;
    case "r-rak": openVault(); break;
    case "r-menu": showTitle(); break;
  }
});
ui.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.hasAttribute("data-vault-q")) { vaultQ = t.value; renderShelf(); }
});

// steering: one-thumb drag
let pid: number | null = null;
let ox = 0, oy = 0;
const RANGE = () => Math.min(window.innerWidth, window.innerHeight) * 0.22;
canvas.addEventListener("pointerdown", (e) => {
  audio.unlock();
  if (game.state !== "play" || pid !== null) return;
  pid = e.pointerId; ox = e.clientX; oy = e.clientY;
  canvas.setPointerCapture(pid);
});
canvas.addEventListener("pointermove", (e) => {
  if (e.pointerId !== pid) return;
  const r = RANGE();
  game.steerX = Math.max(-1, Math.min(1, (e.clientX - ox) / r));
  game.steerY = Math.max(-1, Math.min(1, -(e.clientY - oy) / r));
});
const endPtr = (e: PointerEvent) => { if (e.pointerId !== pid) return; pid = null; game.steerX = 0; game.steerY = 0; };
canvas.addEventListener("pointerup", endPtr);
canvas.addEventListener("pointercancel", endPtr);

const dive = $("dive");
const setDive = (v: boolean) => { game.diving = v; dive.classList.toggle("on", v); };
dive.addEventListener("pointerdown", (e) => { e.preventDefault(); audio.unlock(); setDive(true); });
dive.addEventListener("pointerup", () => setDive(false));
dive.addEventListener("pointerleave", () => setDive(false));
dive.addEventListener("pointercancel", () => setDive(false));

const keys = new Set<string>();
window.addEventListener("keydown", (e) => {
  keys.add(e.key);
  if (e.key === " " || e.key === "Shift") setDive(true);
  if (e.key === "Escape" || e.key === "p") { if (game.state === "play") showPause(); else if (game.state === "paused") { layer.innerHTML = ""; game.resume(); } }
  syncKeys();
});
window.addEventListener("keyup", (e) => { keys.delete(e.key); if (e.key === " " || e.key === "Shift") setDive(false); syncKeys(); });
function syncKeys() {
  if (pid !== null) return;
  let x = 0, y = 0;
  if (keys.has("ArrowLeft") || keys.has("a")) x -= 1;
  if (keys.has("ArrowRight") || keys.has("d")) x += 1;
  if (keys.has("ArrowUp") || keys.has("w")) y += 1;
  if (keys.has("ArrowDown") || keys.has("s")) y -= 1;
  game.steerX = x; game.steerY = y;
}
document.addEventListener("visibilitychange", () => { if (document.hidden && game.state === "play") showPause(); });

// debug / preview hooks
(window as unknown as { __sora: unknown }).__sora = {
  game,
  get frozen() { return frozen; }, set frozen(v: boolean) { frozen = v; },
  startGame, showTitle, openVault,
  unlock(ids: number[]) { unlocked = ids; saveUnlocked(ids); fresh = []; },
  step(n: number, dt = 1 / 60) { for (let i = 0; i < n; i++) game.update(dt); },
};
