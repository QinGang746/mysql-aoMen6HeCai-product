p = r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
blk = open(r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\scripts\signal\focus_platform_block.txt', encoding='utf-8').read()
s = open(p, encoding='utf-8').read()
a = s.index("          {tab === 'platform' && (<>")
b = s.index("          </>)}", a)
s = s[:a] + blk + s[b:]
s = s.replace("TableBody, TableCell,", "TableBody, TableCell, TableContainer,", 1)
s = s.replace("  const [show, setShow]", "  const [type, setType] = useState('9肖');\n  const [show, setShow]", 1)
s = s.replace("  if (error && !data)", "  const cur = byType.find((g) => g.type === type) ?? byType[0];\n  const curType = cur?.type ?? false;\n\n  if (error && !data)", 1)
open(p, 'w', encoding='utf-8').write(s)
print('ok')
