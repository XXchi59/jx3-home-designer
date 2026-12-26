/* 在独立字节副本中改动已解析的 v7 变换。位置和旋转沿用 JXScene 的绝对坐标约定。 */
;(function(scope, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./codec.js'), require('./scene.js'))
  else scope.JXEdit = factory(scope.JXCodec, scope.JXScene)
})(globalThis, function(codec, S) {
  'use strict'
  const zero = [0,0,0], identity = [0,0,0,1]
  const abs = Math.abs, f32 = Math.fround
  const inverse = ([x,y,z,w]) => [-x,-y,-z,w]
  const near = (a,b,eps) => a.every((v,i) => abs(v-b[i]) <= eps)
  const sameQ = (a,b,eps) => near(a,b,eps) || near(a,b.map(v => -v),eps)
  const validRange = r => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[1] >= r[0]
  function check(ok, message) { if (!ok) throw Error(message) }
  function normalize(q) {
    const norm = Math.hypot(...q)
    check(Number.isFinite(norm) && norm > 0,'旋转四元数不能全为零或超出范围。')
    return q.map(v => v / norm)
  }
  function mul([x,y,z,w],[a,b,c,d]) {
    return normalize([w*a+x*d+y*c-z*b, w*b+y*d+z*a-x*c, w*c+z*d+x*b-y*a, w*d-x*a-y*b-z*c])
  }
  function vector(v,n,label) {
    check((Array.isArray(v) || ArrayBuffer.isView(v)) && v.length === n &&
      Array.from(v).every(Number.isFinite), label + '应为 ' + n + ' 个有限数值。')
    return Array.from(v)
  }
  function requests(scene, changes) {
    check(Array.isArray(changes),'请提供待编辑的实例列表。')
    const targets = new Map()
    for (const change of changes) {
      const id = change?.id, row = scene.byId.get(id)
      check(row && Number.isInteger(id),'找不到对应的蓝图实例号 ' + id + '。')
      check(!targets.has(id),'同一批次中实例号 ' + id + ' 重复，请先合并操作。')
      check(row.kind === 'furniture', '实例 ' + id + ' 仅可查看。地下室、水池、内建件、分组和内建灯光不能独立编辑。')
      check(Object.keys(change).every(k=>['id','position','quat','scale'].includes(k)),
        '仅支持变更位置、旋转和外层倍率。')
      const edit = {id}
      if (change.position !== undefined) edit.position = vector(change.position,3,'坐标')
      if (change.quat !== undefined) edit.quat = normalize(vector(change.quat,4,'旋转四元数'))
      if (change.scale !== undefined) {
        edit.scale = vector(change.scale,3,'外层倍率')
        check(edit.scale.every(v=>v>0 && f32(v)>0 && Number.isFinite(f32(v))),'缩放倍率必须为正且可写入蓝图。')
      }
      targets.set(id, edit)
    }
    return targets
  }
  function applyScale(raw, count, scale, rule, id) {
    const msg = '实例 ' + id + ' '
    if (count === 1) check(scale.every(v=>f32(v) === f32(scale[0])),msg + '仅可等比缩放。')
    else check(count === 3,msg + '不支持当前倍率格式。')
    const values = scale.slice(0,count).map(f32)
    if (values.every((v,i) => v === raw[i])) return
    check(rule?.mode === (count === 1 ? 'uniform' : 'xyz'),msg + '没有可用的缩放规则，请保留原倍率。')
    values.forEach((v,i)=>{
      const span = count === 1 ? rule.range : rule.axesXYZ?.[i]
      check(validRange(span), msg + '缩放范围未知，无法调整。')
      check(v >= f32(span[0]) && v <= f32(span[1]),
        msg + (count === 3 ? 'XYZ'[i] + ' 轴' : '') + '倍率超出范围，应为 ' + span[0] + ' 至 ' + span[1] + '。')
      raw[i] = v
    })
  }

  // 先处理父级，然后用写入浮点数的实际结果反算子级绝对姿态。
  // 与 scene.read 一致，挂点位移不再乘父级倍率。
  function transform(n, parentPos, parentQ, spec, info) {
    const raw = n.transform.slice(), offset = n.scaleCount
    const world = () => ({
      pos: S.rotate(raw.slice(-3).map(v => v/100),parentQ).map((v,i)=>v+parentPos[i]),
      quat: mul(parentQ,raw.slice(-7,-3))
    })
    const initial = world()
    if (spec.scale) applyScale(raw,offset,spec.scale,info?.[8],spec.id)
    if (spec.position && !near(spec.position,initial.pos,1e-10)) {
      const delta = spec.position.map((v,i)=>v-parentPos[i])
      const local = S.rotate(delta,inverse(parentQ))
      local.forEach((v,i)=>{
        if (abs(raw[offset+4+i] - v*100) > 1e-8) raw[offset+4+i] = f32(v*100)
      })
    }
    if (spec.quat && !sameQ(spec.quat,initial.quat,1e-10)) {
      const q = mul(inverse(parentQ),spec.quat)
      q.forEach((v,i)=>{ raw[offset+i] = f32(v) })
    }
    check(raw.every(Number.isFinite),'实例 ' + spec.id + ' 变换超出蓝图数值范围。')
    return {raw,...world()}
  }

  function checkPosition(tree, before, after, info, notes) {
    if (!tree.global || near(before.pos,after.pos,1e-7)) return
    const msg = '实例 ' + after.id + '（' + after.name + '）'
    for (const [axis,index] of [[0,0],[2,1]]) {
      const limit = tree.dimensions[index]/2
      if (abs(after.pos[axis]) > limit + 1e-5) {
        // 有些游戏原件的锚点略超出名义边线，仅容许保持原值或向内收回。
        check(abs(after.pos[axis]) <= abs(before.pos[axis]) + 1e-5 &&
          Math.sign(before.pos[axis]) === Math.sign(after.pos[axis]),
          msg + '参考点超出宅地边界，' + 'XYZ'[axis] + ' 轴范围为 ±' + limit + ' 米。')
        notes.add('部分原有参考点仍在名义地界之外，请在游戏内检查。')
      }
    }
    const range = info?.[7]
    if (after.parentId === null && abs(after.pos[1]-before.pos[1]) > 1e-6) {
      if (validRange(range)) {
        check(after.pos[1] >= range[0]-1e-5 && after.pos[1] <= range[1]+1e-5,
          msg + '超出图鉴摆放高度范围，应为 ' + range[0] + ' 至 ' + range[1] + ' 米。')
      } else notes.add('部分家具缺少图鉴高度限制，需要在游戏内确认。')
    }
    const box = tree.bounds
    if (after.pos.some((v,i)=>v*100 < box[i]-0.001 || v*100 > box[i+3]+0.001)) {
      notes.add('有参考点超出原文件记录的包围范围。已保留原整宅头，请在游戏中复核显示和回导结果。')
    }
  }

  function edit(scene,changes,lib) {
    check(scene?.tree && scene?.byId && lib?.models, '请先读入蓝图和家具资料。')
    const targets = requests(scene,changes)
    const tree = scene.tree, notes = new Set(), changed = new Set()
    // 编解码器会重建整棵树并校验实例号和数量。拒绝使用与原字节不一致的树。
    const bytes = codec.serialize(tree)
    check(S.eq(bytes,scene.bytes),'原始蓝图与解析记录不一致，请重新打开原件。')
    const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    function visit(n, pos, quat, affected) {
      const row = scene.byId.get(n.id), spec = targets.get(n.id)
      if (spec) {
        const result = transform(n,pos,quat,spec,lib.models[row.model])
        pos = result.pos; quat = result.quat
        for (let i=0;i<n.transform.length;i++) {
          if (n.transform[i] === result.raw[i]) continue
          view.setFloat32(n.transformOffset + 4*i,result.raw[i],true)
          changed.add(n.id)
          affected = true
        }
      } else if (row && !affected) {
        pos = row.pos; quat = row.quat
      } else if (n.transform.length && !(tree.global && n === tree.root)) {
        pos = S.rotate(n.transform.slice(-3).map(v=>v/100),quat).map((v,i)=>v+pos[i])
        quat = mul(quat,n.transform.slice(-7,-3))
      }
      if (affected && n.construction) throw Error('此次移动会带动地下室或水池，已取消。')
      for (const child of n.children) visit(child,pos,quat,affected)
    }
    if (targets.size) visit(tree.root,zero,identity,false)
    if (changed.size) bytes.set(codec.checksum(bytes.subarray(0,-16)),bytes.length-16)
    // 沿用本次操作的场景标注，不把新文件指纹写回共享库。
    const token = S.fingerprint(bytes)
    const library = scene.tag ? {...lib,tags:{...lib.tags,[token]:scene.tag}} : lib
    const next = S.read(bytes,scene.name,library)
    check(next.rows.length === scene.rows.length && next.tree.nodeCount === tree.nodeCount &&
      next.tree.nextId === tree.nextId,'回读后的实例或节点总数不一致。')
    for (let i=0;i<scene.rows.length;i++) {
      const a = scene.rows[i], b = next.rows[i]
      check(a.id === b.id && a.type === b.type && a.model === b.model && a.parentId === b.parentId &&
        a.socket === b.socket && a.connections === b.connections,'复验失败，实例或挂接结构发生变化。')
      if (b.kind !== 'furniture') continue
      const t = targets.get(b.id)
      if (t) {
        check((!t.position || near(t.position,b.pos,0.0001)) && (!t.quat || sameQ(t.quat,b.quat,1e-6)) &&
          (!t.scale || near(t.scale.map(f32),b.scale,0)),'实例 ' + b.id + ' 写入精度不足，未采用本次编辑。')
      }
      if (!changed.has(a.id) && near(a.pos,b.pos,1e-8) && sameQ(a.quat,b.quat,1e-8)) continue
      checkPosition(tree,a,b,lib.models[b.model],notes)
      if (b.parentId !== null) notes.add('挂件保持原挂接层级，按父级和挂点换算。高度、挂接范围与缩放联动需在游戏中复核。')
    }
    if (changed.size) {
      if (!tree.global) notes.add('局部蓝图没有整宅地界和地面高度，放入目标宅地后请再检查。')
      notes.add('已复验文件层级和变换。真实外框、碰撞、朝向限制和导入效果仍需游戏内确认。')
    }
    return {bytes,scene:next,changed:[...targets.keys()].filter(id=>changed.has(id)),warnings:[...notes]}
  }
  return Object.freeze({edit})
})
