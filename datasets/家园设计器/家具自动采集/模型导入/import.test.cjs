'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {hsem,glb}=require('./readers.cjs'),{analyze}=require('./projection.cjs')
const {indexGroups,identify,reference,sha}=require('./input.cjs'),{run}=require('./import.cjs')
const dir=path.resolve(__dirname,'../网络模型核验')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const idx=read(path.join(dir,'已核验模型索引.json'))
const masterFile=path.resolve(__dirname,'../../家具总库/家具总库.json')
const mirror=path.resolve(__dirname,'../../../家具数据/剑网3家具数据.json')
const lookup=indexGroups(idx,read(masterFile))
const doorFile=path.join(dir,idx.byModel[19213].glb.file)
const door=fs.readFileSync(doorFile)
// 仅构造内存中的几何测试数据，未使用或模拟编辑器本身。
function fixture(flags=2,width=200){
  const packed=flags>2,xyz=[[0,0,0],[1,0,0],[0,1,0],[0,0,1]]
  const pos=276,norm=pos+48,uv=norm+(packed?12:48),ix=uv+(packed?36:48)
  const b=Buffer.alloc(ix+48)
  b.write('HSEM',84,'ascii')
  for(const [p,x] of [[88,b.length],[92,flags],[140,1],[144,4],[148,4],[156,pos],[160,norm],[168,uv],[180,ix]])b.writeUInt32LE(x,p)
  const lengths=[width,300,50]
  if(packed)lengths.forEach((x,i)=>b.writeFloatLE(x,pos+12+4*i))
  xyz.forEach((vertex,i)=>{
    vertex.forEach((x,d)=>{
      if(packed)b.writeUInt16LE(x*65400,pos+24+2*(i*3+d))
      else b.writeFloatLE(x*lengths[d],pos+(i*3+d)*4)
    })
    if(packed)b[norm+3*i]=255
    else b.writeFloatLE(1,norm+12*i)
  })
  ;[0,1,2,0,2,3,0,3,1,1,2,3].forEach((v,i)=>b.writeUInt32LE(v,ix+i*4))
  return b
}
test('合成 HSEM 的五种布局和单位换算',()=>{
  for(const flag of [0,1,2,0xe0000000,0xe4000000]){
    const g=hsem(fixture(flag))
    assert.deepEqual(g.sizeM,[2,3,.5])
    assert.deepEqual(g.centerM,[1,1.5,.25])
    assert.equal(g.triangles,4)
    assert.equal(analyze(g).sections[1].segments.length,3)
  }
})
test('额外纹理坐标不改变外框，拒绝重叠与截断',()=>{
  const b=fixture(0),extended=Buffer.concat([b,Buffer.alloc(48)])
  extended.writeUInt32LE(extended.length,88)
  extended.writeUInt32LE(b.length,172)
  assert.deepEqual(hsem(extended).sizeM,hsem(b).sizeM)
  extended.writeUInt32LE(b.length-4,172)
  assert.throws(()=>hsem(extended),/重叠/)
  extended.writeUInt32LE(b.length+4,172)
  assert.throws(()=>hsem(extended),/越界/)
})
test('拒收截断、异常标记、越界索引、非有限坐标、错误流和法线',()=>{
  assert.throws(()=>hsem(fixture().subarray(0,-1)),/长度/)
  for(const [offset,v,re] of [[84,0,/HSEM/],[92,100,/布局/],[140,3,/多层/],[156,280,/重叠/],[156,1,/越界/],
    [276,0x7fc00000,/数值/],[324,0,/法线/],[420,5,/索引/]]){
    const b=fixture();b.writeUInt32LE(v,offset);assert.throws(()=>hsem(b),re)
  }
})
test('GLB 拒收错误长度、变换、异常顶点与索引',()=>{
  assert.throws(()=>glb(door.subarray(0,-1)),/长度/)
  const j=JSON.parse(door.toString('utf8',20,20+door.readUInt32LE(12)))
  const part=door.subarray(20+door.readUInt32LE(12))
  j.nodes[0].scale=[2,1,1]
  const json=Buffer.from(JSON.stringify(j)),b=Buffer.concat([door.subarray(0,20),json,Buffer.alloc((4-json.length%4)%4,32),part])
  b.writeUInt32LE(b.length,8);b.writeUInt32LE(b.length-20-part.length,12)
  assert.throws(()=>glb(b),/未变换/)
  for(const [view,re] of [[0,/非有限/],[3,/越界/]]){
    const invalid=Buffer.from(door);invalid.writeUInt32LE(0xffffffff,28+door.readUInt32LE(12)+j.bufferViews[view].byteOffset)
    assert.throws(()=>glb(invalid),re)
  }
})
test('核对全库编号与各条资源路径，排除预制体、相似名与错目录',()=>{
  assert.equal(lookup.ids.size,4624)
  assert.equal(lookup.groups.size,4449)
  for(const [id,g] of lookup.ids){
    assert.equal(identify(g.path,lookup).group,g)
    assert.equal(identify(path.posix.basename(g.path)+'.glb',lookup).group,g)
    assert.equal(identify('furniture-'+id+'.glb',lookup).group,g)
  }
  assert.equal(lookup.ids.get(9844),lookup.ids.get(9845))
  for(const f of ['15094.Mesh','19213.prefab','门8米·二.glb','data/source/home/错目录/'+path.posix.basename(idx.byModel[19213].resourcePath)])
    assert.throws(()=>identify(f,lookup))
})
test('全部本地参考的 SHA256、边界、面数、顶点数和零厚度轴保持一致',()=>{
  let count=0
  for(const g of lookup.groups.values())if(g.sample){
    const {geometry}=reference(g,dir)
    assert.deepEqual(geometry.sizeM,g.sample.glb.sizeM)
    assert.equal(geometry.usedVertices,g.sample.glb.vertexCount)
    count++
  }
  assert.equal(count,36)
  const a=analyze(reference(lookup.ids.get(20864),dir).geometry)
  assert.deepEqual(a.flatAxes,['Y']);assert.ok(a.views.XY.skip&&a.views.XZ.contours.length)
})
test('19213 门框在低处有横挡，较高处有开口，空白矩形不作为通行结论',()=>{
  const a=analyze(glb(door),true)
  const op=a.views.XY.opening
  assert.deepEqual([op.widthM,op.heightM,op.bottomFromFrameM],[4,2.68,.53])
  assert.deepEqual(a.views.XY.contours.map(c=>c.kind),['solid','void'])
  const crosses=s=>s.segments.some(([x,z,u])=>x*u<=0)
  assert.ok(crosses(a.sections[0]))
  assert.ok(!crosses(a.sections[1]))
  assert.equal(analyze(glb(door),false).openingPlane,null)
})
test('临时目录模拟新增、重复、错配、冲突和损坏文件，重复执行不修改总库',t=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'home-mesh-qa-'))
  t.after(()=>{if(path.dirname(tmp)===os.tmpdir()&&path.basename(tmp).startsWith('home-mesh-qa-'))fs.rmSync(tmp,{recursive:true,force:true})})
  const where=path.join(tmp,'results'),drop=path.join(tmp,'files')
  fs.mkdirSync(drop)
  const write=(file,b)=>fs.writeFileSync(path.join(drop,file),b)
  const hashes=()=>[masterFile,mirror].map(p=>sha(fs.readFileSync(p)))
  const before=hashes()
  write('19213.glb',door)
  write('19212.Mesh',fixture())
  write(path.posix.basename(idx.byModel[19212].resourcePath),fixture())
  write('11580.glb',door)
  write('9844.Mesh',fixture(0xe0000000,100))
  write('15094.prefab',Buffer.alloc(10))
  write('21034.Mesh',fixture(2,120))
  write('21276.Mesh',Buffer.alloc(1))
  const {data,reports}=run({where,drop})
  assert.equal(data.stats.models,39)
  assert.equal(data.stats.addedResources,2)
  assert.equal(data.stats.pendingIds+data.stats.models,4624)
  assert.equal(data.byModel[19212].match,'资源文件名')
  assert.equal(data.byModel[9844].detail,data.byModel[9845].detail)
  assert.equal(data.byModel[19213].passable,null)
  assert.equal(data.byModel[21034].sizeM[1],.05)
  assert.ok(data.byModel[21034].review.some(r=>r.includes('冲突')))
  assert.ok(!data.byModel[11580])
  assert.ok(reports.some(r=>r[1]==='样本哈希及几何一致'))
  assert.ok(reports.some(r=>r[1]==='相同文件已去重'))
  assert.ok(reports.some(r=>r[1]==='拒收'))
  assert.ok(reports.some(r=>r[1]==='冲突'))
  for(const item of Object.values(data.byModel)){
    assert.equal(item.collision,null)
    assert.deepEqual(item.offsetM,[null,null,null])
    assert.ok(fs.existsSync(path.join(where,item.diagram)))
    assert.equal(read(path.join(where,item.detail)).sha256,item.sha256)
  }
  write('19212.Mesh',fixture(2,350))
  const next=run({where,drop})
  assert.equal(next.data.stats.models,38)
  assert.ok(!next.data.byModel[19212])
  assert.ok(next.reports.some(r=>r[2].includes('多个不同文件')))
  assert.deepEqual(hashes(),before)
})
