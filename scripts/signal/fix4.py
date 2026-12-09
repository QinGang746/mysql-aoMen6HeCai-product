p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("<TableCell align=\"right\">当前连中/连断</TableCell>\n","")
s=s.replace("""<TableCell align="right">历史最高连中</TableCell><TableCell align="right">历史最高连断</TableCell>""","""{(['maxHit', 'maxMiss'] as const).map((k) => (
                            <TableCell key={k} align="center" onClick={() => setSort((v) => (v && v.key === k ? { key: k, dir: (-v.dir) as 1 | -1 } : { key: k, dir: -1 }))}
                              sx={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap', bgcolor: '#dfe6f3 !important' }}>
                              {k === 'maxHit' ? '历史连中' : '历史连断'}
                              <span style={{ marginLeft: 3, fontSize: 11, opacity: sort?.key === k ? 1 : 0.4, color: sort?.key === k ? '#4f7fc0' : undefined }}>{sort?.key === k ? (sort.dir === 1 ? '▲' : '▼') : '⇅'}</span>
                            </TableCell>
                          ))}""")
s=s.replace("""                            <TableCell align="right">{r.n ? `${r.curHit ? '中' : '断'} ${r.curLen}` : '-'}</TableCell>\n""","")
s=s.replace("""<TableCell align="right">{r.maxHit}</TableCell>
                            <TableCell align="right">{r.maxMiss}</TableCell>""","""<TableCell align="center" sx={r.maxHit >= 20 ? { color: '#d32f2f', fontWeight: 700 } : undefined}>{r.maxHit}</TableCell>
                            <TableCell align="center">{r.maxMiss}</TableCell>""")
s=s.replace("colSpan={7}","colSpan={6}")
s=s.replace("  const [show, setShow]","  const [sort, setSort] = useState<{ key: 'maxHit' | 'maxMiss'; dir: 1 | -1 } | null>(null);\n  const [show, setShow]",1)
s=s.replace("const list = show === 'all' ? rows : rows.filter((r) => r.ride === '开车中' || (r.curHit === false && r.curLen >= 3));\n                return (<>","const base = show === 'all' ? rows : rows.filter((r) => r.ride === '开车中' || (r.curHit === false && r.curLen >= 3));\n                const list = sort ? [...base].sort((a, b) => (a[sort.key] - b[sort.key]) * sort.dir) : base;\n                return (<>",1)
open(p,'w',encoding='utf-8').write(s)
