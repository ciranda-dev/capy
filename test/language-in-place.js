// A new language applies in place: nothing reloads; the room, its draft, an open dialog and the
// scroll stay; the page's texts and labels speak the new language, <html> takes its lang and dir
// (Arabic right to left), main gets the new words; and what people wrote (a message, a room's name
// that reads as one of the app's words) keeps its own. The whole renderer, booted on the fake DOM
// (helpers/boot-app.js)
const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef
const ME = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const ROOM = '7'.repeat(64)
const OTHER = '8'.repeat(64)

test('should switch the language in place', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js') // Node's fs, os and url: never loaded in Bare
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const reloads = []
  window.location.reload = () => reloads.push(Date.now())
  const looks = []
  window.bridge.setLook = (look) => {
    looks.push(look)
    return Promise.resolve()
  }
  const settings = await app.load('js/settings.js')
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  app.frame({
    type: 'rooms',
    rooms: [
      { id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } },
      // a room named as one of the app's words: its name is its people's, never translated
      { id: OTHER, name: 'Planning', invite: 'j'.repeat(106), info: { at: 1 } }
    ]
  })
  app.frame({
    type: 'members',
    roomId: ROOM,
    members: [
      { key: ME, name: 'Ana', tag: 'aaaa', look: 1, me: true, owner: true, online: true },
      { key: BO, name: 'Bo', tag: 'bbbb', look: 2, online: true }
    ]
  })
  const now = Date.now()
  app.frame({
    type: 'messages',
    roomId: ROOM,
    messages: [{ id: now + '-1', at: now, from: BO, mine: false, text: 'Cancel' }]
  })
  await app.settle(40)

  const q = (selector) => document.querySelector(selector)
  const search = () =>
    q('#sidebar .side__search-input, #sidebar input[type=search], #sidebar input')
  const input = q('#pane-chat textarea.composer__input')
  const hint = () => input.placeholder || input.getAttribute('placeholder') || ''
  input.value = 'a draft, half written'
  input.dispatchEvent(new window.Event('input'))
  t.is(q('#pane-chat .chat-header__name').textContent, 'Team')
  t.is(search().getAttribute('placeholder'), 'Search rooms')
  t.ok(hint().startsWith('Message'), 'the composer, in English')
  const copy = () => q('#pane-chat .invite__copy').textContent
  t.ok(copy().includes('Copy invite'))

  // A dialog open while it switches
  const newroom = await app.load('js/views/chat/newroom.js')
  newroom.openJoin()
  await app.settle(20)
  t.ok(q('.modal-dialog')?.textContent.includes('Join a room'), 'the Join dialog is open')

  settings.set('language', 'pt-BR')
  await app.settle(60)
  t.is(reloads.length, 0, 'nothing reloads')
  t.is(document.documentElement.getAttribute('lang'), 'pt-BR')
  t.is(document.documentElement.getAttribute('dir'), 'ltr')
  t.is(search().getAttribute('placeholder'), 'Buscar salas', 'a label the sidebar drew at mount')
  t.ok(hint().startsWith('Mensagem para'), 'the composer’s line')
  t.is(input.value, 'a draft, half written', 'the draft is as it was')
  t.ok(copy().includes('Copiar convite'), 'the header')
  t.ok(q('.modal-dialog')?.textContent.includes('Entrar em uma sala'), 'the dialog, still open')
  t.is(q('#pane-chat .chat-header__name').textContent, 'Team', 'the same room')
  const bubbleText = [...document.querySelectorAll('#pane-chat .bubble__text')].map(
    (node) => node.textContent
  )
  t.ok(bubbleText.includes('Cancel'), 'a message keeps what its author wrote')
  const names = [...document.querySelectorAll('#sidebar .room-row__name')].map((node) =>
    node.textContent.trim()
  )
  t.ok(names.includes('Planning'), 'a room’s name is never translated')
  t.is(looks.at(-1)?.lang, 'pt-BR', 'main hears the new language')
  t.is(looks.at(-1)?.words?.['Copy invite'], 'Copiar convite', 'with its words')

  settings.set('language', 'ar')
  await app.settle(60)
  t.is(document.documentElement.getAttribute('dir'), 'rtl', 'Arabic, right to left')
  t.is(search().getAttribute('placeholder'), 'البحث في الغرف')
  t.ok(copy().includes('نسخ الدعوة'))
  t.is(input.value, 'a draft, half written')

  settings.set('language', 'en')
  await app.settle(60)
  t.is(document.documentElement.getAttribute('dir'), 'ltr')
  t.is(search().getAttribute('placeholder'), 'Search rooms', 'and back')
  t.ok(copy().includes('Copy invite'))
  t.ok(q('.modal-dialog')?.textContent.includes('Join a room'))
  t.is(reloads.length, 0, 'never a reload')
})

