# Community noticeboard production UI prototype

Status: code-first design prototype; rendered acceptance is verified. Final independent verdicts and concrete prototype approval are recorded in `production-ui-review.md`. Production UI implementation remains gated on user approval.

The user selected the community noticeboard direction and a full phone-primary, desktop-capable prototype. Planning the week and shopping are the focal tasks. This artifact uses sample household data; it does not connect to Auth, APIs, production storage, or the browser-local MVP state.

## Artifact and navigation

Open `docs/prototypes/production-ui/index.html` through the existing Vite development server. The prototype has five ordinary destinations: Today, Plan, Shop, Recipes, and Household. Plan is the initial view. Phone navigation stays at the bottom; desktop navigation occupies a cobalt rail. A phone action dock keeps the next confirm-or-shop action available while the week scrolls.

`Try a situation` belongs to the prototype viewer, outside the product shell. It also sets the sample date used by Today and who is signed in (creator or member). It switches between sample planning, shopping, cooking, feedback, failed-leftover recovery, multiple/no matching plans, empty/invited onboarding, loading, pending, failed, conflict, revoked access, a larger recipe library, and a correction with a completed leftover dependency. None of these states represents a real save or verified real-world account.

## Task map

| Destination | Primary job | Consequential action and preserved context |
| --- | --- | --- |
| Plan | Review seven dinners, edit each date's cooking availability, and inspect leftover links | Dated availability edits keep the meal for review and invalidate stale previews; week confirmation and dinner repair carry explicit plan/slot identity and the household revision |
| Shop | Check known ingredients over one or more trips | Checks save as you go; each confirmation is an unchangeable history entry and the list stays open; unavailable marks can be undone and name the affected dinners |
| Today | Complete the selected dinner and handle changed plans | A unique confirmed date match can lead; ambiguous matches require plan choice; completion supports timing or no timing |
| Recipes/detail | Search meals, read a complete method, and edit recipe details | Meal/recipe identity remains distinct; name-only information stays unknown; hard-restriction compatibility requires an explicit household assertion |
| Household | Maintain diners, hard restrictions, members, and invitations | Restriction changes name the affected dinners; removals state their effects first; only the creator invites, cancels, or revokes |

## Creating a week

`Plan a week` (empty household) and `Plan another week` open one flow: choose the first date, set each night's cooking availability or explicit takeout, preview seven dinners with a plain reason each, save a draft, then confirm it. The empty state ends when a week exists.

- Only confirmed-compatible meals that fit the night are used. A name-only meal fits hands-on nights. It also fits a quick-cook night once its known hands-on time, usually from recorded dinners, is 30 minutes or less. Unknown time never fits a quick-cook night, and a name-only meal never fits a hands-off night.
- The least-used fitting meals come first, and back-to-back repeats are avoided when another least-used meal fits. A meal that is the only fit for a later night is kept for that night when another will do. If the first choices leave no varied week, other least-used choices are tried. A meal marked as making an extra dinner reserves the first later hands-off, then quick-cook, then hands-on night.
- Takeout is never added for the household.
- With no diners, fewer than two ready meals, a night nothing fits, or only one meal that fits all the cooking nights, the preview explains what to do and offers nothing to save. Repeats are fine when two or more meals fit.
- Quick-cook fit and the reasons shown use the average hands-on time the household has recorded for that recipe version. Without a record they use the recipe's own time.
- Typing a start date updates the nights below without redrawing the date field.
- A draft over unfinished dinners in a confirmed week cannot be confirmed. It routes to that week. When there is more than one week, a draft can be discarded.
- A household change after the preview rebuilds it before it can be saved.

## Planning and shopping

The first view is a dated list, rather than a gallery of equal-weight meal cards. Every cooking row names the meal and known hands-on effort. Each date has its own editable cooking availability directly in Plan: `Hands-on`, `Quick-cook` (up to 30 minutes of known hands-on effort), or `Hands-off`. Hands-on is the existing unconstrained normal-night mode; it does not invent a preparation-time limit. Leftover serving names its source and has no second cooking timer. Takeout is visibly a household choice.

Changing a date's cooking availability keeps the current dinner, leftover links, shopping commitments, and history. The control applies to that explicit plan and slot, increments the household revision on an actual change, and flags a dinner that no longer fits. An unchanged selection does not increment the revision. Select `Change` to choose a fitting replacement, then inspect the existing protected meal and dependency review before confirming. Completed dinners keep their recorded availability; pending saves and lost access prevent new edits. Dated cooking availability is no longer edited in Household.

