import { describe, expect, it } from 'vitest'
import { createEmptyAppState } from '../state/storage'
import { allFoods } from './foods'
import { sortMeals, type Answers } from './restrictionSort'

function sorted(labels: string | string[], ingredients: string[] | undefined, { name = 'Dinner', instructions, answers }: { name?: string; instructions?: string[]; answers?: Answers } = {}) {
  const state = createEmptyAppState()
  state.household.hardRestrictions = [labels].flat().map((label, index) => ({ id: `r${index}`, label }))
  state.meals = [{ id: 'm', name, active: true }]
  if (ingredients) state.recipes = [{ id: 'x', mealId: 'm', title: name, ingredients, ...(instructions && { instructions }) }]
  const [{ group, reasons }] = sortMeals(state, state.meals, answers)
  return [group, ...reasons.map((reason) => `${reason.kind}: ${reason.text}`)]
}

describe('sorting meals against restrictions', () => {
  it('needs every ingredient recognized before a meal is likely fine', () => {
    expect(sorted('Dairy', ['1 1/2 lbs boneless chicken thighs, diced', '2 cloves garlic, minced', 'Salt and pepper, to taste', 'For the sauce:', '1 cup coconut milk'])).toEqual(['likely'])
    expect(sorted('Dairy', ['1 lb chicken', '1 tbsp Zorbo'])).toEqual(['unsure', 'unknown: 1 tbsp Zorbo'])
    expect(sorted('Dairy', ['2 cups'])).toEqual(['unsure', 'unknown: 2 cups'])
    expect(sorted('Dairy', undefined)).toEqual(['unsure', 'no-ingredients: Dinner'])
    expect(sorted('Dairy', [])).toEqual(['unsure', 'no-ingredients: Dinner'])
  })

  it.each([
    ['Dairy-free', '2 tbsp unsalted butter'], ['milk allergy', '1 cup shredded Parmesan'], ['Gluten', '1 cup all-purpose flour'], ['Celiac disease', '12 oz spaghetti'], ['Eggs', '2 large eggs'], ['Tree nuts', '1/2 cup chopped walnuts'],
    ['Nuts', '1 tbsp peanut butter'], ['Shellfish', '1 lb shrimp, deveined'], ['Fish', '1 tsp Worcestershire sauce'], ['No sesame', '1 tbsp tahini'], ['Soy', '2 tbsp soy sauce'], ['Vegetarian', '2 cups chicken broth'], ['Vegan', '1 tbsp honey'], ['Mushrooms', '8 oz cremini mushrooms'], ['Pork', '4 slices bacon'],
  ])('puts %s with %s under likely not', (label, line) => expect(sorted(label, ['1 onion', line])[0]).toBe('unlikely'))

  it.each([
    ['Dairy', '1 cup almond milk'], ['Dairy', '1 butternut squash'], ['Dairy', '1 tbsp peanut butter'], ['Eggs', '1 eggplant'], ['Tree nuts', '1 tsp nutmeg'], ['Shellfish', '1 cup oyster mushrooms'], ['Wheat', '1 cup almond flour'],
  ])('does not mistake a longer name: %s and %s', (label, line) => expect(sorted(label, [line])).toEqual(['likely']))

  it('mentions a packaged food that seldom contains what is avoided', () => {
    expect(sorted('Shellfish', ['1 onion', '1 tbsp mustard'])).toEqual(['likely', 'packaged: mustard'])
  })

  it.each([
    ['Gluten', '1 lb fried chicken'], ['Gluten', '1 cup chicken coating mix'], ['Eggs', '2 cups potato salad'], ['Soy', '2 cups fried rice'], ['Soy', '1 lb marinated chicken'], ['Dairy', '1 cup seasoned potatoes'], ['Dairy', '2 cups creamy tomatoes'],
    ['Nuts', '1 cup vegan cheese'], ['Nuts', '1 cup gluten-free flour'], ['Soy', '2 tbsp vegan butter'], ['Soy', '1 lb plant-based ground beef'], ['Gluten', '1 lb vegan chicken'], ['Coconut', '1 cup vegan cream'],
    ['Vegetarian', '2 cups broth'], ['Beef', '1 cup stock'], ['Vegetarian', '2 bouillon cubes'], ['Vegetarian', '1 packet onion soup mix'], ['Gluten', '1 tbsp gochujang'], ['Gluten', '1 cup alfredo sauce'], ['Gluten', '8 soft taco shells'], ['Gluten', '8 oz tempeh'], ['Gluten', '1 tsp curry powder'], ['Fish', '1 tbsp ponzu'],
    ['Nuts', '4 cookies'], ['Nuts', '1 cup ice cream'], ['Eggs', '1 cup ice cream'], ['Eggs', '10 chicken nuggets'], ['Pork', '1 lb turkey sausage'], ['Pork', '4 egg rolls'], ['Vegetarian', '1 lb ravioli'], ['Vegetarian', '8 flour tortillas'], ['Pork', '1 can baked beans'], ['Dairy', '2 cups mashed potatoes'], ['Soy', '1 can tuna'],
    ['Corn', '1 bag frozen mixed vegetables'], ['Honey', '1 cup bbq sauce'], ['Coconut', '1 cup granola'], ['Chickpeas', '1 cup hummus'], ['Garlic', '1 cup hummus'], ['Garlic', '2 tbsp pesto'],
    ['Poultry', '8 boneless skinless thighs, with salt and pepper'], ['Vegetarian', '1 tenderloin, seasoned with salt'], ['Eggs', '2 whites, beaten with sugar'], ['Dairy', '4 slices American, on potatoes'], ['Dairy', '1 cup Mexican blend, for the potatoes'], ['Wheat', '2 cups \ufb02our and 1 tsp salt'], ['Dairy', '1 cup 牛奶 and rice'],
    ['Shell fish', '1 lb shrimp'], ['Peppers', '2 jalapenos'], ['Fruit', '1 cup strawberries'], ['Berries', '1 cup strawberries'], ['Dairy', 'Toppings (cheese, sour cream):'], ['Dairy', 'Butter:'], ['Peanuts', '2 tbsp vegetable oil'],
    ['Gluten', '1 lb chicken (breaded)'], ['Gluten', '1 cup rice (Rice-A-Roni)'], ['Dairy', '2 potatoes (topped with Velveeta)'], ['Dairy', '1 cup spinach (creamed)'], ['Dairy', '1 lb spinach (Boursin'], ['Pork', '1 lb green beans (with speck)'], ['Soy', '1 lb ground beef (or Impossible)'],
    ['Fish', '4 fillets, with salt and pepper'], ['Dairy', '1 cup skim, for the potatoes'], ['Gluten', '1 lb chicken tenders, frozen'], ['Gluten', '1 lb chicken strips'], ['Mushrooms', '1 cup shiitakes'], ['Mushrooms', '2 portobellos'], ['Lettuce', '1 head romaine'], ['Cilantro', '1 tsp coriander'], ['Corn', '1 tbsp grape jelly'], ['Dairy', '1 stick, melted'],
  ])('never calls it likely fine: %s and %s', (label, line) => expect(sorted(label, ['1 onion', line])[0]).not.toBe('likely'))

  it.each([['Gluten', 'Serve in warm tortillas.'], ['Gluten', 'Add the broth and Worcestershire.'], ['Dairy', 'Top with parm.']])('reads the method: %s and %s', (label, step) => expect(sorted(label, ['1 onion'], { instructions: [step] })[0]).toBe('unsure'))

  it('names every food made of several things, or asks about it', () => {
    for (const food of allFoods) if (food.made) for (const label of ['Dairy', 'Shellfish', 'Honey']) expect([food.phrase, ...sorted(label, [food.phrase])].length, `${label}: ${food.phrase}`).toBeGreaterThan(2)
  })

  it('leaves labels, claims, choices and close relatives to a person', () => {
    expect(sorted('Gluten', ['1 cup beef broth'])).toEqual(['unsure', 'label: beef broth'])
    expect(sorted('Dairy', ['1 cup vegan cheese'])).toEqual(['unsure', 'label: vegan cheese'])
    expect(sorted('Gluten', ['1 cup gluten-free flour'])).toEqual(['unsure', 'label: gluten free flour'])
    expect(sorted('Dairy', ['2 tbsp butter or olive oil'])).toEqual(['unsure', 'choice: butter'])
    expect(sorted('Dairy', ['1 or 2 tbsp butter'])).toEqual(['unlikely', 'contains: butter'])
    expect(sorted('Tree nuts', ['1/4 cup cashews (optional)'])).toEqual(['unsure', 'choice: cashew'])
    expect(sorted('Almonds', ['1 cup walnuts'])).toEqual(['unsure', 'label: walnut'])
    expect(sorted('Tomatoes', ['1 tbsp ketchup'])).toEqual(['unsure', 'label: ketchup'])
  })

  it('looks at the name and method too, because an ingredient list can be incomplete', () => {
    expect(sorted('Shellfish', ['1 lb rice'], { name: 'Shrimp and rice' })).toEqual(['unsure', 'name: shrimp'])
    expect(sorted('Dairy', ['1 lb rice'], { name: 'Chocolate rice' })[0]).toBe('unsure')
    expect(sorted('Dairy', ['1 lb rice'], { instructions: ['Stir in the butter.'] })).toEqual(['unsure', 'method: butter'])
    expect(sorted('Eggs', ['1 lb rice'], { instructions: ['Stir in the ranch seasoning.'] })).toEqual(['unsure', 'label: ranch seasoning'])
  })

  it('never calls a meal likely fine for a restriction it does not understand', () => {
    expect(sorted('Low sodium', ['1 onion'])).toEqual(['unsure', 'restriction: Low sodium'])
    expect(sorted(['Nuts except almonds'], ['1 onion'])[0]).toBe('unsure')
    expect(sorted(['Eggs', 'Low sodium'], ['1 egg'])[0]).toBe('unlikely')
  })

  it('uses what the household said about an ingredient, but not to clear a clear match', () => {
    const say = (text: string, answer: 'fine' | 'avoid') => new Map([[text, answer]])
    expect(sorted('Gluten', ['1 cup beef broth'], { answers: say('beef broth', 'fine') })).toEqual(['likely'])
    expect(sorted('Gluten', ['1 cup beef broth'], { answers: say('beef broth', 'avoid') })).toEqual(['unlikely', 'contains: beef broth'])
    expect(sorted('Dairy', ['2 tbsp butter'], { answers: say('butter', 'fine') })).toEqual(['unlikely', 'contains: butter'])
  })

  it('counts every recipe of a meal, and leaves out a removed person', () => {
    const state = createEmptyAppState()
    state.household = { diners: [{ id: 'gone', name: 'Sam', active: false }], hardRestrictions: [{ id: 'a', label: 'Dairy' }, { id: 'b', label: 'Eggs', dinerId: 'gone' }], scheduleExceptions: [] }
    state.meals = [{ id: 'm', name: 'Dinner', active: true }]
    state.recipes = [{ id: 'x', mealId: 'm', title: 'One', ingredients: ['2 eggs'] }]
    expect(sortMeals(state, state.meals)[0].group).toBe('likely')
    state.recipes.push({ id: 'y', mealId: 'm', title: 'Two', ingredients: ['1 cup milk'] })
    expect(sortMeals(state, state.meals)[0].group).toBe('unlikely')
  })
})
