const paths = {
  plan: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M7 14h3m4 0h3M7 17h3"/>',
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>',
  shop: '<path d="m4 8 2 12h12l2-12H4Zm4 0 4-6 4 6M9 12v4m6-4v4"/>',
  recipes: '<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1m0-15c3-2 6-2 9-1v15c-3-1-6-1-9 1V5Z"/>',
  household: '<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  link: '<path d="m10 13 4-4m-6 8-2 2a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0m2-1 2-2a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  alert: '<path d="m12 3 10 18H2L12 3Zm0 6v5m0 3v.1"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] ?? paths.recipes}</svg>`;
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const btn = (label, action, variant = 'primary', attrs = '') => `<button type="button" class="button ${variant}" data-action="${action}" ${attrs}>${label}</button>`;

const sampleMeals = [
  { id: 'fajitas', name: 'Chicken fajitas', category: 'Chicken', effort: 25, cook: 15, serves: 4, leftovers: true, safe: true, ingredients: ['500 g chicken breast', '3 peppers', '1 onion', '8 tortillas', '2 tsp smoked paprika', '1 lime'], steps: ['Slice the chicken and vegetables. Mix the paprika with a little oil.', 'Cook the chicken until cooked through. Reserve plain portions before combining, if needed.', 'Cook the peppers and onion. Warm the tortillas and serve with lime.', 'Set aside the household-confirmed extra dinner portion for the linked leftover night.'], simpler: { name: 'Sheet-pan version', effort: 15, cook: 25, ingredients: ['500 g chicken breast', '3 peppers', '1 onion', '8 tortillas', '2 tsp smoked paprika', '1 lime'], steps: ['Slice the chicken and vegetables and spread them on a tray with the paprika and a little oil.', 'Roast until the chicken is cooked through and the vegetables are tender.', 'Warm the tortillas and serve with lime. Set aside the extra dinner portion.'] } },
  { id: 'lemon-chicken', name: 'Lemon chicken & rice', category: 'Chicken', effort: 30, cook: 25, serves: 3, safe: true, ingredients: ['450 g chicken thighs', '200 g rice', '1 lemon', '200 g green beans', '2 tbsp olive oil'], steps: ['Put the rice on to cook. Trim the beans and zest the lemon.', 'Season and cook the chicken until cooked through, using the lemon and olive oil.', 'Steam the beans. Serve the chicken over the rice with lemon wedges.'] },
  { id: 'chili', name: 'Slow-cooker chili', category: 'Hands-off', effort: 15, cook: 360, serves: 4, handsOff: true, safe: true, ingredients: ['400 g beef mince', '2 cans kidney beans', '2 cans chopped tomatoes', '1 onion', '2 tsp cumin'], steps: ['Brown the mince and drain if needed. Chop the onion.', 'Add the ingredients to the slow cooker and stir.', 'Use your appliance guidance to cook until the meat is safely cooked through and the vegetables are tender.', 'The sample household has confirmed it can start this recipe before the hands-off window.'] },
  { id: 'tomato-pasta', name: 'Pasta with roasted tomatoes', category: 'Vegetables', effort: 20, cook: 25, serves: 3, safe: true, ingredients: ['300 g pasta', '500 g tomatoes', '3 garlic cloves', '2 tbsp olive oil', '1 bunch basil'], steps: ['Roast the tomatoes and garlic with the olive oil until soft.', 'Cook the pasta. Keep a little cooking water.', 'Toss the pasta with the tomatoes and basil, adding cooking water as needed.'] },
  { id: 'salmon', name: 'Salmon traybake', category: 'Fish', effort: 15, cook: 25, serves: 3, safe: true, ingredients: ['3 salmon fillets', '600 g potatoes', '200 g broccoli', '1 lemon', '2 tbsp olive oil'], steps: ['Cut the potatoes into small pieces and roast with olive oil.', 'Add the broccoli, then the salmon and lemon.', 'Cook until the salmon is cooked through and the potatoes are tender.'] },
  { id: 'meatballs', name: 'Meatballs & tomato sauce', category: 'Beef', effort: 30, cook: 25, serves: 3, safe: true, ingredients: ['400 g beef mince', '1 can chopped tomatoes', '300 g pasta', '1 onion'], steps: ['Shape and cook the meatballs until cooked through.', 'Simmer the chopped onion and tomatoes into a sauce.', 'Cook the pasta and serve everything together.'] },
  { id: 'stir-fry', name: 'Ginger chicken stir-fry', category: 'Chicken', effort: 20, cook: 12, serves: 3, safe: true, ingredients: ['450 g chicken breast', '1 broccoli', '1 piece ginger', '200 g rice', '2 tbsp soy sauce'], steps: ['Prepare the rice and slice the chicken and vegetables.', 'Stir-fry the chicken until cooked through; add the vegetables and ginger.', 'Add the soy sauce and serve with rice.'] },
  { id: 'beans', name: 'Bean & sweet potato bowls', category: 'Vegetables', effort: 20, cook: 30, serves: 3, safe: true, ingredients: ['2 sweet potatoes', '1 can black beans', '200 g rice', '1 lime'], steps: ['Roast the cubed sweet potato and cook the rice.', 'Warm the beans and season to your household’s preference.', 'Serve in bowls with lime.'] },
  { id: 'soup', name: 'Tomato & lentil soup', category: 'Vegetables', effort: 15, cook: 30, serves: 3, safe: true, ingredients: ['150 g red lentils', '2 cans chopped tomatoes', '1 onion', '600 ml vegetable stock'], steps: ['Soften the chopped onion in a pan.', 'Add the lentils, tomatoes and stock.', 'Simmer until the lentils are tender, then adjust the consistency.'] },
  { id: 'tacos', name: 'Fish tacos', category: 'Fish', effort: 25, cook: 15, serves: 3, safe: true, ingredients: ['450 g white fish', '6 tortillas', '1 lime', '1 small cabbage'], steps: ['Shred the cabbage and cut the lime.', 'Cook the fish until cooked through and warm the tortillas.', 'Serve with the cabbage and lime.'] },
  { id: 'alfredo', name: 'Creamy mushroom pasta', category: 'Vegetables', effort: 25, cook: 20, serves: 3, safe: false, ingredients: ['300 g pasta', '250 g mushrooms', '150 ml cream'], steps: ['Cook the pasta and sauté the mushrooms.', 'Add the cream and combine with the pasta.', 'Review compatibility before this recipe is used for anyone with a hard restriction.'] },
  // Illustrative household recipes; compatibility and start-ahead notes are sample assertions.
  { id: 'chickpea-spinach-curry', name: 'Slow-cooker chickpea & spinach curry', category: 'Hands-off', effort: 15, cook: 300, serves: 4, handsOff: true, safe: true, ingredients: ['2 cans chickpeas', '1 can coconut milk', '1 can chopped tomatoes', '1 onion', '2 tbsp mild curry paste', '150 g spinach'], steps: ['Drain the chickpeas and chop the onion.', 'Add the chickpeas, coconut milk, tomatoes, onion and curry paste to the slow cooker; stir.', 'Use appliance guidance to cook until the onion is tender. Stir in the spinach near the end until wilted.', 'The sample household has confirmed it can start this recipe before the hands-off window.'] },
  { id: 'chicken-white-bean-stew', name: 'Slow-cooker chicken & white-bean stew', category: 'Hands-off', effort: 15, cook: 360, serves: 4, handsOff: true, safe: true, ingredients: ['500 g chicken thighs', '2 cans white beans', '2 carrots', '1 onion', '500 ml chicken stock', '1 tsp dried thyme'], steps: ['Drain the beans, chop the carrots and onion, and trim the chicken.', 'Put everything in the slow cooker with the stock and thyme.', 'Use appliance guidance to cook until the chicken is safely cooked through and the vegetables are tender; shred the chicken before serving.', 'The sample household has confirmed it can start this recipe before the hands-off window.'] },
  { id: 'egg-fried-rice', name: 'Egg & vegetable fried rice', category: 'Vegetables', effort: 15, cook: 10, serves: 3, safe: true, ingredients: ['300 g ready-to-heat rice', '4 eggs', '300 g frozen mixed vegetables', '2 tbsp soy sauce', '1 tbsp vegetable oil'], steps: ['Heat the oil and cook the vegetables until hot.', 'Scramble the eggs in the pan until set.', 'Add the rice and soy sauce; stir-fry until piping hot throughout and serve.'] },
  { id: 'pea-tomato-couscous', name: 'Pea & tomato couscous', category: 'Vegetables', effort: 10, cook: 10, serves: 3, safe: true, ingredients: ['250 g couscous', '250 g cherry tomatoes', '200 g frozen peas', '300 ml vegetable stock', '1 lemon', '2 tbsp olive oil'], steps: ['Bring the stock to a boil and pour it over the couscous; cover until tender.', 'Cook the peas until hot and halve the tomatoes.', 'Fluff the couscous with the oil and lemon juice, then fold in the peas and tomatoes.'] },
  { id: 'roast-vegetable-lasagne', name: 'Roast vegetable lasagne', category: 'Vegetables', effort: 45, cook: 45, serves: 4, safe: true, ingredients: ['1 aubergine', '2 courgettes', '2 peppers', '9 dairy-free lasagne sheets', '700 g tomato passata', '500 ml dairy-free white sauce', '2 tbsp olive oil'], steps: ['Chop the vegetables and roast with olive oil until tender.', 'Layer the passata, vegetables, lasagne sheets and dairy-free white sauce in a baking dish.', 'Bake until the pasta is tender and the top is browned; rest briefly before serving.'] },
  { id: 'creamy-slow-cooker-chicken', name: 'Creamy slow-cooker chicken', category: 'Hands-off', effort: 20, cook: 360, serves: 4, handsOff: true, safe: false, ingredients: ['500 g chicken thighs', '1 onion', '250 g mushrooms', '300 ml chicken stock', '150 ml cream'], steps: ['Chop the onion and mushrooms and trim the chicken.', 'Add the chicken, vegetables and stock to the slow cooker.', 'Use appliance guidance to cook until the chicken is safely cooked through; stir in the cream near the end and heat through.', 'This illustrative recipe still needs household compatibility review because it contains dairy.'] },
  { id: 'sandwiches', name: 'Sandwich night', category: 'Name-only', safe: false, ingredients: [], steps: [] },
];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const utc = (date) => new Date(`${date}T00:00:00Z`);
export function addDays(date, days) {
  const next = utc(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}
const fullDay = (date) => DAY_NAMES[utc(date).getUTCDay()];
const shortDay = (date) => fullDay(date).slice(0, 3);
const dayMonth = (date) => `${utc(date).getUTCDate()} ${MONTHS[utc(date).getUTCMonth()]}`;
const longDate = (date) => `${fullDay(date)}, ${dayMonth(date)}`;
export function weekLabel(start) {
  const end = addDays(start, 6);
  if (start.slice(0, 4) !== end.slice(0, 4)) return `${dayMonth(start)} ${start.slice(0, 4)}–${dayMonth(end)} ${end.slice(0, 4)}`;
  return start.slice(0, 7) === end.slice(0, 7) ? `${utc(start).getUTCDate()}–${dayMonth(end)}` : `${dayMonth(start)}–${dayMonth(end)}`;
}
const emptyShopping = () => ({ confirmed: false, checkedItems: [], unavailable: [], snapshot: null, history: [] });

export function createDemoState() {
  const start = '2026-10-05';
  const ids = ['fajitas', 'fajitas', 'lemon-chicken', 'chili', 'tomato-pasta', 'takeout', 'salmon'];
  return {
    meals: structuredClone(sampleMeals),
    diners: ['Alex', 'Robin', 'Lee'].map((name, i) => ({ id: `diner-${i}`, name })),
    restrictions: [{ id: 'restriction-0', label: 'Dairy-free', dinerId: 'diner-0' }],
    members: [{ id: 'member-0', name: 'Alex', email: 'alex@example.test', role: 'creator' }, { id: 'member-1', name: 'Robin', email: 'robin@example.test', role: 'member' }],
    invitations: [{ id: 'invitation-0', email: 'jo@example.test' }], actorId: 'member-0',
    plans: [{ id: 'plan-week', name: weekLabel(start), confirmed: false, slots: ids.map((mealId, i) => ({ id: `slot-${i}`, day: shortDay(addDays(start, i)), date: addDays(start, i), mealId, capacity: i === 1 || i === 3 ? 'hands-off' : i === 0 ? 'quick' : 'normal', sourceId: i === 1 ? 'slot-0' : null, completed: false, elapsed: null, feedback: null })), shopping: emptyShopping() }],
    selectedPlanId: 'plan-week', revision: 8, nextId: 1, repairs: [], corrections: [], view: 'plan', recipeId: null, recipeVersion: null, query: '', category: 'All',
    saveState: 'saved', conflict: null, access: true, editSlotId: null, editRecipe: false, editing: null, weekDraft: null, recovery: null,
    preview: null, todayChoice: null, sampleDate: start, historyTarget: null, showMealForm: false, showFeedback: false,
    inviteStep: 0, invitation: false, loading: false, largeLibrary: false, message: '',
  };
}
const planFor = (s, planId) => s.plans.find((item) => item.id === planId);
const slotFor = (s, planId, slotId) => planFor(s, planId)?.slots.find((item) => item.id === slotId);
const currentPlan = (s) => planFor(s, s.selectedPlanId);
const shoppingFor = (s, planId = s.selectedPlanId) => planFor(s, planId).shopping;
const mealFor = (s, id) => s.meals.find((item) => item.id === id);
const dinerName = (s, id) => s.diners.find((diner) => diner.id === id)?.name ?? 'Everyone';
// The meal as a slot cooks it: the stored simpler recipe when that version was chosen.
const versionFor = (meal, variant) => meal && variant === 'simpler' ? { ...meal, ...meal.simpler, name: meal.name, version: meal.simpler.name, handsOff: false } : meal;
const blocked = (s) => !s.access ? 'Household access has ended.' : s.saveState === 'pending' ? 'Please wait for the current save before changing anything.' : '';
const saved = (s) => { s.revision += 1; return { ok: true }; };
const refuse = (reason) => ({ ok: false, reason });

export function todaySelection(s) {
  if (s.historyTarget) {
    const plan = planFor(s, s.historyTarget.planId);
    const slot = plan?.slots.find((item) => item.id === s.historyTarget.slotId);
    return slot ? { plan, slot, history: true } : null;
  }
  const matches = s.plans.filter((p) => p.confirmed).flatMap((plan) => plan.slots.filter((slot) => slot.date === s.sampleDate).map((slot) => ({ plan, slot })));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) return matches.find(({ plan, slot }) => plan.id === s.todayChoice?.planId && slot.id === s.todayChoice?.slotId && slot.date === s.todayChoice?.date) ?? null;
  return null;
}
// Recorded hands-on effort for this recipe version outranks the recipe's own estimate.
function recordedEffort(s, meal) {
  const minutes = s.plans.flatMap((plan) => plan.slots).filter((slot) => slot.completed && !slot.sourceId && slot.mealId === meal.id && (slot.variant === 'simpler') === !!meal.version && slot.activeEffortMinutes != null).map((slot) => slot.activeEffortMinutes);
  return minutes.length ? minutes.reduce((total, value) => total + value, 0) / minutes.length : null;
}
const handsOnEffort = (s, meal) => recordedEffort(s, meal) ?? meal.effort;
const effortText = (s, meal) => { const recorded = recordedEffort(s, meal); return recorded === null ? `${meal.effort} min hands-on` : `${Number(recorded.toFixed(1))} min hands-on (average you've recorded)`; };
function fitsCapacity(s, meal, capacity) {
  if (capacity === 'hands-off') return !!meal.handsOff && meal.ingredients.length > 0;
  if (capacity === 'quick') return handsOnEffort(s, meal) <= 30;
  return true;
}
// `safe` is the household's explicit assertion. Removing a restriction never sets it.
export function eligible(s, meal, slot) {
  return !!meal?.safe && fitsCapacity(s, meal, slot.capacity);
}
export function changeCapacity(s, planId, slotId, capacity, expectedRevision) {
  if (!s.access) return { ok: false, reason: 'Household access has ended.' };
  if (s.saveState === 'pending') return { ok: false, reason: 'Please wait for the current save before changing the week.' };
  if (expectedRevision !== s.revision) return { ok: false, reason: 'The household changed. Review this date again.' };
  const slot = slotFor(s, planId, slotId);
  if (!slot) return { ok: false, reason: 'Choose the dinner and plan again.' };
  if (slot.completed) return { ok: false, reason: 'Completed dinners stay fixed. Use a correction instead.' };
  if (!['normal', 'quick', 'hands-off'].includes(capacity)) return { ok: false, reason: 'Choose a valid cooking availability.' };
  if (slot.capacity === capacity) return { ok: true, changed: false };
  slot.capacity = capacity;
  delete slot.reason;
  s.revision++;
  return { ok: true, changed: true };
}

/* Creating a week */
const makesLeftovers = (meal) => !!meal?.leftovers && !meal.leftoversPaused;
function acceptanceScore(s, mealId) {
  const answers = s.plans.flatMap((plan) => plan.slots).filter((slot) => slot.completed && slot.mealId === mealId && slot.feedback?.some((answer) => answer === 'accepted' || answer === 'rejected'));
  return answers.length ? 32 * answers.filter((slot) => !slot.feedback.includes('rejected')).length / answers.length : 16;
}
export function buildWeek(s, start, nights) {
  const excluded = s.meals.filter((meal) => !meal.safe).map((meal) => ({ mealId: meal.id, name: meal.name }));
  const guidance = (title, nextStep) => ({ kind: 'guidance', title, nextStep, excluded, revision: s.revision });
  const meals = s.meals.filter((meal) => meal.safe);
  if (!s.diners.length) return guidance('Who is this week for?', 'Add at least one diner in Household, then preview the week again.');
  if (!meals.length) return guidance('No meals are ready to plan', s.meals.length ? 'Confirm that at least two of your meals fit your hard restrictions, then preview the week again.' : 'Add at least two dinners your household knows, then preview the week again.');
  if (meals.length === 1) return guidance('One more meal is needed', `${meals[0].name} is the only meal ready to plan. Add or confirm another so the week isn't seven of the same dinner.`);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const night = (i) => nights[dates[i]] ?? { capacity: 'normal', takeout: false };
  const fitting = dates.map((_, i) => meals.filter((meal) => eligible(s, meal, { capacity: night(i).capacity })));
  let problem = null;
  let steps = 0;
  const fail = (title, nextStep) => { problem ??= guidance(title, nextStep); return null; };
  // Fills one night, then the rest. A choice that leaves no varied week gives way to the next least-used meal.
  // The step limit keeps a large library quick when no week exists.
  function fill(slots, used, reserved) {
    steps += 1;
    const i = slots.length;
    if (i === 7) {
      const cooked = slots.filter((slot) => slot.mealId !== 'takeout' && slot.source === null);
      if (cooked.length > 1 && new Set(cooked.map((slot) => slot.mealId)).size === 1) return fail('Only one dinner works for these nights', `${mealFor(s, cooked[0].mealId).name} would be cooked ${cooked.length} times. Add or confirm another meal that fits, change some nights, or choose takeout.`);
      return slots;
    }
    const date = dates[i];
    const { capacity, takeout } = night(i);
    const base = { date, day: shortDay(date), capacity, source: null };
    if (takeout) return fill([...slots, { ...base, mealId: 'takeout', reason: 'You chose takeout for this date.' }], used, reserved);
    if (reserved.has(i)) {
      const source = reserved.get(i);
      return fill([...slots, { ...base, mealId: slots[source].mealId, source, reason: `Leftovers from ${fullDay(dates[source])}'s ${mealFor(s, slots[source].mealId).name}. Serve or reheat.` }], used, reserved);
    }
    const later = dates.map((_, day) => day).filter((day) => day > i && !night(day).takeout && !reserved.has(day));
    const target = ['hands-off', 'quick', 'normal'].map((kind) => later.find((day) => night(day).capacity === kind)).find((day) => day !== undefined);
    const usable = fitting[i].filter((meal) => !makesLeftovers(meal) || target !== undefined);
    if (!usable.length) {
      const kind = capacity === 'hands-off' ? 'a slow-cooker meal' : capacity === 'quick' ? 'a meal with 30 minutes or less hands-on' : 'a meal';
      return fail(`${longDate(date)} has no dinner that fits`, fitting[i].length ? 'Every meal that fits makes an extra dinner, and no later night is free to use it. Add another meal, or choose takeout for this date.' : `Add or confirm ${kind}, change this night's availability, or choose takeout for it.`);
    }
    const least = Math.min(...usable.map((meal) => used.get(meal.id)));
    let pool = usable.filter((meal) => used.get(meal.id) === least);
    const last = slots.findLast((slot) => slot.source === null)?.mealId;
    if (pool.some((meal) => meal.id !== last)) pool = pool.filter((meal) => meal.id !== last);
    // A meal that is a later night's only fit waits for that night when another will do.
    const needed = new Set(later.filter((day) => fitting[day].length === 1).map((day) => fitting[day][0].id));
    const score = (meal) => acceptanceScore(s, meal.id) + (handsOnEffort(s, meal) === undefined ? 0 : 18) + (makesLeftovers(meal) ? 8 : 0);
    pool.sort((a, b) => needed.has(a.id) - needed.has(b.id) || score(b) - score(a) || a.id.localeCompare(b.id));
    for (const meal of pool) {
      if (steps > 2000) return null;
      const reasons = [capacity === 'hands-off' ? 'A slow-cooker meal that fits a hands-off night.' : handsOnEffort(s, meal) === undefined ? 'A meal you know. Its hands-on time is unknown.' : `${effortText(s, meal)}, ${capacity === 'quick' ? 'which fits a quick-cook night' : 'on a night you can cook'}.`];
      if (least) reasons.push('Repeated because the other dinners that fit are used as often.');
      const extra = makesLeftovers(meal);
      if (extra) reasons.push(`Makes an extra dinner for ${fullDay(dates[target])}.`);
      const week = fill([...slots, { ...base, mealId: meal.id, reason: reasons.join(' ') }], new Map(used).set(meal.id, least + 1), extra ? new Map(reserved).set(target, i) : reserved);
      if (week) return week;
    }
    return null;
  }
  const slots = fill([], new Map(meals.map((meal) => [meal.id, 0])), new Map());
  return slots ? { kind: 'plan', start, revision: s.revision, slots, excluded } : problem;
}
export function saveDraftWeek(s, week) {
  const stop = blocked(s);
  if (stop) return refuse(stop);
  if (week?.kind !== 'plan' || week.slots.length !== 7) return refuse('A week needs seven dinners before it can be saved.');
  if (week.revision !== s.revision) return refuse('The household changed. Check the refreshed week before saving it.');
  const planId = `plan-${s.nextId++}`;
  s.plans.push({ id: planId, name: weekLabel(week.start), confirmed: false, shopping: emptyShopping(), slots: week.slots.map(({ source, ...slot }, i) => ({ ...slot, id: `${planId}-${i}`, sourceId: source === null ? null : `${planId}-${source}`, completed: false, elapsed: null, feedback: null })) });
  s.selectedPlanId = planId;
  return { ...saved(s), planId };
}
const plansOn = (s, dates, exceptId) => s.plans.find((plan) => plan.confirmed && plan.id !== exceptId && plan.slots.some((slot) => !slot.completed && dates.includes(slot.date)));
export function overlappingPlan(s, planId) {
  return plansOn(s, planFor(s, planId).slots.map((slot) => slot.date), planId);
}
export function discardDraft(s, planId) {
  const stop = blocked(s);
  if (stop) return refuse(stop);
  if (planFor(s, planId)?.confirmed !== false) return refuse('Only a draft week can be discarded.');
  s.plans = s.plans.filter((plan) => plan.id !== planId);
  s.selectedPlanId = s.plans.at(-1)?.id ?? null;
  return saved(s);
}

/* Changing dinners */
function plannedDays(plan, slotId, changes) {
  const days = new Map();
  for (const slot of plan.slots) {
    if (slot.id === slotId) continue;
    const next = changes.find((item) => item.slotId === slot.id);
    const mealId = next ? next.after : slot.mealId;
    if (!mealId || mealId === 'takeout' || (next ? next.sourceId : slot.sourceId)) continue;
    days.set(mealId, [...days.get(mealId) ?? [], slot.day]);
  }
  return days;
}
const usesUnavailable = (s, plan, meal) => {
  const missing = new Set([...lineItems(s, plan.id).filter((line) => plan.shopping.unavailable.includes(line.id)).map((line) => ingredientKey(line.raw)), ...plan.shopping.missing ?? []]);
  return meal.ingredients.some((line) => missing.has(ingredientKey(line)));
};
const fits = (s, plan, slot, meal) => eligible(s, meal, slot) && !usesUnavailable(s, plan, meal);
// Fitting household meals for one date, with dinners not already in the week first.
export function replacementOptions(s, planId, slotId, changes = []) {
  const plan = planFor(s, planId);
  const slot = plan.slots.find((item) => item.id === slotId);
  const days = plannedDays(plan, slotId, changes);
  return s.meals.filter((meal) => fits(s, plan, slot, meal)).map((meal) => ({ mealId: meal.id, name: meal.name, repeats: days.get(meal.id) ?? [] })).sort((a, b) => (a.repeats.length ? 1 : 0) - (b.repeats.length ? 1 : 0));
}
// A repeat is never chosen for the household. null means every fitting dinner is already in the week, or none fits.
export const defaultReplacement = (s, planId, slotId, changes) => replacementOptions(s, planId, slotId, changes).find((item) => !item.repeats.length)?.mealId ?? null;
const unfinishedDependents = (plan, slotId) => plan.slots.filter((item) => item.sourceId === slotId && !item.completed);
export function recoveryOptions(s, planId, slotId) {
  const plan = planFor(s, planId);
  const slot = plan.slots.find((item) => item.id === slotId);
  const meal = mealFor(s, slot.mealId);
  const cooks = !slot.sourceId && slot.mealId !== 'takeout';
  const simpler = cooks && !slot.variant && meal?.simpler ? versionFor(meal, 'simpler') : null;
  const swaps = !cooks || !meal ? [] : plan.slots.filter((other) => {
    const otherMeal = versionFor(mealFor(s, other.mealId), other.variant);
    return other.id !== slot.id && !other.completed && !other.startedAt && !other.sourceId && otherMeal && other.mealId !== slot.mealId && other.date >= s.sampleDate && !plan.slots.some((item) => item.sourceId === other.id) && fits(s, plan, slot, otherMeal) && fits(s, plan, other, versionFor(meal, slot.variant));
  }).map((other) => other.id);
  const leftovers = plan.slots.filter((source) => source.id !== slot.id && source.id !== slot.sourceId && source.completed && source.leftoversProduced === true && source.date < slot.date && mealFor(s, source.mealId)?.safe && !plan.slots.some((item) => item.sourceId === source.id)).map((source) => source.id);
  return { simpler: simpler && fits(s, plan, slot, simpler) ? { name: simpler.version, effort: Number(handsOnEffort(s, simpler).toFixed(1)) } : null, swaps, leftovers, meals: replacementOptions(s, planId, slotId).filter((option) => slot.sourceId || slot.variant || option.mealId !== slot.mealId), takeout: slot.mealId !== 'takeout' };
}
export function parseChoice(value) {
  if (value === 'takeout' || value === 'simpler') return { kind: value };
  const [, kind, slotId] = value.match(/^(swap|leftovers):(.+)$/) ?? [];
  return kind ? { kind, slotId } : { kind: 'meal', mealId: value };
}
export function previewChoice(s, planId, slotId, choice, picks = {}) {
  const plan = planFor(s, planId);
  const slot = plan?.slots.find((item) => item.id === slotId);
  if (!slot || slot.completed) throw Error('Completed dinners stay fixed. Use a correction instead.');
  const first = { slotId, before: slot.mealId, after: slot.mealId, sourceId: null, variant: null };
  const changes = [first];
  const options = choice.kind === 'meal' || choice.kind === 'takeout' ? null : recoveryOptions(s, planId, slotId);
  if (choice.kind === 'takeout') {
    if (slot.mealId === 'takeout') return null;
    first.after = 'takeout';
  } else if (choice.kind === 'simpler') {
    if (!options.simpler) throw Error('No stored simpler version fits this dinner.');
    first.variant = 'simpler';
  } else if (choice.kind === 'swap') {
    if (!options.swaps.includes(choice.slotId)) throw Error('Both dinners must fit their new dates. Choose another swap.');
    const other = plan.slots.find((item) => item.id === choice.slotId);
    Object.assign(first, { after: other.mealId, variant: other.variant ?? null });
    changes.push({ slotId: other.id, before: other.mealId, after: slot.mealId, sourceId: null, variant: slot.variant ?? null });
  } else if (choice.kind === 'leftovers') {
    if (!options.leftovers.includes(choice.slotId)) throw Error('Those leftovers are no longer available.');
    Object.assign(first, { after: plan.slots.find((item) => item.id === choice.slotId).mealId, sourceId: choice.slotId });
  } else {
    const meal = mealFor(s, choice.mealId);
    if (!slot.sourceId && !slot.variant && slot.mealId === choice.mealId) return null;
    if (!eligible(s, meal, slot)) throw Error('This dinner needs confirmed compatibility and must fit this date’s capacity.');
    if (usesUnavailable(s, plan, meal)) throw Error('This dinner uses an ingredient marked unavailable.');
    first.after = choice.mealId;
  }
  if (first.after !== slot.mealId || first.sourceId) changes.push(...dependentChanges(s, plan, slot, changes, picks));
  return { type: 'repair', planId, slotId, choice, expectedRevision: s.revision, changes };
}
export function previewMealChange(s, planId, slotId, mealId, picks) {
  return previewChoice(s, planId, slotId, parseChoice(mealId), picks);
}
// Each dinner that relied on this one needs the household's pick. '' means not answered yet.
function dependentChanges(s, plan, slot, changes, picks) {
  const extra = [];
  for (const dependent of plan.slots.filter((item) => item.sourceId === slot.id)) {
    if (dependent.completed) throw Error('A completed leftover dinner depends on this source. Correct that dinner first.');
    const options = replacementOptions(s, plan.id, dependent.id, [...changes, ...extra]);
    const pick = picks[dependent.id] ?? defaultReplacement(s, plan.id, dependent.id, [...changes, ...extra]);
    if (pick === null && !options.length) throw Error('The leftover dinner needs a confirmed compatible replacement. Review its options first.');
    if (pick && pick !== 'takeout' && !options.some((option) => option.mealId === pick)) throw Error('That replacement does not fit this date.');
    extra.push({ slotId: dependent.id, before: dependent.mealId, after: pick || null, sourceId: null, variant: null, pick: true });
  }
  return extra;
}
// Lets a review open when nothing fits, so takeout can still be chosen explicitly.
export function openPicks(s, planId, slotId) {
  return Object.fromEntries(unfinishedDependents(planFor(s, planId), slotId).filter((item) => !replacementOptions(s, planId, item.id).length).map((item) => [item.id, '']));
}
export function previewCorrection(s, planId, slotId, picks = {}) {
  const plan = planFor(s, planId);
  const slot = plan?.slots.find((item) => item.id === slotId);
  if (!slot?.completed) throw Error('Record the dinner before correcting it.');
  if (slot.mealId === 'takeout') throw Error('This dinner is already recorded as takeout.');
  const changes = [{ slotId, before: slot.mealId, after: 'takeout', sourceId: null, variant: null }];
  return { type: 'correction', planId, slotId, expectedRevision: s.revision, before: structuredClone(slot), changes: [...changes, ...dependentChanges(s, plan, slot, changes, picks)] };
}

/* Failed leftovers: the replacement and the choice about future batches are saved together */
export function futureLeftoverOptions(meal) {
  return ['stop', ...(meal.leftovers && meal.ingredients.length ? ['1.5', '2'].filter((amount) => Number(amount) > (meal.multiplier ?? 1)) : [])];
}
const leftoversFailed = (plan, slot) => !!slot.sourceId && !slot.completed && plan.slots.find((item) => item.id === slot.sourceId)?.leftoversProduced === false;
export function brokenDinners(s, planId) {
  const plan = planFor(s, planId);
  return plan ? plan.slots.filter((slot) => leftoversFailed(plan, slot)) : [];
}
export function previewFailedLeftovers(s, planId, slotId, pick, future) {
  const plan = planFor(s, planId);
  const slot = plan?.slots.find((item) => item.id === slotId);
  if (!slot || !leftoversFailed(plan, slot)) throw Error('Choose the dinner whose leftovers did not work out.');
  const changes = pick ? previewChoice(s, planId, slotId, parseChoice(pick)).changes : [{ slotId, before: slot.mealId, after: null, sourceId: null, variant: null }];
  changes[0].pick = true;
  return { type: 'failed-leftovers', planId, slotId, mealId: slot.mealId, future, expectedRevision: s.revision, changes };
}
function applyFuture(meal, future) {
  meal.leftoversPaused = false;
  if (future === 'stop') { meal.leftovers = false; delete meal.multiplier; } else meal.multiplier = Number(future);
}
// The household's meals as they would be once a future-batch choice is saved.
const withFuture = (s, preview) => preview.future ? { ...s, meals: s.meals.map((meal) => {
  if (meal.id !== preview.mealId) return meal;
  const copy = { ...meal };
  applyFuture(copy, preview.future);
  return copy;
}) } : s;
export function batchAmounts(meal, future) {
  const next = { ...meal };
  applyFuture(next, future);
  const before = scaledIngredients(meal);
  return scaledIngredients(next).map((line, i) => ({ before: before[i].name, after: line.name, manual: line.manual }));
}
const extraDinnerReason = / ?Makes an extra dinner for \w+\./;
const dropExtraReason = (slot) => { if (slot?.reason) slot.reason = slot.reason.replace(extraDinnerReason, ''); };

const mealChanging = ['repair', 'correction', 'failed-leftovers', 'leftover-preference'];
export function confirmPreview(s, preview) {
  if (!s.access) return { ok: false, reason: 'Household access has ended.' };
  if (preview.expectedRevision !== s.revision) return { ok: false, stale: true, reason: 'The household changed. Your draft is kept; review the updated week before confirming.' };
  const plan = planFor(s, preview.planId);
  if (!plan && preview.type !== 'leftover-preference') return { ok: false, reason: 'Choose the plan again before confirming.' };
  if (mealChanging.includes(preview.type)) {
    const changes = preview.changes ?? [];
    if (changes.some((item) => !item.after)) return refuse('Choose a replacement for every affected dinner.');
    const meal = preview.mealId && mealFor(s, preview.mealId);
    if (meal && !futureLeftoverOptions(meal).includes(preview.future)) return refuse('Choose what to do about future leftovers.');
    if (!preview.perishableAcknowledged && perishableRisks(s, preview).length) return refuse('Tick the box to confirm you know about the fresh food already bought.');
    for (const item of changes) {
      const slot = plan.slots.find((candidate) => candidate.id === item.slotId);
      if (!slot || (slot.completed && !(preview.type === 'correction' && slot.id === preview.slotId))) return { ok: false, reason: 'The affected dinner is no longer available for repair.' };
    }
    keepingShopping(s, () => {
      for (const item of changes) {
        const slot = plan.slots.find((candidate) => candidate.id === item.slotId);
        if (slot.sourceId && slot.sourceId !== item.sourceId) dropExtraReason(plan.slots.find((candidate) => candidate.id === slot.sourceId));
        Object.assign(slot, { mealId: item.after, sourceId: item.sourceId, variant: item.variant ?? null });
        delete slot.reason;
        delete slot.startedAt;
      }
      if (meal) applyFuture(meal, preview.future);
      if (meal && preview.future === 'stop') s.plans.flatMap((item) => item.slots).filter((slot) => slot.mealId === meal.id).forEach(dropExtraReason);
      if (preview.type === 'correction') {
        const slot = plan.slots.find((item) => item.id === preview.slotId);
        // A dinner that was never cooked says nothing about this meal's leftovers.
        if (slot.leftoversProduced === false && mealFor(s, preview.before.mealId)) mealFor(s, preview.before.mealId).leftoversPaused = false;
        slot.elapsed = null; slot.activeEffortMinutes = null; slot.feedback = null; slot.leftoversProduced = null;
        if (slot.record) slot.record = { ...slot.record, name: 'Takeout', mealName: 'Takeout', effort: null, ingredients: [] };
        s.corrections.push(structuredClone(preview));
      }
    });
    s.repairs.push(structuredClone(preview));
  } else if (preview.type === 'week') {
    const clash = overlappingPlan(s, plan.id);
    if (clash) return refuse(`${clash.name} is already confirmed and has unfinished dinners on these dates. Change that week instead.`);
    const ready = readiness(s, plan.id);
    if (!ready.compatible || !ready.capacity || !ready.leftovers) return refuse('Some dinners need review before this week can be confirmed.');
    plan.confirmed = true;
  } else if (preview.type === 'shopping') {
    const { shopping } = plan;
    const snapshot = Object.freeze(markedLines(s, plan.id).map(Object.freeze));
    shopping.bought = [...shopping.checkedItems];
    shopping.history.push(snapshot);
    shopping.snapshot ??= snapshot;
    shopping.confirmed = true;
  }
  if (preview.fromConflict) { s.conflict = null; s.saveState = 'saved'; }
  s.revision += 1;
  return { ok: true };
}

/* Shopping */
const units = { g: 'g', kg: 'kg', ml: 'ml', l: 'l', tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp', cup: 'cup', cups: 'cup', oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb' };
function parseLine(line) {
  const match = line.trim().match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)\s+(.+)$/);
  const unit = match && Object.hasOwn(units, match[2].toLowerCase()) && units[match[2].toLowerCase()];
  return unit ? { quantity: Number(match[1]), unit, ingredient: match[3].trim().replace(/\s+/g, ' ') } : null;
}
const amount = (quantity, unit, ingredient) => `${Number(quantity.toFixed(3))} ${unit === 'cup' && quantity !== 1 ? 'cups' : unit} ${ingredient}`;
// The ingredient alone, whatever its amount: "1 1/2 cups olive oil" and "2 tbsp olive oil" are both olive oil.
function ingredientText(line) {
  const text = line.trim().replace(/\s+/g, ' ');
  const rest = text.replace(/^[\d.,\s/⁄¼½¾⅐-⅞–-]+/, '');
  const [, unit, ingredient] = rest === text ? [] : rest.match(/^([a-z]+)\.?\s+(?:of\s+)?(.+)$/i) ?? [];
  return unit && Object.hasOwn(units, unit.toLowerCase()) ? ingredient : rest;
}
export const ingredientKey = (line) => ingredientText(line).toLowerCase().replace(/(\w{3,})s\b/g, '$1');
const measureKey = (line) => { const value = line.manual ? null : parseLine(line.name); return value ? `${value.unit}:${value.ingredient.toLowerCase()}` : `raw:${line.name.toLowerCase()}`; };
// Ingredient lines for one cooking occurrence, scaled only where the amount can be read.
function scaledIngredients(meal) {
  const by = meal.leftovers ? meal.multiplier ?? 1 : 1;
  return meal.ingredients.map((raw) => {
    const value = by === 1 ? null : parseLine(raw);
    return { raw, name: value ? amount(value.quantity * by, value.unit, value.ingredient) : raw, manual: by !== 1 && !value };
  });
}
function lineItems(s, planId, changes = []) {
  return (planFor(s, planId)?.slots ?? []).flatMap((slot) => {
    const next = changes.find((item) => item.slotId === slot.id);
    const { sourceId, mealId, variant } = next ? { ...next, mealId: next.after } : slot;
    const meal = versionFor(mealFor(s, mealId), variant);
    if (sourceId || mealId === 'takeout' || !meal) return [];
    const recorded = slot.completed && !next && slot.record;
    const lines = recorded ? recorded.ingredients.map((name) => ({ raw: name, name, manual: false })) : scaledIngredients(meal);
    const seen = {};
    return lines.map((line) => {
      seen[line.name] = (seen[line.name] ?? 0) + 1;
      return { ...line, id: `${planId}-${slot.id}-${mealId}-${line.name}${seen[line.name] > 1 ? `-${seen[line.name]}` : ''}`, slotId: slot.id, mealId, meals: [`${recorded ? recorded.mealName : meal.name} · ${slot.day}`] };
    });
  });
}
export const groceryItems = (s, planId = s.selectedPlanId, changes = []) => lineItems(s, planId, changes);
// Same ingredient and same measured unit combine. Everything else keeps its own row, next to its namesakes.
export function groupLines(lines) {
  const groups = new Map();
  for (const line of lines) {
    const value = line.manual ? null : parseLine(line.name);
    const key = value ? `${value.unit}:${value.ingredient.toLowerCase()}` : line.id;
    const group = groups.get(key);
    if (group) {
      group.quantity += value.quantity;
      group.lines.push(line);
      group.name = amount(group.quantity, value.unit, value.ingredient);
    } else groups.set(key, { id: line.id, name: line.name, quantity: value?.quantity, lines: [line], sort: ingredientKey(line.name) });
  }
  const list = [...groups.values()];
  const firstOf = (group) => list.findIndex((item) => item.sort === group.sort);
  return [...list].sort((a, b) => firstOf(a) - firstOf(b));
}
function markedLines(s, planId) {
  const { checkedItems, unavailable } = shoppingFor(s, planId);
  return lineItems(s, planId).map((item) => ({ ...item, checked: checkedItems.includes(item.id), unavailable: unavailable.includes(item.id) }));
}
export const groceryGroups = (s, planId = s.selectedPlanId) => groupLines(markedLines(s, planId));
export function groupStatus(lines) {
  if (lines.every((line) => line.checked)) return 'Checked';
  if (lines.some((line) => line.checked)) return lines.some((line) => line.unavailable) ? 'Partly checked, rest unavailable' : 'Partly checked';
  return lines.some((line) => line.unavailable) ? 'Unavailable' : 'Unchecked';
}
export function setShoppingItem(s, planId, groupId, status) {
  const stop = blocked(s);
  if (stop) return refuse(stop);
  const group = groceryGroups(s, planId).find((item) => item.id === groupId);
  if (!group) return refuse('That ingredient is no longer on this list.');
  const shopping = shoppingFor(s, planId);
  const ids = group.lines.map((line) => line.id);
  const keys = group.lines.map((line) => ingredientKey(line.raw));
  const without = (list, gone) => list.filter((id) => !gone.includes(id));
  shopping.setAside ??= [];
  shopping.missing ??= [];
  if (status === 'unavailable') {
    // Food already checked stays bought, unless the whole row was checked and is now marked.
    const open = group.lines.filter((line) => !line.checked).map((line) => line.id);
    const marked = open.length ? open : ids;
    shopping.setAside.push(...marked.filter((id) => shopping.checkedItems.includes(id)));
    shopping.checkedItems = without(shopping.checkedItems, marked);
    shopping.unavailable = [...without(shopping.unavailable, marked), ...marked];
    shopping.missing = [...new Set([...shopping.missing, ...keys])];
    shopping.missingNames = { ...shopping.missingNames, ...Object.fromEntries(group.lines.map((line) => [ingredientKey(line.raw), ingredientText(line.raw)])) };
  } else {
    const undo = status === 'open' && group.lines.some((line) => line.unavailable);
    const checked = status === 'checked' ? ids : undo ? ids.filter((id) => shopping.checkedItems.includes(id) || shopping.setAside.includes(id)) : [];
    shopping.checkedItems = [...without(shopping.checkedItems, ids), ...checked];
    shopping.unavailable = without(shopping.unavailable, ids);
    shopping.setAside = without(shopping.setAside, ids);
    if (undo || status === 'checked') shopping.missing = without(shopping.missing, keys);
  }
  shopping.confirmed = false;
  return saved(s);
}
// Ingredients marked unavailable whose dinner has since been replaced.
export function rememberedUnavailable(s, planId) {
  const lines = markedLines(s, planId).filter((line) => line.unavailable).map((line) => ingredientKey(line.raw));
  const { missing = [], missingNames } = shoppingFor(s, planId);
  return missing.filter((key) => !lines.includes(key)).map((key) => ({ key, name: missingNames[key] }));
}
export function clearUnavailable(s, planId, key) {
  const stop = blocked(s);
  if (stop) return refuse(stop);
  const shopping = shoppingFor(s, planId);
  shopping.missing = (shopping.missing ?? []).filter((item) => item !== key);
  return saved(s);
}
export function affectedByUnavailable(s, planId) {
  const plan = planFor(s, planId);
  const lines = lineItems(s, planId).filter((line) => plan.shopping.unavailable.includes(line.id));
  return plan.slots.filter((slot) => !slot.completed && lines.some((line) => line.slotId === slot.id)).map((slot) => ({ slotId: slot.id, items: lines.filter((line) => line.slotId === slot.id).map((line) => line.name) }));
}
// Pairs each line before a change with the same food after it, so food that only moves dates is neither added nor removed.
function matchLines(before, after, { checkedItems, unavailable }) {
  const moved = new Map();
  const left = new Set(after);
  const marked = (line) => checkedItems.includes(line.id) || unavailable.includes(line.id) ? 0 : 1;
  const old = [...before].sort((a, b) => marked(a) - marked(b));
  for (const same of [(a, b) => a.id === b.id, (a, b) => a.mealId === b.mealId && a.name === b.name, (a, b) => a.name === b.name]) {
    for (const line of old) {
      const next = !moved.has(line.id) && [...left].find((item) => same(line, item));
      if (next) { moved.set(line.id, next.id); left.delete(next); }
    }
  }
  return { added: [...left], removed: before.filter((line) => !moved.has(line.id)), moved };
}
// Carries every mark with its food, and asks for a new confirmation where food is added or removed.
function keepingShopping(s, change) {
  const before = new Map(s.plans.map((plan) => [plan.id, lineItems(s, plan.id)]));
  change();
  for (const plan of s.plans) {
    const { shopping } = plan;
    const { added, removed, moved } = matchLines(before.get(plan.id), lineItems(s, plan.id), shopping);
    for (const list of ['checkedItems', 'unavailable', 'bought', 'setAside']) if (shopping[list]) shopping[list] = shopping[list].filter((id) => moved.has(id)).map((id) => moved.get(id));
    if (added.length || removed.length) shopping.confirmed = false;
  }
}
export function groceryEffect(s, preview) {
  const before = lineItems(s, preview.planId);
  const after = lineItems(withFuture(s, preview), preview.planId, preview.changes);
  const { added, removed, moved } = matchLines(before, after, planFor(s, preview.planId).shopping);
  const from = new Map([...moved].map(([oldId, newId]) => [newId, oldId]));
  return { added, removed, retained: after.filter((item) => from.has(item.id)).map((item) => ({ ...item, from: from.get(item.id) })) };
}
const storeCupboard = /\b(cans?|tins?|jars?|stock|frozen|dried|passata|paste|sauce|ready-to-heat)\b/i;
const freshFood = /\b(chicken|beef|pork|lamb|turkey|mince|sausages?|fish|salmon|prawns|tofu|eggs?|milk|cream|cheese|yogh?urt|peppers|broccoli|green beans|spinach|mushrooms|tomatoes|cabbage|courgettes?|aubergines?|basil)\b/i;
export const isPerishable = (line) => freshFood.test(line) && !storeCupboard.test(line);
// Fresh food from a confirmed shop that this change would stop using, or use less of.
export function perishableRisks(s, preview) {
  return s.plans.flatMap((plan) => {
    const { checkedItems, bought = [] } = plan.shopping;
    const before = lineItems(s, plan.id);
    const after = lineItems(withFuture(s, preview), plan.id, plan.id === preview.planId ? preview.changes : []);
    const total = (lines, key) => lines.filter((line) => measureKey(line) === key).reduce((sum, line) => sum + (parseLine(line.name)?.quantity ?? 1), 0);
    return matchLines(before, after, plan.shopping).removed.filter((line) => bought.includes(line.id) && checkedItems.includes(line.id) && isPerishable(line.name) && total(after, measureKey(line)) < total(before, measureKey(line)));
  });
}

