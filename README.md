# HoverLab

Professional multirotor powertrain calculator and inverse design optimizer. It runs entirely in the browser (installable as an offline PWA) and implements the [Functional Requirements Specification](docs/FRS.md). Physics models are checked against literature in [docs/physics-validation.md](docs/physics-validation.md).

## Features

- **Live calculator**: air density from elevation and temperature, motor/ESC/battery electrical balance, propeller thrust and power, hover / max-efficiency / full-throttle operating points, recalculated in a Web Worker on every edit.
- **Results**: KPI cards (hover and mixed flight time, thrust-to-weight, AUW, specific thrust, peak power, max speed, climb rate, best range), status indicators and warnings (ESC overload, motor over 80 °C, C-rate, voltage sag, tip Mach, prop too large for frame, low T/W).
- **Charts**: throttle vs thrust, current and power, motor/ESC efficiency and g/W, motor temperature over time at full throttle, payload vs flight time. Up to 3 configurations can be pinned and overlaid.
- **Bench calibration**: type in what one motor measured on a test stand (throttle, thrust, current, and optionally voltage and RPM or ESC-telemetry eRPM). HoverLab fits four correction factors (prop thrust, prop power, effective Kv and the share of supply voltage reached at full throttle), shows the error per row, explains the main cause, and can apply the fit to every result.
- **Bench-style readings**: wattmeter current and power per motor, thrust-vs-current chart with your measurements overlaid, motor characteristics against current (efficiency, shaft power, RPM, steady temperature), eRPM, hover thrust share, disc area and disc loading. Inputs for lead resistance, a bench power supply instead of the pack, magnet pole count and the day's air pressure (QNH).
- **Battery over the flight**: hover simulated along each chemistry's discharge curve, with cell resistance rising in the cold and near empty, giving time to the capacity or voltage limit, thrust/weight at landing and a discharge chart. A charge-state choice (normal, full, low) sets the voltage of the static results.
- **Motor heat**: a cooling-quality setting, and a thermal fit from one measured motor temperature after a hover.
- **Prop-Kv hint**: the Kv range that gives an efficient 40–55 % hover for the chosen prop, pack and weight, within the motor's power rating.
- **Wind, tilt and redundancy**: hold-position check in a set wind (tilt, throttle, flight time), the flight controller's tilt limit capping top speed, a one-motor-out check for hexa, octo, Y6 and X8, attitude margin and yaw authority, and a range and flight time vs airspeed chart.
- **Layouts**: quad X and +, tricopter, Y6 coaxial, flat hexa and octo, X8 coaxial.
- **Planning**: a mission planner (climb, cruise with head or tail wind, hover, descend) with time, current, mAh and reserve per leg and an altitude profile; starting flight-controller parameters for ArduPilot (thrust expo and hover fitted to the thrust curve, battery failsafes, harmonic notch), Betaflight and INAV; a sensitivity chart of what moves hover time; a side-by-side table for pinned builds; and a parts list with weights and, with prices entered, total cost and cost per minute of hover.
- **Measured prop data and logs**: paste a Ct/Cp(J) table for any prop (APC 10x4.7SF and 11x4.7SF ship with UIUC data), which shapes climb and forward flight and removes the pitch-speed caps; import a Betaflight/INAV blackbox or ArduPilot CSV to compare hover throttle and current with the model and add the averages as bench rows; a rough hover-noise estimate.
- **Inverse optimizer**: maximum endurance or maximum payload modes sweep prop diameter and pitch, cell count, motor size, Kv and battery energy (10k+ permutations in well under 1.5 s) and return the top 5 configurations. A Kv and cell-count matcher keeps thrust identical when changing S.
- **Component library**: about 230 motors, props, batteries/cells, ESCs and frames (including AliExpress brands) with fuzzy search. If a part is missing, "Can't find it? Define your own" in every part search opens an editor prefilled from the current build; custom parts are saved in the browser and can be exported or imported as JSON.
- **Assistant (optional, off by default)**: in the part editor, "Fill from text or photo" reads a product listing, datasheet or photo into the custom-part form. Each value shows where it came from (read from the source, converted, HoverLab estimate, or kept), and every value goes through physics checks (Rm vs size and Kv, power vs current, prop pitch/diameter, Ct/Cp limits, pack weight vs energy, burst vs continuous) before you save. Runs either on Chrome's built-in on-device model (text only, nothing leaves the computer) or on Claude with your own Anthropic API key, called straight from the browser; there is no HoverLab server, the key stays in this browser, and a preview shows what will be sent before each request.
- **Ask about this build (assistant)**: a side panel (bottom sheet on phones) where you ask why a result is what it is or what a change would do; every warning and conclusion has an "Ask why" link. The model never computes results itself: it calls the engine (simulate, Kv-matched cell change, library part swap, sensitivity) and quotes what comes back. Numbers in an answer that no engine call produced are shown greyed out. Recommended changes come as cards with before/after numbers from the engine and an Apply button (with Undo); the engine rejects changes that cannot hover or add a danger warning. Answers written for an earlier build are dimmed with "Ask again". Your custom parts are never offered to the model.
- **Describe it in words (assistant)**: in the optimizer, "Describe what you want" turns a sentence like "7 inch long-range quad, 120 g camera, 25 minutes, 6S, flown at 2000 m" into goals and limits; each field says whether it was stated or assumed for that kind of drone, values outside physical limits (thrust/weight under 1.4, hover throttle over 85 %, 300 min hover and so on) are refused with the reason, and cross-checks warn about very high disc loading or long LiPo endurance before the search runs. In the mission planner, "Describe the flight" writes the legs (climb, cruise with head- or tailwind, hover, descend) from a description; impossible legs are left out, a descent below take-off is clipped, and time, energy and reserve still come from the engine. Both have Undo.
- **Bench diagnosis (assistant)**: "Diagnose with the assistant" in the bench panel sends your measured rows, the model's prediction and error for each row, the fitted correction factors and any flight-log summary, and asks for the likely causes in order and what to measure next.
- **Report summary, smart search and FC explainer (assistant)**: "Write a summary for the report" adds two short paragraphs and a few action points above the charts, written from the engine results with every number checked (greyed when it did not come from the engine) and printed with the report. "Search by description" in the library turns a request like "a lighter motor for my build" into Kv, weight or current ranges and filters the library in your browser, so neither the library nor your custom parts are sent. "Explain these parameters" on the flight-controller card asks the assistant what each suggested ArduPilot, Betaflight or INAV line does and how HoverLab derived it.
- **Model choice**: Claude (Opus, Sonnet, Haiku, Fable or any model id) with your Anthropic key, Chrome's on-device model, or any OpenAI-compatible service: OpenRouter, OpenAI, or a local Ollama or LM Studio server, with any model name and a "Load list" of the service's models.
- **Quality of life**: presets, metric/imperial units, dark/light theme, save/load configurations, CSV report, PDF report via print, shareable link that carries the whole configuration in the URL.

