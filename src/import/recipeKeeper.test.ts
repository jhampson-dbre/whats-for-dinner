import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import fixture from './recipeKeeper.fixture.html?raw'
import { readRecipeKeeperZip } from './recipeKeeper'

const zip = (files: Record<string, Uint8Array | string>) => zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [name, typeof value === 'string' ? strToU8(value) : value])))
const centralOffset = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(bytes.length - 6, true)
const duplicateRecipesDocument = () => {
  const original = zip({ 'recipes.html': fixture }); const offset = centralOffset(original); const record = original.slice(offset, original.length - 22); const output = new Uint8Array(original.length + record.length)
  output.set(original.slice(0, original.length - 22)); output.set(record, original.length - 22); output.set(original.slice(original.length - 22), original.length - 22 + record.length)
  const data = new DataView(output.buffer); const end = output.length - 22
  data.setUint16(end + 8, 2, true); data.setUint16(end + 10, 2, true); data.setUint32(end + 12, record.length * 2, true)
  return output
}
const aggregateHtml = (field: 'ingredients' | 'instructions') => field === 'ingredients'
  ? fixture.replace(/<\/div>\r?\n {4}<div itemprop="recipeDirections"/, `${Array.from({ length: 65 }, () => `<p>${'x'.repeat(2048)}</p>`).join('')}</div>\n    <div itemprop="recipeDirections"`)
  : fixture.replace(/<\/div>\r?\n {2}<\/article>/, `${Array.from({ length: 65 }, () => `<p>${'x'.repeat(2048)}</p>`).join('')}</div>\n  </article>`)
const zip64Sizes = (html: string) => {
  const name = strToU8('recipes.html'); const content = strToU8(html); const extra = new Uint8Array(20); const extraView = new DataView(extra.buffer)
  extraView.setUint16(0, 1, true); extraView.setUint16(2, 16, true); extraView.setBigUint64(4, BigInt(content.length), true); extraView.setBigUint64(12, BigInt(content.length), true)
  const localLength = 30 + name.length + extra.length + content.length; const centralLength = 46 + name.length + extra.length; const output = new Uint8Array(localLength + centralLength + 22); const data = new DataView(output.buffer)
  data.setUint32(0, 0x04034b50, true); data.setUint16(4, 45, true); data.setUint16(6, 0x0800, true); data.setUint32(18, 0xffffffff, true); data.setUint32(22, 0xffffffff, true); data.setUint16(26, name.length, true); data.setUint16(28, extra.length, true); output.set(name, 30); output.set(extra, 30 + name.length); output.set(content, 30 + name.length + extra.length)
  const central = localLength; data.setUint32(central, 0x02014b50, true); data.setUint16(central + 4, 45, true); data.setUint16(central + 6, 45, true); data.setUint16(central + 8, 0x0800, true); data.setUint32(central + 20, 0xffffffff, true); data.setUint32(central + 24, 0xffffffff, true); data.setUint16(central + 28, name.length, true); data.setUint16(central + 30, extra.length, true); output.set(name, central + 46); output.set(extra, central + 46 + name.length)
  const end = localLength + centralLength; data.setUint32(end, 0x06054b50, true); data.setUint16(end + 8, 1, true); data.setUint16(end + 10, 1, true); data.setUint32(end + 12, centralLength, true); data.setUint32(end + 16, localLength, true)
  return output
}

