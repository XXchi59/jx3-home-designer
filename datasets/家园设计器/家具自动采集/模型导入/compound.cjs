'use strict'
// All returned lengths are in metres. Editor matrices act on row vectors, in centimetres.
const fs=require('node:fs'),path=require('node:path')
const {dir,read,norm}=require('./editor-index.cjs')
const {out,readIf}=require('./archive-models.cjs')
const {sha,loadFile}=require('./input.cjs')
const {hsem}=require('./readers.cjs')
const {round,analyze}=require('./projection.cjs')
const {diagram,csv}=require('./report.cjs')
const dec=new TextDecoder('gb18030',{fatal:true})
const I=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],zero=[0,0,0]
function expect(test,msg){if(!test)throw Error(msg)}
function vec(v,n=3){
  expect(Array.isArray(v)&&v.length===n&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1e8),'无效坐标 '+JSON.stringify(v))
  return v
}
function box(min,max){
  vec(min);vec(max)
  expect(min.every((v,i)=>v<=max[i]),'最小值大于最大值 '+[min,max])
  return {min:min.map(round),max:max.map(round),sizeM:max.map((v,j)=>round(v-min[j])),centerM:max.map((v,j)=>round((min[j]+v)/2))}
}
function cm(a,b,shift=zero){
  const f=x=>vec(x).map((v,i)=>(v-shift[i])/100)
  return box(f(a),f(b))
}
function merge(list){
  if(!list.length)return null
  return box(zero.map((_,i)=>Math.min(...list.map(a=>a.min[i]))),zero.map((_,i)=>Math.max(...list.map(a=>a.max[i]))))
}
function error(a,b){
  if(!a||!b)return null
  return round(Math.max(...['min','max'].flatMap(k=>a[k].map((n,i)=>Math.abs(n-b[k][i])))))
}
function product(a,b){
  return a.map((_,i)=>{let v=0;for(let k=0;k<4;k++)v+=a[i-i%4+k]*b[k*4+i%4];return v})
}
function transform(lo,hi,m){
  vec(lo);vec(hi);vec(m,16)
  const p=Array.from({length:8},(_,i)=>{
    const x=i&1?hi[0]:lo[0],y=i&2?hi[1]:lo[1],z=i&4?hi[2]:lo[2]
    return zero.map((_,k)=>(x*m[k]+y*m[4+k]+z*m[8+k]+m[12+k])/100)
  })
  return box(zero.map((_,i)=>Math.min(...p.map(v=>v[i]))),zero.map((_,i)=>Math.max(...p.map(v=>v[i]))))
}
function matrix(t,s,q){
  vec(t);vec(s);vec(q,4)
  const n=Math.hypot(...q)
  expect(n>1e-8,'零四元数')
  const [x,y,z,w]=q.map(v=>v/n)
  return [1-2*y*y-2*z*z,2*(x*y+w*z),2*(x*z-w*y),0,
          2*(x*y-w*z),1-2*x*x-2*z*z,2*(y*z+w*x),0,
          2*(x*z+w*y),2*(y*z-w*x),1-2*x*x-2*y*y,0,...t,1].map((v,j)=>j<12?v*s[j>>2]:v)
}
function prefab(b,asset){
  const a=JSON.parse(dec.decode(b)).prefab,root=vec(a.comBasic.actorLocalMatrix,16)
  expect(root.every((v,i)=>i>=12&&i<15||Math.abs(v-I[i])<1e-6),'根节点非平移变换')
  const t=root.slice(12,15),bb=a.comGroupBBox,declared=cm(bb.BBoxMin,bb.BBoxMax,t)
  const parts=[],types={},boxes=[],recorded=[],render=[],review=[]
  function walk(actor,parent,level){
    expect(level<16,'嵌套过深')
    const e=actor.comGroup?.elements
    if(!e)return
    const children=Object.values(e).filter(o=>o?.comBasic)
    expect(children.length===e.count,'子件数量不符')
    for(const v of children){
      const kind=v._tableType
      if(kind==='Icon')continue
      types[kind]=(types[kind]||0)+1
      const c=v.comBasic,m=product(vec(c.actorLocalMatrix,16),parent)
      const p=(v.comRender?.actorModel||v.comSpeedTree?.actorModel||'').replaceAll('\\','/')
      const r=c.actorBoundBoxMin&&c.actorBoundBoxMax?cm(c.actorBoundBoxMin,c.actorBoundBoxMax,t):null
      const d={kind,asset:p||null,matrixCM:m,storedLocalBoundsM:r}
      if(v.comHouseModelBox){
        const h=v.comHouseModelBox
        d.boundsM=transform(h.Min,h.Max,m)
        boxes.push(d.boundsM)
        if(r)recorded.push(r)
      }
      if((kind==='NPC'||kind==='SpeedTree')&&p&&!norm(p).includes('/selectbox')){
        d.modelPart=true
        if(r)render.push(r)
      }
      parts.push(d)
      walk(v,m,level+1)
    }
  }
  walk(a,I,0)
  const house=merge(boxes),stored=recorded.length===boxes.length?merge(recorded):null
  const pathInside=a.comPrefab?.prefabFile||null
  if(pathInside&&norm(pathInside)!==norm(asset))review.push('资源内部另存路径与目录不同')
  if(!house)review.push('无家园模型框')
  if(error(house,stored)>.001)review.push('家园模型框与缓存边界差超1毫米')
  if(house&&!stored)review.push('缺少家园模型框缓存，保留矩阵计算值')
  return {type:'prefab',parts,types,review,pathInside,rootTranslationM:t.map(v=>v/100),declaredBoundsM:declared,
    houseBoundsM:house,storedHouseBoundsM:stored,houseErrorM:error(house,stored),componentBoundsM:merge(render)}
}
function group(b){
  const sections=new Map(),parts=[],review=[]
  let cur=null
  for(const line of dec.decode(b).split(/\r?\n/)){
    const h=/^\[([^\]]+)\]$/.exec(line.trim())
    if(h){cur={};expect(!sections.has(h[1]),'重复节');sections.set(h[1],cur);continue}
    const i=line.indexOf('=')
    if(cur&&i>0)cur[line.slice(0,i).trim()]=line.slice(i+1).trim()
  }
  const numbers=(x,n=3)=>vec(x.split(',').map(v=>v.trim()?Number(v):NaN),n)
  const p=sections.get('placementBox'),placement=p?cm(numbers(p.LocalBBoxvMin),numbers(p.LocalBBoxvMax)):null
  if(!placement)review.push('无原始放置框，仅提供部件合成结果')
  for(const [id,v] of sections){
    if(/^group\d+$/i.test(id))expect(!v.Translation&&!v.Rotation&&!v.Scaling,'层含额外变换')
    if(!/^model\d+$/i.test(id))continue
    const lo=numbers(v.LocalBBoxvMin),hi=numbers(v.LocalBBoxvMax)
    const t=numbers(v.Translation),s=numbers(v.Scaling),q=numbers(v.Rotation,4),m=matrix(t,s,q)
    parts.push({id,kind:'Model',group:v.AnchorGroup||null,asset:v.MeshName.replaceAll('\\','/'),modelPart:true,
      translationM:t.map(x=>x/100),scaling:s,rotationXYZW:q,matrixCM:m,originalBoundsM:cm(lo,hi),boundsM:transform(lo,hi,m)})
  }
  expect(parts.length,'无房屋子件')
  const componentBoundsM=merge(parts.map(o=>o.boundsM))
  return {type:'group',parts,types:{Model:parts.length},review,placementBoundsM:placement,componentBoundsM,
    placementVsComponentsM:error(placement,componentBoundsM)}
}
function vegetation(b,r,trees){
  const engine=trees.get(r.assetId)||null
  let declared=null
  if(r.kind==='srt'&&b.toString('ascii',0,10)==='SRT 07.0.0'){
    const [x,y,z,X,Y,Z]=Array.from({length:6},(_,i)=>b.readFloatLE(20+i*4))
    declared=cm([-X,y,-Z],[-x,Y,-z])
  }
  expect(engine||declared,'缺少植被外框')
  return {type:r.kind,review:engine?[]:['未取得引擎外框'],engineBoundsM:engine,declaredBoundsM:declared,
    headerVsEngineM:error(engine,declared)}
}
function treeLog(file){
  const trees=new Map()
  if(fs.existsSync(file))for(const row of fs.readFileSync(file,'utf8').trim().split(/\r?\n/)){
    const [id,...nums]=row.split('\t').map(Number)
    if(!Number.isSafeInteger(id)||nums.length!==6||!nums.every(Number.isFinite)||nums.slice(0,3).some((v,i)=>v>=nums[i+3]))continue
    trees.set(id,cm(nums.slice(0,3),nums.slice(3)))
  }
  return trees
}
module.exports={box,cm,merge,error,transform,matrix,prefab,group,vegetation,treeLog}

