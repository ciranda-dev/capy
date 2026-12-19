// A reader for the TensorFlow Lite model format (a FlatBuffer, schema.fbs of LiteRT), only the
// parts a convolutional segmentation model uses: tensors, their constant data, the operators and
// their options. Nothing is executed here: it turns the bytes into a plain graph that the GPU
// engine (gpu/engine.js) and the CPU reference (reference.js) both run. Pure, no I/O.
//
// Field numbers follow tensorflow/compiler/mlir/lite/schema/schema.fbs (a union takes two slots,
// its type then its value).

import { halfToFloat } from './fp16.js'

// BuiltinOperator values this reader names (the rest keep their number)
export const OPS = {
  0: 'ADD',
  1: 'AVERAGE_POOL_2D',
  2: 'CONCATENATION',
  3: 'CONV_2D',
  4: 'DEPTHWISE_CONV_2D',
  6: 'DEQUANTIZE',
  14: 'LOGISTIC',
  17: 'MAX_POOL_2D',
  18: 'MUL',
  19: 'RELU',
  21: 'RELU6',
  22: 'RESHAPE',
  23: 'RESIZE_BILINEAR',
  32: 'CUSTOM',
  34: 'PAD',
  40: 'MEAN',
  41: 'SUB',
  67: 'TRANSPOSE_CONV',
  97: 'RESIZE_NEAREST_NEIGHBOR',
  117: 'HARD_SWISH'
}

// TensorType
const FLOAT32 = 0
const FLOAT16 = 1
const INT32 = 2

// ActivationFunctionType
const ACTIVATIONS = { 0: 'NONE', 1: 'RELU', 2: 'RELU_N1_TO_1', 3: 'RELU6', 4: 'TANH' }

class Reader {
  constructor(bytes) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  u8(at) {
    return this.view.getUint8(at)
  }

  i32(at) {
    return this.view.getInt32(at, true)
  }

  u32(at) {
    return this.view.getUint32(at, true)
  }

  // Where field `slot` of the table at `table` is, or 0 when it isn't there
  field(table, slot) {
    const vtable = table - this.i32(table)
    const size = this.view.getUint16(vtable, true)
    const entry = 4 + slot * 2
    if (entry >= size) return 0
    const offset = this.view.getUint16(vtable + entry, true)
    return offset ? table + offset : 0
  }

  ref(at) {
    return at + this.u32(at)
  }

  table(table, slot) {
    const at = this.field(table, slot)
    return at ? this.ref(at) : 0
  }

  scalar(table, slot, read, fallback) {
    const at = this.field(table, slot)
    return at ? read.call(this, at) : fallback
  }

  // { start, length } of the vector in field `slot`, or null
  vector(table, slot) {
    const at = this.field(table, slot)
    if (!at) return null
    const start = this.ref(at)
    return { start: start + 4, length: this.u32(start) }
  }

  ints(table, slot) {
    const vec = this.vector(table, slot)
    if (!vec) return []
    const out = new Array(vec.length)
    for (let i = 0; i < vec.length; i++) out[i] = this.i32(vec.start + i * 4)
    return out
  }

  tables(table, slot) {
    const vec = this.vector(table, slot)
    if (!vec) return []
    const out = new Array(vec.length)
    for (let i = 0; i < vec.length; i++) out[i] = this.ref(vec.start + i * 4)
    return out
  }

  bytesOf(table, slot) {
    const vec = this.vector(table, slot)
    if (!vec) return null
    return this.bytes.subarray(vec.start, vec.start + vec.length)
  }

  string(table, slot) {
    const raw = this.bytesOf(table, slot)
    return raw ? new TextDecoder().decode(raw) : null
  }
}

