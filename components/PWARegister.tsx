'use client';
// 仅在 production 注册 Service Worker：dev 下会缓存 HMR 资源，导致改代码不生效。
import { useEffect } from 'react';

export default function PWARegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const register = () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .then((reg) => { void reg.update().catch(() => {}); })
        .catch(() => { /* PWA 注册失败不影响页面使用 */ });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
    return () => window.removeEventListener('load', register);
  }, []);
  return null;
}
