// Picking what to share in a call. On macOS 15 and later the system's own picker does it (electron/screen.js):
// Capy asks main to let the next getDisplayMedia open it, and sees only what the person picks there. Elsewhere
// Capy's picker shows the screens and windows main lists, as thumbnails in two tabs, and Share tells main the
// pick, which hands it to the call's next getDisplayMedia (media/camera.js openScreen). On a macOS before 15
// nothing is listed until Capy may record the screen: then it says where to allow it.
import { h } from '../chat/dom.js'
import { Modal, modalHead, modalActions } from '../chat/modal.js'
import { icon } from '../../ui/icons.js'
import { t } from '../../i18n.js'

const bridge = window.bridge

// The stream to share, from whichever picker this computer has (`open` is openScreen), or null
// when the person picked nothing. macOS's picker closed with nothing picked rejects
// getDisplayMedia as "not allowed", which is no error to show; when it turns out this Mac has no
// such picker after all (main says so from then on), Capy's own opens instead
export async function shareScreen(open) {
  if ((await whosePicker()) === 'system') {
    let armed = false
    try {
      armed = (await bridge.chooseScreen('system')) === true
      if (armed) return await open()
    } catch (err) {
      if (err?.name !== 'NotAllowedError') throw err
    } finally {
      if (armed) bridge.chooseScreen('none').catch(() => {})
    }
    if ((await whosePicker()) === 'system') return null
  }
  if (!(await pickScreen())) return null
  return await open()
}

async function whosePicker() {
  try {
    return (await bridge.screenPicker?.()) === 'system' ? 'system' : 'capy'
  } catch {
    return 'capy'
  }
}

// Resolves with true once a screen or window is picked (and told to main), false otherwise
export function pickScreen() {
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
        picked = await bridge.chooseScreen(chosen.id)
      } catch {
        picked = false // main would not hand it over: the picker closes, nothing is shared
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

    // macOS hasn't let Capy record the screen: where to allow it, and that Capy restarts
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

    // …and when main can't list them, the picker says so instead of looking for ever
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
