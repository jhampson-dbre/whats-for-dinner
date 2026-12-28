import { readFoods, wordsOf, type Food } from './foods'

/**
 * What one ingredient line asks for: how much, and of what. It is worked out from the recipe's own words each
 * time, so nothing about it is saved and every recipe follows a better reading at once.
 *
 * A word that this does not know stays part of the name. Two lines are only put together when all that tells
 * them apart is an amount, a size, or a way to prepare the same food.
 */
export type Amount = { from: number; to?: number; unit: string }
export type Ingredient = {
  /** Several for "2 cups and 1 tablespoon". None when the line does not say. */
  amounts: Amount[]
  /** What the line calls it, with the preparation that could matter to someone, such as cooked or shredded. */
  name: string
  /** What to buy. The same for every way to say it that this knows. */
  product: string
  /** Set when nothing in the line was found to name anything, so that both are only its words. */
  unnamed?: true
}

const set = (text: string) => new Set(text.trim().split(/\s+/))
const units: Record<string, string> = Object.fromEntries(Object.entries({
  cup: 'cup cups c', tbsp: 'tbsp tbsps tbs tbl tablespoon tablespoons', tsp: 'tsp tsps teaspoon teaspoons', oz: 'oz ounce ounces', lb: 'lb lbs pound pounds', g: 'g gram grams', kg: 'kg kilogram kilograms', ml: 'ml milliliter milliliters', l: 'l liter liters', quart: 'quart quarts qt', pint: 'pint pints',
  can: 'can cans', jar: 'jar jars', package: 'package packages pkg pack packs packet packets', bag: 'bag bags', box: 'box boxes', bottle: 'bottle bottles', container: 'container containers', bunch: 'bunch bunches', head: 'head heads', clove: 'clove cloves', slice: 'slice slices', stalk: 'stalk stalks', rib: 'rib ribs', sprig: 'sprig sprigs', stick: 'stick sticks', pinch: 'pinch pinches', dash: 'dash dashes', handful: 'handful handfuls', piece: 'piece pieces', dozen: 'dozen', inch: 'inch inches',
}).flatMap(([unit, words]) => words.split(' ').map((word) => [word, unit])))
const holders = set('can jar package bag box bottle container')
const measures = set('oz lb g kg ml l')
const spoons = set('cup tbsp tsp')

/** Sizes, small words, and what is done in the kitchen. None changes what to buy. */
const idle = set(`a about additional adjust an approx approximately are as at beaten bite bitesize chilled chopped chunk chunky coarse coarsely cooled cored crosswise cube cubed cup cut depending deseeded desired deveined diagonally dice diced discarded divided drain drained each equal extra favorite fine finely finish freshly from g garnish generous good gram half halved heaping in inch into is juiced julienned jumbo kg large lb leaf lengthwise less lightly like little long loosely may medium melted mince minced ml more need needed note of on optional optionally ounce oz
  packed patted peeled per piece pitted plus pound pounded preference preferably quality quarter quartered removed rinse rinsed ripe room rough roughly round scant see seeded serve serving size sized slice sliced slightly slivered small soften softened some spiralized split sprinkle squeezed stem strip tablespoon taste tbsp teaspoon temperature thaw thawed the thick thickly thin thinly to topping torn total trimmed tsp uncooked use used using warm warmed washed wedge whisked wide with x you your`)
/** After the name, these are also only about the kitchen. */
const idleAfter = set('across add added around before blanched cracked crushed flat floret grain mashed matchstick moon ribbon ring separated square through very well')
/** The same food made ready in a way that some would buy it, so the name keeps it and the product does not. */
const readied = set('boned bone boneless cooked crumbled fresh grated precooked raw shredded skin skinless')
/** Here such a word makes it something else to buy. */
const wholes = set(`bone_in cube_steak cubed_steak round_steak strip_steak split_pea shredded_coconut shredded_unsweetened_coconut shredded_wheat raw_sugar fresh_mozzarella extra_firm jumbo_shell jumbo_pasta_shell butter_cup pastry_cup phyllo_cup chocolate_chunk chocolate_sprinkle pizza_bite pretzel_bite lime_leaf curry_leaf grape_leaf banana_leaf fig_leaf
  minced_beef beef_mince minced_pork pork_mince minced_lamb lamb_mince minced_turkey turkey_mince minced_chicken chicken_mince minced_meat`)
