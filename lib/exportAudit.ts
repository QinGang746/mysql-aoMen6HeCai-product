// 导出审计：HTML/图片/CSV 导出时调用，fire-and-forget 不阻塞下载。
export function logExport(payload: {
  page: string; title: string; format: 'html' | 'image' | 'csv';
  actionCode?: string; scope?: string; rows?: number;
}) {
  try {
    fetch('/api/config/export-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => { /* 审计失败不影响导出 */ });
  } catch { /* ignore */ }
}