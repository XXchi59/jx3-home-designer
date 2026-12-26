'use strict'
// 从总库已有的图鉴地址收集二维参考。无上传、无登录、无游戏进程访问。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const {setTimeout:wait}=require('node:timers/promises')
const {PNG}=require('../../.fengdu-preview-build/node_modules/playwright-core/lib/utilsBundle.js')
const root=__dirname, output=path.join(root,'结果'),cache=path.join(root,'图鉴缓存')
const read=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''))
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const atomic=(file,b)=>{
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,b,{flag:'wx'})
  fs.renameSync(tmp,file)
}
const legacy=path.join(root,'../数据存档/2026-12-17/家具外形')
const order=['模块-门','模块-墙','模块-楼梯','模块-柱子','建筑-桥梁','建筑-院墙','建筑-连廊','模块-地板','模块-阳台','建筑-积木']
const rank=m=>{const n=order.indexOf(m.category);return n<0?100:n}
function eligible(m){
  if(m.catalogExtra?.Frame>0||m.forTest)return false
  const s=m.preview
  return typeof s==='string' && /^https:\/\/img\.jx3box\.com\/homeland\/homeland\/std\/data\/(?:source|material)\/[^?#\\\s]+\.png$/i.test(s) &&
    !s.includes('..') && new URL(s).href===s
}
function decode(bytes){
  if(bytes.length<32||bytes.length>2e6||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.readUInt32BE(16)!==256||bytes.readUInt32BE(20)!==256)throw Error('非标准单张 256px PNG')
  return PNG.sync.read(bytes)
}
function collection(db){
  const known=new Map(),targets=new Map()
  for(const m of Object.values(db.byModel).sort((a,b)=>rank(a)-rank(b)||a.model-b.model)){
    if(!eligible(m))continue
    if(!targets.has(m.preview))targets.set(m.preview,[])
    targets.get(m.preview).push(m)
  }
  const prior=read(path.join(legacy,'采集记录.json'))
  for(const [id,r] of Object.entries(prior)){
    const m=db.byModel[r.model]
    if(r.sha256&&m?.catalogId===+id&&m.preview===r.url&&eligible(m)&&!r.frame){
      known.set(r.url,{path:path.join(legacy,id+'.png'),sha256:r.sha256,from:'原图鉴归档'})
    }
  }
  for(const url of targets.keys()){
    const file=path.join(cache,sha(url)+'.json')
    if(fs.existsSync(file)){
      const meta=read(file)
      if(meta.url!==url)throw Error('缓存图鉴地址不匹配')
      known.set(url,{...meta,path:path.join(cache,sha(url)+'.png'),from:'公开图鉴缓存'})
    }
  }
  for(const [url,k] of known){
    if(!fs.existsSync(k.path)){known.delete(url);continue}
    if(sha(fs.readFileSync(k.path))!==k.sha256)throw Error('图鉴缓存校验失败 '+k.path)
  }
  return {targets,known}
}
async function request(url){
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'image/png'}})
  if(!r.ok){await r.body?.cancel();throw Object.assign(Error('HTTP '+r.status),{status:r.status})}
  if(r.headers.get('content-type')?.split(';')[0]!=='image/png'||Number(r.headers.get('content-length'))>2e6){
    await r.body?.cancel();throw Error('内容类型或长度不符')
  }
  let n=0;const chunks=[]
  for await(const chunk of r.body){n+=chunk.length;if(n>2e6)throw Error('PNG 过大');chunks.push(chunk)}
  const b=Buffer.concat(chunks);decode(b)
  return b
}
async function download(pool,limit,priority=false){
  fs.mkdirSync(cache,{recursive:true})
  const log=path.join(cache,'失败记录.jsonl')
  const failed=new Map()
  if(fs.existsSync(log))for(const line of fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean)){
    const v=JSON.parse(line);failed.set(v.url,v)
  }
  let tried=0,received=0,consecutive=0,reason=''
  for(const [url,models] of pool.targets){
    if(tried>=limit)break
    if(pool.known.has(url)||(priority&&rank(models[0])>3))continue
    if(Date.now()-Date.parse(failed.get(url)?.time)<86400000)continue
    if(tried)await wait(400)
    tried++
    try{
      const bytes=await request(url)
      const meta={url,sha256:sha(bytes),time:new Date().toISOString()}
      const png=path.join(cache,sha(url)+'.png')
      atomic(png,bytes);atomic(path.join(cache,sha(url)+'.json'),JSON.stringify(meta))
      pool.known.set(url,{...meta,path:png,from:'公开图鉴缓存'})
      consecutive=0;received++
    }catch(e){
      fs.appendFileSync(log,JSON.stringify({url,time:new Date().toISOString(),error:e.message})+'\n')
      if([401,403,429].includes(e.status)||++consecutive>=4){reason=e.message;break}
    }
    if(tried%40===0)console.log('本批已检查',tried,'新增图片',received)
  }
  const info={tried,received,reason}
  console.log('本批图鉴采集',info)
  return info
}
module.exports={read,root,output,cache,sha,atomic,eligible,collection,download,decode}
if(require.main===module){
  const db=read(path.join(root,'../家具总库/家具总库.json')).base
  const target=collection(db)
  console.log('图鉴去重',target.targets.size,'已有缓存',target.known.size)
  if(process.argv.includes('--priority'))download(target,300,true).catch(e=>{console.error(e);process.exitCode=1})
}

