/**
 * Small valves in section (cutaway view, app/componentView.ts), each in its symbol's own box:
 *
 * - check valve: a ball on its seat under a light spring, lifted off it by the flow;
 * - throttle (needle valve): a needle screwed across the passage as far as the setting closes it;
 * - relief valve: a cone poppet held on its seat by the set spring (its adjusting screw in as far
 *   as the setting needs), pushed open by the inlet pressure once it's above the setting.
 *
 * The oil on each side is coloured by that port's pressure (sim/pressureScale.ts).
 */
import type { SimStepContext } from '../../core/types';
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { FLOW_THRESHOLD, PRESSURE_THRESHOLD } from '../../sim/pressureScale';
import type { CutawayPart } from './attach';
import {
  CHROME,
  EDGE,
  METAL,
  METAL_DARK,
  OIL_IDLE,
  ease,
  fill,
  oilColor,
  rect,
  springZigzag,
  springZigzagY,
  tube,
} from './style';

const metal = { stroke: EDGE, 'stroke-width': 1 };

/** The oil at a port after a step (pale at rest). */
function oilAt(ctx: SimStepContext | null, port: string): string {
  if (!ctx) return OIL_IDLE;
  const p = ctx.pressureAt(port);
  return oilColor(p, p <= PRESSURE_THRESHOLD && Math.abs(ctx.flowAt(port)) >= FLOW_THRESHOLD);
}

function polygon(parent: SVGElement, points: string, color: string): SVGPolygonElement {
  const el = createSvgEl('polygon', { points, fill: color, ...metal }) as SVGPolygonElement;
  parent.appendChild(el);
  return el;
}

/** How far a valve opens on a flow `q` (L/min): 0 shut, towards 1 the more it passes. */
function openingFor(q: number): number {
  return q > FLOW_THRESHOLD ? Math.min(1, 0.35 + q / 25) : 0;
}

/** Check valve, 40 × 80: IN at the bottom (20, 70), OUT at the top (20, 10). */
export function drawCheckCutaway(): CutawayPart {
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const pipeIn = tube(g, 20, 70, 20, 60);
  const pipeOut = tube(g, 20, 10, 20, 20);
  rect(g, 4, 18, 32, 44, METAL, metal);
  // Inlet bore up to the seat; the chamber above it, the outlet out of its top.
  const inBore = rect(g, 17, 46, 6, 16, OIL_IDLE);
  const chamber = rect(g, 9, 24, 22, 22, OIL_IDLE, metal);
  const outBore = rect(g, 17, 18, 6, 7, OIL_IDLE);
  // The seat's chamfer.
  polygon(g, '9,46 17,46 17,42', METAL);
  polygon(g, '31,46 23,46 23,42', METAL);
  const spring = createSvgEl('polyline', {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': 1.2,
  }) as SVGPolylineElement;
  g.appendChild(spring);
  // The spring's retainer under the outlet (oil passes round it).
  rect(g, 12, 25, 16, 2, METAL_DARK, metal);
  const ball = createSvgEl('circle', { cx: 20, r: 5.5, fill: CHROME, ...metal });
  g.appendChild(ball);
  let lift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const target = ctx ? openingFor(ctx.elementValue(0)) : 0;
      lift = ctx ? ease(lift, target, dt, 12) : 0;
      const cy = 40.5 - lift * 7;
      setAttrIfChanged(ball, 'cy', cy.toFixed(2));
      setAttrIfChanged(spring, 'points', springZigzagY(cy - 5.5, 27, 20, 4));
      const a = oilAt(ctx, 'IN');
      const b = oilAt(ctx, 'OUT');
      pipeIn.set(a);
      fill(inBore, a);
      pipeOut.set(b);
      fill(outBore, b);
      fill(chamber, lift > 0.05 ? a : b);
    },
  };
}

/** Throttle (needle valve), 40 × 80: IN at the bottom, OUT at the top; `opening` 0..1. */
export function drawThrottleCutaway(opening: () => number): CutawayPart {
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const pipeIn = tube(g, 20, 70, 20, 60);
  const pipeOut = tube(g, 20, 10, 20, 20);
  rect(g, 4, 18, 32, 44, METAL, metal);
  // The passage, in two halves either side of the needle's seat.
  const lower = rect(g, 16, 41, 8, 21, OIL_IDLE);
  const upper = rect(g, 16, 18, 8, 21, OIL_IDLE);
  // The needle, its thread in the body and its knob outside.
  const needle = createSvgEl('g') as SVGGElement;
  needle.append(
    createSvgEl('polygon', { points: '0,40 8,36 8,44', fill: CHROME, ...metal }),
    createSvgEl('rect', { x: 8, y: 36, width: 16, height: 8, fill: CHROME, ...metal }),
    createSvgEl('rect', { x: 24, y: 33, width: 6, height: 14, fill: METAL_DARK, ...metal }),
  );
  g.appendChild(needle);
  return {
    el: g,
    update(_dt, ctx) {
      // Screwed in to the far wall (16) when shut; out past the passage (24) wide open.
      const tip = 16 + 10 * Math.max(0, Math.min(1, opening()));
      setAttrIfChanged(needle, 'transform', `translate(${tip.toFixed(2)} 0)`);
      const a = oilAt(ctx, 'IN');
      const b = oilAt(ctx, 'OUT');
      pipeIn.set(a);
      fill(lower, a);
      pipeOut.set(b);
      fill(upper, b);
    },
  };
}

