p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("import DayNav from '@/components/DayNav';","import DayNav from '@/components/DayNav';\nimport { zodClass } from '@/components/Dash';",1)
# filter empty predictions
s=s.replace("(data?.channels ?? []).forEach((c) =>","(data?.channels ?? []).filter((c) => /[鼠牛虎兔龙蛇马羊猴鸡狗猪]/.test(c.content)).forEach((c) =>",1)
# left align toggle
s=s.replace("<Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: 1 }}>","<Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 2, flexWrap: 'wrap', mb: 1, textAlign: 'left' }}>",1)
# consensus: neutral colors except votes/mark
a=s.index("{ranked.map((z, i) => {\n                      const hot")
b=s.index("</TableBody>",a)
new='''{ranked.map((z, i) => {
                      const hot = topSet.has(z), cold = coldSet.has(z);
                      const color = hot ? '#d32f2f' : cold ? '#1976d2' : '#333';
                      return (
                        <TableRow key={z} hover>
                          <TableCell align="center" sx={{ color: '#666' }}>{i + 1}</TableCell>
                          <TableCell align="center"><div className={`zbar-lbl ${zodClass(z)}`} style={{ margin: '0 auto' }}>{z}</div></TableCell>
                          <TableCell>
                            <Box sx={{ bgcolor: '#eef1f5', borderRadius: 1, height: 14, overflow: 'hidden' }}>
                              <Box sx={{ width: `${(votes[z] / maxVote) * 100}%`, height: '100%', bgcolor: '#90a4c0' }} />
                            </Box>
                          </TableCell>
                          <TableCell align="right" sx={{ fontWeight: 700, color }}>{votes[z]}</TableCell>
                          <TableCell align="right">{data.consensus.voters ? Math.round((votes[z] / data.consensus.voters) * 1000) / 10 : 0}%</TableCell>
                          <TableCell align="center">
                            {hot ? <Chip size="small" label="热肖" sx={{ bgcolor: '#d32f2f', color: '#fff', fontWeight: 600 }} />
                              : cold ? <Chip size="small" label="冷肖" sx={{ bgcolor: '#1976d2', color: '#fff', fontWeight: 600 }} /> : ''}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  '''
s=s[:a]+new+s[b:]
open(p,'w',encoding='utf-8').write(s)
