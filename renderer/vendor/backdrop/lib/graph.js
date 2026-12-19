// From a parsed TFLite model (tflite.js) to a list of steps both engines run: the GPU one
// (gpu/engine.js) and the CPU reference (reference.js). Constants are resolved here (a DEQUANTIZE
// of a constant is folded into a plain Float32Array), padding is worked out the way TFLite does,
// and an activation that is the only reader of a layer's output is fused into that layer. Pure.

const UNARY = { RELU: 'relu', RELU6: 'relu6', HARD_SWISH: 'hardswish', LOGISTIC: 'sigmoid' }
const FUSED = { NONE: null, RELU: 'relu', RELU6: 'relu6', RELU_N1_TO_1: 'relu1' }
const FUSES_INTO = new Set(['conv', 'depthwise', 'add', 'mul', 'tconv'])

// TFLite's SAME padding: as much as needed to give ceil(in / stride) outputs, the odd one at the end
export function samePadding(size, stride, filter, dilation = 1) {
  const out = Math.ceil(size / stride)
  const extent = (filter - 1) * dilation + 1
  const total = Math.max((out - 1) * stride + extent - size, 0)
  return { out, before: Math.floor(total / 2) }
}

export function validOutput(size, stride, filter, dilation = 1) {
  const extent = (filter - 1) * dilation + 1
  return Math.ceil((size - extent + 1) / stride)
}

function hwc(shape, what) {
  if (shape.length === 4) {
    if (shape[0] !== 1) throw new Error(what + ': batch of ' + shape[0] + ' is not run')
    return { h: shape[1], w: shape[2], c: shape[3] }
  }
  if (shape.length === 1) return { h: 1, w: 1, c: shape[0] }
  throw new Error(what + ': rank ' + shape.length + ' is not run')
}

