// The segmentation model on the GPU: each step of the plan (graph.js) is one fragment shader
// drawn into the float texture of its output tensor (layout in pack.js), with its sizes, strides
// and padding written into the shader as constants. WebGL2 only: no WebAssembly, no eval, nothing
// fetched. Every value stays on the GPU; nothing is read back to run it.
import { HEADER, Programs, target, destroyTarget, constantTexture, GLError } from './gl.js'
import { tensorLayout, packConv, packDepthwise, packBias, slices } from '../pack.js'

const ACTS = {
  null: 'x',
  relu: 'max(x, 0.0)',
  relu6: 'clamp(x, 0.0, 6.0)',
  relu1: 'clamp(x, -1.0, 1.0)',
  hardswish: 'x * clamp(x + 3.0, 0.0, 6.0) * (1.0 / 6.0)',
  sigmoid: '1.0 / (1.0 + exp(-x))'
}

function actFn(act) {
  const body = ACTS[act ?? null]
  if (!body) throw new GLError('Activation ' + act + ' is not run', 'model')
  return `vec4 act(vec4 x) { return ${body}; }\n`
}

// The mean of a big tensor is summed row by row first, then the rows: two short loops
const MEAN_ONE_PASS = 256

export class Engine {
  // gl: a WebGL2 context (gl.js createContext); plan: planModel's
  constructor(gl, plan) {
    this.gl = gl
    this.plan = plan
    this.programs = new Programs(gl)
    this.targets = new Map() // tensor index → target
    this.constants = []
    this.passes = []
    const inputShape = plan.shapes.get(plan.input)
    this.inputShape = inputShape
    this.targets.set(plan.input, this.tensorTarget(inputShape))
    for (const step of plan.steps) this.build(step)
    this.output = this.targets.get(plan.output)
    this.outputShape = plan.shapes.get(plan.output)
  }

  get input() {
    return this.targets.get(this.plan.input)
  }

  tensorTarget(shape) {
    const { width, height } = tensorLayout(shape)
    return target(this.gl, width, height)
  }

  constant(packed) {
    const texture = constantTexture(this.gl, packed.width, packed.height, packed.data)
    this.constants.push(texture)
    return texture
  }

  shapeOf(index) {
    return this.plan.shapes.get(index)
  }

  build(step) {
    const out = this.shapeOf(step.output)
    const output = this.tensorTarget(out)
    this.targets.set(step.output, output)
    switch (step.kind) {
      case 'conv':
        return this.conv(step, out, output)
      case 'depthwise':
        return this.depthwise(step, out, output)
      case 'tconv':
        return this.tconv(step, out, output)
      case 'add':
      case 'mul':
        return this.binary(step, out, output)
      case 'act':
        return this.act(step, out, output)
      case 'mean':
        return this.mean(step, output)
      case 'resize':
        return this.resize(step, out, output)
      default:
        throw new GLError('Step ' + step.kind + ' is not run', 'model')
    }
  }

  pass(source, textures, output) {
    const entry = this.programs.get(source, ['x', 'w', 'b'].slice(0, textures.length))
    this.passes.push({ entry, textures, output })
  }

  conv(step, out, output) {
    const from = this.shapeOf(step.input)
    const weights = this.constant(packConv(step.weights, out.c, step.kh, step.kw, from.c))
    const bias = this.constant(packBias(step.bias, out.c))
    const source =
      HEADER +
      `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b;
const int IW = ${from.w}; const int IH = ${from.h}; const int IS = ${slices(from.c)};
const int OW = ${out.w}; const int KH = ${step.kh}; const int KW = ${step.kw};
const int SH = ${step.strideH}; const int SW = ${step.strideW};
const int DH = ${step.dilationH}; const int DW = ${step.dilationW};
const int PT = ${step.padTop}; const int PL = ${step.padLeft};
${actFn(step.act)}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int os = p.x / OW; int ox = p.x - os * OW; int oy = p.y;
  vec4 acc = texelFetch(b, ivec2(os, 0), 0);
  for (int ky = 0; ky < KH; ky++) {
    int iy = oy * SH - PT + ky * DH;
    if (iy < 0 || iy >= IH) continue;
    for (int kx = 0; kx < KW; kx++) {
      int ix = ox * SW - PL + kx * DW;
      if (ix < 0 || ix >= IW) continue;
      int base = (ky * KW + kx) * IS * 4;
      for (int s = 0; s < IS; s++) {
        vec4 v = texelFetch(x, ivec2(ix + s * IW, iy), 0);
        int wx = base + s * 4;
        acc += mat4(texelFetch(w, ivec2(wx, os), 0), texelFetch(w, ivec2(wx + 1, os), 0),
                    texelFetch(w, ivec2(wx + 2, os), 0), texelFetch(w, ivec2(wx + 3, os), 0)) * v;
      }
    }
  }
  outColor = act(acc);
}`
    this.pass(source, [this.targets.get(step.input).texture, weights, bias], output)
  }

