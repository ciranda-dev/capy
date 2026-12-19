module.exports = function settings(h) {
  const { js, until, click, clickSelector } = h

  async function open(label) {
    await until(() => {
      const button = [
        ...document.querySelectorAll('#sidebar .side__me-btn, #sidebar .rail__me')
      ].find((el) => el.getClientRects().length > 0)
      button?.click()
      return document.getElementById('app')?.dataset.view === 'settings'
    }, 'Settings to open')
    await click(label, { within: '.set-side__nav' })
    await until(
      (want) =>
        document.querySelector('.set-nav--active .set-nav__name')?.textContent.trim() === want,
      `the Settings tab ${label}`,
      { args: [label] }
    )
  }

  async function select(label, value) {
    await until(
      (name, want) => {
        const el = [...document.querySelectorAll('.set-main [role="combobox"]')].find(
          (s) => s.getAttribute('aria-label') === name
        )
        if (!el) return false
        if (!document.querySelector('.capy-select__list')) el.click()
        const row = [...document.querySelectorAll('.capy-select__option')].find(
          (option) => option.dataset.value === want
        )
        if (!row) return false
        row.click()
        return el.value === want
      },
      `the "${label}" select to take ${value}`,
      { args: [label, value] }
    )
  }

  async function turn(label, on) {
    const was = await js(
      (name) =>
        [...document.querySelectorAll('.set-main button[role="switch"]')]
          .find((el) => el.getAttribute('aria-label') === name)
          ?.getAttribute('aria-checked') === 'true',
      label
    )
    await until(
      (name, want) => {
        const toggle = [...document.querySelectorAll('.set-main button[role="switch"]')].find(
          (el) => el.getAttribute('aria-label') === name
        )
        if (!toggle) return false
        if (toggle.getAttribute('aria-checked') !== String(want)) toggle.click()
        return toggle.getAttribute('aria-checked') === String(want)
      },
      `the "${label}" switch ${on ? 'on' : 'off'}`,
      { args: [label, on] }
    )
    return was
  }

  async function linkPreviews(on = true) {
    await open('Privacy & security')
    const was = await turn('Link previews', on)
    await close()
    return was
  }

  function stored() {
    return js(() => JSON.parse(localStorage.getItem('capy:settings') || '{}'))
  }

  async function close() {
    await clickSelector('.set-side__back')
    await until(() => document.getElementById('app')?.dataset.view === 'main', 'back to the rooms')
  }

  return { open, select, turn, linkPreviews, stored, close }
}
