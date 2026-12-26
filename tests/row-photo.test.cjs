'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const photo=require('../lib/row-photo.js')
const measure=require('../src/measure.js')
const silhouette=require('../lib/silhouette.js')
const manifest=require('../data/samples/calibration.json')
const [row]=manifest.rows
const targets=manifest.targets.filter(t=>t.row===row.row)
const image={name:'A.png',width:1800,height:700}
const left=[80,520],right=[1720,520],box=[155,420,220,515]
const now='2026-12-16T01:00:00.000Z'
const project=(projection='XY',items=targets)=>photo.project(row,items,left,right,image,projection)

test('按原始点位重排全部 152 个型号，保留实际 Y，标尺不进入单元',()=>{
  const snapshot=JSON.stringify(manifest)
  for (const projection of ['XY','XZ']) {
    const codes=[]
    for (const item of manifest.rows) {
      const items=manifest.targets.filter(t=>t.row===item.row)
      const plan=photo.project(item,items.slice().reverse(),left,right,image,projection)
      assert.equal(plan.referenceM,item.spanM)
      assert.deepEqual(plan.reference,[left,right])
      assert.equal(plan.pxPerM,1640/item.spanM)
      assert.equal(plan.cells.length,item.count)
      assert.ok(plan.cells[0].left>=left[0]+.375*plan.pxPerM)
      assert.ok(plan.cells.at(-1).right<=right[0]-.375*plan.pxPerM)
      assert.ok(plan.warnings.some(s=>s.includes('透视')))
      for (const [i,c] of plan.cells.entries()) {
        const t=items[i]
        codes.push(c.code)
        assert.deepEqual(c.target,t)
        assert.ok(Math.abs(c.origin[0]-(900+t.pos[0]*plan.pxPerM))<1e-6)
        assert.ok(Math.abs(c.origin[1]-(projection==='XY'?520-t.pos[1]*plan.pxPerM:520))<1e-6)
        assert.ok(Number.isInteger(c.left) && Number.isInteger(c.right) && c.left<c.origin[0] && c.origin[0]<c.right)
        if (i) {
          const prev=plan.cells[i-1]
          assert.equal(c.left,prev.right)
          assert.equal(c.left,Math.round((prev.origin[0]+c.origin[0])/2))
        }
      }
    }
    assert.equal(new Set(codes).size,152)
  }
  assert.equal(JSON.stringify(manifest),snapshot)
})

test('按两端柱底插值，轻微倾斜时保留坐标与误差提示，拒绝过斜、反向、越界',()=>{
  const photoAt=(p,q,projection='XY')=>photo.project(row,targets,p,q,image,projection)
  const tilted=photoAt(left,[1720,536.4])
  const [x,y]=tilted.cells[0].origin
  assert.ok(Math.abs(x-185.5)<1e-6 && Math.abs(y-471.05)<1e-6)
  assert.equal(tilted.pxPerM,Math.hypot(1640,536.4-520)/82)
  assert.ok(tilted.warnings.some(s=>s.includes('倾斜')))
  for(const [p,q] of [[left,[1720,590]],[[80,590],right],[right,left],[left,left],[[0,-1],right],
    [[0,1],[1800,1]],[left,[1900,520]],[[NaN,520],right],[left,[81,520]]]) assert.throws(()=>photoAt(p,q))
  assert.throws(()=>photoAt(left,right,'ZY'),/正视/)
  assert.throws(()=>photo.project(row,targets,left,right,{...image,width:1.5},'XY'),/宽高/)
})

test('拒绝漏件、编号错位、串排、失真参数和混入标尺',()=>{
  assert.throws(()=>project('XY',targets.slice(1)))
  for(const patch of [{row:'B'},{code:'A02'},{model:0},{pos:[-35.75,2.5,70]},{pos:[-35,2.5,69]},
    {pos:[-99,0,69]},{scale:[1,-1,1]},{scale:[1,1,NaN]},{rulerType:'pillar'}]) {
    assert.throws(()=>project('XY',[{...targets[0],...patch},...targets.slice(1)]))
  }
  for(const patch of [{spanM:190},{pitch:6},{count:0},{pillarX:[41,-41]}]) {
    assert.throws(()=>photo.project({...row,...patch},targets,left,right,image,'XY'))
  }
})

