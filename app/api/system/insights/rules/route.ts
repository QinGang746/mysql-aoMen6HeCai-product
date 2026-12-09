// 系统版重点关注：阈值配置接口
// 默认层读写 conf_insight_rule_sys（与业务域 conf_insight_rule 完全独立）；
// 按人阈值 conf_user_insight_rule（scope='system'）已在读取链路生效（sysRules.loadSysRules），
// 按人配置的管理 UI 预留后续迭代。
import { pool, query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { DEFAULT_GRADE_BOUNDS, parseGradeBounds, type GradeBounds } from '@/lib/insights/signal';
import { EXTRA_SYS_RULES, STREAK_TYPE_RULES, loadExtraRuleValues, invalidateSysRuleCache } from '@/lib/insights/sysRules';
import { loadRuleDefaults } from '@/lib/insights/ruleDefaultsDb';

export const runtime = 'nodejs';

// 阈值设置（系统版）的权限码
const SETTINGS_PERM = 'system.insights.settings';

async function readBounds(): Promise<GradeBounds> {
  const rows = await query<{ setting_value: string }>(
    `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_insight_grade_bounds'`,
  );
  return parseGradeBounds(rows[0]?.setting_value);
}

export async function GET() {
  try {
    const auth = await requireApiAuth([SETTINGS_PERM]);
    if (!auth.ok) return auth.res;
    const rows = (await query<any>(
      `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
         FROM conf_insight_rule_sys ORDER BY sort_order, id`,
    )).filter((r: any) => r.rule_key !== 'consensus.divergence');
    // 内置兜底规则（明灯/重肖重号 存 conf_system_setting，不走 ENUM 规则表）
    const have = new Set(rows.map((r) => r.rule_key));
    const vals = await loadExtraRuleValues();
    for (const e of EXTRA_SYS_RULES) {
      if (!have.has(e.key)) {
        const v = vals.get(e.key) ?? { threshold: e.def, enabled: true };
        rows.push({ rule_key: e.key, rule_group: e.group, category: null, label: e.label, threshold: v.threshold, enabled: v.enabled ? 1 : 0, sort_order: e.sortOrder });
      }
    }
    for (const t of STREAK_TYPE_RULES) {
      if (!have.has(t.key)) {
        const v = vals.get(t.key) ?? { threshold: t.hit, enabled: true };
        rows.push({ rule_key: t.key, rule_group: 'streak', category: null, label: `${t.label}（连中）`, threshold: v.threshold, enabled: v.enabled ? 1 : 0, sort_order: 95 });
      }
      const missKey = `${t.key}.miss`;
      if (!have.has(missKey)) {
        const v = vals.get(missKey) ?? { threshold: t.miss, enabled: true };
        rows.push({ rule_key: missKey, rule_group: 'streak', category: null, label: `${t.label}（连断）`, threshold: v.threshold, enabled: v.enabled ? 1 : 0, sort_order: 96 });
      }
    }
    const sens = await query<{ setting_value: string }>(
      `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_insight_sensitivity'`,
    );
    return json({ rules: rows, sensitivity: sens[0]?.setting_value ?? 'standard', gradeBounds: await readBounds(), defaults: await loadRuleDefaults() });
  } catch (e) { return errorJson(e); }
}

// 已授权「阈值设置（系统）」权限的用户可调整系统域默认规则、灵敏度与档位边界；失败整体回滚
export async function PUT(req: Request) {
  const auth = await requireApiAuth([SETTINGS_PERM]);
  if (!auth.ok) return auth.res;

  let body: {
    rules?: { key?: unknown; threshold?: unknown; enabled?: unknown }[];
    sensitivity?: unknown;
    gradeBounds?: Record<string, { watch?: unknown; high?: unknown }>;
  };
  try { body = await req.json(); } catch { return json({ error: '请求体格式错误' }, 400); }
  const input = Array.isArray(body.rules) ? body.rules : [];
  const sensitivity = typeof body.sensitivity === 'string' ? body.sensitivity : null;
  const gradeBounds = body.gradeBounds ?? null;
  if (!input.length && !sensitivity && !gradeBounds) return json({ error: '没有需要保存的配置' }, 400);
  if (sensitivity && !['low', 'standard', 'high'].includes(sensitivity)) {
    return json({ error: '灵敏度档位不正确' }, 400);
  }

  // 档位边界校验（与业务版同款规则）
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

  const existing = await query<{ rule_key: string }>(`SELECT rule_key FROM conf_insight_rule_sys`);
  const valid = new Set(existing.map((r) => r.rule_key));
  // 派系分歧已下线：即使库内仍有历史行，也不再接受保存/展示
  valid.delete('consensus.divergence');
  // 内置兜底规则（如明灯样本门槛）允许保存时自动建行，无需预置 SQL
  const extraByKey = new Map(EXTRA_SYS_RULES.map((e) => [e.key, e]));
  for (const k of extraByKey.keys()) valid.add(k);
  for (const t of STREAK_TYPE_RULES) { valid.add(t.key); valid.add(`${t.key}.miss`); }
  if (input.length && !valid.size) return json({ error: '系统域规则表为空，请先执行迁移 SQL' }, 400);
  const normalized: { key: string; threshold: number; enabled: number }[] = [];
  if (input.length > 100) return json({ error: '规则数量不正确' }, 400);
  for (const item of input) {
    const key = typeof item.key === 'string' ? item.key : '';
    const threshold = Number(item.threshold);
    const enabled = item.enabled ? 1 : 0;
    if (key === 'consensus.divergence') continue; // 已下线，忽略旧页面残留
    if (!valid.has(key)) return json({ error: `未知规则：${key || '空'}` }, 400);
    // 开/关型规则允许 0/1；其余阈值必须 1-999
    if (key === 'contrarian.signalsOnly') {
      if (threshold !== 0 && threshold !== 1) return json({ error: '开/关型规则只能是 0 或 1' }, 400);
    } else if (!Number.isInteger(threshold) || threshold < 1 || threshold > 999) {
      return json({ error: '阈值必须是 1-999 的整数' }, 400);
    }
    normalized.push({ key, threshold, enabled });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    for (const r of normalized) {
      if (r.key === 'contrarian.minN') {
        // 明灯门槛：规则表为准；KV 同步一份，兼容规则表行不存在时的兜底读取
        await conn.query(
          `UPDATE conf_insight_rule_sys
              SET threshold = ?, enabled = ?, updated_by = ?
            WHERE rule_key = 'contrarian.minN'`,
          [r.threshold, r.enabled, auth.user.id],
        );
        const [curRows] = await conn.query<any[]>(`SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_contrarian_rule'`);
        let obj: { minN?: number; enabled?: boolean; signalsOnly?: number } = {};
        try { obj = JSON.parse(curRows[0]?.setting_value ?? '{}'); } catch { /* 忽略坏 JSON */ }
        obj.minN = r.threshold;
        obj.enabled = r.enabled === 1;
        await conn.query(
          `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
           VALUES ('sys_contrarian_rule', ?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
          [JSON.stringify(obj), auth.user.id],
        );
      } else if (r.key === 'contrarian.signalsOnly') {
        // 信号总表只收真明灯：存进 sys_contrarian_rule.signalsOnly（1=只收真明灯，0=含偏暗关注）
        const [curRows] = await conn.query<any[]>(`SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_contrarian_rule'`);
        let obj: { minN?: number; enabled?: boolean; signalsOnly?: number } = {};
        try { obj = JSON.parse(curRows[0]?.setting_value ?? '{}'); } catch { /* 忽略坏 JSON */ }
        obj.signalsOnly = r.threshold === 0 ? 0 : 1;
        await conn.query(
          `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
           VALUES ('sys_contrarian_rule', ?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
          [JSON.stringify(obj), auth.user.id],
        );
      } else if (r.key.startsWith('streak.type.')) {
        // 平台连势按类型阈值：存进 sys_streak_type_rules = {"9肖":{"hit":15,"miss":3,"enabled":true},...}
        const [curRows] = await conn.query<any[]>(`SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_streak_type_rules'`);
        let obj: Record<string, { hit: number; miss: number; enabled?: boolean }> = {};
        try { obj = JSON.parse(curRows[0]?.setting_value ?? '{}'); } catch { /* 忽略坏 JSON */ }
        const def = STREAK_TYPE_RULES.find((t) => r.key === t.key || r.key === `${t.key}.miss`);
        if (!def) continue;
        const cur = obj[def.type] ?? { hit: def.hit, miss: def.miss, enabled: true };
        if (r.key === def.key) cur.hit = r.threshold;
        else cur.miss = r.threshold;
        cur.enabled = r.enabled === 1;
        obj[def.type] = cur;
        await conn.query(
          `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
           VALUES ('sys_streak_type_rules', ?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
          [JSON.stringify(obj), auth.user.id],
        );
      } else if (r.key.startsWith('pattern.')) {
        // 重肖/重号阈值逐条存储，避免合并成一个 JSON 超过 setting_value varchar(255)
        await conn.query(
          `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
           VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
          [`sys_pattern_rule.${r.key}`, JSON.stringify({ threshold: r.threshold, enabled: r.enabled === 1 }), auth.user.id],
        );
      } else {
        await conn.query(
          `UPDATE conf_insight_rule_sys
              SET threshold = ?, enabled = ?, updated_by = ?
            WHERE rule_key = ?`,
          [r.threshold, r.enabled, auth.user.id, r.key],
        );
      }
    }
    if (sensitivity) {
      await conn.query(
        `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
         VALUES ('sys_insight_sensitivity', ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
        [sensitivity, auth.user.id],
      );
    }
    if (boundsJson) {
      await conn.query(
        `INSERT INTO conf_system_setting (setting_key, setting_value, updated_by)
         VALUES ('sys_insight_grade_bounds', ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
        [boundsJson, auth.user.id],
      );
    }
    await conn.commit();
    invalidateSysRuleCache();
  } catch (e) {
    await conn.rollback();
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  } finally {
    conn.release();
  }

  // 审计失败不影响已提交的配置，避免“保存成功但不关弹窗”
  try {
    await writeActionLog({
      operator: auth.user, action: 'RULES_SAVE', module: 'system', ip: clientIp(req),
      detail: `保存系统版阈值设置：规则 ${normalized.length} 项${sensitivity ? `，灵敏度档位 ${sensitivity}` : ''}${boundsJson ? '，自定义分级边界' : ''}`,
    });
  } catch (e) {
    console.error('[system-insights-rules] 写审计失败', e);
  }

  const rows = (await query<any>(
    `SELECT rule_key, rule_group, category, label, threshold, enabled, sort_order
       FROM conf_insight_rule_sys ORDER BY sort_order, id`,
  )).filter((r: any) => r.rule_key !== 'consensus.divergence');
  const sens = await query<{ setting_value: string }>(
    `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_insight_sensitivity'`,
  );
  return json({ rules: rows, sensitivity: sens[0]?.setting_value ?? 'standard', gradeBounds: await readBounds(), defaults: await loadRuleDefaults() });
}