// Assemble only transforms supplied by the editor. Index lists never count as geometry.
function assemble(nodes,format){
  const nv=nodes.reduce((s,{g})=>s+g.vertexCount,0),nt=nodes.reduce((s,{g})=>s+g.triangles,0)
  if(!nv)return null
  expect(nv<=5000000&&nt<=7000000,'装配件过大')
  const xyz=new Float64Array(nv*3),indices=new Uint32Array(nt*3)
  let start=0,offset=0,used=0
  const minM=[Infinity,Infinity,Infinity],maxM=minM.map(n=>-n)
  for(const {g,m} of nodes){
    const s=g.xyz
    for(let i=0;i<s.length;i+=3){
      for(let j=0;j<3;j++)xyz[start*3+i+j]=s[i]*m[j]+s[i+1]*m[4+j]+s[i+2]*m[8+j]+m[12+j]/100
    }
    for(const n of g.indices){
      const q=n+start
      indices[offset++]=q
      for(let j=0;j<3;j++){
        const v=xyz[q*3+j]
        if(v<minM[j])minM[j]=v
        if(v>maxM[j])maxM[j]=v
      }
    }
    used+=g.usedVertices
    start+=g.vertexCount
  }
  const {sizeM,centerM}=box(minM,maxM)
  return {format,unitsPerM:100,vertexCount:nv,usedVertices:used,triangles:nt,minM,maxM,sizeM,centerM,xyz,indices}
}
function mdl(b,asset){
  const meshes=[]
  for(const line of dec.decode(b).split(/\r?\n/)){
    const m=/^(.+?\.mesh)(?:\s|$)/i.exec(line.trim())
    if(!m)continue
    const name=m[1].replaceAll('\\','/').replace(/^\/+/,'')
    const file=/^data\/source\//i.test(name)?name:path.posix.dirname(asset)+'/'+name
    expect(!file.includes('..')&&!/[<>:*?"|\t]/.test(file)&&/^data\/source\//i.test(file),'异常 MDL 引用')
    meshes.push({kind:'MDL mesh',asset:file,matrixCM:I,modelPart:true})
  }
  return meshes
}
function library(files){
  const manifest=read(path.join(out,'归档记录.json')).byPath
  const validation=read(path.join(dir,'文件头交叉核对.json'))
  const proof=validation.byPath
  const rejected=new Map(validation.errors)
  const trees=treeLog(path.join(dir,'植被引擎外框.tsv'))
  const treePaths=read(path.join(dir,'植被引擎路径.json')).byJob
  for(const id of trees.keys()){
    const t=treePaths[id],file=manifest[norm(t?.asset)]
    expect(t&&file?.assetId===id&&file.sha256===t.sha256,'植被外框与导出文件不符 '+id)
  }
  const refs=readIf(path.join(dir,'部件引用.json'))?.parts||[]
  const auxiliary=readIf(path.join(dir,'附属引用.json'))?.parts||[]
  const editorIds=new Map([...refs,...auxiliary].map(r=>[norm(r.asset),r.editorId]))
  const cache=new Map(),parts={},errors=new Map()
  function load(r){
    const k=norm(r.asset)
    expect(/^data\/source\//.test(k)&&!k.includes('..')&&!k.includes(':'),'非法路径')
    const b=loadFile(path.join(out,r.asset))
    expect(sha(b)===r.sha256&&b.length===r.bytes,'归档指纹失配 '+r.asset)
    return b
  }
  function mesh(key){
    if(cache.has(key))return cache.get(key)
    if(rejected.has(key))throw Error('编辑器文件头未通过 '+rejected.get(key))
    const r=manifest[key],u=files.get(key),p=proof[key]
    if(!r&&!u)return null
    const b=r?load(r):loadFile(u.file),hash=r?r.sha256:sha(b)
    const checked=p?.sha256===hash&&p.bytes===b.length
    expect(checked,'缺少与文件指纹匹配的编辑器复算记录')
    const geom=hsem(b,{positionCheck:checked})
    const boundsM=box(geom.minM,geom.maxM)
    const diff=checked?error(boundsM,box(p.minM,p.maxM)):null
    if(checked)expect(p.vertexCount===geom.vertexCount&&p.triangles===geom.triangles&&diff<=.001,'部件复算结果不符 '+key)
    if(geom.shortNormals||r?.indexedBytes)expect(checked&&diff<=.001,'异常法线或版本变化的网格须经独立复算')
    const info={asset:r?.asset||'data/source/Home/'+u.rel,sha256:hash,editorId:p?.editorId??r?.editorId??editorIds.get(key)??null,
      kind:'mesh',boundsM,vertices:geom.usedVertices,triangles:geom.triangles,checked:!!checked,maxErrorM:diff,shortNormals:geom.shortNormals||0,
      bytes:b.length,indexedBytes:r?.indexedBytes??b.length}
    parts[key]=info
    const value={g:geom,info}
    if(cache.size>384)cache.delete(cache.keys().next().value)
    cache.set(key,value)
    return value
  }
  function getMesh(k){
    if(errors.has(k))return null
    try{
      const v=mesh(k)
      if(!v)errors.set(k,'部件原文件未取得')
      return v
    }catch(e){errors.set(k,e.message);return null}
  }
  function plant(r){
    const k=norm(r.asset),c=vegetation(load(r),r,trees)
    parts[k]={asset:r.asset,sha256:r.sha256,kind:r.kind,boundsM:c.engineBoundsM||c.declaredBoundsM,engine:!!c.engineBoundsM,
      editorId:r.assetId<900000000?r.assetId:editorIds.get(k)??null,declaredBoundsM:c.declaredBoundsM}
    return c
  }
  function compile(r){
    const b=load(r),c=r.kind==='group'?group(b):prefab(b,r.asset)
    const nodes=[],geom=c.parts.filter(p=>p.modelPart)
    let complete=geom.length>0,missing=0
    function visit(p,parent,depth){
      const k=norm(p.asset),file=manifest[k],m=product(p.matrixCM,parent)
      if(k.endsWith('.mesh')){
        const v=getMesh(k)
        if(v){
          if(v.info.indexedBytes!==v.info.bytes){
            const bounds=v.info.boundsM
            const recomputed=transform(bounds.min.map(n=>n*100),bounds.max.map(n=>n*100),m)
            p.versionCheck={bytes:v.info.bytes,indexedBytes:v.info.indexedBytes,cachedErrorM:error(recomputed,p.storedLocalBoundsM||p.boundsM)}
            c.review.push('部件与旧索引字节数不同，详见明细')
            if(p.versionCheck.cachedErrorM==null||p.versionCheck.cachedErrorM>.01)complete=false
          }
          nodes.push({m,g:v.g})
          p.sha256=v.info.sha256
          p.checked=v.info.checked
          return
        }
        missing++
      }else if(k.endsWith('.mdl')&&file&&depth===0){
        p.sha256=file.sha256
        p.members=mdl(load(file),file.asset)
        if(!p.members.length)complete=false
        c.bindPose=true
        for(const child of p.members)visit(child,m,depth+1)
        return
      }else if(k.endsWith('.group')&&file&&depth===0){
        p.sha256=file.sha256
        const sub=group(load(file))
        p.members=sub.parts
        p.placementBoundsM=sub.placementBoundsM
        for(const child of sub.parts)visit(child,m,depth+1)
        return
      }else if(file){
        p.sha256=file.sha256
        if(file.kind==='srt'&&load(file).toString('ascii',0,10)==='SRT 07.0.0'){
          const header=plant(file).declaredBoundsM
          if(header)p.transformedHeaderM=transform(header.min.map(v=>v*100),header.max.map(v=>v*100),m)
        }
      }
      complete=false
    }
    for(const p of geom)visit(p,I,0)
    if(c.bindPose)c.review.push('含动画模型，仅按原始网格静态姿势参考')
    const g=complete?assemble(nodes,r.kind==='group'?'Group / Mesh':'Prefab / Mesh'):null
    if(missing)c.review.push('部分静态子件待核验')
    if(!geom.length)c.review.push('仅有特效或灯光及辅助框，无实体网格')
    if(c.placementVsComponentsM>.01)c.review.push('放置框与部件并框差超1厘米')
    c.staticBoundsM=g?box(g.minM,g.maxM):null
    c.staticVsDeclaredM=error(c.staticBoundsM,c.declaredBoundsM||c.placementBoundsM)
    c.staticParts=nodes.length
    c.modelParts=geom.length
    c.staticComplete=!!g
    if(g&&c.staticVsDeclaredM>.01)c.review.push('静态网格与原声明框差超1厘米')
    return {c,g}
  }
  return {manifest,refs,parts,errors,compile,plant,getMesh,load,trees}
}
function exporter(folder,write,files){
  const lib=library(files),rel=file=>path.relative(folder,file).replaceAll('\\','/')
  const sub=path.join(__dirname,'结果','整件')
  fs.mkdirSync(sub,{recursive:true})
  function publish(item,r,c,g){
    const id=item.model,k=norm(r.asset),review=[...c.review]
    expect(r.models.includes(id)&&lib.manifest[k]===r,'归档错配 '+id)
    const candidate=r.basis==='仅图鉴路径候选'
    if(candidate)review.unshift('仅图鉴路径，编号关系待交叉确认')
    const {parts,...meta}=c
    const bounds=g?box(g.minM,g.maxM):c.engineBoundsM||c.placementBoundsM||c.declaredBoundsM||c.componentBoundsM
    expect(bounds&&bounds.sizeM.some(v=>v>0),'无整件尺寸 '+id)
    const method=g?(r.kind==='mesh'?'主网格顶点':r.kind==='group'?'房屋静态子件顶点':c.bindPose?'动画模型静态姿势':'预制体静态子件顶点'):
      c.engineBoundsM?'植被引擎外框':c.placementBoundsM?'房屋放置框':c.type==='group'?'部件变换并框':c.type==='srt'?'植被文件声明框':
      !c.modelParts?'特效或灯光辅助框':'预制体声明外框'
    const rec={...meta,method,resourcePath:r.asset,sha256:r.sha256,review,candidate,partCount:parts?.length??0,
      origin:rel(path.join(out,r.asset)),jobId:r.assetId>=900000000?r.assetId:undefined,
      localBoundsM:bounds,measuredM:bounds.sizeM,centerM:bounds.centerM}
    const detail=path.join(sub,id+'.json')
    rec.detail=rel(detail)
    let geometry=null
    if(g){
      geometry=analyze(g)
      Object.assign(rec,{triangles:g.triangles,vertices:g.usedVertices,flatAxes:geometry.flatAxes})
      const svg=path.join(sub,id+'.svg')
      write(svg,diagram({model:id,name:item.name,sizeM:bounds.sizeM,centerM:bounds.centerM,review},geometry))
      rec.diagram=rel(svg)
    }
    write(detail,JSON.stringify({model:id,name:item.name,...rec,parts,geometry}))
    return rec
  }
  function one(item,r){
    if(r.kind==='prefab'||r.kind==='group'){
      const {c,g}=lib.compile(r)
      return publish(item,r,c,g)
    }
    if(r.kind==='mesh'){
      const v=lib.getMesh(norm(r.asset))
      expect(v,'候选网格未核实 '+r.asset)
      return publish(item,r,{type:'mesh',review:[],positionCheck:v.info},v.g)
    }
    return publish(item,r,lib.plant(r),null)
  }
  function brush(item,m,link,byModel){
    const id=item.model,k=norm(m.resourcePath),units=[],review=[]
    const paint=k.endsWith('.jsonins')
    const direct=m.kind==='customBrushes'
    const paths=direct?(paint?[]:[m.resourcePath]):lib.refs.filter(x=>x.brushes.includes(id)).map(x=>x.asset)
    for(const asset of paths){
      const key=norm(asset),file=lib.manifest[key]
      if(!lib.parts[key]&&key.endsWith('.mesh'))lib.getMesh(key)
      if(!lib.parts[key]&&file&&['st','srt'].includes(file.kind))lib.plant(file)
      const v=lib.parts[key]
      if(!v){review.push('笔刷部件未测 '+asset);continue}
      units.push({...v,basis:direct?'资源表直接指定':'编辑器索引基名一致，组合规则未核'})
    }
    const match=link?.match&&byModel[link.match]
    if(link&&!match)review.push('原关联单件待复核')
    if(match&&!units.some(x=>norm(x.asset)===norm(match.resourcePath)))review.push('关联单件与索引部件不同')
    if(!paint&&!units.length)review.push('无可测单元')
    return {mode:paint?'地表材质':direct?'散布笔刷':'连排笔刷',unitCount:units.length,units,review,
      linkedModel:match?.model||null,linkedUnitM:match?.measuredM||null,socketCount:link?.socketCount??null,
      related:link?.related||[],relationship:link?.relationship||null,brushModeCount:item.catalogExtra?.nBrushModeCnt??null}
  }
  function finish(){
    const parts=Object.values(lib.parts),errors=[...lib.errors],meshes=parts.filter(p=>p.kind==='mesh')
    const stats={partPaths:parts.length,partMeshes:meshes.length,partChecks:meshes.filter(p=>p.checked).length,partErrors:errors.length,
      partShortNormals:meshes.filter(p=>p.shortNormals).length,partVersionChanges:meshes.filter(p=>p.bytes!==p.indexedBytes).length}
    write(path.join(folder,'部件核验.json'),JSON.stringify({units:'m',stats,errors,byPath:lib.parts}))
    write(path.join(folder,'部件待核.csv'),csv([['部件资源路径','原因','涉及型号'],...errors.map(([k,v])=>[k,v,lib.manifest[k]?.models.join(' ')])]))
    write(path.join(folder,'部件网格核对.csv'),csv([['部件资源路径','编辑器索引 ID','宽 m','高 m','深 m','参与顶点','面数','最大边界差 m','短法线数','原索引字节数变化前','文件大小','SHA256'],
      ...meshes.map(p=>[p.asset,p.editorId,...p.boundsM.sizeM,p.vertices,p.triangles,p.maxErrorM,p.shortNormals,p.indexedBytes===p.bytes?null:p.indexedBytes,p.bytes,p.sha256])]))
    return stats
  }
  return {one,brush,finish,lib}
}
Object.assign(module.exports,{assemble,library,exporter,mdl})
