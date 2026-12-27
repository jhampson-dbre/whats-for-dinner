import assert from 'node:assert/strict';
import { createDemoState, eligible, changeCapacity, previewMealChange, previewCorrection, confirmPreview, todaySelection, groceryItems, groceryEffect, recordFeedback, readiness } from '../docs/prototypes/production-ui/prototype.js';
import * as ui from '../docs/prototypes/production-ui/prototype.js';

const today = createDemoState();
assert.equal(todaySelection(today), null, 'unconfirmed date has no Today dinner');
today.plans[0].confirmed = true;
assert.equal(todaySelection(today).slot.id, 'slot-0');
today.sampleDate = '2026-10-06';
assert.equal(todaySelection(today).slot.id, 'slot-1', 'Today follows the sample date');
today.sampleDate = '2026-10-12';
assert.equal(todaySelection(today), null, 'another date does not fall back to slot zero');
today.sampleDate = '2026-10-05';
today.plans.push({ ...structuredClone(today.plans[0]), id: 'overlap' });
assert.equal(todaySelection(today), null, 'overlapping confirmed slots need explicit choice');
today.todayChoice = { planId: 'overlap', slotId: 'slot-0', date: today.sampleDate };
assert.equal(todaySelection(today).plan.id, 'overlap');
today.plans.pop();
today.plans[0].slots.push({ ...structuredClone(today.plans[0].slots[0]), id: 'extra-slot' });
today.todayChoice = null;
assert.equal(todaySelection(today), null, 'multiple slots in one confirmed plan also require choice');

const unchanged = createDemoState();
assert.equal(previewMealChange(unchanged, 'plan-week', 'slot-0', 'fajitas'), null, 'keeping the source meal must retain its leftover link');
assert.equal(unchanged.plans[0].slots[1].sourceId, 'slot-0');
unchanged.plans[0].slots[1].capacity = 'normal';
const explicitCooking = previewMealChange(unchanged, 'plan-week', 'slot-1', 'fajitas');
assert.equal(explicitCooking.changes[0].sourceId, null, 'an explicit leftover-to-cooking change remains possible');

const alternatives = createDemoState();
const [, , wednesday, thursday] = alternatives.plans[0].slots;
const monday = alternatives.plans[0].slots[0];
const handsOffChoices = alternatives.meals.filter((meal) => eligible(alternatives, meal, thursday));
assert(handsOffChoices.length >= 3, 'Thursday offers at least three confirmed hands-off meals');
assert.equal(handsOffChoices[0].id, 'chili', 'the initial repair choice remains chili');
assert(handsOffChoices.some((meal) => meal.id === 'chickpea-spinach-curry'));
assert(handsOffChoices.some((meal) => meal.id === 'chicken-white-bean-stew'));
assert(eligible(alternatives, alternatives.meals.find((meal) => meal.id === 'egg-fried-rice'), monday));
assert(eligible(alternatives, alternatives.meals.find((meal) => meal.id === 'pea-tomato-couscous'), monday));
assert(!eligible(alternatives, alternatives.meals.find((meal) => meal.id === 'roast-vegetable-lasagne'), monday));
assert(eligible(alternatives, alternatives.meals.find((meal) => meal.id === 'roast-vegetable-lasagne'), wednesday));
const creamy = alternatives.meals.find((meal) => meal.id === 'creamy-slow-cooker-chicken');
assert(!eligible(alternatives, creamy, thursday), 'unconfirmed hands-off meal needs review');
assert.throws(() => previewMealChange(alternatives, 'plan-week', 'slot-3', creamy.id), /compatibility/i);
creamy.safe = true;
assert(eligible(alternatives, creamy, thursday), 'explicit compatibility confirmation enables the hands-off meal');
assert.equal(previewMealChange(alternatives, 'plan-week', 'slot-3', creamy.id).changes[0].after, creamy.id);

const capacityState = createDemoState();
const capacityBefore = structuredClone(capacityState.plans);
const capacityGroceries = groceryItems(capacityState);
const priorPreview = previewMealChange(capacityState, 'plan-week', 'slot-0', 'stir-fry');
const capacityRevision = capacityState.revision;
assert.deepEqual(changeCapacity(capacityState, 'plan-week', 'slot-0', 'quick', capacityRevision), { ok: true, changed: false });
assert.equal(capacityState.revision, capacityRevision, 'same availability is a no-op');
assert.deepEqual(changeCapacity(capacityState, 'plan-week', 'slot-0', 'hands-off', capacityRevision), { ok: true, changed: true });
assert.equal(capacityState.revision, capacityRevision + 1);
assert.equal(capacityState.plans[0].slots[0].capacity, 'hands-off');
assert.equal(capacityState.plans[0].slots[0].mealId, 'fajitas', 'current meal stays visible until repaired');
assert.equal(capacityState.plans[0].slots[1].sourceId, 'slot-0', 'leftover dependency stays linked');
assert.deepEqual(groceryItems(capacityState), capacityGroceries, 'availability does not alter shopping');
assert.deepEqual(capacityState.plans[0].shopping, capacityBefore[0].shopping, 'shopping history stays fixed');
assert.equal(readiness(capacityState).capacity, false, 'Monday now needs a fitting dinner');
assert.equal(confirmPreview(capacityState, priorPreview).ok, false, 'old dinner preview becomes stale');
const capacityRepair = previewMealChange(capacityState, 'plan-week', 'slot-0', 'chili');
assert.deepEqual(capacityRepair.changes.map((change) => change.slotId), ['slot-0', 'slot-1']);
assert.equal(confirmPreview(capacityState, capacityRepair).ok, true);
assert.equal(readiness(capacityState).capacity, true);

