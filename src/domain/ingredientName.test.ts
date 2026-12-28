import { describe, expect, it } from 'vitest'
import { readIngredient } from './ingredientName'

const product = (line: string) => readIngredient(line).product
const amounts = (line: string) => readIngredient(line).amounts.map(({ from, to, unit }) => `${Number(from.toFixed(3))}${to ? `-${Number(to.toFixed(3))}` : ''} ${unit}`.trim().replace('  ', ' ')).join(' + ')

describe('what an ingredient line asks to buy', () => {
  it.each([
    ['chicken breast', ['3 boneless skinless chicken breast', '1.5 lb chicken breast', '6 cups shredded cooked chicken breast', '3 large boneless, skinless chicken breasts (about 2 lb), cut into 1-inch cubes', '2 lbs. raw chicken breast, pounded thin']],
    ['chicken thigh', ['1 lb chicken thighs', '6 chicken thighs, skin removed', '1 lb skin-on chicken thighs']],
    ['onion', ['1 onion', '1 large yellow onion, finely diced', '½ cup chopped onion', '1 onion (about 1 cup)']],
    ['green onion', ['1 bunch green onions', '4 scallions, thinly sliced', '2 spring onions']],
    ['garlic', ['3 cloves garlic, minced', '2 garlic cloves', '1 head garlic', '1 clove of garlic']],
    ['canned black bean', ['1 (15 oz) can black beans, drained and rinsed', '2 cans black beans', '1 cup black beans, drained', '1 (15 oz) canned black beans, drained']],
    ['all purpose flour', ['1 cup flour', '1 cup plus 2 tbsp all-purpose flour', '2 cups plain flour, plus more for dusting']],
    ['butter', ['1 stick butter, melted', '1/2 cup (1 stick) butter', '1 cup butter (2 sticks)', '4 T butter', '1 heaping tbsp butter', '2 tbsp butter or as needed', '1 cup butter, at room temperature', '1 tbsp butter, plus more for the pan']],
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
    ['fresh ginger', ['1 tbsp fresh ginger, grated', '2-inch piece ginger', '1 tbsp minced ginger']],
    ['fresh parsley', ['1/4 cup parsley', '1 bunch fresh parsley', 'parsley, for garnish', '2 tbsp chopped parsley', '1 tbsp fresh parsley']], ['fresh cilantro', ['1 bunch cilantro', '1/2 cup fresh cilantro', 'cilantro']], ['fresh basil', ['1/4 cup basil', '10 basil leaves', 'fresh basil']], ['fresh thyme', ['4 sprigs thyme', '1 tsp fresh thyme', '3 fresh thyme sprigs']],
    ['chocolate chip', ['1 cup chocolate chips', '1 cup chocolate chips (I use this brand)', '1 cup chocolate chips, like this one', '1 cup chocolate chips (such as your favorite)', '1 cup chocolate chips (I use whatever I find at the store)']],
    ['canned green chile', ['1 small can (4 oz) green chiles', '2 large cans green chiles', '1 tin green chiles']], ['cream cheese', ['1 (8-ounce) block cream cheese', '2 tubs (8 oz) cream cheese', '2 pkgs. cream cheese']], ['chicken broth', ['1 32-oz carton chicken broth', '4 cups (1 quart) chicken broth', '8 fl. oz. chicken broth']],
    ['cheese', ['1 cup cheese, such as cheddar', '1 cup shredded cheese']],
    ['hot sauce', ['1 tsp hot sauce', '1 tsp hot sauce (such as your favorite)']],
    ['dry white wine', ['1/4 cup dry white wine']],
    ['lemon juice', ['2 tbsp lemon juice', '2 tbsp lemon juice (from 1 lemon)']],
  ])('is %s', (expected, lines) => expect(lines.map(product)).toEqual(lines.map(() => expected)))

  it.each([
    ['2 tbsp butter', ['2 tbsp vegan butter', '1 cup butter substitute', '1 cup butter (dairy free)', '1 cup butter, or margarine', '1 cup butter (or vegan butter)', '1 cup peanut butter', '1 cup butter, plus 2 tbsp olive oil', '2 tbsp apple butter']],
    ['1 cup milk', ['1 cup raw milk', '1 cup non-dairy milk', '1 cup milk, non-dairy', '1 cup lactose-free milk', '1 cup oat milk', '1 cup milk (such as almond milk)', '1 cup milk (I use oat milk)', '1 cup milk of choice', '1 cup 2% milk', '1 cup skim milk', '1 cup coconut milk', '1 cup milk chocolate']],
    ['1 cup cheese', ['1 cup cheese (such as cashew cheese)', '1 cup cheese from cashews', '1 cup vegan cheese', '1 cup cream cheese']],
    ['2 tbsp olive oil', ['2 tbsp olive oil or avocado oil', '2 tbsp avocado oil or olive oil', '2 tbsp oil', '2 tbsp sesame oil']],
    ['1 cup corn', ['1 can corn', '1 cup frozen corn', '1 cup fresh or frozen corn', '1 cup corn chips']],
    ['1 cup chocolate chips', ['1 cup chocolate chips (I use Enjoy Life)', '1 cup chocolate chips (such as Enjoy Life)', '1 cup chocolate chips, like Enjoy Life', '1 cup chocolate chips (I use Simply Organic)', '1 cup chocolate chips (we use Acme)', '1 cup chocolate chips (if you can, get Acme)']],
    ['1 tsp hot sauce', ['1 tsp hot sauce (such as Frank’s)']],
    ['2 cups flour', ['2 cups flour for celiacs', '2 cups flour (for a gluten allergy)']], ['1 cup milk', ['1 cup milk for lactose intolerant', '1 cup dairy-less milk', '1 cup milk (dairy-less)']],
    ['1 lb crumbles', ['1 lb meat-less crumbles']], ['1 lb meat crumbles', ['1 lb meat-less crumbles']], ['1 lb pasta', ['1 lb gluten-less pasta']], ['1 cup mayonnaise', ['1 cup mayonnaise (egg-less)']],
    ['1 tsp thyme', ['1 tsp fresh thyme', '4 sprigs thyme', '1 tsp dried thyme']], ['1 tsp parsley', ['1 bunch parsley']], ['1 tsp coriander', ['1/2 cup fresh coriander', '1 bunch coriander']], ['1 tsp ginger', ['2 tbsp fresh ginger']], ['1 tsp turmeric', ['2-inch piece fresh turmeric']],
    ['2 cups chicken stock', ['2 chicken stock cubes']], ['1 bottle ranch dressing', ['1 packet ranch dressing']], ['1 packet seasoning mix for chili', ['1 packet seasoning mix for tacos', '1 packet seasoning mix']], ['1 cup sauce for pasta', ['1 cup sauce for fish']], ['1 rub for ribs', ['1 rub for brisket']],
    ['1 cup long grain rice', ['1 cup medium grain rice', '1 cup short grain rice', '1 cup rice']], ['2 chicken legs', ['2 chicken leg quarters']], ['1 tsp cayenne', ['2 cayenne peppers']], ['1 lb small shells', ['1 lb medium shells', '1 lb large pasta shells', '1 lb shells']],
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

  it.each(['(see note: Enjoy Life)', '(note: I use Schar)', '(for example Schar)', '(for Sam use Schar)', '(as in Enjoy Life)', '(as in Sterling)', ', or more Enjoy Life', '(at least 60% Enjoy Life brand)', '(see note about potato starch)', '(see Schar)', '(about 2 slices of Schar)', 'for Sam use Schar', '(for Sam use potato starch)', '(such as Simple Truth)', '(I use Simply Organic)'])('keeps bread crumbs %s apart from any bread crumbs', (note) => {
    expect(product(`1 cup bread crumbs ${note}`)).not.toBe(product('1 cup bread crumbs'))
  })

  it.each(['(see note 1)', '(optional garnish)', '(about 4 large or 6 small)', '(cut in bite-sized pieces)', '(room temperature)', '(or to taste)', '(plus more to thin if needed)', '(to garnish if desired)', '(stems removed)', '(see recipe below)', '(for the skillet)', ', for greasing the baking dish', 'for the salad', 'for the chicken', 'to serve', ', at room temperature', '(adjust to your spice preference)', '(for frying)', ', For Greasing The Pan', '(enough to coat the pan)', '(for the dough)', 'until golden', '(until fragrant)', '(see headnote)', '(see directions)', '(for extra crunch)', '(I usually double this)'])('hears nothing about the food in %s', (note) => {
    expect(product(`2 cups butter ${note}`)).toBe('butter')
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
    ['2 (15 oz) cans corn', '2 can (15 oz)'], ['1 28-ounce can crushed tomatoes', '1 can (28 oz)'], ['28 oz can crushed tomatoes', '1 can (28 oz)'], ['1 can corn', '1 can'], ['a can of corn', '1 can'], ['1 (3-4 lb) chicken', '1 (3-4 lb)'], ['1 3 lb chuck roast', '1 (3 lb)'],
    ['1 & 1/2 cups milk', '1.5 cup'], ['1 and 1/2 cups milk', '1.5 cup'], ['1 and a half cups milk', '1.5 cup'], ['1,000 g flour', '1000 g'], ['half a cup milk', '0.5 cup'],
    ['2 heaping cups rice', '2 cup'], ['1 scant tsp salt', '1 tsp'], ['2 firmly packed cups spinach', '2 cup'], ['2 generous tbsp oil', '2 tbsp'], ['1 level tbsp sugar', '1 tbsp'], ['1 rounded tsp sugar', '1 tsp'],
    ['1 cup to 2 cups milk', '1-2 cup'], ['1 lb - 2 lb beef', '1-2 lb'], ['1 lb or 2 lb beef', '1-2 lb'], ['1 lb, 4 oz beef', '1 lb + 4 oz'], ['2 x 1 cup milk', '2 cup'],
    ['1 fl oz lemon juice', '1 fl oz'], ['8 fl. oz. milk', '8 fl oz'], ['8 fluid ounces milk', '8 fl oz'], ['4 T butter', '4 tbsp'], ['4 t salt', '4 tsp'], ['2 T-bone steaks', '2'], ['2 T bone steaks', '2'], ['2 t bone steaks', '2'], ['five spice powder', ''], ['three cheese blend', ''], ['2 400g cans tomatoes', '2 can (400 g)'], ['2 200 g steaks', '2 (200 g)'], ['1 000 g flour', '1000 g'],
    ['2 pkgs. pasta', '2 package'], ['1 carton broth', '1 carton'], ['8 oz block cream cheese', '1 block (8 oz)'], ['2 tubs hummus', '2 tub'], ['two 15-oz cans corn', '2 can (15 oz)'], ['1 14 1/2 oz can corn', '1 can (14.5 oz)'], ['1 (400g/14 oz) can corn', '1 can (400 g)'],
    ['2 cans (28 oz each) tomatoes', '2 can (28 oz)'], ['1 can corn (15 oz)', '1 can (15 oz)'], ['2 large cans corn', '2 can (large)'], ['1 2-inch piece ginger', '2 inch'], ['3 fresh thyme sprigs', '3 sprig'], ['1/2 constructor paper', '0.5'],
    ['3 garlic cloves', '3 clove'], ['3 celery stalks', '3 stalk'], ['pinch of salt', '1 pinch'], ['1 dozen eggs', '1 dozen'], ['2-inch piece ginger', '2 inch'],
    ['salt, to taste', ''], ['2% milk', ''], ['93% lean ground beef', ''], ['90/10 ground beef', ''],
  ])('reads %s as %s', (line, expected) => expect(amounts(line)).toBe(expected))

  it.each([
    ['1 cup flour, plus 1/4 cup', true], ['1 onion, plus 1 more for garnish', true], ['1 cup flour for dough, 1/2 cup for dusting', true], ['1 lb beef, 1 lb pork', true], ['1 tbsp oil + 1 tbsp butter', true], ['1 cup milk x 2', true],
    ['1 cup milk (240 ml)', false], ['1 cup / 240 ml milk', false], ['1 cup butter (2 sticks)', false], ['4 chicken breasts, about 2 lb', false], ['2 lb chicken, cut into 1 oz pieces', false], ['6 cups water, 2 cups at a time', false], ['4 breasts, 6 oz each', false], ['2 cups cheese, divided', false], ['1 cup plus 2 tbsp flour', false], ['1 cup milk', false],
  ])('knows whether %s asks for more than its first amount: %s', (line, more) => expect(readIngredient(line).amounts.some((amount) => amount.more)).toBe(more))

  it('reads any words without failing', () => {
    for (const line of ['constructor', '1 constructor', '1 toString', '1 cup __proto__', '1 (constructor) can', '']) expect(typeof readIngredient(line).product).toBe('string')
  })
})
