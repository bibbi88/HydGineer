/**
 * In the cutaway view (app/componentView.ts) the hydraulic lines are drawn as the pipes they
 * are: a dark wall round the oil, coloured as the lines always are - red by pressure, blue on
 * its way back to tank, pale standing at tank pressure - with light streaks inside moving the
 * way the oil flows, faster for more flow. Electrical wires stay as they are.
 *
 * Styled by CSS (#connLayer.tubes, ui/styles/app.css); the wall is an SVG filter outlining each
 * line, and the streaks are a second path per line (dashes on the line itself would break its
 * wall), kept in step with it by sim/render.ts.
 */
import type { Connection } from '../core/types';

const FILTER_ID = 'tubeWall';
let on = false;

/** Whether the lines are drawn as tubes now. */
export function tubeViewOn(): boolean {
  return on;
}

export function setTubeView(next: boolean): void {
  on = next;
  const layer = document.getElementById('connLayer');
  if (!layer) return;
  if (on && !layer.querySelector(`#${FILTER_ID}`)) {
    const ns = 'http://www.w3.org/2000/svg';
    const defs = document.createElementNS(ns, 'defs');
    // The line's own shape, grown by the wall's thickness and filled dark, under the line. In
    // user space and wide: a straight line's bounding box has no width (or height), which would
    // leave a relative filter region empty.
    defs.innerHTML =
      `<filter id="${FILTER_ID}" filterUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">` +
      '<feMorphology in="SourceAlpha" operator="dilate" radius="1.4" result="grown"/>' +
      '<feFlood flood-color="#374151"/>' +
      '<feComposite in2="grown" operator="in" result="wall"/>' +
      '<feMerge><feMergeNode in="wall"/><feMergeNode in="SourceGraphic"/></feMerge>' +
      '</filter>';
    layer.insertBefore(defs, layer.firstChild);
  }
  layer.classList.toggle('tubes', on);
  if (!on) for (const el of streaks.values()) el.style.display = 'none';
}

const streaks = new Map<Connection, SVGPathElement>();

/** A line's streaks: shown while the oil in it flows (`q` L/min, + along the line's drawing
 * direction), following its shape; hidden otherwise or with the tubes off. */
export function showStreaks(
  conn: Connection,
  flowing: boolean,
  reverse: boolean,
  dur: string,
): void {
  let el = streaks.get(conn);
  if (!on || !flowing) {
    if (el) el.style.display = 'none';
    return;
  }
  if (!el || el.parentNode !== conn.pathEl.parentNode) {
    el?.remove();
    el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('class', 'tubeStreaks');
    conn.pathEl.after(el);
    streaks.set(conn, el);
  }
  const d = conn.pathEl.getAttribute('d') ?? '';
  if (el.getAttribute('d') !== d) el.setAttribute('d', d);
  el.style.display = '';
  el.classList.toggle('tubeStreaksReverse', reverse);
  el.style.setProperty('--flowDur', dur);
}

/** Forgets lines that are gone (their streaks with them). */
export function pruneStreaks(live: ReadonlySet<Connection>): void {
  for (const [conn, el] of streaks) {
    if (!live.has(conn)) {
      el.remove();
      streaks.delete(conn);
    }
  }
}
