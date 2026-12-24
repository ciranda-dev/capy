const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const plink = require('pear-link')
const { FuseV1Options, FuseVersion } = require('@electron/fuses')

const pkg = require('./package.json')
const macTexts = require('./scripts/mac-texts')
const appName = pkg.productName ?? pkg.name
const appManifest = path.join(__dirname, 'build', 'AppxManifest.xml')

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

function electronDist() {
  require('electron')
  return path.join(__dirname, 'node_modules', 'electron', 'dist')
}

let packagerConfig = {
  icon: 'build/icon',
  protocols: [{ name: appName, schemes: [pkg.name] }],
  derefSymlinks: true,
  appCopyright: 'Copyright © 2026 Ciranda. Licensed under the AGPL-3.0-only.',
  win32metadata: { CompanyName: 'Ciranda' },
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
  ...(process.platform === 'darwin'
    ? {
        extraResource: [
          path.join(electronDist(), 'LICENSE'),
          path.join(electronDist(), 'LICENSES.chromium.html')
        ]
      }
    : {}),
  extendInfo: macTexts.USAGE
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
    ...(process.env.KEYCHAIN_PROFILE
      ? { osxNotarize: { tool: 'notarytool', keychainProfile: process.env.KEYCHAIN_PROFILE } }
      : {})
  }
}

const linuxIcons = [16, 32, 64, 128, 256, 512]

const linuxPackage = {
  bin: appName,
  genericName: 'Meeting rooms',
  description: 'Private peer-to-peer meeting rooms',
  productDescription: pkg.description,
  homepage: pkg.capy.site,
  categories: ['Network', 'InstantMessaging', 'AudioVideo'],
  mimeType: ['x-scheme-handler/' + pkg.name],
  icon: Object.fromEntries(
    linuxIcons.map((size) => [`${size}x${size}`, `build/icon/icon-${size}x${size}.png`])
  )
}

