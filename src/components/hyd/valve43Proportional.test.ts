import { beforeEach, describe, expect, it } from 'vitest';
import { appState } from '../../app/AppState';
import { Modes } from '../../app/modes';
import { resetHydraulics, stepSimulation } from '../../sim/engine';
import { resetSignals, setSignal } from '../../sim/signals';
import { createHydValve43 } from './valves';
import type { Component } from '../../core/types';
import type { HydElement } from '../../sim/hydraulics';

const layer = (): HTMLElement => document.createElement('div');

/** The P→A metering orifice's k while the valve is in the P→A position. */
function kPA(valve: Component): number {
  const els = (valve as Component & { hydElements(): HydElement[] }).hydElements();
  const pa = els.find((e) => e.kind === 'orifice' && e.a === 'P' && e.b === 'A');
  return pa && 'k' in pa ? pa.k : 0;
}

describe('4/3 valve, proportional', () => {
  beforeEach(() => {
    appState.components = [];
    appState.connections = [];
    resetHydraulics();
    resetSignals();
    appState.setMode(Modes.PLAY);
  });

  it('by hand: opens as far as the lever is pushed; with spring return, back to centre', () => {
    const valve = createHydValve43(layer(), 0, 0);
    valve.restore({ ...valve.snapshot(), actuation: 'lever', operation: 'onoff' });
    appState.addComponent(valve);
    const slider = valve.el.querySelector<HTMLInputElement>('input.lsLever')!;
    slider.value = '100';
    slider.dispatchEvent(new Event('input'));
    const full = kPA(valve);
    expect(full).toBeGreaterThan(0);

    valve.restore({ ...valve.snapshot(), operation: 'proportional', springReturn: true });
    slider.value = '50';
    slider.dispatchEvent(new Event('input'));
    expect(kPA(valve)).toBeCloseTo(full / 2, 5);
    expect(valve.probes!()[0]!.value).toBeCloseTo(-0.5);
    slider.dispatchEvent(new Event('change'));
    expect(valve.probes!()[0]!.value).toBe(0);
    expect(kPA(valve)).toBe(0);
  });

  it('with solenoids: ramps to the set stroke', () => {
    const valve = createHydValve43(layer(), 0, 0);
    valve.restore({
      ...valve.snapshot(),
      actuation: 'solenoid',
      operation: 'proportional',
      solenoidStroke: 60,
      keyLeft: 'Y1',
    });
    appState.addComponent(valve);
    setSignal('Y1', true);
    for (let i = 0; i < 60; i++) stepSimulation(1 / 60);
    expect(valve.probes!()[0]!.value).toBeCloseTo(-0.6, 3);
  });
});
