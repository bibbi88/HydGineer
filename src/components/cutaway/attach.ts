/**
 * Hooks a component's cutaway (app/componentView.ts) into it: shows it instead of the symbol's
 * own artwork while the cutaway view is on, under the ports; animates it after each simulation
 * step from that step's context (pressures and flows at the ports...); and shows it at rest -
 * oil at tank pressure, nothing moving - whenever the simulation stops.
 */
import type { Component, SimStepContext } from '../../core/types';
import { followComponentView } from '../../app/componentView';
import { appState } from '../../app/AppState';
import { Modes } from '../../app/modes';
import { showView } from './style';

export interface CutawayPart {
  el: SVGGElement;
  /** After a step (`ctx`), or at rest (`ctx` null: stopped). */
  update(dt: number, ctx: SimStepContext | null): void;
}

/** The artwork in `g` that is the symbol itself - everything but the ports, the port letters
 * and the cutaway. */
export function symbolArtIn(g: Element): Element[] {
  return [...g.children].filter(
    (el) =>
      !el.classList.contains('port') &&
      el.tagName !== 'text' &&
      !el.classList.contains('cutaway') &&
      !el.classList.contains('sensorMarks'),
  );
}

/** Shows `cutEl` in place of `symbolArt` while the cutaway view is on. `symbolArt` may be a
 * function, for artwork a setting redraws. */
export function followView(
  owner: HTMLElement,
  parent: Element,
  cutEl: SVGGElement,
  symbolArt: Element[] | (() => Element[]),
): void {
  const firstPort = [...parent.children].find((el) => el.classList.contains('port')) ?? null;
  parent.insertBefore(cutEl, firstPort);
  const art = (): Element[] => (typeof symbolArt === 'function' ? symbolArt() : symbolArt);
  let view = 'symbol';
  const apply = (): void => {
    if (view === 'cutaway') showView([cutEl], art());
    else showView(art(), [cutEl]);
  };
  followComponentView(owner, (v) => {
    view = v;
    apply();
  });
  // Artwork redrawn by a setting (another actuator...) is hidden again.
  if (typeof symbolArt === 'function')
    appState.onChange(() => view === 'cutaway' && apply(), owner);
}

export function attachCutaway(
  comp: Component,
  parent: Element,
  cut: CutawayPart,
  symbolArt: Element[] | (() => Element[]),
): void {
  followView(comp.el, parent, cut.el, symbolArt);
  cut.update(0, null);
  const atRest = (): void => {
    if (appState.mode === Modes.STOP) cut.update(0, null);
  };
  appState.onModeChange(atRest, comp.el);
  // A setting changed (a throttle's opening...): shown at once.
  appState.onChange(atRest, comp.el);
  const stepModel = comp.step?.bind(comp);
  comp.step = (dt: number, ctx: SimStepContext): void => {
    stepModel?.(dt, ctx);
    cut.update(dt, ctx);
  };
}