/** After these, a line says what something is for, or gives a tip. */
const asideStart = /^\s*(?:for|to|see|note|optional|about|approx\w*|plus|i|we|you|if|as|depending|adjust|at|enough|more|or (?:more|less|to|as|so)|and more|such as|like)\b/i
/** These say what something is without, or made to replace, and are never passed over. */
const claims = set('vegan vegetarian free non nondairy dairyless eggless meatless plant substitute alternative replacement imitation gf paleo keto aip halal kosher compliant approved whole30')
const joins = set('or and / with')

/** Names for one thing. The first is the one shown. */
const same = [
  ['green onion', 'scallion', 'spring onion'], ['chickpea', 'garbanzo bean', 'garbanzo'], ['garlic', 'garlic clove', 'clove garlic', 'clove of garlic'], ['black pepper', 'ground black pepper', 'black ground pepper', 'cracked black pepper', 'ground pepper', 'cracked pepper', 'black peppercorn'], ['mayonnaise', 'mayo'], ['ketchup', 'catsup'],
  ['parmesan cheese', 'parmesan', 'parm'], ['cheddar cheese', 'cheddar'], ['mozzarella cheese', 'mozzarella'], ['feta cheese', 'feta'], ['provolone cheese', 'provolone'], ['ricotta cheese', 'ricotta'], ['asiago cheese', 'asiago'], ['heavy cream', 'heavy whipping cream', 'whipping cream'], ['all purpose flour', 'flour', 'plain flour'], ['cornstarch', 'corn starch'], ['powdered sugar', 'confectioner sugar', 'icing sugar'],
  ['onion', 'yellow onion'], ['olive oil', 'extra virgin olive oil', 'virgin olive oil', 'evoo'], ['cayenne pepper', 'cayenne'], ['worcestershire sauce', 'worcestershire'], ['dijon mustard', 'dijon'], ['vanilla extract', 'vanilla'], ['broccoli', 'broccoli floret'], ['cauliflower', 'cauliflower floret'], ['flank steak', 'beef flank steak'], ['romaine lettuce', 'romaine'], ['jalapeno', 'jalapeno pepper'], ['green bell pepper', 'green pepper'], ['salmon fillet', 'salmon filet'], ['salt and black pepper', 'salt and ground black pepper', 'salt and cracked pepper', 'salt and ground pepper', 'salt and cracked black pepper'], ['red pepper flake', 'dried red pepper flake', 'chili flake', 'crushed red pepper', 'crushed red pepper flake'],
]
const shownAs = new Map(same.flatMap(([first, ...others]) => others.map((other) => [other, first] as const)))
const kinds = set('dried unsalted salted unsweetened frozen canned smoked bone in')
/** Spices that are sold ground, whether or not a recipe says so. */
const spices = set('cumin cinnamon paprika nutmeg turmeric allspice cardamom cayenne')

const fractions: Record<string, string> = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }
const milkFat: Record<string, string> = { 0: 'nonfat', 1: 'low fat', 2: 'reduced fat' }
/** The line with one way to write each sign, and with numbers that are not amounts, such as 2% milk and 90/10 beef, in words or left out. */
const plain = (line: string) => line.replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (sign) => ` ${fractions[sign]}`).replace(/\u2044/g, '/').replace(/[–—−]/g, '-').replace(/&/g, ' and ')
  .replace(/\b([012])\s?%(?=[\sa-z-]*\b(?:milk|yogurt|cottage))/gi, (_, fat) => ` ${milkFat[fat]} `).replace(/\b(\d\d)\/(\d\d?)\b/g, (all, lean, fat) => +lean + +fat === 100 ? ' ' : all).replace(/\b00 flour\b/gi, 'double zero flour')
  .replace(/\b(?:pat(?:ted)?|squeezed?|wrung|blotted) dry\b/gi, ' ').replace(/\bdry\b(?! (?:(?:red|white) )?(?:wine|sherry|vermouth))/gi, 'dried').replace(/\bready[ -]to[ -][a-z]+/gi, 'ready')
  .replace(/\s+/g, ' ').replace(/^[\s*•·-]+/, '').trim()

const number = '(?:\\d+[ -]\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|\\.\\d+)(?![\\d%]|[./]\\d| %)'
const valueOf = (text: string) => text.split(/[ -]/).reduce((total, part) => { const [over, under] = part.split('/').map(Number); return total + (under ? over / under : over) }, 0)
const amountAt = new RegExp(`^(?:about |approximately |approx\\.? |~ ?)?(${number})(?:\\s*(?:-|to|or)\\s*(${number}))?[ -]*(?:([a-z]+)\\b\\.?)?`, 'i')
const sizeAt = new RegExp(`^[,x]?\\s*\\(?\\s*(?:about )?(${number}(?:\\s*(?:-|to)\\s*${number})?)[ -]*(${Object.keys(units).join('|')})\\b\\.?\\s*(?:each)?\\)?\\s*`, 'i')
const someAt = /^(?:an? )?(pinch|dash|handful|bunch|can|jar|package|packet)\b\s*/i

