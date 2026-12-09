p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("import PredictionRight, { type PvPlatform } from '@/components/PredictionRight';","import PredictionPane from '@/components/PredictionPane';",1)
s=s.replace("  view: { platforms: PvPlatform[]; recent: any[] };\n","",1)
a=s.index("          {tab === 'view' && (\n"); b=s.index("          {tab === 'draw' && (<>")
s=s[:a]+s[b:]
a=s.index("      {/* 下方：左日期列表紧贴顶栏")
s=s[:a]+"""      {/* 预测查看 tab：沿用原预测查看的左侧（选日期 + 自己勾选平台）和右侧四块，不用本页的日期列表 */}
      {tab === 'view' && (
        <Box sx={{ height: 'calc(100vh - 150px)', minHeight: 560, overflow: 'hidden' }}>
          <PredictionPane api="/api/platform/focus/view" showRight />
        </Box>
      )}

"""+s[a:]
# wrap the side-layout Box for non-view tabs
a=s.index("      {/* 下方：左日期列表紧贴顶栏"); 
s=s[:a]+"      {tab !== 'view' && (\n"+s[a:]
# find end: last '      </Box>\n    </div>' of component
e=s.rindex("      </Box>\n    </div>\n  );\n}")
s=s[:e]+"      </Box>\n      )}\n    </div>\n  );\n}"+s[e+len("      </Box>\n    </div>\n  );\n}"):]
open(p,'w',encoding='utf-8').write(s)
