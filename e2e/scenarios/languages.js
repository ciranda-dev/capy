const fs = require('fs')
const path = require('path')
const { Menu } = require('electron')
const worker = require('../lib/worker')

const ROOM = (h) => `Idiomas ${h.tag}`
const SAYS = [
  'Hello team, a quick check',
  'مرحبا بالجميع، اجتماع الساعة 10:30',
  'Call with سارة #4821 at 15:45'
]
const NAMES = require('../lib/languages')
const OTHERS = Object.keys(NAMES).filter((code) => code !== 'en')

module.exports = {
  order: 61,
  plan: [['a']],
  timeout: 900000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)

      h.check((await h.booted()) === 'onboarding', 'a new device opens on the first screen')
      await h.clickSelector('#view-onboarding .ob-lang [role="combobox"]')
      const picker = await firstList(h)
      h.log('first screen list: ' + JSON.stringify(picker))
      h.check(
        JSON.stringify(picker.rows.map((row) => [row.lang, row.text])) ===
          JSON.stringify(Object.entries(NAMES).map(([code, name]) => [code, name])),
        'every language, named in itself: ' + picker.rows.map((row) => row.text).join(', ')
      )
      h.check(
        picker.rows.every((row) => row.flag),
        'each with its flag (the SVG of Settings → Appearance)'
      )
      await h.key('#view-onboarding .ob-lang [role="combobox"]', 'Escape')
      await h.shot('onboarding-en')
      const pids = worker.pids()

      const layouts = { en: await firstLayout(h) }
      for (const code of OTHERS) {
        await mark(h)
        await h.pickLanguage(code)
        await h.until(
          (want) =>
            document.documentElement.lang === want &&
            !!document.querySelector('#view-onboarding .ob-first .ob-card'),
          `the first screen in ${code}`,
          { args: [code] }
        )
        h.check(await stillMarked(h), `${code}: in place, the window didn't load again`)
        layouts[code] = await firstLayout(h)
        if (code !== 'ar') await h.shot('onboarding-' + code)
      }
      for (const [code, layout] of Object.entries(layouts)) {
        h.log(`first screen in ${code}: ${JSON.stringify(layout)}`)
      }
      for (const code of OTHERS) {
        const moved = movedBoxes(layouts.en, layouts[code])
        h.check(
          moved.length === 0,
          `${NAMES[code]}: no box of the first screen moves or changes size` +
            (moved.length ? ` (${moved.join('; ')})` : '')
        )
      }

      const ar = dictionary('ar')
      await h.pickLanguage('ar')
      await h.expect(
        () =>
          document.documentElement.lang === 'ar' &&
          document.documentElement.dir === 'rtl' &&
          document.querySelector('#view-onboarding .ob-lang [role="combobox"]')?.value === 'ar' &&
          document
            .querySelector('#view-onboarding .ob-lang .capy-select__value')
            ?.getAttribute('lang') === 'ar',
        'the first screen is in Arabic, right to left'
      )
      await h.sleep(600)
      await h.shot('onboarding-ar-1')
      await assertDirection(h, 'rtl', 'the first screen')
      await h.clickSelector('#view-onboarding .ob-lang [role="combobox"]')
      const rtlList = await firstList(h)
      h.log('first screen list in Arabic: ' + JSON.stringify(rtlList))
      await h.shot('onboarding-ar-select-open')
      h.check(
        rtlList.under && rtlList.box.flagRight && rtlList.rows.every((row) => row.flagRight),
        'Arabic: the flags on the right of the names, the list by the box, as wide as it'
      )
      h.check(
        rtlList.rows.find((row) => row.lang === 'ar')?.selected === 'true',
        'Arabic: العربية is the one picked'
      )
      await h.key('#view-onboarding .ob-lang [role="combobox"]', 'Escape')
      await h.click(ar['Get started'], { within: '#view-onboarding' })
      await h.sleep(900)
      await h.shot('onboarding-ar-2')
      await assertDirection(h, 'rtl', 'the second screen')
      await h.js(() => location.reload())
      await h.booted()
      await h.until(
        () => !!document.querySelector('#view-onboarding .ob-lang [role="combobox"]'),
        'the first screen again'
      )
      await mark(h)
      await h.pickLanguage('en')
      await h.until(() => document.documentElement.lang === 'en', 'English again')
      h.check(await stillMarked(h), 'in place')
      h.check(
        (await h.js(() => document.documentElement.dir)) === 'ltr',
        'English again: dir is ltr'
      )

      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      for (const text of SAYS) await h.sendMessage(text)
      h.check(
        JSON.stringify(worker.pids()) === JSON.stringify(pids),
        `the worker has run all along (pid ${worker.pids()})`
      )

      await settings.open('Appearance')
      await h.expect(
        () => document.querySelectorAll('.lang-card .lang-option').length === 16,
        'a card a language'
      )
      await h.sleep(900)
      const panel = await h.js(() => {
        const card = (code) => document.querySelector(`.lang-option[data-code="${code}"]`)
        const rect = (el) => {
          const r = el.getBoundingClientRect()
          return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
        }
        return {
          title: document.querySelector('.lang-card__title')?.textContent,
          desc: document.querySelector('.lang-card__desc')?.textContent,
          auto: document.querySelector('.lang-auto')?.textContent.trim(),
          autoOn: document.querySelector('.lang-auto')?.getAttribute('aria-checked'),
          flags: document.querySelectorAll('.lang-option .lang-flag svg').length,
          names: ['en', 'pt-BR', 'es', 'ar'].map(
            (c) => card(c).querySelector('.lang-option__name').textContent
          ),
          lines: ['en', 'pt-BR', 'es', 'ar'].map(
            (c) => card(c).querySelector('.lang-option__sub').textContent
          ),
          latin: ['en', 'pt-BR', 'es', 'ar'].map(
            (c) => card(c).querySelector('.lang-option__latin')?.textContent ?? null
          ),
          tags: [...document.querySelectorAll('.lang-tag')].map((x) => x.textContent),
          picked: document.querySelector('.lang-option.is-picked')?.dataset.code,
          inUse: [...document.querySelectorAll('.lang-option.is-current')].map(
            (x) => x.dataset.code
          ),
          pill: window.getComputedStyle(card('en').querySelector('.chip--ok')).display,
          direction: document.querySelector('.lang-preview__dir')?.textContent,
          composer: document.querySelector('.lang-preview__input')?.textContent,
          send: document.querySelector('.lang-preview__send')?.textContent,
          rects: [...document.querySelectorAll('.lang-option, .lang-preview')].map(rect),
          grid: window.getComputedStyle(document.querySelector('.lang-grid')).gridTemplateColumns
        }
      })
      h.log('language panel: ' + JSON.stringify(panel))
      h.check(panel.title === 'Language', 'the panel is titled Language')
      h.check(
        panel.desc ===
          'Menus, buttons and system messages. What people write stays as they wrote it.',
        'its line is the mockup’s'
      )
      h.check(
        panel.auto === 'Match my computer' && panel.autoOn === 'false',
        'Match my computer is off'
      )
      h.check(panel.flags === 16, 'a flag each, drawn as SVG')
      h.check(
        JSON.stringify(panel.names) ===
          JSON.stringify(['English', 'Português', 'Español', 'العربية الفصحى']),
        'each language is named in itself (the Arabic card as the mockup writes it)'
      )
      h.check(
        JSON.stringify(panel.latin) ===
          JSON.stringify([null, 'Portuguese (Brazil)', 'Spanish', 'Arabic (MSA)']),
        'the English names beside the own names: ' + panel.latin.join(' | ')
      )
      h.check(
        JSON.stringify(panel.lines) ===
          JSON.stringify([
            'English · United States',
            'Portuguese · Brazil',
            'Spanish · Spain',
            'Arabic · Modern Standard'
          ]),
        'the muted lines: ' + panel.lines.join(' | ')
      )
      h.check(JSON.stringify(panel.tags) === '["Default","RTL"]', 'a Default tag and an RTL tag')
      h.check(panel.picked === 'en' && panel.inUse.join() === 'en', 'English is picked and In use')
      h.check(
        panel.direction === 'Left to right' &&
          panel.composer === 'Message this room' &&
          panel.send === 'Send',
        'the preview is an English composer, left to right'
      )
      const columns = panel.grid.split(' ').map((px) => Number.parseFloat(px))
      const total = columns.reduce((sum, px) => sum + px, 0) + 12 * (columns.length - 1)
      h.check(
        columns.length === 2 ? total >= 760 : columns.length === 1 && total < 760,
        `the cards go in ${columns.length} column(s) on a grid ${Math.round(total)} px wide`
      )
      await toCards(h)
      await h.shot('appearance-en')
      await h.clickSelector('.theme-card[data-theme="light"]')
      await h.until(() => document.documentElement.dataset.theme === 'light', 'the light theme')
      await h.sleep(400)
      await toCards(h)
      await h.shot('appearance-en-light')
      await h.clickSelector('.theme-card[data-theme="dark"]')
      await h.until(() => document.documentElement.dataset.theme === 'dark', 'the dark theme')

      await mark(h)
      await h.clickSelector('.lang-option[data-code="ar"]')
      const picked = await h.expect(() => {
        const rect = (el) => {
          const r = el.getBoundingClientRect()
          return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
        }
        return document.documentElement.lang === 'ar'
          ? {
              dir: document.querySelector('.lang-preview__composer').dir,
              page: document.documentElement.dir,
              composer: document.querySelector('.lang-preview__input').textContent,
              send: document.querySelector('.lang-preview__send').textContent,
              rects: [...document.querySelectorAll('.lang-option, .lang-preview')].map(rect),
              current: document.querySelector('.lang-option.is-current')?.dataset.code
            }
          : null
      }, 'Arabic, at once')
      h.check(await stillMarked(h), 'in place: the window did not load again')
      h.check(
        picked.dir === 'rtl' &&
          picked.page === 'rtl' &&
          picked.composer === ar['Message this room'] &&
          picked.send === ar.Send,
        `the page and the preview are Arabic and right to left ("${picked.composer}" / "${picked.send}")`
      )
      const sizes = (list) => list.map(([, , w, h_]) => [w, h_])
      h.log(`rects before ${JSON.stringify(panel.rects)} and after ${JSON.stringify(picked.rects)}`)
      h.check(
        JSON.stringify(sizes(picked.rects)) === JSON.stringify(sizes(panel.rects)),
        'no card and no preview changed size with the language'
      )
      h.check(picked.current === 'ar', 'Arabic is In use')
      await toCards(h)
      await h.shot('appearance-picked-ar')
      let current = 'ar'

      for (const code of [
        'es',
        'ar',
        ...OTHERS.filter((code) => !['es', 'ar'].includes(code)),
        'en'
      ]) {
        await switchTo(h, settings, current, code)
        current = code
        const words = dictionary(code)
        await assertLanguage(h, code, words, pids)
        await toCards(h)
        await h.shot(`appearance-${code}`)
        await shots(h, words, code, settings)
        await settings.open(words.Appearance)
      }

      await h.js(() => {
        Object.defineProperty(navigator, 'languages', {
          get: () => ['ar-SA', 'en-US'],
          configurable: true
        })
      })
      await h.clickSelector('.lang-auto')
      const auto = await h.expect(() => {
        const on = document.querySelector('.lang-auto')?.getAttribute('aria-checked') === 'true'
        return on
          ? {
              picked: document.querySelector('.lang-option.is-picked')?.dataset.code,
              saved: JSON.parse(localStorage.getItem('capy:settings')).languageAuto,
              dir: document.querySelector('.lang-preview__composer').dir
            }
          : null
      }, 'Match my computer turns on')
      h.check(
        auto.picked === 'ar' && auto.saved === true && auto.dir === 'rtl',
        'with it on, the computer’s language (Arabic) is picked and its preview shows'
      )
      await h.shot('appearance-match-computer')
      await h.clickSelector('.lang-option[data-code="pt-BR"]')
      await h.expect(
        () =>
          document.querySelector('.lang-auto')?.getAttribute('aria-checked') === 'false' &&
          document.querySelector('.lang-option.is-picked')?.dataset.code === 'pt-BR',
        'picking a card turns Match my computer off'
      )
      await h.clickSelector('.lang-option[data-code="en"]')
      await h.expect(() => document.documentElement.lang === 'en', 'English again, in place')
      h.check(await stillMarked(h), 'and the window never loaded again')
      await settings.close()
      h.signal('done')
    }
  }
}

