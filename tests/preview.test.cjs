'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const {resolveAll,proxy,traces} = require('../lib/preview.js')

const row = {model:42,kind:'furniture',category:'furniture',name:'框',group:'模块-门',scale:[2,2,2]}
const geo = {model:42,level:'estimate',size:[2,4,1],offset:[0.25,null,-0.5],source:'估算',conflict:false}
function contour(projection,kind='solid') {
  return {model:42,origin:[100,200],projection,scale:0.5,referenceM:1,referencePx:100,
    contours:[{kind,label:'轮廓',points:[[150,175],[150,225],[50,225],[50,175]]}]}
}

test('无资料时返回点标记与空路径，缺失的尺寸不填零或改回原始库',()=>{
  assert.deepEqual(resolveAll({},[]),{})
  assert.deepEqual(traces(row,[]),{paths:[],omitted:0})
  assert.deepEqual(proxy(row,null),{shape:'point',size:null,offset:[0,0,0],fallback:false})
  const missing = {...geo,size:[2,null,1]}
  assert.equal(proxy(row,missing).shape,'point')
  assert.deepEqual(missing.size,[2,null,1])
})

test('按模型和方向合并截图记录、取中位数，保留未知偏心和缺失轴',()=>{
  const geometry={42:geo}
  const input=[{model:42,axis:'X',sizeM:2.1,scale:3},{model:42,axis:'X',sizeM:1.9},
    {model:42,axis:'Y',unitLengthM:4.25},{model:53,axis:'Z',sizeM:3}]
  const before=structuredClone({geometry,input})
  const out=resolveAll(geometry,input)
  assert.deepEqual(out[42].size,[2,4.25,1])
  assert.deepEqual(out[42].offset,[0.25,null,-0.5])
  assert.deepEqual(out[53].size,[null,null,3])
  assert.deepEqual(out[53].offset,[null,null,null])
  assert.deepEqual({geometry,input},before)
})

test('三维预览按本地轴乘倍率，缺失中心只在临时几何中采用半高；基座可仅显示平面',()=>{
  const m={...row,scale:[2,3,4]},before=structuredClone({m,geo})
  assert.deepEqual(proxy(m,geo),{shape:'gate',size:[4,12,4],offset:[0.5,6,-2],fallback:true})
  assert.deepEqual(proxy(m,{...geo,offset:[0,0,0]}),
    {shape:'gate',size:[4,12,4],offset:[0,0,0],fallback:false})
  const plane={...geo,size:[2,null,4],offset:[null,null,null]}
  assert.equal(proxy({...m,category:'base'},plane).shape,'plane')
  assert.deepEqual(plane.size,[2,null,4])
  assert.deepEqual(plane.offset,[null,null,null])
  for(const changed of [{kind:'light'},{kind:'part'},{group:'景观-特效'},{scale:[0,2,1]}])
    assert.equal(proxy({...m,...changed},geo).shape,'point')
  assert.deepEqual({m,geo},before)
})

test('锚点投影以原图像素标尺恢复 1 倍尺寸，再应用目标倍率。俯视向下为正 Z，正视与侧视向上为正 Y',()=>{
  const records=[contour('XZ'),contour('XY','void'),contour('ZY','join')]
  const original=structuredClone(records)
  const out=traces(row,records,{mode:'uniform'})
  assert.equal(out.omitted,0)
  assert.deepEqual(out.paths,[
    {kind:'solid',projection:'XZ',points:[[2,0,-1],[2,0,1],[-2,0,1],[-2,0,-1]]},
    {kind:'void',projection:'XY',points:[[2,1,0],[2,-1,0],[-2,-1,0],[-2,1,0]]},
    {kind:'join',projection:'ZY',points:[[0,1,2],[0,-1,2],[0,-1,-2],[0,1,-2]]}
  ])
  assert.deepEqual(records,original)
})

test('三轴缩放、缺失锚点或视角、无效标尺不会产生推测轮廓，其他模型不计遗漏',()=>{
  const front=contour('XY')
  const multiple={...front,contours:[...front.contours,...contour('XY','void').contours]}
  assert.deepEqual(traces({...row,scale:[1,2,3]},[multiple],{mode:'xyz'}),{paths:[],omitted:2})
  assert.deepEqual(traces(row,[{...multiple,origin:null},{...front,projection:null},
    {...front,referencePx:0},{...front,model:999},{model:42,contours:[]}],{mode:'uniform'}),
    {paths:[],omitted:4})
})
