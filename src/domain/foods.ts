/**
 * General food words for sorting meals against a restriction. The longest phrase wins, so coconut milk is not milk.
 * Leaving a food out is safe: its meal is then sorted as "not sure".
 */
type Entry = [tags: string, phrases: string]

/** Foods that are one thing. A tag says what a food is, or is made of. */
const plain: Entry[] = [
  ['', `acorn squash, agave, agave nectar, allspice, apple, apple cider vinegar, apricot, arrowroot, arrowroot powder, arrowroot starch, artichoke, artichoke heart, arugula, asparagus, avocado, avocado oil,
    baking soda, balsamic vinegar, bamboo shoot, banana, basil, bay leaf, bean sprout, beet, black pepper, black peppercorn, blackberry, blueberry, bok choy, broccoli, broccoli floret, broccoli rabe, broccolini, brown rice, brown sugar, brussels sprout,
    butternut squash, cabbage, canola oil, caper, caraway seed, cardamom, carrot, cassava, cassava flour, cauliflower, cauliflower floret, cauliflower rice, celery, celery root, celery salt, celery seed, chard, cherry, cherry tomato, chia seed, cider vinegar,     cinnamon, cinnamon stick, clementine, clove, cranberry, cream of tartar, cucumber, cumin, cumin seed, daikon, date, dill, dill weed, eggplant, endive, erythritol, fennel, fennel bulb, fennel seed, fenugreek, fig,
    flax meal, flax seed, flaxseed, ginger, ginger root, granny smith apple, granulated sugar, grapefruit, guar gum, hemp seed, honeydew, ice, jicama, kale, kiwi, lemon, lemon juice, lemon zest, lemongrass, lime, lime juice, lime zest, mandarin, mango,
    maple syrup, marjoram, melon, millet, mint, monk fruit, napa cabbage, nectarine, nori, nutmeg, okra, olive, olive oil, orange, orange juice, orange zest, oregano, papaya, parsley, parsnip, peach, pear, pineapple, plum, pomegranate, poppy seed,     potato, potato starch, prune, psyllium husk, pumpkin, pumpkin seed, quinoa, radish, raspberry, rice, rice flour, rosemary, russet potato, rutabaga, saffron, sage, salt, sea salt, sherry vinegar, spaghetti squash, spinach, squash, stevia, strawberry, sugar, sumac, sunflower oil, sunflower seed, sweet potato, swiss chard,
    tapioca, tapioca flour, tapioca starch, tarragon, thyme, tomatillo, tomato, turmeric, turnip, water, water chestnut, watercress, watermelon, white pepper, white cabbage, white potato, kalamata olive, roma tomato, english cucumber, persian cucumber, himalayan salt, flax, white rice, wild rice, xanthan gum, yam, yellow squash, yukon gold potato, zucchini`],
  ['fungus', 'button mushroom, cremini mushroom, mushroom, oyster mushroom, portobello, portobello mushroom, portabella mushroom, shiitake, shiitake mushroom, white mushroom'],
  ['lettuce', 'butter lettuce, iceberg lettuce, lettuce, romaine, romaine lettuce, mixed green, salad green, baby green, green'],
  ['cilantro', 'cilantro, coriander, coriander seed'],
  ['capsicum', 'bell pepper, cayenne, cayenne pepper, chile, chile flake, chile pepper, chili, chili flake, chili pepper, chipotle pepper, green chile, green chili, green pepper, habanero, jalapeno, jalapeno pepper, paprika, pepper flake, poblano, poblano pepper, red pepper, red pepper flake, serrano, serrano pepper'],
  ['', 'pepper'],
  ['allium', 'chive, garlic, garlic clove, garlic powder, garlic salt, green onion, leek, onion, onion powder, scallion, shallot, spring onion, white onion'],
  ['legume', 'white kidney bean, bean, black bean, black eyed pea, butter bean, cannellini bean, chickpea, chickpea flour, garbanzo bean, great northern bean, green bean, kidney bean, lentil, lima bean, navy bean, pea, pinto bean, snap pea, snow pea, white bean'],
  ['grape', 'grape, currant, raisin, red wine vinegar, white wine vinegar, wine vinegar'],
  ['milk', `asiago, asiago cheese, blue cheese, brie, burrata, butter, buttermilk, cheddar, cheddar cheese, white cheddar, white cheddar cheese, american cheese, cheese, colby, colby jack, colby jack cheese, condensed milk, cotija, cotija cheese, cottage cheese, cream, cream cheese, creme fraiche, evaporated milk, feta, feta cheese, fontina, ghee, goat cheese, gorgonzola, gouda, greek yogurt,
    gruyere, half and half, havarti, heavy cream, heavy whipping cream, kefir, mascarpone, milk, milk powder, monterey jack, monterey jack cheese, mozzarella, mozzarella cheese, muenster, paneer, parm, parmesan, parmesan cheese, parmigiano, parmigiano reggiano, pecorino, pecorino romano, pepper jack, pepper jack cheese, powdered milk, provolone, provolone cheese,
    queso fresco, ricotta, ricotta cheese, romano cheese, sour cream, swiss cheese, whey, whipping cream, yogurt, yoghurt`],
  ['egg', 'egg, egg white, egg yolk, hard boiled egg, yolk'],
  ['wheat', 'flour, all purpose flour, bread flour, bulgur, couscous, cracked wheat, farina, farro, seitan, semolina, spelt, vital wheat gluten, wheat, wheat flour, wheat germ, whole wheat flour'],
  ['gluten', 'barley, rye'],
  ['oat', 'oat, oat flour, oatmeal, rolled oat'],
  ['soy', 'edamame, soy, soybean, soybean oil, tofu'],
  ['sesame', 'sesame, sesame oil, sesame seed, tahini, toasted sesame oil'],
  ['', 'apple butter, pumpkin butter'],
  ['wheat gluten ~all', 'cookie butter, biscoff spread'],
  ['coconut ~all', 'body butter, cocoa butter'],
  ['peanut', 'groundnut, peanut, peanut butter, peanut oil'],
  ['nut', 'almond, almond butter, almond flour, almond meal, almond milk, brazil nut, cashew, cashew butter, cashew cream, cashew milk, chestnut, hazelnut, macadamia, macadamia nut, nut, nut butter, nut milk, pecan, pine nut, pistachio, walnut'],
  ['coconut', 'coconut, coconut butter, coconut cream, coconut flake, coconut flour, coconut milk, coconut oil, coconut sugar, coconut water'],
  ['fish', 'anchovy, catfish, cod, cod fillet, fish, fish fillet, flounder, haddock, halibut, mackerel, mahi mahi, salmon, salmon fillet, sardine, sea bass, snapper, sole, swordfish, tilapia, tilapia fillet, trout, white fish'],
  ['shellfish', 'calamari, clam, crab, crab meat, crabmeat, crawfish, crayfish, lobster, mussel, octopus, oyster, prawn, scallop, shellfish, shrimp, squid'],
  ['pork', 'baby back rib, ground pork, lard, pork, pork belly, pork butt, pork chop, pork loin, pork rib, pork shoulder, pork tenderloin, spare rib'],
  ['beef', 'beef, beef brisket, beef chuck roast, beef roast, beef short rib, brisket, chuck roast, filet mignon, flank steak, ground beef, ribeye, short rib, sirloin, sirloin steak, skirt steak, steak, stew beef, beef stew meat, stew meat, tallow, veal'],
  ['poultry', 'chicken, chicken breast, chicken drumstick, chicken leg, chicken tenderloin, chicken thigh, chicken wing, duck, ground chicken, ground turkey, turkey, turkey breast'],
  ['lamb', 'goat, ground lamb, lamb, lamb chop, mutton'],
  ['meat', 'bison, bone, meat, rib, venison'],
  ['honey', 'honey'],
  ['corn', 'corn, corn flour, corn kernel, corn oil, corn on the cob, corn starch, cornmeal, cornstarch, grit, hominy, masa harina, polenta'],
  ['alcohol grape', 'dry red wine, dry white wine, red wine, white wine, wine'],
  ['alcohol', 'bourbon, brandy, rum, sake, tequila, vermouth, vodka, whiskey'],
]

