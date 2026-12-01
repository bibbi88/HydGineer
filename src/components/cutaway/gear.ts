/**
 * A gear pump or gear motor in section (cutaway view, app/componentView.ts), in place of its
 * symbol's circle: two meshing gears in their housing, turning while oil goes through, the oil
 * on each side coloured by its pressure - carried round the outside of the gears in their tooth
 * gaps, from the inlet side to the outlet side.
 */
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { CHROME, EDGE, METAL, METAL_DARK, OIL_IDLE, fill, rect, tube } from './style';

const TEETH = 9;
const R_OUT = 10;
const R_ROOT = 7.5;

/** A gear's outline, centred on 0,0. */
function gearPoints(): string {
  const pts: string[] = [];
  for (let i = 0; i < TEETH; i++) {
    const a0 = (i / TEETH) * 2 * Math.PI;
    const step = (2 * Math.PI) / TEETH;
    for (const [f, r] of [
      [0, R_ROOT],
      [0.2, R_OUT],
      [0.5, R_OUT],
      [0.7, R_ROOT],
    ] as const) {
      const a = a0 + f * step;
      pts.push(`${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`);
    }
  }
  return pts.join(' ');
}

export interface GearUnit {
  el: SVGGElement;
  /** Turns the gears on by `deg` (the drive gear; the other turns the other way). */
  turn(deg: number): void;
  /** Oil on the top side and the bottom side. */
  setOil(top: string, bottom: string): void;
}

/** Centred at `cx, cy`, with pipes from the housing up to `topY` and down to `bottomY`. */
export function drawGearUnit(cx: number, cy: number, topY: number, bottomY: number): GearUnit {
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const metal = { stroke: EDGE, 'stroke-width': 1 };
  const pipeTop = tube(g, cx, topY, cx, cy - 12);
  const pipeBottom = tube(g, cx, bottomY, cx, cy + 12);
  rect(g, cx - 23, cy - 15, 46, 30, METAL, { ...metal, rx: 6 });
  // The cavity round the gears: the top half one side's oil, the bottom half the other's.
  const top = rect(g, cx - 20, cy - 11, 40, 11, OIL_IDLE, { rx: 3 });
  const bottom = rect(g, cx - 20, cy, 40, 11, OIL_IDLE, { rx: 3 });
  const pts = gearPoints();
  const mk = (x: number): SVGGElement => {
    const gear = createSvgEl('g') as SVGGElement;
    gear.append(
      createSvgEl('polygon', { points: pts, fill: CHROME, ...metal }),
      createSvgEl('circle', { cx: 0, cy: 0, r: 2.5, fill: METAL_DARK, ...metal }),
    );
    gear.setAttribute('transform', `translate(${x} ${cy})`);
    g.appendChild(gear);
    return gear;
  };
  const left = mk(cx - 9);
  const right = mk(cx + 9);
  let angle = 0;
  const place = (): void => {
    // The driven gear turns the other way, half a tooth on so the teeth mesh.
    const half = 180 / TEETH;
    setAttrIfChanged(right, 'transform', `translate(${cx + 9} ${cy}) rotate(${angle.toFixed(1)})`);
    setAttrIfChanged(
      left,
      'transform',
      `translate(${cx - 9} ${cy}) rotate(${(-angle + half).toFixed(1)})`,
    );
  };
  place();
  return {
    el: g,
    turn(deg) {
      angle = (angle + deg) % 360;
      place();
    },
    setOil(a, b) {
      pipeTop.set(a);
      pipeBottom.set(b);
      fill(top, a);
      fill(bottom, b);
    },
  };
}
