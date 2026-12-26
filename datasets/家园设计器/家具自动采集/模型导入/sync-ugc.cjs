'use strict'
// 独立补充表。不会改变原家具总库、设计器镜像或蓝图。每次按完整型号更新，原文件缺失时不删历史。
const fs=require('node:fs'),path=require('node:path')
const {csv}=require('./report.cjs')
const {run}=require('./import.cjs')
const target=path.resolve(__dirname,'../../家具总库/编辑器实测')
const results=path.join(__dirname,'结果')
const schema='jx3.home.ugc-measurements.v1'
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''))
function update(file,buf){
  if(fs.existsSync(file)&&fs.readFileSync(file,'utf8')===buf)return
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,buf,{flag:'wx'})
  fs.renameSync(tmp,file)
}
function commit(data,{folder=target,resultDir=results}={}){
  if(!data.exportsFound?.calibration)throw Error('未通过 19213 实体门框校准，已有补充资料保持不变')
  const file=path.join(folder,'模型实测候选.json')
  const db=fs.existsSync(file)?read(file):{schema,byModel:{}}
  if(db.schema!==schema||!db.byModel)throw Error('同名文件并非本工具生成，请保留原件')
  const byModel=db.byModel
  const changed=[],previous=new Set(Object.keys(byModel)),present=new Set()
  for(const m of Object.values(data.byModel)){
    if(!m.ugc?.controlPassed)continue
    const id=String(m.model),old=byModel[id]
    if(!/^\d+$/.test(id)||!/^[a-f0-9]{64}$/.test(m.sha256))throw Error('无效型号或来源指纹')
    const a=read(path.join(resultDir,m.detail))
    if(a.sha256!==m.sha256||a.usedVertices!==m.usedVertices||a.triangles!==m.triangles||!fs.existsSync(path.join(resultDir,m.diagram)))throw Error('明细未同步 '+id)
    if(old&&old.sha256!==m.sha256){
      changed.push([id,m.name,old.sha256,m.sha256,m.origin])
      continue
    }
    const rel=p=>path.relative(folder,path.join(resultDir,p)).replaceAll('\\','/')
    byModel[id]={...m,diagram:rel(m.diagram),detail:rel(m.detail),
      rawBoundsM:{min:a.minM,max:a.maxM},flatAxes:a.flatAxes,renderMeshOnly:true}
    present.add(id)
  }
  const all=Object.values(byModel)
  const stale=all.filter(m=>!present.has(String(m.model)))
  const missing=all.flatMap(m=>m.priorSizeM.flatMap((v,i)=>v==null&&Number.isFinite(m.sizeM[i])?
    [[m.model,m.name,m.category,['X 宽','Y 高','Z 深'][i],m.sizeM[i],m.priorSource,m.review.join('、'),m.origin]]:[]))
  const stats={newAxes:missing.length,models:all.length,distinctPaths:new Set(all.map(r=>r.resourcePath.toLowerCase())).size,
    current:present.size,retained:stale.length,changed:changed.length,doors:all.filter(r=>r.opening).length,
    flat:all.filter(r=>r.flatAxes.length).length,review:all.filter(r=>r.review.length).length,
    dimensionDifference:all.filter(r=>r.deltaM.some(n=>n!==null&&Math.abs(n)>.01)).length}
  const out={schema,control:data.exportsFound.calibration,stats,retainedIds:stale.map(m=>m.model),
    units:'本机 UGC 主网格原始局部 XYZ，按 100 单位每米换算。原始坐标极值见 rawBoundsM。中心与锚点分开。',notes:[
      '只按完整资源路径挂接，不推断单件模型的游戏碰撞或角色通行。障碍标志按 Mesh.ini 原文读取，未据此生成碰撞体。',
      'review 列出与旧尺寸、文件或拓扑有关的复核事项。保留原有规格，渲染外框可以包含出檐、立柱和装饰。',
      'detail、diagram 相对于本补充文件。保留旧值的记录见 retainedIds。'],byModel}
  const header=['型号','名称','类别','网格宽 m','网格高 m','网格深 m','原宽 m','原高 m','原深 m','宽差 m','高差 m','深差 m','顶点数','三角形数','镂空矩形宽 m','镂空矩形高 m','矩形距模型底部 m','复核','来源','图示']
  const rows=all.map(m=>[m.model,m.name,m.category,...m.sizeM,...m.priorSizeM,...m.deltaM,m.usedVertices,m.triangles,
    m.opening?.widthM,m.opening?.heightM,m.opening?.bottomFromFrameM,
    [...m.review,...(present.has(String(m.model))?[]:['历史值，本轮未重新确认'])].join('、'),m.origin,m.diagram])
  const cats=[...Map.groupBy(all,m=>m.category)].map(([k,v])=>[k,v.length,v.filter(m=>m.review.length).length,
    v.filter(m=>m.opening).length,v.filter(m=>m.flatAxes.length).length]).sort((a,b)=>b[1]-a[1])
  fs.mkdirSync(folder,{recursive:true})
  update(path.join(folder,'原缺尺寸补充.csv'),csv([['型号','名称','类别','原缺轴','实测外框 m','原规格来源','复核','导出文件'],...missing]))
  update(path.join(folder,'实测与原规格.csv'),csv([header,...rows]))
  update(path.join(folder,'分项统计.csv'),csv([['类别','已测型号','需复核','门洞候选','平面'],...cats]))
  update(path.join(folder,'需复核.csv'),csv([header,...rows.filter(r=>r[17])]))
  update(path.join(folder,'门洞候选.csv'),csv([header,...rows.filter(r=>r[14]!=null)]))
  update(path.join(folder,'网格版本冲突.csv'),csv([['型号','名称','原文件指纹','新文件指纹','新来源'],...changed]))
  update(file,JSON.stringify(out,null,2))
  return {...stats,added:all.length-previous.size}
}
function sync(){
  const {data,reports}=run()
  const stats=commit(data)
  console.log(new Date().toLocaleString('zh-CN'),JSON.stringify(stats),'主网格未关联',data.exportsFound.unmapped,'跳过或拒收',data.stats.errors)
  update(path.join(target,'未关联主网格.csv'),csv([['来源','状态','说明'],...reports.filter(r=>r[1]==='未关联').map(r=>r.slice(0,3))]))
  publishLibrary(data,stats)
  return stats
}
function publishLibrary(data,stats){
  const {build}=require('./editor-index.cjs')
  const {queue}=require('./queue.cjs')
  const plan=build()
  const progress=queue(plan,read(path.join(target,'模型实测候选.json')),target,update)
  const coverage=require('./blueprint-index.cjs').publish(target,update,plan)
  require('./part-review.cjs').run()
  const lines=[
    '家园蓝图 · 家具模型资料',new Date().toLocaleString('zh-CN',{hour12:false}),'',
    '打开「家具模型查询.html」可离线按名称、型号、分类和空间筛选，点三视图放大。查看全部记录请用「全库模型进度.csv」。',
    '程序按「蓝图模型索引.json」的 byModel[型号] 读取。保留当前目录与家具自动采集的相对位置，detail 是明细，diagram 是三视图。','',
    '全库 '+coverage.total+' 个编号，'+coverage.withBounds+' 个有外框参考，其中 '+coverage.candidates+' 个仅凭图鉴路径关联，另有 '+coverage.brushes+' 个笔刷。尚无整件依据的非笔刷 '+coverage.unresolved+' 个。',
    '按已核对编号补出原缺尺寸轴 '+coverage.confirmedAxes+' 个，包含声明框与特效辅助框。连同图鉴候选共 '+coverage.newAxes+' 个，见「全库原缺轴参考.csv」。',
    '有顶点三视图的型号 '+coverage.diagrams+' 个。原库已核实的挂点 '+coverage.verifiedSockets+' 个，作为 sockets 独立保留。','',
    ...Object.entries(coverage.states).map(([k,n])=>'    '+k+'    '+n+' 款'),'',
    '尺寸按局部 X 宽、Y 高、Z 深排列，单位米。尺寸依据见 method。几何中心、原规格偏移和挂点用途不同。0 可能表示平面，空值表示未知。',
    '主网格 '+stats.current+' 款，去重 '+stats.distinctPaths+' 条路径。编辑器自带程序复算且边界差不超过 1 毫米的有 '+coverage.checked+' 款，见「实测交叉核对.csv」。',
    '其中编辑器索引收录 '+plan.stats.byKind.mesh.paths+' 条主网格，已测 '+progress.measured+' 条，待核 '+progress.review+' 条，待取 '+progress.pending+' 条。另有 '+(stats.distinctPaths-progress.measured)+' 条来自原库核实的完整路径。',
    '主网格单独统计见「模型实测候选.json」「实测与原规格.csv」「原缺尺寸补充.csv」「需复核.csv」。保留历史 '+stats.retained+' 款，跳过低精度副本 '+data.exportsFound.lod+' 份，未挂独立编号 '+data.exportsFound.unmapped+' 份。',
    '门洞候选 '+stats.doors+' 款。只表示正投影空白区，底距从模型最低点起算。透明材质仍按其三角面计算。不得直接判断通行。','',
    '「整件与放置框.csv」并列实物静态外沿、预制体声明、家园模型框和房屋放置框。按文件矩阵变换后合并静态顶点，剔除选择框、图标、灯光和粒子效果。没有模拟动画。',
    '预制体附家园模型框 '+coverage.houseBoxes+' 款，和缓存边界误差不超过 1 毫米的有 '+coverage.houseChecks+' 款。含图鉴候选。房屋附原放置框 '+coverage.placementBoxes+' 款，和子件并框相差不超过 1 厘米的有 '+coverage.groupChecks+' 款。',
    '「植被引擎核对.csv」含 '+coverage.trees+' 款引擎外框。SRT 文件头声明与引擎结果分开保存。特效或灯光辅助框不代表视觉覆盖范围。',
    '「笔刷与单件.csv」有 '+coverage.brushesWithUnits+' 个笔刷附单元信息，另有 '+coverage.materials+' 个地表材质。详见「笔刷部件.csv」。单元与基名匹配只供选件，笔刷整组没有固定尺寸。',
    '其中 '+coverage.brushReverseReview+' 个笔刷的资源反向关联仍待核。地下室 '+coverage.basementVariants+' 种形态见「地下室形态核对.csv」。公开参考包和挂点独立保留，不与当前网格混用。',
    '「未通过校验的部件」中保存可单独解读的子件候选。对应家具使用声明框，候选几何未计入已核结果。',
    '部件核验共 '+coverage.partMeshes+' 条网格路径，独立复算 '+coverage.partChecks+' 条。部件可能兼作主网格，不能相加统计。部件错误 '+coverage.partErrors+' 条，见「部件待核.csv」。',
    '「待补与待核.csv」列出差异、共用路径、特效、图鉴候选等复核事项。原规格可能是标称值或布置模数，和外沿有差异时均予保留。','',
    '原家具总库、家具镜像和蓝图保持不变。此补充资料不推断游戏摆放锚点、碰撞或可通行性。双击「家具自动采集/模型导入/同步实测.cmd」可在本机重新汇总。'
  ]
  update(path.join(target,'先读我.txt'),'\uFEFF'+lines.join('\r\n')+'\r\n')
  console.log('剩余待取主网格',progress.pending,'条，分为',progress.batches,'批。已有文件需核对',progress.review,'条。')
  return coverage
}
module.exports={commit,sync,target,publishLibrary}
if(require.main===module){
  try{sync()}catch(e){console.error(e.message);process.exitCode=1}
}
