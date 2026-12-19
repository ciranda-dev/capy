module.exports = function calls(h) {
  const { js, until, expect, click, clickSelector } = h

  async function lobbyReady(ms = 30000) {
    await until(
      () => {
        const join = document.querySelector('#pane .lobby__join')
        const meter = document.querySelector('#pane .lobby__meter-text')?.textContent || ''
        return !!join && !join.disabled && meter !== '' && !/Opening your microphone/.test(meter)
      },
      'the lobby with its microphone open',
      ms
    )
  }

  async function joinFromLobby(ms = 30000) {
    await lobbyReady(ms)
    await clickSelector('#pane .lobby__join')
    await inCall(ms)
  }

  async function inCall(ms = 30000) {
    await until(
      () =>
        document.getElementById('pane')?.dataset.pane === 'call' &&
        !!document.querySelector('#pane .call__tile.is-me') &&
        !document.querySelector('#pane .lobby'),
      'the call screen',
      ms
    )
  }

  async function start(ms = 30000) {
    await click('Start voice call', { within: '#pane-chat .chat-header' })
    await joinFromLobby(ms)
    h.check(true, 'started the call from the lobby')
  }

  async function joinFromHeader(ms = 30000) {
    await clickSelector('#pane-chat .chat-header button.join-call:not([hidden])', { timeout: ms })
    await joinFromLobby(ms)
  }

  async function joinFromRing(ms = 60000) {
    await clickSelector('.ring:not([hidden]) .ring__btn--join', { timeout: ms })
    await joinFromLobby()
  }

  function tiles() {
    return js(() => document.querySelectorAll('#pane .call__tile[data-tile^="person:"]').length)
  }

  function untilTiles(n, what = `${n} people on the stage`, ms = 60000) {
    return until(
      (want) =>
        document.querySelectorAll('#pane .call__tile[data-tile^="person:"]').length === want,
      what,
      { ms, args: [n] }
    )
  }

  function record() {
    return js(() => {
      if (window.__e2e) return true
      const seen = { toasts: [], floats: [], captions: [] }
      window.__e2e = seen
      const text = (el) => (el?.textContent || '').trim()
      const take = (node) => {
        if (!(node instanceof window.Element)) return
        const all = (sel) => [...(node.matches(sel) ? [node] : []), ...node.querySelectorAll(sel)]
        for (const el of all('.toast')) seen.toasts.push(text(el))
        for (const el of all('.call-float')) {
          seen.floats.push({
            emoji: text(el.querySelector('.call-float__emoji')),
            who: text(el.querySelector('.call-float__who'))
          })
        }
        for (const el of all('.call-caption')) {
          const who = text(el.querySelector('.call-caption__who'))
          const line = {
            key: el.dataset.caption,
            who,
            text: text(el.querySelector('.call-caption__text')).slice(who.length).trim(),
            said: text(el.querySelector('.call-caption__said')),
            translated: el.classList.contains('is-translated')
          }
          const last = seen.captions[seen.captions.length - 1]
          if (!last || last.key !== line.key || last.text !== line.text) seen.captions.push(line)
        }
      }
      new window.MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes) take(node)
      }).observe(document.body, { childList: true, subtree: true })
      return true
    })
  }

  function expectToast(source, what, ms = 30000) {
    return expect(
      (src) => (window.__e2e?.toasts || []).find((line) => new RegExp(src, 'i').test(line)),
      what,
      { ms, args: [source] }
    )
  }

  const tab = (id) => h.panelTab(id)

  async function ownerAction(name, item) {
    await until(
      (who) => {
        const tile = [...document.querySelectorAll('#pane .call__tile[data-tile^="person:"]')].find(
          (el) => el.querySelector('.call__name')?.textContent.includes(who)
        )
        const more = tile?.querySelector('.call__more')
        if (!more) return false
        more.click()
        return !!document.querySelector('.menu')
      },
      `the owner's menu on ${name}'s tile`,
      { args: [name] }
    )
    await click(item, { within: '.menu' })
  }

  return {
    openShare: h.openShare,
    openMore: h.openMore,
    menuState: h.menuState,
    lobbyReady,
    joinFromLobby,
    inCall,
    start,
    joinFromHeader,
    joinFromRing,
    tiles,
    untilTiles,
    record,
    expectToast,
    tab,
    ownerAction
  }
}
