import type { Component, Probe, SimStepContext } from '../../core/types';
import {
  equivalentOrificeDiameter,
  orificeKFromRating,
  type HydElement,
} from '../../sim/hydraulics';
import { drawCheckCutaway, drawOneWayFcCutaway, drawThrottleCutaway } from '../cutaway/inline';
import { getSignal } from '../../sim/signals';
import { appState } from '../../app/AppState';
import { Modes } from '../../app/modes';
import { createPort, createPortLabel, createSvgEl } from '../shared/svgHelpers';
import { drawBallCheckSymbol } from '../shared/checkValveSymbol';
import {
  defaultOrificeSpec,
  orificeK,
  orificeSpecSnapshot,
  orificeSymbolText,
  restoreOrificeSpec,
} from './orificeSpec';
import { clearFlow, paintFlow, paintPaths } from './flowPaint';
import { FLOW_THRESHOLD } from '../../sim/pressureScale';
import { attachCutaway, symbolArtIn, type CutawayPart } from '../cutaway/attach';
import {
  SPOOL_SHIFT,
  SPOOL_SHIFT_32,
  drawSpoolCutaway,
  fourWayLands,
  fourWaySpec,
  threeWaySpec,
  type SpoolCutaway,
  type SpoolSpec,
} from '../cutaway/spoolCutaway';
import {
  INK,
  STROKE,
  adjustArrow,
  arrowLine,
  blocked,
  createHydShell,
  fmtBar,
  fmtFlow,
  hydComponentBase,
  line,
  nameSnapshot,
  path,
  readNum,
  restoreName,
  springH,
  type HydShell,
} from './base';
import { drawPressureSpool } from '../cutaway/pressureSpool';
import {
  drawCrossReliefCutaway,
  drawFlowControl3Cutaway,
  drawPilotCheckCutaway,
  drawShuttleCutaway,
} from '../cutaway/misc';

export const HYD_VALVE_43_TYPE = 'hydValve43';
export const HYD_VALVE_42_TYPE = 'hydValve42';
export const HYD_VALVE_32_TYPE = 'hydValve32';
export const HYD_CHECK_TYPE = 'hydCheck';
export const HYD_PILOT_CHECK_TYPE = 'hydPilotCheck';
export const HYD_THROTTLE_TYPE = 'hydThrottle';
export const HYD_ONE_WAY_FC_TYPE = 'hydOneWayFlowControl';
export const HYD_FLOW_CONTROL_TYPE = 'hydFlowControl';
export const HYD_FLOW_CONTROL_3_TYPE = 'hydFlowControl3';
export const HYD_REDUCING_TYPE = 'hydReducing';
export const HYD_COUNTERBALANCE_TYPE = 'hydCounterbalance';
export const HYD_SEQUENCE_TYPE = 'hydSequence';
export const HYD_VALVE_LS_TYPE = 'hydValveLS';
export const HYD_SHUTTLE_TYPE = 'hydShuttle';
export const HYD_PRESSURE_COMP_TYPE = 'hydPressureCompensator';
export const HYD_LS_BYPASS_COMP_TYPE = 'hydLsBypassCompensator';
export const HYD_CROSS_RELIEF_TYPE = 'hydCrossRelief';

/** Directional valves driven by named solenoids - also what project loading and the electrical
 * coil components use to pair coil names with valves. */
export const SOLENOID_VALVE_TYPES = new Set<string>([
  HYD_VALVE_43_TYPE,
  HYD_VALVE_42_TYPE,
  HYD_VALVE_32_TYPE,
  HYD_VALVE_LS_TYPE,
]);
/** Snapshot fields that hold a solenoid name on those valves. */
export const SOLENOID_KEY_FIELDS = ['key', 'keyLeft', 'keyRight'] as const;

/** Pressure drop (bar) at which a directional valve's nominal flow rating is quoted, per path. */
export const VALVE_RATING_DP = 5;

/** What one position (box) of a directional valve connects. */
export type CellKind = 'parallel' | 'cross' | 'closed' | 'tandem' | 'float' | 'open';

export const CENTER_OPTIONS: Array<{ value: CellKind; label: string }> = [
  { value: 'closed', label: 'Closed centre (all ports blocked)' },
  { value: 'tandem', label: 'Tandem centre (P→T, A/B blocked)' },
  { value: 'float', label: 'Float centre (A/B→T, P blocked)' },
  { value: 'open', label: 'Open centre (all connected)' },
];

const CELL = 40;
/** x of the cell that sits over the ports. */
const PORT_CELL_X = 100;
const BODY_Y = 40;

/** Flow paths of one valve position, as orifices between the valve's own ports. */
export function cellElements(kind: CellKind, k: number): HydElement[] {
  const o = (a: string, b: string, kk = k): HydElement => ({ kind: 'orifice', a, b, k: kk });
  switch (kind) {
    case 'parallel':
      return [o('P', 'A'), o('B', 'T')];
    case 'cross':
      return [o('P', 'B'), o('A', 'T')];
    case 'closed':
      return [];
    case 'tandem':
      return [o('P', 'T')];
    case 'float':
      return [o('A', 'T'), o('B', 'T')];
    case 'open':
      // All four ports meet in the middle of the box; each leg gets √2·k so that any
      // port-to-port path through two legs has the rated k.
      return ['P', 'A', 'B', 'T'].map((p) => o(p, '_C', k * Math.SQRT2));
  }
}

/** The drawn lines of one valve box, keyed by the flow path they show ("P>A" = from P to A,
 * matching cellElements' orifices), each drawn in that path's own direction. */
type CellPaths = Record<string, SVGElement[]>;

