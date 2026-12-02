/**
 * A spool valve in section (cutaway view, app/componentView.ts) - the 4/3, 4/2 and 3/2
 * directional valves: the body with an annular groove round the bore for each port and the
 * drillings from the ports to them, a spool whose lands slide over the grooves to open and close
 * the paths, its centring springs, and what shifts it - solenoids (lit while energized), a hand
 * lever or a roller.
 *
 * Each groove holds the oil of its port, coloured by its pressure (sim/pressureScale.ts), and
 * each space between two lands takes the oil of whatever grooves it joins, so the open paths
 * show which way the oil goes as the spool moves.
 */
import type { SimStepContext } from '../../core/types';
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { FLOW_THRESHOLD, PRESSURE_THRESHOLD } from '../../sim/pressureScale';
import {
  CHROME,
  EDGE,
  METAL,
  METAL_DARK,
  OIL_IDLE,
  ease,
  fill,
  oilColor,
  placeRect,
  rect,
  springZigzag,
} from './style';
import type { CutawayPart } from './attach';

/** The bore's centre line, and its half height (the lands'). */
const CY = 60;
const BORE_R = 8;
const GROOVE_R = 16;
const GROOVE_W = 14;
const CORE_R = 3;
/** The body (with the grooves and drillings), the end caps beyond it, and the bore through. */
const BODY_L = 44;
const BODY_R = 196;
const CAP_L = 20;
const CAP_R = 220;
const BORE_L = 24;
const BORE_R_X = 216;

export interface SpoolGroove {
  /** Groove centre x. */
  x: number;
  /** The port whose oil it holds. */
  port: string;
  /** The drilling from the port (the first point, at the body's face) to the groove. */
  drill: Array<[number, number]>;
  /** A drilling in another plane than the section, crossing another one: drawn faint and
   * dashed, behind it (the core passage joining the two tank grooves). */
  behind?: boolean;
}

/** A land: its left and right edges at the spool's rest position; `hole`, a float centre's
 * radial hole in its middle, drilled through to the space at `holeTo` (the outer side). */
export interface SpoolLand {
  l: number;
  r: number;
  hole?: { to: 'left' | 'right' };
}

export type EndActuator = 'solenoid' | 'lever' | 'roller' | 'none';

export interface SpoolSpec {
  grooves: SpoolGroove[];
  lands: SpoolLand[];
  /** The spool's ends (its core) at rest. */
  coreL: number;
  coreR: number;
  /** Where the oil gets to the ports: each port's pipe, from the port to the body. */
  ports: Array<{ port: string; x: number; y: number }>;
  left: EndActuator;
  right: EndActuator;
  springLeft: boolean;
  springRight: boolean;
  /** A tandem centre: a drilling through the spool joins the middle space to the outer ones,
   * its radial holes lining up only in the centre position. */
  tandem?: boolean;
  /** A hand lever pushed by the viewer: where to (−1 spool full left … 1 full right), and
   * whether they've let go. Only while `leverLive()` (while simulating). */
  onLever?: (pos: number, done: boolean) => void;
  leverLive?: () => boolean;
  /** Drawn this far right (the load-sensing valve's ports sit 10 further right). */
  dx?: number;
  /** More passages, each holding a port's oil (the load-sensing valve's LS line). */
  extra?: Array<{ port: string; pts: Array<[number, number]> }>;
  /** The load-sensing valve's LS circuit: drillings from the A and B grooves into a shuttle
   * chamber between them, whose ball lets the higher of the two through to the LS gallery -
   * round the end of the bore (behind the section) to the LS port, at `lsPortX` below. */
  ls?: { portX: number };
}

export interface SpoolCutaway extends CutawayPart {
  /** Where the spool is going (px from rest, + right), and which solenoids are energized. */
  setTarget(shift: number, energized?: { left?: boolean; right?: boolean }): void;
  /** A roller pressed by its cam (shown while it is). */
  setPressed(pressed: boolean): void;
  /** Rebuilds the spool's lands (a centre changed). */
  setLands(lands: SpoolLand[], tandem?: boolean): void;
}

