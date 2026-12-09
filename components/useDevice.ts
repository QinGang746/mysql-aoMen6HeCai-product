'use client';
import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 900px)';

function subscribe(cb: () => void) {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function getSnapshot() {
  if (typeof window === 'undefined') return false;
  const narrow = window.matchMedia(QUERY).matches;
  const ua = navigator.userAgent;
  const tablet = /iPad|Tablet/i.test(ua)
    || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
    || (/Android/i.test(ua) && !/Mobile/i.test(ua));
  return narrow || tablet;
}

function getServerSnapshot() {
  return false;
}

/** 手机/平板（≤900px 或平板 UA）：用于过滤手机端菜单、拦截手机端不可用页面 */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
