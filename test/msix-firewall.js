// the MSIX registers the firewall rule Windows would otherwise prompt for (a cancelled prompt, or
// any answer from a user who isn't an administrator, leaves block rules). The rule names the
// worker's executable by its path in the package, so it must stay the one electron/main.js starts:
// pear-runtime → bare-sidecar's prebuilt bare.exe, under app\resources\app\ (Forge packages without
// asar). A dependency that moves it leaves Capy's worker without its rule
const test = require('brittle')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const manifest = fs.readFileSync(path.join(ROOT, 'build', 'AppxManifest.xml'), 'utf8')

test('should allow the worker’s inbound UDP, named where the package keeps it', (t) => {
  t.ok(
    manifest.includes(
      'xmlns:desktop2="http://schemas.microsoft.com/appx/manifest/desktop/windows10/2"'
    ),
    'the desktop2 namespace'
  )
  t.ok(/IgnorableNamespaces="[^"]*\bdesktop2\b/.test(manifest), 'ignorable, as Microsoft’s example')
  const rules = manifest.match(
    /<desktop2:FirewallRules Executable="([^"]+)">([\s\S]*?)<\/desktop2:FirewallRules>/
  )
  t.ok(rules, 'a windows.firewallRules extension')
  const exe = rules[1]
  t.ok(exe.startsWith('app\\resources\\app\\'), 'under the packaged app')
  const inPackage = exe.slice('app\\resources\\app\\'.length).split('\\')
  t.alike(inPackage.slice(0, 2), ['node_modules', 'bare-sidecar'], 'bare-sidecar’s own Bare')
  const sidecar = path.join(ROOT, 'node_modules', 'bare-sidecar')
  t.ok(fs.existsSync(path.join(sidecar, ...inPackage.slice(2))), 'and that file exists there')
  // the binary bare-sidecar spawns (lib/bare.js: its package's #bare import), on Windows x64
  const { imports } = JSON.parse(fs.readFileSync(path.join(sidecar, 'package.json'), 'utf8'))
  t.is(
    imports['#bare'].win32.x64,
    './' + inPackage.slice(2).join('/'),
    'is the one bare-sidecar spawns on Windows x64'
  )
  t.ok(
    /require\(['"]bare-sidecar['"]\)/.test(
      fs.readFileSync(
        path.join(ROOT, 'node_modules', 'pear-runtime', 'lib', 'run', 'default.js'),
        'utf8'
      )
    ),
    'and pear-runtime runs the workers with it outside Bare'
  )
  t.ok(exe.length <= 256 && exe.endsWith('.exe'), 'as the schema takes it')
  t.ok(/<desktop2:Rule Direction="in" IPProtocol="UDP" Profile="all" \/>/.test(rules[2]))
})

test('should keep the package’s Extensions before its Applications, as the schema orders them', (t) => {
  const extensions = manifest.indexOf('\n  <Extensions>')
  const applications = manifest.indexOf('\n  <Applications>')
  t.ok(extensions > manifest.indexOf('</Capabilities>'), 'after the capabilities')
  t.ok(extensions > 0 && extensions < applications, 'before the applications')
  t.ok(manifest.includes('<rescap:Capability Name="runFullTrust" />'), 'full trust, which it needs')
  t.ok(
    /<Identity Name="Capy" Version="[^"]+" Publisher="CN=Capy"/.test(manifest),
    'identity as it was'
  )
})
