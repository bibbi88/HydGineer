import type { Component, Probe, SimStepContext } from '../../core/types';
import { accumulatorOil, orificeKFromRating, type HydElement } from '../../sim/hydraulics';
import { uid } from '../../core/ids';
import { createPort, createPortLabel, createSvgEl } from '../shared/svgHelpers';
import { drawBallCheckSymbol } from '../shared/checkValveSymbol';
import { clearFlow, paintFlow } from './flowPaint';
import { getSignal } from '../../sim/signals';
import { textbookModel } from '../../app/settings';
import { appState } from '../../app/AppState';
import { Modes } from '../../app/modes';
import { attachCutaway, symbolArtIn } from '../cutaway/attach';
import { drawReliefCutaway } from '../cutaway/inline';
import { drawGearUnit } from '../cutaway/gear';
import { readDesign, rotaryUnitHolder, type Design } from '../cutaway/rotaryUnit';
import { OIL_RETURN, oilColor } from '../cutaway/style';
import {
  INK,
  STROKE,
  adjustArrow,
  arrowLine,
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
  tankGlyph,
} from './base';
import { FLOW_THRESHOLD } from '../../sim/pressureScale';
import {
  drawAccumulatorCutaway,
  drawFilterCutaway,
  drawFlowMeterCutaway,
  drawGaugeCutaway,
  drawPressureSwitchCutaway,
  drawTankCutaway,
} from '../cutaway/misc';

export const HYD_PUMP_TYPE = 'hydPump';
export const HYD_PUMP_LS_TYPE = 'hydPumpLS';
export const HYD_TANK_TYPE = 'hydTank';
export const HYD_RELIEF_TYPE = 'hydRelief';
export const HYD_GAUGE_TYPE = 'hydGauge';
export const HYD_FLOW_METER_TYPE = 'hydFlowMeter';
export const HYD_FILTER_TYPE = 'hydFilter';
export const HYD_PRESSURE_SWITCH_TYPE = 'hydPressureSwitch';
export const HYD_ACCUMULATOR_TYPE = 'hydAccumulator';
export const HYD_PUMP_LOOP_TYPE = 'hydPumpLoop';
export const HYD_PRESSURE_SOURCE_TYPE = 'hydPressureSource';

/** Pressure (bar) at which an unprotected pump outlet is capped - standing in for whatever
 * would burst first. A circuit reaching it has no working pressure relief. */
export const PUMP_BURST_PRESSURE = 1000;

/** Pressure band (bar) below its setting over which a compensated pump swivels back to zero. */
export const PC_BAND = 5;

/** Pressure band (bar) over which a load-sensing pump's flow controller regulates. */
export const LS_BAND = 3;
/** Bleed orifice (L/min per √bar) from an LS pump's LS port to tank, which lets the LS line
 * fall back once no valve is signalling - a few tenths of a L/min at working pressure. */
export const LS_BLEED_K = 0.02;

/** Relief valve characteristic: flow per bar above the cracking pressure (pressure override). */
export const RELIEF_GAIN = 10;

/**
 * Fixed-displacement pump driven by an electric motor, drawing from its own tank.
 *
 * Theoretical flow Q = V·n (displacement × speed). With the textbook calculation model (Settings)
 * the pump delivers Q·ηv at any pressure; with the detailed one the internal leakage grows
 * linearly with outlet pressure, so Q·ηv is reached at the rated pressure. A positive-displacement pump always
 * delivers its flow - with nowhere for it to go (no relief valve) the pressure rises until
 * something gives, which is shown as an overpressure warning.
 *
 * The motor can be left always on, or switched by a named signal (e.g. a relay coil "M1").
 *
 * The 'ls' variant is a load-sensing pump: variable displacement with an LS port. Its flow
 * controller holds the outlet at the highest load pressure signalled on LS plus a margin
 * (standby pressure, typically 15-30 bar), so the pump delivers exactly the flow the valves
 * meter out, at only the pressure the heaviest load needs; a pressure cut-off limits the
 * maximum. With no valve open the LS line is vented and the pump idles at standby pressure.
 */
