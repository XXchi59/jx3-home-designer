'use strict'
// 仅处理官方资源管理器已导出的原始主网格。按完整路径匹配，材质和 LOD 不计为新型号。
const fs=require('node:fs'),path=require('node:path')
const {sha,loadFile,reference}=require('./input.cjs')
const {hsem}=require('./readers.cjs')
const {csv}=require('./report.cjs')
const archive=require('./archive-models.cjs')
const root=path.resolve(__dirname,'../../../编辑器/mydata/client/data/UGC/IDE/source/Home')
const norm=s=>s.normalize('NFC').replaceAll('\\','/').toLowerCase()
const keyOf=p=>'data/source/home/'+norm(p)
function discover(folder=root){
  const files=new Map(),other=[]
  const report={primary:0,lod:0,links:0,files,other}
  function walk(dir){
    for(const f of fs.readdirSync(dir,{withFileTypes:true})){
      const file=path.join(dir,f.name)
      if(f.isSymbolicLink()){report.links++;continue}
      if(f.isDirectory()){walk(file);continue}
      if(!f.isFile()||!f.name.toLowerCase().endsWith('.mesh'))continue
      if(/_lod\d+\.mesh$/i.test(f.name)){report.lod++;continue}
      const rel=path.relative(folder,file).replaceAll('\\','/')
      const key=keyOf(rel)
      if(files.has(key)){files.set(key,null);continue}
      files.set(key,{file,rel})
      report.primary++
    }
  }
  if(fs.existsSync(folder)&&!fs.lstatSync(folder).isSymbolicLink())walk(folder)
  if(folder===root){
    const manifest=archive.readIf(path.join(archive.out,'归档记录.json'))
    if(manifest?.source===archive.source)for(const [key,r] of Object.entries(manifest.byPath)){
      if(r.kind!=='mesh'||r.basis==='仅图鉴路径候选'||r.basis?.startsWith('部件')||r.basis?.includes('笔刷')||
         !key.startsWith('data/source/home/')||key!==norm(r.asset)||key.includes('..'))continue
      const file=path.join(archive.out,r.asset)
      if(!fs.existsSync(file))continue
      const prior=files.get(key)
      if(prior)prior.copy={file,...r}
      else if(!files.has(key)){
        files.set(key,{file,rel:r.asset,archive:r})
        report.primary++
      }
    }
  }
  return report
}
function flags(file){
  const p=file+'.ini'
  if(!fs.existsSync(p))return null
  const stat=fs.lstatSync(p)
  if(!stat.isFile()||stat.size>1e6||stat.isSymbolicLink())return null
  const b=fs.readFileSync(p),text=b.toString(b[0]===255&&b[1]===254?'utf16le':'utf8')
  const values={}
  let section=''
  for(const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)){
    const s=/^\[([^\]]+)\]/.exec(line)
    if(s){section=s[1];continue}
    const pair=/^(bAutoProduceObstacle|bLogicObstacle|bCollisionOnly|bObstacleCamera|bContactable|LodCount|Lod0_SubCount)\s*=\s*(\d+)$/.exec(line.trim())
    if(pair&&/^(Display|DisplaySubInfo|DisplaySub-Lod0-Sub\d+)$/.test(section))(values[section]??={})[pair[1]]=Number(pair[2])
  }
  return Object.keys(values).length?values:null
}
function verifySample(file,lookup,source){
  const g=lookup.ids.get(19213)
  if(!g?.sample||!file)throw Error('缺少门8米·二原始对照文件')
  const b=loadFile(file),hash=sha(b)
  const ref=reference(g,source).geometry
  if(hash!==g.sample.glb.sourceMeshSha256)throw Error('19213 的原始文件指纹不匹配')
  const geom=hsem(b)
  const errorM=Math.max(...['minM','maxM'].flatMap(k=>geom[k].map((v,i)=>Math.abs(v-ref[k][i]))))
  if(geom.usedVertices!==248||geom.triangles!==192||errorM>.001)throw Error('19213 的几何控制值不符')
  return {model:19213,sha256:hash,format:geom.format,unitsPerM:geom.unitsPerM,usedVertices:geom.usedVertices,triangles:geom.triangles,maxBoundaryDifferenceM:errorM}
}
function crossCheck(evidence,key,g,digest,data){
  const r=evidence[key]
  if(!r||r.sha256!==digest||r.bytes!==data.length||!Number.isSafeInteger(r.assetId)||
      !g.members.every(m=>r.ids?.includes(m.model)))return null
  const geom=hsem(data)
  if(r.triangles!==geom.triangles||r.vertexCount!==geom.vertexCount)throw Error('编辑器复算的顶点或面数不符')
  const diff=Math.max(...['minM','maxM'].flatMap(k=>geom[k].map((n,i)=>Math.abs(n-r[k][i]))))
  if(!Number.isFinite(diff))throw Error('编辑器外框无效')
  if(diff>.001&&geom.usedVertices===geom.vertexCount)throw Error('编辑器复算的边界不符')
  return {assetId:r.assetId<900000000?r.assetId:null,jobId:r.assetId>=900000000?r.assetId:undefined,
    log:r.log,vertexCount:r.vertexCount,source:r.positionSource,maxErrorM:diff}
}
function register(folder,lookup,source,notify){
  const found=discover(folder),{primary,lod,links,files}=found
  const info={primary,lod,links,matched:0,unmapped:0,calibration:null}
  if(!files.size)return info
  const proof=path.join(__dirname,'编辑器核验','文件头交叉核对.json')
  const evidence=folder===root&&fs.existsSync(proof)?JSON.parse(fs.readFileSync(proof,'utf8')).byPath:{}
  try{info.calibration=verifySample(files.get(lookup.ids.get(19213)?.key)?.file,lookup,source)}
  catch(e){info.calibrationError=e.message}
  for(const [key,entry] of files){
    const g=lookup.groups.get(key)
    if(!entry){notify(key,'冲突','存在大小写或规范化后同名的文件',g);continue}
    const {file,rel}=entry,label=entry.archive?'模型编辑器导出/'+rel:'data/UGC/IDE/source/Home/'+rel
    if(!g){info.unmapped++;notify(label,'未关联','无独立家具完整路径，保留文件，不按短名推断');continue}
    info.matched++
    try{
      const data=loadFile(file),digest=sha(data)
      const proofFile=entry.copy||entry.archive
      if(proofFile&&(proofFile.sha256!==digest||proofFile.bytes!==data.length||
         !g.members.every(m=>proofFile.models.includes(m.model))||
         entry.copy&&sha(loadFile(entry.copy.file))!==digest))throw Error('模型编辑器归档与文件内容或编号不符')
      const checked=crossCheck(evidence,key,g,digest,data)
      const same=lookup.digests.get(digest)
      const sharedWith=same&&same!==g?same.sample?.model:null
      // 只放行编辑器独立写出、路径和索引均已核实且另有相同样本的同形文件。
      if(same&&same!==g&&!(sharedWith&&checked&&(checked.log||proofFile)&&checked.maxErrorM<=.001&&
          same.sample.glb.sourceMeshSha256===digest&&files.get(same.key)&&
          sha(loadFile(files.get(same.key).file))===digest))throw Error('与另一参考型号指纹相同，尚无完整的独立导出证据')
      if(g.incoming.some(f=>f.digest!==digest)){
        g.issue='手工导入和 UGC 文件不一致'
        notify(label,'冲突',g.issue,g,digest);continue
      }
      g.incoming.unshift({file,label,match:entry.archive?'模型编辑器完整路径':'编辑器 UGC 完整路径',digest,ugc:{
        source:entry.archive?archive.source:'QSeasunEditor/HttpFile',bytes:data.length,referenceVerified:digest===g.sample?.glb.sourceMeshSha256,
        checked,sharedWith,independentCopy:!!entry.copy,
        controlPassed:!!info.calibration,flags:flags(file)}})
    }catch(e){notify(label,'拒收',e.message,g);g.issue=e.message}
  }
  return info
}
function summaryRows(data){
  const rows=[['型号','名称','类别','宽 m','高 m','深 m','有效顶点','三角形','网格格式','门洞宽 m','门洞高 m','门洞底高 m','自动障碍标志','LOD0 逻辑障碍标志','复核','三视图文件','UGC 文件']]
  for(const m of Object.values(data.byModel)){
    if(!m.ugc)continue
    const f=m.ugc.flags||{}
    const logic=Object.keys(f).filter(k=>k.startsWith('DisplaySub-Lod0-')).map(k=>f[k]?.bLogicObstacle??'?')
    rows.push([m.model,m.name,m.category,...m.sizeM,m.usedVertices,m.triangles,m.format,m.opening?.widthM,m.opening?.heightM,
      m.opening?.bottomFromFrameM,f.Display?.bAutoProduceObstacle,logic.join(' '),m.review.join('、'),m.diagram,m.origin])
  }
  return csv(rows)
}
module.exports={root,discover,register,summaryRows,verifySample,flags,crossCheck}
