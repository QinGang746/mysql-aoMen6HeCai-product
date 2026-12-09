import os
root=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product'
J=lambda *a: os.path.join(root,*a)
# A: pane component = old page, parametrised
s=open(J('app','platform','view','page.tsx'),encoding='utf-8').read()
s=s.replace("export default function PredictionView() {","export default function PredictionPane({ api, showRight }: { api: string; showRight: boolean }) {",1)
s=s.replace("`/api/platform/view${date ? `?date=${encodeURIComponent(date)}` : ''}`","`${api}${date ? `?date=${encodeURIComponent(date)}` : ''}`",1)
s=s.replace("import { typeOf, postOf, type PvPlatform } from '@/components/PredictionRight';","import PredictionRight, { typeOf, postOf } from '@/components/PredictionRight';",1)
a=s.index("      {/* 右侧：内容已移到"); b=s.index("    </div>\n  );\n}",a)
s=s[:a]+'''      <div className="pv-right">
        {showRight ? (
          <PredictionRight platforms={selectedRows} recent={data?.recent ?? []} />
        ) : (
          // 右侧内容已移到「重点推荐 → 预测查看」，这里留空供后续二次开发
          <div className="pv-dev-empty">
            <div className="pv-dev-title">开发中 ing</div>
            <div className="pv-dev-sub">原「预测查看」右侧内容已移到「重点推荐 → 预测查看」；此处预留给后续二次开发。</div>
          </div>
        )}
      </div>
'''+s[b:]
s=s.replace("'use client';\n","'use client';\n// 预测查看：左侧选日期 + 勾选平台，右侧内容由 showRight 控制。「开发中ing」页与「重点推荐 → 预测查看」tab 共用。\n",1)
open(J('components','PredictionPane.tsx'),'w',encoding='utf-8').write(s)
open(J('app','platform','view','page.tsx'),'w',encoding='utf-8').write("""'use client';
import PredictionPane from '@/components/PredictionPane';

// 开发中ing（原预测查看）：左侧保留日期与平台勾选，右侧留空待二次开发
export default function Page() {
  return <PredictionPane api="/api/platform/view" showRight={false} />;
}
""")
# B: shared response builder
p=J('lib','platformView.ts'); t=open(p,encoding='utf-8').read()
t=t.replace("import { query } from '@/lib/db';","import { query } from '@/lib/db';\nimport { dayNavData, issueFor } from '@/lib/daynav';\nimport { isDate } from '@/lib/dates';\nimport { SHEET_ORDER as SHEETS } from '@/lib/platform';",1)
t+='''
// 完整接口响应：日期（缺省取最近有预测的一天）+ 左侧日期导航 + 平台列表（可选近 10 期开奖）
export async function buildPredictionViewResponse(want: string, withRecent: boolean) {
  let date: string | null = isDate(want) ? want : null;
  if (!date) {
    const latest = (await query<any>(
      `SELECT MAX(draw_date) d FROM prediction_record
        WHERE deleted_at IS NULL AND prediction_content IS NOT NULL AND prediction_content <> ''
          AND source_sheet <> '其它预测'
          AND predict_type IN ('4肖', '6肖', '7肖', '8肖', '9肖')`,
    ))[0]?.d as string | null;
    date = latest ?? null;
  }
  if (!date) return { date: null, issue: null, hasDraw: false, platforms: [], recent: [] };
  const { platforms, recent } = await loadPredictionView(date, withRecent);
  const nav = await dayNavData(SHEETS, { nonEmpty: true, types: ['4肖', '6肖', '7肖', '8肖', '9肖'], excludeSheets: ['其它预测'] });
  const iss = await issueFor(date);
  return { date, issue: iss.issue, hasDraw: iss.hasDraw, nav, platforms, recent };
}
'''
open(p,'w',encoding='utf-8').write(t)
open(J('app','api','platform','view','route.ts'),'w',encoding='utf-8').write("""import { json, errorJson } from '@/\u006cib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { buildPredictionViewResponse } from '@/lib/platformView';

export const runtime = 'nodejs';

// 开发中ing（原预测查看）：日期导航 + 平台列表；右侧内容已移到重点推荐，不再返回开奖
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.view']);
    if (!auth.ok) return auth.res;
    return json(await buildPredictionViewResponse(new URL(req.url).searchParams.get('date') ?? '', false));
  } catch (e) { return errorJson(e); }
}
""".replace("\u006c","l"))
os.makedirs(J('app','api','platform','focus','view'),exist_ok=True)
open(J('app','api','platform','focus','view','route.ts'),'w',encoding='utf-8').write("""import { json, errorJson } from '@/lib/util';
import { requireApiAuth } from '@/lib/auth/guard';
import { buildPredictionViewResponse } from '@/lib/platformView';

export const runtime = 'nodejs';

// 重点推荐 → 预测查看 tab：同「预测查看」，权限按重点推荐，并带近 10 期开奖
export async function GET(req: Request) {
  try {
    const auth = await requireApiAuth(['platform.focus']);
    if (!auth.ok) return auth.res;
    return json(await buildPredictionViewResponse(new URL(req.url).searchParams.get('date') ?? '', true));
  } catch (e) { return errorJson(e); }
}
""")
# focus api: drop view
p=J('app','api','platform','focus','route.ts'); t=open(p,encoding='utf-8').read()
t=t.replace("import { loadPredictionView } from '@/lib/platformView';\n","").replace("    const view = await loadPredictionView(date);\n","").replace("nav, view,","nav,")
open(p,'w',encoding='utf-8').write(t)
