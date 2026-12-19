// What is drawn around the mask, in the same WebGL2 context as the model (engine.js):
//
// 1. prep: the camera frame, down to the model's 256 × 144, colours in 0…1
// 2. the model
// 3. cleanup on the CPU (cleanup.js): the mask packed into 256 × 144 bytes and read back at the end
//    of the frame (that read is the frame's wait for the GPU, so it costs no extra stall), its
//    faint blotches and stray islands found and its small holes, while the GPU runs the next
//    frame's model, and uploaded as a gate that the next frame's mask goes through: the gate is one
//    frame old, and grown wider than the cleanup's own edge for it
// 4. smooth: the new mask blended with the last one, following the frame where it changed (no
//    ghosting) and holding where it is still (no flicker): m = α · new + (1 − α) · previous
// 5. refine: a colour guided filter (He, Sun and Tang) on the 256 × 144 grid, guided by the frame's
//    own colours, its linear coefficients brought up to the frame's size, so the mask's edge
//    follows the edges of the picture instead of the model's grid; then feathered with a
//    smoothstep over a band of confidence (never a cut). Level 1 and up: a bilinear upsample
// 6. the background: the frame blurred on a smaller copy (½ for light, ¼ for strong, smaller again
//    at level 3), each pixel weighted by how much it is background so the person never haloes into
//    it; or a picture, cover-fitted, with a light wrap of its colour on the person's edge
// 7. composite: background and frame blended by the refined mask, into the canvas
//
// The output is always this composite: no path takes the camera frame to the canvas without the
// mask (fail closed).
import { HEADER, Programs, target, destroyTarget, GLError, f } from './gl.js'
import { createCleaner, GATE_KEEP } from '../cleanup.js'

export const MODES = ['off', 'light', 'strong', 'image']

// The blur of each mode: the size of the copy it is drawn on (a fraction of the frame) and the
// Gaussian's sigma on that copy, in its pixels. Light ≈ 4 px and strong ≈ 14 px at 640 × 360
export const BLUR = {
  light: { scale: 1 / 2, sigma: 2, lowScale: 1 / 4, lowSigma: 1 },
  strong: { scale: 1 / 4, sigma: 3.5, lowScale: 1 / 8, lowSigma: 1.75 }
}

export const DEFAULTS = {
  refine: 'guided', // 'guided' | 'bilateral' | 'bilinear'
  cleanup: true,
  radius: 3, // the guided filter's window, in mask pixels (each ≈ 2.5 frame pixels at 640)
  epsilon: 0.002, // its regularisation: colour differences under ≈ √ε are smoothed over
  edge: [0.15, 0.85] // the feather: the band of confidence the edge fades over
}

const W = 256
const H = 144
const ALPHA_STILL = 0.45 // how much a new mask counts where the frame didn't change
const MOTION_LOW = 0.015 // frame change (0…√3) under which a pixel counts as still
const MOTION_HIGH = 0.1 // over which it counts as moving: the new mask alone
const RANGE_SIGMA = 0.1 // colour distance of the bilateral filter (refine: 'bilateral')
const WRAP = 0.45 // how much of the picture's colour wraps onto the person's edge
const FLOOR = 0.02 // the least a person pixel weighs in the background blur (never 0: no holes)

// Gaussian weights 0…radius for a sigma
export function gaussian(sigma) {
  const radius = Math.max(1, Math.ceil(sigma * 3))
  const weights = []
  let sum = 0
  for (let i = 0; i <= radius; i++) {
    const w = Math.exp(-(i * i) / (2 * sigma * sigma))
    weights.push(w)
    sum += i === 0 ? w : 2 * w
  }
  return weights.map((w) => w / sum)
}

// The picture's texture coordinates for a frame: cover-fitted (filled, cropped evenly), never
// stretched. → { scale: [x, y], offset: [x, y] } so that uv = frameUv · scale + offset
export function coverFit(frameW, frameH, imageW, imageH) {
  const frame = frameW / frameH
  const image = imageW / imageH
  if (image > frame) {
    const scale = frame / image
    return { scale: [scale, 1], offset: [(1 - scale) / 2, 0] }
  }
  const scale = image / frame
  return { scale: [1, scale], offset: [0, (1 - scale) / 2] }
}

