import { filler, readFoods, wordsOf, type Food } from './foods'

/**
 * What one ingredient line asks for: how much, and of what. It is worked out from the recipe's own words each
 * time, so nothing about it is saved and every recipe follows a better reading at once.
 *
 * A word that this does not know stays part of the name. Two lines are only put together when all that tells
 * them apart is an amount, a size, or a way to prepare the same food.
 */
export type Amount = {
  from: number; to?: number; unit: string
  /** The line asks for more besides, in a way that is not added up. */
  more?: true
  /** Ounces of something poured, which are not a weight. */
  liquid?: true
}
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
const units = new Map(Object.entries({
  cup: 'cup cups c', tbsp: 'tbsp tbsps tbs tbl tablespoon tablespoons', tsp: 'tsp tsps teaspoon teaspoons', oz: 'oz ounce ounces', lb: 'lb lbs pound pounds', g: 'g gram grams', kg: 'kg kilogram kilograms', ml: 'ml milliliter milliliters', l: 'l liter liters', quart: 'quart quarts qt qts', pint: 'pint pints', gallon: 'gallon gallons', 'fl oz': 'floz',
  can: 'can cans tin tins', carton: 'carton cartons', block: 'block blocks', tub: 'tub tubs', envelope: 'envelope envelopes', jar: 'jar jars', package: 'package packages pkg pkgs pack packs packet packets', bag: 'bag bags', box: 'box boxes', bottle: 'bottle bottles', container: 'container containers', bunch: 'bunch bunches', head: 'head heads', clove: 'clove cloves', slice: 'slice slices', stalk: 'stalk stalks', rib: 'rib ribs', sprig: 'sprig sprigs', stick: 'stick sticks', pinch: 'pinch pinches', dash: 'dash dashes', handful: 'handful handfuls', piece: 'piece pieces', dozen: 'dozen', inch: 'inch inches',
}).flatMap(([unit, words]) => words.split(' ').map((word) => [word, unit] as const)))
const unitOf = (word?: string) => word === undefined ? undefined : units.get(word.toLowerCase())
const holders = set('can jar package bag box bottle container carton block tub envelope')
const metric = set('g kg ml l')
const measures = new Set(['oz', 'lb', 'fl oz', ...metric])
const spoons = set('cup tbsp tsp')

/** Sizes, small words, and what is done in the kitchen. None changes what to buy. */
export const idle = set(`a about additional adjust an approx approximately are as at beaten bite bitesize chilled chopped chunk chunky coarse coarsely cooled cored crosswise cube cubed cup cut depending deseeded desired deveined diagonally dice diced discarded divided drain drained each equal extra favorite fine finely finish firmly floz freshly from g garnish generous good gram half halved heaped heaping if in inch into is juiced julienned jumbo kg large lb leaf lengthwise less level lightly like little long loosely may medium melted mince minced ml more need needed note of on optional optionally ounce oz
  packed patted peeled per piece pitted plus pound pounded preference preferably quality quarter quartered removed rinse rinsed ripe room rough roughly round rounded scant see seeded serve serving size sized slice sliced slightly slivered small soften softened some spiralized split sprinkle squeezed stem strip tablespoon taste tbsp teaspoon temperature thaw thawed the thick thickly thin thinly to topping torn total trimmed tsp uncooked use used using warm warmed washed wedge whisked wide with x you your`)
/** After the name, these are also only about the kitchen. */
const idleAfter = set('across add added around before blanched cracked crushed flat floret grain mashed matchstick moon ribbon ring separated square through very well')
/** The same food made ready in a way that some would buy it, so the name keeps it and the product does not. */
const readied = set('boned bone boneless cooked crumbled fresh grated precooked raw shredded skin skinless')
/** Here such a word makes it something else to buy. */
const wholes = set(`bone_in cube_steak cubed_steak round_steak strip_steak split_pea shredded_coconut shredded_unsweetened_coconut shredded_wheat raw_sugar raw_milk fresh_mozzarella extra_firm jumbo_shell jumbo_pasta_shell butter_cup pastry_cup phyllo_cup chocolate_chunk chocolate_sprinkle pizza_bite pretzel_bite stock_cube broth_cube bouillon_cube sugar_cube ice_cube long_grain medium_grain chicken_leg_quarter leg_quarter
  small_shell medium_shell large_shell small_pasta_shell medium_pasta_shell large_pasta_shell lime_leaf curry_leaf grape_leaf banana_leaf fig_leaf
  minced_beef beef_mince minced_pork pork_mince minced_lamb lamb_mince minced_turkey turkey_mince minced_chicken chicken_mince minced_meat`)
