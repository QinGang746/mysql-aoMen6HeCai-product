import { query } from '@/lib/db';
import { TYPE_ORDER, orderIn } from '@/lib/platform';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';

// 平台优劣：读取 platform_info（平台 × 预测名称），按具体预测类型返回
// Tab 口径：重点关注平台（plat_focus=1）/ 全部 / 具体类型（9肖、8肖…）
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.quality']);
    if (!auth.ok) return auth.res;
    const sp = new URL(req.url).searchParams;
    const focus = sp.get('focus') === '1';
    const want = sp.get('type') ?? '';

    const typeRows = await query<any>(
      `SELECT plat_type t, COUNT(*) n, SUM(ai_10_zonghe_paiming IS NOT NULL) ai
         FROM platform_info WHERE deleted_at IS NULL GROUP BY plat_type`,
    );
    const types = typeRows.map((r) => r.t as string).sort((a, b) => orderIn(TYPE_ORDER, a) - orderIn(TYPE_ORDER, b));
    const type = types.includes(want) ? want : '';

    const where = ['deleted_at IS NULL'];
    const params: any[] = [];
    if (focus) where.push('plat_focus = 1');
    if (type) { where.push('plat_type = ?'); params.push(type); }

    const rows = await query<any>(
      `SELECT id, plat_type, plat_name, plat_predict_name, plat_url_name, plat_remark, plat_reminder,
              plat_hist_max_hit, plat_hist_max_miss, plat_status, plat_focus,
              ai_01_pingtai_dengji_fenxi, ai_02_jinqi_qushi, ai_03_wendingxing_pingfen, ai_04_fengxian_dengji,
              ai_05_lianzhong_wendingxing, ai_06_yuedu_bodong, ai_07_tuijian_zhishu, ai_08_shiyong_changjing,
              ai_09_shuju_wanzhengdu, ai_10_zonghe_paiming, ai_11_hexin_youshi, personal_remark
         FROM platform_info
        WHERE ${where.join(' AND ')}
        ORDER BY FIELD(plat_type, ${types.map(() => '?').join(',')}), (ai_10_zonghe_paiming IS NULL), ai_10_zonghe_paiming, id`,
      [...params, ...types],
    );

    const [focusRow] = await query<any>(
      `SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1`,
    );

    return json({
      types, type, focusCount: Number(focusRow?.n ?? 0),
      rows: rows.map((r) => ({
        id: r.id, ptype: r.plat_type, platform: r.plat_name, name: r.plat_predict_name, urlName: r.plat_url_name,
        remark: r.plat_remark, reminder: r.plat_reminder, hit: r.plat_hist_max_hit, miss: r.plat_hist_max_miss,
        status: r.plat_status, focus: r.plat_focus,
        level: r.ai_01_pingtai_dengji_fenxi, trend: r.ai_02_jinqi_qushi,
        score: r.ai_03_wendingxing_pingfen === null ? null : Number(r.ai_03_wendingxing_pingfen),
        risk: r.ai_04_fengxian_dengji, stability: r.ai_05_lianzhong_wendingxing, wave: r.ai_06_yuedu_bodong,
        stars: r.ai_07_tuijian_zhishu, scene: r.ai_08_shiyong_changjing, complete: r.ai_09_shuju_wanzhengdu,
        rank: r.ai_10_zonghe_paiming, strength: r.ai_11_hexin_youshi, mine: r.personal_remark,
      })),
    });
  } catch (e) { return errorJson(e); }
}
