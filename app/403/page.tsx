import Link from 'next/link';

export default function ForbiddenPage() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f4f6f9', padding: 16 }}>
      <div style={{ textAlign: 'center', background: '#fff', border: '1px solid #e5e9ef', borderRadius: 14, padding: '36px 44px', boxShadow: '0 4px 16px rgba(47,58,74,.06)' }}>
        <div style={{ fontSize: 40, fontWeight: 700, color: '#4f7fc0', lineHeight: 1 }}>403</div>
        <div style={{ marginTop: 12, fontSize: 16, color: '#2f3a4a', fontWeight: 600 }}>没有权限访问该页面</div>
        <div style={{ marginTop: 6, fontSize: 12.5, color: '#8a94a3' }}>如需开通，请联系超级管理员在「配置管理 → 权限配置」中授权。</div>
        <Link href="/" style={{ display: 'inline-block', marginTop: 18, fontSize: 13, color: '#4f7fc0', textDecoration: 'none' }}>返回首页</Link>
      </div>
    </div>
  );
}
