# TREK-36 prototype review evidence

Status: design prototype awaiting concrete user approval. No production UI, auth, backend, persistence, or migration changes are included.

## Scope and artifacts

The user selected Community noticeboard, code-first, the five destinations, and weekly planning plus shopping as the anchor. The clickable sample prototype is `docs/prototypes/production-ui/index.html`; its interaction contract is `docs/design/production-ui-interactions.md`. The initial prototype checkpoint is `cdb6610`; the scoped interaction corrections are `6925fce` and plan-boundary fixes are `78f4ea7`.

## Rendered acceptance

The local browser permission issue is resolved. Vite serves the artifact at `http://127.0.0.1:4173/docs/prototypes/production-ui/index.html`. Captures were inspected at 1440 × 1000 desktop, 390 × 844 phone, and the user's original 1280 × 720 viewport. The prototype viewer's sample controls remain outside the product shell.

One browser acceptance path confirmed the week, checked all 26 known grocery items, confirmed shopping, started and recorded dinner, saved neutral feedback with missing leftovers, and confirmed Tuesday's protected replacement. The repaired date uses the explicit simulated sample date, not an arbitrary unfinished dinner.

After the correction batch, browser checks verified:

- Phone `Open the recipe` is visible and opens full preparation detail.
- Recording without timing leaves elapsed time unknown. New diner and leftover feedback begins `Not reported`.
- A subsequent response correction preserves the previous responses, effort, and leftover answer in expandable `Earlier feedback`; a reopened record retains the negative leftover answer.
- The failed-leftover review names `Tue: Fajita leftovers`, its cooking source, and actual added ingredients. Confirmation preserves unrelated dinners and repair history.
- Multiple confirmed matches require an explicit dinner choice; choosing the second match opens that matching plan and slot. No confirmed match has an empty state.
- Recipe search filters the sample library and full recipe detail remains available. Loading, pending, failed save, conflict, revoked access, invitation, empty household, and completed-dependent correction protection were inspected.
- Reviewing the unchanged Monday meal reports that it is already selected and preserves Tuesday's leftover link. Confirming partial shopping on one plan, switching to the other, and switching back preserves each plan's own status, checks, and history.

The native model checks also cover repaired current groceries versus retained shopping history, stale-preview rejection without mutation, compatibility/capacity changes, and multiple slots on one confirmed date. These are prototype checks, not verification of the future remote adapter.

## Screenshots and provenance

All listed images are direct browser captures of the local sample-data prototype. They are evidence images, not generated product imagery. Full-page phone captures retain fixed navigation at the capture viewport's position; `mobile-viewport.jpg` shows the actual first viewport.

- `.impeccable/review/desktop.jpg`, `mobile.jpg`, `user-1280.jpg`: required viewport captures.
- `mobile-viewport.jpg`, `mobile-today.jpg`, `mobile-shop.jpg`, `mobile-household.jpg`, `mobile-recipes.jpg`, `mobile-recipe-detail.jpg`, `mobile-conflict.jpg`: representative tasks and state.
- `mobile-repair.jpg`, `mobile-repair-bottom.jpg`, `mobile-feedback-history.jpg`: corrected consequential review and inspectable history.
- `mobile-plan-shopping.jpg`, `mobile-unchanged-dinner.jpg`: plan-boundary code-review corrections at `78f4ea7`. Earlier layout captures remain representative; that delta changes no styles or baseline composition.

## Verification and review

`node scripts/check-production-ui.mjs`, `node --check docs/prototypes/production-ui/prototype.js`, and `git diff --check` pass. The final scoped `impeccable detect --json --target docs/prototypes/production-ui/index.html` returned `[]`. The TDD check initially failed on the absent grocery-effect behavior export, then passed with the scoped implementation. Actual browser acceptance verifies recipe control visibility; no CSS-string assertion substitutes for that check.

The first independent finish review returned `fix` for phone recipe access, concrete grocery effects, leftover naming, unknown/reopened feedback, and inspectable prior records. A fresh independent agent used the shipped review contract because the named Impeccable reviewer role is unavailable in this session. The selected direction has no recovered QUALITY BAR image or decision comp; its craft ceiling is unscored, while the rendered direction contract remains reviewable.

Final finish verdict: `ship` for the five scored fixes, all resolved; no material regressions observed in that fix batch. This verdict does not claim a new whole-surface or QUALITY BAR assessment.

Independent conformance review identified Today matching, grocery/history, feedback, and readiness contradictions. Scoped remediation review at `78f4ea7` reports all four resolved, with no remaining finding in its assigned delta. Independent code review identified unchanged source-meal dependency replacement and shopping status crossing plan boundaries; both fixes failed focused checks before implementation, then passed. Scoped independent re-review reports both resolved with no actionable regression in the affected delta.