const relaxed = createDemoState();
assert.deepEqual(changeCapacity(relaxed, 'plan-week', 'slot-0', 'normal', relaxed.revision), { ok: true, changed: true });
assert(eligible(relaxed, relaxed.meals.find((meal) => meal.id === 'roast-vegetable-lasagne'), relaxed.plans[0].slots[0]), 'hands-on allows longer meals');
const guarded = createDemoState();
guarded.plans.push({ ...structuredClone(guarded.plans[0]), id: 'other-plan' });
const guardedRevision = guarded.revision;
assert.equal(changeCapacity(guarded, 'other-plan', 'slot-2', 'quick', guardedRevision).ok, true);
assert.equal(guarded.plans[0].slots[2].capacity, 'normal', 'other plan stays fixed');
assert.equal(guarded.plans[1].slots[2].capacity, 'quick', 'explicit plan receives change');
assert.equal(changeCapacity(guarded, 'other-plan', 'slot-3', 'normal', guardedRevision).ok, false, 'stale control cannot apply');
assert.equal(changeCapacity(guarded, 'missing-plan', 'slot-3', 'normal', guarded.revision).ok, false, 'missing plan cannot apply');
assert.equal(changeCapacity(guarded, 'other-plan', 'missing-slot', 'normal', guarded.revision).ok, false, 'missing date cannot apply');
assert.equal(changeCapacity(guarded, 'other-plan', 'slot-3', 'unknown', guarded.revision).ok, false, 'unknown availability cannot apply');
guarded.plans[1].slots[3].completed = true;
assert.equal(changeCapacity(guarded, 'other-plan', 'slot-3', 'normal', guarded.revision).ok, false, 'completed dinner stays historical');
guarded.saveState = 'pending';
assert.equal(changeCapacity(guarded, 'other-plan', 'slot-4', 'quick', guarded.revision).ok, false, 'pending save blocks edits');
guarded.saveState = 'saved';
guarded.access = false;
assert.equal(changeCapacity(guarded, 'other-plan', 'slot-4', 'quick', guarded.revision).ok, false, 'revoked access blocks edits');

const thursdaySwap = createDemoState();
const beforeThursday = structuredClone(thursdaySwap.plans[0].slots);
const beforeGroceries = groceryItems(thursdaySwap);
thursdaySwap.plans[0].shopping = { confirmed: true, checkedItems: [], unavailable: [], snapshot: structuredClone(beforeGroceries), history: [structuredClone(beforeGroceries)] };
const thursdayPreview = previewMealChange(thursdaySwap, 'plan-week', 'slot-3', 'chickpea-spinach-curry');
assert.deepEqual(thursdayPreview.changes.map((change) => change.slotId), ['slot-3']);
const thursdayEffect = groceryEffect(thursdaySwap, thursdayPreview);
assert(thursdayEffect.added.length && thursdayEffect.removed.length, 'swap changes the grocery list');
assert.equal(confirmPreview(thursdaySwap, thursdayPreview).ok, true);
assert.equal(thursdaySwap.plans[0].slots[3].mealId, 'chickpea-spinach-curry');
assert.deepEqual(thursdaySwap.plans[0].slots.filter((_, i) => i !== 3), beforeThursday.filter((_, i) => i !== 3), 'other dates stay fixed');
assert.deepEqual(thursdaySwap.plans[0].shopping.snapshot, beforeGroceries, 'confirmed shopping history is retained');
assert.equal(thursdaySwap.plans[0].shopping.confirmed, false, 'new groceries need confirmation');
assert(groceryItems(thursdaySwap).some((item) => item.id.includes('chickpea-spinach-curry')));

const twoPlans = createDemoState();
twoPlans.plans.push({ ...structuredClone(twoPlans.plans[0]), id: 'other-plan' });
const firstItems = groceryItems(twoPlans, 'plan-week');
const secondItems = groceryItems(twoPlans, 'other-plan');
twoPlans.plans[0].shopping = { confirmed: true, checkedItems: [firstItems[0].id], unavailable: [], snapshot: structuredClone(firstItems), history: [structuredClone(firstItems)] };
twoPlans.plans[1].shopping = { confirmed: true, checkedItems: [secondItems[1].id], unavailable: [secondItems[0].id], snapshot: structuredClone(secondItems), history: [structuredClone(secondItems)] };
twoPlans.selectedPlanId = 'other-plan';
const otherPreview = previewMealChange(twoPlans, 'plan-week', 'slot-0', 'stir-fry');
assert.equal(confirmPreview(twoPlans, otherPreview).ok, true);
assert.equal(twoPlans.plans[0].shopping.confirmed, false, 'repair invalidates only the target plan shopping');
assert.equal(twoPlans.plans[1].shopping.confirmed, true, 'another plan shopping remains confirmed');
assert.deepEqual(twoPlans.plans[1].shopping.checkedItems, [secondItems[1].id]);
assert.deepEqual(twoPlans.plans[1].shopping.unavailable, [secondItems[0].id]);
assert.deepEqual(twoPlans.plans[1].shopping.history[0], secondItems);
twoPlans.selectedPlanId = 'plan-week';
assert.deepEqual(twoPlans.plans[0].shopping.checkedItems, [], 'target plan removed ingredient loses its check');
assert.deepEqual(twoPlans.plans[0].shopping.snapshot, firstItems);

const shopping = createDemoState();
shopping.plans[0].confirmed = true;
const oldItems = groceryItems(shopping);
shopping.plans[0].shopping.snapshot = structuredClone(oldItems);
shopping.plans[0].shopping.confirmed = true;
shopping.plans[0].shopping.checkedItems = [oldItems.find((item) => item.id.includes('slot-2')).id];
const shoppingPreview = previewMealChange(shopping, 'plan-week', 'slot-0', 'stir-fry');
const effect = groceryEffect(shopping, shoppingPreview);
assert(effect.added.some((item) => item.name === '1 broccoli'));
assert(effect.removed.some((item) => item.name === '3 peppers'));
assert(effect.retained.some((item) => item.id === shopping.plans[0].shopping.checkedItems[0]));
assert.equal(confirmPreview(shopping, shoppingPreview).ok, true);
assert(groceryItems(shopping).some((item) => item.name === '1 broccoli'), 'current list follows repair');
assert(!groceryItems(shopping).some((item) => item.name === '3 peppers'), 'removed ingredients leave current list');
assert.deepEqual(shopping.plans[0].shopping.snapshot, oldItems, 'original shopping stays in history');
assert.equal(shopping.plans[0].shopping.confirmed, false, 'repaired current list needs new confirmation');
assert.deepEqual(shopping.plans[0].shopping.checkedItems, [oldItems.find((item) => item.id.includes('slot-2')).id]);