  depthwise(step, out, output) {
    const from = this.shapeOf(step.input)
    const weights = this.constant(packDepthwise(step.weights, step.kh, step.kw, from.c))
    const bias = this.constant(packBias(step.bias, out.c))
    const source =
      HEADER +
      `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b;
const int IW = ${from.w}; const int IH = ${from.h};
const int OW = ${out.w}; const int KH = ${step.kh}; const int KW = ${step.kw};
const int SH = ${step.strideH}; const int SW = ${step.strideW};
const int DH = ${step.dilationH}; const int DW = ${step.dilationW};
const int PT = ${step.padTop}; const int PL = ${step.padLeft};
${actFn(step.act)}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int s = p.x / OW; int ox = p.x - s * OW; int oy = p.y;
  vec4 acc = texelFetch(b, ivec2(s, 0), 0);
  for (int ky = 0; ky < KH; ky++) {
    int iy = oy * SH - PT + ky * DH;
    if (iy < 0 || iy >= IH) continue;
    for (int kx = 0; kx < KW; kx++) {
      int ix = ox * SW - PL + kx * DW;
      if (ix < 0 || ix >= IW) continue;
      acc += texelFetch(w, ivec2(ky * KW + kx, s), 0) * texelFetch(x, ivec2(ix + s * IW, iy), 0);
    }
  }
  outColor = act(acc);
}`
    this.pass(source, [this.targets.get(step.input).texture, weights, bias], output)
  }

  // mediapipe's Convolution2DTransposeBias, gathered: each output pixel adds the taps of the input
  // pixels whose kernel reaches it
  tconv(step, out, output) {
    const from = this.shapeOf(step.input)
    const weights = this.constant(packConv(step.weights, out.c, step.kh, step.kw, from.c))
    const bias = this.constant(packBias(step.bias, out.c))
    const source =
      HEADER +
      `uniform sampler2D x; uniform sampler2D w; uniform sampler2D b;
const int IW = ${from.w}; const int IH = ${from.h}; const int IS = ${slices(from.c)};
const int OW = ${out.w}; const int KH = ${step.kh}; const int KW = ${step.kw};
const int SH = ${step.strideH}; const int SW = ${step.strideW};
const int PT = ${step.padTop}; const int PL = ${step.padLeft};
${actFn(step.act)}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int os = p.x / OW; int ox = p.x - os * OW; int oy = p.y;
  vec4 acc = texelFetch(b, ivec2(os, 0), 0);
  for (int ky = 0; ky < KH; ky++) {
    int ty = oy + PT - ky;
    if (ty < 0 || ty - (ty / SH) * SH != 0) continue;
    int iy = ty / SH;
    if (iy >= IH) continue;
    for (int kx = 0; kx < KW; kx++) {
      int tx = ox + PL - kx;
      if (tx < 0 || tx - (tx / SW) * SW != 0) continue;
      int ix = tx / SW;
      if (ix >= IW) continue;
      int base = (ky * KW + kx) * IS * 4;
      for (int s = 0; s < IS; s++) {
        vec4 v = texelFetch(x, ivec2(ix + s * IW, iy), 0);
        int wx = base + s * 4;
        acc += mat4(texelFetch(w, ivec2(wx, os), 0), texelFetch(w, ivec2(wx + 1, os), 0),
                    texelFetch(w, ivec2(wx + 2, os), 0), texelFetch(w, ivec2(wx + 3, os), 0)) * v;
      }
    }
  }
  outColor = act(acc);
}`
    this.pass(source, [this.targets.get(step.input).texture, weights, bias], output)
  }

  binary(step, out, output) {
    const op = step.kind === 'add' ? '+' : '*'
    const second = step.broadcast ? 'ivec2(s, 0)' : 'p'
    const source =
      HEADER +
      `uniform sampler2D x; uniform sampler2D w;
const int OW = ${out.w};
${actFn(step.act)}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int s = p.x / OW;
  outColor = act(texelFetch(x, p, 0) ${op} texelFetch(w, ${second}, 0));
}`
    this.pass(source, [this.targets.get(step.a).texture, this.targets.get(step.b).texture], output)
  }

  act(step, out, output) {
    const source =
      HEADER +
      `uniform sampler2D x;
${actFn(step.act)}
void main() { outColor = act(texelFetch(x, ivec2(gl_FragCoord.xy), 0)); }`
    this.pass(source, [this.targets.get(step.input).texture], output)
  }