function drawCell(g: SVGElement, x0: number, kind: CellKind): CellPaths {
  const y0 = BODY_Y;
  g.appendChild(
    createSvgEl('rect', {
      x: x0,
      y: y0,
      width: CELL,
      height: CELL,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  const xa = x0 + 10;
  const xb = x0 + 30;
  const top = y0;
  const bot = y0 + CELL;
  switch (kind) {
    case 'parallel':
      return {
        'P>A': arrowLine(g, xa, bot, xa, top + 1),
        'B>T': arrowLine(g, xb, top, xb, bot - 1),
      };
    case 'cross':
      return {
        'P>B': arrowLine(g, xa, bot, xb, top + 1),
        'A>T': arrowLine(g, xa, top, xb, bot - 1),
      };
    case 'closed':
      blocked(g, xa, top, 1);
      blocked(g, xb, top, 1);
      blocked(g, xa, bot, -1);
      blocked(g, xb, bot, -1);
      return {};
    case 'tandem':
      blocked(g, xa, top, 1);
      blocked(g, xb, top, 1);
      return { 'P>T': [path(g, `M ${xa} ${bot} V ${bot - 12} H ${xb} V ${bot}`)] };
    case 'float': {
      blocked(g, xa, bot, -1);
      const fromA = path(g, `M ${xa} ${top} V ${top + 14} H ${xb}`);
      const fromB = line(g, xb, top, xb, top + 14);
      const toT = line(g, xb, top + 14, xb, bot);
      return { 'A>T': [fromA, toT], 'B>T': [fromB, toT] };
    }
    case 'open': {
      const mid = top + CELL / 2;
      const bar = line(g, xa, mid, xb, mid);
      bar.dataset.nodash = '1';
      return {
        'P>_C': [line(g, xa, bot, xa, mid), bar],
        'A>_C': [line(g, xa, top, xa, mid), bar],
        'B>_C': [line(g, xb, top, xb, mid), bar],
        'T>_C': [line(g, xb, bot, xb, mid), bar],
      };
    }
  }
}

function allCellEls(cells: CellPaths[]): SVGElement[] {
  return cells.flatMap((c) => Object.values(c).flat());
}

/**
 * Lights up the box currently over the ports with the solved flows: each open path in the
 * colour of the pressure it carries, dashes marching the way the oil actually moves through it
 * (against the printed arrow if it flows backwards). The other boxes go back to plain ink, and
 * so do any paths of the active box carrying nothing. The port leads show what enters/leaves.
 */
function paintValve(
  ctx: SimStepContext,
  cells: CellPaths[],
  active: number,
  elements: HydElement[],
  leads: Record<string, SVGElement[]>,
): void {
  cells.forEach((c, i) => {
    if (i !== active) clearFlow(Object.values(c).flat());
  });
  const cell = cells[active] ?? {};
  const items: Array<{ els: SVGElement[]; p: number; q: number }> = [];
  elements.forEach((e, i) => {
    if (e.kind !== 'orifice' && e.kind !== 'flowControl') return;
    const els = cell[`${e.a}>${e.b}`];
    if (!els) return;
    const q = ctx.elementValue(i);
    const pa = ctx.pressureAt(e.a);
    const pb = ctx.pressureAt(e.b);
    const p = Math.abs(q) >= FLOW_THRESHOLD ? (q >= 0 ? pa : pb) : Math.max(pa, pb);
    items.push({ els, p, q });
  });
  paintPaths(items);
  // Leads are drawn from the port into the valve body.
  for (const [port, els] of Object.entries(leads)) {
    paintFlow(els, ctx.pressureAt(port), -ctx.flowAt(port));
  }
}

/** ISO 1219's mark of a proportional (continuously positioning) valve: a line along the boxes
 * above them and one below, from `x0` to `x1`. */
function drawProportionalLines(g: SVGElement, x0: number, x1: number): void {
  for (const y of [BODY_Y - 5, BODY_Y + CELL + 5]) line(g, x0, y, x1, y, { 'stroke-width': 1.5 });
}

/** ISO single-winding solenoid on the end face at `edgeX`, its name above it. */
function drawSolenoid(g: SVGElement, edgeX: number, dir: 1 | -1, name: string): void {
  const w = 22;
  const y = BODY_Y + 2;
  const h = 18;
  const far = edgeX + dir * w;
  g.appendChild(
    createSvgEl('rect', {
      x: Math.min(edgeX, far),
      y,
      width: w,
      height: h,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  line(g, far, y + h, edgeX, y);
  const t = createSvgEl('text', {
    x: (edgeX + far) / 2,
    y: y - 5,
    'text-anchor': 'middle',
    'font-size': 11,
  });
  t.textContent = name;
  g.appendChild(t);
}

function drawSpring(g: SVGElement, edgeX: number, dir: 1 | -1, y = BODY_Y + 31): void {
  springH(g, edgeX, edgeX + dir * 22, y, 5);
}

/** Hand lever with detent: a lever arm off the end face plus a notched detent rod. */
function drawLever(g: SVGElement, edgeX: number, dir: 1 | -1, detent = true): void {
  line(g, edgeX, BODY_Y + 12, edgeX + dir * 10, BODY_Y + 12);
  line(g, edgeX + dir * 10, BODY_Y + 12, edgeX + dir * 22, BODY_Y - 2);
  g.appendChild(
    createSvgEl('circle', {
      cx: edgeX + dir * 22,
      cy: BODY_Y - 2,
      r: 3,
      fill: INK,
    }),
  );
  if (!detent) return;
  // Detent: a rod with notches.
  line(g, edgeX, BODY_Y + 30, edgeX + dir * 22, BODY_Y + 30, { 'stroke-width': 1.5 });
  for (const off of [7, 15]) {
    path(
      g,
      `M ${edgeX + dir * (off - 3)} ${BODY_Y + 30} L ${edgeX + dir * off} ${BODY_Y + 25} L ${edgeX + dir * (off + 3)} ${BODY_Y + 30}`,
      { 'stroke-width': 1.5 },
    );
  }
}

/** Lead lines from each port into the valve body, drawn port → body (into the valve). */
function drawValveLeads(g: SVGElement): Record<string, SVGElement[]> {
  const xa = PORT_CELL_X + 10;
  const xb = PORT_CELL_X + 30;
  return {
    A: [line(g, xa, 20, xa, BODY_Y)],
    B: [line(g, xb, 20, xb, BODY_Y)],
    P: [line(g, xa, 100, xa, BODY_Y + CELL)],
    T: [line(g, xb, 100, xb, BODY_Y + CELL)],
  };
}

/** Shared port setup: A, B on top, P, T underneath the cell at PORT_CELL_X. */
function makeValvePorts(shell: HydShell): Record<string, ReturnType<typeof createPort>> {
  const g = shell.g;
  const xa = PORT_CELL_X + 10;
  const xb = PORT_CELL_X + 30;
  createPortLabel(g, xa - 8, 24, 'A', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, xb + 8, 24, 'B', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, xa - 8, 102, 'P', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, xb + 8, 102, 'T', { anchor: 'start', fontSize: 10 });
  return {
    A: createPort(g, 'A', xa, 20, 'V'),
    B: createPort(g, 'B', xb, 20, 'V'),
    P: createPort(g, 'P', xa, 100, 'V'),
    T: createPort(g, 'T', xb, 100, 'V'),
  };
}

function nextFreeSolenoidKeys(count: number): string[] {
  const used = new Set<string>();
  for (const c of appState.components) {
    if (!SOLENOID_VALVE_TYPES.has(c.type)) continue;
    const snap = c.snapshot() as Record<string, unknown>;
    for (const field of SOLENOID_KEY_FIELDS) {
      const v = snap[field];
      if (typeof v === 'string' && v.trim()) used.add(v.trim().toUpperCase());
    }
  }
  const names: string[] = [];
  for (let n = 1; names.length < count; n++) {
    const name = `Y${n}`;
    if (used.has(name)) continue;
    used.add(name);
    names.push(name);
  }
  return names;
}

type Actuation = 'solenoid' | 'lever';

/** A valve's spool cutaway (cutaway/spoolCutaway.ts), rebuilt when its actuation or centre is
 * changed: one part for attachCutaway, the current spool inside it. */
interface SpoolHolder {
  part: CutawayPart;
  build(spec: SpoolSpec): void;
  /** Where the spool goes; drawn at once while stopped. */
  set(shift: number, energized?: { left?: boolean; right?: boolean }, pressed?: boolean): void;
}

/** A cutaway lever can be pushed while the simulation runs (or is paused). */
const leverLive = (): boolean => appState.mode !== Modes.STOP;

function spoolHolder(): SpoolHolder {
  const el = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  let cur: SpoolCutaway | null = null;
  let last: {
    shift: number;
    energized?: { left?: boolean; right?: boolean };
    pressed?: boolean;
  } = { shift: 0 };
  const apply = (): void => {
    if (!cur) return;
    cur.setTarget(last.shift, last.energized);
    cur.setPressed(Boolean(last.pressed));
    if (appState.mode === Modes.STOP) cur.update(0, null);
  };
  return {
    part: { el, update: (dt, ctx) => cur?.update(dt, ctx) },
    build(spec) {
      cur = drawSpoolCutaway(spec);
      el.replaceChildren(cur.el);
      apply();
      cur.update(0, null);
    },
    set(shift, energized, pressed) {
      last = { shift, energized, pressed };
      apply();
    },
  };
}

/** One line per flow path that is carrying oil, e.g. "P→A 14.2 L/min", in the direction it
 * actually flows. */
function valveInfo(ctx: SimStepContext, elements: HydElement[]): string[] {
  const lines: string[] = [];
  if (elements.some((e) => e.kind === 'orifice' && e.b === '_C')) {
    // Open centre: report what each port exchanges with the centre.
    for (const port of ['P', 'A', 'B', 'T']) {
      const q = ctx.flowAt(port);
      if (Math.abs(q) >= 0.005)
        lines.push(`${port} ${q < 0 ? 'in' : 'out'} ${fmtFlow(Math.abs(q))}`);
    }
    return lines;
  }
  elements.forEach((e, i) => {
    if (e.kind !== 'orifice' && e.kind !== 'flowControl') return;
    // The load-sensing signal path carries next to nothing; it isn't a working flow.
    if (e.a === 'LS' || e.b === 'LS') return;
    const q = ctx.elementValue(i);
    if (Math.abs(q) < 0.005) return;
    lines.push(`${q >= 0 ? `${e.a}→${e.b}` : `${e.b}→${e.a}`} ${fmtFlow(Math.abs(q))}`);
  });
  return lines;
}

/**
 * 4/3 directional valve, spring-centred with a solenoid at each end ("Y1" shifts it to the left
 * box: P→A, B→T; "Y2" to the right box: P→B, A→T) or hand-lever operated with detents (click
 * the left/right half of the symbol while simulating). The centre position is selectable.
 * Each flow path is an orifice rated `qNom` L/min at 5 bar.
 */
export function createHydValve43(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 240;
  const svgH = 120;
  const shell = createHydShell(compLayer, HYD_VALVE_43_TYPE, x, y, svgW, svgH, '4/3 valve', {
    x: 60,
    y: 38,
    w: 120,
    h: 44,
  });
  const slide = createSvgEl('g', { class: 'hydSpool' });
  shell.g.appendChild(slide);
  // The outline (and the grab area) follow the boxes as they slide; neutral is the rest.
  shell.followFrame(slide, 0, 0);
  const leads = drawValveLeads(shell.g);
  const ports = makeValvePorts(shell);
  shell.setInfoSide('right');
  let cells: CellPaths[] = [];

  // A proportional hand valve's lever: a slider over the symbol, shown while simulating (as the
  // load-sensing valve's - see app.css).
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '-100';
  slider.max = '100';
  slider.step = '5';
  slider.value = '0';
  slider.className = 'lsLever';
  slider.title =
    'Lever: right = P→A (the left box over the ports), left = P→B, middle = centre ' +
    '(double-click to centre)';
  for (const ev of ['mousedown', 'pointerdown', 'click', 'dblclick'] as const) {
    slider.addEventListener(ev, (e) => e.stopPropagation());
  }
  shell.el.appendChild(slider);

  const spool = spoolHolder();
  const [k1, k2] = nextFreeSolenoidKeys(2);
  let keyLeft = k1 ?? 'Y1';
  let keyRight = k2 ?? 'Y2';
  let center: CellKind = 'closed';
  let actuation: Actuation = 'solenoid';
  /** Switching (on/off, detents) or proportional (opening as far as the spool strokes). */
  let operation: 'onoff' | 'proportional' = 'onoff';
  /** Proportional solenoids: how far an energized one strokes the spool, %. */
  let solenoidStroke = 100;
  /** Proportional hand lever: back to the centre when let go (else it stays where it's left). */
  let springReturn = false;
  let qNom = 30;
  /** The spool: −1 = left box (P→A) fully in, 0 = centre, 1 = right box (P→B); proportional,
   * anywhere between. */
  let pos = 0;
  /** Where the solenoids drive a proportional spool to (it ramps there). */
  let solTarget = 0;
  let lastElements: HydElement[] = [];

  const proportional = (): boolean => operation === 'proportional';

  function draw(): void {
    slide.replaceChildren();
    cells = [
      drawCell(slide, 60, 'parallel'),
      drawCell(slide, 100, center),
      drawCell(slide, 140, 'cross'),
    ];
    if (actuation === 'solenoid') {
      drawSolenoid(slide, 60, -1, keyLeft);
      drawSolenoid(slide, 180, 1, keyRight);
      drawSpring(slide, 60, -1);
      drawSpring(slide, 180, 1);
    } else {
      // A proportional lever has no detents; with spring return, its centring springs.
      drawLever(slide, 60, -1, !proportional());
      if (proportional() && springReturn) {
        drawSpring(slide, 60, -1);
        drawSpring(slide, 180, 1);
      }
    }
    // Proportional: the two lines along the boxes.
    if (proportional()) drawProportionalLines(slide, 60, 180);
    slider.style.display = actuation === 'lever' && proportional() ? '' : 'none';
    const sol = actuation === 'solenoid';
    const spec = fourWaySpec(sol ? 'solenoid' : 'lever', sol ? 'solenoid' : 'none', true, true);
    spec.lands = fourWayLands(center === 'parallel' || center === 'cross' ? 'closed' : center);
    spec.tandem = center === 'tandem';
    // The cutaway's lever, pushed by hand: on/off into whichever of its three detents it's
    // nearest; proportional as far as it's pushed (back to the centre on letting go, with
    // spring return).
    spec.leverLive = leverLive;
    spec.onLever = (leverPos, done) => {
      if (proportional()) {
        setLever(done && springReturn ? 0 : -leverPos);
        return;
      }
      const next = leverPos > 0.4 ? -1 : leverPos < -0.4 ? 1 : 0;
      if (next !== pos) {
        pos = next;
        applyState();
      }
    };
    spool.build(spec);
    applyState();
  }
  function applyState(): void {
    slide.setAttribute('transform', `translate(${(-pos * CELL).toFixed(1)},0)`);
    // The left box (P→A) in: the spool pushed right, by the left solenoid.
    spool.set(-pos * SPOOL_SHIFT, {
      left: actuation === 'solenoid' && pos < -0.005,
      right: actuation === 'solenoid' && pos > 0.005,
    });
  }
  /** A proportional lever moved to `p` (−1 P→A … 1 P→B); the slider follows. */
  function setLever(p: number): void {
    pos = Math.max(-1, Math.min(1, p));
    slider.value = String(Math.round(-pos * 100));
    applyState();
  }
  draw();

  slider.addEventListener('input', () => setLever(-Number(slider.value) / 100));
  slider.addEventListener('dblclick', () => setLever(0));
  const letGo = (): void => {
    if (springReturn) setLever(0);
  };
  slider.addEventListener('change', letGo);
  slider.addEventListener('pointerup', letGo);

  shell.svg.addEventListener('mousedown', (e) => {
    if (actuation !== 'lever' || proportional() || appState.mode === Modes.STOP) return;
    e.stopPropagation();
    const rect = shell.svg.getBoundingClientRect();
    const left = e.clientX - rect.left < rect.width / 2;
    const target = left ? -1 : 1;
    pos = pos === target ? 0 : target;
    applyState();
  });

  const comp = hydComponentBase(shell, HYD_VALVE_43_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    // The spool's position, for the diagram recorder: when the valve was switched (and, if
    // proportional, how far).
    probes: (): Probe[] => [
      { key: 'spool', label: 'Spool (−1 left, 0 centre, 1 right)', unit: 'position', value: pos },
    ],
    recompute(): void {
      if (actuation !== 'solenoid') return;
      const l = keyLeft.trim() !== '' && getSignal(keyLeft);
      const r = keyRight.trim() !== '' && getSignal(keyRight);
      const full = proportional() ? solenoidStroke / 100 : 1;
      const next = l && !r ? -full : r && !l ? full : 0;
      solTarget = next;
      // Switching: at once; proportional: it ramps there over the next steps.
      if (!proportional() && next !== pos) {
        pos = next;
        applyState();
      }
    },
    hydElements(): HydElement[] {
      const open = Math.abs(pos);
      const k = orificeKFromRating(qNom, VALVE_RATING_DP) * (proportional() ? open : 1);
      lastElements =
        open < 0.005
          ? cellElements(center, orificeKFromRating(qNom, VALVE_RATING_DP))
          : cellElements(pos < 0 ? 'parallel' : 'cross', k);
      return lastElements;
    },
    step(dt: number, ctx: SimStepContext): void {
      if (actuation === 'solenoid' && proportional() && pos !== solTarget) {
        // A proportional solenoid's spool: across its whole stroke in about 0.2 s.
        const d = solTarget - pos;
        pos += Math.sign(d) * Math.min(Math.abs(d), dt * 5);
        applyState();
      }
      const lines = valveInfo(ctx, lastElements);
      const pct = Math.round(Math.abs(pos) * 100);
      if (proportional() && pct > 0) lines.unshift(`${pos < 0 ? 'P→A' : 'P→B'} open ${pct} %`);
      shell.setInfo(lines);
      paintValve(ctx, cells, pos < -0.005 ? 0 : pos > 0.005 ? 2 : 1, lastElements, leads);
    },
    snapshot: () => ({
      ...nameSnapshot(shell),
      keyLeft,
      keyRight,
      center,
      actuation,
      operation,
      solenoidStroke,
      springReturn,
      qNom,
    }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      if (typeof data.keyLeft === 'string') keyLeft = data.keyLeft;
      if (typeof data.keyRight === 'string') keyRight = data.keyRight;
      if (CENTER_OPTIONS.some((o) => o.value === data.center)) center = data.center as CellKind;
      if (data.actuation === 'solenoid' || data.actuation === 'lever') actuation = data.actuation;
      if (data.operation === 'onoff' || data.operation === 'proportional') {
        operation = data.operation;
      }
      solenoidStroke = readNum(data, 'solenoidStroke', solenoidStroke, 1, 100);
      if (typeof data.springReturn === 'boolean') springReturn = data.springReturn;
      qNom = readNum(data, 'qNom', qNom, 0.1, 2000);
      if (!proportional()) pos = Math.round(pos);
      draw();
    },
    reset(): void {
      pos = 0;
      solTarget = 0;
      slider.value = '0';
      applyState();
      shell.setInfo([]);
      clearFlow([...allCellEls(cells), ...Object.values(leads).flat()]);
    },
  });
  attachCutaway(comp, shell.g, spool.part, () => [...symbolArtIn(shell.g)]);
  return comp;
}

/**
 * 4/2 directional valve: single solenoid with spring return (at rest P→B, A→T; energized P→A,
 * B→T) or hand lever with detent (click to toggle while simulating).
 */
export function createHydValve42(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 240;
  const svgH = 120;
  const shell = createHydShell(compLayer, HYD_VALVE_42_TYPE, x, y, svgW, svgH, '4/2 valve', {
    x: 60,
    y: 38,
    w: 80,
    h: 44,
  });
  const slide = createSvgEl('g', { class: 'hydSpool' });
  shell.g.appendChild(slide);
  // The outline (and the grab area) follow the boxes as they slide; at rest they sit one box left.
  shell.followFrame(slide, -CELL, 0);
  const leads = drawValveLeads(shell.g);
  const ports = makeValvePorts(shell);
  shell.setInfoSide('right');
  let cells: CellPaths[] = [];

  const spool = spoolHolder();
  let key = nextFreeSolenoidKeys(1)[0] ?? 'Y1';
  let actuation: Actuation = 'solenoid';
  let qNom = 30;
  /** true = left box (P→A, B→T) over the ports. */
  let shifted = false;
  let lastElements: HydElement[] = [];

  function draw(): void {
    slide.replaceChildren();
    // Boxes sit at 100 (left, shifted) and 140 (right, rest); at rest the whole slide is moved
    // left one box so the rest box is over the ports.
    cells = [drawCell(slide, 100, 'parallel'), drawCell(slide, 140, 'cross')];
    if (actuation === 'solenoid') {
      drawSolenoid(slide, 100, -1, key);
      drawSpring(slide, 180, 1, BODY_Y + 20);
    } else {
      drawLever(slide, 100, -1);
    }
    const sol = actuation === 'solenoid';
    spool.build({
      ...fourWaySpec(sol ? 'solenoid' : 'lever', 'none', false, sol),
      // The cutaway's lever, pushed by hand: over to the right shifts it, back to the left resets.
      leverLive,
      onLever: (pos) => {
        if (pos > 0 !== shifted) {
          shifted = pos > 0;
          applyState();
        }
      },
    });
    applyState();
  }
  function applyState(): void {
    slide.setAttribute('transform', `translate(${shifted ? 0 : -CELL},0)`);
    // At rest the spring holds the spool left (P→B, A→T); shifted it's pushed right.
    spool.set((shifted ? 1 : -1) * SPOOL_SHIFT, {
      left: actuation === 'solenoid' && shifted,
    });
  }
  draw();

  shell.svg.addEventListener('mousedown', (e) => {
    if (actuation !== 'lever' || appState.mode === Modes.STOP) return;
    e.stopPropagation();
    shifted = !shifted;
    applyState();
  });

  const comp = hydComponentBase(shell, HYD_VALVE_42_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    // The spool's position, for the diagram recorder: when the valve was switched.
    probes: (): Probe[] => [
      { key: 'spool', label: 'Spool (1 shifted)', unit: 'position', value: shifted ? 1 : 0 },
    ],
    recompute(): void {
      if (actuation !== 'solenoid') return;
      const next = key.trim() !== '' && getSignal(key);
      if (next !== shifted) {
        shifted = next;
        applyState();
      }
    },
    hydElements(): HydElement[] {
      const k = orificeKFromRating(qNom, VALVE_RATING_DP);
      lastElements = cellElements(shifted ? 'parallel' : 'cross', k);
      return lastElements;
    },
    step(_dt: number, ctx: SimStepContext): void {
      shell.setInfo(valveInfo(ctx, lastElements));
      paintValve(ctx, cells, shifted ? 0 : 1, lastElements, leads);
    },
    snapshot: () => ({ ...nameSnapshot(shell), key, actuation, qNom }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      if (typeof data.key === 'string') key = data.key;
      if (data.actuation === 'solenoid' || data.actuation === 'lever') actuation = data.actuation;
      qNom = readNum(data, 'qNom', qNom, 0.1, 2000);
      draw();
    },
    reset(): void {
      shifted = false;
      applyState();
      shell.setInfo([]);
      clearFlow([...allCellEls(cells), ...Object.values(leads).flat()]);
    },
  });
  attachCutaway(comp, shell.g, spool.part, symbolArtIn(shell.g));
  return comp;
}

/** How a 3/2 valve is shifted: by hand (lever with detent), a solenoid, or mechanically by a
 * roller pressed by a cylinder's cam - a sensor position on a cylinder (its signal). */
export type Actuation32 = 'lever' | 'solenoid' | 'roller';

/** One box of a 3/2 valve: P→A with T blocked, or A→T with P blocked. */
function drawCell32(g: SVGElement, x0: number, kind: 'pa' | 'at'): CellPaths {
  const y0 = BODY_Y;
  g.appendChild(
    createSvgEl('rect', {
      x: x0,
      y: y0,
      width: CELL,
      height: CELL,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  const xa = x0 + 10;
  const xb = x0 + 30;
  const top = y0;
  const bot = y0 + CELL;
  if (kind === 'pa') {
    blocked(g, xb, bot, -1);
    return { 'P>A': arrowLine(g, xa, bot, xa, top + 1) };
  }
  blocked(g, xa, bot, -1);
  return { 'A>T': arrowLine(g, xa, top, xb, bot - 1) };
}

/** Roller lever (mechanical actuation) on the end face at `edgeX`, drawn as PneuGineer draws
 * it: two arms out to a roller (two rings), the sensor that presses it named above, and the
 * cylinder's cam - a solid wedge touching the roller - shown while it presses it. Returns the
 * cam. */
function drawRoller(g: SVGElement, edgeX: number, dir: 1 | -1, name: string): SVGElement {
  const cy = BODY_Y + CELL / 2;
  const reach = edgeX + dir * 26;
  const cx = reach + dir * 4;
  const r = 10;
  line(g, edgeX, cy - 6, reach, cy - 6);
  line(g, edgeX, cy + 6, reach, cy + 6);
  for (const radius of [r, 4]) {
    g.appendChild(
      createSvgEl('circle', {
        cx,
        cy,
        r: radius,
        fill: '#fff',
        stroke: INK,
        'stroke-width': STROKE,
      }),
    );
  }
  const t = createSvgEl('text', { x: cx, y: cy - 15, 'text-anchor': 'middle', 'font-size': 11 });
  t.textContent = name || '?';
  g.appendChild(t);
  const tip = cx + dir * (r + 1);
  const cam = createSvgEl('path', {
    d: `M ${tip} ${cy} L ${tip + dir * 14} ${cy - 8} L ${tip + dir * 14} ${cy + 8} Z`,
    fill: INK,
    class: 'hydRollerCam',
  });
  cam.style.display = 'none';
  g.appendChild(cam);
  return cam;
}

/**
 * 3/2 directional valve - three ports (P, A, T), two positions - for a single-acting cylinder:
 * one position feeds the cylinder (P→A, T blocked), the other lets it return to tank (A→T, P
 * blocked). Normally closed (at rest A→T) or normally open (at rest P→A). Shifted by a hand
 * lever with detent (click while simulating), a solenoid with spring return, or a roller with
 * spring return, pressed while a cylinder sensor's signal is on (e.g. "A1" at a rod position).
 */
export function createHydValve32(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 240;
  const svgH = 120;
  const shell = createHydShell(compLayer, HYD_VALVE_32_TYPE, x, y, svgW, svgH, '3/2 valve', {
    x: 60,
    y: 38,
    w: 80,
    h: 44,
  });
  const slide = createSvgEl('g', { class: 'hydSpool' });
  shell.g.appendChild(slide);
  shell.followFrame(slide, -CELL, 0);
  const g = shell.g;
  const xa = PORT_CELL_X + 10;
  const xb = PORT_CELL_X + 30;
  const leads: Record<string, SVGElement[]> = {
    A: [line(g, xa, 20, xa, BODY_Y)],
    P: [line(g, xa, 100, xa, BODY_Y + CELL)],
    T: [line(g, xb, 100, xb, BODY_Y + CELL)],
  };
  createPortLabel(g, xa - 8, 24, 'A', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, xa - 8, 102, 'P', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, xb + 8, 102, 'T', { anchor: 'start', fontSize: 10 });
  const ports = {
    A: createPort(g, 'A', xa, 20, 'V'),
    P: createPort(g, 'P', xa, 100, 'V'),
    T: createPort(g, 'T', xb, 100, 'V'),
  };
  shell.setInfoSide('right');
  let cells: CellPaths[] = [];
  /** The cylinder's cam on the roller, shown while it presses it. */
  let cam: SVGElement | null = null;
  const spool = spoolHolder();

  let key = nextFreeSolenoidKeys(1)[0] ?? 'Y1';
  /** The sensor (cylinder position signal) that presses the roller. */
  let sensorKey = '';
  let actuation: Actuation32 = 'solenoid';
  /** Normally closed: at rest A→T (cylinder vents); normally open: at rest P→A. */
  let normally: 'closed' | 'open' = 'closed';
  let qNom = 30;
  /** true = shifted: the left box over the ports. */
  let shifted = false;
  let lastElements: HydElement[] = [];

  const shiftedKind = (): 'pa' | 'at' => (normally === 'closed' ? 'pa' : 'at');
  const restKind = (): 'pa' | 'at' => (normally === 'closed' ? 'at' : 'pa');

  function draw(): void {
    slide.replaceChildren();
    cells = [drawCell32(slide, 100, shiftedKind()), drawCell32(slide, 140, restKind())];
    cam = null;
    if (actuation === 'solenoid') drawSolenoid(slide, 100, -1, key);
    else if (actuation === 'roller') cam = drawRoller(slide, 100, -1, sensorKey);
    else drawLever(slide, 100, -1);
    // A spring returns it, except the lever's detent, which holds it where it was put.
    if (actuation !== 'lever') drawSpring(slide, 180, 1, BODY_Y + 20);
    shell.setDefaultName(
      actuation === 'solenoid'
        ? '3/2 solenoid valve'
        : actuation === 'roller'
          ? '3/2 roller valve'
          : '3/2 hand valve',
    );
    spool.build({
      ...threeWaySpec(actuation, normally === 'open'),
      // The cutaway's lever, pushed by hand: over to the right shifts it.
      leverLive,
      onLever: (pos) => {
        if (actuation === 'lever' && pos > 0.5 !== shifted) {
          shifted = pos > 0.5;
          applyState();
        }
      },
    });
    applyState();
  }
  function applyState(): void {
    slide.setAttribute('transform', `translate(${shifted ? 0 : -CELL},0)`);
    // The cylinder's cam sits on the roller while it holds the valve shifted.
    if (cam) cam.style.display = shifted ? '' : 'none';
    spool.set(
      shifted ? SPOOL_SHIFT_32 : 0,
      { left: actuation === 'solenoid' && shifted },
      actuation === 'roller' && shifted,
    );
  }
  draw();

  shell.svg.addEventListener('mousedown', (e) => {
    if (actuation !== 'lever' || appState.mode === Modes.STOP) return;
    e.stopPropagation();
    shifted = !shifted;
    applyState();
  });

  const comp = hydComponentBase(shell, HYD_VALVE_32_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    // The spool's position, for the diagram recorder: when the valve was switched.
    probes: (): Probe[] => [
      { key: 'spool', label: 'Spool (1 shifted)', unit: 'position', value: shifted ? 1 : 0 },
    ],
    recompute(): void {
      if (actuation === 'lever') return;
      const signal = actuation === 'solenoid' ? key : sensorKey;
      const next = signal.trim() !== '' && getSignal(signal.trim());
      if (next !== shifted) {
        shifted = next;
        applyState();
      }
    },
    hydElements(): HydElement[] {
      const k = orificeKFromRating(qNom, VALVE_RATING_DP);
      const kind = shifted ? shiftedKind() : restKind();
      lastElements = [
        kind === 'pa'
          ? { kind: 'orifice', a: 'P', b: 'A', k }
          : { kind: 'orifice', a: 'A', b: 'T', k },
      ];
      return lastElements;
    },
    step(_dt: number, ctx: SimStepContext): void {
      shell.setInfo(valveInfo(ctx, lastElements));
      paintValve(ctx, cells, shifted ? 0 : 1, lastElements, leads);
    },
    snapshot: () => ({ ...nameSnapshot(shell), actuation, key, sensorKey, normally, qNom }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      if (typeof data.key === 'string') key = data.key;
      if (typeof data.sensorKey === 'string') sensorKey = data.sensorKey;
      if (
        data.actuation === 'solenoid' ||
        data.actuation === 'lever' ||
        data.actuation === 'roller'
      )
        actuation = data.actuation;
      if (data.normally === 'closed' || data.normally === 'open') normally = data.normally;
      qNom = readNum(data, 'qNom', qNom, 0.1, 2000);
      draw();
    },
    reset(): void {
      shifted = false;
      applyState();
      shell.setInfo([]);
      clearFlow([...allCellEls(cells), ...Object.values(leads).flat()]);
    },
  });
  attachCutaway(comp, shell.g, spool.part, symbolArtIn(shell.g));
  return comp;
}

/** Two-port inline valve layout: IN at the bottom, OUT at the top, 60 px apart. */
function inlinePorts(g: SVGElement, cx: number): Record<string, ReturnType<typeof createPort>> {
  return {
    IN: createPort(g, 'IN', cx, 70, 'V'),
    OUT: createPort(g, 'OUT', cx, 10, 'V'),
  };
}

function throughInfo(ctx: SimStepContext, q: number): string[] {
  if (Math.abs(q) < 0.005) return [];
  return [`Q ${fmtFlow(q)}`, `Δp ${fmtBar(ctx.pressureAt('IN') - ctx.pressureAt('OUT'))}`];
}

/** Spring-loaded check valve: free flow IN → OUT once the cracking pressure is exceeded. */
export function createHydCheck(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 40;
  const svgH = 80;
  const shell = createHydShell(compLayer, HYD_CHECK_TYPE, x, y, svgW, svgH, 'Check valve', {
    x: 6,
    y: 24,
    w: 28,
    h: 32,
  });
  const g = shell.g;
  const glyph = drawBallCheckSymbol(g, 20, 40, 'vertical', 1, 0.8);
  // Both leads drawn in the free-flow direction, IN (bottom) → OUT (top).
  const inLead = [line(g, 20, 70, 20, glyph.inPoint.y, { 'stroke-width': 2.4 })];
  const outLead = [line(g, glyph.outPoint.x, glyph.outPoint.y, 20, 10, { 'stroke-width': 2.4 })];
  const ports = inlinePorts(g, 20);
  shell.setInfoSide('right');
  let crack = 0.5;
  const comp = hydComponentBase(shell, HYD_CHECK_TYPE, x, y, svgW, svgH, ports);
  const art = symbolArtIn(g);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'check', a: 'IN', b: 'OUT', crack, k: orificeKFromRating(40, 2) },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      shell.setInfo(throughInfo(ctx, q));
      paintFlow(inLead, ctx.pressureAt('IN'), q);
      paintFlow(outLead, ctx.pressureAt('OUT'), q);
    },
    snapshot: () => ({ ...nameSnapshot(shell), crack }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      crack = readNum(data, 'crack', crack, 0, 50);
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...inLead, ...outLead]);
    },
  });
  attachCutaway(comp, g, drawCheckCutaway(), art);
  return comp;
}