const feedbackState = createDemoState();
const source = feedbackState.plans[0].slots[0];
recordFeedback(feedbackState, 'plan-week', source.id, ['accepted', 'absent', null], null, null);
assert.deepEqual(source.feedback, ['accepted', 'absent', null]);
assert.equal(source.leftoversProduced, null);
recordFeedback(feedbackState, 'plan-week', source.id, ['accepted', 'rejected', null], 20, false);
assert.equal(source.feedbackHistory.length, 1, 'earlier response is inspectable');
assert.deepEqual(source.feedbackHistory[0].responses, ['accepted', 'absent', null]);
assert.equal(source.leftoversProduced, false);
recordFeedback(feedbackState, 'plan-week', source.id, ['accepted', 'rejected', null], 20, false);
assert.equal(source.leftoversProduced, false, 'reopening retains the negative leftover answer');
assert.equal(readiness(feedbackState).leftovers, false, 'failed leftovers change readiness');
feedbackState.meals.find((meal) => meal.id === 'fajitas').safe = false;
assert.equal(readiness(feedbackState).compatible, false);
feedbackState.meals.find((meal) => meal.id === 'fajitas').safe = true;
feedbackState.plans[0].slots[0].capacity = 'hands-off';
assert.equal(readiness(feedbackState).capacity, false);

const s = createDemoState();
s.plans[0].confirmed = true;
const preview = previewMealChange(s, 'plan-week', 'slot-0', 'stir-fry');
assert.deepEqual(preview.changes.map((c) => c.slotId), ['slot-0', 'slot-1']);
assert.equal(preview.changes[1].after, 'chickpea-spinach-curry', 'the default replacement avoids Thursday’s chili');
const original = structuredClone(s.plans);
s.revision++;
assert.equal(confirmPreview(s, preview).ok, false, 'a stale preview must not save');
assert.deepEqual(s.plans, original, 'a stale preview must preserve the plan');
s.revision--;
assert.equal(confirmPreview(s, preview).ok, true);
assert.equal(s.plans[0].slots[1].sourceId, null);
assert.equal(s.repairs.length, 1);

const completed = createDemoState();
completed.plans[0].slots[1].completed = true;
assert.throws(() => previewMealChange(completed, 'plan-week', 'slot-0', 'stir-fry'), /completed leftover/i);

const unsafe = createDemoState();
unsafe.meals.filter((meal) => meal.handsOff).forEach((meal) => { meal.safe = false; });
assert.throws(() => previewMealChange(unsafe, 'plan-week', 'slot-0', 'stir-fry'), /replacement|compatible/i, 'a dependency repair must not choose an unconfirmed replacement');
const corrected = createDemoState();
corrected.plans[0].slots[2].completed = true;
corrected.plans[0].slots[2].feedback = ['accepted', 'absent'];
corrected.plans[0].slots[2].elapsed = 30;
const correction = previewCorrection(corrected, 'plan-week', 'slot-2');
assert.equal(confirmPreview(corrected, correction).ok, true);
assert.equal(corrected.plans[0].slots[2].mealId, 'takeout');
assert.equal(corrected.plans[0].slots[2].completed, true);
assert.equal(corrected.plans[0].slots[0].mealId, 'fajitas', 'a correction must use its explicit dinner context');
assert.deepEqual(corrected.corrections[0].before.feedback, ['accepted', 'absent']);
assert.equal(corrected.corrections[0].before.elapsed, 30);
// The five approved prototype changes. Each section runs on its own so a failure names its change.
const failures = [];
function change(name, run) {
  try { run(); } catch (error) { failures.push(`${name}: ${error.message}`); }
}
const slotOn = (state, index, planId = 'plan-week') => state.plans.find((item) => item.id === planId).slots[index];
const mealIn = (state, id) => state.meals.find((item) => item.id === id);
const nights = (start, edits = {}) => Object.fromEntries(Array.from({ length: 7 }, (_, i) => {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + i);
  return [date.toISOString().slice(0, 10), { capacity: 'normal', takeout: false, ...edits[i] }];
}));

change('1 create a week', () => {
  const home = createDemoState();
  const start = '2026-10-12';
  const week = ui.buildWeek(home, start, nights(start, { 1: { capacity: 'quick' }, 3: { capacity: 'hands-off' }, 5: { takeout: true } }));
  assert.equal(week.kind, 'plan');
  assert.equal(week.slots.length, 7);
  assert(week.slots.every((slot) => slot.reason), 'every dinner has a plain reason');
  assert.deepEqual(week.slots.filter((slot) => slot.mealId === 'takeout').map((slot) => slot.date), ['2026-10-17'], 'takeout only where chosen');
  const cooked = week.slots.filter((slot) => slot.mealId !== 'takeout' && slot.source === null);
  assert.equal(new Set(cooked.map((slot) => slot.mealId)).size, cooked.length, 'enough meals means no repeats');
  assert(cooked.every((slot) => eligible(home, mealIn(home, slot.mealId), slot)), 'every cooking night is compatible and fits');
  const leftovers = week.slots.filter((slot) => slot.source !== null);
  assert.equal(leftovers.length, 1);
  assert.equal(leftovers[0].date, '2026-10-15', 'the later hands-off night gets the leftovers first');
  assert(leftovers[0].source < 3 && mealIn(home, leftovers[0].mealId).leftovers, 'leftovers come from an earlier flagged meal');

  const saved = ui.saveDraftWeek(home, week);
  assert.equal(saved.ok, true);
  const plan = home.plans.find((item) => item.id === saved.planId);
  assert.equal(plan.confirmed, false);
  assert.equal(plan.name, '12–18 October');
  assert.equal(home.selectedPlanId, plan.id);
  assert.equal(plan.slots[3].sourceId, plan.slots[leftovers[0].source].id);
  assert.equal(confirmPreview(home, { type: 'week', planId: plan.id, expectedRevision: home.revision }).ok, true);
  assert.equal(plan.confirmed, true);
  home.sampleDate = '2026-10-12';
  assert.equal(todaySelection(home).plan.id, plan.id, 'Today follows the new plan');
  assert(groceryItems(home, plan.id).length, 'Shop follows the new plan');
  assert.equal(ui.weekLabel('2026-09-28'), '28 September–4 October');
  assert.equal(ui.weekLabel('2026-12-28'), '28 December 2026–3 January 2027');

  const overlap = createDemoState();
  overlap.plans[0].confirmed = true;
  const clash = ui.saveDraftWeek(overlap, ui.buildWeek(overlap, '2026-10-09', nights('2026-10-09')));
  assert.equal(ui.overlappingPlan(overlap, clash.planId).id, 'plan-week');
  const refused = confirmPreview(overlap, { type: 'week', planId: clash.planId, expectedRevision: overlap.revision });
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /5–11 October/);
  overlap.plans[0].slots.forEach((slot) => { slot.completed = true; });
  assert.equal(ui.overlappingPlan(overlap, clash.planId), undefined, 'recorded dinners do not block a new week');

  const small = createDemoState();
  small.meals = small.meals.filter((meal) => ['stir-fry', 'soup'].includes(meal.id));
  const pair = ui.buildWeek(small, start, nights(start));
  assert.equal(pair.kind, 'plan');
  pair.slots.forEach((slot, i) => { if (i) assert.notEqual(slot.mealId, pair.slots[i - 1].mealId, 'adjacent repeats are avoided'); });
  small.meals.pop();
  const one = ui.buildWeek(small, start, nights(start));
  assert.equal(one.kind, 'guidance');
  assert.equal(one.slots, undefined, 'guidance never carries a partial week');
  assert.equal(ui.saveDraftWeek(small, one).ok, false);
  small.meals = [];
  assert.equal(ui.buildWeek(small, start, nights(start)).kind, 'guidance');
  const named = createDemoState();
  named.meals = ['A', 'B', 'C'].map((name) => ({ id: name, name, category: 'Name-only', safe: true, ingredients: [], steps: [] }));
  assert.equal(ui.buildWeek(named, start, nights(start)).kind, 'plan', 'name-only meals fit normal nights');
  const blocked = ui.buildWeek(named, start, nights(start, { 2: { capacity: 'quick' } }));
  assert.equal(blocked.kind, 'guidance');
  assert.match(blocked.nextStep, /takeout/i, 'takeout is suggested, never added');
  const stale = createDemoState();
  const staleWeek = ui.buildWeek(stale, start, nights(start));
  stale.revision++;
  assert.equal(ui.saveDraftWeek(stale, staleWeek).ok, false, 'an old week preview cannot be saved');
});

