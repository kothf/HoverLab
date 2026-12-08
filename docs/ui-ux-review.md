# HoverLab UI/UX review (v0.14.0 → v0.15.0)

Reviewed 2026-12-08 against the UI/UX Behaves suite (states per container, Norman, Nielsen H1–H10, Gestalt, UX writing, respect). Screens: Calculator, Design optimizer, Component library, Help, top-bar menus, in English, Russian and Hebrew (RTL), at 1280, 1024 and 375 px.

Who uses it (from the user guide and the presets, not from usage data): hobby and professional multirotor builders, mostly on a desktop while choosing parts, sometimes on a phone at the field. Sessions are long and iterative ("change one thing, check again"), so losing a build or misreading a stale number is the costly mistake.

## What already works well

- Live recalculation in a worker: every edit shows its effect at once (feedback, mapping).
- Every input and result has a `?` tip with typical values (H10 help in context), and the guide has worked walkthroughs.
- Status lights, warnings and Conclusions use colour **and** text and icons (never colour alone).
- Units, theme, language and the current build are remembered (H7). Ctrl+S / Ctrl+O shortcuts.
- Hebrew RTL is handled carefully: numbers and units stay left to right inside RTL text.
- Optimizer shows where its inputs come from ("From the calculator") — the effect of the calculator on the optimizer is labelled (no basement switch).
- No deceptive patterns: nothing pre-ticked, no nagging, data stays in the browser.

## Findings and what was changed

| # | Severity | Principle / behave | Place | Fix (done in this PR unless marked) |
|---|---|---|---|---|
| 1 | High | H3 user control; `action.undo` | Presets, saved designs, Open file, optimizer Apply, Library "Use" | Each of these replaced the whole build with no way back. The toast now offers **Undo** for 8 s. |
| 2 | High | H3; `action.delete` | Load / Save → × on a saved design; Library → Delete custom part | Deleted at once with no undo. Both now offer Undo. |
| 3 | High | H1 status; `page.loading` / `page.error` | Results on first load and on invalid input | First paint flashed an empty red "Check your inputs" card. Now "Calculating…" while loading; on invalid input the last valid results stay, dimmed and labelled out of date, under a sticky error card (no layout jump). |
| 4 | High | Signifier; H6 recognition | Part search boxes | The part in use was only placeholder grey text, truncated, reading as an empty/disabled field. It is now the field's value; focusing clears it for a search. Combobox roles for screen readers. |
| 5 | High | Mobile: main result reachable | Calculator at ≤ 999 px | Results came after ~20 screens of inputs and the 4-row top bar was sticky (≈30 % of a phone screen). Top bar now scrolls away; a pinned strip shows hover time, thrust/weight and hover throttle with a jump to all results. |
| 6 | Medium | H9; `field.invalid` | Number fields | Typing "1x" gave a red border only, then silently reverted. Now an inline message says what to enter and which value is still used; `aria-invalid` + description. |
| 7 | Medium | H5 error prevention | Calculator inputs | Negative drag area, zero burst C / burst current, zero motor max current/power were accepted and produced nonsense (e.g. 10 km/h top speed). Now rejected with a named message. |
| 8 | Medium | Dialog focus; WCAG 2.4.3 | Library and Help dialogs | Focus stayed behind the dialog, Tab escaped it, focus was lost on close. Now focus moves in, is trapped, and returns to the opener; `aria-modal`. |
| 9 | Medium | H3 / H5 | Library part form | Escape or a click outside closed the whole dialog and lost a half-filled part. Now the first Escape/outside click only closes the form. |
| 10 | Medium | `table.noResults`; recognition | Library list | A filter with no match showed an empty list. Now says so and offers "Define … as a custom part" with the query. Rows show the specs people compare (Kv, weight, max A, Rm) instead of "I₀ test V 10", and each row has **Use**. |
| 11 | Medium | Conventions (menus) | Top-bar menus | Menus stayed open on outside click, Escape did nothing, two could be open. Fixed. |
| 12 | Low | H1 | Export menu | PDF/CSV disabled without a reason. Now a note says inputs must be valid first. |
| 13 | Low | H5 constraints | Optimizer Min/Max cells | Min > Max was possible. The other bound now follows. |
| 14 | Low | H9 | Optimizer error | Raw exception text. Now a sentence with a next step; results region is a live region, old results dim while re-running. |
| 15 | Low | Name, role, state | Units, theme | Units buttons now `aria-pressed`; theme button says which theme it switches to. |
| 16 | Low | Help usability | Help dialog | Switching topic kept the old scroll position (new topic opened mid-page). Now starts at the top. |
| 17 | Low | Consistency | Max speed KPI | Showed "0 km/h" when the craft cannot hover; now "—" like the other KPIs. |
| 18 | Low | Visible focus (WCAG 2.4.7) | Buttons, menus, tabs | Added a consistent focus ring. |

