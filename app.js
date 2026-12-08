import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, collection, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ===== 픽셀 햄찌 스프라이트 (16x14) ===== */
const SPR = [
  "....oo....oo....",
  "...oeeo..oeeo...",
  "...obbbbbbbbo...",
  "..obbbbbbbbbbo..",
  ".obbkbbbbbbkbbo.",
  ".obbkbbbbbbkbbo.",
  ".obbbbbwwbbbbbo.",
  "obppbbwnnwbbppbo",
  "obbbbwwwwwwbbbbo",
  "obbbwwwwwwwwbbbo",
  ".obbwwwwwwwwbbo.",
  "..obbwwwwwwbbo..",
  "...oobbbbbboo...",
  "....of....fo...."
];
const BREEDS = {
  golden:  { n: "골든",     b: "#eaa35c", w: "#fde8cb", o: "#7a4a24" },
  jungle:  { n: "정글리안", b: "#c9c3be", w: "#ffffff", o: "#5f5a57" },
  choco:   { n: "초코",     b: "#8a5a3c", w: "#e0b892", o: "#3e2414" },
  panda:   { n: "판다",     b: "#f8f5ef", w: "#ffffff", o: "#2a2a2a", e: "#2a2a2a" },
  pudding: { n: "푸딩",     b: "#f4cf78", w: "#fff4d8", o: "#9a7330" }
};
const sprCache = {};
function spr(k, sleep) {
  const B = BREEDS[k] || BREEDS.golden, key = k + (sleep ? 1 : 0);
  if (sprCache[key]) return sprCache[key];
  const pal = { o: B.o, b: B.b, w: B.w, e: B.e || "#f6a5a5", k: "#1d1d1d", p: "#ff9e9e", n: "#e5707a", f: "#f4b6a8" };
  let r = "";
  SPR.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === ".") return;
    let col = pal[c];
    if (sleep && c === "k") col = y === 5 ? pal.k : pal.b; // 자는 눈
    r += `<rect x="${x}" y="${y}" width="1" height="1" fill="${col}"/>`;
  }));
  return (sprCache[key] = `<svg viewBox="0 0 16 14" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`);
}

/* ===== 유틸 ===== */
const today = () => { const d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); };
const clamp = v => Math.max(0, Math.min(100, v));
function lvl(x) { let l = 1, need = 50; x = Math.floor(x); while (x >= need) { x -= need; l++; need = l * 50; } return { l, cur: x, need }; }
let toastT;
function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("on"), 2200); }

let uid = null, ref = null, S = null, writing = false, pending = false, saveT;

/* ===== 입양 화면 ===== */
let pick = "golden";
$("breeds").innerHTML = Object.entries(BREEDS).map(([k, v]) =>
  `<button type="button" class="breed" data-k="${k}" aria-pressed="${k === pick}"><span class="sp">${spr(k)}</span>${v.n}</button>`).join("");
