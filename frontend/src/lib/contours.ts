/** Contour lines of a small procedural terrain. The same seed always draws the same map. */
function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function contourPaths(seed: number, width: number, height: number, levels = 9, cell = 12): string[] {
  const rnd = random(seed + 1)
  const cols = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const hills = Array.from({ length: 9 }, () => ({
    x: rnd() * width,
    y: rnd() * height,
    r: (0.35 + rnd() * 0.75) * Math.max(height, width / 4),
    h: rnd() < 0.3 ? -0.7 : 0.5 + rnd() * 0.7,
  }))
  const at = (x: number, y: number) =>
    hills.reduce((sum, p) => sum + p.h * Math.exp(-((x - p.x) ** 2 + ((y - p.y) * 1.5) ** 2) / (p.r * p.r)), 0)
  const z: number[][] = []
  let min = Infinity
  let max = -Infinity
  for (let j = 0; j <= rows; j++) {
    z.push([])
    for (let i = 0; i <= cols; i++) {
      const v = at(i * cell, j * cell)
      z[j].push(v)
      min = Math.min(min, v)
      max = Math.max(max, v)
    }
  }
  const paths: string[] = []
  for (let l = 1; l <= levels; l++) {
    const level = min + ((max - min) * l) / (levels + 1)
    let d = ''
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        // marching squares: where does this level cross each edge of the cell?
        const [a, b, c, e] = [z[j][i], z[j][i + 1], z[j + 1][i + 1], z[j + 1][i]]
        const cut = (p: number, q: number) => (level - p) / (q - p)
        const pts: string[] = []
        const add = (x: number, y: number) => pts.push(`${((i + x) * cell).toFixed(1)} ${((j + y) * cell).toFixed(1)}`)
        if (a > level !== b > level) add(cut(a, b), 0)
        if (b > level !== c > level) add(1, cut(b, c))
        if (e > level !== c > level) add(cut(e, c), 1)
        if (a > level !== e > level) add(0, cut(a, e))
        for (let k = 0; k + 1 < pts.length; k += 2) d += `M${pts[k]}L${pts[k + 1]}`
      }
    }
    paths.push(d)
  }
  return paths
}
