import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

const first = getApps().length === 0;

export const firebaseApp: FirebaseApp = first ? initializeApp(firebaseConfig) : getApp();

export const auth: Auth = getAuth(firebaseApp);
export const db: Firestore = getFirestore(firebaseApp);

/** 手もとのエミュレータで動かすときのホスト (例: 127.0.0.1)。本番ビルドでは設定しない */
export const EMULATOR = process.env.NEXT_PUBLIC_FIREBASE_EMULATOR ?? "";
if (first && EMULATOR) {
  connectAuthEmulator(auth, `http://${EMULATOR}:9095`, { disableWarnings: true });
  connectFirestoreEmulator(db, EMULATOR, 8085);
  if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") void import("./dev-login").then((m) => m.installDevLogin(auth));
}
