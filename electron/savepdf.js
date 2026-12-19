// A call's notes as a PDF (Export, Save as PDF). printToPDF is a webContents method, so
// the window builds the document's HTML (renderer/js/export.js, no library) and main draws it:
// a hidden window with its own in-memory session, no preload, no Node, JavaScript off, and every
// request cancelled but the document itself (a data: URL, nothing on disk) and the fonts in it
// (data: too, read here from renderer/fonts). Its page says the same in a Content-Security-Policy.
// Then the system's save dialog, and the bytes are written only where the person picked,
// readable by them alone (0600). Nothing while Capy is locked or while a secure room is on screen.
//
// No Electron at the top: shell.js hands in what it uses (test/save-pdf.js runs this in Node and
// in Bare with stand-ins)
const path = require('path')
const b4a = require('b4a') // Node's Buffer in main, and Bare's bytes in the tests

const PARTITION = 'capy-print' // no 'persist:': the session lives in memory
const MAX_HTML = 3 * 1024 * 1024 // characters the window may send
// Chromium refuses a URL longer than 2 MiB (url::kMaxURLChars: ERR_INVALID_URL), a data: URL too
const MAX_URL = 2 * 1024 * 1024 - 1024
const PRINT_FOR = 60000 // ms the hidden window has to load and draw the document
const CSP = "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:"
// Letter where the system's region says US, Canada, Mexico or the Philippines; A4 elsewhere
const LETTER = new Set(['US', 'CA', 'MX', 'PH'])
const INCH = 25.4 // mm
// 18 mm at the top, 20 at the sides and the bottom (the footer sits in the bottom one)
const MARGINS = { top: 18 / INCH, bottom: 20 / INCH, left: 20 / INCH, right: 20 / INCH }
const ARABIC = /[؀-ۿݐ-ݿࡰ-ࣿﭐ-﷿ﹰ-ﻼ]/
// The app's fonts (renderer/css/tokens.css), each glyph by its range, so Figtree sets the Latin
// letters and Noto Sans Arabic the Arabic ones
const LATIN_EXT =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF'
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'
const FONTS = [
  { family: 'Figtree', weight: '400 800', file: 'figtree-latin-ext.woff2', range: LATIN_EXT },
  { family: 'Figtree', weight: '400 800', file: 'figtree-latin.woff2', range: LATIN },
  {
    family: 'JetBrains Mono',
    weight: '500 600',
    file: 'jetbrains-mono-latin-ext.woff2',
    range: LATIN_EXT
  },
  { family: 'JetBrains Mono', weight: '500 600', file: 'jetbrains-mono-latin.woff2', range: LATIN },
  {
    family: 'Noto Sans Arabic',
    weight: '400 800',
    file: 'noto-sans-arabic.woff2',
    range:
      'U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC',
    arabic: true
  }
]

// What the window asks for, checked: { name, html, footer: { left, page }, rtl }, or null.
// The name is a file name (no folders, nothing a file system refuses, no direction marks) ending
// in .pdf; the page line keeps Chromium's two numbers ({n}, {total})
function jobOf(file) {
  if (!file || typeof file !== 'object') return null
  const name = fileNameOf(file.name)
  const html = typeof file.html === 'string' ? file.html : ''
  if (!/^[^.].{0,198}\.pdf$/i.test(name)) return null
  if (html.length === 0 || html.length > MAX_HTML || !html.includes('<head>')) return null
  const footer = file.footer && typeof file.footer === 'object' ? file.footer : {}
  const left = typeof footer.left === 'string' ? footer.left.slice(0, 300) : ''
  const page = typeof footer.page === 'string' ? footer.page.slice(0, 120) : ''
  if (!page.includes('{n}') || !page.includes('{total}')) return null
  return { name, html, footer: { left, page }, rtl: file.rtl === true }
}

function fileNameOf(name) {
  if (typeof name !== 'string') return ''
  return name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f؜‎‏‪-‮⁦-⁩]/g, '').trim()
}

function pageSizeFor(country) {
  return LETTER.has(String(country || '').toUpperCase()) ? 'Letter' : 'A4'
}

const escape = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// Every page's foot: the title and the date at the start, "Page 2 of 7" at the end (Chromium fills
// its two spans). The page's own fonts don't reach it: the system's sans
function footerTemplate(footer, rtl) {
  const page = escape(footer.page)
    .replace('{n}', '<span class="pageNumber"></span>')
    .replace('{total}', '<span class="totalPages"></span>')
  return (
    `<div dir="${rtl ? 'rtl' : 'ltr'}" style="box-sizing:border-box;width:100%;padding:0 20mm;` +
    'display:flex;justify-content:space-between;gap:12pt;font-size:8.5pt;' +
    "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;color:#5b5572;" +
    '-webkit-print-color-adjust:exact">' +
    `<span style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${escape(footer.left)}</span>` +
    `<span style="white-space:nowrap">${page}</span></div>`
  )
}

function withHead(html, style) {
  const head =
    '<meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    (style ? `<style>${style}</style>` : '')
  return html.replace('<head>', () => '<head>' + head)
}

function documentUrl(html) {
  return 'data:text/html;charset=utf-8;base64,' + b4a.toString(b4a.from(html), 'base64')
}

