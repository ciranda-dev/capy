// Renders the menu-bar icons from the capybara in the design mockup. Run it again after
// changing the art:
//   env -u ELECTRON_RUN_AS_NODE npx electron build/tray/render-icons.js
// macOS gets template images (black + alpha, names ending in Template), which it draws
// white on a dark menu bar and black on a light one, like the icons next to it. Windows and
// Linux get the colour capybara (11.27, where closing the window leaves it in the tray): Windows
// draws a tray icon 16 pixels wide at 100% and wants a file for each scale it runs at (125%,
// 150%, 200%), Linux panels draw 22. Electron picks the @2x, @1.5x and @1.25x files by itself.
const { app, BrowserWindow } = require('electron')
const fs = require('fs')
const path = require('path')

// The capybara face, viewBox 32
const EARS_AND_HEAD =
  '<circle cx="9" cy="8" r="3.2"/><circle cx="23" cy="8" r="3.2"/>' +
  '<rect x="4" y="7" width="24" height="21" rx="10"/>'
const CLOSED_EYES = 'M9.6 15.6q1.9-1.7 3.8 0M18.6 15.6q1.9-1.7 3.8 0'

// Template: a silhouette with the eyes and the snout cut out and the nostrils left solid,
// so it still reads small. The glyph is 16pt tall and about 16.5pt wide, centred on the
// 22pt canvas like the system's menu-bar icons (17.2pt wide with the unread dot). Unread
// adds a dot top right with a transparent gap around it (a template can't be coloured).
const template = (unread) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0.4 32 32" width="32" height="32">' +
  '<defs><mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="33">' +
  '<rect width="32" height="33" fill="#fff"/>' +
  `<path d="${CLOSED_EYES}" stroke="#000" stroke-width="2.3" fill="none" stroke-linecap="round"/>` +
  '<ellipse cx="16" cy="21.6" rx="7.2" ry="4.8" fill="#000"/>' +
  (unread ? '<circle cx="25.6" cy="7.4" r="5.4" fill="#000"/>' : '') +
  '</mask></defs>' +
  `<g fill="#000"><g mask="url(#cut)">${EARS_AND_HEAD}</g>` +
  '<circle cx="13.8" cy="20.9" r="1.45"/><circle cx="18.2" cy="20.9" r="1.45"/>' +
  (unread ? '<circle cx="25.6" cy="7.4" r="3.4"/>' : '') +
  '</g></svg>'

// Colour, for Windows and Linux trays
const colour = (unread) =>
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">' +
  `<g fill="#c7a6ff">${EARS_AND_HEAD.replace(/<circle/g, '<circle fill="#a77ef0"')}</g>` +
  '<ellipse cx="16" cy="21.5" rx="7.5" ry="5" fill="#e6d6ff"/>' +
  `<path d="${CLOSED_EYES}" stroke="#2a1850" stroke-width="2" fill="none" stroke-linecap="round"/>` +
  '<circle cx="14" cy="20.5" r="1.2" fill="#2a1850"/><circle cx="18" cy="20.5" r="1.2" fill="#2a1850"/>' +
  (unread
    ? '<circle cx="27" cy="6" r="5.2" fill="#1a1730"/><circle cx="27" cy="6" r="3.8" fill="#ff9ec4"/>'
    : '') +
  '</svg>'

const RETINA = [1, 2]
const WINDOWS = [1, 1.25, 1.5, 2]
const ICONS = [
  { name: 'trayTemplate', svg: template(false), px: 22, scales: RETINA },
  { name: 'trayUnreadTemplate', svg: template(true), px: 22, scales: RETINA },
  { name: 'trayWindows', svg: colour(false), px: 16, scales: WINDOWS },
  { name: 'trayWindowsUnread', svg: colour(true), px: 16, scales: WINDOWS },
  { name: 'trayLinux', svg: colour(false), px: 22, scales: RETINA },
  { name: 'trayLinuxUnread', svg: colour(true), px: 22, scales: RETINA }
]

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html,<canvas></canvas>')
  for (const icon of ICONS) {
    for (const scale of icon.scales) {
      const px = Math.round(icon.px * scale)
      // Draw the SVG on a canvas so the PNG keeps its transparent background
      const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve) => {
        const image = new Image()
        image.onload = () => {
          const canvas = document.querySelector('canvas')
          canvas.width = canvas.height = ${px}
          const context = canvas.getContext('2d')
          context.clearRect(0, 0, ${px}, ${px})
          context.drawImage(image, 0, 0, ${px}, ${px})
          resolve(canvas.toDataURL('image/png'))
        }
        image.src = 'data:image/svg+xml;base64,' + btoa(${JSON.stringify(icon.svg)})
      })`)
      const file = path.join(__dirname, icon.name + (scale === 1 ? '' : '@' + scale + 'x') + '.png')
      fs.writeFileSync(file, Buffer.from(dataUrl.split(',')[1], 'base64'))
      console.log('wrote', path.relative(process.cwd(), file))
    }
  }
  app.quit()
})