change('2 choose replacement dinners', () => {
  const swap = createDemoState();
  const options = ui.replacementOptions(swap, 'plan-week', 'slot-1', [{ slotId: 'slot-0', after: 'stir-fry', sourceId: null }]);
  assert.equal(options[0].repeats.length, 0, 'a dinner not planned this week leads');
  assert.deepEqual(options.find((option) => option.mealId === 'chili').repeats, ['Thu'], 'a repeat says when it is planned');
  const picked = ui.previewChoice(swap, 'plan-week', 'slot-0', { kind: 'meal', mealId: 'stir-fry' }, { 'slot-1': 'chicken-white-bean-stew' });
  assert.equal(picked.changes[1].after, 'chicken-white-bean-stew');
  assert(groceryEffect(swap, picked).added.some((item) => item.name === '2 cans white beans'), 'groceries follow the pick');
  const takeoutPick = ui.previewChoice(swap, 'plan-week', 'slot-0', { kind: 'meal', mealId: 'stir-fry' }, { 'slot-1': 'takeout' });
  assert(!groceryEffect(swap, takeoutPick).added.some((item) => item.name === '2 cans white beans'));
  assert.throws(() => ui.previewChoice(swap, 'plan-week', 'slot-0', { kind: 'meal', mealId: 'stir-fry' }, { 'slot-1': 'soup' }), /fit/i);
  const open = ui.previewChoice(swap, 'plan-week', 'slot-0', { kind: 'meal', mealId: 'stir-fry' }, { 'slot-1': '' });
  assert.equal(confirmPreview(swap, open).ok, false, 'an unanswered replacement cannot be saved');
  assert.equal(slotOn(swap, 0).mealId, 'fajitas');

  const today = createDemoState();
  today.plans[0].confirmed = true;
  const recovery = ui.recoveryOptions(today, 'plan-week', 'slot-0');
  assert.equal(recovery.simpler.effort, 15);
  assert(!recovery.swaps.includes('slot-1') && !recovery.swaps.includes('slot-3') && !recovery.swaps.includes('slot-5'), 'only swaps that fit both dates');
  assert(recovery.swaps.includes('slot-2'));
  assert.deepEqual(recovery.leftovers, []);
  assert.equal(ui.recoveryOptions(today, 'plan-week', 'slot-2').simpler, null, 'no invented simpler version');
  const simpler = ui.previewChoice(today, 'plan-week', 'slot-0', { kind: 'simpler' });
  assert.deepEqual(simpler.changes.map((item) => item.slotId), ['slot-0'], 'a simpler version keeps its leftovers');
  const swapped = ui.previewChoice(today, 'plan-week', 'slot-0', { kind: 'swap', slotId: 'slot-2' });
  assert.deepEqual(swapped.changes.map((item) => item.slotId), ['slot-0', 'slot-2', 'slot-1']);
  assert.equal(confirmPreview(today, swapped).ok, true);
  assert.deepEqual([slotOn(today, 0).mealId, slotOn(today, 2).mealId], ['lemon-chicken', 'fajitas']);

  const lots = createDemoState();
  ui.completeSlot(lots, slotOn(lots, 0));
  recordFeedback(lots, 'plan-week', 'slot-0', ['accepted', 'accepted', 'accepted'], 20, true);
  assert.deepEqual(ui.recoveryOptions(lots, 'plan-week', 'slot-2').leftovers, [], 'reserved leftovers are not offered twice');
  assert.equal(confirmPreview(lots, previewMealChange(lots, 'plan-week', 'slot-1', 'chili')).ok, true);
  assert.deepEqual(ui.recoveryOptions(lots, 'plan-week', 'slot-2').leftovers, ['slot-0'], 'released leftovers can be used');
  assert.equal(confirmPreview(lots, ui.previewChoice(lots, 'plan-week', 'slot-2', { kind: 'leftovers', slotId: 'slot-0' })).ok, true);
  assert.equal(slotOn(lots, 2).sourceId, 'slot-0');

  const failed = createDemoState();
  ui.completeSlot(failed, slotOn(failed, 0));
  recordFeedback(failed, 'plan-week', 'slot-0', ['accepted', 'accepted', null], 20, false);
  assert.deepEqual(ui.futureLeftoverOptions(mealIn(failed, 'fajitas')), ['stop', '1.5', '2']);
  const twice = structuredClone(failed);
  slotOn(twice, 2).mealId = 'fajitas';
  assert(groceryEffect(twice, ui.previewFailedLeftovers(twice, 'plan-week', 'slot-1', 'chili', '2')).added.some((item) => item.name === '1000 g chicken breast'), 'the review shows larger batches already planned');
  const half = ui.previewFailedLeftovers(failed, 'plan-week', 'slot-1', 'chili', null);
  assert.equal(confirmPreview(failed, half).ok, false, 'the future choice is required');
  assert.equal(slotOn(failed, 1).sourceId, 'slot-0', 'nothing is saved by halves');
  assert.equal(confirmPreview(failed, ui.previewFailedLeftovers(failed, 'plan-week', 'slot-1', 'chili', '1.5')).ok, true);
  assert.equal(mealIn(failed, 'fajitas').multiplier, 1.5);
  assert.equal(slotOn(failed, 1).mealId, 'chili');
  assert(groceryItems(failed).some((item) => item.name === '500 g chicken breast'), 'food already cooked keeps its record');
  assert.equal(confirmPreview(failed, previewMealChange(failed, 'plan-week', 'slot-2', 'fajitas')).ok, true);
  assert(groceryItems(failed).some((item) => item.name === '750 g chicken breast'), 'future cooking uses the larger amount');
  assert(groceryItems(failed).some((item) => item.name === '3 peppers' && item.manual), 'an amount we cannot scale is marked');
  assert.deepEqual(ui.futureLeftoverOptions({ ...mealIn(failed, 'fajitas'), multiplier: 2 }), ['stop']);
  assert.deepEqual(ui.futureLeftoverOptions({ ingredients: [], leftovers: true }), ['stop'], 'name-only meals can only stop');
});

