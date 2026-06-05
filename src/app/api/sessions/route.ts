import { NextRequest, NextResponse } from 'next/server';
import { z }               from 'zod';
import { requireAuth }     from '@/modules/auth/auth.service';
import {
  createSession, listSessions, importPositions,
} from '@/modules/inventory/session.service';
import { parsePositionsFromText } from '@/modules/imports/parser.service';

const CreateSessionSchema = z.object({
  warehouseId:          z.string().min(1),
  name:                 z.string().min(2),
  type:                 z.enum(['full', 'cyclic', 'spot']),
  area:                 z.string().optional(),
  requireQR:            z.boolean().optional(),
  allowManualEntry:     z.boolean().optional(),
  divergenceThreshold:  z.number().min(0).max(100).optional(),
  targetDate:           z.string().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const ctx      = await requireAuth();
    const sessions = await listSessions(ctx.tenantId);
    return NextResponse.json({ ok: true, data: sessions });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err.message, code: err.code ?? 'ERROR' },
      { status: err.code === 'UNAUTHENTICATED' ? 401 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx    = await requireAuth();
    const body   = await request.json();
    const parsed = CreateSessionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.errors[0].message, code: 'VALIDATION' },
        { status: 400 }
      );
    }

    const session = await createSession(ctx.tenantId, ctx, parsed.data);
    return NextResponse.json({ ok: true, data: session }, { status: 201 });

  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err.message, code: err.code ?? 'ERROR' },
      { status: 500 }
    );
  }
}