/* Recording and readiness */
export function completeSlot(s, slot, elapsed = null) {
  const meal = versionFor(mealFor(s, slot.mealId), slot.variant);
  const plan = s.plans.find((item) => item.slots.includes(slot));
  const cooked = meal && !slot.sourceId;
  slot.record = { name: dinnerTitle(s, plan, slot), mealName: meal?.name ?? 'Takeout', diners: s.diners.map((diner) => diner.name), effort: cooked ? meal.effort ?? null : null, ingredients: cooked ? scaledIngredients(meal).map((line) => line.name) : [] };
  slot.completed = true;
  slot.elapsed = elapsed;
  s.revision++;
}
export function recordFeedback(s, planId, slotId, responses, effort, leftoversProduced) {
  const slot = s.plans.find((plan) => plan.id === planId)?.slots.find((item) => item.id === slotId);
  if (!slot) throw Error('Choose the dinner and plan again.');
  if (slot.feedback) (slot.feedbackHistory ??= []).push({ responses: structuredClone(slot.feedback), effort: slot.activeEffortMinutes ?? null, leftoversProduced: slot.leftoversProduced ?? null });
  const meal = mealFor(s, slot.mealId);
  if (meal?.leftovers && leftoversProduced !== (slot.leftoversProduced ?? null)) meal.leftoversPaused = leftoversProduced === false;
  slot.feedback = responses;
  slot.activeEffortMinutes = effort;
  slot.leftoversProduced = leftoversProduced;
  s.revision++;
  return planFor(s, planId).slots.find((item) => item.sourceId === slotId && !item.completed);
}
function leftoversCovered(s, plan, slot) {
  const source = plan.slots.find((item) => item.id === slot.sourceId);
  return !!source && (source.leftoversProduced === true || source.leftoversProduced !== false && makesLeftovers(mealFor(s, source.mealId)));
}
// What an unfinished dinner still needs from the household.
export function slotIssues(s, planId, slotId) {
  const plan = planFor(s, planId);
  const slot = plan?.slots.find((item) => item.id === slotId);
  if (!slot || slot.completed || slot.mealId === 'takeout') return [];
  const meal = versionFor(mealFor(s, slot.mealId), slot.variant);
  const issues = [];
  if (!meal?.safe) issues.push({ kind: 'compatibility', text: 'Check this meal against your hard restrictions before cooking it.' });
  if (!slot.sourceId && meal && !fitsCapacity(s, meal, slot.capacity)) issues.push({ kind: 'capacity', text: 'This dinner does not fit this date. Use Change to choose a fitting dinner and review any linked leftovers.' });
  if (slot.sourceId && !leftoversCovered(s, plan, slot)) issues.push({ kind: 'leftovers', text: 'These leftovers can no longer be counted on. Choose another dinner.' });
  const missing = affectedByUnavailable(s, planId).find((item) => item.slotId === slotId);
  if (missing) issues.push({ kind: 'unavailable', text: `Marked unavailable: ${missing.items.join(', ')}.` });
  return issues;
}
export function dinnersNeedingReview(s) {
  return s.plans.flatMap((plan) => plan.slots.filter((slot) => slotIssues(s, plan.id, slot.id).some((issue) => issue.kind === 'compatibility')).map((slot) => ({ plan, slot })));
}
export function readiness(s, planId = s.selectedPlanId) {
  const plan = planFor(s, planId);
  const kinds = new Set(plan.slots.flatMap((slot) => slotIssues(s, planId, slot.id).map((issue) => issue.kind)));
  return { compatible: !kinds.has('compatibility'), capacity: !kinds.has('capacity'), leftovers: !kinds.has('leftovers'), leftoverCount: plan.slots.filter((slot) => slot.sourceId).length };
}
export function dinnerTitle(s, plan, slot) {
  if (slot.completed && slot.record) return slot.record.name;
  if (slot.mealId === 'takeout') return 'Takeout';
  const source = slot.sourceId && plan.slots.find((item) => item.id === slot.sourceId);
  const name = source?.record?.mealName ?? mealFor(s, slot.mealId)?.name ?? 'Choose a dinner';
  return slot.sourceId ? `${name} leftovers` : name;
}

