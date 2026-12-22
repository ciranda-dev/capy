import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'

const bridge = window.bridge

export async function shareScreen(open, { sound = false } = {}) {
  if ((await whosePicker()) === 'system') {
    let armed = false
    try {
      armed = (await bridge.chooseScreen('system')) === true
      if (armed) return await open({ sound })
    } catch (err) {
      if (err?.name !== 'NotAllowedError') throw err
    } finally {
      if (armed) bridge.chooseScreen('none').catch(() => {})
    }
    if ((await whosePicker()) === 'system') return null
  }
  if (!(await pickScreen(sound))) return null
  return await open({ sound })
}

// Share sound stays hidden until a call between two computers has shown it brings no echo
export function soundShareable() {
  return Promise.resolve(false)
}

async function whosePicker() {
  try {
    return (await bridge.screenPicker?.()) === 'system' ? 'system' : 'capy'
  } catch {
    return 'capy'
  }
}

export function pickScreen(sound = false) {
  return new Promise((resolve) => {
    let picked = false
    const modal = new Modal({ label: t('Share your screen'), onClose: () => resolve(picked) })
    let tab = 'screen'
    let list = []
    let chosen = null

    const grid = h('div', { class: 'screen-pick__grid', role: 'listbox' })
    const tabs = h('div', { class: 'screen-pick__tabs', role: 'tablist' })
    const share = h(
      'button',
      { type: 'button', class: 'btn btn--primary', disabled: true },
      t('Share')
    )
    const cancel = h('button', { type: 'button', class: 'btn btn--quiet' }, t('Cancel'))
    cancel.addEventListener('click', () => modal.close())
    share.addEventListener('click', async () => {
      if (!chosen) return
      try {
        picked = await bridge.chooseScreen(chosen.id, sound)
      } catch {
        picked = false
      }
      modal.close()
    })

    function draw() {
      tabs.replaceChildren(
        ...[
          ['screen', t('Screens')],
          ['window', t('Windows')]
        ].map(([id, label]) => {
          const count = list.filter((source) => source.kind === id).length
          const button = h(
            'button',
            {
              type: 'button',
              role: 'tab',
              class: 'screen-pick__tab' + (tab === id ? ' is-on' : ''),
              'aria-selected': String(tab === id)
            },
            label + (count ? ' · ' + count : '')
          )
          button.addEventListener('click', () => {
            tab = id
            draw()
          })
          return button
        })
      )
      const shown = list.filter((source) => source.kind === tab)
      if (shown.length === 0) {
        grid.replaceChildren(
          h(
            'p',
            { class: 'screen-pick__empty' },
            tab === 'screen' ? t('No screens to share.') : t('No windows to share.')
          )
        )
      } else {
        grid.replaceChildren(...shown.map(item))
      }
      share.disabled = !chosen
    }

    function item(source) {
      const isChosen = chosen?.id === source.id
      const button = h(
        'button',
        {
          type: 'button',
          role: 'option',
          'aria-selected': String(isChosen),
          class: 'screen-pick__item' + (isChosen ? ' is-chosen' : ''),
          title: source.name
        },
        h(
          'span',
          { class: 'screen-pick__thumb' },
          source.thumbnail
            ? h('img', { src: source.thumbnail, alt: '' })
            : icon(source.kind === 'screen' ? 'laptop' : 'screenShare')
        ),
        h(
          'span',
          { class: 'screen-pick__name' },
          source.icon ? h('img', { class: 'screen-pick__icon', src: source.icon, alt: '' }) : null,
          h('span', {}, source.name)
        )
      )
      button.addEventListener('click', () => {
        chosen = source
        draw()
      })
      button.addEventListener('dblclick', () => {
        chosen = source
        share.click()
      })
      return button
    }

    function blocked(access) {
      const open = h(
        'button',
        { type: 'button', class: 'btn btn--primary' },
        icon('settings'),
        t('Open System Settings')
      )
      open.addEventListener('click', () => bridge.openScreenSettings())
      modal.setContent(
        modalHead(
          t('Allow screen recording'),
          access === 'not-determined'
            ? t(
                'macOS is asking whether Capy may record the screen. Allow it, then come back and share.'
              )
            : t(
                'macOS doesn’t let Capy record the screen yet. Turn Capy on in System Settings → Privacy & Security → Screen & System Audio Recording, then quit and reopen Capy.'
              )
        ),
        modalActions(cancel, open)
      )
    }

    modal.open(
      modalHead(
        t('Share your screen'),
        t('Everyone in the call sees it. Pick a whole screen or one window.')
      ),
      h('p', { class: 'screen-pick__loading' }, t('Looking for screens and windows…'))
    )
    modal.dialog.classList.add('screen-pick')

    Promise.all([bridge.screenAccess(), bridge.screenSources()])
      .catch(() => ['granted', []])
      .then(([access, sources]) => {
        if (!modal.isOpen) return
        list = Array.isArray(sources) ? sources : []
        if (list.length === 0 && access !== 'granted') return blocked(access)
        tab = list.some((source) => source.kind === 'screen') ? 'screen' : 'window'
        chosen = list.find((source) => source.kind === tab) || null
        modal.setContent(
          modalHead(
            t('Share your screen'),
            t('Everyone in the call sees it. Pick a whole screen or one window.')
          ),
          tabs,
          grid,
          modalActions(cancel, share)
        )
        draw()
      })
  })
}
