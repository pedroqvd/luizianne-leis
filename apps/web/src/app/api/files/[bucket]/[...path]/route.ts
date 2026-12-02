import { NextRequest, NextResponse } from 'next/server';
import { getUserAccessContext } from '@/lib/auth-guard';
import { isTabAllowed } from '@/lib/navigation';
import {
  isSafeObjectPath,
  PROTECTED_BUCKET_TABS,
} from '@/lib/storage-security';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: { bucket: string; path: string[] } },
) {
  const bucket = context.params?.bucket ?? '';
  const requiredTab = PROTECTED_BUCKET_TABS[bucket];
  if (!requiredTab) {
    return NextResponse.json({ error: 'Bucket inválido.' }, { status: 404 });
  }

  const objectPath = (context.params?.path ?? []).join('/');
  if (!isSafeObjectPath(objectPath)) {
    return NextResponse.json({ error: 'Caminho de arquivo inválido.' }, { status: 400 });
  }

  const access = await getUserAccessContext();
  if (!access.userId) {
    return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  }

  const allowed = access.isAdmin || isTabAllowed(requiredTab, access.allowedTabs);
  if (!allowed) {
    return NextResponse.json(
      { error: 'Sem permissão para acessar anexos desta área.' },
      { status: 403 },
    );
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from(bucket)
      .createSignedUrl(objectPath, 60);

    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: 'Arquivo não encontrado.' }, { status: 404 });
    }

    const res = NextResponse.redirect(data.signedUrl, { status: 307 });
    res.headers.set('Cache-Control', 'private, no-store, no-cache, max-age=0');
    res.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    return res;
  } catch {
    return NextResponse.json({ error: 'Falha ao gerar acesso seguro ao arquivo.' }, { status: 500 });
  }
}
