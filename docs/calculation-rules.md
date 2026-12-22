# Current calculator: calculation rules and code structure

This is a reference for the **implemented application**, not an official Kill Team rulebook or a proposal. Update it when calculation behavior or rule availability changes. Live source and regression tests resolve discrepancies with older documents.

The dashboard's calculator and the standalone calculator use the same Rust engine. Browser preview uses that core compiled to WASM. The legacy TypeScript engine is not a production fallback, but remains for regression and saved-result compatibility. There is no independent engine oracle: native and WASM paths share the Rust implementation, and fixture/regression checks do not provide an independent implementation comparison.

## 1. Calculation rules

### Scope and inputs

- **Shoot:** ordered attacks against one target, with shared target health. Each attack supplies attack dice, weapon skill (success threshold), normal/critical damage, rerolls, and weapon rules. Target settings supply defence dice, save threshold, retained saves, rerolls, reduction, and protection.
- **Fight:** ordered fights between a fighter and retaliator, carrying both health values forward. Each side has its own attack dice, skill, damage, rerolls, and rules. Strategies are shared across the sequence.
- **Fight input swap:** either profile-row Swap button exchanges the complete Fighter/Retaliator setup across every Fight section, including disabled sections, shared health/strategies, rules/rerolls, and profile origins. This is one atomic input edit, not an engine rule change. Section IDs, enabled states, use counts, order and Shoot inputs remain unchanged; pressing Swap twice restores the setup. Persisted role-specific Kill Priority/Damage Priority strategies are mapped to their counterpart role without dropping the unsupported selection.
- The current validated UI model permits up to five Shoot rows or three Fight rows, and one to ten uses per row. Disabled rows do not execute. At least one row must remain enabled. Uses are expanded in row order before calculating.
- The application fixes shooting Defence to three dice when loading/validating target profiles. Piercing can reduce the dice actually rolled. The Rust input API supports broader counts than the UI; engine acceptance alone does not mean a setting is exposed by the application.
- Probability distributions are calculated by enumerating and combining dice/combat states, not by random Monte Carlo simulation. The Rust engine accumulates probabilities as `f64`, so numerical comparisons allow floating-point tolerance.

### Dice classification and rerolls

A d6 face at or above the critical threshold is a critical success; otherwise a face at or above skill/save is a normal success; the rest fail. Critical threshold defaults to 6. Lethal takes precedence even when its threshold is lower than the skill threshold.

| Setting | Current behavior |
| --- | --- |
| Reroll ×N | Reroll up to N failed dice. Counts combine with Balanced and Ceaseless unless overridden below. |
| Balanced | Adds one failed-die reroll. |
| Ceaseless | Rerolls the largest group of original failed dice showing the same face. Other counted rerolls can cover additional failures. |
| Relentless | Rerolls all original failures, superseding the counted failure-reroll selections. |
| Crit Fish Relentless | Rerolls every rolled non-critical die, including normal successes. Takes precedence over all other reroll selections. |
| Lethal threshold | Sets the critical threshold. The UI presents one `Lethal [N+]` numeric control with 3+, 4+, 5+, and 6+; 6+ is the existing default critical threshold and is represented by no selected Lethal rule. Saved `lethal3`, `lethal4`, and `lethal5` ids continue to load as their matching control value and map to the same engine threshold. If older input contains several ids, the adapter uses the lowest threshold. |

The Lethal control is presentation-only: selecting 3+, 4+, or 5+ stores the corresponding existing `lethal3`, `lethal4`, or `lethal5` id; explicitly selecting 6+ removes those ids from that profile. Loading a saved profile only derives the displayed control value and does not rewrite its stored rules. This applies to Shoot attacker and Fight profiles; there is no new domain rule or calculation behavior.

These reroll controls are used for attack dice and shooting saves. Each rolled die is rerolled at most once. Automatic retained successes are not rerolled. Rerolls use the same success/critical thresholds as the initial roll.

### Shared post-roll weapon rules (Shoot and both Fight profiles)

After rerolls, apply these once in this order:

1. **Guidance:** inspect the pool immediately after rerolls. If any failures remain, convert one to a normal success; otherwise, if a normal success exists, convert one to a critical. This check runs before the other post-roll rules below, so those rules do not change which Guidance branch is selected. Obscured still allows Guidance to convert a failure to a normal success, but prevents it from creating a critical.
2. **Punishing:** if a critical and a failure exist, convert one failure to a normal success.
3. **Purity Seals:** if at least two failures remain, discard one failure and convert another to a normal success. The discarded die is removed, not left as a failure.
4. **Rending:** if a critical and a normal exist, convert one normal to a critical.
5. **Severe:** if no critical exists and at least one normal exists, convert one normal to a critical.

