import { pool, query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { clientIp } from '@/lib/auth/session';
import { writeActionLog } from '@/lib/auth/actionLog';

export const runtime = 'nodejs';

const PLAT_TYPES = new Set(['9肖', '8肖', '7肖', '6肖', '4肖', '2肖', '大小', '单双', '家野', '波色', '杀4肖', '杀2肖']);

class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function field(body: any, cur: any, key: string, max: number): string | null {
  const raw = body[key] === undefined ? cur[key] : body[key];
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s ? s.slice(0, max) : null;
}

function fieldReq(body: any, cur: any, key: string, max: number, label: string): string {
  const raw = body[key] === undefined ? cur[key] : body[key];
  const s = raw === null || raw === undefined ? '' : String(raw).trim();
  if (!s) throw new ApiError(400, `${label}不能为空`);
  return s.slice(0, max);
}

function fieldInt(body: any, cur: any, key: string, min: number, max: number, label: string): number | null {
  const raw = body[key] === undefined ? cur[key] : body[key];
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(400, `${label}不合法`);
  return n;
}

function fieldDec(body: any, cur: any, key: string, min: number, max: number, label: string): number | null {
  const raw = body[key] === undefined ? cur[key] : body[key];
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) throw new ApiError(400, `${label}不合法`);
  return n;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiAuth(['config.platforms.info', 'system.autofetch.sources.edit']);
    if (!auth.ok) return auth.res;
    const { id } = await params;
    const uid = Number(id);
    if (!Number.isInteger(uid) || uid <= 0) return json({ error: '平台 id 不合法' }, 400);

    const rows = await query<any>(
      `SELECT i.*,
              (SELECT COUNT(*) FROM prediction_record p WHERE p.platform_id = i.id) AS prediction_count,
              (SELECT COUNT(*) FROM prediction_record p
                WHERE p.platform_id = i.id AND p.deleted_at IS NULL) AS prediction_active_count
         FROM platform_info i
        WHERE i.id = ? AND i.deleted_at IS NULL
        LIMIT 1`,
      [uid],
    );
    if (!rows[0]) return json({ error: '平台不存在或已删除' }, 404);
    return json({
      platform: {
        ...rows[0],
        prediction_count: Number(rows[0].prediction_count ?? 0),
        prediction_active_count: Number(rows[0].prediction_active_count ?? 0),
      },
    });
  } catch (e) {
    return errorJson(e);
  }
}