test('同一框按正视 XY 与俯视 XZ 生成两条原图记录，沿各轴倍率换算',()=>{
  const items=[{...targets[0],scale:[2,4,5]},...targets.slice(1)]
  for (const projection of ['XY','XZ']) {
    const plan=project(projection,items),cell=plan.cells[0],front=projection==='XY'
    const pair=photo.records(plan,cell,box,[],now)
    const [a,b]=pair.map(measure.validate)
    assert.equal(a.axis+b.axis,projection)
    assert.equal(a.scale,2)
    assert.equal(b.scale,front?4:5)
    assert.equal(a.sizeM,65/20/2)
    assert.equal(b.sizeM,95/20/b.scale)
    assert.deepEqual(a.points,[left,right,[155,467.5],[220,467.5]])
    assert.deepEqual(b.points,[left,right,...(front?[[187.5,515],[187.5,420]]:[[187.5,420],[187.5,515]])])
    for (const raw of pair) {
      assert.deepEqual(raw.calibration,{row:'A',code:'A01',method:'box',bounds:box})
      assert.deepEqual(raw.origin,[185,front?470:520])
      assert.deepEqual(raw.contours,[])
      assert.equal(raw.model,targets[0].model)
      assert.equal(raw.measuredAt,now)
    }
    pair[0].points[0][0]=-1
    pair[0].origin[0]=-1
    pair[0].calibration.bounds[0]=-1
    assert.deepEqual(pair[1].points[0],left)
    assert.deepEqual(pair[1].origin,cell.origin)
    assert.deepEqual(pair[1].calibration.bounds,box)
    assert.deepEqual(plan.reference,[left,right])
  }
})

test('真实轮廓提取结果平移至原图后，实物和留空仅随第一轴入库',()=>{
  const plan=project(),cell=plan.cells[0]
  const data=new Uint8ClampedArray(40*50*4)
  for (let x=5;x<35;x++) for(let y=4;y<46;y++) {
    if (!(10<x && x<30 && 10<y && y<35)) data[(y*40+x)*4+3]=255
  }
  const shape=silhouette.trace({width:40,height:50,data},{background:'alpha'})
  const rings=shape.contours.map(c=>({...c,points:c.points.map(([x,y])=>[x+160,y+400])}))
  const bounds=shape.bounds.map((n,i)=>n+(i%2?400:160))
  const pair=photo.records(plan,cell,bounds,rings,now)
  const [x,y]=pair.map(measure.validate)
  assert.deepEqual(x.contours,rings)
  assert.deepEqual(x.contours.map(c=>c.kind),['solid','void'])
  assert.deepEqual(y.contours,[])
  assert.ok(pair.every(r=>r.calibration.method==='silhouette'))
  assert.equal(x.sizeM,1.5)
  assert.equal(y.sizeM,2.1)
  assert.throws(()=>photo.records(plan,cell,bounds,shape.contours),/原图坐标/)
  assert.throws(()=>photo.records(plan,cell,bounds,[rings[1]]),/外沿/)
  assert.throws(()=>photo.records(plan,cell,[160,400,200,450],rings),/外沿/)
})

test('拒绝串图、切边、无效轮廓和坏时间，锚点可在实物外',()=>{
  const plan=project(),cell=plan.cells[0]
  const save=(bounds,contours)=>photo.records(plan,cell,bounds,contours,now)
  assert.throws(()=>photo.records(plan,project().cells[0],box,[]),/校准排/)
  assert.throws(()=>photo.records(plan,cell,box,[],'bad'),/时间/)
  for (const bounds of [[cell.left,1,200,30],[170,5,cell.right,40],[170,0,190,40],[170,5,190,700],
    [170,5,170,40],[155,80,201,35],[NaN,5,201,40],[170,1,200]]) assert.throws(()=>save(bounds))
  for (const bad of [null,[null],[[[155,420],[220,515]]],[[[155,420],[155,420],[220,515]]],
    [[ [155,420],[187.5,467.5],[220,515] ]],[{kind:'fake',points:[]}]]) assert.throws(()=>save(box,bad))
  const [saved]=save([150,50,170,85]).map(measure.validate)
  assert.deepEqual(saved.origin,[185,470])
})

test('浏览器独立脚本可与现有截图测量批量合并及去重',()=>{
  const context=vm.createContext({localStorage:{setItem(){}},Event,dispatchEvent(){}})
  for(const file of ['../lib/row-photo.js','../src/measure.js']) {
    vm.runInContext(fs.readFileSync(require.resolve(file),'utf8'),context)
  }
  const api=context.JXRowPhoto,store=context.JXMeasure
  const plan=api.project(row,targets,left,right,image,'XY')
  const pair=api.records(plan,plan.cells[0],box,[],now)
  assert.equal(store.merge(pair),2)
  assert.equal(store.merge(pair),0)
  assert.equal(store.records().length,2)
})
