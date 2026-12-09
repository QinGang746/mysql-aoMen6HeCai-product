p=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product\app\platform\focus\page.tsx'
s=open(p,encoding='utf-8').read()
s=s.replace("height: 38, mb: 2, fontSize: 11","height: 18, mb: 2, fontSize: 11",1)
s=s.replace("left: 0, top: 19, color","left: 0, color",1).replace("right: 0, top: 19, color","right: 0, color",1)
# orange label starts at its line (no centering) so it clears the left "间隔 0"
s=s.replace("left: pos(avg), transform: 'translateX(-50%)', color: '#e65100'","left: pos(avg), paddingLeft: 4, color: '#e65100'",1)
open(p,'w',encoding='utf-8').write(s)
