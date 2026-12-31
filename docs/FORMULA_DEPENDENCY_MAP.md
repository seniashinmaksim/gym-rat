# Formula dependency map (Part 10, 2026-11-24)

How data flows from what is logged, through every formula, rule and decision, to the screens — drawn from the ACTUAL code,
not from intent. Analysis and visualisation only: no formula, weight, threshold or behaviour was changed for this map.

- **Generated, then curated.** `scripts/formula-graph.mjs` reads `src/` with the TypeScript compiler (already a dev
  dependency) and lists every top-level declaration and every value reference between them
  (`docs/diagrams/code-graph.json`). The views below are a curated selection (`scripts/formula-map.views.mjs`);
  `scripts/formula-map.mjs` refuses any edge that the code does not back, then writes the Mermaid blocks, the
  traceability table and the SVGs in `docs/diagrams/`. `tests/formula-map.test.ts` fails when the map, the doc or an SVG
  drifts from the code. Nothing here is imported by the app: the bundle and the CSP are unchanged.
- **Regenerate after a code change:** `node scripts/formula-map.mjs` (it prints the problems if an edge lost its backing).
- **Worked examples:** each number is recomputed by a test (synthetic data) — the test is named next to each step.

<!-- map:stats -->
Code graph: **1082 declarations, 3351 value references**; curated map: **110 nodes, 223 edges in 8 views**.
<!-- /map:stats -->

## Legend

| Shape colour (node kind) | Meaning |
|---|---|
| indigo | **input** — a stored field the formulas read (types in `src/domain/types.ts`) |
| cyan | **formula** — computes a value |
| orange | **rule** — a threshold or table that decides (most are heuristics) |
| green | **aggregation** — combines many values (e.g. `analyze()`, the week) |
| pink | **decision** — what the app proposes (plan, warning, score) |
| grey | **screen** — the React component that shows it |

| Border (SVG; basis from `rules.ts`, the weakest rule of the node wins) | Meaning |
|---|---|
| green | research |
| blue | research-informed heuristic |
| orange | heuristic |
| purple | app choice (no rule in the registry) |

| Edge | Meaning (each one backed by code) |
|---|---|
| solid `-->` | direct dependency: the consumer imports and calls / reads the provider |
| dashed `-.->|if|` | conditional: only on one branch (the hover text / table says when) |
| labelled `-->|field|` | data flow through a shared object, mostly the `analysis` object. Checked at text level only: the provider's code (comments excluded) names `field`, the consumer reads `.field`, and both reach a common caller within 3 references. The meaning of every data edge was verified by hand (review 2026-11-24); the check alone would also accept unrelated pairs. |
| thick `==>` | aggregation into a hub |
| into a screen | UI transformation only (formatting, sorting for display) |

In the SVGs, hover a node for its file, function, rules and basis; hover an edge for its kind and note.

## 1. Overview

<!-- map:overview -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_set["Logged set<br/>kg · reps · RIR · effort tap<br/>failure · type · side · time"]:::input
    in_settings["Settings<br/>quality model · targets<br/>priorities · planned moves"]:::input
    in_workout["Workout<br/>date · start / end · gym<br/>busy machines"]:::input
    in_body["Weigh-ins<br/>(measured date + time)"]:::input
    in_lib["Exercise library<br/>(84 exercises, coefficients)"]:::input
    ui_rules_registry["Rule registry<br/>(rules.ts, static data)"]:::input
  end
  subgraph B["B · set level"]
    assess["Set quality credit<br/>effort × technique × ROM<br/>× drop × < 5 reps"]:::formula
    objective["Reserve from the numbers<br/>min(Epley, Brzycki) · ≤ 20 reps<br/>next-set drop · short rest"]:::formula
    rir_range["Effort tap → RIR range<br/>EASY 3–4 · GOOD 1–3 …"]:::rule
    cross["Answer vs numbers<br/>(ramp override ≤ 75 %)"]:::rule
    credit_rir["Reserve from the numbers<br/>→ effort credit (same table)<br/>0–3: 1 · 4: 0.6 · 5: 0.3 …"]:::rule
  end
  subgraph C["C · exercise / muscle"]
    sessionend["Session end time<br/>last ticked set · end time<br/>· start + duration · start · 18:00"]:::rule
    weighins["Weigh-ins<br/>(valid, sorted)"]:::formula
    bodyidx["Body + belt<br/>(weigh-in ≤ 28 days)"]:::formula
    volume["Effective sets per muscle<br/>coef × credit · sides paired"]:::formula
    registry["Exercise registry<br/>(library + custom + overrides)"]:::formula
    coef["Coefficients<br/>library · override · bench angle · grip"]:::rule
    recovery["Recovery windows<br/>(every session of 7 days,<br/>latest end decides)"]:::formula
    perf["Strength index<br/>RIR-adjusted Epley / reps"]:::formula
  end
  subgraph D["D · week"]
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
    weekly["Weekly buckets<br/>(partial first week)"]:::aggregation
    prog["Histories · trend · plateau<br/>(like with like)"]:::aggregation
    targets["Weekly targets<br/>(4 / 9 / 18, the same every week)"]:::formula
    pace["Daily pace: sets owed<br/>(target ÷ 7 a day − sets done)"]:::formula
    due["Today's share<br/>(≤ 1 session, ≤ 2.5 above in 7 days)"]:::decision
    usual["Usual training days<br/>(≥ ½ of 4 full weeks)"]:::rule
  end
  subgraph E["E · planning & decisions"]
    choice["Exercise choice<br/>recovery · volume · fatigue<br/>order · decline · safety"]:::decision
    upcoming["Upcoming usual sessions<br/>(usual exercises ≥ ½)"]:::formula
    forward["Forward checks<br/>recovery · interference<br/>≥ 12 h limit · < 4 weeks tips"]:::decision
    prescribe["Prescription<br/>sets · kg · reps · RIR · rest"]:::formula
    planner["Next workout plan"]:::decision
    replan["Live re-plan<br/>(from what was done)"]:::decision
    readiness["Operating mode<br/>& calibration"]:::rule
    optimality["Optimality score 0–100<br/>100 − points · caps<br/>not today · less optimal · suitable"]:::decision
    suggest["What next?<br/>most-needed muscle first<br/>(new exercises included)"]:::decision
    wcheck["Check the numbers<br/>(one workout, step by step)"]:::aggregation
  end
  subgraph F["F · screens"]
    ui_analysis["useAnalysis()<br/>(recomputed every minute)"]:::ui
    ui_week["Week screen"]:::ui
    ui_plan["Your next workout<br/>(plan card)"]:::ui
    ui_train["Training mode<br/>(Next exercise chooser)"]:::ui
    ui_picker["Exercise picker<br/>(dot · Best now by muscle · warning)"]:::ui
    ui_check["History → Check the numbers"]:::ui
    ui_science["Science screen<br/>(principle vs number)"]:::ui
  end
  in_set -->|rir| assess
  in_set -->|reps| objective
  in_settings -->|quality| analyze
  in_workout -->|endTime| sessionend
  in_body -->|weightKg| weighins
  weighins --> bodyidx
  rir_range --> assess
  cross --> assess
  credit_rir --> assess
  objective -.->|if| volume
  in_lib --> registry
  registry -->|contributions| coef
  registry ==> analyze
  assess --> volume
  coef --> volume
  volume --> recovery
  sessionend --> recovery
  volume --> weekly
  volume ==> analyze
  perf --> prog
  bodyidx --> analyze
  prog ==> analyze
  recovery ==> analyze
  targets ==> analyze
  weekly ==> analyze
  pace --> analyze
  due -.->|if| analyze
  usual ==> analyze
  analyze --> ui_analysis
  analyze -->|planRecovery| choice
  analyze -->|usualDays| upcoming
  upcoming --> forward
  analyze -->|muscles| prescribe
  volume --> prescribe
  volume --> forward
  in_workout -->|busyEquipment| choice
  prescribe --> planner
  prescribe --> replan
  readiness --> planner
  in_settings -->|priorities| planner
  choice --> optimality
  forward --> optimality
  ui_analysis --> ui_week
  planner --> ui_plan
  readiness --> ui_plan
  replan --> ui_train
  optimality --> ui_train
  optimality --> suggest
  suggest --> ui_picker
  choice --> ui_picker
  forward --> ui_picker
  forward --> ui_plan
  wcheck --> ui_check
  volume --> wcheck
  assess --> wcheck
  ui_rules_registry --> ui_science
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Overview — raw data to screens](diagrams/overview.svg)
<!-- /map:overview -->

**Reading it:** a set is worth `coefficient × credit`; credits come from the logged RIR or the effort tap's range,
cross-checked with the numbers; `computeVolume` sums them per muscle; `analyze()` is the single hub every screen reads
(through `useAnalysis`, recomputed every minute) — the week, today's share, recovery, histories. Decisions (choice,
forward checks, plan, score) read the week from the `analysis` object; TODAY's done volume, however, is recomputed by
`prescribe`, `replanPending` and the forward checks each (audit C-9).

## 2. Set level — what one logged set is worth

<!-- map:set-level -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_set["Logged set<br/>kg · reps · RIR · effort tap<br/>failure · type · side · time"]:::input
  end
  subgraph B["B · set level"]
    reported["Reported reserve<br/>(RIR, failure, tap)"]:::formula
    objective["Reserve from the numbers<br/>min(Epley, Brzycki) · ≤ 20 reps<br/>next-set drop · short rest"]:::formula
    cross["Answer vs numbers<br/>(ramp override ≤ 75 %)"]:::rule
    shortrest["ONE short rest<br/>< 70 % of usual (≥ 2:30)"]:::rule
    rir_range["Effort tap → RIR range<br/>EASY 3–4 · GOOD 1–3 …"]:::rule
    assess["Set quality credit<br/>effort × technique × ROM<br/>× drop × < 5 reps"]:::formula
    credit_rir["Reserve from the numbers<br/>→ effort credit (same table)<br/>0–3: 1 · 4: 0.6 · 5: 0.3 …"]:::rule
    warmups["Automatic warm-ups<br/>(no credit by the numbers)"]:::rule
    logset["logSet()<br/>save · rest · re-tag warm-ups"]:::decision
    stopped["Stopped before failure?<br/>(RIR ≥ 1 or EASY / GOOD;<br/>the HARD tap stays unknown)"]:::rule
    failure["Failure profile<br/>(share stopped before failure)"]:::aggregation
  end
  subgraph C["C · exercise / muscle"]
    volume["Effective sets per muscle<br/>coef × credit · sides paired"]:::formula
  end
  subgraph D["D · week"]
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
  end
  subgraph E["E · planning & decisions"]
    wcheck["Check the numbers<br/>(one workout, step by step)"]:::aggregation
  end
  subgraph F["F · screens"]
    ui_sets["Training mode<br/>set entry"]:::ui
    ui_check["History → Check the numbers"]:::ui
  end
  in_set -->|rir| reported
  in_set -->|reps| objective
  reported --> objective
  reported --> cross
  shortrest --> objective
  rir_range --> assess
  cross --> assess
  credit_rir --> assess
  objective -.->|if| warmups
  cross --> warmups
  credit_rir --> warmups
  warmups --> logset
  objective -.->|if| volume
  assess --> volume
  assess --> wcheck
  objective --> wcheck
  logset --> ui_sets
  wcheck --> ui_check
  in_set -->|rir| stopped
  stopped --> failure
  failure ==> analyze
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Set level — what one logged set is worth](diagrams/set-level.svg)
<!-- /map:set-level -->

## 3. Volume, weekly targets and today's share