/** After these, a line says what something is for, or gives a tip. */
const asideStart = /^\s*(?:for|to|until|see|note|optional|about|approx\w*|plus|i|we|you|if|as|depending|adjust|at|enough|more|or (?:more|less|to|as|so)|and more|such as|like)\b/i
/** These say what something is without, or made to replace, and are never passed over. */
const claims = set('vegan vegetarian free non nondairy dairyless eggless meatless plant substitute alternative replacement imitation gf paleo keto aip halal kosher compliant approved whole30 celiac coeliac intolerant intolerance allergy allergic allergen')
const isClaim = (word: string) => claims.has(word) || /^(?!bone|skin|seed|stem|un).+less$/.test(word)
/** What people say around a tip. Any other word in one may be a brand, or a food this does not know. */
const chatter = set('available bought buy direction find first found get grab headnote here instruction kind like local love market mine note now personally prefer recommend recommended scratch sold store storebought stuff usually whatever whichever')
/** Of these, what something is for or how long it takes. What is said there about tools, people and time names no food. */
const purposeStart = /^\s*(?:for|to|until|at|as(?! in\b)|enough|depending|adjust)\b/i
const exampleStart = /^\s*(?:for example|such|like|i|we|you|if)\b/i
const kitchen = set(`adult assembly bbq bottom bowl brush bubbly casserole child coat color consistency crispness crowd crunch crust day decoration dinner dish drizzle dust dutch evening fill flavor fragrant freezer fridge golden grease griddle guest heatproof hour individual kick kid later layer leftover liking lunch marinade meal
  morning night overnight oven people person platter presentation processor rack ramekin refrigerator richness skillet slowcooker spiciness stovetop sweetness tenderness texture thermometer thicken tin toothpick tray wok yield`)
const joins = set('or and / with')

/** Names for one thing. The first is the one shown. */
const same = [
  ['green onion', 'scallion', 'spring onion'], ['chickpea', 'garbanzo bean', 'garbanzo'], ['garlic', 'garlic clove', 'clove garlic', 'clove of garlic'], ['black pepper', 'ground black pepper', 'black ground pepper', 'cracked black pepper', 'ground pepper', 'cracked pepper', 'black peppercorn'], ['mayonnaise', 'mayo'], ['ketchup', 'catsup'],
  ['parmesan cheese', 'parmesan', 'parm'], ['cheddar cheese', 'cheddar'], ['mozzarella cheese', 'mozzarella'], ['feta cheese', 'feta'], ['provolone cheese', 'provolone'], ['ricotta cheese', 'ricotta'], ['asiago cheese', 'asiago'], ['heavy cream', 'heavy whipping cream', 'whipping cream'], ['all purpose flour', 'flour', 'plain flour'], ['cornstarch', 'corn starch'], ['powdered sugar', 'confectioner sugar', 'icing sugar'],
  ['onion', 'yellow onion'], ['olive oil', 'extra virgin olive oil', 'virgin olive oil', 'evoo'], ['cayenne pepper', 'cayenne'], ['worcestershire sauce', 'worcestershire'], ['dijon mustard', 'dijon'], ['vanilla extract', 'vanilla'], ['broccoli', 'broccoli floret'], ['cauliflower', 'cauliflower floret'], ['flank steak', 'beef flank steak'], ['romaine lettuce', 'romaine'], ['jalapeno', 'jalapeno pepper'], ['green bell pepper', 'green pepper'], ['salmon fillet', 'salmon filet'], ['salt and black pepper', 'salt and ground black pepper', 'salt and cracked pepper', 'salt and ground pepper', 'salt and cracked black pepper'], ['red pepper flake', 'dried red pepper flake', 'chili flake', 'crushed red pepper', 'crushed red pepper flake'],
]
const shownAs = new Map(same.flatMap(([first, ...others]) => others.map((other) => [other, first] as const)))
const kinds = set('dried unsalted salted unsweetened frozen canned smoked bone in')
/** Sold fresh, and as something dry in a jar. A spoonful that does not say which could be either. */
const herbs = set('basil chive cilantro coriander dill ginger marjoram mint oregano parsley rosemary sage tarragon thyme turmeric')
/** Of these, a line without an amount means a bunch. */
const leafy = set('basil chive cilantro mint parsley')
/** Spices that are sold ground, whether or not a recipe says so. */
const spices = set('cumin cinnamon paprika nutmeg turmeric allspice cardamom cayenne')