/**
 * Foods made of several things, so that only the label is certain. `~` marks what some brands or recipes contain,
 * and `~all` a food that could contain anything. When in doubt, add a mark: it only asks a person.
 */
const grain = '~wheat ~gluten'
const packaged = `~milk ${grain} ~soy ~corn ~allium ~capsicum`
const made: Entry[] = [
  ['~all', `adobo sauce, baked bean, burger, chili sauce, curry paste, enchilada sauce, french fry, granola, harissa, hash brown, kimchi, mashed potato, onion soup mix, protein powder, sweet chili sauce, tater tot, tomato soup, chicken soup, meatball, marshmallow, barbecue sauce, bbq sauce, buffalo sauce, cookie, deli meat, lunch meat, gravy, stuffing, stuffing mix, cornbread, frozen vegetable, bbq rub`],
  ['~corn', 'jam, jelly, relish'],
  ['', 'applesauce, crushed tomato, diced tomato, liquid smoke, molasses, pumpkin puree, rice noodle, rice paper, sauerkraut, sun dried tomato, tomato paste, tomato puree, tomato sauce, coconut aminos'],
  [`${grain} ~allium ~capsicum`, 'chili powder, curry powder, five spice, garam masala, italian seasoning, lemon pepper, old bay seasoning, poultry seasoning, pickle, pickle juice, hot sauce, salsa, salsa verde, pico de gallo'],
  [`${packaged} ~sesame ~nut ~peanut`, 'cajun seasoning, fajita seasoning, seasoning salt, steak seasoning, taco seasoning'],
  [`${packaged} ~egg ~meat ~beef ~poultry ~pork ~fish`, 'bouillon, bouillon cube, broth, stock, vegetable bouillon, vegetable broth, vegetable stock'],
  [`${packaged} ~meat ~beef ~pork ~fish ~alcohol`, 'marinara, marinara sauce, pasta sauce, pizza sauce, spaghetti sauce'],
  [`${grain} ~alcohol`, 'dijon, dijon mustard, dry mustard, mustard, mustard seed'],
  [`${grain} ~corn ~alcohol ~grape`, 'rice vinegar, rice wine vinegar, vinegar, white vinegar'],
  [`${grain} ~corn`, 'baking powder, nutritional yeast, yeast, powdered sugar'],
  ['~corn ~allium ~honey', 'ketchup'],
  ['~soy ~corn ~peanut ~sesame ~coconut ~nut ~milk', 'cooking oil, oil, cooking spray, margarine, nonstick cooking spray, nonstick spray, vegetable oil'],
  ['~soy ~corn ~milk ~meat ~beef ~pork', 'shortening'],
  ['~fish ~shellfish ~allium ~capsicum ~soy', 'chili garlic sauce, sriracha'],
  ['~milk ~egg ~soy ~allium ~wheat ~gluten', 'guacamole, horseradish, wasabi'],
  ['~milk ~nut ~peanut ~soy ~wheat ~gluten ~egg ~coconut ~corn', 'chocolate, chocolate chip, cocoa, cocoa powder'],
  ['~corn ~wheat ~gluten ~soy ~milk ~egg ~pork ~meat', 'taco shell, tortilla'],
  ['corn ~wheat ~gluten ~soy ~milk', 'corn chip, corn tortilla, tortilla chip'],
  ['milk ~all', 'alfredo, alfredo sauce, au gratin, creamed, gratin, quesadilla, blue cheese dressing, cheese sauce, cream of celery soup, cream of chicken soup, cream of mushroom soup, cream sauce, ice cream, milk chocolate, white chocolate, nacho cheese, ranch, ranch dressing, ranch seasoning, whey protein'],
  ['milk ~egg ~corn ~allium ~wheat ~gluten', 'cheesy, crema, queso, tzatziki, whipped cream'],
  ['milk nut ~all', 'pesto'],
  ['milk egg fish ~all', 'caesar dressing'],
  ['egg ~soy ~milk ~corn ~honey ~allium', 'aioli, mayo, mayonnaise, meringue, tartar sauce'],
  ['wheat egg ~all', 'brioche, challah, egg roll, egg roll wrapper, ravioli, tortellini, wonton wrapper'],
  ['wheat egg', 'egg noodle'],
  ['wheat ~egg ~soy', 'elbow macaroni, fettuccine, lasagna noodle, linguine, macaroni, orzo, pasta, pasta shell, penne, penne pasta, rigatoni, rotini, shell, spaghetti, spaghetti noodle, udon, ziti'],
  ['wheat ~egg ~milk ~soy ~sesame ~nut ~corn ~honey ~pork ~meat', `bagel, baguette, biscuit, bread, bread crumb, breadcrumb, breaded, battered, breading, bun, burger bun, ciabatta, cracker, crescent roll, crouton, dough, english muffin, flatbread, flour tortilla, french bread, hamburger bun, hoagie roll, hot dog bun, italian bread, muffin, naan,
    panko, panko breadcrumb, phyllo, pie crust, pita, pita bread, pizza crust, pizza dough, puff pastry, roll, sandwich bread, sourdough, toast`],
  ['wheat ~all', 'gnocchi, lasagna, ramen'],
  ['gluten', 'malt, malt vinegar'],
  ['gluten alcohol ~wheat ~corn', 'ale, beer, lager, stout'],
  ['soy ~wheat ~gluten ~fish', 'liquid aminos, miso, miso paste, tamari, tempeh, textured vegetable protein'],
  ['soy ~gluten ~wheat', 'soy milk'],
  ['egg milk ~all', 'hollandaise'],
  ['soy wheat ~alcohol', 'soy sauce'],
  ['soy wheat ~all', 'gochujang, hoisin, hoisin sauce, ponzu, teriyaki, teriyaki sauce'],
  ['sesame legume ~allium ~soy ~nut', 'hummus'],
  ['sesame ~allium ~milk ~wheat ~gluten', 'everything bagel seasoning, halva, zaatar'],
  ['peanut ~all', 'peanut sauce, satay'],
  ['nut ~egg ~alcohol', 'almond extract, almondine, marzipan'],
  ['coconut ~milk ~nut', 'coconut yogurt'],
  ['fish ~soy ~milk ~shellfish', 'anchovy paste, canned tuna, tuna'],
  ['fish ~all', 'fish stick'],
  ['fish ~shellfish ~wheat ~gluten ~soy ~allium ~corn', 'fish sauce, worcestershire, worcestershire sauce'],
  ['fish shellfish ~all', 'imitation crab, surimi'],
  ['shellfish ~fish ~soy ~wheat ~gluten', 'clam juice, oyster sauce, shrimp paste'],
  [`pork ${packaged} ~honey ~nut ~beef ~meat`, 'bacon, bacon bit, canadian bacon, chorizo, ham, mortadella, pancetta, pepperoni, pork rind, pork sausage, prosciutto, salami'],
  [`beef ${packaged} ~meat ~poultry`, 'au jus, beef bouillon, beef broth, beef stock, corned beef, pastrami, roast beef'],
  [`poultry ${packaged} ~meat ~beef`, 'chicken bouillon, chicken broth, chicken stock, turkey broth'],
  [`poultry ~egg ~pork ~honey ~meat ${packaged}`, 'chicken nugget, chicken tender, chicken strip, chicken finger, chicken patty, chicken sausage, deli turkey, rotisserie chicken, turkey bacon, turkey sausage'],
  [`meat ~egg ~beef ~pork ~poultry ${packaged}`, 'bone broth, bratwurst, frank, frankfurter, hot dog, italian sausage, kielbasa, sausage'],
  ['meat ~pork ~beef ~fish', 'collagen, gelatin'],
  ['corn', 'corn syrup'],
  ['alcohol ~corn', 'vanilla, vanilla extract'],
  ['alcohol grape', 'cooking sherry, cooking wine, marsala, marsala wine, sherry'],
  ['alcohol ~wheat ~gluten ~corn', 'mirin'],
]