// 编辑平台信息；平台名称/栏目名称变化时同步更新该平台的历史预测记录
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(['config.platforms.info', 'system.autofetch.sources.edit']);
  if (!auth.ok) return auth.res;

  const { id } = await params;
  const uid = Number(id);
  if (!Number.isInteger(uid) || uid <= 0) return json({ error: '平台 id 不合法' }, 400);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return json({ error: '请求格式不正确' }, 400);

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query<any[]>(
      `SELECT * FROM platform_info WHERE id = ? AND deleted_at IS NULL FOR UPDATE`,
      [uid],
    );
    const cur = rows[0];
    if (!cur) throw new ApiError(404, '平台不存在或已删除');

    const platType = fieldReq(body, cur, 'plat_type', 20, '平台类型');
    if (!PLAT_TYPES.has(platType)) throw new ApiError(400, '平台类型不合法');
    const platName = fieldReq(body, cur, 'plat_name', 100, '平台名称');
    const predictName = fieldReq(body, cur, 'plat_predict_name', 100, '栏目名称');
    const sheet = field(body, cur, 'source_sheet', 40);
    // source_sheet 仅用于展示/筛选，允许自动采集等来源的自定义 sheet（如 9肖-自动采集），不再限定固定的 5 个值

    const platStatusRaw = body.plat_status === undefined ? cur.plat_status : body.plat_status;
    const platStatus = Number(platStatusRaw);
    if (platStatus !== 0 && platStatus !== 1) throw new ApiError(400, '状态不合法');
    const platFocusRaw = body.plat_focus === undefined ? cur.plat_focus : body.plat_focus;
    const platFocus = Number(platFocusRaw) === 1 ? 1 : 0;
    // 平台停用时强制关闭接口获取；停用改启用时不自动开启，保持原接口开关
    const apiRaw = body.api_enabled === undefined ? cur.api_enabled : body.api_enabled;
    const wasStopped = Number(cur.plat_status) === 0;
    const apiEnabled = platStatus === 0 ? 0
      : (wasStopped && body.api_enabled === undefined ? 0 : (Number(apiRaw) === 1 ? 1 : 0));

    const next = {
      plat_type: platType,
      plat_name: platName,
      plat_predict_name: predictName,
      plat_url_name: field(body, cur, 'plat_url_name', 200),
      plat_web_url: field(body, cur, 'plat_web_url', 500),
      plat_url_display: field(body, cur, 'plat_url_display', 500),
      source_sheet: sheet,
      plat_remark: field(body, cur, 'plat_remark', 500),
      plat_reminder: field(body, cur, 'plat_reminder', 100),
      plat_hist_max_hit: field(body, cur, 'plat_hist_max_hit', 30),
      plat_hist_max_miss: field(body, cur, 'plat_hist_max_miss', 30),
      plat_sort_no: fieldInt(body, cur, 'plat_sort_no', 0, 65535, '排序号'),
      plat_status: platStatus,
      api_enabled: apiEnabled,
      plat_focus: platFocus,
      ai_01_pingtai_dengji_fenxi: field(body, cur, 'ai_01_pingtai_dengji_fenxi', 500),
      ai_02_jinqi_qushi: field(body, cur, 'ai_02_jinqi_qushi', 50),
      ai_03_wendingxing_pingfen: fieldDec(body, cur, 'ai_03_wendingxing_pingfen', 0, 100, 'AI-03 稳定性评分'),
      ai_04_fengxian_dengji: field(body, cur, 'ai_04_fengxian_dengji', 20),
      ai_05_lianzhong_wendingxing: field(body, cur, 'ai_05_lianzhong_wendingxing', 50),
      ai_06_yuedu_bodong: field(body, cur, 'ai_06_yuedu_bodong', 50),
      ai_07_tuijian_zhishu: field(body, cur, 'ai_07_tuijian_zhishu', 10),
      ai_08_shiyong_changjing: field(body, cur, 'ai_08_shiyong_changjing', 50),
      ai_09_shuju_wanzhengdu: field(body, cur, 'ai_09_shuju_wanzhengdu', 30),
      ai_10_zonghe_paiming: fieldInt(body, cur, 'ai_10_zonghe_paiming', 0, 65535, 'AI-10 综合排名'),
      ai_11_hexin_youshi: field(body, cur, 'ai_11_hexin_youshi', 100),
      personal_remark: field(body, cur, 'personal_remark', 500),
    };

    // platform_info 唯一键：plat_type + plat_name + plat_predict_name
    const [dup] = await conn.query<any[]>(
      `SELECT id FROM platform_info
        WHERE id <> ? AND plat_type = ? AND plat_name = ? AND plat_predict_name = ?
        LIMIT 1`,
      [uid, next.plat_type, next.plat_name, next.plat_predict_name],
    );
    if (dup.length) throw new ApiError(409, '同一类型下「平台名称 + 栏目名称」已存在');

    const nameChanged = next.plat_name !== cur.plat_name;
    const channelChanged = next.plat_predict_name !== cur.plat_predict_name;

    if (nameChanged || channelChanged) {
      // 预测记录唯一键不含平台类型，名称+栏目也不能和其它平台重复
      const [dupName] = await conn.query<any[]>(
        `SELECT id FROM platform_info
          WHERE id <> ? AND plat_name = ? AND plat_predict_name = ?
          LIMIT 1`,
        [uid, next.plat_name, next.plat_predict_name],
      );
      if (dupName.length) throw new ApiError(409, '平台名称 + 栏目名称已被其它平台使用，改名会产生预测记录唯一键冲突');

      const [conflict] = await conn.query<any[]>(
        `SELECT id FROM prediction_record
          WHERE (platform_id IS NULL OR platform_id <> ?)
            AND platform_name = ? AND channel_name <=> ?
          LIMIT 1`,
        [uid, next.plat_name, next.plat_predict_name],
      );
      if (conflict.length) throw new ApiError(409, '目标平台名称/栏目名称与已有预测记录冲突，请先处理重复记录');
    }

    await conn.query(
      `UPDATE platform_info SET
         plat_type=?, plat_name=?, plat_predict_name=?, plat_url_name=?, plat_web_url=?, plat_url_display=?,
         source_sheet=?, plat_remark=?, plat_reminder=?, plat_hist_max_hit=?, plat_hist_max_miss=?,
         plat_sort_no=?, plat_status=?, api_enabled=?, plat_focus=?,
         ai_01_pingtai_dengji_fenxi=?, ai_02_jinqi_qushi=?, ai_03_wendingxing_pingfen=?, ai_04_fengxian_dengji=?,
         ai_05_lianzhong_wendingxing=?, ai_06_yuedu_bodong=?, ai_07_tuijian_zhishu=?, ai_08_shiyong_changjing=?,
         ai_09_shuju_wanzhengdu=?, ai_10_zonghe_paiming=?, ai_11_hexin_youshi=?, personal_remark=?
       WHERE id=?`,
      [
        next.plat_type, next.plat_name, next.plat_predict_name, next.plat_url_name, next.plat_web_url, next.plat_url_display,
        next.source_sheet, next.plat_remark, next.plat_reminder, next.plat_hist_max_hit, next.plat_hist_max_miss,
        next.plat_sort_no, next.plat_status, next.api_enabled, next.plat_focus,
        next.ai_01_pingtai_dengji_fenxi, next.ai_02_jinqi_qushi, next.ai_03_wendingxing_pingfen, next.ai_04_fengxian_dengji,
        next.ai_05_lianzhong_wendingxing, next.ai_06_yuedu_bodong, next.ai_07_tuijian_zhishu, next.ai_08_shiyong_changjing,
        next.ai_09_shuju_wanzhengdu, next.ai_10_zonghe_paiming, next.ai_11_hexin_youshi, next.personal_remark,
        uid,
      ],
    );

    let affected = 0;
    if (nameChanged || channelChanged) {
      // 仅联动名称（唯一键口径）；分类/排序/状态为平台自由编辑项，不改写历史预测数据，
      // 展示层按 platform_info 当前分类读取（见 admin/predictions / daynav usePlatformSheet）
      const [res]: any = await conn.query(
        `UPDATE prediction_record SET platform_name = ?, channel_name = ? WHERE platform_id = ?`,
        [next.plat_name, next.plat_predict_name, uid],
      );
      affected = Number(res.affectedRows ?? 0);
    }

    await conn.query(
      `INSERT INTO conf_platform_change_log
         (platform_id, operator_id, operator_name,
          old_plat_type, old_plat_name, old_plat_predict_name,
          new_plat_type, new_plat_name, new_plat_predict_name,
          affected_predictions, ip)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        uid, auth.user.id, auth.user.username,
        cur.plat_type, cur.plat_name, cur.plat_predict_name,
        next.plat_type, next.plat_name, next.plat_predict_name,
        affected, clientIp(req),
      ],
    );

    await writeActionLog({
      operator: auth.user, action: 'PLAT_UPDATE', module: 'platform', ip: clientIp(req),
      detail: `编辑平台 id=${uid} ${cur.plat_name}·${cur.plat_predict_name} → ${next.plat_name}·${next.plat_predict_name}（同步预测 ${affected} 条）`,
    }, conn);

    await conn.commit();
    return json({ ok: true, nameChanged, channelChanged, affectedPredictions: affected });
  } catch (e) {
    try { await conn.rollback(); } catch { /* ignore */ }
    if (e instanceof ApiError) return json({ error: e.message }, e.status);
    if ((e as any)?.errno === 1062) return json({ error: '修改后与已有平台或预测记录冲突' }, 409);
    return errorJson(e);
  } finally {
    conn.release();
  }
}