Severe works identically in Shoot and Fight. Its new critical does **not** activate Punishing or Rending retroactively. Purity Seals can supply the normal success Severe converts. These weapon conversions are not valid on shooting saves.

Example: one normal plus one failure, with Severe and Punishing but no critical, becomes one critical plus one failure. Punishing does not create a second success.

### Shooting-specific settings and resolution

| Setting | Current behavior |
| --- | --- |
| Accurate / Critical Accurate | Retain the configured number of normal/critical attack successes and roll fewer dice. Retained criticals take priority if engine input supplies both kinds. Counts are capped by available dice. Post-roll conversions can still affect retained successes. |
| Cover (retained normal/critical saves) | Retain saves from the defence pool remaining after Piercing; roll only the rest. Retained critical saves take priority when the pool is too small for all requested saves. |
| Piercing | Reduce Defence by the configured amount, to a minimum of zero. |
| Piercing Crits | Apply the configured reduction only if the final attack pool contains a critical. Engine input containing both piercing kinds uses the larger applicable value, not their sum. |
| Inv / Ignore Piercing | Ignore both Piercing and Piercing Crits. Does not disable Cover. |
| Obscured | Classify attack critical faces and retained criticals as normal successes from the outset, prevent Guidance and Severe from creating criticals, then discard one normal success after post-roll rules if one remains. Guidance can still convert a failure to a normal success. Punishing/Rending cannot trigger without a critical. Purity Seals can still apply. |
| MW (Mortal Wounds) | Maps to engine `devastating`: deal the configured amount times the final retained critical count before saves. Bypasses reduction, ignores, and halving; critical dice remain available for normal resolution. If this alone incapacitates the target, ordinary hit resolution stops. |
| Sanctifiers Blaze | Once across the shooting sequence, after an attack in which a critical strike actually deals positive damage, add a uniform D3 damage. Multiple damaging criticals do not multiply the bonus. Saved, ignored, or zero-damage criticals do not consume it. Later attacks can trigger an unused effect. |

After generating attack and save pools, allocate saves to minimize expected received damage:

- One normal save cancels one normal hit.
- Two normal saves cancel one critical hit.
- One critical save cancels one normal or one critical hit.

The solver accounts for damage reduction, protection, and Blaze when choosing save allocation. It does not choose saves with advance knowledge of later random reduction rolls. Remaining damage instances are resolved in descending expected reduced damage order (normal first on a tie), **not unconditionally critical-first**. Blaze's D3 is added after attack resolution, not reduced or halved as a strike.

Health distributions clamp at zero; expected shooting damage can include overkill and is not necessarily limited to starting health. Later attacks execute only in branches where the target is alive. Per-attack isolated, conditional, and combined results are different views, not interchangeable probabilities.

### Fight actions, order, and strategies

After each side's roll conversions, successes form its unspent action pool. The fighter normally acts first and sides alternate, skipping sides without usable dice.

- **Strike:** spend one normal/critical success to deal the corresponding weapon damage, subject to the receiver's reduction/protection.
- **Parry:** spend one normal to remove an opponent normal, or one critical to remove an opponent normal or critical. A standard critical parry removes one die, not two.
- **Brutal:** the opponent cannot use normal successes to parry this weapon's successes; critical parries remain legal.
- **Shock:** the first critical strike in that Fight use discards an opponent normal success, or a critical if no normal remains. It triggers even if the strike's damage is ignored. Its state resets for a new Fight use.
- **Parry First** maps to `preParry`: an optional useful parry before ordinary resolution. If both have it, fighter then retaliator get this opportunity. All Strike declines it.
- **Fight First** maps to `resolveFirst`: if only the retaliator has it, the retaliator acts first after Pre Parry. Fighter-only has no effect; both having it restores ordinary fighter-first order. It is not an extra fighter strike.
- **Strike on Death:** an incapacitated operative may spend its remaining successes to strike; it cannot parry. Without this rule, incapacitation ends its participation in the fight. Later sequence rows still do not execute after either side has died.

Strategies:

