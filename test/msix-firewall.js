// the MSIX firewall rule names bare.exe by its package path, so it must stay the one main.js starts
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

test('should declare the camera, the microphone and the networks, so Windows lists Capy in its privacy settings', (t) => {
  const block = manifest.slice(
    manifest.indexOf('<Capabilities>'),
    manifest.indexOf('</Capabilities>')
  )
  for (const name of ['internetClientServer', 'privateNetworkClientServer']) {
    t.ok(block.includes('<Capability Name="' + name + '" />'), name)
  }
  for (const name of ['webcam', 'microphone']) {
    t.ok(block.includes('<DeviceCapability Name="' + name + '" />'), name)
  }
  t.ok(
    block.lastIndexOf('<Capability ') < block.indexOf('<rescap:Capability') &&
      block.lastIndexOf('<rescap:Capability') < block.indexOf('<DeviceCapability'),
    'in the schema order: Capability, rescap:Capability, DeviceCapability'
  )
})
