'use strict'
// 核验固定版本的只读公开资料。仅使用本地静态文件，不执行外部代码或读取游戏目录。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const file=s=>path.join(__dirname,s),bytes=s=>fs.readFileSync(file(s)),read=s=>JSON.parse(bytes(s))
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const rev='0d7c7bc4469202efc0a2cd7a706e8b99a67d347c',source='https://raw.githubusercontent.com/gamehomeland/gamehomeland.github.io/'+rev+'/'
const manifests=read('manifest.json'),catalog=read('editor_catalog.json'),idx=read('furniture-index.json'),basements=read('basement_models.json').resources
assert.equal(sha(bytes('furniture-index.json')),catalog.sourceIndexSha256)
const master=read('../../家具总库/家具总库.json')
const unique=(rows,key)=>{const d=new Map(rows.map(r=>[key(r),r]));assert.equal(d.size,rows.length);return d}
const resources=Object.fromEntries(['resources','brushes','customBrushes'].map(k=>[k,unique(idx[k],v=>v.id)]))
const associates=unique(idx.associations,v=>v.furnitureTableId)
const identity=item=>item.type+'/'+item.furnitureId
const modelRows=unique(idx.furniture,identity)
const summary={local:0,same:0,resourcesVerified:0,brushReview:0,localOnly:0,networkOnly:0,types:{},glb:0,preview:0,basements:0,variants:0,anchors:0,unknownRef:0}
const matches={},preview=[],netOnly=[],variants=[]
for(const m of Object.values(master.base.byModel)){
  const id=m.model,r=modelRows.get(m.furnitureType+'/'+m.furnitureId)
  summary.local++
  const rec=matches[id]={model:id,name:m.name,catalogId:m.catalogId,type:m.furnitureType,furnitureId:m.furnitureId,category:m.category,localTableId:m.tableId}
  if(!r){summary.localOnly++;rec.status='网络版本未收录';continue}
  assert(r.name===m.name&&r.representId===m.model,'名称或表现编号不符 '+m.model)
  summary.same++
  const a=associates.get(r.tableId)
  assert(a.resourceFound&&a.resourceId===id)
  const t=resources[a.resourceTable].get(id)
  assert(t)
  const confirmed=a.identityMatched&&a.candidateCount===1&&Number(t.furnitureTypeRaw)===m.furnitureType&&Number(t.furnitureIdRaw)===m.furnitureId
  const url=t.modelPath||t.path||''
  const kind=a.resourceTable==='resources'?(url.match(/[.]([A-Za-z0-9]+)$/)?.[1]?.toLowerCase()||'其他'):a.resourceTable
  Object.assign(rec,{remoteTableId:r.tableId,table:a.resourceTable,resourcePath:url,kind,confirmed,
    status:confirmed?'资源双向核对一致':'笔刷反向对应待核',attachmentTags:t.attachmentTagsRaw??null,details:t.detailsRaw??null})
  if(confirmed)summary.resourcesVerified++
  else{assert(a.resourceTable==='brushes');summary.brushReview++}
  summary.types[kind]=(summary.types[kind]||0)+1
}
for(const r of idx.furniture)if(!matches[r.representId])netOnly.push(r)
summary.networkOnly=netOnly.length
const near=(a,b)=>a.length===b.length&&a.every((v,i)=>Number.isFinite(v)&&Math.abs(v-b[i])<.00002)
function inspect(f,hash){
  const b=bytes(f)
  assert.equal(sha(b),hash,f)
  assert.equal(b.toString('ascii',0,4),'glTF')
  assert.equal(b.readUInt32LE(4),2);assert.equal(b.readUInt32LE(8),b.length)
  assert.equal(b.toString('ascii',16,20),'JSON')
  const end=20+b.readUInt32LE(12),g=JSON.parse(b.subarray(20,end)),bin=b.subarray(end+8)
  assert.equal(b.readUInt32LE(end),bin.length)
  assert.equal(b.readUInt32LE(end+4),0x004e4942)
  assert(g.buffers.length===1&&!g.buffers[0].uri&&g.buffers[0].byteLength<=bin.length)
  assert.equal(g.meshes.length,g.nodes.length)
  function data(i,n,type){
    const a=g.accessors[i],v=g.bufferViews[a.bufferView],off=(a.byteOffset||0)+(v.byteOffset||0)
    assert(v.buffer===0&&!v.byteStride&&!a.sparse&&!a.normalized&&a.count>0)
    assert.equal(a.componentType,type);assert.equal(a.type,n===3?'VEC3':'SCALAR')
    assert((a.byteOffset||0)+a.count*n*4<=v.byteLength&&off>=0&&off+a.count*n*4<=g.buffers[0].byteLength)
    return {a,off}
  }
  return g.meshes.map((mesh,i)=>{
    const node=g.nodes[i]
    assert(node.mesh===i&&!node.translation&&!node.scale&&!node.rotation&&!node.matrix&&!node.children)
    const positions=new Set(mesh.primitives.map(p=>p.attributes.POSITION))
    const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x)
    let vertexCount=0,triangles=0
    for(const id of positions){
      const {a,off}=data(id,3,5126)
      vertexCount+=a.count
      for(let j=0;j<a.count;j++)for(let k=0;k<3;k++){
        const x=bin.readFloatLE(off+(j*3+k)*4)
        assert(Number.isFinite(x))
        lo[k]=Math.min(lo[k],x);hi[k]=Math.max(hi[k],x)
      }
      if(positions.size===1)assert(near(lo,a.min)&&near(hi,a.max),f)
    }
    for(const p of mesh.primitives){
      assert.equal(p.mode,4)
      const {a,off}=data(p.indices,1,5125)
      assert.equal(a.count%3,0)
      const max=g.accessors[p.attributes.POSITION].count
      for(let j=0;j<a.count;j++)assert(bin.readUInt32LE(off+4*j)<max)
      triangles+=a.count/3
    }
    return {mesh:i,vertexCount,triangles,minM:lo,maxM:hi,sizeM:hi.map((v,i)=>v-lo[i]),centerM:hi.map((v,i)=>(v+lo[i])/2)}
  })
}
const edit=unique(catalog.resources,r=>r.representId)
const rows=[],kept=new Set()
for(const m of manifests){
  assert(/^(model|furniture)-\d+\.glb$/.test(m.file))
  const local='GLB/'+m.file
  const arr=inspect(local,m.sha256)
  assert.equal(arr.length,1)
  const g={...arr[0],file:local,sha256:m.sha256,sourceUrl:source+'assets/models/furniture/'+m.file}
  if(m.resourceId==null){preview.push({name:m.name,...g,reason:m.note});summary.preview++;continue}
  const id=m.resourceId,item=edit.get(id),r=matches[id]
  assert(r?.confirmed&&r.table==='resources'&&r.name===item.name&&r.furnitureId===item.furnitureId&&r.type===item.furnitureType&&r.resourcePath===item.resourcePath)
  assert(!kept.has(id));kept.add(id)
  assert.equal(m.sha256,item.modelSha256)
  assert.equal(g.triangles,item.triangles,m.name)
  assert(near(g.minM,item.boundsMin)&&near(g.maxM,item.boundsMax),m.name+' 外框不一致')
  const geo=master.index.byModel[id].withMeasurements||master.base.byModel[id].geometry
  r.glb={...g,flatAxes:'XYZ'.split('').filter((axis,i)=>g.sizeM[i]<=1e-5),manifestName:m.name,sourceMeshSha256:item.sourceMeshSha256,priorLevel:geo.level,priorSizeM:geo.size,collision:null}
  if(geo.level==='unknown')summary.unknownRef++
  summary.glb++;rows.push(r)
}
assert.equal(kept.size,edit.size)
for(const m of basements){
  const r=matches[m.brushId],name='地下室/'+m.file
  assert(r?.confirmed&&r.table==='brushes'&&r.furnitureId===m.furnitureId&&r.name===m.name)
  assert.equal(m.file,'basement-'+m.brushId+'.glb')
  const arr=inspect(name,m.modelSha256)
  assert.equal(arr.length,m.variants.length)
  r.basement={file:name,sha256:m.modelSha256,sourceUrl:source+'assets/models/basement/'+m.file,sizeM:m.sizeM,variants:arr.length}
  summary.basements++
  for(const v of m.variants){
    const data=arr[v.index]
    assert.equal(data.triangles,v.triangles)
    for(const a of v.anchors)assert(a.position.length===3&&a.position.every(Number.isFinite))
    variants.push({id:r.model,name:m.name,file:name,letter:v.letter,index:v.index,anchors:v.anchors.length,floor:v.floor!=null,...data})
    summary.variants++;summary.anchors+=v.anchors.length
  }
}
const list=Object.values(matches),fix=a=>a.map(n=>Number(n.toFixed(5)))
const save=(name,content)=>{
  const temp=file(name+'.'+process.pid+'.tmp')
  fs.writeFileSync(temp,content,{flag:'wx'});fs.renameSync(temp,file(name))
}
function csv(name,header,items){
  const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,s=>typeof v==='string'?"'"+s:s).replaceAll('"','""')+'"'
  const lines=[header,...items].map(a=>{assert.equal(a.length,header.length);return a.map(cell).join(',')})
  save(name,'\ufeff'+lines.join('\r\n')+'\r\n')
}
csv('36款家具模型尺寸.csv',['模型号','名称','分类','图鉴号','家具类型','家具ID','模型宽X米','模型高Y米','模型深Z米','模型中心X米','模型中心Y米','模型中心Z米','顶点数','三角面数','旧库尺寸级别','本地模型文件','资源路径','来源链接','SHA256','网格说明','原库参考尺寸（米）','游戏碰撞体'],
  rows.map(r=>{const g=r.glb;return [r.model,r.name,r.category,r.catalogId,r.type,r.furnitureId,...fix(g.sizeM),...fix(g.centerM),g.vertexCount,g.triangles,g.priorLevel,g.file,r.resourcePath,g.sourceUrl,g.sha256,g.flatAxes.length?'平面件，零厚度方向 '+g.flatAxes.join(''):'模型外框',g.priorLevel==='unknown'?'':g.priorSizeM.join(' × '),'未提供']}))
