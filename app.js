import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, collection, onSnapshot, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import * as CFG from "./firebase-config.js";
const firebaseConfig = CFG.firebaseConfig;
const DEV_EMAILS = (CFG.devEmails || []).map(e => String(e).toLowerCase());

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* =========================================================
   픽셀 스프라이트 (16x14)
   o 외곽선 b 몸 w 배/흰자 k 눈 p 볼터치 n 코/입 f 발 e 귀안쪽 s 무늬 q 가시
   ========================================================= */
const SPR_HAM = [
  "....oo....oo....", "...oeeo..oeeo...", "...obbbbbbbbo...", "..obbbbbbbbbbo..",
  ".obbkbbbbbbkbbo.", ".obbkbbbbbbkbbo.", ".obbbbbwwbbbbbo.", "obppbbwnnwbbppbo",
  "obbbbwwwwwwbbbbo", "obbbwwwwwwwwbbbo", ".obbwwwwwwwwbbo.", "..obbwwwwwwbbo..",
  "...oobbbbbboo...", "....of....fo...."
];
const SPR_FROG = [
  "..ooo......ooo..", ".owwwo....owwwo.", ".owkwobbbbowkwo.", ".obbbbbbbbbbbbo.",
  "obsbbbbbbbbbbsbo", "obbbbbbbbbbbbbbo", "obppbbnnnnbbppbo", "obbbbbbbbbbbbbbo",
  ".obbwwwwwwwwbbo.", ".obwwwwwwwwwwbo.", "obbwwwwwwwwwwbbo", "ofbbwwwwwwwwbbfo",
  "offobbbbbbbboffo", ".oo..oooooo..oo."
];
const SPR_HEDGE = [
  "...q.q.q.q.q....", "..qqqqqqqqqqq...", ".qqqqqqqqqqqqq..", "qqqqqqqqqqqqqqq.",
  "qqqqobbbbbboqqqq", "qqqobbkbbkbboqqq", "qqqobbkbbkbboqqq", "qqobpbbnnbbpboqq",
  "qqobbbbwwbbbboqq", ".qobbwwwwwwbboq.", ".qqobwwwwwwboqq.", "..qqobbbbbboqq..",
  "...qoobbbbooq...", "....of....fo...."
];
const SPR_SUGAR = [
  "..oo........oo..", "..oeo......oeo..", "..obbbbbbbbbbo..", ".obbbbbbbbbbbbo.",
  ".obkkbbbbbbkkbo.", ".obkkbbbbbbkkbo.", ".obbbbbnnbbbbbo.", "oobpbbwwwwbbpboo",
  "obbbbwwwwwwbbbbo", "obbbwwwwwwwwbbbo", "obbbwwwwwwwwbbbo", ".obbbwwwwwwbbbo.",
  "..oobbbbbbbboo..", "...of......fo..."
];
const SPR_GUINEA = [
  "....oooooooo....", "..oobbbbsssboo..", ".oebbbbbssssbeo.", ".obbbbbbsssssbo.",
  "obbkbbbbsssskbbo", "obbkbbbbsssskbbo", "obbbbbbwwssssbbo", "obppbbwnnwssppbo",
  "obbbbwwwwwwsbbbo", "obbbwwwwwwwwbbbo", "obbbwwwwwwwwbbbo", ".obbbwwwwwwbbbo.",
  "..oobbbbbbbboo..", "...of......fo..."
];
const BASE = { e: "#f6a5a5", k: "#1d1d1d", p: "#ff9e9e", n: "#e5707a", f: "#f4b6a8" };

const SPECIES = {
  golden:   { face: 14, cat: "ham", n: "골든 햄스터",     short: "골든",     ds: "순하고 손을 잘 타는 아이", spr: SPR_HAM, pal: { b: "#eaa35c", w: "#fde8cb", o: "#7a4a24" } },
  jungle:   { face: 14, stripe: true, cat: "ham", n: "정글리안 햄스터", short: "정글리안", ds: "작고 동글동글 겁쟁이",     spr: SPR_HAM, pal: { b: "#c9c3be", w: "#ffffff", o: "#5f5a57" } },
  choco:    { face: 14, cat: "ham", n: "초코 햄스터",     short: "초코",     ds: "먹는 걸 제일 좋아해",       spr: SPR_HAM, pal: { b: "#8a5a3c", w: "#e0b892", o: "#3e2414" } },
  panda:    { face: 14, band: true, cat: "ham", n: "판다 햄스터",     short: "판다",     ds: "흑백 귀가 매력 포인트",     spr: SPR_HAM, pal: { b: "#f8f5ef", w: "#ffffff", o: "#2a2a2a", e: "#2a2a2a" } },
  pudding:  { face: 14, cat: "ham", n: "푸딩 햄스터",     short: "푸딩",     ds: "노랗고 말랑한 느림보",       spr: SPR_HAM, pal: { b: "#f4cf78", w: "#fff4d8", o: "#9a7330" } },
  guinea:   { face: 14, cat: "odd", n: "기니피그",        short: "기니피그", ds: "꾸잉꾸잉 수다쟁이 먹보",    spr: SPR_GUINEA, food: "🥕", game: "run", noWheel: true,
              pal: { b: "#b9773f", w: "#f7efe4", o: "#4b2c18", s: "#ffffff", e: "#8a5530", n: "#c45a50" } },
  frog:     { smile: true, cat: "odd", n: "청개구리",        short: "개구리",   ds: "촉촉한 물가를 좋아해",       spr: SPR_FROG, food: "🦗", game: "hop", terra: true,
              pal: { b: "#7ccf6b", w: "#eaf7cf", o: "#2f5d2a", s: "#56a64a", n: "#2f5d2a", f: "#68bb59" } },
  hedgehog: { face: 14, faceFill: "b", cat: "odd", n: "고슴도치",        short: "고슴도치", ds: "가시는 있지만 마음은 말랑", spr: SPR_HEDGE, food: "🐛",
              pal: { b: "#f1d9b8", w: "#fff1dc", o: "#4a3426", q: "#8a6a52", n: "#2a1d18", f: "#f1c2a8" } },
  sugar:    { face: 12, stripe: true, cat: "odd", n: "날다람쥐",        short: "날다람쥐", ds: "밤만 되면 신나서 날아다녀", spr: SPR_SUGAR, food: "🌰",
              pal: { b: "#a59a8f", w: "#fbf6ee", o: "#4d443d", e: "#f6b8b0" } }
};
const sp = k => SPECIES[k] || SPECIES.golden;

/* =========================================================
   스프라이트 렌더러 v4: 16x14 도안 → Scale2x로 32x28 확대(모서리 둥글게)
   → 왼쪽 위 빛 기준 명암, 하이라이트, 눈 반짝임, 털결, 가시 끝 색
   ========================================================= */
const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = a => "#" + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const mix = (h, t, k) => { const a = hex2rgb(h), b = hex2rgb(t); return rgb2hex(a.map((v, i) => v + (b[i] - v) * k)); };
const dark = (h, k) => mix(h, "#2a1418", k);   // 따뜻한 그림자
const lite = (h, k) => mix(h, "#fffaf0", k);   // 따뜻한 빛