function dictionary(code) {
  if (code === 'en') return new Proxy({}, { get: (_, key) => key })
  const app = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
  const file = path.join(app, 'renderer', 'js', 'i18n', code + '.js')
  const words = new Function(
    fs.readFileSync(file, 'utf8').replace(/^[\s\S]*?export default/, 'return ')
  )()
  return new Proxy(words, {
    get: (target, key) => (key in target ? [].concat(target[key])[0] : key)
  })
}

async function toCards(h) {
  await h.js(() =>
    document.querySelector('.lang-grid')?.scrollIntoView({ block: 'center', behavior: 'instant' })
  )
  await h.sleep(300)
}

async function firstLayout(h) {
  await h.js(() => document.fonts.ready.then(() => true))
  await h.sleep(900)
  return h.js(() => {
    const width = window.innerWidth
    const rtl = document.documentElement.dir === 'rtl'
    const box = (el) => {
      const r = el.getBoundingClientRect()
      return [rtl ? width - r.right : r.left, r.top, r.width, r.height].map(
        (n) => Math.round(n * 10) / 10
      )
    }
    const one = (selector) => {
      const el = document.querySelector('#view-onboarding ' + selector)
      return el && el.getClientRects().length > 0 ? box(el) : null
    }
    const all = (selector) =>
      [...document.querySelectorAll('#view-onboarding ' + selector)].map(box)
    return {
      window: [window.innerWidth, window.innerHeight],
      panel: one('.ob__panel'),
      count: one('.ob__pill'),
      companion: one('.ob__companion'),
      bubble: one('.ob__say'),
      quests: all('.ob-quest'),
      card: one('.ob-first .ob-card'),
      stepper: one('.ob-first .ob-stepper__count'),
      title: one('.ob-first .ob-card__title'),
      subtitle: one('.ob-first .ob-card__subtitle'),
      label: one('.ob-first .ob-card__label'),
      bullets: all('.ob-first .ob-bullets li'),
      legal: one('.ob-first .ob-legal'),
      buttons: all('.ob-first .actions--wizard button'),
      select: one('.ob-first .ob-lang [role="combobox"]')
    }
  })
}