// planModel(model) → { input, output, shapes, steps }. input and output are tensor indices;
// shapes maps each activation tensor to { h, w, c }
export function planModel(model) {
  const constants = new Map() // tensor index → Float32Array | Int32Array
  for (const tensor of model.tensors) if (tensor.data) constants.set(tensor.index, tensor.data)
  const shapes = new Map()
  const steps = []
  if (model.inputs.length !== 1 || model.outputs.length !== 1) {
    throw new Error('Expected one input and one output')
  }
  const input = model.inputs[0]
  shapes.set(input, hwc(model.tensors[input].shape, 'input'))

  const constant = (index, what) => {
    const data = constants.get(index)
    if (!data) throw new Error(what + ': expected a constant')
    return data
  }
  const activation = (index, what) => {
    if (constants.has(index)) throw new Error(what + ': constant inputs are not run')
    const shape = shapes.get(index)
    if (!shape) throw new Error(what + ': input ' + index + ' is not computed before use')
    return shape
  }
  const outputOf = (op) => {
    const index = op.outputs[0]
    const shape = hwc(model.tensors[index].shape, op.op)
    shapes.set(index, shape)
    return { index, shape }
  }

  for (const op of model.operators) {
    const what = op.op + ' → ' + op.outputs[0]
    switch (op.op) {
      case 'DEQUANTIZE': {
        const data = constants.get(op.inputs[0])
        if (!data) throw new Error(what + ': only constants are dequantized')
        constants.set(op.outputs[0], data instanceof Float32Array ? data : Float32Array.from(data))
        break
      }
      case 'CONV_2D':
      case 'DEPTHWISE_CONV_2D': {
        const depthwise = op.op === 'DEPTHWISE_CONV_2D'
        const from = activation(op.inputs[0], what)
        const weightShape = model.tensors[op.inputs[1]].shape
        const weights = constant(op.inputs[1], what)
        const bias = op.inputs[2] >= 0 ? constant(op.inputs[2], what) : null
        const { index, shape } = outputOf(op)
        const o = op.options
        if (depthwise && o.multiplier !== 1) {
          throw new Error(what + ': depth multiplier ' + o.multiplier)
        }
        const [, kh, kw] = weightShape
        let padTop = 0
        let padLeft = 0
        if (o.padding === 'SAME') {
          const y = samePadding(from.h, o.strideH, kh, o.dilationH)
          const x = samePadding(from.w, o.strideW, kw, o.dilationW)
          padTop = y.before
          padLeft = x.before
          check(what, shape, y.out, x.out)
        } else {
          check(
            what,
            shape,
            validOutput(from.h, o.strideH, kh, o.dilationH),
            validOutput(from.w, o.strideW, kw, o.dilationW)
          )
        }
        if (!depthwise && weightShape[3] !== from.c) {
          throw new Error(what + ': input channels differ')
        }
        if (depthwise && (weightShape[3] !== from.c || shape.c !== from.c)) {
          throw new Error(what + ': depthwise channels differ')
        }
        steps.push({
          kind: depthwise ? 'depthwise' : 'conv',
          input: op.inputs[0],
          output: index,
          weights,
          bias,
          kh,
          kw,
          strideH: o.strideH,
          strideW: o.strideW,
          dilationH: o.dilationH,
          dilationW: o.dilationW,
          padTop,
          padLeft,
          act: FUSED[o.activation]
        })
        break
      }
      case 'CUSTOM': {
        if (op.custom !== 'Convolution2DTransposeBias') {
          throw new Error('Custom op ' + op.custom + ' is not run')
        }
        // mediapipe/util/tflite/operations/transpose_conv_bias.cc: the options are the raw
        // TfLiteTransposeConvParams { padding, stride_width, stride_height } (int32 each)
        const raw = op.options.raw
        if (!raw || raw.byteLength < 12) throw new Error(what + ': no options')
        const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
        const padding = view.getInt32(0, true) // kTfLitePaddingSame = 1, kTfLitePaddingValid = 2
        const strideW = view.getInt32(4, true)
        const strideH = view.getInt32(8, true)
        const from = activation(op.inputs[0], what)
        const [outC, kh, kw, inC] = model.tensors[op.inputs[1]].shape
        if (inC !== from.c) throw new Error(what + ': input channels differ')
        const { index, shape } = outputOf(op)
        let padTop = 0
        let padLeft = 0
        if (padding === 1) {
          // the padding a forward convolution from the output back to the input would have
          padTop = samePadding(shape.h, strideH, kh).before
          padLeft = samePadding(shape.w, strideW, kw).before
          check(what, shape, from.h * strideH, from.w * strideW)
        } else if (padding === 2) {
          check(what, shape, (from.h - 1) * strideH + kh, (from.w - 1) * strideW + kw)
        } else {
          throw new Error(what + ': padding ' + padding)
        }
        if (shape.c !== outC) throw new Error(what + ': output channels differ')
        steps.push({
          kind: 'tconv',
          input: op.inputs[0],
          output: index,
          weights: constant(op.inputs[1], what),
          bias: op.inputs[2] >= 0 ? constant(op.inputs[2], what) : null,
          kh,
          kw,
          strideH,
          strideW,
          padTop,
          padLeft,
          act: null
        })
        break
      }
      case 'ADD':
      case 'MUL': {
        const a = activation(op.inputs[0], what)
        const b = activation(op.inputs[1], what)
        const { index, shape } = outputOf(op)
        const same = b.h === a.h && b.w === a.w && b.c === a.c
        const perChannel = b.h === 1 && b.w === 1 && b.c === a.c
        if (!same && !perChannel) throw new Error(what + ': this broadcast is not run')
        if (shape.h !== a.h || shape.w !== a.w || shape.c !== a.c) {
          throw new Error(what + ': output shape differs')
        }
        steps.push({
          kind: op.op === 'ADD' ? 'add' : 'mul',
          a: op.inputs[0],
          b: op.inputs[1],
          output: index,
          broadcast: !same,
          act: FUSED[op.options.activation]
        })
        break
      }
      case 'RELU':
      case 'RELU6':
      case 'HARD_SWISH':
      case 'LOGISTIC': {
        activation(op.inputs[0], what)
        const { index } = outputOf(op)
        steps.push({ kind: 'act', input: op.inputs[0], output: index, act: UNARY[op.op] })
        break
      }
      case 'MEAN': {
        const from = activation(op.inputs[0], what)
        const axes = Array.from(constant(op.inputs[1], what)).sort()
        if (axes.length !== 2 || axes[0] !== 1 || axes[1] !== 2) {
          throw new Error(what + ': only a mean over height and width is run')
        }
        const { index, shape } = outputOf(op)
        if (shape.h !== 1 || shape.w !== 1 || shape.c !== from.c) {
          throw new Error(what + ': output shape differs')
        }
        steps.push({ kind: 'mean', input: op.inputs[0], output: index })
        break
      }
      case 'AVERAGE_POOL_2D': {
        // only as a global average (a window over the whole input), which is a mean
        const from = activation(op.inputs[0], what)
        const { index, shape } = outputOf(op)
        const o = op.options
        const global =
          o.filterH === from.h && o.filterW === from.w && shape.h === 1 && shape.w === 1
        if (!global || o.activation !== 'NONE') {
          throw new Error(what + ': only a global average is run')
        }
        steps.push({ kind: 'mean', input: op.inputs[0], output: index })
        break
      }
      case 'RESIZE_BILINEAR': {
        activation(op.inputs[0], what)
        const size = constant(op.inputs[1], what)
        const { index, shape } = outputOf(op)
        check(what, shape, size[0], size[1])
        steps.push({
          kind: 'resize',
          input: op.inputs[0],
          output: index,
          alignCorners: op.options.alignCorners,
          halfPixelCenters: op.options.halfPixelCenters
        })
        break
      }
      default:
        throw new Error('Operator ' + op.op + ' is not run')
    }
  }
  const output = model.outputs[0]
  if (!shapes.has(output)) throw new Error('The output is never computed')
  return { input, output, shapes, steps: fuse(steps, output) }
}

