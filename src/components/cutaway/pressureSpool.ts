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
  const x1 = cx + 36;
  const top = cy - 22;
  const bot = cy + 22;
  // Normally open: inlet groove left of the outlet's; normally closed: the other way round.
  const inX = normallyOpen ? cx - 8 : cx + 8;
  const outX = normallyOpen ? cx + 8 : cx - 8;
  const pipes: Array<{ port: string; t: ReturnType<typeof tube> }> = [];
  const pipeTo = (p: { port: string; x: number; y: number }, edgeY: number): void => {
    if (p.y === edgeY) return;
    pipes.push({ port: p.port, t: tube(g, p.x, p.y, p.x, edgeY) });
  };
  const inBelow = spec.inlet.y > cy;
  pipeTo(spec.inlet, inBelow ? bot : top);
  pipeTo(spec.outlet, inBelow ? top : bot);
  rect(g, x0, top, x1 - x0, bot - top, METAL, metal);
  // Drillings: inlet and outlet to their grooves.
  const drills: Passage[] = [];
  const toGroove = (p: { port: string; x: number }, gx: number, below: boolean): void => {
    const edge = below ? bot : top;
    const turn = below ? cy + 15 : cy - 15;
    drills.push(
      passage(g, p.port, [
        [p.x, edge],
        [p.x, turn],
        [gx, turn],
        [gx, below ? cy + BORE + 3 : cy - BORE - 3],
      ]),
    );
  };
  toGroove(spec.inlet, inX, inBelow);
  toGroove(spec.outlet, outX, !inBelow);
  // The pilot chamber's supply, and the spring chamber's drain.
  const pilotX = x0 + 6;
  if (spec.pilot === 'outlet' || spec.pilot === 'inlet') {
    const src = spec.pilot === 'outlet' ? spec.outlet : spec.inlet;
    const gx = spec.pilot === 'outlet' ? outX : inX;
    const below = spec.pilot === 'outlet' ? !inBelow : inBelow;
    const y = below ? cy + 19 : cy - 19;
    drills.push(
      passage(
        g,
        src.port,
        [
          [gx, below ? cy + 15 : cy - 15],
          [gx, y],
          [pilotX, y],
          [pilotX, below ? cy + BORE : cy - BORE],
        ],
        3,
      ),
    );
  } else {
    const p = spec.pilot;
    drills.push(
      passage(
        g,
        p.port,
        [
          [p.x, p.y],
          [pilotX - 3, p.y],
          [pilotX - 3, cy],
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
          [x1 - 6, p.y],
          [x1 - 6, cy + BORE],
        ],
        3,
      ),
    );
  }
  // The bore, the grooves round it.
  rect(g, x0 + 3, cy - BORE, x1 - x0 - 6, 2 * BORE, OIL_IDLE, metal);
  const grooveIn = rect(g, inX - 4, cy - BORE - 4, 8, 2 * BORE + 8, OIL_IDLE, metal);
  const grooveOut = rect(g, outX - 4, cy - BORE - 4, 8, 2 * BORE + 8, OIL_IDLE, metal);
  // The oil in the bore: pilot chamber, the space round the neck, the spring chamber.
  const pilotOil = rect(g, x0 + 3, cy - BORE + 0.5, 0, 2 * BORE - 1, OIL_IDLE);
  const neckOil = rect(g, 0, cy - BORE + 0.5, 0, 2 * BORE - 1, OIL_IDLE);
  const springOil = rect(g, 0, cy - BORE + 0.5, 0, 2 * BORE - 1, OIL_IDLE);
  const spring = createSvgEl('polyline', {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': 1.2,
  }) as SVGPolylineElement;
  g.appendChild(spring);
  // The spool: pilot land, core, metering land (also the spring's seat when normally closed),
  // and a normally open spool's end land against the spring.
  const pilotLand = rect(g, 0, cy - BORE, 5, 2 * BORE, METAL_DARK, metal);
  const core = rect(g, 0, cy - 2, 0, 4, CHROME, metal);
  const land = rect(g, 0, cy - BORE, 10, 2 * BORE, METAL_DARK, metal);
  const endLand = normallyOpen ? rect(g, 0, cy - BORE, 4, 2 * BORE, METAL_DARK, metal) : null;
  // The adjusting screw's cap on the right.
  rect(g, x1, cy - 5, 5, 10, METAL_DARK, metal);

  let shift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const open = ctx ? Math.max(0, Math.min(1, spec.opening(ctx))) : 0;
      const target = normallyOpen ? (ctx ? (1 - open) * TRAVEL : 0) : open * TRAVEL;
      shift = ctx ? ease(shift, target, dt, 80) : target;
      const s = shift;
      // Land positions (left edges): the metering land just clear of the inlet groove (normally
      // open) or over it (normally closed) at rest.
      const landL = (normallyOpen ? inX - 4 - 11 : inX - 5) + s;
      // Normally open, the metering land's own left face is the pilot's; normally closed, a
      // pilot land of its own at the spool's left end.
      const pilotL = normallyOpen ? landL : cx - 26 + s;
      placeRect(pilotLand, pilotL, normallyOpen ? 0 : 5);
      placeRect(land, landL, 10);
      const coreR = normallyOpen ? cx + 14 + s : landL;
      placeRect(core, pilotL, coreR - pilotL);
      if (endLand) placeRect(endLand, coreR, 4);
      const springFrom = normallyOpen ? coreR + 4 : landL + 10;
      setAttrIfChanged(spring, 'points', springZigzag(springFrom, x1 - 3, cy, BORE - 2));
      placeRect(pilotOil, x0 + 3, pilotL - x0 - 3);
      const neckL = normallyOpen ? landL + 10 : pilotL + 5;
      const neckR = normallyOpen ? coreR : landL;
      placeRect(neckOil, neckL, neckR - neckL);
      placeRect(springOil, springFrom, x1 - 3 - springFrom);
      const inC = oilAt(ctx, spec.inlet.port);
      const outC = oilAt(ctx, spec.outlet.port);
      for (const p of pipes) p.t.set(oilAt(ctx, p.port));
      for (const d of drills) d.set(oilAt(ctx, d.port));
      fill(grooveIn, inC);
      fill(grooveOut, outC);
      fill(neckOil, open > 0.02 && ctx ? inC : outC);
      fill(
        pilotOil,
        oilAt(
          ctx,
          typeof spec.pilot === 'string'
            ? spec.pilot === 'outlet'
              ? spec.outlet.port
              : spec.inlet.port
            : spec.pilot.port,
        ),
      );
      fill(springOil, spec.springPort ? oilAt(ctx, spec.springPort.port) : OIL_IDLE);
    },
  };
}
