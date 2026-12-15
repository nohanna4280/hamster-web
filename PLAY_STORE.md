# 📱 햄찌 키우기 — 플레이 스토어 출시 가이드

- 패키지 이름: **com.nohanna.hamzzi** (한 번 정하면 못 바꿈)
- 사이트: https://hamzzi-pet.web.app
- 방식: TWA (웹을 그대로 앱으로 감싸기) · Bubblewrap 으로 AAB 만들기

---

## 0. 가장 먼저: 비공개 테스트 12명 × 14일
2023년 11월 이후 만든 **개인** 개발자 계정은 비공개 테스트(테스터 12명 이상, 14일 연속)를 해야 프로덕션 출시 신청이 열려요.
→ 앱 만들기(2번) 끝나면 바로 비공개 테스트부터 올리기.

## 1. 준비물 (Windows)
1. Node.js LTS
2. Bubblewrap: `npm i -g @bubblewrap/cli`
3. JDK 17 · Android SDK → `bubblewrap doctor` 실행하면 없을 때 자동으로 받을지 물어봐요 (예)

## 2. 앱(AAB) 만들기
```
mkdir C:\hamzzi-twa
cd C:\hamzzi-twa
bubblewrap init --manifest https://hamzzi-pet.web.app/manifest.webmanifest
```
물어보는 것 (repo 의 `twa/twa-manifest.json` 과 같은 값):
| 질문 | 답 |
|---|---|
| Domain | hamzzi-pet.web.app |
| URL path | /?app=1 |
| Application name / Short name | 햄찌 키우기 |
| Application ID (패키지) | com.nohanna.hamzzi |
| Display mode | standalone |
| Orientation | portrait |
| Status bar color | #FF9F8C |
| Splash screen color | #FFE9DF |
| Notifications | Yes |
| Key store | 새로 만들기 → 파일 `android.keystore`, alias `hamzzi` |

```
bubblewrap build
```
→ `app-release-bundle.aab` (플레이 콘솔에 올릴 파일) · `app-release-signed.apk` (내 폰 테스트용)

⚠️ `android.keystore` 와 비밀번호는 **절대 잃어버리면 안 돼요** (구글 드라이브 등 2곳에 백업). git 에는 올리지 않기.

업데이트할 때: 웹은 `firebase deploy --only hosting` 만 하면 앱에도 바로 반영돼요 (git push 는 기록 보관용). 앱 껍데기(아이콘·이름 등)를 바꿀 때만 `twa-manifest.json` 의 appVersionCode 를 +1 하고 `bubblewrap update` → `bubblewrap build`.

## 3. 주소창 없애기 (assetlinks.json)
1. 플레이 콘솔에 AAB 올린 뒤 → **설정 → 앱 무결성 → 앱 서명** → "앱 서명 키 인증서"의 **SHA-256** 복사
2. 내 업로드 키 SHA-256: `bubblewrap fingerprint list` 또는 `keytool -list -v -keystore android.keystore -alias hamzzi`
3. `.well-known/assetlinks.json` 의 `sha256_cert_fingerprints` 에 **둘 다** 넣고 firebase deploy --only hosting
4. 확인: https://hamzzi-pet.web.app/.well-known/assetlinks.json 이 열리면 OK

## 4. 로그인 확인
- 앱에서는 구글 로그인이 페이지 이동(redirect) 방식으로 동작 (v53)
- 안 되면: Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → OAuth 웹 클라이언트 → 승인된 리디렉션 URI 에
  `https://hamzzi-pet.web.app/__/auth/handler` 있는지 확인
- Firebase 콘솔 → Authentication → 승인된 도메인에 `hamzzi-pet.web.app` 있는지 확인 (추가 사이트는 자동으로 안 들어가요)

---

## 5. 스토어 등록정보

**앱 이름 (30자)**: 햄찌 키우기

**간단한 설명 (80자)**
> 친구들이랑 같이 키우는 픽셀 햄스터! 방 꾸미고, 낚시하고, 도시로 놀러 가요 🐹

