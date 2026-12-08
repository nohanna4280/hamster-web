# 햄찌 키우기 v2 🐹🐸🦔

친구들이랑 랭킹으로 겨루는 픽셀 작은 동물 키우기 (HTML/CSS/JS + Firebase, Vercel 배포)

## v2 변경점
- 첫 입장 시 **프롤로그** (비 오는 퇴근길 → 작은친구 입양센터 → 직원 대사, 타자 효과, 건너뛰기)
- 펫샵 → **입양**으로 문구 변경
- 동물 카테고리: 🐹 햄스터 5종 / ✨ 특이한 동물 (개구리, 고슴도치, 날다람쥐)
- 개구리는 테라리움(연못·이끼 바닥) + 점프 미니게임, 동물별 간식(🦗🐛🌰)
- 입양 시 랜덤 **성격** (먹보/잠꾸러기/애교쟁이/깔끔쟁이/운동광) → 능력치에 영향
- UI: 창문(낮/밤), 선반·액자, 터널·건초, 이름표, 더러움·빈 밥그릇 표시, 오늘의 기록, 시계/일차 HUD
- 랭킹: 시상대 TOP3 + 전체/햄스터/특이한 동물 필터

## 파일
```
index.html / style.css / app.js
firebase-config.js   ← Firebase 설정값 채우기
firestore.rules      ← Firestore 규칙 탭에 붙여넣기
```

## 설정
1. Firebase 프로젝트 → Authentication **익명 로그인** 켜기
2. Firestore 만들고 `firestore.rules` 게시
3. 웹 앱 config → `firebase-config.js`
4. 승인된 도메인에 `xxx.vercel.app` 추가
5. GitHub push → Vercel Import (Framework: Other)

로컬 테스트는 VS Code Live Server 또는 `npx serve .`
프롤로그 다시 보려면 개발자도구 > Application > Local Storage 에서 `seenPrologue` 삭제

## 데이터 `hamsters/{uid}`
owner, name, breed(golden/jungle/choco/panda/pudding/frog/hedgehog/sugar), trait,
hunger, happy, clean, energy, seeds, exp, born, last, lastDaily, sleeping, log[]
v1 데이터도 그대로 호환됨 (trait/log 없으면 비워서 표시)
