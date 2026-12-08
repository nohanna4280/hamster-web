# 햄찌 키우기 v5 🐹

친구들이랑 랭킹으로 겨루는 픽셀 작은 동물 키우기 (HTML/CSS/JS + Firebase, Vercel 배포)

## v5 변경점
- 걷기: 좌우 뒤집기(턴) 제거 → 앞을 본 채로 뒤뚱뒤뚱 걷기, 속도 약 1/3로 느리게 + 3~9초씩 쉬기
- 📖 게임 설명서: 선반 위 빨간 책 또는 패널의 "게임 설명서" 버튼 (기본/행동/씨앗/레벨/성격/꾸미기/랭킹)
- 🎨 방 꾸미기: 레벨업하면 잠금 해제 → 놓기/치우기 (Lv2 러그, Lv3 가랜드, Lv4 쿠션, Lv5 무드등, Lv6 꽃병)
  레벨업 때 해금 알림, 데이터는 hamsters/{uid}.deco 배열에 저장
- 집·쳇바퀴·밥그릇·물병·터널·건초·연못·창문(낮/밤)·화분을 동물과 같은 모찌 픽셀 스타일로 다시 그림

## v4 변경점
- 오른쪽 위 시계: 1초마다 갱신 + 탭 다시 열 때 즉시 갱신 (최대 1분 늦던 문제 해결)
- 동물 디자인: 9종 전부 "모찌 스타일"로 직접 그림 (32x28 픽셀)
  - 동글동글 몸, 큰 반짝이 눈, 볼터치, ω 입, 가슴에 모은 앞발, 깔끔한 명암
  - 햄스터 5종(정글리안 등 줄무늬, 판다 까만 귀+옆 무늬), 기니피그(흰 무늬·늘어진 귀),
    개구리(머리 위 눈·웃는 입), 고슴도치(뾰족 가시), 날다람쥐(큰 귀·등 줄무늬·활공막)
- 눈 깜빡임, 잘 때 숨쉬기 애니메이션
- ※ 동물 디자인 수정은 버전을 올리지 않고 v4 안에서 계속 업데이트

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