<!-- map:volume-week -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_blocks["Training blocks<br/>(deload)"]:::input
    in_settings["Settings<br/>quality model · targets<br/>priorities · planned moves"]:::input
  end
  subgraph B["B · set level"]
    assess["Set quality credit<br/>effort × technique × ROM<br/>× drop × < 5 reps"]:::formula
  end
  subgraph C["C · exercise / muscle"]
    coef["Coefficients<br/>library · override · bench angle · grip"]:::rule
    volume["Effective sets per muscle<br/>coef × credit · sides paired"]:::formula
    taper["Per-session note<br/>(> ~11 sets, ×1 by default)"]:::rule
    window["ONE recovery window<br/>base + large + failure + new<br/>+ soreness · sleep · fatigue"]:::rule
    recovery["Recovery windows<br/>(every session of 7 days,<br/>latest end decides)"]:::formula
  end
  subgraph D["D · week"]
    weekly["Weekly buckets<br/>(partial first week)"]:::aggregation
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
    volresp["Individual volume<br/>±1–2 on evidence"]:::rule
    targets["Weekly targets<br/>(4 / 9 / 18, the same every week)"]:::formula
    usual["Usual training days<br/>(≥ ½ of 4 full weeks)"]:::rule
    sesswin["Window of a planned session<br/>(next-session checks)"]:::formula
    pace["Daily pace: sets owed<br/>(target ÷ 7 a day − sets done)"]:::formula
    due["Today's share<br/>(≤ 1 session, ≤ 2.5 above in 7 days)"]:::decision
    openshare["Open today (RAW)<br/>share − done · ≥ 0.5 = open"]:::formula
    weekchip["Week chip<br/>RECOVERING only if held<br/>by an earlier session"]:::decision
    mapspread["Plausible range<br/>(uncertain mappings)"]:::formula
    deload["Deload check"]:::decision
  end
  subgraph E["E · planning & decisions"]
    choice["Exercise choice<br/>recovery · volume · fatigue<br/>order · decline · safety"]:::decision
  end
  subgraph F["F · screens"]
    display["ONE display rounding<br/>halves · ≈ when rounded"]:::ui
    ui_week["Week screen"]:::ui
    ui_picker["Exercise picker<br/>(dot · Best now by muscle · warning)"]:::ui
    ui_analysis["useAnalysis()<br/>(recomputed every minute)"]:::ui
    ui_muscledetail["Week → muscle detail"]:::ui
  end
  coef --> volume
  assess --> volume
  taper --> volume
  volume --> weekly
  weekly ==> analyze
  volume ==> analyze
  volresp --> targets
  in_blocks -->|startDate| targets
  in_settings -->|targetOverrides| targets
  targets ==> analyze
  usual ==> analyze
  window --> sesswin
  pace --> analyze
  due -.->|if| analyze
  recovery ==> analyze
  openshare ==> analyze
  openshare --> choice
  display --> ui_week
  display --> ui_picker
  analyze --> ui_analysis
  ui_analysis --> ui_week
  weekchip --> ui_week
  mapspread --> ui_muscledetail
  deload --> ui_week
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Volume, weekly targets and today’s share](diagrams/volume-week.svg)
<!-- /map:volume-week -->

## 4. Strength index, trend and double progression

<!-- map:strength -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_body["Weigh-ins<br/>(measured date + time)"]:::input
  end
  subgraph B["B · set level"]
    shortrest["ONE short rest<br/>< 70 % of usual (≥ 2:30)"]:::rule
  end
  subgraph C["C · exercise / muscle"]
    perf["Strength index<br/>RIR-adjusted Epley / reps"]:::formula
    preload["Session-order context<br/>(≥ 2 sets before → pre-loaded)"]:::rule
    weighins["Weigh-ins<br/>(valid, sorted)"]:::formula
    bodyidx["Body + belt<br/>(weigh-in ≤ 28 days)"]:::formula
  end
  subgraph D["D · week"]
    prog["Histories · trend · plateau<br/>(like with like)"]:::aggregation
    trend["Trend class<br/>±1 %/session · % a week over 8 weeks"]:::rule
    nextload["Double progression<br/>INCREASE / KEEP / REDUCE"]:::decision
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
    baseline["Baseline & progress %<br/>(first 28 days)"]:::formula
  end
  subgraph E["E · planning & decisions"]
    prescribe["Prescription<br/>sets · kg · reps · RIR · rest"]:::formula
  end
  subgraph F["F · screens"]
    ui_analysis["useAnalysis()<br/>(recomputed every minute)"]:::ui
    ui_strength["Strength screen"]:::ui
    ui_progress["Strength → progress table"]:::ui
  end
  perf --> prog
  preload --> prog
  trend --> prog
  nextload --> prog
  in_body -->|weightKg| weighins
  weighins --> bodyidx
  bodyidx --> analyze
  prog ==> analyze
  trend --> prescribe
  nextload --> prescribe
  preload --> prescribe
  shortrest --> nextload
  prog -->|sessions| baseline
  analyze --> ui_analysis
  ui_analysis --> ui_strength
  baseline --> ui_progress
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Strength index, trend and double progression](diagrams/strength.svg)
<!-- /map:strength -->

## 5. Planning and recommendation pipeline

<!-- map:planning -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_settings["Settings<br/>quality model · targets<br/>priorities · planned moves"]:::input
    in_workout["Workout<br/>date · start / end · gym<br/>busy machines"]:::input
  end
  subgraph C["C · exercise / muscle"]
    volume["Effective sets per muscle<br/>coef × credit · sides paired"]:::formula
  end
  subgraph D["D · week"]
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
    split["Kind of day (split training)<br/>(owner's choice · weekday · rotation)"]:::rule
    splitcap["Session limit in a split<br/>(target ÷ days a week)"]:::formula
  end
  subgraph E["E · planning & decisions"]
    prescribe["Prescription<br/>sets · kg · reps · RIR · rest"]:::formula
    readiness["Operating mode<br/>& calibration"]:::rule
    planner["Next workout plan"]:::decision
    alloc["Set allocation<br/>(one routine, final order)"]:::formula
    fatigue["Fatigue cost<br/>HIGH / MODERATE / LOW"]:::rule
    moves["Open moves"]:::formula
    replan["Live re-plan<br/>(from what was done)"]:::decision
    reach["What the workout size covers<br/>(share of the weekly targets)"]:::formula
    sizereach["Larger size / one more workout<br/>(offered, never applied)"]:::decision
    forward["Forward checks<br/>recovery · interference<br/>≥ 12 h limit · < 4 weeks tips"]:::decision
    replace["Replacement options<br/>(same primary, free machine)"]:::decision
    choice["Exercise choice<br/>recovery · volume · fatigue<br/>order · decline · safety"]:::decision
    choicelearn["Learning from overrides<br/>(≥ 2 of 3 held up)"]:::rule
  end
  subgraph F["F · screens"]
    ui_plan["Your next workout<br/>(plan card)"]:::ui
    ui_train["Training mode<br/>(Next exercise chooser)"]:::ui
    ui_overview["Training overview<br/>(Replace sheet)"]:::ui
    ui_picker["Exercise picker<br/>(dot · Best now by muscle · warning)"]:::ui
  end
  analyze -->|muscles| prescribe
  volume --> prescribe
  readiness --> planner
  prescribe --> planner
  alloc --> planner
  fatigue --> planner
  moves -.->|if| planner
  in_settings -->|priorities| planner
  prescribe --> replan
  alloc --> replan
  volume --> replan
  planner --> ui_plan
  readiness --> ui_plan
  replan --> ui_train
  reach --> sizereach
  in_settings -->|workoutSets| sizereach
  sizereach --> ui_plan
  forward -.->|if| planner
  replace --> ui_plan
  replace --> ui_overview
  split ==> analyze
  splitcap -.->|if| analyze
  in_settings -->|dayChoice| analyze
  fatigue --> choice
  choicelearn --> choice
  in_workout -->|busyEquipment| choice
  choice --> ui_picker
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Planning and recommendation pipeline](diagrams/planning.svg)
<!-- /map:planning -->

## 6. Recovery and next-session interference

<!-- map:recovery-interference -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_daily["Daily log / wellness<br/>sleep · soreness · fatigue"]:::input
    in_settings["Settings<br/>quality model · targets<br/>priorities · planned moves"]:::input
    in_workout["Workout<br/>date · start / end · gym<br/>busy machines"]:::input
  end
  subgraph C["C · exercise / muscle"]
    basewin["Base window by sets<br/>≤3 → 24 h … > 12 → 72 h"]:::rule
    window["ONE recovery window<br/>base + large + failure + new<br/>+ soreness · sleep · fatigue"]:::rule
    recovery["Recovery windows<br/>(every session of 7 days,<br/>latest end decides)"]:::formula
    volume["Effective sets per muscle<br/>coef × credit · sides paired"]:::formula
    sessionend["Session end time<br/>last ticked set · end time<br/>· start + duration · start · 18:00"]:::rule
    coef["Coefficients<br/>library · override · bench angle · grip"]:::rule
    donetoday["Done today<br/>(every session of the day)"]:::aggregation
    todayextra["Known today<br/>(failure sets, new exercise)"]:::formula
  end
  subgraph D["D · week"]
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
    needon["Needs work on that day?<br/>(pace after today’s sets)"]:::decision
    sesswin["Window of a planned session<br/>(next-session checks)"]:::formula
  end
  subgraph E["E · planning & decisions"]
    choice["Exercise choice<br/>recovery · volume · fatigue<br/>order · decline · safety"]:::decision
    upcoming["Upcoming usual sessions<br/>(usual exercises ≥ ½)"]:::formula
    forward["Forward checks<br/>recovery · interference<br/>≥ 12 h limit · < 4 weeks tips"]:::decision
    kept["Softening from Keep today<br/>(≥ 2 of 3 comparable ≥ 97 %)"]:::rule
    moveday["Best day to move to"]:::decision
    partners["Usual pairs move together<br/>(≥ 70 % adjacent, last 6)"]:::rule
    habit["Habit line<br/>(held up / lower k of 3)"]:::formula
    moves["Open moves"]:::formula
    planner["Next workout plan"]:::decision
    rulechecks["Rules of thumb<br/>vs your data"]:::formula
  end
  subgraph F["F · screens"]
    ui_picker["Exercise picker<br/>(dot · Best now by muscle · warning)"]:::ui
    ui_plan["Your next workout<br/>(plan card)"]:::ui
    ui_moved["Moved card"]:::ui
    ui_habitline["Habit line"]:::ui
    ui_rulecheck["Settings → rules of thumb"]:::ui
  end
  basewin --> window
  window --> recovery
  in_daily -->|sleepHours| recovery
  in_settings -->|significantStimulusSets| recovery
  volume --> recovery
  in_workout -->|endTime| sessionend
  sessionend --> recovery
  recovery ==> analyze
  analyze -->|planRecovery| choice
  analyze -->|usualDays| upcoming
  upcoming --> forward
  kept -.->|if| forward
  coef --> forward
  volume --> donetoday
  donetoday --> forward
  needon -.->|if| forward
  sesswin --> moveday
  sesswin --> forward
  todayextra --> forward
  upcoming --> moveday
  upcoming --> partners
  kept --> habit
  forward --> ui_picker
  forward --> ui_plan
  moveday --> ui_plan
  partners --> ui_plan
  moves --> ui_moved
  habit --> ui_habitline
  moves -.->|if| planner
  rulechecks --> ui_rulecheck
  basewin --> rulechecks
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Recovery and next-session interference](diagrams/recovery-interference.svg)
<!-- /map:recovery-interference -->

## 7. Training mode — set by set (restored 2026-11-24)

