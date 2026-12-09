import { pool, query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { DEFAULT_GRADE_BOUNDS, parseGradeBounds, type GradeBounds } from '@/lib/insights/signal';

export const runtime = 'nodejs';

// 阈值设置的权限码（conf_menu action 类型）：权限配置页勾选授权；超管直通
const SETTINGS_PERM = 'overview.insights.settings';

type Body = {
  rules?: { key?: unknown; threshold?: unknown; enabled?: unknown }[];
  sensitivity?: unknown;
  gradeBounds?: Record<string, { watch?: unknown; high?: unknown }>;
};

async function readBounds(): Promise<GradeBounds> {
  const rows = await query<{ setting_value: string }>(
    `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'insight_grade_bounds'`,
  );
  return parseGradeBounds(rows[0]?.setting_value);
}

export async function GET() {
  try {
    const auth = await requireApiAuth([SETTINGS_PERM]);
    if (!auth.ok) return auth.res;
    const rows = (await query<any>(
      `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
         FROM conf_insight_rule ORDER BY sort_order, id`,
    )).filter((r: any) => r.rule_key !== 'consensus.divergence');
    const sens = await query<{ setting_value: string }>(
      `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'insight_sensitivity'`,
    );
    return json({ rules: rows, sensitivity: sens[0]?.setting_value ?? 'standard', gradeBounds: await readBounds() });
  } catch (e) { return errorJson(e); }
}

// 已授权「阈值设置」权限的用户可调整阈值、灵敏度档位与档位边界；规则 key 白名单，失败整体回滚
export async function PUT(req: Request) {
  const auth = await requireApiAuth([SETTINGS_PERM]);
  if (!auth.ok) return auth.res;

  let body: Body;
  try { body = await req.json(); } catch { return json({ error: '请求体格式错误' }, 400); }
  const input = Array.isArray(body.rules) ? body.rules : [];
  const sensitivity = typeof body.sensitivity === 'string' ? body.sensitivity : null;
  const gradeBounds = body.gradeBounds ?? null;
  if (!input.length && !sensitivity && !gradeBounds) return json({ error: '没有需要保存的配置' }, 400);
  if (sensitivity && !['low', 'standard', 'high'].includes(sensitivity)) {
    return json({ error: '灵敏度档位不正确' }, 400);
  }

  // 档位边界校验：三档齐全，watch 0-200 / high 10-500 的百分比；watch 必须小于 high
  let boundsJson: string | null = null;
  if (gradeBounds) {
    const keys = ['low', 'standard', 'high'] as const;
    const parsed: GradeBounds = { ...DEFAULT_GRADE_BOUNDS };
    for (const k of keys) {
      const watch = Number(gradeBounds[k]?.watch);
      const high = Number(gradeBounds[k]?.high);
      if (!Number.isFinite(watch) || !Number.isFinite(high)) return json({ error: `档位边界不完整：${k}` }, 400);
      if (watch < 0 || watch > 200) return json({ error: '关注边界必须是 0-200 的数字' }, 400);
      if (high < 10 || high > 500) return json({ error: '强提醒边界必须是 10-500 的数字' }, 400);
      if (watch >= high) return json({ error: `关注边界必须小于强提醒边界（${k}）` }, 400);
      parsed[k] = { watch, high };
    }
    boundsJson = JSON.stringify(parsed);
  }

  const existing = await query<{ rule_key: string }>(`SELECT rule_key FROM conf_insight_rule`);
  const valid = new Set(existing.map((r) => r.rule_key));
  // 派系分歧已下线
  valid.delete('consensus.divergence');
  const normalized: { key: string; threshold: number; enabled: number }[] = [];
  if (input.length > 100) return json({ error: '规则数量不正确' }, 400);
  for (const item of input) {
    const key = typeof item.key === 'string' ? item.key : '';
    const threshold = Number(item.threshold);
    const enabled = item.enabled ? 1 : 0;
    if (key === 'consensus.divergence') continue; // 已下线，忽略旧页面残留
    if (!valid.has(key)) return json({ error: `未知规则：${key || '空'}` }, 400);
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 999) {
      return json({ error: '阈值必须是 1-999 的整数' }, 400);
    }
    normalized.push({ key, threshold, enabled });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const r of normalized) {
      await conn.query(
        `UPDATE conf_insight_rule
            SET threshold = ?, enabled = ?, updated_by = ?
          WHERE rule_key = ?`,
        [r.threshold, r.enabled, auth.user.id, r.key],
      );
    }
    if (sensitivity) {
      await conn.query(
        `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
         VALUES ('insight_sensitivity', ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
        [sensitivity, auth.user.id],
      );
    }
    if (boundsJson) {
      await conn.query(
        `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
         VALUES ('insight_grade_bounds', ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
        [boundsJson, auth.user.id],
      );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }

  await writeActionLog({
    operator: auth.user, action: 'RULES_SAVE', module: 'system', ip: clientIp(req),
    detail: `保存业务版阈值设置：规则 ${normalized.length} 项${sensitivity ? `，灵敏度档位 ${sensitivity}` : ''}${boundsJson ? '，自定义分级边界' : ''}`,
  });

  const rows = (await query<any>(
    `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
       FROM conf_insight_rule ORDER BY sort_order, id`,
  )).filter((r: any) => r.rule_key !== 'consensus.divergence');
  const sens = await query<{ setting_value: string }>(
    `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'insight_sensitivity'`,
  );
  return json({ rules: rows, sensitivity: sens[0]?.setting_value ?? 'standard', gradeBounds: await readBounds() });
}
