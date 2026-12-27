const SVG = 'http://www.w3.org/2000/svg'

const FLAGS = {
  en: `
    <rect width="48" height="48" fill="#ffffff"/>
    <g fill="#b22234">
      <rect y="0" width="48" height="5.4"/><rect y="10.8" width="48" height="5.4"/>
      <rect y="21.6" width="48" height="5.4"/><rect y="32.4" width="48" height="5.4"/>
      <rect y="43.2" width="48" height="5.4"/>
    </g>
    <rect width="24" height="26.8" fill="#3c3b6e"/>
    <g fill="#ffffff">
      <circle cx="12" cy="5" r="1.45"/><circle cx="19.1" cy="5" r="1.45"/>
      <circle cx="8.6" cy="10" r="1.45"/><circle cx="15.5" cy="10" r="1.45"/>
      <circle cx="5" cy="14.8" r="1.45"/><circle cx="12" cy="14.8" r="1.45"/>
      <circle cx="19.1" cy="14.8" r="1.45"/>
      <circle cx="8.6" cy="19.8" r="1.45"/><circle cx="15.5" cy="19.8" r="1.45"/>
    </g>`,
  'pt-BR': `
    <rect width="48" height="48" fill="#439e49"/>
    <path d="M4.3 24 24 7.3 43.7 24 24 40.7Z" fill="#fcdd48" stroke="#fcdd48" stroke-width="1" stroke-linejoin="round"/>
    <circle cx="24" cy="24.2" r="9.5" fill="#12307a"/>
    <path d="M14.8 21.6Q24.5 17.4 33.6 24.6" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>`,
  es: `
    <rect width="48" height="48" fill="#a32a25"/>
    <rect y="12" width="48" height="24" fill="#e8bc3c"/>
    <rect x="11" y="18.4" width="6.8" height="11.8" rx="2" fill="#b5432a"/>`,
  ar: `
    <rect width="48" height="48" fill="#1f7a4d"/>
    <circle cx="24" cy="24" r="14.6" fill="none" stroke="#ffffff" stroke-width="2" stroke-dasharray="2.5 1.6"/>
    <g fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round">
      <path d="M23.2 34.8A10.8 10.8 0 0 1 14.6 20.8"/><path d="M24.8 34.8A10.8 10.8 0 0 0 33.4 20.8"/>
    </g>
    <g fill="#ffffff"><ellipse cx="19.6" cy="34.9" rx="2" ry="0.9" transform="rotate(-123 19.6 34.9)"/><ellipse cx="15.2" cy="31.9" rx="2" ry="0.9" transform="rotate(-97 15.2 31.9)"/><ellipse cx="12.7" cy="27.3" rx="2" ry="0.9" transform="rotate(-71 12.7 27.3)"/><ellipse cx="12.4" cy="22.0" rx="2" ry="0.9" transform="rotate(-45 12.4 22.0)"/><ellipse cx="14.5" cy="17.1" rx="2" ry="0.9" transform="rotate(-19 14.5 17.1)"/><ellipse cx="28.4" cy="34.9" rx="2" ry="0.9" transform="rotate(-57 28.4 34.9)"/><ellipse cx="32.8" cy="31.9" rx="2" ry="0.9" transform="rotate(-83 32.8 31.9)"/><ellipse cx="35.3" cy="27.3" rx="2" ry="0.9" transform="rotate(-109 35.3 27.3)"/><ellipse cx="35.6" cy="22.0" rx="2" ry="0.9" transform="rotate(-135 35.6 22.0)"/><ellipse cx="33.5" cy="17.1" rx="2" ry="0.9" transform="rotate(-161 33.5 17.1)"/></g>
    <path d="M16 22.4A8.6 8.6 0 0 0 32 22.4A10.6 10.6 0 0 1 16 22.4Z" fill="#ffffff"/>
    <path d="M18.6 22.2Q21.4 18.8 23.8 21.6T29.4 19.4M26.2 14.8V20M20.6 17.6V20.4" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round"/>`,
  'zh-CN': `<rect width="48" height="48" fill="#de2910"/><path d="M16.0 12.4L17.7 17.7L23.2 17.7L18.8 20.9L20.5 26.1L16.0 22.9L11.5 26.1L13.2 20.9L8.8 17.7L14.3 17.7ZM27.9 8.6L27.8 10.4L29.6 11.1L27.8 11.6L27.7 13.5L26.7 11.9L24.8 12.5L26.0 11.0L25.0 9.4L26.7 10.0ZM33.3 14.2L32.5 15.8L33.8 17.2L32.0 16.9L31.1 18.6L30.8 16.7L28.9 16.4L30.6 15.5L30.3 13.7L31.7 15.0ZM31.5 19.9L32.1 21.7L34.0 21.7L32.4 22.8L33.0 24.6L31.5 23.5L30.0 24.6L30.6 22.8L29.0 21.7L30.9 21.7ZM27.9 25.1L27.8 26.9L29.6 27.6L27.8 28.1L27.7 30.0L26.7 28.4L24.8 29.0L26.0 27.5L25.0 25.9L26.7 26.5Z" fill="#ffde00"/>`,
  fr: `<rect width="16" height="48" fill="#0055a4"/><rect x="16" width="16" height="48" fill="#ffffff"/><rect x="32" width="16" height="48" fill="#ef4135"/>`,
  it: `<rect width="16" height="48" fill="#009246"/><rect x="16" width="16" height="48" fill="#ffffff"/><rect x="32" width="16" height="48" fill="#ce2b37"/>`,
  de: `<rect width="48" height="16" fill="#000000"/><rect y="16" width="48" height="16" fill="#dd0000"/><rect y="32" width="48" height="16" fill="#ffce00"/>`,
  nl: `<rect width="48" height="16" fill="#ae1c28"/><rect y="16" width="48" height="16" fill="#ffffff"/><rect y="32" width="48" height="16" fill="#21468b"/>`,
  pl: `<rect width="48" height="24" fill="#ffffff"/><rect y="24" width="48" height="24" fill="#dc143c"/>`,
  ru: `<rect width="48" height="16" fill="#ffffff"/><rect y="16" width="48" height="16" fill="#0039a6"/><rect y="32" width="48" height="16" fill="#d52b1e"/>`,
  uk: `<rect width="48" height="24" fill="#0057b7"/><rect y="24" width="48" height="24" fill="#ffd700"/>`,
  tr: `<rect width="48" height="48" fill="#e30a17"/><circle cx="19.5" cy="24" r="10.5" fill="#ffffff"/><circle cx="22.1" cy="24" r="8.4" fill="#e30a17"/><path d="M27.0 24.0L30.5 22.9L30.5 19.2L32.6 22.2L36.0 21.1L33.9 24.0L36.0 26.9L32.6 25.8L30.5 28.8L30.5 25.1Z" fill="#ffffff"/>`,
  ja: `<rect width="48" height="48" fill="#ffffff"/><circle cx="24" cy="24" r="12.5" fill="#bc002d"/>`,
  ko: `<rect width="48" height="48" fill="#ffffff"/><g transform="rotate(33.7 24 24)"><circle cx="24" cy="24" r="9.6" fill="#cd2e3a"/><path d="M14.4 24A4.8 4.8 0 0 0 24 24A4.8 4.8 0 0 1 33.6 24A9.6 9.6 0 0 1 14.4 24Z" fill="#0047a0"/></g><g fill="none" stroke="#000000" stroke-width="1.6"><path d="M5.6 20.2v7.6M8.1 20.2v7.6M10.6 20.2v7.6" transform="rotate(33.7 24 24)"/><path d="M5.6 20.2v7.6M8.1 20.2v3.3M8.1 24.5v3.3M10.6 20.2v7.6" transform="rotate(-33.7 24 24)"/><path d="M5.6 20.2v3.3M5.6 24.5v3.3M8.1 20.2v7.6M10.6 20.2v3.3M10.6 24.5v3.3" transform="rotate(146.3 24 24)"/><path d="M5.6 20.2v3.3M5.6 24.5v3.3M8.1 20.2v3.3M8.1 24.5v3.3M10.6 20.2v3.3M10.6 24.5v3.3" transform="rotate(213.7 24 24)"/></g>`,
  hi: `<rect width="48" height="16" fill="#ff9933"/><rect y="16" width="48" height="16" fill="#ffffff"/><rect y="32" width="48" height="16" fill="#138808"/><circle cx="24" cy="24" r="6" fill="none" stroke="#000080" stroke-width="1.3"/><path d="M18.0 24.0L30.0 24.0M18.8 21.0L29.2 27.0M21.0 18.8L27.0 29.2M24.0 18.0L24.0 30.0M27.0 18.8L21.0 29.2M29.2 21.0L18.8 27.0" stroke="#000080" stroke-width="0.6"/>`
}

const LABELS = { ar: 'Arabic (Modern Standard)' }

export function flag(code) {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 48 48')
  svg.setAttribute('focusable', 'false')
  if (LABELS[code]) {
    // English on purpose, like the card's Latin name, so the way back reads in any language
    svg.setAttribute('role', 'img')
    svg.setAttribute('aria-label', LABELS[code])
    svg.setAttribute('lang', 'en')
  } else {
    svg.setAttribute('aria-hidden', 'true')
  }
  svg.classList.add('lang-flag__art')
  svg.innerHTML = FLAGS[code] || FLAGS.en
  return svg
}
