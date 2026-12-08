import { afterEach, describe, expect, it } from 'vitest';
import type { SimStepContext } from '../../core/types';
import { appState } from '../../app/AppState';
import { resetSettings, updateSettings } from '../../app/settings';
import { createHydValve43 } from '../hyd/valves';
import { createHydCylinderDouble, createHydMotor } from '../hyd/actuators';
import { createHydPump } from '../hyd/supply';
import { SPOOL_SHIFT, drawSpoolCutaway, fourWaySpec } from './spoolCutaway';
import { drawSpoolDividerCutaway } from './misc';
import { oilColor } from './style';

const layer = (): HTMLElement => document.createElement('div');

/** A step's context with these pressures (bar) and no flow. */
function ctxWith(p: Record<string, number>): SimStepContext {
  return {
    dt: 1 / 60,
    pressureAt: (port) => p[port] ?? 0,
    flowAt: () => 0,
    elementValue: () => 0,
    elementLocked: () => false,
    isPressurized: (port) => (p[port] ?? 0) > 1,
    emitSignal: () => {},
    readSignal: () => false,
  };
}

/** The oil colour in the bore at `x` (null where a land is). */
function boreOilAt(el: SVGGElement, x: number): string | null {
  const spaces = [...el.querySelectorAll<SVGRectElement>('rect[height="15"]')].filter(
    (r) => r.style.display !== 'none',
  );
  const hit = spaces.find((r) => {
    const x0 = Number(r.getAttribute('x'));
    return x >= x0 && x <= x0 + Number(r.getAttribute('width'));
  });
  return hit?.getAttribute('fill') ?? null;
}

describe('cutaway view', () => {
  afterEach(() => {
    resetSettings();
    appState.components = [];
  });

  it('swaps the symbols for the cutaways and back', () => {
    const valve = createHydValve43(layer(), 0, 0);
    const cyl = createHydCylinderDouble(layer(), 0, 0);
    const cut = (c: { el: HTMLElement }): SVGElement => c.el.querySelector('.cutaway')!;
    expect(cut(valve).style.display).toBe('none');
    expect(cut(cyl).style.display).toBe('none');
    updateSettings({ componentView: 'cutaway' });
    expect(cut(valve).style.display).toBe('');
    expect(cut(cyl).style.display).toBe('');
    expect(valve.el.querySelector<SVGElement>('.hydSpool')!.style.display).toBe('none');
    // The ports stay.
    expect(valve.el.querySelectorAll('.port').length).toBe(4);
    updateSettings({ componentView: 'symbol' });
    expect(cut(valve).style.display).toBe('none');
  });

  it('4/3 closed centre: the spool joins P to A only when pushed right', () => {
    const spool = drawSpoolCutaway(fourWaySpec('solenoid', 'solenoid', true, true));
    const ctx = ctxWith({ P: 100, A: 0, B: 0, T: 0 });
    const red = oilColor(100);
    spool.update(0, ctx);
    // Centred: P's groove (120) is under its land, A's (92) and B's (148) shut off on their own.
    expect(boreOilAt(spool.el, 120)).toBeNull();
    expect(boreOilAt(spool.el, 92)).not.toBe(red);
    expect(boreOilAt(spool.el, 148)).not.toBe(red);
    // Pushed right: P's groove opens on its left, into the space over A.
    spool.setTarget(SPOOL_SHIFT);
    spool.update(1, ctx);
    expect(boreOilAt(spool.el, 92)).toBe(red);
    expect(boreOilAt(spool.el, 148)).not.toBe(red);
    // Pushed left: to B instead.
    spool.setTarget(-SPOOL_SHIFT);
    spool.update(1, ctx);
    expect(boreOilAt(spool.el, 148)).toBe(red);
    expect(boreOilAt(spool.el, 92)).not.toBe(red);
  });

  it('pumps and motors are drawn by their design: gear, swash plate or bent axis', () => {
    const pump = createHydPump(layer(), 0, 0);
    const motor = createHydMotor(layer(), 0, 0, 'variable');
    const gearTeeth = (c: { el: HTMLElement }): number =>
      c.el.querySelectorAll('.cutaway polygon').length;
    // Automatic: a fixed pump has gears, a variable motor a swash plate (no gear teeth).
    expect(gearTeeth(pump)).toBe(2);
    expect(gearTeeth(motor)).toBe(0);
    pump.restore({ ...pump.snapshot(), design: 'bent' });
    expect(pump.snapshot()).toMatchObject({ design: 'bent' });
  });

  it('spool flow divider: the spool moves over the outlet it throttles', () => {
    let sleeve = -0.4; // the solver's sleeve: − throttles A, + throttles B
    const cut = drawSpoolDividerCutaway(() => sleeve);
    // The end lands are the 5 px wide steel rects; the left one meters A's groove (x 27-33).
    const landXs = (): number[] =>
      [...cut.el.querySelectorAll<SVGRectElement>('rect[width="5.00"]')].map((r) =>
        Number(r.getAttribute('x')),
      );
    const ctx = ctxWith({ P: 80, A: 15, B: 70 });
    cut.update(1, ctx);
    const [left, right] = landXs();
    // Left land moved right, onto A's groove; the right land clear of B's (67-73).
    expect(left! + 5).toBeGreaterThan(30);
    expect(right!).toBeGreaterThan(73);
    sleeve = 0.4;
    cut.update(1, ctx);
    const [left2, right2] = landXs();
    expect(right2!).toBeLessThan(70);
    expect(left2! + 5).toBeLessThan(27);
  });
});
