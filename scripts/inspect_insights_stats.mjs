import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(import.meta.dirname, '..');
const env = {};
for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (!m) continue;
  let v = m[2].trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[m[1]] = v;
}
const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4', dateStrings: true,
});
const [rows] = await conn.query(`SELECT DATE_FORMAT(draw_date,'%Y-%m-%d') d, issue_number i, special_number n, special_zodiac z, special_color c
  FROM draw_history WHERE status = 1 ORDER BY draw_date, id`);
const draws = rows.map((r) => ({ d: r.d, i: r.i, n: Number(r.n), z: r.z, c: r.c }));
const zods='鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');
const cats = [
  ['number', Array.from({length:49},(_,i)=>String(i+1).padStart(2,'0')), (x)=>String(x.n).padStart(2,'0')],
  ['zodiac', zods, (x)=>x.z],
  ['color', ['红','蓝','绿'], (x)=>x.c],
  ['head', ['0','1','2','3','4'], (x)=>String(Math.floor(x.n/10))],
  ['tail', ['0','1','2','3','4','5','6','7','8','9'], (x)=>String(x.n%10)],
];
const out=[];
for (const [cat, vals, fn] of cats) {
  for (const v of vals) {
    const occ=[]; draws.forEach((x,i)=>{if(fn(x)===v)occ.push(i)});
    const n=draws.length; const current=occ.length? n-1-occ[occ.length-1] : n;
    const gaps=[]; for(let k=1;k<occ.length;k++) gaps.push(occ[k]-occ[k-1]-1);
    if(occ.length){ if(occ[0]>0) gaps.push(occ[0]); }
    const avg=gaps.length? gaps.reduce((a,b)=>a+b,0)/gaps.length : null;
    const max=gaps.length? Math.max(...gaps):null;
    const hist=[]; for(let k=0;k<occ.length;k++){ const start=k===0?0:occ[k-1]+1; hist.push(occ[k]-start); }
    hist.push(current);
    const pct=hist.length? hist.filter(x=>x<=current).length/hist.length : null;
    out.push({cat,v,current,avg,max,pct,ratio:avg?current/avg:null, count:occ.length});
  }
}
for (const cat of cats.map(x=>x[0])) {
  const arr=out.filter(x=>x.cat===cat).sort((a,b)=>b.current-a.current);
  console.log('\n', cat, 'top current', arr.slice(0,5).map(x=>`${x.v}:${x.current}(avg ${x.avg?.toFixed?.(1)}, max ${x.max}, ${(x.ratio||0).toFixed(2)}x, pct ${(x.pct*100).toFixed(1)}%)`).join(' | '));
  console.log('  count current>=30', arr.filter(x=>x.current>=30).length, '>=20', arr.filter(x=>x.current>=20).length);
}
// streak
const [pr] = await conn.query(`SELECT platform_id pid, predict_type t, platform_name p, channel_name c, draw_date d, hit_result h FROM prediction_record
 WHERE deleted_at IS NULL AND platform_id IS NOT NULL AND hit_result IN ('命中','未命中') ORDER BY platform_id, draw_date, id`);
const by=new Map();
for(const r of pr){const a=by.get(r.pid)??[];a.push(r);by.set(r.pid,a)}
const streaks=[];
for(const [pid,arr] of by){
  let cur=0, curHit=null; if(arr.length){curHit=arr[arr.length-1].h==='命中'; for(let i=arr.length-1;i>=0&&(arr[i].h==='命中')===curHit;i--)cur++;}
  const hits=arr.filter(x=>x.h==='命中').length; const miss=arr.length-hits;
  // avg runs
  const runs=[]; let r=0; for(let i=0;i<arr.length;i++){ const h=arr[i].h==='命中'; r=i>0&&(arr[i-1].h==='命中')===h?r+1:1; if(i===arr.length-1||(arr[i+1].h==='命中')!==h) runs.push({h,n:r}); }
  const avgHit=runs.filter(x=>x.h).reduce((a,b)=>a+b.n,0)/Math.max(1,runs.filter(x=>x.h).length);
  const avgMiss=runs.filter(x=>!x.h).reduce((a,b)=>a+b.n,0)/Math.max(1,runs.filter(x=>!x.h).length);
  const maxHit=Math.max(0,...runs.filter(x=>x.h).map(x=>x.n)); const maxMiss=Math.max(0,...runs.filter(x=>!x.h).map(x=>x.n));
  streaks.push({pid,p:arr[0].p,c:arr[0].c,t:arr[0].t,n:arr.length,hitRate:hits/arr.length,cur,curHit,avgHit:avgHit||null,avgMiss:avgMiss||null,maxHit,maxMiss,last:arr[arr.length-1].d});
}
console.log('\nstreak platforms', streaks.length);
console.log('cur hit >=20', streaks.filter(x=>x.curHit&&x.cur>=20).sort((a,b)=>b.cur-a.cur).slice(0,20));
console.log('cur miss >=4', streaks.filter(x=>!x.curHit&&x.cur>=4).sort((a,b)=>b.cur-a.cur).slice(0,30));
console.log('hist max hit >=25', streaks.filter(x=>x.maxHit>=25).sort((a,b)=>b.maxHit-a.maxHit).slice(0,15));
await conn.end();
