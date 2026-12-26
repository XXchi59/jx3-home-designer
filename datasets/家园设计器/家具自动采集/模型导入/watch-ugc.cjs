'use strict'
// 按官方导出目录的事件合并扫描。只观察文件，不启动或遥控编辑器。
const fs=require('node:fs')
const {root}=require('./ugc.cjs')
const {sync}=require('./sync-ugc.cjs')
function watch({dir=root,run=sync,delay=10000,onError=e=>console.error('本轮同步未完成',e.message)}={}){
  if(!fs.existsSync(dir)||!fs.lstatSync(dir).isDirectory())throw Error('未找到编辑器提取目录')
  let timer=null,closed=false
  function schedule(){
    if(closed)return
    clearTimeout(timer)
    timer=setTimeout(()=>{
      timer=null
      try{run()}catch(e){onError(e)}
    },delay)
  }
  const monitor=fs.watch(dir,{recursive:true},(_,name)=>{
    if(!name||(/\.mesh(?:\.ini)?$/i.test(name)&&!/_lod\d+\.mesh(?:\.ini)?$/i.test(name)))schedule()
  })
  function close(){closed=true;clearTimeout(timer);monitor.close()}
  monitor.on('error',err=>{close();onError(err)})
  schedule()
  return {close}
}
module.exports={watch}
if(require.main===module){
  try{
    const w=watch()
    console.log('正在监听编辑器导出文件。主网格停止变化 10 秒后离线更新。按 Ctrl+C 即可结束。')
    process.once('SIGINT',()=>w.close())
  }catch(e){console.error(e.message);process.exitCode=1}
}
