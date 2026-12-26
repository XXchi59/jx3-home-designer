'use strict'
// 从已有带姿态的挂点记录恢复主家具的局部坐标。只读，派生数据不改模板与外框。
const {createHash} = require('node:crypto')
const codec = require('./codec.js')
const {rotate} = require('./scene.js')

const unit = [0,0,0,1]
const sorted = values => [...new Set(values)].sort((a,b)=>a-b)
const distance = (p,q) => Math.hypot(...p.map((v,i)=>v-q[i]))
const check = (ok,why) => { if (!ok) throw Error(why) }
const list = a => Array.isArray(a) ? a : []

function normalize(q) {
  const length = Math.hypot(...q)
  check(Number.isFinite(length) && Math.abs(length-1)<0.001, '旋转四元数异常')
  const sign = q.reduce((v,x)=>Math.abs(v)>Math.abs(x)?v:x,0)<0 ? -1 : 1
  return q.map(v=>v*sign/length || 0)
}
function mul([x,y,z,w],[a,b,c,d]) {
  return normalize([w*a+x*d+y*c-z*b, w*b+y*d+z*a-x*c, w*c+z*d+x*b-y*a, w*d-x*a-y*b-z*c])
}
function degrees(a,b) {
  const chord = Math.min(distance(a,b),distance(a,b.map(v=>-v)))
  return 4*Math.asin(Math.min(1,chord/2))*180/Math.PI
}
function uniform(values) {
  check((values?.length===1 || values?.length===3) &&
    values.every(v=>Number.isFinite(v) && v>0 && v===values[0]), '主件非等比或倍率不明，不能换算')
  return values[0]
}
function template(model,t,xyz) {
  check(t?.model===model && typeof t.base64==='string','缺少对应型号的完整模板')
  const bytes = Buffer.from(t.base64,'base64')
  check(bytes.length===t.byteLength && createHash('sha256').update(bytes).digest('hex')===t.sha256,
    '模板长度或 SHA-256 不符')
  // 将模板作为独立局部节点树解析，禁止用挂点编号猜测字节位置。
  const payload = Buffer.concat([Buffer.from([0,7,0,0,0]),bytes])
  const {root} = codec.parse(Buffer.concat([payload,codec.checksum(payload)]),xyz)
  check(root.representation===model && root.type===t.type && root.p1===0,'模板主件型号或类型不符')
  return root
}
function reconstruct(root, row) {
  const scale = uniform(row.parentScale)
  check(typeof row.path==='string' && /^(0|[1-9]\d*)(\.(0|[1-9]\d*))*$/.test(row.path),'挂点路径无效')
  const indices = row.path.split('.').map(Number)
  const chain = []
  let node = root
  for (const i of indices) {
    check(node?.children?.[i], '模板中不存在相应路径')
    node = node.children[i]
    chain.push(node)
  }
  chain.pop()
  check([5,6,7].includes(node.type) && node.type===row.type && node.index===row.index &&
    !node.children.length && !node.transform.length, '模板空挂点类型、索引或状态不符')
  if (chain.length) {
    check(Math.abs(uniform(root.transform.slice(0,root.scaleCount))-scale)<1e-6,
      '内建链的模板倍率与实挂倍率不同，不推测中间位移')
  }
  check(typeof row.headerBase64==='string','缺少实挂头')
  const head = Buffer.from(row.headerBase64,'base64')
  check(head.length===37 && head[0]===node.type && head.readUInt16LE(1)===node.index &&
    head.readUInt16LE(3)>0,'没有完整的已占用挂点头')
  const raw = Array.from({length:8},(_,i)=>head.readFloatLE(5+i*4))
  check(raw[0]>0 && row.rawTransform?.length===8 &&
    raw.every((v,i)=>Number.isFinite(v) && v===row.rawTransform[i]),'挂点原始变换缺失或与实挂头不符')
  let position = [0,0,0], quat = unit
  function append(a) {
    // 单位厘米。原始挂点及子件偏移已经含父级缩放，不能逐级重复乘倍率。
    const p = rotate(a.slice(-3),quat)
    position = position.map((v,i)=>v+p[i])
    quat = mul(quat,normalize(a.slice(-7,-3)))
  }
  for (const part of chain) {
    check(part.p1===1 && part.scaleCount===1, '中间节点不属于可核实的内建件或分组')
    append(part.transform)
  }
  append(raw)
  return {posM:position.map(v=>v/(scale*100)),quat}
}

function summarize(model,items,root,problem) {
  const {path,type,index} = items[0], issues = new Set()
  const evidence = items.map(r=>{
    const entry = {
      parentScale:list(r.parentScale).slice(),
      observations:Number.isSafeInteger(r.observations) && r.observations>0 ? r.observations : 0,
      childModels:sorted(list(r.childModels).filter(Number.isSafeInteger)),
      sources:[...new Set(list(r.sources).filter(s=>typeof s==='string'))].sort()
    }
    try {
      check(!problem,problem)
      const value = reconstruct(root,r)
      check(entry.sources.length && entry.observations && entry.childModels.length,'缺少实挂来源或挂件证据')
      return {...entry,...value}
    } catch (err) {
      issues.add(err.message)
      return {...entry,posM:null,quat:null,issue:err.message}
    }
  })
  const good = evidence.filter(e=>e.posM)
  let maxDeviationM = null, maxAngleDeg = null
  for (let i=1;i<good.length;i++) for (let j=0;j<i;j++) {
    maxDeviationM = Math.max(maxDeviationM || 0,distance(good[i].posM,good[j].posM))
    maxAngleDeg = Math.max(maxAngleDeg || 0,degrees(good[i].quat,good[j].quat))
  }
  if (maxDeviationM>0.001 || maxAngleDeg>0.1) issues.add('同路径换算结果偏差超过 1 毫米或 0.1 度')
  const verified = issues.size===0 && good.length>0
  // 多倍率时采用最接近 1 倍的一份真实样本，避免平均出从未出现过的空间姿态。
  const best = verified ? good.sort((a,b)=>Math.abs(a.parentScale[0]-1)-Math.abs(b.parentScale[0]-1))[0] : null
  return {model,path,type,index,status:verified?'verified':'review',verified,
    posM:best?.posM.slice()??null,quat:best?.quat.slice()??null,up:best?rotate([0,1,0],best.quat):null,
    observations:evidence.reduce((n,e)=>n+e.observations,0),
    scales:sorted(good.map(e=>e.parentScale[0])),
    sources:[...new Set(evidence.flatMap(e=>e.sources))].sort(),
    childModels:sorted(evidence.flatMap(e=>e.childModels)),
    maxDeviationM,maxAngleDeg,issues:[...issues],evidence}
}
function make(db) {
  const xyz = new Set(Object.values(db.byModel||{}).filter(m=>m.scale?.mode==='xyz').map(m=>m.model))
  const result = {}
  for (const [id,observed] of Object.entries(db.occupiedSockets||{})) {
    const model = Number(id)
    const groups = new Map()
    for (const r of list(observed)) {
      if (!r) continue
      const key = JSON.stringify([r.path,r.type,r.index])
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(r)
    }
    if (!groups.size) continue
    let root, problem
    try { root = template(model,db.templates?.[model],xyz) }
    catch (err) { problem = err.message }
    result[model] = Array.from(groups.values(),group=>summarize(model,group,root,problem))
  }
  return result
}
module.exports = {make}
