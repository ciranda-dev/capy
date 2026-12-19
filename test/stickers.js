const test = require('brittle')
const fs = require('fs')
const path = require('path')
const { isSticker } = require('capy-worker/lib/actions')

// The sticker packs: read and evaluated here, as test/capy.js does, since the renderer's modules
// are ES modules. Every sticker needs a name the worker takes, a word in both languages and art;
// the three packs must offer the roadmap's stickers, and the views must load the art lazily from
// data/stickers/ rather than carry it at boot.
const DIR = path.join(__dirname, '..', 'renderer', 'js', 'data', 'stickers')
const ART = path.join(__dirname, '..', 'renderer', 'js', 'data', 'capy-art.js')
const PACKS = ['everyday', 'work', 'feelings', 'others']
const OLD = ['hi', 'ok', 'sleepy', 'lets-go', 'haha', 'thanks', 'coffee', 'yes', 'bye']

const strip = (source) =>
  source
    .replace(/^import\s*\{[\s\S]*?\}\s*from\s*'[^']*'\n/gm, '')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '')

// A module without its imports, evaluated with the names it imports as parameters
function evaluate(file, params = {}) {
  const source = fs.readFileSync(file, 'utf8')
  const names = [...source.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1])
  const args = Object.keys(params)
  return new Function(...args, strip(source) + `\nreturn { ${names.join(', ')} }`)(
    ...args.map((name) => params[name])
  )
}

// The names a module imports, so each one is evaluated with exactly those: a name it uses but
// doesn't import is then a ReferenceError here, as it is in the window (FLAT in everyday.js)
function imported(file) {
  const source = fs.readFileSync(file, 'utf8')
  const names = []
  for (const m of source.matchAll(/^import\s*\{([\s\S]*?)\}\s*from/gm)) {
    for (const part of m[1].split(',')) {
      const name = part.trim()
      if (name) names.push(name)
    }
  }
  return names
}

function only(file, available) {
  return Object.fromEntries(imported(file).map((name) => [name, available[name]]))
}

function art() {
  return evaluate(ART, only(ART, parts()))
}

function parts() {
  return evaluate(path.join(DIR, 'parts.js'))
}

function pack(name) {
  const file = path.join(DIR, name + '.js')
  return evaluate(file, only(file, { ...art(), ...parts() }))
}

function index() {
  const modules = Object.fromEntries(PACKS.map((name) => [name, pack(name)]))
  return evaluate(path.join(DIR, 'index.js'), modules)
}

function dictionary() {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'renderer', 'js', 'i18n', 'pt-BR.js'),
    'utf8'
  )
  return new Function(source.replace(/^[\s\S]*?export default/, 'return '))()
}

test('should have three sticker packs, each with a name and art', (t) => {
  const { PACKS: packs } = index()
  t.alike(
    packs.map((item) => item.name),
    ['Everyday', 'Work and calls', 'Feelings']
  )
  for (const item of packs) {
    t.ok(item.name.length > 0, 'a pack name')
    t.ok(item.stickers.length > 0, `${item.name} has stickers`)
  }
})

test('should give every sticker a name, a word and valid art', (t) => {
  const { STICKERS } = index()
  t.ok(STICKERS.length >= 30, `many stickers (${STICKERS.length})`)
  t.is(new Set(STICKERS.map((sticker) => sticker.id)).size, STICKERS.length, 'each id once')
  for (const sticker of STICKERS) {
    t.ok(isSticker(sticker.id), 'an id the worker takes: ' + sticker.id)
    t.ok(sticker.label.length > 0, 'a word: ' + sticker.id)
    t.ok(sticker.svg.startsWith('<svg') && sticker.svg.endsWith('</svg>'), 'SVG art: ' + sticker.id)
    t.ok(sticker.svg.includes('class="sticker__art"'), 'drawn like a sticker: ' + sticker.id)
  }
})

// The art is the app's own and goes into the page as markup, and many drawings share one page:
// nothing in it may point outside itself, run, or take an id another drawing could collide with
const UNSAFE = /\sid=|url\(|href|<script|<style|<image|<foreignObject|\son[a-z]+=|javascript:/i

test('should load every sticker shelf with only the names it imports', (t) => {
  for (const file of [ART, ...PACKS.map((name) => path.join(DIR, name + '.js'))]) {
    const available = { ...parts(), ...(file === ART ? {} : art()) }
    for (const name of imported(file)) {
      t.ok(
        name in available,
        path.basename(file) + ' imports ' + name + ' from a module that has it'
      )
    }
    t.execution(() => evaluate(file, only(file, available)), 'loads: ' + path.basename(file))
  }
})

test('should draw every sticker and Capy emoji as plain shapes, with no ids or references', (t) => {
  const { STICKERS } = index()
  const { CAPY_ART } = art()
  const drawings = [
    ...STICKERS.map((sticker) => [sticker.id, sticker.svg]),
    ...Object.entries(CAPY_ART)
  ]
  t.ok(drawings.length >= 80, `many drawings (${drawings.length})`)
  for (const [name, svg] of drawings) {
    t.absent(UNSAFE.test(svg), 'only shapes: ' + name)
    t.ok(svg.includes('viewBox="0 0 32 32"'), 'on the common 32 by 32 canvas: ' + name)
  }
})

test('should keep the nine stickers of 9.1 and add the roadmap’s', (t) => {
  const { PACKS: packs, stickerOf } = index()
  const ids = packs.flatMap((item) => item.stickers.map((sticker) => sticker.id))
  for (const id of OLD) t.ok(ids.includes(id), 'the old sticker: ' + id)
  t.alike(
    packs.find((item) => item.name === 'Work and calls').stickers.map((item) => item.id),
    [
      'youre-on-mute',
      'can-you-hear-me',
      'ship-it',
      'deadline',
      'brb',
      'review-please',
      'deploying',
      'standup-in-5'
    ],
    'work and calls'
  )
  for (const id of ['wink', 'kiss-blown', 'hot-spring', 'flirty', 'heart-eyes']) {
    t.ok(ids.includes(id), 'others: ' + id)
  }
  t.ok(stickerOf('lets-go'), 'a sticker by its id')
  t.absent(stickerOf('made-up'), 'and none for a name it does not have')
})

test('should name every sticker in Portuguese too', (t) => {
  const { STICKERS } = index()
  const pt = dictionary()
  for (const sticker of STICKERS) {
    t.ok(pt[sticker.label], 'a Portuguese word for "' + sticker.label + '"')
  }
})

test('should load the sticker art lazily, not at boot', (t) => {
  const view = fs.readFileSync(
    path.join(__dirname, '..', 'renderer', 'js', 'views', 'chat', 'stickers.js'),
    'utf8'
  )
  t.ok(
    view.includes("import('../../data/stickers/index.js')"),
    'the view imports the packs when needed'
  )
  t.absent(/^import .*data\/stickers/m.test(view), 'and not at the top')
  const icons = fs.readFileSync(
    path.join(__dirname, '..', 'renderer', 'js', 'ui', 'icons.js'),
    'utf8'
  )
  t.absent(icons.includes('export const STICKERS'), 'the art left ui/icons.js')
  t.ok(view.includes('onStickersLoaded'), 'a view can redraw when the art arrives')
})

test('should make a sticker id from its word as the worker takes it', (t) => {
  const { idOf } = index()
  t.is(idOf("let's go"), 'lets-go')
  t.is(idOf('can you hear me?'), 'can-you-hear-me')
  t.is(idOf('lunch?'), 'lunch')
  t.is(idOf('heart eyes'), 'heart-eyes')
  t.is(idOf("you're on mute"), 'youre-on-mute')
})
