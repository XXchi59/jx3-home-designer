'use strict'
// 只取图鉴已列出的公开缩略图，用于二维轮廓分析。优先复用已有参考图，按来源地址去重。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {setTimeout:wait}=require('node:timers/promises')
const {PNG}=require('../.fengdu-preview-build/node_modules/playwright-core/lib/utilsBundle.js')
const home=__dirname,dir=path.join(home,'数据存档','2026-12-17','家具外形')
const originals=path.resolve(home,'../.fengdu-preview-build/references')
const source=path.join(home,'数据存档','2026-12-16','魔盒图鉴','家具原始图鉴.json')
const hash=b=>crypto.createHash('sha256').update(b).digest('hex')
const load=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const manifest=path.join(dir,'采集记录.json')
function decode(b){
  if(b.length>2e6||b.readUInt32BE(16)!==256||b.readUInt32BE(20)!==256)throw Error('不符合 256 像素单幅图规格')
  return PNG.sync.read(b)
}
async function archive(){
  const db=load(path.join(home,'家具总库','家具总库.json')).base
  const rows=load(source).list
  const specs=require('./lib/specs.js').make(db)
  const focus=new Set(load(path.join(home,'第四轮补库（外形校准）','校准点位.json')).targets.map(r=>r.model))
  fs.mkdirSync(dir,{recursive:true})
  const entries=fs.existsSync(manifest)?load(manifest):{}
  const save=()=>{
    fs.writeFileSync(manifest+'.tmp',JSON.stringify(entries,null,2)+'\n')
    fs.renameSync(manifest+'.tmp',manifest)
  }
  const cache=new Map()
  let halt=false,count=0,errors=0
  for(const row of rows){
    const id=row.dwID,m=db.byModel[row.nRepresentID]
    const local=path.join(originals,id+'.png'),available=fs.existsSync(local)
    if(!available&&m.availability!=='returned'&&!m.batch03&&!specs[m.model]&&!focus.has(m.model))continue
    const url=m.preview
    if(m.catalogId!==id||!/^https:\/\/img\.jx3box\.com\/homeland\/homeland\/std\/data\/source\/home\/[^?#]+\.png$/i.test(url))continue
    const file=path.join(dir,id+'.png')
    const record={model:m.model,catalogId:id,url,frame:row.Frame}
    if(entries[id]?.sha256&&fs.existsSync(file)){
      if(hash(fs.readFileSync(file))!==entries[id].sha256)throw Error('已有档案摘要不一致 '+id)
      cache.set(url,file);continue
    }
    if(!available&&halt&&!cache.has(url))continue
    try{
      let bytes
      if(available||cache.has(url)){
        bytes=fs.readFileSync(available?local:cache.get(url))
        record.origin=available?'本地历史预览':'同图鉴路径复用'
      }else{
        await wait(280)
        const res=await fetch(url,{signal:AbortSignal.timeout(10000),redirect:'error'})
        if(!res.ok){
          if([401,403,429].includes(res.status))halt=true
          throw Error('HTTP '+res.status)
        }
        if(res.headers.get('content-type')?.split(';')[0]!=='image/png')throw Error('非 PNG 响应')
        bytes=Buffer.from(await res.arrayBuffer())
        record.origin='剑网3魔盒公开图鉴'
        record.fetchedAt=new Date().toISOString()
      }
      decode(bytes)
      record.sha256=hash(bytes)
      if(!fs.existsSync(file))fs.writeFileSync(file,bytes,{flag:'wx'})
      if(hash(fs.readFileSync(file))!==record.sha256)throw Error('档案不一致')
      cache.set(url,file);errors=0
    }catch(e){delete record.sha256;record.error=e.message;console.log(id,record.error);if(++errors>=4)halt=true}
    entries[id]=record
    if(++count%12===0)save()
    if(count%60===0)console.log('已检查',count)
  }
  save()
  console.log('归档',Object.keys(entries).length,'已验证图片',Object.values(entries).filter(r=>r.sha256).length)
}
function extract(db){
  const trace=require('./lib/silhouette.js').trace,out={}
  for(const [id,t] of Object.entries(load(manifest))){
    if(!t.sha256)continue
    const m=db.byModel[t.model]
    if(m.catalogId!==+id||m.preview!==t.url)throw Error('图鉴记录与模型不匹配 '+id)
    const b=fs.readFileSync(path.join(dir,id+'.png'))
    if(hash(b)!==t.sha256)throw Error('预览图校验失败 '+id)
    const info={catalogId:+id,frame:t.frame,sha256:t.sha256,width:256,height:256,origin:t.origin}
    if(t.frame){info.issue='图鉴指定帧号，暂不取整张图的轮廓'}
    else try{
      const r=trace(decode(b),{tolerance:24,minArea:6,simplify:1.5})
      Object.assign(info,{bounds:r.bounds,mode:r.mode,contours:r.contours,clipped:r.clipped,warnings:r.warnings})
    }catch(e){info.issue=e.message}
    out[t.model]=info
  }
  return out
}
module.exports={archive,extract,dir}
if(require.main===module)archive().catch(e=>{console.error(e);process.exitCode=1})
