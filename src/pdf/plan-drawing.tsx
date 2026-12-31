/**
 * The floor plan of `plan.ts` as line art: walls, door swings, windows, a few pieces of furniture, axis bubbles and
 * dimension lines (the house motif). Numbers on it are the measured areas; no length is written, the drawing has none.
 */
import type { ReactNode } from "react";
import { planOf, roomLabel, textWidth, type PlacedRoom, type PlanRoom, type Side } from "./plan";

export interface PlanInk {
  /** What is behind the drawing: gaps in the walls are painted with it. */
  ground: string;
  wall: string;
  line: string;
  text: string;
  value: string;
}
export const ON_INK: PlanInk = {
  ground: "#0A0908",
  wall: "#F6E6CC",
  line: "#C1A87F",
  text: "#F6E6CC",
  value: "#D9C197",
};
export const ON_PAPER: PlanInk = {
  ground: "#FFFFFF",
  wall: "#161412",
  line: "#A88A5F",
  text: "#161412",
  value: "#6F5735",
};

const f = (n: number) => Number(n.toFixed(2));
const TURN: Record<Side, number> = { top: 0, right: 90, bottom: 180, left: 270 };
const FACING: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

/** Furniture in a frame whose back wall is on top; `w` runs along that wall, `d` into the room. */
function Furniture({ kind, w, d }: { kind: string; w: number; d: number }): ReactNode {
  const top = -d / 2 + 1.6;
  const left = -w / 2 + 1.6;
  if (kind === "BEDROOM") {
    const bw = Math.min(w * 0.42, 21);
    const bl = Math.min(d * 0.46, 24);
    return (
      <>
        <rect x={f(-bw / 2)} y={f(top)} width={f(bw)} height={f(bl)} rx={1} />
        <path d={`M${f(-bw / 2)} ${f(top + bl * 0.38)}H${f(bw / 2)}`} />
        <rect x={f(-bw / 2 + 1.2)} y={f(top + 1.2)} width={f(bw / 2 - 1.8)} height={f(bl * 0.2)} rx={0.8} />
        <rect x={0.6} y={f(top + 1.2)} width={f(bw / 2 - 1.8)} height={f(bl * 0.2)} rx={0.8} />
        <rect x={f(-bw / 2 - 5)} y={f(top)} width={4} height={4} />
        <rect x={f(bw / 2 + 1)} y={f(top)} width={4} height={4} />
      </>
    );
  }
  if (kind === "RECEPTION") {
    const sw = Math.min(w * 0.5, 34);
    const sd = Math.min(d * 0.16, 7);
    return (
      <>
        <path
          d={`M${f(left)} ${f(top)}h${f(sw)}v${f(sd)}h${f(-sw + sd)}v${f(sw * 0.45)}h${f(-sd)}z M${f(left + sd * 0.3)} ${f(top + sd * 0.3)}h${f(sw - sd * 0.6)}`}
        />
        <rect x={f(left + sd * 2)} y={f(top + sd * 1.9)} width={f(sw * 0.4)} height={f(sw * 0.22)} rx={0.8} />
        {d > 44 ? (
          <>
            <circle cx={f(w * 0.2)} cy={f(d * 0.3)} r={5.2} />
            {[0, 60, 120, 180, 240, 300].map((a) => (
              <circle
                key={a}
                cx={f(w * 0.2 + 7.6 * Math.cos((a * Math.PI) / 180))}
                cy={f(d * 0.3 + 7.6 * Math.sin((a * Math.PI) / 180))}
                r={1.4}
              />
            ))}
          </>
        ) : null}
      </>
    );
  }
  if (kind === "KITCHEN") {
    const c = Math.min(d * 0.2, 5.6);
    return (
      <>
        <path
          d={`M${f(left)} ${f(top)}H${f(w / 2 - 1.6)}V${f(top + c)}H${f(left + c)}V${f(d / 2 - 1.6)}H${f(left)}z`}
        />
        <rect x={f(w / 2 - 13)} y={f(top + c * 0.2)} width={7.5} height={f(c * 0.6)} rx={0.8} />
        {[0, 1].map((i) => (
          <circle key={i} cx={f(left + c + 5 + i * 4)} cy={f(top + c / 2)} r={1.3} />
        ))}
      </>
    );
  }
  if (kind === "BATHROOM") {
    const t = Math.min(w * 0.34, 9);
    return (
      <>
        <rect x={f(left)} y={f(top)} width={f(t)} height={f(Math.min(d * 0.62, 15))} rx={1.4} />
        <circle cx={f(left + t / 2)} cy={f(top + 2.6)} r={0.7} />
        <path d={`M${f(w / 2 - 8.4)} ${f(top)}h5.6v1.8h-5.6z`} />
        <ellipse cx={f(w / 2 - 5.6)} cy={f(top + 4.2)} rx={2} ry={2.5} />
      </>
    );
  }
  if (kind === "OFFICE")
    return (
      <>
        <rect x={f(-w * 0.22)} y={f(top + 5)} width={f(w * 0.44)} height={5} rx={0.6} />
        <circle cx={0} cy={f(top + 2.4)} r={1.9} />
      </>
    );
  return null;
}

