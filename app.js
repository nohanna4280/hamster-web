import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, signInWithCredential } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, documentId, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, collection, onSnapshot, query, where, orderBy, limit, writeBatch, serverTimestamp, getCountFromServer, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { initializeAppCheck, ReCaptchaV3Provider, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";
import * as CFG from "./firebase-config.js";
import { wipeAccount } from "./account.js";
var capPh = null, capWx = null;   // v59-10 📸 캡처 모드 (맨 위에 둬야 시계가 먼저 불려도 OK)
// 모바일 로그인 오류(missing initial state) 해결:
// 배포 사이트에서는 authDomain 을 내 사이트 주소로 → v54: Firebase Hosting(hamzzi-pet.web.app)이 /__/auth/ 를 기본으로 처리 (예전 Vercel 은 vercel.json 이 넘겨줌)
const firebaseConfig = { ...CFG.firebaseConfig };
if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) firebaseConfig.authDomain = location.host;
const DEV_EMAILS = (CFG.devEmails || []).map(e => String(e).toLowerCase());
// v53 📱 플레이 스토어 앱(TWA)으로 실행 중인지: 앱은 start_url 에 ?app=1 · 처음 열 때 referrer 가 android-app:// · 홈 화면 앱(standalone)
// v55 📱 플레이 스토어 앱(Capacitor 네이티브 껍데기) 안에서 실행 중인지
const CAP = window.Capacitor, IS_NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform());
const capPlugin = n => (IS_NATIVE && CAP.Plugins && CAP.Plugins[n]) || null;
const IN_APP = (() => {
  if (IS_NATIVE) return true;
  try {
    if (document.referrer.startsWith("android-app://") || new URLSearchParams(location.search).get("app") === "1") sessionStorage.setItem("inApp", "1");
    return sessionStorage.getItem("inApp") === "1" || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  } catch (e) { return false; }
})();
const IN_TWA = (() => { try { if (document.referrer.startsWith("android-app://")) sessionStorage.setItem("inTwa", "1"); return sessionStorage.getItem("inTwa") === "1"; } catch (e) { return false; } })();
document.documentElement.classList.toggle("inApp", IN_APP);
const setHint = () => IN_APP ? "휴대폰 설정 → 애플리케이션 → 햄찌 키우기 → 알림에서" : "브라우저 설정에서";

const fbApp = initializeApp(firebaseConfig);
// v39 🛡 App Check: firebase-config.js 에 appCheckKey 를 넣으면 켜져 (우리 사이트에서 온 요청만 DB 사용)
if (CFG.appCheckKey) {
  try { initializeAppCheck(fbApp, { provider: CFG.appCheckType === "enterprise" ? new ReCaptchaEnterpriseProvider(CFG.appCheckKey) : new ReCaptchaV3Provider(CFG.appCheckKey), isTokenAutoRefreshEnabled: true }); }
  catch (e) { console.error("App Check", e); }
}
window.__hzStarted = true; window.__bootStep = "module";                                // v39: 오프라인 첫 화면 판단용
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);

const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* =========================================================
   v37 🛡 출시 준비: 금지어 · 차단 · 신고 · 약관 동의 · 계정 삭제 · 뒤로가기
   ========================================================= */
let wiping = false, banned = false, pendingAgree = null;
const TERMS_V = 3;   // v57-24: 실명·생년월일(운영자만 봄) 동의 → 기존 이용자도 한 번 더 동의
// "새끼(아기 동물)·시바견·보지 마·자지 마·걸레질"처럼 게임에서 평범하게 쓰는 말은 안 걸리게 골랐어
const BAD_WORDS = ["씨발", "시발", "씨바", "ㅅㅂ", "ㅆㅂ", "병신", "븅신", "ㅂㅅ", "개새끼", "개새기", "이새끼", "저새끼", "니새끼", "새끼야", "ㅅㄲ", "좆", "존나", "졸라", "ㅈㄴ", "지랄", "ㅈㄹ", "미친놈", "미친년", "미친새", "닥쳐", "꺼져", "엿먹", "느금", "니애미", "니애비", "엠창", "창녀", "걸레년", "섹스", "야동", "fuck", "shit", "bitch"];
const reEsc = c => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BAD_RE = new RegExp(BAD_WORDS.map(w => [...w.replace(/\s/g, "")].map(reEsc).join("[\\s\\d._~*-]*")).join("|"), "gi");
const hasBad = t => { BAD_RE.lastIndex = 0; return BAD_RE.test(t || ""); };
const clean = t => String(t ?? "").replace(BAD_RE, m => "♡".repeat(Math.min(4, [...m.replace(/\s/g, "")].length)));
const isBlocked = id => !!id && !!S?.blocked?.some(b => b.id === id);

/* 🚨 신고 · 🚫 차단 메뉴 (광장 수다 · 친구 집 · 한마디) */
const REPORT_WHY = { abuse: "욕설·비하", bully: "괴롭힘·위협", sexual: "성적인 내용", privacy: "개인정보 노출", spam: "도배·광고", name: "부적절한 이름", cheat: "부정 이용(치트)", etc: "기타" };
function openUserMenu(t, mode = "menu") {
  if (!S || !t?.id || t.id === uid) return;
  const head = `<div class="umHead"><span class="art">${spr(t.breed || "golden")}</span><div><b>${esc(t.owner || "친구")}네 ${esc(t.name || "")}</b>${t.text ? `<small>“${esc(clean(t.text))}”</small>` : ""}</div></div>`;
  const dev = isDev();
  if (mode === "menu") {
    const frState = isFriend(t.id) ? "friend" : freqOut.some(r => r.to === t.id) ? "sent" : "none";
    openModal("👤 " + (t.owner || "친구") + "네", `${head}<div class="umQuick"><button class="go" id="umVisit">🏠 놀러가기</button><button class="${frState === "none" ? "go" : "ghost"}" id="umFr" ${frState === "none" ? "" : "disabled"}>${frState === "friend" ? "👫 친구" : frState === "sent" ? "⏳ 신청함" : "👫 친구 신청"}</button></div><div class="umBtns">
      <button class="ghost" id="umRep">🚨 신고하기<small>운영자가 확인하고 조치해요</small></button>
      <button class="ghost" id="umBlk">${isBlocked(t.id) ? "✅ 차단 풀기" : "🚫 차단하기"}<small>이 사람의 수다·한마디·모습이 보이지 않아요</small></button>
      ${dev && t.msgId ? `<button class="ghost danger" id="umDel">🗑 (운영자) 이 글 삭제</button>` : ""}
      ${dev ? `<button class="ghost danger" id="umBan">⛔ (운영자) 채팅·한마디 제한 / 해제</button>` : ""}</div>`);
    $("umVisit").onclick = () => openVisit(t.id, plazaOn);
    $("umFr").onclick = async () => { const b = $("umFr"); b.disabled = true; b.textContent = "⏳ 보내는 중…"; const ok = await sendFriendReqTo(t.id); if ($("umFr")) { b.textContent = ok ? (isFriend(t.id) ? "👫 친구" : "⏳ 신청함") : "👫 친구 신청"; if (!ok) b.disabled = false; } };
    $("umRep").onclick = () => openUserMenu(t, "report");
    $("umBlk").onclick = () => openUserMenu(t, "block");
    if ($("umDel")) $("umDel").onclick = async () => { try { await deleteDoc(doc(db, "plaza", t.msgId)); toast("🗑 글 삭제됨"); closeModal(); } catch (e) { console.error(e); toast("삭제 실패 (규칙 게시 확인)"); } };
    if ($("umBan")) $("umBan").onclick = () => toggleBan(t.id, t.owner);
    return;
  }
  if (mode === "block") {
    if (isBlocked(t.id)) { S.blocked = S.blocked.filter(b => b.id !== t.id); save(true); toast("✅ 차단을 풀었어요"); closeModal(); refreshBlocked(); return; }
    openModal("🚫 차단할까요?", `${head}<p class="mnote">차단하면 이 사람의 광장 수다·한마디·방문이 보이지 않고, 랭킹·광장·도시에서도 보이지 않아요. 친구였다면 친구에서도 빠져요. 상대방에게는 차단했다고 알리지 않아요. ⚙️ 설정 → 차단 목록에서 언제든 풀 수 있어요.</p>
      <div class="mrow"><button class="ghost" id="bkNo">취소</button><button class="go" id="bkGo">🚫 차단하기</button></div>`);
    $("bkNo").onclick = closeModal;
    $("bkGo").onclick = () => {
      S.blocked = [...(S.blocked || []).filter(b => b.id !== t.id), { id: t.id, owner: String(t.owner || "").slice(0, 10), name: String(t.name || "").slice(0, 10), t: Date.now() }].slice(-200);
      if (isFriend(t.id)) removeFriend(t.id, t.owner, true);   // v40: 차단하면 친구도 끊기
      save(true); toast("🚫 차단했어요"); closeModal(); refreshBlocked();
    };
    return;
  }
  // report
  openModal("🚨 신고하기", `${head}<p class="mnote">어떤 문제가 있었나요? 신고한 사람은 상대에게 알려지지 않아요.</p>
    <div class="repWhy" id="repWhy">${Object.entries(REPORT_WHY).map(([k, n]) => `<button data-w="${k}">${n}</button>`).join("")}</div>
    <textarea id="repMemo" maxlength="100" placeholder="(선택) 자세한 내용을 적어 주세요 · 100자까지"></textarea>
    <label class="repBlk"><input type="checkbox" id="repAlso" checked> 앞으로 이 사람의 글과 모습을 보지 않을래요 (차단)</label>
    <div class="mrow"><button class="ghost" id="repNo">취소</button><button class="go" id="repGo" disabled>🚨 신고 보내기</button></div>`);
  let why = null;
  $("repWhy").onclick = e => { const b = e.target.closest("[data-w]"); if (!b) return; why = b.dataset.w; $("repWhy").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); $("repGo").disabled = false; };
  $("repNo").onclick = closeModal;
  $("repGo").onclick = async () => {
    $("repGo").disabled = true;
    try {
      await addDoc(collection(db, "reports"), { from: uid, fromOwner: String(S.owner || "").slice(0, 10), target: t.id, targetOwner: String(t.owner || "").slice(0, 10), targetName: String(t.name || "").slice(0, 10),
        kind: t.kind || "user", text: String(t.text || "").slice(0, 100), msgId: t.msgId || "", why, memo: ($("repMemo").value || "").trim().slice(0, 100), t: Date.now(), status: "open" });
      if ($("repAlso").checked && !isBlocked(t.id)) { S.blocked = [...(S.blocked || []), { id: t.id, owner: String(t.owner || "").slice(0, 10), name: String(t.name || "").slice(0, 10), t: Date.now() }]; if (isFriend(t.id)) removeFriend(t.id, t.owner, true); save(true); refreshBlocked(); }
      toast("🚨 신고가 접수됐어요. 운영자가 확인할게요, 고마워요!"); closeModal();
    } catch (e) { console.error(e); toast("신고를 보내지 못했어요. 잠시 후 다시 해 주세요 (계속 안 되면 📮 우체국 → 🙋 문의 게시판으로)"); $("repGo").disabled = false; }
  };
}
function refreshBlocked() {
  rows = rows.filter(r => !isBlocked(r.id));
  plazaMsgs = plazaMsgs.filter(m => !isBlocked(m.uid));
  drawRank(); if (plazaOn) { plazaSync(); paintPlazaLog(); } if (cityOn) paintCityFriends();
  if (visitId && isBlocked(visitId)) visitId = null;
  if (!lowData || plazaOn || cityOn) pollRows();          // 차단 풀면 다시 보이게
}
function openBlockList() {
  const L = S?.blocked || [];
  openModal("🚫 차단 목록", L.length ? `<ul class="blkList">${L.map(b => `<li><span><b>${esc(b.owner || "친구")}네 ${esc(b.name || "")}</b><small>${new Date(b.t).toLocaleDateString("ko-KR")} 차단</small></span><button class="ghost" data-ub="${esc(b.id)}">차단 풀기</button></li>`).join("")}</ul>`
    : `<p class="mnote">차단한 사람이 없어요.</p>`);
  $("mBody").querySelectorAll("[data-ub]").forEach(b => b.onclick = () => { S.blocked = (S.blocked || []).filter(x => x.id !== b.dataset.ub); save(true); refreshBlocked(); toast("✅ 차단을 풀었어요"); openBlockList(); });
}
const gbRep = (from, t) => from && from !== uid ? `<button class="gbRep" data-gbf="${esc(from)}" data-gbt="${t}" aria-label="신고·차단">⋯</button>` : "";
function bindGbRep() {
  $("mBody").querySelectorAll("[data-gbf]").forEach(b => b.onclick = () => {
    const g = (S.guestbook || []).find(x => x.from === b.dataset.gbf && String(x.t) === b.dataset.gbt) || {};
    openUserMenu({ id: b.dataset.gbf, owner: g.owner, name: g.name, breed: g.breed, kind: "note", text: g.msg });
  });
}
async function toggleBan(id, owner) {
  try {
    const r = doc(db, "bans", id), x = await getDoc(r);
    if (x.exists()) { await deleteDoc(r); toast(`✅ ${owner || "친구"}네 제한 해제`); }
    else { await setDoc(r, { t: Date.now(), owner: String(owner || "").slice(0, 10) }); toast(`⛔ ${owner || "친구"}네 채팅·한마디 제한`); }
  } catch (e) { console.error(e); toast("실패 (규칙 게시 확인)"); }
}
/* 운영자: 🚨 신고 관리 */
async function openReports() {
  openModal("🚨 신고 관리", `<p class="mnote">불러오는 중…</p>`);
  try {
    const q = await getDocs(query(collection(db, "reports"), orderBy("t", "desc"), limit(100)));
    const L = q.docs.map(d => ({ id: d.id, v: d.data() }));
    const ids = [...new Set(L.map(x => x.v.target))], bans = new Set();
    await Promise.all(ids.map(i => getDoc(doc(db, "bans", i)).then(b => b.exists() && bans.add(i)).catch(() => { })));
    const open = L.filter(x => x.v.status === "open").length;
    $("mBody").innerHTML = `<p class="mnote">처리 안 한 신고 <b>${open}</b>건 · 최근 100건 · 신고는 처리 후 1년 안에 지워줘</p>` + (L.length ? `<ul class="repList">${L.map(({ id, v }) => `<li class="${v.status === "open" ? "open" : ""}">
      <div><b>${REPORT_WHY[v.why] || v.why}</b> · ${({ chat: "💬 광장 수다", note: "📮 한마디", user: "🏠 사용자" })[v.kind] || v.kind} <small>${new Date(v.t).toLocaleString("ko-KR")}</small></div>
      <div>🎯 <b>${esc(v.targetOwner)}네 ${esc(v.targetName)}</b> ${bans.has(v.target) ? `<em class="banTag">⛔ 제한 중</em>` : ""} <small>← ${esc(v.fromOwner)}네가 신고</small></div>
      ${v.text ? `<div class="repTx">“${esc(v.text)}”</div>` : ""}${v.memo ? `<div class="repTx">📝 ${esc(v.memo)}</div>` : ""}
      <div class="repAct">${v.msgId ? `<button data-rd="${esc(v.msgId)}">🗑 글 삭제</button>` : ""}<button data-who="${esc(v.target)}">🔎 누구야</button><button data-rb="${esc(v.target)}" data-ro="${esc(v.targetOwner)}">${bans.has(v.target) ? "✅ 제한 해제" : "⛔ 제한"}</button>${v.status === "open" ? `<button data-rs="${id}">✔ 처리 완료</button>` : `<span class="done">✔ 처리됨</span>`}<button data-rx="${id}">신고 지우기</button></div></li>`).join("")}</ul>` : `<p class="mnote">신고가 없어 🎉</p>`);
    const act = async (fn, msg) => { try { await fn(); toast(msg); openReports(); } catch (e) { console.error(e); toast("실패 (규칙 게시 확인)"); } };
    $("mBody").querySelectorAll("[data-rd]").forEach(b => b.onclick = () => act(() => deleteDoc(doc(db, "plaza", b.dataset.rd)), "🗑 글 삭제됨"));
    $("mBody").querySelectorAll("[data-rb]").forEach(b => b.onclick = async () => { await toggleBan(b.dataset.rb, b.dataset.ro); openReports(); });
    $("mBody").querySelectorAll("[data-rs]").forEach(b => b.onclick = () => act(() => updateDoc(doc(db, "reports", b.dataset.rs), { status: "done", doneAt: Date.now() }), "✔ 처리 완료"));
    $("mBody").querySelectorAll("[data-rx]").forEach(b => b.onclick = () => act(() => deleteDoc(doc(db, "reports", b.dataset.rx)), "신고 지움"));
  } catch (e) { console.error(e); $("mBody").innerHTML = `<p class="mnote">못 불러왔어… (Firestore 규칙 게시 확인)</p>`; }
}

/* 📄 약관 · 개인정보 · 만 14세 동의 (처음 한 번) */
function agreeGate() {
  let ok = false;
  try { ok = (S?.agree?.v || 0) >= TERMS_V || +localStorage.getItem("agree_" + uid) >= TERMS_V; } catch (e) { }
  if (ok) { if (S && !S.agree) S.agree = { v: TERMS_V, t: Date.now() }; return Promise.resolve(); }
  return new Promise(res => {
    const el = document.createElement("div"); el.className = "agreeGate"; el.id = "agreeGate";
    el.innerHTML = `<div class="agBox"><h2>🐹 시작하기 전에</h2><p>햄찌 키우기는 여러 사람이 함께하는 게임이라, 아래 내용에 동의해 주셔야 시작할 수 있어요.</p>
      <label class="agAll"><input type="checkbox" id="agAll"> <b>모두 동의합니다</b></label>
      <label><input type="checkbox" class="agC"> [필수] <a href="/terms.html" target="_blank" rel="noopener">이용약관 · 운영정책</a> 동의</label>
      <label><input type="checkbox" class="agC"> [필수] <a href="/privacy.html" target="_blank" rel="noopener">개인정보 수집·이용</a> 동의</label>
      <label><input type="checkbox" class="agC"> <span>[필수] <b>실명 · 생년월일</b>을 적는 것에 동의합니다<small class="agSub">🔒 운영자만 봐요 · 친구들한테는 별명만 보여요 · 만 14세 확인 · 🎂 생일 선물 · 규칙 위반 확인에 써요</small></span></label>
      <label><input type="checkbox" class="agC"> [필수] 만 14세 이상입니다</label>
      <p class="agNote">욕설·괴롭힘·데이터 조작, 남의 실명·연락처 같은 개인정보 올리기는 금지예요. 규칙을 어기면 운영자가 로그인 정보로 누구인지 확인하고 제한할 수 있어요. 불편한 사람은 🚨 신고·🚫 차단할 수 있어요.</p>
      <div class="mrow"><button class="ghost" id="agNo">동의하지 않음</button><button class="go" id="agGo" disabled>시작하기</button></div></div>`;
    document.body.appendChild(el);
    const cs = [...el.querySelectorAll(".agC")], sync = () => { const all = cs.every(c => c.checked); $("agAll").checked = all; $("agGo").disabled = !all; };
    cs.forEach(c => c.onchange = sync);
    $("agAll").onchange = () => { cs.forEach(c => c.checked = $("agAll").checked); sync(); };
    $("agNo").onclick = async () => { el.querySelector(".agBox").innerHTML = `<h2>🐹 알겠어요</h2><p>동의하지 않으면 게임을 이용할 수 없어요. 만 14세 미만이라면 조금 더 큰 뒤에 다시 만나요!</p><div class="mrow"><button class="go" id="agBack">처음으로</button></div>`; $("agBack").onclick = async () => { await signOut(auth); location.reload(); }; };
    $("agGo").onclick = () => {
      pendingAgree = { v: TERMS_V, t: Date.now() };
      try { localStorage.setItem("agree_" + uid, String(TERMS_V)); } catch (e) { }
      if (S) { S.agree = pendingAgree; }
      el.remove(); res();
    };
  });
}

/* 🗑 계정·데이터 삭제 (Google Play 요구사항 · 웹은 /delete.html) */
function openDeleteAccount() {
  openModal("🗑 계정·데이터 삭제", `<div class="delBox"><p><b>지워지는 것:</b> 내 아이(둘째·아기 포함), 레벨·씨앗·가구·도감 등 모든 기록과 백업, 내 광장 수다·문의, 받은 한마디·방문·좋아요·선물함, 로그인 계정</p>
    <p><b>남는 것:</b> 친구 방에 남긴 한마디·방문 기록 · 신고 기록(최대 1년)</p>
    <p class="delWarn">⚠️ 지우면 되돌릴 수 없어요. 운영자도 복원할 수 없어요.</p>
    <p>정말 지우려면 아래 칸에 <b>삭제</b>라고 적어 주세요</p><input id="delIn" maxlength="4" placeholder="삭제" autocomplete="off">
    <p class="mnote" id="delMsg">삭제하기 전에 본인 확인을 위해 구글 로그인 창이 한 번 더 떠요</p>
    <div class="mrow"><button class="ghost" id="delNo">취소</button><button class="go danger" id="delGo" disabled>영구 삭제</button></div></div>`);
  $("delIn").oninput = () => $("delGo").disabled = $("delIn").value.trim() !== "삭제";
  $("delNo").onclick = () => openSettings();
  $("delGo").onclick = async () => {
    $("delGo").disabled = true; $("delNo").disabled = true;
    wiping = true; clearTimeout(saveT);
    try {
      await wipeAccount(db, auth, m => { if ($("delMsg")) $("delMsg").textContent = "⏳ " + m; });
      try { localStorage.removeItem("agree_" + uid); } catch (e) { }
      $("mBody").innerHTML = `<div class="delBox"><h4>✅ 삭제가 끝났어요</h4><p>그동안 함께해 주셔서 고마워요 🐹💛</p></div>`;
      setTimeout(() => location.reload(), 2500);
    } catch (e) {
      console.error(e); wiping = false;
      if ($("delMsg")) $("delMsg").textContent = e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request" ? "본인 확인 창을 닫아서 멈췄어요. 다시 눌러 주세요" : e.message === "wrong-account" ? "지금 로그인한 계정으로 확인해 주세요" : `삭제하지 못했어요 (${e.code || e.message}) · 계속 안 되면 개인정보처리방침에 있는 이메일로 요청해 주세요`;
      $("delGo").disabled = false; $("delNo").disabled = false;
    }
  };
}

/* =========================================================
   v38 👫 친구 코드 · 🌍 공개 요약(pub) · 📍 채널
   - 내 전체 데이터(hamsters)는 나랑 운영자만 읽어
   - 친구·광장 사람들은 공개 요약(pub/{uid})만 봐
   - 광장·도시·낚시터는 채널마다 30명
   ========================================================= */
const FRIEND_MAX = 100, CH_MAX = 30;
const OG_CUT = new Date("2026-12-11T00:00:00+09:00").getTime();   // v40: v38 배포일(12/11) 전에 입양한 원래 친구들만 서로 자동 친구 (새로 가입한 사람은 X)
const OG_END = new Date("2027-01-31T00:00:00+09:00").getTime();   // 자동 친구 맺기는 이때까지만 (늦게 업데이트한 친구도 잡히게)
const PUB_DROP = ["bag", "inv", "invUp", "bait", "baitOn", "baitN", "attend20", "cupChamp", "tRich", "tBadge", "vr", "vrOpen", "vrHi", "rainW", "trHint2", "trHint", "svT", "who", "bdGot", "mail", "opc", "ttlSeen", "gbSent", "cst", "bugD", "bugMs", "bugBag", "bugCupGot", "log", "guestbook", "blocked", "visited", "friends", "ogSeen", "agree", "rev", "dev", "sst", "code", "req", "watered", "ctJoined", "roomSlots", "colOwned", "notiSeen"];
let lastPubJ = "", devRows = [], topRows = [], topAt = 0, rScope = "friend";
let friendRows = new Map(), chRows = new Map(), friendUnsubs = [], friendKey = "", chUnsub = null, chCur = 0, chBusy = false, chScan = null;
let freqIn = [], freqOut = [], freqUnsubs = [], mineUnsub = null, socialOn = false, freqInit = false;
// v45-5: 계정(처음 입양) 시각 = 첫째·둘째 중 더 먼저 온 아이 · 둘째로 바꿔 보면 S.born 이 둘째 날짜가 돼서
//        운영자 계정이 '새 가입자'로 잘못 판단 → 원래 친구들이 친구 목록에서 빠지던 버그
const acctBorn = d => { const a = [d?.born, d?.pet2?.born].filter(x => typeof x === "number" && x > 0); return a.length ? Math.min(...a) : 0; };
function pubOf(d) {
  const o = {}; for (const [k, v] of Object.entries(d)) if (!PUB_DROP.includes(k)) o[k] = v;
  o.og = acctBorn(d) < OG_CUT; o.ch = d.ch || 0;
  return o;
}
const hrKey = off => { const d = new Date(Date.now() + off * 3600e3); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}${String(d.getHours()).padStart(2, "0")}`; };
const isFriend = id => !!S?.friends?.includes(id);

function rebuildRows() {
  const m = new Map();
  for (const [id, d] of friendRows) m.set(id, d);
  for (const [id, d] of chRows) m.set(id, d);
  if (S && uid) m.set(uid, S);
  rows = [...m].map(([id, d]) => ({ id, d })).filter(r => !isBlocked(r.id)); rowsAt = Date.now();
  drawRank(); if (plazaOn) plazaSync(); if (cityOn) paintCityFriends(); paintRankAge(); paintChChip(); cupLive();
  if ($("frBox")) { const sig = frSig(); if (sig !== frSigLast && !$("frIn")?.matches(":focus") && !$("frSend")?.disabled) paintFriends(); }   // v40: 친구 목록이 실제로 바뀔 때만 다시 그리기
}
let frSigLast = "";
const frSig = () => friendIds().map(id => { const d = friendRows.get(id); return id + ":" + (d ? (d.name || "") + (Date.now() - (d.seen || 0) < PLAZA_ON_MS ? "on" + (d.ch || 0) : "off") : "-"); }).join("|") + "#" + freqIn.map(r => r.id).join(",") + "#" + freqOut.map(r => r.id).join(",");
function chunks(a, n = 30) { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }
// v45-2: 친구 id 는 글자·숫자만 (이상한 값이 하나 섞이면 친구 불러오기 전체가 멈추던 것)
const okUid = i => typeof i === "string" && /^[A-Za-z0-9]{6,64}$/.test(i);
function friendIds() { return [...new Set((S?.friends || []).filter(i => okUid(i) && i !== uid))].slice(0, FRIEND_MAX); }
// v45: 친구 목록이 가끔 1명만 뜨던 것 → 캐시에서 먼저 온 일부 결과(fromCache)로는 지우지 않고 더하기만, 서버 결과가 오면 정리
function applyPub(q, ids) {
  if (!q.metadata?.fromCache) for (const id of ids) friendRows.delete(id);
  q.docs.forEach(d => friendRows.set(d.id, d.data())); rebuildRows();
}
function subFriends(force) {
  const ids = friendIds(), live = wantLive(), key = ids.join(",") + (live ? "|L" : "|P");
  if (!force && key === friendKey) return; friendKey = key;
  friendUnsubs.forEach(f => f && f()); friendUnsubs = [];
  for (const id of [...friendRows.keys()]) if (!ids.includes(id)) friendRows.delete(id);
  if (!ids.length) { rebuildRows(); return; }
  if (live) for (const c of chunks(ids)) {
    try { friendUnsubs.push(onSnapshot(query(collection(db, "pub"), where(documentId(), "in", c)), q => applyPub(q, c), e => { console.error(e); pollChunk(c); })); }   // v45: 실시간이 끊기면 한 번 직접 받아오기
    catch (e) { console.error(e); pollChunk(c); }                 // v45-2: 구독 자체가 안 되면 한 명씩
  }
  else pollFriends();
}
setInterval(() => { if (S && uid && document.visibilityState === "visible" && friendIds().some(id => !friendRows.has(id))) pollFriends(); }, 120000);   // v45: 빠진 친구 자동으로 채우기
async function pollChunk(c) {                         // v45: 묶음 하나가 실패하면 한 명씩 받아오기 (한 명 때문에 다 안 뜨는 것 방지)
  try { applyPub(await getDocs(query(collection(db, "pub"), where(documentId(), "in", c))), c); return; } catch (e) { console.error(e); }
  for (const id of c) { try { const d = await getDoc(doc(db, "pub", id)); if (d.exists()) friendRows.set(id, d.data()); } catch (e) { console.error(id, e); } }
  rebuildRows();
}
async function pollFriends() {
  for (const c of chunks(friendIds())) await pollChunk(c);   // v45-2: 묶음 하나가 실패해도 나머지는 받기
  if (!friendIds().length) rebuildRows();
}
// 다른 기기·탭에서 더 최신으로 저장했는지 (내 문서 1개만 듣기)
function listenMine() {
  if (mineUnsub || !ref) return;
  mineUnsub = onSnapshot(ref, snap => { const d = snap.data(); if (S && d && (d.rev || 0) > lastRev && d.dev !== DEV_ID) adoptRemote(d); }, e => console.error(e));
}
async function initSocial() {
  if (socialOn || !S || !uid) return; socialOn = true;
  // v45-2: 앞 단계 하나가 실패해도 친구 목록(syncRowsMode)은 꼭 시작
  const step = async (n, f) => { try { await f(); } catch (e) { console.error("social:" + n, e); } };
  await step("mine", listenMine);
  await step("code", ensureCode);
  await step("og", ogMigrate);
  await step("freq", listenFreq);
  await step("invite", async () => { await inviteJoin(); inviteLvCheck(); });      // v41 친구 초대
  const bad = (S.friends || []).filter(i => !okUid(i));
  if (bad.length) { console.warn("이상한 친구 id 정리", bad); S.friends = (S.friends || []).filter(okUid); }
  await step("rows", syncRowsMode);
  save(true);                                         // 공개 요약(pub) 처음 만들기
}
/* 🔑 친구 코드 */
const CODE_CH = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
async function ensureCode() {
  if (S.code) return;
  for (let i = 0; i < 6; i++) {
    const c = Array.from({ length: 6 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join("");
    try { await setDoc(doc(db, "codes", c), { uid, t: Date.now() }); S.code = c; save(true); if ($("evBox")) paintEvents(); if ($("frBox")) paintFriends(); return; } catch (e) { /* 이미 있는 코드면 다시 */ }
  }
}
const fmtCode = c => c || "…";   // v42: 친구 코드는 - 없이 6자리
let frMsg = "";                                         // v42: 친구 창 안에 결과 표시 (토스트만으론 잘 안 보여서)
const frSay = t => { frMsg = t; if ($("frMsg")) $("frMsg").textContent = t; };
/* 원래 친구들 자동 친구 (v38 이전 입양) */
async function ogMigrate() {
  if (Date.now() > OG_END) return;
  // v40: 새로 가입했는데 원래 친구들이 자동으로 들어온 경우 되돌리기
  if (!(acctBorn(S) < OG_CUT)) {
    if (S.ogSeen?.length) { const og = new Set(S.ogSeen); S.friends = (S.friends || []).filter(id => !og.has(id)); S.ogSeen = []; save(true); }
    return;
  }
  try {
    const q = await getDocs(query(collection(db, "pub"), where("og", "==", true)));
    const ogNow = new Set(q.docs.map(d => d.id));
    // v40: 예전에 자동으로 들어왔는데 이제 원래 친구가 아닌 사람(새 가입자)은 빼기
    const wrong = (S.ogSeen || []).filter(id => !ogNow.has(id) && isFriend(id));
    if (wrong.length) { S.friends = S.friends.filter(id => !wrong.includes(id)); S.ogSeen = S.ogSeen.filter(id => !wrong.includes(id)); }
    const seen = new Set(S.ogSeen || []), add = [];
    q.docs.forEach(d => { if (d.id !== uid && !seen.has(d.id)) { seen.add(d.id); if (!isBlocked(d.id) && !isFriend(d.id)) add.push(d.id); } });
    S.ogSeen = [...seen];
    if (add.length) { S.friends = [...new Set([...(S.friends || []), ...add])].slice(0, FRIEND_MAX); toast(`👫 원래 친구 ${add.length}명이 친구 목록에 들어왔어!`); }
    save(true);
  } catch (e) { console.error(e); }
}
/* 📨 친구 신청 (freq/{받는uid}_{보낸uid}) */
function listenFreq() {
  if (freqUnsubs.length) return;
  freqUnsubs.push(onSnapshot(query(collection(db, "freq"), where("to", "==", uid)), q => {
    const before = new Set(freqIn.map(r => r.id)), first = !freqInit; freqInit = true;
    freqIn = [];
    for (const d of q.docs) {
      const v = d.data();
      if (v.st === "bye") { if (isFriend(v.from)) { S.friends = S.friends.filter(x => x !== v.from); save(true); subFriends(); } deleteDoc(d.ref).catch(() => { }); continue; }
      if (v.st === "ask") { if (isBlocked(v.from)) { deleteDoc(d.ref).catch(() => { }); continue; } if (isFriend(v.from) || (v.inv && invList.some(i => i.invitee === v.from))) { if (!isFriend(v.from)) { S.friends = [...(S.friends || []), v.from].slice(0, FRIEND_MAX); save(true); subFriends(); } updateDoc(d.ref, { st: "ok" }).catch(() => { }); continue; } freqIn.push({ id: d.id, ...v }); }
    }
    paintFriendBadge(); if ($("frBox")) paintFriends();
    // v40: 새 친구 신청 알림 (처음 켤 땐 몇 개 와 있는지만)
    const fresh = freqIn.filter(r => !before.has(r.id));
    if (first) { if (freqIn.length) setTimeout(() => toast(`👫 받은 친구 신청 ${freqIn.length}개 · 랭킹 옆 👫 친구 버튼에서 확인해`), 2500); }
    else for (const r of fresh) { toast(`👫 ${r.owner}네 ${r.name}가 친구 신청을 보냈어!`); notify("👫 친구 신청이 왔어!", `${r.owner}네 ${r.name}`, "freq"); }
  }, e => console.error(e)));
  freqUnsubs.push(onSnapshot(query(collection(db, "freq"), where("from", "==", uid)), q => {
    freqOut = [];
    for (const d of q.docs) {
      const v = d.data();
      if (v.st === "ok") {
        if (!isFriend(v.to)) { S.friends = [...(S.friends || []), v.to].slice(0, FRIEND_MAX); save(true); subFriends(); toast(`👫 ${v.toOwner || "친구"}네가 친구 신청을 받아줬어!`); frSay(`👫 ${v.toOwner || "친구"}네랑 친구가 됐어!`); notify("👫 친구가 됐어!", `${v.toOwner || "친구"}네가 신청을 받아줬어`, "frok"); }
        deleteDoc(d.ref).catch(() => { }); continue;
      }
      if (v.st === "ask") freqOut.push({ id: d.id, ...v });
    }
    if ($("frBox")) paintFriends();
  }, e => console.error(e)));
}
function paintFriendBadge() { const b = $("frBtn"); if (b) b.dataset.n = freqIn.length || ""; try { paintBell(); } catch (e) { } }
async function sendFriendReq(code) {
  code = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) { toast("친구 코드 6자리를 적어줘"); frSay("❗ 친구 코드 6자리를 적어줘"); return false; }
  if (code === S.code) { toast("내 코드야 😆"); frSay("😆 그건 내 코드야"); return false; }
  if ((S.friends || []).length >= FRIEND_MAX) { toast(`친구는 ${FRIEND_MAX}명까지야`); return false; }
  try {
    const c = await getDoc(doc(db, "codes", code)); if (!c.exists()) { toast("그런 코드가 없어… 다시 확인해줘"); frSay("❗ 그런 코드가 없어 · 친구 코드를 다시 확인해줘"); return false; }
    return await sendFriendReqTo(c.data().uid);
  } catch (e) { console.error(e); toast("신청 실패… 잠시 후 다시 해줘"); return false; }
}
// v40: uid로 바로 신청 (친구 집 구경에서)
async function sendFriendReqTo(to, pv) {
  if (!to || to === uid) return false;
  if (isFriend(to)) { toast("이미 친구야!"); frSay("👫 이미 친구야!"); return false; }
  if (isBlocked(to)) { toast("차단한 사람이야 · 설정 → 차단 목록에서 먼저 풀어줘"); return false; }
  if ((S.friends || []).length >= FRIEND_MAX) { toast(`친구는 ${FRIEND_MAX}명까지야`); return false; }
  if (freqOut.some(r => r.to === to)) { toast("이미 신청했어 · 수락 기다리는 중 ⏳"); frSay("⏳ 이미 신청했어 · 친구가 수락하면 목록에 떠"); return false; }
  try {
    const back = freqIn.find(r => r.from === to);      // 상대가 먼저 신청했으면 바로 수락
    if (back) { await acceptFriend(back); return true; }
    if (!pv) { const p = await getDoc(doc(db, "pub", to)); pv = p.exists() ? p.data() : {}; }
    const fref = doc(db, "freq", `${to}_${uid}`), fdata = { from: uid, to, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: S.breed, toOwner: String(pv.owner || "").slice(0, 10), toName: String(pv.name || "").slice(0, 10), t: Date.now(), st: "ask" };
    try { await setDoc(fref, fdata); }
    catch (e1) { if (e1.code !== "permission-denied") throw e1; await deleteDoc(fref).catch(() => { }); await setDoc(fref, fdata); }   // v42: 예전 기록(끊기 알림 등)이 남아 있으면 지우고 다시
    freqOut = [...freqOut.filter(r => r.to !== to), { id: `${to}_${uid}`, to, toOwner: pv.owner, toName: pv.name, st: "ask" }];
    toast(`📨 ${pv.owner || "친구"}네에 친구 신청을 보냈어!`); frSay(`✅ ${pv.owner || "친구"}네에 신청 보냈어 · 수락하면 아래 친구 목록에 바로 떠`); return true;
  } catch (e) { console.error(e); const m = e.code === "permission-denied" ? "이미 신청했거나 보낼 수 없는 상대야" : "신청 실패… 잠시 후 다시 해줘"; toast(m); frSay("❗ " + m); return false; }
}
const frBtnHTML = id => isFriend(id) ? `<button class="ghost" disabled>👫 친구</button>` : freqOut.some(r => r.to === id) ? `<button class="ghost" disabled>⏳ 신청함</button>` : freqIn.some(r => r.from === id) ? `<button class="go" id="vFr">👫 신청 수락</button>` : `<button class="go" id="vFr">👫 친구 신청</button>`;
async function acceptFriend(r) {
  try {
    if (!isFriend(r.from)) S.friends = [...(S.friends || []), r.from].slice(0, FRIEND_MAX);
    freqIn = freqIn.filter(x => x.id !== r.id); paintFriendBadge();
    if (!friendRows.has(r.from)) friendRows.set(r.from, { name: r.name, owner: r.owner, breed: r.breed, seen: Date.now() });   // 서버에서 받기 전에 바로 보이게
    rebuildRows();
    await updateDoc(doc(db, "freq", r.id), { st: "ok" });
    save(true); subFriends(); toast(`👫 ${r.owner}네랑 친구가 됐어!`);
  } catch (e) { console.error(e); toast("수락 실패… 잠시 후 다시 해줘"); }
}
async function removeFriend(id, owner, quiet) {
  S.friends = (S.friends || []).filter(x => x !== id); save(true); subFriends(); rebuildRows();
  try { await deleteDoc(doc(db, "freq", `${id}_${uid}`)).catch(() => { }); await setDoc(doc(db, "freq", `${id}_${uid}`), { from: uid, to: id, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: S.breed, toOwner: "", toName: "", t: Date.now(), st: "bye" }); } catch (e) { console.error(e); }
  if (!quiet) toast(`${owner || "친구"}네를 친구에서 뺐어`);
}
function openFriends() {
  if (!S) return; frMsg = "";
  openModal("👫 친구", `<div id="frBox"></div>`);
  paintFriends();
  if (friendIds().some(id => !friendRows.has(id))) pollFriends();   // v45: 빠진 친구가 있으면 서버에서 다시 받기
  if (isDev() && $("frBox")) $("frBox").insertAdjacentHTML("afterend", `<div class="mrow"><button class="ghost" id="frDiag">🛠 (운영자) 친구 목록 점검 · 복구</button></div>`), $("frDiag").onclick = openFriendDiag;
}
function paintFriends() {
  const box = $("frBox"); if (!box) return;
  frSigLast = frSig();
  const fr = friendIds().map(id => ({ id, d: friendRows.get(id) })).sort((a, b) => (b.d?.seen || 0) - (a.d?.seen || 0));
  box.innerHTML = `<section class="frMe"><div><small>내 친구 코드</small><b class="frCode">${fmtCode(S.code)}</b></div><button class="go" id="frCopy">📋 복사 · 공유</button></section>
    <button class="frInvBtn" id="frInv">💌 초대 링크로 친구 부르기 · 보상 받기 →</button>
    <section class="frAdd"><input id="frIn" maxlength="12" placeholder="친구 코드 6자리" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="go" id="frSend">📨 신청</button></section>
    <p class="frMsg" id="frMsg">${frMsg || `<span class="frHint">소문자로 써도 대문자로 맞춰줘 (abc234 → ABC234)</span>`}</p>
    ${freqIn.length ? `<h4 class="frH">📬 받은 신청 ${freqIn.length}</h4><ul class="frList">${freqIn.map(r => `<li><span class="art">${spr(r.breed)}</span><span><b>${esc(r.owner)}네 ${esc(r.name)}</b></span><span class="frBtns"><button class="go" data-ok="${esc(r.id)}">수락</button><button class="ghost" data-no="${esc(r.id)}">거절</button></span></li>`).join("")}</ul>` : ""}
    ${freqOut.length ? `<h4 class="frH">⏳ 보낸 신청</h4><ul class="frList">${freqOut.map(r => `<li><span class="art">${spr(S.breed)}</span><span><b>${esc(r.toOwner || "?")}네 ${esc(r.toName || "")}</b><small>수락 기다리는 중</small></span><span class="frBtns"><button class="ghost" data-cancel="${esc(r.id)}">취소</button></span></li>`).join("")}</ul>` : ""}
    <h4 class="frH">👫 친구 ${fr.length}/${FRIEND_MAX}</h4>
    ${fr.length ? `<ul class="frList">${fr.map(({ id, d }) => `<li><span class="art">${d ? sprA(d.breed, !!d.sleeping, d.acc) : "❔"}</span><span><b>${esc(d?.owner || "친구")}네 ${esc(d?.name || "")}</b><small>${d ? (Date.now() - (d.seen || 0) < PLAZA_ON_MS ? "🟢 접속 중" + (d.ch ? ` · 📍 ${d.ch}채널` : "") : seenText(d.seen) || "-") : "아직 업데이트 안 했어"}</small></span><span class="frBtns">${d ? `<button class="go" data-visit="${esc(id)}">🏠</button>` : ""}<button class="ghost" data-del="${esc(id)}" aria-label="친구 끊기">✕</button></span></li>`).join("")}</ul>`
    : emptyArt("아직 친구가 없어. 내 코드를 친구한테 보내거나, 친구 코드를 위에 넣어봐!")}
    <p class="mnote">친구가 되면 랭킹에 같이 뜨고, 집에 놀러 가고, 어느 채널에 있는지 보여. 광장에서 만난 사람도 집에 놀러 갈 수 있어.</p>`;
  $("frInv").onclick = () => openEvents();
  $("frCopy").onclick = async () => {
    const txt = `🐹 햄찌 키우기에서 같이 놀자! 내 친구 코드: ${fmtCode(S.code)}\n${location.origin}`;
    try { if (navigator.share) await navigator.share({ text: txt }); else { await navigator.clipboard.writeText(txt); toast("📋 복사했어!"); } } catch (e) { }
  };
  $("frIn").oninput = () => { const v = $("frIn").value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6); if ($("frIn").value !== v) $("frIn").value = v; };   // v42: 대문자 자동 · - 없이
  const goSend = async () => {                         // v40: 누르자마자 '보내는 중…' 표시
    const b = $("frSend"); if (!b || b.disabled) return;
    b.disabled = true; b.textContent = "⏳ 보내는 중…"; frMsg = "⏳ 친구 찾는 중…"; if ($("frMsg")) $("frMsg").textContent = frMsg;
    const ok = await sendFriendReq($("frIn").value);
    if ($("frBox")) { if (ok) $("frIn").value = ""; paintFriends(); }
  };
  $("frSend").onclick = goSend;
  $("frIn").addEventListener("keydown", e => { if (e.key === "Enter") goSend(); });
  box.querySelectorAll("[data-ok]").forEach(b => b.onclick = () => acceptFriend(freqIn.find(r => r.id === b.dataset.ok)));
  box.querySelectorAll("[data-no]").forEach(b => b.onclick = () => deleteDoc(doc(db, "freq", b.dataset.no)).then(() => toast("거절했어")).catch(console.error));
  box.querySelectorAll("[data-cancel]").forEach(b => b.onclick = () => deleteDoc(doc(db, "freq", b.dataset.cancel)).then(() => toast("신청 취소")).catch(console.error));
  box.querySelectorAll("[data-visit]").forEach(b => b.onclick = () => openVisit(b.dataset.visit));
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { const d = friendRows.get(b.dataset.del); if (confirm(`${d?.owner || "친구"}네를 친구에서 뺄까?`)) removeFriend(b.dataset.del, d?.owner); });
}
/* v45-2 🛠 운영자: 친구 목록 점검 · 복구 (백업에서 되살리기 · 원래 친구 다시 넣기) */
async function openFriendDiag() {
  if (!isDev() || !S) return;
  const raw = S.friends || [], bad = raw.filter(i => !okUid(i)), ids = friendIds(), miss = ids.filter(id => !friendRows.has(id));
  let bk = [];
  try { bk = (await getDocs(collection(db, "hamsters", uid, "backups"))).docs.map(d => ({ id: d.id, n: (d.data().friends || []).filter(okUid).length, f: (d.data().friends || []).filter(okUid) })).sort((a, b) => b.id.localeCompare(a.id)); } catch (e) { console.error(e); }
  const best = bk.reduce((a, b) => (b.n > (a?.n || 0) ? b : a), null);
  openModal("🛠 친구 목록 점검", `<ul class="mnote" style="line-height:1.8">
      <li>내 친구 목록: <b>${raw.length}</b>개 (이상한 값 <b>${bad.length}</b>개${bad.length ? `: <code>${esc(JSON.stringify(bad).slice(0, 80))}</code>` : ""})</li>
      <li>화면에 불러온 친구: <b>${ids.length - miss.length}</b> / ${ids.length}${miss.length ? ` · 못 불러온 ${miss.length}명 (공개 요약이 없거나 아직 업데이트 안 한 친구)` : ""}</li>
      <li>원래 친구(OG) 기록: ${(S.ogSeen || []).length}명 · 처음 입양일 ${new Date(acctBorn(S)).toLocaleDateString("ko-KR")}</li>
      <li>백업: ${bk.length ? bk.map(b => `${b.id.slice(4, 6)}/${b.id.slice(6)} 친구 ${b.n}명`).join(" · ") : "없음"}</li></ul>
    <div class="mrow" style="flex-wrap:wrap;gap:8px">
      ${best && best.f.some(id => !ids.includes(id)) ? `<button class="go" id="fdBk">💾 백업(${best.id.slice(4, 6)}/${best.id.slice(6)})에서 빠진 친구 ${best.f.filter(id => !ids.includes(id)).length}명 되살리기</button>` : ""}
      <button class="ghost" id="fdOg">👫 원래 친구(OG) 다시 넣기</button>
      <button class="ghost" id="fdRe">🔄 다시 불러오기</button></div>`);
  if ($("fdBk")) $("fdBk").onclick = () => { S.friends = [...new Set([...(S.friends || []).filter(okUid), ...best.f])].slice(0, FRIEND_MAX); save(true); subFriends(true); toast("💾 백업에서 친구를 되살렸어!"); setTimeout(openFriendDiag, 1500); };
  $("fdOg").onclick = async () => { S.ogSeen = []; await ogMigrate(); subFriends(true); setTimeout(openFriendDiag, 1500); };
  $("fdRe").onclick = async () => { S.friends = (S.friends || []).filter(okUid); save(true); subFriends(true); await pollFriends(); openFriendDiag(); };
}
/* 🌍 전체 TOP 100 (10분에 한 번만 새로 받기) */
// v49-2: 전체 TOP 100 도 친구 랭킹처럼 누적 · 주간 · 인기방 · 주간 대어 (탭마다 따로 받아서 10분 보관)
const topBy = {}, topAtBy = {};
const TOP_Q = {
  total: () => query(collection(db, "pub"), orderBy("exp", "desc"), limit(100)),
  week:  () => query(collection(db, "pub"), orderBy("wk.xp", "desc"), limit(300)),        // 지난주 기록은 아래에서 걸러 (복합 색인 없이)
  like:  () => query(collection(db, "pub"), orderBy("likes", "desc"), limit(100)),
  fish:  () => query(collection(db, "pub"), orderBy("bigFish.pt", "desc"), limit(300))
};
const TOP_OK = { total: () => true, week: d => d?.wk?.k === weekKey() && (d.wk.xp || 0) > 0, like: d => (d.likes || 0) > 0, fish: d => bigScore(d) > 0 };
async function loadTop(force) {
  const m = TOP_Q[rm] ? rm : "total";
  if (!force && Date.now() - (topAtBy[m] || 0) < 10 * 60000 && topBy[m]) { topRows = topBy[m]; drawRank(); return; }
  try { const q = await getDocs(TOP_Q[m]()); topBy[m] = q.docs.map(d => ({ id: d.id, d: d.data() })).filter(r => TOP_OK[m](r.d)).slice(0, 100); topAtBy[m] = Date.now(); topAt = Date.now(); }
  catch (e) { console.error(e); topBy[m] = topBy[m] || []; }
  if ((TOP_Q[rm] ? rm : "total") === m) { topRows = topBy[m]; drawRank(); }
}
function paintScope() {
  const t = $("rankScope"); if (!t) return;
  t.querySelectorAll("[data-sc]").forEach(b => b.setAttribute("aria-selected", b.dataset.sc === rScope));
  // 전체 TOP 100은 누적만 → 줄은 그대로 두고 나머지 탭만 흐리게 (레이아웃이 안 움직이게)
  const m = $("rankMode"); if (!m) return;
  m.classList.remove("worldOnly");                          // v49-2: 전체에서도 탭 전부 사용
  m.querySelectorAll("button").forEach(x => { x.disabled = false; x.setAttribute("aria-selected", x.dataset.m === rm); });
}
$("rankScope")?.addEventListener("click", e => {
  const b = e.target.closest("[data-sc]"); if (!b) return;
  rScope = b.dataset.sc; if (rScope === "world") { topRows = topBy[rm] || []; loadTop(); } drawRank();
});
$("frBtn")?.addEventListener("click", openFriends);
/* 📍 채널 */
const inPlace = () => plazaOn || cityOn || fishingOpen;
async function scanCh() {
  const q = await getDocs(query(collection(db, "pub"), where("ch", ">", 0))), now = Date.now(), m = {};
  q.docs.forEach(d => { const v = d.data(); if (d.id === uid || now - (v.seen || 0) > PLAZA_ON_MS || isBlocked(d.id) || v.hide || isGhost(v)) return; (m[v.ch] ??= []).push({ id: d.id, owner: v.owner, name: v.name, fr: isFriend(d.id) }); });
  chScan = { t: now, m }; return m;
}
function pickCh(m) { const fr = Object.entries(m).filter(([, L]) => L.length < CH_MAX && L.some(x => x.fr)).sort((a, b) => b[1].filter(x => x.fr).length - a[1].filter(x => x.fr).length)[0];   // 친구 많은 채널 먼저
  if (fr) return +fr[0]; let n = 1; while ((m[n]?.length || 0) >= CH_MAX) n++; return n; }
async function syncPlace() {
  if (!S || !uid || chBusy) return;
  if (inPlace()) {
    if (!S.ch) {
      chBusy = true; let m = {};
      try { m = await scanCh(); } catch (e) { console.error(e); }
      chBusy = false;
      if (!inPlace()) return syncPlace();
      S.ch = pickCh(m); S.lastCh = S.ch; S.seen = Date.now(); save(true);
      if (plazaOn) subPlazaChat();
    }
    if (chCur !== S.ch) {
      chUnsub?.(); chRows.clear(); chCur = S.ch;
      chUnsub = onSnapshot(query(collection(db, "pub"), where("ch", "==", chCur)), q => {
        chRows.clear(); q.docs.forEach(d => { if (d.id !== uid) chRows.set(d.id, d.data()); }); rebuildRows();
      }, e => console.error(e));
    }
  } else if (chCur || S.ch) {
    chUnsub?.(); chUnsub = null; chCur = 0; chRows.clear();
    if (S.ch) { S.ch = 0; save(true); }
    rebuildRows();
  }
  paintChChip();
}
function chCount() { const now = Date.now(); return 1 + [...chRows].filter(([id, d]) => now - (d.seen || 0) < PLAZA_ON_MS && !isBlocked(id)).length; }
function paintChChip() { document.querySelectorAll("[data-chchip]").forEach(b => { const ro = b.dataset.chchip === "ro";
  b.innerHTML = S?.ch ? `📍 ${S.ch}채널${ro ? "" : ` <i class="chCaret">▾</i>`}` : "📍 채널 찾는 중…";
  if (!ro) { b.title = "채널 바꾸기"; b.onclick = openChannels; } }); }
async function openChannels() {
  openModal("📍 채널 고르기", `<p class="mnote">불러오는 중…</p>`);
  let m = {}; try { m = await scanCh(); } catch (e) { console.error(e); }
  if (S.ch) { m[S.ch] = m[S.ch] || []; }
  const max = Math.max(1, ...Object.keys(m).map(Number)), list = [];
  for (let n = 1; n <= max + 1; n++) list.push([n, m[n] || []]);
  $("mBody").innerHTML = `<p class="mnote">한 채널에 ${CH_MAX}명까지 · 광장·도시·낚시터는 같은 채널이야 · 👫 친구가 있는 채널로 가면 같이 놀 수 있어</p>
    <ul class="chList">${list.map(([n, L]) => { const cnt = L.length + (n === S.ch ? 1 : 0), frs = L.filter(x => x.fr), full = cnt >= CH_MAX && n !== S.ch && !meHidden();
      return `<li class="${n === S.ch ? "cur" : ""}"><b>${n}채널</b><span class="chBar"><i style="width:${Math.min(100, cnt / CH_MAX * 100)}%"></i></span><small>${cnt}/${CH_MAX}명${frs.length ? ` · 👫 ${frs.map(x => esc(x.owner || "친구")).slice(0, 3).join(", ")}${frs.length > 3 ? ` 외 ${frs.length - 3}` : ""}` : ""}</small>
        ${n === S.ch ? `<em>✓ 내 채널</em>` : `<button class="${frs.length ? "go" : "ghost"}" data-ch="${n}" ${full ? "disabled" : ""}>${full ? "꽉 참" : "이동"}</button>`}</li>`; }).join("")}</ul>`;
  $("mBody").querySelectorAll("[data-ch]").forEach(b => b.onclick = () => { switchCh(+b.dataset.ch); closeModal(); });
}
function switchCh(n) {
  if (!n || n === S.ch) return;
  S.ch = n; S.lastCh = n; S.seen = Date.now(); save(true); chCur = -1; plazaMsgs = [];
  syncPlace(); if (plazaOn) { subPlazaChat(); paintPlazaLog(); }
  toast(`📍 ${n}채널로 왔어!`);
}
/* 💬 광장 수다: 내 채널 · 최근 2시간만 */
let chatHr = "";
function subPlazaChat() {
  plazaUnsub?.(); plazaUnsub = null;
  if (!plazaOn) return;
  if (!S.ch) { const l = $("pzLog"); if (l) l.innerHTML = `<div class="pzSys">📍 채널 찾는 중…</div>`; return; }
  chatHr = hrKey(0);
  plazaUnsub = onSnapshot(query(collection(db, "plaza"), where("chHr", "in", [`${S.ch}_${hrKey(0)}`, `${S.ch}_${hrKey(-1)}`]), limit(200)), q => {
    const day = dayKey();
    plazaMsgs = q.docs.map(x => ({ ...x.data(), id: x.id })).filter(m => m.day === day && !isBlocked(m.uid)).sort((a, b) => a.t - b.t).slice(-PLAZA_MAX_MSG);
    paintPlazaLog();
  }, e => { console.error(e); const l = $("pzLog"); if (l) l.innerHTML = `<div class="pzSys">채팅을 못 불러왔어… (Firestore 규칙을 새로 게시했는지 확인해줘)</div>`; });
}
setInterval(() => { if (plazaOn && S?.ch && hrKey(0) !== chatHr) subPlazaChat(); }, 60000);   // 정각 지나면 다시 구독
/* 운영자: v38 전 친구들 공개 요약(pub) 한 번에 만들기 → 바로 TOP 100·친구 목록에 보여 */
async function backfillPub() {
  if (!isDev()) return;
  openModal("🌍 공개 요약 채우기", `<p class="mnote" id="pfMsg">불러오는 중…</p>`);
  await loadDevRows();
  let ok = 0, fail = 0;
  for (const r of devRows) {
    const d = r.id === uid ? S : r.d; if (!d?.name) continue;
    try { await setDoc(doc(db, "pub", r.id), noUndef(pubOf({ ...d, ch: 0 }))); ok++; } catch (e) { console.error(r.id, e); fail++; }
    if ($("pfMsg")) $("pfMsg").textContent = `만드는 중… ${ok + fail}/${devRows.length}`;
  }
  if ($("pfMsg")) $("pfMsg").innerHTML = `✅ ${ok}명 공개 요약 완료${fail ? ` · ❌ ${fail}명 실패 (Firestore 규칙 게시 확인)` : ""}<br>친구들 화면도 새로고침하면 바로 보여`;
  S.ogSeen = []; await ogMigrate(); subFriends(true); loadTop(true);
}
/* 운영자: 전체 목록은 hamsters 에서 (운영자만 읽기 가능) */
async function loadDevRows() {
  try { const q = await getDocs(collection(db, "hamsters")); devRows = q.docs.map(d => ({ id: d.id, d: d.data() })); }
  catch (e) { console.error(e); devRows = rows; }
}

/* 📶 v39 인터넷 끊김: 위에 띠 + 다시 연결되면 자동 저장·새로고침 */
let netDown = false;
function netState(on) {
  if (on === !netDown) return;
  netDown = !on;
  let bar = $("netBar");
  if (netDown) {
    if (!bar) { bar = document.createElement("div"); bar.id = "netBar"; bar.setAttribute("role", "status"); document.body.appendChild(bar); }
    bar.innerHTML = `<span class="nbIco">📶</span><span class="nbTx"><b>인터넷 연결이 끊겼어요</b><small>연결되면 자동으로 저장돼요</small></span><button id="netRetry">다시 시도</button>`;
    $("netRetry").onclick = () => { if (navigator.onLine) netState(true); else toast("아직 연결되지 않았어요 · 와이파이나 데이터를 확인해 주세요"); };
    document.body.classList.add("netDown");
  } else {
    bar?.remove(); document.body.classList.remove("netDown");
    if (S) {
      const t0 = Date.now(); clearTimeout(saveT);
      flush().then(() => toast(lastSavedAt >= t0 ? "📶 다시 연결됐어요! 💾 저장했어요" : "📶 다시 연결됐어요!"));
      if (typeof pollRows === "function") pollRows();
    } else toast("📶 다시 연결됐어요!");
  }
}
addEventListener("offline", () => netState(false));
addEventListener("online", () => netState(true));
if (!navigator.onLine) setTimeout(() => netState(false), 0);

/* =========================================================
   v42 📖 도움말 (⚙️ 설정 · 📮 우체국 · 설명서 버튼)
   ========================================================= */
const HELP = [
  ["grow", "🐹 키우기", () => `<ul>
    <li>상태는 <b>배부름 · 행복 · 청결 · 기운</b> 4가지예요. 시간이 지나면 조금씩 줄어들어요 (접속하지 않아도 최대 48시간치까지만).</li>
    <li><b>🌻 밥주기</b> 씨앗 3개로 배부름 +30 · <b>🧹 청소</b> 청결 +40 (30초에 1번) · <b>🤍 쓰다듬기</b> 행복 +8 · <b>🌙 재우기</b> 자는 동안 기운이 빨리 차요.</li>
    <li>방에 있는 아이를 눌러도 쓰다듬을 수 있어요. 청결이 오래 낮으면 🤧 감기에 걸리니 자주 치워 주세요.</li>
    <li>돌보고 놀아 주면 ⭐ 경험치가 쌓여 레벨이 올라요. 레벨마다 🎁 보상이 있어요 (🏛 박물관 → 업적 도감 → 레벨 보상).</li>
    <li>📋 <b>오늘의 미션</b> 3개를 모두 하면 보너스 씨앗을 받아요. 📒 <b>오늘의 기록</b>에서 하루 동안 있었던 일을 볼 수 있어요.</li></ul>`],
  ["room", "🛋 방 꾸미기", () => `<ul>
    <li>🛒 <b>상점</b>에서 가구 · 인테리어 세트 · 액세서리 · 벽지·바닥 · 확장 · 간식 · 특별 아이템을 살 수 있어요.</li>
    <li>🎨 <b>꾸미기</b>를 누른 뒤 가구를 끌어서 원하는 자리에 놓아 주세요. 2층 다락도 옆으로 옮길 수 있어요.</li>
    <li>🖼 벽지·바닥은 👀 <b>미리보기</b>로 우리 방에 먼저 대 볼 수 있어요.</li>
    <li>🏗 <b>케이지 확장</b>: 2층 다락 → 넓은 방 → Lv.${FAM_LV} 가족 방 순서로 넓어져요.</li>
    <li>🌙 저녁 7시부터 아침 6시까지는 방이 어두워져요. 💡 조명 가구를 누르면 켜고 끌 수 있어요.</li>
    <li>🎀 <b>옷장</b>에서 모자 칸 1개와 얼굴 칸 1개를 씌울 수 있어요.</li></ul>`],
  ["family", "🐣 입양 · 가족", () => `<ul>
    <li><b>둘째</b>는 Lv.${ADOPT2_LV}부터 데려올 수 있어요 (✨ 특별 상점의 둘째 입양권으로도 가능해요). 함께 살 수 있는 동물끼리만 입양할 수 있어요.</li>
    <li>위쪽 탭에서 지금 돌볼 아이를 바꿀 수 있어요. 둘째로 미니게임·낚시를 하면 보상이 50%예요.</li>
    <li><b>Lv.${FAM_LV}</b>에 🏡 가족 방으로 확장하면, 두 아이가 사이좋게(행복 80 이상) 지낸 다음 날 아침에 가끔 🍼 아기가 생겨요 (최대 ${KID_MAX}명).</li>
    <li>아기 ${GROW_BABY}일 → 꼬마 → ${GROW_KID}일이 지나면 다 자라요. 다 자라면 <b>계속 키우기</b> 또는 <b>독립시키기</b>(🌻${LEAVE_SEEDS} · 🏅${LEAVE_BADGES})를 고를 수 있어요.</li>
    <li>아기·꼬마를 누르면 머리 위에 밥·쓰다듬기·재우기 메뉴가 나타나요.</li></ul>`],
  ["game", "🎮 미니게임", () => `<ul>
    <li>기운을 쓰는 게임은 시작하기 전에 한 번 확인해요 (실수로 눌러도 기운이 빠지지 않아요).</li>
    <li>게임이 끝나면 <b>🔁 다시 하기</b>(바로 시작) · 🎮 다른 게임 · 나가기 중에서 고를 수 있어요.</li>
    <li>좋은 기록을 내면 🏅 <b>뱃지</b>를 받아요. 뱃지로 특별 상점 아이템을 살 수 있어요.</li>
    <li>🎁 보물 상자는 하루 ${CHEST_MAX}번, ⭕ OX 퀴즈는 하루 1번, 🎒 탐험은 기운 30으로 몇 시간 다녀와요.</li>
    <li>📅 <b>출석 달력</b>에는 하루 1번 도장을 찍을 수 있어요. 날마다 선물이 달라요.</li>
    <li>처음 하는 게임은 <b>하는 법 카드</b>가 한 번 떠요. 게임 시작 화면의 <b>❓</b> 버튼으로 다시 볼 수 있어요.</li></ul>`],
  ["fish", "🎣 낚시터", () => `<ul>
    <li>찌를 던지고 기다리다가 <b>찌가 쏙 들어가면 한 번만</b> 당겨 주세요 (클릭/스페이스 · 기운 ${FISH_COST}).</li>
    <li>🏞 <b>연못</b>: 미니게임 낚시 · 광장 연못 · 오락실 낚시터 (겨울에는 ❄️ 얼음 낚시 물고기도 잡혀요)</li>
    <li>🌊 <b>바다</b> · 🌲 <b>숲 계곡</b>: 도시 🚏 버스 정류장에서 버스를 타고 가요 (🌻${BUS_FARE}). 그곳에서만 잡히는 물고기가 있어요.</li>
    <li>낚시터마다 <b>📖 그 지역 도감</b> 탭이 있어요. 🏛 박물관에서는 전체 도감과 지역별 도감 업적을 볼 수 있어요 (연못 🌻60 · 바다 🌻80 · 숲 🌻80 · 전체 🌻150).</li>
    <li>🛠 낚싯대 업그레이드와 🍳 요리는 🏙 도시 → 🎣 낚시 용품점에서 할 수 있어요.</li>
    <li>함께 낚시하는 사람이 많으면 6자리와 "+N명"으로 보여요.</li>
    <li>🐠 <b>수족관</b>을 사면 잡은 물고기를 방에서 키울 수 있어요. 🏆 주말엔 <b>낚시 대회</b>도 열려요 (낚시 용품점).</li>
    <li>낚시터의 <b>❓</b> 버튼을 누르면 낚시 하는 법을 그림으로 다시 볼 수 있어요.</li></ul>`],
  ["bug", "🦋 곤충 채집", () => `<ul>
    <li>곤충은 <b>🦋 꽃나비 숲</b>에 살아요. 🏙 도시 → 🚏 버스 정류장 → 🦋 곤충 채집 여행 (🌻${BUS_FARE}) · 도착하면 30분 동안 숲에 있어요.</li>
    <li>날아다니는 곤충을 <b>톡 눌러서</b> 잡아요. 한 번에 ${BUG_SPAWN}마리 · 기운 ${BUG_EN} · 하루 ${BUG_DAY}번. 조금 지나면 날아가 버려요.</li>
    <li>✨ 희귀 · 🌈 전설 곤충은 도망갈 수도 있어요. 잡으면 🌻 씨앗, 처음 잡은 곤충은 🪙 코인 보너스!</li>
    <li>☀️ 낮(나비 · 벌) · 🌙 밤(장수풍뎅이 · 반딧불이) · 계절(매미 여름, 고추잠자리 가을, 눈꽃 벌레 겨울)마다 나오는 곤충이 달라요.</li>
    <li>📖 <b>곤충 도감</b>(☰ 메뉴 → 📖 도감 · 🏛 박물관)에서 모은 곤충을 보고, 6 · 12 · 18종을 모으면 보상을 받아요.</li>
    <li>🫙 <b>곤충 가방</b>: 잡은 곤충은 가방에 들어가요. 🪙 코인으로 팔거나(흔함 ${BUG_COIN["흔함"]} · 희귀 ${BUG_COIN["희귀"]} · 전설 ${BUG_COIN["전설"]}), 도감을 채우면 🖼 <b>표본 액자</b>를 만들어 방 벽에 걸 수 있어요. 팔아도 도감은 그대로예요.</li>
    <li>🏆 <b>곤충 채집 대회</b>: 평일(월~금)에 열려요. 흔함 ${BUG_PT["흔함"]}점 · 희귀 ${BUG_PT["희귀"]}점 · 전설 ${BUG_PT["전설"]}점 · 새 곤충 +${BUG_NEW_PT}점. 토요일부터 보상을 받아요 (주말엔 🎣 낚시 대회).</li></ul>`],
  ["bus", "🚏 버스 여행", () => `<ul>
    <li>🏙 도시 <b>🚏 버스 정류장</b>에서 여행을 떠나요. 왕복 🌻${BUS_FARE}.</li>
    <li>🎣 <b>낚시 여행</b>: 🌊 바다 마을 · 🌲 숲 계곡 — 거기서만 잡히는 물고기 6종씩 (전설 물고기도!)</li>
    <li>🦋 <b>곤충 채집 여행</b>: 🦋 꽃나비 숲 — 곤충 18종. 숲에 있는 30분 동안은 버스비 없이 다시 채집할 수 있어요.</li>
    <li>🤒 감기에 걸리면 여행을 갈 수 없어요. 🏥 동물병원부터 가요.</li></ul>`],
  ["season", "🎫 시즌 패스 · 알바", () => `<ul>
    <li>🎫 <b>시즌 패스</b>(무료)는 매달 1일에 새로 시작해요. 밥 주기 · 낚시 · 곤충 채집 · 알바 · 출석 등을 하면 ⭐ 별이 쌓여요.</li>
    <li>별 ${SP_TIER}개마다 1단계 · 모두 ${SP_N}단계예요. 하루에 별은 최대 ${SP_DAYCAP}개까지 모을 수 있어요.</li>
    <li>단계마다 🪙 · 🌻 보상, ${SP_N}단계엔 <b>그달 한정 옷</b>! 받지 않은 보상은 그달 안에 받아야 해요.</li>
    <li>💼 <b>알바</b>: 🏙 도시 → 💼 알바 구인소. 빵집 · 카페 · 수산시장 · 경찰 · 소방 · 군인 알바로 🪙 코인을 벌어요 (하루 ${JOB_DAY}번 · 기운 사용).</li>
    <li>알바 가는 동안 아이는 집에 없어요. 앱을 꺼도 시간은 흘러가요. 끝나면 우리 집 쪽지를 눌러 알바비를 받아요.</li>
    <li>👮 경찰 · 🚒 소방 · 🪖 군인 알바는 그 직업 옷 세트를 입고 가면 알바비 <b>+50%</b>!</li></ul>`],
  ["money", "💰 코인 · 씨앗", () => `<ul>
    <li>🌻 <b>씨앗</b>: 밥 · 간식 · 미니게임 · 낚싯대 같은 돌보기에 써요. 미니게임 · 출석 · 미션 · 텃밭 등으로 벌어요.</li>
    <li>🪙 <b>코인</b>: 가구 · 옷 · 특별 아이템 같은 꾸미기에 써요. 물고기 팔기 · 알바 · 주민 의뢰 · 출석 · 시즌 패스로 벌어요.</li>
    <li>🏦 <b>은행</b>(🏙 도시)에서 씨앗 ↔ 코인을 바꿀 수 있어요 (씨앗 → 코인은 하루 한도가 있어요).</li>
    <li>💰 <b>내역</b>: 위쪽 🌻 · 🪙 칩을 누르면 최근 14일 동안 어디서 벌고 어디에 썼는지 그래프로 볼 수 있어요.</li></ul>`],
  ["plaza", "🏞 광장 · 채널", () => `<ul>
    <li>광장 · 도시 · 낚시터는 <b>채널</b>로 나뉘어 있어요 (한 채널 ${CH_MAX}명). 친구가 있는 채널로 먼저 들어가요.</li>
    <li>위쪽 <b>📍 n채널 ▾</b>을 누르면 채널별 인원과 친구를 보고 옮길 수 있어요.</li>
    <li>💬 <b>광장 수다</b>는 같은 채널끼리, 최근 2시간 동안의 대화만 보여요.</li>
    <li>다른 아이를 누르면 쓰다듬기와 함께 <b>🏠 놀러가기 · 👫 친구 신청 · ⋯ 신고/차단</b> 메뉴가 나와요. 수다를 눌러도 같아요.</li>
    <li>☕ 카페에 앉으면 기운이 천천히 차요. 🎠 그네, ⛄ 겨울 눈사람 만들기, 📋 광장 미션도 있어요.</li>
    <li>🐹 운영자도 가끔 광장에 놀러 와요. 모두가 즐겁게 놀 수 있게 살펴보기도 해요.</li></ul>`],
  ["city", "🏙 도시", () => `<ul>
    <li>📸 사진관 · 🛋 가구점 · 🎀 옷가게 · 🛒 씨앗 마트 · 🍪 간식 가게 · 🎣 낚시 용품점 · 🏛 박물관 · 📮 우체국 · 💼 알바 구인소 · 🏦 은행 · 🏘 주민센터 · 🎰 오락실 · 🚏 버스 정류장이 있어요.</li>
    <li>📮 <b>우체국</b>: 🎉 이벤트 · 📬 선물함 · 📒 방명록 · 🙋 문의 게시판 · 🐛 버그 제보 · 📖 도움말</li>
    <li>🏛 <b>박물관</b>: 🏆 업적 도감 · 🐟 전체 물고기 도감 · 🦋 곤충 도감</li>
    <li>💼 <b>알바 구인소</b>: 알바하고 🪙 코인 벌기 · 🏦 <b>은행</b>: 씨앗 ↔ 코인 · 🏘 <b>주민센터</b>: 주민 의뢰 · 이야기 · 마을 투표</li>
    <li>🚏 <b>버스 정류장</b>: 🎣 낚시 여행(바다 · 숲 계곡) · 🦋 곤충 채집 여행(꽃나비 숲)</li></ul>`],
  ["friend", "👫 친구", () => `<ul>
    <li>랭킹 옆 <b>➕ 친구 추가</b>에서 내 친구 코드(6자리)를 보내거나, 친구 코드를 입력해 신청할 수 있어요. 상대가 수락하면 친구가 돼요 (최대 ${FRIEND_MAX}명).</li>
    <li>광장 · 랭킹 · 친구 집에서도 바로 <b>👫 친구 신청</b>을 보낼 수 있어요.</li>
    <li>🏠 친구 집에서는 하루에 쓰다듬기 ${VMAX}번 · 간식 선물 ${VMAX}번 · 📮 한마디 1개 · ❤️ 좋아요 1번을 할 수 있어요. 구경만 해도 👀 방명록에 남아요.</li>
    <li>🏆 <b>랭킹</b>은 👫 친구 랭킹(누적 · 주간 · 인기 방 · 주간 대어)과 🌍 전체 TOP 100이 있어요. 누르면 놀러 갈 수 있어요.</li>
    <li>💌 <b>초대 링크</b>로 친구가 들어오면 서로 자동으로 친구가 되고 보상도 받아요 (🎉 이벤트 창을 참고해 주세요).</li></ul>`],
  ["event", "🎉 이벤트", () => `<ul>
    <li>위쪽 <b>🎉 이벤트</b> 버튼(📮 우체국에서도)에서 볼 수 있어요. 새 이벤트가 열리면 한 번 알려 드려요.</li>
    <li>보상은 기간 안에 <b>🎁 받기</b>를 누르면 한 사람당 1번 받을 수 있어요.</li>
    <li>🤝 <b>채널 협동 목표</b>: 매주 같은 채널 사람들이 함께 채우는 목표가 있어요 (낚시 · 미니게임 · 물 주기 · 밥 주기 중 하나). 내가 ${COOP_MIN}번 이상 보태고 목표가 채워지면 🌻${COOP_RW.seeds} + 🏅${COOP_RW.badges}을 받아요.</li>
    <li>🎨 <b>꾸미기 콘테스트</b>: 운영자가 열면 지금 내 방 그대로 참가하고(🌻${CT_JOIN}), 마음에 드는 방에 💗 한 표를 줄 수 있어요. 끝나면 순위가 공개되고 1~3등은 선물을 받아요.</li>
    <li>💌 <b>친구 초대</b>: 새 친구는 입양하자마자 🌻${INV_JOIN.seeds}, Lv.${INV_LV}가 되면 🌻${INV_LV_ME.seeds}을 더 받아요. 초대한 사람은 친구가 Lv.${INV_LV}가 될 때 🌻${INV_LV_HOST.seeds} + 🏅${INV_LV_HOST.badges}을 받아요 (최대 ${INV_MAX}명).</li></ul>`],
  ["garden", "🌻 텃밭 · 주민 의뢰", () => `<ul>
    <li>메인 화면 <b>🌻 텃밭</b>에서 씨앗 ${GD_PLANT}개로 해바라기를 심어요. <b>서로 다른 날 ${GD_DAYS}번</b> 물을 주면 활짝 펴요.</li>
    <li>수확하면 🌻 씨앗과 🌼 <b>해바라기 꽃</b>을 받아요. 가끔 ✨ 황금 해바라기가 피면 꽃을 3송이 받아요.</li>
    <li>친구 집에 놀러 가서 <b>💧 텃밭 물 주기</b>를 누르면 친구 해바라기에 물을 줄 수 있어요 (친구 1명당 하루 1번 · 🌻+3).</li>
    <li>칸은 처음 ${GD_START}칸이고 씨앗으로 ${GD_MAX}칸까지 늘릴 수 있어요.</li>
    <li>🏙 도시 <b>🏘 주민센터</b>에는 하루 3개 주민 의뢰가 있어요. 하는 일(낚시 · 밥 주기 등)은 저절로 차고, 물건(물고기 · 🌼 꽃)은 <b>📦 건네주기</b>로 전해요.</li></ul>`],
  ["set", "⚙️ 설정 · 계정", () => `<ul>
    <li>🌗 화면 모드 · 📶 저데이터 모드 · 📅 출석 달력 자동 열기 · 🔔 알림은 <b>이 기기에만</b> 저장돼요.</li>
    <li>✏️ 내 닉네임은 무료로 바꿀 수 있어요 (아이 이름은 ✨ 이름 변경권이 필요해요).</li>
    <li>🏠 <b>내 방 구경</b>은 모두 / 친구만 중에서 고를 수 있어요.</li>
    <li>🔔 아이폰은 맨 아래 <b>📲 앱처럼 설치</b>를 한 뒤에 알림을 켤 수 있어요.</li>
    <li>🚪 로그아웃 · 🗑 계정·데이터 삭제(되돌릴 수 없어요) · 📄 약관 · 🔒 개인정보처리방침도 설정에 있어요.</li>
    <li>같은 구글 계정으로 로그인하면 폰·PC 어디서든 같은 아이를 만날 수 있어요.</li></ul>`],
  ["safe", "🛡 안전", () => `<ul>
    <li>불편한 수다·한마디·사람은 눌러서 <b>🚨 신고</b>하거나 <b>🚫 차단</b>할 수 있어요. 차단하면 그 사람의 글과 모습이 보이지 않고, 친구에서도 빠져요.</li>
    <li>욕설·비하 표현은 보낼 수 없어요. 전화번호·학교 같은 개인정보나 남의 실명은 쓰지 말아 주세요.</li>
    <li>운영정책을 어기면 채팅·한마디가 제한될 수 있어요. 이의 신청은 📮 우체국 → 🙋 문의 게시판으로 해 주세요.</li></ul>`],
  ["faq", "❓ 자주 묻는 질문", () => `<ul>
    <li><b>기록이 사라졌어요</b> → 📮 우체국 → 🙋 문의 게시판에 "복원 요청"을 남겨 주세요. 백업으로 되돌려 드려요.</li>
    <li><b>업데이트됐다고 떠요</b> → 🔄 새로고침을 누르면 새 기능을 쓸 수 있어요.</li>
    <li><b>인터넷이 끊겼어요</b> → 아래에 안내가 뜨고, 다시 연결되면 자동으로 저장돼요.</li>
    <li><b>친구가 안 보여요</b> → 친구가 최신 버전에 한 번 접속해야 보여요. 광장에서는 같은 채널에 있어야 보여요 (📍로 옮길 수 있어요).</li>
    <li><b>버그를 찾았어요</b> → 📮 우체국 → 🐛 버그 제보로 알려 주세요 (기기 정보가 함께 전송돼서 고치기 쉬워요).</li></ul>`]
];
let helpTab = "toc";
function openHelp(tab) {                              // v42: 책처럼 (목차 → 장 · 이전/다음 쪽)
  helpTab = tab || "toc";
  const idx = HELP.findIndex(h => h[0] === helpTab), n = HELP.length;
  let page;
  if (idx < 0) {
    page = `<div class="bkHead"><span class="bkKicker">햄찌 키우기</span><h3>📖 도움말</h3><span class="bkSub">— 목차 —</span></div>
      <ol class="bkToc">${HELP.map(([k, t], i) => { const [ic, ...nm] = t.split(" "); return `<li><button data-h="${k}"><span class="tcIc">${ic}</span><span class="tcNm">${nm.join(" ")}</span><span class="tcDots"></span><span class="tcPg">${i + 1}</span></button></li>`; }).join("")}</ol>
      <p class="bkFoot">더 궁금한 점은 📮 우체국 → 🙋 문의 게시판에 남겨 주세요!</p>`;
  } else {
    const [k, t, body] = HELP[idx], [ic, ...nm] = t.split(" ");
    page = `<div class="bkHead"><span class="bkKicker">제 ${idx + 1} 장</span><h3><span class="bkIc">${ic}</span> ${nm.join(" ")}</h3></div>
      <div class="bkText">${body()}</div>
      <div class="bkNav"><button data-h="${idx > 0 ? HELP[idx - 1][0] : "toc"}">← ${idx > 0 ? HELP[idx - 1][1].split(" ").slice(1).join(" ") : "목차"}</button>
        <span class="bkPg">— ${idx + 1} / ${n} —</span>
        <button data-h="${idx < n - 1 ? HELP[idx + 1][0] : "toc"}">${idx < n - 1 ? HELP[idx + 1][1].split(" ").slice(1).join(" ") : "목차"} →</button></div>`;
  }
  openModal("📖 도움말", `<div class="hbook${idx < 0 ? " toc" : ""}"><div class="bkRib" aria-hidden="true"></div>
    ${idx >= 0 ? `<button class="bkToToc" data-h="toc">📑 목차</button>` : ""}<div class="bkPage" id="bkPage">${page}</div></div>`);
  $("bkPage").parentElement.onclick = e => { const b = e.target.closest("[data-h]"); if (b) { openHelp(b.dataset.h); $("mBody").scrollTop = 0; } };
}

/* 📱 안드로이드 뒤로가기: 앱이 꺼지지 않고 창·광장·도시를 하나씩 닫기 */
let navPushed = false, navIgnore = false, navT = 0;
try { history.scrollRestoration = "manual"; } catch (e) { }   // v46-4: 뒤로가기 처리할 때 예전 스크롤 위치로 튀던 것 (배치 완료하면 꾸미기 버튼 쪽으로 올라가던 것)
const navOpenNow = () => !$("modal").hidden || plazaOn || cityOn || (typeof editing !== "undefined" && editing);
function navSync() {
  navT = 0; try { paintTab(); } catch (e) { }
  if (navOpenNow()) { if (!navPushed) { history.pushState({ hz: 1 }, ""); navPushed = true; } }
  else if (navPushed) { navPushed = false; navIgnore = true; history.back(); }
}
function navSoon() { if (!navT) navT = setTimeout(navSync, 0); }
addEventListener("popstate", () => {
  if (navIgnore) { navIgnore = false; return; }
  navPushed = false;
  if ($("agreeGate")) return;
  if (!$("modal").hidden) { if ($("fiExit")) $("fiExit").remove(); else userClose(); }
  else if (typeof editing !== "undefined" && editing) { $("editDone").click(); }
  else if (plazaOn) closePlaza();
  else if (cityOn) closeCity();
  navSoon();
});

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
  // v46 👕 옷 칸(body) · 🚀 우주복 · 세트로 사면 10% 할인 (ACC_SETS)
  spacehelm:  { n: "우주 헬멧",     slot: "hat",  lv: 6, price: 80 },
  spacesuit:  { n: "우주복",        slot: "body", lv: 6, price: 120 },
  overalls:   { n: "멜빵바지",      slot: "body", lv: 2, price: 50 },
  raincoat:   { n: "노란 우비",     slot: "body", lv: 3, price: 55 },
  rainhat:    { n: "우비 모자",     slot: "hat",  lv: 3, price: 30 },
  sweater:    { n: "빨간 니트",     slot: "body", lv: 4, price: 50 },
  beanie:     { n: "니트 비니",     slot: "hat",  lv: 4, price: 30 },
  // v48-3 👮 직업 옷
  armyuni:    { n: "군복",          slot: "body", lv: 5, price: 70 },
  armycap:    { n: "군인 헬멧",     slot: "hat",  lv: 5, price: 40 },
  policeuni:  { n: "경찰복",        slot: "body", lv: 5, price: 70 },
  policecap:  { n: "경찰 모자",     slot: "hat",  lv: 5, price: 40 },
  fireuni:    { n: "소방관 옷",     slot: "body", lv: 5, price: 70 },
  firehelm:   { n: "소방관 헬멧",   slot: "hat",  lv: 5, price: 40 },
  // v48 🐣 새내기 7일 미션 졸업 보상
  sprout:     { n: "새싹 머리띠",   slot: "hat",  lv: 1, price: 0, ex: true, note: "🐣 새내기 7일 미션 졸업 보상" },
  // v47 🛍 주간 상점 한정 (그 주에만 살 수 있어 · 산 건 계속 내 거)
  halo:       { n: "천사 링",       slot: "hat",  lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  devil:      { n: "꼬마 악마 뿔",  slot: "hat",  lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  cherry:     { n: "체리 핀",       slot: "hat",  lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  mustache:   { n: "멋쟁이 콧수염", slot: "face", lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  eyepatch:   { n: "해적 안대",     slot: "face", lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  snowtiara:  { n: "눈꽃 티아라",   slot: "hat",  lv: 1, price: 0, ex: true, note: "🎫 12월 시즌 패스 30단계 보상" },
  bandana:    { n: "빨간 반다나",   slot: "neck", lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  tuxedo:     { n: "턱시도",        slot: "body", lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  flowerdress:{ n: "꽃무늬 원피스", slot: "body", lv: 1, price: 0, ex: true, wk: true, note: "🛍 주간 상점 한정" },
  // v30 출석 달력 한정
  treeband:    { n: "트리 머리띠", slot: "hat", lv: 1, price: 0, ex: true, note: "📅 12월 24일 출석 한정" }
};
const SLOT_N = { hat: "모자 칸", face: "얼굴 칸", neck: "목 칸", body: "옷 칸" };
const ACC_SETS = {                                       // v46 🎀 옷가게 세트 (모자란 것만 10% 싸게 사고 한 번에 입혀줘)
  astro: { n: "🚀 우주비행사 세트", d: "우주 헬멧 + 우주복 · 별까지 날아가자!", items: ["spacehelm", "spacesuit"] },
  rain:  { n: "🌧 비 오는 날 세트",  d: "노란 우비 + 우비 모자 · 첨벙첨벙 산책",   items: ["raincoat", "rainhat"] },
  knit:  { n: "🧶 겨울 니트 세트",   d: "빨간 니트 + 니트 비니 + 줄무늬 목도리",   items: ["sweater", "beanie", "scarf"] },
  farm:  { n: "🌾 시골 농부 세트",   d: "멜빵바지 + 밀짚모자 · 텃밭 갈 준비 끝",   items: ["overalls", "straw"] },
  army:  { n: "🪖 군인 세트",       d: "군복 + 군인 헬멧 · 충성!",               items: ["armyuni", "armycap"] },
  police:{ n: "👮 경찰 세트",       d: "경찰복 + 경찰 모자 · 햄찌 마을 지킴이",   items: ["policeuni", "policecap"] },
  fire:  { n: "🚒 소방관 세트",     d: "소방관 옷 + 소방관 헬멧 · 출동!",         items: ["fireuni", "firehelm"] }
};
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
    // v46 👕 옷: 아랫배 쪽(몸통 아래)만 덮어 · 동물마다 몸 모양이 달라서 타원 안쪽만
    const fr = SHAPE[k] === "frog", by = Math.round(ey.y + (fr ? 7 : 6.5));   // 옷 시작 줄 (입 바로 아래)
    const inBody = (x, y) => y >= by && inE(x, y, 16, fr ? 16 : 15.5, fr ? 14.6 : 14.2, fr ? 11.5 : 12.4);
    if (id === "spacesuit") {
      R(0, by, 31, 27, "W", inBody); R(0, by, 31, by, "S", inBody);                    // 하얀 우주복 + 목 테두리
      R(12, by + 2, 19, by + 5, "S", inBody); P(13, by + 3, "r"); P(15, by + 3, "j"); P(17, by + 3, "c"); P(18, by + 4, "v");   // 가슴 조종판
      R(3, by + 2, 6, by + 3, "B", inBody); R(25, by + 2, 28, by + 3, "B", inBody);   // 팔 파란 줄
    }
    if (id === "spacehelm") {
      for (let y = 0; y < 28; y++) for (let x = 0; x < 32; x++) { const d = Math.hypot((x + .5 - 16) / 15.6, (y + .5 - 13.5) / 13.4); if (d >= .9 && d <= 1.02 && y < ey.y + 5) P(x, y, "Q"); }   // 유리 헬멧 테두리
      R(5, Math.round(h + 1), 6, Math.round(h + 4), "L"); P(7, Math.round(h + 1), "L");   // 유리 반짝
      R(16, h - 6, 16, h - 2, "S"); E(16, h - 7, 1.4, 1.4, "r");                     // 안테나
    }
    if (id === "overalls") {
      R(0, by + 2, 31, 27, "D", inBody);                                              // 청바지 천
      R(9, by - 1, 10, by + 2, "D"); R(21, by - 1, 22, by + 2, "D");                  // 멜빵 끈
      R(12, by + 3, 19, by + 6, "d", inBody); P(9, by + 2, "c"); P(22, by + 2, "c");  // 앞주머니 · 단추
    }
    if (id === "raincoat") {
      R(0, by, 31, 27, "Y", inBody); R(15, by, 16, 27, "y", inBody);                   // 노란 우비 + 지퍼
      for (const yy of [by + 2, by + 4]) { P(14, yy, "k"); P(17, yy, "k"); }
    }
    // v48-3 👮 직업 옷
    if (id === "armyuni") {
      R(0, by, 31, 27, "G", inBody);
      for (const [x, y, rx, ry, c] of [[5, by + 2, 2.6, 1.4, "A"], [12, by + 4, 2.2, 1.2, "T"], [20, by + 2, 2.8, 1.3, "A"], [26, by + 4.5, 2.2, 1.2, "T"], [9, by + 6, 2.4, 1.2, "A"], [17, by + 6.5, 2.6, 1.2, "A"], [24, by + 7, 2, 1, "T"], [3, by + 5, 1.6, 1, "T"]]) E(x, y, rx, ry, c, inBody);
      R(13, by, 18, by, "A", inBody); R(9, by + 2, 11, by + 4, "A", inBody); R(20, by + 2, 22, by + 4, "A", inBody);
    }
    if (id === "armycap") {
      E(16, h, 9, 4.8, "G", (x, y) => y <= h); R(7, h, 25, h + 1, "A");
      for (const [x, y, c] of [[12, h - 2, "A"], [18, h - 3, "T"], [21, h - 1, "A"], [14, h - 4, "T"], [10, h - 1, "T"]]) { P(x, y, c); P(x + 1, y, c); }
    }
    if (id === "policeuni") {
      R(0, by, 31, 27, "P", inBody);
      for (let y = by; y <= by + 3; y++) R(16 - (by + 3 - y), y, 15 + (by + 3 - y), y, "U", inBody);   // 셔츠 V넥
      R(15, by + 1, 16, by + 5, "N", inBody);                                                         // 넥타이
      E(10.5, by + 3, 1.5, 1.7, "c", inBody); P(10, by + 2.6, "w");                                   // 배지
      for (const y of [by + 6, by + 8]) P(15.5, y, "c");
      R(21, by + 3, 23, by + 4, "U", inBody);                                                         // 이름표
    }
    if (id === "policecap") {
      E(16, h - 2.2, 9.5, 3.2, "P", (x, y) => y <= h - 1); R(7, h - 1, 25, h, "k"); R(9, h + 1, 23, h + 1, "k");
      E(16, h - 2.4, 1.6, 1.6, "c"); P(16, h - 3, "w");
    }
    if (id === "fireuni") {
      R(0, by, 31, 27, "F", inBody);
      R(0, by + 3, 31, by + 3, "E", inBody); R(0, by + 4, 31, by + 4, "C", inBody); R(0, by + 7, 31, by + 7, "E", inBody);   // 반사띠
      R(15, by, 16, 27, "a", inBody); R(0, by, 31, by, "O", inBody);
    }
    if (id === "firehelm") {
      E(16, h, 9, 5, "r", (x, y) => y <= h); E(16, h + .7, 12.5, 1.6, "R"); R(16, h - 5, 16, h - 1, "R");
      E(16, h - 2, 2.2, 2.6, "c"); P(16, h - 2.5, "O");
    }
    if (id === "rainhat") { E(16, h - .5, 7, 3.2, "Y", (x, y) => y <= h); E(16, h + .6, 12, 1.6, "Y"); R(9, h, 23, h, "y"); }
    if (id === "sweater") {
      R(0, by, 31, 27, "r", inBody); R(0, by, 31, by, "R", inBody);
      const Pc = (x, y, c) => inBody(x, y) && P(x, y, c);
      for (let x = 2; x < 31; x += 4) { Pc(x, by + 3, "w"); Pc(x + 1, by + 2, "w"); Pc(x + 1, by + 4, "w"); Pc(x + 2, by + 3, "w"); }   // 눈꽃 무늬
    }
    if (id === "beanie") {
      E(16, h, 8.5, 4.4, "r", (x, y) => y <= h); R(7, h - 1, 25, h + 1, "R");
      for (let x = 9; x < 24; x += 3) P(x, h - 3, "R"); E(16, h - 5, 1.8, 1.8, "w");
    }
    if (id === "snowtiara") {                            // v52 🎫 12월 시즌 패스: 얼음빛 티아라 + 가운데 눈꽃
      R(10, h - 1, 22, h, "j"); R(10, h, 22, h, "W");
      for (const [x, t] of [[11, 3], [13, 2], [19, 2], [21, 3]]) R(x, h - 1 - t, x, h - 1, "j");
      R(15, h - 6, 17, h - 1, "j"); P(16, h - 7, "W"); P(14, h - 4, "W"); P(18, h - 4, "W"); P(16, h - 4, "w"); P(16, h - 2, "W"); P(11, h - 4, "W"); P(21, h - 4, "W");
    }
    if (id === "sprout") { R(8, h, 24, h, "v"); R(15, h - 3, 16, h - 1, "v"); E(13.4, h - 4, 2.4, 1.4, "v"); E(18.6, h - 4.6, 2.4, 1.4, "v"); P(13, h - 4.5, "w"); }
    // v47 🛍 주간 한정
    if (id === "halo") { for (let x = 9; x <= 23; x++) for (let y = h - 7; y <= h - 3; y++) { const d = Math.hypot((x + .5 - 16) / 6.6, (y + .5 - (h - 5)) / 1.9); if (d >= .62 && d <= 1.05) P(x, y, "y"); } }
    if (id === "devil") { for (const [cx, dir] of [[10, -1], [22, 1]]) { R(cx - 1, h - 1, cx + 1, h, "r"); R(cx - 1 + dir, h - 3, cx + dir, h - 2, "r"); P(cx + dir * 2, h - 4, "r"); } }
    if (id === "cherry") { E(21, h + .5, 1.8, 1.8, "r"); E(25, h + 1, 1.8, 1.8, "r"); R(22, h - 3, 22, h - 1, "v"); R(24, h - 3, 24, h - 1, "v"); R(22, h - 4, 25, h - 4, "v"); P(21, h - .2, "w"); }
    if (id === "mustache") { const y = Math.round(ey.y + 3.6); for (const d of [-1, 1]) { R(16 + d * 1, y, 16 + d * 4, y, "a"); R(16 + d * 4, y - 1, 16 + d * 5, y - 1, "a"); R(16 + d * 1, y + 1, 16 + d * 3, y + 1, "a"); } R(15, y, 16, y, "a"); }
    if (id === "eyepatch") { E(ey.r, ey.y, 3, 2.6, "k"); for (let x = 2; x < 30; x++) { const y = Math.round(ey.y - 2.4 + (x - ey.r) * -.18); if (Math.abs(x - ey.r) > 2.6) P(x, y, "k"); } }
    if (id === "bandana") { const n = Math.round(ey.y + 8); R(6, n, 26, n + 1, "r"); for (let i = 0; i < 4; i++) R(13 + i, n + 2 + i, 19 - i, n + 2 + i, "r"); P(10, n, "w"); P(15, n + 3, "w"); P(21, n, "w"); }
    if (id === "tuxedo") {
      const fr = SHAPE[k] === "frog", by = Math.round(ey.y + (fr ? 7 : 6.5)), inB = (x, y) => y >= by && inE(x, y, 16, fr ? 16 : 15.5, fr ? 14.6 : 14.2, fr ? 11.5 : 12.4);
      R(0, by, 31, 27, "k", inB); R(13, by, 18, 27, "w", inB); R(12, by, 12, by + 4, "K", inB); R(19, by, 19, by + 4, "K", inB);
      R(13, by, 14, by + 1, "r"); R(17, by, 18, by + 1, "r"); P(15, by + .5, "R"); P(16, by + .5, "R"); P(15.5, by + 3, "k"); P(15.5, by + 5, "k");
    }
    if (id === "flowerdress") {
      const fr = SHAPE[k] === "frog", by = Math.round(ey.y + (fr ? 7 : 6.5)), inB = (x, y) => y >= by && inE(x, y, 16, fr ? 16 : 15.5, fr ? 14.6 : 14.2, fr ? 11.5 : 12.4);
      R(0, by, 31, 27, "h", inB); R(0, by, 31, by, "w", inB);
      for (let x = 3; x < 30; x += 5) for (const yy of [by + 2, by + 5]) { const xx = x + (yy === by + 5 ? 2 : 0); if (inB(xx, yy)) { P(xx, yy, "y"); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) inB(xx + dx, yy + dy) && P(xx + dx, yy + dy, "w"); } }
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
  }, { r: "#ef4f5a", R: "#b8323d", p: "#ff6fa8", c: "#ffd93f", w: "#ffffff", s: "#f2d27a", b: "#ef6f5c", y: "#ffcf3f", g: "#ff6b8a", j: "#6fd8ff", f: "#5a3a2c", k: "#26202a", L: "#ffffff", n: "#3f4d8c", N: "#2c3666", h: "#ff5c8a", v: "#6fbf6a", a: "#9a6a42", W: "#f4f6fa", S: "#b9c2cf", B: "#5f8fd6", Q: "#9fd8ff", D: "#5a7fc0", d: "#4a6aa8", Y: "#ffd23f", K: "#4a4552", G: "#7c8b4c", A: "#55633a", T: "#b3a26e", P: "#2f3e6e", U: "#a9cbec", F: "#c9a35a", E: "#e8f04a", C: "#d6dae1", O: "#e2552f", z: "#ff6b6b" },
  { flat: "fkLpcwyRNz", outline: !["glasses", "sunglasses", "heartglass", "spacehelm"].includes(id), noOut: "" });
  const inner = svg.replace(/^<svg[^>]*>|<\/svg>$/g, "");
  // v48-4 🐸 개구리는 눈이 머리 위로 튀어나와서 모자가 눈을 가림 → 모자만 반 크기로 줄여서 두 눈 사이에 앉히기 (우주 헬멧은 그대로)
  if (SHAPE[k] === "frog" && ACCS[id].slot === "hat" && id !== "spacehelm") return `<g transform="translate(16 ${h - .2}) scale(.58) translate(-16 ${-h})">${inner}</g>`;
  return inner;
}
function sprA(k, sleep, acc) {
  const base = spr(k, sleep);
  if (!acc || (!acc.hat && !acc.face && !acc.neck && !acc.body)) return base;
  return base.replace("</svg>", accRects(k, acc.body) + accRects(k, acc.neck) + accRects(k, acc.face) + accRects(k, acc.hat) + "</svg>");
}
/* =========================================================
   v55 😊 표정 시스템: 기존 스프라이트의 눈·입·볼 위에 덧그림 (모든 동물 공통 · 눈 위치는 그림에서 자동으로 찾음)
   ========================================================= */
const MOODS = {
  normal:  { n: "기본",   when: "평소" },
  happy:   { n: "행복",   when: "행복 80↑ · 다른 수치도 다 괜찮을 때" },
  love:    { n: "사랑",   when: "쓰다듬기 직후 · 좋아하는 간식" },
  sleepy:  { n: "졸림",   when: "기운 25↓ · 밤 늦게" },
  hungry:  { n: "배고픔", when: "배부름 30↓" },
  sad:     { n: "슬픔",   when: "행복 30↓" },
  grumpy:  { n: "찡그림", when: "청결 25↓ (더러울 때)" },
  sulky:   { n: "삐짐",   when: "3일 넘게 못 왔다가 들어왔을 때 (잠깐)" },
  shock:   { n: "놀람",   when: "선물 상자 · 레벨 업 · 큰 물고기" },
  sick:    { n: "아픔",   when: "감기 걸렸을 때" },
};
const faceCache = {};
function sprPix(svg) {
  const m = {};
  for (const r of svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="([^"]+)"/g)) {
    const x = +r[1], y = +r[2], w = +r[3], h = +r[4];
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) m[(x + i) + "," + (y + j)] = r[5];
  }
  return m;
}
function faceRects(k, mood) {
  if (!mood || mood === "normal" || !MOODS[mood]) return "";
  const key = k + ":" + mood; if (faceCache[key] != null) return faceCache[key];
  const px = sprPix(spr(k, false)), at = (x, y) => px[x + "," + y];
  const EYE = "#2b1d1f", MOUTH = "#7a3b3b";
  const box = side => {                                   // 눈 테두리 상자 (왼쪽/오른쪽)
    let x0 = 99, x1 = -1, y0 = 99, y1 = -1;
    for (const kk in px) { if (px[kk] !== EYE) continue; const [x, y] = kk.split(",").map(Number); if (y > 20 || (side < 0 ? x >= 16 : x < 16)) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < 0 ? null : { x0, x1, y0, y1 };
  };
  const L = box(-1), R = box(1); if (!L || !R) return (faceCache[key] = "");
  const out = {}, put = (x, y, c) => { out[x + "," + y] = c; };
  const fur = (b, y, side) => at(side < 0 ? b.x0 - 1 : b.x1 + 1, y) || at(side < 0 ? b.x1 + 1 : b.x0 - 1, y) || "#eaa35c";
  const clear = (b, side, from = 0) => { for (let y = b.y0 + from; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) put(x, y, fur(b, y, side)); };
  // 패턴: 왼쪽 눈 기준 좌표 (dx: 0=바깥쪽, 3=안쪽) → 오른쪽 눈은 좌우 반전
  const draw = (b, side, pts, c = EYE) => pts.forEach(([dx, dy]) => put(side < 0 ? b.x0 + dx : b.x1 - dx, b.y0 + dy, c));
  const both = (fn) => { fn(L, -1); fn(R, 1); };
  // 입 (ω) 영역
  let mx0 = 99, mx1 = -1, my0 = 99, my1 = -1;
  for (const kk in px) { if (px[kk] !== MOUTH) continue; const [x, y] = kk.split(",").map(Number); mx0 = Math.min(mx0, x); mx1 = Math.max(mx1, x); my0 = Math.min(my0, y); my1 = Math.max(my1, y); }
  const hasM = mx1 >= 0, mc = Math.round((mx0 + mx1) / 2), belly = hasM ? (at(mx0 - 1, my0) || at(mc, my1 + 1) || "#fde8cb") : null;
  const mouthClear = () => { if (!hasM) return; for (let y = my0; y <= my1 + 1; y++) for (let x = mx0 - 1; x <= mx1 + 1; x++) if (at(x, y) === MOUTH) put(x, y, belly); };
  const mouth = (pts, c = MOUTH) => { if (!hasM) return; mouthClear(); pts.forEach(([dx, dy]) => put(mc + dx, my0 + dy, c)); };
  const brow = (pts, c = "#3f2418") => both((b, side) => draw(b, side, pts.map(([dx, dy]) => [dx, dy - 2]), c));
  const cheeks = c => { for (const kk in px) { const [x, y] = kk.split(",").map(Number); const v = px[kk]; if (y < L.y1 || y > L.y1 + 4) continue; const r = parseInt(v.slice(1, 3), 16), g = parseInt(v.slice(3, 5), 16), bl = parseInt(v.slice(5, 7), 16); if (r > 220 && g < 175 && bl < 175 && r - g > 70) put(x, y, c); } };
  if (mood === "happy") { both((b, s) => { clear(b, s); draw(b, s, [[0, 3], [1, 2], [2, 2], [3, 3]]); }); mouth([[-2, 0], [-1, 1], [0, 1], [1, 1], [2, 0], [-1, 2], [0, 2]], MOUTH); if (hasM) { put(mc - 1, my0 + 2, "#e5707a"); put(mc, my0 + 2, "#e5707a"); } cheeks("#ff8a9a"); }
  if (mood === "love") { both((b, s) => { clear(b, s); draw(b, s, [[0, 1], [2, 1], [-1, 2], [0, 2], [1, 2], [2, 2], [3, 2], [0, 3], [1, 3], [2, 3], [1, 4]], "#ff4f7b"); draw(b, s, [[0, 2]], "#ffc2d2"); }); cheeks("#ff7f9a"); }
  if (mood === "sleepy") both((b, s) => { clear(b, s); draw(b, s, [[0, 3], [1, 3], [2, 3], [3, 3], [1, 4], [2, 4]]); });
  if (mood === "hungry") { brow([[1, 1], [2, 0], [3, 0]]); mouth([[-1, 0], [0, 0], [-1, 1], [0, 1]], "#4a2a2a"); if (hasM) { put(mc - 1, my0 + 1, "#e5707a"); put(mc + 1, my0 + 1, "#bfe6ff"); put(mc + 1, my0 + 2, "#bfe6ff"); } }
  if (mood === "sad") { brow([[0, 1], [1, 1], [2, 0], [3, 0]]); both((b, s) => draw(b, s, [[0, 5], [0, 6]], "#8fd0ff")); mouth([[-2, 1], [-1, 0], [0, 0], [1, 1]]); }
  if (mood === "grumpy") { both((b, s) => { clear(b, s); draw(b, s, [[1, 0], [2, 1], [3, 2], [2, 3], [1, 4]]); }); mouth([[-2, 1], [-1, 0], [0, 1], [1, 0], [2, 1]]); }
  if (mood === "sulky") { both((b, s) => { clear(b, s, 0); draw(b, s, [[0, 2], [1, 2], [2, 2], [3, 2], [0, 3], [1, 3], [2, 3], [3, 3], [1, 4], [2, 4]]); draw(b, s, [[1, 3]], "#ffffff"); }); brow([[0, 0], [1, 0], [2, 1], [3, 1]]); mouth([[-1, 0], [0, 0], [1, 0]]); cheeks("#ff6f7f"); }
  if (mood === "shock") { both((b, s) => draw(b, s, [[1, -1], [2, -1]])); mouth([[-1, 0], [0, 0], [-2, 1], [1, 1], [-1, 2], [0, 2]]); if (hasM) { put(mc - 1, my0 + 1, "#c0505a"); put(mc, my0 + 1, "#c0505a"); } }
  if (mood === "sick") { both((b, s) => { clear(b, s); draw(b, s, [[1, 0], [2, 0], [0, 1], [3, 1], [0, 2], [2, 2], [3, 3], [0, 3], [1, 4], [2, 4]]); }); mouth([[-2, 0], [-1, 1], [0, 0], [1, 1], [2, 0]]); cheeks("#bfe3a8"); put(R.x1 + 2, R.y0 - 3, "#8fd0ff"); put(R.x1 + 2, R.y0 - 2, "#8fd0ff"); put(R.x1 + 1, R.y0 - 2, "#8fd0ff"); put(R.x1 + 3, R.y0 - 2, "#8fd0ff"); put(R.x1 + 2, R.y0 - 1, "#8fd0ff"); }
  return (faceCache[key] = Object.entries(out).map(([kk, c]) => { const [x, y] = kk.split(","); return `<rect x="${x}" y="${y}" width="1" height="1" fill="${c}"/>`; }).join(""));
}
// v56 표정 연결: 상태 → 표정 (잠깐 표정은 setMood 로 몇 초)
let moodT = null;
function curMood() {
  if (!S || S.sleeping) return "normal";
  if (moodT && Date.now() < moodT.until) return moodT.m;
  if (S.sick) return "sick";
  if (S.energy < 25) return "sleepy";
  if (S.hunger < 30) return "hungry";
  if (S.clean < 25) return "grumpy";
  if (S.happy < 30) return "sad";
  if (S.happy >= 80 && S.hunger >= 50 && S.clean >= 50 && S.energy >= 50) return "happy";
  return "normal";
}
const liveM = (k, m, acc) => `<span class="lv2">${sprM(k, m, acc)}${["happy", "sleepy", "grumpy", "love", "sick"].includes(m) ? "" : `<span class="blinkL">${sprA(k, true, acc)}</span>`}</span>`;
let faceNow = "";
function paintFace(force) {
  if (!S || S.sleeping || !$("hamFlip")) return;
  const m = curMood(), key = S.breed + m + JSON.stringify(S.acc || {});
  if (!force && key === faceNow) return; faceNow = key;
  $("hamFlip").innerHTML = liveM(S.breed, m, S.acc || {});
}
function setMood(m, ms = 2000) { moodT = { m, until: Date.now() + ms }; paintFace(); clearTimeout(setMood.t); setMood.t = setTimeout(() => paintFace(), ms + 60); }
const sprM = (k, mood, acc) => { const b = spr(k, false), f = faceRects(k, mood); const s = f ? b.replace("</svg>", f + "</svg>") : b; return acc && (acc.hat || acc.face || acc.neck || acc.body) ? s.replace("</svg>", accRects(k, acc.body) + accRects(k, acc.neck) + accRects(k, acc.face) + accRects(k, acc.hat) + "</svg>") : s; };
const liveA = (k, acc) => `<span class="lv2">${sprA(k, false, acc)}<span class="blinkL">${sprA(k, true, acc)}</span></span>`;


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
/* v25 여러 기기·탭 충돌 방지: 저장할 때마다 rev(버전 번호)를 1씩 올리고,
   서버(규칙)는 "지금 서버 rev + 1" 인 저장만 받아줘 → 예전 화면이 최신 기록을 덮어쓰지 못함 */
const DEV_ID = Math.random().toString(36).slice(2, 8);
let lastRev = 0, adopting = false;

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
    svg: () => `<svg viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges"><rect width="160" height="90" fill="#1c1a33"/>${town(.15)}<rect x="44" y="24" width="72" height="50" fill="#f6d3b0"/><rect x="40" y="20" width="80" height="6" fill="#ff7f6b"/><rect x="50" y="10" width="60" height="11" rx="2" fill="#fff3c4"/><text x="80" y="18" text-anchor="middle" font-family="Jua, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif" font-size="7" fill="#6b4231">작은친구 입양센터</text><rect x="50" y="34" width="34" height="24" fill="#ffd27a"/><rect x="66" y="34" width="2" height="24" fill="#c98a6b"/><rect x="92" y="38" width="16" height="36" fill="#8a5a3c"/><rect x="104" y="56" width="2" height="2" fill="#ffd27a"/><rect y="74" width="160" height="16" fill="#3a3550"/><rect x="48" y="74" width="40" height="4" fill="#ffd27a" opacity=".35"/></svg>`, rain: 40 },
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
  try { localStorage.setItem("seenPrologue_" + (uid || ""), "1"); } catch (e) {}   // v40: 계정마다 (계정 삭제 후 새로 시작하면 다시 보여)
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
  $("species").innerHTML = Object.entries(SPECIES).filter(([, v]) => v.cat === cat && !v.rare).map(([k, v]) =>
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
  if (hasBad(nm) || hasBad(ow)) { toast("그 이름은 쓸 수 없어 🙏 고운 이름으로 지어줘"); return; }
  const now = Date.now(), keys = Object.keys(TRAITS), trait = keys[Math.floor(Math.random() * keys.length)];
  S = { owner: ow, name: nm, breed: pick, trait, hunger: 80, happy: 80, clean: 90, energy: 100, seeds: 20, coins: 0, coinMig: true, exp: 0,
        born: now, last: now, lastDaily: today(), sleeping: false, log: [], ...(pendingAgree ? { agree: pendingAgree } : {}), ...(pendingInviter && pendingInviter !== uid ? { invitedBy: pendingInviter, invitedByName: pendingInviterName } : {}) };
  addLog(`${nm}(이)를 입양했어요! 성격은 ${trait}`);
  save(true); startGame();
  toast(`${nm}(이)가 가족이 됐어! 🌻 씨앗 20개 받았어`);
});

/* ===== 저장 ===== */
function save(now) { clearTimeout(saveT); if (now) flush(); else saveT = setTimeout(flush, 1200); }
// Firestore는 값이 undefined인 칸이 있으면 저장을 통째로 거부 → 저장 전에 빼기
const noUndef = o => Array.isArray(o) ? o.map(noUndef) : o && typeof o === "object" && o.constructor === Object ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, noUndef(v)])) : o;
let saveFails = 0, lastSavedAt = 0;
async function flush() {
  if (wiping) return;                                     // v37: 계정 삭제 중엔 저장 멈춤
  if (!S || !ref || adopting || (maintLock && !maintSaveOK)) return;   // v31: 서버 점검 중엔 저장 멈춤 (점검 보상 기운만 따로 저장)
  if (writing) { pending = true; return; }
  writing = true;
  if (S.pet2 || S.family) famTrack();                  // v34: 오늘 행복 기록 (아기 판정용)
  const next = noUndef({ ...S, rev: lastRev + 1, dev: DEV_ID, ver: APP_VERSION }); next.svT = serverTimestamp();   // v57-26: 서버 시각 (규칙에서 시간당 늘어나는 양 제한)
  const pub = noUndef(pubOf(next)), pj = JSON.stringify(pub);   // v38: 친구들이 보는 공개 요약은 바뀌었을 때만 같이 저장
  try {
    if (pj !== lastPubJ) { const b = writeBatch(db); b.set(ref, next); b.set(doc(db, "pub", uid), pub); await b.commit(); lastPubJ = pj; }
    else await setDoc(ref, next);
    lastRev = next.rev; S.rev = next.rev; S.dev = DEV_ID; lastSavedAt = Date.now();
  }
  catch (e) {
    console.error(e);
    if (e.code === "permission-denied") await syncFromServer();     // 다른 기기에서 더 최신 기록이 저장됨
    else { saveFails++; if (!navigator.onLine || e.code === "unavailable") { netState(false); pending = true; } else toast("저장 실패… 잠시 후 다시 시도할게"); }
  }
  writing = false;
  if (pending) { pending = false; flush(); }
}
async function syncFromServer() {
  try {
    const snap = await getDoc(ref);
    if (snap.exists() && (snap.data().rev || 0) !== lastRev) adoptRemote(snap.data());
    else { toast("⏳ 잠깐 저장이 밀렸어 · 곧 다시 저장할게"); clearTimeout(syncFromServer.t); syncFromServer.t = setTimeout(() => save(true), 30000); }   // v57-26: 짧은 시간에 너무 많이 늘면 규칙이 막음 → 시간이 지나면 저장돼
  } catch (e) { console.error(e); }
}
function adoptRemote(d) {               // 더 최신 기록(다른 기기·탭)으로 바꾸기
  adopting = true; clearTimeout(saveT); pending = false;
  S = { ...d }; lastRev = d.rev || 0;
  adopting = false;
  render(); subFriends(); rebuildRows();
  toast("🔄 다른 기기에서 플레이한 최신 기록으로 불러왔어!");
}
/* v36 ⚙️ 설정: 화면 모드 · 저데이터 · 달력 자동 열기 */
function openSettings() {
  const cur = document.documentElement.dataset.theme || "light";
  openModal("⚙️ 설정", `<div class="setList">
    <div class="setRow"><div><b>🌗 화면 모드</b><small>어둡게는 밤에 눈이 편해 · 기기 따라는 휴대폰 설정대로</small></div>
      <div class="seg" id="setTheme">${THEMES.map(([k, n]) => `<button data-v="${k}" aria-pressed="${cur === k}">${n}</button>`).join("")}</div></div>
    <div class="setRow"><div><b>🔠 글자 크기</b><small>글씨랑 버튼 크기 (방 그림은 그대로)</small></div>
      <div class="seg" id="setFs">${VIEW_FS.map(([k, n]) => `<button data-v="${k}" aria-pressed="${viewPref.fs === k}">${n}</button>`).join("")}</div></div>
    <div class="setRow"><div><b>🐢 움직임 줄이기</b><small>통통 튀는 애니메이션을 멈춰 · 어지러울 때</small></div>
      <button class="tgl" id="setMotion" aria-pressed="${!!viewPref.motion}"><i></i></button></div>
    <div class="setRow"><div><b>🔍 진한 글씨 · 테두리</b><small>흐린 글씨를 진하게, 테두리를 또렷하게</small></div>
      <button class="tgl" id="setHc" aria-pressed="${!!viewPref.hc}"><i></i></button></div>
    <h4 class="setH">🔊 소리 · 진동</h4>
    <div class="setRow"><div><b>🔊 효과음</b><small>냠냠 · 코인 띵 · 레벨 업 빠밤 · 버스 빵빵 소리가 나요</small></div>
      <button class="tgl" id="setSfx" aria-pressed="${!!viewPref.sfx}"><i></i></button></div>
    <div class="setRow setVol${viewPref.sfx ? "" : " off"}"><div><b>🎚 소리 크기</b><small id="setVolN">${viewPref.vol}%</small></div>
      <input type="range" id="setVol" min="0" max="100" step="5" value="${viewPref.vol}" ${viewPref.sfx ? "" : "disabled"} aria-label="소리 크기"></div>
    <div class="setRow"><div><b>📳 진동</b><small>${navigator.vibrate ? "밥 주기 · 레벨 업 · 낚시할 때 드르륵 울려요" : (IN_APP ? "이 기기는 진동을 지원하지 않아요" : "이 기기(브라우저)는 진동을 지원하지 않아요")}</small></div>
      <button class="tgl" id="setVib" aria-pressed="${!!viewPref.vib}" ${navigator.vibrate ? "" : "disabled"}><i></i></button></div>
    <div class="setRow${viewPref.vib && navigator.vibrate ? "" : " off"}"><div><b>💪 진동 세기</b></div>
      <div class="seg" id="setVibS">${VIB_S.map(([k, n]) => `<button data-v="${k}" aria-pressed="${viewPref.vibS === k}" ${viewPref.vib && navigator.vibrate ? "" : "disabled"}>${n}</button>`).join("")}</div></div>
    <h4 class="setH">⚙️ 기타</h4>
    <div class="setRow"><div><b>📶 저데이터 모드</b><small>랭킹은 5분마다 새로고침 · 광장·도시·낚시터는 들어가 있는 동안만 실시간</small></div>
      <button class="tgl" id="setLow" aria-pressed="${lowData}"><i></i></button></div>
    <div class="setRow"><div><b>📅 출석 달력 자동으로 열기</b><small>날짜가 바뀌고 처음 들어오면 달력이 떠</small></div>
      <button class="tgl" id="setCal" aria-pressed="${calAutoOn}"><i></i></button></div>
    <div class="setRow"><div><b>🔔 알림</b><small>${notifState().t}</small></div>
      <button class="tgl" id="setNotif" aria-pressed="${notifOn()}" ${notifState().ok ? "" : "disabled"}><i></i></button></div>
    <p class="mnote">위 설정은 이 기기에만 저장돼 (휴대폰·컴퓨터 따로)</p>
    <div class="setRow"><div><b>📖 도움말</b><small>키우기 · 입양 · 낚시터 · 광장 · 친구 · 설정 · 자주 묻는 질문</small></div><button class="ghost" id="setHelp">보기</button></div>
    <h4 class="setH">🔐 계정 · 안전</h4>
    <div class="setRow"><div><b>🏠 내 방 구경</b><small>${S?.roomOpen === "friends" ? "친구만 놀러 올 수 있어요" : "광장·랭킹에서 만난 누구나 놀러 올 수 있어요"}</small></div>
      <div class="seg" id="setRoom"><button data-v="all" aria-pressed="${S?.roomOpen !== "friends"}">모두</button><button data-v="friends" aria-pressed="${S?.roomOpen === "friends"}">친구만</button></div></div>
    <div class="setRow"><div><b>🚫 차단 목록</b><small>차단한 사람의 수다·한마디·모습이 보이지 않아요</small></div><button class="ghost" id="setBlk">${(S?.blocked || []).length}명 관리</button></div>
    <div class="setRow"><div><b>📄 이용약관 · 운영정책</b></div><a class="ghost setLink" href="/terms.html" target="_blank" rel="noopener">보기</a></div>
    <div class="setRow"><div><b>🔒 개인정보처리방침</b></div><a class="ghost setLink" href="/privacy.html" target="_blank" rel="noopener">보기</a></div>
    <div class="setRow"><div><b>✏️ 내 닉네임</b><small>${esc(S?.owner || "")}네 · 무료로 바꿀 수 있어요</small></div><button class="ghost" id="setName">바꾸기</button></div>
    <div class="setRow"><div><b>🚪 로그아웃</b><small>이 기기에서 로그아웃해요 (기록은 그대로 남아요)</small></div><button class="ghost" id="setOut">로그아웃</button></div>
    <div class="setRow"><div><b>🗑 계정·데이터 삭제</b><small>내 아이·기록·계정을 영구 삭제해요 (되돌릴 수 없어요)</small></div><button class="ghost danger" id="setDel">삭제하기</button></div>
    <p class="mnote">🌤 날씨 정보: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0) · 햄찌 키우기 ${APP_VERSION} · 만든 사람 ${DEV_NAME}</p></div>`);
  $("setBlk").onclick = openBlockList;
  $("setFs").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; viewPref.fs = b.dataset.v; applyView(); openSettings(); };
  $("setMotion").onclick = () => { viewPref.motion = !viewPref.motion; applyView(); openSettings(); };
  $("setHc").onclick = () => { viewPref.hc = !viewPref.hc; applyView(); openSettings(); };
  const keepScroll = fn => () => { const b = $("mBody"), y = b?.scrollTop || 0; fn(); requestAnimationFrame(() => { if ($("mBody")) $("mBody").scrollTop = y; }); };
  $("setSfx").onclick = keepScroll(() => { viewPref.sfx = !viewPref.sfx; applyView(); openSettings(); if (viewPref.sfx) { actxGet(); sfx("coin"); } });
  $("setVol").oninput = e => { viewPref.vol = +e.target.value; $("setVolN").textContent = viewPref.vol + "%"; };
  $("setVol").onchange = () => { applyView(); sfx("coin"); };
  $("setVib").onclick = keepScroll(() => { viewPref.vib = !viewPref.vib; applyView(); openSettings(); haptic("pop"); });
    $("setVibS").addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (!b) return; const y = $("mBody").scrollTop; viewPref.vibS = b.dataset.v; applyView(); openSettings(); $("mBody").scrollTop = y; haptic("lvup"); });
  if ($("setHelp")) $("setHelp").onclick = () => openHelp();
  if ($("setRoom")) $("setRoom").onclick = e => { const b = e.target.closest("[data-v]"); if (!b || !S) return; S.roomOpen = b.dataset.v; save(true); toast(S.roomOpen === "friends" ? "🔒 이제 친구만 놀러 올 수 있어요" : "🏠 누구나 놀러 올 수 있어요"); openSettings(); };
  $("setNotif").onclick = async () => { await toggleNotif(); if (!$("modal").hidden && $("setNotif")) openSettings(); };
  $("setDel").onclick = openDeleteAccount;
  if ($("setName")) $("setName").onclick = () => S ? openOwnerName() : toast("먼저 입양부터 해줘");
  $("setOut").onclick = () => { if (confirm("로그아웃할까요?")) $("logoutBtn").click(); };
  $("setTheme").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; document.documentElement.dataset.theme = b.dataset.v; try { localStorage.setItem("theme", b.dataset.v); } catch (er) { } paintTheme(); openSettings(); };
  $("setLow").onclick = () => { lowData = !lowData; try { localStorage.setItem("lowData", lowData ? "1" : "0"); } catch (er) { } paintLow(); syncRowsMode(); openSettings(); toast(lowData ? "📶 저데이터 모드 ON" : "📶 저데이터 모드 OFF"); };
  $("setCal").onclick = () => { calAutoOn = !calAutoOn; try { localStorage.setItem("calAuto", calAutoOn ? "1" : "0"); } catch (er) { } openSettings(); };
}
document.getElementById("setBtn")?.addEventListener("click", openSettings);
/* v35 📶 저데이터 모드 (이 기기에만 저장) */
let lowData = (() => { try { return localStorage.getItem("lowData") === "1"; } catch (e) { return false; } })();
function paintLow() {
  const b = document.getElementById("lowBtn"); if (!b) return;
  b.dataset.on = lowData ? "1" : "0";
  b.innerHTML = `<span class="ldIco">📶</span><span>${lowData ? "저데이터 ON" : "저데이터"}</span>`;
  const r = document.getElementById("rankRefresh"); if (r) r.hidden = !lowData;
}
document.getElementById("lowBtn")?.addEventListener("click", () => {
  lowData = !lowData; try { localStorage.setItem("lowData", lowData ? "1" : "0"); } catch (e) { }
  paintLow(); syncRowsMode();
  toast(lowData ? "📶 저데이터 모드 ON · 랭킹은 5분마다 새로고침돼 (광장·도시·낚시터는 들어가 있는 동안만 실시간)" : "📶 저데이터 모드 OFF · 다시 실시간이야");
});
/* v31 🌗 화면 모드 */
const THEMES = [["light", "☀️ 밝게"], ["dark", "🌙 어둡게"], ["auto", "📱 기기 따라"]];
function paintTheme() {
  const cur = document.documentElement.dataset.theme || "light", t = THEMES.find(x => x[0] === cur) || THEMES[0];
  const b = document.getElementById("themeBtn"); if (!b) return;
  const [ic, ...rest] = t[1].split(" "), nm = rest.join(" ");
  b.dataset.mode = cur;
  b.innerHTML = `<span class="tsLbl">화면</span><span class="tsTrack"><i class="tsKnob">${ic}</i></span><span class="tsName">${nm}</span>`;
}
document.getElementById("themeBtn")?.addEventListener("click", () => {
  const cur = document.documentElement.dataset.theme || "light", i = THEMES.findIndex(x => x[0] === cur), nx = THEMES[(i + 1) % THEMES.length];
  document.documentElement.dataset.theme = nx[0]; try { localStorage.setItem("theme", nx[0]); } catch (e) { }
  paintTheme(); toast(`화면 모드: ${nx[1]}`);
});
paintTheme(); setTimeout(paintLow, 0);
/* v32 🐛 버그 제보: 최근 에러 기억해두기 (제보할 때 자동으로 붙음) */
const ERRS = [];
const pushErr = m => { ERRS.unshift(`${new Date().toLocaleTimeString("ko-KR", { hour12: false })} ${String(m).slice(0, 160)}`); ERRS.length = Math.min(ERRS.length, 6); };
window.addEventListener("error", e => pushErr(e.message + (e.filename ? ` @${e.filename.split("/").pop()}:${e.lineno}` : "")));
window.addEventListener("unhandledrejection", e => pushErr("Promise: " + (e.reason?.code || e.reason?.message || e.reason)));
{ const ce = console.error.bind(console); console.error = (...a) => { try { pushErr(a.map(x => x?.code || x?.message || (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); } catch (e) { } ce(...a); }; }
function addLog(m) { S.log = [{ t: Date.now(), m }, ...(S.log || [])].slice(0, 20); }

/* v30 🌻 씨앗 통계: 어디서 벌고 어디에 썼는지 (최근 14일 · 운영자 대시보드에서 합산) */
const SEED_SRC = {
  game: "🎮 미니게임", fish: "🎣 낚시", explore: "🎒 탐험", chest: "🎁 보물 상자", cal: "📅 출석 달력", daily: "☀️ 출석 보너스",
  mission: "📋 미션", lvup: "🎉 레벨 업", visit: "🏠 친구 집", mail: "📬 선물함", event: "⛄ 이벤트", ghost: "👻 운영자 찾기", garden: "🌻 텃밭", request: "🏘 주민 의뢰",
  shop: "🛋 가구·옷·벽지", bus: "🚌 버스비", toy: "🧸 장난감", family: "🏡 독립 보상", snack: "🍪 간식", special: "🛒 특별 아이템", rod: "🛠 낚싯대", feed: "🍚 밥", gift: "🎁 친구 선물", hospital: "🏥 동물병원"
};
function seedLog(n, src) {
  n = Math.round(n); if (!n || !S) return;
  const k = dayKey(); S.sst = S.sst || {};
  const d = S.sst[k] = S.sst[k] || { e: {}, s: {} }, b = n > 0 ? d.e : d.s;
  b[src] = (b[src] || 0) + Math.abs(n);
  const ks = Object.keys(S.sst).sort(); while (ks.length > 14) delete S.sst[ks.shift()];
}
function addSeeds(n, src) { n = Math.round(+n || 0); S.seeds += n; seedLog(n, src); if (n > 0 && src !== "coin") try { flyFx("seed", n); } catch (e) { } }
/* v45 🪙 코인: 꾸미기·옷·특별 아이템은 코인, 밥·간식·미니게임·낚싯대 같은 돌보기는 씨앗
   코인은 🐟 물고기 팔기 · 🏘 주민 의뢰 · 📅 출석으로 벌어 */
const COIN = "🪙", DAILY_COIN = 3;
// v47-3: 코인 가격은 5 단위로 딱 떨어지게 (10 · 15 · 25 · 100 · 125 …) · 예전 씨앗 가격 × 0.8, 최소 10
const nice5 = n => Math.max(10, Math.ceil((+n || 0) / 5) * 5);
/* v57-9 📅 오늘의 특별한 날 (요일 테마) — 날마다 하나씩 보너스 */
const DAY_TH = [
  { k: "care",   i: "🐹", n: "돌봄 데이",  d: "밥 · 청소 · 쓰다듬기 경험치 2배" },
  { k: "fish",   i: "🎣", n: "낚시 데이",  d: "낚시 씨앗 2배" },
  { k: "job",    i: "💼", n: "알바 데이",  d: "알바비 +50%" },
  { k: "bug",    i: "🦋", n: "곤충 데이",  d: "희귀 · 전설 곤충이 2배 잘 나와요" },
  { k: "garden", i: "🌻", n: "텃밭 데이",  d: "해바라기 수확 씨앗 2배 · 황금 해바라기 2배" },
  { k: "shop",   i: "🛒", n: "쇼핑 데이",  d: "상점 코인 가격 15% 할인" },
  { k: "game",   i: "🎮", n: "놀이 데이",  d: "미니게임 씨앗 2배" }
];
let devTh = null;                                       // 운영자 미리보기용 (요일 바꿔보기)
const dayThI = () => devTh ?? new Date().getDay();
const dayTh = () => DAY_TH[dayThI()].k;
const thOn = k => dayTh() === k;
const thTag = k => thOn(k) ? `<p class="thTag">${DAY_TH[dayThI()].i} 오늘은 <b>${DAY_TH[dayThI()].n}</b>! ${DAY_TH[dayThI()].d}</p>` : "";
const coinP = p => nice5((+p || 0) * .8 * (thOn("shop") ? .85 : 1));
function coinLog(n, src) {                                 // v55-2 🪙 코인 내역 (씨앗 sst 와 같은 모양 · 최근 14일)
  n = Math.round(n); if (!n || !S) return;
  const k = dayKey(); S.cst = S.cst || {};
  const d = S.cst[k] = S.cst[k] || { e: {}, s: {} }, b = n > 0 ? d.e : d.s;
  b[src] = (b[src] || 0) + Math.abs(n);
  const ks = Object.keys(S.cst).sort(); while (ks.length > 14) delete S.cst[ks.shift()];
}
function addCoins(n, src = "etc") { n = Math.round(+n || 0); const was = S.coins || 0; S.coins = Math.max(0, was + n); coinLog(S.coins - was, src); if (n > 0) try { flyFx("coin", n); } catch (e) { } }
const COIN_MIG_MAX = 5000;                                      // 한 번에 늘 수 있는 양(규칙) 안쪽으로
// v46-7: 코인 바꾸기 창 (preview = 운영자 미리보기 · 눌러도 아무것도 안 바뀜)
function coinAskModal(preview) {
  const half = Math.floor((S.seeds || 0) / 2), c = Math.min(COIN_MIG_MAX, Math.floor(half / 5));
  openModal("🪙 새 화폐 '코인'이 생겼어!", `${preview ? `<p class="mnote" style="color:#c0503f">👀 운영자 미리보기 · 눌러도 실제로는 안 바뀌어</p>` : ""}<p class="mnote">이제 <b>🎀 옷 · 🛋 가구 · 🖼 벽지 · 🏗 집 확장 · ✨ 특별 아이템</b>은 <b>🪙 코인</b>으로 사.<br>
    🌻 씨앗은 그대로 밥 · 간식 · 낚싯대 · 미니게임에 써.</p>
    <div class="coinAsk"><div><small>지금 씨앗</small><b>🌻 ${S.seeds}</b></div><span>→</span><div><small>바꾸면</small><b>🌻 ${S.seeds - c * 5} + 🪙 ${c}</b></div></div>
    <p class="mnote">씨앗 <b>절반(${c * 5}개)</b>을 <b>5개 = 🪙1</b>로 바꿔줄게. <b>지금 한 번만</b> 고를 수 있어!<br>안 바꿔도 🐟 물고기 팔기 · 🏘 주민 의뢰 · 📅 출석 · 🏦 은행으로 코인을 모을 수 있어.</p>
    <div class="mrow">${c ? `<button class="go" id="cmYes">🪙 바꿀래! (+${c})</button>` : ""}<button class="ghost" id="cmNo">${c ? "안 바꿀래" : "알겠어"}</button></div>`);
  const done = yes => {
    if (preview) { toast(`👀 미리보기라 그대로야 (${yes ? "바꿀래" : "안 바꿀래"} 눌렀을 때 창)`); closeModal(); return; }
    if (S.coinMig) return closeModal();
    const c2 = Math.min(COIN_MIG_MAX, Math.floor(Math.floor((S.seeds || 0) / 2) / 5));
    if (yes && c2) { addCoins(c2, "exchange"); addSeeds(-c2 * 5, "coin"); addLog(`🪙 씨앗 ${c2 * 5}개를 코인 ${c2}개로 바꿨어요`); toast(`🪙 코인 ${c2}개 받았어! 옷가게·가구점에서 써봐`); }
    else toast("🪙 코인은 물고기를 팔아서 모아보자 🎣");
    S.coinMig = true; render(); save(true); closeModal();
  };
  if ($("cmYes")) $("cmYes").onclick = () => done(true);
  $("cmNo").onclick = () => done(false);
}
function coinMigrate() {                                        // v45-2: 기존 유저는 먼저 물어보고 바꿔주기
  if (S.coinMig) { S.coins ??= 0; return; }
  S.coins ??= 0;
  const ask = () => {
    if (!S || S.coinMig) return;
    if (!$("modal").hidden || $("agreeGate") || plazaOn || cityOn) { setTimeout(ask, 2000); return; }
    coinAskModal(false);
  };
  setTimeout(ask, 1000);
}


/* ===== 시간 흐름 (최대 48시간치) ===== */
/* v30 🤒 감기: 청결 20 밑으로 6시간 넘게 있으면 걸림 → 🏥 동물병원에서 진료 */
const DIRTY_LV = 20, SICK_AFTER = 6 * 3600e3, CURE_PRICE = 40, VIT_PRICE = 20, VIT_DAYS = 3;
function sickTick(p, from, now, c0, rate) {            // rate: 1분에 청결이 줄어드는 양
  if (p.clean >= DIRTY_LV) { p.dirtySince = null; return; }
  if (!p.dirtySince) p.dirtySince = c0 >= DIRTY_LV && rate > 0 ? Math.min(now, from + (c0 - DIRTY_LV) / rate * 60000) : now;
  if (p.sick || (p.vit || 0) > now) return;
  if (now - p.dirtySince >= SICK_AFTER) {
    p.sick = { t: p.dirtySince + SICK_AFTER };
    addLog(`🤒 ${p.name}가 꼬질꼬질해서 감기에 걸렸어요… 도시 🏥 동물병원에 데려가 줘`);
    if (p === S) setTimeout(() => toast(`🤒 ${S.name}가 감기에 걸렸어! 도시 🏥 동물병원에 데려가 줘`), 800);
  }
}
/* v32 ⚖️ 서버 점검 시간: 좋은 건 그대로(잠 회복·탐험), 나쁜 건 멈춤(배부름·행복·청결 감소, 감기 타이머) */
let maintWin = null;                                   // { s: 시작, e: 끝(진행 중이면 Infinity) }
const setMaintWin = m => { maintWin = m?.t ? { s: m.t, e: m.on ? Infinity : (m.end || m.t) } : null; };
const frozenMs = (a, b) => maintWin ? Math.max(0, Math.min(b, maintWin.e) - Math.max(a, maintWin.s)) : 0;
function decay() {
  const now = Date.now(), m = Math.min((now - S.last) / 60000, 60 * 48), T = tr();
  if (m <= 0) return;
  const fz = frozenMs(S.last, now), mBad = Math.max(0, m - fz / 60000), nowBad = now - fz;   // 점검 시간만큼 빼고 줄어들기
  const c0 = S.clean, rate = 0.07 * (T.clean || 1);
  S.hunger = clamp(S.hunger - mBad * (S.sleeping ? 0.07 : 0.14) * (T.hunger || 1));
  const hMul = S.family && parenting() ? .6 : 1, cMul = S.family ? crowdClean() : 1;   // v34: 육아 중엔 행복 천천히 · 북적이면 청결 빨리
  S.happy = clamp(S.happy - mBad * (S.sick ? 0.2 : 0.1) * hMul);                         // 아프면 기분도 빨리 떨어져
  S.clean = clamp(S.clean - mBad * rate * cMul);
  S.energy = clamp(S.energy + m * (S.sleeping ? 1.2 * (T.sleep || 1) : 0.25) * (S.sick ? .5 : 1));   // 아프면 기운 반만
  if (fz && S.dirtySince) S.dirtySince += Math.min(fz, now - S.dirtySince);              // 감기 타이머도 점검 시간만큼 멈춤
  sickTick(S, S.last, nowBad, c0, rate);
  decayPet2(m, S.last, now, fz);
  if (S.family) decayKids(mBad, crowdClean());
  S.last = now;
  if (S.sleeping && S.energy >= 100) { S.sleeping = false; addLog("푹 자고 일어났어요 ☀️"); }
}

/* =========================================================
   화면 그리기
   ========================================================= */
const BARS = [["hunger", "🍚 배부름", "#ffae5c"], ["happy", "💗 행복", "#ff8fa8"], ["clean", "🧼 청결", "#7cc6f0"], ["energy", "⚡ 기운", "#8bd17c"]];
function mood() {
  if (S.explore) return "탐험 중 🎒";
  if (S.sick) return S.sleeping ? "콜록… 아파서 자는 중 🤒" : "감기 걸렸어… 병원 가자 🤒";
  if (S.sleeping) return "쿨쿨 자는 중 💤";
  if (S.dirtySince) return "꼬질꼬질… 이러다 감기 걸려 🤧";
  const lo = BARS.map(b => [b[0], S[b[0]]]).sort((a, b) => a[1] - b[1])[0];
  if (lo[1] < 25) return { hunger: "배고파… 🥺", happy: "심심해… 놀아줘", clean: "집이 꼬질꼬질해", energy: "너무 피곤해…" }[lo[0]];
  const avg = (S.hunger + S.happy + S.clean) / 3;
  return avg > 80 ? "기분 최고! ✨" : avg > 55 ? "평화로운 하루" : "조금 시무룩해";
}
function render() {
  if (!S) return;
  try { paintGardenDot(); } catch (e) { }
  const v = sp(S.breed), L = lvl(S.exp), food = v.food || "🌻";
  $("hName").textContent = S.name;
  paintMyTitle();
  $("hMeta").innerHTML = `${v.n} · <button class="ownEdit" title="닉네임 바꾸기 (무료)">${esc(S.owner)}네 ✏️</button> 아이`;
  $("userName").textContent = `${S.owner} ✏️`;
  $("hTrait").textContent = S.trait ? `#${S.trait} · ${tr().d}` : "";
  $("hLv").textContent = "Lv." + L.l;
  $("xpBar").style.width = (L.cur / L.need * 100) + "%";
  $("xpTxt").innerHTML = `${L.cur}/${L.need}<small class="xpU"> XP</small>`; if ($("xpLv")) $("xpLv").textContent = "Lv." + L.l;
  const nr = nextLvReward(), nh = $("nextRw"); if (nh) nh.innerHTML = nr ? `🎁 다음 보상 <b>Lv.${nr.lv}</b> ${nr.i} ${nr.n}` : "🎁 레벨 보상 다 받았어! 🎉";
  $("bars").innerHTML = BARS.map(([k, l, c]) =>
    `<div class="bar${S[k] < 25 ? " low" : ""}"><span><i class="bi bi-${k}">${l.split(" ")[0]}</i> ${l.split(" ").slice(1).join(" ")}</span><span class="t"><i style="width:${S[k]}%;background:${c}"></i></span><b>${Math.floor(S[k])}</b></div>`).join("");   // v35: 내림으로 통일 (4.6을 5로 보여주면 낚시·게임에서 모자라서 헷갈림)
  $("seeds").innerHTML = `<i class="ci">🌻</i>${S.seeds}`;
  if ($("coinChip")) $("coinChip").innerHTML = `<i class="ci">🪙</i>${S.coins || 0}`;
  $("dayChip").innerHTML = `<i class="ci">📅</i>${Math.floor((Date.now() - S.born) / 86400000) + 1}일째`;
  $("mood").hidden = !S.explore; if (S.explore) $("mood").textContent = mood();   // v58-5: 기분은 햄찌 머리 위 말풍선으로 (탐험 중일 때만 왼쪽 위)
  paintBubs();
  $("plate").textContent = `${S.name} · Lv.${L.l}`;
  const A = S.acc || {};
  $("portrait").innerHTML = sprA(S.breed, S.sleeping, A);
  $("photo").innerHTML = sprA(S.breed, false, A);
  $("logoSpr").innerHTML = sprA(S.breed, false, A);
  if (S.sleeping) { $("hamFlip").innerHTML = sprA(S.breed, true, A); faceNow = ""; } else paintFace();   // v56 😊 표정
  $("ham").classList.toggle("sleep", S.sleeping);
  $("ham").classList.toggle("sick", !!S.sick);
  if (!$("lightsDim")) $("cage").insertAdjacentHTML("beforeend", `<div id="lightsDim" class="lightsDim"><i class="nightGlow"></i></div>`);
  $("cage").classList.toggle("lightsOff", !!S.sleeping);                     // v26: 재우면 방 불 끄기
  paintNightLight();
  if (shownSleep !== S.sleeping) { const first = shownSleep === null; shownSleep = S.sleeping; S.sleeping ? goHouse(first) : leaveHouse(); }
  $("cage").classList.toggle("terra", !!v.terra);
  $("cage").classList.toggle("nowheel", !!v.noWheel);
  $("bowl").classList.toggle("empty", S.hunger < 30);
  try { albumCheck(); } catch (e) { }
  renderDeco(); applyTheme(); renderMissions(); renderTut(); paintMsStrip(); renderPet2(); paintSickDot(); paintCalDot(); renderKids(); paintFamBar(); paintBell(); placePetTabs(); fitOne();
  $("badgeChip").innerHTML = `<i class="ci">🏅</i>${S.badges || 0}`;
  $("dirt").style.opacity = S.clean < 60 ? ((60 - S.clean) / 60).toFixed(2) : 0;
  $("feedTxt").innerHTML = `<i class="ai">${food}</i> 밥주기`;

  $("sleepTxt").innerHTML = S.sleeping ? `<i class="ai wake">☀️</i> 깨우기` : `<i class="ai">🌙</i> 재우기`;
  ["aFeed", "aPet", "aGame"].forEach(id => $(id).disabled = S.sleeping || !!S.explore);
  $("aClean").disabled = S.sleeping; $("aSleep").disabled = !!S.explore;
  checkExplore();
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
/* v36 🌙 밤엔 방이 어두워져 · 조명 가구를 누르면 켜고 끌 수 있어 */
const LAMPS = ["ceilinglamp", "lamp", "standlamp", "lantern", "moonlamp", "starlamp", "mushlamp", "lipstick"];
const isNight = () => { const h = new Date().getHours(); return h >= 19 || h < 6; };
const myLamps = () => (S?.deco || []).filter(k => LAMPS.includes(k));
let nightHinted = "";
function paintNightLight() {
  if (!S) return;
  const on = S.light !== false && myLamps().length > 0, dark = isNight() && !on && !S.sleeping;
  $("cage").classList.toggle("nightDim", dark);
  $("cage").classList.toggle("lampLit", on && isNight() && !S.sleeping);
  document.querySelectorAll("#cage .dk").forEach(el => el.classList.toggle("lampOn", LAMPS.includes(el.dataset.k) && S.light !== false));
  if (dark && nightHinted !== dayKey()) { nightHinted = dayKey(); setTimeout(() => toast(myLamps().length ? "🌙 밤이라 어두워 · 조명을 눌러서 켜봐 💡" : "🌙 밤이라 방이 어두워 · 상점에서 조명(천장 전등 🌻15)을 사서 켜봐 💡"), 1500); }
}
function toggleLamp() {
  S.light = S.light === false; paintNightLight(); save();
  toast(S.light ? "💡 불 켰어!" : "🌙 불 껐어"); fx(S.light ? "💡" : "🌙");
}
function tickClock() {
  const d = new Date(), h = capPh ? { m: 7, d: 13, s: 18, n: 21 }[capPh] : d.getHours();   // v59-10 📸 캡처 모드 시간대
  const night = h >= 19 || h < 6, ph = dayPhase(h); let wl = night ? "🌙 맑음" : ph === "m" ? "🌤 맑음" : ph === "s" ? "🌇 맑음" : "☀️ 맑음";   // v57 아침 · 노을 아이콘
  try { if (WX && WX !== "clear") wl = WX_LABEL[WX]; } catch (e) { }   // 날씨 불러오기 전엔 기본값
  const [wi, ...wn] = wl.split(" ");
  $("clock").innerHTML = `<i class="ci">${wi}</i><span class="wxN">${wn.join(" ")} ·</span>${hhmm(d)}`;   // v42: 시간 + 날씨 한 칩 (모바일은 아이콘만)
  const wasN = document.body.classList.contains("night");
  document.body.classList.toggle("night", h >= 19 || h < 6);
  if (wasN !== (h >= 19 || h < 6)) try { paintNightLight(); } catch (e) { }
  try { drawWin(h >= 19 || h < 6); } catch (e) { /* 소품 준비 전 */ }
}
tickClock();
// 1초마다 확인 + 탭 다시 볼 때 즉시 갱신 (백그라운드에선 타이머가 늦어져서)
setInterval(tickClock, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) tickClock(); });

function fx(t, at = "ham") {
  const c = $("cage").getBoundingClientRect(), r = $(at).getBoundingClientRect();
  const e = document.createElement("div");
  e.className = "fx"; e.textContent = t;
  e.style.left = (r.left - c.left + r.width / 2 - 10 + (Math.random() * 30 - 15)) + "px";
  e.style.top = (r.top - c.top - 10) + "px";
  $("cage").appendChild(e); setTimeout(() => e.remove(), 1100);
}
/* v22 레벨 해금 보상 */
const LV_REWARDS = [
  { lv: 10, i: "👑", n: "한정 액세서리 · 반짝 왕관", give: () => { S.accOwned = [...new Set([...(S.accOwned || []), "goldcrown"])]; } },
  { lv: 12, i: "🏔", n: "새 탐험지 · 4시간 눈꽃 산", give: () => { } },
  { lv: 15, i: "🐣", n: "둘째 입양 + 한정 액세서리 · 꽃 화관", give: () => { S.accOwned = [...new Set([...(S.accOwned || []), "flowercrown"])]; } },
  { lv: 18, i: "🏆", n: "한정 가구 · 황금 트로피 + 한정 액세서리 · 영웅 망토", give: () => { S.owned = [...new Set([...(S.owned || []), "trophy"])]; S.accOwned = [...new Set([...(S.accOwned || []), "cape"])]; } }
];
function grantLvRewards(quiet) {      // 이미 레벨이 높은 친구들도 접속하면 받게
  const L = lvl(S.exp).l; S.lvGot ??= [];
  {   // v60-9: 잠깐 나왔다 빠진 축음기 · 옷 8종 정리
    const GONE = ["gramophone", "cap", "bunnyband", "sailorhat", "starglass", "pearl", "bell", "hoodie", "sailor"];
    if (S.owned) S.owned = S.owned.filter(k => !GONE.includes(k)); if (S.deco) S.deco = S.deco.filter(k => !GONE.includes(k));
    if (S.accOwned) S.accOwned = S.accOwned.filter(k => !GONE.includes(k));
    if (S.acc) for (const sl in S.acc) if (GONE.includes(S.acc[sl])) delete S.acc[sl];
  }
  if (S.lvGot.includes(10) && !(S.accOwned || []).includes("goldcrown")) S.accOwned = [...(S.accOwned || []), "goldcrown"];   // v25: 왕관 이름 겹침 수정
  const got = [];
  for (const r of LV_REWARDS) if (L >= r.lv && !S.lvGot.includes(r.lv)) { S.lvGot.push(r.lv); r.give(); got.push(r); addLog(`🎁 Lv.${r.lv} 보상: ${r.n}`); }
  if (got.length && !quiet) setTimeout(() => {
    const can2 = !S.pet2 && !SOLO[S.breed] && got.some(r => r.lv === ADOPT2_LV);   // v58-44: Lv.15 되면 여기서 바로 둘째 데려오기
    if ($("modal").hidden) {
      openModal("🎁 레벨 보상!", `<ul class="lvRw">${got.map(r => `<li><span>${r.i}</span><b>Lv.${r.lv}</b> ${r.n}</li>`).join("")}</ul><p class="mnote" style="margin-top:10px">액세서리는 🎀 옷장, 가구는 🎨 꾸미기에서 써봐!${can2 ? "<br>🐣 둘째는 나중에 방 아래 <b>🐣 버튼</b>으로도 데려올 수 있어" : ""}</p>${can2 ? `<div class="mrow"><button class="go big" id="lvAdopt2">🐣 지금 둘째 데려오기</button></div>` : ""}`);
      $("lvAdopt2")?.addEventListener("click", () => openAdopt2());
    } else toast(`🎁 Lv.${got[0].lv} 보상: ${got[0].n}${can2 ? " · 방 아래 🐣 버튼으로 둘째를 데려와봐" : ""}`);
  }, 900);
  return got;
}
const nextLvReward = () => { const L = lvl(S.exp).l; return LV_REWARDS.find(r => r.lv > L); };
function gain(x) {
  if (x > 0) { const k = weekKey(); S.wk = S.wk?.k === k ? { k, xp: (S.wk.xp || 0) + x } : { k, xp: x }; }   // v23 주간 경험치
  const before = lvl(S.exp).l; S.exp += x; const after = lvl(S.exp).l;
  if (after > before) grantLvRewards();
  if (after > before) setTimeout(() => lvUpFx(after), 300);       // v50
  if (before < 10 && after >= 10) setTimeout(() => askReview(), 4500);   // v51 ⭐
  if (after > before) {
    addSeeds(after * 5, "lvup"); addLog(`레벨 업! Lv.${after} 🎉`);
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

/* ===== v8 추가 소품 ===== */
Object.assign(PROPS, {
  tree: () => art(26, 34, ({ R, E, P }) => {
    for (let i = 0; i < 3; i++) { const top = 2 + i * 8, base = 12 + i * 8; for (let y = top; y <= base; y++) { const hw = (y - top) * (5 + i * 2) / (base - top) + 1; R(Math.round(13 - hw), y, Math.round(12 + hw), y, "g"); } }
    R(11, 28, 14, 33, "t");
    [[10, 9], [15, 13], [8, 19], [16, 21], [12, 25], [19, 26], [6, 26]].forEach(([x, y], i) => P(x, y, "bcd"[i % 3]));
    E(12.5, 2, 2, 2, "y");
  }, { g: "#5fae5a", t: "#8a5a3c", b: "#ef4f5a", c: "#ffd27a", d: "#7ec8ff", y: "#ffe27a" }, { flat: "bcdy" }),
  ball: () => art(14, 14, ({ E, R, g }) => { E(7, 7, 6.6, 6.6, "a"); R(0, 6, 13, 7, "b", (x, y) => g[y][x] === "a"); }, { a: "#ff9fc0", b: "#fff3c4" }, { flat: "b" }),
  hammock: () => art(48, 26, ({ R, P, E, g }) => {
    for (let y = 0; y <= 12; y++) { P(Math.round(2 + y * .9), y, "k"); P(Math.round(45 - y * .9), y, "k"); }
    E(24, 12, 21, 9, "c", (x, y) => y >= 12);
    for (let x = 4; x < 45; x += 4) R(x, 13, x, 20, "C", (xx, yy) => g[yy][xx] === "c");
  }, { k: "#a0745a", c: "#ffb3a7", C: "#ffd3cb" }, { flat: "kC" }),
  loft: () => art(80, 12, ({ R }) => { R(0, 0, 79, 4, "w"); R(0, 5, 79, 6, "W"); for (const x of [6, 72]) R(x, 7, x + 2, 11, "W"); }, { w: "#e8b98a", W: "#c98a6b" }),
  ladder: () => art(14, 60, ({ R }) => { R(1, 0, 2, 59, "w"); R(11, 0, 12, 59, "w"); for (let y = 4; y < 60; y += 8) R(3, y, 10, y + 1, "W"); }, { w: "#c98a6b", W: "#e8b98a" }, { flat: "W" })
});
/* ===== v18 추가 가구 ===== */
Object.assign(PROPS, {
  trophy: () => art(18, 24, ({ R, E, P }) => {
    E(9, 6, 6.5, 5.5, "y", (x, y) => y >= 3); R(2, 3, 16, 4, "Y");
    R(0, 4, 2, 8, "y"); R(16, 4, 18, 8, "y"); R(8, 11, 10, 15, "Y"); R(5, 16, 13, 17, "y"); R(3, 18, 15, 23, "b");
    R(6, 20, 12, 21, "w"); P(6, 5, "w"); P(7, 6, "w");
  }, { y: "#ffcf3f", Y: "#e0a92a", b: "#8a5a3c", w: "#fff6c9" }, { flat: "w" }),
  basket: () => art(22, 16, ({ R, E, g }) => {
    E(6.5, 5, 3.2, 3.2, "c"); E(12, 4, 3, 3, "a"); E(16.5, 5.5, 2.6, 2.6, "s");
    R(2, 7, 19, 15, "b"); for (let y = 8; y <= 15; y += 2) R(2, y, 19, y, "B", (x) => x % 2 === y % 4 / 2);
    R(1, 6, 20, 7, "B");
  }, { b: "#d9a066", B: "#b77a45", c: "#ffd27a", a: "#ff7f6b", s: "#8fd18a" }, { flat: "B" }),
  balloon: () => art(22, 38, ({ E, P }) => {
    for (let y = 13; y < 38; y++) { P(Math.round(6 + (y - 13) * .2), y, "k"); P(Math.round(15 - (y - 11) * .17), y, "k"); P(11, y + 3 > 37 ? 37 : y + 3, "k"); }
    E(6, 8, 5, 6, "r"); E(16, 6, 5, 6, "b"); E(11, 13, 4.6, 5.6, "y");
    P(4, 5, "w"); P(14, 3, "w"); P(9, 10, "w");
  }, { r: "#ff8fa3", b: "#7ec8ff", y: "#ffe27a", k: "#a0745a", w: "#ffffff" }, { flat: "kw" }),
  cactus: () => art(16, 26, ({ R, E, P }) => {
    E(8, 10, 3.6, 7.5, "g", (x, y) => y <= 15); R(2, 7, 4, 12, "g"); R(4, 11, 5, 12, "g"); R(12, 5, 14, 10, "g"); R(11, 9, 12, 10, "g");
    for (const [x, y] of [[7, 5], [9, 8], [7, 11], [9, 13], [3, 9], [13, 7]]) P(x, y, "G");
    E(8, 2.5, 1.8, 1.8, "f");
    R(2, 16, 13, 17, "P"); R(3, 18, 12, 25, "p");
  }, { g: "#6fbf6a", G: "#d8f0c8", f: "#ff8fb0", p: "#ef8f6c", P: "#d9734f" }, { flat: "Gf" }),
  clock: () => art(18, 18, ({ E, R, P }) => {
    E(9, 9, 8.6, 8.6, "b"); E(9, 9, 7, 7, "w");
    for (const [x, y] of [[9, 3], [9, 14], [3, 9], [14, 9]]) P(x, y, "r");
    R(8, 4, 8, 9, "k"); R(8, 8, 12, 8, "k"); P(8, 8, "r");
  }, { b: "#ff9f7a", w: "#fff8ec", r: "#ef6f5c", k: "#4a3426" }, { flat: "wrk" }),
  sofa: () => art(44, 26, ({ R, E }) => {
    E(22, 7, 17, 6, "s", (x, y) => y <= 11); R(5, 7, 38, 13, "s");
    R(2, 12, 41, 19, "s"); R(0, 9, 5, 19, "S"); R(38, 9, 43, 19, "S");
    R(6, 12, 21, 13, "L"); R(22, 12, 37, 13, "L"); R(21, 4, 22, 19, "S");
    R(3, 20, 5, 25, "k"); R(38, 20, 40, 25, "k");
  }, { s: "#ffb3a7", S: "#ef8f80", L: "#ffd3cb", k: "#8a5a3c" }, { flat: "L" }),
  rainbow: () => art(40, 26, ({ R, g, W, H, P }) => {
    R(0, 0, 39, 25, "f"); R(2, 2, 37, 23, "w");
    const cols = ["r", "o", "y", "g", "b"];
    for (let y = 3; y < 23; y++) for (let x = 3; x < 37; x++) { const d = Math.hypot(x + .5 - 20, y + .5 - 21); const i = Math.floor((15 - d) / 2.2); if (d <= 15 && i >= 0 && i < 5) P(x, y, cols[i]); }
    for (const [cx, cy] of [[9, 20], [31, 20]]) for (let y = cy - 3; y <= cy + 2; y++) for (let x = cx - 5; x <= cx + 5; x++) if (Math.hypot((x - cx) / 5, (y - cy) / 3) <= 1) P(x, y, "c");
  }, { f: "#c98a6b", w: "#eaf7ff", r: "#ff7f6b", o: "#ffb86b", y: "#ffe27a", g: "#8fd18a", b: "#7ec8ff", c: "#ffffff" }, { flat: "wroygbc" }),
  tent: () => art(40, 36, ({ R, P }) => {
    for (let y = 4; y <= 33; y++) { const hw = (y - 4) * .62 + 1; R(Math.round(20 - hw), y, Math.round(20 + hw), y, (Math.floor((y - 4) / 5) % 2) ? "t" : "T"); }
    for (let y = 16; y <= 33; y++) { const hw = (y - 16) * .42; R(Math.round(20 - hw), y, Math.round(20 + hw), y, "d"); }
    R(19, 0, 20, 5, "k"); P(18, 0, "k"); P(21, 0, "k"); R(21, 1, 24, 2, "f"); R(21, 3, 23, 3, "f");
    R(1, 34, 39, 35, "k");
  }, { t: "#fff1dc", T: "#ffcf9e", d: "#7a4a32", k: "#8a5a3c", f: "#ff7f6b" }, { flat: "dkf" }),
  shelf: () => art(26, 38, ({ R }) => {
    R(0, 0, 25, 37, "w");
    const books = ["r", "b", "y", "g", "p"];
    for (const [top, bot] of [[2, 11], [14, 23], [26, 35]]) {
      R(2, top, 23, bot, "i");
      let x = 3, i = top;
      while (x < 22) { const bw = 2 + (i % 2), bh = 6 + (i % 3); R(x, bot - bh + 1, Math.min(22, x + bw - 1), bot, books[i % 5]); x += bw + 1; i++; }
    }
  }, { w: "#c98a6b", i: "#8a5a3c", r: "#ff7f6b", b: "#7ec8ff", y: "#ffe27a", g: "#8fd18a", p: "#d4a6ff" }, { flat: "rbygp" })
});
/* 날씨 창문: 맑음/구름/비/눈/안개/천둥 × 낮/밤 */
PROPS.win = key => {
  const [wx, ph0] = String(key).split("|"), ph = ph0 === "1" ? "n" : ph0 === "0" ? "d" : ph0 || "d", night = ph === "n";   // v57 ph: m 아침 · d 낮 · s 노을 · n 밤
  const sky = { clear: night ? "#2b2f5c" : "#9fd8ff", cloudy: night ? "#2a2e45" : "#c9d8e4", rain: night ? "#1f2438" : "#8fa6ba", snow: night ? "#2e3550" : "#d9e6f0", fog: night ? "#3b3f52" : "#dfe4e8", storm: "#3a3550" }[wx] || "#9fd8ff";
  return art(44, 34, ({ R, E, P }) => {
    R(0, 0, 43, 33, "b"); R(3, 3, 40, 30, "s");
    if (!night && (ph === "m" || ph === "s") && wx !== "fog") { R(3, 19, 40, 30, "h"); R(3, 24, 40, 30, "H"); }   // 아침·노을 하늘 아래쪽 물들기
    if (wx === "clear") {
      if (ph === "s") { E(30, 21, 4.5, 4.5, "u"); E(10, 12, 6, 2, "c"); E(14, 10.6, 4, 2, "c"); }
      else if (ph === "m") { E(10, 19, 4.5, 4.5, "u"); E(30, 9, 6, 2.2, "c"); E(33, 7.6, 3.6, 2, "c"); }
      else if (night) { E(32, 9.5, 4.5, 4.5, "u"); E(34.4, 8.2, 3.8, 3.8, "s"); [[8, 6], [14, 11], [6, 21], [25, 7], [12, 26], [36, 22], [27, 25]].forEach(([x, y]) => P(x, y, "t")); }
      else { E(32, 9.5, 4.5, 4.5, "u"); E(10, 25, 6, 2.4, "c"); E(14, 23.2, 4, 2.4, "c"); }
    }
    if (wx === "cloudy" || wx === "rain" || wx === "storm" || wx === "snow") {
      if (wx === "cloudy" && !night) E(33, 9, 4, 4, "u");
      E(12, 9, 8, 3.4, "g"); E(16, 7, 5, 3.4, "g"); E(30, 13, 7, 3, "g"); E(33, 11.4, 4, 3, "g");
    }
    if (wx === "rain" || wx === "storm") for (let i = 0; i < 18; i++) { const x = 5 + (i * 7) % 34, y = 15 + (i * 5) % 13; P(x, y, "d"); P(x - 1, y + 1, "d"); }
    if (wx === "storm") [[24, 15], [23, 16], [24, 17], [25, 17], [24, 18], [23, 19]].forEach(([x, y]) => P(x, y, "y"));
    if (wx === "snow") { for (let i = 0; i < 22; i++) P(4 + (i * 11) % 36, 14 + (i * 7) % 15, "w"); R(3, 29, 40, 30, "w"); }
    if (wx === "fog") for (const y of [8, 13, 18, 23, 27]) R(3 + (y % 3), y, 38 - (y % 4), y + 1, "f");
    R(21, 3, 22, 30, "b"); R(3, 16, 40, 17, "b");
  }, { b: "#e2b77a", s: ph === "s" && wx !== "fog" ? ({ clear: "#f6a98a", cloudy: "#d9a8a0", rain: "#9a8fa8", snow: "#e0bcc0", storm: "#5a4560" }[wx] || sky) : ph === "m" && wx === "clear" ? "#bfe4ff" : sky,
     h: ph === "s" ? "#ffbf86" : "#ffe3c8", H: ph === "s" ? "#ffd59a" : "#fff1d8", u: night ? "#f4f0c9" : ph === "s" ? "#ff8f4a" : ph === "m" ? "#ffd27a" : "#ffe27a", t: "#fff8c9", c: ph === "s" ? "#ffe0d0" : "#ffffff", g: night ? "#6d7088" : "#f2f4f7", d: "#5e8fd6", y: "#ffe27a", w: "#ffffff", f: "#f5f7f9" }, { flat: "sucgtdywfhH" });
};
/* v57 🌅 시간대: 아침(6~9시) · 낮 · 노을(17~19시) · 밤(19~6시) — 창밖 하늘 + 방 빛깔 */
function dayPhase(h = new Date().getHours()) { if (capPh) return capPh; return h >= 19 || h < 6 ? "n" : h < 9 ? "m" : h >= 17 ? "s" : "d"; }   // 함수 선언 (맨 위 tickClock에서 먼저 불려도 OK)

/* =========================================================
   v8 가구 (씨앗 상점에서 구매 → 놓기/치우기 → 배치 모드에서 드래그)
   x,y = 왼쪽 위 위치(%), w = 너비(%), layer = 그려지는 층
   ========================================================= */
const DECOS = [
  { k: "ball",    n: "말랑 공",     lv: 1, price: 12, x: 52, y: 84, w: 6,   layer: "front" },
  { k: "rug",     n: "폭신 러그",   lv: 2, price: 15, x: 26, y: 84, w: 46,  layer: "mat" },   // v46: 바닥에 까는 거라 밥그릇·집보다 뒤
  { k: "tree",    n: "미니 트리",   lv: 2, price: 40, x: 45, y: 50, w: 12,  layer: "floor" },
  { k: "garland", n: "가랜드",      lv: 3, price: 20, x: 0,  y: 0,  w: 100, layer: "wall", lockX: true },
  { k: "cushion", n: "민트 쿠션",   lv: 4, price: 25, x: 63, y: 80, w: 15,  layer: "front" },
  { k: "lamp",    n: "무드등",      lv: 5, price: 35, x: 57, y: 0,  w: 7,   layer: "wall" },
  { k: "ceilinglamp", n: "천장 전등", lv: 1, price: 15, x: 44, y: 0, w: 10, layer: "wall" },        // v36 💡 누르면 켜고 끄기
  { k: "hammock", n: "해먹",        lv: 5, price: 45, x: 36, y: 30, w: 22,  layer: "wall" },
  { k: "flowers", n: "꽃병",        lv: 6, price: 30, x: 87, y: 66, w: 11,  layer: "front" },
  // v18 추가
  { k: "basket",  n: "간식 바구니", lv: 2, price: 18, x: 8,  y: 80, w: 10,  layer: "front" },
  { k: "balloon", n: "풍선 다발",   lv: 2, price: 22, x: 90, y: 10, w: 8,   layer: "wall" },
  { k: "cactus",  n: "선인장 화분", lv: 3, price: 22, x: 3,  y: 64, w: 7,   layer: "front" },
  { k: "clock",   n: "벽시계",      lv: 3, price: 28, x: 79, y: 24, w: 7,   layer: "wall" },
  { k: "sofa",    n: "미니 소파",   lv: 4, price: 50, x: 44, y: 59, w: 18,  layer: "floor" },
  { k: "rainbow", n: "무지개 그림", lv: 5, price: 32, x: 64, y: 22, w: 13,  layer: "wall" },
  { k: "tent",    n: "꼬마 텐트",   lv: 6, price: 55, x: 57, y: 56, w: 15,  layer: "floor" },
  { k: "shelf",   n: "작은 책장",   lv: 7, price: 60, x: 84, y: 40, w: 11,  layer: "floor" },
  { k: "trophy",  n: "황금 트로피", lv: 18, price: 0, x: 48, y: 64, w: 8, layer: "front", ex: true },  // v22 Lv.18 보상
  // v31 🐾 동물별 가구 (sp: 그 동물을 키우는 친구만 살 수 있어 · 산 뒤엔 어디든 놓을 수 있어)
  { k: "seedpile",   n: "해바라기씨 더미", sp: "ham",      lv: 2, price: 22, x: 22, y: 84, w: 10, layer: "front" },
  { k: "hamslide",   n: "햄찌 미끄럼틀",   sp: "ham",      lv: 4, price: 45, x: 36, y: 52, w: 17, layer: "floor" },
  { k: "vending",    n: "씨앗 자판기",     sp: "ham",      lv: 7, price: 70, x: 86, y: 34, w: 9,  layer: "floor" },
  { k: "lilypad",    n: "연잎 쿠션",       sp: "frog",     lv: 2, price: 20, x: 30, y: 85, w: 13, layer: "front" },
  { k: "mushroom",   n: "버섯 우산",       sp: "frog",     lv: 4, price: 38, x: 40, y: 46, w: 12, layer: "floor" },
  { k: "raindrop",   n: "빗방울 모빌",     sp: "frog",     lv: 5, price: 32, x: 38, y: 4,  w: 14, layer: "wall" },
  { k: "branch",     n: "나뭇가지 횃대",   sp: "sugar",    lv: 2, price: 22, x: 6,  y: 30, w: 20, layer: "wall" },
  { k: "moonlamp",   n: "달님 조명",       sp: "sugar",    lv: 4, price: 38, x: 46, y: 0,  w: 9,  layer: "wall" },
  { k: "pouch",      n: "꿀잠 주머니",     sp: "sugar",    lv: 6, price: 48, x: 86, y: 14, w: 10, layer: "wall" },
  { k: "carrotcush", n: "당근 쿠션",       sp: "guinea",   lv: 2, price: 20, x: 30, y: 85, w: 13, layer: "front" },
  { k: "veggie",     n: "채소 바구니",     sp: "guinea",   lv: 4, price: 30, x: 86, y: 80, w: 11, layer: "front" },
  { k: "haycabin",   n: "건초 오두막",     sp: "guinea",   lv: 6, price: 55, x: 38, y: 44, w: 16, layer: "floor" },
  { k: "leafbed",    n: "낙엽 침대",       sp: "hedgehog", lv: 2, price: 22, x: 28, y: 85, w: 14, layer: "front" },
  { k: "applecush",  n: "사과 쿠션",       sp: "hedgehog", lv: 3, price: 25, x: 86, y: 80, w: 9,  layer: "front" },
  { k: "acornhut",   n: "도토리 오두막",   sp: "hedgehog", lv: 6, price: 55, x: 40, y: 45, w: 14, layer: "floor" },
  // v32 🏠 인테리어 스타일 (st: 스타일) — 벽지·바닥이랑 같이 세트로 꾸미기
  { k: "heartmirror", n: "하트 거울",      st: "gyaru",   lv: 3, price: 35, x: 56, y: 8,  w: 10, layer: "wall" },
  { k: "leopardsofa", n: "핑크 호피 소파", st: "gyaru",   lv: 5, price: 60, x: 42, y: 57, w: 19, layer: "floor" },
  { k: "discoball",   n: "반짝 미러볼",    st: "gyaru",   lv: 6, price: 50, x: 46, y: 0,  w: 8,  layer: "wall" },
  { k: "bearplush",   n: "곰돌이 인형",    st: "cute",    lv: 2, price: 30, x: 86, y: 76, w: 10, layer: "front" },
  { k: "cakechair",   n: "딸기 케이크 의자", st: "cute",  lv: 4, price: 45, x: 44, y: 60, w: 12, layer: "floor" },
  { k: "starmobile",  n: "별 모빌",        st: "cute",    lv: 3, price: 32, x: 54, y: 2,  w: 15, layer: "wall" },
  { k: "woodtable",   n: "원목 협탁",      st: "simple",  lv: 3, price: 40, x: 44, y: 59, w: 11, layer: "floor" },
  { k: "standlamp",   n: "스탠드 조명",    st: "simple",  lv: 4, price: 42, x: 88, y: 26, w: 6,  layer: "floor" },
  { k: "poster",      n: "미니멀 포스터",  st: "simple",  lv: 2, price: 25, x: 57, y: 8, w: 8,  layer: "wall" },
  { k: "monstera",    n: "몬스테라 화분",  st: "natural", lv: 3, price: 38, x: 86, y: 68, w: 11, layer: "front" },
  { k: "rattanchair", n: "라탄 의자",      st: "natural", lv: 5, price: 52, x: 44, y: 55, w: 13, layer: "floor" },
  { k: "wreath",      n: "드라이플라워 리스", st: "natural", lv: 4, price: 34, x: 56, y: 8, w: 10, layer: "wall" },
  // v32 인테리어 +3씩
  { k: "lipstick",    n: "립스틱 무드등",  st: "gyaru",   lv: 3, price: 30, x: 88, y: 66, w: 5,  layer: "front" },
  { k: "vanity",      n: "핑크 화장대",    st: "gyaru",   lv: 5, price: 65, x: 64, y: 42, w: 13, layer: "floor" },
  { k: "heartballoon", n: "하트 풍선",     st: "gyaru",   lv: 2, price: 25, x: 6,  y: 6,  w: 8,  layer: "wall" },
  { k: "bunnyplush",  n: "토끼 인형",      st: "cute",    lv: 2, price: 30, x: 4,  y: 76, w: 9,  layer: "front" },
  { k: "dollhouse",   n: "인형의 집",      st: "cute",    lv: 6, price: 70, x: 64, y: 40, w: 14, layer: "floor" },
  { k: "ribboncush",  n: "리본 쿠션",      st: "cute",    lv: 3, price: 28, x: 28, y: 86, w: 12, layer: "front" },
  { k: "whiteshelf",  n: "화이트 선반",    st: "simple",  lv: 3, price: 35, x: 4,  y: 14, w: 16, layer: "wall" },
  { k: "roundrug",    n: "동그란 러그",    st: "simple",  lv: 2, price: 28, x: 26, y: 87, w: 30, layer: "front" },
  { k: "diffuser",    n: "디퓨저",         st: "simple",  lv: 4, price: 30, x: 89, y: 72, w: 5,  layer: "front" },
  { k: "easel",       n: "이젤",           st: "natural", lv: 5, price: 55, x: 64, y: 36, w: 12, layer: "floor" },
  { k: "hangplant",   n: "행잉 화분",      st: "natural", lv: 3, price: 32, x: 6,  y: 2,  w: 9,  layer: "wall" },
  { k: "woodstool",   n: "통나무 의자",    st: "natural", lv: 2, price: 25, x: 28, y: 82, w: 9,  layer: "front" },
  // v32 🌙 천문학자의 다락방
  { k: "telescope",   n: "망원경",         st: "astro",   lv: 5, price: 60, x: 62, y: 38, w: 14, layer: "floor" },
  { k: "globe",       n: "별자리 지구본",  st: "astro",   lv: 4, price: 45, x: 87, y: 72, w: 9,  layer: "front" },
  { k: "planetmobile", n: "행성 모빌",     st: "astro",   lv: 3, price: 35, x: 54, y: 2,  w: 16, layer: "wall" },
  { k: "starlamp",    n: "별 무드등",      st: "astro",   lv: 2, price: 28, x: 4,  y: 80, w: 7,  layer: "front" },
  { k: "bookstack",   n: "책 더미",        st: "astro",   lv: 2, price: 25, x: 28, y: 82, w: 9,  layer: "front" },
  { k: "starmap",     n: "별자리 액자",    st: "astro",   lv: 4, price: 40, x: 6,  y: 10, w: 11, layer: "wall" },
  // v32 🎮 게이머의 방
  { k: "gamedesk",    n: "모니터 책상",    st: "gamer",   lv: 5, price: 75, x: 58, y: 40, w: 19, layer: "floor" },
  { k: "gamechair",   n: "게이밍 의자",    st: "gamer",   lv: 4, price: 55, x: 44, y: 46, w: 10, layer: "floor" },
  { k: "arcade",      n: "미니 오락기",    st: "gamer",   lv: 6, price: 70, x: 88, y: 24, w: 9,  layer: "floor" },
  { k: "neonsign",    n: "네온 하트",      st: "gamer",   lv: 3, price: 40, x: 56, y: 6,  w: 11, layer: "wall" },
  { k: "padcush",     n: "게임패드 쿠션",  st: "gamer",   lv: 2, price: 30, x: 28, y: 85, w: 12, layer: "front" },
  { k: "speaker",     n: "스피커",         st: "gamer",   lv: 3, price: 35, x: 4,  y: 72, w: 6,  layer: "front" },
  // v49 📖 주민 이야기 보상
  { k: "bugframe1",   n: "나비 표본 액자",   lv: 1, price: 0, ex: true, x: 20, y: 14, w: 13, layer: "wall" },   // v56 🖼 곤충 가방에서 만들기
  { k: "bugframe2",   n: "풍뎅이 표본 액자", lv: 1, price: 0, ex: true, x: 36, y: 14, w: 13, layer: "wall" },
  { k: "bugframe3",   n: "전설 곤충 액자",   lv: 1, price: 0, ex: true, x: 52, y: 14, w: 13, layer: "wall" },
  { k: "postbox",     n: "빨간 우체통",    lv: 1, price: 0, ex: true, x: 4,  y: 54, w: 8,  layer: "floor" },
  { k: "lighthouse",  n: "등대 램프",      lv: 1, price: 0, ex: true, x: 84, y: 40, w: 8,  layer: "floor" },
  { k: "bdaycake",    n: "생일 케이크",    lv: 1, price: 0, ex: true, x: 46, y: 64, w: 10, layer: "front" },
  { k: "sproutpot",   n: "새싹 화분",      lv: 1, price: 0, ex: true, x: 72, y: 58, w: 8,  layer: "floor" },   // v57 🐣 새내기 졸업 한정
  // v47 🐠 어항 (낚시 용품점에서 · 잡은 물고기 1~10마리 넣기)
  { k: "aquarium",    n: "물고기 어항",    lv: 1, price: 0, ex: true, x: 32, y: 47, w: 22, layer: "floor" },
  // v47 🛍 주간 상점 한정 가구
  { k: "lavalamp",    n: "라바 램프",      lv: 1, price: 0, ex: true, wk: true, x: 80, y: 66, w: 6,  layer: "front" },
  { k: "gumball",     n: "뽑기 사탕 기계", lv: 1, price: 0, ex: true, wk: true, x: 60, y: 52, w: 9,  layer: "floor" },
  { k: "cloudlamp",   n: "구름 조명",      lv: 1, price: 0, ex: true, wk: true, x: 40, y: 4,  w: 14, layer: "wall" },
  // v46 🥁 드러머의 집
  { k: "drumkit",     n: "드럼 세트",      st: "drummer", lv: 5, price: 80, x: 40, y: 47, w: 30, layer: "floor" },
  { k: "ampstack",    n: "기타 앰프",      st: "drummer", lv: 3, price: 40, x: 30, y: 54, w: 9,  layer: "floor" },
  { k: "bandposter",  n: "밴드 포스터",    st: "drummer", lv: 2, price: 30, x: 62, y: 6,  w: 12, layer: "wall" },
  { k: "spotlight",   n: "무대 조명",      st: "drummer", lv: 4, price: 35, x: 48, y: 0,  w: 8,  layer: "wall" },
  { k: "sticks",      n: "드럼스틱 꽂이",  st: "drummer", lv: 2, price: 25, x: 4,  y: 72, w: 6,  layer: "front" },
  // v32 공용 · 동물별 추가
  { k: "piano",       n: "미니 피아노",    lv: 6, price: 70, x: 62, y: 42, w: 17, layer: "floor" },
  { k: "fishbowl",    n: "금붕어 어항",    lv: 4, price: 45, x: 87, y: 70, w: 10, layer: "front" },
  { k: "snowglobe",   n: "스노우볼",       lv: 3, price: 35, x: 4,  y: 78, w: 8,  layer: "front" },
  { k: "lantern",     n: "꼬마 랜턴",      lv: 2, price: 22, x: 90, y: 76, w: 6,  layer: "front" },
  { k: "sunpot",      n: "해바라기 화분",  sp: "ham",      lv: 2, price: 25, x: 3,  y: 68, w: 8,  layer: "front" },
  { k: "hamcastle",   n: "햄찌 성",        sp: "ham",      lv: 8, price: 90, x: 60, y: 38, w: 17, layer: "floor" },
  { k: "waterlily",   n: "수련 연못",      sp: "frog",     lv: 3, price: 30, x: 26, y: 86, w: 17, layer: "front" },
  { k: "leafumbrella", n: "잎사귀 우산",   sp: "frog",     lv: 5, price: 45, x: 64, y: 40, w: 14, layer: "floor" },
  { k: "nutjar",      n: "도토리 병",      sp: "sugar",    lv: 2, price: 22, x: 88, y: 74, w: 7,  layer: "front" },
  { k: "starhammock", n: "별 해먹",        sp: "sugar",    lv: 5, price: 50, x: 36, y: 30, w: 18, layer: "wall" },
  { k: "lettucebed",  n: "양상추 침대",    sp: "guinea",   lv: 3, price: 30, x: 26, y: 86, w: 15, layer: "front" },
  { k: "vegtunnel",   n: "당근 터널",      sp: "guinea",   lv: 5, price: 45, x: 52, y: 80, w: 18, layer: "front" },
  { k: "mushlamp",    n: "버섯 램프",      sp: "hedgehog", lv: 3, price: 30, x: 4,  y: 76, w: 8,  layer: "front" },
  { k: "pinecone",    n: "솔방울 장식",    sp: "hedgehog", lv: 2, price: 20, x: 90, y: 76, w: 6,  layer: "front" },
  // v33 🐰 토끼 · 🌰 다람쥐 전용
  { k: "carrotfield", n: "당근 밭",        sp: "rabbit",   lv: 2, price: 25, x: 3,  y: 78, w: 14, layer: "front" },
  { k: "haybed",      n: "건초 침대",      sp: "rabbit",   lv: 3, price: 30, x: 26, y: 84, w: 15, layer: "front" },
  { k: "clovercush",  n: "클로버 쿠션",    sp: "rabbit",   lv: 4, price: 32, x: 86, y: 78, w: 10, layer: "front" },
  { k: "burrow",      n: "토끼 굴",        sp: "rabbit",   lv: 6, price: 55, x: 40, y: 56, w: 17, layer: "floor" },
  { k: "acornbank",   n: "도토리 저금통",  sp: "chipmunk", lv: 2, price: 25, x: 88, y: 74, w: 8,  layer: "front" },
  { k: "seedsack",    n: "해바라기씨 자루", sp: "chipmunk", lv: 3, price: 28, x: 4,  y: 76, w: 9,  layer: "front" },
  { k: "pineball",    n: "솔방울 공",      sp: "chipmunk", lv: 2, price: 20, x: 30, y: 86, w: 6,  layer: "front" },
  { k: "treehole",    n: "나무 구멍 집",   sp: "chipmunk", lv: 6, price: 55, x: 40, y: 34, w: 14, layer: "floor" },
  // v60-8 🛋 공용 가구 8종
  { k: "beanbag",     n: "빈백 소파",      lv: 3, price: 40, x: 30, y: 80, w: 15, layer: "front" },
  { k: "toybox",      n: "장난감 상자",    lv: 2, price: 30, x: 6,  y: 74, w: 10, layer: "front" },
  { k: "teatable",    n: "티 테이블",      lv: 5, price: 55, x: 60, y: 56, w: 14, layer: "floor" },
  { k: "cloudrug",    n: "구름 러그",      lv: 3, price: 35, x: 24, y: 86, w: 38, layer: "mat" },
  { k: "candles",     n: "향초 세트",      lv: 2, price: 24, x: 89, y: 78, w: 7,  layer: "front" },
  { k: "photowall",   n: "추억 사진 액자", lv: 4, price: 38, x: 20, y: 10, w: 17, layer: "wall" },
  { k: "whaleplush",  n: "고래 인형",      lv: 4, price: 36, x: 70, y: 82, w: 12, layer: "front" },
  // v60-8 🐾 동물 전용 가구 +1씩
  { k: "sunbed",      n: "해바라기 침대",  sp: "ham",      lv: 3, price: 35, x: 28, y: 84, w: 15, layer: "front" },
  { k: "tadjar",      n: "올챙이 어항",    sp: "frog",     lv: 3, price: 32, x: 88, y: 74, w: 8,  layer: "front" },
  { k: "nest",        n: "솔잎 둥지",      sp: "sugar",    lv: 4, price: 40, x: 60, y: 20, w: 14, layer: "wall" },
  { k: "melcush",     n: "수박 쿠션",      sp: "guinea",   lv: 2, price: 24, x: 64, y: 84, w: 12, layer: "front" },
  { k: "chestcush",   n: "밤송이 쿠션",    sp: "hedgehog", lv: 4, price: 30, x: 60, y: 82, w: 10, layer: "front" },
  { k: "carrotclock", n: "당근 시계",      sp: "rabbit",   lv: 3, price: 30, x: 80, y: 14, w: 8,  layer: "wall" },
  { k: "walnutbed",   n: "호두 침대",      sp: "chipmunk", lv: 4, price: 40, x: 26, y: 84, w: 15, layer: "front" }
];
const STYLES = {        // v32: '누구의 방' 컨셉
  gyaru:   { n: "💖 갸루틱 파티걸의 방", d: "갸루틱 감성 그대로! 핑크 호피에 하트 거울, 미러볼까지 반짝반짝 ✨", wall: "gyaru",   floor: "fur" },
  cute:    { n: "🎀 인형 수집가의 방",  d: "곰돌이·토끼 인형이랑 딸기 케이크 의자 · 파스텔 가득",     wall: "cutie",   floor: "candy" },
  simple:  { n: "🤍 깔끔쟁이 원룸",     d: "하얀 벽, 원목 협탁, 딱 필요한 것만 · 정리 끝!",          wall: "simple",  floor: "oak" },
  natural: { n: "🌿 숲속 화가의 오두막", d: "라탄 의자에 앉아 이젤에 그림 그리기 · 식물 한가득",      wall: "natural", floor: "rattan" },
  astro:   { n: "🌙 천문학자의 다락방", d: "망원경으로 별 보기 · 별자리 지도랑 행성 모빌",           wall: "astro",   floor: "navy" },
  drummer: { n: "🥁 드러머의 집",      d: "방음 스펀지 벽 앞에 드럼 세트 · 앰프 켜고 둥둥 탁!",      wall: "stage",   floor: "stage" },
  gamer:   { n: "🎮 게이머의 방",       d: "네온 불빛 아래 모니터 책상 · 오락기까지 풀세팅",         wall: "neon",    floor: "mat" }
};
const SET_OFF = .9;                                    // 세트로 사면 10% 할인
let styleSub = "gyaru";
const SP_TAB = { ham: "🐹 햄스터", frog: "🐸 개구리", sugar: "🐿 날다람쥐", guinea: "🐹 기니피그", hedgehog: "🦔 고슴도치", rabbit: "🐰 토끼", chipmunk: "🌰 다람쥐" };
const spGroup = b => sp(b).fam || (sp(b).cat === "ham" ? "ham" : sp(b).base || b);
const mySpGroups = () => new Set([S?.breed && spGroup(S.breed), S?.pet2?.breed && spGroup(S.pet2.breed)].filter(Boolean));
let furnSub = null;   // "common" | "ham" | "frog" | "sugar" | "guinea" | "hedgehog"
/* v49 📖 주민 이야기 보상 가구 그림 */
Object.assign(PROPS, {
  postbox: () => art(16, 32, ({ R, E }) => {
    E(7.5, 5.5, 6.5, 4.5, "r"); R(1, 5, 14, 20, "r"); R(3, 9, 12, 10, "k"); R(4, 13, 11, 15, "w"); R(1, 19, 14, 20, "R"); R(6, 21, 9, 30, "g"); R(3, 30, 12, 31, "g");
  }, { r: "#e8504a", R: "#b8352f", k: "#3a2a30", w: "#fff4e8", g: "#6b5a52" }, { flat: "w" }),
  lighthouse: () => art(16, 36, ({ R, E, P }) => {
    E(8, 4, 4, 3, "r"); R(5, 4, 11, 6, "R"); R(4, 7, 12, 11, "y"); P(5, 8, "w"); P(6, 8, "w"); R(3, 12, 13, 13, "k");
    for (let y = 14; y < 34; y++) { const w = 4 + (y - 14) * .12; R(Math.round(8 - w), y, Math.round(7 + w), y, Math.floor((y - 14) / 4) % 2 ? "r" : "w"); }
    R(1, 34, 14, 35, "k");
  }, { r: "#e8504a", R: "#b8352f", y: "#ffe27a", w: "#fff8ee", k: "#5a4a52" }, { flat: "y" }),
  sproutpot: () => art(16, 24, ({ R, E, P }) => {    // v57 🌱 새싹 화분 (새내기 졸업)
    R(7, 6, 8, 14, "g"); E(4.5, 6, 3.6, 2, "l"); E(11.5, 5, 3.6, 2, "l"); E(4, 5.6, 2, 1, "L"); E(12, 4.6, 2, 1, "L"); E(8, 2, 1.8, 1.8, "p"); P(8, 2, "y");
    R(2, 13, 14, 15, "r"); R(3, 15, 13, 22, "o"); R(3, 15, 13, 16, "R"); R(4, 22, 12, 23, "R"); R(4, 13, 12, 13, "s");
  }, { g: "#5ea64a", l: "#8fd06f", L: "#b9e89c", p: "#ff9fb2", y: "#ffe27a", r: "#c8744a", R: "#a85a38", o: "#e08a58", s: "#6b4a3a" }, { flat: "y" }),
  bdaycake: () => art(22, 22, ({ R, E, P }) => {
    R(10, 0, 11, 4, "y"); P(10, 0, "o"); R(5, 2, 6, 5, "b"); P(5, 2, "o"); R(15, 2, 16, 5, "g"); P(15, 2, "o");
    E(11, 7, 9, 2.4, "w"); R(2, 7, 20, 14, "p"); R(2, 10, 20, 11, "w"); E(11, 14, 9, 2.4, "P"); for (const x of [4, 8, 12, 16]) P(x, 8, "r");
    E(11, 19, 10.5, 2.6, "s"); R(1, 16, 21, 18, "s");
  }, { y: "#ffd04a", o: "#ff8f4a", b: "#7cc6f0", g: "#8bd17c", w: "#fff8ee", p: "#ffb3c6", P: "#e88aa4", r: "#e8504a", s: "#d9dde4" }, { flat: "o" })
});
/* v47 🐠 어항 틀 (물고기는 decoHTML 에서 따로 헤엄치게) */
Object.assign(PROPS, {
  aquarium: () => art(40, 30, ({ R, E }) => {
    R(1, 3, 38, 24, "g"); R(2, 4, 37, 23, "w"); R(2, 4, 37, 6, "W"); R(2, 20, 37, 23, "s");
    E(8, 21, 2, 1.6, "v"); R(7, 14, 8, 20, "v"); R(9, 16, 10, 20, "V"); E(31, 21, 3, 1.4, "r"); E(34, 20, 1.4, 1.2, "r");
    R(0, 1, 39, 3, "k"); R(0, 24, 39, 26, "k"); R(3, 26, 5, 29, "k"); R(34, 26, 36, 29, "k");
  }, { g: "#cfeefc", w: "#9fdcf5", W: "#c9f0ff", s: "#f2d79c", v: "#6fbf6a", V: "#4fa04a", r: "#ff9f8c", k: "#6b5a52" }, { flat: "wWs", noOut: "wWsvVr" })
});
const TANK_CAPS = [3, 6, 10], TANK_UP = [0, 100, 200], TANK_BUY = 120;
const tankCap = () => TANK_CAPS[Math.min(2, S?.tankLv || 0)];
function tankFishHTML(list) {
  return `<span class="tkFish">${(list || []).slice(0, 10).map((k, i) => { const f = fishOf(k); if (!f) return "";
    const top = 18 + ((i * 37) % 52), dur = 7 + (i * 1.7) % 5, del = -(i * 1.3) % dur;
    return `<i style="top:${top}%;animation-duration:${dur}s;animation-delay:${del}s"><b>${fishArt(f)}</b></i>`; }).join("")}</span>`;
}
/* v47 🎨 가구 색 바꾸기 (한 가지 색으로 된 가구만) · 한 번 산 색은 계속 무료로 바꿔 끼우기 */
const COL_BASE = { sofa: 355, rug: 355, hammock: 355, ribboncush: 340, leopardsofa: 325, cushion: 165, tent: 30, padcush: 245 };   // 가구 원래 색(색상환 각도)
const COLORABLE = Object.keys(COL_BASE);
const DECO_COLORS = [["🩷 핑크", 345], ["🩵 하늘", 200], ["💜 라벤더", 265], ["💚 민트", 150], ["💛 레몬", 52]];
const colChoices = k => [["기본", 0], ...DECO_COLORS.filter(([, h]) => Math.min(Math.abs(h - COL_BASE[k]), 360 - Math.abs(h - COL_BASE[k])) > 30)];   // 원래 색이랑 비슷한 건 빼기
const COLOR_PRICE = 20;
const colFilterK = (k, hue) => hue && COL_BASE[k] != null ? `hue-rotate(${hue - COL_BASE[k]}deg)` : "";
const decoColOf = (d, k) => (d?.decoCol || {})[k] || 0;
function decoHTML(k, d) {                       // v47: 어항은 물고기까지 · 나머지는 그림 그대로
  return k === "aquarium" ? prop(k) + tankFishHTML(d?.tank) : prop(k);
}
/* v47 🛍 주간 한정 가구 그림 */
Object.assign(PROPS, {
  lavalamp: () => art(12, 30, ({ R, E }) => {
    E(6, 2, 2.6, 1.6, "m"); R(3, 2, 9, 3, "m");
    for (let y = 4; y < 22; y++) { const w = 2.4 + (y - 4) * .14; R(Math.round(6 - w), y, Math.round(5 + w), y, "g"); }
    E(5, 9, 1.6, 2, "b"); E(7, 15, 2, 2.4, "b"); E(5, 19, 1.4, 1.2, "b");
    R(1, 22, 10, 23, "m"); R(2, 24, 9, 29, "M");
  }, { m: "#b9a6c9", M: "#8a77a0", g: "#ff9fb2", b: "#ffd04a" }, { flat: "b" }),
  gumball: () => art(20, 32, ({ R, E, P }) => {
    E(10, 9, 8.5, 8.5, "g"); for (const [x, y, c] of [[6, 7, "r"], [10, 5, "y"], [13, 8, "b"], [8, 11, "v"], [12, 12, "r"], [5, 11, "y"], [14, 4, "v"], [10, 9, "b"]]) E(x, y, 1.5, 1.5, c);
    P(5, 4, "w"); P(6, 3, "w"); R(8, 0, 12, 1, "r");
    R(3, 17, 16, 30, "r"); R(3, 17, 16, 18, "R"); R(7, 21, 12, 24, "s"); E(9.5, 22.5, 1.4, 1.4, "S"); R(8, 26, 11, 28, "k"); R(2, 30, 17, 31, "R");
  }, { g: "#e6f6ff", r: "#ef5a6a", R: "#c23e4e", y: "#ffd04a", b: "#5fb6f0", v: "#7cd08a", w: "#ffffff", s: "#d9dde4", S: "#9aa0ab", k: "#3a2a30" }, { flat: "w", noOut: "w" }),
  cloudlamp: () => art(30, 16, ({ E, R }) => {
    E(9, 9, 6, 5, "w"); E(16, 6, 7, 6, "w"); E(23, 9, 6, 5, "w"); R(4, 9, 27, 13, "w"); E(16, 13, 11.5, 2.4, "c");
    E(12, 7, 1.4, 1, "y"); E(19, 5, 1, 1, "y");
  }, { w: "#fffbf2", c: "#ffe9b0", y: "#fff2c4" }, { flat: "y" })
});
/* v46 🥁 드러머의 집 가구 그림 */
Object.assign(PROPS, {
  drumkit: () => art(56, 40, ({ R, E, P }) => {
    R(6, 9, 7, 37, "m"); E(7, 8, 7.5, 2.2, "c"); E(7, 7.6, 5, 1, "C");                // 왼쪽 심벌
    R(49, 7, 50, 37, "m"); E(49, 6, 7.5, 2.2, "c"); E(49, 5.6, 5, 1, "C");            // 오른쪽 심벌
    R(3, 36, 11, 37, "m"); R(45, 36, 54, 37, "m");
    R(15, 15, 27, 21, "r"); E(21, 15, 6, 2.6, "w"); E(21, 21, 6, 1.8, "R", (x, y) => y >= 21); R(17, 16, 17, 21, "y");   // 왼쪽 탐
    R(30, 14, 42, 20, "r"); E(36, 14, 6, 2.6, "w"); E(36, 20, 6, 1.8, "R", (x, y) => y >= 20); R(40, 15, 40, 20, "y");   // 오른쪽 탐
    E(28, 28, 11.5, 11.5, "r"); E(28, 28, 9.6, 9.6, "w");                             // 베이스 드럼
    for (const [dx, dy] of [[0, -3], [3, -1], [2, 3], [-2, 3], [-3, -1]]) P(28 + dx, 28 + dy, "c"); E(28, 28, 1.6, 1.6, "c");   // 별
    R(4, 25, 17, 30, "s"); E(10.5, 25, 6.5, 2.4, "w"); R(4, 30, 17, 30, "S"); R(9, 31, 11, 37, "m");   // 스네어
    R(41, 27, 52, 33, "r"); E(46.5, 27, 6, 2.2, "w"); R(43, 34, 44, 37, "m"); R(49, 34, 50, 37, "m");  // 플로어 탐
  }, { m: "#9aa0ab", c: "#ffd04a", C: "#fff2a8", w: "#f4f1ea", r: "#d9455a", R: "#a8303f", y: "#ffd04a", s: "#c9ccd4", S: "#9aa0ab" }, { flat: "cCm", noOut: "mcC" }),
  ampstack: () => art(22, 30, ({ R, E }) => {
    R(1, 0, 20, 29, "b"); R(2, 1, 19, 5, "B"); for (const x of [5, 9, 13, 17]) E(x, 3, 1.1, 1.1, "g");
    R(3, 8, 18, 27, "k"); E(10.5, 17.5, 6.2, 6.2, "s"); E(10.5, 17.5, 2.6, 2.6, "k"); R(3, 26, 18, 27, "B");
  }, { b: "#3a3540", B: "#ffcf5a", g: "#f4f1ea", k: "#1e1b22", s: "#55505c" }, { flat: "g" }),
  bandposter: () => art(24, 30, ({ R, E, P }) => {
    R(0, 0, 23, 29, "p"); R(2, 2, 21, 27, "q"); E(12, 13, 6, 6, "r"); E(12, 13, 4, 4, "w"); E(12, 13, 1.6, 1.6, "r");
    R(4, 22, 19, 23, "y"); R(6, 25, 17, 25, "y"); P(5, 4, "y"); P(18, 6, "y"); P(19, 18, "w"); P(4, 17, "w");
  }, { p: "#2a2030", q: "#5a2a5a", r: "#ef4f5a", w: "#ffffff", y: "#ffd04a" }, { flat: "yw" }),
  spotlight: () => art(18, 22, ({ R, E }) => {
    R(8, 0, 9, 5, "k"); R(3, 5, 14, 6, "k"); R(4, 7, 13, 15, "b"); E(8.5, 15.5, 5.5, 3, "y"); E(8.5, 15.5, 3.4, 1.6, "w");
  }, { k: "#4a4552", b: "#2e2a36", y: "#ffe27a", w: "#fffbe0" }, { flat: "yw" }),
  sticks: () => art(16, 28, ({ R, E }) => {
    R(4, 2, 5, 18, "s"); R(10, 1, 11, 18, "s"); R(7, 3, 8, 18, "t"); E(4.5, 2, 1.2, 1.2, "S"); E(10.5, 1, 1.2, 1.2, "S"); E(7.5, 3, 1.2, 1.2, "S");
    R(1, 17, 14, 27, "c"); R(1, 17, 14, 18, "C"); R(3, 21, 12, 22, "C");
  }, { s: "#e8c38a", t: "#d9b07a", S: "#c99a5a", c: "#d9455a", C: "#a8303f" }, {})
});
/* v31 🐾 동물별 가구 그림 */
Object.assign(PROPS, {
  // 🐹 햄스터
  seedpile: () => art(26, 14, ({ E, P }) => {
    E(13, 12, 12, 7, "b", (x, y) => y <= 13);
    for (const [x, y] of [[5, 10], [8, 7], [12, 6], [16, 8], [19, 10], [10, 10], [14, 11], [21, 12], [3, 12], [17, 12], [12, 9]]) { P(x, y, "s"); P(x + 1, y, "S"); }
  }, { b: "#f4d39b", s: "#4a3426", S: "#f2efe6" }, { flat: "sS" }),
  hamslide: () => art(40, 30, ({ R, P }) => {
    R(3, 4, 4, 29, "k"); R(10, 4, 11, 29, "k"); for (let y = 7; y < 29; y += 5) R(4, y, 10, y, "k");
    R(2, 3, 13, 5, "p");
    for (let x = 13; x < 39; x++) { const y = Math.round(4 + (x - 13) * .92); R(x, y, x, y + 2, "y"); P(x, y + 3, "Y"); }
  }, { k: "#c98a6b", p: "#ff9f7a", y: "#7ec8ff", Y: "#4a8fd6" }, { flat: "" }),
  vending: () => art(22, 34, ({ R, P, E }) => {
    R(1, 1, 20, 33, "r"); R(3, 3, 18, 22, "g");
    for (let yy = 5; yy < 21; yy += 5) for (let xx = 5; xx < 17; xx += 4) { E(xx + .5, yy + 1, 1.4, 1.6, "s"); }
    R(3, 25, 12, 30, "d"); R(14, 25, 18, 27, "y"); P(16, 29, "w"); R(0, 0, 21, 1, "R");
  }, { r: "#ef6f5c", R: "#c9503a", g: "#dff4ff", s: "#f2c94c", d: "#4a3426", y: "#ffe27a", w: "#ffffff" }, { flat: "gsyw" }),
  // 🐸 개구리
  lilypad: () => art(30, 12, ({ E, R, P }) => {
    E(15, 7, 14, 5, "g"); R(15, 2, 16, 7, "G"); E(15, 7, 10, 3, "l", (x, y) => y >= 7);
    E(21, 4, 2.5, 2, "f"); P(21, 3, "y");
  }, { g: "#6fbf6a", G: "#4a9a48", l: "#8fd18a", f: "#ff9fc0", y: "#ffe27a" }, { flat: "y" }),
  mushroom: () => art(30, 30, ({ E, R, P }) => {
    E(15, 11, 14, 10, "r", (x, y) => y <= 12); R(1, 12, 28, 13, "R");
    for (const [x, y, r] of [[8, 6, 2], [17, 4, 1.6], [22, 8, 2], [12, 10, 1.4]]) E(x, y, r, r, "w");
    R(12, 14, 17, 28, "s"); R(13, 14, 14, 28, "S"); R(8, 28, 21, 29, "g");
  }, { r: "#ef6f5c", R: "#c9503a", w: "#ffffff", s: "#fff1dc", S: "#f2d9b8", g: "#6fbf6a" }, { flat: "wS" }),
  raindrop: () => art(34, 26, ({ R, E }) => {
    R(2, 1, 31, 2, "k"); for (const x of [5, 13, 21, 29]) R(x, 2, x, 8 + (x % 3) * 3, "t");
    for (const [x, y, c] of [[5, 11, "b"], [13, 14, "B"], [21, 12, "b"], [29, 17, "B"]]) { E(x + .5, y, 2.6, 3, c); R(x, y - 4, x, y - 3, c); }
    E(17, 22, 6, 3.2, "c"); E(13, 21, 3, 2.4, "c"); E(21, 21, 3, 2.4, "c");
  }, { k: "#a0745a", t: "#c9b8ab", b: "#7ec8ff", B: "#4fb4e8", c: "#ffffff" }, { flat: "t" }),
  // 🐿 날다람쥐
  branch: () => art(44, 14, ({ R, E, P }) => {
    R(0, 6, 43, 8, "b"); R(8, 3, 9, 6, "b"); R(9, 2, 13, 3, "b"); R(30, 8, 31, 11, "b"); R(31, 11, 35, 12, "b");
    E(13, 1.5, 2.5, 1.5, "g"); E(36, 12, 2.5, 1.5, "g"); E(22, 5, 2.4, 1.4, "g"); P(0, 7, "B"); P(43, 7, "B");
  }, { b: "#8a5a3c", B: "#6b4231", g: "#6fbf6a" }, {}),
  moonlamp: () => art(22, 30, ({ E, R, P }) => {
    R(10, 0, 11, 7, "k");
    E(11, 18, 10, 10, "m", (x, y) => Math.hypot(x + .5 - 16, y + .5 - 14) > 8.2);
    for (const [x, y] of [[4, 16], [6, 22], [8, 12]]) P(x, y, "M");
    P(18, 26, "s"); P(2, 9, "s"); P(19, 8, "s");
  }, { k: "#8a6a52", m: "#ffe27a", M: "#f2c94c", s: "#fff7c2" }, { flat: "sM" }),
  pouch: () => art(26, 30, ({ E, R, P }) => {
    R(12, 0, 13, 5, "k"); R(6, 5, 19, 6, "k");
    E(13, 18, 11, 12, "p", (x, y) => y >= 7); R(2, 7, 23, 10, "p");
    R(3, 8, 22, 9, "P"); E(13, 18, 6, 5, "d", (x, y) => y >= 13 && y <= 19);
    for (const x of [5, 11, 17]) P(x, 22, "h");
  }, { k: "#8a6a52", p: "#b59af0", P: "#8a6ad9", d: "#4d3a6a", h: "#ffffff" }, { flat: "h" }),
  // 🐹 기니피그
  carrotcush: () => art(30, 14, ({ E, R, P }) => {
    E(13, 8, 12, 5.5, "o"); for (const x of [6, 11, 16, 20]) R(x, 4, x, 12, "O");
    R(25, 5, 28, 6, "g"); R(25, 8, 29, 9, "g"); R(26, 3, 27, 4, "g"); R(26, 10, 27, 11, "g");
  }, { o: "#ffa64d", O: "#e8862a", g: "#6fbf6a" }, { flat: "O" }),
  haycabin: () => art(40, 32, ({ R, P }) => {
    for (let y = 0; y < 12; y++) { const hw = y * 1.7 + 2; R(Math.round(20 - hw), y, Math.round(20 + hw), y, y % 3 ? "h" : "H"); }
    R(3, 12, 36, 31, "w"); for (let x = 4; x < 36; x += 4) R(x, 12, x, 31, "W");
    R(15, 18, 24, 31, "d"); R(16, 17, 23, 17, "d"); R(6, 16, 11, 21, "g"); R(28, 16, 33, 21, "g");
  }, { h: "#f2d27a", H: "#d9b25a", w: "#c98a6b", W: "#a8744e", d: "#4a3426", g: "#bfe3f5" }, { flat: "HWg" }),
  veggie: () => art(26, 22, ({ R, E, P }) => {
    E(13, 9, 3, 6, "l"); E(8, 9, 4, 4, "c"); E(18, 8, 3, 4, "r"); R(17, 3, 19, 5, "g"); E(13, 4, 2, 3, "L");
    R(2, 11, 23, 21, "b"); for (let x = 3; x < 23; x += 3) R(x, 12, x, 20, "B"); R(1, 10, 24, 12, "B");
  }, { l: "#8fd18a", L: "#6fbf6a", c: "#c9e8a0", r: "#ef6f5c", g: "#6fbf6a", b: "#e2b77a", B: "#c99a5a" }, { flat: "B" }),
  // 🦔 고슴도치
  leafbed: () => art(32, 14, ({ E, P }) => {
    E(16, 9, 15, 5, "b"); E(16, 8, 12, 3.5, "B");
    for (const [x, y, c] of [[6, 7, "o"], [11, 5, "r"], [17, 6, "y"], [23, 5, "o"], [27, 8, "r"], [14, 9, "y"], [20, 9, "r"]]) { P(x, y, c); P(x + 1, y, c); P(x, y + 1, c); }
  }, { b: "#a8744e", B: "#c98a6b", o: "#ff9f4a", r: "#ef6f5c", y: "#f2c94c" }, { flat: "ory" }),
  applecush: () => art(22, 20, ({ E, R, P }) => {
    E(11, 12, 10, 8, "r"); E(7, 9, 3, 2.5, "R"); R(10, 1, 11, 5, "k"); E(15, 3, 3, 1.6, "g"); P(6, 8, "w");
  }, { r: "#ef4f5a", R: "#ff7f8a", k: "#6b4231", g: "#6fbf6a", w: "#ffffff" }, { flat: "w" }),
  acornhut: () => art(34, 34, ({ E, R, P }) => {
    E(17, 21, 15, 13, "a"); E(17, 9, 16, 8, "c", (x, y) => y <= 12); R(16, 0, 17, 3, "k");
    for (let x = 4; x < 31; x += 3) for (let y = 3; y < 12; y += 3) P(x + (y % 2), y, "C");
    E(17, 25, 5, 7, "d", (x, y) => y >= 21); R(12, 25, 22, 33, "d"); P(20, 28, "y");
  }, { a: "#c98a4a", c: "#8a5a3c", C: "#6b4231", k: "#6b4231", d: "#4a3426", y: "#ffe27a" }, { flat: "Cy" })
});
/* v32 🏠 인테리어 스타일 가구 그림 */
Object.assign(PROPS, {
  // 💖 갸루틱
  heartmirror: () => art(24, 22, ({ E, R, P }) => {
    E(7, 7, 6.5, 6.5, "p"); E(17, 7, 6.5, 6.5, "p"); for (let y = 8; y < 22; y++) { const hw = Math.max(0, 11.5 - (y - 8) * .85); R(Math.round(12 - hw), y, Math.round(12 + hw) - 1, y, "p"); }
    E(7.5, 8, 4.5, 4.5, "m"); E(16.5, 8, 4.5, 4.5, "m"); for (let y = 9; y < 18; y++) { const hw = Math.max(0, 8.5 - (y - 9) * .95); R(Math.round(12 - hw), y, Math.round(12 + hw) - 1, y, "m"); }
    R(6, 6, 7, 7, "w"); P(8, 9, "w"); for (const [x, y] of [[2, 3], [21, 4], [12, 1], [3, 12], [20, 12]]) P(x, y, "s");
  }, { p: "#ff5fa8", m: "#d9f2ff", w: "#ffffff", s: "#fff2a8" }, { flat: "wms" }),
  leopardsofa: () => art(44, 26, ({ R, E, P }) => {
    E(22, 7, 17, 6, "s", (x, y) => y <= 11); R(5, 7, 38, 13, "s"); R(2, 12, 41, 19, "s"); R(0, 9, 5, 19, "S"); R(38, 9, 43, 19, "S");
    for (const [x, y] of [[9, 8], [16, 5], [24, 7], [31, 5], [35, 10], [12, 15], [20, 13], [28, 16], [36, 15], [6, 16], [3, 11], [40, 12]]) { P(x, y, "k"); P(x + 1, y, "K"); P(x, y + 1, "K"); }
    R(3, 20, 5, 25, "g"); R(38, 20, 40, 25, "g");
  }, { s: "#d93a86", S: "#a8205e", k: "#4a1030", K: "#ffb3dc", g: "#ffd04a" }, { flat: "kKg" }),
  discoball: () => art(20, 30, ({ R, E, P }) => {
    R(9, 0, 10, 9, "k"); E(10, 19, 9, 9, "s");
    for (let y = 11; y < 29; y += 3) for (let x = 2; x < 19; x += 3) P(x + (y % 2), y, "w");
    for (const [x, y] of [[6, 15], [13, 22], [8, 24], [14, 14]]) P(x, y, "p"); P(5, 14, "W"); P(6, 13, "W");
  }, { k: "#8a6a52", s: "#c9ced8", w: "#ffffff", W: "#ffffff", p: "#ff8fc8" }, { flat: "wWp" }),
  // 🎀 귀여움
  bearplush: () => art(22, 24, ({ E, P, R }) => {
    E(4.5, 4.5, 3.4, 3.4, "b"); E(17.5, 4.5, 3.4, 3.4, "b"); E(4.5, 4.5, 1.6, 1.6, "B"); E(17.5, 4.5, 1.6, 1.6, "B");
    E(11, 9, 7.5, 6.5, "b"); E(11, 19, 7, 5, "b"); E(11, 11.5, 3, 2, "m"); P(8, 8, "k"); P(14, 8, "k"); P(11, 11, "k");
    E(4, 20, 2.6, 2.6, "b"); E(18, 20, 2.6, 2.6, "b"); R(8, 15, 14, 16, "r"); E(11, 15.5, 1.6, 1.4, "r");
  }, { b: "#e8b98a", B: "#ffb3c1", m: "#fff1dc", k: "#3a2a24", r: "#ff7f9f" }, { flat: "kr" }),
  cakechair: () => art(28, 26, ({ R, E, P }) => {
    R(2, 10, 25, 23, "c"); R(2, 15, 25, 16, "s"); E(14, 10, 12, 3.5, "w");
    for (const x of [4, 9, 14, 19, 24]) { R(x, 11, x + 1, 13, "w"); }
    E(14, 5, 3, 3, "r"); R(14, 1, 14, 2, "g"); P(13, 4, "R"); R(2, 23, 25, 25, "b");
  }, { c: "#fff1dc", s: "#ff9fb8", w: "#ffffff", r: "#ef4f5a", R: "#ffb3b3", g: "#6fbf6a", b: "#e8c8a8" }, { flat: "Rg" }),
  starmobile: () => art(34, 26, ({ R, P }) => {
    R(2, 1, 31, 2, "k"); const star = (cx, cy, c) => { R(cx - 1, cy - 2, cx, cy + 2, c); R(cx - 3, cy - 1, cx + 2, cy, c); P(cx - 2, cy + 2, c); P(cx + 1, cy + 2, c); };
    for (const [x, len, c] of [[6, 9, "y"], [13, 15, "p"], [20, 7, "m"], [27, 12, "y"]]) { R(x, 3, x, 3 + len, "t"); star(x + 1, 6 + len, c); }
  }, { k: "#c98a6b", t: "#d9c9bc", y: "#ffe27a", p: "#ffb3c8", m: "#a8e6d4" }, { flat: "t" }),
  // 🤍 심플
  woodtable: () => art(26, 24, ({ R }) => {
    R(0, 2, 25, 4, "w"); R(2, 5, 23, 12, "W"); R(4, 7, 21, 8, "d"); R(12, 9, 13, 10, "k");
    R(3, 13, 4, 23, "w"); R(21, 13, 22, 23, "w"); R(9, 0, 14, 1, "g"); R(10, -1, 13, 0, "G");
  }, { w: "#d9b88a", W: "#e8cfa8", d: "#c9a574", k: "#8a6a4a", g: "#ffffff", G: "#e8e8e8" }, { flat: "kgG" }),
  standlamp: () => art(16, 44, ({ R, E }) => {
    for (let y = 0; y < 11; y++) { const hw = 3 + y * .45; R(Math.round(8 - hw), y, Math.round(8 + hw) - 1, y, "s"); }
    R(7, 11, 8, 41, "k"); R(3, 41, 12, 43, "k"); E(8, 12, 3, 1.5, "y");
  }, { s: "#f7f1e8", k: "#4a4a4a", y: "#fff2a8" }, { flat: "y" }),
  poster: () => art(20, 26, ({ R, E }) => {
    R(0, 0, 19, 25, "f"); R(1, 1, 18, 24, "w"); E(10, 10, 5, 5, "o"); R(4, 17, 15, 17, "k"); R(6, 20, 13, 20, "g");
  }, { f: "#3a3a3a", w: "#faf8f4", o: "#ff9f7a", k: "#3a3a3a", g: "#b8b8b8" }, { flat: "wokg" }),
  // 🌿 내추럴
  monstera: () => art(26, 32, ({ R, E, P }) => {
    E(8, 10, 7, 6, "g"); E(18, 8, 7, 6.5, "g"); E(13, 15, 7, 6, "G");
    for (const [x, y] of [[5, 10], [9, 8], [17, 6], [20, 10], [11, 16], [15, 14]]) P(x, y, "c");
    R(12, 18, 13, 22, "s"); R(5, 22, 20, 23, "P"); R(6, 24, 19, 31, "p");
  }, { g: "#4fa060", G: "#6fbf6a", c: "#f4f0e6", s: "#3f7a48", p: "#e8dcc8", P: "#c9b89a" }, { flat: "c" }),
  rattanchair: () => art(30, 30, ({ R, E, P }) => {
    E(15, 11, 13, 11, "r", (x, y) => y <= 15); for (let y = 2; y < 16; y += 2) for (let x = 3; x < 28; x += 2) P(x + (y % 4 ? 1 : 0), y, "R");
    R(4, 15, 25, 19, "c"); R(5, 16, 24, 17, "C"); R(6, 20, 7, 29, "r"); R(22, 20, 23, 29, "r");
  }, { r: "#d9b380", R: "#b8905a", c: "#f4efe6", C: "#e3dccd" }, { flat: "RC" }),
  wreath: () => art(24, 24, ({ E, P }) => {
    E(12, 12, 10.5, 10.5, "g", (x, y) => Math.hypot(x + .5 - 12, y + .5 - 12) > 6);
    for (const [x, y, c] of [[5, 6, "p"], [17, 5, "y"], [20, 13, "p"], [15, 20, "w"], [6, 17, "y"], [3, 12, "w"], [11, 2, "w"]]) { P(x, y, c); P(x + 1, y, c); P(x, y + 1, c); }
    P(12, 21, "b"); P(11, 22, "b"); P(13, 22, "b");
  }, { g: "#8faf78", p: "#f2b8c8", y: "#f2d27a", w: "#ffffff", b: "#c98a6b" }, { flat: "pywb" })
});
/* v32 가구 추가 그림 (인테리어 +3씩 · 새 방 2개 · 공용/동물별) */
Object.assign(PROPS, {
  // 💖 파티걸의 방
  lipstick: () => art(12, 30, ({ R, E }) => { R(2, 14, 9, 29, "g"); R(1, 12, 10, 14, "G"); R(3, 4, 8, 11, "r"); E(5.5, 4, 2.5, 3, "r", (x, y) => y <= 4 && x >= 3 && x <= 8); R(4, 5, 4, 10, "R"); }, { g: "#ffd04a", G: "#e0a92a", r: "#ef3f6a", R: "#ff8fb0" }, { flat: "R" }),
  vanity: () => art(30, 34, ({ R, E }) => { E(15, 7, 8, 7, "p"); E(15, 7, 6, 5, "m"); R(11, 3, 12, 5, "w"); R(1, 14, 28, 17, "p"); R(3, 18, 26, 25, "P"); R(13, 20, 16, 21, "g"); R(3, 26, 4, 33, "P"); R(25, 26, 26, 33, "P"); R(20, 11, 22, 13, "r"); R(6, 11, 8, 13, "g"); }, { p: "#ffb3d4", P: "#ff8fc0", m: "#d9f2ff", w: "#ffffff", g: "#ffd04a", r: "#ef3f6a" }, { flat: "wgr" }),
  heartballoon: () => art(20, 36, ({ E, R, P }) => { E(6, 6, 5, 5, "r"); E(14, 6, 5, 5, "r"); for (let y = 7; y < 18; y++) { const hw = Math.max(0, 9.5 - (y - 7) * .9); R(Math.round(10 - hw), y, Math.round(10 + hw) - 1, y, "r"); } P(5, 4, "w"); P(6, 3, "w"); for (let y = 18; y < 36; y++) P(10 + Math.round(Math.sin(y / 2)), y, "k"); }, { r: "#ff5fa8", w: "#ffffff", k: "#c9a0b8" }, { flat: "wk" }),
  // 🎀 인형 수집가의 방
  bunnyplush: () => art(20, 28, ({ E, P, R }) => { E(6, 5, 2.4, 5.5, "w"); E(14, 5, 2.4, 5.5, "w"); E(6, 5, 1.1, 4, "p"); E(14, 5, 1.1, 4, "p"); E(10, 14, 7, 6, "w"); E(10, 23, 6.5, 5, "w"); P(7, 13, "k"); P(13, 13, "k"); P(10, 16, "p"); E(4, 22, 2, 2, "w"); E(16, 22, 2, 2, "w"); R(7, 19, 13, 19, "r"); }, { w: "#fff6f2", p: "#ffb3c1", k: "#3a2a24", r: "#a8d8f0" }, { flat: "kpr" }),
  dollhouse: () => art(32, 34, ({ R, P }) => { for (let y = 0; y < 12; y++) { const hw = y * 1.35 + 2; R(Math.round(16 - hw), y, Math.round(16 + hw) - 1, y, "r"); } R(3, 12, 28, 33, "w"); R(6, 15, 12, 21, "g"); R(19, 15, 25, 21, "g"); R(13, 24, 18, 33, "d"); P(17, 28, "y"); R(9, 18, 9, 18, "k"); R(6, 22, 12, 22, "p"); R(19, 22, 25, 22, "p"); }, { r: "#ff8fb0", w: "#fff1dc", g: "#bfe3f5", d: "#c98a6b", y: "#ffd04a", k: "#26202a", p: "#ffb3c8" }, { flat: "gyk" }),
  ribboncush: () => art(28, 16, ({ E, R, P }) => { E(14, 10, 12, 5.5, "p"); E(9, 4, 4.5, 3, "r"); E(19, 4, 4.5, 3, "r"); R(12, 2, 16, 6, "R"); R(11, 6, 12, 9, "r"); R(16, 6, 17, 9, "r"); }, { p: "#ffd1e0", r: "#ff7f9f", R: "#ef5f80" }, {}),
  // 🤍 깔끔쟁이 원룸
  whiteshelf: () => art(34, 18, ({ R, E }) => { R(0, 8, 33, 10, "w"); R(2, 11, 3, 14, "k"); R(30, 11, 31, 14, "k"); R(4, 1, 9, 7, "b"); R(10, 3, 14, 7, "B"); E(24, 5, 3.5, 3, "g"); R(23, 6, 25, 7, "p"); }, { w: "#ffffff", k: "#c9c9c9", b: "#b8c4d6", B: "#e8d8c8", g: "#8fbf8a", p: "#e8dcc8" }, {}),
  roundrug: () => art(36, 12, ({ E }) => { E(18, 6, 17, 5.5, "r"); E(18, 6, 13, 3.8, "R"); E(18, 6, 8, 2.2, "r"); }, { r: "#ece6dc", R: "#f8f4ee" }, { flat: "rR" }),
  diffuser: () => art(12, 24, ({ R, E }) => { R(2, 13, 9, 23, "g"); R(4, 11, 7, 12, "g"); R(5, 0, 5, 10, "k"); R(7, 1, 7, 10, "k"); R(3, 2, 3, 10, "k"); E(5.5, 18, 2.5, 3, "G"); }, { g: "#e8f0f2", G: "#c9dce0", k: "#8a6a4a" }, { flat: "k" }),
  // 🌿 숲속 화가의 오두막
  easel: () => art(28, 38, ({ R, P }) => { for (let y = 0; y < 38; y++) { P(Math.round(10 - y * .2), y, "w"); P(Math.round(18 + y * .2), y, "w"); } R(5, 6, 23, 22, "c"); R(7, 8, 21, 20, "C"); R(9, 14, 19, 20, "g"); R(11, 10, 14, 13, "y"); R(4, 23, 24, 24, "w"); }, { w: "#a8744e", c: "#f4efe6", C: "#d9ecf5", g: "#8fbf78", y: "#ffd04a" }, { flat: "Cgy" }),
  hangplant: () => art(20, 32, ({ R, E, P }) => { R(9, 0, 10, 4, "k"); for (let y = 4; y < 11; y++) { P(Math.round(9 - (y - 4) * .8), y, "k"); P(Math.round(10 + (y - 4) * .8), y, "k"); } R(3, 11, 16, 17, "p"); E(9.5, 11, 7.5, 3, "g", (x, y) => y <= 11); for (const vx of [4, 15]) { R(vx, 17, vx, 29, "g"); for (let y = 19; y < 30; y += 3) { P(vx - 1, y, "G"); P(vx + 1, y + 1, "G"); } } }, { k: "#c9a87a", p: "#f4efe6", g: "#4fa060", G: "#86d27f" }, {}),
  woodstool: () => art(22, 16, ({ E, R }) => { R(4, 4, 17, 15, "b"); E(10.5, 4, 9, 3, "t"); E(10.5, 4, 5.5, 1.8, "T"); E(10.5, 4, 2, .8, "t"); R(7, 8, 7, 14, "B"); R(14, 7, 14, 13, "B"); }, { b: "#a8744e", B: "#8a5a3c", t: "#e8c89a", T: "#d4b080" }, { flat: "B" }),
  // 🌙 천문학자의 다락방
  telescope: () => art(30, 34, ({ R, P }) => { for (let i = 0; i < 18; i++) R(6 + i, 12 - Math.round(i * .5), 7 + i, 15 - Math.round(i * .5), i > 13 ? "B" : "b"); R(4, 13, 6, 16, "B"); R(14, 12, 15, 33, "k"); P(13, 33, "k"); R(8, 18, 8, 33, "k"); R(20, 18, 20, 33, "k"); P(26, 2, "y"); P(28, 5, "y"); }, { b: "#3f5f9a", B: "#ffd04a", k: "#6b4a3a", y: "#fff2a8" }, { flat: "y" }),
  globe: () => art(20, 24, ({ E, R, P }) => { E(10, 9, 8, 8, "n"); for (const [x, y] of [[6, 5], [9, 7], [13, 4], [12, 11], [7, 12], [15, 9]]) P(x, y, "y"); R(6, 7, 9, 7, "w"); R(9, 7, 12, 11, "w"); R(9, 18, 10, 20, "g"); R(5, 21, 14, 23, "g"); }, { n: "#2c3c7a", y: "#fff2a8", w: "#8fa8e0", g: "#c9a03a" }, { flat: "yw" }),
  planetmobile: () => art(36, 28, ({ R, E }) => { R(2, 1, 33, 2, "k"); for (const [x, len] of [[6, 8], [14, 14], [22, 6], [30, 11]]) R(x, 3, x, 3 + len, "t"); E(6, 14, 3, 3, "o"); E(14, 21, 4, 4, "b"); R(8, 21, 20, 21, "y"); E(22, 12, 2.5, 2.5, "r"); E(30, 18, 3.5, 3.5, "y"); }, { k: "#8a6a52", t: "#c9b8ab", o: "#ff9f4a", b: "#8fa8e0", y: "#ffd04a", r: "#ef6f5c" }, { flat: "t" }),
  starlamp: () => art(18, 18, ({ R, P }) => { R(7, 0, 10, 17, "y"); R(0, 5, 17, 9, "y"); R(3, 10, 6, 14, "y"); R(11, 10, 14, 14, "y"); R(2, 15, 4, 17, "y"); R(13, 15, 15, 17, "y"); R(7, 6, 10, 9, "Y"); }, { y: "#ffe27a", Y: "#fff8d0" }, { flat: "Y" }),
  bookstack: () => art(22, 20, ({ R }) => { R(1, 15, 20, 19, "b"); R(3, 10, 18, 14, "g"); R(2, 5, 17, 9, "r"); R(5, 0, 16, 4, "y"); R(3, 16, 18, 16, "w"); R(5, 11, 16, 11, "w"); R(4, 6, 15, 6, "w"); }, { b: "#3f5f9a", g: "#6fbf6a", r: "#ef6f5c", y: "#ffd04a", w: "#fff1dc" }, {}),
  starmap: () => art(24, 20, ({ R, P }) => { R(0, 0, 23, 19, "f"); R(2, 2, 21, 17, "n"); const pts = [[5, 5], [9, 8], [13, 6], [17, 10], [12, 13], [7, 14]]; pts.forEach(([x, y]) => P(x, y, "y")); for (let i = 0; i < pts.length - 1; i++) { const [a, b] = pts[i], [c, d] = pts[i + 1]; for (let t = .25; t < 1; t += .25) P(Math.round(a + (c - a) * t), Math.round(b + (d - b) * t), "l"); } }, { f: "#c9a03a", n: "#1f2a5a", y: "#fff2a8", l: "#6f80c0" }, { flat: "nyl" }),
  // 🎮 게이머의 방
  gamedesk: () => art(40, 30, ({ R, P }) => { R(8, 0, 31, 13, "k"); R(10, 2, 29, 11, "s"); R(13, 5, 17, 8, "p"); R(21, 4, 26, 9, "c"); R(18, 14, 21, 16, "k"); R(0, 17, 39, 19, "d"); R(2, 20, 3, 29, "d"); R(36, 20, 37, 29, "d"); R(10, 15, 22, 16, "K"); P(30, 15, "p"); P(32, 15, "c"); }, { k: "#2a2a3a", s: "#3a3f6a", p: "#ff5fd0", c: "#4ff0e0", d: "#5a5a6a", K: "#4a4a5a" }, { flat: "pc" }),
  gamechair: () => art(24, 34, ({ R, E }) => { R(5, 0, 18, 18, "r"); R(7, 2, 16, 16, "k"); R(10, 3, 13, 14, "r"); R(3, 17, 20, 21, "r"); R(1, 14, 3, 20, "k"); R(20, 14, 22, 20, "k"); R(11, 22, 12, 28, "k"); R(4, 29, 19, 30, "k"); E(4, 32, 1.5, 1.5, "k"); E(19, 32, 1.5, 1.5, "k"); E(11.5, 32, 1.5, 1.5, "k"); }, { r: "#ef3f6a", k: "#2a2a3a" }, {}),
  arcade: () => art(24, 40, ({ R, E }) => { R(2, 0, 21, 6, "p"); R(3, 2, 20, 4, "y"); R(2, 7, 21, 39, "b"); R(4, 9, 19, 20, "k"); R(6, 11, 17, 18, "s"); R(1, 21, 22, 25, "B"); E(8, 23, 1.6, 1.6, "r"); R(8, 20, 8, 22, "k"); E(14, 23, 1.2, 1.2, "c"); E(18, 23, 1.2, 1.2, "y"); R(9, 30, 14, 34, "k"); }, { p: "#ff5fd0", y: "#fff2a8", b: "#5a3fa8", B: "#3f2a80", k: "#1a1a2a", s: "#4ff0e0", r: "#ef3f6a", c: "#4ff0e0" }, { flat: "ysc" }),
  neonsign: () => art(26, 22, ({ E, R }) => { E(8, 8, 6, 6, "n"); E(18, 8, 6, 6, "n"); for (let y = 9; y < 21; y++) { const hw = Math.max(0, 11.5 - (y - 9) * 1); R(Math.round(13 - hw), y, Math.round(13 + hw) - 1, y, "n"); } E(8, 8, 4, 4, "x"); E(18, 8, 4, 4, "x"); for (let y = 9; y < 18; y++) { const hw = Math.max(0, 8.5 - (y - 9) * 1); R(Math.round(13 - hw), y, Math.round(13 + hw) - 1, y, "x"); } }, { n: "#ff5fd0", x: "#ffd1f2" }, { flat: "nx" }),
  padcush: () => art(30, 16, ({ E, R, P }) => { E(7, 9, 6.5, 6, "g"); E(23, 9, 6.5, 6, "g"); R(7, 4, 23, 13, "g"); R(4, 8, 9, 9, "k"); R(6, 6, 7, 11, "k"); E(21, 7, 1.3, 1.3, "r"); E(24, 9, 1.3, 1.3, "c"); E(18, 9, 1.3, 1.3, "y"); E(21, 11, 1.3, 1.3, "b"); }, { g: "#8a7ad9", k: "#2a2a3a", r: "#ef3f6a", c: "#4ff0e0", y: "#ffd04a", b: "#7ec8ff" }, { flat: "rcyb" }),
  speaker: () => art(14, 24, ({ R, E }) => { R(0, 0, 13, 23, "k"); E(7, 7, 4, 4, "g"); E(7, 7, 2, 2, "K"); E(7, 17, 5, 5, "g"); E(7, 17, 2.5, 2.5, "K"); R(0, 23, 13, 23, "p"); }, { k: "#2a2a3a", g: "#4a4a5a", K: "#1a1a2a", p: "#4ff0e0" }, { flat: "p" }),
  // 🏠 공용 추가
  piano: () => art(36, 30, ({ R }) => { R(0, 0, 35, 13, "k"); R(2, 2, 33, 4, "K"); R(0, 14, 35, 19, "w"); for (let x = 2; x < 35; x += 3) R(x, 14, x, 19, "g"); for (const x of [3, 6, 12, 15, 18, 24, 27, 33]) R(x, 14, x + 1, 16, "k"); R(2, 20, 4, 29, "k"); R(31, 20, 33, 29, "k"); }, { k: "#2a2228", K: "#4a3a42", w: "#ffffff", g: "#c9c9c9" }, { flat: "wg" }),
  fishbowl: () => art(24, 22, ({ E, R, P }) => { E(12, 12, 10.5, 9.5, "g"); E(12, 13, 9, 7.5, "w", (x, y) => y >= 8); R(6, 2, 17, 3, "g"); E(9, 13, 2.5, 1.5, "o"); P(12, 13, "o"); P(8, 12, "k"); E(15, 17, 2, 1.2, "o"); R(5, 20, 18, 21, "s"); P(10, 8, "W"); }, { g: "#d9f2ff", w: "#7ec8f0", o: "#ff8f4a", k: "#26202a", s: "#f4e2b8", W: "#ffffff" }, { flat: "okW" }),
  snowglobe: () => art(20, 22, ({ E, R, P }) => { E(10, 8, 8, 8, "g"); R(3, 15, 16, 20, "b"); R(2, 17, 17, 18, "B"); E(10, 12, 3, 2.5, "w"); E(10, 8.5, 2, 2, "w"); P(9, 8, "k"); P(11, 8, "k"); for (const [x, y] of [[5, 5], [14, 4], [7, 10], [15, 10], [11, 3]]) P(x, y, "w"); }, { g: "#d9f2ff", b: "#c9503a", B: "#ffd04a", w: "#ffffff", k: "#26202a" }, { flat: "wk" }),
  lantern: () => art(14, 24, ({ R, E }) => { R(5, 0, 8, 2, "k"); R(2, 3, 11, 4, "k"); R(3, 5, 10, 19, "g"); E(6.5, 12, 2.5, 4, "y"); R(2, 20, 11, 22, "k"); R(3, 5, 3, 19, "k"); R(10, 5, 10, 19, "k"); }, { k: "#4a3a32", g: "#fff6d0", y: "#ffc94a" }, { flat: "y" }),
  // 🐹 햄스터 추가
  sunpot: () => art(18, 34, ({ R, E, P }) => { for (let a = 0; a < 12; a++) { const t = a / 12 * Math.PI * 2; E(9 + Math.cos(t) * 5.5, 7 + Math.sin(t) * 5.5, 2, 2, "y"); } E(9, 7, 3.8, 3.8, "b"); R(8, 13, 9, 25, "g"); E(5, 19, 3, 1.5, "g"); E(13, 22, 3, 1.5, "g"); R(3, 25, 14, 26, "P"); R(4, 27, 13, 33, "p"); P(8, 6, "B"); P(10, 8, "B"); }, { y: "#ffd04a", b: "#7a4a24", B: "#4a2a14", g: "#6fbf6a", p: "#ef8f6c", P: "#d9734f" }, { flat: "B" }),
  hamcastle: () => art(36, 34, ({ R, P }) => { R(2, 10, 33, 33, "c"); for (const x of [2, 8, 14, 20, 26, 32]) R(x, 6, x + 1, 9, "c"); R(0, 2, 7, 33, "C"); R(28, 2, 35, 33, "C"); for (const x of [0, 3, 6, 28, 31, 34]) R(x, 0, x, 1, "C"); R(14, 20, 21, 33, "d"); R(15, 18, 20, 19, "d"); R(3, 10, 4, 14, "w"); R(31, 10, 32, 14, "w"); R(30, -1, 30, 0, "k"); R(31, -1, 33, 0, "r"); P(16, 26, "y"); }, { c: "#f4d39b", C: "#e8b878", d: "#8a5a3c", w: "#bfe3f5", k: "#6b4231", r: "#ef6f5c", y: "#ffd04a" }, { flat: "wy" }),
  // 🐸·🐿·🐹·🦔 추가
  waterlily: () => art(34, 14, ({ E, R, P }) => { E(17, 8, 16, 5.5, "w"); E(17, 8, 13, 4, "W"); E(10, 8, 4.5, 2, "g"); E(24, 9, 4, 1.8, "g"); for (const [dx, dy] of [[0, -2], [2, -1], [-2, -1], [1, 1], [-1, 1]]) E(23 + dx, 6 + dy, 1.2, 1.2, "p"); P(23, 6, "y"); }, { w: "#4fa8e0", W: "#7ec8f0", g: "#6fbf6a", p: "#ffb3d4", y: "#ffe27a" }, { flat: "y" }),
  leafumbrella: () => art(30, 34, ({ E, R, P }) => { E(15, 9, 14, 8, "g", (x, y) => y <= 10); for (let x = 3; x < 28; x += 4) P(x, 10, "G"); R(14, 2, 15, 10, "G"); R(14, 10, 15, 30, "s"); R(11, 30, 14, 31, "s"); P(11, 29, "s"); }, { g: "#6fbf6a", G: "#4a9a48", s: "#8a5a3c" }, {}),
  nutjar: () => art(16, 20, ({ R, E }) => { R(2, 4, 13, 19, "g"); R(3, 1, 12, 3, "l"); E(6, 13, 2.5, 3, "n"); E(10, 15, 2.5, 3, "n"); E(8, 9, 2.5, 3, "n"); R(5, 10, 7, 10, "N"); R(9, 12, 11, 12, "N"); }, { g: "#e8f4f8", l: "#c98a6b", n: "#c98a4a", N: "#8a5a3c" }, { flat: "N" }),
  starhammock: () => art(34, 18, ({ R, P }) => { for (let x = 0; x < 34; x++) { const t = (x - 17) / 17, y = Math.round(2 + 10 * (1 - t * t)); R(x, y, x, y + 3, "n"); if (x % 5 === 2) P(x, y + 1, "y"); } R(0, 0, 1, 3, "k"); R(32, 0, 33, 3, "k"); }, { n: "#5a6ac9", y: "#fff2a8", k: "#8a6a52" }, { flat: "y" }),
  lettucebed: () => art(32, 14, ({ E, P }) => { E(16, 8, 15, 5.5, "g"); E(16, 7, 12, 4, "l"); E(16, 7, 7, 2.2, "L"); for (const x of [4, 10, 16, 22, 28]) P(x, 4, "g"); }, { g: "#6fbf6a", l: "#a8e08a", L: "#d8f4c0" }, { flat: "L" }),
  vegtunnel: () => art(40, 18, ({ E, R }) => { R(4, 2, 35, 15, "o"); for (let x = 7; x < 34; x += 5) R(x, 2, x, 15, "O"); E(4, 8.5, 3.5, 6.5, "o"); E(4, 8.5, 2, 4.5, "d"); E(36, 8.5, 3, 6.5, "O"); R(34, 0, 38, 2, "g"); }, { o: "#ffa64d", O: "#e8862a", d: "#5a3a2a", g: "#6fbf6a" }, { flat: "O" }),
  mushlamp: () => art(18, 22, ({ E, R, P }) => { E(9, 8, 8, 6.5, "r", (x, y) => y <= 9); for (const [x, y] of [[5, 5], [11, 4], [13, 7]]) P(x, y, "w"); R(6, 10, 11, 20, "y"); R(3, 21, 14, 21, "g"); }, { r: "#ff8f6a", w: "#fff8e0", y: "#fff2b8", g: "#6fbf6a" }, { flat: "w" }),
  pinecone: () => art(14, 20, ({ E, P }) => { E(7, 11, 5.5, 8, "b"); for (let y = 5; y < 19; y += 3) for (let x = 3; x < 12; x += 3) P(x + (y % 2), y, "B"); P(7, 2, "g"); P(6, 1, "g"); P(8, 1, "g"); }, { b: "#a8744e", B: "#6b4231", g: "#6fbf6a" }, { flat: "B" })
});
/* v60-8 🛋 새 가구 그림 */
Object.assign(PROPS, {
  beanbag: () => art(30, 24, ({ E, P }) => { E(15, 14, 14, 9.5, "b"); E(15, 18, 13, 5, "d", (x, y) => y >= 18); E(15, 11, 7, 3, "d"); E(9, 9, 5, 4, "l"); E(22, 10, 4.5, 3.5, "l"); P(9, 7, "w"); P(10, 7, "w"); }, { b: "#ff9fb3", d: "#e87d95", l: "#ffc2cf", w: "#fff" }),
  toybox: () => art(24, 24, ({ R, E, P }) => { E(7, 6, 4, 4, "B"); P(6, 4, "w"); R(14, 0, 15, 8, "g"); E(14.5, 1, 2.5, 1.5, "y"); E(19, 6, 3, 3, "t"); P(17, 4, "t"); P(21, 4, "t"); P(18, 6, "k"); P(20, 6, "k"); R(1, 10, 22, 23, "r"); R(0, 8, 23, 10, "R"); R(1, 15, 22, 17, "y"); R(10, 14, 13, 18, "w"); }, { r: "#ef6f5c", R: "#c9523f", y: "#ffd23f", w: "#fff", B: "#6fb8ff", g: "#6fbf6a", t: "#c98a5a", k: "#2a2228" }, { flat: "wk" }),
  teatable: () => art(30, 26, ({ R, E, P }) => { R(5, 10, 6, 25, "t"); R(23, 10, 24, 25, "t"); R(4, 24, 7, 25, "T"); R(22, 24, 25, 25, "T"); E(15, 9, 14, 3, "w"); R(2, 9, 28, 12, "w"); for (let x = 3; x < 28; x += 4) P(x, 12, "p"); E(10, 5, 3.6, 3, "p"); R(9, 1, 11, 2, "p"); R(13, 4, 15, 5, "p"); P(6, 4, "p"); R(18, 4, 21, 7, "w"); P(22, 5, "w"); R(18, 4, 21, 4, "c"); E(25, 7, 2.5, 1.2, "y"); }, { t: "#c98a5a", T: "#a8714c", w: "#fff8f0", p: "#ff9fb3", c: "#c98a5a", y: "#ffd9a0" }),
  cloudrug: () => art(52, 12, ({ E, R }) => { E(11, 6, 10, 5, "w"); E(25, 5, 11, 5, "w"); E(40, 6, 10, 5, "w"); R(4, 6, 47, 10, "w"); R(4, 10, 47, 11, "s"); E(18, 6, 3, 1.5, "b"); E(34, 7, 3, 1.5, "b"); }, { w: "#ffffff", s: "#a9c8ea", b: "#d2e6fb", o: "#8fb3dc" }, { flat: "wsb" }),
  candles: () => art(18, 20, ({ R, P }) => { R(1, 9, 5, 19, "p"); R(7, 5, 11, 19, "c"); R(13, 11, 16, 19, "m"); for (const [x, y] of [[3, 7], [9, 3], [14, 9]]) { P(x, y, "y"); P(x, y - 1, "f"); P(x, y + 1, "k"); } R(0, 19, 17, 19, "t"); }, { p: "#ffc2cf", c: "#fff3d6", m: "#c8f0e0", y: "#ffd23f", f: "#ff9a3c", k: "#5a3a2c", t: "#c98a5a" }, { flat: "yfk" }),
  photowall: () => art(36, 20, ({ R, E, P }) => {
    const fr = (x0, y0, x1, y1, c, bg) => { R(x0, y0, x1, y1, c); R(x0 + 1, y0 + 1, x1 - 1, y1 - 1, bg); };
    fr(0, 3, 11, 14, "f", "s"); E(5.5, 10, 3.5, 2.5, "h"); P(4, 9, "k"); P(7, 9, "k");
    fr(13, 0, 23, 13, "F", "q"); E(18, 6, 2.5, 2.5, "y"); R(14, 10, 22, 12, "g");
    fr(25, 5, 35, 17, "f", "p"); for (const [x, y] of [[28, 9], [32, 8], [30, 13]]) { P(x, y, "w"); P(x + 1, y, "h"); }
  }, { f: "#a8714c", F: "#e8c8a8", s: "#fff1dc", q: "#9fd6ff", p: "#ffe0e8", h: "#ef9a6c", k: "#5a3a2c", y: "#ffe27a", g: "#8fd06d", w: "#fff" }, { flat: "k" }),
  whaleplush: () => art(28, 18, ({ E, R, P }) => { E(12, 11, 11, 6, "b"); E(12, 14, 9, 3, "w", (x, y) => y >= 13); R(22, 7, 24, 11, "b"); R(24, 4, 26, 7, "b"); R(21, 4, 22, 6, "b"); P(6, 10, "k"); E(9, 12, 1.4, .9, "p"); R(9, 1, 9, 4, "j"); P(8, 1, "j"); P(10, 1, "j"); }, { b: "#7fb6e8", w: "#eaf4ff", k: "#2a2228", p: "#ffb3c4", j: "#9fd8ff" }, { flat: "kpj" }),
  sunbed: () => art(32, 14, ({ E, P }) => { for (let a = 0; a < 14; a++) { const t = a / 14 * Math.PI * 2; E(16 + Math.cos(t) * 12, 8 + Math.sin(t) * 4.2, 3, 2, "y"); } E(16, 8, 11, 4, "c"); E(16, 8, 8, 2.8, "O"); for (let x = 10; x < 23; x += 3) P(x, 8, "k"); E(11, 6, 3, 1.4, "w"); }, { y: "#ffcf3f", c: "#a8714c", O: "#8a5a3c", k: "#6b4630", w: "#fff6e8" }),
  tadjar: () => art(16, 22, ({ R, E, P }) => { R(2, 5, 13, 21, "g"); R(3, 9, 12, 20, "j"); R(3, 2, 12, 4, "l"); R(4, 0, 11, 1, "L"); for (const [x, y] of [[6, 12], [10, 15], [5, 17]]) { E(x, y, 1.5, 1.1, "k"); P(x + 2, y, "k"); } R(4, 6, 4, 18, "w"); P(9, 10, "w"); }, { g: "#e8f6ff", j: "#9fd8ff", l: "#c98a5a", L: "#a8714c", k: "#3a4a3a", w: "#fff" }, { flat: "kw" }),
  nest: () => art(30, 16, ({ E, P }) => { E(15, 9, 14, 6.5, "b"); E(15, 7, 10, 3, "B"); for (let x = 2; x < 28; x += 3) { P(x, 9 + (x % 2), "t"); P(x + 1, 12, "t"); } for (const [x, y] of [[3, 5], [26, 4], [8, 3], [22, 3]]) { P(x, y, "g"); P(x + 1, y - 1, "g"); P(x - 1, y - 1, "g"); } E(15, 6, 2, 1.4, "e"); E(19, 6.5, 1.8, 1.2, "e"); }, { b: "#a8714c", B: "#6b4630", t: "#c98a5a", g: "#6faa5a", e: "#fff3d6" }),
  melcush: () => art(26, 14, ({ E, P }) => { E(13, 13, 12.5, 12.5, "g", (x, y) => y <= 13); E(13, 13, 11, 11, "l", (x, y) => y <= 13); E(13, 13, 10, 10, "r", (x, y) => y <= 13); for (const [x, y] of [[8, 8], [13, 6], [18, 8], [10, 11], [16, 11]]) P(x, y, "k"); }, { g: "#3f9a4a", l: "#c8f0bc", r: "#ff6f7f", k: "#2a2228" }, { flat: "k" }),
  chestcush: () => art(22, 20, ({ E, P }) => { for (let a = 0; a < 16; a++) { const t = a / 16 * Math.PI * 2; P(Math.round(11 + Math.cos(t) * 10), Math.round(11 + Math.sin(t) * 8.6), "G"); } E(11, 11, 9, 7.5, "g"); E(11, 12, 5, 4, "c"); E(10, 11, 2, 1.4, "C"); for (const [x, y] of [[5, 7], [16, 8], [7, 15], [15, 15]]) P(x, y, "G"); }, { g: "#8fd06d", G: "#5f9a48", c: "#a8714c", C: "#c98a5a" }),
  carrotclock: () => art(16, 26, ({ R, E, P }) => { for (let y = 6; y < 25; y++) { const hw = Math.max(0, Math.round((25 - y) * .36)); R(8 - hw, y, 7 + hw, y, "a"); } for (const [x, d] of [[6, -1], [8, 0], [10, 1]]) for (let y = 0; y < 6; y++) P(x + Math.round(d * (5 - y) * .4), y, "g"); E(7.5, 11, 3.2, 3.2, "w"); R(7, 9, 7, 11, "k"); R(7, 11, 9, 11, "k"); for (const y of [17, 20]) R(5, y, 6, y, "O"); }, { a: "#ff9a3c", O: "#e07a1c", g: "#6fbf6a", w: "#fff", k: "#2a2228" }, { flat: "k" }),
  walnutbed: () => art(32, 14, ({ E, R, P }) => { E(16, 6, 15, 7.5, "b", (x, y) => y >= 6); E(16, 6, 13, 6, "B", (x, y) => y >= 6 && y <= 7); for (let x = 3; x < 30; x += 3) P(x, 10 + (x % 2), "t"); E(7, 5, 4, 2.2, "w"); R(11, 4, 27, 7, "p"); for (let x = 12; x < 27; x += 3) P(x, 5, "P"); }, { b: "#a8714c", B: "#7c5034", t: "#8a5a3c", w: "#fff8f0", p: "#ffb3c4", P: "#ff8fa3" }, { flat: "P" }),
});
Object.assign(PROPS, { ceilinglamp: () => art(24, 18, ({ R, E }) => { R(11, 0, 12, 5, "k"); E(12, 11, 10, 6, "s", (x, y) => y <= 11); R(2, 11, 21, 12, "S"); E(12, 13, 3.5, 2.5, "y"); }, { k: "#8a6a52", s: "#fff1dc", S: "#e8c8a8", y: "#ffe27a" }, { flat: "y" }) });
/* v33 🐰 토끼 · 🌰 다람쥐 가구 */
Object.assign(PROPS, {
  carrotfield: () => art(34, 18, ({ R, E }) => { E(17, 13, 16.5, 5, "d"); E(17, 12, 14, 3, "D"); for (const x of [6, 13, 20, 27]) { R(x, 6, x, 11, "g"); R(x - 2, 4, x - 1, 8, "g"); R(x + 1, 3, x + 2, 8, "g"); R(x - 1, 11, x + 1, 13, "o"); } }, { d: "#8a5a3c", D: "#a8744e", g: "#6fbf6a", o: "#ff9f4a" }, {}),
  haybed: () => art(32, 14, ({ E, P }) => { E(16, 8, 15.5, 5.5, "h"); E(16, 7, 12, 3.4, "H"); for (let x = 3; x < 30; x += 3) { P(x, 3 + (x % 2), "h"); P(x + 1, 12, "y"); } }, { h: "#e8c46a", H: "#f4dc94", y: "#c9a04a" }, {}),
  clovercush: () => art(22, 20, ({ E, R }) => { for (const [cx, cy] of [[7, 7], [15, 7], [7, 14], [15, 14]]) E(cx, cy, 5.2, 5.2, "g"); E(11, 10.5, 2.5, 2.5, "G"); R(10, 16, 11, 19, "G"); }, { g: "#8fd18a", G: "#5fae5a" }, {}),
  burrow: () => art(40, 26, ({ E, R, P }) => { E(20, 20, 19.5, 12, "g", (x, y) => y <= 25); E(20, 22, 15, 9, "d", (x, y) => y <= 25); E(20, 22, 9, 7, "k", (x, y) => y <= 25); for (const x of [6, 13, 27, 34]) P(x, 9, "f"); P(30, 8, "w"); P(9, 10, "w"); }, { g: "#6fbf6a", d: "#a8744e", k: "#3a2a20", f: "#ffb3d4", w: "#ffffff" }, { flat: "fw" }),
  acornbank: () => art(18, 22, ({ E, R }) => { E(9, 14, 8, 7.5, "a"); E(9, 6, 8.5, 4.6, "c", (x, y) => y <= 8); R(8, 0, 9, 2, "k"); R(6, 6, 11, 6, "k"); E(6, 13, 1.4, 2.2, "w"); }, { a: "#d9a05a", c: "#8a5a3c", k: "#4a2e18", w: "#f4dcb0" }, { flat: "w" }),
  seedsack: () => art(22, 24, ({ E, R, P }) => { E(11, 15, 10, 8.5, "s"); R(7, 3, 15, 7, "s"); R(6, 7, 16, 8, "r"); for (const [x, y] of [[8, 2], [11, 1], [14, 2], [10, 3], [13, 3]]) { P(x, y, "k"); P(x + 1, y, "w"); } E(11, 16, 3.5, 3.5, "y"); E(11, 16, 1.5, 1.5, "b"); }, { s: "#e8d4a8", r: "#c9503a", k: "#3a2a20", w: "#f4f0e6", y: "#ffd04a", b: "#7a4a24" }, { flat: "kwyb" }),
  pineball: () => art(14, 16, ({ E, P }) => { E(7, 8.5, 6, 7, "b"); for (let y = 3; y < 15; y += 2) for (let x = 2; x < 13; x += 3) P(x + (y % 4 ? 1 : 0), y, "B"); P(7, 1, "g"); }, { b: "#a8744e", B: "#6b4231", g: "#6fbf6a" }, { flat: "B" }),
  treehole: () => art(34, 44, ({ E, R, P }) => { E(17, 9, 16, 9, "l"); E(10, 6, 7, 5, "L"); E(25, 7, 7, 5, "L"); R(9, 14, 25, 43, "t"); for (let y = 16; y < 43; y += 4) P(11 + (y % 3), y, "T"); E(17, 30, 5, 6, "k"); E(17, 30, 3, 4, "K"); R(13, 36, 21, 37, "T"); P(22, 22, "a"); E(28, 40, 3, 3, "a"); }, { l: "#6fbf6a", L: "#86d27f", t: "#a8744e", T: "#8a5a3c", k: "#3a2a20", K: "#2a1d16", a: "#d9a05a" }, {})
});
const UPGRADES = [
  { k: 2, n: "2층 다락", d: "왼쪽 위에 다락이 생기고 사다리로 올라가 놀아", lv: 4, price: 80 },
  { k: 3, n: "넓은 케이지", d: "케이지가 위아래로 넓어져서 가구 놓을 자리가 늘어", lv: 7, price: 150 },
  { k: 4, n: "가족 방", d: "🍼 둘째가 있으면 아기가 생길 수 있어! (집 옆에 🧺 아기 바구니)", lv: 25, price: 400 }
];
const decoOf = k => DECOS.find(d => d.k === k);
const posOf = (d, pos) => ({ x: pos?.[d.k]?.x ?? d.x, y: pos?.[d.k]?.y ?? d.y });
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
  $("loft").innerHTML = prop("loft");
  $("ladder").innerHTML = prop("ladder");
  $("ladder").querySelector("svg")?.setAttribute("preserveAspectRatio", "none");
}
let WX = "clear", winKey = null;
function drawWin(night) {
  const ph = night ? "n" : dayPhase() === "n" ? "d" : dayPhase(), key = WX + "|" + ph;
  ["m", "d", "s", "n"].forEach(p => $("cage")?.classList.toggle("ph-" + p, p === ph));
  if (!$("phTint") && $("cage")) $("cage").insertAdjacentHTML("beforeend", `<div id="phTint" class="phTint"></div>`);
  if (key === winKey) return; winKey = key; $("win").innerHTML = prop("win", key);
}
buildProps();
drawWin(document.body.classList.contains("night"));

/* v59-10 📸 캡처 모드 (운영자) — 스토어 미리보기 사진 찍기용
   알림·빨간 점·공지·개발자 버튼을 숨기고, 시간대 · 날씨를 골라 고정. 아래 📸 패널은 "숨기기"로 치우고
   화면 왼쪽 위 모서리를 3번 톡톡(또는 Esc) 하면 다시 나와 */
let capTaps = [];
function capPanel() {
  let p = $("capBar"); if (!p) { p = document.createElement("div"); p.id = "capBar"; document.body.appendChild(p); }
  const b = (k, v, n, cur) => `<button data-cap="${k}" data-v="${v}" class="${cur === v ? "on" : ""}">${n}</button>`;
  p.innerHTML = `<b>📸 캡처 모드</b><button class="capShot" data-cap="shot" data-v="1">📷 지금 화면 사진으로 저장</button>
    <div><small>시간</small>${b("ph", "", "지금", capPh || "")}${b("ph", "m", "🌤 아침", capPh)}${b("ph", "d", "☀️ 낮", capPh)}${b("ph", "s", "🌇 노을", capPh)}${b("ph", "n", "🌙 밤", capPh)}</div>
    <div><small>날씨</small>${b("wx", "", "지금", capWx || "")}${["clear", "cloudy", "rain", "snow"].map(w => b("wx", w, WX_LABEL[w], capWx)).join("")}</div>
    <div><small>보기</small>${b("bub", "1", document.body.classList.contains("capNoBub") ? "💬 말풍선 보이기" : "💬 말풍선 숨기기", "")}${b("hide", "1", "🙈 패널 숨기기", "")}${b("off", "1", "✕ 끝내기", "")}</div>
    <small class="capTip">숨긴 뒤엔 화면 왼쪽 위 모서리 3번 톡톡 · Esc 로 다시 열기</small>`;
  p.hidden = false;
  p.querySelectorAll("[data-cap]").forEach(x => x.onclick = () => {
    const k = x.dataset.cap, v = x.dataset.v;
    if (k === "ph") { capPh = v || null; tickClock(); winKey = null; drawWin(document.body.classList.contains("night")); try { paintNightLight(); render(); } catch (e) { } }
    if (k === "wx") { capWx = v || null; if (capWx) WX = capWx; else { wxAt = 0; loadWeather(); } $("wxChip") && ($("wxChip").textContent = WX_LABEL[WX]); winKey = null; drawWin(document.body.classList.contains("night")); tickClock(); try { if (plazaOn) applyPlazaWx(); paintVeranda?.(); } catch (e) { } }
    if (k === "bub") document.body.classList.toggle("capNoBub");
    if (k === "hide") { p.hidden = true; return; }
    if (k === "shot") { capShot(); return; }
    if (k === "off") { capOff(); return; }
    capPanel();
  });
}
// v59-11 📷 지금 보이는 화면 그대로 PNG로 (폭 1080px 이상) → 폰은 공유창(사진에 저장) · 컴퓨터는 다운로드
async function capShot() {
  const bar = $("capBar");   // v59-13: 패널은 사진에서만 빼고(filter) 화면엔 그대로 → "찍는 중…" 보이게
  if (capShot.busy) return; capShot.busy = true; capMsg("📷 찍는 중… 몇 초 걸려 (화면 그대로 둬)"); bar?.querySelector(".capShot")?.setAttribute("disabled", "");
  await new Promise(r => setTimeout(r, 120));
  const W = innerWidth, H = innerHeight, bg = getComputedStyle(document.body).backgroundColor;
  const base = { width: W, height: H, backgroundColor: bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg) ? bg : "#fff3ea", filter: n => n.id !== "capBar" && n.id !== "toast", timeout: 15000 };
  // v59-12: 폰에서 까맣게(빈 그림) 나오던 것 → 한 번 미리 그려 데우고 · 비었으면 해상도/글꼴을 낮춰 다시
  const blank = cv => { try { const c = cv.getContext("2d"), w = cv.width, h = cv.height; let ink = 0;
    for (let k = 0; k < 40; k++) { const d = c.getImageData(Math.floor(w * ((k % 8) + .5) / 8), Math.floor(h * (Math.floor(k / 8) + .5) / 5), 1, 1).data; if (d[3] > 10 && d[0] + d[1] + d[2] > 30) ink++; }
    return ink < 4; } catch (e) { return false; } };
  let cv = null;
  try {
    const { domToCanvas } = await import("./shot.min.js");
    const race = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
    const tries = [{ scale: Math.max(2, Math.ceil(1080 / W * 100) / 100) }, { scale: 2, font: false }, { scale: 1, font: false }];
    const t0 = Date.now(); let warm = false;
    for (const [i, t] of tries.entries()) {
      if (Date.now() - t0 > 25000) break;
      capMsg(`📷 찍는 중… (${i + 1}/${tries.length})`);
      try {
        if (!warm) { warm = true; await race(domToCanvas(document.body, { ...base, ...t, scale: .5 }), 8000).catch(() => { }); }   // 미리 한 번 (일부 폰은 첫 그림이 비어)
        const c = await race(domToCanvas(document.body, { ...base, ...t }), 10000); if (c && !blank(c)) { cv = c; break; }
      } catch (e) { console.warn("shot", t, e); }
    }
  } catch (e) { console.error(e); }
  capShot.busy = false; bar?.querySelector(".capShot")?.removeAttribute("disabled");
  if (!cv) { capMsg("😢 이 폰에선 사진이 비어서 나와 · 폰 캡처(전원+볼륨↓)로 찍어줘"); return; }
  const blob = await new Promise(r => cv.toBlob(r, "image/png"));
  if (!blob) { capMsg("😢 저장 실패 · 다시 눌러줘"); return; }
  const d = new Date(), p2 = n => String(n).padStart(2, "0"), name = `hamzzi-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
  const file = new File([blob], name, { type: "image/png" });
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: "햄찌 키우기" }); capMsg(`📷 ${cv.width}×${cv.height} · 저장 창에서 '이미지 저장'을 눌러줘`); return; } } catch (e) { if (e?.name === "AbortError") { capMsg("저장 안 하고 닫았어"); return; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  capMsg(`📷 ${cv.width}×${cv.height} 사진 저장! (다운로드 폴더)`);
}
function capMsg(t) { const tip = $("capBar")?.querySelector(".capTip"); if (tip) { tip.textContent = t; tip.classList.add("ok"); } }
function capOn() { document.body.classList.add("capMode"); capPanel(); toast("📸 캡처 모드 · 패널 숨기고 찍어줘"); }
function capOff() { document.body.classList.remove("capMode", "capNoBub"); capPh = null; capWx = null; $("capBar")?.remove(); wxAt = 0; loadWeather(); tickClock(); }
addEventListener("pointerdown", e => {
  if (!document.body.classList.contains("capMode") || e.clientX > 48 || e.clientY > 48) return;
  const n = Date.now(); capTaps = capTaps.filter(t => n - t < 900); capTaps.push(n);
  if (capTaps.length >= 3) { capTaps = []; capPanel(); }
}, true);
addEventListener("keydown", e => { if (e.key === "Escape" && document.body.classList.contains("capMode")) capPanel(); });
/* ===== 날씨 (Open-Meteo · 서울 기준 · 키 없이 무료) ===== */
const WX_LABEL = { clear: "☀️ 맑음", cloudy: "☁️ 흐림", rain: "🌧 비", snow: "🌨 눈", fog: "🌫 안개", storm: "⛈ 천둥" };
function wxFromCode(c) {
  if (c <= 1) return "clear"; if (c <= 3) return "cloudy"; if (c === 45 || c === 48) return "fog";
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return "snow"; if (c >= 95) return "storm";
  if (c >= 51) return "rain"; return "cloudy";
}
let wxAt = 0;
async function loadWeather() {
  if (lowData && wxAt && Date.now() - wxAt < 60 * 60 * 1000) return;           // v35 저데이터: 1시간에 한 번
  wxAt = Date.now();
  try {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.978&current=weather_code&timezone=Asia%2FSeoul");
    const j = await r.json();
    if (capWx) return; WX = wxFromCode(j.current.weather_code); if (typeof plazaOn !== "undefined" && plazaOn) applyPlazaWx();
  } catch (e) { WX = "clear"; }
  $("wxChip").textContent = WX_LABEL[WX]; tickClock(); try { vrRain(); } catch (e) { }   // v42: 날씨는 시계 칩에 같이 (칩 한 줄로)
  winKey = null; drawWin(document.body.classList.contains("night"));
}
loadWeather(); setInterval(loadWeather, 30 * 60 * 1000);

/* ===== 가구 그리기 (내 케이지) ===== */
function renderDeco() {
  // v42: 케이지 크기(넓은 방·가족 방)를 가구 놓기 전에 먼저 정해야 처음부터 제자리 (예전엔 첫 화면에서 살짝 위에 있다가 쓰다듬으면 내려옴)
  const c = S?.cage || 1;
  $("cage").classList.toggle("loftOn", c >= 2);
  $("cage").classList.toggle("big", c >= 3);
  $("cage").classList.toggle("famRoom", c >= 4);
  const placed = new Set(S?.deco || []);
  ["mat", "wall", "floor", "front"].forEach(layer => {
    const box = $("lay-" + layer);
    const want = DECOS.filter(d => d.layer === layer && placed.has(d.k));
    box.querySelectorAll(".dk").forEach(el => { if (!placed.has(el.dataset.k)) el.remove(); });
    want.forEach(d => {
      let el = box.querySelector(`[data-k="${d.k}"]`);
      if (!el) { setTimeout(() => decoPop(el), 30); el = document.createElement("div"); el.className = "dk dk-" + d.k + (TOYS[d.k] || LAMPS.includes(d.k) ? " isToy" : ""); el.dataset.k = d.k; el.innerHTML = prop(d.k); if (TOYS[d.k]) el.title = `🧸 ${TOYS[d.k].n} · 누르면 같이 놀아`; box.appendChild(el); }
      const sig = d.k === "aquarium" ? (S.tank || []).join(",") : "";
      if (el.dataset.sig !== sig) { el.dataset.sig = sig; el.innerHTML = decoHTML(d.k, S); }
      el.style.filter = COLORABLE.includes(d.k) ? colFilterK(d.k, decoColOf(S, d.k)) : "";
      if (el.classList.contains("dragging")) return;
      const p = posOf(d, S.pos);
      el.style.left = p.x + "%"; el.style.width = d.w + "%";
      placeY(el, d, p.y);
    });
  });
  placeLoft(S?.pos?.loft?.x ?? 0);
  placeObjs();
  if (S) setTimeout(() => { decoReady = true; }, 1500);           // v50: 처음 그릴 땐 뿅 없이
}
/* v46 🏠 기본 가구(집·쳇바퀴·밥그릇·물병·건초·터널·연못)도 꾸미기에서 옮기기 · S.pos["@집"] = { x: 왼쪽 %, y: 바닥에서 % } */
const BASE_OBJ = { house: "vho", wheel: "vw", bowl: "vb", bottle: "vbo", hay: "vh", tunnel: "vt", pond: "vp" };
const objPosCss = p => p ? `left:${p.x}%;bottom:${p.y}%;right:auto;top:auto;` : "";
function placeObjs() {
  for (const id of Object.keys(BASE_OBJ)) {
    const el = $(id); if (!el) continue; const p = S?.pos?.["@" + id];
    if (p) { el.style.left = p.x + "%"; el.style.bottom = p.y + "%"; el.style.right = "auto"; el.style.top = "auto"; }
    else { el.style.left = el.style.bottom = el.style.right = el.style.top = ""; }
  }
}
function dragObj(e, el) {
  e.preventDefault();
  const c = cageBox(), r = el.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
  el.classList.add("dragging"); el.setPointerCapture(e.pointerId); let np = null;
  const move = ev => {
    const x = Math.max(0, Math.min(100 - r.width / c.w * 100, (ev.clientX - ox - c.x) / c.w * 100));
    const top = Math.max(0, Math.min(c.h - r.height, ev.clientY - oy - c.y)), y = (c.h - top - r.height) / c.h * 100;
    np = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    el.style.left = np.x + "%"; el.style.bottom = np.y + "%"; el.style.right = "auto"; el.style.top = "auto";
  };
  const up = () => {
    el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
    el.classList.remove("dragging");
    if (np) { S.pos = { ...(S.pos || {}), ["@" + el.id]: np }; save(); }
  };
  el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
}

/* v36 넓은 케이지: 원래 방(기본 높이) 기준 위치를 유지 → 바닥·앞 가구는 바닥에서 같은 거리, 벽 가구는 같은 비율 */
const baseH = () => Math.min(460, Math.max(320, innerWidth * .46));
let editH0 = 0;   // v58-3: 폰 꾸미기 페이지(키 큰 방)에서는 메인 방 높이를 기준으로 → 바닥 가구가 메인이랑 같은 자리에
const editTall = () => editH0 > 0 && document.body.classList.contains("editing");
const H0of = () => editTall() ? editH0 : baseH();
function placeY(el, d, y) {
  const c = $("cage"), big = c.classList.contains("big") || editTall();
  if (!big || d.layer === "wall") { el.style.top = y + "%"; el.style.bottom = ""; return; }
  // v42: 처음 그릴 땐 화면이 아직 안 잡혀서 가구 높이가 0으로 재지는 경우가 있어 → 그림 비율로 계산 (쓰다듬으면 가구가 내려오던 문제)
  const cw = c.clientWidth;
  if (!cw) { requestAnimationFrame(() => placeY(el, d, y)); return; }
  const vb = el.querySelector("svg")?.viewBox?.baseVal, w = el.offsetWidth || d.w / 100 * cw;
  const h = vb && vb.width ? w * vb.height / vb.width : (el.offsetHeight || 0);
  el.style.top = "auto"; el.style.bottom = (100 - y - h / H0of() * 100) + "%";
}
function yFromDrag(el, d, topPct) {                 // 끌어서 놓은 위치 → 기본 높이 기준 y로
  const c = $("cage"); if (!(c.classList.contains("big") || editTall()) || d.layer === "wall") return topPct;
  const ch = c.clientHeight, h = el.offsetHeight, H0 = H0of();
  const bottomPct = (ch - topPct / 100 * ch - h) / ch * 100;
  return 100 - bottomPct - h / H0 * 100;
}
/* ===== 배치 모드: 가구를 끌어서 옮기기 ===== */
let editing = false;
function setEditing(on) {
  if (on && typeof onVeranda !== "undefined" && onVeranda) setPlace(false);
  editing = on; if (on) guideOnce("deco", true);
  editH0 = 0;   // v58-7: 꾸미기 방은 메인 방과 같은 비율 → 위치 계산도 메인 그대로
  if (on && isPhone()) { const cg = $("cage"), ar = cg.clientHeight / Math.max(1, cg.clientWidth); document.documentElement.style.setProperty("--editAR", ar.toFixed(4)); trayCat = "all"; setTimeout(paintTray, 0); }
  document.body.classList.toggle("editing", on);
  requestAnimationFrame(() => { try { renderDeco(); } catch (e) { } });
  navSoon();
  $("editBar").hidden = !on;
  if (on) { tut("move"); editPos0 = JSON.parse(JSON.stringify(S?.pos || {})); toast("가구를 끌어서 원하는 자리에 놓아봐!"); requestAnimationFrame(() => $("cage")?.scrollIntoView({ behavior: "smooth", block: "center" })); }   // v46: 방으로 화면 맞추기
}
$("editDone").addEventListener("click", () => {
  const y = scrollY; setEditing(false); save(true); toast("배치 저장 완료 ✨"); fitOne();
  setTimeout(() => scrollTo({ top: y }), 60);                    // v46-4: 완료해도 방을 보고 있던 그대로
});
// v46-4 ↺ 초기화: 창으로 고르기 (되돌리기 · 기본 가구만 · 모든 가구) — 폰에서도 크게 누르기 쉽게
let editPos0 = null;
const isBaseKey = k => k.startsWith("@");
$("editReset")?.addEventListener("click", () => {
  if (!S) return;
  openModal("↺ 가구 위치 초기화", `<p class="mnote">어디까지 처음으로 돌릴까? 고른 뒤에도 계속 옮길 수 있어.</p>
    <div class="cMenu rsMenu"><button data-rs="undo">↶ 옮기기 전으로 되돌리기<small>이번에 위치 옮기기 누르기 전 자리로</small></button>
      <button data-rs="base">🏠 기본 가구 초기화<small>집 · 쳇바퀴 · 밥그릇 · 물병 · 건초 · 터널만</small></button>
      <button data-rs="all" class="rsAll">🧹 모든 가구 초기화<small>산 가구 · 기본 가구 · 다락까지 전부</small></button></div>`);
  $("mBody").querySelectorAll("[data-rs]").forEach(b => b.onclick = () => {
    const k = b.dataset.rs, P = { ...(S.pos || {}) };
    if (k === "undo") { S.pos = JSON.parse(JSON.stringify(editPos0 || P)); toast("↶ 옮기기 전 자리로 되돌렸어"); }
    if (k === "base") { for (const x of Object.keys(P)) if (isBaseKey(x)) delete P[x]; S.pos = P; toast("🏠 기본 가구를 처음 자리로 돌려놨어"); }
    if (k === "all") { if (!confirm("산 가구 · 기본 가구 · 다락까지 전부 처음 자리로 돌릴까?")) return; S.pos = {}; toast("🧹 모든 가구를 처음 자리로 돌려놨어"); }
    closeModal(); renderDeco(); save(true);
  });
});
$("cage").addEventListener("pointerdown", e => {
  if (!editing) return;
  if (e.target.closest("#loft,#ladder") && (S.cage || 1) >= 2) { dragLoft(e); return; }   // v36: 2층 다락도 옆으로 옮기기
  const ob = !e.target.closest(".dk") && e.target.closest(Object.keys(BASE_OBJ).map(k => "#" + k).join(","));
  if (ob) { dragObj(e, ob); return; }                                                     // v46: 기본 가구도
  const el = e.target.closest(".dk"); if (!el) return;
  e.preventDefault();
  const d = decoOf(el.dataset.k), c = cageBox(), r = el.getBoundingClientRect();
  const ox = e.clientX - r.left, oy = e.clientY - r.top;
  el.classList.add("dragging"); el.setPointerCapture(e.pointerId);
  const move = ev => {
    let x = (ev.clientX - ox - c.x) / c.w * 100, y = (ev.clientY - oy - c.y) / c.h * 100;
    x = d.lockX ? d.x : Math.max(0, Math.min(100 - d.w, x));
    y = Math.max(0, Math.min(100 - r.height / c.h * 100, y));
    el.style.left = x + "%"; el.style.top = y + "%"; el.style.bottom = "";
    el._p = { x: Math.round(x * 10) / 10, y: Math.round(yFromDrag(el, d, y) * 10) / 10 };
  };
  const up = () => {
    el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
    el.classList.remove("dragging");
    if (el._p) { S.pos = { ...(S.pos || {}), [d.k]: el._p }; save(); }
  };
  el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
});

const LOFT_W = 40, LOFT_MAX = 100 - LOFT_W;                    // v36: 다락 크게 (32% → 40%)
const loftLadder = x => x < LOFT_MAX / 2 ? x + LOFT_W - 6 : x + 2;
/* v36 🔝 2층 다락: 기둥으로 바닥에 서 있고, 꾸미기에서 옆으로 옮길 수 있어 (사다리도 같이) */
function placeLoft(x) {
  const lo = $("loft"), la = $("ladder"); if (!lo || !la) return;
  x = Math.max(0, Math.min(LOFT_MAX, x));
  lo.style.left = x + "%"; la.style.left = loftLadder(x) + "%";
  $("cage").classList.toggle("loftR", x >= LOFT_MAX / 2);
}
function dragLoft(e) {
  e.preventDefault();
  const c = cageBox(), lo = $("loft"), r = lo.getBoundingClientRect(), ox = e.clientX - r.left;
  lo.setPointerCapture(e.pointerId); lo.classList.add("dragging"); let nx = null;
  const move = ev => { nx = Math.round(Math.max(0, Math.min(LOFT_MAX, (ev.clientX - ox - c.x) / c.w * 100)) * 10) / 10; placeLoft(nx); };
  const up = () => { lo.removeEventListener("pointermove", move); lo.removeEventListener("pointerup", up); lo.removeEventListener("pointercancel", up); lo.classList.remove("dragging"); if (nx !== null) { S.pos = { ...(S.pos || {}), loft: { x: nx } }; save(); } };
  lo.addEventListener("pointermove", move); lo.addEventListener("pointerup", up); lo.addEventListener("pointercancel", up);
}
/* ===== 🛒 씨앗 상점 ===== */
let shopTab = "furn";
/* v29: 도시 가게마다 파는 것만 (메인 🛒 상점 버튼은 전부) */
let shopOnly = null, shopName = "";
const SHOP_TABS = [["furn", "🛋 가구"], ["style", "🏠 인테리어"], ["acc", "🎀 액세서리"], ["theme", "🖼 벽지·바닥"], ["up", "🏗 확장"], ["snack", "🍪 간식"], ["special", "✨ 특별"]];
function shopAt(only, name, tab) { shopOnly = only; shopName = name || ""; openShop(tab || (only ? only[0] : undefined)); }
function openShop(tab) {
  if (tab) shopTab = tab;
  if (shopOnly && !shopOnly.includes(shopTab)) shopTab = shopOnly[0];
  const tabList = SHOP_TABS.filter(([k]) => !shopOnly || shopOnly.includes(k));
  const L = lvl(S.exp).l, owned = new Set(S.owned || []), aOwned = new Set(S.accOwned || []);
  const card = (art, name, lv, price, has, key, kind) => {
    const locked = L < lv;
    return `<div class="dItem${locked ? " locked" : ""}${has ? " owned" : ""}"><span class="dArt">${art}</span><b>${name}</b>
      <small>${locked ? `🔒 Lv.${lv}부터` : has ? "&nbsp;" : `🪙 ${coinP(price)}`}</small>
      <button data-buy="${key}" data-kind="${kind}" ${locked || has ? "disabled" : ""}>${has ? "✅ 보유 중" : locked ? "잠김" : "구매"}</button></div>`;
  };
  let body = "";
  const exCard = (art, name, lv, has, note) => `<div class="dItem exItem${has ? " owned" : " locked"}"><span class="dArt">${art}</span><b>${name}</b><small>${note || `🎁 Lv.${lv} 보상 한정`}</small><button disabled>${has ? "보유 중" : "레벨 보상"}</button></div>`;
  if (shopTab === "furn") {                       // v31: 🏠 공용 · 🐹 햄스터 · 🐾 다른 동물(개구리·날다람쥐·기니피그·고슴도치)
    const mine = mySpGroups();
    if (!furnSub) furnSub = [...mine].find(g => g !== "ham") || "common";
    const odd = ["frog", "sugar", "guinea", "hedgehog", "rabbit", "chipmunk"], isOdd = odd.includes(furnSub);
    const list = DECOS.filter(d => (furnSub === "common" ? !d.sp && !d.st : d.sp === furnSub) && (!d.wk || owned.has(d.k)));   // v47: 주간 한정 가구는 산 것만
    const spCard = d => { const ok = mine.has(d.sp) || owned.has(d.k);
      return ok ? card(prop(d.k), d.n, d.lv, d.price, owned.has(d.k), d.k, "furn") : `<div class="dItem locked spLock"><span class="dArt">${prop(d.k)}</span><b>${d.n}</b><small>🔒 ${SP_TAB[d.sp].split(" ")[1]} 키우는 친구만</small><button disabled>잠김</button></div>`; };
    body = `</div><div class="furnTabs"><button data-fs="common" aria-selected="${furnSub === "common"}">🏠 공용</button><button data-fs="ham" aria-selected="${furnSub === "ham"}">🐹 햄스터</button><button data-fs="${isOdd ? furnSub : (odd.find(g => mine.has(g)) || "frog")}" aria-selected="${isOdd}">🐾 다른 동물</button></div>
      ${isOdd ? `<div class="furnTabs sub">${odd.map(g => `<button data-fs="${g}" aria-selected="${furnSub === g}">${SP_TAB[g]}${mine.has(g) ? " ⭐" : ""}</button>`).join("")}</div>` : ""}
      ${furnSub !== "common" ? `<p class="mnote">${SP_TAB[furnSub]} 전용 가구야 · ${mine.has(furnSub) ? "우리 집 아이 거라 살 수 있어! ⭐" : "이 동물을 키우는 친구만 살 수 있어 (둘째도 OK)"}</p>` : `<p class="mnote">어떤 동물이든 다 쓸 수 있는 가구야</p>`}
      <div class="decoGrid">${list.map(d => d.k === "aquarium" ? `<div class="dItem${owned.has(d.k) ? " owned" : ""}"><span class="dArt">${prop(d.k)}</span><b>${d.n}</b><small>${owned.has(d.k) ? "&nbsp;" : `🪙 ${TANK_BUY}`}</small><button data-tankshop="1">${owned.has(d.k) ? "🐠 물고기 넣기" : "구매"}</button></div>` : d.ex ? exCard(prop(d.k), d.n, d.lv, owned.has(d.k), d.wk ? "🛍 주간 상점 한정" : null) : d.sp ? spCard(d) : card(prop(d.k), d.n, d.lv, d.price, owned.has(d.k), d.k, "furn")).join("")}`;
  }
  const achCard = (k, a) => { const [n, need] = ACH_ACC[k].prog(), has = aOwned.has(k);
    return `<div class="dItem exItem achItem${has ? " owned" : " locked"}"><span class="dArt">${sprA(S.breed, false, { [a.slot]: k })}</span><b>${a.n}</b><small>🏆 업적: ${ACH_ACC[k].ach}</small><small class="achProg">${has ? "✅ 달성!" : `진행 ${Math.min(n, need)} / ${need}`}</small><button disabled>${has ? "보유 중" : "업적 보상"}</button></div>`; };
  if (shopTab === "acc") body = `</div><h4 class="shopSub">🎁 세트 (모자란 것만 10% 싸게 · 바로 입혀줘)</h4><div class="accSets">${Object.entries(ACC_SETS).map(([sk, st]) => {
      const miss = st.items.filter(k => !aOwned.has(k)), lock = st.items.some(k => L < ACCS[k].lv), full = miss.reduce((a, k) => a + coinP(ACCS[k].price), 0), cost = nice5(full * SET_OFF);
      const look = {}; st.items.forEach(k => look[ACCS[k].slot] = k);
      return `<div class="accSet"><span class="asArt">${sprA(S.breed, false, look)}</span><b>${st.n}</b><small>${st.d}</small>
        <button class="go" data-aset="${sk}" ${lock ? "disabled" : ""}>${lock ? `🔒 Lv.${Math.max(...st.items.map(k => ACCS[k].lv))}부터` : miss.length ? `🪙 ${cost}${miss.length > 1 ? ` <s>${full}</s>` : ""} 사고 입기` : "👕 세트로 입기"}</button></div>`; }).join("")}</div>
      <h4 class="shopSub">🎀 하나씩</h4><div class="decoGrid">` + Object.entries(ACCS).filter(([k, a]) => !a.wk || aOwned.has(k)).map(([k, a]) => a.ach ? achCard(k, a) : a.ex ? exCard(sprA(S.breed, false, { [a.slot]: k }), a.n, a.lv, aOwned.has(k), a.note) : card(sprA(S.breed, false, { [a.slot]: k }), a.n, a.lv, a.price, aOwned.has(k), k, "acc")).join("");
  if (shopTab === "theme") {
    const ow = new Set(S.themes || []);
    const tcard = (kind, k, t) => { const has = k === "basic" || ow.has(kind + ":" + k), cur = (kind === "wall" ? S.wall : S.floor) === k || (k === "basic" && !(kind === "wall" ? S.wall : S.floor)), locked = L < t.lv;
      return `<div class="dItem${locked ? " locked" : ""}${cur ? " owned" : ""}"><span class="dArt thArt">${swatch(kind, k)}<button class="pvTag" data-pv="${kind}:${k}" title="우리 방에 미리 대보기">👀 미리보기</button></span><b>${t.n}</b>
        <small>${cur ? "사용 중" : locked ? `🔒 Lv.${t.lv}부터` : has ? "보유 중" : `🪙 ${coinP(t.price)}`}</small>
        <div class="thBtns"><button data-th="${kind}:${k}" ${locked || cur ? "disabled" : ""}>${cur ? "사용 중" : has ? "바꾸기" : locked ? "잠김" : "구매"}</button></div></div>`; };
    body = `</div><h4 class="shopSub">🧱 벽지</h4><div class="decoGrid">${Object.entries(WALLS).map(([k, t]) => tcard("wall", k, t)).join("")}</div>
      <h4 class="shopSub">🟫 바닥</h4><div class="decoGrid">${Object.entries(FLOORS).map(([k, t]) => tcard("floor", k, t)).join("")}`;
  }
  if (shopTab === "special") body = `</div><p class="mnote">미니게임에서 좋은 기록을 내면 <b>🏅 뱃지</b>를 받아. 코인이나 뱃지로 살 수 있어! (내 뱃지 <b>🏅 ${S.badges || 0}</b>)</p><div class="decoGrid spGrid">${Object.entries(SPECIALS).map(([k, it]) => `<div class="dItem spItem"><span class="dArt"><span class="upIcon">${it.i}</span></span><b>${it.n}</b><small class="ud">${it.d}</small>
      ${k === "drink" ? `<small class="spLeft">오늘 ${drinkLeft()}/${DRINK_MAX}개 남음<br>${invTxt()}</small>` : ""}<div class="spBuy"><button data-sp3="${k}" data-pay="${it.coins ? "coins" : "seeds"}" ${k === "drink" && drinkLeft() <= 0 && !invCan("drink") ? "disabled" : ""}>${it.coins ? `🪙 ${it.coins}` : `🌻 ${it.seeds}`}</button>${it.badges ? `<button data-sp3="${k}" data-pay="badges" class="bBadge">🏅 ${it.badges}</button>` : ""}</div></div>`).join("")}`;
  if (shopTab === "style") {                     // v32 🏠 인테리어 스타일: 벽지 + 바닥 + 가구 3개 = 한 세트
    const st = STYLES[styleSub], items = DECOS.filter(d => d.st === styleSub), ow = new Set(S.themes || []);
    const wOwn = ow.has("wall:" + st.wall), fOwn = ow.has("floor:" + st.floor), W = WALLS[st.wall], F = FLOORS[st.floor];
    const need = [...(!wOwn && L >= W.lv ? [W.price] : []), ...(!fOwn && L >= F.lv ? [F.price] : []), ...items.filter(d => !owned.has(d.k) && L >= d.lv).map(d => d.price)];
    const needC = need.map(coinP), setPrice = nice5(needC.reduce((a, b) => a + b, 0) * SET_OFF), locked = [W, F, ...items].some(x => L < x.lv);
    const tcard2 = (kind, k, t, has) => `<div class="dItem${L < t.lv ? " locked" : ""}${has ? " owned" : ""}"><span class="dArt">${swatch(kind, k)}</span><b>${kind === "wall" ? "🧱" : "🟫"} ${t.n}</b><small>${L < t.lv ? `🔒 Lv.${t.lv}부터` : has ? "보유 중" : `🪙 ${coinP(t.price)}`}</small>
      <button data-th="${kind}:${k}" ${L < t.lv ? "disabled" : ""}>${has ? ((kind === "wall" ? S.wall : S.floor) === k ? "사용 중" : "바꾸기") : L < t.lv ? "잠김" : "구매"}</button></div>`;
    body = `</div><div class="furnTabs">${Object.entries(STYLES).map(([k, v]) => `<button data-sty="${k}" aria-selected="${styleSub === k}">${v.n}</button>`).join("")}</div>
      <div class="styHero"><div class="cage styPrev wl-${st.wall} fl-${st.floor}"><div class="floor"></div>${items.map(d => `<i class="styIt st-${d.layer}" style="left:${d.x}%;top:${d.y}%;width:${d.w}%">${prop(d.k)}</i>`).join("")}<span class="styHam">${sprA(S.breed, false, S.acc || {})}</span></div>
        <div class="styInfo"><b>${st.n}</b><small>${st.d}</small>
          <button class="go" id="styAll" ${locked && !need.length ? "disabled" : ""}>${need.length ? `🏠 세트로 꾸미기 🪙${setPrice} <s>${needC.reduce((a, b) => a + b, 0)}</s>` : "🏠 이 스타일로 꾸미기"}</button>
          <small>${need.length ? "모자란 것만 10% 싸게 사고, 벽지·바닥·가구를 한 번에 바꿔줘" : "다 갖고 있어! 누르면 방을 이 스타일로 바꿔줘"}${locked ? " · 🔒 레벨 부족한 건 빼고" : ""}</small></div></div>
      <div class="decoGrid">${tcard2("wall", st.wall, W, wOwn)}${tcard2("floor", st.floor, F, fOwn)}${items.map(d => card(prop(d.k), d.n, d.lv, d.price, owned.has(d.k), d.k, "furn")).join("")}`;
  }
  if (shopTab === "snack") {
    const fav = favSnack(S.breed);
    body = `</div><p class="mnote">사자마자 <b>${esc(S.name)}</b>한테 바로 먹여줘. ⭐ 표시는 ${esc(sp(S.breed).short)}의 <b>최애 간식</b> (행복 +10 보너스)!</p><div class="decoGrid">${SNACKS.map(n => {
      const cakeDone = n.k === "cake" && S.cakeDay === today();
      return `<div class="dItem snackItem${n.k === fav ? " fav" : ""}"><span class="dArt"><span class="upIcon">${n.i}</span></span><b>${n.k === fav ? "⭐ " : ""}${n.n}</b><small class="ud">${n.d}</small>
        <button data-snack="${n.k}" ${cakeDone ? "disabled" : ""}>${cakeDone ? "오늘 먹음" : `🌻 ${n.price}`}</button></div>`; }).join("")}`;
  }
  if (shopTab === "up") body = UPGRADES.map(u => card(`<span class="upIcon">${u.k === 2 ? "🔝" : u.k === 4 ? "🏡" : "🏠"}</span>`, u.n, u.lv, u.price, (S.cage || 1) >= u.k, u.k, "up")
    .replace("</b>", `</b><small class="ud">${u.d}</small>`)).join("");
  openModal(shopOnly ? shopName : "🛒 상점", `${thTag("shop")}<div class="shopTop"><div class="tabs" id="shopTabs" ${tabList.length < 2 ? "hidden" : ""}>
      ${tabList.map(([k, n]) => `<button data-t="${k}" aria-selected="${shopTab === k}">${n}</button>`).join("")}</div>
      <span class="chip seed">🌻 ${S.seeds} · 🪙 ${S.coins || 0} · 🏅 ${S.badges || 0}</span></div>
    <div class="decoGrid">${body}</div>
    <p class="mnote" style="margin-top:12px">산 가구는 <b>🎨 꾸미기</b>에서 놓고, 액세서리는 <b>🎀 옷장</b>에서 입혀줘.</p>`);
  $("shopTabs").onclick = e => { const b = e.target.closest("button"); if (b) { openShop(b.dataset.t); $("mBody").scrollTop = 0; } };   // 탭 바꾸면 맨 위로
  $("mBody").querySelectorAll("[data-fs]").forEach(b => b.onclick = () => { furnSub = b.dataset.fs; openShop("furn"); });
  $("mBody").querySelectorAll("[data-pv]").forEach(b => b.onclick = () => previewTheme(b.dataset.pv));
  $("mBody").querySelectorAll("[data-sty]").forEach(b => b.onclick = () => { styleSub = b.dataset.sty; openShop("style"); });
  if ($("styAll")) $("styAll").onclick = () => applyStyle(styleSub);
  $("mBody").querySelectorAll("[data-buy]").forEach(b => b.onclick = () => buy(b.dataset.kind, b.dataset.buy));
  $("mBody").querySelectorAll("[data-aset]").forEach(b => b.onclick = () => buyAccSet(b.dataset.aset));
  $("mBody").querySelectorAll("[data-tankshop]").forEach(b => b.onclick = () => openTank());   // v47-2: 가구 상점에서도 어항 사기
  $("mBody").querySelectorAll("[data-sp3]").forEach(b => b.onclick = () => buySpecial(b.dataset.sp3, b.dataset.pay));
  $("mBody").querySelectorAll("[data-snack]").forEach(b => b.onclick = () => buySnack(b.dataset.snack));
  $("mBody").querySelectorAll("[data-th]").forEach(b => b.onclick = () => { const [kind, k] = b.dataset.th.split(":"); if (buyTheme(kind, k)) openShop(); });
}
function buyTheme(kind, k) {
  const t = (kind === "wall" ? WALLS : FLOORS)[k], key = kind + ":" + k;
  const own = k === "basic" || (S.themes || []).includes(key);
  if (!own) {
    const cp = coinP(t.price);
    if ((S.coins || 0) < cp) { toast(`코인이 ${cp - (S.coins || 0)}개 모자라! 🐟 물고기를 팔아보자`); return false; }
    addCoins(-cp, "shop"); S.themes = [...(S.themes || []), key]; addLog(`🖼 ${t.n} 구매! 🪙-${cp}`); mission("shop");
  }
  S[kind] = k; render(); save(true); return true;
}
/* v36 👀 벽지·바닥 미리보기: 우리 방(가구·아이 그대로)에 대보기 */
function previewTheme(key) {
  const [kind, k] = key.split(":"), t = (kind === "wall" ? WALLS : FLOORS)[k]; if (!t) return;
  const fake = { ...S, seen: 0, ...(kind === "wall" ? { wall: k } : { floor: k }) };
  const ow = new Set(S.themes || []), has = k === "basic" || ow.has(key), L = lvl(S.exp).l;
  // v56-28: 상점 위에 카드로 띄워서 뒤에 상점이 그대로 보이게 (닫으면 카드만 닫힘)
  const card = `<div class="gsCard pvCard"><h4 class="gsTitle">👀 ${t.n}</h4><div class="pvWrap">${sceneHTML(fake)}</div>
    <p class="mnote">${kind === "wall" ? "🧱 벽지" : "🟫 바닥"}만 바꿔서 우리 방에 대본 모습이에요 (가구 · 햄찌는 그대로)</p>
    <div class="mrow"><button class="ghost" id="pvBack">닫기</button>${L < t.lv ? `<button disabled>🔒 Lv.${t.lv}부터</button>` : `<button class="go" id="pvBuy">${has ? "이걸로 바꾸기" : `🪙 ${coinP(t.price)} 사고 바꾸기`}</button>`}</div></div>`;
  $("pvOv")?.remove();
  if ($("modal").hidden) openShop("theme");
  $("mBody").insertAdjacentHTML("beforeend", `<div class="gsOv" id="pvOv">${card}</div>`);
  fitScene(document.querySelector("#pvOv .pvWrap"));
  const shut = () => $("pvOv")?.remove();
  $("pvOv").onclick = e => { if (e.target.id === "pvOv") shut(); };
  $("pvBack").onclick = shut;
  if ($("pvBuy")) $("pvBuy").onclick = () => { if (buyTheme(kind, k)) { toast(`🖼 ${t.n}(으)로 바꿨어!`); const sc = $("mBody").scrollTop; openShop("theme"); $("mBody").scrollTop = sc; } };
}
function applyStyle(k) {                       // v32: 세트로 사고(10% 할인) → 방을 그 스타일로 한 번에
  const st = STYLES[k], L = lvl(S.exp).l, items = DECOS.filter(d => d.st === k), ow = new Set(S.themes || []), own = new Set(S.owned || []);
  const W = WALLS[st.wall], F = FLOORS[st.floor];
  const buyW = !ow.has("wall:" + st.wall) && L >= W.lv, buyF = !ow.has("floor:" + st.floor) && L >= F.lv, buyI = items.filter(d => !own.has(d.k) && L >= d.lv);
  const full = (buyW ? coinP(W.price) : 0) + (buyF ? coinP(F.price) : 0) + buyI.reduce((a, d) => a + coinP(d.price), 0), cost = nice5(full * SET_OFF);
  if (cost && (S.coins || 0) < cost) { toast(`코인이 ${cost - (S.coins || 0)}개 모자라!`); return; }
  if (cost) { addCoins(-cost, "shop"); mission("shop"); }
  const themes = new Set(S.themes || []); if (buyW) themes.add("wall:" + st.wall); if (buyF) themes.add("floor:" + st.floor); S.themes = [...themes];
  S.owned = [...new Set([...(S.owned || []), ...buyI.map(d => d.k)])];
  if (themes.has("wall:" + st.wall)) S.wall = st.wall;
  if (themes.has("floor:" + st.floor)) S.floor = st.floor;
  const mine = items.filter(d => S.owned.includes(d.k)).map(d => d.k);
  S.deco = [...new Set([...(S.deco || []).filter(x => !DECOS.find(d => d.k === x)?.st), ...mine])];   // 다른 스타일 가구는 치우고 이 스타일로
  addLog(`🏠 방을 ${st.n} 스타일로 꾸몄어요${cost ? ` 🪙-${cost}` : ""}`);
  toast(`🏠 ${st.n} 스타일 완성!${cost ? ` (🪙${cost}, ${full - cost}개 할인)` : ""}`);
  render(); save(true); openShop("style");
}
function buyAccSet(sk) {                         // v46 🎀 옷 세트: 없는 것만 10% 싸게 사고 다 입혀줘
  const st = ACC_SETS[sk]; if (!st) return;
  const own = new Set(S.accOwned || []), miss = st.items.filter(k => !own.has(k)), cost = miss.length ? nice5(miss.reduce((a, k) => a + coinP(ACCS[k].price), 0) * SET_OFF) : 0;
  if (st.items.some(k => lvl(S.exp).l < ACCS[k].lv)) { toast("레벨이 모자라!"); return; }
  if (cost && (S.coins || 0) < cost) { toast(`코인이 ${cost - (S.coins || 0)}개 모자라! 🐟 물고기를 팔아보자`); return; }
  if (cost) { addCoins(-cost, "shop"); mission("shop"); }
  S.accOwned = [...new Set([...(S.accOwned || []), ...st.items])];
  const a = { ...(S.acc || {}) }; st.items.forEach(k => a[ACCS[k].slot] = k); S.acc = a;
  addLog(`🎀 ${st.n}${cost ? ` 🪙-${cost}` : " 입었어요"}`); toast(`🎀 ${st.n} 입었어!${cost ? ` (🪙${cost})` : ""}`);
  render(); save(true); drawRank(); openShop("acc");
}
function buy(kind, key) {
  const item = kind === "furn" ? decoOf(key) : kind === "acc" ? ACCS[key] : UPGRADES.find(u => String(u.k) === key);
  if (!item) return;
  const cp = coinP(item.price);
  if ((S.coins || 0) < cp) { toast(`코인이 ${cp - (S.coins || 0)}개 모자라! 🐟 물고기를 팔아보자`); return; }
  if (kind === "up" && (S.cage || 1) < Number(key) - 1) { toast("앞 단계 확장을 먼저 해줘!"); return; }
  addCoins(-cp, "shop");
  if (kind === "furn") { S.owned = [...new Set([...(S.owned || []), key])]; S.deco = [...new Set([...(S.deco || []), key])]; }
  if (kind === "acc") { S.accOwned = [...new Set([...(S.accOwned || []), key])]; S.acc = { ...(S.acc || {}), [item.slot]: key }; }
  if (kind === "up") { S.cage = Number(key); if (S.cage === 4) setTimeout(() => toast("🍼 가족 방 완성! 이제 첫째랑 둘째 사이에 아기가 생길 수도 있어"), 600); }
  addLog(`🛒 ${item.n} 구매! 🪙-${cp}`); mission("shop");
  if (kind !== "furn") toast(kind === "acc" ? `${item.n} 구매! 바로 입혀줬어` : `${item.n} 완료! 🎉`);
  render(); save(true); drawRank();
  if (kind === "furn") { const sh = shopOnly, sn = shopName, tb = shopTab; askPlaceNow(key, () => { shopOnly = sh; shopName = sn; openShop(tb); }); } else openShop();
}

/* v47-4 🪙 → 금색 픽셀 코인: 화면에 들어온 글자 속 🪙 를 그림으로 바꿔 끼우기 (입력칸·선택칸·SVG 안은 그대로) */
const COIN_CH = "🪙", COIN_SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "OPTION", "SELECT", "TITLE", "text", "tspan"]);
function coinify(root) {
  if (!root || (root.nodeType === 1 && COIN_SKIP.has(root.nodeName))) return;
  if (root.nodeType === 3) { if (root.data.includes(COIN_CH)) swapCoin(root); return; }
  if (!root.textContent || !root.textContent.includes(COIN_CH)) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.data.includes(COIN_CH) && !COIN_SKIP.has(n.parentNode?.nodeName) && !n.parentNode?.closest?.("svg") ? 1 : 2 });
  const list = []; while (w.nextNode()) list.push(w.currentNode); list.forEach(swapCoin);
}
function swapCoin(t) {
  const p = t.parentNode; if (!p || COIN_SKIP.has(p.nodeName) || p.closest?.("svg")) return;
  const f = document.createDocumentFragment();
  t.data.split(COIN_CH).forEach((part, i) => { if (i) { const c = document.createElement("i"); c.className = "cn"; c.setAttribute("role", "img"); c.setAttribute("aria-label", "코인"); f.appendChild(c); } if (part) f.appendChild(document.createTextNode(part)); });
  p.replaceChild(f, t);
}
try {
  new MutationObserver(ms => { for (const m of ms) { if (m.type === "characterData") coinify(m.target); else m.addedNodes.forEach(coinify); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
  coinify(document.body);
} catch (e) { }
/* v47-4 🛋 가구 사면 바로 자리 정하기: "지금 놓을래?" → 🖐 위치 옮기기 (도시·광장에 있으면 집으로 돌아가서) · 새 가구 반짝 */
function askPlaceNow(k, back) {
  const d = decoOf(k); if (!d) return;
  openModal("🛋 새 가구가 왔어!", `<div class="pnArt"><div class="tkHero">${decoHTML(k, S)}</div></div><p class="mnote"><b>${d.n}</b>를 방에 놓았어! 지금 원하는 자리로 옮길까?${cityOn || plazaOn ? "<br><small>누르면 집으로 돌아가</small>" : ""}</p>
    <div class="mrow"><button class="go" id="pnGo">🖐 바로 자리 정하기</button><button class="ghost" id="pnLater">${back ? "계속 쇼핑하기" : "나중에"}</button></div>`);
  $("pnGo").onclick = () => {
    closeModal(); if (cityOn) closeCity(); if (plazaOn) closePlaza();
    setTimeout(() => { setEditing(true); const el = document.querySelector(`.dk[data-k="${k}"]`); if (el) { el.classList.add("newPick"); setTimeout(() => el.classList.remove("newPick"), 4000); } }, 150);
  };
  $("pnLater").onclick = () => back ? back() : closeModal();
}
/* ===== 🎨 꾸미기 (산 가구 놓기/치우기) ===== */
function openDeco() {
  const owned = DECOS.filter(d => (S.owned || []).includes(d.k)), on = new Set(S.deco || []);
  openModal("🎨 방 꾸미기", owned.length ? `<div class="mrow decoTop"><button class="go" id="editStart">🖐 위치 옮기기</button><button class="ghost" id="slotOpen">💾 방 저장 슬롯</button><button class="ghost" id="toShop">🛒 상점 가기</button></div>
    <div class="decoGrid">${owned.map(d => `<div class="dItem"><span class="dArt" style="${COLORABLE.includes(d.k) ? `filter:${colFilterK(d.k, decoColOf(S, d.k))}` : ""}">${prop(d.k)}</span><b>${d.n}</b>
      <button data-k="${d.k}">${on.has(d.k) ? "치우기" : "놓기"}</button>${COLORABLE.includes(d.k) ? `<button class="ghost dColBtn" data-col="${d.k}">🎨 색 바꾸기</button>` : ""}${d.k === "aquarium" ? `<button class="ghost dColBtn" data-tank="1">🐠 물고기 넣기</button>` : ""}</div>`).join("")}</div>`
    : emptyArt("아직 산 가구가 없어. 씨앗 상점에서 골라봐!", `<div class="mrow"><button class="go" id="toShop">🛒 상점 가기</button></div>`));
  $("mBody").querySelectorAll("button[data-k]").forEach(b => b.onclick = () => {
    const set = new Set(S.deco || []), k = b.dataset.k;
    set.has(k) ? set.delete(k) : set.add(k);
    S.deco = [...set]; tut("deco"); renderDeco(); save(); openDeco();
  });
  $("editStart")?.addEventListener("click", () => { closeModal(); setEditing(true); });
  $("mBody").querySelectorAll("[data-col]").forEach(b => b.onclick = () => openDecoColor(b.dataset.col));
  $("mBody").querySelectorAll("[data-tank]").forEach(b => b.onclick = () => openTank());
  $("slotOpen")?.addEventListener("click", () => openRoomSlots());
  $("posReset")?.addEventListener("click", () => { if (!confirm("가구랑 기본 가구(집·쳇바퀴·밥그릇…) 위치를 전부 처음 자리로 돌릴까?")) return; S.pos = {}; renderDeco(); save(); toast("↺ 처음 자리로 돌려놨어"); });
  $("toShop").onclick = () => shopAt(null, "", "furn");
}

/* v47 🎨 가구 색 바꾸기 */
function openDecoColor(k) {
  const d = DECOS.find(x => x.k === k); if (!d || !COLORABLE.includes(k)) return;
  const cur = decoColOf(S, k), own = new Set(S.colOwned || []);
  openModal(`🎨 ${d.n} 색 바꾸기`, `<p class="mnote">새 색은 처음 한 번만 🪙${COLOR_PRICE} · 한 번 산 색은 언제든 무료로 바꿔 끼울 수 있어</p>
    <div class="colGrid">${colChoices(k).map(([n, deg]) => { const has = !deg || own.has(k + ":" + deg);
      return `<button class="colItem${deg === cur ? " on" : ""}" data-deg="${deg}"><span class="dArt" style="filter:${colFilterK(k, deg)}">${prop(k)}</span><b>${n}</b><small>${deg === cur ? "사용 중" : has ? "보유" : `🪙 ${COLOR_PRICE}`}</small></button>`; }).join("")}</div>
    <div class="mrow"><button class="ghost" id="colBack">← 꾸미기로</button></div>`);
  $("mBody").querySelectorAll("[data-deg]").forEach(b => b.onclick = () => {
    const deg = +b.dataset.deg, key = k + ":" + deg;
    if (deg && !own.has(key)) {
      if ((S.coins || 0) < COLOR_PRICE) { toast(`코인이 ${COLOR_PRICE - (S.coins || 0)}개 모자라!`); return; }
      addCoins(-COLOR_PRICE, "color"); S.colOwned = [...own, key]; addLog(`🎨 ${d.n} ${DECO_COLORS.find(c => c[1] === deg)[0]} 색 구매 🪙-${COLOR_PRICE}`);
    }
    S.decoCol = { ...(S.decoCol || {}), [k]: deg }; if (!deg) delete S.decoCol[k];
    renderDeco(); render(); save(true); openDecoColor(k);
  });
  $("colBack").onclick = openDeco;
}
/* v47 💾 방 테마 저장 슬롯 (3칸) — 가구 · 위치 · 벽지 · 바닥 · 가구 색 · 어항은 그대로 */
const SLOT_MAX = 3;
function openRoomSlots() {
  const sl = S.roomSlots || [];
  openModal("💾 방 저장 슬롯", `<p class="mnote">지금 방(놓은 가구 · 위치 · 벽지 · 바닥 · 가구 색)을 저장해두고 한 번에 바꿀 수 있어. 계절마다 바꿔봐!</p>
    <div class="slotList">${[...Array(SLOT_MAX).keys()].map(i => { const v = sl[i];
      return `<div class="slotItem${v ? "" : " empty"}"><div><b>${v ? esc(v.n) : `빈 슬롯 ${i + 1}`}</b><small>${v ? `가구 ${v.deco.length}개 · ${(WALLS[v.wall]?.n) || "기본 벽지"} · ${new Date(v.t).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })} 저장` : "지금 방을 저장해봐"}</small></div>
        <div class="slotBtns">${v ? `<button class="go" data-sl="${i}">불러오기</button>` : ""}<button class="ghost" data-ss="${i}">${v ? "덮어쓰기" : "💾 저장"}</button>${v ? `<button class="ghost" data-sn="${i}">✏️</button><button class="ghost" data-sd="${i}">🗑</button>` : ""}</div></div>`; }).join("")}</div>
    <div class="mrow"><button class="ghost" id="slBack">← 꾸미기로</button></div>`);
  const put = (i, v) => { const a = [...(S.roomSlots || [])]; while (a.length < i) a.push(null); a[i] = v; S.roomSlots = a.slice(0, SLOT_MAX); save(true); openRoomSlots(); };
  $("mBody").querySelectorAll("[data-ss]").forEach(b => b.onclick = () => {
    const i = +b.dataset.ss, old = (S.roomSlots || [])[i];
    if (old && !confirm(`'${old.n}' 슬롯을 지금 방으로 덮어쓸까?`)) return;
    const n = (prompt("슬롯 이름 (10자까지)", old?.n || ["여름 방", "겨울 방", "기분 전환"][i]) || "").trim().slice(0, 10) || `슬롯 ${i + 1}`;
    put(i, { n, deco: [...(S.deco || [])], pos: JSON.parse(JSON.stringify(S.pos || {})), wall: S.wall || null, floor: S.floor || null, col: { ...(S.decoCol || {}) }, t: Date.now() });
    toast(`💾 '${n}' 저장했어!`);
  });
  $("mBody").querySelectorAll("[data-sl]").forEach(b => b.onclick = () => {
    const v = (S.roomSlots || [])[+b.dataset.sl]; if (!v) return;
    const own = new Set(S.owned || []), th = new Set(S.themes || []), co = new Set(S.colOwned || []);
    S.deco = v.deco.filter(k => own.has(k)); S.pos = JSON.parse(JSON.stringify(v.pos || {}));
    S.wall = !v.wall || th.has("wall:" + v.wall) ? v.wall : S.wall; S.floor = !v.floor || th.has("floor:" + v.floor) ? v.floor : S.floor;
    S.decoCol = Object.fromEntries(Object.entries(v.col || {}).filter(([k, deg]) => co.has(k + ":" + deg)));
    renderDeco(); render(); save(true); closeModal(); toast(`💾 '${v.n}' 방으로 바꿨어!`);
  });
  $("mBody").querySelectorAll("[data-sn]").forEach(b => b.onclick = () => { const i = +b.dataset.sn, v = S.roomSlots[i]; const n = (prompt("새 이름 (10자까지)", v.n) || "").trim().slice(0, 10); if (n) put(i, { ...v, n }); });
  $("mBody").querySelectorAll("[data-sd]").forEach(b => b.onclick = () => { const i = +b.dataset.sd; if (confirm(`'${S.roomSlots[i].n}' 슬롯을 지울까?`)) put(i, null); });
  $("slBack").onclick = openDeco;
}

/* ===== 🎀 옷장 ===== */
// v58-48: 꾸미기처럼 — 위에 큰 캐릭터(입은 모습 바로 바뀜) · 칸 탭(전체/모자/얼굴/목/옷) · 아래 옷 서랍 · 누르면 입기/벗기
let closetCat = "all";
const CL_CAT = [["all", "전체"], ["hat", "🎩 모자"], ["face", "👓 얼굴"], ["neck", "🧣 목"], ["body", "👕 옷"]];
function openCloset() {
  if (!S) return;
  const has = Object.entries(ACCS).filter(([k]) => (S.accOwned || []).includes(k));
  const cnt = c => c === "all" ? has.length : has.filter(([, a]) => a.slot === c).length;
  if (closetCat !== "all" && !cnt(closetCat)) closetCat = "all";
  openModal("🎀 옷장", `<i class="mFullPage" hidden></i><div class="clWrap">
    <div class="clStage"><span class="clArt" id="clArt"></span><div class="clWorn" id="clWorn"></div></div>
    <div class="clCats">${CL_CAT.map(([c, n]) => `<button data-clc="${c}" class="${c === closetCat ? "on" : ""}" ${cnt(c) ? "" : "disabled"}>${n}<small>${cnt(c)}</small></button>`).join("")}</div>
    ${has.length ? `<div class="clGrid" id="clGrid"></div>` : emptyArt("아직 옷이 없어 · 상점에서 골라봐!")}
    <div class="mrow clFoot"><button class="ghost" id="clOff">🧺 전부 벗기</button><button class="ghost" id="toShop2">🛒 옷 사러 가기</button></div></div>`);
  const paint = () => {
    const acc = S.acc || {};
    $("clArt").innerHTML = sprA(S.breed, false, acc);
    $("clWorn").innerHTML = Object.keys(SLOT_N).map(sl => { const k = acc[sl], a = k && ACCS[k];
      return `<button data-clw="${sl}" class="${a ? "on" : ""}" ${a ? "" : "disabled"}><small>${SLOT_N[sl].replace(" 칸", "")}</small><b>${a ? esc(a.n) : "—"}</b>${a ? "<i>✕</i>" : ""}</button>`; }).join("");
    const g = $("clGrid"); if (g) g.innerHTML = has.filter(([, a]) => closetCat === "all" || a.slot === closetCat).map(([k, a]) =>
      `<button class="clIt${acc[a.slot] === k ? " on" : ""}" data-acc="${k}"><span class="dArt">${sprA(S.breed, false, { [a.slot]: k })}</span><b>${a.n}</b><small>${SLOT_N[a.slot]?.replace(" 칸", "") || a.slot}</small>${acc[a.slot] === k ? `<i class="clOn">입는 중</i>` : ""}</button>`).join("");
    $("clOff").disabled = !Object.values(acc).some(Boolean);
  };
  const wear = (slot, k) => { const cur = { ...(S.acc || {}) }; cur[slot] = k; if (!k) delete cur[slot]; S.acc = cur; if (k) tut("wear"); render(); save(); try { drawRank(); } catch (e) { } paint(); };
  paint();
  $("mBody").querySelector(".clCats").onclick = e => { const b = e.target.closest("[data-clc]"); if (!b || b.disabled) return; closetCat = b.dataset.clc; $("mBody").querySelectorAll("[data-clc]").forEach(x => x.classList.toggle("on", x === b)); paint(); };
  $("clGrid")?.addEventListener("click", e => { const b = e.target.closest("[data-acc]"); if (!b) return; const k = b.dataset.acc, slot = ACCS[k].slot; wear(slot, (S.acc || {})[slot] === k ? null : k); });
  $("clWorn").onclick = e => { const b = e.target.closest("[data-clw]"); if (!b || b.disabled) return; wear(b.dataset.clw, null); };
  $("clOff").onclick = () => { S.acc = {}; render(); save(); try { drawRank(); } catch (e) { } paint(); toast("🧺 다 벗었어!"); };
  $("toShop2").onclick = () => shopAt(null, "", "acc");
}

/* ===== 📮 방명록 ===== */
let gbTab = "got", gbNotes = null;   // v57-19 gbNotes: 서버(notes)에서 직접 불러온 받은 한마디 (예전엔 기기 기록 30개를 구경 기록과 같이 써서 한마디가 밀려 사라졌음)
let gbSentSrv = null;   // v57-20 내가 남긴 한마디: 친구 · 다녀간 사람 집의 notes에서 from == 나 를 서버에서 찾아옴 (이 기기 기록이 없어도 보이게)
async function loadSentNotes() {
  const ids = [...new Set([...(S.friends || []), ...(S.gbSent || []).map(x => x.to), ...(S.guestbook || []).map(x => x.from)].filter(x => x && x !== uid && okUid(x)))].slice(0, 50);
  const out = [];
  await Promise.all(ids.map(async id => {
    try {
      const qs = await getDocs(query(collection(db, "hamsters", id, "notes"), where("from", "==", uid), limit(20)));
      if (!qs.size) return;
      let h = friendRows.get(id) || chRows.get(id);
      if (!h) { try { const p = await getDoc(doc(db, "pub", id)); h = p.exists() ? p.data() : {}; } catch (e) { h = {}; } }
      qs.docs.forEach(d => { const v = d.data(); if (v.msg) out.push({ to: id, owner: h.owner || "", name: h.name || "", breed: h.breed || "golden", msg: v.msg, t: v.t }); });
    } catch (e) { /* 그 집은 못 읽음 (권한 · 없는 집) */ }
  }));
  gbSentSrv = out;
}
async function loadGbNotes() {
  try {
    const qs = await getDocs(query(collection(db, "hamsters", uid, "notes"), orderBy("t", "desc"), limit(60)));
    gbNotes = qs.docs.map(d => ({ id: d.id, ...d.data(), type: "note" })).filter(v => v.msg && !isBlocked(v.from));
  } catch (e) { console.warn("notes", e); gbNotes = gbNotes || []; }
}
function openGuestbook(tab, loaded) {                        // v57-14 받은 방명록 · 내가 남긴 한마디 · 공개 설정
  if (typeof tab === "string") gbTab = tab;
  if (!loaded && gbTab === "sent") { loadSentNotes().then(() => { if ($("mTitle").textContent.includes("방명록")) openGuestbook(undefined, true); }); }
  if (!loaded && (gbTab === "note" || gbTab === "got")) { loadGbNotes().then(() => { if ($("mTitle").textContent.includes("방명록")) openGuestbook(undefined, true); }); }
  const g = S.guestbook || [], op = S.gbOpen || "off";   // v57-16 처음엔 나만 (비공개)
  const kind = v => v.type === "gift" ? "🎁 선물" : v.type === "note" ? "📮 한마디" : v.type === "look" ? "👀 구경" : v.type === "water" ? "💧 물 주기" : "💗 쓰다듬기";
  const dt = t => `${new Date(t).getMonth() + 1}/${new Date(t).getDate()} ${hhmm(t)}`;
  if (gbTab === "got") gbTab = "note";
  const sk = new Set((gbSentSrv || []).map(x => `${x.to}_${dayKeyOf(x.t)}`));
  const sent = [...(gbSentSrv || []), ...(S.gbSent || []).filter(x => !sk.has(`${x.to}_${dayKeyOf(x.t)}`))].sort((a, b) => b.t - a.t);
  const local = g.map((v, i) => [v, i]).filter(([v]) => v.type === "note"), visits = g.map((v, i) => [v, i]).filter(([v]) => v.type !== "note");
  // 받은 한마디 = 서버 기록 + (아직 서버 목록에 없는) 기기 기록 · 같은 사람 같은 날은 하나
  const srv = (gbNotes || []).map(v => [v, -1]), seenK = new Set(srv.map(([v]) => `${v.from}_${dayKeyOf(v.t)}`));
  const notes = [...srv, ...local.filter(([v]) => !seenK.has(`${v.from}_${dayKeyOf(v.t)}`))].sort((a, b) => b[0].t - a[0].t);
  const row = ([v, i]) => `<li><span class="art">${spr(v.breed)}</span><span><b>${esc(v.owner)}네 ${esc(v.name)}</b> <small>· ${kind(v)} · ${dt(v.t)}</small>${v.msg ? `<br><span class="gbMsg">“${esc(clean(v.msg))}”</span>` : ""}</span>${v.type === "note" ? `<button class="gbDel" data-gbd="${i}" data-gbid="${esc(v.id || `${v.from}_${dayKeyOf(v.t)}`)}" aria-label="방명록에서 지우기">🗑</button>` : ""}${gbRep(v.from, v.t)}</li>`;
  const got = (gbTab === "visit" ? visits : notes).length ? `<ul class="visitors">${(gbTab === "visit" ? visits : notes).map(row).join("")}</ul>`
    : emptyArt(gbTab === "visit" ? "아직 다녀간 친구가 없어 · 친구들한테 링크를 공유해봐!" : "아직 받은 한마디가 없어 · 친구가 놀러 와서 📮 한마디를 남기면 여기 보여!");
  const mine = sent.length ? `<ul class="visitors">${sent.map(v => `<li><span class="art">${spr(v.breed)}</span><span><b>${esc(v.owner)}네 ${esc(v.name)}</b>에게 <small>· ${dt(v.t)}</small><br><span class="gbMsg">“${esc(clean(v.msg))}”</span></span><button class="ghost mini" data-gbgo="${esc(v.to)}">🏠 가기</button></li>`).join("")}</ul>`
    : emptyArt("아직 남긴 한마디가 없어 · 친구 집에 놀러 가서 📮 한마디를 남겨봐!");
  openModal("📒 방명록", `<i class="mFullPage" hidden></i><div class="tabs gbTabs"><button data-gt="note" aria-selected="${gbTab === "note"}">📮 한마디 <small>${notes.length}</small></button><button data-gt="visit" aria-selected="${gbTab === "visit"}">🐾 다녀감 <small>${visits.length}</small></button><button data-gt="sent" aria-selected="${gbTab === "sent"}">✍️ 내가 남긴 <small>${sent.length}</small></button></div>
    ${gbTab === "visit" ? `<p class="mnote gbVisNote">💗 쓰다듬기 · 🎁 간식 · 👀 구경 · 💧 물 주기처럼 놀러 와서 한 일이에요 (나만 봐요)</p>${got}` : gbTab === "note" ? `<div class="gbOpenRow"><span>📒 친구들이 내 방명록 한마디 보기 <small>(처음엔 나만)</small></span><div class="seg" id="gbOpen"><button data-v="all" aria-pressed="${op === "all"}">모두</button><button data-v="friends" aria-pressed="${op === "friends"}">친구만</button><button data-v="off" aria-pressed="${op === "off"}">나만</button></div></div>${got}` : mine}`);
  $("mBody").querySelectorAll("[data-gt]").forEach(b => b.onclick = () => openGuestbook(b.dataset.gt));
  if ($("gbOpen")) $("gbOpen").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; S.gbOpen = b.dataset.v; save(true); toast(S.gbOpen === "all" ? "📒 놀러 온 누구나 방명록을 볼 수 있어요" : S.gbOpen === "friends" ? "📒 친구만 방명록을 볼 수 있어요" : "🔒 방명록은 나만 봐요"); openGuestbook(); };
  $("mBody").querySelectorAll("[data-gbd]").forEach(b => b.onclick = async () => {
    const id = b.dataset.gbid, v = (S.guestbook || [])[+b.dataset.gbd] || (gbNotes || []).find(x => x.id === id); if (!v || !confirm(`${v.owner}네 ${v.name}의 한마디를 방명록에서 지울까요?`)) return;
    try { await deleteDoc(doc(db, "hamsters", uid, "notes", id)); } catch (e) { console.warn(e); }
    gbNotes = (gbNotes || []).filter(x => x.id !== id);
    S.guestbook = (S.guestbook || []).filter(x => !(x.type === "note" && `${x.from}_${dayKeyOf(x.t)}` === id)); save(true); toast("🗑 지웠어요"); openGuestbook(undefined, true);
  });
  $("mBody").querySelectorAll("[data-gbgo]").forEach(b => b.onclick = () => { const id = b.dataset.gbgo; if (!friendOf(id)) { toast("그 친구 집 정보를 아직 못 불러왔어요 · 랭킹이나 광장에서 찾아가 주세요"); return; } closeModal(); openVisit(id); });
  bindGbRep();
}
$("shopBtn").addEventListener("click", () => S && shopAt(null));
$("closetBtn").addEventListener("click", () => S && openCloset());

/* ===== 게임 설명서 ===== */
function openGuide() {
  openModal("📖 게임 설명서", `
    <section><h4>🐹 기본</h4><ul>
      <li>상태는 <b>배부름 · 행복 · 청결 · 기운</b> 4가지야. 시간이 지나면 조금씩 줄어들어 (안 들어와도 최대 48시간치까지만).</li>
      <li>0이 돼도 떠나지 않으니까 걱정 마. 대신 시무룩해져.</li>
      <li>창문은 <b>서울의 실제 날씨</b>(맑음·흐림·비·눈·안개·천둥)랑 낮/밤에 맞춰 바뀌어.</li></ul></section>
    <section><h4>🎮 돌보기</h4><ul>
      <li><b>밥주기</b> 씨앗 3개 → 배부름 +30 · <b>청소</b> 청결 +40 (30초마다)</li>
      <li><b>쓰다듬기</b> 버튼이나 친구를 직접 눌러도 돼 → 행복 +8</li>
      <li><b>재우기</b> 집에 들어가서 자. 기운이 빨리 차고 100이 되면 알아서 일어나</li>
      <li>가끔 혼자 쳇바퀴를 타거나, 2층 다락이 있으면 사다리로 올라가 놀아</li></ul></section>
    <section><h4>🕹 미니게임 (연타 없음)</h4><ul>
      ${GAMES.map(g => `<li>${g.i} <b>${g.n}</b> · ${g.d}${g.cost ? ` (기운 ${g.cost})` : ""}</li>`).join("")}</ul></section>
    <section><h4>🌻 씨앗 모으기</h4><ul>
      <li>매일 첫 접속 출석 +10 · 미니게임 · 탐험(중간에 불러오면 탐험한 만큼만) · 레벨업 보너스(레벨 × 5) · 친구 집 방문</li></ul></section>
    <section><h4>⭐ 레벨</h4><ul>
      <li>돌봐줄 때마다 경험치가 쌓여. 다음 레벨까지 필요한 경험치는 <b>레벨 × 50</b>.</li>
      <li>레벨이 오르면 상점에 새 물건이 열려.</li></ul></section>
    <section><h4>🎲 성격 (입양할 때 랜덤)</h4><ul>
      ${Object.entries(TRAITS).map(([k, v]) => `<li><b>${k}</b> · ${v.d}</li>`).join("")}</ul></section>
    <section><h4>🛒 상점 · 🎨 꾸미기 · 🎀 옷장</h4><ul>
      <li><b>가구</b>: ${DECOS.map(d => `${d.n}(Lv.${d.lv}·🪙${coinP(d.price)})`).join(", ")}</li>
      <li>산 가구는 <b>꾸미기</b>에서 놓기/치우기, <b>🖐 위치 옮기기</b>로 끌어서 자리를 바꿀 수 있어.</li>
      <li><b>액세서리</b>: ${Object.values(ACCS).filter(a => !a.wk).map(a => `${a.n}(Lv.${a.lv}·🪙${coinP(a.price)})`).join(", ")} — 모자 칸 1개 + 얼굴 칸 1개</li>
      <li><b>케이지 확장</b>: ${UPGRADES.map(u => `${u.n}(Lv.${u.lv}·🪙${coinP(u.price)})`).join(" → ")}</li></ul></section>
    <section><h4>🏷️ 이름 바꾸기</h4><ul>
      <li>아이 이름: ✨ 특별 상점의 <b>이름 변경권</b>(🪙200)</li>
      <li>내 닉네임(ㅇㅇ네): <b>무료</b> — 오른쪽 위 내 이름이나 프로필의 "ㅇㅇ네 ✏️"를 눌러줘</li></ul></section>
    <section><h4>🐣 둘째 입양</h4><ul>
      <li><b>Lv.${ADOPT2_LV}</b>이 되거나 ✨ 특별 상점의 <b>둘째 입양권</b>으로 한 마리 더 데려올 수 있어 (최대 2마리).</li>
      <li>같이 살 수 있는 동물끼리만: ${Object.values(BUDDY).map(b => b.n).join(" · ")} (각자 같은 그룹끼리). 골든 햄스터·고슴도치는 혼자 살아야 해.</li>
      <li>씨앗·레벨·가구는 같이 쓰고, 상태랑 성격은 따로! 위쪽 탭에서 돌볼 아이를 바꿔.</li>
      <li>💢 같이 살다 보면 가끔 싸워 (행복이 낮을수록 자주). 싸우면 둘 다 행복 -5라서 쓰다듬어서 달래줘야 해.</li></ul></section>
    <section><h4>📋 오늘의 미션</h4><ul>
      <li>매일 미션 3개가 랜덤으로 나와. 하나 끝낼 때마다 🌻+5, 3개 다 하면 보너스 🌻+15 · XP+20!</li></ul></section>
    <section><h4>🖼 벽지 · 바닥</h4><ul>
      <li>벽지: ${Object.values(WALLS).filter(t => t.price).map(t => `${t.n}(Lv.${t.lv}·🪙${coinP(t.price)})`).join(", ")}</li>
      <li>바닥: ${Object.values(FLOORS).filter(t => t.price).map(t => `${t.n}(Lv.${t.lv}·🪙${coinP(t.price)})`).join(", ")}</li>
      <li>한 번 사면 언제든 상점에서 다시 바꿀 수 있어.</li></ul></section>
    <section><h4>🏅 뱃지 · ✨ 특별 상점</h4><ul>
      <li>뱃지 받는 법: 타이밍 7점↑, 짝 맞추기 9번 이내, 씨앗 18개↑, 미로 20초 이내, OX 3문제 다 맞히기, 3시간 탐험 완주</li>
      <li>${Object.values(SPECIALS).map(it => `${it.i} ${it.n} (${it.coins ? `🪙${it.coins}` : `🌻${it.seeds}`}${it.badges ? ` 또는 🏅${it.badges}` : ""}) — ${it.d}`).join("<br>")}</li></ul></section>

    <section><h4>🏆 랭킹 · 🏠 친구 집</h4><ul>
      <li>🟢 접속 중 / ○분 전 으로 친구가 언제 들어왔는지 보여.</li>
      <li>랭킹은 👫 친구 랭킹(나랑 친구들) + 🌍 전체 TOP 100. 친구 줄을 누르면 <b>놀러가기</b> 버튼이 나와.</li>
      <li>👫 친구 버튼에서 내 친구 코드를 보내거나 친구 코드를 넣어서 친구 신청을 할 수 있어 (최대 100명).</li>
      <li>📍 광장·도시·낚시터는 채널마다 30명. 📍 버튼을 누르면 친구가 있는 채널로 옮길 수 있어.</li>
      <li>친구 1명당 하루에 <b>쓰다듬기 3번</b>(친구 행복 +10, 내 씨앗 +5) + <b>간식 선물 3번</b>(내 씨앗 3개 → 친구 배부름 +20·행복 +5, 내 씨앗 +8)</li>
      <li>친구 집에서 <b>📮 한마디 남기기</b>로 따로 메시지를 남길 수 있어 (하루 1개, 같은 날엔 고치기 가능). 내가 남긴 한마디도 거기서 볼 수 있어.</li></ul></section>`);
}

/* ===== 모달 ===== */
let lastFocus = null;
// v56-7 📱 폰: 내용이 짧은 창(알림 · 확인 · 짧은 안내)은 가운데 작은 팝업 · 긴 창은 전체 화면
function sizeModal() {
  const m = $("modal"); if (!m || m.hidden) return;
  if (innerWidth > 700) { m.classList.remove("mSmall"); return; }
  // v56-8: 클래스를 뗐다 붙이면 등장 애니메이션이 두 번 돌아서 → 떼지 않고 내용 높이만 재서 정하기
  const b = $("mBody"), last = b.lastElementChild, fill0 = b.querySelector(".gdGrid, .fillMe");
  if (fill0) fill0.style.height = "";                        // 늘려둔 칸은 먼저 원래대로 해놓고 재기
  const bR = b.getBoundingClientRect(), sc = b.offsetHeight ? bR.height / b.offsetHeight || 1 : 1;   // v56-19: 열리는 애니메이션(크기 줄였다 키우기) 중에 재면 작게 재져서 작은 창→큰 창으로 두 번 바뀌던 것
  const contentH = last ? (last.getBoundingClientRect().bottom - bR.top) / sc + b.scrollTop + 24 : 0;
  const need = (m.querySelector(".mhead")?.offsetHeight || 60) + contentH;
  // v56-11: 건물 안 고르기 메뉴(주민센터·우체국·낚시 용품점…)·☰ 메뉴는 버튼 수와 상관없이 항상 작은 팝업 → 고른 다음 화면이 전체 화면
  const isMenu = !!b.querySelector(":scope > .cMenu, :scope > .tbMenuG, :scope > .clSec, :scope > .slotList") && !b.querySelector(".fiPond, #bugField, .gdGrid");
  const bigPage = !!b.querySelector(".hospList, .mFullPage");
  // v56-14: 불러오는 중(빈 상자·"불러오는 중…")이면 처음부터 전체 화면 → 다 불러온 뒤 작은 창→큰 창으로 두 번 뜨지 않게
  const txt = b.textContent.trim(), loading = !isMenu && (!txt || /^불러오는 중/.test(txt) || /^[^\n]{0,40}불러오는 중…?$/.test(txt));      // v56-11: 동물병원처럼 꼭 전체 화면이어야 하는 곳
  const chooser = !!b.querySelector(":scope > .dexPick, :scope > .updBox, :scope > .mAlwaysSmall");   // v57-17 업데이트 알림도 어디서 떠도 작은 팝업   // v57-11 📖 도감 모음은 어디서 열어도 작은 고르기 팝업
  let small = chooser ? need < innerHeight * .9 : bigPage || loading ? false : isMenu ? !fullLock && need < innerHeight * .9 : !fullLock && need < innerHeight * (m.classList.contains("mSmall") ? .75 : .58) && !$("fiPond") && !$("bugField");   // 이미 작은 창이면 글꼴·그림이 늦게 떠서 조금 커져도 그대로 (작은 창→전체 화면 두 번 뜨는 것 막기)
  if (small && !sizeModal.first && !m.classList.contains("mSmall")) small = false;   // 이미 크게 연 창은 내용이 줄어도 그대로 (창이 두 번 바뀌어 보이지 않게)
  sizeModal.first = false;
  if (small !== m.classList.contains("mSmall")) m.classList.toggle("mSmall", small);
  // v56-10: 전체 화면인데 내용이 짧으면 큰 그림 칸(텃밭 등)을 늘려서 아래 빈칸 없이
  const fill = !small && b.querySelector(".gdGrid, .fillMe");
  if (fill) { const gap = b.clientHeight - contentH; if (gap > 24) fill.style.height = (fill.classList.contains("fillMe") ? fill.offsetHeight + gap - 6 : Math.min(fill.offsetHeight + gap - 6, fill.offsetHeight * 2.2)) + "px"; }
}
addEventListener("resize", () => sizeModal());
function openModal(title, html) {
  parkBack();   // v57-27: 창 안에 잠깐 옮겨둔 메인 부분은 먼저 제자리로
  document.getElementById("bellPop")?.classList.remove("show"); document.getElementById("mBody")?.classList.remove("gPlay");
  if (gameCleanup) { gameCleanup(); gameCleanup = null; }
  if ($("modal").hidden) lastFocus = document.activeElement;
  const fresh = $("modal").hidden || $("mTitle").textContent !== title;   // v43: 새로 연 창은 맨 위부터 (같은 창 다시 그릴 땐 그대로)
  $("mTitle").textContent = title; $("mBody").innerHTML = html;
  $("modal").classList.toggle("mStay", !$("modal").hidden);   // v56-26: 이미 열린 창에서 다른 화면으로 갈 때도 다시 튀어나오지 않게 (목록 ↔ 게임이 왔다갔다 보이던 것)       // v56-8 이미 열린 창 안에서 바뀔 땐 다시 튀어나오지 않게
  $("modal").hidden = false; document.body.classList.add("mOpen"); $("mClose").focus({ preventScroll: true });
  if (fresh) $("mBody").scrollTop = 0;                    // 보이게 한 다음에 올려야 먹혀
  if (fresh) sizeModal.first = true;
  sizeModal(); clearTimeout(sizeModal.t); sizeModal.t = setTimeout(sizeModal, 400);
  navSoon();
}
let fullLock = false, menuBack = null;   // v56-15 menuBack: 고르기 메뉴에서 연 화면 → ‹·✕ 누르면 그 메뉴로 돌아가기   // v56-11: 고르기 메뉴에서 고른 다음 화면은 전체 화면
function closeModal() { parkBack(); setTimeout(() => { try { fitOne(); } catch (e) { } }, 30); fullLock = false; menuBack = null; paid2 = false; shopOnly = fishOnly = null; if (fishLoc !== "pond") { const trip = fishLoc === "sea" || fishLoc === "forest"; fishLoc = "pond"; if (trip && cityOn) setTimeout(() => toast("🚌 도시로 돌아왔어!"), 200); } if (gameCleanup) { gameCleanup(); gameCleanup = null; } $("modal").hidden = true; document.body.classList.remove("mOpen"); lastFocus?.focus?.({ preventScroll: true }); navSoon();   // v46-4: 창 닫을 때 원래 버튼 쪽으로 화면이 튀지 않게
  if (typeof pendingCL !== "undefined" && pendingCL) { pendingCL = false; setTimeout(openChangelog, 300); } }
/* v36: 낚시터에서 나갈 땐 한 번 물어보기 */
function userClose() {
  if ($("gsOv") || $("pvOv")) { ($("gsOv") || $("pvOv")).remove(); return; }   // v56-26 미니게임 시작 카드 · v56-28 미리보기 카드만 닫기
  if (fishingOpen && $("fiPond") && !$("fiExit")) {
    $("mBody").insertAdjacentHTML("beforeend", `<div class="fiExit" id="fiExit"><div><b>🎣 낚시터에서 나갈까?</b><small>${fishLoc === "sea" || fishLoc === "forest" ? "나가면 버스 타고 도시로 돌아가 (다시 오려면 버스비 🌻" + BUS_FARE + ")" : "던져둔 찌는 회수돼"}</small>
      <div class="mrow"><button class="ghost" id="fiStay">계속 하기</button><button class="go" id="fiLeave">나가기</button></div></div></div>`);
    $("fiStay").onclick = () => $("fiExit")?.remove();
    $("fiLeave").onclick = () => closeModal();
    return;
  }
  // v56-2 🦋 꽃나비 숲 안(채집 · 가방 · 도감 · 대회)에서 X → 나갈지 물어보기
  const FOREST_T = ["🦋 곤충 채집", "🫙 곤충 가방", "📖 곤충 도감", "🏆 곤충 채집 대회", "🦋 채집 끝!"];
  if (typeof inForest === "function" && inForest() && FOREST_T.includes($("mTitle")?.textContent) && !$("fiExit")) {
    $("mBody").insertAdjacentHTML("beforeend", `<div class="fiExit" id="fiExit"><div><b>🦋 꽃나비 숲에서 나갈까?</b><small>나가면 버스 타고 도시로 돌아가요 · 다시 오려면 버스비 🌻${BUS_FARE}</small>
      <div class="mrow"><button class="ghost" id="fiStay">숲에 더 있기</button><button class="go" id="fiLeave">나가기</button></div></div></div>`);
    $("fiStay").onclick = () => { const t = $("mTitle")?.textContent; $("fiExit")?.remove(); if (t !== "🦋 곤충 채집" || !$("bugField")) openBugs(); };
    $("fiLeave").onclick = () => { forestUntil = 0; closeModal(); if (cityOn) setTimeout(() => toast("🚌 도시로 돌아왔어!"), 200); };
    return;
  }
  if (menuBack && !$("mBody").querySelector(".cMenu, .tbMenuG")) { const go = menuBack; menuBack = null; fullLock = false; $("mTitle").textContent = ""; go(); return; }   // 제목을 비워서 새 창처럼 (같은 제목이어도 작은 팝업으로 다시 재기)   // v56-15 고른 화면 → 메뉴로
  closeModal();
}
$("mClose").addEventListener("click", userClose);
$("mBack")?.addEventListener("click", userClose);   // v56-4 📱 폰 전체 화면 창: 왼쪽 위 ‹ 뒤로
$("modal").addEventListener("click", e => { if (e.target.id === "modal") userClose(); });
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("modal").hidden) { if ($("fiExit")) $("fiExit").remove(); else userClose(); } });
/* v21: 미니게임 중 스페이스바를 누르면 포커스된 ✕(닫기)·버튼이 눌려서 게임이 꺼지던 문제 */
for (const ev of ["keydown", "keyup"]) document.addEventListener(ev, e => {
  if (e.key !== " " && e.code !== "Space") return;
  if ($("modal").hidden) return;
  const t = e.target;
  if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
  if (t.id === "mClose" || (gameCleanup && t.tagName === "BUTTON")) e.preventDefault();
}, true);
$("guideBook").addEventListener("click", () => openHelp());   // v42: 설명서 → 새 도움말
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
  if (!S || S.sleeping || S.explore || !walking || editing || (typeof fighting !== "undefined" && fighting)) { walkT = setTimeout(walkLoop, 2000); return; }
  const v = sp(S.breed);
  if ((S.cage || 1) >= 2 && Math.random() < .2) { climbLoft(); return; }
  if (!v.terra && !v.noWheel && S.energy > 25 && Math.random() < .25) { runWheel(6000 + Math.random() * 5000); return; }
  if (Math.random() < .22 && !calm()) { idlePlay(() => { walkT = setTimeout(walkLoop, 2500 + Math.random() * 3000); }); return; }   // v50 혼잣놀이
  ensureFeet();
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
function climbLoft() {                                // 사다리 → 2층 다락에서 놀다가 내려오기
  const ham = $("ham"), lad = spotOf($("ladder"), 1), top = spotOf($("loft"), 0);
  const hw = $("ham").getBoundingClientRect().width / cageBox().w * 100;
  const d1 = travel(lad.left);
  ham.classList.add("walk"); moveHam(lad.left, HOME_B, d1);
  walkT = setTimeout(() => {
    moveHam(lad.left, top.bottom, 2.2);                 // 사다리 오르기
    walkT = setTimeout(() => {
      const lr = $("loft").getBoundingClientRect(), cb = cageBox();   // v42: 다락을 옮겨도 다락 위에서만 놀게
      const l0 = (lr.left - cb.x) / cb.w * 100 + 2, l1 = (lr.right - cb.x) / cb.w * 100 - hw - 2;
      const lx = l0 + Math.random() * Math.max(0, l1 - l0);
      moveHam(lx, top.bottom, travel(lx));
      walkT = setTimeout(() => {
        ham.classList.remove("walk");
        walkT = setTimeout(() => {
          ham.classList.add("walk"); moveHam(lad.left, top.bottom, travel(lad.left));
          walkT = setTimeout(() => { moveHam(lad.left, HOME_B, 2); walkT = setTimeout(() => { ham.classList.remove("walk"); walkT = setTimeout(walkLoop, 2500); }, 2000); }, travel(lad.left) * 1000);
        }, 4000 + Math.random() * 5000);
      }, travel(lx) * 1000);
    }, 2200);
  }, d1 * 1000);
}
/* =========================================================
   v32 🧸 장난감: 방에 놓은 장난감(가구)을 누르면 아이가 직접 가서 놀아
   장난감 하나당 하루 5번까지 행복 +3 (터널은 가끔 씨앗, 해먹은 기운 조금)
   ========================================================= */
const TOY_MAX = 5;
const TOYS = {
  ball:       { n: "말랑 공",       act: "kick",  e: "⚽", say: "콩!" },
  cushion:    { n: "민트 쿠션",     act: "flop",  e: "💤", say: "폭신~" },
  hammock:    { n: "해먹",          act: "nap",   e: "💤", say: "흔들흔들~", fy: .62, up: true, energy: 3 },
  hamslide:   { n: "미끄럼틀",      act: "slide", e: "💗", say: "슈웅~!", fy: .12, up: true },
  tunnel:     { n: "터널",          act: "hide",  e: "🌻", say: "빼꼼!", seed: .3 },
  lilypad:    { n: "연잎 쿠션",     act: "hop",   e: "💧", say: "폴짝!" },
  branch:     { n: "나뭇가지 횃대", act: "glide", e: "🍃", say: "날아간다~", fy: .2, up: true },
  carrotcush: { n: "당근 쿠션",     act: "munch", e: "🥕", say: "냠냠" },
  leafbed:    { n: "낙엽 침대",     act: "roll",  e: "🍂", say: "데굴데굴" },
  haybed:     { n: "건초 침대",     act: "flop",  e: "🌾", say: "폭신폭신~" },
  clovercush: { n: "클로버 쿠션",   act: "hop",   e: "🍀", say: "깡총!" },
  burrow:     { n: "토끼 굴",       act: "hide",  e: "🕳", say: "빼꼼!", seed: .2 },
  pineball:   { n: "솔방울 공",     act: "kick",  e: "🌰", say: "데굴!" },
  treehole:   { n: "나무 구멍 집",  act: "hide",  e: "🌰", say: "도토리 찾았다!", seed: .35 },
  // v57 🧸 기본 물건도 누르면 놀아요
  hay:        { n: "건초 더미",     act: "roll",  e: "🌾", say: "바스락바스락" },
  bottle:     { n: "물병",          act: "munch", e: "💧", say: "꿀꺽꿀꺽", fy: .95 },
  bowl:       { n: "밥그릇",        act: "munch", e: "🍚", say: "킁킁… 밥 냄새!" },
  // v60-8 새 가구도 놀 수 있어
  beanbag:    { n: "빈백 소파",     act: "flop",  e: "💤", say: "푹신~ 빠져버려" },
  whaleplush: { n: "고래 인형",     act: "flop",  e: "🐳", say: "꼬옥~" },
  toybox:     { n: "장난감 상자",   act: "hide",  e: "🧸", say: "보물 찾았다!", seed: .2 },
  sunbed:     { n: "해바라기 침대", act: "flop",  e: "🌻", say: "꿀잠 예약~" },
  melcush:    { n: "수박 쿠션",     act: "munch", e: "🍉", say: "냠… 아 쿠션이구나" },
  chestcush:  { n: "밤송이 쿠션",   act: "roll",  e: "🌰", say: "데굴데굴" },
  walnutbed:  { n: "호두 침대",     act: "flop",  e: "🌰", say: "딱 맞아!" }
};
let toyBusy = false;
function toyLeft(k) { if (S.toy?.day !== today()) S.toy = { day: today(), n: {} }; return TOY_MAX - (S.toy.n[k] || 0); }
function playToy(k, el) {
  const t = TOYS[k]; if (!t || !S || !el) return;
  if (editing || toyBusy) return;
  if (S.sleeping) { toast("쉿… 자고 있어"); return; }
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return; }
  if (typeof fighting !== "undefined" && fighting) return;
  toyBusy = true; clearTimeout(walkT);
  const ham = $("ham"); ham.classList.remove("running"); $("wheel")?.classList.remove("spin");
  const hw = ham.getBoundingClientRect().width / cageBox().w * 100;
  const sp_ = spotOf(el, t.fy ?? 1), x = Math.max(2, Math.min(86, k === "ball" ? sp_.left - hw * .7 : sp_.left)), up = t.up ? Math.max(HOME_B, sp_.bottom) : HOME_B;
  const d1 = Math.min(travel(x), 2.4);                 // 장난감엔 신나서 빨리 달려감
  ham.classList.add("walk"); moveHam(x, HOME_B, d1);
  const go = (fn, ms) => { walkT = setTimeout(fn, ms); };
  go(() => {
    const play = () => {
      ham.classList.remove("walk"); ham.classList.add("toy-" + t.act); el.classList.add("toyOn", "toyOn-" + t.act);
      if (t.act === "nap") $("hamFlip").innerHTML = sprA(S.breed, true, S.acc || {});
      if (t.act === "hide") { ham.style.opacity = "0"; }
      fx(t.e);
      const end = () => {
        ham.classList.remove("toy-" + t.act); el.classList.remove("toyOn", "toyOn-" + t.act); ham.style.opacity = "";
        if (t.act === "nap") { faceNow = ""; paintFace(); }
        // 보상 (하루 5번까지)
        const left = toyLeft(k);
        if (left > 0) {
          S.toy.n[k] = (S.toy.n[k] || 0) + 1;
          S.happy = clamp(S.happy + 3); let extra = "";
          if (t.energy) { S.energy = clamp(S.energy + t.energy); extra += ` · 기운 +${t.energy}`; }
          if (t.seed && Math.random() < t.seed) { addSeeds(1, "toy"); extra += " · 🌻+1 물고 나왔어!"; }
          toast(`🧸 ${t.say} ${t.n}에서 놀았어! 행복 +3${extra} (오늘 ${left - 1}번 더)`);
          if (S.toy.n[k] === 1) addLog(`🧸 ${t.n}에서 신나게 놀았어요`);
        } else toast(`🧸 ${t.say} (${t.n}은 오늘 보상 다 받았어 · 그래도 재밌대!)`);
        render(); save();
        const back = () => { ham.classList.remove("walk"); toyBusy = false; walkT = setTimeout(walkLoop, 2500); };
        if (t.act === "slide") { ham.classList.add("sliding"); const r = el.getBoundingClientRect(), c = cageBox(); moveHam(Math.min(86, (r.right - c.x) / c.w * 100 - hw * .6), HOME_B, 1); go(() => { ham.classList.remove("sliding"); back(); }, 1000); }
        else if (t.act === "glide") { ham.classList.add("gliding"); moveHam(Math.min(80, x + 28), HOME_B, 1.6); go(() => { ham.classList.remove("gliding"); back(); }, 1600); }
        else if (t.act === "hide") { const r = el.getBoundingClientRect(), c = cageBox(); ham.style.transitionDuration = "0s"; moveHam(Math.min(86, (r.right - c.x) / c.w * 100 - hw * .3), HOME_B, 0); fx("👀"); go(back, 900); }
        else if (up > HOME_B + 1) { ham.classList.add("walk"); moveHam(x, HOME_B, 1.4); go(back, 1400); }
        else back();
      };
      go(end, t.act === "nap" ? 5000 : t.act === "hide" ? 1600 : 2600);
    };
    if (up > HOME_B + 1) { moveHam(x, up, 1.6); go(play, 1600); }      // 올라가기 (해먹·미끄럼틀·횃대)
    else play();
  }, d1 * 1000);
}
$("cage").addEventListener("click", e => {
  if (editing) return;
  const dk = e.target.closest(".dk");
  if (dk && LAMPS.includes(dk.dataset.k)) { e.stopPropagation(); toggleLamp(); return; }      // v36 💡 조명 켜고 끄기
  if (dk && TOYS[dk.dataset.k]) { e.stopPropagation(); playToy(dk.dataset.k, dk); return; }
  if (e.target.closest("#tunnel") && !sp(S?.breed).terra) { playToy("tunnel", $("tunnel")); return; }
  const base = e.target.closest("#hay, #bottle, #bowl, #wheel");                       // v57 기본 물건 누르기
  if (!base || !S) return;
  if (base.id === "wheel") return wheelTap();
  playToy(base.id, base);
});
function wheelTap() {                                  // v57 🎡 쳇바퀴 누르면 달려가서 신나게 달리기
  if (editing || toyBusy || !S) return;
  const v = sp(S.breed); if (v.terra || v.noWheel) return;
  if (S.sleeping) { toast("쉿… 자고 있어"); return; }
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return; }
  if (S.energy < 5) { toast("기운이 없어서 쳇바퀴는 나중에… 😪"); return; }
  if ($("ham").classList.contains("running")) { fx("🎡"); return; }
  runWheel(5000); setMood("happy", 4000);
  setTimeout(() => {
    const left = toyLeft("wheel");
    if (left > 0) { S.toy.n.wheel = (S.toy.n.wheel || 0) + 1; S.happy = clamp(S.happy + 3); toast(`🎡 다다다다! 쳇바퀴에서 신나게 달려요 · 행복 +3 (오늘 ${left - 1}번 더)`); render(); save(); }
    else toast("🎡 다다다다! (쳇바퀴는 오늘 보상 다 받았어 · 그래도 신났대!)");
  }, 1800);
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
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return; }
  if (Date.now() < petCd) return;
  petCd = Date.now() + 600;
  if (S.happy < 70) gain(careXp(2));             // v22: 70 미만일 때만 경험치 · v34 육아 중 +20%
  S.happy = clamp(S.happy + 8 * (tr().pet || 1)); fx("💗"); mission("pet"); setMood("love", 2200); say(hbPick(HB_LINES.pet));
  if (++petCount % 5 === 0) addLog("쓰다듬어 줬더니 기분이 좋아졌어요");
  render(); save();
}
$("ham").addEventListener("click", pet);
/* v42: 케이지에서 둘째도 바로 쓰다듬기 (돌보는 아이는 안 바뀜) */
let petCd2 = 0;
function pet2() {
  const p = S?.pet2; if (!p) return;
  if (p.sleeping) { toast(`쉿… ${p.name}${ig(p.name)} 자고 있어`); return; }
  if (p.explore && p.explore.until > Date.now()) { toast(`${p.name}${ig(p.name)} 탐험 중이야 🎒`); return; }
  if (Date.now() < petCd2) return;
  petCd2 = Date.now() + 600;
  if ((p.happy ?? 0) < 70) gain(careXp(2));
  p.happy = clamp((p.happy ?? 0) + 8 * ((TRAITS[p.trait] || {}).pet || 1)); fx("💗", "ham2"); mission("pet"); say(hbPick(HB_LINES.pet), "ham2");
  if (++petCount % 5 === 0) addLog(`${p.name}${hasBat(p.name) ? "을" : "를"} 쓰다듬어 줬더니 기분이 좋아졌어요`);
  render(); save();
}
$("aPet").addEventListener("click", pet);
$("aFeed").addEventListener("click", () => {
  const food = sp(S.breed).food || "🌻";
  if (S.seeds < 3) { toast("씨앗이 부족해! 미니게임으로 벌어오자"); return; }
  if (S.hunger >= 98) { toast("배불러서 더 못 먹어~"); return; }
  const xpOk = S.hunger < 70;
  addSeeds(-3, "feed"); S.hunger = clamp(S.hunger + 30); if (xpOk) gain(careXp(5)); fx(food); fx("냠"); eatFx(); say(hbPick(HB_LINES.feed));
  addLog(`${food} 맛있게 먹었어요`); mission("feed"); render(); save();
});
$("aClean").addEventListener("click", () => {
  const left = Math.ceil((cleanCd - Date.now()) / 1000);
  if (left > 0) { toast(`${left}초 뒤에 또 청소할 수 있어`); return; }
  cleanCd = Date.now() + 30000;
  if (S.clean < 70) gain(careXp(5));
  S.clean = clamp(S.clean + 40); fx("✨"); fx("🧼"); say(hbPick(HB_LINES.clean));
  addLog("집을 깨끗하게 청소했어요"); mission("clean"); render(); save();
});
$("aSleep").addEventListener("click", () => {
  if (!S.sleeping && S.job && !jobDone()) { toast("💼 알바 중이라 집에 없어 · 돌아오면 재워줘"); return; }   // v58-54
  if (!S.sleeping && S.explore) { toast("탐험 중이라 집에 없어 🎒"); return; }
  S.sleeping = !S.sleeping; S.last = Date.now();
  addLog(S.sleeping ? "잠자리에 들었어요 🌙" : "깨워서 일어났어요");
  render(); save();
  toast(S.sleeping ? "잘 자 🌙" : "좋은 아침 ☀️");
  if (!S.sleeping) say(hbPick(HB_LINES.wake));
});

/* =========================================================
   v8 미니게임 (연타 없음 · 조용히 할 수 있는 것들)
   ========================================================= */
const GAMES = [
  { k: "timing",  n: "쳇바퀴 타이밍", i: "🎡", d: "바늘이 초록칸에 올 때 딱 한 번 클릭 (또는 스페이스) × 3판", cost: 10 },
  { k: "memory",  n: "짝 맞추기",     i: "🃏", d: "카드 12장을 뒤집어서 같은 그림 찾기. 적게 뒤집을수록 보상 UP", cost: 10 },
  { k: "catch",   n: "씨앗 받기",     i: "🌻", d: "← → 방향키로 떨어지는 씨앗 받기. 돌멩이는 피해! (20초)", cost: 10 },
  { k: "maze",    n: "미로 탈출",     i: "🧀", d: "방향키(WASD)로 간식까지 가기. 빨리 가면 보너스", cost: 10 },
  { k: "simon",   n: "간식 순서 기억하기", i: "🥕", d: "반짝이는 간식 순서를 그대로 눌러! 맞힐수록 길어져", cost: 10 },
  { k: "spot",    n: "다른 그림 찾기", i: "🔍", d: "두 방에서 다른 곳 3개 찾기 (60초)", cost: 10 },
  { k: "stack",   n: "해바라기씨 쌓기", i: "🗼", d: "움직이는 씨앗을 딱 맞춰 떨어뜨려서 높이 쌓기 (클릭/스페이스)", cost: 10 },
  { k: "cups",    n: "컵 섞기",       i: "🥤", d: "씨앗이 숨은 컵을 눈으로 따라가서 맞히기 × 3판", cost: 10 },
  { k: "rps",     n: "가위바위보",    i: "✊", d: "우리 아이랑 3판 2선승! 성격마다 잘 내는 손이 있어", cost: 8 },
  { k: "count",   n: "씨앗 세기",     i: "🧮", d: "잠깐 보여주는 씨앗이 몇 개였는지 맞히기 × 3판 (점점 많아져)", cost: 8 },
  { k: "puzzle",  n: "그림 퍼즐",     i: "🧩", d: "우리 아이 그림 9조각! 두 칸씩 눌러서 자리 바꿔 맞추기. 적게 바꿀수록 보상 UP", cost: 10 },
  { k: "quiz",    n: "동물 상식 OX",  i: "⭕", d: "하루 3문제 · 맞힐 때마다 씨앗 2개", cost: 0, daily: true },
  { k: "explore", n: "탐험 보내기",   i: "🎒", d: "30분~3시간 보내두면 씨앗이랑 가끔 아이템을 물어와 (일할 때 추천)", cost: 0 },
  { k: "chest",   n: "보물 상자 고르기", i: "🎁", d: "상자 3개 중 하나! 씨앗·경험치·가끔 아이템 (꽝도 있어)", cost: 0 },
  { k: "cal",     n: "출석 달력",      i: "📅", d: "하루 1번 그날 칸에 도장 쾅! 날마다 선물이 달라 (12월엔 크리스마스 한정 선물)", cost: 0 }
];
let gameCleanup = null;
const gx = n => Math.round(n * (tr().game || 1));          // 운동광 보너스
let rwSrc = "game";  // v30: 씨앗 통계 출처
let paid2 = false;   // v28: 이번 판 기운을 둘째가 냈는지
function reward(seeds, xp, title, lines, badgeWhy) {
  if (rwSrc === "game" && thOn("game") && seeds > 0) { seeds *= 2; lines = (lines || "") + `<p class="thLine">🎮 놀이 데이라 씨앗 2배!</p>`; }   // v57-9
  if (paid2) { seeds = HALF2(seeds); xp = HALF2(xp); lines = (lines || "") + `<p class="half2">🐹 ${esc(S.name)}${ig(S.name)} 둘째라 보상 50%</p>`; paid2 = false; }
  addSeeds(seeds, rwSrc); rwSrc = "game"; gain(xp); mission("game");
  if (badgeWhy) lines = (lines || "") + giveBadge(badgeWhy);
  addLog(`🎮 ${title} · 🌻+${seeds} XP+${xp}`);
  render(); save(true);
  return `<div class="gResult"><h4>${title}</h4>${lines || ""}<p>🌻 씨앗 +${seeds} · ⭐ 경험치 +${xp}</p>
    <div class="mrow">${lastGame && lastGame !== "quiz" ? `<button class="go" id="gRetry">🔁 다시 하기</button>` : ""}<button class="ghost" id="gAgain">🎮 다른 게임</button><button class="ghost" id="gClose">나가기</button></div></div>`;
}
/* v36: 연속으로 할 땐 🔁 다시 하기 (시작 확인 없이 바로) · 아니면 나가기 */
let lastGame = null;
function bindResult() {
  if ($("gAgain")) $("gAgain").onclick = openGames;
  if ($("gClose")) $("gClose").onclick = closeModal;
  if ($("gRetry")) $("gRetry").onclick = () => { const k = lastGame; gameOk = k; startGameK(k); gameOk = null; };
}
function payEnergy(g) {
  if (S.sleeping) { toast("자고 있어서 못 놀아 💤"); return false; }
  if (S.sick) { toast("🤒 감기 걸려서 못 놀아… 도시 🏥 동물병원에 데려가 줘"); return false; }
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return false; }
  if (S.energy < g.cost) { toast(`기운이 ${g.cost} 필요해… 재우고 오자 🌙`); return false; }
  S.energy = clamp(S.energy - g.cost); return true;
}
function gameTag(g, qDone) {
  if (g.k === "quiz") return qDone ? "오늘은 완료! 내일 또 와" : "무료 · 하루 1번";
  if (g.k === "explore") return S.explore ? "탐험 중…" : "기운 30 필요";
  if (g.k === "chest") return chestLeft() > 0 ? `무료 · 오늘 ${chestLeft()}/${CHEST_MAX}번 남음` : "오늘은 다 열었어!";
  if (g.k === "fish") return `기운 ${FISH_COST} / 1번 · 도감 ${Object.keys(S.fish || {}).length}/${FISH.length} · ${rodOf().i}`;
  if (g.k === "cal") return calDone() ? "오늘 도장 찍었어! 내일 또" : "🔴 오늘 도장 아직 · 무료";
  return g.cost ? `기운 ${g.cost}` : "무료";
}
function openGames() {
  if (menuBack === backToGames) menuBack = gamesParent;   // v57-21: 결과 창 "🎮 다른 게임"으로 목록에 오면 ‹·✕가 목록 → 목록으로 무한 반복되던 것 (뒤로가기 안 되던 원인)
  const qDone = S.quizDay === today();
  openModal("🎮 미니게임", `${thTag("game")}${isSecond() ? `<p class="half2">🐹 지금은 둘째 ${esc(S.name)}${ig(S.name)} 노는 중 · 기운 쓰는 게임·낚시 보상은 50%야 (첫째로 바꾸면 100%)</p>` : ""}
    <div class="gList">${GAMES.filter(g => g.k !== "cal").map(g => `<button class="gCard" data-g="${g.k}" ${(g.k === "quiz" && qDone) || (g.k === "chest" && chestLeft() <= 0) ? "disabled" : ""}>
      <span class="gi">${g.i}</span><span><b>${g.n}</b><small>${g.d}</small>
      <em>${gameTag(g, qDone)}</em></span></button>`).join("")}</div>`);
  $("mBody").querySelectorAll("[data-g]").forEach(b => b.onclick = () => {   // v56-25: 게임(시작 창 · 게임 중)에서 ‹·✕ 누르면 미니게임 목록으로
    gamesParent = menuBack; startGameK(b.dataset.g); if (!$("modal").hidden && !$("mBody").querySelector(".gList")) menuBack = backToGames;
  });
}
let gamesParent = null;
const backToGames = () => { openGames(); menuBack = gamesParent; };
let gameOk = null;   // v36: 실수로 눌러도 바로 시작 안 하게 (시작 확인)
function startGameK(k) {
  const g = GAMES.find(x => x.k === k), onList = !!$("mBody").querySelector(".gList") && !$("modal").hidden; paid2 = false;
  if (g && g.cost > 0 && k !== "fish" && gameOk !== k) {
    const can = !S.sleeping && !S.sick && S.energy >= g.cost;
    const inner = `<div class="gStart"><div class="gsIco">${g.i}</div>${onList ? `<h4 class="gsTitle">${g.n}</h4>` : ""}<p>${esc(g.d)}</p>
      <p class="gsCost">⚡ 기운 <b>-${g.cost}</b> · 지금 기운 <b class="${can ? "" : "lo"}">${Math.floor(S.energy)}</b>${isSecond() ? " · 🐹 둘째라 보상 50%" : ""}</p>
      <div class="mrow"><button class="ghost" id="gsBack">${onList ? "닫기" : "← 다른 게임"}</button>${GAME_HOW[k] ? gdBtn("g_" + k) : ""}<button class="go big" id="gsGo" ${can ? "" : "disabled"}>▶ 시작하기</button></div></div>`;
    // v56-26: 미니게임 목록 위에 작은 카드로 (목록은 그대로 뒤에 고정 → 창이 왔다갔다 안 보이게)
    if (onList) { $("gsOv")?.remove(); $("mBody").insertAdjacentHTML("beforeend", `<div class="gsOv" id="gsOv"><div class="gsCard">${inner}</div></div>`); $("gsOv").onclick = e => { if (e.target.id === "gsOv") $("gsOv").remove(); }; }
    else openModal(`${g.i} ${g.n}`, inner);
    if (GAME_HOW[k]) guideOnce("g_" + k);
    $("gsBack").onclick = () => onList ? $("gsOv")?.remove() : backToGames();
    $("gsGo").onclick = () => { gameOk = k; startGameK(k); gameOk = null; if (onList && !$("modal").hidden && !$("mBody").querySelector(".gList")) menuBack = backToGames; };
    setTimeout(() => $("gsGo")?.focus({ preventScroll: true }), 50);
    return;
  }
  if (["explore", "chest", "quiz"].includes(k)) guideOnce("g_" + k);   // v55-5 기운 안 드는 놀이도 처음 한 번
  if (k === "explore") { lastGame = null; return openExplore(); }
  if (k === "chest") return gChest();
  if (k === "cal") return openCal();
  if (k === "fish") { fishLoc = "pond"; return fishOnly ? fishAt(["fish", "dex"], "🎣 오락실 낚시터") : fishAt(["fish", "dex"], "🎣 연못 낚시터"); }   // v41: 어디서든 낚시터 / 그 지역 도감
  if (k !== "quiz" && !payEnergy(g)) return;
  paid2 = k !== "quiz" && isSecond();
  if (k === "quiz" && (S.sleeping || S.explore)) { toast(S.sleeping ? "자고 있어 💤" : "탐험 중이야 🎒"); return; }
  lastGame = k;
  render();
  ({ timing: gTiming, memory: gMemory, catch: gCatch, maze: gMaze, quiz: gQuiz, simon: gSimon, spot: gSpot, stack: gStack, cups: gCups, rps: gRps, count: gCount, puzzle: gPuzzle })[k]();
  $("mBody")?.classList.add("gPlay");   // v59-7: 전체 화면 게임은 가운데로 (아래만 텅 비지 않게)
}

/* 1) 쳇바퀴 타이밍 */
function gTiming() {
  const wheelOk = !sp(S.breed).terra && !sp(S.breed).noWheel;
  if (wheelOk) runWheel(0, true);
  let round = 0, total = 0, raf, t0 = performance.now(), stopped = false;
  const speed = [1.4, 1.9, 2.5];
  openModal("🎡 쳇바퀴 타이밍", `<p class="mnote">바늘이 <b style="color:#3fa58b">초록칸</b>에 왔을 때 멈춰! (클릭 또는 스페이스)</p>
    <div class="gauge"><span class="zOk"></span><span class="zGood"></span><span class="zPerfect"></span><i id="needle"></i></div>
    <div class="tRounds" id="tRounds">1 / 3판</div><p class="tMsg" id="tMsg">&nbsp;</p>
    <div class="mrow"><button class="go big" id="tStop">멈춰!</button></div>`);
  const step = now => {
    const p = (Math.sin((now - t0) / 1000 * speed[round] * Math.PI) + 1) / 2 * 100;
    $("needle").style.left = p + "%"; $("needle").dataset.p = p; raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  const stop = () => {
    if (stopped) return; stopped = true;
    cancelAnimationFrame(raf);
    const p = +$("needle").dataset.p, d = Math.abs(p - 50);
    const sc = d < 5 ? 3 : d < 13 ? 2 : d < 25 ? 1 : 0; total += sc;
    $("tMsg").textContent = ["아쉽다! 0점", "괜찮아! 1점", "좋아! 2점", "퍼펙트!! 3점 ✨"][sc];
    round++;
    if (round < 3) setTimeout(() => { $("tRounds").textContent = `${round + 1} / 3판`; stopped = false; t0 = performance.now(); raf = requestAnimationFrame(step); }, 900);
    else setTimeout(() => { if (wheelOk) stepOutWheel(); $("mBody").innerHTML = reward(total, gx(total * 2), `쳇바퀴 타이밍 ${total}/9점`, "", total >= 7 ? "타이밍 7점 이상" : null); bindResult(); }, 900);
  };
  $("tStop").onclick = stop;
  const key = e => { if (e.code === "Space") { e.preventDefault(); stop(); } };
  document.addEventListener("keydown", key);
  gameCleanup = () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", key); if ($("ham").classList.contains("running")) stepOutWheel(); };
}

/* 2) 짝 맞추기 */
function gMemory() {
  const faces = ["golden", "frog", "hedgehog", "sugar", "guinea", "panda"];
  const deck = [...faces, ...faces].map((f, i) => ({ f, i, r: Math.random() })).sort((a, b) => a.r - b.r);
  let open = [], matched = 0, moves = 0, lock = false;
  openModal("🃏 짝 맞추기", `<p class="mnote">같은 친구 2장을 찾아줘! <span id="mMoves">0번 뒤집음</span></p>
    <div class="cards">${deck.map((c, i) => `<button class="card" data-i="${i}" aria-label="카드 ${i + 1}"><span class="back">?</span><span class="face">${spr(c.f)}</span></button>`).join("")}</div>`);
  $("mBody").querySelectorAll(".card").forEach(b => b.onclick = () => {
    if (lock || b.classList.contains("up")) return;
    b.classList.add("up"); open.push(b);
    if (open.length < 2) return;
    moves++; $("mMoves").textContent = `${moves}번 뒤집음`;
    const [a, c] = open;
    if (deck[a.dataset.i].f === deck[c.dataset.i].f) {
      a.classList.add("ok"); c.classList.add("ok"); open = []; matched++;
      if (matched === 6) setTimeout(() => {
        const s = Math.max(3, Math.min(8, 14 - moves)); $("mBody").innerHTML = reward(s, gx(s * 2), `${moves}번 만에 성공!`, "", moves <= 9 ? "짝 맞추기 9번 이내" : null); bindResult();
      }, 500);
    } else { lock = true; setTimeout(() => { a.classList.remove("up"); c.classList.remove("up"); open = []; lock = false; }, 800); }
  });
}

/* 3) 씨앗 받기 */
function gCatch() {
  openModal("🌻 씨앗 받기", `<p class="mnote">← → 방향키 (또는 아래 버튼을 꾹 누르기). 돌멩이는 -2점!</p>
    <div class="catchBox" id="cBox"><div class="cPlayer" id="cP">${spr(S.breed)}</div></div>
    <div class="cHud"><span id="cScore">0점</span><span id="cTime">20.0초</span></div>
    <div class="mrow"><button class="ghost big" id="cL">◀</button><button class="ghost big" id="cR">▶</button></div>`);
  const box = $("cBox"), P = $("cP");
  let x = 50, dir = 0, score = 0, items = [], last = performance.now(), spawn = 0, end = last + 20000, raf, over = false;
  const loop = now => {
    const dt = Math.min(50, now - last) / 1000; last = now;
    x = Math.max(6, Math.min(94, x + dir * 55 * dt)); P.style.left = x + "%";
    spawn -= dt;
    if (spawn <= 0) {
      spawn = .55 + Math.random() * .4;
      const rock = Math.random() < .22, el = document.createElement("span");
      el.className = "drop2"; el.textContent = rock ? "⚫" : "🌻";
      const it = { x: 5 + Math.random() * 90, y: -8, v: 26 + Math.random() * 16, rock, el }; box.appendChild(el); items.push(it);
    }
    for (const it of items) {
      it.y += it.v * dt; it.el.style.left = it.x + "%"; it.el.style.top = it.y + "%";
      const H = box.clientHeight || 260, pH = P.offsetHeight || 56, hA = 100 - (pH + 10) / H * 100, hB = 100 - 6 / H * 100;   // 판 높이가 달라도 받는 높이는 캐릭터에 맞게
      if (it.y > hA && it.y < hB && Math.abs(it.x - x) < 9) { score = Math.max(0, score + (it.rock ? -2 : 1)); it.hit = true; }
      if (it.y > 100) it.hit = true;
    }
    items = items.filter(it => { if (it.hit) it.el.remove(); return !it.hit; });
    $("cScore").textContent = `${score}점`;
    const left = Math.max(0, end - now); $("cTime").textContent = (left / 1000).toFixed(1) + "초";
    if (left <= 0) { finish(); return; }
    raf = requestAnimationFrame(loop);
  };
  const finish = () => {
    if (over) return; over = true; cleanup();
    const s = Math.min(10, Math.floor(score / 2)); $("mBody").innerHTML = reward(s, gx(Math.min(20, score)), `씨앗 ${score}개 받기 성공!`, "", score >= 18 ? "씨앗 18개 이상" : null); bindResult();
  };
  const kd = e => { if (e.key === "ArrowLeft" || e.key === "a") { dir = -1; e.preventDefault(); } if (e.key === "ArrowRight" || e.key === "d") { dir = 1; e.preventDefault(); } };
  const ku = e => { if ((e.key === "ArrowLeft" || e.key === "a") && dir < 0) dir = 0; if ((e.key === "ArrowRight" || e.key === "d") && dir > 0) dir = 0; };
  const hold = (b, d) => { b.onpointerdown = () => dir = d; b.onpointerup = b.onpointerleave = () => dir = 0; };
  hold($("cL"), -1); hold($("cR"), 1);
  document.addEventListener("keydown", kd); document.addEventListener("keyup", ku);
  const cleanup = () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", kd); document.removeEventListener("keyup", ku); };
  gameCleanup = cleanup;
  raf = requestAnimationFrame(loop);
}

/* 4) 미로 탈출 */
function gMaze() {
  const N = 8, W2 = N * 2 + 1, m = Array.from({ length: W2 }, () => Array(W2).fill(1));
  const stack = [[0, 0]], seen = new Set(["0,0"]); m[1][1] = 0;
  while (stack.length) {                                  // DFS로 미로 만들기
    const [cx, cy] = stack[stack.length - 1];
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => [cx + dx, cy + dy, dx, dy]).filter(([x, y]) => x >= 0 && y >= 0 && x < N && y < N && !seen.has(x + "," + y));
    if (!nb.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = nb[Math.floor(Math.random() * nb.length)];
    m[cy * 2 + 1 + dy][cx * 2 + 1 + dx] = 0; m[ny * 2 + 1][nx * 2 + 1] = 0; seen.add(nx + "," + ny); stack.push([nx, ny]);
  }
  let px = 1, py = 1, steps = 0; const t0 = Date.now(), gxp = W2 - 2;
  openModal("🧀 미로 탈출", `<p class="mnote">방향키 또는 WASD로 이동! 오른쪽 아래 간식까지 가면 성공</p>
    <div class="maze" id="maze" style="grid-template-columns:repeat(${W2},1fr)">${m.map((row, y) => row.map((c, x) => `<i class="${c ? "w" : ""}"></i>`).join("")).join("")}
      <span class="mzP" id="mzP">${spr(S.breed)}</span><span class="mzG" style="left:${gxp / W2 * 100}%;top:${gxp / W2 * 100}%;width:${100 / W2}%">${sp(S.breed).food || "🌻"}</span></div>
    <div class="mrow pad"><button class="ghost" data-d="0,-1">▲</button><button class="ghost" data-d="-1,0">◀</button><button class="ghost" data-d="0,1">▼</button><button class="ghost" data-d="1,0">▶</button></div>`);
  const P = $("mzP"); P.style.width = 100 / W2 + "%";
  const place = () => { P.style.left = px / W2 * 100 + "%"; P.style.top = py / W2 * 100 + "%"; };
  place();
  const go = (dx, dy) => {
    if (m[py + dy]?.[px + dx] !== 0) return;
    px += dx; py += dy; steps++; place();
    if (px === gxp && py === gxp) {
      cleanup(); const sec = Math.round((Date.now() - t0) / 1000), s = sec <= 25 ? 9 : 6;
      setTimeout(() => { $("mBody").innerHTML = reward(s, gx(10), `${sec}초 만에 탈출!`, sec <= 25 ? "<p>⚡ 25초 안에 탈출 보너스!</p>" : "", sec <= 20 ? "미로 20초 이내" : null); bindResult(); }, 300);
    }
  };
  const kd = e => {
    const k = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] }[e.key];
    if (k) { e.preventDefault(); go(...k); }
  };
  $("mBody").querySelectorAll("[data-d]").forEach(b => b.onclick = () => go(...b.dataset.d.split(",").map(Number)));
  document.addEventListener("keydown", kd);
  const cleanup = () => document.removeEventListener("keydown", kd);
  gameCleanup = cleanup;
}

/* 5) 동물 상식 OX */
const QUIZ = [
  ["햄스터는 주로 밤에 활발한 야행성 동물이다.", true, "햄스터는 해 질 녘부터 밤에 제일 활발해."],
  ["햄스터의 앞니는 평생 계속 자란다.", true, "그래서 갉아먹을 나무나 간식이 필요해."],
  ["햄스터는 볼주머니에 먹이를 저장할 수 있다.", true, "볼주머니가 어깨까지 늘어나기도 해!"],
  ["골든 햄스터는 여러 마리를 한 케이지에서 키우는 게 좋다.", false, "골든 햄스터는 영역 다툼이 심해서 혼자 키워야 해."],
  ["햄스터에게 초콜릿을 줘도 괜찮다.", false, "초콜릿은 작은 동물에게 위험해."],
  ["기니피그는 몸속에서 비타민 C를 스스로 만들지 못한다.", true, "그래서 채소나 사료로 꼭 챙겨줘야 해."],
  ["기니피그는 쳇바퀴를 아주 좋아한다.", false, "기니피그는 몸 구조상 쳇바퀴가 위험할 수 있어."],
  ["기니피그는 기분이 좋으면 ‘꾸잉꾸잉’ 소리를 낸다.", true, "신나면 팝콘처럼 폴짝 뛰기도 해."],
  ["고슴도치는 겁을 먹으면 몸을 공처럼 말아 가시를 세운다.", true, "가시는 약 5천 개 정도야."],
  ["고슴도치의 가시는 고슴도치가 원할 때 발사할 수 있다.", false, "가시를 쏘는 건 호저 이야기도 아니고 오해야!"],
  ["날다람쥐는 날개로 새처럼 날갯짓을 하며 난다.", false, "날개 대신 옆구리 막을 펴고 활공해."],
  ["날다람쥐는 주로 밤에 활동한다.", true, "큰 눈은 어두운 곳에서 잘 보기 위한 거야."],
  ["청개구리는 피부로도 숨을 쉴 수 있다.", true, "그래서 피부가 늘 촉촉해야 해."],
  ["개구리는 물을 입으로만 마신다.", false, "개구리는 주로 피부로 물을 흡수해."],
  ["햄스터는 쳇바퀴로 하룻밤에 수 킬로미터를 달리기도 한다.", true, "야생에서도 밤새 먹이를 찾아 멀리 돌아다녀."],
  ["햄스터 목욕은 물로 자주 씻기는 게 좋다.", false, "물 목욕은 스트레스! 모래 목욕을 해줘."],
  ["햄스터의 시력은 아주 좋다.", false, "시력은 약한 편이고 냄새와 소리로 주변을 알아."],
  ["기니피그의 이빨도 평생 자란다.", true, "건초를 많이 먹으면 자연스럽게 갈려."]
];
function gQuiz() {
  const qs = [...QUIZ].sort(() => Math.random() - .5).slice(0, 3);
  let i = 0, right = 0;
  const show = () => {
    const [q] = qs[i];
    $("mBody").innerHTML = `<p class="mnote">${i + 1} / 3</p><div class="qBox">${esc(q)}</div>
      <div class="qBtns"><button class="qO" data-a="1">⭕</button><button class="qX" data-a="0">❌</button></div><p class="tMsg" id="qMsg">&nbsp;</p>`;
    $("mBody").querySelectorAll("[data-a]").forEach(b => b.onclick = () => {
      const ok = (b.dataset.a === "1") === qs[i][1]; if (ok) right++;
      $("mBody").querySelectorAll("[data-a]").forEach(x => x.disabled = true);
      $("qMsg").textContent = (ok ? "정답! " : "땡! ") + qs[i][2];
      setTimeout(() => {
        i++;
        if (i < 3) show();
        else { S.quizDay = today(); mission("quiz"); $("mBody").innerHTML = reward(right * 2, gx(right * 3), `${right}/3 정답!`, "", right === 3 ? "OX 퀴즈 만점" : null); bindResult(); }
      }, 1800);
    });
  };
  openModal("⭕ 동물 상식 OX", ""); show();
}

/* 6) 탐험 보내기 */
const EXPLORES = [{ m: 30, n: "30분", s: 8, x: 10 }, { m: 60, n: "1시간", s: 15, x: 20 }, { m: 180, n: "3시간", s: 40, x: 50 }, { m: 240, n: "4시간 눈꽃 산", s: 60, x: 75, lv: 12 }];
function openExplore() {
  if (S.explore) {
    const e = EXPLORES[S.explore.i] || EXPLORES[0], total = e.m * 60000;
    const start = S.explore.start || (S.explore.until - total);                  // 예전 기록엔 start 가 없어서 계산
    const left = Math.max(0, S.explore.until - Date.now()), ratio = Math.min(1, Math.max(0, (Date.now() - start) / total));
    const ps = Math.floor(e.s * ratio), px = Math.floor(e.x * ratio);
    openModal("🎒 탐험 중", `<p class="mnote">${esc(S.name)}가 ${e.n} 탐험 중이야! 돌아오면 알려줄게.</p>
      <div class="qBox">남은 시간 ${fmtLeft(left)} <small class="small">(${Math.round(ratio * 100)}% 진행)</small></div>
      <div class="exBar"><i style="width:${ratio * 100}%"></i></div>
      <p class="mnote" style="margin-top:10px">지금 불러오면 탐험한 만큼만 받아: <b>🌻 ${ps} · ⭐ ${px}</b><br><small>중간에 오면 아이템 발견·뱃지는 없어</small></p>
      <div class="mrow"><button class="go" id="exRecall">🏠 지금 불러오기</button><button class="ghost" id="exKeep">계속 탐험하기</button></div>`);
    $("exKeep").onclick = closeModal;
    $("exRecall").onclick = () => {
      if (!S.explore) { closeModal(); return; }
      const r2 = Math.min(1, Math.max(0, (Date.now() - start) / total));
      const s2 = Math.floor(e.s * r2), x2 = Math.floor(e.x * r2);
      S.explore = null;
      $("awaySign").hidden = true; $("cage").classList.remove("away");
      addSeeds(s2, "explore"); gain(gx(x2));
      addLog(`🎒 ${e.n} 탐험 중간에 돌아왔어요 (${Math.round(r2 * 100)}%) 🌻+${s2} XP+${gx(x2)}`);
      render(); save(true);
      $("mBody").innerHTML = `<div class="gResult"><h4>🏠 ${esc(S.name)}가 돌아왔어!</h4><p>${Math.round(r2 * 100)}%만 탐험하고 왔어</p>
        <p>🌻 씨앗 +${s2} · ⭐ 경험치 +${gx(x2)}</p><div class="mrow"><button class="go" id="gClose2">닫기</button></div></div>`;
      $("gClose2").onclick = closeModal;
    };
    return;
  }
  openModal("🎒 탐험 보내기", `<p class="mnote">보내두고 일하다 오면 돼! 탐험 중엔 집이 비어서 다른 건 못 해. (기운 30 필요)</p>
    <div class="gList">${EXPLORES.map((e, i) => { const lock = e.lv && lvl(S.exp).l < e.lv;
      return `<button class="gCard" data-e="${i}" ${lock ? "disabled" : ""}><span class="gi">${["🌳", "⛰", "🏝", "🏔"][i]}</span><span><b>${e.n} 탐험</b><small>씨앗 ${e.s}개 + 경험치 ${e.x} · 가끔 아이템 발견!</small>${lock ? `<em>🔒 Lv.${e.lv} 보상으로 열려</em>` : e.lv ? `<em>✨ Lv.${e.lv} 해금 탐험지</em>` : ""}</span></button>`; }).join("")}</div>`);
  $("mBody").querySelectorAll("[data-e]").forEach(b => b.onclick = () => {
    if (S.sleeping) { toast("자는 중이야 💤"); return; }
    if (S.sick) { toast("🤒 감기 걸려서 못 놀아… 도시 🏥 동물병원에 데려가 줘"); return; }
    if (S.energy < 30) { toast("기운이 30 필요해 🌙"); return; }
    const e = EXPLORES[b.dataset.e];
    if (e.lv && lvl(S.exp).l < e.lv) { toast(`Lv.${e.lv}부터 갈 수 있어`); return; }
    S.energy = clamp(S.energy - 30); S.explore = { start: Date.now(), until: Date.now() + e.m * 60000, i: +b.dataset.e };
    addLog(`🎒 ${e.n} 탐험을 떠났어요`); mission("explore"); render(); save(true); closeModal(); toast(`🎒 다녀올게! (${e.n})`);
  });
}
const fmtLeft = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}시간 ${m}분` : `${m}분 ${s % 60}초`; };
function checkExplore() {
  if (!S?.explore) { $("awaySign").hidden = true; $("cage").classList.remove("away"); return; }
  const left = S.explore.until - Date.now();
  if (left > 0) { $("awaySign").hidden = false; $("awaySign").textContent = `🎒 탐험 중 · ${fmtLeft(left)}`; $("cage").classList.add("away"); return; }
  const e = EXPLORES[S.explore.i] || EXPLORES[0]; S.explore = null;
  $("awaySign").hidden = true; $("cage").classList.remove("away");
  let found = "";
  if (Math.random() < .35) {                             // 가끔 아이템 발견
    const L = lvl(S.exp).l;
    const pool = [...DECOS.filter(d => !d.ex && (!d.sp || mySpGroups().has(d.sp)) && d.lv <= L && !(S.owned || []).includes(d.k)).map(d => ({ kind: "furn", k: d.k, n: d.n })),
                  ...Object.entries(ACCS).filter(([k, a]) => !a.ex && a.lv <= L && !(S.accOwned || []).includes(k)).map(([k, a]) => ({ kind: "acc", k, n: a.n }))];
    const it = pool[Math.floor(Math.random() * pool.length)];
    if (it) {
      if (it.kind === "furn") S.owned = [...(S.owned || []), it.k]; else S.accOwned = [...(S.accOwned || []), it.k];
      found = `<p>✨ 길에서 <b>${it.n}</b>을(를) 주워왔어! (${it.kind === "furn" ? "🎨 꾸미기" : "🎀 옷장"}에서 확인)</p>`;
      addLog(`🎒 탐험에서 ${it.n} 발견!`);
    }
  }
  rwSrc = "explore";
  const html = reward(e.s, gx(e.x), `🎒 ${e.n} 탐험에서 돌아왔어!`, found, e.m >= 180 ? "3시간 탐험 완주" : null);
  if ($("modal").hidden) { openModal("🎒 탐험 완료", html); bindResult(); } else toast(`🎒 탐험에서 돌아왔어! 🌻+${e.s}`);
}
$("aGame").addEventListener("click", () => S && openGames());
$("awaySign").addEventListener("click", () => S?.explore && openExplore());

/* =========================================================
   랭킹
   ========================================================= */
let rows = [], rf = "all", rankSel = null, rm = "total";
/* v23 주간 랭킹: 월요일 0시 기준 주 */
const weekKey = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
const weekXp = d => d?.wk?.k === weekKey() ? (d.wk.xp || 0) : 0;
const weekLeft = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + 7); const ms = d - Date.now(), dd = Math.floor(ms / 864e5), hh = Math.floor(ms % 864e5 / 36e5); return dd ? `${dd}일 ${hh}시간` : `${hh}시간`; };
$("rankMode").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  rm = b.dataset.m;
  $("rankMode").querySelectorAll("button").forEach(x => x.setAttribute("aria-selected", x === b));
  if (rScope === "world") { topRows = topBy[rm] || []; loadTop(); } else drawRank();
  if (rScope !== "world" && rm === "like" && Date.now() - likeCountT > 60000) refreshLikeCounts();
});
$("rankTabs").addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  rf = b.dataset.f;
  $("rankTabs").querySelectorAll("button").forEach(x => x.setAttribute("aria-selected", x === b));
  drawRank();
});
/* v23 좋아요 수: 방 주인이 접속 안 해도 바로 보이게 서버에서 직접 셈 */
const likeCounts = {};
const likesOf = (id, d) => likeCounts[id] ?? d?.likes ?? 0;
let likeCountT = 0;
async function refreshLikeCounts(only) {
  if (!uid) return;
  const ids = only ? [only] : rows.map(r => r.id);
  await Promise.all(ids.map(async id => {
    try { likeCounts[id] = (await getCountFromServer(collection(db, "hamsters", id, "likes"))).data().count; } catch (e) { /* 규칙 게시 전이면 d.likes 로 */ }
  }));
  likeCountT = Date.now(); drawRank();
}
const rankScore = (d, id) => rm === "week" ? weekXp(d) : rm === "like" ? likesOf(id, d) : rm === "fish" ? bigScore(d) : (d.exp || 0);
function drawRank() {
  paintScope();
  const src = rScope === "world" ? topRows : rows;
  const list = src.map(r => r.id === uid && S ? { id: r.id, d: S } : r)
    .filter(r => !isBlocked(r.id))
    .filter(r => rf === "all" || sp(r.d.breed).cat === rf)
    .sort((a, b) => rankScore(b.d, b.id) - rankScore(a.d, a.id) || (b.d.exp || 0) - (a.d.exp || 0));
  $("rankDesc").textContent = rScope === "world" ? `🌍 전체 TOP 100 · ${rm === "week" ? `이번 주 경험치 · 초기화까지 ${weekLeft()}` : rm === "like" ? "❤️ 좋아요 많은 인기방" : rm === "fish" ? "🎣 이번 주 대어" : "레벨(누적 경험치)"} · 10분마다 새로고침` : rm === "week" ? `이번 주(월~일)에 모은 경험치 순서 · 초기화까지 ${weekLeft()}` : rm === "like" ? "친구들한테 받은 ❤️ 좋아요 순서. 친구 집에 놀러가서 눌러줘!" : rm === "fish" ? `이번 주에 낚은 가장 귀한 물고기 순서 🎣 · 초기화까지 ${weekLeft()}` : "👫 나랑 친구들 레벨 순위 · 친구는 ➕ 친구 추가 버튼으로";
  $("podium").innerHTML = list.length >= 3 ? list.slice(0, 3).map((r, i) =>
    `<div class="pd r${i + 1}"><span class="art">${sprA(r.d.breed, !!r.d.sleeping, r.d.acc)}</span><span class="nm">${esc(r.d.name)}</span><span class="ow">${esc(r.d.owner || "친구")}</span><span class="blk">${i + 1}</span></div>`).join("") : "";
  $("rankList").innerHTML = list.length ? list.map((r, i) => {
    const d = r.d, L = lvl(d.exp || 0), v = sp(d.breed);
    const me = r.id === uid, sel = !me && r.id === rankSel, vc = S ? vCount(r.id) : { pet: 0, gift: 0 }, done = vc.pet + vc.gift > 0;
    const onl = me || (d.seen && Date.now() - d.seen < 3 * 60000);
    return `<li class="${me ? "me" : "friend"}${sel ? " sel" : ""}${onl ? " isOn" : ""}" ${me ? "" : `data-id="${esc(r.id)}" tabindex="0" role="button" aria-expanded="${sel}"`}><span class="n">${i + 1}</span><span class="rkArt">${onl ? `<i class="onDot" title="접속 중"></i>` : ""}${sprA(d.breed, !!d.sleeping, d.acc)}${d.pet2 ? `<i class="rk2">${sprA(d.pet2.breed, !!d.pet2.sleeping, d.pet2.acc)}</i>` : ""}</span>
      <span><div class="nm">${titleChip(d.title)}${esc(d.name)}${d.pet2 ? ` & ${esc(d.pet2.name)}` : ""}${famKidsOf(d).length ? " " + famIco(famKidsOf(d).length) : ""}${me ? " (나)" : ""}${done ? ` <span class="vdone">🏠 오늘 💗${vc.pet} 🎁${vc.gift}</span>` : ""}</div><div class="ow"><span class="o1">${esc(d.owner || "친구")}네</span><span class="o2"> · ${v.short || v.n}${d.trait ? " · #" + esc(d.trait) : ""}</span><span class="stl"> · ${me ? `<span class="onl">🟢 접속 중</span>` : seenText(d.seen) || "-"}</span></div></span>
      <span class="sc">${rm === "week" ? `${weekXp(d)} XP<small>이번 주 · Lv.${L.l}</small>` : rm === "like" ? `❤️ ${likesOf(r.id, d)}<small>Lv.${L.l}</small>` : rm === "fish" ? (bigScore(d) ? `<span class="rkFish">${fishArt(fishOf(d.bigFish.f))}</span>${fishOf(d.bigFish.f).n}<small>${fishOf(d.bigFish.f).r} · ${bigScore(d)}점</small>` : `-<small>이번 주 기록 없음</small>`) : `Lv.${L.l}<small>${Math.floor(d.exp || 0)} XP</small>`}</span>
      ${sel ? `<button class="visitBtn" data-visit="${esc(r.id)}">🏠 ${esc(d.owner || "친구")}네 놀러가기</button>` : ""}${sel && isDev() ? `<div class="rkDev"><button class="visitBtn devWho" data-who="${esc(r.id)}">🔎 누구인지</button><button class="visitBtn devWho" data-rkg="${esc(r.id)}">📬 선물·복원</button><button class="visitBtn devWho" data-rkr="${esc(r.id)}">🔄 백업 복원</button><button class="visitBtn devWho" data-rki="${esc(r.id)}">💌 내 초대로 인정</button></div>` : ""}</li>`;
  }).join("") : `<li><span></span><span></span><span class="ow">${rScope === "world" ? "불러오는 중…" : "아직 친구가 없어 🥲 👫 친구 버튼에서 친구 코드로 추가해봐!"}</span><span></span></li>`;
}

/* =========================================================
   시작
   ========================================================= */
// v56 💾 저장 데이터 다이어트: 지난 하루치 기록 · 0마리 가방 칸 같은 안 쓰는 값 지우기 (접속할 때 한 번)
function trimSave() {
  if (!S) return; const td = today(), dk = dayKey();
  if (S.family?.kids?.length && !famKidsOf(S).length && !isDev()) S.family.kids = [];
  try { const em = auth.currentUser?.email; if (em && S.mail !== em) S.mail = em; } catch (e) { }   // v57-23: 로그인 이메일 (내 문서에만 · 운영자만 봄 · 공개 요약엔 안 들어감)   // v57-22: 조건 없이 생긴 아기 정리 (저장 규칙에 막히지 않게)
  for (const k of ["fishBag", "bugBag"]) if (S[k]) for (const [f, n] of Object.entries(S[k])) if (!n) delete S[k][f];
  if (S.cookDay && S.cookDay.d !== td) delete S.cookDay;
  for (const k of ["jobD", "bugD"]) if (S[k] && S[k].d !== dk) delete S[k];
  if (S.bankDay && S.bankDay.d !== td) delete S.bankDay;
  if (S.sp && S.sp.s !== spKey()) S.sp = { s: spKey(), st: 0, got: [] };
  if (S.fishCup && S.fishCup.k !== cupKey() && S.fishCup.k !== lastCupKey()) delete S.fishCup;
  if (S.bugCup && S.bugCup.k !== bugCupKey() && S.bugCup.k !== lastBugCupKey()) delete S.bugCup;
  try { const kb = JSON.stringify(S).length / 1024; if (kb > 300) console.warn("💾 저장 데이터가 커요", Math.round(kb) + "KB"); } catch (e) { }
}
function startGame() {
  if (started) return; started = true;
  setTimeout(movedHint, 2500); paintDayBar();
  setTimeout(() => { if (!S || S.toyHint || !$("modal").hidden || S.sleeping) return; S.toyHint = 1; save();   // v57 🧸 장난감 누르기 한 번 알려주기
    ["wheel", "hay", "bottle"].forEach(id => { const e = $(id); if (e) { e.classList.add("tapMe"); setTimeout(() => e.classList.remove("tapMe"), 4200); } });
    toast("💡 쳇바퀴 · 건초 · 물병 · 장난감을 누르면 햄찌가 가서 놀아요!"); }, 7000);   // v56-18 예전 주소 아이콘으로 들어온 사람: 새 주소로 홈 화면 아이콘 다시 만들기 안내
  try { trimSave(); } catch (e) { console.error(e); }
  { const ps = S.seen || 0, born = acctBorn(S); backGap = ps && Date.now() - born > 3 * 864e5 ? Math.floor((Date.now() - ps) / 864e5) : 0; if (backGap >= 3) setTimeout(backCheck, 2500);
    if (lvl(S.exp).l >= 10 && !S.rvAsk && ((S.rvLater === 1 && S.rvLaterD !== dayKey()) || (S.rvLater == null && S.rvAsk == null && STORE_URL))) setTimeout(() => askReview(), 9000); }   // v51 💝 ⭐
  $("adopt").hidden = true; $("game").hidden = false; $("rank").hidden = false; $("askFoot").hidden = false;
  $("seeds").hidden = false; $("dayChip").hidden = false; if ($("coinChip")) $("coinChip").hidden = false;
  coinMigrate(); tutInit(); setTimeout(tutOldGift, 3500); setTimeout(() => { try { paintBell(); } catch (e) { } }, 4000);
  setTimeout(() => { if (S && !S.who) openWhoCard(); else bdayCheck(); }, 900);   // v57-24 🙋 자기소개 카드 · 🎂 생일
  try { if (new URLSearchParams(location.search).get("go") === "city") setTimeout(() => { if (!cityOn && $("modal").hidden) openCity(); }, 1800); } catch (e) { }   // v53 앱 아이콘 꾹 → 도시 가기
  try { initTabBar(); } catch (e) { console.error(e); }
  setTimeout(() => loadPolls(), 4000); setInterval(() => loadPolls(), 6e5);
  if (!S.agree && pendingAgree) S.agree = pendingAgree;    // v37 약관 동의 기록
  S.friends ??= []; setTimeout(initSocial, 600); setTimeout(listenOpc, 2500);   // v56-3 🏆 운영자 대회           // v38 친구 코드 · 친구 목록 · 채널
  S.owned ??= [...(S.deco || [])]; S.pos ??= {}; S.acc ??= {}; S.accOwned ??= []; S.cage ??= 1;   // v8 이전 데이터 호환
  S.badges ??= 0; S.themes ??= []; S.wall ??= "basic"; S.floor ??= "basic"; S.seen = Date.now(); ensureMissions();
  $("badgeChip").hidden = false;
  decay(); famDaily();
  if (S.lastDaily !== today()) {
    const y = new Date(); y.setDate(y.getDate() - 1);
    const yKey = y.getFullYear() + "-" + (y.getMonth() + 1) + "-" + y.getDate();
    S.streak = S.lastDaily === yKey ? (S.streak || 0) + 1 : 1;       // v22 연속 출석
    S.lastDaily = today(); addSeeds(10, "daily"); addCoins(DAILY_COIN, "daily");
    let extra = "", msg = `🌞 출석 ${S.streak}일 연속! 씨앗 +10 · 🪙 +${DAILY_COIN}`;
    const c = (S.streak - 1) % 7 + 1;                                  // 7일 주기
    if (c === 3) { addSeeds(20, "daily"); extra = " · 3일 연속 보너스 🌻+20"; }
    if (c === 7) { addSeeds(50, "daily"); addCoins(10, "daily"); S.badges = (S.badges || 0) + 1; extra = " · 7일 연속 보너스 🌻+50 🪙+10 🏅+1"; }
    addLog(`오늘도 출석! (연속 ${S.streak}일) 🌻+10 🪙+${DAILY_COIN}${extra}`);
    setTimeout(() => toast(msg + extra), 400);
  }
  grantLvRewards(true); render(); save(true); setTimeout(autoBackup, 4000); setInterval(autoBackup, 30 * 60 * 1000); drawRank(); listenVisits(); listenNotes(); listenMail(); listenLikes(); listenNotice(); listenEvents(); listenContests(); setTimeout(listenCoop, 3000); listenInvites(); paintMaint(); maybeShowChangelog(); setTimeout(maybeAutoCal, 2500);
  setTimeout(refreshLikeCounts, 3000); setInterval(() => rm === "like" && refreshLikeCounts(), 5 * 60 * 1000);
  setInterval(heartbeat, 60000);
  setInterval(() => drawRank(), 60000);
  setInterval(() => { decay(); famDaily(); render(); maybeAutoCal(); }, 30000);
  setInterval(() => S && checkExplore(), 1000);
  setInterval(() => save(), 300000);
}

/* =========================================================
   v7 친구 집 놀러가기
   ========================================================= */
$("rankList").addEventListener("click", async e => {
  const vb = e.target.closest("[data-visit]");
  const di = e.target.closest("[data-rki]");   // v59-5 🛠 운영자: 링크가 안 먹은 초대를 "내가 초대한 친구"로 인정 (Lv.5 넘었으면 바로 보상)
  if (di && isDev()) {
    const id = di.dataset.rki, r = rows.find(x => x.id === id), d = r?.d || {}, lv = lvl(d.exp || 0).l;
    if (id === uid) { toast("나 자신은 안 돼"); return; }
    if (lv < INV_LV) { toast(`${d.owner || "친구"}네는 아직 Lv.${lv} · Lv.${INV_LV} 되면 다시 눌러줘`); return; }
    if (!confirm(`${d.owner || "?"}네 ${d.name || ""}를 내가 초대한 친구로 인정할까? (Lv.${INV_LV} 보상 바로)`)) return;
    try {
      await setDoc(doc(db, "invites", id), { inviter: uid, invitee: id, owner: String(d.owner || "").slice(0, 10), name: String(d.name || "").slice(0, 10), stage: "lv5", claimed: false, t: Date.now(), lv5At: Date.now() });
      toast("💌 초대 인정! 이벤트 창에서 보상이 들어와"); setTimeout(() => { try { listenInvites?.(); } catch (e) { } }, 500);
    } catch (e2) { console.error(e2); toast(e2.code === "permission-denied" ? "규칙이 아직 안 바뀌었어 · firestore 규칙 게시해줘" : "실패… 이미 다른 사람 초대로 연결됐을 수 있어"); }
    return;
  }
  const dg = e.target.closest("[data-rkg], [data-rkr]");   // v58-60 🛠 운영자: 랭킹에서 바로 선물 · 백업 복원 (‹ 누르면 랭킹으로)
  if (dg && isDev()) {
    const fromRank = !$("modal").hidden && $("mTitle").textContent.startsWith("🏆"), id = dg.dataset.rkg || dg.dataset.rkr;
    await (dg.dataset.rkg ? openGiftSend({ to: id }) : openRestore(id));
    if (fromRank && !$("modal").hidden) menuBack = () => parkIn("🏆 랭킹", [$("rank")], true);
    return;
  }
  if (vb) {
    const fromRank = !$("modal").hidden && $("mTitle").textContent.startsWith("🏆");   // v58-36: 랭킹 창에서 간 친구 집 → ‹·✕ 누르면 랭킹으로
    openVisit(vb.dataset.visit);
    if (fromRank && !$("modal").hidden) menuBack = () => parkIn("🏆 랭킹", [$("rank")], true);
    return;
  }
  const li = e.target.closest("li[data-id]"); if (!li) return;
  rankSel = rankSel === li.dataset.id ? null : li.dataset.id; drawRank();
});
$("rankList").addEventListener("keydown", e => {
  const li = e.target.closest("li[data-id]");
  if (li && e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); li.click(); }
});

const friendOf = id => rows.find(r => r.id === id)?.d || topRows.find(r => r.id === id)?.d;   // v42: 전체 TOP 100에서도 놀러가기
function sceneHTML(d) {                                // 친구네 케이지 (구경용)
  const v = sp(d.breed), L = lvl(d.exp || 0).l, on = new Set(d.deco || []), night = document.body.classList.contains("night");
  const lay = layer => `<div class="dlay dl-${layer}">${DECOS.filter(x => x.layer === layer && on.has(x.k)).map(x => { const p = posOf(x, d.pos);
    return `<div class="dk${LAMPS.includes(x.k) && d.light !== false ? " lampOn" : ""}" data-l="${layer}" data-y="${p.y}" style="left:${p.x}%;top:${p.y}%;width:${x.w}%;${COLORABLE.includes(x.k) && decoColOf(d, x.k) ? `filter:${colFilterK(x.k, decoColOf(d, x.k))}` : ""}">${decoHTML(x.k, d)}</div>`; }).join("")}</div>`;
  const lit = d.light !== false && (d.deco || []).some(k => LAMPS.includes(k)), nightC = isNight() && !d.sleeping ? (lit ? " lampLit" : " nightDim") : "";   // v40: 친구 방도 밤 조명
  const lx = Math.max(0, Math.min(LOFT_MAX, d.pos?.loft?.x ?? 0));
  const dirt = (d.clean ?? 100) < 60 ? ((60 - d.clean) / 60).toFixed(2) : 0;
  const cg = d.cage || 1;
  // v31: 둘 다 있으면 둘 다 보여줌 · 자거나 탐험 간 아이는 빠지고 · 친구가 지금 접속해서 노는 중이면 그 아이(주인이랑 노는 중)는 빠짐
  const now = Date.now(), p2 = d.pet2, exA = d.explore && d.explore.until > now, exB = p2?.explore && p2.explore.until > now;
  let showA = !d.sleeping && !exA; const showB = !!p2 && !p2.sleeping && !exB;
  const busyA = showA && showB && now - (d.seen || 0) < PLAZA_ON_MS; if (busyA) showA = false;
  const allSleep = d.sleeping && (!p2 || p2.sleeping);
  const notes = [busyA ? `🎮 ${esc(d.name)}는 주인이랑 노는 중` : d.sleeping ? `💤 ${p2 ? esc(d.name) + " " : ""}Z z z` : exA ? `🎒 ${p2 ? esc(d.name) + " " : ""}탐험 중` : "",
    p2 && p2.sleeping && showA ? `💤 ${esc(p2.name)} Z z z` : p2 && exB ? `🎒 ${esc(p2.name)} 탐험 중` : ""].filter(Boolean);
  const petBtn = (breed, acc, two) => `<button class="vham${two ? " vham2" : ""}" id="vHam" aria-label="쓰다듬기">${liveA(breed, acc)}<span class="shadow"></span></button>`;
  const petDiv = (breed, acc) => `<div class="vham vham2">${liveA(breed, acc)}<span class="shadow"></span></div>`;
  return `<div class="cage vcage${nightC}${allSleep ? " lightsOff" : ""}${themeCls(d)}${v.terra ? " terra" : ""}${v.noWheel ? " nowheel" : ""}${cg >= 2 ? " loftOn" : ""}${cg >= 2 && lx >= LOFT_MAX / 2 ? " loftR" : ""}${cg >= 3 ? " big" : ""}">
    ${lay("wall")}
    <div class="win">${prop("win", WX + "|" + (night ? 1 : 0))}</div>
    <div class="shelf"><span class="plant">${prop("plant")}</span><span class="frame">${sprA(d.breed, false, d.acc)}</span></div>
    <div class="obj loft" style="left:${lx}%">${prop("loft")}</div><div class="obj ladder" style="left:${loftLadder(lx)}%">${prop("ladder").replace("<svg", '<svg preserveAspectRatio="none"')}</div>
    <div class="floor"></div>${lay("mat")}${lay("floor")}
    ${v.terra ? `<div class="obj vp" style="${objPosCss(d.pos?.["@pond"])}">${prop("pond")}</div>` : `<div class="obj vh" style="${objPosCss(d.pos?.["@hay"])}">${prop("hay")}</div><div class="obj vt" style="${objPosCss(d.pos?.["@tunnel"])}">${prop("tunnel")}</div>`}
    ${!v.terra && !v.noWheel ? `<div class="obj vw" style="${objPosCss(d.pos?.["@wheel"])}"><span class="stand">${prop("stand")}</span><span class="rot">${prop("ring")}</span></div>` : ""}
    <div class="obj vho" style="${objPosCss(d.pos?.["@house"])}">${prop("house")}</div>
    <div class="obj vb${(d.hunger ?? 100) < 30 ? " empty" : ""}" style="${objPosCss(d.pos?.["@bowl"])}"><span class="food">${prop("food")}</span><span class="dish">${prop("dish")}</span></div>
    <div class="obj vbo" style="${objPosCss(d.pos?.["@bottle"])}">${prop("bottle")}</div>
    ${lay("front")}
    <div class="dirt" style="opacity:${dirt}"></div>
    <div class="lightsDim"><i class="nightGlow"></i></div>
    ${notes.length ? `<div class="vz${notes.length > 1 || p2 ? " vzS" : ""}">${notes.join("<br>")}</div>` : ""}
    ${showA ? petBtn(d.breed, d.acc) : ""}
    ${showB ? (showA ? petDiv(p2.breed, p2.acc) : petBtn(p2.breed, p2.acc)) : ""}
    ${famKidsOf(d).map((k, i) => `<div class="vkid" style="left:${18 + i * 22}%;width:calc(clamp(64px,10vw,96px) * ${KID_SCALE[kidStage(k)]})">${(sp(k.breed).base || k.breed) === "frog" && kidStage(k) === "baby" ? tadArt(k.rare) : liveA(k.breed, k.acc)}</div>`).join("")}
    <div class="plate">${esc(d.name)}${d.pet2 ? ` & ${esc(d.pet2.name)}` : ""} · Lv.${L}</div>
  </div>`;
}
/* v36 구경·미리보기 화면도 넓은 케이지면 내 방처럼 바닥 기준으로 가구 놓기 */
function fitScene(root) {
  const c = root?.querySelector(".vcage"); if (!c) return;
  const H = c.clientHeight; if (!H) return;
  const H0 = c.closest(".visitScene") ? Math.min(Math.min(380, Math.max(240, innerWidth * .4)), innerHeight * .52) : H;
  const big = c.classList.contains("big") && H > H0 + 2;
  c.querySelectorAll(".dk[data-l]").forEach(el => {
    const y = +el.dataset.y;
    if (!big || el.dataset.l === "wall") { el.style.top = y + "%"; el.style.bottom = ""; return; }
    el.style.top = "auto"; el.style.bottom = (100 - y - el.offsetHeight / H0 * 100) + "%";
  });
  const lo = c.querySelector(".loft"), la = c.querySelector(".ladder");
  if (lo && big) { const off = (H - H0) * .6; lo.style.top = `calc(36% + ${off}px)`; if (la) la.style.top = `calc(36% + 10px + ${off}px)`; }
}
let visitId = null, busyVisit = false, visitFromPlaza = false;
/* v13: 친구 1명당 하루에 쓰다듬기 3번 + 선물 3번 */
const VMAX = 3;
function vCount(id) {
  const v = S?.visited?.[id];
  if (!v || typeof v !== "object" || v.day !== today()) return { pet: 0, gift: 0 };   // 예전 기록(문자열)은 새로 시작
  return { pet: v.pet || 0, gift: v.gift || 0 };
}
function paintVisitBtns(id, d) {
  const c = vCount(id), pl = VMAX - c.pet, gl = VMAX - c.gift;
  $("vPet").disabled = pl <= 0 || !!d.sleeping;
  $("vGift").disabled = gl <= 0;
  $("vPet").innerHTML = `🤍 쓰다듬기 <em class="vLeft">${pl}/${VMAX}</em><small>${d.sleeping ? "자는 중이라 쓰다듬기는 못 해" : "친구 아이 행복 +10 · 내 씨앗 +5"}</small>`;
  $("vGift").innerHTML = `🎁 간식 선물 <em class="vLeft">${gl}/${VMAX}</em><small>내 씨앗 3개 → 배부름 +20 · 행복 +5 · 내 씨앗 +8</small>`;
  if (pl <= 0 && gl <= 0) $("vNote").textContent = "오늘은 쓰다듬기·선물 다 했어! 내일 또 와줘 🌙";
}
function openVisit(id, fromPlaza = false) {
  const d = friendOf(id); if (!d || !S) return;
  if (id !== uid && d.roomOpen === "friends" && !isFriend(id)) {   // v42: 친구만 구경할 수 있는 방
    openModal(`🔒 ${d.owner || "친구"}네 집`, `<div class="lockRoom"><div class="lrIco">🔒</div><p><b>${esc(d.owner || "친구")}네</b> 방은 친구만 구경할 수 있어.</p>
      <div class="mrow">${freqOut.some(r => r.to === id) ? `<button class="ghost" disabled>⏳ 친구 신청함</button>` : `<button class="go" id="lrFr">👫 친구 신청</button>`}<button class="ghost" id="lrNo">닫기</button></div></div>`);
    $("lrNo").onclick = closeModal;
    if ($("lrFr")) $("lrFr").onclick = async () => { const b = $("lrFr"); b.disabled = true; b.textContent = "⏳ 보내는 중…"; const ok = await sendFriendReqTo(id, d); b.textContent = ok ? "⏳ 친구 신청함" : "👫 친구 신청"; if (!ok) b.disabled = false; };
    return;
  }
  if (id !== uid) lookVisit(id);                        // v42: 구경만 해도 방명록에 '👀 구경' (하루 1번)
  visitId = id; visitFromPlaza = fromPlaza;
  const v = sp(d.breed);
  openModal(`🏠 ${d.owner || "친구"}네 집`, `
    <div class="visitScene">${sceneHTML(d)}</div>
    <div class="vInfo">
      <div><b>${esc(d.name)}</b> · ${v.n} · Lv.${lvl(d.exp || 0).l}${d.trait ? ` · #${esc(d.trait)}` : ""}</div>
      <div class="small">${d.sleeping ? "지금은 집에서 자고 있어. 조용히 선물만 두고 갈 수도 있어." : "친구를 눌러도 쓰다듬을 수 있어."}</div>
    </div>
    <div class="vActs">
      <button id="vPet"></button>
      <button id="vGift"></button>
    </div>
    <div class="vWaterRow" id="vWaterBox">${waterBtnHTML(id, d)}</div>
    <div class="likeRow"><button id="vLike" class="likeBtn"></button><span id="likeCnt"></span></div>
    <p class="vNote" id="vNote">친구 1명당 하루에 쓰다듬기 ${VMAX}번 + 선물 ${VMAX}번까지 할 수 있어!</p>
    <div class="vSafe"><span id="vFrBox">${frBtnHTML(id)}</span><button class="ghost" id="vRep">🚨 신고</button><button class="ghost" id="vBlk">🚫 차단</button></div>
    <section class="noteBox"><h4>📮 한마디 남기기 <small>하루 1개 · 오늘 남긴 건 다시 쓰면 고쳐져</small></h4>
      <div class="noteRow"><input id="vMsg" maxlength="30" placeholder="예) ${esc(d.name)}야 귀여워! 또 놀러올게"><button class="go" id="vSend">남기기</button></div>
      <h4 class="nSub">✍️ 내가 남긴 한마디</h4><div id="myNotes"></div>
      <h4 class="nSub">📒 ${esc(d.name)}네 방명록 <small>친구들이 남긴 한마디</small></h4><div id="hostNotes"></div></section>`);
  $("vWaterBox").onclick = e => { if (e.target.closest("#vWater")) waterFriend(id); };   // v44 💧
  $("vSend").onclick = () => sendNote(id);
  $("vMsg").addEventListener("keydown", e => { if (e.key === "Enter") sendNote(id); });
  drawMyNotes(id); drawHostNotes(id, d);
  paintVisitBtns(id, d); fitScene(document.querySelector(".visitScene"));
  const bindFr = () => { if ($("vFr")) $("vFr").onclick = async () => { $("vFr").disabled = true; $("vFr").textContent = "⏳ 보내는 중…"; await sendFriendReqTo(id, d); if ($("vFrBox")) { $("vFrBox").innerHTML = frBtnHTML(id); bindFr(); } }; };
  bindFr();
  $("vRep").onclick = () => openUserMenu({ id, owner: d.owner, name: d.name, breed: d.breed, kind: "user" }, "report");
  $("vBlk").onclick = () => openUserMenu({ id, owner: d.owner, name: d.name, breed: d.breed, kind: "user" }, "block");
  paintLike(id, d);
  refreshLikeCounts(id).then(() => { if (visitId === id && $("vLike")) paintLike(id, d); });
  if (likedToday(id)) getDoc(doc(db, "hamsters", id, "likes", `${uid}_${dayKey()}`)).then(x => {   // 예전에 실패했는데 눌린 걸로 저장된 경우 되돌리기
    if (!x.exists()) { delete S.liked[id]; save(); if (visitId === id && $("vLike")) paintLike(id, d); }
  }).catch(() => { });
  $("vLike").onclick = () => sendLike(id);
  $("vPet").onclick = () => doVisit("pet");
  $("vGift").onclick = () => doVisit("gift");
  $("vHam")?.addEventListener("click", () => { if (!$("vPet").disabled) doVisit("pet"); else toast(`오늘 쓰다듬기 ${VMAX}번 다 했어 💗`); });
}
async function doVisit(type) {
  const id = visitId, d = friendOf(id); if (!d) return;
  const c = vCount(id), n = c[type] + 1;
  if (n > VMAX) return;
  if (type === "gift" && S.seeds < 3) { toast("씨앗이 3개 필요해!"); return; }
  if (busyVisit) return; busyVisit = true;
  $("vPet").disabled = $("vGift").disabled = true;
  const nd = new Date(), day = `${nd.getFullYear()}${String(nd.getMonth() + 1).padStart(2, "0")}${String(nd.getDate()).padStart(2, "0")}`;
  try {
    await setDoc(doc(db, "hamsters", id, "visits", `${uid}_${day}_${type}_${n}`), {
      from: uid, owner: S.owner, name: S.name, breed: S.breed, type, day, t: Date.now(), applied: false
    });
  } catch (e) {
    console.error(e);
    busyVisit = false;
    if (e.code === "permission-denied") {            // 다른 기기에서 이미 했거나, 규칙이 아직 예전 버전
      S.visited = { ...(S.visited || {}), [id]: { day: today(), ...c, [type]: n } }; save();
      $("vNote").textContent = "이번 건 이미 한 걸로 나와! (계속 이러면 Firestore 규칙을 새로 게시해줘)";
    } else $("vNote").textContent = "방문 실패… 잠시 후 다시 해줘";
    paintVisitBtns(id, d);
    return;
  }
  const reward = type === "gift" ? 8 : 5;
  if (type === "gift") addSeeds(-3, "gift");
  addSeeds(reward, "visit");
  const keep = Object.fromEntries(Object.entries(S.visited || {}).filter(([, v]) => v && v.day === today()));   // 지난 날 기록 정리
  S.visited = { ...keep, [id]: { day: today(), ...c, [type]: n } };
  busyVisit = false;
  addLog(type === "gift" ? `🎁 ${d.owner}네 ${d.name}에게 간식 선물! 🌻+${reward - 3}` : `🏠 ${d.owner}네 ${d.name}를 쓰다듬어 줬어요 🌻+${reward}`);
  mission("visit"); render(); save(true); drawRank();
  const host = document.querySelector(".visitScene .vcage");
  if (host) for (const t of type === "gift" ? ["🎁", sp(d.breed).food || "🌻", "💗"] : ["💗", "💗", "✨"]) {
    const e = document.createElement("div"); e.className = "fx"; e.textContent = t;
    e.style.left = (40 + Math.random() * 20) + "%"; e.style.top = "45%"; host.appendChild(e); setTimeout(() => e.remove(), 1100);
  }
  $("vNote").textContent = type === "gift" ? `${d.name}가 냠냠 맛있게 먹었어! 내 씨앗 +${reward - 3} (선물값 빼고)` : `${d.name}가 엄청 좋아해! 내 씨앗 +${reward}`;
  paintVisitBtns(id, d);
}

/* 내 집에 누가 놀러왔는지 받기 → 효과 적용 + 팝업 + 기록 */
let visitUnsub = null;
function listenVisits() {
  if (visitUnsub || !uid) return;
  visitUnsub = onSnapshot(query(collection(db, "hamsters", uid, "visits"), where("applied", "==", false)), async q => {
    const all = q.docs.map(x => ({ ref: x.ref, v: x.data() }));
    if (!all.length || !S) return;
    const fresh = all.filter(({ v }) => !isBlocked(v.from));
    if (!fresh.length) { for (const { ref: r } of all) updateDoc(r, { applied: true }).catch(console.error); return; }
    for (const { v } of fresh) {
      if (v.type === "gift") { S.hunger = clamp(S.hunger + 20); S.happy = clamp(S.happy + 5); }
      else if (v.type === "pet") S.happy = clamp(S.happy + 10);
      else if (v.type === "water") applyFriendWater();      // v44 💧 친구가 텃밭에 물
      addLog(v.type === "water" ? `💧 ${v.owner}네 ${v.name}가 텃밭에 물을 주고 갔어요` : v.type === "look" ? `👀 ${v.owner}네 ${v.name}가 우리 방을 구경하고 갔어요` : `🏠 ${v.owner}네 ${v.name}가 놀러와서 ${v.type === "gift" ? "간식을 선물했어요 🎁" : "쓰다듬어 줬어요 💗"}`);
      S.guestbook = [{ t: v.t, owner: v.owner, name: v.name, breed: v.breed, type: v.type, msg: v.msg || "", from: v.from }, ...(S.guestbook || [])].slice(0, 30);
    }
    render(); save(true);
    for (const { ref: r } of all) updateDoc(r, { applied: true }).catch(console.error);
    const html = `<p class="mnote">내가 없는 동안 친구들이 다녀갔어!</p><ul class="visitors">${fresh.map(({ v }) =>
      `<li><span class="art">${spr(v.breed)}</span><span><b>${esc(v.owner)}네 ${esc(v.name)}</b><br><small>${v.type === "gift" ? "🎁 간식 선물 · 배부름 +20 · 행복 +5" : v.type === "water" ? "💧 텃밭에 물 줬어" : v.type === "look" ? "👀 구경하고 갔어" : "💗 쓰다듬기 · 행복 +10"} · ${hhmm(v.t)}</small>${v.msg ? `<br><span class="gbMsg">“${esc(v.msg)}”</span>` : ""}</span></li>`).join("")}</ul>`;
    const onlyLook = fresh.every(({ v }) => v.type === "look");
    if ($("modal").hidden && !onlyLook) openModal("🏠 누가 놀러왔어!", html);
    else toast(onlyLook ? `👀 ${fresh[0].v.owner}네가 우리 방을 구경하고 갔어` : `🏠 ${fresh[0].v.owner}네 ${fresh[0].v.name}가 놀러왔어!`);
  }, e => console.error(e));
}

/* v42 👀 구경 기록: 친구 1명당 하루 1번 (visits/{내uid}_{날짜}_look_1) */
const lookDone = new Set();
function lookVisit(id) {
  const nd = new Date(), day = `${nd.getFullYear()}${String(nd.getMonth() + 1).padStart(2, "0")}${String(nd.getDate()).padStart(2, "0")}`, key = id + day;
  if (lookDone.has(key)) return; lookDone.add(key);
  setDoc(doc(db, "hamsters", id, "visits", `${uid}_${day}_look_1`), { from: uid, owner: S.owner, name: S.name, breed: S.breed, type: "look", day, t: Date.now(), applied: false }).catch(() => { });   // 이미 있으면 그냥 넘어가
}
/* v23 ❤️ 친구 방 좋아요: 친구 1명당 하루 1번 (likes/{내uid}_{날짜}) → 방 주인이 접속하면 S.likes 에 더해짐 */
const likedToday = id => S?.liked?.[id] === dayKey();
function paintLike(id, d) {
  const b = $("vLike"); if (!b) return;
  const on = likedToday(id);
  b.disabled = on; b.classList.toggle("on", on);
  b.innerHTML = on ? "❤️ 오늘 좋아요 눌렀어" : "🤍 이 방 좋아요";
  $("likeCnt").textContent = `받은 좋아요 ${likesOf(id, d)}개`;
}
async function sendLike(id) {
  const d = friendOf(id); if (!d || likedToday(id)) return;
  $("vLike").disabled = true;
  const day = dayKey(), ref2 = doc(db, "hamsters", id, "likes", `${uid}_${day}`);
  try {
    await setDoc(ref2, { from: uid, name: S.name, owner: S.owner || "", breed: S.breed, day, t: Date.now(), applied: false });
  } catch (e) {
    console.error(e);
    let already = false;
    if (e.code === "permission-denied") { try { already = (await getDoc(ref2)).exists(); } catch (_) { } }
    if (!already) {
      toast(e.code === "permission-denied" ? "좋아요 실패… Firestore 규칙을 새로 게시해줘!" : "좋아요 실패… 잠시 후 다시 해줘");
      $("vLike").disabled = false; return;
    }
  }
  S.liked = { ...Object.fromEntries(Object.entries(S.liked || {}).filter(([, v]) => v === day)), [id]: day };
  save(true);
  likeCounts[id] = likesOf(id, d) + 1; paintLike(id, d); drawRank();
  refreshLikeCounts(id);                                  // 서버 숫자로 다시 맞추기
  const host = document.querySelector(".visitScene .vcage");
  if (host) for (const t of ["❤️", "💕", "✨"]) { const e = document.createElement("div"); e.className = "fx"; e.textContent = t; e.style.left = 30 + Math.random() * 40 + "%"; e.style.top = 30 + Math.random() * 30 + "%"; host.appendChild(e); setTimeout(() => e.remove(), 1200); }
  toast(`❤️ ${d.owner || "친구"}네 방에 좋아요!`);
}
let likeUnsub = null;
function listenLikes() {
  if (likeUnsub || !uid) return;
  likeUnsub = onSnapshot(query(collection(db, "hamsters", uid, "likes"), where("applied", "==", false)), q => {
    const fresh = q.docs.map(x => ({ ref: x.ref, v: x.data() }));
    if (!fresh.length || !S) return;
    S.likes = (S.likes || 0) + fresh.length; delete likeCounts[uid]; refreshLikeCounts(uid);
    for (const { v } of fresh) addLog(`❤️ ${v.owner}네 ${v.name}가 우리 방에 좋아요를 눌렀어!`);
    render(); save(true); drawRank();
    for (const { ref: r } of fresh) updateDoc(r, { applied: true }).catch(console.error);
    toast(fresh.length > 1 ? `❤️ 우리 방 좋아요 +${fresh.length}!` : `❤️ ${fresh[0].v.owner}네가 우리 방에 좋아요!`);
    notify("❤️ 우리 방 좋아요!", fresh.length > 1 ? `친구 ${fresh.length}명이 좋아요를 눌렀어` : `${fresh[0].v.owner}네가 좋아요를 눌렀어`, "like");
  }, e => console.error(e));
}

/* =========================================================
   v9 ① 일일 미션 3개
   ========================================================= */
const MISSIONS = {
  feed:    { n: "밥 2번 주기",           goal: 2 },
  clean:   { n: "청소 1번 하기",         goal: 1 },
  pet:     { n: "쓰다듬기 5번",          goal: 5 },
  game:    { n: "미니게임 2판 하기",     goal: 2 },
  visit:   { n: "친구 집 1곳 놀러가기",  goal: 1 },
  note:    { n: "친구에게 한마디 남기기", goal: 1 },
  explore: { n: "탐험 1번 보내기",       goal: 1 },
  shop:    { n: "상점에서 1번 사기",     goal: 1 },
  quiz:    { n: "OX 퀴즈 풀기",          goal: 1 }
};
function ensureMissions() {
  if (S.mission?.day === today()) return;
  const keys = Object.keys(MISSIONS).sort(() => Math.random() - .5).slice(0, 3);
  S.mission = { day: today(), list: keys.map(k => ({ k, p: 0 })), claimed: false };
}
function mission(k, n = 1) {
  if (!S) return;
  try { tut(k, n); } catch (e) { }                       // v48 새내기 미션
  actEv(k, n);                                           // v44: 주민 의뢰 · 협동 목표도 같이
  ensureMissions();
  const m = S.mission.list.find(x => x.k === k); if (!m) return;
  const goal = MISSIONS[k].goal; if (m.p >= goal) return;
  m.p = Math.min(goal, m.p + n);
  if (m.p >= goal) { addSeeds(5, "mission"); addLog(`📋 미션 완료: ${MISSIONS[k].n} 🌻+5`); toast(`📋 미션 완료! ${MISSIONS[k].n} · 씨앗 +5`); }
  renderMissions();
}
function renderMissions() {
  if (!S) return;
  ensureMissions();
  const all = S.mission.list.every(m => m.p >= MISSIONS[m.k].goal);
  $("missions").innerHTML = `<h3>📋 오늘의 미션 <small>${S.mission.list.filter(m => m.p >= MISSIONS[m.k].goal).length}/3</small></h3>
    <ul>${S.mission.list.map(m => { const g = MISSIONS[m.k].goal, ok = m.p >= g;
      return `<li class="${ok ? "ok" : ""}"><span>${ok ? "✅" : "⬜"} ${MISSIONS[m.k].n}</span><span class="mp"><i style="width:${m.p / g * 100}%"></i></span><b>${m.p}/${g}</b></li>`; }).join("")}</ul>
    ${all ? (S.mission.claimed ? `<p class="mDone">오늘 미션 끝! 내일 또 만나 🌙</p>` : `<button class="go mClaim" id="mClaim"><b>🎁 미션 완료! 보너스 받기</b><small>🌻 씨앗 +15 · ⭐ 경험치 +20</small></button>`) : `<p class="mHint">미션 1개마다 🌻+5 · 3개 다 하면 보너스!</p>`}`;
  $("mClaim")?.addEventListener("click", () => {
    if (S.mission.claimed) return;
    S.mission.claimed = true; addSeeds(15, "mission"); gain(20); addLog("📋 오늘의 미션 올클리어! 🌻+15 XP+20");
    toast("🎉 미션 올클리어! 씨앗 +15 · 경험치 +20"); render(); save(true);
  });
}

/* =========================================================
   v9 ② 지금 접속 중 (1분마다 내 접속 시간 기록)
   ========================================================= */
let lastBeat = 0;
function heartbeat() {
  if (!S || document.visibilityState !== "visible" || maintLock) return;
  if (lowData && Date.now() - lastBeat < 3 * 60 * 1000 && !plazaOn && !cityOn) return;   // v35 저데이터: 3분마다 (광장·도시에선 평소대로)
  lastBeat = Date.now();
  S.seen = Date.now(); if (plazaOn) S.plaza = S.seen; if (cityOn) S.city = { t: S.seen, b: citySel }; save();
}
function seenText(t) {
  if (!t) return "";
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 3) return `<span class="onl">🟢 접속 중</span>`;
  if (m < 60) return `<span class="offl">${m}분 전</span>`;
  if (m < 1440) return `<span class="offl">${Math.floor(m / 60)}시간 전</span>`;
  return `<span class="offl">${Math.floor(m / 1440)}일 전</span>`;
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") heartbeat(); });

/* =========================================================
   v9 ③ 벽지 · 바닥 테마
   ========================================================= */
const WALLS = {
  basic:  { n: "기본 크림",   lv: 1, price: 0 },
  berry:  { n: "딸기우유",    lv: 2, price: 30 },
  mint:   { n: "민트 체크",   lv: 3, price: 35 },
  forest: { n: "숲속 나뭇잎", lv: 4, price: 40 },
  sky:    { n: "하늘 구름",   lv: 5, price: 45 },
  night:  { n: "밤하늘 별",   lv: 6, price: 60 },
  lemon:  { n: "레몬 줄무늬", lv: 2, price: 35 },
  lilac:  { n: "라벤더 땡땡이", lv: 4, price: 45 },
  sunset: { n: "노을 하늘",   lv: 7, price: 70 },
  // v32 인테리어 스타일
  gyaru:   { n: "핑크 호피",     lv: 4, price: 50, st: "gyaru" },
  cutie:   { n: "파스텔 하트",   lv: 2, price: 40, st: "cute" },
  simple:  { n: "화이트 라인",   lv: 2, price: 35, st: "simple" },
  natural: { n: "세이지 그린",   lv: 3, price: 40, st: "natural" },
  astro:   { n: "밤하늘 지도",   lv: 4, price: 50, st: "astro" },
  neon:    { n: "네온 그리드",   lv: 4, price: 50, st: "gamer" },
  stage:   { n: "방음 스펀지",   lv: 3, price: 45, st: "drummer" }
};
const FLOORS = {
  basic: { n: "기본 톱밥",   lv: 1, price: 0 },
  wood:  { n: "원목 마루",   lv: 2, price: 30 },
  grass: { n: "폭신 잔디",   lv: 3, price: 35 },
  tile:  { n: "체크 타일",   lv: 4, price: 40 },
  pink:  { n: "핑크 카펫",   lv: 5, price: 45 },
  sand:  { n: "바닷가 모래", lv: 3, price: 38 },
  stone: { n: "몽글 돌바닥", lv: 5, price: 50 },
  snow:  { n: "소복 눈밭",   lv: 7, price: 65 },
  // v32 인테리어 스타일
  fur:    { n: "복슬 퍼 러그",  lv: 4, price: 50, st: "gyaru" },
  candy:  { n: "캔디 스트라이프", lv: 2, price: 40, st: "cute" },
  oak:    { n: "밝은 오크 마루", lv: 2, price: 35, st: "simple" },
  rattan: { n: "라탄 매트",     lv: 3, price: 40, st: "natural" },
  navy:   { n: "별빛 카펫",     lv: 4, price: 45, st: "astro" },
  mat:    { n: "게이밍 매트",   lv: 4, price: 45, st: "gamer" },
  stage:  { n: "무대 나무 바닥", lv: 3, price: 40, st: "drummer" }
};
const themeCls = d => `${d.wall && d.wall !== "basic" ? " wl-" + d.wall : ""}${d.floor && d.floor !== "basic" ? " fl-" + d.floor : ""}`;
function applyTheme() {
  const c = $("cage");
  [...c.classList].filter(x => x.startsWith("wl-") || x.startsWith("fl-")).forEach(x => c.classList.remove(x));
  themeCls(S).trim().split(/\s+/).filter(Boolean).forEach(x => c.classList.add(x));
}
const swatch = (kind, k) => `<span class="sw ${kind === "wall" ? "swWall wl-" + k : "swFloor fl-" + k}"><i class="floor"></i></span>`;

/* =========================================================
   v9 ④ 한마디 남기기 (방문과 따로 · 친구 1명당 하루 1개, 같은 날 수정 가능)
   ========================================================= */
const dayKeyOf = t => { const d = new Date(t); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
const dayKey = () => dayKeyOf(Date.now());
async function loadMyNotes(id) {
  try {
    const q = await getDocs(query(collection(db, "hamsters", id, "notes"), where("from", "==", uid)));
    return q.docs.map(x => x.data()).sort((a, b) => b.t - a.t).slice(0, 5);
  } catch (e) { console.error(e); return null; }
}
async function drawMyNotes(id) {
  const box = $("myNotes"); if (!box) return;
  box.innerHTML = `<p class="small">불러오는 중…</p>`;
  const list = await loadMyNotes(id);
  if (!$("myNotes")) return;
  box.innerHTML = list === null ? `<p class="small">내 한마디를 못 불러왔어 (Firestore 규칙 확인)</p>`
    : list.length ? `<ul class="myNotes">${list.map(n => `<li><span class="gbMsg">“${esc(n.msg)}”</span><small>${new Date(n.t).getMonth() + 1}/${new Date(n.t).getDate()} ${hhmm(n.t)}${n.seen ? " · 읽음 ✓" : ""}</small></li>`).join("")}</ul>`
    : `<p class="small">아직 남긴 한마디가 없어.</p>`;
}
/* v57-14 📒 친구 집 방명록: 그 집에 다른 친구들이 남긴 한마디도 보여요 (집주인이 모두 · 친구만 · 나만 고르기) */
async function drawHostNotes(id, d) {
  const box = $("hostNotes"); if (!box) return;
  if ((d?.gbOpen || "off") === "off") { box.innerHTML = `<p class="small">🔒 ${esc(d.name)}네 방명록은 비공개예요</p>`; return; }
  box.innerHTML = `<p class="small">불러오는 중…</p>`;
  let list = null;
  try { const q = await getDocs(query(collection(db, "hamsters", id, "notes"), orderBy("t", "desc"), limit(30))); list = q.docs.map(x => x.data()).filter(n => n.msg && !isBlocked(n.from)); }
  catch (e) { console.warn("hostNotes", e); }
  if (!$("hostNotes")) return;
  box.innerHTML = list === null ? `<p class="small">🔒 ${esc(d.name)}네 방명록은 ${d?.gbOpen === "friends" ? "친구만 볼 수 있어요" : "지금 볼 수 없어요"}</p>`
    : list.length ? `<ul class="visitors hostNotes">${list.map(n => `<li><span class="art">${spr(n.breed || "golden")}</span><span><b>${esc(n.owner || "")}네 ${esc(n.name || "")}</b>${n.from === uid ? ` <em class="meTag">나</em>` : ""} <small>· ${new Date(n.t).getMonth() + 1}/${new Date(n.t).getDate()}</small><br><span class="gbMsg">“${esc(clean(n.msg))}”</span></span>${n.from !== uid ? `<button class="gbRep" data-hnf="${esc(n.from)}" data-hnt="${n.t}" aria-label="신고·차단">⋯</button>` : ""}</li>`).join("")}</ul>`
    : `<p class="small">아직 아무도 한마디를 안 남겼어 · 첫 번째로 남겨볼까?</p>`;
  box.querySelectorAll("[data-hnf]").forEach(b => b.onclick = () => { const n = list.find(x => x.from === b.dataset.hnf && String(x.t) === b.dataset.hnt) || {}; openUserMenu({ id: n.from, owner: n.owner, name: n.name, breed: n.breed, kind: "note", text: n.msg }); });
}
async function sendNote(id) {
  const d = friendOf(id), msg = ($("vMsg").value || "").trim().slice(0, 30);
  if (!msg) { toast("한마디를 적어줘!"); $("vMsg").focus(); return; }
  if (banned) { toast("⛔ 운영정책 위반으로 한마디가 제한되었어요. 이의 신청은 🏙 도시 → 📮 우체국 → 🙋 문의 게시판으로 해 주세요"); return; }
  if (hasBad(msg)) { toast("고운 말을 써줘 🙏"); return; }
  $("vSend").disabled = true;
  try {
    await setDoc(doc(db, "hamsters", id, "notes", `${uid}_${dayKey()}`), {
      from: uid, owner: S.owner, name: S.name, breed: S.breed, msg, t: Date.now(), seen: false
    });
    $("vMsg").value = ""; toast("📮 한마디 남겼어!");
    S.gbSent = [{ to: id, owner: d?.owner || "", name: d?.name || "", breed: d?.breed || "golden", msg, t: Date.now() }, ...(S.gbSent || []).filter(x => !(x.to === id && dayKeyOf(x.t) === dayKey()))].slice(0, 40);   // v57-14 내가 남긴 한마디 기록
    addLog(`📮 ${d?.owner || "친구"}네에 한마디: “${msg}”`); mission("note"); save();
    drawMyNotes(id); drawHostNotes(id, d);
  } catch (e) { console.error(e); toast("한마디 남기기 실패… (Firestore 규칙 확인)"); }
  $("vSend").disabled = false;
}
let noteUnsub = null;
function listenNotes() {
  if (noteUnsub || !uid) return;
  noteUnsub = onSnapshot(query(collection(db, "hamsters", uid, "notes"), where("seen", "==", false)), q => {
    const all = q.docs.map(x => ({ ref: x.ref, v: x.data() }));
    if (!all.length || !S) return;
    const fresh = all.filter(({ v }) => !isBlocked(v.from));   // v37: 차단한 사람 한마디는 안 보여 (읽음 처리만)
    if (!fresh.length) { for (const { ref: r } of all) updateDoc(r, { seen: true }).catch(console.error); return; }
    for (const { v } of fresh) {
      S.guestbook = [{ t: v.t, owner: v.owner, name: v.name, breed: v.breed, type: "note", msg: v.msg, from: v.from }, ...(S.guestbook || [])].slice(0, 30);
      addLog(`📮 ${v.owner}네 ${v.name}: “${v.msg}”`);
    }
    render(); save(true);
    for (const { ref: r } of all) updateDoc(r, { seen: true }).catch(console.error);
    const html = `<ul class="visitors">${fresh.map(({ v }) => `<li><span class="art">${spr(v.breed)}</span><span><b>${esc(v.owner)}네 ${esc(v.name)}</b> <small>${hhmm(v.t)}</small><br><span class="gbMsg">“${esc(clean(v.msg))}”</span></span>${gbRep(v.from, v.t)}</li>`).join("")}</ul>`;
    if ($("modal").hidden) { openModal("📮 한마디가 도착했어!", html); bindGbRep(); }
    else toast(`📮 ${fresh[0].v.owner}네 ${fresh[0].v.name}가 한마디 남겼어!`);
  }, e => console.error(e));
}

/* =========================================================
   v9 ⑤ 업데이트 감지 → 새로고침 안내
   (배포된 index.html · app.js · style.css 가 바뀌면 알려줌. 버전 숫자 따로 안 올려도 됨)
   ========================================================= */
let buildSig = null, updateShown = false;
async function siteSig() {
  // v39: index.html 만 받아서 비교 (안에 ?v=버전이 있어서 배포하면 바뀜) · 예전엔 3분마다 app.js·style.css 통째로 받아서 데이터 많이 씀
  const texts = [await fetch(`index.html?v=${Date.now()}`, { cache: "no-store" }).then(r => r.ok ? r.text() : "")];
  let h = 0; for (const ch of texts.join("|")) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
}
async function checkUpdate() {
  if (updateShown || document.visibilityState !== "visible") return;
  try {
    const sig = await siteSig();
    if (buildSig === null) { buildSig = sig; return; }
    if (sig !== buildSig) {
      updateShown = true;
      if (S) await flush();
      openModal("🆕 업데이트됐어!", `<div class="updBox"><span class="updPet">${sprA(S?.breed || "golden", false, S?.acc)}</span><p>햄찌 키우기가 <b>새 버전</b>으로 바뀌었어!<br>새로고침하면 새 기능을 쓸 수 있어</p></div>
        <div class="mrow"><button class="ghost" id="laterReload">나중에</button><button class="go big" id="doReload">🔄 지금 새로고침</button></div>`);
      $("doReload").onclick = () => location.reload();
      $("laterReload").onclick = () => { closeModal(); updateShown = false; buildSig = sig; };
    }
  } catch (e) { /* 오프라인 등 */ }
}
checkUpdate();
setInterval(checkUpdate, 5 * 60 * 1000);
document.addEventListener("visibilitychange", checkUpdate);

/* =========================================================
   v9 ⑥ 🏅 게임 뱃지 + ✨ 특별 상점 (성격 물약 · 동물 변경권)
   뱃지: 미니게임에서 좋은 기록을 내면 1개씩
   ========================================================= */
const SPECIALS = {
  potion: { n: "성격 바꾸기 물약", i: "🧪", d: "성격을 원하는 걸로 바꿔줘", seeds: 150, coins: 150, badges: 5 },
  ticket: { n: "동물 변경권",     i: "🎫", d: "이름·레벨·가구는 그대로, 동물 종류만 바꿔", seeds: 300, coins: 300, badges: 10 },
  drink:  { n: "에너지 드링크",   i: "🥤", d: "기운 +30 · 하루 5개까지 · 🎒 가방에 넣어둘 수도 있어", seeds: 250, coins: 250, badges: null },
  rename: { n: "이름 변경권",     i: "🏷️", d: "우리 아이 이름을 새로 지어줘 (둘째가 있으면 골라서). 내 닉네임(ㅇㅇ네)은 무료!", seeds: 200, coins: 200, badges: null },
  adopt2: { n: "둘째 입양권",     i: "🐣", d: "Lv.15 전에도 둘째를 데려올 수 있어 (같이 살 수 있는 동물만)", seeds: 400, coins: 400, badges: 30 }
};
function giveBadge(why) {
  S.achieved ??= [];
  if (S.achieved.includes(why)) return `<p class="badgeGet done">🏅 <small>${why} · 이미 받은 업적</small></p>`;   // v22: 업적마다 처음 1번만
  S.achieved.push(why);
  S.badges = (S.badges || 0) + 1;
  addLog(`🏅 뱃지 획득! (${why})`);
  return `<p class="badgeGet">🏅 뱃지 +1 <small>${why}</small></p>`;
}
const DRINK_MAX = 5, DRINK_EN = 30;   // v58-31: 하루 5개 · 기운 +30 · 🌻250 · 가방 5칸
const drinkLeft = () => Math.max(0, DRINK_MAX - (S.drinkDay?.day === today() ? S.drinkDay.n : 0));
// v58-57 🎒 가방: 요리 + 에너지 드링크 · 처음 7칸 · 한 칸에 같은 것 5개 · 칸은 씨앗/코인으로 늘려 (최대 15)
const INV_STACK = 5, INV_BASE = 7, BAG_CAP = 15;
const INV_PRICE = [...Array(4).fill({ s: 300 }), ...Array(4).fill({ c: 200 })];   // v58-58: 8~11칸 🌻300씩 · 12~15칸 🪙200씩
const invS = () => { if (!S.inv) S.inv = {}; if (S.bag?.drink) { S.inv.drink = (S.inv.drink || 0) + S.bag.drink; } if (S.bag) delete S.bag; return S.inv; };
const invN = k => S ? invS()[k] || 0 : 0;
const invSlots = () => Math.min(BAG_CAP, INV_BASE + (S?.invUp || 0));
const invUsed = () => Object.values(invS()).reduce((a, n) => a + Math.ceil(n / INV_STACK), 0);
const invCan = k => invN(k) % INV_STACK !== 0 || invUsed() < invSlots();
const invAdd = (k, d = 1) => { const v = invS(); v[k] = (v[k] || 0) + d; if (v[k] <= 0) delete v[k]; };
const invTxt = () => `🎒 가방 ${invUsed()}/${invSlots()}칸`;
const bagN = () => invN("drink");
const invInfo = k => { if (k === "drink") return { i: "🥤", n: "에너지 드링크", d: `기운 +${DRINK_EN}` }; const r = RECIPES.find(x => "dish:" + x.k === k); return r ? { i: r.i, n: r.n, d: r.d, r } : null; };
function canDrink() {
  if (S.sleeping) { toast("자는 중이라 못 마셔 💤 깨우고 줘!"); return false; }
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return false; }
  if (S.energy >= 100) { toast("기운이 벌써 꽉 찼어! ⚡"); return false; }
  if (drinkLeft() <= 0) { toast(`에너지 드링크는 하루 ${DRINK_MAX}개까지 마실 수 있어! 내일 또 🥤`); return false; }
  return true;
}
function drinkGo() {
  S.drinkDay = { day: today(), n: (S.drinkDay?.day === today() ? S.drinkDay.n : 0) + 1 };
  S.energy = clamp(S.energy + DRINK_EN); if ($("cage")) fx("⚡"); try { say("힘이 솟아! ⚡", "ham", 2600); } catch (e) { }
}
// v58-32 🥤 낚시하다 아주 가끔(1%) 에너지 드링크 줍기 → 가방에 넣기 / 바로 마시기 (가방 꽉 차면 바로 마시기만)
const DRINK_FIND = .01; let fiEnHook = null;
function fiDrinkFound() {
  const m = $("fiMsg"); if (!m) return;
  $("fiDrink")?.remove();
  const box = document.createElement("div"); box.id = "fiDrink"; box.className = "fiDrink";
  const full = !invCan("drink");
  box.innerHTML = `<b>🥤 앗! 에너지 드링크도 같이 건졌어!</b><small>${full ? `🎒 가방이 꽉 찼어요 (${invSlots()}/${invSlots()}칸)` : `기운 +${DRINK_EN} · ${invTxt()}`}</small>
    <div class="fdBtns">${full ? "" : `<button class="go" data-fd="bag">🎒 가방에 넣기</button>`}<button ${full ? `class="go"` : ""} data-fd="drink">🥤 바로 마시기</button></div>`;
  m.after(box); addLog("🥤 낚시하다 에너지 드링크를 건졌어요!"); feel?.("fish");
  box.querySelectorAll("[data-fd]").forEach(b => b.onclick = () => {
    if (b.dataset.fd === "bag") {
      if (!invCan("drink")) { toast("🎒 가방이 꽉 찼어요!"); return; }
      invAdd("drink"); toast(`🎒 가방에 쏙! · ${invTxt()}`);
    } else {
      if (!canDrink()) return;
      const before = S.energy; drinkGo(); toast(`🥤 꿀꺽! ${S.name} 기운 +${DRINK_EN} ⚡`);
      addLog(`🥤 건진 에너지 드링크를 마셨어요 ⚡ ${Math.floor(before)} → ${Math.floor(S.energy)}`); try { fiEnHook?.(); } catch (e) { }
    }
    box.remove(); render(); save(true);
  });
}
// 고르지 않고 다시 던지면: 가방에 자리 있으면 알아서 넣어두기 (없으면 두고 감)
function fiDrinkLeave() {
  const box = $("fiDrink"); if (!box) return; box.remove();
  if (invCan("drink")) { invAdd("drink"); toast(`🎒 건진 드링크는 가방에 넣어뒀어 · ${invTxt()}`); save(true); }
}
// v58-28 🎒 작은 가방 — 사둔 에너지 드링크를 꺼내 마시기
function openBag() {
  if (!S) return;
  fullLock = false; menuBack = null; menuBack0 = () => openBag();
  openModal("🎒 가방", bagHTML());
  bindBag($("mBody"), openBag);
}
function bagHTML() {
  const v = invS(), slots = invSlots(), cells = [];
  for (const [k, n] of Object.entries(v)) { const inf = invInfo(k); if (!inf) continue; let left = n; while (left > 0) { const c = Math.min(INV_STACK, left); cells.push([k, c, inf]); left -= c; } }
  const next = INV_PRICE[slots - INV_BASE], tot = Math.max(slots, cells.length);
  return `<p class="mnote invNote">🍽 요리 · 🥤 드링크를 넣어두고 <b>눌러서 꺼내 먹어</b> · 한 칸에 같은 것 ${INV_STACK}개까지 <b class="invCnt">${invUsed()} / ${slots}칸</b></p>
    <div class="invGrid">${Array.from({ length: tot }, (_, i) => { const c = cells[i];
      return c ? `<button class="invC" data-inv="${c[0]}" title="${esc(c[2].d)}"><span class="invI">${c[2].i}</span><b>×${c[1]}</b><small>${c[2].n}</small></button>` : `<span class="invC empty"></span>`; }).join("")}${next ? `<button class="invC buy" id="invBuy" title="가방 한 칸 늘리기"><span class="invI">＋</span><small>한 칸 늘리기<br>${next.s ? `🌻 ${next.s}` : `🪙 ${next.c}`}</small></button>` : ""}</div>
    <p class="invHint">💡 낚시터 🍳 요리에서 만들고 "가방에 담기" · ✨ 특별 상점 드링크도 담을 수 있어 · 드링크는 오늘 ${drinkLeft()}/${DRINK_MAX}개 더 마실 수 있어</p>
    <div class="mrow"><button class="ghost" id="bagShop">✨ 드링크 사러 가기</button></div>`;
}
function invUse(k) {
  if (!invN(k)) return false;
  if (k === "drink") {
    if (!canDrink()) return false;
    const before = S.energy; invAdd("drink", -1); drinkGo(); render(); save(true);
    addLog(`🥤 가방에서 꺼낸 에너지 드링크를 마셨어요 ⚡ ${Math.floor(before)} → ${Math.floor(S.energy)}`);
    toast(`🥤 꿀꺽! ${S.name} 기운 +${DRINK_EN} ⚡`); return true;
  }
  const inf = invInfo(k); if (!inf?.r) return false;
  if (S.sleeping) { toast("자고 있어서 못 먹어 💤"); return false; }
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return false; }
  invAdd(k, -1); inf.r.fx(); if ($("cage")) fx(inf.r.i); try { say("냠냠! 맛있어 😋", "ham", 2400); } catch (e) { }
  addLog(`🍽 가방에서 ${inf.r.n}을(를) 꺼내 먹였어요 (${inf.r.d})`); toast(`${inf.r.i} ${inf.r.n} 냠냠! (${inf.r.d})`); render(); save(true); return true;
}
function invBuy() {
  const slots = invSlots(), p = INV_PRICE[slots - INV_BASE]; if (!p) return false;
  if (p.s && S.seeds < p.s) { toast(`씨앗이 ${p.s - S.seeds}개 모자라!`); return false; }
  if (p.c && (S.coins || 0) < p.c) { toast(`코인이 ${p.c - (S.coins || 0)}개 모자라!`); return false; }
  if (p.s) addSeeds(-p.s, "shop"); else addCoins(-p.c, "shop");
  S.invUp = (S.invUp || 0) + 1; addLog(`🎒 가방 한 칸 늘렸어요 (${invSlots()}칸)`); toast(`🎒 가방이 ${invSlots()}칸이 됐어!`); render(); save(true); return true;
}
function bindBag(box, again) {
  box.querySelectorAll("[data-inv]").forEach(b => b.onclick = () => { if (invUse(b.dataset.inv)) again(); });
  box.querySelector("#invBuy")?.addEventListener("click", () => { if (invBuy()) again(); });
  box.querySelector("#bagShop").onclick = () => { closeModal(); openShop("special"); };
}
// v60-10 🍳 요리 목록 (낚시터 요리 탭 · 햄찌 식당 같이 씀)
function cookListHTML() {
      const bag = fishBag(), have = FISH.filter(f => bag[f.k]);
      return `<p class="mnote">잡은 물고기로 요리해서 <b>${esc(S.name)}</b>한테 먹여줘! (도감 숫자는 그대로, 가방에서만 빠져)</p>
      <p class="ckLeft">🍳 요리마다 <b>하루 ${COOK_MAX}번</b>까지 만들 수 있어 · 밤 12시에 다시 채워져</p>
      <div class="fiBag">${have.length ? have.map(f => `<span><i>${fishArt(f)}</i>${f.n} ×${bag[f.k]}</span>`).join("") : emptyArt("가방이 비었어. 낚시하러 가자 🎣")}</div>
      <div class="ckList">${RECIPES.map(r => { const left = cookLeft(r.k), ok = canCook(r) && left > 0;
        return `<div class="ckItem ${canCook(r) ? "" : "no"}"><span class="ckI">${r.i}</span><div><b>${r.n} <small class="ckCnt${left <= 0 ? " none" : ""}">오늘 ${COOK_MAX - left}/${COOK_MAX}</small></b><small>${Object.entries(r.need).map(([k, n]) => `${fishOf(k).n} ${bag[k] || 0}/${n}`).join(" · ")}</small><em>${r.d}</em></div><button class="go" data-ck="${r.k}" ${ok ? "" : "disabled"}>${left <= 0 ? "내일" : "요리"}</button></div>`; }).join("")}</div>`;
}
// v60-10 🍳 요리하기: 재료 빼고 → 알바생 요리 애니 → 완성 팝업
function cookTry(k, after) {
  const r = RECIPES.find(y => y.k === k); if (!r || !canCook(r)) return;
  if (cookLeft(r.k) <= 0) { toast(`🍳 ${r.n}은(는) 하루 ${COOK_MAX}번까지야! 내일 또 만들자`); return; }
  if ($("ckAnim")) return;
  const junk = r.k === "recycle";   // v58-24: 고물 재활용은 먹는 게 아니라서 냠냠 X · 자거나 탐험 중이어도 OK
  if (!junk && (S.sleeping || S.explore) && !invCan("dish:" + r.k)) { toast(S.sleeping ? "자고 있고 🎒 가방도 꽉 찼어 · 깨우거나 가방을 비워줘" : "탐험 중이고 🎒 가방도 꽉 찼어 · 가방을 비워줘"); return; }
  for (const [fk, n] of Object.entries(r.need)) S.fishBag[fk] -= n;
  const m = S.cookDay?.d === today() ? { ...(S.cookDay.m || {}) } : {}; m[r.k] = (m[r.k] || 0) + 1; S.cookDay = { d: today(), m };
  tut("cook"); save(true);
  if (junk) {
    r.fx(); addLog(`♻️ 고물을 재활용했어요! (${r.d})`); render(); save(true);
    toast(`${r.i} ${r.n} 완료! 반짝반짝 ✨ (${r.d}) · 오늘 ${COOK_MAX - cookLeft(r.k)}/${COOK_MAX}`); after?.(); return;
  }
  cookAnim(r, () => cookDone(r, after));
}
function cookAnim(r, done) {   // 시안 A: 토끼 알바생이 프라이팬에 생선을 뒤집어 구워줘
  const f = fishOf(Object.keys(r.need)[0]), slow = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const ov = document.createElement("div"); ov.id = "ckAnim"; ov.className = "ckAnim";
  ov.innerHTML = `<div class="caBox" role="status" aria-live="polite"><b class="caT">${r.i} ${r.n} 만드는 중</b>
    <div class="caKit"><i class="caTile"></i><span class="caBoard">오늘의 요리</span>
      <div class="caChef"><i class="caHat"></i>${sprA("rabbit", false, {})}</div>
      <span class="caBub">지글지글~ 🔥</span>
      <i class="caStove"></i><i class="caFire"><i></i><i></i><i></i><i></i></i>
      <div class="caPan"><i class="caPanB"></i><i class="caPanH"></i><span class="caFish">${fishArt(f)}</span></div>
      <i class="caSteam s1"></i><i class="caSteam s2"></i><i class="caSteam s3"></i></div>
    <div class="caSteps"><span class="caS on" data-cs="0">🔪 손질</span><span class="caS" data-cs="1">🔥 굽기</span><span class="caS" data-cs="2">🍽 담기</span></div>
    <div class="caBar"><i></i></div><small class="caMsg">알바생 토순이가 요리하고 있어… 조금만 기다려!</small>
    <button class="ghost caSkip" id="caSkip">건너뛰기 ›</button></div>`;
  document.body.appendChild(ov);
  const T = slow ? 600 : 2800; let fin = false;
  const step = n => ov.querySelectorAll(".caS").forEach(x => x.classList.toggle("on", +x.dataset.cs <= n));
  const t1 = setTimeout(() => step(1), T * .3), t2 = setTimeout(() => step(2), T * .78);
  const end = () => { if (fin) return; fin = true; clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); ov.remove(); done(); };
  const t3 = setTimeout(end, T);
  ov.style.setProperty("--caT", T + "ms");
  $("caSkip").onclick = end;
}
/* v60-10 🍳 햄찌 식당: 도시 가게 · 잡은 물고기로 알바생이 요리 */
function openRestaurant() {
  if (!S) return;
  openModal("🍳 햄찌 식당", `<div class="rsHero"><i class="rsAwn"></i><div class="rsChef"><i class="caHat"></i>${sprA("rabbit", false, {})}</div>
    <p class="rsHi">어서 와! 잡은 물고기로<br><b>맛있는 요리</b> 해줄게 🐟</p><span class="rsTag">알바생 · 토순이</span></div>${cookListHTML()}`);
  $("mBody").querySelectorAll("[data-ck]").forEach(b => b.onclick = () => cookTry(b.dataset.ck, () => { if (!$("modal").hidden && $("mTitle")?.textContent.includes("햄찌 식당")) openRestaurant(); }));
}
// v58-57 🍳 요리 완성 → 바로 먹기 / 가방에 담기
function cookDone(r, after) {
  const can = invCan("dish:" + r.k), away = S.sleeping ? "자고 있어서" : S.explore ? "탐험 중이라" : "";
  $("ckOv")?.remove();
  const ov = document.createElement("div"); ov.id = "ckOv"; ov.className = "ckOv";
  ov.innerHTML = `<div class="ckBox"><span class="ckBig">${r.i}</span><b>${r.n} 완성!</b><small>${r.d}</small>
    ${!can ? `<p class="ckWarn">🎒 가방이 꽉 찼어요</p>` : away ? `<p class="ckWarn">${away} 지금은 못 먹어 · 가방에 넣어둘까?</p>` : ""}
    <div class="ckBtns"><button class="go" data-cdo="eat" ${away ? "disabled" : ""}>🍽 바로 먹기</button>${can ? `<button class="ghost" data-cdo="bag">🎒 가방에 담기</button>` : ""}</div>
    ${can ? `<small class="ckInv">${invTxt()}</small>` : ""}</div>`;
  document.body.appendChild(ov);
  ov.querySelectorAll("[data-cdo]").forEach(b => b.onclick = () => {
    if (b.dataset.cdo === "eat") {
      r.fx(); addLog(`🍳 ${r.n} 요리해서 먹였어요! (${r.d})`); toast(`${r.i} ${r.n} 냠냠! (${r.d})`); if ($("cage")) fx(r.i); try { say("냠냠! 맛있어 😋", "ham", 2400); } catch (e) { }
    } else {
      if (!invCan("dish:" + r.k)) { toast("🎒 가방이 꽉 찼어요!"); return; }
      invAdd("dish:" + r.k); addLog(`🎒 ${r.n}을(를) 가방에 담았어요`); toast(`🎒 ${r.n} 가방에 쏙! · ${invTxt()}`);
    }
    ov.remove(); render(); save(true); after?.();
  });
}
function buySpecial(k, pay) {
  const it = SPECIALS[k];
  if (pay === "seeds" && it.coins) pay = "coins";                // v45: 코인 아이템은 코인으로만
  if (pay === "seeds" && S.seeds < it.seeds) { toast(`씨앗이 ${it.seeds - S.seeds}개 모자라!`); return; }
  if (pay === "coins" && (S.coins || 0) < it.coins) { toast(`코인이 ${it.coins - (S.coins || 0)}개 모자라!`); return; }
  if (pay === "badges" && (S.badges || 0) < it.badges) { toast(`뱃지가 ${it.badges - (S.badges || 0)}개 모자라!`); return; }
  const done = () => {
    if (pay === "seeds") addSeeds(-it.seeds, "special"); else if (pay === "coins") addCoins(-it.coins, "special"); else S.badges -= it.badges;
    mission("shop"); render(); save(true); drawRank();
  };
  if (k === "drink") {                                              // v58-34: 🪙250 내고 고르기 → 바로 마시기 / 가방에 담기
    const full = !invCan("drink"), noDrink = drinkLeft() <= 0;
    if (full && noDrink) { toast(`오늘은 더 못 마시고 🎒 가방도 꽉 찼어! 내일 또 🥤`); return; }
    openModal("🥤 에너지 드링크", `<div class="drInfo"><b>🪙 ${it.coins} · 기운 +${DRINK_EN}</b><span>오늘 ${drinkLeft()}/${DRINK_MAX}개 더 마실 수 있어</span><span>${invTxt()}${full ? " · 가방이 꽉 찼어요" : ""}</span></div>
      <div class="mrow"><button class="go" id="drNow" ${noDrink ? "disabled" : ""}>🥤 바로 마시기</button>${full ? "" : `<button id="drBag">🎒 가방에 담기</button>`}</div>
      <div class="mrow"><button id="drBack">← 상점으로</button></div>`);
    $("drBack").onclick = () => openShop("special");
    $("drNow").onclick = () => {
      if (!canDrink()) return;
      const before = S.energy; drinkGo(); done();
      addLog(`🥤 ${S.name}가 에너지 드링크를 마셨어요 ⚡ ${Math.floor(before)} → ${Math.floor(S.energy)}`);
      toast(`🥤 꿀꺽! ${S.name} 기운 +${DRINK_EN} ⚡`); openShop("special");
    };
    if ($("drBag")) $("drBag").onclick = () => {
      if (!invCan("drink")) { toast("🎒 가방이 꽉 찼어요!"); return; }
      invAdd("drink"); done();
      addLog("🎒 에너지 드링크를 가방에 넣었어요"); toast(`🎒 가방에 쏙! · ${invTxt()}`); openShop("special");
    };
    return;
  }
  if (k === "rename") {
    const pets = [{ who: "main", p: S }, ...(S.pet2 ? [{ who: "pet2", p: S.pet2 }] : [])];
    if (isSecond()) pets.reverse();                                    // 탭 순서 고정
    let who = "main";
    const draw = () => {
      openModal("🏷️ 이름 변경권", `<p class="mnote">새 이름을 지어줘! (최대 10자 · 🪙${it.coins}) <button class="linkBtn" id="toOwner">내 닉네임(ㅇㅇ네)은 무료로 바꾸기 →</button></p>
        ${pets.length > 1 ? `<div class="petTabs rnTabs">${pets.map(x => `<button data-who="${x.who}" class="${who === x.who ? "on" : ""}"><span>${sprA(x.p.breed, false, x.p.acc)}</span>${esc(x.p.name)}</button>`).join("")}</div>` : ""}
        <div class="noteRow" style="margin-top:12px"><input id="newName" maxlength="10" value="${esc(pets.find(x => x.who === who).p.name)}"><button class="go" id="renameGo">바꾸기</button></div>`);
      $("mBody").querySelectorAll("[data-who]").forEach(b => b.onclick = () => { who = b.dataset.who; draw(); });
      $("toOwner").onclick = openOwnerName;
      $("newName").focus(); $("newName").select();
      const go = () => {
        const target = pets.find(x => x.who === who).p, nm = $("newName").value.trim().slice(0, 10);
        if (!nm) { toast("새 이름을 적어줘!"); return; }
        if (nm === target.name) { toast("지금 이름이랑 똑같아!"); return; }
        if (hasBad(nm)) { toast("그 이름은 쓸 수 없어 🙏"); return; }
        const old = target.name; target.name = nm; done();
        addLog(`🏷️ ${old} → ${nm}(으)로 이름이 바뀌었어요`); toast(`🏷️ 이제 ${nm}(이)야!`); closeModal();
      };
      $("renameGo").onclick = go;
      $("newName").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
    };
    draw(); return;
  }
  if (k === "adopt2") {
    if (S.pet2 || S.adopt2Ticket || lvl(S.exp).l >= ADOPT2_LV) { toast(S.pet2 ? "이미 둘째가 있어!" : "벌써 둘째를 데려올 수 있어! 방 아래 🐣 버튼을 눌러봐"); return; }
    if (SOLO[S.breed]) { toast(SOLO[S.breed]); return; }
    S.adopt2Ticket = true; done(); save(true); addLog("🐣 둘째 입양권 구매!"); toast("🐣 둘째 입양권! 바로 데려와볼까?"); openAdopt2(); return;
  }
  if (k === "potion") {
    openModal("🧪 성격 바꾸기 물약", `<p class="mnote">새 성격을 골라줘. (지금: <b>${esc(S.trait || "없음")}</b>)</p>
      <div class="gList">${Object.entries(TRAITS).map(([t, v]) => `<button class="gCard" data-tr="${t}" ${t === S.trait ? "disabled" : ""}><span class="gi">🎲</span><span><b>${t}</b><small>${v.d}</small></span></button>`).join("")}</div>`);
    $("mBody").querySelectorAll("[data-tr]").forEach(b => b.onclick = () => {
      const old = S.trait; S.trait = b.dataset.tr; done();
      addLog(`🧪 성격이 ${old} → ${S.trait}(으)로 바뀌었어요`); toast(`🧪 성격이 ${S.trait}(으)로 바뀌었어!`); closeModal();
    });
  }
  if (k === "ticket") {                       // v45-3: 첫째/둘째 골라서 · 같이 못 사는 동물은 흐리게 → 누르면 둘이 같이 바꾸기
    const pets = S.pet2 ? [{ who: "main", p: S }, { who: "pet2", p: S.pet2 }] : [{ who: "main", p: S }];
    if (isSecond()) pets.reverse();                                   // 탭은 늘 첫째 → 둘째 순서
    const lab = w => !S.pet2 ? "" : (w === "main") === !isSecond() ? "첫째" : "둘째";
    const petOf = w => w === "pet2" ? S.pet2 : S;
    const price = n => pay === "coins" ? it.coins * n : pay === "badges" ? it.badges * n : it.seeds * n;
    const unit = pay === "coins" ? "🪙" : pay === "badges" ? "🏅" : "🌻";
    const wallet = () => pay === "coins" ? (S.coins || 0) : pay === "badges" ? (S.badges || 0) : S.seeds;
    const payExtra = () => { if (pay === "coins") addCoins(-it.coins, "special"); else if (pay === "badges") S.badges -= it.badges; else addSeeds(-it.seeds, "special"); };
    let who = "main";                                                  // 지금 돌보는 아이부터
    const draw = () => {
      const me = petOf(who), ot = S.pet2 ? petOf(who === "main" ? "pet2" : "main") : null, oL = ot ? lab(who === "main" ? "pet2" : "main") : "";
      const can = s => !ot || groupOf(s) === groupOf(ot.breed);
      openModal("🎫 동물 변경권", `${S.pet2 ? `<div class="tabs" id="tkTabs">${pets.map(x => `<button data-w="${x.who}" aria-selected="${x.who === who}">${lab(x.who)} ${esc(x.p.name)}</button>`).join("")}</div>` : ""}
        <p class="mnote"><b>${S.pet2 ? lab(who) + " " : ""}${esc(me.name)}</b>를 어떤 동물로 바꿀까? 이름·레벨·가구·액세서리는 그대로야. (${unit} ${price(1)})</p>
        ${ot ? `<p class="mnote tkNote">${oL} <b>${esc(ot.name)}</b>(${sp(ot.breed).short})랑 같이 살 수 있는 동물만 바로 바꿀 수 있어. <b>흐린 동물</b>은 둘이 같이 바꾸면 돼 (변경권 2장 ${unit} ${price(2)})</p>` : ""}
        <div class="devGrid tkGrid">${Object.entries(SPECIES).filter(([, v]) => !v.rare).map(([s, v]) => `<button data-sp2="${s}" class="${can(s) ? "" : "tkNo"}" ${s === me.breed ? "disabled" : ""}><span>${spr(s)}</span>${v.short}${s === me.breed ? "<small>지금</small>" : can(s) ? "" : "<small>같이 못 살아</small>"}</button>`).join("")}</div>`);
      $("mBody").querySelectorAll("[data-w]").forEach(b => b.onclick = () => { who = b.dataset.w; draw(); });
      $("mBody").querySelectorAll("[data-sp2]").forEach(b => b.onclick = () => {
        const s2 = b.dataset.sp2;
        if (can(s2)) { const old = sp(me.breed).n; me.breed = s2; done(); addLog(`🎫 ${me.name}: ${old} → ${sp(s2).n}(으)로 변신!`); toast(`🎫 ${me.name}(이)가 ${sp(s2).n}(으)로 바뀌었어!`); closeModal(); return; }
        both(s2, me, ot, oL);
      });
    };
    // 같이 못 사는 동물 → 다른 아이도 같은 무리로 같이 바꾸기 (예: 개구리 + 개구리)
    const both = (s2, me, ot, oL) => {
      const g = groupOf(s2), list = g ? BUDDY[g].list.filter(x => SPECIES[x] && !SPECIES[x].rare) : [s2];
      let pick = list.includes(s2) ? s2 : list[0];
      const d2 = () => {
        openModal("🎫 둘이 같이 바꾸기", `<p class="mnote"><b>${esc(me.name)}</b>를 <b>${sp(s2).short}</b>(으)로 바꾸려면, ${oL} <b>${esc(ot.name)}</b>도 같이 살 수 있는 동물로 바꿔야 해.${g ? `<br>💡 ${BUDDY[g].why}` : ""}</p>
          <p class="mnote">${esc(ot.name)}는 뭘로 바꿀까?</p>
          <div class="devGrid tkGrid">${list.map(x => `<button data-pk="${x}" class="${x === pick ? "on" : ""}"><span>${spr(x)}</span>${SPECIES[x].short}${x === ot.breed ? "<small>지금</small>" : ""}</button>`).join("")}</div>
          <div class="coinAsk"><div><small>${esc(me.name)}</small><b>${sp(s2).short}</b></div><span>+</span><div><small>${esc(ot.name)}</small><b>${SPECIES[pick].short}</b></div></div>
          <div class="mrow"><button class="ghost" id="tkBack">← 돌아가기</button><button class="go" id="tkGo">🎫 둘 다 바꾸기 ${unit} ${price(pick === ot.breed ? 1 : 2)}</button></div>`);
        $("mBody").querySelectorAll("[data-pk]").forEach(b => b.onclick = () => { pick = b.dataset.pk; d2(); });
        $("tkBack").onclick = draw;
        $("tkGo").onclick = () => {
          const n = pick === ot.breed ? 1 : 2;
          if (wallet() < price(n)) { toast(`${unit} ${price(n) - wallet()}개 모자라!`); return; }
          if (n === 2) payExtra();
          me.breed = s2; ot.breed = pick; done();
          addLog(`🎫 ${me.name} → ${sp(s2).n}, ${ot.name} → ${sp(pick).n} 둘이 같이 변신!`); toast(`🎫 ${me.name}랑 ${ot.name} 둘 다 바뀌었어! 이제 같이 살 수 있어`); closeModal();
        };
      };
      d2();
    };
    draw();
  }
}

/* =========================================================
   v14 🐣 둘째 입양 (같이 살 수 있는 동물끼리만)
   - 지금 돌보는 아이 = S (기존 코드 그대로), 다른 아이 = S.pet2
   - 아이를 바꾸면 두 아이의 개별 정보(PK)를 서로 맞바꿈 → 기존 기능이 전부 그대로 동작
   - 씨앗·레벨·가구·뱃지 등은 같이 씀
   ========================================================= */
const PK = ["name", "breed", "trait", "hunger", "happy", "clean", "energy", "born", "sleeping", "acc", "explore", "sick", "dirtySince", "vit"];   // 탐험도 아이마다 따로
const BUDDY = {                                         // 같이 살 수 있는 그룹 (실제 습성 기준)
  dwarf:  { n: "드워프 햄스터", list: ["jungle", "pudding", "panda", "choco"], why: "드워프 햄스터는 어릴 때부터 같이 지내면 둘이서도 잘 살아" },
  guinea: { n: "기니피그",     list: ["guinea"], why: "기니피그는 무리 생활을 좋아해서 친구가 있으면 더 행복해" },
  sugar:  { n: "날다람쥐",     list: ["sugar"],  why: "날다람쥐는 사회성이 강해서 같이 사는 게 좋아" },
  frog:   { n: "개구리",       list: ["frog"],   why: "개구리는 넓은 테라리움에서 여럿이 같이 살 수 있어" },
  // v33 🐰 토끼끼리 · 혼자 지내는 습성(골든·고슴도치·다람쥐)은 같은 종끼리만 + 가끔 더 자주 티격태격
  rabbit:   { n: "토끼",        list: ["rabbit", "rabbitbr", "rabbitgr"], why: "토끼는 외로움을 많이 타서 짝꿍이 있으면 더 행복해" },
  golden:   { n: "골든 햄스터", list: ["golden"],   solo: true, why: "골든 햄스터는 원래 혼자 지내는 걸 좋아해서 가끔 티격태격할 수 있어. 그래도 같은 골든끼리는 짝꿍이 될 수 있어" },
  hedgehog: { n: "고슴도치",    list: ["hedgehog"], solo: true, why: "고슴도치는 원래 혼자 지내는 걸 좋아해서 가끔 티격태격할 수 있어. 그래도 고슴도치끼리는 짝꿍이 될 수 있어" },
  chipmunk: { n: "다람쥐",      list: ["chipmunk", "chiplt"], solo: true, why: "다람쥐는 자기 도토리 창고를 지키느라 혼자 지내는 걸 좋아해서 가끔 티격태격해. 그래도 다람쥐끼리는 짝꿍이 될 수 있어" }
};
const SOLO = {};   // v33: '혼자만'은 없어지고 → 같은 종끼리만 (BUDDY.solo)
const groupOf = k => Object.keys(BUDDY).find(g => BUDDY[g].list.includes(k)) || null;
const ADOPT2_LV = 15;
// v28: 나중에 데려온 아이(둘째)인지 — 태어난 시각으로 판단 (기존 친구들도 자동으로 맞음)
const isSecond = () => !!S?.pet2 && (S.born && S.pet2.born ? S.born > S.pet2.born : !!S.swapped);
const HALF2 = n => n > 0 ? Math.max(1, Math.ceil(n / 2)) : n;                 // 둘째 보상 50%
const canAdopt2 = () => lvl(S.exp).l >= ADOPT2_LV || !!S.adopt2Ticket;

function swapPets(silent) {
  if (!S.pet2) return;
  const o = {}; PK.forEach(k => o[k] = S[k] ?? null);
  PK.forEach(k => S[k] = S.pet2[k] ?? null);
  S.pet2 = { ...S.pet2, ...o };
  S.swapped = !S.swapped;                                           // v28: 탭 순서는 그대로 (첫째가 늘 왼쪽)
  const a = $("ham").style.left, b = $("ham2").style.left;          // 화면 위치도 맞바꿔서 자연스럽게
  $("ham").style.transitionDuration = $("ham2").style.transitionDuration = "0s";
  $("ham").style.left = b || "60%"; $("ham2").style.left = a || "30%";
  lastX = parseFloat(b) || 60;
  if (!silent) toast(`🐾 이제 ${S.name}를 돌볼게!${isSecond() ? "\n둘째는 미니게임 · 낚시 보상 50%" : ""}`);
  render(); save(); drawRank();
}

/* 다른 아이(S.pet2)도 시간 흐름 적용 */
function decayPet2(m, from, now, fz = 0) {
  const p = S.pet2; if (!p || m <= 0) return;
  const T = TRAITS[p.trait] || {}, c0 = p.clean, rate = 0.07 * (T.clean || 1), mBad = Math.max(0, m - fz / 60000);
  p.hunger = clamp(p.hunger - mBad * (p.sleeping ? 0.07 : 0.14) * (T.hunger || 1));
  p.happy = clamp(p.happy - mBad * (p.sick ? 0.2 : 0.1) * (S.family && parenting() ? .6 : 1));
  p.clean = clamp(p.clean - mBad * rate * (S.family ? crowdClean() : 1));
  p.energy = clamp(p.energy + m * (p.sleeping ? 1.2 * (T.sleep || 1) : 0.25) * (p.sick ? .5 : 1));
  if (fz && p.dirtySince) p.dirtySince += Math.min(fz, now - p.dirtySince);
  if (from) sickTick(p, from, now - fz, c0, rate);
  if (p.sleeping && p.energy >= 100) { p.sleeping = false; addLog(`${p.name}가 푹 자고 일어났어요 ☀️`); }
}

/* 케이지 속 둘째: 따로 돌아다님, 누르면 그 아이로 바꿔서 돌보기 */
let walk2T, last2 = 30;
function renderPet2() {
  const p = S?.pet2, el = $("ham2"), tab = $("petTabs");
  if (!p) { el.hidden = true; tab.hidden = !(S && (canAdopt2() && !SOLO[S.breed])); paintTabs(); return; }
  el.hidden = false; tab.hidden = false;
  $("ham2Flip").innerHTML = p.sleeping ? sprA(p.breed, true, p.acc) : liveA(p.breed, p.acc);
  el.classList.toggle("inHouse", !!p.sleeping || !!p.explore);
  el.classList.toggle("sick", !!p.sick);   // 둘째가 탐험 중이면 둘째만 안 보임
  paintTabs();
}
function paintTabs() {
  const t = $("petTabs"); if (!S) return;
  const can2 = !S.pet2 && !SOLO[S.breed] && (S.adopt2Ticket || lvl(S.exp).l >= ADOPT2_LV); t.classList.toggle("can2", can2);   // v58-44: 폰은 데려올 수 있을 때만 방 아래 🐣 버튼
  if (!S.pet2) { t.innerHTML = `<button class="adoptMore" data-adopt2 title="둘째 입양하기"><span class="am2">🐣</span>둘째 입양하기</button>`; return; }
  const cur = `<button class="on" aria-pressed="true"><span>${sprA(S.breed, false, S.acc)}</span>${esc(S.name)}</button>`;
  const ex2 = S.pet2.explore, exTag = ex2 ? (ex2.until > Date.now() ? ` <small class="tabEx">🎒 ${fmtLeft(ex2.until - Date.now())}</small>` : ` <small class="tabEx done">🎁 돌아왔어!</small>`) : "";
  const oth = `<button data-swap aria-pressed="false"><span>${sprA(S.pet2.breed, false, S.pet2.acc)}</span>${esc(S.pet2.name)}${exTag}</button>`;
  t.innerHTML = isSecond() ? oth + cur : cur + oth;                 // v28: 고른 아이가 앞으로 튀어나오지 않게 자리 고정
}
function walk2() {
  clearTimeout(walk2T);
  const el = $("ham2");
  if (!S?.pet2 || S.pet2.sleeping || S.pet2.explore || el.hidden || fighting) { walk2T = setTimeout(walk2, 3000); return; }
  let x = 8 + Math.random() * 68;
  if (Math.abs(x - last2) < 8) x = last2 + (x > last2 ? 12 : -12);
  x = Math.max(6, Math.min(78, x));
  const dur = Math.max(2.5, Math.abs(x - last2) / 4);
  el.style.transitionDuration = dur + "s"; el.classList.add("walk"); el.style.left = x + "%"; last2 = x;
  walk2T = setTimeout(() => { el.classList.remove("walk"); walk2T = setTimeout(walk2, 3500 + Math.random() * 6000); }, dur * 1000);
}
walk2T = setTimeout(walk2, 4000);
$("ham2").addEventListener("click", pet2);   // v42: 둘째를 누르면 둘째 쓰다듬기 (첫째↔둘째 바꾸기는 위쪽 탭에서만)
$("petTabs").addEventListener("click", e => {
  if (e.target.closest("[data-swap]")) swapPets();
  if (e.target.closest("[data-adopt2]")) openAdopt2();
});

/* =========================================================
   v34 🍼 아기 · 가족
   시작: Lv.25 + 둘째 + 🏡 가족 방 · 매일 어제를 확인 → 둘 다 행복 80↑ + 안 싸움 → 1.5% (혼자 습성 0.75%)
   한 번에 1마리 · 가족은 최대 2마리 · 🍼 아기 5일 → 🐣 꼬마 10일 → 다 큼 (접속한 날 기준, 배부름·청결 30 미만인 날은 성장 멈춤)
   S.family = { kids: [], last: 판정한 날, day: { k, fought, h }, album: [] }
   ========================================================= */
const FAM_LV = 25, KID_MAX = 2, BABY_P = .015, GROW_BABY = 5, GROW_KID = 15, LEAVE_SEEDS = 100, LEAVE_BADGES = 5;
const fam = () => (S.family ??= { kids: [], last: null, day: null, album: [] });
const kids = () => S?.family?.kids || [];
// v57-22 🛡 가족 검사: 둘째 + Lv.25(누적 15000 XP) 없이 있는 아기는 조작된 데이터 → 안 보여주고 저장도 안 함
const FAM_EXP = 15000;
const famKidsOf = d => (d?.pet2 && (d.exp || 0) >= FAM_EXP && Array.isArray(d.family?.kids)) ? d.family.kids.slice(0, KID_MAX) : [];
const famIco = n => `<small class="famN" title="아기 ${n}마리"><svg width="17" height="17" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true"><path d="M5 0h2v1H5zM4 1h4v1H4zM3 2h6v2H3zM2 4h8v6H2zM3 10h6v1H3z" fill="#5a3a2e"/><path d="M4 2h4v2H4zM3 4h6v5H3z" fill="#fff"/><path d="M3 6h6v3H3z" fill="#ffc8bb"/><path d="M4 7h1v1H4zM7 7h1v1H7z" fill="#ff8f7a"/></svg>${n}</small>`;
const growing = () => kids().find(k => !k.grown);
const kidStage = k => k.grown ? "grown" : k.g >= GROW_BABY ? "kid" : "baby";
const STAGE_N = { baby: "🍼 아기", kid: "🐣 꼬마", grown: "🌟 다 큼" };
const isSoloPair = () => !!BUDDY[groupOf(sp(S.breed).base || S.breed)]?.solo;
const babyP = () => BABY_P * (isSoloPair() ? .5 : 1);
const yday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`; };
function famConds() {
  const F = fam(), L = lvl(S.exp).l, h = S.pet2 ? Math.min(S.happy, S.pet2.happy) : 0;
  return [
    ["Lv." + FAM_LV + " 이상", L >= FAM_LV], ["둘째 있음", !!S.pet2], ["🏡 가족 방", (S.cage || 1) >= 4],
    ["가족 자리 (최대 " + KID_MAX + "마리)", kids().length < KID_MAX], ["크고 있는 아기 없음", !growing()],
    ["지금 둘 다 행복 80↑", h >= 80], ["오늘 안 싸움", !(F.day?.k === dayKey() && F.day.fought)]
  ];
}
const babyReady = () => famConds().slice(0, 5).every(c => c[1]);
function famTrack() {                               // 저장할 때마다: 오늘 기록 (마지막 상태 기준)
  if (!S) return; const F = fam(), k = dayKey();
  if (F.day?.k !== k) F.day = { k, fought: false, h: 0 };
  F.day.h = S.pet2 ? Math.min(S.happy, S.pet2.happy) : 0;
}
function famFought() { if (!S) return; famTrack(); fam().day.fought = true; }
function famDaily() {                               // 날짜가 바뀐 뒤 처음: 어제 판정 + 아기 성장
  if (!S) return; const F = fam(), td = dayKey();
  if (F.last === td) return;
  const yd = yday(), rec = F.day?.k === yd ? F.day : null;
  F.last = td;
  growKids();
  // 어제 판정 → 아기
  if (rec && babyReady() && !rec.fought && rec.h >= 80 && Math.random() < babyP()) newBaby();
}
function growKids() {                               // 성장 (접속한 날 기준 · 배부름·청결 30 미만이면 그날은 멈춤)
  for (const k of kids()) if (!k.grown) {
    if ((k.hunger ?? 100) < 30 || (k.clean ?? 100) < 30) { addLog(`🍼 ${k.name}가 배고프거나 꼬질꼬질해서 오늘은 못 자랐어요`); continue; }
    const before = kidStage(k); k.g = (k.g || 0) + 1;
    if (k.g >= GROW_KID) k.grown = true;
    const after = kidStage(k);
    if (after !== before) { k.photos = [...(k.photos || []), { st: after, t: Date.now() }]; addLog(after === "kid" ? `🐣 ${k.name}가 꼬마가 됐어요!` : `🌟 ${k.name}가 다 컸어요!`); if (after === "grown") setTimeout(() => askGrown(k), 1500); }
  }
}
function newBaby(force) {
  if (!S?.pet2 && !force) return;
  const par = [S.breed, S.pet2?.breed || S.breed].map(b => sp(b).base || b), b0 = par[Math.floor(Math.random() * 2)];
  const rare = Math.random() < .05 && SPECIES[b0 + "_r"], breed = rare ? b0 + "_r" : b0;
  const k = { id: Date.now().toString(36), name: "", breed, rare: !!rare, born: Date.now(), g: 0, hunger: 90, happy: 90, clean: 90, sleeping: false, acc: {}, photos: [{ st: "baby", t: Date.now() }], parents: [S.name, S.pet2?.name || ""] };
  fam().kids.push(k);
  if (rare) { S.rareKids = [...new Set([...(S.rareKids || []), breed])]; }
  addLog(`🧺 ${S.name}랑 ${S.pet2?.name || ""} 사이에 ${rare ? "🌟 " + sp(breed).short + " " : ""}아기가 태어났어요!`);
  render(); save(true);
  setTimeout(() => nameBaby(k), 900);
}
function nameBaby(k) {
  openModal("🧺 아기가 태어났어!", `<div class="babyHi"><div class="babyArt ${sp(k.breed).base === "frog" || k.breed === "frog" ? "tad" : ""}">${babyArt(k)}</div>
    <p class="mnote"><b>${esc(S.name)}</b>랑 <b>${esc(S.pet2?.name || "")}</b> 사이에 ${k.rare ? `<b class="rareTxt">🌟 ${sp(k.breed).short}</b>가` : `<b>${sp(k.breed).short}</b> 아기가`} 태어났어! 이름을 지어줘 🍼</p>
    <div class="noteRow"><input id="babyName" maxlength="10" placeholder="아기 이름 (최대 10자)"><button class="go" id="babyGo">이름 짓기</button></div>
    <p class="mnote">🍼 아기 ${GROW_BABY}일 → 🐣 꼬마 ${GROW_KID - GROW_BABY}일 → 다 큼 · 아기를 누르면 밥·쓰다듬기·씻기·재우기를 할 수 있어</p></div>`);
  const go = () => { const nm = $("babyName").value.trim().slice(0, 10); if (!nm) { toast("아기 이름을 지어줘!"); return; } if (hasBad(nm)) { toast("그 이름은 쓸 수 없어 🙏"); return; } k.name = nm; addLog(`🍼 아기 이름은 ${nm}!`); closeModal(); render(); save(true); };
  $("babyGo").onclick = go; $("babyName").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
}
function askGrown(k) {
  if (!k || !k.grown || k.kept || !kids().includes(k)) return;
  if (!$("modal").hidden || cityOn || plazaOn) { setTimeout(() => askGrown(k), 5000); return; }   // 다른 창이 열려 있으면 조금 뒤에 다시
  openModal("🌟 다 컸어!", `<div class="babyHi"><div class="babyArt">${sprA(k.breed, false, k.acc)}</div>
    <p class="mnote"><b>${esc(k.name)}</b>가 어엿한 어른이 됐어! 이제 어떻게 할까?</p>
    <div class="grownPick"><button class="go" id="kidKeep">🏠 집에서 계속 키우기<small>가족으로 같이 살아 · 누르면 돌보기</small></button>
    <button class="ghost" id="kidLeave">🏡 독립시키기<small>가족 앨범에 남고 🌻${LEAVE_SEEDS} · 🏅${LEAVE_BADGES}</small></button></div></div>`);
  $("kidKeep").onclick = () => { k.kept = true; addLog(`🏠 ${k.name}는 계속 같이 살기로 했어요`); toast(`🏠 ${k.name}랑 계속 같이 살자!`); closeModal(); render(); save(true); };
  $("kidLeave").onclick = () => {
    const F = fam(); F.kids = F.kids.filter(x => x !== k);
    F.album = [...(F.album || []), { name: k.name, breed: k.breed, born: k.born, t: Date.now() }].slice(-20);
    addSeeds(LEAVE_SEEDS, "family"); S.badges = (S.badges || 0) + LEAVE_BADGES;
    addLog(`🏡 ${k.name}가 독립했어요! 🌻+${LEAVE_SEEDS} 🏅+${LEAVE_BADGES}`); toast(`🏡 ${k.name} 독립! 가끔 놀러 올 거야 🌻+${LEAVE_SEEDS} 🏅+${LEAVE_BADGES}`);
    closeModal(); render(); save(true);
  };
}
/* 그림: 아기·꼬마는 작게 · 개구리 아기는 올챙이 */
const tadArt = rare => art(24, 14, ({ E, R, P }) => { E(8, 7, 6.5, 5.5, "b"); for (let x = 13; x < 23; x++) { const w = Math.max(0, 3 - (x - 13) * .3); R(x, Math.round(7 - w + Math.sin(x * .8)), x, Math.round(7 + w + Math.sin(x * .8)), "t"); } E(6, 5, 1.6, 1.6, "w"); P(6, 5, "k"); E(10, 5, 1.6, 1.6, "w"); P(10, 5, "k"); P(8, 9, "p"); },
  rare ? { b: "#ffd04a", t: "#ffe27a", w: "#ffffff", k: "#1d1d1d", p: "#ff9e9e" } : { b: "#4a6a3a", t: "#6a8a5a", w: "#ffffff", k: "#1d1d1d", p: "#ff9e9e" }, { flat: "wkp" });
function babyArt(k, sleep) {
  const base = sp(k.breed).base || k.breed;
  if (base === "frog" && kidStage(k) === "baby") return tadArt(k.rare);
  return sleep ? sprA(k.breed, true, k.acc) : liveA(k.breed, k.acc);
}
const KID_SCALE = { baby: .5, kid: .72, grown: .9 };
/* 방에 그리기 + 돌아다니기 */
const kidPos = {};
function renderKids() {
  const cage = $("cage"); if (!cage || !S) return;
  let box = $("kidBox"); if (!box) { box = document.createElement("div"); box.id = "kidBox"; cage.appendChild(box); }
  const list = kids(), keep = new Set();
  for (const k of list) {
    keep.add(k.id);
    let el = box.querySelector(`[data-kid="${k.id}"]`);
    if (!el) { el = document.createElement("div"); el.className = "kid"; el.dataset.kid = k.id; el.style.left = (kidPos[k.id] ??= 20 + Math.random() * 50) + "%"; box.appendChild(el); el.addEventListener("click", e => { e.stopPropagation(); openKidRing(k.id); }); }
    const st = kidStage(k), sig = [k.breed, st, k.sleeping, JSON.stringify(k.acc || {})].join("|");
    if (el.dataset.sig !== sig) { el.dataset.sig = sig; el.innerHTML = `<div class="kSpr">${babyArt(k, k.sleeping)}</div><span class="kTag">${st === "baby" ? "🍼" : st === "kid" ? "🐣" : k.rare ? "🌟" : "👪"} ${esc(k.name || "아기")}</span>`; }
    el.style.width = `calc(clamp(64px,10vw,96px) * ${KID_SCALE[st]})`;
    el.classList.toggle("sleep", !!k.sleeping); el.classList.toggle("needy", (k.hunger ?? 100) < 35 || (k.clean ?? 100) < 35 || (k.happy ?? 100) < 35);
    el.classList.toggle("hidden2", !!S.explore && false);
  }
  box.querySelectorAll("[data-kid]").forEach(el => { if (!keep.has(el.dataset.kid)) el.remove(); });
}
let kidWalkT = 0;
function kidWalk() {
  clearTimeout(kidWalkT);
  if (S && !editing) for (const k of kids()) {
    if (k.sleeping || ringKid === k.id || Math.random() < .4) continue;
    const el = document.querySelector(`[data-kid="${k.id}"]`); if (!el) continue;
    const near = Math.random() < .55 ? (parseFloat($("ham").style.left) || 50) + (Math.random() * 16 - 8) : 8 + Math.random() * 70;   // 부모 근처를 졸졸
    kidPos[k.id] = Math.max(4, Math.min(84, near)); el.classList.add("walk"); el.style.left = kidPos[k.id] + "%";
    setTimeout(() => el.classList.remove("walk"), 2400);
  }
  kidWalkT = setTimeout(kidWalk, 3500 + Math.random() * 3500);
}
kidWalkT = setTimeout(kidWalk, 3000);
/* 머리 위 동그라미 돌보기 메뉴 */
let ringKid = null, kidCd = {};
function openKidRing(id) {
  closeKidRing();
  const k = kids().find(x => x.id === id), el = document.querySelector(`[data-kid="${id}"]`); if (!k || !el) return;
  if (!k.name) { nameBaby(k); return; }
  ringKid = id;
  const r = document.createElement("div"); r.className = "kRing"; r.id = "kRing";
  const need = v => (v ?? 100) < 35 ? " need" : "";
  r.innerHTML = `<button data-ka="feed" class="kb kFeed${need(k.hunger)}">🍚<i>밥</i></button><button data-ka="pet" class="kb kPet${need(k.happy)}">💗<i>쓰다듬기</i></button><button data-ka="wash" class="kb kWash${need(k.clean)}">🧼<i>씻기</i></button><button data-ka="sleep" class="kb kSleep">${k.sleeping ? "☀️" : "🌙"}<i>${k.sleeping ? "깨우기" : "재우기"}</i></button>
    ${k.grown && !k.kept ? `<button data-ka="grown" class="kb kGrown">🎓<i>결정하기</i></button>` : ""}
    <div class="kStat">${STAGE_N[kidStage(k)]}${k.grown ? "" : ` · ${kidStage(k) === "baby" ? GROW_BABY - (k.g || 0) : GROW_KID - (k.g || 0)}일 뒤 ${kidStage(k) === "baby" ? "꼬마" : "어른"}`}<br>🍚 ${Math.round(k.hunger ?? 100)} · 💗 ${Math.round(k.happy ?? 100)} · 🧼 ${Math.round(k.clean ?? 100)}</div>`;
  el.appendChild(r); el.classList.add("ringOn");
  { const cr = $("cage").getBoundingClientRect(), rr = r.getBoundingClientRect(), pad = 10; let dx = 0;   // 방 모서리에서 잘리지 않게 안쪽으로 밀기
    if (rr.left < cr.left + pad) dx = cr.left + pad - rr.left; else if (rr.right > cr.right - pad) dx = cr.right - pad - rr.right;
    if (dx) r.style.transform = `translateX(calc(-50% + ${dx}px))`; }
  r.querySelectorAll("[data-ka]").forEach(b => b.onclick = e => { e.stopPropagation(); kidAct(k, b.dataset.ka); });
}
function closeKidRing() { $("kRing")?.remove(); document.querySelectorAll(".kid.ringOn").forEach(x => x.classList.remove("ringOn")); ringKid = null; }
document.addEventListener("click", e => { if (ringKid && !e.target.closest(".kid")) closeKidRing(); });
function kidAct(k, a) {
  const el = document.querySelector(`[data-kid="${k.id}"]`), pop = t => { if (!el) return; const f = document.createElement("div"); f.className = "kFx"; f.textContent = t; el.appendChild(f); setTimeout(() => f.remove(), 1000); };
  if (a === "grown") { closeKidRing(); askGrown(k); return; }
  if (a !== "sleep" && k.sleeping) { toast("쉿… 자고 있어"); return; }
  if (a === "feed") {
    if ((k.hunger ?? 100) >= 98) { toast("배불러서 더 못 먹어~"); return; }
    if (S.seeds < 2) { toast("씨앗이 2개 필요해!"); return; }
    addSeeds(-2, "feed"); if ((k.hunger ?? 100) < 70) gain(careXp(2)); k.hunger = clamp((k.hunger ?? 100) + 35); pop("냠"); mission("feed");
  }
  if (a === "pet") { if (Date.now() < (kidCd.pet || 0)) return; kidCd.pet = Date.now() + 600; if ((k.happy ?? 100) < 70) gain(careXp(1)); k.happy = clamp((k.happy ?? 100) + 10); pop("💗"); mission("pet"); }
  if (a === "wash") { const left = Math.ceil(((kidCd["w" + k.id] || 0) - Date.now()) / 1000); if (left > 0) { toast(`${left}초 뒤에 또 씻길 수 있어`); return; } kidCd["w" + k.id] = Date.now() + 20000; if ((k.clean ?? 100) < 70) gain(careXp(2)); k.clean = clamp((k.clean ?? 100) + 40); pop("🫧"); }
  if (a === "sleep") { k.sleeping = !k.sleeping; k.sleepAt = Date.now(); pop(k.sleeping ? "💤" : "☀️"); }
  closeKidRing(); render(); save();
}
/* 시간 흐름 (아기도 배고파지고 꼬질해져 · 자는 건 1시간 뒤 일어나) */
function decayKids(mBad, cleanMul) {
  for (const k of kids()) {
    k.hunger = clamp((k.hunger ?? 100) - mBad * (k.sleeping ? .05 : .1));
    k.happy = clamp((k.happy ?? 100) - mBad * .08);
    k.clean = clamp((k.clean ?? 100) - mBad * .05 * cleanMul);
    if (k.sleeping && Date.now() - (k.sleepAt || 0) > 60 * 60000) k.sleeping = false;
  }
}
/* 육아 중 보너스 · 북적이면 청결↓ 싸움↑ */
const parenting = () => !!growing();
const careXp = x => Math.round(x * (parenting() ? 1.2 : 1) * (thOn("care") ? 2 : 1));   // v57-9 🐹 돌봄 데이 2배
const crowdClean = () => 1 + .15 * kids().length;
const crowdFight = () => 1 + .2 * kids().length;
function paintFamBar() {
  const tabs = $("petTabs"); if (!tabs || !S) return;
  let bar = $("famBar"); if (!bar) { bar = document.createElement("div"); bar.id = "famBar"; tabs.after(bar); }
  const L = lvl(S.exp).l, n = kids().length;
  if (!S.pet2 && !n) { bar.hidden = true; return; }
  bar.hidden = false;
  if ((S.cage || 1) < 4 && !n) { bar.innerHTML = L < FAM_LV ? `<span class="famHint">🏡 Lv.${FAM_LV}에 가족 방을 열면 아기가 생길 수 있어</span>` : `<button class="famBtn" id="famOpen">🏡 가족 방을 열면 아기가 생길 수 있어 · 조건 보기</button>`; }
  else bar.innerHTML = `<button class="famBtn" id="famOpen">👪 우리 가족 ${n}${kids().some(k => k.grown && !k.kept) ? " · 🎓 다 큰 아이가 기다려!" : ""}${growing() ? " · 🍼 육아 중 (안 싸우고 돌보기 +20%)" : babyReady() ? " · 💞 아기가 올지도?" : ""} · 조건 보기</button>`;
  $("famOpen")?.addEventListener("click", () => { const g = kids().find(k => k.grown && !k.kept); g ? askGrown(g) : openFamily(); });
}
/* 👪 가족 정보 */
function openFamily() {
  if (!S) return;
  const conds = famConds(), ready = babyReady(), list = kids(), F = fam();
  openModal("👪 우리 가족", `${list.length ? `<div class="famList">${list.map(k => `<div class="famK"><span class="famA">${babyArt(k)}</span><b>${esc(k.name || "아기")}${k.rare ? ` <i class="rareTxt">🌟 ${sp(k.breed).short}</i>` : ""}</b><small>${STAGE_N[kidStage(k)]}${k.grown ? "" : ` · 자란 날 ${k.g || 0}/${GROW_KID}`}</small>
      <div class="famPh">${(k.photos || []).map(ph => `<span title="${new Date(ph.t).toLocaleDateString("ko-KR")}"><i style="width:${ph.st === "baby" ? 22 : ph.st === "kid" ? 30 : 38}px">${(sp(k.breed).base || k.breed) === "frog" && ph.st === "baby" ? tadArt(k.rare) : spr(k.breed)}</i><em>${{ baby: "아기", kid: "꼬마", grown: "어른" }[ph.st]}</em></span>`).join("")}</div></div>`).join("")}</div>` : `<p class="mnote">아직 아기가 없어 🍼</p>`}
    <h4 class="fiH">🍼 아기가 생기는 조건 <small>매일 어제를 확인해서 ${(babyP() * 100).toFixed(2).replace(/\.?0+$/, "")}%</small></h4>
    <ul class="famCond">${conds.map(([n, ok]) => `<li class="${ok ? "ok" : "no"}">${ok ? "✅" : "⬜"} ${n}</li>`).join("")}</ul>
    <p class="mnote">${ready ? "지금 아기가 생길 수 있는 상태야! 오늘 둘 다 행복 80 이상으로 지내고 안 싸우면 내일 아침에 확률이 생겨 💞" : (S.cage || 1) < 4 ? `🏡 Lv.${FAM_LV}에 가족 방(🛒 상점 → 확장)을 열면 아기가 생길 수 있어` : growing() ? "지금 크고 있는 아기가 다 커야 다음 아기가 생겨" : kids().length >= KID_MAX ? "가족 자리가 꽉 찼어 · 다 큰 아이를 독립시키면 다시 생길 수 있어" : "위 조건을 채우면 아기가 생길 수 있어"}${isSoloPair() ? " · 혼자 지내는 습성이라 확률이 반이야" : ""}</p>
    <h4 class="fiH">🌟 희귀 아기 도감 <small>${(S.rareKids || []).length} / ${Object.keys(RARE_PAL).length}</small></h4>
    <div class="famAlbum">${Object.keys(RARE_PAL).map(b => (S.rareKids || []).includes(b + "_r") ? `<span><i>${spr(b + "_r")}</i>${sp(b + "_r").short}</span>` : `<span class="no"><i>${spr(b)}</i>???</span>`).join("")}</div>
    ${(F.album || []).length ? `<h4 class="fiH">🏡 독립한 아이들</h4><div class="famAlbum">${F.album.map(a => `<span><i>${spr(a.breed)}</i>${esc(a.name)}</span>`).join("")}</div>` : ""}`);
}
/* =========================================================
   💢 가끔 티격태격 (둘 다 깨어 있고 바닥에 있을 때)
   행복이 낮을수록 더 자주 싸움 · 싸우면 둘 다 행복 -5 + 기록
   ========================================================= */
let lastFight = 0, fighting = false;
const FIGHT_LINES = ["간식 내 거야!", "자리 비켜!", "흥!", "내가 먼저 왔거든?", "쳇바퀴 내 차례야!"];
function canFight() {
  const h = $("ham"), h2 = $("ham2");
  if (!S?.pet2 || fighting || editing || S.sleeping || S.pet2.sleeping || S.explore || S.pet2.explore || !walking) return false;
  if (h.classList.contains("running") || h.classList.contains("inHouse") || h2.hidden) return false;
  if (!$("modal").hidden || document.hidden || (typeof cityOn !== "undefined" && cityOn) || (typeof plazaOn !== "undefined" && plazaOn)) return false;   // 미니게임·창 열려 있을 땐 안 싸움
  if ((parseFloat(h.style.bottom) || HOME_B) > HOME_B + 1) return false;        // 다락·쳇바퀴 위면 패스
  return Date.now() - lastFight > 30 * 60 * 1000;                                // v22: 싸운 뒤 30분은 안 싸움
}
function fightCheck() {
  if (!canFight()) return;
  const avg = (S.happy + S.pet2.happy) / 2;
  if (parenting()) return;                                                        // v34: 육아 중엔 안 싸워
  const chance = (avg < 40 ? .35 : avg < 70 ? .18 : .08) * (BUDDY[groupOf(S.breed)]?.solo ? 1.6 : 1) * crowdFight();   // v33: 혼자 지내는 습성이면 더 자주                          // 1분마다 확률 체크
  if (Math.random() < chance) startFight();
}
setInterval(fightCheck, 60 * 1000);
function startFight() {
  fighting = true; lastFight = Date.now();
  clearTimeout(walkT); clearTimeout(walk2T);
  const h = $("ham"), h2 = $("ham2");
  const a = parseFloat(h.style.left) || 50, b = parseFloat(h2.style.left) || 30;
  const mid = Math.max(14, Math.min(70, (a + b) / 2)), left = a <= b;
  h.classList.add("walk"); h2.classList.add("walk");
  moveHam(mid + (left ? -5 : 5), HOME_B, 1.6);
  h2.style.transitionDuration = "1.6s"; h2.style.left = (mid + (left ? 5 : -5)) + "%";
  setTimeout(() => {
    h.classList.remove("walk"); h2.classList.remove("walk");
    h.classList.add("fighting"); h2.classList.add("fighting");
    const fx = $("fightFx");
    fx.style.left = `calc(${mid}% + ${h.getBoundingClientRect().width / 2}px)`; fx.hidden = false;
    fx.querySelector("b").textContent = FIGHT_LINES[Math.floor(Math.random() * FIGHT_LINES.length)];
    setTimeout(() => {
      fx.hidden = true; h.classList.remove("fighting"); h2.classList.remove("fighting");
      S.happy = clamp(S.happy - 5); S.pet2.happy = clamp(S.pet2.happy - 5); famFought();
      addLog(`💢 ${S.name}랑 ${S.pet2.name}가 티격태격 싸웠어요… 둘 다 행복 -5`);
      if ($("modal").hidden && !document.body.classList.contains("inCity")) toast(`💢 ${S.name}랑 ${S.pet2.name}가 싸웠어! 쓰다듬어서 달래줘`);   // 게임 중이면 기록에만
      render(); save();
      h.classList.add("walk"); h2.classList.add("walk");                          // 삐져서 서로 반대쪽으로
      moveHam(Math.max(6, mid + (left ? -22 : 22)), HOME_B, 2.5);
      h2.style.transitionDuration = "2.5s"; last2 = Math.min(78, Math.max(6, mid + (left ? 22 : -22))); h2.style.left = last2 + "%";
      setTimeout(() => {
        h.classList.remove("walk"); h2.classList.remove("walk"); fighting = false;
        walkT = setTimeout(walkLoop, 4000); walk2T = setTimeout(walk2, 6000);
      }, 2500);
    }, 2600);
  }, 1600);
}

/* 둘째 입양 화면 */
function openAdopt2() {
  if (S.pet2) return;
  if (SOLO[S.breed]) { openModal("🐣 둘째 입양", `<p class="mnote">${SOLO[S.breed]}. 그래서 ${esc(S.name)}랑은 다른 친구를 같이 키울 수 없어 🥲</p><p class="mnote">✨ 특별 상점의 <b>동물 변경권</b>으로 같이 살 수 있는 동물로 바꾸면 둘째를 들일 수 있어.</p>`); return; }
  if (!canAdopt2()) {
    openModal("🐣 둘째 입양", `<p class="mnote">둘째는 <b>Lv.${ADOPT2_LV}</b>이 되거나, ✨ 특별 상점의 <b>둘째 입양권</b>(🏅${SPECIALS.adopt2.badges} 또는 🌻${SPECIALS.adopt2.seeds})이 있으면 데려올 수 있어.</p>
      <div class="mrow"><button class="go" id="toSpecial">✨ 특별 상점 가기</button></div>`);
    $("toSpecial").onclick = () => shopAt(null, "", "special"); return;
  }
  const g = groupOf(S.breed), list = BUDDY[g].list;
  let pick2 = list[0];
  const draw = () => {
    openModal("🐣 둘째 입양", `<p class="mnote">${esc(S.name)}(${sp(S.breed).n})랑은 <b>${BUDDY[g].n}</b>끼리만 같이 살 수 있어. ${BUDDY[g].why}!</p>
      <div class="devGrid">${list.map(k => `<button data-k2="${k}" class="${k === pick2 ? "on" : ""}"><span>${spr(k)}</span>${sp(k).short}</button>`).join("")}</div>
      <div class="noteRow" style="margin-top:12px"><input id="name2" maxlength="10" placeholder="둘째 이름 (최대 10자)"><button class="go" id="adopt2Go">입양하기</button></div>
      <p class="mnote" style="margin-top:8px">씨앗·레벨·가구는 같이 쓰고, 배부름·행복 같은 상태랑 성격은 따로야. 위쪽 탭에서 돌볼 아이를 바꿔.</p>`);
    $("mBody").querySelectorAll("[data-k2]").forEach(b => b.onclick = () => { const nm = $("name2").value; pick2 = b.dataset.k2; draw(); $("name2").value = nm; });
    $("adopt2Go").onclick = () => {
      const nm = $("name2").value.trim().slice(0, 10);
      if (!nm) { toast("둘째 이름을 지어줘!"); $("name2").focus(); return; }
      const ks = Object.keys(TRAITS);
      S.swapped = false;
      S.pet2 = { name: nm, breed: pick2, trait: ks[Math.floor(Math.random() * ks.length)], hunger: 80, happy: 90, clean: 90, energy: 100, born: Date.now(), sleeping: false, acc: {} };
      if (lvl(S.exp).l < ADOPT2_LV) { S.adopt2Ticket = false; S.pet2.tk = 1; }   // 입양권 사용 (v57-26: 입양권으로 왔다는 표시)
      addLog(`🐣 둘째 ${nm}(이)가 가족이 됐어요! 성격은 ${S.pet2.trait}`);
      closeModal(); render(); save(true); drawRank();
      toast(`🐣 ${nm}(이)가 왔어! ${S.name}랑 사이좋게 지낼 거야`);
    };
  };
  draw();
}

/* =========================================================
   v17 🎁 보물 상자 고르기 (하루 3번 · 무료)
   ========================================================= */
const CHEST_MAX = 3;
const chestLeft = () => CHEST_MAX - (S.chest?.day === today() ? S.chest.n : 0);
PROPS.chest = open => art(22, 18, ({ R, E, P }) => {
  if (open) { R(2, 0, 19, 4, "L"); R(3, 1, 18, 3, "l"); E(11, 7.5, 7, 2.5, "g"); }   // 열린 뚜껑 + 빛
  else { E(11, 6, 9.5, 5, "l", (x, y) => y <= 6); R(2, 4, 19, 6, "l"); R(2, 5, 19, 6, "L"); }
  R(2, 7, 19, 17, "b"); R(2, 7, 19, 8, "B"); R(2, 12, 19, 12, "B");
  R(10, 5, 11, 13, "y"); P(10, 10, "k"); P(11, 10, "k");
}, { l: "#c98a6b", L: "#a86a4d", b: "#e8a96b", B: "#c98a6b", y: "#ffd27a", k: "#6b4231", g: "#fff3a8" }, { flat: "gk" });
function rollChest() {                                   // 상자 1개 안에 든 것
  const r = Math.random(), L = lvl(S.exp).l;
  if (r < .16) return { t: "none", txt: "꽝… 빈 상자 💨" };
  if (r < .56) { const n = [5, 6, 8, 10][Math.floor(Math.random() * 4)]; return { t: "seed", n, txt: `🌻 씨앗 ${n}개` }; }
  if (r < .76) { const n = [8, 10, 15][Math.floor(Math.random() * 3)]; return { t: "xp", n, txt: `⭐ 경험치 ${n}` }; }
  if (r < .90) return { t: "seed", n: 25, txt: "🌻 씨앗 25개! 대박" };
  if (r < .96) return { t: "energy", n: 10, txt: "🥤 기운 +10" };
  const pool = [...DECOS.filter(d => !d.ex && (!d.sp || mySpGroups().has(d.sp)) && d.lv <= L && !(S.owned || []).includes(d.k)).map(d => ({ kind: "furn", k: d.k, n: d.n })),
                ...Object.entries(ACCS).filter(([k, a]) => !a.ex && a.lv <= L && !(S.accOwned || []).includes(k)).map(([k, a]) => ({ kind: "acc", k, n: a.n }))];
  const it = pool[Math.floor(Math.random() * pool.length)];
  return it ? { t: "item", it, txt: `✨ ${it.n} 발견!!` } : { t: "seed", n: 30, txt: "🌻 씨앗 30개! 초대박" };
}
function applyPrize(p, src = "chest") {
  if (p.t === "seed") addSeeds(p.n, src);
  if (p.t === "xp") gain(gx(p.n));
  if (p.t === "energy") S.energy = clamp(S.energy + p.n);
  if (p.t === "item") { if (p.it.kind === "furn") S.owned = [...(S.owned || []), p.it.k]; else S.accOwned = [...(S.accOwned || []), p.it.k]; }
}
function gChest() {
  if (chestLeft() <= 0) { toast("오늘 보물 상자는 다 열었어! 내일 또 와 🌙"); return; }
  const prizes = [rollChest(), rollChest(), rollChest()];
  let picked = false;
  openModal("🎁 보물 상자 고르기", `<p class="mnote">상자 3개 중에 하나만 골라! 꽝도 있어 두근두근 (오늘 남은 기회 <b>${chestLeft()}</b>/${CHEST_MAX})</p>
    <div class="chests">${prizes.map((_, i) => `<button class="chest" data-c="${i}" aria-label="${i + 1}번 상자"><span class="cArt">${prop("chest", 0)}</span><span class="cTxt"></span></button>`).join("")}</div>
    <p class="tMsg" id="chMsg">&nbsp;</p><div class="mrow" id="chRow" hidden><button class="go" id="chAgain">한 번 더</button><button class="ghost" id="chBack">미니게임 목록</button></div>`);
  $("mBody").querySelectorAll(".chest").forEach(b => b.onclick = () => {
    if (picked) return; picked = true;
    const i = +b.dataset.c, p = prizes[i];
    S.chest = { day: today(), n: (S.chest?.day === today() ? S.chest.n : 0) + 1 };
    b.classList.add("shake");
    setTimeout(() => {
      b.classList.remove("shake"); b.classList.add("opened", p.t === "none" ? "miss" : "hit");
      b.querySelector(".cArt").innerHTML = prop("chest", 1); b.querySelector(".cTxt").textContent = p.txt;
      applyPrize(p); mission("game");
      addLog(`🎁 보물 상자: ${p.txt}`);
      $("chMsg").textContent = p.t === "none" ? "아쉽다! 다음엔 꼭…" : `🎉 ${p.txt}`;
      setTimeout(() => {                                   // 나머지 상자도 살짝 공개
        $("mBody").querySelectorAll(".chest").forEach((o, j) => { if (j !== i) { o.classList.add("opened", "peek"); o.querySelector(".cArt").innerHTML = prop("chest", 1); o.querySelector(".cTxt").textContent = prizes[j].txt; } });
        $("chRow").hidden = false;
        $("chAgain").textContent = chestLeft() > 0 ? `한 번 더 (${chestLeft()}번 남음)` : "오늘은 끝! 돌아가기";   // v46: 다 열면 누르면 목록으로
      }, 700);
      render(); save(true);
    }, 700);
  });
  $("chAgain").onclick = () => chestLeft() > 0 ? gChest() : openGames();
  $("chBack").onclick = () => openGames();
}

/* =========================================================
   v17 🌻 해바라기 룰렛 (하루 1번 · 무료)
   ========================================================= */
const WHEEL = [
  { txt: "🌻 5",   c: "#ffe9a8", w: 22, p: { t: "seed", n: 5,  txt: "씨앗 5개" } },
  { txt: "⭐ 10",  c: "#d9f2ea", w: 18, p: { t: "xp",   n: 10, txt: "경험치 10" } },
  { txt: "🌻 15",  c: "#ffd9cf", w: 16, p: { t: "seed", n: 15, txt: "씨앗 15개" } },
  { txt: "💨 꽝",  c: "#eee4df", w: 12, p: { t: "none", txt: "꽝…" } },
  { txt: "🥤 +10", c: "#d9ecff", w: 10, p: { t: "energy", n: 10, txt: "기운 +10" } },
  { txt: "🌻 30",  c: "#ffe9a8", w: 10, p: { t: "seed", n: 30, txt: "씨앗 30개!" } },
  { txt: "⭐ 30",  c: "#d9f2ea", w: 8,  p: { t: "xp",   n: 30, txt: "경험치 30!" } },
  { txt: "🌻 100", c: "#ffcf3f", w: 4,  p: { t: "seed", n: 100, txt: "씨앗 100개!!! 잭팟" } }
];
function wheelSVG() {
  const N = WHEEL.length, R = 100, seg = 360 / N;
  const pt = a => [R + R * Math.sin(a * Math.PI / 180), R - R * Math.cos(a * Math.PI / 180)];
  return `<svg viewBox="0 0 200 200" class="wheelSvg" id="wheelSvg">${WHEEL.map((w, i) => {
    const [x1, y1] = pt(i * seg), [x2, y2] = pt((i + 1) * seg), mid = i * seg + seg / 2;
    return `<path d="M100 100 L${x1} ${y1} A100 100 0 0 1 ${x2} ${y2} Z" fill="${w.c}" stroke="#c98a6b" stroke-width="1.5"/>
      <text x="100" y="30" transform="rotate(${mid} 100 100)" text-anchor="middle" font-family="Jua, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif" font-size="13" fill="#4a2c25">${w.txt}</text>`;
  }).join("")}<circle cx="100" cy="100" r="16" fill="#ffd27a" stroke="#c98a6b" stroke-width="3"/><circle cx="100" cy="100" r="5" fill="#6b4231"/></svg>`;
}
/* =========================================================
   v30 📅 출석 달력 (해바라기 룰렛 대신) — 그날 칸에만 도장 · 놓친 날은 못 받아
   S.cal = { m: "202612", d: [도장 찍은 날짜들] }
   ========================================================= */
const monKey = (d = new Date()) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;
const calDone = () => S?.cal?.m === monKey() && (S.cal.d || []).includes(new Date().getDate());
function calPrize(day, mon, last) {                       // mon: 0~11
  if (mon === 11) {                                       // 🎄 12월 크리스마스 특별판
    if (day === 24) return { t: "acc", k: "treeband", i: "🎄", txt: "트리 머리띠 (한정)" };
    if (day === 25) return { t: "seed", n: 100, i: "🎁", txt: "씨앗 100개!" };
    if (day === 31) return { t: "seed", n: 50, i: "🎆", txt: "씨앗 50개" };
  }
  if (day === last) return { t: "seed", n: 50, i: "🎉", txt: "씨앗 50개" };
  if (day % 7 === 0) return { t: "badge", n: 1, i: "🏅", txt: "뱃지 1개" };
  if (day % 5 === 0) return { t: "xp", n: 30, i: "⭐", txt: "경험치 30" };
  if (day % 3 === 0) return { t: "energy", n: 20, i: "🥤", txt: "기운 +20" };
  return day % 2 ? { t: "seed", n: 10, i: "🌻", txt: "씨앗 10개" } : { t: "seed", n: 15, i: "🌻", txt: "씨앗 15개" };
}
function giveCalPrize(p) {
  tut("cal");
  if (p.t === "seed") addSeeds(p.n, "cal");
  if (p.t === "xp") gain(p.n);
  if (p.t === "energy") S.energy = clamp(S.energy + p.n);
  if (p.t === "badge") S.badges = (S.badges || 0) + p.n;
  if (p.t === "acc" && !(S.accOwned || []).includes(p.k)) S.accOwned = [...(S.accOwned || []), p.k];
}
function openCal(justStamped) {
  if (!S) return;
  const now = new Date(), y = now.getFullYear(), mo = now.getMonth(), td = now.getDate(), mk = monKey(now);
  if (S.cal?.m !== mk) S.cal = { m: mk, d: [] };
  const last = new Date(y, mo + 1, 0).getDate(), first = new Date(y, mo, 1).getDay(), got = new Set(S.cal.d);
  const xmas = mo === 11;
  let cells = Array.from({ length: first }, () => `<div class="calC empty"></div>`).join("");
  for (let d = 1; d <= last; d++) {
    const p = calPrize(d, mo, last), isT = d === td, has = got.has(d), past = d < td;
    cells += `<div class="calC${isT ? " today" : ""}${has ? " got" : ""}${past && !has ? " miss" : ""}${p.t === "acc" || (xmas && d === 25) ? " big" : ""}${isT && !has ? " can" : ""}" data-cd="${d}">
      <span class="cdN">${d}</span><span class="cdI">${p.t === "acc" ? sprA(S.breed, false, { hat: p.k }) : p.i}</span><small>${p.txt}</small>
      ${has ? `<i class="stamp${justStamped === d ? " pop" : ""}">🐾</i>` : ""}</div>`;
  }
  openModal(`📅 ${mo + 1}월 출석 달력${xmas ? " 🎄" : ""}`, `<div class="calHd"><span>${xmas ? "🎄 <b>24일</b> 트리 머리띠 · <b>25일</b> 🌻100" : "매일 도장 찍고 선물 받기"}</span><b class="calN">🐾 ${got.size}번</b></div>
    <button class="calDay" id="calDay">${DAY_TH[dayThI()].i} 오늘은 <b>${DAY_TH[dayThI()].n}</b> · ${DAY_TH[dayThI()].d} <i>›</i></button>
    <div class="cal${xmas ? " xmas" : ""}"><div class="calW">${["일", "월", "화", "수", "목", "금", "토"].map(w => `<b>${w}</b>`).join("")}</div><div class="calG">${cells}</div></div>
    <p class="tMsg" id="calMsg">${got.has(td) ? `✅ 오늘 도장 찍었어! 내일 또 와` : "오늘 칸을 눌러서 도장 쾅! 🐾"}</p>
    <div class="mrow"><button class="${got.has(td) ? "ghost" : "go"} big" id="calGo">${got.has(td) ? "내일 또 만나 🌙" : "🐾 오늘 도장 찍기"}</button></div>`);
  const stamp = () => {
    if (S.cal.m !== monKey() || S.cal.d.includes(td)) return;
    S.cal.d = [...S.cal.d, td];
    const p = calPrize(td, mo, last); giveCalPrize(p); mission("game");
    addLog(`📅 ${mo + 1}월 ${td}일 출석 도장! ${p.i} ${p.txt}`);
    render(); save(true); paintCalDot();
    openCal(td);
    setTimeout(() => { if ($("calMsg")) $("calMsg").innerHTML = `🎉 도장 쾅! <b>${p.i} ${p.txt}</b>${p.t === "acc" ? " · 🎀 옷장에서 씌워줘!" : ""}`; }, 450);
  };
  $("calGo").onclick = () => got.has(td) ? closeModal() : stamp();   // v42: 도장 찍은 뒤엔 '내일 또 만나'로 창 닫기
  $("calDay").onclick = () => { menuBack = () => openCal(); openDayTh(); };
  requestAnimationFrame(fitCal);
  $("mBody").querySelector(".calC.can")?.addEventListener("click", stamp);
}
// v58-41 📅 폰: 달력 아래 남는 여백만큼 칸을 키워서 꽉 차게
function fitFill(sel, rows, maxAdd) {      // v59-5: 창 아래 남는 높이를 목록 칸에 나눠주기 (폰)
  const mb = $("mBody"); if (!mb || !isPhone()) return; const items = mb.querySelectorAll(sel); if (!items.length) return;
  const box = mb.closest(".mbox") || mb, last = mb.lastElementChild;
  const extra = Math.floor(Math.min(box.getBoundingClientRect().bottom, innerHeight) - last.getBoundingClientRect().bottom - 18);
  if (extra > 4) { const add = Math.min(maxAdd, Math.floor(extra / rows / 2)); items.forEach(li => { li.style.paddingTop = li.style.paddingBottom = `calc(10px + ${add}px)`; }); }
}
function fitCal() {
  const g = $("mBody")?.querySelector(".calG"); if (!g || !isPhone()) return;
  const mb = $("mBody"), box = mb.closest(".mbox") || mb, rows = Math.ceil(g.children.length / 7), lastEl = mb.lastElementChild;
  const extra = Math.floor(Math.min(box.getBoundingClientRect().bottom, innerHeight) - lastEl.getBoundingClientRect().bottom - 18);
  if (extra > 4) g.style.setProperty("--calAdd", Math.min(46, Math.floor((extra - 6) / rows)) + "px");
  else g.style.removeProperty("--calAdd");
}
/* v36: 날짜가 바뀌면 출석 달력 자동으로 (하루 한 번 · 설정에서 끌 수 있어) */
let calAutoOn = (() => { try { return localStorage.getItem("calAuto") !== "0"; } catch (e) { return true; } })();
function maybeAutoCal() {
  if (!S || !calAutoOn || calDone() || maintLock) return;
  let seen = ""; try { seen = localStorage.getItem("calAutoDay") || ""; } catch (e) { }
  if (seen === dayKey()) return;
  if (!$("modal").hidden || plazaOn || cityOn || editing) { setTimeout(maybeAutoCal, 4000); return; }   // 다른 창 닫히면
  try { localStorage.setItem("calAutoDay", dayKey()); } catch (e) { }
  openCal();
}
function paintCalDot() { const d = $("calDot"); if (d) d.hidden = !S || calDone(); const n = $("calNew"); if (n) n.hidden = !S || calDone(); }
function gRoulette() {
  const done = S.rouletteDay === today();
  openModal("🌻 해바라기 룰렛", `<p class="mnote">하루 1번 무료! ${done ? "오늘은 이미 돌렸어. 내일 또 와 🌙" : "돌려서 선물 받아가!"}</p>
    <div class="wheelBox"><span class="wheelPin">▼</span>${wheelSVG()}</div>
    <p class="tMsg" id="rMsg">&nbsp;</p>
    <div class="mrow"><button class="go big" id="spin" ${done ? "disabled" : ""}>${done ? "내일 또 돌려줘" : "🌀 돌리기"}</button></div>`);
  $("spin").onclick = () => {
    if (S.rouletteDay === today()) return;
    $("spin").disabled = true;
    const total = WHEEL.reduce((a, w) => a + w.w, 0);
    let r = Math.random() * total, idx = 0;
    while (r >= WHEEL[idx].w) { r -= WHEEL[idx].w; idx++; }
    const seg = 360 / WHEEL.length, target = 360 * 6 + (360 - (idx * seg + seg / 2)) + (Math.random() - .5) * seg * .6;
    S.rouletteDay = today(); save(true);                    // 새로고침 꼼수 방지: 돌리는 순간 저장
    const svg = $("wheelSvg"); svg.style.transition = "transform 4s cubic-bezier(.17,.67,.2,1)"; svg.style.transform = `rotate(${target}deg)`;
    setTimeout(() => {
      const p = WHEEL[idx].p; applyPrize(p); mission("game");
      addLog(`🌻 룰렛: ${p.txt}`);
      $("rMsg").textContent = p.t === "none" ? "꽝… 내일은 꼭 터진다!" : `🎉 ${p.txt}`;
      $("spin").textContent = "내일 또 돌려줘";
      render(); save(true);
    }, 4100);
  };
}

/* =========================================================
   v17 🆕 최근 업데이트 3개
   ========================================================= */
const CHANGELOGS = [
  { v: "v60", items: [
    "🏙 도시가 가게 · 마을 · 놀거리 탭으로 바뀌었어요 (옆으로 밀어서 넘기기)",
    "🌱 베란다가 텃밭으로 바뀌었어요",
    "🛋 가구 14종 (공용 7 · 동물 전용 7)",
    "🍳 도시에 햄찌 식당 오픈! (간식은 씨앗 마트 안으로)",
  ] },
  { v: "v59", items: [
    "📚 도감이 1권 · 2권 · 🌸 계절로 나뉘었어요",
    "🪱 낚시 용품점에 미끼 가게 (지렁이 · 새우 · 떡밥)",
    "🏷 칭호 15개 추가",
  ] },
  { v: "v58", items: [        // v58-49: 짧고 중요한 것만
    "📱 폰은 스크롤 없이 한 화면 (메인 · 광장)",
    "🌱 베란다 텃밭 (Lv.3부터)",
    "🎀 옷장 · 🛋 꾸미기 새 화면",
    "🎒 가방: 요리 · 드링크를 담아두고 꺼내 먹기 (칸 늘리기)",
    "🏆 아래 탭에 랭킹 · 낚시 대회 특별상 2개",
    "💬 햄찌 말풍선",
    "🛠 작은 오류 수정",
  ] },
  { v: "v57", items: [
    "🎄 광장에 크리스마스 소원 트리! 트리를 누르고 포스트잇에 소원을 적어 붙여요 (처음 붙이면 🌻 +20)",
    "🌅 방 창밖이 시간 따라 바뀌어요 · 아침 햇살 · 낮 · 노을 · 밤",
    "🧸 쳇바퀴 · 건초 · 물병 · 밥그릇을 누르면 햄찌가 달려가서 놀아요",
    "🐣 새내기 7일 미션 선물이 더 커졌어요 · 졸업하면 🪴 새싹 화분 한정 가구까지!",
    "📅 요일마다 특별한 날! 월 낚시 · 화 알바 · 수 곤충 · 목 텃밭 · 금 쇼핑 · 토 놀이 · 일 돌봄 보너스",
    "🥈🥇 도감 단계: 같은 물고기 · 곤충을 많이 모으면 은빛 · 금빛 도감 (🪙 보너스)",
    "🏷 칭호! 기록을 모으면 열리고, 골라 달면 이름 위 · 광장 · 랭킹에 보여요 (메뉴 → 칭호)",
    "📒 방명록이 📮 한마디 · 🐾 다녀감 · ✍️ 내가 남긴 한마디로 나뉘었어요 · 내 방명록은 처음엔 나만 보고, 원하면 모두/친구에게 공개할 수 있어요",
    "🛡 조작 방지를 더 단단하게 했어요 · 짧은 시간에 너무 많이 늘어나는 기록은 저장되지 않아요",
    "🙋 자기소개 카드: 이름 · 생년월일을 한 번 알려주면 🌻 +30 · 생일날엔 햄찌가 🎂 깜짝 선물 (운영자만 보고 친구들한테는 별명만 보여요)",
  ] },
  { v: "v56", items: [
    "🦋 곤충 업데이트! 🏙 도시 → 🚏 버스 정류장 → 🦋 꽃나비 숲에서 잠자리채로 톡! 곤충 18종 (낮 · 밤 · 계절마다 달라요) · 처음 잡으면 🪙 보너스",
    "📖 곤충 도감 (☰ 메뉴 → 📖 도감 · 🏛 박물관) · 6 · 12 · 18종 모으면 보상",
    "🫙 곤충 가방: 잡은 곤충을 🪙 코인으로 팔기 · 🖼 표본 액자(나비 · 풍뎅이 · 전설) 만들어서 방 벽에 걸기",
    "🏆 평일(월~금) 곤충 채집 대회 · 주말엔 낚시 대회 · 친구 순위와 보상",
    "🚏 버스 정류장이 🎣 낚시 여행 · 🦋 곤충 채집 여행으로 나뉘었어요",
    "🏆 깜짝 대회! 운영자가 여는 낚시 · 곤충 대회가 생겼어요 · 우승하면 📬 선물함으로 보상",
    "📱 휴대폰에서는 창이 화면 전체로 열려요 (앱처럼) · 왼쪽 위 ‹ 로 뒤로 가기 · 짧은 알림은 가운데 작은 팝업으로",
    "🎣 낚시터가 입체적으로! 하늘 · 언덕 · 물가 · ❄️ 얼음 구멍 새 그림 · 🚏 낚시 여행 카드에 물고기가 퐁퐁",
    "💰 물고기 10마리씩 팔기 · 🏙 건물 안 화면에서 뒤로 가면 건물 메뉴로 돌아가요 · 🖼 벽지 · 바닥 👀 미리보기 버튼 새 모양",
    "🌳 꽃나비 숲 새 단장! 나무 · 꽃밭 · 구름 (밤엔 별 · 반딧불) · 달팽이 · 개미는 풀밭에서 엉금엉금 · 지금 만날 수 있는 곤충 한눈에",
    "🛠 작은 오류 수정",
  ] },
  { v: "v55-6", items: [
    "😊 햄찌 표정이 생겼어요! 배고프면 시무룩 · 졸리면 꾸벅 · 쓰다듬으면 하트 눈 · 아프면 빙글빙글 · 더러우면 찡그림 (모든 동물)",
    "📘 처음 가는 곳은 그림 안내가 한 번 떠요: 🏞 광장 · 🏙 도시 · 🎨 꾸미기 · 🌻 텃밭",
  ] },
  { v: "v55-5", items: [
    "📘 처음 하는 놀이는 그림 가이드가 한 번 떠요 (🎣 낚시 · 🎮 미니게임 14가지) · ❓ 버튼으로 언제든 다시 보기",
    "📖 도움말에 새 장: 🚏 버스 여행 · 🎫 시즌 패스 · 알바 · 💰 코인 · 씨앗 (도시 · 낚시 · 미니게임 장도 최신으로)",
  ] },
  { v: "v55-3", items: [
    "🏠 우리 집 아래 바로가기를 꼭 필요한 것만 남기고 정리 · ☰ 메뉴를 놀기 · 친구 · 기록 묶음으로 정리 (📖 도감은 한곳에)",
    "🛠 서버 점검 중일 때 로딩 화면에 멈춰 있지 않고 점검 안내가 바로 보여요",
  ] },
  { v: "v55-2", items: [
    "💰 코인·씨앗 내역: 위쪽 🌻·🪙 칩을 누르면 최근 14일 동안 어디서 벌고 어디에 썼는지 그래프로",
  ] },
  { v: "v55", items: [
    "📱 플레이 스토어 앱 준비: 앱에서는 휴대폰에 있는 구글 계정으로 바로 로그인",
  ] },
  { v: "v54", items: [
    "🏠 햄찌 키우기 새 주소: hamzzi-pet.web.app (예전 주소로 들어와도 새 주소로 옮겨져요 · 처음 한 번은 다시 로그인해 주세요)",
  ] },
  { v: "v53", items: [
    "📱 플레이 스토어 앱 준비: 앱에서 구글 로그인이 더 잘 되게 · 앱 아이콘 꾹 누르면 '도시 가기' 바로가기",
    "📱 좁은 휴대폰에서 도시 위쪽 버튼이 잘리던 것 고침",
  ] },
  { v: "v52", items: [
    "💼 알바 체험: 🏙 도시 💼 알바 구인소에서 빵집 · 카페 · 수산시장 · 경찰 · 소방 · 군인 알바 (하루 3번 · 직업 옷 세트를 입으면 +50%)",
    "🎫 시즌 패스(무료): 놀면서 ⭐ 별을 모으면 30단계 보상 · 12월 30단계는 한정 ❄️ 눈꽃 티아라",
  ] },
  { v: "v51", items: [
    "🔊 효과음(냠냠 · 코인 띵 · 레벨 업 · 선물 · 낚시 · 버스)과 📳 진동이 생겼어요 — ⚙️ 설정에서 켜고 끄거나 소리 크기 · 진동 세기를 바꿀 수 있어요",
    "💝 3일 넘게 못 오셨다면 '보고 싶었어요!' 복귀 선물을 드려요 · ⭐ Lv.10이 되면 별점을 부탁드려요",
    "📱 노치 · 펀치홀 화면에서도 위쪽이 가려지지 않아요",
  ] },
  { v: "v50", items: [
    "🍽 밥 먹을 때 볼 빵빵 오물오물 · 🐾 걸을 때 콩콩 발걸음 · 💤 심심하면 하품/기지개/세수/빙글/점프 혼잣놀이",
    "🎉 레벨 업 축하 화면 · 🎁 선물 상자 열기 · 🛋 가구 놓으면 뿅! · 🐟 물고기 낚으면 펄쩍",
    "🪙🌻 코인·씨앗 받으면 위쪽에 +N 이 둥실 · 🚌 도시 갈 땐 버스 타고 출발 · 🎡 쳇바퀴 로딩 화면 · 빈 화면 햄찌 그림",
    "🐢 설정에서 '움직임 줄이기'를 켜면 대부분 연출을 건너뛰어요",
  ] },
  { v: "v49", items: [
    "📔 햄찌 일기장! 오늘 한 일을 우리 아이가 일기로 써줘 (최근 60일)",
    "📸 성장 앨범 · 첫 물고기 · Lv.10 · 둘째 · 첫 친구 같은 특별한 순간을 사진으로 모아",
    "📖 주민 이야기 퀘스트 (🏘 주민센터) · 우체국장 할머니 · 낚시 여우 · 간식 토끼 이야기를 끝내면 한정 가구",
    "🗳 마을 투표함 (🏘 주민센터) · 다음 업데이트를 같이 골라요",
    "👓 설정에 글자 크기 · 움직임 줄이기 · 진한 글씨 추가",
  ] },
  { v: "v48", items: [
    "📱 폰 아래에 탭바가 생겼어! 🏠 집 · 🏙 도시 · 🌳 광장 · 🔔 알림 · ☰ 메뉴로 한 번에 이동",
    "🐣 새로 온 친구를 위한 새내기 7일 미션 · 하루 3개씩 · 7일 다 하면 🌱 새싹 머리띠",
    "👮 새 옷! 🪖 군복 · 👮 경찰복 · 🚒 소방관 옷 + 모자 · 옷가게 세트로 사면 10% 할인",
  ] },
  { v: "v47", items: [
    "🔔 알림 모아보기! 친구 신청 · 선물함 · 이벤트 · 출석 · 의뢰 · 텃밭을 한 곳에서",
    "🛍 주간 한정 상점 (🛒 씨앗 마트) · 매주 월요일 바뀌는 한정 옷·가구 + 이번 주 특가 30%",
    "🏆 주말 낚시 대회 · 토·일 이틀 동안 낚은 물고기 점수로 🪙·🏅 보상 + 친구 순위 · 🐠 물고기 어항 (최대 10마리 전시)",
    "💾 방 저장 슬롯 3칸 · 🎨 소파·쿠션·러그 등 가구 색 바꾸기",
    "🎮 새 미니게임 🧮 씨앗 세기 · 🧩 그림 퍼즐 (낚시는 광장 연못 · 버스 낚시터에서!)",
  ] },
  { v: "v46", items: [
    "🪙 새 화폐 '코인'이 생겼어! 🎀 옷 · 🛋 가구 · 🖼 벽지 · 🏗 집 확장 · ✨ 특별 아이템은 코인으로 사 (🌻 씨앗은 밥 · 간식 · 낚싯대 · 미니게임용)",
    "💰 🎣 낚시 용품점에서 물고기 팔기 → 🪙 코인 · 주민 의뢰 🪙2 · 매일 출석 🪙3",
    "🏦 도시에 은행이 생겼어! 🌻 씨앗 ↔ 🪙 코인 바꾸기 (씨앗 10개 = 🪙1 · 하루 20코인까지 / 🪙1 = 씨앗 5개)",
    "🛋 새 가구! 🥁 드러머의 집(드럼 세트 · 기타 앰프 · 밴드 포스터 · 무대 조명 · 드럼스틱 꽂이 + 방음 스펀지 벽 · 무대 바닥)",
    "👕 옷 칸이 생겼어! 🚀 우주 헬멧 · 우주복 · 멜빵바지 · 노란 우비 · 빨간 니트 · 니트 비니 + 옷가게 🎁 세트(10% 할인)",
    "🏠 꾸미기에서 집 · 쳇바퀴 · 밥그릇 같은 기본 가구도 옮길 수 있어 (↺ 초기화: 되돌리기 · 기본 가구 · 모든 가구) · 러그는 밥그릇 뒤로",
    "🎣 낚시하다 도감을 봐도 찌가 그대로 · 🍳 요리는 요리마다 하루 3번 · 🏥 아프면 동물병원 반짝 · 🎫 동물 변경권으로 둘이 같이 바꾸기",
  ] },
  { v: "v44", items: [
    "🌻 해바라기 텃밭! 씨앗을 심고 3일 동안 물 주면 활짝 · 수확하면 씨앗이랑 🌼 꽃 (친구가 놀러와서 물도 줄 수 있어)",
    "🏘 도시에 주민센터가 생겼어! 하루 3개 주민 의뢰를 들어주면 씨앗·경험치",
    "🤝 채널 협동 목표: 같은 채널 친구들이랑 이번 주 목표를 같이 채우면 다 같이 보상",
    "🎨 꾸미기 콘테스트: 내 방으로 참가하고 마음에 드는 방에 💗 투표 (운영자가 열 때)",
  ] },
  { v: "v43", items: [
    "👻 요즘 광장에 수상한 그림자가 보인다는 소문이…?",
    "🛒 상점·창을 새로 열면 항상 맨 위부터 보여",
    "🛠 점검 화면에 언제부터 점검 중인지 보여",
  ] },
  { v: "v42", items: [
    "🎨 위쪽 칩 글씨 가운데 정렬 · 🪜 2층 다락을 옮겨도 아이가 다락 위로 올라가게 · 🎨 오늘의 미션 게이지 길게 · 어두운 모드 알림 색 · 상점 '보유 중' 중복",
    "🏆 전체 TOP 100에서도 누르면 🏠 놀러가기",
    "🏞 광장에서 친구를 누르면 🏠 놀러가기 · 👫 친구 신청 · ⋯ 신고/차단 메뉴 · 수다를 눌러도 똑같이",
    "👫 친구 코드는 - 없이 6자리 (소문자로 써도 돼) · 신청 결과가 친구 창 안에 바로 보여",
    "📅 출석 달력 '내일 또 만나' 누르면 창이 닫혀",
    "📱 모바일에서 상점·랭킹·업적 탭이 옆으로 잘리지 않게 줄바꿈 · ⚙️ 설정 스위치 줄 맞춤",
    "🏠 ⚙️ 설정 → 내 방 구경: 모두 / 친구만 · 구경만 하고 가도 방명록에 👀 남아",
    "📖 ⚙️ 설정에 도움말 (키우기 · 꾸미기 · 입양 · 미니게임 · 낚시터 · 광장 · 도시 · 친구 · 이벤트 · 설정 · 안전 · 자주 묻는 질문)",
    "🪜 2층 다락·사다리는 맨 뒤로 (가구를 앞에 놓을 수 있어)",
    "🐛 넓은 방에서 처음 들어왔을 때 가구가 살짝 떠 있다가 쓰다듬으면 내려오던 문제 수정",
    "🐹 케이지에서 첫째·둘째를 각각 눌러서 같이 쓰다듬을 수 있어 (돌보는 아이 바꾸기는 위쪽 탭에서)",
    "🕒 시간이랑 날씨를 칩 하나로 합쳤어 · 위쪽 '랭킹 연결됨' 문구는 문제 있을 때만 보여"] },
  { v: "v41", items: [
    "🎉 이벤트 창: 위쪽 🎉 이벤트 버튼 (📮 우체국에서도) · 새 이벤트가 열리면 알려주고 🎁 받기로 보상!",
    "⚙️ 위쪽 이름·로그아웃 칩은 정리했어 · ✏️ 닉네임 바꾸기와 🚪 로그아웃은 ⚙️ 설정에서",
    "✨ 특별 상점 카드 모양을 똑같이 맞췄어 · 📖 도감 지역 제목 간격 정리",
    "🎣 광장 연못 · 오락실 · 미니게임 낚시도 '🎣 낚시터 / 📖 그 지역 도감' 두 탭으로 (요리·낚싯대는 🏙 낚시 용품점에서)",
    "💌 친구 초대 이벤트: 내 초대 링크로 친구가 입양하면 서로 자동 친구 + 새 친구 🌻100 · 친구가 Lv.5 되면 새 친구 🌻200, 나는 🌻300 + 🏅1 (최대 10명)"] },
  { v: "v40", items: [
    "🚫 차단하면 친구에서도 자동으로 빠져",
    "👫 친구 집에 놀러 가서 바로 '친구 신청' (광장에서 만난 사람한테도!)",
    "🔔 친구 신청이 오면 알림이 떠 (알림 켜두면 폰으로도)",
    "🎣 낚시터에도 📍 지금 채널이 보여",
    "💡 친구 집에 놀러 가도 밤엔 그 방 조명이 켜져 있으면 밝게, 꺼져 있으면 어둡게",
    "🚪 ⚙️ 설정에서도 로그아웃할 수 있어",
    "🐛 새로 가입한 사람한테 원래 친구들이 자동으로 들어가던 문제 수정 · 친구 신청할 때 '보내는 중…' 표시 · 수락하면 바로 목록에 떠 · 다시 연결되면 '저장했어요' 알림"] },
  { v: "v39", items: [
    "📶 인터넷이 끊기면 아래에 안내가 뜨고, 다시 연결되면 자동으로 저장해 · 처음부터 끊겨 있으면 '연결 확인' 화면",
    "⚡ 게임 파일을 압축해서 처음 켤 때 더 빨라 · 업데이트 확인할 때 쓰는 데이터도 확 줄였어",
    "🛡 보안 강화 준비 (App Check)"] },
  { v: "v38", items: [
    "👫 친구 코드: 랭킹 옆 👫 친구 버튼에서 내 코드(예: ABC234)를 보내고, 친구 코드를 넣어서 신청 → 수락하면 친구! (최대 100명) · 원래 같이 하던 친구들은 자동으로 친구가 돼",
    "🏆 랭킹은 👫 친구 랭킹 + 🌍 전체 TOP 100",
    "📍 광장·도시·낚시터에 채널이 생겼어 (한 채널 30명) · 친구 있는 채널로 먼저 들어가고, 📍 버튼으로 채널을 옮길 수 있어 · 광장 수다는 같은 채널끼리 (최근 2시간)",
    "🔐 내 전체 기록은 나만 볼 수 있고, 다른 사람한테는 이름·모습·방 꾸미기 같은 공개 정보만 보여",
    "🛡 씨앗·경험치를 한 번에 이상하게 많이 늘리는 저장은 서버에서 막아",
    "⚙️ 설정은 맨 아래로 · 🔔 알림 켜기는 설정 안으로 · 🙋 문의 · 🐛 버그 제보는 🏙 도시 📮 우체국에서",
    "🖥 데스크톱 펫은 없어졌어 (그동안 고마웠어!)"] },
  { v: "v37", items: [
    "📄 이용약관 · 🔒 개인정보처리방침 페이지가 생겼어 (⚙️ 설정에서 볼 수 있어) · 처음 한 번 약관·만 14세 이상 동의",
    "🚨 신고 · 🚫 차단: 광장 수다를 누르거나 친구 집 아래 버튼으로 · 받은 한마디는 ⋯ 버튼 · 차단하면 그 사람 수다·한마디·모습이 안 보여 (⚙️ 설정 → 차단 목록에서 풀기)",
    "🙊 욕설·비하 표현은 보낼 수 없고, 예전 글도 ♡♡로 가려져 · 이름·닉네임에도 못 써",
    "🗑 ⚙️ 설정 → 계정·데이터 삭제 (웹에서는 /delete.html)",
    "📱 안드로이드 뒤로가기: 앱이 꺼지지 않고 창·광장·도시를 하나씩 닫아",
    "🔐 새로 입양할 때 구글 이름(실명)을 닉네임으로 자동으로 넣지 않아"] },
  { v: "v36", items: [
    "📅 날짜가 바뀌고 처음 들어오면 출석 달력이 자동으로 떠 (설정에서 끌 수 있어)",
    "⚙️ 설정 창: 화면 모드 · 📶 저데이터 모드 · 달력 자동 열기를 한 곳에서",
    "🌙 밤(저녁 7시~아침 6시)엔 방이 어두워져 · 💡 조명 가구(천장 전등 🌻15 · 무드등 · 스탠드 · 랜턴 …)를 누르면 켜고 끌 수 있어",
    "👀 상점 벽지·바닥에 미리보기 버튼 · 우리 방에 미리 대볼 수 있어",
    "🎮 미니게임은 시작 확인 창이 한 번 떠 (실수로 눌러도 기운 안 빠지게) · 끝나면 🔁 다시 하기(바로 시작) / 나가기",
    "🔝 넓은 케이지·2층 다락: 가구가 둥 뜨지 않게 바닥 기준으로 (친구 집 구경도) · 다락이 더 커지고 기둥으로 서 있어 · 꾸미기에서 옆으로 옮길 수 있어",
    "📖 도감 업적이 낚시터별로: 🏞 연못 🌻60 · 🌊 바다 🌻80 · 🌲 숲 🌻80 · 📖 전체 🌻150 (+ 각각 🏅 뱃지)",
    "☕ 광장 카페에 앉아 있으면 기운이랑 오늘 카페 충전량이 보여",
    "🎣 낚시터에서 나갈 땐 한 번 물어봐 · 사람이 많으면 6자리 + '+N명' · 낚시터마다 그곳 물고기 도감 (🏛 박물관은 전체)",
    "🚏 버스 정류장 물고기 목록에서 안 잡은 전설은 ??? · 🌙 어두운 모드에서 도시 건물 이름 잘 보이게"] },
  { v: "v35", items: [
    "📶 저데이터 모드 (위쪽 📶 버튼): 랭킹은 5분마다 새로고침 · 내 접속 표시는 3분마다 · 날씨는 1시간마다 · 광장·도시·낚시터는 들어가 있는 동안만 실시간",
    "🐛 메인 화면 기운이 낚시터보다 1 높게 보이던 문제 수정 (4.6을 5로 반올림 → 이제 모두 내림으로 같게)",
    "⚡ 게임 파일을 버전별로 기억해서 다시 열 때 덜 받아 (업데이트 후 화면이 꼬이던 것도 줄어)"] },
  { v: "v34", items: [
    "🍼 아기가 생겨요! Lv.25 + 둘째 + 🏡 가족 방(상점 → 확장 · 🌻400)이 있으면, 짝꿍 둘 다 행복 80↑ + 안 싸운 날 다음 날 아침 1.5% (혼자 지내는 습성은 0.75%)",
    "🐣 아기 5일 → 꼬마 10일 → 다 큼 (접속한 날 기준 · 배부름·청결 30 미만인 날은 성장 멈춤 · 개구리는 올챙이부터) · 단계마다 사진 기록",
    "🍚 아기를 누르면 머리 위 동그라미 메뉴로 밥 · 쓰다듬기 · 씻기 · 재우기",
    "💞 육아 중엔 부모 행복이 천천히 줄고 안 싸워 · 돌보기 경험치 +20% · 가족이 많을수록 청결 빨리 줄고 싸움 늘어",
    "🌟 5% 확률로 '희귀 ○○' 아기 · 다 크면 계속 키우기 or 독립 (🌻100 · 🏅5) · 가족은 최대 2마리",
    "📱 모바일: 미니게임 버튼을 빨리 두 번 눌러도 화면이 확대되지 않게 · 파랗게 글자 선택되던 것도 수정"] },
  { v: "v33", items: [
    "🐰 새 동물 토끼 (하양 · 갈색 · 회색) — 토끼끼리 둘째로 같이 살 수 있어",
    "🌰 새 동물 다람쥐 (갈색 줄무늬 · 연한색) — 혼자 지내는 습성이라 다람쥐끼리만",
    "🏡 둘째 규칙: 골든 · 고슴도치 · 다람쥐도 이제 같은 종끼리는 둘째 OK (대신 가끔 더 자주 티격태격)",
    "🛋 토끼 · 다람쥐 전용 가구 4개씩 (건초 침대 · 클로버 쿠션 · 토끼 굴 · 솔방울 공 · 나무 구멍 집은 장난감!)",
    "💖 갸루틱 파티걸의 방: 호피 소파를 진한 핑크로 바꿔서 벽지랑 안 겹치게"] },
  { v: "v32", items: [
    "🚏 도시 길가에 버스 정류장: 🚌 타고 🌊 바다 마을 · 🌲 숲 계곡으로 낚시 여행 (왕복 🌻10)",
    "🐟 새 물고기 12종: 바다 6종(전설 황금 참치) · 숲 계곡 6종(전설 황쏘가리) · 거기서만 잡혀!",
    "🍳 새 요리: 고등어 구이 · 꽃게탕 · 다슬기국",
    "🐛 버그 제보 버튼: 화면 아래 · 우체국 — 기기 정보랑 최근 에러가 자동으로 같이 가",
    "🧸 장난감: 방에 놓은 공·쿠션·해먹·미끄럼틀·터널(+동물별 가구)을 누르면 아이가 가서 놀아 · 장난감마다 하루 5번 행복 +3",
    "🏠 인테리어: 💖 갸루틱 파티걸의 방 · 🎀 인형 수집가의 방 · 🤍 깔끔쟁이 원룸 · 🌿 숲속 화가의 오두막 · 🌙 천문학자의 다락방 · 🎮 게이머의 방 — 방마다 벽지·바닥 + 가구 6개 (세트로 사면 10% 할인, 한 번에 꾸미기)",
    "🛋 가구 14종 추가: 공용(미니 피아노·금붕어 어항·스노우볼·꼬마 랜턴) + 햄스터·개구리·날다람쥐·기니피그·고슴도치 전용 2개씩",
    "⚖️ 서버 점검 시간엔 배부름·행복·청결이 안 줄고 감기 타이머도 멈춰 (잠 회복·탐험은 그대로) · 카페에 앉아 있던 아이는 점검 때 일어나"] },
  { v: "v31", items: [
    "👥 도시에서도 같은 시간에 온 친구들이 보여 (어느 가게 앞에 있는지도!)",
    "🌗 화면 모드 스위치(위쪽 맨 끝): ☀️ 밝게 · 🌙 어둡게 · 📱 기기 따라 (기본은 밝게 · 휴대폰 다크모드에서 글씨 안 보이던 문제)",
    "🐾 동물별 가구 15종: 상점 가구 탭이 🏠 공용 · 🐹 햄스터 · 🐾 다른 동물(개구리·날다람쥐·기니피그·고슴도치)로 나뉘어 · 우리 집 동물 가구만 살 수 있어",
    "🏠 친구 집에 놀러 가면 두 마리 다 보여 (자거나 탐험 간 아이, 주인이랑 노는 중인 아이는 빠짐)",
    "⛺ 꼬마 텐트 기본 위치를 바닥 위로",
    "🛠 서버 점검 모드: 점검할 땐 '서버 점검 중' 화면 · 뭔가 하고 있으면 10초 알려주고 저장한 뒤 멈춰"] },
  { v: "v30", items: [
    "📅 출석 달력: 하루 1번 그날 칸에 도장 쾅! (🌻 해바라기 룰렛 대신) · 12월은 크리스마스 특별판 — 24일 🎄 한정 트리 머리띠, 25일 씨앗 100개",
    "🤒 감기: 청결 20 밑으로 6시간 넘게 두면 감기에 걸려 (기운 반만 참 · 미니게임·낚시·탐험 못 함)",
    "🏥 도시에 동물병원 오픈: 진료 🌻40 (씨앗 모자라면 깎아줌) · 💊 비타민 🌻20 (3일 동안 감기 예방)",
    "📊 운영자 대시보드에 씨앗 통계: 어디서 벌고 어디에 썼는지 한눈에",
    "🎒 둘 중 한 마리가 탐험 가도 남은 아이는 집에서 그대로 돌볼 수 있게 (탐험은 아이마다 따로 · 탭에 남은 시간 표시)",
    "💢 미니게임·창이 열려 있을 땐 둘이 안 싸워 (싸움 팝업이 게임 방해하던 문제)",
    "🧼 청결 등 일부 이모지가 예전 윈도우에서 네모로 깨지던 문제 수정",
    "🐟 물고기 도감에서 겨울 물고기 카드가 화면 왼쪽 위로 튀어나가던 문제 수정",
    "🎁 보물 상자에서 레벨·업적 한정템이 나오던 문제 수정",
    "💾 둘째랑 바꿔 돌본 뒤 '저장 실패'가 뜨던 문제 수정"] },
  { v: "v29", items: [
    "🏙 도시 가게마다 파는 게 달라졌어! 🛋 가구점(가구·벽지·바닥·확장) · 🎀 옷가게(액세서리) · 🛒 씨앗 마트(특별 아이템) · 🍪 간식 가게(간식)",
    "🎣 낚시 용품점은 낚싯대·요리만, 🏛 박물관은 도감만 · 낚시는 광장 연못이나 🎰 오락실에서",
    "🛒 메인 화면 상점 버튼은 지금처럼 전부 다 살 수 있어",
    "🏆 랭킹: 접속 중 · 몇 분 전 표시를 #성격 옆으로 옮겨서 한 줄로 · 둘째 있는 줄도 다른 줄이랑 같은 크기로"] },
  { v: "v28", items: [
    "🏙 도시 오픈! 메인 '🏙 도시 가기' → 겨울 거리에 가게 7곳",
    "📸 사진관 · 🛒 씨앗 마트 · 🍪 간식 가게 · 🎣 낚시 용품점 · 🏛 박물관 · 📮 우체국 · 🎰 오락실",
    "🧹 메인 화면 정리: 돌보기 · 미니게임 · 상점 · 광장 · 도시 · 꾸미기 · 옷장만 남김",
    "📮 선물함 · 방명록 · 문의 · 설명서는 우체국으로, 업적 도감은 박물관으로 이사 (새 선물 오면 도시 버튼에 빨간 숫자)",
    "🚪 도시 건물은 누르면 그 앞으로 걸어가기만, '들어가기'를 눌러야 입장",
    "🐹 둘째랑 바꿔 돌볼 때 탭 순서가 안 바뀌게 (첫째는 늘 왼쪽)",
    "⚖️ 밸런스: 둘째 기운으로 하는 미니게임·낚시는 씨앗·경험치 50% (돌보기·탐험·상자·룰렛·OX는 그대로)"] },
  { v: "v27", items: [
    "❄️ 얼음 낚시 (12~1월): 겨울 한정 빙어 · 산천어 · 전설의 황금 빙어",
    "☃️ 광장 눈싸움: 눈싸움 모드 켜고 친구 아이를 누르면 눈덩이 발사! (하루 10개, 오늘의 눈싸움 왕)",
    "📸 아이 사진관: 배경 · 포즈 · 이름표 골라서 사진 저장하고 공유하기",
    "🏆 업적 도감: 업적 · 레벨 보상 · 한정 액세서리 · 물고기를 한눈에"] },
  { v: "v26", items: [
    "📲 앱처럼 설치: 휴대폰 홈 화면에 햄찌 아이콘 (맨 아래 버튼)",
    "🔔 알림: 배고플 때 · 탐험 끝 · 기운 다 참 · 선물·공지·좋아요 도착",
    "🌙 재우면 방 불이 꺼지고 집에 작은 무드등이 켜져",
    "🎣 낚시할 때 내 기운이랑 앞으로 몇 번 던질 수 있는지 보여"] },
  { v: "v25", items: [
    "🛡 회사·집 등 여러 기기에서 할 때, 켜둔 예전 화면이 최신 기록을 덮어써서 되돌아가던 문제 고침",
    "🔄 다른 기기에서 플레이하면 지금 화면도 자동으로 최신 기록으로 바뀌어",
    "🎣 그래서 대어·주간 경험치가 랭킹에서 사라지던 문제도 같이 해결",
    "💾 매일 자동 백업 (최근 7일) — 문제가 생기면 운영자가 바로 복원해줄 수 있어",
    "🍪 간식 상점: 8가지 간식 + 동물마다 ⭐ 최애 간식 (행복 보너스)",
    "🏆 업적 한정 액세서리: 🦌 루돌프 뿔(물고기 도감 완성) · 🎅 산타 수염(씨앗 쌓기 🎯5번 × 3판)",
    "🎄 12월 광장 가운데에 반짝반짝 큰 트리!",
    "🎣 낚싯대 탭에 내 씨앗 표시 · 📱 모바일 화면 정리 (랭킹도 깔끔하게)",
    "⛄ 광장에서 다 같이 눈사람 만들기! (12~1월, 비 오는 날 빼고) 완성하면 🌻+15 · 🧣 한정 목도리"] },
  { v: "v24", items: [
    "🎣 물고기 6종 추가 (총 14종) · 전설의 철갑상어 등장!",
    "🍳 물고기 요리: 잡은 물고기로 간식 만들어 먹이기 (붕어빵, 매운탕, 송어 스테이크…)",
    "🛠 낚싯대 업그레이드 4단계: 당길 시간 ↑ · 희귀 물고기 ↑",
    "🏆 랭킹에 🎣 주간 대어 탭 추가",
    "🏞 광장에 🎠 그네(행복 +8) · ☕ 카페(앉아 있으면 기운이 천천히) 추가",
    "🌧 광장 날씨가 진짜 날씨랑 같아져! 비 오면 다 같이 우산 ☂️",
    "📢 운영자 실시간 공지"] },
  { v: "v23", items: [
    "💬 광장 수다가 빨라졌어! 3초 → 1초에 1번",
    "🙊 같은 말은 연속으로 못 보내 (도배 방지)",
    "🛡 속도 제한을 서버에서도 확인해서 도배를 확실하게 막아",
    "🏆 랭킹: 🏆 누적 / 📅 주간(월요일 초기화) / ❤️ 인기 방",
    "🎣 낚시터: 미니게임 목록 또는 광장 연못에서! 물고기 도감 8종 (전설의 황금 잉어 🌟)",
    "❤️ 친구 방 좋아요: 친구 집에 놀러가서 하루 1번"] },
  { v: "v22", items: [
    "🐣 둘째 입양은 Lv.15부터 (입양권은 그대로)",
    "🎁 레벨 보상: Lv.10 👑 왕관 · Lv.12 🏔 4시간 탐험지 · Lv.15 🌸 꽃 화관 · Lv.18 🏆 트로피 + 망토",
    "📅 연속 출석 보너스: 3일째 🌻+20 · 7일째 🌻+50 🏅+1",
    "⚖️ 밸런스: 업적 뱃지는 처음 1번만 · 밥·쓰다듬기·청소 경험치는 수치가 70 미만일 때만 · 미니게임 보상 정리",
    "🥤 에너지 드링크 하루 5개까지 · 둘째랑 싸운 뒤 30분은 사이좋게",
    "🏞 광장 미션: 친구 아이 톡 터치로 쓰다듬기 + 채팅 1번 이상"] },
  { v: "v21", items: [
    "🎮 미니게임 5개 추가! (전부 연타 없음)",
    "🥕 간식 순서 기억하기 · 🔍 다른 그림 찾기 · 🗼 해바라기씨 쌓기",
    "🥤 컵 섞기 · ✊ 가위바위보 (성격마다 잘 내는 손이 달라!)",
    "📬 내 선물함: 운영자한테 받은 선물·복원 아이템을 모아서 볼 수 있어 (⚡ 기운 선물도 추가)"] },
  { v: "v20", items: [
    "🙋 문의 게시판: 복원 요청·버그 신고·건의를 남기면 운영자가 답장해줘 (내 문의는 나랑 운영자만 볼 수 있어)",
    "📬 운영자 선물함: 복원 아이템이나 선물이 오면 접속할 때 편지랑 같이 도착해",
    "🎮 미니게임 중에 스페이스바를 누르면 창이 닫히던 문제 고침"] },
  { v: "v19", items: [
    "🏞 광장 오픈! 🏞 광장 가기 → 지금 접속한 친구들 아이가 한 곳에 모여서 돌아다녀",
    "💬 광장 수다: 오늘 대화가 채팅창에 쭉 남아 (최근 50개) · 말하면 내 아이 머리 위에도 말풍선",
    "👋 빠른 반응 이모티콘 · 광장에서 친구 아이 누르면 쓰다듬기/선물",
    "📋 광장 미션: 인사 3번 + 친구 쓰다듬기 1번 → 🌻+10",
    "❄️ 계절마다 바뀌는 광장 (지금은 겨울!) · 🐹 브라우저 탭 아이콘 추가"] },
  { v: "v18", items: [
    "🛋 가구 8종 추가: 간식 바구니·풍선 다발·선인장 화분·벽시계·미니 소파·무지개 그림·꼬마 텐트·작은 책장",
    "🎀 액세서리 7종 추가: 별 핀·고양이 귀 머리띠·베레모·파티 고깔·하트 안경 + 새로 생긴 목 칸(나비넥타이·줄무늬 목도리)",
    "🖼 벽지 3종(레몬 줄무늬·라벤더 땡땡이·노을 하늘) · 바닥 3종(바닷가 모래·몽글 돌바닥·소복 눈밭) 추가",
    "🖥 데스크톱 펫: 설치 파일 받기 버튼 고침 (누르면 바로 다운로드) · 안내 문구가 내 아이 이름/종류에 맞게 나와"] },
  { v: "v17", items: [
    "🎁 보물 상자 고르기: 상자 3개 중 1개! 하루 3번 무료 (씨앗·경험치·기운·가끔 가구/액세서리, 꽝도 있어)",
    "🌻 해바라기 룰렛: 하루 1번 무료로 돌려서 선물 받기 (잭팟 씨앗 100개!)",
    "🆕 업데이트 소식에서 최근 3개 버전까지 볼 수 있어"] },
  { v: "v16", items: ["🥤 에너지 드링크: ✨ 특별 상점 🌻100 → 지금 돌보는 아이 기운 +10"] },
  { v: "v15", items: [
    "🏷️ 이름 변경권: ✨ 특별 상점 🌻200 (둘째가 있으면 골라서)",
    "✏️ 내 닉네임(ㅇㅇ네)은 무료로 변경",
    "🎒 탐험 중간에 불러오기: 탐험한 시간만큼만 보상"] }
];

/* =========================================================
   v14 🆕 업데이트 소식 (지금 버전 내용만)
   ========================================================= */
const APP_VERSION = "v60-11";
const OP_NAME = "햄찌 우체국장", DEV_NAME = "고구마감자";   // v39: 운영자 이름 (선물함·문의 답장) · 개발자 이름
let pendingCL = false;   // 다른 팝업이 떠 있으면 닫힌 뒤에 보여주기
const CHANGELOG = CHANGELOGS[0].items;   // 최신 버전 내용
function openChangelog() {
  pendingCL = false;
  openModal("🆕 업데이트 소식", CHANGELOGS.slice(0, 3).map((c, i) => `<section class="clSec${i === 0 ? " now" : ""}">
    <h4>${c.v}${i === 0 ? ` <span class="nowTag">지금 버전</span>` : ""}</h4><ul class="chlog">${c.items.map(x => `<li>${x}</li>`).join("")}</ul></section>`).join(""));
  try { localStorage.setItem("seenVersion", APP_VERSION); } catch (e) {}
  $("verChip").classList.remove("new");
}
$("verChip").innerHTML = `<i class="ci">🆕</i>${APP_VERSION}`;
$("verChip").addEventListener("click", openChangelog);
$("bellChip")?.addEventListener("click", () => openBell());
$("spBtn")?.addEventListener("click", () => openSeason());
$("evChip")?.addEventListener("click", () => openEvents());
function maybeShowChangelog() {
  let seen = null; try { seen = localStorage.getItem("seenVersion"); } catch (e) {}
  if (seen !== APP_VERSION) { $("verChip").classList.add("new"); pendingCL = true; setTimeout(() => { if (pendingCL && $("modal").hidden) { pendingCL = false; openChangelog(); } }, 1500); }
}

/* =========================================================
   v15 ✏️ 내 닉네임(ㅇㅇ네) 바꾸기 — 무료
   ========================================================= */
function openOwnerName() {
  if (!S) return;
  openModal("✏️ 내 닉네임 바꾸기", `<p class="mnote">랭킹이랑 친구 집에 <b>"${esc(S.owner)}네"</b>로 나오는 이름이야. <b>무료</b>로 언제든 바꿀 수 있어! (최대 10자)</p>
    <div class="noteRow"><input id="ownerNew" maxlength="10" value="${esc(S.owner)}"><button class="go" id="ownerGo">바꾸기</button></div>
    <p class="mnote" style="margin-top:8px">이미 친구들한테 남긴 방명록·방문 기록은 예전 닉네임으로 남아 있어.</p>`);
  $("ownerNew").focus(); $("ownerNew").select();
  const go = () => {
    const nm = $("ownerNew").value.trim().slice(0, 10);
    if (!nm) { toast("닉네임을 적어줘!"); return; }
    if (nm === S.owner) { closeModal(); return; }
    if (hasBad(nm)) { toast("그 닉네임은 쓸 수 없어 🙏"); return; }
    const old = S.owner; S.owner = nm;
    addLog(`✏️ 닉네임 변경: ${old}네 → ${nm}네`); toast(`✏️ 이제 "${nm}네"야!`);
    closeModal(); render(); save(true); drawRank();
  };
  $("ownerGo").onclick = go;
  $("ownerNew").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
}
$("userName").addEventListener("click", openOwnerName);
$("hMeta").addEventListener("click", e => { if (e.target.closest(".ownEdit")) openOwnerName(); });

/* =========================================================
   공통: 조사(이/가) · 종류 이모지
   ========================================================= */
const hasBat = n => { const c = String(n || "").trim().slice(-1).charCodeAt(0); return c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 > 0; };
const ig = n => hasBat(n) ? "이" : "가";
const petEmo = k => ({ frog: "🐸", hedgehog: "🦔", sugar: "🐿️", guinea: "🐹" })[k] || "🐹";

/* =========================================================
   개발자 도구 (firebase-config.js 의 devEmails 에 있는 계정만 보임)
   ========================================================= */
// v48-2: 개발자 메뉴 정리 → 📊 운영 / 👀 미리보기(데이터 안 바뀜) / 🧪 테스트(내 데이터 바뀜) 탭
let devTab = "ops";
const DEV_OPS = [["dash", "📊", "대시보드 · 백업 복원"], ["gift", "📬", "선물 · 복원 보내기"], ["giftlog", "📜", "보낸 기록"], ["asks", "🙋", "문의 게시판"], ["reports", "🚨", "신고 관리"],
  ["events", "🎉", "이벤트"], ["contest", "🎨", "콘테스트"], ["notice", "📢", "실시간 공지"], ["maint", "🛠", "서버 점검"], ["ghostlog", "👻", "그림자 기록"], ["pubfill", "🌍", "공개 요약 채우기"], ["polls", "🗳", "투표 관리"], ["opcup", "🏆", "대회 열기"]];
const DEV_PREV = [/* v59-14 캡처 모드 보류: ["capture", "📸", "캡처 모드 (스토어 사진)"], */ ["coinask", "🪙", "코인 바꾸기 팝업"], ["tutprev", "🐣", "새내기 7일 미션"], ["chlog", "🆕", "업데이트 소식"], ["prologue", "🎬", "프롤로그"], ["update", "🔄", "새 버전 알림"], ["review", "⭐", "리뷰 요청"], ["back", "💝", "복귀 보상"], ["force", "📲", "강제 업데이트"], ["moved", "🏠", "새 주소 이사 안내"], ["dayth", "📅", "요일 테마 바꿔보기"]];
function openDev() {
  if (!S) { toast("먼저 입양부터 해줘"); return; }
  const tile = ([k, i, n]) => `<button data-t="${k}" class="devTile"><span>${i}</span>${n}</button>`;
  const chip = (k, n) => `<button data-t="${k}">${n}</button>`;
  const body = devTab === "ops" ? `<div class="devTiles">${DEV_OPS.map(tile).join("")}</div>`
    : devTab === "prev" ? `<p class="mnote">👀 눌러봐도 내 데이터는 안 바뀌어</p><div class="devTiles">${DEV_PREV.map(tile).join("")}</div>`
    : `<p class="mnote" style="color:#c0503f">⚠️ 여기 버튼은 내 데이터가 실제로 바뀌어 (랭킹에도 반영)</p>
      <div class="devGroup"><h5>💰 재화</h5><div class="devTools">${chip("xp", "경험치 +100")}${chip("seed", "씨앗 +50")}${chip("coin", "코인 +50")}${chip("badge", "뱃지 +5")}${chip("all", "상점 전부 보유")}</div></div>
      <div class="devGroup"><h5>🐹 상태</h5><div class="devTools">${chip("full", "전부 100")}${chip("low", "전부 15")}${chip("sleep", S.sleeping ? "깨우기" : "재우기")}${chip("sick", "감기 걸리기")}${chip("explore", "탐험 즉시 완료")}${chip("trait", "성격 바꾸기")}${chip("wheel", "쳇바퀴 타기")}</div></div>
      <div class="devGroup"><h5>🏠 방 · 날씨</h5><div class="devTools">${chip("cage", `케이지 단계 (${S.cage || 1})`)}${chip("garden", "텃밭 다 자라게")}${chip("wx", `날씨 (${WX})`)}</div></div>
      <div class="devGroup"><h5>👨‍👩‍👧 둘째 · 가족</h5><div class="devTools">${chip("adopt2", "둘째 입양권")}${chip("nopet2", "둘째 지우기")}${chip("baby", "아기 태어나게")}${chip("grow", "아기 하루 자라기")}${chip("nobaby", "아기 없애기")}${chip("fight", "싸움 보기")}</div></div>
      <div class="devGroup"><h5>↺ 초기화</h5><div class="devTools">${chip("mission", "오늘 미션 다시 뽑기")}${chip("calreset", "달력 오늘")}${chip("chestreset", "상자 · 룰렛")}${chip("tut", S.tut && !S.tut.grad ? "🐣 새내기 미션 끄기" : "🐣 새내기 미션 켜기")}</div></div>
      <details class="devGroup"><summary><h5>🐾 동물 바꾸기</h5></summary><div class="devGrid">${Object.entries(SPECIES).map(([k, v]) =>
        `<button data-sp="${k}" class="${S.breed === k ? "on" : ""}"><span>${spr(k)}</span>${v.short}</button>`).join("")}</div></details>`;
  openModal("🛠 개발자", `<div class="tabs devTabs">${[["ops", "📊 운영"], ["prev", "👀 미리보기"], ["test", "🧪 테스트"]].map(([k, n]) => `<button data-dt="${k}" aria-selected="${devTab === k}">${n}</button>`).join("")}</div>${body}`);
  $("mBody").querySelectorAll("[data-dt]").forEach(b => b.onclick = () => { devTab = b.dataset.dt; openDev(); });
  $("mBody").querySelectorAll("[data-sp]").forEach(b => b.onclick = () => { S.breed = b.dataset.sp; render(); save(); openDev(); });
  $("mBody").querySelectorAll("[data-t]").forEach(b => b.onclick = () => {
    const t = b.dataset.t;
    if (t === "xp") gain(100);
    if (t === "seed") S.seeds += 50;
    if (t === "coin") addCoins(50, "dev");
    if (t === "tutprev") { openTutPreview(); return; }
    if (t === "polls") { openPollAdmin(); return; }
    if (t === "opcup") { openOpcAdmin(); return; }
    if (t === "full" || t === "low") BARS.forEach(([k]) => S[k] = t === "full" ? 100 : 15);
    if (t === "sleep") { S.sleeping = !S.sleeping; S.last = Date.now(); }
    if (t === "trait") { const ks = Object.keys(TRAITS); S.trait = ks[(ks.indexOf(S.trait) + 1) % ks.length]; }
    if (t === "explore" && S.explore) S.explore.until = Date.now() - 1;
    if (t === "cage") S.cage = (S.cage || 1) % 4 + 1;
    if (t === "capture") { closeModal(); capOn(); return; }
    if (t === "wx") { const ks = Object.keys(WX_LABEL); WX = ks[(ks.indexOf(WX) + 1) % ks.length]; $("wxChip").textContent = WX_LABEL[WX]; winKey = null; drawWin(document.body.classList.contains("night")); if (plazaOn) applyPlazaWx(); }
    if (t === "all") { S.owned = DECOS.map(d => d.k); S.accOwned = Object.keys(ACCS); S.themes = [...Object.keys(WALLS).map(k => "wall:" + k), ...Object.keys(FLOORS).map(k => "floor:" + k)]; }
    if (t === "badge") S.badges = (S.badges || 0) + 5;
    if (t === "garden") { const g = gd(); g.plots = g.plots.map(() => ({ t: Date.now(), g: GD_DAYS, w: dayKey() })); toast("🌻 텃밭이 전부 활짝 폈어!"); }
    if (t === "chestreset") { S.chest = null; S.rouletteDay = null; }
    if (t === "baby") { closeModal(); newBaby(true); return; }
    if (t === "grow") { growKids(); }
    if (t === "nobaby") {
      const list = kids(); if (!list.length) { toast("없앨 아기가 없어"); return; }
      const nm = list.length === 1 ? list[0].name || "아기" : null;
      const pick = nm ? 0 : Number(prompt(`없앨 아이 번호 (0 = 전부)\n${list.map((k, i) => `${i + 1}. ${k.name || "아기"} (${STAGE_N[kidStage(k)]})`).join("\n")}`, "0"));
      if (Number.isNaN(pick) || pick < 0 || pick > list.length) return;
      if (!confirm(pick === 0 && !nm ? "가족 아이를 전부 없앨까?" : `${nm || list[pick - 1].name || "아기"}를 없앨까?`)) return;
      fam().kids = pick === 0 ? [] : list.filter((_, i) => i !== pick - 1);
      closeKidRing(); addLog("🛠 개발자: 아기 정리"); toast("🛠 아기 없앴어");
    }
    if (t === "sick") { S.sick = { t: Date.now() }; S.dirtySince = Date.now() - SICK_AFTER; S.vit = 0; }
    if (t === "calreset" && S.cal) S.cal.d = (S.cal.d || []).filter(x => x !== new Date().getDate());
    if (t === "adopt2") S.adopt2Ticket = true;
    if (t === "nopet2") delete S.pet2;
    if (t === "chlog") { closeModal(); openChangelog(); return; }
    if (t === "review") { askReview(true); return; }
    if (t === "moved") { closeModal(); movedHint(true); return; }
    if (t === "dayth") { devTh = ((devTh ?? new Date().getDay()) + 1) % 7; if (devTh === new Date().getDay()) devTh = null; paintDayBar(); toast(`📅 (나만) ${DAY_TH[dayThI()].i} ${DAY_TH[dayThI()].n}${devTh === null ? " · 진짜 오늘로 돌아옴" : " 미리보기 · 새로고침하면 원래대로"}`); return; }
    if (t === "force") { closeModal(); paintForceUpd(true); return; }
    if (t === "back") { closeModal(); openModal("💝 보고 싶었어! (미리보기)", `<p class="mnote" style="color:#c0503f">👀 미리보기 · 3일 이상 안 들어온 친구가 오면 이렇게 떠 (3~6일: 🪙30 🌻50 ⚡50 · 7일 이상: 🪙60 🌻100 ⚡100)</p><div class="backBox"><span class="backPet">${sprA(S.breed, false, S.acc)}<i>💗</i></span><p><b>${esc(S.name)}</b>(이)가 <b>5일</b> 동안 기다렸어요!<br>다시 와 주셔서 고마워요 🥹</p><ul class="backRw"><li>🪙 30</li><li>🌻 50</li><li>⚡ 기운 +50</li></ul></div>`); return; }
    if (t === "gift") { openGiftSend(); return; }
    if (t === "giftlog") { openGiftLog(); return; }
    if (t === "coinask") { coinAskModal(true); return; }
    if (t === "tut") { if (S.tut && !S.tut.grad) { delete S.tut; toast("🐣 새내기 미션 껐어"); } else { S.tut = { start: Date.now() - 6 * 864e5, p: {}, got: [], grad: false }; toast("🐣 새내기 미션 켰어 (테스트: 7일 다 열림)"); } tutView = null; render(); save(true); closeModal(); return; }
    if (t === "asks") { openAskAdmin(); return; }
    if (t === "reports") { openReports(); return; }
    if (t === "events") { openEventAdmin(); return; }
    if (t === "contest") { openContestAdmin(); return; }
    if (t === "ghostlog") { openGhostLog(); return; }
    if (t === "pubfill") { backfillPub(); return; }
    if (t === "notice") { openNoticeAdmin(); return; }
    if (t === "maint") { openMaintAdmin(); return; }
    if (t === "dash") { openDashboard(); return; }
    if (t === "fight") { closeModal(); lastFight = 0; if (canFight()) startFight(); else toast("지금은 못 싸워 (둘째가 없거나 자는 중/다른 곳에 있음)"); return; }
    if (t === "mission") S.mission = null;
    if (t === "update") { buildSig = -1; updateShown = false; closeModal(); checkUpdate(); return; }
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
  // v55: 네이티브 앱(Capacitor) → 휴대폰의 구글 계정 선택 창으로 로그인 → 받은 토큰으로 Firebase 로그인 (웹뷰에선 구글이 웹 로그인을 막음)
  const FA = capPlugin("FirebaseAuthentication");
  if (FA) {
    try {
      const r = await FA.signInWithGoogle();
      const idt = r?.credential?.idToken;
      if (!idt) throw { code: "auth/no-id-token" };
      await signInWithCredential(auth, GoogleAuthProvider.credential(idt, r.credential.accessToken));
    } catch (e) {
      const m = String(e?.message || e?.code || e);
      if (!/cancel|취소|12501/i.test(m)) $("loginErr").textContent = AUTH_ERR[e?.code] || "로그인 실패: " + m.slice(0, 80);
    }
    $("googleBtn").disabled = false; return;
  }
  // v53: 앱(TWA·홈 화면 앱)에선 팝업 창이 막히거나 앱으로 못 돌아와서 처음부터 페이지 이동 방식
  if (IN_APP) { try { await signInWithRedirect(auth, provider); } catch (e) { $("loginErr").textContent = AUTH_ERR[e.code] || "로그인 실패: " + e.code; $("googleBtn").disabled = false; } return; }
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
  try { await capPlugin("FirebaseAuthentication")?.signOut(); } catch (e) { }   // v55 네이티브 구글 계정 선택도 초기화 (다음에 다른 계정 고를 수 있게)
  await signOut(auth);
  location.reload();
});

window.__bootStep = "auth";
const bootTimer = setTimeout(() => { if (window.__bootStuck) return window.__bootStuck(window.__bootErrs?.length ? "시작 오류" : "로그인 확인이 늦어요 (auth)"); $("bootLoad")?.remove(); $("status").hidden = false; $("status").textContent = "연결이 느려… 새로고침해줘"; }, 10000);
/* v35: 친구 목록(랭킹) 받기 — 평소엔 실시간, 저데이터 모드면 5분마다 한 번 (광장·도시·낚시터 안에선 실시간) */
let rowsReady = false, rowsUnsub = null, rowsPollT = 0, rowsAt = 0;
function wantLive() { return !lowData || plazaOn || cityOn || fishingOpen || cupOpen(); }
function syncRowsMode() {
  if (!rowsReady || !S || !uid) return;
  subFriends();
  if (wantLive()) { clearInterval(rowsPollT); rowsPollT = 0; }
  else if (!rowsPollT) rowsPollT = setInterval(() => { if (document.visibilityState === "visible") pollRows(); }, 5 * 60 * 1000);
  syncPlace();
  paintRankAge();
}
async function pollRows() { await pollFriends(); }
function paintRankAge() {
  const el = $("rankAge"); if (!el) return;
  el.hidden = !lowData || wantLive();
  if (!el.hidden) { const m = Math.floor((Date.now() - rowsAt) / 60000); el.textContent = `📶 ${m < 1 ? "방금" : m + "분 전"} 기준`; }
}
setInterval(paintRankAge, 60000);
$("rankRefresh")?.addEventListener("click", async () => { const b = $("rankRefresh"); b.disabled = true; await pollRows(); b.disabled = false; toast("🔄 랭킹 새로고침!"); });
onAuthStateChanged(auth, async user => {
  clearTimeout(bootTimer);
  authKnown = true; window.__bootStep = "login";
  try { paintMaint(); } catch (e) { console.error(e); }   // v56-16: 점검 표시 오류가 로딩 화면을 멈추지 않게
  if (!user) {
    $("status").textContent = "로그인하면 친구들과 랭킹으로 겨룰 수 있어"; $("bootLoad")?.remove();
    $("login").hidden = false;
    return;
  }
  if (uid) return;
  uid = user.uid;
  ref = doc(db, "hamsters", uid);
  $("login").hidden = true;
  $("userName").textContent = (user.displayName || "나").slice(0, 10);
  // v41: 위쪽 이름·로그아웃 칩은 안 띄움 (닉네임 바꾸기·로그아웃은 ⚙️ 설정에서)
  if (user.email && DEV_EMAILS.includes(user.email.toLowerCase())) $("devBtn").hidden = false;
  // v37: 구글 이름(실명)을 닉네임 기본값으로 넣지 않음 (다른 사람한테 보이니까)
  $("status").textContent = ""; $("status").hidden = true; $("bootLoad")?.classList.add("out"); setTimeout(() => $("bootLoad")?.remove(), 500);   // v42: 잘 연결되면 안내 문구 숨김 (문제 있을 때만 보여)
  window.__bootStep = "load";
  setTimeout(() => { if (!started && !maintLock && $("login").hidden && $("adopt").hidden && !$("agreeGate") && !$("prologue")?.offsetParent) window.__bootStuck?.("서버에서 햄찌를 못 불러왔어요 (load)", true); }, 15000);   // v56-17
  rowsReady = true;   // v38: 친구 목록은 내 아이를 불러온 뒤에 (startGame → initSocial)
  try {
    const snap = await getDoc(ref);
    try { const ms = await getDoc(doc(db, "notice", "maint")); const md = ms.exists() ? ms.data() : null; setMaintWin(md);   // v32: 점검 시간 먼저 알고 계산
      if (md?.on && !isDev()) { maintNow = md; maintLock = true; } } catch (e) { }                   // v56-16: 들어올 때 이미 점검 중이면 게임 말고 점검 화면부터
    getDoc(doc(db, "bans", uid)).then(b => { banned = b.exists(); }).catch(() => { });
    if (maintLock && !isDev()) { if (snap.exists()) { S = { ...snap.data() }; lastRev = S.rev || 0; } showMaintScreen(); return; }   // v56-16
    if (snap.exists()) { S = { ...snap.data() }; lastRev = S.rev || 0; await agreeGate(); startGame(); }
    else {
      await agreeGate();
      await resolveInvite();                 // v41: 초대 링크로 왔으면
      let seen = false; try { seen = !!localStorage.getItem("seenPrologue_" + uid); } catch (e) {}
      seen ? ($("adopt").hidden = false) : startPrologue();
    }
  } catch (e) {
    console.error(e);
    $("status").hidden = false; $("status").textContent = "불러오기 실패 (Firestore 규칙/설정 확인)"; $("bootLoad")?.remove();
  }
});


/* =========================================================
   v19 🏞 광장 — 접속 중인 친구들이 모이는 곳 + 광장 수다(채팅)
   ========================================================= */
Object.assign(PROPS, {
  fountain: () => art(64, 40, ({ R, E, P }) => {
    E(32, 30, 31, 9.5, "s"); E(32, 29, 27, 7.5, "w"); E(32, 29, 22, 5.5, "W");
    R(29, 10, 35, 27, "s"); E(32, 10, 9, 3, "s"); E(32, 9.5, 7, 2, "w");
    for (const [x, y] of [[32, 2], [31, 4], [33, 4], [30, 6], [34, 6], [32, 5], [24, 26], [40, 27], [18, 30], [46, 30], [30, 31], [36, 33]]) P(x, y, "j");
  }, { s: "#d9d4ce", w: "#8fd0f2", W: "#bfe8ff", j: "#ffffff" }, { flat: "Wj" }),
  bench: () => art(40, 20, ({ R }) => { R(2, 2, 37, 4, "b"); R(2, 6, 37, 8, "b"); R(0, 10, 39, 12, "b"); R(4, 13, 6, 19, "k"); R(33, 13, 35, 19, "k"); },
    { b: "#c98a6b", k: "#6b4a3a" }, {}),
  benchSnow: () => art(40, 20, ({ R }) => { R(2, 2, 37, 4, "b"); R(2, 6, 37, 8, "b"); R(0, 10, 39, 12, "b"); R(4, 13, 6, 19, "k"); R(33, 13, 35, 19, "k"); R(2, 0, 37, 1, "n"); R(0, 9, 39, 9, "n"); },
    { b: "#c98a6b", k: "#6b4a3a", n: "#ffffff" }, { flat: "n" }),
  lampPost: () => art(14, 52, ({ R, E }) => { R(6, 10, 7, 49, "k"); R(3, 49, 10, 51, "k"); E(7, 6, 5.5, 5.5, "y"); R(2, 1, 11, 2, "k"); }, { k: "#4a4a5a", y: "#fff2a8" }, { flat: "y" }),
  snowman: () => art(24, 34, ({ E, R, P }) => { E(12, 25, 9, 8, "w"); E(12, 11, 6.5, 6.5, "w"); P(10, 10, "k"); P(14, 10, "k"); R(12, 12, 14, 12, "o"); R(6, 16, 18, 18, "r"); R(15, 18, 17, 22, "r"); R(7, 2, 17, 4, "k"); R(9, 0, 15, 2, "k"); P(12, 23, "k"); P(12, 27, "k"); },
    { w: "#ffffff", k: "#2a2a3a", o: "#ff9f4a", r: "#ef4f5a" }, { flat: "kor" }),
  bush: () => art(30, 20, ({ E, P }) => { E(9, 12, 8, 7, "g"); E(20, 11, 9, 8, "g"); E(15, 8, 7, 6, "G");
    for (const [x, y] of [[8, 9], [19, 7], [24, 12], [13, 14], [16, 5]]) P(x, y, "f"); }, { g: "#6fbf6a", G: "#86d27f", f: "#ff8fb0" }, { flat: "f" }),
  pine: () => art(30, 44, ({ R }) => { for (let y = 2; y < 36; y++) { const hw = ((y - 2) % 11) * .9 + (y - 2) / 4 + 1; R(Math.round(15 - hw), y, Math.round(15 + hw), y, "g"); } R(13, 36, 16, 43, "k"); },
    { g: "#5aa65f", k: "#8a5a3c" }, {})
});
const PLAZA_MAX_MSG = 50, PLAZA_ON_MS = 3 * 60 * 1000;
const SEASON = (() => { const m = new Date().getMonth() + 1; return m <= 2 || m === 12 ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "autumn"; })();
const SEASON_N = { winter: "❄️ 겨울 광장", spring: "🌸 봄 광장", summer: "🌿 여름 광장", autumn: "🍁 가을 광장" };
let plazaOn = false, plazaRaf = 0, plazaUnsub = null, plazaMsgs = [], plazaSys = [], plazaLastSend = 0;
const plazaPets = new Map();   // uid → { x, y, tx, ty, wait, dir, key, el, emoT, emoSeen }

function plazaMisState() {
  if (!S.plazaM || S.plazaM.day !== today()) S.plazaM = { day: today(), greet: 0, chat: 0, pet: 0, claimed: false };
  S.plazaM.chat ??= 0;
  return S.plazaM;
}
/* v22: 광장에 같이 있는 친구 아이를 톡 터치 → 쓰다듬기 */
let lastTouch = 0;
function plazaTouch(id, p) {
  if (snowArmed) return throwSnow(id, p);
  if (Date.now() - lastTouch < 800) return; lastTouch = Date.now();
  p.wait = Math.max(p.wait, 1.5);
  pzPop(id, p);                                         // v58-38: 누르기만 하면 메뉴만 (하트·쓰다듬기는 💗 버튼 눌렀을 때)                                         // v42: 놀러가기 · 친구 신청 · 신고/차단
}
/* v42 광장에서 친구 누르면 작은 메뉴 */
let pzPopT = 0;
function pzPop(id, p) {
  const field = $("pzField"); if (!field) return;
  document.getElementById("pzPop")?.remove(); clearTimeout(pzPopT);
  const el = document.createElement("div"); el.id = "pzPop"; el.className = "pzPop";
  const fr = isFriend(id), sent = freqOut.some(r => r.to === id), back = freqIn.some(r => r.from === id);
  el.innerHTML = `<b>${esc(p.d.owner || "친구")}네 ${esc(p.d.name || "")}</b>
    <div class="ppBtns"><button data-pp="pet">💗 쓰다듬기</button><button data-pp="visit">🏠 놀러가기</button>${fr ? `<button disabled>👫 친구</button>` : sent ? `<button disabled>⏳ 신청함</button>` : `<button data-pp="fr" class="ppFr">👫 ${back ? "신청 수락" : "친구 신청"}</button>`}<button data-pp="more" aria-label="신고·차단">⋯</button></div>`;
  field.appendChild(el);
  {                                                     // v44: 광장 가장자리에서 잘리지 않게 (px 로 안쪽에 맞추기)
    const fw = field.clientWidth, fh = field.clientHeight, pw = el.offsetWidth, ph = el.offsetHeight;
    // v57-21: 햄찌 머리 위 💗가 보이게 메뉴는 햄찌 아래쪽에 (아래 공간 없으면 위로)
    const x = Math.max(pw / 2 + 6, Math.min(fw - pw / 2 - 6, p.x / 100 * fw)), below = p.y / 100 * fh + 42;
    const y = below + ph + 6 <= fh ? below + ph : Math.max(ph + 6, (p.y - 16) / 100 * fh);
    el.style.left = x + "px"; el.style.top = y + "px";
  }
  el.onclick = async e => {
    const b = e.target.closest("[data-pp]"); if (!b) return; e.stopPropagation();
    if (b.dataset.pp === "pet") { lastTouch = 0; clearTimeout(pzPopT); pzPopT = setTimeout(() => el.remove(), 6000); showPzEmo(p, "💗"); p.el.classList.remove("petted"); void p.el.offsetWidth; p.el.classList.add("petted"); p.wait = Math.max(p.wait, 2); feel("tap");
      const m = plazaMisState(); if (!m.pet) { plazaMis("pet"); toast(`💗 ${p.d.name}${ig(p.d.name)} 좋아해!`); }
      return; }
    if (b.dataset.pp === "visit") { el.remove(); openVisit(id, true); }
    if (b.dataset.pp === "more") { el.remove(); openUserMenu({ id, owner: p.d.owner, name: p.d.name, breed: p.d.breed, kind: "user" }); }
    if (b.dataset.pp === "fr") { b.disabled = true; b.textContent = "⏳ 보내는 중…"; const ok = await sendFriendReqTo(id, p.d); b.textContent = ok ? (isFriend(id) ? "👫 친구" : "⏳ 신청함") : "👫 친구 신청"; if (!ok) b.disabled = false; }
  };
  pzPopT = setTimeout(() => el.remove(), 6000);
}
function plazaMis(k) {
  if (!S) return;
  const m = plazaMisState();
  if (k === "greet") m.greet = Math.min(3, m.greet + 1); else if (k === "chat") m.chat = Math.min(1, m.chat + 1); else m.pet = Math.min(1, m.pet + 1);
  if (m.greet >= 3 && m.chat >= 1 && m.pet >= 1 && !m.claimed) {
    m.claimed = true; addSeeds(10, "mission"); addLog("🏞 광장 미션 완료! 🌻+10"); toast("🏞 광장 미션 완료! 씨앗 +10"); render();
  }
  save(); paintPlazaMis();
}
function paintPlazaMis() {
  const el = $("pzMis"); if (!el || !S) return;
  const m = plazaMisState();
  el.innerHTML = m.claimed ? "📋 광장 미션 완료! 🌻+10" : `📋 광장 미션 · 인사 ${m.greet}/3 · 채팅 ${m.chat}/1 · 쓰다듬기 ${m.pet}/1 <small>→ 🌻+10</small>`;
}

function openPlaza() {
  setTimeout(syncRowsMode, 0); try { tut("plaza"); } catch (e) { }
  if (S && uid) guideOnce("plaza", true);   // v56 처음 한 번
  if (!S || !uid) { toast("로그인하면 광장에 갈 수 있어!"); return; }
  if (plazaOn) return;
  if (typeof cityOn !== "undefined" && cityOn) closeCity();
  plazaOn = true; navSoon();
  let el = $("plaza");
  if (!el) {
    el = document.createElement("section"); el.id = "plaza"; document.body.appendChild(el);
  }
  const winter = SEASON === "winter";
  el.className = "pz-" + SEASON;
  el.innerHTML = `<div class="pzWrap">
    <div class="pzTop"><h2>🏞 광장</h2><button class="pzChip chChip" data-chchip>📍 채널</button><span class="pzChip on" id="pzCount">🟢 1명 접속 중</span><span class="pzAvs" id="pzAvs"></span>
      <span class="pzChip pzSeason">${SEASON_N[SEASON].split(" ").slice(0, 2).join(" ")}<i class="pzWxD"> · </i><span id="pzWx">${WX_LABEL[WX] || ""}</span></span>${isDev() ? `<button class="pzChip pzGhostBtn" id="pzGhostBtn">👻</button>` : ""}<button class="pzBack" id="pzBack">🏠 우리 집으로</button></div>
    <div class="pzRow"><div class="pzMain">
      <div class="pzField" id="pzField">
        <div class="pzHill"></div><div class="pzPath"></div><div class="pzFall"></div>
        <div class="pzSign">🌻 해바라기 광장</div>
        <div class="pzIt" style="left:4%;top:8%;width:10%">${prop(winter ? "tree" : "pine")}</div>
        <div class="pzIt" style="left:84%;top:6%;width:12%">${prop(winter ? "tree" : "pine")}</div>
        <div class="pzIt" style="left:22%;top:22%;width:2.2%">${prop("lampPost")}</div>
        <div class="pzIt" style="left:76%;top:22%;width:2.2%">${prop("lampPost")}</div>
        ${wishOn() ? `<button class="pzIt pzBigTree pzWish" id="pzWish" style="left:41%;top:23%;width:18%" title="소원 트리">${prop("bigTree")}<i class="tw t1"></i><i class="tw t2"></i><i class="tw t3"></i><i class="tw t4"></i><i class="tw t5"></i>${WISH_DOTS.map(([x, y, c], i) => `<b class="wDot" style="left:${x}%;top:${y}%;background:${WISH_COL[c]};animation-delay:${i * .3}s"></b>`).join("")}<em>🎄 소원 트리</em></button>` : `<div class="pzIt" style="left:38%;top:30%;width:24%">${prop("fountain")}</div>`}
        <button class="pzSpot" id="spCafe" data-spot="cafe" style="left:3%;top:33%;width:18%"><span>${prop("cafeSet")}</span><em>☕ 광장 카페</em></button>
        <button class="pzSpot" id="spSwing" data-spot="swing" style="left:73%;top:21%;width:16%"><span>${prop("swingSet")}</span><em>🎠 그네</em></button>
        <div class="pzIt" style="left:88%;top:62%;width:${winter ? 7 : 10}%">${prop(winter ? "snowman" : "bush")}</div>
        <button class="pzPond${icyNow() ? " ice" : ""}" id="pzPond" title="낚시하기"><span>${prop("pond")}</span><em>${icyNow() ? "❄️ 얼음 낚시" : "🎣 낚시터"}</em></button>
      </div>
      <button class="pzStrip" id="pzStrip" hidden><span class="psT"></span><span class="psS"></span><i>›</i></button>
      <div class="snBox" id="snBox" hidden></div>
      <div class="pzEmos"><span class="lb">빠른 반응</span>${["👋", "😆", "❤️", "😴", "🎉"].map(e => `<button class="pzEmo" data-e="${e}">${e}</button>`).join("")}${snowFightOn() ? `<button class="pzEmo snowMode" id="snowMode" title="눈싸움">☃️</button>` : ""}<span class="pzMis" id="pzMis"></span></div>
      <div class="pzCoop" data-coopbox="small"></div>
      ${snowFightOn() ? `<p class="sfInfo" id="sfInfo"></p>` : ""}
    </div>
    <div class="pzChat"><div class="hd">💬 광장 수다<button class="pzChatBig" id="pzChatBig" title="수다 크게 보기">⤢ 크게</button></div>
      <div class="pzLog" id="pzLog"><div class="pzSys">불러오는 중…</div></div>
      <div class="ft"><input id="pzIn" maxlength="50" placeholder="한마디 남기기…" autocomplete="off"><button class="go" id="pzSend">보내기</button></div>
    </div></div>
    <p class="pzTip">💡 친구 아이를 톡 누르면 쓰다듬어 줄 수 있어 💗 (친구 집에 놀러가기는 랭킹에서) · 3분 넘게 안 보이면 집으로 돌아가</p></div>`;
  el.hidden = false; document.body.classList.add("inPlaza");
  $("pzBack").onclick = closePlaza;
  if ($("pzGhostBtn")) $("pzGhostBtn").onclick = toggleGhost;
  $("pzPond").onclick = () => fishAt(["fish", "dex"], "🎣 광장 연못");
  $("pzField").addEventListener("click", e => { if (!e.target.closest("#pzPop, .pzPet")) { $("pzPop")?.remove(); clearTimeout(pzPopT); } });   // v57-21 빈 곳 누르면 친구 메뉴 닫기
  if ($("pzWish")) $("pzWish").onclick = e => { e.stopPropagation(); openWishTree(); };
  el.querySelectorAll(".pzSpot").forEach(b => b.onclick = e => { e.stopPropagation(); goSpot(b.dataset.spot); });
  applyPlazaWx(); startSnowman();
  $("pzSend").onclick = sendPlaza;
  $("pzIn").addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) sendPlaza(); });
  $("pzLog").addEventListener("click", e => {                 // v37: 남의 수다를 누르면 신고·차단
    const row = e.target.closest(".pzM[data-mid]"); if (!row) return;
    const m = plazaMsgs.find(x => x.id === row.dataset.mid); if (!m) return;
    openUserMenu({ id: m.uid, owner: m.owner, name: m.name, breed: m.breed, kind: "chat", text: m.text, msgId: m.id });
  });
  el.querySelectorAll(".pzEmo[data-e]").forEach(b => b.onclick = () => plazaEmo(b.dataset.e));
  if ($("snowMode")) $("snowMode").onclick = toggleSnowMode;
  snowArmed = false; paintSnowFight();
  plazaPets.clear(); plazaSys = [];
  if (meGhost()) S.hide = true;                          // v44: 예전 버전에서 켠 그림자도 확실히 숨기
  else if (S.hide && evLoaded) S.hide = false;              // v43: 그림자 이벤트가 끝났으면 다시 보이기
  S.plaza = Date.now(); S.seen = S.plaza; S.city = null; save(true);   // v58-37: 광장 오면 도시 자리 비우기
  paintPlazaMis(); plazaSync(); paintGhostBtn(); listenCoop(); paintCoop();
  subPlazaChat();
  let last = performance.now();
  const loop = now => { const dt = Math.min(.05, (now - last) / 1000); last = now; plazaStep(dt); plazaRaf = requestAnimationFrame(loop); };
  plazaRaf = requestAnimationFrame(loop);
  // v58-39 📱 폰은 메인처럼 한 화면: 같이 하기(눈사람·협동)는 한 줄로 접고 → 누르면 창 · 광장 크기는 남는 높이에 맞춰
  $("pzChatBig").onclick = () => {           // v58-45: 폰에서 수다 크게 보기 ↔ 광장으로
    const on = document.body.classList.toggle("pzChatFull"); $("pzChatBig").textContent = on ? "⤡ 광장 보기" : "⤢ 크게";
    if (!on) fitPlaza(); const lg = $("pzLog"); if (lg) lg.scrollTop = lg.scrollHeight;
  };
  $("pzStrip").onclick = () => parkIn("🤝 다 같이 하기", [$("snBox"), el.querySelector(".pzCoop"), $("sfInfo")], true);
  try { pzStripObs?.disconnect(); pzStripObs = new MutationObserver(pzStripPaint); [$("snBox"), el.querySelector(".pzCoop"), $("sfInfo")].forEach(x => x && pzStripObs.observe(x, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] })); } catch (e) { }
  pzStripPaint(); fitPlaza(); setTimeout(fitPlaza, 300);
}
let pzStripObs = null;
function pzStripPaint() {
  const st = $("pzStrip"); if (!st) return;
  const sn = $("snBox"), co = document.querySelector("#plaza .pzCoop, .parkBox .pzCoop"), sf = $("sfInfo");
  const vis = x => x && !x.hidden && x.textContent.trim();
  const src = vis(sn) ? sn : vis(co) ? co : null;
  st.hidden = !src && !vis(sf);
  if (st.hidden) return;
  const tEl = src?.querySelector(".snT, .cpT, h4, h3"), t = src ? ((tEl?.firstChild?.textContent || tEl?.textContent || "다 같이 하기").trim()) : "☃️ 눈싸움";
  const on = src?.querySelector(".on")?.textContent?.trim() || (vis(sf) ? sf.textContent.trim() : "");
  st.querySelector(".psT").textContent = /^\p{Extended_Pictographic}/u.test(t) ? t : "🤝 " + t;
  st.querySelector(".psS").textContent = on;
  fitPlaza();
}
function fitPlaza() {
  const el = $("plaza"), f = $("pzField"); if (!el || !f || !plazaOn) return;
  if (!isPhone() || el.querySelector(".parked")) { f.style.width = ""; f.style.height = ""; f.style.aspectRatio = ""; return; }
  const wrap = el.querySelector(".pzWrap"), cs = getComputedStyle(el), csw = getComputedStyle(wrap);
  const H = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(csw.paddingTop) - parseFloat(csw.paddingBottom);
  const W = wrap.clientWidth - parseFloat(csw.paddingLeft) - parseFloat(csw.paddingRight);
  const parts = [el.querySelector(".pzTop"), $("pzStrip"), el.querySelector(".pzEmos")].filter(x => x && !x.hidden && x.offsetParent);
  const used = parts.reduce((a, x) => a + x.offsetHeight + 8, 0);
  // v58-46: 폭은 꽉 채우고(오른쪽 여백 X) 높이만 줄이기 · 너무 납작해지면 그때만 폭도 줄이기
  const chatMin = H < 560 ? 150 : H < 700 ? 200 : 270, fh = Math.max(190, Math.min(W * 3.4 / 4, H - used - chatMin - 8)), minH = W * 2.7 / 4;
  f.style.aspectRatio = "auto";
  if (fh >= minH) { f.style.width = W + "px"; f.style.height = fh + "px"; }
  else { f.style.height = fh + "px"; f.style.width = Math.min(W, fh * 4 / 2.7) + "px"; }
}
addEventListener("resize", () => { if (plazaOn) fitPlaza(); });
function closePlaza() {
  setTimeout(syncRowsMode, 0); document.body.classList.remove("pzChatFull");
  if (!plazaOn) return;
  plazaOn = false; navSoon();
  cancelAnimationFrame(plazaRaf); plazaUnsub?.(); plazaUnsub = null;
  const el = $("plaza"); if (el) { el.hidden = true; el.innerHTML = ""; }
  document.body.classList.remove("inPlaza");
  plazaPets.clear();
  clearInterval(cafeT); cafeT = 0; snUnsub?.(); snUnsub = null;
  if (S) { S.plaza = 0; S.plazaSpot = null; if (!meGhost()) S.hide = false; save(true); }
}
document.addEventListener("keydown", e => { if (e.key === "Escape" && plazaOn && $("modal").hidden) closePlaza(); });

/* 광장에 있는 아이들 (나 + 3분 안에 광장에 있던 친구) */
function plazaList() {
  const now = Date.now(), out = [];
  if (S) out.push({ id: uid, d: { ...S, plaza: now, seen: now }, me: true });
  for (const r of rows) if (r.id !== uid && r.d.plaza && sameCh(r.d) && now - r.d.plaza < PLAZA_ON_MS && now - (r.d.seen || 0) < PLAZA_ON_MS && !((r.d.city?.t || 0) > r.d.plaza)) {   // v58-37: 광장보다 나중에 도시에 간 사람은 광장에서 빼기
    if (isGhost(r.d)) out.push({ id: r.id + "#g", d: r.d, me: false, gh: true });   // v43: 운영자 대신 따로 돌아다니는 그림자
    if (!r.d.hide && !isGhost(r.d)) out.push({ id: r.id, d: r.d, me: false });      // 숨은 운영자 본모습은 안 보임
  }
  return out;
}
function plazaSync() {
  const field = $("pzField"); if (!field) return;
  const list = plazaList(), seenIds = new Set();
  for (const { id, d, me, gh: ghx } of list) {
    seenIds.add(id);
    let p = plazaPets.get(id);
    const gh = !!ghx, gMe = me && meHidden();
    const key = `${gh ? "G" : gMe ? "M" : ""}|${d.breed}|${!!d.sleeping}|${JSON.stringify(d.acc || {})}|${d.name}|${d.owner}`;
    if (!p) {
      const x = 12 + Math.random() * 76, y = 62 + Math.random() * 26;
      p = { x, y, tx: x, ty: y, wait: Math.random() * 2, dir: 1, key: "", el: document.createElement("div"), emoSeen: d.plazaEmo?.t || 0, sbSeen: d.snowball?.t || 0 };
      p.el.className = "pzPet" + (me ? " me" : "");
      p.el.innerHTML = `<div class="pzEmoF"></div><div class="pzBub" hidden></div><div class="pzUmb">${prop("umbrella")}</div><div class="pzSpr"></div><div class="pzSh"></div><div class="pzTag"></div>`;
      if (!me) p.el.onclick = () => p.ghost ? catchGhost(id, p) : plazaTouch(id, p);
      field.appendChild(p.el); plazaPets.set(id, p);
      if (gh && plazaOn && plazaSys.length < 30) plazaSys.push({ t: Date.now(), m: "👀 어디선가 이상한 기척이…" });
      if (!me && !gh && plazaOn && plazaSys.length < 30 && performance.now() > 1500) plazaSys.push({ t: Date.now(), m: `${petEmo(d.breed)} ${esc(d.name)}(${esc(d.owner || "친구")}네)${hasBat(d.name) ? "이" : "가"} 광장에 놀러 왔어` });
    }
    p.d = d; p.me = me; p.ghost = gh;
    p.el.classList.toggle("pzGhost", gh); p.el.classList.toggle("ghostMe", gMe);   // v43 👻
    if (!gh) p.el.classList.remove("on");
    if (p.key !== key) {
      p.key = key;
      p.el.querySelector(".pzSpr").innerHTML = gh ? sprA("golden", false, {}) : sprA(d.breed, !!d.sleeping, d.acc);
      const tg = p.el.querySelector(".pzTag"); tg.classList.toggle("hasTtl", !gh && !!TITLES[d.title]);
      tg.innerHTML = gh ? "???" : `${TITLES[d.title] ? `<small class="ttl">${TITLES[d.title].i} ${TITLES[d.title].n}</small>` : ""}<span class="nmT">${me ? "⭐ " : ""}${gMe ? "🫥 " : ""}${esc(d.name)} · ${esc(d.owner || "친구")}네</span>`;   // v57-21 칭호는 위에 작은 칩, 이름은 원래 이름표
      p.el.classList.toggle("zz", !!d.sleeping);
    }
    if (!me) {   // 친구가 낚시 중이면 연못 앞에 나란히, 그네·카페에 있으면 거기로
      const sp2 = d.plazaSpot, live = sp2 && Date.now() - sp2.t < (sp2.s === "swing" ? SWING_MS + 4000 : PLAZA_ON_MS);
      const want = isAngler(d) ? "fish" : live ? sp2.s : null;
      if (want && p.spot !== want) { p.spot = want; p.at = false; } else if (!want && p.spot) leaveSpot(p);
    } else {
      if (S.fishing && p.spot !== "fish") { p.spot = "fish"; p.at = false; }
      else if (!S.fishing && p.spot === "fish") leaveSpot(p);
    }
    const sb = d.snowball;   // v27 친구가 던진 눈덩이
    if (!me && sb?.t > (p.sbSeen || 0)) { p.sbSeen = sb.t; if (Date.now() - sb.t < 15000) { const tg = plazaPets.get(sb.to); if (tg) { flySnow(p, tg); if (sb.to === uid) toast(`❄️ ${d.name}${ig(d.name)} 나한테 눈덩이를 던졌어!`); } } }
    const em = d.plazaEmo;   // 이모티콘 반응: 새로 들어온 것만 4초 보여주기
    if (em && em.t > p.emoSeen) { p.emoSeen = em.t; if (Date.now() - em.t < 15000) showPzEmo(p, em.e); }
  }
  for (const [id, p] of plazaPets) if (!seenIds.has(id)) { p.el.remove(); plazaPets.delete(id); }
  const vis = list.filter(x => !x.gh);     // 그림자는 인원·얼굴에서 빼기
  $("pzCount").textContent = `🟢 ${vis.length}명 접속 중`;
  $("pzAvs").innerHTML = vis.slice(0, 10).map(({ d }) => `<span title="${esc(d.name)} · ${esc(d.owner || "")}네">${sprA(d.breed, !!d.sleeping, d.acc)}</span>`).join("") + (vis.length > 10 ? `<b>+${vis.length - 10}</b>` : "");
}
function showPzEmo(p, e) {
  const f = p.el.querySelector(".pzEmoF");
  f.textContent = e; f.classList.remove("on"); void f.offsetWidth; f.classList.add("on");
}
function plazaStep(dt) {
  const now = Date.now();
  for (const [id, p] of plazaPets) {
    if (p.spot && !p.d.sleeping) {
      const a = spotAt(p, id), dx = a[0] - p.x, dy = a[1] - p.y, dist = Math.hypot(dx, dy);
      if (dist > .5) { const v = 9 * dt / dist; p.x += dx * Math.min(1, v); p.y += dy * Math.min(1, v); if (Math.abs(dx) > .2) p.dir = dx < 0 ? -1 : 1; p.at = false; }
      else if (!p.at) { p.x = a[0]; p.y = a[1]; p.at = true; p.dir = SPOTS[p.spot].dir; if (p.me) arriveSpot(p); }
      p.el.classList.toggle("swinging", p.at && p.spot === "swing");
      p.el.classList.toggle("sitting", p.at && p.spot === "cafe");
      p.el.classList.toggle("angling", p.at && p.spot === "fish");
      if (p.at && p.spot === "fish" && (Math.abs(p.x - a[0]) > .3 || Math.abs(p.y - a[1]) > .3)) p.at = false;   // 줄 순서 바뀌면 다시 자리 잡기
    } else if (!p.d.sleeping) {
      if (p.wait > 0) p.wait -= dt;
      else {
        const dx = p.tx - p.x, dy = p.ty - p.y, dist = Math.hypot(dx, dy);
        if (dist < .4) { p.wait = 1.5 + Math.random() * 4; p.tx = 8 + Math.random() * 84; p.ty = 60 + Math.random() * 30; }
        else { const v = 6 * dt / dist; p.x += dx * Math.min(1, v); p.y += dy * Math.min(1, v); if (Math.abs(dx) > .2) p.dir = dx < 0 ? -1 : 1; }
      }
    }
    if (p.ghost) ghostTick(p, dt);
    p.el.style.left = p.x + "%"; p.el.style.top = p.y + "%"; p.el.style.zIndex = Math.round(p.y * 10);
    p.el.querySelector(".pzSpr").style.transform = `scaleX(${-p.dir})`;
    p.el.classList.toggle("walk", !p.d.sleeping && (p.spot ? !p.at : p.wait <= 0));
    // 말풍선: 10초 안에 한 말
    const msg = plazaMsgs.findLast?.(m => m.uid === id) || [...plazaMsgs].reverse().find(m => m.uid === id);
    const b = p.el.querySelector(".pzBub"), show = msg && now - msg.t < 10000;
    if (show) { const tx = clean(msg.text); if (b.textContent !== tx) b.textContent = tx; b.hidden = false; } else b.hidden = true;
  }
}
function paintPlazaLog() {
  const log = $("pzLog"); if (!log) return;
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  const d = new Date(), wd = "일월화수목금토"[d.getDay()];
  const items = [...plazaMsgs.map(m => ({ t: m.t, m })), ...plazaSys.map(x => ({ t: x.t, sys: x.m }))].sort((a, b) => a.t - b.t);
  log.innerHTML = `<div class="pzDay">${d.getMonth() + 1}월 ${d.getDate()}일 (${wd})</div>` + (items.length ? items.map(x => x.sys ? `<div class="pzSys">${x.sys}</div>` : (() => {
    const m = x.m, me = m.uid === uid, gm = m.breed === "ghost";   // v43 👻 그림자 운영자 말
    return `<div class="pzM${me ? " mine" : ""}${gm ? " gMsg" : ""}"${me || gm ? "" : ` data-mid="${esc(m.id || "")}" role="button" tabindex="0" title="눌러서 신고·차단"`}><span class="av">${gm ? sprA("golden", false, {}) : sprA(m.breed, false, m.acc)}</span><div class="bd"><div class="nm">${gm ? "👻 ???" : `${esc(m.name)} · ${esc(m.owner || "친구")}네`}</div><div class="tx">${esc(clean(m.text))}</div></div><span class="tm">${hhmm(m.t)}</span></div>`;
  })()).join("") : `<div class="pzSys">아직 오늘 대화가 없어. 먼저 인사해볼까? 👋</div>`);
  if (atBottom || plazaMsgs.at(-1)?.uid === uid) log.scrollTop = log.scrollHeight;
}
const PLAZA_CD = 1000;                 // v23: 1초에 1번 (서버 규칙에서도 똑같이 막음)
let plazaLastText = "";
async function sendPlaza() {
  const inp = $("pzIn"), text = inp.value.trim().slice(0, 50);
  if (!text) return;
  if (banned) { toast("⛔ 운영정책 위반으로 채팅이 제한되었어요. 이의 신청은 🏙 도시 → 📮 우체국 → 🙋 문의 게시판으로 해 주세요"); return; }
  if (!S.ch) { toast("📍 채널 찾는 중… 잠깐만!"); return; }
  if (hasBad(text)) { toast("고운 말을 써줘 🙏 (욕설·비하 표현은 보낼 수 없어)"); return; }
  if (Date.now() - plazaLastSend < PLAZA_CD) { toast("조금만 천천히~ (1초에 1번)"); return; }
  if (text === plazaLastText) { toast("같은 말은 연속으로 못 보내! 🙊"); return; }
  plazaLastSend = Date.now(); inp.value = "";
  try {
    // 메시지 + 내 '마지막 채팅' 기록을 한 번에 저장 → 규칙이 1초 간격·같은 말 연속을 서버에서도 확인
    const b = writeBatch(db);
    const gm = meHidden();
    b.set(doc(collection(db, "plaza")), { uid, name: gm ? "???" : S.name, owner: gm ? "👻" : S.owner || "", breed: gm ? "ghost" : S.breed, acc: gm ? {} : S.acc || {}, text, t: Date.now(), day: dayKey(), ch: S.ch || 1, hr: hrKey(0), chHr: `${S.ch || 1}_${hrKey(0)}` });
    b.set(doc(db, "plazaRate", uid), { ts: serverTimestamp(), last: text });
    await b.commit();
    plazaLastText = text;
    plazaMis("chat"); plazaMis("greet");
  } catch (e) {
    console.error(e); inp.value = text;
    toast(e.code === "permission-denied" ? "보내기 실패… 너무 빠르거나 같은 말이야 (계속 그러면 Firestore 규칙을 새로 게시해줘)" : "보내기 실패… 잠시 후 다시 해줘");
  }
}
function plazaEmo(e) {
  if (!S) return;
  if (Date.now() - (S.plazaEmo?.t || 0) < 2000) return;
  S.plazaEmo = { e, t: Date.now() }; save(true);
  const me = plazaPets.get(uid); if (me) { me.emoSeen = S.plazaEmo.t; showPzEmo(me, e); }
  plazaMis("greet");
}
setInterval(() => { if (plazaOn) { plazaSync(); paintPlazaLog(); } }, 30000);
$("aPlaza")?.addEventListener("click", openPlaza);


/* =========================================================
   v21 📬 운영자 선물함 + 🙋 문의 게시판
   - hamsters/{uid}/mail/{id} : 운영자(devEmails)만 보낼 수 있고, 받은 사람은 claimed 만 바꿀 수 있음
   - inquiries/{id}           : 쓴 사람 + 운영자만 읽기, 답장은 운영자만
   ========================================================= */
const isDev = () => { const e = auth.currentUser?.email; return !!(e && DEV_EMAILS.includes(e.toLowerCase())); };
const ASK_CATS = { restore: "🔧 복원 요청", bug: "🐞 버그 신고", idea: "💡 건의", etc: "💬 기타" };
const GIFT_NUMS = [["seeds", "🌻 씨앗", 0, 9999], ["coins", "🪙 코인", 0, 5000], ["badges", "🏅 뱃지", 0, 99], ["xp", "⭐ 경험치", 0, 9999], ["energy", "⚡ 기운 (+0~100)", 0, 100]];
const GIFT_FLAGS = { full: "💊 상태 전부 회복 (배·행복·청결·기운, 둘째도)", adopt2: "🐣 둘째 입양권", reset: "🎁 오늘 보물 상자 다시 하기" };

function giftLines(it = {}) {
  const out = [];
  if (it.seeds) out.push(`🌻 씨앗 +${it.seeds}`);
  if (it.coins) out.push(`🪙 코인 +${it.coins}`);
  if (it.badges) out.push(`🏅 뱃지 +${it.badges}`);
  if (it.xp) out.push(`⭐ 경험치 +${it.xp}`);
  if (it.energy) out.push(it.energy === true ? "⚡ 기운 가득 충전" : `⚡ 기운 +${it.energy}`);
  if (it.full) out.push("💊 상태 전부 회복");
  if (it.adopt2) out.push("🐣 둘째 입양권");
  if (it.reset) out.push("🎁 보물 상자 다시 하기");
  for (const k of it.deco || []) { const d = DECOS.find(x => x.k === k); if (d) out.push(`🛋 ${d.n}`); }
  for (const k of it.acc || []) if (ACCS[k]) out.push(`🎀 ${ACCS[k].n}`);
  for (const k of it.theme || []) { const [kind, key] = k.split(":"); const t = (kind === "wall" ? WALLS : FLOORS)[key]; if (t) out.push(`🖼 ${t.n}`); }
  return out;
}
let noFly = false;   // v58-22: 선물 받을 땐 왼쪽 위 +씨앗 둥실 안 띄움
function applyGift(it = {}, src = "mail") { noFly = true; try { applyGift0(it, src); } finally { noFly = false; } }
function applyGift0(it = {}, src = "mail") {
  if (it.seeds) addSeeds(+it.seeds, src);
  if (it.coins) addCoins(+it.coins, src);
  if (it.badges) S.badges = (S.badges || 0) + +it.badges;
  if (it.xp) gain(+it.xp);
  if (it.energy) { const n = it.energy === true ? 100 : +it.energy; S.energy = clamp(S.energy + n); if (S.pet2) S.pet2.energy = clamp((S.pet2.energy ?? 0) + n); }
  if (it.full) { BARS.forEach(([k]) => S[k] = 100); if (S.pet2) BARS.forEach(([k]) => S.pet2[k] = 100); }
  if (it.adopt2) S.adopt2Ticket = true;
  if (it.reset) { S.chest = null; S.rouletteDay = null; }
  if (it.deco?.length) S.owned = [...new Set([...(S.owned || []), ...it.deco])];
  if (it.acc?.length) S.accOwned = [...new Set([...(S.accOwned || []), ...it.acc])];
  if (it.theme?.length) S.themes = [...new Set([...(S.themes || []), ...it.theme])];
  try { giftFx(giftLines(it)); } catch (e) { }                  // v50 🎁 상자 열기
}

/* =========================================================
   v41 🎉 이벤트 (운영자가 개발자 메뉴에서 올리기) + 👫 친구 초대 이벤트
   - events/{id}: 제목·설명·기간·보상 / events/{id}/claims/{uid}: 받음 기록 (한 사람 1번)
   - invites/{새친구uid}: 누가 초대했는지 · join → lv5 · 초대한 사람이 보상 받으면 claimed
   ========================================================= */
const EV_ICONS = ["🎉", "👻", "🎄", "🎁", "🐹", "🎣", "🌻", "❄️", "🎂", "🏆", "💌"];
const INV_LATE = 14 * 864e5, INV_MAX = 10, INV_LV = 5, INV_JOIN = { seeds: 100 }, INV_LV_ME = { seeds: 200 }, INV_LV_HOST = { seeds: 300, badges: 1 };
let evLoaded = false, events = [], evUnsub = null, evGot = new Set(), invList = [], invUnsub = null, pendingInviter = null, pendingInviterName = "";
// 초대 링크(?invite=코드)로 들어오면 기억해두기
try { const c = new URLSearchParams(location.search).get("invite"); if (c) localStorage.setItem("inviteCode", c.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6)); } catch (e) { }
const evNow = () => Date.now();
const evActive = e => e.on !== false && e.start <= evNow() && evNow() <= e.end;
const ghostLive = () => events.some(e => e.ghost && evActive(e));
const evFmt = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const evLeft = e => { const ms = e.end - evNow(); if (ms <= 0) return "끝남"; const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5); return d ? `${d}일 남음` : h ? `${h}시간 남음` : "곧 끝나"; };
const hasItems = it => it && giftLines(it).length > 0;
// v45: 선물 있는 이벤트는 내가 입양(가입)한 뒤에 올라온 것만 보여 · 받기 (가입 전에 끝난/올라온 선물은 안 뜨게)
const evMadeAt = e => e.t0 || e.t || e.start || 0;
const evForMe = e => !hasItems(e.items) || !acctBorn(S) || evMadeAt(e) >= acctBorn(S);
function listenEvents() {
  if (evUnsub || !uid) return;
  evUnsub = onSnapshot(query(collection(db, "events"), where("on", "==", true)), async q => {
    events = q.docs.map(d => ({ id: d.id, ...d.data() })).filter(evForMe).sort((a, b) => b.start - a.start); evLoaded = true;
    // 내가 받은 이벤트 (이벤트 수가 적어서 하나씩 확인)
    await Promise.all(events.filter(e => (hasItems(e.items) || e.ghost) && !evGot.has(e.id)).map(e => getDoc(doc(db, "events", e.id, "claims", uid)).then(c => { if (c.exists()) evGot.add(e.id); }).catch(() => { })));
    paintEvChip(); if ($("evBox")) paintEvents(); paintGhostBtn(); listenGhostClaims(); if (plazaOn) plazaSync();
    maybeEvPopup();
  }, e => console.error(e));
}
function evClaimable() { return events.filter(e => evActive(e) && hasItems(e.items) && !evGot.has(e.id)).length + invList.filter(i => i.stage === "lv5" && !i.claimed).length * ((S?.invN || 0) < INV_MAX ? 1 : 0); }
function paintEvChip() {
  const b = $("evChip"); if (!b) return;
  const n = evClaimable(), live = events.some(e => !e.ghost && evActive(e)), gl = ghostLive() && S?.ghostDay !== dayKey();
  b.hidden = false; b.innerHTML = `<i class="ci">🎉</i>이벤트${n ? `<span class="evDot">${n}</span>` : live ? `<span class="evDot live"></span>` : gl ? `<span class="evDot gh"></span>` : ""}`;
}
function maybeEvPopup() {
  if (!S) return;
  let seen = []; try { seen = JSON.parse(localStorage.getItem("evSeen_" + uid) || "[]"); } catch (e) { }
  const fresh = events.filter(e => !e.ghost && evActive(e) && !seen.includes(e.id));   // 그림자는 팝업 없이 소문으로만
  if (!fresh.length) return;
  if (!$("modal").hidden || plazaOn || cityOn || $("agreeGate")) { setTimeout(maybeEvPopup, 5000); return; }
  try { localStorage.setItem("evSeen_" + uid, JSON.stringify([...seen, ...fresh.map(e => e.id)].slice(-50))); } catch (e) { }
  openEvents(true);
}
function openEvents(isNew) {
  if (!S) return;
  openModal(isNew ? "🎉 새 이벤트가 열렸어!" : "🎉 이벤트", `<div id="evBox"></div>`);
  paintEvents();
}
function paintEvents() {
  const box = $("evBox"); if (!box) return;
  const now = evNow(), ev2 = events.filter(e => !e.ghost), live = ev2.filter(evActive), soon = ev2.filter(e => e.on !== false && e.start > now), past = ev2.filter(e => e.end < now && now - e.end < 30 * 864e5);
  const card = e => { const got = evGot.has(e.id), items = hasItems(e.items), act = evActive(e);
    return `<div class="evCard${act ? " live" : ""}"><div class="evIco">${esc(e.icon || "🎉")}</div><div class="evMain">
      <b>${esc(e.title)}</b><small>${evFmt(e.start)} ~ ${evFmt(e.end)}${act ? ` · <em>${evLeft(e)}</em>` : e.start > now ? " · 예정" : " · 끝남"}</small>
      ${e.desc ? `<p>${esc(e.desc).replace(/\n/g, "<br>")}</p>` : ""}
      ${items ? `<ul class="mailItems">${giftLines(e.items).map(l => `<li>${l}</li>`).join("")}</ul>` : ""}
      ${items ? `<div class="evAct">${got ? `<button class="ghost" disabled>✅ 받았어</button>` : act ? `<button class="go" data-evget="${esc(e.id)}">🎁 받기</button>` : e.start > now ? `<button class="ghost" disabled>${evFmt(e.start)}부터</button>` : `<button class="ghost" disabled>끝났어</button>`}</div>` : ""}
    </div></div>`; };
  const link = S.code ? `${location.origin}/?invite=${S.code}` : "";
  const invDone = invList.filter(i => i.stage === "lv5").length;
  const ctH = contestCards();
  box.innerHTML = `${live.length || ctH ? live.map(card).join("") + ctH : `<p class="mnote">지금 진행 중인 이벤트는 없어 · 새 이벤트가 열리면 알려줄게!</p>`}
    <div class="evCard coopCard"><div class="evIco">🤝</div><div class="evMain"><b>채널 협동 목표 <small class="evTag">매주</small></b><div data-coopbox="big"></div></div></div>
    <div class="evCard ghostCard${ghostLive() && S.ghostDay !== dayKey() ? " live" : ""}"><div class="evIco">👻</div><div class="evMain">
      <b>그림자를 찾아라 <small class="evTag gh">비밀</small></b>
      <p>정체를 알 수 없는 그림자가 가끔 광장 어딘가를 몰래 돌아다닌대.<br>아주 잠깐 모습이 보일 때 톡 누르면 특별 보상! (하루 1번)</p>
      <p class="evGhost">${S.ghostDay === dayKey() ? "✅ 오늘은 찾았어! 내일 또 만나" : ghostLive() ? "🟣 지금 어딘가에서 이상한 기척이 느껴져…" : "⚪ 오늘은 조용해…"}</p>
    </div></div>
    <div class="evCard inv"><div class="evIco">👫</div><div class="evMain">
      <b>친구 초대 이벤트 <small class="evTag">상시</small></b>
      <p>내 초대 링크로 친구가 들어와서 입양하면 <b>서로 자동으로 친구</b>가 돼!<br>
      · 새 친구: 입양하자마자 🌻${INV_JOIN.seeds} · Lv.${INV_LV} 되면 🌻${INV_LV_ME.seeds} 더<br>
      · 나: 친구가 Lv.${INV_LV}가 되면 🌻${INV_LV_HOST.seeds} + 🏅${INV_LV_HOST.badges} (최대 ${INV_MAX}명)</p>
      <div class="invLink"><code id="invCode">${esc(link || "코드 만드는 중…")}</code></div>
      <div class="invBtns"><button class="go" id="invShare">📤 초대하기</button><button class="ghost" id="invCopy">📋 링크 복사</button></div>
      <p class="invProg">초대한 친구 <b>${invList.length}</b>명 · Lv.${INV_LV} 달성 <b>${invDone}</b>명 · 보상 받음 <b>${S.invN || 0}</b>/${INV_MAX}</p>
      ${invList.length ? `<ul class="invList">${invList.map(i => `<li><span>${esc(i.owner || "")}네 ${esc(i.name || "")}</span><em>${i.stage === "lv5" ? (i.claimed ? "✅ 보상 받음" : (S.invN || 0) >= INV_MAX ? "보상 다 받음" : "🎁 받는 중…") : `🌱 Lv.${INV_LV}까지 키우는 중`}</em></li>`).join("")}</ul>` : ""}
      ${!S.invitedBy && Date.now() - (S.born || 0) < INV_LATE ? `<div class="invLate"><small>💌 친구 초대 링크로 왔는데 반영이 안 됐어? 친구 코드를 넣어줘 (입양 ${INV_LATE / 864e5}일 안에 1번)</small><div><input id="invLateIn" maxlength="6" placeholder="친구 코드 6자리" autocomplete="off"><button class="go" id="invLateGo">연결</button></div></div>` : ""}
      ${S.invitedBy ? `<p class="mnote">💌 나는 ${esc(S.invitedByName || "친구")}네 초대로 왔어 · ${S.invLv5 ? "Lv." + INV_LV + " 보상까지 받았어 ✅" : `Lv.${INV_LV} 되면 🌻${INV_LV_ME.seeds} 받아!`}</p>` : ""}
    </div></div>
    ${soon.length ? `<h4 class="frH">⏳ 곧 열려</h4>${soon.map(card).join("")}` : ""}
    ${past.length ? `<h4 class="frH">📁 지난 이벤트</h4>${past.map(card).join("")}` : ""}`;
  box.querySelectorAll("[data-evget]").forEach(b => b.onclick = () => claimEvent(events.find(e => e.id === b.dataset.evget), b));
  box.querySelectorAll("[data-ct]").forEach(b => b.onclick = () => openContest(b.dataset.ct));
  listenCoop(); paintCoop();
  const txt = `🐹 햄찌 키우기 같이 하자! 이 링크로 들어와서 입양하면 우리 바로 친구 되고 🌻${INV_JOIN.seeds}도 받아\n${link}`;
  const copy = async (t, done) => {                        // v41: 복사 (안 되는 브라우저는 글자 선택해두기)
    try { await navigator.clipboard.writeText(t); toast(done); }
    catch (e) { const r = document.createRange(); r.selectNodeContents($("invCode")); getSelection().removeAllRanges(); getSelection().addRange(r); toast("링크를 선택해뒀어 · 길게 눌러서 복사해줘"); }
  };
  $("invShare").onclick = async () => {                    // 📤 공유창 (카톡·문자 등) · 공유창 없는 PC는 초대 문구 통째로 복사
    if (!link) return;
    if (navigator.share) { try { await navigator.share({ text: txt }); } catch (e) { } }
    else copy(txt, "📋 초대 문구를 복사했어! 카톡에 붙여넣기 해줘");
  };
  $("invCopy").onclick = () => { if (link) copy(link, "📋 초대 링크 복사했어!"); };
  if ($("invLateGo")) $("invLateGo").onclick = async () => {     // v58-41: 링크가 안 먹었을 때 코드로 초대한 친구 연결 (입양 14일 안 · 1번)
    const c = ($("invLateIn").value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (c.length !== 6) { toast("친구 코드 6자리를 넣어줘"); return; }
    try {
      const x = await getDoc(doc(db, "codes", c)); if (!x.exists()) { toast("없는 코드야… 다시 확인해줘"); return; }
      const who = x.data().uid; if (who === uid) { toast("내 코드는 넣을 수 없어"); return; }
      const p = await getDoc(doc(db, "pub", who));
      S.invitedBy = who; S.invitedByName = p.exists() ? String(p.data().owner || "").slice(0, 10) : "";
      await flush(); await new Promise(r => setTimeout(r, 800));
      if (S.invitedBy !== who) { toast("연결할 수 없어 (입양 14일이 지났거나 이미 연결됨)"); paintEvents(); return; }
      await inviteJoin(); await inviteLvCheck();
      if (S.invJoin) { toast(`💌 ${S.invitedByName || "친구"}네 초대로 연결됐어!`); } else { toast("연결을 저장하는 중이야… 잠시 뒤 다시 열어줘"); }
      paintEvents();
    } catch (e) { console.error(e); delete S.invitedBy; delete S.invitedByName; toast(e.code === "permission-denied" ? "연결할 수 없어 (입양 14일이 지났거나 이미 연결됨)" : "연결 실패… 잠시 후 다시"); }
  };
}
async function claimEvent(e, b) {
  if (!e || evGot.has(e.id) || !evActive(e) || !evForMe(e)) return;
  if (giftEnBlock(e.items)) return;
  if (b) { b.disabled = true; b.textContent = "⏳ 받는 중…"; }
  try {
    await setDoc(doc(db, "events", e.id, "claims", uid), { t: Date.now(), owner: String(S.owner || "").slice(0, 10) });   // 먼저 받음 기록 → 두 번 받기 방지 (서버 규칙)
    evGot.add(e.id); applyGift(e.items, "event");
    addLog(`🎉 ${e.title} 이벤트 보상: ${giftLines(e.items).join(", ")}`); render(); save(true);
    toast(`🎁 ${e.title} 보상 받았어!`); fx("🎉");
  } catch (er) { console.error(er); if (er.code === "permission-denied") { evGot.add(e.id); toast("이미 받았거나 이벤트 기간이 아니야"); } else toast("받기 실패… 잠시 후 다시 해줘"); }
  paintEvChip(); paintEvents();
}
/* 👫 친구 초대 */
async function resolveInvite() {                 // 새로 가입하는 사람: 초대 코드 → 초대한 사람
  let c = ""; try { c = localStorage.getItem("inviteCode") || ""; } catch (e) { }
  if (!c || c.length !== 6) return;
  try {
    const x = await getDoc(doc(db, "codes", c)); if (!x.exists() || x.data().uid === uid) return;
    pendingInviter = x.data().uid;
    const p = await getDoc(doc(db, "pub", pendingInviter)); pendingInviterName = p.exists() ? String(p.data().owner || "").slice(0, 10) : "";
    const ban = $("inviteBanner") || (() => { const d = document.createElement("p"); d.id = "inviteBanner"; d.className = "inviteBanner"; $("adoptForm")?.before(d); return d; })();
    ban.innerHTML = `💌 <b>${esc(pendingInviterName || "친구")}네</b> 초대로 왔구나! 입양하면 바로 친구가 되고 🌻${INV_JOIN.seeds}도 받아`;
  } catch (e) { console.error(e); }
}
async function inviteJoin() {                    // 입양 후 (내 문서가 만들어진 뒤) 한 번
  if (!S?.invitedBy || S.invJoin) return;
  try {
    await setDoc(doc(db, "invites", uid), { inviter: S.invitedBy, invitee: uid, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), stage: "join", claimed: false, t: Date.now() });
    S.invJoin = true; applyGift(INV_JOIN, "event");
    if (!isFriend(S.invitedBy)) S.friends = [...(S.friends || []), S.invitedBy];
    await setDoc(doc(db, "freq", `${S.invitedBy}_${uid}`), { from: uid, to: S.invitedBy, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: S.breed, toOwner: String(S.invitedByName || "").slice(0, 10), toName: "", t: Date.now(), st: "ask", inv: true }).catch(() => { });
    addLog(`💌 ${S.invitedByName || "친구"}네 초대로 왔어! 🌻+${INV_JOIN.seeds}`); render(); save(true); subFriends();
    toast(`💌 초대 선물 🌻${INV_JOIN.seeds}! ${S.invitedByName || "친구"}네랑 친구가 됐어`);
  } catch (e) { console.error(e); }
}
async function inviteLvCheck() {                 // 초대받은 사람이 Lv.5 되면
  if (!S?.invitedBy || !S.invJoin || S.invLv5 || lvl(S.exp).l < INV_LV) return;
  try {
    await updateDoc(doc(db, "invites", uid), { stage: "lv5", lv5At: Date.now() });
    S.invLv5 = true; applyGift(INV_LV_ME, "event");
    addLog(`💌 Lv.${INV_LV} 달성! 초대 보상 🌻+${INV_LV_ME.seeds}`); render(); save(true);
    toast(`💌 Lv.${INV_LV} 달성! 초대 보상 🌻${INV_LV_ME.seeds} · ${S.invitedByName || "초대한 친구"}네도 선물 받아`);
  } catch (e) { console.error(e); }
}
function listenInvites() {                       // 내가 초대한 친구들
  if (invUnsub || !uid) return;
  invUnsub = onSnapshot(query(collection(db, "invites"), where("inviter", "==", uid)), async q => {
    invList = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.t - b.t);
    for (const i of invList) {
      if (!isFriend(i.invitee) && !isBlocked(i.invitee)) { S.friends = [...(S.friends || []), i.invitee].slice(0, FRIEND_MAX); save(true); subFriends(); }   // 초대한 친구는 자동 친구
      if (i.stage === "lv5" && !i.claimed && (S.invN || 0) < INV_MAX) {
        try {
          await updateDoc(doc(db, "invites", i.id), { claimed: true, claimedAt: Date.now() });
          S.invN = (S.invN || 0) + 1; applyGift(INV_LV_HOST, "event"); i.claimed = true;
          addLog(`💌 초대한 ${i.owner}네가 Lv.${INV_LV}! 🌻+${INV_LV_HOST.seeds} 🏅+${INV_LV_HOST.badges}`); render(); save(true);
          toast(`💌 초대한 ${i.owner}네가 Lv.${INV_LV}가 됐어! 🌻${INV_LV_HOST.seeds} + 🏅${INV_LV_HOST.badges}`); notify("💌 초대 보상!", `${i.owner}네가 Lv.${INV_LV}가 됐어`, "inv");
        } catch (e) { console.error(e); }
      }
    }
    paintEvChip(); if ($("evBox")) paintEvents();
  }, e => console.error(e));
}
setInterval(() => { if (S) inviteLvCheck(); }, 30000);
/* 🛠 운영자: 이벤트 관리 */
async function openEventAdmin(edit) {
  if (!isDev()) return;
  let all = [];
  try { all = (await getDocs(collection(db, "events"))).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.start - a.start); } catch (e) { console.error(e); }
  const e = edit ? all.find(x => x.id === edit) || {} : {};
  const dt = t => { if (!t) return ""; const d = new Date(t - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  const it = e.items || {}, opt = (arr, sel = []) => arr.map(([v, n]) => `<option value="${v}" ${sel.includes(v) ? "selected" : ""}>${esc(n)}</option>`).join("");
  openModal("🎉 이벤트 관리", `<section class="evForm"><h4>${edit ? "✏️ 이벤트 고치기" : "➕ 새 이벤트"}</h4>
      <div class="evIcons" id="evIcons">${EV_ICONS.map(i => `<button data-ic="${i}" aria-pressed="${(e.icon || "🎉") === i}">${i}</button>`).join("")}</div>
      <label>제목<input id="evTitle" maxlength="30" value="${esc(e.title || "")}" placeholder="크리스마스 이벤트"></label>
      <label>설명<textarea id="evDesc" maxlength="300" rows="3" placeholder="크리스마스 기념으로 접속만 하면 선물을 줘!">${esc(e.desc || "")}</textarea></label>
      <div class="evDates"><label>시작<input type="datetime-local" id="evStart" value="${dt(e.start || Date.now())}"></label><label>끝<input type="datetime-local" id="evEnd" value="${dt(e.end || Date.now() + 3 * 864e5)}"></label></div>
      <h4>🎁 보상 (없어도 돼 · 접속해서 '받기' 누르면 1번)</h4>
      <div class="gsNums">${GIFT_NUMS.map(([k, n, , mx]) => `<label>${n}<input type="number" id="ev_${k}" min="0" max="${mx}" value="${it[k] || 0}"></label>`).join("")}</div>
      <div class="gsSel"><label>🛋 가구<select id="ev_deco" multiple size="4">${opt(DECOS.map(d => [d.k, d.n]), it.deco)}</select></label>
        <label>🎀 액세서리<select id="ev_acc" multiple size="4">${opt(Object.entries(ACCS).map(([k, a]) => [k, a.n]), it.acc)}</select></label></div>
      <div class="mrow"><button class="go" id="evSave">${edit ? "💾 저장" : "🎉 올리기"}</button>${edit ? `<button class="ghost" id="evNew">새로 쓰기</button>` : ""}</div>
    </section>
    <section><h4>📋 올린 이벤트</h4>${all.length ? `<ul class="evAdm">${all.map(x => `<li><span>${esc(x.icon || "🎉")} <b>${esc(x.title)}</b><small>${evFmt(x.start)} ~ ${evFmt(x.end)} · ${x.on === false ? "⏸ 내림" : evActive(x) ? "🟢 진행 중" : x.start > evNow() ? "⏳ 예정" : "끝남"}</small></span>
      <span class="evAdmBtns"><button data-ed="${x.id}">✏️</button><button data-cl="${x.id}">👥</button><button data-of="${x.id}">${x.on === false ? "▶️ 다시" : "⏸ 내리기"}</button><button data-rm="${x.id}">🗑</button></span></li>`).join("")}</ul>` : `<p class="mnote">아직 없어</p>`}</section>`);
  let icon = e.icon || "🎉";
  $("evIcons").onclick = ev => { const b = ev.target.closest("[data-ic]"); if (!b) return; icon = b.dataset.ic; $("evIcons").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", x === b)); };
  if ($("evNew")) $("evNew").onclick = () => openEventAdmin();
  $("evSave").onclick = async () => {
    const title = $("evTitle").value.trim(), start = new Date($("evStart").value).getTime(), end = new Date($("evEnd").value).getTime();
    if (!title) { toast("제목을 적어줘"); return; }
    if (!(end > start)) { toast("끝나는 시간이 시작보다 뒤여야 해"); return; }
    const items = {};
    for (const [k, , , mx] of GIFT_NUMS) { const n = Math.max(0, Math.min(mx, Math.floor(+$("ev_" + k).value || 0))); if (n) items[k] = n; }
    for (const k of ["deco", "acc"]) { const v = [...$("ev_" + k).selectedOptions].map(o => o.value); if (v.length) items[k] = v; }
    if ((items.seeds || 0) > 5000 || (items.xp || 0) > 5000 || (items.badges || 0) > 10) { toast("⚠️ 씨앗·경험치는 5000, 뱃지는 10 이하로 (받는 사람 저장이 막혀)"); return; }
    const data = { title: title.slice(0, 30), desc: $("evDesc").value.trim().slice(0, 300), icon, start, end, items, on: true, t: Date.now(), t0: edit ? (e.t0 || e.t || Date.now()) : Date.now() };   // v45: t0 = 처음 올린 시각 (가입 전 선물 가리기용)
    if (e.ghost) { data.ghost = true; data.by = e.by; data.items = {}; }   // 그림자 이벤트는 그대로 유지
    try { if (edit) await setDoc(doc(db, "events", edit), data); else await addDoc(collection(db, "events"), data); toast(edit ? "💾 고쳤어" : "🎉 이벤트 올렸어! 접속한 친구들한테 바로 떠"); openEventAdmin(); }
    catch (er) { console.error(er); toast("실패… Firestore 규칙 게시 확인"); }
  };
  const box = $("mBody");
  box.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => openEventAdmin(b.dataset.ed));
  box.querySelectorAll("[data-of]").forEach(b => b.onclick = async () => { const x = all.find(y => y.id === b.dataset.of); try { await updateDoc(doc(db, "events", x.id), { on: x.on === false }); openEventAdmin(); } catch (er) { console.error(er); toast("실패"); } });
  box.querySelectorAll("[data-rm]").forEach(b => b.onclick = async () => { if (!confirm("이 이벤트를 지울까? (받은 기록은 남아)")) return; try { await deleteDoc(doc(db, "events", b.dataset.rm)); openEventAdmin(); } catch (er) { console.error(er); toast("실패"); } });
  box.querySelectorAll("[data-cl]").forEach(b => b.onclick = async () => { try { const q = await getDocs(collection(db, "events", b.dataset.cl, "claims")); toast(`👥 받은 사람 ${q.size}명${q.size ? ": " + q.docs.slice(0, 8).map(d => d.data().owner).join(", ") + (q.size > 8 ? " …" : "") : ""}`); } catch (er) { console.error(er); } });
}

/* ---- 받는 쪽: 선물함 ---- */
let mailUnsub = null, mailQueue = [], mailBusy = false;
function listenMail() {
  if (mailUnsub || !uid) return;
  mailUnsub = onSnapshot(query(collection(db, "hamsters", uid, "mail"), where("claimed", "==", false)), q => {
    mailQueue = q.docs.map(x => ({ ref: x.ref, id: x.id, v: x.data() })).filter(m => !acctBorn(S) || (m.v.t || 0) >= acctBorn(S)).sort((a, b) => a.v.t - b.v.t);   // v45: 가입 전에 온 선물은 안 띄움
    paintMailBtn(); showMail();
  }, e => console.error(e));
}
function showMail() {
  if (!mailQueue.length || !S || mailBusy) return;
  if (!$("modal").hidden) { setTimeout(showMail, 4000); return; }
  const { ref, v } = mailQueue[0], lines = giftLines(v.items);
  openModal("📬 운영자 선물이 도착했어!", `<div class="mailCard">
      <p class="mailFrom">From. ${esc(v.from || OP_NAME)} <small>${new Date(v.t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small></p>
      ${v.msg ? `<p class="mailMsg">${esc(v.msg).replace(/\n/g, "<br>")}</p>` : ""}
      ${lines.length ? `<ul class="mailItems">${lines.map(l => `<li>${l}</li>`).join("")}</ul>` : ""}
    </div>
    <div class="mrow"><button class="go" id="mailGet">${lines.length ? "🎁 받기" : "확인"}</button></div>
    ${mailQueue.length > 1 ? `<p class="mnote" style="text-align:center;margin-top:8px">📬 ${mailQueue.length - 1}개 더 있어</p>` : ""}`);
  $("mailGet").onclick = async () => {
    $("mailGet").disabled = true;
    if (await claimMail(ref, v)) { closeModal(); setTimeout(showMail, 500); } else $("mailGet").disabled = false;
  };
}
// v58-54 ⚡ 기운 선물: 받으면 100을 넘치는 만큼이면 지금은 못 받게 (선물은 그대로 남아)
function giftEnBlock(it) {
  if (!it?.energy || !S) return false;
  const n = it.energy === true ? 100 : +it.energy, room = Math.floor(100 - (S.energy || 0));
  if ((S.energy || 0) + n <= 100) return false;
  openModal("⚡ 기운이 넘쳐서 못 받아", `<p class="mnote" style="text-align:center">이 선물엔 <b>⚡ 기운 +${n}</b>이 들어 있는데<br>지금 기운이 <b>${Math.floor(S.energy)}</b>이라 다 못 담아 😢</p>
    <p class="mnote" style="text-align:center">기운을 <b>${n - room}</b> 이상 쓰고 다시 받아줘 · 선물은 선물함에 그대로 있어!</p>
    <div class="mrow"><button class="go" id="enBlkOk">알겠어</button></div>`);
  $("enBlkOk").onclick = closeModal;
  return true;
}
async function claimMail(ref, v) {
  if (mailBusy) return false;
  if (giftEnBlock(v.items)) return false;
  mailBusy = true;
  const lines = giftLines(v.items);
  try {
    await updateDoc(ref, { claimed: true, claimedAt: Date.now() });   // 먼저 받음 표시 → 두 번 받기 방지
    applyGift(v.items);
    addLog(`📬 운영자 선물 받음${lines.length ? ": " + lines.join(", ") : ""}`);
    render(); save(true);
    toast(lines.length ? "🎁 선물 받았어!" : "📬 편지 확인!");
    mailQueue = mailQueue.filter(m => m.ref.path !== ref.path && m.ref !== ref); paintMailBtn();
    return true;
  } catch (e) { console.error(e); toast("받기 실패… 잠시 후 다시 해줘"); return false; }
  finally { mailBusy = false; }
}
let mailSeenN = 0;
function paintMailBtn() {
  try { paintBell(); } catch (e) { }
  const n = mailQueue.length;
  if ($("cityDot")) { $("cityDot").hidden = !n; $("cityDot").textContent = n; }          // v28 도시 버튼에도 표시
  document.querySelectorAll(".bPostDot").forEach(e => { e.hidden = !n; e.textContent = n; });
  // 화면 위쪽 알림 칩
  let c = $("mailChip");
  if (n && !c) {
    c = document.createElement("button"); c.id = "mailChip"; c.className = "mailChip";
    c.onclick = openMailbox; document.body.appendChild(c);
  }
  if (c) { c.hidden = !n; c.innerHTML = `📬 선물이 도착했어! <b>${n}</b>`; }
  if (n > mailSeenN && mailSeenN >= 0 && S) { toast(`📬 운영자 선물이 도착했어! (${n}개)`); notify("📬 선물이 도착했어!", "운영자가 보낸 선물이 선물함에 있어", "mail"); }
  mailSeenN = n;
}
const mailDate = t => new Date(t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
async function openMailbox() {
  if (!uid || !S) { toast("로그인하면 볼 수 있어"); return; }
  openModal(mailQueue.length ? `📬 내 선물함 · 새 선물 ${mailQueue.length}개` : "📬 내 선물함", `<p class="mnote">운영자가 보낸 선물·복원 아이템이 여기 모여. 안 받은 선물은 여기서도 받을 수 있어.</p><div class="mailList mFullPage" id="mailList"><p class="mnote">불러오는 중…</p></div>`);
  try {
    const q = await getDocs(collection(db, "hamsters", uid, "mail"));
    const list = q.docs.map(d => ({ ref: d.ref, id: d.id, v: d.data() })).filter(m => !acctBorn(S) || (m.v.t || 0) >= acctBorn(S)).sort((a, b) => (a.v.claimed - b.v.claimed) || b.v.t - a.v.t);
    const box = $("mailList"); if (!box) return;
    if (!list.length) { box.innerHTML = emptyArt("📭 아직 받은 선물이 없어"); return; }
    box.innerHTML = list.map((m, i) => {
      const lines = giftLines(m.v.items);
      return `<div class="mailCard ${m.v.claimed ? "got" : "isNew"}">${m.v.claimed ? "" : `<span class="mailRibbon">NEW</span>`}
        <p class="mailFrom">From. ${esc(m.v.from || OP_NAME)} <small>${mailDate(m.v.t)}</small>${m.v.claimed ? `<span class="mailSt">✅ 받음${m.v.claimedAt ? " · " + mailDate(m.v.claimedAt) : ""}</span>` : `<span class="mailSt new">🎁 안 받음</span>`}</p>
        ${m.v.msg ? `<p class="mailMsg">${esc(m.v.msg).replace(/\n/g, "<br>")}</p>` : ""}
        ${lines.length ? `<ul class="mailItems">${lines.map(l => `<li>${l}</li>`).join("")}</ul>` : ""}
        ${m.v.claimed ? "" : `<div class="mrow"><button class="go" data-get="${i}">${lines.length ? "🎁 받기" : "확인"}</button></div>`}
      </div>`;
    }).join("");
    box.querySelectorAll("[data-get]").forEach(b => b.onclick = async () => {
      b.disabled = true; const m = list[+b.dataset.get];
      if (await claimMail(m.ref, m.v)) openMailbox(); else b.disabled = false;
    });
  } catch (e) { console.error(e); if ($("mailList")) $("mailList").innerHTML = `<p class="mnote">못 불러왔어… 잠시 후 다시 해줘</p>`; }
}

/* ---- 보내는 쪽 (개발자) ---- */
function alertGift(over) {
  const box = $("gsWarn") || (() => { const d = document.createElement("div"); d.id = "gsWarn"; d.className = "gsWarn"; $("gsSend").closest(".mrow")?.before(d); return d; })();
  box.innerHTML = `⚠️ 한 번에 보내기엔 너무 많아: ${over.join(" · ")}<br><small>한도를 넘으면 받는 친구 게임이 저장을 못 해. 한도 안으로 나눠서 여러 번 보내거나, 큰 복원은 📊 대시보드의 백업 복원을 써줘.</small>`;
  box.scrollIntoView({ behavior: "smooth", block: "center" });
}
/* v45-3 📜 선물·복원 보낸 기록 (giftLog · 운영자만 읽기/쓰기) */
const GL_KIND = { gift: "📬 선물", restore: "🔧 복원(문의 답장)", contest: "🎨 콘테스트 상" };
function logGift(kind, to, msg, items) {
  addDoc(collection(db, "giftLog"), { kind, to: to.slice(0, 200), n: to.length, msg: String(msg || "").slice(0, 200), items: items || {}, by: String(S?.owner || OP_NAME).slice(0, 10), t: Date.now() })
    .catch(e => { console.error(e); toast("⚠️ 보낸 기록 저장 실패 (Firestore 규칙 게시 확인)"); });
}
async function openGiftLog() {
  if (!isDev()) return;
  openModal("📜 선물·복원 보낸 기록", `<p class="mnote">불러오는 중…</p>`);
  let list = [];
  try { list = (await getDocs(query(collection(db, "giftLog"), orderBy("t", "desc"), limit(100)))).docs.map(d => ({ id: d.id, ...d.data() })); }
  catch (e) { console.error(e); $("mBody").innerHTML = `<p class="mnote">못 불러왔어… Firestore 규칙을 새로 게시했는지 확인해줘</p>`; return; }
  const draw = (f = "") => {
    const q = f.trim(), L = list.filter(g => !q || g.to.some(x => (x.owner + x.name).includes(q)) || (g.msg || "").includes(q));
    $("glList").innerHTML = L.length ? L.map(g => `<li class="glItem"><div><b>${GL_KIND[g.kind] || g.kind}</b> <small>${new Date(g.t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · ${g.n}명</small></div>
      <div class="glTo">${g.to.slice(0, 30).map(x => `<span>${esc(x.owner || "?")}네 ${esc(x.name || "")}</span>`).join("")}${g.n > 30 ? `<span>외 ${g.n - 30}명</span>` : ""}</div>
      ${giftLines(g.items).length ? `<small class="glIt">${giftLines(g.items).join(" · ")}</small>` : ""}${g.msg ? `<small class="glMsg">“${esc(g.msg)}”</small>` : ""}</li>`).join("") : `<li class="mnote">기록이 없어</li>`;
  };
  $("mBody").innerHTML = `<p class="mnote">최근 100건 · v45-3부터 기록돼 (그 전에 보낸 건 없어)</p><input id="glQ" placeholder="받은 사람 이름 / 편지로 찾기" style="width:100%;margin-bottom:8px"><ul class="glList" id="glList"></ul>`;
  draw(); $("glQ").oninput = e => draw(e.target.value);
}
async function openGiftSend(pre = {}) {
  if (!isDev()) { toast("운영자만 쓸 수 있어"); return; }
  await loadDevRows();
  const people = devRows.filter(r => r.d?.name).sort((a, b) => (a.d.owner || "").localeCompare(b.d.owner || ""));
  const opt = (arr) => arr.map(([v, n]) => `<option value="${v}">${esc(n)}</option>`).join("");
  openModal("📬 선물·복원 아이템 보내기", `<p class="mnote">받는 사람이 다음에 접속하면 편지랑 같이 팝업으로 떠. <b>받기</b>를 눌러야 들어가.</p>
    <section><h4>받는 사람 <label class="gsAll"><input type="checkbox" id="gsAll"> 전체 선택</label></h4>
      <div class="gsWho">${people.map(r => `<label><input type="checkbox" value="${r.id}" ${pre.to === r.id ? "checked" : ""}><span class="art">${spr(r.d.breed)}</span>${esc(r.d.owner || "?")}네 ${esc(r.d.name)}${r.id === uid ? " (나)" : ""}</label>`).join("")}</div></section>
    <section><h4>편지</h4><textarea id="gsMsg" maxlength="200" rows="3" placeholder="예) 데이터가 날아간 거 복원해줬어! 불편 드려서 미안해 🙏">${esc(pre.msg || "")}</textarea></section>
    <section><h4>아이템</h4>
      <div class="gsNums">${GIFT_NUMS.map(([k, n, , mx]) => `<label>${n}<input type="number" id="gs_${k}" min="0" max="${mx}" value="0"></label>`).join("")}</div>
      <div class="gsFlags">${Object.entries(GIFT_FLAGS).map(([k, n]) => `<label><input type="checkbox" id="gs_${k}"> ${n}</label>`).join("")}</div>
      <div class="gsSel">
        <label>🛋 가구<select id="gs_deco" multiple size="4">${opt(DECOS.map(d => [d.k, `${d.n} (Lv.${d.lv})`]))}</select></label>
        <label>🎀 액세서리<select id="gs_acc" multiple size="4">${opt(Object.entries(ACCS).map(([k, a]) => [k, a.n]))}</select></label>
        <label>🖼 벽지·바닥<select id="gs_theme" multiple size="4">${opt([...Object.entries(WALLS).filter(([k]) => k !== "basic").map(([k, t]) => ["wall:" + k, "벽지 · " + t.n]), ...Object.entries(FLOORS).filter(([k]) => k !== "basic").map(([k, t]) => ["floor:" + k, "바닥 · " + t.n])])}</select></label>
      </div><p class="mnote" style="margin-top:4px;font-size:12px">여러 개 고르려면 Ctrl(맥은 ⌘) 누른 채로 클릭</p>
    </section>
    <div class="mrow"><button class="go" id="gsSend">📬 보내기</button></div>`);
  $("gsAll").onchange = e => $("mBody").querySelectorAll(".gsWho input").forEach(c => c.checked = e.target.checked);
  $("gsSend").onclick = async () => {
    const to = [...$("mBody").querySelectorAll(".gsWho input:checked")].map(c => c.value);
    if (!to.length) { toast("받는 사람을 골라줘"); return; }
    const items = {};
    for (const [k, , , mx] of GIFT_NUMS) { const n = Math.max(0, Math.min(mx, Math.floor(+$("gs_" + k).value || 0))); if (n) items[k] = n; }
    for (const k of Object.keys(GIFT_FLAGS)) if ($("gs_" + k).checked) items[k] = true;
    for (const k of ["deco", "acc", "theme"]) { const v = [...$("gs_" + k).selectedOptions].map(o => o.value); if (v.length) items[k] = v; }
    const msg = $("gsMsg").value.trim().slice(0, 200);
    if (!msg && !giftLines(items).length) { toast("편지나 아이템을 하나는 넣어줘"); return; }
    // v40: 받는 사람 저장 한도 (한 번에 씨앗·경험치 +5000, 뱃지 +10) 넘으면 저장이 막혀서 미리 막기
    const over = [(items.seeds || 0) > 5000 && `🌻 씨앗 ${items.seeds} (최대 5000)`, (items.xp || 0) > 5000 && `⭐ 경험치 ${items.xp} (최대 5000)`, (items.badges || 0) > 10 && `🏅 뱃지 ${items.badges} (최대 10)`].filter(Boolean);
    if (over.length) { alertGift(over); return; }
    if (!confirm(`${to.length}명에게 보낼까?\n\n${giftLines(items).join("\n") || "(편지만)"}`)) return;
    $("gsSend").disabled = true;
    try {
      const v = { from: OP_NAME, msg, items, t: Date.now(), claimed: false };
      await Promise.all(to.map(id => addDoc(collection(db, "hamsters", id, "mail"), v)));
      logGift(pre.askId ? "restore" : "gift", to.map(id => { const d = people.find(r => r.id === id)?.d || {}; return { id, owner: d.owner || "", name: d.name || "" }; }), msg, items);
      if (pre.askId) await updateDoc(doc(db, "inquiries", pre.askId), { status: "done", reply: pre.reply || msg || "처리했어!", replyAt: Date.now(), gift: giftLines(items).join(", ") });
      toast(`📬 ${to.length}명에게 보냈어!`);
      pre.askId ? openAskAdmin() : closeModal();
    } catch (e) { console.error(e); toast(e.code === "permission-denied" ? "보내기 실패… Firestore 규칙 게시했는지 확인해줘" : "보내기 실패…"); $("gsSend").disabled = false; }
  };
}

/* ---- 문의 게시판 ---- */
function diagText() {
  const m = $("modal"), where = !m.hidden ? `창: ${$("mTitle").textContent}` : cityOn ? "도시" : plazaOn ? "광장" : "우리 집";
  const ua = navigator.userAgent, dev = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "안드로이드" : /Windows/.test(ua) ? "윈도우" : /Mac/.test(ua) ? "맥" : "기타";
  const br = /Edg\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "삼성 인터넷" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "기타";
  return [`버전 ${APP_VERSION} · ${dev} · ${br} · ${innerWidth}×${innerHeight} · ${IS_NATIVE ? "플레이 스토어 앱" : IN_TWA ? "TWA 앱" : IN_APP ? "앱(홈 화면)" : "브라우저"} · 화면모드 ${document.documentElement.dataset.theme}`,
    `위치: ${where} · Lv.${lvl(S.exp).l} · 🌻${S.seeds} · ${sp(S.breed).short}${S.pet2 ? " + 둘째 " + sp(S.pet2.breed).short : ""}${S.sick ? " · 🤒감기" : ""}${S.explore ? " · 🎒탐험중" : ""}${S.sleeping ? " · 💤" : ""}`,
    `저장 실패 ${saveFails}번 · 저장번호 ${lastRev} · ${new Date().toLocaleString("ko-KR")}`,
    ERRS.length ? "최근 에러:\n" + ERRS.join("\n") : "최근 에러: 없음"].join("\n").slice(0, 1500);
}
function openBug() {
  if (!uid || !S) { toast("로그인하면 제보할 수 있어"); return; }
  const diag = diagText();
  openModal("🐛 버그 제보", `<p class="mnote">이상한 걸 발견했어? 어떤 상황이었는지 적어줘! <b>기기 정보랑 최근 에러는 자동으로 같이 보내져</b>서 F12 안 열어도 돼 🙏</p>
    <textarea id="bugText" maxlength="300" rows="4" placeholder="예) 낚시하다가 던지기 눌렀는데 아무 반응이 없어요"></textarea>
    <details class="bugDiag"><summary>📎 같이 보내지는 정보 보기</summary><pre>${esc(diag)}</pre></details>
    <div class="mrow"><button class="go" id="bugSend">🐛 제보하기</button></div>`);
  $("bugSend").onclick = async () => {
    const text = $("bugText").value.trim().slice(0, 300);
    if (text.length < 5) { toast("어떤 상황이었는지 조금만 더 적어줘 (5자 이상)"); return; }
    $("bugSend").disabled = true;
    try {
      await addDoc(collection(db, "inquiries"), { uid, owner: S.owner || "", name: S.name, breed: S.breed, lv: lvl(S.exp).l, seeds: S.seeds, cat: "bug", text, diag: diagText(), t: Date.now(), status: "open" });
      toast("🐛 제보 고마워! 확인하고 고칠게"); closeModal();
    } catch (e) { console.error(e); toast(e.code === "permission-denied" ? "제보 실패… (운영자에게 규칙 게시 요청해줘)" : "제보 실패… 잠시 후 다시 해줘"); $("bugSend").disabled = false; }
  };
}
$("bugBtn")?.addEventListener("click", openBug);
async function openAsk() {
  if (!uid || !S) { toast("로그인하면 문의를 남길 수 있어"); return; }
  openModal("🙋 문의 게시판", `<p class="mnote">복원 요청 · 버그 신고 · 건의를 남겨줘. 내 글은 <b>나랑 운영자만</b> 볼 수 있어.</p>
    <section class="askForm">
      <div class="askCats">${Object.entries(ASK_CATS).map(([k, n], i) => `<label><input type="radio" name="askCat" value="${k}" ${i ? "" : "checked"}><span>${n}</span></label>`).join("")}</div>
      <textarea id="askText" maxlength="300" rows="4" placeholder="예) 어제 레벨 8이었는데 오늘 들어오니까 레벨 1이 됐어요. 씨앗은 300개 정도 있었어요."></textarea>
      <p class="askHint" id="askHint">🔧 복원 요청은 <b>언제쯤</b>, <b>원래 레벨·씨앗·아이템</b>을 적어주면 빨리 처리할 수 있어!</p>
      <div class="mrow"><button class="go" id="askSend">📨 남기기</button></div>
    </section>
    <section><h4>내 문의</h4><div id="askMine" class="askList"><p class="mnote">불러오는 중…</p></div></section>`);
  $("mBody").querySelectorAll("[name=askCat]").forEach(r => r.onchange = () => $("askHint").hidden = r.value !== "restore" || !r.checked);
  $("askSend").onclick = async () => {
    const text = $("askText").value.trim().slice(0, 300), cat = $("mBody").querySelector("[name=askCat]:checked").value;
    if (text.length < 5) { toast("조금만 더 자세히 적어줘 (5자 이상)"); return; }
    $("askSend").disabled = true;
    try {
      await addDoc(collection(db, "inquiries"), { uid, owner: S.owner || "", name: S.name, breed: S.breed, lv: lvl(S.exp).l, seeds: S.seeds, cat, text, t: Date.now(), status: "open" });
      toast("📨 문의 남겼어! 운영자가 확인하면 답장해줄게"); $("askText").value = ""; loadMyAsks();
    } catch (e) { console.error(e); toast(e.code === "permission-denied" ? "남기기 실패… (운영자에게 규칙 게시 요청해줘)" : "남기기 실패… 잠시 후 다시 해줘"); }
    $("askSend").disabled = false;
  };
  loadMyAsks();
}
function askItem(a, admin = false) {
  const when = new Date(a.v.t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  return `<div class="askItem ${a.v.status === "done" ? "done" : ""}">
    <div class="askHd"><span class="askCat">${ASK_CATS[a.v.cat] || "💬"}</span>${admin ? `<b>${esc(a.v.owner)}네 ${esc(a.v.name)}</b> <small>Lv.${a.v.lv ?? "?"} · 🌻${a.v.seeds ?? "?"}</small>` : ""}<small class="askWhen">${when}</small>
      <span class="askSt">${a.v.status === "done" ? "✅ 답변 완료" : "⏳ 확인 중"}</span></div>
    <p class="askBody">${esc(a.v.text).replace(/\n/g, "<br>")}</p>
    ${admin && a.v.diag ? `<details class="bugDiag"><summary>📎 기기 정보 · 최근 에러</summary><pre>${esc(a.v.diag)}</pre></details>` : ""}
    ${a.v.reply ? `<p class="askReply"><b>📮 ${OP_NAME}</b> ${esc(a.v.reply).replace(/\n/g, "<br>")}${a.v.gift ? `<br><small>📬 보낸 선물: ${esc(a.v.gift)}</small>` : ""}</p>` : ""}
    ${admin ? `<div class="askAct"><button data-gift="${a.id}">📬 답장 + 선물</button><button data-reply="${a.id}">💬 답장만</button>${a.v.status === "done" ? "" : `<button data-done="${a.id}">✅ 완료 표시</button>`}<button data-del="${a.id}">🗑</button></div>` : ""}
  </div>`;
}
async function loadMyAsks() {
  const box = $("askMine"); if (!box) return;
  try {
    const q = await getDocs(query(collection(db, "inquiries"), where("uid", "==", uid)));
    const list = q.docs.map(d => ({ id: d.id, v: d.data() })).sort((a, b) => b.v.t - a.v.t);
    if ($("askMine")) $("askMine").innerHTML = list.length ? list.map(a => askItem(a)).join("") : `<p class="mnote">아직 남긴 문의가 없어</p>`;
  } catch (e) { console.error(e); if ($("askMine")) $("askMine").innerHTML = `<p class="mnote">못 불러왔어…</p>`; }
}
async function openAskAdmin() {
  if (!isDev()) return;
  openModal("🙋 문의 게시판 관리", `<p class="mnote">친구들이 남긴 문의야. <b>📬 답장 + 선물</b>로 복원 아이템을 보내면 자동으로 "답변 완료"가 돼.</p>
    <div class="askTabs"><button class="on" data-f="open">⏳ 확인 중</button><button data-f="all">전체</button></div><div id="askAll" class="askList"><p class="mnote">불러오는 중…</p></div>`);
  let list = [], f = "open";
  const paint = () => {
    const show = list.filter(a => f === "all" || a.v.status !== "done");
    $("askAll").innerHTML = show.length ? show.map(a => askItem(a, true)).join("") : `<p class="mnote">${f === "open" ? "처리할 문의가 없어 🎉" : "문의가 없어"}</p>`;
    $("askAll").querySelectorAll("button").forEach(b => b.onclick = async () => {
      const id = b.dataset.gift || b.dataset.reply || b.dataset.done || b.dataset.del, a = list.find(x => x.id === id); if (!a) return;
      try {
        if (b.dataset.gift) {
          const reply = prompt("답장 내용 (선물 편지에도 같이 들어가)", a.v.cat === "restore" ? "복원해줬어! 선물함 확인해줘 🙏" : "확인했어! 고마워 😊"); if (reply === null) return;
          openGiftSend({ to: a.v.uid, msg: reply, reply, askId: id }); return;
        }
        if (b.dataset.reply) { const reply = prompt("답장 내용"); if (!reply) return; await updateDoc(doc(db, "inquiries", id), { status: "done", reply: reply.slice(0, 300), replyAt: Date.now() }); }
        if (b.dataset.done) await updateDoc(doc(db, "inquiries", id), { status: "done", replyAt: Date.now() });
        if (b.dataset.del) { if (!confirm("이 문의를 지울까?")) return; await deleteDoc(doc(db, "inquiries", id)); }
        load();
      } catch (e) { console.error(e); toast("실패… 규칙을 확인해줘"); }
    });
  };
  const load = async () => {
    try { const q = await getDocs(query(collection(db, "inquiries"), orderBy("t", "desc"), limit(100))); list = q.docs.map(d => ({ id: d.id, v: d.data() })); paint(); }
    catch (e) { console.error(e); $("askAll").innerHTML = `<p class="mnote">못 불러왔어… Firestore 규칙을 게시했는지 확인해줘</p>`; }
  };
  $("mBody").querySelectorAll(".askTabs button").forEach(b => b.onclick = () => { f = b.dataset.f; $("mBody").querySelectorAll(".askTabs button").forEach(x => x.classList.toggle("on", x === b)); paint(); });
  load();
}
$("askBtn")?.addEventListener("click", openAsk);


/* =========================================================
   v21 미니게임 5종 (연타 없음)
   ========================================================= */
const wait = ms => new Promise(r => setTimeout(r, ms));
const alive = tok => tok.on && !$("modal").hidden;

/* 1) 🥕 간식 순서 기억하기 */
function gSimon() {
  const SN = ["🥕", "🌻", "🥦", "🍎"], tok = { on: true };
  let seq = [], pos = 0, cleared = 0, lock = true;
  openModal("🥕 간식 순서 기억하기", `<p class="mnote">간식이 반짝이는 순서를 잘 보고, 똑같이 눌러줘!</p>
    <div class="smInfo"><span id="smLv">3개</span><span id="smMsg">잘 봐…</span></div>
    <div class="smPad">${SN.map((e, i) => `<button class="smBtn" data-i="${i}" disabled>${e}</button>`).join("")}</div>`);
  gameCleanup = () => { tok.on = false; };
  const btns = [...$("mBody").querySelectorAll(".smBtn")];
  const flash = async i => { btns[i].classList.add("lit"); await wait(420); btns[i].classList.remove("lit"); await wait(170); };
  const play = async () => {
    lock = true; btns.forEach(b => b.disabled = true);
    $("smMsg").textContent = "잘 봐… 👀"; $("smLv").textContent = `${seq.length}개`;
    await wait(650);
    for (const i of seq) { if (!alive(tok)) return; await flash(i); }
    if (!alive(tok)) return;
    pos = 0; lock = false; btns.forEach(b => b.disabled = false); $("smMsg").textContent = "이제 눌러! 👆";
  };
  const end = () => {
    tok.on = false; gameCleanup = null;
    const sd = Math.min(10, cleared + (cleared >= 6 ? 2 : 0));        // v22 밸런스: 최대 10
    setTimeout(() => { $("mBody").innerHTML = reward(sd, gx(4 + Math.round(cleared * 1.5)), cleared ? `간식 순서 ${cleared}단계 성공!` : "아쉽다! 다음엔 더 잘할 수 있어", cleared >= 6 ? "<p>🧠 기억력 대장! 보너스 씨앗 +2</p>" : "", cleared >= 7 ? "간식 순서 7단계" : null); bindResult(); }, 700);
  };
  btns.forEach(b => b.onclick = () => {
    if (lock) return;
    const i = +b.dataset.i;
    b.classList.add("lit"); setTimeout(() => b.classList.remove("lit"), 180);
    if (i !== seq[pos]) { lock = true; b.classList.add("bad"); $("smMsg").textContent = `앗! ${SN[seq[pos]]} 였어 😵`; end(); return; }
    pos++;
    if (pos === seq.length) {
      cleared++; lock = true; $("smMsg").textContent = cleared >= 10 ? "완벽해!! 🎉" : "정답! ✨";
      if (cleared >= 10) { end(); return; }
      seq.push(Math.floor(Math.random() * 4)); setTimeout(() => alive(tok) && play(), 700);
    }
  });
  seq = [0, 1, 2].map(() => Math.floor(Math.random() * 4));
  play();
}

/* 2) 🔍 다른 그림 찾기 */
function gSpot() {
  const POOL = ["ball", "cushion", "flowers", "cactus", "clock", "basket", "balloon", "plant", "rainbow", "sofa", "tent", "shelf"];
  const SLOTS = [[5, 6, 22], [38, 4, 20], [72, 8, 22], [4, 44, 24], [70, 42, 26], [8, 72, 22], [64, 74, 22], [38, 36, 18]];
  const pick = [...POOL].sort(() => Math.random() - .5), used = pick.slice(0, SLOTS.length), spare = pick.slice(SLOTS.length);
  const diffIdx = [...SLOTS.keys()].sort(() => Math.random() - .5).slice(0, 3);
  const kinds = ["gone", "swap", "hue"].sort(() => Math.random() - .5);
  const diffs = diffIdx.map((si, j) => ({ si, kind: kinds[j], found: false }));
  const tok = { on: true }; let left = 60, miss = 0, done = false;
  const scene = right => `<div class="spPane" data-side="${right ? "r" : "l"}"><div class="spWall"></div><div class="spFloor"></div>
    <div class="spPet">${sprA(S.breed, false, S.acc)}</div>
    ${SLOTS.map(([x, y, w], i) => {
      const d = right && diffs.find(q => q.si === i);
      if (d?.kind === "gone") return "";
      const k = d?.kind === "swap" ? spare[0] : used[i];
      return `<div class="spIt" style="left:${x}%;top:${y}%;width:${w}%;${d?.kind === "hue" ? "filter:hue-rotate(150deg) saturate(1.4)" : ""}">${prop(k)}</div>`;
    }).join("")}<div class="spMarks"></div></div>`;
  openModal("🔍 다른 그림 찾기", `<p class="mnote">오른쪽 방에서 <b>다른 곳 3개</b>를 찾아 눌러줘! (어느 쪽을 눌러도 돼)</p>
    <div class="smInfo"><span id="spFound">찾은 곳 0 / 3</span><span id="spTime">⏱ 60초</span></div>
    <div class="spBox">${scene(false)}${scene(true)}</div><p class="tMsg" id="spMsg">&nbsp;</p>`);
  const mark = (d, ok) => $("mBody").querySelectorAll(".spMarks").forEach(m => {
    const [x, y, w] = SLOTS[d.si]; m.insertAdjacentHTML("beforeend", `<i class="${ok ? "ok" : "no"}" style="left:${x + w / 2}%;top:${y + w * .45}%"></i>`);
  });
  const finish = () => {
    if (done) return; done = true; tok.on = false; clearInterval(timer); gameCleanup = null;
    const f = diffs.filter(d => d.found).length;
    diffs.filter(d => !d.found).forEach(d => mark(d, false));
    const fast = f === 3 && 60 - left <= 25;
    const sd = f * 2 + (fast ? 3 : 0);
    setTimeout(() => { $("mBody").innerHTML = reward(sd, gx(5 + f * 3), f === 3 ? `다 찾았다! (${60 - left}초)` : `${f}곳 찾았어`, fast ? "<p>⚡ 25초 안에 다 찾음! 씨앗 +3</p>" : "", f === 3 && miss === 0 ? "다른 그림 실수 없이" : null); bindResult(); }, f === 3 ? 700 : 1600);
  };
  $("mBody").querySelectorAll(".spPane").forEach(p => p.addEventListener("click", e => {
    if (done) return;
    const r = p.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * 100, py = (e.clientY - r.top) / r.height * 100;
    const hit = diffs.find(d => { const [x, y, w] = SLOTS[d.si]; return !d.found && px >= x - 4 && px <= x + w + 4 && py >= y - 4 && py <= y + w * 1.25 + 6; });
    if (hit) { hit.found = true; mark(hit, true); const f = diffs.filter(d => d.found).length; $("spFound").textContent = `찾은 곳 ${f} / 3`; $("spMsg").textContent = "찾았다! ✨"; if (f === 3) finish(); }
    else { miss++; $("spMsg").textContent = "거긴 똑같아 🤔"; p.classList.remove("shake"); void p.offsetWidth; p.classList.add("shake"); }
  }));
  const timer = setInterval(() => { if (!alive(tok)) return clearInterval(timer); left--; $("spTime").textContent = `⏱ ${left}초`; if (left <= 0) finish(); }, 1000);
  gameCleanup = () => { tok.on = false; clearInterval(timer); };
}

/* 3) 🗼 해바라기씨 쌓기 */
function gStack() {
  const W = 100, H = 22, MAX = 15, tok = { on: true };
  let floors = [{ x: 25, w: 50 }], cur = null, dir = 1, speed = 38, raf, last = 0, over = false, perfect = 0;
  openModal("🗼 해바라기씨 쌓기", `<p class="mnote">움직이는 씨앗이 아래랑 겹칠 때 <b>클릭(또는 스페이스)</b>! 삐져나온 부분은 떨어져.</p>
    <div class="smInfo"><span id="stH">0층</span><span id="stMsg">&nbsp;</span></div>
    <div class="stBox" id="stBox"><div class="stTower" id="stTower"></div><div class="stHam">${spr(S.breed)}</div></div>
    <div class="mrow"><button class="go big" id="stDrop">떨어뜨리기!</button></div>`);
  const tower = $("stTower");
  const draw = () => {
    const shift = Math.max(0, floors.length - 9) * H;
    tower.style.transform = `translateY(${shift}px)`;
    tower.innerHTML = floors.map((f, i) => `<i class="seed" style="left:${f.x}%;width:${f.w}%;bottom:${i * H}px"></i>`).join("") +
      (cur ? `<i class="seed cur" style="left:${cur.x}%;width:${cur.w}%;bottom:${floors.length * H}px"></i>` : "");
    $("stH").textContent = `${floors.length - 1}층`;
  };
  const spawn = () => { const top = floors.at(-1); cur = { x: Math.random() < .5 ? 0 : W - top.w, w: top.w }; dir = cur.x === 0 ? 1 : -1; speed = 38 + (floors.length - 1) * 4.5; };
  const loop = now => {
    if (!alive(tok)) return;
    const dt = Math.min(.05, (now - (last || now)) / 1000); last = now;
    if (cur) { cur.x += dir * speed * dt; if (cur.x <= 0) { cur.x = 0; dir = 1; } if (cur.x + cur.w >= W) { cur.x = W - cur.w; dir = -1; } }
    draw(); raf = requestAnimationFrame(loop);
  };
  const end = () => {
    over = true; tok.on = false; cancelAnimationFrame(raf); gameCleanup = null; document.removeEventListener("keydown", key);
    const n = floors.length - 1;
    if (perfect >= 5) { S.stackPerf = (S.stackPerf || 0) + 1; setTimeout(checkAchAcc, 1500); }
    const sd = Math.min(10, Math.round(n * .6) + Math.floor(perfect / 3)), xp = gx(Math.min(20, 4 + n));
    setTimeout(() => { $("mBody").innerHTML = reward(sd, xp, `씨앗 탑 ${n}층!`, perfect ? `<p>🎯 딱 맞춘 횟수 ${perfect}번${perfect >= 3 ? ` (씨앗 +${Math.floor(perfect / 3)})` : ""}</p>` : "", n >= 10 ? "씨앗 탑 10층" : null); bindResult(); }, 900);
  };
  const drop = () => {
    if (over || !cur) return;
    const top = floors.at(-1), l = Math.max(cur.x, top.x), r = Math.min(cur.x + cur.w, top.x + top.w);
    if (r - l <= 1.5) { $("stMsg").textContent = "앗, 빗나갔다! 😵"; const c = cur; cur = null; tower.insertAdjacentHTML("beforeend", `<i class="seed fall" style="left:${c.x}%;width:${c.w}%;bottom:${floors.length * H}px"></i>`); end(); return; }
    let nf = { x: l, w: r - l };
    if (Math.abs(cur.x - top.x) < 2) { nf = { x: top.x, w: top.w }; perfect++; $("stMsg").textContent = "딱 맞음! 🎯"; } else $("stMsg").textContent = ["좋아!", "오케이~", "조금 삐뚤…"][Math.min(2, Math.floor((cur.w - nf.w) / 6))];
    floors.push(nf); cur = null; draw();
    if (floors.length - 1 >= MAX) { $("stMsg").textContent = "구름까지 닿았어!! ☁️"; end(); return; }
    setTimeout(() => { if (!over) spawn(); }, 260);
  };
  const key = e => { if (e.code === "Space") { e.preventDefault(); if (!e.repeat) drop(); } };
  $("stDrop").onclick = drop; $("stBox").onclick = drop;
  document.addEventListener("keydown", key);
  gameCleanup = () => { tok.on = false; cancelAnimationFrame(raf); document.removeEventListener("keydown", key); };
  spawn(); raf = requestAnimationFrame(loop);
}

/* 4) 🥤 컵 섞기 */
const CUP_SVG = () => art(20, 22, ({ R, E }) => { R(2, 4, 17, 21, "c"); R(1, 2, 18, 4, "C"); R(4, 8, 15, 10, "s"); R(5, 14, 14, 15, "s"); E(10, 2, 4, 1.2, "C"); }, { c: "#ff9f7a", C: "#ef7f5c", s: "#ffd3c0" }, { flat: "s" });
function gCups() {
  const tok = { on: true }, SW = [5, 7, 10], SP = [430, 340, 260];
  let round = 0, score = 0, pos = [0, 1, 2], seedCup = 1, busy = true;
  openModal("🥤 컵 섞기", `<p class="mnote">씨앗이 들어간 컵을 눈으로 잘 따라가! 멈추면 그 컵을 눌러줘.</p>
    <div class="smInfo"><span id="cuR">1 / 3판</span><span id="cuMsg">&nbsp;</span></div>
    <div class="cuBox" id="cuBox">${[0, 1, 2].map(i => `<button class="cup" data-c="${i}" disabled><span class="cuSeed">${prop("food")}</span><span class="cuCup">${CUP_SVG()}</span></button>`).join("")}</div>`);
  gameCleanup = () => { tok.on = false; };
  const cups = [...$("mBody").querySelectorAll(".cup")];
  const place = () => cups.forEach((c, i) => c.style.left = `${11 + pos[i] * 30}%`);
  const lift = (i, on) => cups[i].classList.toggle("up", on);
  const runRound = async () => {
    busy = true; cups.forEach(c => { c.disabled = true; c.classList.remove("win", "lose", "up"); });
    $("cuR").textContent = `${round + 1} / 3판`; $("cuMsg").textContent = "씨앗은 여기! 👀";
    cups.forEach(c => c.style.transitionDuration = SP[round] + "ms");
    seedCup = Math.floor(Math.random() * 3);
    cups.forEach((c, i) => c.classList.toggle("has", i === seedCup));
    lift(seedCup, true); await wait(1100); if (!alive(tok)) return; lift(seedCup, false); await wait(500); if (!alive(tok)) return;
    $("cuMsg").textContent = "섞는 중… 🌀";
    for (let n = 0; n < SW[round]; n++) {
      if (!alive(tok)) return;
      const a = Math.floor(Math.random() * 3); let b = (a + 1 + Math.floor(Math.random() * 2)) % 3;
      const ia = pos.indexOf(a), ib = pos.indexOf(b); [pos[ia], pos[ib]] = [b, a];
      place(); await wait(SP[round] + 40);
    }
    $("cuMsg").textContent = "어디 있을까? 🤔"; busy = false; cups.forEach(c => c.disabled = false);
  };
  cups.forEach((c, i) => c.onclick = async () => {
    if (busy) return; busy = true; cups.forEach(x => x.disabled = true);
    const ok = i === seedCup; if (ok) score++;
    lift(i, true); c.classList.add(ok ? "win" : "lose");
    if (!ok) { await wait(500); lift(seedCup, true); }
    $("cuMsg").textContent = ok ? "정답! 🎉" : "아깝다! 😵";
    await wait(1300); if (!alive(tok)) return;
    round++;
    if (round < 3) runRound();
    else { tok.on = false; gameCleanup = null; $("mBody").innerHTML = reward(score * 3, gx(4 + score * 3), `컵 섞기 ${score}/3 정답`, score === 3 ? "<p>👀 매의 눈!</p>" : "", score === 3 ? "컵 섞기 3/3" : null); bindResult(); }
  });
  place(); setTimeout(() => alive(tok) && runRound(), 300);
}

/* v47 🧮 씨앗 세기 — 잠깐 보고 몇 개였는지 고르기 (연타 없음) */
function gCount() {
  const tok = { on: true }, RANGE = [[4, 7], [7, 11], [10, 15]], SHOW = [1600, 1400, 1200];
  let round = 0, score = 0;
  openModal("🧮 씨앗 세기", `<p class="mnote">씨앗이 <b>잠깐</b> 나타났다 사라져. 몇 개였는지 골라줘!</p>
    <div class="smInfo"><span id="ctR">1 / 3판</span><span id="ctMsg">&nbsp;</span></div>
    <div class="ctBox" id="ctBox"></div><div class="ctPick" id="ctPick"></div>`);
  gameCleanup = () => { tok.on = false; };
  const run = async () => {
    const [a, b] = RANGE[round], n = a + Math.floor(Math.random() * (b - a + 1));
    $("ctR").textContent = `${round + 1} / 3판`; $("ctMsg").textContent = "준비… 👀"; $("ctPick").innerHTML = "";
    const pts = []; let guard = 0;
    while (pts.length < n && guard++ < 500) { const x = 6 + Math.random() * 82, y = 8 + Math.random() * 74; if (pts.every(p => Math.hypot(p[0] - x, (p[1] - y) * .8) > 11)) pts.push([x, y]); }
    await wait(700); if (!alive(tok)) return;
    $("ctBox").innerHTML = pts.map(([x, y]) => `<i style="left:${x}%;top:${y}%;transform:rotate(${Math.round(Math.random() * 360)}deg)">${prop("food")}</i>`).join("");
    $("ctMsg").textContent = "지금 세어봐!";
    await wait(SHOW[round]); if (!alive(tok)) return;
    $("ctBox").innerHTML = `<span class="ctQ">❓</span>`; $("ctMsg").textContent = "몇 개였을까?";
    const real = pts.length, opts = new Set([real]); while (opts.size < 4) { const o = real + Math.round((Math.random() - .5) * 6); if (o > 0) opts.add(o); }
    $("ctPick").innerHTML = [...opts].sort((x, y) => x - y).map(o => `<button class="go" data-n="${o}">${o}개</button>`).join("");
    $("ctPick").querySelectorAll("[data-n]").forEach(btn => btn.onclick = async () => {
      $("ctPick").querySelectorAll("button").forEach(x => x.disabled = true);
      const ok = +btn.dataset.n === real; if (ok) score++;
      btn.classList.add(ok ? "ok" : "no"); $("ctMsg").textContent = ok ? "정답! 🎉" : `아깝다! ${real}개였어 😵`;
      $("ctBox").innerHTML = pts.map(([x, y]) => `<i style="left:${x}%;top:${y}%">${prop("food")}</i>`).join("");
      await wait(1300); if (!alive(tok)) return;
      round++;
      if (round < 3) run();
      else { tok.on = false; gameCleanup = null; $("mBody").innerHTML = reward(score * 3, gx(4 + score * 3), `씨앗 세기 ${score}/3 정답`, score === 3 ? "<p>🧮 눈썰미 최고!</p>" : "", score === 3 ? "씨앗 세기 3/3" : null); bindResult(); }
    });
  };
  run();
}

/* v47 🧩 그림 퍼즐 — 우리 아이 그림 3×3 · 두 칸 눌러서 바꾸기 (연타 없음) */
function gPuzzle() {
  const tok = { on: true }; let order, pick = -1, moves = 0, t0 = Date.now();
  do { order = [...Array(9).keys()].sort(() => Math.random() - .5); } while (order.every((v, i) => v === i) || order.filter((v, i) => v === i).length > 2);
  const art = sprA(S.breed, false, S.acc).replace(/<svg[^>]*>/, "").replace("</svg>", "");
  const tile = t => { const cx = t % 3, cy = Math.floor(t / 3); return `<svg viewBox="${(cx * 32 / 3).toFixed(3)} ${(cy * 28 / 3).toFixed(3)} ${(32 / 3).toFixed(3)} ${(28 / 3).toFixed(3)}" shape-rendering="crispEdges" preserveAspectRatio="none">${art}</svg>`; };
  openModal("🧩 그림 퍼즐", `<p class="mnote">조각 두 개를 차례로 누르면 자리가 바뀌어. ${esc(S.name)} 그림을 완성해줘!</p>
    <div class="smInfo"><span id="pzM">바꾼 횟수 0</span><span id="pzMsg">&nbsp;</span></div>
    <div class="pzWrap"><div class="pzBoard" id="pzB"></div><div class="pzHint"><small>완성 그림</small>${sprA(S.breed, false, S.acc)}</div></div>`);
  gameCleanup = () => { tok.on = false; };
  const draw = () => {
    $("pzB").innerHTML = order.map((t, i) => `<button class="pzT${i === pick ? " on" : ""}${t === i ? " ok" : ""}" data-i="${i}">${tile(t)}</button>`).join("");
    $("pzB").querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
      const i = +b.dataset.i;
      if (pick < 0) { pick = i; draw(); return; }
      if (pick === i) { pick = -1; draw(); return; }
      [order[pick], order[i]] = [order[i], order[pick]]; pick = -1; moves++;
      $("pzM").textContent = `바꾼 횟수 ${moves}`; draw();
      if (order.every((v, j) => v === j)) {
        tok.on = false; gameCleanup = null; $("pzB").classList.add("done"); $("pzMsg").textContent = "완성! 🎉";
        const sec = Math.round((Date.now() - t0) / 1000), best = moves <= 8;
        setTimeout(() => { $("mBody").innerHTML = reward(best ? 10 : moves <= 12 ? 7 : 4, gx(best ? 14 : moves <= 12 ? 10 : 6), `그림 퍼즐 ${moves}번 만에 완성!`, `<p>⏱ ${sec}초${best ? " · 🧩 퍼즐 장인!" : ""}</p>`, best ? "그림 퍼즐 8번 안에" : null); bindResult(); }, 900);
      }
    });
  };
  draw();
}

/* 5) ✊ 가위바위보 — 성격마다 잘 내는 손 */
const RPS = [{ k: "rock", e: "✊", n: "바위" }, { k: "scissors", e: "✌️", n: "가위" }, { k: "paper", e: "🖐️", n: "보" }];
const RPS_BIAS = { "먹보": [0, "간식을 꽉 쥐느라 ✊바위를 자주 내"], "잠꾸러기": [2, "졸려서 손을 쫙 펴는 🖐️보를 자주 내"], "애교쟁이": [1, "브이✌️ 하는 걸 좋아해서 가위를 자주 내"], "깔끔쟁이": [2, "손을 깨끗이 펴서 🖐️보를 자주 내"], "운동광": [0, "힘이 넘쳐서 ✊바위를 자주 내"] };
function gRps() {
  const bias = RPS_BIAS[S.trait] || [Math.floor(Math.random() * 3), "오늘은 뭘 자주 낼지 몰라"];
  let me = 0, pet = 0, n = 0, busy = false;
  openModal("✊ 가위바위보", `<p class="mnote">${esc(S.name)}${hasBat(S.name) ? "이랑" : "랑"} 3판 2선승! 💡 <b>${esc(S.trait || "")}</b> ${esc(S.name)}${ig(S.name)} ${bias[1]}.</p>
    <div class="rpsArena"><div class="rpsSide"><b>나</b><span class="rpsHand" id="rpMe">❔</span></div>
      <div class="rpsScore" id="rpSc">0 : 0</div>
      <div class="rpsSide"><b>${esc(S.name)}</b><span class="rpsPet">${spr(S.breed)}</span><span class="rpsHand" id="rpPet">❔</span></div></div>
    <p class="tMsg" id="rpMsg">뭘 낼까?</p>
    <div class="rpsBtns">${RPS.map((h, i) => `<button data-h="${i}">${h.e}<small>${h.n}</small></button>`).join("")}</div>`);
  const tok = { on: true }; gameCleanup = () => { tok.on = false; };
  $("mBody").querySelectorAll("[data-h]").forEach(b => b.onclick = async () => {
    if (busy) return; busy = true;
    const m = +b.dataset.h;
    const p = Math.random() < .5 ? bias[0] : Math.floor(Math.random() * 3);
    $("rpMe").textContent = "✊"; $("rpPet").textContent = "✊"; $("rpMsg").textContent = "가위… 바위… ";
    $("rpMe").classList.add("shake3"); $("rpPet").classList.add("shake3");
    await wait(900); if (!alive(tok)) return;
    $("rpMe").classList.remove("shake3"); $("rpPet").classList.remove("shake3");
    $("rpMe").textContent = RPS[m].e; $("rpPet").textContent = RPS[p].e;
    const res = (m - p + 3) % 3;   // 0 비김, 2 내가 이김(바위0>가위1, 가위1>보2, 보2>바위0)
    if (res === 2) { me++; $("rpMsg").textContent = "보! 내가 이겼다 🎉"; }
    else if (res === 1) { pet++; $("rpMsg").textContent = `보! ${S.name} 승리 😆`; }
    else $("rpMsg").textContent = "보! 비겼다 🤝 다시!";
    n++; $("rpSc").textContent = `${me} : ${pet}`;
    if (me >= 2 || pet >= 2) {
      tok.on = false; gameCleanup = null; await wait(1100);
      const win = me >= 2;
      S.happy = clamp(S.happy + 5);
      $("mBody").innerHTML = reward(win ? 7 : 3, gx(win ? 10 : 5), win ? `가위바위보 ${me}:${pet} 승리!` : `${S.name}한테 ${me}:${pet}로 졌어`, `<p>${win ? "🏆 이겼다!" : "😆 " + esc(S.name) + " 신났어!"} 같이 놀아서 행복 +5</p>`, win && pet === 0 ? "가위바위보 2:0 완승" : null); bindResult();
      return;
    }
    busy = false;
  });
}


/* =========================================================
   v23~24 🎣 낚시터 (미니게임 목록 + 광장 연못)
   v24: 물고기 14종 · 낚싯대 업그레이드 · 요리 · 주간 대어
   ========================================================= */
const FISH_COST = 5;
const FISH = [
  { k: "minnow",   n: "송사리",     r: "흔함", w: 26, s: 2,  pt: 1,  pal: { b: "#9fb8c8", B: "#7590a3", f: "#c9dbe6" } },
  { k: "crucian",  n: "붕어",       r: "흔함", w: 20, s: 3,  pt: 1,  pal: { b: "#b9a77a", B: "#8e7d52", f: "#d8c99c" } },
  { k: "chub",     n: "피라미",     r: "흔함", w: 16, s: 3,  pt: 1,  pal: { b: "#c7d3e6", B: "#8aa0c4", f: "#ff9fb0" } },
  { k: "loach",    n: "미꾸라지",   r: "흔함", w: 12, s: 2,  pt: 1,  long: true, pal: { b: "#a08a5c", B: "#7a6640", f: "#c4ae7e" } },
  { k: "crayfish", n: "가재",       r: "흔함", w: 10, s: 3,  pt: 2,  cray: true },
  { k: "boot",     n: "낡은 장화",  r: "꽝",   w: 7,  s: 1,  pt: 0,  boot: true },
  { k: "can",      n: "찌그러진 깡통", r: "꽝", w: 5, s: 1,  pt: 0,  can: true },
  { k: "goldfish", n: "금붕어",     r: "희귀", w: 8,  s: 6,  pt: 4,  pal: { b: "#ff8f4a", B: "#e0662a", f: "#ffc49a" } },
  { k: "catfish",  n: "메기",       r: "희귀", w: 6,  s: 8,  pt: 5,  pal: { b: "#6b6a63", B: "#4a4943", f: "#8f8d84" }, whisker: true },
  { k: "eel",      n: "뱀장어",     r: "희귀", w: 5,  s: 8,  pt: 5,  long: true, pal: { b: "#4f6b5a", B: "#344a3d", f: "#7a9a85" } },
  { k: "trout",    n: "무지개송어", r: "희귀", w: 4,  s: 10, pt: 6,  pal: { b: "#9fd0a8", B: "#6aa877", f: "#ff8fb0" }, stripe: true },
  { k: "mandarin", n: "쏘가리",     r: "희귀", w: 3,  s: 12, pt: 7,  pal: { b: "#d6b25c", B: "#8a6a2a", f: "#f2d27a" }, spots: true },
  { k: "koi",      n: "황금 잉어",  r: "전설", w: 1,  s: 25, pt: 15, pal: { b: "#ffd04a", B: "#e0a92a", f: "#fff2a8" } },
  { k: "sturgeon", n: "철갑상어",   r: "전설", w: .6, s: 30, pt: 20, pal: { b: "#8fa3b8", B: "#5f7388", f: "#c9d6e3" }, plates: true },
  // v27 ❄️ 얼음 낚시 한정 (12~1월)
  { k: "smelt",    n: "빙어",       r: "흔함", w: 24, s: 3,  pt: 2,  win: true, pal: { b: "#d6e6f2", B: "#9fb8cc", f: "#eef6fc" }, stripe: true },
  { k: "masu",     n: "산천어",     r: "희귀", w: 6,  s: 10, pt: 6,  win: true, pal: { b: "#c9b6d6", B: "#8a6aa3", f: "#ffb3c8" }, spots: true },
  { k: "goldsmelt", n: "황금 빙어", r: "전설", w: .8, s: 28, pt: 18, win: true, pal: { b: "#ffe27a", B: "#e0b02a", f: "#fff6c9" }, stripe: true },
  // v32 🌊 바다 마을 (도시 🚏 버스 타고)
  { k: "jack",     n: "전갱이",     r: "흔함", w: 24, s: 3,  pt: 2,  loc: "sea", pal: { b: "#a9c3d6", B: "#6f8fa8", f: "#d9e8f2" }, stripe: true },
  { k: "mackerel", n: "고등어",     r: "흔함", w: 20, s: 3,  pt: 2,  loc: "sea", pal: { b: "#5f8fa8", B: "#d9e8f2", f: "#3f6a85" }, zebra: true },
  { k: "crab",     n: "꽃게",       r: "흔함", w: 14, s: 4,  pt: 2,  loc: "sea", crab: true },
  { k: "puffer",   n: "복어",       r: "희귀", w: 6,  s: 9,  pt: 5,  loc: "sea", puff: true, pal: { b: "#e8d27a", B: "#b89a3a", f: "#fff2c0" } },
  { k: "seabream", n: "참돔",       r: "희귀", w: 4,  s: 12, pt: 7,  loc: "sea", pal: { b: "#ff9fa8", B: "#e0707c", f: "#ffd1d6" }, spots: true },
  { k: "tuna",     n: "황금 참치",  r: "전설", w: .7, s: 30, pt: 20, loc: "sea", pal: { b: "#ffd04a", B: "#3f5f8a", f: "#fff2a8" }, stripe: true },
  // v32 🌲 숲 계곡
  { k: "dace",     n: "버들치",     r: "흔함", w: 24, s: 3,  pt: 2,  loc: "forest", pal: { b: "#b8b49a", B: "#8a866a", f: "#dcd8bc" } },
  { k: "kkeokji",  n: "꺽지",       r: "흔함", w: 18, s: 3,  pt: 2,  loc: "forest", pal: { b: "#8a8f5a", B: "#5f6438", f: "#b8bc84" }, spots: true },
  { k: "snail",    n: "다슬기",     r: "흔함", w: 14, s: 2,  pt: 1,  loc: "forest", snail: true },
  { k: "lenok",    n: "열목어",     r: "희귀", w: 5,  s: 10, pt: 6,  loc: "forest", pal: { b: "#c9a37a", B: "#8a6440", f: "#ff8f7a" }, spots: true },
  { k: "eoreum",   n: "어름치",     r: "희귀", w: 4,  s: 11, pt: 6,  loc: "forest", pal: { b: "#c4ccd6", B: "#7f8a96", f: "#e8edf2" }, stripe: true },
  { k: "goldmand", n: "황쏘가리",   r: "전설", w: .7, s: 30, pt: 20, loc: "forest", pal: { b: "#ffcf5a", B: "#e0962a", f: "#fff0b0" }, spots: true }
];
const FISH_LOC = { pond: "🏞 연못", sea: "🌊 바다", forest: "🌲 숲 계곡" };
let fishLoc = "pond";      // v32: 지금 낚시하는 곳
const icyNow = () => { const m = new Date().getMonth(); return m === 11 || m === 0; };
const fishOf = k => FISH.find(f => f.k === k);
const fishArt = f => f.boot
  ? art(22, 16, ({ R }) => { R(6, 0, 13, 10, "b"); R(6, 10, 19, 14, "b"); R(5, 0, 14, 1, "B"); R(6, 15, 20, 15, "k"); R(15, 11, 17, 12, "B"); }, { b: "#7a5a3c", B: "#5a3e28", k: "#3a2a1c" }, {})
  : f.can ? art(16, 16, ({ R, P }) => { R(3, 2, 12, 14, "c"); R(2, 1, 13, 2, "C"); R(2, 14, 13, 15, "C"); R(4, 6, 11, 9, "r"); P(8, 4, "C"); P(9, 11, "C"); }, { c: "#c9ced4", C: "#8a9098", r: "#ef6f5c" }, {})
  : f.crab ? art(26, 16, ({ R, E, P }) => { E(13, 9, 8, 5, "r"); E(13, 8, 6, 3, "o"); E(3, 4, 2.6, 2.2, "r"); E(23, 4, 2.6, 2.2, "r"); R(5, 5, 7, 7, "r"); R(19, 5, 21, 7, "r");
      for (const x of [6, 8, 18, 20]) R(x, 12, x, 15, "r"); P(11, 6, "k"); P(15, 6, "k"); P(11, 5, "w"); P(15, 5, "w"); }, { r: "#ef6f5c", o: "#ff9f8a", k: "#26202a", w: "#ffffff" }, { flat: "kw" })
  : f.snail ? art(18, 14, ({ R, E, P }) => { E(9, 7, 6, 6, "s"); E(9, 7, 4, 4, "S"); E(9, 7, 2, 2, "s"); R(1, 11, 16, 13, "b"); P(1, 9, "b"); P(2, 10, "b"); P(0, 8, "k"); }, { s: "#5f6438", S: "#8a8f5a", b: "#c9b89a", k: "#26202a" }, {})
  : f.puff ? art(22, 18, ({ R, E, P }) => { E(10, 9, 8.5, 7.5, "b"); E(10, 12, 6.5, 3.5, "f", (x, y) => y >= 11); R(18, 6, 21, 12, "B");
      for (const [x, y] of [[4, 2], [10, 1], [16, 2], [2, 9], [5, 16], [12, 17], [16, 15], [8, 5], [13, 7]]) P(x, y, "B"); P(5, 7, "k"); P(4, 6, "w"); }, { ...f.pal, k: "#26202a", w: "#ffffff" }, { flat: "kw" })
  : f.cray ? art(24, 14, ({ R, E, P }) => { E(12, 8, 6, 3.5, "r"); R(17, 6, 22, 10, "r"); R(22, 5, 23, 11, "R"); E(4, 4, 3, 2.2, "r"); E(4, 11, 3, 2.2, "r"); R(6, 5, 8, 6, "R"); R(6, 10, 8, 11, "R"); P(8, 7, "k"); P(8, 9, "k"); for (const x of [10, 13, 16]) R(x, 11, x, 13, "R"); }, { r: "#e8664a", R: "#b8402a", k: "#26202a" }, { flat: "k" })
  : f.long ? art(30, 10, ({ R, E, P }) => { E(14, 5, 13, 3.2, "b"); E(14, 6.5, 11, 1.5, "B", (x, y) => y >= 6); R(25, 2, 29, 8, "f"); R(10, 1, 20, 1, "f"); P(4, 4, "k"); P(3, 3, "w"); }, { ...f.pal, k: "#26202a", w: "#ffffff" }, { flat: "kw" })
  : art(24, 14, ({ R, E, P }) => {
      E(11, 7, 9, 5, "b"); R(18, 3, 20, 10, "f"); R(21, 1, 23, 12, "f"); R(19, 5, 21, 8, "f");
      E(10, 9, 7, 2.5, "B", (x, y) => y >= 9); R(8, 1, 12, 2, "f");
      if (f.stripe) R(4, 6, 17, 7, "f");
      if (f.zebra) for (let x = 6; x <= 16; x += 3) { P(x, 3, "f"); P(x + 1, 4, "f"); P(x, 5, "f"); }
      if (f.spots) for (const [x, y] of [[8, 5], [12, 4], [14, 7], [10, 8], [6, 7]]) P(x, y, "B");
      if (f.plates) for (let x = 5; x <= 17; x += 3) P(x, 3, "f");
      P(5, 6, "k"); P(4, 5, "w");
      if (f.whisker) { P(1, 8, "k"); P(0, 9, "k"); P(1, 10, "k"); }
    }, { ...f.pal, k: "#26202a", w: "#ffffff" }, { flat: "kw" });

/* 낚싯대: 반응 시간(ms) · 희귀 배율 · 전설 배율 */
const RODS = [
  { lv: 1, n: "나뭇가지 낚싯대", i: "🌿", win: 900,  rare: 1,   leg: 1,   price: 0,   need: 1 },
  { lv: 2, n: "대나무 낚싯대",   i: "🎋", win: 1250, rare: 1.3, leg: 1.2, price: 150, need: 5 },
  { lv: 3, n: "카본 낚싯대",     i: "🎣", win: 1500, rare: 1.7, leg: 1.6, price: 350, need: 10 },
  { lv: 4, n: "황금 낚싯대",     i: "✨", win: 1750, rare: 2.2, leg: 2.5, price: 800, need: 15 }
];
const rodOf = () => RODS[Math.max(0, Math.min(RODS.length - 1, (S.rod || 1) - 1))];
/* v58-62 🪱 미끼: 낚시 용품점에서 5개 묶음 · 하나 골라 끼우면 물고기 잡을 때마다 1개씩 써 */
const BAITS = {
  worm:   { n: "지렁이",   i: "🪱", d: "희귀 물고기가 1.5배 잘 걸려요",   s: 30, rare: 1.5 },
  shrimp: { n: "새우 미끼", i: "🦐", d: "전설 물고기가 2배 잘 걸려요",     c: 40, leg: 2 },
  paste:  { n: "떡밥",     i: "🍙", d: "장화·깡통 같은 고물이 안 걸려요", s: 20, nojunk: true }
};
const BAIT_PACK = 5;
const baitOn = () => { const k = S?.baitOn; return k && BAITS[k] && (S.bait?.[k] || 0) > 0 ? k : null; };
const baitTxt = () => { const k = baitOn(); return k ? `${BAITS[k].i} ${BAITS[k].n} ×${S.bait[k]}` : "🎣 미끼 없음"; };
function baitUse() {
  const k = baitOn(); if (!k) return "";
  S.bait = { ...S.bait, [k]: S.bait[k] - 1 };
  if (S.bait[k] <= 0) { delete S.bait[k]; S.baitOn = null; setTimeout(() => toast(`${BAITS[k].i} ${BAITS[k].n}를 다 썼어! 낚시 용품점에서 더 살 수 있어`), 1200); }
  const b = $("fiBait"); if (b) b.innerHTML = `${baitTxt()} <i>›</i>`;
  return "";
}
function baitBuy(k) {
  const b = BAITS[k]; if (!b) return false;
  if (b.s && S.seeds < b.s) { toast(`씨앗이 ${b.s - S.seeds}개 모자라!`); return false; }
  if (b.c && (S.coins || 0) < b.c) { toast(`코인이 ${b.c - (S.coins || 0)}개 모자라!`); return false; }
  if (b.s) addSeeds(-b.s, "shop"); else addCoins(-b.c, "shop");
  S.bait = { ...(S.bait || {}), [k]: (S.bait?.[k] || 0) + BAIT_PACK }; if (!baitOn()) S.baitOn = k;
  addLog(`${b.i} ${b.n} ${BAIT_PACK}개를 샀어요`); toast(`${b.i} ${b.n} ${BAIT_PACK}개! ${S.baitOn === k ? "바로 끼웠어 🎣" : ""}`); mission("shop"); render(); save(true); return true;
}
const baitRows = shop => Object.entries(BAITS).map(([k, b]) => { const n = S.bait?.[k] || 0, on = baitOn() === k;
  return `<div class="btRow${on ? " on" : ""}"><span class="btI">${b.i}</span><div><b>${b.n} <small>${n ? `×${n}` : ""}${on ? " · 끼우는 중" : ""}</small></b><small>${b.d}</small></div>
    <div class="btBtns">${shop ? `<button class="go" data-btb="${k}">${BAIT_PACK}개 ${b.s ? `🌻${b.s}` : `🪙${b.c}`}</button>` : ""}${n ? `<button class="${on ? "ghost" : "go"}" data-bto="${k}">${on ? "빼기" : "끼우기"}</button>` : ""}</div></div>`; }).join("");
function openBaitShop() {
  if (!S) return;
  openModal("🪱 미끼 가게", `<div class="fiSeeds btWallet"><span>🌻 내 씨앗 <b>${S.seeds}</b></span><span>🪙 내 코인 <b>${S.coins || 0}</b></span></div>
    <p class="mnote">미끼를 끼우면 물고기를 잡을 때마다 하나씩 써. 하나만 끼울 수 있어 · 다 쓰면 저절로 빠져</p><div class="btList">${baitRows(true)}</div>
    <div class="mrow"><button class="ghost" id="btGo">🎣 낚시하러 가기</button></div>`);
  $("mBody").querySelectorAll("[data-btb]").forEach(b => b.onclick = () => { if (baitBuy(b.dataset.btb)) openBaitShop(); });
  $("mBody").querySelectorAll("[data-bto]").forEach(b => b.onclick = () => { const k = b.dataset.bto; S.baitOn = baitOn() === k ? null : k; save(true); openBaitShop(); });
  $("btGo").onclick = () => { fishLoc = "pond"; fishAt(["fish", "dex"], "🎣 연못 낚시터"); };
}
function baitPick() {                                   // 낚시 화면에서 미끼 바꾸기 (창 위에 작게)
  $("ckOv")?.remove();
  const ov = document.createElement("div"); ov.id = "ckOv"; ov.className = "ckOv";
  const has = Object.keys(BAITS).some(k => S.bait?.[k]);
  ov.innerHTML = `<div class="ckBox btBox"><b>🪱 미끼 고르기</b>${has ? `<div class="btList">${baitRows(false)}</div>` : `<p class="mnote">아직 미끼가 없어 · 🏙 도시 → 🎣 낚시 용품점 → 🪱 미끼 가게</p>`}<div class="ckBtns"><button class="ghost" id="btClose">닫기</button></div></div>`;
  document.body.appendChild(ov);
  const close = () => { ov.remove(); const b = $("fiBait"); if (b) b.innerHTML = `${baitTxt()} <i>›</i>`; };
  ov.onclick = e => { if (e.target === ov) close(); };
  $("btClose").onclick = close;
  ov.querySelectorAll("[data-bto]").forEach(b => b.onclick = () => { const k = b.dataset.bto; S.baitOn = baitOn() === k ? null : k; save(true); close(); toast(S.baitOn ? `${BAITS[k].i} ${BAITS[k].n} 끼웠어!` : "미끼를 뺐어"); });
}
function rollFish() {
  const rd = rodOf(), here = f => f.r === "꽝" || (f.loc || "pond") === fishLoc;      // 꽝(장화·깡통)은 어디서나
  const bt = BAITS[baitOn()] || {}, bR = bt.rare || 1, bL = bt.leg || 1;
  const wt = f => !here(f) || (f.win && (!icyNow() || fishLoc !== "pond")) || (bt.nojunk && f.r === "꽝") ? 0 : f.w * (f.r === "희귀" ? rd.rare * bR : f.r === "전설" ? rd.leg * bL : f.r === "꽝" && fishLoc !== "pond" ? .5 : 1);
  let r = Math.random() * FISH.reduce((a, f) => a + wt(f), 0);
  for (const f of FISH) { r -= wt(f); if (r < 0) return f; }
  return FISH[0];
}
/* 🍳 요리: 잡은 물고기(가방)로 간식 만들기 → 지금 돌보는 아이가 먹음 */
const RECIPES = [
  { k: "snack",  n: "송사리 간식",     i: "🍘", need: { minnow: 3 },              d: "배부름 +40",            fx: () => { S.hunger = clamp(S.hunger + 40); } },
  { k: "bread",  n: "붕어빵",          i: "🐟", need: { crucian: 2 },             d: "행복 +25",              fx: () => { S.happy = clamp(S.happy + 25); } },
  { k: "fry",    n: "모둠 튀김",       i: "🍤", need: { chub: 2, loach: 2 },      d: "배부름 +30 · 행복 +15", fx: () => { S.hunger = clamp(S.hunger + 30); S.happy = clamp(S.happy + 15); } },
  { k: "cray",   n: "가재 볶음밥",     i: "🍛", need: { crayfish: 2 },            d: "배부름 +50",            fx: () => { S.hunger = clamp(S.hunger + 50); } },
  { k: "stew",   n: "메기 매운탕",     i: "🍲", need: { catfish: 1 },             d: "기운 +20",              fx: () => { S.energy = clamp(S.energy + 20); } },
  { k: "eel",    n: "장어 덮밥",       i: "🍱", need: { eel: 1 },                 d: "기운 +15 · 배부름 +30", fx: () => { S.energy = clamp(S.energy + 15); S.hunger = clamp(S.hunger + 30); } },
  { k: "steak",  n: "송어 스테이크",   i: "🥩", need: { trout: 1 },               d: "모든 상태 +15",         fx: () => { BARS.forEach(([k]) => S[k] = clamp(S[k] + 15)); } },
  { k: "mack",   n: "고등어 구이",     i: "🐟", need: { mackerel: 2 },            d: "배부름 +40 · 행복 +10", fx: () => { S.hunger = clamp(S.hunger + 40); S.happy = clamp(S.happy + 10); } },
  { k: "crabst", n: "꽃게탕",          i: "🦀", need: { crab: 2 },                d: "기운 +20",              fx: () => { S.energy = clamp(S.energy + 20); } },
  { k: "snailsp", n: "다슬기국",       i: "🥣", need: { snail: 3 },               d: "행복 +20 · 배부름 +20", fx: () => { S.happy = clamp(S.happy + 20); S.hunger = clamp(S.hunger + 20); } },
  { k: "recycle", n: "고물 재활용",    i: "♻️", need: { boot: 2, can: 2 },        d: "씨앗 +10",              fx: () => { addSeeds(10, "fish"); } }
];
function fishBag() {
  if (!S.fishBag) S.fishBag = { ...(S.fish || {}) };     // v24 이전에 잡은 물고기도 가방에 넣어주기
  return S.fishBag;
}
const canCook = r => Object.entries(r.need).every(([k, n]) => (fishBag()[k] || 0) >= n);
const bigScore = d => d?.bigFish?.k === weekKey() ? (d.bigFish.pt || 0) : 0;

let fishingOpen = false, fishBeat = 0;
function fishingPresence(on) {
  fishingOpen = on; setTimeout(syncRowsMode, 450);
  if (on) {
    if (!S.fishing || Date.now() - S.fishing > 60000 || (S.fishLoc || "pond") !== fishLoc) { S.fishing = Date.now(); S.fishLoc = fishLoc; save(true); }
    clearInterval(fishBeat);
    fishBeat = setInterval(() => { if (!fishingOpen) return clearInterval(fishBeat); S.fishing = Date.now(); save(true); paintAnglers(); }, 30000);
    if (plazaOn) plazaSync();
  } else {
    setTimeout(() => {                         // 탭만 바꾼 거면 그대로 유지
      if (fishingOpen || !S) return;
      clearInterval(fishBeat); S.fishing = 0; save(true); if (plazaOn) plazaSync();
    }, 400);
  }
}
function paintAnglers() {
  const box = $("fiAng"); if (!box || !S) return;
  // v36: 자리는 6개 (나 + 최근에 온 친구 5명) · 더 많으면 "+N명" 말풍선 (누르면 이름 목록)
  const all = anglers(), me = all.filter(a => a.me), others = all.filter(a => !a.me).sort((a, b) => (b.d.fishing || 0) - (a.d.fishing || 0));
  const list = [...me, ...others].slice(0, 6), more = all.length - list.length;
  box.innerHTML = list.map(({ d, me }) => `<div class="fiA${me ? " me" : ""}"><span>${sprA(d.breed, false, d.acc)}</span><i>${prop("rodMini")}</i><small>${me ? "⭐ " : ""}${esc(d.name)}</small></div>`).join("")
    + (more > 0 ? `<button class="fiMore" id="fiMore" title="${esc(others.slice(5).map(a => a.d.name).join(", "))}">+${more}명</button>` : "");
  if ($("fiMore")) $("fiMore").onclick = () => toast(`🎣 같이 낚시 중: ${others.slice(5).map(a => a.d.name).join(", ")}`);
  if ($("fiWith")) $("fiWith").textContent = all.length > 1 ? `🎣 같이 낚시 중 ${all.length}명${more > 0 ? ` · 자리가 꽉 차서 ${more}명은 뒤에서 기다리는 중` : ""}` : "🎣 혼자 낚시 중 · 친구가 오면 옆에 나란히 앉아";
}
let fishOnly = null, fishName = "";
function fishAt(only, name, tab, loc = "pond") { fishOnly = only; fishName = name || ""; fishLoc = loc; openFishing(tab || (only ? only[0] : "fish")); }
/* v48 📱 폰 하단 탭바: 🏠 집 · 🏙 도시 · 🌳 광장 · 🔔 알림 · ☰ 메뉴 */
function goHome() { if (!$("modal").hidden) closeModal(); if (cityOn) closeCity(); if (plazaOn) closePlaza(); if (typeof editing !== "undefined" && editing) $("editDone").click(); scrollTo({ top: 0, behavior: "smooth" }); }
function paintTab() {
  const bar = $("tabBar"); if (!bar) return;
  const cur = !$("modal").hidden && $("mTitle").textContent.startsWith("🏆") ? "rank" : !$("modal").hidden && $("mTitle").textContent.startsWith("🔔") ? "bell" : !$("modal").hidden && $("mTitle").textContent.startsWith("☰") ? "menu" : cityOn ? "city" : plazaOn ? "plaza" : "home";
  bar.querySelectorAll("[data-tb]").forEach(b => b.classList.toggle("on", b.dataset.tb === cur));
  const n = S ? bellItems().reduce((a, x) => a + x.cnt, 0) : 0, d = bar.querySelector(".tbDot");
  if (d) { d.hidden = !n; d.textContent = n > 99 ? "99+" : n; }
}
function openMenu() {
  if (!S) return;
  fullLock = false; menuBack = null; menuBack0 = () => openMenu();
  // v55-3: 묶음별로 정리 (도시 건물에 있는 알바·투표함 등은 도시에서)
  const groups = [
    ["🎮 놀기", [["🎮", "미니게임", openGames], ["📅", "요일 보너스", openDayTh], ["🎒", "가방", openBag], ["🎫", "시즌 패스", () => openSeason()], ["📖", "도감", () => openDexPick()]]],
    ["👫 친구", [["👫", "친구", openFriends], ["🏆", "랭킹", () => { if (isPhone()) { parkIn("🏆 랭킹", [$("rank")], true); return; } closeModal(); $("rank")?.scrollIntoView({ behavior: "smooth", block: "start" }); }], ["📬", "선물함", openMailbox]]],
    ["📚 기록", [["📔", "일기장", () => openDiary()], ["📸", "앨범", openAlbum], ["🏘", "이야기", openStories], ["💰", "내역", () => openLedger()], ["🏷", "칭호", openTitles]]],
    ["⚙️ 기타", [["❓", "도움말", () => openHelp()], ["⚙️", "설정", openSettings], ...(isDev() ? [["🛠", "개발자", () => { closeModal(); $("devBtn")?.click(); }]] : [])]],
  ];
  const items = groups.flatMap(g => g[1]); let j = 0;
  openModal("☰ 메뉴", `<div class="tbMenuG">${groups.map(([h, list]) => `<h5>${h}</h5><div class="tbMenu">${list.map(([i, n]) => `<button data-mn="${j++}"><span>${i}</span>${n}</button>`).join("")}</div>`).join("")}</div>`);
  $("mBody").querySelectorAll("[data-mn]").forEach(b => b.onclick = () => menuGo(items[+b.dataset.mn][2]));
}
function initTabBar() {
  if ($("tabBar")) return;
  const bar = document.createElement("nav"); bar.id = "tabBar"; bar.className = "tabBar"; bar.setAttribute("aria-label", "메뉴");
  bar.innerHTML = [["home", "🏠", "집"], ["city", "🏙", "도시"], ["plaza", "🌳", "광장"], ["rank", "🏆", "랭킹"], ["menu", "☰", "메뉴"]]
    .map(([k, i, n]) => `<button data-tb="${k}"><span class="tbI"><i class="ti ti-${k}">${i}</i>${k === "bell" ? `<b class="tbDot" hidden></b>` : ""}</span>${n}</button>`).join("");
  document.body.appendChild(bar); document.body.classList.add("hasTab");
  bar.onclick = e => {
    const b = e.target.closest("[data-tb]"); if (!b || !S) return; const k = b.dataset.tb;
    if (k === "home") return goHome();
    if (k === "city") { if (!$("modal").hidden) closeModal(); if (plazaOn) closePlaza(); if (!cityOn) openCity(); return; }
    if (k === "plaza") { if (!$("modal").hidden) closeModal(); if (cityOn) closeCity(); if (!plazaOn) openPlaza(); return; }
    if (k === "bell") return openBell();
    if (k === "rank") { return parkIn("🏆 랭킹", [$("rank")], true); }   // v58-21: 알림 자리에 랭킹 (알림은 위쪽 종)
    if (k === "menu") return openMenu();
  };
  paintTab(); setInterval(paintTab, 1500);
}

/* =========================================================
   v55-5 📘 처음 한 번만 뜨는 그림 가이드 (낚시 · 곤충 채집 · 미니게임) · ❓ 버튼으로 다시 보기
   ========================================================= */
const GAME_HOW = {
  timing: ["🎡", ["바늘이 쳇바퀴 둘레를 빙글빙글 돌아요", "바늘이 <b>초록 칸</b>에 왔을 때 딱 한 번 눌러요 (스페이스도 OK)", "3판 중에 많이 맞힐수록 씨앗 UP"]],
  memory: ["🃏", ["카드 12장이 뒤집혀 있어요", "두 장씩 눌러서 <b>같은 그림</b>을 찾아요", "적게 뒤집을수록 보상이 커져요"]],
  catch:  ["🌻", ["위에서 씨앗이 떨어져요", "<b>← →</b> (또는 화면 양쪽 누르기)로 햄찌를 움직여 받아요", "🪨 돌멩이는 피해요! 20초 동안"]],
  maze:   ["🧀", ["미로 어딘가에 간식이 있어요", "<b>방향키 / WASD</b> (폰은 화면 버튼)로 움직여요", "빨리 도착하면 보너스!"]],
  simon:  ["🥕", ["간식들이 순서대로 반짝여요", "반짝인 <b>순서 그대로</b> 눌러요", "맞힐 때마다 순서가 하나씩 길어져요"]],
  spot:   ["🔍", ["두 방 그림이 나란히 보여요", "<b>다른 곳 3개</b>를 찾아서 눌러요", "60초 안에 다 찾으면 성공"]],
  stack:  ["🗼", ["씨앗이 좌우로 움직여요", "<b>딱 맞을 때</b> 눌러서 떨어뜨려요 (스페이스도 OK)", "빗나간 부분은 잘려요 · 높이 쌓을수록 보상 UP"]],
  cups:   ["🥤", ["컵 하나에 씨앗이 숨어요", "컵이 섞이는 걸 <b>눈으로 따라가요</b>", "씨앗이 든 컵을 눌러요 × 3판"]],
  rps:    ["✊", ["우리 아이랑 가위바위보!", "가위 · 바위 · 보 중 하나를 골라요", "3판 2선승 · 성격마다 자주 내는 손이 있어요"]],
  count:  ["🧮", ["씨앗이 <b>잠깐만</b> 보여요", "몇 개였는지 골라요", "판마다 점점 많아져요 × 3판"]],
  puzzle: ["🧩", ["우리 아이 그림이 9조각으로 섞여 있어요", "<b>두 칸</b>을 차례로 누르면 자리가 바뀌어요", "적게 바꿀수록 보상 UP"]],
  quiz:   ["⭕", ["하루 3문제 동물 상식 OX", "O 또는 X를 골라요", "맞힐 때마다 씨앗 2개 · 틀려도 설명을 알려줘요"]],
  explore:["🎒", ["아이를 30분~3시간 탐험 보내요", "기다리는 동안 다른 걸 해도 돼요", "돌아오면 씨앗이랑 가끔 아이템을 물어와요"]],
  chest:  ["🎁", ["상자 3개 중 하나를 골라요", "씨앗 · 경험치 · 가끔 아이템!", "꽝도 있어요 · 하루 몇 번만"]],
};
const guPond = (dip) => `<div class="guPond"><span class="guHam">${sprA(S?.breed || "golden", false, S?.acc)}</span><i class="guRod"></i><i class="guLine"></i><i class="guBob${dip ? " dip" : ""}"></i>${dip ? `<b class="guBang">!</b><span class="guTap">👆</span>` : ""}</div>`;
const GUIDES = () => ({                                     // 함수로: 아래쪽 상수(BUG_SPAWN 등)를 쓸 때 읽기
  fish: { t: "🎣 낚시 하는 법", cards: [
    { a: () => guPond(false), h: "① 찌를 던져요", p: `<b>🎣 던지기</b>를 누르면 찌가 물에 둥둥 떠요 · 기운 ${FISH_COST}` },
    { a: () => guPond(true), h: "② 쏙! 들어가면 당겨요", p: "찌가 <b>쏙 들어가는 순간 한 번만</b> 눌러요 (클릭 · 스페이스)<br>너무 빨리 누르거나 늦으면 놓쳐요" },
    { a: () => `<div class="guRow"><span>🐟</span><span>📖</span><span>💰</span><span>🍳</span></div>`, h: "③ 도감 · 팔기 · 요리", p: "잡은 물고기는 📖 도감에 기록돼요 · 💰 팔면 코인 · 🍳 요리도 할 수 있어요<br>🌊 바다 · 🌲 숲 계곡엔 거기서만 잡히는 물고기가 있어요" },
  ] },
  plaza: { t: "🏞 광장 둘러보기", cards: [
    { a: () => `<div class="guField guGreen"><span class="guPet" style="left:14%">${sprA(S.breed, false, S.acc)}</span><span class="guPet" style="left:58%">${sprA("rabbit", false, {})}</span><b class="guChat" style="left:52%">안녕! 👋</b></div>`, h: "① 친구들이 모이는 곳", p: "같은 <b>채널</b>에 있는 친구들이 보여요 · 바닥을 누르면 그쪽으로 걸어가요" },
    { a: () => `<div class="guRow"><span>💬</span><span>👫</span><span>🏠</span><span>🚨</span></div>`, h: "② 수다 · 친구 · 놀러가기", p: "💬 수다로 이야기해요 · 다른 아이를 누르면 👫 친구 신청 · 🏠 놀러가기 · 🚨 신고/차단" },
    { a: () => `<div class="guRow"><span>☕</span><span>🎠</span><span>⛄</span><span>📋</span></div>`, h: "③ 광장에서 놀기", p: "☕ 카페에 앉으면 기운이 천천히 차요 · 🎠 그네 · ⛄ 겨울 눈사람 · 📋 광장 미션" },
  ] },
  city: { t: "🏙 도시 둘러보기", cards: [
    { a: () => `<div class="guRow"><span>🛋</span><span>🎀</span><span>🏦</span><span>🏥</span><span>🚏</span></div>`, h: "① 건물마다 할 일이 달라요", p: "옆으로 밀어서 거리를 구경하고 · <b>건물을 누르면</b> 들어가요" },
    { a: () => `<div class="guRow"><span>💼</span><span>🏘</span><span>🏛</span><span>📮</span></div>`, h: "② 꼭 가볼 곳", p: "💼 알바 구인소(코인 벌기) · 🏘 주민센터(의뢰 · 투표) · 🏛 박물관(도감) · 📮 우체국(선물함 · 문의)" },
    { a: () => `<div class="guRow"><span>🚌</span><span>🌊</span><span>🌲</span><span>🦋</span></div>`, h: "③ 버스 타고 여행", p: "🚏 버스 정류장에서 🎣 낚시 여행(바다 · 숲 계곡)이나 🦋 곤충 채집 여행(꽃나비 숲)을 떠나요" },
  ] },
  deco: { t: "🎨 방 꾸미는 법", cards: [
    { a: () => `<div class="guField guRoom"><span class="still guMove" style="left:30%;top:26%;width:86px">${prop("sofa")}</span><span class="guTap" style="left:52%;top:50%">👆</span></div>`, h: "① 끌어서 옮겨요", p: "가구를 <b>꾹 누른 채로 끌면</b> 원하는 자리에 놓을 수 있어요" },
    { a: () => `<div class="guRow"><span>🛋</span><span>🎨</span><span>↺</span><span>✅</span></div>`, h: "② 놓기 · 색 · 초기화", p: "🎨 꾸미기 목록에서 가구를 <b>놓기 · 치우기</b>, 일부 가구는 🎨 색도 바꿀 수 있어요 · ↺ 초기화는 처음 자리로 · 다 하면 <b>완료</b>" },
  ] },
  garden: { t: "🌻 텃밭 가꾸는 법", cards: [
    { a: () => `<div class="guRow"><span>🌱</span><span>💧</span><span>🌿</span><span>🌻</span></div>`, h: "① 심고 · 물 주고 · 수확", p: `씨앗 ${GD_PLANT}개로 심고 <b>서로 다른 날 ${GD_DAYS}번</b> 물을 주면 활짝 펴요` },
    { a: () => `<div class="guRow"><span>🌼</span><span>✨</span><span>👫</span></div>`, h: "② 꽃 · 황금 해바라기 · 친구", p: "수확하면 🌻 씨앗과 🌼 꽃 · 가끔 ✨ 황금 해바라기! · 친구 집 텃밭에 물을 주면 🌻+3" },
  ] },
  bug: { t: "🦋 곤충 채집 하는 법", cards: [
    { a: () => `<div class="guField">${["cabbage", "lady", "bee"].map((k, i) => `<span style="left:${12 + i * 30}%;animation-delay:${i * .3}s">${bugIco(k)}</span>`).join("")}</div>`, h: "① 곤충이 날아다녀요", p: `한 번에 곤충 ${BUG_SPAWN}마리가 하나씩 나타나요 · 기운 ${BUG_EN} · 하루 ${BUG_DAY}번` },
    { a: () => `<div class="guField"><span class="still" style="left:40%">${bugIco("swallow")}</span><i class="guNetDemo"></i><span class="guTap" style="left:56%;top:58%">👆</span></div>`, h: "② 톡! 눌러서 잡아요", p: "곤충을 바로 눌러요 · 조금 지나면 날아가 버려요<br>✨ 희귀 · 🌈 전설은 <b>도망갈 수도</b> 있어요" },
    { a: () => `<div class="guRow"><span>☀️</span><span>🌙</span><span>🍂</span><span>❄️</span></div>`, h: "③ 시간 · 계절마다 달라요", p: "낮엔 나비 · 벌, 밤엔 장수풍뎅이 · 반딧불이<br>계절에만 나오는 곤충도 있어요 · 처음 잡으면 🪙 보너스 · 📖 도감 6 · 12 · 18종 보상" },
  ] },
});
function guideDef(k) {
  const G = GUIDES(); if (G[k]) return G[k];
  if (k.startsWith("g_")) { const gk = k.slice(2), g = GAMES.find(x => x.k === gk), h = GAME_HOW[gk]; if (!g || !h) return null;
    return { t: `${g.i} ${g.n} 하는 법`, cards: [{ a: () => `<div class="guBig">${h[0]}</div>`, h: g.n, p: `<ol class="guSteps">${h[1].map(x => `<li>${x}</li>`).join("")}</ol>` }] }; }
  return null;
}
function showGuide(k, force) {
  if (!S || $("guideOv")) return;
  const def = guideDef(k); if (!def) return;
  if (!force && S.gd?.[k]) return;
  let i = 0; const n = def.cards.length;
  const el = document.createElement("div"); el.id = "guideOv"; el.className = "guideOv";
  const done = () => { S.gd = { ...(S.gd || {}), [k]: 1 }; save(); el.classList.add("out"); setTimeout(() => el.remove(), 250); };
  const paint = () => { const c = def.cards[i];
    el.innerHTML = `<div class="guBox" role="dialog" aria-label="${def.t}"><div class="guHead"><b>${def.t}</b>${n > 1 ? `<span>${i + 1} / ${n}</span>` : ""}</div>
      <div class="guArt">${c.a()}</div><h4>${c.h}</h4><div class="guP">${c.p}</div>
      ${n > 1 ? `<div class="guDots">${def.cards.map((_, j) => `<i class="${j === i ? "on" : ""}"></i>`).join("")}</div>` : ""}
      <div class="mrow">${i < n - 1 ? `<button class="ghost" id="gdSkip">건너뛰기</button><button class="go" id="gdNext">다음 ▶</button>` : `${i > 0 ? `<button class="ghost" id="gdPrev">◀ 이전</button>` : ""}<button class="go" id="gdOk">알겠어요!</button>`}</div>
      <small class="guFoot">❓ 버튼을 누르면 언제든 다시 볼 수 있어요</small></div>`;
    el.querySelectorAll("svg").forEach(v => v.style.width = "100%");
    if ($("gdSkip")) $("gdSkip").onclick = done; if ($("gdOk")) $("gdOk").onclick = done;
    if ($("gdNext")) $("gdNext").onclick = () => { i++; paint(); }; if ($("gdPrev")) $("gdPrev").onclick = () => { i--; paint(); };
  };
  document.body.appendChild(el); paint();
}
const guideOnce = (k, any) => setTimeout(() => { if (any || !$("modal").hidden) showGuide(k); }, 260);
document.addEventListener("click", e => { const b = e.target.closest("[data-gd]"); if (b) { e.preventDefault(); showGuide(b.dataset.gd, true); } });
const gdBtn = k => `<button class="ghost gdQ" data-gd="${k}" title="하는 법" aria-label="하는 법 보기">❓</button>`;

/* =========================================================
   v55-2 💰 코인·씨앗 내역 (최근 14일 · 어디서 벌고 어디에 썼는지)
   ========================================================= */
const LEDGER_SRC = { ...SEED_SRC, dex: "🥇 도감 단계", job: "💼 알바", tut: "🐣 새내기 미션", bank: "🏦 은행", coin: "🔄 코인으로 바꾸기", exchange: "🔄 씨앗 → 코인", story: "📖 주민 이야기",
  tank: "🐠 수족관", cup: "🏆 낚시 대회", sell: "💰 물고기·고물 팔기", weekshop: "🛍 주간 한정 상점", color: "🎨 가구 색", season: "🎫 시즌 패스", back: "💝 복귀 선물",
  bug: "🦋 곤충 채집", bugsell: "🦋 곤충 팔기", dev: "🛠 운영자", etc: "기타" };
let ldgTab = "seed", ldgDays = 7;
function ledgerHTML() {
  const src = ldgTab === "coin" ? S.cst : S.sst, keys = [];
  for (let i = ldgDays - 1; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); keys.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`); }
  const E = {}, P = {}, day = keys.map(k => { const x = src?.[k] || {}; let e = 0, sp = 0;
    for (const [a, n] of Object.entries(x.e || {})) { E[a] = (E[a] || 0) + n; e += n; }
    for (const [a, n] of Object.entries(x.s || {})) { P[a] = (P[a] || 0) + n; sp += n; }
    return { k, e, sp }; });
  const tE = day.reduce((a, d) => a + d.e, 0), tP = day.reduce((a, d) => a + d.sp, 0), ico = ldgTab === "coin" ? "🪙" : "🌻";
  if (!tE && !tP) return `<div class="ldgEmpty">${emptyArt(ldgTab === "coin" ? "아직 코인 기록이 없어요 · 오늘부터 차곡차곡 쌓여요" : "이 기간엔 씨앗 기록이 없어요")}</div>`;
  const mx = Math.max(1, ...day.map(d => Math.max(d.e, d.sp)));
  const bars = (o, tot, cls) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<li><span>${LEDGER_SRC[k] || k}</span><i class="${cls}" style="width:${Math.max(3, n / tot * 100)}%"></i><b>${n.toLocaleString()}</b></li>`).join("");
  const wd = ["일", "월", "화", "수", "목", "금", "토"];
  return `<div class="ldgSum"><div><small>번 ${ico}</small><b class="up">+${tE.toLocaleString()}</b></div><div><small>쓴 ${ico}</small><b class="dn">-${tP.toLocaleString()}</b></div><div><small>합계</small><b class="${tE - tP >= 0 ? "up" : "dn"}">${tE - tP >= 0 ? "+" : "-"}${Math.abs(tE - tP).toLocaleString()}</b></div></div>
    ${ldgDays > 1 ? `<div class="ldgChart">${day.map(d => { const dt = new Date(+d.k.slice(0, 4), +d.k.slice(4, 6) - 1, +d.k.slice(6)); return `<div class="ldgDay" title="${+d.k.slice(4, 6)}/${+d.k.slice(6)} · +${d.e} / -${d.sp}"><div class="ldgBars"><i class="e" style="height:${d.e / mx * 100}%"></i><i class="s" style="height:${d.sp / mx * 100}%"></i></div><small>${ldgDays > 7 ? dt.getDate() : wd[dt.getDay()]}</small></div>`; }).join("")}</div><p class="ldgKey"><i class="e"></i>번 것 <i class="s"></i>쓴 것</p>` : ""}
    <div class="sstCols"><div><h4>💰 어디서 벌었나</h4><ul class="sstBars">${bars(E, tE || 1, "e") || "<li><span>없음</span></li>"}</ul></div><div><h4>🛍 어디에 썼나</h4><ul class="sstBars">${bars(P, tP || 1, "s") || "<li><span>없음</span></li>"}</ul></div></div>`;
}
function openLedger(tab) {
  if (!S) return; if (tab) ldgTab = tab;
  openModal("💰 코인 · 씨앗 내역", `<div class="seg ldgSeg" id="ldgTab"><button data-v="seed" aria-pressed="${ldgTab === "seed"}">🌻 씨앗 ${Math.floor(S.seeds).toLocaleString()}</button><button data-v="coin" aria-pressed="${ldgTab === "coin"}">🪙 코인 ${(S.coins || 0).toLocaleString()}</button></div>
    <div class="tabs dbTabs" id="ldgDays">${[1, 7, 14].map(n => `<button data-d="${n}" aria-selected="${n === ldgDays}">${n === 1 ? "오늘" : `최근 ${n}일`}</button>`).join("")}</div>
    <div id="ldgBox">${ledgerHTML()}</div><p class="mnote">최근 14일까지 보여요 · 코인 기록은 v55-2 업데이트부터 쌓여요</p>`);
  $("ldgTab").onclick = e => { const b = e.target.closest("[data-v]"); if (!b) return; ldgTab = b.dataset.v; openLedger(); };
  $("ldgDays").onclick = e => { const b = e.target.closest("[data-d]"); if (!b) return; ldgDays = +b.dataset.d; openLedger(); };
}
$("coinChip")?.addEventListener("click", () => openLedger("coin"));
$("seeds")?.addEventListener("click", () => openLedger("seed"));

/* =========================================================
   v55-2 🦋 곤충 채집 · 곤충 도감 (18종 · 낮/밤 · 계절 · 하루 5번)
   ========================================================= */
const BUG_SIL = { a: "#d6ccc2", b: "#d6ccc2", k: "#c2b6aa", w: "#e2dad2", y: "#d6ccc2", g: "#d6ccc2", o: "#b3a79b" };
const bugArt = (shape, pal, sil) => art(15, 15, ({ R, E, P }) => {
  const mid = 7.5;
  if (shape === "fly") {                                   // 나비 · 나방
    E(mid - 4, 5, 3.4, 3.4, "a"); E(mid + 4, 5, 3.4, 3.4, "a"); E(mid - 3.4, 10, 2.6, 2.6, "b"); E(mid + 3.4, 10, 2.6, 2.6, "b");
    E(3, 4.5, 1.2, 1.2, "y"); E(12, 4.5, 1.2, 1.2, "y"); R(7, 3, 7, 12, "k"); P(6, 2, "k"); P(5, 1, "k"); P(8, 2, "k"); P(9, 1, "k");
  }
  if (shape === "beetle" || shape === "lady" || shape === "rhino" || shape === "stag" || shape === "gold") {
    R(1, 8, 2, 8, "k"); R(12, 8, 13, 8, "k"); R(1, 11, 2, 11, "k"); R(12, 11, 13, 11, "k"); R(2, 5, 3, 5, "k"); R(11, 5, 12, 5, "k");
    E(mid, 9, 5, 5.2, "a"); E(mid, 3.6, 2.4, 1.8, "k"); R(7, 5, 7, 14, "k");
    if (shape === "lady") { E(5, 8, 1, 1, "k"); E(10, 8, 1, 1, "k"); E(5, 12, 1, 1, "k"); E(10, 12, 1, 1, "k"); }
    if (shape === "rhino") { R(7, 0, 7, 2, "k"); P(6, 0, "k"); P(8, 1, "k"); }
    if (shape === "stag") { R(5, 0, 5, 2, "k"); R(9, 0, 9, 2, "k"); P(6, 0, "k"); P(8, 0, "k"); }
    if (shape === "gold") { P(4, 7, "y"); P(10, 11, "y"); }
    P(4, 6, "w"); P(5, 6, "w"); P(4, 7, "w");
  }
  if (shape === "firefly") { E(mid, 6.5, 2.8, 4, "a"); E(mid, 2.5, 1.8, 1.4, "k"); E(mid, 11.8, 2.6, 2.2, "y"); E(mid, 11.8, 1.2, 1, "w"); R(7, 4, 7, 10, "k"); }
  if (shape === "bee") { E(4, 5, 2.6, 2, "w"); E(11, 5, 2.6, 2, "w"); E(mid, 9, 3.6, 4.6, "y"); R(4, 8, 10, 8, "k"); R(4, 11, 10, 11, "k"); E(mid, 3.6, 2, 1.6, "k"); P(7, 14, "k"); }
  if (shape === "ant") { R(4, 6, 10, 6, "k"); R(4, 9, 10, 9, "k"); R(5, 12, 9, 12, "k"); E(mid, 2.8, 1.8, 1.6, "a"); E(mid, 6.5, 1.4, 1.6, "a"); E(mid, 11, 2.6, 3, "a"); P(6, 0, "k"); P(8, 0, "k"); }
  if (shape === "hopper" || shape === "mantis") {
    E(6.5, 8.5, 6, shape === "mantis" ? 1.3 : 2, "a"); E(13, 6.8, 1.6, 1.8, "a"); P(13, 6, "k"); R(2, 6, 8, 6, "b"); R(8, 7, 9, 11, "b"); R(9, 12, 11, 12, "b");
    if (shape === "mantis") { R(11, 9, 11, 12, "b"); P(12, 12, "b"); P(12, 9, "b"); R(12, 3, 12, 5, "a"); }
    else { P(14, 5, "k"); P(14, 4, "k"); }
  }
  if (shape === "pill") { E(mid, 8.5, 5.6, 4.2, "a"); R(3, 6, 12, 6, "b"); R(2, 8, 13, 8, "b"); R(3, 10, 12, 10, "b"); P(4, 5, "w"); P(5, 5, "w"); }
  if (shape === "snail") { R(1, 11, 13, 12, "a"); E(12.5, 9.5, 1.6, 1.8, "a"); R(12, 5, 12, 8, "a"); P(12, 4, "k"); E(6, 7.5, 4.2, 4.2, "b"); E(6, 7.5, 2.4, 2.4, "y"); E(6, 7.5, 1, 1, "b"); }
  if (shape === "drag") { E(3.6, 4.6, 3.6, 1.9, "w"); E(11.4, 4.6, 3.6, 1.9, "w"); E(3.9, 8.2, 3.2, 1.7, "w"); E(11.1, 8.2, 3.2, 1.7, "w"); R(7, 3, 7, 14, "a"); E(mid, 2.2, 1.9, 1.5, "a"); P(6, 1, "k"); P(8, 1, "k"); }
  if (shape === "cicada") { E(4.6, 9, 2.4, 5, "w"); E(10.4, 9, 2.4, 5, "w"); E(mid, 8, 2.6, 5, "a"); R(5, 2, 9, 4, "a"); P(5, 3, "k"); P(9, 3, "k"); }
  if (shape === "snow") { E(mid, 8, 5, 4.6, "w"); E(5, 6, 1.2, 1.2, "b"); E(10, 9, 1.2, 1.2, "b"); E(6.5, 11, 1, 1, "b"); P(6, 7, "k"); P(9, 7, "k"); R(7, 9, 8, 9, "a"); }
}, sil ? BUG_SIL : { o: "#3a2a30", k: "#3a2a30", w: "#ffffff", ...pal });
const BUGS = {
  cabbage:  { n: "배추흰나비",   r: "흔함", s: "fly",     p: { a: "#fbfbf4", b: "#f1f0e2", y: "#3a3a3a" }, t: "day",   d: "꽃밭을 팔랑팔랑" },
  lady:     { n: "무당벌레",     r: "흔함", s: "lady",    p: { a: "#ef4f45" },                         t: "any",   d: "점이 일곱 개!" },
  bee:      { n: "꿀벌",         r: "흔함", s: "bee",     p: { y: "#ffcf3f" },                         t: "day",   d: "윙윙 꿀 모으는 중" },
  ant:      { n: "개미",         r: "흔함", s: "ant",     p: { a: "#5a3a2c" },                         t: "any",   d: "영차영차 줄 서서" },
  hopper:   { n: "메뚜기",       r: "흔함", s: "hopper",  p: { a: "#8fcf5a", b: "#5f9a3a" },           t: "day",   d: "폴짝! 높이뛰기 선수" },
  pill:     { n: "공벌레",       r: "흔함", s: "pill",    p: { a: "#8a8f9a", b: "#646a75" },           t: "any",   d: "건드리면 동그랗게" },
  snail:    { n: "달팽이",       r: "흔함", s: "snail",   p: { a: "#d9c3a8", b: "#c08a5a", y: "#e9b98a" }, t: "any", d: "비 오는 날 좋아해" },
  swallow:  { n: "호랑나비",     r: "희귀", s: "fly",     p: { a: "#ffd23f", b: "#2f2a33", y: "#3b8fe0" }, t: "day",  d: "노랑·검정 줄무늬 날개" },
  rhino:    { n: "장수풍뎅이",   r: "희귀", s: "rhino",   p: { a: "#7a4a2a" },                         t: "night", d: "뿔이 멋진 힘센 친구" },
  stag:     { n: "사슴벌레",     r: "희귀", s: "stag",    p: { a: "#4a3328" },                         t: "night", d: "집게 턱이 사슴뿔 같아" },
  dragon:   { n: "고추잠자리",   r: "희귀", s: "drag",    p: { a: "#e8503a", w: "#e6f6ff" },                         t: "day",   m: [9, 10, 11], d: "가을 하늘 빨간 잠자리" },
  cicada:   { n: "매미",         r: "희귀", s: "cicada",  p: { a: "#6a5a3a", w: "#eef6f2" },                         t: "day",   m: [7, 8], d: "맴맴~ 여름 노래" },
  mantis:   { n: "사마귀",       r: "희귀", s: "mantis",  p: { a: "#7cc65a", b: "#5a9a3e" },           t: "day",   m: [8, 9, 10], d: "앞발을 척! 기도하는 자세" },
  firefly:  { n: "반딧불이",     r: "희귀", s: "firefly", p: { a: "#4a3a3a", y: "#e9ff6a" },           t: "night", m: [6, 7, 8], d: "여름밤 반짝반짝" },
  moth:     { n: "달빛 나방",    r: "희귀", s: "fly",     p: { a: "#c9b9d9", b: "#a99bbd", y: "#f6f0ff" }, t: "night", d: "불빛 따라 사뿐" },
  rainbow:  { n: "무지개 나비",  r: "전설", s: "fly",     p: { a: "#7cc6f0", b: "#ff9fb2", y: "#ffe27a" }, t: "day",  d: "비 갠 뒤에만 보인대" },
  golden:   { n: "황금 풍뎅이",  r: "전설", s: "gold",    p: { a: "#ffcf3f", y: "#fff3a8", k: "#8a6a1a" }, t: "any",  d: "반짝반짝 행운의 상징" },
  snowbug:  { n: "눈꽃 벌레",    r: "전설", s: "snow",    p: { w: "#f4fbff", b: "#bfe3ff", a: "#ff9fb2" }, t: "any",  m: [12, 1, 2], d: "겨울에만 나타나는 솜뭉치" },
};
const BUG_W = { "흔함": 70, "희귀": 25, "전설": 5 }, BUG_CATCH = { "흔함": 1, "희귀": .8, "전설": .5 }, BUG_SEED = { "흔함": 5, "희귀": 15, "전설": 40 }, BUG_NEW = { "흔함": 5, "희귀": 15, "전설": 40 };
const BUG_DAY = 5, BUG_EN = 10, BUG_SPAWN = 5;
/* v56-23 🌳 꽃나비 숲 그림 (픽셀 나무 줄 · 꽃밭 · 풀 · 구름 / 밤엔 별 · 달 · 반딧불) — 채집 화면과 첫 화면이 같이 씀 */
const bfLayers = night => `<i class="bfSun"></i>${night ? `<i class="bfStars"></i>` : `<i class="bfCloud c1"></i><i class="bfCloud c2"></i><i class="bfCloud c3"></i>`}<i class="bfTrees back"></i><i class="bfTrees"></i><i class="bfGround"></i><i class="bfTufts"></i>${night ? [12, 30, 52, 70, 86].map((x, i) => `<i class="bfFire" style="left:${x}%;top:${46 + (i % 3) * 14}%;animation-delay:${i * .5}s"></i>`).join("") : ""}`;
const BUG_GROUND = new Set(["ant", "pill", "snail", "lady", "hopper", "rhino", "stag", "mantis", "gold"]);   // v56-21 풀밭에서만 다니는 곤충 (그림 모양 s 기준)
const BUG_MS = [[6, { coins: 30 }], [12, { coins: 60, badges: 1 }], [18, { coins: 150, badges: 3 }]];
const bugNight = () => { const h = new Date().getHours(); return h >= 19 || h < 6; };
const bugOk = (b, night = bugNight(), mon = new Date().getMonth() + 1) => (b.t === "any" || (b.t === "night") === night) && (!b.m || b.m.includes(mon));
const bugLeft = () => Math.max(0, BUG_DAY - (S.bugD?.d === dayKey() ? S.bugD.n : 0));
const bugIco = k => bugArt(BUGS[k].s, BUGS[k].p);
function bugPick() {
  const w = b => BUG_W[b.r] * (thOn("bug") && b.r !== "흔함" ? 2 : 1);   // v57-9 🦋 곤충 데이: 희귀·전설 2배
  const pool = Object.entries(BUGS).filter(([, b]) => bugOk(b)); let t = pool.reduce((a, [, b]) => a + w(b), 0) * Math.random();
  for (const [k, b] of pool) { t -= w(b); if (t <= 0) return k; } return pool[0][0];
}
let forestUntil = 0;                                       // v55-4: 🦋 꽃나비 숲에 버스 타고 온 뒤 30분 동안 채집 가능
const inForest = () => Date.now() < forestUntil;
function openBugs() {
  if (!S) return;
  if (!inForest()) {
    openModal("🦋 곤충 채집", `<div class="bugIntro"><div class="bugScene bugField bsSmall">${bfLayers(false)}${["cabbage", "bee", "lady"].map((k, i) => `<span class="bsBug${BUG_GROUND.has(BUGS[k].s) ? " gr" : ""}" style="left:${[16, 44, 70][i]}%;${BUG_GROUND.has(BUGS[k].s) ? "bottom:10%" : `top:${[16, 26, 12][i]}%`};animation-delay:${i * .45}s">${bugIco(k)}</span>`).join("")}</div>
      <p>곤충은 <b>🦋 꽃나비 숲</b>에 살아요!<br>🏙 도시 → 🚏 버스 정류장 → 🦋 꽃나비 숲으로 가요 (왕복 🌻${BUS_FARE})</p>
      <div class="mrow"><button class="ghost" id="bugDex">📖 곤충 도감</button><button class="go big" id="bugBus">🚏 버스 타러 가기</button></div></div>`);
    $("bugDex").onclick = () => openBugDex(); $("bugBus").onclick = () => openBus();
    return;
  }
  const night = bugNight(), got = Object.keys(S.bugs || {}).length;
  const can = Object.keys(BUGS).filter(k => bugOk(BUGS[k], night)), have = S.bugs || {}, left = bugLeft();
  const pick = (night ? ["moth", "firefly", "rhino"] : ["cabbage", "bee", "lady"]);
  openModal("🦋 곤충 채집", `<div class="bugIntro mFullPage">
    <div class="fillMe bugScene bugField ${night ? "night" : ""}">${bfLayers(night)}
      ${pick.map((k, i) => `<span class="bsBug${BUG_GROUND.has(BUGS[k].s) ? " gr" : ""}" style="left:${[16, 44, 70][i]}%;${BUG_GROUND.has(BUGS[k].s) ? "bottom:12%" : `top:${[18, 30, 14][i]}%`};animation-delay:${i * .45}s">${bugIco(k)}</span>`).join("")}
      <span class="bsTag">🦋 꽃나비 숲 <b>${mmss(forestUntil - Date.now())}</b> 남음</span><span class="bsTag r">${night ? "🌙 밤" : "☀️ 낮"}</span>
    </div>
    ${thTag("bug")}<div class="bsStats"><span><small>오늘 채집</small><b>${left}번</b></span><span><small>한 번에</small><b>${BUG_SPAWN}마리</b></span><span><small>기운</small><b>⚡ ${BUG_EN}</b></span></div>
    <div class="bsNow"><p>지금 만날 수 있는 곤충 <b>${can.length}종</b> <small>${night ? "밤에만 나오는 친구도 있어요" : "나비 · 벌이 많은 시간"}</small></p>
      <div class="bsNowList">${can.map(k => `<span class="${have[k] ? "" : "no"} r-${({ "흔함": "c", "희귀": "r", "전설": "l" })[BUGS[k].r]}" title="${have[k] ? BUGS[k].n : "???"}">${bugIco(k)}</span>`).join("")}</div></div>
    <div class="bugCupLine">${bugCupKey() ? `🏆 곤충 채집 대회 중 · 내 점수 <b>${bugCupPt(bugCupKey())}점</b>` : "🏆 곤충 채집 대회는 평일(월~금)에 열려요"} <button class="ghost mini" id="bugCupBtn">대회 보기</button></div>
    <button class="go big bsGo${left && !S.sleeping ? "" : " soft"}" id="bugGo">${S.sleeping ? "💤 자는 중" : left ? "🥅 채집하러 가기" : "오늘은 끝! 내일 또 와요"}</button>
    <div class="bsSub"><button class="ghost" id="bugDex">📖 도감 ${got}/${Object.keys(BUGS).length}</button><button class="ghost" id="bugBagBtn">🫙 가방 ${Object.values(S.bugBag || {}).reduce((a, b) => a + b, 0)}</button>${gdBtn("bug")}</div>
    <p class="mnote bsTip">톡! 눌러서 잡아요 · 희귀·전설은 도망갈 수도 있어요 · 처음 잡은 곤충은 🪙 보너스</p></div>`);
  $("bugDex").onclick = () => openBugDex(); $("bugBagBtn").onclick = () => openBugBag(); $("bugCupBtn").onclick = () => openBugCup();
  $("bugGo").onclick = () => S.sleeping ? toast("💤 자는 중이에요 · 깨운 다음에 가요") : bugLeft() ? bugStart() : bugNoMore();
  guideOnce("bug");
}
function bugStart() {
  if (!bugLeft() || S.sleeping) return;
  if (!inForest()) return openBugs();
  if (S.energy < BUG_EN) { toast(`⚡ 기운이 부족해요 (${BUG_EN} 필요)`); return; }
  S.energy = clamp(S.energy - BUG_EN); S.bugD = { d: dayKey(), n: (S.bugD?.d === dayKey() ? S.bugD.n : 0) + 1 }; save();
  const night = bugNight(), caught = [];
  openModal("🦋 곤충 채집", `<div class="bugTop"><span id="bugCnt">🦋 0 / ${BUG_SPAWN}</span><span id="bugMsg">곤충이 나타나면 톡!</span></div><div class="bugField ${night ? "night" : ""}" id="bugField">${bfLayers(night)}<i class="bugLife"><b id="bugLifeB"></b></i></div>
    <div class="bugTray" id="bugTray">${[...Array(BUG_SPAWN)].map((_, i) => `<span class="bt" data-bt="${i}"><em>${i + 1}</em></span>`).join("")}</div>
    <p class="bugHint">${night ? "🌙 밤엔 반딧불이 · 나방 · 장수풍뎅이가 나와요" : "🌼 하늘엔 나비 · 벌 · 잠자리, 풀밭엔 달팽이 · 개미 · 무당벌레"}</p>`);
  const slot = (i, cls, html) => { const e = document.querySelector(`#bugTray [data-bt="${i}"]`); if (e) { e.className = "bt " + cls; e.innerHTML = html; } };   // v56-24 잡은 곤충 칸
  const field = $("bugField"); let n = 0, alive = null, raf = 0, done = false;
  const fitField = () => { const f = $("bugField"), b = $("mBody"); if (!f || !b || innerWidth > 700) return;   // v56-20 폰: 숲이 남은 화면을 꽉 채우게
    f.style.height = ""; const cs = getComputedStyle(b), used = b.lastElementChild.getBoundingClientRect().bottom - b.getBoundingClientRect().top + parseFloat(cs.paddingBottom), room = b.clientHeight - (used - f.offsetHeight) - 4; f.style.height = Math.max(260, Math.min(820, room)) + "px"; };
  fitField(); setTimeout(fitField, 60);
  const W = () => field.clientWidth, H = () => field.clientHeight;
  const bugZone = gr => gr ? [H() * .5 - 4, H() - 54] : [10, H() * .52 - 40];   // v56-24 풀밭은 50%부터 (숲 그림과 맞춤)
  const spawn = () => {
    if (done) return; if (n >= BUG_SPAWN) return finish();
    n++; const k = bugPick(), b = BUGS[k], el = document.createElement("button");
    el.className = "bugMob r-" + ({ "흔함": "c", "희귀": "r", "전설": "l" })[b.r]; el.innerHTML = bugIco(k); field.appendChild(el);
    const sp = b.r === "전설" ? 2.6 : b.r === "희귀" ? 1.9 : 1.3;
    // v56-21: 기어 다니는 곤충(달팽이·개미·풍뎅이…)은 풀밭에서만, 날아다니는 곤충만 하늘로
    const gr = BUG_GROUND.has(b.s), slow = b.s === "snail" ? .35 : b.s === "pill" ? .6 : 1, [y0, y1] = bugZone(gr);
    const m = { k, el, gr, slow, x: Math.random() * (W() - 50), y: y0 + Math.random() * Math.max(1, y1 - y0), vx: (Math.random() < .5 ? -1 : 1) * (gr ? .5 + Math.random() * .6 : .4 + Math.random()) * sp * slow, vy: gr ? 0 : (Math.random() - .5) * sp * 2, jy: 0, jv: 0, t0: Date.now(), life: b.r === "전설" ? 4200 : 5600 };
    alive = m; $("bugCnt").textContent = `🦋 ${caught.length} / ${BUG_SPAWN}`; slot(n - 1, "now", "<em>?</em>");
    el.onclick = ev => { ev.stopPropagation(); tryCatch(m); };
  };
  const leave = (m, msg) => { slot(n - 1, "miss", "<em>💨</em>"); m.el.classList.add("flee"); setTimeout(() => m.el.remove(), 500); alive = null; $("bugMsg").textContent = msg; setTimeout(spawn, 700); };
  const tryCatch = m => {
    if (alive !== m) return;
    const b = BUGS[m.k], net = document.createElement("i"); net.className = "bugNet"; net.style.left = m.x + "px"; net.style.top = m.y + "px"; field.appendChild(net); setTimeout(() => net.remove(), 600);
    feel("tap");
    if (Math.random() <= BUG_CATCH[b.r]) {
      caught.push(m.k); slot(n - 1, "got r-" + ({ "흔함": "c", "희귀": "r", "전설": "l" })[b.r], bugIco(m.k)); m.el.classList.add("got"); alive = null; setTimeout(() => m.el.remove(), 600);
      $("bugMsg").textContent = `${b.r === "흔함" ? "잡았다!" : b.r === "희귀" ? "✨ 희귀한" : "🌈 전설의"} ${b.n}!`; feel(b.r === "흔함" ? "pop" : "fish");
      $("bugCnt").textContent = `🦋 ${caught.length} / ${BUG_SPAWN}`; setTimeout(spawn, 800);
    } else leave(m, `앗! ${b.n}(이)가 도망갔어요 💨`);
  };
  field.onclick = e => { const r = field.getBoundingClientRect(), net = document.createElement("i"); net.className = "bugNet miss"; net.style.left = (e.clientX - r.left - 22) + "px"; net.style.top = (e.clientY - r.top - 22) + "px"; field.appendChild(net); setTimeout(() => net.remove(), 500); };
  const loop = () => {
    if (done || !$("bugField")) { done = true; return; }
    const m = alive;
    if (m) {
      const lim = (BUGS[m.k].r === "전설" ? 3.2 : 2.4) * m.slow, [y0, y1] = bugZone(m.gr);
      if (m.gr) {                                       // 풀밭: 옆으로 기어가다 가끔 방향만 조금씩 (위아래는 살짝)
        if (Math.random() < .02) m.vx = (m.vx < 0 ? -1 : 1) * Math.max(.3 * m.slow, Math.min(lim, Math.abs(m.vx) + (Math.random() - .5) * .8));
        if (Math.random() < .006) m.vx *= -1;
        m.vy += (Math.random() - .5) * .08; m.vy = Math.max(-.35, Math.min(.35, m.vy)) * m.slow;
        if (BUGS[m.k].s === "hopper" && !m.jv && !m.jy && Math.random() < .018) { m.jv = -5.5; m.vx = (m.vx < 0 ? -1 : 1) * 2.6; }   // 메뚜기는 폴짝!
        if (m.jv || m.jy) { m.jy += m.jv; m.jv += .38; if (m.jy >= 0) { m.jy = 0; m.jv = 0; m.vx *= .45; } }
      } else if (Math.random() < .03) { m.vx += (Math.random() - .5) * 1.6; m.vy += (Math.random() - .5) * 1.6; }
      m.vx = Math.max(-lim * (m.jv ? 1.4 : 1), Math.min(lim * (m.jv ? 1.4 : 1), m.vx)); m.vy = Math.max(-lim, Math.min(lim, m.vy));
      m.x += m.vx; m.y += m.vy;
      if (m.x < 0 || m.x > W() - 48) { m.vx *= -1; m.x = Math.max(0, Math.min(W() - 48, m.x)); }
      if (m.y < y0 || m.y > y1) { m.vy *= -1; m.y = Math.max(y0, Math.min(y1, m.y)); }
      m.el.style.transform = `translate(${m.x}px,${m.y + m.jy}px) scaleX(${m.vx < 0 ? -1 : 1})`;
      const lb = $("bugLifeB"); if (lb) lb.style.width = Math.max(0, 100 - (Date.now() - m.t0) / m.life * 100) + "%";
      if (Date.now() - m.t0 > m.life) leave(m, `${BUGS[m.k].n}(이)가 날아갔어요 🍃`);
    }
    raf = requestAnimationFrame(loop);
  };
  const finish = () => {
    done = true; cancelAnimationFrame(raf);
    S.bugs = S.bugs || {}; let seeds = 0, coins = 0; const fresh = [];
    let cupPt = 0; const bag = bugBag();
    for (const k of caught) { const b = BUGS[k], nw = !S.bugs[k]; if (nw) { fresh.push(k); coins += BUG_NEW[b.r]; } const bb = S.bugs[k] || 0; S.bugs[k] = bb + 1; dexUp("bug", b.n, bb, bb + 1); bag[k] = (bag[k] || 0) + 1; seeds += BUG_SEED[b.r]; cupPt += bugCupAdd(k, nw); try { opcHit("bug", b.r); } catch (e) { } }
    if (seeds) addSeeds(seeds, "bug"); if (coins) addCoins(coins, "bug"); try { checkDex(); } catch (e) { }   // v58-53: 🌸 계절 도감 (곤충 포함)
    if (caught.length) { tut("bug", caught.length); gain(careXp(4 + caught.length)); addLog(`🦋 곤충 채집: ${caught.map(k => BUGS[k].n).join(", ")}${fresh.length ? ` · 새 곤충 ${fresh.length}종!` : ""}`); }
    save(true); render();
    openModal("🦋 채집 끝!", `${caught.length ? `<div class="bugRes">${caught.map(k => `<div class="${fresh.includes(k) ? "new" : ""}"><span>${bugIco(k)}</span><b>${BUGS[k].n}</b><small>${BUGS[k].r}${fresh.includes(k) ? " · NEW!" : ""}</small></div>`).join("")}</div>
      <p class="bugGain">🌻 +${seeds}${coins ? ` · 🪙 +${coins} (새 곤충 보너스)` : ""}${cupPt ? ` · 🏆 대회 +${cupPt}점` : ""}</p><p class="mnote" style="text-align:center">잡은 곤충은 🫙 곤충 가방에 들어가요 (팔기 · 표본 액자)</p>` : emptyArt("이번엔 한 마리도 못 잡았어요… 다음엔 꼭!")}
      <div class="mrow"><button class="ghost" id="bugDex2">📖 곤충 도감</button><button class="ghost" id="bugBag2">🫙 가방</button><button class="go${bugLeft() ? "" : " soft"}" id="bugAgain">${bugLeft() ? `🥅 한 번 더 (${bugLeft()}번 남음)` : "🌙 오늘 채집 끝"}</button></div>`);
    $("bugDex2").onclick = () => openBugDex(); $("bugBag2").onclick = () => openBugBag(); $("bugAgain").onclick = () => bugLeft() ? openBugs() : bugNoMore();
  };
  setTimeout(spawn, 500); raf = requestAnimationFrame(loop);
}
function paintDayBar() {                                 // v57-9 메인 위 "오늘은 ○○ 데이" 띠
  const g = $("game"); if (!g || !S) return;
  let b = $("dayBar"); if (!b) { b = document.createElement("button"); b.id = "dayBar"; b.className = "dayBar"; g.prepend(b); b.onclick = openDayTh; }
  const t = DAY_TH[dayThI()];
  b.innerHTML = `<span class="dbI">${t.i}</span><span class="dbT"><b>오늘은 ${t.n}</b><small>${t.d}</small></span><span class="dbM">이번 주 ›</span>`;
}
function openDayTh() {
  const di = dayThI(), names = ["일", "월", "화", "수", "목", "금", "토"];
  openModal("📅 요일마다 특별한 날", `<p class="dthHd">요일마다 바뀌는 보너스 · 매주 다시 와요</p>
    <ul class="dthList">${[1, 2, 3, 4, 5, 6, 0].map(i => { const t = DAY_TH[i]; return `<li class="${i === di ? "on" : ""}"><em>${names[i]}</em><span class="dI">${t.i}</span><span><b>${t.n}</b><small>${t.d}</small></span>${i === di ? `<i>오늘</i>` : i === (di + 1) % 7 ? `<i class="nx">내일</i>` : ""}</li>`; }).join("")}</ul>`);
  requestAnimationFrame(() => fitFill(".dthList li", 7, 22));   // v59-5: 폰은 아래 여백만큼 칸 키우기
}
setInterval(() => { try { paintDayBar(); } catch (e) { } }, 60000);
/* v57-9 🏷 칭호: 기록을 모으면 열리고, 하나를 골라 달면 이름 옆 · 광장 · 랭킹에 보여요 */
const TITLES = {
  rookie:  { i: "🐣", n: "새내기 졸업생",  h: "새내기 7일 미션 졸업", ok: d => !!d.tut?.grad },
  keeper:  { i: "🐹", n: "햄찌 집사",      h: "Lv.10 달성", ok: d => lvl(d.exp || 0).l >= 10, p: d => [lvl(d.exp || 0).l, 10] },
  vet:     { i: "🌟", n: "베테랑 집사",    h: "Lv.30 달성", ok: d => lvl(d.exp || 0).l >= 30, p: d => [lvl(d.exp || 0).l, 30] },
  angler1: { i: "🎣", n: "초보 낚시꾼",    h: "물고기 5종 모으기", ok: d => tFish(d) >= 5, p: d => [tFish(d), 5] },
  angler2: { i: "🐟", n: "낚시 장인",      h: "물고기 20종 모으기", ok: d => tFish(d) >= 20, p: d => [tFish(d), 20] },
  legend:  { i: "🐉", n: "전설 낚시꾼",    h: "전설 물고기 낚기", ok: d => FISH.some(f => f.r === "전설" && d.fish?.[f.k]) },
  ice:     { i: "❄️", n: "얼음 낚시왕",    h: "겨울 물고기 전부 낚기", ok: d => { const w = FISH.filter(f => f.win); return w.length > 0 && w.every(f => d.fish?.[f.k]); }, p: d => [FISH.filter(f => f.win && d.fish?.[f.k]).length, FISH.filter(f => f.win).length] },
  bug1:    { i: "🦋", n: "곤충 친구",      h: "곤충 5종 모으기", ok: d => tBug(d) >= 5, p: d => [tBug(d), 5] },
  bug2:    { i: "🔬", n: "곤충 박사",      h: "곤충 도감 전부 채우기", ok: d => tBug(d) >= Object.keys(BUGS).length, p: d => [tBug(d), Object.keys(BUGS).length] },
  silver:  { i: "🥈", n: "반짝 수집가",    h: "은빛 도감 5개", ok: d => tTier(d, 1) >= 5, p: d => [tTier(d, 1), 5] },
  gold:    { i: "🥇", n: "금빛 수집가",    h: "금빛 도감 3개", ok: d => tTier(d, 2) >= 3, p: d => [tTier(d, 2), 3] },
  deco:    { i: "🏠", n: "꾸미기 장인",    h: "가구 20개 모으기", ok: d => (d.owned || []).length >= 20, p: d => [(d.owned || []).length, 20] },
  farmer:  { i: "🌻", n: "해바라기 농부",  h: "해바라기 10번 수확", ok: d => (d.harvN || 0) >= 10, p: d => [d.harvN || 0, 10] },
  worker:  { i: "💼", n: "성실한 알바생",  h: "알바 20번", ok: d => (d.jobs || 0) >= 20, p: d => [d.jobs || 0, 20] },
  social:  { i: "👫", n: "인싸 햄찌",      h: "친구 5명 사귀기", ok: d => (d.friends || []).length >= 5, p: d => [(d.friends || []).length, 5] },
  wish:    { i: "🎄", n: "소원 요정",      h: "광장 소원 트리에 소원 붙이기", ok: d => !!d.wishY },
  // v59-3 🏷 칭호 더
  master:  { i: "👑", n: "전설의 집사",    h: "Lv.50 달성", ok: d => lvl(d.exp || 0).l >= 50, p: d => [lvl(d.exp || 0).l, 50] },
  parent:  { i: "🐣", n: "두 아이 집사",   h: "둘째 데려오기", ok: d => !!d.pet2 },
  family:  { i: "🍼", n: "대가족",         h: "아기가 태어나기", ok: d => famKidsOf(d).length > 0 },
  book1:   { i: "📗", n: "도감 1권 완성",  h: "물고기 도감(1권) 전부 채우기", ok: d => (d.achieved || []).includes("물고기 도감 완성") },
  seasons: { i: "🌸", n: "사계절 수집가",  h: "계절 도감 전부 채우기", ok: d => (d.achieved || []).includes("계절 도감 완성") },
  champ:   { i: "🏆", n: "대회 챔피언",    h: "주말 낚시 대회 특별상 받기", ok: d => !!(d.cupSp && (d.cupSp.most || d.cupSp.leg)) || !!d.cupChamp },
  golden:  { i: "✨", n: "황금 손",        h: "'황금' 물고기 3종 낚기", ok: d => tGold(d) >= 3, p: d => [tGold(d), 3] },
  night:   { i: "🌙", n: "밤의 탐험가",    h: "장수풍뎅이 · 사슴벌레 · 달빛 나방 잡기", ok: d => ["rhino", "stag", "moth"].every(k => d.bugs?.[k]), p: d => [["rhino", "stag", "moth"].filter(k => d.bugs?.[k]).length, 3] },
  bait:    { i: "🪱", n: "미끼 장인",      h: "미끼 끼우고 30마리 낚기", ok: d => (d.baitN || 0) >= 30, p: d => [d.baitN || 0, 30] },
  chef:    { i: "🍳", n: "꼬마 요리사",    h: "가방 15칸 다 늘리기", ok: d => (d.invUp || 0) >= 8, p: d => [d.invUp || 0, 8] },
  fashion: { i: "🎀", n: "패셔니스타",     h: "옷 15개 모으기", ok: d => (d.accOwned || []).length >= 15, p: d => [(d.accOwned || []).length, 15] },
  rich:    { i: "💰", n: "씨앗 부자",      h: "씨앗 3000개 갖고 있기", ok: d => (d.seeds || 0) >= 3000 || !!d.tRich, p: d => [Math.min(3000, d.seeds || 0), 3000] },
  badge:   { i: "🏅", n: "뱃지 수집가",    h: "뱃지 30개 모으기", ok: d => (d.badges || 0) >= 30 || !!d.tBadge, p: d => [Math.min(30, d.badges || 0), 30] },
  harvest: { i: "🌾", n: "해바라기 명인",  h: "해바라기 50번 수확", ok: d => (d.harvN || 0) >= 50, p: d => [d.harvN || 0, 50] },
  attend:  { i: "📅", n: "개근상",         h: "한 달에 출석 도장 20번", ok: d => (d.cal?.d || []).length >= 20 || !!d.attend20, p: d => [(d.cal?.d || []).length, 20] }
};
const tGold = d => FISH.filter(f => f.n.startsWith("황금") && d.fish?.[f.k]).length;
const tFish = d => FISH.filter(f => f.r !== "꽝" && d.fish?.[f.k]).length;
const tBug = d => Object.keys(d.bugs || {}).filter(k => BUGS[k]).length;
const tTier = (d, t) => FISH.filter(f => f.r !== "꽝" && dexTier("fish", d.fish?.[f.k] || 0) >= t).length + Object.keys(BUGS).filter(k => dexTier("bug", d.bugs?.[k] || 0) >= t).length;
const titleChip = k => TITLES[k] ? `<span class="ttlChip">${TITLES[k].i} ${TITLES[k].n}</span> ` : "";
function paintMyTitle() {
  const h = $("hName"); if (!h || !S) return;
  let t = $("hTitle"); if (!t) { t = document.createElement("button"); t.id = "hTitle"; t.className = "hTitle"; h.before(t); t.onclick = openTitles; }
  const tt = TITLES[S.title];
  t.innerHTML = tt ? `${tt.i} ${tt.n}` : `🏷 칭호 달기`; t.classList.toggle("none", !tt);
}
function openTitles() {
  if (!S) return;
  const keys = Object.keys(TITLES), got = keys.filter(k => TITLES[k].ok(S));
  openModal("🏷 칭호", `<p class="mnote">기록을 모으면 칭호가 열려요 · 하나를 골라 달면 이름 위 · 광장 · 랭킹에 보여요 <b>(${got.length} / ${keys.length})</b></p>
    <div class="ttlGrid">${keys.map(k => { const t = TITLES[k], ok = t.ok(S), on = S.title === k, pr = !ok && t.p ? t.p(S) : null;
      return `<button class="ttlCard${ok ? "" : " lock"}${on ? " on" : ""}" data-tt="${k}" ${ok ? "" : "disabled"}><span class="tI">${ok ? t.i : "🔒"}</span><b>${t.n}</b><small>${t.h}</small>${pr ? `<span class="tPr"><i style="width:${Math.min(100, pr[0] / pr[1] * 100)}%"></i></span><small class="tPn">${Math.min(pr[0], pr[1])} / ${pr[1]}</small>` : ""}${on ? `<em>달고 있음</em>` : ""}</button>`; }).join("")}</div>
    ${S.title ? `<div class="mrow"><button class="ghost" id="ttOff">칭호 떼기</button></div>` : ""}`);
  $("mBody").querySelectorAll("[data-tt]").forEach(b => b.onclick = () => { const k = b.dataset.tt; if (!TITLES[k]?.ok(S)) return; S.title = S.title === k ? null : k; save(true); paintMyTitle(); toast(S.title ? `🏷 '${TITLES[k].n}' 칭호를 달았어요!` : "🏷 칭호를 뗐어요"); openTitles(); });
  if ($("ttOff")) $("ttOff").onclick = () => { S.title = null; save(true); paintMyTitle(); toast("🏷 칭호를 뗐어요"); openTitles(); };
}
function checkTitles() {                                // 새 칭호 열리면 한 번 알려주기
  if (!S) return;
  if ((S.cal?.d || []).length >= 20) S.attend20 = 1;   // v59-3: 이번 달에 한 번 채우면 칭호는 계속
  if (S.cupSp && (S.cupSp.most || S.cupSp.leg)) S.cupChamp = 1;
  if ((S.seeds || 0) >= 3000) S.tRich = 1; if ((S.badges || 0) >= 30) S.tBadge = 1;   // 쓰고 줄어도 칭호는 그대로
  const seen = new Set(S.ttlSeen || []), nw = Object.keys(TITLES).filter(k => !seen.has(k) && TITLES[k].ok(S));
  if (!nw.length) return;
  S.ttlSeen = [...seen, ...nw];
  if (seen.size || nw.length < 4) { const t = TITLES[nw[0]]; toast(`🏷 새 칭호 '${t.i} ${t.n}'이(가) 열렸어요! (메뉴 → 칭호)`); addLog(`🏷 새 칭호: ${t.i} ${t.n}`); }
  save();
}
setInterval(() => { try { checkTitles(); } catch (e) { } }, 20000);
function bugNoMore() {                                    // v57-3 🌙 채집 기회 다 썼을 때 안내 팝업 (창 위에 카드로)
  $("gsOv")?.remove();
  const cup = bugCupKey();
  $("mBody").insertAdjacentHTML("beforeend", `<div class="gsOv" id="gsOv"><div class="gsCard bnCard"><div class="gsIco">🌙</div><h4 class="gsTitle">오늘 채집은 끝났어요</h4>
    <p>하루 <b>${BUG_DAY}번</b>까지 채집할 수 있어요.<br>내일 아침이면 다시 ${BUG_DAY}번 열려요!</p>
    ${cup ? `<p class="bnCup">🏆 이번 대회 내 점수 <b>${bugCupPt(cup)}점</b></p>` : ""}
    <div class="mrow"><button class="ghost" id="bnBag">🫙 가방 보기</button><button class="go" id="bnOk">알겠어요</button></div></div></div>`);
  const shut = () => $("gsOv")?.remove();
  $("gsOv").onclick = e => { if (e.target.id === "gsOv") shut(); };
  $("bnOk").onclick = shut; $("bnBag").onclick = () => { shut(); openBugBag(); };
}
function openDexPick() {                                   // v55-3 📖 도감 모음
  const fishN = Object.keys(S.fish || {}).length, bugN = Object.keys(S.bugs || {}).length;
  openModal("📖 도감", `<div class="tbMenu dexPick"><button id="dpFish"><span>🐟</span>물고기 도감<small>${fishN}종</small></button><button id="dpBug"><span>🦋</span>곤충 도감<small>${bugN} / ${Object.keys(BUGS).length}종</small></button><button id="dpAch"><span>🏆</span>업적 도감<small>배지 · 한정템</small></button></div>`);
  const go = fn => () => { const parent = menuBack; fullLock = true; fn(); if (!$("modal").hidden) menuBack = () => { openDexPick(); menuBack = parent; }; };   // v57-10: 고른 도감에서 ‹·✕ → 도감 모음으로
  $("dpFish").onclick = go(() => fishAt(["dex"], "🐟 물고기 도감 (전체)", "dex", "all"));
  $("dpBug").onclick = go(openBugDex); $("dpAch").onclick = go(openAchBook);
}
function openBugDex() {
  if (!S) return;
  const have = S.bugs || {}, all = Object.keys(BUGS), got = all.filter(k => have[k]).length, ms = S.bugMs || [];
  const mon = new Date().getMonth() + 1;
  openModal("📖 곤충 도감", `<div class="bugDexTop"><b>${got} / ${all.length}종</b><div class="spBar"><i style="width:${got / all.length * 100}%"></i></div></div>
    <p class="dexNote">같은 곤충 <b>5마리 🥈 은빛</b> · <b>15마리 🥇 금빛</b> (🪙 +5 · +15)</p>
    <div class="bugMs">${BUG_MS.map(([n, rw]) => { const ok = got >= n, done = ms.includes(n); return `<button data-bm="${n}" class="${done ? "done" : ok ? "ok" : ""}" ${ok && !done ? "" : "disabled"}>${n}종 · ${rw.coins ? `🪙${rw.coins}` : ""}${rw.badges ? ` 🏅${rw.badges}` : ""}<small>${done ? "받음 ✓" : ok ? "받기!" : "모으는 중"}</small></button>`; }).join("")}</div>
    ${bookTabs("bug")}${(() => { const bc = k => { const b = BUGS[k], h = have[k]; const when = `${b.t === "day" ? "☀️ 낮" : b.t === "night" ? "🌙 밤" : "🕒 언제나"}${b.m ? ` · ${b.m.join("·")}월` : ""}`;
      const tr = h ? dexTier("bug", h) : 0;
      return `<div class="bugCard${h ? "" : " lock"} r-${({ "흔함": "c", "희귀": "r", "전설": "l" })[b.r]}${tr ? ` dt${tr}` : ""}">${tr ? `<i class="dMed">${dexMedal("bug", h)}</i>` : ""}<span class="bugArt">${h ? bugIco(k) : bugArt(b.s, b.p, true)}</span><b>${h ? b.n : "???"}</b><small>${b.r} · ${when}</small>${h ? `<em>${b.d} · ${h}마리</em><small class="dNx">${dexNext("bug", h)}</small>` : `<em>${bugOk(b) ? "지금 만날 수 있어요!" : b.m && !b.m.includes(mon) ? "제철이 아니에요" : "다른 시간대에 나와요"}</em>`}</div>`; }; const grid = L => `<div class="bugGrid">${L.map(bc).join("")}</div>`; return dexBook.bug === 1 ? grid(all.filter(k => bugBook(k) === 1)) : dexBook.bug === 2 ? book2HTML("bug", (() => { const L = all.filter(k => bugBook(k) === 2); return L.length ? grid(L) : ""; })()) : seasonHTML("bug", grid); })()}
    <div class="mrow"><button class="ghost" id="bugBag3">🫙 곤충 가방 · 표본 액자</button><button class="go" id="bugGo2">${inForest() ? "🥅 채집하러 가기" : "🦋 꽃나비 숲으로 가기"}</button></div>`);
  $("mBody").querySelectorAll("[data-bm]").forEach(b => b.onclick = () => { const n = +b.dataset.bm, rw = BUG_MS.find(x => x[0] === n)?.[1]; if (!rw || (S.bugMs || []).includes(n)) return; S.bugMs = [...(S.bugMs || []), n]; applyGift(rw, "bug"); addLog(`📖 곤충 도감 ${n}종 달성 보상!`); save(true); render(); openBugDex(); });
  $("bugGo2").onclick = () => openBugs(); $("bugBag3").onclick = () => openBugBag();
  $("mBody").querySelectorAll("[data-bk]").forEach(b => b.onclick = () => { dexBook.bug = b.dataset.bk === "s" ? "s" : +b.dataset.bk; openBugDex(); });
}

/* =========================================================
   v56-3 🏆 운영자 대회: 개발자 탭에서 직접 열기 (낚시 · 곤충)
   - 먼저 잡기(전설 · 희귀 이상): 조건을 채운 사람이 자리(1~3등)를 직접 차지 → 내 선물함에 보상 (자동, 운영자가 없어도 됨)
   - 많이 잡기 · 점수: 기간이 끝나면 운영자 앱이 순위대로 자리 + 선물함 보상 (운영자가 접속하면 자동으로 확정)
   opcup/{cid} · opcup/{cid}/e/{uid} (내 기록) · opcup/{cid}/win/{1|2|3} (우승 자리)
   ========================================================= */
const OPC_LOC = { plaza: "🏞 광장 연못", pond: "🏞 연못 (광장 · 오락실 · 미니게임)", sea: "🌊 바다 마을", forest: "🌲 숲 계곡", any: "🎣 아무 낚시터", bugwood: "🦋 꽃나비 숲" };
const OPC_GOAL = { legend: "🌟 전설을 제일 먼저 잡기", rare: "✨ 희귀 이상을 제일 먼저 잡기", most: "🔢 가장 많이 잡기", score: "🏅 점수 높은 순 (흔함 1 · 희귀 4 · 전설 12)" };
const OPC_PRESET = [
  { n: "🏞 광장 연못 · 전설 먼저", kind: "fish", loc: "plaza", goal: "legend", coins: 100, winners: 1 },
  { n: "🎣 낚시 · 많이 잡기", kind: "fish", loc: "any", goal: "most", coins: 60, winners: 3 },
  { n: "🦋 곤충 · 전설 먼저", kind: "bug", loc: "bugwood", goal: "legend", coins: 100, winners: 1 },
  { n: "🦋 곤충 · 점수", kind: "bug", loc: "bugwood", goal: "score", coins: 60, winners: 3 },
];
const opcTitle = c => `${c.dayN ? c.dayN + " " : ""}${OPC_LOC[c.loc].replace(/ \(.*\)/, "")} ${c.kind === "bug" ? "곤충 채집" : "낚시"} 대회`;
const opcRwTxt = r => [r?.coins ? `🪙 ${r.coins}` : "", r?.seeds ? `🌻 ${r.seeds}` : ""].filter(Boolean).join(" · ");
const opcAuto = c => `${opcTitle(c)} 개최했습니다~! ${c.goal === "legend" ? `${c.kind === "bug" ? "전설 곤충" : "전설 물고기"}를 제일 빨리 잡은 사람` : c.goal === "rare" ? "희귀 이상을 제일 빨리 잡은 사람" : c.goal === "most" ? "가장 많이 잡은 사람" : "점수가 가장 높은 사람"}${c.winners > 1 ? ` ${c.winners}명` : ""}에게는 ${opcRwTxt(c.reward)} 보상 드립니다!`;
let opcList = [], opcUnsub = null;
const opcLive = c => c.on && Date.now() >= c.start && Date.now() <= c.end;
function listenOpc() {
  if (opcUnsub || !uid) return;
  opcUnsub = onSnapshot(query(collection(db, "opcup"), where("on", "==", true)), q => {
    const was = new Set(opcList.map(c => c.id));
    opcList = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.start - a.start);
    let seen = []; try { seen = JSON.parse(localStorage.getItem("opcSeen") || "[]"); } catch (e) { }
    for (const c of opcList) if (opcLive(c) && !was.has(c.id) && !seen.includes(c.id)) { setTimeout(() => toast(`🏆 ${c.title} 시작! 🔔 알림에서 확인해요`), 1200); seen.push(c.id); }
    try { localStorage.setItem("opcSeen", JSON.stringify(seen.slice(-30))); } catch (e) { }
    try { paintBell(); } catch (e) { }
    if (isDev()) setTimeout(opcFinalizeEnded, 3000);
  }, () => { });
}
const opcMatch = (c, kind) => {
  if (!opcLive(c) || c.kind !== kind) return false;
  if (kind === "bug") return true;
  if (c.loc === "any") return true;
  if (c.loc === "plaza") return plazaOn && fishLoc === "pond";
  return c.loc === fishLoc;
};
const OPC_PT = { "흔함": 1, "희귀": 4, "전설": 12, "꽝": 0 };
let opcWon = {};
function opcHit(kind, r) {                                    // 물고기/곤충 잡을 때마다
  if (!S || !uid || r === "꽝") return "";
  let out = "";
  for (const c of opcList.filter(x => opcMatch(x, kind))) {
    const my = S.opc?.[c.id] || { n: 0, pt: 0 };
    const nx = { n: my.n + 1, pt: my.pt + (OPC_PT[r] || 0) };
    S.opc = { ...Object.fromEntries(Object.entries(S.opc || {}).filter(([k]) => opcList.some(x => x.id === k))), [c.id]: nx };
    setDoc(doc(db, "opcup", c.id, "e", uid), { n: nx.n, pt: nx.pt, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 12), breed: S.breed, t: Date.now() }).catch(e => console.warn("opc e", e));
    if ((c.goal === "legend" && r === "전설") || (c.goal === "rare" && (r === "희귀" || r === "전설"))) opcClaim(c);
    out = ` · 🏆 ${c.title}${c.goal === "score" ? ` +${OPC_PT[r]}점` : c.goal === "most" ? ` ${nx.n}마리` : ""}`;
  }
  return out;
}
async function opcClaim(c) {
  if (opcWon[c.id]) return; opcWon[c.id] = true;
  try {
    for (let i = 1; i <= (c.winners || 1); i++) {
      const ref = doc(db, "opcup", c.id, "win", String(i)), w = await getDoc(ref);
      if (w.exists()) { if (w.data().u === uid) return; continue; }
      try {
        await setDoc(ref, { u: uid, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 12), breed: S.breed, t: serverTimestamp() });
      } catch (e) { continue; }                                // 다른 사람이 먼저 차지 → 다음 자리
      await setDoc(doc(db, "hamsters", uid, "mail", "opc_" + c.id), { from: OP_NAME, kind: "opcup", cid: c.id, slot: String(i), msg: `🏆 ${c.title} ${c.winners > 1 ? i + "등 " : "우승 "}보상입니다! 축하해요 🎉`.slice(0, 200), items: c.reward || {}, t: Date.now(), claimed: false });
      addLog(`🏆 ${c.title} ${c.winners > 1 ? i + "등" : "우승"}! 선물함을 확인해요`);
      setTimeout(() => { setMood("shock", 1500); toast(`🏆 ${c.title} ${c.winners > 1 ? i + "등" : "우승"}! 📬 선물함에 보상이 왔어요`); }, 900);
      return;
    }
  } catch (e) { console.warn("opc claim", e); opcWon[c.id] = false; }
}
async function opcWins(c) { const out = []; for (let i = 1; i <= (c.winners || 1); i++) { try { const w = await getDoc(doc(db, "opcup", c.id, "win", String(i))); if (w.exists()) out.push({ slot: i, ...w.data() }); } catch (e) { } } return out; }
async function opcTop(c, n = 10) { try { const q = await getDocs(query(collection(db, "opcup", c.id, "e"), orderBy(c.goal === "most" ? "n" : "pt", "desc"), limit(n))); return q.docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { return []; } }
const opcLeft = c => { const m = Math.max(0, Math.round((c.end - Date.now()) / 6e4)); return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`; };
async function openOpc(cid) {
  const list = cid ? opcList.filter(c => c.id === cid) : opcList.filter(opcLive);
  if (!list.length) { openModal("🏆 대회", emptyArt("지금 열린 대회가 없어요 · 운영자가 대회를 열면 🔔 알림으로 알려줘요")); return; }
  openModal("🏆 진행 중인 대회", `<div id="opcBox"><p class="mnote">불러오는 중…</p></div>`);
  const html = [];
  for (const c of list) {
    const wins = await opcWins(c), first = c.goal === "legend" || c.goal === "rare", top = first ? [] : await opcTop(c), my = S.opc?.[c.id];
    const full = first && wins.length >= (c.winners || 1);
    html.push(`<div class="opcCard"><h4>🏆 ${esc(c.title)}</h4><p>${esc(c.msg || "")}</p>
      <div class="opcMeta"><span>📍 ${OPC_LOC[c.loc]}</span><span>🎯 ${OPC_GOAL[c.goal]}</span><span>🎁 ${c.winners > 1 ? `${c.winners}명 · ` : ""}${opcRwTxt(c.reward)}</span><span>⏰ ${full ? "마감!" : opcLive(c) ? `${opcLeft(c)} 남음` : "끝"}</span></div>
      ${first ? `<ol class="opcWin">${Array.from({ length: c.winners || 1 }, (_, i) => { const w = wins.find(x => x.slot === i + 1); return `<li>${["🥇", "🥈", "🥉"][i]} ${w ? `<b>${esc(w.owner || "")}네 ${esc(w.name || "")}</b>${w.u === uid ? " (나!)" : ""}` : `<span class="soft">아직 비어 있어요</span>`}</li>`; }).join("")}</ol>`
        : `<ol class="opcWin">${top.length ? top.map((e, i) => `<li>${i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1} <b>${esc(e.owner || "")}네 ${esc(e.name || "")}</b> · ${c.goal === "most" ? `${e.n}마리` : `${e.pt}점`}${e.id === uid ? " (나!)" : ""}</li>`).join("") : `<li class="soft">아직 기록이 없어요</li>`}</ol>`}
      ${my ? `<p class="mnote">내 기록: ${my.n}마리 · ${my.pt}점</p>` : ""}
      ${opcLive(c) && !full ? `<div class="mrow"><button class="go" data-opgo="${c.id}">${c.kind === "bug" ? "🦋 채집하러 가기" : "🎣 낚시하러 가기"}</button></div>` : ""}</div>`);
  }
  if (!$("opcBox")) return;
  $("opcBox").innerHTML = html.join("");
  $("mBody").querySelectorAll("[data-opgo]").forEach(b => b.onclick = () => { const c = opcList.find(x => x.id === b.dataset.opgo); if (!c) return;
    if (c.kind === "bug") return openBugs();
    if (c.loc === "plaza") { closeModal(); if (!plazaOn) openPlaza(); setTimeout(() => toast("🏞 광장 연못을 눌러 낚시해요!"), 600); return; }
    if (c.loc === "sea" || c.loc === "forest") return openBus();
    fishLoc = "pond"; fishAt(["fish", "dex"], "🎣 연못 낚시터"); });
}
// 운영자: 대회 열기 · 관리
async function openOpcAdmin(pi = 0) {
  if (!isDev()) return;
  const P = OPC_PRESET[pi];
  let past = []; try { past = (await getDocs(query(collection(db, "opcup"), orderBy("start", "desc"), limit(8)))).docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { }
  const sel = (id, o, v) => `<select id="${id}">${Object.entries(o).map(([k, n]) => `<option value="${k}" ${k === v ? "selected" : ""}>${n}</option>`).join("")}</select>`;
  const DUR = { 1: "1시간", 3: "3시간", 6: "6시간", mid: "오늘 밤 12시까지", 24: "24시간", fri: "이번 주 금요일 밤까지" };
  openModal("🏆 대회 열기 (운영자)", `<p class="mnote">먼저 잡기 대회는 조건을 채운 사람이 <b>자동으로</b> 우승하고 선물함으로 보상을 받아요. 많이 잡기 · 점수 대회는 기간이 끝난 뒤 운영자가 접속하면 자동으로 확정돼요.</p>
    <div class="chips opcPre">${OPC_PRESET.map((p, i) => `<button class="${i === pi ? "on" : ""}" data-opp="${i}">${p.n}</button>`).join("")}</div>
    <div class="opcForm">
      <label>종류 ${sel("opKind", { fish: "🎣 낚시", bug: "🦋 곤충" }, P.kind)}</label>
      <label>장소 ${sel("opLoc", OPC_LOC, P.loc)}</label>
      <label>방식 ${sel("opGoal", OPC_GOAL, P.goal)}</label>
      <label>기간 ${sel("opDur", DUR, "3")}</label>
      <label>우승자 수 ${sel("opWin", { 1: "1명", 2: "2명", 3: "3명" }, String(P.winners))}</label>
      <label>🪙 코인 <input id="opCoin" type="number" min="0" max="5000" value="${P.coins}"></label>
      <label>🌻 씨앗 <input id="opSeed" type="number" min="0" max="5000" value="0"></label>
      <label class="wide">제목 <input id="opTitle" maxlength="40"></label>
      <label class="wide">안내 문구 (광장 · 알림에 보여요) <textarea id="opMsg" maxlength="200" rows="3"></textarea></label>
    </div>
    <div class="mrow"><button class="go big" id="opOpen">🏆 대회 열기</button></div>
    <h4 class="setH">최근 대회</h4>
    <div class="opcPast">${past.length ? past.map(c => `<div><b>${esc(c.title)}</b><small>${new Date(c.start).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${OPC_GOAL[c.goal].split(" ")[0]} · ${opcRwTxt(c.reward)} · ${c.done ? "✅ 확정" : opcLive(c) ? "🟢 진행 중" : c.on ? "⏰ 끝남 (확정 전)" : "⏹ 닫힘"}</small>
      <span>${opcLive(c) ? `<button class="ghost mini" data-opend="${c.id}">끝내기</button>` : ""}${!c.done && Date.now() > c.end && c.on ? `<button class="go mini" data-opfin="${c.id}">결과 확정 · 보상</button>` : ""}<button class="ghost mini" data-opsee="${c.id}">보기</button></span></div>`).join("") : `<p class="mnote">아직 연 대회가 없어</p>`}</div>`);
  const kindSync = () => { const k = $("opKind").value; [...$("opLoc").options].forEach(o => o.hidden = k === "bug" ? o.value !== "bugwood" : o.value === "bugwood"); if (k === "bug") $("opLoc").value = "bugwood"; else if ($("opLoc").value === "bugwood") $("opLoc").value = "plaza"; };
  const auto = () => { const c = { kind: $("opKind").value, loc: $("opLoc").value, goal: $("opGoal").value, winners: +$("opWin").value, reward: { coins: +$("opCoin").value || 0, seeds: +$("opSeed").value || 0 } };
    const wd = new Date().getDay(); c.dayN = wd === 0 || wd === 6 ? "주말" : "평일";
    $("opTitle").value = opcTitle(c); $("opMsg").value = opcAuto({ ...c, title: $("opTitle").value }); };
  kindSync(); auto();
  ["opKind", "opLoc", "opGoal", "opWin", "opCoin", "opSeed"].forEach(id => $(id).addEventListener("change", () => { if (id === "opKind") kindSync(); auto(); }));
  $("mBody").querySelectorAll("[data-opp]").forEach(b => b.onclick = () => openOpcAdmin(+b.dataset.opp));
  $("opOpen").onclick = async () => {
    const d = $("opDur").value, now = Date.now(); let end = now + (+d || 3) * 36e5;
    if (d === "mid") { const t = new Date(); t.setHours(24, 0, 0, 0); end = t.getTime(); }
    if (d === "fri") { const t = new Date(); t.setDate(t.getDate() + ((5 - t.getDay() + 7) % 7)); t.setHours(24, 0, 0, 0); end = t.getTime(); }
    const reward = {}; if (+$("opCoin").value > 0) reward.coins = Math.min(5000, +$("opCoin").value); if (+$("opSeed").value > 0) reward.seeds = Math.min(5000, +$("opSeed").value);
    if (!reward.coins && !reward.seeds) { toast("보상을 넣어줘"); return; }
    const c = { title: $("opTitle").value.trim().slice(0, 40) || "햄찌 대회", msg: $("opMsg").value.trim().slice(0, 200), kind: $("opKind").value, loc: $("opLoc").value, goal: $("opGoal").value, winners: +$("opWin").value, reward, start: now, end, on: true, done: false };
    if (!confirm(`${c.title}\n${c.msg}\n\n${new Date(end).toLocaleString("ko-KR")}까지 · 열까?`)) return;
    try { await addDoc(collection(db, "opcup"), c); toast("🏆 대회를 열었어! 모두에게 알림이 가"); openOpcAdmin(pi); }
    catch (e) { console.error(e); toast("실패… Firestore 규칙(opcup)을 확인해줘"); }
  };
  $("mBody").querySelectorAll("[data-opend]").forEach(b => b.onclick = async () => { if (!confirm("지금 끝낼까?")) return; try { await updateDoc(doc(db, "opcup", b.dataset.opend), { end: Date.now() - 1000 }); toast("⏹ 끝냈어"); openOpcAdmin(pi); } catch (e) { toast("실패"); } });
  $("mBody").querySelectorAll("[data-opfin]").forEach(b => b.onclick = async () => { const c = past.find(x => x.id === b.dataset.opfin); await opcFinalize(c, true); openOpcAdmin(pi); });
  $("mBody").querySelectorAll("[data-opsee]").forEach(b => b.onclick = async () => { const c = past.find(x => x.id === b.dataset.opsee); if (!opcList.some(x => x.id === c.id)) opcList.push(c); openOpc(c.id); });
}
// 끝난 대회 확정: 먼저 잡기 → 닫기만 · 많이/점수 → 순위대로 자리 + 선물함
async function opcFinalize(c, loud) {
  if (!isDev() || !c || c.done || Date.now() <= c.end) return;
  try {
    let n = 0;
    if (c.goal === "most" || c.goal === "score") {
      const top = (await opcTop(c, c.winners || 1)).filter(e => (c.goal === "most" ? e.n : e.pt) > 0);
      for (const [i, e] of top.entries()) {
        const slot = String(i + 1);
        await setDoc(doc(db, "opcup", c.id, "win", slot), { u: e.id, owner: e.owner || "", name: e.name || "", breed: e.breed || "golden", t: serverTimestamp() });
        await setDoc(doc(db, "hamsters", e.id, "mail", "opc_" + c.id), { from: OP_NAME, kind: "opcup", cid: c.id, slot, msg: `🏆 ${c.title} ${c.winners > 1 ? slot + "등 " : "우승 "}보상입니다! 축하해요 🎉`.slice(0, 200), items: c.reward || {}, t: Date.now(), claimed: false });
        n++;
      }
      logGift("gift", top.map(e => ({ id: e.id, owner: e.owner || "", name: e.name || "" })), `🏆 ${c.title} 보상`, c.reward || {});
    }
    await updateDoc(doc(db, "opcup", c.id), { done: true, on: false });
    if (loud) toast(`✅ ${c.title} 확정${n ? ` · ${n}명에게 보상 보냄` : ""}`);
  } catch (e) { console.error("opc fin", e); if (loud) toast("확정 실패… 규칙을 확인해줘"); }
}
async function opcFinalizeEnded() { for (const c of opcList.filter(c => c.on && !c.done && Date.now() > c.end)) await opcFinalize(c, false); }

/* =========================================================
   v56 🦋 곤충 업데이트 2: 🫙 곤충 가방 · 💰 팔기 · 🖼 표본 액자 · 🏆 평일 곤충 채집 대회
   ========================================================= */
const BUG_COIN = { "흔함": 2, "희귀": 6, "전설": 20 }, BUG_PT = { "흔함": 1, "희귀": 4, "전설": 12 }, BUG_NEW_PT = 2;
const BUG_FRAMES = [
  { k: "bugframe1", n: "나비 표본 액자",   need: ["cabbage", "swallow", "moth"],   cp: 60,  bg: "#fff8e8" },
  { k: "bugframe2", n: "풍뎅이 표본 액자", need: ["lady", "rhino", "stag"],        cp: 60,  bg: "#f2f8ec" },
  { k: "bugframe3", n: "전설 곤충 액자",   need: ["rainbow", "golden", "snowbug"], cp: 150, bg: "#f6f0ff" },
];
function bugFrameArt(f, dex) {                              // dex 를 주면 아직 못 잡은 곤충은 실루엣
  const fr = art(26, 16, ({ R }) => { R(0, 0, 25, 15, "f"); R(1, 1, 24, 14, "F"); R(2, 2, 23, 13, "b"); }, { f: "#8a5a3a", F: "#b07a4a", b: f.bg }, { outline: false });
  const inner = f.need.map((k, i) => (dex && !dex[k] ? bugArt(BUGS[k].s, BUGS[k].p, true) : bugIco(k)).replace("<svg ", `<svg x="${2.6 + i * 7}" y="3" width="6.6" height="6.6" `)).join("");
  return fr.replace("</svg>", inner + `<rect x="5" y="11.2" width="16" height="1" fill="#d9c3a8"/></svg>`);
}
BUG_FRAMES.forEach(f => { PROPS[f.k] = () => bugFrameArt(f); });
const bugBag = () => (S.bugBag ??= {});
function openBugBag() {
  if (!S) return;
  const bag = bugBag(), keys = Object.keys(BUGS).filter(k => bag[k] > 0), dex = S.bugs || {};
  const total = keys.reduce((a, k) => a + bag[k] * BUG_COIN[BUGS[k].r], 0);
  openModal("🫙 곤충 가방", `<p class="mnote">잡은 곤충을 🪙 코인으로 팔거나 · 🖼 표본 액자로 만들어 방에 걸 수 있어요 (도감 기록은 그대로!)</p>
    ${keys.length ? `<div class="bugBagList">${keys.map(k => { const b = BUGS[k]; return `<div class="bugBagIt r-${({ "흔함": "c", "희귀": "r", "전설": "l" })[b.r]}"><span>${bugIco(k)}</span><b>${b.n}</b><small>${b.r} · ${bag[k]}마리</small><div><button class="ghost" data-bs1="${k}">🪙${BUG_COIN[b.r]}</button>${bag[k] > 1 ? `<button class="ghost" data-bsa="${k}">모두 🪙${BUG_COIN[b.r] * bag[k]}</button>` : ""}</div></div>`; }).join("")}</div>
      <div class="mrow"><button class="go" id="bugSellAll">💰 전부 팔기 (🪙${total})</button></div>` : emptyArt("가방이 비었어요 · 🦋 꽃나비 숲에서 곤충을 잡아 와요")}
    <h4 class="setH">🖼 표본 액자 만들기</h4>
    <div class="bugFrames">${BUG_FRAMES.map(f => { const own = (S.owned || []).includes(f.k), has = f.need.every(k => dex[k]), miss = f.need.filter(k => !dex[k]).map(k => dex[k] ? "" : "???");
      return `<div class="bugFrame${own ? " owned" : ""}"><span class="dArt">${bugFrameArt(f, dex)}</span><b>${f.n}</b><small>${f.need.map(k => dex[k] ? BUGS[k].n : "???").join(" · ")}</small><button class="${own || !has ? "ghost" : "go"}" data-bf="${f.k}" ${own || !has ? "disabled" : ""}>${own ? "✅ 가지고 있어요" : has ? `🪙 ${f.cp} 만들기` : `🔒 ${miss.length}종 더 잡아요`}</button></div>`; }).join("")}</div>`);
  const sell = (k, n) => { const b = BUGS[k], have = bag[k] || 0; n = Math.min(n, have); if (!n) return 0; bag[k] = have - n; if (!bag[k]) delete bag[k]; const c = BUG_COIN[b.r] * n; addCoins(c, "bugsell"); return c; };
  $("mBody").querySelectorAll("[data-bs1]").forEach(b => b.onclick = () => { const c = sell(b.dataset.bs1, 1); toast(`💰 ${BUGS[b.dataset.bs1].n} → 🪙+${c}`); render(); save(true); openBugBag(); });
  $("mBody").querySelectorAll("[data-bsa]").forEach(b => b.onclick = () => { const k = b.dataset.bsa, c = sell(k, bag[k]); toast(`💰 ${BUGS[k].n} 모두 → 🪙+${c}`); render(); save(true); openBugBag(); });
  if ($("bugSellAll")) $("bugSellAll").onclick = () => { if (!confirm(`가방 속 곤충을 모두 팔까요? (🪙${total})`)) return; let c = 0; for (const k of Object.keys(bag)) c += sell(k, bag[k]); addLog(`💰 곤충 ${keys.length}종 팔았어요 🪙+${c}`); toast(`💰 곤충 모두 → 🪙+${c}`); render(); save(true); openBugBag(); };
  $("mBody").querySelectorAll("[data-bf]").forEach(b => b.onclick = () => {
    const f = BUG_FRAMES.find(x => x.k === b.dataset.bf); if (!f || (S.owned || []).includes(f.k)) return;
    if ((S.coins || 0) < f.cp) { toast(`코인이 ${f.cp - (S.coins || 0)}개 모자라요`); return; }
    addCoins(-f.cp, "shop"); S.owned = [...new Set([...(S.owned || []), f.k])]; S.deco = [...new Set([...(S.deco || []), f.k])];
    addLog(`🖼 ${f.n}을 만들었어요! 🪙-${f.cp}`); renderDeco(); render(); save(true); toast(`🖼 ${f.n} 완성! 방 벽에 걸어뒀어요`);
    askPlaceNow(f.k, openBugBag);
  });
}
// 🏆 평일(월~금) 곤충 채집 대회 · 주말엔 낚시 대회 · 토요일부터 보상 받기
const BUGCUP_TIERS = [[8, 10, 0, "🥉 참가상"], [25, 25, 1, "🥈 우수상"], [50, 50, 2, "🥇 곤충 박사상"]];
function bugCupKey() { const d = new Date(), g = d.getDay(); if (g === 0 || g === 6) return null; d.setDate(d.getDate() - (g - 1)); return satKey(d); }
function lastBugCupKey() { const d = new Date(), g = d.getDay(); d.setDate(d.getDate() - ((g + 6) % 7)); if (g >= 1 && g <= 5) d.setDate(d.getDate() - 7); return satKey(d); }
const bugCupPt = k => S?.bugCup?.k === k ? (S.bugCup.pt || 0) : 0;
const bugCupTier = pt => BUGCUP_TIERS.filter(t => pt >= t[0]).pop() || null;
const bugCupClaimable = () => { if (!S) return false; const k = lastBugCupKey(); return !bugCupKey() && bugCupTier(bugCupPt(k)) && S.bugCupGot !== k; };
function bugCupAdd(k, fresh) {
  const ck = bugCupKey(); if (!ck) return 0;
  const pt = BUG_PT[BUGS[k].r] + (fresh ? BUG_NEW_PT : 0), c = S.bugCup?.k === ck ? S.bugCup : { k: ck, pt: 0, n: 0 };
  S.bugCup = { k: ck, pt: c.pt + pt, n: c.n + 1 }; return pt;
}
function openBugCup() {
  if (!S) return;
  const live = bugCupKey(), k = live || lastBugCupKey(), my = bugCupPt(k);
  const board = rows.filter(r => r.d?.bugCup?.k === k && r.d.bugCup.pt > 0).map(r => ({ id: r.id, d: r.d, pt: r.d.bugCup.pt }));
  if (my && !board.some(r => r.id === uid)) board.push({ id: uid, d: S, pt: my });
  board.sort((a, b) => b.pt - a.pt);
  const tier = bugCupTier(my), canGet = !live && tier && S.bugCupGot !== k;
  openModal("🏆 곤충 채집 대회", `<p class="mnote">${live ? `<b>지금 대회 중!</b> 월~금 동안 잡은 곤충 점수를 모아요 · 흔함 ${BUG_PT["흔함"]}점 · 희귀 ${BUG_PT["희귀"]}점 · 전설 ${BUG_PT["전설"]}점 · 새 곤충 +${BUG_NEW_PT}` : `주말엔 🎣 낚시 대회! 곤충 대회는 <b>월요일</b>에 다시 열려요 · 지난 대회 보상을 받아요`}</p>
    <div class="cupMe"><div><small>${live ? "내 점수" : "지난 대회 내 점수"}</small><b>${my}점</b></div><div><small>잡은 곤충</small><b>${S.bugCup?.k === k ? S.bugCup.n : 0}마리</b></div><div><small>받을 상</small><b>${tier ? tier[3] : "-"}</b></div></div>
    <ul class="cupTiers">${BUGCUP_TIERS.map(t => `<li class="${my >= t[0] ? "ok" : ""}">${t[3]} <b>${t[0]}점</b> → 🪙${t[1]}${t[2] ? ` · 🏅${t[2]}` : ""}</li>`).join("")}</ul>
    ${canGet ? `<div class="mrow"><button class="go" id="bcGet">🎁 ${tier[3]} 보상 받기</button></div>` : !live && S.bugCupGot === k && tier ? `<p class="mnote">✅ 지난 대회 보상은 받았어요!</p>` : ""}
    <h4 class="fiH">👫 친구 · 채널 순위</h4>
    <ol class="cupRank">${board.length ? board.slice(0, 20).map((r, i) => `<li class="${r.id === uid ? "me" : ""}"><span class="n">${i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span><span class="art">${spr(r.d.breed)}</span><span><b>${esc(r.d.name)}</b><small>${esc(r.d.owner || "")}네</small></span><b class="pt">${r.pt}점</b></li>`).join("") : `<li class="empty">아직 참가한 친구가 없어요</li>`}</ol>
    <div class="mrow">${live ? `<button class="go" id="bcGo">🦋 채집하러 가기</button>` : ""}</div>`);
  if ($("bcGet")) $("bcGet").onclick = () => { if (S.bugCupGot === k) return; S.bugCupGot = k; addCoins(tier[1], "cup"); if (tier[2]) S.badges = (S.badges || 0) + tier[2]; addLog(`🏆 곤충 채집 대회 ${tier[3]}! 🪙+${tier[1]}`); toast(`🏆 ${tier[3]}! 🪙+${tier[1]}${tier[2] ? ` · 🏅+${tier[2]}` : ""}`); render(); save(true); openBugCup(); paintBell(); };
  if ($("bcGo")) $("bcGo").onclick = () => openBugs();
}

/* =========================================================
   v52 💼 알바 체험 · 🎫 시즌 패스
   ========================================================= */
// 💼 알바: 도시 💼 알바 구인소 · 하루 3번 · 시간이 지나면 코인 (앱을 꺼도 시간은 흘러가요) · 직업 옷 세트 입으면 +50%
const JOBS = [
  { k: "bakery", n: "🥐 빵집 보조",   d: "갓 구운 빵을 진열해요",       min: 10, coins: 15, en: 10, lv: 1 },
  { k: "cafe",   n: "☕ 카페 알바",   d: "손님한테 해바라기 라떼를 날라요", min: 20, coins: 25, en: 15, lv: 3 },
  { k: "market", n: "🐟 수산시장",   d: "물고기 상자를 정리해요 · 🌻 보너스", min: 30, coins: 35, seeds: 20, en: 20, lv: 4 },
  { k: "police", n: "👮 경찰 순찰",   d: "마을 골목을 돌며 지켜요",     min: 40, coins: 50, en: 25, lv: 5, set: "police" },
  { k: "fire",   n: "🚒 소방 훈련",   d: "물 호스로 불 끄는 연습을 해요", min: 40, coins: 50, en: 25, lv: 5, set: "fire" },
  { k: "army",   n: "🪖 부대 훈련",   d: "씩씩하게 행군해요 · 충성!",    min: 60, coins: 70, en: 30, lv: 6, set: "army" },
];
const JOB_DAY = 3;
const jobLeft = () => { const d = S.jobD?.d === dayKey() ? S.jobD.n : 0; return Math.max(0, JOB_DAY - d); };
const wearsSet = k => { const it = ACC_SETS[k]?.items || [], on = Object.values(S.acc || {}); return it.length && it.every(x => on.includes(x)); };
const jobPay = (j, bonus) => { const m = (bonus ? 1.5 : 1) * (thOn("job") ? 1.5 : 1); return { coins: Math.round(j.coins * m), seeds: j.seeds ? Math.round(j.seeds * m) : 0 }; };   // v57-9 💼 알바 데이 +50%
const jobDone = () => S?.job && Date.now() >= S.job.end;
const mmss = ms => { const t = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(t / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` : `${m}:${String(t % 60).padStart(2, "0")}`; };
function openJobs() {
  if (!S) return;
  const L = lvl(S.exp).l, cur = S.job ? JOBS.find(x => x.k === S.job.k) : null;
  const curHTML = cur ? `<div class="jobNow${jobDone() ? " done" : ""}"><b>${cur.n}</b> ${jobDone() ? "끝났어요! 🎉" : "일하는 중…"}
      <div class="jobBar"><i style="width:${Math.min(100, (Date.now() - S.job.start) / (S.job.end - S.job.start) * 100)}%"></i></div>
      <small>${jobDone() ? `받을 돈: 🪙 ${S.job.pay.coins}${S.job.pay.seeds ? ` · 🌻 ${S.job.pay.seeds}` : ""}${S.job.bonus ? " (옷 보너스 +50%)" : ""}` : `${mmss(S.job.end - Date.now())} 남았어요 · 앱을 꺼도 시간은 흘러가요`}</small>
      <div class="mrow">${jobDone() ? `<button class="go" id="jobGet">💰 알바비 받기</button>` : `<button class="ghost" id="jobQuit">그만두기</button>`}</div></div>` : "";
  openModal("💼 알바 구인소", `${thTag("job")}<p class="mnote">알바를 하면 🪙 코인을 벌어요 · 하루 ${JOB_DAY}번 (오늘 <b>${jobLeft()}번</b> 남음) · 직업 옷 세트를 입고 가면 <b>+50%</b></p>${curHTML}
    <div class="jobList">${JOBS.map(j => {
      const lock = L < j.lv, bonus = j.set && wearsSet(j.set), pay = jobPay(j, bonus), busy = !!S.job;
      return `<div class="jobCard${lock ? " lock" : ""}"><div class="jobTop"><b>${j.n}</b><span>⏱ ${j.min}분</span></div><small>${j.d}</small>
        <div class="jobPay">🪙 ${pay.coins}${pay.seeds ? ` · 🌻 ${pay.seeds}` : ""} <em>⚡ -${j.en}</em>${j.set ? `<span class="jobSet${bonus ? " on" : ""}">${bonus ? "👔 옷 보너스 적용!" : `${ACC_SETS[j.set].n} 입으면 +50%`}</span>` : ""}</div>
        <button class="${lock || busy ? "ghost" : "go"}" data-job="${j.k}" ${lock || busy || !jobLeft() ? "disabled" : ""}>${lock ? `🔒 Lv.${j.lv}부터` : busy ? "다른 알바 중" : !jobLeft() ? "오늘은 끝!" : "일하러 가기"}</button></div>`;
    }).join("")}</div>`);
  $("mBody").querySelectorAll("[data-job]").forEach(b => b.onclick = () => jobStart(b.dataset.job));
  if ($("jobGet")) $("jobGet").onclick = jobClaim;
  if ($("jobQuit")) $("jobQuit").onclick = () => { if (!confirm("알바를 그만둘까요? (알바비는 못 받아요 · 횟수는 돌려드려요)")) return; S.jobD.n = Math.max(0, (S.jobD.n || 1) - 1); S.job = null; save(true); paintJob(); openJobs(); };
}
function jobStart(k) {
  const j = JOBS.find(x => x.k === k); if (!j || S.job || !jobLeft()) return;
  if (S.energy < j.en) { toast(`⚡ 기운이 부족해요 (${j.en} 필요) · 좀 쉬었다 가요`); return; }
  if (S.sleeping) { toast("💤 자고 있어서 못 가요"); return; }
  const bonus = !!(j.set && wearsSet(j.set)), now = Date.now();
  S.energy = clamp(S.energy - j.en);
  S.jobD = { d: dayKey(), n: (S.jobD?.d === dayKey() ? S.jobD.n : 0) + 1 };
  S.job = { k, start: now, end: now + j.min * 6e4, b: S.born, pay: jobPay(j, bonus), bonus, nm: S.name };
  addLog(`💼 ${S.name}(이)가 ${j.n} 알바를 갔어요`); save(true); closeModal(); paintJob(); feel("tap");
  toast(`💼 ${j.n} 출발! ${j.min}분 뒤에 돌아와요`);
}
function jobClaim() {
  if (!jobDone()) return;
  const j = JOBS.find(x => x.k === S.job.k), p = S.job.pay;
  if (p.coins) addCoins(p.coins, "job"); if (p.seeds) addSeeds(p.seeds, "job"); gain(careXp(10));
  addLog(`💰 ${j?.n || "알바"} 알바비 받음 · 🪙${p.coins}${p.seeds ? ` 🌻${p.seeds}` : ""}`);
  S.jobs = (S.jobs || 0) + 1; S.job = null; tut("job"); save(true); closeModal(); paintJob();
  toast(`💰 알바비 🪙 ${p.coins}${p.seeds ? ` · 🌻 ${p.seeds}` : ""} 받았어요!`); try { fx("💦 다녀왔어!"); } catch (e) { }
}
// 우리 집: 알바 간 아이는 안 보이고 우리 안에 쪽지
function paintJob() {
  const cage = $("cage"); if (!cage || !S) return;
  const away = S.job && S.job.b === S.born;
  $("ham")?.classList.toggle("atJob", !!away);
  let n = $("jobNote");
  if (!S.job) { n?.remove(); return; }
  if (!n) { n = document.createElement("button"); n.id = "jobNote"; n.className = "jobNote"; n.onclick = openJobs; cage.appendChild(n); }
  const j = JOBS.find(x => x.k === S.job.k), done = jobDone();
  n.classList.toggle("done", done); n.classList.toggle("other", !away);
  n.innerHTML = done ? `💰 <b>${esc(S.job.nm || "")}</b> 알바 끝! <u>알바비 받기</u>` : `${j?.n.split(" ")[0] || "💼"} <b>${esc(S.job.nm || "")}</b> 알바 중 · ${mmss(S.job.end - Date.now())}`;
}
let jobWasDone = false;
setInterval(() => { if (!S) return; paintJob(); const d = !!jobDone(); if (d && !jobWasDone) { toast("💼 알바가 끝났어요! 우리 집 쪽지를 눌러 알바비를 받아요"); try { paintBell(); } catch (e) { } } jobWasDone = d; }, 1000);

// 🎫 시즌 패스 (무료): 한 달 동안 놀면서 ⭐ 별을 모으면 30단계 보상 · 마지막 칸은 그 달 한정 옷
const SP_TIER = 10, SP_N = 30, SP_DAYCAP = 25;
const SP_SRC = [["feed", "🍽 밥 주기", 1, 3], ["pet", "🤲 쓰다듬기", 1, 3], ["clean", "🧹 청소", 2, 4], ["fish", "🎣 낚시", 1, 5], ["cook", "🍳 요리", 2, 4],
  ["game", "🎮 미니게임", 1, 3], ["job", "💼 알바", 4, 12], ["cal", "📅 출석", 3, 3], ["req", "🏘 주민 의뢰", 2, 4], ["sell", "💰 물고기 팔기", 1, 3], ["bug", "🦋 곤충 채집", 1, 4], ["plaza", "🏞 광장 가기", 1, 1], ["city", "🏙 도시 가기", 1, 1]];
const SP_FINAL = { "202612": { n: "❄️ 겨울 시즌", acc: "snowtiara" } };
const spKey = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`; };
const spSeason = () => SP_FINAL[spKey()] || { n: `🎫 ${new Date().getMonth() + 1}월 시즌` };
function spReward(i) {                                    // i = 1..30
  if (i === SP_N) { const f = spSeason(); return f.acc ? { acc: [f.acc], coins: 200 } : { coins: 300, badges: 3 }; }
  if (i === 20) return { coins: 150, energy: true };
  if (i === 10) return { coins: 100, badges: 1 };
  if (i % 5 === 0) return { coins: 50 };
  return i % 2 ? { seeds: 30 + i * 3 } : { coins: 15 + i };
}
const spIco = r => r.acc ? "👑" : r.badges ? "🏅" : r.energy ? "⚡" : r.coins >= 50 ? "💰" : r.coins ? "🪙" : "🌻";
const spLine = r => [r.acc ? `🎀 ${ACCS[r.acc[0]]?.n || "한정 옷"}` : "", r.coins ? `🪙 ${r.coins}` : "", r.seeds ? `🌻 ${r.seeds}` : "", r.badges ? `🏅 ${r.badges}` : "", r.energy ? "⚡ 기운 가득" : ""].filter(Boolean).join(" · ");
function spGet() {
  S.sp ??= {}; if (S.sp.s !== spKey()) S.sp = { s: spKey(), st: 0, got: [] };
  if (S.sp.d !== dayKey()) { S.sp.d = dayKey(); S.sp.dc = {}; S.sp.dt = 0; }
  return S.sp;
}
function spAdd(k, n = 1) {
  if (!S) return; const src = SP_SRC.find(x => x[0] === k); if (!src) return;
  const sp = spGet(), used = sp.dc[k] || 0, can = Math.min(src[3] - used, n * src[2], SP_DAYCAP - (sp.dt || 0));
  if (can <= 0) return;
  const before = Math.floor(sp.st / SP_TIER);
  sp.dc[k] = used + can; sp.dt = (sp.dt || 0) + can; sp.st += can;
  const after = Math.min(SP_N, Math.floor(sp.st / SP_TIER));
  if (after > before && before < SP_N) { setTimeout(() => toast(`🎫 시즌 패스 ${after}단계 달성! 보상을 받아요`), 600); try { paintBell(); } catch (e) { } }
}
const spClaimable = () => { if (!S) return 0; const sp = spGet(), t = Math.min(SP_N, Math.floor(sp.st / SP_TIER)); let c = 0; for (let i = 1; i <= t; i++) if (!sp.got.includes(i)) c++; return c; };
function spClaim(list) {
  const sp = spGet(), sum = {};
  for (const i of list) {
    if (sp.got.includes(i) || i > Math.floor(sp.st / SP_TIER)) continue;
    const r = spReward(i); sp.got.push(i);
    for (const [k, v] of Object.entries(r)) sum[k] = k === "acc" ? [...(sum.acc || []), ...v] : k === "energy" ? true : (sum[k] || 0) + v;
  }
  if (!Object.keys(sum).length) return;
  applyGift(sum, "season"); addLog(`🎫 시즌 패스 보상: ${spLine(sum)}`); save(true); render();
}
function openSeason() {
  if (!S) return;
  const sp = spGet(), tier = Math.min(SP_N, Math.floor(sp.st / SP_TIER)), f = spSeason();
  const end = new Date(); end.setMonth(end.getMonth() + 1, 1); end.setHours(0, 0, 0, 0);
  const left = Math.ceil((end - Date.now()) / 864e5), inT = tier >= SP_N ? SP_TIER : sp.st % SP_TIER, cl = spClaimable();
  const fin = spReward(SP_N);
  openModal("🎫 시즌 패스", `<div class="spHead"><div><b>${f.n}</b><small>${left}일 남았어요 · 매달 1일에 새 시즌 (무료)</small></div>
      <div class="spFin">${fin.acc ? `<span class="spFinArt">${sprA(S.breed, false, { ...S.acc, hat: fin.acc[0] })}</span><small>30단계<br>${ACCS[fin.acc[0]].n}</small>` : `<small>30단계<br>${spLine(fin)}</small>`}</div></div>
    <div class="spStat"><b>⭐ ${tier >= SP_N ? "완주!" : `${tier}단계`}</b><div class="spBar"><i style="width:${inT / SP_TIER * 100}%"></i></div><small>${tier >= SP_N ? `⭐ ${sp.st}` : `${inT}/${SP_TIER}`}</small></div>
    ${cl ? `<div class="mrow"><button class="go" id="spAll">🎁 보상 ${cl}개 모두 받기</button></div>` : ""}
    <div class="spsGrid">${Array.from({ length: SP_N }, (_, k) => { const i = k + 1, r = spReward(i), got = sp.got.includes(i), ok = i <= tier;
      return `<button class="spT${got ? " got" : ok ? " ok" : ""}${i % 10 === 0 ? " big" : ""}" data-sp="${i}" ${ok && !got ? "" : "disabled"} title="${spLine(r)}"><em>${i}</em><span>${got ? "✅" : spIco(r)}</span><small>${r.acc ? "한정 옷" : r.coins ? "🪙" + r.coins : r.seeds ? "🌻" + r.seeds : ""}</small></button>`; }).join("")}</div>
    <h4 class="setH">⭐ 별 모으는 법 · 오늘 ${sp.dt || 0}/${SP_DAYCAP}</h4>
    <div class="spSrc">${SP_SRC.map(([k, n, v, cap]) => `<div class="${(sp.dc[k] || 0) >= cap ? "full" : ""}"><span>${n}</span><small>⭐${v} · ${sp.dc[k] || 0}/${cap}</small></div>`).join("")}</div>
    <p class="mnote">하루에 별은 최대 ${SP_DAYCAP}개까지 · ${SP_TIER}개 모을 때마다 1단계 · 받지 않은 보상은 그달 안에 받아야 해요</p>`);
  if ($("spAll")) $("spAll").onclick = () => { const sp2 = spGet(), t = Math.min(SP_N, Math.floor(sp2.st / SP_TIER)); spClaim(Array.from({ length: t }, (_, i) => i + 1)); openSeason(); };
  $("mBody").querySelectorAll("[data-sp]").forEach(b => b.onclick = () => { spClaim([+b.dataset.sp]); openSeason(); });
}

/* =========================================================
   v51 🔊 효과음 · 📳 진동 · 💝 복귀 보상 · ⭐ 리뷰 요청 · 📲 업데이트 강제 안내
   ========================================================= */
// 🔊 효과음: 파일 없이 WebAudio 로 만든 8비트 소리 (설정에서 켜기/끄기 · 크기)
let actx = null;
const audioOK = () => viewPref.sfx && viewPref.vol > 0;
function actxGet() {
  if (!actx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { actx = new C(); } catch (e) { return null; } }
  if (actx.state === "suspended") actx.resume().catch(() => { });
  return actx;
}
document.addEventListener("pointerdown", () => { if (audioOK()) actxGet(); }, { once: true, capture: true });
function tone(c, t0, f, d, type = "square", v = .5, f2) {
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(v, t0 + .01); g.gain.exponentialRampToValueAtTime(.001, t0 + d);
  o.connect(g); g.connect(sfxOut(c)); o.start(t0); o.stop(t0 + d + .02);
}
function noise(c, t0, d, v = .3, hp = 800) {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), a = b.getChannelData(0);
  for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length);
  const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  n.buffer = b; f.type = "highpass"; f.frequency.value = hp; g.gain.value = v;
  n.connect(f); f.connect(g); g.connect(sfxOut(c)); n.start(t0);
}
let sfxMaster = null;
function sfxOut(c) { if (!sfxMaster) { sfxMaster = c.createGain(); sfxMaster.connect(c.destination); } sfxMaster.gain.value = (viewPref.vol / 100) ** 1.6 * .35; return sfxMaster; }
const SFX = {
  eat: (c, t) => { tone(c, t, 520, .07, "square", .35); tone(c, t + .12, 600, .07, "square", .35); tone(c, t + .24, 540, .08, "square", .3); },
  coin: (c, t) => { tone(c, t, 988, .08, "square", .3); tone(c, t + .07, 1319, .22, "square", .3); },
  seed: (c, t) => { tone(c, t, 660, .06, "triangle", .45, 880); },
  lvup: (c, t) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * .09, f, .14, "square", .3)); tone(c, t + .38, 1047, .35, "triangle", .4); },
  gift: (c, t) => { noise(c, t, .12, .15, 2000); [784, 988, 1175, 1568].forEach((f, i) => tone(c, t + .5 + i * .06, f, .16, "triangle", .35)); },
  pop: (c, t) => { tone(c, t, 300, .12, "sine", .6, 900); },
  fish: (c, t) => { noise(c, t, .25, .25, 600); tone(c, t + .05, 400, .25, "triangle", .35, 1200); },
  bus: (c, t) => { tone(c, t, 392, .14, "square", .25); tone(c, t, 494, .14, "square", .2); tone(c, t + .2, 392, .22, "square", .25); tone(c, t + .2, 494, .22, "square", .2); },
  back: (c, t) => { [659, 784, 1047, 1319].forEach((f, i) => tone(c, t + i * .11, f, .18, "triangle", .4)); },
  tap: (c, t) => { tone(c, t, 880, .04, "square", .2); },
};
let sfxLast = {};
function sfx(k) {
  if (!audioOK() || !SFX[k] || document.visibilityState !== "visible") return;
  if (sfxLast[k] && Date.now() - sfxLast[k] < 120) return; sfxLast[k] = Date.now();
  const c = actxGet(); if (!c) return;
  try { SFX[k](c, c.currentTime + .01); } catch (e) { }
}
// 📳 진동 (안드로이드 · 아이폰 사파리는 지원 안 해서 조용히 넘어가)
const VIB_S = [["s", "약하게"], ["m", "보통"], ["l", "세게"]];
const VIB = { tap: [10], eat: [12, 40, 12], coin: [15], lvup: [30, 50, 30, 50, 60], gift: [20, 60, 40], pop: [18], fish: [40, 30, 20] };
function haptic(k) {
  if (!viewPref.vib || !navigator.vibrate || !VIB[k]) return;
  const m = { s: .5, m: 1, l: 1.8 }[viewPref.vibS] || 1;
  try { navigator.vibrate(VIB[k].map((x, i) => i % 2 ? x : Math.round(x * m))); } catch (e) { }
}
const feel = k => { sfx(k); haptic(k); };
/* v57-5 👆 눌렀는지 바로 보이게: 손가락이 닿는 순간 버튼이 살짝 눌리고 어두워짐 (빨리 톡 쳐도 최소 0.15초는 보이게) + 진동 켠 사람은 아주 짧게 톡 */
const TAP_SEL = "button, [role=button], a.btn, .pzSpot, .cB, .chip, label.sw, .tabs > *";
document.addEventListener("touchstart", () => { }, { passive: true });
document.addEventListener("click", e => { const b = e.target.closest(".acts button"); if (!b || b.disabled) return; b.classList.remove("fired"); void b.offsetWidth; b.classList.add("fired"); setTimeout(() => b.classList.remove("fired"), 460); });   // v57-6 돌보기 버튼 눌렀다는 반짝          // 아이폰 사파리 :active 켜기
document.addEventListener("pointerdown", e => {
  const el = e.target.closest(TAP_SEL); if (!el) return;
  const t0 = Date.now(); el.classList.add("tapOn");
  if (!el.disabled && e.pointerType === "touch") { try { haptic("tap"); } catch (er) { } }
  const off = () => { setTimeout(() => el.classList.remove("tapOn"), Math.max(0, 150 - (Date.now() - t0))); removeEventListener("pointerup", off, true); removeEventListener("pointercancel", off, true); };
  addEventListener("pointerup", off, true); addEventListener("pointercancel", off, true);
}, { passive: true });

// 💝 복귀 보상: 3일 이상 안 들어왔다가 오면 "보고 싶었어!" (같은 날 한 번)
let backGap = 0;
function backCheck() {
  if (!S || backGap < 3 || S.backD === dayKey() || maintLock) return;
  if (!$("modal").hidden || plazaOn || cityOn || editing) { setTimeout(backCheck, 4000); return; }
  setMood("sulky", 12000);                                   // v56 오래 못 와서 삐짐 (잠깐)
  const big = backGap >= 7, rw = big ? { coins: 60, seeds: 100, energy: 100 } : { coins: 30, seeds: 50, energy: 50 };
  S.backD = dayKey();
  openModal("💝 보고 싶었어요!", `<div class="backBox"><span class="backPet">${sprA(S.breed, false, S.acc)}<i>💗</i></span>
    <p><b>${esc(S.name)}</b>(이)가 <b>${backGap}일</b> 동안 기다렸어요!<br>다시 와 주셔서 고마워요 🥹</p>
    <ul class="backRw"><li>🪙 ${rw.coins}</li><li>🌻 ${rw.seeds}</li><li>⚡ 기운 +${rw.energy}</li></ul></div>
    <div class="mrow"><button class="go big" id="backGo">🎁 선물 받기</button></div>`);
  $("backGo").onclick = () => { closeModal(); applyGift(rw, "back"); addLog(`💝 ${backGap}일 만에 돌아왔어요! 복귀 선물을 받았어요`); backGap = 0; render(); save(true); };
}
// ⭐ 리뷰 요청: Lv.10 이 되면 딱 한 번 (스토어 주소는 출시 후 STORE_URL 에 넣기)
const STORE_URL = "";   // 예) "https://play.google.com/store/apps/details?id=..."
function askReview(preview) {
  if (!preview && (!S || S.rvAsk)) return;
  if (!preview && (!$("modal").hidden || plazaOn || cityOn || editing)) { setTimeout(() => askReview(), 5000); return; }
  if (!preview) { S.rvAsk = Date.now(); save(); }
  openModal("⭐ 햄찌 키우기 재밌나요?", `${preview ? `<p class="mnote" style="color:#c0503f">👀 운영자 미리보기 · 눌러도 아무것도 안 바뀌어</p>` : ""}
    <div class="rvBox"><span class="rvPet">${sprA(S.breed, false, S.acc)}</span><p>Lv.10 달성을 축하해요! 🎉<br>햄찌 키우기가 마음에 드셨다면 별점을 남겨 주시겠어요?</p>
    <div class="rvStars">${[1, 2, 3, 4, 5].map(n => `<button data-rv="${n}" aria-label="${n}점">★</button>`).join("")}</div></div>
    <div class="mrow"><button class="ghost" id="rvLater">나중에</button></div>`);
  const stars = [...$("mBody").querySelectorAll("[data-rv]")];
  stars.forEach(b => {
    b.onmouseenter = () => stars.forEach(x => x.classList.toggle("on", +x.dataset.rv <= +b.dataset.rv));
    b.onclick = () => {
      const n = +b.dataset.rv; stars.forEach(x => x.classList.toggle("on", +x.dataset.rv <= n)); feel("tap");
      if (!preview && S) { S.rvStar = n; save(); }
      setTimeout(() => {
        if (n >= 4) {
          if (STORE_URL && !preview) { window.open(STORE_URL, "_blank", "noopener"); closeModal(); toast("💗 고마워요! 스토어에 한 줄 남겨 주시면 큰 힘이 돼요"); }
          else { closeModal(); toast("💗 고마워요! 앱이 스토어에 나오면 거기서도 부탁드려요"); }
        } else {
          openModal("🙏 아쉬운 점을 알려 주시겠어요?", `<p class="mnote">어떤 점이 불편하셨는지 알려 주시면 꼭 고쳐 볼게요!</p>
            <div class="mrow"><button class="ghost" id="rvNo">괜찮아요</button><button class="go" id="rvAsk">🙋 의견 보내기</button></div>`);
          $("rvNo").onclick = closeModal; $("rvAsk").onclick = () => { closeModal(); if (!preview) openAsk(); };
        }
      }, 350);
    };
  });
  $("rvLater").onclick = () => { if (!preview && S) { S.rvAsk = 0; S.rvLater = (S.rvLater || 0) + 1; S.rvLaterD = dayKey(); if (S.rvLater >= 2) S.rvAsk = Date.now(); save(); } closeModal(); };
}
// 📲 업데이트 강제 안내: 운영자가 정한 최소 버전보다 옛날이면 화면을 막고 새로고침 (notice/ver)
const APP_BUILD = 6011;   // v57-10부터 숫자 = 큰버전×100 + 작은버전 (57.10이 57.1과 같아지는 문제 · 예전 51.1 같은 값보다 항상 큼)
let minVer = 0, verUnsub = null;
function listenVer() {
  if (verUnsub) return;
  verUnsub = onSnapshot(doc(db, "notice", "ver"), snap => { const d = snap.exists?.() ? snap.data() : null; minVer = d?.on ? +d.minV || 0 : 0; paintForceUpd(); }, () => { });
}
async function hardReload() {
  try { if (S) await flush(); } catch (e) { }
  try { const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch (e) { }
  try { const rs = await navigator.serviceWorker?.getRegistrations(); await Promise.all((rs || []).map(r => r.update().catch(() => { }))); } catch (e) { }
  location.replace(location.pathname + "?r=" + Date.now());
}
function forceUpdHTML(preview) {
  return `<div class="fuBox"><span class="fuPet">${sprA(S?.breed || "golden", false, S?.acc)}</span><h2>📲 새 버전이 나왔어요!</h2>
    <p>지금 버전(${APP_VERSION})으로는 더 이상 이용할 수 없어요 🥲<br>아래 버튼을 누르면 최신 버전으로 바뀌어요. 기록은 그대로 남아 있어요!</p>
    <button class="go big" id="fuGo">🔄 최신 버전으로 업데이트</button>${preview ? `<button class="ghost" id="fuX">미리보기 닫기</button>` : ""}
    <small>계속 이 화면이 보이면 ${IN_APP ? "앱을 완전히 껐다가 다시 켜 주세요 · 플레이 스토어에서 업데이트가 있는지도 확인해 주세요" : "브라우저를 완전히 껐다가 다시 켜 주세요"}</small></div>`;
}
function paintForceUpd(preview) {
  let el = $("forceUpd");
  const need = preview || (minVer > APP_BUILD && !isDev());
  if (!need) { el?.remove(); return; }
  if (!el) { el = document.createElement("div"); el.id = "forceUpd"; document.body.appendChild(el); }
  el.innerHTML = forceUpdHTML(preview);
  $("fuGo").onclick = () => preview ? toast("👀 미리보기라 새로고침 안 해") : hardReload();
  if ($("fuX")) $("fuX").onclick = () => el.remove();
}
setTimeout(listenVer, 0);
async function setMinVer(v) {
  try { await setDoc(doc(db, "notice", "ver"), { text: "minVer", kind: "update", on: v > 0, minV: v, t: Date.now() }); toast(v > 0 ? `📲 v${v} 미만은 업데이트하라고 막을게` : "📲 강제 업데이트 껐어"); }
  catch (e) { console.error(e); toast("실패… Firestore 규칙을 확인해줘"); }
}

/* =========================================================
   v50 ✨ 애니메이션 모음: 밥 먹기 · 걷기 2프레임(발) · 혼잣놀이 · 레벨 업 · 선물 상자 · 가구 뿅 · 물고기 점프 ·
   코인/씨앗 날아가기 · 도시 버스 · 로딩 · 빈 화면 일러스트  (설정 🐢 움직임 줄이기면 대부분 건너뜀)
   ========================================================= */
const calm = () => document.documentElement.classList.contains("lessMotion") || matchMedia("(prefers-reduced-motion: reduce)").matches;
// 🍽 밥 먹기: 볼 빵빵 + 오물오물
function eatFx() {
  const h = $("ham"); if (!h || S?.sleeping) return;
  if (!h.querySelector(".cheeks")) h.insertAdjacentHTML("beforeend", `<span class="cheeks"><i></i><i></i></span>`);
  h.classList.remove("eating"); void h.offsetWidth; h.classList.add("eating");
  clearTimeout(eatFx.t); eatFx.t = setTimeout(() => h.classList.remove("eating"), 1900); feel("eat"); setMood("happy", 2000);
}
// 🐾 걷기 발 (2프레임)
function ensureFeet() { const h = $("ham"); if (h && !h.querySelector(".feet")) h.insertAdjacentHTML("beforeend", `<span class="feet"><i></i><i></i></span>`); }
// 💤 심심할 때 혼잣놀이
const IDLES = [["yawn", 1800, "하암~"], ["stretch", 1600, "으쌰!"], ["groom", 1800, "✨"], ["spin", 1200, "♪"], ["hop", 1300, "♪"], ["look", 2000, "❔"]];
function idlePlay(done) {
  const h = $("ham"); if (!h || calm()) return done();
  const [k, ms, txt] = IDLES[Math.floor(Math.random() * IDLES.length)];
  h.classList.add("idle-" + k); if (txt) fx(txt);
  setTimeout(() => { h.classList.remove("idle-" + k); done(); }, ms);
}
// 🎉 레벨 업
function lvUpFx(L) {
  if (!S) return;
  const o = document.createElement("div"); o.className = "lvFx";
  const conf = calm() ? "" : Array.from({ length: 28 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${["#ff7f6b", "#ffd04a", "#4fbfa4", "#7cc6f0", "#c9a6f0", "#ff9fb2"][i % 6]};animation-delay:${Math.random() * .4}s;animation-duration:${1.4 + Math.random()}s;transform:rotate(${Math.random() * 360}deg)"></i>`).join("");
  o.innerHTML = `<div class="lvConf">${conf}</div><div class="lvBox"><span class="lvPet">${sprA(S.breed, false, S.acc)}</span><b>LEVEL UP!</b><em>Lv.${L}</em></div>`;
  o.onclick = () => o.remove(); document.body.appendChild(o); feel("lvup"); setMood("shock", 1500); setTimeout(() => setMood("happy", 2500), 1500);
  setTimeout(() => o.classList.add("out"), 2300); setTimeout(() => o.remove(), 2800);
}
// 🎁 선물 상자 열기 (한꺼번에 여러 개 받으면 하나로 합침)
let giftQ = [], giftT = 0;
function giftFx(lines) {
  if (!lines?.length) return;
  giftQ.push(...lines); clearTimeout(giftT);
  giftT = setTimeout(() => {
    const ls = [...new Set(giftQ)].slice(0, 6); giftQ = [];
    const o = document.createElement("div"); o.className = "gfFx" + (calm() ? " calm" : "");
    o.innerHTML = `<div class="gfBox"><span class="gfLid"></span><span class="gfBody"></span><span class="gfRib"></span></div><div class="gfOut">${ls.map((l, i) => `<p style="animation-delay:${.9 + i * .12}s">${esc(l)}</p>`).join("")}</div><small>눌러서 닫기</small>`;
    o.onclick = () => o.remove(); document.body.appendChild(o); feel("gift"); setMood("shock", 1800);
    setTimeout(() => o.classList.add("out"), 3400); setTimeout(() => o.remove(), 3900);
  }, 250);
}
// 🪙🌻 v50-4: 날아가기 대신 — 위쪽 칩 옆에 "+N" 이 천천히 떠올랐다 사라짐 (짧은 시간 안에 여러 번 받으면 합쳐서)
const gainPop = {};
function flyFx(kind, n) {
  if (!S || n <= 0 || noFly) return;
  // v58-33: 메인 화면에서만 둥실 (낚시·업적·상점·도시·광장 같은 다른 페이지에선 아래 알림만)
  if (!$("modal").hidden || cityOn || plazaOn || document.body.classList.contains("editing") || $("game")?.hidden || document.querySelector(".gOv:not([hidden]), #gameOv:not([hidden])")) return;
  const tgt = kind === "coin" ? $("coinChip") : $("seeds");
  if (!tgt || tgt.hidden || !tgt.offsetParent) return;
  const g = gainPop[kind];
  if (g && g.el.isConnected && Date.now() - g.t < 700) { g.n += n; g.t = Date.now(); g.el.firstChild.textContent = "+" + g.n.toLocaleString() + " "; return; }
  const r = tgt.getBoundingClientRect(), el = document.createElement("div");
  el.className = "gainPop " + kind; el.innerHTML = `<span>+${n.toLocaleString()} </span>${kind === "coin" ? "🪙" : "🌻"}`;
  el.style.left = (r.left + r.width / 2) + "px"; el.style.top = (r.bottom + 4) + "px";
  document.body.appendChild(el); gainPop[kind] = { el, n, t: Date.now() };
  tgt.classList.remove("bump"); void tgt.offsetWidth; tgt.classList.add("bump"); feel(kind === "coin" ? "coin" : "seed");
  setTimeout(() => el.remove(), calm() ? 1200 : 2000);
}
// 🛋 가구 뿅
let decoReady = false;
function decoPop(el) { if (!decoReady) return; feel("pop"); if (calm()) return; el.classList.add("decoPop"); el.insertAdjacentHTML("beforeend", `<span class="dust"><i></i><i></i><i></i><i></i></span>`); setTimeout(() => { el.classList.remove("decoPop"); el.querySelector(".dust")?.remove(); }, 900); }
// 🚌 도시 갈 때 버스
const BUS_SVG = () => art(40, 22, ({ R, E }) => {
  R(1, 3, 38, 16, "y"); R(1, 3, 38, 5, "Y"); for (const x of [5, 13, 21, 29]) R(x, 7, x + 5, 11, "w"); R(34, 7, 37, 14, "w");
  R(1, 13, 38, 14, "o"); E(9, 18, 3.4, 3.4, "k"); E(31, 18, 3.4, 3.4, "k"); E(9, 18, 1.4, 1.4, "s"); E(31, 18, 1.4, 1.4, "s"); R(38, 12, 39, 13, "h");
}, { y: "#ffcf3f", Y: "#ffe27a", w: "#bfe8ff", o: "#ef9f5c", k: "#3a2a30", s: "#c9ccd4", h: "#fff2a8" });
function busFx(go) {
  sfx("bus");
  if (calm()) return go();
  const o = document.createElement("div"); o.className = "busFx";
  o.innerHTML = `<div class="busRoad"></div><div class="busCar">${BUS_SVG()}<span class="busPet">${sprA(S.breed, false, S.acc)}</span></div><b class="busTxt">🏙 도시로 출발!</b>`;
  document.body.appendChild(o);
  // v50-5: 버스가 다 지나간 뒤(화면 가린 채로) 도시를 그리고, 그다음 천천히 걷기 → 버벅임 없음
  setTimeout(() => { go(); requestAnimationFrame(() => requestAnimationFrame(() => o.classList.add("out"))); }, 2600); setTimeout(() => o.remove(), 3300);
}
// 😢 빈 화면 일러스트
const emptyArt = (msg, extra = "") => `<div class="emptyArt"><span class="eaPet">${sprA(S?.breed || "golden", true, S?.acc)}<i>💧</i></span><p>${msg}</p>${extra}</div>`;

/* =========================================================
   v49 📔 햄찌 일기장 · 📸 성장 앨범 · 📖 주민 이야기 · 🗳 마을 투표함 · 👓 보기 설정
   ========================================================= */
// 하루 활동 카운트 (일기장) + 전체 누적 (주민 이야기 진행)
const DIA_KEEP = 60;
function diaryAdd(k, n = 1) {
  if (!S) return;
  const dk = dayKey(), d = { ...(S.dia || {}) };
  d[dk] = { ...(d[dk] || {}), [k]: ((d[dk] || {})[k] || 0) + n };
  const keys = Object.keys(d).sort(); while (keys.length > DIA_KEEP) delete d[keys.shift()];
  S.dia = d; S.stc = { ...(S.stc || {}), [k]: ((S.stc || {})[k] || 0) + n };
}
const DIA_LINE = {
  feed: n => `밥을 ${n}번 먹었다. 냠냠 배불러 🌻`, pet: n => `${n}번이나 쓰다듬어 줬다. 기분 최고 🤍`, clean: () => `집이 반짝반짝 깨끗해졌다 ✨`,
  game: n => `미니게임을 ${n}판 했다. 재밌었다! 🎮`, quiz: () => `OX 퀴즈를 풀었다. 똑똑해진 기분 ⭕`, explore: () => `멀리 탐험을 다녀왔다 🎒`,
  fish: n => `물고기를 ${n}마리나 낚았다 🎣`, rare: () => `반짝반짝 희귀한 물고기를 낚았다!! ✨`, sell: () => `물고기를 팔아서 코인을 벌었다 🪙`, cook: () => `맛있는 생선 요리를 먹었다 🍳`,
  city: () => `도시에 놀러 갔다 🏙`, plaza: () => `광장에서 친구들을 만났다 🌳`, visit: n => `친구 집에 ${n}번 놀러 갔다 🏠`, note: () => `친구한테 한마디를 남겼다 📮`,
  shop: () => `새 물건을 샀다! 🛍`, water: () => `텃밭에 물을 줬다. 쑥쑥 자라라 💧`, req: n => `마을 주민 부탁을 ${n}개 들어줬다 🏘`, cal: () => `출석 도장을 쾅! 찍었다 📅`,
  wear: () => `새 옷을 입어봤다. 어울리나? 🎀`, deco: () => `방을 새로 꾸몄다 🎨`, move: () => `가구 자리를 옮겼다 🖐`, bank: () => `은행에 다녀왔다 🏦`
};
const DIA_ORDER = ["feed", "pet", "clean", "game", "quiz", "explore", "fish", "rare", "sell", "cook", "city", "plaza", "visit", "note", "shop", "water", "req", "cal", "wear", "deco", "move", "bank"];
function diaryText(dk) {
  const c = (S.dia || {})[dk] || {}, total = Object.values(c).reduce((a, b) => a + b, 0), me = S.owner || "주인";
  const y = +dk.slice(0, 4), m = +dk.slice(4, 6), d = +dk.slice(6, 8), dow = "일월화수목금토"[new Date(y, m - 1, d).getDay()];
  const guests = (S.guestbook || []).filter(g => { const t = new Date(g.t); return t.getFullYear() === y && t.getMonth() + 1 === m && t.getDate() === d; });
  const lines = DIA_ORDER.filter(k => c[k]).map(k => DIA_LINE[k](c[k]));
  [...new Map(guests.map(g => [g.owner + g.name, g])).values()].slice(0, 2).forEach(g => lines.push(`${g.owner}네 ${g.name}${ig(g.name)} 놀러 왔다! 반가웠다 🐾`));
  const open = !total && !guests.length ? "" : total > 25 ? "오늘은 정말 바쁜 하루였다!" : total > 10 ? "오늘도 알찬 하루를 보냈다." : "오늘은 느긋한 하루였다.";
  const close = !total && !guests.length ? `오늘은 ${me}${hasBat(me) ? "이" : "가"} 안 와서 하루 종일 낮잠만 잤다… 내일은 꼭 놀아줘 💤`
    : total > 15 ? `${me}랑 보낸 오늘, 최고였다! 내일도 같이 놀자 💕` : `${me}${hasBat(me) ? "이" : "가"} 와줘서 좋았다. 내일도 기다릴게 🌙`;
  return { date: `${m}월 ${d}일 ${dow}요일`, open, lines, close, total };
}
let diaryDay = null;
function openDiary(dk) {
  if (!S) return;
  const days = Object.keys(S.dia || {}).sort(), td = dayKey();
  if (!days.includes(td)) days.push(td);
  diaryDay = dk || (days.includes(diaryDay) ? diaryDay : td);
  const i = days.indexOf(diaryDay), t = diaryText(diaryDay);
  openModal("📔 햄찌 일기장", `<div class="dia"><div class="diaHead"><button class="ghost" id="diaPrev" ${i <= 0 ? "disabled" : ""}>‹</button><b>${t.date}</b><button class="ghost" id="diaNext" ${i >= days.length - 1 ? "disabled" : ""}>›</button></div>
    <div class="diaPage"><div class="diaWho">${spr(S.breed)}<span>${esc(S.name)}의 일기</span></div>
      ${t.open ? `<p>${t.open}</p>` : ""}${t.lines.map(l => `<p>${esc(l)}</p>`).join("")}<p class="diaEnd">${esc(t.close)}</p></div>
    <p class="mnote">하루 동안 한 일을 ${esc(S.name)}${ig(S.name)} 일기로 써줘 · 최근 ${DIA_KEEP}일까지 볼 수 있어</p></div>`);
  $("diaPrev").onclick = () => openDiary(days[i - 1]); $("diaNext").onclick = () => openDiary(days[i + 1]);
}

// 📸 성장 앨범: 특별한 순간이 오면 그때 모습을 사진으로 남기기
const ALBUM = [
  ["born", "🏠", "우리 집에 온 날", () => true], ["lv5", "⭐", "Lv.5 달성", () => lvl(S.exp).l >= 5], ["lv10", "🌟", "Lv.10 달성", () => lvl(S.exp).l >= 10],
  ["lv20", "💫", "Lv.20 달성", () => lvl(S.exp).l >= 20], ["lv30", "👑", "Lv.30 달성", () => lvl(S.exp).l >= 30],
  ["fish1", "🎣", "첫 물고기", () => Object.keys(S.fish || {}).length > 0], ["fish10", "🐟", "물고기 10종 모으기", () => Object.keys(S.fish || {}).length >= 10],
  ["legend", "🌟", "첫 전설 물고기", () => FISH.some(f => f.r === "전설" && S.fish?.[f.k])], ["tank", "🐠", "첫 어항", () => (S.owned || []).includes("aquarium")],
  ["cup", "🏆", "낚시 대회 첫 상", () => !!S.cupGot], ["friend1", "👫", "첫 친구", () => (S.friends || []).length > 0], ["friend10", "🎉", "친구 10명", () => (S.friends || []).length >= 10],
  ["deco1", "🛋", "첫 가구", () => (S.owned || []).length > 0], ["acc1", "🎀", "첫 옷", () => (S.accOwned || []).length > 0], ["cage2", "🏗", "집 넓히기", () => (S.cage || 1) >= 2],
  ["pet2", "🐣", "둘째가 생긴 날", () => !!S.pet2], ["baby", "🍼", "아기가 태어난 날", () => kids().length > 0], ["grad", "🎓", "새내기 졸업", () => !!S.tut?.grad],
  ["streak7", "📅", "7일 연속 출석", () => (S.streak || 0) >= 7], ["badge10", "🏅", "뱃지 10개", () => (S.badges || 0) >= 10], ["coin500", "🪙", "코인 500개", () => (S.coins || 0) >= 500],
  ["story1", "📖", "첫 주민 이야기 완성", () => Object.values(S.story || {}).some(x => x.done)]
];
function albumCheck() {
  if (!S) return;
  const al = { ...(S.album || {}) }, first = !Object.keys(al).length; let add = null;
  for (const [k, , n, ok] of ALBUM) { if (al[k]) continue; let hit = false; try { hit = ok(); } catch (e) { } if (!hit) continue;
    al[k] = { t: k === "born" ? (S.born || Date.now()) : Date.now(), b: S.breed, a: { ...(S.acc || {}) }, n: S.name, lv: lvl(S.exp).l }; add = add || n; }
  if (add) { S.album = al; if (!first) setTimeout(() => toast(`📸 성장 앨범에 새 사진: ${add}`), 900); }   // 처음 열 땐 한꺼번에 채우기만 (알림 X)
}
function openAlbum() {
  if (!S) return;
  albumCheck();
  const al = S.album || {}, n = ALBUM.filter(([k]) => al[k]).length;
  openModal("📸 성장 앨범", `<p class="mnote">특별한 순간마다 그때 모습을 사진으로 남겨둬 · <b>${n} / ${ALBUM.length}</b>장</p>
    <div class="albGrid">${ALBUM.map(([k, i, t]) => { const v = al[k];
      return v ? `<div class="albCard"><span class="albPic">${sprA(v.b, false, v.a)}<i>${i}</i></span><b>${t}</b><small>${new Date(v.t).toLocaleDateString("ko-KR", { year: "2-digit", month: "numeric", day: "numeric" })} · ${esc(v.n)} Lv.${v.lv}</small></div>`
        : `<div class="albCard no"><span class="albPic">❔</span><b>${t}</b><small>아직이야</small></div>`; }).join("")}</div>`);
}

// 📖 주민 이야기: 주민마다 4단계 · 단계마다 씨앗 · 다 하면 그 주민 한정 가구
const STORIES = {
  post: { npc: 0, t: "잃어버린 편지", reward: "postbox", steps: [
    ["바람에 편지가 날아가 버렸어! 광장에 떨어졌을지도 몰라. 한 번 가 볼래?", "plaza", 1],
    ["광장엔 없네… 친구 집 두 곳에 혹시 날아갔는지 물어봐 줄래?", "visit", 2],
    ["찾았다! 편지 주인한테 한마디 남겨서 알려 줘", "note", 1],
    ["고마워라~ 우체국 앞 꽃밭에도 물 좀 줄래? (텃밭 물 주기 2번)", "water", 2]] },
  fish: { npc: 2, t: "전설의 물고기를 찾아서", reward: "lighthouse", steps: [
    ["전설의 물고기를 찾으려면 실력부터! 물고기 5마리 낚아 와", "fish", 5],
    ["좋아! 잡은 물고기 3마리를 팔아서 낚시 경비를 모으자", "sell", 3],
    ["이제 진짜야. 반짝이는 희귀 물고기를 한 마리 낚아 봐!", "rare", 1],
    ["대단해! 축하 파티로 생선 요리 한 번 해 먹자", "cook", 1]] },
  snack: { npc: 3, t: "할머니 생일 파티", reward: "bdaycake", steps: [
    ["우체국장 할머니 생일이래! 케이크 만들 힘이 나게 미니게임 2판 같이 놀자", "game", 2],
    ["케이크 맛보기 담당이 배가 고프면 안 돼~ 우리 아이 밥 3번 챙겨 줘", "feed", 3],
    ["파티 장식이 필요해. 상점에서 아무거나 하나 사 와 줄래?", "shop", 1],
    ["마지막으로 케이크 재료값! 씨앗 50개만 보태 줄래?", "give:seeds", 50]] }
};
const STORY_STEP_RW = 15, STORY_DONE_RW = 40;
const stGet = id => (S.story || {})[id] || null;
const stProg = id => { const q = stGet(id), st = STORIES[id]; if (!q || q.done) return 0; const [, k, g] = st.steps[q.step]; return k.startsWith("give:") ? 0 : Math.min(g, ((S.stc || {})[k] || 0) - (q.base || 0)); };
const stReady = id => { const q = stGet(id), st = STORIES[id]; if (!q || q.done) return false; const [, k, g] = st.steps[q.step]; return k.startsWith("give:") ? S.seeds >= g : stProg(id) >= g; };
function stStart(id, step) { const k = STORIES[id].steps[step][1]; S.story = { ...(S.story || {}), [id]: { step, base: k.startsWith("give:") ? 0 : ((S.stc || {})[k] || 0), done: false } }; }
function openStories() {
  if (!S) return;
  openModal("📖 주민 이야기", `<p class="mnote">마을 주민들의 이야기를 도와주면 단계마다 🌻 ${STORY_STEP_RW} · 다 끝내면 🪙 ${STORY_DONE_RW} + 그 주민 한정 가구!</p>
    <div class="stList">${Object.entries(STORIES).map(([id, st]) => { const N = NPCS[st.npc], q = stGet(id), D = decoOf(st.reward);
      const stepTxt = !q ? "" : q.done ? `<p class="stDone">✅ 이야기 끝! ${D.n} 받았어</p>` : (() => { const [txt, k, g] = st.steps[q.step], give = k.startsWith("give:");
        return `<p class="stSay">💬 “${txt}”</p><div class="stBar"><span class="mp"><i style="width:${give ? Math.min(100, S.seeds / g * 100) : stProg(id) / g * 100}%"></i></span><b>${give ? `🌻 ${Math.min(S.seeds, g)}/${g}` : `${stProg(id)}/${g}`}</b></div>
          ${stReady(id) ? `<button class="go" data-stdo="${id}">${give ? `🌻 ${g}개 건네주기` : `✅ ${q.step + 1}단계 끝내기`}</button>` : ""}`; })();
      return `<div class="stCard${q?.done ? " done" : ""}"><div class="stTop"><span class="stNpc">${N.i}</span><div><b>${N.n}</b><small>「${st.t}」 · ${q ? (q.done ? "4 / 4" : `${q.step + 1} / 4단계`) : "아직 안 들음"}</small></div><span class="stRw">${prop(st.reward)}</span></div>
        ${q ? stepTxt : `<button class="ghost" data-stgo="${id}">💬 이야기 들어보기</button>`}</div>`; }).join("")}</div>`);
  $("mBody").querySelectorAll("[data-stgo]").forEach(b => b.onclick = () => { stStart(b.dataset.stgo, 0); save(true); openStories(); });
  $("mBody").querySelectorAll("[data-stdo]").forEach(b => b.onclick = () => {
    const id = b.dataset.stdo, st = STORIES[id], q = stGet(id); if (!stReady(id)) return;
    const [, k, g] = st.steps[q.step]; if (k === "give:seeds") addSeeds(-g, "story");
    addSeeds(STORY_STEP_RW, "story");
    if (q.step + 1 >= st.steps.length) {
      S.story = { ...S.story, [id]: { ...q, done: true } }; addCoins(STORY_DONE_RW, "story");
      S.owned = [...new Set([...(S.owned || []), st.reward])]; S.deco = [...new Set([...(S.deco || []), st.reward])];
      addLog(`📖 「${st.t}」 이야기 완성! 🪙+${STORY_DONE_RW} · ${decoOf(st.reward).n}`); toast(`📖 「${st.t}」 완성! ${decoOf(st.reward).n}를 방에 놓았어`);
      renderDeco(); render(); save(true); askPlaceNow(st.reward, openStories); return;
    }
    stStart(id, q.step + 1); addLog(`📖 「${st.t}」 ${q.step + 1}단계 완료 🌻+${STORY_STEP_RW}`); toast(`📖 ${q.step + 1}단계 완료! 🌻+${STORY_STEP_RW}`);
    render(); save(true); openStories();
  });
}

// 🗳 마을 투표함: 운영자가 질문 올리면 다 같이 투표 · polls/{id} = { q, opts[], start, end, on, t } · polls/{id}/v/{uid} = { o, t }
let polls = [], pollsAt = 0;
async function loadPolls(force) {
  if (!db || !uid || (!force && Date.now() - pollsAt < 6e5)) return polls;
  try { polls = (await getDocs(query(collection(db, "polls"), orderBy("t", "desc"), limit(12)))).docs.map(d => ({ id: d.id, ...d.data() })); pollsAt = Date.now(); } catch (e) { console.error(e); }
  try { paintBell(); } catch (e) { }
  return polls;
}
const pollLive = p => p.on !== false && Date.now() >= (p.start || 0) && Date.now() <= p.end;
const pollNew = () => polls.filter(p => pollLive(p) && !(S?.pollVoted || []).includes(p.id)).length;
async function openPolls() {
  if (!S) return;
  openModal("🗳 마을 투표함", `<p class="mnote">불러오는 중…</p>`);
  await loadPolls(true);
  const show = polls.filter(p => pollLive(p) || (p.end < Date.now() && Date.now() - p.end < 14 * 864e5));
  const res = {}, mine = {};
  await Promise.all(show.map(async p => { try { const vs = (await getDocs(collection(db, "polls", p.id, "v"))).docs; res[p.id] = p.opts.map((_, i) => vs.filter(v => v.data().o === i).length); const m = vs.find(v => v.id === uid); if (m) mine[p.id] = m.data().o; } catch (e) { console.error(e); res[p.id] = p.opts.map(() => 0); } }));
  const voted = new Set([...(S.pollVoted || []), ...Object.keys(mine)]); S.pollVoted = [...voted].slice(-30);
  if ($("mTitle").textContent !== "🗳 마을 투표함") return;
  $("mBody").innerHTML = show.length ? `<p class="mnote">운영자가 올린 질문에 투표해줘! 한 사람 한 표 · 끝나기 전엔 바꿀 수 있어</p><div class="pollList">${show.map(p => { const live = pollLive(p), r = res[p.id] || [], tot = r.reduce((a, b) => a + b, 0), my = mine[p.id], seeRes = !live || my != null;
      return `<div class="pollCard${live ? "" : " end"}"><b class="pollQ">${esc(p.q)}</b><small>${live ? `⏰ ${Math.max(1, Math.ceil((p.end - Date.now()) / 864e5))}일 남음` : "✅ 투표 끝"} · ${tot}명 참여</small>
        <div class="pollOpts">${p.opts.map((o, i) => { const pc = tot ? Math.round(r[i] / tot * 100) : 0;
          return `<button class="pollOpt${my === i ? " on" : ""}" data-pv="${p.id}" data-po="${i}" ${live ? "" : "disabled"}>${seeRes ? `<i style="width:${pc}%"></i>` : ""}<span>${my === i ? "✅ " : ""}${esc(o)}</span>${seeRes ? `<em>${pc}% · ${r[i]}표</em>` : ""}</button>`; }).join("")}</div></div>`; }).join("")}</div>`
    : emptyArt("지금 열린 투표가 없어. 운영자가 새 투표를 올리면 🔔 알림으로 알려줄게!");
  $("mBody").querySelectorAll("[data-pv]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await setDoc(doc(db, "polls", b.dataset.pv, "v", uid), { o: +b.dataset.po, t: Date.now() }); S.pollVoted = [...new Set([...(S.pollVoted || []), b.dataset.pv])].slice(-30); save(); toast("🗳 투표 완료!"); }
    catch (e) { console.error(e); toast("투표 실패… (Firestore 규칙을 새로 게시했는지 확인)"); }
    openPolls(); paintBell();
  });
  save(); paintBell();
}
async function openPollAdmin() {
  if (!isDev()) return;
  await loadPolls(true);
  openModal("🗳 투표 관리", `<div class="pollForm"><label>질문<input id="plQ" maxlength="60" placeholder="예: 다음에 나올 가구는?"></label>
      ${[0, 1, 2, 3].map(i => `<label>보기 ${i + 1}${i > 1 ? " (선택)" : ""}<input class="plO" maxlength="30" placeholder="${["🛋 소파 세트", "🌿 정원 세트", "", ""][i]}"></label>`).join("")}
      <label>기간<select id="plD">${[1, 3, 5, 7, 14].map(d => `<option value="${d}" ${d === 3 ? "selected" : ""}>${d}일</option>`).join("")}</select></label>
      <button class="go" id="plGo">🗳 투표 올리기</button></div>
    <h4 class="fiH">올린 투표</h4>
    <ul class="glList">${polls.length ? polls.map(p => `<li class="glItem"><div><b>${esc(p.q)}</b> <small>${pollLive(p) ? "🟢 진행 중" : p.on === false ? "⏸ 닫음" : "✅ 끝"} · ~${new Date(p.end).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}</small></div><small>${p.opts.map(esc).join(" / ")}</small>
      <div class="mrow" style="justify-content:flex-start"><button class="ghost" data-plc="${p.id}">${p.on === false ? "다시 열기" : "닫기"}</button><button class="ghost danger" data-pld="${p.id}">삭제</button></div></li>`).join("") : `<li class="mnote">아직 없어</li>`}</ul>`);
  $("plGo").onclick = async () => {
    const q = $("plQ").value.trim(), opts = [...document.querySelectorAll(".plO")].map(x => x.value.trim()).filter(Boolean);
    if (!q || opts.length < 2) { toast("질문이랑 보기 2개 이상 적어줘"); return; }
    const now = Date.now();
    try { await addDoc(collection(db, "polls"), { q: q.slice(0, 60), opts: opts.slice(0, 4).map(o => o.slice(0, 30)), start: now, end: now + (+$("plD").value) * 864e5, on: true, t: now }); toast("🗳 투표를 올렸어!"); openPollAdmin(); }
    catch (e) { console.error(e); toast("실패… Firestore 규칙을 새로 게시했는지 확인"); }
  };
  $("mBody").querySelectorAll("[data-plc]").forEach(b => b.onclick = async () => { const p = polls.find(x => x.id === b.dataset.plc); try { await updateDoc(doc(db, "polls", p.id), { on: p.on === false }); } catch (e) { console.error(e); } openPollAdmin(); });
  $("mBody").querySelectorAll("[data-pld]").forEach(b => b.onclick = async () => { if (!confirm("이 투표를 지울까? (투표 기록은 남아도 안 보여)")) return; try { await deleteDoc(doc(db, "polls", b.dataset.pld)); } catch (e) { console.error(e); } openPollAdmin(); });
}

// 👓 보기 설정 (이 기기에만): 글자 크기 · 움직임 줄이기 · 진한 글씨·테두리
const VIEW_FS = [["s", "작게"], ["m", "보통"], ["l", "크게"], ["xl", "아주 크게"]];
let viewPref = { fs: "m", motion: false, hc: false, sfx: true, vol: 60, vib: true, vibS: "m" };   // v51 소리·진동
try { viewPref = { ...viewPref, ...JSON.parse(localStorage.getItem("viewPref") || "{}") }; } catch (e) { }
function applyView() {
  const h = document.documentElement;
  VIEW_FS.forEach(([k]) => h.classList.toggle("fs-" + k, viewPref.fs === k && k !== "m"));
  h.classList.toggle("lessMotion", !!viewPref.motion); h.classList.toggle("hiCon", !!viewPref.hc);
  try { localStorage.setItem("viewPref", JSON.stringify(viewPref)); } catch (e) { }
}
applyView();

/* v48-2 👀 운영자: 새내기 7일 미션 미리보기 (내 데이터 안 바뀜) */
function openTutPreview(day = 0) {
  const d = TUT_DAYS[day];
  openModal("🐣 새내기 7일 미션 (미리보기)", `<p class="mnote">👀 미리보기야 · 새로 입양한 친구는 입양한 날부터 하루에 1일차씩 열려 (12/15 이후 입양한 계정만)</p>
    <div class="missions tutBox"><h3>🐣 새내기 7일 미션 <small>${day}/7 · ${day + 1}일차</small></h3>
      <div class="tutDays">${TUT_DAYS.map((_, j) => `<button data-pv="${j}" class="${j === day ? "on " : ""}${j < day ? "got" : ""}">${j < day ? "✅" : j + 1}</button>`).join("")}</div>
      <p class="tutT"><b>${day + 1}일차 · ${d.t}</b></p>
      <ul>${d.m.map(([, n, g], i) => { const v = i === 0 ? g : 0, ok = v >= g; return `<li class="${ok ? "ok" : ""}"><span>${ok ? "✅" : "⬜"} ${n}</span><span class="mp"><i style="width:${v / g * 100}%"></i></span><b>${v}/${g}</b></li>`; }).join("")}</ul>
      <p class="tutHint">${day + 1}일차 선물: ${tutRwTxt(day)}</p></div>
    <h4 class="fiH">🎓 7일 다 하면 졸업 선물</h4>
    <div class="tutGrad"><span>${sprA(S.breed, false, { ...(S.acc || {}), hat: "sprout" })}</span><p><b>🌱 새싹 머리띠</b> + <b>🪴 새싹 화분</b> (한정 가구) + 🪙 ${TUT_GRAD.c}<br><small>졸업하면 바로 씌워주고 방에 놓아줘</small></p><span class="tgPot">${prop("sproutpot")}</span></div>`);
  $("mBody").querySelectorAll("[data-pv]").forEach(b => b.onclick = () => openTutPreview(+b.dataset.pv));
}
/* v48 🐣 새내기 7일 미션: 처음 7일 동안 하루에 하나씩 열리는 미션 3개 · 다 하면 졸업 선물 (새싹 머리띠)
   S.tut = { start: 시작 시각, p: { 미션키: 횟수 }, got: [받은 날 번호], grad: 졸업 여부 } */
const TUT_DAYS = [
  { t: "🍼 기본 돌보기", m: [["feed", "밥 주기", 1], ["pet", "쓰다듬기", 3], ["clean", "청소하기", 1]] },
  { t: "🎮 같이 놀기",   m: [["game", "미니게임 하기", 1], ["quiz", "OX 퀴즈 풀기", 1], ["explore", "탐험 보내기", 1]] },
  { t: "🏙 도시 구경",   m: [["city", "도시 가보기", 1], ["shop", "상점에서 사기", 1], ["wear", "옷장에서 옷 입히기", 1]] },
  { t: "🎣 낚시 배우기", m: [["fish", "물고기 낚기", 3], ["sell", "물고기 팔기", 1], ["cook", "물고기 요리하기", 1]] },
  { t: "🏠 방 꾸미기",   m: [["deco", "가구 놓기/치우기", 1], ["move", "위치 옮기기 해보기", 1], ["water", "텃밭에 물 주기", 1]] },
  { t: "👫 친구 사귀기", m: [["plaza", "광장 가보기", 1], ["visit", "친구 집 놀러가기", 1], ["note", "친구에게 한마디", 1]] },
  { t: "🏘 마을 생활",   m: [["req", "주민 의뢰 들어주기", 1], ["cal", "출석 도장 찍기", 1], ["bank", "은행 가보기", 1]] }
];
const TUT_RW = { s: 30, c: 10, x: 20 }, TUT_GRAD = { c: 80, acc: "sprout", deco: "sproutpot" };
// v57 🎁 새내기 꾸러미 강화: 날마다 조금씩 커지는 선물 · 3일차 ⚡ 기운 가득 · 7일차 졸업 (🌱 새싹 머리띠 + 🪴 새싹 화분 한정 가구 + 🪙 80)
const TUT_RWD = [{ s: 30, c: 10, x: 20 }, { s: 40, c: 10, x: 20 }, { s: 40, c: 15, x: 25, en: 30 }, { s: 50, c: 15, x: 25 }, { s: 50, c: 20, x: 30 }, { s: 60, c: 25, x: 30 }, { s: 80, c: 30, x: 40 }];
const tutRwTxt = i => { const r = TUT_RWD[i]; return `🌻 +${r.s} · 🪙 +${r.c} · ⭐ +${r.x}${r.en ? ` · ⚡ 기운 +${r.en}` : ""}`; };
const TUT_FROM = new Date("2026-12-15T00:00:00+09:00").getTime();   // 이 날 이후 입양한 새 친구만 자동으로
const tutOn = () => !!S?.tut && !S.tut.grad;
const tutDayNow = () => S?.tut ? Math.min(7, Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(S.tut.start).setHours(0, 0, 0, 0)) / 864e5) + 1) : 0;
const tutDone = i => TUT_DAYS[i].m.every(([k, , g]) => (S.tut.p?.[k] || 0) >= g);
function tutInit() {
  if (S.tut || acctBorn(S) < TUT_FROM) return;
  S.tut = { start: Date.now(), p: {}, got: [], grad: false };
}
// v58-40 🎁 12/15 전에 온 친구: 새내기 미션 대신 미션 보상(7일치 + 졸업 선물)을 한 번에
const tutOldReady = () => !!S && !!uid && !S.tut && !S.tutOld && !!acctBorn(S) && acctBorn(S) < TUT_FROM;
function tutOldGift(tries = 0, force = false) {
  if (!tutOldReady()) return;
  if (!force && !$("modal").hidden || cityOn || plazaOn || document.body.classList.contains("editing")) { if (tries < 20) setTimeout(() => tutOldGift(tries + 1), 5000); return; }
  const tot = { s: TUT_RWD.reduce((a, r) => a + r.s, 0), c: 200, x: 200 };   // v58-42: 코인 200 · 경험치 200 (씨앗은 7일치 합 350)
  openModal("🐣 새내기 선물 도착!", `<div class="toG"><p class="toH">먼저 와준 친구에게<br><b>새내기 미션 보상</b>을 한 번에 줄게 💛</p>
    <div class="toNums"><span><i class="toI">🌻</i><b>+${tot.s}</b><small>씨앗</small></span><span><i class="toI">🪙</i><b>+${tot.c}</b><small>코인</small></span><span><i class="toI">⭐</i><b>+${tot.x}</b><small>경험치</small></span></div>
    <div class="toIts"><span><i>${prop(TUT_GRAD.deco)}</i><small>새싹 화분<br>한정 가구</small></span><span><i class="toHat">🌱</i><small>새싹 머리띠<br>한정 옷</small></span><span><i class="toHat">🎓</i><small>업적<br>새내기 졸업생</small></span></div>
    <p class="toS">새내기 7일 미션은 12월 15일 이후 온 친구부터 시작했어</p>
    <div class="mrow"><button class="go big" id="tutOldGet">🎁 선물 받기</button></div></div>`);
  $("tutOldGet").onclick = () => {
    if (S.tutOld || S.tut) { closeModal(); return; }
    S.tutOld = 1; S.tut = { start: Date.now(), p: {}, got: [0, 1, 2, 3, 4, 5, 6], grad: true, old: 1 };
    addSeeds(tot.s, "tut"); addCoins(tot.c, "tut"); gain(tot.x);
    S.accOwned = [...new Set([...(S.accOwned || []), TUT_GRAD.acc])];
    S.owned = [...new Set([...(S.owned || []), TUT_GRAD.deco])];
    addLog(`🎁 새내기 선물! 🌻+${tot.s} 🪙+${tot.c} · 🌱 새싹 머리띠 · 🪴 새싹 화분`);
    toast("🎁 새내기 선물 받았어! 머리띠는 옷장 · 화분은 꾸미기에서 꺼내 써"); menuBack = null; closeModal(); render(); save(true); paintBell();
  };
}
function tut(k, n = 1) {
  try { spAdd(k, n); } catch (e) { }                     // v52 🎫 시즌 패스 별
  try { diaryAdd(k, n); } catch (e) { }                  // v49: 일기장 · 주민 이야기 카운트 (새내기 미션이 끝나도 계속)
  if (!tutOn()) return;
  const open = tutDayNow(); let hit = null;
  TUT_DAYS.forEach((d, i) => { if (i >= open) return; const m = d.m.find(x => x[0] === k); if (m && (S.tut.p[k] || 0) < m[2]) hit = [i, m]; });
  if (!hit) return;
  const [i, m] = hit; S.tut.p = { ...(S.tut.p || {}), [k]: Math.min(m[2], (S.tut.p[k] || 0) + n) };
  if ((S.tut.p[k] || 0) >= m[2]) setTimeout(() => toast(`🐣 새내기 미션: ${m[1]} 완료!${tutDone(i) ? ` · ${i + 1}일차 선물 받으러 가자` : ""}`), 400);
  renderTut(); try { paintBell(); } catch (e) { }
}
let tutView = null;
function renderTut() {
  const box = $("tutBox"); if (!box) return;
  if (!tutOn()) { box.hidden = true; box.innerHTML = ""; return; }
  const open = tutDayNow(), got = new Set(S.tut.got || []);
  if (tutView == null || tutView >= open) tutView = Math.max(0, Math.min(open - 1, TUT_DAYS.findIndex((_, i) => !got.has(i))));
  if (tutView < 0) tutView = open - 1;
  const i = tutView, d = TUT_DAYS[i], done = tutDone(i), allGot = TUT_DAYS.every((_, j) => got.has(j));
  box.hidden = false;
  box.innerHTML = `<h3>🐣 새내기 7일 미션 <small>${got.size}/7 · ${open}일차</small></h3>
    <div class="tutDays">${TUT_DAYS.map((_, j) => `<button data-td="${j}" class="${j === i ? "on " : ""}${got.has(j) ? "got" : j < open ? (tutDone(j) ? "ready" : "") : "lock"}" ${j >= open ? "disabled" : ""}>${got.has(j) ? "✅" : j >= open ? "🔒" : tutDone(j) ? "🎁" : j + 1}</button>`).join("")}</div>
    <p class="tutT"><b>${i + 1}일차 · ${d.t}</b></p>
    <ul>${d.m.map(([k, n, g]) => { const v = Math.min(g, S.tut.p?.[k] || 0), ok = v >= g;
      return `<li class="${ok ? "ok" : ""}"><span>${ok ? "✅" : "⬜"} ${n}</span><span class="mp"><i style="width:${v / g * 100}%"></i></span><b>${v}/${g}</b></li>`; }).join("")}</ul>
    ${got.has(i) ? `<p class="mDone">${i + 1}일차 선물 받았어! ${i + 1 < open ? "다음 날 미션도 해보자 →" : "내일 새 미션이 열려 🌙"}</p>`
      : done ? `<button class="go mClaim" id="tutClaim"><b>🎁 ${i + 1}일차 선물 받기</b><small>${tutRwTxt(i)}${got.size === 6 ? ` · 🎓 졸업 선물 🪙+${TUT_GRAD.c} + 🌱 새싹 머리띠` : ""}</small></button>`
      : `<p class="tutHint">오늘 선물: ${tutRwTxt(i)}<br>7일 다 하면 🎓 <b>🌱 새싹 머리띠 + 🪴 새싹 화분</b>(한정 가구) + 🪙 ${TUT_GRAD.c}</p>`}`;
  box.querySelectorAll("[data-td]").forEach(b => b.onclick = () => { tutView = +b.dataset.td; renderTut(); });
  $("tutClaim")?.addEventListener("click", () => {
    if (got.has(i) || !tutDone(i)) return;
    const rw = TUT_RWD[i] || TUT_RW;
    S.tut.got = [...got, i]; addSeeds(rw.s, "tut"); addCoins(rw.c, "tut"); gain(rw.x); if (rw.en) S.energy = clamp(S.energy + rw.en);
    addLog(`🐣 새내기 ${i + 1}일차 미션 완료! 🌻+${rw.s} 🪙+${rw.c}`);
    if (S.tut.got.length >= 7) {
      S.tut.grad = true; addCoins(TUT_GRAD.c, "tut"); S.accOwned = [...new Set([...(S.accOwned || []), TUT_GRAD.acc])]; S.acc = { ...(S.acc || {}), hat: TUT_GRAD.acc };
      S.owned = [...new Set([...(S.owned || []), TUT_GRAD.deco])]; S.deco = [...new Set([...(S.deco || []), TUT_GRAD.deco])]; try { renderDeco(); } catch (e) { }
      addLog("🎓 새내기 7일 미션 졸업! 🌱 새싹 머리띠 · 🪙+" + TUT_GRAD.c);
      openModal("🎓 새내기 졸업!", `<div class="tkHero" style="width:140px">${sprA(S.breed, false, S.acc)}</div><p class="mnote" style="text-align:center">7일 동안 수고했어! <b>🌱 새싹 머리띠</b>를 씌워주고 <b>🪴 새싹 화분</b>을 방에 놓아줬어 · 🪙 +${TUT_GRAD.c}<br>이제 진짜 햄찌 마을 주민이야 🏘</p><div class="mrow"><button class="go" id="gradOk">고마워!</button></div>`);
      $("gradOk").onclick = closeModal;
    } else toast(`🎁 ${i + 1}일차 선물! ${tutRwTxt(i)}`);
    tutView = null; render(); save(true);
  });
}

/* v47 🔔 알림 모아보기: 할 일(숫자) + 진행 중 소식 + 최근 방명록 */
function bellItems() {
  if (!S) return [];
  const it = [], add = (n, ico, txt, go, cnt = 1) => it.push({ n, ico, txt, go, cnt });
  if (freqIn.length) add(freqIn.length, "👫", `받은 친구 신청 ${freqIn.length}개`, openFriends, freqIn.length);
  if (tutOldReady()) add(1, "🐣", "새내기 선물을 받을 수 있어", () => tutOldGift(0, true));   // v58-43: 안 받고 닫아도 알림에 남기
  if (mailQueue.length) add(mailQueue.length, "📬", `선물함에 선물 ${mailQueue.length}개`, openMailbox, mailQueue.length);
  try { const n = evClaimable(); if (n) add(n, "🎉", `받을 이벤트 선물 ${n}개`, () => openEvents(), n); } catch (e) { }
  try { const sc = spClaimable(); if (sc) add(sc, "🎫", `시즌 패스 보상 ${sc}개를 받을 수 있어요`, openSeason, sc); } catch (e) { }
  if (jobDone()) add(1, "💼", "알바가 끝났어요! 알바비 받기", openJobs);
  try { if (bugCupClaimable()) add(1, "🏆", "곤충 채집 대회 보상을 받을 수 있어요!", openBugCup); } catch (e) { }
  try { opcList.filter(opcLive).forEach(c => add(0, "🏆", `${c.title} 진행 중! · ${opcLeft(c)} 남음`, () => openOpc(c.id), 0)); } catch (e) { }
  if (cupClaimable()) add(1, "🏆", "주말 낚시 대회 보상을 받을 수 있어!", openFishCup);
  if (S.wsSeen !== weekKey()) add(1, "🛍", "이번 주 한정 상점이 새로 바뀌었어", openWeekShop);
  if (!calDone()) add(1, "📅", "오늘 출석 도장 아직 안 찍었어", () => openCal());
  if (S.sick || S.pet2?.sick) add(1, "🤒", "아픈 아이가 있어… 도시 🏥 동물병원으로", () => { closeModal(); openCity(); });
  try { if (ensureReq().list.some(reqReady)) add(1, "🏘", "끝낼 수 있는 주민 의뢰가 있어", openRequests); } catch (e) { }
  try { const g = gardenNeed(); if (g === "ripe") add(1, "🌻", "텃밭 해바라기가 다 자랐어!", openGarden); else if (g === "water") add(1, "💧", "텃밭에 물 줄 시간이야", openGarden); } catch (e) { }
  if (cupKey()) add(0, "🎣", `주말 낚시 대회 중! 내 점수 ${cupPt(cupKey())}점`, openFishCup, 0);
  try { const pn = pollNew(); if (pn) add(pn, "🗳", `새 마을 투표가 열렸어! (${pn}개)`, openPolls, pn); } catch (e) { }
  try { const sr = Object.keys(STORIES).filter(stReady); if (sr.length) add(sr.length, "📖", `주민 이야기 다음 단계로 갈 수 있어!`, openStories, sr.length); } catch (e) { }
  if (tutOn()) { const open = tutDayNow(), got = new Set(S.tut.got || []), ready = TUT_DAYS.filter((_, i) => i < open && !got.has(i) && tutDone(i)).length;
    add(ready, "🐣", ready ? `새내기 미션 선물 ${ready}개 받을 수 있어!` : `새내기 7일 미션 ${got.size}/7 · ${open}일차`, () => { closeModal(); $("tutBox")?.scrollIntoView({ behavior: "smooth", block: "center" }); }, ready); }
  return it;
}
function paintBell() {
  const b = $("bellChip"); if (!b || !S) return;
  const items = bellItems(), n = items.reduce((a, x) => a + x.cnt, 0);
  b.hidden = false; b.innerHTML = `<i class="ci">🔔</i><span class="cl">알림</span>${n ? `<span class="evDot">${n > 99 ? "99+" : n}</span>` : ""}`;
  bellNew(items, n);
}
// v58-21 🔔 새 알림이 오면: 위 종이 흔들리고 · 화면 위에 미리보기가 3초쯤 둥둥 (누르면 알림 창)
let bellPrev = null;
function bellNew(items, n) {
  const key = x => x.ico + "|" + String(x.txt).replace(/\d+/g, "#");
  const cur = new Map(items.map(x => [key(x), x.cnt]));
  if (bellPrev === null) { bellPrev = cur; return; }
  const fresh = items.filter(x => x.cnt > (bellPrev.get(key(x)) || 0));
  bellPrev = cur;
  if (!fresh.length || !$("modal").hidden || document.body.classList.contains("editing")) return;
  const b = $("bellChip"); b.classList.remove("ring"); void b.offsetWidth; b.classList.add("ring"); setTimeout(() => b.classList.remove("ring"), 1300);
  let p = $("bellPop"); if (!p) { p = document.createElement("button"); p.id = "bellPop"; p.className = "bellPop"; document.body.appendChild(p); p.onclick = () => { p.classList.remove("show"); openBell(); }; }
  p.innerHTML = fresh.length > 1 ? `<span class="bpI">🔔</span><span>새 알림 ${fresh.length}개 · 눌러서 보기</span>` : `<span class="bpI">${fresh[0].ico}</span><span>${esc(fresh[0].txt)}</span>`;
  p.classList.remove("show"); void p.offsetWidth; p.classList.add("show");
  clearTimeout(bellNew.t); bellNew.t = setTimeout(() => p.classList.remove("show"), 3600);
  haptic?.("tap");
}
const gbAgo = t => { const m = (Date.now() - (t || 0)) / 60000; return m < 1 ? "방금" : m < 60 ? `${Math.floor(m)}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
const GB_ICO = { pet: "🤍", gift: "🎁", look: "👀", water: "💧", note: "📮", like: "❤️" };
function openBell() {
  if (!S) return;
  fullLock = false; menuBack = null; menuBack0 = () => openBell();   // v56-27: 알림에서 연 화면 → ‹ · ✕ 누르면 알림으로
  const items = bellItems(), gb = (S.guestbook || []).slice(0, 10);
  openModal("🔔 알림", `${items.length ? `<ul class="bellList">${items.map((x, i) => `<li><button data-bl="${i}" class="${x.cnt ? "todo" : ""}"><span class="blI">${x.ico}</span><span>${esc(x.txt)}</span>${x.cnt ? `<b class="blN">${x.cnt}</b>` : ""}<i>›</i></button></li>`).join("")}</ul>` : `<p class="mnote">✨ 할 일 다 했어! 새 알림이 없어</p>`}
    <h4 class="fiH">🐾 최근 놀러 온 친구</h4>
    ${gb.length ? `<ul class="bellGb">${gb.map(g => `<li><span class="art">${spr(g.breed)}</span><span><b>${esc(g.owner)}네 ${esc(g.name)}</b> ${GB_ICO[g.type] || "🐾"}${g.msg ? ` <small>“${esc(clean(g.msg))}”</small>` : ""}</span><small>${gbAgo(g.t)}</small></li>`).join("")}</ul>` : `<p class="mnote">아직 없어</p>`}
    <div class="mrow"><button class="ghost" id="blCl">🆕 업데이트 소식 (${APP_VERSION})</button></div>`);
  $("mBody").querySelectorAll("[data-bl]").forEach(b => b.onclick = () => menuGo(items[+b.dataset.bl].go));
  $("blCl").onclick = () => menuGo(openChangelog);
}
setInterval(() => { try { paintBell(); } catch (e) { } }, 15000);

/* v47 🐠 어항: 가방 물고기를 넣고 빼기 (최대 3 → 6 → 10마리) */
function openTank() {
  if (!S) return;
  const own = (S.owned || []).includes("aquarium");
  if (!own) {
    openModal("🐠 물고기 어항", `<div class="tkHero">${prop("aquarium")}</div><p class="mnote">잡은 물고기를 어항에 넣어서 방에 전시해봐! 친구가 놀러 오면 보여 🐟<br>처음엔 <b>3마리</b>까지 · 키우면 6 → 10마리</p>
      <div class="mrow"><button class="go" id="tkBuy">🪙 ${TANK_BUY} 어항 사기</button></div>`);
    $("tkBuy").onclick = () => {
      if ((S.coins || 0) < TANK_BUY) { toast(`코인이 ${TANK_BUY - (S.coins || 0)}개 모자라! 물고기를 팔아보자`); return; }
      addCoins(-TANK_BUY, "tank"); S.owned = [...new Set([...(S.owned || []), "aquarium"])]; S.deco = [...new Set([...(S.deco || []), "aquarium"])]; S.tank = S.tank || []; S.tankLv = S.tankLv || 0;
      addLog(`🐠 물고기 어항을 샀어요 🪙-${TANK_BUY}`); toast("🐠 어항을 방에 놓았어! 물고기도 넣어줘"); renderDeco(); render(); save(true); askPlaceNow("aquarium", openTank);
    };
    return;
  }
  const tank = S.tank || [], bag = fishBag(), cap = tankCap(), lv = S.tankLv || 0;
  const have = FISH.filter(f => f.r !== "꽝" && bag[f.k]);
  openModal("🐠 물고기 어항", `<div class="tkHero dk">${decoHTML("aquarium", S)}</div>
    <p class="mnote">어항 <b>${tank.length} / ${cap}</b>마리 · 넣은 물고기는 가방에서 빠지고, 꺼내면 다시 가방으로 돌아가 (꽝은 못 넣어!)</p>
    ${lv < 2 ? `<div class="mrow"><button class="ghost" id="tkUp">🔧 어항 키우기 ${cap} → ${TANK_CAPS[lv + 1]}마리 (🪙 ${TANK_UP[lv + 1]})</button></div>` : `<p class="mnote">🌟 제일 큰 어항이야!</p>`}
    <h4 class="fiH">🐠 어항 속</h4>
    <div class="fiBag">${tank.length ? tank.map((k, i) => `<button class="tkChip" data-out="${i}"><i>${fishArt(fishOf(k))}</i>${fishOf(k).n} <small>꺼내기</small></button>`).join("") : "<em>아직 비었어</em>"}</div>
    <h4 class="fiH">🎒 가방</h4>
    <div class="fiBag">${have.length ? have.map(f => `<button class="tkChip" data-in="${f.k}" ${tank.length >= cap ? "disabled" : ""}><i>${fishArt(f)}</i>${f.n} ×${bag[f.k]} <small>넣기</small></button>`).join("") : "<em>넣을 물고기가 없어. 낚시하러 가자 🎣</em>"}</div>
    <div class="mrow"><button class="ghost" id="tkPlace">${(S.deco || []).includes("aquarium") ? "🏠 방에서 치우기" : "🏠 방에 놓기"}</button>${(S.deco || []).includes("aquarium") && !cityOn && !plazaOn ? `<button class="ghost" id="tkMove">🖐 위치 옮기기</button>` : ""}</div>`);
  if ($("tkMove")) $("tkMove").onclick = () => { closeModal(); setEditing(true); };
  $("mBody").querySelectorAll("[data-in]").forEach(b => b.onclick = () => { const k = b.dataset.in; if ((S.tank || []).length >= cap || !bag[k]) return; bag[k]--; S.tank = [...(S.tank || []), k]; renderDeco(); save(true); openTank(); });
  $("mBody").querySelectorAll("[data-out]").forEach(b => b.onclick = () => { const i = +b.dataset.out, k = S.tank[i]; S.tank = S.tank.filter((_, j) => j !== i); bag[k] = (bag[k] || 0) + 1; renderDeco(); save(true); openTank(); });
  if ($("tkUp")) $("tkUp").onclick = () => { const c = TANK_UP[lv + 1]; if ((S.coins || 0) < c) { toast(`코인이 ${c - (S.coins || 0)}개 모자라!`); return; } addCoins(-c, "tank"); S.tankLv = lv + 1; addLog(`🔧 어항을 ${tankCap()}마리짜리로 키웠어요 🪙-${c}`); render(); save(true); openTank(); };
  $("tkPlace").onclick = () => { const set = new Set(S.deco || []); set.has("aquarium") ? set.delete("aquarium") : set.add("aquarium"); S.deco = [...set]; renderDeco(); save(true); openTank(); };
}
/* v47 🏆 주말 낚시 대회: 토·일 이틀 동안 잡은 물고기 점수(희귀할수록 높음) · 점수만큼 보상 · 친구·채널 순위 */
const CUP_TIERS = [[10, 10, 0, "🥉 참가상"], [30, 25, 1, "🥈 우수상"], [60, 50, 2, "🥇 대어상"]];
const satKey = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
function cupKey() { const d = new Date(); const g = d.getDay(); if (g !== 6 && g !== 0) return null; d.setDate(d.getDate() - (g === 0 ? 1 : 0)); return satKey(d); }
function lastCupKey() { const d = new Date(); const g = d.getDay(); d.setDate(d.getDate() - ((g + 1) % 7)); if (g === 6 || g === 0) d.setDate(d.getDate() - 7); return satKey(d); }
const cupPt = k => S?.fishCup?.k === k ? (S.fishCup.pt || 0) : 0;
const cupTier = pt => CUP_TIERS.filter(t => pt >= t[0]).pop() || null;
// v58-29 🎣 특별상 2개: 제일 많이 낚은 사람 · 전설 물고기를 제일 많이 낚은 사람 (친구·채널 순위 안에서, 같으면 공동 수상)
const CUP_SP = { most: { i: "🎣", n: "최다 낚시상", d: "제일 많이 낚은 사람", f: c => c.n || 0, coins: 30, badges: 2 }, leg: { i: "🐉", n: "전설 헌터상", d: "전설 물고기를 제일 많이 낚은 사람", f: c => c.lg || 0, coins: 40, badges: 3 } };
const cupPool = k => { const p = rows.filter(r => r.id !== uid && r.d?.fishCup?.k === k).map(r => r.d.fishCup); if (S?.fishCup?.k === k) p.push(S.fishCup); return p; };
const cupTop = (k, sp) => { const v = cupPool(k).map(c => CUP_SP[sp].f(c)); return v.length ? Math.max(...v) : 0; };
const cupSpWon = (k, sp) => { const me = S?.fishCup?.k === k ? CUP_SP[sp].f(S.fishCup) : 0; return me > 0 && me >= cupTop(k, sp); };
const cupSpGot = (k, sp) => S.cupSp?.k === k && S.cupSp[sp];
const cupSpClaimable = () => { const k = lastCupKey(); return !cupKey() && Object.keys(CUP_SP).some(sp => cupSpWon(k, sp) && !cupSpGot(k, sp)); };
const cupClaimable = () => { const k = lastCupKey(); return !cupKey() && ((cupTier(cupPt(k)) && S.cupGot !== k) || cupSpClaimable()); };
function cupAdd(f) {
  const k = cupKey(); if (!k || !f.pt) return "";
  const c = S.fishCup?.k === k ? S.fishCup : { k, pt: 0, n: 0, best: 0, lg: 0 };
  S.fishCup = { k, pt: c.pt + f.pt, n: c.n + 1, best: Math.max(c.best || 0, f.pt), lg: (c.lg || 0) + (f.r === "전설" ? 1 : 0) };
  return ` · 🏆 대회 +${f.pt}점 (${S.fishCup.pt}점)`;
}
// v58-55 🏆 대회 창이 열려 있으면 친구 점수가 바뀔 때마다 · 10초마다 다시 그리기 (스크롤 위치는 그대로)
const cupOpen = () => !$("modal")?.hidden && ($("mTitle")?.textContent || "").startsWith("🏆 주말 낚시 대회");
let cupLiveT = 0, cupTick = 0;
function cupLive() {
  if (!cupOpen() || Date.now() - cupLiveT < 2500) return; cupLiveT = Date.now();
  const mb = $("mBody"), y = mb?.scrollTop || 0, box = mb?.closest(".mbox"), y2 = box?.scrollTop || 0;
  openFishCup(true); requestAnimationFrame(() => { if (mb) mb.scrollTop = y; if (box) box.scrollTop = y2; });
}
function openFishCup(again) {
  if (!S) return;
  if (!again) { clearInterval(cupTick); cupTick = setInterval(() => { if (!cupOpen()) { clearInterval(cupTick); syncRowsMode(); return; } cupLive(); }, 10000); setTimeout(syncRowsMode, 0); }
  const live = cupKey(), k = live || lastCupKey(), my = cupPt(k);
  const board = [...rows.filter(r => r.d?.fishCup?.k === k && r.d.fishCup.pt > 0).map(r => ({ id: r.id, d: r.d, pt: r.d.fishCup.pt }))];
  if (my && !board.some(r => r.id === uid)) board.push({ id: uid, d: S, pt: my });
  board.sort((a, b) => b.pt - a.pt);
  const tier = cupTier(my), canGet = !live && tier && S.cupGot !== k;
  openModal("🏆 주말 낚시 대회", `<p class="mnote">${live ? `<b>지금 대회 중!</b> 토·일 이틀 동안 잡은 물고기 점수를 모아 · 희귀 4~7점 · 전설 15점 · 흔함 1점` : `다음 대회는 <b>토요일</b>에 열려 · 지난 대회 결과야`}</p>
    <div class="cupMe"><div><small>${live ? "내 점수" : "지난 대회 내 점수"}</small><b>${my}점</b></div><div><small>잡은 물고기</small><b>${S.fishCup?.k === k ? S.fishCup.n : 0}마리</b></div><div><small>전설</small><b>${S.fishCup?.k === k ? S.fishCup.lg || 0 : 0}마리</b></div><div><small>받을 상</small><b>${tier ? tier[3] : "-"}</b></div></div>
    <ul class="cupTiers">${CUP_TIERS.map(t => `<li class="${my >= t[0] ? "ok" : ""}">${t[3]} <b>${t[0]}점</b> → 🪙${t[1]}${t[2] ? ` · 🏅${t[2]}` : ""}</li>`).join("")}</ul>
    <h4 class="fiH">🎖 특별상 <small>친구·채널 순위 안에서 1등 (같으면 공동 수상)</small></h4>
    <ul class="cupTiers cupSp">${Object.entries(CUP_SP).map(([sp, a]) => { const me = S.fishCup?.k === k ? a.f(S.fishCup) : 0, top = cupTop(k, sp), won = cupSpWon(k, sp), got = cupSpGot(k, sp);
      return `<li class="${won ? "ok" : ""}">${a.i} <b>${a.n}</b> <small>${a.d} · 나 ${me}${sp === "most" ? "마리" : "마리"} / 1등 ${top}마리</small> → 🪙${a.coins} · 🏅${a.badges}${!live && won ? (got ? ` <em>✅ 받음</em>` : ` <button class="go cupSpGet" data-csp="${sp}">🎁 받기</button>`) : live && won ? ` <em>👑 지금 1등!</em>` : ""}</li>`; }).join("")}</ul>
    ${canGet ? `<div class="mrow"><button class="go" id="cupGet">🎁 ${tier[3]} 보상 받기 (🪙${tier[1]}${tier[2] ? ` · 🏅${tier[2]}` : ""})</button></div>` : !live && S.cupGot === k && tier ? `<p class="mnote">✅ 지난 대회 보상은 받았어!</p>` : ""}
    <h4 class="fiH">👫 친구 · 채널 순위</h4>
    <ol class="cupRank">${board.length ? board.slice(0, 20).map((r, i) => `<li class="${r.id === uid ? "me" : ""}"><span class="n">${i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</span><span class="art">${spr(r.d.breed)}</span><span><b>${esc(r.d.name)}</b><small>${esc(r.d.owner || "")}네</small></span><b>${r.pt}점</b></li>`).join("") : `<li class="empty">아직 아무도 없어 · 첫 기록을 남겨봐!</li>`}</ol>
    <div class="mrow">${live ? `<button class="go" id="cupGo">🎣 낚시하러 가기</button>` : ""}</div>`);
  if ($("cupGet")) $("cupGet").onclick = () => {
    if (S.cupGot === k) return; S.cupGot = k; addCoins(tier[1], "cup"); if (tier[2]) S.badges = (S.badges || 0) + tier[2];
    addLog(`🏆 주말 낚시 대회 ${tier[3]}! 🪙+${tier[1]}${tier[2] ? ` 🏅+${tier[2]}` : ""}`); toast(`🏆 ${tier[3]}! 🪙+${tier[1]}${tier[2] ? ` · 🏅+${tier[2]}` : ""}`);
    render(); save(true); openFishCup(); paintBell();
  };
  if ($("cupGo")) $("cupGo").onclick = () => { fishLoc = "pond"; fishAt(["fish", "dex"], "🎣 연못 낚시터"); };
  $("mBody").querySelectorAll("[data-csp]").forEach(b => b.onclick = () => {
    const sp = b.dataset.csp, a = CUP_SP[sp]; if (live || !cupSpWon(k, sp) || cupSpGot(k, sp)) return;
    S.cupSp = { ...(S.cupSp?.k === k ? S.cupSp : { k }), [sp]: 1 }; addCoins(a.coins, "cup"); S.badges = (S.badges || 0) + a.badges;
    addLog(`🏆 주말 낚시 대회 ${a.i} ${a.n}! 🪙+${a.coins} 🏅+${a.badges}`); toast(`${a.i} ${a.n}! 🪙+${a.coins} · 🏅+${a.badges}`);
    render(); save(true); openFishCup(); paintBell();
  });
}
/* v45 🐟 물고기 팔기 (코인) · 🍳 요리 하루 3번 */
const COOK_MAX = 3;                                    // v45-2: 요리 하나당 하루 3번
const cookLeft = k => COOK_MAX - (S.cookDay?.d === today() ? (S.cookDay.m?.[k] || 0) : 0);
const fishCoin = f => f.r === "꽝" ? 1 : f.r === "흔함" ? (f.s >= 4 ? 2 : 1) : f.r === "희귀" ? Math.max(3, Math.round(f.s / 3)) : 15;
function sellFish(k, all) {
  const f = fishOf(k), bag = fishBag(), have = bag[k] || 0; if (!f || !have) return;
  const n = all === true ? have : Math.min(have, +all || 1), c = fishCoin(f) * n;   // v56-15: 숫자면 그만큼 (10마리)
  bag[k] = have - n; addCoins(c, "sell"); tut("sell");
  addLog(`💰 ${f.n} ${n}마리 팔았어요 🪙+${c}`); toast(`💰 ${f.n} ${n}마리 → 🪙+${c}`);
  render(); save(true);
}
function sellJunk() {
  const bag = fishBag(), junk = FISH.filter(f => f.r === "꽝" && bag[f.k]); if (!junk.length) return;
  let c = 0, n = 0; for (const f of junk) { c += fishCoin(f) * bag[f.k]; n += bag[f.k]; bag[f.k] = 0; }
  addCoins(c, "sell"); tut("sell"); addLog(`🗑 고물 ${n}개 팔았어요 🪙+${c}`); toast(`🗑 고물 ${n}개 → 🪙+${c}`); render(); save(true);
}
function openFishing(tab = "fish") {
  if (!S) return;
  if (tab === "fish" && (!fishOnly || fishOnly.includes("fish"))) guideOnce("fish");   // v55-5 처음 한 번 가이드
  if (fishOnly && !fishOnly.includes(tab)) tab = fishOnly[0];
  fishBag();
  const tok = { on: true }; let st = "idle", timer = 0, cur = tab;
  const hasFish = !fishOnly || fishOnly.includes("fish");
  const fTabs = [["fish", "🎣 낚시터"], ["dex", `📖 ${fishLoc === "all" ? "" : (FISH_LOC[fishLoc] || "").replace(/^\S+\s/, "") + " "}도감`], ["bag", "🎒 가방"], ["cook", "🍳 요리"], ["sell", "💰 팔기"], ["rod", "🛠 낚싯대"]].filter(([k]) => !fishOnly || fishOnly.includes(k) || (k === "bag" && hasFish));   // v58-29: 낚시터마다 도감 옆 🎒 가방
  const tabs = fTabs.length < 2 ? "" : `<div class="tabs fiTabs" id="fiTabs">${fTabs.map(([k, n]) => `<button data-ft="${k}" aria-selected="${tab === k}">${n}</button>`).join("")}</div>`;
  const card = f => { const n = S.fish?.[f.k] || 0;
    const tr = f.r === "꽝" ? 0 : dexTier("fish", n);
    return `<div class="fiCard ${n ? "" : "no"} r-${({ "흔함": "c", "꽝": "j", "희귀": "r", "전설": "l" })[f.r]}${f.win ? " fiWin" : ""}${tr ? ` dt${tr}` : ""}">${tr ? `<i class="dMed">${dexMedal("fish", n)}</i>` : ""}<span>${fishArt(f)}</span><b>${n ? f.n : "???"}</b><small>${n ? `${f.r} · ${n}마리` : f.r}${f.win ? (n ? " · ❄️겨울" : "<br>❄️ 12~1월에 만나요") : ""}</small>${n && f.r !== "꽝" ? `<small class="dNx">${dexNext("fish", n)}</small>` : ""}</div>`; };
  // v36: 낚시터 도감은 그 낚시터 물고기만 · 박물관(fishLoc "all")은 전부 지역별로 + 총 업적
  const inLoc = (f, L) => L === "pond" ? !f.loc : f.loc === L;
  const locDex = L => { const fs = FISH.filter(f => inLoc(f, L) && (fishLoc !== "all" || fishBook(f) === 1)); return `<h4 class="fiH">${FISH_LOC[L]} <small>${fs.filter(f => S.fish?.[f.k]).length} / ${fs.length}</small></h4><div class="fiDex">${fs.map(card).join("")}</div>`; };
  const dexNote = `<p class="dexNote">같은 물고기 <b>10마리 🥈 은빛</b> · <b>30마리 🥇 금빛</b> (🪙 +5 · +15)</p>`;
  const dex = () => fishLoc === "all"
    ? bookTabs("fish") + (dexBook.fish === 1 ? dexNote + `<p class="mnote fiAll">📗 1권 물고기 <b>${dexProg("all").join(" / ")}</b> · 다 모으면 🏆 업적!</p>${["pond", "sea", "forest"].map(locDex).join("")}`
      : dexBook.fish === 2 ? book2HTML("fish", (() => { const L = FISH.filter(f => fishBook(f) === 2); return L.length ? `<div class="fiDex">${L.map(card).join("")}</div>` : ""; })())
      : seasonHTML("fish", L => `<div class="fiDex">${L.map(card).join("")}</div>`))
    : dexNote + locDex(fishLoc);
  // v45: 낚시터 말고 다른 탭(도감·요리·팔기·낚싯대) 내용 — 낚시터는 그대로 두고 이것만 바꿔 끼움
  const paneHTML = t => {
    if (t === "dex") return dex();
    if (t === "bag") return bagHTML();
    if (t === "cook") return cookListHTML();
    if (t === "sell") {
      const bag = fishBag(), have = FISH.filter(f => bag[f.k]), junk = have.filter(f => f.r === "꽝");
      const total = have.reduce((a, f) => a + fishCoin(f) * bag[f.k], 0);
      return `<p class="mnote">가방에 있는 물고기를 팔면 <b>🪙 코인</b>을 받아! 코인으로 🎀 옷 · 🛋 가구 · ✨ 특별 아이템을 사 (📖 도감 숫자는 그대로)</p>
      <div class="fiSeeds"><span>🪙 내 코인 <b>${S.coins || 0}</b></span><span>🎒 다 팔면 🪙 ${total}</span></div>
      ${junk.length ? `<div class="mrow" style="margin:6px 0 10px"><button class="ghost" id="sellJunk">🗑 고물만 한 번에 팔기 (🪙 ${junk.reduce((a, f) => a + fishCoin(f) * bag[f.k], 0)})</button></div>` : ""}
      ${have.length ? `<div class="ckList">${have.map(f => `<div class="ckItem sellItem r-${({ "흔함": "c", "꽝": "j", "희귀": "r", "전설": "l" })[f.r]}"><span class="ckI">${fishArt(f)}</span><div><b>${f.n} <small>×${bag[f.k]}</small></b><small>${f.r} · 한 마리 🪙 ${fishCoin(f)}</small>${f.r === "전설" ? `<em>🌟 전설 물고기! 요리·의뢰에 쓸 거면 남겨둬</em>` : ""}</div>
        <div class="sellBtns2"><button class="go" data-sell="${f.k}">1마리<small>🪙${fishCoin(f)}</small></button>${bag[f.k] > 10 ? `<button class="go" data-sell10="${f.k}">10마리<small>🪙${fishCoin(f) * 10}</small></button>` : ""}${bag[f.k] > 1 ? `<button class="ghost" data-sellall="${f.k}">전부 ${bag[f.k]}마리<small>🪙${fishCoin(f) * bag[f.k]}</small></button>` : ""}</div></div>`).join("")}</div>`
        : emptyArt("팔 물고기가 없어. 낚시하러 가자 🎣")}`;
    }
    if (t === "rod") {
      const L = lvl(S.exp).l, cur = S.rod || 1;
      return `<p class="mnote">좋은 낚싯대일수록 <b>당길 시간이 길어지고</b> 희귀한 물고기가 더 잘 와!</p>
      <div class="fiSeeds"><span>🌻 내 씨앗 <b>${S.seeds}</b>개</span><span>🎣 지금 낚싯대: ${rodOf().i} ${rodOf().n}</span></div>
      <div class="ckList">${RODS.map(r => { const own = cur >= r.lv, next = r.lv === cur + 1, lock = L < r.need;
        return `<div class="ckItem ${own ? "own" : ""}"><span class="ckI">${r.i}</span><div><b>${r.n}</b><small>당길 시간 ${(r.win / 1000).toFixed(2)}초 · 희귀 ×${r.rare} · 전설 ×${r.leg}</small>${lock && !own ? `<em>🔒 Lv.${r.need}부터</em>` : ""}</div>
          ${own ? `<button disabled>${r.lv === cur ? "사용 중" : "보유"}</button>` : `<div class="rodBuy"><button class="go" data-rod="${r.lv}" ${!next || lock ? "disabled" : ""}>🌻 ${r.price}</button>${next && !lock && S.seeds < r.price ? `<small>${r.price - S.seeds}개 모자라</small>` : ""}</div>`}</div>`; }).join("")}</div>`;
    }
    return "";
  };
  let fishBody = "";
  if (hasFish) {
    const rd = rodOf(), bf = S.bigFish?.k === weekKey() ? fishOf(S.bigFish.f) : null;
    fishBody = `<p class="mnote">던지고 기다리다가 <b>찌가 쏙 들어가면</b> 한 번만 당겨! (클릭/스페이스 · 기운 ${FISH_COST}) · ${rd.i} ${rd.n}</p>
      ${fishLoc !== "pond" ? `<p class="fiIce fiLocTip">${FISH_LOC[fishLoc]}에서만 잡히는 물고기 6종! · 창을 닫으면 버스 타고 도시로 돌아가</p>` : icyNow() ? `<p class="fiIce">❄️ <b>얼음 낚시 시즌!</b> 12~1월에만 빙어 · 산천어 · 황금 빙어가 잡혀</p>` : ""}
      <div class="fiPond${fishLoc !== "pond" ? " loc-" + fishLoc : icyNow() ? " ice" : ""}" id="fiPond">${fishLoc === "pond" && icyNow() ? `<i class="iceHole"></i>` : ""}${fishLoc === "sea" ? `<i class="seaWave"></i><i class="seaShell">🐚</i>` : fishLoc === "forest" ? `<i class="fTree t1">${prop("pine")}</i><i class="fTree t2">${prop("pine")}</i><i class="fRock"></i>` : ""}<div class="fiRip"></div><div class="fiRip r2"></div><div class="fiAnglers" id="fiAng"></div><div class="fiLine" id="fiLine" hidden></div><div class="fiBob" id="fiBob" hidden></div><div class="fiGot" id="fiGot" hidden></div></div>
      ${fishLoc !== "all" ? `<p class="fiCh"><span class="pzChip chChip ro" data-chchip="ro">📍 채널</span><small>채널은 광장·도시에서 바꿀 수 있어</small></p>` : ""}
      <p class="fiWith" id="fiWith"></p>
      <div class="fiStat"><span>⚡ 내 기운 <b id="fiEn">${Math.floor(S.energy)}</b> / 100</span><span>던지기 ${FISH_COST}씩 · 앞으로 <b id="fiLeft">${Math.floor(S.energy / FISH_COST)}</b>번</span></div>
      ${thTag("fish")}<p class="tMsg" id="fiMsg">어디 던져볼까? 🎣</p>
      <div class="mrow fiActs"><button class="go big" id="fiBtn">🎣 던지기</button>${gdBtn("fish")}</div>
      <button class="fiBait" id="fiBait">${baitTxt()} <i>›</i></button>
      ${cupKey() ? `<button class="fiCup" id="fiCup">🏆 주말 낚시 대회 중! 내 점수 <b>${cupPt(cupKey())}점</b> · 순위 보기 →</button>` : ""}
      <p class="fiWeek">🏆 이번 주 대어: ${bf ? `<b>${bf.n}</b> (${bf.r}) · 랭킹 🎣 대어 탭에 올라가 있어!` : "아직 없어 · 희귀한 걸 낚을수록 높은 순위!"}</p>`;
  }
  openModal(fishOnly ? fishName : "🎣 낚시터", tabs + (hasFish ? `<div id="fiPaneFish"${tab === "fish" ? "" : " hidden"}>${fishBody}</div>` : "") + `<div id="fiPaneX"${tab === "fish" && hasFish ? " hidden" : ""}></div>`);
  fishingPresence(true); paintAnglers();
  // v56-6 📱 폰: 연못 높이를 남는 화면에 딱 맞게 (스크롤 없이 한 화면에)
  const fitPond = () => { const p = $("fiPond"), b = $("mBody"); if (!p || !b || innerWidth > 700 || $("fiPaneFish")?.hidden) return;
    p.style.height = ""; const rest = b.scrollHeight - p.offsetHeight, room = b.clientHeight - rest; p.style.height = Math.max(170, Math.min(440, room)) + "px"; };
  setTimeout(fitPond, 30); addEventListener("resize", fitPond);
  $("fiTabs")?.addEventListener("click", () => setTimeout(fitPond, 30));
  const angT = setInterval(() => { if (!fishingOpen) return clearInterval(angT); paintAnglers(); }, 5000);
  gameCleanup = () => { clearInterval(angT); fishingPresence(false); removeEventListener("resize", fitPond); };
  const fishVisible = () => !!$("fiPaneFish") && !$("fiPaneFish").hidden;
  // v45: 탭을 바꿔도 낚시터(던진 찌·잡은 물고기·메시지)는 그대로 유지
  const showTab = t => {
    cur = t;
    $("mBody").querySelectorAll("[data-ft]").forEach(b => b.setAttribute("aria-selected", b.dataset.ft === t));
    if (t === "fish" && hasFish) { $("fiPaneFish").hidden = false; $("fiPaneX").hidden = true; $("fiPaneX").innerHTML = ""; paintFiEn?.(); if (st === "biteHeld") bite(); return; }
    if ($("fiPaneFish")) $("fiPaneFish").hidden = true;
    const x = $("fiPaneX"); x.hidden = false; x.innerHTML = paneHTML(t); bindPane(t);
  };
  const bindPane = t => {
    const x = $("fiPaneX");
    if (t === "dex") x.querySelectorAll("[data-bk]").forEach(b => b.onclick = () => { dexBook.fish = b.dataset.bk === "s" ? "s" : +b.dataset.bk; showTab("dex"); });
    if (t === "bag") { bindBag(x, () => showTab("bag")); return; }
    if (t === "cook") x.querySelectorAll("[data-ck]").forEach(b => b.onclick = () => cookTry(b.dataset.ck, () => showTab("cook")));
    if (t === "sell") {
      x.querySelectorAll("[data-sell]").forEach(b => b.onclick = () => { sellFish(b.dataset.sell, false); showTab("sell"); });
      x.querySelectorAll("[data-sell10]").forEach(b => b.onclick = () => { const f = fishOf(b.dataset.sell10); if (f.r !== "흔함" && f.r !== "꽝" && !confirm(`${f.n} 10마리를 팔까?`)) return; sellFish(b.dataset.sell10, 10); showTab("sell"); });
      x.querySelectorAll("[data-sellall]").forEach(b => b.onclick = () => { const f = fishOf(b.dataset.sellall); if (f.r !== "흔함" && f.r !== "꽝" && !confirm(`${f.n} ${fishBag()[f.k]}마리를 다 팔까?`)) return; sellFish(b.dataset.sellall, true); showTab("sell"); });
      if ($("sellJunk")) $("sellJunk").onclick = () => { sellJunk(); showTab("sell"); };
    }
    if (t === "rod") x.querySelectorAll("[data-rod]").forEach(b => b.onclick = () => {
      const r = RODS[+b.dataset.rod - 1];
      if (S.seeds < r.price) { toast(`씨앗이 ${r.price - S.seeds}개 모자라!`); return; }
      addSeeds(-r.price, "rod"); S.rod = r.lv; addLog(`🛠 ${r.n}로 업그레이드! 🌻-${r.price}`); mission("shop"); render(); save(true);
      toast(`${r.i} ${r.n} 장착!`); showTab("rod");
    });
  };
  $("mBody").querySelectorAll("[data-ft]").forEach(b => b.onclick = () => showTab(b.dataset.ft));
  if (!(tab === "fish" && hasFish)) showTab(tab);
  if (!hasFish) return;
  const btn = $("fiBtn"), msg = t => $("fiMsg").textContent = t;
  var paintFiEn = () => { if ($("fiEn")) { $("fiEn").textContent = Math.floor(S.energy); $("fiLeft").textContent = Math.floor(S.energy / FISH_COST); $("fiEn").parentElement.classList.toggle("low", S.energy < FISH_COST * 2); } }; fiEnHook = paintFiEn;
  paintFiEn();
  const reset = () => { st = "idle"; clearTimeout(timer); $("fiBob").hidden = true; $("fiLine").hidden = true; $("fiBob").classList.remove("bite"); btn.textContent = "🎣 다시 던지기"; };
  // 입질: 낚시터를 보고 있을 때만 (도감 등 다른 탭에 있으면 돌아올 때까지 물고기가 기다려줘)
  const bite = () => {
    if (!alive(tok)) return;
    if (!fishVisible()) { st = "biteHeld"; return; }
    st = "bite"; $("fiBob").classList.add("bite"); btn.textContent = "❗ 당겨!!"; msg("❗❗ 지금이야!");
    timer = setTimeout(() => { if (!alive(tok) || st !== "bite") return; reset(); msg("앗… 물고기가 미끼만 먹고 갔어 😵"); }, rodOf().win);
  };
  const cast = () => {
    if (S.sleeping) { toast("자고 있어서 못 해 💤"); return; }
    if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return; }
    if (S.sick) { toast("🤒 감기 걸려서 못 놀아… 도시 🏥 동물병원에 데려가 줘"); return; }
    if (S.energy < FISH_COST) { toast(`기운이 ${FISH_COST} 필요해… 재우고 오자 🌙`); return; }
    S.energy = clamp(S.energy - FISH_COST); render(); save(); paintFiEn();
    st = "wait"; fiDrinkLeave(); $("fiGot").hidden = true; $("fiBob").hidden = false; $("fiLine").hidden = false; $("fiBob").classList.remove("bite");
    btn.textContent = "⏳ 기다리는 중…"; msg("쉿… 찌가 쏙 들어가면 당겨요 🤫");   // v57-3 버튼 글자 짧게 (줄 안 밀리게)
    timer = setTimeout(bite, 2000 + Math.random() * 4500);
  };
  const pull = () => {
    if (st === "idle") return cast();
    if (st === "wait" || st === "biteHeld") { reset(); msg("너무 빨랐어! 물고기가 놀라서 도망갔어 🐟💨"); return; }
    if (st !== "bite") return;
    clearTimeout(timer); st = "idle";
    const f = rollFish(), first = !S.fish?.[f.k]; if (baitOn()) S.baitN = (S.baitN || 0) + 1; baitUse();
    const fBefore = S.fish?.[f.k] || 0;
    S.fish = { ...(S.fish || {}), [f.k]: fBefore + 1 };
    S.fishBag[f.k] = (S.fishBag[f.k] || 0) + 1; tut("fish"); if (f.r === "희귀" || f.r === "전설") tut("rare");
    const two = isSecond(), fs = (two ? HALF2(f.s) : f.s) * (thOn("fish") ? 2 : 1), fx2 = two ? HALF2(gx(3 + (first ? 10 : 0))) : gx(3 + (first ? 10 : 0));
    addSeeds(fs, "fish"); gain(fx2); mission("game"); actEv("fish");
    let extra = (first ? ` · 📖 새로 등록! XP+${fx2}` : ` · XP+${fx2}`) + (two ? " · 🐹 둘째 50%" : "") + (thOn("fish") ? " · 🎣 낚시 데이 2배" : "");
    const wk = weekKey();
    if (f.pt && (S.bigFish?.k !== wk || f.pt > (S.bigFish.pt || 0))) { S.bigFish = { k: wk, f: f.k, pt: f.pt }; if (f.pt >= 4) extra += " · 🏆 이번 주 대어 갱신!"; }
    const b0 = S.badges || 0;
    if (f.k === "koi") giveBadge("황금 잉어 낚기");
    if (f.k === "sturgeon") giveBadge("철갑상어 낚기");
    if (f.k === "goldsmelt") giveBadge("황금 빙어 낚기");
    extra += checkDex() + cupAdd(f) + (f.r !== "꽝" ? dexUp("fish", f.n, fBefore, fBefore + 1) : ""); try { extra += opcHit("fish", f.r); } catch (e) { }
    { const cb = $("fiCup")?.querySelector("b"); if (cb && cupKey()) cb.textContent = cupPt(cupKey()) + "점"; }   // v58-56: 잡자마자 대회 점수 바로
    checkAchAcc();
    if ((S.badges || 0) > b0) extra += ` · 🏅 뱃지 +${S.badges - b0}`;
    addLog(`🎣 ${f.n}${f.r === "꽝" ? "…를 건졌다" : "를 낚았다!"} 🌻+${fs}`);
    render(); save(true); drawRank();
    $("fiBob").hidden = true; $("fiLine").hidden = true; $("fiBob").classList.remove("bite");
    const g = $("fiGot"); g.hidden = false; g.className = "fiGot r-" + ({ "흔함": "c", "꽝": "j", "희귀": "r", "전설": "l" })[f.r] + (calm() ? "" : " leap"); feel("fish");
    g.innerHTML = `<span>${fishArt(f)}</span><b>${f.n}</b><small>${f.r} · 팔면 🪙${fishCoin(f)}</small>`;
    msg(`${f.r === "꽝" ? `🗑 꽝… ${f.n}` : f.r === "전설" ? `🌟 전설의 ${f.n}!!!` : f.r === "희귀" ? `✨ ${f.n}! 대박` : `🐟 ${f.n} 낚았다!`} 🌻+${fs}${extra}`);
    btn.textContent = "🎣 다시 던지기";
    if (Math.random() < DRINK_FIND) fiDrinkFound();   // v58-32 🥤 아주 가끔 에너지 드링크도 같이 건져
    if (plazaOn) { S.plazaEmo = { e: f.r === "전설" ? "🌟" : f.r === "꽝" ? "👢" : "🐟", t: Date.now() }; save(true); }
  };
  btn.onclick = pull; $("fiPond").onclick = () => { if (st !== "idle") pull(); };
  if ($("fiCup")) $("fiCup").onclick = openFishCup;
  if ($("fiBait")) $("fiBait").onclick = baitPick;
  const key = e => { if (e.code === "Space" && fishVisible()) { e.preventDefault(); if (!e.repeat) pull(); } };
  document.addEventListener("keydown", key);
  gameCleanup = () => { tok.on = false; clearTimeout(timer); document.removeEventListener("keydown", key); clearInterval(angT); fishingPresence(false); };
}


/* =========================================================
   v24 🏞 광장 장소 (그네 · 카페 · 낚시터 줄서기) + 실제 날씨 연동
   ========================================================= */
const SWING_MS = 10000, CAFE_MAX = 30;
const SPOTS = {
  swing: { n: "그네", at: [80.5, 41], dir: 1 },
  cafe:  { n: "카페", at: [13, 53], dir: -1 },
  fish:  { n: "낚시터", at: [6, 80], dir: 1 }
};
/* 낚시하는 사람들: 3분 안에 낚시터를 연 사람 */
const sameCh = d => !S?.ch || d === S || (d?.ch || 0) === S.ch;   // v38: 같은 채널 사람만 같은 곳에 보여
const isAngler = (d, loc = "pond") => d?.fishing && sameCh(d) && !hidRow(d) && (d.fishLoc || "pond") === loc && Date.now() - d.fishing < PLAZA_ON_MS && Date.now() - (d.seen || 0) < PLAZA_ON_MS;
function anglers() {
  const out = [];
  if (S && S.fishing) out.push({ id: uid, d: S, me: true });
  for (const r of rows) if (r.id !== uid && isAngler(r.d, fishLoc)) out.push({ id: r.id, d: r.d, me: false });
  return out;
}
function spotAt(p, id) {
  if (p.spot !== "fish") return SPOTS[p.spot].at;
  const ids = [...plazaPets.entries()].filter(([, q]) => q.spot === "fish").map(([k]) => k).sort();
  const i = Math.max(0, ids.indexOf(id));
  return [9 + (i % 4) * 5.4, 80 + Math.floor(i / 4) * 7];      // 연못 위쪽에 나란히 (4명씩 줄)
}
let cafeT = 0;
Object.assign(PROPS, {
  swingSet: () => art(40, 34, ({ R }) => {
    for (let y = 2; y <= 33; y++) { const o = Math.round((y - 2) * .22); R(6 - o, y, 7 - o, y, "w"); R(32 + o, y, 33 + o, y, "w"); }
    R(3, 0, 36, 2, "r"); R(12, 3, 12, 22, "k"); R(27, 3, 27, 22, "k"); R(10, 22, 29, 24, "s"); R(10, 25, 29, 25, "S");
  }, { w: "#ff9f7a", r: "#ef6f5c", k: "#6b5a50", s: "#ffd27a", S: "#d9a64a" }, {}),
  cafeSet: () => art(44, 34, ({ R, E, P }) => {
    E(22, 6, 21, 6, "u", (x, y) => y <= 6); for (let x = 2; x < 43; x += 8) R(x, 3, x + 3, 6, "U"); R(21, 6, 22, 24, "k");
    E(22, 24, 11, 2.5, "t"); R(21, 25, 22, 32, "k"); R(17, 32, 26, 33, "k");
    R(17, 20, 19, 23, "c"); R(19, 21, 20, 22, "c"); P(18, 19, "w"); R(25, 21, 28, 23, "b"); E(26.5, 20.5, 1.8, 1, "p");
    R(1, 22, 9, 24, "s"); R(1, 25, 2, 33, "k"); R(8, 25, 9, 33, "k"); R(36, 22, 43, 24, "s"); R(36, 25, 37, 33, "k"); R(42, 25, 43, 33, "k");
  }, { u: "#ffffff", U: "#ef6f5c", k: "#6b5a50", t: "#fff3e3", c: "#ffffff", w: "#d9d4ce", b: "#d9a066", p: "#ff8fb0", s: "#c98a6b" }, { flat: "w" }),
  umbrella: () => art(22, 14, ({ R, E }) => {
    E(11, 7, 10.5, 6.5, "a", (x, y) => y <= 7); for (let x = 1; x < 22; x += 6) R(x, 2, x + 2, 7, "b"); R(10, 7, 11, 13, "k"); R(8, 12, 9, 13, "k");
  }, { a: "#7ec8ff", b: "#ffe27a", k: "#5a4a40" }, {}),
  rodMini: () => art(16, 16, ({ R, P }) => { for (let i = 0; i < 12; i++) P(2 + i, 13 - i, "k"); R(13, 1, 13, 10, "l"); P(13, 11, "r"); }, { k: "#8a5a3c", l: "#ffffff", r: "#ef4f5a" }, {})
});
function goSpot(s) {
  const me = plazaPets.get(uid); if (!me || !S) return;
  if (S.sleeping) { toast("자고 있어 💤"); return; }
  if (me.spot === s) { leaveSpot(me, true); toast(s === "cafe" ? "☕ 잘 쉬었다! 일어나자" : "🎠 그네에서 내렸어"); return; }
  if (s === "swing" && Date.now() - (S.swingT || 0) < 10 * 60 * 1000) {
    const m = Math.ceil((10 * 60 * 1000 - (Date.now() - S.swingT)) / 60000); toast(`그네는 ${m}분 뒤에 또 탈 수 있어 🎠`); return;
  }
  if (me.spot) leaveSpot(me);
  me.spot = s; me.at = false; me.wait = 0;
  S.plazaSpot = { s, t: Date.now() }; save(true);
  toast(s === "swing" ? "🎠 그네 타러 가자!" : "☕ 카페에서 쉬자 (기운이 천천히 차, 다시 누르면 일어나)");
}
function arriveSpot(p) {
  if (p.spot === "swing") {
    S.swingT = Date.now(); showPzEmo(p, "🎶");
    setTimeout(() => {
      if (!plazaOn || p.spot !== "swing") return;
      S.happy = clamp(S.happy + 8); addLog("🎠 광장 그네를 탔어요! 행복 +8"); toast("🎠 신난다! 행복 +8");
      leaveSpot(p, true); render(); save(true);
    }, SWING_MS);
  }
  if (p.spot === "cafe") {
    showPzEmo(p, "☕"); clearInterval(cafeT);
    cafeT = setInterval(() => {
      if (!plazaOn || p.spot !== "cafe" || !S) { clearInterval(cafeT); cafeT = 0; return; }
      if (S.cafe?.day !== today()) S.cafe = { day: today(), e: 0 };
      if (S.cafe.e >= CAFE_MAX) { toast(`☕ 오늘 카페 휴식은 충분해 (하루 기운 +${CAFE_MAX}까지)`); leaveSpot(p, true); return; }
      const add = Math.min(3, CAFE_MAX - S.cafe.e); S.cafe.e += add; S.energy = clamp(S.energy + add);
      S.plazaSpot = { s: "cafe", t: Date.now() };          // 친구 화면에서도 계속 앉아있게
      showPzEmo(p, "⚡"); render(); save(); paintCafeBar(p);
    }, 60000);
    paintCafeBar(p);
  }
}
/* v36 ☕ 카페에 앉아 있으면 기운이 얼마나 차고 있는지 */
let cafeTick = 0;
function paintCafeBar(p) {
  clearInterval(cafeTick);
  const draw = () => {
    let el = $("cafeBar");
    if (!plazaOn || p.spot !== "cafe" || !S) { el?.remove(); clearInterval(cafeTick); return; }
    if (!el) { el = document.createElement("div"); el.id = "cafeBar"; el.className = "cafeBar"; $("pzField")?.appendChild(el); }
    const got = S.cafe?.day === today() ? S.cafe.e : 0, sec = cafeT ? 60 - Math.floor((Date.now() - (S.plazaSpot?.t || Date.now())) / 1000) % 60 : 60;
    el.innerHTML = `☕ 카페에서 쉬는 중 · ⚡ 기운 <b>${Math.floor(S.energy)}</b> <small>(1분마다 +3 · 다음 +3까지 ${Math.max(0, sec)}초)</small><span class="cfT"><i style="width:${got / CAFE_MAX * 100}%"></i></span><small>오늘 카페 충전 ${got} / ${CAFE_MAX}</small>`;
  };
  draw(); cafeTick = setInterval(draw, 1000);
}
function leaveSpot(p, mine) {
  const wasFish = p.spot === "fish";
  p.spot = null; p.at = false; p.wait = .5; p.tx = Math.min(90, p.x + 8 + Math.random() * 10); p.ty = Math.min(88, Math.max(60, 62 + Math.random() * 24));
  p.el.classList.remove("swinging", "sitting", "angling");
  if ((mine || p.me) && !wasFish) { clearInterval(cafeT); cafeT = 0; if (S) { S.plazaSpot = null; save(true); } }
}
function applyPlazaWx() {
  const el = $("plaza"); if (!el) return;
  el.classList.remove(...[...el.classList].filter(c => c.startsWith("wx-")));
  el.classList.add("wx-" + WX);
  if ($("pzWx")) $("pzWx").innerHTML = esc(WX_LABEL[WX] || "") + (WX === "rain" || WX === "storm" ? `<i class="pzUmbT"> · 우산 쓰자 ☂️</i>` : "");
}

/* =========================================================
   v24 📢 개발자 실시간 공지 (notice/current)
   ========================================================= */
const NOTICE_KIND = { info: "📢 공지", fix: "🔧 점검", event: "🎉 이벤트", update: "🆕 업데이트" };
let noticeUnsub = null, noticeNow = null;
/* =========================================================
   v31 🛠 서버 점검 모드 (notice/maint) — 운영자가 켜면 모두 잠깐 못 들어와
   뭔가 하고 있으면(미니게임·낚시·광장·도시) 10초 카운트다운만 살짝 띄우고, 끝나면 저장 후 점검 화면
   ========================================================= */
let maintLock = false, maintNow = null, maintT = 0, maintUnsub = null, authKnown = false;
/* v32 ⚡ 점검 보상: 점검 화면에 있는 동안 2초에 기운 +1 (둘째도) · 30초마다 + 점검 끝날 때 저장 */
let maintSaveOK = false, maintEnT = 0, maintGain = 0;
async function maintSave() { maintSaveOK = true; try { clearTimeout(saveT); await flush(); } catch (e) { } maintSaveOK = false; }
function maintEnergyTick() {
  if (!maintLock || !S) { clearInterval(maintEnT); maintEnT = 0; return; }
  const full = S.energy >= 100 && (!S.pet2 || (S.pet2.energy ?? 100) >= 100);
  if (!full) { S.energy = clamp(S.energy + 1); if (S.pet2) S.pet2.energy = clamp((S.pet2.energy ?? 0) + 1); maintGain++; }
  const g = $("mtGain"); if (g) g.innerHTML = full ? `⚡ 기운이 가득 찼어요! (점검 동안 +${maintGain})` : `⚡ 점검 동안 기운이 조금씩 차고 있어요… <b>+${maintGain}</b> <small>(2초에 1씩)</small>`;
  if (maintGain && maintGain % 15 === 0 && !full) maintSave();
}
const maintBusy = () => !$("modal").hidden || (typeof plazaOn !== "undefined" && plazaOn) || (typeof cityOn !== "undefined" && cityOn);
function listenMaint() {
  if (maintUnsub) return;
  maintUnsub = onSnapshot(doc(db, "notice", "maint"), snap => {
    const m = snap.exists?.() ? snap.data() : null, was = !!maintNow;
    setMaintWin(m);
    maintNow = m && m.on ? m : null;
    if (!maintNow && was) endMaint(); else paintMaint();
    if (maintNow && !authKnown && $("bootLoad")) { maintLock = true; showMaintScreen(); }   // v56-16: 로그인 확인이 늦어도 점검 안내가 먼저 (운영자면 로그인 뒤 paintMaint에서 바로 치움)
  }, e => console.error(e));
}
/* 운영자 점검 띠: 위쪽 칩을 가리지 않게 화면 맨 위 띠로 + 그만큼 아래로 내리기 */
function mtPad() {
  const bar = document.querySelector("#maintBar.mtDev");
  document.body.classList.toggle("hasMtDev", !!bar);
  if (bar) document.documentElement.style.setProperty("--mtH", bar.offsetHeight + "px");
}
function rmMtBar() { $("maintBar")?.remove(); mtPad(); }
// v57-18: 띠 높이가 바뀔 때마다(글자 줄바꿈 · 버튼 추가) 바로 다시 재서 창 머리(‹)가 가려지거나 틈이 생기지 않게
const mtRO = "ResizeObserver" in window ? new ResizeObserver(() => mtPad()) : null;
new MutationObserver(() => { const b = document.querySelector("#maintBar.mtDev"); if (b && mtRO && !b._ro) { b._ro = 1; mtRO.observe(b); } mtPad(); }).observe(document.body, { childList: true });
addEventListener("resize", () => { if (document.body.classList.contains("hasMtDev")) mtPad(); });
const mtSince = t => { if (!t) return ""; const d = new Date(t), m = Math.max(0, Math.round((Date.now() - t) / 60000));   // v43: 점검 시작 시각 · 지난 시간
  return `${d.getMonth() + 1}/${d.getDate()} ${hhmm(d)}부터 (${m < 60 ? m + "분" : Math.floor(m / 60) + "시간 " + (m % 60) + "분"}째)`; };
let mtDevT = 0;
function paintMaint() {
  const m = maintNow; let bar = $("maintBar");
  if (!m || !authKnown) { rmMtBar(); return; }
  if (isDev()) {
    if (maintLock) { maintLock = false; $("maintScreen")?.remove(); }                                       // 운영자는 그대로 쓸 수 있어 (테스트용)
    if (!bar) { bar = document.createElement("div"); bar.id = "maintBar"; bar.className = "mtDev"; document.body.appendChild(bar); }
    bar.innerHTML = `<span class="mtTxt">🛠 점검 중 · <b id="mtSince">${mtSince(m.t)}</b><span class="mtLong"> · 친구들은 지금 못 들어와 (운영자는 그대로 사용 가능)</span></span><span class="mtBtns"><button id="mtVisQuick">👀 접속 기록</button><button id="mtOffQuick">점검 끝내기</button></span>`;
    $("mtOffQuick").onclick = () => setMaint(false);
    $("mtVisQuick").onclick = () => openMaintVisits();
    clearInterval(mtDevT); mtDevT = setInterval(() => { const e = $("mtSince"); if (!e || !maintNow) { clearInterval(mtDevT); return; } e.textContent = mtSince(maintNow.t); }, 30000);
    mtPad();
    return;
  }
  if (maintLock) return showMaintScreen();
  if (maintT) return;
  if (!maintBusy()) { lockMaint(); return; }
  let left = 10;                                       // 하던 건 가리지 않게 위에 작은 띠만
  if (!bar) { bar = document.createElement("div"); bar.id = "maintBar"; document.body.appendChild(bar); }
  const tick = () => {
    if (!maintNow) { rmMtBar(); maintT = 0; return; }
    bar.innerHTML = `🛠 <b>${left}초 뒤에 서버 점검</b>으로 잠시 멈춰요! 하던 건 저장해 둘게요 🙏`;
    if (left-- <= 0) { maintT = 0; lockMaint(); return; }
    maintT = setTimeout(tick, 1000);
  };
  tick();
}
async function lockMaint() {
  if (!maintNow || isDev()) return;
  if (S) { if (S.plazaSpot) S.plazaSpot = null; S.fishing = 0; S.city = null; }   // 카페·낚시·도시 자리 정리 (다시 들어왔을 때 앉은 채로 남지 않게)
  try { clearTimeout(saveT); await flush(); } catch (e) { }       // 마지막으로 저장
  maintLock = true;
  if (gameCleanup) { try { gameCleanup(); } catch (e) { } gameCleanup = null; }
  rmMtBar();
  showMaintScreen();
}
function showMaintScreen() {
  $("bootLoad")?.remove();                                  // v55-3: 로딩 화면이 점검 안내를 가려서 오류처럼 보이던 것
  let el = $("maintScreen");
  if (!el) { el = document.createElement("div"); el.id = "maintScreen"; document.body.appendChild(el); }
  const m = maintNow || {};
  if (S && !maintEnT) maintEnT = setInterval(maintEnergyTick, 2000);
  logMaintVisit();
  el.innerHTML = `<div class="mtBox"><div class="mtSpr">${sprA(S?.breed || "golden", true, S?.acc)}</div><h2>🛠 서버 점검 중입니다…</h2>
    <p>${esc(m.text || "더 재밌게 만드는 중이에요! 조금만 기다려 주세요")}</p>${m.t ? `<p class="mtSince">🕒 ${hhmm(new Date(m.t))}부터 점검 중이에요</p>` : ""}${S ? `<p class="mtGain" id="mtGain">⚡ 점검 동안 기운이 조금씩 차고 있어요… <b>+${maintGain}</b> <small>(2초에 1씩)</small></p>` : ""}<small>점검이 끝나면 자동으로 새로고침돼요 · ${m.t ? new Date(m.t).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) + " 시작" : ""}</small></div>`;
}
function endMaint() {
  clearTimeout(maintT); maintT = 0; rmMtBar();
  if (!maintLock) return;
  clearInterval(maintEnT); maintEnT = 0;
  const el = $("maintScreen"); if (el) el.querySelector("h2").textContent = "✅ 점검이 끝났어요! 새로고침할게요…";
  if (S && maintGain) addLog(`🛠 점검 기다려 줘서 고마워요! 기운 +${maintGain}`);
  maintSave().finally(() => setTimeout(() => location.reload(), 1200));
}
async function setMaint(on, text) {
  try {
    const now = Date.now();
    await setDoc(doc(db, "notice", "maint"), { text: (text || maintNow?.text || "더 재밌게 만드는 중이야! 조금만 기다려줘 🙏").slice(0, 120), kind: "fix", on, t: on ? now : (maintNow?.t || now), ...(on ? {} : { end: now }), by: S?.owner || "" });
    toast(on ? "🛠 점검 시작! 친구들 화면이 곧 멈춰" : "✅ 점검 끝! 친구들 화면이 새로고침돼"); closeModal();
  } catch (e) { console.error(e); toast("실패… Firestore 규칙을 확인해줘"); }
}
function openMaintAdmin() {
  if (!isDev()) return;
  openModal("🛠 서버 점검", `<p class="mnote">켜면 접속한 친구들 화면이 <b>점검 중</b>으로 바뀌어. 뭔가 하고 있던 친구는 <b>10초 카운트다운</b> 뒤에 저장하고 멈춰. 끄면 다들 자동 새로고침돼서 새 버전을 받아. (운영자는 계속 쓸 수 있어)</p>
    <p class="mnote">지금: <b>${maintNow ? `🛠 점검 중 · ${mtSince(maintNow.t)}` : "✅ 정상"}</b></p>
    <textarea id="mtText" maxlength="120" rows="2" class="ntText" placeholder="예) v31 업데이트 중! 5분이면 끝나요 🙏">${esc(maintNow?.text || "")}</textarea>
    <div class="mrow"><button class="go" id="mtOn">🛠 점검 시작</button><button class="ghost" id="mtOff" ${maintNow ? "" : "disabled"}>✅ 점검 끝내기</button></div>
    <p class="mnote">💡 순서: 점검 시작 → git push → Vercel 배포 끝나면 → 점검 끝내기</p>
    <div class="mrow"><button class="ghost" id="mtVis">👀 점검 중 접속 기록 보기</button></div>
    <h4 class="setH">📲 강제 업데이트</h4>
    <p class="mnote">이 버전보다 옛날 버전을 쓰는 친구는 화면이 막히고 "업데이트" 버튼만 보여 (운영자는 안 막힘). 지금 내 버전: <b>${APP_BUILD}</b> <small>(v57-10부터 큰버전×100+작은버전 · 예: v57-11 → 5711)</small> · 설정된 최소: <b>${minVer || "없음"}</b></p>
    <div class="mrow"><input id="mvIn" type="number" step="1" min="0" value="${minVer || APP_BUILD}" style="width:100px"><button class="go" id="mvSet">설정</button><button class="ghost" id="mvOff" ${minVer ? "" : "disabled"}>끄기</button></div>
    <p class="mnote">💡 꼭 새 버전을 <b>배포한 다음</b>에 설정해 줘 (안 그러면 다들 업데이트할 게 없는데 막혀)</p>`);
  $("mvSet").onclick = () => { const v = +$("mvIn").value; if (!(v > 0)) return toast("숫자를 넣어줘 (예: v57-10 → 5710)"); if (v > APP_BUILD && !confirm(`지금 내 버전(${APP_BUILD})보다 높아! 정말 ${v} 로 설정할까?`)) return; setMinVer(v).then(() => openMaintAdmin()); };
  $("mvOff").onclick = () => setMinVer(0).then(() => openMaintAdmin());
  $("mtOn").onclick = () => setMaint(true, $("mtText").value.trim());
  $("mtOff").onclick = () => setMaint(false);
  $("mtVis").onclick = () => openMaintVisits();
}
/* v57-8 👀 점검 중에 들어온 사람 기록 (운영자만 봄)
   mvisit/{점검시작t}_{uid} : uid · owner · name · breed · ms(점검 시작) · t(처음) · last(마지막) · n(들어온 횟수) · v(버전) · dv(기기) */
let mvLogged = 0;
async function logMaintVisit() {
  if (!uid || !S || isDev() || !maintNow?.t || mvLogged === maintNow.t) return;
  mvLogged = maintNow.t;
  const id = `${maintNow.t}_${uid}`, now = Date.now();
  const dv = (IS_NATIVE ? "앱" : isStandalone() ? "홈 화면" : "브라우저") + " · " + (isIOS() ? "아이폰" : /android/i.test(navigator.userAgent) ? "안드로이드" : "PC");
  try { await updateDoc(doc(db, "mvisit", id), { n: increment(1), last: now, v: APP_VERSION }); }
  catch (e) {
    try { await setDoc(doc(db, "mvisit", id), { uid, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: String(S.breed || "golden").slice(0, 20), ms: maintNow.t, t: now, last: now, n: 1, v: APP_VERSION, dv }); }
    catch (e2) { console.warn("mvisit", e2); }
  }
}
async function mvSelfTest() {                               // 운영자 계정으로 시험 기록 하나 써 보고 지우기 → 규칙 게시됐는지 바로 확인
  const ms = 1000, id = `${ms}_${uid}`, now = Date.now();
  try {
    await setDoc(doc(db, "mvisit", id), { uid, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: String(S.breed || "golden").slice(0, 20), ms, t: now, last: now, n: 1, v: APP_VERSION, dv: "테스트" });
    await deleteDoc(doc(db, "mvisit", id));
    toast("✅ 기록 저장 OK · 규칙 게시돼 있어요");
  } catch (e) { console.error(e); toast(`❌ 저장 실패 (${e.code || e.message}) · firestore.rules 를 다시 게시해 주세요`); }
}
async function openMaintVisits() {
  if (!isDev()) return;
  openModal("👀 점검 중 접속 기록", `<div class="mFullPage"><p class="mnote">불러오는 중…</p></div>`);
  let rows = [];
  try { const qs = await getDocs(query(collection(db, "mvisit"), orderBy("last", "desc"), limit(300))); rows = qs.docs.map(d => ({ id: d.id, ...d.data() })); }
  catch (e) { console.error(e); $("mBody").innerHTML = `<p class="mnote">못 불러왔어 (${esc(e.code || e.message || "")})… Firestore 규칙(mvisit)을 게시했는지 확인해줘</p><div class="mrow"><button class="go" id="mvTest">🧪 기록 저장 테스트</button></div>`; $("mvTest").onclick = mvSelfTest; return; }
  if ($("mTitle").textContent.indexOf("접속 기록") < 0) return;
  const by = {}; rows.forEach(r => (by[r.ms] = by[r.ms] || []).push(r));
  const keys = Object.keys(by).map(Number).sort((a, b) => b - a);
  const md = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${hhmm(d)}`; };
  $("mBody").innerHTML = `<div class="mFullPage">
    <p class="mnote">점검 화면을 본 친구들이에요 (로그인한 친구만 · 운영자 빼고) · 같은 점검에 여러 번 들어오면 횟수가 올라가요<br>⚠️ v57-8 이후 버전으로 들어온 친구만 기록돼요 (예전 주소·예전 버전은 기록 코드가 없어요)</p>
    <div class="mrow"><button class="ghost mini" id="mvTest">🧪 기록 저장 테스트</button></div>
    ${keys.length ? keys.map(k => { const list = by[k]; return `<h4 class="fiH">🛠 ${md(k)} 점검${maintNow?.t === k ? " <small>· 지금 진행 중</small>" : ""} <small>${list.length}명 · ${list.reduce((a, r) => a + (r.n || 1), 0)}번</small></h4>
      <ul class="mvList">${list.map(r => `<li><span class="mvA">${spr(r.breed || "golden")}</span><span class="mvN"><b>${esc(r.owner || "?")}네 ${esc(r.name || "")}</b><small>${md(r.t)} 처음 · ${md(r.last)} 마지막 · ${esc(r.dv || "")} · ${esc(r.v || "")}</small></span><em>${r.n || 1}번</em></li>`).join("")}</ul>
      <div class="mrow"><button class="ghost mini" data-mvdel="${k}">🗑 이 점검 기록 지우기</button></div>`; }).join("")
      : emptyArt("아직 점검 중에 들어온 친구가 없어요")}</div>`;
  if ($("mvTest")) $("mvTest").onclick = mvSelfTest;
  $("mBody").querySelectorAll("[data-mvdel]").forEach(b => b.onclick = async () => {
    const k = +b.dataset.mvdel; if (!confirm(`${md(k)} 점검 기록 ${by[k].length}개를 지울까?`)) return;
    try { await Promise.all(by[k].map(r => deleteDoc(doc(db, "mvisit", r.id)))); toast("🗑 지웠어"); openMaintVisits(); } catch (e) { console.error(e); toast("지우기 실패"); }
  });
}
setTimeout(listenMaint, 0);       // 모듈이 다 읽힌 다음에 시작
/* =========================================================
   v43 👻 운영자를 찾아라 · 그림자 모드
   운영자가 광장에서 👻 버튼 → 내 아이가 다른 사람 화면에서 그림자(???)로 (거의 투명, 가끔 깜빡 보임)
   · 켜면 그날 기록(events/ghost_날짜)이 켜지고 끄면 꺼짐 · 같은 날은 같은 회차 → 보상 하루 1번 (S.ghost → pub 에도 실림)
   · 이벤트 창엔 상시 카드 1장 · 팝업 없음 · 광장에 '👀 기척' 한 줄 · 🎉 칩에 보라 점
   · 접속 인원·얼굴·입장 알림·도시·낚시터 목록에서 빠짐 · 수다는 "👻 ???" 로
   · 보일 때 톡 → 이벤트마다 1번 (claims 기록) · 처음이면 히든 업적 🏅 + 🌻100, 그다음부터 🌻30
   · 누가 찾으면 운영자한테 "👀 ○○네가 나를 찾았어!"
   ========================================================= */
const GHOST_ACH = "운영자를 찾아라", GHOST_FIRST = 100, GHOST_AGAIN = 30;
let ghostBusy = false, ghostClaimUnsub = null, ghostClaimSeen = null;
const ghostEv = id => id && events.find(e => e.id === id && e.ghost && evActive(e));
const isGhost = d => !!ghostEv(d?.ghost);                 // 이 사람이 지금 그림자인지
const meGhost = () => !!(S && isGhost(S));
const hidRow = d => d !== S && (d?.hide || isGhost(d));
const meHidden = () => !!S && (!!S.hide || meGhost());     // 나 지금 숨어 있나 (그림자 켜짐 = 무조건 숨음)     // 다른 사람 화면에서 빼야 하는 사람 (숨은 운영자)
async function toggleGhost() {
  if (!isDev() || !S) return;
  const b = $("pzGhostBtn"); if (b) b.disabled = true;
  try {
    if (meGhost()) {
      await updateDoc(doc(db, "events", S.ghost), { on: false });
      S.ghost = null; toast("👻 그림자 모드 끝! (광장을 나갈 때까지는 계속 안 보여)");
    } else {
      // v43: 하루에 기록 1개 (ghost_날짜) · 같은 날 껐다 켜도 같은 회차 → 보상은 하루 1번
      const d = new Date(), gid = "ghost_" + dayKey(), t0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      await setDoc(doc(db, "events", gid), { title: `👻 ${d.getMonth() + 1}/${d.getDate()} 그림자`, desc: "", icon: "👻", start: t0, end: t0 + 864e5 - 1000, items: {}, on: true, ghost: true, by: uid, t: Date.now() });
      S.ghost = gid; S.hide = true; toast("👻 그림자 모드 시작! 나는 숨고 그림자가 돌아다녀 (밤 12시엔 저절로 끝)");
    }
    S.seen = Date.now(); save(true);
  } catch (e) { console.error(e); toast("👻 못 바꿨어… 잠시 후 다시"); }
  if (b) b.disabled = false;
  paintGhostBtn(); listenGhostClaims(); if (plazaOn) plazaSync();
}
function paintHideNote() {                              // 운영자 화면: 지금 숨어 있는지 안내
  const f = $("pzField"); if (!f) return;
  let n = $("pzHideNote");
  if (!meHidden()) { n?.remove(); return; }
  if (!n) { n = document.createElement("div"); n.id = "pzHideNote"; n.className = "pzHideNote"; f.appendChild(n); }
  n.textContent = meGhost() ? "👻 그림자 모드 · 다른 사람 화면엔 내 아이 대신 그림자만 보여 · 수다는 ???로" : "🫥 아직 숨는 중 · 광장을 나가면 원래대로 보여";
}
function paintGhostBtn() {
  const b = $("pzGhostBtn"); if (!b) return;
  const on = meGhost(); b.classList.toggle("on", on); b.textContent = "👻"; paintHideNote();   // 켜졌는지는 색으로만 (글자가 늘면 우리 집으로 버튼이 밀려서)
  b.title = on ? "그림자 모드 끄기" : "그림자 모드 (운영자만)";
}
function listenGhostClaims() {                            // 운영자: 누가 나를 찾았는지
  const id = meGhost() ? S.ghost : null;
  if (ghostClaimSeen?.id === id) return;
  ghostClaimUnsub?.(); ghostClaimUnsub = null; ghostClaimSeen = { id, n: null };
  if (!id) return;
  ghostClaimUnsub = onSnapshot(collection(db, "events", id, "claims"), q => {
    const first = ghostClaimSeen.n === null; ghostClaimSeen.n = q.size;
    if (first) return;
    q.docChanges().filter(c => c.type === "added").forEach(c => { const o = c.doc.data().owner || "누군가"; toast(`👀 ${o}네가 나를 찾았어!`); notify("👀 들켰다!", `${o}네가 나를 찾았어`, "ghost"); });
  }, e => console.error(e));
}
function ghostTick(p, dt) {                               // 그림자: 숨었다 ↔ 잠깐 보였다
  const now = Date.now();
  if (!p.gNext) { p.gVis = false; p.gNext = now + 15000 + Math.random() * 20000; }
  if (now > p.gNext) { p.gVis = !p.gVis; p.gNext = now + (p.gVis ? 1800 + Math.random() * 900 : 25000 + Math.random() * 25000); }   // 2초쯤 잠깐 · 25~50초마다
  p.el.classList.toggle("on", !!p.gVis);
}
/* v44 👻 그림자 기록: 누가 언제 그림자를 눌렀는지 (ghostLog · 운영자만 읽기) */
function ghostLog(kind) {
  addDoc(collection(db, "ghostLog"), { uid, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), ch: S.ch || 0, day: dayKey(), t: Date.now(), kind }).catch(e => console.error(e));
}
async function openGhostLog() {
  if (!isDev()) return;
  openModal("👻 그림자 기록", `<p class="mnote">불러오는 중…</p>`);
  let L = [];
  try { L = (await getDocs(query(collection(db, "ghostLog"), orderBy("t", "desc"), limit(200)))).docs.map(d => d.data()).sort((a, b) => b.t - a.t); }
  catch (e) { console.error(e); $("mBody").innerHTML = `<p class="mnote">못 불러왔어… Firestore 규칙을 게시했는지 확인해줘</p>`; return; }
  const K = { first: "🏆 처음 찾음 (히든 업적)", day: "🎁 오늘 찾음", again: "🔁 또 누름 (이미 찾은 날)" };
  const byDay = {}; for (const x of L) (byDay[x.day] ??= []).push(x);
  const fmtD = k => `${+k.slice(4, 6)}/${+k.slice(6, 8)}`;
  $("mBody").innerHTML = L.length ? `<p class="mnote">최근 200개 · 운영자만 볼 수 있어</p>${Object.entries(byDay).map(([d, xs]) => {
    const who = new Set(xs.filter(x => x.kind !== "again").map(x => x.uid)).size;
    return `<h4 class="frH">📅 ${fmtD(d)} · 찾은 사람 ${who}명 · 누른 횟수 ${xs.length}번</h4><ul class="ghLog">${xs.map(x => `<li><span>${hhmm(x.t)}</span><b>${esc(x.owner || "?")}네 ${esc(x.name || "")}</b><small>${x.ch ? x.ch + "채널 · " : ""}${K[x.kind] || x.kind}</small></li>`).join("")}</ul>`; }).join("")}`
    : `<p class="mnote">아직 그림자를 누른 사람이 없어 👻</p>`;
}
async function catchGhost(id, p) {
  if (!p?.gVis || !S) return;
  const ev = ghostEv(p.d.ghost); if (!ev) return;
  p.gVis = false; p.gNext = Date.now() + 20000 + Math.random() * 20000;
  p.el.classList.remove("on"); p.el.classList.add("poof"); setTimeout(() => p.el.classList.remove("poof"), 700);
  if (evGot.has(ev.id) || S.ghostDay === dayKey() || ghostBusy) { if (!ghostBusy) ghostLog("again"); toast("👻 오늘은 이미 찾았어! 그림자는 내일 또 나타날지도…"); return; }
  ghostBusy = true;
  try { await setDoc(doc(db, "events", ev.id, "claims", uid), { t: Date.now(), owner: String(S.owner || "").slice(0, 10) }); }   // 이벤트마다 1번 (서버 규칙)
  catch (e) { ghostBusy = false; console.error(e); evGot.add(ev.id); S.ghostDay = dayKey(); save(); ghostLog("again"); toast("👻 오늘은 이미 찾았어!"); return; }
  ghostBusy = false; evGot.add(ev.id); S.ghostN = (S.ghostN || 0) + 1; S.ghostDay = dayKey();
  const first = !(S.achieved || []).includes(GHOST_ACH);
  ghostLog(first ? "first" : "day");
  if (first) {
    const bh = giveBadge(GHOST_ACH); addSeeds(GHOST_FIRST, "ghost");
    addLog(`👻 히든 업적! 그림자의 정체는… 운영자였어! 🌻+${GHOST_FIRST}`);
    openModal("👻 그림자를 잡았다!", `<div class="ghostGot"><span>${sprA("golden", false, {})}</span>
      <p><b>앗, 들켰다!</b><br>그림자의 정체는… <b>운영자</b>였어! 🎉</p>${bh}<p class="ghostRw">🌻 씨앗 +${GHOST_FIRST}</p>
      <small>🏆 업적 도감에 히든 업적이 열렸어 · 운영자는 가끔 또 그림자가 되어 숨어 있을지도…? (하루 1번)</small></div>`);
  } else {
    addSeeds(GHOST_AGAIN, "ghost"); addLog(`👻 오늘도 그림자(운영자)를 찾았다! 🌻+${GHOST_AGAIN}`);
    toast(`👻 또 찾았다! 역시 운영자였어 · 오늘의 보너스 🌻+${GHOST_AGAIN}`);
  }
  render(); save(true); paintEvChip(); if ($("evBox")) paintEvents();
}
function listenNotice() {
  if (noticeUnsub) return;
  noticeUnsub = onSnapshot(doc(db, "notice", "current"), snap => {
    const n = snap.exists() ? snap.data() : null, was = noticeNow?.t;
    noticeNow = n && n.on ? n : null;
    paintNotice();
    if (noticeNow && was && noticeNow.t !== was) { toast(`${NOTICE_KIND[noticeNow.kind] || "📢"} 새 공지가 올라왔어!`); notify(`${NOTICE_KIND[noticeNow.kind] || "📢 공지"}`, noticeNow.text, "notice"); }
  }, e => console.error(e));
}
function paintNotice() {
  let bar = $("noticeBar");
  const n = noticeNow, seen = (() => { try { return localStorage.getItem("noticeSeen"); } catch (e) { return null; } })();
  const show = n && String(n.t) !== seen;
  if (!bar) { bar = document.createElement("div"); bar.id = "noticeBar"; document.body.appendChild(bar); }
  bar.hidden = !show; document.body.classList.toggle("hasNotice", !!show);
  if (!show) return;
  bar.className = "nk-" + (n.kind || "info");
  bar.innerHTML = `<b>${NOTICE_KIND[n.kind] || "📢 공지"}</b><span>${esc(n.text)}</span><small>${new Date(n.t).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small><button aria-label="공지 닫기">✕</button>`;
  bar.querySelector("button").onclick = () => { try { localStorage.setItem("noticeSeen", String(n.t)); } catch (e) { } paintNotice(); };
  bar.querySelector("span").onclick = () => { bar.classList.toggle("open"); fitNotice(); };
  fitNotice();
}
function fitNotice() {             // 공지 높이만큼 화면을 내려서 안 가리게
  const bar = $("noticeBar"), h = bar && !bar.hidden ? bar.offsetHeight : 0;
  document.documentElement.style.setProperty("--ntH", h + "px");
}
window.addEventListener("resize", () => fitNotice());
function openNoticeAdmin() {
  if (!isDev()) return;
  const n = noticeNow;
  openModal("📢 실시간 공지", `<p class="mnote">올리는 순간 접속한 모두의 화면 위쪽에 떠. (닫으면 그 공지는 다시 안 떠)</p>
    ${n ? `<div class="ntCur"><b>지금 공지</b> ${NOTICE_KIND[n.kind]} ${esc(n.text)}</div>` : `<p class="mnote">지금 올라간 공지 없음</p>`}
    <div class="askCats">${Object.entries(NOTICE_KIND).map(([k, v]) => `<label><input type="radio" name="ntKind" value="${k}" ${(n?.kind || "info") === k ? "checked" : ""}><span>${v}</span></label>`).join("")}</div>
    <textarea id="ntText" maxlength="120" rows="3" class="ntText" placeholder="예) 오늘 6시에 업데이트 합니다! 잠깐 새로고침이 필요할 수 있어요 🙏">${esc(n?.text || "")}</textarea>
    <div class="mrow"><button class="go" id="ntPost">📢 올리기</button>${n ? `<button class="ghost" id="ntOff">공지 내리기</button>` : ""}</div>`);
  $("ntPost").onclick = async () => {
    const text = $("ntText").value.trim().slice(0, 120), kind = $("mBody").querySelector("[name=ntKind]:checked").value;
    if (!text) { toast("공지 내용을 적어줘"); return; }
    try { await setDoc(doc(db, "notice", "current"), { text, kind, t: Date.now(), on: true, by: S?.owner || "" }); toast("📢 공지 올렸어!"); closeModal(); }
    catch (e) { console.error(e); toast("실패… Firestore 규칙을 게시했는지 확인해줘"); }
  };
  if ($("ntOff")) $("ntOff").onclick = async () => {
    try { await setDoc(doc(db, "notice", "current"), { ...n, on: false }); toast("공지 내렸어"); closeModal(); } catch (e) { console.error(e); toast("실패…"); }
  };
}


/* =========================================================
   v25 🏆 업적 한정 액세서리
   ========================================================= */
const ACH_ACC = {
  antlers: { i: "🦌", ach: "물고기 도감 다 모으기 (겨울 한정 포함)", prog: () => [Object.keys(S.fish || {}).length, FISH.length] },
  beard:   { i: "🎅", ach: "씨앗 쌓기 한 판에 🎯 딱 맞춤 5번 이상 × 3판", prog: () => [S.stackPerf || 0, 3] },
  snowscarf: { i: "⛄", ach: "광장에서 친구들이랑 눈사람 완성하기 (12~1월)", prog: () => [(S.accOwned || []).includes("snowscarf") ? 1 : 0, 1] }
};
function checkAchAcc() {
  if (!S) return;
  const got = [];
  for (const [k, a] of Object.entries(ACH_ACC)) {
    const [n, need] = a.prog();
    if (n >= need && !(S.accOwned || []).includes(k)) { S.accOwned = [...(S.accOwned || []), k]; got.push(k); addLog(`🏆 업적 달성! 한정 액세서리 '${ACCS[k].n}' 획득`); }
  }
  if (!got.length) return;
  save(true);
  setTimeout(() => {
    const html = `<div class="achGot">${got.map(k => `<div><span>${sprA(S.breed, false, { [ACCS[k].slot]: k })}</span><b>${ACH_ACC[k].i} ${ACCS[k].n}</b><small>${ACH_ACC[k].ach}</small></div>`).join("")}</div><p class="mnote" style="text-align:center;margin-top:10px">🎀 옷장에서 입혀봐!</p>`;
    if ($("modal").hidden) openModal("🏆 업적 달성! 한정 액세서리", html); else toast(`🏆 업적 달성! ${got.map(k => ACCS[k].n).join(", ")} 획득`);
  }, 1200);
}


/* =========================================================
   v25 🍪 간식 상점 (사자마자 먹이기, 경험치 없음 · 상태만)
   ========================================================= */
const SNACKS = [
  { k: "seed",   n: "해바라기씨 한 줌", i: "🌻", price: 5,  d: "배부름 +15 · 행복 +5",  fx: { hunger: 15, happy: 5 } },
  { k: "carrot", n: "당근 스틱",       i: "🥕", price: 8,  d: "배부름 +25",           fx: { hunger: 25 } },
  { k: "brocc",  n: "브로콜리",        i: "🥦", price: 8,  d: "배부름 +20 · 청결 +5",  fx: { hunger: 20, clean: 5 } },
  { k: "apple",  n: "사과 조각",       i: "🍎", price: 10, d: "배부름 +20 · 행복 +10", fx: { hunger: 20, happy: 10 } },
  { k: "cheese", n: "치즈 한 조각",     i: "🧀", price: 12, d: "행복 +20",             fx: { happy: 20 } },
  { k: "worm",   n: "밀웜",            i: "🐛", price: 15, d: "배부름 +35",           fx: { hunger: 35 } },
  { k: "berry",  n: "딸기",            i: "🍓", price: 18, d: "행복 +30",             fx: { happy: 30 } },
  { k: "cake",   n: "미니 케이크",      i: "🎂", price: 60, d: "모든 상태 +20 · 하루 1개", fx: { hunger: 20, happy: 20, clean: 20, energy: 20 } }
];
const favSnack = b => ({ guinea: "carrot", sugar: "apple", hedgehog: "worm", frog: "worm" })[b] || "seed";
function buySnack(k) {
  const n = SNACKS.find(x => x.k === k); if (!n || !S) return;
  if (S.sleeping) { toast("자고 있어서 못 먹어 💤"); return; }
  if (S.explore) { toast("탐험 중이라 집에 없어 🎒"); return; }
  if (k === "cake" && S.cakeDay === today()) { toast("케이크는 하루 1개만! 🎂"); return; }
  if (n.fx.hunger && !n.fx.happy && S.hunger >= 98) { toast("배불러서 못 먹겠대 🤰"); return; }
  if (S.seeds < n.price) { toast(`씨앗이 ${n.price - S.seeds}개 모자라!`); return; }
  addSeeds(-n.price, "snack");
  for (const [st, v] of Object.entries(n.fx)) S[st] = clamp(S[st] + v);
  const fav = favSnack(S.breed) === k;
  if (fav) S.happy = clamp(S.happy + 10);
  if (k === "cake") S.cakeDay = today();
  addLog(`🍪 ${n.n} 냠냠${fav ? " (최애 간식! 행복 +10)" : ""} 🌻-${n.price}`); mission("shop");
  render(); save(true); fx(n.i); if (fav) fx("💕");
  toast(fav ? `${n.i} 최애 간식이다!! 💕` : `${n.i} 냠냠!`);
  openShop("snack");
}

Object.assign(PROPS, {
  bigTree: () => art(56, 84, ({ R, E, P }) => {
    const tiers = [[8, 22, 9], [18, 34, 15], [30, 48, 21], [44, 62, 27]];
    for (const [top, bot, hw] of tiers) for (let y = top; y <= bot; y++) { const w = Math.round((y - top) / (bot - top) * hw) + 2; R(28 - w, y, 27 + w, y, (y - top) % 4 === 0 ? "G" : "g"); }
    R(24, 63, 31, 72, "k");
    for (let i = 0; i < 5; i++) { R(25 - i, 1 + i, 30 + i, 1 + i, "y"); } R(26, 6, 29, 8, "y"); P(27, 0, "y"); P(28, 0, "y");
    for (const [x, y, c] of [[22, 16, "r"], [33, 20, "b"], [18, 28, "y"], [36, 30, "r"], [27, 25, "w"], [14, 40, "b"], [40, 42, "y"], [26, 38, "r"], [10, 55, "r"], [46, 56, "b"], [22, 52, "y"], [34, 50, "w"], [28, 58, "b"], [18, 60, "w"], [40, 61, "r"]]) { R(x, y, x + 1, y + 1, c); }
    for (let y = 22; y < 62; y += 9) for (let x = 0; x < 56; x++) { const yy = y + Math.round(Math.sin(x / 4) * 2); if (x % 3 === 0) P(x, yy, "l"); }
    R(8, 70, 19, 79, "r"); R(13, 70, 14, 79, "y"); R(8, 74, 19, 75, "y"); R(36, 72, 47, 81, "b"); R(41, 72, 42, 81, "w"); R(36, 76, 47, 77, "w"); R(20, 74, 27, 81, "y"); R(23, 74, 24, 81, "r");
  }, { g: "#4f9a58", G: "#3f8248", k: "#7a4a32", y: "#ffd04a", r: "#ef4f5a", b: "#6fb8ff", w: "#ffffff", l: "#fff6b0" }, { flat: "ylw" })
});


/* =========================================================
   v25 💾 자동 백업 (hamsters/{uid}/backups/{YYYYMMDD}) — 날짜별 1개, 최근 7일
   하루 중엔 30분마다 그날 백업을 최신으로 갱신 → 어제 백업 = 어제 마지막 상태
   ========================================================= */
async function autoBackup() {
  if (!S || !uid) return;
  const key = dayKey();
  try {
    const { log, ...rest } = S;
    await setDoc(doc(db, "hamsters", uid, "backups", key), noUndef({ ...rest, log: (log || []).slice(0, 5), _at: Date.now() }));
    if (S.backupDay !== key) {
      S.backupDay = key; save();
      const q = await getDocs(collection(db, "hamsters", uid, "backups"));
      const old = q.docs.map(d => d.id).sort().reverse().slice(7);
      await Promise.all(old.map(id => deleteDoc(doc(db, "hamsters", uid, "backups", id))));
    }
  } catch (e) { console.error("backup", e); }
}

/* =========================================================
   v25 📊 운영자 대시보드 + 🔄 백업에서 원클릭 복원
   ========================================================= */
const agoTxt = t => { if (!t) return "-"; const m = (Date.now() - t) / 60000; return m < 3 ? "🟢 접속 중" : m < 60 ? `${Math.floor(m)}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`; };
/* v30 🌻 씨앗 통계 (운영자 대시보드) */
let sstDays = 7, sstKind = "seed";                         // v56: 🪙 코인 통계도
function seedStatsHTML(days) {
  const F = sstKind === "coin" ? "cst" : "sst", U = sstKind === "coin" ? "코인" : "씨앗";
  const keys = []; for (let i = 0; i < days; i++) { const d = new Date(Date.now() - i * 864e5); keys.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`); }
  const E = {}, P = {}, who = [];
  for (const r of devRows) {
    const d = r.id === uid ? S : r.d; let e = 0, sp = 0;
    for (const k of keys) { const x = d?.[F]?.[k]; if (!x) continue;
      for (const [s, n] of Object.entries(x.e || {})) { E[s] = (E[s] || 0) + n; e += n; }
      for (const [s, n] of Object.entries(x.s || {})) { P[s] = (P[s] || 0) + n; sp += n; } }
    if (e || sp) who.push({ d, e, sp });
  }
  const tE = Object.values(E).reduce((a, b) => a + b, 0), tP = Object.values(P).reduce((a, b) => a + b, 0);
  if (!tE && !tP) return `<p class="mnote">아직 기록이 없어 · ${sstKind === "coin" ? "코인 기록은 v55-2부터 쌓여" : "친구들이 v30으로 접속해서 씨앗을 벌거나 쓰면 쌓여"}</p>`;
  const bars = (o, tot, cls) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<li><span>${LEDGER_SRC[k] || k}</span><i class="${cls}" style="width:${Math.max(3, n / tot * 100)}%"></i><b>${n}</b><small>${Math.round(n / tot * 100)}%</small></li>`).join("");
  const top = who.sort((a, b) => b.e - a.e).slice(0, 5);
  return `<div class="sstSum"><span>💰 번 ${U} <b>${tE}</b></span><span>🛍 쓴 ${U} <b>${tP}</b></span><span class="${tE - tP > 0 ? "up" : "dn"}">${tE - tP >= 0 ? "📈 남은" : "📉 모자란"} <b>${Math.abs(tE - tP)}</b></span><span>🙋 활동 <b>${who.length}</b>명 · 1명당 하루 <b>${Math.round(tE / Math.max(1, who.length) / days)}</b>개 벌어</span></div>
    <div class="sstCols"><div><h4>💰 어디서 벌었나</h4><ul class="sstBars">${bars(E, tE || 1, "e")}</ul></div><div><h4>🛍 어디에 썼나</h4><ul class="sstBars">${bars(P, tP || 1, "s")}</ul></div></div>
    <h4 class="sstH">🏆 많이 번 친구</h4><ol class="sstTop">${top.map(x => `<li><b>${esc(x.d.owner || "")}네 ${esc(x.d.name)}</b><span>+${x.e} / -${x.sp}</span></li>`).join("")}</ol>
    <p class="mnote">💡 한 곳에서만 너무 많이 벌리면 그 보상을 줄이고, 아무도 안 쓰는 곳은 가격을 내려봐</p>`;
}
async function openDashboard() {
  if (!isDev()) return;
  await loadDevRows();
  const list = [...devRows].sort((a, b) => (b.d.seen || 0) - (a.d.seen || 0));
  const now = Date.now(), dk = today();
  const on = list.filter(r => now - (r.d.seen || 0) < PLAZA_ON_MS).length, todayN = list.filter(r => r.d.lastDaily === dk).length, oldV = list.filter(r => r.d.ver && r.d.ver !== APP_VERSION).length;
  const susN = list.filter(r => susOf(r.d).length).length, whoN = list.filter(r => r.d.who).length;
  list.sort((a, b) => (susOf(b.d).length ? 1 : 0) - (susOf(a.d).length ? 1 : 0));
  openModal("📊 운영자 대시보드", `<div class="dbSum"><span class="${susN ? "warn" : ""}">🚩 수상 <b>${susN}</b>명</span><span>🙋 실명 <b>${whoN}</b>/${list.length}</span><span>👥 전체 <b>${list.length}</b>명</span><span>📅 오늘 접속 <b>${todayN}</b></span><span>🟢 접속 중 <b>${on}</b></span><span class="${oldV ? "warn" : ""}">⚠️ 구버전 <b>${oldV}</b></span><span>🪙 코인 합계 <b>${list.reduce((a, r) => a + (r.d.coins || 0), 0)}</b></span><span>🌻 씨앗 합계 <b>${list.reduce((a, r) => a + (r.d.seeds || 0), 0)}</b></span></div>
    <div class="dbFind"><input id="dbQ" type="search" placeholder="🔍 아이 이름 · 별명 · 실명 · 이메일 검색" autocomplete="off"><button class="ghost" id="dbSus" aria-pressed="false">🚩 수상한 계정만</button></div>
    <div class="dbWrap"><table class="dbT"><thead><tr><th>아이</th><th>실명 · 나이</th><th>Lv · XP</th><th>🌻</th><th>🪙</th><th>🏅</th><th>버전</th><th title="저장 데이터 크기">💾</th><th>마지막 접속</th><th></th></tr></thead><tbody>
    ${list.map(r => { const d = r.d, L = lvl(d.exp || 0).l, warnSeed = (d.seeds || 0) < 5, warnVer = d.ver && d.ver !== APP_VERSION;
      const sus = susOf(d), q = [d.name, d.owner, d.pet2?.name, d.who?.nm, d.mail].filter(Boolean).join(" ").toLowerCase();
      return `<tr class="${sus.length ? "dbSusRow" : ""}" data-q="${esc(q)}" data-sus="${sus.length ? 1 : 0}"><td><span class="dbAv">${spr(d.breed)}</span><b>${esc(d.name)}</b><small>${esc(d.owner || "")}네${d.pet2 ? ` · 둘째 ${esc(d.pet2.name)}` : ""}</small>${sus.length ? `<small class="dbSusTag">🚩 ${sus.join(" · ")}</small>` : ""}</td>
        <td>${d.who ? `<b>${esc(d.who.nm)}</b><small>만 ${ageOf(d.who.bd)}세 · ${esc(d.who.bd)}</small>` : `<small class="mnote">미입력</small>`}${d.mail ? `<small class="dbMail">${esc(d.mail)}</small>` : ""}</td>
        <td>Lv.${L}<small>${Math.floor(d.exp || 0)}</small></td><td class="${warnSeed ? "warn" : ""}">${d.seeds ?? "-"}</td><td>${d.coins ?? "-"}${d.coinMig ? "" : "<small>미전환</small>"}</td><td>${d.badges || 0}</td>
        <td class="${warnVer ? "warn" : ""}">${d.ver || "?"}</td><td class="${JSON.stringify(d).length > 200 * 1024 ? "warn" : ""}">${Math.round(JSON.stringify(d).length / 1024)}KB</td><td>${agoTxt(d.seen)}</td>
        <td class="dbAct"><button data-who="${r.id}" title="누구인지 보기">🔎</button><button data-dbg="${r.id}" title="선물 보내기">📬</button><button data-dbr="${r.id}" title="백업에서 복원">🔄</button></td></tr>`; }).join("")}
    </tbody></table></div>
    <p class="mnote" style="margin-top:8px">🔴 빨간색 = 씨앗 5개 미만 / 구버전(새로고침 안 함) · 🪙 "미전환" = 코인 바꾸기 창에서 아직 안 고른 사람 · 🔄 = 날짜별 자동 백업에서 원클릭 복원 · 🚩 = 조건 없는 아기 · 입양권 없이 온 둘째 · 하루 평균 경험치 3000 / 씨앗 2만 / 코인 5000 넘음 · 🔎 = 실명 · 이메일 자세히</p>
    <div class="dbTabs tabs" id="sstKind"><button data-sk="seed" aria-selected="${sstKind === "seed"}">🌻 씨앗 통계</button><button data-sk="coin" aria-selected="${sstKind === "coin"}">🪙 코인 통계</button></div>
    <div class="dbTabs tabs" id="sstTabs">${[1, 7, 14].map(n => `<button data-sd="${n}" aria-selected="${n === sstDays}">${n === 1 ? "오늘" : `최근 ${n}일`}</button>`).join("")}</div>
    <div id="sstBox">${seedStatsHTML(sstDays)}</div>`);
  $("sstKind").onclick = e => { const b = e.target.closest("[data-sk]"); if (!b) return; sstKind = b.dataset.sk; $("sstKind").querySelectorAll("button").forEach(x => x.setAttribute("aria-selected", x === b)); $("sstBox").innerHTML = seedStatsHTML(sstDays); };
  $("sstTabs").onclick = e => { const b = e.target.closest("[data-sd]"); if (!b) return; sstDays = +b.dataset.sd; $("sstTabs").querySelectorAll("button").forEach(x => x.setAttribute("aria-selected", x === b)); $("sstBox").innerHTML = seedStatsHTML(sstDays); };
  const dbFilter = () => { const q = ($("dbQ").value || "").trim().toLowerCase(), so = $("dbSus").getAttribute("aria-pressed") === "true";
    $("mBody").querySelectorAll(".dbT tbody tr").forEach(tr => tr.hidden = (q && !tr.dataset.q.includes(q)) || (so && tr.dataset.sus !== "1")); };
  $("dbQ").oninput = dbFilter;
  $("dbSus").onclick = () => { $("dbSus").setAttribute("aria-pressed", $("dbSus").getAttribute("aria-pressed") !== "true"); dbFilter(); };
  $("mBody").querySelectorAll("[data-dbg]").forEach(b => b.onclick = () => openGiftSend({ to: b.dataset.dbg }));
  $("mBody").querySelectorAll("[data-dbr]").forEach(b => b.onclick = () => openRestore(b.dataset.dbr));
}
async function openRestore(id) {
  if (!isDev()) return;
  const cur = friendOf(id) || (id === uid ? S : null);
  openModal("🔄 백업에서 복원", `<p class="mnote"><b>${esc(cur?.owner || "")}네 ${esc(cur?.name || "")}</b> · 지금 Lv.${lvl(cur?.exp || 0).l} (${Math.floor(cur?.exp || 0)} XP) · 🌻 ${cur?.seeds ?? "-"} · 🪙 ${cur?.coins ?? "-"}</p><div id="bkList" class="ckList"><p class="mnote">백업 불러오는 중…</p></div>`);
  try {
    const q = await getDocs(collection(db, "hamsters", id, "backups"));
    const bks = q.docs.map(d => ({ id: d.id, v: d.data() })).sort((a, b) => b.id.localeCompare(a.id));
    if (!$("bkList")) return;
    if (!bks.length) { $("bkList").innerHTML = `<p class="mnote">아직 백업이 없어 (v25 이후 접속하면 생겨)</p>`; return; }
    $("bkList").innerHTML = bks.map((b, i) => `<div class="ckItem"><span class="ckI">${spr(b.v.breed)}</span><div><b>${b.id.slice(4, 6)}월 ${b.id.slice(6)}일 백업</b>
      <small>${esc(b.v.name)} · ${sp(b.v.breed).n} · Lv.${lvl(b.v.exp || 0).l} (${Math.floor(b.v.exp || 0)} XP) · 🌻 ${b.v.seeds} · 🪙 ${b.v.coins ?? "-"} · 🏅 ${b.v.badges || 0}${b.v.pet2 ? ` · 둘째 ${esc(b.v.pet2.name)}` : ""}</small>
      <em>${new Date(b.v._at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} 저장</em></div>
      <button class="go" data-bk="${i}">이걸로 복원</button></div>`).join("");
    $("bkList").querySelectorAll("[data-bk]").forEach(btn => btn.onclick = async () => {
      const b = bks[+btn.dataset.bk];
      if (!confirm(`${b.id.slice(4, 6)}/${b.id.slice(6)} 백업으로 되돌릴까?\nLv.${lvl(b.v.exp || 0).l} · 🌻 ${b.v.seeds}\n\n지금 기록은 이 백업으로 바뀌어!`)) return;
      btn.disabled = true;
      try {
        const now = await getDoc(doc(db, "hamsters", id)), rev = (now.exists() ? now.data().rev || 0 : 0) + 1;
        const { _at, ...data } = b.v;
        const log = [{ t: Date.now(), m: `🔄 운영자가 ${b.id.slice(4, 6)}월 ${b.id.slice(6)}일 기록으로 복원해줬어요` }, ...((now.exists() && now.data().log) || [])].slice(0, 20);
        await setDoc(doc(db, "hamsters", id), { ...data, log, seen: now.exists() ? now.data().seen || 0 : 0, last: Date.now(), rev, dev: "admin", ver: APP_VERSION, restoredAt: Date.now() });
        toast("🔄 복원 완료! 친구 화면도 자동으로 바뀌어"); openDashboard();
      } catch (e) { console.error(e); toast(e.code === "permission-denied" ? "복원 실패… Firestore 규칙 게시했는지 확인해줘" : "복원 실패…"); btn.disabled = false; }
    });
  } catch (e) { console.error(e); if ($("bkList")) $("bkList").innerHTML = `<p class="mnote">못 불러왔어… 규칙을 확인해줘</p>`; }
}


/* =========================================================
   v25 ⛄ 다 같이 눈사람 만들기 (12월~1월, 비·천둥 오는 날 제외)
   snowman/{YYYYMMDD} : body·head(0~100) · who{uid: 굴린 횟수} · votes{uid: hat|bucket|santa}
   ========================================================= */
const SN_COST = 3, SN_STEP = 4, SN_MAX_ROLL = 20, SN_HATS = { hat: "🎩 신사 모자", bucket: "🧺 양동이", santa: "🎅 산타 모자" };
let snUnsub = null, snNow = null, snBusy = false;
const snSeason = () => { const m = new Date().getMonth(); return m === 11 || m === 0; };
const snRainy = () => WX === "rain" || WX === "storm";
const snRef = () => doc(db, "snowman", dayKey());
const snRolls = () => S.snRoll?.day === today() ? S.snRoll.n : 0;
const snDone = d => (d?.head || 0) >= 100;
const snHat = d => { const c = {}; Object.values(d?.votes || {}).forEach(v => c[v] = (c[v] || 0) + 1); return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] || "hat"; };
function snowArt(d) {
  const b = d?.body || 0, h = d?.head || 0, done = snDone(d), hat = snHat(d);
  const br = 5 + Math.round(b / 100 * 7), hr = h ? 3 + Math.round(h / 100 * 5) : 0;
  return art(30, 46, ({ E, R, P }) => {
    const by = 45 - br; E(15, by, br, br, "w"); E(15 - br * .3, by - br * .35, br * .5, br * .4, "W");
    if (hr) {
      const hy = by - br - hr + 2; E(15, hy, hr, hr, "w");
      if (done) {
        P(13, hy - 1, "k"); P(17, hy - 1, "k"); R(15, hy + 1, 19, hy + 1, "o"); P(15, hy + 2, "o");
        R(15 - br + 3, hy + hr, 15 + br - 3, hy + hr + 1, "r"); R(18, hy + hr + 2, 20, hy + hr + 5, "r");
        if (hat === "hat") { R(9, hy - hr - 1, 21, hy - hr, "k"); R(11, hy - hr - 6, 19, hy - hr - 1, "k"); R(11, hy - hr - 2, 19, hy - hr - 2, "r"); }
        if (hat === "bucket") { for (let y = hy - hr - 6; y <= hy - hr; y++) { const w = 4 + Math.round((y - (hy - hr - 6)) * .5); R(15 - w, y, 15 + w, y, "g"); } R(10, hy - hr - 4, 20, hy - hr - 4, "G"); }
        if (hat === "santa") { for (let y = hy - hr - 6; y <= hy - hr; y++) { const w = Math.round((y - (hy - hr - 6)) * .9) + 1; R(15 - w + 2, y, 15 + w + 2, y, "r"); } R(8, hy - hr, 22, hy - hr + 1, "w"); E(19, hy - hr - 7, 1.6, 1.6, "w"); }
        for (const y of [by - 3, by + 1, by + 5]) P(15, y, "k");
        R(15 - br - 4, by - 4, 15 - br, by - 4, "a"); P(15 - br - 5, by - 5, "a"); R(15 + br, by - 4, 15 + br + 4, by - 4, "a"); P(15 + br + 5, by - 5, "a");
      }
    }
  }, { w: "#ffffff", W: "#eef5ff", k: "#2a2a3a", o: "#ff9f4a", r: "#ef4f5a", g: "#9aa3ad", G: "#6f7780", a: "#8a5a3c" }, { flat: "kor" });
}
function startSnowman() {
  const box = $("snBox"); if (!box) return;
  if (!snSeason()) { box.hidden = true; return; }
  box.hidden = false;
  if (!snUnsub) snUnsub = onSnapshot(snRef(), x => { snNow = x.exists() ? x.data() : null; paintSnow(); }, e => { console.error(e); box.innerHTML = `<p class="mnote">눈사람을 못 불러왔어… (Firestore 규칙 게시 확인)</p>`; });
  paintSnow();
}
function paintSnow() {
  const box = $("snBox"); if (!box || !S) return;
  const d = snNow || { body: 0, head: 0, who: {}, votes: {} }, done = snDone(d), stage = done ? 3 : (d.body || 0) >= 100 ? 2 : 1;
  const pct = stage === 1 ? d.body || 0 : stage === 2 ? d.head || 0 : 100, who = Object.keys(d.who || {}).length, mine = d.who?.[uid] || 0;
  const rainy = snRainy(), myVote = d.votes?.[uid], got = S.snGot === dayKey();
  // 광장 위에 눈사람
  let f = $("pzSnow");
  if (!f && $("pzField")) { f = document.createElement("div"); f.id = "pzSnow"; f.className = "pzSnow"; $("pzField").appendChild(f); }
  if (f) { f.hidden = !(d.body > 0) || rainy && !done; f.innerHTML = snowArt(d) + `<em>${done ? "⛄ 완성!" : `⛄ ${stage === 1 ? "몸통" : "머리"} ${pct}%`}</em>`; }
  const steps = [["① 몸통 굴리기", 1], ["② 머리 굴리기", 2], ["③ 꾸미기 투표", 3]].map(([n, k]) => `<span class="snStep ${stage === k ? "on" : stage > k ? "ok" : ""}">${stage > k ? "✅ " : ""}${n}${stage === k && k < 3 ? ` <b>${pct}%</b>` : ""}</span>`).join("");
  let act;
  if (rainy && !done) act = `<button class="go snBtn" disabled>☔ 비가 와서<br><small>오늘은 눈이 녹아</small></button>`;
  else if (!done) act = `<button class="go snBtn" id="snRoll" ${snRolls() >= SN_MAX_ROLL ? "disabled" : ""}>❄️ 눈 굴리기<br><small>기운 ${SN_COST} · 오늘 ${snRolls()}/${SN_MAX_ROLL}</small></button>`;
  else if (mine && !got) act = `<button class="go snBtn" id="snGet">🎁 보상 받기<br><small>🌻+15 · 🧣 목도리</small></button>`;
  else act = `<button class="go snBtn" disabled>${got ? "✅ 보상 받음" : "⛄ 오늘 완성!"}<br><small>${mine ? "" : "다음엔 같이 굴리자!"}</small></button>`;
  box.innerHTML = `<div class="snArt">${snowArt(d)}</div><div class="snMid">
      <div class="snT">⛄ 다 같이 눈사람 만들기 <small>12월~1월 · 매일 새 눈사람${rainy ? " · ☔ 오늘은 비" : ""}</small></div>
      <div class="snSteps">${steps}</div>
      <div class="snBar"><i style="width:${stage === 3 ? 100 : pct}%"></i></div>
      ${stage === 3 ? `<div class="snVote">${Object.entries(SN_HATS).map(([k, n]) => `<button data-vote="${k}" class="${myVote === k ? "on" : ""}" ${mine ? "" : "disabled"}>${n} <b>${Object.values(d.votes || {}).filter(v => v === k).length}</b></button>`).join("")}</div>` : ""}
      <div class="snInfo">같이 굴린 친구 <b>${who}</b>명 · 나 <b>${mine}</b>번 굴림 · 완성하면 참여한 모두 🌻+15 · 🧣 눈사람 목도리(한정)</div></div>${act}`;
  if ($("snRoll")) $("snRoll").onclick = rollSnow;
  if ($("snGet")) $("snGet").onclick = claimSnow;
  box.querySelectorAll("[data-vote]").forEach(b => b.onclick = () => updateDoc(snRef(), { [`votes.${uid}`]: b.dataset.vote }).catch(e => { console.error(e); toast("투표 실패…"); }));
}
async function rollSnow() {
  if (snBusy || !S) return;
  if (S.sleeping) { toast("자고 있어 💤"); return; }
  if (S.sick) { toast("🤒 감기 걸려서 못 놀아… 도시 🏥 동물병원에 데려가 줘"); return; }
  if (S.energy < SN_COST) { toast(`기운이 ${SN_COST} 필요해 🌙`); return; }
  if (snRolls() >= SN_MAX_ROLL) { toast(`오늘은 ${SN_MAX_ROLL}번까지만 굴릴 수 있어`); return; }
  snBusy = true;
  try {
    let d = snNow;
    if (!d) { try { await setDoc(snRef(), { body: 0, head: 0, who: {}, votes: {}, day: dayKey() }); } catch (e) { } d = { body: 0, head: 0 }; }
    const field = (d.body || 0) < 100 ? "body" : "head", add = Math.min(SN_STEP, 100 - (d[field] || 0));
    if (add <= 0) return;
    await updateDoc(snRef(), { [field]: increment(add), [`who.${uid}`]: increment(1), last: Date.now() });
    S.energy = clamp(S.energy - SN_COST); S.snRoll = { day: today(), n: snRolls() + 1 };
    plazaMis("greet"); render(); save();
    const me = plazaPets.get(uid); if (me) showPzEmo(me, "❄️");
  } catch (e) {
    console.error(e);
    toast(e.code === "permission-denied" ? "다른 친구랑 동시에 굴렸나봐! 한 번 더 눌러줘 ❄️" : "굴리기 실패… 잠시 후 다시");
  } finally { snBusy = false; }
}
function claimSnow() {
  if (!snDone(snNow) || !snNow?.who?.[uid] || S.snGot === dayKey()) return;
  S.snGot = dayKey(); addSeeds(15, "event");
  const first = !(S.accOwned || []).includes("snowscarf");
  if (first) S.accOwned = [...(S.accOwned || []), "snowscarf"];
  addLog(`⛄ 친구들이랑 눈사람 완성! 🌻+15${first ? " · 🧣 눈사람 목도리 획득" : ""}`);
  render(); save(true); paintSnow();
  toast(first ? "⛄ 완성 보상! 🌻+15 · 🧣 눈사람 목도리 (옷장에서 입혀봐)" : "⛄ 완성 보상! 🌻+15");
}


/* =========================================================
   v26 📲 앱처럼 설치(PWA) + 🔔 알림
   - 알림은 브라우저/앱이 켜져 있을 때(다른 탭·최소화·화면 꺼짐 직후) 떠.
     앱을 완전히 끈 상태의 푸시는 서버(FCM)가 필요해서 다음 단계.
   ========================================================= */
let swReg = null, installEvt = null;
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("/sw.js").then(r => swReg = r).catch(e => console.warn("sw", e));
}
const isStandalone = () => IN_APP || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; paintAppBtns(); });
window.addEventListener("appinstalled", () => { installEvt = null; toast("📲 홈 화면에 햄찌가 생겼어!"); paintAppBtns(); });
function paintAppBtns() {
  const ib = $("installBtn"), nb = $("notifBtn");
  if (ib) { ib.hidden = isStandalone(); }
  if (nb) {
    const p = "Notification" in window ? Notification.permission : "unsupported", on = notifOn();
    nb.innerHTML = p === "unsupported" ? `🔕 알림 안 됨 <small>${isIOS() && !isStandalone() ? "아이폰은 '앱처럼 설치' 후에 켤 수 있어" : "이 브라우저는 알림을 지원 안 해"}</small>`
      : on ? `🔔 알림 켜짐 <small>누르면 끄기 · 테스트 알림</small>` : p === "denied" ? `🔕 알림 차단됨 <small>${setHint()} 허용해줘</small>` : `🔔 알림 켜기 <small>배고플 때 · 탐험 끝 · 선물 도착</small>`;
    nb.classList.toggle("on", on);
  }
}
/* v56-18 🏠 예전 주소(Vercel) 홈 화면 아이콘으로 들어오면 위·아래에 사파리 막대가 생김 → 새 주소로 아이콘 다시 추가 안내 (한 번만) */
function movedHint(preview) {
  if (preview) return movedPop(true);
  let from = false; try { const q = new URLSearchParams(location.search); from = q.get("from") === "old"; if (from) { q.delete("from"); history.replaceState(history.state, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); } } catch (e) { }
  if (!from || isStandalone() || IN_APP) return;
  try { if (localStorage.getItem("movedHint")) return; localStorage.setItem("movedHint", "1"); } catch (e) { }
  if (!$("modal").hidden) return;
  movedPop();
}
function movedPop(preview) {
  openModal("🏠 햄찌가 새 주소로 이사했어요!", `${preview ? `<p class="mnote" style="color:#c0503f">👀 미리보기 · 예전 주소(Vercel) 아이콘으로 들어온 사람한테 한 번 떠 (지금 기기: ${isIOS() ? "아이폰" : "안드로이드·PC"} 버전)</p>` : ""}<p class="mnote">이제 주소가 <b>hamzzi-pet.web.app</b> 이에요. 예전 홈 화면 아이콘으로 들어오면 위아래에 ${isIOS() ? "사파리" : "브라우저"} 막대가 보여요.<br>아이콘을 새로 만들면 다시 앱처럼 깔끔하게 열려요!</p>
    ${isIOS()
      ? `<ol class="howto"><li>홈 화면의 <b>예전 햄찌 아이콘</b>을 꾹 눌러 <b>앱 제거</b>(삭제)</li><li>지금 이 화면에서 아래쪽 <b>공유 버튼</b> <span class="kbd">⬆️</span> 누르기</li><li><b>홈 화면에 추가</b> → <b>추가</b></li></ol>`
      : `<ol class="howto"><li>홈 화면의 <b>예전 햄찌 아이콘</b>을 꾹 눌러 삭제</li><li>지금 이 화면에서 크롬 오른쪽 위 <b>⋮ 메뉴</b> 누르기</li><li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b></li></ol>`}
    <p class="mnote">기록은 그대로예요 · 새 아이콘으로 처음 들어가면 로그인을 한 번 해 주세요</p><div class="mrow"><button class="go" id="mvOk">알겠어요</button></div>`);
  $("mvOk").onclick = closeModal;
}
$("installBtn")?.addEventListener("click", async () => {
  if (isStandalone()) { toast("이미 앱으로 실행 중이야 📲"); return; }
  if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; if (r.outcome === "accepted") toast("📲 설치 중…"); installEvt = null; return; }
  openModal("📲 앱처럼 설치하기", isIOS()
    ? `<ol class="howto"><li>사파리 아래쪽 <b>공유 버튼</b> <span class="kbd">⬆️</span> 누르기</li><li><b>홈 화면에 추가</b> 누르기</li><li>오른쪽 위 <b>추가</b> → 홈 화면에 🐹 햄찌 아이콘 생김!</li></ol><p class="mnote">※ 아이폰은 꼭 <b>사파리</b>에서 해야 해. 설치한 뒤에 알림도 켤 수 있어.</p>`
    : `<ol class="howto"><li>크롬 오른쪽 위 <b>⋮ 메뉴</b> 누르기</li><li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b> 누르기</li><li>홈 화면에 🐹 햄찌 아이콘 생김!</li></ol><p class="mnote">PC 크롬은 주소창 오른쪽의 <b>설치 아이콘(⊕)</b>을 눌러도 돼.</p>`);
});
const notifOn = () => { try { return localStorage.getItem("notifOn") === "1" && "Notification" in window && Notification.permission === "granted"; } catch (e) { return false; } };
$("notifBtn")?.addEventListener("click", toggleNotif);
async function toggleNotif() {                         // v38: ⚙️ 설정 안 🔔 알림에서 켜고 끄기
  if (!("Notification" in window)) { toast(isIOS() ? "아이폰은 먼저 '앱처럼 설치'를 해줘!" : "이 브라우저는 알림을 지원 안 해 😢"); return; }
  if (notifOn()) { try { localStorage.setItem("notifOn", "0"); } catch (e) { } toast("🔕 알림 껐어"); paintAppBtns(); return; }
  const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (p !== "granted") { toast(`알림이 허용되지 않았어. ${setHint()} 허용해줘`); paintAppBtns(); return; }
  try { localStorage.setItem("notifOn", "1"); } catch (e) { }
  paintAppBtns(); notify("🔔 알림 켜짐!", `${S?.name || "햄찌"}가 필요할 때 알려줄게`, "test", true);
}
function notifState() {
  if (IS_NATIVE && !("Notification" in window)) return { ok: false, t: "앱 알림은 다음 업데이트에서 켤 수 있어요 🔔" };   // v55: 앱 웹뷰엔 웹 알림이 없어 (네이티브 알림은 나중에)
  const p = "Notification" in window ? Notification.permission : "unsupported";
  return p === "unsupported" ? { ok: false, t: isIOS() && !isStandalone() ? "아이폰은 맨 아래 '📲 앱처럼 설치' 후에 켤 수 있어" : "이 브라우저는 알림을 지원 안 해" }
    : p === "denied" ? { ok: false, t: `알림이 차단돼 있어 · ${setHint()} 허용해줘` }
    : { ok: true, t: "배고플 때 · 탐험 끝 · 기운 다 참 · 선물·공지 도착" };
}
async function notify(title, body, tag, force) {
  if (!notifOn()) return;
  if (!force && document.visibilityState === "visible") return;        // 화면 보고 있을 땐 토스트로 충분
  const opt = { body, tag: "hamster-" + tag, icon: "/icon-192.png", badge: "/favicon.png", renotify: true };
  try { const r = swReg || (await navigator.serviceWorker?.getRegistration()); if (r) { r.showNotification(title, opt); return; } } catch (e) { }
  try { new Notification(title, opt); } catch (e) { }
}
/* 상태 보면서 알림 (30초마다) */
const nState = { hungry: false, full: false, explore: null };
setInterval(() => {
  if (!S) return;
  const nm = S.name || "햄찌";
  if (S.hunger < 20 && !nState.hungry) { nState.hungry = true; notify(`🍚 ${nm} 배고파!`, `배부름 ${Math.floor(S.hunger)} · 밥 좀 줘~`, "hungry"); }
  if (S.hunger > 40) nState.hungry = false;
  if (S.sleeping && S.energy >= 99 && !nState.full) { nState.full = true; notify(`⚡ ${nm} 기운 다 찼어!`, "깨워서 같이 놀자 ☀️", "energy"); }
  if (!S.sleeping) nState.full = false;
  const ex2 = S.pet2?.explore;
  if (ex2?.until && ex2.until <= Date.now() && nState.explore2 !== ex2.until) { nState.explore2 = ex2.until; notify(`🎒 ${S.pet2.name} 탐험 끝!`, "탭을 눌러서 보상 받아가!", "explore"); }
  const ex = S.explore;
  if (ex?.until && ex.until <= Date.now() && nState.explore !== ex.until) { nState.explore = ex.until; notify(`🎒 ${nm} 탐험 끝!`, "돌아왔어! 보상 받으러 가자", "explore"); }
}, 30000);
paintAppBtns();


/* =========================================================
   v57 🎄 크리스마스 소원 트리 (광장 · 12월)
   wish/{uid} : uid · owner · name · breed · text(1~40) · c(색 0~4) · y(해) · t
   트리를 누르면 포스트잇에 소원을 적어서 붙여요 (한 사람 한 장 · 고치기 가능)
   ========================================================= */
const WISH_COL = ["#fff27a", "#ffc2d4", "#bfe8ff", "#c9f2b8", "#e2d0ff"];
const WT_SLOTS = [[50, 26], [40, 38], [60, 37], [50, 46], [32, 52], [68, 51], [44, 58], [57, 59], [26, 66], [74, 65], [38, 70], [62, 70], [50, 63], [30, 44], [70, 43], [45, 31], [56, 30], [22, 72], [78, 72], [50, 74], [35, 60], [65, 60], [42, 48], [58, 48]];
const WISH_DOTS = [[30, 40, 1], [58, 36, 2], [44, 52, 0], [66, 58, 3], [28, 66, 4], [52, 72, 1], [38, 30, 3]];
const wishOn = () => { const d = new Date(); return d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 5); };
const wishYear = () => { const d = new Date(); return d.getMonth() === 0 ? d.getFullYear() - 1 : d.getFullYear(); };
const wishHash = s => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
let wishList = [];
async function openWishTree() {
  if (!S || !uid) return;
  openModal("🎄 크리스마스 소원 트리", `<div class="wtWrap mFullPage"><p class="mnote wtLoad">소원 불러오는 중…</p></div>`);
  try {
    const qs = await getDocs(query(collection(db, "wish"), orderBy("t", "desc"), limit(80)));
    wishList = qs.docs.map(d => ({ id: d.id, ...d.data() })).filter(w => w.y === wishYear() && w.text);
  } catch (e) { console.warn("wish", e); wishList = []; }
  if ($("mTitle").textContent.indexOf("소원 트리") < 0) return;
  paintWishTree();
}
function paintWishTree(hl) {
  const mine = wishList.find(w => w.id === uid), d = new Date(), xmas = d.getMonth() === 11 && d.getDate() >= 24 && d.getDate() <= 25;
  const onTree = wishList.slice(0, 24);
  const notes = onTree.map((w, i) => { const h = wishHash(w.id), [x, y] = WT_SLOTS[i % WT_SLOTS.length], r = ((h >> 13) % 22) - 11;   // 트리 삼각형 안 자리에 차례로
    return `<button class="wtNote${w.id === uid ? " me" : ""}${w.id === hl ? " fly" : ""}" data-wn="${esc(w.id)}" style="left:${x}%;top:${y}%;--r:${r}deg;background:${WISH_COL[w.c] || WISH_COL[0]}"></button>`; }).join("");
  $("mBody").innerHTML = `<div class="wtWrap mFullPage">
    <div class="wtScene">${xmas ? `<div class="wtXmas">🎅 메리 크리스마스! 모두의 소원이 이루어지길</div>` : ""}<i class="wtSnow"></i>
      <div class="wtTree">${prop("bigTree")}${notes}<span class="wtStar">⭐</span></div>
      <span class="wtCnt">📝 소원 ${wishList.length}장</span></div>
    <button class="go big wtWrite" id="wtWrite">${mine ? "✏️ 내 소원 고치기" : "✍️ 소원 적어서 붙이기"}</button>
    <h4 class="fiH">💌 모두의 소원 <small>눌러서 크게 보기</small></h4>
    <div class="wtGrid">${wishList.length ? wishList.map(w => { const r = ((wishHash(w.id) >> 5) % 7) - 3;
      return `<button class="wtCard${w.id === uid ? " me" : ""}" data-wn="${esc(w.id)}" style="--r:${r}deg;background:${WISH_COL[w.c] || WISH_COL[0]}"><i class="wtPin"></i><p>${esc(clean(w.text))}</p><small>${esc(w.owner || "")}네 ${esc(w.name || "")}${w.id === uid ? " · 나" : ""}</small></button>`; }).join("")
      : emptyArt("아직 붙은 소원이 없어요 · 첫 번째 소원을 붙여 볼까요?")}</div>
    <p class="mnote wtTip">🎄 12월 한 달 동안 광장 트리에 걸려 있어요 · 한 사람 한 장 · 나쁜 말은 신고해 주세요</p></div>`;
  $("wtWrite").onclick = () => wishEditor(mine);
  $("mBody").querySelectorAll("[data-wn]").forEach(b => b.onclick = () => wishView(wishList.find(w => w.id === b.dataset.wn)));
}
function wishView(w) {
  if (!w) return;
  $("wishOv")?.remove();
  const me = w.id === uid;
  $("mBody").insertAdjacentHTML("beforeend", `<div class="gsOv" id="wishOv"><div class="wtBig" style="background:${WISH_COL[w.c] || WISH_COL[0]}"><i class="wtPin"></i>
    <p>${esc(clean(w.text))}</p><div class="wtWho"><span>${spr(w.breed || "golden")}</span><small>${esc(w.owner || "")}네 ${esc(w.name || "")}</small></div>
    <div class="mrow">${me ? `<button class="ghost" id="wvEdit">✏️ 고치기</button><button class="ghost" id="wvDel">🗑 떼기</button>` : `<button class="ghost" id="wvRep">🚨 신고</button>`}${!me && isDev() ? `<button class="ghost danger" id="wvDev">🗑 (운영자) 떼기</button>` : ""}<button class="go" id="wvOk">닫기</button></div></div></div>`);
  const shut = () => $("wishOv")?.remove();
  $("wishOv").onclick = e => { if (e.target.id === "wishOv") shut(); };
  $("wvOk").onclick = shut;
  if ($("wvEdit")) $("wvEdit").onclick = () => { shut(); wishEditor(w); };
  const del = async id => { try { await deleteDoc(doc(db, "wish", id)); wishList = wishList.filter(x => x.id !== id); shut(); paintWishTree(); toast("🗑 소원을 뗐어요"); } catch (e) { console.error(e); toast("떼기 실패 😢"); } };
  if ($("wvDel")) $("wvDel").onclick = () => { if (confirm("내 소원을 뗄까요?")) del(uid); };
  if ($("wvDev")) $("wvDev").onclick = () => del(w.id);
  if ($("wvRep")) $("wvRep").onclick = () => { shut(); openUserMenu({ id: w.id, owner: w.owner, name: w.name, breed: w.breed, kind: "wish", text: w.text, msgId: "" }, "report"); };
}
function wishEditor(mine) {
  $("wishOv")?.remove();
  let col = mine?.c ?? Math.floor(Math.random() * WISH_COL.length);
  $("mBody").insertAdjacentHTML("beforeend", `<div class="gsOv" id="wishOv"><div class="wtEdit">
    <div class="wtPaper" id="wtPaper" style="background:${WISH_COL[col]}"><i class="wtPin"></i>
      <textarea id="wtText" maxlength="40" rows="4" placeholder="크리스마스 소원을 적어 주세요 🎄&#10;(예: 우리 햄찌랑 내년에도 행복하게!)">${esc(mine?.text || "")}</textarea>
      <small class="wtBy">— ${esc(S.owner || "")}네 ${esc(S.name || "")}</small><b class="wtLen" id="wtLen">0/40</b></div>
    <div class="wtCols">${WISH_COL.map((c, i) => `<button class="${i === col ? "on" : ""}" data-wc="${i}" style="background:${c}" aria-label="색 ${i + 1}"></button>`).join("")}</div>
    <div class="mrow"><button class="ghost" id="wtCancel">취소</button><button class="go" id="wtPost">📌 트리에 붙이기</button></div></div></div>`);
  const ta = $("wtText"), len = () => { $("wtLen").textContent = `${[...ta.value].length}/40`; };
  len(); ta.addEventListener("input", len); setTimeout(() => ta.focus(), 80);
  $("wishOv").onclick = e => { if (e.target.id === "wishOv") $("wishOv").remove(); };
  $("wtCancel").onclick = () => $("wishOv").remove();
  $("wishOv").querySelectorAll("[data-wc]").forEach(b => b.onclick = () => { col = +b.dataset.wc; $("wtPaper").style.background = WISH_COL[col]; $("wishOv").querySelectorAll("[data-wc]").forEach(x => x.classList.toggle("on", x === b)); });
  $("wtPost").onclick = async () => {
    const text = ta.value.replace(/\s+/g, " ").trim().slice(0, 40);
    if (!text) { toast("소원을 적어 주세요 ✍️"); return; }
    if (BAD_RE.test(text)) { BAD_RE.lastIndex = 0; toast("고운 말로 적어 주세요 🙏"); return; }
    BAD_RE.lastIndex = 0;
    $("wtPost").disabled = true;
    const w = { uid, owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: String(S.breed || "golden").slice(0, 20), text, c: col, y: wishYear(), t: Date.now() };
    try { await setDoc(doc(db, "wish", uid), w); }
    catch (e) { console.error(e); toast("붙이기 실패 😢 잠깐 뒤에 다시 해 주세요"); $("wtPost").disabled = false; return; }
    wishList = [{ id: uid, ...w }, ...wishList.filter(x => x.id !== uid)];
    $("wishOv").remove();
    const first = S.wishY !== wishYear();
    if (first) { S.wishY = wishYear(); addSeeds(20, "event"); addLog("🎄 광장 소원 트리에 소원을 붙였어요 🌻+20"); save(true); }
    paintWishTree(uid); feel("lvup"); setMood("happy", 2500);
    toast(first ? "📌 소원을 트리에 붙였어요! 🌻 +20" : "📌 소원을 고쳐서 다시 붙였어요!");
  };
}

/* =========================================================
   v27 ☃️ 광장 눈싸움 (12~1월, 비 오는 날 X) — 하루 10번
   ========================================================= */
const SF_MAX = 10;
let snowArmed = false;
const snowFightOn = () => icyNow();
const sfCount = d => d?.snowFight?.day === today() ? d.snowFight.n : 0;
function toggleSnowMode() {
  if (WX === "rain" || WX === "storm") { toast("☔ 비가 와서 눈이 다 녹았어…"); return; }
  if (sfCount(S) >= SF_MAX) { toast(`오늘 눈덩이는 ${SF_MAX}개 다 던졌어! 내일 또 ☃️`); return; }
  snowArmed = !snowArmed;
  $("snowMode")?.classList.toggle("on", snowArmed); $("pzField")?.classList.toggle("aiming", snowArmed);
  toast(snowArmed ? "☃️ 눈싸움 모드! 친구 아이를 누르면 눈덩이 발사" : "눈싸움 모드 끝");
}
function throwSnow(id, p) {
  const me = plazaPets.get(uid); if (!me || !S) return;
  if (sfCount(S) >= SF_MAX) { snowArmed = false; toggleSnowMode(); return; }
  S.snowFight = { day: today(), n: sfCount(S) + 1 };
  S.snowball = { to: id, t: Date.now() };
  flySnow(me, p); plazaMis("greet"); save(true);
  if (S.snowFight.n >= SF_MAX) { giveBadge("눈덩이 10개 던지기"); snowArmed = false; $("snowMode")?.classList.remove("on"); $("pzField")?.classList.remove("aiming"); toast("☃️ 오늘 눈덩이 다 던졌어! 🏅"); }
  paintSnowFight();
}
function flySnow(from, to) {
  const f = $("pzField"); if (!f) return;
  const b = document.createElement("i"); b.className = "snowFly";
  b.style.left = from.x + "%"; b.style.top = (from.y - 6) + "%"; f.appendChild(b);
  requestAnimationFrame(() => requestAnimationFrame(() => { b.style.left = to.x + "%"; b.style.top = (to.y - 6) + "%"; }));
  setTimeout(() => {
    b.remove();
    to.el.classList.remove("snowHit"); void to.el.offsetWidth; to.el.classList.add("snowHit");
    showPzEmo(to, "❄️"); clearTimeout(to.sfT); to.sfT = setTimeout(() => to.el.classList.remove("snowHit"), 6000);
  }, 620);
}
function paintSnowFight() {
  const el = $("sfInfo"); if (!el || !S) return;
  const top = [...rows.map(r => r.id === uid ? { id: uid, d: S } : r)].filter(r => sfCount(r.d) > 0).sort((a, b) => sfCount(b.d) - sfCount(a.d)).slice(0, 3);
  el.innerHTML = `☃️ 눈덩이 오늘 <b>${sfCount(S)}</b>/${SF_MAX} · 오늘의 눈싸움 왕 ${top.length ? top.map((r, i) => `${["🥇", "🥈", "🥉"][i]} ${esc(r.d.name)} ${sfCount(r.d)}`).join("  ") : "아직 없음"}`;
}
setInterval(() => { if (plazaOn) paintSnowFight(); }, 15000);

/* =========================================================
   v27 🏆 업적 도감
   ========================================================= */
/* v36 📖 도감 업적: 연못(광장)·바다·숲·전체 따로 보상 */
const DEX_ACH = [
  { loc: "pond",   n: "연못 도감 완성", i: "🏞", d: "연못 물고기 전부 (메인·광장·오락실 낚시터)", s: 60 },
  { loc: "sea",    n: "바다 도감 완성", i: "🌊", d: "바다 마을 물고기 전부", s: 80 },
  { loc: "forest", n: "숲 도감 완성",   i: "🌲", d: "숲속 계곡 물고기 전부", s: 80 },
  { loc: "all",    n: "물고기 도감 완성", i: "📖", d: "1권 물고기 전부 (계절 한정은 빼고)", s: 150 },
  { loc: "season", n: "계절 도감 완성",   i: "🌸", d: "계절 한정 물고기 · 곤충 전부 (1년 동안 모아요)", s: 150 }
];
/* v58-53 📚 도감 1권 · 2권 · 계절
   - 1권: 언제나 잡을 수 있는 친구 · 연못/바다/숲/전체 도감 완성은 1권 기준
   - 2권: 앞으로 추가될 친구 (book: 2) · 1권 흔함·희귀를 다 모으면 열림
   - 계절: 계절 한정 (물고기 win/sea · 곤충 m) · 봄/여름/가을/겨울로 묶음 */
const SEA4 = [["spring", "🌸 봄", "3~5월"], ["summer", "☀️ 여름", "6~8월"], ["autumn", "🍂 가을", "9~11월"], ["winter", "❄️ 겨울", "12~2월"]];
const seaOfMon = m => m <= 2 || m === 12 ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "autumn";
const fishBook = f => f.win || f.sea ? "s" : (f.book || 1);
const bugBook = k => BUGS[k].m ? "s" : (BUGS[k].book || 1);
const fishSea = f => f.win ? "winter" : f.sea || null;
const bugSea = k => { const m = BUGS[k].m; if (!m) return null; const c = {}; m.forEach(x => c[seaOfMon(x)] = (c[seaOfMon(x)] || 0) + 1); return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; };
const book2Base = kind => kind === "fish" ? FISH.filter(f => fishBook(f) === 1 && (f.r === "흔함" || f.r === "희귀")).map(f => [f.k, S.fish?.[f.k]]) : Object.keys(BUGS).filter(k => bugBook(k) === 1 && BUGS[k].r !== "전설").map(k => [k, S.bugs?.[k]]);
const book2Prog = kind => { const L = book2Base(kind); return [L.filter(x => x[1]).length, L.length]; };
const book2Open = kind => { const [a, b] = book2Prog(kind); return a >= b; };
let dexBook = { fish: 1, bug: 1 };
const bookTabs = kind => { const cur = dexBook[kind], lock = !book2Open(kind);
  return `<div class="bookTabs">${[[1, "📗 1권"], [2, `${lock ? "🔒" : "📘"} 2권`], ["s", "🌸 계절"]].map(([k, n]) => `<button data-bk="${k}" class="${String(cur) === String(k) ? "on" : ""}">${n}</button>`).join("")}</div>`; };
function book2HTML(kind, cards) {
  const [a, b] = book2Prog(kind), nm = kind === "fish" ? "물고기" : "곤충";
  if (a < b) return `<div class="bookLock"><b>🔒 2권은 아직 잠겨 있어</b><p>1권의 흔함 · 희귀 ${nm}를<br>다 모으면 열려요<br><small>(전설 · 계절 한정은 안 모아도 돼)</small></p><div class="spBar"><i style="width:${a / b * 100}%"></i></div><small class="blN">${a} / ${b}</small></div>`;
  return cards ? cards : `<div class="bookLock open"><b>🎉 2권이 열렸어!</b><p>새로운 ${nm} 친구들이 곧 찾아와요 · 업데이트를 기다려줘!</p></div>`;
}
function seasonHTML(kind, cardOf) {
  const nowS = seaOfMon(new Date().getMonth() + 1);
  const list = kind === "fish" ? FISH.filter(f => fishBook(f) === "s") : Object.keys(BUGS).filter(k => bugBook(k) === "s");
  const seaOf = x => kind === "fish" ? fishSea(x) : bugSea(x);
  const got = list.filter(x => kind === "fish" ? S.fish?.[x.k] : S.bugs?.[x]).length;
  return `<p class="mnote bookNote">🌸 계절마다 그때만 만날 수 있는 친구들이야 · 1년 동안 천천히 모아봐! <b>${got} / ${list.length}</b></p>` +
    SEA4.map(([k, n, mo]) => { const L = list.filter(x => seaOf(x) === k);
      return `<h4 class="fiH">${n} <small>${mo}${k === nowS ? " · <b class='seaNow'>지금!</b>" : ""}</small></h4>${L.length ? cardOf(L) : `<p class="seaEmpty">${n.split(" ")[0]} 친구들은 준비 중이에요</p>`}`; }).join("");
}
const dexFish = loc => loc === "season" ? FISH.filter(f => fishBook(f) === "s") : FISH.filter(f => fishBook(f) === 1 && (loc === "all" || (f.loc || "pond") === loc));
const dexProg = loc => { const L = dexFish(loc); let n = L.filter(f => S.fish?.[f.k]).length, t = L.length;
  if (loc === "season") { const B = Object.keys(BUGS).filter(k => bugBook(k) === "s"); n += B.filter(k => S.bugs?.[k]).length; t += B.length; }
  return [n, t]; };
/* v57-9 🥈🥇 도감 단계: 같은 친구를 여러 번 만나면 은빛 · 금빛 (물고기 10/30마리 · 곤충 5/15마리) */
const DEX_T = { fish: [10, 30], bug: [5, 15] }, DEX_RW = [0, 5, 15];
const dexTier = (kind, n) => n >= DEX_T[kind][1] ? 2 : n >= DEX_T[kind][0] ? 1 : 0;
const dexMedal = (kind, n) => ["", "🥈", "🥇"][dexTier(kind, n)];
const dexNext = (kind, n) => { const [a, b] = DEX_T[kind]; return n < a ? `🥈까지 ${a - n}` : n < b ? `🥇까지 ${b - n}` : "🥇 완성!"; };
function dexUp(kind, name, before, after) {                // 단계 올라가면 코인 + 알림 (돌려준 글은 결과 줄에 붙여)
  const t0 = dexTier(kind, before), t1 = dexTier(kind, after); if (t1 <= t0) return "";
  const c = DEX_RW[t1]; addCoins(c, "dex"); addLog(`${t1 === 2 ? "🥇" : "🥈"} ${name} ${t1 === 2 ? "금빛" : "은빛"} 도감 달성! 🪙+${c}`);
  setTimeout(() => toast(`${t1 === 2 ? "🥇 금빛" : "🥈 은빛"} 도감! ${name} · 🪙 +${c}`), 900);
  return ` · ${t1 === 2 ? "🥇" : "🥈"} ${name} ${t1 === 2 ? "금빛" : "은빛"}!`;
}
function checkDex() {                                  // 새로 채운 도감이 있으면 뱃지 + 씨앗
  let out = "";
  for (const a of DEX_ACH) {
    const [n, t] = dexProg(a.loc);
    if (n < t || (S.achieved || []).includes(a.n)) continue;
    giveBadge(a.n); addSeeds(a.s, "fish"); out += ` · ${a.i} ${a.n}! 🌻+${a.s}`;
    toast(`${a.i} ${a.n}! 🏅 뱃지 +1 · 🌻 +${a.s}`);
  }
  if (out) save(true);
  return out;
}
const ACHS = [
  ["타이밍 7점 이상", "🎡", "쳇바퀴 타이밍 7점 이상"], ["짝 맞추기 9번 이내", "🃏", "짝 맞추기 9번 안에 다 찾기"],
  ["씨앗 18개 이상", "🌻", "씨앗 받기 18개 이상"], ["미로 20초 이내", "🧀", "미로 20초 안에 탈출"],
  ["OX 퀴즈 만점", "⭕", "동물 상식 OX 3문제 다 맞히기"], ["간식 순서 7단계", "🥕", "간식 순서 7단계 성공"],
  ["다른 그림 실수 없이", "🔍", "다른 그림 3개를 실수 없이"], ["씨앗 탑 10층", "🗼", "해바라기씨 탑 10층"],
  ["컵 섞기 3/3", "🥤", "컵 섞기 3판 다 맞히기"], ["가위바위보 2:0 완승", "✊", "우리 아이한테 2:0 완승"],
  ["씨앗 세기 3/3", "🧮", "씨앗 세기 3판 다 맞히기"], ["그림 퍼즐 8번 안에", "🧩", "그림 퍼즐을 8번 안에 완성"],
  ["황금 잉어 낚기", "🌟", "전설의 황금 잉어 낚기"], ["철갑상어 낚기", "🐟", "전설의 철갑상어 낚기"],
  ["황금 빙어 낚기", "❄️", "얼음 낚시에서 황금 빙어 낚기 (12~1월)"], ...DEX_ACH.map(a => [a.n, a.i, `${a.d} · 🌻${a.s}`]),
  ["눈덩이 10개 던지기", "☃️", "광장 눈싸움에서 하루 10개 던지기 (12~1월)"],
  ["해바라기 10송이 수확", "🌻", "텃밭에서 해바라기 10번 수확하기"], ["주민 의뢰 10번", "🏘", "주민 의뢰 10번 들어주기"], ["주민 의뢰 30번", "🏡", "주민 의뢰 30번 들어주기"],
  ["운영자를 찾아라", "👻", "광장을 떠돌던 그림자의 정체는… 운영자였어!", true]   // v43 히든 업적: 받기 전엔 ??? 로
];
function openAchBook(tab = "badge") {
  if (!S) return;
  checkDex();                                          // 예전에 이미 다 모은 도감도 여기서 받기
  const got = new Set(S.achieved || []), L = lvl(S.exp).l, accs = new Set(S.accOwned || []);
  const nB = ACHS.filter(a => got.has(a[0])).length, nL = LV_REWARDS.filter(r => (S.lvGot || []).includes(r.lv)).length, nA = Object.keys(ACH_ACC).filter(k => accs.has(k)).length;
  const nF = Object.keys(S.fish || {}).length;
  let body = "";
  if (tab === "badge") body = `<div class="abList">${ACHS.map(([k, i, d, hid]) => `<div class="abItem ${got.has(k) ? "ok" : ""}${hid ? " abHid" : ""}"><span class="abI">${got.has(k) ? i : hid ? "❓" : "🔒"}</span><div><b>${hid && !got.has(k) ? "???" : k}</b><small>${hid && !got.has(k) ? "히든 업적 · 어딘가에 힌트가 숨어 있어" : d}</small></div><em>${got.has(k) ? "🏅 +1 받음" : "도전!"}</em></div>`).join("")}</div>`;
  if (tab === "lv") body = `<div class="abList">${LV_REWARDS.map(r => { const ok = (S.lvGot || []).includes(r.lv);
    return `<div class="abItem ${ok ? "ok" : ""}"><span class="abI">${ok ? r.i : "🔒"}</span><div><b>Lv.${r.lv} 보상</b><small>${r.n}</small></div><em>${ok ? "✅ 받음" : `Lv.${L} / ${r.lv}`}</em></div>`; }).join("")}</div>`;
  if (tab === "acc") body = `<div class="abGrid">${Object.entries(ACH_ACC).map(([k, a]) => { const [n, need] = a.prog(), ok = accs.has(k);
    return `<div class="abCard ${ok ? "ok" : ""}"><span>${sprA(S.breed, false, { [ACCS[k].slot]: k })}</span><b>${a.i} ${ACCS[k].n}</b><small>${a.ach}</small><div class="abBar"><i style="width:${Math.min(100, n / need * 100)}%"></i></div><em>${ok ? "✅ 획득!" : `${Math.min(n, need)} / ${need}`}</em></div>`; }).join("")}</div>`;
  if (tab === "fish") body = `<div class="abList">${DEX_ACH.map(a => { const [n, t] = dexProg(a.loc), ok = got.has(a.n);
    return `<div class="abItem ${ok ? "ok" : ""}"><span class="abI">${a.i}</span><div><b>${a.n}</b><small>${a.d}</small><div class="abBar"><i style="width:${n / t * 100}%"></i></div></div><em>${ok ? "✅ 받음" : `${n} / ${t}<br>🌻${a.s}`}</em></div>`; }).join("")}</div>
    <div class="abFish"><button class="go" id="abGoFish">📖 물고기 도감 보러 가기</button></div>`;
  openModal("🏆 업적 도감", `<div class="abSum"><span>🏅 업적 <b>${nB}</b>/${ACHS.length}</span><span>🎁 레벨 보상 <b>${nL}</b>/${LV_REWARDS.length}</span><span>🏆 한정템 <b>${nA}</b>/${Object.keys(ACH_ACC).length}</span><span>🐟 도감 <b>${nF}</b>/${FISH.length}</span></div>
    <div class="tabs" id="abTabs">${[["badge", "🏅 업적"], ["lv", "🎁 레벨 보상"], ["acc", "🏆 한정 액세서리"], ["fish", "🐟 물고기"]].map(([k, n]) => `<button data-ab="${k}" aria-selected="${tab === k}">${n}</button>`).join("")}</div>${body}
    <p class="mnote" style="margin-top:10px">업적은 처음 달성할 때 한 번만 🏅 뱃지를 줘. (v22 이전 기록은 다시 달성하면 표시돼)</p>`);
  $("abTabs").onclick = e => { const b = e.target.closest("button"); if (b) openAchBook(b.dataset.ab); };
  if ($("abGoFish")) $("abGoFish").onclick = () => fishAt(["dex"], "🐟 물고기 도감 (전체)", "dex", "all");
}

/* =========================================================
   v27 📸 아이 사진관 (배경·포즈·스티커 → PNG 저장/공유)
   ========================================================= */
const PH_BG = { room: "🏠 우리 방", winter: "❄️ 눈 오는 날", beach: "🏖 바닷가", night: "🌙 밤하늘", heart: "💕 하트", mint: "🌿 민트", peach: "🍑 피치", lilac: "💜 라벤더" };
const PH_POSE = { stand: "🙂 기본", sleep: "😴 쿨쿨", jump: "🦘 점프", duo: "👯 둘이 같이" };
let ph = { bg: "room", pose: "stand", tag: true, deco: true };
const svgImg = (svg, w, h) => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); let sv = svg.replace(/<svg([^>]*)>/, (m, at) => `<svg${at.replace(/\s(width|height)="[^"]*"/g, "")}${/xmlns=/.test(at) ? "" : ' xmlns="http://www.w3.org/2000/svg"'} width="${w}" height="${h}">`);
  im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sv); });
async function drawPhoto(cv) {
  const c = cv.getContext("2d"), W = cv.width, H = cv.height;
  c.imageSmoothingEnabled = false;
  const g = (a, b) => { const gr = c.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, a); gr.addColorStop(1, b); return gr; };
  const dots = (col, n, r, maxY = H) => { c.fillStyle = col; for (let i = 0; i < n; i++) { const x = (i * 97) % W, y = (i * 61 + (i % 7) * 13) % maxY; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); } };
  switch (ph.bg) {
    case "room": c.fillStyle = "#fff3e3"; c.fillRect(0, 0, W, H); for (let x = 0; x < W; x += 40) { c.fillStyle = "#f6e2cf"; c.fillRect(x, 0, 18, H * .66); } c.fillStyle = "#f2d6a8"; c.fillRect(0, H * .66, W, H); c.fillStyle = "#d9b07a"; c.fillRect(0, H * .66, W, 6); break;
    case "winter": c.fillStyle = g("#bcd7ff", "#eef5ff"); c.fillRect(0, 0, W, H); c.fillStyle = "#ffffff"; c.fillRect(0, H * .68, W, H); dots("#ffffff", 60, 4); break;
    case "beach": c.fillStyle = g("#9fd4ff", "#dff1ff"); c.fillRect(0, 0, W, H * .5); c.fillStyle = "#5fb8e6"; c.fillRect(0, H * .5, W, H * .2); c.fillStyle = "#f2dca6"; c.fillRect(0, H * .68, W, H); c.fillStyle = "#ffe27a"; c.beginPath(); c.arc(W * .82, H * .16, 40, 0, 7); c.fill(); break;
    case "night": c.fillStyle = g("#1f2a5a", "#3a3f78"); c.fillRect(0, 0, W, H); dots("#fff6b0", 40, 2.2, H * .6); c.fillStyle = "#fff2a8"; c.beginPath(); c.arc(W * .8, H * .18, 34, 0, 7); c.fill(); c.fillStyle = "#3a3f78"; c.beginPath(); c.arc(W * .8 + 14, H * .18 - 8, 30, 0, 7); c.fill(); c.fillStyle = "#2c3268"; c.fillRect(0, H * .7, W, H); break;
    case "heart": c.fillStyle = "#ffe1e8"; c.fillRect(0, 0, W, H); c.font = "34px serif"; c.globalAlpha = .35; for (let i = 0; i < 24; i++) c.fillText("💗", (i * 131) % W, 40 + (i * 89) % H); c.globalAlpha = 1; break;
    default: c.fillStyle = { mint: "#d8f3e9", peach: "#ffe1d0", lilac: "#ebe2ff" }[ph.bg]; c.fillRect(0, 0, W, H);
  }
  // 그림자 + 아이
  const one = async (breed, acc, sleep, cx, size, lift) => {
    const im = await svgImg(sprA(breed, sleep, acc), size, size * 28 / 32); if (!im) return;
    c.fillStyle = "rgba(60,40,30,.18)"; c.beginPath(); c.ellipse(cx, H * .8, size * .32 * (lift ? .7 : 1), size * .06, 0, 0, 7); c.fill();
    c.drawImage(im, cx - size / 2, H * .8 - size * 28 / 32 - lift, size, size * 28 / 32);
  };
  if (ph.pose === "duo" && S.pet2) { await one(S.breed, S.acc, false, W * .29, W * .4, 0); await one(S.pet2.breed, S.pet2.acc, false, W * .71, W * .4, 0); }
  else await one(S.breed, S.acc, ph.pose === "sleep", W / 2, W * .58, ph.pose === "jump" ? H * .12 : 0);
  if (ph.pose === "sleep") { c.font = "bold 40px Jua, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"; c.fillStyle = "#8a9ad0"; c.fillText("Z z z", W * .66, H * .3); }
  if (ph.deco) { c.font = "40px serif"; [["✨", .1, .14], ["💕", .86, .3], ["⭐", .14, .5], ["✨", .82, .62]].forEach(([e, x, y]) => c.fillText(e, W * x, H * y)); }
  if (ph.tag) {
    const L = lvl(S.exp).l, d = new Date(), txt = `${ph.pose === "duo" && S.pet2 ? `${S.name} & ${S.pet2.name}` : S.name} · Lv.${L}`;
    c.font = "bold 34px Jua, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"; const tw = c.measureText(txt).width;
    c.fillStyle = "rgba(255,255,255,.92)"; const bx = W / 2 - tw / 2 - 24, by = H * .86; c.beginPath(); c.roundRect(bx, by, tw + 48, 56, 28); c.fill();
    c.strokeStyle = "#ef9f8c"; c.lineWidth = 4; c.stroke();
    c.fillStyle = "#5a3a2c"; c.textAlign = "center"; c.fillText(txt, W / 2, by + 40);
    c.font = "20px Jua, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif"; c.fillStyle = ph.bg === "night" ? "#fff" : "#9a7a6a"; c.fillText(`${S.owner || ""}네 · ${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} · 🐹 햄찌 키우기`, W / 2, H - 14); c.textAlign = "left";
  }
}
async function openPhoto() {
  if (!S) return;
  if (ph.pose === "duo" && !S.pet2) ph.pose = "stand";
  const opt = (obj, key) => Object.entries(obj).filter(([k]) => !(key === "pose" && k === "duo" && !S.pet2)).map(([k, n]) => `<button data-ph="${key}:${k}" class="${ph[key] === k ? "on" : ""}">${n}</button>`).join("");
  openModal("📸 아이 사진관", `<div class="phWrap"><canvas id="phCv" width="640" height="640"></canvas>
    <div class="phOpts"><h4>배경</h4><div class="phRow">${opt(PH_BG, "bg")}</div>
      <h4>포즈</h4><div class="phRow">${opt(PH_POSE, "pose")}</div>
      <h4>꾸미기</h4><div class="phRow"><button data-ph="tag" class="${ph.tag ? "on" : ""}">🏷 이름표</button><button data-ph="deco" class="${ph.deco ? "on" : ""}">✨ 반짝이</button></div>
      <p class="mnote">액세서리는 🎀 옷장에서 입힌 그대로 찍혀!</p>
      <div class="mrow"><button class="go" id="phSave">📥 사진 저장</button><button class="ghost" id="phShare">📤 공유</button></div></div></div>`);
  await drawPhoto($("phCv"));
  $("mBody").querySelectorAll("[data-ph]").forEach(b => b.onclick = () => {
    const [k, v] = b.dataset.ph.split(":");
    if (v) ph[k] = v; else ph[k] = !ph[k];
    openPhoto();
  });
  const blob = () => new Promise(r => $("phCv").toBlob(r, "image/png"));
  $("phSave").onclick = async () => {
    const b = await blob(), a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = `${S.name}_사진관.png`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast("📥 사진 저장했어!");
  };
  $("phShare").onclick = async () => {
    const b = await blob(), file = new File([b], `${S.name}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: "햄찌 키우기", text: `우리 ${S.name} 보러 와! 🐹` }); } catch (e) { } }
    else toast("이 기기에선 공유가 안 돼서, 저장해서 보내줘!");
  };
}


/* =========================================================
   v28 🏙 해바라기 도시 — 가게들 (혼자 볼일 보는 곳)
   ========================================================= */
const CITY = [
  { k: "photo",  n: "📸 사진관",     d: "아이 사진 찍기",          wall: "#fff3e3", roofc: "#8fb8de", aw: "#7ea9e8", roof: "tri", go: () => openPhoto(), info: "배경 · 포즈 · 이름표 골라서 사진 저장하고 공유하기" },
  { k: "furn",   n: "🛋 가구점",     d: "가구 · 벽지 · 확장", wall: "#f6efe4", roofc: "#a8744e", aw: "#d9a06a", win2: true, go: () => shopAt(["furn", "style", "theme", "up"], "🛋 가구점"), info: "가구 · 🏠 인테리어(누구의 방 6가지) · 벽지·바닥 · 집 확장" },
  { k: "cloth",  n: "🎀 옷가게",     d: "액세서리",                wall: "#fff0f6", roofc: "#c97ab8", aw: "#e8a0d9", roof: "tri", go: () => shopAt(["acc"], "🎀 옷가게"), info: "모자 · 안경 · 리본 · 한정 액세서리" },
  { k: "mart",   n: "🛒 씨앗 마트",  d: "주간 한정 · 간식 · 특별",             wall: "#fff8d6", roofc: "#ef9f5c", aw: "#ff9f7a", menu: [["🛍 이번 주 한정 상점", () => openWeekShop()], ["🍪 간식 코너", () => shopAt(["snack"], "🍪 간식 코너")], ["✨ 특별 아이템", () => shopAt(["special"], "🛒 씨앗 마트")]], info: "🛍 매주 바뀌는 한정 상점 · 🍪 간식 코너 · 에너지 드링크 · 둘째 입양권 · 특별 아이템" },
  { k: "rest",   n: "🍳 햄찌 식당",  d: "물고기 요리",            wall: "#fff1e0", roofc: "#d9533f", aw: "#ef6f5c", go: () => openRestaurant(), info: "잡은 물고기로 알바생 토순이가 요리해줘 · 바로 먹기 · 가방에 담기" },   // v60-10: 간식 가게 자리에 식당 (간식은 씨앗 마트 안으로)
  { k: "fish",   n: "🎣 낚시 용품점", d: "대회 · 어항 · 팔기",          wall: "#e8f4ff", roofc: "#5f8fb8", aw: "#6fb8e6", roof: "tri", menu: [["🪱 미끼 가게", () => openBaitShop()], ["🏆 주말 낚시 대회", () => openFishCup()], ["🐠 물고기 어항", () => openTank()], ["💰 물고기 팔기", () => fishAt(["sell"], "💰 물고기 팔기", "sell")], ["🍳 물고기 요리", () => fishAt(["cook"], "🍳 물고기 요리", "cook")], ["🛠 낚싯대 업그레이드", () => fishAt(["rod"], "🛠 낚싯대 업그레이드", "rod")]], info: "🏆 주말 낚시 대회 · 🐠 어항 · 🪙 물고기 팔기 · 요리 · 낚싯대 (낚시는 광장 연못 · 🚌 버스 낚시터에서!)" },
  { k: "museum", n: "🏛 박물관",     d: "업적 · 물고기 · 곤충 도감",       wall: "#f2eee6", roofc: "#b8a68a", aw: "#d9c9a8", win2: true, top: 9, roof: "tri", menu: [["🏆 업적 도감", () => openAchBook()], ["🐟 물고기 도감 (전체)", () => fishAt(["dex"], "🐟 물고기 도감 (전체)", "dex", "all")], ["🦋 곤충 도감", () => openBugDex()], ["🫙 곤충 가방 · 표본 액자", () => openBugBag()], ["🏆 곤충 채집 대회", () => openBugCup()]], info: "지금까지 모은 업적 · 한정템 · 물고기 · 곤충 전시" },
  { k: "post",   n: "📮 우체국",     d: "선물함 · 방명록 · 문의",   wall: "#fff0e0", roofc: "#ef6f5c", aw: "#ef4f5a", menu: [["🎉 이벤트", () => openEvents()], ["📬 선물함", () => openMailbox()], ["📒 방명록", () => S && openGuestbook()], ["🙋 문의 게시판", () => openAsk()], ["🐛 버그 제보", () => openBug()], ["📖 도움말", () => openHelp()]], info: "운영자 선물 · 친구 한마디 · 문의 · 설명서" },
  { k: "bus",    n: "🚏 버스 정류장", d: "바다 · 숲 낚시 여행",     stop: true, go: () => openBus(), info: "🚌 버스 타고 🌊 바다 마을 · 🌲 숲 계곡으로! 거기서만 잡히는 물고기가 있어" },
  { k: "job",    n: "💼 알바 구인소", d: "알바하고 코인 벌기",     wall: "#f0f4ff", roofc: "#6a7fd0", aw: "#8fa2ec", roof: "tri", go: () => openJobs(), info: "🥐 빵집 · ☕ 카페 · 🐟 수산시장 · 👮 경찰 · 🚒 소방 · 🪖 군인 · 하루 3번 · 직업 옷 입으면 +50%" },
  { k: "town",   n: "🏘 주민센터",   d: "의뢰 · 이야기 · 투표",     wall: "#eef8e8", roofc: "#6fae6a", aw: "#9ed38a", roof: "tri", menu: [["🏘 오늘의 주민 의뢰", () => openRequests()], ["📖 주민 이야기", () => openStories()], ["🗳 마을 투표함", () => openPolls()]], info: "주민 의뢰(하루 3개) · 📖 주민 이야기 퀘스트 · 🗳 마을 투표함" },
  { k: "bank",   n: "🏦 은행",       d: "씨앗 ↔ 코인 바꾸기",      wall: "#fff6dc", roofc: "#c9a24a", aw: "#e8c86a", roof: "tri", win2: true, go: () => openBank(), info: "🌻 씨앗을 🪙 코인으로 (하루 한도 있어) · 🪙 코인을 🌻 씨앗으로" },
  { k: "hosp",   n: "🏥 동물병원",   d: "감기 진료 · 비타민",      wall: "#f4fbff", roofc: "#7cc6f0", aw: "#8fd9c9", roof: "tri", go: () => openHospital(), info: "감기 걸린 아이 진료 · 감기 예방 비타민" },
  { k: "arcade", n: "🎰 오락실",     d: "미니게임",                wall: "#efe6ff", roofc: "#8a6ad9", aw: "#b59af0", win2: true, go: () => openGames(), info: "미니게임 · 보물 상자 · 📅 출석 달력 (낚시는 광장 연못 · 🚌 버스 낚시터에서!)" }
];
const bldArt = (w, h, c) => art(w, h, ({ R, P }) => {
  const top = c.top || 6;
  R(1, top, w - 2, h - 1, "w");
  if (c.roof === "tri") { for (let y = 0; y < top + 2; y++) { const hw = Math.round((y / (top + 1)) * (w / 2)); R(Math.round(w / 2 - hw), y, Math.round(w / 2 + hw) - 1, y, "r"); } }
  else R(0, top - 2, w - 1, top, "r");
  R(0, top - 3, w - 1, top - 2, "s"); for (let x = 2; x < w - 2; x += 5) P(x, top - 1, "s");
  const ay = Math.round(h * .55);
  for (let x = 1; x < w - 1; x++) R(x, ay, x, ay + 3, Math.floor(x / 3) % 2 ? "a" : "A");
  for (let x = 1; x < w - 1; x += 3) P(x, ay + 4, "a");
  const wy = top + 3, wh = ay - wy - 3;
  for (const wx of c.win2 ? [4, w - 12] : [Math.round(w / 2) - 5]) { R(wx, wy, wx + 7, wy + wh, "k"); R(wx + 1, wy + 1, wx + 6, wy + wh - 1, "g"); R(wx + 1, wy + 1, wx + 2, wy + 2, "G"); R(wx + 4, wy + 1, wx + 4, wy + wh - 1, "k"); }
  const dx = Math.round(w / 2) - 4; R(dx, ay + 6, dx + 7, h - 1, "d"); R(dx + 1, ay + 7, dx + 6, h - 1, "D"); P(dx + 5, ay + 12, "y");
  R(3, ay + 7, dx - 3, h - 5, "k"); R(4, ay + 8, dx - 4, h - 6, "g"); R(dx + 11, ay + 7, w - 4, h - 5, "k"); R(dx + 12, ay + 8, w - 5, h - 6, "g");
  R(0, h - 2, w - 1, h - 1, "b");
}, { w: c.wall, r: c.roofc, s: "#ffffff", a: c.aw, A: "#ffffff", k: "#6b5a50", g: "#bfe3f5", G: "#ffffff", d: "#8a5a3c", D: "#a8744e", y: "#ffd04a", b: "#c9b8ab" }, { flat: "sG" });
/* v32 🚏 버스 정류장 → 🌊 바다 마을 · 🌲 숲 계곡 낚시 여행 */
Object.assign(PROPS, {
  busStop: () => art(40, 40, ({ R, E, P }) => {
    R(2, 4, 29, 6, "r"); R(1, 3, 30, 4, "R");                       // 지붕
    R(3, 7, 4, 37, "k"); R(27, 7, 28, 37, "k");                     // 기둥
    R(5, 8, 26, 24, "g"); R(6, 9, 8, 15, "G");                      // 유리 벽
    R(8, 11, 23, 18, "m"); R(9, 12, 22, 12, "M"); P(12, 15, "r"); P(19, 15, "r");   // 노선 지도
    R(6, 27, 25, 28, "b"); R(7, 29, 8, 36, "k"); R(23, 29, 24, 36, "k");   // 벤치
    R(34, 10, 35, 37, "k"); E(34.5, 6, 4.6, 4.6, "y"); E(34.5, 6, 3.2, 3.2, "w");   // 정류장 표지판
    R(32, 5, 37, 7, "B"); P(32, 8, "k"); P(37, 8, "k");
    R(0, 37, 39, 39, "s");
  }, { r: "#6fbf6a", R: "#4a9a48", k: "#5a5a6a", g: "#d9f2ff", G: "#ffffff", m: "#fff8e0", M: "#ef6f5c", b: "#c98a6b", y: "#ffd04a", w: "#ffffff", B: "#4a8fd6", s: "#c9c3be" }, { flat: "GmMwB" })
});
const BUS_FARE = 10;
const BUS_TRIPS = [
  { k: "sea", n: "🌊 바다 마을", d: "전갱이 · 고등어 · 꽃게 · 복어 · 참돔 · 전설의 황금 참치", c: "linear-gradient(#bfe6ff 0 40%,#f4e2b8 40% 52%,#5fb4e8 52%)" },
  { k: "forest", n: "🌲 숲 계곡", d: "버들치 · 꺽지 · 다슬기 · 열목어 · 어름치 · 전설의 황쏘가리", c: "linear-gradient(#d9f2d0 0 38%,#6fbf6a 38% 50%,#7ec8d9 50%)" }
,
  { k: "bugwood", n: "🦋 꽃나비 숲", bug: true, d: "곤충 채집", c: "linear-gradient(#d9f2ff 0 34%,#7cc65a 34% 44%,#a8dc86 44%)" }
];
function openBus() {
  if (!S) return;
  const got = k => FISH.filter(f => f.loc === k && S.fish?.[f.k]).length;
  const bugN = Object.keys(S.bugs || {}).length, bugAll = Object.keys(BUGS).length;
  const card = t => t.bug
    ? `<button class="busCard bugTrip" data-bus="${t.k}"><span class="busKind bug">🦋 곤충 채집</span><span class="busPic" style="background:${t.c}"><i>${prop("cityBus")}</i><span class="busBugs">${["cabbage", "swallow", "lady"].map(k => `<em>${bugIco(k)}</em>`).join("")}</span></span><b>${t.n}</b><small>나비 · 풍뎅이 · 잠자리 · 반딧불이… 낮과 밤, 계절마다 다른 곤충 ${bugAll}종</small><em>📖 ${bugN} / ${bugAll} · 🌻${BUS_FARE}</em></button>`
    : `<button class="busCard" data-bus="${t.k}"><span class="busKind">🎣 낚시</span><span class="busPic" style="background:${t.c}"><i>${prop("cityBus")}</i><span class="busFish">${FISH.filter(f => f.loc === t.k && f.r !== "전설" && !f.crab && !f.snail && !f.boot && !f.can).slice(0, 3).map(f => `<em><i>${fishArt(f)}</i><s></s></em>`).join("")}</span></span><b>${t.n}</b><small>${FISH.filter(f => f.loc === t.k).map(f => f.r === "전설" ? (S.fish?.[f.k] ? `⭐ ${f.n}` : "⭐ ???") : f.n).join(" · ")}</small><em>📖 ${got(t.k)} / 6 · 🌻${BUS_FARE}</em></button>`;
  openModal("🚏 버스 정류장", `<p class="mnote">버스 타고 놀러 가자! 왕복 요금 <b>🌻${BUS_FARE}</b><br>🎣 <b>낚시</b>: 거기서만 잡히는 물고기 (기운 ${FISH_COST}씩)<br>🦋 <b>곤충 채집</b>: 잠자리채로 톡! (기운 ${BUG_EN}씩)</p>
    <h5 class="busH">🎣 낚시 여행</h5><div class="busList">${BUS_TRIPS.filter(t => !t.bug).map(card).join("")}</div>
    <h5 class="busH">🦋 곤충 채집 여행</h5><div class="busList one">${BUS_TRIPS.filter(t => t.bug).map(card).join("")}</div>`);
  $("mBody").querySelectorAll("[data-bus]").forEach(b => b.onclick = () => rideBus(b.dataset.bus));
}
function rideBus(k) {
  const t = BUS_TRIPS.find(x => x.k === k); if (!t) return;
  if (S.sick) { toast("🤒 감기 걸려서 여행은 못 가… 병원 먼저 가자"); return; }
  if (t.bug && inForest()) { openBugs(); return; }        // v55-4: 이미 꽃나비 숲에 있으면 버스비 없이 바로
  if (S.seeds < BUS_FARE) { toast(`버스비 🌻${BUS_FARE}가 모자라!`); return; }
  addSeeds(-BUS_FARE, "bus"); save();
  openModal("🚌 출발!", `<div class="busRide" style="background:${t.c}"><i class="busGo">${prop("cityBus")}</i><span class="busMe">${sprA(S.breed, false, S.acc)}</span></div><p class="tMsg">${t.n}(으)로 가는 중… 🎶</p>`);
  setTimeout(() => {
    if ($("mTitle")?.textContent !== "🚌 출발!") return;
    if (t.bug) {                                           // v55-4 🦋 꽃나비 숲: 곤충 채집 전용 (도착 후 30분)
      forestUntil = Date.now() + 30 * 6e4; addLog(`🚌 ${t.n}로 곤충 채집 여행! 🌻-${BUS_FARE}`); openBugs(); return;
    }
    addLog(`🚌 ${t.n}로 낚시 여행! 🌻-${BUS_FARE}`); fishAt(["fish", "dex"], `${t.n} 낚시터`, "fish", k);
  }, 1600);
}
/* v47 🛍 주간 상점: 매주 월요일 바뀜 · 한정 3개(옷 2 + 가구 1) + 이번 주 특가 1개(30% 할인) */
const WEEK_ACC = { halo: 80, devil: 80, cherry: 60, mustache: 70, eyepatch: 70, bandana: 60, tuxedo: 125, flowerdress: 125 };
const WEEK_FURN = { lavalamp: 90, gumball: 110, cloudlamp: 100 };
const WEEK_OFF = .7;
function wkRand(seed) { let h = 2166136261; for (const ch of seed) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }
function weekShop(wk = weekKey()) {
  const r = wkRand("wk" + wk), pickN = (arr, n) => { const a = [...arr], o = []; while (o.length < n && a.length) o.push(a.splice(Math.floor(r() * a.length), 1)[0]); return o; };
  const acc = pickN(Object.keys(WEEK_ACC), 2).map(k => ({ kind: "acc", k, cp: WEEK_ACC[k], lim: true }));
  const furn = pickN(Object.keys(WEEK_FURN), 1).map(k => ({ kind: "furn", k, cp: WEEK_FURN[k], lim: true }));
  const salePool = [...Object.entries(ACCS).filter(([, a]) => !a.ex && !a.ach && a.price > 0).map(([k, a]) => ({ kind: "acc", k, cp: nice5(coinP(a.price) * WEEK_OFF), was: coinP(a.price) })),
                    ...DECOS.filter(d => !d.ex && !d.sp && d.price > 0).map(d => ({ kind: "furn", k: d.k, cp: nice5(coinP(d.price) * WEEK_OFF), was: coinP(d.price) }))];
  return [...acc, ...furn, ...pickN(salePool, 1).map(x => ({ ...x, sale: true }))];
}
const wsOwned = it => it.kind === "acc" ? (S.accOwned || []).includes(it.k) : (S.owned || []).includes(it.k);
const wsName = it => it.kind === "acc" ? ACCS[it.k].n : DECOS.find(d => d.k === it.k).n;
const wsArt = it => it.kind === "acc" ? sprA(S.breed, false, { [ACCS[it.k].slot]: it.k }) : prop(it.k);
function openWeekShop() {
  if (!S) return;
  S.wsSeen = weekKey();
  const list = weekShop(), L = lvl(S.exp).l;
  openModal("🛍 이번 주 한정 상점", `<p class="mnote">매주 <b>월요일</b>에 물건이 바뀌어! 한정 아이템은 이번 주에만 살 수 있어 · 남은 시간 <b>${weekLeft()}</b></p>
    <div class="fiSeeds"><span>🪙 내 코인 <b>${S.coins || 0}</b></span></div>
    <div class="wsGrid">${list.map((it, i) => { const own = wsOwned(it), lock = it.sale && it.kind === "acc" ? L < ACCS[it.k].lv : it.sale ? L < DECOS.find(d => d.k === it.k).lv : false;
      return `<div class="wsItem${it.lim ? " lim" : " sale"}${own ? " owned" : ""}"><span class="wsTag">${it.lim ? "🛍 이번 주 한정" : "🔥 특가 30%"}</span><span class="dArt">${wsArt(it)}</span><b>${wsName(it)}</b>
        <small>${it.kind === "acc" ? "🎀 " + SLOT_N[ACCS[it.k].slot] : "🛋 가구"}</small>
        <button class="go" data-ws="${i}" ${own || lock ? "disabled" : ""}>${own ? "✅ 보유 중" : lock ? "🔒 레벨 부족" : `🪙 ${it.cp}${it.was ? ` <s>${it.was}</s>` : ""}`}</button></div>`; }).join("")}</div>`);
  $("mBody").querySelectorAll("[data-ws]").forEach(b => b.onclick = () => {
    const it = list[+b.dataset.ws]; if (!it || wsOwned(it)) return;
    if ((S.coins || 0) < it.cp) { toast(`코인이 ${it.cp - (S.coins || 0)}개 모자라! 🐟 물고기를 팔아보자`); return; }
    addCoins(-it.cp, "weekshop"); mission("shop");
    if (it.kind === "acc") { S.accOwned = [...new Set([...(S.accOwned || []), it.k])]; S.acc = { ...(S.acc || {}), [ACCS[it.k].slot]: it.k }; }
    else { S.owned = [...new Set([...(S.owned || []), it.k])]; S.deco = [...new Set([...(S.deco || []), it.k])]; renderDeco(); }
    addLog(`🛍 ${wsName(it)} 구매! 🪙-${it.cp}`); toast(`🛍 ${wsName(it)} 샀어!${it.kind === "acc" ? " 바로 입혀줬어" : " 방에 놓아뒀어"}`);
    render(); save(true); drawRank(); paintBell();
    if (it.kind === "furn") askPlaceNow(it.k, openWeekShop); else openWeekShop();
  });
  paintBell();
}

/* v46 🏦 은행: 씨앗 ↔ 코인 (씨앗→코인은 비싸고 하루 한도 · 코인→씨앗은 자유 → 왔다 갔다 하면 손해라 불리기 X) */
const BANK_S2C = 10, BANK_C2S = 5, BANK_DAY_MAX = 20;
const bankLeft = () => BANK_DAY_MAX - (S.bankDay?.d === today() ? S.bankDay.c : 0);
function openBank() {
  if (!S) return;
  tut("bank");
  const left = bankLeft(), maxC = Math.min(left, Math.floor(S.seeds / BANK_S2C)), maxS = S.coins || 0;
  openModal("🏦 은행", `<div class="bkWallet"><span>🌻 씨앗 <b>${S.seeds}</b></span><span>🪙 코인 <b>${S.coins || 0}</b></span></div>
    <section class="bankBox"><h4>🌻 씨앗 → 🪙 코인 <small>씨앗 ${BANK_S2C}개 = 🪙1 · 오늘 ${BANK_DAY_MAX - left}/${BANK_DAY_MAX}</small></h4>
      <div class="bankRow"><input type="number" id="bkC" min="1" max="${Math.max(1, maxC)}" value="${Math.min(5, Math.max(maxC, 0))}" ${maxC < 1 ? "disabled" : ""}><span>🪙</span>
        <div class="bankQuick">${[1, 5, 10].map(n => `<button class="ghost" data-qc="${n}" ${n > maxC ? "disabled" : ""}>${n}</button>`).join("")}<button class="ghost" data-qc="${maxC}" ${maxC < 1 ? "disabled" : ""}>최대</button></div></div>
      <p class="bankPrev" id="bkCPrev"></p>
      <button class="go" id="bkCGo" ${maxC < 1 ? "disabled" : ""}>${left <= 0 ? "오늘은 다 바꿨어 · 내일 또 와" : maxC < 1 ? `씨앗이 ${BANK_S2C}개 이상 있어야 해` : "🪙 코인으로 바꾸기"}</button></section>
    <section class="bankBox"><h4>🪙 코인 → 🌻 씨앗 <small>🪙1 = 씨앗 ${BANK_C2S}개 · 한도 없음</small></h4>
      <div class="bankRow"><input type="number" id="bkS" min="1" max="${Math.max(1, maxS)}" value="${Math.min(5, maxS)}" ${maxS < 1 ? "disabled" : ""}><span>🪙 내기</span>
        <div class="bankQuick">${[1, 5, 10].map(n => `<button class="ghost" data-qs="${n}" ${n > maxS ? "disabled" : ""}>${n}</button>`).join("")}<button class="ghost" data-qs="${maxS}" ${maxS < 1 ? "disabled" : ""}>전부</button></div></div>
      <p class="bankPrev" id="bkSPrev"></p>
      <button class="go" id="bkSGo" ${maxS < 1 ? "disabled" : ""}>${maxS < 1 ? "코인이 없어" : "🌻 씨앗으로 바꾸기"}</button></section>
    <p class="mnote">💡 씨앗 → 코인은 비싸고 하루 ${BANK_DAY_MAX}코인까지야. 코인은 🐟 물고기 팔기 · 🏘 주민 의뢰 · 📅 출석으로 모으는 게 이득!</p>`);
  const nC = () => Math.max(0, Math.min(maxC, Math.floor(+$("bkC").value || 0))), nS = () => Math.max(0, Math.min(maxS, Math.floor(+$("bkS").value || 0)));
  const prev = () => { $("bkCPrev").textContent = maxC >= 1 ? `🌻 ${nC() * BANK_S2C} → 🪙 ${nC()}` : ""; $("bkSPrev").textContent = maxS >= 1 ? `🪙 ${nS()} → 🌻 ${nS() * BANK_C2S}` : ""; };
  prev(); $("bkC").oninput = prev; $("bkS").oninput = prev;
  $("mBody").querySelectorAll("[data-qc]").forEach(b => b.onclick = () => { $("bkC").value = b.dataset.qc; prev(); });
  $("mBody").querySelectorAll("[data-qs]").forEach(b => b.onclick = () => { $("bkS").value = b.dataset.qs; prev(); });
  $("bkCGo").onclick = () => {
    const c = nC(); if (c < 1) { toast("몇 코인으로 바꿀지 적어줘"); return; }
    addSeeds(-c * BANK_S2C, "bank"); addCoins(c, "bank"); S.bankDay = { d: today(), c: BANK_DAY_MAX - bankLeft() + c };
    addLog(`🏦 씨앗 ${c * BANK_S2C}개 → 🪙 ${c}`); toast(`🏦 🪙 ${c}코인으로 바꿨어!`); render(); save(true); openBank();
  };
  $("bkSGo").onclick = () => {
    const c = nS(); if (c < 1) { toast("몇 코인을 바꿀지 적어줘"); return; }
    addCoins(-c, "bank"); addSeeds(c * BANK_C2S, "bank");
    addLog(`🏦 🪙 ${c} → 씨앗 ${c * BANK_C2S}개`); toast(`🏦 🌻 씨앗 ${c * BANK_C2S}개로 바꿨어!`); render(); save(true); openBank();
  };
}
/* v30 🏥 동물병원 */
const agoShort = t => { const m = Math.max(0, Math.floor((Date.now() - t) / 60000)); return m < 60 ? `${m}분` : m < 1440 ? `${Math.floor(m / 60)}시간` : `${Math.floor(m / 1440)}일`; };
function paintSickDot() { const d = $("sickDot"); if (d) d.hidden = !(S?.sick || S?.pet2?.sick); paintHospHi(); }
/* v45 🏥 아픈 아이가 있으면 도시 동물병원 강조 (간판 🤒 · 반짝 테두리) */
function paintHospHi() {
  const sick = !!(S?.sick || S?.pet2?.sick), i = CITY.findIndex(b => b.k === "hosp");
  document.querySelectorAll(`#city [data-cb="${i}"]`).forEach(b => b.classList.toggle("hospSick", sick));
  document.querySelectorAll("#city .bHospDot").forEach(d => d.hidden = !sick);
}
function openHospital() {
  if (!S) return;
  const pets = [{ who: "main", p: S }, ...(S.pet2 ? [{ who: "pet2", p: S.pet2 }] : [])];
  if (isSecond()) pets.reverse();
  const now = Date.now();
  openModal("🏥 동물병원", `<p class="mnote">청결이 <b>${DIRTY_LV}</b> 밑으로 <b>6시간</b> 넘게 있으면 감기에 걸려 🤧 감기 걸리면 <b>기운이 반만 차고</b>, 미니게임·낚시·탐험을 못 해. 기분도 빨리 떨어져!</p>
    <div class="ckList hospList fillMe">${pets.map(({ who, p }) => { const vit = (p.vit || 0) > now, ex = p.explore && p.explore.until > now;
      return `<div class="ckItem hosp ${p.sick ? "sick" : "own"}"><span class="ckI">${sprA(p.breed, false, p.acc)}</span><div><b>${esc(p.name)} ${p.sick ? "🤒 감기" : p.dirtySince ? "🤧 꼬질꼬질" : "😊 건강"}</b>
        <small>${p.sick ? `아픈 지 ${agoShort(p.sick.t)} · 진료받으면 바로 나아` : p.dirtySince ? `청결 ${Math.round(p.clean)} · ${Math.max(0, Math.ceil((SICK_AFTER - (now - p.dirtySince)) / 3600e3))}시간 안에 씻겨줘!` : `청결 ${Math.round(p.clean)} · 튼튼해!`}${vit ? ` · 💊 비타민 ${Math.ceil((p.vit - now) / 864e5)}일 남음` : ""}</small></div>
        <div class="rodBuy">${p.sick ? `<button class="go" data-cure="${who}" ${ex ? "disabled" : ""}>🩺 진료 🌻${CURE_PRICE}</button>` : ""}<button data-vit="${who}" ${vit || p.sick ? "disabled" : ""}>💊 비타민 🌻${VIT_PRICE}</button></div></div>`; }).join("")}</div>
    <p class="mnote" style="margin-top:10px">💊 비타민: ${VIT_DAYS}일 동안 감기에 안 걸려 (꼬질꼬질해도!) · 진료받으면 깨끗하게 씻겨서 보내줘 (청결 80)</p>`);
  const petOf = w => w === "pet2" ? S.pet2 : S;
  $("mBody").querySelectorAll("[data-cure]").forEach(b => b.onclick = () => {
    const p = petOf(b.dataset.cure); if (!p?.sick) return;
    const pay = Math.min(CURE_PRICE, S.seeds), cut = CURE_PRICE - pay;
    addSeeds(-pay, "hospital");
    p.sick = null; p.dirtySince = null; p.clean = Math.max(p.clean, 80); p.happy = clamp(p.happy + 10);
    addLog(`🏥 ${p.name} 감기 진료 받고 다 나았어요! 🌻-${pay}`);
    toast(cut ? `🩺 다 나았어! 씨앗이 모자라서 원장님이 ${cut}개 깎아줬어 🙏` : `🩺 ${p.name} 다 나았어! 깨끗하게 씻고 왔어 ✨`);
    render(); save(true); openHospital();
  });
  $("mBody").querySelectorAll("[data-vit]").forEach(b => b.onclick = () => {
    const p = petOf(b.dataset.vit); if (!p || p.sick) return;
    if (S.seeds < VIT_PRICE) { toast(`씨앗이 ${VIT_PRICE - S.seeds}개 모자라!`); return; }
    addSeeds(-VIT_PRICE, "hospital"); p.vit = Date.now() + VIT_DAYS * 864e5;
    addLog(`💊 ${p.name} 비타민 먹었어요 (${VIT_DAYS}일 동안 감기 걱정 없음)`); toast(`💊 냠! ${VIT_DAYS}일 동안 감기 안 걸려`);
    render(); save(true); openHospital();
  });
}
let cityOn = false, citySel = 0, cityWalkT = 0;
/* v44 시안 B 📱 폰 도시 카드 묶음 (PC는 카드 안 씀) — 목록에 없는 새 건물은 놀거리로 */
const CITY_GROUPS = [["🛍 가게", ["furn", "cloth", "mart", "rest", "fish"]], ["🏛 마을", ["post", "bank", "town", "job", "hosp", "museum", "photo"]], ["🎡 놀거리", ["arcade", "bus"]]];
function cityGroups() {
  const used = new Set(CITY_GROUPS.flatMap(g => g[1]));
  return CITY_GROUPS.map(([g, ks], j) => [g, [...ks.map(k => CITY.findIndex(b => b.k === k)).filter(i => i >= 0), ...(j === CITY_GROUPS.length - 1 ? [...CITY.keys()].filter(i => !used.has(CITY[i].k)) : [])]]);
}
function openCity(e) {
  if (!openCity.go && S && !cityOn) { openCity.go = 1; busFx(() => { try { openCity(); } finally { openCity.go = 0; } }); return; }   // v50 🚌
  setTimeout(syncRowsMode, 0);
  if (!S) { toast("로그인하면 도시에 갈 수 있어!"); return; }
  if (plazaOn) closePlaza();
  cityOn = true; navSoon(); citySel = isPhone() ? cityGroups()[0][1][0] : 0; cityTab = 0; tut("city"); clearTimeout(cityWalkT); guideOnce("city", true);   // v45: 도시에 올 때마다 왼쪽(시작 지점)에서 출발
  let el = $("city"); if (!el) { el = document.createElement("section"); el.id = "city"; document.body.appendChild(el); }
  const winter = icyNow(), wx = WX_LABEL[WX] || "";
  el.className = "wx-" + WX + (winter ? " cWinter" : "");
  el.innerHTML = `<div class="cWrap">
    <div class="cTop"><h2>🏙 <span class="cTn">해바라기 </span>도시</h2><button class="pzChip chChip" data-chchip>📍 채널</button><span class="pzChip cSea">${winter ? "❄️ 겨울 거리" : "🌳 거리"}</span><span class="pzChip cWx">${wx}</span><span class="pzChip" id="cSeeds">🌻 ${S.seeds} · 🪙 ${S.coins || 0}</span>
      <button class="pzBack cBtnR" id="cHome" title="우리 집으로"><span class="cBi">🏠</span><span class="cBt"> 우리 집으로</span><span class="cBs">우리 집</span></button><button class="pzBack" id="cPlaza" title="광장으로"><span class="cBi">🏞</span><span class="cBt"> 광장으로</span><span class="cBs">광장</span></button></div>
    <div class="cStSc" id="cStSc"><div class="cStreet" id="cStreet">

      <div class="cRow">${(isPhone() ? cityGroups().flatMap(g => g[1]) : [...CITY.keys()]).map(i => [CITY[i], i]).map(([b, i]) => b.stop ? "" : `<button class="cB${i === citySel ? " on" : ""}${b.top ? " tall" : ""}" data-cb="${i}"><span class="cSign"><i class="cSe">${b.n.split(" ")[0]} </i>${b.n.split(" ").slice(1).join(" ")}${b.k === "post" ? `<i class="bPostDot" hidden></i>` : ""}${b.k === "town" ? `<i class="bTownDot" hidden>!</i>` : ""}${b.k === "hosp" ? `<i class="bHospDot" hidden>🤒</i>` : ""}</span>${bldArt(40, b.top ? 50 : 46, b)}<small>${b.d}</small></button>`).join("")}</div>
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => n * 100 / 10).map(x => `<div class="cIt cLamp" style="left:${x}%">${prop("lampPost")}</div>`).join("")}
      <div class="cLane"></div>
      ${CITY.map((b, i) => b.stop ? `<button class="cB cStop${i === citySel ? " on" : ""}" data-cb="${i}"><span class="cSign"><i class="cSe">🚏 </i>버스 정류장</span>${prop("busStop")}</button>` : "").join("")}
      <div class="cCar up c1">${prop("cityBus")}</div><div class="cCar up c2">${prop("cityTaxi")}</div>
      <div class="cCar dn c3">${prop("cityCar")}</div><div class="cCar dn c4">${prop("cityTruck")}</div>
      <div class="cFrBox" id="cFr"></div>
      <div class="cMe" id="cMe"><div class="pzBub" id="cBub" hidden></div><div class="cSpr">${sprA(S.breed, false, S.acc)}</div><span class="pzTag">⭐ ${esc(S.name)} · ${esc(S.owner || "")}네</span></div>
    </div></div>
    <p class="cMini" id="cMini"></p>
    <div class="cGrid cCat" id="cCat"><div class="cTabs" role="tablist">${cityGroups().map(([g, ids], j) => `<button class="cTab${j === cityTab ? " on" : ""}" data-ct="${j}" role="tab">${g}<small>${ids.length}</small></button>`).join("")}</div><div class="cPager" id="cPager"><div class="cTrack" id="cTrack" style="transform:translateX(${-cityTab * 100}%)">${cityGroups().map(([g, ids]) => `<div class="cPage c${ids.length <= 2 ? 1 : ids.length <= 4 ? 2 : 3}">` + ids.map(i => { const b = CITY[i]; return `<button class="cCard" data-cb="${i}">${(b.stop ? `<span class="cStopArt">${prop("busStop")}</span>` : bldArt(40, b.top ? 50 : 46, b))}<span class="cTx"><b><i class="cSe">${b.n.split(" ")[0]} </i>${b.n.split(" ").slice(1).join(" ")}${b.k === "post" ? `<i class="bPostDot" hidden></i>` : ""}${b.k === "hosp" ? `<i class="bHospDot" hidden>🤒</i>` : ""}</b><small>${b.d}</small></span></button>`; }).join("") + `</div>`).join("")}</div></div><div class="cDots">${CITY_GROUPS.map((_, j) => `<i class="${j === cityTab ? "on" : ""}"></i>`).join("")}</div></div>
</div>
    <div class="cFrList" id="cFrList"></div>
    <div class="cPanel" id="cPanel"></div>
    <p class="pzTip cTipD">💡 건물을 누르면 ${esc(S.name)}${ig(S.name)} 그 앞으로 걸어가 · 🚪 들어가기를 누르면 가게로 들어가 · 같은 시간에 도시에 온 친구도 보여!</p><p class="pzTip cTipM">💡 건물을 누르면 바로 들어가 · 같은 시간에 도시에 온 친구도 보여!</p></div>`;
  el.hidden = false; document.body.classList.add("inCity");
  $("cHome").onclick = closeCity; $("cPlaza").onclick = () => { closeCity(); openPlaza(); };
  // v28: 건물을 누르면 걸어가서 고르기만 → 아래 '들어가기'를 눌러야 들어감
  el.querySelectorAll(".cB").forEach(b => b.onclick = () => walkCity(+b.dataset.cb, matchMedia("(max-width:700px)").matches));   // v44 시안 B: 폰 미니 거리는 걸어가서 바로 들어가기
  el.querySelectorAll(".cCard[data-cb]").forEach(b => b.onclick = () => {
    if (matchMedia("(max-width:700px)").matches) { walkCity(+b.dataset.cb, false); enterCity(+b.dataset.cb); return; }   // v44: 폰은 한 번 누르면 바로 들어가기
    walkCity(+b.dataset.cb, false); $("cPanel")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  bindCityTabs();
  paintMailBtn(); paintCityPanel(); paintCityReqDot(); paintHospHi(); fitTallSigns();
  if ((S.sick || S.pet2?.sick)) setTimeout(() => { const b = $("cBub"); if (b && cityOn && !cityArrived) { b.hidden = false; b.textContent = "🤒 병원 가야 해…"; setTimeout(() => { if ($("cBub")?.textContent === "🤒 병원 가야 해…") $("cBub").hidden = true; }, 3000); } }, 600);
  fitCity(); setTimeout(fitCity, 300); document.fonts?.ready?.then(fitCity);   // v59-14 📱 폰 도시 한 화면
  S.city = { t: Date.now(), b: citySel }; S.plaza = 0; S.plazaSpot = null; save(true); setTimeout(paintCityFriends, 300);   // v58-37: 도시 오면 광장 자리 비우기
}
let cityArrived = false;
function walkCity(i, enter) {
  if (citySel !== i || !S?.city) cityMark(i);
  citySel = i; cityArrived = false;
  document.querySelectorAll(".cB").forEach(b => b.classList.toggle("on", +b.dataset.cb === i));
  document.querySelectorAll(".cCard[data-cb]").forEach(b => b.classList.toggle("on", +b.dataset.cb === i));
  paintCityPanel();
  const me = $("cMe"), st = $("cStreet"), b = document.querySelector(`.cB[data-cb="${i}"]`);
  if (!me || !st || !b || getComputedStyle(st).display === "none") return;
  const r = st.getBoundingClientRect(), br = b.getBoundingClientRect(), cur = parseFloat(me.style.left || "8");
  const x = ((br.left + br.width / 2) - r.left) / r.width * 100 - (CITY[i]?.stop ? 8 : 0);   // 정류장은 옆에 서서 버스 기다리기
  me.querySelector(".cSpr").style.transform = `scaleX(${x < cur ? 1 : -1})`;
  me.classList.add("walk"); me.style.left = x + "%";
  const bub = $("cBub"); bub.hidden = false; bub.textContent = `${CITY[i].n.split(" ").slice(1).join(" ")} 가자!`;
  clearTimeout(cityWalkT);
  cityWalkT = setTimeout(() => { me.classList.remove("walk"); cityArrived = true; bub.hidden = true; if (enter) enterCity(i); }, Math.min(1400, 300 + Math.abs(x - cur) * 14));
}
function paintCityPanel() {
  const p = $("cPanel"), b = CITY[citySel]; if (!p) return;
  p.innerHTML = `<span class="cpI">${b.n.split(" ")[0]}</span><div><b>${b.n.split(" ").slice(1).join(" ")}</b> · ${b.info}<br><small>${b.menu ? b.menu.map(m => m[0]).join(" · ") : "들어가기를 누르면 가게로 들어가"}</small></div><button class="go" id="cEnter">🚪 들어가기</button>`;
  $("cEnter").onclick = () => enterCity(citySel);
}
function menuGo(fn) {   // v56-11: 작은 고르기 팝업 → 고른 화면은 전체 화면으로
  fullLock = true; const back = menuBack0;
  const r = fn();
  if (!$("modal").hidden && back) menuBack = back;
  if (!$("modal").hidden) { if (fullLock) sizeModal(); }
  return r;
}
let menuBack0 = null;
function enterCity(i) {
  fullLock = false; menuBack = null; menuBack0 = () => enterCity(i);
  const b = CITY[i]; citySel = i;
  if (b.go) return b.go();
  openModal(b.n, `<p class="mnote">${b.info}</p><div class="cMenu">${b.menu.map((m, j) => `<button data-cm="${j}">${m[0]}${b.k === "post" && j === 0 && mailQueue.length ? ` <span class="mailNew">새 선물 ${mailQueue.length}</span>` : ""}</button>`).join("")}</div>`);
  $("mBody").querySelectorAll("[data-cm]").forEach(x => x.onclick = () => menuGo(b.menu[+x.dataset.cm][1]));
}
/* v31 👥 도시에도 친구들 보이기 (S.city = { t, b }: 언제·어느 건물 앞) */
const cityNow = d => d?.city && sameCh(d) && !hidRow(d) && Date.now() - (d.city.t || 0) < PLAZA_ON_MS && Date.now() - (d.seen || 0) < PLAZA_ON_MS && !((d.plaza || 0) > (d.city.t || 0));
function cityMark(i) { if (!S) return; S.city = { t: Date.now(), b: i ?? citySel }; save(); }
const hashN = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
function paintCityFriends() {
  if (!cityOn) return;
  const fr = rows.filter(r => r.id !== uid && cityNow(r.d)), box = $("cFr"), list = $("cFrList"), st = $("cStreet");
  if (list) list.innerHTML = fr.length ? `<b>👥 지금 도시에 ${fr.length}명</b>${fr.map(r => `<span>${sprA(r.d.breed, false, r.d.acc)}${esc(r.d.name)} <small>${CITY[r.d.city.b]?.n || ""}</small></span>`).join("")}` : `<b>👥 지금 도시엔 나 혼자야</b><small>친구가 오면 여기 떠!</small>`;
  const mini = $("cMini");   // v44 시안 B: 폰 미니 거리 아래 한 줄
  if (mini) { const nm = fr.map(r => esc(r.d.owner || r.d.name)); mini.innerHTML = `👈 옆으로 밀면 거리 구경 · 👥 ${nm.length ? `지금 도시에 <b>${nm.slice(0, 3).join(", ")}${nm.length > 3 ? ` 외 ${nm.length - 3}명` : ""}</b> 와 있어` : "지금 도시엔 나 혼자야"}`;  const h0 = mini.offsetHeight; if (h0 !== mini._h) { mini._h = h0; fitCity(); } }
  if (!box || !st) return;
  const r0 = st.getBoundingClientRect(), keep = new Set();
  const meEl = $("cMe"), used = meEl ? [((meEl.getBoundingClientRect().left + meEl.offsetWidth / 2) - r0.left) / r0.width * 100] : [];   // v58-23: 나·친구끼리 안 겹치게
  for (const r of fr) {
    const d = r.d, b = document.querySelector(`.cB[data-cb="${d.city.b}"]`); if (!b) continue;
    const br = b.getBoundingClientRect(), hh = hashN(r.id);
    let x = ((br.left + br.width / 2) - r0.left) / r0.width * 100 + ((hh % 7) - 3) * 1.3, y = 77 + (hh % 3) * 2;
    // v58-22: 내 동물이랑 겹치지 않게 옆으로 비켜서고 · 이름표까지 거리 안에 다 보이게 (양 끝 잘림 방지)
    const gap = isPhone() ? 19 : 7, tw = isPhone() ? 11 : 6;   // v58-27: 폰은 인도 한 줄에 같이 서니까 이름표 안 겹치게 더 띄우기
    x = Math.min(100 - tw, Math.max(tw, x));
    for (let k = 0; k < 12 && used.some(u => Math.abs(u - x) < gap); k++) { const u = used.find(u => Math.abs(u - x) < gap); x = u + (x >= u && u + gap <= 100 - tw || u - gap < tw ? gap : -gap); }
    used.push(x);
    let el = box.querySelector(`[data-fid="${r.id}"]`);
    if (!el) { el = document.createElement("button"); el.className = "cFriend"; el.dataset.fid = r.id; box.appendChild(el);
      el.onclick = () => { el.classList.remove("wave"); void el.offsetWidth; el.classList.add("wave"); toast(`👋 ${d.owner || "친구"}네 ${d.name}도 도시 구경 중!`); }; }
    el.innerHTML = `<span class="cSpr">${sprA(d.breed, false, d.acc)}</span><span class="pzTag">${esc(d.name)} · ${esc(d.owner || "")}네</span>`;
    const old = parseFloat(el.style.left || x);
    el.querySelector(".cSpr").style.transform = `scaleX(${x < old ? 1 : -1})`;
    el.style.left = x + "%"; el.style.top = y + "%"; keep.add(r.id);
  }
  box.querySelectorAll("[data-fid]").forEach(el => { if (!keep.has(el.dataset.fid)) el.remove(); });
}
/* v60 📱 폰 도시: 가게 · 마을 · 놀거리 탭 + 좌우로 밀어서 넘기기 · 탭 고르면 위 거리도 그쪽으로 */
let cityTab = 0;
function cityTabGo(j, slideSt) {
  const n = CITY_GROUPS.length; j = Math.max(0, Math.min(n - 1, j)); cityTab = j;
  const el = $("city"); if (!el) return;
  el.querySelectorAll(".cTab").forEach(b => b.classList.toggle("on", +b.dataset.ct === j));
  el.querySelectorAll(".cDots i").forEach((d, k) => d.classList.toggle("on", k === j));
  const tr = $("cTrack"); if (tr) { tr.style.transition = ""; tr.style.transform = `translateX(${-j * 100}%)`; }
  const sc = $("cStSc"), st = $("cStreet"), first = cityGroups()[j][1][0], b = el.querySelector(`.cB[data-cb="${first}"]`);
  if (slideSt !== false && sc && st && b && sc.scrollWidth > sc.clientWidth + 4) {
    const z = parseFloat(st.style.zoom || 1) || 1;
    sc.scrollTo({ left: Math.max(0, b.offsetLeft * z - 24), behavior: "smooth" });
  }
}
function bindCityTabs() {
  const el = $("city"); if (!el) return;
  el.querySelectorAll(".cTab").forEach(b => b.onclick = () => cityTabGo(+b.dataset.ct));
  const pg = $("cPager"), tr = $("cTrack"); if (!pg || !tr) return;
  let x0 = null, y0 = 0, dx = 0, lock = 0;
  pg.addEventListener("touchstart", e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; dx = 0; lock = 0; tr.style.transition = "none"; }, { passive: true });
  pg.addEventListener("touchmove", e => {
    if (x0 == null) return; const t = e.touches[0]; dx = t.clientX - x0; const dy = t.clientY - y0;
    if (!lock) lock = Math.abs(dx) > 8 ? 1 : Math.abs(dy) > 8 ? 2 : 0;
    if (lock !== 1) return;
    const n = CITY_GROUPS.length, edge = (cityTab === 0 && dx > 0) || (cityTab === n - 1 && dx < 0);
    tr.style.transform = `translateX(calc(${-cityTab * 100}% + ${edge ? dx / 3 : dx}px))`;
  }, { passive: true });
  const end = () => {
    if (x0 == null) return; x0 = null; tr.style.transition = "";
    if (lock === 1 && Math.abs(dx) > Math.min(70, pg.clientWidth * .18)) { pg._swiped = Date.now(); cityTabGo(cityTab + (dx < 0 ? 1 : -1)); }
    else tr.style.transform = `translateX(${-cityTab * 100}%)`;
  };
  pg.addEventListener("touchend", end); pg.addEventListener("touchcancel", end);
  pg.addEventListener("click", e => { if (Date.now() - (pg._swiped || 0) < 350) { e.stopPropagation(); e.preventDefault(); } }, true);   // 밀다가 카드 눌림 방지
}
/* v59-14 📱 폰 도시: 스크롤 없이 한 화면 — 위 거리(옆으로 밀기) + 아래 작은 건물 카드 4칸, 남는 높이에 맞춰 크기 조절 */
function fitCity() {
  const el = $("city"); if (!el || !cityOn) return;
  const st = $("cStreet"), pg = $("cPager");
  if (!isPhone()) { el.classList.remove("cFit"); if (st) st.style.zoom = ""; if (pg) pg.style.height = ""; return; }
  el.classList.add("cFit"); if (!st || !pg) return;
  const wrap = el.querySelector(".cWrap"), cs = getComputedStyle(el), cw = getComputedStyle(wrap);
  const H = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - parseFloat(cw.paddingTop) - parseFloat(cw.paddingBottom);
  const cat = $("cCat"), cc = getComputedStyle(cat);
  const catPad = parseFloat(cc.paddingTop) + parseFloat(cc.paddingBottom) + parseFloat(cc.borderTopWidth) + parseFloat(cc.borderBottomWidth);
  const other = [el.querySelector(".cTop"), $("cMini"), cat.querySelector(".cTabs"), cat.querySelector(".cDots")].reduce((a, x) => { if (!x) return a; const m = getComputedStyle(x); return a + x.offsetHeight + parseFloat(m.marginTop) + parseFloat(m.marginBottom); }, 0);
  const free = H - other - catPad - 2;
  const sh = Math.min(250, Math.max(160, free - 290));   // 카드 칸이 290px 이상 남을 때까지만 거리 줄이기 (거리는 통째로 작게 · 높이만 줄이면 도로가 잘림)
  st.style.zoom = (sh / 250).toFixed(3);
  pg.style.height = Math.max(220, free - sh - 10) + "px";
}
addEventListener("resize", () => { if (cityOn) fitCity(); });
function closeCity() {
  if (!cityOn) return; cityOn = false; navSoon(); clearTimeout(cityWalkT); setTimeout(syncRowsMode, 0);
  if (S) { S.city = null; save(true); }
  const el = $("city"); if (el) { el.hidden = true; el.innerHTML = ""; }
  document.body.classList.remove("inCity");
}
$("aCity")?.addEventListener("click", () => openCity());
document.addEventListener("keydown", e => { if (e.key === "Escape" && cityOn && $("modal").hidden) closeCity(); });
setInterval(() => { if (cityOn && $("cSeeds") && S) $("cSeeds").textContent = `🌻 ${S.seeds} · 🪙 ${S.coins || 0}`; }, 2000);

/* v28 도시 자동차 (모두 오른쪽을 보고 그림 → 왼쪽으로 가는 차는 CSS로 뒤집기) */
const carArt = (w, body, dark, roof, opt = {}) => art(w, 14, ({ R, E, P }) => {
  const h = opt.tall ? 2 : 4;
  R(1, h, w - 2, 10, "b"); R(0, 6, w - 1, 10, "b"); R(0, 10, w - 1, 11, "d");
  if (opt.cab) { R(w - 9, h, w - 2, 10, "c"); R(w - 7, h + 1, w - 3, 6, "g"); R(1, h - 1, w - 11, 10, "b"); }
  else for (let x = 3; x < w - 5; x += opt.win || 6) R(x, h + 1, x + (opt.ww || 4), h + 3, "g");
  if (!opt.cab) R(w - 4, h + 1, w - 2, h + 4, "g");
  if (opt.sign) { R(Math.round(w / 2) - 3, h - 2, Math.round(w / 2) + 2, h - 1, "y"); }
  P(w - 1, 8, "l"); P(0, 8, "t");
  for (const cx of opt.wheels || [4, w - 6]) { E(cx + .5, 11.5, 2.2, 2.2, "k"); P(cx, 11, "w"); }
}, { b: body, d: dark, c: roof || dark, g: "#bfe3f5", y: "#ffe27a", l: "#fff6b0", t: "#ef4f5a", k: "#2a2a3a", w: "#9a9aa6" }, { flat: "gylt" });
Object.assign(PROPS, {
  cityBus:   () => carArt(34, "#ffb347", "#e0902a", null, { tall: true, win: 6, wheels: [5, 26] }),
  cityTaxi:  () => carArt(20, "#ffd04a", "#d9a62a", null, { sign: true, win: 7, ww: 5 }),
  cityCar:   () => carArt(20, "#ef6f8a", "#c9506a", null, { win: 7, ww: 5 }),
  cityTruck: () => carArt(30, "#7ec8ff", "#4a8fd6", "#5aa0e0", { cab: true, wheels: [4, 22] })
});

/* =========================================================
   v44 🌻 해바라기 텃밭 · 🤝 채널 협동 목표 · 🎨 꾸미기 콘테스트 · 🏘 주민 의뢰
   ========================================================= */
/* 공통: 행동이 생기면 의뢰·협동 목표에 같이 세기 (mission() · 낚시 · 텃밭에서 부름) */
function actEv(k, n = 1) {
  if (!S) return;
  reqProgress(k, n);
  coopAdd(k, n);
}

/* ---------- 🌻 해바라기 텃밭 ----------
   S.garden = { n: 칸 수, plots: [ null | { t: 심은 시각, g: 물 준 날 수, w: 마지막으로 물 준 날(dayKey) } ] }
   씨앗 10개로 심기 → 서로 다른 날 3번 물 주면 활짝 → 수확: 씨앗 + 🌼 해바라기 꽃 (S.flowers)
   친구가 놀러와서 💧 물을 주면 (하루 1번) 그날 물 안 준 칸에 다 물이 들어감 */
const GD_START = 3, GD_MAX = 6, GD_COST = [0, 0, 0, 0, 100, 200, 400], GD_PLANT = 10, GD_DAYS = 3, GD_GOLD = .06;
Object.assign(PROPS, {
  gdSoil: () => art(20, 20, ({ E, P }) => { E(10, 17, 9, 2.6, "d"); E(10, 16.4, 7, 1.4, "D"); P(7, 16, "k"); P(12, 17, "k"); }, { d: "#8a5a3c", D: "#a8714c", k: "#6b4630" }, {}),
  gdSprout: () => art(20, 20, ({ R, E }) => { R(9, 10, 10, 15, "s"); E(7, 10, 2.6, 1.5, "l"); E(12.5, 9, 2.6, 1.5, "l"); E(10, 17, 9, 2.6, "d"); }, { s: "#4f9e45", l: "#7fd06e", d: "#8a5a3c" }, {}),
  gdStem: () => art(20, 24, ({ R, E }) => { R(9, 6, 10, 19, "s"); E(6.5, 13, 3, 1.6, "l"); E(13, 10, 3, 1.6, "l"); E(10, 5, 2.2, 2.2, "b"); E(10, 21, 9, 2.6, "d"); }, { s: "#4f9e45", l: "#7fd06e", b: "#9ad07a", d: "#8a5a3c" }, {}),
  gdBud: () => art(20, 28, ({ R, E }) => { R(9, 9, 10, 23, "s"); E(6.5, 17, 3, 1.6, "l"); E(13, 14, 3, 1.6, "l"); E(10, 6, 4, 4, "y"); E(10, 6, 2.2, 2.2, "c"); E(10, 25, 9, 2.6, "d"); }, { s: "#4f9e45", l: "#7fd06e", y: "#ffd34d", c: "#9a6a3a", d: "#8a5a3c" }, { flat: "c" }),
  gdBloom: () => art(24, 32, ({ R, E, P }) => {
    R(11, 12, 12, 27, "s"); E(8, 21, 3.4, 1.7, "l"); E(15.5, 18, 3.4, 1.7, "l");
    for (const [dx, dy] of [[0, -5], [4, -3], [5, 1], [3, 5], [-1, 6], [-5, 4], [-6, 0], [-4, -4]]) E(11.5 + dx, 8 + dy, 2.6, 2.6, "y");
    E(11.5, 8, 3.6, 3.6, "c"); for (const [x, y] of [[10, 7], [13, 8], [11, 10]]) P(x, y, "C"); E(12, 29, 10, 2.6, "d");
  }, { s: "#4f9e45", l: "#7fd06e", y: "#ffc928", c: "#8a5a3c", C: "#5e3a22", d: "#8a5a3c" }, { flat: "C" })
});
const gd = () => {
  S.garden ??= { n: GD_START, plots: [] };
  while (S.garden.plots.length < S.garden.n) S.garden.plots.push(null);
  return S.garden;
};
const gdRipe = p => p && p.g >= GD_DAYS;
const gdThirsty = p => p && !gdRipe(p) && p.w !== dayKey();
const gdStage = p => !p ? "gdSoil" : gdRipe(p) ? "gdBloom" : p.g >= 2 ? "gdBud" : p.g >= 1 ? "gdStem" : "gdSprout";
function gardenNeed() {                     // 메인 버튼 점: 수확할 게 있거나 오늘 물 줄 게 있으면
  if (!S?.garden) return "";
  const ps = S.garden.plots || [];
  return ps.some(gdRipe) ? "ripe" : ps.some(gdThirsty) ? "water" : "";
}
function paintGardenDot() {
  const n = gardenNeed(); const vd = $("vrDot"); if (vd) { vd.hidden = !n; vd.className = "vrDot" + (n === "ripe" ? " ripe" : ""); }
  const b = $("gardenBtn"); if (!b) return;
  b.innerHTML = `🌻 텃밭${n === "ripe" ? `<i class="gdDot ripe">🌻</i>` : n === "water" ? `<i class="gdDot">💧</i>` : ""}`;
}
function openGarden() {
  if (!S) return; guideOnce("garden");
  const g = gd(), td = dayKey();
  const cell = (p, i) => {
    const st = !p ? "빈 땅" : gdRipe(p) ? "활짝 폈어! 🌻" : `물 ${p.g}/${GD_DAYS}일 · ${p.w === td ? "촉촉해" : "목말라…"}`;
    const btn = !p ? `<button class="go" data-gp="${i}">🌱 심기 <small>🌻${GD_PLANT}</small></button>`
      : gdRipe(p) ? `<button class="go gdHarv" data-gh="${i}">🌻 수확</button>`
      : p.w === td ? `<button class="ghost" disabled>💧 내일 또</button>` : `<button class="gdWat" data-gw="${i}">💧 물 주기</button>`;
    return `<div class="gdCell${gdRipe(p) ? " ripe" : ""}${gdThirsty(p) ? " dry" : ""}"><div class="gdArt">${prop(gdStage(p))}</div><small>${st}</small>${btn}</div>`;
  };
  const next = g.n < GD_MAX ? GD_COST[g.n + 1] : 0;
  openModal("🌻 해바라기 텃밭", `${thTag("garden")}<p class="mnote">씨앗 ${GD_PLANT}개로 심고, <b>서로 다른 날 ${GD_DAYS}번</b> 물을 주면 활짝 펴! 수확하면 🌻 씨앗이랑 🌼 해바라기 꽃을 받아. 친구가 놀러와서 물을 줄 수도 있어 💧</p>
    <div class="gdGrid">${g.plots.map(cell).join("")}</div>
    <div class="gdFoot"><span>🌼 해바라기 꽃 <b>${S.flowers || 0}</b>송이 <small>· 🏘 주민 의뢰에 쓸 수 있어</small></span>
      ${next ? `<button class="ghost" id="gdMore">➕ 칸 늘리기 <small>🌻${next}</small></button>` : `<small>칸을 다 늘렸어 (${GD_MAX}칸)</small>`}</div>`);
  const box = $("mBody");
  box.querySelectorAll("[data-gp]").forEach(b => b.onclick = () => gdPlant(+b.dataset.gp));
  box.querySelectorAll("[data-gw]").forEach(b => b.onclick = () => gdWater(+b.dataset.gw));
  box.querySelectorAll("[data-gh]").forEach(b => b.onclick = () => gdHarvest(+b.dataset.gh));
  if ($("gdMore")) $("gdMore").onclick = gdExpand;
}
function gdPlant(i) {
  const g = gd(); if (g.plots[i]) return;
  if (S.seeds < GD_PLANT) { toast(`씨앗이 ${GD_PLANT}개 필요해`); return; }
  addSeeds(-GD_PLANT, "garden"); g.plots[i] = { t: Date.now(), g: 0, w: "" };
  addLog("🌱 텃밭에 해바라기를 심었어"); toast("🌱 심었어! 오늘부터 물 주자 💧");
  save(); render(); gdRefresh();
}
function gdWater(i) {
  const g = gd(), p = g.plots[i], td = dayKey(); if (!p || gdRipe(p) || p.w === td) return;
  p.w = td; p.g += 1; S.happy = clamp(S.happy + 2);
  actEv("water"); tut("water");
  toast(gdRipe(p) ? "🌻 활짝 폈어! 수확하자" : `💧 물 줬어! (${p.g}/${GD_DAYS}일)`);
  save(); render(); gdRefresh();
}
function gdHarvest(i) {
  const g = gd(), p = g.plots[i]; if (!gdRipe(p)) return;
  const two = isSecond(), sd = (20 + Math.floor(Math.random() * 16)) * (thOn("garden") ? 2 : 1), gold = Math.random() < GD_GOLD * (thOn("garden") ? 2 : 1);   // v57-9 🌻 텃밭 데이
  const moon = dayPhase() === "n", seeds = two ? HALF2(sd) : sd, fl = (gold ? 3 : 1) + (moon ? 1 : 0);   // v58-17 🌙 밤 수확은 꽃 +1
  g.plots[i] = null; S.flowers = (S.flowers || 0) + fl; S.harvN = (S.harvN || 0) + 1;
  addSeeds(seeds, "garden"); gain(careXp(6)); actEv("harvest");
  addLog(`🌻 해바라기 수확! 🌻+${seeds} · 🌼+${fl}${gold ? " (황금 해바라기!)" : ""}${moon ? " 🌙 달빛 보너스" : ""}`);
  const bh = S.harvN >= 10 ? giveBadge("해바라기 10송이 수확") : "";
  toast(gold ? `✨ 황금 해바라기! 🌻+${seeds} · 🌼 꽃 +${fl}` : `🌻 수확! 씨앗 +${seeds} · 🌼 꽃 +${fl}${moon ? " 🌙" : ""}`);
  if (bh && !bh.includes("이미")) setTimeout(() => toast("🏅 업적: 해바라기 10송이 수확!"), 1600);
  save(true); render(); gdRefresh();
}
function gdExpand() {
  const g = gd(); if (g.n >= GD_MAX) return;
  const c = GD_COST[g.n + 1];
  if (S.seeds < c) { toast(`씨앗이 ${c}개 필요해`); return; }
  if (!confirm(`🌻 ${c}개로 텃밭 칸을 하나 늘릴까?`)) return;
  addSeeds(-c, "garden"); g.n += 1; gd();
  toast("➕ 텃밭이 넓어졌어!"); save(true); render(); gdRefresh();
}
/* 친구 텃밭에 물 주기 (친구 집 구경 화면) — visits/{내uid}_{날짜}_water_1 */
const gdFriendThirsty = d => (d?.garden?.plots || []).some(p => p && p.g < GD_DAYS && p.w !== dayKey());
function waterBtnHTML(id, d) {
  if (id === uid) return "";
  const ps = d?.garden?.plots || [], td = dayKey(), done = S?.watered?.[id] === td;   // 내가 오늘 줬으면 촉촉하게 보여주기
  // v44: 친구 텃밭 미리보기 (칸마다 그림 + 목마른지)
  const prev = ps.length ? `<div class="vGd">${ps.map(p => `<span class="vGdC${gdRipe(p) ? " ripe" : p && p.w !== td && !done ? " dry" : ""}" title="${!p ? "빈 땅" : gdRipe(p) ? "활짝!" : p.w === td || done ? "촉촉해" : "목말라"}">${prop(gdStage(p))}${p && !gdRipe(p) && p.w !== td && !done ? "<i>💧</i>" : ""}</span>`).join("")}</div>` : "";
  const btn = !ps.some(Boolean) ? `<button class="ghost" disabled>🌱 아직 심은 해바라기가 없어</button>`
    : done ? `<button class="ghost" disabled>💧 오늘 물 줬어</button>`
    : !gdFriendThirsty(d) ? `<button class="ghost" disabled>🌻 텃밭이 촉촉해</button>`
    : `<button class="gdWat" id="vWater">💧 텃밭 물 주기 <small>🌻+3</small></button>`;
  return `<div class="vGdBox"><b>🌻 ${esc(d?.owner || "친구")}네 텃밭</b>${prev}${btn}</div>`;
}
async function waterFriend(id) {
  const d = friendOf(id); if (!d || S?.watered?.[id] === dayKey()) return;
  const b = $("vWater"); if (b) { b.disabled = true; b.textContent = "⏳ 물 주는 중…"; }
  const day = dayKey();
  try {
    await setDoc(doc(db, "hamsters", id, "visits", `${uid}_${day}_water_1`), { from: uid, owner: S.owner, name: S.name, breed: S.breed, type: "water", day, t: Date.now(), applied: false });
    S.watered = { ...(S.watered || {}), [id]: day }; addSeeds(3, "visit"); actEv("water");
    addLog(`💧 ${d.owner || "친구"}네 텃밭에 물을 줬어 🌻+3`); toast("💧 물 줬어! 친구 해바라기가 쑥쑥 · 씨앗 +3");
    save(); render();
  } catch (e) { console.error(e); S.watered = { ...(S.watered || {}), [id]: day }; toast("💧 오늘은 이미 물을 줬어"); }
  if ($("vWaterBox")) $("vWaterBox").innerHTML = waterBtnHTML(id, d);
}
function applyFriendWater() {               // 내 텃밭: 친구가 준 물 (그날 안 준 칸 전부)
  const td = dayKey(); let n = 0;
  for (const p of gd().plots) if (p && !gdRipe(p) && p.w !== td) { p.w = td; p.g += 1; n++; }
  return n;
}

/* ---------- 🏘 도시 주민 의뢰 ----------
   하루 3개 (날짜 + 내 uid 로 고정) · 진행형은 행동하면 저절로 차고, 배달형은 '건네주기'
   S.req = { day, list: [{ k, n, p, done }], } · S.reqN = 지금까지 완료한 수 */
const NPCS = [
  { i: "🧓", n: "우체국장 할머니" }, { i: "🐻", n: "가구점 곰 사장" }, { i: "🦊", n: "낚시 용품점 여우" },
  { i: "🐰", n: "간식 가게 토끼" }, { i: "🦉", n: "박물관 부엉이 관장" }, { i: "🐶", n: "동물병원 멍 선생님" }
];
const REQ_KINDS = {
  fish:    { t: n => `물고기를 ${n}마리 낚아 줄래? 오늘 저녁거리가 필요해`, lo: 3, hi: 5, s: 8, x: 4, ico: "🎣" },
  game:    { t: n => `미니게임 ${n}판만 같이 놀아 줄래?`, lo: 2, hi: 3, s: 10, x: 5, ico: "🎮" },
  feed:    { t: n => `우리 아이 밥을 ${n}번 챙겨 줘. 배고파 보여서`, lo: 2, hi: 3, s: 8, x: 4, ico: "🍚" },
  clean:   { t: n => `케이지 청소를 ${n}번 해 주면 좋겠어`, lo: 1, hi: 2, s: 12, x: 6, ico: "🧹" },
  pet:     { t: n => `아이를 ${n}번 쓰다듬어 줘. 요즘 기운이 없대`, lo: 5, hi: 8, s: 3, x: 2, ico: "🤍" },
  visit:   { t: n => `친구 집에 ${n}번 놀러 가서 안부 좀 전해 줘`, lo: 1, hi: 2, s: 15, x: 8, ico: "🏠" },
  water:   { t: n => `텃밭에 물을 ${n}번 줘. 해바라기가 목마르대`, lo: 1, hi: 3, s: 10, x: 5, ico: "💧" },
  dFish:   { t: n => `물고기 ${n}마리만 가져다줄 수 있어? 박물관에 전시하려고`, lo: 2, hi: 3, s: 18, x: 8, ico: "🐟", give: true },
  dFlower: { t: n => `🌼 해바라기 꽃 ${n}송이를 가져다줘. 우체국을 꾸미고 싶어`, lo: 1, hi: 2, s: 35, x: 12, ico: "🌼", give: true }
};
const REQ_MILES = [[10, "주민 의뢰 10번"], [30, "주민 의뢰 30번"]];
function seeded(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }
function ensureReq() {
  const td = dayKey();
  if (S.req?.day === td) return S.req;
  const r = seeded(td + uid), ks = Object.keys(REQ_KINDS), give = ks.filter(k => REQ_KINDS[k].give), prog = ks.filter(k => !REQ_KINDS[k].give);
  const pick = arr => arr.splice(Math.floor(r() * arr.length), 1)[0];
  const kinds = [pick(give), pick(prog), pick(prog)], npcs = [...NPCS];
  S.req = { day: td, list: kinds.map(k => { const K = REQ_KINDS[k], n = K.lo + Math.floor(r() * (K.hi - K.lo + 1)); return { k, n, p: 0, done: false, npc: NPCS.indexOf(pick(npcs)) }; }) };
  return S.req;
}
function reqProgress(k, n) {
  if (!S || !uid) return;
  const q = ensureReq(); let hit = false;
  for (const it of q.list) if (it.k === k && !it.done && !REQ_KINDS[it.k].give && it.p < it.n) { it.p = Math.min(it.n, it.p + n); hit = true; if (it.p >= it.n) toast(`🏘 ${NPCS[it.npc].n}의 부탁을 다 했어! 주민센터에서 보상 받자`); }
  if (hit) paintCityReqDot();
}
const reqHave = it => it.k === "dFlower" ? (S.flowers || 0) : it.k === "dFish" ? Object.values(fishBag()).reduce((a, b) => a + b, 0) : it.p;
const reqReady = it => !it.done && reqHave(it) >= it.n;
const REQ_COIN = 2;                                    // v45: 주민 의뢰 1개 = 🪙2
const reqReward = it => { const K = REQ_KINDS[it.k]; return { s: K.s * it.n + 10, x: K.x * it.n + 5, c: REQ_COIN }; };
function paintCityReqDot() { const d = document.querySelector(".bTownDot"); if (d && S) d.hidden = !ensureReq().list.some(reqReady); }
function openRequests() {
  if (!S) return;
  const q = ensureReq();
  const left = (() => { const d = new Date(); d.setHours(24, 0, 0, 0); const m = Math.round((d - Date.now()) / 60000); return `${Math.floor(m / 60)}시간 ${m % 60}분`; })();
  openModal("🏘 주민센터 · 오늘의 의뢰", `<p class="mnote">마을 주민들이 부탁을 남겼어! 들어주면 씨앗·🪙코인·경험치를 받아 · 새 의뢰까지 ${left}</p>
    <div class="rqList">${q.list.map((it, i) => { const K = REQ_KINDS[it.k], N = NPCS[it.npc], rw = reqReward(it), have = Math.min(it.n, reqHave(it));
      return `<div class="rqCard${it.done ? " done" : reqReady(it) ? " ready" : ""}"><div class="rqNpc">${N.i}</div><div class="rqMain">
        <b>${N.n}</b><p>“${K.t(it.n)}”</p>
        <div class="rqBar"><i style="width:${have / it.n * 100}%"></i></div>
        <small>${K.ico} ${K.give ? `가진 것 ${reqHave(it)} / 필요 ${it.n}` : `${have} / ${it.n}`} · 보상 🌻${rw.s} · 🪙${rw.c} · XP ${rw.x}</small></div>
        ${it.done ? `<button class="ghost" disabled>✅ 고마워!</button>` : reqReady(it) ? `<button class="go" data-rq="${i}">${K.give ? "📦 건네주기" : "🎁 보상 받기"}</button>` : `<button class="ghost" disabled>${K.give ? "모으는 중" : "하는 중"}</button>`}</div>`; }).join("")}</div>
    <p class="rqTotal">지금까지 들어준 부탁 <b>${S.reqN || 0}</b>번 ${REQ_MILES.map(([n, a]) => (S.reqN || 0) >= n ? `· 🏅 ${n}번 달성` : `· 🏅 ${n}번이면 업적`).join(" ")}</p>`);
  $("mBody").querySelectorAll("[data-rq]").forEach(b => b.onclick = () => doRequest(+b.dataset.rq));
}
function doRequest(i) {
  const q = ensureReq(), it = q.list[i]; if (!it || !reqReady(it)) return;
  if (it.k === "dFlower") S.flowers -= it.n;
  if (it.k === "dFish") {                   // 많이 가진 물고기부터 (전설 물고기는 마지막에)
    const bag = fishBag(); let need = it.n;
    const order = Object.keys(bag).filter(k => bag[k] > 0).sort((a, b) => (["koi", "sturgeon", "goldsmelt"].includes(a) - ["koi", "sturgeon", "goldsmelt"].includes(b)) || bag[b] - bag[a]);
    for (const k of order) { const t = Math.min(need, bag[k]); bag[k] -= t; need -= t; if (!need) break; }
  }
  const rw = reqReward(it), N = NPCS[it.npc];
  it.done = true; S.reqN = (S.reqN || 0) + 1;
  addSeeds(rw.s, "request"); addCoins(rw.c, "request"); gain(rw.x); tut("req");
  let extra = ""; for (const [n, a] of REQ_MILES) if (S.reqN === n) extra += giveBadge(a);
  addLog(`🏘 ${N.n}의 부탁을 들어줬어 🌻+${rw.s} 🪙+${rw.c} XP+${rw.x}`);
  toast(`${N.i} “고마워!” 🌻+${rw.s} · 🪙+${rw.c} · XP+${rw.x}`);
  save(true); render(); openRequests(); paintCityReqDot();
  if (extra) setTimeout(() => toast(`🏅 업적: 주민 의뢰 ${S.reqN}번!`), 1500);
}

/* ---------- 🤝 채널 협동 목표 (주간) ----------
   coop/{주}_{채널} = { k, goal, n } · coop/{id}/m/{uid} = { n, owner } · coop/{id}/got/{uid} = 받음 기록
   한 주마다 종류가 바뀜 · 내가 5번 이상 보탠 상태에서 채널 목표를 채우면 보상 */
const COOP_KINDS = [
  { k: "fish",  n: "물고기 낚기",   i: "🎣", goal: 100 },
  { k: "game",  n: "미니게임 하기", i: "🎮", goal: 150 },
  { k: "water", n: "텃밭 물 주기",  i: "💧", goal: 60 },
  { k: "feed",  n: "밥 주기",       i: "🍚", goal: 200 }
];
const COOP_MIN = 5, COOP_RW = { seeds: 150, badges: 1 };
const coopWeek = () => COOP_KINDS[Math.floor((new Date(weekKey().replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")).getTime() / 6048e5)) % COOP_KINDS.length];
const coopCh = () => S?.ch || S?.lastCh || 0;           // 집에 있을 땐 마지막으로 있던 채널
const coopId = () => coopCh() ? `${weekKey()}_${coopCh()}` : "";
let coopDoc = null, coopMine = 0, coopGot = false, coopPend = 0, coopUnsub = null, coopMUnsub = null, coopCur = "", coopFlushT = 0;
function coopAdd(k, n) {
  const K = coopWeek(); if (k !== K.k || !coopCh()) return;
  coopPend += n; coopMine += n;
  clearTimeout(coopFlushT); coopFlushT = setTimeout(coopFlush, 8000);
  paintCoop();
}
async function coopFlush() {
  const id = coopId(), K = coopWeek(); if (!coopPend || !id || !uid) return;
  const add = Math.min(50, coopPend); coopPend -= add;
  try {
    const b = writeBatch(db);
    b.set(doc(db, "coop", id), { k: K.k, goal: K.goal, n: increment(add) }, { merge: true });
    b.set(doc(db, "coop", id, "m", uid), { n: increment(add), owner: String(S.owner || "").slice(0, 10) }, { merge: true });
    await b.commit();
  } catch (e) { console.error(e); coopPend += add; }
  if (coopPend) coopFlushT = setTimeout(coopFlush, 3000);
}
function listenCoop() {
  const id = coopId(); if (!id || id === coopCur || !uid) return;
  coopCur = id; coopUnsub?.(); coopMUnsub?.(); coopDoc = null; coopMine = 0; coopGot = false;
  coopUnsub = onSnapshot(doc(db, "coop", id), s => { coopDoc = s.exists() ? s.data() : null; paintCoop(); }, e => console.error(e));
  coopMUnsub = onSnapshot(doc(db, "coop", id, "m", uid), s => { coopMine = Math.max(coopMine, (s.exists() ? s.data().n : 0) + coopPend); paintCoop(); }, e => console.error(e));
  getDoc(doc(db, "coop", id, "got", uid)).then(s => { coopGot = s.exists() || S.coopGot === id; paintCoop(); }).catch(() => { });
}
setInterval(() => { if (coopCh()) listenCoop(); }, 15000);
const coopState = () => { const K = coopWeek(), n = Math.min(K.goal, (coopDoc?.n || 0) + coopPend); return { K, n, done: n >= K.goal, mine: coopMine }; };
function coopHTML(big) {
  if (!coopCh()) return big ? `<p class="mnote">📍 광장·도시에 한 번 들어가면 채널이 정해져서 같이 할 수 있어</p>` : "";
  const { K, n, done, mine } = coopState(), canGet = done && mine >= COOP_MIN && !coopGot && S.coopGot !== coopId();
  return `<div class="coopBox${done ? " done" : ""}"><div class="coopHd">🤝 <b>${coopCh()}채널 이번 주 목표</b> · ${K.i} ${K.n} <b>${K.goal}</b>번 <small>${weekLeft()}</small></div>
    <div class="coopBar"><i style="width:${n / K.goal * 100}%"></i><span>${n} / ${K.goal}</span></div>
    <small class="coopMe">내가 보탠 것 <b>${mine}</b>번${mine < COOP_MIN ? ` · ${COOP_MIN}번 이상 보태야 보상` : " ✅"} · 달성하면 🌻${COOP_RW.seeds} + 🏅${COOP_RW.badges}</small>
    ${canGet ? `<button class="go coopGet" data-coopget>🎁 협동 보상 받기</button>` : coopGot || S.coopGot === coopId() ? `<small class="coopMe">✅ 이번 주 보상 받았어!</small>` : ""}</div>`;
}
function paintCoop() {
  document.querySelectorAll("[data-coopbox]").forEach(el => { el.innerHTML = coopHTML(el.dataset.coopbox === "big"); });
  document.querySelectorAll("[data-coopget]").forEach(b => b.onclick = claimCoop);
}
async function claimCoop() {
  const id = coopId(); if (!id || coopGot) return;
  await coopFlush();
  try {
    await setDoc(doc(db, "coop", id, "got", uid), { t: Date.now() });
    coopGot = true; S.coopGot = id; applyGift(COOP_RW, "event");
    addLog(`🤝 ${coopCh()}채널 협동 목표 달성! 🌻+${COOP_RW.seeds} 🏅+${COOP_RW.badges}`); toast(`🤝 협동 목표 달성! 🌻+${COOP_RW.seeds} · 🏅+${COOP_RW.badges}`);
    save(true); render();
  } catch (e) { console.error(e); toast(e.code === "permission-denied" ? "아직 조건이 안 됐거나 이미 받았어" : "받기 실패… 잠시 후 다시"); }
  paintCoop();
}

/* ---------- 🎨 꾸미기 콘테스트 ----------
   contest/{id} = { title, theme, start, end, on, t } (운영자) · e/{uid} = 내 방 그대로 (참가) · v/{uid} = { to } (투표 1표, 바꿀 수 있음)
   기간 안에 참가 + 투표 · 끝나면 결과 (표 많은 순) · 참가하면 🌻30 */
const CT_JOIN = 30, CT_PRIZE = [{ seeds: 500, badges: 3 }, { seeds: 300, badges: 2 }, { seeds: 200, badges: 1 }];
let contests = [], ctUnsub = null;
const ctActive = c => c.on !== false && c.start <= Date.now() && Date.now() <= c.end;
const ctRecent = c => c.on !== false && c.end < Date.now() && Date.now() - c.end < 7 * 864e5;
function listenContests() {
  if (ctUnsub || !uid) return;
  ctUnsub = onSnapshot(query(collection(db, "contest"), where("on", "==", true)), q => {
    contests = q.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.start - a.start);
    if ($("evBox")) paintEvents();
  }, e => console.error(e));
}
const roomSnap = () => ({ owner: String(S.owner || "").slice(0, 10), name: String(S.name || "").slice(0, 10), breed: S.breed, acc: S.acc || {}, deco: S.deco || [], pos: S.pos || {}, wall: S.wall || null, floor: S.floor || null, cage: S.cage || 1, light: S.light !== false, exp: S.exp || 0, clean: 100, t: Date.now() });
function contestCards() {
  const list = contests.filter(c => ctActive(c) || ctRecent(c));
  return list.map(c => `<div class="evCard ctCard${ctActive(c) ? " live" : ""}"><div class="evIco">🎨</div><div class="evMain">
      <b>${esc(c.title)} <small class="evTag">콘테스트</small></b><small>${evFmt(c.start)} ~ ${evFmt(c.end)}${ctActive(c) ? ` · <em>${evLeft(c)}</em>` : " · 끝남 · 결과 발표!"}</small>
      <p>주제: <b>${esc(c.theme || "자유")}</b><br>${ctActive(c) ? `내 방 그대로 참가하고, 마음에 드는 방에 💗 한 표! (참가하면 🌻${CT_JOIN})` : "투표가 끝났어! 순위를 확인해 봐"}</p>
      <div class="evAct"><button class="go" data-ct="${esc(c.id)}">${ctActive(c) ? "🎨 콘테스트 보러가기" : "🏆 결과 보기"}</button></div></div></div>`).join("");
}
async function openContest(id) {
  const c = contests.find(x => x.id === id); if (!c || !S) return;
  openModal(`🎨 ${c.title}`, `<p class="mnote">불러오는 중…</p>`);
  let es = [], vs = [];
  try {
    [es, vs] = await Promise.all([getDocs(collection(db, "contest", id, "e")), getDocs(collection(db, "contest", id, "v"))]).then(([a, b]) => [a.docs.map(d => ({ id: d.id, ...d.data() })), b.docs.map(d => ({ id: d.id, ...d.data() }))]);
  } catch (e) { console.error(e); $("mBody").innerHTML = `<p class="mnote">못 불러왔어… 잠시 후 다시 해줘</p>`; return; }
  es = es.filter(e => !isBlocked(e.id));
  const votes = {}; vs.forEach(v => votes[v.to] = (votes[v.to] || 0) + 1);
  const myVote = vs.find(v => v.id === uid)?.to, mine = es.find(e => e.id === uid), live = ctActive(c);
  const ranked = [...es].sort((a, b) => (votes[b.id] || 0) - (votes[a.id] || 0) || a.t - b.t);
  const show = live ? [...es].sort(() => Math.random() - .5) : ranked;
  const medal = i => ["🥇", "🥈", "🥉"][i] || "";
  $("mBody").innerHTML = `<p class="mnote">주제: <b>${esc(c.theme || "자유")}</b> · ${live ? `${evFmt(c.end)}까지 · 참가 ${es.length}명` : `끝남 · 참가 ${es.length}명 · 총 ${vs.length}표`}</p>
    ${live ? `<div class="ctMe">${mine ? `<span>✅ 참가했어! 방을 바꿨으면 다시 내도 돼</span><button class="ghost" id="ctJoin">🔄 지금 방으로 다시 내기</button>` : `<span>지금 내 방 그대로 참가해! 🌻${CT_JOIN}</span><button class="go" id="ctJoin">🎨 내 방으로 참가</button>`}</div>` : ""}
    <div class="ctGrid">${show.map(e => { const i = ranked.indexOf(e), me = e.id === uid;
      return `<div class="ctItem${myVote === e.id ? " voted" : ""}"><div class="ctRoom visitScene">${sceneHTML({ ...e, sleeping: false, seen: 0 })}</div>
        <div class="ctInfo"><b>${!live && i < 3 ? medal(i) + " " : ""}${esc(e.owner)}네 ${esc(e.name)}</b>
        ${live ? (me ? `<small>내 방</small>` : `<button class="${myVote === e.id ? "go" : "ghost"}" data-vote="${esc(e.id)}">${myVote === e.id ? "💗 내 한 표" : "🤍 투표"}</button>`) : `<small>💗 ${votes[e.id] || 0}표</small>`}</div></div>`; }).join("") || `<p class="mnote">아직 참가한 방이 없어. 첫 번째로 참가해 봐!</p>`}</div>
    ${live ? `<p class="mnote">한 사람당 1표 · 다른 방을 누르면 표가 옮겨가 · 순위는 끝나고 공개!</p>` : ""}
    ${isDev() && !live ? `<div class="mrow"><button class="go" id="ctPrize">🎁 1~3등에게 선물 보내기</button></div>` : ""}`;
  document.querySelectorAll(".ctRoom").forEach(r => fitScene(r));
  if ($("ctJoin")) $("ctJoin").onclick = async () => {
    $("ctJoin").disabled = true;
    try {
      await setDoc(doc(db, "contest", id, "e", uid), roomSnap());
      if (!(S.ctJoined || []).includes(id)) { S.ctJoined = [...(S.ctJoined || []), id].slice(-20); addSeeds(CT_JOIN, "event"); toast(`🎨 참가 완료! 🌻+${CT_JOIN}`); addLog(`🎨 ${c.title} 참가! 🌻+${CT_JOIN}`); save(true); render(); }
      else toast("🔄 지금 방으로 바꿨어!");
    } catch (e) { console.error(e); toast("참가 실패… 콘테스트 기간인지 확인해줘"); }
    openContest(id);
  };
  $("mBody").querySelectorAll("[data-vote]").forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await setDoc(doc(db, "contest", id, "v", uid), { to: b.dataset.vote, t: Date.now() }); toast("💗 투표했어!"); }
    catch (e) { console.error(e); toast("투표 실패… 잠시 후 다시"); }
    openContest(id);
  });
  if ($("ctPrize")) $("ctPrize").onclick = async () => {
    const top = ranked.slice(0, 3).filter(e => votes[e.id]);
    if (!top.length) { toast("표를 받은 방이 없어"); return; }
    if (!confirm(top.map((e, i) => `${medal(i)} ${e.owner}네 (${votes[e.id]}표)`).join("\n") + "\n\n선물함으로 보낼까?")) return;
    try {
      for (const [i, e] of top.entries()) { await addDoc(collection(db, "hamsters", e.id, "mail"), { from: OP_NAME, msg: `🎨 ${c.title} ${i + 1}등 축하해! ${medal(i)}\n예쁜 방 보여줘서 고마워`.slice(0, 200), items: CT_PRIZE[i], t: Date.now(), claimed: false });
        logGift("contest", [{ id: e.id, owner: e.owner || "", name: e.name || "" }], `🎨 ${c.title} ${i + 1}등`, CT_PRIZE[i]); }
      toast("🎁 1~3등에게 선물 보냈어!");
    } catch (er) { console.error(er); toast("보내기 실패… 규칙 확인"); }
  };
}
async function openContestAdmin() {
  if (!isDev()) return;
  let all = []; try { all = (await getDocs(collection(db, "contest"))).docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.start - a.start); } catch (e) { console.error(e); }
  const dt = t => new Date(t - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  openModal("🎨 콘테스트 관리", `<section class="evForm"><h4>➕ 새 콘테스트</h4>
      <label>제목<input id="ctTitle" maxlength="30" placeholder="겨울 방 꾸미기 콘테스트"></label>
      <label>주제<input id="ctTheme" maxlength="40" placeholder="따뜻한 겨울 방"></label>
      <div class="evDates"><label>시작<input type="datetime-local" id="ctStart" value="${dt(Date.now())}"></label><label>끝 (투표 마감)<input type="datetime-local" id="ctEnd" value="${dt(Date.now() + 5 * 864e5)}"></label></div>
      <p class="mnote">기간 동안 참가·투표 같이 · 끝나면 순위 공개 → 결과 화면에서 1~3등 선물 보내기 (🌻500·🏅3 / 🌻300·🏅2 / 🌻200·🏅1)</p>
      <div class="mrow"><button class="go" id="ctSave">🎨 열기</button></div></section>
    <section><h4>📋 콘테스트 목록</h4>${all.length ? `<ul class="evAdm">${all.map(x => `<li><span>🎨 <b>${esc(x.title)}</b><small>${evFmt(x.start)} ~ ${evFmt(x.end)} · ${x.on === false ? "⏸ 내림" : ctActive(x) ? "🟢 진행 중" : x.end < Date.now() ? "끝남" : "예정"}</small></span>
      <span class="evAdmBtns"><button data-cto="${x.id}">👀</button><button data-ctf="${x.id}">${x.on === false ? "▶️" : "⏸"}</button><button data-ctr="${x.id}">🗑</button></span></li>`).join("")}</ul>` : `<p class="mnote">아직 없어</p>`}</section>`);
  $("ctSave").onclick = async () => {
    const title = $("ctTitle").value.trim(), start = new Date($("ctStart").value).getTime(), end = new Date($("ctEnd").value).getTime();
    if (!title) { toast("제목을 적어줘"); return; }
    if (!(end > start)) { toast("끝이 시작보다 뒤여야 해"); return; }
    try { await addDoc(collection(db, "contest"), { title: title.slice(0, 30), theme: $("ctTheme").value.trim().slice(0, 40), start, end, on: true, t: Date.now() }); toast("🎨 콘테스트 열었어!"); openContestAdmin(); }
    catch (e) { console.error(e); toast("실패… Firestore 규칙 게시 확인"); }
  };
  const box = $("mBody");
  box.querySelectorAll("[data-cto]").forEach(b => b.onclick = () => { if (!contests.some(c => c.id === b.dataset.cto)) contests.push(all.find(c => c.id === b.dataset.cto)); openContest(b.dataset.cto); });
  box.querySelectorAll("[data-ctf]").forEach(b => b.onclick = async () => { const x = all.find(y => y.id === b.dataset.ctf); try { await updateDoc(doc(db, "contest", x.id), { on: x.on === false }); openContestAdmin(); } catch (e) { console.error(e); toast("실패"); } });
  box.querySelectorAll("[data-ctr]").forEach(b => b.onclick = async () => { if (!confirm("이 콘테스트를 지울까? (참가한 방 기록은 남아)")) return; try { await deleteDoc(doc(db, "contest", b.dataset.ctr)); openContestAdmin(); } catch (e) { console.error(e); toast("실패"); } });
}
$("gardenBtn")?.addEventListener("click", () => S && openGarden());

function fitTallSigns() { document.querySelectorAll(".cB.tall").forEach(b => { const v = b.querySelector("svg"); if (v) b.style.setProperty("--svgH", v.getBoundingClientRect().height + "px"); }); }
addEventListener("resize", () => { if (typeof cityOn !== "undefined" && cityOn) fitTallSigns(); });


/* v57-23 🔎 운영자: 이 아이 주인이 누구인지 (로그인 이메일 · UID) */
async function devWho(id) {
  if (!isDev() || !id) return;
  let d = null; try { const g = await getDoc(doc(db, "hamsters", id)); d = g.exists() ? g.data() : null; } catch (e) { console.error(e); }
  const L = d ? lvl(d.exp || 0).l : 0;
  openModal("🔎 누구인지 보기", `<div class="whoBox">${d ? `<p><b>${esc(d.owner || "?")}네 ${esc(d.name || "")}</b> · Lv.${L}${d.pet2 ? " · 둘째 " + esc(d.pet2.name || "") : ""}</p>
    <p>🙋 ${d.who ? `<b>${esc(d.who.nm)}</b> · ${esc(d.who.bd)} (만 ${ageOf(d.who.bd)}세)` : `<span class="mnote">실명 아직 안 적음</span>`}</p>
    <p>📧 ${d.mail ? `<b>${esc(d.mail)}</b>` : `<span class="mnote">아직 기록 없음 (v57-23 이후 접속하면 남아요)</span>`}</p>
    <p>🐣 입양 ${d.born ? new Date(d.born).toLocaleDateString("ko-KR") : "-"} · 마지막 접속 ${d.last ? new Date(d.last).toLocaleString("ko-KR") : "-"}</p>`
    : `<p class="mnote">이 계정 데이터가 없어요 (탈퇴했거나 지워짐)</p>`}
    <p class="mnote">UID <code>${esc(id)}</code> <button class="linkBtn" id="whoCopy">복사</button><br>Firebase 콘솔 → Authentication 에서 UID로 검색하면 구글 계정을 확인할 수 있어요</p></div>`);
  $("whoCopy").onclick = () => { try { navigator.clipboard.writeText(id); toast("📋 UID 복사했어"); } catch (e) { } };
}
document.addEventListener("click", e => { const b = e.target.closest("[data-who]"); if (!b) return; e.preventDefault(); e.stopPropagation(); devWho(b.dataset.who); }, true);


/* v57-24 🙋 자기소개 카드 (실명 · 생년월일) — 운영자만 봄 · 친구들한테는 별명만
   S.who = { nm, bd: "YYYY-MM-DD", t } · 한 번 적으면 바꾸려면 문의 (규칙에서도 못 바꾸게)
   생일(월·일)이 되면 1년에 한 번 🎂 선물 (S.bdGot = 연도) */
const WHO_GIFT = 30, BDAY_GIFT = 100, BDAY_COIN = 30;
const whoNameOk = v => /^[가-힣]{2,5}$/.test(v) || /^[A-Za-z][A-Za-z ]{1,19}$/.test(v);
const ageOf = bd => { const [y, m, d] = bd.split("-").map(Number), n = new Date(); return n.getFullYear() - y - ((n.getMonth() + 1 < m || (n.getMonth() + 1 === m && n.getDate() < d)) ? 1 : 0); };
function openWhoCard() {
  if (!S || S.who || $("whoGate")) return;
  const el = document.createElement("div"); el.className = "agreeGate whoGate"; el.id = "whoGate";
  const mx = new Date().toISOString().slice(0, 10);
  el.innerHTML = `<div class="agBox whoCard"><div class="whoArt">${sprA(S.breed, false, S.acc)}</div>
    <h2>${esc(S.name)}가 주인님을 알고 싶대요!</h2>
    <p>딱 한 번만 알려주면 돼요 · <b>🔒 운영자만 보고</b>, 친구들한테는 지금처럼 <b>${esc(S.owner || "별명")}네</b>로만 보여요</p>
    <label class="whoF">실명<input id="whoNm" maxlength="20" placeholder="예) 김햄찌" autocomplete="name"></label>
    <div class="whoF"><span>생년월일</span><div class="whoBd">
      <select id="whoY" aria-label="태어난 해"><option value="">년</option>${Array.from({ length: new Date().getFullYear() - 1929 }, (_, i) => new Date().getFullYear() - i).map(y => `<option>${y}</option>`).join("")}</select>
      <select id="whoM" aria-label="태어난 달"><option value="">월</option>${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join("")}</select>
      <select id="whoD" aria-label="태어난 날"><option value="">일</option>${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1}일</option>`).join("")}</select>
    </div></div>
    <p class="whoPerk">🎁 지금 알려주면 🌻 +${WHO_GIFT} · 🎂 생일날엔 ${esc(S.name)}가 깜짝 선물을 준비해요</p>
    <p class="whoErr" id="whoErr" hidden></p>
    <button class="go big" id="whoGo">알려주기</button>
    <p class="agNote">만 14세 확인 · 생일 선물 · 규칙을 어긴 사람 확인에만 써요. 한 번 적으면 바꾸려면 🙋 문의해 주세요.</p></div>`;
  document.body.appendChild(el);
  const err = t => { $("whoErr").textContent = t; $("whoErr").hidden = false; };
  $("whoGo").onclick = async () => {
    const y = $("whoY").value, m = $("whoM").value, d = $("whoD").value;
    const nm = $("whoNm").value.trim().replace(/\s+/g, " "), bd = y && m && d ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
    if (bd && new Date(+y, +m - 1, +d).getDate() !== +d) return err("없는 날짜예요 · 다시 골라줘");
    if (!whoNameOk(nm)) return err("이름을 한글 2~5글자(또는 영문)로 적어줘");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bd) || bd > mx || bd < "1920-01-01") return err("생년월일을 골라줘");
    if (ageOf(bd) < 14) {
      el.querySelector(".whoCard").innerHTML = `<h2>🐹 조금만 더 크면 만나요!</h2><p>햄찌 키우기는 <b>만 14세 이상</b>만 이용할 수 있어요. 잘못 골랐다면 처음으로 돌아가서 다시 적어 주세요.</p><div class="mrow"><button class="go" id="whoBack">처음으로</button></div>`;
      $("whoBack").onclick = async () => { try { await signOut(auth); } catch (e) { } location.reload(); };
      return;
    }
    S.who = { nm, bd, t: Date.now() }; addSeeds(WHO_GIFT, "gift"); addLog(`🙋 ${S.name}한테 자기소개 완료! 🌻+${WHO_GIFT}`);
    save(true); el.remove(); toast(`💛 반가워요! 🌻 +${WHO_GIFT}`); render(); setTimeout(bdayCheck, 1200);
  };
}
function bdayCheck() {
  if (!S?.who?.bd) return; const n = new Date(), md = `${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  if (S.who.bd.slice(5) !== md || S.bdGot === n.getFullYear()) return;
  if (!$("modal").hidden) { setTimeout(bdayCheck, 5000); return; }
  S.bdGot = n.getFullYear(); addSeeds(BDAY_GIFT, "gift"); addCoins(BDAY_COIN, "gift"); addLog(`🎂 생일 축하해요! ${S.name}의 선물 🌻+${BDAY_GIFT} 🪙+${BDAY_COIN}`); save(true);
  openModal("🎂 생일 축하해요!", `<div class="babyHi"><div class="babyArt">${sprA(S.breed, false, S.acc)}</div><p class="mnote"><b>${esc(S.name)}</b>가 주인님 생일이라고 선물을 숨겨뒀어요! 🎉</p><p class="mnote">🌻 +${BDAY_GIFT} · 🪙 +${BDAY_COIN}</p><div class="mrow"><button class="go" id="bdOk">고마워 💛</button></div></div>`);
  $("bdOk").onclick = closeModal;
}


/* v57-26 🚩 수상한 계정 찾기 (운영자 대시보드) — 기준은 넉넉하게: 정상 플레이로는 거의 안 걸리는 값 */
const SUS_FROM = Date.parse("2026-12-18T00:00:00+09:00");   // 이 날 이후 온 둘째만 검사 (예전 둘째는 표시가 없어서)
const SUS_XP_DAY = 3000, SUS_SEED_DAY = 20000, SUS_COIN_DAY = 5000;
function susOf(d) {
  if (!d) return []; const r = [], days = Math.max(1, (Date.now() - (d.born || Date.now())) / 864e5);
  if (d.family?.kids?.length && !famKidsOf(d).length) r.push("조건 없는 아기");
  if ((d.family?.kids?.length || 0) > KID_MAX) r.push("아기 수 초과");
  if ((d.exp || 0) / days > SUS_XP_DAY) r.push(`경험치 하루 ${Math.round((d.exp || 0) / days)}`);
  if ((d.seeds || 0) / days > SUS_SEED_DAY) r.push(`씨앗 하루 ${Math.round((d.seeds || 0) / days)}`);
  if ((d.coins || 0) / days > SUS_COIN_DAY) r.push(`코인 하루 ${Math.round((d.coins || 0) / days)}`);
  if (d.pet2 && lvl(d.exp || 0).l < ADOPT2_LV && (d.pet2.born || 0) > SUS_FROM && !d.pet2.tk) r.push("입양권 없이 온 둘째");
  return r;
}


/* v57-27 📱 폰 한 화면 · 직접 그린 픽셀 아이콘 (폰 화면에서만 · 데스크톱은 그대로) */
const PX_ICONS = {"trophy":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M2 1h12v1h-12zM0 2h3v1h-3zM13 2h3v1h-3zM0 3h1v1h-1zM2 3h1v1h-1zM13 3h1v1h-1zM15 3h1v1h-1zM0 4h1v1h-1zM2 4h1v1h-1zM13 4h1v1h-1zM15 4h1v1h-1zM1 5h2v1h-2zM13 5h2v1h-2zM3 6h1v1h-1zM12 6h1v1h-1zM4 7h1v1h-1zM11 7h1v1h-1zM5 8h2v1h-2zM9 8h2v1h-2zM6 9h1v1h-1zM9 9h1v1h-1zM6 10h1v1h-1zM9 10h1v1h-1zM4 11h8v1h-8zM4 12h1v1h-1zM11 12h1v1h-1zM4 13h8v1h-8z\"/><path fill=\"#ffc93c\" d=\"M3 2h1v1h-1zM5 2h8v1h-8zM1 3h1v1h-1zM3 3h1v1h-1zM5 3h8v1h-8zM14 3h1v1h-1zM1 4h1v1h-1zM3 4h1v1h-1zM5 4h8v1h-8zM14 4h1v1h-1zM3 5h10v1h-10zM4 6h8v1h-8zM5 7h6v1h-6zM7 8h2v1h-2z\"/><path fill=\"#fff3b0\" d=\"M4 2h1v1h-1zM4 3h1v1h-1zM4 4h1v1h-1z\"/><path fill=\"#e09a12\" d=\"M7 9h2v1h-2zM7 10h2v1h-2z\"/><path fill=\"#a5704a\" d=\"M5 12h6v1h-6z\"/></svg>","sprout":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M2 1h3v1h-3zM10 1h3v1h-3zM1 2h1v1h-1zM5 2h1v1h-1zM9 2h1v1h-1zM13 2h1v1h-1zM0 3h1v1h-1zM6 3h1v1h-1zM8 3h1v1h-1zM14 3h1v1h-1zM0 4h1v1h-1zM7 4h1v1h-1zM14 4h1v1h-1zM1 5h1v1h-1zM7 5h1v1h-1zM13 5h1v1h-1zM2 6h4v1h-4zM7 6h1v1h-1zM9 6h4v1h-4zM6 7h1v1h-1zM8 7h1v1h-1zM2 8h5v1h-5zM8 8h5v1h-5zM1 9h1v1h-1zM13 9h1v1h-1zM1 10h1v1h-1zM13 10h1v1h-1zM2 11h1v1h-1zM12 11h1v1h-1zM2 12h1v1h-1zM12 12h1v1h-1zM3 13h9v1h-9z\"/><path fill=\"#7cc65a\" d=\"M2 2h3v1h-3zM10 2h3v1h-3zM1 3h1v1h-1zM3 3h3v1h-3zM9 3h3v1h-3zM13 3h1v1h-1zM1 4h6v1h-6zM8 4h6v1h-6zM2 5h5v1h-5zM8 5h5v1h-5zM6 6h1v1h-1zM8 6h1v1h-1zM7 7h1v1h-1zM7 8h1v1h-1z\"/><path fill=\"#b6e39a\" d=\"M2 3h1v1h-1zM12 3h1v1h-1z\"/><path fill=\"#d9845a\" d=\"M2 9h11v1h-11zM2 10h1v1h-1zM4 10h9v1h-9zM3 11h9v1h-9zM3 12h9v1h-9z\"/><path fill=\"#f2b08a\" d=\"M3 10h1v1h-1z\"/></svg>","pot":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M4 2h2v1h-2zM9 2h2v1h-2zM3 3h1v1h-1zM6 3h1v1h-1zM8 3h1v1h-1zM11 3h1v1h-1zM2 4h1v1h-1zM7 4h1v1h-1zM12 4h1v1h-1zM2 5h1v1h-1zM7 5h1v1h-1zM12 5h1v1h-1zM3 6h2v1h-2zM10 6h2v1h-2zM5 7h1v1h-1zM9 7h1v1h-1zM2 8h11v1h-11zM1 9h1v1h-1zM13 9h1v1h-1zM1 10h1v1h-1zM13 10h1v1h-1zM2 11h1v1h-1zM12 11h1v1h-1zM2 12h1v1h-1zM12 12h1v1h-1zM3 13h9v1h-9z\"/><path fill=\"#7cc65a\" d=\"M4 3h2v1h-2zM9 3h2v1h-2zM3 4h1v1h-1zM5 4h2v1h-2zM8 4h2v1h-2zM11 4h1v1h-1zM3 5h4v1h-4zM8 5h4v1h-4zM5 6h5v1h-5zM6 7h3v1h-3z\"/><path fill=\"#b6e39a\" d=\"M4 4h1v1h-1zM10 4h1v1h-1z\"/><path fill=\"#f7a8bd\" d=\"M2 9h11v1h-11zM2 10h1v1h-1zM4 10h9v1h-9zM3 11h9v1h-9zM3 12h9v1h-9z\"/><path fill=\"#ffd3e2\" d=\"M3 10h1v1h-1z\"/></svg>","feed":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M6 2h4v1h-4zM4 3h2v1h-2zM10 3h2v1h-2zM3 4h1v1h-1zM12 4h1v1h-1zM2 5h1v1h-1zM13 5h1v1h-1zM1 6h14v1h-14zM1 7h1v1h-1zM14 7h1v1h-1zM1 8h1v1h-1zM14 8h1v1h-1zM1 9h1v1h-1zM14 9h1v1h-1zM2 10h1v1h-1zM13 10h1v1h-1zM2 11h1v1h-1zM13 11h1v1h-1zM3 12h1v1h-1zM12 12h1v1h-1zM4 13h8v1h-8z\"/><path fill=\"#6b4a2e\" d=\"M6 3h1v1h-1zM8 3h1v1h-1zM4 4h1v1h-1zM6 4h1v1h-1zM8 4h1v1h-1zM10 4h1v1h-1zM3 5h1v1h-1zM5 5h1v1h-1zM7 5h1v1h-1zM9 5h1v1h-1zM11 5h1v1h-1z\"/><path fill=\"#efe0bf\" d=\"M7 3h1v1h-1zM9 3h1v1h-1zM5 4h1v1h-1zM7 4h1v1h-1zM9 4h1v1h-1zM11 4h1v1h-1zM4 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM10 5h1v1h-1zM12 5h1v1h-1z\"/><path fill=\"#ffd9cf\" d=\"M2 7h12v1h-12z\"/><path fill=\"#ff8f7a\" d=\"M2 8h12v1h-12zM2 9h12v1h-12zM3 10h10v1h-10zM4 11h8v1h-8z\"/><path fill=\"#e0664f\" d=\"M3 11h1v1h-1zM12 11h1v1h-1zM4 12h8v1h-8z\"/></svg>","clean":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M12 1h2v1h-2zM11 2h1v1h-1zM13 2h1v1h-1zM10 3h1v1h-1zM12 3h1v1h-1zM9 4h1v1h-1zM11 4h1v1h-1zM8 5h1v1h-1zM10 5h1v1h-1zM7 6h1v1h-1zM9 6h1v1h-1zM4 7h3v1h-3zM8 7h1v1h-1zM3 8h1v1h-1zM6 8h2v1h-2zM2 9h1v1h-1zM7 9h1v1h-1zM1 10h1v1h-1zM7 10h1v1h-1zM0 11h1v1h-1zM6 11h1v1h-1zM0 12h1v1h-1zM5 12h1v1h-1zM1 13h4v1h-4z\"/><path fill=\"#c98a5a\" d=\"M12 2h1v1h-1zM11 3h1v1h-1zM10 4h1v1h-1zM9 5h1v1h-1zM8 6h1v1h-1z\"/><path fill=\"#ff8f7a\" d=\"M7 7h1v1h-1z\"/><path fill=\"#ffcf5a\" d=\"M4 8h2v1h-2zM3 9h1v1h-1zM5 9h2v1h-2zM2 10h2v1h-2zM5 10h2v1h-2zM1 11h3v1h-3zM5 11h1v1h-1zM1 12h1v1h-1zM3 12h2v1h-2z\"/><path fill=\"#fff0b8\" d=\"M4 9h1v1h-1zM4 10h1v1h-1zM4 11h1v1h-1zM2 12h1v1h-1z\"/><path fill=\"#7fc3f1\" d=\"M12 9h1v1h-1zM11 10h3v1h-3zM12 11h1v1h-1z\"/></svg>","pet":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M2 2h4v1h-4zM9 2h4v1h-4zM1 3h1v1h-1zM6 3h1v1h-1zM8 3h1v1h-1zM13 3h1v1h-1zM0 4h1v1h-1zM7 4h1v1h-1zM14 4h1v1h-1zM0 5h1v1h-1zM14 5h1v1h-1zM0 6h1v1h-1zM14 6h1v1h-1zM0 7h1v1h-1zM14 7h1v1h-1zM1 8h1v1h-1zM13 8h1v1h-1zM2 9h1v1h-1zM12 9h1v1h-1zM3 10h1v1h-1zM11 10h1v1h-1zM4 11h1v1h-1zM10 11h1v1h-1zM5 12h1v1h-1zM9 12h1v1h-1zM6 13h3v1h-3z\"/><path fill=\"#ff8fb0\" d=\"M2 3h4v1h-4zM9 3h4v1h-4zM1 4h1v1h-1zM4 4h3v1h-3zM8 4h6v1h-6zM1 5h1v1h-1zM3 5h11v1h-11zM1 6h13v1h-13zM1 7h12v1h-12zM2 8h10v1h-10zM3 9h8v1h-8zM4 10h6v1h-6zM5 11h4v1h-4zM6 12h2v1h-2z\"/><path fill=\"#ffffff\" d=\"M2 4h2v1h-2zM2 5h1v1h-1z\"/><path fill=\"#e5638f\" d=\"M13 7h1v1h-1zM12 8h1v1h-1zM11 9h1v1h-1zM10 10h1v1h-1zM9 11h1v1h-1zM8 12h1v1h-1z\"/></svg>","sleep":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M5 1h4v1h-4zM3 2h2v1h-2zM8 2h1v1h-1zM2 3h1v1h-1zM7 3h1v1h-1zM1 4h1v1h-1zM6 4h1v1h-1zM1 5h1v1h-1zM5 5h1v1h-1zM0 6h1v1h-1zM5 6h1v1h-1zM0 7h1v1h-1zM5 7h1v1h-1zM0 8h1v1h-1zM6 8h1v1h-1zM0 9h1v1h-1zM7 9h1v1h-1zM13 9h2v1h-2zM1 10h1v1h-1zM8 10h5v1h-5zM14 10h1v1h-1zM1 11h1v1h-1zM13 11h1v1h-1zM2 12h1v1h-1zM12 12h1v1h-1zM3 13h2v1h-2zM10 13h2v1h-2zM5 14h5v1h-5z\"/><path fill=\"#ffd75a\" d=\"M5 2h3v1h-3zM3 3h4v1h-4zM2 4h4v1h-4zM2 5h3v1h-3zM1 6h4v1h-4zM1 7h4v1h-4zM1 8h5v1h-5zM1 9h6v1h-6zM2 10h6v1h-6zM13 10h1v1h-1zM3 11h10v1h-10zM5 12h7v1h-7z\"/><path fill=\"#8c7ae6\" d=\"M11 2h4v1h-4zM13 3h1v1h-1zM12 4h1v1h-1zM11 5h4v1h-4z\"/><path fill=\"#f0b43a\" d=\"M2 11h1v1h-1zM3 12h2v1h-2zM5 13h5v1h-5z\"/></svg>","sun":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M6 1h2v1h-2zM1 2h1v1h-1zM6 2h2v1h-2zM12 2h1v1h-1zM2 3h1v1h-1zM11 3h1v1h-1zM4 4h6v1h-6zM3 5h1v1h-1zM10 5h1v1h-1zM0 6h2v1h-2zM3 6h1v1h-1zM10 6h1v1h-1zM12 6h2v1h-2zM0 7h2v1h-2zM3 7h1v1h-1zM10 7h1v1h-1zM12 7h2v1h-2zM3 8h1v1h-1zM10 8h1v1h-1zM3 9h1v1h-1zM10 9h1v1h-1zM4 10h6v1h-6zM2 11h1v1h-1zM11 11h1v1h-1zM1 12h1v1h-1zM6 12h2v1h-2zM12 12h1v1h-1zM6 13h2v1h-2z\"/><path fill=\"#ffc93c\" d=\"M4 5h6v1h-6zM4 6h1v1h-1zM6 6h4v1h-4zM4 7h1v1h-1zM6 7h4v1h-4zM4 8h6v1h-6zM4 9h5v1h-5z\"/><path fill=\"#fff3b0\" d=\"M5 6h1v1h-1zM5 7h1v1h-1z\"/><path fill=\"#f0a020\" d=\"M9 9h1v1h-1z\"/></svg>","game":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M3 3h10v1h-10zM2 4h1v1h-1zM13 4h1v1h-1zM1 5h1v1h-1zM14 5h1v1h-1zM1 6h1v1h-1zM14 6h1v1h-1zM1 7h1v1h-1zM14 7h1v1h-1zM1 8h1v1h-1zM7 8h2v1h-2zM14 8h1v1h-1zM1 9h1v1h-1zM6 9h1v1h-1zM9 9h1v1h-1zM14 9h1v1h-1zM2 10h1v1h-1zM5 10h1v1h-1zM10 10h1v1h-1zM13 10h1v1h-1zM3 11h2v1h-2zM11 11h2v1h-2z\"/><path fill=\"#9fe3cf\" d=\"M3 4h10v1h-10z\"/><path fill=\"#5ec4a6\" d=\"M2 5h2v1h-2zM5 5h6v1h-6zM12 5h2v1h-2zM2 6h1v1h-1zM6 6h4v1h-4zM11 6h1v1h-1zM13 6h1v1h-1zM2 7h2v1h-2zM5 7h6v1h-6zM12 7h2v1h-2zM2 8h5v1h-5zM9 8h5v1h-5zM2 9h4v1h-4zM10 9h4v1h-4zM3 10h2v1h-2zM11 10h2v1h-2z\"/><path fill=\"#2f7a64\" d=\"M4 5h1v1h-1zM3 6h3v1h-3zM4 7h1v1h-1z\"/><path fill=\"#ff7b6b\" d=\"M11 5h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM11 7h1v1h-1z\"/></svg>","shop":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M2 3h12v1h-12zM1 4h1v1h-1zM14 4h1v1h-1zM1 5h1v1h-1zM14 5h1v1h-1zM2 6h12v1h-12zM2 7h1v1h-1zM13 7h1v1h-1zM2 8h1v1h-1zM8 8h1v1h-1zM11 8h1v1h-1zM13 8h1v1h-1zM2 9h1v1h-1zM8 9h1v1h-1zM11 9h1v1h-1zM13 9h1v1h-1zM2 10h1v1h-1zM8 10h1v1h-1zM11 10h1v1h-1zM13 10h1v1h-1zM2 11h1v1h-1zM8 11h1v1h-1zM11 11h1v1h-1zM13 11h1v1h-1zM1 12h14v1h-14z\"/><path fill=\"#ff8f7a\" d=\"M2 4h1v1h-1zM4 4h1v1h-1zM6 4h1v1h-1zM8 4h1v1h-1zM10 4h1v1h-1zM12 4h1v1h-1zM2 5h1v1h-1zM4 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM10 5h1v1h-1zM12 5h1v1h-1z\"/><path fill=\"#fff8ee\" d=\"M3 4h1v1h-1zM5 4h1v1h-1zM7 4h1v1h-1zM9 4h1v1h-1zM11 4h1v1h-1zM13 4h1v1h-1zM3 5h1v1h-1zM5 5h1v1h-1zM7 5h1v1h-1zM9 5h1v1h-1zM11 5h1v1h-1zM13 5h1v1h-1z\"/><path fill=\"#fff0d6\" d=\"M3 7h10v1h-10zM3 8h1v1h-1zM7 8h1v1h-1zM12 8h1v1h-1zM3 9h1v1h-1zM7 9h1v1h-1zM12 9h1v1h-1zM3 10h5v1h-5zM12 10h1v1h-1zM3 11h5v1h-5zM12 11h1v1h-1z\"/><path fill=\"#9fd6ff\" d=\"M4 8h3v1h-3zM4 9h3v1h-3z\"/><path fill=\"#a5704a\" d=\"M9 8h2v1h-2zM9 9h2v1h-2zM9 10h1v1h-1zM9 11h2v1h-2z\"/><path fill=\"#ffd75a\" d=\"M10 10h1v1h-1z\"/></svg>","seed":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M6 2h3v1h-3zM5 3h1v1h-1zM9 3h1v1h-1zM4 4h1v1h-1zM10 4h1v1h-1zM4 5h1v1h-1zM10 5h1v1h-1zM3 6h1v1h-1zM11 6h1v1h-1zM3 7h1v1h-1zM11 7h1v1h-1zM3 8h1v1h-1zM11 8h1v1h-1zM3 9h1v1h-1zM11 9h1v1h-1zM4 10h1v1h-1zM10 10h1v1h-1zM4 11h1v1h-1zM10 11h1v1h-1zM5 12h1v1h-1zM9 12h1v1h-1zM6 13h3v1h-3z\"/><path fill=\"#5b3d24\" d=\"M6 3h3v1h-3zM7 4h1v1h-1zM9 4h1v1h-1zM7 5h1v1h-1zM9 5h1v1h-1zM5 6h1v1h-1zM7 6h1v1h-1zM9 6h2v1h-2zM5 7h1v1h-1zM7 7h1v1h-1zM9 7h2v1h-2zM5 8h1v1h-1zM7 8h1v1h-1zM9 8h2v1h-2zM4 9h2v1h-2zM7 9h1v1h-1zM9 9h2v1h-2zM5 10h1v1h-1zM7 10h1v1h-1zM9 10h1v1h-1zM5 11h5v1h-5zM6 12h3v1h-3z\"/><path fill=\"#8a6236\" d=\"M5 4h1v1h-1zM5 5h1v1h-1zM4 6h1v1h-1zM4 7h1v1h-1zM4 8h1v1h-1z\"/><path fill=\"#f3e6c6\" d=\"M6 4h1v1h-1zM8 4h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM6 6h1v1h-1zM8 6h1v1h-1zM6 7h1v1h-1zM8 7h1v1h-1zM6 8h1v1h-1zM8 8h1v1h-1zM6 9h1v1h-1zM8 9h1v1h-1zM6 10h1v1h-1zM8 10h1v1h-1z\"/></svg>","coin":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M5 1h6v1h-6zM3 2h2v1h-2zM11 2h2v1h-2zM2 3h1v1h-1zM13 3h1v1h-1zM2 4h1v1h-1zM13 4h1v1h-1zM1 5h1v1h-1zM14 5h1v1h-1zM1 6h1v1h-1zM14 6h1v1h-1zM1 7h1v1h-1zM14 7h1v1h-1zM1 8h1v1h-1zM14 8h1v1h-1zM1 9h1v1h-1zM14 9h1v1h-1zM1 10h1v1h-1zM14 10h1v1h-1zM2 11h1v1h-1zM13 11h1v1h-1zM2 12h1v1h-1zM13 12h1v1h-1zM3 13h2v1h-2zM11 13h2v1h-2zM5 14h6v1h-6z\"/><path fill=\"#e09a12\" d=\"M5 2h6v1h-6zM3 3h2v1h-2zM11 3h2v1h-2zM3 4h1v1h-1zM8 4h1v1h-1zM12 4h1v1h-1zM2 5h1v1h-1zM7 5h3v1h-3zM13 5h1v1h-1zM2 6h1v1h-1zM5 6h7v1h-7zM13 6h1v1h-1zM2 7h1v1h-1zM6 7h5v1h-5zM13 7h1v1h-1zM2 8h1v1h-1zM6 8h5v1h-5zM13 8h1v1h-1zM2 9h1v1h-1zM5 9h2v1h-2zM10 9h2v1h-2zM13 9h1v1h-1zM2 10h1v1h-1zM5 10h1v1h-1zM11 10h1v1h-1zM13 10h1v1h-1zM3 11h1v1h-1zM12 11h1v1h-1zM3 12h2v1h-2zM11 12h2v1h-2zM5 13h6v1h-6z\"/><path fill=\"#ffc53d\" d=\"M5 3h6v1h-6zM6 4h2v1h-2zM9 4h3v1h-3zM5 5h2v1h-2zM10 5h3v1h-3zM4 6h1v1h-1zM12 6h1v1h-1zM3 7h3v1h-3zM11 7h2v1h-2zM3 8h3v1h-3zM11 8h2v1h-2zM3 9h2v1h-2zM7 9h3v1h-3zM12 9h1v1h-1zM3 10h2v1h-2zM6 10h5v1h-5zM12 10h1v1h-1zM4 11h8v1h-8zM5 12h6v1h-6z\"/><path fill=\"#fff0a0\" d=\"M4 4h2v1h-2zM3 5h2v1h-2zM3 6h1v1h-1z\"/></svg>","bell":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M7 1h2v1h-2zM6 2h1v1h-1zM9 2h1v1h-1zM5 3h1v1h-1zM10 3h1v1h-1zM4 4h1v1h-1zM11 4h1v1h-1zM4 5h1v1h-1zM11 5h1v1h-1zM4 6h1v1h-1zM11 6h1v1h-1zM3 7h1v1h-1zM12 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM1 9h14v1h-14zM1 10h1v1h-1zM14 10h1v1h-1zM1 11h14v1h-14zM6 12h1v1h-1zM9 12h1v1h-1zM7 13h2v1h-2z\"/><path fill=\"#ffd75a\" d=\"M7 2h2v1h-2zM6 3h1v1h-1zM8 3h2v1h-2zM5 4h1v1h-1zM7 4h4v1h-4zM5 5h1v1h-1zM7 5h4v1h-4zM5 6h6v1h-6zM4 7h8v1h-8zM3 8h10v1h-10z\"/><path fill=\"#fff3b0\" d=\"M7 3h1v1h-1zM6 4h1v1h-1zM6 5h1v1h-1z\"/><path fill=\"#e0a52a\" d=\"M2 10h12v1h-12zM7 12h2v1h-2z\"/></svg>","cal":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M4 2h1v1h-1zM11 2h1v1h-1zM1 3h14v1h-14zM1 4h1v1h-1zM5 4h1v1h-1zM10 4h1v1h-1zM14 4h1v1h-1zM1 5h1v1h-1zM14 5h1v1h-1zM1 6h14v1h-14zM1 7h1v1h-1zM14 7h1v1h-1zM1 8h1v1h-1zM3 8h1v1h-1zM5 8h1v1h-1zM7 8h1v1h-1zM9 8h1v1h-1zM11 8h1v1h-1zM14 8h1v1h-1zM1 9h1v1h-1zM14 9h1v1h-1zM1 10h1v1h-1zM3 10h1v1h-1zM5 10h1v1h-1zM7 10h1v1h-1zM14 10h1v1h-1zM1 11h1v1h-1zM14 11h1v1h-1zM1 12h1v1h-1zM3 12h1v1h-1zM5 12h1v1h-1zM7 12h1v1h-1zM14 12h1v1h-1zM1 13h14v1h-14z\"/><path fill=\"#ff8f7a\" d=\"M2 4h3v1h-3zM6 4h4v1h-4zM11 4h3v1h-3zM2 5h12v1h-12zM9 10h2v1h-2zM9 11h2v1h-2z\"/><path fill=\"#fff8ee\" d=\"M2 7h12v1h-12zM2 8h1v1h-1zM4 8h1v1h-1zM6 8h1v1h-1zM8 8h1v1h-1zM10 8h1v1h-1zM12 8h2v1h-2zM2 9h12v1h-12zM2 10h1v1h-1zM4 10h1v1h-1zM6 10h1v1h-1zM8 10h1v1h-1zM11 10h3v1h-3zM2 11h7v1h-7zM11 11h3v1h-3zM2 12h1v1h-1zM4 12h1v1h-1zM6 12h1v1h-1zM8 12h6v1h-6z\"/></svg>","deco":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M2 2h12v1h-12zM1 3h1v1h-1zM14 3h1v1h-1zM1 4h1v1h-1zM14 4h1v1h-1zM0 5h2v1h-2zM14 5h2v1h-2zM0 6h1v1h-1zM2 6h12v1h-12zM15 6h1v1h-1zM0 7h1v1h-1zM15 7h1v1h-1zM0 8h1v1h-1zM15 8h1v1h-1zM0 9h1v1h-1zM15 9h1v1h-1zM0 10h16v1h-16zM1 11h1v1h-1zM3 11h1v1h-1zM12 11h1v1h-1zM14 11h1v1h-1zM1 12h3v1h-3zM12 12h3v1h-3z\"/><path fill=\"#ff9f8c\" d=\"M2 3h12v1h-12zM2 4h1v1h-1zM4 4h10v1h-10zM2 5h12v1h-12zM3 7h10v1h-10zM3 8h1v1h-1zM5 8h8v1h-8zM3 9h10v1h-10z\"/><path fill=\"#ffd3c8\" d=\"M3 4h1v1h-1zM4 8h1v1h-1z\"/><path fill=\"#f07a64\" d=\"M1 6h1v1h-1zM14 6h1v1h-1zM1 7h2v1h-2zM13 7h2v1h-2zM1 8h2v1h-2zM13 8h2v1h-2zM1 9h2v1h-2zM13 9h2v1h-2z\"/><path fill=\"#a5704a\" d=\"M2 11h1v1h-1zM13 11h1v1h-1z\"/></svg>","closet":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M1 2h3v1h-3zM12 2h3v1h-3zM0 3h1v1h-1zM4 3h2v1h-2zM10 3h2v1h-2zM15 3h1v1h-1zM0 4h1v1h-1zM6 4h1v1h-1zM9 4h1v1h-1zM15 4h1v1h-1zM0 5h1v1h-1zM7 5h2v1h-2zM15 5h1v1h-1zM0 6h1v1h-1zM6 6h1v1h-1zM9 6h1v1h-1zM15 6h1v1h-1zM0 7h1v1h-1zM6 7h1v1h-1zM9 7h1v1h-1zM15 7h1v1h-1zM0 8h1v1h-1zM4 8h2v1h-2zM7 8h2v1h-2zM10 8h2v1h-2zM15 8h1v1h-1zM1 9h3v1h-3zM6 9h1v1h-1zM9 9h1v1h-1zM12 9h3v1h-3zM6 10h1v1h-1zM9 10h1v1h-1zM5 11h1v1h-1zM10 11h1v1h-1zM5 12h1v1h-1zM7 12h2v1h-2zM10 12h1v1h-1zM5 13h2v1h-2zM9 13h2v1h-2z\"/><path fill=\"#ff9fbf\" d=\"M1 3h3v1h-3zM12 3h3v1h-3zM1 4h1v1h-1zM3 4h3v1h-3zM10 4h3v1h-3zM14 4h1v1h-1zM1 5h2v1h-2zM4 5h3v1h-3zM9 5h3v1h-3zM13 5h2v1h-2zM1 6h5v1h-5zM10 6h5v1h-5zM1 7h5v1h-5zM10 7h5v1h-5zM1 8h3v1h-3zM12 8h3v1h-3zM7 9h2v1h-2zM7 10h2v1h-2zM6 11h4v1h-4zM6 12h1v1h-1zM9 12h1v1h-1z\"/><path fill=\"#ffd3e2\" d=\"M2 4h1v1h-1zM13 4h1v1h-1zM3 5h1v1h-1zM12 5h1v1h-1z\"/><path fill=\"#e5638f\" d=\"M7 6h2v1h-2zM7 7h2v1h-2z\"/></svg>","note":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M4 2h6v1h-6zM2 3h3v1h-3zM9 3h3v1h-3zM2 4h1v1h-1zM4 4h6v1h-6zM11 4h1v1h-1zM2 5h1v1h-1zM11 5h1v1h-1zM2 6h1v1h-1zM5 6h1v1h-1zM7 6h3v1h-3zM11 6h1v1h-1zM2 7h1v1h-1zM11 7h1v1h-1zM2 8h1v1h-1zM5 8h1v1h-1zM7 8h3v1h-3zM11 8h1v1h-1zM2 9h1v1h-1zM11 9h1v1h-1zM2 10h1v1h-1zM4 10h2v1h-2zM7 10h3v1h-3zM11 10h1v1h-1zM2 11h1v1h-1zM11 11h1v1h-1zM2 12h10v1h-10z\"/><path fill=\"#c98a5a\" d=\"M5 3h4v1h-4z\"/><path fill=\"#fff8ee\" d=\"M3 4h1v1h-1zM10 4h1v1h-1zM3 5h8v1h-8zM3 6h1v1h-1zM6 6h1v1h-1zM10 6h1v1h-1zM3 7h8v1h-8zM3 8h1v1h-1zM6 8h1v1h-1zM10 8h1v1h-1zM3 9h8v1h-8zM3 10h1v1h-1zM6 10h1v1h-1zM10 10h1v1h-1zM3 11h8v1h-8z\"/><path fill=\"#7cc65a\" d=\"M4 6h1v1h-1zM4 8h1v1h-1z\"/></svg>","soap":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M10 2h2v1h-2zM9 3h1v1h-1zM12 3h1v1h-1zM6 4h2v1h-2zM10 4h2v1h-2zM5 5h1v1h-1zM8 5h1v1h-1zM6 6h2v1h-2zM2 7h11v1h-11zM1 8h1v1h-1zM13 8h1v1h-1zM0 9h1v1h-1zM14 9h1v1h-1zM0 10h1v1h-1zM14 10h1v1h-1zM0 11h1v1h-1zM14 11h1v1h-1zM1 12h13v1h-13z\"/><path fill=\"#ffffff\" d=\"M10 3h1v1h-1zM6 5h1v1h-1z\"/><path fill=\"#d8f0ff\" d=\"M11 3h1v1h-1zM7 5h1v1h-1zM2 9h2v1h-2z\"/><path fill=\"#7fc3f1\" d=\"M2 8h11v1h-11zM1 9h1v1h-1zM4 9h10v1h-10zM1 10h12v1h-12zM1 11h11v1h-11z\"/><path fill=\"#4f9ad8\" d=\"M13 10h1v1h-1zM12 11h2v1h-2z\"/></svg>","bolt":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M7 2h5v1h-5zM6 3h1v1h-1zM10 3h1v1h-1zM5 4h1v1h-1zM9 4h1v1h-1zM4 5h1v1h-1zM8 5h1v1h-1zM3 6h1v1h-1zM8 6h5v1h-5zM2 7h1v1h-1zM12 7h1v1h-1zM2 8h5v1h-5zM11 8h1v1h-1zM6 9h1v1h-1zM10 9h1v1h-1zM5 10h1v1h-1zM9 10h1v1h-1zM4 11h1v1h-1zM7 11h1v1h-1zM4 12h1v1h-1zM6 12h1v1h-1zM4 13h2v1h-2z\"/><path fill=\"#7ed36b\" d=\"M7 3h3v1h-3zM6 4h3v1h-3zM5 5h3v1h-3zM4 6h4v1h-4zM3 7h9v1h-9zM7 8h4v1h-4zM7 9h3v1h-3zM6 10h3v1h-3zM5 11h2v1h-2zM5 12h1v1h-1z\"/></svg>","home":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M7 2h2v1h-2zM6 3h1v1h-1zM9 3h1v1h-1zM5 4h1v1h-1zM10 4h1v1h-1zM4 5h1v1h-1zM11 5h1v1h-1zM3 6h1v1h-1zM12 6h1v1h-1zM2 7h1v1h-1zM13 7h1v1h-1zM1 8h14v1h-14zM2 9h1v1h-1zM13 9h1v1h-1zM2 10h1v1h-1zM8 10h1v1h-1zM11 10h1v1h-1zM13 10h1v1h-1zM2 11h1v1h-1zM8 11h1v1h-1zM11 11h1v1h-1zM13 11h1v1h-1zM2 12h1v1h-1zM8 12h1v1h-1zM11 12h1v1h-1zM13 12h1v1h-1zM2 13h12v1h-12z\"/><path fill=\"#ff8f7a\" d=\"M7 3h2v1h-2zM6 4h4v1h-4zM5 5h6v1h-6zM4 6h8v1h-8zM3 7h10v1h-10z\"/><path fill=\"#fff0d6\" d=\"M3 9h10v1h-10zM3 10h1v1h-1zM6 10h2v1h-2zM12 10h1v1h-1zM3 11h1v1h-1zM6 11h2v1h-2zM12 11h1v1h-1zM3 12h5v1h-5zM12 12h1v1h-1z\"/><path fill=\"#9fd6ff\" d=\"M4 10h2v1h-2zM4 11h2v1h-2z\"/><path fill=\"#a5704a\" d=\"M9 10h2v1h-2zM9 11h2v1h-2zM9 12h2v1h-2z\"/></svg>","city":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M6 2h4v1h-4zM6 3h1v1h-1zM9 3h1v1h-1zM6 4h1v1h-1zM9 4h1v1h-1zM1 5h4v1h-4zM6 5h1v1h-1zM9 5h1v1h-1zM11 5h4v1h-4zM1 6h1v1h-1zM4 6h1v1h-1zM6 6h1v1h-1zM9 6h1v1h-1zM11 6h1v1h-1zM14 6h1v1h-1zM1 7h1v1h-1zM4 7h1v1h-1zM6 7h1v1h-1zM9 7h1v1h-1zM11 7h1v1h-1zM14 7h1v1h-1zM1 8h1v1h-1zM4 8h3v1h-3zM9 8h3v1h-3zM14 8h1v1h-1zM1 9h1v1h-1zM4 9h1v1h-1zM11 9h1v1h-1zM14 9h1v1h-1zM1 10h1v1h-1zM4 10h1v1h-1zM11 10h1v1h-1zM14 10h1v1h-1zM1 11h1v1h-1zM4 11h1v1h-1zM11 11h1v1h-1zM14 11h1v1h-1zM1 12h1v1h-1zM4 12h1v1h-1zM11 12h1v1h-1zM14 12h1v1h-1zM0 13h16v1h-16z\"/><path fill=\"#b59af0\" d=\"M7 3h2v1h-2zM8 4h1v1h-1zM7 5h2v1h-2zM8 6h1v1h-1zM7 7h2v1h-2zM8 8h1v1h-1zM5 9h6v1h-6zM5 10h1v1h-1zM7 10h1v1h-1zM9 10h2v1h-2zM5 11h6v1h-6zM5 12h1v1h-1zM7 12h1v1h-1zM9 12h2v1h-2z\"/><path fill=\"#fff6c2\" d=\"M7 4h1v1h-1zM7 6h1v1h-1zM2 7h1v1h-1zM12 7h1v1h-1zM7 8h1v1h-1zM2 9h1v1h-1zM12 9h1v1h-1zM6 10h1v1h-1zM8 10h1v1h-1zM2 11h1v1h-1zM12 11h1v1h-1zM6 12h1v1h-1zM8 12h1v1h-1z\"/><path fill=\"#7fb6f0\" d=\"M2 6h2v1h-2zM3 7h1v1h-1zM2 8h2v1h-2zM3 9h1v1h-1zM2 10h2v1h-2zM3 11h1v1h-1zM2 12h2v1h-2z\"/><path fill=\"#8fd6a8\" d=\"M12 6h2v1h-2zM13 7h1v1h-1zM12 8h2v1h-2zM13 9h1v1h-1zM12 10h2v1h-2zM13 11h1v1h-1zM12 12h2v1h-2z\"/></svg>","plaza":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M6 1h4v1h-4zM4 2h2v1h-2zM10 2h2v1h-2zM3 3h1v1h-1zM12 3h1v1h-1zM2 4h1v1h-1zM13 4h1v1h-1zM1 5h1v1h-1zM14 5h1v1h-1zM1 6h1v1h-1zM14 6h1v1h-1zM1 7h1v1h-1zM14 7h1v1h-1zM2 8h1v1h-1zM13 8h1v1h-1zM3 9h2v1h-2zM10 9h3v1h-3zM5 10h2v1h-2zM9 10h2v1h-2zM6 11h1v1h-1zM9 11h1v1h-1zM6 12h1v1h-1zM9 12h1v1h-1zM4 13h8v1h-8z\"/><path fill=\"#7cc65a\" d=\"M6 2h4v1h-4zM4 3h2v1h-2zM7 3h5v1h-5zM3 4h1v1h-1zM5 4h5v1h-5zM11 4h2v1h-2zM2 5h12v1h-12zM2 6h2v1h-2zM5 6h6v1h-6zM12 6h2v1h-2zM2 7h11v1h-11zM3 8h9v1h-9zM6 9h3v1h-3z\"/><path fill=\"#b6e39a\" d=\"M6 3h1v1h-1zM4 4h1v1h-1zM10 4h1v1h-1zM4 6h1v1h-1zM11 6h1v1h-1z\"/><path fill=\"#4f9a3a\" d=\"M13 7h1v1h-1zM12 8h1v1h-1zM5 9h1v1h-1zM9 9h1v1h-1z\"/><path fill=\"#a5704a\" d=\"M7 10h2v1h-2zM7 11h2v1h-2zM7 12h2v1h-2z\"/></svg>","menu":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 16 16\" shape-rendering=\"crispEdges\"><path fill=\"#5a3a2e\" d=\"M2 2h12v1h-12zM2 3h1v1h-1zM13 3h1v1h-1zM2 4h12v1h-12zM2 6h12v1h-12zM2 7h1v1h-1zM13 7h1v1h-1zM2 8h12v1h-12zM2 10h12v1h-12zM2 11h1v1h-1zM13 11h1v1h-1zM2 12h12v1h-12z\"/><path fill=\"#fff0d6\" d=\"M3 3h10v1h-10zM3 7h10v1h-10zM3 11h10v1h-10z\"/></svg>"};
const isPhone = () => matchMedia("(max-width:700px)").matches;
(function pxStyle() {
  const u = k => `url("data:image/svg+xml,${encodeURIComponent(PX_ICONS[k])}")`;
  const M = [["#aFeed .ai", "feed"], ["#aClean .ai", "clean"], ["#aPet .ai", "pet"], ["#aSleep .ai", "sleep"], ["#aSleep .ai.wake", "sun"], ["#aGame .ai", "game"], ["#shopBtn .ai", "shop"],
    ["#seeds .ci", "seed"], ["#coinChip .ci", "coin"], ["#bellChip .ci", "bell"], ["#calChip .ci", "cal"], ["#cDeco .ci", "deco"], ["#cCloset .ci", "closet"], ["#msStrip .ci", "note"],
    [".bi-hunger", "feed"], [".bi-happy", "pet"], [".bi-clean", "soap"], [".bi-energy", "bolt"],
    ["#cVer .ci", "sprout"], [".ti-rank", "trophy"], ["body.onVer #cVer .ci", "home"], ["#cVerDeco .ci", "deco"], [".ti-home", "home"], [".ti-city", "city"], [".ti-plaza", "plaza"], [".ti-bell", "bell"], [".ti-menu", "menu"]];
  const st = document.createElement("style"); st.id = "pxCss";
  st.textContent = `@media(max-width:700px){${M.map(([sel, k]) => `${sel}{background-image:${u(k)}}`).join("")}}`;
  document.head.appendChild(st);
})();
// 메인 부분을 창 안에 잠깐 옮겨서 보여주기 (미션 · 내 아이 · 랭킹) → 창 닫으면 제자리로
var parked = [];
function parkBack() { if (!parked || !parked.length) return; for (const [el, ph] of parked) { try { ph.replaceWith(el); } catch (e) { } el.classList.remove("parked"); } parked = []; }
function parkIn(title, els, full) {
  openModal(title, `${full ? `<i class="mFullPage" hidden></i>` : ""}<div class="parkBox" id="parkBox">${full ? "" : "…"}</div>`);   // v59-9: 빈 상자면 "불러오는 중"으로 보고 전체 화면이 되던 것
  const box = $("parkBox"); if (!full) box.textContent = "";
  for (const el of els) { if (!el) continue; const ph = document.createComment("park"); el.before(ph); parked.push([el, ph]); el.classList.add("parked"); box.appendChild(el); }
  sizeModal();
}
function paintMsStrip() {
  const b = $("msStrip"); if (!b || !S?.mission?.list) return;
  const L = S.mission.list, n = L.filter(m => m.p >= MISSIONS[m.k].goal).length, tut = $("tutBox") && !$("tutBox").hidden;
  $("msFill").style.width = (n / L.length * 100) + "%";
  const ready = n === L.length && !S.mission.claimed;
  $("msCnt").textContent = ready ? "🎁 받기 ›" : `${n}/${L.length} ›`;
  b.classList.toggle("ready", ready); b.classList.toggle("tut", !!tut);
  b.querySelector("b").textContent = tut ? "새내기 · 오늘의 미션" : "오늘의 미션";
}
$("msStrip")?.addEventListener("click", () => S && parkIn("📋 오늘의 미션", [$("tutBox"), $("missions"), document.querySelector(".panel .diary")], false));   // v59-9: 내용이 적으면 작은 창 (아래 텅 비지 않게)
$("calChip")?.addEventListener("click", () => S && openCal());
$("cDeco")?.addEventListener("click", e => { e.stopPropagation(); $("decoBtn")?.click(); });
$("cCloset")?.addEventListener("click", e => { e.stopPropagation(); $("closetBtn")?.click(); });
$("cageTools")?.addEventListener("pointerdown", e => e.stopPropagation());
$("plate")?.addEventListener("click", e => {
  if (!S || !isPhone()) return; e.stopPropagation();
  parkIn("🐹 " + S.name, [document.querySelector(".panel .profile"), $("nextRw"), S.pet2 ? null : $("petTabs"), $("famBar")?.hidden ? null : $("famBar"), document.querySelector(".panel .tools")]);
});

// v57-27: 폰에서는 둘째 고르기 탭을 방 안 왼쪽 아래로 (방 크기는 그대로) · 데스크톱은 원래 자리
let petTabsPh = null;
function placePetTabs() {
  const t = $("petTabs"), cg = $("cage"); if (!t || !cg || t.classList.contains("parked")) return;
  if (!petTabsPh) { petTabsPh = document.createComment("petTabs"); t.before(petTabsPh); }
  // v58-12: 방 안에 두면 동물·가구를 가려서 → 폰에서는 방 바로 아래 줄(경험치 줄) 왼쪽으로 · 꾸미기·옷장 버튼은 오른쪽으로
  const xr = document.querySelector("#game .xpRow"), tools = $("cageTools");
  if (!placePetTabs.toolsPh && tools) { placePetTabs.toolsPh = document.createComment("cageTools"); tools.before(placePetTabs.toolsPh); }
  if (isPhone() && xr) {
    if (t.parentNode !== xr) xr.prepend(t);
    if (tools && tools.parentNode !== xr) xr.appendChild(tools);
  } else {
    if (t.parentNode !== petTabsPh.parentNode || t.previousSibling !== petTabsPh) petTabsPh.after(t);
    if (tools && placePetTabs.toolsPh && tools.previousSibling !== placePetTabs.toolsPh) placePetTabs.toolsPh.after(tools);
  }
  const fb = $("famBar"); if (fb && fb.parentNode !== petTabsPh.parentNode) (t.previousSibling === petTabsPh ? t : petTabsPh).after(fb);   // 가족 띠는 항상 패널 쪽에
}
matchMedia("(max-width:700px)").addEventListener?.("change", () => { try { placePetTabs(); } catch (e) { } });

// v58-1 📏 폰 한 화면 맞추기: 실제 폰마다 주소창 · 알림 띠 · 글꼴 높이가 달라서 → 남는/모자란 만큼 방 높이로 맞춤 (스크롤 안 생기게)
let fitRaf = 0;
function fitOne() {
  cancelAnimationFrame(fitRaf);
  fitRaf = requestAnimationFrame(() => {
    const root = document.documentElement, g = $("game"), cg = $("cage");
    if (document.body.classList.contains("mOpen") || document.body.classList.contains("editing")) return;   // 창이 열려 있거나 꾸미기 중이면 재지 않음
    if (!S || !g || !cg || !isPhone() || g.hidden || (typeof cityOn !== "undefined" && cityOn) || (typeof plazaOn !== "undefined" && plazaOn)) { root.style.removeProperty("--cageH"); root.style.removeProperty("--fitGap"); return; }
    // 1) 방을 '이상적인 모양'(가로의 0.82배) · 여백 0으로 놓고 재보기 → 2) 넘치면 방을 줄이고, 남으면 줄 사이를 고르게 벌림
    const mn = $("main"), bs = getComputedStyle(document.body), body = document.body;
    const measure = () => innerHeight - (mn.getBoundingClientRect().bottom + scrollY + parseFloat(bs.paddingBottom || 0) + parseFloat(bs.marginBottom || 0));
    const ideal = Math.round(cg.getBoundingClientRect().width * 0.82);
    root.style.setProperty("--fitGap", "0px"); root.style.setProperty("--cageH", ideal + "px");
    let free = measure();
    if (free < -8 && !body.classList.contains("fitTight")) { body.classList.add("fitTight"); free = measure(); }   // 모자라면 요일 띠부터 숨김
    else if (body.classList.contains("fitTight")) { body.classList.remove("fitTight"); const f2 = measure(); if (f2 < -8) body.classList.add("fitTight"); else free = f2; }
    // v58-15: 남는 높이는 먼저 방에 (가로의 0.95배까지) → 그래도 남으면 줄 사이를 벌림 · 줄 간격은 일정하게
    const grow = free > 0 ? Math.min(free, Math.round(cg.getBoundingClientRect().width * 0.95) - ideal) : free;
    const h = Math.round(Math.max(170, ideal + grow));
    const gap = Math.max(0, Math.min(20, Math.floor((free - Math.max(0, grow)) / 3.4)));
    root.style.setProperty("--cageH", h + "px"); root.style.setProperty("--fitGap", gap + "px");
  });
}
addEventListener("resize", fitOne);
window.visualViewport?.addEventListener("resize", fitOne);
document.fonts?.ready?.then(fitOne);
try { new ResizeObserver(fitOne).observe($("main")); } catch (e) { }

// v58-3 🛋 폰: 가구 옮기기는 꽉 찬 화면(꾸미기 페이지)에서 크게 → 완료하면 메인 방에 그대로
$("editPick")?.addEventListener("click", () => S && openDeco());

/* v58-6 💬 머리 위 말풍선: 평소엔 없음 · 돌봐줄 때 · 눌렀을 때 · 가끔 혼잣말 (3초) · 급할 땐 그림 말풍선이 계속 */
const HB_LINES = {
  feed: ["냠냠! 맛있어 😋", "해바라기씨 최고!", "배 빵빵~", "오물오물…"],
  pet: ["헤헤 좋아 💗", "더 쓰다듬어 줘!", "기분 최고! ✨", "간지러워~"],
  clean: ["반짝반짝 ✨", "깨끗해졌다!", "상쾌해~"],
  wake: ["좋은 아침! ☀️", "잘 잤다~", "으쌰, 일어났어!"],
  good: ["기분 최고! ✨", "오늘 날씨 좋다~", "쳇바퀴 돌고 싶어!", "주인님 보고 싶었어", "흥얼흥얼 ♪"],
  ok: ["평화로운 하루~", "뭐 하고 놀까?", "심심한데…", "꾸벅…"],
  low: ["조금 시무룩해…", "놀아줘…", "관심 좀 줘~"],
};
const hbPick = a => a[Math.floor(Math.random() * a.length)];
const hbTemp = { ham: 0, ham2: 0 };
const pxSrc = k => `data:image/svg+xml,${encodeURIComponent(PX_ICONS[k])}`;
function hbEl(id) {
  const h = $(id); if (!h) return null;
  let b = h.querySelector(":scope > .hBub");
  if (!b) { b = document.createElement("div"); b.className = "hBub"; b.hidden = true; h.appendChild(b); }
  return b;
}
function petNeed(p) {                       // 급한 것 → 그림 말풍선 (자는 중 · 탐험 중엔 없음)
  if (!p || p.sleeping || (p.explore && (!p.explore.until || p.explore.until > Date.now()))) return null;
  if (p.sick) return { t: "콜록… 🤒" };
  if (p.dirtySince) return { i: "soap" };
  const lo = BARS.map(b => [b[0], p[b[0]] ?? 100]).sort((a, b) => a[1] - b[1])[0];
  if (lo[1] < 25) return { i: { hunger: "feed", happy: "pet", clean: "soap", energy: "bolt" }[lo[0]] };
  return null;
}
function fitBub(b) {                         // 방 밖으로 안 잘리게 좌우 · 위 맞추기
  b.style.setProperty("--bx", "0px"); b.classList.remove("below");
  const c = $("cage").getBoundingClientRect(), r = b.getBoundingClientRect();
  let dx = 0; if (r.left < c.left + 6) dx = c.left + 6 - r.left; else if (r.right > c.right - 6) dx = c.right - 6 - r.right;
  if (dx) b.style.setProperty("--bx", dx + "px");
  if (r.top < c.top + 4) b.classList.add("below");
}
function paintBub(id, p) {
  const b = hbEl(id); if (!b) return;
  if (Date.now() < hbTemp[id]) return;
  const n = editing || $(id).hidden ? null : petNeed(p);
  if (!n) { b.hidden = true; return; }
  b.className = "hBub need";
  b.innerHTML = (n.i ? `<img src="${pxSrc(n.i)}" alt="">` : "") + (n.t ? `<span>${n.t}</span>` : "");
  b.hidden = false; requestAnimationFrame(() => fitBub(b));
}
function paintBubs() { try { paintBub("ham", S); paintBub("ham2", S?.pet2); } catch (e) { } }
function say(text, id = "ham", ms = 3000) {
  if (!S || editing) return; const b = hbEl(id); if (!b || $(id).hidden) return;
  hbTemp[id] = Date.now() + ms;
  b.className = "hBub talk"; b.innerHTML = `<span>${esc(text)}</span>`; b.hidden = false;
  requestAnimationFrame(() => {
    fitBub(b);
    const o = hbEl(id === "ham" ? "ham2" : "ham");    // 다른 아이 말풍선이랑 겹치면 말하는 동안 잠깐 숨김
    if (o && !o.hidden) { const r1 = b.getBoundingClientRect(), r2 = o.getBoundingClientRect(); if (r1.left < r2.right && r2.left < r1.right && r1.top < r2.bottom && r2.top < r1.bottom) o.hidden = true; }
  });
  clearTimeout(say["t" + id]); say["t" + id] = setTimeout(() => { hbTemp[id] = 0; paintBubs(); }, ms);
}
setInterval(() => {                          // 가끔 혼잣말 (화면 보고 있을 때만)
  if (!S || document.hidden || !$("modal").hidden || editing || $("game").hidden || Math.random() < .4) return;
  const who = S.pet2 && Math.random() < .4 ? "ham2" : "ham", p = who === "ham" ? S : S.pet2;
  if (!p || p.sleeping || petNeed(p) || Date.now() < hbTemp[who]) return;
  const avg = ((p.hunger ?? 0) + (p.happy ?? 0) + (p.clean ?? 0)) / 3;
  say(hbPick(avg > 80 ? HB_LINES.good : avg > 55 ? HB_LINES.ok : HB_LINES.low), who);
}, 25000);

/* v58-7 🧺 꾸미기 페이지 아래 "내 가구 서랍": 카테고리별 · 톡 누르면 놓기/치우기 */
const TRAY_CAT = [["all", "전체"], ["floor", "바닥"], ["wall", "벽"], ["front", "소품"], ["mat", "러그"]];
let trayCat = "all";
function paintTray() {
  const t = $("editTray"); if (!t || !S) return;
  const owned = DECOS.filter(d => (S.owned || []).includes(d.k)), on = new Set(S.deco || []);
  if (!owned.length) { t.innerHTML = `<div class="trEmpty">아직 산 가구가 없어<button class="go" id="trShop">🛒 상점 가기</button></div>`; $("trShop").onclick = () => { setEditing(false); shopAt(null, "", "furn"); }; return; }
  const cats = TRAY_CAT.filter(([k]) => k === "all" || owned.some(d => (d.layer || "floor") === k));
  if (!cats.some(([k]) => k === trayCat)) trayCat = "all";
  const list = owned.filter(d => trayCat === "all" || (d.layer || "floor") === trayCat).sort((a, b) => (on.has(b.k) ? 1 : 0) - (on.has(a.k) ? 1 : 0));
  const hint = S.trHint2 ? "" : `<div class="trHint"><b>💡 처음이라면</b> 가구를 누르면 방에 놓이고, 한 번 더 누르면 치워져. 놓은 가구는 방에서 <b>꾹 눌러 끌면</b> 옮길 수 있어 <button id="trHintX" aria-label="안내 닫기">✕</button></div>`;
  t.innerHTML = hint + `<div class="trTabs">${cats.map(([k, n]) => `<button class="${k === trayCat ? "on" : ""}" data-tc="${k}">${n}</button>`).join("")}<small>${on.size}개 놓음</small></div>
    <div class="trRow">${list.map(d => `<button class="trIt${on.has(d.k) ? " on" : ""}" data-tk="${d.k}" aria-label="${esc(d.n)} ${on.has(d.k) ? "치우기" : "놓기"}">
      <span class="dArt" style="${COLORABLE.includes(d.k) ? `filter:${colFilterK(d.k, decoColOf(S, d.k))}` : ""}">${prop(d.k)}</span><b>${esc(d.n)}</b></button>`).join("")}</div>`;
  t.querySelectorAll("[data-tc]").forEach(b => b.onclick = () => { trayCat = b.dataset.tc; paintTray(); });
  $("trHintX")?.addEventListener("click", () => { S.trHint2 = 1; save(); paintTray(); });
  requestAnimationFrame(() => { try { fitEdit(); } catch (e) { } });
  t.querySelectorAll("[data-tk]").forEach(b => b.onclick = () => {
    const set = new Set(S.deco || []), k = b.dataset.tk, put = !set.has(k);
    put ? set.add(k) : set.delete(k);
    S.deco = [...set]; tut("deco"); if (!S.trHint2) S.trHint2 = 1; renderDeco(); save(); haptic?.("tap");   // v58-10: 놓기·치우기 알림 팝업은 없음 (처음 한 번 안내만)
    const sc = t.querySelector(".trRow")?.scrollLeft || 0; paintTray(); const r = t.querySelector(".trRow"); if (r) r.scrollLeft = sc;
    if (put) requestAnimationFrame(() => { const el = $("cage").querySelector(`.dk[data-k="${k}"]`) || $("cage").querySelector(`[data-k="${k}"]`); if (el) { el.classList.add("newPick"); setTimeout(() => el.classList.remove("newPick"), 2500); } });
  });
}

// v58-10 📏 꾸미기 페이지: 가구 서랍은 2줄만큼만 · 남는 높이는 방에 (메인 모양에서 최대 1.2배까지만 → 자연스럽게)
function fitEdit() {
  if (!document.body.classList.contains("editing") || !isPhone()) { document.documentElement.style.removeProperty("--editCH"); return; }
  const st = document.querySelector(".stage"), cg = $("cage"), t = $("editTray"); if (!st || !cg || !t) return;
  const cs = getComputedStyle(st), gap = parseFloat(cs.rowGap || cs.gap || 8) || 8;
  const inner = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const head = $("editHead")?.offsetHeight || 0, bar = $("editBar")?.offsetHeight || 0;
  const tabs = t.querySelector(".trTabs")?.offsetHeight || 0, hint = t.querySelector(".trHint")?.offsetHeight || 0;
  const need = n => 24 + tabs + (hint ? hint + 8 : 0) + 8 + 86 * n + 8 * (n - 1) + 10;   // 테두리·여백 + 탭 + (안내) + n줄
  const ar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--editAR")) || .8;
  const base = cg.clientWidth * ar, room = inner - head - bar - gap * 3;
  const rows = room - need(2) >= base ? 2 : 1;                  // 2줄이 안 들어가면 1줄 + 남는 건 방에
  const h = Math.round(Math.max(base, Math.min(room - need(rows), base * 1.2)));
  document.documentElement.style.setProperty("--editCH", h + "px");
  document.documentElement.style.setProperty("--trRows", rows);
  requestAnimationFrame(() => {                // 방이 최대(1.2배)여도 서랍이 남으면 한 줄 더 (최대 3줄)
    const r = t.querySelector(".trRow"); if (!r) return;
    const cs2 = getComputedStyle(r), ih = r.clientHeight - parseFloat(cs2.paddingTop) - parseFloat(cs2.paddingBottom);
    const fit = Math.floor((ih + 8) / 94); if (fit > rows) document.documentElement.style.setProperty("--trRows", Math.min(3, fit));
  });
}
addEventListener("resize", () => { try { fitEdit(); } catch (e) { } });


/* =========================================================
   v58-17 🌱 베란다: 방 옆 장소 · 화분에서 텃밭(S.garden) 그대로 키우기
   Lv.3부터 (이미 텃밭 쓰던 사람은 바로) · 비 오면 자동 물 · 밤엔 별·반딧불 + 수확 꽃 +1 · 베란다 꾸미기(코인)
   ========================================================= */
const VR_LV = 3;
const VR_ITEMS = [
  { k: "lights", n: "꼬마 전구", p: 60, d: "울타리에 반짝반짝" },
  { k: "chair", n: "작은 의자", p: 80, d: "밭에서 쉬는 자리" },
  { k: "chime", n: "바람개비", p: 50, d: "바람 불면 빙글빙글" },
  { k: "can", n: "물뿌리개", p: 40, d: "밭 옆에 쏙" },
];
const VR_POTS = [["terra", "나무", 0, "#d9845a", "#b8673f"], ["mint", "민트", 30, "#7fd3bb", "#4fae94"], ["pink", "분홍", 30, "#f7a8bd", "#e07c98"], ["white", "하양", 30, "#f4efe8", "#cfc5b8"]];
let onVeranda = false;
const vrS = () => (S.vr ??= { own: [], on: [], pot: "terra", pots: ["terra"] });
const vrUnlocked = () => !!S && (lvl(S.exp || 0).l >= VR_LV || !!S.vrOpen || (S.garden && ((S.garden.plots || []).some(Boolean) || (S.harvN || 0) > 0 || (S.garden.n || 0) > GD_START)));
function gdRefresh() { if (onVeranda) paintVeranda(); else if (!$("modal").hidden && $("mTitle")?.textContent.includes("텃밭")) openGarden(); }
function vrRain() {                         // 🌧 비(천둥) 오는 날: 하루 한 번 목마른 화분에 자동으로 물
  if (!S?.garden || !(WX === "rain" || WX === "storm")) return;
  const td = dayKey(); if (S.rainW === td) return;
  const ps = (S.garden.plots || []).filter(p => p && !gdRipe(p) && p.w !== td); S.rainW = td;
  if (!ps.length) return;
  ps.forEach(p => { p.w = td; p.g += 1; });
  addLog(`🌧 비가 와서 텃밭 ${ps.length}칸이 촉촉해졌어`); toast("🌧 비가 와서 텃밭에 물이 들어갔어!"); save(); try { render(); } catch (e) { }
  if (onVeranda) paintVeranda();
}
/* v60-6 🌱 방 ↔ 텃밭: 두 장면이 한 줄로 붙어서 같이 밀려 가기 (손가락 따라 끌기 + 놓으면 스르륵) */
const VR_STAY = new Set(["veranda", "cageTools", "phTint", "lightsDim", "kidBox"]);   // 화면 전체에 덮이는 것들은 그대로
const vrLayers = () => { const c = $("cage"); return c ? [...c.children].filter(e => !VR_STAY.has(e.id)) : []; };
function vrPos(p, anim) {   // p: 0 = 방, 1 = 텃밭
  const v = $("veranda"), c = $("cage"); if (!v || !c) return;
  const W = c.clientWidth, tr = anim ? "translate .42s cubic-bezier(.25,.8,.25,1)" : "none";
  v.style.transition = tr; v.style.translate = `${Math.round((1 - p) * W)}px 0`;
  vrLayers().forEach(e => { e.style.transition = tr; e.style.translate = p ? `${Math.round(-p * W)}px 0` : ""; });
  c.classList.toggle("vrAnim", !!anim); if (p) c.style.setProperty("--vrX", Math.round(-p * W) + "px"); else c.style.removeProperty("--vrX");   // 벽 무늬도 같이
}
function vrSlideTo(to, from) {
  const v = $("veranda"); if (!v) return;
  clearTimeout(vrSlideTo.t);
  const done = () => { const c = $("cage"); c?.classList.remove("vrAnim"); c?.style.removeProperty("--vrX"); vrLayers().forEach(e => { e.style.transition = ""; e.style.translate = ""; }); v.style.transition = ""; v.style.translate = ""; v.hidden = !to; };
  if (from == null || matchMedia("(prefers-reduced-motion:reduce)").matches) { done(); return; }
  v.hidden = false; vrPos(from, false); void v.offsetWidth;
  requestAnimationFrame(() => { vrPos(to, true); vrSlideTo.t = setTimeout(done, 450); });
}
function setPlace(v, from) {
  if (v && !vrUnlocked()) { openModal("🌱 텃밭", `<div class="babyHi"><p class="mnote">🔒 <b>Lv.${VR_LV}</b>이 되면 텃밭이 열려요!<br>텃밭에서 해바라기를 키울 수 있어요 🌻</p><div class="mrow"><button class="go" id="vrOk">알겠어</button></div></div>`); $("vrOk").onclick = closeModal; return; }
  if (v && editing) setEditing(false);
  const was = onVeranda; onVeranda = !!v; document.body.classList.toggle("onVer", onVeranda);
  vrSlideTo(onVeranda ? 1 : 0, was === onVeranda ? null : (from ?? (was ? 1 : 0)));   // v60-6: 방 · 텃밭이 같이 옆으로 밀리기
  $("cVerDeco").hidden = !onVeranda;
  $("cVer").setAttribute("aria-label", onVeranda ? "방으로 돌아가기" : "텃밭 가기");
  if (onVeranda) { if (!S.vrOpen) { S.vrOpen = 1; save(); } guideOnce?.("garden"); paintVeranda(); vrRain(); }
}
function potSvg(c1, c2) {   // v60-5 🌱 텃밭: 화분 → 나무 화단(흙 두둑) · 색은 화단 테두리
  return `<svg viewBox="0 0 24 14" class="vrPotSvg" aria-hidden="true" shape-rendering="crispEdges"><path d="M1 2h22v3H1z" fill="#6b4630"/><path d="M2 1h20v2H2z" fill="#8a5a3c"/><path d="M4 1h2v1H4zM11 1h2v1h-2zM17 1h2v1h-2z" fill="#a8714c"/><path d="M0 4h24v10H0z" fill="${c2}"/><path d="M1 5h22v8H1z" fill="${c1}"/><path d="M1 8h22v1H1z" fill="${c2}" opacity=".55"/><path d="M7 5h1v8H7zM16 5h1v8h-1z" fill="${c2}" opacity=".45"/><path d="M2 6h4v1H2z" fill="#fff" opacity=".35"/></svg>`;
}
function vrDecoSvg(k) {
  if (k === "chair") return `<svg viewBox="0 0 20 22" shape-rendering="crispEdges"><path d="M3 0h14v10H3z" fill="#e0a36b"/><path d="M4 1h12v8H4z" fill="#f2c08b"/><path d="M1 10h18v3H1z" fill="#c98a5a"/><path d="M2 13h2v9H2zM16 13h2v9h-2z" fill="#a8714c"/></svg>`;
  if (k === "chime") return `<span class="vrPin"><svg class="vrPinW" viewBox="0 0 16 16" shape-rendering="crispEdges"><path d="M8 0h4v4H8z" fill="#ff8fa3"/><path d="M8 4h4v4H8z" fill="#ffc2cd"/><path d="M12 8h4v4h-4z" fill="#7fc8ff"/><path d="M8 8h4v4H8z" fill="#c2e4ff"/><path d="M4 12h4v4H4z" fill="#ffd45a"/><path d="M4 8h4v4H4z" fill="#ffe9a8"/><path d="M0 4h4v4H0z" fill="#8ed97a"/><path d="M4 4h4v4H4z" fill="#c8f0bc"/><path d="M7 7h2v2H7z" fill="#fff"/></svg><i class="vrPinS"></i></span>`;
  if (k === "can") return `<svg viewBox="0 0 24 18" shape-rendering="crispEdges"><path d="M5 5h12v12H5z" fill="#7fb6f0"/><path d="M6 6h3v9H6z" fill="#b9dbff"/><path d="M17 7h4v2h-4zM20 4h3v4h-3z" fill="#4f8fd6"/><path d="M7 1h8v2H7zM7 3h2v2H7zM13 3h2v2h-2z" fill="#4f8fd6"/></svg>`;
  return "";
}
function paintVeranda() {
  const v = $("veranda"); if (!v || !S) return;
  const g = gd(), td = dayKey(), ph = dayPhase(), vr = vrS(), on = new Set(vr.on || []);
  const pot = VR_POTS.find(p => p[0] === vr.pot) || VR_POTS[0];
  const wx = WX === "rain" || WX === "storm" ? "rain" : WX === "snow" ? "snow" : WX === "cloudy" || WX === "fog" ? "cloud" : "";
  const cells = [];
  for (let i = 0; i < GD_MAX; i++) {
    if (i < g.n) {
      const p = g.plots[i], st = !p ? "empty" : gdRipe(p) ? "ripe" : p.w === td ? "wet" : "dry";
      const tag = st === "empty" ? `<small>🌱 심기</small>` : st === "ripe" ? `<small class="r">수확!</small>` : st === "dry" ? `<small class="d">💧 물</small>` : `<small class="w">${p.g}/${GD_DAYS}일</small>`;
      cells.push(`<button class="vrPot ${st}" data-vp="${i}"><span class="vrPlant">${prop(gdStage(p))}</span>${potSvg(pot[3], pot[4])}${tag}</button>`);
    } else cells.push(i === g.n ? `<button class="vrPot lock" data-vx="1" aria-label="밭 칸 사기 🌻${GD_COST[i + 1]}"><span class="vrPlus">＋</span><small class="buy">🌻${GD_COST[i + 1]}</small></button>`
      : `<button class="vrPot lock later" data-vl="1" aria-label="앞 칸 먼저"><span class="vrPlus">🔒</span><small>🌻${GD_COST[i + 1]}</small></button>`);   // v58-18: 기본 3칸 + 나머지 3칸은 차례로 사기
  }
  v.className = `veranda ph-${ph}${wx ? " wx-" + wx : ""}${icyNow() ? " icy" : ""}`;
  v.innerHTML = `<div class="vrSky">${ph === "n" ? `<i class="vrStars"></i>${wx ? "" : `<i class="vrMoon"></i>`}` : wx === "rain" || wx === "snow" ? "" : `<i class="vrSun"></i>`}${wx === "cloud" || wx === "rain" ? `<i class="vrCloud c1"></i><i class="vrCloud c2"></i>` : ""}</div>
    ${on.has("lights") ? `<div class="vrLights">${"<i></i>".repeat(11)}</div>` : ""}
    ${on.has("chime") ? `<div class="vrChime">${vrDecoSvg("chime")}</div>` : ""}
    <div class="vrHills"></div><div class="vrFence"></div><div class="vrGround"></div>
    ${on.has("chair") ? `<div class="vrChair">${vrDecoSvg("chair")}</div>` : ""}
    ${on.has("can") ? `<div class="vrCan">${vrDecoSvg("can")}</div>` : ""}
    ${wx === "rain" ? `<div class="vrRain"></div>` : wx === "snow" ? `<div class="vrSnow"></div>` : ""}
    ${ph === "n" ? `<div class="vrFlies">${"<i></i>".repeat(6)}</div>` : ""}
    <div class="vrTop"><span>🌼 꽃 <b>${S.flowers || 0}</b></span>${ph === "n" ? `<span>🌙 밤에 수확하면 꽃 +1</span>` : wx === "rain" ? `<span>🌧 비 오는 날은 물이 저절로</span>` : ""}</div>
    <div class="vrPots">${cells.join("")}</div>`;
  v.querySelectorAll("[data-vp]").forEach(b => b.onclick = () => {
    const i = +b.dataset.vp, p = g.plots[i];
    if (!p) return gdPlant(i);
    if (gdRipe(p)) return gdHarvest(i);
    if (p.w !== td) { gdWater(i); vrWaterFx(i); return; }
    toast("💧 오늘은 촉촉해 · 내일 또 물 주자");
  });
  v.querySelector("[data-vx]")?.addEventListener("click", gdExpand);
  v.querySelectorAll("[data-vl]").forEach(b => b.onclick = () => toast("앞 칸부터 차례로 살 수 있어"));
}
function vrWaterFx(i) {   // v60-7 💧 물 줄 때 식물 오른쪽 위에서 물뿌리개가 기울어지며 물 뿌리기
  const b = document.querySelector(`#veranda [data-vp="${i}"]`); if (!b) return;
  const fx = document.createElement("span"); fx.className = "vrWFx"; fx.setAttribute("aria-hidden", "true");
  fx.innerHTML = `<span class="vrWCan">${vrDecoSvg("can")}</span>${"<i></i>".repeat(7)}`;
  b.appendChild(fx); setTimeout(() => fx.remove(), 1500);
}
function openVrShop() {
  const vr = vrS(), own = new Set(vr.own), on = new Set(vr.on), pots = new Set(vr.pots || ["terra"]);
  openModal("🪴 텃밭 꾸미기", `<p class="mnote">한 번 사면 언제든 놓고 치울 수 있어 · 🪙 코인 ${S.coins || 0}</p>
    <div class="vrShopGrid">${VR_ITEMS.map(it => `<div class="vrSI"><span class="vrSArt">${it.k === "lights" ? `<span class="vrLightsMini">${"<i></i>".repeat(5)}</span>` : vrDecoSvg(it.k)}</span><b>${it.n}</b><small>${it.d}</small>
      ${own.has(it.k) ? `<button class="${on.has(it.k) ? "ghost" : "go"}" data-vt="${it.k}">${on.has(it.k) ? "치우기" : "놓기"}</button>` : `<button class="go" data-vb="${it.k}">🪙 ${it.p}</button>`}</div>`).join("")}</div>
    <h4 class="vrSH">화단 색</h4>
    <div class="vrPotRow">${VR_POTS.map(([k, n, p, c1, c2]) => `<button class="vrPC${vr.pot === k ? " on" : ""}" data-pc="${k}">${potSvg(c1, c2)}<b>${n}</b><small>${pots.has(k) ? (vr.pot === k ? "사용 중" : "바꾸기") : `🪙 ${p}`}</small></button>`).join("")}</div>`);
  const box = $("mBody");
  box.querySelectorAll("[data-vb]").forEach(b => b.onclick = () => {
    const it = VR_ITEMS.find(x => x.k === b.dataset.vb); if ((S.coins || 0) < it.p) { toast(`코인이 ${it.p - (S.coins || 0)}개 모자라!`); return; }
    addCoins(-it.p, "veranda"); vr.own = [...new Set([...vr.own, it.k])]; vr.on = [...new Set([...vr.on, it.k])];
    addLog(`🪴 텃밭에 ${it.n} 놓았어 🪙-${it.p}`); save(true); render(); paintVeranda(); openVrShop();
  });
  box.querySelectorAll("[data-vt]").forEach(b => b.onclick = () => { const k = b.dataset.vt, s2 = new Set(vr.on); s2.has(k) ? s2.delete(k) : s2.add(k); vr.on = [...s2]; save(); paintVeranda(); openVrShop(); });
  box.querySelectorAll("[data-pc]").forEach(b => b.onclick = () => {
    const pc = VR_POTS.find(x => x[0] === b.dataset.pc); const has = (vr.pots || ["terra"]).includes(pc[0]);
    if (!has) { if ((S.coins || 0) < pc[2]) { toast(`코인이 ${pc[2] - (S.coins || 0)}개 모자라!`); return; } addCoins(-pc[2], "veranda"); vr.pots = [...new Set([...(vr.pots || ["terra"]), pc[0]])]; addLog(`🪴 ${pc[1]} 화단 색 🪙-${pc[2]}`); }
    vr.pot = pc[0]; save(true); render(); paintVeranda(); openVrShop();
  });
}
$("cVer")?.addEventListener("click", e => { e.stopPropagation(); setPlace(!onVeranda); });
$("cVerDeco")?.addEventListener("click", e => { e.stopPropagation(); S && openVrShop(); });
// 방에서 옆으로 밀면 텃밭 ↔ 방 (v60-6: 손가락 따라 두 장면이 같이 움직이기)
(() => {
  const cg = $("cage"); if (!cg) return;
  let x0 = null, y0 = 0, lock = 0, p = 0, ddx = 0;
  cg.addEventListener("touchstart", e => { if (editing || e.touches.length > 1) { x0 = null; return; } const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; lock = 0; p = onVeranda ? 1 : 0; ddx = 0; }, { passive: true });
  cg.addEventListener("touchmove", e => {
    if (x0 == null || editing) return; const t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0; ddx = dx;
    if (!lock) { if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.3) lock = 1; else if (Math.abs(dy) > 12) { lock = 2; } else return; }
    if (lock !== 1) return;
    if ((!onVeranda && dx > 0) || (onVeranda && dx < 0)) { p = onVeranda ? 1 : 0; vrPos(p, false); return; }
    if (!onVeranda && !vrUnlocked()) return;
    const W = cg.clientWidth; p = onVeranda ? Math.max(0, 1 - dx / W) : Math.min(1, -dx / W);
    clearTimeout(vrSlideTo.t); const ve = $("veranda"); if (ve.hidden) { paintVeranda(); ve.hidden = false; } vrPos(p, false);
  }, { passive: true });
  const end = () => {
    if (x0 == null) return; x0 = null; if (lock !== 1) return;
    const go = onVeranda ? p < .75 : p > .25;   // 4분의 1 넘게 밀면 넘어가기 · 아니면 제자리로
    if (go) setPlace(!onVeranda, p);
    else if (!onVeranda && !vrUnlocked() && ddx < -70) setPlace(true);   // 잠겨 있으면 안내 팝업
    else vrSlideTo(onVeranda ? 1 : 0, p);
  };
  cg.addEventListener("touchend", end, { passive: true }); cg.addEventListener("touchcancel", end, { passive: true });
})();
// Lv.3 되면 한 번 알려주기
let vrNoticeT = 0;
function vrNotice() {
  if (!S || S.vrOpen || S.vrHi || !vrUnlocked() || !$("modal").hidden || !isPhone()) return;
  S.vrHi = 1; save();
  openModal("🌱 텃밭이 열렸어!", `<div class="babyHi"><p class="mnote">방 아래 <b>새싹 버튼</b>을 누르거나 방을 <b>옆으로 밀면</b> 텃밭으로 나갈 수 있어.<br>밭에 해바라기를 심고, 매일 물을 주면 활짝 펴 🌻</p><div class="mrow"><button class="go" id="vrGo">텃밭 가 보기</button><button class="ghost" id="vrLater">나중에</button></div></div>`);
  $("vrGo").onclick = () => { closeModal(); setPlace(true); }; $("vrLater").onclick = closeModal;
}
setInterval(() => { try { vrNotice(); } catch (e) { } }, 15000);
