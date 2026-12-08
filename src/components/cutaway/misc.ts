/**
 * The rest of the hydraulic components in section (cutaway view, app/componentView.ts), each in
 * its symbol's own box, the oil coloured by its pressure:
 *
 * tank, pressure gauge (Bourdon tube and needle), flow meter (a turbine turning with the flow),
 * pressure switch (piston against its spring, pressing a microswitch), piston accumulator (the
 * piston riding on the oil, gas above it), filter (element and bypass check), shuttle valve (the
 * ball pushed onto the lower pressure's seat), pilot-operated check (poppet, and the pilot
 * piston that pushes it open), cross-port relief valves (two poppets).
 */
import type { SimStepContext } from '../../core/types';
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { FLOW_THRESHOLD } from '../../sim/pressureScale';
import type { CutawayPart } from './attach';
import { oilAt, passage } from './parts';
import {
  CHROME,
  EDGE,
  METAL,
  METAL_DARK,
  OIL_IDLE,
  ease,
  fill,
  placeRect,
  placeRectY,
  rect,
  springZigzag,
  springZigzagY,
  tube,
} from './style';

const metal = { stroke: EDGE, 'stroke-width': 1 };

function cutGroup(): SVGGElement {
  return createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
}

function circle(
  g: SVGElement,
  cx: number,
  cy: number,
  r: number,
  fillColor: string,
  extra: Record<string, string | number> = metal,
): SVGCircleElement {
  const c = createSvgEl('circle', { cx, cy, r, fill: fillColor, ...extra }) as SVGCircleElement;
  g.appendChild(c);
  return c;
}

function polyline(g: SVGElement, width = 1.2): SVGPolylineElement {
  const p = createSvgEl('polyline', {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': width,
    'stroke-linejoin': 'round',
  }) as SVGPolylineElement;
  g.appendChild(p);
  return p;
}

/** How far a valve opens on a flow `q` (L/min). */
function openingFor(q: number): number {
  return q > FLOW_THRESHOLD ? Math.min(1, 0.35 + q / 25) : 0;
}

/** Tank, 40 × 40: T at (20, 10). The reservoir cut open, the return pipe down into the oil. */
export function drawTankCutaway(): CutawayPart {
  const g = cutGroup();
  rect(g, 3, 12, 34, 24, METAL, metal);
  rect(g, 5, 14, 30, 20, '#f8fafc');
  const oil = rect(g, 5, 22, 30, 12, OIL_IDLE);
  // Baffle and breather.
  rect(g, 24, 24, 2, 10, METAL_DARK);
  rect(g, 28, 9, 6, 3, METAL_DARK, metal);
  const pipe = tube(g, 20, 10, 20, 29);
  return {
    el: g,
    update(_dt, ctx) {
      const c = oilAt(ctx, 'T');
      pipe.set(c);
      fill(oil, ctx && Math.abs(ctx.flowAt('T')) >= FLOW_THRESHOLD ? c : OIL_IDLE);
    },
  };
}

/** Pressure gauge, 40 × 60: P at (20, 50). The dial, the Bourdon tube behind it (its oil red by
 * the pressure) and the needle across `range()` bar. */
export function drawGaugeCutaway(range: () => number): CutawayPart {
  const g = cutGroup();
  const pipe = tube(g, 20, 50, 20, 37);
  circle(g, 20, 22, 16, METAL_DARK);
  circle(g, 20, 22, 14, '#ffffff');
  // Scale: ticks over 240°.
  for (let i = 0; i <= 8; i++) {
    const a = ((-210 + (i * 240) / 8) * Math.PI) / 180;
    g.appendChild(
      createSvgEl('line', {
        x1: 20 + 11 * Math.cos(a),
        y1: 22 + 11 * Math.sin(a),
        x2: 20 + 13.5 * Math.cos(a),
        y2: 22 + 13.5 * Math.sin(a),
        stroke: EDGE,
        'stroke-width': 0.8,
      }),
    );
  }
  // The Bourdon tube: a C of oil-filled tube from the socket.
  const tubeArc = createSvgEl('path', {
    d: 'M 20 34 A 8 8 0 1 1 26 28',
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 2.5,
    opacity: 0.85,
  });
  g.appendChild(tubeArc);
  const needle = createSvgEl('line', {
    x1: 20,
    y1: 22,
    x2: 20,
    y2: 11,
    stroke: '#c0392b',
    'stroke-width': 1.5,
    'stroke-linecap': 'round',
  });
  g.appendChild(needle);
  circle(g, 20, 22, 1.8, EDGE);
  return {
    el: g,
    update(_dt, ctx) {
      const c = oilAt(ctx, 'P');
      pipe.set(c);
      setAttrIfChanged(tubeArc, 'stroke', c);
      const f = ctx ? Math.max(0, Math.min(1.05, ctx.pressureAt('P') / Math.max(1, range()))) : 0;
      setAttrIfChanged(needle, 'transform', `rotate(${(-120 + f * 240).toFixed(1)} 20 22)`);
    },
  };
}

