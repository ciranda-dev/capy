const { ipcMain } = require('electron')

const UNREACHABLE = ['203.0.113.11:49742', '198.51.100.7:49742', '198.51.100.8:49742']
const MORE = ['192.0.2.21:49742', '192.0.2.22:49742', '203.0.113.40:49742', '203.0.113.41:49742']

module.exports = {
  order: 63,
  plan: [['a'], ['a-again']],
  timeout: 360000,
  speech: false,
  async before(ctx) {
    // a free port the system picks, never a guessed one
    const node = ctx.spawn('bootstrap', process.execPath, [
      '-e',
      "const DHT = require('hyperdht'); const node = new DHT({ ephemeral: false, firewalled: false, bootstrap: [], port: 0, host: '127.0.0.1' }); node.fullyBootstrapped().then(() => console.log('bootstrap at 127.0.0.1:' + node.address().port))"
    ])
    const [, at] = await ctx.line(node, /bootstrap at (\S+)/, 60000)
    ctx.env.CAPY_E2E_BOOTSTRAP = at
    ctx.log('a HyperDHT bootstrap node at ' + at)
  },
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      const local = process.env.CAPY_E2E_BOOTSTRAP
      h.win.setContentSize(1280, 900)
      await h.signUp(`Ana ${h.tag}`)
      await settings.open('Network')
      const card = '.net-advanced'
      await h.expect((sel) => !document.querySelector(sel)?.hidden, 'the Advanced network card', {
        args: [card]
      })
      h.check(
        await h.js(() => {
          const cards = [...document.querySelector('.net-panel').children]
          const advanced = document.querySelector('.net-advanced')
          return cards.indexOf(advanced) === cards.indexOf(document.querySelector('.net-card')) + 1
        }),
        'under the Connection card'
      )
      h.check(
        (await h.js(() =>
          [...document.querySelectorAll('.net-mode')]
            .map((mode) => mode.getAttribute('aria-disabled'))
            .join()
        )) === 'false,true,false',
        'no nodes: the private DHT can’t be chosen, the others can'
      )
      await shot(h, 'empty-dark')

      await h.type('#net-node-input', '203.0.113.10')
      await h.click('Add', { within: card })
      await h.expect(
        () => document.querySelector('#net-node-hint.is-invalid')?.textContent,
        'the field says it isn’t an address'
      )
      await shot(h, 'invalid-dark')

      await h.type('#net-node-input', local)
      await h.click('Add', { within: card })
      await toast(h, 'Node added')
      await h.expect(
        (node) => document.querySelector(`.net-node-row[data-node="${node}"]`),
        'its row',
        { args: [local] }
      )
      await h.clickSelector(`.net-node-row[data-node="${local}"] .btn:not(.btn--danger)`)
      const reach = await h.expect(
        (node) => {
          const text = document.querySelector(`.net-node-row[data-node="${node}"] .chip`)
          return /^Reachable · \d+ ms$/.test(text?.textContent) ? text.textContent : null
        },
        'the local node answers its test',
        { args: [local], ms: 60000 }
      )
      h.log(reach)
      await h.expect(
        () => !document.querySelector('.net-restart').hidden,
        'Restart Capy to use the new network.'
      )
      await shot(h, 'one-node-dark')

      await h.type('#net-node-input', 'public ' + [...UNREACHABLE, ...MORE].join(' '))
      await h.click('Add', { within: card })
      await h.expect(
        () => document.querySelectorAll('.net-node-row').length === 8,
        'eight nodes listed'
      )
      await h.clickSelector(`.net-node-row[data-node="${UNREACHABLE[0]}"] .btn:not(.btn--danger)`)
      await h.expect(
        (node) =>
          document.querySelector(`.net-node-row[data-node="${node}"] .chip`)?.textContent ===
          'Unreachable',
        'a node nobody runs is Unreachable',
        { args: [UNREACHABLE[0]], ms: 60000 }
      )
      await shot(h, 'many-dark')

      await h.click('Private DHT only', { within: card })
      await h.expect(
        () => document.querySelector('dialog.set-modal .set-modal__title')?.textContent,
        'the confirm'
      )
      await h.sleep(300)
      await h.shot('private-confirm-dark')
      await h.click('Use private DHT only', { within: 'dialog.set-modal' })
      await toast(h, 'Saved')
      await h.expect(
        () => document.querySelectorAll('.net-mode')[1]?.getAttribute('aria-checked') === 'true',
        'Private DHT only is the mode'
      )
      await shot(h, 'private-dark', '.net-modes')

      await h.clickSelector(`.net-node-row[data-node="${MORE[3]}"] .btn--danger`)
      await h.expect(
        (node) =>
          document.querySelector('dialog.set-modal .set-modal__value')?.textContent === node,
        'the confirm names the node',
        { args: [MORE[3]] }
      )
      await h.sleep(300)
      await h.shot('remove-confirm-dark')
      await h.click('Remove node', { within: 'dialog.set-modal' })
      await toast(h, 'Node removed')
      await h.expect(
        () => document.querySelectorAll('.net-node-row').length === 7,
        'seven nodes left'
      )

      let relaunched = 0
      ipcMain.removeHandler('app:relaunch')
      ipcMain.handle('app:relaunch', () => ++relaunched > 0)
      await shot(h, 'restart-dark', '.net-restart')
      await h.click('Restart now', { within: card })
      await h.poll(() => relaunched === 1, 'main’s relaunch, once')
      h.check(true, 'Restart now asks main to relaunch')

      await settings.close()
      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="light"]')
      await h.until(() => document.documentElement.dataset.theme === 'light', 'light')
      await settings.close()
      await settings.open('Network')
      await shot(h, 'many-light')
      await shot(h, 'private-light', '.net-modes')

      await settings.close()
      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="dark"]')
      await h.clickSelector('.lang-option[data-code="ar"]')
      await h.until(() => document.documentElement.lang === 'ar', 'the page speaks Arabic')
      await settings.close()
      await settings.open('الشبكة')
      await h.expect(
        () =>
          document.querySelector('.net-advanced .set-card__title')?.textContent ===
          'الشبكة المتقدمة',
        'the card in Arabic'
      )
      await shot(h, 'many-ar-dark')
      await shot(h, 'private-ar-dark', '.net-modes')

      await h.click('المظهر', { within: '.set-side__nav' })
      await h.clickSelector('.lang-option[data-code="en"]')
      await h.until(() => document.documentElement.lang === 'en', 'English again')
      await settings.close()
      await settings.open('Network')
      h.win.setContentSize(760, 560)
      await h.sleep(500)
      await shot(h, 'small-dark')
      await shot(h, 'small-modes-dark', '.net-modes')
      h.win.setContentSize(1280, 900)
      h.signal('a-done')
    },
    async 'a-again'(h) {
      const settings = require('../lib/settings')(h)
      h.win.setContentSize(1280, 900)
      await h.booted()
      await settings.open('Network')
      const told = await h.waitMessage(
        'bootstrap',
        (m) => m.active?.mode === 'private' && m.active.nodes.length === 7,
        120000,
        'the swarm started from the seven nodes alone'
      )
      h.check(told.restart === false, 'what runs is what is saved')
      await h.expect(
        () =>
          !document.querySelector('.net-advanced')?.hidden &&
          document.querySelector('.net-restart')?.hidden,
        'no restart line after the restart'
      )
      await shot(h, 'after-restart-dark')
      for (const node of told.nodes) {
        await h.clickSelector(`.net-node-row[data-node="${node}"] .btn--danger`)
        await h.click('Remove node', { within: 'dialog.set-modal' })
        await h.until(
          (gone) => !document.querySelector(`.net-node-row[data-node="${gone}"]`),
          'removed',
          { args: [node] }
        )
      }
      await h.expect(
        () =>
          document.querySelectorAll('.net-mode')[0]?.getAttribute('aria-checked') === 'true' &&
          document.querySelectorAll('.net-mode')[1]?.getAttribute('aria-disabled') === 'true',
        'no nodes left: public again, the private DHT off'
      )
    }
  }
}

async function shot(h, name, selector = '.net-advanced') {
  await h.js((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'start' }), selector)
  await h.sleep(400)
  return h.shot(name)
}

async function toast(h, text) {
  await h.expect((want) => document.getElementById('toasts')?.textContent.includes(want), text, {
    args: [text],
    every: 50
  })
}
