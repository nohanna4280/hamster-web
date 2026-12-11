/* v37 🗑 계정·데이터 삭제 (앱 설정 + 웹 삭제 페이지 delete.html 에서 같이 씀) */
import { GoogleAuthProvider, reauthenticateWithPopup, deleteUser } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, getDocs, deleteDoc, collection, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const SUBS = ["backups", "visits", "likes", "mail", "notes"];

// onStep(문구) 로 진행 상황을 알려줘. 실패하면 throw.
export async function wipeAccount(db, auth, onStep = () => {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const uid = user.uid;

  // 1) 본인 확인 먼저 (계정 삭제는 최근 로그인이 필요해서, 데이터 지우기 전에 확인)
  onStep("본인 확인 중이에요…");
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
  const re = await reauthenticateWithPopup(user, p);
  if (re.user.uid !== uid) throw new Error("wrong-account");

  // 2) 내 아이 문서 아래 기록들
  for (const s of SUBS) {
    onStep(`기록을 지우는 중이에요… (${s})`);
    const q = await getDocs(collection(db, "hamsters", uid, s));
    await Promise.all(q.docs.map(d => deleteDoc(d.ref)));
  }
  // 3) 광장 수다 · 문의 · 채팅 속도 기록
  onStep("광장 수다 · 문의를 지우는 중이에요…");
  for (const c of ["plaza", "inquiries", "ghostLog"]) {
    const q = await getDocs(query(collection(db, c), where("uid", "==", uid)));
    await Promise.all(q.docs.map(d => deleteDoc(d.ref)));
  }
  await deleteDoc(doc(db, "plazaRate", uid)).catch(() => {});
  // v38: 공개 요약 · 친구 코드 · 친구 신청
  onStep("친구 정보를 지우는 중이에요…");
  try { const me = await getDoc(doc(db, "hamsters", uid)); const code = me.exists() ? me.data().code : null; if (code) await deleteDoc(doc(db, "codes", code)).catch(() => {}); } catch (e) { }
  for (const f of ["from", "to"]) {
    const q = await getDocs(query(collection(db, "freq"), where(f, "==", uid))).catch(() => ({ docs: [] }));
    await Promise.all(q.docs.map(d => deleteDoc(d.ref).catch(() => {})));
  }
  await deleteDoc(doc(db, "pub", uid)).catch(() => {});
  await deleteDoc(doc(db, "invites", uid)).catch(() => {});   // v41 친구 초대 기록
  try {                                                          // v44 🎨 콘테스트에 낸 방 · 투표 기록
    const cs = await getDocs(collection(db, "contest"));
    await Promise.all(cs.docs.flatMap(c => [deleteDoc(doc(db, "contest", c.id, "e", uid)).catch(() => {}), deleteDoc(doc(db, "contest", c.id, "v", uid)).catch(() => {})]));
  } catch (e) { }
  // 4) 내 아이(게임 데이터)
  onStep("게임 데이터를 지우는 중이에요…");
  await deleteDoc(doc(db, "hamsters", uid));
  // 5) 로그인 계정
  onStep("로그인 계정을 지우는 중이에요…");
  await deleteUser(re.user);
  try { for (const k of Object.keys(localStorage)) if (k.includes(uid)) localStorage.removeItem(k); } catch (e) { }
  onStep("완료");
}