const count: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 }
const fractions: Record<string, string> = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5', '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }
const milkFat: Record<string, string> = { 0: 'nonfat', 1: 'low fat', 2: 'reduced fat' }
const unitWords = [...units.keys()].join('|')
const number = '(?:\\d+[ -]\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?|\\.\\d+)(?![\\d%]|[./]\\d| %)'
const twice = new RegExp(`(${number}[ -]?(?:${unitWords})\\.?) ?\\/ ?${number}[ -]?(?:${unitWords})\\b\\.?`, 'gi')
/** The line with one way to write each sign and amount, and with numbers that are not amounts, such as 2% milk and 90/10 beef, in words or left out. */
const plain = (line: string) => line.replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (sign) => ` ${fractions[sign]}`).replace(/\u2044/g, '/').replace(/[–—−]/g, '-').replace(/&/g, ' and ')
  .replace(/\s+/g, ' ').replace(/^[\s*•·-]+/, '')
  .replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/^(\d{1,3}) (?=000 ?(?:g|grams?|ml)\b)/i, '$1').replace(/^(\d+),(?=\d\d? )/, '$1.').replace(/^(\w+)(?=[ -])(?![ -](?:spice|cheese|bean|grain)\b)/, (word) => String(new Map(Object.entries(count)).get(word.toLowerCase()) ?? word)).replace(/^a dozen\b/i, '1 dozen').replace(new RegExp(`^(?:a )?half (?:of )?(?:an? |(?=(?:${unitWords})\\b))`, 'i'), '1/2 ')
  .replace(/(?<![\d/.])(\d+) and (?=\d+\/\d)/gi, '$1 ').replace(/(\d) and a half\b/gi, '$1 1/2').replace(/\bfl(?:uid)?\.? ?(?:oz|ounces?)\b/gi, 'floz')
  .replace(/(\d ?)T(?=\.? )(?!\.? bone)/g, '$1tbsp').replace(/(\d ?)t(?=\.? )(?!\.? bone)/g, '$1tsp').replace(twice, '$1')
  .replace(/\b([012])\s?%(?=[\sa-z-]*\b(?:milk|yogurt|cottage))/gi, (_, fat) => ` ${milkFat[fat]} `).replace(/\b(\d\d)\/(\d\d?)\b/g, (all, lean, fat) => +lean + +fat === 100 ? ' ' : all).replace(/\b00 flour\b/gi, 'double zero flour')
  .replace(/\b(?:pat(?:ted)?|squeezed?|wrung|blotted) dry\b/gi, ' ').replace(/\bdry\b(?! (?:(?:red|white) )?(?:wine|sherry|vermouth))/gi, 'dried').replace(/\bready[ -]to[ -][a-z]+/gi, 'ready')
  .replace(/\s+/g, ' ').trim()