/** Flow meter, 40 × 80: IN at the bottom, OUT at the top. A turbine in the bore, turning with
 * the flow. */
export function drawFlowMeterCutaway(): CutawayPart {
  const g = cutGroup();
  const pipeIn = tube(g, 20, 70, 20, 58);
  const pipeOut = tube(g, 20, 10, 20, 22);
  rect(g, 6, 22, 28, 36, METAL, metal);
  const lower = rect(g, 14, 40, 12, 18, OIL_IDLE);
  const upper = rect(g, 14, 22, 12, 18, OIL_IDLE);
  const rotor = createSvgEl('g') as SVGGElement;
  for (let i = 0; i < 4; i++) {
    rotor.appendChild(
      createSvgEl('rect', {
        x: -1,
        y: -6,
        width: 2,
        height: 6,
        fill: CHROME,
        ...metal,
        transform: `rotate(${i * 90})`,
      }),
    );
  }
  rotor.appendChild(createSvgEl('circle', { cx: 0, cy: 0, r: 2, fill: METAL_DARK, ...metal }));
  g.appendChild(rotor);
  let angle = 0;
  return {
    el: g,
    update(dt, ctx) {
      if (ctx) angle = (angle + ctx.elementValue(0) * dt * 30) % 360;
      setAttrIfChanged(rotor, 'transform', `translate(20 40) rotate(${angle.toFixed(1)})`);
      const a = oilAt(ctx, 'IN');
      const b = oilAt(ctx, 'OUT');
      pipeIn.set(a);
      fill(lower, a);
      pipeOut.set(b);
      fill(upper, b);
    },
  };
}

/** Pressure switch, 60 × 60: P at (30, 50). A piston pushed up against its spring by the oil,
 * pressing the microswitch on top once `on()`. */
export function drawPressureSwitchCutaway(on: () => boolean): CutawayPart {
  const g = cutGroup();
  const pipe = tube(g, 30, 50, 30, 42);
  rect(g, 18, 14, 24, 30, METAL, metal);
  const oil = rect(g, 25, 34, 10, 8, OIL_IDLE);
  rect(g, 25, 18, 10, 16, '#f8fafc');
  const spring = polyline(g);
  const piston = rect(g, 24.5, 30, 11, 4, METAL_DARK, metal);
  const rod = rect(g, 29, 8, 2, 22, CHROME, metal);
  // The microswitch: its housing, the contact closing.
  rect(g, 34, 2, 20, 10, '#e5e7eb', metal);
  const contact = createSvgEl('line', {
    x1: 37,
    y1: 9,
    x2: 50,
    y2: 5,
    stroke: EDGE,
    'stroke-width': 1.5,
  });
  g.appendChild(contact);
  let lift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const pressed = ctx !== null && on();
      lift = ctx ? ease(lift, pressed ? 1 : 0, dt, 10) : 0;
      const py = 30 - lift * 4;
      placeRectY(piston, py, 4);
      placeRectY(oil, py + 4, 42 - py - 4);
      placeRectY(rod, py - 22 + 2, 22);
      setAttrIfChanged(spring, 'points', springZigzagY(py, 18, 30, 4));
      setAttrIfChanged(contact, 'y2', pressed ? '9' : '5');
      setAttrIfChanged(contact, 'stroke', pressed ? '#16a34a' : EDGE);
      const c = oilAt(ctx, 'P');
      pipe.set(c);
      fill(oil, c);
    },
  };
}

/** Piston accumulator, 60 × 100: P at (30, 90). The piston rides on the oil (`fill()` 0..1 of
 * its volume), the gas above it. */