csv('全库资源对应表.csv',['模型号','名称','分类','图鉴号','家具类型','家具ID','核对结果','资源表','资源类别','资源路径（非下载地址）','实际GLB文件','挂接标签','原库行号','外部行号'],
  list.map(r=>[r.model,r.name,r.category,r.catalogId,r.type,r.furnitureId,r.status,r.table,r.kind,r.resourcePath,r.glb?.file||r.basement?.file,r.attachmentTags,r.localTableId,r.remoteTableId]))
csv('地下室144种形态.csv',['模型号','名称','形态','网格序号','附着面数量','含地板','模型宽X米','模型高Y米','模型深Z米','顶点数','三角面数','本地模型文件'],
  variants.map(r=>[r.id,r.name,r.letter,r.index,r.anchors,r.floor?'是':'否',...fix(r.sizeM),r.vertexCount,r.triangles,r.file]))
csv('差异待核.csv',['来源','模型号','名称','家具类型','家具ID','状态'],[...list.filter(r=>!r.confirmed).map(r=>['本地',r.model,r.name,r.type,r.furnitureId,r.status]),...netOnly.map(r=>['外部',r.representId,r.name,r.type,r.furnitureId,'本地没有同号记录，未加入总库'])])
const todo=list.filter(r=>r.confirmed&&r.kind==='mesh'&&!r.glb)
const priority=['模块-门','模块-墙','模块-楼梯','建筑-院墙','建筑-桥梁','建筑-连廊']
const weight=r=>priority.includes(r.category)?priority.indexOf(r.category):priority.length
todo.sort((a,b)=>weight(a)-weight(b)||a.model-b.model)
csv('待找网格的单模型.csv',['模型号','名称','分类','图鉴号','资源文件名','资源路径（仅用于定位，未取得网格）','挂接标签'],
  todo.map(r=>[r.model,r.name,r.category,r.catalogId,r.resourcePath.split('/').at(-1),r.resourcePath,r.attachmentTags]))
summary.meshPending=todo.length
summary.planar=rows.filter(r=>r.glb.flatAxes.length).length
summary.previouslyUnknown3D=rows.filter(r=>!r.glb.flatAxes.length&&r.glb.priorLevel==='unknown').length
const result={schema:'jx3.public-models.audit.v1',source,rev,summary,units:'米，模型局部 X、Y、Z；几何外框，不含游戏碰撞与通行判定',byModel:matches,preview,variants,netOnly}
save('已核验模型索引.json',JSON.stringify(result))
assert.deepEqual(read('已核验模型索引.json').summary,summary)
console.log(summary)
console.log(rows.filter(r=>[19213,19315,20864,21276,21034].includes(r.model)).map(r=>[r.model,r.name,fix(r.glb.sizeM),r.glb.triangles]))

