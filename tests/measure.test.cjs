'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const vm = require('node:vm')
const fs = require('node:fs')
const {calculate, validate, restore, schema, key} = require('../src/measure.js')

const record = {
  model: 20913, name: '红绸幔带', measuredAt: '2026-12-16T08:00:00Z',
  image:{name:'红绸侧视.png',width:800,height:550},
  axis: 'Y', points: [[50,10],[50,110],[220,410],[220,10]],
  scale: 2, referenceM: 1.5
}

test('四点比例使用原图像素和对应轴倍率，反方向标线也平行', () => {
  const saved = validate(record)
  assert.equal(saved.referencePx, 100)
  assert.equal(saved.furniturePx, 400)
  assert.equal(saved.lengthM, 6)
  assert.equal(saved.sizeM, 3)
  assert.equal(saved.angleDeg, 0)
  const oblique = calculate([[0,0],[3,4],[1,1],[4,5]],1,0.5)
  assert.equal(oblique.sizeM,2)
  assert.equal(oblique.angleDeg,0)
  const orthogonal = calculate([[0,0],[5,0],[1,1],[1,6]],1,1)
  assert.equal(orthogonal.angleDeg,90)
})
test('导入仅信任原始输入，重新计算尺寸，忽略多余内容及图片数据', () => {
  const input = {...record, sizeM:1000, image:{...record.image, src:'data:image/png;base64,abc'}}
  const saved = restore(JSON.stringify({schema, records:[input]}))
  assert.deepEqual(saved,[validate(record)])
  assert.throws(() => restore(JSON.stringify({schema:'bad', records:[]})), /JSON/)
})
test('不接受损坏数据、重合的端点、图片外的点位和无效倍率', () => {
  for (const changes of [{model:0},{axis:'A'},{referenceM:0},{scale:-1},{scale:Infinity},
    {points:record.points.slice(0,3)},{points:[[5,5],[5,5],[0,2],[0,3]]},
    {points:[[0,2],[0,4],[1,2],[801,3]]},{image:{...record.image,width:0}}]) {
    assert.throws(() => validate({...record,...changes}))
  }
})
test('首次打开页面时恢复浏览器内记录，图鉴拿到独立数据，存储不可用仍然可用', () => {
  const js = fs.readFileSync(require.resolve('../src/measure.js'),'utf8')
  const context = vm.createContext({document:{}, localStorage:{
    getItem(key) { assert.equal(key,schema); return JSON.stringify({schema,records:[record]}) }
  }})
  vm.runInContext(js,context)
  const saved = context.JXMeasure.records()
  saved[0].points[0][0] = 999
  assert.equal(context.JXMeasure.records()[0].points[0][0], 50)
  assert.equal(context.JXMeasure.records()[0].sizeM,3)
  const unavailable = vm.createContext({document:{},localStorage:{getItem(){throw Error('禁用')}}})
  vm.runInContext(js,unavailable)
  assert.equal(unavailable.JXMeasure.records().length,0)
})

const annotated = {
  ...record, projection:'XY', origin:[400.1,530.5],
  contours:[
    {kind:'solid',label:'门框',points:[[100,500],[100,90],[600,90],[600,500],[500,500],[500,200],[350,120],[200,200],[200,500]]},
    {kind:'void',label:'门洞',points:[[200,500],[200,200],[350,120],[500,200],[500,500]]},
    {kind:'join',label:'内沿',points:[[100,500],[100,200],[130,200],[130,500]]},
  ]
}
test('保留三个视角的原图像素、凹形区域、开口、可拼接区与蓝图锚点，标注不改变尺寸', () => {
  for (const projection of ['XZ','XY','ZY']) {
    const saved = validate({...annotated,projection})
    assert.equal(saved.projection, projection)
    assert.equal(saved.sizeM, validate(record).sizeM)
    assert.deepEqual(saved.origin,annotated.origin)
    assert.deepEqual(saved.contours,annotated.contours)
    assert.notEqual(saved.contours[0].points[0],annotated.contours[0].points[0])
    const [copy] = restore(JSON.stringify({schema,records:[saved]}))
    assert.deepEqual(copy,saved)
    assert.equal(key(copy),key(saved))
  }
})
test('旧版四点记录与带标注的新版记录按几何数据去重', () => {
  const basic = validate(record)
  assert.equal(key(basic),key(record))
  assert.equal(basic.origin,null)
  assert.equal(basic.projection,null)
  assert.deepEqual(basic.contours,[])
  const saved = validate(annotated)
  for (const changes of [{projection:'XZ'}, {origin:null}, {contours:[]},
    {contours:[{...annotated.contours[0],label:'外缘'}]}]) {
    assert.notEqual(key(saved),key(validate({...annotated,...changes})))
  }
  const [first,...rest] = annotated.contours
  const repeated = {...first,points:[...first.points,first.points[0]]}
  assert.equal(key(saved),key(validate({...annotated,contours:[repeated,...rest]})))
})
test('拒绝缺失投影视角、越界锚点、无面积和无效轮廓', () => {
  for (const changes of [{origin:[-1,10]},{projection:'bad'},{origin:[200,Infinity]},
    {projection:null},{contours:'bad'},{contours:[null]}]) {
    assert.throws(() => validate({...annotated,...changes}))
  }
  for (const changes of [{kind:'invalid'},{label:42},{points:[[1,1],[2,2],[3,3]]},
    {points:[[1,1],[3,1]]},{points:[[1,1],[1,2],[3,NaN]]},{points:[[1,1],[1,2],[3,999]]}]) {
    assert.throws(() => validate({...annotated,contours:[{...annotated.contours[0],...changes}]}))
  }
})
test('弹窗打开前可合并记录，整批校验后一次保存、发事件，重复项和错误项均不写入', () => {
  const js = fs.readFileSync(require.resolve('../src/measure.js'),'utf8')
  const events = [], writes = []
  const localStorage = {
    getItem() { return writes.at(-1) || null },
    setItem(k,v) { assert.equal(k,schema); writes.push(v) }
  }
  const context = vm.createContext({document:{}, localStorage, Event, dispatchEvent:e=>events.push(e.type)})
  vm.runInContext(js,context)
  const api = context.JXMeasure
  assert.equal(api.merge([record,record,annotated]),2)
  assert.equal(api.merge(api.records()),0)
  assert.equal(api.merge([{...annotated,sizeM:123}]),0)
  assert.throws(() => api.merge(null),/数组/)
  assert.throws(() => api.merge([{...record,model:4},{...annotated,origin:[-1,1]}]),/标记点/)
  assert.equal(api.records().length,2)
  assert.equal(writes.length,1)
  assert.deepEqual(events,['jxmeasurechange'])
  const saved = restore(writes[0])
  assert.deepEqual(saved,[validate(record),validate(annotated)])
})