export function drawAccumulatorCutaway(fillFrac: () => number): CutawayPart {
  const g = cutGroup();
  const pipe = tube(g, 30, 90, 30, 78);
  rect(g, 14, 10, 32, 70, METAL, { ...metal, rx: 6 });
  const gas = rect(g, 18, 14, 24, 62, '#eef0f4');
  const oil = rect(g, 18, 60, 24, 16, OIL_IDLE);
  const piston = rect(g, 18, 56, 24, 5, METAL_DARK, metal);
  const label = createSvgEl('text', {
    x: 30,
    y: 30,
    'text-anchor': 'middle',
    'font-size': 8,
    fill: '#64748b',
  });
  label.textContent = 'N₂';
  g.appendChild(label);
  // The gas valve on top.
  rect(g, 27, 6, 6, 4, METAL_DARK, metal);
  return {
    el: g,
    update(_dt, ctx) {
      const f = ctx ? Math.max(0, Math.min(1, fillFrac())) : 0;
      const top = 76 - f * 52;
      placeRectY(piston, top - 5, 5);
      placeRectY(oil, top, 76 - top);
      placeRectY(gas, 14, top - 5 - 14);
      const c = oilAt(ctx, 'P');
      pipe.set(c);
      fill(oil, c);
    },
  };
}

/** Filter, 100 × 80: IN at the top (40, 10), OUT at the bottom (40, 70). The element across the
 * housing (darker the more it's clogged, `clog()` 0..1), and beside it the bypass check, lifted
 * while oil goes round the element (`bypass()`: whether it has one). */
export function drawFilterCutaway(clog: () => number, hasBypass: () => boolean): CutawayPart {
  const g = cutGroup();
  const pipeIn = tube(g, 40, 10, 40, 20);
  const pipeOut = tube(g, 40, 70, 40, 60);
  rect(g, 16, 18, 48, 44, METAL, { ...metal, rx: 4 });
  const above = rect(g, 20, 22, 40, 10, OIL_IDLE);
  const below = rect(g, 20, 48, 40, 10, OIL_IDLE);
  const element = rect(g, 20, 32, 40, 16, '#e9d8a6', metal);
  const pleats = polyline(g, 1);
  const pts: string[] = [];
  for (let i = 0; i <= 16; i++) pts.push(`${20 + i * 2.5},${i % 2 ? 34 : 46}`);
  pleats.setAttribute('points', pts.join(' '));
  // The bypass: from above the element round to below it, through a ball check.
  const bypassG = createSvgEl('g') as SVGGElement;
  g.appendChild(bypassG);
  const byIn = passage(bypassG, 'IN', [
    [60, 26],
    [74, 26],
    [74, 34],
  ]);
  const byOut = passage(bypassG, 'OUT', [
    [74, 44],
    [74, 54],
    [60, 54],
  ]);
  rect(bypassG, 68, 32, 12, 14, METAL, metal);
  const chamber = rect(bypassG, 70, 34, 8, 10, OIL_IDLE);
  const ball = circle(bypassG, 74, 38, 3.5, CHROME);
  let lift = 0;
  return {
    el: g,
    update(dt, ctx) {
      bypassG.style.display = hasBypass() ? '' : 'none';
      const k = Math.max(0, Math.min(1, clog()));
      fill(element, `rgb(${233 - 110 * k},${216 - 120 * k},${166 - 110 * k})`);
      const qBy = ctx && hasBypass() ? ctx.elementValue(1) : 0;
      lift = ctx ? ease(lift, openingFor(qBy), dt, 12) : 0;
      setAttrIfChanged(ball, 'cy', (38 + lift * 4).toFixed(2));
      const a = oilAt(ctx, 'IN');
      const b = oilAt(ctx, 'OUT');
      pipeIn.set(a);
      fill(above, a);
      byIn.set(a);
      pipeOut.set(b);
      fill(below, b);
      byOut.set(b);
      fill(chamber, lift > 0.05 ? a : b);
    },
  };
}

/** Shuttle valve, 80 × 80: X1 at (10, 40), X2 at (70, 40), OUT at (40, 10). The ball pushed onto
 * the seat of the lower pressure, OUT joined to the higher. */
export function drawShuttleCutaway(): CutawayPart {
  const g = cutGroup();
  const p1 = tube(g, 10, 40, 18, 40);
  const p2 = tube(g, 70, 40, 62, 40);
  const pOut = tube(g, 40, 10, 40, 28);
  rect(g, 18, 28, 44, 24, METAL, metal);
  const left = rect(g, 18, 37, 8, 6, OIL_IDLE);
  const right = rect(g, 54, 37, 8, 6, OIL_IDLE);
  const mid = rect(g, 26, 34, 28, 12, OIL_IDLE, metal);
  const out = passage(g, 'OUT', [
    [40, 28],
    [40, 34],
  ]);
  const ball = circle(g, 40, 40, 5, CHROME);
  let x = 40;
  return {
    el: g,
    update(dt, ctx) {
      const pa = ctx?.pressureAt('X1') ?? 0;
      const pb = ctx?.pressureAt('X2') ?? 0;
      // Pushed away from the higher pressure, onto the other inlet's seat.
      const target = !ctx || Math.abs(pa - pb) < 0.2 ? 40 : pa > pb ? 49 : 31;
      x = ctx ? ease(x, target, dt, 120) : 40;
      setAttrIfChanged(ball, 'cx', x.toFixed(2));
      const a = oilAt(ctx, 'X1');
      const b = oilAt(ctx, 'X2');
      const o = oilAt(ctx, 'OUT');
      p1.set(a);
      fill(left, a);
      p2.set(b);
      fill(right, b);
      pOut.set(o);
      out.set(o);
      fill(mid, o);
    },
  };
}

