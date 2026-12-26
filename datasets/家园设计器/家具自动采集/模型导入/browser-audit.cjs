'use strict'
// 针对 Resource Browser 的 HttpFile(Data) 核对表。按完整目录匹配，不把同名资源认成新模型。
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const {norm,read,write}=require('./editor-index.cjs')
const {csv}=require('./report.cjs')
const {sha,loadFile}=require('./input.cjs')
const {root}=require('./ugc.cjs')
const {out}=require('./archive-models.cjs')
const dir=path.join(__dirname,'../../家具总库/编辑器实测')
const folder=path.dirname(root)
function inventory(){
  const {byModel}=read(path.join(dir,'蓝图模型索引.json'))
  const {byPath}=read(path.join(out,'归档记录.json'))
  const errors=read(path.join(dir,'部件核验.json')).errors
  const {data}=read(path.join(__dirname,'../../模型预览/索引.json'))
  const rows=[['家具型号','家具名','状态','资源类型','HttpFile(Data) 目录','资源文件名','本地下载核对','说明','归档 SHA256']]
  const missing=new Set()
  function add(p,key,state,reason){
    const r=byPath[key]
    assert(r&&r.models.includes(p.model)&&key.startsWith('data/source/')&&!key.includes('..')&&!key.includes(':'),key)
    const rel=r.asset.slice(5),dest=path.join(folder,rel.slice(7))
    let status='仅有编辑器归档'
    if(fs.existsSync(dest)&&!fs.lstatSync(dest).isSymbolicLink()){
      status=sha(loadFile(dest))===r.sha256?'已下载，与归档相同':'与归档不同，待独立复核'
    }
    rows.push([p.model,p.name,state,key.endsWith('.prefab')?'Prefab':'Mesh',path.posix.dirname(rel),path.posix.basename(rel),status,reason,r.sha256])
  }
  for(const [key,msg] of errors){
    for(const id of byPath[key].models){
      if(!byModel[id]||data[id].mesh)continue
      missing.add(id)
      add(byModel[id],key,'部件未通过校验',msg)
    }
  }
  for(const p of Object.values(byModel)){
    if(p.confirmed||!data[p.model].mesh)continue
    add(p,norm(p.resourcePath),'型号关联待核','仅按图鉴路径取得，需独立编号依据')
  }
  write('资源管理器待核清单.csv',csv(rows),dir)
  const remaining=[['家具型号','家具名','图鉴分类','类型','处理说明','资源路径']]
  for(const p of Object.values(byModel)){
    const m=data[p.model]
    if(m.mesh)continue
    const reason=missing.has(p.model)?'异常部件':p.brush?p.brush.mode:p.method==='特效或灯光辅助框'?'灯光或特效':'粒子资源'
    if(reason==='粒子资源'){
      const parts=read(path.resolve(dir,p.detail)).parts.filter(o=>o.modelPart)
      assert(parts.length&&parts.every(o=>/\.pss$/i.test(o.asset)),p.model+' 不能确定缺件原因')
    }
    remaining.push([p.model,p.name,p.category,reason,missing.has(p.model)?'不采用未通过校验的网格，详见资源管理器待核清单':
      p.brush?'按单元或地表规则处理，无固定整件外形':'无固定实体网格，不用辅助框替代实体',p.resourcePath])
  }
  write('工坊未显示灰模清单.csv',csv(remaining),dir)
  console.log({待核资源:rows.length-1,异常型号:missing.size,无整件网格:remaining.length-1})
}
if(require.main===module)inventory()
module.exports={inventory}
