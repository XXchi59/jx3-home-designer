'use strict'
const path=require('node:path')
const {csv}=require('./report.cjs')
const {norm}=require('./editor-index.cjs')
const {discover,root}=require('./ugc.cjs')
function classify(ts,byModel,seen){
  const done=[],pending=[],review=[],compound=[]
  const keys=new Set()
  for(const t of ts){
    const k=norm(t.asset)
    if(keys.has(k)||!t.models?.length)throw Error('批次清单路径重复或编号丢失 '+k)
    keys.add(k)
    if(t.kind!=='mesh'){compound.push(t);continue}
    const ids=t.models.filter(id=>norm(byModel[id]?.resourcePath)===k&&byModel[id].ugc?.controlPassed)
    if(ids.length===t.models.length)done.push(t)
    else if(ids.length||seen.has(k))review.push(t)
    else pending.push(t)
  }
  return {done,pending,review,compound}
}
function split(tasks,max=45){
  if(!Number.isInteger(max)||max<1||max>50)throw Error('每批限定在 1 至 50 条之间')
  const groups=new Map()
  for(const t of tasks){
    const dir=path.posix.dirname(t.asset),key=norm(dir)
    if(!groups.has(key))groups.set(key,{dir,items:[]})
    groups.get(key).items.push(t)
  }
  const batches=[]
  for(const {dir,items} of groups.values()){
    for(let i=0;i<items.length;i+=max)batches.push({dir,items:items.slice(i,i+max)})
  }
  return batches
}
function queue(plan,db,folder,write,source=root){
  const {done,pending,review,compound}=classify(plan.tasks,db.byModel,discover(source).files)
  const batches=split(pending)
  const idx=[['本次批次','目录','待取主网格','涉及型号','首个资源名','末个资源名','索引大小合计 B']]
  const rows=[['本次批次','批内序号','主型号','名称','关联型号','检索词','编辑器资源路径','索引大小 B','有独立参考']]
  const name=t=>path.posix.basename(t.asset).replace(/\.mesh$/i,'')
  const ids=ts=>ts.reduce((n,t)=>n+t.models.length,0)
  for(const [i,{dir,items}] of batches.entries()){
    const label='B'+String(i+1).padStart(3,'0')
    idx.push([label,dir,items.length,ids(items),name(items[0]),name(items.at(-1)),items.reduce((n,t)=>n+t.bytes,0)])
    items.forEach((t,j)=>rows.push([label,j+1,t.model,t.name,t.models.join(' '),name(t),t.asset,t.bytes,t.reference?'是':'']))
  }
  const stats={measured:done.length,covered:ids(done),pending:pending.length,remainingIds:ids(pending),batches:batches.length,review:review.length,otherKinds:compound.length}
  write(path.join(folder,'剩余批次.csv'),csv(idx))
  write(path.join(folder,'分批待取明细.csv'),csv(rows))
  write(path.join(folder,'已提取待核对.csv'),csv([['主型号','名称','关联型号','编辑器资源路径'],...review.map(t=>[t.model,t.name,t.models.join(' '),t.asset])]))
  return stats
}
module.exports={classify,split,queue}