/**
 * Pilot-operated check valve (load-holding valve): free flow A → B; B → A only while the pilot
 * pressure at X, times the pilot ratio, exceeds the load pressure at B.
 */
export function createHydPilotCheck(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 80;
  const svgH = 80;
  const shell = createHydShell(
    compLayer,
    HYD_PILOT_CHECK_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Pilot-operated check valve',
    { x: 10, y: 20, w: 50, h: 40 },
  );
  const g = shell.g;
  const glyph = drawBallCheckSymbol(g, 40, 40, 'vertical', 1, 0.8);
  // Leads drawn in the free-flow direction, A (bottom) → B (top).
  const aLead = [line(g, 40, 70, 40, glyph.inPoint.y, { 'stroke-width': 2.4 })];
  const bLead = [line(g, glyph.outPoint.x, glyph.outPoint.y, 40, 10, { 'stroke-width': 2.4 })];
  const pilotLine = [
    path(g, 'M 10 50 H 22 V 38 H 32', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  pilotLine[0]!.dataset.nodash = '1';
  createPortLabel(g, 47, 72, 'A', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 47, 16, 'B', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 8, 62, 'X', { anchor: 'middle', fontSize: 10 });
  const ports = {
    A: createPort(g, 'A', 40, 70, 'V'),
    B: createPort(g, 'B', 40, 10, 'V'),
    X: createPort(g, 'X', 10, 50, 'H', { isPilot: true, pilotDir: -1 }),
  };
  shell.setInfoSide('right');
  let ratio = 4;
  const comp = hydComponentBase(shell, HYD_PILOT_CHECK_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      {
        kind: 'pilotCheck',
        a: 'A',
        b: 'B',
        x: 'X',
        crack: 0.5,
        ratio,
        k: orificeKFromRating(40, 2),
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      shell.setInfo(Math.abs(q) >= 0.005 ? [`Q ${fmtFlow(q)}`] : []);
      paintFlow(aLead, ctx.pressureAt('A'), q);
      paintFlow(bLead, ctx.pressureAt('B'), q);
      paintFlow(pilotLine, ctx.pressureAt('X'), 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), ratio }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      ratio = readNum(data, 'ratio', ratio, 1, 20);
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...aLead, ...bLead, ...pilotLine]);
    },
  });
  attachCutaway(comp, g, drawPilotCheckCutaway(), symbolArtIn(g));
  return comp;
}