The independent documenter extracted root `DESIGN.md` and the schema-version-2 `.impeccable/design.json` sidecar, including 15 actual CSS colors and 10 component snippets. JSON and canonical section structure were validated. A fresh agent used the shipped documenter contract because the named role is unavailable. Context's visual-implementation detection misses this nested artifact; that drift was reported without changing configuration.

One bounded Ponytail proposal pass found no material simplification needed for the native controls, `dialog`, array/Set comparisons, and assertion script. The unused sample `visibleMeals` field was left as nonessential residue; no simplification candidate was accepted.

## Approval and delivery boundary

The updated draft PR contains a reviewable design deliverable when published. TREK-36 and EPIC-6 remain open until the concrete prototype and interaction brief are approved. A design approval is recorded separately from any later UI implementation task; no implementation task starts as a side effect of this review.

## Expanded planning samples · 4 October 2026

The user requested additional sample meals after Thursday's hands-off menu offered only chili and takeout. Six illustrative records expand the library from 12 to 18: two confirmed slow-cooker alternatives, two quick dinners, a 45-minute normal-night lasagne, and an unconfirmed creamy slow-cooker recipe. The initial week and existing eligibility, dependency, navigation, and confirmation logic are unchanged. Complete ingredient and method records make the added meals explorable in Recipes and in shopping previews.

The focused check first failed because Thursday lacked three confirmed hands-off meals, then passed after the records were added. Checks cover the two new hands-off choices, quick/normal-night capacity, explicit compatibility gating, Thursday-only confirmation with grocery changes and retained history, and rejection of dependent repair when all hands-off meals are unconfirmed. JavaScript syntax and whitespace checks pass. The former single-chili no-replacement fixture now revokes compatibility for every hands-off meal so it still tests the actual protected failure case.

Browser verification confirmed Thursday's chili/curry/stew/takeout choices; Monday's quick options with lasagne excluded; Wednesday's lasagne option; and a fried-rice preview that also repairs Tuesday's old leftover link. A confirmed partial-shopping path swapped Thursday from chili to chickpea curry: the preview named added and removed ingredients plus an unaffected checked Wednesday ingredient, and the updated list showed 1 of 27 items checked, required renewed confirmation, and retained the earlier shopping record. The hands-off recipe filter displays three confirmed meals and the needs-review creamy chicken; keyboard activation opens its complete method and explicit compatibility-review control.

