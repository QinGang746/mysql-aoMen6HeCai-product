import { COLOR_HEX } from '@/lib/util';

export default function NumberBall({
  n, color, zodiac, wuxing, special, showWuxing = false,
}: {
  n: number; color: string; zodiac?: string; wuxing?: string; special?: boolean; showWuxing?: boolean;
}) {
  return (
    <div className="inline-flex flex-col items-center gap-1">
      <span
        className={`inline-flex items-center justify-center rounded-full text-white font-bold ${special ? 'w-10 h-10 ring-2 ring-amber-400' : 'w-9 h-9'}`}
        style={{ background: COLOR_HEX[color] ?? '#999' }}
      >{String(n).padStart(2, '0')}</span>
      {zodiac && <span className="text-xs text-gray-600">{zodiac}{showWuxing && wuxing ? `·${wuxing}` : ''}</span>}
    </div>
  );
}

export function DrawBalls({ d, showWuxing = false }: { d: any; showWuxing?: boolean }) {
  return (
    <div className="flex items-start gap-2 flex-wrap">
      {d.numbers?.map((n: number, i: number) => (
        <span key={i} className="flex items-start gap-2">
          {i === 6 && <span className="self-center text-xl text-gray-400">+</span>}
          <NumberBall
            n={n}
            color={d.colors[i]}
            zodiac={d.zodiacs[i]}
            wuxing={d.wuxings?.[i]}
            special={i === 6}
            showWuxing={showWuxing}
          />
        </span>
      ))}
    </div>
  );
}
