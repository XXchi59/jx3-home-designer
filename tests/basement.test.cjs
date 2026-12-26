'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const {catalogue}=require('../scripts/data.cjs'),B=require('../lib/basement.js'),S=require('../lib/scene.js')
const specs=require('../models/basement.json'),lib=catalogue()
const base=path.resolve(__dirname,'../datasets/家园设计器/数据存档/2026-12-16/项目底稿')
const load=name=>S.read(fs.readFileSync(path.join(base,name)),name,lib)
const empty=load('空的私宅.blueprintx16')
const maskFor=(mask,i)=>i===5?mask&96:mask&(1<<i)
test('六款地下室按每个开口方向核对形态、实墙与挂面',()=>{
  for(const model of Object.values(specs)){
    const used=new Set()
    for(let mask=0;mask<96;mask++)for(let turn=0;turn<4;turn++){
      const a=B.surfaces(model,mask,turn)
      used.add(a.letter)
      for(let i=0;i<6;i++){
        assert.equal(!!(a.solid&(1<<i)),!maskFor(mask,i))
        assert.equal(a.slots[i]!==null,!maskFor(mask,i))
      }
      assert.equal(new Set(a.slots.filter(v=>v!==null)).size,a.slots.filter(v=>v!==null).length)
    }
    assert.equal(used.size,24)
  }
})
test('原始混合规格样件七格均与 4 米和 8 米结构相符',()=>{
  const state=B.open(load('11.blueprintx16'))
  assert.deepEqual(state.problems,[])
  assert.equal(state.map.size,7)
  assert.equal(new Set([...state.map.values()].map(c=>c.id)).size,6)
  assert.equal(state.isolated.size,0)
})
test('六种规格连排挖掘、入口迁移、上下连通、回填和二次读写',()=>{
  for(const id of Object.keys(specs).map(Number)){
    const w=B.sizeOf(id),initial=B.open(empty)
    const [gx,gz]=B.gridFor(initial,w)
    const p=[gx.min,gz.min],q=[gx.min+w,gz.min]
    const edit=(state,mode,points,y=0,entry=false)=>B.modify(state,{mode,points,y,entry,id})
    assert.throws(()=>edit(initial,'dig',[p],-w),/无法连到/)
    assert.throws(()=>edit(initial,'dig',[[p[0]+.5,p[1]]],0,true),/未对齐/)
    assert.throws(()=>edit(initial,'dig',[[gx.max+w,gz.min]],0,true),/地块/)
    const a=edit(initial,'dig',[p,q],0,true)
    assert.equal(initial.map.size,0)
    const b=edit(a,'dig',[q],-w)
    assert.throws(()=>edit(b,'fill',[q]),/无法连到/)
    assert.throws(()=>edit(b,'seal',[p]),/无法连到/)
    const c=edit(edit(b,'shaft',[q]),'seal',[p])
    const result=B.commit(empty,c,lib)
    assert.equal(result.changed,3)
    const reloaded=S.read(result.scene.bytes,'施工副本',lib)
    const again=B.open(reloaded)
    assert.equal(again.map.size,3)
    assert.equal(again.isolated.size,0)
    assert.equal(again.map.get(B.key(q[0],0,q[1])).mask,64+8+16)
    const d=edit(again,'fill',[q],-w)
    const e=B.open(B.commit(reloaded,d,lib).scene)
    assert.equal(e.map.size,2)
    assert.equal(e.map.get(B.key(q[0],0,q[1])).mask,64+8)
  }
})
test('拒绝跨规格相交、回填承载家具的挂面和修改相邻挂面',()=>{
  const a=B.modify(B.open(empty),{id:84,mode:'dig',points:[[-104,-106]],entry:true,y:0})
  const state=B.open(B.commit(empty,a,lib).scene)
  assert.throws(()=>B.modify(state,{id:114,mode:'dig',points:[[-102,-104]],entry:true,y:0}),/相交/)
  const c=[...state.map.values()][0]
  c.node.children[0].children.push({id:100000})
  assert.throws(()=>B.modify(state,{id:84,mode:'fill',points:[[-104,-106]],y:0}),/家具/)
  assert.throws(()=>B.modify(state,{id:84,mode:'dig',points:[[-100,-106]],y:0}),/挂面/)
})