function drawThrottle(g: SVGElement, cx: number, cy: number): void {
  path(g, `M ${cx - 9} ${cy - 13} Q ${cx - 1} ${cy} ${cx - 9} ${cy + 13}`);
  path(g, `M ${cx + 9} ${cy - 13} Q ${cx + 1} ${cy} ${cx + 9} ${cy + 13}`);
}

/** Adjustable throttle (needle valve): a sharp-edged orifice of the set diameter, both ways. */
export function createHydThrottle(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 40;
  const svgH = 80;
  const shell = createHydShell(compLayer, HYD_THROTTLE_TYPE, x, y, svgW, svgH, 'Throttle valve', {
    x: 4,
    y: 22,
    w: 32,
    h: 36,
  });
  const g = shell.g;
  // Two halves drawn IN (bottom) → OUT (top), so the drop across the orifice shows.
  const inHalf = [line(g, 20, 70, 20, 40)];
  const outHalf = [line(g, 20, 40, 20, 10)];
  drawThrottle(g, 20, 40);
  adjustArrow(g, 20, 40, 14);
  const ports = inlinePorts(g, 20);
  shell.setInfoSide('right');
  // Left of the symbol: the readouts take the right.
  const dText = createSvgEl('text', { x: -2, y: 44, 'font-size': 10, 'text-anchor': 'end' });
  g.appendChild(dText);
  const spec = defaultOrificeSpec();
  function refresh(): void {
    dText.textContent = orificeSymbolText(spec);
  }
  refresh();
  const comp = hydComponentBase(shell, HYD_THROTTLE_TYPE, x, y, svgW, svgH, ports);
  const art = symbolArtIn(g);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [{ kind: 'orifice', a: 'IN', b: 'OUT', k: orificeK(spec) }],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      shell.setInfo(throughInfo(ctx, q));
      paintFlow(inHalf, ctx.pressureAt('IN'), q);
      paintFlow(outHalf, ctx.pressureAt('OUT'), q);
    },
    snapshot: () => ({ ...nameSnapshot(shell), ...orificeSpecSnapshot(spec) }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      restoreOrificeSpec(spec, data);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...inHalf, ...outHalf]);
    },
  });
  // The needle out as far as the orifice's equivalent bore (wide open at 6 mm).
  const opening = (): number => equivalentOrificeDiameter(orificeK(spec)) / 6;
  attachCutaway(comp, g, drawThrottleCutaway(opening), art);
  return comp;
}

/** One-way flow control: throttled IN (top) → OUT (bottom), free flow OUT → IN through the
 * bypass check. */
export function createHydOneWayFlowControl(
  compLayer: HTMLElement,
  x: number,
  y: number,
): Component {
  const svgW = 80;
  const svgH = 80;
  const shell = createHydShell(
    compLayer,
    HYD_ONE_WAY_FC_TYPE,
    x,
    y,
    svgW,
    svgH,
    'One-way flow control',
    { x: 4, y: 14, w: 66, h: 52 },
  );
  const g = shell.g;
  // Throttled path drawn IN (top) → OUT (bottom), in two halves either side of the orifice.
  const inHalf = [line(g, 20, 10, 20, 40)];
  const outHalf = [line(g, 20, 40, 20, 70)];
  drawThrottle(g, 20, 40);
  adjustArrow(g, 20, 40, 14);
  // Free flow upwards (OUT → IN) through the check; the bypass is drawn in that direction.
  const glyph = drawBallCheckSymbol(g, 52, 40, 'vertical', 1, 0.6);
  const bypassOut = [
    path(g, 'M 20 62 H 52 V 54'),
    line(g, 52, 54, 52, Math.max(glyph.inPoint.y, glyph.outPoint.y)),
  ];
  const bypassIn = [
    line(g, 52, Math.min(glyph.inPoint.y, glyph.outPoint.y), 52, 26),
    path(g, 'M 52 26 V 18 H 20'),
  ];
  // IN on top, OUT underneath: throttled flow runs downwards, which is meter-out for a
  // cylinder drawn above its valve.
  const ports = {
    IN: createPort(g, 'IN', 20, 10, 'V'),
    OUT: createPort(g, 'OUT', 20, 70, 'V'),
  };
  shell.setInfoSide('right');
  const dText = createSvgEl('text', { x: 62, y: 78, 'font-size': 10 });
  g.appendChild(dText);
  const spec = defaultOrificeSpec();
  function refresh(): void {
    dText.textContent = orificeSymbolText(spec);
  }
  refresh();
  const comp = hydComponentBase(shell, HYD_ONE_WAY_FC_TYPE, x, y, svgW, svgH, ports);
  const art = symbolArtIn(g);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'orifice', a: 'IN', b: 'OUT', k: orificeK(spec) },
      { kind: 'check', a: 'OUT', b: 'IN', crack: 0.5, k: orificeKFromRating(40, 2) },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const qThrottle = ctx.elementValue(0);
      const qBypass = ctx.elementValue(1);
      shell.setInfo(throughInfo(ctx, qThrottle - qBypass));
      const pIn = ctx.pressureAt('IN');
      const pOut = ctx.pressureAt('OUT');
      paintFlow(inHalf, pIn, qThrottle);
      paintFlow(outHalf, pOut, qThrottle);
      paintFlow(bypassOut, pOut, qBypass);
      paintFlow(bypassIn, pIn, qBypass);
    },
    snapshot: () => ({ ...nameSnapshot(shell), ...orificeSpecSnapshot(spec) }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      restoreOrificeSpec(spec, data);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...inHalf, ...outHalf, ...bypassOut, ...bypassIn]);
    },
  });
  const opening = (): number => equivalentOrificeDiameter(orificeK(spec)) / 6;
  attachCutaway(comp, g, drawOneWayFcCutaway(opening), art);
  return comp;
}

/**
 * Pressure-compensated 3-way flow control valve: the set flow goes on IN → OUT, whatever the
 * load pressure; a compensator lets the rest of the inlet flow go to tank (T), holding the inlet
 * only its setting (a few bar) above the outlet - so a fixed pump works at the load's pressure
 * plus that, not at its relief valve's, unlike with a 2-way valve. The inlet must take the
 * whole of the pump's flow (one per pump).
 */
export function createHydFlowControl3(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 120;
  const svgH = 100;
  const shell = createHydShell(
    compLayer,
    HYD_FLOW_CONTROL_3_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Flow control valve, 3-way (pressure compensated)',
    { x: 14, y: 18, w: 92, h: 64 },
  );
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 18,
      y: 22,
      width: 84,
      height: 56,
      fill: 'none',
      stroke: INK,
      'stroke-width': 1,
      'stroke-dasharray': '6 4',
    }),
  );
  // The controlled path IN (bottom) → OUT (top) through the throttle; the bypass from the inlet
  // to T through the compensator.
  const inHalf = [line(g, 40, 90, 40, 46)];
  const outHalf = [line(g, 40, 46, 40, 10)];
  drawThrottle(g, 40, 46);
  adjustArrow(g, 40, 46, 12);
  const bypass = [path(g, 'M 40 66 H 90 V 90')];
  // The compensator: a box on the bypass with its flow arrow, spring, and pilot from the outlet.
  g.appendChild(
    createSvgEl('rect', {
      x: 80,
      y: 38,
      width: 20,
      height: 22,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  arrowLine(g, 90, 58, 90, 40);
  springH(g, 100, 110, 49, 4);
  const pilot = [path(g, 'M 40 28 H 90 V 38', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 })];
  pilot[0]!.dataset.nodash = '1';
  line(g, 90, 60, 90, 66);
  createPortLabel(g, 47, 96, 'IN', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 47, 14, 'OUT', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 97, 96, 'T', { anchor: 'start', fontSize: 10 });
  const ports = {
    IN: createPort(g, 'IN', 40, 90, 'V'),
    OUT: createPort(g, 'OUT', 40, 10, 'V'),
    T: createPort(g, 'T', 90, 90, 'V'),
  };
  shell.setInfoSide('right');
  const qText = createSvgEl('text', { x: 50, y: 40, 'font-size': 10 });
  g.appendChild(qText);
  let qSet = 10;
  /** Bar the compensator holds the inlet above the outlet. */
  let setting = 8;
  let qNom = 60;
  function refresh(): void {
    qText.textContent = `${qSet} L/min`;
  }
  refresh();
  const comp = hydComponentBase(shell, HYD_FLOW_CONTROL_3_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'flowControl', a: 'IN', b: 'OUT', q: qSet, dpMin: 3 },
      {
        kind: 'sequence',
        a: 'IN',
        b: 'T',
        x: 'OUT',
        set: setting,
        k: orificeKFromRating(qNom, VALVE_RATING_DP),
        band: 2,
        check: false,
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      const qT = Math.max(0, ctx.elementValue(1));
      const lines = throughInfo(ctx, q);
      if (qT >= 0.005) lines.push(`to T ${fmtFlow(qT)}`);
      shell.setInfo(lines);
      paintFlow(inHalf, ctx.pressureAt('IN'), q);
      paintFlow(outHalf, ctx.pressureAt('OUT'), q);
      paintFlow(bypass, ctx.pressureAt('IN'), qT);
      paintFlow(pilot, ctx.pressureAt('OUT'), 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), qSet, setting, qNom }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      qSet = readNum(data, 'qSet', qSet, 0, 2000);
      setting = readNum(data, 'setting', setting, 1, 100);
      qNom = readNum(data, 'qNom', qNom, 0.5, 2000);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...inHalf, ...outHalf, ...bypass, ...pilot]);
    },
  });
  // The cutaway view: the throttle's needle, and the compensator's spool opening the bypass to
  // T as far as it must to hold the inlet the setting above the outlet.
  const opening = (): number => Math.min(1, Math.max(0.15, qSet / 25));
  attachCutaway(
    comp,
    g,
    drawFlowControl3Cutaway(opening, (ctx) => {
      const qT = ctx.elementValue(1);
      return qT > FLOW_THRESHOLD ? Math.min(1, 0.3 + qT / Math.max(1, qNom)) : 0;
    }),
    [...symbolArtIn(g), qText],
  );
  return comp;
}

