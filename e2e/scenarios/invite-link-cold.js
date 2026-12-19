// A capy:// invite link with Capy closed: the system starts Capy with the link as its argument
// (Windows' and Linux's [link]; a Mac's open-url comes the same way to main). The app opens signed
// out, nothing shows until ana has signed up, then the Join dialog has the link's invite with Join
// on, and nothing is joined until she presses it
const INVITE = 'y'.repeat(53) + 'b'.repeat(53) // 106 characters of z32: an invite by its form

module.exports = {
  order: 14,
  plan: [['a']],
  timeout: 180000,
  speech: false,
  before(ctx) {
    ctx.flags.push('capy://join/' + INVITE)
  },
  roles: {
    async a(h) {
      await h.booted()
      await h.sleep(1500)
      h.check(
        await h.js(
          () => !document.getElementById('join-invite') && !!document.querySelector('.ob-card')
        ),
        'signed out, the link opens nothing yet'
      )
      await h.signUp(`Ana ${h.tag}`)
      const asked = h.worker.messages.length
      await h.expect(
        (want) => {
          const input = document.getElementById('join-invite')
          const join = document.querySelector('.modal-dialog button[type=submit]')
          return input?.value === want && join && !join.disabled
        },
        'after sign-up, the Join dialog has the link’s invite, Join on',
        { args: [INVITE], ms: 30000 }
      )
      await h.sleep(2000)
      h.check(
        !h.worker.messages.slice(asked).some((m) => m.type === 'rooms' && m.rooms.length > 0) &&
          (await h.js(() => !!document.getElementById('join-invite'))),
        'nothing is joined until she presses Join'
      )
      await h.click('Cancel', { within: '.modal-dialog' })
    }
  }
}
