// Internal units follow hobby datasheets and are always metric:
// mass g, propeller size in, altitude m, temperature °C, current A, resistance mΩ.
// Unit conversion for display lives in src/lib/units.ts.

export type Layout = 'quadX' | 'quadP' | 'tri' | 'y6' | 'hexa' | 'octo' | 'x8coax';
export type Chemistry = 'lipo' | 'lihv' | 'lifepo4' | 'liion';

export interface EnvConfig {
  elevation: number; // m ASL
  temperature: number; // °C
  /** Sea-level pressure of the day (QNH) in hPa; null or absent = standard 1013.25 hPa. */
  qnh?: number | null;
  /** Steady wind speed to hold position against, m/s. */
  wind?: number;
}

export interface FrameConfig {
  name?: string;
  layout: Layout;
  weight: number; // bare frame incl. FC/VTX/camera etc, g
  payload: number; // g
  maxPropIn: number; // inches
  accessoryCurrent: number; // A drawn by FC, VTX, receiver, payload electronics
  dragArea: number | null; // frontal Cd·A in m², null = estimate from AUW
  /** Flight controller's maximum tilt (angle limit) in degrees; null = no limit. */
  maxTilt?: number | null;
}

export interface BatteryConfig {
  name?: string;
  chemistry: Chemistry;
  s: number;
  p: number;
  capacity: number; // mAh per parallel string (one cell)
  cRating: number; // continuous C
  cBurst: number; // burst C
  resistance: number; // mΩ per cell
  weight: number | null; // whole pack g, null = derive from cellWeight or energy density
  cellWeight?: number | null; // g per cell when built from loose cells (adds 8 % for wiring/wrap)
  maxDischarge: number; // usable fraction, 0..1 (FRS uses 0.8)
  /** Resistance of leads, connectors and wattmeter between the pack and the ESCs, mΩ total. */
  leadResistance?: number;
  /** Bench power supply voltage. When set, it replaces the pack as a fixed-voltage source. */
  supplyVoltage?: number | null;
  /** Pack state for the static results: normal = nominal voltage, full = just charged, low = end of flight. */
  chargeState?: 'normal' | 'full' | 'low';
}

export interface EscConfig {
  name?: string;
  maxCurrent: number; // continuous A per motor
  burstCurrent: number; // A per motor
  resistance: number; // mΩ
  weight: number; // g per motor
}

export interface MotorConfig {
  name?: string;
  kv: number; // RPM/V
  i0: number; // A no-load current
  v0: number; // V at which i0 was measured
  rm: number; // mΩ phase resistance
  maxPower: number; // W (15 s rating)
  maxCurrent: number; // A (15 s rating)
  weight: number; // g
  /** Magnet pole count (e.g. 14 for 12N14P); converts ESC telemetry eRPM to mechanical RPM. */
  poles?: number | null;
  /** How well the motor is cooled; scales its thermal resistance. */
  cooling?: 'excellent' | 'good' | 'medium' | 'poor' | 'very poor';
}

export interface PropConfig {
  name?: string;
  diameter: number; // in
  pitch: number; // in
  blades: number;
  ct: number | null; // static thrust coefficient, null = estimate from geometry
  cp: number | null; // static power coefficient, null = estimate from geometry
  weight: number | null; // g, null = estimate
  /** Measured [J, CT, CP] rows against advance ratio, J = 0 first; shapes Ct and Cp at speed. */
  table?: number[][] | null;
}

/** One measured bench point for a single motor and prop. */
export interface BenchRow {
  throttle: number; // % command
  thrust: number | null; // g
  current: number | null; // A from the supply (wattmeter)
  voltage: number | null; // V at the supply under load
  rpm: number | null; // mechanical RPM
}

/** Correction factors fitted to bench data (all 1 = uncalibrated). */
export interface Calibration {
  ct: number;
  cp: number;
  kv: number;
  /** Share of the supply voltage the ESC can apply at full command. */
  throttleMax: number;
}

export interface BenchData {
  rows: BenchRow[];
  /** Fitted factors; applied to the simulation while `apply` is true. */
  fit: Calibration | null;
  apply: boolean;
  /** Motor temperature measured after hovering for a while, to calibrate the thermal model. */
  thermal?: { minutes: number; temp: number; ambient: number } | null;
  /** Fitted factor on the motor's thermal resistance (1 = model as is). */
  thermalFactor?: number | null;
}

/** One leg of a mission. value: climb/descend height (m), cruise distance (km), hover time (min). */
export interface MissionSegment {
  kind: 'climb' | 'cruise' | 'hover' | 'descend';
  value: number;
  /** Vertical speed for climb/descend, airspeed for cruise (m/s); unused for hover. */
  speed: number;
  /** Headwind for cruise (negative = tailwind), wind to hold for hover (m/s). */
  wind: number;
}

/** Unit prices of the parts, in the chosen currency. */
export interface Costs {
  currency: string;
  frame: number | null;
  motor: number | null; // each
  prop: number | null; // each
  esc: number | null; // each, or the 4-in-1 board price divided by its motors
  battery: number | null; // per pack
  other: number | null; // FC, receiver, VTX, camera, wiring
}

