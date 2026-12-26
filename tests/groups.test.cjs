'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const G = require('../src/groups.js')

function example() {
  const q = [0, Math.SQRT1_2, 0, Math.SQRT1_2]
  const root = {id:10, kind:'furniture', model:123, name:'长案', pos:[20,1,10], quat:q,
    scale:[2,2,2], local:[20,1,10], socketChain:[], depth:0, picked:true}
  const child = {...root,id:12,model:456,name:'花盆',parentId:11,parentFurnitureId:10,
    picked:false,depth:1,local:[0,1,0],scale:[1,1,1],pos:[20,2,8],
    socketChain:[{type:3,index:null,posM:[2,0,0],quat:[0,0,0,1],scale:1},
      {type:5,index:2,posM:[0,0,0],quat:[0,0,0,1],scale:[1,1,1]}]}
  return {id:'note1',name:'花案',purpose:'摆花',passability:'待验证',techniques:['借形','承托'],
    source:{name:'示例.blueprintx16',token:'a'.repeat(32)},originId:10,entries:[root,child],updatedAt:'2026-12-16T01:23:45Z'}
}

test('原点朝向包含90度转角，坐标不因基座倍率折半，保留多层挂接',()=>{
  const row = example()
  row.entries[1].relative = {posM:[999,999,999]}
  const [g] = G.validate([row])
  const [a,b] = g.entries
  assert.deepEqual(a.relative,{posM:[0,0,0],quat:[0,0,0,1],scale:[2,2,2]})
  assert.ok(Math.hypot(b.relative.posM[0]-2,b.relative.posM[1]-1,b.relative.posM[2])<1e-8)
  assert.deepEqual(b.relative.quat,[0,0,0,1])
  assert.equal(b.socketChain[0].index,null)
  assert.deepEqual(b.local,[0,1,0])
  assert.equal(b.parentId,11)
  assert.equal(b.parentFurnitureId,10)
  assert.deepEqual(row.entries[1].relative,{posM:[999,999,999]})
  assert.deepEqual(G.validate(JSON.parse(JSON.stringify([g]))),[g])
})

test('重复导入不覆盖，编号相同内容不同保留两个版本，非法批次不部分写入',()=>{
  const a=example(), b={...a,notes:'复核高度'}
  assert.equal(G.merge([a,a]),1)
  assert.equal(G.merge([a,b]),1)
  assert.equal(G.merge([a,b]),0)
  assert.equal(G.records().length,2)
  assert.notEqual(G.records()[0].id,G.records()[1].id)
  const invalid=example()
  invalid.entries[1].socketChain[1].posM=[NaN,0,0]
  assert.throws(()=>G.merge([{...a,name:'不应新增'},invalid]),/坐标/)
  assert.equal(G.records().length,2)
  const copy=G.records()
  copy[0].entries[0].pos[0]=453
  assert.equal(G.records()[0].entries[0].pos[0],20)
})

test('非法成员、原点、层级、数值及来源被拒绝',()=>{
  for (const fail of [
    r=>{r.originId=42},r=>{r.entries[0].id=12},r=>{r.entries[0].quat=[0,0,0,0]},
    r=>{r.entries[1].scale=[-1,1,1]},r=>{r.entries[0].parentFurnitureId=12},
    r=>{r.source.token='bad'},r=>{r.entries[1].socketChain[0].type=-1},
    r=>{r.entries[0].name=42},r=>{r.name='  '},r=>{r.techniques=['无效']}
  ]) {
    const r=example()
    fail(r)
    assert.throws(()=>G.validate([r]))
  }
})

