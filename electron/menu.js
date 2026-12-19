// The application menu's template, in the app's language
const { app } = require('electron')
const lockstate = require('./lockstate')

const isMac = process.platform === 'darwin'

// the items that act on rooms are off while locked, so are their accelerators (lockstate.js)
function menuTemplate({ t, locked, site, command, copyInvite, showWindow, openLegal }) {
  const on = (id) => ({ id, enabled: lockstate.menuEnabled(id, locked) })
  const settingsItem = {
    ...on('settings'),
    label: t('Settings…'),
    accelerator: 'CmdOrCtrl+,',
    click: () => command({ type: 'open-settings' })
  }
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about', label: t('About {app}', { app: app.name }) },
              { type: 'separator' },
              settingsItem,
              { type: 'separator' },
              { role: 'services', label: t('Services') },
              { type: 'separator' },
              { role: 'hide', label: t('Hide {app}', { app: app.name }) },
              { role: 'hideOthers', label: t('Hide Others') },
              { role: 'unhide', label: t('Show All') },
              { type: 'separator' },
              { role: 'quit', label: t('Quit {app}', { app: app.name }) }
            ]
          }
        ]
      : []),
    {
      label: t('File'),
      submenu: [
        {
          ...on('new-room'),
          label: t('New Room'),
          accelerator: 'CmdOrCtrl+N',
          click: () => command({ type: 'new-room' })
        },
        {
          ...on('copy-invite'),
          label: t('Copy Invite to Current Room'),
          accelerator: 'CmdOrCtrl+Shift+I',
          click: () => copyInvite()
        },
        { type: 'separator' },
        { label: t('Open Capy'), accelerator: 'CmdOrCtrl+O', click: () => showWindow() },
        ...(isMac
          ? [{ role: 'close', label: t('Close Window') }]
          : [
              settingsItem,
              { type: 'separator' },
              // with the window kept in the tray it is the way to quit from the keyboard
              { role: 'quit', label: t('Quit'), accelerator: 'CmdOrCtrl+Q' }
            ])
      ]
    },
    {
      // spelled out so their items take the app's language
      label: t('Edit'),
      submenu: [
        { role: 'undo', label: t('Undo') },
        { role: 'redo', label: t('Redo') },
        { type: 'separator' },
        { role: 'cut', label: t('Cut') },
        { role: 'copy', label: t('Copy') },
        { role: 'paste', label: t('Paste') },
        ...(isMac ? [{ role: 'pasteAndMatchStyle', label: t('Paste and Match Style') }] : []),
        { role: 'delete', label: t('Delete') },
        { role: 'selectAll', label: t('Select All') }
      ]
    },
    {
      // not the stock View menu: its DevTools shortcut is Ctrl+Shift+I, which Copy Invite uses
      label: t('View'),
      submenu: [
        { ...on('reload'), role: 'reload', label: t('Reload') },
        {
          ...on('devtools'),
          role: 'toggleDevTools',
          label: t('Toggle Developer Tools'),
          accelerator: 'Alt+CmdOrCtrl+I'
        },
        { type: 'separator' },
        {
          ...on('privacy-screen'),
          label: t('Privacy screen'),
          accelerator: 'CmdOrCtrl+Shift+E',
          click: () => command({ type: 'toggle-privacy' })
        },
        { type: 'separator' },
        { role: 'resetZoom', label: t('Actual Size') },
        { role: 'zoomIn', label: t('Zoom In') },
        { role: 'zoomOut', label: t('Zoom Out') },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('Toggle Full Screen') }
      ]
    },
    {
      label: t('Window'),
      role: 'window',
      submenu: [
        { role: 'minimize', label: t('Minimize') },
        { role: 'zoom', label: t('Zoom') },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front', label: t('Bring All to Front') }]
          : [{ role: 'close', label: t('Close') }])
      ]
    },
    {
      label: t('Help'),
      role: 'help',
      submenu: [
        {
          label: t('Open-source licenses'),
          click: () => command({ type: 'open-settings', tab: 'about', licenses: true })
        },
        ...(site
          ? [
              { type: 'separator' },
              { label: t('Terms of Use'), click: () => openLegal('terms') },
              { label: t('Privacy Policy'), click: () => openLegal('privacy') }
            ]
          : [])
      ]
    }
  ]
  return template
}

module.exports = { menuTemplate }
