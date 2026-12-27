import type { CustomLayerInterface, CustomRenderMethodInput, Map } from 'maplibre-gl'

const VERTEX = `#version 300 es
in vec4 a_pos;
in float a_born;
uniform mat4 u_matrix;
uniform vec4 u_centre;
uniform float u_size, u_now;
out float v_fresh;
out float v_size;
void main() {
  v_fresh = clamp(1.0 - (u_now - a_born) / 2.5, 0.0, 1.0);
  v_size = u_size * (1.0 + 2.2 * v_fresh * v_fresh);
  vec2 offset = (a_pos.xy - u_centre.xy) + (a_pos.zw - u_centre.zw);
  gl_Position = u_matrix * vec4(offset, 0.0, 1.0);
  gl_PointSize = v_size + 1.0;
}`
const FRAGMENT = `#version 300 es
precision mediump float;
in float v_fresh;
in float v_size;
uniform vec3 u_color, u_fresh;
uniform float u_alpha;
out vec4 color;
void main() {
  float r = length(gl_PointCoord - 0.5) * (v_size + 1.0);
  float cover = clamp(v_size * 0.5 + 0.5 - r, 0.0, 1.0);
  float a = cover * mix(u_alpha, 1.0, v_fresh);
  color = vec4(mix(u_color, u_fresh, v_fresh) * a, a);
}`
const LONG_AGO = -1e6
const SMOOTH = 200_000 // dots an ordinary laptop can redraw 60 times a second while they overlap
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
const between = (z: number, a: number, va: number, b: number, vb: number) => va + (vb - va) * Math.min(1, Math.max(0, (z - a) / (b - a)))

/**
 * Draws places straight from one GPU buffer: a million of them pan and zoom smoothly, and far out
 * the overlapping see-through dots add up to a density map. New places start large and orange.
 */
export class PointsLayer implements CustomLayerInterface {
  readonly type = 'custom' as const
  readonly id: string
  private map?: Map
  private program?: WebGLProgram
  private buffers: WebGLBuffer[] = []
  private vao?: WebGLVertexArrayObject
  private uniform: Record<string, WebGLUniformLocation | null> = {}
  private positions: Float32Array<ArrayBufferLike> = new Float32Array(0)
  private born = new Float32Array(0)
  private count = 0
  private step = 0
  private dirty = true
  private newest = LONG_AGO
  private color: [number, number, number]
  private fresh: [number, number, number]

  constructor(id: string, color: string, fresh: string) {
    this.id = id
    this.color = rgb(color)
    this.fresh = rgb(fresh)
  }

  set(positions: Float32Array) {
    this.positions = positions
    this.count = positions.length / 4
    this.born = new Float32Array(this.count).fill(LONG_AGO)
    this.dirty = true
    this.map?.triggerRepaint()
  }

  add(positions: Float32Array) {
    const total = this.count + positions.length / 4
    if (total * 4 > this.positions.length) {
      const room = Math.max(1024, total * 2)
      const [p, b] = [new Float32Array(room * 4), new Float32Array(room)]
      p.set(this.positions.subarray(0, this.count * 4))
      b.set(this.born.subarray(0, this.count))
      this.positions = p
      this.born = b
    }
    this.positions.set(positions, this.count * 4)
    this.newest = calm.matches ? LONG_AGO : performance.now() / 1000
    this.born.fill(this.newest, this.count, total)
    this.count = total
    this.dirty = true
    this.map?.triggerRepaint()
  }

  onAdd(map: Map, gl: WebGL2RenderingContext) {
    this.map = map
    const program = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Shader error')
    this.program = program
    for (const name of ['u_matrix', 'u_centre', 'u_size', 'u_now', 'u_color', 'u_fresh', 'u_alpha']) this.uniform[name] = gl.getUniformLocation(program, name)
    this.vao = gl.createVertexArray()
    this.buffers = [gl.createBuffer(), gl.createBuffer()]
    this.step = 0
    this.dirty = true
    map.on('moveend', this.settle)
  }

  private settle = () => this.map?.triggerRepaint()

  /** Reads only every `step`-th place from the buffers. */
  private stride(gl: WebGL2RenderingContext, step: number) {
    if (step === this.step) return
    this.step = step
    for (const [i, name, size] of [[0, 'a_pos', 4], [1, 'a_born', 1]] as const) {
      const at = gl.getAttribLocation(this.program!, name)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[i])
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, size * 4 * step, 0)
    }
  }

  onRemove(map: Map, gl: WebGL2RenderingContext) {
    map.off('moveend', this.settle)
    this.buffers.forEach((b) => gl.deleteBuffer(b))
    if (this.vao) gl.deleteVertexArray(this.vao)
    if (this.program) gl.deleteProgram(this.program)
    this.map = undefined
  }

  render(gl: WebGL2RenderingContext, { defaultProjectionData }: CustomRenderMethodInput) {
    if (!this.map || !this.program || !this.count) return
    if (this.dirty) {
      for (const [i, data] of [this.positions.subarray(0, this.count * 4), this.born.subarray(0, this.count)].entries()) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[i])
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
      }
      this.dirty = false
    }
    // positions are measured from the centre of the screen, where float precision is needed most
    const { lng, lat } = this.map.getCenter()
    const x = (lng + 180) / 360
    const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
    const m = Array.from(defaultProjectionData.mainMatrix as ArrayLike<number>)
    for (let r = 0; r < 4; r++) m[12 + r] += m[r] * x + m[4 + r] * y
    const [hx, hy] = [Math.fround(x), Math.fround(y)]
    const zoom = this.map.getZoom()
    const now = performance.now() / 1000

    gl.useProgram(this.program)
    gl.uniformMatrix4fv(this.uniform.u_matrix, false, m)
    gl.uniform4f(this.uniform.u_centre, hx, hy, x - hx, y - hy)
    gl.uniform1f(this.uniform.u_size, devicePixelRatio * (zoom < 11 ? between(zoom, 4, 1.6, 11, 3.2) : between(zoom, 11, 3.2, 17, 10)))
    gl.uniform1f(this.uniform.u_now, now)
    gl.uniform3fv(this.uniform.u_color, this.color)
    gl.uniform3fv(this.uniform.u_fresh, this.fresh)
    gl.uniform1f(this.uniform.u_alpha, between(zoom, 5, 0.3, 14, 0.85))
    // far out a million dots pile up on a few pixels: thin them while the map moves, draw them all once it rests
    const step = zoom < 10 && this.map.isMoving() ? Math.min(15, Math.ceil(this.count / SMOOTH)) : 1
    gl.bindVertexArray(this.vao!)
    this.stride(gl, step)
    gl.drawArrays(gl.POINTS, 0, Math.floor(this.count / step))
    gl.bindVertexArray(null)
    if (now - this.newest < 2.6) this.map.triggerRepaint()
  }
}
