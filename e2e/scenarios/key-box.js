const ROOM = (h) => `Key box ${h.tag}`
const HELLO = 'Bruno here, about to go away'
const AWAY = (h) => `Written while Bruno was away ${h.tag}`

async function untilMirrored(h, what) {
  const ask = () =>
    window.bridge.writeWorkerIPC('/workers/main.js', JSON.stringify({ type: 'get-blind-peers' }))
  await h.poll(
    async () => {
      const last = h.worker.messages.filter((m) => m.type === 'blind-peers').pop()
      const peer = last?.peers?.[0]
      if (peer?.connected && peer.bytes > 0 && peer.mirrored === peer.bytes) return true
      await h.js(ask)
      return false
    },
    what,
    180000,
    1000
  )
  h.check(true, what)
}

function readable(text) {
  const bubbles = [...document.querySelectorAll('#pane-chat .bubble[data-id]')]
  const shown = bubbles.some((el) => el.querySelector('.bubble__text')?.textContent.trim() === text)
  return shown && !bubbles.some((el) => /Waiting for this message/.test(el.textContent))
}

function deleted(text) {
  const bubbles = [...document.querySelectorAll('#pane-chat .bubble[data-id]')]
  if (bubbles.some((el) => el.textContent.includes(text))) return false
  return bubbles.some((el) => /Message deleted/.test(el.textContent))
}

async function deleteMessage(h, text) {
  await h.until(
    (want) => {
      const bubble = [...document.querySelectorAll('#pane-chat .bubble[data-id]')].find(
        (el) => el.querySelector('.bubble__text')?.textContent.trim() === want
      )
      if (!bubble) return false
      bubble.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }))
      const more = document.querySelector('#pane-chat .bubble-actions button[aria-label="More"]')
      if (!more || more.hidden) return false
      more.click()
      return true
    },
    `the More button on "${text}"`,
    { args: [text] }
  )
  await h.click('Delete for everyone', { within: '.menu' })
  await h.click('Delete for everyone', { within: '.modal-dialog' })
}

module.exports = {
  order: 15,
  plan: [['a', 'b'], ['a-writes'], ['b-back'], ['a-deletes', 'b-sees']],
  timeout: 360000,
  speech: false,
  async before(ctx) {
    const blind = ctx.spawn('blind', process.execPath, ['scripts/blind-peer.js', ctx.work + '/bp'])
    const [, key] = await ctx.line(blind, /Listening at (\S+)/, 60000)
    ctx.log('blind peer', key)
    ctx.flags.push('--blind-peer-key', key)
  },
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await h.shareInvite(ROOM(h))
      await h.expectMessage(HELLO, 180000)
      await untilMirrored(h, "the blind peer holds ana's room")
      h.signal('a-ready')
      await h.untilFile('b-gone')
    },
    async b(h) {
      await h.signUp(`Bruno ${h.tag}`, { look: 2 })
      await h.joinRoom(await h.untilFile('invite'), ROOM(h))
      await h.sendMessage(HELLO)
      await untilMirrored(h, "the blind peer holds bruno's room and keys core")
      await h.untilFile('a-ready')
      h.signal('b-gone')
    },

    async 'a-writes'(h) {
      await h.booted()
      await h.openRoom(ROOM(h))
      await h.sendMessage(AWAY(h))
      await untilMirrored(h, 'the blind peer holds the message and its copies')
    },

    async 'b-back'(h) {
      await h.booted()
      await h.openRoom(ROOM(h))
      await h.expect(readable, 'bruno reads what ana wrote while he was away, ana offline', {
        ms: 180000,
        args: [AWAY(h)]
      })
    },

    async 'a-deletes'(h) {
      await h.booted()
      await h.openRoom(ROOM(h))
      await h.untilMessage(AWAY(h))
      await h.untilFile('b-open')
      await deleteMessage(h, AWAY(h))
      await h.expect(deleted, 'ana sees "Message deleted"', { ms: 60000, args: [AWAY(h)] })
      await h.untilFile('b-saw')
    },
    async 'b-sees'(h) {
      await h.booted()
      await h.openRoom(ROOM(h))
      await h.untilMessage(AWAY(h))
      h.signal('b-open')
      await h.expect(deleted, 'bruno sees "Message deleted" too', {
        ms: 120000,
        args: [AWAY(h)]
      })
      h.signal('b-saw')
    }
  }
}
