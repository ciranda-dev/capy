import * as bus from './bus.js'
import * as router from './router.js'
import * as i18n from './i18n.js'
import { attempt } from './safe.js'

const bridge = window.bridge

let identity = null
bus.on('identity', (message) => (identity = message))

export async function start(slots) {
  const url = await bridge.extension()
  if (!url) return
  const { mount } = await import(url)
  const view = mount({
    slots,
    send: bus.send,
    on: bus.on,
    once: bus.once,
    identity: () => identity,
    lang: () => i18n.lang,
    rtl: () => i18n.rtl,
    onLanguage: i18n.onLanguage,
    open: (opts) => router.go('extension', opts),
    close: () => router.go('main')
  })
  router.register('extension', {
    show: (opts) => attempt(() => view.show(opts)),
    hide: () => attempt(() => view.hide())
  })
}
