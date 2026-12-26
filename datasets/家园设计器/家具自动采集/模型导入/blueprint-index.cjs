'use strict'
const fs=require('node:fs'),path=require('node:path')
const {read,dir,indexFile,norm}=require('./editor-index.cjs')
const {csv}=require('./report.cjs')
const {discover,root}=require('./ugc.cjs')
const {box,exporter}=require('./compound.cjs')
const {round}=require('./projection.cjs')
const blank=[null,null,null],triple=(title)=>['宽','高','深'].map(k=>title+k+' m')
function publish(folder,write,plan){
  const db=read(path.join(folder,'模型实测候选.json'))
  const master=read(path.resolve(__dirname,'../../家具总库/家具总库.json')),source=read(indexFile)
  const old=new Set(db.retainedIds.map(Number)),files=discover(root).files
  const tasks=new Map(plan.tasks.flatMap(t=>t.models.map(id=>[id,t])))
  const {lib,one,brush,finish}=exporter(folder,write,files)
  const byModel={},states={},items=Object.values(master.base.byModel),brushes=[]
  const stats={total:items.length,states,checked:0,newAxes:0,confirmedAxes:0,allThreeAxesIncludingReferences:0,noAxes:0,
    withBounds:0,confirmedWithBounds:0,staticGeometry:0,diagrams:0,declaredOnly:0,effectsOnly:0,houseBoxes:0,houseChecks:0,
    placementBoxes:0,groupChecks:0,trees:0,candidates:0,brushes:0,brushesWithUnits:0,brushUnits:0,materials:0,review:0,unresolved:0}
  const posRows=[['型号','名称','类型','尺寸依据',...triple('蓝图参考'),...triple('原声明'),...triple('家园模型框'),...triple('房屋放置框'),...triple('子件并框'),'静态子件数','家园框缓存边界差 m','放置框与子件并框边界差 m','静态网格与声明或放置框边界差 m','复核','明细文件']]
  const brushRows=[['型号','名称','类型','单元数量','已有单件关联','原关联说明','原单件挂点数','相关编号','资源路径','复核']]
  const rooms=read(path.join(path.dirname(indexFile),'basement_models.json')).resources
  const roomRows=[['笔刷型号','名称','形态','参考挂点数','当前网格面数','公开参考面数',...triple('当前'),...triple('公开参考'),'最大尺寸差 m','原文件指纹一致','网格路径','参考包']]
  stats.brushReverseReview=0
  stats.basementVariants=0
  const unitRows=[['笔刷型号','名称','关联依据','类型',...triple('单元'),'单元资源路径','单元 SHA256']]
  const treeRows=[['型号','名称','类型',...triple('引擎'),...triple('文件声明'),'最大边界差 m','资源路径','SHA256']]
  const axes=[['型号','名称','类型','原缺轴','参考长度 m','数据来源','编号关系','复核']]
  for(const item of items){
    const {model:id,category,name,catalogId}=item,m=source.byModel[id],t=tasks.get(id),u=db.byModel[id]
    if(!m||name!==m.name||catalogId!==m.catalogId)throw Error('编号未对齐 '+id)
    const k=norm(m.resourcePath)
    const a=master.index.byModel[id]?.withMeasurements||item.geometry
    const prior=a?.size||blank
    const found=!!(u?.ugc?.controlPassed&&norm(u.resourcePath)===k&&!old.has(id))
    const picture=!k&&item.preview?.includes('/std/')?norm(decodeURIComponent(item.preview.split('/std/').pop().replace(/\.png$/i,''))):''
    const r=lib.manifest[k||picture]
    const kind=m.kind||r?.kind||'unknown',confirmed=!!m.confirmed,ref=m.glb
    const record={model:id,catalogId,name,category,kind,resourcePath:m.resourcePath||null,confirmed,
      editorId:t?.assetId??null,measuredM:null,localBoundsM:null,centerM:null,priorM:prior,priorSource:a?.source||null,priorLevel:a?.level||null,
      scale:item.scale,independentReferenceM:ref?.sizeM||null,review:[],anchorM:null,collision:null,passable:null,
      priorOffsetM:a?.offset||null,priorConflict:!!a?.conflict,attachmentTags:m.attachmentTags||null,
      sockets:(master.base.measurement?.anchors?.[id]||[]).filter(x=>x.verified).map(({path,type,index,posM,quat,childModels,sources})=>({path,type,index,posM,quat,childModels,sources}))}
    if(byModel[id])throw Error('重复编号 '+id)
    byModel[id]=record
    if(kind==='brushes'||kind==='customBrushes'){brushes.push(item);continue}
    if(found){
      const proof=u.ugc.checked
      if(proof&&proof.maxErrorM<=.001)stats.checked++
      const bounds=box(u.rawBoundsM.min,u.rawBoundsM.max)
      Object.assign(record,{sha256:u.sha256,diagram:u.diagram,detail:u.detail,opening:u.opening,openingPlane:u.openingPlane,
        vertices:u.usedVertices,triangles:u.triangles,editorCheck:proof||null,review:[...u.review],flatAxes:u.flatAxes,
        state:'主网格已测',method:'主网格顶点',measuredM:u.sizeM,localBoundsM:bounds,centerM:bounds.centerM,origin:u.origin})
    }else if(r&&(kind!=='mesh'||!k)){
      if(r.kind!==kind||!r.models.includes(id)||(!k&&r.basis!=='仅图鉴路径候选')||
        t&&t.assetId!==r.assetId||k&&!confirmed)throw Error('归档身份不符 '+id)
      const p=one(item,r)
      Object.assign(record,p,{state:p.candidate?'图鉴路径候选':p.method})
      if(p.candidate)stats.candidates++
      if(p.method==='预制体声明外框')stats.declaredOnly++
      if(p.method==='特效或灯光辅助框')stats.effectsOnly++
      if(p.houseBoundsM)stats.houseBoxes++
      if(p.houseErrorM!=null&&p.houseErrorM<=.001)stats.houseChecks++
      if(p.placementBoundsM)stats.placementBoxes++
      if(p.placementVsComponentsM!=null&&p.placementVsComponentsM<=.01)stats.groupChecks++
      if(p.engineBoundsM)stats.trees++
    }else{
      record.state=old.has(id)?'历史值待重验':k?'文件待核':'原始关联缺失'
      record.review.push(record.state)
      stats.unresolved++
    }
  }
  for(const item of brushes){
    const id=item.model,record=byModel[id]
    const b=brush(item,source.byModel[id],master.base.batch03BrushLinks?.[id],byModel)
    if(!record.confirmed){
      b.review.push(source.byModel[id].status)
      stats.brushReverseReview++
    }
    const ref=source.byModel[id].basement
    if(ref){
      const pack=rooms.find(x=>x.brushId===id)
      if(pack?.modelSha256!==ref.sha256||pack.furnitureId!==item.furnitureId)throw Error('地下室参考包身份不符 '+id)
      b.basementReference={...ref,file:path.relative(folder,path.join(path.dirname(indexFile),ref.file)).replaceAll('\\','/'),
        note:'以编号和形态字母对照公开参考。参考挂点沿用独立版本，未验证与当前网格的挂接关系。'}
      for(const unit of b.units){
        const letter=/_([a-z])_hd\.mesh$/i.exec(unit.asset)?.[1].toUpperCase()
        const variant=pack.variants.find(v=>v.letter===letter),old=source.variants.find(v=>v.id===id&&v.letter===letter)
        if(!variant||!old){b.review.push('形态字母待核');continue}
        const diff=round(Math.max(...unit.boundsM.sizeM.map((n,i)=>Math.abs(n-old.sizeM[i]))))
        unit.basement={letter,reference:old,referenceAnchors:variant.anchors,maxSizeErrorM:diff,sameFile:unit.sha256===variant.meshSha256}
        roomRows.push([id,item.name,letter,variant.anchors.length,unit.triangles,old.triangles,...unit.boundsM.sizeM,...old.sizeM.map(round),diff,unit.basement.sameFile?'是':'否',unit.asset,b.basementReference.file])
        stats.basementVariants++
      }
    }
    Object.assign(record,{brush:b,state:b.mode,method:'无固定整件尺寸',review:b.review})
    stats.brushes++
    if(b.unitCount)stats.brushesWithUnits++
    if(b.mode==='地表材质')stats.materials++
    stats.brushUnits+=b.unitCount
    brushRows.push([id,item.name,b.mode,b.unitCount,b.linkedModel,b.relationship,b.socketCount,b.related.join(' '),record.resourcePath,b.review.join('、')])
    for(const p of b.units)unitRows.push([id,item.name,p.basis,p.kind,...p.boundsM.sizeM,p.asset,p.sha256])
  }
  const rows=[['型号','家具名','分类','类型','核对状态','尺寸依据',...triple('蓝图参考'),'最小 X','最小 Y','最小 Z','最大 X','最大 Y','最大 Z','中心 X','中心 Y','中心 Z',
    ...triple('原规格'),'原规格依据','三视图','明细','资源路径','复核提示','SHA256']]
  for(const p of Object.values(byModel)){
    const {model:id,name,kind,state,method,measuredM:actual,localBoundsM:bounds,priorM:prior,review}=p
    states[state]=(states[state]||0)+1
    if(actual){
      stats.withBounds++
      if(p.confirmed)stats.confirmedWithBounds++
      if(p.vertices)stats.staticGeometry++
      if(p.diagram)stats.diagrams++
      if(actual.length!==3||!actual.every((n,i)=>Number.isFinite(n)&&n>=0&&Math.abs(n-(bounds.max[i]-bounds.min[i]))<.00001))throw Error('边界无效 '+id)
      p.deltaM=actual.map((n,i)=>prior[i]==null?null:round(n-prior[i]))
      if(!p.editorCheck&&p.deltaM.some(n=>n!=null&&Math.abs(n)>.01))review.push('与原规格差超1厘米')
      prior.forEach((v,i)=>{
        if(v!=null)return
        stats.newAxes++
        if(p.confirmed)stats.confirmedAxes++
        axes.push([id,name,kind,'XYZ'[i],actual[i],method,p.confirmed?'已核对':'图鉴候选',review.join('、')])
      })
    }
    if(p.priorConflict)review.push('原规格含冲突记录')
    if(review.length)stats.review++
    const size=actual||p.independentReferenceM||prior
    if(size.every(Number.isFinite))stats.allThreeAxesIncludingReferences++
    if(!size.some(Number.isFinite))stats.noAxes++
    rows.push([id,name,p.category,kind,state,method,...(actual||blank),...(bounds?.min||blank),...(bounds?.max||blank),...(bounds?.centerM||blank),...prior,p.priorSource,p.diagram,p.detail,p.resourcePath,review.join('、'),p.sha256])
    if(kind==='group'||kind==='prefab')posRows.push([id,name,kind,method,...(actual||blank),...(p.declaredBoundsM?.sizeM||blank),...(p.houseBoundsM?.sizeM||blank),
      ...(p.placementBoundsM?.sizeM||blank),...(p.componentBoundsM?.sizeM||blank),p.staticParts,p.houseErrorM,p.placementVsComponentsM,p.staticVsDeclaredM,review.join('、'),p.detail])
    if(kind==='srt'||kind==='st')treeRows.push([id,name,kind,...(p.engineBoundsM?.sizeM||blank),...(p.declaredBoundsM?.sizeM||blank),p.headerVsEngineM,p.resourcePath,p.sha256])
  }
  if(stats.total!==plan.stats.total||stats.total!==Object.keys(byModel).length)throw Error('全库编号数量不符')
  stats.verifiedSockets=Object.values(byModel).reduce((n,m)=>n+m.sockets.length,0)
  Object.assign(stats,finish())
  const out={schema:'jx3.home.design-geometry.v2',units:'m',stats,
    description:['型号索引。X 宽、Y 高、Z 深。measuredM 的具体依据见 method。坐标相对资源原点，中心不是游戏锚点。未知留空，0 表示平面。',
      'confirmed 只表示原资源关联已核对。图鉴候选、特效辅助框和笔刷不得当成已核实体。原规格 priorM 及原缩放规则 scale 另存。',
      '主网格按三角形引用顶点取外框。静态子件按本地矩阵装配，排除选择辅助框、特效和灯光，未模拟动画。预制体声明外框已扣根平移。',
      'houseBoundsM 是变换后的家园模型框，placementBoundsM 为房屋文件内放置框。二者与网格外沿、碰撞和通行含义不同。植被优先使用引擎外框。',
      'sockets 沿用原库已核实的局部挂点与四元数，priorOffsetM 保留原规格偏移。二者与模型几何中心含义不同。',
      'brush.units 为独立部件或同基名候选。笔刷长度和组合规则未推断。detail、diagram 相对此文件。其他原始资源按完整路径在编辑器导出资料内查找。'],byModel}
  write(path.join(folder,'蓝图模型索引.json'),JSON.stringify(out))
  write(path.join(folder,'家具模型查询.html'),require('./lookup.cjs').render(out))
  const save=(name,data)=>write(path.join(folder,name+'.csv'),csv(data))
  save('全库模型进度',rows)
  save('待补与待核',rows.filter((r,i)=>!i||byModel[r[0]].review.length||!byModel[r[0]].measuredM&&!byModel[r[0]].brush))
  save('图鉴路径候选',rows.filter((r,i)=>!i||byModel[r[0]].candidate))
  save('整件与放置框',posRows)
  save('植被引擎核对',treeRows)
  save('笔刷与单件',brushRows)
  save('笔刷部件',unitRows)
  save('地下室形态核对',roomRows)
  save('全库原缺轴参考',axes)
  save('实测交叉核对',[['型号','名称','编辑器索引 ID','顶点总数','参与顶点','面数','最大边界差 m','日志','SHA256'],
    ...Object.values(byModel).filter(r=>r.editorCheck).map(r=>[r.model,r.name,r.editorId,r.editorCheck.vertexCount,r.vertices,r.triangles,r.editorCheck.maxErrorM,r.editorCheck.log,r.sha256])])
  return stats
}
module.exports={publish}
