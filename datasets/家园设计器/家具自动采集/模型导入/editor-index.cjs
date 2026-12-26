'use strict'
// 用编辑器附带的资产搜索索引做只读路径核对。索引只描述构建时的文件。
const fs=require('node:fs'), path=require('node:path'),{DatabaseSync}=require('node:sqlite')
const {csv}=require('./report.cjs')
const dir=path.join(__dirname,'编辑器核验')
const install=path.resolve(__dirname,'../../../编辑器/mydata')
const database=path.join(install,'EditorTool/QSceneEditor/ScriptPython/CLI/data/maps_source_asset_search_index.sqlite3')
const indexFile=path.resolve(__dirname,'../网络模型核验/已核验模型索引.json')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const norm=x=>(x||'').normalize('NFC').replaceAll('\\','/').toLowerCase()
function write(name,value,folder=dir){
  fs.mkdirSync(folder,{recursive:true})
  const dest=path.join(folder,name),tmp=dest+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,value,{flag:'wx'})
  fs.renameSync(tmp,dest)
}
function query(dbPath,targets){
  const db=new DatabaseSync(dbPath,{readOnly:true})
  try{
    const metadata=Object.fromEntries(db.prepare("SELECT key,value FROM metadata WHERE key IN ('completed','build_finished_at','schema_version','last_error','indexed_file_count')").all().map(x=>[x.key,x.value]))
    if(metadata.schema_version!=='3'||metadata.completed!=='True'||metadata.last_error)throw Error('编辑器资产索引版本不符或未完成构建')
    const byPath=new Map()
    let count=0
    const fields='id,relative_path,kind,size,scope,tags_text,file_exists'
    for(const a of db.prepare('SELECT '+fields+',root_name FROM assets').iterate()){
      count++
      if(a.root_name!=='client')continue
      const k=norm(a.relative_path)
      if(!targets.has(k))continue
      if(!byPath.has(k))byPath.set(k,[])
      byPath.get(k).push(a)
    }
    if(count!==Number(metadata.indexed_file_count))throw Error('编辑器索引行数与元数据不符')
    return {byPath,count,built:new Date(Number(metadata.build_finished_at)*1000).toISOString()}
  }finally{db.close()}
}
function reconcile(m,byPath,root){
  const matches=byPath.get(norm(m.resourcePath))||[]
  const a=matches.length===1?matches[0]:null
  const row={model:m.model,name:m.name,category:m.category,kind:m.kind||'unknown',catalogId:m.catalogId,sourcePath:m.resourcePath||null,
    assetId:a?.id??null,editorPath:a?.relative_path??null,indexedBytes:a?.size??null,editorType:a?.kind??null,
    tags:a?.tags_text||'',reference:Boolean(m.glb),verifiedPath:false,localPath:null,onDisk:false,issue:null}
  const expected={mesh:'mesh',prefab:'prefab',srt:'foliage',st:'foliage'}[m.kind]
  if(!m.confirmed)row.issue='原编号关联待核'
  else if(!expected||m.table!=='resources')row.issue='组合或笔刷需另核'
  else if(matches.length>1)row.issue='相同路径对应多条索引'
  else if(!a)row.issue='编辑器索引未收录'
  else if(a.kind!==expected||!a.file_exists||a.size<=0||!norm(a.relative_path).endsWith('.'+m.kind))row.issue='文件类型或元信息不符'
  else if(!/^data\/source\/home\//i.test(a.relative_path)||a.relative_path.split('/').some(x=>x==='..'||!x||x.includes(':')||x.includes('\\')))row.issue='不在家园正常路径内'
  else{
    row.verifiedPath=true
    // 资源浏览器「提取模型」保存到 UGC/IDE，原安装包的相对路径仍用于核验。
    const ugc=a.relative_path.replace(/^data\/source\/home\//i,'data/UGC/IDE/source/Home/')
    for(const relative of [ugc,a.relative_path]){
      const local=path.join(root,relative)
      if(!fs.existsSync(local))continue
      const stat=fs.lstatSync(local)
      if(!stat.isFile()||stat.isSymbolicLink())continue
      row.onDisk=true
      row.localPath=relative
      if(stat.size!==a.size)row.issue='本地文件长度与索引不一致'
      break
    }
  }
  return row
}
const focus=[19213,19212,11580,15094]
function priority(row){
  const i=focus.indexOf(row.model)
  if(i>=0)return i
  const k=['模块-门','模块-墙','模块-楼梯','模块-柱子','建筑-桥梁','建筑-院墙','建筑-连廊','模块-地板'].indexOf(row.category)
  return k<0?100:10+k
}
function build(){
  const idx=read(indexFile),master=read(path.resolve(__dirname,'../../家具总库/家具总库.json'))
  const catalog=Object.values(idx.byModel)
  if(catalog.length!==Object.keys(master.base.byModel).length)throw Error('总库已变化，需重新核对原编号')
  const {byPath,count,built}=query(database,new Set(catalog.map(m=>norm(m.resourcePath)).filter(Boolean)))
  const rows=catalog.map(m=>{
    const old=master.base.byModel[m.model]
    if(!old||old.name!==m.name||old.catalogId!==m.catalogId)throw Error('家具身份已变化 '+m.model)
    return reconcile(m,byPath,path.join(install,'client'))
  }).sort((a,b)=>priority(a)-priority(b)||a.model-b.model)
  const verified=rows.filter(r=>r.verifiedPath)
  const archiveFile=path.join(dir,'模型编辑器导出','归档记录.json')
  if(fs.existsSync(archiveFile)){
    const archived=read(archiveFile).byPath
    for(const r of verified){
      if(r.onDisk)continue
      const a=archived[norm(r.editorPath)]
      if(!a||a.assetId!==r.assetId||a.bytes!==r.indexedBytes||!a.models.includes(r.model))continue
      const rel='模型编辑器导出/'+r.editorPath
      if(fs.existsSync(path.join(dir,rel))&&fs.statSync(path.join(dir,rel)).size===a.bytes){
        r.onDisk=true
        r.localPath=rel
      }
    }
  }
  const groups=Map.groupBy(verified,r=>norm(r.editorPath))
  const tasks=[...groups.values()].map(arr=>({model:arr[0].model,models:arr.map(r=>r.model),name:arr[0].name,kind:arr[0].kind,
    asset:arr[0].editorPath,assetId:arr[0].assetId,bytes:arr[0].indexedBytes,localPath:arr[0].localPath,onDisk:arr[0].onDisk,reference:arr.some(r=>r.reference)}))
  const stats={total:rows.length,verifiedPathsByModel:verified.length,distinctPaths:tasks.length,
    other:rows.length-verified.length,ordinaryFiles:tasks.filter(r=>r.onDisk).length,
    byKind:Object.fromEntries(['mesh','prefab','srt','st'].map(k=>[k,{models:verified.filter(r=>r.kind===k).length,paths:tasks.filter(r=>r.kind===k).length}]))}
  const header=['型号','名称','分类','原类型','核对结果','编辑器索引ID','索引文件字节数','本机普通文件','已有独立参考','编辑器记录路径','原库资源路径','编辑器标签','本机相对路径']
  const records=rows.map(r=>[r.model,r.name,r.category,r.kind,r.issue||'完整路径和类型一致',r.assetId,r.indexedBytes,r.onDisk?'是':'未见',r.reference?'是':'',r.editorPath,r.sourcePath,r.tags,r.localPath])
  write('全库路径对照.csv',csv([header,...records]))
  write('未匹配与需复核.csv',csv([header,...records.filter((r,i)=>rows[i].issue)]))
  write('首批四件.csv',csv([header,...records.filter(r=>focus.includes(r[0]))]))
  write('去重测量清单.csv',csv([['主型号','名称','所有关联型号','类型','编辑器路径','编辑器索引ID','索引文件字节数','已有独立参考','本机相对路径'],
    ...tasks.map(t=>[t.model,t.name,t.models.join(' '),t.kind,t.asset,t.assetId,t.bytes,t.reference?'是':'',t.localPath])]))
  const snapshot={schema:'jx3.editor.catalog-check.v1',indexBuiltUTC:built,assetRows:count,stats,tasks}
  write('待测路径.json',JSON.stringify(snapshot,null,2))
  return snapshot
}
module.exports={build,reconcile,write,read,dir,install,indexFile,norm,focus,query}
if(require.main===module)console.log(build().stats)
