'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, TextField,
} from '@mui/material';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import ImageOutlined from '@mui/icons-material/ImageOutlined';
import { useAuth } from '@/components/AuthProvider';
import { logExport } from '@/lib/exportAudit';

export const EXPORT_ACTIONS: Record<string, string> = {
  '/': 'dashboard.home.export',
  '/insights': 'overview.insights.export',
  '/draws': 'history.draws.export',
  '/trend': 'history.trend.export',
  '/stats': 'history.freq.export',
  '/analysis': 'history.omission.export',
  '/platform/extract': 'platform.extract.export',
  '/platform/quality': 'platform.quality.export',
  '/platform/monthly': 'platform.monthly.export',
  '/platform/rank': 'platform.rank.export',
  '/platform/focus': 'platform.focus.export',
  '/platform/view': 'platform.view.export',
  '/admin/predictions': 'admin.predictions.export',
  '/system/insights': 'system.insights.export',
};

const TITLES: Record<string, string> = {
  '/': '首页看板',
  '/insights': '重点关注（数据雷达）',
  '/draws': '开奖历史',
  '/trend': '走势图',
  '/stats': '频率统计',
  '/omission': '遗漏统计',
  '/analysis': '遗漏统计',
  '/platform/extract': '生肖提取器',
  '/platform/quality': '平台优劣',
  '/platform/monthly': '平台预测',
  '/platform/rank': '历史比例',
  '/platform/focus': '重点推荐',
  '/platform/view': '预测查看',
  '/admin/predictions': '预测数据（录入）',
  '/system/insights': '重点关注·系统版',
};

const MAX_ROWS = 3000;
// 长图固定按桌面宽度渲染（与手机当前宽度解耦），避免导出成手机单列样式
const CAPTURE_WIDTH = 1440;

// 「重点关注·系统版」全部视图（与 app/system/insights/page.tsx 的 VIEWS 保持一致；权限任一满足即可导出）
const SYSTEM_VIEWS: { key: string; label: string; perms: string[] }[] = [
  { key: 'signals', label: '信号总表', perms: ['system.insights.signals'] },
  { key: 'omission', label: '遗漏信号', perms: ['system.insights.omission'] },
  { key: 'compound', label: '复合遗漏', perms: ['system.insights.compound'] },
  { key: 'repeat', label: '重肖重号', perms: ['system.decision.pattern'] },
  { key: 'calendar', label: '日历效应', perms: ['system.insights.calendar'] },
  { key: 'special', label: '特码统计', perms: ['system.insights.calendar'] },
  { key: 'shape', label: '号码对', perms: ['system.decision.cooccur'] },
  { key: 'streak', label: '平台连势', perms: ['system.insights.streak'] },
  { key: 'consensus', label: '生肖共识', perms: ['system.insights.consensus'] },
  { key: 'turning', label: '平台拐点', perms: ['system.insights.turning'] },
  { key: 'eval', label: '平台评测', perms: ['system.decision.contrarian', 'system.decision.kill'] },
  { key: 'daily', label: '信号日报', perms: ['system.decision.daily'] },
  { key: 'backtest', label: '策略回测', perms: ['system.insights.backtest'] },
  { key: 'favorite', label: '自选收藏', perms: ['system.decision.favorite'] },
  { key: 'health', label: '数据健康', perms: ['system.decision.health'] },
];

function collectCss() {
  const chunks: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) chunks.push(rule.cssText);
    } catch {
      // 跨域样式表跳过
    }
  }
  return chunks.join('\n');
}