function Openings({ r, ink, wall }: { r: PlacedRoom; ink: PlanInk; wall: number }) {
  const on = (side: Side, at: number) => {
    if (side === "top") return { x: r.x + at, y: r.y, dx: 1, dy: 0, ix: 0, iy: 1 };
    if (side === "bottom") return { x: r.x + at, y: r.y + r.h, dx: 1, dy: 0, ix: 0, iy: -1 };
    if (side === "left") return { x: r.x, y: r.y + at, dx: 0, dy: 1, ix: 1, iy: 0 };
    return { x: r.x + r.w, y: r.y + at, dx: 0, dy: 1, ix: -1, iy: 0 };
  };
  const out: ReactNode[] = [];
  if (r.window) {
    const p = on(r.window.side, r.window.at);
    const s = r.window.size;
    const line = (k: number) => `M${f(p.x + p.ix * k)} ${f(p.y + p.iy * k)}l${f(p.dx * s)} ${f(p.dy * s)}`;
    out.push(
      <g key="w">
        <path d={line(0)} stroke={ink.ground} strokeWidth={wall + 0.3} />
        <path d={`${line(-wall / 2)}${line(0)}${line(wall / 2)}`} stroke={ink.line} strokeWidth={0.3} />
      </g>,
    );
  }
  if (r.door) {
    const p = on(r.door.side, r.door.at);
    const s = r.door.size;
    if (r.outside)
      out.push(
        <g key="d">
          <path d={`M${f(p.x)} ${f(p.y)}l${f(p.dx * s)} ${f(p.dy * s)}`} stroke={ink.ground} strokeWidth={wall + 0.3} />
          <path
            d={`M${f(p.x)} ${f(p.y - 0.5)}l${f(p.dx * s * 0.55)} ${f(p.dy * s * 0.55)}M${f(p.x + p.dx * s * 0.45)} ${f(p.y + 0.5)}l${f(p.dx * s * 0.55)} ${f(p.dy * s * 0.55)}`}
            stroke={ink.line}
            strokeWidth={0.45}
          />
        </g>,
      );
    else {
      // the leaf stands open into the room, its swing a quarter circle back to the frame
      const leaf = { x: p.x + p.ix * s, y: p.y + p.iy * s };
      const end = { x: p.x + p.dx * s, y: p.y + p.dy * s };
      const sweep = p.ix * p.dy - p.iy * p.dx > 0 ? 1 : 0;
      out.push(
        <g key="d">
          <path d={`M${f(p.x)} ${f(p.y)}L${f(end.x)} ${f(end.y)}`} stroke={ink.ground} strokeWidth={wall + 0.3} />
          <path d={`M${f(p.x)} ${f(p.y)}L${f(leaf.x)} ${f(leaf.y)}`} stroke={ink.line} strokeWidth={0.55} />
          <path
            d={`M${f(leaf.x)} ${f(leaf.y)}A${f(s)} ${f(s)} 0 0 ${sweep} ${f(end.x)} ${f(end.y)}`}
            stroke={ink.line}
            strokeWidth={0.25}
          />
        </g>,
      );
    }
  }
  return <>{out}</>;
}