The readiness column and phone action dock lead from reviewing the week to confirming it and then shopping. Grocery content is grounded in the selected cooking recipes. One thing to buy is one item, however recipes phrase it. Only amounts in the same unit are added up; others stand beside each other, as in `3 + 1.5 lb + 6 cups (cooked)`, and what cannot be read is `plus some more`. Every original line and dinner is still shown. `Combined from N wordings` lists one wording separately, and `Is something listed twice?` combines two items. Both are remembered and can be removed in Household. Leftover servings do not duplicate cooking ingredients, and name-only meals do not invent a list. Words the app does not know keep an item apart.

Confirmed-plan repair is a protected review. It lists the selected dinner and every required unfinished dependency change, then requires one confirmation. A source change must not leave a hands-off leftover target with an incompatible or unknown replacement. Completed dependent dinners block contradictory source changes until corrected first. A stale household revision cannot apply the preview.

The household picks every dependent replacement. The default is a fitting dinner not already in the week. When every fitting dinner would be a repeat, nothing is chosen until the person picks. The `Change` menu also starts unanswered when the current dinner is no longer one of the options. A repeat says which day it is planned, takeout is a separate choice, and shopping effects follow the picks. When nothing fits, the review stays unanswered until takeout is chosen or it is cancelled.

`Plans changed` opens recovery choices on Today: a stored simpler version, a swap that fits both dates, confirmed leftovers from the same week, another household meal, or takeout. Each appears only when it can be carried out, and each goes through the same review.

When leftovers fail, one review asks for the replacement dinner and what to do next time: stop planning leftovers, or cook 1.5× or 2×. Neither is saved alone. Choosing 1.5× or 2× lists each current and new amount before saving, and marks amounts to adjust by hand. Name-only meals, meals that failed at 2×, and meals no longer set to make an extra dinner can only stop. Choosing takeout for the same day asks the same optional reason as any other repair.

Food that only moves to another date keeps its check or unavailable mark, and a swap adds and removes nothing. If a change would leave confirmed, already-bought fresh food unused or partly unused, the review names it and needs a tick before it can be confirmed. The prototype recognizes fresh food from ingredient words; production should use the stored perishable flag.

### More than one shopping trip

Confirming a partial shop records it and leaves the list open. Further checks can be confirmed again, and earlier confirmations never change. Shop and Plan name the dinners using an unavailable ingredient, each with a direct change action.

A combined row that is only partly checked says so in the list, the confirmation, and history. Marking it unavailable affects only the part not yet bought, and undo restores earlier checks. An unavailable ingredient stays excluded from replacements after its dinner changes, until it is bought or made available again in Shop, where it keeps its original wording. Different amounts of the same ingredient, including fractions, count as the same ingredient.

### Exploring meal choices

The sample library includes several confirmed slow-cooker meals, quick meals, a longer normal-night meal, and recipes whose compatibility still needs review. The initial week stays the same. The replacement menu uses the selected date's capacity and the household's explicit compatibility assertions; takeout remains an explicit household choice.

| Planning scenario | How to explore it |
| --- | --- |
| Hands-off alternatives | On Thursday, choose `Change` to compare chili, chickpea & spinach curry, and chicken & white bean stew. Review a swap to inspect its actual grocery additions and removals before confirming. |
| Quick dinner and dependent leftovers | On Monday, choose a quick fried rice or couscous dinner. Its review also asks for the required Tuesday replacement because Monday's original leftover source is removed. |
| A longer cooking night | Roast vegetable lasagne is available on hands-on nights such as Wednesday, but excluded from Monday's initial quick-cook and Thursday's hands-off choices. Changing Monday to Hands-on makes it eligible there. |
| Compatibility awaiting confirmation | Creamy slow-cooker chicken appears in Recipes as needing review and is excluded from dinner choices until the household explicitly confirms compatibility. Its title or ingredients do not certify it. |
| Incomplete meal information | Sandwich night remains a name-only meal needing review. Confirming compatibility makes it available on a hands-on night. Recording 30 minutes or less of hands-on time also makes it available on quick-cook nights. Its groceries stay unknown. |

Confirm the week before trying a repair after shopping: in Shop, check an ingredient belonging to an unaffected dinner and confirm shopping, then swap Thursday's meal. The preview distinguishes removed ingredients, new unchecked ingredients, and retained checked commitments. The updated list needs confirmation, while the previous shopping record remains inspectable. In `Try a situation`, `Reset sample data` restores the sample week and compatibility assertions; none of these actions saves real household data.