function scale2x(g) {
  const H = g.length, W = g[0].length, at = (x, y) => (g[y] && g[y][x]) || ".";
  const out = Array.from({ length: H * 2 }, () => Array(W * 2).fill("."));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
    out[y * 2][x * 2]         = C === A && C !== D && A !== B ? A : P;
    out[y * 2][x * 2 + 1]     = A === B && A !== C && B !== D ? B : P;
    out[y * 2 + 1][x * 2]     = D === C && D !== B && C !== A ? C : P;
    out[y * 2 + 1][x * 2 + 1] = B === D && B !== A && D !== C ? D : P;
  }
  return out;
}
/* 모찌 스타일: 모든 동물을 도형으로 직접 그리는 32x28 픽셀 (큰 눈, 볼터치, ω 입, 모은 앞발) */
const SHAPE = { guinea: "guinea", frog: "frog", hedgehog: "hedge", sugar: "sugar" };
function mochiGrid(sleep, S_, kind) {
  const W = 32, H = 28, g = Array.from({ length: H }, () => Array(W).fill("."));
  const inE = (x, y, cx, cy, rx, ry) => ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1;
  const set = (x, y, c) => { if (g[y] && g[y][x] !== undefined && g[y][x] !== ".") g[y][x] = c; };
  const feet = (x, y) => inE(x, y, 10, 26.8, 2.6, 1.3) || inE(x, y, 22, 26.8, 2.6, 1.3);
  const two = (x, y, cx, cy, rx, ry) => inE(x, y, cx, cy, rx, ry) || inE(x, y, 32 - cx, cy, rx, ry);   // 좌우 대칭 한 쌍
  const spiky = (x, y) => {                                     // 고슴도치: 위쪽 둘레가 뾰족뾰족
    const dx = (x + .5 - 16) / 14.4, dy = (y + .5 - 16.6) / 10.2, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
    const t = Math.abs(((ang / Math.PI * 7) % 1 + 1) % 1 - .5) * 2;               // 0~1 톱니
    return r <= 1 + (dy < .35 ? .2 * (1 - t) : 0);
  };
  // 1) 실루엣
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let on = feet(x, y);
    if (kind === "ham") on ||= inE(x, y, 16, 16.4, 14.6, 10.3) || two(x, y, 6.8, 7.2, 3.6, 3.6);
    if (kind === "guinea") on ||= inE(x, y, 16, 16.6, 15, 10.2) || two(x, y, 4.6, 9.4, 3, 2.3);
    if (kind === "frog") on ||= inE(x, y, 16, 17.6, 14.8, 9.4) || two(x, y, 9.4, 7.4, 4.8, 4.6);
    if (kind === "hedge") on ||= spiky(x, y);
    if (kind === "sugar") on ||= inE(x, y, 16, 16.4, 14, 10.3) || two(x, y, 5.6, 6, 3.6, 4.8) || inE(x, y, 16, 19.6, 15.8, 6.6);
    if (on) g[y][x] = "b";
  }
  // 2) 색 영역
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (g[y][x] !== "b") continue;
    let c = "b";
    if (y >= 26 && feet(x, y)) c = "f";
    else if (kind === "ham") {
      if (inE(x, y, 16, 21.6, 9.6, 6.2) || inE(x, y, 16, 17.2, 4.4, 2.6)) c = "w";
      if (two(x, y, 6.9, 7.6, 1.9, 1.9)) c = "e";
    } else if (kind === "guinea") {
      if (inE(x, y, 16, 21.8, 9.6, 6) || inE(x, y, 16, 17.2, 4.4, 2.6)) c = "w";
      else if ((x >= 14 && x <= 17 && y <= 14) || (inE(x, y, 25, 8.6, 5.4, 4.4) && y <= 10)) c = "s";   // 흰 무늬
      if (two(x, y, 4.6, 9.4, 3, 2.3) && !inE(x, y, 16, 16.6, 15, 10.2)) c = "e";               // 늘어진 귀
    } else if (kind === "frog") {
      if (inE(x, y, 16, 22.4, 10, 5.4)) c = "w";
      else if (two(x, y, 9.4, 7.4, 3.2, 3)) c = "w";                                           // 눈 흰자
      else if (inE(x, y, 5.6, 13.6, 1.4, 1.2) || inE(x, y, 26.4, 13.2, 1.2, 1.1) || inE(x, y, 16, 9.8, 1.4, 1.1)) c = "s";
    } else if (kind === "hedge") {
      if (inE(x, y, 16, 22.8, 8, 4.4)) c = "w";
      else if (!inE(x, y, 16, 18.8, 10.6, 8)) c = "q";                                       // 가시
    } else if (kind === "sugar") {
      if (inE(x, y, 16, 21.6, 9, 6) || inE(x, y, 16, 17.2, 4.4, 2.6)) c = "w";
      else if (!inE(x, y, 16, 16.4, 14, 10.3) && !two(x, y, 5.6, 6, 3.6, 4.8)) c = "M";       // 활공막
      if (two(x, y, 5.8, 6.6, 2, 3)) c = "e";
    }
    g[y][x] = c;
  }
  if (S_.stripe) for (let y = kind === "sugar" ? 2 : 5; y <= 12; y++) for (const x of [15, 16]) if (g[y][x] === "b") g[y][x] = "K";
  if (S_.band) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)        // 판다: 까만 귀 + 양옆 무늬
    if (g[y][x] === "b" && (y <= 9 && (x <= 10 || x >= 21) || inE(x, y, 3.5, 15, 3.4, 4.2) || inE(x, y, 28.5, 15, 3.4, 4.2))) g[y][x] = "K";
  // 3) 외곽선
  const isIn = (x, y) => g[y] && g[y][x] && g[y][x] !== ".";
  const edge = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (isIn(x, y) && (!isIn(x - 1, y) || !isIn(x + 1, y) || !isIn(x, y - 1) || !isIn(x, y + 1))) edge.push([x, y]);
  edge.forEach(([x, y]) => g[y][x] = "o");
  // 4) 볼터치
  const by = kind === "frog" ? 18.4 : 17.4;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (g[y][x] !== "o" && two(x, y, 6.2, by, 2, 1.1)) g[y][x] = "p";
  // 5) 눈
  if (kind === "frog") {
    for (const ex of [8, 21]) {
      if (sleep) { for (let x = ex - 1; x <= ex + 3; x++) set(x, 8, "k"); continue; }
      for (let y = 6; y <= 9; y++) for (let x = ex; x <= ex + 2; x++) set(x, y, "k");
      set(ex, 6, "h"); set(ex + 1, 6, "h"); set(ex, 7, "h"); set(ex + 2, 9, "H");
    }
  } else {
    for (const ex of [7, 21]) {
      if (sleep) { [[0, 13], [1, 14], [2, 14], [3, 13]].forEach(([dx, y]) => set(ex + dx, y, "k")); continue; }
      for (let y = 11; y <= 15; y++) for (let x = ex; x <= ex + 3; x++)
        if (!((x === ex || x === ex + 3) && (y === 11 || y === 15))) set(x, y, "k");
      set(ex + 1, 12, "h"); set(ex + 2, 12, "h"); set(ex + 1, 13, "h"); set(ex + 2, 14, "H");
    }
  }
  // 6) 코 + 입
  if (kind === "frog") {
    set(14, 13, "m"); set(17, 13, "m");                                       // 콧구멍
    for (let x = 12; x <= 19; x++) set(x, 16, "m");                           // 활짝 웃는 입
    set(11, 15, "m"); set(20, 15, "m");
  } else {
    if (kind === "hedge") { set(15, 15, "n"); set(16, 15, "n"); }             // 고슴도치 까만 코는 좀 더 크게
    set(15, 16, "n"); set(16, 16, "n");
    [[13, 17], [15, 17], [16, 17], [18, 17], [14, 18], [17, 18]].forEach(([x, y]) => set(x, y, "m"));
  }
  // 7) 가슴에 모은 앞발
  for (const px of [11, 19]) { set(px, 20, "f"); set(px + 1, 20, "f"); set(px, 21, "f"); set(px + 1, 21, "F"); }
  return g;
}
const SOFT = new Set(["b", "w", "q", "s", "f", "e", "p"]);
const sprCache = {};
function spr(k, sleep) {
  const key = k + (sleep ? 1 : 0);
  if (sprCache[key]) return sprCache[key];
  const S_ = sp(k), pal = { ...BASE, ...S_.pal };
  const isHam = true;                                   // 모든 동물 모찌 스타일
  let g = mochiGrid(sleep, S_, SHAPE[k] || "ham");
  if (!isHam) {
  if (sleep) g = g.map((row, y) => row.map((c, x) => c !== "k" ? c : (g[y + 1]?.[x] === "k" ? (row[x - 1] || "b") : "o"))); // 감은 눈
  g = scale2x(g);
  /* --- 32x28 디테일: ω 입, 작은 코, 앞발, 등 줄무늬 --- */
  const put = (x, y, c) => { if (g[y] && g[y][x] !== undefined && g[y][x] !== ".") g[y][x] = c; };
  if (S_.face) {
    const ny = S_.face, fill = S_.faceFill || "w";
    for (let y = ny; y < ny + 3; y++) for (let x = 13; x <= 18; x++) if (g[y][x] === "n" || y > ny) { if (g[y][x] === "n" || g[y][x] === fill) g[y][x] = fill; }
    put(15, ny, "n"); put(16, ny, "n");
    [[15, ny + 1], [16, ny + 1], [13, ny + 1], [18, ny + 1], [14, ny + 2], [17, ny + 2]].forEach(([x, y]) => put(x, y, "m"));
  }
  if (S_.smile) {
    for (let x = 10; x <= 21; x++) for (let y = 12; y <= 13; y++) if (g[y][x] === "n") g[y][x] = "b";
    for (let x = 12; x <= 19; x++) put(x, 14, "m");
    put(11, 13, "m"); put(20, 13, "m");
  }
  if (S_.face || S_.smile) {                              // 앞발 (배 위에 모은 손)
    const py = S_.smile ? 20 : 20;
    [[11, 12, 13], [18, 19, 20]].forEach(xs => { xs.forEach(x => { put(x, py, "f"); put(x, py + 1, "f"); }); put(xs[1], py + 1, "F"); });
  }
  if (S_.stripe) for (let y = 4; y <= 11; y++) { if (g[y][15] === "b") g[y][15] = "K"; if (g[y][16] === "b") g[y][16] = "K"; }
  if (S_.band) for (let y = 4; y <= 7; y++) for (let x = 0; x < 32; x++) if (g[y][x] === "b") g[y][x] = "K";
  }
  const H = g.length, W = g[0].length, at = (x, y) => (g[y] && g[y][x]) || ".";
  const out = ch => ch === "." || ch === "o";
  pal.m = SHAPE[k] === "frog" ? dark(pal.o, .2) : "#7a3b3b"; pal.M = mix(pal.b, pal.w, .45); pal.F = dark(pal.f, .25); pal.K = S_.band ? "#34302e" : dark(pal.b, .35);
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  g.forEach((row, y) => row.forEach((c, x) => { if (c !== ".") { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
  const vol = (x, y) => { const u = (x - x0) / (x1 - x0 || 1), v = (y - y0) / (y1 - y0 || 1); return (u - .38) ** 2 + (v - .3) ** 2; };
  const cols = g.map((row, y) => row.map((c, x) => {
    if (c === ".") return null;
    let col = pal[c] || pal.b;
    if (c === "h" || c === "H") return c === "h" ? "#ffffff" : "#d9e6ff";
    if (c === "k" && isHam) return "#2b1d1f";
    if (c === "k") {                                   // 눈: 왼쪽 위 반짝 + 오른쪽 아래 반사광
      if (at(x - 1, y) !== "k" && at(x, y - 1) !== "k") return "#ffffff";
      if (at(x + 1, y) !== "k" && at(x, y + 1) !== "k" && at(x - 1, y) === "k") return "#6b5560";
      return col;
    }
    if (c === "o") {                                   // 빛 받는 쪽 외곽선은 살짝 밝게
      if (SOFT.has(at(x + 1, y + 1)) && out(at(x - 1, y - 1)) && y < H * .55) return mix(col, pal.b, .45);
      return col;
    }
    if (c === "q") {                                   // 고슴도치 가시
      if (at(x, y - 1) === "." || at(x, y - 1) === "o") return lite(col, .45);
      if ((x * 2 + y) % 5 === 0) return dark(col, .3);
    }
    if (!SOFT.has(c) && c !== "K" && c !== "M") return col;
    const d = vol(x, y), wk = (c === "w" || c === "s" ? .5 : 1) * (isHam ? .5 : 1);   // 둥근 명암
    if (d < .025 && c !== "w" && !isHam) col = lite(col, .18);
    else if (d > .3) col = dark(col, .2 * wk);
    else if (d > .18) col = dark(col, .1 * wk);
    const shadow = out(at(x + 1, y + 1)) || out(at(x, y + 2)) || out(at(x + 2, y));
    const light = out(at(x - 1, y - 1)) || out(at(x - 1, y)) && out(at(x, y - 1));
    if (shadow) col = dark(col, c === "w" || c === "s" ? .12 : .2);
    else if (light && y < H * .6) col = lite(col, c === "w" ? .35 : .3);
    else if (!isHam && c === "b" && (x * 7 + y * 13) % 19 === 0) col = dark(col, .08);   // 털결
    if (y > H * .72 && c !== "f") col = dark(col, .06);                       // 아래쪽은 살짝 어둡게
    if (c === "b" && at(x, y + 1) === "w") col = dark(col, .07);              // 배와 만나는 경계
    return col;
  }));
  let r = "";                                          // 같은 색 가로 줄은 rect 하나로 합치기
  cols.forEach((row, y) => {
    for (let x = 0; x < W;) {
      const c = row[x]; if (!c) { x++; continue; }
      let w = 1; while (row[x + w] === c) w++;
      r += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${c}"/>`; x += w;
    }
  });
  return (sprCache[key] = `<svg viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`);
}
/* 살아있는 느낌: 눈 깜빡임 레이어 */
const live = k => `<span class="lv2">${spr(k)}<span class="blinkL">${spr(k, true)}</span></span>`;

/* 성격: 입양할 때 랜덤 */
const TRAITS = {
  "먹보":     { d: "배가 빨리 고파져요",       hunger: 1.3 },
  "잠꾸러기": { d: "잘 때 기운이 더 빨리 차요", sleep: 1.5 },
  "애교쟁이": { d: "쓰다듬으면 더 행복해해요", pet: 1.5 },
  "깔끔쟁이": { d: "잘 안 더러워져요",         clean: 0.7 },
  "운동광":   { d: "미니게임 경험치 1.2배",    game: 1.2 }
};
const tr = () => TRAITS[S?.trait] || {};

/* ===== 유틸 ===== */
const today = () => { const d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); };
const hhmm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
const clamp = v => Math.max(0, Math.min(100, v));
function lvl(x) { let l = 1, need = 50; x = Math.floor(x); while (x >= need) { x -= need; l++; need = l * 50; } return { l, cur: x, need }; }
let toastT;
function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200); }

let uid = null, ref = null, S = null, writing = false, pending = false, saveT, started = false;

$("logoSpr").innerHTML = spr("golden");

/* =========================================================
   프롤로그
   ========================================================= */
const rainDrops = n => Array.from({ length: n }, () =>
  `<i class="drop" style="left:${Math.random() * 100}%;animation-delay:${(Math.random() * .9).toFixed(2)}s;animation-duration:${(.6 + Math.random() * .5).toFixed(2)}s"></i>`).join("");
const town = (lit) => {
  let b = "";
  [[0, 34, 26], [26, 22, 34], [48, 40, 22], [88, 30, 30], [118, 18, 42], [136, 24, 26]].forEach(([x, y, w]) => {
    b += `<rect x="${x}" y="${y}" width="${w}" height="${70 - y}" fill="#2c2440"/>`;
    for (let wy = y + 6; wy < 62; wy += 9) for (let wx = x + 4; wx < x + w - 4; wx += 8)
      b += `<rect x="${wx}" y="${wy}" width="3" height="4" fill="${Math.random() < lit ? "#ffd27a" : "#3d3456"}"/>`;
  });
  return b;
};
const SCENES = [
  { who: "", text: "비가 추적추적 내리는 저녁, 집에 가는 길.",
    svg: () => `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges"><rect width="160" height="90" fill="#1c1a33"/>${town(.35)}<rect y="70" width="160" height="20" fill="#3a3550"/><rect y="70" width="160" height="2" fill="#57507a"/><rect x="74" y="56" width="4" height="14" fill="#151325"/><path d="M66 56Q76 44 86 56Z" fill="#ff7f6b"/><rect x="75" y="52" width="2" height="5" fill="#151325"/><rect x="40" y="78" width="30" height="2" fill="#6a6390" opacity=".6"/></svg>`, rain: 50 },
  { who: "", text: "늘 그냥 지나치던 골목 끝에, 오늘따라 작은 불빛이 켜져 있었어.",
    svg: () => `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges"><rect width="160" height="90" fill="#1c1a33"/>${town(.15)}<rect x="44" y="24" width="72" height="50" fill="#f6d3b0"/><rect x="40" y="20" width="80" height="6" fill="#ff7f6b"/><rect x="50" y="10" width="60" height="11" rx="2" fill="#fff3c4"/><text x="80" y="18" text-anchor="middle" font-family="Jua" font-size="7" fill="#6b4231">작은친구 입양센터</text><rect x="50" y="34" width="34" height="24" fill="#ffd27a"/><rect x="66" y="34" width="2" height="24" fill="#c98a6b"/><rect x="92" y="38" width="16" height="36" fill="#8a5a3c"/><rect x="104" y="56" width="2" height="2" fill="#ffd27a"/><rect y="74" width="160" height="16" fill="#3a3550"/><rect x="48" y="74" width="40" height="4" fill="#ffd27a" opacity=".35"/></svg>`, rain: 40 },
  { who: "", text: "문을 열자, 작은 상자들 안에서 반짝이는 눈들이 일제히 나를 바라봤어.",
    svg: () => {
      let boxes = "";
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
        const x = 18 + c * 33, y = 16 + r * 30;
        boxes += `<rect x="${x}" y="${y}" width="26" height="22" fill="#e8b98a"/><rect x="${x}" y="${y}" width="26" height="4" fill="#d29a68"/><rect x="${x + 3}" y="${y + 7}" width="20" height="13" fill="#3b2a24"/><g class="eyes" style="animation-delay:${(r * 4 + c) * .37}s"><rect x="${x + 8}" y="${y + 12}" width="3" height="3" fill="#fff"/><rect x="${x + 15}" y="${y + 12}" width="3" height="3" fill="#fff"/></g>`;
      }
      return `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges"><rect width="160" height="90" fill="#fff1e4"/><rect width="160" height="10" fill="#ffd9c2"/>${boxes}<rect x="10" y="38" width="140" height="3" fill="#c98a6b"/><rect x="10" y="68" width="140" height="3" fill="#c98a6b"/><rect y="74" width="160" height="16" fill="#f4d39b"/></svg>`;
    } },
  { who: "센터 직원", text: "어서 와요. 여기 아이들은 다 새 가족을 기다리고 있어요.",
    svg: () => `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges"><rect width="160" height="90" fill="#fff1e4"/><rect x="104" y="12" width="40" height="30" fill="#9fd8ff"/><rect x="123" y="12" width="2" height="30" fill="#c98a6b"/><rect x="104" y="26" width="40" height="2" fill="#c98a6b"/><rect x="52" y="22" width="26" height="24" rx="10" fill="#5a3a2c"/><rect x="56" y="26" width="18" height="18" fill="#ffd9b8"/><rect x="60" y="33" width="2" height="2" fill="#2a1d18"/><rect x="68" y="33" width="2" height="2" fill="#2a1d18"/><rect x="58" y="37" width="3" height="2" fill="#ffaaa0"/><rect x="69" y="37" width="3" height="2" fill="#ffaaa0"/><rect x="63" y="39" width="4" height="1" fill="#c45a50"/><rect x="48" y="46" width="34" height="24" fill="#7fc6b6"/><rect x="58" y="46" width="14" height="5" fill="#fff"/><rect x="20" y="58" width="120" height="32" fill="#c98a6b"/><rect x="20" y="58" width="120" height="4" fill="#e2b77a"/><rect x="96" y="48" width="22" height="12" fill="#e8b98a"/><rect x="99" y="51" width="16" height="7" fill="#3b2a24"/><g class="eyes"><rect x="103" y="53" width="2" height="2" fill="#fff"/><rect x="109" y="53" width="2" height="2" fill="#fff"/></g></svg>` },
  { who: "센터 직원", text: "한 아이를 골라서, 평생 친구가 되어 줄래요?",
    svg: () => `<div style="position:absolute;inset:0;background:#fff1e4;display:flex;align-items:flex-end;justify-content:center;gap:clamp(8px,3vw,28px);padding-bottom:8%">${["golden", "guinea", "frog", "hedgehog", "sugar"].map((k, i) =>
      `<div style="width:clamp(56px,13vw,120px);animation:bob ${1.2 + i * .15}s ease-in-out infinite">${spr(k)}</div>`).join("")}</div>` }
];
let pIdx = 0, typing = null;
function showScene(i) {
  const sc = SCENES[i];
  $("pScene").innerHTML = sc.svg() + (sc.rain ? rainDrops(sc.rain) : "");
  $("pWho").textContent = sc.who;
  $("pDots").innerHTML = SCENES.map((_, j) => `<i class="${j === i ? "on" : ""}"></i>`).join("");
  $("pNext").textContent = i === SCENES.length - 1 ? "친구 고르러 가기 ▶" : "다음 ▶";
  clearInterval(typing);
  let n = 0; const el = $("pText"); el.textContent = "";
  typing = setInterval(() => { n++; el.textContent = sc.text.slice(0, n); if (n >= sc.text.length) { clearInterval(typing); typing = null; } }, 38);
}
function endPrologue() {
  clearInterval(typing);
  $("prologue").hidden = true; if (!S) $("adopt").hidden = false;
  try { localStorage.setItem("seenPrologue", "1"); } catch (e) {}
}
$("pNext").addEventListener("click", () => {
  if (typing) { clearInterval(typing); typing = null; $("pText").textContent = SCENES[pIdx].text; return; }
  if (pIdx < SCENES.length - 1) showScene(++pIdx); else endPrologue();
});
$("pSkip").addEventListener("click", endPrologue);
function startPrologue() { pIdx = 0; $("prologue").hidden = false; showScene(0); $("pNext").focus(); }

