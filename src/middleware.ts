import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { jwtVerify }  from 'jose';

const PUBLIC_PATHS = [
  '/login', '/register', '/pending',
  '/api/auth/login', '/api/auth/register',
  '/_next', '/favicon', '/public',
];

function isPublic(path: string) {
  return PUBLIC_PATHS.some(p => path.startsWith(p));
}

function getSecret() {
  return new TextEncoder().encode(process.env.JWT_SECRET ?? 'dev-secret-change-me');
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Rotas públicas — passa direto
  if (isPublic(pathname)) return NextResponse.next();

  const token = request.cookies.get('stockscan_session')?.value;

  if (!token) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  try {
    const { payload } = await jwtVerify(token, getSecret());
    const tenantId = payload.tenantId as string;
    const role     = payload.role as string;

    // Injeta tenantId e role para os server components
    const res = NextResponse.next();
    res.headers.set('x-tenant-id', tenantId);
    res.headers.set('x-user-role', role);
    res.headers.set('x-user-id',   payload.userId as string);
    return res;

  } catch {
    // Token inválido ou expirado
    const res = NextResponse.redirect(new URL('/login', request.url));
    res.cookies.delete('stockscan_session');
    return res;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
