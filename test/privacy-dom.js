// The privacy screen, on the fake DOM with the renderer's real modules: the menu bar's popover
// (renderer/tray/tray.js), which follows the window's screen with decoys of your name and the
// unread rooms' names, and the mention list (views/chat/mentions.js), whose row the arrows are on
// is shown while the focus stays in the composer. The renderer is plain ES modules in a CommonJS
// package, so its files are copied once into a temporary directory marked as modules and imported
// from there (as helpers/boot-app.js does)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

let env = null

// One fake DOM for the file: the modules keep the document they were loaded with
async function setup() {
  if (env) return env
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const { pathToFileURL } = require('url')
  const dom = require('./helpers/fake-dom.js')
  const renderer = path.join(__dirname, '..', 'renderer')
  const copy = (from, to) => {
    fs.mkdirSync(to, { recursive: true })
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const source = path.join(from, entry.name)
      if (entry.isDirectory()) copy(source, path.join(to, entry.name))
      else if (entry.name.endsWith('.js')) fs.copyFileSync(source, path.join(to, entry.name))
    }
  }
  const { body, uninstall } = dom.install()
  const html = fs.readFileSync(path.join(renderer, 'tray', 'index.html'), 'utf8')
  dom.parseInto(body, html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-privacy-'))
  copy(renderer, dir)
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }')
  const load = (file) => import(pathToFileURL(path.join(dir, file)).href)

  // The popover's preload: the state main sends, and what the popover asks of it
  const states = []
  const commands = []
  globalThis.tray = {
    onState: (fn) => states.push(fn),
    getState: () => Promise.resolve(null),
    command: (cmd) => commands.push(cmd),
    resize() {}
  }
  await load('tray/tray.js')
  env = {
    load,
    commands,
    state: (next) => {
      for (const fn of states) fn(next)
    },
    // an event as the document hears it (the fake DOM doesn't bubble)
    fire: (type, target, more = {}) =>
      globalThis.document.documentElement.dispatchEvent({ type: 'doc:' + type, target, ...more }),
    close() {
      uninstall()
      delete globalThis.tray
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  return env
}

const NAME = 'Ana Souza'
const ROOMS = [
  { roomId: 'r1', name: 'Capy team', look: 1, count: 2 },
  { roomId: 'r2', name: 'Bear club', look: 2, count: 5 },
  { roomId: 'r3', name: 'Memes', look: 3, count: 120 }
]

function popover(privacy, more = {}) {
  return {
    me: { name: NAME, look: 1 },
    peers: 3,
    connected: true,
    unread: ROOMS,
    currentRoomId: 'r1',
    hasInvite: true,
    dnd: false,
    status: { status: 'active', until: 0, now: 'active' },
    privacy,
    locked: false,
    isMac: true,
    ...more
  }
}

test(
  'popover: the window’s privacy screen holds there, and a row shows itself',
  { skip: isBare },
  async (t) => {
    const e = await setup()
    const card = document.getElementById('card')
    const root = document.documentElement
    const name = () => card.querySelector('.pop__name')
    const rooms = () => [...card.querySelectorAll('.pop__room')]
    const label = (row) => row.querySelector('.pop__label')
    const letter = (row) => row.querySelector('.avatar')

    // Off: the names, as today
    e.state(popover(false))
    t.absent(root.classList.contains('privacy-on'), 'off: nothing is hidden')
    t.is(name().textContent, NAME)
    t.alike(
      rooms().map((row) => label(row).textContent),
      ['Capy team', 'Bear club', 'Memes']
    )

    // On: your name and every unread room's are decoys; the counts, the status and the commands stay
    e.state(popover(true))
    t.ok(root.classList.contains('privacy-on'), 'the popover follows the window’s screen')
    t.ok(name().hasAttribute('data-privacy-words'), 'your name is hidden')
    t.ok(
      name().textContent !== NAME && name().textContent.length === NAME.length,
      `a decoy as long ("${name().textContent}")`
    )
    for (const row of rooms()) {
      t.ok(label(row).hasAttribute('data-privacy-words'), 'a room’s name is hidden')
      t.ok(letter(row).hasAttribute('data-privacy-words'), 'and its letter')
      t.is(row.getAttribute('aria-label'), 'Hidden', 'a screen reader hears Hidden')
    }
    t.ok(card.querySelector('.pop__me .avatar').hasAttribute('data-privacy-words'), 'your letter')
    const text = card.textContent
    t.absent(
      [NAME, ...ROOMS.map((room) => room.name)].some((word) => text.includes(word)),
      'no name is in the card'
    )
    t.ok(text.includes('3 people connected'), 'the count of people connected stays')
    t.alike(
      rooms().map((row) => row.querySelector('.pop__count').textContent),
      ['2', '5', '99+'],
      'each room’s count stays'
    )
    t.ok(text.includes('Unread') && text.includes('Active'), 'the heading and your status stay')
    t.ok(text.includes('Privacy screen') && text.includes('Quit Capy'), 'and the commands')

    // ArrowDown onto Bear club: that row, until the focus leaves it
    const [capy, bear] = rooms()
    e.fire('focusin', bear)
    t.ok(bear.classList.contains('is-revealed'), 'the focus on a room shows it')
    t.is(label(bear).textContent, 'Bear club', 'its real name')
    t.is(letter(bear).textContent, 'B', 'and its letter')
    t.absent(bear.hasAttribute('aria-label'), 'named by its words again')
    t.not(label(capy).textContent, 'Capy team', 'the others stay hidden')

    // a new state while it is shown (a message came): drawn again, still shown
    e.state(popover(true))
    const again = rooms()[1]
    t.is(label(again).textContent, 'Bear club', 'drawn again, the row stays shown')
    t.not(label(rooms()[0]).textContent, 'Capy team')

    e.fire('focusout', again, { relatedTarget: rooms()[2] })
    e.fire('focusin', rooms()[2])
    t.not(label(rooms()[1]).textContent, 'Bear club', 'ArrowDown off it: hidden again')
    t.is(rooms()[1].getAttribute('aria-label'), 'Hidden')
    t.is(label(rooms()[2]).textContent, 'Memes', 'and the next one shown')

    // the pointer on your row shows it, and the room it left hides
    const me = card.querySelector('.pop__me')
    e.fire('pointerover', me.querySelector('.pop__name'))
    t.is(name().textContent, NAME, 'the pointer on your row shows your name')
    t.not(label(rooms()[2]).textContent, 'Memes', 'one row at a time')
    e.fire('pointerout', me, { relatedTarget: null })
    t.not(name().textContent, NAME, 'and leaving it hides it')

    // the popover closes: nothing stays shown for next time
    e.fire('focusin', rooms()[0])
    window.dispatchEvent({ type: 'blur', target: window })
    e.state(popover(true))
    t.absent(card.querySelector('.is-revealed'), 'closed: nothing shown when it opens again')

    // Locked: nothing of the person, and no screen to apply
    e.state({ locked: true, isMac: true })
    t.absent(root.classList.contains('privacy-on'), 'locked: nothing to hide, nothing is there')

    // Off again: everything as it was
    e.state(popover(false))
    t.absent(root.classList.contains('privacy-on'))
    t.is(name().textContent, NAME, 'the screen off: your name')
    t.alike(
      rooms().map((row) => label(row).textContent),
      ['Capy team', 'Bear club', 'Memes'],
      'and the rooms’'
    )
    t.absent(
      rooms().some((row) => row.hasAttribute('aria-label')),
      'named by their words'
    )
    t.absent(card.querySelector('[data-privacy-words]'), 'no decoy left')
  }
)

test(
  'mentions: the row the arrows are on is shown, and only that one',
  { skip: isBare },
  async (t) => {
    const e = await setup()
    const settings = await e.load('js/settings.js')
    const decoy = await e.load('js/decoy.js')
    const { createMentions } = await e.load('js/views/chat/mentions.js')

    const form = document.createElement('form')
    const input = document.createElement('textarea')
    form.append(input)
    document.body.append(form)
    const people = ['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Davi Reis'].map((name, i) => ({
      key: String(i).repeat(64),
      name,
      tag: 'tag' + i,
      look: i,
      online: true
    }))
    const room = { members: new Map(people.map((person) => [person.key, person])) }
    createMentions(form, input, () => room)
    settings.set('privacyScreen', true)
    t.teardown(() => {
      settings.set('privacyScreen', false)
      e.close()
    })

    const list = form.querySelector('.mention-list')
    const rows = () => [...list.querySelectorAll('.mention-list__item')]
    const nameOf = (row) => row.querySelector('.mention-list__name').textContent
    // what the page's observer does with what is drawn while the screen is on (the fake DOM has
    // none): the rows' words become decoys, all but a shown one
    const drawn = () => {
      if (settings.get('privacyScreen') === true) decoy.hide(list)
    }
    const type = (value) => {
      input.value = value
      input.dispatchEvent({ type: 'input', target: input })
      drawn()
    }
    const key = (name) => {
      form.dispatchEvent({
        type: 'keydown',
        key: name,
        target: input,
        isComposing: false,
        preventDefault() {},
        stopPropagation() {}
      })
      drawn()
    }

    type('@')
    t.is(rows().length, 4, 'the list opens')
    t.ok(rows()[0].classList.contains('is-revealed'), 'its first row is shown at once')
    t.is(nameOf(rows()[0]), 'Ana Souza', 'with the real name')
    t.ok(
      rows()
        .slice(1)
        .every((row) =>
          row.querySelector('.mention-list__name').hasAttribute('data-privacy-words')
        ),
      'the others are decoys'
    )
    t.ok(
      rows()[1].querySelector('.mention-list__tag').hasAttribute('data-privacy-words'),
      'tags too'
    )

    key('ArrowDown')
    t.is(nameOf(rows()[1]), 'Bruno Lima', 'ArrowDown: the second row’s real name')
    t.ok(rows()[1].classList.contains('is-revealed'))
    t.not(nameOf(rows()[0]), 'Ana Souza', 'and the decoy back on the first')
    t.absent(rows()[0].classList.contains('is-revealed'))

    key('Escape')
    t.ok(list.hidden, 'Escape closes the list')
    t.absent(document.querySelector('.is-revealed'), 'and leaves nothing shown')

    type('@')
    key('ArrowDown')
    t.is(nameOf(rows()[1]), 'Bruno Lima')
    e.fire('pointerover', rows()[2].querySelector('.mention-list__name'))
    t.ok(rows()[2].classList.contains('is-revealed'), 'the pointer on the third shows it')
    t.not(nameOf(rows()[1]), 'Bruno Lima', 'and hides the lit one')
    key('ArrowDown')
    t.is(nameOf(rows()[2]), 'Carla Dias', 'the next arrow lights its row')
    t.is(list.querySelectorAll('.is-revealed').length, 1, 'one row at a time')

    // the screen off: nothing is marked
    key('Escape')
    settings.set('privacyScreen', false)
    type('@')
    t.absent(list.querySelector('.is-revealed'), 'with the screen off, no row is marked')
    t.is(nameOf(rows()[1]), 'Bruno Lima')
  }
)
