'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {nearby} = require('../lib/review.js')

const unit = {size:[1,1,1],offset:[0,0,0],level:'spec',conflict:false}
function item(id,pos=[0,0,0],override={}) {
  return {id,model:1,kind:'furniture',category:'furniture',pos,quat:[0,0,0,1],
    scale:[1,1,1],parentId:null,group:'建筑-积木',...override}
}

test('相切、分离与毫米误差均略过，保留真正重叠的候选，统计互斥',()=>{
  const rows=[item(1),item(2,[1,0,0]),item(3,[0,1.01,0]),item(4,[0,0,0.999]),
    item(5,[0.998,0,0]),item(6,[0.9995,0.5,0]),item(7)]
  assert.deepEqual(nearby({rows},1,{1:unit}),{hits:[5,7],tested:6,skipped:0})
})
test('平行斜梁的轴对齐范围重叠，实际旋转外框彼此分离',()=>{
  const rod={...unit,size:[6,0.2,0.2]}
  const quat=[0,0,Math.sin(Math.PI/8),Math.cos(Math.PI/8)]
  const rows=[item(1,[0,0,0],{quat}),item(2,[0,0.3,0],{quat}),item(3,[0,0.2,0],{quat})]
  assert.deepEqual(nearby({rows},1,{1:rod}),{hits:[3],tested:2,skipped:0})
})
test('异面细杆需要额外叉积轴才能识别分离，六个面法线的投影均重叠',()=>{
  const rod={...unit,size:[6,0.32,0.4]}
  const rows=[item(1),item(2,[0.1,0.1,0.8],{quat:[0.2,0.4,0.3,0.7]})]
  for(const id of [1,2]) assert.deepEqual(nearby({rows},id,{1:rod}),{hits:[],tested:1,skipped:0})
})
test('中心偏移按三轴倍率缩放后再旋转，保留外框原始数据',()=>{
  const rows=[item(1,[0,0,0],{model:2,scale:[2,1,1],quat:[0,1,0,1]}),
    item(2,[0,0,-3.4]),item(3,[2,0,0]),item(4,[0,0,-3.5])]
  const scene={rows,byId:new Map(rows.map(r=>[r.id,r]))}
  const geometry={1:unit,2:{...unit,offset:[1,0,0]}}
  const original=structuredClone({scene,geometry})
  assert.deepEqual(nearby(scene,1,geometry),{hits:[2],tested:3,skipped:0})
  assert.deepEqual({scene,geometry},original)
})
test('略过所有祖先及下级、基座、内建件、特效、结构和不可靠数据，保留同级家具',()=>{
  const rows=[item(1),item(2,undefined,{parentId:1}),item(3,undefined,{parentId:2}),
    item(4,undefined,{parentId:3}),item(5,undefined,{parentId:4}),item(6,undefined,{parentId:2}),
    item(7,undefined,{category:'base'}),item(8,undefined,{kind:'part'}),item(9,undefined,{group:'景观-特效'}),
    item(10,undefined,{kind:'structure'}),item(11,undefined,{kind:'light'}),
    ...[2,3,4,5,6].map((model,i)=>item(i+12,undefined,{model}))]
  const geometry={1:unit,2:{...unit,offset:[null,0,0]},3:{...unit,conflict:true},
    4:{...unit,size:[1,null,3]},5:{...unit,level:'unknown'}}
  assert.deepEqual(nearby({rows},3,geometry),{hits:[6],tested:1,skipped:14})
  for(const id of [7,8,9,10,11,12,13,14,15,16])
    assert.deepEqual(nearby({rows},id,geometry),{hits:[],tested:0,skipped:15})
})
