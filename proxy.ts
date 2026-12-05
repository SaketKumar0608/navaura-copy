import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const authRoutes = ['/auth/sign-in', '/auth/sign-up'];
const protectedRoutes = [
  '/dashboard',
  '/sos',
  '/onboarding',
  '/scanner',
  '/mother',
  '/baby',
  '/nutrition',
  '/feeding',
  '/hydration',
  '/journey',
  '/wellness',
  '/history',
  '/profile',
  '/settings',
];

export async function proxy(request: NextRequest) {
  const response = NextResponse.next({ request: { headers: request.headers } });
  const url = request.nextUrl.clone();
  const pathname = url.pathname;
  // The SOS calling surface is server-rendered and deliberately skips session
  // validation so its native tel:112 link can render when auth/backend is down.
  // Sensitive data APIs on this page still enforce authentication themselves.
  if (pathname === '/sos' || pathname.startsWith('/sos/')) return response;
  const isAuthRoute = authRoutes.includes(pathname);
  const isProtectedRoute = protectedRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`))
    || pathname === '/care-circle'
    || (pathname.startsWith('/care-circle/') && pathname !== '/care-circle/accept');

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    '';

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          request.cookies.set({ name, value, ...options });
          response.cookies.set({ name, value, ...options });
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user && isAuthRoute) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  if (!user && isProtectedRoute) {
    return NextResponse.redirect(new URL('/auth/sign-in', request.url));
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/health|api/auth/demo|api/auth/signup|api/chat).*)'],
};
