'use strict'
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const {glb,hsem,LIMIT}=require('./readers.cjs')
const sha=data=>crypto.createHash('sha256').update(data).digest('hex')
const norm=f=>f.replaceAll('\\','/').toLowerCase().normalize('NFC')
function indexGroups(idx,master){
  const groups=new Map(),names=new Map(),ids=new Map(),digests=new Map()
  for(const m of Object.values(idx.byModel)){
    if(!m.confirmed||m.table!=='resources'||m.kind!=='mesh')continue
    const base=master.base.byModel[m.model]
    if(!base||base.name!==m.name||base.catalogId!==m.catalogId||base.furnitureId!==m.furnitureId||base.furnitureType!==m.type)
      throw Error('索引与家具总库不一致，请先复核编号 '+m.model)
    const key=norm(m.resourcePath),file=path.posix.basename(key)
    if(!groups.has(key))groups.set(key,{key,path:m.resourcePath,members:[],incoming:[]})
    const g=groups.get(key)
    g.members.push(m)
    ids.set(m.model,g)
    names.set(file,names.has(file)&&names.get(file)!==g?null:g)
    if(m.glb){
      g.sample=m
      for(const hash of [m.glb.sha256,m.glb.sourceMeshSha256])if(hash)digests.set(hash,g)
    }
  }
  return {groups,names,ids,digests}
}
function identify(file,lookup){
  const s=norm(file),parsed=path.posix.parse(s)
  if(!['.mesh','.glb'].includes(parsed.ext))throw Error('仅支持单件 .Mesh 或 .glb，其他类型需另查装配关系或格式')
  const stem=parsed.name.replace(/\.mesh$/,''),key=stem+'.mesh'
  const id=/^(?:furniture-)?(\d+)$/.exec(stem)
  if(id){
    const group=lookup.ids.get(Number(id[1]))
    if(!group)throw Error('编号未绑定到已核对的独立网格')
    return {group,match:'手工编号'}
  }
  const full=(parsed.dir?parsed.dir+'/':'')+key,anchor=full.lastIndexOf('data/source/home/')
  if(anchor>=0){
    const group=lookup.groups.get(full.slice(anchor))
    if(!group)throw Error('完整资源路径不一致，未按短名降级匹配')
    return {group,match:'完整路径'}
  }
  const group=lookup.names.get(key)
  if(group===null)throw Error('文件名对应多个资源，请保留完整路径')
  if(!group)throw Error('未找到完全相同的资源文件名')
  return {group,match:'资源文件名'}
}
function walk(dir,visit,issue,depth=0){
  let list
  try{
    const st=fs.lstatSync(dir)
    if(st.isSymbolicLink()||!st.isDirectory()||depth>40)throw Error('跳过链接、非目录或过深目录')
    list=fs.readdirSync(dir,{withFileTypes:true})
  }catch(e){issue(dir,e.message);return}
  for(const f of list){
    const p=path.join(dir,f.name)
    if(f.isDirectory())walk(p,visit,issue,depth+1)
    else if(f.isFile())visit(p)
    else issue(p,'跳过链接或特殊文件')
  }
}
function loadFile(file){
  const st=fs.lstatSync(file)
  if(!st.isFile()||st.isSymbolicLink()||st.size>LIMIT)throw Error('仅支持不超过 64 MiB 的普通文件')
  const data=fs.readFileSync(file)
  if(data.length!==st.size||fs.statSync(file).mtimeMs!==st.mtimeMs)throw Error('文件正在写入，请稍后重新扫描')
  return data
}
function scan(roots,lookup,notify){
  const owners=new Map()
  for(const [i,dir] of roots.entries()){
    const short=p=>(i?'附加目录/':'待解析/')+path.relative(dir,p).replaceAll('\\','/')
    walk(dir,file=>{
      const label=short(file)
      try{
        const {group,match}=identify(file,lookup)
        const digest=sha(loadFile(file))
        if(lookup.digests.has(digest)&&lookup.digests.get(digest)!==group)throw Error('文件哈希与其他已知资源相同，请检查命名')
        if(!owners.has(digest))owners.set(digest,new Set())
        owners.get(digest).add(group.key)
        group.incoming.push({file,label,match,digest})
      }catch(e){notify(label,'跳过',e.message)}
    },(p,reason)=>notify(short(p),'跳过',reason))
  }
  for(const g of lookup.groups.values()){
    if(g.incoming.some(f=>owners.get(f.digest).size>1))g.issue='同一文件内容被标成不同路径'
    if(new Set(g.incoming.map(x=>x.digest)).size>1)g.issue='同一路径对应多个不同文件'
    g.incoming.sort((a,b)=>Number(a.match==='手工编号')-Number(b.match==='手工编号'))
    if(g.issue)for(const f of g.incoming)notify(f.label,'冲突',g.issue,g)
  }
}
function parseInput(g){
  const f=g.incoming[0],data=loadFile(f.file)
  if(sha(data)!==f.digest)throw Error('扫描后文件已变化')
  const mesh=/\.mesh$/i.test(f.file)
  const geometry=(mesh?hsem:glb)(data)
  return {geometry,origin:f.label,match:f.match,sha256:f.digest,...(f.ugc?{ugc:f.ugc}:{})}
}
function reference(g,networkDir){
  const m=g.sample,ref=m.glb
  if(!/^GLB\/(?:furniture|model)-\d+\.glb$/.test(ref.file))throw Error('参考样本路径异常')
  const data=loadFile(path.join(networkDir,ref.file))
  if(sha(data)!==ref.sha256)throw Error('参考样本哈希与清单不符')
  const geometry=glb(data)
  if(geometry.vertexCount!==ref.vertexCount||geometry.triangles!==ref.triangles||
    ['minM','maxM'].some(k=>geometry[k].some((n,i)=>Math.abs(n-ref[k][i])>1e-6)))throw Error('参考样本与核验索引不一致')
  return {geometry,origin:'网络模型核验/'+ref.file,sha256:ref.sha256,match:'本地核验样本'}
}
module.exports={loadFile,sha,indexGroups,identify,scan,parseInput,reference}
