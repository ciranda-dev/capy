const net = require('net')

const ROOM = (h) => `Network ${h.tag}`
const OUTSIDE = 'https://capy-e2e.invalid/'
const BEFORE = 'Photo before the probes'
const AFTER = 'Still working after the probes'
const AGAIN = 'Still working with the guard alone'
const PROBES = [/Content Security Policy/, /ERR_BLOCKED_BY_CLIENT/, /capy-e2e\.invalid/]

// Page.setBypassCSP covers only documents loaded after it, and the runner also requires this in Node
if (process.versions.electron && process.argv[2] === 'a-again') bypassCsp()

module.exports = {
  order: 95,
  plan: [['a'], ['a-again']],
  timeout: 240000,
  speech: false,
  ignoreErrors: PROBES,
  roles: {
    async a(h) {
      await h.signUp(`Ana ${h.tag}`)
      await h.createRoom(ROOM(h))
      await sendPhoto(h, BEFORE)
      const link = await photoLink(h)
      const guard = watchRequests(h)
      const local = await listener()
      try {
        await blobServer(h, link)

        const outside = await probeFetch(h, OUTSIDE + 'api')
        h.check(outside.refused && outside.csp, 'an outside https URL is refused (CSP)')
        const image = await probeImage(h, OUTSIDE + 'capy.png')
        h.check(image.refused && image.csp, 'an image from the web is refused (CSP)')
        h.check(guard.reached(OUTSIDE).length === 0, 'neither reached the network')

        await otherPort(h, guard, local)
        await navigation(h)
        await stillWorks(h, AFTER)
      } finally {
        guard.stop()
        local.close()
      }
    },

    async 'a-again'(h) {
      h.check((await h.booted()) === 'main', 'opens signed in, the CSP off')
      await h.roomOpen(ROOM(h), 60000)
      const guard = watchRequests(h)
      const local = await listener()
      try {
        const outside = await probeFetch(h, OUTSIDE + 'api')
        h.check(outside.refused && !outside.csp, 'the CSP is off: an outside URL is a request')
        await h.poll(
          () => guard.cancelled(OUTSIDE + 'api'),
          'the guard to cancel the outside https URL'
        )
        h.check(true, 'the guard alone cancels an outside https URL')
        const image = await probeImage(h, OUTSIDE + 'capy.png')
        h.check(image.refused && !image.csp, 'an image from the web is a request too')
        await h.poll(
          () => guard.cancelled(OUTSIDE + 'capy.png'),
          'the guard to cancel the image from the web'
        )
        h.check(true, 'the guard alone cancels an image from the web')
        await otherPort(h, guard, local)
        await navigation(h)

        await h.until(
          (text) =>
            [...document.querySelectorAll('#pane-chat .bubble--files')].some(
              (el) => el.querySelector('.bubble__text')?.textContent.trim() === text
            ),
          'the photo message in the room',
          { args: [BEFORE], ms: 60000 }
        )
        await blobServer(h, await photoLink(h))
        await stillWorks(h, AGAIN)
      } finally {
        guard.stop()
        local.close()
      }
    }
  }
}

function watchRequests(h) {
  const { webRequest } = h.win.webContents.session
  const errors = []
  const sent = []
  webRequest.onErrorOccurred((details) => errors.push({ url: details.url, error: details.error }))
  webRequest.onSendHeaders((details) => sent.push(details.url))
  return {
    cancelled: (url) =>
      errors.some((e) => e.url.startsWith(url) && e.error === 'net::ERR_BLOCKED_BY_CLIENT'),
    reached: (prefix) => [
      ...sent.filter((url) => url.startsWith(prefix)),
      ...errors.filter((e) => e.url.startsWith(prefix)).map((e) => e.url)
    ],
    sent: (prefix) => sent.filter((url) => url.startsWith(prefix)),
    stop() {
      webRequest.onErrorOccurred(null)
      webRequest.onSendHeaders(null)
    }
  }
}