/** Pilot-operated check valve, 80 × 80: A at the bottom (40, 70), B at the top (40, 10), X at
 * (10, 50). The poppet lifted by free flow A → B, or pushed open for B → A by the pilot piston. */
export function drawPilotCheckCutaway(): CutawayPart {
  const g = cutGroup();
  const pA = tube(g, 40, 70, 40, 62);
  const pB = tube(g, 40, 10, 40, 20);
  const pX = tube(g, 10, 50, 13, 50);
  rect(g, 12, 20, 56, 42, METAL, metal);
  const xIn = passage(
    g,
    'X',
    [
      [12, 50],
      [17, 50],
      [17, 42],
    ],
    3,
  );
  const aIn = passage(g, 'A', [
    [40, 62],
    [40, 56],
    [30, 56],
    [30, 47],
  ]);
  const bOut = passage(g, 'B', [
    [50, 33],
    [50, 26],
    [40, 26],
    [40, 20],
  ]);
  const xChamber = rect(g, 14, 36, 0, 8, OIL_IDLE);
  const aChamber = rect(g, 26, 34, 8, 12, OIL_IDLE, metal);
  const bChamber = rect(g, 36, 33, 24, 14, OIL_IDLE, metal);
  // Seat lips.
  rect(g, 33, 33, 3, 4, METAL, metal);
  rect(g, 33, 43, 3, 4, METAL, metal);
  const spring = polyline(g);
  const piston = rect(g, 0, 35, 4, 10, METAL_DARK, metal);
  const pin = rect(g, 0, 39, 0, 2, CHROME, metal);
  const poppet = createSvgEl('polygon', { points: '', fill: CHROME, ...metal });
  g.appendChild(poppet);
  let lift = 0;
  let pilot = 0;
  return {
    el: g,
    update(dt, ctx) {
      const q = ctx ? ctx.elementValue(0) : 0;
      lift = ctx ? ease(lift, openingFor(Math.abs(q)), dt, 12) : 0;
      pilot = ctx ? ease(pilot, q < -FLOW_THRESHOLD ? 1 : 0, dt, 10) : 0;
      const px = 34 + lift * 5;
      setAttrIfChanged(poppet, 'points', `${px},40 ${px + 7},34 ${px + 7},46`);
      setAttrIfChanged(spring, 'points', springZigzag(px + 7, 59, 40, 4));
      const pistonX = 18 + pilot * 6;
      placeRect(piston, pistonX, 4);
      placeRect(pin, pistonX + 4, px - pistonX - 4);
      placeRect(xChamber, 14, pistonX - 14);
      const a = oilAt(ctx, 'A');
      const b = oilAt(ctx, 'B');
      const x = oilAt(ctx, 'X');
      pA.set(a);
      aIn.set(a);
      fill(aChamber, a);
      pB.set(b);
      bOut.set(b);
      fill(bChamber, lift > 0.05 ? (q > 0 ? a : b) : b);
      pX.set(x);
      xIn.set(x);
      fill(xChamber, x);
    },
  };
}

/** Cross-port relief valves, 100 × 100: A at the top (50, 10), B at the bottom (50, 90). Two
 * poppets: the left one opens A → B, the right one B → A, each above its setting. */
