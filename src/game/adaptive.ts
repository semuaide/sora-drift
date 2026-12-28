// Mesin Tingkat Adaptif & Flow — menyimpan performa pemain lintas sesi di localStorage.
export interface AdaptiveState {
  v: 1;
  skill: number; // 0..1
  winStreak: number;
  lossStreak: number;
  runs: number;
  wins: number;
  history: { w: 0 | 1; p: number; s: number }[];
}
export interface RunReport {
  win: boolean;
  perf: number; // 0..1 kualitas permainan (akurasi, combo, sisa nyawa, progres)
  progress: number; // 0..1 seberapa jauh ronde berjalan sebelum selesai
}
export interface AdaptResult {
  dir: "up" | "down" | "same";
  title: string;
  sub: string;
  skill: number;
  level: number; // 1..10 untuk badge
  state: AdaptiveState;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function freshState(): AdaptiveState {
  return { v: 1, skill: 0.35, winStreak: 0, lossStreak: 0, runs: 0, wins: 0, history: [] };
}

export function loadAdaptive(key: string): AdaptiveState {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    if (raw && raw.v === 1 && typeof raw.skill === "number") {
      const s = { ...freshState(), ...raw } as AdaptiveState;
      s.skill = clamp(s.skill, 0, 1);
      if (!Array.isArray(s.history)) s.history = [];
      return s;
    }
  } catch { /* abaikan */ }
  return freshState();
}

export function saveAdaptive(key: string, s: AdaptiveState) {
  try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* abaikan */ }
}

export function levelOf(s: AdaptiveState) { return 1 + Math.round(clamp(s.skill, 0, 1) * 9); }

/** Pengali tantangan dasar dari skill tersimpan: 0.80 (santai) .. 1.30 (menantang). */
export function challengeMul(s: AdaptiveState) { return 0.8 + clamp(s.skill, 0, 1) * 0.5; }

/**
 * Pengali tantangan langsung di tengah ronde.
 * flow: -1 (pemain kesulitan) .. +1 (pemain mendominasi). Berubah halus, dibatasi ±18%.
 */
export function liveMul(s: AdaptiveState, flow: number) {
  return challengeMul(s) * (1 + clamp(flow, -1, 1) * 0.18);
}

/** Catat hasil satu ronde, sesuaikan skill secara halus, simpan, dan kembalikan pesan. */
export function recordRun(key: string, r: RunReport): AdaptResult {
  const s = loadAdaptive(key);
  const perf = clamp(r.perf, 0, 1);
  const progress = clamp(r.progress, 0, 1);
  s.runs++;
  if (r.win) { s.wins++; s.winStreak++; s.lossStreak = 0; } else { s.lossStreak++; s.winStreak = 0; }
  const before = s.skill;
  let dir: AdaptResult["dir"] = "same";
  let title = "";
  let sub = "";
  if (r.win) {
    const dominating = perf >= 0.6 || s.winStreak >= 2;
    if (dominating) {
      const step = 0.06 + 0.05 * perf + (s.winStreak >= 3 ? 0.02 : 0);
      s.skill = clamp(s.skill + step, 0, 1);
      dir = s.skill > before + 0.001 ? "up" : "same";
      title = "Tingkat Adaptif Naik";
      sub = s.winStreak >= 2 ? s.winStreak + " kemenangan beruntun — tantangan berikutnya sedikit lebih seru!" : "Kamu mendominasi! Tantangan berikutnya sedikit lebih seru.";
    } else {
      s.skill = clamp(s.skill + 0.02, 0, 1);
      title = "Menang!";
      sub = "Terus begitu, ritmemu makin mantap.";
    }
  } else {
    const struggle = s.lossStreak >= 2 || progress < 0.4 || perf < 0.3;
    if (struggle) {
      s.skill = clamp(s.skill - (s.lossStreak >= 2 ? 0.1 : 0.07), 0, 1);
      dir = s.skill < before - 0.001 ? "down" : "same";
      title = "Santai saja!";
      sub = s.lossStreak >= 2 ? "Kalah dua kali? Tidak apa-apa. Tantangan dilonggarkan sedikit, kamu pasti bisa!" : "Tantangan dilonggarkan sedikit. Coba lagi, kamu makin jago!";
    } else {
      s.skill = clamp(s.skill - 0.025, 0, 1);
      title = "Hampir saja!";
      sub = "Sedikit lagi! Setiap ronde membuatmu lebih hebat.";
    }
  }
  s.history.push({ w: r.win ? 1 : 0, p: Math.round(perf * 100) / 100, s: Math.round(s.skill * 1000) / 1000 });
  if (s.history.length > 30) s.history.splice(0, s.history.length - 30);
  saveAdaptive(key, s);
  return { dir, title, sub, skill: s.skill, level: levelOf(s), state: s };
}

