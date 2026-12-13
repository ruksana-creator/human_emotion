import { RotateCcw } from 'lucide-react';
import { FER_EMOTIONS, type EmotionLabel, type SessionHistoryItem } from '../types/emotion.ts';

interface EmotionAnalyticsDashboardProps {
  counts: Record<EmotionLabel, number>;
  history: SessionHistoryItem[];
  onReset: () => void;
}

export function EmotionAnalyticsDashboard({
  counts,
  history,
  onReset,
}: EmotionAnalyticsDashboardProps) {
  const totalPredictions = FER_EMOTIONS.reduce((sum, label) => sum + (counts[label] || 0), 0);
  const maxCount = Math.max(1, ...FER_EMOTIONS.map((label) => counts[label] || 0));

  let dominantEmotion: string = 'No Data';
  let dominantCount = 0;
  for (const label of FER_EMOTIONS) {
    if ((counts[label] || 0) > dominantCount) {
      dominantCount = counts[label] || 0;
      dominantEmotion = label;
    }
  }

  const averageConfidence =
    history.length > 0
      ? history.reduce((sum, item) => sum + item.confidence, 0) / history.length
      : 0;

  return (
    <section
      id="analytics"
      className="rounded-lg border border-slate-200 bg-white p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Session Emotion Distribution
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Aggregated counts across all 7 FER-2013 facial expression classes from your current session.
          </p>
        </div>
        <button
          type="button"
          onClick={onReset}
          disabled={totalPredictions === 0 && history.length === 0}
          className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Stats
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-md border border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Total Predictions</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {totalPredictions}
          </div>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Dominant Expression</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900">
            {dominantEmotion}
          </div>
        </div>
        <div className="rounded-md border border-slate-200 bg-slate-50/70 px-4 py-3">
          <div className="text-xs font-medium text-slate-500">Mean Confidence</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900">
            {history.length > 0 ? `${averageConfidence.toFixed(1)}%` : '--'}
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
        <div className="rounded-md border border-slate-200 p-4">
          <div className="mb-4 flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-700">Class Frequency Bar Chart</span>
            <span className="font-mono tabular-nums">7 FER-2013 Classes</span>
          </div>

          <div className="grid h-48 grid-cols-7 items-end gap-3 pt-4">
            {FER_EMOTIONS.map((label) => {
              const count = counts[label] || 0;
              const heightPct = totalPredictions > 0 ? (count / maxCount) * 100 : 0;
              const isTop = count > 0 && count === dominantCount;

              return (
                <div key={label} className="flex h-full flex-col items-center justify-end gap-2">
                  <span className="font-mono text-xs font-medium tabular-nums text-slate-700">
                    {count}
                  </span>
                  <div className="flex h-32 w-full items-end rounded-sm bg-slate-100 p-0.5">
                    <div
                      className={`w-full rounded-xs transition-all duration-300 ${
                        isTop ? 'bg-blue-600' : 'bg-slate-400'
                      }`}
                      style={{ height: `${Math.max(count > 0 ? 8 : 0, heightPct)}%` }}
                    />
                  </div>
                  <span className="w-full truncate text-center text-[11px] font-medium text-slate-600">
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-md border border-slate-200 p-4">
          <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-700">Recent Predictions</span>
            <span className="font-mono tabular-nums">{history.length} logged</span>
          </div>

          {history.length === 0 ? (
            <div className="flex h-44 items-center justify-center text-center text-sm text-slate-500">
              Analyze an uploaded image, sample portrait, or webcam frame to log predictions.
            </div>
          ) : (
            <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto pr-1">
              {history.slice(0, 8).map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{item.emotion}</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="capitalize text-slate-500">{item.source}</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {new Date(item.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-slate-500">{item.cues}</p>
                  </div>
                  <span className="shrink-0 font-mono font-semibold tabular-nums text-blue-700">
                    {item.confidence.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
