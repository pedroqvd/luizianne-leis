import { buildEndpointUrl } from './api-url';
import { createClient } from '@/lib/supabase/client';

/**
 * Cliente HTTP leve exclusivo para componentes 'use client' no navegador,
 * anexando automaticamente o Bearer JWT da sessão Supabase sem importar next/headers.
 */
export async function clientApi<T>(path: string, init?: RequestInit): Promise<T> {
  let token: string | null = null;
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    token = session?.access_token ?? null;
  } catch {
    token = null;
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...((init?.headers as Record<string, string>) ?? {}),
  };
  const pubKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  if (pubKey) {
    headers['x-supabase-anon-key'] = pubKey;
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(buildEndpointUrl(path), {
    ...init,
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    let detail = `API ${res.status}`;
    try {
      const body = await res.json();
      detail = body?.message ?? body?.error ?? detail;
    } catch {
      // ignora body não-JSON
    }
    throw new Error(detail);
  }

  return res.json() as Promise<T>;
}