**자세한 설명 (4000자)**
> 🐹 나만의 픽셀 햄찌를 키워보세요!
>
> 골든 햄스터부터 토끼, 고슴도치, 다람쥐까지 — 마음에 드는 아이를 입양하고 이름을 지어 주세요.
> 밥을 주고, 쓰다듬고, 청소해 주면 무럭무럭 자라요.
>
> 🏠 우리 집 꾸미기
> 가구 · 벽지 · 바닥 · 러그를 골라 나만의 방을 꾸며요. 가구 색도 바꿀 수 있어요.
>
> 🎀 옷 입히기
> 모자 · 안경 · 목도리 · 직업 옷까지! 매주 바뀌는 한정 상점도 있어요.
>
> 🎣 낚시 & 수족관
> 바다 · 숲 · 광장에서 물고기를 낚고 도감을 채워요. 잡은 물고기는 수족관에 넣어 구경해요. 주말엔 낚시 대회!
>
> 🏙 햄찌 도시
> 가구점 · 옷가게 · 은행 · 동물병원 · 알바 구인소 · 오락실… 도시를 돌아다니며 놀아요.
>
> 👫 친구랑 같이
> 친구 코드로 친구를 추가하고, 서로의 방에 놀러 가고, 선물을 주고받아요. 광장에서 수다도 떨어요.
>
> 🎫 매달 새로운 시즌 패스 · 📔 일기장 · 📸 성장 앨범 · 📖 주민 이야기
>
> 광고 없이, 무료로 즐길 수 있어요.

**카테고리**: 게임 → 시뮬레이션 (또는 캐주얼)
**태그 추천**: 펫 키우기, 픽셀, 귀여운, 꾸미기

**그래픽** (`store/` 폴더로 따로 보냄)
- 앱 아이콘 512×512 PNG
- 그래픽 이미지 1024×500
- 휴대전화 스크린샷 1080×1920 × 4장 (실제 폰에서 찍은 걸로 바꿔도 좋아요)

---

## 6. 앱 콘텐츠 (정책) 답변 메모

**개인정보처리방침**: https://hamzzi-pet.web.app/privacy.html

**앱 액세스 권한**: 구글 로그인 필요 → "모든 기능 사용에 로그인 필요" + 심사용 안내 (구글 계정으로 누구나 가입 가능하다고 적기)

**광고**: 없음

**콘텐츠 등급 (IARC 설문)**
- 폭력 · 공포 · 성적 · 도박 · 약물: 없음
- 사용자 간 소통: **있음** (광장 수다 · 방명록 · 한마디) → 신고 · 차단 · 금지어 필터 있음
- 사용자 위치 공유: 없음 · 디지털 구매: 없음
→ 보통 "전체이용가 / 3세 이상 + 사용자 상호작용" 정도로 나와요

**타겟층 및 콘텐츠**: **13세 이상**만 선택 (약관이 만 14세 이상)
- "아동에게 어필할 수 있는가?" 질문이 나오면 → 귀여운 그림체라 그럴 수 있다고 답하더라도 타깃은 13+ 로 유지 · 앱 안에 만 14세 확인이 있다고 설명

**데이터 보안**
| 항목 | 수집 | 공유 | 용도 |
|---|---|---|---|
| 이메일 주소 (구글 로그인) | 예 | 아니요 | 계정 관리 |
| 이름 (구글 계정 이름) · 닉네임 | 예 | 아니요 | 앱 기능, 계정 관리 |
| 사용자 ID (Firebase UID) | 예 | 아니요 | 앱 기능 |
| 기타 사용자 제작 콘텐츠 (광장 수다·방명록·문의) | 예 | 아니요 | 앱 기능 |
| 앱 활동 (게임 기록) | 예 | 아니요 | 앱 기능 |
| 위치 · 연락처 · 사진 · 결제 | 아니요 | | |
- 전송 중 암호화: 예 (HTTPS · Firebase)
- 데이터 삭제 요청: 예 → https://hamzzi-pet.web.app/delete.html (앱 안: 설정 → 계정·데이터 삭제)
- 날씨는 서울 고정 좌표로 Open-Meteo 에서 받아서 사용자 위치를 쓰지 않음

**계정 삭제 URL**: https://hamzzi-pet.web.app/delete.html

**정부 앱 / 금융 / 건강**: 해당 없음

---

## 7. 출시 후 할 일
- `app.js` 의 `STORE_URL` 에 플레이 스토어 주소 넣기 (⭐ 리뷰 요청이 스토어로 연결돼요)
- 큰 업데이트 배포 후 필요하면 운영자 메뉴 🛠 → 📲 최소 버전 설정
