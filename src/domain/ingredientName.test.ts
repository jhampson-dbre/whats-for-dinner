import { describe, expect, it } from 'vitest'
import { readIngredient } from './ingredientName'

const product = (line: string) => readIngredient(line).product
const amounts = (line: string) => readIngredient(line).amounts.map(({ from, to, unit }) => `${Number(from.toFixed(3))}${to ? `-${Number(to.toFixed(3))}` : ''} ${unit}`.trim()).join(' + ')

describe('what an ingredient line asks to buy', () => {
  it.each([
    ['chicken breast', ['3 boneless skinless chicken breast', '1.5 lb chicken breast', '6 cups shredded cooked chicken breast', '3 large boneless, skinless chicken breasts (about 2 lb), cut into 1-inch cubes', '2 lbs. raw chicken breast, pounded thin']],
    ['chicken thigh', ['1 lb chicken thighs', '6 chicken thighs, skin removed', '1 lb skin-on chicken thighs']],
    ['onion', ['1 onion', '1 large yellow onion, finely diced', '½ cup chopped onion', '1 onion (about 1 cup)']],
    ['green onion', ['1 bunch green onions', '4 scallions, thinly sliced', '2 spring onions']],
    ['garlic', ['3 cloves garlic, minced', '2 garlic cloves', '1 head garlic', '1 clove of garlic']],
    ['canned black bean', ['1 (15 oz) can black beans, drained and rinsed', '2 cans black beans', '1 cup black beans, drained', '1 (15 oz) canned black beans, drained']],
    ['all purpose flour', ['1 cup flour', '1 cup plus 2 tbsp all-purpose flour', '2 cups plain flour, plus more for dusting']],
    ['butter', ['1 stick butter, melted', '2 tbsp butter or as needed', '1 cup butter, at room temperature', '1 tbsp butter, plus more for the pan']],
    ['unsalted butter', ['1 cup unsalted butter', '1 cup butter (unsalted)']],
    ['frozen pea', ['1 cup frozen peas, thawed', '1 cup peas (frozen)']],
    ['frozen spinach', ['10 oz frozen spinach, thawed and squeezed dry']],
    ['mayonnaise', ['2 tbsp mayo', '1/4 cup mayonnaise']],
    ['parmesan cheese', ['1/2 cup freshly grated Parmesan', '1 oz parmesan cheese, for serving']],
    ['cumin', ['1 tsp cumin', '1 tsp ground cumin', '1 tsp cumin powder']],
    ['celery', ['3 celery stalks', '2 stalks celery, chopped', '1 cup celery']],
    ['black pepper', ['1/2 tsp pepper', 'freshly ground black pepper, to taste', '1 tsp cracked black pepper']],
    ['peppers', ['2 peppers, sliced', '1 pepper']],
    ['salt and black pepper', ['Salt & pepper', 'salt and pepper to taste']],
    ['egg', ['2 eggs, beaten', '1 large egg', '1 dozen eggs']],
    ['ginger', ['1 tbsp fresh ginger, grated', '2-inch piece ginger']],
    ['cheese', ['1 cup cheese, such as cheddar', '1 cup shredded cheese']],
    ['hot sauce', ['1 tsp hot sauce', '1 tsp hot sauce (such as Frank’s)']],
    ['dry white wine', ['1/4 cup dry white wine']],
    ['lemon juice', ['2 tbsp lemon juice', '2 tbsp lemon juice (from 1 lemon)']],
  ])('is %s', (expected, lines) => expect(lines.map(product)).toEqual(lines.map(() => expected)))

  it.each([
    ['2 tbsp butter', ['2 tbsp vegan butter', '1 cup butter substitute', '1 cup butter (dairy free)', '1 cup butter, or margarine', '1 cup butter (or vegan butter)', '1 cup peanut butter', '1 cup butter, plus 2 tbsp olive oil', '2 tbsp apple butter']],
    ['1 cup milk', ['1 cup non-dairy milk', '1 cup milk, non-dairy', '1 cup lactose-free milk', '1 cup oat milk', '1 cup milk (such as almond milk)', '1 cup milk (I use oat milk)', '1 cup milk of choice', '1 cup 2% milk', '1 cup skim milk', '1 cup coconut milk', '1 cup milk chocolate']],
    ['1 cup cheese', ['1 cup cheese (such as cashew cheese)', '1 cup cheese from cashews', '1 cup vegan cheese', '1 cup cream cheese']],
    ['2 tbsp olive oil', ['2 tbsp olive oil or avocado oil', '2 tbsp avocado oil or olive oil', '2 tbsp oil', '2 tbsp sesame oil']],
    ['1 cup corn', ['1 can corn', '1 cup frozen corn', '1 cup fresh or frozen corn', '1 cup corn chips']],
    ['1/4 cup basil', ['1 tsp dried basil', '1 tsp dry basil']],
    ['1 lb beef', ['1 lb ground beef', '1 lb beef, ground', '1 lb minced beef', '1 lb beef mince', '1 cup beef broth', '1 lb stew beef']],
    ['1 lb turkey', ['1 lb ground turkey', '1 lb turkey bacon', '1 lb ground chicken or turkey']],
    ['1 lb chicken', ['2 lb chicken bones', '1 whole chicken', '1 lb chicken sausage', '1 cup rotisserie chicken']],
    ['1 lb chicken thighs', ['1 lb bone-in chicken thighs']],
    ['1 cup peas', ['1 cup split peas', '1 cup snap peas']],
    ['2 limes', ['4 lime leaves', '2 tbsp lime juice', 'juice from 1 lime', 'zest of 1 lime']],
    ['1 banana', ['2 banana leaves']],
    ['1 cup peanut butter', ['12 peanut butter cups']],
    ['1 cup chocolate', ['1/4 cup chocolate sprinkles', '1 cup chocolate chunks', '1 cup chocolate chips']],
    ['1 coconut', ['1 cup shredded coconut', '1 cup shredded unsweetened coconut']],
    ['1 lb steak', ['2 cube steaks', '1 lb strip steak', '1 lb round steak']],
    ['1 lb pasta', ['1 lb fresh pasta', '1 lb gluten-free pasta']],
    ['1 can tuna', ['1 lb fresh tuna', '1 lb tuna']],
    ['8 oz mozzarella', ['8 oz fresh mozzarella', '8 oz vegan mozzarella']],
    ['2 cups flour', ['2 cups 00 flour', '2 cups almond flour', '2 cups self rising flour', '2 cups gluten free flour']],
    ['1 cup sugar', ['1 cup raw sugar', '1 cup brown sugar', '1 cup powdered sugar']],
    ['1/2 cup soy sauce', ['1/2 cup gluten-free soy sauce', '1/2 cup soy sauce (gluten free if needed)', '1/2 cup low sodium soy sauce']],
    ['1 onion', ['1 red onion', '1 tsp onion powder', '1 package onion soup mix', '1 cup onion rings']],
    ['juice from 1 lemon', ['juice from 1 lime']],
    ['1 package ready to serve rice', ['1 lb ready-to-eat ham', '1 cup rice']],
    ['1 cup zorbo', ['1 cup zorbo mix', '1 cup sesame zorbo']],
  ])('keeps %s apart from what is not the same', (line, others) => {
    for (const other of others) expect(product(other), other).not.toBe(product(line))
  })

  it('remembers how the line makes it ready, apart from what to buy', () => {
    expect(readIngredient('6 cups shredded cooked chicken breast')).toEqual({ amounts: [{ from: 6, unit: 'cup (cooked)' }], name: 'cooked shredded chicken breast', product: 'chicken breast' })
    expect(readIngredient('4 scallions')).toMatchObject({ name: 'scallion', product: 'green onion' })
    expect(product('1 lb bone-in chicken thighs')).toBe('bone in chicken thigh')
  })

  it('reads bone-in one way, wherever a line says it', () => {
    for (const line of ['2 bone-in, skin-on chicken thighs', '2 lb chicken thighs, bone-in']) expect(product(line)).toBe('bone in chicken thigh')
  })

  it.each([['For the sauce:', 'for the sauce'], ['???', '???'], ['2 cups chopped', 'cup chopped']])('leaves %s as it is when it names nothing known', (line, expected) => expect(readIngredient(line)).toMatchObject({ name: expected, product: expected, unnamed: true }))
})

