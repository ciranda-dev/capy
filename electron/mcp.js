// AI tools: `Capy --mcp` is the MCP server an AI tool starts. It joins the tool's stdin and stdout to
// the running Capy's socket (capy-worker's mcp-relay), so nothing in this process reads a room
const relay = require('capy-worker/lib/mcp-relay')

// what the AI tool runs, as Settings shows it: the way this install is started from a terminal
function commandOf({ execPath, packaged, appDir, storage, env }) {
  const flags = ['--mcp', ...(storage ? ['--storage', storage] : [])]
  if (!packaged) return { command: execPath, args: [appDir, ...flags] }
  if (env.APPIMAGE) return { command: env.APPIMAGE, args: flags }
  if (env.SNAP_INSTANCE_NAME) {
    return { command: 'snap', args: ['run', env.SNAP_INSTANCE_NAME, ...flags] }
  }
  if (env.FLATPAK_ID) return { command: 'flatpak', args: ['run', env.FLATPAK_ID, ...flags] }
  return { command: execPath, args: flags }
}

function serve(app, dir) {
  app.dock?.hide()
  relay(dir, {
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: process.stderr,
    // once what was written has reached the AI tool
    exit: (code) => process.stdout.write('', () => process.stderr.write('', () => app.exit(code)))
  })
}

module.exports = { commandOf, serve }
