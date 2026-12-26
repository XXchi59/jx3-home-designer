'use strict'
// 预览包仅含离线绘制资料。蓝图字节、总库、模型归档和截图证据均只读。
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {library}=require('./家具自动采集/模型导入/compound.cjs')
const {discover}=require('./家具自动采集/模型导入/ugc.cjs')
const {norm}=require('./家具自动采集/模型导入/editor-index.cjs')
const base=path.join(__dirname,'家具总库','编辑器实测'),output=path.join(__dirname,'模型预览')
const read=p=>fs.readFileSync(p,'utf8').replace(/^\uFEFF/,'')
const digest=data=>createHash('sha256').update(data).digest('hex')
const vegetation=require('./build-vegetation.cjs')
const key=()=>digest(read(path.join(base,'蓝图模型索引.json'))+read(__filename)+
  read(require.resolve('./build-vegetation.cjs'))+read(require.resolve('./家具自动采集/模型导入/foliage.cjs')))
function write(name,content){
  const file=path.join(output,name),temp=file+'.'+process.pid+'.tmp'
  if(fs.existsSync(file)&&read(file)===content)return
  fs.writeFileSync(temp,content,{flag:'wx'});fs.renameSync(temp,file)
}
// Raster outlines are integer coordinates with possible negative border values.
function outline(view){
  if(!view?.contours?.length)return null
  let values=[]
  for(const {points} of view.contours){
    assert(points.length<32768)
    values.push(points.length)
    for(const [x,y] of points){assert(Number.isInteger(x)&&Number.isInteger(y));values.push(x,y)}
  }
  return [...view.grid,Buffer.from(new Int16Array(values).buffer).toString('base64')]
}
// 高位标识浮点坐标。保留每个被引用的原始顶点，不能因位置量化把细边焊在一起。
function floating({xyz,indices,minM,maxM}){
  const remap=new Int32Array(xyz.length/3).fill(-1),index=new Uint32Array(indices.length)
  const coords=new Float32Array(xyz.length),span=maxM.map((v,i)=>v-minM[i])
  let count=0
  for(let i=0;i<indices.length;i++){
    const j=indices[i]
    if(remap[j]<0){
      for(let k=0;k<3;k++)coords[3*count+k]=span[k]?(xyz[3*j+k]-minM[k])/span[k]-.5:0
      remap[j]=count++
    }
    index[i]=remap[j]
  }
  const buf=Buffer.concat([Buffer.from(new Uint32Array([count+0x80000000,index.length]).buffer),
    Buffer.from(coords.buffer,0,12*count),Buffer.from((count<65536?new Uint16Array(index):index).buffer)])
  return zlib.gzipSync(buf,{level:3}).toString('base64')
}
// 模块与大型家具保留浮点。其他模型若压缩使三角形的不同角点重合，也改用浮点。
function encode(g,precise=false){
  const {xyz,indices,minM,maxM}=g
  if(precise||Math.hypot(...g.sizeM)>32)return floating(g)
  const lookup=new Map(),coords=[],index=new Uint32Array(indices.length),remap=new Int32Array(xyz.length/3).fill(-1)
  const factor=maxM.map((x,i)=>x-minM[i]>1e-9?65535/(x-minM[i]):0)
  for(let i=0;i<indices.length;i++){
    const j=indices[i]
    if(remap[j]===-1){
      const x=Math.round((xyz[3*j]-minM[0])*factor[0]),y=Math.round((xyz[3*j+1]-minM[1])*factor[1]),z=Math.round((xyz[3*j+2]-minM[2])*factor[2])
      const k=x*4294967296+y*65536+z
      let n=lookup.get(k)
      if(n==null){n=lookup.size;lookup.set(k,n);coords.push(x,y,z)}
      remap[j]=n
    }
    index[i]=remap[j]
  }
  function same(a,b){
    const i=indices[a]*3,j=indices[b]*3
    return xyz[i]===xyz[j]&&xyz[i+1]===xyz[j+1]&&xyz[i+2]===xyz[j+2]
  }
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2]
    if((a===b&&!same(i,i+1))||(b===c&&!same(i+1,i+2))||(a===c&&!same(i,i+2)))return floating(g)
  }
  const count=lookup.size
  const buf=Buffer.concat([Buffer.from(new Uint32Array([count,index.length]).buffer),Buffer.from(new Uint16Array(coords).buffer),
    Buffer.from((count<65536?new Uint16Array(index):index).buffer)])
  return zlib.gzipSync(buf,{level:3}).toString('base64')
}
function pack(){
  fs.mkdirSync(output,{recursive:true})
  const source=JSON.parse(read(path.join(base,'蓝图模型索引.json')))
  assert.equal(source.schema,'jx3.home.design-geometry.v2')
  const data={},shared=new Map(),lib=library(discover().files),chunks=[]
  let pending=[],length=0,n=0,views=0
  function flush(){
    if(!pending.length)return
    const body=JSON.stringify(pending.map(p=>p.payload)),id=digest(body).slice(0,24)
    write(id+'.js','globalThis.JXMeshReceive("'+id+'",'+body+')\n')
    chunks.push(id)
    pending.forEach(({ref},i)=>{ref.pack=id;ref.slot=i})
    pending=[];length=0
  }
  for(const p of Object.values(source.byModel)){
    const {model,name,catalogId,kind,method,state,confirmed,review,triangles,vertices,resourcePath,opening,openingPlane}=p
    const r=data[model]={name,catalogId,kind,method,state,confirmed,review,triangles,vertices,resourcePath,opening,openingPlane,
      size:p.measuredM,center:p.centerM,house:p.houseBoundsM?.sizeM,placement:p.placementBoundsM?.sizeM,
      brush:p.brush&&{mode:p.brush.mode,linked:p.brush.linkedModel,units:p.brush.units.map(v=>[path.posix.basename(v.asset),v.boundsM.sizeM])}}
    if(!p.diagram)continue
    const k=norm(resourcePath)
    let ref=shared.get(k)
    if(!ref){
      const details=JSON.parse(read(path.resolve(base,p.detail)))
      assert.equal(details.sha256,p.sha256)
      const geom=details.geometry||details
      ref={views:Object.fromEntries(['XY','ZY','XZ'].map(a=>[a,outline(geom.views[a])]))}
      const g=kind==='mesh'?lib.getMesh(k)?.g:lib.compile(lib.manifest[k]).g
      assert(g&&g.triangles===triangles&&g.usedVertices===vertices,'模型与索引不符 '+model)
      assert(g.sizeM.every((v,j)=>Math.abs(v-r.size[j])<.00001)&&g.centerM.every((v,j)=>Math.abs(v-r.center[j])<.00001),'外框差异 '+model)
      const payload=encode(g,k.includes('/furniture/blocks/'))
      pending.push({ref,payload});length+=payload.length
      if(length>480000||pending.length>=24)flush()
      shared.set(k,ref)
      if(++n%1000===0)console.log('已打包',n)
    }
    r.mesh=ref
    views++
  }
  flush()
  assert.equal(views,source.stats.diagrams)
  assert.equal(source.stats.total,Object.keys(data).length)
  // 新增包与已有包分开，沿用原网格的局部原点和全部精度。只更改工坊显示副本。
  const extra=vegetation.collect(source,lib,(g,projections)=>{
    const ref={views:Object.fromEntries(Object.entries(projections).map(([k,v])=>[k,outline(v)]))}
    const payload=encode(g)
    pending.push({ref,payload});length+=payload.length
    if(length>480000||pending.length>=24)flush()
    return ref
  })
  flush()
  const stats={...source.stats,states:{...source.stats.states},vegetationPreview:extra.stats}
  for(const v of Object.values(extra.byModel)){
    const r=data[v.model]
    assert(r.confirmed&&!r.mesh&&r.resourcePath===v.resourcePath)
    const {sizeM,centerM}=v.localBoundsM
    stats.states[r.state]--
    if(r.kind==='prefab')stats.declaredOnly--
    stats.states[v.method]=(stats.states[v.method]||0)+1
    if(!r.review?.length&&v.warnings.length)stats.review++
    Object.assign(r,{mesh:v.mesh,size:sizeM,center:centerM,method:v.method,state:v.method,
      triangles:v.triangles,vertices:v.vertices,review:[...(r.review||[]),...v.warnings],
      plant:{original:v.priorBoundsM.sizeM,originalCenter:v.priorBoundsM.centerM,method:v.priorMethod,
        deltaM:v.deltaM,partDeltaM:v.partDeltaM,engineDeltaM:v.engineDeltaM,cards:v.cards,check:v.warnings.length>0}})
  }
  stats.diagrams+=extra.stats.count
  stats.staticGeometry+=extra.stats.count
  assert.equal(stats.diagrams,Object.values(data).filter(v=>v.mesh).length)
  vegetation.publish(extra)
  write('索引.json',JSON.stringify({fingerprint:key(),chunks,stats,data}))
  console.log('可预览模型',stats.diagrams,'去重',n+extra.stats.paths,'网格包',chunks.length)
}
function load(models){
  const file=path.join(output,'索引.json')
  let cache=fs.existsSync(file)?JSON.parse(read(file)):null
  if(!cache||cache.fingerprint!==key()||!cache.chunks.every(id=>fs.existsSync(path.join(output,id+'.js')))){
    pack();cache=JSON.parse(read(file))
  }
  assert.equal(Object.keys(cache.data).length,Object.keys(models).length)
  for(const [id,r] of Object.entries(cache.data)){
    assert(r.name===models[id][0]&&r.catalogId===models[id][2],'图鉴编号不符 '+id)
  }
  return {data:cache.data,stats:cache.stats}
}
module.exports={load,encode,outline,pack}
if(require.main===module)pack()