/**
 * Pressure-compensated 2-way flow control valve: holds the set flow IN → OUT regardless of load
 * pressure, as long as at least a few bar are available across it. Optional bypass check for
 * free reverse flow.
 */
export function createHydFlowControl(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 80;
  const svgH = 80;
  const shell = createHydShell(
    compLayer,
    HYD_FLOW_CONTROL_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Flow control valve (pressure compensated)',
    { x: 14, y: 16, w: 62, h: 48 },
  );
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 18,
      y: 20,
      width: 44,
      height: 40,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Controlled path drawn IN (bottom) → OUT (top), in two halves.
  const inHalf = [line(g, 40, 70, 40, 40)];
  const outHalf = [line(g, 40, 40, 40, 10)];
  drawThrottle(g, 40, 40);
  adjustArrow(g, 40, 40, 12);
  // Compensator: a short arrow beside the throttle.
  arrowLine(g, 26, 52, 26, 30);
  const bypassG = createSvgEl('g');
  g.appendChild(bypassG);
  const ports = inlinePorts(g, 40);
  shell.setInfoSide('right');
  const qText = createSvgEl('text', { x: 64, y: 16, 'font-size': 10 });
  g.appendChild(qText);
  let qSet = 5;
  let bypass = false;
  // Bypass drawn in its free-flow direction, OUT (top) → IN (bottom).
  let bypassOut: SVGElement[] = [];
  let bypassIn: SVGElement[] = [];
  function refresh(): void {
    qText.textContent = `${qSet} L/min`;
    bypassG.replaceChildren();
    bypassOut = [];
    bypassIn = [];
    if (bypass) {
      const glyph = drawBallCheckSymbol(bypassG, 72, 40, 'vertical', -1, 0.6);
      bypassOut = [
        path(bypassG, 'M 40 14 H 72 V 26'),
        line(bypassG, 72, 26, 72, Math.min(glyph.inPoint.y, glyph.outPoint.y)),
      ];
      bypassIn = [
        line(bypassG, 72, Math.max(glyph.inPoint.y, glyph.outPoint.y), 72, 54),
        path(bypassG, 'M 72 54 V 66 H 40'),
      ];
    }
  }
  refresh();
  const comp = hydComponentBase(shell, HYD_FLOW_CONTROL_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements(): HydElement[] {
      const els: HydElement[] = [{ kind: 'flowControl', a: 'IN', b: 'OUT', q: qSet, dpMin: 3 }];
      if (bypass) {
        els.push({ kind: 'check', a: 'OUT', b: 'IN', crack: 0.5, k: orificeKFromRating(40, 2) });
      }
      return els;
    },
    step(_dt: number, ctx: SimStepContext): void {
      const qMain = ctx.elementValue(0);
      const qBypass = bypass ? ctx.elementValue(1) : 0;
      shell.setInfo(throughInfo(ctx, qMain - qBypass));
      const pIn = ctx.pressureAt('IN');
      const pOut = ctx.pressureAt('OUT');
      paintFlow(inHalf, pIn, qMain);
      paintFlow(outHalf, pOut, qMain);
      paintFlow(bypassOut, pOut, qBypass);
      paintFlow(bypassIn, pIn, qBypass);
    },
    snapshot: () => ({ ...nameSnapshot(shell), qSet, bypass }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      qSet = readNum(data, 'qSet', qSet, 0, 2000);
      if ('bypass' in data) bypass = Boolean(data.bypass);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...inHalf, ...outHalf, ...bypassOut, ...bypassIn]);
    },
  });
  // The cutaway view: its compensating spool, kept just open enough for the set flow.
  attachCutaway(
    comp,
    g,
    drawPressureSpool({
      cx: 40,
      cy: 40,
      inlet: { port: 'IN', x: 40, y: 70 },
      outlet: { port: 'OUT', x: 40, y: 10 },
      normallyOpen: true,
      pilot: 'outlet',
      // The compensator keeps a few bar across the throttle and takes the rest of the drop
      // itself: the more there is across the valve, the further it closes.
      opening: (ctx) => {
        if (ctx.elementValue(0) <= FLOW_THRESHOLD) return 1;
        const drop = ctx.pressureAt('IN') - ctx.pressureAt('OUT');
        return Math.max(0.08, Math.min(1, Math.sqrt(3 / Math.max(3, drop))));
      },
    }),
    () => symbolArtIn(g),
  );
  return comp;
}

/**
 * Direct-operated pressure-reducing valve, P → A: open while the outlet pressure is below the
 * setting, throttling down to hold it there as it is reached.
 */
export function createHydReducing(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 80;
  const svgH = 100;
  const shell = createHydShell(
    compLayer,
    HYD_REDUCING_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Pressure reducing valve',
    { x: 10, y: 26, w: 66, h: 48 },
  );
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 25,
      y: 30,
      width: 30,
      height: 40,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Flow path drawn P (bottom) → A (top).
  const pLead = [line(g, 40, 90, 40, 70)];
  const aLead = [line(g, 40, 30, 40, 10)];
  const arrowG = createSvgEl('g', { class: 'hydSpool' });
  g.appendChild(arrowG);
  const throughArrow = arrowLine(arrowG, 40, 66, 40, 34);
  springH(g, 55, 75, 50);
  adjustArrow(g, 65, 50, 10);
  const pilotLine = [
    path(g, 'M 40 20 H 14 V 60 H 25', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  pilotLine[0]!.dataset.nodash = '1';
  createPortLabel(g, 47, 96, 'P', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 47, 14, 'A', { anchor: 'start', fontSize: 10 });
  const setText = createSvgEl('text', { x: 58, y: 86, 'font-size': 10 });
  g.appendChild(setText);
  const ports = {
    P: createPort(g, 'P', 40, 90, 'V'),
    A: createPort(g, 'A', 40, 10, 'V'),
  };
  shell.setInfoSide('right');
  let setting = 50;
  function refresh(): void {
    setText.textContent = `${setting} bar`;
  }
  refresh();
  const comp = hydComponentBase(shell, HYD_REDUCING_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      {
        kind: 'reducing',
        a: 'P',
        b: 'A',
        set: setting,
        k: orificeKFromRating(30, VALVE_RATING_DP),
        band: 2,
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const pA = ctx.pressureAt('A');
      const regulating = pA > setting - 2 && ctx.pressureAt('P') > pA + 0.5;
      arrowG.setAttribute('transform', regulating ? 'translate(7,0)' : '');
      const q = ctx.elementValue(0);
      shell.setInfo([`out ${fmtBar(pA)}`, ...(Math.abs(q) >= 0.005 ? [`Q ${fmtFlow(q)}`] : [])]);
      const pP = ctx.pressureAt('P');
      paintFlow(pLead, pP, q);
      paintFlow(throughArrow, pP, q);
      paintFlow(aLead, pA, q);
      paintFlow(pilotLine, pA, 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 0, 700);
      refresh();
    },
    reset(): void {
      arrowG.setAttribute('transform', '');
      shell.setInfo([]);
      clearFlow([...pLead, ...aLead, ...throughArrow, ...pilotLine]);
    },
  });
  // The cutaway view: the spool, pushed over the inlet by the outlet pressure.
  attachCutaway(
    comp,
    g,
    drawPressureSpool({
      cx: 40,
      cy: 50,
      inlet: { port: 'P', x: 40, y: 90 },
      outlet: { port: 'A', x: 40, y: 10 },
      normallyOpen: true,
      pilot: 'outlet',
      opening: (ctx) => {
        const q = ctx.elementValue(0);
        if (q > FLOW_THRESHOLD) return Math.min(1, 0.2 + q / 40);
        return ctx.pressureAt('A') < setting * 0.97 ? 1 : 0;
      },
    }),
    symbolArtIn(g),
  );
  return comp;
}

/**
 * Sequence valve, P → A: shut until the inlet pressure reaches the setting, then opening to pass
 * the oil on - so a second actuator on A only moves once the first one, on the same line, has
 * built up that pressure (clamp first, then drill). Piloted from its own inlet against an
 * adjustable spring; the spring chamber is drained to tank through L, so the pressure on A
 * doesn't add to the setting. An optional bypass check lets return oil flow freely A → P.
 */
export function createHydSequence(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 100;
  const svgH = 100;
  const shell = createHydShell(compLayer, HYD_SEQUENCE_TYPE, x, y, svgW, svgH, 'Sequence valve', {
    x: 2,
    y: 12,
    w: 98,
    h: 76,
  });
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 25,
      y: 30,
      width: 30,
      height: 40,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Controlled path drawn P (bottom) → A (top); normally closed, so the arrow sits beside it.
  const pLead = [line(g, 40, 70, 40, 90)];
  const aLead = [line(g, 40, 10, 40, 30)];
  const arrowG = createSvgEl('g', { class: 'hydSpool' });
  g.appendChild(arrowG);
  const throughArrow = arrowLine(arrowG, 47, 64, 47, 36);
  springH(g, 55, 70, 40, 4);
  adjustArrow(g, 63, 40, 8);
  // Pilot from its own inlet; spring chamber drained to tank through L.
  const pilot = [
    path(g, 'M 40 78 H 18 V 60 H 25', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  const drain = [path(g, 'M 55 60 H 100', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 })];
  for (const el of [...pilot, ...drain]) el.dataset.nodash = '1';
  const bypassG = createSvgEl('g');
  g.appendChild(bypassG);
  createPortLabel(g, 47, 14, 'A', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 47, 96, 'P', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 94, 54, 'L', { anchor: 'middle', fontSize: 10 });
  const setText = createSvgEl('text', { x: 60, y: 86, 'font-size': 9 });
  g.appendChild(setText);
  const ports = {
    A: createPort(g, 'A', 40, 10, 'V'),
    P: createPort(g, 'P', 40, 90, 'V'),
    L: createPort(g, 'L', 100, 60, 'H'),
  };
  shell.setInfoSide('left');

  let setting = 50;
  let qNom = 30;
  let check = true;
  // Bypass drawn in its free-flow direction, A (top) → P (bottom).
  let bypassA: SVGElement[] = [];
  let bypassP: SVGElement[] = [];
  function refresh(): void {
    setText.textContent = `${setting} bar`;
    bypassG.replaceChildren();
    bypassA = [];
    bypassP = [];
    if (check) {
      const glyph = drawBallCheckSymbol(bypassG, 8, 50, 'vertical', -1, 0.6);
      bypassA = [
        path(bypassG, 'M 40 16 H 8 V 34'),
        line(bypassG, 8, 34, 8, Math.min(glyph.inPoint.y, glyph.outPoint.y)),
      ];
      bypassP = [
        line(bypassG, 8, Math.max(glyph.inPoint.y, glyph.outPoint.y), 8, 66),
        path(bypassG, 'M 8 66 V 86 H 40'),
      ];
    }
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_SEQUENCE_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      {
        kind: 'sequence',
        a: 'P',
        b: 'A',
        set: setting,
        k: orificeKFromRating(qNom, VALVE_RATING_DP),
        band: 5,
        check,
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0); // + = sequenced P → A, − = return A → P through the check
      const pP = ctx.pressureAt('P');
      const pA = ctx.pressureAt('A');
      // Open by pressure, not flow: at the end of the second actuator's stroke it stays open
      // with nothing passing.
      const open = pP >= setting;
      const forward = Math.max(0, q);
      arrowG.setAttribute('transform', open ? 'translate(-7,0)' : '');
      const lines: string[] = [];
      if (q < -FLOW_THRESHOLD) lines.push(`return ${fmtFlow(-q)}`);
      else if (open) lines.push(q > FLOW_THRESHOLD ? `open ${fmtFlow(q)}` : 'open');
      else if (pP > 1) lines.push(`shut, P ${fmtBar(pP)}`);
      shell.setInfo(lines);
      paintFlow(pLead, pP, forward);
      paintFlow(aLead, pA, forward);
      paintFlow(throughArrow, pP, forward);
      paintFlow(bypassA, pA, Math.max(0, -q));
      paintFlow(bypassP, pP, Math.max(0, -q));
      paintFlow(pilot, pP, 0);
      paintFlow(drain, 0, 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting, qNom, check }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 1, 700);
      qNom = readNum(data, 'qNom', qNom, 0.5, 2000);
      if ('check' in data) check = Boolean(data.check);
      refresh();
    },
    reset(): void {
      arrowG.setAttribute('transform', '');
      shell.setInfo([]);
      clearFlow([...pLead, ...aLead, ...throughArrow, ...bypassA, ...bypassP, ...pilot, ...drain]);
    },
  });
  // The cutaway view: the spool, pushed clear of the inlet once its pressure reaches the setting.
  attachCutaway(
    comp,
    g,
    drawPressureSpool({
      cx: 40,
      cy: 50,
      inlet: { port: 'P', x: 40, y: 90 },
      outlet: { port: 'A', x: 40, y: 10 },
      normallyOpen: false,
      pilot: 'inlet',
      springPort: { port: 'L', x: 100, y: 60 },
      opening: (ctx) => {
        const q = ctx.elementValue(0);
        return q > FLOW_THRESHOLD ? Math.min(1, 0.3 + q / Math.max(1, qNom)) : 0;
      },
    }),
    () => symbolArtIn(g),
  );
  return comp;
}

