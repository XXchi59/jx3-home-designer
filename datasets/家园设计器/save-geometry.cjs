'use strict'
// 显式更新派生资料。构建网页只读总库，不会改动磁盘数据库。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const G=require('./lib/geometry.js')
const masterPath=path.join(__dirname,'家具总库','家具总库.json')
const mirror=path.join(__dirname,'..','家具数据','剑网3家具数据.json')
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
function enrich(master){
  const db=master.base, specs=require('./lib/specs.js')
  const anchors=require('./lib/socket-anchors.js').make(db)
  const images=require('./reference-images.cjs').extract(db)
  const plan=read(path.join(__dirname,'第四轮补库（外形校准）','校准点位.json'))
  assert.equal(sha(fs.readFileSync(path.join(__dirname,'第四轮补库（外形校准）',plan.name))),plan.sha256)
  assert.equal(plan.targets.length,152)
  const supplementation={specs:specs.make(db),clues:specs.clues(db),anchors,images}
  for(const [k,v] of Object.entries(supplementation)){
    for(const model of Object.keys(db.measurement?.[k]||{}))assert(v[model],'新增资料可能丢失，停止更新 '+model)
  }
  const previous=G.make({...db,measurement:null})
  for(const [id] of Object.entries(supplementation.specs))assert(previous[id].level==='unknown'&&!previous[id].conflict,'不能覆盖已有尺寸 '+id)
  const outlines=Object.values(images).filter(i=>i.contours?.length)
  const stats={newXYZ:Object.values(supplementation.specs).filter(r=>r.size.every(x=>x>0)).length,
    newXZ:Object.values(supplementation.specs).filter(r=>r.size[1]==null).length,clues:Object.keys(supplementation.clues).length,
    anchorHosts:Object.keys(anchors).length,verifiedSockets:Object.values(anchors).flat().filter(t=>t.verified).length,
    references:Object.keys(images).length,outlined:outlines.length,reviewImages:outlines.filter(i=>i.warnings?.length).length,
    calibrationTargets:plan.targets.length}
  db.measurement={schema:'jx3.home.measurement.v1',...supplementation,stats,calibration:plan}
  db.guide.geometry.measurement={
    lookup:'measurement 下 specs、clues、anchors 和 images 按模型号查询。calibration 保存校准图及点位索引，该输入图不计为回导。',
    specs:'同系交叉核对的布置参考统一并入 byModel[模型号].geometry。房屋 XZ 只表示平面模数，不含屋檐。clues 是未确定单位、方向或含义的线索，不参与尺寸推算。',
    anchors:'anchors[模型号] 是曾被占用的挂点。posM 已折至 1 倍主件局部坐标，quat 为 XYZW。verified 仅指与模板和实挂头核对通过。空槽无坐标，不推作主件原点或外框。',
    images:'images 中的 contours 和 bounds 是斜视缩略图的像素轮廓，左上原点，向右向下为正。留空是透明区域。不得用来推定尺寸、实际开口、碰撞或锚点。原图按完整图鉴号保存在 数据存档/2026-12-17/家具外形。',
    photos:'截图比例估测单独保存在总库 measurements。校准排按两柱底中心间距换算。带 calibration 的记录可用 offsetM 恢复 1 倍局部中心。缺少轴不补零，原始尺寸冲突保留。'}
  const records=G.make(db)
  const summary={models:0,completeXYZ:0,completeOffset:0,conflicts:0,byLevel:{}}
  const complete=(a,positive)=>Array.isArray(a)&&a.length===3&&a.every(x=>Number.isFinite(x)&&(!positive||x>0))
  for(const [id,m] of Object.entries(db.byModel)){
    const g=records[id]
    assert.equal(g.model,+id)
    assert(g.level&&g.source)
    assert(!g.size||g.size.every(x=>x==null||Number.isFinite(x)&&x>0))
    assert(!g.offset||g.offset.every(x=>x==null||Number.isFinite(x)))
    m.geometry=g
    summary.models++
    summary.completeXYZ+=Number(complete(g.size,true))
    summary.completeOffset+=Number(complete(g.offset,false))
    summary.conflicts+=Number(!!g.conflict)
    summary.byLevel[g.level]=(summary.byLevel[g.level]||0)+1
  }
  db.guide.geometry.preview={lookup:'base.byModel[模型号].geometry 为离线预览资料，dimensions 保留独立原始依据。size 为局部 XYZ 轴 1 倍宽、高、深（米）。offset 为摆放锚点到参考外框中心的局部偏移（米）。未知轴为 null。按各轴倍率缩放，再按 XYZW 四元数旋转。',
    levels:{spec:'标称规格',estimate:'规则或挂点推算',approx:'示意或旧设计参考',partial:'不完整',unknown:'未知',measured:'已有三轴测量记录'},
    evidence:'source 记录来源，conflict 需复核。截图原始记录在总库 measurements，预览时同模型同轴取中位数。三轴齐全不代表实际碰撞或通行。',summary}
  return {summary,stats}
}
function save(){
  const master=read(masterPath),db=master.base
  assert.deepEqual(db,read(mirror),'现行总库和家具数据副本不同步，请先核对来源。')
  const before=sha(JSON.stringify(master.sources))
  assert(master.sources.length>=13&&Object.keys(db.batch03BrushLinks).length>=103)
  const summary=enrich(master)
  const files=[[masterPath,master],[mirror,db]]
  const changed=files.filter(([p,v])=>JSON.stringify(read(p))!==JSON.stringify(v))
  if(changed.length){
    const folder=path.join(__dirname,'数据存档','2026-12-17','几何入库前-'+sha(fs.readFileSync(masterPath)).slice(0,12))
    fs.mkdirSync(folder,{recursive:true})
    for(const [p,v] of changed){
      const back=path.join(folder,path.basename(p))
      if(!fs.existsSync(back))fs.copyFileSync(p,back,fs.constants.COPYFILE_EXCL)
      assert.equal(sha(fs.readFileSync(p)),sha(fs.readFileSync(back)))
      const tmp=p+'.'+process.pid+'.tmp'
      fs.writeFileSync(tmp,JSON.stringify(v),{flag:'wx'})
      assert.equal(sha(JSON.stringify(read(tmp))),sha(JSON.stringify(v)))
    }
    for(const [p] of changed)fs.renameSync(p+'.'+process.pid+'.tmp',p)
    console.log('保存原件',folder)
  }
  const result=read(masterPath)
  assert.equal(sha(JSON.stringify(result.sources)),before)
  assert.deepEqual(result.base,read(mirror))
  console.log('更新文件数',changed.length,summary)
}
module.exports={enrich}
if(require.main===module)save()
