// Help text for every input, result and table row, keyed by the label shown in the UI.
// Each entry says what the value means, how it is used and what is typical.

export const HELP: Record<string, string> = {
  // Environment
  'Field elevation':
    'Height of the flying site above sea level. Thinner air at altitude means less thrust and less power for the same RPM. Air density follows the ISA model: about −10 % at 1000 m.',
  'Air temperature':
    'Ambient temperature. Hot air is less dense (lower thrust) and gives motors less cooling headroom; cold air also reduces battery output in practice.',

  // Frame
  'Rotor configuration':
    'Number and arrangement of motors. Quad X and Quad + fly the same in this model. X8 coaxial has 8 motors on 4 arms; lower props work in the upper wake, modelled as ~10 % lower thrust coefficient on average.',
  Wheelbase:
    'Frame size: diagonal distance between motor centres in mm, the number frames are sold by (5" ≈ 210–230 mm, 450 class = 450 mm). Linked to max prop size: changing one updates the other, assuming neighbouring props just clear each other.',
  'Max prop size':
    'Largest propeller the frame can swing without the blades hitting each other or the frame. Used for the "prop too large" warning and as the optimizer limit.',
  'Frame + electronics':
    'Everything except motors, props, ESCs, battery and payload: frame, flight controller, receiver, VTX, FPV camera, GPS, wiring, straps. Payload is NOT included; it is entered separately and added on top. Typical: 5" freestyle 150–200 g, 450 class 400–500 g.',
  Payload:
    'Extra mass you carry: action camera, gimbal, sensors, delivery load. Added to the all-up weight.',
  'Accessory current':
    'Current drawn from the battery by everything except the motors: FC, VTX, camera, receiver, lights, payload electronics. Typical 0.5–1.5 A; an HD VTX can draw 1–2 A alone.',
  'Frontal drag area Cd·A':
    'Drag coefficient × frontal area in m². Sets top speed and best-range speed. Leave empty to estimate from weight (5" quad ≈ 0.01–0.015 m², 10 kg lifter ≈ 0.1 m²).',

  // Battery
  'Cell chemistry':
    'LiPo: light and high-current, 3.7 V nominal. LiHV: charged to 4.35 V, a bit more energy. Li-ion (18650/21700): about 30 % more energy per gram but low current, ideal for slow long-range flights. LiFePO4: heavy but very safe and long-lived.',
  'Series S': 'Number of cells in series. Pack voltage = S × cell voltage (6S LiPo ≈ 22.2 V nominal, 25.2 V full). Higher voltage means less current for the same power.',
  'Parallel P': 'Number of cells in parallel. Multiplies capacity and current capability, divides pack resistance. Typical for Li-ion packs (e.g. 6S2P).',
  'Capacity per cell':
    'Capacity of one cell (one parallel string) in mAh. Total capacity = capacity × P. Flight time scales with it, but so does battery weight.',
  'Cell resistance':
    'Internal resistance of one cell in mΩ. Causes voltage sag and heat under load. Good LiPo: 2–6 mΩ for 1300–5000 mAh; Li-ion 21700: 10–20 mΩ. Measured by most smart chargers.',
  'Continuous C':
    'Rated continuous discharge as a multiple of capacity: 1300 mAh at 100C = 130 A. Labels are often optimistic; real sustainable values are typically 30–50 % of the printed number.',
  'Burst C': 'Short (a few seconds) discharge rating. Exceeding it triggers a danger warning.',
  'Pack weight':
    'Complete pack weight including wires and connector. Leave empty to estimate from energy density (LiPo ≈ 150 Wh/kg, Li-ion ≈ 200 Wh/kg packs).',
  'Usable capacity':
    'Share of the capacity you actually fly with before landing. 80 % is the usual LiPo rule to protect the cells (the FRS flight-time formula uses 80 %).',

  // ESC
  'Continuous current':
    'Current per motor the ESC can carry continuously. Full-throttle motor current above it gives a warning; aim for 20–30 % margin.',
  'Burst current': 'Current per motor allowed for a few seconds. Exceeding it is an ESC overload (danger).',
  'Rds(on) resistance':
    'Resistance of the ESC power path (MOSFETs + traces) in mΩ. Adds small losses; typical 2–8 mΩ.',
  'Weight per motor': 'ESC weight per motor. For a 4-in-1 board, divide its weight by 4.',

  // Motor
  'Motor Kv':
    'No-load RPM per volt. Higher Kv spins faster on the same battery and suits smaller props; lower Kv suits big props and high voltage. Rule of thumb on 6S: 5" ≈ 1700–2000 KV, 7" ≈ 1300 KV, 15" ≈ 300–400 KV.',
  'Phase resistance Rm':
    'Winding resistance between two motor leads in mΩ. Causes copper losses (I²R) and heat. Lower is better; it scales roughly with 1/Kv² for the same motor size.',
  'No-load current I₀':
    'Current the motor draws spinning without a prop, at the test voltage below. Represents iron and bearing losses; typical 0.3–1.5 A.',
  'I₀ test voltage': 'Voltage at which the no-load current was measured, usually 10 V.',
  'Max current (15 s)': 'Manufacturer limit for about 15 s. Full-throttle current above it is a danger warning.',
  'Max power (15 s)': 'Manufacturer power limit for about 15 s, in watts.',
  'Motor weight': 'Weight of one motor including wires. Also sets the thermal model: heavier motors heat up more slowly.',

  // Propeller
  Diameter: 'Propeller diameter in inches. Thrust grows with D⁴ and power with D⁵ at the same RPM; larger props are more efficient but slower to respond.',
  Pitch:
    'Distance the prop would advance in one revolution, in inches. Higher pitch gives more thrust and speed per RPM but needs more power. Pitch/diameter 0.4–0.6 is efficient for hovering.',
  Blades: 'Blade count. More blades give more thrust for the same diameter but lower efficiency. FPV usually 3, larger multirotors 2.',
  Weight: 'Weight of one propeller. Leave empty to estimate from size.',
  'Thrust const. Ct':
    'Static thrust coefficient: T = Ct·ρ·n²·D⁴ (n in rev/s, D in m). Leave empty to estimate from pitch, diameter and blades (±15 %). Enter a measured value (UIUC database, manufacturer test data) for accurate results.',
  'Power const. Cp':
    'Static power coefficient: P = Cp·ρ·n³·D⁵. Sets how hard the prop is to turn and therefore current and RPM. Leave empty to estimate; measured values greatly improve accuracy.',

  // Optimizer
  Objective:
    'Maximum flight endurance: longest hover time for your payload. Maximum payload: most spare lift while still meeting the target endurance. Maximum flight range: longest distance on one battery at the best cruise speed (forward-flight model with drag).',
  'Battery chemistry': 'Chemistry the optimizer sizes the battery with. Li-ion usually wins endurance; LiPo wins payload and punch.',
  'Target payload': 'Payload the design must carry (action camera, gimbal, sensors, cargo). Added on top of Frame + electronics; 0 means no payload.',
  'Min flight range':
    'Shortest acceptable best-range distance on one battery. Designs that fly less far are dropped in every mode; 0 turns the requirement off. Range is flown at the speed that gives the longest distance, with usable capacity as set for the battery.',
  'Target endurance': 'Hover time to reach. In payload mode designs below it are rejected; in endurance mode results that reach it are shown in green.',
  'Min thrust/weight': 'Required ratio of full-throttle thrust to all-up weight. 2:1 is the minimum for safe control; FPV freestyle uses 5–10:1.',
  'Max hover throttle': 'Highest acceptable hover throttle. Lower leaves more control authority; 50–60 % is typical.',
  'Min cells': 'Smallest cell count to consider.',
  'Max cells': 'Largest cell count to consider.',

  // Results
  'Hover time':
    'Time hovering until the usable capacity is used: usable mAh ÷ hover current × 60. "Mixed" assumes 70 % hovering and 30 % at half-way between hover and full throttle.',
  'Thrust / weight': 'Full-throttle thrust divided by all-up weight. Below 2:1 the craft is hard to control in wind or descents.',
  'All-up weight': 'Total take-off weight. "Drive" is motors, props, ESCs and battery; "frame" is frame, electronics and payload.',
  'Hover throttle': 'Throttle needed to hover, with battery current and power. 35–55 % is a healthy range.',
  'Specific thrust': 'Grams of thrust per watt of battery power at hover. Higher means more efficient; 8–12 g/W is good for camera and endurance builds.',
  'Peak power': 'Electrical power at full throttle, with battery current and C-rate.',
  'Max speed': 'Level top speed and vertical climb rate where full throttle can no longer supply the power that momentum theory asks for (lift, drag and climb work). The static prop map ignores prop unloading at speed, so both are capped below pitch speed.',
  'Best range': 'Longest distance on one battery and the speed that gives it, from a sweep of cruise speeds.',
  'Thrust/Weight': 'Full-throttle thrust ÷ all-up weight. Warning below 2:1, danger below 1.6:1.',
  'Motor thermal': 'Motor temperature after 15 s at full throttle, starting from hover temperature. Danger above 80 °C.',
  'Motor load': 'Full-throttle motor current as a share of its rated max current.',
  'ESC load': 'Full-throttle current per motor as a share of the ESC continuous rating.',
  'Battery C': 'Full-throttle C-rate against the continuous rating. Warning above 90 % of the rating or when full throttle near the end of the pack sags below the cell minimum.',

  // Table rows
  Throttle: 'ESC throttle (PWM duty) for this operating point.',
  RPM: 'Propeller speed in revolutions per minute.',
  'Thrust per motor': 'Static thrust of one motor and prop.',
  'Current per motor': 'Motor phase current (average). Battery current per motor is this × throttle.',
  'Battery current': 'Total current from the battery, including accessories.',
  'Battery voltage': 'Voltage at the battery terminals under this load (nominal minus sag).',
  'Electric power': 'Power drawn from the battery.',
  'Shaft power per motor': 'Mechanical power delivered to one propeller.',
  'Motor efficiency': 'Shaft power ÷ electrical power into the motor. Peaks at medium load; 75–88 % is typical.',
  'ESC efficiency': 'Power out to the motor ÷ power in: resistive losses plus switching losses (about 2 % of V_bat × motor current), so it is lowest at low throttle.',
  'Battery C-rate': 'Battery current ÷ capacity.',
  'Prop tip Mach': 'Blade tip speed as a fraction of the speed of sound. Above 0.7 efficiency drops and noise rises sharply.',
  'Motor temp, hover': 'Steady motor temperature while hovering.',
  'Max extra payload': 'Extra payload you could add before hover throttle reaches 80 %. The craft lifts off but has little control margin; see practical payload.',
  'Practical extra payload': 'Extra payload that still leaves thrust/weight ≥ 2 and hover throttle ≤ 60 %, so the craft stays controllable in wind.',
  'Hover time per 100 g': 'Hover time lost for every extra 100 g of payload, at the current weight.',
  'Sag at end of pack': 'Cell voltage at full throttle when the usable capacity is nearly spent. Below the chemistry minimum, a punch late in the flight trips low-voltage protection.',
  Conclusions:
    'Plain-language reading of the results: what the build suits, which part limits it, what payload is practical, and parts that look mismatched. Tips are suggestions, not errors.',
  'Air density': 'Air density at your elevation and temperature (sea level, 15 °C: 1.225 kg/m³).',
  Pack: 'Nominal and fully charged pack voltage.',
  Energy: 'Pack energy and usable capacity.',
  'Pack resistance': 'Total internal resistance of the pack: S × cell resistance ÷ P.',
  'Prop Ct / Cp': 'Thrust and power coefficients used (estimated from geometry unless entered).',
  "Air pressure QNH": "Sea-level air pressure of the day as reported by weather services and airfields (QNH). Leave empty for the standard 1013 hPa. A low-pressure day (990 hPa) gives about 2 % less air density and thrust.",
  "Lead resistance": "Resistance of everything between the pack and the ESCs: main leads, connectors, power board, a wattmeter. Usually 1–3 mΩ on a quad, but 10–30 mΩ on a bench with long thin wires. Adds to the voltage sag.",
  "Bench supply voltage": "For bench tests powered by a lab power supply: its voltage. When set, the supply replaces the battery as a fixed voltage source. Leave empty when flying on the battery.",
  "Magnet poles": "Number of magnet poles of the motor (12N14P has 14). Converts ESC telemetry eRPM to real RPM: RPM = eRPM ÷ (poles / 2). Most 22xx–28xx motors have 14 poles; empty means 14.",
  "Model error": "How far the prediction is from your measurement: thrust / current / RPM, in percent. Green within 8 %, amber within 15 %.",
  "Wattmeter per motor": "Current and power that a wattmeter between the supply and one ESC would read. Compare this with single-motor bench tests and manufacturer test tables.",
  "eRPM": "Electrical RPM as ESC telemetry reports it: RPM × poles / 2. Some ESCs struggle above about 200,000–300,000 eRPM.",
  "Disc area": "Total area swept by the propellers (coaxial pairs count once).",
  "Disc loading": "All-up weight per propeller disc area. Lower is more efficient: under 30 g/dm² is very efficient, 5\" racers run 60–100 g/dm².",
  "Charge state": "Which pack voltage the static results use. Normal: nominal voltage, the average over a flight (use this to compare builds). Full: a freshly charged pack, for peak thrust and current. Low: the end of a flight, for the weakest punch. The Battery discharge chart covers the whole flight either way.",
  "Motor cooling": "How well air reaches the motor. Excellent: open bell in full prop wash. Medium: a typical quad arm. Poor: enclosed, ducted or under a canopy. Scales the motor's thermal resistance (0.7× to 1.6×).",
  "Hover time before measuring": "How long the craft hovered (or the motor ran at the hover point on the bench) before you measured the temperature.",
  "Measured motor temperature": "Temperature of the motor bell or stator right after landing, from an IR thermometer or thermocouple.",
  "Air temperature during test": "Ambient temperature when you measured.",
  "Hover time, discharge model": "Hover time from a full pack with the voltage falling along the cell's discharge curve and the resistance rising when cold or nearly empty. Usually a few percent longer than the FRS figure, which assumes nominal voltage throughout.",
  "Thrust/weight at landing": "Thrust-to-weight left when the usable capacity is spent. Below about 1.5 the craft feels sluggish at the end of a flight.",
  "Wind to hold against": "Steady wind the craft should hold position in. HoverLab works out the tilt, throttle, current and flight time needed to fly at that airspeed, and warns if it cannot.",
  "Max tilt angle": "The flight controller's angle limit (ArduPilot ANGLE_MAX, Betaflight/INAV angle-mode limit). It caps top speed and the wind the craft can hold. Leave empty for no limit (acro flying).",
  "Attitude margin": "Share of each motor's thrust left above hover for roll, pitch and gusts. Under 30 % the craft feels soft and struggles in wind; racers have 80 % or more.",
  "Yaw authority": "Yaw acceleration available at hover from prop torque, with half the motors sped up and half slowed down at constant lift. Big slow props on heavy frames have the least; under about 150 °/s² yaw feels sluggish and can lose to a gust. A tricopter yaws by tilting its tail motor instead.",
  "One motor out": "What happens if one motor fails. A flat hexa or octo must also slow the opposite motor to stay level, so it keeps N−2 motors' lift; a coaxial frame keeps N−1. Quads and tricopters cannot survive a motor failure.",
  "Wind hold": "Holding position in the set wind: hover throttle, tilt into the wind and flight time on the usable capacity.",
  "Currency": "Currency symbol for the parts list. Prices are only added up, never converted.",
  "Frame price": "Price of the frame with flight controller, receiver and other parts counted in Frame + electronics, unless you list them under Other electronics.",
  "Motor price (each)": "Price of one motor.",
  "Prop price (each)": "Price of one propeller (a pack of 4 at 4 $ is 1 $ each).",
  "ESC price (per motor)": "Price per motor: a single ESC, or a 4-in-1 board's price divided by 4.",
  "Battery price": "Price of one pack. Count one pack; spares are not part of the build.",
  "Other electronics price": "Flight controller, receiver, video transmitter, camera, GPS, wiring and other parts not priced elsewhere.",
  "Mission planner": "Flight legs in order. Climb and descend: height and vertical speed. Cruise: distance, airspeed and headwind (negative for a tailwind); time is distance over ground speed. Hover: minutes, holding position in the given wind. Current comes from the same forward-flight and climb model as the results; descent power uses an empirical fit because momentum theory fails in the vortex-ring state.",
  "Flight controller setup": "Parameters to start from, not a tune. ArduPilot: MOT_THST_EXPO is fitted to this thrust curve, MOT_THST_HOVER is the hover point on that curve, battery failsafes use the usable capacity you set, and the harmonic notch is centred on the prop speed at hover. Betaflight and INAV: cell voltages, motor poles, and for INAV hover throttle and capacity.",
  "Sensitivity": "Each input is changed on its own by the step shown, and hover time and thrust/weight are recalculated. Bars to the right of the centre line are for raising the input, to the left for lowering it; green means more hover time. Battery capacity changes the pack weight with it, and prop diameter scales pitch and prop weight too.",
  "Parts list": "Every part with its count and weight; with prices entered under Parts and cost, the total cost and the cost per minute of hover.",
  "Measured prop table": "Wind-tunnel data for this prop: rows of advance ratio J = V/(n·D), thrust coefficient CT and power coefficient CP, starting with the static row J = 0. Paste it from the UIUC Propeller Data Site or the maker's data. HoverLab keeps the static Ct/Cp you entered and uses the table's shape for climb and forward flight, so top speed and climb no longer need the pitch-speed caps. APC 10x4.7SF and 11x4.7SF in the library carry UIUC data.",
  "Hover noise": "Rough sound level while hovering, from total shaft power and prop tip speed (noise rises steeply with tip speed). Use it to compare designs: bigger, slower props are quieter for the same weight. The absolute value can be off by 6 dB or more; each 10 dB is heard as about twice as loud.",
};
