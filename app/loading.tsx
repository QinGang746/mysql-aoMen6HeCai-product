// 全局路由级 loading：Suspense 兜底，避免路由切换白屏。
export default function GlobalLoading() {
  return (
    <div style={{ padding: '80px 0', textAlign: 'center', color: '#8a8a8a', fontSize: 14 }}>
      加载中…
    </div>
  );
}
