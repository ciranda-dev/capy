const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const plink = require('pear-link')

const pkg = require('./package.json')
const appName = pkg.productName ?? pkg.name

function getWindowsKitVersion() {
  const programFiles = process.env['PROGRAMFILES(X86)'] || process.env.PROGRAMFILES
  if (!programFiles) return undefined
  const kitsDir = path.join(programFiles, 'Windows Kits')
  try {
    for (const kit of fs.readdirSync(kitsDir).sort().reverse()) {
      const binDir = path.join(kitsDir, kit, 'bin')
      if (!fs.existsSync(binDir)) continue
      const version = fs
        .readdirSync(binDir)
        .filter((d) => /^\d+\.\d+\.\d+\.\d+$/.test(d))
        .sort()
        .pop()
      if (version) return version
    }
  } catch {
    return undefined
  }
}

// node_modules/electron/dist, the Electron the app is made of. Since Electron 42 npm install no
// longer downloads it (CI's postinstall:all does, `npm run install:electron`): requiring the
// package downloads it first when it isn't there
function electronDist() {
  require('electron')
  return path.join(__dirname, 'node_modules', 'electron', 'dist')
}

let packagerConfig = {
  icon: 'build/icon',
  protocols: [{ name: appName, schemes: [pkg.name] }],
  derefSymlinks: true,
  // Capy.exe's LegalCopyright and CompanyName, and Capy.app's NSHumanReadableCopyright (its About
  // panel), say whose it is instead of Electron's "GitHub, Inc."
  appCopyright: 'Copyright © 2026 Ciranda. Licensed under the AGPL-3.0-only.',
  win32metadata: { CompanyName: 'Ciranda' },
  // What the app never reads at run time stays out of it: agent settings and worktrees, test
  // coverage, the tests and end-to-end tests, the scripts (the notices are written by one into
  // the app, below), the docs for the people who build Capy, the build's own configuration and
  // the editor and lint settings. asar stays off
  ignore: [
    /^\/\.claude(\/|$)/,
    /^\/coverage(\/|$)/,
    /^\/e2e(\/|$)/,
    /^\/test(\/|$)/,
    /^\/scripts(\/|$)/,
    /^\/agent_docs(\/|$)/,
    /^\/flatpak(\/|$)/,
    /^\/\.github(\/|$)/,
    /^\/\.vscode(\/|$)/,
    /^\/(AGENTS|CLAUDE|ROADMAP|SECURITY|README)\.md$/,
    /^\/forge\.config\.js$/,
    /^\/\.(gitattributes|gitignore|lunteignore|lunterc|mcp\.json|npmrc|prettierignore|prettierrc)$/
  ],
  // Electron's own license and Chromium's: Windows and Linux builds have them next to Capy's
  // executable already, a Mac's are left outside Capy.app unless they go in its Resources
  ...(process.platform === 'darwin'
    ? {
        extraResource: [
          path.join(electronDist(), 'LICENSE'),
          path.join(electronDist(), 'LICENSES.chromium.html')
        ]
      }
    : {}),
  // macOS shows these lines when Capy first asks for the microphone and the camera; without
  // them the packaged app has nothing to show and can't be given either
  extendInfo: {
    NSMicrophoneUsageDescription:
      'Capy uses your microphone so the people in your rooms can hear you in calls.',
    NSCameraUsageDescription:
      'Capy uses your camera so the people in your rooms can see you in calls and video messages.'
  }
}

if (process.env.MAC_CODESIGN_IDENTITY) {
  packagerConfig = {
    ...packagerConfig,
    osxSign: {
      identity: process.env.MAC_CODESIGN_IDENTITY,
      optionsForFile: () => ({
        entitlements: path.join(__dirname, 'build', 'entitlements.mac.plist')
      })
    },
    // Notarized only with a notarytool keychain profile; without one the build is signed but
    // not notarized (fine on this Mac, other Macs ask to open it from Privacy & Security)
    ...(process.env.KEYCHAIN_PROFILE
      ? { osxNotarize: { tool: 'notarytool', keychainProfile: process.env.KEYCHAIN_PROFILE } }
      : {})
  }
}