/* =========================================================
   입양
   ========================================================= */
let cat = "ham", pick = "golden";
function drawSpecies() {
  $("species").innerHTML = Object.entries(SPECIES).filter(([, v]) => v.cat === cat).map(([k, v]) =>
    `<button type="button" class="sp" data-k="${k}" aria-pressed="${k === pick}"><span class="art">${spr(k)}</span><span class="nm">${v.short}</span><span class="ds">${v.ds}</span></button>`).join("");
  const v = sp(pick);
  $("pickInfo").innerHTML = `<b>${v.n}</b> 선택됨 · ${v.terra ? "촉촉한 테라리움에서 살아요" : "아늑한 케이지에서 살아요"} · 좋아하는 간식 ${v.food || "🌻"}`;
}
$("catTabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  cat = b.dataset.c;
  $("catTabs").querySelectorAll("button").forEach(x => x.setAttribute("aria-selected", x === b));
  pick = Object.keys(SPECIES).find(k => SPECIES[k].cat === cat);
  drawSpecies();
});
$("species").addEventListener("click", e => { const b = e.target.closest(".sp"); if (!b) return; pick = b.dataset.k; drawSpecies(); });
drawSpecies();

$("adoptForm").addEventListener("submit", e => {
  e.preventDefault();
  const nm = $("nameIn").value.trim().slice(0, 10), ow = $("ownerIn").value.trim().slice(0, 10);
  if (!nm || !ow) return;
  const now = Date.now(), keys = Object.keys(TRAITS), trait = keys[Math.floor(Math.random() * keys.length)];
  S = { owner: ow, name: nm, breed: pick, trait, hunger: 80, happy: 80, clean: 90, energy: 100, seeds: 20, exp: 0,
        born: now, last: now, lastDaily: today(), sleeping: false, log: [] };
  addLog(`${nm}(이)를 입양했어요! 성격은 ${trait}`);
  save(true); startGame();
  toast(`${nm}(이)가 가족이 됐어! 🌻 씨앗 20개 받았어`);
});

