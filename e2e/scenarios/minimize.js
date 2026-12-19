const { file } = require('../fixtures/paths')

const ROOM = (h) => `Minimize ${h.tag}`
const ANA = (h) => `Ana ${h.tag}`
const BRUNO = (h) => `Bruno ${h.tag}`
const PAGES = 8

function chip() {
  const el = document.querySelector('#pane-call .call__header .shelf-chip[data-guest^="deck:"]')
  if (!el) return null
  const text = (selector) => el.querySelector(selector)?.textContent.trim() || ''
  return {
    who: text('.shelf-chip__who'),
    page: text('.shelf-chip__page'),
    fresh: el.classList.contains('is-new') && !!el.querySelector('.shelf-chip__new'),
    kept: el.classList.contains('shelf-chip--kept'),
    label: el.getAttribute('aria-label'),
    show: text('.shelf-chip__show'),
    focused: document.activeElement === el.querySelector('.shelf-chip__show')
  }
}

function stage() {
  const pane = document.querySelector('#pane-call')
  return {
    deck: !!pane?.querySelector('.call__tile--deck'),
    main: !!pane?.querySelector('.call__pinned .call__main .call__tile--deck'),
    grid: !!pane?.querySelector('.call__grid'),
    page: Number(pane?.querySelector('.call__tile--deck .deck__page')?.dataset.page || 0),
    count: pane?.querySelector('.call__tile--deck .deck__count')?.textContent.trim() || ''
  }
}