/** The amounts a line starts with, what is left of it, and what it comes in. */
function readAmounts(line: string): { amounts: Amount[]; rest: string; holder?: string } {
  let rest = line
  const amounts: Amount[] = []
  for (;;) {
    const match = amountAt.exec(rest)
    if (!match) break
    const unit = units[match[3]?.toLowerCase()]
    if (amounts.length && !measures.has(unit) && !spoons.has(unit)) break
    const amount: Amount = { from: valueOf(match[1]), ...(match[2] && { to: valueOf(match[2]) }), unit: unit ?? '' }
    rest = rest.slice(unit ? match[0].length : match[0].length - (match[3]?.length ?? 0)).replace(/^[\s.]+/, '')
    // "2 (15 oz) cans" and "1 15-ounce can" count cans. "28 oz can" is one can.
    const size = unit ? undefined : sizeAt.exec(rest)
    if (size) rest = rest.slice(size[0].length)
    const holder = (size || measures.has(unit)) && units[/^[a-z]+/i.exec(rest)?.[0].toLowerCase() ?? '']
    if (holder && holders.has(holder)) {
      const said = size ? `${size[1]} ${units[size[2].toLowerCase()]}` : `${match[1]} ${unit}`
      return { amounts: [{ ...(size ? amount : { from: 1 }), unit: `${holder} (${said})` }], rest: rest.replace(/^[a-z]+\.?\s*/i, ''), holder }
    }
    amounts.push(amount)
    if (!unit) break
    const more = /^(?:and |\+ ?|plus )/i.exec(rest)
    if (more && amountAt.test(rest.slice(more[0].length))) rest = rest.slice(more[0].length)
    else if (!/^\d/.test(rest)) break
  }
  const some = amounts.length ? undefined : someAt.exec(rest)
  if (some) { amounts.push({ from: 1, unit: units[some[1].toLowerCase()] }); rest = rest.slice(some[0].length) }
  return { amounts, rest, holder: amounts.length === 1 && holders.has(amounts[0].unit) ? amounts[0].unit : undefined }
}

const foodsIn = (words: string[]) => readFoods(words).flatMap((part) => 'food' in part ? [part] : [])
/** Whether the word at a place belongs to a food this app knows, or to one of `wholes`, and so means something there. */
function meaning(words: string[]): (at: number) => boolean {
  const spans = foodsIn(words).map(({ at, words: length }) => [at, at + length])
  words.forEach((_, at) => { for (const length of [2, 3]) if (wholes.has(words.slice(at, at + length).join('_'))) spans.push([at, at + length]) })
  return (at) => spans.some(([from, to]) => at >= from && at < to)
}
/** Without joining words at either end. */
function trimmed(words: string[]): string[] {
  const named = words.flatMap((word, at) => joins.has(word) ? [] : [at])
  return named.length ? words.slice(named[0], named.at(-1)! + 1) : []
}

/** The words of some text that name something. */
function naming(text: string, after = false): string[] {
  const words = wordsOf(text.replace(/\d[\d./-]*[ -]?cups?\b|(?<![a-z\d])\d+(?:[./]\d+)*/gi, ' '))
  const means = meaning(words)
  return trimmed(words.filter((word, at) => means(at) || joins.has(word) || !idle.has(word) && !(after && idleAfter.has(word))))
}
/** Without what only says how the food is made ready. */
function bought(words: string[]): string[] {
  const means = meaning(words), foods = foodsIn(words)
  // In "fresh or frozen", both words say what to buy, and so does fresh for what is usually sold made.
  const chosen = (at: number) => [1, -1].some((step) => words[at + step] === 'or' && words[at + 2 * step] && !readied.has(words[at + 2 * step]) && !means(at + 2 * step))
    || words[at] === 'fresh' && foods.some((part) => part.at === at + 1 && part.food.made)
  return trimmed(words.filter((word, at) => means(at) || !readied.has(word) || chosen(at)))
}