/* ===== 저장 ===== */
function save(now) { clearTimeout(saveT); if (now) flush(); else saveT = setTimeout(flush, 1200); }
async function flush() {
  if (!S || !ref) return;
  if (writing) { pending = true; return; }
  writing = true;
  try { await setDoc(ref, { ...S }); }
  catch (e) { console.error(e); toast("저장 실패… 잠시 후 다시 시도할게"); }
  writing = false;
  if (pending) { pending = false; flush(); }
}
function addLog(m) { S.log = [{ t: Date.now(), m }, ...(S.log || [])].slice(0, 20); }

/* ===== 시간 흐름 (최대 48시간치) ===== */
function decay() {
  const now = Date.now(), m = Math.min((now - S.last) / 60000, 60 * 48), T = tr();
  if (m <= 0) return;
  S.hunger = clamp(S.hunger - m * (S.sleeping ? 0.07 : 0.14) * (T.hunger || 1));
  S.happy = clamp(S.happy - m * 0.1);
  S.clean = clamp(S.clean - m * 0.07 * (T.clean || 1));
  S.energy = clamp(S.energy + m * (S.sleeping ? 1.2 * (T.sleep || 1) : 0.25));
  S.last = now;
  if (S.sleeping && S.energy >= 100) { S.sleeping = false; addLog("푹 자고 일어났어요 ☀️"); }
}

/* =========================================================
   화면 그리기
   ========================================================= */
const BARS = [["hunger", "🍚 배부름", "#ffae5c"], ["happy", "💗 행복", "#ff8fa8"], ["clean", "🫧 청결", "#7cc6f0"], ["energy", "⚡ 기운", "#8bd17c"]];
function mood() {
  if (S.sleeping) return "쿨쿨 자는 중 💤";
  const lo = BARS.map(b => [b[0], S[b[0]]]).sort((a, b) => a[1] - b[1])[0];
  if (lo[1] < 25) return { hunger: "배고파… 🥺", happy: "심심해… 놀아줘", clean: "집이 꼬질꼬질해", energy: "너무 피곤해…" }[lo[0]];
  const avg = (S.hunger + S.happy + S.clean) / 3;
  return avg > 80 ? "기분 최고! ✨" : avg > 55 ? "평화로운 하루" : "조금 시무룩해";
}
function render() {
  if (!S) return;
  const v = sp(S.breed), L = lvl(S.exp), food = v.food || "🌻";
  $("hName").textContent = S.name;
  $("hMeta").textContent = `${v.n} · ${S.owner}네 아이`;
  $("hTrait").textContent = S.trait ? `#${S.trait} · ${tr().d}` : "";
  $("hLv").textContent = "Lv." + L.l;
  $("xpBar").style.width = (L.cur / L.need * 100) + "%";
  $("xpTxt").textContent = `${L.cur}/${L.need} XP`;
  $("bars").innerHTML = BARS.map(([k, l, c]) =>
    `<div class="bar${S[k] < 25 ? " low" : ""}"><span>${l}</span><span class="t"><i style="width:${S[k]}%;background:${c}"></i></span><b>${Math.round(S[k])}</b></div>`).join("");
  $("seeds").textContent = "🌻 " + S.seeds;
  $("dayChip").textContent = `📅 ${Math.floor((Date.now() - S.born) / 86400000) + 1}일째`;
  $("mood").textContent = mood();
  $("plate").textContent = `${S.name} · Lv.${L.l}`;
  $("portrait").innerHTML = spr(S.breed, S.sleeping);
  $("photo").innerHTML = spr(S.breed);
  $("logoSpr").innerHTML = spr(S.breed);
  $("hamFlip").innerHTML = S.sleeping ? spr(S.breed, true) : live(S.breed);
  $("ham").classList.toggle("sleep", S.sleeping);
  if (shownSleep !== S.sleeping) { const first = shownSleep === null; shownSleep = S.sleeping; S.sleeping ? goHouse(first) : leaveHouse(); }
  $("cage").classList.toggle("terra", !!v.terra);
  $("cage").classList.toggle("nowheel", !!v.noWheel);
  $("bowl").classList.toggle("empty", S.hunger < 30);
  renderDeco();
  $("dirt").style.opacity = S.clean < 60 ? ((60 - S.clean) / 60).toFixed(2) : 0;
  $("feedTxt").textContent = `${food} 밥주기`;
  $("gameTxt").textContent = { hop: "🐸 점프 연습 미니게임", run: "🥕 당근 달리기 미니게임" }[v.game] || "🎡 쳇바퀴 미니게임";
  $("sleepTxt").textContent = S.sleeping ? "☀️ 깨우기" : "🌙 재우기";
  ["aFeed", "aClean", "aPet", "aGame"].forEach(id => $(id).disabled = S.sleeping);
  $("log").innerHTML = (S.log || []).map(l => `<li><time>${hhmm(l.t)}</time><span>${esc(l.m)}</span></li>`).join("") || `<li><span class="small">아직 기록이 없어</span></li>`;
  const z = $("zzz");
  if (S.sleeping && !z) { const e = document.createElement("div"); e.id = "zzz"; e.textContent = "Z z z"; $("cage").appendChild(e); }
  if (!S.sleeping && z) z.remove();
  posZ();
}
function posZ() {                                   // 자는 중이면 집 지붕 위에 Z z z
  const z = $("zzz"); if (!z) return;
  const c = $("cage"), hr = $("house").getBoundingClientRect(), cr = c.getBoundingClientRect();
  z.style.left = (hr.left - cr.left - c.clientLeft + hr.width * .55) + "px";
  z.style.bottom = (cr.bottom - c.clientTop - hr.top + 4) + "px";
}
function tickClock() {
  const d = new Date(), h = d.getHours();
  $("clock").textContent = `${h >= 19 || h < 6 ? "🌙" : "☀️"} ${hhmm(d)}`;
  document.body.classList.toggle("night", h >= 19 || h < 6);
  try { drawWin(h >= 19 || h < 6); } catch (e) { /* 소품 준비 전 */ }
}
tickClock();
// 1초마다 확인 + 탭 다시 볼 때 즉시 갱신 (백그라운드에선 타이머가 늦어져서)
setInterval(tickClock, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) tickClock(); });

function fx(t) {
  const c = $("cage").getBoundingClientRect(), r = $("ham").getBoundingClientRect();
  const e = document.createElement("div");
  e.className = "fx"; e.textContent = t;
  e.style.left = (r.left - c.left + r.width / 2 - 10 + (Math.random() * 30 - 15)) + "px";
  e.style.top = (r.top - c.top - 10) + "px";
  $("cage").appendChild(e); setTimeout(() => e.remove(), 1100);
}
function gain(x) {
  const before = lvl(S.exp).l; S.exp += x; const after = lvl(S.exp).l;
  if (after > before) {
    S.seeds += after * 5; addLog(`레벨 업! Lv.${after} 🎉`);
    const nd = DECOS.find(d => d.lv === after);
    if (nd) { addLog(`🎨 ${nd.n} 잠금 해제!`); toast(`🎉 Lv.${after}! 씨앗 +${after * 5} · 🎨 ${nd.n} 해금 (방 꾸미기에서 놓아봐)`); }
    else toast(`🎉 레벨 업! Lv.${after} · 씨앗 ${after * 5}개 보너스`);
  }
}

/* =========================================================
   v5: 모찌 픽셀 소품 (집·쳇바퀴·밥그릇·물병·터널·건초·연못·창문·화분·설명서 책)
   ========================================================= */
