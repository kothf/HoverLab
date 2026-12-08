import { LAYOUTS } from './physics';
import type { Layout } from './types';

const IN = 25.4;
// Gap between neighbouring max-size props as a fraction of prop radius.
const CLEARANCE = 1.12;

export function armsFor(layout: Layout) {
  return LAYOUTS[layout].arms;
}

/** Motor-to-motor diagonal (mm) of a frame whose largest props just clear each other. */
export function wheelbaseMm(maxPropIn: number, layout: Layout): number {
  const r = (maxPropIn * IN) / 2;
  const arm = Math.max((r * CLEARANCE) / Math.sin(Math.PI / armsFor(layout)), r * 1.25);
  return arm * 2;
}

/** Inverse of wheelbaseMm: largest prop (in) a frame of the given wheelbase fits. */
export function maxPropForWheelbase(mm: number, layout: Layout): number {
  const arms = armsFor(layout);
  const fromClearance = (mm / 2) * Math.sin(Math.PI / arms) / CLEARANCE;
  const fromArm = mm / 2 / 1.25;
  return (Math.min(fromClearance, fromArm) * 2) / IN;
}

