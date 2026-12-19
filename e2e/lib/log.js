// What a role prints: `[role] PASS what`, `[role] FAIL what`, `[role] RESULT: PASS|FAIL`, and
// `[role] ...` notes. The runner shows only these lines; everything else the app logs stays in
// the role's log file in the work dir
function createLog(role) {
  const started = Date.now()
  const out = {
    role,
    failed: false,
    passes: 0,
    log(...parts) {
      for (const line of parts.join(' ').split('\n')) console.log(`[${role}] ` + line)
    },
    // Lines the runner keeps in the log file only
    file(text) {
      console.log(`  ${seconds()} ${text}`)
    },
    check(ok, what) {
      if (ok) out.passes++
      else out.failed = true
      console.log(`[${role}] ${ok ? 'PASS' : 'FAIL'} ${what}`)
      return !!ok
    },
    fail(what) {
      return out.check(false, what)
    },
    // A wait that ran out: printed as a FAIL, thrown so the role stops there
    timeout(what, ms) {
      out.fail(`${what} (waited ${Math.round(ms / 1000)}s)`)
      const err = new Error(`stopped at: ${what}`)
      err.e2e = true
      return err
    },
    result() {
      const ok = !out.failed && out.passes > 0
      console.log(`[${role}] RESULT: ${ok ? 'PASS' : 'FAIL'} (${out.passes} checks, ${seconds()})`)
      if (!ok) out.failed = true
    }
  }
  function seconds() {
    return Math.round((Date.now() - started) / 1000) + 's'
  }
  return out
}

module.exports = { createLog }
