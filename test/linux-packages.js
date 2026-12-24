const test = require('brittle')

const isBare = typeof Bare !== 'undefined' // eslint-disable-line no-undef

const stubbed = isBare ? null : require('./helpers/electron-stub.js')
const installer = (t) => stubbed(t, 'install')

test(
  'should leave updates to what installed a snap, a flatpak, a .deb or an .rpm',
  { skip: isBare },
  (t) => {
    const { updatedElsewhere } = installer(t)
    const none = () => false
    const at = (resourcesPath, env = {}, exists = none) =>
      updatedElsewhere({ env, resourcesPath, exists })
    t.ok(at('/snap/capy/12/resources', { SNAP: '/snap/capy/12' }), 'a snap')
    t.ok(at('/app/lib/dev.ciranda.Capy/resources', { FLATPAK_ID: 'dev.ciranda.Capy' }), 'a flatpak')
    t.ok(
      at('/app/lib/dev.ciranda.Capy/resources', {}, (file) => file === '/.flatpak-info'),
      'a flatpak that left FLATPAK_ID out'
    )
    t.ok(at('/usr/lib/capy/resources'), 'a .deb or an .rpm, in /usr/lib/capy')
    t.absent(
      at('/tmp/.mount_CapyAb/resources', { APPIMAGE: '/home/ana/Applications/Capy.AppImage' }),
      'an AppImage swaps itself'
    )
    t.absent(at('/home/ana/capy/Capy-linux-x64/resources'), 'an unpacked copy keeps its updates')
    t.absent(at('/usr/lib/capybara/resources'), 'only Capy’s own folder')
    t.ok(
      at('/usr/lib/capy/resources', { APPIMAGE: '/home/ana/Apps/Obsidian.AppImage' }),
      'a package’s copy, even started from an AppImage app that passed its APPIMAGE on'
    )
  }
)

test('should know a copy a .deb or an .rpm put in /usr/lib/capy', { skip: isBare }, (t) => {
  const { fromPackage } = installer(t)
  t.ok(fromPackage({ resourcesPath: '/usr/lib/capy/resources' }))
  t.absent(fromPackage({ resourcesPath: '/snap/capy/12/resources' }), 'a snap')
  t.absent(fromPackage({ resourcesPath: '/home/ana/Capy-linux-x64/resources' }), 'an unpacked copy')
  t.absent(fromPackage({ resourcesPath: '/usr/lib/capybara/resources' }), 'another app')
})

test(
  'should drop what an AppImage, a snap or a flatpak app passed on to a package’s copy',
  { skip: isBare },
  (t) => {
    const { inherited } = installer(t)
    const env = {
      APPIMAGE: '/home/ana/Apps/Obsidian.AppImage',
      APPDIR: '/tmp/.mount_Obsidian',
      ARGV0: 'Obsidian.AppImage',
      OWD: '/home/ana',
      SNAP: '/snap/code/180',
      SNAP_NAME: 'code',
      SNAP_INSTANCE_NAME: 'code',
      SNAP_USER_COMMON: '/home/ana/snap/code/common',
      FLATPAK_ID: 'com.visualstudio.code',
      SNAPSHOTS: '/home/ana/snapshots',
      HOME: '/home/ana',
      XDG_CONFIG_HOME: '/home/ana/.config'
    }
    t.alike(inherited(env).sort(), [
      'APPDIR',
      'APPIMAGE',
      'ARGV0',
      'FLATPAK_ID',
      'OWD',
      'SNAP',
      'SNAP_INSTANCE_NAME',
      'SNAP_NAME',
      'SNAP_USER_COMMON'
    ])
  }
)

test('should leave the update guard to the copies Pear updates', { skip: isBare }, async (t) => {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-guard-'))
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'pear-runtime', 'update-guard.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const trial = JSON.stringify({ status: 'trial', version: '1.2.2', launching: false, failures: 0 })
  const guardian = stubbed(t, 'updates', { getPath: () => dir })
  const launch = (storeInstall) => {
    fs.writeFileSync(file, trial)
    return guardian.launch({ dir, version: '1.2.2', storeInstall, closing: () => false })
  }

  t.is(await launch(true), false)
  t.is(fs.readFileSync(file, 'utf8'), trial, 'a package’s copy leaves the AppImage’s trial alone')
  t.is(await launch(false), false)
  t.not(fs.readFileSync(file, 'utf8'), trial, 'the AppImage itself goes on with its trial')
})

