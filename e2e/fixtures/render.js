// Electron draws the e2e fixtures that need Chromium, in an offscreen window:
//   electron e2e/fixtures/render.js <dir> <file>...
// photo.png and photo.jpg (a painted frame of a drawn scene), notes.pdf (printToPDF), clip.webm
// (MediaRecorder on a canvas) and clip.mp4 when MediaRecorder can write MP4. Run by make.js
const fs = require('fs')
const path = require('path')
const { app, BrowserWindow } = require('electron')

const [dir, ...wanted] = process.argv.slice(2)

// Offscreen rendering's software output device (Electron's docs: GPU acceleration off), so the CI's
// Xvfb with no GPU draws the fixtures too; there Electron 45's capturePage failed (UnknownVizError)
app.disableHardwareAcceleration()

const SCENE = (title, hue) => `<!doctype html><meta charset="utf-8"><style>
  html,body{margin:0;width:1200px;height:800px;overflow:hidden;font-family:-apple-system,sans-serif}
  body{background:linear-gradient(160deg,hsl(${hue},60%,70%),hsl(${hue + 60},55%,35%))}
  .sun{position:absolute;left:820px;top:90px;width:180px;height:180px;border-radius:50%;background:#ffd970}
  .hill{position:absolute;left:-200px;top:520px;width:1600px;height:600px;border-radius:50%;background:#3d7a45}
  .capy{position:absolute;left:380px;top:400px;width:360px;height:220px;border-radius:48% 52% 40% 40%;background:#8a5a34}
  .head{position:absolute;left:640px;top:360px;width:180px;height:150px;border-radius:45%;background:#7a4d2c}
  .eye{position:absolute;left:740px;top:400px;width:18px;height:18px;border-radius:50%;background:#1b1b1b}
  h1{position:absolute;left:60px;top:40px;margin:0;font-size:64px;color:#fff;text-shadow:0 2px 8px #0006}
</style><div class="sun"></div><div class="hill"></div><div class="capy"></div><div class="head"></div>
<div class="eye"></div><h1>${title}</h1>`

const DOC = `<!doctype html><meta charset="utf-8"><style>body{font-family:Georgia,serif;margin:48px}
  h1{font-size:28px}li{margin:6px 0}</style>
  <h1>Capy e2e notes</h1><p>A small document to share in a room.</p>
  <ul><li>Ship the beta on the first of December</li><li>Bruno prepares the Linux build by Friday</li>
  <li>Ana writes the release notes by Wednesday</li></ul>`

const CLIP = `<!doctype html><meta charset="utf-8"><canvas width="640" height="360"></canvas>`

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 800,
    webPreferences: { offscreen: true, backgroundThrottling: false }
  })
  try {
    for (const name of wanted) {
      const out = path.join(dir, name)
      if (fs.existsSync(out)) continue
      const made = await make(win, name)
      if (!made) {
        console.log(`fixtures: ${name} can't be made here (${why(name)})`)
        continue
      }
      fs.writeFileSync(out, made)
      console.log('fixtures: made ' + name)
    }
  } catch (err) {
    console.error('fixtures:', err)
    app.exit(1)
    return
  }
  app.exit(0)
})

// The window's next whole frame, as an offscreen window hands it over (its `paint` event)
function painted(win) {
  return new Promise((resolve) => {
    win.webContents.once('paint', (event, dirty, image) => resolve(image))
    win.webContents.invalidate()
  })
}

async function make(win, name) {
  if (name.endsWith('.png') || name.endsWith('.jpg')) {
    const png = name.endsWith('.png')
    await load(win, SCENE(png ? 'Capy e2e · PNG' : 'Capy e2e · JPEG', png ? 190 : 20))
    await new Promise((resolve) => setTimeout(resolve, 300))
    const image = await painted(win)
    return png ? image.toPNG() : image.toJPEG(85)
  }
  if (name.endsWith('.pdf')) {
    await load(win, DOC)
    return win.webContents.printToPDF({ pageSize: 'A4' })
  }
  if (name.endsWith('.webm') || name.endsWith('.mp4')) {
    await load(win, CLIP)
    const mime = name.endsWith('.webm') ? 'video/webm;codecs=vp8' : 'video/mp4;codecs=avc1'
    const base64 = await win.webContents.executeJavaScript(
      `(${record})(${JSON.stringify(mime)})`,
      true
    )
    return base64 ? Buffer.from(base64, 'base64') : null
  }
  return null
}

function why(name) {
  return name.endsWith('.mp4')
    ? "Chromium's MediaRecorder here doesn't write MP4"
    : 'unknown fixture'
}

function load(win, html) {
  return win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
}

// In the page: two seconds of a moving picture, recorded; base64, or null when the type
// can't be recorded
async function record(mime) {
  if (!window.MediaRecorder || !window.MediaRecorder.isTypeSupported(mime)) return null
  const canvas = document.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  let frame = 0
  const timer = setInterval(() => {
    frame++
    ctx.fillStyle = `hsl(${(frame * 6) % 360}, 60%, 55%)`
    ctx.fillRect(0, 0, 640, 360)
    ctx.fillStyle = '#7a4d2c'
    ctx.beginPath()
    ctx.arc(80 + ((frame * 8) % 480), 200, 60, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = '32px sans-serif'
    ctx.fillText('Capy e2e clip ' + frame, 24, 48)
  }, 33)
  const recorder = new window.MediaRecorder(canvas.captureStream(30), { mimeType: mime })
  const chunks = []
  recorder.ondataavailable = (event) => chunks.push(event.data)
  const stopped = new Promise((resolve) => (recorder.onstop = resolve))
  recorder.start(250)
  await new Promise((resolve) => setTimeout(resolve, 2000))
  recorder.stop()
  await stopped
  clearInterval(timer)
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(text)
}