interface Line {
  text: string;
  y: number;
  size: number;
  fill: string;
  weight?: number;
}
/** Text on a clear patch, as draughtsmen leave one: the lines under it stop at its edge. */
function Label({
  x,
  ground,
  gap,
  lines,
  inside,
}: {
  x: number;
  ground: string;
  /** Clear space at both ends of a line. */
  gap: number;
  lines: Line[];
  /** The patch stays in it: left, top, right, bottom. */
  inside?: [number, number, number, number];
}) {
  const [left, top, right, bottom] = inside ?? [-1e3, -1e3, 1e3, 1e3];
  return (
    <>
      {lines.map((l, i) => {
        const half = (textWidth(l.text) * l.size) / 2 + gap;
        const [x0, x1] = [Math.max(x - half, left), Math.min(x + half, right)];
        const [y0, y1] = [Math.max(l.y - l.size, top), Math.min(l.y + l.size * 0.44, bottom)];
        return <rect key={i} x={f(x0)} y={f(y0)} width={f(x1 - x0)} height={f(y1 - y0)} fill={ground} />;
      })}
      {lines.map((l, i) => (
        <text
          key={i}
          x={f(x)}
          y={f(l.y)}
          fontSize={f(l.size)}
          fontWeight={l.weight}
          textAnchor="middle"
          direction="rtl"
          fill={l.fill}
        >
          {l.text}
        </text>
      ))}
    </>
  );
}

/** A room's name over its area; their patch never reaches its walls. */
function RoomText({ r, ink, wall, area }: { r: PlacedRoom; ink: PlanInk; wall: number; area: string }) {
  const l = roomLabel(r);
  if (!l) return null;
  const step = l.size * 1.2;
  // the first line stands so that all of them are around the middle of the label
  const top = l.y - (l.names.length * step + (l.area ? l.size * 1.15 : 0)) / 2 + l.size * 0.92;
  const [w, h] = l.turned ? [r.h - wall, r.w - wall] : [r.w - wall, r.h - wall];
  const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
  // turned a quarter around the label's middle, the room's own middle is seen from there
  const [mx, my] = l.turned ? [l.x - (cy - l.y), l.y + (cx - l.x)] : [cx, cy];
  const lines: Line[] = l.names.map((text, i) => ({ text, y: top + i * step, size: l.size, fill: ink.text }));
  if (l.area)
    lines.push({
      text: area,
      y: top + (l.names.length - 1) * step + l.size * 1.28,
      size: l.size * 0.86,
      fill: ink.value,
      weight: 600,
    });
  return (
    <g transform={l.turned ? `rotate(-90 ${f(l.x)} ${f(l.y)})` : undefined}>
      <Label
        x={l.x}
        ground={ink.ground}
        gap={0.6}
        lines={lines}
        inside={[mx - w / 2, my - h / 2, mx + w / 2, my + h / 2]}
      />
    </g>
  );
}

/** Axis lines with their numbered bubbles, where the walls meet the edge. */
function Axes({ at, from, ink, vertical }: { at: number[]; from: number; ink: PlanInk; vertical?: boolean }) {
  return (
    <g>
      {at.map((a, i) => (
        <g key={i}>
          <path
            d={vertical ? `M${f(from)} ${f(a)}h7` : `M${f(a)} ${f(from)}v7`}
            stroke={ink.line}
            strokeWidth={0.2}
            strokeDasharray="2.4 .8 .5 .8"
          />
          <circle
            cx={f(vertical ? from - 3 : a)}
            cy={f(vertical ? a : from - 3)}
            r={3}
            stroke={ink.line}
            strokeWidth={0.28}
          />
          <text
            x={f(vertical ? from - 3 : a)}
            y={f((vertical ? a : from - 3) + 1.05)}
            fontSize={3}
            fill={ink.line}
            stroke="none"
            textAnchor="middle"
          >
            {vertical ? String.fromCharCode(65 + i) : i + 1}
          </text>
        </g>
      ))}
    </g>
  );
}

/** A dimension line with its ticks; the text stands on it. */
function Dimension({
  x,
  y,
  length,
  ink,
  children,
}: {
  x: number;
  y: number;
  length: number;
  ink: PlanInk;
  children?: string;
}) {
  return (
    <g>
      <path
        d={`M${f(x)} ${f(y)}h${f(length)}M${f(x)} ${f(y - 1.6)}v3.2M${f(x + length)} ${f(y - 1.6)}v3.2M${f(x - 0.9)} ${f(y + 0.9)}l1.8 -1.8M${f(x + length - 0.9)} ${f(y + 0.9)}l1.8 -1.8`}
        stroke={ink.line}
        strokeWidth={0.25}
      />
      {children ? (
        <Label
          x={x + length / 2}
          ground={ink.ground}
          gap={2}
          lines={[{ text: children, y: y + 1.3, size: 3.7, fill: ink.value }]}
        />
      ) : null}
    </g>
  );
}