Rendered captures: `.impeccable/review/expanded-meals-hands-off-phone.png` (390-pixel full-page phone view), `expanded-meals-hands-off-desktop.png` (1440-pixel desktop view), and `expanded-meals-swap-default.png` (the current default browser panel's protected swap review). Full-page capture was used to avoid viewport capture padding in the narrow browser panel. The preview was reset and left on Thursday's expanded editor; temporary viewport overrides were cleared.

Coordinator review is proportionate for this data-only, low-risk delta: no application or prototype control flow, styles, state shape, persistence, or trust boundary changed, so the prior independent reviews remain applicable without a broad rerun. No Ponytail proposal pass is triggered by static records and checks. The scoped detector returned two advisory computed-color findings in the unchanged viewer select and navigation; no colors were edited or findings suppressed. Sample compatibility and start-ahead assertions remain illustrative. Concrete design approval is still pending.

## Cooking availability in Plan · 4 October 2026

The user approved moving dated cooking availability from Household into Plan. Every dated row now has a labeled native select with Hands-on (the existing normal-night value), Quick-cook (up to 30 minutes of known hands-on effort), and Hands-off. Household retains diners, hard restrictions, and shared access. Today keeps a read-only capacity label.

The focused model checker first failed on the absent `changeCapacity` export, then passed with guarded explicit plan/slot/revision updates. It verifies no-op revision preservation, Monday quick-to-hands-off leaving its meal, Tuesday's source link, shopping and history fixed, derived mismatch readiness, stale-preview rejection, explicit Monday/Tuesday repair, longer meals on Hands-on, correct targeting of another plan, and rejection of stale, missing, invalid, completed, pending, and revoked contexts. Syntax, whitespace, and design-sidecar JSON checks pass.

Browser acceptance changed Monday directly in Plan, observed the retained fajitas and Tuesday link plus a local mismatch notice, verified the disabled meal-choice placeholder prevents an implicit replacement, used keyboard Home/End to change availability, and confirmed a selected curry with its required Tuesday replacement and grocery preview. Household showed only shared settings. All seven controls were disabled during the pending-save scenario; in a completed-dinner scenario only Monday's recorded control was disabled. No new application or persistence integration is included.

The first batched phone/desktop inspection prompted one bounded legibility correction: native labels and mismatch guidance now use the existing 14px supporting text size. Confirmation measured seven 44px-high phone controls, 14px labels and warning copy, and no horizontal overflow (375px layout and scroll width). Captures are `.impeccable/review/plan-cooking-availability-phone.png` and `plan-cooking-availability-desktop.png`; full-page captures include fixed navigation and the transient save announcement at their capture positions. Temporary viewport overrides were cleared.

One bounded Ponytail proposal pass found the native selects and small guarded mutation sufficient; no simplification candidate was accepted. Independent code and conformance reviews apply to this changed concern only; their final verdicts are recorded with the delivery checkpoint. The interaction brief, DESIGN.md, and matching native-field/dated-row sidecar examples describe the new location. Concrete design approval remains pending.

## Five approved flow changes · 27 December 2026

The user approved five prototype changes before deciding on the design: creating a week, choosing replacement dinners, shopping over several trips, comparing a conflict, and household and recipe upkeep. Independent code and requirements reviews then ran on commit e39ff6d and found the defects listed below. A re-review of the fixes in b5fab4f confirmed all sixteen and found four more defects, now fixed and listed at the end. A final code re-review of 13cb7bb confirmed the first three and found no regressions; the name-only fit change was checked by reading the code. It left one low-severity limit, listed under Known limits in the interaction brief. Concrete design approval is still pending.

The focused checks were written first. All five sections failed because the behavior was missing, then passed. A later check that larger batches appear in the shopping preview also failed before its fix. One existing assertion changed on purpose: replacing Monday's fajitas now defaults Tuesday to chickpea curry instead of repeating Thursday's chili.

### First run, before the reviews

A scripted Chromium run passed at 390 × 844 and 1440 × 900 with no page errors. It covered:

- An empty household reaching a confirmed week; no diners, one meal, and a night nothing fits; an overlapping draft; discarding a draft; a preview refreshed after a restriction change; and Today and Shop on the new week.
- Replacement picks, all options repeating, no option fitting, takeout, failed leftovers saved with 2× and with stop, and a stale control. On Today, the simpler version, confirmed leftovers, and takeout were confirmed; the swap and another household meal were opened in review and cancelled. The focused checks cover confirming a swap and the 1.5× choice.
- Two shopping confirmations with the first unchanged, undoing an unavailable item, and reaching each affected dinner.
- Both conflict choices, with the draft kept after cancelling and after an unrelated save.
- Diner, restriction, member, invitation, and recipe changes, including validation errors, cancelling, the member's view, and unchanged recorded dinners.

All 16 situations had no horizontal overflow at 320, 390, 768, 1280, and 1440 pixels. The new screens were also measured at 320, 768, and 1280. Phone and desktop screenshots were inspected; that led to fixes for a stretched badge and a misleading guidance message. No screen reader was used. The captures are temporary and not in the repository.

### What the reviews found, and the fixes

- **Shopping:** swapped food lost its checks and appeared under both Remove and Add; marking a partly checked row unavailable erased bought items, and history called it unchecked; an unavailable ingredient was offered again after its dinner changed; fractional amounts did not match; and bought fresh food could be dropped without acknowledgement.
- **Planning:** a week could repeat one meal seven times when only one fit; a repeat could be chosen for the person; recorded hands-on time was ignored; and an "extra dinner" reason outlived its link.
- **Leftovers and corrections:** a larger batch could be saved with no effect; its new amounts were not shown first; same-day takeout did not ask for a reason; and takeout could be corrected to takeout.
- **Conflict and navigation:** the conflict could show an outdated household value; typing a start date gave a wrong date; and Today did nothing from a dinner record.

All are fixed. The 13 new focused checks failed against the reviewed code and then passed. The 13 new browser checks also failed against the e39ff6d script and passed after the fixes, at both sizes. The full browser run above was then repeated at 390 × 844 and 1440 × 900 and passed with no page errors, including the 16 situations at five widths. It now also confirms a swap; the 1.5× choice is opened and its amounts read, but only 2× and stop are confirmed. New phone and desktop screenshots were inspected. No screen reader was used.

### Re-review of b5fab4f

The re-review confirmed the sixteen fixes and found four more defects:

- A varied week could be refused when the only slow-cooker meal was used on a flexible night.
- Plan's `Change` menu silently chose another dinner when the current one was no longer an option.
- "Still marked unavailable" showed a shortened internal name instead of the ingredient's wording.
- A name-only meal with 30 minutes or less of recorded hands-on time was refused on quick-cook nights.

All four are fixed. New checks failed against b5fab4f and then passed: focused checks for the first, third, and fourth, and browser checks for the first three. The full browser run passed again at 390 × 844 and 1440 × 900.
