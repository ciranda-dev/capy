const test = require('brittle')
const b4a = require('b4a')
const savepdf = require('../electron/savepdf')

// a call's notes as a PDF (electron/savepdf.js). Main draws the window's HTML in a hidden window
// with JavaScript off, in a session of its own that cancels every request but data: ones, then the
// system's save dialog, and writes the file 0600 where the person picked. Nothing while Capy is
// locked or a secure room is on screen, nothing for a window that isn't Capy's, and the hidden
// window goes whatever happens. Electron is handed in, so stand-ins take its place here

const HTML =
  '<!doctype html><html lang="en" dir="ltr"><head><title>W</title></head><body>Hi</body></html>'
const FILE = {
  name: 'Weekly planning notes.pdf',
  html: HTML,
  footer: { left: 'Weekly planning · 3 Nov 2026', page: 'Page {n} of {total}' },
  rtl: false
}

function setup({ country = 'BR', place = '/docs/Weekly planning notes.pdf', onPrint = null } = {}) {
  const calls = {
    windows: [],
    dialogs: [],
    writes: [],
    chmods: [],
    fonts: [],
    errors: [],
    sent: []
  }
  const state = { locked: false, secure: false }
  const sender = { send: (channel) => calls.sent.push(channel) }
  const main = { isDestroyed: () => false, webContents: sender }
  class BrowserWindow {
    constructor(options) {
      this.options = options
      this.destroyed = false
      this.webContents = {
        printToPDF: async (options) => {
          this.printed = options
          if (onPrint) await onPrint(state)
          return b4a.from('%PDF-1.7 the notes')
        }
      }
      calls.windows.push(this)
    }

    loadURL(url) {
      this.url = url
      return Promise.resolve()
    }

    isDestroyed() {
      return this.destroyed
    }

    destroy() {
      this.destroyed = true
    }
  }
  const session = {
    fromPartition(name) {
      calls.partition = name
      return {
        setPermissionRequestHandler: (fn) => (calls.permission = fn),
        setPermissionCheckHandler: (fn) => (calls.check = fn),
        setSpellCheckerEnabled: (on) => (calls.spellcheck = on),
        webRequest: { onBeforeRequest: (fn) => (calls.filter = fn) }
      }
    }
  }
  const dialog = {
    showSaveDialog: (win, options) => {
      calls.dialogs.push({ win, options })
      return Promise.resolve(
        place ? { canceled: false, filePath: place } : { canceled: true, filePath: '' }
      )
    }
  }
  const app = { getPath: () => '/docs', getLocaleCountryCode: () => country }
  const fs = {
    promises: {
      readFile: (file) => {
        calls.fonts.push(file)
        return Promise.resolve(b4a.from('woff2 bytes'))
      },
      writeFile: (file, data, options) =>
        Promise.resolve(calls.writes.push({ file, data, options })),
      chmod: (file, mode) => Promise.resolve(calls.chmods.push({ file, mode }))
    }
  }
  const saver = savepdf.create({
    BrowserWindow,
    session,
    dialog,
    app,
    fs,
    getWindow: () => main,
    isLocked: () => state.locked,
    isSecure: () => state.secure,
    onError: (err) => calls.errors.push(err),
    fontsDir: '/app/renderer/fonts'
  })
  return { saver, calls, state, evt: { sender }, main }
}

// What the hidden window was given to load, decoded
function documentOf(win) {
  const head = 'data:text/html;charset=utf-8;base64,'
  return b4a.toString(b4a.from(win.url.slice(head.length), 'base64'))
}