<!-- map:training -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_ex["Exercise entry<br/>exercise · machine<br/>configuration · order"]:::input
    in_set["Logged set<br/>kg · reps · RIR · effort tap<br/>failure · type · side · time"]:::input
  end
  subgraph B["B · set level"]
    logset["logSet()<br/>save · rest · re-tag warm-ups"]:::decision
    prescrec["What was prescribed<br/>(stored per set)"]:::formula
    withpresc["Prescription per set<br/>(after warm-up re-check)"]:::formula
    warmups["Automatic warm-ups<br/>(no credit by the numbers)"]:::rule
    shortrest["ONE short rest<br/>< 70 % of usual (≥ 2:30)"]:::rule
    anchor["Anchor set?<br/>failure · HARD · RIR ≤ 1<br/>clean, 3–20 reps"]:::rule
  end
  subgraph C["C · exercise / muscle"]
    loadstep["Smallest load step<br/>(machine · gym · default)"]:::rule
    barsplit["Bar + plates per side<br/>(known bar weight only)"]:::formula
  end
  subgraph E["E · planning & decisions"]
    prescribe["Prescription<br/>sets · kg · reps · RIR · rest"]:::formula
    targetp["Exercise target<br/>sets · kg · reps · RIR"]:::formula
    prefill["Pre-filled weight & reps<br/>(this session · last time · plan)"]:::formula
    wsource["Weight source<br/>smart · copied"]:::decision
    adapt["Remaining sets re-check<br/>one step · more / fewer reps"]:::rule
    applyoffer["Use → target adapted"]:::formula
    offer["Offer after a set<br/>Use / Keep the plan"]:::decision
    calcw["Working weight from a hard set<br/>e1RM ÷ (1 + (reps + reserve) / 30)<br/>rounded down to a step"]:::formula
    ttext["Target line<br/>'4 sets × 60 kg × 8–12 reps'"]:::formula
  end
  subgraph F["F · screens"]
    ui_sets["Training mode<br/>set entry"]:::ui
    ui_rest["Training mode<br/>rest screen"]:::ui
  end
  prescribe -->|sets| targetp
  targetp -->|weightKg| prefill
  in_ex -->|target| logset
  in_set -->|weightKg| prefill
  prefill --> ui_sets
  wsource --> ui_sets
  prescrec --> withpresc
  withpresc --> logset
  warmups --> logset
  withpresc -->|prescribed| adapt
  in_set -->|effort| adapt
  shortrest --> adapt
  in_ex -->|target| wsource
  applyoffer -->|adapted| prefill
  applyoffer --> ui_sets
  loadstep --> ui_sets
  adapt --> offer
  anchor --> calcw
  calcw -.->|if| offer
  in_set -->|effort| anchor
  ttext --> ui_sets
  barsplit --> ui_sets
  offer --> ui_sets
  offer --> ui_rest
  logset --> ui_sets
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Training mode — set by set](diagrams/training.svg)
<!-- /map:training -->

## 7b. Exercise optimality score (Part 9)

<!-- map:optimality -->
```mermaid
flowchart LR
  subgraph A["A · input data"]
    in_workout["Workout<br/>date · start / end · gym<br/>busy machines"]:::input
    in_ex["Exercise entry<br/>exercise · machine<br/>configuration · order"]:::input
  end
  subgraph B["B · set level"]
    shortrest["ONE short rest<br/>< 70 % of usual (≥ 2:30)"]:::rule
  end
  subgraph D["D · week"]
    analyze["analyze()<br/>the week, per muscle:<br/>done · target · left · today · recovery"]:::aggregation
  end
  subgraph E["E · planning & decisions"]
    choice["Exercise choice<br/>recovery · volume · fatigue<br/>order · decline · safety"]:::decision
    optimality["Optimality score 0–100<br/>100 − points · caps<br/>not today · less optimal · suitable"]:::decision
    forward["Forward checks<br/>recovery · interference<br/>≥ 12 h limit · < 4 weeks tips"]:::decision
    choicelearn["Learning from overrides<br/>(≥ 2 of 3 held up)"]:::rule
    heldup["Held up? (comparable)<br/>reserve · rest · context · 97 %"]:::rule
    outcomeat["Held up? vs median of<br/>≤ 3 earlier comparable (≥ 2),<br/>warned sessions excluded"]:::rule
    kept["Softening from Keep today<br/>(≥ 2 of 3 comparable ≥ 97 %)"]:::rule
    softened["Softened: ≥ 2 of<br/>the last 3 held up"]:::rule
    rank["Ranking<br/>(group, score, familiarity, name)"]:::formula
    suggest["What next?<br/>most-needed muscle first<br/>(new exercises included)"]:::decision
    replace["Replacement options<br/>(same primary, free machine)"]:::decision
  end
  subgraph F["F · screens"]
    ui_train["Training mode<br/>(Next exercise chooser)"]:::ui
    ui_picker["Exercise picker<br/>(dot · Best now by muscle · warning)"]:::ui
    ui_itemrow["Plan item<br/>(Replace options)"]:::ui
    ui_overview["Training overview<br/>(Replace sheet)"]:::ui
  end
  choice --> optimality
  forward --> optimality
  analyze -->|usualDays| optimality
  in_workout -->|busyEquipment| optimality
  choicelearn -.->|if| choice
  heldup --> outcomeat
  outcomeat --> choicelearn
  outcomeat --> kept
  softened --> choicelearn
  softened --> kept
  in_ex -->|choice| choicelearn
  in_ex -->|forwardKept| kept
  shortrest --> heldup
  kept -.->|if| forward
  optimality -->|score| rank
  rank --> ui_train
  rank --> suggest
  optimality --> suggest
  analyze -->|todayOpen| suggest
  suggest --> ui_picker
  rank --> ui_itemrow
  rank --> ui_overview
  replace --> ui_itemrow
  classDef input fill:#eef2ff,stroke:#6366f1,color:#1e1b4b
  classDef formula fill:#ecfeff,stroke:#0891b2,color:#083344
  classDef rule fill:#fff7ed,stroke:#ea580c,color:#431407
  classDef aggregation fill:#f0fdf4,stroke:#16a34a,color:#052e16
  classDef decision fill:#fdf2f8,stroke:#db2777,color:#500724
  classDef ui fill:#f8fafc,stroke:#64748b,color:#0f172a
```

![Exercise optimality score (Part 9)](diagrams/optimality.svg)
<!-- /map:optimality -->

## 8. Node traceability

Generated from the code graph ("Reads" = other-file domain declarations it references, helpers such as dates and text
omitted; "Used by" = declarations in other files that reference it; at most 8 each). Rules and basis from `rules.ts`.
"Tests" = test files that call the function by name; a decision covered only through its callers says so.