### Left for later (not changed)

- **H8, low:** the status row repeats Thrust/weight and Hover throttle from the KPI cards, and spells it "Thrust/Weight" vs "Thrust / weight". Consider dropping those two lights or unifying the label.
- **H9, low:** an engine error ("Frontal drag area must be greater than 0") is not shown next to its field; linking each message to its field would help.
- **H7, low:** library dialog and optimizer goals are not remembered between visits.
- Save in browser still uses the browser's prompt box; a small in-app dialog would match the rest.

## Heuristics H1–H10

- **H1 Visibility of status:** findings 3, 12, 14 (fixed).
- **H2 Match with the real world:** no finding — terms are the hobby's own (Kv, C-rating, AUW, 4-in-1).
- **H3 Control and freedom:** findings 1, 2, 9 (fixed).
- **H4 Consistency:** findings 11, 17 (fixed); status label spelling left for later.
- **H5 Error prevention:** findings 7, 13 (fixed).
- **H6 Recognition over recall:** finding 4 (fixed); library rows now show comparable specs (10).
- **H7 Flexibility:** no new finding — shortcuts and remembered prefs exist; remembering library/optimizer state left for later.
- **H8 Minimalist design:** duplicate status lights (left for later). Copy check: no stutter found in labels; "Design optimizer" tab + page heading is acceptable as a page title.
- **H9 Errors:** findings 6, 14 (fixed); per-field engine errors left for later.
- **H10 Help:** no finding — `?` tips everywhere, searchable guide by topic, walkthroughs.

## Acceptance criteria

1. Given a build, when I load a preset, a saved design, a file or apply an optimizer result, then a message with **Undo** appears, and Undo restores the previous build.
2. Given a saved design or custom part, when I delete it, then Undo brings it back.
3. When the app opens, no red error card is shown before the first result; "Calculating…" is shown instead.
4. Given valid results, when I type an invalid value (e.g. drag area −5), then a sticky card names the problem and the previous results stay visible, dimmed, with a note that they are out of date; PDF/CSV export and Pin are disabled with a reason.
5. Given a part section, the part in use is shown as normal text in its search field; when I focus it, the field clears and lists matches; Escape restores it.
6. When I type "1x" into a number field, a message under it says to enter a number and which value is still used; a screen reader announces the field as invalid with that message.
7. With the keyboard alone, I can open the Library, filter, press Use on a part, and close it with Escape; focus returns to the Library button.
8. Given a half-filled custom part form, when I press Escape or click outside, only the form closes, not the library.
9. Given a filter that matches nothing in the Library, a message and a "Define … as a custom part" button appear.
10. At 375 px, hover time, thrust/weight and hover throttle stay visible at the top while I edit inputs, and "All results" scrolls to the results.
11. Given an open top-bar menu, a click elsewhere or Escape closes it.
12. In Russian and Hebrew, every new message and button is translated (i18n test passes), and in Hebrew the layout stays right to left.
