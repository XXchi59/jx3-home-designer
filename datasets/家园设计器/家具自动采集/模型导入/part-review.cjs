'use strict'
// Keep secondary geometry for meshes rejected by the editor validator outside the accepted index.
const path=require('node:path'),fs=require('node:fs')
const {read,norm,dir,indexFile,write}=require('./editor-index.cjs'),{out}=require('./archive-models.cjs')
const {hsem}=require('./readers.cjs'),{sha}=require('./input.cjs'),{analyze}=require('./projection.cjs')
const {csv,diagram}=require('./report.cjs')
const {target}=require('./sync-ugc.cjs')
function run(){
  const manifest=read(path.join(out,'归档记录.json')).byPath,idx=read(indexFile).byModel
  const validation=read(path.join(dir,'文件头交叉核对.json'))
  const sub=path.join(target,'未通过校验的部件')
  const rows=[['涉及型号','家具名','校验问题','部件路径','候选宽 m','候选高 m','候选深 m','部件参考图','SHA256']]
  for(const [k,msg] of validation.errors){
    const r=manifest[k]
    if(!r?.basis.startsWith('部件')||norm(r.asset)!==k)continue
    const name=r.models.map(m=>idx[m]?.name).join('、'),file=path.join(out,r.asset)
    const b=fs.readFileSync(file)
    if(sha(b)!==r.sha256)throw Error('校验状态已变化 '+k)
    const stem=r.assetId+'-'+path.basename(k,'.mesh'),label=msg.includes('common tag')?'缺少文件标识':'包围盒块范围异常'
    let d=null,image=null
    try{d=analyze(hsem(b))}catch{}
    if(d){
      const review=['未通过编辑器校验，仅为独立子件候选，不计入整件测量',label]
      const item={model:r.models.join('/'),name:name+' · 部件候选',sizeM:d.sizeM,centerM:d.centerM,review}
      image=stem+'.svg'
      write(image,diagram(item,d),sub)
      write(stem+'.json',JSON.stringify({accepted:false,asset:r.asset,models:r.models,review,error:msg,sha256:r.sha256,geometry:d}),sub)
    }
    rows.push([r.models.join(' '),name,label,k,...(d?.sizeM||[null,null,null]),image,r.sha256])
  }
  write('独立部件候选.csv',csv(rows),sub)
  console.log('单列待核部件',rows.length-1,'可解析几何',rows.slice(1).filter(r=>r[7]).length)
}
if(require.main===module)run()
module.exports={run}
