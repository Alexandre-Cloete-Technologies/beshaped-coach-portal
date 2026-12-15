"use client";

import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";

export interface ChartPoint {
  date: Date;
  value: number;
  /** Shown in the tooltip, e.g. "79.5 kg · 9 Dec". */
  label: string;
}

/** Round tick steps (1, 2, 2.5, 5 × 10ⁿ) so the axis reads 76, 78, 80 rather than 76.6, 78.2, 79.8. */
function niceTicks(min: number, max: number, count: number): number[] {
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.02);
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / Math.max(1, count - 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return ticks;
}

/**
 * A small time-series line chart. The line is drawn in a stretched SVG with non-scaling strokes, and the points are
 * HTML dots placed by percentage, so dots stay round at any width and the first and last ones are never clipped.
 * X positions follow the real dates; axis labels are taken from the points themselves.
 */
export default function LineChart({
  points,
  formatTick,
  formatDate,
  height = 220,
  compact = false,
  className,
  ariaLabel,
}: {
  points: ChartPoint[];
  formatTick?: (value: number) => string;
  formatDate?: (date: Date) => string;
  height?: number;
  /** A sparkline: no axes, no gridlines. */
  compact?: boolean;
  className?: string;
  ariaLabel: string;
}) {
  const gradientId = useId();
  const [hover, setHover] = useState<number | null>(null);

  const layout = useMemo(() => {
    if (points.length === 0) return null;
    const values = points.map((p) => p.value);
    const ticks = niceTicks(Math.min(...values), Math.max(...values), compact ? 2 : 5);
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const t0 = points[0].date.getTime();
    const t1 = points[points.length - 1].date.getTime();
    const xOf = (d: Date) => (t1 === t0 ? 50 : ((d.getTime() - t0) / (t1 - t0)) * 100);
    const yOf = (v: number) => (hi === lo ? 50 : 100 - ((v - lo) / (hi - lo)) * 100);
    const xy = points.map((p) => ({ x: xOf(p.date), y: yOf(p.value) }));
    const line = xy.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
    const area = xy.length > 1 ? `${line} L${xy[xy.length - 1].x},100 L${xy[0].x},100 Z` : "";

    // Up to five x labels from the points themselves, evenly spread, always including the first and last.
    const labelCount = Math.min(points.length, 5);
    const labelIdx =
      labelCount <= 1
        ? [0]
        : Array.from(new Set(Array.from({ length: labelCount }, (_, i) => Math.round((i * (points.length - 1)) / (labelCount - 1)))));
    return { ticks, xy, line, area, labelIdx, yOf };
  }, [points, compact]);

  if (!layout) return null;
  const { ticks, xy, line, area, labelIdx, yOf } = layout;
  const active = hover != null ? { point: points[hover], pos: xy[hover] } : null;

  return (
    <div className={cn("w-full", className)} role="img" aria-label={ariaLabel}>
      <div className="flex w-full">
        {!compact && (
          <div className="relative w-10 shrink-0" style={{ height }} aria-hidden>
            {ticks.map((t) => (
              <span
                key={t}
                className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-muted-foreground"
                style={{ top: `calc(8px + (100% - 16px) * ${yOf(t) / 100})` }}
              >
                {formatTick ? formatTick(t) : t}
              </span>
            ))}
          </div>
        )}
        <div className="relative min-w-0 flex-1" style={{ height }} onMouseLeave={() => setHover(null)}>
          {!compact &&
            ticks.map((t) => (
              <div
                key={t}
                className="absolute inset-x-0 h-px bg-border/70"
                style={{ top: `calc(8px + (100% - 16px) * ${yOf(t) / 100})` }}
                aria-hidden
              />
            ))}
          <div className="absolute inset-x-3 inset-y-2">
            <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-beshaped-dark-green)" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="var(--color-beshaped-dark-green)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {area && <path d={area} fill={`url(#${gradientId})`} />}
              {xy.length > 1 && (
                <path
                  d={line}
                  fill="none"
                  stroke="var(--color-beshaped-dark-green)"
                  strokeWidth={compact ? 1.75 : 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            {xy.map((p, i) => (
              <span
                key={i}
                onMouseEnter={() => setHover(i)}
                className={cn(
                  "absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-beshaped-dark-green bg-card transition-transform",
                  compact ? "h-1.5 w-1.5 border" : "h-2.5 w-2.5",
                  compact && i !== xy.length - 1 && "opacity-0",
                  hover === i && "scale-150"
                )}
                style={{ left: `${p.x}%`, top: `${p.y}%` }}
                title={points[i].label}
              />
            ))}
            {active && !compact && (
              <div
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-md"
                style={{ left: `${Math.min(92, Math.max(8, active.pos.x))}%`, top: `calc(${active.pos.y}% - 10px)` }}
              >
                {active.point.label}
              </div>
            )}
          </div>
        </div>
      </div>
      {!compact && formatDate && (
        <div className="relative ml-10 mt-2 h-4" aria-hidden>
          <div className="absolute inset-x-3">
            {labelIdx.map((i, n) => (
              <span
                key={i}
                className={cn(
                  "absolute whitespace-nowrap text-[11px] text-muted-foreground",
                  n === 0 && labelIdx.length > 1 ? "" : n === labelIdx.length - 1 && labelIdx.length > 1 ? "-translate-x-full" : "-translate-x-1/2"
                )}
                style={{ left: `${xy[i].x}%` }}
              >
                {formatDate(points[i].date)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