test('should draw the notes in a hidden window with no network, then write the file 0600', async (t) => {
  const { saver, calls, evt } = setup()
  t.alike(await saver.save(evt, FILE), { ok: true })
  t.is(calls.windows.length, 1)
  const [win] = calls.windows
  const prefs = win.options.webPreferences
  t.is(win.options.show, false, 'never shown')
  t.is(prefs.javascript, false, 'no script runs in it')
  t.is(prefs.sandbox, true)
  t.is(prefs.contextIsolation, true)
  t.is(prefs.nodeIntegration, false)
  t.is(prefs.preload, undefined, 'no preload')
  t.is(prefs.partition, savepdf.PARTITION)
  t.absent(prefs.partition.startsWith('persist:'), 'its session lives in memory')
  t.ok(
    win.url.startsWith('data:text/html;charset=utf-8;base64,'),
    'the HTML never touches the disk'
  )
  const html = documentOf(win)
  t.ok(
    html.includes(
      `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${savepdf.CSP}">`
    ),
    'its policy first'
  )
  t.ok(html.includes("font-family:'Figtree'") && html.includes('url(data:font/woff2;base64,'))
  t.absent(html.includes('Noto Sans Arabic'), 'no Arabic font for a page with no Arabic')
  t.is(win.printed.pageSize, 'A4')
  t.is(win.printed.printBackground, true)
  t.is(win.printed.displayHeaderFooter, true)
  t.ok(win.printed.footerTemplate.includes('<span class="pageNumber"></span>'))
  t.alike(calls.sent, ['app:pdf-printed'], 'the window hears it is drawn as the dialog opens')
  t.is(calls.dialogs.length, 1)
  t.ok(calls.dialogs[0].options.defaultPath.endsWith('Weekly planning notes.pdf'))
  t.alike(calls.dialogs[0].options.filters[0].extensions, ['pdf'])
  t.ok(calls.dialogs[0].options.properties.includes('dontAddToRecent'))
  t.is(calls.writes.length, 1)
  t.is(calls.writes[0].file, '/docs/Weekly planning notes.pdf', 'where the person picked')
  t.is(calls.writes[0].options.mode, 0o600, 'readable by them alone')
  t.alike(calls.chmods, [{ file: '/docs/Weekly planning notes.pdf', mode: 0o600 }])
  t.is(b4a.toString(calls.writes[0].data), '%PDF-1.7 the notes')
  t.is(win.destroyed, true, 'the hidden window goes')
})

test('should let nothing through the print session but data: requests, and grant nothing', async (t) => {
  const { saver, calls, evt } = setup()
  await saver.save(evt, FILE)
  t.is(calls.partition, savepdf.PARTITION)
  const cancelled = (url) => {
    let answer = null
    calls.filter({ url }, (result) => (answer = result))
    return answer.cancel
  }
  t.is(cancelled('data:text/html;base64,AAAA'), false)
  t.is(cancelled('data:font/woff2;base64,AAAA'), false)
  t.is(cancelled('https://example.com/pixel.gif'), true)
  t.is(cancelled('http://127.0.0.1:1234/blob'), true)
  t.is(cancelled('file:///etc/hosts'), true)
  t.is(cancelled('blob:null/1'), true)
  t.is(cancelled('chrome://resources/x.js'), true)
  let granted = null
  calls.permission(null, 'media', (value) => (granted = value))
  t.is(granted, false)
  t.is(calls.check(), false)
  t.is(calls.spellcheck, false, 'no dictionary download on Windows or Linux')
})

test('should refuse while locked, while a secure room is on screen, and from anything but the app’s window', async (t) => {
  const locked = setup()
  locked.state.locked = true
  t.alike(await locked.saver.save(locked.evt, FILE), { ok: false, reason: 'refused' })
  const secure = setup()
  secure.state.secure = true
  t.alike(await secure.saver.save(secure.evt, FILE), { ok: false, reason: 'refused' })
  const other = setup()
  t.alike(await other.saver.save({ sender: { send() {} } }, FILE), { ok: false, reason: 'refused' })
  t.alike(await other.saver.save(null, FILE), { ok: false, reason: 'refused' })
  for (const { calls } of [locked, secure, other]) {
    t.is(calls.windows.length, 0, 'no window drawn')
    t.is(calls.dialogs.length, 0, 'no dialog')
    t.is(calls.writes.length, 0, 'nothing written')
  }
})

test('should refuse what isn’t a PDF of the notes', async (t) => {
  const { saver, calls, evt } = setup()
  const bad = [
    null,
    'x',
    { ...FILE, name: 'notes.txt' },
    { ...FILE, name: '.pdf' },
    { ...FILE, name: '../../.pdf' },
    { ...FILE, name: 42 },
    { ...FILE, html: '' },
    { ...FILE, html: '<p>no head</p>' },
    { ...FILE, html: '<head>' + 'x'.repeat(3 * 1024 * 1024) },
    { ...FILE, footer: { left: 'x', page: 'Page' } },
    { ...FILE, footer: null }
  ]
  for (const file of bad) t.alike(await saver.save(evt, file), { ok: false, reason: 'refused' })
  t.is(calls.windows.length, 0)
})

test('a closed dialog writes nothing, and the hidden window still goes', async (t) => {
  const { saver, calls, evt } = setup({ place: null })
  t.alike(await saver.save(evt, FILE), { ok: false, reason: 'cancelled' })
  t.is(calls.writes.length, 0)
  t.is(calls.windows[0].destroyed, true)
})

