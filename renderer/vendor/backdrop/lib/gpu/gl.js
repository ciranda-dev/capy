// Small WebGL2 helpers shared by the engine and the compositor: programs drawn as one triangle
// that covers the target, float textures and their framebuffers.

export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

export const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
out vec4 outColor;
`

export class GLError extends Error {
  constructor(message, code = 'gl') {
    super(message)
    this.code = code
  }
}

// What the effect needs of a WebGL2 context, or the reason it can't run there
export function requirements(gl) {
  if (!gl) return 'no-webgl2'
  if (!gl.getExtension('EXT_color_buffer_float')) return 'no-float-render'
  return null
}

export function createContext(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    desynchronized: true,
    powerPreference: 'default'
  })
  const missing = requirements(gl)
  if (missing) {
    throw new GLError('WebGL2 with float render targets is required (' + missing + ')', missing)
  }
  gl.getExtension('KHR_parallel_shader_compile')
  return gl
}

export class Programs {
  constructor(gl) {
    this.gl = gl
    this.cache = new Map()
    this.vertex = this.shader(gl.VERTEX_SHADER, VERTEX)
    this.vao = gl.createVertexArray()
  }

  shader(type, source) {
    const gl = this.gl
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    return shader
  }

  // A program for a fragment source (the same source gives the same program). samplers: the
  // uniform names bound to texture units 0, 1, 2… in order. Linked lazily: check() waits for all
  get(source, samplers = []) {
    let entry = this.cache.get(source)
    if (entry) return entry
    const gl = this.gl
    const fragment = this.shader(gl.FRAGMENT_SHADER, source)
    const program = gl.createProgram()
    gl.attachShader(program, this.vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    entry = { program, fragment, source, samplers, uniforms: new Map(), checked: false }
    this.cache.set(source, entry)
    return entry
  }

  // Every program linked, its samplers set; throws with the compiler's log if one failed
  check() {
    const gl = this.gl
    for (const entry of this.cache.values()) {
      if (entry.checked) continue
      if (!gl.getProgramParameter(entry.program, gl.LINK_STATUS)) {
        const log = gl.getShaderInfoLog(entry.fragment) || gl.getProgramInfoLog(entry.program)
        throw new GLError('Shader failed: ' + log, 'shader')
      }
      gl.useProgram(entry.program)
      entry.samplers.forEach((name, unit) => {
        const at = gl.getUniformLocation(entry.program, name)
        if (at) gl.uniform1i(at, unit)
      })
      entry.checked = true
    }
  }

  // Whether every program finished linking (KHR_parallel_shader_compile), so check() won't block
  ready() {
    const gl = this.gl
    const ext = gl.getExtension('KHR_parallel_shader_compile')
    if (!ext) return true
    for (const entry of this.cache.values()) {
      if (!entry.checked && !gl.getProgramParameter(entry.program, ext.COMPLETION_STATUS_KHR)) {
        return false
      }
    }
    return true
  }

  uniform(entry, name) {
    let at = entry.uniforms.get(name)
    if (at === undefined) {
      at = this.gl.getUniformLocation(entry.program, name)
      entry.uniforms.set(name, at)
    }
    return at
  }

  // Draws `entry` into `target` ({ framebuffer, width, height }, null for the canvas) with these
  // textures on units 0, 1, 2…
  draw(entry, target, textures, width, height, set = null) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.framebuffer : null)
    gl.viewport(0, 0, width, height)
    gl.useProgram(entry.program)
    for (let unit = 0; unit < textures.length; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, textures[unit])
    }
    if (set) set((name) => this.uniform(entry, name))
    gl.bindVertexArray(this.vao)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  destroy() {
    const gl = this.gl
    for (const entry of this.cache.values()) {
      gl.deleteProgram(entry.program)
      gl.deleteShader(entry.fragment)
    }
    gl.deleteShader(this.vertex)
    gl.deleteVertexArray(this.vao)
    this.cache.clear()
  }
}

// A texture to render into (and read from with texelFetch or a filtered sample)
export function target(gl, width, height, { format = 'rgba16f', filter = 'nearest' } = {}) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  const formats = {
    rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rgba32f: [gl.RGBA32F, gl.RGBA, gl.FLOAT],
    r16f: [gl.R16F, gl.RED, gl.HALF_FLOAT],
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE]
  }
  const [internal, layout, type] = formats[format]
  gl.texStorage2D(gl.TEXTURE_2D, 1, internal, width, height)
  const mode = filter === 'linear' ? gl.LINEAR : gl.NEAREST
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mode)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mode)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const framebuffer = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    throw new GLError('Framebuffer ' + format + ' incomplete: ' + status, 'framebuffer')
  }
  return { texture, framebuffer, width, height, layout, type, format }
}

export function destroyTarget(gl, t) {
  if (!t) return
  gl.deleteTexture(t.texture)
  gl.deleteFramebuffer(t.framebuffer)
}

// A constant float texture (weights), RGBA32F, sampled with texelFetch
export function constantTexture(gl, width, height, data) {
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.FLOAT, data)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  return texture
}

// A float literal GLSL accepts
export function f(value) {
  const s = String(value)
  return /[.eE]/.test(s) ? s : s + '.0'
}
