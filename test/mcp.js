const fs = require('fs')
const path = require('path')
const test = require('brittle')
const { ALIAS, commandOf } = require('../electron/mcp')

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
  t.alike(
    commandOf({
      ...packaged,
      execPath: 'C:\\Program Files\\WindowsApps\\Capy_1.1.0.0_x64__x\\app\\Capy.exe',
      windowsStore: true,
      env: { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }
    }),
    { command: 'C:\\Users\\a\\AppData\\Local\\Microsoft\\WindowsApps\\capy.exe', args: ['--mcp'] },
    'an MSIX by its app execution alias, never its versioned folder'
  )
})

test('should register the alias the MCP command names in the MSIX', (t) => {
  const manifest = fs.readFileSync(path.join(__dirname, '..', 'build', 'AppxManifest.xml'), 'utf8')
  const alias =
    /<uap3:Extension Category="windows\.appExecutionAlias"[^>]*Executable="([^"]+)"[^>]*>\s*<uap3:AppExecutionAlias>\s*<desktop:ExecutionAlias Alias="([^"]+)"/.exec(
      manifest
    )
  t.ok(alias, 'the manifest has an app execution alias')
  t.is(alias?.[1], 'app\\Capy.exe')
  t.is(alias?.[2], ALIAS)
})
