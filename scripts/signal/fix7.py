p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("<Table size=\"small\" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce8', py: 0.75 }, '& th': { bgcolor: '#e9eff8', fontWeight: 700 } }}>",
"<Table size=\"small\" stickyHeader sx={{ '& th, & td': { border: '1px solid #d5dce8', py: 0.5, px: 0.75, fontSize: 13, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 400 } }}>",1)
s=s.replace("<TableCell>#</TableCell><TableCell>渠道</TableCell><TableCell>状态</TableCell>","<TableCell align=\"center\" width={46}>排名</TableCell><TableCell>渠道</TableCell><TableCell width={110}>状态</TableCell>",1)
s=s.replace("sx={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap', bgcolor: '#dfe6f3 !important' }}>","width={92} sx={{ cursor: 'pointer', userSelect: 'none', bgcolor: '#dfe6f3 !important' }}>",1)
s=s.replace("<TableCell>当日预测</TableCell>","<TableCell width={150}>当日预测</TableCell>",1)
s=s.replace("<TableCell sx={{ color: '#888' }}>{i + 1}</TableCell>","<TableCell align=\"center\" sx={{ color: '#666' }}>{i + 1}</TableCell>",1)
s=s.replace("<TableCell sx={{ letterSpacing: 1 }}>{r.content}</TableCell>","<TableCell sx={{ letterSpacing: 1, color: '#333' }}>{r.content}</TableCell>",1)
s=s.replace("<TableCell sx={{ fontWeight: 600 }}>{r.platform}","<TableCell sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.platform}",1)
# chips smaller like consensus
s=s.replace("<Chip size=\"small\" color=\"success\" label={`开车中","<Chip size=\"small\" color=\"success\" sx={{ height: 20, fontSize: 12 }} label={`开车中")
s=s.replace("<Chip size=\"small\" color={sev} variant","<Chip size=\"small\" sx={{ height: 20, fontSize: 12 }} color={sev} variant")
s=s.replace("<Chip size=\"small\" variant=\"outlined\" label={c.curHit","<Chip size=\"small\" sx={{ height: 20, fontSize: 12 }} variant=\"outlined\" label={c.curHit")
open(p,'w',encoding='utf-8').write(s)
