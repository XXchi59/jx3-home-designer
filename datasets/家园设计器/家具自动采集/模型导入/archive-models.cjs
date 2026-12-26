'use strict'
// Archive complete measurements from the model editor under the exact editor resource paths.
// The numeric staging names come from the local editor index. Never replace a different file.
const fs=require('node:fs'),path=require('node:path'),{sha,loadFile}=require('./input.cjs')
const {norm,read,dir,write}=require('./editor-index.cjs')
const stage=path.resolve(__dirname,'../../../.measure-runtime')
const out=path.join(dir,'模型编辑器导出')
const local=path.join(out,'data/source/home')
const source='QModelEditor/QxFileSystemAgent'
function archive(){
  const all=read(path.join(dir,'待测路径.json')).tasks
  const extra=path.join(dir,'补充路径.json')
  if(fs.existsSync(extra))all.push(...read(extra).tasks)
  const seen=new Set(),byPath={},errors=[],stats={}
  const exports=readIf(path.join(out,'归档记录.json'))
  const staged=new Set(fs.readdirSync(path.join(stage,'files')))
  const events=new Set(fs.readFileSync(path.join(stage,'events.log'),'utf8').split(/\r?\n/).map(s=>s.slice(20)).filter(s=>/^(ok|changed) \d+ \d+$/.test(s)).map(s=>s.split(' ').slice(1).join(' ')))
  for(const t of all){
    const k=norm(t.asset),id=t.assetId
    if(seen.has(id)||!Number.isSafeInteger(id)||id<1||!/^data\/source\//.test(k)||k.split('/').some(x=>!x||x.includes('..')||/[:*?"<>|\\]/.test(x))||!k.endsWith('.'+t.kind))throw Error('资源路径或编号异常 '+id+' '+k)
    seen.add(id)
    const file=path.join(stage,'files',id+'.'+t.kind)
    const dest=path.join(out,t.asset)
    if(!staged.has(path.basename(file))&&!exports?.byPath?.[k])continue
    try{
      const b=loadFile(fs.existsSync(file)?file:dest)
      const hash=sha(b)
      if(!events.has(id+' '+b.length)&&exports?.byPath?.[k]?.sha256!==hash)throw Error('无完整记录')
      const changed=!!t.bytes&&b.length!==t.bytes
      if(changed&&!(t.kind==='mesh'&&t.basis?.startsWith('部件')))throw Error('长度有变化 '+b.length+' / '+t.bytes)
      if(!b.length||t.kind==='mesh'&&b.toString('ascii',84,88)!=='HSEM')throw Error('文件头不符')
      if(fs.existsSync(dest)){
        if(sha(loadFile(dest))!==hash)throw Error('同路径版本冲突')
      }else{
        fs.mkdirSync(path.dirname(dest),{recursive:true})
        fs.writeFileSync(dest,b,{flag:'wx'})
      }
      byPath[k]={asset:t.asset,assetId:id,models:t.models,bytes:b.length,sha256:hash,kind:t.kind,basis:t.basis||'编辑器索引全路径'}
      if(changed)byPath[k].indexedBytes=t.bytes
      if(t.editorId)byPath[k].editorId=t.editorId
      stats[t.kind]=(stats[t.kind]||0)+1
    }catch(e){errors.push([id,k,e.message])}
  }
  write('归档记录.json',JSON.stringify({source,stats,errors,byPath}),out)
  console.log('归档',stats,'待核',errors.length,errors.slice(0,4))
}
function readIf(file){return fs.existsSync(file)?read(file):null}
module.exports={archive,out,local,stage,source,readIf}
if(require.main===module)archive()
