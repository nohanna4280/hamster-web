import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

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
  golden:   { cat: "ham", n: "골든 햄스터",     short: "골든",     ds: "순하고 손을 잘 타는 아이", spr: SPR_HAM, pal: { b: "#eaa35c", w: "#fde8cb", o: "#7a4a24" } },
  jungle:   { cat: "ham", n: "정글리안 햄스터", short: "정글리안", ds: "작고 동글동글 겁쟁이",     spr: SPR_HAM, pal: { b: "#c9c3be", w: "#ffffff", o: "#5f5a57" } },
  choco:    { cat: "ham", n: "초코 햄스터",     short: "초코",     ds: "먹는 걸 제일 좋아해",       spr: SPR_HAM, pal: { b: "#8a5a3c", w: "#e0b892", o: "#3e2414" } },
  panda:    { cat: "ham", n: "판다 햄스터",     short: "판다",     ds: "흑백 귀가 매력 포인트",     spr: SPR_HAM, pal: { b: "#f8f5ef", w: "#ffffff", o: "#2a2a2a", e: "#2a2a2a" } },
  pudding:  { cat: "ham", n: "푸딩 햄스터",     short: "푸딩",     ds: "노랗고 말랑한 느림보",       spr: SPR_HAM, pal: { b: "#f4cf78", w: "#fff4d8", o: "#9a7330" } },
  guinea:   { cat: "odd", n: "기니피그",        short: "기니피그", ds: "꾸잉꾸잉 수다쟁이 먹보",    spr: SPR_GUINEA, food: "🥕", game: "run", noWheel: true,
              pal: { b: "#b9773f", w: "#f7efe4", o: "#4b2c18", s: "#ffffff", e: "#8a5530", n: "#c45a50" } },
  frog:     { cat: "odd", n: "청개구리",        short: "개구리",   ds: "촉촉한 물가를 좋아해",       spr: SPR_FROG, food: "🦗", game: "hop", terra: true,
              pal: { b: "#7ccf6b", w: "#eaf7cf", o: "#2f5d2a", s: "#56a64a", n: "#2f5d2a", f: "#68bb59" } },
  hedgehog: { cat: "odd", n: "고슴도치",        short: "고슴도치", ds: "가시는 있지만 마음은 말랑", spr: SPR_HEDGE, food: "🐛",
              pal: { b: "#f1d9b8", w: "#fff1dc", o: "#4a3426", q: "#8a6a52", n: "#2a1d18", f: "#f1c2a8" } },
  sugar:    { cat: "odd", n: "날다람쥐",        short: "날다람쥐", ds: "밤만 되면 신나서 날아다녀", spr: SPR_SUGAR, food: "🌰",
              pal: { b: "#a59a8f", w: "#fbf6ee", o: "#4d443d", e: "#f6b8b0" } }
};
const sp = k => SPECIES[k] || SPECIES.golden;

const sprCache = {};
function spr(k, sleep) {
  const key = k + (sleep ? 1 : 0);
  if (sprCache[key]) return sprCache[key];
  const S_ = sp(k), pal = { ...BASE, ...S_.pal }, rows = S_.spr;
  let r = "";
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === ".") return;
    let col = pal[c] || pal.b;
    if (sleep && c === "k") col = rows[y + 1]?.[x] === "k" ? pal.b : pal.o; // 감은 눈
    r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${col}"/>`;
  }));
  return (sprCache[key] = `<svg viewBox="0 0 16 14" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`);
}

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
  $("prologue").hidden = true; $("adopt").hidden = false;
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
function addLog(m) { S.log = [{ t: Date.now(), m }, ...(S.log || [])].slice(0, 6); }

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
  $("hamFlip").innerHTML = spr(S.breed, S.sleeping);
  $("ham").classList.toggle("sleep", S.sleeping);
  $("cage").classList.toggle("terra", !!v.terra);
  $("cage").classList.toggle("nowheel", !!v.noWheel);
  $("bowl").classList.toggle("empty", S.hunger < 30);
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
function posZ() { const z = $("zzz"); if (z) { z.style.left = `calc(${$("ham").style.left || "50%"} + 50px)`; z.style.bottom = "34%"; } }
function tickClock() {
  const d = new Date(), h = d.getHours();
  $("clock").textContent = `${h >= 19 || h < 6 ? "🌙" : "☀️"} ${hhmm(d)}`;
  document.body.classList.toggle("night", h >= 19 || h < 6);
}
tickClock(); setInterval(tickClock, 30000);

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
  if (after > before) { S.seeds += after * 5; addLog(`레벨 업! Lv.${after} 🎉`); toast(`🎉 레벨 업! Lv.${after} · 씨앗 ${after * 5}개 보너스`); }
}

/* ===== 돌아다니기 ===== */
let walking = true, lastX = 50;
setInterval(() => {
  if (!S || S.sleeping || !walking) return;
  const x = 8 + Math.random() * 68;
  $("hamFlip").style.transform = x < lastX ? "scaleX(-1)" : "";
  $("ham").style.left = x + "%"; lastX = x;
  setTimeout(posZ, 2000);
}, 2800);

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
  if (!hop) { $("ham").style.left = "9%"; $("wheel").classList.add("spin"); }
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
  $("mgBtn").disabled = true; $("wheel").classList.remove("spin");
  const seeds = Math.floor(c / 3), xp = Math.floor(c / 2 * (tr().game || 1));
  S.seeds += seeds; gain(xp);
  S.energy = clamp(S.energy - 20); S.hunger = clamp(S.hunger - 8); S.happy = clamp(S.happy + 10);
  addLog(`미니게임 ${c}회! 🌻+${seeds} XP+${xp}`);
  $("mgR").textContent = `${c}번 성공! 🌻 +${seeds} · 경험치 +${xp}`;
  render(); save(true);
  setTimeout(() => { $("mg").hidden = true; walking = true; }, 1800);
}

/* =========================================================
   랭킹
   ========================================================= */
let rows = [], rf = "all";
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
    return `<li class="${r.id === uid ? "me" : ""}"><span class="n">${i + 1}</span><span>${spr(d.breed, !!d.sleeping)}</span>
      <span><div class="nm">${esc(d.name)}${r.id === uid ? " (나)" : ""}</div><div class="ow">${esc(d.owner || "친구")}네 · ${v.n}${d.trait ? " · #" + esc(d.trait) : ""}</div></span>
      <span class="sc">Lv.${L.l}<small>${Math.floor(d.exp || 0)} XP</small></span></li>`;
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
  render(); save(true); drawRank();
  setInterval(() => { decay(); render(); }, 30000);
  setInterval(() => save(), 300000);
}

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