export function drawCrossReliefCutaway(): CutawayPart {
  const g = cutGroup();
  const pA = tube(g, 50, 10, 50, 20);
  const pB = tube(g, 50, 90, 50, 80);
  rect(g, 10, 20, 80, 60, METAL, metal);
  // A's gallery across the top, B's across the bottom.
  const galA = passage(g, 'A', [
    [50, 20],
    [50, 30],
    [26, 30],
    [26, 44],
    [26, 30],
    [74, 30],
    [74, 38],
  ]);
  const galB = passage(g, 'B', [
    [50, 80],
    [50, 70],
    [74, 70],
    [74, 56],
    [74, 70],
    [26, 70],
    [26, 62],
  ]);
  // Left valve: seat facing up, poppet pushed down into B's chamber by A; spring below.
  const chamberL = rect(g, 18, 48, 16, 16, OIL_IDLE, metal);
  // Right valve: seat facing down, poppet pushed up into A's chamber by B; spring above.
  const chamberR = rect(g, 66, 36, 16, 16, OIL_IDLE, metal);
  const springL = polyline(g);
  const springR = polyline(g);
  const popL = createSvgEl('polygon', { points: '', fill: CHROME, ...metal });
  const popR = createSvgEl('polygon', { points: '', fill: CHROME, ...metal });
  g.append(popL, popR);
  let liftL = 0;
  let liftR = 0;
  return {
    el: g,
    update(dt, ctx) {
      liftL = ctx ? ease(liftL, openingFor(ctx.elementValue(0)), dt, 12) : 0;
      liftR = ctx ? ease(liftR, openingFor(ctx.elementValue(1)), dt, 12) : 0;
      const yl = 48 + liftL * 4;
      setAttrIfChanged(popL, 'points', `26,${yl} 20,${yl + 7} 32,${yl + 7}`);
      setAttrIfChanged(springL, 'points', springZigzagY(yl + 7, 63, 26, 4));
      const yr = 52 - liftR * 4;
      setAttrIfChanged(popR, 'points', `74,${yr} 68,${yr - 7} 80,${yr - 7}`);
      setAttrIfChanged(springR, 'points', springZigzagY(yr - 7, 37, 74, 4));
      const a = oilAt(ctx, 'A');
      const b = oilAt(ctx, 'B');
      pA.set(a);
      galA.set(a);
      pB.set(b);
      galB.set(b);
      fill(chamberL, liftL > 0.05 ? a : b);
      fill(chamberR, liftR > 0.05 ? b : a);
    },
  };
}

/** Spool flow divider, 100 × 100: P at the bottom (50, 90), A (30, 10) and B (70, 10) on top.
 *
 * The inlet feeds a gallery under the bore, and from it two metering orifices (the plates in
 * the drillings) feed the chambers either side of the spool's centre land. Each chamber's oil
 * goes on to its outlet past an end land, which closes the outlet's groove as the spool moves
 * towards it; drillings through the end lands carry each chamber's pressure to the spring chamber
 * behind it, so the spool settles where both chambers are at the same pressure - the same Δp
 * across both orifices, the flow split held. The more lightly loaded outlet is throttled:
 * `sleeve()` (−0.5..0.5) is the simulation's sleeve, + favouring A, so a − sleeve (A throttled)
 * moves the spool right, its left land over A's groove. */