/* Conflict: the sample draft is unsaved; the other household edit is already saved */
export function startConflict(s) {
  const plan = currentPlan(s);
  const [, , wednesday, thursday] = plan.slots;
  const edit = (slot, field, value) => ({ slotId: slot.id, field, before: slot[field], value });
  const theirs = [edit(wednesday, 'capacity', 'quick'), edit(thursday, 'mealId', 'chicken-white-bean-stew')];
  s.conflict = { planId: plan.id, by: 'Robin', theirs, mine: { slotId: thursday.id, choice: { kind: 'meal', mealId: 'chickpea-spinach-curry' }, before: thursday.mealId } };
  for (const { slotId, field, value } of theirs) plan.slots.find((slot) => slot.id === slotId)[field] = value;
  s.revision++;
  s.saveState = 'conflict';
}
const capacityNames = { normal: 'Hands-on', quick: 'Quick-cook', 'hands-off': 'Hands-off' };
export function conflictRows(s) {
  const { planId, by, theirs, mine } = s.conflict;
  const dateOf = (slotId) => slotFor(s, planId, slotId).date;
  const name = (field, value) => field === 'capacity' ? capacityNames[value] : value === 'takeout' ? 'Takeout' : mealFor(s, value)?.name ?? 'Choose a dinner';
  const current = (slotId, field) => { const slot = slotFor(s, planId, slotId); return field === 'capacity' ? capacityNames[slot.capacity] : dinnerTitle(s, planFor(s, planId), slot); };
  const rows = theirs.map((edit) => {
    const slot = slotFor(s, planId, edit.slotId);
    const changedSince = slot[edit.field] !== edit.value;
    return { slotId: edit.slotId, date: slot.date, field: edit.field === 'capacity' ? 'Cooking availability' : 'Dinner', by: changedSince ? null : by, changedSince, before: name(edit.field, edit.before), household: current(edit.slotId, edit.field), mine: null };
  });
  let row = rows.find((item) => item.slotId === mine.slotId && item.field === 'Dinner');
  if (!row) rows.push(row = { slotId: mine.slotId, date: dateOf(mine.slotId), field: 'Dinner', by: null, before: name('mealId', mine.before), household: current(mine.slotId, 'mealId') });
  row.mine = mine.choice.kind === 'meal' ? name('mealId', mine.choice.mealId) : { takeout: 'Takeout', simpler: 'A simpler version', swap: 'Swap with another dinner', leftovers: 'Confirmed leftovers' }[mine.choice.kind];
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}
export function reapplyDraft(s) {
  const { planId, mine } = s.conflict;
  const preview = previewChoice(s, planId, mine.slotId, mine.choice, openPicks(s, planId, mine.slotId));
  return preview && { ...preview, fromConflict: true };
}
export function keepHousehold(s) {
  const stop = blocked(s);
  if (stop) return refuse(stop);
  s.conflict = null;
  s.saveState = 'saved';
  return { ok: true };
}

/* Household upkeep. Diners eat; members can sign in and edit. */
const sameText = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function dinerNameError(s, name, id) {
  if (!name.trim()) return 'Enter a name or label.';
  return s.diners.some((diner) => diner.id !== id && sameText(diner.name, name)) ? 'Another diner already has that name.' : '';
}
export function addDiner(s, name) {
  const stop = blocked(s) || dinerNameError(s, name);
  if (stop) return refuse(stop);
  s.diners.push({ id: `diner-new-${s.nextId++}`, name: name.trim() });
  return saved(s);
}
export function renameDiner(s, id, name) {
  const diner = s.diners.find((item) => item.id === id);
  const stop = blocked(s) || (!diner ? 'Choose the diner again.' : dinerNameError(s, name, id));
  if (stop) return refuse(stop);
  diner.name = name.trim();
  return saved(s);
}
export function removeDiner(s, id) {
  const stop = blocked(s) || (s.diners.length < 2 ? 'A household needs at least one diner. Add someone else first.' : '');
  if (stop) return refuse(stop);
  s.diners = s.diners.filter((diner) => diner.id !== id);
  for (const restriction of s.restrictions) if (restriction.dinerId === id) restriction.dinerId = null;
  return saved(s);
}
export function saveRestriction(s, { id, label, dinerId }) {
  const stop = blocked(s) || (!label.trim() ? 'Enter the exact restriction.' : '');
  if (stop) return refuse(stop);
  const current = s.restrictions.find((item) => item.id === id);
  if (current && current.label === label.trim() && current.dinerId === (dinerId || null)) return { ok: true, changed: false };
  if (current) Object.assign(current, { label: label.trim(), dinerId: dinerId || null });
  else s.restrictions.push({ id: `restriction-new-${s.nextId++}`, label: label.trim(), dinerId: dinerId || null });
  s.meals.forEach((meal) => { meal.safe = false; });
  return { ...saved(s), changed: true };
}
export function removeRestriction(s, id) {
  const stop = blocked(s);
  if (stop) return refuse(stop);
  s.restrictions = s.restrictions.filter((item) => item.id !== id);
  return saved(s);
}
export const isCreator = (s) => s.members.find((member) => member.id === s.actorId)?.role === 'creator';
const creatorOnly = (s) => blocked(s) || (isCreator(s) ? '' : 'Only the household creator can manage access.');
export function inviteMember(s, email) {
  const stop = creatorOnly(s) || (s.members.some((member) => sameText(member.email, email)) ? 'That person is already a member.' : s.invitations.some((item) => sameText(item.email, email)) ? 'That address already has a pending invitation.' : '');
  if (stop) return refuse(stop);
  s.invitations.push({ id: `invitation-new-${s.nextId++}`, email: email.trim() });
  return saved(s);
}
export function cancelInvitation(s, id) {
  const stop = creatorOnly(s);
  if (stop) return refuse(stop);
  s.invitations = s.invitations.filter((item) => item.id !== id);
  return saved(s);
}
export function revokeMember(s, id) {
  const stop = creatorOnly(s) || (s.members.find((member) => member.id === id)?.role === 'member' ? '' : 'The creator’s own access cannot be revoked here.');
  if (stop) return refuse(stop);
  s.members = s.members.filter((member) => member.id !== id);
  return saved(s);
}

/* Recipe upkeep */
export function addMeal(s, name) {
  const stop = blocked(s) || (!name.trim() ? 'Enter a meal name.' : s.meals.some((meal) => sameText(meal.name, name)) ? 'A meal with that name already exists.' : '');
  if (stop) return refuse(stop);
  const id = `user-${s.nextId++}`;
  s.meals.push({ id, name: name.trim(), category: 'Name-only', safe: !s.restrictions.length, ingredients: [], steps: [] });
  return { ...saved(s), id };
}
export function updateMeal(s, mealId, fields) {
  const stop = blocked(s);
  if (stop) return { ...refuse(stop), errors: {} };
  const meal = mealFor(s, mealId);
  const lines = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);
  const ingredients = lines(fields.ingredients);
  const steps = lines(fields.steps);
  const errors = {};
  if (!fields.name.trim()) errors.name = 'Enter a meal name.';
  else if (s.meals.some((item) => item.id !== mealId && sameText(item.name, fields.name))) errors.name = 'Another meal already has that name.';
  const number = (key, least, most) => {
    const text = fields[key].trim();
    if (!text) return undefined;
    if (!/^\d+$/.test(text) || Number(text) < least || Number(text) > most) errors[key] = `Use a whole number from ${least} to ${most}, or leave it blank if unknown.`;
    return Number(text);
  };
  const effort = number('effort', 0, 1440);
  const cook = number('cook', 0, 1440);
  const serves = number('serves', 1, 50);
  if (!ingredients.length && meal.ingredients.length) errors.ingredients = 'Keep at least one ingredient. Shopping depends on this list.';
  else if (!ingredients.length && fields.handsOff) errors.ingredients = 'Add the ingredients before marking this as a slow-cooker meal.';
  if (Object.keys(errors).length) return { ok: false, errors };
  const ingredientsChanged = ingredients.join('\n') !== meal.ingredients.join('\n');
  keepingShopping(s, () => {
    Object.assign(meal, { name: fields.name.trim(), effort, cook, serves, ingredients, steps, handsOff: fields.handsOff, leftovers: fields.leftovers });
    if (!fields.leftovers) { delete meal.multiplier; meal.leftoversPaused = false; }
    for (const slot of s.plans.flatMap((plan) => plan.slots)) if (slot.mealId === mealId && !slot.completed) delete slot.reason;
    if (ingredients.length && meal.category === 'Name-only') meal.category = 'Other';
    if (ingredientsChanged && s.restrictions.length) meal.safe = false;
  });
  return { ...saved(s), ingredientsChanged };
}