/** With an LS circuit: the body's top, and the height the A and B drillings cross at. */
const LS_TOP = 25;
const LS_DRILL_Y = 35;
/** The LS shuttle's bore, between the A and B drillings. */
const LS_SHUTTLE_Y = 29;

/** Spool travel speed: its whole shift in about 0.12 s. */
const SHIFT_SPEED = 150;

function pipe(
  g: SVGElement,
  pts: Array<[number, number]>,
  w = 5,
): { core: SVGPolylineElement; wall: SVGPolylineElement } {
  const points = pts.map(([x, y]) => `${x},${y}`).join(' ');
  const attrs = (sw: number, stroke: string): Record<string, string | number> => ({
    points,
    fill: 'none',
    stroke,
    'stroke-width': sw,
    'stroke-linejoin': 'miter',
    'stroke-linecap': 'butt',
  });
  const wall = createSvgEl('polyline', attrs(w + 2.5, EDGE)) as SVGPolylineElement;
  const core = createSvgEl('polyline', attrs(w, OIL_IDLE)) as SVGPolylineElement;
  g.append(wall, core);
  return { core, wall };
}

export function drawSpoolCutaway(spec: SpoolSpec): SpoolCutaway {
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const metal = { stroke: EDGE, 'stroke-width': 1 };

  // Pipes from the ports to the body's faces.
  const pipes = spec.ports.map((p) => {
    const face = p.y < CY ? (spec.ls ? LS_TOP : 30) : 90;
    return {
      port: p.port,
      ...pipe(g, [
        [p.x, p.y],
        [p.x, face],
      ]),
    };
  });
  if (spec.dx) g.setAttribute('transform', `translate(${spec.dx} 0)`);

  // The body and end caps, the bore through them (oil drawn into it below).
  // With an LS circuit the body is taller on top: room for its shuttle between the A and B
  // drillings, which run up into it.
  const bodyTop = spec.ls ? LS_TOP : 30;
  rect(g, BODY_L, bodyTop, BODY_R - BODY_L, 90 - bodyTop, METAL, metal);
  rect(g, CAP_L, 38, BODY_L - CAP_L, 44, METAL_DARK, metal);
  rect(g, BODY_R, 38, CAP_R - BODY_R, 44, METAL_DARK, metal);
  rect(g, BORE_L, CY - BORE_R, BORE_R_X - BORE_L, 2 * BORE_R, OIL_IDLE, metal);

  for (const e of spec.extra ?? []) pipes.push({ port: e.port, ...pipe(g, e.pts, 3) });

  // The LS circuit's gallery (see SpoolSpec.ls): the body built out below to carry it to the LS
  // port; drawn before the drillings, being behind the section.
  let lsShuttle: { chamber: SVGRectElement; ball: SVGCircleElement } | null = null;
  const lsPickups: Array<{ port: string; core: SVGPolylineElement }> = [];
  let lsGallery: SVGPolylineElement | null = null;
  if (spec.ls) {
    const lx = spec.ls.portX;
    rect(g, lx - 8, 88, BODY_R + 12 - (lx - 8), 9, METAL, metal);
    pipes.push({
      port: 'LS',
      ...pipe(
        g,
        [
          [lx, 100],
          [lx, 97],
        ],
        3,
      ),
    });
    const gal = pipe(
      g,
      [
        [120, 37],
        [120, 40],
        [BODY_R + 6, 40],
        [BODY_R + 6, 93],
        [lx, 93],
        [lx, 97],
      ],
      3,
    );
    gal.wall.setAttribute('stroke-dasharray', '3 2');
    gal.wall.setAttribute('opacity', '0.6');
    gal.core.setAttribute('opacity', '0.85');
    lsGallery = gal.core;
  }

  // Drillings (drawn over the body, under the grooves), then the grooves.
  // Those behind the section first, so the ones in it are drawn over them.
  const liftTop = (gr: SpoolGroove): SpoolGroove =>
    spec.ls && gr.drill[0]![1] < CY
      ? {
          ...gr,
          drill: gr.drill.map(([x, y]) => [
            x,
            y === 30 ? LS_TOP : y === DRILL_TOP ? LS_DRILL_Y : y,
          ]),
        }
      : gr;
  const ordered = [...spec.grooves]
    .map(liftTop)
    .sort((a, b) => Number(Boolean(b.behind)) - Number(Boolean(a.behind)));
  const drills = ordered.map((gr) => {
    const d = pipe(g, [
      ...gr.drill,
      [gr.x, gr.drill[gr.drill.length - 1]![1] < CY ? CY - GROOVE_R + 1 : CY + GROOVE_R - 1],
    ]);
    if (gr.behind) {
      d.wall.setAttribute('stroke-dasharray', '3 2');
      d.wall.setAttribute('opacity', '0.5');
      d.core.setAttribute('opacity', '0.8');
    }
    return { port: gr.port, ...d };
  });
  const grooves = spec.grooves.map((gr) => ({
    ...gr,
    el: rect(g, gr.x - GROOVE_W / 2, CY - GROOVE_R, GROOVE_W, 2 * GROOVE_R, OIL_IDLE, metal),
  }));

  // The LS shuttle, in the section: a short bore joining the A and B drillings, its ball pushed
  // onto the lower pressure's side, the LS line leaving its middle downwards.
  if (spec.ls) {
    const stub = pipe(
      g,
      [
        [120, LS_SHUTTLE_Y],
        [120, 37],
      ],
      2.5,
    );
    lsPickups.push({ port: 'LS', core: stub.core });
    lsShuttle = {
      chamber: rect(g, 110, LS_SHUTTLE_Y - 3, 20, 6, OIL_IDLE, metal),
      ball: createSvgEl('circle', {
        cx: 120,
        cy: LS_SHUTTLE_Y,
        r: 2.6,
        fill: CHROME,
        ...metal,
      }) as SVGCircleElement,
    };
    g.appendChild(lsShuttle.ball);
  }

  // The spaces between the lands: oil, recoloured as the spool moves.
  const spaceLayer = createSvgEl('g') as SVGGElement;
  g.appendChild(spaceLayer);
  // Springs in the end caps.
  const springAttrs = {
    fill: 'none',
    stroke: EDGE,
    'stroke-width': 1.5,
    'stroke-linejoin': 'round',
  };
  const springL = spec.springLeft
    ? (createSvgEl('polyline', springAttrs) as SVGPolylineElement)
    : null;
  const springR = spec.springRight
    ? (createSvgEl('polyline', springAttrs) as SVGPolylineElement)
    : null;
  for (const s of [springL, springR]) if (s) g.appendChild(s);

  // The spool: its core, its lands (with a float centre's drillings), seats at its ends.
  const spoolLayer = createSvgEl('g') as SVGGElement;
  g.appendChild(spoolLayer);
  const core = rect(spoolLayer, 0, CY - CORE_R, 0, 2 * CORE_R, CHROME, metal);
  let lands: SpoolLand[] = [];
  let tandem = false;
  let landEls: Array<{ land: SVGRectElement; drill: SVGPolylineElement | null }> = [];
  let tandemDrill: SVGPathElement | null = null;
  const seatL = rect(spoolLayer, 0, CY - BORE_R + 1, 3, 2 * BORE_R - 2, METAL_DARK, metal);
  const seatR = rect(spoolLayer, 0, CY - BORE_R + 1, 3, 2 * BORE_R - 2, METAL_DARK, metal);

  function buildLands(): void {
    for (const e of landEls) {
      e.land.remove();
      e.drill?.remove();
    }
    tandemDrill?.remove();
    tandemDrill = null;
    landEls = lands.map((l) => {
      const land = rect(spoolLayer, l.l, CY - BORE_R, l.r - l.l, 2 * BORE_R, METAL, metal);
      const drill = l.hole
        ? (createSvgEl('polyline', {
            points: '',
            fill: 'none',
            stroke: OIL_IDLE,
            'stroke-width': 2.5,
          }) as SVGPolylineElement)
        : null;
      if (drill) spoolLayer.appendChild(drill);
      return { land, drill };
    });
    if (tandem) {
      tandemDrill = createSvgEl('path', {
        d: '',
        fill: 'none',
        stroke: OIL_IDLE,
        'stroke-width': 2.5,
      }) as SVGPathElement;
      spoolLayer.appendChild(tandemDrill);
    }
    // Seats and core above nothing; lands over the core.
    spoolLayer.append(seatL, seatR);
  }

  // What moves the spool.
  const ends: Record<
    'left' | 'right',
    { coil?: SVGRectElement[]; rod?: SVGRectElement; lever?: SVGGElement; cam?: SVGElement }
  > = {
    left: {},
    right: {},
  };
  function drawEnd(side: 'left' | 'right', kind: EndActuator): void {
    const dir = side === 'left' ? -1 : 1;
    const face = side === 'left' ? CAP_L : CAP_R;
    if (kind === 'solenoid') {
      // The coil housing, the windings above and below the plunger, the push rod through the cap.
      const x0 = side === 'left' ? face - 24 : face;
      rect(g, x0, 36, 24, 48, METAL_DARK, metal);
      const coil = [
        rect(g, x0 + 3, 40, 18, 12, '#b87333', metal),
        rect(g, x0 + 3, 68, 18, 12, '#b87333', metal),
      ];
      // The plunger and its rod: placed with the spool.
      const rod = rect(g, 0, CY - 3, 0, 6, CHROME, metal);
      ends[side] = { coil, rod };
    } else if (kind === 'lever' || kind === 'roller') {
      const rod = rect(g, 0, CY - 2.5, 0, 5, CHROME, metal);
      const lever = createSvgEl('g') as SVGGElement;
      if (kind === 'lever') {
        // A handle pivoted on a bracket on the cap, its foot pushing the spool.
        lever.append(
          createSvgEl('line', {
            x1: 0,
            y1: 22,
            x2: 0,
            y2: -46,
            stroke: EDGE,
            'stroke-width': 4,
            'stroke-linecap': 'round',
          }),
          createSvgEl('circle', {
            cx: 0,
            cy: -48,
            r: 5,
            fill: '#c0392b',
            stroke: EDGE,
            'stroke-width': 1,
          }),
          createSvgEl('circle', {
            cx: 0,
            cy: 0,
            r: 3,
            fill: METAL_DARK,
            stroke: EDGE,
            'stroke-width': 1,
          }),
        );
        rect(g, face + dir * 4 - 3, 18, 6, 20, METAL_DARK, metal);
        // A wide, invisible grip along the handle, so it's easy to take hold of.
        const grip = createSvgEl('line', {
          x1: 0,
          y1: 10,
          x2: 0,
          y2: -54,
          stroke: 'transparent',
          'stroke-width': 16,
          'stroke-linecap': 'round',
        });
        lever.appendChild(grip);
        if (spec.onLever) grabLever(lever, spec.onLever, spec.leverLive ?? (() => true));
      } else {
        // A roller on an arm, the cylinder's cam shown pressing it.
        lever.append(
          createSvgEl('line', {
            x1: 0,
            y1: 0,
            x2: dir * 12,
            y2: 0,
            stroke: EDGE,
            'stroke-width': 3,
          }),
          createSvgEl('circle', {
            cx: dir * 18,
            cy: 0,
            r: 7,
            fill: CHROME,
            stroke: EDGE,
            'stroke-width': 1.5,
          }),
          createSvgEl('circle', { cx: dir * 18, cy: 0, r: 2, fill: EDGE }),
        );
        const cam = createSvgEl('path', {
          d: '',
          fill: METAL_DARK,
          stroke: EDGE,
          'stroke-width': 1,
        });
        g.appendChild(cam);
        ends[side].cam = cam;
      }
      g.appendChild(lever);
      ends[side] = { ...ends[side], rod, lever };
    }
  }
  drawEnd('left', spec.left);
  drawEnd('right', spec.right);

  lands = spec.lands;
  tandem = Boolean(spec.tandem);
  buildLands();

  let shift = 0;
  let target = 0;
  let energized: { left?: boolean; right?: boolean } = {};
  let pressed = false;
  /** The last step's oil per port (null: at rest). */
  let lastCtx: SimStepContext | null = null;

  const portOil = (port: string): { p: number; color: string; flowing: boolean } => {
    if (!lastCtx) return { p: 0, color: OIL_IDLE, flowing: false };
    const p = lastCtx.pressureAt(port);
    const flowing = Math.abs(lastCtx.flowAt(port)) >= FLOW_THRESHOLD;
    return { p, color: oilColor(p, flowing && p <= PRESSURE_THRESHOLD), flowing };
  };

  function draw(): void {
    const s = shift;
    // The spool.
    placeRect(core, spec.coreL + s, spec.coreR - spec.coreL);
    placeRect(seatL, spec.coreL + s - 3, 3);
    placeRect(seatR, spec.coreR + s, 3);
    lands.forEach((l, i) => placeRect(landEls[i]!.land, l.l + s, l.r - l.l));
    if (springL)
      setAttrIfChanged(
        springL,
        'points',
        springZigzag(BORE_L + 1, spec.coreL + s - 3, CY, BORE_R - 2),
      );
    if (springR)
      setAttrIfChanged(
        springR,
        'points',
        springZigzag(spec.coreR + s + 3, BORE_R_X - 1, CY, BORE_R - 2),
      );
    for (const side of ['left', 'right'] as const) {
      const e = ends[side];
      if (!e.rod) continue;
      // The push rod from the actuator (a solenoid's plunger, the lever's foot, the roller's arm)
      // through the end cap to the spool.
      const reach = spec[side] === 'solenoid' ? 20 : spec[side] === 'lever' ? 4 : 6;
      if (side === 'left') placeRect(e.rod, CAP_L - reach + s, spec.coreL - 3 - (CAP_L - reach));
      else placeRect(e.rod, spec.coreR + 3 + s, CAP_R + reach - spec.coreR - 3);
      if (e.lever) {
        const dir = side === 'left' ? -1 : 1;
        const face = side === 'left' ? CAP_L : CAP_R;
        if (spec[side] === 'lever') {
          // Pivoted on the bracket above the rod; its foot (22 below) moves with the rod's end.
          const deg = (-Math.asin(Math.max(-1, Math.min(1, s / 22))) * 180) / Math.PI;
          setAttrIfChanged(
            e.lever,
            'transform',
            `translate(${face + dir * 4} ${CY - 22}) rotate(${deg.toFixed(1)})`,
          );
        } else {
          const ax = face + dir * 6 + s;
          setAttrIfChanged(e.lever, 'transform', `translate(${ax} ${CY})`);
          if (e.cam) {
            // The cam's slope touching the far side of the roller.
            const rx = ax + dir * 25;
            e.cam.style.display = pressed ? '' : 'none';
            setAttrIfChanged(
              e.cam,
              'd',
              `M ${rx} ${CY} L ${rx + dir * 16} ${CY - 12} L ${rx + dir * 16} ${CY + 12} Z`,
            );
          }
        }
      }
      if (e.coil) {
        const on = side === 'left' ? energized.left : energized.right;
        for (const c of e.coil) fill(c, on ? '#e8a13a' : '#b87333');
      }
    }

    // Which spaces join which grooves: the gaps between the lands, along the bore.
    const edges = lands.map((l) => [l.l + s, l.r + s] as const).sort((a, b) => a[0] - b[0]);
    const spaces: Array<[number, number]> = [];
    let from = BORE_L;
    for (const [l, r] of edges) {
      if (l > from) spaces.push([from, l]);
      from = Math.max(from, r);
    }
    if (from < BORE_R_X) spaces.push([from, BORE_R_X]);
    const oil = new Map(spec.grooves.map((gr) => [gr.port, portOil(gr.port)]));
    const spaceOil = spaces.map(([a, b]) => {
      const joined = spec.grooves.filter(
        (gr) => Math.min(b, gr.x + GROOVE_W / 2) - Math.max(a, gr.x - GROOVE_W / 2) > 0.5,
      );
      return pick(joined.map((gr) => oil.get(gr.port)!));
    });
    // A float centre's holes: a land's groove, when its hole is under it, joins the outer space.
    lands.forEach((l, i) => {
      const drill = landEls[i]!.drill;
      if (!l.hole || !drill) return;
      const hx = (l.l + l.r) / 2 + s;
      const outer = l.hole.to === 'left' ? l.l + s - 1 : l.r + s + 1;
      setAttrIfChanged(drill, 'points', `${hx},${CY - BORE_R} ${hx},${CY} ${outer},${CY}`);
      const gr = spec.grooves.find((x) => Math.abs(x.x - hx) < GROOVE_W / 2 - 1);
      const si = spaces.findIndex(([a, b]) => outer >= a && outer <= b);
      if (gr && si >= 0) {
        const both = pick([oil.get(gr.port)!, spaceOil[si]!]);
        spaceOil[si] = both;
        setAttrIfChanged(drill, 'stroke', both.color);
      } else setAttrIfChanged(drill, 'stroke', METAL_DARK);
    });
    // A tandem centre: a drilling along the spool with radial holes in the middle of the P and
    // T lands - over their grooves only in the centre position, joining P to T.
    if (tandemDrill) {
      const holes = [64, 120, 176].map((x) => x + s);
      setAttrIfChanged(
        tandemDrill,
        'd',
        `M ${holes[0]} ${CY} H ${holes[2]} ` +
          holes.map((x) => `M ${x} ${CY - BORE_R} V ${CY}`).join(' '),
      );
      const open = Math.abs(s) < 4;
      setAttrIfChanged(
        tandemDrill,
        'stroke',
        open ? pick([oil.get('P')!, oil.get('T')!]).color : METAL_DARK,
      );
    }

    // Draw the spaces.
    while (spaceLayer.childElementCount < spaces.length) {
      rect(spaceLayer, 0, CY - BORE_R + 0.5, 0, 2 * BORE_R - 1, OIL_IDLE);
    }
    [...spaceLayer.children].forEach((el, i) => {
      const r = el as SVGRectElement;
      const sp = spaces[i];
      if (!sp) {
        r.style.display = 'none';
        return;
      }
      r.style.display = '';
      placeRect(r, sp[0], sp[1] - sp[0]);
      fill(r, spaceOil[i]!.color);
    });
    // The LS circuit: each pick-up its work port's oil, the shuttle's ball pushed away from the
    // higher pressure, the chamber and gallery the LS line's oil.
    if (lsShuttle && lsGallery) {
      for (const pk of lsPickups) setAttrIfChanged(pk.core, 'stroke', portOil(pk.port).color);
      const ls = portOil('LS').color;
      fill(lsShuttle.chamber, ls);
      setAttrIfChanged(lsGallery, 'stroke', ls);
      const pA = lastCtx?.pressureAt('A') ?? 0;
      const pB = lastCtx?.pressureAt('B') ?? 0;
      const bx = Math.abs(pA - pB) < 0.5 ? 120 : pA > pB ? 126 : 114;
      setAttrIfChanged(lsShuttle.ball, 'cx', String(bx));
    }
    // Grooves, drillings and pipes: their port's oil.
    for (const gr of grooves) fill(gr.el, oil.get(gr.port)!.color);
    for (const d of [...drills, ...pipes]) {
      setAttrIfChanged(d.core, 'stroke', (oil.get(d.port) ?? portOil(d.port)).color);
    }
  }

  return {
    el: g,
    setTarget(next, en = {}) {
      target = next;
      energized = en;
      // A lever the viewer can push starts its next push from where the spool's going.
      for (const e of [ends.left, ends.right]) {
        (e.lever as unknown as { setLeverPos?: (p: number) => void } | undefined)?.setLeverPos?.(
          next / SPOOL_SHIFT,
        );
      }
    },
    setPressed(p) {
      pressed = p;
    },
    setLands(next, t) {
      lands = next;
      tandem = Boolean(t);
      buildLands();
      draw();
    },
    update(dt, ctx) {
      lastCtx = ctx;
      shift = ctx ? ease(shift, target, dt, SHIFT_SPEED) : target;
      draw();
    },
  };
}

