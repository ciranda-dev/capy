// Helpers for Settings on top of the harness's `h`: open a tab, set a select, go back. A
// scenario uses them as `const settings = require('../lib/settings')(h)` (see e2e/README.md)
module.exports = function settings(h) {
  const { js, until, click, clickSelector } = h

  // Opens Settings from the sidebar's card (or the rail's) on the tab with this label, as the
  // menu shows it ('Notes & AI', 'Appearance'…, in the app's language)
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

  // Picks `value` in the select whose aria-label is `label`, as a person would: the list opens and
  // the option is clicked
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

  // Turns the switch whose aria-label is `label` in the open tab on or off, as a person would
  // (a click), and says whether it was on before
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

  // Link previews are off until a person turns them on: Settings → Privacy & security → Link
  // previews, then back to the rooms. Says whether they were on before
  async function linkPreviews(on = true) {
    await open('Privacy & security')
    const was = await turn('Link previews', on)
    await close()
    return was
  }

  // The device settings as kept in localStorage (capy:settings)
  function stored() {
    return js(() => JSON.parse(localStorage.getItem('capy:settings') || '{}'))
  }

  // Back to the rooms
  async function close() {
    await clickSelector('.set-side__back')
    await until(() => document.getElementById('app')?.dataset.view === 'main', 'back to the rooms')
  }

  return { open, select, turn, linkPreviews, stored, close }
}