/** Relief valve, 80 × 100: P at the top (40, 10), T at the bottom (40, 90); `setting` bar. */
export function drawReliefCutaway(setting: () => number): CutawayPart {
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const pipeP = tube(g, 40, 10, 40, 22);
  const pipeT = tube(g, 40, 90, 40, 78);
  rect(g, 14, 22, 52, 56, METAL, metal);
  // P: down the middle, then right to the seat. T: the spring chamber, drained out of its bottom.
  const pBore = createSvgEl('path', {
    d: 'M 40 22 V 50 H 44',
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 6,
  });
  const tChamber = rect(g, 44, 41, 20, 18, OIL_IDLE, metal);
  const tBore = createSvgEl('path', {
    d: 'M 50 58 V 70 H 40 V 78',
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 6,
  });
  g.append(pBore, tBore);
  // The seat's lip.
  rect(g, 43, 41, 3, 6, METAL, metal);
  rect(g, 43, 53, 3, 6, METAL, metal);
  // The adjusting screw's cap, beyond the body on the right; its screw and lock nut.
  rect(g, 64, 44, 10, 12, METAL_DARK, metal);
  const screw = rect(g, 0, 47, 0, 6, CHROME, metal);
  const spring = createSvgEl('polyline', {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': 1.2,
  }) as SVGPolylineElement;
  g.appendChild(spring);
  const poppet = createSvgEl('g') as SVGGElement;
  poppet.append(
    createSvgEl('polygon', { points: '0,50 6,44 6,56', fill: CHROME, ...metal }),
    createSvgEl('rect', { x: 6, y: 45, width: 3, height: 10, fill: METAL_DARK, ...metal }),
  );
  g.appendChild(poppet);
  let lift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const target = ctx ? openingFor(ctx.elementValue(0)) : 0;
      lift = ctx ? ease(lift, target, dt, 12) : 0;
      const px = 44 + lift * 4;
      setAttrIfChanged(poppet, 'transform', `translate(${px.toFixed(2)} 0)`);
      // The screw in further for a higher setting (0..400 bar), the spring between it and the
      // poppet.
      const end = 62 - 8 * Math.max(0, Math.min(1, setting() / 400));
      screw.setAttribute('x', end.toFixed(2));
      screw.setAttribute('width', (78 - end).toFixed(2));
      setAttrIfChanged(spring, 'points', springZigzag(px + 9, end, 50, 5));
      const a = oilAt(ctx, 'P');
      const b = oilAt(ctx, 'T');
      pipeP.set(a);
      setAttrIfChanged(pBore, 'stroke', a);
      pipeT.set(b);
      setAttrIfChanged(tBore, 'stroke', b);
      fill(tChamber, b);
    },
  };
}

/** One-way flow control, 80 × 80: IN at the top (20, 10), OUT at the bottom (20, 70). The
 * throttled path down the middle past a needle (`opening` 0..1, screwed in from the left), and
 * beside it the bypass with a ball check lifted by free flow OUT → IN. */
export function drawOneWayFcCutaway(opening: () => number): CutawayPart {
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const pipeIn = tube(g, 20, 10, 20, 18);
  const pipeOut = tube(g, 20, 70, 20, 62);
  rect(g, 6, 16, 58, 48, METAL, metal);
  // The throttled passage either side of the needle, the bypass round to the check and on.
  const upper = rect(g, 16, 16, 8, 23, OIL_IDLE);
  const lower = rect(g, 16, 41, 8, 23, OIL_IDLE);
  const bypassIn = createSvgEl('path', {
    d: 'M 20 22 H 50 V 30',
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 6,
  });
  const bypassOut = createSvgEl('path', {
    d: 'M 20 58 H 50 V 46',
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 6,
  });
  g.append(bypassIn, bypassOut);
  const chamber = rect(g, 42, 28, 16, 16, OIL_IDLE, metal);
  // The check's seat at the chamber's bottom, its ball, spring and retainer.
  polygon(g, '42,44 47,44 47,40', METAL);
  polygon(g, '58,44 53,44 53,40', METAL);
  const spring = createSvgEl('polyline', {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': 1.2,
  }) as SVGPolylineElement;
  g.appendChild(spring);
  rect(g, 44, 29, 12, 2, METAL_DARK, metal);
  const ball = createSvgEl('circle', { cx: 50, r: 4.5, fill: CHROME, ...metal });
  g.appendChild(ball);
  const needle = createSvgEl('g') as SVGGElement;
  needle.append(
    createSvgEl('polygon', { points: '0,40 -8,36 -8,44', fill: CHROME, ...metal }),
    createSvgEl('rect', { x: -24, y: 36, width: 16, height: 8, fill: CHROME, ...metal }),
    createSvgEl('rect', { x: -30, y: 33, width: 6, height: 14, fill: METAL_DARK, ...metal }),
  );
  g.appendChild(needle);
  let lift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const tip = 24 - 10 * Math.max(0, Math.min(1, opening()));
      setAttrIfChanged(needle, 'transform', `translate(${tip.toFixed(2)} 0)`);
      const target = ctx ? openingFor(ctx.elementValue(1)) : 0;
      lift = ctx ? ease(lift, target, dt, 12) : 0;
      const cy = 39.5 - lift * 5;
      setAttrIfChanged(ball, 'cy', cy.toFixed(2));
      setAttrIfChanged(spring, 'points', springZigzagY(cy - 4.5, 31, 50, 3));
      const a = oilAt(ctx, 'IN');
      const b = oilAt(ctx, 'OUT');
      pipeIn.set(a);
      fill(upper, a);
      setAttrIfChanged(bypassIn, 'stroke', a);
      pipeOut.set(b);
      fill(lower, b);
      setAttrIfChanged(bypassOut, 'stroke', b);
      fill(chamber, lift > 0.05 ? b : a);
    },
  };
}
