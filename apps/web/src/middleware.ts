import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const pathname = request.nextUrl.pathname;
  const isPublic =
    pathname === '/login' ||
    pathname === '/recepcao' ||
    pathname.startsWith('/auth/') ||
    pathname.startsWith('/api/cron/');
  const isApiRoute = pathname.startsWith('/api/');

  // Rotas /api/* não devem redirecionar para /login (o cliente receberia HTML 200):
  // respondem 401 JSON; cada route handler ainda faz sua própria checagem de acesso.
  const denyUnauthenticated = () => {
    if (isApiRoute) {
      return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
    }
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    return NextResponse.redirect(redirectUrl);
  };

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    if (!isPublic) {
      return denyUnauthenticated();
    }
    return supabaseResponse;
  }

  try {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: any }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    });

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user && !isPublic) {
      return denyUnauthenticated();
    }

    if (user) {
      const { data: aal } = await supabase.auth.mfa
        .getAuthenticatorAssuranceLevel()
        .catch(() => ({ data: null }));
      const requiresSecondFactor =
        aal?.nextLevel === 'aal2' && aal?.currentLevel !== 'aal2';

      if (requiresSecondFactor && !isPublic) {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = '/login';
        redirectUrl.searchParams.set('mfa', '1');
        return NextResponse.redirect(redirectUrl);
      }

      if (!requiresSecondFactor && pathname === '/login') {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = '/';
        redirectUrl.searchParams.delete('mfa');
        return NextResponse.redirect(redirectUrl);
      }
    }
  } catch {
    if (!isPublic) {
      return denyUnauthenticated();
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|robots.txt|manifest.json|icons|.*\\.png$|.*\\.svg$).*)'],
};