export function drawSpoolDividerCutaway(sleeve: () => number): CutawayPart {
  const g = cutGroup();
  const pP = tube(g, 50, 90, 50, 78);
  const pA = tube(g, 30, 10, 30, 22);
  const pB = tube(g, 70, 10, 70, 22);
  // Body, and its end caps holding the centring springs.
  rect(g, 8, 22, 84, 56, METAL, metal);
  rect(g, 4, 30, 8, 22, METAL_DARK, metal);
  rect(g, 88, 30, 8, 22, METAL_DARK, metal);
  // Inlet, its gallery, and the two orifice drillings up into the chambers.
  const pIn = passage(g, 'P', [
    [50, 78],
    [50, 68],
  ]);
  const gallery = rect(g, 34, 62, 32, 7, OIL_IDLE, metal);
  const orA = passage(
    g,
    'P',
    [
      [38, 62],
      [38, 47],
    ],
    3,
  );
  const orB = passage(
    g,
    'P',
    [
      [62, 62],
      [62, 47],
    ],
    3,
  );
  // The orifice plates: a narrow hole through each drilling.
  for (const x of [38, 62]) {
    rect(g, x - 4, 54, 3, 2.5, METAL_DARK);
    rect(g, x + 1, 54, 3, 2.5, METAL_DARK);
  }
  // Outlets: a groove round the bore under each, drilled up to its port.
  const outA = passage(g, 'A', [
    [30, 22],
    [30, 30],
  ]);
  const outB = passage(g, 'B', [
    [70, 22],
    [70, 30],
  ]);
  // The bore (spring chambers at its ends), and the outlet grooves round it.
  rect(g, 10, 34, 80, 12, OIL_IDLE, metal);
  const grooveA = rect(g, 27, 30, 6, 20, OIL_IDLE, metal);
  const grooveB = rect(g, 67, 30, 6, 20, OIL_IDLE, metal);
  const endL = rect(g, 10, 34.5, 0, 11, OIL_IDLE);
  const c1 = rect(g, 0, 34.5, 0, 11, OIL_IDLE);
  const c2 = rect(g, 0, 34.5, 0, 11, OIL_IDLE);
  const endR = rect(g, 0, 34.5, 0, 11, OIL_IDLE);
  const springL = polyline(g);
  const springR = polyline(g);
  // The spool: its core, the end lands (each drilled through to its spring chamber) and the
  // centre land between the two chambers.
  const steel = { fill: CHROME, ...metal };
  const core = createSvgEl('rect', { y: 38.5, height: 3, ...steel }) as SVGRectElement;
  g.appendChild(core);
  const lands = [5, 6, 5].map(
    (w) => createSvgEl('rect', { y: 34, width: w, height: 12, ...steel }) as SVGRectElement,
  );
  g.append(...lands);
  const feedL = createSvgEl('line', { y1: 40, y2: 40, stroke: OIL_IDLE, 'stroke-width': 1.6 });
  const feedR = createSvgEl('line', { y1: 40, y2: 40, stroke: OIL_IDLE, 'stroke-width': 1.6 });
  g.append(feedL, feedR);
  let s = 0;
  return {
    el: g,
    update(dt, ctx) {
      // − sleeve: A throttled, spool to the right (its left land over A's groove).
      const target = ctx ? Math.max(-6, Math.min(6, -sleeve() * 12)) : 0;
      s = ctx ? ease(s, target, dt, 40) : 0;
      const xl = 22 + s;
      const xc = 47 + s;
      const xr = 73 + s;
      placeRect(lands[0]!, xl, 5);
      placeRect(lands[1]!, xc, 6);
      placeRect(lands[2]!, xr, 5);
      placeRect(core, xl, xr + 5 - xl);
      placeRect(endL, 10, xl - 10);
      placeRect(c1, xl + 5, xc - xl - 5);
      placeRect(c2, xc + 6, xr - xc - 6);
      placeRect(endR, xr + 5, 90 - xr - 5);
      setAttrIfChanged(springL, 'points', springZigzag(11, xl, 40, 4));
      setAttrIfChanged(springR, 'points', springZigzag(xr + 5, 89, 40, 4));
      for (const [ln, a, b] of [
        [feedL, xl - 1, xl + 6],
        [feedR, xr - 1, xr + 6],
      ] as const) {
        setAttrIfChanged(ln, 'x1', a.toFixed(2));
        setAttrIfChanged(ln, 'x2', b.toFixed(2));
      }
      const p = oilAt(ctx, 'P');
      const a = oilAt(ctx, 'A');
      const b = oilAt(ctx, 'B');
      pP.set(p);
      pIn.set(p);
      fill(gallery, p);
      orA.set(p);
      orB.set(p);
      pA.set(a);
      outA.set(a);
      fill(grooveA, a);
      pB.set(b);
      outB.set(b);
      fill(grooveB, b);
      // After the orifices: both chambers at the same pressure, that of the more heavily loaded
      // outlet (the other's excess is what its end land throttles away).
      const hi = ctx && ctx.pressureAt('A') >= ctx.pressureAt('B') ? a : b;
      for (const el of [c1, c2, endL, endR]) fill(el, hi);
      setAttrIfChanged(feedL, 'stroke', hi);
      setAttrIfChanged(feedR, 'stroke', hi);
    },
  };
}

/** Steering unit, 240 × 180: L (90, 10), R (110, 10) on top, P (70, 170), T (130, 170) below.
 * The wheel on its shaft, the control spool shifted by the wheel's turning (`turn()` −1..1), and
 * the gerotor metering unit turning with the wheel (`angle()` degrees). */
