'use strict'
const fs=require('node:fs'),path=require('node:path')
const {sha,indexGroups,scan,parseInput,reference}=require('./input.cjs')
const {analyze,round}=require('./projection.cjs')
const {diagram,csv}=require('./report.cjs')
const UGC=require('./ugc.cjs')
const source=path.resolve(__dirname,'../网络模型核验')
const masterPath=path.resolve(__dirname,'../../家具总库/家具总库.json')
const inbox=path.join(__dirname,'待解析'),output=path.join(__dirname,'结果')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const priority=[19213,19212,11580]
const categories=['模块-门','模块-墙','模块-楼梯','模块-柱子','建筑-桥梁','建筑-院墙','建筑-连廊','模块-地板','模块-阳台','建筑-积木']
function rank(g){
  let n=100
  for(const m of g.members){
    const i=priority.indexOf(m.model),j=categories.indexOf(m.category)
    n=Math.min(n,i>=0?i:j>=0?10+j:100)
  }
  return n
}
function compare(m,g,a,meta,master,icons){
  const prior=master.index.byModel[m.model]?.withMeasurements||master.base.byModel[m.model].geometry
  const old=prior?.size||[null,null,null]
  const diff=a.sizeM.map((v,d)=>old[d]==null?null:round(v-old[d]))
  const review=[]
  if(a.flatAxes.length)review.push(a.flatAxes.join('')+' 轴零厚度')
  if(diff.some(n=>n!=null&&Math.abs(n)>.01))review.push('尺寸偏差超过 1 厘米')
  if(m.glb&&m.glb.manifestName!==m.name)review.push('清单名为「'+m.glb.manifestName+'」')
  if(prior?.conflict)review.push('总库已标冲突')
  if(g.members.length>1)review.push('共用资源，核对朝向与缩放')
  if(meta.match==='手工编号')review.push('按手工编号匹配')
  if(meta.ugc){
    if(!meta.ugc.controlPassed)review.push('缺少通过验证的门框对照')
    if(m.glb&&!meta.ugc.referenceVerified)review.push('参考文件指纹存在差异')
    if(a.format!=='HSEM/0x2'&&!meta.ugc.referenceVerified&&!meta.ugc.checked)review.push('此网格布局待对照')
    if(meta.ugc.sharedWith)review.push('与 '+meta.ugc.sharedWith+' 网格内容相同，分别核对装配')
    if(meta.ugc.checked?.maxErrorM>.001)review.push('全顶点与参与绘制的顶点范围不一致')
  }else if(!m.glb)review.push('编辑器来源和单位待核')
  if(g.issue)review.push('导入冲突，保留原参考')
  if(!a.flatAxes.length&&Object.values(a.views).some(v=>v.skip))review.push('有投影缺失')
  const plane=m.category==='模块-门'?a.openingPlane:null
  const opening=plane?a.views[plane].opening:null
  const iconOpening=icons[m.model]?.front?.opening||null
  return {model:m.model,catalogId:m.catalogId,name:m.name,category:m.category,resourcePath:m.resourcePath,
    ...meta,sizeM:a.sizeM.map(round),minM:a.minM.map(round),maxM:a.maxM.map(round),centerM:a.centerM.map(round),
    offsetM:[null,null,null],priorSizeM:old,priorSource:prior?.source??null,deltaM:diff,review,
    openingPlane:plane,opening,iconOpening,collision:null,passable:null}
}
function processGroup(g,notify){
  let ref=g.sample?reference(g,source):null
  if(!g.incoming.length||g.issue)return ref
  let local
  try{local=parseInput(g)}
  catch(e){
    g.issue=e.message
    for(const f of g.incoming)notify(f.label,'拒收',e.message,g)
    return ref
  }
  let reason='读取成功，来源与实景待核',status='本地候选'
  if(ref){
    const a=local.geometry,b=ref.geometry
    const deviations=['minM','maxM'].flatMap(k=>a[k].map((v,i)=>Math.abs(v-b[k][i])))
    const maxError=Math.max(...deviations)
    const matches=a.triangles===b.triangles&&a.usedVertices===b.usedVertices&&maxError<=.001
    const identical=[g.sample.glb.sourceMeshSha256,ref.sha256].includes(local.sha256)
    status=matches?(identical?'样本哈希及几何一致':'外框和计数吻合，内容待核'):'冲突'
    reason='保留参考。外框最大偏差 '+round(maxError)+' 米，参与顶点 '+a.usedVertices+' / '+b.usedVertices+'，三角形 '+a.triangles+' / '+b.triangles
    if(matches&&!identical&&local.ugc?.independentCopy&&local.ugc.checked?.maxErrorM<=.001&&a.vertexCount===b.vertexCount){
      // 文件头或编码不同，必须另外比较全部坐标与忽略顺序和绕向的三角形集合。
      const triangles=g=>Array.from({length:g.triangles},(_,i)=>g.indices.slice(3*i,3*i+3).sort().join(',')).sort()
      const sorted=triangles(b)
      let delta=0
      for(let i=0;i<a.xyz.length;i++)delta=Math.max(delta,Math.abs(a.xyz[i]-b.xyz[i]))
      if(delta<=.001&&triangles(a).every((t,i)=>t===sorted[i])){
        local.ugc.geometryCompared={maxVertexErrorM:delta,unorderedTrianglesMatch:true,referenceSha256:ref.sha256}
        status='两次导出一致，参考编码不同'
        reason+='，逐顶点最大偏差 '+round(delta)+' 米，三角形集合一致'
      }
    }
    if(!matches)g.issue=reason
  }
  g.incoming.forEach((f,i)=>notify(f.label,i?'相同文件已去重':status,reason,g,f.digest))
  if(local.ugc&&(!ref||(!g.issue&&(local.ugc.referenceVerified||local.ugc.geometryCompared))))return local
  return ref||local
}
function save(where,file,data){
  const dest=path.join(where,file),tmp=dest+'.'+process.pid+'.tmp'
  if(fs.existsSync(dest)&&fs.readFileSync(dest,'utf8')===data)return
  fs.writeFileSync(tmp,data,{flag:'wx'})
  fs.renameSync(tmp,dest)
}
function run({extra,where=output,drop=inbox,ugcRoot=where===output?UGC.root:null}={}){
  const roots=[drop]
  if(extra&&path.resolve(extra).toLowerCase()!==path.resolve(drop).toLowerCase()){
    if(/^[\\/]{2}/.test(extra)||!fs.lstatSync(extra).isDirectory())throw Error('请指定本地导出目录')
    roots.push(path.resolve(extra))
  }
  for(const folder of [drop,where,path.join(where,'三视图'),path.join(where,'几何')])fs.mkdirSync(folder,{recursive:true})
  const idx=read(path.join(source,'已核验模型索引.json')),master=read(masterPath)
  const iconPath=path.resolve(__dirname,'../结果/几何候选库.json')
  const icons=fs.existsSync(iconPath)?read(iconPath).byModel||{}:{}
  const lookup=indexGroups(idx,master)
  const reports=[],notify=(file,status,info,g,digest)=>reports.push([file,status,info,g?.members.map(m=>m.model).join(' '),digest])
  scan(roots,lookup,notify)
  const exportsFound=ugcRoot?UGC.register(ugcRoot,lookup,source,notify):null
  const sorted=[...lookup.groups.values()].sort((a,b)=>rank(a)-rank(b)||a.members[0].model-b.members[0].model)
  const pending=[['优先顺序','家具编号','名称','分类','资源文件名','完整资源路径','涉及编号数','备注']]
  const header=['型号','家具名','类别','X 宽 m','Y 高 m','Z 深 m','旧 X','旧 Y','旧 Z','X 差值','Y 差值','Z 差值',
    '门洞矩形宽 m','门洞矩形高 m','矩形底高 m','匹配方式','复核原因','图示文件','数据文件','资源路径','来源','SHA256']
  const rows=[header],checks=[header],byModel={},stats={ids:lookup.ids.size,resources:sorted.length,shared:0,references:0,addedResources:0,
    pendingResources:0,pendingIds:0,models:0,flat:0,openings:0,review:0,errors:0,ugcResources:0,ugcModels:0}
  for(const g of sorted){
    if(g.members.length>1)stats.shared++
    const info=processGroup(g,notify)
    if(!info){
      stats.pendingResources++
      stats.pendingIds+=g.members.length
      pending.push([stats.pendingResources,g.members.map(m=>m.model).join(' '),g.members.map(m=>m.name).join(' / '),
        [...new Set(g.members.map(m=>m.category))].join(' / '),path.posix.basename(g.path),g.path,g.members.length,
        g.issue|| (g.members.length>1?'仅取一次，逐编号复核装配':'')])
      continue
    }
    g.sample?stats.references++:stats.addedResources++
    const {geometry,...meta}=info
    const isDoor=g.members.some(m=>m.category==='模块-门')
    meta.detail='几何/'+meta.sha256+'.json'
    const cache=path.join(where,meta.detail)
    let a
    if(fs.existsSync(cache)){
      try{
        const c=read(cache)
        if(c.v===2&&c.sha256===meta.sha256&&c.isDoor===isDoor&&c.usedVertices===geometry.usedVertices&&c.triangles===geometry.triangles&&c.views&&c.sections)a=c
      }catch{}
    }
    if(!a){
      a=analyze(geometry,isDoor)
      save(where,meta.detail,JSON.stringify({v:2,isDoor,sha256:meta.sha256,...a}))
    }
    Object.assign(meta,{format:geometry.format,usedVertices:geometry.usedVertices,triangles:geometry.triangles})
    if(meta.ugc){stats.ugcResources++;stats.ugcModels+=g.members.length}
    for(const m of g.members){
      const item=compare(m,g,a,meta,master,icons)
      item.diagram='三视图/'+m.model+'.svg'
      save(where,item.diagram,diagram(item,a))
      byModel[m.model]=item
      const op=item.opening
      const row=[m.model,m.name,m.category,...item.sizeM,...item.priorSizeM,...item.deltaM,op?.widthM,op?.heightM,op?.bottomFromFrameM,
        item.match,item.review.join('、'),item.diagram,item.detail,m.resourcePath,item.origin,item.sha256]
      rows.push(row)
      stats.models++
      if(item.review.length){stats.review++;checks.push(row)}
      if(a.flatAxes.length)stats.flat++
      if(op)stats.openings++
    }
  }
  stats.errors=reports.filter(r=>['冲突','拒收','跳过'].includes(r[1])).length
  const summary=[
    '离线家具模型核对    '+new Date().toLocaleString('zh-CN',{hour12:false}),
    '只处理已确认的单网格。总库、蓝图和镜像均未改写。',
    '共 '+stats.ids+' 个编号，去重后 '+stats.resources+' 条路径。'+stats.shared+' 条由多个编号共用。',
    '参考样本 '+stats.references+' 份，本次本地新增 '+stats.addedResources+' 条网格。现有候选 '+stats.models+' 款，其中平面 '+stats.flat+' 款。',
    '待取 '+stats.pendingResources+' 条路径，共 '+stats.pendingIds+' 个编号。需复核 '+stats.review+' 款。跳过、拒收或冲突 '+stats.errors+' 个文件。',
    '识别到 '+stats.openings+' 个门洞矩形候选。没有根据网格自动判定游戏碰撞和通行。',
    '',
    '本机 UGC 已解析 '+stats.ugcResources+' 份主网格，覆盖 '+stats.ugcModels+' 个编号。'+(exportsFound?.calibration?'19213 指纹、顶点、三角形和外框均通过对照。':'本次尚未完成 19213 实际网格对照。'),
    '自动忽略 '+(exportsFound?.lod||0)+' 个低精度副本。未关联的主网格 '+(exportsFound?.unmapped||0)+' 份。',
    '原始资源定位',
    ...priority.map(id=>id+'    '+idx.byModel[id].resourcePath),
    '',
    '本轮结果以「候选尺寸.csv」和「模型几何候选.json」为准。三视图与几何目录可保留历次缓存。',
    '优先查看「需复核.csv」「导入日志.csv」。重新扫描会同时读取本地 UGC 目录，图示和尺寸均采用本次候选索引。'
  ].join('\r\n')+'\r\n'
  const data={schema:'jx3.home.mesh-review.v1',revision:idx.rev,stats,exportsFound,
    notes:['米制模型局部 XYZ，centerM 为外框中心，offsetM 保持未知。','投影格坐标左上为原点。XY、ZY 的 Y 向上，XZ 的 Z 向下。截面为局部 XZ 米制线段。','门洞为投影空白矩形，禁止直接作为角色可通行结论。'],
    byModel}
  save(where,'编辑器实测.csv',UGC.summaryRows(data))
  save(where,'待取网格去重.csv',csv(pending))
  save(where,'候选尺寸.csv',csv(rows))
  save(where,'需复核.csv',csv(checks))
  save(where,'导入日志.csv',csv([['输入文件','状态','说明','家具编号','输入 SHA256'],...reports]))
  save(where,'模型几何候选.json',JSON.stringify(data,null,2))
  save(where,'本次结果.txt','\uFEFF'+summary)
  return {data,summary,reports}
}
module.exports={run,compare,processGroup}
if(require.main===module){
  try{
    if(process.argv.length>3)throw Error('指定一个本地导出文件夹即可')
    console.log(run({extra:process.argv[2]}).summary)
  }catch(e){
    console.error('本次未完成，请检查输入目录或关闭正在占用结果的表格。',e.message)
    process.exitCode=1
  }
}
