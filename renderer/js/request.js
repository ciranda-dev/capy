import * as bus from './bus.js'
import { t } from './i18n.js'

export function request(type, payload, replyType, match = () => true, ms = 30000) {
  return new Promise((resolve, reject) => {
    let timer = null
    const offs = []
    const settle = (fn, value) => {
      clearTimeout(timer)
      for (const off of offs) off()
      fn(value)
    }
    offs.push(
      bus.on(replyType, (message) => {
        let matched = false
        try {
          matched = message.roomId === payload.roomId && match(message)
        } catch {}
        if (matched) settle(resolve, message)
      }),
      bus.on('error', (message) => {
        if (message.request === type && message.roomId === payload.roomId) {
          const said = typeof message.message === 'string' ? message.message.slice(0, 300) : ''
          const err = new Error(said ? t(said) : t('Something went wrong. Try again.'))
          settle(reject, Object.assign(err, { said }))
        }
      })
    )
    timer = setTimeout(() => settle(reject, new Error(t('The room did not answer'))), ms)
    bus.send(type, payload)
  })
}