/** Lets the viewer take hold of a lever and push it: dragging its knob sideways moves the spool
 * the other way (the handle pivots above the rod), the whole travel over about 30 px. */
function grabLever(
  lever: SVGGElement,
  onLever: (pos: number, done: boolean) => void,
  live: () => boolean,
): void {
  lever.style.cursor = 'grab';
  lever.style.pointerEvents = 'auto';
  let drag: { x0: number; scale: number; pos0: number } | null = null;
  let pos = 0;
  const posAt = (clientX: number): number => {
    if (!drag) return pos;
    const dx = (clientX - drag.x0) / drag.scale;
    return Math.max(-1, Math.min(1, drag.pos0 - dx / 30));
  };
  const move = (e: PointerEvent): void => {
    if (!drag) return;
    pos = posAt(e.clientX);
    onLever(pos, false);
  };
  const up = (e: PointerEvent): void => {
    if (!drag) return;
    pos = posAt(e.clientX);
    drag = null;
    lever.style.cursor = 'grab';
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    onLever(pos, true);
  };
  const stop = (e: Event): void => {
    if (live()) e.stopPropagation();
  };
  // Keep the press from selecting or moving the component, or reaching the symbol's own click.
  lever.addEventListener('mousedown', stop);
  lever.addEventListener('click', stop);
  lever.addEventListener('pointerdown', (e) => {
    if (!live()) return;
    e.stopPropagation();
    e.preventDefault();
    const scale = lever.ownerSVGElement?.getScreenCTM()?.a || 1;
    drag = { x0: e.clientX, scale, pos0: pos };
    lever.style.cursor = 'grabbing';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
  // Where the valve put the lever (a detent, a solenoid's... ) is where the next drag starts.
  (lever as unknown as { setLeverPos?: (p: number) => void }).setLeverPos = (p) => {
    if (!drag) pos = p;
  };
}

/** Of the oil in several connected places, the one to show: the highest pressure, else any
 * that's flowing back to tank. */
function pick(list: Array<{ p: number; color: string; flowing: boolean }>): {
  p: number;
  color: string;
  flowing: boolean;
} {
  if (list.length === 0) return { p: 0, color: OIL_IDLE, flowing: false };
  const top = list.reduce((a, b) => (b.p > a.p ? b : a));
  if (top.p > PRESSURE_THRESHOLD) return top;
  return list.find((x) => x.flowing) ?? top;
}

// ---------------------------------------------------------------------------------------------
// The directional valves' layouts.

/** Spool travel each way from the centre (px): the lands' overlap plus the opening. */
export const SPOOL_SHIFT = 9;

const DRILL_TOP = 34;
const DRILL_BOT = 86;

/** 4/3 and 4/2: grooves T B P A T, so that the spool pushed right (by the left solenoid, as the
 * symbol's left box slides in) joins P→A and B→T. */
export function fourWaySpec(
  left: EndActuator,
  right: EndActuator,
  springLeft: boolean,
  springRight: boolean,
): SpoolSpec {
  return {
    grooves: [
      {
        x: 64,
        port: 'T',
        // The core passage from T across to the left tank groove, behind P's drilling.
        behind: true,
        drill: [
          [130, 90],
          [130, DRILL_BOT + 2],
          [64, DRILL_BOT + 2],
        ],
      },
      {
        x: 92,
        port: 'A',
        drill: [
          [110, 30],
          [110, DRILL_TOP],
          [92, DRILL_TOP],
        ],
      },
      {
        x: 120,
        port: 'P',
        drill: [
          [110, 90],
          [110, DRILL_BOT - 3],
          [120, DRILL_BOT - 3],
        ],
      },
      {
        x: 148,
        port: 'B',
        drill: [
          [130, 30],
          [130, DRILL_TOP],
          [148, DRILL_TOP],
        ],
      },
      {
        x: 176,
        port: 'T',
        drill: [
          [130, 90],
          [130, DRILL_BOT + 2],
          [176, DRILL_BOT + 2],
        ],
      },
    ],
    lands: fourWayLands('closed'),
    coreL: 40,
    coreR: 200,
    ports: [
      { port: 'A', x: 110, y: 20 },
      { port: 'B', x: 130, y: 20 },
      { port: 'P', x: 110, y: 100 },
      { port: 'T', x: 130, y: 100 },
    ],
    left,
    right,
    springLeft,
    springRight,
  };
}

/** The lands over the P groove and the two T grooves, so pushed right the spool joins P to A
 * (and B to T), pushed left P to B (A to T), with the grooves in the ports' order. For each
 * centre: overlapping their grooves (closed, tandem - whose drilling joins P to T in the middle),
 * all short of them (open), or the T lands short of theirs (float: A and B to tank). */
export function fourWayLands(center: 'closed' | 'tandem' | 'float' | 'open'): SpoolLand[] {
  const p = center === 'open' ? { l: 116, r: 124 } : { l: 110, r: 130 };
  const narrowT = center === 'open' || center === 'float';
  return [
    narrowT ? { l: 60, r: 68 } : { l: 54, r: 74 },
    p,
    narrowT ? { l: 172, r: 180 } : { l: 166, r: 186 },
  ];
}

/** 3/2: grooves for the two end ports either side of A, and two lands - one opening the right
 * groove to A as the spool's pushed right, the other closing the left one. Normally closed: T on
 * the left (open to A at rest), P on the right; normally open the other way round. */
export function threeWaySpec(left: EndActuator, normallyOpen: boolean): SpoolSpec {
  const [lp, rp] = normallyOpen ? ['P', 'T'] : ['T', 'P'];
  const drill = (port: string, x: number): Array<[number, number]> =>
    port === 'P'
      ? [
          [110, 90],
          [110, DRILL_BOT - 3],
          [x, DRILL_BOT - 3],
        ]
      : [
          [130, 90],
          [130, DRILL_BOT + 2],
          [x, DRILL_BOT + 2],
        ];
  return {
    grooves: [
      // Normally closed, T's drilling crosses P's: drawn behind it.
      { x: 92, port: lp, drill: drill(lp, 92), behind: lp === 'T' },
      {
        x: 120,
        port: 'A',
        drill: [
          [110, 30],
          [110, DRILL_TOP],
          [120, DRILL_TOP],
        ],
      },
      { x: 148, port: rp, drill: drill(rp, 148) },
    ],
    lands: [
      { l: 73, r: 93 },
      { l: 138, r: 158 },
    ],
    coreL: 40,
    coreR: 200,
    ports: [
      { port: 'A', x: 110, y: 20 },
      { port: 'P', x: 110, y: 100 },
      { port: 'T', x: 130, y: 100 },
    ],
    left,
    right: 'none',
    springLeft: false,
    springRight: left !== 'lever',
  };
}

/** 3/2's spool travel: the same as the 4-way valves'. */
export const SPOOL_SHIFT_32 = SPOOL_SHIFT;
