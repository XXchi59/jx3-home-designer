'use strict'
// 只选择家园条目直接引用的网格，以及编辑器索引中与连排基名严格匹配的高精度部件。
const fs=require('node:fs'), path=require('node:path'),{DatabaseSync}=require('node:sqlite')
const {dir,indexFile,read,norm,install,write}=require('./editor-index.cjs')
const {out}=require('./archive-models.cjs')
const {sha}=require('./input.cjs')
const dec=new TextDecoder('gb18030')
function build(){
  const refs=new Map(),idx=Object.values(read(indexFile).byModel)
  const br=new Map(idx.filter(x=>x.kind==='brushes').map(x=>[norm(x.resourcePath).replace(/\.(srt|st)$/,''),x.model]))
  function add(p,models,kind){
    const asset=p.replaceAll('\\','/'),k=norm(asset)
    if(!/^data\/source\/.+\.(mesh|srt|st)$/.test(k)||k.includes('..')||/[\t\r\n:*?<>"|]/.test(k)||/_lod\d+\./.test(k)||k.includes('/selectbox'))return
    if(!refs.has(k))refs.set(k,{asset,parents:new Set(),brushes:new Set()})
    for(const id of models)refs.get(k)[kind].add(id)
  }
  for(const r of Object.values(read(path.join(out,'归档记录.json')).byPath)){
    if(!['prefab','group'].includes(r.kind)||r.basis.startsWith('部件'))continue
    const b=fs.readFileSync(path.join(out,r.asset))
    if(sha(b)!==r.sha256)throw Error(r.asset)
    const s=dec.decode(b)
    if(r.kind==='group'){
      for(const m of s.matchAll(/^MeshName=([^\r\n]+)/gm))add(m[1].trim(),r.models,'parents')
    }else{
      function walk(v){
        if(v.comRender?.actorModel?.toLowerCase().endsWith('.mesh'))add(v.comRender.actorModel,r.models,'parents')
        for(const e of Object.values(v.comGroup?.elements||{}))if(e?.comBasic)walk(e)
      }
      walk(JSON.parse(s).prefab)
    }
  }
  const db=new DatabaseSync(path.join(install,'EditorTool/QSceneEditor/ScriptPython/CLI/data/maps_source_asset_search_index.sqlite3'),{readOnly:true})
  try{
    for(const a of db.prepare("SELECT id,relative_path,size FROM assets WHERE root_name='client' and kind in ('mesh','foliage') and file_exists=1").iterate()){
      const k=norm(a.relative_path)
      if(k.startsWith('data/source/home/')){
        const base=k.replace(/_[a-z0-9]+_hd\.(mesh|srt|st)$/,'')
        if(br.has(base)&&base!==k)add(a.relative_path,[br.get(base)],'brushes')
      }
      if(refs.has(k))Object.assign(refs.get(k),{asset:a.relative_path,editorId:a.id,bytes:a.size})
    }
  }finally{db.close()}
  const parts=[...refs.values()].map(v=>({...v,parents:[...v.parents],brushes:[...v.brushes]}))
  write('部件引用.json',JSON.stringify({parts}))
  const missing=[...br.values()].filter(i=>!parts.some(p=>p.brushes.includes(i)))
  console.log('引用文件',parts.length,'有索引',parts.filter(x=>x.editorId).length,'笔刷部件',parts.filter(x=>x.brushes.length).length,'无部件笔刷',missing,'字节',parts.reduce((n,x)=>n+(x.bytes||0),0))
}
if(require.main===module)build()