const valueOf = (text: string) => text.split(/[ -]/).reduce((total, part) => { const [over, under] = part.split('/').map(Number); return total + (under ? over / under : over) }, 0)
const about = '(?:about |approximately |approx\\.? |at least |up to |~ ?|< ?)?'
/** How full a spoon is, or how large a can. */
const how = '(?:(?:firmly |lightly |loosely )?(heaping|heaped|scant|packed|generous|level|rounded|full|more|small|medium|large|big)[ -]+)?'
const amountAt = new RegExp(`^${about}(${number})\\+?(?:\\s*(?:-|to|or)\\s*(${number}))?[ -]*(?:${how}(${unitWords})\\b\\.?)?`, 'i')
const againAt = new RegExp(`^(?:-|to |or )\\s*(${number})[ -]*(${unitWords})\\b\\.?`, 'i')
const range = `(${number}(?:\\s*(?:-|to)\\s*${number})?)`
const sizeAt = new RegExp(`^(?:, |x)?\\s*\\(?\\s*${about}${range}[ -]*(${unitWords})\\b\\.?\\s*(?:each)?\\)?\\s*`, 'i')
/** The size of a can, said after it. */
const sizeAfter = new RegExp(`(?:,\\s*|\\(\\s*)${about}${range}[ -]*(oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|l|liters?|floz)\\b\\.?\\s*(each)?(?:\\s*\\)|$)`, 'i')
const someAt = /^(?:an? )?(pinch|dash|handful|bunch|can|jar|package|packet|carton|tub|envelope)\b\s*/i
/** Only an amount, which says again what the first one did. A can says what kind it is. */
const equivalent = new RegExp(`^(?:or )?${about}${range}[ -]*${how}(?!cans?\\b|tins?\\b|jars?\\b)(?:${unitWords})\\b\\.?(?: each| total)?$`, 'i')
const furtherAt = new RegExp(`(?<![\\d./-])${range}[ -]*${how}(${unitWords})\\b`, 'gi')

/** Whether what is left of a line, after its first amount, asks for an amount on top of it. */
function asksMore(rest: string, first: string): boolean {
  if (/\bplus (?:about )?\d|\+ ?\d|\sx ?\d+$/i.test(rest)) return true
  if (/\bdivided\b|\bat a time\b/i.test(rest)) return false
  const outside = rest.replace(/\([^)]*\)?/g, ' ')
  if (/\band \d/i.test(outside)) return true
  return (measures.has(first) || spoons.has(first)) && [...outside.matchAll(furtherAt)].some((match) => {
    const unit = unitOf(match[3])!
    return (measures.has(unit) || spoons.has(unit)) && metric.has(unit) === metric.has(first)
      && !/(?:\b(?:or|about|approx\w*|into|to|at|per)|[/~])\.?\s*$/i.test(outside.slice(0, match.index)) && !/^\.?\s*each\b/i.test(outside.slice(match.index + match[0].length))
  })
}