export interface Config {
  name: string;
  env: EnvConfig;
  frame: FrameConfig;
  battery: BatteryConfig;
  esc: EscConfig;
  motor: MotorConfig;
  prop: PropConfig;
  bench?: BenchData;
  mission?: MissionSegment[];
  costs?: Costs;
}

export interface OperatingPoint {
  throttle: number; // 0..1
  rpm: number;
  thrustPerMotor: number; // g
  totalThrust: number; // g
  torque: number; // N·m per motor
  motorCurrent: number; // A per motor
  batteryCurrent: number; // A total incl. accessories
  batteryVoltage: number; // V under load at battery terminals
  motorVoltage: number; // V effective at motor
  electricPower: number; // W total drawn from battery terminals
  mechPowerPerMotor: number; // W shaft power
  motorLoss: number; // W per motor
  motorEfficiency: number; // 0..1
  escEfficiency: number; // 0..1
  specificThrust: number; // g/W (drive power only)
  cRate: number;
  tipMach: number;
  /** Supply current of one motor and its ESC, as a wattmeter in front of a single ESC reads it. */
  supplyPerMotor: number; // A
}

export type Severity = 'ok' | 'warn' | 'danger';

/** A message translated where it is shown: an English template with {placeholders} and its values. */
export interface Msg {
  tpl: string;
  vars?: Record<string, string | number>;
}

export interface Warning extends Msg {
  code: string;
  severity: Exclude<Severity, 'ok'>;
  /** The message in English. */
  message: string;
}

export interface StatusIndicator {
  key: 'thrust' | 'throttle' | 'thermal' | 'climit' | 'esc' | 'motor';
  label: string;
  severity: Severity;
  value: string;
}

export interface CurvePoint extends OperatingPoint {
  throttlePct: number;
  /** Steady motor temperature if run at this point indefinitely, °C. */
  steadyTemp: number;
}

export interface ThermalPoint {
  t: number; // s
  temp: number; // °C
}

export interface PayloadPoint {
  payload: number; // extra g
  hoverTime: number; // min
  hoverThrottle: number;
}

export interface SpeedPoint {
  speed: number; // m/s airspeed in level flight
  distance: number; // km on the usable capacity
  time: number; // min
  current: number; // A
  throttle: number;
  tilt: number; // deg
}

export interface DischargePoint {
  t: number; // min
  soc: number; // 0..1
  cellVoltage: number; // V per cell under hover load
  throttle: number; // hover throttle 0..1
  current: number; // A from the battery
  tw: number; // thrust/weight available at this point
}

export interface WeightBreakdown {
  frame: number;
  payload: number;
  motors: number;
  props: number;
  escs: number;
  battery: number;
}

export interface Results {
  airDensity: number; // kg/m³
  motors: number;
  auw: number; // g
  weights: WeightBreakdown;
  driveRatio: number; // drive mass / AUW
  propCt: number;
  propCp: number;
  discArea: number; // m², footprint of all rotor discs
  discLoading: number; // g/dm²
  /** Hover thrust as a share of full-throttle thrust (what a thrust-linearized FC reports). */
  hoverThrustShare: number | null;
  calibrated: boolean;
  battery: {
    nominalVoltage: number;
    fullVoltage: number;
    capacity: number; // mAh total
    energy: number; // Wh
    usable: number; // mAh
    resistance: number; // Ω pack
  };
  hover: OperatingPoint | null;
  max: OperatingPoint;
  optimum: OperatingPoint; // max motor efficiency point
  thrustToWeight: number;
  hoverTime: number; // min
  mixedTime: number; // min
  motorTempHover: number; // °C steady state
  motorTempMax: number; // °C after 15 s at full throttle starting from hover
  thermal: ThermalPoint[];
  climbRate: number; // m/s
  maxSpeed: number; // m/s
  range: { speed: number; distance: number; time: number } | null; // m/s, km, min
  speedCurve: SpeedPoint[];
  /** Holding position against the set wind; null when no wind is set. */
  windHold: { ok: boolean; throttle: number; tilt: number; current: number; time: number } | null;
  /** Top speed is set by the flight controller's tilt limit rather than by power. */
  tiltLimited: boolean;
  /** Rough hover sound level at 1 m, dB (±6 dB); null when it cannot hover. */
  noise: number | null;
  motorOut: { survivable: boolean; throttle: number | null; usable: number };
  control: { attitude: number; yawAccel: number | null }; // share; deg/s²
  maxPayload: number; // extra payload g at which hover throttle hits the limit
  practicalPayload: number; // extra payload g that keeps thrust/weight ≥ 2 and hover throttle ≤ 60 %
  payloadCost: number; // min of hover time lost per extra 100 g
  /** Hover flight simulated over the discharge curve, stopped by usable capacity or the voltage floor. */
  discharge: DischargePoint[];
  dischargeTime: number; // min
  dischargeEnd: 'capacity' | 'voltage' | 'thrust';
  endThrustToWeight: number;
  sagEnd: number; // V per cell at full throttle with the pack at the end of its usable capacity
  curves: CurvePoint[];
  payloadEnvelope: PayloadPoint[];
  warnings: Warning[];
  status: StatusIndicator[];
}

export type SimulationOutcome = { ok: true; results: Results } | { ok: false; errors: string[]; errorMsgs: Msg[] };
