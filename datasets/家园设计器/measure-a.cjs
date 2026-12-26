'use strict'
// 第四轮 A 排的原图、标尺、校正参数与入库步骤。只读取归档的输入版本。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {PNG}=require('../.fengdu-preview-build/node_modules/playwright-core/lib/utilsBundle.js')
const W=require('./lib/wall-photo.js'),RP=require('./lib/row-photo.js'),M=require('./src/measure.js')
const L=require('./lib/library.js'),{catalogue}=require('./build.cjs')
const hash=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex')
const read=file=>fs.readFileSync(file)
const archive='数据存档/2026-12-17/A排正视校准',dir=path.join(__dirname,archive)
const packDir=path.join(__dirname,'第四轮补库（外形校准）'),out=path.join(packDir,'A排正视测量')
const main=path.join(__dirname,'家具总库','家具总库.json'),mirror=path.join(__dirname,'..','家具数据','剑网3家具数据.json')
const before=file=>read(path.join(dir,'入库前',path.basename(file)))
const rawName='A排正视原图.png',name='A排正视校正.png'
const rawSha='72c1eb3e6237cfe61cfcacd05a930c5e64e5a2748fbf1fe170b71ec0956d36c6'
const ppm=32,width=2880,height=352
const options={A09:{clearRight:16},A13:{topRange:[70,90]}}
const flags={A09:'红绸贴近侧边，取墙顶下方未接触的短边段',A13:'后排牌楼干扰上沿，限定到肉眼可见的墙顶范围',A07:'顶边邻近树叶，已比对两侧立边'}
// 原图右端是 RA01（−X），向左为 +X。取两个柱组的底心与顶心。
const picked=[[2341,693],[305,695.5],[296.5,595.5],[2350,594]]
function analyse(plan){
  const input=read(path.join(dir,rawName))
  assert.equal(hash(input),rawSha)
  const im=PNG.sync.read(input)
  assert.deepEqual([im.width,im.height],[2560,1346])
  const r=plan.rows.find(t=>t.row==='A'),targets=plan.targets.filter(t=>t.row==='A')
  assert.deepEqual([r.count,r.spanM,r.pitch],[14,82,5.5])
  const [l,h]=r.pillarX.map(x=>[width/2+x*ppm,320])
  const grid=[l,h,[h[0],h[1]-4*ppm],[l[0],l[1]-4*ppm]]
  const layout=RP.project(r,targets,l,h,{width,height,name},'XY')
  function detect(pins){
    const transform=W.matrix(grid,pins),photo=W.warp(im,width,height,transform)
    const boxes=layout.cells.map(c=>W.measure(photo,c,options[c.code]))
    return {photo,transform,boxes}
  }
  // 柱高在原图约 100 px。估读半像素会导致中央点位横向偏差。
  // 在 ±0.5 px 内细调两端柱高之差，拟合等节距，拟合中不使用墙的预期宽高。
  const initial=detect(picked)
  const centers=initial.boxes.map(({bounds:[a,b,c,d]})=>W.apply(initial.transform,(a+c)/2,(b+d)/2))
  let fit=null
  for(let step=-50;step<=50;step++){
    const adjust=step/100
    const pins=picked.map(([x,y],i)=>[x,y+(i===1||i===3?adjust:-adjust)])
    const inv=W.matrix(pins,grid)
    const x=centers.map(v=>W.apply(inv,...v)[0])
    const err=x.slice(1).map((v,i)=>(v-x[i])/ppm-r.pitch)
    const loss=err.reduce((s,v)=>s+v*v,0)
    if(!fit||loss<fit.loss)fit={adjust,pins,loss}
  }
  const {photo,transform,boxes}=detect(fit.pins)

  const rows=[],measurements=[]
  const measuredAt='2026-12-17T03:46:51.860Z'
  for(const [i,cell] of layout.cells.entries()){
    const {model,catalogId}=cell.target,{bounds,contrast}=boxes[i]
    const [x0,y0,x1,y1]=bounds
    const pair=RP.records(layout,cell,bounds,[],measuredAt).map(M.validate)
    const size=[pair[0].sizeM,pair[1].sizeM,null],offset=[pair[0].offsetM,pair[1].offsetM,null]
    // 入库前验证范围。保留每款计算值与预排取整值，不根据图鉴补 Z。
    assert(contrast.every(c=>c>30)&&Math.abs(offset[0])<.1&&Math.abs(offset[1]-2.5)<.1)
    assert(Math.abs(size[0]-2)<.1&&Math.abs(size[1]-5)<.1)
    const rawCorners=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(v=>W.apply(transform,...v))
    rows.push({code:cell.code,model,catalogId,screenOrder:r.count-i,visible:true,
      size,offset,planningM:[2,5,null],bounds,rawCorners,contrast,note:flags[cell.code]||''})
    measurements.push(...pair)
  }
  const range=i=>{
    const values=rows.map(o=>o.size[i])
    return {min:Math.min(...values),median:W.median(values),max:Math.max(...values)}
  }
  const png=PNG.sync.write(photo)
  const evidence={measuredAt,source:'家园设计器/'+archive+'/'+rawName,sha256:rawSha,
    image:{name,width,height,sha256:hash(png)},blueprint:plan.token,
    note:'原图从左至右为 A14 到 A01，按墙面花纹逐件核对。工作图经四点透视校正，从左到右为 A01 到 A14。按同平面的柱底及柱顶中心估测可见宽高，误差受透视、可见侧边和像素采样影响。',
    controls:{order:['RA01 底','RA05 底','RA05 顶','RA01 顶'],picked,refined:fit.pins,adjustmentPx:fit.adjust,
      spanM:r.spanM,heightM:4,pitchM:r.pitch,pxPerM:ppm,workingPoints:grid,workingToRaw:transform,
      fit:'利用等间距复核两柱高度的亚像素差异。单个控制点最多纵移半个像素。',options},
    widthM:range(0),heightM:range(1),visibleModels:rows.length,
    conclusion:'正视图支持一倍预排宽约 2 米、高约 5 米，摆放点接近底边中心。保留图鉴编码中的 4 米分歧。厚度、Z 轴偏移、挂点位置和碰撞范围未确认。',rows}
  return {evidence,measurements,png}
}

