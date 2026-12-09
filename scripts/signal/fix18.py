import re
p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
# (1) remove footer alert
s=re.sub(r"\n\s*<Alert severity=\"info\">\n\s*本页只做历史统计展示[^\n]*\n\s*</Alert>\n","\n",s,count=1)
# (2) heatmap colors from omission scale
s=s.replace("import { localToday } from '@/lib/dates';","import { localToday } from '@/lib/dates';\nimport { OMIT_SCALES, omitBandLabels, omitColorOf, type CatKey } from '@/lib/analysis/categories';",1)
s=s.replace("const TYPE_ORDER =","""// 与「遗漏统计 → 热力图」同一套分档配色（绿→红）；家野没有独立档位，沿用单双
const CAT_OF: Record<string, CatKey> = { 特肖: 'zodiac', 波色: 'color', 大小: 'size', 单双: 'parity', 家野: 'parity', 五行: 'wuxing', 头数: 'head', 尾数: 'tail' };
const TYPE_ORDER =""",1)
s=s.replace("const h = heat(it.miss, it.histPct);","const cat = CAT_OF[b.key] ?? 'parity';\n                      const bg = omitColorOf(cat, it.miss);",1)
s=s.replace("bgcolor: h.bg, color: h.fg, border: '1px solid rgba(0,0,0,.06)' }}>","bgcolor: bg, color: '#fff' }}>",1)
s=s.replace("<Typography sx={{ fontSize: 10, opacity: 0.7, lineHeight: 1.2 }}>本月","<Typography sx={{ fontSize: 10, opacity: 0.85, lineHeight: 1.2 }}>本月",1)
# remove old legend, per-row band legend
a=s.index("              <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', mb: 1.5, fontSize: 12 }}>\n                {[['#c8e6c9'"); b=s.index("              </Box>\n",a)+len("              </Box>\n")
s=s[:a]+s[b:]
s=s.replace("""                    <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>连开 {b.current.value}×{b.current.run}（最长{b.maxRun}）</Typography>
""","""                    <Typography sx={{ fontSize: 11, color: 'text.secondary', whiteSpace: 'nowrap' }}>连开 {b.current.value}×{b.current.run}（最长{b.maxRun}）</Typography>
                    <Box sx={{ display: 'flex', gap: 0.25, mt: 0.5 }}>
                      {OMIT_SCALES[CAT_OF[b.key] ?? 'parity'].colors.map((c, i) => (
                        <Tooltip key={c} title={`遗漏 ${omitBandLabels(CAT_OF[b.key] ?? 'parity')[i]} 期`}><Box sx={{ width: 16, height: 6, bgcolor: c, borderRadius: 0.5 }} /></Tooltip>
                      ))}
                    </Box>
""",1)
s=re.sub(r'sub="每格 = 该值的当前遗漏期数，小字为本月次数。颜色按[^"]*"','sub="每格 = 该值的当前遗漏期数，小字为本月次数。颜色与「遗漏统计 → 热力图」一致（绿→红，档位见各行左侧色条，悬停可看期数区间）"',s,count=1)
s=re.sub(r"\n\s*function heat\([\s\S]*?\n}\n","\n",s,count=0) if False else s
open(p,'w',encoding='utf-8').write(s)
