'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const D=require('../lib/design.js'),R=require('../lib/review.js'),P=require('../lib/preview.js')
const I=[0,0,0,1],q=[0,Math.SQRT1_2,0,Math.SQRT1_2]
const sample={kind:'furniture',model:1,group:'模块-门',category:'furniture',id:1,name:'门',pos:[0,0,0],quat:I,scale:[1,1,1]}
const square=[100,100,Buffer.from(new Int16Array([4,0,0,100,0,100,100,0,100]).buffer).toString('base64')]
const m={confirmed:true,method:'主网格顶点',center:[.25,1,-.5],size:[2,2,1],mesh:{views:{XY:square,ZY:square,XZ:square}}}
const near=(v,w)=>v.forEach((x,i)=>assert(Math.abs(x-w[i])<.000001,[v,w].join(' / ')))
test('分轴倍率先于旋转，非中心原点、占地和地界采用同一坐标',()=>{
  const g=D.combine({},{1:m})[1]
  const row={...sample,pos:[1,2,3],quat:q,scale:[2,3,4]}
  const b=D.limits(row,g,[4,8])
  near(b.center,[-1,5,2.5]);near(b.span,[4,6,4]);near(b.excess,[1,.5])
  near(P.proxy(row,g).offset,[.5,3,-2])
  near(R.box(row,{1:g},true).center,b.center)
  assert.equal(R.box(row,{1:g}),null)
  assert.deepEqual(g.offset,[null,null,null])
})
test('三视图正负方向、任意水平旋转轮廓以及倾斜外框',()=>{
  const g=D.combine({},{1:m})[1]
  near(D.project(sample,g,'xy').paths[0][0],[-.75,-2])
  near(D.project(sample,g,'zy').paths[0][0],[-1,-2])
  near(D.project(sample,g,'xz').paths[0][0],[-.75,-1])
  const rot={...sample,quat:[0,Math.sin(.27),0,Math.cos(.27)]}
  assert(D.project(rot,g,'xz').outline)
  assert(!D.project(rot,g,'xy').outline)
  near(D.project({...sample,quat:q},g,'xy').span,[1,2])
  for(const plane of ['xy','zy','xz']){
    const b=D.project({...sample,quat:[1,2,4,6]},g,plane)
    assert(!b.outline)
    for(const j of [0,1])near([Math.max(...b.paths[0].map(a=>a[j]))],[b.center[j]+b.span[j]/2])
  }
})
test('保留零厚度，隔离图鉴候选、特效辅助框和笔刷，未改原库',()=>{
  const prior={1:{size:[3,2,1],offset:[0,1,0]}}
  const copy=structuredClone(prior)
  const data={1:{...m,size:[2,2,0]},2:{...m,confirmed:false},3:{...m,brush:{}},4:{...m,method:'特效或灯光辅助框'}}
  const g=D.combine(prior,data)
  assert.deepEqual(P.proxy(sample,g[1]).size,[2,2,0])
  assert.equal(R.box(sample,g,true),null)
  for(const i of [2,3,4])assert.equal(P.proxy(sample,g[i]).shape,'point')
  assert.deepEqual(prior,copy)
})
test('相交初筛排除挂接，并区分已知偏移与预排原点',()=>{
  const g=D.combine({},{1:m})
  const rows=[sample,{...sample,id:2,pos:[.8,0,0]},{...sample,id:3,parentId:1},{...sample,id:4,pos:[2,0,0]}]
  assert.equal(R.nearby({rows},1,g).tested,0)
  assert.deepEqual(R.nearby({rows},1,g,true).hits,[2])
})
