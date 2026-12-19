// A board as a PDF: one page holding the board's picture, a JPEG the page drew, which
// a PDF carries as it is (DCTDecode), so nothing has to be decoded or compressed here and no
// library is needed. The page is the picture's size, in points (a CSS pixel is 0.75 pt), kept
// under the 200 inches a PDF page may be.
const MAX_SIDE = 14400 // pt

// pdfOfJpeg(bytes: Uint8Array, width, height (CSS px)) → Blob of application/pdf
export function pdfOfJpeg(jpeg, pixelsWide, pixelsHigh, { width, height } = {}) {
  let w = (width || pixelsWide) * 0.75
  let h = (height || pixelsHigh) * 0.75
  if (!(w > 0) || !Number.isFinite(w)) w = 1 // no size (NaN, 0) is a point, not a broken page
  if (!(h > 0) || !Number.isFinite(h)) h = 1
  const scale = Math.min(1, MAX_SIDE / w, MAX_SIDE / h)
  w = Math.round(w * scale * 100) / 100
  h = Math.round(h * scale * 100) / 100
  const encoder = new TextEncoder()
  const parts = []
  const offsets = []
  let length = 0
  const push = (chunk) => {
    const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk
    parts.push(bytes)
    length += bytes.length
  }
  const object = (n, body) => {
    offsets[n] = length
    push(`${n} 0 obj\n${body}\nendobj\n`)
  }
  push('%PDF-1.4\n%âãÏÓ\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  object(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] ` +
      '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'
  )
  offsets[4] = length
  push(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelsWide} /Height ${pixelsHigh} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
  )
  push(jpeg)
  push('\nendstream\nendobj\n')
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`
  object(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
  const xref = length
  let table = 'xref\n0 6\n0000000000 65535 f \n'
  for (let n = 1; n <= 5; n++) table += String(offsets[n]).padStart(10, '0') + ' 00000 n \n'
  push(table + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}
