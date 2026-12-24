const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

test(
  'the package step fails when node-gyp-build would not load the prebuild in the app',
  { skip: isBare },
  (t) => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const { spawnSync } = require('child_process')
    const ROOT = path.join(__dirname, '..')

    const appWith = (folders) => {
      const app = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-prebuilds-'))
      t.teardown(() => fs.rmSync(app, { recursive: true, force: true }))
      const modules = path.join(app, 'node_modules')
      fs.cpSync(
        path.join(ROOT, 'node_modules', 'node-gyp-build'),
        path.join(modules, 'node-gyp-build'),
        {
          recursive: true
        }
      )
      const hook = path.join(modules, 'uiohook-napi')
      for (const folder of folders) {
        fs.mkdirSync(path.join(hook, folder), { recursive: true })
        fs.writeFileSync(path.join(hook, folder, 'uiohook_napi.node'), '')
      }
      fs.writeFileSync(
        path.join(hook, 'package.json'),
        JSON.stringify({ name: 'uiohook-napi', dependencies: { 'node-gyp-build': '^4' } })
      )
      return app
    }
    const check = (app, platform, arch) =>
      spawnSync(
        process.execPath,
        [path.join(ROOT, 'scripts', 'check-prebuilds.js'), app, platform, arch],
        {
          encoding: 'utf8'
        }
      )

    t.is(check(appWith(['prebuilds/darwin-arm64']), 'darwin', 'arm64').status, 0, 'darwin-arm64')
    t.is(check(appWith(['prebuilds/win32-x64']), 'win32', 'x64').status, 0, 'win32-x64')
    const universal = check(appWith(['prebuilds/darwin-universal']), 'darwin', 'arm64')
    t.is(universal.status, 1, 'darwin-universal is not found')
    t.ok(universal.stderr.includes('uiohook-napi: no prebuild for darwin-arm64'))
    const stale = check(appWith(['prebuilds/darwin-x64', 'build/Release']), 'darwin', 'x64')
    t.is(stale.status, 1, 'a build/Release binary would be loaded instead')
    const rebuilt = check(
      appWith(['prebuilds/darwin-arm64', 'bin/darwin-arm64-150']),
      'darwin',
      'arm64'
    )
    t.is(rebuilt.status, 1, 'a binary @electron/rebuild left in bin/ does not ship')
    t.ok(rebuilt.stderr.includes('uiohook-napi: bin/darwin-arm64-150'))
  }
)
