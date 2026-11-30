import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetSettings, updateSettings } from '../../app/settings';
import { appState } from '../../app/AppState';
import { Modes } from '../../app/modes';
import { stepSimulation, resetHydraulics } from '../../sim/engine';
import { currentRun, recordStep, resetRecorder, seriesId, startRun } from '../../sim/recorder';
import { createHydPump, createHydPumpLoop, createHydTank } from './supply';
import { createHydMotor } from './actuators';
import type { Component } from '../../core/types';

const layer = (): HTMLElement => document.createElement('div');

function wire(a: Component, ap: string, b: Component, bp: string): void {
  appState.addConnection({
    id: appState.connections.length + 1,
    from: { id: a.id, port: ap },
    to: { id: b.id, port: bp },
    guides: [],
    stubStartLen: null,
    stubEndLen: null,
    pathEl: document.createElementNS('http://www.w3.org/2000/svg', 'path'),
    hitEl: document.createElementNS('http://www.w3.org/2000/svg', 'path'),
    labelEl: document.createElementNS('http://www.w3.org/2000/svg', 'text'),
  });
}

/** The last recorded value of a component's quantity. */
function last(c: Component, key: string): number {
  const s = currentRun()!.series.get(seriesId(c.id, key))!;
  return s.values[s.values.length - 1]!;
}

function run(seconds: number): void {
  startRun();
  for (let i = 0; i < seconds * 60; i++) {
    stepSimulation(1 / 60);
    recordStep(1 / 60);
  }
}

describe('volumetric efficiency', () => {
  afterEach(() => resetSettings());
  beforeEach(() => {
    resetSettings();
    appState.components = [];
    appState.connections = [];
    resetHydraulics();
    resetRecorder();
    appState.setMode(Modes.PLAY);
  });

  it('closed loop: pump 71 cm³ × 2000 rpm, motor 170 cm³, ηv = ηhm = 0.9 everywhere', () => {
    const pump = createHydPumpLoop(layer(), 0, 0);
    pump.restore({ ...pump.snapshot(), displacement: 71, speed: 2000, etaV: 90, etaHm: 90 });
    const motor = createHydMotor(layer(), 600, 0);
    motor.restore({ ...motor.snapshot(), displacement: 170, torque: 45, etaV: 90, etaHm: 90 });
    for (const c of [pump, motor]) appState.addComponent(c);
    wire(pump, 'B', motor, 'A');
    wire(pump, 'A', motor, 'B');
    const lever = pump.el.querySelector<HTMLInputElement>('input.swashLever')!;
    lever.value = '100';
    lever.dispatchEvent(new Event('input'));
    run(2);
    // Q = V·n·ηv = 71 × 2000 × 0.9 / 1000 = 127.8 L/min.
    expect(last(pump, 'q')).toBeCloseTo(127.8, 0);
    // n = Q·ηv / V = 127.8 × 0.9 / 0.170 = 676.6 rpm.
    expect(last(motor, 'n')).toBeCloseTo(676.6, -1);
    // Δp = 20π·T / (V·ηhm) = 20π × 45 / (170 × 0.9) = 18.5 bar, and the motor gives T.
    expect(last(pump, 'dp')).toBeCloseTo(18.5, 0);
    expect(last(motor, 'torque')).toBeCloseTo(45, 0);
    // Overall: the motor's shaft power over the pump's = ηv·ηhm·ηv·ηhm = 0.656.
    expect(last(motor, 'pMech') / last(pump, 'pShaft')).toBeCloseTo(0.9 ** 4, 2);
  });

  it('open circuit pump: textbook Q = V·n·ηv at any pressure; detailed leaks with pressure', () => {
    const pump = createHydPump(layer(), 0, 0);
    pump.restore({ ...pump.snapshot(), displacement: 10, speed: 1000, etaV: 90 });
    const tank = createHydTank(layer(), 0, -200);
    for (const c of [pump, tank]) appState.addComponent(c);
    wire(pump, 'P', tank, 'T');
    run(0.5);
    expect(last(pump, 'q')).toBeCloseTo(9, 1);

    updateSettings({ calcModel: 'detailed' });
    resetHydraulics();
    run(0.5);
    // Leakage grows with pressure: at ~0 bar the pump gives its whole V·n.
    expect(last(pump, 'q')).toBeCloseTo(10, 1);
  });

  it('detailed motor: ηv reached at its rated pressure and speed', () => {
    updateSettings({ calcModel: 'detailed' });
    const pump = createHydPumpLoop(layer(), 0, 0);
    pump.restore({ ...pump.snapshot(), displacement: 71, speed: 2000, etaV: 100, etaHm: 100 });
    const motor = createHydMotor(layer(), 600, 0);
    motor.restore({ ...motor.snapshot(), displacement: 170, torque: 45, etaV: 90, etaHm: 100 });
    for (const c of [pump, motor]) appState.addComponent(c);
    wire(pump, 'B', motor, 'A');
    wire(pump, 'A', motor, 'B');
    const lever = pump.el.querySelector<HTMLInputElement>('input.swashLever')!;
    lever.value = '100';
    lever.dispatchEvent(new Event('input'));
    run(2);
    // ~17 bar is far below the rated 250 bar: the motor leaks little, so it turns faster than
    // the textbook Q·ηv/V = 751.8 rpm, a little under Q/V = 835.3 rpm.
    const n = last(motor, 'n');
    expect(n).toBeGreaterThan(800);
    expect(n).toBeLessThan(835.3);
  });

  it('files saved before: motors no ηv', () => {
    const motor = createHydMotor(layer(), 0, 0);
    motor.restore({ displacement: 20 });
    expect(motor.snapshot()).toMatchObject({ etaV: 100 });
  });
});
