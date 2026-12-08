# 햄찌 키우기 🐹

친구들이랑 랭킹으로 겨루는 픽셀 햄스터 키우기 웹 (HTML/CSS/JS + Firebase, Vercel 배포)

## 파일 구조
```
hamster-web/
├─ index.html          화면
├─ style.css           스타일
├─ app.js              게임 로직 + Firebase 연동
├─ firebase-config.js  Firebase 설정값 (직접 채우기)
└─ firestore.rules     Firestore 보안 규칙
```

## 1. Firebase 설정
1. Firebase 콘솔에서 새 프로젝트 만들기
2. **Authentication → 로그인 방법 → 익명** 사용 설정
3. **Firestore Database** 만들기 (프로덕션 모드)
4. Firestore **규칙** 탭에 `firestore.rules` 내용 붙여넣고 게시
5. 프로젝트 설정 → 내 앱 → 웹 앱 추가 → config 값을 `firebase-config.js`에 붙여넣기
6. Authentication → 설정 → **승인된 도메인**에 Vercel 도메인(`xxx.vercel.app`) 추가

## 2. 로컬 실행
ES 모듈이라 파일 더블클릭으로는 안 열려. VS Code **Live Server**로 열거나:
```
npx serve .
```

## 3. Vercel 배포
GitHub에 올리고 Vercel에서 Import → Framework: **Other**, 빌드 설정 없이 그대로 Deploy

## 데이터 구조
`hamsters/{uid}`
| 필드 | 설명 |
|---|---|
| owner | 주인 닉네임 |
| name, breed | 햄찌 이름, 종류 (golden/jungle/choco/panda/pudding) |
| hunger, happy, clean, energy | 상태 0~100 |
| seeds, exp | 해바라기씨, 누적 경험치 (랭킹 기준) |
| born, last, lastDaily, sleeping | 태어난 시각, 마지막 갱신, 출석일, 자는 중 |

## 참고
- 익명 로그인이라 **브라우저마다 다른 햄찌**가 돼 (캐시 지우면 새로 시작)
- 점수는 클라이언트에서 계산해서 저장하는 구조라 친구끼리 재미용
