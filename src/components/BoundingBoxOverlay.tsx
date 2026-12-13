import type { DetectedFaceResult } from '../types/emotion.ts';

interface BoundingBoxOverlayProps {
  faces: DetectedFaceResult[];
  selectedFaceIndex: number;
  onSelectFace?: (index: number) => void;
}

export function BoundingBoxOverlay({
  faces,
  selectedFaceIndex,
  onSelectFace,
}: BoundingBoxOverlayProps) {
  if (!faces.length) return null;

  return (
    <div className="pointer-events-none absolute inset-0">
      {faces.map((face, index) => {
        const isSelected = index === selectedFaceIndex;
        const topPct = face.box.ymin / 10;
        const leftPct = face.box.xmin / 10;
        const widthPct = Math.max(4, (face.box.xmax - face.box.xmin) / 10);
        const heightPct = Math.max(4, (face.box.ymax - face.box.ymin) / 10);

        const labelBelow = topPct < 12;

        return (
          <button
            key={`${index}-${face.box.xmin}-${face.box.ymin}`}
            type="button"
            onClick={() => onSelectFace?.(index)}
            style={{
              top: `${topPct}%`,
              left: `${leftPct}%`,
              width: `${widthPct}%`,
              height: `${heightPct}%`,
            }}
            className={`pointer-events-auto absolute transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              isSelected
                ? 'border-2 border-emerald-400 shadow-[0_0_0_1px_rgba(15,23,42,0.45)]'
                : 'border-2 border-sky-400/80 hover:border-emerald-300'
            }`}
            aria-label={`Detected face ${index + 1}: ${face.emotion} ${face.confidence.toFixed(1)}%`}
          >
            <span
              className={`absolute left-0 px-2 py-0.5 font-mono text-[11px] font-semibold leading-tight whitespace-nowrap ${
                labelBelow ? 'top-full mt-1' : 'bottom-full mb-1'
              } ${
                isSelected
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-900/90 text-white'
              }`}
            >
              {faces.length > 1 ? `#${index + 1} ` : ''}
              {face.emotion} · {face.confidence.toFixed(1)}%
            </span>
          </button>
        );
      })}
    </div>
  );
}
