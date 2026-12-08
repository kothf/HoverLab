import { t } from '../i18n';
import type { Layout } from '../engine/types';

export { maxPropForWheelbase, wheelbaseMm } from '../engine/geometry';
import { wheelbaseMm } from '../engine/geometry';

/** Common size-class name, e.g. 5" class, 450 class. */
export function frameClass(maxPropIn: number, layout: Layout): string {
  const wb = wheelbaseMm(maxPropIn, layout);
  return maxPropIn <= 8 ? t('{n}″ class', { n: +maxPropIn.toFixed(1) }) : t('{n} mm class', { n: Math.round(wb / 10) * 10 });
}
