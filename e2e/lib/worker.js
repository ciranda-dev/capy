const { execFileSync } = require('child_process')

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
