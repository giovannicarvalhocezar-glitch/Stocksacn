/**
 * modules/tenancy/tenant.service.ts
 */
import { getAdminDb, adminCollections } from '@/lib/firebase/admin';
import type { Tenant, Warehouse }       from '@/lib/types';
import { nanoid }                       from 'nanoid';
import { FieldValue }                   from 'firebase-admin/firestore';

// ── Resolver tenant ───────────────────────────────────────────────────────────
export async function resolveTenantBySlug(slug: string): Promise<Tenant | null> {
  const snap = await getAdminDb()
    .collection('tenants')
    .where('slug', '==', slug)
    .limit(1)
    .get();

  if (snap.empty) return null;
  return { id: snap.docs[0].id, ...snap.docs[0].data() } as Tenant;
}

export async function getTenant(tenantId: string): Promise<Tenant | null> {
  const snap = await adminCollections.tenant(tenantId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...snap.data() } as Tenant;
}

// ── Criar tenant (onboarding de novo cliente) ─────────────────────────────────
export async function createTenant(data: {
  name: string;
  slug: string;
  plan?: Tenant['plan'];
}): Promise<Tenant> {
  const tenantId = nanoid(12);

  const tenant: Omit<Tenant, 'id'> = {
    name: data.name,
    slug: data.slug.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
    plan: data.plan ?? 'trial',
    settings: {
      timezone: 'America/Sao_Paulo',
      locale:   'pt-BR',
    },
    createdAt: new Date() as any,
  };

  await adminCollections.tenant(tenantId).set(tenant);

  // Cria depósito padrão
  await createWarehouse(tenantId, {
    name: 'Depósito Principal',
    code: 'DP01',
    areas: ['A', 'B', 'C'],
  });

  return { id: tenantId, ...tenant };
}

// ── Warehouse ─────────────────────────────────────────────────────────────────
export async function createWarehouse(
  tenantId: string,
  data: { name: string; code: string; areas?: string[] }
): Promise<Warehouse> {
  const id = nanoid(8);
  const warehouse: Omit<Warehouse, 'id'> = {
    tenantId,
    name:      data.name,
    code:      data.code.toUpperCase(),
    areas:     data.areas ?? [],
    active:    true,
    createdAt: new Date() as any,
  };

  await getAdminDb()
    .doc(`tenants/${tenantId}/warehouses/${id}`)
    .set(warehouse);

  return { id, ...warehouse };
}

export async function listWarehouses(tenantId: string): Promise<Warehouse[]> {
  const snap = await getAdminDb()
    .collection(`tenants/${tenantId}/warehouses`)
    .where('active', '==', true)
    .get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as Warehouse));
}

// ── Seed dados demo (onboarding) ──────────────────────────────────────────────
export async function seedDemoData(tenantId: string, adminUserId: string): Promise<string> {
  const db = getAdminDb();
  const batch = db.batch();

  // Sessão demo
  const sessionId = 'demo-session';
  batch.set(db.doc(`tenants/${tenantId}/sessions/${sessionId}`), {
    id: sessionId, tenantId,
    warehouseId: 'default',
    name: '📦 Inventário Demo — Explore o sistema',
    type: 'full', status: 'open',
    totalPositions: 10, countedPositions: 7,
    okPositions: 6, divergentPositions: 1,
    createdBy: adminUserId,
    createdAt: new Date(), startedAt: new Date(),
    slaBreached: false,
    operatorIds: [adminUserId],
    settings: { requireQR: false, allowManualEntry: true, divergenceThreshold: 5 },
  });

  const DEMO = [
    '1PP0-C0101','1PP0-C0201','1PP0-C0301','1PP0-C0401','1PP0-C0501',
    '1PP0-C0601','1PP0-C0701','1PP0-C0801','1PP0-C0901','1PP0-C1001',
  ];

  for (let i = 0; i < DEMO.length; i++) { const code = DEMO[i];
    batch.set(db.doc(`tenants/${tenantId}/sessions/${sessionId}/positions/${code}`), {
      id: code, sessionId, code, sortOrder: i,
      status: i < 7 ? 'counted' : 'pending',
      importedAt: new Date(),
    });
  }

  // 7 resultados demo
  const demoResults = [
    { pos:'1PP0-C0101', status:'ok',       quantity:28, delta:0  },
    { pos:'1PP0-C0201', status:'ok',       quantity:18, delta:0  },
    { pos:'1PP0-C0301', status:'ok',       quantity:61, delta:0  },
    { pos:'1PP0-C0401', status:'ok',       quantity:115,delta:0  },
    { pos:'1PP0-C0501', status:'ok',       quantity:7,  delta:0  },
    { pos:'1PP0-C0601', status:'ok',       quantity:9,  delta:0  },
    { pos:'1PP0-C0701', status:'divergent',quantity:4,  delta:-3 },
  ];

  for (const r of demoResults) {
    const rid = nanoid(8);
    batch.set(db.doc(`tenants/${tenantId}/sessions/${sessionId}/results/${rid}`), {
      id: rid, sessionId,
      positionCode: r.pos, status: r.status,
      quantity: r.quantity, delta: r.delta,
      operatorId: adminUserId, operatorName: 'Administrador',
      countedAt: new Date(), qrScanned: false,
    });
  }

  await batch.commit();
  return `/sessions/${sessionId}`;
}

// ── Migração de tenant legacy ─────────────────────────────────────────────────
// Cria o tenant padrão para usuários que vieram do sistema antigo
export const DEFAULT_TENANT_ID = 'afericao-estoque-default';
export const DEFAULT_TENANT_SLUG = 'afericao';

export async function ensureDefaultTenant(): Promise<void> {
  const existing = await adminCollections.tenant(DEFAULT_TENANT_ID).get();
  if (existing.exists) return;

  await adminCollections.tenant(DEFAULT_TENANT_ID).set({
    name: 'Aferição de Estoque',
    slug: DEFAULT_TENANT_SLUG,
    plan: 'starter',
    settings: { timezone: 'America/Sao_Paulo', locale: 'pt-BR' },
    createdAt: new Date(),
  });

  console.log('[Migration] Tenant padrão criado:', DEFAULT_TENANT_ID);
}
