// 采集入库（重构版）：只保存「用户确认过的条目」，不做整源自动写库
// 关键口径（P0 修正项，保持不变）：
//   1. draw_date 只信 draw_history(year, issue_number)；解析不到 → 进 conf_fetch_pending 挂起，
//      绝不用 published_at 猜日期（发帖可早于开奖一晚，猜错会产生修不回的脏数据）
//   2. hit_result：新写入一律「待开奖」；每轮保存后做「结算」——
//      把所有待开奖且该期已在 draw_history 的记录刷成 命中/未命中
//   3. 去重走现有唯一键 uk_record(draw_date, issue_number, platform_name, channel_name)
import { pool, query } from '@/lib/db';
import { checkContent } from '@/lib/entry';
import { deriveHit, inferKillKeys, killKey } from '@/lib/hit';

const pad3 = (n: number) => String(n).padStart(3, '0');
const localTodayStr = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** draw_history 里 (year, issue) → draw_date 映射；一次查出，避免逐行查询
 *  issue_number 库内是补零3位（'099'），传入 drawNo 需 pad3 后匹配 */
export async function loadDrawDateMap(drawYear: number, drawNos: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (!drawNos.length) return map;
  const rows = await query<{ issue_number: string; draw_date: string }>(
    `SELECT issue_number, draw_date FROM draw_history
      WHERE draw_year = ? AND status = 1 AND issue_number IN (?)`,
    [drawYear, drawNos.map((n) => String(n).padStart(3, '0'))],
  );
  for (const r of rows) map.set(Number(r.issue_number), String(r.draw_date).slice(0, 10));
  return map;
}

/** 挂起区是否已有该记录（未落库的）。去重口径 = 同期 + 同栏目 + 类型（与表唯一键一致） */
export async function pendingExists(p: {
  platform_name: string; channel_name: string; draw_year: number; draw_no: number; predict_type: string;
}): Promise<boolean> {
  const rows = await query<{ n: number }>(
    `SELECT COUNT(*) n FROM conf_fetch_pending
      WHERE platform_name = ? AND channel_name = ? AND draw_year = ? AND draw_no = ? AND predict_type = ? AND flushed_at IS NULL`,
    [p.platform_name, p.channel_name, p.draw_year, p.draw_no, p.predict_type],
  );
  return Number(rows[0]?.n ?? 0) > 0;
}

/** 写入挂起区 */
export async function savePending(
  it: {
    platformId: number | null; platformName: string; channelName: string; channelUrlName: string | null;
    sourceSheet: string; predictType: string;
    postId: number; drawYear: number; drawNo: number; zodiacs: string; killed: string; urlDisplay: string; urlTarget: string;
  },
): Promise<void> {
  await query(
    `INSERT INTO conf_fetch_pending
      (source_id, platform_id, platform_name, channel_name, channel_url_name, source_sheet, predict_type,
       post_id, draw_year, draw_no, prediction_content, killed_content, url_display, url_target)
     VALUES (0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE prediction_content=VALUES(prediction_content), killed_content=VALUES(killed_content),
       post_id=VALUES(post_id), url_display=VALUES(url_display), url_target=VALUES(url_target), flushed_at=NULL`,
    [it.platformId, it.platformName, it.channelName, it.channelUrlName, it.sourceSheet, it.predictType,
     it.postId, it.drawYear, it.drawNo, it.zodiacs, it.killed, it.urlDisplay, it.urlTarget],
  );
}

/** 批量把「未处理的采集结果」直接移入挂起区（不写 prediction_record，不结算）。
 *  用于手动采集切换日期时保留现场：即使该期开奖已入库，也先挂起，等用户后续处理。 */
export async function holdItems(items: SaveItem[]): Promise<{ held: number }> {
  if (!items.length) return { held: 0 };
  for (let i = 0; i < items.length; i += 200) {
    const chunk = items.slice(i, i + 200);
    const rows = chunk.map((it) => [
      0, it.platformId, it.platformName, it.channelName, it.channelUrlName ?? null, it.sourceSheet, it.predictType,
      it.postId, it.drawYear, it.drawNo, it.zodiacs, it.killed, it.urlDisplay, it.urlTarget,
    ]);
    await pool.query(
      `INSERT INTO conf_fetch_pending
        (source_id, platform_id, platform_name, channel_name, channel_url_name, source_sheet, predict_type,
         post_id, draw_year, draw_no, prediction_content, killed_content, url_display, url_target)
       VALUES ?
       ON DUPLICATE KEY UPDATE prediction_content=VALUES(prediction_content), killed_content=VALUES(killed_content),
         post_id=VALUES(post_id), url_display=VALUES(url_display), url_target=VALUES(url_target), flushed_at=NULL`,
      [rows],
    );
  }
  return { held: items.length };
}