$("breeds").addEventListener("click", e => {
  const b = e.target.closest(".breed"); if (!b) return;
  pick = b.dataset.k;
  document.querySelectorAll(".breed").forEach(x => x.setAttribute("aria-pressed", x === b));
});
$("adoptForm").addEventListener("submit", e => {
  e.preventDefault();
  const nm = $("nameIn").value.trim().slice(0, 10), ow = $("ownerIn").value.trim().slice(0, 10);
  if (!nm || !ow) return;
  const now = Date.now();
  S = { owner: ow, name: nm, breed: pick, hunger: 80, happy: 80, clean: 90, energy: 100, seeds: 20, exp: 0, born: now, last: now, lastDaily: today(), sleeping: false };
  save(true); startGame(); toast(`${nm}(이)가 집에 왔어! 🌻 씨앗 20개 받았어`);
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

/* ===== 시간 흐름 (최대 48시간치) ===== */
function decay() {
  const now = Date.now(), m = Math.min((now - S.last) / 60000, 60 * 48);
  if (m <= 0) return;
  S.hunger = clamp(S.hunger - m * (S.sleeping ? 0.07 : 0.14));
  S.happy = clamp(S.happy - m * 0.1);
  S.clean = clamp(S.clean - m * 0.07);
  S.energy = clamp(S.energy + m * (S.sleeping ? 1.2 : 0.25));
  S.last = now;
  if (S.sleeping && S.energy >= 100) S.sleeping = false;
}

/* ===== 화면 그리기 ===== */
const BARS = [["hunger", "배부름", "#ffae5c"], ["happy", "행복", "#ff8fa8"], ["clean", "청결", "#7cc6f0"], ["energy", "기운", "#8bd17c"]];
function mood() {
  if (S.sleeping) return "쿨쿨 자는 중 💤";
  const lo = BARS.map(b => [b[0], S[b[0]]]).sort((a, b) => a[1] - b[1])[0];
  if (lo[1] < 25) return { hunger: "배고파… 🥺", happy: "심심해… 놀아줘", clean: "집이 꼬질꼬질해", energy: "너무 피곤해…" }[lo[0]];
  const avg = (S.hunger + S.happy + S.clean) / 3;
  return avg > 80 ? "기분 최고! ✨" : avg > 55 ? "평화로운 하루" : "조금 시무룩해";
}
function render() {
  if (!S) return;
  $("hName").textContent = S.name;
  const L = lvl(S.exp);
  $("hLv").textContent = "Lv." + L.l;
  $("xpBar").style.width = (L.cur / L.need * 100) + "%";
  $("xpTxt").textContent = L.cur + "/" + L.need;
  $("bars").innerHTML = BARS.map(([k, l, c]) =>
    `<div class="bar"><span>${l}</span><span class="t"><i style="width:${S[k]}%;background:${c}"></i></span><b>${Math.round(S[k])}</b></div>`).join("");
  $("seeds").textContent = "🌻 " + S.seeds;
  $("mood").textContent = mood();
  $("hamFlip").innerHTML = spr(S.breed, S.sleeping);
  $("ham").classList.toggle("sleep", S.sleeping);
  $("sleepTxt").textContent = S.sleeping ? "☀️ 깨우기" : "🌙 재우기";
  ["aFeed", "aClean", "aPet", "aWheel"].forEach(id => $(id).disabled = S.sleeping);
  const d = Math.floor((Date.now() - S.born) / 86400000) + 1;
  $("age").textContent = `같이 산 지 ${d}일째 · 누적 경험치 ${Math.floor(S.exp)}`;
  const z = $("zzz");
  if (S.sleeping && !z) { const e = document.createElement("div"); e.id = "zzz"; e.textContent = "Z z z"; $("cage").appendChild(e); }
  if (!S.sleeping && z) z.remove();
  posZ();
}
function posZ() { const z = $("zzz"); if (z) { z.style.left = `calc(${$("ham").style.left || "50%"} + 50px)`; z.style.bottom = "34%"; } }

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
  if (after > before) { S.seeds += after * 5; toast(`🎉 레벨 업! Lv.${after} · 씨앗 ${after * 5}개 보너스`); }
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

/* ===== 행동 ===== */
let petCd = 0, cleanCd = 0;
function pet() {
  if (!S) return;
  if (S.sleeping) { toast("쉿… 자고 있어"); return; }
  if (Date.now() < petCd) return;
  petCd = Date.now() + 600;
  if (S.happy < 100) gain(2);
  S.happy = clamp(S.happy + 8); fx("💗"); render(); save();
}
$("ham").addEventListener("click", pet);
$("aPet").addEventListener("click", pet);
$("aFeed").addEventListener("click", () => {
  if (S.seeds < 3) { toast("씨앗이 부족해! 쳇바퀴로 벌어오자 🎡"); return; }
  if (S.hunger >= 98) { toast("배불러서 더 못 먹어~"); return; }
  S.seeds -= 3; S.hunger = clamp(S.hunger + 30); gain(5); fx("🌻"); fx("냠"); render(); save();
});
$("aClean").addEventListener("click", () => {
  const left = Math.ceil((cleanCd - Date.now()) / 1000);
  if (left > 0) { toast(`${left}초 뒤에 또 청소할 수 있어`); return; }
  cleanCd = Date.now() + 30000;
  if (S.clean < 100) gain(5);
  S.clean = clamp(S.clean + 40); fx("✨"); fx("🫧"); render(); save();
});
$("aSleep").addEventListener("click", () => {
  S.sleeping = !S.sleeping; S.last = Date.now(); render(); save();
  toast(S.sleeping ? "잘 자 🌙" : "좋은 아침 ☀️");
});

/* ===== 쳇바퀴 미니게임 ===== */
let mg = null;
$("aWheel").addEventListener("click", () => {
  if (S.energy < 20) { toast("기운이 없어… 재우고 오자 🌙"); return; }
  walking = false; $("ham").style.left = "9%"; $("wheel").classList.add("spin");
  $("mg").hidden = false; $("mgR").textContent = ""; $("mgBtn").disabled = false;
  mg = { c: 0, end: Date.now() + 10000 };
  $("mgC").textContent = "0회"; $("mgBtn").focus();
  mg.iv = setInterval(() => {
    const l = Math.max(0, mg.end - Date.now());
    $("mgT").textContent = (l / 1000).toFixed(1);
    if (l <= 0) endMg();
  }, 100);
});
$("mgBtn").addEventListener("click", () => { if (!mg) return; mg.c++; $("mgC").textContent = mg.c + "회"; });
function endMg() {
  clearInterval(mg.iv);
  const c = mg.c; mg = null;
  $("mgBtn").disabled = true; $("wheel").classList.remove("spin");
  const seeds = Math.floor(c / 3), xp = Math.floor(c / 2);
  S.seeds += seeds; gain(xp);
  S.energy = clamp(S.energy - 20); S.hunger = clamp(S.hunger - 8); S.happy = clamp(S.happy + 10);
  $("mgR").textContent = `${c}번 굴렸어! 🌻 +${seeds} · 경험치 +${xp}`;
  render(); save(true);
  setTimeout(() => { $("mg").hidden = true; walking = true; }, 1800);
}

/* ===== 랭킹 ===== */
let rows = [];
function drawRank() {
  const list = rows.map(r => r.id === uid && S ? { id: r.id, d: S } : r)
    .sort((a, b) => (b.d.exp || 0) - (a.d.exp || 0));
  $("rankList").innerHTML = list.length ? list.map((r, i) => {
    const d = r.d, L = lvl(d.exp || 0), bk = BREEDS[d.breed] ? d.breed : "golden";
    return `<li class="${r.id === uid ? "me" : ""}"><span class="n">${i + 1}</span><span>${spr(bk, !!d.sleeping)}</span>
      <span><div class="nm">${esc(d.name)}${r.id === uid ? " (나)" : ""}</div><div class="ow">${esc(d.owner || "친구")}의 햄찌 · ${esc(BREEDS[bk].n)}</div></span>
      <span class="sc">Lv.${L.l}<small>${Math.floor(d.exp || 0)} XP</small></span></li>`;
  }).join("") : `<li><span></span><span></span><span class="ow">아직 아무도 없어. 첫 햄찌가 되어줘!</span><span></span></li>`;
}

/* ===== 게임 시작 ===== */
function startGame() {
  $("adopt").hidden = true; $("game").hidden = false; $("rank").hidden = false; $("seeds").hidden = false;
  decay();
  if (S.lastDaily !== today()) { S.lastDaily = today(); S.seeds += 10; setTimeout(() => toast("🌞 오늘의 출석 보상! 씨앗 +10"), 400); }
  render(); save(true); drawRank();
  setInterval(() => { decay(); render(); }, 30000);
  setInterval(() => save(), 300000);
  const h = new Date().getHours();
  document.body.classList.toggle("night", h >= 22 || h < 6);
}

/* ===== 부팅: 익명 로그인 → 내 햄찌 불러오기 ===== */
const bootTimer = setTimeout(() => { if (!uid) $("status").textContent = "연결이 느려… 새로고침해줘"; }, 10000);
onAuthStateChanged(auth, async user => {
  if (!user) return;
  clearTimeout(bootTimer);
  uid = user.uid;
  ref = doc(db, "hamsters", uid);
  $("status").textContent = "랭킹 연결됨";
  onSnapshot(collection(db, "hamsters"),
    q => { rows = q.docs.map(d => ({ id: d.id, d: d.data() })); drawRank(); },
    e => console.error(e));
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) { S = { ...snap.data() }; startGame(); }
    else $("adopt").hidden = false;
  } catch (e) {
    console.error(e);
    $("status").textContent = "불러오기 실패 (Firestore 규칙/설정 확인)";
  }
});
signInAnonymously(auth).catch(e => {
  console.error(e);
  $("status").textContent = "로그인 실패 (익명 로그인 켰는지 확인)";
});