function movedBoxes(base, other) {
  const moved = []
  const same = (a, b) =>
    Array.isArray(a) && Array.isArray(b) && a.length === b.length
      ? a.every((n, i) => (Array.isArray(n) ? same(n, b[i]) : Math.abs(n - b[i]) <= 0.5))
      : a === b
  for (const key of Object.keys(base)) {
    if (!same(base[key], other[key])) {
      moved.push(`${key}: ${JSON.stringify(base[key])} → ${JSON.stringify(other[key])}`)
    }
  }
  return moved
}

function firstList(h) {
  return h.until(() => {
    const box = document.querySelector('#view-onboarding .ob-lang [role="combobox"]')
    const list = document.getElementById(box?.getAttribute('aria-controls') || '')
    if (box?.getAttribute('aria-expanded') !== 'true' || !list) return null
    const right = (flag, name) =>
      !!flag && !!name && flag.getBoundingClientRect().left > name.getBoundingClientRect().left
    const b = box.getBoundingClientRect()
    const l = list.getBoundingClientRect()
    return {
      box: {
        flagRight: right(
          box.querySelector('.ob-lang__flag'),
          box.querySelector('.capy-select__value')
        )
      },
      rows: [...list.querySelectorAll('[role="option"]')].map((row) => {
        const flag = row.querySelector('.ob-lang__flag')
        return {
          lang: row.getAttribute('lang'),
          text: row.querySelector('.capy-select__option-label')?.textContent.trim(),
          selected: row.getAttribute('aria-selected'),
          flag: !!flag?.querySelector('svg.lang-flag__art'),
          flagRight: right(flag, row.querySelector('.capy-select__option-label'))
        }
      }),
      under:
        (l.top >= b.bottom || l.bottom <= b.top) &&
        Math.abs(l.left - b.left) <= 1 &&
        Math.abs(l.width - b.width) <= 1
    }
  }, "the first screen's list to open")
}