export function drawSteeringCutaway(turn: () => number, angle: () => number): CutawayPart {
  const g = cutGroup();
  const pipes = [
    { port: 'L', t: tube(g, 90, 10, 90, 34) },
    { port: 'R', t: tube(g, 110, 10, 110, 34) },
    { port: 'P', t: tube(g, 70, 170, 70, 156) },
    { port: 'T', t: tube(g, 130, 170, 130, 156) },
  ];
  // The wheel, its shaft into the unit.
  rect(g, 33, 67, 13, 6, CHROME, metal);
  circle(g, 20, 70, 13, '#ffffff', { stroke: EDGE, 'stroke-width': 2.5 });
  const spokes = createSvgEl('g') as SVGGElement;
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3;
    spokes.appendChild(
      createSvgEl('line', {
        x1: 20,
        y1: 70,
        x2: 20 + 12 * Math.cos(a),
        y2: 70 + 12 * Math.sin(a),
        stroke: EDGE,
        'stroke-width': 1.5,
      }),
    );
  }
  g.appendChild(spokes);
  circle(g, 20, 70, 3, METAL_DARK);
  rect(g, 44, 34, 112, 122, METAL, { ...metal, rx: 4 });
  // Passages to the control valve's grooves, P past the inlet check.
  const drills = [
    passage(g, 'L', [
      [90, 34],
      [90, 60],
    ]),
    passage(g, 'R', [
      [110, 34],
      [110, 60],
    ]),
    passage(g, 'P', [
      [70, 156],
      [70, 82],
    ]),
    passage(g, 'T', [
      [130, 156],
      [130, 82],
    ]),
    // The metering unit's lines to the valve.
    passage(
      g,
      'L',
      [
        [80, 82],
        [80, 98],
      ],
      3,
    ),
    passage(
      g,
      'R',
      [
        [120, 82],
        [120, 98],
      ],
      3,
    ),
  ];
  // The inlet check in P.
  rect(g, 64, 140, 12, 10, METAL, metal);
  const checkBall = circle(g, 70, 146, 3.5, CHROME);
  // The control valve: its bore, grooves for P, L, R, T, the spool.
  rect(g, 50, 64, 100, 12, OIL_IDLE, metal);
  const grooves = (
    [
      ['P', 70],
      ['L', 90],
      ['R', 110],
      ['T', 130],
    ] as const
  ).map(([port, x]) => ({ port, el: rect(g, x - 5, 60, 10, 20, OIL_IDLE, metal) }));
  const spool = createSvgEl('g') as SVGGElement;
  spool.append(
    createSvgEl('rect', { x: 52, y: 68.5, width: 96, height: 3, fill: CHROME, ...metal }),
    createSvgEl('rect', { x: 84, y: 64, width: 12, height: 12, fill: METAL_DARK, ...metal }),
    createSvgEl('rect', { x: 104, y: 64, width: 12, height: 12, fill: METAL_DARK, ...metal }),
    createSvgEl('rect', { x: 52, y: 64, width: 6, height: 12, fill: METAL_DARK, ...metal }),
    createSvgEl('rect', { x: 142, y: 64, width: 6, height: 12, fill: METAL_DARK, ...metal }),
  );
  g.appendChild(spool);
  // The gerotor: outer ring with seven lobes, inner rotor with six, orbiting as it turns.
  circle(g, 100, 120, 26, METAL_DARK);
  const ringOil = circle(g, 100, 120, 22, OIL_IDLE, { stroke: 'none' });
  const lobes: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const b = a + Math.PI / 6;
    lobes.push(`${(14 * Math.cos(a)).toFixed(1)},${(14 * Math.sin(a)).toFixed(1)}`);
    lobes.push(`${(9 * Math.cos(b)).toFixed(1)},${(9 * Math.sin(b)).toFixed(1)}`);
  }
  const rotor = createSvgEl('polygon', {
    points: lobes.join(' '),
    fill: CHROME,
    ...metal,
  }) as SVGPolygonElement;
  g.appendChild(rotor);
  let shift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const t = ctx ? turn() : 0;
      shift = ctx ? ease(shift, t * 6, dt, 60) : 0;
      setAttrIfChanged(spool, 'transform', `translate(${shift.toFixed(2)} 0)`);
      const a = ctx ? angle() : 0;
      setAttrIfChanged(spokes, 'transform', `rotate(${a.toFixed(1)} 20 70)`);
      // The rotor orbits once for every seventh of a turn it rolls round.
      const orbit = (a * 7 * Math.PI) / 180;
      const ox = 100 + 3 * Math.cos(orbit);
      const oy = 120 + 3 * Math.sin(orbit);
      setAttrIfChanged(
        rotor,
        'transform',
        `translate(${ox.toFixed(2)} ${oy.toFixed(2)}) rotate(${(-a * 6).toFixed(1)})`,
      );
      for (const p of pipes) p.t.set(oilAt(ctx, p.port));
      for (const d of drills) d.set(oilAt(ctx, d.port));
      for (const gr of grooves) fill(gr.el, oilAt(ctx, gr.port));
      const pP = ctx?.pressureAt('P') ?? 0;
      setAttrIfChanged(checkBall, 'cy', pP > 1 ? '143' : '146');
      // The metering unit carries the working side's oil while steering.
      fill(ringOil, t > 0.01 ? oilAt(ctx, 'R') : t < -0.01 ? oilAt(ctx, 'L') : OIL_IDLE);
    },
  };
}

/** 3-way pressure-compensated flow control, 120 × 100: IN at the bottom (40, 90), OUT at the
 * top (40, 10), T (90, 90). The inlet chamber feeds OUT through the throttle's needle (in as far
 * as `needle()` 0..1 opens it) and the compensator: a spool pushed by the inlet pressure against
 * its spring and the outlet's, uncovering the bypass to T as far as `bypass(ctx)` 0..1. */
