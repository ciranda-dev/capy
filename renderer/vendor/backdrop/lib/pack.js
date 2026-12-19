// How tensors and weights sit in RGBA textures for the GPU engine. Pure, so the layout is tested
// in Node against the CPU reference.
//
// A tensor h × w × c is a texture (w · S) × h, S = ceil(c / 4) slices side by side: the texel at
// (x + s · w, y) holds channels 4s … 4s + 3 of pixel (y, x), the missing ones 0.

export function slices(channels) {
  return Math.ceil(channels / 4)
}

export function tensorLayout({ h, w, c }) {
  const s = slices(c)
  return { width: w * s, height: h, slices: s }
}

// h × w × c values (row-major, channels last) → the RGBA texels of tensorLayout
export function packTensor(data, shape) {
  const { width, height, slices: s } = tensorLayout(shape)
  const out = new Float32Array(width * height * 4)
  for (let y = 0; y < shape.h; y++) {
    for (let x = 0; x < shape.w; x++) {
      for (let c = 0; c < shape.c; c++) {
        const slice = c >> 2
        out[(y * width + slice * shape.w + x) * 4 + (c & 3)] = data[(y * shape.w + x) * shape.c + c]
      }
    }
  }
  return { data: out, width, height, slices: s }
}

// The other way: RGBA texels (as readPixels gives them, rows bottom-up = as stored) → h × w × c
export function unpackTensor(rgba, shape) {
  const { width } = tensorLayout(shape)
  const out = new Float32Array(shape.h * shape.w * shape.c)
  for (let y = 0; y < shape.h; y++) {
    for (let x = 0; x < shape.w; x++) {
      for (let c = 0; c < shape.c; c++) {
        out[(y * shape.w + x) * shape.c + c] =
          rgba[(y * width + (c >> 2) * shape.w + x) * 4 + (c & 3)]
      }
    }
  }
  return out
}

// A convolution's weights, out × kh × kw × in (TFLite's OHWI) → texels: (x, y) with
// x = ((ky · kw + kx) · Sin + is) · 4 + j and y = os holds, for input channel 4 · is + j, the
// weights of output channels 4 · os … 4 · os + 3. Four such texels make the mat4 that takes one
// input texel to one output texel
export function packConv(weights, outC, kh, kw, inC) {
  const sin = slices(inC)
  const sout = slices(outC)
  const width = kh * kw * sin * 4
  const data = new Float32Array(width * sout * 4)
  for (let oc = 0; oc < outC; oc++) {
    for (let ky = 0; ky < kh; ky++) {
      for (let kx = 0; kx < kw; kx++) {
        for (let ic = 0; ic < inC; ic++) {
          const x = ((ky * kw + kx) * sin + (ic >> 2)) * 4 + (ic & 3)
          const y = oc >> 2
          data[(y * width + x) * 4 + (oc & 3)] = weights[((oc * kh + ky) * kw + kx) * inC + ic]
        }
      }
    }
  }
  return { data, width, height: sout }
}

// A depthwise convolution's weights, 1 × kh × kw × c → texels (ky · kw + kx, s)
export function packDepthwise(weights, kh, kw, channels) {
  const s = slices(channels)
  const width = kh * kw
  const data = new Float32Array(width * s * 4)
  for (let ky = 0; ky < kh; ky++) {
    for (let kx = 0; kx < kw; kx++) {
      for (let c = 0; c < channels; c++) {
        data[((c >> 2) * width + ky * kw + kx) * 4 + (c & 3)] =
          weights[(ky * kw + kx) * channels + c]
      }
    }
  }
  return { data, width, height: s }
}

// A bias per channel → texels (s, 0); none gives zeros
export function packBias(bias, channels) {
  const s = slices(channels)
  const data = new Float32Array(s * 4)
  if (bias) for (let c = 0; c < channels; c++) data[c] = bias[c]
  return { data, width: s, height: 1 }
}
