// Lists the physical left/right left in renderer/css: Arabic reads right to left, so the stylesheets use logical
// properties (margin-inline-start, inset-inline-end, text-align: start...). Run it after writing CSS: node
// scripts/rtl-check.js (exits 1 when it finds one). Fine as they are: `left: 50%` with its translate (a centre), a
// `left: 0` with a `right: 0` (a stretch), what css/rtl.css says about a transform or a gradient, and a line
// marked `rtl-ok` (a path, say).
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..', 'renderer')
const BAD =
  /^\s*(margin-left|margin-right|padding-left|padding-right|border-left\b|border-right\b|border-top-left-radius|border-top-right-radius|border-bottom-left-radius|border-bottom-right-radius|float:\s*(left|right)|text-align:\s*(left|right))/
const SIDE = /^\s*(left|right):\s*(.+);/

const files = []
for (const dir of ['css', 'tray']) {
  for (const name of fs.readdirSync(path.join(ROOT, dir))) {
    if (name.endsWith('.css') && name !== 'rtl.css') files.push(path.join(ROOT, dir, name))
  }
}

let found = 0
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, at) => {
    if (line.includes('rtl-ok')) return
    let bad = BAD.test(line)
    const side = line.match(SIDE)
    if (side) {
      const pair = [lines[at - 1], lines[at + 1]].some((other) =>
        /^\s*(left|right):\s*0;/.test(other || '')
      )
      bad = !(side[2] === '50%' || (side[2] === '0' && pair))
    }
    if (bad) {
      found++
      console.log(`${path.relative(ROOT, file)}:${at + 1}  ${line.trim()}`)
    }
  })
}
console.log(`${found} physical left/right declarations`)
process.exitCode = found ? 1 : 0
