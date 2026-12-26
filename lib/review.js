/* 仅筛查两件家具的局部参考外框。常见拼接和开口均可能使外框重叠，不能据此判断碰撞。 */
;(function(scope) {
  'use strict'
  const epsilon = 0.001 // 米。相切或在某条分离轴上重叠不超过 1 毫米均略过。
  const valid = (v,n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite)
  const dot = (a,b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
  const cross = ([x,y,z],[a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a]
  function box(row, geometry,preview) {
    if (!row || row.kind !== 'furniture' || row.category === 'base' ||
        /基座|特效|瀑布|笔刷/.test(row.group) || /^光源[·・]/.test(row.name)) return null
    const g = geometry?.[row.model]
    const offsetM=preview&&g?.modelData?g.localCenter:g?.offset
    if (!g || g.skipModel || g.conflict || g.level === 'unknown' || g.level === 'partial' ||
        !valid(g.size,3) || !valid(offsetM,3) || !valid(row.scale,3) ||
        !valid(row.pos,3) || !valid(row.quat,4)) return null
    const norm = Math.hypot(...row.quat)
    if (!norm || !Number.isFinite(norm) || !g.size.every(v=>v>0) || !row.scale.every(v=>v>0)) return null
    const [x,y,z,w] = row.quat.map(v=>v/norm)
    const axes = [
      [1-2*(y*y+z*z), 2*(x*y+w*z), 2*(x*z-w*y)],
      [2*(x*y-w*z), 1-2*(x*x+z*z), 2*(y*z+w*x)],
      [2*(x*z+w*y), 2*(y*z-w*x), 1-2*(x*x+y*y)]
    ]
    const half = g.size.map((v,i)=>v*row.scale[i]/2)
    const center = row.pos.slice()
    for (let i=0;i<3;i++) {
      const offset = offsetM[i]*row.scale[i]
      for (let j=0;j<3;j++) center[j] += offset*axes[i][j]
    }
    if (!valid(center,3) || !valid(half,3)) return null
    return {axes,half,center,radius:Math.hypot(...half)}
  }
  function extent(box,axis) {
    return Math.abs(dot(box.axes[0],axis))*box.half[0] +
      Math.abs(dot(box.axes[1],axis))*box.half[1] +
      Math.abs(dot(box.axes[2],axis))*box.half[2]
  }
  function overlap(a,b) {
    const delta = b.center.map((v,i)=>v-a.center[i])
    if (dot(delta,delta) > (a.radius+b.radius)**2) return false
    // OBB 分离轴定理。先比较六个面法线，再查九组异面棱的叉积。
    // 叉积无需归一化，按轴长度同步缩放误差阈值。
    function separates(axis,length=1) {
      const penetration = extent(a,axis) + extent(b,axis) - Math.abs(dot(delta,axis))
      return penetration <= (epsilon + 1e-10)*length
    }
    for (const axis of a.axes) if (separates(axis)) return false
    for (const axis of b.axes) if (separates(axis)) return false
    for (const u of a.axes) for (const v of b.axes) {
      const axis = cross(u,v), length = Math.hypot(...axis)
      if (length > 1e-9 && separates(axis,length)) return false
    }
    return true
  }
  function nearby(scene,id,geometry,preview=false) {
    const rows = scene.rows
    const byId = scene.byId || new Map(rows.map(r=>[r.id,r]))
    const selected = byId.get(id), target = box(selected,geometry,preview)
    const result = {hits:[],tested:0,skipped:rows.length - (selected ? 1 : 0)}
    if (!target) return result
    const ancestors = new Set()
    for (let r=selected; r && !ancestors.has(r.id); r=byId.get(r.parentId)) ancestors.add(r.id)
    function childOfSelected(row) {
      let parent = row.parentId
      for (let i=0;parent != null && i<rows.length;i++) {
        if (parent === id) return true
        parent = byId.get(parent)?.parentId
      }
      return false
    }
    for (const row of rows) {
      if (ancestors.has(row.id)) continue
      const candidate = box(row,geometry,preview)
      if (!candidate || childOfSelected(row)) continue
      result.tested++
      result.skipped--
      if (overlap(target,candidate)) result.hits.push(row.id)
    }
    return result
  }
  const api = Object.freeze({nearby,box,overlap})
  if (typeof module === 'object' && module.exports) module.exports = api
  else scope.JXReview = api
})(globalThis)