<!-- map:trace -->
| Node | Layer · kind | File · function | Reads (from) | Used by | Rules (basis) | Tests that call it directly |
|---|---|---|---|---|---|---|
| **rir_range** Effort tap → RIR range | B · rule | `domain/feedback` · `estimatedRirRange` | — | domain/quality#assessSet, ui/pages/Logger#SetFeedback | feel_estimated_rir (heuristic), unknown_effort (heuristic) | audit-gaps.test.ts |
| **reported** Reported reserve | B · formula | `domain/perception` · `reportedRir` | failure#failureImpliedRir, feedback#EFFORT_RIR_ESTIMATE | domain/workoutCheck#workoutCheck | failure_no_bonus (research_informed_heuristic) | part6-flow.test.ts |
| **objective** Reserve from the numbers | B · formula | `domain/perception` · `objectiveForSets` | rest#isShortRest | domain/volume#computeVolume, domain/volume#qualitySetTotal, domain/workoutCheck#workoutCheck | perception_check (research_informed_heuristic) | audit3-volume-recovery.test.ts, part6-flow.test.ts, part6-review.test.ts, part7-fixes.test.ts +2 |
| **cross** Answer vs numbers | B · rule | `domain/perception` · `crossCheck` | — | domain/quality#assessSet | perception_check (research_informed_heuristic) | part6-flow.test.ts, part6-review.test.ts |
| **credit_rir** Reserve from the numbers | B · rule | `domain/perception` · `creditForRir` | — | domain/quality#assessSet | rir_credit_table (research_informed_heuristic) | part6-flow.test.ts |
| **assess** Set quality credit | B · formula | `domain/quality` · `assessSet` | failure#failureImpliedRir, failure#techniqueWithFailure, feedback#EFFORT_LABEL, feedback#FEEL_BY_ID, feedback#estimatedRirRange, feedback#formatRirRange, feedback#hasPain, feedback#painAreaLabel | domain/volume#computeVolume, domain/volume#qualitySetTotal, domain/workoutCheck#workoutCheck, ui/pages/History#SessionCard, ui/pages/Logger#SetRow | rir_credit_table (research_informed_heuristic), compromised_technique (heuristic), drop_and_low_reps (research_informed_heuristic), rom_partials (research_informed_heuristic), unknown_effort (heuristic) | analytics.test.ts, audit-fixes.test.ts, audit3-volume-recovery.test.ts, failure.test.ts +7 |
| **warmups** Automatic warm-ups | B · rule | `domain/perception` · `reclassifyWarmups` | — | domain/liveFlow#editSet, domain/liveFlow#logSet | warmup_by_reserve (research_informed_heuristic), warmups_not_counted (heuristic) | audit3-volume-recovery.test.ts, part6-flow.test.ts, part6-review.test.ts |
| **failure** Failure profile | B · aggregation | `domain/failure` · `failureProfile` | registry#buildRegistry, sets#isCounted, sets#sideFactors | domain/analysis#analyze, domain/reports#weeklyReport | failure_share (research_informed_heuristic), failure_no_bonus (research_informed_heuristic) | failure.test.ts, part7-formulas.test.ts, part8-review.test.ts |
| **stopped** Stopped before failure? | B · rule | `domain/failure` · `stoppedBeforeFailureInferred` | — | — | failure_share (research_informed_heuristic) | audit-gaps.test.ts |
| **logset** logSet() | B · decision | `domain/liveFlow` · `logSet` | perception#reclassifyWarmups, sessionSummary#measuredRestSec | ui/pages/Train#ExerciseScreens | log_after_set (heuristic) | audit-gaps.test.ts, owner-session-1127.test.ts, part6-flow.test.ts, part6-review.test.ts +3 |
| **registry** Exercise registry | C · formula | `domain/registry` · `buildRegistry` | src/data/exercises#SEED_EXERCISES | domain/analysis#analyze, domain/failure#failureProfile | fractional_coefficients (research_informed_heuristic) | analytics.test.ts, audit-fixes.test.ts, audit-gaps.test.ts, audit3-volume-recovery.test.ts +25 |
| **coef** Coefficients | C · rule | `domain/registry` · `resolveCoefficients` | — | domain/fatigue#significantMuscles, domain/planner#fitsToday, domain/planner#generateWorkout, domain/planner#replanPending, domain/planner#sizeReach, domain/preload#preloadFor, domain/prescription#planWarmups, domain/prescription#prescribe | fractional_coefficients (research_informed_heuristic), bench_angle_groups (research_informed_heuristic), supinated_vertical_pull (heuristic) | analytics.test.ts, audit3-volume-recovery.test.ts, exercise-audit.test.ts, preferred.test.ts |
| **volume** Effective sets per muscle | C · formula | `domain/volume` · `computeVolume` | muscles#involvement, perception#objectiveForSets, perception#withoutAutoWarmups, quality#assessSet, quality#isCounted, quality#sideFactors, quality#taperBeyondCap, registry#resolveCoefficients | domain/analysis#analyze, domain/history#weeklyHistory, domain/mappingUncertainty#mappingSpread, domain/planner#replanPending, domain/prescription#prescribe, domain/recovery#estimateRecovery, domain/reports#baselineReport, domain/sequence#doneToday | fractional_coefficients (research_informed_heuristic), regional_emphasis_not_added (research_informed_heuristic) | analytics.test.ts, audit-fixes.test.ts, audit3-volume-recovery.test.ts, baseline.test.ts +16 |
| **taper** Per-session note | C · rule | `domain/quality` · `taperBeyondCap` | — | domain/volume#computeVolume | session_taper (research_informed_heuristic) | review.test.ts |
| **perf** Strength index | C · formula | `domain/progression` · `sessionPerf` | failure#failureImpliedRir, feedback#benchmarkExclusion, feedback#techniqueOf | — | index_scale (heuristic), index_basis (heuristic) | analytics.test.ts, audit3-progression-sequence.test.ts, failure.test.ts, feedback.test.ts +2 |
| **preload** Session-order context | C · rule | `domain/preload` · `preloadFor` | quality#sideFactors, registry#resolveCoefficients | domain/prescription#prescribe, domain/progression#buildProgression, domain/workoutCheck#workoutCheck | preload_context (research_informed_heuristic) | part6-perception.test.ts |
| **bodyidx** Body + belt | C · formula | `domain/bodyweight` · `bodyKgForIndex` | — | domain/analysis#analyze, domain/reports#progressionAsOf | index_scale (heuristic) | audit-gaps.test.ts |
| **basewin** Base window by sets | C · rule | `domain/recovery` · `baseWindowHours` | — | domain/ruleChecks#ruleChecks | recovery_windows (heuristic) | audit3-volume-recovery.test.ts, review.test.ts |
| **recovery** Recovery windows | C · formula | `domain/recovery` · `estimateRecovery` | dates#sessionEndVirtualMs, failure#isFailureSetForFatigue, feedback#isFinished, quality#sideFactors, registry#resolveCoefficients, volume#computeVolume, volume#sessionMuscleEffective | domain/analysis#analyze | recovery_windows (heuristic) | audit3-volume-recovery.test.ts, review.test.ts, second-analysis.test.ts |
| **weekly** Weekly buckets | D · aggregation | `domain/history` · `weeklyHistory` | dates#weekOf, volume#computeVolume | domain/analysis#analyze | no rule — app choice | audit-gaps.test.ts |
| **volresp** Individual volume | D · rule | `domain/volumeResponse` · `volumeDecision` | history#median | domain/targets#computeTargets | volume_individual (research_informed_heuristic) | **none — covered only through callers** |
| **targets** Weekly targets | D · formula | `domain/targets` · `computeTargets` | history#cv, history#median, volumeResponse#volumeDecision | domain/analysis#analyze | weekly_set_levels (research_informed_heuristic), volume_individual (research_informed_heuristic) | **none — covered only through callers** |
| **usual** Usual training days | D · rule | `domain/weekPlan` · `usualTrainingDays` | — | domain/analysis#analyze | todays_share (research_informed_heuristic) | audit3-progression-sequence.test.ts, part7-weekplan.test.ts, part8-validation.test.ts |
| **split** Kind of day (split training) | D · rule | `domain/splitDay` · `trainingSplit` | weekPlan#weekdayOf | domain/analysis#analyze | split_day (research_informed_heuristic) | **none — covered only through callers** |
| **splitcap** Session limit in a split | D · formula | `domain/splitDay` · `sessionCapFor` | — | domain/analysis#analyze | todays_share (research_informed_heuristic), split_day (research_informed_heuristic) | split-days.test.ts |
| **pace** Daily pace: sets owed | D · formula | `domain/pace` · `paceBalance` | — | domain/analysis#analyze | todays_share (research_informed_heuristic) | pace.test.ts |
| **due** Today's share | D · decision | `domain/pace` · `dueToday` | — | domain/analysis#analyze | todays_share (research_informed_heuristic) | **none — covered only through callers** |
| **needon** Needs work on that day? | D · decision | `domain/analysis` · `needsWorkOn` | pace#balanceOn | domain/sequence#checksFrom | todays_share (research_informed_heuristic), next_session_interference (research_informed_heuristic) | pace.test.ts |
| **prog** Histories · trend · plateau | D · aggregation | `domain/progression` · `buildProgression` | increments#loadStep, preload#preloadFor | domain/analysis#analyze, domain/reports#progressionAsOf | plateau (heuristic), single_bad_session (heuristic), sustained_decline (heuristic), index_basis (heuristic) | analytics.test.ts, baseline.test.ts, bodyweight.test.ts, failure.test.ts +4 |
| **trend** Trend class | D · rule | `domain/progression` · `classifyTrend` | — | domain/prescription#prescribe | plateau (heuristic), single_bad_session (heuristic), sustained_decline (heuristic) | analytics.test.ts, audit3-progression-sequence.test.ts, feedback.test.ts, review-part4.test.ts +2 |
| **nextload** Double progression | D · decision | `domain/progression` · `suggestNextLoad` | feedback#exclusionLabel | domain/prescription#prescribe | double_progression (heuristic), benchmark_exclusion (heuristic), rest_attribution (research_informed_heuristic) | analytics.test.ts, audit3-progression-sequence.test.ts, owner-style.test.ts, review.test.ts |
| **baseline** Baseline & progress % | D · formula | `domain/baseline` · `strengthProgress` | progression#comparableSessions | ui/pages/Reports#FourWeekCheck, ui/pages/Strength#ProgressTable | no rule — app choice | audit-fixes.test.ts, audit3-progression-sequence.test.ts, baseline.test.ts, part6-perception.test.ts +3 |
| **analyze** analyze() | D · aggregation | `domain/analysis` · `analyze` | bodyweight#bodyKgForIndex, dates#localNowParts, dates#weekOf, failure#failureProfile, history#mean, history#weeklyHistory, pace#PACE_LOOKBACK_DAYS, pace#daysUntilDue | ui/hooks#analyzeWith, ui/hooks#sharedAnalysis | todays_share (research_informed_heuristic), weekly_set_levels (research_informed_heuristic) | analytics.test.ts, audit-fixes.test.ts, audit-gaps.test.ts, audit3-progression-sequence.test.ts +42 |
| **readiness** Operating mode | E · rule | `domain/readiness` · `readinessReport` | quality#isCounted, registry#MACHINE_KINDS | domain/planner#generateWorkout, ui/components/NextWorkout#NextWorkoutCard, ui/pages/Settings#PlannerCard | planner_modes (heuristic), planner_calibration (heuristic) | audit-gaps.test.ts, i18n-engine.test.ts, owner-recs.test.ts, owner-style.test.ts +4 |
| **prescribe** Prescription | E · formula | `domain/prescription` · `prescribe` | dates#localNowParts, feedback#benchmarkExclusion, increments#loadStep, preload#PRELOAD_DEFAULT_DROP, preload#expectedRepDrop, preload#preloadFactor, preload#preloadFor, progression#adviceFor | domain/planner#generateWorkout, domain/planner#replanPending, ui/pages/Logger#safePrescribe | presc_set_count (heuristic), presc_rep_ranges (research_informed_heuristic), presc_rir_targets (research_informed_heuristic), presc_rest (research_informed_heuristic), presc_confidence (heuristic) | i18n-engine.test.ts, part6-perception.test.ts, prescription.test.ts, six-month.test.ts +2 |
| **alloc** Set allocation | E · formula | `domain/planner` · `allocateSets` | — | — | planner_session_allocation (research_informed_heuristic) | owner-recs.test.ts, part7-planner.test.ts |
| **reach** What the workout size covers | E · formula | `domain/reach` · `targetReach` | — | domain/planner#sizeReach | workout_size (research_informed_heuristic) | reach.test.ts |
| **sizereach** Larger size / one more workout | E · decision | `domain/planner` · `sizeReach` | reach#REACH_ENOUGH, reach#REACH_GAIN, reach#SIZE_OFFER_MAX, reach#SIZE_STEP, reach#WORKOUTS_OFFER_MAX, reach#targetReach, registry#resolveCoefficients | ui/components/NextWorkout#NextWorkoutCard | workout_size (research_informed_heuristic) | reach.test.ts |
| **planner** Next workout plan | E · decision | `domain/planner` · `generateWorkout` | exerciseChoice#availableEquipment, exerciseChoice#exerciseSessionCounts, exerciseChoice#safetyLine, fatigue#FATIGUE_RANK, fatigue#fatigueCostOf, fatigue#significantMuscles, prescription#prescribe, progression#progressionKey | ui/components/NextWorkout#NextWorkoutCard | workout_size (research_informed_heuristic), planner_session_allocation (research_informed_heuristic), exercise_order (research_informed_heuristic), planner_returning (heuristic) | audit-fixes.test.ts, audit-gaps.test.ts, i18n-engine.test.ts, owner-recs.test.ts +12 |
| **replan** Live re-plan | E · decision | `domain/planner` · `replanPending` | dates#localNowParts, prescription#prescribe, registry#resolveCoefficients, volume#computeVolume, volume#sessionMuscleEffective | ui/pages/Train#TrainSession | planner_live_reassessment (heuristic) | part5-planner.test.ts, part5-review.test.ts, part7-planner.test.ts, reach.test.ts |
| **replace** Replacement options | E · decision | `domain/planner` · `replacementOptions` | exerciseChoice#availableEquipment, exerciseChoice#exerciseSessionCounts, exerciseChoice#priorWorkouts, fatigue#FATIGUE_LABEL, fatigue#fatigueCostOf, fatigue#significantMuscles | ui/components/NextWorkout#NextWorkoutCard, ui/pages/Train#Overview | no rule — app choice | part5-planner.test.ts, part5-review.test.ts |
| **fatigue** Fatigue cost | E · rule | `domain/fatigue` · `fatigueCostOf` | quality#isCounted | domain/exerciseChoice#assessChoice, domain/exerciseChoice#cheaperAlternatives, domain/exerciseChoice#doFirstAlternatives, domain/planner#generateWorkout, domain/planner#replacementOptions, domain/sequence#priorityOf | fatigue_cost (research_informed_heuristic) | audit-fixes.test.ts, part5-choice.test.ts |
| **choice** Exercise choice | E · decision | `domain/exerciseChoice` · `assessChoice` | analysis#RECOVERY_TOLERANCE_H, analysis#displaySets, analysis#isOpen, analysis#openOfShare, analysis#shareDoneText, fatigue#FATIGUE_LABEL, fatigue#fatigueCostOf, fatigue#isHeavyLower | domain/optimality#optimality, ui/pages/Logger#ExercisePicker | choice_status (heuristic), exercise_order (research_informed_heuristic) | audit-fixes.test.ts, exercise-audit.test.ts, owner-recs.test.ts, part5-choice.test.ts +3 |
| **choicelearn** Learning from overrides | E · rule | `domain/exerciseChoice` · `choiceOutcomes` | outcomes#outcomeAt, outcomes#softenedFrom, progression#progressionKey | ui/components/NextWorkout#ItemRow, ui/pages/Logger#ExercisePicker, ui/pages/Train#Overview, ui/pages/Train#TrainSession | choice_learning (heuristic) | audit-gaps.test.ts, audit3-progression-sequence.test.ts, owner-recs.test.ts, part5-choice.test.ts |
| **upcoming** Upcoming usual sessions | E · formula | `domain/sequence` · `upcomingSessions` | registry#resolveCoefficients, weekPlan#weekdayOf | — | next_session_interference (research_informed_heuristic) | part8-sequence.test.ts |
| **forward** Forward checks | E · decision | `domain/sequence` · `forwardChecks` | registry#resolveCoefficients | domain/optimality#optimality, domain/planner#generateWorkout, ui/components/NextWorkout#NextWorkoutCard, ui/pages/Logger#ExercisePicker | next_session_interference (research_informed_heuristic) | audit3-progression-sequence.test.ts, owner-recs.test.ts, part8-habits.test.ts, part8-review.test.ts +4 |
| **kept** Softening from Keep today | E · rule | `domain/sequence` · `keptOutcome` | outcomes#outcomeAt, outcomes#softenedFrom | — | next_session_interference (research_informed_heuristic) | audit3-progression-sequence.test.ts, part8-habits.test.ts, part8-validation.test.ts |
| **moveday** Best day to move to | E · decision | `domain/sequence` · `bestMoveDay` | analysis#RECOVERY_TOLERANCE_H, registry#resolveCoefficients, weekPlan#sessionWindowH | ui/components/NextWorkout#NextWorkoutCard, ui/pages/Logger#ExercisePicker | next_session_interference (research_informed_heuristic) | owner-style.test.ts, part8-review.test.ts, part8-sequence.test.ts |
| **partners** Usual pairs move together | E · rule | `domain/sequence` · `movePartners` | — | ui/components/NextWorkout#NextWorkoutCard | next_session_interference (research_informed_heuristic) | audit3-progression-sequence.test.ts, owner-recs.test.ts, part8-habits.test.ts, part8-validation.test.ts |
| **moves** Open moves | E · formula | `domain/sequence` · `activeMoves` | — | domain/planner#generateWorkout, ui/pages/Dashboard#MovedCard | no rule — app choice | audit3-progression-sequence.test.ts, part8-sequence.test.ts |
| **habit** Habit line | E · formula | `domain/sequence` · `forwardHabit` | — | ui/pages/Dashboard#HabitLine | next_session_interference (research_informed_heuristic) | part8-habits.test.ts, part8-validation.test.ts |
| **optimality** Optimality score 0–100 | E · decision | `domain/optimality` · `optimality` | analysis#isOpen, analysis#shareDoneText, exerciseChoice#assessChoice, exerciseChoice#availableEquipment, exerciseChoice#exerciseSessionCounts, exerciseChoice#priorWorkouts, fatigue#significantMuscles, registry#MACHINE_KINDS | ui/components/NextWorkout#ItemRow, ui/pages/Train#Overview, ui/pages/Train#TrainSession | exercise_optimality (heuristic) | audit3-progression-sequence.test.ts, part9-optimality.test.ts, properties.test.ts, split-days.test.ts +1 |
| **rank** Ranking | E · formula | `domain/optimality` · `rankOptions` | — | ui/components/NextWorkout#ItemRow, ui/pages/Train#Overview, ui/pages/Train#TrainSession | exercise_optimality (heuristic) | audit3-progression-sequence.test.ts, part9-optimality.test.ts |
| **wcheck** Check the numbers | E · aggregation | `domain/workoutCheck` · `workoutCheck` | liveFlow#effortTapOf, perception#objectiveForSets, perception#reportedRir, perception#withoutAutoWarmups, preload#preloadFor, progression#progressionKey, quality#assessSet, quality#isCounted | ui/pages/WorkoutCheck#WorkoutCheckPage | no rule — app choice | workout-check.test.ts |
| **ui_analysis** useAnalysis() | F · ui | `ui/hooks` · `useAnalysis` | — | ui/components/DayPicker#DayPicker, ui/components/EquipmentPicker#EquipmentPicker, ui/components/NextWorkout#ItemRow, ui/components/NextWorkout#NextWorkoutCard, ui/components/SorenessAsk#useSoreness, ui/pages/Body#BodyPage, ui/pages/Dashboard#AdviceRow, ui/pages/Dashboard#DashboardPage | — | e2e |
| **ui_week** Week screen | F · ui | `ui/pages/Dashboard` · `DashboardPage` | analysis#weekGroups, dates#formatDate, effort#effortCoverage, planner#usualWorkoutSets, reports#assessDeload, reports#buildSnapshot, reports#pendingSnapshot | — | — | e2e |
| **ui_moved** Moved card | F · ui | `ui/pages/Dashboard` · `MovedCard` | dates#formatDate, sequence#activeMoves, sequence#moveNeedsSetup | — | — | e2e |
| **ui_habitline** Habit line | F · ui | `ui/pages/Dashboard` · `HabitLine` | sequence#forwardHabit | — | — | e2e |
| **ui_plan** Your next workout | F · ui | `ui/components/NextWorkout` · `NextWorkoutCard` | dates#formatDate, dates#localNowParts, planner#generateWorkout, planner#replacementOptions, planner#sizeReach, planner#workoutFromPlan, readiness#MODE_LABEL, readiness#readinessReport | ui/pages/Dashboard#DashboardPage | — | e2e |
| **ui_itemrow** Plan item | F · ui | `ui/components/NextWorkout` · `ItemRow` | exerciseChoice#choiceOutcomes, optimality#optimality, optimality#rankOptions, progression#stepLoad, progression#variationParts | — | — | e2e |
| **ui_train** Training mode | F · ui | `ui/pages/Train` · `TrainSession` | analysis#setsLeftTodayText, dates#localNowParts, exerciseChoice#choiceOutcomes, fatigue#muscleCreditText, liveFlow#exerciseProgress, liveFlow#restState, optimality#optimality, optimality#rankOptions | — | — | e2e |
| **ui_sets** Training mode | F · ui | `ui/pages/Train` · `ExerciseScreens` | barType#FREE_VERSION, barType#SMITH_VERSION, barType#barTypeOf, barType#barWeightFor, barType#smithAt, increments#barBreakdown, increments#loadStep, liveFlow#ANY_DOUBLE_TAP_MS | — | — | e2e |
| **ui_overview** Training overview | F · ui | `ui/pages/Train` · `Overview` | dates#formatDate, exerciseChoice#choiceOutcomes, liveFlow#REST_DEFAULT_SEC, liveFlow#exerciseProgress, liveFlow#mmss, optimality#optimality, optimality#rankOptions, planner#replacementOptions | — | — | e2e |
| **ui_picker** Exercise picker | F · ui | `ui/pages/Logger` · `ExercisePicker` | analysis#displaySets, analysis#setsLeftTodayText, dates#formatDate, exerciseChoice#assessChoice, exerciseChoice#choiceOutcomes, exerciseChoice#needsPrompt, fatigue#muscleCreditText, optimality#suggestNext | ui/pages/Train#TrainSession | — | e2e |
| **ui_check** History → Check the numbers | F · ui | `ui/pages/WorkoutCheck` · `WorkoutCheckPage` | dates#formatDate, workoutCheck#workoutCheck | — | — | e2e |
| **ui_strength** Strength screen | F · ui | `ui/pages/Strength` · `StrengthPage` | — | — | — | e2e |
| **ui_science** Science screen | F · ui | `ui/pages/Science` · `RuleList` | rules#RULES | — | — | e2e |
| **window** ONE recovery window | C · rule | `domain/recovery` · `windowHours` | — | domain/weekPlan#sessionWindowH | recovery_windows (heuristic) | audit-fixes.test.ts, audit3-volume-recovery.test.ts, failure.test.ts, owner-recs.test.ts +5 |
| **todayextra** Known today | C · formula | `domain/recovery` · `todayExtraH` | failure#isFailureSetForFatigue, quality#sideFactors, registry#resolveCoefficients | domain/sequence#checksFrom | recovery_windows (heuristic) | audit3-volume-recovery.test.ts |
| **sesswin** Window of a planned session | D · formula | `domain/weekPlan` · `sessionWindowH` | recovery#windowHours | domain/sequence#bestMoveDay, domain/sequence#checksFrom, domain/sequence#issuesIfDoneOn | recovery_windows (heuristic) | audit3-progression-sequence.test.ts, audit3-volume-recovery.test.ts, owner-recs.test.ts, second-analysis.test.ts |
| **shortrest** ONE short rest | B · rule | `domain/rest` · `isShortRest` | — | domain/outcomes#heldUp, domain/perception#objectiveForSets, domain/prescription#adaptRemaining, domain/prescription#prescribe, domain/progression#restInsight | rest_attribution (research_informed_heuristic) | audit3-progression-sequence.test.ts, second-analysis.test.ts |
| **donetoday** Done today | C · aggregation | `domain/sequence` · `doneToday` | volume#computeVolume | — | no rule — app choice | audit-fixes.test.ts, audit3-volume-recovery.test.ts, owner-recs.test.ts, pace.test.ts +2 |
| **weekchip** Week chip | D · decision | `domain/analysis` · `weekChip` | — | ui/pages/Dashboard#MuscleRow, ui/pages/Dashboard#statusChip, ui/pages/Muscles#MuscleCard | recovery_windows (heuristic) | audit3-volume-recovery.test.ts, second-analysis.test.ts |
| **applyoffer** Use → target adapted | E · formula | `domain/liveFlow` · `applyOffer` | — | ui/pages/Train#ExerciseScreens | presc_set_by_set (heuristic) | audit-gaps.test.ts, audit3-progression-sequence.test.ts, third-analysis.test.ts |
| **withpresc** Prescription per set | B · formula | `domain/liveFlow` · `withPrescribed` | — | — | no rule — app choice | **none — covered only through callers** |
| **loadstep** Smallest load step | C · rule | `domain/increments` · `loadStep` | — | domain/prescription#prescribe, domain/progression#buildProgression, ui/pages/Logger#ExerciseCard, ui/pages/Strength#SeriesDetail, ui/pages/Train#ExerciseScreens | no rule — app choice | audit3-progression-sequence.test.ts, equipment-memory.test.ts, failure.test.ts, part6-review.test.ts +1 |
| **outcomeat** Held up? vs median of | E · rule | `domain/outcomes` · `outcomeAt` | — | domain/exerciseChoice#choiceOutcomes, domain/sequence#keptOutcome | choice_learning (heuristic), next_session_interference (research_informed_heuristic) | audit3-progression-sequence.test.ts, owner-recs.test.ts |
| **softened** Softened: ≥ 2 of | E · rule | `domain/outcomes` · `softenedFrom` | — | domain/exerciseChoice#choiceOutcomes, domain/sequence#keptOutcome | choice_learning (heuristic) | audit3-progression-sequence.test.ts, owner-recs.test.ts |
| **openshare** Open today (RAW) | D · formula | `domain/analysis` · `openOfShare` | — | domain/exerciseChoice#assessChoice | todays_share (research_informed_heuristic) | audit3-volume-recovery.test.ts |
| **display** ONE display rounding | F · ui | `domain/analysis` · `displaySets` | — | domain/exerciseChoice#assessChoice, ui/pages/Dashboard#MuscleDetail, ui/pages/Dashboard#statusChip, ui/pages/Logger#ExercisePicker, ui/pages/Logger#LiveRemaining, ui/pages/Logger#MobileRemainingStrip | — | e2e |
| **targetp** Exercise target | E · formula | `domain/planner` · `targetFromPrescription` | prescription#PRESCRIPTION_ENGINE | ui/pages/Train#TrainSession | presc_set_count (heuristic), presc_rir_targets (research_informed_heuristic) | audit-gaps.test.ts, owner-recs.test.ts, owner-session-1127.test.ts |
| **prefill** Pre-filled weight & reps | E · formula | `domain/liveFlow` · `prefillNext` | — | ui/pages/Train#ExerciseScreens | log_after_set (heuristic) | audit-gaps.test.ts, owner-session-1127.test.ts, owner-style.test.ts, part6-flow.test.ts +2 |
| **wsource** Weight source | E · decision | `domain/liveFlow` · `weightSource` | — | ui/pages/Train#ExerciseScreens | log_after_set (heuristic) | audit-gaps.test.ts, audit3-progression-sequence.test.ts, second-analysis.test.ts |
| **adapt** Remaining sets re-check | E · rule | `domain/prescription` · `adaptRemaining` | feedback#benchmarkExclusion, feedback#hasPain, feedback#techniqueOf, progression#stepLoad, quality#countedSetCount, rest#isShortRest, rest#usualRestSec | domain/liveFlow#nextSetsOffer | presc_set_by_set (heuristic) | audit3-progression-sequence.test.ts, prescription.test.ts |
| **offer** Offer after a set | E · decision | `domain/liveFlow` · `nextSetsOffer` | prescription#adaptRemaining | ui/pages/Train#ExerciseScreens | presc_set_by_set (heuristic) | audit-gaps.test.ts, audit3-progression-sequence.test.ts, second-analysis.test.ts, third-analysis.test.ts |
| **prescrec** What was prescribed | B · formula | `domain/liveFlow` · `prescribedFor` | — | — | no rule — app choice | audit3-progression-sequence.test.ts |
| **heldup** Held up? (comparable) | E · rule | `domain/outcomes` · `heldUp` | rest#isShortRest | — | choice_learning (heuristic) | audit3-progression-sequence.test.ts |
| **suggest** What next? | E · decision | `domain/optimality` · `suggestNext` | analysis#isOpen, exerciseChoice#exerciseSessionCounts, exerciseChoice#priorWorkouts, fatigue#significantMuscles, splitDay#onDay | ui/pages/Logger#ExercisePicker, ui/pages/Train#TrainSession | exercise_optimality (heuristic) | properties.test.ts, split-days.test.ts, third-analysis.test.ts |
| **calcw** Working weight from a hard set | E · formula | `domain/liveFlow` · `workingWeightFromSets` | — | — | presc_set_by_set (heuristic) | third-analysis.test.ts |
| **anchor** Anchor set? | B · rule | `domain/liveFlow` · `anchorRir` | — | — | presc_set_by_set (heuristic) | third-analysis.test.ts |
| **ttext** Target line | E · formula | `domain/liveFlow` · `targetText` | — | ui/pages/Train#targetLine | no rule — app choice | third-analysis.test.ts |
| **barsplit** Bar + plates per side | C · formula | `domain/increments` · `barBreakdown` | — | ui/pages/Train#ExerciseScreens | no rule — app choice | owner-session-1127.test.ts, third-analysis.test.ts |
| **ui_rest** Training mode | F · ui | `ui/pages/Train` · `RestScreen` | liveFlow#REST_STEP_SEC, liveFlow#effortTapOf, liveFlow#mmss, liveFlow#restState, liveFlow#restTargetFor | — | — | e2e |
| **sessionend** Session end time | C · rule | `domain/dates` · `sessionEndVirtualMs` | — | domain/recovery#estimateRecovery, domain/ruleChecks#ruleChecks | recovery_windows (heuristic) | audit3-volume-recovery.test.ts, recovery-time.test.ts |
| **weighins** Weigh-ins | C · formula | `domain/bodyweight` · `weighIns` | — | — | no rule — app choice | audit-gaps.test.ts |
| **deload** Deload check | D · decision | `domain/reports` · `assessDeload` | history#mean | ui/pages/Dashboard#DashboardPage, ui/pages/Periodization#PeriodizationPage | no rule — app choice | audit-fixes.test.ts, reports.test.ts |
| **mapspread** Plausible range | D · formula | `domain/mappingUncertainty` · `mappingSpread` | volume#computeVolume | ui/pages/Dashboard#MuscleDetail | no rule — app choice | ux-limitations.test.ts |
| **rulechecks** Rules of thumb | E · formula | `domain/ruleChecks` · `ruleChecks` | dates#sessionEndVirtualMs, dates#workoutVirtualMs, recovery#baseWindowHours, registry#resolveCoefficients, volume#sessionMuscleEffective | ui/pages/Settings#RuleChecksCard | recovery_windows (heuristic), exercise_order (research_informed_heuristic) | ux-limitations.test.ts |
| **ui_muscledetail** Week → muscle detail | F · ui | `ui/pages/Dashboard` · `MuscleDetail` | analysis#displaySets, analysis#isOpen, analysis#todaySets, dates#formatDate, mappingUncertainty#mappingSpread, splitDay#onDay | — | — | e2e |
| **ui_rulecheck** Settings → rules of thumb | F · ui | `ui/pages/Settings` · `RuleChecksCard` | ruleChecks#ruleChecks | — | — | e2e |
| **ui_progress** Strength → progress table | F · ui | `ui/pages/Strength` · `ProgressTable` | baseline#strengthProgress | — | — | e2e |
<!-- /map:trace -->

