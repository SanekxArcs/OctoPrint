import * as THREE from "three"
import type { PrinterProfile } from "@/lib/types"

/** Index = feature type id from the worker. Colours follow PrusaSlicer's preview. */
export const FEATURES = [
  { name: "Other", color: 0xb0b0b0 },
  { name: "External perimeter", color: 0xff7d38 },
  { name: "Perimeter", color: 0xffe64d },
  { name: "Overhang perimeter", color: 0x1f1fff },
  { name: "Internal infill", color: 0xb03029 },
  { name: "Solid infill", color: 0x9654cc },
  { name: "Top solid infill", color: 0xf04040 },
  { name: "Bridge infill", color: 0x4d80ba },
  { name: "Gap fill", color: 0xffffff },
  { name: "Skirt / brim", color: 0x00876e },
  { name: "Support", color: 0x00ff00 },
  { name: "Support interface", color: 0x008000 },
  { name: "Wipe tower", color: 0xb3e3ab },
  { name: "Ironing", color: 0xff8c69 },
]

/** Above this many segments, draw lines instead of solid extrusions. */
const SOLID_LIMIT = 2_500_000

export interface Model {
  ext: {
    pos: Float32Array
    type: Uint8Array
    width: Float32Array
    offset: Float64Array
    count: number
  }
  travel: { pos: Float32Array; count: number }
  layers: {
    z: Float32Array
    height: Float32Array
    extEnd: Uint32Array
    travEnd: Uint32Array
  }
  bounds: {
    minX: number
    minY: number
    minZ: number
    maxX: number
    maxY: number
    maxZ: number
  } | null
  stats: { lines: number; filament: number }
}

export interface ViewOptions {
  layer: number
  /** Show just this layer instead of everything up to it. */
  single: boolean
  travel: boolean
  /** Number of segments already printed, or null when this file isn't printing. */
  printed: number | null
}

/** How many segments are done once the printer has consumed `filepos` bytes of the file. */
export function printedSegments(model: Model, filepos: number): number {
  const off = model.ext.offset
  let lo = 0
  let hi = off.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (off[mid] <= filepos) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function layerOfSegment(model: Model, segment: number): number {
  const end = model.layers.extEnd
  let lo = 0
  let hi = end.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (end[mid] > segment) hi = mid
    else lo = mid + 1
  }
  return lo
}

export function usedFeatures(model: Model) {
  const seen = new Set(model.ext.type)
  return FEATURES.filter((_, i) => seen.has(i))
}

/** Feature ids that aren't the part itself: start G-code and purge line, skirt, wipe tower. */
const NOT_PART = new Set([0, 9, 12])

/** Box around the part, without the purge line and skirt. Falls back to everything extruded. */
export function partBounds(model: Model): NonNullable<Model["bounds"]> | null {
  const { pos, type, count } = model.ext
  const b = {
    minX: Infinity,
    minY: Infinity,
    minZ: 0,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  }
  for (let i = 0; i < count; i++) {
    if (NOT_PART.has(type[i])) continue
    for (let p = i * 6; p < i * 6 + 6; p += 3) {
      b.minX = Math.min(b.minX, pos[p])
      b.maxX = Math.max(b.maxX, pos[p])
      b.minY = Math.min(b.minY, pos[p + 1])
      b.maxY = Math.max(b.maxY, pos[p + 1])
      b.maxZ = Math.max(b.maxZ, pos[p + 2])
    }
  }
  return Number.isFinite(b.minX) ? b : model.bounds
}

type Drawable = THREE.Mesh | THREE.LineSegments

const lines = (points: ArrayLike<number>, material: THREE.LineBasicMaterial) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(points as number[], 3))
  return new THREE.LineSegments(g, material)
}

