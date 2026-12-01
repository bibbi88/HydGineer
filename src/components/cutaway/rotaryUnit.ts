/**
 * A pump's or motor's rotating group in section (cutaway view, app/componentView.ts), in place
 * of its symbol's circle, in one of three designs (`Design`, chosen per pump and motor):
 *
 * - gear: two meshing gears (cutaway/gear.ts);
 * - swash plate (axial piston): a cylinder barrel turning on the shaft, its pistons' shoes
 *   sliding on a tilted plate, so each piston strokes once a turn - the plate's tilt sets the
 *   stroke, so the displacement; tilted the other way (an over-centre pump) the flow reverses;
 * - bent axis (axial piston): the pistons ball-jointed to the shaft's flange, the barrel set at
 *   an angle to the shaft - that angle sets the stroke.
 *
 * The valve plate's two kidney ports join the pistons on one side to the top port and on the
 * other to the bottom port; each piston's chamber holds the oil of the side it's on.
 */
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import { drawGearUnit } from './gear';
import { CHROME, EDGE, METAL, METAL_DARK, OIL_IDLE, rect, tube } from './style';

export type Design = 'auto' | 'gear' | 'swash' | 'bent';

export const DESIGN_OPTIONS: Array<{ value: Design; label: string }> = [
  { value: 'auto', label: 'Automatic (gear if fixed, swash plate if variable)' },
  { value: 'gear', label: 'Gear' },
  { value: 'swash', label: 'Axial piston, swash plate' },
  { value: 'bent', label: 'Axial piston, bent axis' },
];

export function readDesign(v: unknown): Design | null {
  return v === 'auto' || v === 'gear' || v === 'swash' || v === 'bent' ? v : null;
}

export interface RotaryUnit {
  el: SVGGElement;
  /** Turns the shaft on by `deg`. */
  turn(deg: number): void;
  /** Oil on the top port's side and the bottom port's. */
  setOil(top: string, bottom: string): void;
  /** Displacement now, −1..1 of the maximum (a variable unit's swash plate or barrel angle). */
  setStroke(frac: number): void;
}

/** Most the swash plate or the barrel tilts, degrees. */
const MAX_TILT = 20;
/** The two pistons in the section: above and below the shaft, this far off its axis. */
const BORE_OFF = 7.5;
/** The stroke drawn larger than to scale, so a few degrees of tilt can be seen. */
const STROKE_SCALE = 2.2;
const metal = { stroke: EDGE, 'stroke-width': 1 };

