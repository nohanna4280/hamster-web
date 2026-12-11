// Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹) 에서 복사한 값
export const firebaseConfig = {
  apiKey: "AIzaSyDuqNYgmVjWshsArQ5zFzYJ6jB19-gLr2k",
  authDomain: "hamster-web.firebaseapp.com",
  projectId: "hamster-web",
  storageBucket: "hamster-web.firebasestorage.app",
  messagingSenderId: "67074809255",
  appId: "1:67074809255:web:39499b65b43e5ca6712a82",
  measurementId: "G-BZ1SXRCTXE"
};

// 개발자 테스트 메뉴(동물 바꾸기 등)를 볼 수 있는 구글 계정 이메일
export const devEmails = ["hannano7278@gmail.com"];

// v39 🛡 App Check (선택): reCAPTCHA 사이트 키를 넣으면 켜져. 비워두면 꺼진 상태.
//  - reCAPTCHA v3 키면 appCheckType = "v3", reCAPTCHA Enterprise 키면 "enterprise"
export const appCheckKey = "";
export const appCheckType = "v3";
