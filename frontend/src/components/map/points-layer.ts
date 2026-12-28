import type { CustomLayerInterface, CustomRenderMethodInput, Map } from 'maplibre-gl'
import { type DotStyle, EVERYTHING, groupOf } from '@/lib/dots'
import { KIND_ICONS } from '@/lib/kinds'
import type { Ink } from './basemap'

const VERTEX = `#version 300 es
in vec4 a_pos;
in float a_born;
in float a_kind;
in float a_group;
uniform mat4 u_matrix;
uniform vec4 u_centre;
uniform vec3 u_color, u_groups[4];
uniform float u_size, u_now, u_detail;
out float v_fresh;
out float v_size;
out vec3 v_color;
flat out float v_kind;
void main() {
  if (a_group > 3.5) { // hidden
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  v_fresh = clamp(1.0 - (u_now - a_born) / 2.5, 0.0, 1.0);
  v_size = u_size * (1.0 + 2.2 * v_fresh * v_fresh);
  v_color = mix(u_color, u_groups[int(a_group)], u_detail);
  v_kind = a_kind;
  vec2 offset = (a_pos.xy - u_centre.xy) + (a_pos.zw - u_centre.zw);
  gl_Position = u_matrix * vec4(offset, 0.0, 1.0);
  gl_PointSize = v_size + 1.0;
}`
const FRAGMENT = `#version 300 es
precision mediump float;
in float v_fresh;
in float v_size;
in vec3 v_color;
flat in float v_kind;
uniform vec3 u_fresh, u_edge;
uniform float u_alpha, u_ring, u_icon;
uniform sampler2D u_icons;
out vec4 color;
void main() {
  vec2 at = (gl_PointCoord - 0.5) * (v_size + 1.0);
  float r = length(at);
  float cover = clamp(v_size * 0.5 + 0.5 - r, 0.0, 1.0);
  float inside = clamp(v_size * 0.5 - u_ring + 0.5 - r, 0.0, 1.0);
  vec2 icon = at / (v_size * 0.58) + 0.5;
  bool within = all(greaterThan(icon, vec2(0.0))) && all(lessThan(icon, vec2(1.0)));
  float line = texture(u_icons, vec2((clamp(icon.x, 0.0, 1.0) + v_kind) / 8.0, clamp(icon.y, 0.0, 1.0))).r;
  float a = cover * mix(u_alpha, 1.0, v_fresh);
  vec3 fill = mix(v_color, u_fresh, v_fresh);
  color = vec4(mix(u_edge, fill, inside * (1.0 - (within ? line * u_icon : 0.0))) * a, a);
}`
const LONG_AGO = -1e6
const SMOOTH = 200_000 // dots an ordinary laptop can redraw 60 times a second while they overlap
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
const between = (z: number, a: number, va: number, b: number, vb: number) => va + (vb - va) * Math.min(1, Math.max(0, (z - a) / (b - a)))

/** Width of a dot in CSS pixels. From street level on it is wide enough to hold an icon. */
export const dotSize = (zoom: number) =>
  zoom < 11 ? between(zoom, 4, 1.6, 11, 3.6) : zoom < 14 ? between(zoom, 11, 3.6, 14, 9) : between(zoom, 14, 9, 17, 25)

const CELL = 64
/** The icons side by side, as one channel of coverage. */
function drawIcons(): Uint8Array {
  const canvas = new OffscreenCanvas(CELL * KIND_ICONS.length, CELL)
  const pen = canvas.getContext('2d')!
  pen.lineWidth = 2.4
  pen.lineCap = pen.lineJoin = 'round'
  KIND_ICONS.forEach((path, i) => {
    pen.setTransform(CELL / 26, 0, 0, CELL / 26, i * CELL + CELL / 26, CELL / 26) // a unit of room on every side
    pen.stroke(new Path2D(path))
  })
  return new Uint8Array(pen.getImageData(0, 0, canvas.width, CELL).data.filter((_, i) => i % 4 === 3))
}