change('3 shopping for real trips', () => {
  const shop = createDemoState();
  shop.plans[0].confirmed = true;
  const groups = () => ui.groceryGroups(shop, 'plan-week');
  const oil = groups().find((group) => /olive oil/.test(group.name));
  assert.equal(oil.name, '6 tbsp olive oil');
  assert.deepEqual(oil.lines.map((line) => line.name), ['2 tbsp olive oil', '2 tbsp olive oil', '2 tbsp olive oil']);
  assert.equal(new Set(oil.lines.map((line) => line.slotId)).size, 3);
  assert(groups().filter((group) => /onion/.test(group.name)).every((group) => group.lines.length === 1), 'lines without a measured unit stay separate');
  assert.equal(ui.groupLines([{ id: 'a', name: '2 tbsp soy sauce' }, { id: 'b', name: '2 tsp soy sauce' }]).length, 2, 'different units stay separate');
  assert.equal(ui.setShoppingItem(shop, 'plan-week', groups()[0].id, 'checked').ok, true);
  const confirmShop = () => confirmPreview(shop, { type: 'shopping', planId: 'plan-week', expectedRevision: shop.revision });
  assert.equal(confirmShop().ok, true);
  const list = shop.plans[0].shopping;
  assert.equal(list.history.length, 1);
  const first = structuredClone(list.history[0]);
  assert.equal(ui.setShoppingItem(shop, 'plan-week', groups()[1].id, 'checked').ok, true, 'a partial shop stays open');
  assert.equal(list.confirmed, false, 'new checks need another confirmation');
  assert.equal(confirmShop().ok, true);
  assert.equal(list.history.length, 2);
  assert.deepEqual(list.history[0], first, 'the earlier confirmation is unchanged');
  assert(Object.isFrozen(list.history[0]));
  ui.setShoppingItem(shop, 'plan-week', oil.id, 'unavailable');
  assert.deepEqual(ui.affectedByUnavailable(shop, 'plan-week').map((item) => item.slotId), ['slot-2', 'slot-4', 'slot-6']);
  assert(!ui.replacementOptions(shop, 'plan-week', 'slot-2').some((option) => option.mealId === 'pea-tomato-couscous'), 'a replacement cannot use the unavailable ingredient');
  ui.setShoppingItem(shop, 'plan-week', oil.id, 'open');
  assert.deepEqual(ui.affectedByUnavailable(shop, 'plan-week'), [], 'unavailable can be undone');
});

change('4 conflict comparison', () => {
  const clash = createDemoState();
  clash.plans[0].confirmed = true;
  const before = clash.revision;
  ui.startConflict(clash);
  assert.equal(clash.revision, before + 1, 'the other household change is already saved');
  const rows = ui.conflictRows(clash);
  const dinner = rows.find((row) => row.field === 'Dinner');
  assert.equal(dinner.date, '2026-10-08');
  assert.equal(dinner.by, 'Robin');
  assert.equal(new Set([dinner.before, dinner.household, dinner.mine]).size, 3, 'both versions and the starting point are concrete');
  assert(rows.some((row) => row.field === 'Cooking availability' && !row.mine), 'a change only they made is shown');
  const kept = structuredClone(clash.plans);
  assert.equal(confirmPreview(clash, { ...ui.reapplyDraft(clash), expectedRevision: before }).ok, false, 'the old revision cannot save');
  assert.deepEqual(clash.plans, kept);
  const fresh = ui.reapplyDraft(clash);
  assert.equal(fresh.expectedRevision, clash.revision);
  assert(clash.conflict, 'previewing keeps the draft');
  assert.equal(confirmPreview(clash, fresh).ok, true);
  assert.equal(clash.conflict, null);
  assert.equal(slotOn(clash, 3).mealId, 'chickpea-spinach-curry');
  assert.equal(slotOn(clash, 2).capacity, 'quick', 'their other change stays');
  const theirs = createDemoState();
  ui.startConflict(theirs);
  const household = structuredClone(theirs.plans);
  assert.equal(ui.keepHousehold(theirs).ok, true);
  assert.deepEqual(theirs.plans, household);
  assert.equal(theirs.conflict, null);
});