module.exports = {
  packagerConfig,

  makers: [
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      // The mounted disk's own icon; without it Finder shows Electron's on the desktop
      config: { icon: path.join(__dirname, 'build', 'icon.icns') }
    },
    {
      name: '@electron-forge/maker-msix',
      platforms: ['win32'],
      config: {
        appManifest: path.join(__dirname, 'build', 'AppxManifest.xml'),
        packageAssets: path.join(__dirname, 'build', 'msix-assets'),
        windowsKitVersion: getWindowsKitVersion(),
        ...(process.env.WINDOWS_SIGN_HOOK
          ? {
              windowsSignOptions: {
                hookModulePath: process.env.WINDOWS_SIGN_HOOK
              }
            }
          : {})
      }
    },
    {
      name: 'pear-electron-forge-maker-appimage',
      platforms: ['linux'],
      config: {
        icons: [
          { file: 'build/icon/icon-16x16.png', size: 16 },
          { file: 'build/icon/icon-32x32.png', size: 32 },
          { file: 'build/icon/icon-64x64.png', size: 64 },
          { file: 'build/icon/icon-128x128.png', size: 128 },
          { file: 'build/icon/icon-256x256.png', size: 256 },
          { file: 'build/icon/icon-512x512.png', size: 512 }
        ]
      }
    },
    {
      name: 'pear-electron-forge-maker-flatpak',
      platforms: ['linux'],
      config: {
        appId: 'dev.ciranda.Capy',
        icon: `${packagerConfig.icon}.png`,
        comment: 'Private peer-to-peer meeting rooms',
        categories: ['Network', 'Chat', 'InstantMessaging']
      }
    },
    {
      name: 'pear-electron-forge-maker-snap',
      platforms: ['linux'],
      config: {
        icon: `${packagerConfig.icon}.png`,
        // The maker sets name, version, base (core24), strict confinement and the command
        // (`Capy --no-sandbox`) after merging this; `app` and `part` merge into the app and the
        // part it generates (arrays replace), so the plugs below are the app's whole list
        snapcraft: {
          summary: 'Private peer-to-peer meeting rooms',
          // The maker writes each string as it is, unquoted, into snapcraft.yaml: no ": " or " #"
          description:
            'Private peer-to-peer meeting rooms with insights. Invite-only rooms, no accounts, end-to-end encrypted. Capy uses the microphone (audio-record) and the camera (camera) for calls and for voice and video messages, and both are connected by default. The keychain (password-manager-service) is a manual connection, and without it Capy keeps your recovery words in a file only you can read.',
          // The store's links go to the site, where Help & feedback is
          contact: 'https://capy.ciranda.dev',
          license: 'AGPL-3.0-only',
          issues: 'https://capy.ciranda.dev',
          website: 'https://capy.ciranda.dev',
          app: {
            extensions: ['gnome'],
            plugs: [
              // the window: Wayland or X11, the GPU, and the portals (file dialogs, screen and
              // window sharing on Wayland through xdg-desktop-portal and PipeWire), the
              // notifications and the tray's StatusNotifierItem
              'desktop',
              'desktop-legacy',
              'x11',
              'wayland',
              'opengl',
              'unity7',
              // files people attach and save
              'home',
              // calls and voice and video messages; audio-record and camera auto-connect (granted by
              // the Snap Store on 2026-11-05)
              'audio-playback',
              'audio-record',
              'camera',
              // Hyperswarm and the DHT over UDP, the blob server on 127.0.0.1, link previews
              'network',
              'network-bind',
              'network-status',
              // Chromium's shared memory and process model (the sandbox stays off: --no-sandbox)
              'browser-support',
              // the system keychain that seals the 24 words and each secure room's file (13.2,
              // electron/secure.js; plain without it): the reviewers refused its auto-connection
              // (it opens every secret of the user's keyring), so it stays a manual connection
              // and Settings → Recovery words says how
              'password-manager-service'
            ],
            environment: {
              TMPDIR: '$XDG_RUNTIME_DIR'
            }
          },
          part: {
            'stage-packages': ['libatomic1']
          }
        }
      }
    }
  ],

  hooks: {
    readPackageJson: async (forgeConfig, packageJson) => {
      if (process.env.UPGRADE_KEY) {
        packageJson.upgrade = process.env.UPGRADE_KEY
      }

      try {
        plink.parse(packageJson.upgrade)
      } catch {
        throw new Error('Use `pear touch` to get a valid upgrade key for package.json#upgrade')
      }

      return packageJson
    },
    // The two prebuilds plugins walk node_modules/<name>/ but never into a scope's packages
    // (node_modules/@scope/<name>/), so a scoped addon kept every platform's prebuilds:
    // @qvac/llm-llamacpp and @qvac/asr-ggml shipped ~900 MB of android, iOS, linux and windows
    // builds in a mac app. This does to scoped packages what the plugins do to the others:
    // keep <platform>-<arch> and *-universal, and on darwin rename <arch> to universal
    packageAfterPrune: (forgeConfig, buildPath, electronVersion, platform, arch) => {
      pruneScopedPrebuilds(
        path.join(buildPath, 'node_modules'),
        platform === 'mas' ? 'darwin' : platform,
        arch
      )
      withoutVendoredPackages(path.join(buildPath, 'node_modules'))
      // THIRD-PARTY-NOTICES.txt and licenses.json (Settings → About → Open-source licenses), from
      // the node_modules this build ships; it stops the build at a license it doesn't know
      require('./scripts/notices').write(buildPath, {
        platform: platform === 'mas' ? 'darwin' : platform,
        arch
      })
    },
    // A native library linked from outside the app and the system (a Homebrew OpenSSL in an
    // addon's prebuild, say) loads on the Mac that built the app and fails on anyone else's
    postPackage: (forgeConfig, { platform, outputPaths }) => {
      if (platform !== 'darwin') return
      for (const out of outputPaths) {
        execFileSync(
          process.execPath,
          [
            path.join(__dirname, 'scripts', 'check-native-deps.js'),
            path.join(out, appName + '.app')
          ],
          { stdio: 'inherit' }
        )
      }
    },
    preMake: async () => {
      fs.rmSync(path.join(__dirname, 'out', 'make'), { recursive: true, force: true })

      const manifest = path.join(__dirname, 'build', 'AppxManifest.xml')
      const msixVersion = pkg.version.replace(/^(\d+\.\d+\.\d+)$/, '$1.0')
      const xml = fs.readFileSync(manifest, 'utf-8')
      fs.writeFileSync(manifest, xml.replace(/Version="[^"]*"/, `Version="${msixVersion}"`))
    },
    postMake: async (forgeConfig, results) => {
      // The AppImage needs no libfuse2 (16z): the AppImage project's static runtime in place of
      // the one app-builder writes, the squashfs untouched; then the six old libraries
      // app-builder copies into an x64 AppImage's usr/lib (one of them GPL-3) taken out of the
      // squashfs, since Capy needs none (scripts/appimage-runtime.js). The maker has an option
      // for neither
      for (const result of results) {
        if (result.platform !== 'linux') continue
        for (const artifact of result.artifacts) {
          if (!artifact.endsWith('.AppImage')) continue
          const appimage = require('./scripts/appimage-runtime')
          await appimage.useStaticRuntime(artifact, result.arch)
          await appimage.withoutBundledLibraries(artifact)
        }
      }
      for (const result of results) {
        if (result.platform !== 'win32') continue
        for (const artifact of result.artifacts) {
          if (!artifact.endsWith('.msix')) continue
          const standardDir = path.join(__dirname, 'out', `${appName}-win32-${result.arch}`)
          fs.mkdirSync(standardDir, { recursive: true })
          const dest = path.join(standardDir, path.basename(artifact))
          fs.renameSync(artifact, dest)
          fs.mkdirSync(path.dirname(artifact), { recursive: true })
          fs.copyFileSync(dest, artifact)
          result.artifacts[result.artifacts.indexOf(artifact)] = dest
        }
      }
    }
  },

  plugins: [
    {
      name: 'electron-forge-plugin-universal-prebuilds',
      config: {}
    },
    {
      name: 'electron-forge-plugin-prune-prebuilds',
      config: {}
    }
  ]
}

