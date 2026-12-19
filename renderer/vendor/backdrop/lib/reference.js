// The CPU reference: runs a plan (graph.js) on Float32Arrays laid out height × width × channels,
// one plain loop per step. Slow (about 100 ms a frame), never used on frames: the tests check the
// GPU engine and the plan against it, and it against LiteRT's own output. Pure.
import { activate } from './graph.js'

// runPlan(plan, input) → Float32Array of the output, input being h × w × c of the plan's input
export function runPlan(plan, input, { keep = false } = {}) {
  const values = new Map([[plan.input, input]])
  for (const step of plan.steps) values.set(step.output, runStep(plan, step, values))
  const out = values.get(plan.output)
  return keep ? { out, values } : out
}

export function runStep(plan, step, values) {
  const shape = (index) => plan.shapes.get(index)
  switch (step.kind) {
    case 'conv':
      return conv(step, values.get(step.input), shape(step.input), shape(step.output))
    case 'depthwise':
      return depthwise(step, values.get(step.input), shape(step.input), shape(step.output))
    case 'tconv':
      return tconv(step, values.get(step.input), shape(step.input), shape(step.output))
    case 'add':
    case 'mul':
      return binary(step, values.get(step.a), values.get(step.b), shape(step.a))
    case 'act':
      return values.get(step.input).map((x) => activate(step.act, x))
    case 'mean':
      return mean(values.get(step.input), shape(step.input))
    case 'resize':
      return resize(step, values.get(step.input), shape(step.input), shape(step.output))
    default:
      throw new Error('Step ' + step.kind + ' is not run')
  }
}

function conv(step, x, from, to) {
  const { weights, bias, kh, kw, strideH, strideW, dilationH, dilationW, padTop, padLeft } = step
  const out = new Float32Array(to.h * to.w * to.c)
  for (let oy = 0; oy < to.h; oy++) {
    for (let ox = 0; ox < to.w; ox++) {
      for (let oc = 0; oc < to.c; oc++) {
        let sum = bias ? bias[oc] : 0
        for (let ky = 0; ky < kh; ky++) {
          const iy = oy * strideH - padTop + ky * dilationH
          if (iy < 0 || iy >= from.h) continue
          for (let kx = 0; kx < kw; kx++) {
            const ix = ox * strideW - padLeft + kx * dilationW
            if (ix < 0 || ix >= from.w) continue
            const xi = (iy * from.w + ix) * from.c
            const wi = ((oc * kh + ky) * kw + kx) * from.c
            for (let ic = 0; ic < from.c; ic++) sum += x[xi + ic] * weights[wi + ic]
          }
        }
        out[(oy * to.w + ox) * to.c + oc] = activate(step.act, sum)
      }
    }
  }
  return out
}

function depthwise(step, x, from, to) {
  const { weights, bias, kh, kw, strideH, strideW, dilationH, dilationW, padTop, padLeft } = step
  const out = new Float32Array(to.h * to.w * to.c)
  for (let oy = 0; oy < to.h; oy++) {
    for (let ox = 0; ox < to.w; ox++) {
      for (let c = 0; c < to.c; c++) {
        let sum = bias ? bias[c] : 0
        for (let ky = 0; ky < kh; ky++) {
          const iy = oy * strideH - padTop + ky * dilationH
          if (iy < 0 || iy >= from.h) continue
          for (let kx = 0; kx < kw; kx++) {
            const ix = ox * strideW - padLeft + kx * dilationW
            if (ix < 0 || ix >= from.w) continue
            sum += x[(iy * from.w + ix) * from.c + c] * weights[(ky * kw + kx) * to.c + c]
          }
        }
        out[(oy * to.w + ox) * to.c + c] = activate(step.act, sum)
      }
    }
  }
  return out
}

// mediapipe's Convolution2DTransposeBias: each input pixel spreads its kernel over the output
function tconv(step, x, from, to) {
  const { weights, bias, kh, kw, strideH, strideW, padTop, padLeft } = step
  const out = new Float32Array(to.h * to.w * to.c)
  for (let iy = 0; iy < from.h; iy++) {
    for (let ix = 0; ix < from.w; ix++) {
      for (let ky = 0; ky < kh; ky++) {
        const oy = iy * strideH - padTop + ky
        if (oy < 0 || oy >= to.h) continue
        for (let kx = 0; kx < kw; kx++) {
          const ox = ix * strideW - padLeft + kx
          if (ox < 0 || ox >= to.w) continue
          for (let oc = 0; oc < to.c; oc++) {
            const wi = ((oc * kh + ky) * kw + kx) * from.c
            const xi = (iy * from.w + ix) * from.c
            let sum = 0
            for (let ic = 0; ic < from.c; ic++) sum += x[xi + ic] * weights[wi + ic]
            out[(oy * to.w + ox) * to.c + oc] += sum
          }
        }
      }
    }
  }
  for (let i = 0; i < out.length; i++) {
    out[i] = activate(step.act, out[i] + (bias ? bias[i % to.c] : 0))
  }
  return out
}

function binary(step, a, b, shape) {
  const out = new Float32Array(a.length)
  const add = step.kind === 'add'
  for (let i = 0; i < a.length; i++) {
    const y = step.broadcast ? b[i % shape.c] : b[i]
    out[i] = activate(step.act, add ? a[i] + y : a[i] * y)
  }
  return out
}

function mean(x, from) {
  const out = new Float32Array(from.c)
  const count = from.h * from.w
  for (let i = 0; i < count; i++) for (let c = 0; c < from.c; c++) out[c] += x[i * from.c + c]
  for (let c = 0; c < from.c; c++) out[c] /= count
  return out
}

// TFLite's reference ResizeBilinear (with its clamping of the lower and upper source rows)
export function resizeCoords(o, inSize, outSize, alignCorners, halfPixelCenters) {
  const scale = alignCorners && outSize > 1 ? (inSize - 1) / (outSize - 1) : inSize / outSize
  const scaled = halfPixelCenters ? (o + 0.5) * scale - 0.5 : o * scale
  const lower = Math.max(Math.floor(scaled), 0)
  const upper = Math.min(Math.ceil(scaled), inSize - 1) || 0 // never −0
  return { lower, upper, t: scaled - lower }
}

function resize(step, x, from, to) {
  const out = new Float32Array(to.h * to.w * to.c)
  for (let oy = 0; oy < to.h; oy++) {
    const y = resizeCoords(oy, from.h, to.h, step.alignCorners, step.halfPixelCenters)
    for (let ox = 0; ox < to.w; ox++) {
      const xx = resizeCoords(ox, from.w, to.w, step.alignCorners, step.halfPixelCenters)
      for (let c = 0; c < to.c; c++) {
        const at = (yy, xi) => x[(yy * from.w + xi) * from.c + c]
        const top = at(y.lower, xx.lower) * (1 - xx.t) + at(y.lower, xx.upper) * xx.t
        const bottom = at(y.upper, xx.lower) * (1 - xx.t) + at(y.upper, xx.upper) * xx.t
        out[(oy * to.w + ox) * to.c + c] = top * (1 - y.t) + bottom * y.t
      }
    }
  }
  return out
}