export function createHydPump(
  compLayer: HTMLElement,
  x: number,
  y: number,
  variant: 'standard' | 'ls' = 'standard',
): Component {
  const isLS = variant === 'ls';
  const type = isLS ? HYD_PUMP_LS_TYPE : HYD_PUMP_TYPE;
  const svgW = 100;
  const svgH = 120;
  const shell = createHydShell(compLayer, type, x, y, svgW, svgH, 'Pump', {
    x: 18,
    y: 26,
    w: 76,
    h: 86,
  });
  const g = shell.g;
  const cx = 40;
  const cy = 50;
  const r = 18;
  g.appendChild(
    createSvgEl('circle', { cx, cy, r, fill: '#fff', stroke: INK, 'stroke-width': STROKE }),
  );
  // Filled triangle pointing outwards = hydraulic pump (outlet at the top).
  g.appendChild(
    createSvgEl('polygon', {
      points: `${cx},${cy - r + 1} ${cx - 8},${cy - r + 14} ${cx + 8},${cy - r + 14}`,
      fill: INK,
    }),
  );
  line(g, cx, 10, cx, cy - r);
  // The symbol's circle, triangle and outlet lead: what the cutaway's gear pump replaces.
  const pumpArt = [...g.children];
  // Drive shaft and electric motor.
  line(g, cx + r, cy - 2, 71, cy - 2, { 'stroke-width': 1.5 });
  line(g, cx + r, cy + 2, 71, cy + 2, { 'stroke-width': 1.5 });
  const motor = createSvgEl('circle', {
    cx: 82,
    cy,
    r: 11,
    fill: '#fff',
    stroke: INK,
    'stroke-width': STROKE,
  });
  g.appendChild(motor);
  const m = createSvgEl('text', {
    x: 82,
    y: cy + 4,
    'text-anchor': 'middle',
    'font-size': 11,
    'font-weight': 600,
  });
  m.textContent = 'M';
  g.appendChild(m);
  // Suction line to the reservoir.
  line(g, cx, cy + r, cx, 92);
  tankGlyph(g, cx, 88, 32, 16);
  const signalText = createSvgEl('text', {
    x: 82,
    y: cy - 16,
    'text-anchor': 'middle',
    'font-size': 10,
  });
  g.appendChild(signalText);
  // The motor, shaft and tank stay in the cutaway view; the rest of the symbol (the circle,
  // a variable pump's controls) gives way to the gear pump.
  const driveArt = [...g.children].slice(pumpArt.length);
  // Variable displacement with pressure compensator: the swash-plate arrow through the pump,
  // and the compensator's pilot line from the outlet against its spring.
  const pcG = createSvgEl('g');
  g.appendChild(pcG);
  adjustArrow(pcG, cx, cy, 22);
  if (!isLS) {
    path(pcG, `M ${cx} 20 H 8 V ${cy + 22} H ${cx - 12}`, {
      'stroke-dasharray': '4 3',
      'stroke-width': 1.5,
    });
  }
  springH(pcG, cx - 30, cx - 12, cy + 30, 4);
  const compText = createSvgEl('text', { x: 4, y: 16, 'font-size': 9 });
  pcG.appendChild(compText);
  // LS variant: the load-sensing line from the LS port to the flow controller.
  const lsLine: SVGElement[] = [];
  if (isLS) {
    const l = path(g, `M 10 60 H 16 V ${cy + 22} H ${cx - 12}`, {
      'stroke-dasharray': '4 3',
      'stroke-width': 1.5,
    });
    l.dataset.nodash = '1';
    lsLine.push(l);
    createPortLabel(g, 10, 50, 'LS', { anchor: 'middle', fontSize: 9 });
  }

  const ports: Record<string, ReturnType<typeof createPort>> = {
    P: createPort(g, 'P', cx, 10, 'V'),
  };
  if (isLS) ports.LS = createPort(g, 'LS', 10, 60, 'H', { isPilot: true, pilotDir: -1 });
  shell.setInfoSide('right');

  let displacement = 10; // cm³/rev
  let speed = 1450; // rpm
  /** How the pump is sized: by its 'displacement' (the flow follows from the speed), or by the
   * 'flow' it should give (L/min, unloaded - the displacement follows from the speed). */
  let sizing: 'displacement' | 'flow' = 'displacement';
  /** The flow asked for when sized by flow, L/min at the motor speed, no load. */
  let flowSet = (displacement * speed) / 1000;
  let etaV = 95; // %
  /** Hydromechanical efficiency, %: the shaft has to give T = V·p / (20π·ηhm). */
  let etaHm = 90;
  let ratedPressure = 250; // bar
  let signal = '';
  let running = true;
  /** 'fixed' displacement, or 'pc': variable displacement with a pressure compensator. */
  let control: 'fixed' | 'pc' = 'fixed';
  let compSetting = isLS ? 250 : 150; // bar - for the LS pump, its maximum pressure cut-off
  let margin = 20; // bar - LS pump: pressure kept above the highest load
  /** How it's built - drawn so in the cutaway view (cutaway/rotaryUnit.ts). */
  let design: Design = 'auto';

  /** Displacement, cm³/rev: as set, or what gives the set flow at the motor's speed. */
  function effectiveDisplacement(): number {
    if (sizing === 'flow') return speed > 0 ? (flowSet * 1000) / speed : 0;
    return displacement;
  }
  function theoreticalFlow(): number {
    return (effectiveDisplacement() * speed) / 1000;
  }
  /** The motor runs with no signal set, while the named signal is on, or - written "!S1" -
   * while it is off (e.g. charging an accumulator until a pressure switch cuts the pump out). */
  function signalSaysRun(): boolean {
    const sig = signal.trim();
    if (sig === '') return true;
    if (sig.startsWith('!')) return !getSignal(sig.slice(1));
    return getSignal(sig);
  }
  function refresh(): void {
    signalText.textContent = signal.trim();
    motor.setAttribute('fill', running ? '#d8f5dc' : '#fff');
    const variable = isLS || control === 'pc';
    pcG.style.display = variable ? '' : 'none';
    compText.textContent = isLS
      ? `Δp ${margin} · max ${compSetting} bar`
      : control === 'pc'
        ? `${compSetting} bar`
        : '';
    shell.setDefaultName(
      isLS ? 'Load-sensing pump' : control === 'pc' ? 'Pump (pressure compensated)' : 'Pump',
    );
  }
  refresh();

  /** Flow the pump actually displaces: what it delivers plus what leaks back inside it (with a
   * variable pump this is the swivel angle's share of full displacement). */
  function geometricFlow(q: number, p: number): number {
    if (textbookModel()) return Math.max(0, q) / (etaV / 100);
    const leak = (theoreticalFlow() * (1 - etaV / 100)) / Math.max(1, ratedPressure);
    return Math.max(0, q) + leak * Math.max(0, p);
  }
  /** Readout lines for the drive: hydraulic power out, shaft power and torque in, and the total
   * efficiency ηv·ηhm - the shaft power is P = Q_geo·p / (600·ηhm), T = P / ω. */
  function drivePower(q: number, p: number): string[] {
    const pHyd = (Math.max(0, q) * Math.max(0, p)) / 600;
    const pShaft = (geometricFlow(q, p) * Math.max(0, p)) / (600 * (etaHm / 100));
    const torque = speed > 0 ? (pShaft * 1000) / ((2 * Math.PI * speed) / 60) : 0;
    const lines = [`P ${pHyd.toFixed(2)} kW (shaft ${pShaft.toFixed(2)})`];
    if (pShaft > 0.005) {
      lines.push(`T ${torque.toFixed(1)} Nm · ηtot ${((pHyd / pShaft) * 100).toFixed(0)} %`);
    }
    return lines;
  }

  let probeList: Probe[] = [];
  const comp = hydComponentBase(shell, type, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    probes: () => probeList,
    recompute(): void {
      const next = signalSaysRun();
      if (next !== running) {
        running = next;
        refresh();
      }
    },
    hydElements(): HydElement[] {
      if (!running) return [];
      const qTh = theoreticalFlow();
      const q = textbookModel() ? (qTh * etaV) / 100 : qTh;
      const leak = textbookModel() ? 0 : (qTh * (1 - etaV / 100)) / Math.max(1, ratedPressure);
      if (isLS) {
        return [
          { kind: 'pump', out: 'P', q, leak, comp: compSetting, band: LS_BAND, x: 'LS', margin },
          { kind: 'tank', a: '_S' },
          { kind: 'relief', a: 'P', b: '_S', set: PUMP_BURST_PRESSURE, gain: 100 },
          { kind: 'orifice', a: 'LS', b: '_S', k: LS_BLEED_K },
        ];
      }
      return [
        control === 'pc'
          ? { kind: 'pump', out: 'P', q, leak, comp: compSetting, band: PC_BAND }
          : { kind: 'pump', out: 'P', q, leak },
        { kind: 'tank', a: '_S' },
        { kind: 'relief', a: 'P', b: '_S', set: PUMP_BURST_PRESSURE, gain: 100 },
      ];
    },
    step(_dt: number, ctx: SimStepContext): void {
      const p = ctx.pressureAt('P');
      const q = running ? ctx.elementValue(0) : 0;
      {
        const pHyd = (Math.max(0, q) * Math.max(0, p)) / 600;
        const pShaft = running ? (geometricFlow(q, p) * Math.max(0, p)) / (600 * (etaHm / 100)) : 0;
        const torque = speed > 0 ? (pShaft * 1000) / ((2 * Math.PI * speed) / 60) : 0;
        probeList = [
          { key: 'q', label: 'Flow Q', unit: 'L/min', value: q },
          { key: 'p', label: 'Pressure p', unit: 'bar', value: p },
          { key: 'pHyd', label: 'Hydraulic power out', unit: 'kW', value: pHyd },
          { key: 'pShaft', label: 'Shaft power in', unit: 'kW', value: pShaft },
          { key: 'torque', label: 'Shaft torque T', unit: 'Nm', value: torque },
        ];
      }
      const lines = running ? [`Q ${fmtFlow(q)}`, `p ${fmtBar(p)}`] : ['motor off'];
      if (running) lines.push(...drivePower(q, p));
      if (isLS) {
        const pls = ctx.pressureAt('LS');
        paintFlow(lsLine, pls, 0);
        if (running) lines.splice(2, 0, `LS ${fmtBar(pls)} (Δp ${fmtBar(p - pls)})`);
      }
      if (running && (isLS || control === 'pc')) {
        const qTheo = theoreticalFlow();
        const share = qTheo > 0 ? geometricFlow(q, p) / qTheo : 0;
        lines.splice(1, 0, `displacement ${(Math.min(1, share) * 100).toFixed(0)} %`);
      }
      if (running && p > ratedPressure) lines.push('⚠ above rated pressure');
      if (running && p > PUMP_BURST_PRESSURE * 0.95) lines.push('⚠ no pressure relief!');
      shell.setInfo(lines);
    },
    snapshot(): Record<string, unknown> {
      return {
        ...nameSnapshot(shell),
        sizing,
        // Both kept in step, so switching how it's sized keeps the pump as it is.
        displacement: Number(effectiveDisplacement().toFixed(3)),
        flowSet: Number(theoreticalFlow().toFixed(3)),
        speed,
        etaV,
        etaHm,
        ratedPressure,
        signal,
        ...(isLS ? { margin } : { control }),
        compSetting,
        design,
      };
    },
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      displacement = readNum(data, 'displacement', displacement, 0, 1000);
      speed = readNum(data, 'speed', speed, 0, 10000);
      if (data.sizing === 'displacement' || data.sizing === 'flow') sizing = data.sizing;
      flowSet = readNum(data, 'flowSet', (displacement * speed) / 1000, 0, 10000);
      etaV = readNum(data, 'etaV', etaV, 50, 100);
      etaHm = readNum(data, 'etaHm', etaHm, 50, 100);
      ratedPressure = readNum(data, 'ratedPressure', ratedPressure, 1, 1000);
      if (typeof data.signal === 'string') signal = data.signal;
      if (data.control === 'fixed' || data.control === 'pc') control = data.control;
      compSetting = readNum(data, 'compSetting', compSetting, 1, 1000);
      margin = readNum(data, 'margin', margin, 1, 100);
      design = readDesign(data.design) ?? design;
      running = signal.trim() === '' || signal.trim().startsWith('!');
      refresh();
    },
    reset(): void {
      running = signal.trim() === '' || signal.trim().startsWith('!');
      refresh();
      shell.setInfo([]);
      clearFlow(lsLine);
    },
  });
  // The cutaway view: the pump's rotating group in place of the circle (gear, swash plate or bent
  // axis), turning while the motor runs - a variable pump's plate or barrel at the angle that
  // gives the displacement it's swivelled to.
  const unit = rotaryUnitHolder(cx, cy, 10, cy + r + 4);
  const variablePump = (): boolean => isLS || control === 'pc';
  attachCutaway(
    comp,
    g,
    {
      el: unit.el,
      update(dt, ctx) {
        unit.setDesign(design === 'auto' ? (variablePump() ? 'swash' : 'gear') : design);
        const turning = ctx !== null && running;
        if (turning) unit.turn((speed / 60) * 360 * dt * 0.1);
        let stroke = 1;
        if (ctx && variablePump()) {
          const qTheo = theoreticalFlow();
          const q = running ? ctx.elementValue(0) : 0;
          stroke = qTheo > 0 ? Math.min(1, geometricFlow(q, ctx.pressureAt('P')) / qTheo) : 0;
        }
        unit.setStroke(stroke);
        unit.setOil(
          ctx ? oilColor(ctx.pressureAt('P')) : oilColor(0),
          turning ? OIL_RETURN : oilColor(0),
        );
      },
    },
    () => symbolArtIn(g).filter((el) => !driveArt.includes(el)),
  );
  return comp;
}

