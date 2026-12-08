# 🖥 햄찌 데스크톱 펫 (Windows)

작업표시줄 바로 위를 내 아이가 돌아다니는 데스크톱 앱이야. (Electron)
화면은 배포된 웹의 `pet.html` 을 불러와서, 웹을 업데이트하면 펫도 같이 업데이트돼.

## 1. 준비 (처음 한 번)
1. Firebase 콘솔 → Authentication → 로그인 방법 → **익명** 사용 설정
   (펫 앱은 구글 로그인 대신 익명 로그인 + 연결 코드로 내 아이를 읽어와)
2. `config.json` 의 `site` 를 내 Vercel 주소로 바꾸기
   예) `"site": "https://hamster-web.vercel.app"`
3. Node.js 설치 (https://nodejs.org LTS)

## 2. 실행해보기
```
cd C:\hamster-web\desktop
npm install
npm start
```
오른쪽 아래 연결 창에 웹 게임의 **🖥 데스크톱 펫 → 연결 코드**를 붙여넣으면 끝!

## 3. 설치 파일(.exe) 만들기
```
npm run dist
```
→ `desktop\dist\햄찌 데스크톱 펫 Setup 1.0.0.exe` 생성
→ GitHub 저장소 → Releases → "Draft a new release" → exe 파일 올리고 Publish
  (웹의 "설치 파일 받기" 버튼이 최신 Release 페이지로 연결돼)

## 조작
- 펫 클릭: 쓰다듬기(하트) · 더블클릭: 게임 열기 · 우클릭: 메뉴
- 트레이 아이콘: 보이기/숨기기, 크기(작게/보통/크게), 항상 위, 자동 실행, 연결 코드 다시 입력, 종료
- 펫 말고 나머지 부분은 클릭이 바탕화면으로 그대로 통과해

## 참고
- 서명 안 된 앱이라 처음 설치할 때 Windows SmartScreen 경고가 뜰 수 있어 → "추가 정보 → 실행"
- `desktop/node_modules`, `desktop/dist` 는 GitHub에 올리지 마 (.gitignore 포함)