change('5 household and recipe upkeep', () => {
  const home = createDemoState();
  home.plans[0].confirmed = true;
  ui.completeSlot(home, slotOn(home, 0));
  recordFeedback(home, 'plan-week', 'slot-0', ['accepted', 'accepted', 'rejected'], 20, true);
  const [alex, , lee] = home.diners;
  assert.equal(ui.renameDiner(home, lee.id, 'Leigh').ok, true);
  assert.equal(home.diners[2].name, 'Leigh');
  assert.equal(ui.renameDiner(home, lee.id, ' ').ok, false);
  assert.equal(ui.removeDiner(home, lee.id).ok, true);
  assert.deepEqual(slotOn(home, 0).record.diners, ['Alex', 'Robin', 'Lee'], 'recorded dinners keep who was there');
  assert.equal(ui.removeDiner(home, alex.id).ok, true);
  assert.equal(home.restrictions.length, 1, 'removing a diner does not drop a hard restriction');
  assert.equal(home.restrictions[0].dinerId, null);
  assert.equal(home.members.length, 2, 'members are separate from diners');

  const limits = createDemoState();
  assert.equal(ui.saveRestriction(limits, { id: limits.restrictions[0].id, label: 'Dairy- and nut-free', dinerId: null }).ok, true);
  assert(limits.meals.every((meal) => !meal.safe), 'an edited restriction clears assertions');
  assert(ui.slotIssues(limits, 'plan-week', 'slot-0').some((issue) => issue.kind === 'compatibility'));
  assert.equal(ui.dinnersNeedingReview(limits).length, 6, 'takeout is not reviewed');
  assert.equal(ui.removeRestriction(limits, limits.restrictions[0].id).ok, true);
  assert.equal(limits.restrictions.length, 0);
  assert(!eligible(limits, mealIn(limits, 'soup'), slotOn(limits, 2)), 'removing a restriction confirms nothing');

  const access = createDemoState();
  assert.equal(ui.inviteMember(access, 'sam@example.test').ok, true);
  assert.equal(ui.inviteMember(access, 'SAM@example.test').ok, false, 'one pending invitation per address');
  assert.equal(ui.cancelInvitation(access, access.invitations.at(-1).id).ok, true);
  assert(!access.invitations.some((item) => item.email === 'sam@example.test'));
  const creator = access.members.find((member) => member.role === 'creator');
  const robin = access.members.find((member) => member.role === 'member');
  assert.equal(ui.revokeMember(access, creator.id).ok, false, 'the creator cannot be revoked');
  access.actorId = robin.id;
  assert.equal(ui.revokeMember(access, robin.id).ok, false, 'only the creator can revoke');
  access.actorId = creator.id;
  assert.equal(ui.revokeMember(access, robin.id).ok, true);
  assert(access.diners.some((diner) => diner.name === 'Robin'), 'revoking a member keeps the diner');

  const book = createDemoState();
  book.plans[0].confirmed = true;
  ui.completeSlot(book, slotOn(book, 0));
  const fields = (meal, edits = {}) => ({ name: meal.name, effort: String(meal.effort ?? ''), cook: String(meal.cook ?? ''), serves: String(meal.serves ?? ''), ingredients: meal.ingredients.join('\n'), steps: meal.steps.join('\n'), handsOff: !!meal.handsOff, leftovers: !!meal.leftovers, ...edits });
  const bad = ui.updateMeal(book, 'lemon-chicken', fields(mealIn(book, 'lemon-chicken'), { name: '', effort: '-4', ingredients: '' }));
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['effort', 'ingredients', 'name']);
  assert.equal(mealIn(book, 'lemon-chicken').name, 'Lemon chicken & rice');
  assert.equal(ui.updateMeal(book, 'lemon-chicken', fields(mealIn(book, 'lemon-chicken'), { cook: '20' })).ok, true);
  assert.equal(mealIn(book, 'lemon-chicken').safe, true, 'timing does not affect compatibility');
  const rice = ui.groceryGroups(book, 'plan-week').find((group) => group.name === '200 g rice');
  ui.setShoppingItem(book, 'plan-week', rice.id, 'checked');
  assert.equal(ui.updateMeal(book, 'lemon-chicken', fields(mealIn(book, 'lemon-chicken'), { ingredients: '450 g chicken thighs\n150 ml cream' })).ok, true);
  assert.equal(mealIn(book, 'lemon-chicken').safe, false);
  assert.deepEqual(book.plans[0].shopping.checkedItems, [], 'a check never moves to a different ingredient');
  assert(ui.slotIssues(book, 'plan-week', 'slot-2').some((issue) => issue.kind === 'compatibility'));
  ui.updateMeal(book, 'fajitas', fields(mealIn(book, 'fajitas'), { ingredients: '1 kg tofu' }));
  assert(slotOn(book, 0).record.ingredients.includes('500 g chicken breast'), 'completed history keeps its evidence');
  assert(!groceryItems(book).some((item) => item.name === '1 kg tofu'));
  assert.equal(ui.updateMeal(book, 'sandwiches', fields(mealIn(book, 'sandwiches'), { handsOff: true })).ok, false, 'slow cooker needs recipe details');
  assert.equal(ui.updateMeal(book, 'sandwiches', fields(mealIn(book, 'sandwiches'), { effort: '10', ingredients: '6 rolls', steps: 'Fill the rolls.' })).ok, true);
  mealIn(book, 'sandwiches').safe = true;
  assert(eligible(book, mealIn(book, 'sandwiches'), { capacity: 'quick' }), 'a name-only meal can gain details');
});

// Defects found by the reviews of e39ff6d.
const confirmTrip = (state) => confirmPreview(state, { type: 'shopping', planId: 'plan-week', expectedRevision: state.revision });
const groupNamed = (state, name) => ui.groceryGroups(state, 'plan-week').find((group) => group.name === name);
const lineOn = (state, slotId, name) => groceryItems(state).find((item) => item.slotId === slotId && item.name === name);
const mark = (state, name, status) => ui.setShoppingItem(state, 'plan-week', groupNamed(state, name).id, status);

change('R1 food that moves keeps its marks', () => {
  const s = createDemoState();
  mark(s, '450 g chicken thighs', 'checked');
  mark(s, '200 g green beans', 'checked');
  mark(s, '1 bunch basil', 'unavailable');
  confirmTrip(s);
  const swap = ui.previewChoice(s, 'plan-week', 'slot-2', { kind: 'swap', slotId: 'slot-6' });
  const effect = groceryEffect(s, swap);
  assert.deepEqual([effect.added, effect.removed], [[], []], 'a swap adds and removes nothing');
  assert(effect.retained.some((item) => item.name === '450 g chicken thighs' && item.slotId === 'slot-6'));
  assert.equal(confirmPreview(s, swap).ok, true);
  const { shopping } = s.plans[0];
  assert(shopping.checkedItems.includes(lineOn(s, 'slot-6', '450 g chicken thighs').id), 'the check follows the food');
  assert.equal(shopping.checkedItems.length, 2);
  assert.equal(shopping.unavailable.length, 1);
  assert.equal(shopping.confirmed, true, 'the same food needs no new confirmation');
  const scaled = createDemoState();
  Object.assign(mealIn(scaled, 'fajitas'), { multiplier: 1.5 });
  mark(scaled, '3 peppers', 'checked');
  assert.equal(confirmPreview(scaled, ui.previewChoice(scaled, 'plan-week', 'slot-0', { kind: 'simpler' })).ok, true);
  assert.equal(scaled.plans[0].shopping.checkedItems.length, 1);
});

