'use client';
import { useEffect, useState } from 'react';

export function useApi<T = any>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!url) {
      setData(null);
      setLoading(false);
      setError(null);
      return () => { alive = false; };
    }
    setLoading(true);
    fetch(url)
      .then(async (r) => {
        if (r.status === 401) {
          const d = await r.json().catch(() => ({}));
          // 已在登录页时不再硬跳转，否则 401 → replace → 再 401 形成整页刷新死循环
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
            const reason = d?.code === 'SESSION_REVOKED' ? 'kicked' : d?.code === 'SESSION_EXPIRED' ? 'expired' : '';
            window.location.replace(`/login${reason ? `?reason=${reason}` : ''}`);
          }
          throw new Error('未登录或会话已失效');
        }
        return r.json();
      })
      .then((d) => { if (!alive) return; if (d.error) setError(d.error); else { setData(d); setError(null); } })
      .catch((e) => {
        if (!alive) return;
        const msg = String((e as Error)?.message ?? e);
        // 区分网络层失败（服务不可达）与其它异常，给可操作提示
        setError(/^(fetch failed|Failed to fetch|NetworkError|Load failed)/i.test(msg)
          ? '网络请求失败：请检查网络或稍后重试'
          : `请求异常：${msg}`);
      })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [url]);
  return { data, loading, error };
}
