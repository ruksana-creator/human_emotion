import { FER_EMOTIONS, type EmotionLabel } from '../types/emotion.ts';

interface EmotionProbabilityBarsProps {
  scores: Record<EmotionLabel, number> | null;
  topEmotion: EmotionLabel | null;
}

export function EmotionProbabilityBars({
  scores,
  topEmotion,
}: EmotionProbabilityBarsProps) {
  const sortedEmotions = [...FER_EMOTIONS].sort((a, b) => {
    if (!scores) return 0;
    return (scores[b] ?? 0) - (scores[a] ?? 0);
  });

  return (
    <div className="space-y-3" role="list" aria-label="FER-2013 emotion probabilities">
      {sortedEmotions.map((label) => {
        const value = scores ? scores[label] ?? 0 : 0;
        const isTop = topEmotion === label && scores !== null;

        return (
          <div
            key={label}
            role="listitem"
            className="grid grid-cols-[84px_1fr_64px] items-center gap-3 text-sm"
          >
            <span
              className={`truncate ${
                isTop ? 'font-semibold text-slate-900' : 'text-slate-600'
              }`}
            >
              {label}
            </span>
            <div className="h-2.5 w-full overflow-hidden rounded-sm bg-slate-100 border border-slate-200/80">
              <div
                className={`h-full transition-all duration-300 ${
                  isTop ? 'bg-blue-600' : 'bg-slate-400'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
              />
            </div>
            <span
              className={`text-right font-mono text-xs tabular-nums ${
                isTop ? 'font-semibold text-blue-700' : 'text-slate-500'
              }`}
            >
              {scores ? `${value.toFixed(1)}%` : '--'}
            </span>
          </div>
        );
      })}
    </div>
  );
}
