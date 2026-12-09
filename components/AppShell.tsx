'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import NavBar from './NavBar';
import { AuthProvider } from './AuthProvider';
import ExportHtmlButton from './ExportHtmlButton';
import InstallAppButton from './InstallAppButton';

const PLAIN_PAGES = new Set(['/login', '/403']);

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // 嵌入模式：供系统版「特码统计」iframe 复用页面内容，隐藏左侧菜单、顶栏和导出按钮
  const [embed, setEmbed] = useState(false);
  useEffect(() => { setEmbed(new URLSearchParams(window.location.search).get('embed') === '1'); }, []);
  if (PLAIN_PAGES.has(pathname)) {
    return <main style={{ minHeight: '100vh' }}>{children}</main>;
  }
  if (embed) {
    return (
      <AuthProvider>
        <main className="embed-shell">{children}</main>
      </AuthProvider>
    );
  }
  return (
    <AuthProvider>
      <div className="app-shell">
        <NavBar />
        <main className="flex-1 min-w-0 p-4">{children}</main>
        <ExportHtmlButton pathname={pathname} />
        <InstallAppButton />
      </div>
    </AuthProvider>
  );
}