## Cooking, feedback, and corrections

`Start cooking` provides the observed start. `Dinner's ready` records completion; `Record dinner without timing` leaves elapsed time unknown. Feedback becomes available without opening itself. Individual acceptance and neutral absence/lack-of-hunger responses are distinct; refusal by an expected diner means the shared dinner was not accepted by everyone.

A dinner opened from History has its own address, so Today always leaves it and Back returns to it. A dinner already recorded as takeout has no takeout correction.

Leftover serving and takeout do not collect active cooking effort. A takeout correction keeps completion and the earlier raw record, removes false cooking evidence, and previews required unfinished leftover changes. Its reason can distinguish unforeseeable disruption from timing/effort/preparation or acceptance failure without changing the immediate recovery options.

## Household and recipe upkeep

Diners eat; members can sign in and edit (someone who joined with a tablet code can only look and check off shopping). Removing one never removes the other. Removing a diner keeps recorded responses and turns that person's restriction into one for everyone. Adding or editing a restriction clears every compatibility confirmation. Removing one confirms nothing: unconfirmed meals stay unconfirmed.

Recipe editing covers name, times, servings, ingredients, method, and the slow-cooker and extra-dinner markers. Blank times stay unknown. Changed ingredients need a new compatibility check when the household has restrictions. Recorded dinners keep the ingredients, effort, and diners they had. Plan marks each affected unfinished dinner with links to review the meal or change the dinner; Household lists the same dinners.

## Shared-state and difficult states

The production integration must keep loading, pending, saved, failed, conflict, and revoked access explicit. Failure preserves the draft and offers retry. Conflict shows the household's saved version and the retained draft side by side by date and field (stacked on phone), and names who changed it. If the week is edited again while the conflict is open, it shows the current saved value and says it changed again, without naming anyone. The person keeps the household's version or reapplies their change through a fresh review; cancelling that review keeps the draft. Revocation removes household content from the screen and explains the route back to authorized access. No automatic merge, offline editing, or persisted current-plan pointer is authorized.

### Known limits

- Confirmed leftovers can be reused only within the same week.
- In a rare mix of nights with a large library, week creation can say a night has no fitting dinner although planned leftovers could cover it. The production planner should not copy this search limit.
- Suggestions for unfamiliar meals are not represented.
- Removing a diner makes that person's restriction apply to the whole household.
- Removing the last restriction does not confirm any meal.

The prototype simulates these states. The state scenarios and model checks demonstrate selected constraints; they are not a replacement for the production adapters or complete domain behavior in the MVP.

## Visual direction

Community noticeboard clarity uses Public Sans, a cobalt shell, pale periwinkle work surfaces, yellow selected/next actions, and ink text. Date divisions and readable meal names organize the week. State meaning always has text or an icon as well as color. The signature weekly readiness strip connects the source cooking dinner, its leftover target, and the shopping decision. Only a short state-settling moment is intended; reduced motion snaps.

The development-only direction contract is in `.impeccable/surfaces/docs-prototypes-production-ui-index-html.md`. Root `DESIGN.md` and `.impeccable/design.json` describe the prototype's actual visual system. Recording the system does not establish user approval or authorize production integration.

## Verification checkpoint and next gate

`node scripts/check-production-ui.mjs` verifies week creation, chosen replacements, repeated shopping confirmations, conflict comparison, household and recipe upkeep, confirmed date/slot selection, repair grocery changes, retained shopping commitments, unknown and corrected feedback, dynamic readiness, source/leftover repair, stale-preview rejection without plan mutation, explicit-context correction, retained timing history, completed-dependent protection, and confirmed compatibility for replacements. It also covers the review fixes listed in the 27 December section of `production-ui-review.md`. `node --check docs/prototypes/production-ui/prototype.js` verifies syntax.

The initial tiny-text findings were corrected. The final scoped Impeccable detector returned no findings; none were suppressed. Browser access was restored and the Vite preview restarted. Phone (390 × 844), desktop (1440 × 1000), and the user's original viewport (1280 × 720) were inspected, with captures under `.impeccable/review/`.

The executable sample Plan–Shop–Cook–feedback–repair path and representative difficult states were exercised. Review corrections made Today selection date-specific, exposed actual grocery changes, retained inspectable feedback history, derived readiness from current sample data, and restored phone recipe access. See `production-ui-review.md` for exact evidence and review scope. Next: approve the concrete prototype and this interaction brief. TREK-36 stays open until that approval; production implementation is separate work.
