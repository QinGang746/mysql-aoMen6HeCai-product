'use client';
// PWA 安装入口：Android/桌面 Chrome 使用 beforeinstallprompt；iOS Safari 展示“添加到主屏幕”步骤。
import { useEffect, useState } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import DownloadForOfflineOutlined from '@mui/icons-material/DownloadForOfflineOutlined';
import CloseOutlined from '@mui/icons-material/CloseOutlined';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const DISMISS_KEY = 'pwa-install-dismissed';

export default function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [iosTip, setIosTip] = useState(false);
  const [iosDialog, setIosDialog] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try { if (localStorage.getItem(DISMISS_KEY) === '1') return; } catch { /* ignore */ }
    if (window.matchMedia('(display-mode: standalone)').matches) return;
    if ((window.navigator as Navigator & { standalone?: boolean }).standalone) return;
    if ((window as Window & { Capacitor?: unknown }).Capacitor) return;

    const ua = navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    const iosSafari = isIos && !/CriOS|FxiOS|EdgiOS/i.test(ua);
    if (iosSafari) { setIosTip(true); setShow(true); return; }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
      setShow(true);
    };
    const onInstalled = () => { setShow(false); setPromptEvent(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    setShow(false);
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
  };

  const install = async () => {
    if (promptEvent) {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') setShow(false);
      setPromptEvent(null);
      if (choice?.outcome !== 'accepted') setShow(false);
      return;
    }
    if (iosTip) setIosDialog(true);
  };

  if (!show) return null;
  return (
    <>
      <div className="pwa-install-wrap">
        <button type="button" className="pwa-install-btn" onClick={() => void install()} title="安装数据看板 App">
          <DownloadForOfflineOutlined sx={{ fontSize: 17 }} />
          <span>安装 App</span>
        </button>
        <button type="button" className="pwa-install-close" aria-label="暂不安装" title="暂不安装" onClick={dismiss}>
          <CloseOutlined sx={{ fontSize: 13 }} />
        </button>
      </div>

      <Dialog open={iosDialog} onClose={() => setIosDialog(false)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: 16 }}>安装到 iPhone / iPad</DialogTitle>
        <DialogContent dividers sx={{ fontSize: 13, lineHeight: 2, color: '#3b4656' }}>
          请使用 Safari 打开本页，然后：
          <br />1. 点击底部「分享」按钮；
          <br />2. 选择「添加到主屏幕」；
          <br />3. 名称保持「数据看板」，点击「添加」。
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setIosDialog(false)}>知道了</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