function pruneScopedPrebuilds(modules, platform, arch) {
  for (const scope of readdir(modules)) {
    if (!scope.startsWith('@')) continue
    for (const name of readdir(path.join(modules, scope))) {
      const dir = path.join(modules, scope, name)
      for (const host of readdir(path.join(dir, 'prebuilds'))) {
        if (host === platform + '-' + arch || host.endsWith('-universal')) continue
        fs.rmSync(path.join(dir, 'prebuilds', host), { recursive: true, force: true })
      }
      const own = path.join(dir, 'prebuilds', platform + '-' + arch)
      const universal = path.join(dir, 'prebuilds', platform + '-universal')
      if (platform === 'darwin' && fs.existsSync(own)) {
        if (fs.existsSync(universal)) fs.rmSync(own, { recursive: true, force: true })
        else fs.renameSync(own, universal)
      }
      pruneScopedPrebuilds(path.join(dir, 'node_modules'), platform, arch)
    }
  }
  for (const name of readdir(modules)) {
    if (name.startsWith('@')) continue
    pruneScopedPrebuilds(path.join(modules, name, 'node_modules'), platform, arch)
  }
}

// 1.0.21: an npm dependency the window loads from its copy under renderer/vendor/
// (@ciranda/backdrop, scripts/vendor-backdrop.js: the window loads nothing outside its own
// folder, electron/guard.js, and main and the worker never require it) would ship twice, the same
// files in node_modules too: that copy leaves the app, and the notices list the package from the
// one under renderer/vendor/ (fixed.json's included, `npm`). An ignore pattern would leave the
// package's folder there, empty: the packager asks its pruner, never ignore, about a module's own
// folder, and keeps a production one
function withoutVendoredPackages(modules) {
  for (const entry of require('./scripts/notices/fixed.json').included) {
    if (!entry.npm) continue
    fs.rmSync(path.join(modules, entry.npm), { recursive: true, force: true })
    const scope = path.dirname(path.join(modules, entry.npm))
    if (scope !== modules && fs.existsSync(scope) && readdir(scope).length === 0) {
      fs.rmdirSync(scope)
    }
  }
}

function readdir(dir) {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}