describe('Recipe Keeper ZIP boundary', () => {
  it('reads only normalized recipe candidates from the root recipes document', async () => {
    await expect(readRecipeKeeperZip(zip({ 'recipes.html': fixture, 'images/photo.jpg': 'not opened' }))).resolves.toMatchObject({
      skipped: 0,
      candidates: [{ externalId: 'rk-1', title: 'Weeknight Soup', source: 'Family notes', category: 'Dinner / Soup', prepMinutes: 10, cookMinutes: 20, yield: '4 bowls', ingredients: ['1 onion', 'Broth'], instructions: ['Cook onion.', 'Add broth.'] }],
    })
  })

  it('reads every course, as Recipe Keeper writes them: the first as text and the others as meta elements', async () => {
    const html = fixture.replace('<span itemprop="recipeCourse">Dinner</span>', '<div>Courses: <span itemprop="recipeCourse">Brunch</span><span>, Main Dish, Snack</span><meta content="Main Dish" itemprop="recipeCourse"><meta content="Snack" itemprop="recipeCourse"></div>')
    await expect(readRecipeKeeperZip(zip({ 'recipes.html': html }))).resolves.toMatchObject({ candidates: [{ courses: ['Brunch', 'Main Dish', 'Snack'], category: 'Brunch / Main Dish / Snack / Soup' }] })
    const none = fixture.replace('<span itemprop="recipeCourse">Dinner</span>', '<div>Courses: <span></span></div>')
    await expect(readRecipeKeeperZip(zip({ 'recipes.html': none }))).resolves.toMatchObject({ candidates: [{ courses: [], category: 'Soup' }] })
  })

  it('keeps a recipe whose whole method is one long paragraph, by splitting it after sentences', async () => {
    const sentences = Array.from({ length: 300 }, (_, index) => `Stir the pot ${index} times.`)
    const read = async (method: string) => (await readRecipeKeeperZip(zip({ 'recipes.html': fixture.replace('Cook onion.', method) }))).candidates[0].instructions!
    const split = await read(sentences.join(' '))
    expect(split.length).toBeGreaterThan(4)
    expect(split.every((step) => step.length <= 2048 && step.endsWith('.'))).toBe(true)
    expect(split.join(' ')).toBe(`${sentences.join(' ')} Add broth.`)
    expect((await read('x'.repeat(5000))).join('')).toBe(`${'x'.repeat(5000)}Add broth.`)
  })

  it('reads ZIP64 per-entry sizes while retaining a normal archive directory', async () => {
    await expect(readRecipeKeeperZip(zip64Sizes(fixture))).resolves.toMatchObject({ candidates: [{ externalId: 'rk-1' }] })
  })

  it.each([
    ['invalid signature', new Uint8Array([1, 2, 3]), /ZIP/],
    ['missing recipes document', zip({ 'other.html': fixture }), /recipes.html/],
    ['missing root recipes document', zip({ 'other.html': fixture }), /recipes.html/],
    ['dot-segment entry beside the root document', zip({ 'recipes.html': fixture, '../other.txt': 'x' }), /unsafe path/],
    ['duplicate recipes document', duplicateRecipesDocument(), /exactly one/],
  ])('rejects %s before candidates are returned', async (_name, bytes, message) => {
    await expect(readRecipeKeeperZip(bytes)).rejects.toThrow(message)
  })

  it('skips malformed, unnamed, and duplicate external records', async () => {
    const html = fixture.replace('</body>', '<article class="recipe-details" data-recipe-id="rk-1"><h1 class="recipeName">Duplicate</h1></article><article class="recipe-details"><h1 class="recipeName">No ID</h1></article><article class="recipe-details" data-recipe-id="rk-2"></article></body>')
    await expect(readRecipeKeeperZip(zip({ 'recipes.html': html }))).resolves.toMatchObject({ skipped: 3, candidates: [{ externalId: 'rk-1' }] })
  })

  it('rejects decoded oversized and invalid bounded records', async () => {
    await expect(readRecipeKeeperZip(zip({ 'recipes.html': 'x'.repeat(5 * 1024 * 1024 + 1) }))).rejects.toThrow(/5 MiB/)
    const html = fixture.replace('Weeknight Soup', 'x'.repeat(1025))
    await expect(readRecipeKeeperZip(zip({ 'recipes.html': html }))).rejects.toThrow(/valid recipes/)
  })

  it.each([
    ['forged decoded HTML size', (() => { const bytes = zip({ 'recipes.html': 'x'.repeat(5 * 1024 * 1024 + 1) }); const data = new DataView(bytes.buffer); data.setUint32(22, 1, true); data.setUint32(centralOffset(bytes) + 24, 1, true); return bytes })(), /5 MiB/],
    ['too-long entry name', zip({ 'recipes.html': fixture, [`x`.repeat(256)]: 'x' }), /unsupported/],
    ['ingredient aggregate', zip({ 'recipes.html': aggregateHtml('ingredients') }), /valid recipes/],
    ['instruction aggregate', zip({ 'recipes.html': aggregateHtml('instructions') }), /valid recipes/],
  ])('rejects %s without returning candidates', async (_name, bytes, message) => {
    await expect(readRecipeKeeperZip(bytes)).rejects.toThrow(message)
  })

  it('rejects file, entry, encryption, and unsupported compression limits', async () => {
    await expect(readRecipeKeeperZip(new Uint8Array(32 * 1024 * 1024 + 1))).rejects.toThrow(/32 MiB/)
    await expect(readRecipeKeeperZip(zip(Object.fromEntries(Array.from({ length: 1001 }, (_, index) => [`${index}.txt`, 'x']))))).rejects.toThrow(/too many/)
    for (const mutation of ['encrypted', 'compressed'] as const) {
      const bytes = zip({ 'recipes.html': fixture }); const offset = centralOffset(bytes); const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      if (mutation === 'encrypted') data.setUint16(offset + 8, 1, true)
      else data.setUint16(offset + 10, 12, true)
      await expect(readRecipeKeeperZip(bytes)).rejects.toThrow(/unsupported/)
    }
  })

  it('rejects a local header that disagrees with its inspected central entry', async () => {
    const bytes = zip({ 'recipes.html': fixture }); const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    data.setUint16(6, 1, true)
    await expect(readRecipeKeeperZip(bytes)).rejects.toThrow(/malformed/)
  })

  it('ignores oversized image metadata and payload without opening it', async () => {
    const bytes = zip({ 'recipes.html': fixture, 'images/large.jpg': 'x'.repeat(6 * 1024 * 1024) })
    await expect(readRecipeKeeperZip(bytes)).resolves.toMatchObject({ candidates: [{ externalId: 'rk-1' }] })
  })
})