test('a lock or a secure room that comes while it is drawn: nothing is offered', async (t) => {
  const locked = setup({ onPrint: (state) => (state.locked = true) })
  t.alike(await locked.saver.save(locked.evt, FILE), { ok: false, reason: 'refused' })
  t.is(locked.calls.dialogs.length, 0)
  t.is(locked.calls.windows[0].destroyed, true)
  const secure = setup({ onPrint: (state) => (state.secure = true) })
  t.alike(await secure.saver.save(secure.evt, FILE), { ok: false, reason: 'refused' })
  t.is(secure.calls.dialogs.length, 0)
})

test('a print that fails says so, into the error log, and the window goes', async (t) => {
  const { saver, calls, evt } = setup({
    onPrint: () => {
      throw new Error('Printing failed')
    }
  })
  t.alike(await saver.save(evt, FILE), { ok: false, reason: 'failed' })
  t.is(calls.errors.length, 1)
  t.is(calls.errors[0].message, 'Printing failed')
  t.is(calls.dialogs.length, 0)
  t.is(calls.windows[0].destroyed, true)
})

test('one at a time: a second ask while one is drawn is turned away', async (t) => {
  let release = null
  let waits = true // only the first one waits
  const { saver, evt } = setup({
    onPrint: () => {
      if (!waits) return
      waits = false
      return new Promise((resolve) => (release = resolve))
    }
  })
  const first = saver.save(evt, FILE)
  await new Promise((resolve) => setTimeout(resolve, 10))
  t.alike(await saver.save(evt, FILE), { ok: false, reason: 'busy' })
  release()
  t.alike(await first, { ok: true })
  t.alike(await saver.save(evt, FILE), { ok: true }, 'and the next one after it')
})

test('Arabic in the notes brings the Arabic font; Letter where the region says so', async (t) => {
  const { saver, calls, evt } = setup({ country: 'US' })
  await saver.save(evt, { ...FILE, html: HTML.replace('Hi', 'مرحبا'), rtl: true })
  const [win] = calls.windows
  t.ok(documentOf(win).includes("font-family:'Noto Sans Arabic'"))
  t.is(win.printed.pageSize, 'Letter')
  t.ok(win.printed.footerTemplate.startsWith('<div dir="rtl"'), 'the foot mirrors')
  t.alike(['US', 'ca', 'MX', 'PH', 'BR', 'GB', '', null].map(savepdf.pageSizeFor), [
    'Letter',
    'Letter',
    'Letter',
    'Letter',
    'A4',
    'A4',
    'A4',
    'A4'
  ])
})

test('the foot escapes the title and gives Chromium its two numbers', (t) => {
  const foot = savepdf.footerTemplate(
    { left: 'Plan <img src=x> · 3 Nov', page: 'Página {n} de {total}' },
    false
  )
  t.absent(foot.includes('<img'))
  t.ok(foot.includes('Plan &lt;img src=x&gt; · 3 Nov'))
  t.ok(foot.includes('Página <span class="pageNumber"></span> de <span class="totalPages"></span>'))
})

test('a name is a file’s name: no folders, no control or direction marks', (t) => {
  t.is(savepdf.fileNameOf('a/b\\c\u0000⁨d⁩.pdf'), 'abcd.pdf')
  t.is(savepdf.fileNameOf(null), '')
  t.is(savepdf.jobOf({ ...FILE, name: '⁧ملاحظات⁩.pdf' }).name, 'ملاحظات.pdf')
  t.is(savepdf.jobOf({ ...FILE, rtl: 'yes' }).rtl, false, 'only true is right to left')
})

test('a document too long for one data: URL is drawn without the fonts, or refused', async (t) => {
  const { saver, calls, evt } = setup()
  // past the limit with the fonts' bytes, under it without them (3 characters are 4 of base64)
  const overhead = savepdf.documentUrl(savepdf.withHead('<head></head><p></p>', '')).length
  const filler = Math.floor(((savepdf.MAX_URL - 100 - overhead) * 3) / 4)
  const html = '<head></head><p>' + 'a'.repeat(filler) + '</p>'
  t.ok(savepdf.documentUrl(savepdf.withHead(html, '')).length <= savepdf.MAX_URL)
  t.alike(await saver.save(evt, { ...FILE, html }), { ok: true })
  t.absent(documentOf(calls.windows[0]).includes('@font-face'), 'the system’s fonts')
  const huge = '<head></head>' + 'a'.repeat(savepdf.MAX_URL)
  t.alike(await saver.save(evt, { ...FILE, html: huge }), { ok: false, reason: 'failed' })
  t.is(calls.windows.length, 1, 'no window for one that can’t load')
})
