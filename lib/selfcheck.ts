// 系统自检：只读检查注册表。所有检查只做 SELECT / 文件读取，不修改数据。
import fs from 'node:fs';
import path from 'node:path';
import { query } from '@/lib/db';

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip';
export type CheckSeverity = 'P0' | 'P1' | 'P2';
export type CheckDetail = { label: string; extra?: string };
export type CheckItem = {
  key: string;
  category: string;
  title: string;
  severity: CheckSeverity;
  status: CheckStatus;
  detail: string;
  suggestion?: string;
  details?: CheckDetail[];
  durationMs: number;
};

const ok = (key: string, category: string, title: string, severity: CheckSeverity, detail = '', durationMs = 0): CheckItem => ({
  key, category, title, severity, status: 'pass', detail, durationMs,
});
const warn = (key: string, category: string, title: string, severity: CheckSeverity, detail: string, suggestion?: string, durationMs = 0): CheckItem => ({
  key, category, title, severity, status: 'warn', detail, suggestion, durationMs,
});
const fail = (key: string, category: string, title: string, severity: CheckSeverity, detail: string, suggestion?: string, durationMs = 0): CheckItem => ({
  key, category, title, severity, status: 'fail', detail, suggestion, durationMs,
});

async function runCheck(
  key: string, category: string, title: string, severity: CheckSeverity,
  fn: () => Promise<CheckItem | { detail?: string; suggestion?: string; status?: CheckStatus }>,
): Promise<CheckItem> {
  const t0 = Date.now();
  try {
    const r = await fn();
    if ('key' in r) return { ...r, durationMs: Date.now() - t0 };
    return {
      key, category, title, severity,
      status: r.status ?? 'pass',
      detail: r.detail ?? '',
      suggestion: r.suggestion,
      durationMs: Date.now() - t0,
    };
  } catch (e) {
    return fail(key, category, title, severity, e instanceof Error ? e.message : String(e),
      '检查执行异常；请查看服务端日志或确认数据库可用。', Date.now() - t0);
  }
}

const n = (v: unknown) => Number(v ?? 0);
const attach = (it: CheckItem, details: CheckDetail[]): CheckItem => ({ ...it, details });

