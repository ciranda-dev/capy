// Capy's own select: a pick looks the same on every system, because the list is Capy's and not the
// system's. The closed box opens a list in Capy's colours and Figtree, the picked one has the
// check, the arrows and the letters move through it, Enter picks, Escape closes it, and nothing
// below moves. A screenshot of the open list, the same on macOS, Windows and Linux.

module.exports = {
  order: 65,
  plan: [['a']],
  timeout: 300000,
  speech: false,
  roles: {
    async a(h) {
      const settings = require('../lib/settings')(h)
      await h.signUp(`Ana ${h.tag}`)
      await settings.open('Notes & AI')

      const PICKER = '.set-main [role="combobox"][aria-label="The language I speak"]'

      // There is no system select left in the window
      h.check(
        (await h.js(() => document.querySelectorAll('select').length)) === 0,
        'no native select is left in the window'
      )

      // The tab settles first: its entrance animation ends and the model cards above the box
      // (the language picker sits in the Models card, under them) have the worker's
      // answer, which swaps their Download for "Downloaded" and makes them shorter
      await h.until(
        () =>
          document.querySelector('.set-panel')?.getAnimations().length === 0 &&
          [...document.querySelectorAll('.ai-status__text')].every(
            (line) => line.textContent && line.textContent !== 'Checking…'
          ),
        'the tab to settle'
      )

      // The closed box: a select to a screen reader, with the picked one in it
      const closed = await h.js((sel) => {
        const el = document.querySelector(sel)
        const box = el.getBoundingClientRect()
        return {
          role: el.getAttribute('role'),
          haspopup: el.getAttribute('aria-haspopup'),
          expanded: el.getAttribute('aria-expanded'),
          value: el.value,
          text: el.textContent.trim(),
          box: { top: box.top, left: box.left, width: box.width, height: box.height }
        }
      }, PICKER)
      h.check(
        closed.role === 'combobox' && closed.haspopup === 'listbox' && closed.expanded === 'false',
        'the box is a select to a screen reader (combobox, listbox, closed)'
      )
      h.check(closed.value === 'auto', `it holds the picked one (${closed.value})`)

      // It opens: a list of Capy's own, over what is below, and the box does not move
      await h.clickSelector(PICKER)
      const open = await h.expect(
        (sel) => {
          const el = document.querySelector(sel)
          const list = document.querySelector('.capy-select__list')
          if (!list) return null
          const box = el.getBoundingClientRect()
          const listBox = list.getBoundingClientRect()
          const style = window.getComputedStyle(list)
          const at = document.elementFromPoint(
            listBox.left + listBox.width / 2,
            listBox.top + listBox.height / 2
          )
          return {
            expanded: el.getAttribute('aria-expanded'),
            role: list.getAttribute('role'),
            rows: list.children.length,
            picked: list.querySelector('[aria-selected="true"]')?.textContent.trim(),
            checked: Boolean(
              list.querySelector('[aria-selected="true"] .capy-select__check .icon')
            ),
            radius: style.borderRadius,
            font: style.fontFamily,
            over: Boolean(at && list.contains(at)),
            box: { top: box.top, left: box.left, width: box.width, height: box.height },
            under: listBox.top >= box.bottom,
            above: listBox.bottom <= box.top
          }
        },
        'the list opens under the box',
        { args: [PICKER] }
      )
      h.check(open.expanded === 'true' && open.role === 'listbox', 'the list is a listbox')
      h.check(open.rows === 17, `it lists the languages (${open.rows})`)
      h.check(open.checked, 'the picked one has the check')
      h.check(
        open.radius === '12px' && /Figtree/.test(open.font),
        `it is Capy's own: radius ${open.radius}, ${open.font.split(',')[0]}`
      )
      h.check(open.over, 'and it is over what is below')
      const still = ['top', 'left', 'width', 'height'].every((k) => open.box[k] === closed.box[k])
      h.check(
        still,
        'and the box did not move nor change its size' +
          (still ? '' : ` (${JSON.stringify(closed.box)} → ${JSON.stringify(open.box)})`)
      )
      h.check(
        open.under || open.above,
        'the list opens under the box, or over it when there is no room below'
      )
      await h.shot('select-open')

      // The arrows move through it, Enter picks
      const before = await h.js(
        (sel) => document.querySelector(sel).getAttribute('aria-activedescendant'),
        PICKER
      )
      await h.key(PICKER, 'ArrowDown')
      const after = await h.js(
        (sel) => document.querySelector(sel).getAttribute('aria-activedescendant'),
        PICKER
      )
      h.check(Boolean(after) && after !== before, 'the arrow moves through the list')

      await h.key(PICKER, 'Escape')
      h.check(
        (await h.js(() => !document.querySelector('.capy-select__list'))) === true,
        'Escape closes the list'
      )
      h.check(
        (await h.js((sel) => document.querySelector(sel).value, PICKER)) === 'auto',
        'and the value is the one before'
      )
      h.check(
        (await h.js(() => document.activeElement?.getAttribute('role') === 'combobox')) === true,
        'the focus is back on the box'
      )

      // Enter picks the one the arrows are on
      await h.clickSelector(PICKER)
      await h.key(PICKER, 'ArrowDown')
      await h.key(PICKER, 'Enter')
      const picked = await h.expect(
        (sel) => {
          const el = document.querySelector(sel)
          return el.value !== 'auto' && !document.querySelector('.capy-select__list')
            ? { value: el.value, text: el.textContent.trim() }
            : null
        },
        'the pick is taken',
        { args: [PICKER] }
      )
      h.check(picked.value === 'en', `it picked ${picked.text}`)
      h.check(
        (await settings.stored()).speechLanguage === 'en',
        'and the setting took it (the code that reads value and change still works)'
      )
      await h.shot('select-picked')
    }
  }
}
