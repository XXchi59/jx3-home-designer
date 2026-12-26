'use strict'
const fs=require('node:fs'),path=require('node:path')
const C=require('./catalog.cjs'),S=require('../lib/silhouette.js'),{profile}=require('./profiles.cjs')
const {read,output,root,atomic}=C
const {resolveAll}=require('../lib/preview.js')
function csv(lines){
  return '\ufeff'+lines.map(row=>row.map(v=>'"'+String(v??'').replace(/^([=+@\-\t\r])/,(match)=>typeof v==='string'?"'"+match:match).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n'
}
function getShape(bytes){
  const im=C.decode(bytes)
  const {bounds,mode,area,clipped,contours,warnings}=S.trace(im,{minArea:6,simplify:1.5,tolerance:24})
  return {im,shape:{bounds,mode,area,clipped,contours,warnings}}
}
const round=n=>Number.isFinite(n)?+n.toFixed(3):null
function collect(lib,pool){
  const b=lib.base,ms=Object.values(b.byModel)
  const resolved=resolveAll(Object.fromEntries(ms.map(m=>[m.model,m.geometry])),lib.measurements)
  const byModel={},images={},failed={}
  const header=['模型号','图鉴号','家具名','分类','图鉴轮廓','三轴参考来源','参考宽X米','参考高Y米','参考深Z米','中心偏移已齐','截图轴','独立样件','校正结果','近底空白宽米','近底空白高米','空白矩形底距框底米','注意','图鉴地址']
  const lines=[header],table=[header],gallery=[]
  const stats={models:ms.length,validModels:0,uniqueUrls:pool.targets.size,cachedUrls:pool.known.size,remainingUrls:pool.targets.size-pool.known.size,
    previous:0,outline:0,added:0,outlineWarnings:0,failedModels:0,xyzRef:0,centerRef:0,photoModels:0,rectified:0,doors:0,walls:0,doorSpaces:0,wallSpaces:0}
  for(const m of ms){
    const id=m.model,g=resolved[id],url=m.preview,hit=pool.known.get(url),old=b.measurement.images[id]
    const axes=lib.index.byModel[id].axes
    const rec=byModel[id]={model:id,catalogId:m.catalogId,name:m.name,category:m.category,source:url,
      sizeM:g.size,offsetM:g.offset,sourceM:g.source,conflict:!!g.conflict,level:g.level,photoAxes:axes,
      template:!!b.templates[id],collision:null,passable:null}
    const xyz=g.size.every(x=>Number.isFinite(x)&&x>0)
    const center=xyz&&g.offset.every(Number.isFinite)&&!g.conflict
    if(axes)stats.photoModels++
    if(xyz)stats.xyzRef++
    if(center)stats.centerRef++
    if(old?.contours?.length)stats.previous++
    if(C.eligible(m))stats.validModels++
    if(!C.eligible(m))rec.status=m.forTest?'测试项':m.catalogExtra?.Frame>0?'多帧待分离':'无适用单图'
    else if(!hit)rec.status='待下载'
    else{
      let im
      try{
        if(!images[hit.sha256]){
          const result=getShape(fs.readFileSync(hit.path))
          im=result.im
          images[hit.sha256]=result.shape
        }
        rec.image=hit.sha256
        rec.imageOrigin=hit.from
        rec.status=old?.contours?.length?'原库已收录':'新增图鉴轮廓'
        stats.outline++
        if(!old?.contours?.length)stats.added++
        if(images[rec.image].warnings.length)stats.outlineWarnings++
        if(['模块-门','模块-墙'].includes(m.category)){
          const door=m.category==='模块-门'
          stats[door?'doors':'walls']++
          im??=C.decode(fs.readFileSync(hit.path))
          const q=profile(im,m,g,images[rec.image])
          rec.front=q||{issue:'缺少相符的薄板规格或图名依据'}
          if(q?.grid&&!q.issue)stats.rectified++
          if(q?.opening)stats[door?'doorSpaces':'wallSpaces']++
          gallery.push(rec)
        }
      }catch(e){
        if(rec.image)throw e
        rec.status='提取失败';rec.error=e.message;failed[id]=e.message;stats.failedModels++
      }
    }
    const f=rec.front,r=f?.opening
    const warning=[rec.error,g.conflict?'尺寸冲突':'',...(images[rec.image]?.warnings||[]),f?.issue,
      r?'仅为投影空白，未验证通行':''].filter(Boolean).join(' / ')
    const entry=[id,m.catalogId,m.name,m.category,rec.status,g.source,...g.size.map(round),center?'是':'否',axes,rec.template?'有':'无',
      !f?'':f.issue?'待核':r?'近底空白候选':'未检出近底大块空白',r?.widthM,r?.heightM,r?.bottomFromFrameM,warning,url]
    lines.push(entry)
    if(f)table.push(entry)
  }
  stats.distinctOutlines=Object.keys(images).length
  return {lines,table,gallery,data:{schema:'jx3.appearance.candidates.v1',
    notes:['图鉴为无标尺的二维投影。相同图像只共享形状，不共享尺寸。','front 为薄片规格四角透视校正候选，grid 与轮廓以左上为原点，像素向右、向下。opening 为近下缘的大块空白矩形，不等于门槛或角色净空。','sizeM 和 offsetM 沿用原有参考，含截图估测。collision 与 passable 保留未知，不将树冠视为实体。'],
    stats,images,byModel,failed}}
}
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
function sheet(rows,images){
  const tiles=rows.filter(m=>m.category==='模块-门'||m.front?.opening).sort((a,b)=>Number(b.category==='模块-门')-Number(a.category==='模块-门')||a.model-b.model)
  const W=1220,H=110+Math.ceil(tiles.length/4)*248
  const draw=(p,x,y,w,h)=>{
    const [a,b]=p.grid||[256,256],scale=Math.min(w/a,h/b)
    const d=p.contours.map(q=>'M'+q.points.map(v=>v.join(' ')).join('L')+'Z').join('')
    const r=p.opening?.rectPx
    return '<g transform="translate('+(x+(w-a*scale)/2)+' '+(y+(h-b*scale)/2)+') scale('+scale+')"><path fill="#315c69" fill-rule="evenodd" d="'+d+'"/>'+
      (r?'<rect x="'+r[0]+'" y="'+r[1]+'" width="'+(r[2]-r[0])+'" height="'+(r[3]-r[1])+'" fill="#f3c16c" stroke="#af6813" stroke-width="1.2"/>':'')+'</g>'
  }
  const label=(x,y,s,sz=13,col='#253d47')=>'<text x="'+x+'" y="'+y+'" fill="'+col+'" font-size="'+sz+'">'+escape(s)+'</text>'
  const items=tiles.map((m,i)=>{
    const p=m.front,o=p.opening
    return '<g transform="translate('+(18+298*(i%4))+' '+(96+248*Math.floor(i/4))+')"><rect width="288" height="237" rx="8" fill="white"/>'+
      label(14,25,m.model+'　'+m.name,15)+label(14,48,'原投影',12)+label(150,48,'校正参考',12)+draw(images[m.image],10,56,127,126)+
      (p.grid?draw(p,150,56,127,126):label(162,123,'待复核'))+
      label(14,204,p.issue||(!o?'未检测到近底大块空白':'空白矩形约 '+o.widthM.toFixed(2)+' × '+o.heightM.toFixed(2)+' 米'),13,o?'#96590e':'#51656a')+
      label(14,224,m.category+'　'+(p.issue?'不作通行判断':'规格估算，未验证通行'),12,'#586f77')+'</g>'
  })
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" font-family="Microsoft YaHei,sans-serif"><rect width="100%" height="100%" fill="#edf2f2"/>'+
    label(24,40,'门墙开口复核',24)+label(24,70,'蓝色为图鉴轮廓，金色为校正后接近底边的内接空白矩形。只列门组件与有空白候选的墙，不能据此判断实际碰撞。',15)+items.join('')+'</svg>'
}
function save(lib,pool){
  const {data,lines,table,gallery}=collect(lib,pool)
  fs.mkdirSync(output,{recursive:true})
  atomic(path.join(output,'全库采集索引.csv'),csv(lines))
  atomic(path.join(output,'门墙开口候选.csv'),csv(table))
  atomic(path.join(output,'门墙轮廓对照.svg'),sheet(gallery,data.images))
  atomic(path.join(output,'几何候选库.json'),JSON.stringify(data))
  console.log('离线分析完成',data.stats)
  return data
}
async function main(){
  const arg=process.argv[2]||'--offline'
  if(!['--offline','--next','--all'].includes(arg))throw Error('请选择 --offline、--next 或 --all')
  const lib=read(path.join(root,'../家具总库/家具总库.json')),pool=C.collection(lib.base)
  if(arg!=='--offline')await C.download(pool,arg==='--all'?pool.targets.size:200)
  save(lib,pool)
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={collect,sheet,save}

