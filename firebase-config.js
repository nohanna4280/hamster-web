// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyDuqNYgmVjWshsArQ5zFzYJ6jB19-gLr2k",
  authDomain: "hamster-web.firebaseapp.com",
  projectId: "hamster-web",
  storageBucket: "hamster-web.firebasestorage.app",
  messagingSenderId: "67074809255",
  appId: "1:67074809255:web:39499b65b43e5ca6712a82",
  measurementId: "G-BZ1SXRCTXE"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);