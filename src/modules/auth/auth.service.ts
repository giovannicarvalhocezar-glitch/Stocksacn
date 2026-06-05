/**
 * modules/auth/auth.service.ts
 * Autenticação segura com bcrypt + JWT
 * Roda apenas no servidor
 */
import bcrypt                from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { cookies }           from 'next/headers';
import { adminCollections }  from '@/lib/firebase/admin';
import type {
  User, SafeUser, AuthContext, SessionToken,
  LoginDto, RegisterDto, UserRole,
} from '@/lib/types';

// ── Constantes ────────────────────────────────────────────────────────────────
const BCRYPT_ROUNDS = 12;
const SESSION_COOKIE = 'stockscan_session';
const SESSION_TTL_DAYS = 7;

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET não configurado ou muito curto (mínimo 32 chars)');
  }
  return new TextEncoder().encode(secret);
}

// ── Hash / Verify senha ───────────────────────────────────────────────────────
export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// ── JWT ───────────────────────────────────────────────────────────────────────
export async function signToken(payload: Omit<SessionToken, 'iat' | 'exp'>): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_DAYS}d`)
    .sign(getJwtSecret());
}

export async function verifyToken(token: string): Promise<SessionToken> {
  const { payload } = await jwtVerify(token, getJwtSecret());
  return payload as unknown as SessionToken;
}

// ── Login ─────────────────────────────────────────────────────────────────────
export async function login(dto: LoginDto, tenantId: string): Promise<{
  user: SafeUser;
  token: string;
}> {
  const email = dto.email.trim().toLowerCase();

  // Busca usuário no Firestore pelo email dentro do tenant
  const snapshot = await adminCollections.users(tenantId)
    .where('email', '==', email)
    .limit(1)
    .get();

  if (snapshot.empty) {
    throw new AuthError('E-mail ou senha incorretos', 'INVALID_CREDENTIALS');
  }

  const userDoc  = snapshot.docs[0];
  const userData = userDoc.data() as User;

  // Verifica senha com bcrypt
  const valid = await verifyPassword(dto.password, userData.passwordHash);
  if (!valid) {
    throw new AuthError('E-mail ou senha incorretos', 'INVALID_CREDENTIALS');
  }

  if (userData.status === 'pending') {
    throw new AuthError('Cadastro aguardando aprovação do administrador', 'PENDING');
  }
  if (userData.status === 'rejected') {
    throw new AuthError('Acesso negado. Entre em contato com o administrador', 'REJECTED');
  }
  if (userData.status === 'suspended') {
    throw new AuthError('Conta suspensa. Entre em contato com o administrador', 'SUSPENDED');
  }

  // Atualiza último login
  await userDoc.ref.update({
    lastLoginAt: new Date(),
    'metadata.loginCount': (userData.metadata?.loginCount ?? 0) + 1,
  });

  // Gera token JWT
  const token = await signToken({
    userId:   userDoc.id,
    tenantId,
    role:     userData.role,
    name:     userData.name,
  });

  // Remove hash antes de retornar
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { passwordHash, ...safeUser } = userData;

  const safeUserWithId: SafeUser = Object.assign({}, safeUser, { id: userDoc.id }) as SafeUser;

  return {
    user:  safeUserWithId,
    token,
  };
}

// ── Register ──────────────────────────────────────────────────────────────────
export async function register(dto: RegisterDto): Promise<{ userId: string }> {
  const email = dto.email.trim().toLowerCase();

  // Verifica se email já existe no tenant
  const existing = await adminCollections.users(dto.tenantId)
    .where('email', '==', email)
    .limit(1)
    .get();

  if (!existing.empty) {
    throw new AuthError('Este e-mail já está cadastrado', 'EMAIL_EXISTS');
  }

  const passwordHash = await hashPassword(dto.password);

  const newUser: Omit<User, 'id'> = {
    tenantId:     dto.tenantId,
    name:         dto.name.trim(),
    email,
    passwordHash,
    role:         'operator',
    status:       'pending',
    warehouseIds: [],
    createdAt:    new Date() as any,
    metadata:     { loginCount: 0 },
  };

  const ref = await adminCollections.users(dto.tenantId).add(newUser);
  return { userId: ref.id };
}

// ── Session Cookie ────────────────────────────────────────────────────────────
export function setSessionCookie(token: string) {
  cookies().set(SESSION_COOKIE, token, {
    httpOnly:  true,
    secure:    process.env.NODE_ENV === 'production',
    sameSite:  'lax',
    maxAge:    SESSION_TTL_DAYS * 24 * 60 * 60,
    path:      '/',
  });
}

export function clearSessionCookie() {
  cookies().delete(SESSION_COOKIE);
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const token = cookies().get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token);
    return {
      userId:   payload.userId,
      tenantId: payload.tenantId,
      role:     payload.role,
      name:     payload.name,
    };
  } catch {
    return null;
  }
}

// Versão que lança erro se não autenticado
export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new AuthError('Não autenticado', 'UNAUTHENTICATED');
  return ctx;
}

export function requireRole(ctx: AuthContext, ...roles: UserRole[]) {
  if (!roles.includes(ctx.role)) {
    throw new AuthError(
      `Acesso negado. Necessário: ${roles.join(' ou ')}`,
      'FORBIDDEN'
    );
  }
}

// ── Erros tipados ─────────────────────────────────────────────────────────────
export class AuthError extends Error {
  constructor(message: string, public code: string) {
    super(message);
    this.name = 'AuthError';
  }
}

// ── Seed admin padrão ─────────────────────────────────────────────────────────
export async function seedDefaultAdmin(tenantId: string): Promise<void> {
  const existing = await adminCollections.users(tenantId)
    .where('email', '==', 'admin@afericao.com')
    .limit(1)
    .get();

  if (!existing.empty) return; // já existe

  const passwordHash = await hashPassword('Admin@123');

  await adminCollections.users(tenantId).doc('admin-001').set({
    tenantId,
    name:         'Administrador',
    email:        'admin@afericao.com',
    passwordHash,
    role:         'admin',
    status:       'approved',
    warehouseIds: [],
    createdAt:    new Date(),
    metadata:     { loginCount: 0 },
  });

  console.log(`[Seed] Admin criado para tenant ${tenantId}`);
}