## Releases

Every merge to `main` that bumps `package.json`'s version publishes a release automatically (CI requires the bump on pull requests), and the release asks aerocat.tech to install it at /tools/hoverlab/.

## Development

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # engine, optimizer and utility tests
npm run build    # type-check and production build into dist/
```

## Model notes

- Propeller: `T = Ct·ρ·n²·D⁴`, `P = Cp·ρ·n³·D⁵` (n in rev/s, D in m). When measured Ct/Cp are not given they are estimated from pitch/diameter and blade count, which is the largest source of error (±15 %).
- Motor: `I = I0 + Q·Kv/9.5488`, `V = RPM/Kv + I·Rm`, with I0 scaled by √(speed).
- ESC and battery: averaged PWM, `τ·V_bat = V_motor + I·R_esc`, `V_bat = V_nominal − I_bat·R_bat`.
- Flight time follows the FRS: `usable capacity / hover current × 60`, with 80 % usable by default. Mixed flight assumes 70 % hover and 30 % at half-way between hover and full throttle.
- Motor temperature uses a first-order thermal model whose resistance and heat capacity scale with motor mass. "Max" temperature is after 15 s at full throttle starting from hover.
- Optimizer parts are generic: motor resistance and no-load current are scaled from mass and Kv.

Library values are typical figures rounded from public data. Check the datasheet for the exact part before relying on a result.

## License

MIT, see [LICENSE](LICENSE).
