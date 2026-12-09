'use client';

// 预测侧 · 平台评测：合并「反向明灯榜」与「杀肖准确率」，内部子切换；按权限显示可用子页。
import { useState } from 'react';
import { useAuth } from '@/components/AuthProvider';
import ContrarianPanel from './ContrarianPanel';
import KillPanel from './KillPanel';

export default function EvalPanel({ reload = 0, until = '' }: { reload?: number; until?: string }) {
  const { permissions } = useAuth();
  const canContrarian = permissions.includes('system.decision.contrarian');
  const canKill = permissions.includes('system.decision.kill');
  const [sub, setSub] = useState<'contrarian' | 'kill'>(canContrarian ? 'contrarian' : 'kill');
  const active = sub === 'contrarian' && canContrarian ? 'contrarian' : canKill ? 'kill' : 'contrarian';

  return (
    <>
      {(canContrarian && canKill) && (
        <div className="ins-seg" data-no-export>
          <button className={`ins-toggle ${active === 'contrarian' ? 'on' : ''}`} onClick={() => setSub('contrarian')}>反向明灯榜</button>
          <button className={`ins-toggle ${active === 'kill' ? 'on' : ''}`} onClick={() => setSub('kill')}>杀肖准确率</button>
        </div>
      )}
      {active === 'contrarian' ? <ContrarianPanel reload={reload} until={until} /> : <KillPanel reload={reload} until={until} />}
    </>
  );
}