/**
 * Ideal pressure source (experimental): gives up to `qMax` L/min, holding `pMax` bar once the
 * circuit takes less - an idealised pump with a perfect pressure compensator, without a motor,
 * displacement or efficiencies. Handy for trying out a circuit before choosing the pump. Its
 * oil comes from, and returns to, the tank as for a pump.
 */
export function createHydPressureSource(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 100;
  const svgH = 80;
  const shell = createHydShell(
    compLayer,
    HYD_PRESSURE_SOURCE_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Pressure source',
    { x: 4, y: 24, w: 32, h: 34 },
  );
  const g = shell.g;
  const cx = 20;
  const cy = 42;
  const r = 14;
  g.appendChild(
    createSvgEl('circle', { cx, cy, r, fill: '#fff', stroke: INK, 'stroke-width': STROKE }),
  );
  // Filled triangle: hydraulic, pointing to the outlet; no shaft - nothing drives it.
  g.appendChild(
    createSvgEl('polygon', {
      points: `${cx},${cy - r + 1} ${cx - 7},${cy - r + 12} ${cx + 7},${cy - r + 12}`,
      fill: INK,
    }),
  );
  const outLine = [line(g, cx, 10, cx, cy - r)];
  const setText = createSvgEl('text', { x: 40, y: 40, 'font-size': 9 });
  const setText2 = createSvgEl('text', { x: 40, y: 51, 'font-size': 9 });
  g.append(setText, setText2);
  const ports = { P: createPort(g, 'P', cx, 10, 'V') };
  shell.setInfoSide('right');

  let qMax = 20; // L/min
  let pMax = 150; // bar
  function refresh(): void {
    setText.textContent = `≤ ${qMax} L/min`;
    setText2.textContent = `≤ ${pMax} bar`;
  }
  refresh();

  let probeList: Probe[] = [];
  const comp = hydComponentBase(shell, HYD_PRESSURE_SOURCE_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    probes: () => probeList,
    hydElements: (): HydElement[] => [
      // A perfect compensator: full flow up to just below pMax, none past it.
      { kind: 'pump', out: 'P', q: qMax, leak: 0, comp: pMax, band: Math.max(0.5, pMax * 0.005) },
      { kind: 'tank', a: '_S' },
      { kind: 'relief', a: 'P', b: '_S', set: PUMP_BURST_PRESSURE, gain: 100 },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const p = ctx.pressureAt('P');
      const q = ctx.elementValue(0);
      probeList = [
        { key: 'q', label: 'Flow Q', unit: 'L/min', value: q },
        { key: 'p', label: 'Pressure p', unit: 'bar', value: p },
        {
          key: 'pHyd',
          label: 'Hydraulic power out',
          unit: 'kW',
          value: (Math.max(0, q) * Math.max(0, p)) / 600,
        },
      ];
      paintFlow(outLine, p, q);
      const limit = q < qMax * 0.98 ? 'pressure limit' : 'flow limit';
      shell.setInfo([
        `Q ${fmtFlow(q)}`,
        `p ${fmtBar(p)}`,
        `P ${((Math.max(0, q) * Math.max(0, p)) / 600).toFixed(2)} kW · ${limit}`,
      ]);
    },
    snapshot: () => ({ ...nameSnapshot(shell), qMax, pMax }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      qMax = readNum(data, 'qMax', qMax, 0, 10000);
      pMax = readNum(data, 'pMax', pMax, 1, 1000);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow(outLine);
    },
  });
  // The cutaway view: an ideal source drawn as a gear pump, turning while it delivers.
  const gears = drawGearUnit(20, 42, 10, 54);
  attachCutaway(
    comp,
    g,
    {
      el: gears.el,
      update(dt, ctx) {
        if (ctx && ctx.elementValue(0) > FLOW_THRESHOLD) gears.turn(150 * dt);
        gears.setOil(ctx ? oilColor(ctx.pressureAt('P')) : oilColor(0), oilColor(0));
      },
    },
    symbolArtIn(g),
  );
  return comp;
}