const MRT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
`

const PREP =
  HEADER +
  `uniform sampler2D x; uniform vec2 texel;
void main() {
  vec2 uv = gl_FragCoord.xy / vec2(${W}.0, ${H}.0);
  vec2 d = texel * 0.25;
  vec3 c = texture(x, uv + vec2(-d.x, -d.y)).rgb + texture(x, uv + vec2(d.x, -d.y)).rgb
         + texture(x, uv + vec2(-d.x, d.y)).rgb + texture(x, uv + vec2(d.x, d.y)).rgb;
  outColor = vec4(c * 0.25, 0.0);
}`

// Four mask values side by side into one RGBA8 texel: the read back is 256 × 144 bytes
const PACK =
  HEADER +
  `uniform sampler2D x;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int x0 = p.x * 4;
  outColor = vec4(texelFetch(x, ivec2(x0, p.y), 0).r, texelFetch(x, ivec2(x0 + 1, p.y), 0).r,
                  texelFetch(x, ivec2(x0 + 2, p.y), 0).r, texelFetch(x, ivec2(x0 + 3, p.y), 0).r);
}`

const SMOOTH =
  HEADER +
  `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b; uniform sampler2D prev;
uniform sampler2D gate; uniform float first;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float m = texelFetch(x, p, 0).r;
  float g = texelFetch(gate, p, 0).r; // 0 dropped, ½ the model's value, 1 a filled hole
  m = g > 0.75 ? 1.0 : (g < 0.25 ? 0.0 : m);
  float old = texelFetch(w, p, 0).r;
  float motion = distance(texelFetch(b, p, 0).rgb, texelFetch(prev, p, 0).rgb);
  float a = first > 0.5 ? 1.0 : mix(${f(ALPHA_STILL)}, 1.0, smoothstep(${f(MOTION_LOW)}, ${f(MOTION_HIGH)}, motion));
  outColor = vec4(mix(old, m, a), 0.0, 0.0, 1.0);
}`

const COPY =
  HEADER +
  `uniform sampler2D x;
void main() { outColor = texelFetch(x, ivec2(gl_FragCoord.xy), 0); }`

// The guided filter's per-pixel products of guide I (the frame at 256 × 144) and input p (the mask)
const STATS =
  MRT +
  `uniform sampler2D x; uniform sampler2D w;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec3 c = texelFetch(x, q, 0).rgb;
  float p = texelFetch(w, q, 0).r;
  o0 = vec4(c, p);
  o1 = vec4(c * p, c.r * c.r);
  o2 = vec4(c.r * c.g, c.r * c.b, c.g * c.g, c.g * c.b);
  o3 = vec4(c.b * c.b, 0.0, 0.0, 0.0);
}`

function boxSource(radius, horizontal, count) {
  const step = horizontal ? 'ivec2(i, 0)' : 'ivec2(0, i)'
  const outs = Array.from({ length: count }, (_, k) => k)
  return (
    (count > 1 ? MRT : HEADER) +
    `uniform sampler2D t0; uniform sampler2D t1; uniform sampler2D t2; uniform sampler2D t3;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  ivec2 hi = ivec2(${W - 1}, ${H - 1});
  ${outs.map((k) => `vec4 s${k} = vec4(0.0);`).join(' ')}
  for (int i = -${radius}; i <= ${radius}; i++) {
    ivec2 at = clamp(q + ${step}, ivec2(0), hi);
    ${outs.map((k) => `s${k} += texelFetch(t${k}, at, 0);`).join(' ')}
  }
  ${count > 1 ? outs.map((k) => `o${k} = s${k} * ${f(1 / (2 * radius + 1))};`).join(' ') : `outColor = s0 * ${f(1 / (2 * radius + 1))};`}
}`
  )
}

// a = (Σ + εU)⁻¹ cov(I, p), b = mean(p) − a · mean(I), per window
function coefSource(epsilon) {
  return (
    HEADER +
    `uniform sampler2D t0; uniform sampler2D t1; uniform sampler2D t2; uniform sampler2D t3;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 m0 = texelFetch(t0, q, 0); vec4 m1 = texelFetch(t1, q, 0);
  vec4 m2 = texelFetch(t2, q, 0); vec4 m3 = texelFetch(t3, q, 0);
  vec3 mu = m0.rgb; float mp = m0.a;
  vec3 cov = m1.rgb - mu * mp;
  float rr = m1.a - mu.r * mu.r + ${f(epsilon)};
  float rg = m2.r - mu.r * mu.g;
  float rb = m2.g - mu.r * mu.b;
  float gg = m2.b - mu.g * mu.g + ${f(epsilon)};
  float gb = m2.a - mu.g * mu.b;
  float bb = m3.r - mu.b * mu.b + ${f(epsilon)};
  mat3 sigma = mat3(rr, rg, rb, rg, gg, gb, rb, gb, bb);
  vec3 a = inverse(sigma) * cov;
  outColor = vec4(a, mp - dot(a, mu));
}`
  )
}

function refineSource(kind, edge) {
  const feather = `smoothstep(${f(edge[0])}, ${f(edge[1])}, m)`
  if (kind === 'guided') {
    return (
      HEADER +
      `uniform sampler2D x; uniform sampler2D w; uniform vec2 size;