// parseModel(bytes) → { tensors, operators, inputs, outputs, description }. Each tensor:
// { index, name, shape, type, data } where data is a Float32Array (FLOAT16 constants widened) or
// an Int32Array for INT32 constants, null for activations. Each operator: { op, custom, inputs,
// outputs, options }
export function parseModel(bytes) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes)
  if (bytes.byteLength < 8) throw new Error('Not a TFLite model: too short')
  const ident = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7])
  if (ident !== 'TFL3') throw new Error('Not a TFLite model: no TFL3 identifier')
  const r = new Reader(bytes)
  const model = r.ref(0)
  const codes = r.tables(model, 1).map((code) => {
    const deprecated = r.scalar(code, 0, Reader.prototype.u8, 0)
    const builtin = r.scalar(code, 3, Reader.prototype.i32, 0)
    return { builtin: Math.max(deprecated, builtin), custom: r.string(code, 1) }
  })
  const subgraphs = r.tables(model, 2)
  if (subgraphs.length !== 1) throw new Error('Expected one subgraph, got ' + subgraphs.length)
  const buffers = r.tables(model, 4).map((buffer) => {
    if (r.field(buffer, 1)) throw new Error('Buffers stored outside the FlatBuffer are not read')
    return r.bytesOf(buffer, 0)
  })
  const graph = subgraphs[0]
  const tensors = r.tables(graph, 0).map((tensor, index) => {
    const shape = r.ints(tensor, 0)
    const type = r.scalar(tensor, 1, Reader.prototype.u8, FLOAT32)
    const buffer = r.scalar(tensor, 2, Reader.prototype.u32, 0)
    const name = r.string(tensor, 3) || ''
    const raw = buffers[buffer]
    let data = null
    if (raw && raw.byteLength) data = decode(raw, type, name)
    return { index, name, shape, type, data }
  })
  const operators = r.tables(graph, 3).map((op) => {
    const code = codes[r.scalar(op, 0, Reader.prototype.u32, 0)]
    const name = OPS[code.builtin] || 'OP_' + code.builtin
    const options = r.table(op, 4)
    return {
      op: name,
      custom: code.custom,
      inputs: r.ints(op, 1),
      outputs: r.ints(op, 2),
      options: optionsOf(r, name, options, r.bytesOf(op, 5))
    }
  })
  return {
    tensors,
    operators,
    inputs: r.ints(graph, 1),
    outputs: r.ints(graph, 2),
    description: r.string(model, 3) || ''
  }
}

function decode(raw, type, name) {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  if (type === FLOAT32) {
    const out = new Float32Array(raw.byteLength / 4)
    for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true)
    return out
  }
  if (type === FLOAT16) {
    const out = new Float32Array(raw.byteLength / 2)
    for (let i = 0; i < out.length; i++) out[i] = halfToFloat(view.getUint16(i * 2, true))
    return out
  }
  if (type === INT32) {
    const out = new Int32Array(raw.byteLength / 4)
    for (let i = 0; i < out.length; i++) out[i] = view.getInt32(i * 4, true)
    return out
  }
  throw new Error('Tensor ' + name + ': type ' + type + ' is not read')
}

const SAME = 0

function padding(value) {
  return value === SAME ? 'SAME' : 'VALID'
}

function activation(value) {
  const name = ACTIVATIONS[value]
  if (!name || name === 'TANH') throw new Error('Fused activation ' + value + ' is not run')
  return name
}

function optionsOf(r, name, t, custom) {
  const i32 = (slot, fallback) => (t ? r.scalar(t, slot, Reader.prototype.i32, fallback) : fallback)
  const u8 = (slot, fallback) => (t ? r.scalar(t, slot, Reader.prototype.u8, fallback) : fallback)
  switch (name) {
    case 'CONV_2D':
      return {
        padding: padding(u8(0, 0)),
        strideW: i32(1, 1),
        strideH: i32(2, 1),
        activation: activation(u8(3, 0)),
        dilationW: i32(4, 1),
        dilationH: i32(5, 1)
      }
    case 'DEPTHWISE_CONV_2D':
      return {
        padding: padding(u8(0, 0)),
        strideW: i32(1, 1),
        strideH: i32(2, 1),
        multiplier: i32(3, 1),
        activation: activation(u8(4, 0)),
        dilationW: i32(5, 1),
        dilationH: i32(6, 1)
      }
    case 'AVERAGE_POOL_2D':
    case 'MAX_POOL_2D':
      return {
        padding: padding(u8(0, 0)),
        strideW: i32(1, 1),
        strideH: i32(2, 1),
        filterW: i32(3, 1),
        filterH: i32(4, 1),
        activation: activation(u8(5, 0))
      }
    case 'ADD':
    case 'MUL':
    case 'SUB':
      return { activation: activation(u8(0, 0)) }
    case 'CONCATENATION':
      return { axis: i32(0, 0), activation: activation(u8(1, 0)) }
    case 'RESIZE_BILINEAR':
      return { alignCorners: u8(2, 0) === 1, halfPixelCenters: u8(3, 0) === 1 }
    case 'RESHAPE':
      return { shape: t ? r.ints(t, 0) : null }
    case 'MEAN':
      return { keepDims: u8(0, 0) === 1 }
    case 'TRANSPOSE_CONV':
      return {
        padding: padding(u8(0, 0)),
        strideW: i32(1, 1),
        strideH: i32(2, 1),
        activation: activation(u8(3, 0))
      }
    case 'CUSTOM':
      return { raw: custom ? new Uint8Array(custom) : null }
    default:
      return {}
  }
}