| UI strategy | Engine behavior |
| --- | --- |
| Optimal | Searches legal actions and receiver protection responses using the engine's outcome ranking. |
| All Strike | Strikes with a critical when available, otherwise a normal; passes in Pre Parry. |
| All Parry / parry when possible | Prefers a critical parry against a critical, then a legal parry against a normal; strikes if no useful legal parry exists. |

For deterministic outcomes, Optimal ranks: alive with enemy dead, mutual death, both alive, then own death with enemy alive. For a surviving winner it favors remaining own health; otherwise it favors lower enemy health, then higher own health. With random reduction, it compares expected category score, then lower expected enemy health, then higher expected own health. It is not simply “maximize raw damage.” Fixed dice-action strategies still allow protection responses to be evaluated by the solver.

Legacy saved strategy names (`killPriority`, `damagePriority`, `mitigationPriority`, where accepted for that side) normalize to Optimal during validation.

### Damage reduction, protection, and sequence state

These settings apply to the shooting receiver or either Fight operative:

| Setting | Current behavior |
| --- | --- |
| Reduce Damage: none / all / normal | For each qualifying damage instance, reduce damage by one. `normal` excludes critical strikes. Check the configured 2–4 base-damage threshold before reduction/halving. |
| Reduction roll | `⟲` (engine roll 0) applies reduction automatically. A 2+ through 6+ setting rolls an independent d6 for each qualifying instance. |
| Halve First Received Damage | Automatically halve the first positive, non-ignored damage instance, rounding up, then consume the effect. |
| Ignore First Normal Damage | Provides a one-use normal-only ignore option. The solver can preserve it for later; it is not forced onto the first normal strike. |
| Ignore Any Damage | Provides an independent one-use normal-or-critical ignore option. It can also be preserved for later. |

Reduction happens before halving/ignore choices. Ignoring damage does not spend halving or the other ignore. Zero damage does not consume these protections. Mortal Wounds/Devastating bypass them. Historical `ignoreFirstCriticalDamage` selections normalize to **Ignore Any Damage**, not a critical-only ignore.

For application-generated requests, each probability branch carries remaining health and unused protections:

- Repeated ×N uses do not refresh Ignore/Halve effects.
- Separate rows carry unused effects too. Selecting an effect on a later row grants it again if spent; an unused copy does not stack. The grant is supplied only on that row's first use.
- Blaze consumption is separate from Ignore/Halve state and does not refresh on later rows.
- Shared roll conversions/rerolls run anew on each use; they are not consumable protections.
- Shoot target settings must agree across enabled rows except Obscured, Ignore Piercing, and Ignore/Halve selections. Fight reduction settings must agree for each side across enabled rows. The adapter reports incompatible settings rather than silently changing them.

### Availability limits and engine-only settings

**Currently unavailable in the application:** Plague's Poison, +1 first-strike damage, and Ratlings Save Parry. Their catalog presence does not mean they calculate. The UI marks them unavailable; persisted selections produce an explicit adapter error and must not silently execute without the rule. Saturate has been removed from the selectable rules and active engine. An older saved Saturate selection is explicitly rejected by the adapter and must be removed before calculating; it is not silently ignored.

The Rust API also accepts settings not exposed as ordinary current Fight controls, including automatic retained attack successes and Devastating. Fight Devastating, when supplied, is applied by both sides before opening actions. Do not infer UI availability from an engine field or a historical example. Conversely, the full application supplies explicit protection grants; older/raw engine requests without them can follow a different shooting sequence path. Test the application adapter path when documenting application behavior.

## 2. How the rules are structured in code

### End-to-end flow

```text
React forms and rule metadata
  → validated calculator tab / saved profile
  → enabled rows expanded into ordered uses
  → UI-to-engine adapter
  → background native Rust job OR browser worker + Rust WASM
  → distributions and display summaries
  → validated transport response, bounded caches, React results
```