function axialUnit(
  bent: boolean,
  cx: number,
  cy: number,
  topY: number,
  bottomY: number,
): RotaryUnit {
  const g = createSvgEl('g') as SVGGElement;
  const pipeTop = tube(g, cx, topY, cx, cy - 18);
  const pipeBottom = tube(g, cx, bottomY, cx, cy + 18);
  rect(g, cx - 27, cy - 19, 54, 38, METAL, { ...metal, rx: 5 });
  rect(g, cx - 25, cy - 17, 50, 34, '#f1f5f9');
  // The valve plate on the left: its two kidney ports, fed from the top and bottom ports.
  const vx = cx - 25;
  const passTop = createSvgEl('polyline', {
    points: `${cx},${cy - 18} ${cx},${cy - 17.5} ${vx + 2},${cy - 17.5} ${vx + 2},${cy - 10}`,
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 2.5,
  });
  const passBottom = createSvgEl('polyline', {
    points: `${cx},${cy + 18} ${cx},${cy + 17.5} ${vx + 2},${cy + 17.5} ${vx + 2},${cy + 10}`,
    fill: 'none',
    stroke: OIL_IDLE,
    'stroke-width': 2.5,
  });
  g.append(passTop, passBottom);
  // The shaft, out to the right.
  rect(g, cx - 2, cy - 2, 31, 4, CHROME, metal);

  const parts = createSvgEl('g') as SVGGElement;
  g.appendChild(parts);
  let phase = 0;
  let tilt = MAX_TILT;
  let topColor = OIL_IDLE;
  let bottomColor = OIL_IDLE;

  /** Lines round a turning cylinder (the barrel), from `x0` to `x1`, `r` either side of `cy`,
   * moving as it turns. */
  function stripes(parent: SVGElement, x0: number, x1: number, r: number): void {
    for (let k = 0; k < 6; k++) {
      const a = ((phase + k * 60) * Math.PI) / 180;
      if (Math.cos(a) <= 0) continue;
      const y = cy + r * Math.sin(a);
      parent.appendChild(
        createSvgEl('line', {
          x1: x0,
          y1: y,
          x2: x1,
          y2: y,
          stroke: METAL_DARK,
          'stroke-width': 0.6,
          opacity: 0.6,
        }),
      );
    }
  }

  function draw(): void {
    parts.replaceChildren();
    const t = (tilt * Math.PI) / 180;
    const kidney = (y: number, color: string): SVGElement =>
      createSvgEl('rect', { x: vx, y: y - 4, width: 4, height: 8, fill: color, ...metal });
    if (!bent) {
      // The barrel turning against the valve plate; the swash plate on the right, tilted.
      parts.append(kidney(cy - BORE_OFF, topColor), kidney(cy + BORE_OFF, bottomColor));
      const bx0 = vx + 4;
      const bx1 = cx + 1;
      parts.appendChild(
        createSvgEl('rect', {
          x: bx0,
          y: cy - 15,
          width: bx1 - bx0,
          height: 30,
          fill: METAL,
          ...metal,
        }),
      );
      stripes(parts, bx0, bx1, 14);
      const sx = cx + 13;
      for (const [off, color] of [
        [-BORE_OFF, topColor],
        [BORE_OFF, bottomColor],
      ] as const) {
        const y = cy + off;
        // The plate's face where this piston's shoe sits on it: further in where it tilts in.
        const plateX = sx - 2 - off * Math.tan(t) * STROKE_SCALE;
        const head = plateX - 15;
        parts.append(
          createSvgEl('rect', {
            x: bx0,
            y: y - 3.5,
            width: Math.max(0, head - bx0),
            height: 7,
            fill: color,
          }),
          createSvgEl('rect', { x: head, y: y - 3, width: 13, height: 6, fill: CHROME, ...metal }),
          createSvgEl('rect', {
            x: plateX - 2.5,
            y: y - 4,
            width: 2.5,
            height: 8,
            fill: METAL_DARK,
            ...metal,
          }),
        );
      }
      parts.appendChild(
        createSvgEl('rect', {
          x: sx - 2,
          y: cy - 16,
          width: 4,
          height: 32,
          fill: METAL_DARK,
          ...metal,
          transform: `rotate(${(tilt * STROKE_SCALE * 0.6).toFixed(1)} ${sx} ${cy})`,
        }),
      );
    } else {
      // Bent axis: the barrel and valve plate swung by `tilt` about the valve plate's middle; the
      // pistons on rods from the shaft's flange (right) into its bores.
      const yoke = createSvgEl('g') as SVGGElement;
      yoke.setAttribute('transform', `rotate(${(-tilt * 0.9).toFixed(1)} ${vx + 2} ${cy})`);
      yoke.append(kidney(cy - BORE_OFF, topColor), kidney(cy + BORE_OFF, bottomColor));
      const bx0 = vx + 4;
      const bx1 = vx + 24;
      yoke.appendChild(
        createSvgEl('rect', {
          x: bx0,
          y: cy - 14,
          width: bx1 - bx0,
          height: 28,
          fill: METAL,
          ...metal,
        }),
      );
      stripes(yoke, bx0, bx1, 13);
      parts.appendChild(yoke);
      const fx = cx + 15;
      const rot = (-tilt * 0.9 * Math.PI) / 180;
      const world = (u: number, v: number): [number, number] => [
        vx + 2 + u * Math.cos(rot) - v * Math.sin(rot),
        cy + u * Math.sin(rot) + v * Math.cos(rot),
      ];
      for (const [off, color] of [
        [-BORE_OFF, topColor],
        [BORE_OFF, bottomColor],
      ] as const) {
        // The piston's head in its bore: in further on the side the barrel swings towards.
        const headU = 14 + off * Math.sin(t) * STROKE_SCALE;
        const [hx, hy] = world(headU, off);
        const [ox, oy] = world(2, off);
        const [mx, my] = world(bx1 - vx - 2, off);
        parts.append(
          createSvgEl('line', { x1: ox, y1: oy, x2: hx, y2: hy, stroke: color, 'stroke-width': 7 }),
          createSvgEl('line', { x1: hx, y1: hy, x2: mx, y2: my, stroke: EDGE, 'stroke-width': 7 }),
          createSvgEl('line', {
            x1: hx,
            y1: hy,
            x2: mx,
            y2: my,
            stroke: CHROME,
            'stroke-width': 5,
          }),
          createSvgEl('line', {
            x1: mx,
            y1: my,
            x2: fx - 2,
            y2: cy + off,
            stroke: METAL_DARK,
            'stroke-width': 2.5,
          }),
          createSvgEl('circle', { cx: fx - 2, cy: cy + off, r: 2, fill: EDGE }),
        );
      }
      parts.appendChild(
        createSvgEl('rect', {
          x: fx - 2,
          y: cy - 14,
          width: 4,
          height: 28,
          fill: METAL_DARK,
          ...metal,
        }),
      );
    }
  }
  draw();

  return {
    el: g,
    turn(deg) {
      if (Math.abs(deg) < 1e-6) return;
      phase = (phase + deg) % 360;
      draw();
    },
    setOil(top, bottom) {
      pipeTop.set(top);
      pipeBottom.set(bottom);
      setAttrIfChanged(passTop, 'stroke', top);
      setAttrIfChanged(passBottom, 'stroke', bottom);
      if (top === topColor && bottom === bottomColor) return;
      topColor = top;
      bottomColor = bottom;
      draw();
    },
    setStroke(frac) {
      const next = Math.max(-1, Math.min(1, frac)) * MAX_TILT;
      if (Math.abs(next - tilt) > 0.05) {
        tilt = next;
        draw();
      }
    },
  };
}

/** A rotating group of the given design, rebuilt when the design changes. */
export interface RotaryHolder extends RotaryUnit {
  setDesign(design: 'gear' | 'swash' | 'bent'): void;
}

export function rotaryUnitHolder(
  cx: number,
  cy: number,
  topY: number,
  bottomY: number,
): RotaryHolder {
  const el = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  let design: 'gear' | 'swash' | 'bent' | null = null;
  let unit: RotaryUnit | null = null;
  let last = { top: OIL_IDLE, bottom: OIL_IDLE, stroke: 1 };
  return {
    el,
    setDesign(d) {
      if (d === design) return;
      design = d;
      if (d === 'gear') {
        const gears = drawGearUnit(cx, cy, topY, bottomY);
        gears.el.removeAttribute('class');
        unit = { ...gears, setStroke: () => {} };
      } else unit = axialUnit(d === 'bent', cx, cy, topY, bottomY);
      el.replaceChildren(unit.el);
      unit.setStroke(last.stroke);
      unit.setOil(last.top, last.bottom);
    },
    turn(deg) {
      unit?.turn(deg);
    },
    setOil(top, bottom) {
      last = { ...last, top, bottom };
      unit?.setOil(top, bottom);
    },
    setStroke(frac) {
      last = { ...last, stroke: frac };
      unit?.setStroke(frac);
    },
  };
}