module.exports = {
  packagerConfig,
  // uiohook-napi ships N-API prebuilds for every platform: building it again needs a compiler the runners may not have
  rebuildConfig: { ignoreModules: ['uiohook-napi'] },

  makers: [
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      config: { icon: path.join(__dirname, 'build', 'icon.icns') }
    },
    {
      name: '@electron-forge/maker-msix',
      platforms: ['win32'],
      config: {
        appManifest,
        // with no certificate given, make signs with one it creates for this publisher, which must be the manifest's
        manifestVariables: {
          publisher: /Publisher="([^"]+)"/.exec(fs.readFileSync(appManifest, 'utf-8'))[1]
        },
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
        icons: linuxIcons.map((size) => ({ file: `build/icon/icon-${size}x${size}.png`, size }))
      }
    },
    // a .deb and an .rpm, installed in /usr/lib/capy with capy on the PATH: only root can write there, so
    // Pear's updates are off and a newer package updates them (electron/install.js)
    {
      name: '@electron-forge/maker-deb',
      platforms: ['linux'],
      config: {
        options: {
          ...linuxPackage,
          maintainer: 'Ciranda <hello@ciranda.dev>',
          section: 'net',
          depends: ['libatomic1', 'libasound2', 'libxt6']
        }
      }
    },
    {
      name: '@electron-forge/maker-rpm',
      platforms: ['linux'],
      config: {
        options: {
          ...linuxPackage,
          // Fedora's names, then openSUSE's, as the maker's own defaults do
          requires: ['(libatomic or libatomic1)', '(alsa-lib or libasound2)', '(libXt or libXt6)'],
          scripts: { post: 'scripts/rpm-post.sh' }
        }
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
        snapcraft: {
          summary: 'Private peer-to-peer meeting rooms',
          description:
            'Private peer-to-peer meeting rooms with insights. Invite-only rooms, no accounts, end-to-end encrypted. Capy uses the microphone (audio-record) and the camera (camera) for calls and for voice and video messages, and both are connected by default. The keychain (password-manager-service) is a manual connection, and without it Capy keeps your recovery words in a file only you can read.',
          contact: 'https://capy.ciranda.dev',
          license: 'AGPL-3.0-only',
          issues: 'https://capy.ciranda.dev',
          website: 'https://capy.ciranda.dev',
          app: {
            extensions: ['gnome'],
            plugs: [
              'desktop',
              'desktop-legacy',
              'x11',
              'wayland',
              'opengl',
              'unity7',
              'home',
              'audio-playback',
              'audio-record',
              'camera',
              'network',
              'network-bind',
              'network-status',
              'screen-inhibit-control',
              'browser-support',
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
    // the prebuilds plugins skip scoped packages, which otherwise ship every platform's prebuilds
    packageAfterPrune: (forgeConfig, buildPath, electronVersion, platform, arch) => {
      withInstalled('capy-enterprise', path.join(buildPath, 'node_modules'))
      withoutUnreached(buildPath)
      pruneScopedPrebuilds(
        path.join(buildPath, 'node_modules'),
        platform === 'mas' ? 'darwin' : platform,
        arch
      )
      withoutVendoredPackages(path.join(buildPath, 'node_modules'))
      withGypPrebuilds(
        path.join(buildPath, 'node_modules'),
        platform === 'mas' ? 'darwin' : platform,
        arch
      )
      require('./scripts/notices').write(buildPath, {
        platform: platform === 'mas' ? 'darwin' : platform,
        arch
      })
      // before packager extends Info.plist and signs the bundle
      if (platform === 'darwin' || platform === 'mas') {
        macTexts.write(path.join(buildPath, '..', '..'))
      }
    },
    postPackage: (forgeConfig, { platform, arch, outputPaths }) => {
      for (const out of outputPaths) {
        // Capy's LICENSE replaces Electron's beside the executable, where the .deb and the .rpm take their
        // copyright from; Electron's moves to LICENSE.electron, in every Linux build (the flatpak's too)
        if (platform === 'linux') {
          fs.renameSync(path.join(out, 'LICENSE'), path.join(out, 'LICENSE.electron'))
          fs.copyFileSync(path.join(out, 'resources', 'app', 'LICENSE'), path.join(out, 'LICENSE'))
        }
        const mac = platform === 'darwin' || platform === 'mas'
        const app = mac
          ? path.join(out, appName + '.app', 'Contents', 'Resources', 'app')
          : path.join(out, 'resources', 'app')
        execFileSync(
          process.execPath,
          [
            path.join(__dirname, 'scripts', 'check-prebuilds.js'),
            app,
            mac ? 'darwin' : platform,
            arch
          ],
          { stdio: 'inherit' }
        )
        if (!mac) continue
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

      const msixVersion = pkg.version.replace(/^(\d+\.\d+\.\d+)$/, '$1.0')
      const xml = fs.readFileSync(appManifest, 'utf-8')
      fs.writeFileSync(appManifest, xml.replace(/Version="[^"]*"/, `Version="${msixVersion}"`))
    },
    postMake: async (forgeConfig, results) => {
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
    },
    {
      name: '@electron-forge/plugin-fuses',
      config: {
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false
      }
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

// capy-enterprise is installed beside the app, not in package.json, so the prune drops it and its own dependencies
function withInstalled(name, modules) {
  const from = path.join(__dirname, 'node_modules', name)
  const to = path.join(modules, name)
  if (!fs.existsSync(from) || fs.existsSync(to)) return
  fs.cpSync(from, to, { recursive: true, dereference: true })
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(from, 'package.json'), 'utf8'))
  for (const dependency of Object.keys(dependencies)) withInstalled(dependency, modules)
}

// the prune keeps what a package's test framework needs (see TEST_ONLY): only what the app reaches stays
function withoutUnreached(buildPath) {
  const { reached } = require('./scripts/notices-files')
  const kept = new Set(reached(buildPath, ['capy-enterprise']).map(({ dir }) => path.resolve(dir)))
  const visit = (modules) => {
    for (const name of readdir(modules)) {
      if (name.startsWith('.')) continue
      const dirs = name.startsWith('@')
        ? readdir(path.join(modules, name)).map((scoped) => path.join(modules, name, scoped))
        : [path.join(modules, name)]
      for (const dir of dirs) {
        if (kept.has(path.resolve(dir))) visit(path.join(dir, 'node_modules'))
        else fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  }
  visit(path.join(buildPath, 'node_modules'))
}

// node-gyp-build loads build/Release first, which no rebuild made for this target, and looks for
// prebuilds/<platform>-<arch>, not the darwin-universal the universal-prebuilds plugin names
function withGypPrebuilds(modules, platform, arch) {
  for (const name of readdir(modules)) {
    const dir = path.join(modules, name)
    if (!fs.existsSync(path.join(dir, 'prebuilds'))) continue
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    if (!pkg.dependencies?.['node-gyp-build']) continue
    fs.rmSync(path.join(dir, 'build'), { recursive: true, force: true })
    // what a local @electron/rebuild left in bin/<platform>-<arch>-<abi>
    const bin = path.join(dir, 'bin')
    for (const entry of readdir(bin)) {
      if (/^\w+-\w+-\d+$/.test(entry)) fs.rmSync(path.join(bin, entry), { recursive: true })
    }
    if (fs.existsSync(bin) && readdir(bin).length === 0) fs.rmdirSync(bin)
    const universal = path.join(dir, 'prebuilds', platform + '-universal')
    if (fs.existsSync(universal)) {
      fs.renameSync(universal, path.join(dir, 'prebuilds', platform + '-' + arch))
    }
  }
}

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