export async function runSelfChecks(): Promise<CheckItem[]> {
  const root = process.cwd();
  const items: CheckItem[] = [];

  // ── 数据库基础 ──
  items.push(await runCheck('db.connect', '数据库', '数据库连接与版本', 'P0', async () => {
    const [r] = await query<any>('SELECT VERSION() v, DATABASE() db, NOW() now');
    return { detail: `MySQL ${r.v} · ${r.db} · 服务器时间 ${r.now}` };
  }));

  items.push(await runCheck('db.tables', '数据库', '关键数据表存在', 'P0', async () => {
    const expected = [
      'platform_info', 'prediction_record', 'draw_history', 'conf_menu', 'conf_user_account', 'conf_user_session',
      'conf_fetch_task', 'conf_fetch_log', 'conf_fetch_pending', 'conf_number_map', 'conf_pick_scheme',
      'conf_selfcheck_run', 'conf_insight_rule_sys', 'conf_user_action_log',
    ];
    const rows = await query<any>(`SELECT TABLE_NAME t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`);
    const have = new Set(rows.map((x) => x.t));
    const missing = expected.filter((t) => !have.has(t));
    return missing.length
      ? fail('db.tables', '数据库', '关键数据表存在', 'P0', `缺少：${missing.join('、')}`, '执行对应版本的数据库升级 SQL。')
      : ok('db.tables', '数据库', '关键数据表存在', 'P0', `已检查 ${expected.length} 张关键表`);
  }));

  items.push(await runCheck('db.columns', '数据库', '关键字段存在', 'P0', async () => {
    const checks: [string, string][] = [
      ['conf_pick_scheme', 'any_numbers_text'],
      ['conf_pick_scheme', 'any_count'],
      ['platform_info', 'plat_focus'],
      ['platform_info', 'plat_web_url'],
      ['prediction_record', 'import_batch'],
      ['conf_menu', 'menu_scope'],
    ];
    const rows = await query<any>(
      `SELECT TABLE_NAME t, COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`,
    );
    const have = new Set(rows.map((x) => `${x.t}.${x.c}`));
    const missing = checks.filter(([t, c]) => !have.has(`${t}.${c}`)).map(([t, c]) => `${t}.${c}`);
    return missing.length
      ? fail('db.columns', '数据库', '关键字段存在', 'P0', `缺少：${missing.join('、')}`, '执行最新数据库升级 SQL。')
      : ok('db.columns', '数据库', '关键字段存在', 'P0', `已检查 ${checks.length} 个关键字段`);
  }));

  items.push(await runCheck('db.indexes', '数据库', '预测/采集关键索引', 'P1', async () => {
    const rows = await query<any>(
      `SELECT DISTINCT INDEX_NAME n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prediction_record'`,
    );
    const have = new Set(rows.map((x) => x.n));
    const expected = ['idx_alive_type_date_hit', 'idx_platform_alive_date', 'idx_name_channel_alive_date', 'idx_hit_agg'];
    const missing = expected.filter((x) => !have.has(x));
    return missing.length
      ? warn('db.indexes', '数据库', '预测/采集关键索引', 'P1', `缺少索引：${missing.join('、')}`, '执行性能索引 SQL；索引缺失会拖慢日期导航和信号统计。')
      : ok('db.indexes', '数据库', '预测/采集关键索引', 'P1', '关键索引齐全');
  }));

  // ── 菜单 / 权限 ──
  items.push(await runCheck('menu.dup', '菜单权限', '菜单 code / path 重复', 'P0', async () => {
    const [codeRows, pathRows] = await Promise.all([
      query<any>(`SELECT code, COUNT(*) n FROM conf_menu GROUP BY code HAVING n > 1`),
      query<any>(`SELECT path, COUNT(*) n FROM conf_menu WHERE path <> '' GROUP BY path HAVING n > 1`),
    ]);
    const bad = [...codeRows.map((r) => `code=${r.code}`), ...pathRows.map((r) => `path=${r.path}`)];
    return bad.length ? fail('menu.dup', '菜单权限', '菜单 code / path 重复', 'P0', bad.join('；'), '清理重复菜单行后再授权。')
      : ok('menu.dup', '菜单权限', '菜单 code / path 重复', 'P0', '未发现重复');
  }));

  items.push(await runCheck('menu.parent', '菜单权限', '菜单父级完整性', 'P0', async () => {
    const rows = await query<any>(
      `SELECT c.code, c.parent_code FROM conf_menu c
        WHERE c.parent_code <> '' AND NOT EXISTS (SELECT 1 FROM conf_menu p WHERE p.code = c.parent_code)`,
    );
    return rows.length ? fail('menu.parent', '菜单权限', '菜单父级完整性', 'P0',
      rows.map((r) => `${r.code}→${r.parent_code}`).join('；'), '修正 parent_code 或补齐父级菜单。')
      : ok('menu.parent', '菜单权限', '菜单父级完整性', 'P0', '父级完整');
  }));

  items.push(await runCheck('menu.paths', '菜单权限', '菜单路径对应页面文件', 'P1', async () => {
    const rows = await query<any>(`SELECT code, title, path FROM conf_menu WHERE status = 1 AND path IS NOT NULL AND path <> ''`);
    const missing: string[] = [];
    for (const r of rows) {
      const p = String(r.path).split('?')[0];
      const file = p === '/' ? path.join(root, 'app', 'page.tsx') : path.join(root, 'app', p.replace(/^\//, ''), 'page.tsx');
      if (!fs.existsSync(file)) missing.push(`${r.code} (${p})`);
    }
    return missing.length ? fail('menu.paths', '菜单权限', '菜单路径对应页面文件', 'P1', missing.join('；'), '检查菜单 path 是否拼写错误或页面文件是否缺失。')
      : ok('menu.paths', '菜单权限', '菜单路径对应页面文件', 'P1', `已检查 ${rows.length} 个启用页面菜单`);
  }));

  items.push(await runCheck('perm.orphan', '菜单权限', '授权孤儿记录', 'P1', async () => {
    const [a, b] = await Promise.all([
      query<any>(`SELECT COUNT(*) n FROM conf_user_menu um WHERE NOT EXISTS (SELECT 1 FROM conf_menu m WHERE m.code = um.menu_code)`),
      query<any>(`SELECT COUNT(*) n FROM conf_user_system_menu um WHERE NOT EXISTS (SELECT 1 FROM conf_menu m WHERE m.code = um.menu_code)`),
    ]);
    const total = n(a[0]?.n) + n(b[0]?.n);
    return total ? warn('perm.orphan', '菜单权限', '授权孤儿记录', 'P1', `业务授权 ${a[0]?.n} 条、系统授权 ${b[0]?.n} 条指向已不存在的菜单`, '清理孤儿授权，避免权限树出现空节点。')
      : ok('perm.orphan', '菜单权限', '授权孤儿记录', 'P1', '无孤儿授权');
  }));

  items.push(await runCheck('perm.superadmin', '菜单权限', '超级管理员账号', 'P0', async () => {
    const rows = await query<any>(`SELECT COUNT(*) n FROM conf_user_account WHERE role = 'super_admin' AND status = 1 AND deleted_at IS NULL`);
    return n(rows[0]?.n) ? ok('perm.superadmin', '菜单权限', '超级管理员账号', 'P0', `可用超管 ${rows[0].n} 个`)
      : fail('perm.superadmin', '菜单权限', '超级管理员账号', 'P0', '没有可用的超级管理员账号', '立即恢复内置 admin 账号，避免无人可管理系统。');
  }));

  // ── 业务数据一致性 ──
  items.push(await runCheck('data.orphan_pred', '数据一致性', '孤儿预测（平台不存在）', 'P1', async () => {
    const [r] = await query<any>(
      `SELECT COUNT(*) n FROM prediction_record p WHERE p.deleted_at IS NULL AND p.platform_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM platform_info i WHERE i.id = p.platform_id)`,
    );
    return n(r?.n) ? warn('data.orphan_pred', '数据一致性', '孤儿预测（平台不存在）', 'P1', `${r.n} 条`, '确认平台是否被误删；必要时归档或重新绑定平台。')
      : ok('data.orphan_pred', '数据一致性', '孤儿预测（平台不存在）', 'P1', '无孤儿预测');
  }));

  items.push(await runCheck('data.dup_pred', '数据一致性', '预测逻辑重复键', 'P0', async () => {
    const [r] = await query<any>(
      `SELECT COUNT(*) n FROM (
         SELECT draw_date, issue_number, platform_name, channel_name, COUNT(*) c
           FROM prediction_record WHERE deleted_at IS NULL
          GROUP BY draw_date, issue_number, platform_name, channel_name HAVING c > 1) t`,
    );
    return n(r?.n) ? fail('data.dup_pred', '数据一致性', '预测逻辑重复键', 'P0', `${r.n} 组重复`, '检查导入/保存去重逻辑，并清理重复记录。')
      : ok('data.dup_pred', '数据一致性', '预测逻辑重复键', 'P0', '无重复');
  }));

  items.push(await runCheck('data.pending_with_draw', '数据一致性', '挂起但已有开奖', 'P0', async () => {
    const [r] = await query<any>(
      `SELECT COUNT(*) n FROM conf_fetch_pending pp
         JOIN draw_history d ON d.draw_year = pp.draw_year AND d.issue_number = pp.draw_no AND d.status = 1
        WHERE pp.flushed_at IS NULL`,
    );
    return n(r?.n) ? warn('data.pending_with_draw', '数据一致性', '挂起但已有开奖', 'P0', `${r.n} 条`, '在挂起区点「结算落库」，或检查自动结算任务。')
      : ok('data.pending_with_draw', '数据一致性', '挂起但已有开奖', 'P0', '无积压');
  }));

  items.push(await runCheck('data.pred_pending_with_draw', '数据一致性', '历史预测已开奖但仍待开奖', 'P0', async () => {
    const rows = await query<any>(
      `SELECT p.id, p.platform_name, p.channel_name, p.draw_date, p.issue_number
         FROM prediction_record p
         JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        WHERE p.deleted_at IS NULL AND p.hit_result = '待开奖'
          AND p.prediction_content NOT IN ('不确定','不明确') ORDER BY p.draw_date DESC LIMIT 200`,
    );
    const [cnt] = await query<any>(`SELECT COUNT(*) n FROM prediction_record p
         JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        WHERE p.deleted_at IS NULL AND p.hit_result = '待开奖'
          AND p.prediction_content NOT IN ('不确定','不明确')`);
    return rows.length ? attach(warn('data.pred_pending_with_draw', '数据一致性', '历史预测已开奖但仍待开奖', 'P0', `${n(cnt?.n)} 条`, '在预测录入或平台信息执行「更新结果 / 重算历史命中」。'),
      rows.map((x) => ({ label: `#${x.id} ${x.platform_name} / ${x.channel_name ?? ''}`, extra: `${x.draw_date ?? ''} ${x.issue_number ?? ''}期` })))
      : ok('data.pred_pending_with_draw', '数据一致性', '历史预测已开奖但仍待开奖', 'P0', '无积压');
  }));

  items.push(await runCheck('data.future_pred', '数据一致性', '未来日期预测', 'P1', async () => {
    const [r] = await query<any>(`SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND draw_date > CURDATE()`);
    return n(r?.n) ? warn('data.future_pred', '数据一致性', '未来日期预测', 'P1', `${r.n} 条`, '确认是否旧版未开奖入库遗留；新规则不写入未来日期。')
      : ok('data.future_pred', '数据一致性', '未来日期预测', 'P1', '无未来日期');
  }));

  items.push(await runCheck('data.dup_pending', '数据一致性', '挂起重复键', 'P0', async () => {
    const [r] = await query<any>(
      `SELECT COUNT(*) n FROM (
         SELECT platform_id, draw_year, draw_no, channel_name, COUNT(*) c
           FROM conf_fetch_pending WHERE flushed_at IS NULL
          GROUP BY platform_id, draw_year, draw_no, channel_name HAVING c > 1) t`,
    );
    return n(r?.n) ? fail('data.dup_pending', '数据一致性', '挂起重复键', 'P0', `${r.n} 组重复`, '检查挂起写入去重逻辑并清理重复行。')
      : ok('data.dup_pending', '数据一致性', '挂起重复键', 'P0', '无重复');
  }));

  items.push(await runCheck('data.draw_dup', '数据一致性', '开奖年+期重复', 'P0', async () => {
    const [r] = await query<any>(
      `SELECT COUNT(*) n FROM (SELECT draw_year, issue_number, COUNT(*) c FROM draw_history GROUP BY draw_year, issue_number HAVING c > 1) t`,
    );
    return n(r?.n) ? fail('data.draw_dup', '数据一致性', '开奖年+期重复', 'P0', `${r.n} 组重复`, '开奖唯一键被破坏，需人工核对。')
      : ok('data.draw_dup', '数据一致性', '开奖年+期重复', 'P0', '无重复');
  }));

  items.push(await runCheck('data.number_map', '数据一致性', '号码对照完整性', 'P1', async () => {
    const rows = await query<any>(
      `SELECT lunar_year y, COUNT(*) n FROM conf_number_map GROUP BY lunar_year HAVING n <> 49 ORDER BY y`,
    );
    return rows.length ? warn('data.number_map', '数据一致性', '号码对照完整性', 'P1',
      rows.map((r) => `${r.y} 年 ${r.n} 码`).join('；'), '检查 conf_number_map 是否有缺号。')
      : ok('data.number_map', '数据一致性', '号码对照完整性', 'P1', '各农历年均 49 码');
  }));

  items.push(await runCheck('data.stage_expired', '数据一致性', '过期草稿暂存', 'P2', async () => {
    const [r] = await query<any>(`SELECT COUNT(*) n FROM conf_entry_check_stage WHERE expires_at < NOW()`);
    return n(r?.n) ? warn('data.stage_expired', '数据一致性', '过期草稿暂存', 'P2', `${r.n} 行已过期`, '下次打开平台提取器预览会自动清理；也可手动清理。')
      : ok('data.stage_expired', '数据一致性', '过期草稿暂存', 'P2', '无过期暂存');
  }));

  // ── 平台数据 ──
  items.push(await runCheck('platform.no_url', '平台数据', '启用平台缺少完整网页地址', 'P1', async () => {
    const [cnt] = await query<any>(
      `SELECT COUNT(*) n, SUM(api_enabled = 1) api FROM platform_info
        WHERE deleted_at IS NULL AND plat_status = 1 AND (plat_web_url IS NULL OR plat_web_url = '')`,
    );
    const tops = await query<any>(
      `SELECT id, plat_name, plat_predict_name, api_enabled FROM platform_info
        WHERE deleted_at IS NULL AND plat_status = 1 AND (plat_web_url IS NULL OR plat_web_url = '')
        ORDER BY id LIMIT 200`,
    );
    const total = n(cnt?.n);
    if (!total) return ok('platform.no_url', '平台数据', '启用平台缺少完整网页地址', 'P1', '启用平台均有地址');
    const it = warn('platform.no_url', '平台数据', '启用平台缺少完整网页地址', 'P1',
      `${total} 个启用平台无实际 URL${n(cnt?.api) ? `，其中 ${cnt.api} 个已开启接口` : ''}${tops.length ? `：${tops.slice(0, 6).map((x) => `${x.plat_name}/${x.plat_predict_name}`).join('、')}` : ''}`,
      '在平台信息补全「完整网页地址」，或停用这些平台，避免自动采集/跳转失效。');
    return attach(it, tops.map((x) => ({ label: `#${x.id} ${x.plat_name} / ${x.plat_predict_name}`, extra: Number(x.api_enabled) ? '接口已开启' : '接口未开启' })));
  }));

  items.push(await runCheck('platform.bad_url', '平台数据', '启用平台 URL 非 http', 'P2', async () => {
    const rows = await query<any>(
      `SELECT id, plat_name, plat_predict_name, plat_web_url FROM platform_info WHERE deleted_at IS NULL AND plat_status = 1
        AND plat_web_url IS NOT NULL AND plat_web_url <> '' AND plat_web_url NOT LIKE 'http%' LIMIT 200`,
    );
    const [cnt] = await query<any>(`SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_status = 1
        AND plat_web_url IS NOT NULL AND plat_web_url <> '' AND plat_web_url NOT LIKE 'http%'`);
    return rows.length ? attach(warn('platform.bad_url', '平台数据', '启用平台 URL 非 http', 'P2', `${n(cnt?.n)} 个平台地址不是 http/https`, '修正为完整网址或停用；非 http 地址无法自动采集和跳转。'),
      rows.map((x) => ({ label: `#${x.id} ${x.plat_name} / ${x.plat_predict_name}`, extra: x.plat_web_url })))
      : ok('platform.bad_url', '平台数据', '启用平台 URL 非 http', 'P2', '启用平台 URL 格式正常');
  }));

  items.push(await runCheck('platform.type_mismatch', '平台数据', '预测类型与平台信息不一致', 'P1', async () => {
    const rows = await query<any>(
      `SELECT p.id, p.platform_name, p.channel_name, p.predict_type, p.draw_date, p.issue_number, i.plat_type
         FROM prediction_record p JOIN platform_info i ON i.id = p.platform_id
        WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND p.predict_type <> i.plat_type
        ORDER BY p.draw_date DESC LIMIT 200`,
    );
    const [cnt] = await query<any>(`SELECT COUNT(*) n FROM prediction_record p JOIN platform_info i ON i.id = p.platform_id
        WHERE p.deleted_at IS NULL AND i.deleted_at IS NULL AND p.predict_type <> i.plat_type`);
    return rows.length ? attach(warn('platform.type_mismatch', '平台数据', '预测类型与平台信息不一致', 'P1', `${n(cnt?.n)} 条预测记录的 predict_type 与平台当前类型不同`, '核对是否平台换类型后的历史记录；必要时人工修正或保留历史口径。'),
      rows.map((x) => ({ label: `#${x.id} ${x.platform_name} / ${x.channel_name ?? ''}`, extra: `${x.draw_date ?? '日期未知'} · ${x.issue_number ?? '期号未知'}期 · 记录 ${x.predict_type} → 平台 ${x.plat_type}` })))
      : ok('platform.type_mismatch', '平台数据', '预测类型与平台信息不一致', 'P1', '类型一致');
  }));

  items.push(await runCheck('platform.focus_disabled', '平台数据', '重点平台被停用', 'P2', async () => {
    const rows = await query<any>(
      `SELECT id, plat_name, plat_predict_name FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1 AND plat_status <> 1 LIMIT 200`,
    );
    const [cnt] = await query<any>(`SELECT COUNT(*) n FROM platform_info WHERE deleted_at IS NULL AND plat_focus = 1 AND plat_status <> 1`);
    return rows.length ? attach(warn('platform.focus_disabled', '平台数据', '重点平台被停用', 'P2', `${n(cnt?.n)} 个重点关注平台处于停用状态`, '确认是否还需要关注；否则取消重点标记。'),
      rows.map((x) => ({ label: `#${x.id} ${x.plat_name} / ${x.plat_predict_name}` })))
      : ok('platform.focus_disabled', '平台数据', '重点平台被停用', 'P2', '无停用的重点平台');
  }));

  items.push(await runCheck('data.bad_content', '数据一致性', '预测内容为空', 'P2', async () => {
    const rows = await query<any>(
      `SELECT id, platform_name, channel_name, draw_date, issue_number, prediction_content FROM prediction_record WHERE deleted_at IS NULL
        AND (prediction_content IS NULL OR TRIM(prediction_content) = '') ORDER BY draw_date DESC LIMIT 200`,
    );
    const [cnt] = await query<any>(`SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL
        AND (prediction_content IS NULL OR TRIM(prediction_content) = '')`);
    return rows.length ? attach(warn('data.bad_content', '数据一致性', '预测内容为空', 'P2', `${n(cnt?.n)} 条`, '这些记录不会产生有效信号，可人工核对或清理；「不明确」为合法占位值，不在此项统计。'),
      rows.map((x) => ({ label: `#${x.id} ${x.platform_name} / ${x.channel_name ?? ''}`, extra: `${x.draw_date ?? '日期未知'} · ${x.issue_number ?? '期号未知'}期 · 内容：${x.prediction_content || '（空）'}` })))
      : ok('data.bad_content', '数据一致性', '预测内容为空', 'P2', '无空内容');
  }));

  items.push(await runCheck('data.pred_no_platform', '数据一致性', '预测记录无平台归属', 'P2', async () => {
    const [r] = await query<any>(`SELECT COUNT(*) n FROM prediction_record WHERE deleted_at IS NULL AND platform_id IS NULL`);
    return n(r?.n) ? warn('data.pred_no_platform', '数据一致性', '预测记录无平台归属', 'P2', `${r.n} 条 platform_id 为空`, '检查手工录入/导入是否漏选平台；这些记录无法进入平台统计。')
      : ok('data.pred_no_platform', '数据一致性', '预测记录无平台归属', 'P2', '全部有平台归属');
  }));

  items.push(await runCheck('data.pending_orphan', '数据一致性', '挂起记录孤儿平台', 'P2', async () => {
    const [r] = await query<any>(
      `SELECT COUNT(*) n FROM conf_fetch_pending pp
        WHERE pp.flushed_at IS NULL AND pp.platform_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM platform_info i WHERE i.id = pp.platform_id)`,
    );
    return n(r?.n) ? warn('data.pending_orphan', '数据一致性', '挂起记录孤儿平台', 'P2', `${r.n} 条挂起指向已不存在的平台`, '清理挂起或恢复平台归属。')
      : ok('data.pending_orphan', '数据一致性', '挂起记录孤儿平台', 'P2', '无孤儿挂起');
  }));

  items.push(await runCheck('data.pending_backlog', '数据一致性', '挂起区积压', 'P2', async () => {
    const [r] = await query<any>(`SELECT COUNT(*) n FROM conf_fetch_pending WHERE flushed_at IS NULL`);
    const total = n(r?.n);
    return total > 1000 ? warn('data.pending_backlog', '数据一致性', '挂起区积压', 'P2', `${total} 条未落库`, '检查采集/开奖同步是否停滞，必要时清理明显错误挂起。')
      : ok('data.pending_backlog', '数据一致性', '挂起区积压', 'P2', `当前 ${total} 条未落库`);
  }));

  // ── 开奖数据 ──
  items.push(await runCheck('draw.stale', '数据一致性', '开奖数据新鲜度', 'P1', async () => {
    const [r] = await query<any>(`SELECT MAX(draw_date) d, DATEDIFF(CURDATE(), MAX(draw_date)) days FROM draw_history WHERE status = 1`);
    const days = n(r?.days);
    return days > 2 ? warn('draw.stale', '数据一致性', '开奖数据新鲜度', 'P1', `最新开奖 ${r?.d ?? '—'}，距今 ${days} 天`, '检查开奖同步任务/上游接口；开奖滞后会影响结算与统计。')
      : ok('draw.stale', '数据一致性', '开奖数据新鲜度', 'P1', `最新开奖 ${r?.d ?? '—'}（${days} 天前）`);
  }));

  items.push(await runCheck('draw.future', '数据一致性', '未来日期开奖', 'P1', async () => {
    const [r] = await query<any>(`SELECT COUNT(*) n FROM draw_history WHERE draw_date > CURDATE()`);
    return n(r?.n) ? warn('draw.future', '数据一致性', '未来日期开奖', 'P1', `${r.n} 条未来日期开奖记录`, '核对开奖导入数据是否存在日期错误。')
      : ok('draw.future', '数据一致性', '未来日期开奖', 'P1', '无未来日期');
  }));

  // ── 运行状态 ──
  items.push(await runCheck('run.locks', '运行状态', '采集命名锁泄漏', 'P1', async () => {
    const [r] = await query<any>(
      `SELECT IS_USED_LOCK('autofetch_save_v2') a, IS_USED_LOCK('entrycheck_v2') b,
              IS_USED_LOCK('autofetch') oldA, IS_USED_LOCK('entrycheck') oldB`,
    );
    const used = [
      r?.a != null ? 'autofetch_save_v2' : '', r?.b != null ? 'entrycheck_v2' : '',
      r?.oldA != null ? 'autofetch(旧)' : '', r?.oldB != null ? 'entrycheck(旧)' : '',
    ].filter(Boolean);
    return used.length ? warn('run.locks', '运行状态', '采集命名锁泄漏', 'P1', `锁被占用：${used.join('、')}`, '确认是否有保存正在执行；长时间占用需重启服务释放。')
      : ok('run.locks', '运行状态', '采集命名锁泄漏', 'P1', '锁空闲');
  }));

  items.push(await runCheck('run.failed_tasks', '运行状态', '近期采集失败任务', 'P1', async () => {
    const rows = await query<any>(
      `SELECT id, task_no, trigger_type, failed, LEFT(message, 120) msg, started_at FROM conf_fetch_task
        WHERE status = 'failed' AND started_at >= DATE_SUB(NOW(), INTERVAL 1 DAY) ORDER BY id DESC LIMIT 200`,
    );
    return rows.length ? attach(warn('run.failed_tasks', '运行状态', '近期采集失败任务', 'P1', `近 24 小时失败 ${rows.length} 个批次`, '查看任务日志中的失败原因；解析失败或站点变更需适配。'),
      rows.map((x) => ({ label: `#${x.id} ${x.task_no} · ${x.trigger_type} · 失败 ${x.failed}`, extra: `${x.started_at ?? ''} ${x.msg ?? ''}` })))
      : ok('run.failed_tasks', '运行状态', '近期采集失败任务', 'P1', '近 24 小时无失败批次');
  }));

  items.push(await runCheck('run.sessions_expired', '运行状态', '过期会话', 'P2', async () => {
    const rows = await query<any>(
      `SELECT s.id, s.user_id, a.username, s.device_type, s.expires_at FROM conf_user_session s
         LEFT JOIN conf_user_account a ON a.id = s.user_id
        WHERE s.expires_at < NOW() ORDER BY s.expires_at DESC LIMIT 200`,
    );
    return rows.length ? attach(warn('run.sessions_expired', '运行状态', '过期会话', 'P2', `${rows.length} 个过期会话`, '登录检查页提供 90 天清理；过期会话不影响新登录。'),
      rows.map((x) => ({ label: `#${x.id} ${x.username ?? x.user_id} · ${x.device_type ?? ''}`, extra: `过期 ${x.expires_at ?? ''}` })))
      : ok('run.sessions_expired', '运行状态', '过期会话', 'P2', '无过期会话');
  }));

  items.push(await runCheck('run.api_auth', '运行状态', 'API 鉴权扫描', 'P1', async () => {
    const apiRoot = path.join(root, 'app', 'api');
    const publicRoutes = new Set([
      path.join(apiRoot, 'auth', 'login', 'route.ts'),
      path.join(apiRoot, 'auth', 'logout', 'route.ts'),
      path.join(apiRoot, 'auth', 'me', 'route.ts'),
    ]);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const fp = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(fp);
        else if (ent.name === 'route.ts') files.push(fp);
      }
    };
    if (fs.existsSync(apiRoot)) walk(apiRoot);
    const suspicious: string[] = [];
    for (const fp of files) {
      if (publicRoutes.has(fp)) continue;
      const src = fs.readFileSync(fp, 'utf8');
      if (!/requireApiAuth|requireApiAuthAll|requireSuperAdmin|getSessionUser/.test(src)) {
        suspicious.push(path.relative(root, fp).replace(/\\/g, '/'));
      }
    }
    return suspicious.length ? warn('run.api_auth', '运行状态', 'API 鉴权扫描', 'P1', `疑似未鉴权：${suspicious.slice(0, 8).join('、')}${suspicious.length > 8 ? ` 等 ${suspicious.length} 个` : ''}`, '确认这些接口是否为公开接口；非公开接口补 requireApiAuth。')
      : ok('run.api_auth', '运行状态', 'API 鉴权扫描', 'P1', `已扫描 ${files.length} 个 API 路由`);
  }));

  return items;
}