### Decision paths without a direct test (covered only through their callers)

<!-- map:untested -->
- `domain/volumeResponse#volumeDecision` (volresp)
- `domain/targets#computeTargets` (targets)
- `domain/splitDay#trainingSplit` (split)
- `domain/pace#dueToday` (due)
- `domain/liveFlow#withPrescribed` (withpresc)
<!-- /map:untested -->

## 9. Worked examples (real values; the test that recomputes each is named)

**Example 1 — logging sets → weekly volume.** Monday: pec deck 4 × 40 kg × 12 at RIR 2, then incline dumbbell press
1 × 26 kg × 10 answered EASY (no RIR).
1. Pec deck: RIR 2 → credit 1.0 (`creditForRir`, rule `rir_credit_table`); coefficients chest 1, front delts 0.25
   (`resolveCoefficients`) → per set chest 1.0, front delts 0.25 → ×4 = chest 4.0, front delts 1.0.
2. Incline press: EASY → RIR range 3–4 (`estimatedRirRange`) → credit = average of the table over the range,
   (1.0 + 0.6) ÷ 2 = 0.8 (rule `feel_estimated_rir`); coefficients chest 1, front delts 0.5, triceps 0.5 → chest 0.8,
   front delts 0.4, triceps 0.4.
3. `computeVolume` → week so far: chest 4.8, front delts 1.4, triceps 0.4 effective sets → `analyze()` subtracts them
   from the weekly target and today's share → the Week screen's LEFT column. *(formula-map.test.ts, example 1)*

