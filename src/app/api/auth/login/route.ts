import { NextRequest, NextResponse } from 'next/server';
import { z }                         from 'zod';
import { login, setSessionCookie, AuthError } from '@/modules/auth/auth.service';
import { DEFAULT_TENANT_ID }         from '@/modules/tenancy/tenant.service';

const LoginSchema = z.object({
  email:    z.string().email('E-mail inválido'),
  password: z.string().min(1, 'Senha obrigatória'),
  tenantId: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body   = await request.json();
    const parsed = LoginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.errors[0].message, code: 'VALIDATION' },
        { status: 400 }
      );
    }

    const tenantId = parsed.data.tenantId ?? DEFAULT_TENANT_ID;
    const { user, token } = await login(
      { email: parsed.data.email, password: parsed.data.password },
      tenantId
    );

    // Define cookie HttpOnly seguro
    const response = NextResponse.json({ ok: true, data: { user } });
    response.cookies.set('stockscan_session', token, {
      httpOnly: true,
      secure:   process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge:   7 * 24 * 60 * 60,
      path:     '/',
    });

    return response;

  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { ok: false, error: err.message, code: err.code },
        { status: err.code === 'INVALID_CREDENTIALS' ? 401 : 403 }
      );
    }
    console.error('[POST /api/auth/login]', err);
    return NextResponse.json(
      { ok: false, error: 'Erro interno. Tente novamente.', code: 'INTERNAL' },
      { status: 500 }
    );
  }
}