function listener() {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      server.connections++
      socket.destroy()
    })
    server.connections = 0
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}/`,
        get connections() {
          return server.connections
        },
        close: () => server.close()
      })
    })
  })
}

function probeFetch(h, url) {
  return h.js(async (href) => {
    const violations = []
    const onViolation = (event) => violations.push(event.blockedURI)
    document.addEventListener('securitypolicyviolation', onViolation)
    let refused = false
    try {
      await fetch(href, { cache: 'no-store' })
    } catch {
      refused = true
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    document.removeEventListener('securitypolicyviolation', onViolation)
    return { refused, csp: violations.some((uri) => href.startsWith(uri)) }
  }, url)
}

function probeImage(h, url) {
  return h.js(async (href) => {
    const violations = []
    const onViolation = (event) => violations.push(event.blockedURI)
    document.addEventListener('securitypolicyviolation', onViolation)
    const loaded = await new Promise((resolve) => {
      const img = new window.Image()
      img.onload = () => resolve(true)
      img.onerror = () => resolve(false)
      img.src = href
    })
    await new Promise((resolve) => setTimeout(resolve, 200))
    document.removeEventListener('securitypolicyviolation', onViolation)
    return { refused: !loaded, csp: violations.some((uri) => href.startsWith(uri)) }
  }, url)
}

async function otherPort(h, guard, local) {
  const fetched = await probeFetch(h, local.url + 'files')
  h.check(fetched.refused && !fetched.csp, 'another local port: the CSP lets it be asked')
  await h.poll(() => guard.cancelled(local.url + 'files'), 'the guard to cancel the local port')
  const image = await probeImage(h, local.url + 'photo.png')
  h.check(image.refused, 'another local port: the image fails too')
  await h.poll(() => guard.cancelled(local.url + 'photo.png'), 'the guard to cancel its image')
  h.check(guard.sent(local.url).length === 0, 'the guard cancels another local port')
  h.check(local.connections === 0, 'nothing connected to that port')
}

async function navigation(h) {
  const before = h.win.webContents.getURL()
  const opened = await h.js((href) => {
    const win = window.open(href)
    window.location.href = href
    return win !== null
  }, OUTSIDE + 'away')
  await h.sleep(1500)
  h.check(!opened, 'no window opens')
  h.check(h.win.webContents.getURL() === before, 'the page stays on its own file')
}

async function blobServer(h, link) {
  const origin = (await h.waitMessage('blob-server', (m) => !!m.origin)).origin
  h.check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), 'the blob server listens on 127.0.0.1')
  h.check(link.startsWith(origin + '/'), "the photo's link is the blob server's")
  const answer = await h.js(async (href) => {
    const response = await fetch(href)
    return { status: response.status, size: (await response.arrayBuffer()).byteLength }
  }, link)
  const size = require('fs').statSync(h.fixtures.file('png')).size
  h.check(answer.status === 200 && answer.size === size, 'the blob server answers 200 here')
}

async function sendPhoto(h, caption) {
  await h.pick([h.fixtures.file('png')])
  await h.until(
    () => document.querySelectorAll('#pane-chat .attach-tray__item').length === 1,
    'the photo in the tray'
  )
  await h.type('#pane-chat form.composer textarea.composer__input', caption)
  await h.js(() => document.querySelector('#pane-chat form.composer').requestSubmit())
  await h.expect(
    (text) =>
      [...document.querySelectorAll('#pane-chat .bubble[data-id].bubble--files')].some(
        (el) =>
          el.querySelector('.bubble__text')?.textContent.trim() === text &&
          [...el.querySelectorAll('img.files-cell__img')].some(
            (img) => !img.classList.contains('is-preview') && img.naturalWidth > 0
          )
      ),
    'the photo shows, from the blob server',
    { args: [caption], ms: 60000 }
  )
}

async function photoLink(h) {
  const message = await h.waitMessage(
    'files',
    (m) => m.files?.length === 1 && typeof m.files[0].link === 'string',
    60000,
    "the photo's link"
  )
  return message.files[0].link
}

async function stillWorks(h, text) {
  h.check(
    await h.js(() => document.getElementById('app')?.dataset.view === 'main'),
    'the page is still the app'
  )
  await h.sendMessage(text)
  h.check(true, 'a message still goes through')
}

function bypassCsp() {
  const { app } = require('electron')
  app.on('web-contents-created', (event, contents) => {
    try {
      contents.debugger.attach('1.3')
      contents.debugger.sendCommand('Page.setBypassCSP', { enabled: true }).catch(() => {})
    } catch {}
  })
}
