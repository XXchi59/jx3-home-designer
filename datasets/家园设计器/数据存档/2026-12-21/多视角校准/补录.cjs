'use strict'
// 从冻结的输入复核。默认只输出复核结果。--write 仅接受入库前或本次生成的两份库。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const {isDeepStrictEqual}=require('node:util')
const home=path.resolve(__dirname,'../../..'),get=p=>require(path.join(home,p))
const {PNG}=get('../.fengdu-preview-build/node_modules/playwright-core/lib/utilsBundle.js')
const W=get('lib/wall-photo.js'),L=get('lib/library.js'),M=get('src/measure.js'),RP=get('lib/row-photo.js')
const {catalogue}=get('build.cjs')
const pre=path.join(__dirname,'入库前'),main='家具总库.json',mirror='剑网3家具数据.json'
const dbFile=path.join(home,'家具总库',main),mirrorFile=path.join(home,'..','家具数据',mirror)
const read=p=>fs.readFileSync(p),sha=v=>crypto.createHash('sha256').update(v).digest('hex')
const rel=p=>path.relative(path.dirname(home),p).replaceAll('\\','/')
const prior=read(path.join(pre,main)),copy=read(path.join(pre,mirror))
assert.equal(sha(prior),'063a63121927beafba0ab29c146ed50b512b372d92be2354bccc5ad6da186697')
assert.equal(sha(copy),'68a9ba357080bbb1d215973cb8f845a601490bb93005ff846e1fc35ae5889707')
const old=JSON.parse(prior),base=old.base,plan=base.measurement.calibration
assert(isDeepStrictEqual(base,JSON.parse(copy)))
const original='数据存档/2026-12-16/魔盒图鉴/家具原始图鉴.json'
const raw=read(path.join(home,original)),{list}=JSON.parse(raw)
const equal=(a,b,context)=>assert(isDeepStrictEqual(a,b),context)
const out=path.join(home,'第四轮补库（外形校准）','多视角复核')
const labels={V:'可见待量',P:'局部待辨',U:'未能辨认',Y:'只量高度',Z:'只量深度',XY:'宽高估测',XZ:'宽深估测'}
const fileMeta=['第四轮全景（斜俯视）.png','原图1.png','原图2.png','原图3.png','原图4.png']
const expected=['62bdb967d5c01dba435a182f55f9e1f6e29fb29fd8332e2f36c894a6baf6f737',
'9a8b0c3a0d00d195aae14cfab0268449c7ce1e885ac140237ddf560a04f3abf0',
'55c19b29bf07b8ceea1b00f463d16ba9e98afcc97eebeb2bdd0ac12acb2cadb2',
'4992ade7f43558dfaeaf8891d92fa502a759408e01e7efc14d378dbbdacaad08',
'7eb1d0b5e0564bf8cf4d07a23dcf81a3ae5042f83e5b70e4f23d395de36abf8b']
const cameras=require('./相机.json'),hulls=require('./剪影交集.json')
const measuredAt='2026-12-21T01:48:49.209Z'
const rnd=n=>+n.toFixed(3)
function audit(){
  const ids=new Set(),cats=new Set(),added={},restored={},changed=new Set()
  const keep='Frame szTip bShop bSpeical __manufactureID __canDye __costPerf nCatag1Index nCatag2Index nCatag3Index nSubgroupID nBrushModeCnt bShowWhenNotGot bNew Quality QualityLevel Category1 Category2 Category3 Attribute1 Attribute2 Attribute3 Attribute4 Attribute5 Label Architecture Gold Discount Record ReBuyCost Coin'.split(' ')
  const pairs={dwID:'catalogId',dwTableID:'tableId',szName:'name',nQuality:'quality',dwFurnitureID:'furnitureId',nFurnitureType:'furnitureType',LevelLimit:'level',MaxAmount:'maxAmount',MaxAmountPerLand:'maxPerLand',szSource:'acquisition',SetID:'setId',SetIndex:'setIndex',bChainPlace:'chainPlace',bForTest:'forTest',bInteract:'interactive',bFreelyRotate:'freelyRotate',bArch:'architecture'}
  for(const r of list){
    const m=r.nRepresentID,t=base.byModel[m],cat=r.dwID
    assert(t&&m===t.model&&!ids.has(m)&&!cats.has(cat)&&cat===r.nFurnitureType*1e8+r.dwFurnitureID,m+' 编号')
    ids.add(m);cats.add(cat)
    assert(base.byCatalogId[cat]===m&&base.byName[t.name].includes(m)&&base.byFurnitureId[t.furnitureId].includes(m),m+' 反查')
    assert(!t.catalogExtra&&t.geometry.model===m)
    for(const [src,dest] of Object.entries(pairs)){
      if(r[src]===false&&t[dest]==null&&['chainPlace','interactive','forTest'].includes(dest)){
        t[dest]=false;restored[dest]=(restored[dest]||0)+1;changed.add(m)
      }
      assert.equal(t[dest]??null,r[src]??null,m+' '+dest)
    }
    t.catalogExtra={}
    for(const k of keep)if(r[k]!=null){t.catalogExtra[k]=r[k];added[k]=(added[k]||0)+1}
    if(t.templateKey)assert(base.templates[t.templateKey])
  }
  assert.equal(ids.size,Object.keys(base.byModel).length)
  for(const [index,key] of [['byName','name'],['byFurnitureId','furnitureId']]){
    const pairs=Object.entries(base[index]).flatMap(([id,models])=>models.map(m=>[id,m]))
    assert(pairs.length===ids.size&&pairs.every(([id,m])=>String(base.byModel[m][key])===id))
  }
  equal(restored,{chainPlace:1691,interactive:1094,forTest:24})
  for(const s of old.sources)L.validate(s)
  assert.equal(new Set(old.sources.map(t=>t.token)).size,old.sources.length)
  const details={source:original,sha256:sha(raw),count:ids.size,distinctCatalogIds:cats.size,restored,restoredModels:changed.size,added,
    missingAcquisition:list.filter(r=>r.szSource==null).map(r=>r.nRepresentID)}
  base.guide.catalogExtra='byModel 每款的 catalogExtra 保留本地图鉴同名非空原字段。szTip 为说明，__manufactureID 为制造编号，__canDye 为染色标志，bShop 为商店标志，QualityLevel、Attribute1 至 Attribute5、Architecture、Gold、Coin、Record、ReBuyCost 等均按原值存储。用途和币种以客户端为准。未标注不等于否，数值 0 和 false 均保留。来源与数量见 catalogAudit。'
  base.catalogAudit=details
  return details
}
function uv(params,x,y,z){
const [f,a,b,rx,ry,rz]=params, u=-Math.cos(a)*x-Math.sin(a)*z+rx,w=Math.sin(a)*x-Math.cos(a)*z+rz,h=y+ry,k=f/(w*Math.cos(b)-h*Math.sin(b))
return [1280+u*k,673-(h*Math.cos(b)+w*Math.sin(b))*k]
}
// 每一件按摆放点所在的竖直面或水平面单独校正。XY 标注为原图像素，XZ 标注为俯视校正网格上读取的米值。
function measure(t,n,axes,pick,img){
  const [x,y,z]=t.pos,params=cameras[n].params,xy=!axes.includes('Z'),projection=xy?'XY':'XZ'
  const project=([u,v])=>uv(params,x+u,xy?y-v:y,xy?z:z+v)
  const unit=[[0,0],[1,0],[1,1],[0,1]],inv=W.matrix(unit.map(project),unit)
  const [a,b,c,d]=pick,midX=(a+c)/2,midY=(b+d)/2
  const [left,top,right,bottom]=xy?[W.apply(inv,c,midY)[0],W.apply(inv,midX,b)[1],W.apply(inv,a,midY)[0],W.apply(inv,midX,d)[1]]:pick
  assert(right>left&&bottom>top,t.code)
  const extent=Math.max(right-left,bottom-top)
  const ppm=Math.min(240,Math.max(10,Math.round(220/extent)))
  const referenceM=[10,5,2,1,.5,.25,.1].find(s=>s<=right-left)
  const pad=Math.max(5,Math.round(ppm*extent*.08))
  const ox=Math.ceil(-Math.min(0,left)*ppm)+pad,oy=Math.ceil(-Math.min(0,top)*ppm)+pad
  const width=ox+Math.ceil(Math.max(0,right)*ppm)+pad,height=oy+Math.ceil(Math.max(0,bottom)*ppm)+pad
  const origin=[ox,oy],bounds=[ox+left*ppm,oy+top*ppm,ox+right*ppm,oy+bottom*ppm].map(rnd)
  const edges=[[0,0],[width,0],[width,height],[0,height]]
  const m=W.matrix(edges,edges.map(([u,v])=>project([(u-ox)/ppm,(v-oy)/ppm])))
  const [l,h,r,k]=bounds
  const rawCorners=[[l,h],[r,h],[r,k],[l,k]].map(p=>W.apply(m,...p).map(rnd))
  const rawSegments=[[[l,(h+k)/2],[r,(h+k)/2]],[[(l+r)/2,h],[(l+r)/2,k]]].map(s=>s.map(p=>W.apply(m,...p)))
  const extentPx=rawSegments.map(([p,q])=>rnd(Math.hypot(p[0]-q[0],p[1]-q[1])))
  const sw=referenceM*ppm
  assert(sw+1<width&&l>0&&r<width&&h>0&&k<height,t.code)
  const reference=[[(width-sw)/2,height-2],[(width+sw)/2,height-2]]
  const cell={target:t,code:t.code,origin,left:0,right:width}
  const name=t.code+'·'+projection+'校正.png',image={name,width,height}
  const layout={row:t.row,cells:[cell],image,reference,referenceM,projection}
  const measurements=RP.records(layout,cell,bounds,[],measuredAt).filter(v=>axes.includes(v.axis)).map(M.validate)
  const size=[null,null,null],offset=[null,null,null]
  for(const v of measurements){
    const i='XYZ'.indexOf(v.axis)
    size[i]=v.sizeM;offset[i]=v.offsetM
  }
  let bytes
  try{bytes=PNG.sync.write(W.warp(img,width,height,m))}catch(e){throw Error(t.code+' '+e.message)}
  return {bytes,measurements,row:{axes,projection,origin,bounds,size,offset,rawCorners,extentPx,
    image:{...image,sha256:sha(bytes)},pxPerM:ppm,referenceM,workingToRaw:m,selection:pick}}
}
function prepare(){
  const review=fs.readFileSync(path.join(__dirname,'逐件判读.txt'),'utf8').trim().split(/\r?\n/)
  const records=[],rows=[],images=new Map(),photos=[],byStatus={}
  const inputs=fileMeta.map((f,n)=>{
    const file=path.join(n?__dirname:path.join(home,'第四轮补库（外形校准）','截图'),f)
    const buf=read(file),key=sha(buf)
    assert.equal(key,expected[n])
    const im=PNG.sync.read(buf)
    equal([im.width,im.height],[2560,1346])
    const data={source:rel(file),sha256:key,blueprint:plan.token,returnToken:base.batch04.intake.sourceToken,
      measuredAt,view:n,controls:cameras[n],sheetsDir:rel(__dirname)+'/校正图',rows:[]}
    assert(!base.photoCalibrations[key]&&data.controls.view===n)
    assert(data.controls.maxPx<2)
    for(const [x,y,z,u,v] of data.controls.controls){
      assert(plan.rulers.some(r=>r.rulerType==='pillar'&&r.pos[0]===x&&r.pos[2]===z)&&[0,4].includes(y))
      const [i,j]=uv(data.controls.params,x,y,z)
      assert(Math.hypot(i-u,j-v)<2)
    }
    photos.push(data)
    base.photoCalibrations[key]=data
    return im
  })
  const targets=plan.targets.filter(t=>t.row!=='A')
  assert.equal(review.length,targets.length)
  for(const [index,line] of review.entries()){
    const [code,num,mode,...rest]=line.trim().split(/\s+/),n=Number(num),note=rest.pop(),pick=rest.map(Number)
    const t=targets[index],{model,name,catalogId}=t,item=base.byModel[model],ret=base.batch04.points.find(v=>v.code===code)
    assert(t.code===code&&ret.model===model&&item.catalogId===catalogId&&item.name===name&&note&&labels[mode],code)
    equal(ret.posM,t.pos,code);equal(ret.quat,[0,0,0,1],code);equal(ret.scale,[1,1,1],code)
    equal(item.batch04.codes,[code]);assert(!item.photoReview)
    const status=labels[mode],visible=['P','U'].includes(mode)?null:true
    const source=photos[n].sha256,axes=['Y','Z','XY','XZ'].includes(mode)?mode:''
    const row={code,model,name,catalogId,view:n,status,visible,axes,source,note,
      anchorPx:uv(cameras[n].params,...t.pos).map(rnd)}
    assert(row.anchorPx[0]>=0&&row.anchorPx[0]<2560&&row.anchorPx[1]>=0&&row.anchorPx[1]<1346,code)
    if(hulls[code])row.silhouetteCheck=hulls[code]
    byStatus[status]=(byStatus[status]||0)+1
    if(axes){
      assert.equal(pick.length,4,code)
      const result=measure(t,n,axes,pick,inputs[n])
      records.push(...result.measurements)
      Object.assign(row,result.row)
      const {image,size,offset,projection}=row
      images.set(image.name,result.bytes)
      if(axes===projection){
        item['photo'+projection]={code,source,visible,size,offset,planningM:size.map(v=>v==null?null:+v.toFixed(2)),
          method:projection==='XY'?'平视图按点位竖面校正估测':'斜俯图按点位水平面校正估测',note}
      }
      if(process.argv.includes('--list'))console.log(code,axes,size.map(v=>v==null?'-':v.toFixed(2)).join(' '),row.extentPx.map(Math.round).join('x'),offset.map(v=>v==null?'-':v.toFixed(2)).join(' '))
    }else assert.equal(pick.length,0)
    item.photoReview={code,source,status,view:n,note,visible,axes}
    photos[n].rows.push(row)
    rows.push(row)
  }
  const info=audit()
  const hints={
  "13493": {
    "name": "珍珑亭台",
    "method": "结庐江湖当季整套奖励家具集齐后额外获得",
    "source": "剑网3国际版公告",
    "url": "https://jx3tc.xoyobox.com/announce/gg.html?id=132"
  },
  "14276": {
    "name": "威震四方",
    "method": "结庐江湖赛季家具奖励",
    "source": "剑网3国际版公告",
    "url": "https://jx3tc.xoyobox.com/announce/gg.html?id=174"
  },
  "15128": {
    "name": "惮赫千里",
    "method": "活动，具体活动未注明",
    "source": "剑网3 BWIKI · 家园相关",
    "url": "https://wiki.biligame.com/jx3/%E5%AE%B6%E5%9B%AD%E7%9B%B8%E5%85%B3"
  },
  "16748": {
    "name": "玉堂彤庭",
    "method": "结庐江湖赛季家具奖励",
    "source": "剑网3国际版公告",
    "url": "https://jx3tc.xoyobox.com/announce/gg.html?id=248"
  },
  "17835": {
    "name": "御海扬威",
    "method": "活动，具体活动未注明",
    "source": "剑网3 BWIKI · 家园相关",
    "url": "https://wiki.biligame.com/jx3/%E5%AE%B6%E5%9B%AD%E7%9B%B8%E5%85%B3"
  }
}
  for(const [m,hint] of Object.entries(hints)){
    const item=base.byModel[m]
    assert(item.name===hint.name&&info.missingAcquisition.includes(+m)&&!item.acquisition&&!item.forTest)
    item.acquisitionHint=hint
  }
  base.guide.acquisitionHint='acquisition 保留原始图鉴的获取方式。acquisitionHint 仅给出国际版历史公告或社区资料中的同名家具线索，不代表当前国服仍可获取。'

  const auditInfo={measuredAt,targets:rows.length,byStatus,addedModels:images.size,addedMeasurements:records.length,views:photos.map(({source,sha256,view})=>({view,source,sha256}))}
  base.photoReviewSummary=auditInfo
  base.guide.photoCalibrations='byModel 的 photoReview 对应第四轮 B 至 L 排判读，visible 为 null 表示无法判定。按 source 在 photoCalibrations 中找原图和同 code 的记录。A 排共用一张工作图，其余每件单独校正。photoXY 和 photoXZ 分别保存可见宽高、宽深，单轴只看 measurements。index.byModel.withMeasurements 合并预览，缺测方向可能沿用旧参考，请按 samples 或 measured 区分。geometry 与 dimensions 不改。'
  base.guide.geometry.measurement.multiView='图0为项目已归档的斜俯图，图1至4为本次原图。相机按标尺柱和中轴拟合，参数依次为等效焦距、偏航、俯角和三个平移量。工作图右为+X，正视上为+Y，俯视下为+Z。底边标线是校正坐标中的虚拟比例尺。XY 的 selection 为原图像素框，XZ 为摆放点水平面上读取的局部米值，均按左上右下排列。extentPx 为两根轴线在原图上的长度。标尺残差不能当作单件误差。离面结构、遮挡和小件可产生明显偏差。剪影交集仅作复核线索，受透视、背景、枝叶和取样阈值影响，不入几何或测量。'
  const measurements=[...old.measurements,...records]
  assert.equal(new Set(measurements.map(M.key)).size,measurements.length)
  const lib=L.pack(base,catalogue(base),old.sources,measurements,old.groups)
  lib.intake=old.intake
  equal(lib.index.coverage,{...old.index.coverage,screenshotModels:old.index.coverage.screenshotModels+images.size})
  for(const t of plan.targets){
    const r=lib.index.byModel[t.model],prior=old.index.byModel[t.model]
    if(t.row==='A')equal(r,prior,t.code)
    else{
      const row=rows.find(v=>v.code===t.code)
      assert.equal(r.axes,row.axes)
      if(r.axes)equal(r.withMeasurements.measured,row.size,t.code)
      else equal(r,prior,t.code)
    }
  }
  console.log(JSON.stringify({byStatus,restored:info.restored,restoredModels:info.restoredModels,added:records.length,models:lib.index.coverage.screenshotModels,records:measurements.length}))
  return {lib,records,images,rows,photos,auditInfo,info}
}
function exportData({lib,records,images,rows,photos,auditInfo,info}){
  const lines=[],files=new Map()
  const header=['点位','名称','模型号','图鉴号','判读','已测轴','宽X米','高Y米','深Z米','中心偏移X米','中心偏移Y米','中心偏移Z米','缺失轴','建议补拍','依据','标尺估计锚点X像素','标尺估计锚点Y像素','备注']
  const cell=v=>v==null?'':String(v).match(/[",\r\n]/)?'"'+String(v).replaceAll('"','""')+'"':String(v)
  const fmt=a=>a.map(n=>n==null?'':n.toFixed(2))
  const csv=(h,a)=>'\uFEFF'+[h,...a].map(line=>line.map(cell).join(',')).join('\r\n')+'\r\n'
  for(const t of plan.targets){
    const {model,code,name,catalogId}=t,rec=lib.index.byModel[model],item=lib.base.byModel[model]
    const r=rows.find(v=>v.code===code)??{...item.photoXY,status:'原有宽高',anchorPx:[]}
    const axes=rec.axes,missing=[...'XYZ'].filter(a=>!axes.includes(a)).join('')
    const ref=t.row==='A'?'A排正视原图':r.view?'图'+r.view:'归档斜俯图'
    const detail=axes==='XY'?'俯视或侧视，补深度':axes==='XZ'?'同倍率侧视，补高度':axes==='Y'?'垂直俯视，补宽深':axes==='Z'?'正视补宽高，俯视复核深度':
      t.row==='F'||['D04','D07','D11','D12','E02','E13'].includes(code)?'正上方近拍并补低侧视':
      'DE'.includes(t.row)?'放大近拍，保留同平面标尺和倍率':'本排正视和俯视，避开前后排'
    const empty=[null,null,null]
    lines.push([code,name,model,catalogId,r.status,axes,...fmt(r.size||empty),...fmt(r.offset||empty),
      missing,detail,ref,...(r.anchorPx.length?r.anchorPx:['','']),r.note])
  }
  files.set('第四轮152款逐件核对.csv',csv(header,lines))
  files.set('尚无截图尺寸.csv',csv(header,lines.filter(r=>!r[5])))
  files.set('图鉴缺少获取方式.csv',csv(['模型号','家具名称','图鉴号','分类','原表szSource'],info.missingAcquisition.map(id=>{
    const t=base.byModel[id];return [id,t.name,t.catalogId,t.category,'未标注']
  })))
  files.set('多视角测量依据.json',JSON.stringify({schema:M.schema,records,summary:auditInfo,method:base.guide.geometry.measurement.multiView,photos},null,2))
  files.set('总库核验.json',JSON.stringify({catalog:info,photos:auditInfo,coverage:{prior:old.index.coverage.screenshotModels,after:lib.index.coverage.screenshotModels,
    totalRecords:lib.measurements.length,xyz:lib.index.coverage.xyzMeasured},checks:['模型号、图鉴号唯一','短编号、名称与图鉴号反查','图鉴原字段与总库对照','样件键与来源格式','第四轮点位、回导位置、旋转、倍率','镜像一致','旧测量、样件与图鉴尺寸保留']},null,2))
  const count=lib.index.coverage.screenshotModels
  files.set('复核说明.txt',[
    '第四轮校准复核   2026-12-21','',
    '家具总库共 '+info.count+' 款。第四轮选取 152 款。已有 A 排 14 款，本次新增 '+images.size+' 款、'+records.length+' 条轴向记录。合计 '+count+' 款有截图估测，'+(152-count)+' 款仍缺尺寸。',
    '先看「第四轮152款逐件核对.csv」。只看没有尺寸的点位请打开「尚无截图尺寸.csv」。空白值为未知，正负偏移以蓝图摆放点为原点。',
    '图1至图4按本次附件顺序，图0是第四轮目录原有的斜俯图。表内锚点是蓝图坐标的投影，不代表该处物体已辨认。原图和可复算文件在家园设计器/数据存档/2026-12-21/多视角校准。',
    '打开蓝图工坊的家具图鉴，按模型号或点位搜索。截图测量中的复查功能可查看每件校正工作图。工作图底边的线段使用校正比例，不能直接套用到原图。',
    '正视框用摆放点所在竖直平面，俯视框用其水平面。数字按米取到两位供复核，精度取决于视角、离面深度和像素，不能用作精确碰撞。地块高度限制与单件高度分别记录。',
    'B01 和 B02 只估测竖向跨度。B03、B05 与旧设计有分歧。B08 等多视图剪影交集是独立复核线索。原始外框、预览几何和蓝图均保留。','',
    '下一批优先近拍 D、E 排的小件和 B 排枯木。每张只覆盖几件，保留清晰网格、已知长度的同平面标尺和点位编号。正视补宽高，垂直俯视补宽深。标明放大倍率。侧视拍薄件，并避开相邻排遮挡。',
    '图鉴补充使用项目原有魔盒快照。明确为否的连排、交互和测试标记已写回。catalogExtra 保留图鉴非空补充字段。原始获取方式缺失的 '+info.missingAcquisition.length+' 款另列清单。'
  ].join('\r\n'))
  files.set('获取方式补充核对.csv',csv(['模型号','家具名称','图鉴号','核对结果','历史线索（未核实当前国服）','来源','链接'],info.missingAcquisition.map(id=>{
    const t=base.byModel[id],h=t.acquisitionHint
    return [id,t.name,t.catalogId,t.forTest?'测试项':h?'有历史资料':'待核',h?.method,h?.source,h?.url]
  })))
  return files
}
function save(data){
  const result=JSON.stringify(data.lib),baseBytes=JSON.stringify(data.lib.base)
  const changes=[[dbFile,prior,result],[mirrorFile,copy,baseBytes]].map(([file,before,value])=>{
    const current=sha(read(file))
    const staged=file===dbFile?'a8a7b22be02ebd58a238d8e704394c03e1ce5e589b78038a1b39246bc8ddbd84':'e87350644bca3d11955bc4e4b14e8c6baf80ae507aeb9a12f07adaff44df68f8'
    assert(current===sha(before)||current===sha(value)||current===staged,'文件已有新更改，停止覆盖 '+file)
    return {file,current,value,tmp:file+'.'+process.pid+'.tmp'}
  }).filter(j=>sha(j.value)!==j.current)
  function store(dir,files){
    fs.mkdirSync(dir,{recursive:true})
    for(const [name,bytes] of files){
      const file=path.join(dir,name)
      if(!fs.existsSync(file))fs.writeFileSync(file,bytes,{flag:'wx'})
      assert.equal(sha(read(file)),sha(bytes),file)
    }
  }
  store(path.join(__dirname,'校正图'),data.images)
  store(out,exportData(data))
  equal(M.restore(read(path.join(out,'多视角测量依据.json')).toString()),data.records)
  for(const j of changes){
    fs.writeFileSync(j.tmp,j.value,{flag:'wx'})
    assert.equal(sha(JSON.stringify(JSON.parse(read(j.tmp)))),sha(j.value))
  }
  for(const j of changes)assert.equal(sha(read(j.file)),j.current)
  for(const j of changes)fs.renameSync(j.tmp,j.file)
  const actual=JSON.parse(read(dbFile))
  equal(actual.base,JSON.parse(read(mirrorFile)),'镜像不一致')
  equal(actual.measurements.map(M.validate),actual.measurements)
  console.log('写入',changes.length,'份库',sha(read(dbFile)),sha(read(mirrorFile)))
}
module.exports={prepare,exportData}
if(require.main===module){
  const result=prepare()
  if(process.argv.includes('--write'))save(result)
}