function check(what, shape, h, w) {
  if (shape.h !== h || shape.w !== w) {
    throw new Error(what + ': output ' + shape.h + '×' + shape.w + ', expected ' + h + '×' + w)
  }
}

// An activation step whose input is read by nothing else goes into the step that made its input
function fuse(steps, output) {
  const readers = new Map()
  const read = (index) => readers.set(index, (readers.get(index) || 0) + 1)
  for (const step of steps) {
    if (step.input !== undefined) read(step.input)
    if (step.a !== undefined) read(step.a)
    if (step.b !== undefined) read(step.b)
  }
  const byOutput = new Map(steps.map((step) => [step.output, step]))
  const out = []
  for (const step of steps) {
    if (step.kind === 'act') {
      const producer = byOutput.get(step.input)
      if (
        producer &&
        FUSES_INTO.has(producer.kind) &&
        !producer.act &&
        readers.get(step.input) === 1 &&
        step.input !== output
      ) {
        producer.act = step.act
        producer.output = step.output
        byOutput.set(step.output, producer)
        continue
      }
    }
    out.push(step)
  }
  return out
}

// The activations, as both engines apply them
export function activate(act, x) {
  switch (act) {
    case null:
    case undefined:
      return x
    case 'relu':
      return x > 0 ? x : 0
    case 'relu6':
      return x < 0 ? 0 : x > 6 ? 6 : x
    case 'relu1':
      return x < -1 ? -1 : x > 1 ? 1 : x
    case 'hardswish': {
      const t = x + 3
      return (x * (t < 0 ? 0 : t > 6 ? 6 : t)) / 6
    }
    case 'sigmoid':
      return 1 / (1 + Math.exp(-x))
    default:
      throw new Error('Activation ' + act + ' is not run')
  }
}
