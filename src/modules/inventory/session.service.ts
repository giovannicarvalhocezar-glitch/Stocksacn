/**
 * modules/inventory/session.service.ts
 * CRUD de sessões de contagem com auditoria integrada
 */
import { FieldValue }        from 'firebase-admin/firestore';
import { getAdminDb, adminCollections } from '@/lib/firebase/admin';
import { nanoid }            from 'nanoid';
import type {
  Session, Position, Result, AuditLog, AuditAction,
  CreateSessionDto, SubmitResultDto, CorrectResultDto,
  AuthContext, SessionKPIs, OperatorStats,
} from '@/lib/types';

// ── Audit helper ──────────────────────────────────────────────────────────────
async function writeAuditLog(
  tenantId: string,
  sessionId: string,
  data: {
    action:     AuditAction;
    entityType: AuditLog['entityType'];
    entityId:   string;
    actor:      AuthContext;
    before?:    Record<string, unknown>;
    after?:     Record<string, unknown>;
    note?:      string;
  }
): Promise<void> {
  const log: Omit<AuditLog, 'id'> = {
    sessionId,
    action:     data.action,
    entityType: data.entityType,
    entityId:   data.entityId,
    before:     data.before,
    after:      data.after,
    actorId:    data.actor.userId,
    actorName:  data.actor.name,
    actorRole:  data.actor.role,
    timestamp:  new Date() as any,
    note:       data.note,
  };
  await adminCollections.auditLog(tenantId, sessionId).add(log);
}

// ── Sessions ──────────────────────────────────────────────────────────────────
export async function createSession(
  tenantId: string,
  actor:    AuthContext,
  dto:      CreateSessionDto
): Promise<Session> {
  const id = nanoid(16);

  const session: Omit<Session, 'id'> = {
    tenantId,
    warehouseId:        dto.warehouseId,
    name:               dto.name.trim(),
    type:               dto.type,
    status:             'draft',
    area:               dto.area,
    totalPositions:     0,
    countedPositions:   0,
    okPositions:        0,
    divergentPositions: 0,
    createdBy:          actor.userId,
    createdAt:          new Date() as any,
    slaBreached:        false,
    operatorIds:        [],
    settings: {
      requireQR:           dto.requireQR           ?? true,
      allowManualEntry:    dto.allowManualEntry    ?? true,
      divergenceThreshold: dto.divergenceThreshold ?? 5,
    },
    ...(dto.targetDate ? { targetDate: new Date(dto.targetDate) as any } : {}),
  };

  await adminCollections.session(tenantId, id).set(Object.assign({ id }, session));

  await writeAuditLog(tenantId, id, {
    action: 'session.created', entityType: 'session', entityId: id,
    actor, after: { id, ...session },
  });

  return { id, ...session };
}

export async function openSession(
  tenantId: string, sessionId: string, actor: AuthContext
): Promise<void> {
  await adminCollections.session(tenantId, sessionId).update({
    status: 'open', startedAt: new Date(),
  });
  await writeAuditLog(tenantId, sessionId, {
    action: 'session.opened', entityType: 'session', entityId: sessionId, actor,
  });
}

export async function closeSession(
  tenantId: string, sessionId: string,
  actor: AuthContext, note?: string
): Promise<void> {
  const before = (await adminCollections.session(tenantId, sessionId).get()).data();
  await adminCollections.session(tenantId, sessionId).update({
    status: 'closed', closedAt: new Date(),
    closedBy: actor.userId, closureNote: note ?? '',
  });
  await writeAuditLog(tenantId, sessionId, {
    action: 'session.closed', entityType: 'session', entityId: sessionId,
    actor, before, after: { status: 'closed', closedBy: actor.userId, note }, note,
  });
}

export async function getSession(tenantId: string, sessionId: string): Promise<Session | null> {
  const snap = await adminCollections.session(tenantId, sessionId).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...snap.data() } as Session;
}

export async function listSessions(tenantId: string): Promise<Session[]> {
  const snap = await adminCollections.sessions(tenantId)
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as Session));
}

// ── Positions ─────────────────────────────────────────────────────────────────
export async function importPositions(
  tenantId: string, sessionId: string,
  codes: string[], actor: AuthContext
): Promise<number> {
  const db    = getAdminDb();
  const batch = db.batch();

  for (let i = 0; i < codes.length; i++) { const code = codes[i];
    const ref = adminCollections.positions(tenantId, sessionId).doc(code);
    batch.set(ref, {
      id: code, sessionId, code, sortOrder: i,
      status: 'pending', importedAt: new Date(),
    });
  }

  // Atualiza contador
  batch.update(adminCollections.session(tenantId, sessionId), {
    totalPositions: codes.length,
    status: 'open',
    startedAt: new Date(),
  });

  await batch.commit();

  await writeAuditLog(tenantId, sessionId, {
    action: 'position.imported', entityType: 'position', entityId: sessionId,
    actor, after: { count: codes.length, preview: codes.slice(0, 5) },
  });

  return codes.length;
}

export async function listPositions(tenantId: string, sessionId: string): Promise<Position[]> {
  const snap = await adminCollections.positions(tenantId, sessionId)
    .orderBy('sortOrder')
    .get();
  return snap.docs.map(d => d.data() as Position);
}