let state = createDemoState();
let toastTimer;
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const action = (label, key, variant, attrs) => btn(esc(label), key, variant, attrs);
const slotAttrs = (slot, plan = currentPlan(state)) => `data-slot="${esc(slot.id)}" data-plan="${esc(plan.id)}" data-revision="${state.revision}"`;
const badge = (label, kind = '') => `<span class="badge ${kind}">${esc(label)}</span>`;
const option = (value, label, selected) => `<option value="${esc(value)}" ${selected ? 'selected' : ''}>${esc(label)}</option>`;
const sourceOf = (plan, slot) => plan.slots.find((item) => item.id === slot.sourceId);
const repeatNote = (days) => days.length ? ` · already planned ${days.join(', ')}` : '';
const dinerNames = (slot) => slot.record?.diners ?? state.diners.map((diner) => diner.name);

function saveBar() {
  if (state.saveState === 'pending') return `<div class="status-bar pending" role="status">${icon('clock')}<span>Saving your changes…</span>${action('Finish sample save', 'finish-save', 'text-button')}</div>`;
  if (state.saveState === 'failed') return `<div class="status-bar failed" role="alert">${icon('alert')}<span>Your changes couldn't be saved. They are still here.</span>${action('Try again', 'retry', 'text-button')}</div>`;
  if (state.saveState === 'conflict' && state.conflict) return state.view === 'plan' ? conflictView() : `<section class="alert"><h2>You have an unsaved change to compare</h2><p>Someone else changed the week. Your draft is kept in Plan.</p>${action('Compare the two versions', 'open-conflict', 'secondary')}</section>`;
  const plan = currentPlan(state);
  const label = !plan ? 'Saved for the household' : !plan.confirmed ? 'Your changes are saved · Week not confirmed yet' : state.view === 'shop' ? 'Saved for the household · Checks save as you go' : 'Saved for the household';
  return `<div class="status-bar" role="status">${icon('check')}<span>${label}</span></div>`;
}
function conflictView() {
  const { by, mine, planId } = state.conflict;
  const rows = conflictRows(state);
  const slot = slotFor(state, planId, mine.slotId);
  const who = by ?? 'Another member';
  return `<section class="conflict" aria-labelledby="conflict-title"><h2 id="conflict-title" tabindex="-1">${esc(who)} changed this week while you were editing</h2><p>The household's version is saved. Your draft isn't.</p><ol class="compare">${rows.map((row) => `<li><h3>${longDate(row.date)} · ${row.field}</h3><p class="small muted">Before: ${esc(row.before)}</p><div class="compare-pair"><div><h4>Household's version${row.by ? ` · changed by ${esc(row.by)}` : row.changedSince ? ' · changed again since' : ''}</h4><p>${esc(row.household)}</p></div><div class="${row.mine ? 'mine' : ''}"><h4>Your draft</h4><p>${row.mine ? esc(row.mine) : '<span class="muted">No change</span>'}</p></div></div></li>`).join('')}</ol>${state.conflictError ? `<p class="field-error" role="alert">${esc(state.conflictError)}</p>` : ''}<div class="actions">${action('Keep the household’s version', 'keep-household', 'secondary')}${action('Reapply my change', 'reapply-draft', 'primary')}</div><p class="small muted">Keeping theirs discards your draft. Reapplying opens a fresh review of ${fullDay(slot.date)}'s dinner; the rest of the household's week stays as saved. Nothing is merged for you.</p></section>`;
}
function heading(title, description, right = '') {
  return `<header class="page-heading"><div><h1 id="page-title" tabindex="-1">${esc(title)}</h1><p>${esc(description)}</p></div>${right ? `<div class="heading-actions">${right}</div>` : ''}</header>`;
}
const messageView = () => state.message ? `<section class="alert" role="status"><p>${esc(state.message)}</p></section>` : '';
function planLabel(plan) {
  const same = state.plans.filter((item) => item.name === plan.name);
  return `${plan.name}${same.length > 1 ? ` (${same.indexOf(plan) + 1})` : ''} · ${plan.confirmed ? 'Confirmed' : 'Draft'}`;
}
function planChoice(tools = false) {
  const many = state.plans.length > 1;
  if (!many && !tools) return '';
  const plan = currentPlan(state);
  return `<div class="plan-tools">${many ? `<div><label for="plan-choice">Which plan?</label><select id="plan-choice">${state.plans.map((p) => option(p.id, planLabel(p), p.id === state.selectedPlanId)).join('')}</select></div>` : ''}${tools ? `<div class="actions">${action(state.weekDraft ? 'Continue the new week' : 'Plan another week', 'new-week', 'secondary')}${many && !plan.confirmed ? action('Discard this draft', 'discard-draft', 'text-button') : ''}</div>` : ''}</div>`;
}
function incompleteMeals(plan = currentPlan(state)) {
  return plan?.slots.filter((slot) => !slot.completed && !slot.sourceId && slot.mealId !== 'takeout' && !mealFor(state, slot.mealId)?.ingredients.length) ?? [];
}
function capacityText(slot) { return slot.capacity === 'hands-off' ? 'Hands-off night' : slot.capacity === 'quick' ? 'Quick-cook night' : ''; }
function capacityOptions(value) {
  return option('normal', 'Hands-on', value === 'normal') + option('quick', 'Quick-cook · up to 30 min', value === 'quick') + option('hands-off', 'Hands-off', value === 'hands-off');
}
function weekAction() {
  const plan = currentPlan(state);
  if (plan.confirmed) return action('Review shopping', 'go-shop', 'yellow');
  if (overlappingPlan(state, plan.id)) return action('Open the confirmed week', 'open-overlap', 'primary');
  return action('Confirm this week', 'confirm-week', 'primary', state.saveState === 'pending' ? 'disabled' : '');
}

/* Creating a week */
function emptyPlanView() {
  const ready = state.meals.filter((meal) => meal.safe).length;
  const canPlan = state.diners.length && ready > 1;
  return heading('Make room for the week', 'Start with the dinners your household already knows.') + saveBar() + messageView() + `<section class="empty-state"><h2>${canPlan ? 'You can plan your first week' : 'A small meal library is enough to begin'}</h2><p>${canPlan ? 'Choose the dates, say how much cooking each night allows, then check seven dinners before saving.' : 'Add your diners and any hard restrictions, then at least two dinners you know. Eight to twelve gives more variety. Name-only meals can join the plan too.'}</p><p>${plural(state.diners.length, 'diner')} · ${plural(state.meals.length, 'meal')} · ${ready} ready to plan</p><div class="actions">${action(state.weekDraft ? 'Continue the new week' : 'Plan a week', 'new-week', canPlan ? 'primary' : 'secondary')}${action('Set up the household', 'go-household', !state.diners.length ? 'primary' : 'secondary')}${action('Add meals', 'go-recipes', state.diners.length && !canPlan ? 'primary' : 'secondary')}</div></section>`;
}
function beginWeek() {
  const ends = state.plans.map((plan) => plan.slots.at(-1).date).sort();
  const last = ends.at(-1);
  state.weekDraft ??= { start: last && last >= state.sampleDate ? addDays(last, 1) : state.sampleDate, nights: {}, result: null, note: '' };
}
const draftNight = (date) => state.weekDraft.nights[date] ?? { capacity: 'normal', takeout: false };
function overlapNotice(dates) {
  const clash = plansOn(state, dates);
  return clash ? `<section class="alert"><h2>These dates overlap a confirmed week</h2><p>${esc(clash.name)} still has unfinished dinners. A second week can't be confirmed over them. Change that week, or choose a later start.</p>${action(`Open ${clash.name}`, 'open-plan', 'secondary', `data-plan="${esc(clash.id)}"`)}</section>` : '';
}
function newWeekView(nightsOnly = false) {
  beginWeek();
  const draft = state.weekDraft;
  if (draft.result && draft.result.revision !== state.revision) {
    draft.result = buildWeek(state, draft.start, draft.nights);
    draft.note = draft.result.kind === 'plan' ? 'Your household changed, so these dinners were chosen again. Check them before saving.' : 'Your household changed, so this week was checked again.';
  }
  const dates = Array.from({ length: 7 }, (_, i) => addDays(draft.start, i));
  const label = weekLabel(draft.start);
  const { result } = draft;
  const note = draft.note ? `<section class="alert" role="status"><p>${esc(draft.note)}</p></section>` : '';
  const nights = () => `${overlapNotice(dates)}<section class="week-board content-section" aria-labelledby="nights-heading"><header class="board-heading"><div><h2 id="nights-heading">Your seven nights</h2><p>Quick-cook means up to 30 minutes hands-on. Hands-off needs leftovers or a slow-cooker meal.</p></div></header><ol class="week-list">${dates.map((date) => {
    const night = draftNight(date);
    return `<li class="night-row"><div class="day">${shortDay(date)}<strong>${Number(date.slice(-2))}</strong></div><div><label for="night-${date}">Cooking on ${longDate(date)}</label><select id="night-${date}" data-night="${date}" ${night.takeout ? 'disabled' : ''}>${capacityOptions(night.capacity)}</select></div><label class="check-label"><input id="takeout-${date}" type="checkbox" data-takeout="${date}" ${night.takeout ? 'checked' : ''} /><span>Takeout<span class="visually-hidden"> on ${longDate(date)}</span></span></label></li>`;
  }).join('')}</ol></section>`;
  if (nightsOnly) return nights();
  if (!result) return heading('Plan a week', 'Choose the dates and how much cooking each night allows.') + note + `<form id="week-form"><section class="surface week-start"><label for="week-start">Week starts</label><input id="week-start" type="date" required min="${state.sampleDate}" max="${addDays(state.sampleDate, 365)}" value="${draft.start}" /><p class="small muted" id="week-dates" aria-live="polite">Seven dinners: ${label}</p></section><div id="week-nights">${nights()}</div><div class="actions content-section"><button class="button primary" type="submit">Preview seven dinners</button>${action('Cancel', 'cancel-week', 'secondary')}</div></form>`;
  const notReady = result.excluded.length ? `<details class="content-section"><summary>${plural(result.excluded.length, 'meal needs', 'meals need')} a compatibility check first</summary><ul class="list">${result.excluded.map((meal) => `<li><a href="#recipe-${esc(meal.mealId)}">${esc(meal.name)}</a></li>`).join('')}</ul></details>` : '';
  if (result.kind === 'guidance') return heading('This week isn’t ready yet', label) + note + `<section class="empty-state"><h2>${esc(result.title)}</h2><p>${esc(result.nextStep)}</p><p class="small">Nothing has been saved.</p><div class="actions">${state.diners.length ? action('Add or review meals', 'go-recipes', 'primary') : action('Set up the household', 'go-household', 'primary')}${action('Change the nights', 'week-back', 'secondary')}${action('Cancel', 'cancel-week', 'text-button')}</div></section>${notReady}`;
  return heading('Check your seven dinners', `${label} · Nothing is saved yet.`) + note + overlapNotice(dates) + `<section class="week-board" aria-labelledby="preview-heading"><header class="board-heading"><div><h2 id="preview-heading">${label}</h2><p>You can change any dinner after saving the draft.</p></div>${badge('Preview')}</header><ol class="week-list">${result.slots.map((slot) => `<li class="dinner-row preview-row"><div class="day">${slot.day}<strong>${Number(slot.date.slice(-2))}</strong></div><div><div class="meal-title">${slot.mealId === 'takeout' ? 'Takeout' : `${esc(mealFor(state, slot.mealId).name)}${slot.source === null ? '' : ' leftovers'}`}</div><p class="reason">${esc(slot.reason)}</p>${slot.mealId !== 'takeout' && capacityText(slot) ? `<span class="capacity">${capacityText(slot)}</span>` : ''}</div></li>`).join('')}</ol></section>${notReady}<div class="actions content-section">${action('Save as draft', 'save-week', 'primary')}${action('Change the nights', 'week-back', 'secondary')}${action('Cancel', 'cancel-week', 'text-button')}</div>`;
}

/* Plan */
// Every choice that can really be carried out for one date, in one native menu.
function choiceSelect(id, plan, slot, { selected, placeholder, attrs = '', changes = [] } = {}) {
  const options = recoveryOptions(state, plan.id, slot.id);
  const meals = replacementOptions(state, plan.id, slot.id, changes);
  const offered = selected === 'takeout' || selected === 'simpler' && options.simpler || meals.some((meal) => meal.mealId === selected) || options.leftovers.some((sourceId) => selected === `leftovers:${sourceId}`);
  // Without this, the browser would quietly pick the first dinner in the menu.
  if (!offered) { selected = ''; placeholder ||= 'Choose a dinner that fits'; }
  const current = (value) => value === selected;
  return `<select id="${esc(id)}" ${attrs}>${placeholder ? `<option value="" disabled ${selected ? '' : 'selected'}>${esc(placeholder)}</option>` : ''}${meals.map((meal) => option(meal.mealId, `${meal.name}${repeatNote(meal.repeats)}`, current(meal.mealId))).join('')}${options.simpler ? option('simpler', `${mealFor(state, slot.mealId).name}, simpler · ${options.simpler.name}, ${options.simpler.effort} min`, current('simpler')) : ''}${options.leftovers.map((sourceId) => { const source = plan.slots.find((item) => item.id === sourceId); return option(`leftovers:${sourceId}`, `Confirmed leftovers · ${source.record?.mealName ?? mealFor(state, source.mealId).name} from ${fullDay(source.date)}`, current(`leftovers:${sourceId}`)); }).join('')}${option('takeout', 'Takeout · your choice', current('takeout'))}</select>`;
}
function issueView(plan, slot) {
  const issues = slotIssues(state, plan.id, slot.id);
  if (!issues.length) return '';
  const broken = brokenDinners(state, plan.id).includes(slot);
  const review = issues.some((issue) => issue.kind === 'compatibility');
  return `<div class="row-issue">${issues.map((issue) => `<p${issue.kind === 'capacity' ? ' class="capacity-mismatch" role="status"' : ''}>${esc(issue.text)}</p>`).join('')}<div class="actions">${review ? `<a class="issue-link" href="#recipe-${esc(slot.mealId)}">Review this meal</a>` : ''}${state.editSlotId === slot.id ? '' : action('Change this dinner', broken ? 'broken-repair' : 'edit-slot', 'text-button', slotAttrs(slot, plan))}</div></div>`;
}
const knownEffort = (meal) => meal && handsOnEffort(state, meal) !== undefined ? effortText(state, meal) : '';
function dinnerRow(plan, slot) {
  const meal = versionFor(mealFor(state, slot.mealId), slot.variant);
  const edit = state.editSlotId === slot.id;
  const capacityId = `capacity-${plan.id}-${slot.id}`;
  const cooks = !slot.sourceId && slot.mealId !== 'takeout';
  const effort = slot.completed && slot.record ? slot.record.effort === null ? '' : `${slot.record.effort} min hands-on` : knownEffort(meal);
  const notes = slot.mealId === 'takeout' ? 'Chosen by your household' : slot.sourceId ? 'Serve or reheat' : `${meal?.version ? `${meal.version} · ` : ''}${effort || 'Hands-on effort unknown'}`;
  const source = slot.sourceId && sourceOf(plan, slot);
  const selected = cooks && !slot.variant && eligible(state, meal, slot) ? slot.mealId : slot.mealId === 'takeout' ? 'takeout' : '';
  return `<li class="dinner-row"><div class="day">${slot.day}<strong>${Number(slot.date.slice(-2))}</strong></div><div><div class="meal-title">${esc(dinnerTitle(state, plan, slot))}</div><div class="row-notes"><span>${esc(notes)}</span>${slot.completed ? '<span>Dinner recorded</span>' : ''}</div>${source ? `<span class="source-link">${fullDay(source.date)}'s cooking covers this dinner</span>` : ''}<div class="capacity-control"><label for="${esc(capacityId)}">Cooking availability · ${slot.day}, ${dayMonth(slot.date)}</label><select id="${esc(capacityId)}" data-capacity-control ${slotAttrs(slot, plan)} ${slot.completed || state.saveState === 'pending' ? 'disabled' : ''}>${capacityOptions(slot.capacity)}</select></div>${issueView(plan, slot)}</div>${action(slot.completed ? 'History' : edit ? 'Cancel' : 'Change', slot.completed ? 'history' : 'edit-slot', 'text-button row-action', `id="change-${esc(slot.id)}" aria-label="${slot.completed ? 'History' : edit ? 'Cancel change' : 'Change dinner'} for ${longDate(slot.date)}" ${slotAttrs(slot, plan)}`)}${edit ? `<div class="inline-editor"><label for="meal-choice">Dinner for ${slot.day}, ${dayMonth(slot.date)}</label>${choiceSelect('meal-choice', plan, slot, { selected, placeholder: selected ? '' : slot.variant ? 'Choose a different dinner or version' : 'Choose a dinner that fits' })}<p class="small muted">Only confirmed compatible meals that fit this date are offered. Dinners not in this week come first.</p><div class="actions">${action('Review changes', 'review-repair', 'primary', slotAttrs(slot, plan))}${action('Keep this dinner', 'cancel-edit', 'secondary')}</div></div>` : ''}</li>`;
}
function planView() {
  const plan = currentPlan(state);
  if (!plan) return emptyPlanView();
  const ready = readiness(state);
  const cooking = plan.slots.filter((slot) => slot.mealId !== 'takeout' && !slot.sourceId).length;
  const takeout = plan.slots.filter((slot) => slot.mealId === 'takeout').length;
  const clash = !plan.confirmed && overlappingPlan(state, plan.id);
  const reviews = dinnersNeedingReview(state).filter((item) => item.plan === plan);
  const missing = affectedByUnavailable(state, plan.id);
  const names = (slots) => slots.map((slot) => `${slot.day}: ${esc(dinnerTitle(state, plan, slot))}`).join(', ');
  const reasons = plan.slots.filter((slot) => slot.reason);
  return heading('Your week', `${plan.name} · A starting point, with room to change.`, weekAction()) + planChoice(true) + saveBar() + messageView() +
    (clash ? `<section class="alert"><h2>This draft overlaps a confirmed week</h2><p>${esc(clash.name)} still has unfinished dinners on these dates, so this draft can't be confirmed. Change dinners in that week instead.</p>${action(`Open ${clash.name}`, 'open-plan', 'secondary', `data-plan="${esc(clash.id)}"`)}</section>` : '') +
    (reviews.length ? `<section class="alert"><h2>${plural(reviews.length, 'dinner needs', 'dinners need')} a compatibility check</h2><p>${names(reviews.map((item) => item.slot))}. Review the meal or change the dinner in each marked row. Nothing has been replaced.</p></section>` : '') +
    (missing.length ? `<section class="alert"><h2>${plural(missing.length, 'dinner uses', 'dinners use')} an unavailable ingredient</h2><p>${names(missing.map((item) => plan.slots.find((slot) => slot.id === item.slotId)))}. Change each marked dinner, or undo the mark in Shop.</p></section>` : '') +
    `<div class="week-layout"><section class="week-board" aria-labelledby="week-heading"><header class="board-heading"><div><h2 id="week-heading">Seven dinners, one household</h2><p>${plural(cooking, 'cooking night')} · ${plural(ready.leftoverCount, 'leftover night')} · ${plural(takeout, 'takeout night')}</p></div>${badge(plan.confirmed ? 'Confirmed week' : 'Draft week', plan.confirmed ? 'success' : '')}</header><ol class="week-list">${plan.slots.map((slot) => dinnerRow(plan, slot)).join('')}</ol></section><aside class="readiness" aria-label="Week readiness"><h2>Week readiness</h2><ul class="readiness-list"><li>${icon(ready.compatible ? 'check' : 'alert')}<span>${ready.compatible ? 'Compatibility confirmed for the selected meals' : 'One or more dinners need compatibility review'}</span></li><li>${icon(ready.capacity ? 'clock' : 'alert')}<span>${ready.capacity ? 'Every dinner fits its night' : 'One or more dinners do not fit the date’s capacity'}</span></li><li>${icon(ready.leftovers ? 'link' : 'alert')}<span>${!ready.leftoverCount ? 'No leftover dinners planned' : ready.leftovers ? 'Planned leftover dinners have a source' : 'Planned leftovers need a replacement dinner'}</span></li><li>${icon('shop')}<span>${incompleteMeals().length ? 'Some meals have no ingredient list' : 'Known ingredients are ready for your shopping list'}</span></li></ul>${weekAction()}<p>Confirming keeps this week together. Later changes show their effects before you save.</p><details class="capacity-info"><summary>Why these meals?</summary>${reasons.length ? `<ul class="changes">${reasons.map((slot) => `<li>${slot.day}: ${esc(slot.reason)}</li>`).join('')}</ul>` : '<p>Familiar household meals lead when compatibility, capacity and leftover coverage are confirmed.</p>'}</details></aside></div><div class="action-dock"><small>${plan.confirmed ? 'The week is confirmed' : clash ? 'These dates are taken' : 'Review the seven dinners first'}</small>${weekAction()}</div>`;
}