const OUT = "#6b4231";
function art(W, H, draw, pal, opt = {}) {
  const g = Array.from({ length: H }, () => Array(W).fill("."));
  const inE = (x, y, cx, cy, rx, ry) => ((x + .5 - cx) / rx) ** 2 + ((y + .5 - cy) / ry) ** 2 <= 1;
  const P = (x, y, c) => { if (g[y] && g[y][x] !== undefined) g[y][x] = c; };
  const R = (x0, y0, x1, y1, c, only) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!only || only(x, y)) P(x, y, c); };
  const E = (cx, cy, rx, ry, c, only) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inE(x, y, cx, cy, rx, ry) && (!only || only(x, y))) P(x, y, c); };
  draw({ P, R, E, inE, g, W, H });
  const at = (x, y) => (g[y] && g[y][x]) || ".";
  if (opt.outline !== false) {
    const edge = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      if (at(x, y) !== "." && !(opt.noOut || "").includes(at(x, y)) && [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].includes(".")) edge.push([x, y]);
    edge.forEach(([x, y]) => g[y][x] = "o");
  }
  const flat = opt.flat || "";
  const empty = c => c === "." || c === "o";
  let r = "";
  for (let y = 0; y < H; y++) {
    const row = g[y].map((c, x) => {
      if (c === ".") return null;
      let col = c === "o" ? (pal.o || OUT) : pal[c];
      if (!col) return null;
      if (c !== "o" && !flat.includes(c)) {
        if (empty(at(x + 1, y + 1)) || empty(at(x, y + 2))) col = dark(col, .16);
        else if (empty(at(x - 1, y - 1)) && y < H * .6) col = lite(col, .25);
      }
      return col;
    });
    for (let x = 0; x < W;) { const c = row[x]; if (!c) { x++; continue; } let w = 1; while (row[x + w] === c) w++; r += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${c}"/>`; x += w; }
  }
  return `<svg viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
}

const PROPS = {
  house: () => art(44, 36, ({ R, E, P }) => {
    R(4, 16, 39, 35, "b");
    for (const y of [21, 26, 31]) R(4, y, 39, y, "B");
    E(22, 16.5, 21, 14, "r", (x, y) => y <= 16);
    E(22, 16.5, 21, 14, "R", (x, y) => y <= 16 && y % 4 === 1);
    R(1, 15, 42, 17, "e");
    E(22, 29.5, 6, 8, "d", (x, y) => y >= 21);
    E(22, 29.5, 4, 6, "D", (x, y) => y >= 24);
    P(26, 29, "k");
    E(10.5, 24.5, 4.6, 4.6, "f"); E(10.5, 24.5, 3.4, 3.4, "g"); R(10, 21, 10, 27, "f"); R(7, 24, 13, 24, "f");
    [[20, 18], [21, 18], [23, 18], [24, 18], [20, 19], [21, 19], [22, 19], [23, 19], [24, 19], [21, 20], [22, 20], [23, 20], [22, 21]].forEach(([x, y]) => P(x, y - 1, "h"));
  }, { b: "#ffd9a8", B: "#f2c08a", r: "#ff8f7a", R: "#f4765f", e: "#e96f5c", d: "#7a4a32", D: "#4a2c1e", k: "#ffd27a", f: "#e8b98a", g: "#bfe8ff", h: "#ff9fb2" }, { flat: "DgBh" }),

  ring: () => art(40, 40, ({ g, W, H, P }) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const dx = x + .5 - 20, dy = y + .5 - 20, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      if (d <= 19.5 && d >= 15.5) P(x, y, Math.floor((a + Math.PI) / (Math.PI / 8)) % 2 ? "t" : "T");
      else if (d < 15.5) {
        const onSpoke = [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4].some(t => Math.abs(dx * Math.sin(t) - dy * Math.cos(t)) < .75);
        P(x, y, d < 3 ? "h" : onSpoke ? "s" : "i");
      }
    }
  }, { t: "#7fc6b6", T: "#9ad6c8", i: "#e6f7f1", s: "#a9ddd1", h: "#5aa695" }, { flat: "is" }),

  stand: () => art(40, 44, ({ R }) => { R(18, 18, 21, 41, "g"); R(8, 40, 31, 43, "G"); }, { g: "#c4bcc0", G: "#a99ea4" }),

  dish: () => art(24, 14, ({ R }) => {
    R(0, 6, 23, 7, "P");
    for (let y = 8; y <= 13; y++) R(y - 7, y, 23 - (y - 7), y, "p");
  }, { P: "#ffb8c6", p: "#ef7f97" }),

  food: () => art(24, 14, ({ E, P }) => {
    E(12, 7, 10, 4, "f", (x, y) => y <= 6);
    [[5, 5], [8, 4], [11, 3], [14, 4], [17, 5], [10, 5], [13, 6], [16, 3], [7, 6]].forEach(([x, y]) => P(x, y, "F"));
  }, { f: "#e0a25a", F: "#6b4c2c" }, { flat: "F" }),

  bottle: () => art(12, 38, ({ R, P }) => {
    R(1, 2, 10, 25, "c"); R(2, 10, 9, 24, "w"); R(3, 4, 3, 22, "L");
    R(2, 0, 9, 2, "k"); R(3, 26, 8, 28, "k"); R(5, 29, 6, 36, "g"); P(5, 37, "w"); P(6, 37, "w");
  }, { c: "#e6f6ff", w: "#8fd2f5", L: "#ffffff", k: "#ff7f6b", g: "#b9b2b5" }, { flat: "L" }),

  tunnel: () => art(44, 20, ({ E, R, g }) => {
    E(22, 10.5, 21.5, 9, "y");
    for (const x of [13, 14, 29, 30]) R(x, 0, x, 19, "Y", (xx, yy) => g[yy][xx] === "y");
    E(5, 10.5, 4.2, 7, "d"); E(5.6, 10.5, 2.8, 5.4, "D");
  }, { y: "#ffc35c", Y: "#f2a93a", d: "#7a4a32", D: "#3e2414" }, { flat: "D" }),

  hay: () => art(30, 12, ({ E, g, W, H }) => {
    E(15, 12, 14.5, 10, "a", (x, y) => y <= 11);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === "a" && (x * 3 + y * 5) % 7 === 0) g[y][x] = "A";
  }, { a: "#ecd078", A: "#c9a43e" }, { flat: "A" }),

  pond: () => art(56, 22, ({ E, R, P }) => {
    E(28, 12, 27, 9.5, "w"); E(28, 11, 22, 7, "W");
    E(16, 11, 7, 3.6, "l"); R(16, 9, 18, 11, "W", (x, y) => x - 16 >= y - 9);
    [[15, 9], [16, 8], [17, 9], [16, 10]].forEach(([x, y]) => P(x, y, "f")); P(16, 9, "c");
    R(36, 9, 41, 9, "L"); R(40, 13, 43, 13, "L");
  }, { w: "#5bb4d9", W: "#86d0ef", l: "#5fae5a", f: "#ff9fc0", c: "#ffe27a", L: "#ffffff" }, { flat: "WLfc" }),

  plant: () => art(16, 20, ({ R, E }) => {
    E(8, 7, 3, 5.4, "l"); E(4, 8.6, 3.2, 2.2, "l"); E(12, 8.6, 3.2, 2.2, "l");
    R(8, 3, 8, 11, "L");
    R(3, 13, 12, 19, "t"); R(2, 12, 13, 13, "T");
  }, { l: "#6cbf5e", L: "#4f9e45", t: "#e2875f", T: "#f0a07c" }, { flat: "L" }),

  book: () => art(14, 16, ({ R, P }) => {
    R(2, 1, 12, 15, "r"); R(2, 1, 3, 15, "R"); R(12, 2, 12, 14, "p");
    R(5, 4, 10, 8, "w");
    [[7, 5], [8, 5], [9, 6], [8, 7]].forEach(([x, y]) => P(x, y, "q")); P(8, 9, "w"); P(8, 10, "w");
  }, { r: "#ff7f6b", R: "#e2604c", p: "#fff3dc", w: "#fff3c4", q: "#7a4a32" }, { flat: "wq" }),

  win: night => art(44, 34, ({ R, E, P }) => {
    R(0, 0, 43, 33, "b"); R(3, 3, 40, 30, "s");
    if (night) {
      E(32, 9.5, 4.5, 4.5, "u"); E(34.4, 8.2, 3.8, 3.8, "s");
      [[8, 6], [14, 11], [6, 21], [25, 7], [12, 26], [36, 22], [27, 25]].forEach(([x, y]) => P(x, y, "c"));
    } else {
      E(32, 9.5, 4.5, 4.5, "u");
      E(10, 25, 6, 2.4, "c"); E(14, 23.2, 4, 2.4, "c"); E(30, 25, 4, 1.8, "c");
    }
    R(21, 3, 22, 30, "b"); R(3, 16, 40, 17, "b");
  }, { b: "#e2b77a", s: night ? "#2b2f5c" : "#9fd8ff", u: night ? "#f4f0c9" : "#ffe27a", c: night ? "#fff8c9" : "#ffffff" }, { flat: "suc" }),

  /* ---- 방 꾸미기 아이템 ---- */
  rug: () => art(60, 14, ({ E, g, W, H }) => {
    E(30, 7, 29.5, 6.5, "r"); E(30, 7, 24, 4.8, "R"); E(30, 7, 19, 3.4, "r");
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === "r" && x % 6 === 0 && y % 3 === 1) g[y][x] = "w";
  }, { r: "#ffc2b5", R: "#ff9a87", w: "#fff3e8" }, { flat: "Rw" }),

  garland: () => art(120, 14, ({ P }) => {
    const cols = ["a", "b", "c"];
    for (let x = 0; x < 120; x++) {
      const t = (x % 60 - 30) / 30, y = Math.round(1 + 5 * (1 - t * t));
      P(x, y, "k");
      if (x % 10 === 5) for (let dy = 1; dy <= 6; dy++) for (let dx = -(3 - Math.ceil(dy / 2)); dx <= 3 - Math.ceil(dy / 2); dx++) P(x + dx, y + dy, cols[(x / 10 | 0) % 3]);
    }
  }, { k: "#a0745a", a: "#ff7f6b", b: "#7fc6b6", c: "#ffd27a" }, { outline: false, flat: "kabc" }),

  lamp: () => art(14, 30, ({ R, E }) => {
    R(6, 0, 7, 12, "k");
    E(7, 17, 6.5, 5.5, "y", (x, y) => y <= 17); R(1, 17, 13, 18, "Y");
    E(7, 20, 2.6, 2.2, "g");
  }, { k: "#8a6a52", y: "#ffe27a", Y: "#f2c94c", g: "#fff7c2" }, { flat: "g" }),

  cushion: () => art(28, 16, ({ E, R, P }) => {
    E(14, 9, 13.5, 6.8, "c");
    R(4, 9, 23, 9, "C", (x) => x % 2 === 0);
    P(13, 8, "k"); P(14, 8, "k"); P(13, 9, "k"); P(14, 9, "k");
  }, { c: "#a9ddd1", C: "#d8f2ea", k: "#5aa695" }, { flat: "Ck" }),

  flowers: () => art(18, 26, ({ R, E }) => {
    R(8, 8, 8, 16, "l"); R(5, 10, 5, 16, "l"); R(12, 8, 12, 16, "l");
    E(5, 8, 3, 3, "p"); E(12, 6, 3, 3, "y"); E(9, 11, 2.6, 2.6, "r");
    E(5, 8, 1, 1, "c"); E(12, 6, 1, 1, "c"); E(9, 11, 1, 1, "c");
    R(4, 17, 13, 25, "v"); R(3, 16, 14, 17, "V");
  }, { l: "#5fae5a", p: "#ff9fc0", y: "#ffe27a", r: "#ff7f6b", c: "#fff3c4", v: "#bfe8ff", V: "#d9f2ff" }, { flat: "lc" })
};

const DECOS = [
  { k: "rug", n: "폭신 러그", lv: 2, el: "decoRug" },
  { k: "garland", n: "가랜드", lv: 3, el: "decoGarland" },
  { k: "cushion", n: "민트 쿠션", lv: 4, el: "decoCushion" },
  { k: "lamp", n: "무드등", lv: 5, el: "decoLamp" },
  { k: "flowers", n: "꽃병", lv: 6, el: "decoFlowers" }
];
const propCache = {};
const prop = (k, a) => propCache[k + (a ?? "")] ??= PROPS[k](a);

function buildProps() {
  $("house").innerHTML = prop("house");
  $("wheel").querySelector(".stand").innerHTML = prop("stand");
  $("wheel").querySelector(".rot").innerHTML = prop("ring");
  $("bowl").querySelector(".dish").innerHTML = prop("dish");
  $("food").innerHTML = prop("food");
  $("bottle").innerHTML = prop("bottle");
  $("tunnel").innerHTML = prop("tunnel");
  $("hay").innerHTML = prop("hay");
  $("pond").innerHTML = prop("pond");
  $("plant").innerHTML = prop("plant");
  $("guideBook").innerHTML = prop("book");
  DECOS.forEach(d => $(d.el).innerHTML = prop(d.k));
}
let winNight = null;
function drawWin(night) { if (night === winNight) return; winNight = night; $("win").innerHTML = prop("win", night ? 1 : 0); }
buildProps();
drawWin(document.body.classList.contains("night"));

/* ===== 방 꾸미기 ===== */
function renderDeco() {
  const L = S ? lvl(S.exp).l : 1, on = new Set(S?.deco || []);
  DECOS.forEach(d => $(d.el).classList.toggle("on", on.has(d.k) && L >= d.lv));
}
function openDeco() {
  const L = lvl(S.exp).l, on = new Set(S.deco || []);
  openModal("🎨 방 꾸미기", `<p class="mnote">레벨이 오르면 새 아이템이 잠금 해제돼. 놓고 싶은 걸 골라봐!</p>
    <div class="decoGrid">${DECOS.map(d => {
      const open = L >= d.lv, has = on.has(d.k);
      return `<div class="dItem${open ? "" : " locked"}"><span class="dArt">${prop(d.k)}</span><b>${d.n}</b>
        <small>${open ? `Lv.${d.lv} 해금 완료` : `🔒 Lv.${d.lv}에 해금`}</small>
        <button data-k="${d.k}" ${open ? "" : "disabled"}>${!open ? "잠김" : has ? "치우기" : "놓기"}</button></div>`;
    }).join("")}</div>`);
  $("mBody").querySelectorAll("button[data-k]").forEach(b => b.onclick = () => {
    const set = new Set(S.deco || []), k = b.dataset.k;
    set.has(k) ? set.delete(k) : set.add(k);
    S.deco = [...set]; renderDeco(); save(); openDeco();
  });
}

/* ===== 게임 설명서 ===== */
function openGuide() {
  openModal("📖 게임 설명서", `
    <section><h4>🐹 기본</h4><ul>
      <li>상태는 <b>배부름 · 행복 · 청결 · 기운</b> 4가지야. 시간이 지나면 조금씩 줄어들어 (안 들어와도 최대 48시간치까지만).</li>
      <li>0이 돼도 떠나지 않으니까 걱정 마. 대신 시무룩해져.</li>
      <li>저녁 7시 ~ 아침 6시는 밤이라 창문에 달이 떠.</li></ul></section>
    <section><h4>🎮 할 수 있는 것</h4><ul>
      <li><b>밥주기</b> 씨앗 3개 → 배부름 +30</li>
      <li><b>청소</b> 청결 +40 (30초마다)</li>
      <li><b>쓰다듬기</b> 버튼이나 친구를 직접 눌러도 돼 → 행복 +8</li>
      <li><b>재우기</b> 기운이 빨리 차고, 기운 100이 되면 알아서 일어나</li>
      <li><b>미니게임</b> 기운 20 필요 · 10초 동안 연타! 3번마다 씨앗 1개, 2번마다 경험치 1</li></ul></section>
    <section><h4>🌻 씨앗 모으기</h4><ul>
      <li>매일 첫 접속 출석 보상 +10</li><li>미니게임</li><li>레벨업 보너스 (레벨 × 5개)</li></ul></section>
    <section><h4>⭐ 레벨</h4><ul>
      <li>돌봐줄 때마다 경험치가 쌓여. 다음 레벨까지 필요한 경험치는 <b>레벨 × 50</b>.</li></ul></section>
    <section><h4>🎲 성격 (입양할 때 랜덤)</h4><ul>
      ${Object.entries(TRAITS).map(([k, v]) => `<li><b>${k}</b> · ${v.d}</li>`).join("")}</ul></section>
    <section><h4>🎨 방 꾸미기</h4><ul>
      <li>레벨업하면 아이템이 잠금 해제돼. 패널의 <b>방 꾸미기</b>에서 놓거나 치울 수 있어.</li>
      ${DECOS.map(d => `<li>Lv.${d.lv} · ${d.n}</li>`).join("")}</ul></section>
    <section><h4>🏆 랭킹</h4><ul>
      <li>누적 경험치 순서야. 전체 / 햄스터 / 다른 동물로 나눠 볼 수 있어.</li></ul></section>
    <section><h4>🏠 친구 집 놀러가기</h4><ul>
      <li>랭킹에서 친구를 누르면 <b>놀러가기</b> 버튼이 나와.</li>
      <li>친구 1명당 하루 한 번, <b>쓰다듬기</b>(친구 아이 행복 +10, 내 씨앗 +5) 또는 <b>간식 선물</b>(내 씨앗 3개 → 친구 아이 배부름 +20·행복 +5, 내 씨앗 +8) 중 하나!</li>
      <li>친구는 다음에 들어왔을 때 누가 다녀갔는지 팝업이랑 기록으로 볼 수 있어.</li></ul></section>`);
}

/* ===== 모달 ===== */
let lastFocus = null;
function openModal(title, html) {
  if ($("modal").hidden) lastFocus = document.activeElement;
  $("mTitle").textContent = title; $("mBody").innerHTML = html;
  $("modal").hidden = false; $("mClose").focus();
}
function closeModal() { $("modal").hidden = true; lastFocus?.focus?.(); }
$("mClose").addEventListener("click", closeModal);
$("modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("modal").hidden) closeModal(); });
$("guideBook").addEventListener("click", openGuide);
$("guideBtn").addEventListener("click", openGuide);
$("decoBtn").addEventListener("click", () => S && openDeco());

/* ===== 돌아다니기 · 쳇바퀴 타기 · 집에 들어가서 자기 ===== */
const HOME_B = 11;                                     // 바닥 기본 높이(%)
let walking = true, lastX = 50, walkT, shownSleep = null;
function cageBox() { const c = $("cage"), r = c.getBoundingClientRect(); return { x: r.left + c.clientLeft, y: r.top + c.clientTop, w: c.clientWidth, h: c.clientHeight }; }
function moveHam(left, bottom, dur) {
  const ham = $("ham");
  ham.style.transitionDuration = dur + "s";
  ham.style.left = left + "%"; ham.style.bottom = bottom + "%";
  lastX = left;
}
function spotOf(el, fy) {                              // el 가운데(x) · 세로 fy 지점에 동물 발이 오게
  const c = cageBox(), r = el.getBoundingClientRect(), h = $("ham").getBoundingClientRect();
  return { left: (r.left + r.width / 2 - c.x - h.width / 2) / c.w * 100, bottom: (c.y + c.h - (r.top + r.height * fy)) / c.h * 100 };
}
const wheelSpot = () => { const p = spotOf($("wheel").querySelector(".rot"), .5); p.bottom -= $("ham").getBoundingClientRect().height * .42 / cageBox().h * 100; return p; };
const houseSpot = () => { const p = spotOf($("house"), 1); p.bottom = Math.max(p.bottom, HOME_B); return p; };
const travel = l => Math.max(2.5, Math.abs(l - lastX) / 4);   // 초당 약 4%

function walkLoop() {
  clearTimeout(walkT);
  const ham = $("ham");
  if (!S || S.sleeping || !walking) { walkT = setTimeout(walkLoop, 2000); return; }
  const v = sp(S.breed);
  if (!v.terra && !v.noWheel && S.energy > 25 && Math.random() < .25) { runWheel(6000 + Math.random() * 5000); return; }
  let x = 8 + Math.random() * 68;
  if (Math.abs(x - lastX) < 8) x = lastX + (x > lastX ? 12 : -12);
  x = Math.max(6, Math.min(78, x));
  const dur = travel(x);
  ham.classList.add("walk"); moveHam(x, HOME_B, dur);
  walkT = setTimeout(() => { ham.classList.remove("walk"); walkT = setTimeout(walkLoop, 3000 + Math.random() * 6000); }, dur * 1000);
}
function runWheel(ms, keep) {                          // 쳇바퀴까지 걸어가서 → 들어가서 달리기
  clearTimeout(walkT);
  const ham = $("ham"), p = wheelSpot(), dur = keep ? 1.2 : travel(p.left);
  ham.classList.add("walk"); moveHam(p.left, p.bottom, dur);
  walkT = setTimeout(() => {
    ham.classList.remove("walk"); ham.classList.add("running"); $("wheel").classList.add("spin");
    if (!keep) walkT = setTimeout(stepOutWheel, ms);
  }, dur * 1000);
}
function stepOutWheel() {
  const ham = $("ham");
  ham.classList.remove("running"); $("wheel").classList.remove("spin");
  ham.classList.add("walk"); moveHam(lastX + 14, HOME_B, 2);
  walkT = setTimeout(() => { ham.classList.remove("walk"); walkT = setTimeout(walkLoop, 3000 + Math.random() * 4000); }, 2000);
}
function goHouse(instant) {                            // 집 앞까지 걸어가서 → 쏙 들어가기
  clearTimeout(walkT);
  const ham = $("ham"), p = houseSpot();
  ham.classList.remove("running"); $("wheel").classList.remove("spin");
  if (instant) { moveHam(p.left, p.bottom, 0); ham.classList.add("inHouse"); posZ(); return; }
  ham.classList.remove("inHouse");
  const dur = Math.max(2, Math.abs(p.left - lastX) / 9);   // 졸려서 집으로 총총
  ham.classList.add("walk"); moveHam(p.left, p.bottom, dur);
  walkT = setTimeout(() => { ham.classList.remove("walk"); ham.style.transitionDuration = ".6s"; ham.classList.add("inHouse"); posZ(); }, dur * 1000);
}
function leaveHouse() {
  clearTimeout(walkT);
  const ham = $("ham");
  ham.style.transitionDuration = ".6s"; ham.classList.remove("inHouse");
  walkT = setTimeout(() => { moveHam(lastX, HOME_B, .8); walkT = setTimeout(walkLoop, 1500); }, 600);
}
walkT = setTimeout(walkLoop, 2500);
$("house").addEventListener("click", () => { if (S?.sleeping) toast("쉿… 집 안에서 쿨쿨 자고 있어 💤"); });
addEventListener("resize", () => { if (S?.sleeping) { const p = houseSpot(); moveHam(p.left, p.bottom, 0); posZ(); } });

/* =========================================================
   행동
   ========================================================= */
let petCd = 0, cleanCd = 0, petCount = 0;
function pet() {
  if (!S) return;
  if (S.sleeping) { toast("쉿… 자고 있어"); return; }
  if (Date.now() < petCd) return;
  petCd = Date.now() + 600;
  if (S.happy < 100) gain(2);
  S.happy = clamp(S.happy + 8 * (tr().pet || 1)); fx("💗");
  if (++petCount % 5 === 0) addLog("쓰다듬어 줬더니 기분이 좋아졌어요");
  render(); save();
}
$("ham").addEventListener("click", pet);
$("aPet").addEventListener("click", pet);
$("aFeed").addEventListener("click", () => {
  const food = sp(S.breed).food || "🌻";
  if (S.seeds < 3) { toast("씨앗이 부족해! 미니게임으로 벌어오자"); return; }
  if (S.hunger >= 98) { toast("배불러서 더 못 먹어~"); return; }
  S.seeds -= 3; S.hunger = clamp(S.hunger + 30); gain(5); fx(food); fx("냠");
  addLog(`${food} 맛있게 먹었어요`); render(); save();
});
$("aClean").addEventListener("click", () => {
  const left = Math.ceil((cleanCd - Date.now()) / 1000);
  if (left > 0) { toast(`${left}초 뒤에 또 청소할 수 있어`); return; }
  cleanCd = Date.now() + 30000;
  if (S.clean < 100) gain(5);
  S.clean = clamp(S.clean + 40); fx("✨"); fx("🫧");
  addLog("집을 깨끗하게 청소했어요"); render(); save();
});
$("aSleep").addEventListener("click", () => {
  S.sleeping = !S.sleeping; S.last = Date.now();
  addLog(S.sleeping ? "잠자리에 들었어요 🌙" : "깨워서 일어났어요");
  render(); save();
  toast(S.sleeping ? "잘 자 🌙" : "좋은 아침 ☀️");
});

/* ===== 미니게임: 쳇바퀴 / 개구리 점프 ===== */
let mg = null;
$("aGame").addEventListener("click", () => {
  if (S.energy < 20) { toast("기운이 없어… 재우고 오자 🌙"); return; }
  const gm = sp(S.breed).game, hop = gm === "hop" || gm === "run";
  walking = false;
  clearTimeout(walkT); $("ham").classList.remove("walk");
  if (!hop) runWheel(0, true);
  $("mgTitle").textContent = { hop: "개굴개굴 점프!", run: "당근까지 달려! 🥕" }[gm] || "쳇바퀴 굴려!";
  $("mgBtn").textContent = { hop: "점프!", run: "달려!" }[gm] || "연타!";
  $("mgStage").innerHTML = hop
    ? `<span class="art" id="mgArt">${spr(S.breed)}</span>`
    : `<span class="wh"><svg viewBox="0 0 40 44" shape-rendering="crispEdges"><g class="rot" style="transform-origin:50% 45%;animation:spin .5s linear infinite"><circle cx="20" cy="20" r="17" fill="none" stroke="#7fc6b6" stroke-width="4"/><path d="M20 3V37M3 20H37" stroke="#a9ddd1" stroke-width="1.5"/></g><rect x="18" y="37" width="4" height="7" fill="#9b8f96"/></svg><span class="art">${spr(S.breed)}</span></span>`;
  $("mg").hidden = false; $("mgR").textContent = ""; $("mgBtn").disabled = false;
  mg = { c: 0, end: Date.now() + 10000, hop };
  $("mgC").textContent = "0회"; $("mgBtn").focus();
  mg.iv = setInterval(() => {
    const l = Math.max(0, mg.end - Date.now());
    $("mgT").textContent = (l / 1000).toFixed(1);
    if (l <= 0) endMg();
  }, 100);
});
$("mgBtn").addEventListener("click", () => {
  if (!mg) return;
  mg.c++; $("mgC").textContent = mg.c + "회";
  const a = $("mgArt"); if (a) { a.classList.remove("hop"); void a.offsetWidth; a.classList.add("hop"); }
});
function endMg() {
  clearInterval(mg.iv);
  const c = mg.c; mg = null;
  $("mgBtn").disabled = true;
  const seeds = Math.floor(c / 3), xp = Math.floor(c / 2 * (tr().game || 1));
  S.seeds += seeds; gain(xp);
  S.energy = clamp(S.energy - 20); S.hunger = clamp(S.hunger - 8); S.happy = clamp(S.happy + 10);
  addLog(`미니게임 ${c}회! 🌻+${seeds} XP+${xp}`);
  $("mgR").textContent = `${c}번 성공! 🌻 +${seeds} · 경험치 +${xp}`;
  render(); save(true);
  setTimeout(() => { $("mg").hidden = true; walking = true; if ($("ham").classList.contains("running")) stepOutWheel(); else walkT = setTimeout(walkLoop, 2000); }, 1800);
}

/* =========================================================
   랭킹
   ========================================================= */
let rows = [], rf = "all", rankSel = null;
$("rankTabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  rf = b.dataset.f;
  $("rankTabs").querySelectorAll("button").forEach(x => x.setAttribute("aria-selected", x === b));
  drawRank();
});
function drawRank() {
  const list = rows.map(r => r.id === uid && S ? { id: r.id, d: S } : r)
    .filter(r => rf === "all" || sp(r.d.breed).cat === rf)
    .sort((a, b) => (b.d.exp || 0) - (a.d.exp || 0));
  $("podium").innerHTML = list.length >= 3 ? list.slice(0, 3).map((r, i) =>
    `<div class="pd r${i + 1}"><span class="art">${spr(r.d.breed, !!r.d.sleeping)}</span><span class="nm">${esc(r.d.name)}</span><span class="ow">${esc(r.d.owner || "친구")}</span><span class="blk">${i + 1}</span></div>`).join("") : "";
  $("rankList").innerHTML = list.length ? list.map((r, i) => {
    const d = r.d, L = lvl(d.exp || 0), v = sp(d.breed);
    const me = r.id === uid, sel = !me && r.id === rankSel, done = S?.visited?.[r.id] === today();
    return `<li class="${me ? "me" : "friend"}${sel ? " sel" : ""}" ${me ? "" : `data-id="${esc(r.id)}" tabindex="0" role="button" aria-expanded="${sel}"`}><span class="n">${i + 1}</span><span>${spr(d.breed, !!d.sleeping)}</span>
      <span><div class="nm">${esc(d.name)}${me ? " (나)" : ""}${done ? ` <span class="vdone">🏠 오늘 방문함</span>` : ""}</div><div class="ow">${esc(d.owner || "친구")}네 · ${v.n}${d.trait ? " · #" + esc(d.trait) : ""}</div></span>
      <span class="sc">Lv.${L.l}<small>${Math.floor(d.exp || 0)} XP</small></span>
      ${sel ? `<button class="visitBtn" data-visit="${esc(r.id)}">🏠 ${esc(d.owner || "친구")}네 놀러가기</button>` : ""}</li>`;
  }).join("") : `<li><span></span><span></span><span class="ow">아직 아무도 없어. 첫 번째가 되어줘!</span><span></span></li>`;
}

/* =========================================================
   시작
   ========================================================= */
function startGame() {
  if (started) return; started = true;
  $("adopt").hidden = true; $("game").hidden = false; $("rank").hidden = false;
  $("seeds").hidden = false; $("dayChip").hidden = false;
  decay();
  if (S.lastDaily !== today()) {
    S.lastDaily = today(); S.seeds += 10; addLog("오늘도 출석! 🌻+10");
    setTimeout(() => toast("🌞 오늘의 출석 보상! 씨앗 +10"), 400);
  }
  render(); save(true); drawRank(); listenVisits();
  setInterval(() => { decay(); render(); }, 30000);
  setInterval(() => save(), 300000);
}

/* =========================================================
   v7 친구 집 놀러가기
   ========================================================= */
$("rankList").addEventListener("click", e => {
  const vb = e.target.closest("[data-visit]");
  if (vb) { openVisit(vb.dataset.visit); return; }
  const li = e.target.closest("li[data-id]"); if (!li) return;
  rankSel = rankSel === li.dataset.id ? null : li.dataset.id; drawRank();
});
$("rankList").addEventListener("keydown", e => {
  const li = e.target.closest("li[data-id]");
  if (li && e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); li.click(); }
});

const friendOf = id => rows.find(r => r.id === id)?.d;
function sceneHTML(d) {                                // 친구네 케이지 (구경용)
  const v = sp(d.breed), L = lvl(d.exp || 0).l, on = new Set(d.deco || []), night = document.body.classList.contains("night");
  const deco = DECOS.filter(x => on.has(x.k) && L >= x.lv).map(x => `<div class="vd vd-${x.k}">${prop(x.k)}</div>`).join("");
  const dirt = (d.clean ?? 100) < 60 ? ((60 - d.clean) / 60).toFixed(2) : 0;
  return `<div class="cage vcage${v.terra ? " terra" : ""}${v.noWheel ? " nowheel" : ""}">
    <div class="win">${prop("win", night ? 1 : 0)}</div>
    <div class="shelf"><span class="plant">${prop("plant")}</span><span class="frame">${spr(d.breed)}</span></div>
    <div class="floor"></div>${deco}
    ${v.terra ? `<div class="obj vp">${prop("pond")}</div>` : `<div class="obj vh">${prop("hay")}</div><div class="obj vt">${prop("tunnel")}</div>`}
    ${!v.terra && !v.noWheel ? `<div class="obj vw"><span class="stand">${prop("stand")}</span><span class="rot">${prop("ring")}</span></div>` : ""}
    <div class="obj vho">${prop("house")}</div>
    <div class="obj vb${(d.hunger ?? 100) < 30 ? " empty" : ""}"><span class="food">${prop("food")}</span><span class="dish">${prop("dish")}</span></div>
    <div class="obj vbo">${prop("bottle")}</div>
    <div class="dirt" style="opacity:${dirt}"></div>
    ${d.sleeping ? `<div class="vz">Z z z</div>` : `<button class="vham" id="vHam" aria-label="쓰다듬기">${live(d.breed)}<span class="shadow"></span></button>`}
    <div class="plate">${esc(d.name)} · Lv.${L}</div>
  </div>`;
}
let visitId = null;
function openVisit(id) {
  const d = friendOf(id); if (!d || !S) return;
  visitId = id;
  const v = sp(d.breed), done = S.visited?.[id] === today();
  const rewardTxt = "내 씨앗 +5 (선물하면 +8)";
  openModal(`🏠 ${d.owner || "친구"}네 집`, `
    <div class="visitScene">${sceneHTML(d)}</div>
    <div class="vInfo">
      <div><b>${esc(d.name)}</b> · ${v.n} · Lv.${lvl(d.exp || 0).l}${d.trait ? ` · #${esc(d.trait)}` : ""}</div>
      <div class="small">${d.sleeping ? "지금은 집에서 자고 있어. 조용히 선물만 두고 갈 수도 있어." : "친구를 눌러도 쓰다듬을 수 있어."}</div>
    </div>
    <div class="vActs">
      <button id="vPet" ${done || d.sleeping ? "disabled" : ""}>🤍 쓰다듬기<small>친구 아이 행복 +10</small></button>
      <button id="vGift" ${done ? "disabled" : ""}>🎁 간식 선물<small>내 씨앗 3개 → 배부름 +20 · 행복 +5</small></button>
    </div>
    <p class="vNote" id="vNote">${done ? "오늘은 이미 놀러 왔어! 내일 또 와줘 🌙" : `하루에 한 번, 쓰다듬기나 선물 중 하나만 할 수 있어 · ${rewardTxt}`}</p>`);
  $("vPet").onclick = () => doVisit("pet");
  $("vGift").onclick = () => doVisit("gift");
  $("vHam")?.addEventListener("click", () => { if (!$("vPet").disabled) doVisit("pet"); else toast("오늘은 이미 쓰다듬어 줬어 💗"); });
}
async function doVisit(type) {
  const id = visitId, d = friendOf(id); if (!d) return;
  if (S.visited?.[id] === today()) return;
  if (type === "gift" && S.seeds < 3) { toast("씨앗이 3개 필요해!"); return; }
  $("vPet").disabled = $("vGift").disabled = true;
  const nd = new Date(), day = `${nd.getFullYear()}${String(nd.getMonth() + 1).padStart(2, "0")}${String(nd.getDate()).padStart(2, "0")}`;
  try {
    await setDoc(doc(db, "hamsters", id, "visits", `${uid}_${day}`), {
      from: uid, owner: S.owner, name: S.name, breed: S.breed, type, day, t: Date.now(), applied: false
    });
  } catch (e) {
    console.error(e);
    const already = e.code === "permission-denied";
    $("vNote").textContent = already ? "오늘은 이미 놀러 왔어! (또는 Firestore 규칙 업데이트 필요)" : "방문 실패… 잠시 후 다시 해줘";
    if (!already) $("vPet").disabled = $("vGift").disabled = false;
    return;
  }
  const reward = type === "gift" ? 8 : 5;
  if (type === "gift") S.seeds -= 3;
  S.seeds += reward;
  S.visited = { ...Object.fromEntries(Object.entries(S.visited || {}).filter(([, v]) => v === today())), [id]: today() };
  addLog(type === "gift" ? `🎁 ${d.owner}네 ${d.name}에게 간식 선물! 🌻+${reward - 3}` : `🏠 ${d.owner}네 ${d.name}를 쓰다듬어 줬어요 🌻+${reward}`);
  render(); save(true); drawRank();
  const host = document.querySelector(".visitScene .vcage");
  if (host) for (const t of type === "gift" ? ["🎁", sp(d.breed).food || "🌻", "💗"] : ["💗", "💗", "✨"]) {
    const e = document.createElement("div"); e.className = "fx"; e.textContent = t;
    e.style.left = (40 + Math.random() * 20) + "%"; e.style.top = "45%"; host.appendChild(e); setTimeout(() => e.remove(), 1100);
  }
  $("vNote").textContent = type === "gift" ? `${d.name}가 냠냠 맛있게 먹었어! 내 씨앗 +${reward - 3} (선물값 빼고)` : `${d.name}가 엄청 좋아해! 내 씨앗 +${reward}`;
}

/* 내 집에 누가 놀러왔는지 받기 → 효과 적용 + 팝업 + 기록 */
let visitUnsub = null;
function listenVisits() {
  if (visitUnsub || !uid) return;
  visitUnsub = onSnapshot(query(collection(db, "hamsters", uid, "visits"), where("applied", "==", false)), async q => {
    const fresh = q.docs.map(x => ({ ref: x.ref, v: x.data() }));
    if (!fresh.length || !S) return;
    for (const { v } of fresh) {
      if (v.type === "gift") { S.hunger = clamp(S.hunger + 20); S.happy = clamp(S.happy + 5); }
      else S.happy = clamp(S.happy + 10);
      addLog(`🏠 ${v.owner}네 ${v.name}가 놀러와서 ${v.type === "gift" ? "간식을 선물했어요 🎁" : "쓰다듬어 줬어요 💗"}`);
    }
    render(); save(true);
    for (const { ref: r } of fresh) updateDoc(r, { applied: true }).catch(console.error);
    const html = `<p class="mnote">내가 없는 동안 친구들이 다녀갔어!</p><ul class="visitors">${fresh.map(({ v }) =>
      `<li><span class="art">${spr(v.breed)}</span><span><b>${esc(v.owner)}네 ${esc(v.name)}</b><br><small>${v.type === "gift" ? "🎁 간식 선물 · 배부름 +20 · 행복 +5" : "💗 쓰다듬기 · 행복 +10"} · ${hhmm(v.t)}</small></span></li>`).join("")}</ul>`;
    if ($("modal").hidden) openModal("🏠 누가 놀러왔어!", html);
    else toast(`🏠 ${fresh[0].v.owner}네 ${fresh[0].v.name}가 놀러왔어!`);
  }, e => console.error(e));
}

/* =========================================================
   개발자 도구 (firebase-config.js 의 devEmails 에 있는 계정만 보임)
   ========================================================= */
function openDev() {
  if (!S) { toast("먼저 입양부터 해줘"); return; }
  openModal("🛠 개발자 테스트", `<p class="mnote">devEmails 계정에서만 보이는 메뉴야. 바꾼 내용은 실제로 저장돼 (랭킹에도 반영).</p>
    <section><h4>동물 바꾸기</h4><div class="devGrid">${Object.entries(SPECIES).map(([k, v]) =>
      `<button data-sp="${k}" class="${S.breed === k ? "on" : ""}"><span>${spr(k)}</span>${v.short}</button>`).join("")}</div></section>
    <section><h4>빠른 테스트</h4><div class="devTools">
      <button data-t="xp">경험치 +100</button><button data-t="seed">씨앗 +50</button>
      <button data-t="full">상태 전부 100</button><button data-t="low">상태 전부 15</button>
      <button data-t="sleep">${S.sleeping ? "깨우기" : "재우기"}</button><button data-t="wheel">쳇바퀴 타기</button>
      <button data-t="prologue">프롤로그 보기</button><button data-t="trait">성격 바꾸기</button></div></section>`);
  $("mBody").querySelectorAll("[data-sp]").forEach(b => b.onclick = () => { S.breed = b.dataset.sp; render(); save(); openDev(); });
  $("mBody").querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
    const t = b.dataset.t;
    if (t === "xp") gain(100);
    if (t === "seed") S.seeds += 50;
    if (t === "full" || t === "low") BARS.forEach(([k]) => S[k] = t === "full" ? 100 : 15);
    if (t === "sleep") { S.sleeping = !S.sleeping; S.last = Date.now(); }
    if (t === "trait") { const ks = Object.keys(TRAITS); S.trait = ks[(ks.indexOf(S.trait) + 1) % ks.length]; }
    render(); save();
    if (t === "wheel") { closeModal(); if (!S.sleeping) runWheel(6000); return; }
    if (t === "prologue") { closeModal(); startPrologue(); return; }
    openDev();
  });
}
$("devBtn").addEventListener("click", openDev);

/* =========================================================
   부팅: 구글 로그인 → 내 아이 불러오기
   ========================================================= */
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });
$("loginArt").innerHTML = ["golden", "guinea", "frog", "hedgehog", "sugar"].map(k => `<span>${spr(k)}</span>`).join("");

const AUTH_ERR = {
  "auth/unauthorized-domain": "이 주소가 Firebase 승인된 도메인에 없어. 콘솔에서 추가해줘",
  "auth/operation-not-allowed": "Firebase 콘솔에서 Google 로그인을 켜줘",
  "auth/network-request-failed": "인터넷 연결을 확인해줘"
};
$("googleBtn").addEventListener("click", async () => {
  $("googleBtn").disabled = true; $("loginErr").textContent = "";
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(auth, provider).catch(err => { $("loginErr").textContent = "로그인 실패: " + err.code; });
      return;
    }
    if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request")
      $("loginErr").textContent = AUTH_ERR[e.code] || "로그인 실패: " + e.code;
    console.error(e);
  }
  $("googleBtn").disabled = false;
});
getRedirectResult(auth).catch(e => { $("loginErr").textContent = AUTH_ERR[e.code] || "로그인 실패: " + e.code; });

$("logoutBtn").addEventListener("click", async () => {
  if (S) await flush();
  await signOut(auth);
  location.reload();
});

const bootTimer = setTimeout(() => { $("status").textContent = "연결이 느려… 새로고침해줘"; }, 10000);
onAuthStateChanged(auth, async user => {
  clearTimeout(bootTimer);
  if (!user) {
    $("status").textContent = "로그인하면 친구들과 랭킹으로 겨룰 수 있어";
    $("login").hidden = false;
    return;
  }
  if (uid) return;
  uid = user.uid;
  ref = doc(db, "hamsters", uid);
  $("login").hidden = true;
  $("userName").textContent = (user.displayName || "나").slice(0, 10);
  $("userChip").hidden = false;
  if (user.email && DEV_EMAILS.includes(user.email.toLowerCase())) $("devBtn").hidden = false;
  if (!$("ownerIn").value) $("ownerIn").value = (user.displayName || "").slice(0, 10);
  $("status").textContent = "랭킹 연결됨 · 친구들과 실시간으로 겨루는 중";
  onSnapshot(collection(db, "hamsters"),
    q => { rows = q.docs.map(d => ({ id: d.id, d: d.data() })); drawRank(); },
    e => console.error(e));
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) { S = { ...snap.data() }; startGame(); }
    else {
      let seen = false; try { seen = !!localStorage.getItem("seenPrologue"); } catch (e) {}
      seen ? ($("adopt").hidden = false) : startPrologue();
    }
  } catch (e) {
    console.error(e);
    $("status").textContent = "불러오기 실패 (Firestore 규칙/설정 확인)";
  }
});
