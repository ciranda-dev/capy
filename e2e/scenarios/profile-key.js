const flows = require('../lib/flows')

module.exports = {
  order: 16,
  simple: true,
  plan: [['a']],
  timeout: 240000,
  speech: false,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      const { me } = await h.waitMessage('identity', (m) => m.me?.key)
      const version = await h.js(() => window.bridge.pkg().version)
      const footer = `#${me.tag} · v${version}`
      await h.until(
        (text) => document.querySelector('#sidebar .side__me-meta')?.textContent === text,
        `your short key and the version under your name (${footer})`,
        { args: [footer] }
      )

      await flows.openSettings(h, 'Profile')
      const shown = await h.expect(() => {
        const card = document.querySelector('.profile-keycard')
        const title = card?.querySelector('.set-card__header')
        const key = card?.querySelector('.profile-key')
        if (!title || !key?.textContent) return null
        const seen = (el) => !!el && el.getBoundingClientRect().height > 0
        return {
          title: seen(title) && title.textContent.includes('Your key'),
          copy: seen(title.querySelector('button')),
          key: seen(key) && key.textContent.replace(/\s/g, '')
        }
      }, 'the Your key card in Settings → Profile')
      h.check(shown.title && shown.copy, 'Your key, with its copy button, in Settings → Profile')
      h.check(shown.key === me.key, 'and the whole key under it')
    }
  }
}