/* Shop */
function groceryRow(group) {
  const status = groupStatus(group.lines);
  const checked = status === 'Checked';
  const partial = status.startsWith('Partly');
  const unavailable = group.lines.some((line) => line.unavailable);
  const lock = state.saveState === 'pending' ? 'disabled' : '';
  const sources = group.lines.length > 1 ? `<ul class="source-lines">${group.lines.map((line) => `<li>${esc(line.name)} · ${esc(line.meals[0])}</li>`).join('')}</ul>` : `<small>For ${esc(group.lines[0].meals[0])}</small>`;
  return `<li class="grocery-row ${checked ? 'checked' : ''} ${unavailable ? 'unavailable' : ''}"><label class="check-label"><input type="checkbox" data-item="${esc(group.id)}" ${checked ? 'checked' : ''} ${partial ? 'data-partial' : ''} ${lock} /><span><span class="item-name">${esc(group.name)}</span>${unavailable ? ` ${badge(partial ? 'Rest unavailable' : 'Unavailable', 'warning')}` : ''}${group.lines[0].manual ? '<small>Adjust this amount by hand for the larger batch</small>' : ''}${partial ? `<small>Partly checked · already have ${group.lines.filter((line) => line.checked).map((line) => esc(line.name)).join(', ')}</small>` : ''}${sources}</span></label>${action(unavailable ? 'Undo unavailable' : partial ? 'Rest not available?' : 'Not available?', 'unavailable', 'text-button', `data-item="${esc(group.id)}" aria-label="${unavailable ? 'Undo unavailable for' : partial ? 'Mark the rest unavailable:' : 'Mark unavailable:'} ${esc(group.name)}" ${lock}`)}</li>`;
}
function snapshotView(snapshot, i) {
  const groups = groupLines(snapshot);
  const count = (label) => groups.filter((group) => groupStatus(group.lines).startsWith(label)).length;
  return `<h3>Confirmation ${i + 1}</h3><p class="small muted">${count('Checked')} checked · ${count('Partly') ? `${count('Partly')} partly checked · ` : ''}${count('Unavailable')} unavailable · ${count('Unchecked')} unchecked</p><ul class="changes">${groups.map((group) => `<li>${esc(group.name)}<small>${esc([...new Set(group.lines.flatMap((line) => line.meals))].join(' · '))} · ${groupStatus(group.lines)}</small></li>`).join('')}</ul>`;
}
function shopView() {
  const plan = currentPlan(state);
  if (!plan?.confirmed) return heading('Shopping', 'Start with a confirmed week.') + planChoice() + `<section class="empty-state"><h2>Your list follows your plan</h2><p>Review and confirm the seven dinners first. Then the list uses their known ingredients and leaves incomplete meals for you to review.</p>${action(plan ? 'Review the week' : 'Plan a week', plan ? 'go-plan' : 'new-week')}</section>`;
  const groups = groceryGroups(state);
  const { shopping } = plan;
  const checked = groups.filter((group) => groupStatus(group.lines) === 'Checked').length;
  const unavailable = groups.filter((group) => group.lines.some((line) => line.unavailable)).length;
  const remembered = rememberedUnavailable(state, plan.id);
  const open = groups.length - checked - unavailable;
  const missing = incompleteMeals();
  const affected = affectedByUnavailable(state, plan.id);
  const trips = shopping.history.length;
  const next = shopping.confirmed ? ['Go to Today', 'go-today'] : [trips ? 'Confirm this trip too' : 'Confirm shopping', 'confirm-shopping'];
  return heading('Shopping', `${plan.name} · ${checked} of ${groups.length} known items checked`) + planChoice() + saveBar() +
    (missing.length ? `<section class="alert"><h2>Some meals have no ingredient list</h2><p>${missing.map((slot) => `${slot.day}: ${esc(dinnerTitle(state, plan, slot))}`).join(', ')}. No ingredients have been guessed. Check what these dinners need separately.</p>${action('Review the week', 'go-plan', 'secondary')}</section>` : '') +
    (affected.length ? `<section class="alert" aria-labelledby="affected-heading"><h2 id="affected-heading">Dinners using unavailable ingredients</h2><ul class="list">${affected.map((item) => { const slot = plan.slots.find((s) => s.id === item.slotId); return `<li><div><strong>${slot.day}: ${esc(dinnerTitle(state, plan, slot))}</strong><small>${esc(item.items.join(', '))}</small></div>${action('Change dinner', 'change-from-shop', 'secondary', `${slotAttrs(slot, plan)} aria-label="Change dinner for ${longDate(slot.date)}"`)}</li>`; }).join('')}</ul>${action('Review affected dinners', 'shopping-repair', 'text-button')}</section>` : '') +
    (remembered.length ? `<section class="alert" aria-labelledby="remembered-heading"><h2 id="remembered-heading">Still marked unavailable</h2><p>The dinners that needed these have changed. Meals that use them aren't offered for this week.</p><ul class="list">${remembered.map((item) => `<li><strong>${esc(item.name)}</strong>${action('Available again', 'clear-unavailable', 'secondary', `data-item="${esc(item.key)}" aria-label="${esc(item.name)} is available again"`)}</li>`).join('')}</ul></section>` : '') +
    (trips ? `<section class="alert" role="status"><h2>${shopping.confirmed ? `Shopping confirmation ${trips} is recorded` : 'Your list has changed since the last confirmation'}</h2><p>${shopping.confirmed ? open ? `${plural(open, 'item is', 'items are')} still unchecked. Keep checking them off, then confirm again after your next trip.` : 'Everything on the list is checked or marked unavailable.' : 'Confirm again when this trip is done. Earlier confirmations stay as they were.'}</p></section><details class="surface shopping-history"><summary>Confirmed shopping history (${trips})</summary>${shopping.history.map(snapshotView).join('')}</details>` : '') +
    `<div class="shop-layout"><section class="surface" aria-labelledby="grocery-heading"><div class="grocery-group"><h2 id="grocery-heading">Known ingredients</h2>${groups.length ? `<ul class="grocery-list">${groups.map((group) => groceryRow(group)).join('')}</ul>` : '<p class="muted">No ingredients are known for this week.</p>'}</div></section><aside class="readiness"><h2>Bring the week home</h2><p>Check what you have or have bought. Mark anything unavailable to see which dinners need a change.</p>${action(next[0], next[1], 'primary')}<p class="small">Matching measured amounts are added together. Other amounts stay separate. Leftover servings don't add ingredients.</p></aside></div><div class="action-dock"><small>${checked} of ${groups.length} checked</small>${action(next[0], next[1], 'primary')}</div>`;
}

/* Today */
function recoveryPanel(plan, slot) {
  const options = recoveryOptions(state, plan.id, slot.id);
  const meal = mealFor(state, slot.mealId);
  const slotName = (id) => { const other = plan.slots.find((item) => item.id === id); return `${dinnerTitle(state, plan, other)} from ${longDate(other.date)}`; };
  const kinds = [
    options.simpler && ['simpler', 'A simpler version', `${options.simpler.name} of ${meal.name}, ${options.simpler.effort} min hands-on`],
    options.swaps.length && ['swap', 'Swap with another planned dinner', 'Both dinners fit their new dates', options.swaps.map((id) => [`swap:${id}`, slotName(id)])],
    options.leftovers.length && ['leftovers', 'Use confirmed leftovers', 'No cooking tonight', options.leftovers.map((id) => { const source = plan.slots.find((item) => item.id === id); return [`leftovers:${id}`, `${source.record?.mealName ?? mealFor(state, source.mealId).name} from ${fullDay(source.date)}`]; })],
    options.meals.length && ['meal', 'Another household meal', 'Compatible and fits tonight', [...(options.meals[0].repeats.length ? [['', 'Choose a dinner to repeat']] : []), ...options.meals.map((item) => [item.mealId, `${item.name}${repeatNote(item.repeats)}`])]],
    options.takeout && ['takeout', 'Takeout', 'For the whole household'],
  ].filter(Boolean);
  const chosen = kinds.some(([kind]) => kind === state.recovery.kind) ? state.recovery.kind : '';
  return `<form id="recovery-form" class="recovery content-section" ${slotAttrs(slot, plan)}><h3 id="recovery-title" tabindex="-1">What would help tonight?</h3><p class="small muted">You'll see every effect before anything is saved.</p><fieldset aria-labelledby="recovery-title">${kinds.map(([kind, label, note, choices]) => `<div class="recovery-option"><label class="check-label"><input type="radio" name="kind" id="recovery-${kind}" value="${kind}" required ${chosen === kind ? 'checked' : ''} /><span><strong>${label}</strong><small>${esc(note)}</small></span></label>${choices && chosen === kind ? `<div class="recovery-choice"><label for="recovery-choice">${{ swap: 'Swap with', leftovers: 'Leftovers', meal: 'Dinner' }[kind]}</label><select id="recovery-choice" name="choice" required>${choices.map(([value, text], i) => option(value, text, !i)).join('')}</select></div>` : ''}</div>`).join('')}</fieldset><div class="actions"><button type="submit" class="button primary">Review changes</button>${action('Keep tonight’s dinner', 'close-recovery', 'secondary')}</div></form>`;
}
function todayView() {
  const today = `${longDate(state.sampleDate)} · Sample date`;
  const matches = state.plans.filter((p) => p.confirmed).flatMap((plan) => plan.slots.filter((slot) => slot.date === state.sampleDate).map((slot) => ({ plan, slot })));
  const selection = todaySelection(state);
  if (!selection && matches.length > 1) return heading('Today', today) + `<section class="empty-state"><h2>Choose today's dinner</h2><p>More than one confirmed plan includes this date.</p><ul class="list">${matches.map(({ plan, slot }) => `<li><div><strong>${esc(plan.name)}</strong><small>${esc(slot.day)} · ${esc(dinnerTitle(state, plan, slot))}</small></div>${action('Use this dinner', 'choose-today-plan', 'secondary', `data-plan="${esc(plan.id)}" data-slot="${esc(slot.id)}"`)}</li>`).join('')}</ul></section>`;
  if (!selection) {
    const upcoming = state.plans.filter((plan) => plan.confirmed && plan.slots[0].date > state.sampleDate).sort((a, b) => a.slots[0].date.localeCompare(b.slots[0].date))[0];
    return heading('Today', today) + `<section class="empty-state"><h2>No confirmed dinner for today</h2><p>${upcoming ? `Your next confirmed week is ${esc(upcoming.name)}. ` : ''}Make a week or choose an existing plan. The app won't pick an unfinished dinner from another date.</p>${action('Plan the week', 'go-plan')}</section>`;
  }
  const { plan, slot } = selection;
  const attrs = slotAttrs(slot, plan);
  const meal = versionFor(mealFor(state, slot.mealId), slot.variant);
  const cooks = !slot.sourceId && slot.mealId !== 'takeout';
  const broken = brokenDinners(state, plan.id);
  const isBroken = broken.includes(slot);
  const issues = isBroken ? [] : slotIssues(state, plan.id, slot.id);
  const unsafe = issues.some((issue) => issue.kind === 'compatibility');
  const recovering = state.recovery?.slotId === slot.id && state.recovery.planId === plan.id && !slot.completed;
  const effort = slot.record ? slot.record.effort === null ? '' : `${slot.record.effort} min hands-on` : knownEffort(meal);
  const facts = slot.sourceId ? 'Serve or reheat · No cooking timer' : slot.mealId === 'takeout' ? 'Your household chose takeout' : `${meal?.version ? `${meal.version} · ` : ''}${effort || 'Hands-on effort unknown'}${meal?.serves ? ` · Serves ${meal.serves}` : ''}`;
  const brokenAlert = broken.map((item) => { const source = sourceOf(plan, item); return `<section class="alert"><h2>${fullDay(item.date)}'s leftovers need another plan</h2><p>${fullDay(source.date)}'s ${esc(source.record?.mealName ?? mealFor(state, source.mealId).name)} didn't make the expected extra dinner.${item.capacity === 'hands-off' ? ` ${fullDay(item.date)} is hands-off, so it needs a slow-cooker meal or takeout.` : ''}</p>${action('Choose a dinner repair', 'broken-repair', 'secondary', slotAttrs(item, plan))}</section>`; }).join('');
  const issueAlert = issues.length ? `<section class="alert"><h2>Check this dinner first</h2>${issues.map((issue) => `<p>${esc(issue.kind === 'capacity' ? 'This dinner does not fit tonight’s cooking availability.' : issue.text)}</p>`).join('')}<div class="actions">${unsafe ? `<a class="issue-link" href="#recipe-${esc(slot.mealId)}">Review this meal</a>` : ''}${recovering ? '' : action('Change this dinner', 'recovery-options', 'text-button', attrs)}</div></section>` : '';
  const recordActions = `<div class="actions">${cooks ? action(slot.startedAt ? 'Cooking started' : 'Start cooking', 'start-cooking', 'primary', `${attrs} ${slot.startedAt || unsafe ? 'disabled' : ''}`) : ''}${action(slot.mealId === 'takeout' ? 'Dinner obtained' : "Dinner's ready", 'dinner-ready', slot.startedAt || !cooks ? 'primary' : 'secondary', `${attrs} ${isBroken ? 'disabled' : ''}`)}${cooks ? action('Record dinner without timing', 'record-without-timing', 'text-button', attrs) : ''}</div>${isBroken ? '' : recovering ? recoveryPanel(plan, slot) : `<div class="content-section">${action('Plans changed · show me options', 'recovery-options', 'secondary', `id="recovery-open" ${attrs}`)}</div>`}`;
  const completedActions = `<div class="status-bar">${icon('check')}<span>Dinner recorded${slot.elapsed !== null ? ` · ${slot.elapsed < 1 ? 'Less than a minute' : `${slot.elapsed} minutes`} from start to ready` : ' · Cooking time unknown'}</span></div><div class="actions">${action(state.showFeedback ? 'Hide feedback' : 'Add feedback', 'toggle-feedback', 'primary')}${slot.mealId === 'takeout' ? '' : action('Correct this dinner', 'correct-dinner', 'secondary', attrs)}</div>${state.showFeedback ? feedbackForm(plan, slot) : '<p class="small muted">Feedback is optional. You can return to it from dinner history.</p>'}`;
  const repairs = state.repairs.filter((item) => item.planId === plan.id).length;
  return heading(selection.history ? 'Dinner record' : 'Today', `${longDate(slot.date)} · ${plan.name}${selection.history ? ' · History' : ''}`) + saveBar() + messageView() + brokenAlert + issueAlert +
    `<div class="today-layout"><section class="today-meal"><h2>${esc(dinnerTitle(state, plan, slot))}</h2><div class="row-notes"><span>${esc(facts)}</span></div>${capacityText(slot) ? `<span class="capacity">${capacityText(slot)}</span>` : ''}<p class="today-note">Expected at dinner: ${dinerNames(slot).map(esc).join(', ') || 'no diners added yet'}. One shared meal, with simple adjustments if needed.</p>${slot.completed ? completedActions : recordActions}</section><aside class="readiness"><h2>The dinner details</h2>${meal?.ingredients.length ? action('Open the recipe', 'open-recipe', 'secondary', `data-meal="${esc(meal.id)}" ${slot.variant ? 'data-version="simpler"' : ''}`) : slot.mealId === 'takeout' ? '<p>Takeout has no recipe.</p>' : '<p>This meal has no linked recipe. Ingredients stay unknown.</p>'}${slot.record?.ingredients.length ? `<details class="capacity-info"><summary>What was cooked</summary><ul class="ingredients">${slot.record.ingredients.map((line) => `<li>${esc(line)}</li>`).join('')}</ul></details>` : ''}${repairs ? `<p>${plural(repairs, 'confirmed change')} kept in this plan's history.</p>` : ''}${correctionHistory(plan.id, slot.id)}</aside></div>`;
}
function correctionHistory(planId, slotId) {
  const records = state.corrections.filter((item) => item.planId === planId && item.slotId === slotId);
  return records.length ? `<details class="content-section"><summary>Earlier dinner records (${records.length})</summary><ul class="changes">${records.map(({ before }) => `<li>${esc(dinnerTitle(state, planFor(state, planId), before))}<small>Elapsed cooking: ${before.elapsed ?? 'unknown'} min · Hands-on effort: ${before.activeEffortMinutes ?? 'unknown'} min · Responses: ${(before.feedback ?? []).map((answer, i) => `${esc(dinerNames(before)[i] ?? `Diner ${i + 1}`)} ${esc(answer ?? 'unreported')}`).join(' · ') || 'unreported'} · Extra dinner: ${before.leftoversProduced == null ? 'unreported' : before.leftoversProduced ? 'yes' : 'no'}</small></li>`).join('')}</ul></details>` : '';
}
function feedbackForm(plan, slot) {
  const cooking = !slot.sourceId && slot.mealId !== 'takeout';
  const names = dinerNames(slot);
  const responses = [['', 'Not reported'], ['accepted', 'Ate and accepted'], ['rejected', 'Declined the shared meal'], ['absent', "Wasn't at dinner"], ['not-hungry', "Wasn't hungry"]];
  return `<form id="feedback-form" class="content-section" data-plan="${esc(plan.id)}" data-slot="${esc(slot.id)}"><h3>How did the shared dinner work?</h3><p class="small muted">Keep everyone's response. Absence or lack of hunger isn't meal rejection.</p>${names.map((name, i) => `<div class="feedback-row"><label for="response-${i}">${esc(name)}</label><select id="response-${i}" name="person-${i}">${responses.map(([value, label]) => option(value, label, value === (slot.feedback?.[i] ?? ''))).join('')}</select></div>`).join('')}${cooking ? `<label for="effort">Hands-on effort, if you know it (minutes)</label><input id="effort" name="effort" type="number" min="0" max="240" value="${slot.activeEffortMinutes ?? ''}" placeholder="Leave unknown if you don't know" />` : ''}${cooking && (mealFor(state, slot.mealId)?.leftovers || slot.leftoversProduced != null) ? `<fieldset><legend>Did you get the planned extra dinner?</legend><label class="check-label"><input type="radio" name="leftovers" value="unknown" ${slot.leftoversProduced == null ? 'checked' : ''} /><span>Not reported</span></label><label class="check-label"><input type="radio" name="leftovers" value="yes" ${slot.leftoversProduced === true ? 'checked' : ''} /><span>Yes, one additional household dinner</span></label><label class="check-label"><input type="radio" name="leftovers" value="no" ${slot.leftoversProduced === false ? 'checked' : ''} /><span>No, don't count on those leftovers</span></label></fieldset>` : ''}<button class="button primary" type="submit">Save feedback</button></form>${slot.feedbackHistory?.length ? `<details class="content-section"><summary>Earlier feedback (${slot.feedbackHistory.length})</summary><ul class="list">${slot.feedbackHistory.map((entry) => `<li><div>${names.map((name, i) => `${esc(name)}: ${esc(responses.find(([value]) => value === (entry.responses[i] ?? ''))?.[1] ?? 'Not reported')}`).join(' · ')}<small>Hands-on effort: ${entry.effort ?? 'unknown'} min · Extra dinner: ${entry.leftoversProduced == null ? 'not reported' : entry.leftoversProduced ? 'yes' : 'no'}</small></div></li>`).join('')}</ul></details>` : ''}`;
}

