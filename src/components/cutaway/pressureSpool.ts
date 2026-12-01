/**
 * A pressure-operated spool valve in section (cutaway view, app/componentView.ts) - the
 * pressure-reducing, sequence and counterbalance valves and the pressure compensators: a spool
 * in a bore across the body, pushed one way by the oil in its pilot chamber (left) and held the
 * other by its spring (right), whose metering land opens or closes the inlet's groove to the
 * outlet's as it moves.
 *
 * Normally open (reducing valve, 2-way compensator): at rest the land sits clear of the inlet
 * groove; the pilot pushes it over it. Normally closed (sequence, counterbalance, 3-way
 * compensator): at rest the land covers the inlet groove; the pilot pushes it clear.
 *
 * Laid out around the port's x (`cx`) and the bore's y (`cy`): the inlet comes in from below,
 * the outlet goes out above (or the other way round: `inBelow` false).
 */
import type { SimStepContext } from '../../core/types';
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import type { CutawayPart } from './attach';
import {
  CHROME,
  EDGE,
  METAL,
  METAL_DARK,
  OIL_IDLE,
  ease,
  fill,
  placeRect,
  rect,
  springZigzag,
  tube,
} from './style';
import { oilAt, passage, type Passage } from './parts';

export interface PressureSpoolSpec {
  cx: number;
  cy: number;
  /** The inlet and outlet ports (their x, y). */
  inlet: { port: string; x: number; y: number };
  outlet: { port: string; x: number; y: number };
  normallyOpen: boolean;
  /** Where the pilot chamber's oil comes from: an internal drilling from the outlet or the
   * inlet, or a pipe from another port (its x, y). */
  pilot: 'outlet' | 'inlet' | { port: string; x: number; y: number };
  /** The spring chamber's oil: drained to a port (its x, y), or sealed. */
  springPort?: { port: string; x: number; y: number };
  /** The spring port's line crosses the others: drawn faint and dashed, behind the section. */
  springBehind?: boolean;
  /** How far open, 0..1, after a step. */
  opening(ctx: SimStepContext): number;
}

const TRAVEL = 10;
const BORE = 6;

