# 📱 햄찌 키우기 안드로이드 앱 (Capacitor)

- 패키지: **com.nohanna.hamzzi**
- 앱은 껍데기만 갖고 있고, 게임 화면은 https://hamzzi-pet.web.app 을 불러와요
  → 게임 수정은 지금처럼 `firebase deploy --only hosting` 만 하면 앱에도 바로 반영
  → 앱 껍데기(로그인·광고·결제 같은 네이티브 기능, 아이콘)를 바꿀 때만 새로 빌드해서 플레이 콘솔에 올려요

---

## 1. 처음 한 번: 준비
1. **Android Studio** 설치 (JDK 포함) → 처음 실행해서 SDK 설치까지 끝내기
2. Node.js 는 이미 있음

## 2. 처음 한 번: 프로젝트 만들기 (PowerShell)
```
cd C:\hamster-web\android-app
npm install @capacitor/core @capacitor/android @capacitor/splash-screen @capacitor-firebase/authentication firebase
npm install -D @capacitor/cli
npx cap add android
```
→ `android` 폴더가 생겨요 (Android Studio 프로젝트)

## 3. 처음 한 번: 네이티브 구글 로그인 설정
1. `android\variables.gradle` 을 열어서 `ext {` 바로 아래에 한 줄 추가
   ```
   rgcfaIncludeGoogle = true
   ```
2. 디버그 키 SHA-1 확인
   ```
   cd C:\hamster-web\android-app\android
   .\gradlew signingReport
   ```
   → `Variant: debug` 의 **SHA1** 복사
3. Firebase 콘솔 → 프로젝트 설정 → 내 앱 → **앱 추가 → Android**
   - 패키지 이름: `com.nohanna.hamzzi`
   - 앱 닉네임: 햄찌 키우기
   - 디버그 서명 인증서 SHA-1: 2번에서 복사한 값
   - **google-services.json 다운로드** → `C:\hamster-web\android-app\android\app\` 에 넣기
4. 동기화
   ```
   cd C:\hamster-web\android-app
   npx cap sync android
   ```

## 4. 내 폰에서 테스트
1. 폰: 설정 → 휴대전화 정보 → 소프트웨어 정보 → 빌드번호 7번 톡톡 → 개발자 옵션 → **USB 디버깅 켜기**
2. 폰을 USB 로 연결
3. `npx cap open android` → Android Studio 에서 ▶ Run
4. 확인: 로그인 버튼 → **휴대폰의 구글 계정 고르는 창**이 뜨고 → 내 햄찌가 나오면 성공

## 5. 플레이 콘솔에 올릴 파일(AAB) 만들기
1. Android Studio → Build → **Generate Signed App Bundle or APK** → Android App Bundle
2. Key store → **Create new** → `C:\hamzzi-keys\upload.jks` (비밀번호 · alias `upload`)
   - ⚠️ 이 파일과 비밀번호는 절대 잃어버리면 안 돼요 (구글 드라이브 등 2곳 백업) · git 에 올리지 않기
3. release 로 빌드 → `android\app\release\app-release.aab`
4. 버전 올릴 때: `android\app\build.gradle` 의 `versionCode` +1, `versionName` 변경

## 6. ⚠️ 플레이에서 받은 앱도 로그인되게 (중요)
플레이 스토어는 앱을 **구글의 키로 다시 서명**해요. 그 키를 Firebase 에 안 넣으면 스토어에서 받은 앱은 로그인이 안 돼요.
1. 업로드 키 SHA-1: `keytool -list -v -keystore C:\hamzzi-keys\upload.jks -alias upload`
2. 플레이 콘솔 → 앱 → 설정 → **앱 무결성 → 앱 서명** → "앱 서명 키 인증서"의 **SHA-1**
3. Firebase 콘솔 → 프로젝트 설정 → Android 앱 → **디지털 지문 추가** 로 위 두 개 모두 추가 (디버그까지 총 3개)
4. google-services.json 다시 받아서 바꾸고 `npx cap sync android` → 다시 빌드

## 7. 다음 단계 (이 껍데기에 붙일 것)
- 🎬 보상형 광고 (AdMob) → `@capacitor-community/admob` · AdMob 앱 ID 필요
- 💳 유료 시즌패스 (Google Play 결제) + 서버 확인 (Cloud Functions)
- 🔔 앱 알림 (FCM)
