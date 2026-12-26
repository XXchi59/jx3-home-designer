'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const {trace} = require('../lib/silhouette.js')

function bitmap(w,h,pixel) {
  const data = new Uint8ClampedArray(w*h*4)
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) data.set(pixel(x,y),4*(y*w+x))
  return {width:w,height:h,data}
}
const transparent = [61,61,61,0], ink = [61,61,61,255]
const shape = (w,h,fn) => bitmap(w,h,(x,y)=>fn(x,y)?ink:transparent)
function area(points) {
  let sum = 0, prev = points[points.length-1]
  for (const p of points) {sum+=prev[0]*p[1]-prev[1]*p[0];prev=p}
  return sum/2
}
function verify(result,w,h) {
  for (const {points,label,kind} of result.contours) {
    assert.ok(['solid','void'].includes(kind))
    assert.ok(label.length>0 && label.length<=60)
    assert.ok(points.length>=3)
    assert.equal(new Set(points.map(p=>p.join(','))).size,points.length)
    assert.ok(points.every(([x,y])=>x>=0&&y>=0&&x<=w&&y<=h))
    assert.equal(Math.sign(area(points)),kind==='solid'?1:-1)
  }
}

test('纯浏览器环境识别透明背景，矩形边界右下端不包含，忽略独立噪点，不修改 RGBA',()=>{
  const ctx=vm.createContext({})
  vm.runInContext(fs.readFileSync(require.resolve('../lib/silhouette.js'),'utf8'),ctx)
  const image=shape(32,20,(x,y)=>!x&&!y||x>=5&&x<22&&y>=3&&y<17)
  const old=image.data.slice()
  const result=JSON.parse(JSON.stringify(ctx.JXSilhouette.trace(image)))
  assert.equal(result.mode,'alpha')
  assert.deepEqual(result.bounds,[5,3,22,17])
  assert.deepEqual(result.contours[0].points,[[5,3],[22,3],[22,17],[5,17]])
  assert.equal(result.area,17*14)
  assert.equal(result.solids,1)
  assert.equal(result.clipped,false)
  assert.equal(result.discarded,1)
  assert.deepEqual(result.warnings,[])
  assert.deepEqual(image.data,old)
  verify(result,32,20)
})

test('L 形保留转角、独立轮廓、内孔和孔中的独立部分',()=>{
  const image=shape(40,30,(x,y)=>
    (x>=3&&x<11&&y>=4&&y<23&&(x<7||y>=18)) ||
    (x>=14&&x<35&&y>=4&&y<23&&(x<18||x>=31||y<7||y>=20)) ||
    (x>=21&&x<27&&y>=9&&y<16))
  const r=trace(image)
  assert.deepEqual(r.bounds,[3,4,35,23])
  assert.equal(r.solids,3)
  assert.equal(r.holes,1)
  assert.equal(r.contours.filter(c=>c.points.length===6).length,1)
  assert.equal(r.area,(19*4+5*4)+21*19-13*13+6*7)
  verify(r,40,30)
})

test('不透明背景自动估色和指定颜色，容差以单通道最大差值计算',()=>{
  const bg=[200,194,165]
  const image=bitmap(25,25,(x,y)=>{
    if (x>=3&&x<17&&y>=3&&y<10) return [140,180,165,255]
    if (x>=5&&x<13&&y>=14&&y<22) return [175,180,160,255]
    return [200+x%3,194+y%3,165,255]
  })
  const r=trace(image,{tolerance:30})
  assert.equal(r.mode,'color')
  assert.equal(r.solids,1)
  assert.deepEqual(r.bounds,[3,3,17,10])
  const picked=trace(image,{background:bg,tolerance:15})
  assert.deepEqual(picked.background,bg)
  assert.equal(picked.solids,2)
  assert.deepEqual(picked.bounds,[3,3,17,22])
  verify(picked,25,25)
})

test('斜接触的物件不相连，对角开口不产生自交或重复顶点',()=>{
  const image=shape(12,12,(x,y)=>x>=2&&y>=2&&x<10&&y<10&&((x<6)===(y<6)))
  const r=trace(image)
  assert.equal(r.solids,2)
  assert.equal(r.holes,0)
  verify(r,12,12)
  const pinched=trace(shape(12,12,(x,y)=>x>=1&&x<=10&&y>=1&&y<=10&&
    !(x<4&&y<4)&&!(x>=4&&y>=4&&x<8&&y<8)),{simplify:0})
  assert.equal(pinched.area,100-9-16)
  verify(pinched,12,12)
})

test('边界接触、半透明物体均返回复核提示',()=>{
  const r=trace(bitmap(32,16,(x,y)=>x>=24&&y>=4&&y<12?[5,5,5,90]:transparent))
  assert.deepEqual(r.bounds,[24,4,32,12])
  assert.ok(r.clipped)
  assert.match(r.warnings.join(''),/截断/)
  assert.match(r.warnings.join(''),/半透明/)
})

test('背景杂乱、空画面、损坏像素和非法参数有明确提示',()=>{
  assert.throws(()=>trace(bitmap(16,16,(x,y)=>(x+y)%2?[110,170,35,255]:[230,80,20,255])),/背景/)
  assert.throws(()=>trace(shape(15,15,()=>false)),/没有识别/)
  assert.throws(()=>trace(shape(15,15,()=>true)),/没有识别/)
  assert.throws(()=>trace({width:8,height:12,data:[]}),/RGBA/)
  const image=shape(8,8,()=>true)
  assert.throws(()=>trace(image,{background:'rainbow'}),/背景/)
  assert.throws(()=>trace(image,{tolerance:-1}),/容差/)
  assert.throws(()=>trace(image,{minArea:0}),/去噪/)
})

test('关闭简化和去噪后，逐个核对 511 种非空 3×3 像素图案的有向面积',()=>{
  for(let mask=1;mask<512;mask++) {
    const image=shape(5,5,(x,y)=>x>0&&x<=3&&y>0&&y<=3&&(mask&(1<<((y-1)*3+x-1))))
    const result=trace(image,{simplify:0,minArea:1})
    const pixels=mask.toString(2).replaceAll('0','').length
    assert.equal(result.area,pixels)
    assert.equal(result.contours.reduce((s,c)=>s+area(c.points),0),pixels)
    verify(result,5,5)
  }
})