function prepare(){
  const original=before(main)
  assert.equal(hash(original),'8c833fd72e6c0419805b2ffdf1842c3d15747cddcaa96fae1e9d6f63978e0bc7')
  const prior=JSON.parse(original),db=prior.base
  assert.deepEqual(db,JSON.parse(before(mirror)))
  const {evidence,measurements,png}=analyse(db.measurement.calibration)
  const key=evidence.sha256
  evidence.returnToken=db.batch04.intake.sourceToken
  db.photoCalibrations={[key]:evidence}
  db.guide.photoCalibrations='按原始图片 SHA-256 查询 photoCalibrations。byModel 的 photoXY 给出一倍截图估测结果和预排取值。总库 measurements 以校正图为坐标基准，index.byModel 中的 withMeasurements 合并截图数据。geometry 与原始图鉴保持不变。'
  for(const row of evidence.rows){
    const item=db.byModel[row.model]
    assert.deepEqual(item.batch04.codes,[row.code])
    assert.equal(item.catalogId,row.catalogId)
    assert.equal(item.geometry.nominalM,2)
    assert.equal(item.geometry.previewCm[1],400)
    item.photoXY={source:key,code:row.code,visible:row.visible,size:row.size,offset:row.offset,
      planningM:row.planningM,method:'A 排正视截图估测',note:row.note}
  }
  const merged=[...prior.measurements,...measurements]
  assert.equal(new Set(merged.map(M.key)).size,28)
  const result=L.pack(db,catalogue(db),prior.sources,merged,prior.groups)
  result.intake=prior.intake
  assert.deepEqual(result.index.coverage,{...prior.index.coverage,screenshotModels:14})
  for(const r of evidence.rows){
    const g=result.index.byModel[r.model].withMeasurements
    assert.deepEqual(g.size,r.size)
    assert.deepEqual(g.offset,r.offset)
    assert(g.conflict&&g.level==='partial')
  }
  return {result,evidence,png,measurements}
}
function exportEvidence({evidence,measurements,png}){
  const header=['点位','原图从左数','模型号','图鉴号','实景可见','估算宽X米','估算高Y米','深Z米','预排宽米','预排高米','中心偏移X米','中心偏移Y米','复核备注']
  const lines=evidence.rows.map(r=>[r.code,r.screenOrder,r.model,r.catalogId,'是',r.size[0].toFixed(2),r.size[1].toFixed(2),'未知',...r.planningM.slice(0,2),r.offset[0].toFixed(2),r.offset[1].toFixed(2),r.note])
  const csv='\uFEFF'+[header,...lines].map(row=>row.join(',')).join('\r\n')+'\r\n'
  const json={schema:M.schema,records:measurements,evidence}
  const files={'A排逐件测量.csv':csv,'A排测量依据.json':JSON.stringify(json,null,2),[name]:png}
  fs.mkdirSync(out,{recursive:true})
  for(const [file,data] of Object.entries(files)){
    for(const dest of [dir,out]){
      const f=path.join(dest,file)
      if(!fs.existsSync(f))fs.writeFileSync(f,data,{flag:'wx'})
      assert.equal(hash(read(f)),hash(data),f)
    }
  }
}
function save(){
  const data=prepare(),{result,evidence}=data
  const jobs=[[main,result],[mirror,result.base]].map(([file,obj])=>{
    const bytes=JSON.stringify(obj),digest=hash(bytes),old=hash(before(file)),current=hash(read(file))
    assert(old===current||digest===current,'总库已更新，避免覆盖 '+file)
    return {file,bytes,digest,old,current,tmp:file+'.'+process.pid+'.tmp'}
  }).filter(j=>j.current!==j.digest)
  exportEvidence(data)
  for(const j of jobs){
    fs.writeFileSync(j.tmp,j.bytes,{flag:'wx'})
    assert.equal(hash(JSON.stringify(JSON.parse(read(j.tmp)))),j.digest)
  }
  for(const j of jobs){
    assert.equal(hash(read(j.file)),j.old)
    fs.renameSync(j.tmp,j.file)
    assert.equal(hash(read(j.file)),j.digest)
  }
  const after=JSON.parse(read(main))
  assert.deepEqual(after.base,JSON.parse(read(mirror)))
  assert.deepEqual(after.measurements,result.measurements)
  console.log('写入',jobs.length,'份库，轴向记录',result.measurements.length,'宽度',evidence.widthM,'高度',evidence.heightM)
}
module.exports={analyse,prepare}
if(require.main===module)save()