module.exports = {
  order: 53,
  plan: [['a', 'b']],
  timeout: 420000,
  roles: {
    async a(h) {
      await h.signUp(ANA(h))
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.untilFile('joined-room')
      await h.startCall()
      h.signal('calling')
      await h.untilFile('b-in-call')
      h.fakeOpenDialog(file('deck'))

      h.win.show()
      await h.openShare('pdf')
      await h.expect(
        (pages) =>
          document
            .querySelector('#pane-call .call__tile--deck .deck__count')
            ?.textContent.trim() === `1 / ${pages}`,
        'my presentation is on my stage, page 1',
        { args: [PAGES], ms: 60000 }
      )
      h.check(
        await h.js(() => !document.querySelector('#pane-call .call__tile--deck .call__min')),
        'my own presentation has no Minimize'
      )
      h.signal('presenting')

      await h.untilFile('b-folded')
      await h.clickSelector('#pane-call .deck__nav[data-act=next]')
      await h.expect(
        (pages) =>
          document
            .querySelector('#pane-call .call__tile--deck .deck__count')
            ?.textContent.trim() === `2 / ${pages}`,
        'my page 2',
        { args: [PAGES] }
      )
      h.signal('turned-2')

      await h.untilFile('b-done')
      h.check(
        await h.js(
          () =>
            !document.querySelector('#pane-call .shelf-chip') &&
            !document.querySelector('#pane-call .call__min')
        ),
        'the presenter sees nothing of it: no chip, no Minimize'
      )
      await h.shot('presenter')
      await h.leaveCall('End call for everyone')
    },

    async b(h) {
      await h.signUp(BRUNO(h), { look: 4 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      h.signal('joined-room')
      await h.untilFile('calling')
      await h.answerRing()
      h.signal('b-in-call')
      await h.untilFile('presenting')

      await h.expect(
        () =>
          !!document.querySelector(
            '#pane-call .call__pinned .call__main .call__tile--deck .call__min'
          ),
        "ana's presentation takes my stage, with Minimize",
        { ms: 60000 }
      )
      h.check(
        (await h.js(() =>
          document
            .querySelector('#pane-call .call__tile--deck .call__min')
            .getAttribute('aria-label')
        )) === 'Minimize to the header',
        'Minimize is named for where it goes'
      )
      await h.shot('on-stage')

      await h.clickSelector('#pane-call .call__tile--deck .call__min')
      await h.expect(
        () => !document.querySelector('#pane-call .call__tile--deck'),
        'the tile left my stage'
      )
      const folded = await h.until(chip, 'the chip in the header')
      h.check(folded.who === `${ANA(h)} is presenting`, `the chip says "${folded.who}"`)
      h.check(folded.page === `1 / ${PAGES}`, `with her page (${folded.page})`)
      h.check(folded.show === 'Show' && folded.focused, 'Show has the keyboard')
      h.check(!folded.fresh && !folded.kept, 'nothing new, nothing kept yet')
      h.check((await h.js(stage)).grid, 'the stage is the people again')
      await h.shot('folded')
      h.signal('b-folded')

      await h.untilFile('turned-2')
      const moved = await h.until(
        (pages) => {
          const el = document.querySelector('#pane-call .call__header .shelf-chip')
          if (el?.querySelector('.shelf-chip__page')?.textContent.trim() !== `2 / ${pages}`) {
            return null
          }
          return {
            fresh: el.classList.contains('is-new') && !!el.querySelector('.shelf-chip__new')
          }
        },
        'the chip on page 2',
        { args: [PAGES], ms: 60000 }
      )
      h.check(moved.fresh, 'the chip has the dot of something new')
      const still = await h.js(stage)
      h.check(!still.deck && still.grid, 'my stage stayed minimized through her page turn')
      h.check(/Page 2 of 8/.test((await h.js(chip)).label), 'the chip is named with the page')
      await h.shot('new-page')
      await h.js(() =>
        document
          .querySelector('#pane-call .shelf-chip')
          .dispatchEvent(new window.MouseEvent('mouseenter'))
      )
      await h.expect(
        () => !document.querySelector('#pane-call .shelf-chip.is-new'),
        'the dot goes once the chip is looked at'
      )

      await h.clickSelector('#pane-call .shelf-chip__show')
      const shown = await h.until(() => {
        const pane = document.querySelector('#pane-call')
        const main = !!pane.querySelector('.call__pinned .call__main .call__tile--deck')
        if (!main || pane.querySelector('.shelf-chip')) return null
        return {
          count: pane.querySelector('.call__tile--deck .deck__count')?.textContent.trim(),
          focused: !!document.activeElement?.classList.contains('call__min')
        }
      }, 'the presentation back on my stage')
      h.check(shown.count === `2 / ${PAGES}`, `on her page (${shown.count})`)
      h.check(shown.focused, 'the keyboard is on Minimize')

      await h.key('#pane-call .call__tile--deck .deck', 'Escape')
      await h.expect(
        () =>
          !document.querySelector('#pane-call .call__tile--deck') &&
          !!document.querySelector('#pane-call .shelf-chip.shelf-chip--kept'),
        'Esc on the tile minimized it, and the chip is dashed: her shares stay minimized'
      )
      await h.expect(
        () => /now stay minimized/.test(document.getElementById('toasts')?.textContent || ''),
        'the toast says it once, with Undo'
      )
      h.check(
        await h.js(() =>
          /Undo/.test(document.querySelector('#toasts .toast__action')?.textContent)
        ),
        'Undo is on the toast'
      )
      const keptChip = await h.js(chip)
      h.check(
        keptChip.who === `${ANA(h)}’s shares stay minimized`,
        `the chip says "${keptChip.who}"`
      )
      await h.shot('kept')

      await h.key('body', 'M', { metaKey: true, shiftKey: true, code: 'KeyM' })
      await h.expect(
        () => !!document.querySelector('#pane-call .call__pinned .call__main .call__tile--deck'),
        'Cmd+Shift+M shows it'
      )
      await h.key('body', 'M', { metaKey: true, shiftKey: true, code: 'KeyM' })
      await h.expect(
        () =>
          !document.querySelector('#pane-call .call__tile--deck') &&
          !!document.querySelector('#pane-call .shelf-chip'),
        'and minimizes it'
      )

      await h.clickSelector('#pane-call .shelf-chip__more')
      const menu = await h.until(() => {
        const box = document.querySelector('.menu .shelf-menu__keep')
        if (!box) return null
        return {
          show: document.querySelector('.menu .shelf-menu__show')?.textContent.trim(),
          checked: box.getAttribute('aria-checked'),
          note: document.querySelector('.menu .menu__note')?.textContent.trim()
        }
      }, "the chip's menu")
      h.check(
        /Show it on my stage/.test(menu.show) && /⇧M|Shift\+M/.test(menu.show),
        `the menu's first row: ${menu.show}`
      )
      h.check(menu.checked === 'true', 'the box is on')
      h.check(menu.note === 'Something new from someone else still opens once.', 'the rule is said')
      await h.shot('menu')
      await h.clickSelector('.menu .shelf-menu__keep')
      await h.expect(() => {
        const el = document.querySelector('#pane-call .shelf-chip')
        return !!el && !el.classList.contains('shelf-chip--kept')
      }, 'cleared by hand: the chip is no longer dashed')
      h.signal('b-done')
      await h.until(
        () => document.getElementById('pane')?.dataset.pane !== 'call',
        'the call to end',
        60000
      )
    }
  }
}
