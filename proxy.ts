import { NextResponse, type NextRequest } from 'next/server';

// Next.js 16：原来的 middleware 改名为 proxy
// 这里只做“乐观检查”（有没有登录 cookie）；真正的会话/权限校验在 API 与 AuthProvider 中
const SESSION_COOKIE = 'lottery_session';

const PUBLIC_PAGES = new Set(['/login', '/403']);
const PUBLIC_APIS = new Set(['/api/auth/login', '/api/auth/logout']);
const STATIC_RE = /\.(?:png|jpe?g|gif|svg|ico|webp|css|js|map|woff2?|ttf|eot)$/i;

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Next 内部资源（含 dev HMR）不拦截
  if (pathname.startsWith('/_next') || pathname.startsWith('/__next')) return NextResponse.next();
  if (PUBLIC_PAGES.has(pathname) || PUBLIC_APIS.has(pathname) || STATIC_RE.test(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: '未登录或会话已失效', code: 'NO_SESSION' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  return NextResponse.redirect(url);
}

export const config = {
  // 排除 Next 内部路径（含 dev HMR WebSocket /_next/hmr），否则 HMR 握手会被 proxy 拦成普通 HTTP 响应
  matcher: ['/((?!_next|__next|favicon.ico).*)'],
};