  mean(step, output) {
    const from = this.shapeOf(step.input)
    const input = this.targets.get(step.input).texture
    const scale = `(1.0 / ${from.h * from.w}.0)`
    if (from.h * from.w <= MEAN_ONE_PASS) {
      const source =
        HEADER +
        `uniform sampler2D x;
void main() {
  int s = int(gl_FragCoord.x);
  vec4 sum = vec4(0.0);
  for (int y = 0; y < ${from.h}; y++) {
    for (int i = 0; i < ${from.w}; i++) sum += texelFetch(x, ivec2(i + s * ${from.w}, y), 0);
  }
  outColor = sum * ${scale};
}`
      this.pass(source, [input], output)
      return
    }
    // rows first, into a float texture of S × h, then the rows
    const rows = target(this.gl, slices(from.c), from.h, { format: 'rgba32f' })
    this.rows = this.rows || []
    this.rows.push(rows)
    const first =
      HEADER +
      `uniform sampler2D x;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < ${from.w}; i++) sum += texelFetch(x, ivec2(i + p.x * ${from.w}, p.y), 0);
  outColor = sum;
}`
    this.pass(first, [input], rows)
    const second =
      HEADER +
      `uniform sampler2D x;
void main() {
  int s = int(gl_FragCoord.x);
  vec4 sum = vec4(0.0);
  for (int y = 0; y < ${from.h}; y++) sum += texelFetch(x, ivec2(s, y), 0);
  outColor = sum * ${scale};
}`
    this.pass(second, [rows.texture], output)
  }

  // TFLite's ResizeBilinear, with its clamped lower and upper rows (reference.js resizeCoords)
  resize(step, out, output) {
    const from = this.shapeOf(step.input)
    const scale = (inSize, outSize) =>
      step.alignCorners && outSize > 1 ? (inSize - 1) / (outSize - 1) : inSize / outSize
    const half = step.halfPixelCenters ? '1' : '0'
    const source =
      HEADER +
      `uniform sampler2D x;
const int IW = ${from.w}; const int IH = ${from.h}; const int OW = ${out.w};
const float SY = ${scale(from.h, out.h).toPrecision(9)}; const float SX = ${scale(from.w, out.w).toPrecision(9)};
float coord(int o, float scale) {
  return ${half} == 1 ? (float(o) + 0.5) * scale - 0.5 : float(o) * scale;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  int s = p.x / OW; int ox = p.x - s * OW; int oy = p.y;
  float fy = coord(oy, SY); float fx = coord(ox, SX);
  int y0 = max(int(floor(fy)), 0); int y1 = min(int(ceil(fy)), IH - 1);
  int x0 = max(int(floor(fx)), 0); int x1 = min(int(ceil(fx)), IW - 1);
  float ty = fy - float(y0); float tx = fx - float(x0);
  vec4 a = texelFetch(x, ivec2(x0 + s * IW, y0), 0);
  vec4 b = texelFetch(x, ivec2(x1 + s * IW, y0), 0);
  vec4 c = texelFetch(x, ivec2(x0 + s * IW, y1), 0);
  vec4 d = texelFetch(x, ivec2(x1 + s * IW, y1), 0);
  outColor = mix(a * (1.0 - tx) + b * tx, c * (1.0 - tx) + d * tx, ty);
}`
    this.pass(source, [this.targets.get(step.input).texture], output)
  }

  // Throws if a shader failed (with its log); call once the programs are linked (ready())
  check() {
    this.programs.check()
  }

  ready() {
    return this.programs.ready()
  }

  // Runs every step, the input target already drawn
  run() {
    const gl = this.gl
    for (const { entry, textures, output } of this.passes) {
      this.programs.draw(entry, output, textures, output.width, output.height)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  // A tensor's values, read back (tests and the harness only: a frame never does this)
  read(index) {
    const gl = this.gl
    const t = this.targets.get(index)
    const data = new Float32Array(t.width * t.height * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer)
    gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.FLOAT, data)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return data
  }

  // Puts h × w × c values into the input tensor (tests and the harness)
  write(packed) {
    const gl = this.gl
    const t = this.input
    gl.bindTexture(gl.TEXTURE_2D, t.texture)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.width, t.height, gl.RGBA, gl.FLOAT, packed.data)
  }

  destroy() {
    const gl = this.gl
    for (const t of this.targets.values()) destroyTarget(gl, t)
    for (const t of this.rows || []) destroyTarget(gl, t)
    for (const texture of this.constants) gl.deleteTexture(texture)
    this.programs.destroy()
    this.targets.clear()
  }
}
