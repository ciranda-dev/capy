const fs = require('fs')
const path = require('path')

const APP = process.env.CAPY_E2E_APP || path.join(__dirname, '..', '..')
const INSTALLED = fs.existsSync(path.join(APP, 'node_modules', 'capy-enterprise', 'package.json'))

module.exports = {
  order: 64,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      const url = await h.js(() => window.bridge.extension())
      h.log('installed: ' + INSTALLED + ', entry: ' + url)

      if (!INSTALLED) {
        h.check(url === null, 'no extension without the package')
        await new Promise((resolve) => setTimeout(resolve, 3000))
        h.check(
          await h.js(() =>
            ['side-extension', 'rail-extension', 'view-extension'].every(
              (id) => document.getElementById(id).childNodes.length === 0
            )
          ),
          'its places stay empty'
        )
        h.check(
          await h.js(
            () =>
              window.getComputedStyle(document.getElementById('side-extension')).display === 'none'
          ),
          'and take no room in the sidebar'
        )
        await h.shot('without')
        return
      }

      h.check(/\/ui\/index\.js$/.test(url), 'the package’s ui entry')
      const outside = await h.js(async (entry) => {
        try {
          await import(new URL('../package.json', entry).href)
          return 'loaded'
        } catch (err) {
          return String(err.message)
        }
      }, url)
      h.check(
        /Failed to fetch/i.test(outside),
        'a file of the package outside ui/ is refused: ' + outside
      )

      const offered = () =>
        ['Create an organisation', 'Join an organisation'].every((label) =>
          [...document.querySelectorAll('.menu__item')].some((item) =>
            item.textContent.includes(label)
          )
        )
      await h.clickSelector('#sidebar .side__new')
      await h.expect(offered, 'the new room menu offers Create and Join an organisation')
      await h.shot('with-dark-menu')
      await h.key('.menu', 'Escape')
      h.check(
        await h.js(
          () =>
            document.getElementById('side-extension').childNodes.length === 0 &&
            window.getComputedStyle(document.getElementById('side-extension')).display === 'none'
        ),
        'in no organisation the sidebar shows nothing of it'
      )
      await settings.open('Profile')
      h.check(
        await h.js(() =>
          [...document.querySelectorAll('.set-nav')].every(
            (row) =>
              row.querySelector('.set-nav__name')?.textContent !== 'Organisations' ||
              row.closest('[hidden]')
          )
        ),
        'nor does Settings'
      )

      await settings.open('Appearance')
      await h.clickSelector('.theme-card[data-theme="light"]')
      await settings.close()
      await h.clickSelector('#sidebar .side__new')
      await h.expect(offered, 'in light too')
      await h.shot('with-light-menu')
      await h.key('.menu', 'Escape')

      await settings.open('Appearance')
      await h.clickSelector('.lang-option[data-code="ar"]')
      await h.expect(() => document.documentElement.dir === 'rtl', 'Arabic, right to left')
      await h.clickSelector('.set-side__back')
      await h.expect(() => document.getElementById('app')?.dataset.view === 'main', 'back')
      await new Promise((resolve) => setTimeout(resolve, 1000))
      await h.clickSelector('#sidebar .side__new')
      await new Promise((resolve) => setTimeout(resolve, 500))
      await h.shot('with-ar-menu')
      await h.key('.menu', 'Escape')

      const bounds = h.win.getBounds()
      h.win.setBounds({ ...bounds, width: 720, height: 640 })
      await new Promise((resolve) => setTimeout(resolve, 1000))
      await h.shot('with-small')
      h.win.setBounds(bounds)
    }
  }
}