function mark(h) {
  return h.js(() => {
    window.__beforeReload = true
  })
}

function stillMarked(h) {
  return h.js(() => window.__beforeReload === true)
}

async function assertDirection(h, dir, where) {
  const seen = await h.js(() => ({
    dir: document.documentElement.dir,
    body: window.getComputedStyle(document.body).direction,
    wide: document.documentElement.scrollWidth - window.innerWidth,
    scrolled: document.scrollingElement.scrollLeft
  }))
  h.check(seen.dir === dir && seen.body === dir, `${where}: dir ${dir}`)
  h.check(seen.wide <= 1, `${where}: the page is not wider than the window (${seen.wide})`)
}

async function switchTo(h, settings, from, code) {
  const words = dictionary(from)
  await settings.open(words.Appearance)
  await mark(h)
  await h.clickSelector(`.lang-option[data-code="${code}"]`)
  await h.until(
    (want) =>
      document.getElementById('app')?.dataset.view === 'settings' &&
      document.documentElement.lang === want,
    `Settings → Appearance, in ${code}`,
    { ms: 60000, args: [code] }
  )
  h.check(await stillMarked(h), `${code}: in place, the window didn't load again`)
}

async function assertLanguage(h, code, words, pids) {
  const rtl = code === 'ar'
  const page = await h.js(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    heading: document.querySelector('#sidebar .side__heading span')?.textContent.trim(),
    current: document.querySelector('.lang-option.is-current')?.dataset.code,
    inUse: document.querySelector('.lang-option.is-current .chip--ok')?.textContent.trim(),
    title: document.querySelector('.lang-card__title')?.textContent,
    cards: [...document.querySelectorAll('.lang-option')].map((card) => {
      const latin = card.querySelector('.lang-option__latin')
      const name = card.querySelector('.lang-option__name')
      const art = card.querySelector('.lang-flag svg')
      return {
        code: card.dataset.code,
        latin: latin?.textContent ?? null,
        latinAttrs: latin ? [latin.lang, latin.dir] : null,
        nameAttrs: [name.lang, name.dir],
        flagLabel: art.getAttribute('aria-label'),
        flagSeal: !!art.querySelector('circle[stroke-dasharray]'),
        title: card.querySelector('.lang-option__title').getBoundingClientRect().width,
        box: card.getBoundingClientRect().width
      }
    }),
    auto: document.querySelector('.lang-auto__label')?.textContent,
    direction: document.querySelector('.lang-preview__dir')?.textContent,
    sidebar: (() => {
      const r = document.getElementById('sidebar')?.getBoundingClientRect()
      return r ? [r.left, r.right, window.innerWidth] : null
    })(),
    nav: (() => {
      const r = document.querySelector('.set-side')?.getBoundingClientRect()
      return r ? [r.left, r.right] : null
    })()
  }))
  h.log(`${code}: ${JSON.stringify(page)}`)
  h.check(
    page.lang === code && page.dir === (rtl ? 'rtl' : 'ltr'),
    `${code}: <html lang dir> = ${page.lang} ${page.dir}`
  )
  h.check(page.current === code, `${code} is the language in use`)
  h.check(page.heading === words.ROOMS, `${code}: the sidebar says "${page.heading}"`)
  h.check(
    page.title === words.Language && page.auto === words['Match my computer'],
    `${code}: the panel is in its words`
  )
  h.check(page.inUse === words['In use'], `${code}: "${page.inUse}" on the running card`)
  const byCode = Object.fromEntries(page.cards.map((card) => [card.code, card]))
  h.check(
    byCode.en.latin === null &&
      byCode['pt-BR'].latin === 'Portuguese (Brazil)' &&
      byCode.es.latin === 'Spanish' &&
      byCode.ar.latin === 'Arabic (MSA)',
    `${code}: the English names stay English`
  )
  h.check(
    byCode.ar.latinAttrs.join() === 'en,ltr' &&
      byCode.ar.nameAttrs.join() === 'ar,rtl' &&
      byCode.en.nameAttrs.join() === 'en,ltr',
    `${code}: lang and dir on the names (${JSON.stringify(page.cards.map((c) => c.nameAttrs))})`
  )
  h.check(
    byCode.ar.flagLabel === 'Arabic (Modern Standard)' &&
      byCode.ar.flagSeal &&
      byCode.en.flagLabel === null,
    `${code}: the Arabic flag is the Arab League's, labelled`
  )
  h.check(
    page.cards.every((card) => card.title <= card.box),
    `${code}: no title is wider than its card`
  )
  h.check(
    page.direction === words[rtl ? 'Right to left' : 'Left to right'],
    `${code}: the preview says ${page.direction}`
  )
  const [left, right] = page.nav || page.sidebar || [0, 0]
  const width = page.sidebar?.[2] || 1200
  if (rtl) {
    h.check(
      left > width / 2 && right >= width - 2,
      `ar: the sidebar is on the right (${left}-${right} of ${width})`
    )
  } else {
    h.check(left <= 2, `${code}: the sidebar is on the left`)
  }
  await assertDirection(h, rtl ? 'rtl' : 'ltr', code)
  h.check(
    JSON.stringify(worker.pids()) === JSON.stringify(pids),
    `${code}: the worker is the same (pid ${worker.pids()})`
  )
  const menu = await h.poll(() => {
    const labels = (Menu.getApplicationMenu()?.items || []).map((item) => item.label)
    return labels.includes(words.File) ? labels : null
  }, `the app menu in ${code}`)
  h.log(`${code} app menu: ${menu.join(', ')}`)
  h.check(
    [words.File, words.Edit, words.View, words.Window].every((label) => menu.includes(label)),
    `${code}: the app menu says ${menu.join(', ')}`
  )
}