/** Reservoir connection - a return line ends here at 0 bar (gauge). */
export function createHydTank(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 40;
  const svgH = 40;
  const shell = createHydShell(compLayer, HYD_TANK_TYPE, x, y, svgW, svgH, 'Tank', {
    x: 3,
    y: 10,
    w: 34,
    h: 24,
  });
  tankGlyph(shell.g, 20, 10, 30, 14);
  const ports = { T: createPort(shell.g, 'T', 20, 10, 'V') };
  const comp = hydComponentBase(shell, HYD_TANK_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [{ kind: 'tank', a: 'T' }],
    snapshot: () => nameSnapshot(shell),
    restore: (data: Record<string, unknown>) => restoreName(shell, data),
    step(_dt: number, ctx: SimStepContext): void {
      const q = -ctx.flowAt('T');
      shell.setInfo(Math.abs(q) >= 0.005 ? [fmtFlow(q)] : []);
    },
    reset: () => shell.setInfo([]),
  });
  attachCutaway(comp, shell.g, drawTankCutaway(), symbolArtIn(shell.g));
  return comp;
}

/**
 * Direct-operated pressure relief valve, P → T. Closed until the inlet pressure reaches the
 * setting; beyond that it opens just far enough to pass whatever flow is needed to keep it
 * there (plus a small override: RELIEF_GAIN L/min per bar).
 */
export function createHydRelief(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 80;
  const svgH = 100;
  const shell = createHydShell(compLayer, HYD_RELIEF_TYPE, x, y, svgW, svgH, 'Relief valve', {
    x: 10,
    y: 26,
    w: 66,
    h: 48,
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
  // Flow path drawn P (top) → T (bottom).
  const pLead = [line(g, 40, 10, 40, 30)];
  const tLead = [line(g, 40, 70, 40, 90)];
  const arrowG = createSvgEl('g', { class: 'hydSpool' });
  g.appendChild(arrowG);
  // Normally closed: the flow arrow sits off the P-T line until the valve opens.
  const throughArrow = arrowLine(arrowG, 47, 36, 47, 64);
  springH(g, 55, 75, 50);
  adjustArrow(g, 65, 50, 10);
  // Pilot line from the inlet.
  const pilotLine = [
    path(g, 'M 40 20 H 14 V 60 H 25', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 }),
  ];
  pilotLine[0]!.dataset.nodash = '1';
  createPortLabel(g, 47, 14, 'P', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, 47, 96, 'T', { anchor: 'start', fontSize: 10 });
  const setText = createSvgEl('text', { x: 58, y: 34, 'font-size': 10 });
  g.appendChild(setText);

  const ports = {
    P: createPort(g, 'P', 40, 10, 'V'),
    T: createPort(g, 'T', 40, 90, 'V'),
  };
  let setting = 100;
  function refresh(): void {
    setText.textContent = `${setting} bar`;
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_RELIEF_TYPE, x, y, svgW, svgH, ports);
  const art = symbolArtIn(g);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'relief', a: 'P', b: 'T', set: setting, gain: RELIEF_GAIN },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      const open = q > 0.01;
      arrowG.setAttribute('transform', open ? 'translate(-7,0)' : '');
      shell.setInfo(
        open ? [`Q ${fmtFlow(q)}`, `Δp ${fmtBar(ctx.pressureAt('P') - ctx.pressureAt('T'))}`] : [],
      );
      const pP = ctx.pressureAt('P');
      paintFlow(pLead, pP, q);
      paintFlow(throughArrow, pP, q);
      paintFlow(tLead, ctx.pressureAt('T'), q);
      paintFlow(pilotLine, pP, 0);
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
      clearFlow([...pLead, ...tLead, ...throughArrow, ...pilotLine]);
    },
  });
  // The setting shows as the adjusting screw instead.
  attachCutaway(
    comp,
    g,
    drawReliefCutaway(() => setting),
    [...art, setText],
  );
  return comp;
}

