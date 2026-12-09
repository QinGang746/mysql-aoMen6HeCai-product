root=r'E:\qgTest_ClaudeCode\mysql-aoMen6HeCai-product'
import os
rd=lambda n: open(os.path.join(root,'scripts','signal',n),encoding='utf-8').read()
helpers,right,stats=rd('_helpers.txt'),rd('_right.txt'),rd('_stats.txt')
vp=root+r'\app\platform\view\page.tsx'
s=open(vp,encoding='utf-8').read()
# extra consts that live above helpers (ZODS, T usage etc.)
head='''\'use client\';
// 「预测查看」右侧四块（提取器 / 热力图 / 12肖排行榜 / 近10期开奖）。
// 原在 /platform/view 页面右侧，现整体移入「重点推荐 → 预测查看」tab；这里是唯一一份实现。
import { useMemo } from 'react';
import { DrawBalls } from '@/components/NumberBall';
import { ZodFreqBars } from '@/components/Dash';
import { ShareHeatCard } from '@/components/analysis/charts/Charts';
import { HEAD_COLORS, THICK as T } from '@/lib/platform';
import type { Stat } from '@/lib/analysis/categories';

export type PvPlatform = {
  id: number; type: string; platform: string; channel: string; post: string; sheet: string; issue: string;
  content: string; killed: string; kill: boolean;
  risk: string | null; remark: string | null; histHit: string | number | null; histMiss: string | number | null;
};
type P = PvPlatform;
type Seg = { span: number; text: string; bg?: string };
const ZODS = '鼠牛虎兔龙蛇马羊猴鸡狗猪'.split('');

'''
helpers2=helpers.replace("const ZOD_TYPES = new Set(['4肖', '6肖', '7肖', '8肖', '9肖']); // 本页只分析 4/6/7/8/9 肖平台\n","")
# keep the empties/segsOf that sit after helpers? check
comp='''
export default function PredictionRight({ platforms, recent }: { platforms: P[]; recent: any[] }) {
  // 只展示 4/6/7/8/9 肖平台：排除 杀4肖/杀2肖/大小/家野/波色
  const selectedRows = useMemo(() => platforms.filter((p) => !p.kill), [platforms]);
'''+stats.replace("  const zStats","\n  const zStats",1)+'''  return (
    <div className="pv-right pv-embed">
'''+right.split('\n',1)[1]+'''    </div>
  );
}
'''
# right starts with '<div className="pv-right">' line; we replaced the first line
open(root+r'\components\PredictionRight.tsx','w',encoding='utf-8').write(head+helpers2+comp)
