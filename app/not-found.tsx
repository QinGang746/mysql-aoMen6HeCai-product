// 全局 404：未知路径兜底（登录态由 AuthProvider/前端路径校验处理）。
import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{ padding: '80px 16px', textAlign: 'center' }}>
      <h2 style={{ fontSize: 22, marginBottom: 10 }}>页面不存在</h2>
      <p style={{ color: '#888', fontSize: 14, marginBottom: 22 }}>地址可能已变更或从未存在。</p>
      <Link href="/" style={{ color: '#b71c1c', fontSize: 14, textDecoration: 'none' }}>返回首页看板</Link>
    </div>
  );
}
