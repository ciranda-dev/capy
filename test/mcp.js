const test = require('brittle')
const { commandOf } = require('../electron/mcp')

test('should give AI tools the command that starts this install of Capy', (t) => {
  const app = '/Applications/Capy.app/Contents/MacOS/Capy'
  const packaged = { execPath: app, packaged: true, appDir: '/x', env: {} }
  t.alike(commandOf(packaged), { command: app, args: ['--mcp'] })
  t.alike(
    commandOf({
      ...packaged,
      execPath: '/dev/electron',
      packaged: false,
      appDir: '/src/capy',
      storage: '/tmp/b'
    }),
    { command: '/dev/electron', args: ['/src/capy', '--mcp', '--storage', '/tmp/b'] },
    'in dev, the app folder first, and its own storage'
  )
  t.alike(
    commandOf({ ...packaged, env: { APPIMAGE: '/home/a/Capy.AppImage' } }),
    {
      command: '/home/a/Capy.AppImage',
      args: ['--mcp']
    },
    'an AppImage by its file, never its mount'
  )
  t.alike(commandOf({ ...packaged, env: { SNAP_INSTANCE_NAME: 'capy' } }), {
    command: 'snap',
    args: ['run', 'capy', '--mcp']
  })
  t.alike(commandOf({ ...packaged, env: { FLATPAK_ID: 'dev.ciranda.Capy' } }), {
    command: 'flatpak',
    args: ['run', 'dev.ciranda.Capy', '--mcp']
  })
})
