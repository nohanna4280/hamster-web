# 햄찌 키우기 v3 🐹

친구들이랑 랭킹으로 겨루는 픽셀 작은 동물 키우기 (HTML/CSS/JS + Firebase, Vercel 배포)

## v3 변경점
- 익명 로그인 → **구글 로그인** (폰/PC 어디서든 같은 아이), 헤더에 내 이름 + 로그아웃
- 입양할 때 닉네임 칸에 구글 이름 자동 입력 (수정 가능)
- **기니피그** 추가 (간식 🥕, 쳇바퀴 대신 당근 달리기 미니게임)
- 카테고리 이름: 특이한 동물 → **🐾 다른 동물** (기니피그·개구리·고슴도치·날다람쥐)

## Firebase 설정
1. Authentication → 로그인 방법 → **Google** 사용 설정 (지원 이메일 선택). 익명은 꺼도 됨
2. Authentication → 설정 → 승인된 도메인에 `xxx.vercel.app` 추가 (localhost는 기본 포함)
3. Firestore 만들고 `firestore.rules` 게시
4. 웹 앱 config → `firebase-config.js`
5. GitHub push → Vercel Import (Framework: Other)

비용: Spark(무료) 요금제에서 구글 로그인은 월 활성 사용자 5만 명까지 무료.

## 데이터 `hamsters/{uid}`
owner, name, breed(golden/jungle/choco/panda/pudding/guinea/frog/hedgehog/sugar), trait,
hunger, happy, clean, energy, seeds, exp, born, last, lastDaily, sleeping, log[]

※ 익명 로그인 때 만든 아이는 uid가 달라서 안 이어짐 (Firestore에서 지워도 됨)
