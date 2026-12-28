import data from "../data/books.json";

export interface Book { id: number; title: string; author: string; category: string; summary: string; chapters: { title: string; summary: string; takeaway: string }[] }
export const BOOKS = data as Book[];
const KEY = "sora-pustaka-v1-tema";

export function loadUnlocked(): number[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "number") : []; } catch { return []; }
}
export function saveUnlocked(ids: number[]) { try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* ignore */ } }
export function unlockNext(cur: number[], n: number): Book[] {
  const pool = BOOKS.filter((b) => !cur.includes(b.id));
  const out: Book[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const PAL = [["#e9a94a", "#8a4a2c"], ["#d9714f", "#6a2c3a"], ["#c9a3c4", "#4a3a6a"], ["#9db56a", "#3a5a3a"], ["#f6b98a", "#7a3e2c"], ["#8fa6d6", "#2c3a6a"]];
const base = import.meta.env.BASE_URL;

export function coverHTML(b: Book, locked = false) {
  const [c1, c2] = PAL[b.id % PAL.length];
  return `<div class="book-card">
    <div class="cover${locked ? " locked" : ""}" style="--c1:${c1};--c2:${c2}">
      ${locked
        ? `<svg class="cover-art" viewBox="0 0 100 140" preserveAspectRatio="xMidYMid slice" aria-hidden><circle cx="50" cy="60" r="34" fill="none" stroke="${c1}" stroke-opacity="0.6" stroke-width="1.5"/><circle cx="50" cy="60" r="22" fill="none" stroke="${c1}" stroke-opacity="0.5" stroke-width="1.5"/></svg>
           <div class="cover-lock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>TERKUNCI</span></div>`
        : `<img class="cover-img" src="${base}covers/${b.id}.jpg" alt="Sampul ${esc(b.title)}" decoding="async" draggable="false" />`}
    </div>
    ${!locked ? `<div class="cover-cap"><b>${esc(b.title)}</b><small>${esc(b.author)}</small></div>` : ""}
  </div>`;
}

export function readerHTML(b: Book) {
  return `<div class="reader-wrap" data-close-reader>
    <div class="reader" role="dialog" aria-label="${esc(b.title)}">
      <div class="reader-grip"></div>
      <button class="round-btn reader-x" aria-label="Tutup" data-close-reader><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="reader-head">
        ${coverHTML(b)}
        <div><span class="tag">${esc(b.category)}</span><h2>${esc(b.title)}</h2><p class="author">${esc(b.author)}</p></div>
      </div>
      <p class="reader-sum">${esc(b.summary)}</p>
      <h3 class="reader-h3">Kerangka &amp; Ringkasan Bab</h3>
      <ol class="chapters">
        ${b.chapters.map((c, i) => `<li><span class="ch-n">${String(i + 1).padStart(2, "0")}</span><div><h4>${esc(c.title)}</h4><p>${esc(c.summary)}</p><p class="take"><b>Inti:</b> ${esc(c.takeaway)}</p></div></li>`).join("")}
      </ol>
    </div>
  </div>`;
}

export function vaultHTML(unlocked: number[], fresh: number[]) {
  const cats = ["Semua", "Terbuka", ...Array.from(new Set(BOOKS.map((b) => b.category)))];
  return `<div class="vault">
    <header class="vault-head">
      <button class="round-btn" aria-label="Kembali" data-vault-back><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></button>
      <div class="vault-title"><small>KOLEKSI BUKU DARI LANGIT</small><h1>Pustaka Langit</h1></div>
      <div class="vault-count"><b>${unlocked.length}</b>/${BOOKS.length}</div>
    </header>
    <div class="vault-prog"><i style="width:${(unlocked.length / BOOKS.length) * 100}%"></i></div>
    ${fresh.length ? `<div class="vault-fresh"><span><b>Buku baru tiba!</b> ${fresh.length} buku masuk ke Pustaka Langit.</span></div>`
      : unlocked.length === 0 ? `<div class="vault-fresh"><span>Capai Kuil Langit untuk membuka 3–4 buku. Mendarat lebih awal tetap memberimu 1 buku.</span></div>` : ""}
    <label class="search"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input placeholder="Cari judul atau penulis…" data-vault-q /></label>
    <div class="chips">${cats.map((c, i) => `<button class="chip${i === 0 ? " on" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>
    <div class="shelf" data-shelf></div>
  </div>`;
}

export function shelfHTML(unlocked: number[], fresh: number[], cat: string, q: string) {
  const list = BOOKS.filter((b) => {
    const u = unlocked.includes(b.id);
    if (cat === "Terbuka" && !u) return false;
    if (cat !== "Semua" && cat !== "Terbuka" && b.category !== cat) return false;
    if (q) { const s = q.toLowerCase(); return u && (b.title + " " + b.author + " " + b.category).toLowerCase().includes(s); }
    return true;
  }).sort((a, b) => Number(unlocked.includes(b.id)) - Number(unlocked.includes(a.id)) || Number(fresh.includes(b.id)) - Number(fresh.includes(a.id)) || a.id - b.id);
  if (!list.length) return `<p class="empty">Tidak ada buku yang cocok.</p>`;
  return list.map((b) => {
    const u = unlocked.includes(b.id);
    return `<button class="slot${fresh.includes(b.id) ? " fresh" : ""}" ${u ? "" : "disabled"} data-book="${b.id}" aria-label="${u ? esc(b.title) : "Buku terkunci"}">${coverHTML(b, !u)}${fresh.includes(b.id) ? '<span class="new">BARU</span>' : ""}</button>`;
  }).join("");
}