/**
 * Counterbalance valve (overcentre valve) for an overrunning load - a load that would run away
 * if its return oil were let out freely, like a lifted weight being lowered. Fitted between the
 * directional valve (V) and the load-holding side of the actuator (L). Lifting: free flow V → L
 * through the check. Holding: shut, as long as the load pressure is below the setting (set
 * ~1.3 × the holding pressure). Lowering: the pilot (X), taken from the other side of the
 * actuator, opens it together with the load pressure, p_L + ratio·p_X ≥ setting - so the load
 * only comes down while the pump is actively driving it down, and never faster.
 */
export function createHydCounterbalance(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 100;
  const svgH = 100;
  const shell = createHydShell(
    compLayer,
    HYD_COUNTERBALANCE_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Counterbalance valve',
    { x: 12, y: 18, w: 82, h: 64 },
  );
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 25,
      y: 30,
      width: 30,
      height: 40,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Controlled path drawn L (top) → V (bottom), the lowering direction.
  const lLead = [line(g, 40, 10, 40, 30)];
  const vLead = [line(g, 40, 70, 40, 90)];
  const arrowG = createSvgEl('g', { class: 'hydSpool' });
  g.appendChild(arrowG);
  const throughArrow = arrowLine(arrowG, 47, 36, 47, 64);
  springH(g, 55, 70, 40, 4);
  adjustArrow(g, 63, 40, 8);
  // Internal pilot from the load side, external pilot X.
  const pilotL = [
    path(g, 'M 40 20 H 18 V 40 H 25', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  const pilotX = [
    path(g, 'M 10 50 H 18 V 60 H 25', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  for (const el of [...pilotL, ...pilotX]) el.dataset.nodash = '1';
  // Bypass check for free flow V → L, drawn in that direction.
  const glyph = drawBallCheckSymbol(g, 84, 50, 'vertical', 1, 0.6);
  const bypassV = [
    path(g, 'M 40 80 H 84 V 66'),
    line(g, 84, 66, 84, Math.max(glyph.inPoint.y, glyph.outPoint.y)),
  ];
  const bypassL = [
    line(g, 84, Math.min(glyph.inPoint.y, glyph.outPoint.y), 84, 34),
    path(g, 'M 84 34 V 20 H 40'),
  ];
  createPortLabel(g, 47, 14, 'L', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 47, 96, 'V', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 8, 62, 'X', { anchor: 'middle', fontSize: 10 });
  const setText = createSvgEl('text', { x: 2, y: 86, 'font-size': 9 });
  g.appendChild(setText);
  const ports = {
    L: createPort(g, 'L', 40, 10, 'V'),
    V: createPort(g, 'V', 40, 90, 'V'),
    X: createPort(g, 'X', 10, 50, 'H', { isPilot: true, pilotDir: -1 }),
  };
  shell.setInfoSide('right');

  let setting = 100;
  let ratio = 4;
  let qNom = 30;
  function refresh(): void {
    setText.textContent = `${setting} bar`;
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_COUNTERBALANCE_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      {
        kind: 'counterbalance',
        a: 'V',
        b: 'L',
        x: 'X',
        set: setting,
        ratio,
        k: orificeKFromRating(qNom, VALVE_RATING_DP),
        band: 5,
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0); // + = free V → L, − = controlled L → V
      const pL = ctx.pressureAt('L');
      const pV = ctx.pressureAt('V');
      const pX = ctx.pressureAt('X');
      const lowering = q < -FLOW_THRESHOLD;
      arrowG.setAttribute('transform', lowering ? 'translate(-7,0)' : '');
      const lines: string[] = [];
      if (lowering) lines.push(`lowering ${fmtFlow(-q)}`);
      else if (q > FLOW_THRESHOLD) lines.push(`free flow ${fmtFlow(q)}`);
      else if (pL > 1) lines.push(`holding ${fmtBar(pL)}`);
      if (pL > 1 && !lowering) {
        const pilotNeeded = Math.max(0, (setting - pL) / ratio);
        lines.push(`opens at X ${fmtBar(pilotNeeded)}`);
      }
      shell.setInfo(lines);
      paintFlow(lLead, pL, -q);
      paintFlow(vLead, pV, -q);
      paintFlow(throughArrow, pL, lowering ? -q : 0);
      paintFlow(bypassV, pV, Math.max(0, q));
      paintFlow(bypassL, pL, Math.max(0, q));
      paintFlow(pilotL, pL, 0);
      paintFlow(pilotX, pX, 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting, ratio, qNom }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 1, 700);
      ratio = readNum(data, 'ratio', ratio, 1, 20);
      qNom = readNum(data, 'qNom', qNom, 0.5, 2000);
      refresh();
    },
    reset(): void {
      arrowG.setAttribute('transform', '');
      shell.setInfo([]);
      clearFlow([
        ...lLead,
        ...vLead,
        ...throughArrow,
        ...bypassV,
        ...bypassL,
        ...pilotL,
        ...pilotX,
      ]);
    },
  });
  // The cutaway view: the spool, opened for the load's oil by the pilot (and free the other way).
  attachCutaway(
    comp,
    g,
    drawPressureSpool({
      cx: 40,
      cy: 50,
      inlet: { port: 'L', x: 40, y: 10 },
      outlet: { port: 'V', x: 40, y: 90 },
      normallyOpen: false,
      pilot: { port: 'X', x: 10, y: 50 },
      opening: (ctx) => {
        const q = Math.abs(ctx.elementValue(0));
        return q > FLOW_THRESHOLD ? Math.min(1, 0.3 + q / Math.max(1, qNom)) : 0;
      },
    }),
    symbolArtIn(g),
  );
  return comp;
}

/** Pressure drop (bar) across a load-sensing valve's metering notch at which its rated flow is
 * quoted (full spool stroke) - in a load-sensing circuit this is about the pump's margin. */
export const LS_VALVE_RATING_DP = 15;
/** Δp (bar) a section pressure compensator holds across the metering notch. */
export const LS_SECTION_COMP_DP = 10;
/** LS signal passage (L/min per √bar): work port ↔ LS port, or LS port ↔ tank in neutral. */
const LS_SIGNAL_K = 1;

/** Box width of the load-sensing valve: wider than a plain 4/3's, as it carries a fifth port
 * (LS) beside P and T. Ports sit 10, 30 and 50 px into a box; LS_MID_X is the neutral box. */
const LS_CELL = 60;
const LS_MID_X = 110;

/**
 * One box of the load-sensing valve, in ISO form: the working paths as on a 4/3 valve, plus the
 * LS passage - a thin line from the LS port (bottom right of the box) to the open work port,
 * with a dot where it joins it; in neutral it joins T, venting the LS line. Keys as drawCell's,
 * with the LS passage keyed like the solver element that models it ("A>LS", "B>LS", "LS>T").
 */
function drawLSCell(g: SVGElement, x0: number, kind: 'parallel' | 'closed' | 'cross'): CellPaths {
  const top = BODY_Y;
  const bot = BODY_Y + CELL;
  g.appendChild(
    createSvgEl('rect', {
      x: x0,
      y: top,
      width: LS_CELL,
      height: CELL,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  const xa = x0 + 10;
  const xb = x0 + 30;
  const xl = x0 + 50;
  const signal = { 'stroke-width': 1.5, class: 'lsPassage' };
  const dot = (cx: number, cy: number): SVGElement => {
    const c = createSvgEl('circle', { cx, cy, r: 2.5, fill: INK });
    g.appendChild(c);
    return c;
  };
  switch (kind) {
    case 'parallel': {
      const yJ = top + 12;
      return {
        'P>A': arrowLine(g, xa, bot, xa, top + 1),
        'B>T': arrowLine(g, xb, top, xb, bot - 1),
        // Drawn from the work port's junction to the LS port, the way the signal goes.
        'A>LS': [path(g, `M ${xa} ${yJ} H ${xl} V ${bot}`, signal), dot(xa, yJ)],
      };
    }
    case 'cross': {
      const yJ = top + 12;
      // Where the P→B arrow passes that height.
      const xJ = xa + ((xb - xa) * (bot - yJ)) / (bot - top);
      return {
        'P>B': arrowLine(g, xa, bot, xb, top + 1),
        'A>T': arrowLine(g, xa, top, xb, bot - 1),
        'B>LS': [path(g, `M ${xJ} ${yJ} H ${xl} V ${bot}`, signal), dot(xJ, yJ)],
      };
    }
    case 'closed':
      blocked(g, xa, top, 1);
      blocked(g, xb, top, 1);
      blocked(g, xa, bot, -1);
      return {
        // Neutral: LS joined to T inside the box, so the LS line vents to tank.
        'LS>T': [path(g, `M ${xl} ${bot} V ${bot - 12} H ${xb} V ${bot}`, signal)],
      };
  }
}

/**
 * Load-sensing proportional directional valve (4/3, closed centre, with LS port). The spool is
 * proportional: its stroke (−100 % … +100 %) opens the metering notch P→A or P→B - and the
 * matching return notch to T - in proportion. Whichever work port is open is connected to the
 * LS port, which tells the load-sensing pump the load pressure; in neutral the LS port is vented
 * to tank, so the pump drops to standby.
 *
 * Flow through the notch is Q = k·stroke·√Δp, and a load-sensing pump keeps Δp at its margin -
 * so the flow depends on the lever position only, not on the load. With several sections, the
 * lighter load still gets more oil unless each section has its own pressure compensator, which
 * holds a fixed Δp across its notch (enable "Section compensator").
 *
 * Operated by its lever (a slider under the symbol while simulating) or by two solenoids
 * driving it to a set stroke.
 */
export function createHydValveLS(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 280;
  const svgH = 120;
  const left = LS_MID_X - LS_CELL; // left edge of the left box when in neutral
  const right = LS_MID_X + 2 * LS_CELL;
  const shell = createHydShell(compLayer, HYD_VALVE_LS_TYPE, x, y, svgW, svgH, 'LS valve', {
    x: left,
    y: 34,
    w: right - left,
    h: 52,
  });
  const slide = createSvgEl('g');
  shell.g.appendChild(slide);
  // The outline (and the grab area) follow the boxes as they stroke; neutral is the rest.
  shell.followFrame(slide, 0, 0);
  const g = shell.g;
  // Port leads, drawn port → body (into the valve), under the neutral box.
  const xa = LS_MID_X + 10;
  const xb = LS_MID_X + 30;
  const xl = LS_MID_X + 50;
  const bot = BODY_Y + CELL;
  const leads: Record<string, SVGElement[]> = {
    A: [line(g, xa, 20, xa, BODY_Y)],
    B: [line(g, xb, 20, xb, BODY_Y)],
    P: [line(g, xa, 100, xa, bot)],
    T: [line(g, xb, 100, xb, bot)],
    LS: [line(g, xl, 100, xl, bot, { 'stroke-width': 1.5, class: 'lsPassage' })],
  };
  createPortLabel(g, xa - 8, 24, 'A', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, xb + 8, 24, 'B', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, xa - 8, 102, 'P', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, xb + 6, 102, 'T', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, xl + 8, 102, 'LS', { anchor: 'start', fontSize: 10 });
  const ports: Record<string, ReturnType<typeof createPort>> = {
    A: createPort(g, 'A', xa, 20, 'V'),
    B: createPort(g, 'B', xb, 20, 'V'),
    P: createPort(g, 'P', xa, 100, 'V'),
    T: createPort(g, 'T', xb, 100, 'V'),
    LS: createPort(g, 'LS', xl, 100, 'V'),
  };
  // Proportional valve: a line above and below the body.
  line(g, left, BODY_Y - 5, right, BODY_Y - 5, { 'stroke-width': 1.5 });
  line(g, left, bot + 5, right, bot + 5, { 'stroke-width': 1.5 });
  const compLabel = createSvgEl('text', { x: left, y: 30, 'font-size': 9 });
  g.appendChild(compLabel);
  shell.setInfoSide('right');
  let cells: CellPaths[] = [];

  // The lever: a slider under the symbol, shown while simulating (see app.css).
  const lever = document.createElement('input');
  lever.type = 'range';
  lever.min = '-100';
  lever.max = '100';
  lever.step = '5';
  lever.value = '0';
  lever.className = 'lsLever';
  lever.title =
    'Lever, moves with the valve: right = P→A (the left box over the ports), left = P→B, ' +
    'middle = closed (double-click to centre)';
  for (const ev of ['mousedown', 'pointerdown', 'click', 'dblclick'] as const) {
    lever.addEventListener(ev, (e) => e.stopPropagation());
  }
  shell.el.appendChild(lever);

  const [k1, k2] = nextFreeSolenoidKeys(2);
  let keyLeft = k1 ?? 'Y1';
  let keyRight = k2 ?? 'Y2';
  let actuation: Actuation = 'lever';
  let qNom = 40; // L/min at full stroke, Δp LS_VALVE_RATING_DP
  let solenoidStroke = 100; // % the solenoids drive the spool to
  let compensated = false;
  /** Spool stroke, −1 (P→A, left box) … +1 (P→B, right box). */
  let stroke = 0;
  let lastElements: HydElement[] = [];

  const spool = spoolHolder();
  function draw(): void {
    slide.replaceChildren();
    cells = [
      drawLSCell(slide, left, 'parallel'),
      drawLSCell(slide, LS_MID_X, 'closed'),
      drawLSCell(slide, LS_MID_X + LS_CELL, 'cross'),
    ];
    // A proportional valve: the two lines along the boxes (ISO 1219).
    drawProportionalLines(slide, left, right);
    if (actuation === 'solenoid') {
      drawSolenoid(slide, left, -1, keyLeft);
      drawSolenoid(slide, right, 1, keyRight);
    } else {
      drawLever(slide, left, -1);
    }
    drawSpring(slide, left, -1);
    drawSpring(slide, right, 1);
    lever.style.display = actuation === 'lever' ? '' : 'none';
    compLabel.textContent = compensated ? 'comp.' : '';
    // The cutaway: the 4/3 spool, with its LS circuit.
    const sol = actuation === 'solenoid';
    spool.build({
      ...fourWaySpec(sol ? 'solenoid' : 'lever', sol ? 'solenoid' : 'none', true, true),
      dx: 10,
      // The cutaway's lever: as far as it's pushed, the spool strokes (and the slider follows).
      leverLive,
      onLever: (pos) => {
        stroke = -pos;
        lever.value = String(Math.round(pos * 100));
        applyState();
      },
      // Its LS circuit: the shuttle between the work ports, the gallery to the LS port.
      ls: { portX: 150 },
    });
    applyState();
  }
  function applyState(): void {
    // Proportional: the boxes slide as far as the spool actually strokes - towards the side
    // away from the box that comes into play, as ISO 1219 draws it: the left actuator pushes
    // the spool right, bringing the left box (P→A) over the ports.
    slide.setAttribute('transform', `translate(${(-stroke * LS_CELL).toFixed(1)},0)`);
    // Proportional: the spool strokes as far as asked (P→A to the right).
    spool.set(-stroke * SPOOL_SHIFT, {
      left: actuation === 'solenoid' && stroke < 0,
      right: actuation === 'solenoid' && stroke > 0,
    });
  }
  draw();

  // The slider moves the way the boxes do: right brings the left box (P→A) over the ports.
  lever.addEventListener('input', () => {
    stroke = -Number(lever.value) / 100;
    applyState();
  });
  lever.addEventListener('dblclick', () => {
    stroke = 0;
    lever.value = '0';
    applyState();
  });

  const comp = hydComponentBase(shell, HYD_VALVE_LS_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    recompute(): void {
      if (actuation !== 'solenoid') return;
      const l = keyLeft.trim() !== '' && getSignal(keyLeft);
      const r = keyRight.trim() !== '' && getSignal(keyRight);
      const next = l && !r ? -solenoidStroke / 100 : r && !l ? solenoidStroke / 100 : 0;
      if (next !== stroke) {
        stroke = next;
        applyState();
      }
    },
    hydElements(): HydElement[] {
      const open = Math.abs(stroke);
      if (open < 0.005) {
        lastElements = [{ kind: 'orifice', a: 'LS', b: 'T', k: LS_SIGNAL_K }];
        return lastElements;
      }
      const work = stroke < 0 ? 'A' : 'B';
      const other = stroke < 0 ? 'B' : 'A';
      const kMeter = orificeKFromRating(qNom, LS_VALVE_RATING_DP) * open;
      const meter: HydElement = compensated
        ? {
            kind: 'flowControl',
            a: 'P',
            b: work,
            q: kMeter * Math.sqrt(LS_SECTION_COMP_DP),
            dpMin: 2,
          }
        : { kind: 'orifice', a: 'P', b: work, k: kMeter };
      lastElements = [
        meter,
        // Return notch: larger than the metering notch, so it doesn't hold the load back.
        { kind: 'orifice', a: other, b: 'T', k: kMeter * 2 },
        { kind: 'orifice', a: work, b: 'LS', k: LS_SIGNAL_K },
      ];
      return lastElements;
    },
    step(_dt: number, ctx: SimStepContext): void {
      const pct = Math.round(Math.abs(stroke) * 100);
      const lines = valveInfo(ctx, lastElements);
      if (pct > 0) lines.unshift(`${stroke < 0 ? 'P→A' : 'P→B'} open ${pct} %`);
      lines.push(`LS ${fmtBar(ctx.pressureAt('LS'))}`);
      shell.setInfo(lines);
      const active = stroke < -0.005 ? 0 : stroke > 0.005 ? 2 : 1;
      paintValve(ctx, cells, active, lastElements, leads);
    },
    snapshot: () => ({
      ...nameSnapshot(shell),
      keyLeft,
      keyRight,
      actuation,
      qNom,
      solenoidStroke,
      compensated,
    }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      if (typeof data.keyLeft === 'string') keyLeft = data.keyLeft;
      if (typeof data.keyRight === 'string') keyRight = data.keyRight;
      if (data.actuation === 'solenoid' || data.actuation === 'lever') actuation = data.actuation;
      qNom = readNum(data, 'qNom', qNom, 0.1, 2000);
      solenoidStroke = readNum(data, 'solenoidStroke', solenoidStroke, 0, 100);
      if ('compensated' in data) compensated = Boolean(data.compensated);
      draw();
    },
    reset(): void {
      stroke = 0;
      lever.value = '0';
      applyState();
      shell.setInfo([]);
      clearFlow([...allCellEls(cells), ...Object.values(leads).flat()]);
    },
  });
  attachCutaway(comp, shell.g, spool.part, () => [...symbolArtIn(shell.g), compLabel]);
  return comp;
}

/**
 * Shuttle valve (OR valve): the outlet takes the higher of the two inlet pressures - the ball is
 * pushed onto the seat of the lower one. In load-sensing circuits it picks the highest load
 * signal of two sections for the pump.
 */
export function createHydShuttle(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 80;
  const svgH = 80;
  const shell = createHydShell(compLayer, HYD_SHUTTLE_TYPE, x, y, svgW, svgH, 'Shuttle valve', {
    x: 18,
    y: 28,
    w: 44,
    h: 24,
  });
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 20,
      y: 30,
      width: 40,
      height: 20,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Seats at both ends, the ball between them.
  path(g, 'M 24 33 L 30 40 L 24 47');
  path(g, 'M 56 33 L 50 40 L 56 47');
  const ball = createSvgEl('circle', {
    cx: 40,
    cy: 40,
    r: 5,
    fill: '#fff',
    stroke: INK,
    'stroke-width': 1.5,
  });
  g.appendChild(ball);
  // Drawn from each inlet towards the outlet.
  const in1 = [line(g, 10, 40, 20, 40)];
  const in2 = [line(g, 70, 40, 60, 40)];
  const out = [line(g, 40, 30, 40, 10)];
  createPortLabel(g, 10, 54, '1', { anchor: 'middle', fontSize: 9 });
  createPortLabel(g, 70, 54, '2', { anchor: 'middle', fontSize: 9 });
  const ports = {
    X1: createPort(g, 'X1', 10, 40, 'H'),
    X2: createPort(g, 'X2', 70, 40, 'H'),
    OUT: createPort(g, 'OUT', 40, 10, 'V'),
  };
  shell.setInfoSide('right');
  const comp = hydComponentBase(shell, HYD_SHUTTLE_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [{ kind: 'shuttle', a: 'X1', b: 'X2', x: 'OUT', k: 1 }],
    step(_dt: number, ctx: SimStepContext): void {
      // The ball sits on the seat of the lower-pressure inlet.
      const w = ctx.elementValue(0);
      ball.setAttribute('cx', String(32 + 16 * w));
      const p1 = ctx.pressureAt('X1');
      const p2 = ctx.pressureAt('X2');
      paintFlow(in1, p1, -ctx.flowAt('X1'));
      paintFlow(in2, p2, -ctx.flowAt('X2'));
      paintFlow(out, ctx.pressureAt('OUT'), ctx.flowAt('OUT'));
      shell.setInfo(Math.max(p1, p2) > 1 ? [`out ${fmtBar(ctx.pressureAt('OUT'))}`] : []);
    },
    snapshot: () => nameSnapshot(shell),
    restore: (data: Record<string, unknown>) => restoreName(shell, data),
    reset(): void {
      ball.setAttribute('cx', '40');
      shell.setInfo([]);
      clearFlow([...in1, ...in2, ...out]);
    },
  });
  attachCutaway(comp, g, drawShuttleCutaway(), symbolArtIn(g));
  return comp;
}

/**
 * 2-way pressure compensator (as fitted ahead of a load-sensing valve section). Normally open
 * IN → OUT; the outlet pressure pushes it towards closing, the spring and the LS pilot (the load
 * pressure of its section) push it open. It settles where
 *   p_OUT = p_LS + Δp setting
 * so the section's metering notch, between OUT and the load, always sees the same Δp - and the
 * section gets the flow its lever asks for, whatever the other sections or the pump pressure do.
 * The surplus pressure is throttled away here (as heat).
 */
export function createHydPressureCompensator(
  compLayer: HTMLElement,
  x: number,
  y: number,
): Component {
  const svgW = 80;
  const svgH = 100;
  const shell = createHydShell(
    compLayer,
    HYD_PRESSURE_COMP_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Pressure compensator',
    { x: 10, y: 26, w: 66, h: 48 },
  );
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 25,
      y: 30,
      width: 30,
      height: 40,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Flow path drawn IN (bottom) → OUT (top); normally open, so the arrow sits on the line.
  const inLead = [line(g, 40, 90, 40, 70)];
  const outLead = [line(g, 40, 30, 40, 10)];
  const arrowG = createSvgEl('g', { class: 'hydSpool' });
  g.appendChild(arrowG);
  const throughArrow = arrowLine(arrowG, 40, 66, 40, 34);
  // Outlet pressure pilot against the spring side's LS pilot + spring.
  const pilotOut = [
    path(g, 'M 40 20 H 14 V 40 H 25', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  springH(g, 55, 72, 44, 4);
  adjustArrow(g, 63, 44, 8);
  const pilotLS = [
    path(g, 'M 70 80 V 60 H 55', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  for (const el of [...pilotOut, ...pilotLS]) el.dataset.nodash = '1';
  createPortLabel(g, 33, 96, 'IN', { anchor: 'end', fontSize: 10 });
  createPortLabel(g, 47, 14, 'OUT', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 76, 92, 'LS', { anchor: 'start', fontSize: 10 });
  const setText = createSvgEl('text', { x: 58, y: 34, 'font-size': 9 });
  g.appendChild(setText);
  const ports = {
    IN: createPort(g, 'IN', 40, 90, 'V'),
    OUT: createPort(g, 'OUT', 40, 10, 'V'),
    LS: createPort(g, 'LS', 70, 80, 'V', { isPilot: true, pilotDir: 1 }),
  };
  shell.setInfoSide('left');

  let setting = 10; // bar held above the LS pressure
  let qNom = 40; // L/min fully open at Δp 5 bar
  function refresh(): void {
    setText.textContent = `Δp ${setting}`;
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_PRESSURE_COMP_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      {
        kind: 'reducing',
        a: 'IN',
        b: 'OUT',
        set: setting,
        k: orificeKFromRating(qNom, VALVE_RATING_DP),
        band: 1,
        x: 'LS',
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      const pIn = ctx.pressureAt('IN');
      const pOut = ctx.pressureAt('OUT');
      const pLS = ctx.pressureAt('LS');
      const throttled = pIn - pOut;
      const regulating = pOut > pLS + setting - 1 && throttled > 0.5;
      arrowG.setAttribute('transform', regulating ? 'translate(7,0)' : '');
      const lines: string[] = [];
      if (Math.abs(q) >= FLOW_THRESHOLD) lines.push(`Q ${fmtFlow(q)}`);
      if (pIn > 1 || pLS > 1) lines.push(`OUT − LS ${fmtBar(pOut - pLS)}`);
      if (throttled >= 0.5 && Math.abs(q) >= FLOW_THRESHOLD)
        lines.push(`throttles ${fmtBar(throttled)}`);
      shell.setInfo(lines);
      paintFlow(inLead, pIn, q);
      paintFlow(throughArrow, pIn, q);
      paintFlow(outLead, pOut, q);
      paintFlow(pilotOut, pOut, 0);
      paintFlow(pilotLS, pLS, 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting, qNom }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 0.5, 100);
      qNom = readNum(data, 'qNom', qNom, 0.5, 2000);
      refresh();
    },
    reset(): void {
      arrowG.setAttribute('transform', '');
      shell.setInfo([]);
      clearFlow([...inLead, ...outLead, ...throughArrow, ...pilotOut, ...pilotLS]);
    },
  });
  // The cutaway view: the spool between the outlet's pressure and the LS pressure plus spring.
  attachCutaway(
    comp,
    g,
    drawPressureSpool({
      cx: 40,
      cy: 50,
      inlet: { port: 'IN', x: 40, y: 90 },
      outlet: { port: 'OUT', x: 40, y: 10 },
      normallyOpen: true,
      pilot: 'outlet',
      springPort: { port: 'LS', x: 70, y: 80 },
      opening: (ctx) => {
        const q = ctx.elementValue(0);
        if (q > FLOW_THRESHOLD) return Math.min(1, 0.15 + q / Math.max(1, qNom));
        return ctx.pressureAt('OUT') - ctx.pressureAt('LS') < setting ? 1 : 0;
      },
    }),
    symbolArtIn(g),
  );
  return comp;
}

/**
 * 3-way pressure compensator (unloading valve) of a fixed pump's load-sensing system, between
 * the pump line (P) and tank (T). The pump pressure, on one end, pushes it open against the
 * spring and the LS pilot (the highest load pressure) on the other, so it lets the oil the
 * valves don't take go to tank at
 *   p_P = p_LS + Δp setting
 * - with the levers in neutral the pump idles at just the spring's Δp, instead of over a relief
 * valve at full pressure.
 */
export function createHydLsBypassCompensator(
  compLayer: HTMLElement,
  x: number,
  y: number,
): Component {
  const svgW = 160;
  const svgH = 100;
  const shell = createHydShell(
    compLayer,
    HYD_LS_BYPASS_COMP_TYPE,
    x,
    y,
    svgW,
    svgH,
    '3-way pressure compensator',
    { x: 8, y: 14, w: 146, h: 72 },
  );
  const g = shell.g;
  const box = (bx: number): void => {
    g.appendChild(
      createSvgEl('rect', {
        x: bx,
        y: 30,
        width: 40,
        height: 40,
        fill: '#fff',
        stroke: INK,
        'stroke-width': STROKE,
      }),
    );
  };
  // Shut (P and T blocked) over the ports at rest, open P → T beside it; the lines above and
  // below mark a valve that regulates anywhere in between.
  box(60);
  box(100);
  blocked(g, 80, 30, 1);
  blocked(g, 80, 70, -1);
  const throughArrow = arrowLine(g, 120, 34, 120, 66);
  line(g, 60, 25, 140, 25, { 'stroke-width': 1.2 });
  line(g, 60, 75, 140, 75, { 'stroke-width': 1.2 });
  const pLead = [line(g, 80, 10, 80, 30)];
  const tLead = [line(g, 80, 70, 80, 90)];
  // Spring and LS pilot on one end, the pump pressure on the other.
  springH(g, 40, 60, 44, 5);
  adjustArrow(g, 50, 44, 8);
  const pilotLS = [path(g, 'M 10 60 H 60', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 })];
  const pilotP = [
    path(g, 'M 80 18 H 150 V 50 H 140', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  for (const el of [...pilotLS, ...pilotP]) el.dataset.nodash = '1';
  createPortLabel(g, 87, 14, 'P', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 87, 96, 'T', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 14, 74, 'LS', { anchor: 'start', fontSize: 10 });
  const setText = createSvgEl('text', { x: 104, y: 92, 'font-size': 9 });
  g.appendChild(setText);
  const ports = {
    P: createPort(g, 'P', 80, 10, 'V'),
    T: createPort(g, 'T', 80, 90, 'V'),
    LS: createPort(g, 'LS', 10, 60, 'H', { isPilot: true, pilotDir: -1 }),
  };
  shell.setInfoSide('right');

  let setting = 15; // bar the pump is held above the LS pressure
  let qNom = 60; // L/min fully open at Δp 5 bar
  function refresh(): void {
    setText.textContent = `Δp ${setting}`;
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_LS_BYPASS_COMP_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      {
        kind: 'sequence',
        a: 'P',
        b: 'T',
        x: 'LS',
        set: setting,
        k: orificeKFromRating(qNom, VALVE_RATING_DP),
        band: 2,
        check: false,
      },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = Math.max(0, ctx.elementValue(0));
      const pP = ctx.pressureAt('P');
      const pT = ctx.pressureAt('T');
      const pLS = ctx.pressureAt('LS');
      const lines: string[] = [];
      if (q >= FLOW_THRESHOLD) lines.push(`to tank ${fmtFlow(q)}`);
      if (pP > 1) lines.push(`P − LS ${fmtBar(pP - pLS)}`);
      shell.setInfo(lines);
      paintFlow(pLead, pP, q);
      paintFlow(throughArrow, pP, q);
      paintFlow(tLead, pT, q);
      paintFlow(pilotP, pP, 0);
      paintFlow(pilotLS, pLS, 0);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting, qNom }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 0.5, 100);
      qNom = readNum(data, 'qNom', qNom, 0.5, 2000);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...pLead, ...tLead, ...throughArrow, ...pilotP, ...pilotLS]);
    },
  });
  // The cutaway view: the spool, pushed open to tank by the pump pressure against LS + spring.
  attachCutaway(
    comp,
    g,
    drawPressureSpool({
      cx: 80,
      cy: 50,
      inlet: { port: 'P', x: 80, y: 10 },
      outlet: { port: 'T', x: 80, y: 90 },
      normallyOpen: false,
      pilot: 'inlet',
      springPort: { port: 'LS', x: 10, y: 60 },
      springBehind: true,
      opening: (ctx) => {
        const q = ctx.elementValue(0);
        return q > FLOW_THRESHOLD ? Math.min(1, 0.3 + q / Math.max(1, qNom)) : 0;
      },
    }),
    symbolArtIn(g),
  );
  return comp;
}