export function drawPressureSpool(spec: PressureSpoolSpec): CutawayPart {
  const { cx, cy, normallyOpen } = spec;
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const metal = { stroke: EDGE, 'stroke-width': 1 };
  const x0 = cx - 36;
  const x1 = cx + 40;
  const top = cy - 22;
  const bot = cy + 22;
  const inBelow = spec.inlet.y > cy;
  // The inlet's groove straight in line with its port; the outlet's beside it - to the right of
  // a normally open valve's (the land closes the inlet moving right), to the left of a normally
  // closed one's (the land uncovers the inlet moving right).
  const inX = cx;
  const outX = normallyOpen ? cx + 13 : cx - 14;
  const pipes: Array<{ port: string; t: ReturnType<typeof tube> }> = [];
  const pipeTo = (p: { port: string; x: number; y: number }, edgeY: number): void => {
    if (p.y !== edgeY) pipes.push({ port: p.port, t: tube(g, p.x, p.y, p.x, edgeY) });
  };
  pipeTo(spec.inlet, inBelow ? bot : top);
  pipeTo(spec.outlet, inBelow ? top : bot);
  rect(g, x0, top, x1 - x0, bot - top, METAL, metal);
  // The adjusting screw's cap on the right.
  rect(g, x1, cy - 5, 5, 10, METAL_DARK, metal);

  const drills: Passage[] = [];
  const grooveEdge = (below: boolean): number => (below ? cy + BORE + 3 : cy - BORE - 3);
  // Inlet: straight in. Outlet: in, across, and down (or up) into its groove.
  const inEdge = inBelow ? bot : top;
  drills.push(
    passage(g, spec.inlet.port, [
      [spec.inlet.x, inEdge],
      [inX, grooveEdge(inBelow)],
    ]),
  );
  const outBelow = !inBelow;
  const outEdge = outBelow ? bot : top;
  const outTurn = outBelow ? cy + 15 : cy - 15;
  drills.push(
    passage(g, spec.outlet.port, [
      [spec.outlet.x, outEdge],
      [spec.outlet.x, outTurn],
      [outX, outTurn],
      [outX, grooveEdge(outBelow)],
    ]),
  );
  // The pilot: a drilling from the inlet's or outlet's passage along the body to the pilot
  // chamber at the left end - or a line in from a pilot port.
  const pilotX = x0 + 5;
  let pilotPort: string;
  if (spec.pilot === 'outlet' || spec.pilot === 'inlet') {
    const src = spec.pilot === 'outlet' ? spec.outlet : spec.inlet;
    const below = spec.pilot === 'outlet' ? outBelow : inBelow;
    const y = below ? cy + 18 : cy - 18;
    pilotPort = src.port;
    drills.push(
      passage(
        g,
        src.port,
        [
          [src.x, y],
          [pilotX, y],
          [pilotX, below ? cy + BORE : cy - BORE],
        ],
        3,
      ),
    );
  } else {
    const p = spec.pilot;
    pilotPort = p.port;
    drills.push(
      passage(
        g,
        p.port,
        [
          [p.x, p.y],
          [Math.max(p.x, x0 + 2), p.y],
          [pilotX, cy],
        ],
        3,
      ),
    );
  }
  if (spec.springPort) {
    const p = spec.springPort;
    drills.push(
      passage(
        g,
        p.port,
        [
          [p.x, p.y],
          [x1 - 5, p.y],
          [x1 - 5, cy + BORE],
        ],
        3,
        spec.springBehind,
      ),
    );
  }
  // The bore, the two grooves round it.
  rect(g, x0 + 2, cy - BORE, x1 - x0 - 4, 2 * BORE, OIL_IDLE, metal);
  const grooveIn = rect(g, inX - 5, cy - BORE - 4, 10, 2 * BORE + 8, OIL_IDLE, metal);
  const grooveOut = rect(g, outX - 4, cy - BORE - 4, 8, 2 * BORE + 8, OIL_IDLE, metal);
  // The oil in the bore: pilot chamber, the space round the neck, the spring chamber.
  const pilotOil = rect(g, x0 + 2, cy - BORE + 0.5, 0, 2 * BORE - 1, OIL_IDLE);
  const neckOil = rect(g, 0, cy - BORE + 0.5, 0, 2 * BORE - 1, OIL_IDLE);
  const springOil = rect(g, 0, cy - BORE + 0.5, 0, 2 * BORE - 1, OIL_IDLE);
  const spring = createSvgEl('polyline', {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': 1.3,
  }) as SVGPolylineElement;
  g.appendChild(spring);
  // The spool, bright steel: a pilot land at its left end (normally closed), its core, the
  // metering land, and (normally open) an end land the spring pushes on.
  const steel = { fill: CHROME, ...metal };
  const pilotLand = createSvgEl('rect', { y: cy - BORE, height: 2 * BORE, ...steel });
  const core = createSvgEl('rect', { y: cy - 2, height: 4, ...steel });
  const land = createSvgEl('rect', { y: cy - BORE, width: 10, height: 2 * BORE, ...steel });
  const endLand = normallyOpen
    ? createSvgEl('rect', { y: cy - BORE, width: 4, height: 2 * BORE, ...steel })
    : null;
  g.append(core, pilotLand, land);
  if (endLand) g.appendChild(endLand);

  let shift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const open = ctx ? Math.max(0, Math.min(1, spec.opening(ctx))) : 0;
      const target = normallyOpen ? (ctx ? (1 - open) * TRAVEL : 0) : open * TRAVEL;
      shift = ctx ? ease(shift, target, dt, 80) : target;
      const s = shift;
      // The metering land: clear of the inlet groove at rest (normally open, it closes moving
      // right) or over it (normally closed, it opens moving right).
      const landL = (normallyOpen ? inX - 15 : inX - 5) + s;
      // Normally open, the metering land's own left face is the pilot's; normally closed, a
      // pilot land of its own at the spool's left end.
      const pilotL = normallyOpen ? landL : cx - 30 + s;
      placeRect(pilotLand as SVGRectElement, pilotL, normallyOpen ? 0 : 5);
      placeRect(land as SVGRectElement, landL, 10);
      const coreR = normallyOpen ? cx + 19 + s : landL;
      placeRect(core as SVGRectElement, pilotL, coreR - pilotL);
      if (endLand) placeRect(endLand as SVGRectElement, coreR, 4);
      const springFrom = normallyOpen ? coreR + 4 : landL + 10;
      setAttrIfChanged(spring, 'points', springZigzag(springFrom, x1 - 2, cy, BORE - 2));
      placeRect(pilotOil, x0 + 2, pilotL - x0 - 2);
      const neckL = normallyOpen ? landL + 10 : pilotL + 5;
      const neckR = normallyOpen ? coreR : landL;
      placeRect(neckOil, neckL, neckR - neckL);
      placeRect(springOil, springFrom, x1 - 2 - springFrom);
      const inC = oilAt(ctx, spec.inlet.port);
      const outC = oilAt(ctx, spec.outlet.port);
      for (const p of pipes) p.t.set(oilAt(ctx, p.port));
      for (const d of drills) d.set(oilAt(ctx, d.port));
      fill(grooveIn, inC);
      fill(grooveOut, outC);
      fill(neckOil, open > 0.02 && ctx ? inC : outC);
      fill(pilotOil, oilAt(ctx, pilotPort));
      fill(springOil, spec.springPort ? oilAt(ctx, spec.springPort.port) : OIL_IDLE);
    },
  };
}