// ── Results ───────────────────────────────────────────────────────────────────
export async function submitResult(
  tenantId: string, sessionId: string,
  actor: AuthContext, dto: SubmitResultDto
): Promise<Result> {
  const db = getAdminDb();

  // Verifica se posição existe
  const posSnap = await adminCollections.positions(tenantId, sessionId)
    .doc(dto.positionCode).get();
  if (!posSnap.exists) {
    throw new Error(`Posição ${dto.positionCode} não encontrada na sessão`);
  }
  if (posSnap.data()?.status === 'counted') {
    throw new Error(`Posição ${dto.positionCode} já foi aferida`);
  }

  const resultId = nanoid(16);
  const result: Result = {
    id:           resultId,
    sessionId,
    positionCode: dto.positionCode,
    status:       dto.delta === 0 ? 'ok' : 'divergent',
    quantity:     dto.quantity,
    delta:        dto.delta,
    operatorId:   actor.userId,
    operatorName: actor.name,
    countedAt:    new Date() as any,
    qrScanned:    dto.qrScanned,
  };

  const batch = db.batch();

  // Salva resultado
  batch.set(adminCollections.results(tenantId, sessionId).doc(resultId), result);

  // Marca posição como contada
  batch.update(adminCollections.positions(tenantId, sessionId).doc(dto.positionCode), {
    status: 'counted',
  });

  // Incrementa contadores na sessão
  const increment = FieldValue.increment(1);
  const sessionUpdate: Record<string, any> = {
    countedPositions: increment,
    operatorIds: FieldValue.arrayUnion(actor.userId),
  };
  if (result.status === 'ok') sessionUpdate.okPositions = increment;
  else sessionUpdate.divergentPositions = increment;
  batch.update(adminCollections.session(tenantId, sessionId), sessionUpdate);

  await batch.commit();

  await writeAuditLog(tenantId, sessionId, {
    action: 'result.created', entityType: 'result', entityId: resultId,
    actor, after: result as unknown as Record<string, unknown>,
  });

  return result;
}

export async function correctResult(
  tenantId: string, sessionId: string, resultId: string,
  actor: AuthContext, dto: CorrectResultDto
): Promise<void> {
  const ref    = adminCollections.results(tenantId, sessionId).doc(resultId);
  const before = (await ref.get()).data();

  await ref.update({
    quantity:   dto.quantity,
    delta:      dto.delta,
    status:     dto.delta === 0 ? 'ok' : 'divergent',
    reviewedBy: actor.userId,
    reviewedAt: new Date(),
    reviewNote: dto.note,
  });

  await writeAuditLog(tenantId, sessionId, {
    action: 'result.updated', entityType: 'result', entityId: resultId,
    actor, before, after: dto as unknown as Record<string, unknown>, note: dto.note,
  });
}

export async function listResults(tenantId: string, sessionId: string): Promise<Result[]> {
  const snap = await adminCollections.results(tenantId, sessionId)
    .orderBy('countedAt', 'desc')
    .get();
  return snap.docs.map(d => d.data() as Result);
}

// ── KPIs ──────────────────────────────────────────────────────────────────────
export async function computeSessionKPIs(
  tenantId: string, sessionId: string
): Promise<SessionKPIs> {
  const [session, results] = await Promise.all([
    getSession(tenantId, sessionId),
    listResults(tenantId, sessionId),
  ]);
  if (!session) throw new Error('Sessão não encontrada');

  const counted = results.length;
  const ok      = results.filter(r => r.status === 'ok').length;

  const startMs  = (session.startedAt as any)?.toMillis?.() ?? Date.now();
  const closeMs  = (session.closedAt  as any)?.toMillis?.() ?? Date.now();
  const durationMs = closeMs - startMs;

  // Agrega por operador
  const byOp = results.reduce<Record<string, Result[]>>((acc, r) => {
    (acc[r.operatorId] ??= []).push(r);
    return acc;
  }, {});

  const operatorStats: OperatorStats[] = Object.entries(byOp).map(([opId, opResults]) => {
    const times   = opResults.map(r => (r.countedAt as any).toMillis?.() ?? 0).sort();
    const avgMs   = times.length > 1 ? (times.at(-1)! - times[0]) / (times.length - 1) : 0;
    const opOk    = opResults.filter(r => r.status === 'ok').length;
    return {
      operatorId:             opId,
      operatorName:           opResults[0].operatorName,
      counted:                opResults.length,
      okCount:                opOk,
      divergentCount:         opResults.length - opOk,
      avgSecondsPerPosition:  Math.round(avgMs / 1000),
      accuracy:               opResults.length ? opOk / opResults.length : 0,
    };
  });

  return {
    sessionId,
    totalPositions:        session.totalPositions,
    counted,
    pending:               session.totalPositions - counted,
    ok,
    divergent:             counted - ok,
    completionRate:        session.totalPositions ? counted / session.totalPositions : 0,
    accuracy:              counted ? ok / counted : 0,
    durationMs,
    avgSecondsPerPosition: counted ? Math.round(durationMs / counted / 1000) : 0,
    slaBreached:           session.slaBreached,
    operatorStats,
    divergenceRate:        counted ? (counted - ok) / counted : 0,
  };
}