/** Words that cover many different foods, so an answer about one does not settle the next. */
const vague = `berry, blend, burger, chip, coating, creamy, crispy, curry, dip, dressing, filling, fried, frosting, fruit, glaze, herb, marinade, mix, mixture, noodle, rub, salad, salad dressing, sauce, seasoned, seasoning, soup, spice, sweetener, syrup, topping, vegetable, veggie, vinaigrette, wrap, wrapper`

/** Amounts, preparation, and small words. None names a food, or hints at one that is missing. */
export const filler = new Set(`a about above across additional adjust after all also always amount an and another any approximately are around as at available avoid bag based be because been before being below beaten best better between big bite boil boiled boneless both bottle bowl box break broken bulk bunch but buy by c call can carefully case choice choose chilled chop chopped chunk clean cleaned clump cm coarse coarsely cold combine
  container cook cooked cooking cool cooled core cored cover crosswise crumbled crushed cube cubed cup cut dash deboned deep deseeded desired depending deveined diagonal diced did do does done double divided drain drained dried drizzle dry each easy either end enough equal especially etc even every everyone exact extra family fat few fifth fifty find fine finely finish finished firm firmly first five flat floret for four fourth fresh freshly from frozen fry frying full g gallon garnish get give go good gram grate grated great
  grill grilled grilling ground guest had half halved hand handful has have head heaping heat heavy help here high hot how however i if in inch ingredient inside into is it its jar juice juiced julienned jumbo just keep kg kind kosher lay large last lb leaf lean least leave left length lengthwise less let light lightly like liter little long loose loosely lot low make made many match matchstick maximum may me medium melt melted might mild minced minimum minute ml more most much must my near necessary need needed new next nice no not note of off often old on once one only optional optionally omit or organic other ounce our out outer over own oz
  pack package packed packet pan part pat patted peel peeled per perfect person piece pinch pint pit pitted place plain please plus portion possible pot pound pounded pour powder prefer preferably preference preferred press pressed purpose put quart quarter quartered quick quickly quite raw ready really recipe recommended reduced refrigerated regular remaining remove removed rest right ripe rinse rinsed roast roasted room rough roughly round s same save say scant season see seed seeded separate separated serve serving set seven several shape sharp shred shredded should side similar simple simply since six size sized skin skinless slice sliced slightly slit slivered slow small smashed smoked smooth so sodium soft soften softened soaked some soon split spoon spray sprig
  sprinkle square squeeze squeezed stalk stand start steam steamed stem step still stir strain strip such t table tablespoon take taste tbsp tbs teaspoon temperature ten tender than that the their them then there these they thick thickly thickness thin thinly thing third this those three through tie tightly time tip to together too top total toasted torn toward trim trimmed try tsp turn twice two type uncooked under unsalted unsweetened until up us use used using usual variety very virgin want warm wash washed way we wedge weight well what when where which while whisk whisked whole wide will with without work would yellow baby batch brand brown canned carb cob cracked crumble favorite fed filtered flake flaky friendly grain granulated grass hard homemade low mashed med salted sheet shelled skewer spicy sweet tbl temp thaw thawed weekly wooden yes you your zest black dark green orange pink purple red`.split(/\s+/))

