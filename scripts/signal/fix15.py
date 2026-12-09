p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index('            <Card title="本月特码"'); b=s.index("            </Card>",a)+len("            </Card>")
new='''            <Card title="本月特码" sub={`${data.month}：左侧按开奖先后排列（从左到右、从上到下，左上角小数字 = 本月第几期）；球色 = 波色，球下为特肖`}>
              <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <Box sx={{ flex: '0 0 auto' }}>
                  <Typography sx={{ fontSize: 12, color: '#4f7fc0', mb: 0.5 }}>开奖顺序 → 从左到右，↓ 再到下一行</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(6, 52px)', gridAutoRows: 62, gap: 0.5 }}>
                    {Array.from({ length: 36 }, (_, i) => {
                      const d = data.monthDraws[i];
                      if (!d) return <Box key={i} sx={{ border: '1px dashed #d5dce8', borderRadius: 1 }} />;
                      return (
                        <Tooltip key={d.date} title={`${d.date} 第${d.issue}期`}>
                          <Box sx={{ position: 'relative', textAlign: 'center', pt: 0.5, border: '1px solid #dde3ec', borderRadius: 1, bgcolor: '#fff' }}>
                            <Typography sx={{ position: 'absolute', left: 3, top: 1, fontSize: 9, color: '#9aa5b5', lineHeight: 1 }}>{i + 1}</Typography>
                            <Box sx={{ width: 30, height: 30, mx: 'auto', borderRadius: '50%', bgcolor: BALL[d.color] ?? '#999', color: '#fff',
                              display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>
                              {String(d.num).padStart(2, '0')}
                            </Box>
                            <Typography sx={{ fontSize: 12, lineHeight: 1.3 }}>{d.zodiac}</Typography>
                          </Box>
                        </Tooltip>
                      );
                    })}
                  </Box>
                </Box>
                <Box sx={{ flex: '1 1 260px', minWidth: 240 }}>
                  <Typography sx={{ fontSize: 12, color: '#4f7fc0', mb: 0.5 }}>12 生肖本月次数（橙色 = 本月没开）</Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.75 }}>
                    {ZODS.map((z) => {
                      const n = mz.get(z) ?? 0;
                      return (
                        <Box key={z} sx={{ py: 0.5, borderRadius: 1, textAlign: 'center', border: '1px solid',
                          borderColor: n ? '#dde3ec' : '#f2b366', bgcolor: n ? '#fff' : '#fff1de', position: 'relative', overflow: 'hidden' }}>
                          <Box sx={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${(n / maxMz) * 100}%`, bgcolor: '#64b5f6' }} />
                          <Typography sx={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{z}</Typography>
                          <Typography sx={{ fontSize: 11, color: n ? '#333' : '#b45f06', lineHeight: 1.2 }}>{n} 次</Typography>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              </Box>
            </Card>'''
s=s[:a]+new+s[b:]
open(p,'w',encoding='utf-8').write(s)
