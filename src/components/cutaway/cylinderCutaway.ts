/**
 * A hydraulic cylinder in section (cutaway view, app/componentView.ts), drawn in the symbol's
 * own box so its ports and sensor marks stay where they are: the barrel and end caps cut open,
 * the piston with its seals, the chrome rod through the gland (through both caps on a double-rod
 * cylinder), a return spring on a single-acting one, and the oil in each chamber coloured by its
 * pressure. Ports A and B reach their chambers through drillings in the barrel wall.
 */
import { createSvgEl, setAttrIfChanged } from '../shared/svgHelpers';
import {
  CHROME,
  EDGE,
  METAL,
  METAL_DARK,
  OIL_IDLE,
  SEAL,
  fill,
  placeRect,
  rect,
  springZigzag,
  tube,
} from './style';

export interface CylinderCutawayGeometry {
  /** The barrel's box. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ports' x (below the barrel, at `portY`); B null for a single-acting cylinder, which has a
   * breather there instead. */
  portA: number;
  portB: number | null;
  portY: number;
  rodH: number;
  tipW: number;
  tipH: number;
  doubleRod: boolean;
  /** Single-acting: the return spring in the rod-end chamber. */
  spring: boolean;
}

export interface CylinderCutaway {
  el: SVGGElement;
  /** Piston's cap-side face at `px`, rod tip (its outer end) at `tipX`; a double-rod cylinder's
   * second rod out to `tip2X`. */
  place(px: number, tipX: number, tip2X?: number): void;
  /** Oil colours: cap-end chamber (A) and rod-end one (B). */
  setOil(colorA: string, colorB: string): void;
}

const WALL = 5;
const CAP = 8;
const PISTON_W = 10;

export function drawCylinderCutaway(geo: CylinderCutawayGeometry): CylinderCutaway {
  const { x, y, w, h, rodH } = geo;
  const g = createSvgEl('g', { class: 'cutaway' }) as SVGGElement;
  const midY = y + h / 2;
  const capL = x + CAP;
  const capR = x + w - CAP;
  const bottom = y + h;

  // Pipes from the ports up into the barrel wall.
  const pipeA = tube(g, geo.portA, bottom - 2, geo.portA, geo.portY);
  const pipeB = geo.portB !== null ? tube(g, geo.portB, bottom - 2, geo.portB, geo.portY) : null;

  // The chambers first (the metal is drawn over their edges).
  const chamberA = rect(g, capL, y + WALL, 0, h - 2 * WALL, OIL_IDLE);
  const chamberB = rect(g, capL, y + WALL, 0, h - 2 * WALL, OIL_IDLE);

  const metal = { stroke: EDGE, 'stroke-width': 1 };
  // Barrel walls.
  rect(g, x, y, w, WALL, METAL, metal);
  rect(g, x, bottom - WALL, w, WALL, METAL, metal);
  // End caps: the rod end's in two halves round the rod (and the cap end's too, on a double-rod
  // cylinder), each with the gland's seal against the rod.
  const cap = (cx: number, split: boolean): void => {
    if (!split) {
      rect(g, cx, y, CAP, h, METAL_DARK, metal);
      return;
    }
    rect(g, cx, y, CAP, h / 2 - rodH / 2, METAL_DARK, metal);
    rect(g, cx, midY + rodH / 2, CAP, h / 2 - rodH / 2, METAL_DARK, metal);
    rect(g, cx + 2, midY - rodH / 2 - 2, 4, 2, SEAL);
    rect(g, cx + 2, midY + rodH / 2, 4, 2, SEAL);
  };
  cap(x, geo.doubleRod);
  cap(capR, true);
  // Drillings from the ports into the ends of their chambers: slanted, so the oil gets in even
  // with the piston against that end.
  const drillA = createSvgEl('polygon', {
    points: `${geo.portA - 3},${bottom} ${geo.portA + 3},${bottom} ${capL + 5},${bottom - WALL} ${capL},${bottom - WALL}`,
    fill: OIL_IDLE,
    stroke: EDGE,
    'stroke-width': 0.75,
  });
  const bx = geo.portB ?? capR - 10;
  const drillB = createSvgEl('polygon', {
    points:
      geo.portB !== null
        ? `${bx - 3},${bottom} ${bx + 3},${bottom} ${capR},${bottom - WALL} ${capR - 5},${bottom - WALL}`
        : // Single-acting: a small breather hole for the spring chamber.
          `${bx - 1.5},${bottom} ${bx + 1.5},${bottom} ${bx + 1.5},${bottom - WALL} ${bx - 1.5},${bottom - WALL}`,
    fill: geo.portB !== null ? OIL_IDLE : '#ffffff',
    stroke: EDGE,
    'stroke-width': 0.75,
  });
  g.append(drillA, drillB);

  const spring = geo.spring
    ? (createSvgEl('polyline', {
        points: '',
        fill: 'none',
        stroke: EDGE,
        'stroke-width': 1.5,
        'stroke-linejoin': 'round',
      }) as SVGPolylineElement)
    : null;
  if (spring) g.appendChild(spring);

  // The rod(s) (chrome, with a highlight), the tip(s), then the piston and its seals.
  const rodPart = (): { rod: SVGRectElement; shine: SVGRectElement; tip: SVGRectElement } => ({
    rod: rect(g, 0, midY - rodH / 2, 0, rodH, CHROME, metal),
    shine: rect(g, 0, midY - rodH / 2 + 1.5, 0, 1.5, '#ffffff', { opacity: 0.8 }),
    tip: rect(g, 0, midY - geo.tipH / 2, geo.tipW, geo.tipH, METAL_DARK, metal),
  });
  const r1 = rodPart();
  const r2 = geo.doubleRod ? rodPart() : null;
  const piston = rect(g, 0, y + WALL, PISTON_W, h - 2 * WALL, METAL, metal);
  const seals = [rect(g, 0, y + WALL, 4, 2.5, SEAL), rect(g, 0, bottom - WALL - 2.5, 4, 2.5, SEAL)];

  // Air (white) in a single-acting cylinder's spring chamber, which breathes to atmosphere.
  if (!pipeB) fill(chamberB, '#ffffff');

  return {
    el: g,
    place(px, tipX, tip2X) {
      // The piston between the end caps.
      const p = Math.max(capL, Math.min(capR - PISTON_W, px));
      placeRect(chamberA, capL, p - capL);
      placeRect(piston, p, PISTON_W);
      for (const s of seals) placeRect(s, p + 3, 4);
      const right = p + PISTON_W;
      placeRect(chamberB, right, capR - right);
      placeRect(r1.rod, right, tipX - geo.tipW - right);
      placeRect(r1.shine, right, tipX - geo.tipW - right);
      placeRect(r1.tip, tipX - geo.tipW, geo.tipW);
      if (r2 && tip2X !== undefined) {
        placeRect(r2.rod, tip2X + geo.tipW, p - tip2X - geo.tipW);
        placeRect(r2.shine, tip2X + geo.tipW, p - tip2X - geo.tipW);
        placeRect(r2.tip, tip2X, geo.tipW);
      }
      if (spring) {
        setAttrIfChanged(
          spring,
          'points',
          springZigzag(right + 1, capR - 1, midY, h / 2 - WALL - 2),
        );
      }
    },
    setOil(a, b) {
      pipeA.set(a);
      fill(chamberA, a);
      fill(drillA, a);
      if (pipeB) {
        pipeB.set(b);
        fill(chamberB, b);
        fill(drillB, b);
      }
    },
  };
}