**Example 2 — choosing the next exercise.** Same Monday (usual week Mon pec deck + curls, Tue pull-ups + rows,
Thu legs + pec deck, 4 full weeks), 17:30, 4 pec-deck sets done.
1. Pull-ups, 2 sets: lats week open, no window open, lats window 24 h ends at Tuesday's session (inside the 6 h
   tolerance) → no forward finding; 4 sessions logged, bodyweight → **score 100, suitable**. *(formula-map.test.ts)*
2. Machine curls, 4 sets: biceps 4 effective → base window 36 h; Tuesday 17:00 is 24 h later → 12 h left ≥ 12 → a LIMIT
   on next-session performance (Tuesday's pull-ups use biceps 0.5, a high-priority compound) → **NOT TODAY**, no number,
   reason "May reduce Tuesday's pull-up — biceps still recovering." *(formula-map.test.ts: finding, hours, reason)*
3. Owner's case (Part 9 test): triceps week met → incline press loses 80 × 0.5 ÷ (1 + 0.5 + 0.5) = 20 points
   (secondary work on a met muscle), pec deck nothing → pec deck ranks first. *(formula-map.test.ts, example 2.3)*

**Example 3 — moving an exercise to another day.** The curls of example 2:
1. Recovery → interference: the limit above (`forwardChecks`).
2. Best day: `bestMoveDay` → Tuesday 2026-11-17, clean. *(formula-map.test.ts)*
3. Pairs: pec deck and curls are adjacent, but not related (no shared muscle ≥ 0.5, not both arm muscles) → the curls
   move alone (`movePartners` returns nothing). *(formula-map.test.ts)*
4. The move is stored (`Settings.plannedMoves`, `addMoves`); the Week screen shows it (`activeMoves` → Moved card).
5. On Tuesday the planner picks it up (`activeMoves` in `generateWorkout`) with its own set count (4) and orders it by
   the planner's own sort (priority muscle first, then fatigue HIGH → LOW): this week's Tuesday plan is pull-ups, then
   the curls (rows are not planned — the back's share is covered). This is the one order rule (audit C-2).
   *(formula-map.test.ts)*
6. During Tuesday's session `replanPending` re-prescribes it from what was done, and the chooser scores it in Tuesday's
   context (scored, not NOT TODAY). *(part9-optimality.test.ts R4)*

## 10. First analysis (2026-11-24) — all confirmed items resolved

Confirmed = checked in the code (file:line) and, where a number is involved, run. Risks = plausible, not proven; to
investigate. Nothing was changed: each item needs the owner's decision.

### Confirmed problems

| # | Kind | Finding | Where | Suggested action |
|---|---|---|---|---|
| C-1 | unused formula · stale doc | `adaptRemaining` (set-by-set re-check of the remaining sets of the CURRENT exercise) is never called by the app; CLAUDE.md §H says it runs after each set. Only exercises not yet started are re-prescribed (`replanPending`). | `src/domain/prescription.ts:637`; CLAUDE.md §H | wire it into the training mode, or correct CLAUDE.md |
| C-2 | duplicate logic · unused | `placeInSession` (where a moved exercise goes inside the new day) is tested but never called; the planner orders moved items with its own sort. Two order rules exist for the same question (CLAUDE.md §N's text matches the planner; its parenthetical describes the unused function). | `src/domain/sequence.ts:394`; `src/domain/planner.ts:450` | use one rule (call `placeInSession` from the planner or delete it) |
| C-3 | inconsistent thresholds | Two "learning from overrides" rules judge "held up" differently: Part 5 `choiceOutcomes` compares with the single previous session (`* 0.97` hard-coded, no RIR / rest / context check, the current session need not be representative, reps-based indices compared raw instead of on the Epley scale); Part 8 `keptOutcome` uses the median of ≤ 3 comparable sessions with those checks (`KEPT_NOT_LOWER`). Rule `choice_learning` says "not lower" while the code allows −3 %. The Part 8 validation fix was not applied to Part 5. | `src/domain/exerciseChoice.ts:245`; `src/domain/sequence.ts:241` | share one comparable-outcome routine |
| C-4 | logic outside the rule registry | Numbers that decide but are not in `rules.ts`: usual pairs (≥ 70 % adjacent, ≥ 3 sessions, last 6), planner muscle weights (priority ×1.3, maintain ×0.6), "recovery uncertain" within 18 h of an assumed session time. | `sequence.ts:303–306`; `planner.ts:298`; `exerciseChoice.ts` (`hoursLeft <= 18`) | add them to the rules they belong to (`next_session_interference`, `planner_session_allocation`, `choice_status`) |
| C-5 | duplicate definitions | `MACHINE_KINDS` is defined 6 times (same contents today); `median` at least 9 times with three behaviours on an empty list: 0 (`history.ts:35`), null (`prescription.ts:150`, `progression.ts:414`, `ruleChecks.ts:44`, `planner.ts:93`), NaN (`baseline.ts:30`, `preload.ts:117`, `progression.ts:294`, `sequence.ts:56`); whether every caller guards an empty list was not checked. | `exerciseChoice.ts:109`, `optimality.ts:88`, `planner.ts:60`, `readiness.ts:50`, `sequence.ts:152`, `ui/pages/Logger.tsx:38` | one shared helper each |
| C-6 | module cycles | `quality → perception → failure → quality` (one cycle of three modules) and `increments ↔ progression` (works today through hoisting; fragile). | code graph | move the shared piece into a leaf module |
| C-7 | unused exports | `planAdherence` (tested, no screen), `normalizeWeight` (tested only); `todayIn`, `inRange`, `isCleanMuscularFailure`, `isWrongWeight`, `round1` (quality.ts), `daysBetween` (neither used nor tested). | code graph (no consumer) | remove or use |
| C-8 | unused writer · stale doc | `toSetPrescription` is never called by the app, so a set's `prescribed` field is written only by the importer; CLAUDE.md §H says it is "written by the app". The `.prescribed` branches in `untouchedPlanned`, `planAdherence` and `adaptRemaining` never see app-created data. | `prescription.ts` (`toSetPrescription`), `importer.ts:517`, CLAUDE.md §H | wire it when a set is logged, or correct CLAUDE.md |
| C-9 | duplicate calculation | Today's done volume is recomputed separately by `prescribe`, `replanPending` and the forward checks (`doneToday`), next to `analyze()`'s own `doneToday`. Same formula today; a future change in one place would split them. | `prescription.ts:415`, `planner.ts` (`replanPending`), `sequence.ts` (`doneToday`) | pass one "done today" value |

### Resolution (owner 2026-11-24: "fix the gaps, but double check if the code is wrong or the map")

Each item was checked against git history and the docs first; tests in `tests/audit-gaps.test.ts` were written before
the fixes and failed.

| # | Who was wrong | What was done |
|---|---|---|
| C-1 | **the code** — the Part 6 training-mode rewrite (commit 3344046) dropped the set-by-set check that CLAUDE.md §H describes | restored: after each set `nextSetsOffer` (on `adaptRemaining`) offers a change of the remaining sets on the rest screen — Use / Keep the plan, never applied silently, Undo; the target is marked `adapted` |
| C-2 | **the code** — two order rules; the planner's is the one the app runs and the owner's tests describe | `placeInSession` removed; the owner's Part 8 order tests now drive the planner itself (curls after pull-ups; first only for a priority muscle) |
| C-3 | **the code** — Part 5 learning skipped the comparability checks Part 8 got | one shared check (`outcomes.ts` `heldUp`) for both; rule `choice_learning` now states 97 % and the skips |
| C-4 | **the registry** (doc) — the code is as intended | the numbers are now in `next_session_interference`, `planner_session_allocation`, `choice_status` |
| C-5 | **the code** (duplication) | one `MACHINE_KINDS` (registry.ts). `median`: kept as is — the copies differ on purpose on an empty list (0 / null / NaN) and unifying would change callers; not checked caller by caller |
| C-6 | **the code** | cycles removed: `isCounted` / `sideFactors` moved to the leaf module `sets.ts`, `defaultIncrement` to `increments.ts` (both still re-exported); the code graph has no module cycle now |
| C-7 | **the code** | removed `todayIn`, `inRange`, `isCleanMuscularFailure`, `isWrongWeight`, `round1` (quality), `daysBetween`; kept `planAdherence`, `normalizeWeight` (tested; may get a screen) |
| C-8 | **the code** — same commit dropped writing `prescribed` | restored: every logged set stores what was prescribed for it (from the target, with its RIR target); an older target without RIR writes nothing rather than an invented value |
| C-9 | neither yet — same formula in three places | kept; noted as a risk for the next formula change |

Also new (owner 2026-11-24): the training mode shows where the pre-filled weight came from — a brain "Smart weight" (the
analysis set it: changed, confirmed or adjusted after a set; with "+2.5 kg vs last time" / "same as last time") or
"Copied from last time — not analysed" (`weightSource`).

### Risks to investigate

| # | Kind | Risk | Where |
|---|---|---|---|
| R-1 | contradictory result | An open primary window with a fully assumed session time and ≤ 18 h left is "recovery uncertain" (−10), so the Part 9 score can show 90 "very good fit" while a window may be open (review 2026-11-24). | `exerciseChoice.ts` (RECOVERY_UNCERTAIN), `optimality.ts` |
| R-2 | defaults forced by missing inputs | Unknown rest counts as normal (next-set rule); unknown effort = 0.75; unknown end time = start + duration or 18:00; unknown set count for a move = 3 (`usualSetCount`). Each is documented, but a sparse history leans on them. | `perception.ts`, `quality.ts`, `dates.ts`, `sequence.ts:139` |
| R-3 | misinterpreted values | The individual target ("your level") can drift down when many sets are untapped (0.75) or carried over (Part 7 note). | `volumeResponse.ts`, `targets.ts` |
| R-4 | duplicate calculation / cost | The picker badge runs `assessChoice` for up to 40 rows per render; Part 9 scores call `forwardChecks` per row (each recomputes the upcoming sessions). Fast on 26 weeks (8 options ≈ 7 ms), unmeasured on years of data. | `Logger.tsx` (ExercisePicker), `optimality.ts` |
| R-5 | UI using other values | A partly done exercise in the Next exercise chooser counts its own sets as "this session" synergist load, so continuing it can cost itself 5–15 points. | `exerciseChoice.ts` (`this_session`) |
| R-6 | untested decision paths | No test drives `planAdherence` from a screen (it has none); `ruleChecks` verdicts are tested only on synthetic histories; the forward checks are not exercised in the six-month simulation. | — |

### Nodes without downstream consumers in the app

After the fixes: `planAdherence` and `toSetPrescription` (tested, no screen; the training mode writes the per-set record
with `prescribedFor`). Every node of the map reaches a screen in the code; not every such path is drawn in a view.

## 11. Second analysis (2026-11-24, after the fixes)

A fresh, independent pass over the regenerated map and the code (it did not trust the first pass). Every item was
checked against the code; tests were written first (`tests/second-analysis.test.ts`) and failed before the fixes.

### First-pass fixes re-checked

C-1, C-2, C-6, C-7, C-8 hold. C-3 and C-5 held only partly (fixed below). C-4 held for the numbers it named; more were
missing (B-5). C-9 had become a real difference (B-7).

### Findings and what was done

| # | Finding | Code or doc? | Resolution |
|---|---|---|---|
| B-1 | The Week chip showed RECOVERING from today's own sets and inside the 6 h tolerance while the plan and the chooser said sets are left today | code | the chip follows `todayBlocked` only (`analysis.weekChip`) |
| B-2 | The next-session checks and the week fit used a shorter window than the recovery screen (no + 12 h for failure / new exercise / sleep / soreness): "fine for Tuesday" on Monday, "blocked" on Tuesday | formula choice → **owner: one window everywhere** | `recovery.windowHours` is the one formula; the forward checks and the fit add what is known today (`todayExtraH`, `conditionsExtraH`); later days use the base |
| B-3 | The after-set "add load" offer was unreachable with taps (EASY ≠ "too easy") | formula choice → **owner: offer it** | EASY with reps at the top, clean technique → one step up for today's remaining sets (an offer); between sessions unchanged |
| B-4 | "Usual rest" had 5 definitions (60 s floor, today's median, history median, session averages, ± 30 %) | formula choice → **owner: one definition, usual never below 2:30** | `rest.ts`: short = < 70 % of the usual (today's median of ≥ 3, else history), usual ≥ 150 s → under 1:45; used by perception, the offer, the rest insight, the prescription's drop estimate and the outcome check |
| B-5 | Deciding numbers missing from `rules.ts` (individual volume, planner sizes, choice thresholds) | doc | added to `volume_individual`, `planner_session_allocation`, `choice_status`; `recovery_windows` and `rest_attribution` restated |
| B-7 | The forward checks saw only the live workout — a second session the same day was invisible | code | `doneToday` counts every session of the day |
| B-8 | "Copied from last time" also for this session's previous set (even with no last time) | code | its own state: "Same as your previous set" |
| B-9 / C-5 | The machine-kind list was still written inline 5 times | code | all use `MACHINE_KINDS` |
| B-12 | Removing / re-tagging a set left the other sets' prescriptions on the old set numbers | code | `editSet` re-numbers them (the prescribed load is kept) |
| B-13 | Stale CLAUDE.md (pre-fill order, order of a moved exercise, the offer and the weight mark missing) and FORMULA_AUDIT sections on removed functions | doc | CLAUDE.md §D, §G, §L, §N updated; FORMULA_AUDIT note |
| step | The offer used the session's ruler step (could be + 5 kg) | code | the equipment's smallest step (`loadStep`), as everywhere else |
| map | Week chip, the one window, the Use loop, the stored prescription feeding the re-check, the shared short-rest rule and today's volume were not drawn; the field check counted words inside strings | map | drawn (94 nodes, 195 edges); string literals are ignored by the check |

### Still open (risks, not fixed)

- **Two learning baselines** — Part 5 compares an overridden session with the single previous one, Part 8 with the
  median of ≤ 3 sessions not themselves after a kept conflict (the comparability check itself is shared). Kept: the
  owner's Part 5 test needs every override compared; unify only with the owner's OK.
- **"Left today" has two roundings** (screens round to halves and hide < 0.5; the planner uses the raw share minus done);
  the planner's "under half a set → none" hides most of the difference.
- **One-set plan items** can survive the final allocation (`allocateSets` allows 1, the selection asks for ≥ 2) — traced,
  not run.
- **The data-edge check is text-level** (a field name read with `.field` and a common caller within 3 references): each
  data edge's meaning was verified by hand; the check alone cannot prove a flow.
- The first analysis' R-1, R-3, R-4, R-5 still stand.

## 12. Owner's recommendations (2026-11-24) — critical review and what was done

Tests first: `tests/owner-recs.test.ts` (the owner's lists plus own cases; 9 failed before the changes, 13 already held).

| Recommendation | Critical review | Done |
|---|---|---|
| Keep the two "did it hold up?" rules different unless they measure the same thing | They do measure the same thing: Part 5 is not "immediate progression" — it asks whether the session done AGAINST a recovery warning held up; Part 8 asks the same of the next session after a kept warning. Comparing with the previous session only let one unusual day decide: e.g. 45 → 40 → 40 → 45 kg overrides softened the warning, because the second drop was compared with the first. | One baseline (`outcomes.outcomeAt`): median of the last ≤ 3 earlier comparable sessions not themselves under a warning, ≥ 2 needed; each rule still judges its own session; softening via `softenedFrom` (≥ 2 of the last 3). Part 5 now needs 2 clean sessions before learning (its old test fixture had one — updated). |
| Raw values in calculations, one display rounding | Agreed. "Under half a set is nothing to do" is not a rounding but a decision (the planner never plans < 0.5 sets) — kept as a named threshold on the raw value. Decisions that compared the ROUNDED value (≥ 2 / ≥ 1 open sets in the choice assistant) now use the raw one. | `todayOpen` (raw) next to `todayLeft` (display); `displaySets` everywhere sets left are shown (Week, picker, training mode, workout editor), "≈" when rounded. |
| Allow one-set exercises | Agreed; the allocation already produced them and zero / negative sets were already dropped. | No code change needed; tests cover display, no duplication, weekly volume, progression on one set, moves, pairs and never ≤ 0 sets. |
| Verify the shared recovery window | — | Tested: failure sets get full credit and only lengthen the window; one formula with the same additions everywhere; two sessions on the same day count for the week and the next-session checks; the workout in progress never makes the Week screen show RECOVERING. |

Found on the way: the test helper for picking an exercise did not answer a next-session warning; with the shared window
a NEW exercise (+ 12 h) can now raise one — expected behaviour, the helper answers "Keep today".

## 13. Third analysis (2026-11-25) — full audit and the owner's own session

Three independent passes re-derived the formulas by hand and ran the real code on the cases
(`tests/audit3-volume-recovery.test.ts`, `tests/audit3-progression-sequence.test.ts`), a fourth walked this map edge by
edge, and the owner's own three workouts were replayed through the engine (in the chat only; `tests/third-analysis.test.ts`
uses synthetic numbers of the same shape). Nothing of the earlier analyses was taken on trust.

### Verified: documented rule = code = hand result

Set credit (RIR table incl. fractions, the four answers, failure, the stacked multipliers, ramp / back-off / next-set
rules, automatic warm-ups, bodyweight / assisted / per-side loads) · coefficients, bench-angle boundaries, side pairing ·
reference targets, experience, priorities, deload · today's share, the Monday boundary, the fit incl. the inclusive
tolerance · the window table with every addition (max 156 h), all five end-time fallbacks, the latest-ending window ·
Epley index (both bases, body + belt), every trend boundary, double progression, baseline, pre-load · `rest.ts`,
`heldUp`, `outcomeAt`, `softenedFrom` and both callers · usual days, moves, pairs · the optimality score (caps before
deductions, never below 5, groups, ties). No module cycle (100 files, 511 value imports).

### Findings and what was done

| # | Finding | Class | Resolution |
|---|---|---|---|
| T-1 | The week fit's fallback to a smaller share (and the extra-session search) ignored today's extra hours: "do 3 today so tomorrow fits" although tomorrow is inside the window | code | `weekPlan.fitToday` / `suggestExtraSession` pass `todayExtraH` |
| T-2 | The 6 h tolerance was compared on whole hours in the analysis and the chooser, on exact hours elsewhere (6.42 h left released the muscle) | code | `RecoveryEstimate.hoursLeftExact` for every decision; the rounded value is display only; the recovery screen no longer recomputes it |
| T-3 | The week's remainder at day start was rounded to halves before the share (0.25 left showed 0.5 open) | code | raw; under half a set = nothing to do |
| T-4 | Two kept days before one session of the affected exercise counted as two observations (2 results → "learned") | code | one session = one observation |
| T-5 | An open window before a session that trains the muscle directly was reported as interference (which habits may soften) | code vs doc | the recovery limit is checked first |
| T-6 | Use after n sets rewrote the rep range of sets already done when the rep list was short | code | padded first |
| T-7 | `keptOutcome` repeated the softening test instead of `softenedFrom` | code | shared |
| T-8 | The priority step gave a small muscle + 2 (the evidence step gives + 1) | code | one size rule |
| T-9 | The plan card's "Move to" counted the moved exercise as done today | code | its own sets are excluded |
| T-10 | A target with no last time was marked "same as last time" | code | marked as set by the analysis |
| T-11 | Docs: "rest ≥ 60 s" (the one short-rest rule applies: from 1:45), "an answer is never worse than none" (true for the four taps), "EASY / GOOD / HARD = stopped before failure" (the HARD tap stays unknown), usual days "8 weeks" (4), one-session increase "at least two sets" (every set, ≥ 2), the dip guard (needs ≥ 4 sessions) | doc | CLAUDE.md and `rules.ts` corrected |
| T-12 | Map: session-end priority, the stopped-before-failure label, the credit table node; wellness, deload blocks, the significance threshold and the stored learning records were not drawn | map | corrected / drawn (105 nodes, 216 edges) |

### The owner's session (Monday chest / legs / arms, Wednesday back)

| Observation | Cause found | Change |
|---|---|---|
| Incline press on top although the back was never trained | "Best now" listed only exercises done before; a new exercise is capped at 70, a once-done one at 85 | **owner: most-needed muscle first** — `suggestNext` groups by muscle (most sets open today first), new exercises included |
| "Everything planned is done" after the first self-added exercise | the chooser assumed a plan | it now suggests what the week still needs (one tap adds it) |
| "A very low weight of 4 kg" on new exercises | the target line "4 × 10–15" has no weight for a new exercise; the 4 is the SET count | "4 sets × 10–15 reps · find your weight" (`targetText`) |
| 30 kg × 11 EASY → "try 32.5" | one step after an EASY answer; barbell step 2.5 kg | **owner: only real analysis** — no offer from an answer alone; a working weight is calculated from a set that was really hard (`workingWeightFromSets`); barbells move in 5 kg steps, remembered per gym |
| "Cannot count the weight of the barbell" | only the total was shown | "= bar 20 kg + 5 kg per side" once the bar's weight is known (never assumed) |
| Front delts not in recovery after incline press | 4 × 0.5 = 2 effective sets minus a technique-broken set = 1.85, under the 2-set threshold of a "significant session" | explained; threshold unchanged (Settings) |
| Pull-ups "count only lats" | the picker named only muscles ≥ 0.75 | every credited muscle with its share |
| "Rear delts: DONE", "Triceps: DONE" | Russian «ГОТОВО» for READY reads as "done" | «МОЖНО НАГРУЖАТЬ» |
| "Keep triceps after chest" late in the session | the order tip ignored the position | only in the first half |
| One more set after Finish needed a new workout | no way back after the summary closed | History → **Continue this workout** (today's training-mode workout) |

### Open questions for the owner (formula choices — not changed)

- One bad day among exactly 3 sessions is still read as a decline (extending the guard would hide a steady decline).
- Less assistance at the same reps reads as a plateau (the "higher load is progress" rule excludes assisted loads).
- The 2:30 floor makes every rest under 1:45 "short", so exercises always rested shorter never feed the learning rules.
- The week fit prefers MORE today over an even split when both finish the week (8 left → 8 today although 3 + 5 fits).
- A set short after a short rest still counts toward "two sets under the range" when the LAST set's rest was normal.
- A separate session earlier the same day never holds a muscle in the evening (only earlier dates do).
- `bestMoveDay` sizes the window on the new day from the moved exercise alone and uses the base window.

### Independent review of the third-analysis changes (fixed, `tests/third-analysis.test.ts`)

A gym's barbell step is a STEP, never a grid from zero (source `gym_barbell`: an EZ bar at 22.5 kg stays 22.5) · the
calculated working weight lands on a machine's own plates (`minKg + k × step`), counts a left + right pair as one set,
is not offered again once declined, uses the step the owner uses, and is neither calculated nor promised for assisted /
added-to-body-weight loads · a suggestion tapped in the chooser goes through the picker's checks (choice card, forward
checks, learning records) · one wording and rounding for "sets left today" · "Continue this workout" is not offered
while another workout is open.

### What the engine will know, and when (projection of the owner's routine, two sessions a week)

| When | What becomes available | Needs |
|---|---|---|
| week 3 | a trend per exercise | 3 comparable sessions |
| week 4 | usual days (Mon / Wed), the planner's PROVISIONAL mode | ≥ 3 weeks; ≥ 8 well-documented workouts; **≥ 80 % of machine exercises linked to a machine** |
| day 31 | Learning Mode ends: targets become the owner's own level | 30 days, ≥ 6 sessions, ≥ 3 complete weeks |
| week 5 | the planner's FULL mode | ≥ 10 workouts over ≥ 28 days |
| ≥ 2 sessions at the top of the range | a load increase | **all sets at ONE working weight** reach the top twice in a row |

**Resolved the same day (owner: "fix as recommended"; `tests/owner-style.test.ts` projects nine weeks of this style):** a machine exercise without a named machine is that gym's machine (FULL mode in week 5) · a ramp is judged on its top set(s) (increases appear once the top set reaches the top of the range twice) · a target never starts below the lower end of its reference range (chest 6 instead of 3–5.5; untrained muscles are not forgotten) · one optional "anything still sore?" question before training (+12 / +24 h). Still the owner's call: whether targets should then climb toward the preferred 10–12 on their own — today they rise only on evidence.

What the projection showed before these fixes:
machine exercises logged without a machine keep the planner in LEARNING for good (20 % of 80 %); a different weight on
every set leaves one set at the top weight, so "all sets at the working load reach the top" can never be met and the
advice stays "keep"; after day 30 the weekly targets drop from the reference (10–12) to what was actually done
(4–7 sets with two sessions a week), and the rule "never raised just to reach a generic number" then holds them there.

### Owner's decisions after the projection (2026-11-25, evening)

- **Targets are static**: `computeTargets` returns the reference of each muscle (experience, priority, deload and a manual
  target still apply); `volumeDecision` is an observation in the rationale and no longer feeds the number. This replaces
  the "floor at the lower end" fix of the same day.
- **The analysed weight leads the pre-fill** (`prefillNext`): the target's weight for every set while the plan is
  followed; last time's ramp is no longer repeated from its lightest set.
- **Soreness for every muscle** (`SorenessAsk` on the body map → today's daily log → `estimateRecovery`): "sore" holds a
  muscle for at least 12 h from now, also without a recorded session.
- **Smith machine vs free barbell**: linked from the training screen as its own equipment → its own history.
- **Weight ruler**: user scrolls are recognised by position, not by touch state.
- **Exercise mappings re-checked** (all 84 against `exerciseAudit.ts`: every coefficient set matches its audit entry, no
  prime mover is missing; pull-ups credit biceps 0.5). Open for the owner: eight sibling inconsistencies the audit
  texts themselves do not justify (traps 0 on dumbbell / machine shoulder press and dumbbell row vs 0.25 on their
  siblings; machine dip front delts 0.25 vs dips 0.5; hack squat glutes 0.5 vs 0.75; pendulum squat adductors 0.25 vs
  0.5; hammer curl biceps 0.75 and reverse curl 0.5; straight-arm pulldown upper back 0; face pull traps 0.25 vs the
  rear-delt flys 0) and a steep incline press (> 45° up to 90°) credited differently from a shoulder press.

### The seven open questions — answered (2026-11-25, night)

| Question | Decision | Code |
|---|---|---|
| One bad day among exactly 3 sessions | "stable — wait for a fourth" when the first two are level (2 %) and only the last is ≥ 5 % lower; a steady fall stays a decline | `progression.classifyTrend`, `THREE_FLAT` |
| Less assistance at the same reps | kept as it is (the owner's choice) | — |
| Week fit: more today or spread | the share closest to the even one that finishes the week (3 + 5, not 8); at the same distance the larger share first, as since Part 7 | `weekPlan.fitToday` |
| A session earlier the same day | holds a muscle when it was FINISHED ≥ 3 h ago; the workout in progress, or one finished minutes ago, never does | `recovery.estimateRecovery`, `SEPARATE_SESSION_GAP_H` |
| A short set after a short rest | never one of the "two sets under the range" | `prescription.adaptRemaining` |
| The 2:30 floor of the usual rest | removed: the owner's real usual rest; 2:30 only while nothing was measured | `rest.ts` |
| Move day | judged with that day's usual work for the same muscle | `sequence.loadOnDay` |

Critical check of the answers (asked by the owner): the same-day rule as answered would have let a workout finished four
minutes ago block its own muscles in a new workout while "Continue this workout" would not — hence the 3 h; "spread"
with a strict "less today first" would have changed the Part 7 case 5 + 7 into 3 + 7 + 2 — hence "closest to even";
and "the analysed weight first" needed an exception for warming up below the plan (a strictly ascending ramp keeps the
plan in the field, a lighter weight repeated is a decision).

## 15. The sliding week (owner 2026-12-30)

| Was | Now | Why |
|---|---|---|
| Counters restart on Monday 00:00 | "done" = the last 7 days, today included | Sunday's sets no longer vanish on Monday |
| Today = what is left ÷ sessions likely left, fitted to the usual days (`fitToday`) | Today = the daily pace (`pace.ts`): target ÷ 7 a day, every set spends 1, owes ≤ 1 session, ≤ 2.5 ahead | works for any rhythm; no guess about remaining sessions |
| Extra short session suggested when the week cannot be finished | removed | there is no week to finish |
| Forward recovery check: "the calendar week is not met" | "will at least half a session be due on that day?" (`needsWorkOn`) | the same question in a sliding window |

Simulated for target 9 (one session = 5): Mon + Thu 9.0 a week, Mon / Wed / Fri 9.2, every 2nd day 9.3, every 3rd 9.3, every
4th 8.9, irregular 2–5 day gaps 8.7, Mon + Wed 8.0, once a week 5.0 (at most one session is owed). The plain rule "target − last
7 days" gives 7.8 / 7.0 / 8.0 for every 2nd / 3rd / 4th day. Never more than 2.5 above the target through today's share.
Weekly reports, snapshots, the owner's level and the learning phase stay on Monday-to-Sunday weeks.

## 16. Planner: size, lagging muscles, own warnings (owner 2026-12-30)

The planner's own plans performed for 8 simulated weeks (13 familiar exercises, every set RIR 2, weeks 3–8 counted). "Covered" =
average share of the target over the 11 directly trained muscles. "Warnings" = planned exercises the app itself would advise to move.

| Workouts × sets | Covered before → now | Lats (of 9) | Glutes (of 9) | Warnings before → now |
|---|---|---|---|---|
| 2 × 20 | 59 → 59 % | 5.3 → 5.3 | 3.8 → 3.8 | 0 → 0 |
| 2 × 30 | 82 → 82 % | 6.8 → 7.4 | 6.1 → 6.9 | 0 → 0 |
| 3 × 20 | 79 → 81 % | 6.8 → 7.4 | 6.3 → 7.2 | 0 → 0 |
| 3 × 25 | 90 → 93 % | 6.9 → 8.0 | 6.3 → 7.7 | 0 → 0 |
| 4 × 15 | 82 → 80 % | 6.8 → 6.9 | 6.1 → 6.9 | 9 of 96 → 3 of 97 |
| 4 × 20 | 92 → 95 % | 6.8 → 8.2 | 7.0 → 7.6 | 14 of 120 → 2 of 127 |

The lever is the number of sets a week, not the choice of exercises: 2 × 20 → 2 × 30 adds 23 points, the new choice 0–3.
The remaining warnings come from exercises added later in the same plan that load a muscle indirectly. A first gap of 10 % cost
small workouts 2–5 points (compound lifts were replaced where every set counts), hence 20 %.

## 17. Split and push-pull training (owner 2026-12-31)

Seven routines simulated for 26 weeks (synthetic, complete logging, strength growing 0.6 % a week). "On the day" = share of the
planned sets that belong to that day's own routine when the owner keeps to it.

| Routine | On the day before → now | Chest / quads a week with the app's set counts before → now (of 9) |
|---|---|---|
| Push-pull-legs, 3 days | 78 → 100 % | 5.0 / 5.0 → 9.0 / 9.0 |
| Push-pull-legs, 6 days | 40 → 100 % | 9.0 / 9.0 → 9.0 / 9.0 |
| Push-pull-legs, 3 on 1 off | 43 → 100 % | not measured |
| Push-pull, 4 days | 63 → 100 % | 9.0 / 9.0 → 9.0 / 9.0 |
| Push-pull, 3 days alternating | 78 → 100 % | 7.5 / 7.5 → 8.5 / 8.5 |
| Upper-lower, 4 days | 65 → 100 % | 9.0 / 9.0 → 9.0 / 9.0 |
| One muscle a day, 5 days | 48 → 100 % | 5.0 / 5.0 → 9.0 / 9.0 |

Plateau / progress shown for one exercise (8 simulated owners, 3 % day-to-day noise):

| | Truly flat: plateau shown before → now | Truly +0.6 % a week: progress shown before → now | … plateau shown (wrong) before → now |
|---|---|---|---|
| Once a week | 94 → 90 % | 4 → 79 % | 41 → 1 % |
| Twice a week | 0 → 94 % | 0 → 88 % | 0 → 3 % |
| Three times a week | 0 → 96 % | 0 → 91 % | 0 → 2 % |

Limits: +0.3 % a week cannot be told from no growth (plateau shown about 30 % of the time). A plan never exceeds the workout size: one
leg day a week of 15–18 sets gives quads and hamstrings about 5 of 9. An owner who does more than the target gets short plans.