/** Foods in a tip that `named` does not have. An example, such as cheddar for cheese, only counts if it is made of something else. */
function newFoods(text: string, named: string[], example = false): string[] {
  const words = wordsOf(text.replace(/\S+['’]s\b/g, ' '))
  const has = new Set(foodsIn(named).flatMap(({ food }) => [...food.tags]))
  const isNew = ({ phrase, tags }: Food) => wordsOf(phrase).some((word) => !named.includes(word)) && (!example || [...tags].some((tag) => !has.has(tag)))
  return foodsIn(words).filter(({ food }) => !food.vague && isNew(food)).flatMap(({ at, words: length }) => words.slice(at, at + length))
}

export function readIngredient(line: string): Ingredient {
  const text = plain(line)
  const whole = wordsOf(text).join(' ') || line.trim().toLowerCase()
  const alone = (amounts: Amount[] = []): Ingredient => ({ amounts, name: whole, product: whole, unnamed: true })
  if (/:$/.test(text)) return alone()
  const { amounts, rest, holder } = readAmounts(text)
  const named: string[] = [], extra: string[] = []
  let found = false
  for (const part of rest.split(/[(),;*]+|\s-+\s|\.\s/).map((piece) => piece.trim()).filter(Boolean)) {
    const claimed = wordsOf(part).some((word) => claims.has(word))
    // What something is for says nothing about it. What it is made from does.
    const said = claimed ? part : part.replace(/\s(?:for|to|until|at)\s.*$/i, '')
    const [head, source = ''] = claimed ? [said] : said.split(/(?:^|\s)from\s(.*)$/i)
    if (found && !claimed && asideStart.test(part)) {
      if (/^(?:plus|such|like|i|we|you|if)\b/i.test(part)) extra.push(...newFoods(said, named, !/^plus/i.test(part)))
      continue
    }
    const words = naming(head, found)
    words.push(...newFoods(source, [...named, ...words]))
    if (found) extra.push(...words)
    else { named.push(...words); found = words.some((word) => !readied.has(word) && !joins.has(word) && word !== 'in') }
  }
  if (!found) return alone(amounts)

  const core = bought(named), more = bought(extra)
  const ready = [...new Set([...named, ...extra])].filter((word) => readied.has(word) && !core.includes(word)).sort()
  if (spices.has(core.at(-1)!) && core[0] === 'ground') core.shift()
  if (core.at(-1) === 'powder' && spices.has(core.at(-2)!)) core.pop()
  const last = core.at(-1)!
  if (core.length > 1 && (/^(?:stalk|bunch|head)$/.test(last) || core[0] === 'celery' && /^(?:rib|stick)$/.test(last))) { core.pop(); if (amounts[0]?.unit === '') amounts[0].unit = units[last] }
  let product = core.join(' ')
  // Pepper by the piece is a vegetable, and by the spoon it is what goes with salt.
  if (/^(?:salt and )?pepper$/.test(product)) product = amounts.length && ['', 'cup', 'oz', 'lb', 'g'].includes(amounts[0].unit) ? 'peppers' : product.replace('pepper', 'black pepper')
  if (product === 'peppers') core.splice(0, core.length, product)
  product = shownAs.get(product) ?? product
  if (product === 'garlic' && core.includes('clove') && amounts[0]?.unit === '') amounts[0].unit = 'clove'
  // Fresh and tinned are two things to buy. Beans that are drained came in a can. Sauces and the like are always in something.
  const [food, ...others] = readFoods(core)
  const only = food && 'food' in food && !others.length ? food.food : undefined
  const drained = /\bdrain(?:ed)?\b/i.test(text) && !/\bfrozen\b/i.test(text)
  const packed = !only || only.made && only.phrase !== 'tuna' || /milk|cream/.test(product) ? '' : holder === 'can' || drained && only.tags.has('legume') ? 'canned' : holder === 'jar' ? 'jarred' : drained ? 'drained' : ''
  const said = packed && core.includes(packed) ? '' : packed
  if (said) product = `${said} ${product}`
  // "butter (unsalted)" is unsalted butter.
  if (more.length) product = more.every((word) => kinds.has(word)) ? `${more.join(' ')} ${product}` : `${product}, ${more.join(' ')}`
  // A cup of cooked rice is not a cup of rice, so the two are not added up.
  if (ready.includes('cooked') || ready.includes('precooked')) for (const amount of amounts) if (amount.unit === 'cup' || measures.has(amount.unit)) amount.unit += ' (cooked)'
  return { amounts, name: [...ready, said, ...core, ...more].filter(Boolean).join(' '), product }
}
