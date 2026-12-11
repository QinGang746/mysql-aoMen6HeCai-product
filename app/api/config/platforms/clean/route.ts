// 平台信息 · 预测数据清洗：按 predict_type + 预测内容重算「被杀内容」。
// 只修复能确定口径的记录；预测内容无法识别、或类型与平台信息不一致的，只统计不修改。
import { NextRequest, NextResponse } from 'next/server';
import { pool, query } from '@/lib/db';
import { requireApiAuthAll } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';
import { cacheInvalidate } from '@/lib/cache';
import { checkKilled, normalizePredictionContent } from '@/lib/predictionClean';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type Row = {
  id: number; t: string; c: string | null; k: string | null; pid: number | null; pt: string | null;
  d: string; issue: string; platform: string; channel: string | null;
};

export async function POST(req: NextRequest) {
  const auth = await requireApiAuthAll(['config.platforms', 'config.platforms.clean']);
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => ({}));
  const apply = body?.apply === true;
  const str = (v: unknown, max = 100) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  const from = isDate(str(body?.from, 10)) ? str(body.from, 10) : '';
  const to = isDate(str(body?.to, 10)) ? str(body.to, 10) : '';
  const type = str(body?.type, 20);
  const focus = body?.scope === 'focus';
  const where = ['p.deleted_at IS NULL'];
  const args: any[] = [];
  if (from) { where.push('p.draw_date >= ?'); args.push(from); }
  if (to) { where.push('p.draw_date <= ?'); args.push(to); }
  if (type) { where.push('p.predict_type = ?'); args.push(type); }
  if (focus) where.push('p.platform_id IN (SELECT id FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1)');

  const rows = await query<Row>(
    `SELECT p.id, p.predict_type t, p.prediction_content c, p.killed_content k,
            p.platform_id pid, i.plat_type pt,
            DATE_FORMAT(p.draw_date,'%Y-%m-%d') d, p.issue_number issue,
            p.platform_name platform, p.channel_name channel
       FROM prediction_record p
       LEFT JOIN platform_info i ON i.id = p.platform_id AND i.deleted_at IS NULL
      WHERE ${where.join(' AND ')}
      ORDER BY p.draw_date DESC, p.id DESC`,
    args,
  );

  const changes: { id: number; content: string | null; killed: string | null; type: string }[] = [];
  const byType: Record<string, number> = {};
  const invalidByType: Record<string, number> = {};
  const mismatchByType: Record<string, number> = {};
  let invalid = 0;
  let mismatch = 0;
  let contentFixed = 0;
  let placeholderFixed = 0;
  let jiayeFixed = 0;
  const samples: { id: number; type: string; content: string; killed: string; expected: string; date: string; issue: string; platform: string; channel: string | null }[] = [];

  for (const r of rows) {
    // 先规范化预测内容（不明确→不确定；家野：家→家禽、野→野兽），再按规范化内容推导被杀。
    const content = normalizePredictionContent(String(r.t ?? ''), r.c);
    const contentChanged = content !== r.c;
    const killedEmpty = r.k == null || String(r.k).trim() === '';
    let repaired = false;
    let sampleExpected = '';

    if (content === '不确定') {
      // 占位值不参与玩法推导；kill 内容必须清空
      if (contentChanged || !killedEmpty) {
        changes.push({ id: Number(r.id), type: r.t, content: '不确定', killed: null });
        sampleExpected = '内容 → 不确定；清空被杀';
        if (contentChanged) { contentFixed++; if (String(r.t) === '家野') jiayeFixed++; }
        if (!killedEmpty) placeholderFixed++;
        repaired = true;
      }
    } else {
      const check = checkKilled(String(r.t ?? ''), content, r.k);
      if (check.status === 'invalid') {
        invalid++;
        invalidByType[r.t] = (invalidByType[r.t] ?? 0) + 1;
      } else if (check.status === 'fix' || contentChanged) {
        changes.push({
          id: Number(r.id), type: r.t, content,
          killed: check.status === 'fix' ? check.expected : r.k,
        });
        const parts: string[] = [];
        if (contentChanged) parts.push(`内容 → ${content}`);
        if (check.status === 'fix') parts.push(`被杀 → ${check.expected}`);
        sampleExpected = parts.join('；');
        if (contentChanged) { contentFixed++; if (String(r.t) === '家野') jiayeFixed++; }
        repaired = true;
      }
    }

    if (repaired) {
      byType[r.t] = (byType[r.t] ?? 0) + 1;
      if (samples.length < 200) {
        samples.push({
          id: Number(r.id), type: r.t, content: content ?? '', killed: r.k ?? '',
          expected: sampleExpected, date: r.d, issue: r.issue,
          platform: r.platform, channel: r.channel,
        });
      }
    }
    if (r.pt && r.pt !== r.t) {
      mismatch++;
      mismatchByType[`${r.t}→${r.pt}`] = (mismatchByType[`${r.t}→${r.pt}`] ?? 0) + 1;
    }
  }

  if (!apply) {
    return NextResponse.json({
      ok: true, applied: false, scanned: rows.length, fixable: changes.length, contentFixed, placeholderFixed, jiayeFixed, byType,
      invalid, invalidByType, mismatch, mismatchByType, samples,
    }, { headers: NO_STORE });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const ch of changes) {
      await conn.query(`UPDATE prediction_record SET prediction_content = ?, killed_content = ? WHERE id = ?`, [ch.content, ch.killed, ch.id]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  // 被杀内容参与信号总表覆盖号码（连中→杀肖），立即失效快照缓存
  cacheInvalidate('signals:');
  cacheInvalidate('platformCleanSummary');

  try {
    await writeActionLog({
      operator: auth.user, action: 'PLAT_DATA_CLEAN', module: 'platform', ip: clientIp(req),
      detail: `清洗预测数据：检查 ${rows.length} 条，修正 ${changes.length} 条（内容规范化 ${contentFixed} 条，清空占位被杀 ${placeholderFixed} 条；${Object.entries(byType).map(([k, v]) => `${k} ${v}`).join('、') || '无'}），未识别 ${invalid} 条，类型不一致 ${mismatch} 条`,
    });
  } catch { /* 审计失败不影响结果 */ }

  return NextResponse.json({
    ok: true, applied: true, scanned: rows.length, fixed: changes.length, contentFixed, placeholderFixed, jiayeFixed, byType,
    invalid, invalidByType, mismatch, mismatchByType,
  }, { headers: NO_STORE });
}