export function drawFlowControl3Cutaway(
  needle: () => number,
  bypass: (ctx: SimStepContext) => number,
): CutawayPart {
  const g = cutGroup();
  const pIn = tube(g, 40, 90, 40, 78);
  const pOut = tube(g, 40, 10, 40, 22);
  const pT = tube(g, 90, 90, 90, 78);
  rect(g, 14, 22, 92, 56, METAL, metal);
  const outPass = rect(g, 37, 22, 6, 21, OIL_IDLE);
  const inPass = passage(g, 'IN', [
    [40, 78],
    [40, 58],
  ]);
  const chamber = rect(g, 32, 43, 16, 15, OIL_IDLE, metal);
  const toComp = passage(g, 'IN', [
    [48, 50],
    [84, 50],
    [84, 53],
  ]);
  const pilotIn = passage(
    g,
    'IN',
    [
      [46, 58],
      [46, 62],
      [59, 62],
    ],
    3,
  );
  const tPass = passage(g, 'T', [
    [70, 71],
    [70, 75],
    [90, 75],
    [90, 78],
  ]);
  const pilotOut = passage(
    g,
    'OUT',
    [
      [40, 30],
      [100, 30],
      [100, 57],
    ],
    3,
  );
  // The compensator's bore and its grooves: T's, and the inlet's.
  rect(g, 58, 56, 46, 12, OIL_IDLE, metal);
  const grooveT = rect(g, 66, 52, 8, 20, OIL_IDLE, metal);
  const grooveIn = rect(g, 79, 52, 10, 20, OIL_IDLE, metal);
  const pilotOil = rect(g, 58, 56.5, 0, 11, OIL_IDLE);
  const neckOil = rect(g, 0, 56.5, 0, 11, OIL_IDLE);
  const springOil = rect(g, 0, 56.5, 0, 11, OIL_IDLE);
  const spring = polyline(g);
  const steel = { fill: CHROME, ...metal };
  const core = createSvgEl('rect', { y: 60, height: 4, ...steel }) as SVGRectElement;
  const pilotLand = createSvgEl('rect', {
    y: 56,
    width: 4,
    height: 12,
    ...steel,
  }) as SVGRectElement;
  const land = createSvgEl('rect', { y: 56, width: 10, height: 12, ...steel }) as SVGRectElement;
  g.append(core, pilotLand, land);
  // The throttle's needle, screwed in from the left across the throat.
  const needleG = createSvgEl('g') as SVGGElement;
  needleG.append(
    createSvgEl('polygon', { points: '0,43 -8,39 -8,47', ...steel }),
    createSvgEl('rect', { x: -24, y: 39, width: 16, height: 8, ...steel }),
    createSvgEl('rect', { x: -30, y: 36, width: 6, height: 14, fill: METAL_DARK, ...metal }),
  );
  g.appendChild(needleG);
  let shift = 0;
  return {
    el: g,
    update(dt, ctx) {
      const tip = 43 - 8 * Math.max(0, Math.min(1, needle()));
      setAttrIfChanged(needleG, 'transform', `translate(${tip.toFixed(2)} 0)`);
      const open = ctx ? Math.max(0, Math.min(1, bypass(ctx))) : 0;
      shift = ctx ? ease(shift, open * 10, dt, 80) : 0;
      const s = shift;
      const landL = 79 + s;
      const pilotL = 60 + s;
      placeRect(pilotLand, pilotL, 4);
      placeRect(land, landL, 10);
      placeRect(core, pilotL, landL - pilotL);
      placeRect(pilotOil, 58, pilotL - 58);
      placeRect(neckOil, pilotL + 4, landL - pilotL - 4);
      placeRect(springOil, landL + 10, 104 - landL - 10);
      setAttrIfChanged(spring, 'points', springZigzag(landL + 10, 103, 62, 4));
      const a = oilAt(ctx, 'IN');
      const b = oilAt(ctx, 'OUT');
      const t = oilAt(ctx, 'T');
      pIn.set(a);
      inPass.set(a);
      fill(chamber, a);
      toComp.set(a);
      pilotIn.set(a);
      fill(grooveIn, a);
      fill(pilotOil, a);
      pOut.set(b);
      fill(outPass, b);
      pilotOut.set(b);
      fill(springOil, b);
      pT.set(t);
      tPass.set(t);
      fill(grooveT, t);
      fill(neckOil, open > 0.02 ? a : t);
    },
  };
}
