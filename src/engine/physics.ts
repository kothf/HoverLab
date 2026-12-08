import type { Chemistry, Layout } from './types';

export const G = 9.80665;
export const IN_TO_M = 0.0254;
const RHO0 = 1.225;
const P0 = 101325;
const T0 = 288.15;
const SPEED_OF_SOUND_0 = 340.3;

export const STANDARD_QNH = 1013.25;

/** ISA barometric pressure in Pa at a given geometric altitude. */
export function pressureAt(elevation: number): number {
  return P0 * Math.pow(1 - 2.25577e-5 * elevation, 5.25588);
}

/** FRS 3.2: ρ = ρ0 · (P_alt / P0) · (T0 / T_amb). */
export function airDensity(elevation: number, temperatureC: number, qnhHpa?: number | null): number {
  const qnh = qnhHpa && qnhHpa > 0 ? (qnhHpa * 100) / P0 : 1;
  return RHO0 * qnh * (pressureAt(elevation) / P0) * (T0 / (temperatureC + 273.15));
}

export function speedOfSound(temperatureC: number): number {
  return SPEED_OF_SOUND_0 * Math.sqrt((temperatureC + 273.15) / T0);
}

export interface LayoutInfo {
  label: string;
  motors: number;
  /** Average thrust-coefficient factor. Coaxial lower rotors work in the upper rotor's wake. */
  thrustFactor: number;
  arms: number;
  coax: boolean;
  /**
   * Motors still usable for lift after one fails while the craft stays level: on a flat frame the
   * opposite motor must throttle back to balance, on a coaxial frame the partner on the same arm
   * takes over. 0 = cannot survive a motor failure.
   */
  motorOut: number;
  /** Yaw comes from prop reaction torque (false for a tricopter, which tilts its tail motor). */
  torqueYaw: boolean;
}

export const LAYOUTS: Record<Layout, LayoutInfo> = {
  quadX: { label: 'Quad X', motors: 4, thrustFactor: 1, arms: 4, coax: false, motorOut: 0, torqueYaw: true },
  quadP: { label: 'Quad +', motors: 4, thrustFactor: 1, arms: 4, coax: false, motorOut: 0, torqueYaw: true },
  tri: { label: 'Tricopter', motors: 3, thrustFactor: 1, arms: 3, coax: false, motorOut: 0, torqueYaw: false },
  y6: { label: 'Y6 coaxial', motors: 6, thrustFactor: 0.9, arms: 3, coax: true, motorOut: 5, torqueYaw: true },
  hexa: { label: 'Hexa (flat)', motors: 6, thrustFactor: 1, arms: 6, coax: false, motorOut: 4, torqueYaw: true },
  octo: { label: 'Octo (flat)', motors: 8, thrustFactor: 1, arms: 8, coax: false, motorOut: 6, torqueYaw: true },
  x8coax: { label: 'Octo coaxial (X8)', motors: 8, thrustFactor: 0.9, arms: 4, coax: true, motorOut: 7, torqueYaw: true },
};

export interface ChemistryInfo {
  label: string;
  nominal: number; // V per cell under typical load
  full: number;
  min: number; // minimum cell voltage under load
  /** Resting cell voltage once 80 % of capacity is used, i.e. at the end of a normal flight. */
  empty: number;
  energyDensity: number; // Wh/kg for a complete pack
  cRating: number;
  cBurst: number;
  /** Cell resistance ≈ k / capacity_Ah mΩ, used for defaults and the optimizer. */
  resistanceK: number;
}

export const CHEMISTRIES: Record<Chemistry, ChemistryInfo> = {
  lipo: { label: 'LiPo', nominal: 3.7, full: 4.2, min: 3.3, empty: 3.65, energyDensity: 150, cRating: 50, cBurst: 100, resistanceK: 4.5 },
  lihv: { label: 'LiHV', nominal: 3.8, full: 4.35, min: 3.3, empty: 3.75, energyDensity: 160, cRating: 50, cBurst: 100, resistanceK: 4.5 },
  lifepo4: { label: 'LiFePO4', nominal: 3.3, full: 3.65, min: 2.8, empty: 3.15, energyDensity: 100, cRating: 20, cBurst: 40, resistanceK: 20 },
  liion: { label: 'Li-ion', nominal: 3.6, full: 4.2, min: 3.0, empty: 3.45, energyDensity: 200, cRating: 8, cBurst: 15, resistanceK: 75 },
};

/**
 * Resting (open-circuit) cell voltage against state of charge, from 100 % down to 0 % in 10 % steps.
 * Typical curves for hobby cells at 20–25 °C, read from published discharge data
 * (LiPo and LiHV pouch cells, NMC 18650/21700 Li-ion, LiFePO4); ±0.05 V between brands.
 */
