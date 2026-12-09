import mysql from 'mysql2/promise';
import { attributeBoard, repeatStats, streakOf } from '../../lib/analysis/focus.ts';
const c = await mysql.createConnection({ host:'localhost', user:'root', password:'Ab123456', database:'lottery', dateStrings:true });
const [ds] = await c.query("select draw_date d, issue_number i, special_number n, special_zodiac z, special_color col, special_wuxing w from draw_history where status=1 and draw_date<'2026-11-15' order by draw_date,id");
const draws = ds.map(r=>({date:r.d,issue:r.i,num:Number(r.n),zodiac:r.z,color:r.col,wuxing:r.w}));
console.log('draws',draws.length, 'repeat', JSON.stringify(repeatStats(draws)));
console.log(attributeBoard(draws,'2026-11').filter(b=>['特肖','家野'].includes(b.key)).map(b=>JSON.stringify({k:b.key,cur:b.current,max:b.maxRun,cold:[...b.items].sort((a,b)=>b.miss-a.miss).slice(0,3)})).join('\n'));
console.log(streakOf([true,true,false,false,false]), streakOf(Array(8).fill(true)));
await c.end();
