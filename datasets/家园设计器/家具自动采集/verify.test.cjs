'use strict'
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path')
const C=require('./catalog.cjs'),S=require('../lib/scene.js'),codec=require('../lib/codec.js')
const {opening,profile}=require('./profiles.cjs'),{setup,inspect,verdict}=require('./bounds.cjs')
const lib=C.read(path.join(__dirname,'../家具总库/家具总库.json'))
const data=C.read(path.join(C.output,'几何候选库.json'))
test('一款一行，图片可追溯，未改变原库里的测量或替未知数补零',()=>{
  assert.equal(Object.keys(data.byModel).length,Object.keys(lib.base.byModel).length)
  assert.equal(data.stats.models,9286)
  assert.equal(data.stats.outline,data.stats.added+data.stats.previous)
  const pool=C.collection(lib.base)
  for(const m of Object.values(lib.base.byModel)){
    const record=data.byModel[m.model]
    assert.equal(record.catalogId,m.catalogId)
    assert.equal(record.passable,null)
    assert.equal(record.collision,null)
    assert.deepEqual(record.sizeM,(lib.index.byModel[m.model].withMeasurements||m.geometry).size)
    if(record.image){
      assert(C.eligible(m))
      assert.equal(record.image,pool.known.get(m.preview)?.sha256)
      assert(data.images[record.image].contours.length)
    }
    if(record.front?.opening)assert(!record.front.issue&&record.front.verifiedCollision===false)
  }
  assert.equal(data.byModel[15094].front,undefined)
  assert.notEqual(data.byModel[11580].front.opening,null)
  assert.equal(data.byModel[11636].front.opening,null)
  assert.equal(data.byModel[12796].front.opening,null)
})
test('下载仅允许已有公开单图地址，过滤多帧、测试项和占位图',()=>{
  const m=lib.base.byModel[11580]
  assert(C.eligible(m))
  for(const preview of ['file:///model.png','https://img.jx3box.com.example.com/abc.png',m.preview+'?q=1','https://img.jx3box.com/homeland/homeland/std/default/default.png'])assert(!C.eligible({...m,preview}))
  assert(!C.eligible({...m,catalogExtra:{Frame:3}}))
  assert(!C.eligible({...m,forTest:true}))
})
test('空白矩形排除高窗、全透明、整墙和窄缝，不跨中央栏杆',()=>{
  const w=100,h=100,mask=new Uint8Array(10000)
  const get=()=>opening(mask,w,h,4,5)
  assert.equal(get(),null)
  mask.fill(1);assert.equal(get(),null)
  for(let y=20;y<60;y++)mask.fill(0,y*w+20,y*w+80)
  assert.equal(get(),null)
  for(let y=60;y<100;y++)mask.fill(0,y*w+20,y*w+80)
  assert.deepEqual(get().rectPx,[20,20,80,100])
  for(let y=20;y<100;y++)mask[y*w+50]=1
  assert(get().widthM<=1.2)
  mask.fill(1)
  for(let y=10;y<100;y++)mask[y*w+50]=0
  assert.equal(get(),null)
})
test('缺轴、尺寸分歧、非薄组件都不估测门洞',()=>{
  const m=lib.base.byModel[11580]
  for(const g of [{size:[4,5,1]},{size:[4,null,.1]},{...m.geometry,conflict:true}])assert.equal(profile(null,m,g,{}),null)
})
const {catalog,lib:dict}=setup()
function mock(i,extents,alter){
  const tree=catalog[i].scene.tree
  const fake={...tree,bounds:extents.map(v=>v*100),root:{...tree.root,children:[...tree.root.children].reverse()}}
  if(alter)alter(fake)
  return inspect(S.read(codec.serialize(fake),'模拟回导',dict),catalog)
}
test('所有试验文件通过复读，拒收原始文件及点位改变的回导',()=>{
  for(const p of catalog){
    const buf=fs.readFileSync(path.join(__dirname,'边界试验/测试蓝图',p.name))
    assert(buf.equals(p.bytes))
    assert.throws(()=>inspect(S.read(buf,p.name,dict),catalog),/输入原图/)
    assert.equal(p.scene.tree.root.children.length,2)
  }
  assert.throws(()=>mock(0,[-20.5,-4,-20.5,20.5,6,20.5],tree=>{tree.root.children[0]={...tree.root.children[0],transform:[1,0,0,0,1,2030,0,2000]}}),/点位/)
})
test('虚拟边界用于验证算法，覆盖顺序变化、标尺不符及偏心物体旋转',()=>{
  const A=mock(0,[-20.5,-4,-20.5,20.5,6,20.5]),B=mock(1,[-25,-4,-20.125,25,6,20.125])
  const C=mock(2,[-23,-4,-22,26,8,27]),D=mock(3,[-22,-4,-26,27,8,23])
  assert.match(verdict({}),/等待/)
  assert.match(verdict({A,B}),/标称尺寸吻合/)
  assert.match(verdict({A,B,C,D}),/旋转对照吻合/)
  assert.match(verdict({A,B,C,D:C}),/不一致/)
  assert.match(verdict({A:B,B}),/未通过/)
})
test('第四轮现有真实游戏回导两侧外框与平板相符，尚无单件校准结论',()=>{
  const file=path.join(__dirname,'../数据存档/2026-12-17/第四轮回导/第四轮导出.blueprintx16')
  const scene=S.read(fs.readFileSync(file),file,dict)
  const plates=scene.rows.filter(r=>r.model===8975&&r.parentId==null).map(r=>r.pos[0])
  assert.deepEqual([Math.min(...plates),Math.max(...plates)],[-96.5,96.5])
  assert.deepEqual([scene.tree.bounds[0],scene.tree.bounds[3]],[-9700,9700])
  assert.throws(()=>inspect(scene,catalog))
})