vec4 coef(vec2 uv) {
  vec2 q = uv * vec2(${W}.0, ${H}.0) - 0.5;
  vec2 f0 = floor(q); vec2 t = q - f0;
  ivec2 a = clamp(ivec2(f0), ivec2(0), ivec2(${W - 1}, ${H - 1}));
  ivec2 b = clamp(ivec2(f0) + 1, ivec2(0), ivec2(${W - 1}, ${H - 1}));
  vec4 c00 = texelFetch(w, a, 0); vec4 c10 = texelFetch(w, ivec2(b.x, a.y), 0);
  vec4 c01 = texelFetch(w, ivec2(a.x, b.y), 0); vec4 c11 = texelFetch(w, b, 0);
  return mix(mix(c00, c10, t.x), mix(c01, c11, t.x), t.y);
}
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec4 c = coef(uv);
  float m = dot(c.rgb, texture(x, uv).rgb) + c.a;
  outColor = vec4(${feather}, 0.0, 0.0, 1.0);
}`
    )
  }
  if (kind === 'bilateral') {
    return (
      HEADER +
      `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b; uniform vec2 size;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec3 c = texture(x, uv).rgb;
  vec2 q = uv * vec2(${W}.0, ${H}.0) - 0.5;
  ivec2 base = ivec2(floor(q + 0.5));
  float sum = 0.0; float wsum = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 n = clamp(base + ivec2(dx, dy), ivec2(0), ivec2(${W - 1}, ${H - 1}));
      vec2 d = vec2(n) - q;
      vec3 dc = texelFetch(b, n, 0).rgb - c;
      float wgt = exp(-dot(d, d) * 0.5 - dot(dc, dc) * ${f(1 / (2 * RANGE_SIGMA * RANGE_SIGMA))});
      sum += wgt * texelFetch(w, n, 0).r;
      wsum += wgt;
    }
  }
  float m = sum / max(wsum, 1e-5);
  outColor = vec4(${feather}, 0.0, 0.0, 1.0);
}`
    )
  }
  return (
    HEADER +
    `uniform sampler2D x; uniform sampler2D w; uniform vec2 size;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float m = texture(w, uv).r;
  outColor = vec4(${feather}, 0.0, 0.0, 1.0);
}`
  )
}

// The frame on the blur's smaller copy, premultiplied by how much each pixel is background
const DOWN =
  HEADER +
  `uniform sampler2D x; uniform sampler2D w; uniform vec2 size; uniform vec2 texel;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 d = texel * 0.25;
  vec3 c = texture(x, uv + vec2(-d.x, -d.y)).rgb + texture(x, uv + vec2(d.x, -d.y)).rgb
         + texture(x, uv + vec2(-d.x, d.y)).rgb + texture(x, uv + vec2(d.x, d.y)).rgb;
  float back = max(1.0 - texture(w, uv).r, ${f(FLOOR)});
  outColor = vec4(c * 0.25 * back, back);
}`

function blurSource(weights, horizontal) {
  const step = (i) => (horizontal ? `ivec2(${i}, 0)` : `ivec2(0, ${i})`)
  const taps = weights
    .map((w, i) =>
      i === 0
        ? ''
        : `  sum += ${f(w)} * (texelFetch(x, clamp(p + ${step(i)}, ivec2(0), hi), 0) + texelFetch(x, clamp(p - ${step(i)}, ivec2(0), hi), 0));\n`
    )
    .join('')
  return (
    HEADER +
    `uniform sampler2D x; uniform ivec2 hi;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 sum = ${f(weights[0])} * texelFetch(x, p, 0);