/* Recipes */
function libraryMeals() {
  if (!state.largeLibrary) return state.meals;
  const vegetables = ['Cauliflower', 'Broccoli', 'Carrots', 'Courgette', 'Sweet potato', 'Aubergine', 'Peppers', 'Squash'];
  const versions = ['with lemon & rice', 'with chickpeas', 'in tomato sauce', 'with herbed potatoes'];
  const extra = vegetables.flatMap((name, i) => versions.map((version, j) => ({ ...sampleMeals[7], id: `library-${i}-${j}`, name: `${name} ${version}`, safe: false, category: 'Vegetables', ingredients: [`500 g ${name.toLowerCase()}`, '200 g rice', '1 lemon'], steps: ['Prepare the vegetables and the accompanying grain or potatoes.', 'Cook the vegetables until tender and combine with the listed ingredients.', 'Review household compatibility before adding this sample recipe to a plan.'] })));
  return [...state.meals, ...extra.filter((meal) => !mealFor(state, meal.id))];
}
// A sample library entry joins the household's own meals the first time it is confirmed or edited.
function ownMeal(id) {
  const meal = libraryMeals().find((item) => item.id === id);
  if (meal && !state.meals.includes(meal)) state.meals.push(meal);
  return meal;
}
const minutes = (value) => value === undefined ? 'Unknown' : `${value} min`;
function recipesView() {
  const all = libraryMeals();
  const filtered = all.filter((m) => m.name.toLowerCase().includes(state.query.toLowerCase()) && (state.category === 'All' || m.category === state.category));
  return heading('Meals & recipes', `${plural(all.length, 'sample entry', 'sample entries')} · Meals are the dinners; recipes are ways to make them.`, action('Add a meal', 'toggle-meal-form', 'primary')) + saveBar() + messageView() +
    `<div class="actions mobile-add">${action(state.showMealForm ? 'Close meal form' : 'Add a meal', 'toggle-meal-form', 'secondary')}${state.weekDraft ? action('Continue the new week', 'new-week', 'secondary') : ''}</div>${state.showMealForm ? `<form id="meal-form" class="surface content-section"><label for="meal-name">Meal name</label><input id="meal-name" name="name" maxlength="100" required placeholder="A dinner your household knows" /><p class="small muted">A name is enough for hands-on nights. Add ingredients and times later to use it on quick-cook or hands-off nights.</p><button class="button primary" type="submit">Add name-only meal</button></form>` : ''}<div class="content-section"><div class="toolbar"><div><label for="recipe-search">Search meals & recipes</label><div class="search-input">${icon('search')}<input id="recipe-search" value="${esc(state.query)}" placeholder="Find a household dinner" /></div></div><div><label for="recipe-category">Category</label><select id="recipe-category">${['All', 'Chicken', 'Fish', 'Beef', 'Vegetables', 'Hands-off', 'Other', 'Name-only'].map((c) => option(c, c, c === state.category)).join('')}</select></div></div>${!filtered.length ? `<section class="empty-state"><h2>${all.length ? 'No meals match that search' : 'Start with dinners you already know'}</h2><p>${all.length ? 'Try a different name or clear the category filter.' : 'Add a name-only meal or import Recipe Keeper recipes. Review associations and compatibility before planning.'}</p>${action(all.length ? 'Clear filters' : 'Add a meal', all.length ? 'clear-search' : 'toggle-meal-form', 'secondary')}</section>` : `<ul class="recipe-list">${filtered.map((m) => `<li class="recipe-entry"><div class="recipe-mark">${icon(m.handsOff ? 'clock' : 'recipes')}</div><div><a class="recipe-name" href="#recipe-${esc(m.id)}">${esc(m.name)}</a><p>${m.ingredients.length ? `${m.effort === undefined ? 'Hands-on time unknown' : `${m.effort} min hands-on`} · ${esc(m.category)}` : 'Name-only meal · Ingredients unknown'}</p></div>${badge(m.safe ? 'Confirmed compatible' : 'Needs review', m.safe ? 'success' : 'warning')}</li>`).join('')}</ul>`}</div><section class="content-section surface"><h2>Bring your Recipe Keeper recipes</h2><p>Review each recipe as a new meal, a version of an existing meal, or a saved recipe only. Similar titles are suggestions, never automatic merges.</p><label for="recipe-zip">Recipe Keeper ZIP</label><input id="recipe-zip" type="file" accept=".zip" /><p id="import-note" class="small muted">This design preview demonstrates the review step; it does not upload or read the file.</p></section>`;
}
const recipeFields = (meal) => ({ name: meal.name, effort: String(meal.effort ?? ''), cook: String(meal.cook ?? ''), serves: String(meal.serves ?? ''), ingredients: meal.ingredients.join('\n'), steps: meal.steps.join('\n'), handsOff: !!meal.handsOff, leftovers: !!meal.leftovers });
function recipeEditor(meal) {
  const { fields, errors } = state.editRecipe;
  const invalid = (key) => errors[key] ? `aria-invalid="true" aria-describedby="error-${key}"` : '';
  const problem = (key) => errors[key] ? `<p class="field-error" id="error-${key}">${esc(errors[key])}</p>` : '';
  const number = (key, label) => `<div><label for="recipe-${key}">${label}</label><input id="recipe-${key}" name="${key}" inputmode="numeric" value="${esc(fields[key])}" placeholder="Unknown" ${invalid(key)} />${problem(key)}</div>`;
  return heading(`Edit ${meal.name}`, meal.ingredients.length ? 'Dinners already recorded keep their original details.' : 'Add what you know. Blank stays unknown.') +
    `<form id="recipe-form" class="surface recipe-form" data-meal="${esc(meal.id)}" novalidate>${Object.keys(errors).length ? '<p class="field-error" role="alert">Fix the marked fields. Nothing has been saved.</p>' : ''}<label for="recipe-name">Meal name</label><input id="recipe-name" name="name" maxlength="100" value="${esc(fields.name)}" ${invalid('name')} />${problem('name')}<div class="number-fields">${number('effort', 'Hands-on minutes')}${number('cook', 'Cooking minutes')}${number('serves', 'Servings')}</div><label for="recipe-ingredients">Ingredients, one per line</label><textarea id="recipe-ingredients" name="ingredients" rows="7" ${invalid('ingredients')}>${esc(fields.ingredients)}</textarea>${problem('ingredients')}<p class="small muted">Changing ingredients means checking compatibility again. Dinners using this meal will be marked for review.</p><label for="recipe-steps">Method, one step per line</label><textarea id="recipe-steps" name="steps" rows="7">${esc(fields.steps)}</textarea><label class="check-label"><input type="checkbox" name="handsOff" ${fields.handsOff ? 'checked' : ''} /><span>Slow-cooker meal we can start before a hands-off night</span></label><label class="check-label"><input type="checkbox" name="leftovers" ${fields.leftovers ? 'checked' : ''} /><span>Makes one extra household dinner</span></label>${meal.simpler ? `<p class="small muted">The stored ${esc(meal.simpler.name.toLowerCase())} keeps its own ingredients and method.</p>` : ''}<div class="actions"><button class="button primary" type="submit">Save recipe</button>${action('Cancel', 'cancel-recipe', 'secondary')}</div></form>`;
}
function recipeView() {
  const meal = libraryMeals().find((m) => m.id === state.recipeId);
  if (!meal) return recipesView();
  if (state.editRecipe) return recipeEditor(meal);
  const version = versionFor(meal, state.recipeVersion === 'simpler' && meal.simpler ? 'simpler' : null);
  const lines = scaledIngredients(version);
  const uses = state.plans.flatMap((plan) => plan.slots.filter((slot) => !slot.completed && slot.mealId === meal.id).map((slot) => ({ plan, slot })));
  const restrictions = state.restrictions.map((item) => `${item.label} · ${dinerName(state, item.dinerId)}`);
  const compatibility = meal.safe ? '' : `<section class="alert content-section"><h2>${state.restrictions.length ? 'Check the hard restrictions first' : 'This meal was never confirmed'}</h2><p>${restrictions.length ? `${restrictions.map(esc).join(', ')}.` : 'No hard restrictions are recorded now, but removing one does not confirm a meal for you.'} Ingredients and titles do not certify compatibility.</p><label class="check-label"><input id="compatibility-reviewed" type="checkbox" /><span>I have reviewed this meal and confirm it works for everyone in our household.</span></label>${action('Confirm compatibility', 'confirm-safety', 'secondary', `data-meal="${esc(meal.id)}"`)}</section>`;
  const paused = meal.leftoversPaused ? `<section class="alert content-section"><h2>Leftover planning is paused</h2><p>This meal didn't make the extra dinner last time. Decide what to do before leftovers are planned from it again.</p>${uses.some(({ plan, slot }) => brokenDinners(state, plan.id).includes(slot)) ? action('Open the affected week', 'open-affected', 'secondary', `data-meal="${esc(meal.id)}"`) : action('Choose what happens next', 'future-leftovers', 'secondary', `data-meal="${esc(meal.id)}"`)}</section>` : '';
  const useList = uses.length ? `<section class="content-section"><h2>Planned dinners</h2><ul class="list">${uses.map(({ plan, slot }) => `<li><div><strong>${longDate(slot.date)}</strong><small>${slot.sourceId ? 'Leftovers' : 'Cooking'}${meal.safe ? '' : ' · Needs this review'}</small></div>${action('Open in Plan', 'open-dinner', 'text-button', slotAttrs(slot, plan))}</li>`).join('')}</ul></section>` : '';
  const versions = meal.simpler ? `<label for="recipe-version">Recipe version</label><select id="recipe-version">${option('', `Full recipe · ${minutes(meal.effort)} hands-on`, !version.version)}${option('simpler', `${meal.simpler.name} · ${meal.simpler.effort} min hands-on`, !!version.version)}</select><p class="small muted">Both versions are the same dinner. “Plans changed” can offer the simpler one.</p>` : '<p class="small muted">No simpler version is stored for this meal.</p>';
  return `<button type="button" class="text-button" data-action="go-recipes">${icon('back')} Back to meals & recipes</button>` + heading(meal.name, meal.ingredients.length ? 'A recipe linked to this household meal' : 'A meal with no linked recipe yet') + messageView() +
    `<div class="actions">${badge(meal.safe ? 'Household confirmed compatible' : 'Compatibility needs review', meal.safe ? 'success' : 'warning')}${action(meal.ingredients.length ? 'Edit recipe' : 'Add recipe details', 'edit-recipe', 'secondary', `id="edit-recipe" data-meal="${esc(meal.id)}"`)}</div>${compatibility}${paused}` +
    (meal.ingredients.length ? `<div class="recipe-facts"><div><strong>${minutes(version.effort)}</strong><span class="small muted">Hands-on prep</span></div><div><strong>${minutes(version.cook)}</strong><span class="small muted">Cooking time</span></div><div><strong>${version.serves ?? 'Unknown'}</strong><span class="small muted">Servings</span></div></div><div class="recipe-body"><section><h2>Ingredients</h2>${meal.leftovers && meal.multiplier ? `<p class="small">Amounts are for ${meal.multiplier}× the recipe, so there is enough for an extra dinner.</p>` : ''}<ul class="ingredients">${lines.map((line) => `<li>${esc(line.name)}${line.manual ? ' <small class="muted">· adjust by hand</small>' : ''}</li>`).join('')}</ul><h2>Method</h2>${version.steps.length ? `<ol class="steps">${version.steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>` : '<p class="muted">No method has been added.</p>'}</section><aside><section class="surface"><h2>How this meal is planned</h2>${versions}<p class="small">${meal.handsOff ? 'Fits hands-off nights: the household can start this slow cooker ahead.' : 'Needs someone to cook during the dinner window.'}</p><p class="small">${meal.leftovers ? 'Makes one extra household dinner.' : 'No extra dinner is planned from it.'}</p></section>${useList}</aside></div>` : `<section class="empty-state content-section"><h2>The meal can still join a plan</h2><p>Once compatibility is confirmed, a name-only meal can fit a hands-on night. A quick-cook night needs a known hands-on time of 30 minutes or less. A hands-off night needs a slow-cooker recipe.</p>${action('Go to the week', 'go-plan')}</section>${useList}`);
}

/* Household */
function householdView() {
  const editing = (type, id) => state.editing?.type === type && state.editing.id === id;
  const creator = isCreator(state);
  const reviews = dinnersNeedingReview(state);
  const byMeal = [...new Set(reviews.map(({ slot }) => slot.mealId))];
  const reviewAlert = reviews.length ? `<section class="alert"><h2>${plural(reviews.length, 'planned dinner needs', 'planned dinners need')} a compatibility check</h2><p>Nothing has been replaced. Review each meal, or change the dinner in Plan.</p><ul class="list">${byMeal.map((id) => `<li><div><strong>${esc(mealFor(state, id)?.name)}</strong><small>${reviews.filter(({ slot }) => slot.mealId === id).map(({ slot }) => `${longDate(slot.date)}${slot.sourceId ? ' (leftovers)' : ''}`).join(' · ')}</small></div><a class="issue-link" href="#recipe-${esc(id)}">Review meal</a></li>`).join('')}</ul>${action('See them in Plan', 'go-plan', 'secondary')}</section>` : '';
  const people = (selected) => option('', 'Everyone', !selected) + state.diners.map((diner) => option(diner.id, diner.name, diner.id === selected)).join('');
  const recheck = 'Saving clears every compatibility confirmation, so each meal needs checking again before it is planned.';
  const diners = state.diners.map((diner) => `<li>${editing('diner', diner.id) ? `<form id="rename-form" class="inline-form" data-id="${esc(diner.id)}"><label for="rename-diner">New name for ${esc(diner.name)}</label><input id="rename-diner" name="name" required maxlength="50" value="${esc(diner.name)}" /><div class="actions"><button class="button primary" type="submit">Save name</button>${action('Cancel', 'cancel-household-edit', 'secondary')}</div></form>` : `<div><strong>${esc(diner.name)}</strong><small>Expected at dinner</small></div><div class="row-actions">${action('Rename', 'edit-diner', 'text-button', `id="edit-${esc(diner.id)}" data-id="${esc(diner.id)}" aria-label="Rename ${esc(diner.name)}"`)}${action('Remove', 'remove-diner', 'text-button', `data-id="${esc(diner.id)}" aria-label="Remove ${esc(diner.name)} from dinners"`)}</div>`}</li>`).join('');
  const restrictions = state.restrictions.map((item) => `<li>${editing('restriction', item.id) ? `<form id="edit-restriction-form" class="inline-form" data-id="${esc(item.id)}"><label for="edit-restriction-label">Restriction</label><input id="edit-restriction-label" name="restriction" required maxlength="80" value="${esc(item.label)}" /><label for="edit-restriction-person">Applies to</label><select id="edit-restriction-person" name="person">${people(item.dinerId)}</select><p class="small muted">${recheck}</p><div class="actions"><button class="button primary" type="submit">Save restriction</button>${action('Cancel', 'cancel-household-edit', 'secondary')}</div></form>` : `<div><strong>${esc(item.label)}</strong><small>${item.dinerId ? `Applies to ${esc(dinerName(state, item.dinerId))}` : 'Applies to everyone'}</small></div><div class="row-actions">${action('Edit', 'edit-restriction', 'text-button', `id="edit-${esc(item.id)}" data-id="${esc(item.id)}" aria-label="Edit ${esc(item.label)}"`)}${action('Remove', 'remove-restriction', 'text-button', `data-id="${esc(item.id)}" aria-label="Remove restriction ${esc(item.label)}"`)}</div>`}</li>`).join('');
  const members = state.members.map((member) => `<li><div><strong>${esc(member.name)}${member.id === state.actorId ? ' (you)' : ''}</strong><small>${esc(member.email)}</small></div>${member.role === 'creator' ? badge('Creator') : creator ? action('Revoke access', 'revoke-member', 'text-button', `data-id="${esc(member.id)}" aria-label="Revoke access for ${esc(member.name)}"`) : badge('Member')}</li>`).join('');
  const invitations = state.invitations.map((item) => `<li><div><strong>${esc(item.email)}</strong><small>Waiting to be accepted with this address</small></div>${creator ? action('Cancel invitation', 'cancel-invitation', 'text-button', `data-id="${esc(item.id)}" aria-label="Cancel invitation for ${esc(item.email)}"`) : badge('Pending')}</li>`).join('');
  return heading('Your household', 'Who eats together, what they can’t have, and who can edit.') + saveBar() + messageView() + reviewAlert + `<div class="section-grid"><section class="surface"><h2>Expected diners</h2><p class="small muted">People at the table. A diner doesn't need an account.</p>${diners ? `<ul class="list">${diners}</ul>` : ''}<form id="diner-form" class="form-row"><label for="diner-name">Diner name or label</label><input id="diner-name" name="name" required maxlength="50" placeholder="Add a household diner" /><button class="button secondary" type="submit">Add diner</button></form></section><section class="surface"><h2>Hard restrictions</h2><p class="small muted">Never relaxed or inferred. You confirm each meal yourself.</p>${restrictions ? `<ul class="list">${restrictions}</ul>` : ''}<form id="restriction-form" class="content-section"><label for="restriction-name">Restriction</label><input id="restriction-name" name="restriction" required maxlength="80" placeholder="Record the exact restriction" /><label for="restriction-person">Applies to</label><select id="restriction-person" name="person">${people()}</select><p class="small muted">${recheck}</p><button class="button secondary" type="submit">Add hard restriction</button></form></section></div><section class="content-section surface"><h2>Shared access</h2><p>Members can sign in and edit the household. ${creator ? 'As the creator, you invite people and revoke access.' : 'Only the creator can invite people or revoke access.'}</p><h3>Members</h3><ul class="list access-list">${members}</ul><h3>Pending invitations</h3>${invitations ? `<ul class="list access-list">${invitations}</ul>` : '<p class="muted">None.</p>'}${creator ? `<form id="member-form" class="form-row"><label for="member-email">Invite a member by email</label><input id="member-email" name="email" type="email" required placeholder="name@example.com" /><button class="button secondary" type="submit">Create sample invitation</button></form><p class="small muted">They must accept with the same verified address. No email is sent from this prototype.</p>` : ''}</section>`;
}
function invitationView() {
  const content = state.inviteStep === 0 ? `<h2>You've been invited</h2><p>The invitation is for alex@example.test. Sign in and verify that same address before accepting.</p><form id="invite-form"><label for="invite-email">Email address</label><input id="invite-email" type="email" required value="alex@example.test" /><button class="button primary" type="submit">Continue sample sign-in</button></form>` : `<h2>Your email is verified</h2><p>This sample creator invitation will create an empty household. No pilot data is imported.</p>${action('Accept invitation', 'accept-invite', 'primary')}`;
  return heading('Welcome to the table', 'An invitation connects you to your household.') + `<section class="empty-state invitation">${content}</section>`;
}

/* Reviews */
function changedTitle(plan, change) {
  if (!change.after) return '';
  if (change.sourceId) return dinnerTitle(state, plan, { ...plan.slots.find((slot) => slot.id === change.slotId), completed: false, mealId: change.after, sourceId: change.sourceId });
  const meal = versionFor(mealFor(state, change.after), change.variant);
  return change.after === 'takeout' ? 'Takeout' : `${meal.name}${meal.version ? ` (${meal.version.toLowerCase()})` : ''}`;
}
function changeNote(preview, plan, slot, change) {
  if (preview.type === 'correction' && change.slotId === preview.slotId) return 'Completion and the earlier record are retained; false cooking evidence is removed.';
  const parts = [];
  if (slot.sourceId) parts.push(`No longer relies on ${fullDay(sourceOf(plan, slot).date)}'s cooking.`);
  if (change.after && change.after !== 'takeout' && !change.sourceId) {
    const days = plannedDays(plan, slot.id, preview.changes).get(change.after) ?? [];
    const options = change.pick ? replacementOptions(state, plan.id, slot.id, preview.changes) : [];
    if (days.length) parts.push(options.length && options.every((item) => item.repeats.length) ? `Every dinner that fits is already in this week. This one is also planned ${days.join(', ')}.` : `Also planned ${days.join(', ')} this week.`);
  }
  const fitting = change.pick ? replacementOptions(state, plan.id, slot.id, preview.changes) : [];
  if (change.pick && !change.after && fitting.length) parts.push(`${fitting.every((item) => item.repeats.length) ? 'Every dinner that fits is already in this week. ' : ''}Choose a dinner or takeout.`);
  if (change.pick && !fitting.length) parts.push('No household meal fits this night. Choose takeout, or cancel and review a meal first.');
  if (change.sourceId) parts.push(`Uses ${fullDay(plan.slots.find((item) => item.id === change.sourceId).date)}'s confirmed leftovers. No cooking.`);
  if (change.variant && change.after === slot.mealId) parts.push(`${effortText(state, versionFor(mealFor(state, slot.mealId), 'simpler'))}.${unfinishedDependents(plan, slot.id).length ? ' Its planned leftovers stay in place.' : ''}`);
  if (change.after === 'takeout') parts.push('Your choice. No cooking or groceries.');
  return parts.join(' ') || 'Compatible and fits this date.';
}
function changeList(preview) {
  const plan = planFor(state, preview.planId);
  return `<ul class="changes">${preview.changes.map((change) => {
    const slot = plan.slots.find((item) => item.id === change.slotId);
    const before = esc(dinnerTitle(state, plan, slot));
    const note = `<small id="note-${esc(slot.id)}">${esc(changeNote(preview, plan, slot, change))}</small>`;
    if (!change.pick) return `<li><strong>${slot.day}: ${before} → ${esc(changedTitle(plan, change))}</strong>${note}</li>`;
    const selected = change.sourceId ? `leftovers:${change.sourceId}` : change.after;
    const failed = preview.type === 'failed-leftovers';
    const meals = replacementOptions(state, plan.id, slot.id, preview.changes);
    const attrs = `data-pick="${esc(slot.id)}" aria-describedby="note-${esc(slot.id)}"`;
    const menu = failed ? choiceSelect(`pick-${slot.id}`, plan, slot, { selected, placeholder: 'Choose a dinner', attrs }) : `<select id="pick-${esc(slot.id)}" ${attrs}><option value="" disabled ${selected ? '' : 'selected'}>Choose a dinner</option>${meals.map((item) => option(item.mealId, `${item.name}${repeatNote(item.repeats)}`, item.mealId === selected)).join('')}${option('takeout', 'Takeout · your choice', selected === 'takeout')}</select>`;
    return `<li><label for="pick-${esc(slot.id)}">${slot.day}: ${before} → choose the new dinner</label>${menu}${note}</li>`;
  }).join('')}</ul>`;
}
function groceryPreview(preview) {
  const effect = groceryEffect(state, preview);
  const shopping = shoppingFor(state, preview.planId);
  const was = (list, item) => list.includes(item.from ?? item.id);
  const items = (list) => list.length ? `<ul class="changes">${list.map((item) => `<li>${esc(item.name)}<small>${esc(item.meals.join(' · '))}${was(shopping.checkedItems, item) ? ' · Previously checked' : ''}${was(shopping.unavailable, item) ? ' · Marked unavailable' : ''}</small></li>`).join('')}</ul>` : '<p>None.</p>';
  const commitments = effect.retained.filter((item) => was(shopping.checkedItems, item));
  if (!effect.added.length && !effect.removed.length) {
    const moved = effect.retained.some((item) => item.from !== item.id);
    return `<h3>Shopping effects</h3><p>The shopping list stays the same.${moved ? ' Food moves with its dinner, and checks and unavailable marks move with it.' : ''}</p>${moved && commitments.length ? `<h4>Retained checked commitments</h4>${items(commitments)}` : ''}`;
  }
  return `<h3>Shopping effects</h3><p>New or changed ingredients need confirmation. The earlier shopping record stays in history.</p><h4>Add to current list · unconfirmed</h4>${items(effect.added)}<h4>Remove from current list</h4>${items(effect.removed)}<h4>Retained checked commitments</h4>${items(commitments)}`;
}
function perishableField(preview) {
  const risks = perishableRisks(state, preview);
  if (!risks.length) return '';
  return `<section class="alert" aria-labelledby="perishable-heading"><h3 id="perishable-heading">Fresh food you've already bought</h3><p>These changes would leave some or all of it unused:</p><ul class="changes">${risks.map((item) => `<li>${esc(item.name)}<small>${esc(item.meals.join(' · '))}</small></li>`).join('')}</ul><label class="check-label"><input type="checkbox" id="perishable-ack" ${preview.perishableAcknowledged ? 'checked' : ''} /><span>I know this food may not be used. Change the plan anyway.</span></label></section>`;
}
const sameDayTakeout = (preview, slot) => slot.date === state.sampleDate && preview.changes[0].after === 'takeout';
function futureFields(preview) {
  const meal = mealFor(state, preview.mealId);
  const labels = { stop: ['Stop planning leftovers from this meal', 'It can still be planned as a normal dinner.'], 1.5: ['Cook 1.5× the recipe next time', 'Measured amounts grow; others are marked to adjust by hand.'], 2: ['Cook 2× the recipe next time', 'Measured amounts grow; others are marked to adjust by hand.'] };
  const linked = state.plans.flatMap((plan) => plan.slots.filter((slot) => slot.mealId === meal.id && slot.sourceId && !slot.completed && slot.id !== preview.slotId && sourceOf(plan, slot)?.leftoversProduced == null));
  if (linked.length) labels.stop[1] += ` ${linked.map((slot) => longDate(slot.date)).join(' and ')} will be marked for a new dinner.`;
  return `<fieldset><legend>Next time you cook ${esc(meal.name)}</legend>${futureLeftoverOptions(meal).map((value) => `<label class="check-label"><input type="radio" name="future" id="future-${value}" value="${value}" ${preview.future === value ? 'checked' : ''} /><span>${labels[value][0]}<small>${labels[value][1]}</small></span></label>`).join('')}</fieldset>${['1.5', '2'].includes(preview.future) ? `<h4>Amounts next time</h4><ul class="changes" id="batch-amounts">${batchAmounts(meal, preview.future).map((line) => `<li>${line.manual ? `${esc(line.before)}<small>Adjust this by hand to ${preview.future}× the recipe</small>` : `${esc(line.before)} → ${esc(line.after)}`}</li>`).join('')}</ul>` : ''}${!meal.leftovers ? '<p class="small muted">This meal is no longer set to make an extra dinner, so a larger batch isn’t offered. Turn that on in its recipe first.</p>' : meal.ingredients.length ? `<p class="small muted">${meal.multiplier === 2 ? 'Twice the recipe still wasn’t enough, so a larger batch isn’t offered. ' : ''}This applies to later cooking, including other weeks. Food already cooked stays as recorded.</p>` : '<p class="small muted">This meal has no ingredient list, so there is no amount to increase.</p>'}`;
}
function reasonField(preview) {
  return `<label for="recovery-reason">What changed? This helps future planning.</label><select id="recovery-reason">${[['unknown', 'Not sure'], ['external', 'An unforeseeable disruption'], ['timing', "Timing, effort or preparation didn't fit"], ['acceptance', "The shared meal didn't work for everyone"]].map(([value, label]) => option(value, label, value === (preview.reason ?? 'unknown'))).join('')}</select>`;
}
function reviewContent(preview) {
  const plan = planFor(state, preview.planId);
  if (preview.type === 'household') return preview;
  if (preview.type === 'week') {
    const links = plan.slots.filter((slot) => slot.sourceId).map((slot) => `${fullDay(sourceOf(plan, slot).date)}'s cooking covers ${fullDay(slot.date)}.`);
    const takeout = plan.slots.filter((slot) => slot.mealId === 'takeout').map((slot) => fullDay(slot.date));
    return { title: 'Confirm this week', confirmLabel: 'Confirm the week', cancelLabel: 'Keep it as a draft', body: `<p>Save ${esc(plan.name)} as the household's plan.${links.length ? ` ${links.join(' ')}` : ''}${takeout.length ? ` Takeout is your choice on ${takeout.join(' and ')}.` : ''}</p><ul class="changes">${plan.slots.map((slot) => `<li>${slot.day} ${dayMonth(slot.date)}: ${esc(dinnerTitle(state, plan, slot))}</li>`).join('')}</ul><p>Later changes will show every affected dinner before saving.</p>` };
  }
  if (preview.type === 'shopping') {
    const groups = groceryGroups(state, plan.id);
    const checked = groups.filter((group) => groupStatus(group.lines) === 'Checked').length;
    const partly = groups.filter((group) => groupStatus(group.lines).startsWith('Partly')).length;
    const unavailable = groups.filter((group) => group.lines.some((line) => line.unavailable)).length;
    const partial = checked < groups.length || incompleteMeals(plan).length;
    return { title: partial ? 'Confirm partial shopping' : 'Confirm shopping', confirmLabel: 'Confirm shopping status', cancelLabel: 'Keep shopping', body: `<p>${checked} of ${groups.length} known items are checked.${partly ? ` ${partly} partly checked.` : ''} ${unavailable} marked unavailable.</p><p>${partial ? 'You can keep checking the rest and confirm again after another trip.' : 'You can still change the list and confirm again.'} This confirmation is kept in history and won't be edited.</p>` };
  }
  if (preview.type === 'leftover-preference') return { title: 'Leftovers from this meal', confirmLabel: 'Save choice', cancelLabel: 'Not now', body: futureFields(preview) + perishableField(preview) };
  const slot = plan.slots.find((item) => item.id === preview.slotId);
  if (preview.type === 'failed-leftovers') return { title: `Replace ${fullDay(slot.date)}'s leftovers`, confirmLabel: 'Save both choices', cancelLabel: 'Decide later', body: `<p>The leftovers didn't happen, so ${fullDay(slot.date)} needs a dinner now. Both choices are saved together.</p>${changeList(preview)}${futureFields(preview)}${groceryPreview(preview)}${perishableField(preview)}${sameDayTakeout(preview, slot) ? reasonField(preview) : ''}` };
  if (preview.type === 'correction') return { title: 'Correct the completed dinner', confirmLabel: 'Confirm takeout correction', cancelLabel: 'Keep the record', body: `<p>Record that the household got takeout instead. The dinner stays recorded, false cooking evidence is removed, and any dinner relying on its leftovers needs a replacement.</p>${changeList(preview)}${groceryPreview(preview)}${perishableField(preview)}${reasonField(preview)}` };
  return { title: 'Review the dinner changes', confirmLabel: 'Confirm these changes', cancelLabel: 'Keep the current plan', body: `<p>${preview.changes.length > 1 ? 'These dinners change together.' : 'Only this dinner changes.'} Other dates and completed dinners stay fixed.</p>${changeList(preview)}${groceryPreview(preview)}${perishableField(preview)}${sameDayTakeout(preview, slot) ? reasonField(preview) : ''}` };
}
function drawDialog() {
  const { title, body, confirmLabel, cancelLabel } = reviewContent(state.preview);
  const focused = document.activeElement?.id;
  document.querySelector('#dialog-content').innerHTML = `<header class="dialog-heading"><h2 id="dialog-title" tabindex="-1">${esc(title)}</h2><button type="button" class="icon-button" aria-label="Close review" data-action="close-dialog">${icon('close')}</button></header>${body}<p id="dialog-error" class="field-error" role="alert"></p><div class="actions">${action(confirmLabel, 'confirm-preview', 'primary')}${action(cancelLabel, 'close-dialog', 'secondary')}</div>`;
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}
function showDialog(preview) {
  if (!preview) { announce('This dinner is already selected.'); return; }
  state.preview = preview;
  const dialog = document.querySelector('#confirmation');
  drawDialog();
  dialog.showModal();
  dialog.scrollTop = 0;
  document.querySelector('#dialog-title').focus({ preventScroll: true });
}
// A changed pick rebuilds the review, so its dinners and groceries always match the menus.
function updatePreview() {
  const old = state.preview;
  const picks = Object.fromEntries([...document.querySelectorAll('[data-pick]')].map((el) => [el.dataset.pick, el.value]));
  const future = document.querySelector('[name="future"]:checked')?.value ?? null;
  const reason = document.querySelector('#recovery-reason')?.value;
  let next = old;
  if (old.type === 'repair') next = previewChoice(state, old.planId, old.slotId, old.choice, picks);
  if (old.type === 'correction') next = previewCorrection(state, old.planId, old.slotId, picks);
  if (old.type === 'failed-leftovers') next = previewFailedLeftovers(state, old.planId, old.slotId, picks[old.slotId], future);
  if (old.type === 'leftover-preference') next = { ...old, future };
  // A different list of fresh food needs a fresh answer.
  const risk = (preview) => perishableRisks(state, preview).map((item) => item.id).join();
  const perishableAcknowledged = !!document.querySelector('#perishable-ack')?.checked && risk(old) === risk(next);
  state.preview = { ...next, reason, perishableAcknowledged, fromConflict: old.fromConflict, expectedRevision: old.expectedRevision };
  drawDialog();
}
function announce(text) {
  const el = document.querySelector('#announcement');
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.textContent = ''; }, 6500);
}
const focusOn = (id) => document.getElementById(id)?.focus();
function activeSelector(el) {
  if (!el || el === document.body) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const keys = ['action', 'slot', 'item', 'id'].filter((key) => el.dataset?.[key]);
  return keys.length ? keys.map((key) => `[data-${key}="${CSS.escape(el.dataset[key])}"]`).join('') : null;
}
function render(focusHeading = false) {
  const main = document.querySelector('#main');
  const active = main.contains(document.activeElement) ? activeSelector(document.activeElement) : null;
  const cursor = document.activeElement?.selectionStart;
  const routes = [['today', 'Today'], ['plan', 'Plan'], ['shop', 'Shop'], ['recipes', 'Recipes'], ['household', 'Household']];
  const section = { recipe: 'recipes', 'new-week': 'plan' }[state.view] ?? state.view;
  document.querySelector('#navigation').innerHTML = routes.map(([id, name]) => `<a class="nav-link" href="#${id}" ${section === id ? 'aria-current="page"' : ''}>${icon(id)}<span>${name}</span></a>`).join('');
  let content;
  if (!state.access) content = heading('Your access has ended', 'The household creator has revoked this membership.') + `<section class="empty-state"><h2>Your unsaved draft is kept</h2><p>Household data is no longer shown. Ask the creator for a new invitation if you should still have access.</p>${action('Return to sample sign-in', 'return-sign-in')}</section>`;
  else if (state.loading) content = heading('Loading the household', 'Your dinners are being retrieved.') + `<section class="loading-view" aria-busy="true"><h2>Getting the week ready</h2><p>You can wait or try again. No empty week is being saved over your household.</p><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>${action('Finish sample loading', 'finish-loading', 'secondary')}</section>`;
  else if (state.invitation) content = invitationView();
  else content = ({ plan: planView, 'new-week': newWeekView, today: todayView, shop: shopView, recipes: recipesView, recipe: recipeView, household: householdView }[state.view] ?? planView)();
  main.innerHTML = content;
  for (const el of main.querySelectorAll('[data-partial]')) el.indeterminate = true;
  if (focusHeading) document.querySelector('#page-title')?.focus({ preventScroll: true });
  else if (active) {
    const el = main.querySelector(active);
    el?.focus({ preventScroll: true });
    if (typeof cursor === 'number' && el?.setSelectionRange && el.type === 'text') el.setSelectionRange(cursor, cursor);
  }
}
function navigate(view, recipeId = null) {
  Object.assign(state, { view, recipeId, recipeVersion: null, editSlotId: null, editRecipe: false, editing: null, recovery: null, message: '' });
  render(true);
  window.scrollTo({ top: 0, behavior: 'instant' });
}
// Moves to another destination with something already open there.
function openView(view, setup, focusId) {
  history.pushState(null, '', `#${view}`);
  navigate(view);
  if (setup) { setup(); render(true); }
  if (focusId) { const el = document.getElementById(focusId); el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true }); }
}
function openDinner(plan, slot) {
  openView('plan', () => { state.selectedPlanId = plan.id; state.editSlotId = slot.id; }, 'meal-choice');
}
function contextFrom(el) {
  if (Number(el.dataset.revision) !== state.revision) throw Error('The household changed. Review this dinner again before continuing.');
  const plan = planFor(state, el.dataset.plan);
  const slot = plan?.slots.find((s) => s.id === el.dataset.slot);
  if (!plan || !slot) throw Error('Choose the dinner and plan again.');
  return { plan, slot };
}
function reviewDinner(plan, slot, value) {
  showDialog(previewChoice(state, plan.id, slot.id, parseChoice(value), openPicks(state, plan.id, slot.id)));
}
function openFailedLeftovers(plan, slot) {
  showDialog(previewFailedLeftovers(state, plan.id, slot.id, defaultReplacement(state, plan.id, slot.id), null));
}
function complete(slot, timed) {
  completeSlot(state, slot, timed && slot.startedAt ? Math.floor((Date.now() - slot.startedAt) / 60000) : null);
  state.recovery = null;
  render();
  announce('Dinner recorded. Add feedback whenever it suits you.');
}
function report(result, message) {
  if (!result.ok) { announce(result.reason); return false; }
  render();
  if (message) announce(message);
  return true;
}
function confirmAction() {
  const { preview } = state;
  if (!preview) return;
  preview.perishableAcknowledged = !!document.querySelector('#perishable-ack')?.checked;
  if (document.querySelector('#recovery-reason')) preview.reason = document.querySelector('#recovery-reason').value;
  const result = preview.type === 'household' ? preview.expectedRevision === state.revision ? preview.run() : { ok: false, stale: true, reason: 'The household changed. Check this again before confirming.' } : confirmPreview(state, preview);
  if (!result.ok && !result.stale) {
    document.querySelector('#dialog-error').textContent = result.reason;
    const open = [...document.querySelectorAll('[data-pick]')].find((el) => !el.value) ?? (preview.future ? null : document.querySelector('[name="future"]')) ?? document.querySelector('#perishable-ack');
    open?.focus();
    return;
  }
  document.querySelector('#confirmation').close();
  if (!result.ok) {
    if (preview.choice && !state.conflict) { state.conflict = { planId: preview.planId, by: null, theirs: [], mine: { slotId: preview.slotId, choice: preview.choice, before: preview.changes[0].before } }; state.saveState = 'conflict'; openView('plan'); } else { state.message = result.reason; render(); }
    announce(result.reason);
    return;
  }
  state.editSlotId = null; state.recovery = null; state.message = ''; state.conflictError = '';
  state.saveState = state.conflict ? 'conflict' : 'saved';
  render(true);
  announce(preview.done ?? { week: 'The week is confirmed. Your shopping list is ready.', shopping: 'Shopping confirmation recorded. You can keep checking items.', 'leftover-preference': 'Saved for the next time you cook this meal.' }[preview.type] ?? 'Confirmed. The household history is retained.');
}
function householdDialog(title, body, confirmLabel, run, done) {
  showDialog({ type: 'household', title, body, confirmLabel, cancelLabel: 'Cancel', run, done, expectedRevision: state.revision });
}
function confirmRemoval(key, id) {
  if (key === 'remove-diner') {
    const diner = state.diners.find((item) => item.id === id);
    const theirs = state.restrictions.filter((item) => item.dinerId === id);
    const member = state.members.find((item) => sameText(item.name, diner.name));
    householdDialog(`Remove ${diner.name} from dinners?`, `<ul class="changes"><li>Future dinners won't expect ${esc(diner.name)}.</li><li>Recorded dinners keep ${esc(diner.name)}'s responses.</li>${theirs.length ? `<li>${esc(theirs.map((item) => item.label).join(', '))} stays as a restriction for everyone. Remove it separately if it no longer applies.</li>` : ''}${member ? `<li>${esc(member.name)}'s account access doesn't change.</li>` : ''}</ul>`, 'Remove diner', () => removeDiner(state, id), `${diner.name} removed. Recorded dinners are unchanged.`);
  }
  if (key === 'remove-restriction') {
    const item = state.restrictions.find((entry) => entry.id === id);
    const waiting = state.meals.filter((meal) => !meal.safe).length;
    householdDialog(`Remove ${item.label}?`, `<ul class="changes"><li>The app will stop asking you to check meals against it.</li><li>${waiting ? `${plural(waiting, 'meal that still needs', 'meals that still need')} review will stay that way until you confirm ${waiting === 1 ? 'it' : 'them'}.` : 'Your confirmed meals stay confirmed.'}</li><li>No planned dinner changes.</li></ul>`, 'Remove restriction', () => removeRestriction(state, id), 'Restriction removed. No meal was confirmed for you.');
  }
  if (key === 'revoke-member') {
    const member = state.members.find((item) => item.id === id);
    const diner = state.diners.find((item) => sameText(item.name, member.name));
    householdDialog(`Revoke access for ${member.name}?`, `<ul class="changes"><li>${esc(member.name)} can't open or edit this household from now on.</li><li>Everything they already saved stays.</li>${diner ? `<li>${esc(diner.name)} stays on the diner list. Remove the diner separately if they no longer eat with you.</li>` : ''}<li>To return, they need a new invitation.</li></ul>`, 'Revoke access', () => revokeMember(state, id), `${member.name}'s access is revoked.`);
  }
  if (key === 'cancel-invitation') {
    const item = state.invitations.find((entry) => entry.id === id);
    householdDialog('Cancel this invitation?', `<p>${esc(item.email)} won't be able to join with it. You can invite them again later.</p>`, 'Cancel invitation', () => cancelInvitation(state, id), 'Invitation cancelled.');
  }
}
function applyScenario(name) {
  announce('');
  state = createDemoState();
  const plan = currentPlan(state);
  const [monday, tuesday] = plan.slots;
  if (!['week', 'empty', 'invite', 'no-plan'].includes(name)) plan.confirmed = true;
  if (name === 'shopping') state.view = 'shop';
  if (['cooking', 'feedback', 'broken', 'multiple', 'no-plan', 'source-correction'].includes(name)) state.view = 'today';
  if (name === 'feedback') { completeSlot(state, monday); state.showFeedback = true; }
  if (name === 'broken') { completeSlot(state, monday); recordFeedback(state, plan.id, monday.id, ['accepted', 'accepted', 'accepted'], 25, false); state.sampleDate = tuesday.date; }
  if (name === 'multiple') state.plans.push({ ...structuredClone(plan), id: 'plan-overlap', name: `${plan.name}, catch-up plan`, slots: plan.slots.map((s, i) => ({ ...s, id: `other-${i}`, sourceId: null, mealId: { 0: 'chili', 1: 'chickpea-spinach-curry' }[i] ?? s.mealId })) });
  if (name === 'empty' || name === 'invite') Object.assign(state, { plans: [], selectedPlanId: null, meals: [], diners: [], restrictions: [], invitations: [], members: state.members.slice(0, 1) });
  if (name === 'empty') state.view = 'household';
  if (name === 'invite') state.invitation = true;
  if (name === 'loading') state.loading = true;
  if (['pending', 'failed'].includes(name)) state.saveState = name;
  if (name === 'conflict') startConflict(state);
  if (name === 'revoked') state.access = false;
  if (name === 'library') { state.largeLibrary = true; state.view = 'recipes'; }
  if (name === 'source-correction') { completeSlot(state, monday); completeSlot(state, tuesday); }
  document.querySelector('#confirmation').close();
  document.querySelector('#situations').open = false;
  document.querySelector('#sample-date').value = state.sampleDate;
  document.querySelector('#sample-actor').value = state.actorId;
  history.replaceState(null, '', `#${state.view}`);
  render(true); window.scrollTo({ top: 0, behavior: 'instant' });
}
function leaveWeekSetup(message = '') {
  state.weekDraft = null;
  openView('plan', () => { state.message = message; });
}

