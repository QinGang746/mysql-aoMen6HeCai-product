// 系统版重点关注：阈值默认值快照读写
// GET：读取当前默认值（有快照用快照，否则代码内置默认）
// PUT：把前端当前草稿保存为默认值快照；不影响当前生效阈值
import { query } from '@/lib/db';
import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { writeActionLog } from '@/lib/auth/actionLog';
import { clientIp } from '@/lib/auth/session';
import { DEFAULT_GRADE_BOUNDS, parseGradeBounds, type GradeBounds } from '@/lib/insights/signal';
import { EXTRA_SYS_RULES, STREAK_TYPE_RULES } from '@/lib/insights/sysRules';
import { loadRuleDefaults, saveRuleDefaults, type RuleDefaults } from '@/lib/insights/ruleDefaultsDb';

export const runtime = 'nodejs';

const SETTINGS_PERM = 'system.insights.settings';

export async function GET() {
  try {
    const auth = await requireApiAuth([SETTINGS_PERM]);
    if (!auth.ok) return auth.res;
    return json({ defaults: await loadRuleDefaults() });
  } catch (e) { return errorJson(e); }
}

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
  const sensitivity = typeof body.sensitivity === 'string' ? body.sensitivity : 'standard';
  const gradeBounds = body.gradeBounds ?? null;
  if (!input.length) return json({ error: '默认配置不能为空' }, 400);
  if (input.length > 100) return json({ error: '规则数量不正确' }, 400);
  if (!['low', 'standard', 'high'].includes(sensitivity)) return json({ error: '灵敏度档位不正确' }, 400);

  // 档位边界校验（与生效阈值接口一致）
  let bounds: GradeBounds = { ...DEFAULT_GRADE_BOUNDS };
  if (gradeBounds) {
    const keys = ['low', 'standard', 'high'] as const;
    for (const k of keys) {
      const watch = Number(gradeBounds[k]?.watch);
      const high = Number(gradeBounds[k]?.high);
      if (!Number.isFinite(watch) || !Number.isFinite(high)) return json({ error: `档位边界不完整：${k}` }, 400);
      if (watch < 0 || watch > 200) return json({ error: '关注边界必须是 0-200 的数字' }, 400);
      if (high < 10 || high > 500) return json({ error: '强提醒边界必须是 10-500 的数字' }, 400);
      if (watch >= high) return json({ error: `关注边界必须小于强提醒边界（${k}）` }, 400);
      bounds[k] = { watch, high };
    }
  } else {
    bounds = parseGradeBounds(await (async () => {
      const rows = await query<{ setting_value: string }>(
        `SELECT setting_value FROM conf_system_setting WHERE setting_key = 'sys_insight_grade_bounds'`,
      );
      return rows[0]?.setting_value ?? null;
    })());
  }

  // 合法规则白名单：库内规则 + 内置兜底 + 按类型连势；派系分歧已下线
  const existing = await query<{ rule_key: string }>(`SELECT rule_key FROM conf_insight_rule_sys`);
  const valid = new Set(existing.map((r) => r.rule_key));
  valid.delete('consensus.divergence');
  for (const e of EXTRA_SYS_RULES) valid.add(e.key);
  for (const t of STREAK_TYPE_RULES) { valid.add(t.key); valid.add(`${t.key}.miss`); }

  const rules: RuleDefaults['rules'] = [];
  for (const item of input) {
    const key = typeof item.key === 'string' ? item.key : '';
    if (key === 'consensus.divergence') continue;
    if (!valid.has(key)) return json({ error: `未知规则：${key || '空'}` }, 400);
    const threshold = Number(item.threshold);
    if (key === 'contrarian.signalsOnly') {
      if (threshold !== 0 && threshold !== 1) return json({ error: '开/关型规则只能是 0 或 1' }, 400);
    } else if (!Number.isInteger(threshold) || threshold < 1 || threshold > 999) {
      return json({ error: '阈值必须是 1-999 的整数' }, 400);
    }
    rules.push({ key, threshold, enabled: item.enabled !== false && item.enabled !== 0 });
  }

  await saveRuleDefaults({ rules, sensitivity, gradeBounds: bounds }, auth.user.id);
  try {
    await writeActionLog({
      operator: auth.user, action: 'RULES_DEFAULT_SAVE', module: 'system', ip: clientIp(req),
      detail: `保存系统版阈值默认值：规则 ${rules.length} 项，灵敏度 ${sensitivity}`,
    });
  } catch (e) {
    console.error('[system-insights-rule-defaults] 写审计失败', e);
  }
  return json({ ok: true, defaults: await loadRuleDefaults() });
}