${taps}  outColor = sum;
}`
  )
}

// Into the canvas, whose first row is the frame's last: v is flipped here and only here
const COMPOSITE_BLUR =
  HEADER +
  `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b; uniform vec2 size;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 fuv = vec2(uv.x, 1.0 - uv.y);
  vec3 person = texture(x, fuv).rgb;
  float m = texture(w, fuv).r;
  vec4 blurred = texture(b, fuv);
  vec3 back = blurred.rgb / max(blurred.a, 1e-4);
  outColor = vec4(mix(back, person, m), 1.0);
}`

const COMPOSITE_IMAGE =
  HEADER +
  `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b; uniform sampler2D low;
uniform vec2 size; uniform vec2 scale; uniform vec2 offset; uniform float wrapLod;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 fuv = vec2(uv.x, 1.0 - uv.y);
  vec3 person = texture(x, fuv).rgb;
  float m = texture(w, fuv).r;
  vec2 iuv = fuv * scale + offset;
  vec3 back = texture(b, iuv).rgb;
  // light wrap: on the person's edge, a little of the picture's soft colour
  vec2 t = vec2(3.0 / ${W}.0, 3.0 / ${H}.0);
  float wide = (texture(low, fuv).r + texture(low, fuv + vec2(t.x, 0.0)).r + texture(low, fuv - vec2(t.x, 0.0)).r
              + texture(low, fuv + vec2(0.0, t.y)).r + texture(low, fuv - vec2(0.0, t.y)).r) * 0.2;
  vec3 soft = textureLod(b, iuv, wrapLod).rgb;
  person = mix(person, soft, clamp(m * (1.0 - wide), 0.0, 1.0) * ${f(WRAP)});
  outColor = vec4(mix(back, person, m), 1.0);
}`

// The refined mask itself, grey (the quality gallery and debugging; never a call's output)
const SHOW_MASK =
  HEADER +
  `uniform sampler2D w; uniform vec2 size;
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  float m = texture(w, vec2(uv.x, 1.0 - uv.y)).r;
  outColor = vec4(vec3(m), 1.0);
}`

function linearTexture(gl) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return texture
}

// Four float textures behind one framebuffer, for the passes that write four outputs at once
function mrtTarget(gl, width, height) {
  const framebuffer = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
  const textures = []
  for (let i = 0; i < 4; i++) {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0)
    textures.push(texture)
  }
  gl.drawBuffers([
    gl.COLOR_ATTACHMENT0,
    gl.COLOR_ATTACHMENT1,
    gl.COLOR_ATTACHMENT2,
    gl.COLOR_ATTACHMENT3
  ])
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new GLError('Multiple render targets are not complete', 'framebuffer')
  }
  return { framebuffer, textures, width, height }
}

export class Compositor {
  // gl: the engine's context; engine: its Engine (input 256 × 144 × 3, output 256 × 144 × 1)
  constructor(gl, engine, options = {}) {
    const { inputShape, outputShape } = engine
    if (inputShape.w !== W || inputShape.h !== H || outputShape.w !== W || outputShape.h !== H) {
      throw new GLError('The compositor expects a 256 × 144 landscape model', 'model')
    }
    this.options = { ...DEFAULTS, ...options }
    const o = this.options
    this.gl = gl
    this.engine = engine
    const p = (this.programs = new Programs(gl))
    this.prep = p.get(PREP, ['x'])
    this.pack = p.get(PACK, ['x'])
    this.smooth = p.get(SMOOTH, ['x', 'w', 'b', 'prev', 'gate'])
    this.copy = p.get(COPY, ['x'])
    const units = ['t0', 't1', 't2', 't3']
    this.stats = p.get(STATS, ['x', 'w'])
    this.box4 = {
      h: p.get(boxSource(o.radius, true, 4), units),
      v: p.get(boxSource(o.radius, false, 4), units)
    }
    this.box1 = {
      h: p.get(boxSource(o.radius, true, 1), units),
      v: p.get(boxSource(o.radius, false, 1), units)
    }
    this.coef = p.get(coefSource(o.epsilon), units)
    this.refines = {
      guided: p.get(refineSource('guided', o.edge), ['x', 'w']),
      bilateral: p.get(refineSource('bilateral', o.edge), ['x', 'w', 'b']),
      bilinear: p.get(refineSource('bilinear', o.edge), ['x', 'w'])
    }
    this.down = p.get(DOWN, ['x', 'w'])
    this.blurs = {}
    for (const [name, { sigma, lowSigma }] of Object.entries(BLUR)) {
      for (const [key, s] of [
        [name, sigma],
        [name + '-low', lowSigma]
      ]) {
        const weights = gaussian(s)
        this.blurs[key] = {
          h: p.get(blurSource(weights, true), ['x']),
          v: p.get(blurSource(weights, false), ['x'])
        }
      }
    }
    this.compositeBlur = p.get(COMPOSITE_BLUR, ['x', 'w', 'b'])
    this.compositeImage = p.get(COMPOSITE_IMAGE, ['x', 'w', 'b', 'low'])
    this.showMask = p.get(SHOW_MASK, ['w'])

    this.frame = linearTexture(gl)
    this.masks = [
      target(gl, W, H, { format: 'r16f', filter: 'linear' }),
      target(gl, W, H, { format: 'r16f', filter: 'linear' })
    ]
    this.prevInput = target(gl, W, H)
    this.packed = target(gl, W / 4, H, { format: 'rgba8' })
    this.raw = new Uint8Array(W * H)
    this.cleaned = new Uint8Array(W * H)
    this.clean = createCleaner(W, H)
    this.gate = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.gate)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, W, H)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    this.openGate()
    this.packedNow = false // this frame's mask was packed: the end of the frame reads it
    this.rawReady = false // a mask read back, for the next frame's cleanup
    this.statsA = mrtTarget(gl, W, H)
    this.statsB = mrtTarget(gl, W, H)
    this.coefA = target(gl, W, H, { format: 'rgba32f' })
    this.coefB = target(gl, W, H, { format: 'rgba32f' })
    this.current = 0 // which of masks holds the newest smoothed mask
    this.first = true
    this.size = null // { width, height } of the frame-sized targets
    this.refined = null
    this.blurTargets = new Map()
    this.image = null // { texture, width, height, levels }
    this.count = 0
    this.cleanupMs = 0 // the CPU's part of the last frame, for the stats
  }

  // A picture for the image mode (an ImageBitmap or anything texImage2D takes), or null
  setImage(source) {
    const gl = this.gl
    if (this.image) gl.deleteTexture(this.image.texture)
    this.image = null
    if (!source) return
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const width = source.width ?? source.displayWidth
    const height = source.height ?? source.displayHeight
    this.image = { texture, width, height, levels: Math.floor(Math.log2(Math.max(width, height))) }
  }

  resize(width, height) {
    if (this.size && this.size.width === width && this.size.height === height) return
    const gl = this.gl
    destroyTarget(gl, this.refined)
    for (const t of this.blurTargets.values()) destroyTarget(gl, t)
    this.blurTargets.clear()
    this.refined = target(gl, width, height, { format: 'r8', filter: 'linear' })
    this.size = { width, height }
  }

  blurTarget(name, width, height) {
    let t = this.blurTargets.get(name)
    if (!t || t.width !== width || t.height !== height) {
      destroyTarget(this.gl, t)
      t = target(this.gl, width, height, { filter: 'linear' })
      this.blurTargets.set(name, t)
    }
    return t
  }

  // Every pixel through: the model's mask as it is (the first frame, a reset)
  openGate() {
    const gl = this.gl
    this.cleaned.fill(GATE_KEEP)
    gl.bindTexture(gl.TEXTURE_2D, this.gate)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RED, gl.UNSIGNED_BYTE, this.cleaned)
  }

  // The end of a frame: the packed mask read back, which waits for everything the GPU was given
  // (the composite too). → whether it did (the caller's frame is then complete)
  finish() {
    if (!this.packedNow) return false
    const gl = this.gl
    this.packedNow = false
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.packed.framebuffer)
    gl.readPixels(0, 0, W / 4, H, gl.RGBA, gl.UNSIGNED_BYTE, this.raw)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.rawReady = true
    return true
  }

  // The last frame's mask cleaned into the gate (cleanup.js). Called while the GPU runs this
  // frame's model
  collect() {
    if (!this.rawReady) return
    const gl = this.gl
    const started = performance.now()
    this.rawReady = false
    this.clean(this.raw, this.cleaned, true)
    gl.bindTexture(gl.TEXTURE_2D, this.gate)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RED, gl.UNSIGNED_BYTE, this.cleaned)
    this.cleanupMs = performance.now() - started
  }

  guided(mask) {
    const p = this.programs
    const input = this.engine.input.texture
    p.draw(this.stats, this.statsA, [input, mask], W, H)
    p.draw(this.box4.h, this.statsB, this.statsA.textures, W, H)
    p.draw(this.box4.v, this.statsA, this.statsB.textures, W, H)
    p.draw(this.coef, this.coefA, this.statsA.textures, W, H)
    p.draw(this.box1.h, this.coefB, [this.coefA.texture], W, H)
    p.draw(this.box1.v, this.coefA, [this.coefB.texture], W, H)
    return this.coefA.texture
  }

  // Draws one frame into the canvas (the default framebuffer, sized width × height by the
  // caller). frame: a VideoFrame (or any texImage2D source); mode: 'light' | 'strong' | 'image';
  // level: 0…3 (plan: 1 no refinement, 2 the model every other frame, 3 a smaller blur);
  // view: 'mask' draws the refined mask instead (the quality gallery). → true when it also waited
  // for the GPU to finish the frame (finish())
  draw(frame, mode, level = 0, view = null) {
    this._draw(frame, mode, level, view)
    return this.finish()
  }

  _draw(frame, mode, level, view) {
    const gl = this.gl
    const o = this.options
    const width = frame.displayWidth ?? frame.width
    const height = frame.displayHeight ?? frame.height
    this.resize(width, height)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.frame)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, frame)

    const p = this.programs
    const engine = this.engine
    const segment = level < 2 || this.count % 2 === 0 || this.first
    this.count++
    if (segment) {
      p.draw(this.prep, engine.input, [this.frame], W, H, (u) =>
        gl.uniform2f(u('texel'), 1 / width, 1 / height)
      )
      engine.run()
      if (o.cleanup) this.collect()
      const old = this.masks[this.current]
      const next = this.masks[1 - this.current]
      p.draw(
        this.smooth,
        next,
        [
          engine.output.texture,
          old.texture,
          engine.input.texture,
          this.prevInput.texture,
          this.gate
        ],
        W,
        H,
        (u) => gl.uniform1f(u('first'), this.first ? 1 : 0)
      )
      if (o.cleanup) {
        p.draw(this.pack, this.packed, [engine.output.texture], W / 4, H)
        this.packedNow = true
      }
      p.draw(this.copy, this.prevInput, [engine.input.texture], W, H)
      this.current = 1 - this.current
      this.first = false
    }
    const mask = this.masks[this.current]
    const kind = level >= 1 ? 'bilinear' : o.refine
    const size = (u) => gl.uniform2f(u('size'), width, height)
    if (kind === 'guided') {
      p.draw(
        this.refines.guided,
        this.refined,
        [this.frame, this.guided(mask.texture)],
        width,
        height,
        size
      )
    } else if (kind === 'bilateral') {
      p.draw(
        this.refines.bilateral,
        this.refined,
        [this.frame, mask.texture, engine.input.texture],
        width,
        height,
        size
      )
    } else {
      p.draw(this.refines.bilinear, this.refined, [this.frame, mask.texture], width, height, size)
    }

    if (view === 'mask') {
      p.draw(this.showMask, null, [this.refined.texture], width, height, size)
      return
    }
    if (mode === 'image' && this.image) {
      const fit = coverFit(width, height, this.image.width, this.image.height)
      p.draw(
        this.compositeImage,
        null,
        [this.frame, this.refined.texture, this.image.texture, mask.texture],
        width,
        height,
        (u) => {
          size(u)
          gl.uniform2f(u('scale'), fit.scale[0], fit.scale[1])
          gl.uniform2f(u('offset'), fit.offset[0], fit.offset[1])
          gl.uniform1f(u('wrapLod'), Math.max(0, this.image.levels - 4))
        }
      )
      return
    }
    // a picture that isn't there yet blurs strongly meanwhile: never the room as it is
    const blur = BLUR[mode] || BLUR.strong
    const low = level >= 3
    const scale = low ? blur.lowScale : blur.scale
    const bw = Math.max(8, Math.round(width * scale))
    const bh = Math.max(8, Math.round(height * scale))
    const a = this.blurTarget('a', bw, bh)
    const b = this.blurTarget('b', bw, bh)
    p.draw(this.down, a, [this.frame, this.refined.texture], bw, bh, (u) => {
      gl.uniform2f(u('size'), bw, bh)
      gl.uniform2f(u('texel'), 1 / width, 1 / height)
    })
    const passes = this.blurs[(BLUR[mode] ? mode : 'strong') + (low ? '-low' : '')]
    p.draw(passes.h, b, [a.texture], bw, bh, (u) => gl.uniform2i(u('hi'), bw - 1, bh - 1))
    p.draw(passes.v, a, [b.texture], bw, bh, (u) => gl.uniform2i(u('hi'), bw - 1, bh - 1))
    p.draw(
      this.compositeBlur,
      null,
      [this.frame, this.refined.texture, a.texture],
      width,
      height,
      size
    )
  }

  check() {
    this.programs.check()
  }

  ready() {
    return this.programs.ready()
  }

  // Forget the last mask (a new camera, a long pause): the next frame starts afresh
  reset() {
    this.first = true
    this.rawReady = false
    this.openGate()
  }

  destroy() {
    const gl = this.gl
    for (const t of this.masks) destroyTarget(gl, t)
    for (const t of [this.prevInput, this.refined, this.packed, this.coefA, this.coefB]) {
      destroyTarget(gl, t)
    }
    for (const m of [this.statsA, this.statsB]) {
      gl.deleteFramebuffer(m.framebuffer)
      for (const texture of m.textures) gl.deleteTexture(texture)
    }
    for (const t of this.blurTargets.values()) destroyTarget(gl, t)
    gl.deleteTexture(this.frame)
    gl.deleteTexture(this.gate)
    if (this.image) gl.deleteTexture(this.image.texture)
    this.programs.destroy()
  }
}
