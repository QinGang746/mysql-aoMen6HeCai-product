import re
root=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product'
vp=root+r'\app\platform\view\page.tsx'
s=open(vp,encoding='utf-8').read()
# --- pieces to move ---
h0=s.index("// 与「生肖提取器」页保持一致的格子配色")
h1=s.index("export default function PredictionView()")
helpers=s[h0:h1]
# helpers contain ZBG.. through segsOf; also ZOD_TYPES/typeOf/contentOf/postOf/num
r0=s.index("  // 右侧：2×2 四块") if "  // 右侧：2×2 四块" in s else s.index("      {/* 右侧：2×2 四块")
r_start=s.index("      <div className=\"pv-right\">")
r_end=s.index("    </div>\n  );\n}",r_start)
right=s[r_start:r_end]
st0=s.index("  const zStats = useMemo")
st1=s.index("  if (loading && !data)")
stats=s[st0:st1]
open(root+r'\scripts\signal\_helpers.txt','w',encoding='utf-8').write(helpers)
open(root+r'\scripts\signal\_right.txt','w',encoding='utf-8').write(right)
open(root+r'\scripts\signal\_stats.txt','w',encoding='utf-8').write(stats)
print(len(helpers),len(right),len(stats))
print(helpers[:600])
