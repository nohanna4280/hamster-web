# 햄찌 키우기 v6 🐹

친구들이랑 랭킹으로 겨루는 픽셀 작은 동물 키우기 (HTML/CSS/JS + Firebase, Vercel 배포)

## v6 변경점
- 햄스터 5종 리디자인: 실사풍 서 있는 체형(머리색 → 하얀 배 그라데이션, 양팔 벌린 분홍 손, 분홍 발·코)
  + 픽셀 귀여움(반짝이 눈, 볼터치, 웃는 입)

## v5 변경점
- 햄스터 5종 새로 그림: 동글동글 모찌 몸, 큰 반짝이 눈, 볼터치, ω 입, 가슴에 모은 앞발, 깔끔한 명암 (털 노이즈 제거)
- 판다 햄스터: 까만 귀 + 양옆 무늬

## v4 변경점
- 오른쪽 위 시계: 30초마다 → 1초마다 갱신 + 탭 다시 열 때 즉시 갱신 (최대 1분 늦던 문제 해결)
- 동물 그림 업그레이드: 16x14 → 32x28 (Scale2x로 둥글게), 공처럼 4단 명암 + 테두리 빛,
  눈 반짝임, ω 입·작은 코, 배 위에 모은 앞발, 털결, 고슴도치 가시 끝 색,
  정글리안·날다람쥐 등 줄무늬, 판다 흑백 무늬
- 눈 깜빡임 애니메이션, 잘 때 숨쉬기 애니메이션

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