/** 用户确认后要保存的一条（前端从「获取结果」表格勾选传来，服务端重新校验） */
export type SaveItem = {
  platformId: number;
  platformName: string;
  channelName: string;
  channelUrlName?: string | null;
  sourceSheet: string;
  predictType: string;
  postId: number;
  drawYear: number;
  drawNo: number;
  zodiacs: string;
  killed: string;
  urlDisplay: string;
  urlTarget: string;
};

export type SaveItemResult = {
  platformName: string; channelName: string; drawNo: number;
  status: 'inserted' | 'updated' | 'skipped' | 'pending' | 'error';
  error?: string;
};

/** 服务端校验一条待存数据（生肖字符集 + 数量与类型匹配） */
export function validateItem(it: SaveItem, _expectCount: number): string | null {
  // 生肖/大小/单双/家野/波色统一走录入规则，避免采集写入口径与手工录入不一致
  const ce = checkContent(it.predictType, it.zodiacs);
  if (ce) return ce;
  if (!it.drawYear || !it.drawNo) return '年份或期号缺失';
  if (!it.platformName || !it.channelName) return '平台或栏目缺失';
  return null;
}

/**
 * 保存用户确认的条目（单条/批量走同一入口）。
 * 每条独立处理：校验 → 解析 draw_date →（可解析）UPSERT；（不可解析）挂起区。
 * allowEstimated=true 时，无开奖日期的条目按「最新开奖日期 + 期号差」推算日期直接入库（待开奖），
 * 并写 import_batch='estimated:<taskNo>'，开奖后由 settlePendingRecords 校正真实日期。
 * 与库里已有内容相同 → skipped，不重复写。
 */