// create({ BrowserWindow, session, dialog, app, fs, getWindow, isLocked, isSecure, t, onError,
// fontsDir }) → { save(evt, file) }, which answers { ok: true } once written, or { ok: false,
// reason: 'refused' | 'busy' | 'cancelled' | 'failed' }. A refusal opens nothing
function create(options) {
  const { BrowserWindow, session, dialog, app, fs } = options
  const getWindow = options.getWindow || (() => null)
  const isLocked = options.isLocked || (() => false)
  const isSecure = options.isSecure || (() => false)
  const t = options.t || ((text) => text)
  const onError = options.onError || (() => {})
  const fontsDir = options.fontsDir
  const fonts = new Map() // file -> its base64, read once
  let busy = false
  let ses = null

  function fromMain(evt) {
    const win = getWindow()
    return !!win && !win.isDestroyed() && !!evt && evt.sender === win.webContents
  }

  function refused(evt) {
    return !fromMain(evt) || isLocked() || isSecure()
  }

  async function save(evt, file) {
    if (refused(evt)) return { ok: false, reason: 'refused' }
    const job = jobOf(file)
    if (!job) return { ok: false, reason: 'refused' }
    if (busy) return { ok: false, reason: 'busy' }
    busy = true
    try {
      let bytes
      try {
        bytes = await print(job)
      } catch (err) {
        onError(err)
        return { ok: false, reason: 'failed' }
      }
      // locked, or a secure room opened, while it was drawn: nothing is offered
      if (refused(evt)) return { ok: false, reason: 'refused' }
      // the window's Export says Export again: the system's dialog is what shows now
      try {
        evt.sender.send('app:pdf-printed')
      } catch {}
      const place = await choose(job.name)
      if (!place) return { ok: false, reason: 'cancelled' }
      try {
        await fs.promises.writeFile(place, bytes, { mode: 0o600 })
        await fs.promises.chmod(place, 0o600).catch(() => {}) // a file it replaced kept its mode
      } catch (err) {
        onError(err)
        return { ok: false, reason: 'failed' }
      }
      return { ok: true }
    } finally {
      busy = false
    }
  }

  async function print(job) {
    let url = documentUrl(withHead(job.html, await fontsFor(job.html)))
    // a very long call: the system's fonts, which leave room for more words
    if (url.length > MAX_URL) url = documentUrl(withHead(job.html, ''))
    if (url.length > MAX_URL) throw new Error('The notes are too long for one PDF')
    const win = new BrowserWindow({
      show: false,
      width: 794,
      height: 1123,
      webPreferences: {
        partition: PARTITION,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
        webSecurity: true,
        webgl: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    })
    win.capyPdf = true // main's broadcasts skip it (main.js sendToAll)
    let timer = null
    try {
      guardSession()
      const work = (async () => {
        await win.loadURL(url)
        let country = ''
        try {
          country = app.getLocaleCountryCode()
        } catch {}
        return win.webContents.printToPDF({
          pageSize: pageSizeFor(country),
          margins: MARGINS,
          printBackground: true,
          displayHeaderFooter: true,
          headerTemplate: '<span></span>', // a span of nothing: Chromium draws no header
          footerTemplate: footerTemplate(job.footer, job.rtl),
          generateTaggedPDF: true, // a screen reader reads the file in order
          generateDocumentOutline: true
        })
      })()
      const late = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('The PDF took too long to draw')), PRINT_FOR)
      })
      return await Promise.race([work, late])
    } finally {
      clearTimeout(timer)
      if (!win.isDestroyed()) win.destroy()
    }
  }

  // The print session, set once: no permission, no spell check (Windows and Linux would fetch
  // dictionaries), every request cancelled but data: ones (the document, its fonts)
  function guardSession() {
    if (ses) return
    const next = session.fromPartition(PARTITION)
    next.setPermissionRequestHandler((contents, permission, callback) => callback(false))
    next.setPermissionCheckHandler(() => false)
    if (typeof next.setSpellCheckerEnabled === 'function') next.setSpellCheckerEnabled(false)
    next.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !String(details.url).startsWith('data:') })
    })
    ses = next
  }

  // The @font-face rules, the fonts in them as data: (Arabic only when the document has some)
  async function fontsFor(html) {
    if (!fontsDir) return ''
    const arabic = ARABIC.test(html)
    const rules = []
    for (const font of FONTS) {
      if (font.arabic && !arabic) continue
      try {
        if (!fonts.has(font.file)) {
          const data = await fs.promises.readFile(path.join(fontsDir, font.file))
          fonts.set(font.file, b4a.toString(data, 'base64'))
        }
      } catch {
        continue // a font that can't be read leaves the system's
      }
      rules.push(
        `@font-face{font-family:'${font.family}';font-style:normal;font-weight:${font.weight};` +
          `src:url(data:font/woff2;base64,${fonts.get(font.file)}) format('woff2');` +
          `unicode-range:${font.range}}`
      )
    }
    return rules.join('\n')
  }

  async function choose(name) {
    let folder = ''
    try {
      folder = app.getPath('documents')
    } catch {} // the system picks one
    const dialogOptions = {
      defaultPath: folder ? path.join(folder, name) : name,
      filters: [{ name: t('PDF document'), extensions: ['pdf'] }],
      // Windows keeps it off its recent documents
      properties: ['createDirectory', 'showOverwriteConfirmation', 'dontAddToRecent']
    }
    const win = getWindow()
    const { canceled, filePath } =
      win && !win.isDestroyed()
        ? await dialog.showSaveDialog(win, dialogOptions)
        : await dialog.showSaveDialog(dialogOptions)
    if (canceled || typeof filePath !== 'string' || !path.isAbsolute(filePath)) return null
    return filePath
  }

  return { save }
}

module.exports = {
  create,
  jobOf,
  fileNameOf,
  pageSizeFor,
  footerTemplate,
  withHead,
  documentUrl,
  PARTITION,
  CSP,
  MAX_URL
}
