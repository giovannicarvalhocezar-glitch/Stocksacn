import { NextRequest, NextResponse } from 'next/server';
import { z }            from 'zod';
import { register, AuthError } from '@/modules/auth/auth.service';
import { DEFAULT_TENANT_ID }   from '@/modules/tenancy/tenant.service';

const RegisterSchema = z.object({
  name:     z.string().min(2, 'Nome muito curto'),
  email:    z.string().email('E-mail inválido'),
  password: z.string().min(6, 'Senha mínimo 6 caracteres'),
  tenantId: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body   = await request.json();
    const parsed = RegisterSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.errors[0].message, code: 'VALIDATION' },
        { status: 400 }
      );
    }

    const tenantId = parsed.data.tenantId ?? DEFAULT_TENANT_ID;
    const result   = await register({ ...parsed.data, tenantId });

    return NextResponse.json({ ok: true, data: result }, { status: 201 });

  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { ok: false, error: err.message, code: err.code },
        { status: 409 }
      );
    }
    console.error('[POST /api/auth/register]', err);
    return NextResponse.json(
      { ok: false, error: 'Erro ao criar conta. Tente novamente.', code: 'INTERNAL' },
      { status: 500 }
    );
  }
}