/** The amounts a line starts with, what is left of it, and what it comes in. */
function readAmounts(line: string): { amounts: Amount[]; rest: string; holder?: string } {
  let rest = line
  const amounts: Amount[] = []
  const sized = (text: string, unit: string) => `(${text.match(new RegExp(number, 'g'))!.map((value) => Number(valueOf(value).toFixed(2))).join('-')} ${unitOf(unit)})`
  for (;;) {
    const match = amountAt.exec(rest)
    if (!match) break
    const unit = unitOf(match[4])
    if (amounts.length && !measures.has(unit!) && !spoons.has(unit!)) break
    const amount: Amount = { from: valueOf(match[1]), ...(match[2] && { to: valueOf(match[2]) }), unit: unit ?? '' }
    rest = rest.slice(match[0].length).replace(/^[\s.]+/, '')
    const again = unit && !match[2] ? againAt.exec(rest) : undefined
    if (again && unitOf(again[2]) === unit) { amount.to = valueOf(again[1]); rest = rest.slice(again[0].length).trim() }
    // "2 (15 oz) cans" and "1 15-ounce can" count cans. "28 oz can" is one can.
    const size = unit ? undefined : sizeAt.exec(rest)
    if (size) rest = rest.slice(size[0].length)
    const holder = size || measures.has(unit!) ? unitOf(/^[a-z]+/i.exec(rest)?.[0]) : undefined
    if (holder && holders.has(holder)) {
      amounts.push({ ...(size ? amount : { from: 1 }), unit: `${holder} ${size ? sized(size[1], size[2]) : sized(match[2] ? `${match[1]}-${match[2]}` : match[1], match[4])}` })
      rest = rest.replace(/^[a-z]+\.?\s*/i, '')
      break
    }
    if (size) {
      const [each, unitEach] = [valueOf(size[1]), unitOf(size[2])!]
      // "2 x 1 cup" is two cups, and one 2-inch piece is two inches. Otherwise it says how large each one is.
      if (!/\d\D+\d/.test(size[1].replace(/[ -]?\d+\/\d+/, '')) && (/^x/i.test(size[0]) && spoons.has(unitEach) || unitEach === 'inch' && /^(?:pieces?|knobs?)\b/i.test(rest))) Object.assign(amount, { from: amount.from * each, ...(amount.to && { to: amount.to * each }), unit: unitEach })
      else amount.unit = ` ${sized(size[1], size[2])}`
    } else if (unit && holders.has(unit)) {
      const after = sizeAfter.exec(rest)
      if (after && (after[3] || !rest.slice(0, after.index).trim() || amount.from === 1 && !amount.to)) { amount.unit += ` ${sized(after[1], after[2])}`; rest = `${rest.slice(0, after.index)} ${rest.slice(after.index + after[0].length)}`.trim() }
      else if (/^(?:small|large|big)$/i.test(match[3] ?? '')) amount.unit += ` (${match[3].toLowerCase()})`
    }
    amounts.push(amount)
    if (!unit) break
    const more = /^,? ?(?:and |\+ ?|plus )/i.exec(rest) ?? (unit === 'lb' ? /^, ?(?=[\d./ ]+(?:oz|ounces?)\b)/i.exec(rest) : undefined)
    const next = more && unitOf(amountAt.exec(rest.slice(more[0].length))?.[4])
    if (more && next && (measures.has(next) || spoons.has(next))) rest = rest.slice(more[0].length)
    else if (!/^\d/.test(rest)) break
  }
  const some = amounts.length ? undefined : someAt.exec(rest)
  if (some) { amounts.push({ from: 1, unit: unitOf(some[1])! }); rest = rest.slice(some[0].length) }
  const last = amounts.at(-1)
  if (last && asksMore(rest, amounts[0].unit)) last.more = true
  const base = amounts.length === 1 ? amounts[0].unit.split(' (')[0] : ''
  return { amounts, rest, holder: holders.has(base) ? base : undefined }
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

/**
 * What a note names that `named` does not. Words this does not know, and those written as names, may be a brand. Of what
 * something is for, only those count. An example, such as cheddar for cheese, counts if it is made of something else.
 */
function newNames(text: string, named: string[]): string[] {
  const words = wordsOf(text)
  const [example, purpose] = [exampleStart.test(text), purposeStart.test(text) && !/\b(?:brand|buy|example|instead|sub|substitute|try|use)\b/i.test(text)]
  const tip = example || /^\s*plus\b/i.test(text)
  // Where every word is in capitals, they say nothing.
  const proper = new Set((/(?:^|\s)[a-z]/.test(text) ? text.match(/(?<=\s)[A-Z][a-z]+/g) ?? [] : []).flatMap(wordsOf).filter((word) => filler.has(word) && !idle.has(word)))
  const has = new Set(foodsIn(named).flatMap(({ food }) => [...food.tags]))
  const isNew = ({ phrase, tags, vague }: Food) => !purpose && (tip || !vague) && wordsOf(phrase).some((word) => !named.includes(word)) && (!example || vague || [...tags].some((tag) => !has.has(tag)))
  const isTalk = (word: string) => chatter.has(word) || idle.has(word) || named.includes(word) || purpose && (kitchen.has(word) || /..ing$/.test(word))
  return [...readFoods(words).flatMap((part) => 'food' in part ? isNew(part.food) ? words.slice(part.at, part.at + part.words) : [] : isTalk(part.word) ? [] : [part.word]), ...proper]
}

/** What a mix or a sauce is for says which one it is. */
function saysWhich(part: string): boolean {
  const [head, use] = part.split(/\sfor\s(.*)$/i)
  const words = wordsOf(head), foods = foodsIn(words)
  return Boolean(use) && (/^(?:mix|seasoning|rub)$/.test(words.at(-1) ?? '') || foods.length > 0 && foods.every(({ food }) => food.vague))
    && wordsOf(use).some((word) => !idle.has(word) && !filler.has(word) && !/ing$/.test(word))
}

/** What a line says after its amount, for a line that is only the same as one in the same words. */
export const withoutAmount = (line: string) => line.trim().replace(/\s+/g, ' ').replace(new RegExp(`^${number} ?(?:(?:${unitWords})\\b\\.? )?`, 'i'), '').trim()

/** A name, or the one this shows for the same thing. */
export function plainName(name: string): string {
  const words = wordsOf(name).join(' ')
  return shownAs.get(words) ?? words
}

export function readIngredient(line: string): Ingredient {
  const text = plain(line)
  const whole = wordsOf(text).join(' ') || line.trim().toLowerCase()
  const alone = (amounts: Amount[] = []): Ingredient => ({ amounts, name: whole, product: whole, unnamed: true })
  if (/:$/.test(text)) return alone()
  const { amounts, rest, holder } = readAmounts(text)
  const named: string[] = [], extra: string[] = []
  let found = false
  for (const part of rest.split(/[(),;*]+|\s-+\s|\.\s/).map((piece) => piece.trim()).filter((piece) => piece && !(amounts.length && equivalent.test(piece)))) {
    const claimed = wordsOf(part).some(isClaim)
    // What something is for says nothing about it. What it is made from does.
    const said = claimed || saysWhich(part) ? part : part.replace(/\s(?:for|to|until|at)\s.*$/i, '')
    const [head, source = ''] = claimed ? [said] : said.split(/(?:^|\s)from\s(.*)$/i)
    const use = part.slice(said.length)
    if (found && !claimed && asideStart.test(part)) { extra.push(...newNames(said, named), ...newNames(use, named)); continue }
    const words = naming(head, found)
    words.push(...newNames(source, [...named, ...words]))
    if (found) extra.push(...words)
    else { named.push(...words); found = words.some((word) => !readied.has(word) && !joins.has(word) && word !== 'in') }
    if (use) extra.push(...newNames(use, [...named, ...words]))
  }
  if (!found) return alone(amounts)

  const core = bought(named), more = bought(extra)
  const ready = [...new Set([...named, ...extra])].filter((word) => readied.has(word)).sort()
  if (spices.has(core.at(-1)!) && core[0] === 'ground') core.shift()
  if (core.at(-1) === 'powder' && spices.has(core.at(-2)!)) core.pop()
  // A packet of dressing or soup is a dry mix.
  if (['package', 'envelope'].includes(holder!) && /^(?:dressing|gravy|soup|ranch)$/.test(core.at(-1)!)) core.push('mix')
  const last = core.at(-1)!
  if (core.length > 1 && (/^(?:stalk|bunch|head|sprig)$/.test(last) || core[0] === 'celery' && /^(?:rib|stick)$/.test(last))) { core.pop(); if (amounts[0]?.unit === '') amounts[0].unit = unitOf(last)! }
  // Fresh herbs and dry ones are two things to buy, and a spoonful of "thyme" does not say which.
  if (core.length === 1 && herbs.has(core[0]) && !more.length) {
    const unit = amounts[0]?.unit
    if (ready.includes('fresh') || unit !== undefined && !/^(?:tsp|tbsp|oz|g|pinch|dash|package|jar|bottle|container)\b/.test(unit) || unit === undefined && leafy.has(core[0]) || /\b(?:chopped|minced|grated|torn|snipped|peeled)\b/i.test(text)) core.unshift('fresh')
  }
  let product = core.join(' ')
  // Pepper by the piece is a vegetable, and by the spoon it is what goes with salt.
  if (/^(?:salt and )?pepper$/.test(product)) product = amounts.length && ['', 'cup', 'oz', 'lb', 'g'].includes(amounts[0].unit) ? 'peppers' : product.replace('pepper', 'black pepper')
  // By the piece, cayenne is the pepper and not the spice.
  if (/^cayenne(?: pepper)?$/.test(product) && (amounts[0]?.unit === '' || /\bpeppers\b/i.test(text))) { product = 'fresh cayenne pepper'; core.splice(0, core.length, ...product.split(' ')) }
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
  if (/(?<!sour |ice |whipped )\b(?:milk|buttermilk|cream|broth|stock|juice|oil|water|vinegar|wine)$/.test(core.join(' '))) for (const amount of amounts) if (amount.unit === 'oz') amount.liquid = true
  // A cup of cooked rice is not a cup of rice, so the two are not added up.
  if (ready.includes('cooked') || ready.includes('precooked')) for (const amount of amounts) if (amount.unit === 'cup' || measures.has(amount.unit)) amount.unit += ' (cooked)'
  return { amounts, name: [...ready.filter((word) => !core.includes(word)), said, ...core, ...more].filter(Boolean).join(' '), product }
}