/** Flow per bar above the setting of each relief in a cross-port relief block. */
const CROSS_RELIEF_GAIN = 10;

/**
 * Cross-port relief block: two direct-operated relief valves back to back between the two lines
 * of a closed loop (or a motor's two ports). Whichever line is the high-pressure one, its relief
 * opens at the setting and passes the surplus straight across into the other line - limiting
 * the torque on the motor in both directions, without dumping oil out of the loop.
 */
export function createHydCrossRelief(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 100;
  const svgH = 100;
  const shell = createHydShell(
    compLayer,
    HYD_CROSS_RELIEF_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Cross-port relief valves',
    { x: 4, y: 18, w: 92, h: 64 },
  );
  const g = shell.g;
  for (const bx of [20, 60]) {
    g.appendChild(
      createSvgEl('rect', {
        x: bx,
        y: 34,
        width: 20,
        height: 32,
        fill: '#fff',
        stroke: INK,
        'stroke-width': STROKE,
      }),
    );
  }
  // Port leads, drawn from each port into the block.
  const leadA = [line(g, 50, 10, 50, 20)];
  const leadB = [line(g, 50, 90, 50, 80)];
  // Left valve: A → B (downwards). Right valve: B → A (upwards). Each normally closed - its
  // arrow sits off the line until it opens - with its spring on the outside.
  const leftPath = [path(g, 'M 50 20 H 30 V 34'), path(g, 'M 30 66 V 80 H 50')];
  const rightPath = [path(g, 'M 50 80 H 70 V 66'), path(g, 'M 70 34 V 20 H 50')];
  const leftArrowG = createSvgEl('g', { class: 'hydSpool' });
  const rightArrowG = createSvgEl('g', { class: 'hydSpool' });
  g.append(leftArrowG, rightArrowG);
  const leftArrow = arrowLine(leftArrowG, 35, 38, 35, 62);
  const rightArrow = arrowLine(rightArrowG, 65, 62, 65, 38);
  springH(g, 20, 4, 50, 4);
  springH(g, 80, 96, 50, 4);
  // Each valve's pilot from its own inlet.
  for (const d of ['M 30 26 H 24 V 34', 'M 70 74 H 76 V 66']) {
    path(g, d, { 'stroke-dasharray': '3 2', 'stroke-width': 1.2 });
  }
  createPortLabel(g, 57, 14, 'A', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 57, 96, 'B', { anchor: 'start', fontSize: 10 });
  const setText = createSvgEl('text', { x: 50, y: 53, 'text-anchor': 'middle', 'font-size': 8 });
  g.appendChild(setText);
  const ports = {
    A: createPort(g, 'A', 50, 10, 'V'),
    B: createPort(g, 'B', 50, 90, 'V'),
  };
  shell.setInfoSide('right');

  let setting = 250;
  function refresh(): void {
    setText.textContent = String(setting);
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_CROSS_RELIEF_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'relief', a: 'A', b: 'B', set: setting, gain: CROSS_RELIEF_GAIN },
      { kind: 'relief', a: 'B', b: 'A', set: setting, gain: CROSS_RELIEF_GAIN },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const qAB = ctx.elementValue(0);
      const qBA = ctx.elementValue(1);
      const pA = ctx.pressureAt('A');
      const pB = ctx.pressureAt('B');
      leftArrowG.setAttribute('transform', qAB > 0.01 ? 'translate(-5,0)' : '');
      rightArrowG.setAttribute('transform', qBA > 0.01 ? 'translate(5,0)' : '');
      const lines: string[] = [];
      if (qAB > 0.01) lines.push(`A→B ${fmtFlow(qAB)}`);
      if (qBA > 0.01) lines.push(`B→A ${fmtFlow(qBA)}`);
      shell.setInfo(lines);
      paintFlow(leadA, pA, qAB - qBA);
      paintFlow(leadB, pB, qBA - qAB);
      paintFlow([leftPath[0]!], pA, qAB);
      paintFlow([leftPath[1]!], pB, qAB);
      paintFlow(leftArrow, pA, qAB);
      paintFlow([rightPath[0]!], pB, qBA);
      paintFlow([rightPath[1]!], pA, qBA);
      paintFlow(rightArrow, pB, qBA);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 1, 700);
      refresh();
    },
    reset(): void {
      leftArrowG.setAttribute('transform', '');
      rightArrowG.setAttribute('transform', '');
      shell.setInfo([]);
      clearFlow([...leadA, ...leadB, ...leftPath, ...rightPath, ...leftArrow, ...rightArrow]);
    },
  });
  attachCutaway(comp, g, drawCrossReliefCutaway(), symbolArtIn(g));
  return comp;
}
