import re
p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
# Card with tip icon
a=s.index("function Card(");b=s.index("function Note")
card='''function Card({ title, sub, tip, children }: { title: string; sub?: string; tip?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Typography sx={{ fontWeight: 700, fontSize: 16, display: 'flex', alignItems: 'center', gap: 0.75 }}>
        {title}
        {tip && (
          <Tooltip arrow placement="right" title={<Box sx={{ fontSize: 12, lineHeight: 1.7, maxWidth: 360 }}>{tip}</Box>}>
            <Box component="span" sx={{ width: 16, height: 16, borderRadius: '50%', border: '1.5px solid #1976d2', color: '#1976d2', fontSize: 11, fontWeight: 700,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'help', lineHeight: 1 }}>i</Box>
          </Tooltip>
        )}
      </Typography>
      {sub && <Typography sx={{ color: 'text.secondary', fontSize: 12, mb: 1.5 }}>{sub}</Typography>}
      {!sub && <Box sx={{ mb: 1.5 }} />}
      {children}
    </Paper>
  );
}

'''
s=s[:a]+card+s[b:]
# platform card: move sub + note into tip
i=s.index('<Card title="平台渠道连势（是否上车）"'); j=s.index('>',s.index('sub="',i)+5+10)
j=s.index('">',i)+1   # end of opening tag (sub="...">)
tip='''<Card title="平台渠道连势（是否上车）" tip={<><div>规则同生肖提取器：前 7 期全中 = 开车中；最近连续未中 = N 断。历史最高由本库已结算记录自动统计（2025-12 起）。</div><div style={{ marginTop: 6 }}>回测：渠道“连中”之后次日命中率约 76%，与基线 75% 几乎相同；“连断”之后无稳定回升。连势只用来看渠道状态，不构成买入依据。</div></>}>'''
s=s[:i]+tip+s[j+1:]
s=re.sub(r"\n\s*<Note>回测：渠道“连中”之后[^\n]*</Note>","",s,count=1)
# consensus table
c=s.index('<Card title="9肖当日共识"');d=s.index("</Card>",c)
blk=s[c:d]
blk=blk.replace("'& th, & td': { border: '1px solid #d5dce8', py: 0.75 }, '& th': { bgcolor: '#e9eff8', fontWeight: 700 }","tableLayout: 'fixed', fontSize: 13, '& th, & td': { border: '1px solid #d5dce8', py: 0.5, px: 0.75, fontSize: 13, whiteSpace: 'nowrap' }, '& th': { bgcolor: '#e9eff8', fontWeight: 400 }")
blk=blk.replace('width={70}>排名','width={46}>排名').replace('width={90}>生肖','width={56}>生肖').replace("<TableCell>推荐热度</TableCell>","<TableCell>热度</TableCell>")
blk=blk.replace('align="right" width={90}>票数','align="right" width={48}>票数').replace('align="right" width={90}>占比','align="right" width={60}>占比').replace('width={110}>标记','width={64}>标记')
blk=blk.replace("<Chip size=\"small\" label=\"热肖\" sx={{","<Chip size=\"small\" label=\"热肖\" sx={{ height: 20, fontSize: 12,").replace("<Chip size=\"small\" label=\"冷肖\" sx={{","<Chip size=\"small\" label=\"冷肖\" sx={{ height: 20, fontSize: 12,")
blk=blk.replace("style={{ margin: '0 auto' }}","style={{ margin: '0 auto', width: 30, height: 24, lineHeight: '24px', fontSize: 13 }}")
s=s[:c]+blk+s[d:]
open(p,'w',encoding='utf-8').write(s)