change('R2 bought perishables need acknowledgement', () => {
  const s = createDemoState();
  mark(s, '450 g chicken thighs', 'checked');
  mark(s, '200 g rice', 'checked');
  const away = () => previewMealChange(s, 'plan-week', 'slot-2', 'soup');
  assert.deepEqual(ui.perishableRisks(s, away()), [], 'unconfirmed checks are provisional');
  confirmTrip(s);
  assert.deepEqual(ui.perishableRisks(s, away()).map((item) => item.name), ['450 g chicken thighs'], 'dry food is not listed');
  const refused = confirmPreview(s, away());
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /already bought/i);
  assert.equal(slotOn(s, 2).mealId, 'lemon-chicken');
  assert.deepEqual(ui.perishableRisks(s, ui.previewChoice(s, 'plan-week', 'slot-2', { kind: 'swap', slotId: 'slot-6' })), [], 'moved food is still used');
  assert.equal(confirmPreview(s, { ...away(), perishableAcknowledged: true }).ok, true);
  const less = createDemoState();
  mark(less, '500 g chicken breast', 'checked');
  confirmTrip(less);
  assert.deepEqual(ui.perishableRisks(less, previewMealChange(less, 'plan-week', 'slot-0', 'stir-fry')).map((item) => item.name), ['500 g chicken breast'], 'a smaller amount counts');
  assert(!ui.isPerishable('500 ml chicken stock') && !ui.isPerishable('2 cans chopped tomatoes') && ui.isPerishable('3 salmon fillets'));
});

change('R3 variety is judged on fitting meals', () => {
  const start = '2026-10-12';
  const all = (capacity) => nights(start, Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i, { capacity }])));
  const s = createDemoState();
  s.meals = s.meals.filter((meal) => ['chili', 'soup', 'salmon'].includes(meal.id));
  const only = ui.buildWeek(s, start, all('hands-off'));
  assert.equal(only.kind, 'guidance');
  assert.match(only.nextStep, /Slow-cooker chili/);
  assert.equal(ui.buildWeek(s, start, all('quick')).kind, 'plan', 'repeats stay possible with two or more');
});

change('R4 partly checked rows', () => {
  const s = createDemoState();
  const oil = lineOn(s, 'slot-2', '2 tbsp olive oil');
  s.plans[0].shopping.checkedItems = [oil.id];
  const status = () => ui.groupStatus(groupNamed(s, '6 tbsp olive oil').lines);
  assert.equal(status(), 'Partly checked');
  confirmTrip(s);
  assert.equal(ui.groupStatus(ui.groupLines(s.plans[0].shopping.history[0]).find((group) => group.name === '6 tbsp olive oil').lines), 'Partly checked');
  mark(s, '6 tbsp olive oil', 'unavailable');
  assert.deepEqual(s.plans[0].shopping.checkedItems, [oil.id], 'bought lines stay bought');
  assert.deepEqual(ui.affectedByUnavailable(s, 'plan-week').map((item) => item.slotId), ['slot-4', 'slot-6']);
  mark(s, '6 tbsp olive oil', 'open');
  assert.deepEqual([s.plans[0].shopping.checkedItems, s.plans[0].shopping.unavailable], [[oil.id], []]);
  mark(s, '200 g rice', 'checked');
  mark(s, '200 g rice', 'unavailable');
  mark(s, '200 g rice', 'open');
  assert.equal(ui.groupStatus(groupNamed(s, '200 g rice').lines), 'Checked', 'undo restores the earlier check');
});

change('R5 conflict shows the current household value', () => {
  const s = createDemoState();
  ui.startConflict(s);
  changeCapacity(s, 'plan-week', 'slot-2', 'normal', s.revision);
  confirmPreview(s, previewMealChange(s, 'plan-week', 'slot-3', 'chili'));
  const [availability, dinner] = ui.conflictRows(s);
  assert.deepEqual([availability.household, availability.by], ['Hands-on', null]);
  assert.deepEqual([dinner.household, dinner.by], ['Slow-cooker chili', null]);
  assert.equal(dinner.changedSince, true);
});

change('R8 unavailable ingredients are remembered', () => {
  const s = createDemoState();
  mark(s, '200 g green beans', 'unavailable');
  mealIn(s, 'beans').ingredients.push('100 g green beans');
  const offered = () => ui.replacementOptions(s, 'plan-week', 'slot-2').some((item) => item.mealId === 'beans');
  assert.equal(confirmPreview(s, previewMealChange(s, 'plan-week', 'slot-2', 'soup')).ok, true);
  assert.equal(offered(), false);
  const [missing] = ui.rememberedUnavailable(s, 'plan-week');
  assert.equal(missing.name, 'green beans');
  assert.equal(ui.clearUnavailable(s, 'plan-week', missing.key).ok, true);
  assert.equal(offered(), true);
});

change('R9 larger batches only where they work', () => {
  const s = createDemoState();
  assert.deepEqual(ui.futureLeftoverOptions({ ...mealIn(s, 'fajitas'), leftovers: false }), ['stop']);
});

change('R10 reasons follow removed links', () => {
  const s = createDemoState();
  const start = '2026-10-12';
  const { planId } = ui.saveDraftWeek(s, ui.buildWeek(s, start, nights(start)));
  const plan = s.plans.find((item) => item.id === planId);
  const target = plan.slots.find((slot) => slot.sourceId);
  const source = plan.slots.find((slot) => slot.id === target.sourceId);
  assert.match(source.reason, /extra dinner/);
  assert.equal(confirmPreview(s, previewMealChange(s, planId, target.id, 'takeout')).ok, true);
  assert.doesNotMatch(source.reason, /extra dinner/);
  assert.match(source.reason, /hands-on/);
});