export const OCV: Record<Chemistry, number[]> = {
  lipo: [4.2, 4.08, 3.99, 3.92, 3.87, 3.83, 3.79, 3.75, 3.7, 3.61, 3.3],
  lihv: [4.35, 4.2, 4.1, 4.03, 3.97, 3.91, 3.86, 3.81, 3.75, 3.65, 3.3],
  liion: [4.2, 4.06, 3.96, 3.87, 3.78, 3.69, 3.61, 3.52, 3.42, 3.28, 2.9],
  lifepo4: [3.45, 3.34, 3.32, 3.3, 3.29, 3.28, 3.27, 3.25, 3.22, 3.15, 2.8],
};

/** Open-circuit cell voltage at a state of charge (0..1). */
export function ocvAt(chem: Chemistry, soc: number): number {
  const t = OCV[chem];
  const x = Math.min(Math.max(1 - soc, 0), 1) * 10;
  const i = Math.min(Math.floor(x), 9);
  return t[i] + (t[i + 1] - t[i]) * (x - i);
}

/**
 * Cell resistance relative to its rated value: rises when cold (about 2.5 % per °C below 25 °C,
 * a common fit to LiPo and Li-ion impedance data) and towards the end of discharge.
 */
export function resistanceFactor(soc: number, temperatureC: number): number {
  const cold = temperatureC < 25 ? 1 + 0.025 * (25 - temperatureC) : 1;
  const low = soc < 0.3 ? 1 + 1.5 * (0.3 - soc) : 1;
  return cold * low;
}

/** Share of rated capacity available at a temperature (Li cells lose about 0.5 %/°C below 20 °C). */
export function capacityFactor(temperatureC: number): number {
  return temperatureC < 20 ? Math.max(0.6, 1 - 0.005 * (20 - temperatureC)) : 1;
}

export type ChargeState = 'normal' | 'full' | 'low';

/** Cooling quality of the motor's mounting and airflow, as a factor on its thermal resistance. */
export const COOLING: Record<'excellent' | 'good' | 'medium' | 'poor' | 'very poor', number> = {
  excellent: 0.7,
  good: 0.85,
  medium: 1,
  poor: 1.25,
  'very poor': 1.6,
};

export function defaultCellResistance(chem: Chemistry, capacityMah: number): number {
  return CHEMISTRIES[chem].resistanceK / Math.max(capacityMah / 1000, 0.05);
}

export function estimateBatteryWeight(chem: Chemistry, s: number, p: number, capacityMah: number): number {
  const wh = (s * CHEMISTRIES[chem].nominal * p * capacityMah) / 1000;
  return (wh / CHEMISTRIES[chem].energyDensity) * 1000;
}

/**
 * Static thrust/power coefficients estimated from geometry when no measured constants exist.
 * Fitted to typical UIUC/APC static data: 10x4.5 2-blade → Ct≈0.10, Cp≈0.044;
 * 5x4.3 3-blade → Ct≈0.19, Cp≈0.10. Expect ±15 %; measured constants should be preferred.
 */
export function estimatePropCt(diameter: number, pitch: number, blades: number): number {
  const pd = pitch / diameter;
  return 0.16 * Math.pow(pd, 0.6) * Math.pow(blades / 2, 0.6);
}

export function estimatePropCp(diameter: number, pitch: number, blades: number): number {
  const pd = pitch / diameter;
  return 0.075 * pd * Math.pow(blades / 2, 0.8) + 0.01;
}

export function estimatePropWeight(diameter: number, blades: number): number {
  return 0.12 * Math.pow(diameter, 2.3) * (blades / 2);
}

/** Frontal Cd·A estimate (m²) for a multirotor of the given all-up weight. */
export function estimateDragArea(auwG: number): number {
  return 0.02 * Math.pow(auwG / 1000, 2 / 3);
}

/** Motor thermal resistance to ambient (°C/W) under prop-wash cooling. */
export function motorThermalResistance(weightG: number): number {
  return 15 / Math.pow(Math.max(weightG, 1), 0.6);
}

/** Effective motor heat capacity (J/°C): stator, windings and bell share the heat. */
export function motorHeatCapacity(weightG: number): number {
  return (weightG / 1000) * 700;
}

/**
 * Generic motor parameters from Kv and mass, used by the optimizer when searching
 * component space. Motor constant Km = Kt/√Rm scales ≈ m^0.79 (2207 ≈ 0.022 N·m/√W).
 */
export function estimateMotor(kv: number, weightG: number) {
  const km = 0.0223 * Math.pow(weightG / 32, 0.79);
  const kt = 60 / (2 * Math.PI * kv);
  const rmOhm = (kt / km) ** 2;
  const i0 = 0.06 * Math.pow(weightG, 0.8) * ((kv * 10) / 15000);
  const maxCurrent = Math.sqrt((2 * weightG) / rmOhm);
  return { rm: rmOhm * 1000, i0, v0: 10, maxCurrent };
}