const clicks = {
  'close-dialog': () => document.querySelector('#confirmation').close(),
  'confirm-preview': confirmAction,
  'finish-save': () => { state.saveState = 'saved'; render(); announce('Sample save completed. Your draft is retained.'); },
  retry: () => clicks['finish-save'](),
  'finish-loading': () => { state.loading = false; render(true); },
  'return-sign-in': () => { applyScenario('invite'); document.querySelector('#scenario').value = 'invite'; },
  'accept-invite': () => { state.invitation = false; openView('household'); },
  // Conflict
  'open-conflict': () => openView('plan', null, 'conflict-title'),
  'keep-household': () => { state.conflictError = ''; keepHousehold(state); render(true); announce('The household’s version is kept. Your draft was discarded.'); },
  'reapply-draft': () => {
    try {
      const preview = reapplyDraft(state);
      if (preview) { state.conflictError = ''; showDialog(preview); return; }
      state.conflictError = 'The household’s version already has this dinner. Keep it to finish.';
    } catch (error) { state.conflictError = `Your change no longer fits. ${error.message}`; }
    render();
  },
  // New week
  'new-week': () => { beginWeek(); openView('new-week'); },
  'week-back': () => { state.weekDraft.result = null; state.weekDraft.note = ''; render(true); window.scrollTo({ top: 0, behavior: 'instant' }); },
  'cancel-week': () => leaveWeekSetup(),
  'save-week': () => {
    const result = saveDraftWeek(state, state.weekDraft.result);
    if (!result.ok) { render(true); announce(result.reason); return; }
    leaveWeekSetup('Draft saved. Adjust any dinner, then confirm the week.');
  },
  'open-plan': (el) => openView('plan', () => { state.selectedPlanId = el.dataset.plan; }),
  'open-overlap': () => { const clash = overlappingPlan(state, state.selectedPlanId); openView('plan', () => { state.selectedPlanId = clash.id; state.message = 'This week is already confirmed. Change its dinners here.'; }); },
  'discard-draft': () => { const plan = currentPlan(state); householdDialog('Discard this draft?', `<p>${esc(plan.name)} and its seven draft dinners will be removed. Your meals and other weeks stay.</p>`, 'Discard draft', () => discardDraft(state, plan.id), 'Draft discarded.'); },
  'confirm-week': () => {
    const ready = readiness(state);
    if (!ready.compatible || !ready.capacity || !ready.leftovers) { announce('Some dinners need review first. Check the marked rows.'); return; }
    showDialog({ type: 'week', planId: currentPlan(state).id, expectedRevision: state.revision });
  },
  // Dinner changes
  'edit-slot': (el) => {
    const { plan, slot } = contextFrom(el);
    if (brokenDinners(state, plan.id).includes(slot)) { openFailedLeftovers(plan, slot); return; }
    state.editSlotId = state.editSlotId === slot.id ? null : slot.id;
    render();
    focusOn(state.editSlotId ? 'meal-choice' : `change-${slot.id}`);
  },
  'cancel-edit': () => { const id = state.editSlotId; state.editSlotId = null; render(); focusOn(`change-${id}`); },
  'review-repair': (el) => {
    const { plan, slot } = contextFrom(el);
    const choice = document.querySelector('#meal-choice').value;
    if (!choice) { announce('Choose a dinner that fits this date.'); focusOn('meal-choice'); return; }
    reviewDinner(plan, slot, choice);
  },
  'broken-repair': (el) => { const { plan, slot } = contextFrom(el); openFailedLeftovers(plan, slot); },
  'open-dinner': (el) => { const { plan, slot } = contextFrom(el); openView('plan', () => { state.selectedPlanId = plan.id; }, `change-${slot.id}`); },
  'open-affected': (el) => { const plan = state.plans.find((item) => brokenDinners(state, item.id).some((slot) => slot.mealId === el.dataset.meal)); openView('plan', () => { state.selectedPlanId = plan.id; }); },
  history: (el) => { location.hash = `record/${el.dataset.plan}/${el.dataset.slot}`; },
  // Recipes
  'open-recipe': (el) => { history.pushState(null, '', `#recipe-${el.dataset.meal}`); navigate('recipe', el.dataset.meal); if (el.dataset.version) { state.recipeVersion = el.dataset.version; render(true); } },
  'toggle-meal-form': () => { state.showMealForm = !state.showMealForm; render(); focusOn('meal-name'); },
  'clear-search': () => { state.query = ''; state.category = 'All'; render(); focusOn('recipe-search'); },
  'confirm-safety': (el) => {
    if (!document.querySelector('#compatibility-reviewed').checked) { announce('Tick the box first. Compatibility needs your explicit confirmation.'); focusOn('compatibility-reviewed'); return; }
    ownMeal(el.dataset.meal).safe = true;
    state.revision++;
    render(true);
    announce('Compatibility confirmed by your household.');
  },
  'edit-recipe': (el) => { state.message = ''; state.editRecipe = { fields: recipeFields(ownMeal(el.dataset.meal)), errors: {} }; render(true); window.scrollTo({ top: 0, behavior: 'instant' }); },
  'cancel-recipe': () => { state.editRecipe = false; render(); focusOn('edit-recipe'); },
  'future-leftovers': (el) => showDialog({ type: 'leftover-preference', mealId: el.dataset.meal, future: null, expectedRevision: state.revision }),
  // Shopping
  unavailable: (el) => { const group = groceryGroups(state).find((item) => item.id === el.dataset.item); const undo = group.lines.some((line) => line.unavailable); report(setShoppingItem(state, state.selectedPlanId, group.id, undo ? 'open' : 'unavailable'), undo ? `${group.name} is back on the list.` : `${groupStatus(group.lines).startsWith('Partly') ? `The rest of ${group.name}` : group.name} marked unavailable. Affected dinners are listed above.`); },
  'clear-unavailable': (el) => { if (report(clearUnavailable(state, state.selectedPlanId, el.dataset.item), 'Meals that use it can be offered again.')) focusOn('page-title'); },
  'confirm-shopping': () => showDialog({ type: 'shopping', planId: currentPlan(state).id, expectedRevision: state.revision }),
  'shopping-repair': () => { const [first] = affectedByUnavailable(state, state.selectedPlanId); openView('plan', null, `change-${first.slotId}`); },
  'change-from-shop': (el) => { const { plan, slot } = contextFrom(el); openDinner(plan, slot); },
  // Today
  'choose-today-plan': (el) => { state.todayChoice = { planId: el.dataset.plan, slotId: el.dataset.slot, date: state.sampleDate }; state.selectedPlanId = el.dataset.plan; render(true); },
  'start-cooking': (el) => { const { slot } = contextFrom(el); slot.startedAt = Date.now(); render(); announce('Cooking started. Elapsed time uses this recorded start.'); },
  'dinner-ready': (el) => complete(contextFrom(el).slot, true),
  'record-without-timing': (el) => complete(contextFrom(el).slot, false),
  'toggle-feedback': () => { state.showFeedback = !state.showFeedback; render(); },
  'correct-dinner': (el) => { const { plan, slot } = contextFrom(el); showDialog(previewCorrection(state, plan.id, slot.id, openPicks(state, plan.id, slot.id))); },
  'recovery-options': (el) => { const { plan, slot } = contextFrom(el); state.recovery = { planId: plan.id, slotId: slot.id, kind: '' }; render(); document.querySelector('#recovery-title').scrollIntoView({ block: 'center' }); focusOn('recovery-title'); },
  'close-recovery': () => { state.recovery = null; render(); focusOn('recovery-open'); },
  // Household
  'edit-diner': (el) => { state.editing = { type: 'diner', id: el.dataset.id }; render(); focusOn('rename-diner'); },
  'edit-restriction': (el) => { state.editing = { type: 'restriction', id: el.dataset.id }; render(); focusOn('edit-restriction-label'); },
  'cancel-household-edit': () => { const { id } = state.editing; state.editing = null; render(); focusOn(`edit-${id}`); },
};
for (const key of ['remove-diner', 'remove-restriction', 'revoke-member', 'cancel-invitation']) clicks[key] = (el) => confirmRemoval(key, el.dataset.id);
const whilePending = ['close-dialog', 'finish-save', 'retry', 'finish-loading', 'return-sign-in', 'open-plan', 'history', 'open-recipe', 'open-dinner', 'clear-search'];

