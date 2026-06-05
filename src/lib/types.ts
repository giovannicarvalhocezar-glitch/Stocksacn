// ─────────────────────────────────────────────────────────────────────────────
// STOCKSCAN — Tipos compartilhados
// ─────────────────────────────────────────────────────────────────────────────

import { Timestamp } from 'firebase/firestore';

// ── Roles e permissões ──────────────────────────────────────────────────────
export type UserRole = 'admin' | 'supervisor' | 'auditor' | 'operator';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin:      'Administrador',
  supervisor: 'Supervisor',
  auditor:    'Auditor',
  operator:   'Operador',
};

export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  admin:      ['*'],
  supervisor: ['session.read','session.write','session.close','result.read','result.write','result.correct','user.read','report.read'],
  auditor:    ['session.read','result.read','audit.read','report.read'],
  operator:   ['session.read','result.create'],
};

// ── Tenant (empresa) ─────────────────────────────────────────────────────────
export interface Tenant {
  id:       string;
  name:     string;
  slug:     string;
  plan:     'trial' | 'starter' | 'pro' | 'enterprise';
  settings: {
    timezone: string;
    locale:   string;
    logoUrl?: string;
  };
  createdAt: Timestamp;
}

// ── User ─────────────────────────────────────────────────────────────────────
export interface User {
  id:           string;
  tenantId:     string;
  name:         string;
  email:        string;
  passwordHash: string;  // bcrypt — NUNCA expor ao cliente
  role:         UserRole;
  status:       'pending' | 'approved' | 'rejected' | 'suspended';
  warehouseIds: string[];
  createdAt:    Timestamp;
  approvedAt?:  Timestamp;
  approvedBy?:  string;
  lastLoginAt?: Timestamp;
  metadata: {
    loginCount:  number;
    deviceInfo?: string;
  };
}

// Versão segura para enviar ao cliente (sem hash)
export type SafeUser = Omit<User, 'passwordHash'>;

// ── Warehouse (Depósito) ──────────────────────────────────────────────────────
export interface Warehouse {
  id:        string;
  tenantId:  string;
  name:      string;
  code:      string;
  areas:     string[];
  active:    boolean;
  createdAt: Timestamp;
}

// ── Session (Sessão de contagem) ──────────────────────────────────────────────
export type SessionType   = 'full' | 'cyclic' | 'spot';
export type SessionStatus = 'draft' | 'open' | 'paused' | 'closed' | 'cancelled';

export interface Session {
  id:           string;
  tenantId:     string;
  warehouseId:  string;
  name:         string;
  type:         SessionType;
  status:       SessionStatus;
  area?:        string;

  // Contadores (atualizados atomicamente)
  totalPositions:     number;
  countedPositions:   number;
  okPositions:        number;
  divergentPositions: number;

  // Rastreabilidade
  createdBy:   string;
  createdAt:   Timestamp;
  startedAt?:  Timestamp;
  closedAt?:   Timestamp;
  closedBy?:   string;
  closureNote?: string;

  // SLA
  targetDate?:  Timestamp;
  slaBreached:  boolean;

  // Operadores que participaram
  operatorIds: string[];

  settings: {
    requireQR:            boolean;
    allowManualEntry:     boolean;
    divergenceThreshold:  number;  // % para alertar supervisor
  };
}

// ── Position (Posição dentro de uma sessão) ───────────────────────────────────
export interface Position {
  id:         string;
  sessionId:  string;
  code:       string;     // "1PP0-C0101"
  area?:      string;
  sortOrder:  number;
  status:     'pending' | 'counted' | 'skipped';
  importedAt: Timestamp;
}

// ── Result (Resultado de aferição) ────────────────────────────────────────────
export interface Result {
  id:           string;
  sessionId:    string;
  positionCode: string;
  status:       'ok' | 'divergent';
  quantity:     number;
  delta:        number;

  operatorId:   string;
  operatorName: string;
  countedAt:    Timestamp;

  qrScanned:    boolean;
  deviceInfo?:  string;

  // Revisão por supervisor
  reviewedBy?:  string;
  reviewedAt?:  Timestamp;
  reviewNote?:  string;
}

// ── AuditLog (imutável) ───────────────────────────────────────────────────────
export type AuditAction =
  | 'session.created' | 'session.opened' | 'session.paused'
  | 'session.closed'  | 'session.cancelled'
  | 'position.imported'
  | 'result.created'  | 'result.updated' | 'result.deleted'
  | 'user.approved'   | 'user.rejected'  | 'user.suspended'
  | 'user.created';

export interface AuditLog {
  id:         string;
  sessionId?: string;
  action:     AuditAction;
  entityType: 'session' | 'result' | 'position' | 'user';
  entityId:   string;
  before?:    Record<string, unknown>;
  after?:     Record<string, unknown>;
  actorId:    string;
  actorName:  string;
  actorRole:  UserRole;
  timestamp:  Timestamp;
  ipAddress?: string;
  note?:      string;
}

// ── KPIs ──────────────────────────────────────────────────────────────────────
export interface OperatorStats {
  operatorId:               string;
  operatorName:             string;
  counted:                  number;
  okCount:                  number;
  divergentCount:           number;
  avgSecondsPerPosition:    number;
  accuracy:                 number;
}

export interface SessionKPIs {
  sessionId:             string;
  totalPositions:        number;
  counted:               number;
  pending:               number;
  ok:                    number;
  divergent:             number;
  completionRate:        number;
  accuracy:              number;
  durationMs:            number;
  avgSecondsPerPosition: number;
  slaBreached:           boolean;
  operatorStats:         OperatorStats[];
  divergenceRate:        number;
}

// ── Auth ──────────────────────────────────────────────────────────────────────
export interface AuthContext {
  userId:   string;
  tenantId: string;
  role:     UserRole;
  name:     string;
}

export interface SessionToken {
  userId:   string;
  tenantId: string;
  role:     UserRole;
  name:     string;
  iat:      number;
  exp:      number;
}

// ── API responses ─────────────────────────────────────────────────────────────
export type ApiOk<T>  = { ok: true;  data: T };
export type ApiErr    = { ok: false; error: string; code: string };
export type ApiResult<T> = ApiOk<T> | ApiErr;

// ── DTOs ─────────────────────────────────────────────────────────────────────
export interface LoginDto {
  email:    string;
  password: string;
}

export interface RegisterDto {
  name:     string;
  email:    string;
  password: string;
  tenantId: string;
}

export interface CreateSessionDto {
  warehouseId:          string;
  name:                 string;
  type:                 SessionType;
  area?:                string;
  requireQR?:           boolean;
  allowManualEntry?:    boolean;
  divergenceThreshold?: number;
  targetDate?:          string;
}

export interface SubmitResultDto {
  positionCode: string;
  quantity:     number;
  delta:        number;
  qrScanned:    boolean;
  operatorName: string;
}

export interface CorrectResultDto {
  quantity:  number;
  delta:     number;
  note:      string;
}

export interface ParseResult {
  positions:         string[];
  totalFound:        number;
  unique:            number;
  duplicatesRemoved: number;
  linesProcessed:    number;
  preview:           string[];
  warnings?:         string[];
}