test('should say where each Linux copy is', { skip: isBare }, (t) => {
  const { appPath } = installer(t)
  const AppImage = '/home/ana/Applications/Capy.AppImage'
  t.is(
    appPath({ env: { APPIMAGE: AppImage }, resourcesPath: '/tmp/.mount_Capy/resources' }),
    AppImage
  )
  t.is(
    appPath({ env: {}, resourcesPath: '/usr/lib/capy/resources' }),
    '/usr/lib/capy',
    'a package’s folder'
  )
  t.is(appPath({ env: {}, resourcesPath: '/snap/capy/12/resources' }), '/snap/capy/12')
  t.is(
    appPath({
      env: { APPIMAGE: '/home/ana/Apps/Obsidian.AppImage' },
      resourcesPath: '/usr/lib/capy/resources'
    }),
    '/usr/lib/capy',
    'not the AppImage app that started it'
  )
})

test(
  'should make the .deb and the .rpm that install Capy in /usr/lib/capy',
  { skip: isBare },
  (t) => {
    const fs = require('fs')
    const path = require('path')
    const ROOT = path.join(__dirname, '..')
    const pkg = require('../package.json')
    const config = require('../forge.config.js')
    const maker = (name) => config.makers.find((one) => one.name === name)

    for (const name of ['@electron-forge/maker-deb', '@electron-forge/maker-rpm']) {
      const { platforms, config: { options } = {} } = maker(name) || {}
      t.alike(platforms, ['linux'], name + ' on Linux')
      t.is(options?.bin, pkg.productName, 'the executable the package links as capy')
      t.alike(options?.mimeType, ['x-scheme-handler/' + pkg.name], 'capy:// links open Capy')
      const icons = Object.values(options?.icon || {})
      t.is(icons.length, 6, 'every icon size')
      t.ok(
        icons.every((file) => fs.existsSync(path.join(ROOT, file))),
        'and each icon is there'
      )
    }
    // uiohook-napi links libXt, which Electron's own list leaves out (bare-ffmpeg brings its libva)
    t.ok(
      maker('@electron-forge/maker-deb').config.options.depends.includes('libxt6'),
      'the .deb pulls in what the addons link'
    )
    t.ok(
      maker('@electron-forge/maker-rpm').config.options.requires.includes('(libXt or libXt6)'),
      'and so does the .rpm'
    )
    const post = maker('@electron-forge/maker-rpm')?.config.options.scripts?.post
    t.ok(
      post &&
        fs
          .readFileSync(path.join(ROOT, post), 'utf8')
          .includes('chmod 4755 /usr/lib/capy/chrome-sandbox'),
      'the .rpm gives Chromium’s sandbox helper back its setuid bit'
    )

    const targets = (script) => (pkg.scripts[script] || '').split('--targets ')[1]?.split(',') || []
    const linux = config.makers
      .filter((one) => one.platforms?.includes('linux'))
      .map((one) => one.name)
      .filter((name) => !targets('make:stores').includes(name))
    t.alike(
      targets('make:linux').sort(),
      linux.sort(),
      'make:linux makes every Linux package but the stores’'
    )
    t.is(
      pkg.scripts['postmake:linux'],
      'node scripts/built.js make',
      'and fails when it built nothing'
    )
  }
)

test(
  'should put Capy’s license where the .deb and the .rpm take their copyright from',
  { skip: isBare },
  (t) => {
    const fs = require('fs')
    const os = require('os')
    const path = require('path')
    const config = require('../forge.config.js')
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-linux-license-'))
    t.teardown(() => fs.rmSync(out, { recursive: true, force: true }))
    fs.mkdirSync(path.join(out, 'resources', 'app', 'node_modules'), { recursive: true })
    fs.writeFileSync(path.join(out, 'LICENSE'), 'Copyright (c) Electron contributors')
    fs.writeFileSync(
      path.join(out, 'resources', 'app', 'LICENSE'),
      'GNU AFFERO GENERAL PUBLIC LICENSE'
    )

    config.hooks.postPackage(config, { platform: 'linux', arch: 'x64', outputPaths: [out] })

    t.is(fs.readFileSync(path.join(out, 'LICENSE'), 'utf8'), 'GNU AFFERO GENERAL PUBLIC LICENSE')
    t.is(
      fs.readFileSync(path.join(out, 'LICENSE.electron'), 'utf8'),
      'Copyright (c) Electron contributors',
      'Electron’s stays beside it'
    )

    const win = fs.mkdtempSync(path.join(os.tmpdir(), 'capy-win-license-'))
    t.teardown(() => fs.rmSync(win, { recursive: true, force: true }))
    fs.mkdirSync(path.join(win, 'resources', 'app', 'node_modules'), { recursive: true })
    fs.writeFileSync(path.join(win, 'LICENSE'), 'Copyright (c) Electron contributors')
    config.hooks.postPackage(config, { platform: 'win32', arch: 'x64', outputPaths: [win] })
    t.is(
      fs.readFileSync(path.join(win, 'LICENSE'), 'utf8'),
      'Copyright (c) Electron contributors',
      'only on Linux'
    )
    t.absent(fs.existsSync(path.join(win, 'LICENSE.electron')))
  }
)
