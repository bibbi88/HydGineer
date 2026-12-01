/**
 * Small pieces the cutaways share: the oil at a port after a step, and drilled passages.
 */
import type { SimStepContext } from '../../core/types';
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { FLOW_THRESHOLD, PRESSURE_THRESHOLD } from '../../sim/pressureScale';
import { EDGE, OIL_IDLE, oilColor } from './style';

/** The oil at a port after a step: red by its pressure, blue while flowing at tank pressure,
 * pale at rest (`ctx` null). */
export function oilAt(ctx: SimStepContext | null, port: string): string {
  if (!ctx) return OIL_IDLE;
  const p = ctx.pressureAt(port);
  return oilColor(p, p <= PRESSURE_THRESHOLD && Math.abs(ctx.flowAt(port)) >= FLOW_THRESHOLD);
}

export interface Passage {
  port: string;
  el: SVGGElement;
  set(color: string): void;
}

/** A drilled passage through the body along `pts`, `w` wide, holding `port`'s oil. */
export function passage(
  g: SVGElement,
  port: string,
  pts: Array<[number, number]>,
  w = 5,
  behind = false,
): Passage {
  const points = pts.map(([x, y]) => `${x},${y}`).join(' ');
  const attrs = (sw: number, stroke: string): Record<string, string | number> => ({
    points,
    fill: 'none',
    stroke,
    'stroke-width': sw,
    'stroke-linejoin': 'miter',
    'stroke-linecap': 'butt',
  });
  const el = createSvgEl('g') as SVGGElement;
  const wall = createSvgEl('polyline', attrs(w + 2, EDGE));
  const core = createSvgEl('polyline', attrs(w, OIL_IDLE));
  el.append(wall, core);
  // In another plane than the section, crossing what's in it: faint and dashed, behind it.
  if (behind) {
    wall.setAttribute('stroke-dasharray', '3 2');
    el.setAttribute('opacity', '0.6');
  }
  g.appendChild(el);
  return {
    port,
    el,
    set(color) {
      setAttrIfChanged(core, 'stroke', color);
    },
  };
}