async function shots(h, words, code, settings) {
  const wide = async (name) => {
    await h.sleep(500)
    const over = await h.js(() => document.documentElement.scrollWidth - window.innerWidth)
    h.check(over <= 1, `${code} ${name}: nothing wider than the window (${over})`)
  }
  await h.click(words['Notes & AI'], { within: '.set-side__nav' })
  await h.shot(`${code}-notes-ai`)
  await wide('notes-ai')
  await h.click(words['Audio & video'], { within: '.set-side__nav' })
  await h.shot(`${code}-audio-video`)
  await h.click(words['Privacy & security'], { within: '.set-side__nav' })
  await h.shot(`${code}-privacy`)
  await settings.close()
  await h.roomOpen(ROOM(h))
  await h.shot(`${code}-chat`)
  await wide('chat')
  if (code === 'ar') {
    const text = await h.js(() => {
      const out = {}
      const input = document.querySelector('#pane-chat .composer__input')
      out.composer = window.getComputedStyle(input).direction
      const bubbles = [
        ...document.querySelectorAll('#pane-chat .msg__text, #pane-chat .bubble__text')
      ]
      out.bubbles = bubbles
        .slice(-3)
        .map((b) => [
          b.textContent.slice(0, 20),
          window.getComputedStyle(b).direction,
          b.getAttribute('dir')
        ])
      return out
    })
    h.log('ar chat: ' + JSON.stringify(text))
    h.check(text.composer === 'rtl', 'ar: the composer types right to left')
  }
  const header = (label) => h.header(label)
  await header(words.Members)
  await h.shot(`${code}-members`)
  await wide('members')
  await header(words.Tasks)
  await h.shot(`${code}-tasks`)
  await header(words['Search and ask'])
  await h.shot(`${code}-search`)
  await header(words['Search and ask'])
  await header(words['Schedule a meeting'])
  await h.until(() => !!document.querySelector('.sched-dialog'), 'the schedule dialog')
  await h.clickSelector('.sched-dialog .sched-template[data-template="standup"]')
  await h.shot(`${code}-schedule`)
  await wide('schedule')
  await h.key('.sched-dialog', 'Escape')
  await h.clickSelector('#sidebar .side__upcoming')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'upcoming', 'Upcoming')
  await h.shot(`${code}-upcoming`)
  await wide('upcoming')
  await h.openRoom(ROOM(h))
  await header(words['Start voice call'])
  await h.until(() => !!document.querySelector('#pane .lobby'), 'the lobby')
  await h.sleep(1500)
  await h.shot(`${code}-lobby`)
  await wide('lobby')
  await h.clickSelector('#pane .call__header .call__chat')
  await h.until(() => document.getElementById('pane')?.dataset.pane === 'chat', 'back to the room')
}