/** Pressure gauge: reads the pressure of the line it is connected to. */
export function createHydGauge(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 40;
  const svgH = 60;
  const shell = createHydShell(compLayer, HYD_GAUGE_TYPE, x, y, svgW, svgH, 'Pressure gauge', {
    x: 4,
    y: 8,
    w: 32,
    h: 32,
  });
  const g = shell.g;
  g.appendChild(
    createSvgEl('circle', {
      cx: 20,
      cy: 24,
      r: 14,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  const needle = createSvgEl('g');
  g.appendChild(needle);
  arrowLine(needle, 20, 24, 29, 15);
  line(g, 20, 38, 20, 50);
  const ports = { P: createPort(g, 'P', 20, 50, 'V') };
  shell.setInfoSide('right');
  let range = 250;
  let probeList: Probe[] = [];
  const comp = hydComponentBase(shell, HYD_GAUGE_TYPE, x, y, svgW, svgH, ports);
  function setNeedle(p: number): void {
    // Needle sweeps 270° from -225° (0) to +45° (full scale).
    const frac = Math.max(0, Math.min(1, p / range));
    const deg = -225 + 270 * frac + 45;
    needle.setAttribute('transform', `rotate(${deg} 20 24)`);
  }
  setNeedle(0);
  Object.assign(comp, {
    probes: () => probeList,
    step(_dt: number, ctx: SimStepContext): void {
      const p = ctx.pressureAt('P');
      probeList = [{ key: 'p', label: 'Pressure p', unit: 'bar', value: p }];
      setNeedle(p);
      shell.setInfo([fmtBar(p)]);
    },
    snapshot: () => ({ ...nameSnapshot(shell), range }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      range = readNum(data, 'range', range, 1, 1000);
    },
    reset(): void {
      setNeedle(0);
      shell.setInfo([]);
    },
  });
  attachCutaway(
    comp,
    g,
    drawGaugeCutaway(() => range),
    symbolArtIn(g),
  );
  return comp;
}

/**
 * Flow meter, put in a line: shows the flow through it right now, IN → OUT (negative the other
 * way), and the volume that has passed since the simulation started - e.g. the oil one stroke
 * takes. It barely restricts the line: about 0.25 bar at 100 L/min.
 */
export function createHydFlowMeter(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 40;
  const svgH = 80;
  const shell = createHydShell(compLayer, HYD_FLOW_METER_TYPE, x, y, svgW, svgH, 'Flow meter', {
    x: 4,
    y: 24,
    w: 32,
    h: 32,
  });
  const g = shell.g;
  const inLead = [line(g, 20, 70, 20, 54)];
  const outLead = [line(g, 20, 26, 20, 10)];
  g.appendChild(
    createSvgEl('circle', {
      cx: 20,
      cy: 40,
      r: 14,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // The direction it counts as positive, IN → OUT.
  arrowLine(g, 20, 50, 20, 30);
  const ports = {
    IN: createPort(g, 'IN', 20, 70, 'V'),
    OUT: createPort(g, 'OUT', 20, 10, 'V'),
  };
  shell.setInfoSide('right');
  let total = 0;
  let probeList: Probe[] = [];
  const comp = hydComponentBase(shell, HYD_FLOW_METER_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'orifice', a: 'IN', b: 'OUT', k: orificeKFromRating(100, 0.25) },
    ],
    probes: () => probeList,
    step(dt: number, ctx: SimStepContext): void {
      const q = ctx.elementValue(0);
      total += (Math.abs(q) * dt) / 60;
      probeList = [
        { key: 'q', label: 'Flow Q', unit: 'L/min', value: q },
        { key: 'p', label: 'Pressure p', unit: 'bar', value: ctx.pressureAt('IN') },
      ];
      shell.setInfo([`Q ${fmtFlow(q)}`, `Σ ${total.toFixed(total < 10 ? 2 : 1)} L`]);
      paintFlow(inLead, ctx.pressureAt('IN'), q);
      paintFlow(outLead, ctx.pressureAt('OUT'), q);
    },
    snapshot: () => ({ ...nameSnapshot(shell) }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
    },
    reset(): void {
      total = 0;
      shell.setInfo([]);
      clearFlow([...inLead, ...outLead]);
    },
  });
  attachCutaway(comp, g, drawFlowMeterCutaway(), symbolArtIn(g));
  return comp;
}

/**
 * Filter, e.g. in the return line: a small pressure drop while clean (0.5 bar at its nominal
 * flow), growing as the element clogs (`clogged`, %). Its bypass check (cracking at 2 bar, on by
 * default) then opens and lets the oil past unfiltered rather than letting the pressure build up.
 */
export function createHydFilter(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 100;
  const svgH = 80;
  const shell = createHydShell(compLayer, HYD_FILTER_TYPE, x, y, svgW, svgH, 'Filter', {
    x: 20,
    y: 20,
    w: 66,
    h: 40,
  });
  const g = shell.g;
  // Flow drawn IN (top) → OUT (bottom), as in a return line down to tank.
  const inLead = [line(g, 40, 10, 40, 24)];
  const outLead = [line(g, 40, 56, 40, 70)];
  g.appendChild(
    createSvgEl('path', {
      d: 'M 40 24 L 56 40 L 40 56 L 24 40 Z',
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // The filter element, across the flow.
  path(g, 'M 26 40 H 54', { 'stroke-dasharray': '3 2', 'stroke-width': 1.5 });
  const bypassG = createSvgEl('g');
  g.appendChild(bypassG);
  const ports = {
    IN: createPort(g, 'IN', 40, 10, 'V'),
    OUT: createPort(g, 'OUT', 40, 70, 'V'),
  };
  shell.setInfoSide('right');

  let qNom = 60; // L/min at 0.5 bar through a clean element
  let clogged = 0; // %
  let bypass = true;
  // Bypass drawn in its free-flow direction, IN (top) → OUT (bottom).
  let bypassIn: SVGElement[] = [];
  let bypassOut: SVGElement[] = [];
  function refresh(): void {
    bypassG.replaceChildren();
    bypassIn = [];
    bypassOut = [];
    if (!bypass) return;
    const glyph = drawBallCheckSymbol(bypassG, 76, 40, 'vertical', -1, 0.6);
    bypassIn = [
      path(bypassG, 'M 40 16 H 76 V 26'),
      line(bypassG, 76, 26, 76, Math.min(glyph.inPoint.y, glyph.outPoint.y)),
    ];
    bypassOut = [
      line(bypassG, 76, Math.max(glyph.inPoint.y, glyph.outPoint.y), 76, 54),
      path(bypassG, 'M 76 54 V 64 H 40'),
    ];
  }
  refresh();

  const comp = hydComponentBase(shell, HYD_FILTER_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements(): HydElement[] {
      const els: HydElement[] = [
        {
          kind: 'orifice',
          a: 'IN',
          b: 'OUT',
          k: orificeKFromRating(qNom, 0.5) * (1 - clogged / 100),
        },
      ];
      if (bypass) {
        els.push({ kind: 'check', a: 'IN', b: 'OUT', crack: 2, k: orificeKFromRating(qNom, 1) });
      }
      return els;
    },
    step(_dt: number, ctx: SimStepContext): void {
      const qMain = ctx.elementValue(0);
      const qBypass = bypass ? ctx.elementValue(1) : 0;
      const pIn = ctx.pressureAt('IN');
      const pOut = ctx.pressureAt('OUT');
      const lines: string[] = [];
      if (Math.abs(qMain + qBypass) >= 0.005) {
        lines.push(`Q ${fmtFlow(qMain + qBypass)}`, `Δp ${fmtBar(pIn - pOut)}`);
      }
      if (qBypass > 0.05) lines.push(`bypass ${fmtFlow(qBypass)}`);
      shell.setInfo(lines);
      paintFlow(inLead, pIn, qMain + qBypass);
      paintFlow(outLead, pOut, qMain + qBypass);
      paintFlow(bypassIn, pIn, qBypass);
      paintFlow(bypassOut, pOut, qBypass);
    },
    snapshot: () => ({ ...nameSnapshot(shell), qNom, clogged, bypass }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      qNom = readNum(data, 'qNom', qNom, 0.5, 2000);
      clogged = readNum(data, 'clogged', clogged, 0, 100);
      if ('bypass' in data) bypass = Boolean(data.bypass);
      refresh();
    },
    reset(): void {
      shell.setInfo([]);
      clearFlow([...inLead, ...outLead, ...bypassIn, ...bypassOut]);
    },
  });
  attachCutaway(
    comp,
    g,
    drawFilterCutaway(
      () => clogged / 100,
      () => bypass,
    ),
    () => symbolArtIn(g),
  );
  return comp;
}

/**
 * Pressure switch: publishes its signal (e.g. "S1") while the pressure is at or above the
 * setting, with a small hysteresis so it doesn't chatter. Electrical contacts and PLC inputs
 * bound to the same name follow it.
 */
export function createHydPressureSwitch(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 60;
  const svgH = 60;
  const shell = createHydShell(
    compLayer,
    HYD_PRESSURE_SWITCH_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Pressure switch',
    { x: 8, y: 8, w: 44, h: 34 },
  );
  const g = shell.g;
  g.appendChild(
    createSvgEl('rect', {
      x: 12,
      y: 12,
      width: 36,
      height: 24,
      fill: '#fff',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  // Electrical changeover glyph inside.
  line(g, 18, 28, 26, 28, { 'stroke-width': 1.5 });
  const blade = line(g, 26, 28, 38, 20, { 'stroke-width': 1.5 });
  line(g, 38, 28, 42, 28, { 'stroke-width': 1.5 });
  path(g, 'M 30 50 V 36', { 'stroke-dasharray': '4 3', 'stroke-width': 1.5 });
  const keyText = createSvgEl('text', { x: 30, y: 9, 'text-anchor': 'middle', 'font-size': 10 });
  g.appendChild(keyText);
  const ports = { P: createPort(g, 'P', 30, 50, 'V') };
  shell.setInfoSide('right');
  let setting = 50;
  let key = 'S1';
  let on = false;
  function refresh(): void {
    keyText.textContent = `${key} ≥ ${setting} bar`;
    blade.setAttribute('y2', on ? '28' : '20');
  }
  refresh();
  const comp = hydComponentBase(shell, HYD_PRESSURE_SWITCH_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    step(_dt: number, ctx: SimStepContext): void {
      const p = ctx.pressureAt('P');
      const hyst = Math.max(0.5, setting * 0.05);
      const next = on ? p >= setting - hyst : p >= setting;
      if (next !== on) {
        on = next;
        refresh();
      }
      if (key.trim()) ctx.emitSignal(key, on);
      shell.setInfo([`${fmtBar(p)} · ${on ? 'ON' : 'off'}`]);
    },
    snapshot: () => ({ ...nameSnapshot(shell), setting, key }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      setting = readNum(data, 'setting', setting, 0, 700);
      if (typeof data.key === 'string') key = data.key;
      refresh();
    },
    reset(): void {
      on = false;
      refresh();
      shell.setInfo([]);
    },
  });
  attachCutaway(
    comp,
    g,
    drawPressureSwitchCutaway(() => on),
    symbolArtIn(g),
  );
  return comp;
}

/**
 * Gas-loaded (bladder) accumulator. Pre-charged with nitrogen to p0, it takes in oil only once the
 * line pressure exceeds p0, compressing the gas: (p + 1)·V_gas^n = (p0 + 1)·V0^n in absolute bar
 * (n = 1 isothermal for slow charging, 1.4 adiabatic for fast cycles). When the line pressure
 * falls it gives the oil back - an energy store that can briefly deliver far more flow than the
 * pump. Starts empty.
 */
export function createHydAccumulator(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 60;
  const svgH = 100;
  const shell = createHydShell(compLayer, HYD_ACCUMULATOR_TYPE, x, y, svgW, svgH, 'Accumulator', {
    x: 10,
    y: 12,
    w: 40,
    h: 70,
  });
  const g = shell.g;
  const top = 14;
  const bot = 80;
  const clipId = `acc-clip-${uid()}`;
  const defs = createSvgEl('defs');
  const clip = createSvgEl('clipPath', { id: clipId });
  clip.appendChild(createSvgEl('rect', { x: 12, y: top, width: 36, height: bot - top, rx: 18 }));
  defs.appendChild(clip);
  g.appendChild(defs);
  g.appendChild(
    createSvgEl('rect', { x: 12, y: top, width: 36, height: bot - top, rx: 18, fill: '#fff' }),
  );
  // Oil (below the separator) and the separating bladder/piston line, moved with the oil level.
  const oilRect = createSvgEl('rect', {
    x: 12,
    y: bot,
    width: 36,
    height: 0,
    fill: '#cfe1f7',
    'clip-path': `url(#${clipId})`,
  });
  g.appendChild(oilRect);
  const separator = line(g, 12, 50, 48, 50);
  const gasLabel = createSvgEl('text', {
    x: 30,
    y: 32,
    'text-anchor': 'middle',
    'font-size': 9,
    fill: '#555',
  });
  gasLabel.textContent = 'N₂';
  g.appendChild(gasLabel);
  g.appendChild(
    createSvgEl('rect', {
      x: 12,
      y: top,
      width: 36,
      height: bot - top,
      rx: 18,
      fill: 'none',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  const lead = [line(g, 30, 90, 30, bot)];
  const ports = { P: createPort(g, 'P', 30, 90, 'V') };
  shell.setInfoSide('left');

  let volume = 2; // L, nominal (gas) volume
  let precharge = 60; // bar
  let n = 1.4;
  let oil = 0; // L currently held

  function params(): { volume: number; precharge: number; n: number } {
    return { volume, precharge, n };
  }
  function drawLevel(): void {
    // The separator sits at the oil level; with no oil it rests on the bottom (fully expanded
    // bladder at pre-charge pressure).
    const frac = Math.max(0, Math.min(1, oil / volume));
    const yLevel = bot - 6 - frac * (bot - top - 12);
    separator.setAttribute('y1', String(yLevel));
    separator.setAttribute('y2', String(yLevel));
    oilRect.setAttribute('y', String(yLevel));
    oilRect.setAttribute('height', String(Math.max(0, bot - yLevel)));
  }
  drawLevel();

  const comp = hydComponentBase(shell, HYD_ACCUMULATOR_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    hydElements: (): HydElement[] => [
      { kind: 'accumulator', a: 'P', volume, precharge, n, oilPrev: oil },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const p = ctx.pressureAt('P');
      oil = accumulatorOil(params(), p);
      drawLevel();
      const q = ctx.elementValue(0);
      const lines = [`p ${fmtBar(p)}`, `oil ${oil.toFixed(2)} L of ${volume} L`];
      if (Math.abs(q) >= 0.005)
        lines.push(`${q > 0 ? 'charging' : 'discharging'} ${fmtFlow(Math.abs(q))}`);
      else if (p < precharge) lines.push(`below pre-charge (${precharge} bar)`);
      shell.setInfo(lines);
      paintFlow(lead, p, q);
    },
    snapshot: () => ({ ...nameSnapshot(shell), volume, precharge, n }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      volume = readNum(data, 'volume', volume, 0.01, 1000);
      precharge = readNum(data, 'precharge', precharge, 0, 700);
      n = readNum(data, 'n', n, 1, 1.4);
      drawLevel();
    },
    reset(): void {
      oil = 0;
      drawLevel();
      shell.setInfo([]);
      clearFlow(lead);
    },
  });
  attachCutaway(
    comp,
    g,
    drawAccumulatorCutaway(() => oil / Math.max(0.01, volume)),
    symbolArtIn(g),
  );
  return comp;
}

/**
 * Over-centre variable-displacement pump for closed circuits (hydrostatic transmissions). Both
 * ports are working ports: with the swash plate on one side of centre (lever right) it draws
 * from A and delivers into B, past centre the other way round, at zero it delivers nothing - so the one
 * lever sets the speed and direction of the motor it drives, steplessly.
 *
 * Its internal leakage goes to the case drain (tank) from whichever side is pressurised, so the
 * closed loop slowly loses oil - which is why a closed circuit needs a charge pump feeding the
 * low-pressure side through make-up check valves.
 */
export function createHydPumpLoop(compLayer: HTMLElement, x: number, y: number): Component {
  const svgW = 100;
  const svgH = 120;
  const shell = createHydShell(
    compLayer,
    HYD_PUMP_LOOP_TYPE,
    x,
    y,
    svgW,
    svgH,
    'Over-centre pump',
    { x: 18, y: 36, w: 76, h: 48 },
  );
  const g = shell.g;
  const cx = 40;
  const cy = 60;
  const r = 18;
  g.appendChild(
    createSvgEl('circle', { cx, cy, r, fill: '#fff', stroke: INK, 'stroke-width': STROKE }),
  );
  // Two outward triangles: a pump that can deliver from either port.
  g.appendChild(
    createSvgEl('polygon', {
      points: `${cx},${cy - r + 1} ${cx - 7},${cy - r + 12} ${cx + 7},${cy - r + 12}`,
      fill: INK,
    }),
  );
  g.appendChild(
    createSvgEl('polygon', {
      points: `${cx},${cy + r - 1} ${cx - 7},${cy + r - 12} ${cx + 7},${cy + r - 12}`,
      fill: INK,
    }),
  );
  adjustArrow(g, cx, cy, 22);
  // Leads drawn from each port into the pump.
  const leadA = [line(g, cx, 10, cx, cy - r)];
  const leadB = [line(g, cx, 110, cx, cy + r)];
  // Case drain, dashed, to its own tank.
  path(g, `M ${cx - r + 4} ${cy + 10} H 8 V 92`, {
    'stroke-dasharray': '4 3',
    'stroke-width': 1.5,
  });
  tankGlyph(g, 8, 92, 14, 8);
  // Drive shaft and electric motor.
  line(g, cx + r, cy - 2, 71, cy - 2, { 'stroke-width': 1.5 });
  line(g, cx + r, cy + 2, 71, cy + 2, { 'stroke-width': 1.5 });
  g.appendChild(
    createSvgEl('circle', {
      cx: 82,
      cy,
      r: 11,
      fill: '#d8f5dc',
      stroke: INK,
      'stroke-width': STROKE,
    }),
  );
  const m = createSvgEl('text', {
    x: 82,
    y: cy + 4,
    'text-anchor': 'middle',
    'font-size': 11,
    'font-weight': 600,
  });
  m.textContent = 'M';
  g.appendChild(m);
  createPortLabel(g, cx + 8, 14, 'A', { anchor: 'start', fontSize: 10 });
  createPortLabel(g, cx + 8, 112, 'B', { anchor: 'start', fontSize: 10 });
  const ports = {
    A: createPort(g, 'A', cx, 10, 'V'),
    B: createPort(g, 'B', cx, 110, 'V'),
  };
  shell.setInfoSide('right');

  // The swash-plate lever: a slider beside the pump while simulating (see app.css).
  const lever = document.createElement('input');
  lever.type = 'range';
  lever.min = '-100';
  lever.max = '100';
  lever.step = '5';
  lever.value = '0';
  lever.className = 'swashLever';
  lever.title =
    'Swash plate: right = deliver from A, left = deliver from B, middle = zero (double-click to centre)';
  for (const ev of ['mousedown', 'pointerdown', 'click', 'dblclick'] as const) {
    lever.addEventListener(ev, (e) => e.stopPropagation());
  }
  shell.el.appendChild(lever);

  let displacement = 28; // cm³/rev at full swash
  let speed = 1500; // rpm
  let etaV = 95; // % at rated pressure
  let etaHm = 90; // % hydromechanical
  let ratedPressure = 300; // bar
  /** Swash plate, −1 … +1. */
  let swash = 0;
  /** How it's built - drawn so in the cutaway view (cutaway/rotaryUnit.ts). */
  let design: Design = 'auto';

  lever.addEventListener('input', () => {
    if (appState.mode === Modes.STOP) return;
    swash = Number(lever.value) / 100;
  });
  lever.addEventListener('dblclick', () => {
    swash = 0;
    lever.value = '0';
  });

  function maxFlow(): number {
    return (displacement * speed) / 1000;
  }
  /** Leakage per side, L/min per bar: (1 − ηv) of full flow lost at rated pressure. */
  function leakCoef(): number {
    if (textbookModel()) return 0;
    return (maxFlow() * (1 - etaV / 100)) / Math.max(1, ratedPressure);
  }

  let probeList: Probe[] = [];
  const comp = hydComponentBase(shell, HYD_PUMP_LOOP_TYPE, x, y, svgW, svgH, ports);
  Object.assign(comp, {
    probes: () => probeList,
    hydElements: (): HydElement[] => [
      // Lever right (+): deliver out of B, drawing from A; left: the other way round.
      {
        kind: 'loopPump',
        a: 'B',
        b: 'A',
        q: swash * maxFlow() * (textbookModel() ? etaV / 100 : 1),
      },
      { kind: 'tank', a: '_D' },
      // Leakage to the case drain from each side (linear in pressure).
      { kind: 'relief', a: 'A', b: '_D', set: 0, gain: leakCoef() },
      { kind: 'relief', a: 'B', b: '_D', set: 0, gain: leakCoef() },
      // Burst protection, should the circuit have no relief valves.
      { kind: 'relief', a: 'A', b: '_D', set: PUMP_BURST_PRESSURE, gain: 100 },
      { kind: 'relief', a: 'B', b: '_D', set: PUMP_BURST_PRESSURE, gain: 100 },
    ],
    step(_dt: number, ctx: SimStepContext): void {
      const pA = ctx.pressureAt('A');
      const pB = ctx.pressureAt('B');
      const qA = ctx.flowAt('A'); // out of the pump at A
      // Delivered flow: what leaves the outlet side (B with the lever right, A with it left).
      const q = Math.max(0, swash >= 0 ? ctx.flowAt('B') : qA);
      const dp = Math.abs(pA - pB);
      {
        const pHyd = (dp * q) / 600;
        const pShaft = (Math.abs(swash) * maxFlow() * dp) / (600 * (etaHm / 100));
        probeList = [
          { key: 'q', label: 'Flow Q', unit: 'L/min', value: q },
          { key: 'dp', label: 'Pressure difference Δp', unit: 'bar', value: dp },
          { key: 'pHyd', label: 'Hydraulic power out', unit: 'kW', value: pHyd },
          { key: 'pShaft', label: 'Shaft power in', unit: 'kW', value: pShaft },
        ];
      }
      const lines = [`swash ${swash > 0 ? '+' : ''}${Math.round(swash * 100)} %`];
      if (Math.abs(swash) > 0.004) {
        lines.push(`Q ${fmtFlow(q)} out of ${swash >= 0 ? 'B' : 'A'}`);
        // Shaft: the swash plate displaces |swash|·Vmax·n whatever leaks; T = V·Δp / (20π·ηhm).
        const pHyd = (dp * q) / 600;
        const pShaft = (Math.abs(swash) * maxFlow() * dp) / (600 * (etaHm / 100));
        const torque = speed > 0 ? (pShaft * 1000) / ((2 * Math.PI * speed) / 60) : 0;
        lines.push(`Δp ${fmtBar(dp)}`);
        lines.push(`P ${pHyd.toFixed(2)} kW (shaft ${pShaft.toFixed(2)})`);
        if (pShaft > 0.005) {
          lines.push(`T ${torque.toFixed(1)} Nm · ηtot ${((pHyd / pShaft) * 100).toFixed(0)} %`);
        }
      }
      if (Math.max(pA, pB) > PUMP_BURST_PRESSURE * 0.95) lines.push('⚠ no pressure relief!');
      shell.setInfo(lines);
      paintFlow(leadA, pA, -qA);
      paintFlow(leadB, pB, -ctx.flowAt('B'));
    },
    snapshot: () => ({
      ...nameSnapshot(shell),
      displacement,
      speed,
      etaV,
      etaHm,
      ratedPressure,
      design,
    }),
    restore(data: Record<string, unknown>): void {
      restoreName(shell, data);
      displacement = readNum(data, 'displacement', displacement, 0, 1000);
      speed = readNum(data, 'speed', speed, 0, 10000);
      etaV = readNum(data, 'etaV', etaV, 50, 100);
      etaHm = readNum(data, 'etaHm', etaHm, 50, 100);
      ratedPressure = readNum(data, 'ratedPressure', ratedPressure, 1, 1000);
      design = readDesign(data.design) ?? design;
    },
    reset(): void {
      swash = 0;
      lever.value = '0';
      shell.setInfo([]);
      clearFlow([...leadA, ...leadB]);
    },
  });
  // The cutaway view: the rotating group, its swash plate (or barrel) tilted either way with the
  // lever - over centre, the flow reverses.
  const unit = rotaryUnitHolder(cx, cy, 10, 110);
  attachCutaway(
    comp,
    g,
    {
      el: unit.el,
      update(dt, ctx) {
        unit.setDesign(design === 'auto' ? 'swash' : design);
        if (ctx) unit.turn((speed / 60) * 360 * dt * 0.1);
        unit.setStroke(ctx ? swash : 0);
        unit.setOil(
          ctx ? oilColor(ctx.pressureAt('A')) : oilColor(0),
          ctx ? oilColor(ctx.pressureAt('B')) : oilColor(0),
        );
      },
    },
    symbolArtIn(g),
  );
  return comp;
}
