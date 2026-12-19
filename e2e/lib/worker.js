// The Bare worker of the app this scenario runs in: a child of the Electron main process that
// runs workers/main.js. Its pid is how a scenario tells that the worker was left alone (a window
// that reloads for the language, 11.3) and not started again. Plain Node and `ps`, so it works
// in the app's main process, where the scenarios run
const { execFileSync } = require('child_process')

// The pids of the processes under this one whose command runs the given worker file
function pids(file = 'workers/main.js') {
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command='], { encoding: 'utf8' })
  const found = []
  for (const line of out.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)
    if (!match) continue
    const [, pid, ppid, command] = match
    if (Number(ppid) === process.pid && command.includes(file)) found.push(Number(pid))
  }
  return found
}

module.exports = { pids }