change('R11 fractional amounts match', () => {
  for (const line of ['1/2 cup olive oil', '1 1/2 cups olive oil', '½ cup olive oil', '1½ tbsp olive oil', '0.5 cup Olive oil']) assert.equal(ui.ingredientKey(line), 'olive oil', line);
  const s = createDemoState();
  mealIn(s, 'soup').ingredients.push('1/2 cup olive oil');
  mark(s, '6 tbsp olive oil', 'unavailable');
  assert(!ui.replacementOptions(s, 'plan-week', 'slot-2').some((item) => item.mealId === 'soup'));
});

change('R12 takeout is not corrected to takeout', () => {
  const s = createDemoState();
  ui.completeSlot(s, slotOn(s, 5));
  assert.throws(() => previewCorrection(s, 'plan-week', 'slot-5'), /already recorded as takeout/i);
});

change('R13 repeats are never preselected', () => {
  const s = createDemoState();
  slotOn(s, 2).mealId = 'chickpea-spinach-curry';
  slotOn(s, 4).mealId = 'chicken-white-bean-stew';
  const preview = previewMealChange(s, 'plan-week', 'slot-0', 'stir-fry');
  assert.equal(preview.changes[1].after, null);
  assert.equal(confirmPreview(s, preview).ok, false);
  assert.equal(ui.defaultReplacement(s, 'plan-week', 'slot-1'), null);
});

change('R14 recorded effort decides quick nights', () => {
  const s = createDemoState();
  const quick = { capacity: 'quick' };
  Object.assign(slotOn(s, 2), { completed: true, activeEffortMinutes: 40 });
  assert.equal(eligible(s, mealIn(s, 'lemon-chicken'), quick), false);
  Object.assign(slotOn(s, 4), { completed: true, mealId: 'roast-vegetable-lasagne', activeEffortMinutes: 20 });
  assert.equal(eligible(s, mealIn(s, 'roast-vegetable-lasagne'), quick), true);
  s.meals = s.meals.filter((meal) => ['roast-vegetable-lasagne', 'soup'].includes(meal.id));
  const start = '2026-10-12';
  const week = ui.buildWeek(s, start, nights(start, { 0: { capacity: 'quick' }, 1: { capacity: 'quick' } }));
  assert.match(week.slots.find((slot) => slot.mealId === 'roast-vegetable-lasagne').reason, /20 min hands-on.*recorded/);
});

change('R16 larger amounts are shown first', () => {
  const amounts = ui.batchAmounts(mealIn(createDemoState(), 'fajitas'), '1.5');
  assert.deepEqual(amounts[0], { before: '500 g chicken breast', after: '750 g chicken breast', manual: false });
  assert.deepEqual(amounts[1], { before: '3 peppers', after: '3 peppers', manual: true });
});

// Defects found by the re-review of b5fab4f.
change('S1 a varied week is found when one exists', () => {
  const start = '2026-10-12';
  const week = (ids, capacities, setup = () => {}) => {
    const s = createDemoState();
    s.meals = s.meals.filter((meal) => ids.includes(meal.id));
    setup(s);
    return ui.buildWeek(s, start, nights(start, Object.fromEntries(Array.from({ length: 7 }, (_, i) => [i, capacities[i] ? { capacity: capacities[i] } : { takeout: true }]))));
  };
  const cooked = (result) => result.slots?.filter((slot) => slot.mealId !== 'takeout').map((slot) => slot.mealId);
  assert.deepEqual(cooked(week(['chili', 'soup'], ['normal', 'hands-off'])), ['soup', 'chili']);
  assert.deepEqual(cooked(week(['chili', 'soup'], ['hands-off', 'normal'])), ['chili', 'soup']);
  assert.deepEqual(cooked(week(['chili', 'soup', 'salmon'], ['normal', 'normal', 'hands-off'])).at(-1), 'chili');
  assert(!cooked(week(['chili', 'soup', 'salmon'], ['normal', 'normal', 'hands-off'])).slice(0, 2).includes('chili'), 'the only hands-off fit is kept for that night');
  const liked = (s) => Object.assign(slotOn(s, 3), { completed: true, feedback: ['accepted'] });
  assert.deepEqual(cooked(week(['chili', 'fajitas'], ['normal', 'normal'], liked)), ['fajitas', 'fajitas'], 'an extra dinner can cover the second night');
  assert.equal(week(['chili', 'soup'], ['hands-off', 'hands-off']).kind, 'guidance', 'one fitting meal is still refused');
  assert.equal(week(createDemoState().meals.map((meal) => meal.id).filter((id) => !['chili', 'chickpea-spinach-curry', 'chicken-white-bean-stew', 'fajitas'].includes(id)), ['normal', 'normal', 'normal', 'normal', 'normal', 'normal', 'hands-off']).kind, 'guidance', 'a night nothing fits still ends promptly');
});

change('S3 unavailable ingredients keep their wording', () => {
  const s = createDemoState();
  mealIn(s, 'chili').ingredients.push('1/2 cup Smoked olives');
  mark(s, '2 cans chopped tomatoes', 'unavailable');
  mark(s, '1/2 cup Smoked olives', 'unavailable');
  assert.equal(confirmPreview(s, previewMealChange(s, 'plan-week', 'slot-3', 'takeout')).ok, true);
  mealIn(s, 'chili').ingredients = ['1 onion'];
  assert.deepEqual(ui.rememberedUnavailable(s, 'plan-week').map((item) => item.name), ['cans chopped tomatoes', 'Smoked olives']);
});

change('S4 recorded effort lets a name-only meal fit', () => {
  const s = createDemoState();
  const meal = Object.assign(mealIn(s, 'sandwiches'), { safe: true });
  assert.equal(eligible(s, meal, { capacity: 'quick' }), false, 'unknown effort');
  Object.assign(slotOn(s, 2), { mealId: 'sandwiches', completed: true, activeEffortMinutes: 20 });
  assert.equal(eligible(s, meal, { capacity: 'quick' }), true);
  assert.equal(eligible(s, meal, { capacity: 'hands-off' }), false);
  slotOn(s, 2).activeEffortMinutes = 31;
  assert.equal(eligible(s, meal, { capacity: 'quick' }), false);
});

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('Prototype checks pass: week creation, chosen replacements, shopping trips, conflict comparison, household and recipe upkeep, Today selection, unchanged source, plan-scoped shopping, repair groceries/history, feedback, readiness, stale previews, and correction context.');