const submits = {
  'week-form': () => { state.weekDraft.note = ''; state.weekDraft.result = buildWeek(state, state.weekDraft.start, state.weekDraft.nights); render(true); window.scrollTo({ top: 0, behavior: 'instant' }); },
  'recovery-form': (form, values) => { const { plan, slot } = contextFrom(form); const kind = values.get('kind'); reviewDinner(plan, slot, values.get('choice') ?? kind); },
  'feedback-form': (form, values) => {
    const slot = slotFor(state, form.dataset.plan, form.dataset.slot);
    const responses = dinerNames(slot).map((_, i) => values.get(`person-${i}`) || null);
    const effort = values.get('effort');
    const leftover = values.get('leftovers');
    recordFeedback(state, form.dataset.plan, form.dataset.slot, responses, effort === null || effort === '' ? null : Number(effort), leftover === null || leftover === 'unknown' ? null : leftover === 'yes');
    const broken = brokenDinners(state, form.dataset.plan).length;
    render(broken > 0);
    if (broken) window.scrollTo({ top: 0, behavior: 'instant' });
    announce(broken ? 'Feedback saved. The leftover dinner needs another plan.' : responses.includes('rejected') ? 'Feedback saved. The shared dinner was not accepted by everyone; individual acceptance is retained.' : 'Feedback saved. Unreported and neutral responses remain distinct.');
  },
  'diner-form': (form, values) => { if (report(addDiner(state, values.get('name')), 'Diner added.')) focusOn('diner-name'); },
  'rename-form': (form, values) => { const { id } = form.dataset; const result = renameDiner(state, id, values.get('name')); if (result.ok) state.editing = null; if (report(result, 'Name saved. Recorded dinners keep the earlier name.')) focusOn(`edit-${id}`); },
  'restriction-form': (form, values) => { if (report(saveRestriction(state, { label: values.get('restriction'), dinerId: values.get('person') }), 'Restriction saved. Every meal needs a compatibility check.')) focusOn('page-title'); },
  'edit-restriction-form': (form, values) => { const { id } = form.dataset; const result = saveRestriction(state, { id, label: values.get('restriction'), dinerId: values.get('person') }); if (result.ok) state.editing = null; if (report(result, result.changed ? 'Restriction saved. Every meal needs a compatibility check.' : 'Nothing changed.')) focusOn(result.changed ? 'page-title' : `edit-${id}`); },
  'meal-form': (form, values) => { if (report(addMeal(state, values.get('name')), state.restrictions.length ? 'Meal added. Check its compatibility before planning it.' : 'Meal added. Ingredients and effort remain unknown.')) { form = document.querySelector('#meal-form'); form.reset(); focusOn('meal-name'); } },
  'member-form': (form, values) => { if (report(inviteMember(state, values.get('email')), 'Sample invitation created. No email was sent.')) focusOn('member-email'); },
  'invite-form': () => { if (document.querySelector('#invite-email').value !== 'alex@example.test') { announce('This sample invitation belongs to alex@example.test. Use that verified address.'); return; } state.inviteStep = 1; render(true); },
  'recipe-form': (form, values) => {
    const id = form.dataset.meal;
    const fields = { ...Object.fromEntries(values), handsOff: values.has('handsOff'), leftovers: values.has('leftovers') };
    const result = updateMeal(state, id, fields);
    if (!result.ok) { state.editRecipe = { fields, errors: result.errors }; render(); form = document.querySelector('#recipe-form'); form.querySelector('[aria-invalid]')?.focus(); if (result.reason) announce(result.reason); return; }
    const affected = state.plans.flatMap((plan) => plan.slots.filter((slot) => slot.mealId === id && slotIssues(state, plan.id, slot.id).length).map((slot) => longDate(slot.date)));
    state.editRecipe = false;
    state.message = `Recipe saved.${affected.length ? ` These dinners are marked in Plan: ${affected.join('; ')}.` : ''}`;
    render(true); window.scrollTo({ top: 0, behavior: 'instant' });
  },
};

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const key = el.dataset.action;
    try {
      if (key.startsWith('go-')) { const view = key.slice(3); state.historyTarget = null; if (location.hash === `#${view}`) navigate(view); else location.hash = view; return; }
      if (state.saveState === 'pending' && !whilePending.includes(key)) { announce('Please wait for the current save before changing the week.'); return; }
      clicks[key]?.(el);
    } catch (error) { announce(error.message); }
  });
  document.addEventListener('input', (event) => { if (event.target.id === 'recipe-search') { state.query = event.target.value; render(); } });
  document.addEventListener('change', (event) => {
    const el = event.target;
    if (el.id === 'scenario') { applyScenario(el.value); return; }
    if (el.id === 'sample-date') { if (!el.value) return; state.sampleDate = el.value; Object.assign(state, { todayChoice: null, historyTarget: null, recovery: null, showFeedback: false }); if (state.view === 'today') history.replaceState(null, '', '#today'); render(); return; }
    if (el.id === 'sample-actor') { state.actorId = el.value; state.access = state.members.some((member) => member.id === el.value); state.editing = null; render(); return; }
    if (el.matches('[data-capacity-control]')) {
      const result = changeCapacity(state, el.dataset.plan, el.dataset.slot, el.value, Number(el.dataset.revision));
      if (!result.ok) { render(); announce(result.reason); return; }
      if (result.changed) { render(); announce('Cooking availability saved. Review any dinner that no longer fits this date.'); }
      return;
    }
    if (el.matches('[data-pick], [name="future"]')) { try { updatePreview(); } catch (error) { document.querySelector('#dialog-error').textContent = error.message; } return; }
    if (el.id === 'week-start') {
      // Typing a date passes through other valid dates, so the input itself is never redrawn.
      if (!el.validity.valid || !el.value) return;
      state.weekDraft.start = el.value;
      document.querySelector('#week-dates').textContent = `Seven dinners: ${weekLabel(el.value)}`;
      document.querySelector('#week-nights').innerHTML = newWeekView(true);
      return;
    }
    if (el.dataset.night) { state.weekDraft.nights[el.dataset.night] = { ...draftNight(el.dataset.night), capacity: el.value }; return; }
    if (el.dataset.takeout) { state.weekDraft.nights[el.dataset.takeout] = { ...draftNight(el.dataset.takeout), takeout: el.checked }; render(); return; }
    if (el.name === 'kind' && el.form?.id === 'recovery-form') { state.recovery.kind = el.value; render(); return; }
    if (el.id === 'plan-choice') { state.selectedPlanId = el.value; state.editSlotId = null; state.message = ''; render(); return; }
    if (el.id === 'recipe-category') { state.category = el.value; render(); return; }
    if (el.id === 'recipe-version') { state.recipeVersion = el.value || null; render(); return; }
    if (el.id === 'recipe-zip') { document.querySelector('#import-note').textContent = 'Sample import review: add as a new meal, link to an existing meal, or save recipe only. The selected file has not been read or uploaded.'; return; }
    if (el.type === 'checkbox' && el.dataset.item) report(setShoppingItem(state, state.selectedPlanId, el.dataset.item, el.checked ? 'checked' : 'open'));
  });
  document.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (state.saveState === 'pending') { announce('Please wait for the current save before changing anything.'); return; }
    try { submits[form.id]?.(form, new FormData(form)); } catch (error) { announce(error.message); }
  });
  document.querySelector('#confirmation').addEventListener('close', () => { state.preview = null; });
  document.querySelector('#reset-demo').addEventListener('click', () => { document.querySelector('#scenario').value = 'week'; applyScenario('week'); });
  const views = ['today', 'plan', 'new-week', 'shop', 'recipes', 'household'];
  // A dinner record has its own address, so Today always leaves it and Back returns to it.
  const openRoute = () => {
    const hash = location.hash.slice(1);
    const [, planId, slotId] = hash.match(/^record\/([^/]+)\/([^/]+)$/) ?? [];
    state.historyTarget = slotFor(state, planId, slotId)?.completed ? { planId, slotId } : null;
    if (state.historyTarget) state.showFeedback = true;
    if (hash.startsWith('recipe-')) return ['recipe', hash.slice(7)];
    return [planId ? 'today' : views.includes(hash) ? hash : 'plan'];
  };
  window.addEventListener('hashchange', () => navigate(...openRoute()));
  [state.view, state.recipeId = null] = openRoute();
  render();
}
