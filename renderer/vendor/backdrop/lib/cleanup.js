// The model's mask, cleaned on the CPU before it is drawn (256 × 144 bytes: well under a
// millisecond). Pure, so it is tested in Node.
//
// 1. Hysteresis: a region counts as a person when it reaches HIGH somewhere; it then extends over
//    every connected pixel at LOW or more. A faint blotch that never reaches HIGH goes.
// 2. Islands: of those regions, the biggest is the person; another is kept only when it is at
//    least KEEP_RATIO of it (a second person), so a stray piece of the room goes.
// 3. Holes: a background region enclosed by the person (not touching the frame's edge) smaller
//    than HOLE_RATIO of the frame is filled.
// 4. The kept regions are grown by GROW pixels, so the soft edge the model gave them stays: the
//    values there are the model's own, everything outside is 0.
//
// The GPU path uses the same analysis as a gate (gate()): computed from one frame's mask while the
// GPU runs the model on the next, and applied to that next mask, so the CPU never waits for the
// GPU. It is grown by GATE_GROW, more than GROW, so a person who moved since keeps their edge.

export const HIGH = 153 // 0.6
export const LOW = 77 // 0.3
export const KEEP_RATIO = 0.2
export const HOLE_RATIO = 0.004
export const GROW = 2
export const GATE_GROW = 4
export const GATE_KEEP = 128 // gate(): the model's value stands
export const GATE_FILL = 255 // gate(): a filled hole

// Labels the 4-connected regions of the pixels where inside[i] is 1. → { labels: Int32Array (−1
// outside), sizes: number[] }
export function regions(
  width,
  height,
  inside,
  labels = new Int32Array(width * height),
  stack = new Int32Array(width * height)
) {
  labels.fill(-1)
  const sizes = []
  for (let start = 0; start < width * height; start++) {
    if (labels[start] !== -1 || !inside[start]) continue
    const id = sizes.length
    let size = 0
    let top = 0
    stack[top++] = start
    labels[start] = id
    while (top > 0) {
      const i = stack[--top]
      size++
      const x = i % width
      if (x > 0 && labels[i - 1] === -1 && inside[i - 1]) {
        labels[i - 1] = id
        stack[top++] = i - 1
      }
      if (x < width - 1 && labels[i + 1] === -1 && inside[i + 1]) {
        labels[i + 1] = id
        stack[top++] = i + 1
      }
      if (i >= width && labels[i - width] === -1 && inside[i - width]) {
        labels[i - width] = id
        stack[top++] = i - width
      }
      if (i < width * (height - 1) && labels[i + width] === -1 && inside[i + width]) {
        labels[i + width] = id
        stack[top++] = i + width
      }
    }
    sizes.push(size)
  }
  return { labels, sizes }
}

// createCleaner(width, height, options) → clean(mask, out, gate = false): mask and out are
// Uint8Arrays of width × height (0…255), rows top first. With gate, out gets 0 (dropped),
// GATE_KEEP (the model's value stands) or GATE_FILL (a filled hole) instead of the cleaned mask,
// grown by gateGrow. Reuses its buffers frame after frame
export function createCleaner(
  width,
  height,
  {
    high = HIGH,
    low = LOW,
    keepRatio = KEEP_RATIO,
    holeRatio = HOLE_RATIO,
    grow = GROW,
    gateGrow = GATE_GROW
  } = {}
) {
  const n = width * height
  const labels = new Int32Array(n)
  const stack = new Int32Array(n)
  const keep = new Uint8Array(n)
  const grown = new Uint8Array(n)
  const row = new Uint8Array(n)
  const flags = new Uint8Array(n)
  const holeMax = Math.round(holeRatio * n)

  return (mask, out, gate = false) => {
    const reach = gate ? gateGrow : grow
    // 1 + 2: the regions at LOW, which of them reach HIGH, and the biggest of those
    for (let i = 0; i < n; i++) flags[i] = mask[i] >= low ? 1 : 0
    const weak = regions(width, height, flags, labels, stack)
    const strong = new Int32Array(weak.sizes.length)
    for (let i = 0; i < n; i++) if (mask[i] >= high) strong[labels[i]]++
    let biggest = 0
    for (let id = 0; id < strong.length; id++) {
      if (strong[id] > 0 && weak.sizes[id] > biggest) biggest = weak.sizes[id]
    }
    const kept = new Uint8Array(weak.sizes.length)
    for (let id = 0; id < kept.length; id++) {
      kept[id] = strong[id] > 0 && weak.sizes[id] >= keepRatio * biggest ? 1 : 0
    }
    for (let i = 0; i < n; i++) keep[i] = labels[i] >= 0 && kept[labels[i]] ? 1 : 0

    // 3: small enclosed holes
    for (let i = 0; i < n; i++) flags[i] = keep[i] ? 0 : 1
    const back = regions(width, height, flags, labels, stack)
    const edge = new Uint8Array(back.sizes.length)
    for (let x = 0; x < width; x++) {
      if (labels[x] >= 0) edge[labels[x]] = 1
      if (labels[n - width + x] >= 0) edge[labels[n - width + x]] = 1
    }
    for (let y = 0; y < height; y++) {
      if (labels[y * width] >= 0) edge[labels[y * width]] = 1
      if (labels[y * width + width - 1] >= 0) edge[labels[y * width + width - 1]] = 1
    }

    // 4: grow what is kept (a square of GROW, as two passes)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let any = 0
        for (let d = -reach; d <= reach && !any; d++) {
          const xx = x + d
          if (xx >= 0 && xx < width) any = keep[y * width + xx]
        }
        row[y * width + x] = any
      }
    }
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let any = 0
        for (let d = -reach; d <= reach && !any; d++) {
          const yy = y + d
          if (yy >= 0 && yy < height) any = row[yy * width + x]
        }
        grown[y * width + x] = any
      }
    }
    for (let i = 0; i < n; i++) {
      const hole = labels[i] >= 0 && !edge[labels[i]] && back.sizes[labels[i]] <= holeMax
      if (gate) out[i] = hole ? GATE_FILL : grown[i] ? GATE_KEEP : 0
      else out[i] = hole ? 255 : grown[i] ? mask[i] : 0
    }
    return out
  }
}