const irregular = new Map(Object.entries({ leaves: 'leaf', halves: 'half', loaves: 'loaf', cloves: 'clove', olives: 'olive', chives: 'chive', cookies: 'cookie', veggies: 'veggie', potatoes: 'potato', tomatoes: 'tomato', anchovies: 'anchovy', molasses: 'molasses', hummus: 'hummus', asparagus: 'asparagus', couscous: 'couscous', swiss: 'swiss', bass: 'bass', chilies: 'chili', chiles: 'chile', this: 'this', lbs: 'lb' }))
const singular = (word: string) => irregular.get(word) ?? (/ies$/.test(word) && word.length > 4 ? `${word.slice(0, -3)}y` : /(?:ch|sh|ss|x)es$/.test(word) ? word.slice(0, -2) : /[^su]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word)
/** Lowercase words in the singular, without accents. Other scripts are kept, so that they are never skipped. */
export const wordsOf = (text: string): string[] => (text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]s\b/g, '').replace(/['’]/g, '').replace(/(?<=[a-z])-less\b/g, 'less').match(/[a-z]+\d*|\p{L}+|\//gu) ?? []).map(singular)

export type Food = { phrase: string; tags: ReadonlySet<string>; made: boolean; vague: boolean }
const lookup = new Map<string, Food>()
const add = (entries: Entry[], kind: { made: boolean; vague: boolean }) => entries.forEach(([tags, phrases]) => phrases.split(/,\s*/).forEach((phrase) => lookup.set(wordsOf(phrase).join(' '), { phrase: phrase.trim(), tags: new Set(tags.split(' ').filter(Boolean)), ...kind })))
add(plain, { made: false, vague: false })
add(made, { made: true, vague: false })
add([['', vague]], { made: true, vague: true })
export const allFoods: readonly Food[] = [...lookup.values()]
const longest = Math.max(...[...lookup.keys()].map((phrase) => phrase.split(' ').length))

export type Part = { at: number } & ({ food: Food; words: number } | { word: string })
/** The foods in some words, and the words that name nothing this list knows. */
export function readFoods(words: string[]): Part[] {
  const parts: Part[] = []
  for (let at = 0; at < words.length;) {
    let length = Math.min(longest, words.length - at)
    while (length > 0 && !lookup.has(words.slice(at, at + length).join(' '))) length--
    if (length) parts.push({ at, words: length, food: lookup.get(words.slice(at, at + length).join(' '))! })
    else if (words[at] !== '/' && !filler.has(words[at])) parts.push({ at, word: words[at] })
    at += length || 1
  }
  return parts
}
