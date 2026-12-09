p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index("            {/* 一眼看全：关键数字 */}"); b=s.index("            <Card title=\"本月特码\"")
jy=lambda f: "data.board.find((b) => b.key === '家野')?."+f
new='''            {/* 关键数字：外面一个大区块，里面 4 个小区块 */}
            <Paper variant="outlined" sx={{ p: 1.5, mb: 2, bgcolor: '#fff' }}>
              <Typography sx={{ fontSize: 14, fontWeight: 700, mb: 1 }}>关键数据一览</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 1.25 }}>
                {[
                  { label: '本月已开', value: `${data.monthDraws.length} 期`, hint: data.month, c: '#1976d2', bg: '#e8f1fc' },
                  { label: '本月未开特肖', value: unopened.length ? unopened.join(' ') : '无', hint: `共 ${unopened.length} 个`, c: '#e65100', bg: '#fff1de' },
                  { label: '距上次连肖', value: rp.sinceLast == null ? '-' : `${rp.sinceLast} 期`, hint: rp.lastDate ? `${rp.lastDate} ${rp.lastZodiac}` : '', c: '#2e7d32', bg: '#e8f5e9' },
                  { label: '家野当前', value: `${''' + jy('current.value') + '''} ×${''' + jy('current.run') + '''}`, hint: `历史最长 ${''' + jy('maxRun') + '''} 期`, c: '#7b1fa2', bg: '#f3e8f8' },
                ].map((t) => (
                  <Box key={t.label} sx={{ height: 84, boxSizing: 'border-box', px: 1.5, py: 0.75, borderRadius: 1.5, bgcolor: t.bg,
                    border: `1px solid ${t.c}33`, borderLeft: `4px solid ${t.c}` }}>
                    <Typography sx={{ fontSize: 12, color: t.c, lineHeight: 1.5 }}>{t.label}</Typography>
                    <Typography sx={{ fontSize: 22, fontWeight: 700, color: t.c, lineHeight: 1.3, whiteSpace: 'nowrap' }}>{t.value}</Typography>
                    <Typography sx={{ fontSize: 11, color: '#667', lineHeight: 1.4 }}>{t.hint || '\u00a0'}</Typography>
                  </Box>
                ))}
              </Box>
            </Paper>

'''
s=s[:a]+new+s[b:]
open(p,'w',encoding='utf-8').write(s)
