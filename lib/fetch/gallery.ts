// 图片型图库（金牛网 galleries）采集：图库 API 正文为空，预测在加密图片里。
// 流程：页面发现 API 域名 → 图库 draws → 帖子详情 images → XOR 解密 → 本地 easyocr OCR。
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type GalleryDraw = { year: number; draw: number; id: number };
export type GalleryPage = { pageUrl: string; galleryId: number; apiBase: string; draws: GalleryDraw[] };

const ZODIAC = [...'鼠牛虎兔龙蛇马羊猴鸡狗猪'];

export function parseGalleryUrl(url: string): { pageUrl: string; galleryId: number } | null {
  const m = String(url ?? '').match(/^(https?:\/\/[^/]+)\/?#\/galleries\/(\d+)/);
  return m ? { pageUrl: m[1], galleryId: Number(m[2]) } : null;
}

async function fetchText(url: string): Promise<string> {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

async function fetchJson(url: string): Promise<any> {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** 从图库 SPA 页面找出 API 域名，再读 draws 目录 */
export async function loadGallery(url: string): Promise<GalleryPage> {
  const info = parseGalleryUrl(url);
  if (!info) throw new Error('不是图库地址');
  const html = await fetchText(info.pageUrl);
  const bases = [...new Set([...html.matchAll(/https?:\/\/api[^"'\s]+/g)].map((m) => m[0].replace(/\/+$/, '')))];
  if (!bases.length) throw new Error('图库页面未找到 API 地址');
  let lastErr = '';
  for (const apiBase of bases) {
    try {
      const d = await fetchJson(`${apiBase}/api/v1/forums/galleries/draws/${info.galleryId}?scope=year`);
      const draws: GalleryDraw[] = Array.isArray(d?.draws)
        ? d.draws.map((x: any) => ({ year: Number(x.year), draw: Number(x.draw), id: Number(x.id) })).filter((x: GalleryDraw) => x.year && x.draw && x.id)
        : [];
      if (draws.length) return { ...info, apiBase, draws };
    } catch (e) { lastErr = e instanceof Error ? e.message : String(e); }
  }
  throw new Error(`图库 draws 读取失败${lastErr ? `：${lastErr}` : ''}`);
}

async function ocrImage(buf: Buffer): Promise<string[]> {
  const dir = await mkdtemp(path.join(tmpdir(), 'lottery-ocr-'));
  const file = path.join(dir, 'gallery.jpg');
  await writeFile(file, buf);
  try {
    const py = process.env.PYTHON_BIN || 'python';
    const script = path.join(process.cwd(), 'scripts', 'ocr_gallery.py');
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(py, [script, file], { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 }, (err, out, errOut) => {
        if (err) reject(new Error(String(errOut || err.message || 'OCR 失败').slice(-300)));
        else resolve(String(out || ''));
      });
    });
    const parsed = JSON.parse(stdout);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** 读取一个图库帖子的图片，解密后 OCR，返回 9 肖内容 */
export async function galleryDrawPrediction(apiBase: string, draw: GalleryDraw): Promise<{ zodiacs: string; killed: string; publishedAt: string; imageUrl: string }> {
  const d = await fetchJson(`${apiBase}/api/v1/forums/galleries/${draw.id}`);
  const imageUrl = Array.isArray(d?.images) && d.images[0] ? String(d.images[0]) : '';
  if (!imageUrl) throw new Error('图库帖子没有图片');
  const r = await fetch(imageUrl, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'image/*' }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`图片下载失败 HTTP ${r.status}`);
  const src = Buffer.from(await r.arrayBuffer());
  if (src.length <= 8) throw new Error('图片数据不完整');
  const key = src.subarray(0, 8);
  const out = Buffer.alloc(src.length - 8);
  for (let i = 0; i < out.length; i++) out[i] = src[i + 8] ^ key[i % 8];
  const lines = await ocrImage(out);
  let zodiacs = '';
  for (const line of lines) {
    const zs = [...String(line)].filter((c) => ZODIAC.includes(c));
    if (zs.length === 9 && new Set(zs).size === 9) { zodiacs = zs.join(''); break; }
  }
  if (!zodiacs) throw new Error(`OCR 未识别到九肖（识别行：${lines.slice(0, 8).join(' / ')}）`);
  return {
    zodiacs,
    killed: ZODIAC.filter((z) => !zodiacs.includes(z)).join(''),
    publishedAt: String(d?.created_at ?? ''),
    imageUrl,
  };
}