/**
 * Draws places straight from one GPU buffer: a million of them pan and zoom smoothly, and far out
 * the overlapping see-through dots add up to a density map. Closer in they take the colour of their
 * kind, then grow an icon. New places start large and orange.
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
  private kinds = new Float32Array(0)
  private groups = new Float32Array(0)
  private style = EVERYTHING
  private icons?: WebGLTexture
  private count = 0
  private step = 0
  private dirty = true
  private newest = LONG_AGO
  private color: [number, number, number]
  private fresh: [number, number, number]
  private edge: [number, number, number]
  private palette: number[]

  constructor(id: string, ink: Ink) {
    this.id = id
    this.color = rgb(ink.green)
    this.fresh = rgb(ink.orange)
    this.edge = rgb(ink.halo)
    this.palette = ink.groups.flatMap(rgb)
  }

  set(positions: Float32Array, kinds: ArrayLike<number>) {
    this.positions = positions
    this.count = positions.length / 4
    this.kinds = Float32Array.from(kinds)
    this.born = new Float32Array(this.count).fill(LONG_AGO)
    this.groups = new Float32Array(this.count)
    this.group(0)
    this.dirty = true
    this.map?.triggerRepaint()
  }

  restyle(style: DotStyle) {
    this.style = style
    this.group(0)
    this.dirty = true
    this.map?.triggerRepaint()
  }

  private group(from: number) {
    for (let i = from; i < this.count; i++) this.groups[i] = groupOf(this.kinds[i], this.style)
  }

  add(positions: Float32Array, kinds: ArrayLike<number>) {
    const total = this.count + positions.length / 4
    if (total * 4 > this.positions.length) {
      const room = Math.max(1024, total * 2)
      const [p, b, k, g] = [new Float32Array(room * 4), new Float32Array(room), new Float32Array(room), new Float32Array(room)]
      p.set(this.positions.subarray(0, this.count * 4))
      b.set(this.born.subarray(0, this.count))
      k.set(this.kinds.subarray(0, this.count))
      g.set(this.groups.subarray(0, this.count))
      this.positions = p
      this.born = b
      this.kinds = k
      this.groups = g
    }
    this.positions.set(positions, this.count * 4)
    this.kinds.set(kinds, this.count)
    this.newest = calm.matches ? LONG_AGO : performance.now() / 1000
    this.born.fill(this.newest, this.count, total)
    const from = this.count
    this.count = total
    this.group(from)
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
    for (const name of ['u_matrix', 'u_centre', 'u_size', 'u_now', 'u_color', 'u_fresh', 'u_alpha', 'u_groups', 'u_detail', 'u_edge', 'u_ring', 'u_icon', 'u_icons']) this.uniform[name] = gl.getUniformLocation(program, name)
    this.vao = gl.createVertexArray()
    this.buffers = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer(), gl.createBuffer()]
    this.icons = undefined
    this.step = 0
    this.dirty = true
    map.on('moveend', this.settle)
  }

  private settle = () => this.map?.triggerRepaint()

  /** Reads only every `step`-th place from the buffers. */
  private stride(gl: WebGL2RenderingContext, step: number) {
    if (step === this.step) return
    this.step = step
    for (const [i, name, size] of [[0, 'a_pos', 4], [1, 'a_born', 1], [2, 'a_kind', 1], [3, 'a_group', 1]] as const) {
      const at = gl.getAttribLocation(this.program!, name)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[i])
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, size * 4 * step, 0)
    }
  }

  onRemove(map: Map, gl: WebGL2RenderingContext) {
    map.off('moveend', this.settle)
    this.buffers.forEach((b) => gl.deleteBuffer(b))
    if (this.icons) gl.deleteTexture(this.icons)
    if (this.vao) gl.deleteVertexArray(this.vao)
    if (this.program) gl.deleteProgram(this.program)
    this.map = undefined
  }

  /** Done while drawing, when MapLibre expects its texture settings to be changed. */
  private loadIcons(gl: WebGL2RenderingContext) {
    this.icons = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.icons)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, CELL * KIND_ICONS.length, CELL, 0, gl.RED, gl.UNSIGNED_BYTE, drawIcons())
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  render(gl: WebGL2RenderingContext, { defaultProjectionData }: CustomRenderMethodInput) {
    if (!this.map || !this.program || !this.count) return
    if (this.dirty) {
      for (const [i, data] of [this.positions.subarray(0, this.count * 4), this.born.subarray(0, this.count), this.kinds.subarray(0, this.count), this.groups.subarray(0, this.count)].entries()) {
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
    const size = dotSize(zoom)
    gl.activeTexture(gl.TEXTURE0)
    if (this.icons) gl.bindTexture(gl.TEXTURE_2D, this.icons)
    else this.loadIcons(gl)
    gl.uniform1i(this.uniform.u_icons, 0)
    gl.uniform1f(this.uniform.u_size, devicePixelRatio * size)
    gl.uniform1f(this.uniform.u_ring, devicePixelRatio * between(zoom, 11, 0, 14, 1.5))
    gl.uniform1f(this.uniform.u_icon, between(size, 14, 0, 19, 1))
    gl.uniform1f(this.uniform.u_detail, between(zoom, 9, 0, 11.5, 1))
    gl.uniform3fv(this.uniform.u_groups, this.palette)
    gl.uniform3fv(this.uniform.u_edge, this.edge)
    gl.uniform1f(this.uniform.u_now, now)
    gl.uniform3fv(this.uniform.u_color, this.color)
    gl.uniform3fv(this.uniform.u_fresh, this.fresh)
    gl.uniform1f(this.uniform.u_alpha, between(zoom, 5, 0.3, 13, 1))
    // far out a million dots pile up on a few pixels: thin them while the map moves, draw them all once it rests
    const step = zoom < 10 && this.map.isMoving() ? Math.min(15, Math.ceil(this.count / SMOOTH)) : 1
    gl.bindVertexArray(this.vao!)
    this.stride(gl, step)
    gl.drawArrays(gl.POINTS, 0, Math.floor(this.count / step))
    gl.bindVertexArray(null)
    if (now - this.newest < 2.6) this.map.triggerRepaint()
  }
}