/** Draws one G-code model on the print bed. Renders only when something changed. */
export class GcodeScene {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.5, 10000)
  private readonly modelGroup = new THREE.Group()
  private readonly bedGroup = new THREE.Group()
  private readonly nozzle: THREE.Mesh
  private readonly observer: ResizeObserver
  private readonly container: HTMLElement
  private readonly abort = new AbortController()

  private model: Model | null = null
  private solid: THREE.InstancedMesh | null = null
  private layerMesh: THREE.InstancedMesh | null = null
  private layerMeshFor = -1
  private line: THREE.LineSegments | null = null
  private ghost: THREE.LineSegments | null = null
  private travel: THREE.LineSegments | null = null

  private frame = 0
  private dark = false
  private bed = { w: 235, d: 235, center: false, round: false }
  private readonly view = {
    target: new THREE.Vector3(),
    radius: 450,
    theta: -Math.PI / 2 - 0.5,
    phi: 0.95,
  }

  constructor(container: HTMLElement) {
    this.container = container
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
    const el = this.renderer.domElement
    el.className = "absolute inset-0 size-full touch-none cursor-grab active:cursor-grabbing"
    container.appendChild(el)

    this.camera.up.set(0, 0, 1)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x556677, 1.7))
    const key = new THREE.DirectionalLight(0xffffff, 1.8)
    key.position.set(-1, -2, 3)
    const fill = new THREE.DirectionalLight(0xffffff, 0.5)
    fill.position.set(2, 1, 1)
    this.scene.add(key, fill, this.bedGroup, this.modelGroup)

    const cone = new THREE.ConeGeometry(2.2, 7, 20)
    cone.rotateX(-Math.PI / 2)
    cone.translate(0, 0, 3.5)
    this.nozzle = new THREE.Mesh(cone, new THREE.MeshLambertMaterial({ color: 0xec6a2c }))
    this.nozzle.visible = false
    this.scene.add(this.nozzle)

    this.setupControls(el)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(container)
    this.buildBed()
    this.resetView()
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.abort.abort()
    this.observer.disconnect()
    this.clear()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  setTheme(dark: boolean) {
    this.dark = dark
    this.buildBed()
    if (this.ghost) this.styleGhost()
    this.requestRender()
  }

  setProfile(profile: PrinterProfile | null) {
    if (!profile) return
    const v = profile.volume
    this.bed = {
      w: v.width || 235,
      d: v.depth || v.width || 235,
      center: v.origin === "center",
      round: v.formFactor === "circular",
    }
    this.buildBed()
    if (!this.model) this.resetView()
    this.requestRender()
  }

  setModel(model: Model | null) {
    this.clear()
    this.model = model
    if (model?.ext.count) this.buildModel(model)
    this.resetView()
  }

  update({ layer, single, travel, printed }: ViewOptions) {
    const m = this.model
    if (!m?.ext.count || !this.ghost) return
    const { extEnd, travEnd } = m.layers
    const L = Math.min(layer, extEnd.length - 1)
    const start = L > 0 ? extEnd[L - 1] : 0
    const end = extEnd[L]

    let mainEnd = end
    let ghostEnd = m.ext.count
    if (single) ghostEnd = mainEnd
    else if (printed != null) mainEnd = Math.min(end, printed)

    if (this.solid) {
      // An InstancedMesh can only draw a prefix, so one layer gets its own small mesh.
      this.solid.visible = !single
      if (!single) this.solid.count = mainEnd
      if (single && this.layerMeshFor !== L) {
        this.drop(this.layerMesh)
        this.layerMesh = this.buildInstanced(m, start, end)
        this.layerMeshFor = L
        this.modelGroup.add(this.layerMesh)
      }
      if (this.layerMesh) this.layerMesh.visible = single
    }
    const from = single ? start : 0
    this.line?.geometry.setDrawRange(from * 2, (mainEnd - from) * 2)
    this.ghost.visible = ghostEnd > mainEnd
    this.ghost.geometry.setDrawRange(mainEnd * 2, (ghostEnd - mainEnd) * 2)

    if (this.travel) {
      const tFrom = single && L > 0 ? travEnd[L - 1] : 0
      this.travel.visible = travel
      this.travel.geometry.setDrawRange(tFrom * 2, (travEnd[L] - tFrom) * 2)
    }

    this.nozzle.visible = printed != null && printed > 0
    if (printed) {
      const p = (printed - 1) * 6
      this.nozzle.position.set(m.ext.pos[p + 3], m.ext.pos[p + 4], m.ext.pos[p + 5])
    }
    this.requestRender()
  }

  resetView() {
    const b = this.model && partBounds(this.model)
    const { w, d, center } = this.bed
    if (b) {
      this.view.target.set((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, b.maxZ / 2)
      this.view.radius = Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ, 20) * 2.3
    } else {
      this.view.target.set(center ? 0 : w / 2, center ? 0 : d / 2, 0)
      this.view.radius = Math.max(w, d) * 1.9
    }
    this.view.theta = -Math.PI / 2 - 0.5
    this.view.phi = 0.95
    this.updateCamera()
  }

  // ---------- building ----------

  private drop(o: Drawable | null) {
    if (!o) return
    o.removeFromParent()
    o.geometry.dispose()
    ;(o.material as THREE.Material).dispose()
    if (o instanceof THREE.InstancedMesh) o.dispose()
  }

  private clear() {
    for (const o of [this.solid, this.layerMesh, this.line, this.ghost, this.travel]) this.drop(o)
    this.solid = this.layerMesh = this.line = this.ghost = this.travel = null
    this.layerMeshFor = -1
    this.nozzle.visible = false
    this.model = null
    this.requestRender()
  }

  private buildBed() {
    for (const o of [...this.bedGroup.children]) this.drop(o as Drawable)
    const { w, d, center, round } = this.bed
    const x0 = center ? -w / 2 : 0
    const y0 = center ? -d / 2 : 0
    const c = this.dark
      ? { plate: 0x262b31, grid: 0x353c44, edge: 0x5b6672 }
      : { plate: 0xf7f8f9, grid: 0xd9dee3, edge: 0x98a3ae }

    const plate = new THREE.Mesh(
      round ? new THREE.CircleGeometry(w / 2, 96) : new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ color: c.plate, side: THREE.DoubleSide }),
    )
    plate.position.set(x0 + w / 2, y0 + d / 2, -0.08)
    this.bedGroup.add(plate)

    const grid: number[] = []
    const r = w / 2
    for (let x = 0; x <= w + 1e-6; x += 10) {
      const half = round ? Math.sqrt(Math.max(0, r * r - (x - r) ** 2)) : d / 2
      grid.push(x0 + x, y0 + d / 2 - half, 0, x0 + x, y0 + d / 2 + half, 0)
    }
    for (let y = 0; y <= d + 1e-6; y += 10) {
      const half = round ? Math.sqrt(Math.max(0, r * r - (y - r) ** 2)) : w / 2
      grid.push(x0 + w / 2 - half, y0 + y, 0, x0 + w / 2 + half, y0 + y, 0)
    }
    this.bedGroup.add(lines(grid, new THREE.LineBasicMaterial({ color: c.grid })))

    if (!round) {
      const x1 = x0 + w
      const y1 = y0 + d
      const edge = [
        [x0, y0, x1, y0],
        [x1, y0, x1, y1],
        [x1, y1, x0, y1],
        [x0, y1, x0, y0],
      ].flatMap(([a, b, e, f]) => [a, b, 0, e, f, 0])
      this.bedGroup.add(lines(edge, new THREE.LineBasicMaterial({ color: c.edge })))
    }
  }

  private buildModel(m: Model) {
    const position = new THREE.BufferAttribute(m.ext.pos, 3)
    if (m.ext.count <= SOLID_LIMIT) {
      this.solid = this.buildInstanced(m, 0, m.ext.count)
      this.modelGroup.add(this.solid)
    } else {
      const palette = FEATURES.map((f) => new THREE.Color(f.color))
      const colors = new Float32Array(m.ext.count * 6)
      for (let i = 0; i < m.ext.count; i++) {
        const c = palette[m.ext.type[i]] ?? palette[0]
        colors.set([c.r, c.g, c.b, c.r, c.g, c.b], i * 6)
      }
      const g = new THREE.BufferGeometry()
      g.setAttribute("position", position)
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3))
      this.line = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }))
      this.line.frustumCulled = false
      this.modelGroup.add(this.line)
    }

    const ghost = new THREE.BufferGeometry()
    ghost.setAttribute("position", position)
    this.ghost = new THREE.LineSegments(
      ghost,
      new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }),
    )
    this.ghost.frustumCulled = false
    this.styleGhost()
    this.modelGroup.add(this.ghost)

    if (m.travel.count) {
      const g = new THREE.BufferGeometry()
      g.setAttribute("position", new THREE.BufferAttribute(m.travel.pos, 3))
      this.travel = new THREE.LineSegments(
        g,
        new THREE.LineBasicMaterial({
          color: 0x2a9fd6,
          transparent: true,
          opacity: 0.4,
          depthWrite: false,
        }),
      )
      this.travel.frustumCulled = false
      this.travel.visible = false
      this.modelGroup.add(this.travel)
    }
  }

  private styleGhost() {
    const mat = this.ghost?.material as THREE.LineBasicMaterial
    mat.color.set(this.dark ? 0x8899aa : 0x5b6875)
    mat.opacity = this.dark ? 0.16 : 0.14
  }

  /** One box per extrusion segment in [start, end), sized by line width and layer height. */
  private buildInstanced(model: Model, start: number, end: number) {
    const n = end - start
    const { ext, layers } = model
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial(),
      Math.max(n, 1),
    )
    mesh.frustumCulled = false
    const m = mesh.instanceMatrix.array
    const colors = new Float32Array(Math.max(n, 1) * 3)
    const palette = FEATURES.map((f) => new THREE.Color(f.color))
    const { extEnd, height } = layers
    let l = 0
    for (let i = 0; i < n; i++) {
      const s = start + i
      while (l < extEnd.length - 1 && extEnd[l] <= s) l++
      const p = s * 6
      const x0 = ext.pos[p]
      const y0 = ext.pos[p + 1]
      const dx = ext.pos[p + 3] - x0
      const dy = ext.pos[p + 4] - y0
      const lenXY = Math.sqrt(dx * dx + dy * dy)
      const w = ext.width[s]
      const h = height[l]
      const len = lenXY + w * 0.5
      const cos = lenXY > 1e-6 ? dx / lenXY : 1
      const sin = lenXY > 1e-6 ? dy / lenXY : 0
      const o = i * 16
      // Column-major: X along the segment, Y across it, Z up. Unset entries stay 0.
      m[o] = cos * len
      m[o + 1] = sin * len
      m[o + 4] = -sin * w
      m[o + 5] = cos * w
      m[o + 10] = h
      m[o + 12] = x0 + dx / 2
      m[o + 13] = y0 + dy / 2
      m[o + 14] = (ext.pos[p + 2] + ext.pos[p + 5]) / 2 - h / 2
      m[o + 15] = 1
      const c = palette[ext.type[s]] ?? palette[0]
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3)
    mesh.count = n
    return mesh
  }

  // ---------- camera ----------

  private updateCamera() {
    const { target, radius, theta, phi } = this.view
    const sp = Math.sin(phi)
    this.camera.position.set(
      target.x + radius * sp * Math.cos(theta),
      target.y + radius * sp * Math.sin(theta),
      target.z + radius * Math.cos(phi),
    )
    this.camera.lookAt(target)
    this.camera.near = Math.max(radius / 500, 0.05)
    this.camera.far = radius * 20 + 2000
    this.camera.updateProjectionMatrix()
    this.requestRender()
  }

  private zoom(factor: number) {
    this.view.radius = Math.min(5000, Math.max(2, this.view.radius * factor))
    this.updateCamera()
  }

  private pan(dx: number, dy: number) {
    const h = this.renderer.domElement.clientHeight || 1
    const scale = (2 * this.view.radius * Math.tan((this.camera.fov * Math.PI) / 360)) / h
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0)
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1)
    this.view.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale)
    this.updateCamera()
  }

  private setupControls(el: HTMLElement) {
    const { signal } = this.abort
    const pointers = new Map<number, { x: number; y: number }>()
    let mode: "rotate" | "pan" | "pinch" | null = null
    let last = { x: 0, y: 0, dist: 0 }

    const pinch = () => {
      const [a, b] = [...pointers.values()]
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) }
    }

    el.addEventListener("contextmenu", (e) => e.preventDefault(), { signal })
    el.addEventListener("dblclick", () => this.resetView(), { signal })
    el.addEventListener(
      "pointerdown",
      (e) => {
        el.setPointerCapture(e.pointerId)
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pointers.size === 2) {
          mode = "pinch"
          last = pinch()
        } else {
          mode = e.button !== 0 || e.shiftKey ? "pan" : "rotate"
          last = { x: e.clientX, y: e.clientY, dist: 0 }
        }
      },
      { signal },
    )
    el.addEventListener(
      "pointermove",
      (e) => {
        if (!pointers.has(e.pointerId)) return
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (mode === "pinch" && pointers.size >= 2) {
          const now = pinch()
          if (last.dist > 0 && now.dist > 0) this.zoom(last.dist / now.dist)
          this.pan(now.x - last.x, now.y - last.y)
          last = now
          return
        }
        const dx = e.clientX - last.x
        const dy = e.clientY - last.y
        last = { x: e.clientX, y: e.clientY, dist: 0 }
        if (mode === "rotate") {
          this.view.theta -= dx * 0.008
          this.view.phi = Math.min(Math.PI - 0.01, Math.max(0.01, this.view.phi - dy * 0.008))
          this.updateCamera()
        } else if (mode === "pan") {
          this.pan(dx, dy)
        }
      },
      { signal },
    )
    const release = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      const [rest] = pointers.values()
      mode = rest ? "rotate" : null
      if (rest) last = { ...rest, dist: 0 }
    }
    el.addEventListener("pointerup", release, { signal })
    el.addEventListener("pointercancel", release, { signal })
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault()
        this.zoom(1.0015 ** e.deltaY)
      },
      { passive: false, signal },
    )
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    // Draw right away: resizing clears the canvas and would flicker until the next frame.
    this.renderer.render(this.scene, this.camera)
  }

  private requestRender() {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.renderer.render(this.scene, this.camera)
    })
  }
}
