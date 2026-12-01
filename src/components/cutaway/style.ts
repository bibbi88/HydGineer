/**
 * The cutaway view's look (app/componentView.ts): the parts in section, as in a textbook
 * drawing - metal in greys, the rod chrome, seals black, and the oil in each chamber coloured as
 * the lines are: red by its pressure (the same scale, sim/pressureScale.ts), blue while it
 * flows back to tank, pale where it stands unpressurised.
 */
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { PRESSURE_THRESHOLD, pressureColor } from '../../sim/pressureScale';

export const METAL = '#a3abb6';
export const METAL_DARK = '#6b7480';
export const EDGE = '#374151';
export const CHROME = '#dde3ea';
export const SEAL = '#1f2937';
/** Oil standing at (about) tank pressure. */
export const OIL_IDLE = '#e3edf8';
/** Oil on its way back to tank (the return lines' blue). */
export const OIL_RETURN = '#7fb0e0';

/** The oil's colour at `bar` (gauge): red by pressure, else blue if it's flowing back to tank
 * (`returning`), else pale. */
export function oilColor(bar: number, returning = false): string {
  if (bar > PRESSURE_THRESHOLD) return pressureColor(bar);
  return returning ? OIL_RETURN : OIL_IDLE;
}

export function rect(
  parent: SVGElement,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  extra: Record<string, string | number> = {},
): SVGRectElement {
  const r = createSvgEl('rect', {
    x,
    y,
    width: Math.max(0, width),
    height: Math.max(0, height),
    fill,
    ...extra,
  });
  parent.appendChild(r);
  return r;
}

/** Moves/resizes `r` along x (only what changed - these run every frame). */
export function placeRect(r: SVGRectElement, x: number, width: number): void {
  setAttrIfChanged(r, 'x', x.toFixed(2));
  setAttrIfChanged(r, 'width', Math.max(0, width).toFixed(2));
}

/** Moves/resizes `r` along y. */
export function placeRectY(r: SVGRectElement, y: number, height: number): void {
  setAttrIfChanged(r, 'y', y.toFixed(2));
  setAttrIfChanged(r, 'height', Math.max(0, height).toFixed(2));
}

export function fill(el: SVGElement, color: string): void {
  setAttrIfChanged(el, 'fill', color);
}

/** Shows `show` and hides `hide` - the symbol's own artwork or the cutaway's. Inline styles, so
 * an export or the video recorder (which copy the drawing) show the same as the screen. */
export function showView(show: Element[], hide: Element[]): void {
  for (const el of show) (el as SVGElement).style.display = '';
  for (const el of hide) (el as SVGElement).style.display = 'none';
}

export interface Tube {
  el: SVGGElement;
  set(color: string): void;
  move(x1: number, y1: number, x2: number, y2: number): void;
}

/** A short length of pipe inside a cutaway - from a port into the part's body: a dark wall round
 * a core coloured by the oil in it. */
export function tube(parent: SVGElement, x1: number, y1: number, x2: number, y2: number): Tube {
  const g = createSvgEl('g');
  const attrs = (w: number, color: string): Record<string, string | number> => ({
    x1,
    y1,
    x2,
    y2,
    stroke: color,
    'stroke-width': w,
    'stroke-linecap': 'butt',
  });
  const wall = createSvgEl('line', attrs(7, EDGE));
  const core = createSvgEl('line', attrs(4.5, OIL_IDLE));
  g.append(wall, core);
  parent.appendChild(g);
  return {
    el: g,
    set(color) {
      setAttrIfChanged(core, 'stroke', color);
    },
    move(a, b, c, d) {
      for (const l of [wall, core]) {
        setAttrIfChanged(l, 'x1', String(a));
        setAttrIfChanged(l, 'y1', String(b));
        setAttrIfChanged(l, 'x2', String(c));
        setAttrIfChanged(l, 'y2', String(d));
      }
    },
  };
}

/** A coil spring's zigzag between x0 and x1 around the centre line `cy`, reaching `amp` either
 * side. Squeezed short it keeps only the coils that stay apart. */
export function springZigzag(x0: number, x1: number, cy: number, amp: number): string {
  const n = Math.max(4, Math.min(12, 2 * Math.floor(Math.abs(x1 - x0) / 8)));
  const pts: string[] = [];
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n;
    const y = k === 0 || k === n ? cy : cy + (k % 2 ? -1 : 1) * amp;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

/** The same along y (a spring standing up, as in a relief valve). */
export function springZigzagY(y0: number, y1: number, cx: number, amp: number): string {
  const n = Math.max(4, Math.min(12, 2 * Math.floor(Math.abs(y1 - y0) / 5)));
  const pts: string[] = [];
  for (let k = 0; k <= n; k++) {
    const y = y0 + ((y1 - y0) * k) / n;
    const x = k === 0 || k === n ? cx : cx + (k % 2 ? -1 : 1) * amp;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

/** Eases `from` toward `to` at `perSecond` (a full 0..1 travel in 1/perSecond s). */
export function ease(from: number, to: number, dt: number, perSecond: number): number {
  if (dt <= 0) return to;
  const d = to - from;
  return from + Math.sign(d) * Math.min(Math.abs(d), dt * perSecond);
}
