// AI tools: `Capy --mcp` is the MCP server an AI tool starts. It joins the tool's stdin and stdout to
// the running Capy's socket (capy-worker's mcp-relay), so nothing in this process reads a room
const net = require('net')
const path = require('path')
const relay = require('capy-worker/lib/mcp-relay')

const ALIAS = 'capy.exe'

// what the AI tool runs, as Settings shows it: the way this install is started from a terminal
function commandOf({ execPath, packaged, windowsStore, appDir, storage, env }) {
  const flags = ['--mcp', ...(storage ? ['--storage', storage] : [])]
  if (!packaged) return { command: execPath, args: [appDir, ...flags] }
  // the MSIX's own folder is closed to other apps and moves with each version; its alias stays
  if (windowsStore) {
    return {
      command: path.win32.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', ALIAS),
      args: flags
    }
  }
  if (env.APPIMAGE) return { command: env.APPIMAGE, args: flags }
  if (env.SNAP_INSTANCE_NAME) {
    return { command: 'snap', args: ['run', env.SNAP_INSTANCE_NAME, ...flags] }
  }
  if (env.FLATPAK_ID) return { command: 'flatpak', args: ['run', env.FLATPAK_ID, ...flags] }
  return { command: execPath, args: flags }
}

// Electron's main process on Windows gives process.stdin no handle, though fd 0 is the AI tool's pipe
function stdinOf(app) {
  if (process.platform !== 'win32') return process.stdin
  try {
    return new net.Socket({ fd: 0, readable: true, writable: false }).on('error', () => app.exit(1))
  } catch {
    return process.stdin
  }
}

function serve(app, dir) {
  app.dock?.hide()
  relay(dir, {
    stdin: stdinOf(app),
    stdout: process.stdout,
    stderr: process.stderr,
    // once what was written has reached the AI tool
    exit: (code) => process.stdout.write('', () => process.stderr.write('', () => app.exit(code)))
  })
}

module.exports = { ALIAS, commandOf, serve }
