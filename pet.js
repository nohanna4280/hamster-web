/* =========================================================
   햄찌 데스크톱 펫 (pet.html 전용)
   - 데스크톱 앱(Electron) 안에서 열리면 작업표시줄 위를 돌아다님
   - 웹 게임의 내 아이 데이터를 실시간으로 읽기만 함 (익명 로그인 + 연결 코드)
   ========================================================= */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import * as CFG from "./firebase-config.js";

const fbApp = initializeApp(CFG.firebaseConfig);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);
const $ = id => document.getElementById(id);
const desk = window.desk;                                 // Electron preload 가 넣어주는 통로

/* ---------- 아래는 app.js 의 스프라이트 코드를 그대로 가져온 부분 ---------- */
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
              pal: { b: "#a59a8f", w: "#fbf6ee", o: "#4d443d", e: "#f6b8b0" } },
  // v33 🐰 토끼 (토끼끼리 같이 살 수 있어) · 🐿 다람쥐 (혼자 지내는 습성 → 다람쥐끼리만)
  rabbit:   { face: 14, cat: "odd", fam: "rabbit", n: "하양 토끼", short: "토끼", ds: "깡총깡총 호기심쟁이", spr: SPR_HAM, food: "🥕", noWheel: true,
              pal: { b: "#fbf6f0", w: "#ffffff", o: "#8a776c", e: "#ffb3c1" } },
  rabbitbr: { face: 14, cat: "odd", fam: "rabbit", n: "갈색 토끼", short: "갈색 토끼", ds: "포근포근 낮잠 대장", spr: SPR_HAM, food: "🥕", noWheel: true,
              pal: { b: "#c99a6e", w: "#f6e8d6", o: "#5a3e2a", e: "#f6b8b0" } },
  rabbitgr: { face: 14, cat: "odd", fam: "rabbit", n: "회색 토끼", short: "회색 토끼", ds: "조용조용 귀 쫑긋", spr: SPR_HAM, food: "🥕", noWheel: true,
              pal: { b: "#b9b4b0", w: "#f4f2f0", o: "#5a5552", e: "#f6b8b0" } },
  chipmunk: { face: 14, cat: "odd", fam: "chipmunk", n: "다람쥐", short: "다람쥐", ds: "볼에 도토리 가득 저장왕", spr: SPR_HAM, food: "🌰",
              pal: { b: "#d08a48", w: "#fbefdc", o: "#5a3a1c", e: "#e8a080", K: "#4a2e18", s: "#f4dcb0" } },
  chiplt:   { face: 14, cat: "odd", fam: "chipmunk", n: "연한 다람쥐", short: "연한 다람쥐", ds: "살금살금 도토리 탐험가", spr: SPR_HAM, food: "🌰",
              pal: { b: "#e0b07a", w: "#fff6e8", o: "#7a5530", e: "#f0b090", K: "#8a5a30", s: "#fff0d8" } }
};
/* v34 🌟 희귀 아기 색 (가족 방 아기 5% 확률) — "희귀 ○○" */
const RARE_PAL = {
  golden: { b: "#f7efe4", w: "#ffffff", o: "#a08a74" },  jungle: { b: "#d9b99b", w: "#fff6ec", o: "#7a5a40" },
  choco: { b: "#4a2e22", w: "#c9a07a", o: "#1e120c" },   panda: { b: "#3a3a3a", w: "#ffffff", o: "#111111", e: "#f8f5ef" },
  pudding: { b: "#ffc9dc", w: "#fff0f6", o: "#b0607e" }, guinea: { b: "#f4eee6", w: "#ffffff", o: "#9a8a7a", s: "#ffd1dc" },
  frog: { b: "#ffd04a", w: "#fff6c9", o: "#8a6a10", s: "#ffb020", f: "#ffe27a" }, hedgehog: { b: "#fdf6f0", w: "#ffffff", o: "#b8a89a", q: "#e8dcd4" },
  sugar: { b: "#f4f0ea", w: "#ffffff", o: "#a09a92" },   rabbit: { b: "#f6dfb8", w: "#fff8ec", o: "#a0784a" },
  rabbitbr: { b: "#d9b0d0", w: "#fbeef8", o: "#7a4a6a" }, rabbitgr: { b: "#9fb4c9", w: "#eef4fa", o: "#4a5a6a" },
  chipmunk: { b: "#f8f4ee", w: "#ffffff", o: "#a09080", K: "#d9c8b8", s: "#ffffff" }, chiplt: { b: "#f8f4ee", w: "#ffffff", o: "#a09080", K: "#d9c8b8", s: "#ffffff" }
};
for (const [k, pal] of Object.entries(RARE_PAL)) if (SPECIES[k]) SPECIES[k + "_r"] = { ...SPECIES[k], rare: true, base: k, n: "희귀 " + SPECIES[k].short.replace(/^(갈색|회색|하양|연한) /, ""), short: "희귀 " + SPECIES[k].short.replace(/^(갈색|회색|하양|연한) /, ""), pal: { ...SPECIES[k].pal, ...pal } };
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
const SHAPE = { guinea: "guinea", frog: "frog", hedgehog: "hedge", sugar: "sugar", rabbit: "rabbit", rabbitbr: "rabbit", rabbitgr: "rabbit", chipmunk: "chip", chiplt: "chip" };
for (const k of Object.keys(SHAPE)) SHAPE[k + "_r"] = SHAPE[k];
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
    if (kind === "rabbit") on ||= inE(x, y, 16, 17, 14, 9.8) || two(x, y, 10.6, 5.2, 2.7, 6.2);                       // 쫑긋 긴 귀
    if (kind === "chip") on ||= inE(x, y, 16, 16.6, 14.4, 10.2) || two(x, y, 7.2, 7.4, 2.8, 2.8) || inE(x, y, 28.2, 6.6, 3.4, 6.4);   // 복슬 꼬리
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
    } else if (kind === "rabbit") {
      if (inE(x, y, 16, 22, 9.4, 5.8) || inE(x, y, 16, 17.4, 4.6, 2.8)) c = "w";
      if (two(x, y, 10.6, 5.6, 1.2, 4.6) && !inE(x, y, 16, 17, 14, 9.8)) c = "e";
    } else if (kind === "chip") {
      const inBody = inE(x, y, 16, 16.6, 14.4, 10.2), inEar = two(x, y, 7.2, 7.4, 2.8, 2.8);
      if (!inBody && !inEar) c = inE(x, y, 28.2, 6.6, 1.6, 5) ? "K" : "s";
      else if (inE(x, y, 16, 21.8, 9.4, 6) || inE(x, y, 16, 17.4, 4.4, 2.6)) c = "w";
      else if (inE(x, y, 4.4, 17.4, 3.4, 2.8) || inE(x, y, 27.6, 17.4, 3.4, 2.8)) c = "w";                        // 볼 빵빵
      else if (inBody && y <= 10 && (Math.abs(x + .5 - 16) < 1 || Math.abs(x + .5 - 12.2) < .7 || Math.abs(x + .5 - 19.8) < .7)) c = "K";
      else if (inBody && y <= 10 && (Math.abs(x + .5 - 14.1) < .7 || Math.abs(x + .5 - 17.9) < .7)) c = "s";
      if (two(x, y, 7.2, 7.6, 1.4, 1.4)) c = "e";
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
/* =========================================================
   v8 액세서리: 모자 · 리본 · 안경 (모찌 스프라이트 위에 픽셀로 덧그림)
   ========================================================= */
const ACCS = {
  ribbon:     { n: "빨간 리본",   slot: "hat",  lv: 1, price: 20 },
  flowerpin:  { n: "꽃 핀",       slot: "hat",  lv: 2, price: 25 },
  santa:      { n: "산타 모자",   slot: "hat",  lv: 2, price: 45 },
  straw:      { n: "밀짚모자",    slot: "hat",  lv: 4, price: 35 },
  crown:      { n: "왕관",        slot: "hat",  lv: 8, price: 120 },
  glasses:    { n: "동그란 안경", slot: "face", lv: 3, price: 30 },
  sunglasses: { n: "선글라스",    slot: "face", lv: 5, price: 40 },
  // v18 추가
  starpin:    { n: "별 핀",           slot: "hat",  lv: 1, price: 18 },
  catband:    { n: "고양이 귀 머리띠", slot: "hat",  lv: 3, price: 40 },
  beret:      { n: "베레모",          slot: "hat",  lv: 4, price: 38 },
  party:      { n: "파티 고깔",       slot: "hat",  lv: 6, price: 50 },
  heartglass: { n: "하트 안경",       slot: "face", lv: 4, price: 42 },
  bowtie:     { n: "나비넥타이",      slot: "neck", lv: 2, price: 25 },
  scarf:      { n: "줄무늬 목도리",   slot: "neck", lv: 5, price: 45 },
  // v22 레벨 보상 한정 (상점에선 못 사)
  goldcrown:   { n: "반짝 왕관",  slot: "hat",  lv: 10, price: 0, ex: true },
  flowercrown: { n: "꽃 화관",    slot: "hat",  lv: 15, price: 0, ex: true },
  cape:        { n: "영웅 망토",  slot: "neck", lv: 18, price: 0, ex: true },
  // v25 업적 보상 한정
  antlers:     { n: "루돌프 뿔",  slot: "hat",  lv: 1, price: 0, ex: true, ach: "antlers" },
  beard:       { n: "산타 수염",  slot: "face", lv: 1, price: 0, ex: true, ach: "beard" },
  snowscarf:   { n: "눈사람 목도리", slot: "neck", lv: 1, price: 0, ex: true, ach: "snowscarf" },
  // v30 출석 달력 한정
  treeband:    { n: "트리 머리띠", slot: "hat", lv: 1, price: 0, ex: true, note: "📅 12월 24일 출석 한정" }
};
const SLOT_N = { hat: "모자 칸", face: "얼굴 칸", neck: "목 칸" };
const HEAD = { ham: 7, guinea: 7, frog: 9, hedge: 6, sugar: 7, rabbit: 8, chip: 7 };
const EYES = k => SHAPE[k] === "frog" ? { y: 7.5, l: 9.5, r: 22.5 } : { y: 13.5, l: 9, r: 23 };
function accRects(k, id) {
  if (!ACCS[id]) return "";
  const h = HEAD[SHAPE[k] || "ham"], ey = EYES(k);
  const svg = art(32, 28, ({ E, R, P, inE }) => {
    if (id === "ribbon") { E(19.4, h - 1, 2.8, 2, "r"); E(25, h - 1, 2.8, 2, "r"); R(21, h - 2, 23, h, "R"); }
    if (id === "flowerpin") {                              // 다섯 잎 꽃 핀
      for (const [dx, dy] of [[0, -2.2], [2.1, -.6], [1.3, 1.9], [-1.3, 1.9], [-2.1, -.6]]) E(8.5 + dx, h - .5 + dy, 1.6, 1.6, "p");
      E(8.5, h - .5, 1.3, 1.3, "c");
    }
    if (id === "santa") {
      for (let y = h - 7; y <= h; y++) { const hw = (y - (h - 7)) * .85 + .6, cx = 16 + (h - y) * .35; R(Math.round(cx - hw), y, Math.round(cx + hw), y, "r"); }
      R(8, h, 24, h + 1, "w"); E(19.6, h - 7.6, 1.8, 1.8, "w");
    }
    if (id === "straw") { E(16, h - 2.4, 5.6, 3.4, "s", (x, y) => y <= h); R(11, h - 2, 21, h - 1, "b"); E(16, h + .3, 11, 1.7, "s"); }
    if (id === "crown") {
      R(11, h - 2, 21, h, "y");
      for (const x of [11, 16, 21]) { P(x, h - 3, "y"); P(x, h - 4, "y"); }
      P(13, h - 3, "y"); P(19, h - 3, "y");
      P(13, h - 1, "g"); P(16, h - 1, "j"); P(19, h - 1, "g");
    }
    if (id === "glasses" || id === "sunglasses") {
      for (const cx of [ey.l, ey.r]) {
        if (id === "glasses") for (let y = 0; y < 28; y++) for (let x = 0; x < 32; x++) {
          const d = Math.hypot((x + .5 - cx) / 3.9, (y + .5 - ey.y) / 3.5);
          if (d >= .78 && d <= 1.05) P(x, y, "f");
        } else { E(cx, ey.y, 3.8, 2.9, "k"); P(Math.round(cx - 2), Math.round(ey.y - 1.5), "L"); }
      }
      R(Math.round(ey.l + 3.4), Math.round(ey.y - 1), Math.round(ey.r - 4.4), Math.round(ey.y - 1), "f");
    }
    if (id === "goldcrown") {
      R(10, h - 1, 22, h, "y"); R(10, h - 4, 11, h - 1, "y"); R(15, h - 5, 17, h - 1, "y"); R(21, h - 4, 22, h - 1, "y");
      R(12, h - 2, 14, h - 1, "y"); R(18, h - 2, 20, h - 1, "y");
      P(16, h - 3, "j"); P(10, h - 5, "c"); P(22, h - 5, "c"); P(16, h - 6, "c"); P(13, h, "j"); P(19, h, "j");
    }
    if (id === "antlers") {
      for (const [bx, dx] of [[10, -1], [22, 1]]) {
        R(bx, h - 6, bx, h, "a"); R(bx + dx, h - 4, bx + dx * 3, h - 4, "a"); P(bx + dx * 3, h - 5, "a"); R(bx + dx, h - 7, bx + dx * 2, h - 7, "a"); P(bx + dx * 2, h - 8, "a");
      }
      P(16, h, "r"); P(15, h, "r"); P(17, h, "r"); P(16, h - 1, "y");
    }
    if (id === "treeband") {                              // 머리띠 위에 작은 크리스마스 트리
      R(9, h, 23, h, "r"); R(9, h - 1, 10, h, "r"); R(22, h - 1, 23, h, "r");
      for (let y = 0; y < 7; y++) { const hw = Math.floor(y * .6) + 1; R(16 - hw, h - 8 + y, 15 + hw, h - 8 + y, "v"); }
      R(15, h - 1, 16, h - 1, "a"); P(15, h - 9, "y"); P(16, h - 9, "y"); P(14, h - 5, "r"); P(17, h - 3, "j"); P(16, h - 6, "c"); P(13, h - 3, "y");
    }
    if (id === "snowscarf") {
      const n = Math.round(ey.y + (SHAPE[k] === "frog" ? 9 : 10));
      R(7, n - 1, 25, n + 1, "b"); for (let x = 8; x < 25; x += 3) P(x, n, "w");
      R(8, n + 2, 11, n + 7, "b"); R(8, n + 7, 11, n + 7, "w"); P(9, n + 4, "w");
    }
    if (id === "beard") {
      const by = Math.round(ey.y + 3), cl = Math.round(ey.l - 1), cr = Math.round(ey.r + 1);
      for (let y = by; y <= by + 6; y++) { const sh = Math.floor((y - by) * .7); R(cl + sh, y, cr - sh, y, "w"); }
      R(Math.round((ey.l + ey.r) / 2) - 3, by - 1, Math.round((ey.l + ey.r) / 2) + 2, by, "w");
      P(Math.round((ey.l + ey.r) / 2), by, "z");
    }
    if (id === "flowercrown") {
      R(8, h, 24, h, "v");
      for (const [x, c] of [[9, "p"], [13, "c"], [17, "w"], [21, "p"]]) { P(x, h - 1, c); P(x - 1, h, c); P(x + 1, h, c); P(x, h + 1, c); P(x, h, "y"); }
    }
    if (id === "cape") {
      const n = Math.round(ey.y + (SHAPE[k] === "frog" ? 9 : 10));
      for (let y = n - 4; y <= n + 4; y++) { const w = Math.max(1, Math.floor((y - (n - 5)) / 2)); R(4 - w + 1, y, 5, y, "r"); R(26, y, 27 + w - 1, y, "r"); R(4 - w + 1, y, 4 - w + 1, y, "R"); R(27 + w - 1, y, 27 + w - 1, y, "R"); }
      R(9, n - 1, 23, n - 1, "r"); R(15, n - 2, 17, n, "y"); P(16, n - 1, "j");
    }
    if (id === "starpin") { const sx = 9, sy = h; R(sx - 1, sy - 1, sx + 1, sy + 1, "y"); P(sx, sy - 2, "y"); P(sx - 2, sy, "y"); P(sx + 2, sy, "y"); P(sx - 1, sy + 2, "y"); P(sx + 1, sy + 2, "y"); P(sx, sy, "c"); }
    if (id === "catband") {
      R(8, h, 24, h, "k");
      for (const cx of [10, 22]) for (let y = h - 6; y < h; y++) { const hw = Math.floor((y - (h - 6)) * .55); R(cx - hw, y, cx + hw, y, "k"); if (y >= h - 3) R(cx - hw + 1, y, cx + hw - 1, y, "p"); }
    }
    if (id === "beret") { E(14.5, h, 8.5, 3, "n", (x, y) => y <= h); R(7, h, 22, h, "N"); P(15, h - 4, "n"); }
    if (id === "party") {
      for (let y = h - 7; y <= h; y++) { const hw = (y - (h - 7)) * .75 + .6; R(Math.round(16 - hw), y, Math.round(16 + hw), y, (y - h) % 2 ? "p" : "y"); }
      E(16, h - 8, 1.6, 1.6, "w");
    }
    if (id === "heartglass") {
      const HRT = [" XX XX ", "XXXXXXX", "XXXXXXX", " XXXXX ", "  XXX  ", "   X   "];
      for (const cx of [ey.l, ey.r]) HRT.forEach((row, dy) => [...row].forEach((ch, dx) => ch === "X" && P(Math.round(cx) - 3 + dx, Math.round(ey.y) - 3 + dy, "h")));
      R(Math.round(ey.l + 4), Math.round(ey.y - 2), Math.round(ey.r - 4), Math.round(ey.y - 2), "f");
    }
    if (id === "bowtie" || id === "scarf") {
      const n = Math.round(ey.y + (SHAPE[k] === "frog" ? 9 : 10));
      if (id === "bowtie") {
        for (let dx = 1; dx <= 4; dx++) { const hh = Math.min(2, Math.floor(dx / 1.6)); R(16 - dx - 1, n - hh, 16 - dx - 1, n + hh, "r"); R(16 + dx, n - hh, 16 + dx, n + hh, "r"); }
        R(15, n - 1, 16, n + 1, "R");
      } else {
        R(7, n - 1, 25, n + 1, "r");
        for (let x = 9; x < 25; x += 4) R(x, n - 1, x + 1, n + 1, "w");
        R(19, n + 2, 21, n + 6, "r"); R(19, n + 4, 21, n + 4, "w");
      }
    }
  }, { r: "#ef4f5a", R: "#b8323d", p: "#ff6fa8", c: "#ffd93f", w: "#ffffff", s: "#f2d27a", b: "#ef6f5c", y: "#ffcf3f", g: "#ff6b8a", j: "#6fd8ff", f: "#5a3a2c", k: "#26202a", L: "#ffffff", n: "#3f4d8c", N: "#2c3666", h: "#ff5c8a", v: "#6fbf6a", a: "#9a6a42", z: "#ff6b6b" },
  { flat: "fkLpcwyRNz", outline: !["glasses", "sunglasses", "heartglass"].includes(id), noOut: "" });
  return svg.replace(/^<svg[^>]*>|<\/svg>$/g, "");
}
function sprA(k, sleep, acc) {
  const base = spr(k, sleep);
  if (!acc || (!acc.hat && !acc.face && !acc.neck)) return base;
  return base.replace("</svg>", accRects(k, acc.neck) + accRects(k, acc.face) + accRects(k, acc.hat) + "</svg>");
}
const liveA = (k, acc) => `<span class="lv2">${sprA(k, false, acc)}<span class="blinkL">${sprA(k, true, acc)}</span></span>`;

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

/* ---------- 스프라이트 코드 끝 ---------- */

const KEY = "petCode";
let D = null, unsub = null, walkT, bubT, x = 40, hover = false;
/* v11 설정 (데스크톱 앱 설정 창에서 바뀜) */
let SET = { size: 84, speed: "normal", bubble: "some", mode: "walk", stayPos: "right", opacity: 100 };
const SPEED = { slow: 22, normal: 38, fast: 64 };
const pet = $("pet");

if (!desk) { $("browserNote").style.display = "grid"; }

/* 마우스가 펫/설정창 위에 있을 때만 클릭되게 (나머지는 클릭이 바탕화면으로 통과) */
const hoverOn = el => {
  el.addEventListener("mouseenter", () => { hover = true; desk?.mouse(true); if (el === pet) stopWalk(); });
  el.addEventListener("mouseleave", () => { hover = false; desk?.mouse(false); });
};
hoverOn(pet); hoverOn($("setup")); hoverOn($("sign"));

function showSetup(msg) {
  pet.hidden = true; $("sign").style.display = "none";
  $("setup").style.display = "block"; $("err").textContent = msg || "";
}
$("connect").addEventListener("click", () => {
  const c = $("code").value.trim();
  if (!c || c.length < 10) { $("err").textContent = "코드가 이상해. 다시 복사해줘!"; return; }
  try { localStorage.setItem(KEY, c); } catch (e) {}
  start(c);
});
$("code").addEventListener("keydown", e => { if (e.key === "Enter") $("connect").click(); });
desk?.onReset(() => { try { localStorage.removeItem(KEY); } catch (e) {} unsub?.(); unsub = null; D = null; showSetup(); });
desk?.onSize(px => document.documentElement.style.setProperty("--size", px + "px"));
desk?.onSettings?.(s => {
  SET = { ...SET, ...s };
  document.documentElement.style.setProperty("--size", SET.size + "px");
  pet.style.opacity = SET.opacity / 100;
  stayOrWalk();
});
desk?.onTestBubble?.(() => { if (D) say(mood(true)); else say(`안녕! ${emo()}`); });

function start(code) {
  $("setup").style.display = "none"; desk?.mouse(false);
  unsub?.();
  unsub = onSnapshot(doc(db, "hamsters", code), snap => {
    if (!snap.exists()) { showSetup("이 코드의 아이를 못 찾았어. 코드를 확인해줘!"); return; }
    const first = !D; D = snap.data(); draw();
    if (first) { pet.hidden = false; say(`${D.name} 출근했어! ${emo()}`); stayOrWalk(); }
  }, e => { console.error(e); showSetup("불러오기 실패… (Firebase 익명 로그인을 켰는지 확인)"); });
}

function draw() {
  if (!D) return;
  const away = D.explore && D.explore.until > Date.now();
  pet.classList.toggle("sleep", !!D.sleeping);
  $("art").innerHTML = D.sleeping ? sprA(D.breed, true, D.acc) : liveA(D.breed, D.acc);
  pet.hidden = away;
  $("sign").style.display = away ? "block" : "none";
  if (away) $("sign").textContent = `🎒 ${D.name} 탐험 중… 금방 올게!`;
}
setInterval(draw, 60 * 1000);

/* ---------- 걷기 ---------- */
function stopWalk() {
  clearTimeout(walkT);
  const r = pet.getBoundingClientRect(); x = r.left;
  pet.style.transitionDuration = "0s"; pet.style.left = x + "px"; pet.classList.remove("walk");
  if (SET.mode !== "stay") walkT = setTimeout(walk, 5000);
}
function stayOrWalk() {
  clearTimeout(walkT);
  if (SET.mode === "stay") {
    const W = innerWidth - pet.offsetWidth - 16;
    x = { left: 16, center: W / 2, right: W }[SET.stayPos] ?? W;
    pet.classList.remove("walk"); pet.style.transitionDuration = "0s"; pet.style.left = x + "px";
    return;
  }
  walkT = setTimeout(walk, 1500);
}
addEventListener("resize", () => { if (SET.mode === "stay") stayOrWalk(); });
function walk() {
  clearTimeout(walkT);
  if (SET.mode === "stay") return;
  if (!D || hover || D.sleeping || pet.hidden) { walkT = setTimeout(walk, 3000); return; }
  const W = innerWidth - pet.offsetWidth - 10;
  let nx = Math.random() * W;
  if (Math.abs(nx - x) < 80) nx = Math.min(W, x + 160);
  const dur = Math.abs(nx - x) / (SPEED[SET.speed] || 38);   // 설정한 속도로
  pet.style.transitionDuration = dur + "s"; pet.classList.add("walk");
  pet.style.left = nx + "px"; x = nx;
  walkT = setTimeout(() => { pet.classList.remove("walk"); walkT = setTimeout(walk, 4000 + Math.random() * 9000); }, dur * 1000);
}

/* ---------- 말풍선 ---------- */
const LINES = {
  "먹보": ["냠냠 또 먹고 싶다…", "간식 시간 아니야?", "씨앗 냄새 난다!"],
  "잠꾸러기": ["하암… 졸려", "낮잠 자도 돼?", "5분만 더…"],
  "애교쟁이": ["쓰다듬어 줘!", "나 귀엽지?", "같이 놀자~"],
  "깔끔쟁이": ["바닥 깨끗한가?", "털 정리 중…", "반짝반짝!"],
  "운동광": ["운동하러 가자!!", "오늘도 달린다!", "스트레칭~"],
  "": ["일 열심히 해!", "나 여기 있어~", "물 마셨어?", "화이팅! ✊"]
};
function urgent() {
  if (!D || D.sleeping) return "";
  if ((D.hunger ?? 100) < 30) return "배고파… 밥 줘 🥺";
  if ((D.clean ?? 100) < 30) return "집이 꼬질꼬질해…";
  if ((D.happy ?? 100) < 30) return "심심해… 놀아줘";
  return "";
}
function mood() {
  if (!D) return "";
  if (D.sleeping) return "쿨쿨… 💤";
  if ((D.hunger ?? 100) < 30) return "배고파… 밥 줘 🥺";
  if ((D.clean ?? 100) < 30) return "집이 꼬질꼬질해…";
  if ((D.happy ?? 100) < 30) return "심심해… 놀아줘";
  const pool = [...(LINES[D.trait] || []), ...LINES[""]];
  return pool[Math.floor(Math.random() * pool.length)];
}
function say(t, ms = 3500) {
  const b = $("bubble"); b.textContent = t; b.classList.add("on");
  clearTimeout(bubT); bubT = setTimeout(() => b.classList.remove("on"), ms);
}
// 30초마다 확률로 혼잣말: 끄기 0 / 가끔 12% / 자주 40%. 급한 말(배고픔 등)은 끄기여도 가끔(8%)
setInterval(() => {
  if (!D || pet.hidden) return;
  const p = { off: 0, some: .12, often: .4 }[SET.bubble] ?? .12, u = urgent();
  if (u && Math.random() < Math.max(p, .08)) say(u);
  else if (Math.random() < p) say(mood());
}, 30 * 1000);

/* ---------- 클릭 ---------- */
pet.addEventListener("click", () => {
  if (!D) return;
  say(D.sleeping ? "쉿… 자는 중이야 💤" : ["헤헤 💗", "간지러워!", "좋아좋아~", mood()][Math.floor(Math.random() * 4)]);
  const e = document.createElement("div"); e.className = "fx"; e.textContent = D.sleeping ? "💤" : "💗";
  e.style.left = (pet.offsetLeft + pet.offsetWidth / 2 - 10) + "px"; e.style.bottom = pet.offsetHeight + "px";
  document.body.appendChild(e); setTimeout(() => e.remove(), 1100);
});
pet.addEventListener("dblclick", () => desk?.openGame());
pet.addEventListener("contextmenu", e => { e.preventDefault(); desk?.menu(); });
$("sign").addEventListener("click", () => desk?.openGame());

/* ---------- 시작: 익명 로그인 → 저장된 코드로 연결 ---------- */
if (desk) {
  onAuthStateChanged(auth, u => {
    if (!u) return;
    let code = null; try { code = localStorage.getItem(KEY); } catch (e) {}
    code ? start(code) : showSetup();
  });
  signInAnonymously(auth).catch(e => { console.error(e); showSetup("로그인 실패: Firebase 콘솔에서 '익명' 로그인을 켜줘"); });
}

function emo() { return ({ frog: "🐸", hedgehog: "🦔", sugar: "🐿️" })[D?.breed] || "🐹"; }
