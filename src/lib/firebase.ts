import { initializeApp, getApp, getApps, FirebaseApp } from "firebase/app";
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  Auth,
} from "firebase/auth";
import { getFirestore, Firestore } from "firebase/firestore";
import { getStorage, FirebaseStorage } from "firebase/storage";
import { getFunctions, Functions } from "firebase/functions";

const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;

export const firebaseConfigured =
  typeof apiKey === "string" &&
  apiKey.length > 10 &&
  !apiKey.startsWith("AIza_DEMO");

let app: FirebaseApp | null = null;
let _auth: Auth | null = null;
let _db: Firestore | null = null;
let _functions: Functions | null = null;
let _storage: FirebaseStorage | null = null;

if (firebaseConfigured) {
  try {
    app = getApps().length
      ? getApp()
      : initializeApp({
          apiKey,
          authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
          projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
          storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
          messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
          appId: import.meta.env.VITE_FIREBASE_APP_ID,
        });

    try {
      _auth = initializeAuth(app, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      });
    } catch {
      _auth = getAuth(app);
    }

    _db = getFirestore(app);
    _functions = getFunctions(app, "us-central1");
    _storage = getStorage(app);
  } catch (err) {
    console.error("Error al inicializar Firebase:", err);
  }
}

export const auth = _auth;
export const db = _db;
export const functions = _functions;
export const storage = _storage;