| Layer | Main files | Responsibility |
| --- | --- | --- |
| Selection metadata | `src/domain/calculator/rule-options.ts` | Stable rule ids, names, per-role availability, optional parameter metadata; lightweight enough for forms/startup. |
| Detailed help | `src/domain/calculator/rule-catalog.ts` | Role-specific descriptions/explanations, loaded with detailed help. |
| UI | `src/app/CalculatorForms.tsx`, `calculator-rule-grid.ts` | Selection, parameters, tooltip text, Core/Common/Special ordering and compact tile layout. Visual category is not calculation scope. |
| Fight input editing | `src/domain/calculator/fight-swap.ts` | Atomic full-sequence side swap; preserves profile identity and shared health/strategy/reduction ownership. |
| Input contracts | `src/domain/calculator/types.ts`, `validation.ts`, `defaults.ts` | Profile/tab types, bounds, normalization, defaults, and saved-data validation. Rule ids are strings; a schema-valid rule is not necessarily supported for calculation. |
| Sequence expansion | `src/domain/calculator/attack-uses.ts` | Enabled-row/use ordering, source indices/use numbers, protection ids and refresh guidance. |
| Mapping | `src/domain/calculator/reference-adapter.ts` | Converts UI names/settings into engine fields, maps strategies, supplies row grants, and rejects unsupported rules/settings. |
| Execution ownership | `src/workers/calculator-execution.ts`, `calculator-client.ts`, `calculator-native.ts`, `calculator.worker.ts` | Request validation, platform transport, caches, stale-result protection, cancellation/error ownership. |
| Rust input model | `crates/calculator-engine/src/model.rs` | Deserialized `Rules`, weapons, protection/reduction and strategies, defaults and validation. Input property names are canonicalized to lowercase internally. |
| Dice probabilities | `crates/calculator-engine/src/rolls.rs` | Shared retained successes, rerolls, conversions, Obscured, distributions and roll cache. Small/wide dice paths must agree. |
| Shooting resolution | `crates/calculator-engine/src/shoot.rs`, `shoot_sequence.rs`, `sequence.rs` | Save allocation, damage/protection choices, per-branch state, sequence results, explicit protection grants and Blaze. The application always maps explicit Shoot grants. |
| Fighting resolution | `crates/calculator-engine/src/fight.rs`, `sequence.rs` | Legal actions, turn phases, strategies, state search/memoization, health/protection carryover. |
| Shared damage effects | `crates/calculator-engine/src/reduction.rs`, `protection.rs` | Independent reduction distributions and choices for receiving damage/consuming protection. |
| Output and transport | Rust `presentation.rs`, `wire.rs`; `src/workers/calculator-contract.ts`, `calculator-wire.ts` | Display summaries, lossless DAG transport, response decoding/validation. Some per-die display metrics are unavailable (`null`); do not invent them with a fallback engine. |
| Browser integration | `crates/calculator-wasm/src/lib.rs`, `src/workers/calculator-wasm.ts` | WASM wrapper and worker integration for the same core used natively. |
| Native integration | `src-tauri/src/calculator_engine.rs` | Tauri commands, blocking background jobs, admission limits and cooperative cancellation. |

### Persistence, identity, and safe changes

SQLite stores workspaces and profiles; input validation and repository serialization must preserve selections. Previously saved/pinned results remain snapshots, not automatically rewritten engine truth. Browser preview has no replacement mock/localStorage persistence.

Calculation identity is distinct from tab/profile names and presentation metadata. The adapter's mapped numerical data participates in execution caching; `src/domain/calculator/cache.ts` owns the engine cache version. Review that version when existing inputs acquire changed numerical semantics. Do not silently remove unsupported rules from saved data or overwrite a failed workspace read with defaults.

For adding/changing/removing a rule, follow the **Calculator special-rule maintenance** section of [AGENTS.md](../AGENTS.md): update applicable metadata/help, validation, mapping and Rust behavior together, but avoid changing engine code when support already exists. Update this reference too.

### Verification and builds

- Availability/mapping/integration examples: `tests/calculator-severe-fight.test.ts`, `calculator-purity-seals.test.ts`, `calculator-lethal3.test.ts`, `calculator-attack-uses.test.ts`.
- Numerical rule coverage: `crates/calculator-engine/tests/weapon_rules.rs` and other engine suites. Historical TypeScript tests alone do not prove current Rust behavior.
- `npm test` prepares WASM and the Rust JSON runner before Vitest. Focused Vitest commands skip engine artifact preparation; use them only when required generated artifacts are current. Follow [setup and verification](./setup-and-verification.md) for the current test/build sequence and [known issues](./known-issues.md) for verification limits.
- For numerical changes, test the Rust engine and native/WASM application paths and retain fixture/regression checks. Native and WASM execute the same Rust engine; these checks are not independent implementation comparison.
- `npm run build` rebuilds WASM, typechecks and audits the production frontend bundles. It does not create desktop executables.
- Build both desktop variants sequentially with `npm run desktop:build` and `npm run desktop:build:calculator`, or use `npm run verify:project -- --releases`. See [setup and verification](./setup-and-verification.md) for prerequisites and native smoke-check boundaries.
