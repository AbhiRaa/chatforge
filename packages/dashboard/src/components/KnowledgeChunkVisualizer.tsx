import { useMemo, type CSSProperties } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { chunkColor, chunkColorSolid } from '../lib/chunk-color.js';

export interface VisualizerChunk {
  id: string;
  chunkIndex: number;
  content: string;
  startOffset: number | null;
  endOffset: number | null;
}

interface Segment {
  start: number;
  end: number;
  chunkIndices: number[];
}

interface Props {
  content: string;
  chunks: VisualizerChunk[];
  onChunkHover?: (chunkId: string | null) => void;
  onChunkClick?: (chunkId: string) => void;
  highlightedChunkId?: string | null;
  animate?: boolean;
}

function buildSegments(
  contentLength: number,
  chunks: VisualizerChunk[],
): Segment[] {
  const ownership: number[][] = Array.from({ length: contentLength }, () => []);
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i]!;
    if (chunk.startOffset == null || chunk.endOffset == null) continue;
    const start = Math.max(0, chunk.startOffset);
    const end = Math.min(contentLength, chunk.endOffset);
    for (let pos = start; pos < end; pos += 1) {
      ownership[pos]!.push(i);
    }
  }

  const segments: Segment[] = [];
  let runStart = 0;
  let runKey = ownership[0]?.join(',') ?? '';

  for (let pos = 1; pos <= contentLength; pos += 1) {
    const key = pos === contentLength ? '__end__' : ownership[pos]!.join(',');
    if (key !== runKey) {
      segments.push({
        start: runStart,
        end: pos,
        chunkIndices: ownership[runStart] ?? [],
      });
      runStart = pos;
      runKey = key;
    }
  }
  return segments;
}

function segmentStyle(segment: Segment, chunks: VisualizerChunk[]): CSSProperties {
  if (segment.chunkIndices.length === 0) {
    return {
      background: 'transparent',
      borderBottom: '1px dashed rgba(220, 38, 38, 0.4)',
    };
  }
  if (segment.chunkIndices.length === 1) {
    const chunkArrayIdx = segment.chunkIndices[0]!;
    const chunkIdx = chunks[chunkArrayIdx]!.chunkIndex;
    return { background: chunkColor(chunkIdx) };
  }
  const colors = segment.chunkIndices.map((i) =>
    chunkColor(chunks[i]!.chunkIndex),
  );
  const stripe = colors
    .map((c, i) => `${c} ${i * 4}px, ${c} ${(i + 1) * 4}px`)
    .join(', ');
  return {
    background: `repeating-linear-gradient(45deg, ${stripe})`,
  };
}

export function KnowledgeChunkVisualizer({
  content,
  chunks,
  onChunkHover,
  onChunkClick,
  highlightedChunkId,
  animate = true,
}: Props) {
  const hasNullOffset = chunks.some(
    (c) => c.startOffset == null || c.endOffset == null,
  );

  const segments = useMemo(
    () => (hasNullOffset ? [] : buildSegments(content.length, chunks)),
    [content.length, chunks, hasNullOffset],
  );

  const gapChars = useMemo(
    () =>
      segments
        .filter((s) => s.chunkIndices.length === 0)
        .reduce((sum, s) => sum + (s.end - s.start), 0),
    [segments],
  );

  if (hasNullOffset) {
    return (
      <div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 flex items-start gap-2 mb-3">
          <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
          <p className="text-sm text-blue-800">
            Chunk boundaries couldn&apos;t be mapped for this document. See the full
            chunk list below.
          </p>
        </div>
        <pre className="text-xs text-gray-800 whitespace-pre-wrap font-mono bg-gray-50 border border-gray-200 rounded-lg p-4 max-h-96 overflow-y-auto">
          {content}
        </pre>
      </div>
    );
  }

  return (
    <div>
      <style>
        {`@keyframes chunk-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .chunk-seg { animation: none !important; }
        }`}
      </style>

      <pre className="text-xs text-gray-900 whitespace-pre-wrap font-mono bg-white border border-gray-200 rounded-lg p-4 max-h-[500px] overflow-y-auto leading-relaxed">
        {segments.map((segment) => {
          const primaryArrayIdx = segment.chunkIndices[0];
          const chunk =
            primaryArrayIdx !== undefined ? chunks[primaryArrayIdx] : undefined;
          const isHighlighted = chunk && chunk.id === highlightedChunkId;
          const text = content.slice(segment.start, segment.end);
          const delayMs =
            animate && primaryArrayIdx !== undefined ? primaryArrayIdx * 120 : 0;
          const ringColor = chunk ? chunkColorSolid(chunk.chunkIndex) : undefined;
          return (
            <span
              key={`${segment.start}-${segment.end}`}
              data-chunk-id={chunk?.id ?? ''}
              className={`chunk-seg transition-shadow ${
                isHighlighted ? 'rounded-sm' : ''
              }`}
              style={{
                ...segmentStyle(segment, chunks),
                ...(animate && segment.chunkIndices.length > 0
                  ? {
                      animation: `chunk-fade-in 400ms ease-out both`,
                      animationDelay: `${delayMs}ms`,
                    }
                  : {}),
                ...(isHighlighted && ringColor
                  ? { boxShadow: `0 0 0 2px ${ringColor}` }
                  : {}),
                cursor: chunk ? 'pointer' : 'default',
              }}
              onMouseEnter={() => chunk && onChunkHover?.(chunk.id)}
              onMouseLeave={() => onChunkHover?.(null)}
              onClick={() => chunk && onChunkClick?.(chunk.id)}
            >
              {text}
            </span>
          );
        })}
      </pre>

      {gapChars > 20 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 flex items-start gap-2">
          <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-sm text-amber-800">
            <strong>{gapChars} characters</strong> of source text aren&apos;t in any
            chunk. Consider editing the document and re-indexing to capture the
            missing content.
          </p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span className="font-medium text-gray-700">Legend:</span>
        {chunks.map((chunk) => (
          <button
            key={chunk.id}
            type="button"
            onMouseEnter={() => onChunkHover?.(chunk.id)}
            onMouseLeave={() => onChunkHover?.(null)}
            onClick={() => onChunkClick?.(chunk.id)}
            className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 hover:bg-gray-100"
          >
            <span
              className="w-3 h-3 rounded-sm border border-gray-300"
              style={{ background: chunkColorSolid(chunk.chunkIndex) }}
            />
            <span>#{chunk.chunkIndex}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
