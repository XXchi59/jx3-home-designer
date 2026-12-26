'use strict'
// 只读 Resource Browser 已落盘的资源及按同一虚拟路径导出的归档。
// 不按文件名猜测型号，不使用声明外框拉伸或平移原始顶点。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {foliage}=require('./家具自动采集/模型导入/foliage.cjs')
const {assemble,box,error,transform,library}=require('./家具自动采集/模型导入/compound.cjs')
const {norm,read,write}=require('./家具自动采集/模型导入/editor-index.cjs')
const {root,discover}=require('./家具自动采集/模型导入/ugc.cjs')
const {sha,loadFile}=require('./家具自动采集/模型导入/input.cjs')
const {csv}=require('./家具自动采集/模型导入/report.cjs')
const {projection,round}=require('./家具自动采集/模型导入/projection.cjs')
const folder=path.join(__dirname,'家具总库','编辑器实测')
const tree=k=>/\.sr?t$/i.test(k)
const idMat=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]
function multiply(a,b){
  return a.map((_,i)=>[0,1,2,3].reduce((s,j)=>s+a[(i>>2)*4+j]*b[j*4+i%4],0))
}
function candidates(source){
  return Object.values(source.byModel).filter(p=>!p.diagram&&!p.brush&&
    (tree(p.resourcePath)||p.kind==='prefab'&&p.modelParts>0))
}
function plantReader(lib){
  const decoded=new Map(),evidence={}
  const localRoot=path.dirname(root)
  function plant(r){
    const key=norm(r.asset)
    assert(tree(key)&&key.startsWith('data/source/')&&!key.includes('..')&&!key.includes(':'),key)
    if(decoded.has(key))return decoded.get(key)
    const local=path.resolve(localRoot,r.asset.slice('data/source/'.length))
    const direct=fs.existsSync(local)&&!fs.lstatSync(local).isSymbolicLink()
    const buf=direct?loadFile(local):lib.load(r)
    assert.equal(sha(buf),r.sha256,'资源管理器版本变化，须重新核验 '+key)
    const {g,allBoundsM,cards,levels}=foliage(buf)
    const engine=lib.trees.get(r.assetId)
    const delta=error(allBoundsM,engine)
    const info={asset:r.asset,sha256:r.sha256,source:direct?'Resource Browser 本地文件':'编辑器导出归档',
      levels,cards,allBoundsM:box(allBoundsM.min,allBoundsM.max),engineBoundsM:engine,engineDeltaM:delta,
      visibleBoundsM:box(g.minM,g.maxM),triangles:g.triangles}
    evidence[key]=info
    decoded.set(key,{g,info})
    return decoded.get(key)
  }
  function model(p){
    const key=norm(p.resourcePath),r=lib.manifest[key]
    assert(r&&r.sha256===p.sha256&&r.models.includes(p.model),'资源归档关联不符 '+p.model)
    const single=tree(key)
    const parts=single?[{asset:r.asset,matrixCM:idMat,sha256:r.sha256}]:lib.compile(r).c.parts.filter(x=>x.modelPart)
    if(!parts.some(x=>tree(x.asset)))return null
    const nodes=[],ref=new Set()
    let plantParts=0,cards=0,partDeltaM=null,missingBoxes=0,engineDeltaM=null
    function visit(part,parent= idMat){
      const k=norm(part.asset)
      const m=multiply(part.matrixCM,parent)
      assert(m.length===16&&m.every(Number.isFinite)&&[3,7,11,15].every(i=>Math.abs(m[i]-idMat[i])<1e-5),'非仿射矩阵 '+k)
      if(part.members){
        assert(part.members.length&&lib.manifest[k].sha256===part.sha256,k)
        for(const child of part.members)visit(child,m)
        return
      }
      if(tree(k)){
        const rec=lib.manifest[k]
        assert(rec&&rec.sha256===part.sha256,'植被版本不符 '+k)
        const {g,info}=plant(rec)
        ref.add(k)
        plantParts++
        cards+=info.cards
        if(info.engineDeltaM!=null)engineDeltaM=Math.max(engineDeltaM||0,info.engineDeltaM)
        if(!single){
          const b=info.allBoundsM
          const transformed=transform(b.min.map(v=>v*100),b.max.map(v=>v*100),m)
          const delta=error(transformed,part.storedLocalBoundsM)
          if(delta!=null)partDeltaM=Math.max(partDeltaM||0,delta)
          else missingBoxes++
        }
        nodes.push({g,m})
      }else{
        assert(k.endsWith('.mesh'),'未处理的非植被子件 '+k)
        const rec=lib.getMesh(k)
        assert(rec?.info.checked&&part.checked&&rec.info.sha256===part.sha256,'静态部件未通过核验 '+k)
        if(part.versionCheck)assert(part.versionCheck.cachedErrorM!=null&&part.versionCheck.cachedErrorM<=.01,'静态部件版本变化 '+k)
        nodes.push({g:rec.g,m})
      }
    }
    for(const part of parts)visit(part)
    const rigidParts=nodes.length-plantParts
    const method=single?'独立植被静态顶点':rigidParts?'混合预制体静态顶点':'纯植被预制体静态顶点'
    const g=single?nodes[0].g:assemble(nodes,method)
    const bounds=box(g.minM,g.maxM)
    const original=p.localBoundsM,deltaM=error(bounds,original)
    const warnings=[]
    if(partDeltaM>.01)warnings.push('植被子件与预制体缓存边界差超 1 厘米')
    if(missingBoxes)warnings.push('部分植被无缓存边界')
    if(engineDeltaM>.001)warnings.push('多层顶点与引擎外框差超 1 毫米')
    if(deltaM>.01)warnings.push('可见顶点与原参考框差超 1 厘米')
    if(cards)warnings.push('含随视角旋转的叶片，按固定方向预览')
    const info={model:p.model,name:p.name,resourcePath:p.resourcePath,sha256:p.sha256,method,plantParts,rigidParts,
      plantPaths:[...ref],triangles:g.triangles,vertices:g.usedVertices,localBoundsM:bounds,priorBoundsM:original,priorMethod:p.method,
      deltaM,engineDeltaM,partDeltaM,missingBoxes,cards,warnings,anchorM:null,collision:null,passable:null}
    return {info,g}
  }
  return {model,evidence}
}
function collect(source,lib,store){
  const {model,evidence}=plantReader(lib),byModel={},totals={},done=new Map()
  let count=0
  for(const p of candidates(source)){
    const key=norm(p.resourcePath)
    let previous=done.get(key)
    if(!previous){
      const rec=model(p)
      if(!rec)continue
      const {g,info}=rec
      let mesh
      if(store){
        const views=Object.fromEntries(['XY','ZY','XZ'].map(k=>[k,projection(g,k,false)]))
        assert(Object.values(views).some(v=>v?.contours?.length),'无可用轮廓 '+p.model)
        mesh=store(g,views)
      }
      previous={info,mesh}
      done.set(key,previous)
    }
    const {info,mesh}=previous
    assert(p.confirmed&&p.sha256===info.sha256&&lib.manifest[key].models.includes(p.model)&&error(p.localBoundsM,info.priorBoundsM)===0,'型号证据不一致 '+p.model)
    const item=byModel[p.model]={...info,model:p.model,name:p.name,resourcePath:p.resourcePath,mesh}
    totals[item.method]=(totals[item.method]||0)+1
    if(++count%200===0)console.log('已核验植被型号',count)
  }
  const rows=Object.values(byModel)
  const stats={count,paths:done.size,resources:Object.keys(evidence).length,totals,
    originalBoxWithinCM:rows.filter(m=>m.deltaM<=.01).length,partDifferences:rows.filter(m=>m.partDeltaM>.01).length,
    singlesWithinMM:rows.filter(m=>m.method==='独立植被静态顶点'&&m.engineDeltaM!=null&&m.engineDeltaM<=.001).length,
    singleMaxM:Math.max(0,...rows.filter(m=>m.method==='独立植被静态顶点').map(m=>m.engineDeltaM)),cards:rows.filter(m=>m.cards).length}
  console.log(stats)
  return {schema:'jx3.home.plant-preview.v1',units:'m',stats,evidence,byModel}
}
function publish({stats,evidence,byModel,schema,units}){
  const data={}
  for(const [k,{mesh,...info}] of Object.entries(byModel))data[k]={...info,pack:mesh.pack,slot:mesh.slot}
  write('植被灰模补充.json',JSON.stringify({schema,units,stats,byModel:data,evidence}),folder)
  const rows=[['型号','名称','灰模依据','静态宽 m','静态高 m','静态深 m','中心 X m','中心 Y m','中心 Z m','植被部件','其他网格','三角面','原框依据','原宽 m','原高 m','原深 m','静态与原框最大差 m','多层顶点与引擎最大差 m','植被子件与缓存最大差 m','待复核原因','资源管理器路径']]
  for(const v of Object.values(data))rows.push([v.model,v.name,v.method,...v.localBoundsM.sizeM,...v.localBoundsM.centerM,v.plantParts,v.rigidParts,v.triangles,
    v.priorMethod,...v.priorBoundsM.sizeM,v.deltaM,v.engineDeltaM,v.partDeltaM,v.warnings.join('、'),v.resourcePath])
  write('植被灰模核对.csv',csv(rows),folder)
}
module.exports={collect,publish,plantReader,candidates}
if(require.main===module)collect(read(path.join(folder,'蓝图模型索引.json')),library(discover().files))
