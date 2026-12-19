import { report } from '../../../safe.js'
import { markdown } from './boards.js'
import { pdfOfJpeg } from './pdf.js'
import { el } from './ui.js'

export function exportMarkdown(list, nameOf, t) {
  const text = markdown(list, { nameOf, t })
  download(new Blob([text], { type: 'text/markdown' }), 'capy-board.md')
  return text
}

export function exportPdf({ markup, width, height }) {
  return new Promise((resolve) => {
    const image = new window.Image()
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }))
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        const scale = Math.min(2, 8000 / Math.max(width, height))
        canvas.width = Math.round(width * scale)
        canvas.height = Math.round(height * scale)
        const context = canvas.getContext('2d')
        context.scale(scale, scale)
        context.drawImage(image, 0, 0)
        URL.revokeObjectURL(url)
        canvas.toBlob(
          async (blob) => {
            try {
              const bytes = new Uint8Array(await blob.arrayBuffer())
              const pdf = pdfOfJpeg(bytes, canvas.width, canvas.height, { width, height })
              download(pdf, 'capy-canvas.pdf')
              resolve(pdf)
            } catch (err) {
              report(err)
              resolve(null)
            }
          },
          'image/jpeg',
          0.92
        )
      } catch (err) {
        URL.revokeObjectURL(url)
        report(err)
        resolve(null)
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    image.src = url
  })
}

export function exportSvgFile({ markup }) {
  download(new Blob([markup], { type: 'image/svg+xml' }), 'capy-canvas.svg')
}

export function exportPng({ markup, width, height }) {
  return new Promise((resolve) => {
    const image = new window.Image()
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }))
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = width * 2
        canvas.height = height * 2
        const context = canvas.getContext('2d')
        context.scale(2, 2)
        context.drawImage(image, 0, 0)
        URL.revokeObjectURL(url)
        canvas.toBlob((blob) => {
          try {
            download(blob, 'capy-canvas.png')
            resolve(blob)
          } catch (err) {
            report(err)
            resolve(null)
          }
        }, 'image/png')
      } catch (err) {
        URL.revokeObjectURL(url)
        report(err)
        resolve(null)
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    image.src = url
  })
}

function download(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = el('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