describe('how much a line asks for', () => {
  it.each([
    ['3 chicken breasts', '3'], ['1½ cups rice', '1.5 cup'], ['1-1/2 cups rice', '1.5 cup'], ['1 1/2 to 2 lbs beef', '1.5-2 lb'], ['2 or 3 carrots', '2-3'], ['.5 tsp salt', '0.5 tsp'], ['2 lb. potatoes', '2 lb'], ['400g pasta', '400 g'],
    ['1 cup plus 2 tbsp flour', '1 cup + 2 tbsp'], ['1 lb 4 oz beef', '1 lb + 4 oz'],
    ['2 (15 oz) cans corn', '2 can (15 oz)'], ['1 28-ounce can crushed tomatoes', '1 can (28 oz)'], ['28 oz can crushed tomatoes', '1 can (28 oz)'], ['1 can corn', '1 can'], ['a can of corn', '1 can'], ['1 (3-4 lb) chicken', '1'],
    ['3 garlic cloves', '3 clove'], ['3 celery stalks', '3 stalk'], ['pinch of salt', '1 pinch'], ['1 dozen eggs', '1 dozen'], ['2-inch piece ginger', '2 inch'],
    ['salt, to taste', ''], ['2% milk', ''], ['93% lean ground beef', ''], ['90/10 ground beef', ''],
  ])('reads %s as %s', (line, expected) => expect(amounts(line)).toBe(expected))
})
