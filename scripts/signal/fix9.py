p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("只看重点（开车中 / 3 断以上）","只看重点",1)
s=s.replace("""sx={{ '& .MuiToggleButton-root': { px: 1.5, fontWeight: 600, color: '#455a7c', borderColor: '#9db3d6' },
                    '& .Mui-selected, & .Mui-selected:hover': { bgcolor: '#1976d2 !important', color: '#fff !important' } }}>""","""sx={{ '& .MuiToggleButton-root': { px: 1.5, py: 0.25, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#eceff3', borderColor: '#cfd6e0' },
                    '& .Mui-selected, & .Mui-selected:hover': { bgcolor: '#4f7fc0 !important', color: '#fff !important' } }}>""",1)
s=s.replace("""sx={{ minHeight: 36, mb: 1, borderBottom: '1px solid #cfd8e6', '& .MuiTab-root': { minHeight: 36, py: 0, fontWeight: 600 } }}>""","""TabIndicatorProps={{ style: { height: 3, background: '#4f7fc0' } }}
                sx={{ minHeight: 34, mb: 1, borderBottom: '1px solid #cfd8e6',
                  '& .MuiTab-root': { minHeight: 34, minWidth: 0, py: 0, px: 1.75, fontSize: 13, fontWeight: 400, color: '#5f6b7a', bgcolor: '#f3f5f8', borderRadius: '6px 6px 0 0', mr: 0.5, textTransform: 'none' },
                  '& .MuiTab-root.Mui-selected': { color: '#2f5f9f', fontWeight: 600, bgcolor: '#e4edf8' } }}>""",1)
open(p,'w',encoding='utf-8').write(s)
