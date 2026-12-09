'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

export type AuthUser = {
  id: number; username: string; nickname: string | null; role: 'super_admin' | 'admin' | 'user';
  isBuiltin: number; mustChangePwd: number;
  sessionId?: number; deviceType?: 'desktop' | 'mobile';
};
export type AuthMenu = { code: string; title: string; path: string; mobileVisible?: boolean };
export type AuthGroup = { code: string; title: string; children: AuthMenu[] };

type AuthValue = {
  user: AuthUser | null;
  menus: AuthGroup[];
  permissions: string[];
  loading: boolean;
  logout: () => Promise<void>;
};

const AuthCtx = createContext<AuthValue>({ user: null, menus: [], permissions: [], loading: true, logout: async () => {} });
export const useAuth = () => useContext(AuthCtx);

// 不在菜单表里、但历史上仍可访问的页面（登录即可）
const LEGACY_PATHS = ['/history', '/lunar'];

function reasonOf(code: string | undefined) {
  if (code === 'SESSION_REVOKED') return 'kicked';
  if (code === 'SESSION_EXPIRED') return 'expired';
  return '';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [menus, setMenus] = useState<AuthGroup[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [netErr, setNetErr] = useState(false);

  // 手机端与电脑端使用同一套权限菜单；mobile_visible 仅作为历史字段保留，不再参与访问控制
  const visibleMenus = menus;

  const load = useCallback(async (redirectOn401 = true) => {
    try {
      const r = await fetch('/api/auth/me', { cache: 'no-store' });
      if (r.status === 401) {
        const d = await r.json().catch(() => ({}));
        if (redirectOn401 && !pathname.startsWith('/login')) {
          const reason = reasonOf(d?.code);
          router.replace(`/login${reason ? `?reason=${reason}` : ''}`);
        }
        return;
      }
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || `HTTP ${r.status}`);
      const nextMenus: AuthGroup[] = Array.isArray(d.menus) ? d.menus : [];
      const nextPermissions: string[] = Array.isArray(d.permissions) ? d.permissions : [];
      // 轮询时数据没变就不更新 state，避免页面（如权限配置）被无意义刷新
      setUser((prev) => {
        if (!prev) return d.user;
        const same = prev.id === d.user.id && prev.username === d.user.username
          && prev.nickname === d.user.nickname && prev.role === d.user.role
          && prev.isBuiltin === d.user.isBuiltin && prev.mustChangePwd === d.user.mustChangePwd
          && prev.sessionId === d.user.sessionId && prev.deviceType === d.user.deviceType;
        return same ? prev : d.user;
      });
      setMenus((prev) => (JSON.stringify(prev) === JSON.stringify(nextMenus) ? prev : nextMenus));
      setPermissions((prev) => (JSON.stringify(prev) === JSON.stringify(nextPermissions) ? prev : nextPermissions));
      setNetErr(false);
    } catch {
      setNetErr(true);
    } finally {
      setLoading(false);
    }
  }, [router, pathname]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    // 轮询 60s：权限撤销延迟与原先 10s 同性质；大幅减少每标签页的鉴权 SQL（原每分钟 42 条）
    const id = setInterval(() => { void load(); }, 60_000);
    // 页面重新可见/获得焦点时立即刷新权限，避免权限被取消后仍显示旧按钮
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    const onFocus = () => { void load(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  // 页面级权限：只允许菜单里返回的路径（登录/403 页豁免，避免已登录访问 /login 被弹去 /403 死循环）
  useEffect(() => {
    if (loading || !user) return;
    if (pathname.startsWith('/login') || pathname.startsWith('/403')) return;
    if (LEGACY_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return;
    const paths = visibleMenus.flatMap((g) => g.children.map((c) => c.path));
    const ok = paths.some((p) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`)));
    if (!ok) router.replace('/403');
  }, [pathname, visibleMenus, user, loading, router]);

  const logout = useCallback(async () => {
    try { await fetch('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    setUser(null);
    setMenus([]);
    setPermissions([]);
    router.replace('/login');
  }, [router]);

  if (loading) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8a94a3', fontSize: 13 }}>
        正在校验登录状态…
      </div>
    );
  }
  if (netErr && !user) {
    return (
      <div style={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c62828', fontSize: 13 }}>
        无法连接服务，请刷新页面重试
      </div>
    );
  }

  return <AuthCtx.Provider value={{ user, menus: visibleMenus, permissions, loading, logout }}>{children}</AuthCtx.Provider>;
}
