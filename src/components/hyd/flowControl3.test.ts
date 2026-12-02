import { beforeEach, describe, expect, it } from 'vitest';
import { appState } from '../../app/AppState';
import { Modes } from '../../app/modes';
import { resetHydraulics, stepSimulation } from '../../sim/engine';
import { createHydPressureSource, createHydRelief, createHydTank } from './supply';
import { createHydFlowControl3 } from './valves';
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

describe('3-way pressure-compensated flow control', () => {
  beforeEach(() => {
    appState.components = [];
    appState.connections = [];
    resetHydraulics();
    appState.setMode(Modes.PLAY);
  });

  it('passes the set flow on, the rest to T, the inlet only its setting above the load', () => {
    const src = createHydPressureSource(layer(), 0, 0);
    src.restore({ ...src.snapshot(), qMax: 30, pMax: 200 });
    const fc = createHydFlowControl3(layer(), 0, -200);
    fc.restore({ ...fc.snapshot(), qSet: 10, setting: 8 });
    // The load: a relief valve holding 50 bar on OUT.
    const load = createHydRelief(layer(), 200, -400);
    load.restore({ ...load.snapshot(), setting: 50 });
    const tank = createHydTank(layer(), 400, 0);
    const tank2 = createHydTank(layer(), 400, -400);
    for (const c of [src, fc, load, tank, tank2]) appState.addComponent(c);
    wire(src, 'P', fc, 'IN');
    wire(fc, 'OUT', load, 'P');
    wire(load, 'T', tank2, 'T');
    wire(fc, 'T', tank, 'T');
    let ctxFlows = { out: 0, toT: 0, pIn: 0 };
    const step = fc.step!.bind(fc);
    fc.step = (dt, ctx) => {
      step(dt, ctx);
      ctxFlows = {
        out: ctx.elementValue(0),
        toT: ctx.elementValue(1),
        pIn: ctx.pressureAt('IN'),
      };
    };
    for (let i = 0; i < 120; i++) stepSimulation(1 / 60);
    expect(ctxFlows.out).toBeCloseTo(10, 0);
    expect(ctxFlows.toT).toBeCloseTo(20, 0);
    // The relief opens at 50 bar and rises a little with its flow; the inlet is ~8 bar above.
    expect(ctxFlows.pIn).toBeGreaterThan(55);
    expect(ctxFlows.pIn).toBeLessThan(66);
  });
});
