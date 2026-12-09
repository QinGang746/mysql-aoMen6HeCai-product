p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index("                    <Box sx={{ display: 'flex', gap: 0.25, mt: 0.5 }}>"); b=s.index("                    </Box>\n",a)+len("                    </Box>\n")
new='''                    <Box sx={{ display: 'flex', gap: 0.25, mt: 0.5 }}>
                      {OMIT_SCALES[CAT_OF[b.key] ?? 'parity'].colors.map((c, i) => (
                        <Box key={c} sx={{ width: 30, textAlign: 'center' }}>
                          <Box sx={{ height: 6, bgcolor: c, borderRadius: 0.5 }} />
                          <Typography sx={{ fontSize: 9, lineHeight: 1.3, color: '#667', whiteSpace: 'nowrap' }}>{omitBandLabels(CAT_OF[b.key] ?? 'parity')[i]}</Typography>
                        </Box>
                      ))}
                    </Box>
'''
s=s[:a]+new+s[b:]
s=s.replace("<Box sx={{ width: 150, flex: 'none' }}>","<Box sx={{ width: 160, flex: 'none' }}>",1)
open(p,'w',encoding='utf-8').write(s)
