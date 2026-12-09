root=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product'
# lib: recent optional
p=root+r'\lib\platformView.ts'
s=open(p,encoding='utf-8').read()
s=s.replace("export async function loadPredictionView(date: string) {","export async function loadPredictionView(date: string, withRecent = true) {",1)
s=s.replace("  const recent = await query<any>(","  const recent = !withRecent ? [] : await query<any>(",1)
open(p,'w',encoding='utf-8').write(s)
# view route: use shared loader, no recent (right side moved)
p=root+r'\app\api\platform\view\route.ts'
s=open(p,encoding='utf-8').read()
a=s.index("    const rows = await query<any>("); b=s.index("    // 左侧日期导航")
s=s[:a]+"    const { platforms } = await loadPredictionView(date, false);\n\n"+s[b:]
a=s.index("      platforms: rows.map("); b=s.index("      recent,\n",a)+len("      recent,\n")
s=s[:a]+"      platforms,\n      recent: [],\n"+s[b:]
s=s.replace("import { SHEET_ORDER, TYPE_ORDER, orderIn } from '@/lib/platform';","import { SHEET_ORDER } from '@/lib/platform';\nimport { loadPredictionView } from '@/lib/platformView';",1)
s=s.replace("// 预测查看：按日期列出有预测内容的平台，并返回近 10 期开奖\nconst killType = (sheet: string, type: string) => sheet === '其它预测' && (type === '4肖' || type === '2肖');\n","// 预测查看：按日期列出有预测内容的平台（右侧内容已移到重点推荐，近 10 期开奖不再在此返回）\n",1)
open(p,'w',encoding='utf-8').write(s)
# focus route: add view
p=root+r'\app\api\platform\focus\route.ts'
s=open(p,encoding='utf-8').read()
s=s.replace("import { SHEET_ORDER } from '@/lib/platform';","import { SHEET_ORDER } from '@/lib/platform';\nimport { loadPredictionView } from '@/lib/platformView';",1)
s=s.replace("    const iss = await issueFor(date);","    const view = await loadPredictionView(date);\n    const iss = await issueFor(date);",1)
s=s.replace("      date, latest, nav,","      date, latest, nav, view,",1)
open(p,'w',encoding='utf-8').write(s)
# focus page: new first tab
p=root+r'\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("const TABS = [\n","const TABS = [\n  { key: 'view', label: '预测查看' },\n",1)
s=s.replace("import DayNav from '@/components/DayNav';","import DayNav from '@/components/DayNav';\nimport PredictionRight, { type PvPlatform } from '@/components/PredictionRight';",1)
s=s.replace("  channels: Chan[];\n","  channels: Chan[];\n  view: { platforms: PvPlatform[]; recent: any[] };\n",1)
s=s.replace("useState<TabKey>('draw')","useState<TabKey>('view')",1)
s=s.replace("          {tab === 'draw' && (<>","          {tab === 'view' && (\n            <Box sx={{ height: 'calc(100vh - 230px)', minHeight: 560 }}>\n              <PredictionRight platforms={data.view.platforms} recent={data.view.recent} />\n            </Box>\n          )}\n\n          {tab === 'draw' && (<>",1)
open(p,'w',encoding='utf-8').write(s)
# css
p=root+r'\app\platform.css'
s=open(p,encoding='utf-8').read()
s+="\n/* 预测查看右侧嵌入重点推荐 tab：占满容器高度 */\n.pv-embed { height: 100%; }\n/* 预测查看（开发中）右侧空状态 */\n.pv-dev-empty { height: 100%; min-height: 360px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; border: 2px dashed #cfd8e6; border-radius: 12px; background: #f8fafc; color: #8a94a3; }\n.pv-dev-title { font-size: 22px; font-weight: 700; color: #6b7a90; }\n.pv-dev-sub { font-size: 13px; }\n"
open(p,'w',encoding='utf-8').write(s)
