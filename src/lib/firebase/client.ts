'use client';

import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getFirestore, Firestore, collection, doc } from 'firebase/firestore';
import { getAuth, Auth } from 'firebase/auth';

const firebaseConfig = {
  apiKey:            process.env.NEXT_PUBLIC_FIREBASE_API_KEY!,
  authDomain:        process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN!,
  projectId:         process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!,
  storageBucket:     process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET!,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID!,
  appId:             process.env.NEXT_PUBLIC_FIREBASE_APP_ID!,
};

let clientApp: FirebaseApp;
let clientDb:  Firestore;
let clientAuth: Auth;

export function getClientApp(): FirebaseApp {
  if (clientApp) return clientApp;
  clientApp = getApps()[0] ?? initializeApp(firebaseConfig);
  return clientApp;
}

export function getClientDb(): Firestore {
  if (!clientDb) { clientDb = getFirestore(getClientApp()); }
  return clientDb;
}

export function getClientAuth(): Auth {
  if (!clientAuth) { clientAuth = getAuth(getClientApp()); }
  return clientAuth;
}

// Helpers tipados de coleção (client-side, usa tenantId do contexto)
export const clientCollections = (tenantId: string) => ({
  sessions:  () => collection(getClientDb(), `tenants/${tenantId}/sessions`),
  session:   (id: string) => doc(getClientDb(), `tenants/${tenantId}/sessions/${id}`),
  positions: (sessionId: string) => collection(getClientDb(), `tenants/${tenantId}/sessions/${sessionId}/positions`),
  results:   (sessionId: string) => collection(getClientDb(), `tenants/${tenantId}/sessions/${sessionId}/results`),
  auditLog:  (sessionId: string) => collection(getClientDb(), `tenants/${tenantId}/sessions/${sessionId}/audit_log`),
});
