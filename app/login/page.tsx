'use client';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress, TextField } from '@mui/material';
import { clientDeviceType } from '@/lib/device';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');
  const lastRef = useRef(0);

  useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get('reason');
    if (reason === 'kicked') setNotice('账号已在另一台同类设备登录（电脑或手机），您已被迫下线，请重新登录。');
    else if (reason === 'expired') setNotice('登录已过期，请重新登录。');
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    const now = Date.now();
    if (now - lastRef.current < 600) return;
    lastRef.current = now;

    setErr('');
    // 用 FormData 读输入框实际值：手机浏览器/密码管理器自动填充时不一定触发 React onChange
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const u = String(fd.get('username') ?? '').trim();
    const p = String(fd.get('password') ?? '');
    if (!u || !p) { setErr('请输入用户名和密码'); return; }
    if (u.length > 50) { setErr('用户名过长'); return; }
    if (new TextEncoder().encode(p).length > 72) { setErr('密码过长'); return; }

    setLoading(true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: u, password: p, deviceType: clientDeviceType() }),
        signal: ctrl.signal,
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(d?.error || '登录失败'); return; }
      window.location.replace('/');
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') setErr('请求超时，请检查网络后重试');
      else setErr('网络异常，请稍后再试');
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(135deg,#eef3fb 0%,#f7f9fc 50%,#eef7f3 100%)', padding: 16,
    }}>
      <form onSubmit={submit} style={{
        width: 380, maxWidth: '100%', background: '#fff', border: '1px solid #e5e9ef',
        borderRadius: 16, padding: '28px 26px 22px', boxShadow: '0 10px 30px rgba(47,58,74,.10)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <span style={{ width: 8, height: 22, background: '#4f7fc0', borderRadius: 4, display: 'inline-block' }} />
          <h2 style={{ margin: 0, fontSize: 20, color: '#2f3a4a', letterSpacing: 1 }}>数据看板</h2>
        </div>
        <p style={{ margin: '0 0 18px', fontSize: 12.5, color: '#8a94a3' }}>请使用用户名和密码登录</p>

        {notice && <Alert severity="warning" sx={{ mb: 1.5, py: 0.25, fontSize: 12.5 }}>{notice}</Alert>}

        <TextField
          fullWidth size="small" label="用户名" autoComplete="username" autoFocus
          slotProps={{ htmlInput: { name: 'username', maxLength: 50, enterKeyHint: 'next', suppressHydrationWarning: true }, inputLabel: { shrink: true } }}
          sx={{ mb: 1.5 }}
        />
        <TextField
          fullWidth size="small" type="password" label="密码" autoComplete="current-password"
          slotProps={{ htmlInput: { name: 'password', maxLength: 200, enterKeyHint: 'go', suppressHydrationWarning: true }, inputLabel: { shrink: true } }}
          sx={{ mb: 2 }}
        />
        <Button fullWidth variant="contained" type="submit" disabled={loading} sx={{ height: 40 }}>
          {loading ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <CircularProgress size={16} color="inherit" />登录中…
            </span>
          ) : '登录'}
        </Button>
        {err && <Alert severity="error" sx={{ mt: 1.5, py: 0.25, fontSize: 12.5 }}>{err}</Alert>}
        <div style={{ marginTop: 14, fontSize: 11.5, color: '#a0a8b4', textAlign: 'center' }}>
          连续输错 5 次将锁定 15 分钟
        </div>
      </form>
    </div>
  );
}
