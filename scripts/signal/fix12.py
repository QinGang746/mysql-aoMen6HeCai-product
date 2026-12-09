p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("{ key: 'platform', label: '平台预测' }","{ key: 'platform', label: '是否上车' }",1)
old="<Tabs value={tab} onChange={(_, v) => setTab(v)} variant=\"scrollable\" scrollButtons=\"auto\">"
new="""<Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto"
          sx={{ minHeight: 38, '& .MuiTabs-indicator': { height: 3, bgcolor: '#4f7fc0' },
            '& .MuiTab-root': { minHeight: 38, minWidth: 0, py: 0, px: 2.5, fontSize: 14, fontWeight: 400, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '8px 8px 0 0', mr: 0.75, textTransform: 'none' },
            '& .MuiTab-root.Mui-selected': { color: '#fff', fontWeight: 600, bgcolor: '#4f7fc0' } }}>"""
assert old in s
s=s.replace(old,new,1)
open(p,'w',encoding='utf-8').write(s)
