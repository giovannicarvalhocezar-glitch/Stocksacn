/**
 * Firebase Admin SDK — server only
 * Nunca importar em componentes client-side
 */
import { initializeApp, getApps, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore }            from 'firebase-admin/firestore';
import { getAuth, Auth }                      from 'firebase-admin/auth';

let adminApp: App;
let adminDb:  Firestore;
let adminAuth: Auth;

function getAdminApp(): App {
  if (adminApp) return adminApp;

  const existing = getApps().find(a => a.name === 'admin');
  if (existing) { adminApp = existing; return adminApp; }

  const privateKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY
    ?.replace(/\\n/g, '\n');

  if (!process.env.FIREBASE_ADMIN_CLIENT_EMAIL || !privateKey) {
    // Dev mode sem credenciais de serviço — usa emulador ou avisa
    console.warn('[Firebase Admin] Credenciais não configuradas. Use .env.local');
    adminApp = initializeApp({ projectId: process.env.FIREBASE_ADMIN_PROJECT_ID }, 'admin');
    return adminApp;
  }

  adminApp = initializeApp({
    credential: cert({
      projectId:   process.env.FIREBASE_ADMIN_PROJECT_ID!,
      clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL!,
      privateKey,
    }),
  }, 'admin');

  return adminApp;
}

export function getAdminDb(): Firestore {
  if (!adminDb) { adminDb = getFirestore(getAdminApp()); }
  return adminDb;
}

export function getAdminAuth(): Auth {
  if (!adminAuth) { adminAuth = getAuth(getAdminApp()); }
  return adminAuth;
}

// Helpers de referência tipados
export const adminCollections = {
  tenant:   (tenantId: string)                            => getAdminDb().doc(`tenants/${tenantId}`),
  users:    (tenantId: string)                            => getAdminDb().collection(`tenants/${tenantId}/users`),
  user:     (tenantId: string, userId: string)            => getAdminDb().doc(`tenants/${tenantId}/users/${userId}`),
  sessions: (tenantId: string)                            => getAdminDb().collection(`tenants/${tenantId}/sessions`),
  session:  (tenantId: string, sessionId: string)         => getAdminDb().doc(`tenants/${tenantId}/sessions/${sessionId}`),
  positions:(tenantId: string, sessionId: string)         => getAdminDb().collection(`tenants/${tenantId}/sessions/${sessionId}/positions`),
  results:  (tenantId: string, sessionId: string)         => getAdminDb().collection(`tenants/${tenantId}/sessions/${sessionId}/results`),
  result:   (tenantId: string, sessionId: string, id: string) => getAdminDb().doc(`tenants/${tenantId}/sessions/${sessionId}/results/${id}`),
  auditLog: (tenantId: string, sessionId: string)         => getAdminDb().collection(`tenants/${tenantId}/sessions/${sessionId}/audit_log`),
  config:   (tenantId: string)                            => getAdminDb().collection(`tenants/${tenantId}/config`),
};