function scopeOf(main: HTMLElement) {
  const explicit = main.querySelector('[data-export-scope]')?.textContent?.trim();
  if (explicit) return explicit;
  const values: string[] = [];
  main.querySelectorAll('select').forEach((el) => {
    const s = el as HTMLSelectElement;
    const text = s.options[s.selectedIndex]?.text;
    if (text) values.push(text.trim());
  });
  main.querySelectorAll('button').forEach((el) => {
    const cls = el.className || '';
    const bg = getComputedStyle(el).backgroundColor;
    if (cls.includes('active') || bg === 'rgb(79, 127, 192)') {
      const text = (el.textContent || '').trim();
      if (text) values.push(text);
    }
  });
  return [...new Set(values)].join(' · ') || '当前页面筛选条件';
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function buildHtml(main: HTMLElement, title: string, scope: string, orientation: 'portrait' | 'landscape', pathname: string) {
  const clone = main.cloneNode(true) as HTMLElement;
  const remove = [
    '.sticky-bar', '.mobile-only', '.pv-resizer', '.fq-nav', '.side-nav',
    '.TablePager', '.MuiTablePagination-root', '.MuiTabs-root', '[role="tablist"]',
    'button', 'select', 'textarea', '.MuiIconButton-root',
    '[data-no-export]',
  ];
  for (const sel of remove) clone.querySelectorAll(sel).forEach((el) => el.remove());
  // 重点推荐导出的左侧平台列表保留勾选框；其它 MUI 按钮移除
  clone.querySelectorAll('.MuiButtonBase-root').forEach((el) => {
    if (pathname === '/platform/focus' && el.closest('.pv-left')) return;
    el.remove();
  });
  // 其它页面的输入控件移除
  clone.querySelectorAll('input').forEach((el) => {
    if (pathname === '/platform/focus' && el.closest('.pv-left')) return;
    el.remove();
  });
  // 静态 HTML 里 Recharts 不会重新计算尺寸：把热力图容器/SVG 拉伸到卡片宽度，避免右侧空白
  clone.querySelectorAll('.omission-chart .recharts-responsive-container, .pv-heat .recharts-responsive-container').forEach((root) => {
    if (!root.querySelector('.recharts-treemap-depth-0')) return;
    const inner = root.firstElementChild as HTMLElement | null;
    if (inner) { inner.style.width = '100%'; inner.style.height = '100%'; }
    root.querySelectorAll('.recharts-wrapper').forEach((el) => {
      const w = el as HTMLElement;
      w.style.width = '100%'; w.style.height = '100%';
    });
    root.querySelectorAll('.recharts-surface').forEach((el) => {
      el.setAttribute('width', '100%');
      el.setAttribute('height', '100%');
      el.setAttribute('preserveAspectRatio', 'none');
    });
  });
  clone.classList.add('export-mode');

  const css = collectCss();
  const exportedAt = new Date().toLocaleString('zh-CN', { hour12: false });
  const exportCss = `
    @page { size: A4 ${orientation}; margin: 10mm; }
    body.export-mode { margin: 0; padding: 18px; background: #fff; color: #2f3a4a; min-width: 1280px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
    .export-header { border-bottom: 2px solid #cfd8e3; padding-bottom: 10px; margin-bottom: 14px; }
    .export-header h1 { margin: 0 0 5px; font-size: 20px; color: #1a3a6b; }
    .export-header .meta { font-size: 11.5px; color: #6b7788; line-height: 1.7; }
    .export-mode .dash-page, .export-mode .ref-card, .export-mode .pf-scroll, .export-mode .side-body,
    .export-mode .pv-list, .export-mode .pv-card-b, .export-mode .fq-body, .export-mode .fq-layout,
    .export-mode .pv-page, .export-mode .pv-right, .export-mode .pv-grid, .export-mode .dash-card,
    .export-mode .ana-page, .export-mode .fill-card, .export-mode .trend-body, .export-mode .num-wrap {
      max-height: none !important; height: auto !important;
    }
    .export-mode .dash-page { display: block !important; }
    .export-mode .ana-page {
      height: calc(100vh - 150px) !important; min-height: 560px !important;
      display: flex !important; flex-direction: column !important;
    }
    .export-mode .fill-card { min-height: 0 !important; display: block !important; }
    .export-mode .fill-card > .trend-body, .export-mode .fill-card > .num-wrap { flex: none !important; }
    .export-mode .omission-layout {
      display: flex !important; align-items: stretch !important;
      flex: 1 1 auto !important; min-height: 0 !important; gap: 12px !important;
    }
    .export-mode .omission-table {
      flex: 0 0 clamp(450px, 27vw, 640px) !important;
      width: auto !important; height: 100% !important; max-height: none !important; overflow: auto !important;
    }
    .export-mode .omission-chart {
      flex: 1 1 0 !important; min-width: 0 !important; height: 100% !important;
    }
    .export-mode .omission-chart .recharts-responsive-container > div,
    .export-mode .pv-heat .recharts-responsive-container > div,
    .export-mode .omission-chart .recharts-wrapper,
    .export-mode .pv-heat .recharts-wrapper,
    .export-mode .omission-chart .recharts-surface,
    .export-mode .pv-heat .recharts-surface { width: 100% !important; height: 100% !important; }
    .export-mode .pf-scroll, .export-mode .side-body, .export-mode .pv-card-b,
    .export-mode .fq-body, .export-mode .num-wrap, .export-mode .trend-body {
      overflow: auto !important;
    }
    .export-mode .pv-page {
      height: calc(100vh - 150px) !important; min-height: 560px !important;
      display: flex !important; align-items: stretch !important;
    }
    .export-mode .pv-left {
      height: 100% !important; max-height: none !important; flex: 0 0 25% !important; min-width: 220px !important;
    }
    .export-mode .pv-left .pv-list {
      height: auto !important; max-height: none !important; overflow: auto !important;
      flex: 1 1 auto !important; min-height: 0 !important;
    }
    .export-mode .pv-right { height: 100% !important; }
    .export-mode .pv-extractor .pv-card-b,
    .export-mode .pv-recent .pv-card-b { max-height: none !important; overflow: auto !important; }
    .export-mode .dash-card { break-inside: avoid; page-break-inside: avoid; box-shadow: none !important; margin-bottom: 14px; }
    .export-mode thead { position: static !important; }
    .export-mode tr { break-inside: avoid; page-break-inside: avoid; }
    .export-mode .pv-grid {
      height: 100% !important;
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr) !important;
      grid-template-rows: minmax(0, 1fr) minmax(0, 1fr) !important;
      align-items: stretch !important;
    }
    .export-mode .dash-grid2 { grid-template-columns: 1fr !important; }
    .export-mode .pv-card { min-height: 0 !important; height: 100% !important; }
    .export-mode .pv-card-b { min-height: 0 !important; overflow: auto !important; }
    .export-mode .ins-page { height: auto !important; }
    .export-mode .ins-layout { grid-template-columns: minmax(0, 1fr) 300px !important; }
    .export-mode .ins-layout.sys-layout { grid-template-columns: 1fr !important; }
    .export-mode .ins-side { position: static !important; display: grid !important; grid-template-columns: 1fr 1fr !important; }
    .export-mode .ins-table-wrap { max-height: none !important; overflow: auto !important; }
    .export-mode .sig-mode { height: auto !important; min-height: 0 !important; }
    .export-mode .sig-card { display: block !important; }
    .export-mode .sig-card .sig-wrap { flex: none !important; max-height: none !important; }
    .export-mode .sys-ins-page { height: auto !important; min-height: 0 !important; }
    .export-mode .ins-main { overflow: visible !important; }
    .export-mode .ins-main > .ins-card:only-child { display: block !important; }
    .export-mode .ins-main > .ins-card:only-child > .ins-table-wrap { flex: none !important; max-height: none !important; }
  `;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<meta name="viewport" content="width=${CAPTURE_WIDTH}, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>${css}\n${exportCss}</style>
</head><body class="export-mode">
<div class="export-header">
  <h1>${escapeHtml(title)}</h1>
  <div class="meta">导出范围：${escapeHtml(scope)}<br/>导出时间：${escapeHtml(exportedAt)}</div>
</div>
<main>${clone.innerHTML}</main>
</body></html>`;
}

export default function ExportHtmlButton({ pathname }: { pathname: string }) {
  const { user, permissions } = useAuth();
  const actionCode = EXPORT_ACTIONS[pathname];
  const allowed = !!actionCode
    && (user?.role === 'super_admin' || permissions.includes(actionCode));
  const title = TITLES[pathname] ?? '数据看板';
  const availableViews = useMemo(
    () => SYSTEM_VIEWS.filter((v) => user?.role === 'super_admin' || v.perms.some((p) => permissions.includes(p))),
    [user, permissions],
  );
  const [open, setOpen] = useState(false);
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  const [scope, setScope] = useState('');
  const [rowCount, setRowCount] = useState(0);
  const [error, setError] = useState('');
  const [imgBusy, setImgBusy] = useState(false);
  const [allBusy, setAllBusy] = useState(false);
  const [allProgress, setAllProgress] = useState('');
  const [selViews, setSelViews] = useState<Set<string>>(new Set());
  const [readyFile, setReadyFile] = useState<{ url: string; filename: string } | null>(null);

  const tooLarge = rowCount > MAX_ROWS;
  // 打开弹窗时默认勾选当前账号可导出的全部 Tab
  useEffect(() => {
    if (open) setSelViews(new Set(availableViews.map((v) => v.key)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const hint = useMemo(() => {
    if (tooLarge) return `当前页面约有 ${rowCount} 行表格数据，超过 ${MAX_ROWS} 行限制，请先在页面缩小日期/年份/期数范围。`;
    return '只导出当前页面筛选条件下的内容；如需其他日期、年份或期数，请先在页面切换条件。长图为整页竖版 PNG（适合发群），纸张方向仅影响 HTML。';
  }, [rowCount, tooLarge]);

  if (!allowed) return null;

  const openDialog = () => {
    const main = document.querySelector('main');
    if (!main) return;
    if (readyFile) URL.revokeObjectURL(readyFile.url);
    setReadyFile(null);
    setScope(scopeOf(main as HTMLElement));
    setRowCount(main.querySelectorAll('tbody tr').length);
    setError('');
    setOpen(true);
  };

  const downloadReadyFile = () => {
    if (!readyFile) return;
    const a = document.createElement('a');
    a.href = readyFile.url;
    a.download = readyFile.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const doExport = () => {
    const main = document.querySelector('main');
    if (!main) { setError('找不到页面内容'); return; }
    if (tooLarge) return;
    try {
      const html = buildHtml(main as HTMLElement, title, scope, orientation, pathname);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title}-${new Date().toISOString().slice(0, 10)}.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      logExport({ page: pathname, title, format: 'html', actionCode, scope, rows: rowCount });
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  // 长图导出：与 HTML 导出同一份克隆内容，渲染到隐藏 iframe 后 html2canvas-pro 截 PNG。
  // html2canvas-pro 支持 oklch（Tailwind 4 / MUI），普通 html2canvas 会报 unsupported color。
  const doExportImage = async () => {
    const main = document.querySelector('main');
    if (!main || tooLarge || imgBusy) return;
    setImgBusy(true);
    setError('');
    let iframe: HTMLIFrameElement | null = null;
    try {
      const html = buildHtml(main as HTMLElement, title, scope, 'portrait', pathname);
      iframe = document.createElement('iframe');
      iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${CAPTURE_WIDTH}px;height:900px;border:0;`;
      document.body.appendChild(iframe);
      await new Promise<void>((resolve, reject) => {
        iframe!.onload = () => resolve();
        iframe!.onerror = () => reject(new Error('导出内容渲染失败'));
        iframe!.srcdoc = html;
      });
      const doc = iframe.contentDocument;
      if (!doc?.body) throw new Error('导出内容渲染失败');
      await new Promise((r) => setTimeout(r, 300)); // 等字体/布局稳定
      const width = Math.max(doc.body.scrollWidth, CAPTURE_WIDTH);
      const height = Math.max(doc.body.scrollHeight, 200);
      iframe.style.height = `${height}px`;
      // canvas 单边 ≤32000px、总面积 ≤2.6 亿像素（浏览器上限），超限自动降 scale
      const scale = Math.max(0.5, Math.min(2, 32000 / Math.max(width, height), Math.sqrt(2.6e8 / (width * height))));
      const html2canvas = (await import('html2canvas-pro')).default;
      const canvas = await html2canvas(doc.body, {
        width, height, windowWidth: width, windowHeight: height,
        scale, backgroundColor: '#ffffff', useCORS: true, logging: false,
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG 生成失败');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title}-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      logExport({ page: pathname, title, format: 'image', actionCode, scope, rows: rowCount });
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      iframe?.remove();
      setImgBusy(false);
    }
  };

  // 特殊导出：逐个 Tab 在隐藏 iframe 中渲染，合并为一份 HTML（仅系统版重点关注）
  const loadTabMain = async (key: string): Promise<string> => {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${CAPTURE_WIDTH}px;height:900px;border:0;`;
    document.body.appendChild(iframe);
    try {
      await new Promise<void>((resolve, reject) => {
        iframe.onload = () => resolve();
        iframe.onerror = () => reject(new Error(`加载 ${key} 失败`));
        iframe.src = `/system/insights?tab=${encodeURIComponent(key)}&_=${Date.now()}`;
      });
      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        const doc = iframe.contentDocument;
        const main = doc?.querySelector('main');
        const busy = !!main?.querySelector('.MuiCircularProgress-root, .MuiLinearProgress-root');
        const frame = main?.querySelector('iframe') as HTMLIFrameElement | null;
        const frameReady = !frame || ((frame.contentDocument?.querySelector('.pe-card')?.textContent ?? '').trim().length > 40);
        if (main && !busy && frameReady && (main.textContent ?? '').trim().length > 80) {
          await new Promise((r) => setTimeout(r, 200));
          const target = (main.querySelector('.ins-main') ?? main) as HTMLElement;
          // 内嵌页面（如「特码统计」）把 iframe 内容展开，导出后不再依赖服务端
          const frag = target.cloneNode(true) as HTMLElement;
          const origFrames = target.querySelectorAll('iframe');
          const cloneFrames = frag.querySelectorAll('iframe');
          origFrames.forEach((f, i) => {
            try {
              const d = (f as HTMLIFrameElement).contentDocument;
              const inner = d?.querySelector('.pe-card') ?? d?.body;
              if (inner && cloneFrames[i]) cloneFrames[i].replaceWith(inner.cloneNode(true));
            } catch { /* 跳过取不到的 iframe */ }
          });
          return frag.innerHTML;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      const doc = iframe.contentDocument;
      const main = doc?.querySelector('main');
      return (main?.querySelector('.ins-main') ?? main)?.innerHTML ?? '';
    } finally {
      iframe.remove();
    }
  };

  const doExportAllTabs = async () => {
    if (allBusy || !user) return;
    const views = availableViews.filter((v) => selViews.has(v.key));
    if (!views.length) { setError('请至少勾选一个要导出的 Tab'); return; }
    if (readyFile) { URL.revokeObjectURL(readyFile.url); setReadyFile(null); }
    setAllBusy(true); setError('');
    try {
      const sections: string[] = new Array(views.length).fill('');
      let next = 0, done = 0;
      // 并发 4 个 iframe：每个 Tab 都要完整加载页面 + 拉数据，串行会累加等待时间
      const worker = async () => {
        for (;;) {
          const i = next++;
          if (i >= views.length) return;
          const v = views[i];
          setAllProgress(`${done + 1}/${views.length} · ${v.label}`);
          const inner = await loadTabMain(v.key);
          if (inner) sections[i] = `<section data-export-view style="margin-bottom:18px"><h2 style="font-size:16px;color:#1a3a6b;border-left:4px solid #4f7fc0;padding-left:8px;margin:0 0 8px">${escapeHtml(v.label)}</h2>${inner}</section>`;
          done++;
          setAllProgress(`${done}/${views.length} · ${v.label}`);
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, views.length) }, () => worker()));
      const body = sections.filter(Boolean);
      if (!body.length) throw new Error('没有可导出的页面内容');
      const wrap = document.createElement('main');
      wrap.innerHTML = body.join('\n');
      const html = buildHtml(wrap, `${title}（全部 Tab）`, `${scope || '当前筛选'} · 全部 ${body.length} 个 Tab`, orientation, pathname);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const filename = `${title}-全部Tab-${new Date().toISOString().slice(0, 10)}.html`;
      setReadyFile({ url, filename });
      // 先尝试自动下载；若浏览器因异步过久拦截了下载，弹窗里保留「下载文件」按钮供再点一次
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch { /* 忽略，交给下方手动下载 */ }
      logExport({ page: pathname, title: `${title}（全部 Tab）`, format: 'html', actionCode, scope: `全部 ${body.length} 个 Tab`, rows: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setAllBusy(false);
      setAllProgress('');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        style={{
          position: 'fixed', right: 22, bottom: 'calc(22px + env(safe-area-inset-bottom))', zIndex: 1200,
          display: 'inline-flex', alignItems: 'center', gap: 6,
          height: 34, padding: '0 13px', borderRadius: 999,
          border: '1px solid #4f7fc0', background: '#fff', color: '#2f5fa8',
          boxShadow: '0 3px 12px rgba(47,58,74,.15)', cursor: 'pointer',
          fontSize: 12.5, fontWeight: 600,
        }}
        title="导出 HTML / 长图"
      >
        <FileDownloadOutlined sx={{ fontSize: 17 }} />
        导出页面
      </button>

      <Dialog open={open} onClose={() => !imgBusy && setOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontSize: 15, fontWeight: 600 }}>导出页面（HTML / 长图）</DialogTitle>
        <DialogContent>
          <div style={{ fontSize: 12.5, lineHeight: 1.8, color: '#4a5563' }}>
            <div><b>页面：</b>{title}</div>
            <div><b>导出范围：</b>{scope || '当前页面筛选条件'}</div>
            <div><b>表格数据：</b>约 {rowCount} 行</div>
          </div>
          <TextField
            select fullWidth size="small" label="纸张方向" value={orientation}
            onChange={(e) => setOrientation(e.target.value as 'portrait' | 'landscape')}
            sx={{ mt: 1.5, '& .MuiInputBase-root': { height: 34, fontSize: 13 } }}
          >
            <MenuItem value="landscape">横向（宽表格推荐）</MenuItem>
            <MenuItem value="portrait">纵向</MenuItem>
          </TextField>
          <Alert severity={tooLarge ? 'error' : 'info'} sx={{ mt: 1.5, py: 0.25, fontSize: 12 }}>
            {hint}
          </Alert>
          {pathname === '/system/insights' && (
            <div style={{ marginTop: 10, border: '1px solid #e5e9ef', borderRadius: 8, padding: '6px 8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: '#3b4656' }}>要导出的 Tab（{selViews.size}/{availableViews.length}）</span>
                <span style={{ flex: 1 }} />
                <Button size="small" sx={{ minWidth: 0, px: 0.75, fontSize: 11.5, textTransform: 'none' }}
                  onClick={() => setSelViews(new Set(availableViews.map((v) => v.key)))}>全选</Button>
                <Button size="small" sx={{ minWidth: 0, px: 0.75, fontSize: 11.5, textTransform: 'none' }}
                  onClick={() => setSelViews(new Set())}>清空</Button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 8px', maxHeight: 118, overflowY: 'auto' }}>
                {availableViews.map((v) => (
                  <FormControlLabel key={v.key} sx={{ m: 0, minWidth: 108 }}
                    control={<Checkbox size="small" sx={{ p: 0.4 }} checked={selViews.has(v.key)}
                      onChange={(e) => setSelViews((prev) => {
                        const n = new Set(prev);
                        if (e.target.checked) n.add(v.key); else n.delete(v.key);
                        return n;
                      })} />}
                    label={<span style={{ fontSize: 12 }}>{v.label}</span>} />
                ))}
              </div>
            </div>
          )}
          {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
          {allBusy && <Alert severity="info" sx={{ mt: 1, py: 0.25, fontSize: 12 }}>正在导出全部 Tab：{allProgress}</Alert>}
          {readyFile && (
            <Alert severity="success" sx={{ mt: 1, py: 0.25, fontSize: 12 }}
              action={<Button size="small" onClick={downloadReadyFile} sx={{ whiteSpace: 'nowrap' }}>下载文件</Button>}>
              全部 Tab HTML 已生成，点击右侧「下载文件」保存。
            </Alert>
          )}
        </DialogContent>
        <DialogActions sx={{ flexWrap: 'nowrap', gap: 0.75, '& .MuiButton-root': { whiteSpace: 'nowrap', px: 1.25 } }}>
          <Button size="small" onClick={() => setOpen(false)} disabled={imgBusy || allBusy}>取消</Button>
          {pathname === '/system/insights' && (
            <Button size="small" variant="outlined" color="secondary" onClick={() => { void doExportAllTabs(); }} disabled={allBusy || imgBusy || !selViews.size}>
              {allBusy ? '导出中…' : `导出所选Tab（${selViews.size}）`}
            </Button>
          )}
          <Button size="small" variant="outlined" startIcon={<ImageOutlined />} onClick={doExportImage} disabled={tooLarge || imgBusy || allBusy}>
            {imgBusy ? '生成中…' : '导出长图'}
          </Button>
          <Button size="small" variant="contained" onClick={doExport} disabled={tooLarge || imgBusy || allBusy}>导出 HTML</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
