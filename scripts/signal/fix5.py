p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
a=s.index("              <TableContainer sx={{ border: '1px solid #b9c5da', borderRadius: 1 }}>\n                <Table size=\"small\" sx={{ '& th, & td'")
e="              </TableContainer>\n"
b=s.index(e,a)+len(e)
blk=s[a:b].replace("ranked.map((z, i) => {","part.map((z, j) => {\n                      const i = off + j;")
blk=blk.replace("<TableContainer sx={{","<TableContainer key={off} sx={{",1)
new="              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 1.5, alignItems: 'start' }}>\n                {([[ranked.slice(0, 6), 0], [ranked.slice(6), 6]] as [string[], number][]).map(([part, off]) => (\n"+blk+"                ))}\n              </Box>\n"
s=s[:a]+new+s[b:]
open(p,'w',encoding='utf-8').write(s)