test(
  'should draw the first screen again in the language picked there',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const reloads = []
    window.location.reload = () => reloads.push(Date.now())
    const settings = await app.load('js/settings.js')
    app.frame({ type: 'identity', state: 'none' })
    await app.settle(1300)
    const card = () => document.querySelector('#view-onboarding .ob-card')
    t.ok(card()?.textContent.includes('Get started'), 'the first screen, in English')
    const fits = () => document.querySelectorAll('#view-onboarding .ob-fit').length
    const before = fits()
    settings.set('languageAuto', false)
    settings.set('language', 'es')
    await app.settle(60)
    t.is(reloads.length, 0, 'nothing reloads')
    t.is(document.documentElement.getAttribute('lang'), 'es')
    const words = await app.load('js/i18n/es.js')
    t.ok(card()?.textContent.includes(words.default['Get started']), 'drawn again in Spanish')
    t.is(fits(), before, 'the same boxes, each with the room of its longest translation')
    const box = document.querySelector('#view-onboarding .ob-lang [role="combobox"]')
    t.is(box?.value, 'es', 'its select says the language picked')
    settings.set('language', 'en')
    await app.settle(60)
    t.ok(card()?.textContent.includes('Get started'), 'and back')
  }
)

test('should switch from Settings → Appearance and stay there', { skip: isBare }, async (t) => {
  const { boot } = require('./helpers/boot-app.js')
  const quiet = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
  }
  const app = await boot()
  t.teardown(() => {
    console.log = quiet
    app.close()
  })
  const reloads = []
  window.location.reload = () => reloads.push(Date.now())
  const events = await app.load('js/events.js')
  app.frame({
    type: 'identity',
    state: 'ready',
    me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
  })
  await app.settle(1300)
  events.emit('open-settings', { tab: 'appearance' })
  await app.settle(30)
  const active = () =>
    document.querySelector('.set-nav--active .set-nav__name')?.textContent.trim() || null
  t.is(active(), 'Appearance')
  document.querySelector('.lang-option[data-code="pt-BR"]').click()
  await app.settle(60)
  t.is(reloads.length, 0, 'nothing reloads')
  t.is(document.getElementById('app').dataset.view, 'settings', 'Settings stays open')
  t.is(active(), 'Aparência', 'on Appearance, in Portuguese')
  t.ok(
    document.querySelector('.lang-option[data-code="pt-BR"]').classList.contains('is-current'),
    'Português is in use at once'
  )
  const nav = [...document.querySelectorAll('.set-nav__name')].map((node) => node.textContent)
  t.ok(nav.includes('Privacidade e segurança'), 'the menu speaks it too')
  document.querySelector('.lang-option[data-code="ar"]').click()
  await app.settle(60)
  t.is(document.documentElement.getAttribute('dir'), 'rtl')
  t.ok(document.querySelector('.lang-option[data-code="ar"]').classList.contains('is-current'))
})

