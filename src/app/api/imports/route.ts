import { NextRequest, NextResponse } from 'next/server';
import { requireAuth }              from '@/modules/auth/auth.service';
import { parsePositionsFromText }   from '@/modules/imports/parser.service';

// POST /api/imports/preview — parse sem salvar (retorna preview)
export async function POST(request: NextRequest) {
  try {
    await requireAuth();

    const body = await request.json();
    const { text } = body as { text: string };

    if (!text || typeof text !== 'string') {
      return NextResponse.json(
        { ok: false, error: 'Campo "text" obrigatório', code: 'VALIDATION' },
        { status: 400 }
      );
    }

    const result = parsePositionsFromText(text);

    return NextResponse.json({ ok: true, data: result });

  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err.message, code: 'ERROR' },
      { status: 500 }
    );
  }
}