const M = { top: 15, side: 15, bottom: 12 };

export function FloorPlan({
  rooms,
  width,
  height,
  ink = ON_INK,
  labels = true,
  caption,
  areaText,
}: {
  rooms: PlanRoom[];
  /** Outer size, mm. */
  width: number;
  height: number;
  ink?: PlanInk;
  /** Room names and areas on the drawing. */
  labels?: boolean;
  /** On the dimension line under it. */
  caption?: string;
  areaText: (area: number) => string;
}) {
  const box = { w: width - M.side * 2, h: height - M.top - M.bottom };
  // doors keep the scale of the house: about a tenth of its front
  const plan = planOf(rooms, box, Math.min(9, Math.max(5, box.w * 0.1)));
  const wall = 1.3;
  const uniq = (xs: number[]) =>
    [...new Set(xs.map((x) => Math.round(x * 10) / 10))]
      .sort((a, b) => a - b)
      .filter((x, i, all) => i === 0 || x - all[i - 1]! > 7);
  const inner = plan.filter((r) => !r.outside);
  const xs = uniq([0, box.w, ...inner.filter((r) => r.y < 0.05).map((r) => r.x)]);
  const bottom = Math.max(...inner.map((r) => r.y + r.h), 0);
  const ys = uniq([0, bottom, ...inner.filter((r) => r.x < 0.05).map((r) => r.y)]);
  return (
    <svg
      viewBox={`${-M.side} ${-M.top} ${width} ${height}`}
      style={{ width: `${width}mm`, height: `${height}mm`, display: "block", direction: "ltr" }}
      fill="none"
      fontFamily="Alexandria"
    >
      {/* furniture first: the walls and the doors are drawn over it */}
      <g stroke={ink.line} strokeWidth={0.28} opacity={0.62}>
        {plan.map((r, i) => {
          if (r.outside)
            return (
              <path
                key={i}
                d={Array.from(
                  { length: Math.floor(r.w / 3.2) },
                  (_, k) => `M${f(r.x + (k + 1) * 3.2)} ${f(r.y + 1.2)}v${f(r.h - 2.4)}`,
                ).join("")}
                strokeWidth={0.16}
              />
            );
          const back: Side = r.door ? FACING[r.door.side] : "top";
          const turned = back === "left" || back === "right";
          const [w, d] = turned ? [r.h, r.w] : [r.w, r.h];
          if (Math.min(w, d) < 17) return null;
          return (
            <g key={i} transform={`translate(${f(r.x + r.w / 2)} ${f(r.y + r.h / 2)}) rotate(${TURN[back]})`}>
              <Furniture kind={r.kind} w={w} d={d} />
            </g>
          );
        })}
      </g>
      <g stroke={ink.wall} strokeWidth={wall} strokeLinejoin="miter">
        {inner.map((r, i) => (
          <rect key={i} x={f(r.x)} y={f(r.y)} width={f(r.w)} height={f(r.h)} />
        ))}
      </g>
      <g stroke={ink.line} strokeWidth={0.4}>
        {plan
          .filter((r) => r.outside)
          .map((r, i) => (
            <path
              key={i}
              d={`M${f(r.x + 0.6)} ${f(r.y)}V${f(r.y + r.h)}H${f(r.x + r.w - 0.6)}V${f(r.y)}M${f(r.x + 1.8)} ${f(r.y)}V${f(r.y + r.h - 1.2)}H${f(r.x + r.w - 1.8)}V${f(r.y)}`}
            />
          ))}
      </g>
      {plan.map((r, i) => (
        <Openings key={i} r={r} ink={ink} wall={wall} />
      ))}
      {labels ? plan.map((r, i) => <RoomText key={i} r={r} ink={ink} wall={wall} area={areaText(r.area)} />) : null}
      <Axes at={xs} from={-8} ink={ink} />
      <Axes at={ys} from={-8} ink={ink} vertical />
      <Dimension x={0} y={box.h + 6.5} length={box.w} ink={ink}>
        {caption}
      </Dimension>
    </svg>
  );
}
