#!/usr/bin/env tsx
/**
 * scripts/migrate-passwords.ts
 *
 * Migra senhas em texto plano do sistema legado para bcrypt.
 * Roda UMA VEZ e é idempotente (ignora usuários já migrados).
 *
 * Uso:
 *   npm run migrate:passwords
 *
 * Requer: FIREBASE_ADMIN_* configurado no .env.local
 */

import 'dotenv/config';
import { initializeApp, cert }    from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import bcrypt                     from 'bcryptjs';

// ── Init Firebase Admin ───────────────────────────────────────────────────────
const app = initializeApp({
  credential: cert({
    projectId:   process.env.FIREBASE_ADMIN_PROJECT_ID!,
    clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL!,
    privateKey:  process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, '\n')!,
  }),
}, 'migrate');

const db = getFirestore(app);

const TENANT_ID   = 'afericao-estoque-default'; // tenant padrão do sistema legado
const BCRYPT_COST = 12;

// ── Migração ──────────────────────────────────────────────────────────────────
async function migratePasswords() {
  console.log('🔐 Iniciando migração de senhas...\n');

  // 1. Cria tenant padrão se não existir
  const tenantRef = db.doc(`tenants/${TENANT_ID}`);
  const tenantSnap = await tenantRef.get();
  if (!tenantSnap.exists) {
    await tenantRef.set({
      name:      'Aferição de Estoque',
      slug:      'afericao',
      plan:      'starter',
      settings:  { timezone: 'America/Sao_Paulo', locale: 'pt-BR' },
      createdAt: new Date(),
    });
    console.log(`✅ Tenant criado: ${TENANT_ID}`);
  }

  // 2. Lê usuários da coleção LEGADA (raiz)
  const legacySnap = await db.collection('users').get();
  console.log(`📋 Encontrados ${legacySnap.size} usuários na coleção legada\n`);

  let migrated  = 0;
  let skipped   = 0;
  let errors    = 0;

  for (const legacyDoc of legacySnap.docs) {
    const data = legacyDoc.data();
    const email = data.email ?? '';

    try {
      // Verifica se já existe no novo tenant
      const newRef    = db.collection(`tenants/${TENANT_ID}/users`).doc(legacyDoc.id);
      const newSnap   = await newRef.get();

      if (newSnap.exists && newSnap.data()?.passwordHash) {
        console.log(`  ⏭  ${email} — já migrado, pulando`);
        skipped++;
        continue;
      }

      // Valida que tem senha em texto plano para migrar
      if (!data.pass) {
        console.log(`  ⚠️  ${email} — sem campo 'pass', pulando`);
        skipped++;
        continue;
      }

      // Hash da senha
      console.log(`  🔄 ${email} — gerando bcrypt hash...`);
      const passwordHash = await bcrypt.hash(data.pass, BCRYPT_COST);

      // Cria usuário no novo path multi-tenant
      await newRef.set({
        tenantId:     TENANT_ID,
        name:         data.name         ?? 'Usuário',
        email:        email.toLowerCase(),
        passwordHash,                        // bcrypt — seguro
        role:         data.role         ?? 'operator',
        status:       data.status       ?? 'pending',
        warehouseIds: data.warehouseIds ?? [],
        createdAt:    data.createdAt    ?? new Date(),
        metadata:     { loginCount: 0 },
      });

      // Remove campo 'pass' inseguro do documento legado
      await legacyDoc.ref.update({ pass: FieldValue.delete() });

      console.log(`  ✅ ${email} — migrado com sucesso`);
      migrated++;

    } catch (err) {
      console.error(`  ❌ ${email} — erro:`, err);
      errors++;
    }
  }

  console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Migração concluída:
  ✅ Migrados:  ${migrated}
  ⏭  Pulados:   ${skipped}
  ❌ Erros:     ${errors}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Próximos passos:
  1. Teste login com um usuário migrado
  2. Se OK, remova a coleção 'users' legada do Firestore
  3. Atualize as Firestore Rules para o novo path
  `);

  process.exit(errors > 0 ? 1 : 0);
}

migratePasswords().catch(err => {
  console.error('Erro fatal:', err);
  process.exit(1);
});
