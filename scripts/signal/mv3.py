p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\view\page.tsx'
s=open(p,encoding='utf-8').read()
# helpers block out
h0=s.index("// 与「生肖提取器」页保持一致的格子配色"); h1=s.index("export default function PredictionView()")
s=s[:h0]+"""const ZOD_TYPES = new Set(['4肖', '6肖', '7肖', '8肖', '9肖']); // 本页只分析 4/6/7/8/9 肖平台
"""+s[h1:]
# stats out
a=s.index("  const zStats = useMemo"); b=s.index("  if (loading && !data)")
s=s[:a]+s[b:]
# right out -> empty state
a=s.index("      {/* 右侧：2×2 四块"); b=s.index("    </div>\n  );\n}",a)
s=s[:a]+"""      {/* 右侧：内容已移到「重点推荐 → 预测查看」tab，这里留空，供后续二次开发 */}
      <div className="pv-right">
        <div className="pv-dev-empty">
          <div className="pv-dev-title">开发中 ing</div>
          <div className="pv-dev-sub">原「预测查看」右侧内容已移到「重点推荐 → 预测查看」；此处预留给后续二次开发。</div>
        </div>
      </div>
"""+s[b:]
s=s.replace("const recent = data?.recent ?? [];\n","")
s=s.replace("import { DrawBalls } from '@/components/NumberBall';\nimport { ZodFreqBars } from '@/components/Dash';\nimport { ShareHeatCard } from '@/components/analysis/charts/Charts';\n","")
s=s.replace("import { HEAD_COLORS, THICK as T } from '@/lib/platform';\n","import { typeOf, postOf, type PvPlatform } from '@/components/PredictionRight';\n")
s=s.replace("import type { Stat } from '@/lib/analysis/categories';\n","")
open(p,'w',encoding='utf-8').write(s)