// Every path that changes the language keeps the page where it is: the pick above, the first
// screen's select (the test before), and "Match my computer", turned on, followed while on, and
// turned off
test(
  'should stay on Appearance when Match my computer changes the language',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    const languages = navigator.languages
    t.teardown(() => {
      navigator.languages = languages
      console.log = quiet
      app.close()
    })
    const reloads = []
    window.location.reload = () => reloads.push(Date.now())
    const events = await app.load('js/events.js')
    const settings = await app.load('js/settings.js')
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    events.emit('open-settings', { tab: 'appearance' })
    await app.settle(30)
    const active = () =>
      document.querySelector('.set-nav--active .set-nav__name')?.textContent.trim() || null
    const view = () => document.getElementById('app').dataset.view
    t.is(active(), 'Appearance')
    // On: the computer speaks Spanish
    navigator.languages = ['es-MX', 'en-US']
    document.querySelector('.lang-auto').click()
    await app.settle(60)
    t.is(settings.get('languageAuto'), true)
    t.is(document.documentElement.getAttribute('lang'), 'es')
    t.is(view(), 'settings', 'Settings stays open')
    t.is(active(), 'Apariencia', 'on Appearance, in Spanish')
    // The computer's language changes while it is on: followed, still here
    navigator.languages = ['ar-EG']
    window.dispatchEvent(new Event('languagechange'))
    await app.settle(60)
    t.is(document.documentElement.getAttribute('lang'), 'ar')
    t.is(document.documentElement.getAttribute('dir'), 'rtl')
    t.is(view(), 'settings')
    t.is(active(), 'المظهر')
    // Off: it keeps the language the computer gave, and the page stays
    document.querySelector('.lang-auto').click()
    await app.settle(60)
    t.is(settings.get('languageAuto'), false)
    t.is(settings.get('language'), 'ar')
    t.is(view(), 'settings')
    t.is(active(), 'المظهر')
    t.is(reloads.length, 0, 'nothing reloads')
  }
)

test(
  'should say a field’s limit in the new language too (16w’s line)',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const settings = await app.load('js/settings.js')
    const { limitField } = await app.load('js/ui/limit.js')
    const { TEXT } = await app.load('js/limits.js')
    const input = document.createElement('input')
    document.body.append(input)
    const held = limitField(input, TEXT.nickname)
    input.value = 'a'.repeat(TEXT.nickname.max - 2)
    input.focus()
    held.paint()
    t.is(held.note.textContent, '2 left', 'near its end, in English')
    settings.set('language', 'pt-BR')
    await app.settle(60)
    t.is(held.note.textContent, 'Restantes: 2', 'the same line, in Portuguese, where it was')
    input.value = 'a'.repeat(TEXT.nickname.max + 3)
    held.paint()
    t.is(held.note.textContent, 'Longo demais: 3 acima do limite', 'and what it says next')
    settings.set('language', 'en')
    await app.settle(60)
    t.is(held.note.textContent, 'Too long: 3 over the limit')
  }
)

test(
  'should name the header’s buttons as the language does, even with words two texts share',
  { skip: isBare },
  async (t) => {
    const { boot } = require('./helpers/boot-app.js')
    const quiet = console.log
    console.log = (...args) => {
      if (typeof args[0] === 'string' && /^(TAP|#|ok|not ok|\s|1\.\.)/.test(args[0])) quiet(...args)
    }
    const app = await boot()
    t.teardown(() => {
      console.log = quiet
      app.close()
    })
    const settings = await app.load('js/settings.js')
    app.frame({
      type: 'identity',
      state: 'ready',
      me: { key: ME, tag: 'aaaa', name: 'Ana', look: 1, status: '' }
    })
    await app.settle(1300)
    app.frame({
      type: 'rooms',
      rooms: [{ id: ROOM, name: 'Team', invite: 'i'.repeat(106), info: { at: 2 } }]
    })
    await app.settle(40)
    const search = () => document.querySelector('#pane-chat .chat-header__actions > .btn--icon')
    const named = () => [search().getAttribute('aria-label'), search().title]
    t.alike(named(), ['Search and ask', 'Search and ask'], 'the search button, in English')
    // In Portuguese "Search and ask" (the button) and "Search & ask" (its panel's title) are the
    // same words: the panel, opened last, says them last
    settings.set('language', 'pt-BR')
    await app.settle(60)
    t.alike(named(), ['Buscar e perguntar', 'Buscar e perguntar'])
    search().click()
    await app.settle(40)
    search().click()
    await app.settle(40)
    settings.set('language', 'en')
    await app.settle(60)
    t.alike(named(), ['Search and ask', 'Search and ask'], 'back in English, named as it was')
    const more = (selector) => document.querySelector('#pane-chat ' + selector)
    t.is(more('.call-pill__more').getAttribute('aria-label'), 'More ways to call')
    t.is(more('.invite__more').getAttribute('aria-label'), 'More invite options')
  }
)