export async function saveItems(items: SaveItem[], taskNo: string, opts?: { allowEstimated?: boolean }): Promise<SaveItemResult[]> {
  const results: SaveItemResult[] = [];
  const conn = await pool.getConnection();
  // 估算日期基准（仅开关开启时查一次）
  let latest: { d: string; i: number } | null = null;
  if (opts?.allowEstimated) {
    const rows = await query<{ d: string; i: number }>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history
        WHERE status=1 ORDER BY draw_date DESC, id DESC LIMIT 1`,
    );
    latest = rows[0] ?? null;
  }
  const estimatedDate = (drawNo: number): string | null => {
    if (!latest) return null;
    const dt = new Date(`${latest.d}T00:00:00`);
    dt.setDate(dt.getDate() + (Number(drawNo) - Number(latest.i)));
    const p = (n: number) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
  };
  try {
    for (const it of items) {
      const actualDate = (await loadDrawDateMap(it.drawYear, [it.drawNo])).get(it.drawNo);
      const est = !actualDate && opts?.allowEstimated ? estimatedDate(it.drawNo) : null;
      // 未来日期不入库：仅允许「今天及过去」的估算日期直接入库，未来期继续走挂起区
      const future = !!est && est > localTodayStr();
      const usedEstimated = !!est && !future;
      const drawDate = actualDate ?? (future ? null : est);
      if (!drawDate) {
        // 等开奖数据 → 挂起区（去重）
        if (!(await pendingExists({ platform_name: it.platformName, channel_name: it.channelName, draw_year: it.drawYear, draw_no: it.drawNo, predict_type: it.predictType }))) {
          await savePending({ ...it, channelUrlName: it.channelUrlName ?? null });
        }
        results.push({ platformName: it.platformName, channelName: it.channelName, drawNo: it.drawNo, status: 'pending' });
        continue;
      }
      // 写前比对：区分 新增 / 更新 / 未变
      const exist = await query<{ prediction_content: string }>(
        `SELECT prediction_content FROM prediction_record
          WHERE draw_date = ? AND issue_number = ? AND platform_name = ? AND channel_name = ? AND deleted_at IS NULL`,
        [drawDate, pad3(it.drawNo), it.platformName, it.channelName],
      );
      if (exist.length && exist[0].prediction_content === it.zodiacs) {
        results.push({ platformName: it.platformName, channelName: it.channelName, drawNo: it.drawNo, status: 'skipped' });
        continue;
      }
      const status = exist.length ? 'updated' : 'inserted';
      await conn.query(
        `INSERT INTO prediction_record
          (draw_date, draw_year, issue_number, predict_type, platform_id, platform_name, channel_url_name, channel_name,
           source_sheet, url_display, url_target, prediction_content, killed_content, hit_result, source_file, import_batch)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, '待开奖', ?, ?)
         ON DUPLICATE KEY UPDATE
           prediction_content=VALUES(prediction_content), killed_content=VALUES(killed_content),
           platform_id=VALUES(platform_id), channel_url_name=VALUES(channel_url_name),
           source_sheet=VALUES(source_sheet), url_display=VALUES(url_display), url_target=VALUES(url_target),
           predict_type=VALUES(predict_type), source_file=VALUES(source_file),
           import_batch=VALUES(import_batch), deleted_at=NULL,
           hit_result=IF(prediction_record.hit_result='待开奖','待开奖',prediction_record.hit_result)`,
        [drawDate, it.drawYear, pad3(it.drawNo), it.predictType, it.platformId, it.platformName,
         it.channelUrlName ?? null, it.channelName, it.sourceSheet,
         it.urlDisplay, it.urlTarget, it.zodiacs, it.killed,
         it.postId > 0 ? `api:forum:${it.postId}` : 'api:topic', usedEstimated ? `estimated:${taskNo}` : taskNo],
      );
      results.push({ platformName: it.platformName, channelName: it.channelName, drawNo: it.drawNo, status });
    }
  } finally {
    conn.release();
  }
  return results;
}

/** 结算：把「待开奖」且该期已开奖的记录刷成 命中/未命中（按玩法取特码对应属性判定）。返回结算条数。 */
export async function settlePendingRecords(): Promise<number> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // 估算日期校正：开奖数据到达后，把「未开奖先入库」的记录 draw_date 改为真实日期并去掉标记
    await conn.query(
      `UPDATE IGNORE prediction_record p
         JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        SET p.draw_date = d.draw_date, p.import_batch = NULL
        WHERE p.import_batch LIKE 'estimated:%' AND p.deleted_at IS NULL`,
    );
    // 逐条按 predict_type 判定：生肖跟随/杀肖、波色、大小、单双、家野、五行不能用同一口径
    const [rows]: any = await conn.query(
      `SELECT p.id, p.platform_id pid, p.predict_type t, p.prediction_content c,
              d.special_zodiac z, d.special_number n, d.special_color col, d.special_wuxing wx
         FROM prediction_record p
         JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        WHERE p.hit_result = '待开奖' AND p.deleted_at IS NULL
          AND p.prediction_content NOT IN ('不确定','不明确')`,
    );
    // 部分平台把「杀 N 肖」登记成普通 N肖（如 独家·精杀四肖）：用其已结算历史反推是否杀肖，
    // 命中主要发生在「特肖不在内容里」→ 视为杀肖口径；样本不足时按普通跟随处理。
    const [hist]: any = await conn.query(
      `SELECT p.platform_id pid, p.predict_type t,
              SUM(p.hit_result = '命中' AND INSTR(p.prediction_content, d.special_zodiac) > 0) in_hit,
              SUM(p.hit_result = '命中' AND d.special_zodiac IS NOT NULL AND d.special_zodiac <> ''
                  AND INSTR(p.prediction_content, d.special_zodiac) = 0) out_hit
         FROM prediction_record p
         JOIN draw_history d ON d.draw_year = p.draw_year AND d.issue_number = p.issue_number AND d.status = 1
        WHERE p.deleted_at IS NULL AND p.hit_result IN ('命中','未命中')
          AND p.prediction_content NOT IN ('不确定','不明确')
          AND p.predict_type IN ('9肖','8肖','7肖','6肖','4肖')
        GROUP BY p.platform_id, p.predict_type`,
    );
    const killKeys = inferKillKeys(hist);
    let settled = 0;
    for (const r of rows) {
      const hit = deriveHit(
        String(r.t ?? ''),
        String(r.c ?? ''),
        {
          z: r.z == null ? null : String(r.z),
          n: r.n == null ? null : Number(r.n),
          color: r.col == null ? null : String(r.col),
          wuxing: r.wx == null ? null : String(r.wx),
        },
        killKeys.has(killKey(r.pid, r.t)),
      );
      if (!hit) continue;
      const [res]: any = await conn.query(
        `UPDATE prediction_record SET hit_result = ? WHERE id = ? AND hit_result = '待开奖'`,
        [hit, r.id],
      );
      settled += Number(res.affectedRows ?? 0);
    }
    await conn.commit();
    return settled;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/** 挂起区落库：draw_history 已有该期的挂起行 → prediction_record。返回落库条数。 */
export async function flushPending(force = false, opts?: { onlyToday?: boolean }): Promise<number> {
  const today = localTodayStr();
  let ready: any[];
  if (!force) {
    ready = await query<any>(
      `SELECT pp.id, pp.platform_id, pp.platform_name, pp.channel_name, pp.channel_url_name,
              pp.source_sheet, pp.predict_type, pp.post_id, pp.draw_year, pp.draw_no,
              pp.prediction_content, pp.killed_content, pp.url_display, pp.url_target,
              DATE_FORMAT(d.draw_date,'%Y-%m-%d') draw_date
         FROM conf_fetch_pending pp
         JOIN draw_history d ON d.draw_year = pp.draw_year AND d.issue_number = pp.draw_no AND d.status = 1
        WHERE pp.flushed_at IS NULL`,
    );
  } else {
    // 强制落库：无开奖数据的挂起期按「最新开奖+期号差」推算日期，预期日期 ≤ 今天的直接落库（待开奖）
    const [latest] = await query<{ d: string; i: number }>(
      `SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i FROM draw_history WHERE status=1 ORDER BY draw_date DESC, id DESC LIMIT 1`,
    );
    if (!latest) return 0;
    const pend = await query<any>(`SELECT * FROM conf_fetch_pending WHERE flushed_at IS NULL`);
    const base = new Date(`${latest.d}T00:00:00`);
    ready = pend.map((r: any) => {
      const dt = new Date(base);
      dt.setDate(dt.getDate() + (Number(r.draw_no) - Number(latest.i)));
      const draw_date = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      return { ...r, draw_date };
    }).filter((r: any) => r.draw_date <= today);
  }
  if (opts?.onlyToday) ready = ready.filter((r: any) => String(r.draw_date).slice(0, 10) === today);
  if (!ready.length) return 0;
  // 名称/分类/渠道路径以 platform_info 当前值为准：平台自由编辑后挂起落库不写回旧值；
  // 类型/来源网址保留挂起快照（内容口径与历史来源不宜自动改）
  const pids = [...new Set(ready.map((r: any) => r.platform_id).filter((x: any) => x != null))];
  if (pids.length) {
    const live = await query<any>(
      `SELECT id, plat_name, plat_predict_name, plat_url_name, source_sheet FROM platform_info WHERE id IN (?) AND deleted_at IS NULL`, [pids],
    );
    const by = new Map(live.map((x: any) => [x.id, x]));
    for (const r of ready) {
      const l = by.get(r.platform_id);
      if (l) {
        r.platform_name = l.plat_name;
        r.channel_name = l.plat_predict_name;
        r.channel_url_name = l.plat_url_name ?? r.channel_url_name;
        r.source_sheet = l.source_sheet ?? r.source_sheet;
      }
    }
  }
  const conn = await pool.getConnection();
  let n = 0;
  try {
    await conn.beginTransaction();
    const sql = `INSERT INTO prediction_record
      (draw_date, draw_year, issue_number, predict_type, platform_id, platform_name, channel_url_name, channel_name,
       source_sheet, url_display, url_target, prediction_content, killed_content, hit_result, source_file, import_batch)
      VALUES ?
      ON DUPLICATE KEY UPDATE
        prediction_content=VALUES(prediction_content), killed_content=VALUES(killed_content),
        platform_id=VALUES(platform_id), channel_url_name=VALUES(channel_url_name),
        source_sheet=VALUES(source_sheet), url_display=VALUES(url_display), url_target=VALUES(url_target),
        predict_type=VALUES(predict_type), source_file=VALUES(source_file),
        import_batch=VALUES(import_batch), deleted_at=NULL,
        hit_result=IF(prediction_record.hit_result='待开奖','待开奖',prediction_record.hit_result)`;
    for (let i = 0; i < ready.length; i += 100) {
      const chunk = ready.slice(i, i + 100);
      const rows = chunk.map((r: any) => [
        r.draw_date, r.draw_year, pad3(r.draw_no), r.predict_type, r.platform_id, r.platform_name,
        r.channel_url_name, r.channel_name, r.source_sheet,
        r.url_display, r.url_target, r.prediction_content, r.killed_content,
        '待开奖', `api:forum:${r.post_id}`, 'autofetch:flush',
      ]);
      await conn.query(sql, [rows]);
      n += chunk.length;
    }
    await conn.query(`UPDATE conf_fetch_pending SET flushed_at = NOW() WHERE id IN (?)`, [ready.map((r: any) => r.id)]);
    await conn.commit();
    return n;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
