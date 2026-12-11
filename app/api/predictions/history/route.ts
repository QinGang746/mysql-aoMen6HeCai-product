// 预测历史（按平台栏目）：左侧月份目录 + 右侧该月预测明细，最新在前。
// 明细含「截至该期的历史最大连中/连断」：按已结算记录（命中/未命中）正序累计，待开奖不参与连势。
import { NextRequest, NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireApiAuth } from '@/lib/auth/guard';
import { isPlaceholderContent } from '@/lib/predictionValidate';
import { computePrefixMax } from '@/lib/streak';

export const runtime = 'nodejs';
const NO_STORE = { 'Cache-Control': 'no-store' };

type MonthRow = { m: string; n: number };
type Row = {
  id: number; d: string; issue: string | null; content: string | null; killed: string | null; h: string | null;
  type: string; platform: string; url_display: string | null; url_target: string | null;
  dn: number | null; dz: string | null; dw: string | null; dc: string | null;
};

export async function GET(req: NextRequest) {
  // 调用方：信号总表 / 平台信息 / 预测数据（任一处权限即可）
  const auth = await requireApiAuth(['system.insights.signals', 'config.platforms', 'admin.predictions', 'platform.extract', 'platform.monthly', 'system.insights.streak', 'system.insights.turning']);
  if (!auth.ok) return auth.res;

  const sp = req.nextUrl.searchParams;
  const platformId = Number(sp.get('platformId'));
  if (!Number.isInteger(platformId) || platformId <= 0) {
    return NextResponse.json({ error: 'platformId 不合法' }, { status: 400, headers: NO_STORE });
  }
  const channel = (sp.get('channel') ?? '').trim().slice(0, 120);
  const channelSql = channel ? 'AND channel_name = ?' : '';
  const channelArgs = channel ? [channel] : [];
  const monthArg = (sp.get('month') ?? '').trim();
  const monthOk = /^\d{4}-\d{2}$/.test(monthArg);

  const months = await query<MonthRow>(
    `SELECT DATE_FORMAT(draw_date, '%Y-%m') m, COUNT(*) n
       FROM prediction_record
      WHERE deleted_at IS NULL AND platform_id = ? ${channelSql} AND draw_date IS NOT NULL
      GROUP BY m
      ORDER BY m DESC`,
    [platformId, ...channelArgs],
  );

  const selected = monthOk && months.some((x) => x.m === monthArg)
    ? monthArg
    : (months[0]?.m ?? '');

  let rows: {
    id: number; date: string; issue: string | null; content: string | null; killed: string | null;
    hit: string | null; type: string; platform: string; urlDisplay: string | null; urlTarget: string | null;
    maxHit: number; maxMiss: number;
    draw: { num: string; zodiac: string | null; wuxing: string | null; color: string | null } | null;
  }[] = [];

  if (selected) {
    // 取截至所选月份的全部已结算历史，正序累计「截至该期的最大连中/连断」
    const all = await query<Row>(
      `SELECT p.id, DATE_FORMAT(p.draw_date, '%Y-%m-%d') d, p.issue_number issue,
              p.prediction_content content, p.killed_content killed, p.hit_result h,
              p.predict_type type, p.platform_name platform, p.url_display, p.url_target,
              d.special_number dn, d.special_zodiac dz, d.special_wuxing dw, d.special_color dc
         FROM prediction_record p
         LEFT JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        WHERE p.deleted_at IS NULL AND p.platform_id = ? ${channelSql}
          AND p.draw_date < DATE_ADD(CONCAT(?, '-01'), INTERVAL 1 MONTH)
        ORDER BY p.draw_date ASC, p.id ASC`,
      [platformId, ...channelArgs, selected],
    );
    const snap = new Map<number, { maxHit: number; maxMiss: number }>();
    const prefix = computePrefixMax(all.map((r) => {
      const placeholder = isPlaceholderContent(r.content);
      return {
        hit: r.h === '命中',
        placeholder,
        pending: r.h === '待开奖' && !placeholder,
      };
    }));
    all.forEach((r, idx) => {
      snap.set(Number(r.id), { maxHit: prefix.maxHit[idx], maxMiss: prefix.maxMiss[idx] });
    });
    // 当月明细：从旧到新；序号按展示顺序
    rows = all
      .filter((r) => r.d.startsWith(selected))
      .map((r) => ({
        id: Number(r.id), date: r.d, issue: r.issue, content: r.content, killed: r.killed, hit: r.h,
        type: r.type, platform: r.platform, urlDisplay: r.url_display, urlTarget: r.url_target,
        maxHit: snap.get(Number(r.id))?.maxHit ?? 0,
        maxMiss: snap.get(Number(r.id))?.maxMiss ?? 0,
        draw: r.dn == null ? null : {
          num: String(r.dn).padStart(2, '0'),
          zodiac: r.dz,
          wuxing: r.dw,
          color: r.dc,
        },
      }));
  }

  const [pinfo] = await query<any>(
    `SELECT plat_name, plat_web_url, plat_url_display
       FROM platform_info WHERE id = ? AND deleted_at IS NULL LIMIT 1`,
    [platformId],
  );
  return NextResponse.json({
    platformId,
    platformName: pinfo?.plat_name ?? null,
    platformUrl: pinfo?.plat_web_url ?? null,
    platformUrlDisplay: pinfo?.plat_url_display ?? null,
    channel: channel || null,
    month: selected || null,
    months: months.map((m) => ({ month: m.m, count: Number(m.n) })),
    rows,
  }, { headers: NO_STORE });
}
