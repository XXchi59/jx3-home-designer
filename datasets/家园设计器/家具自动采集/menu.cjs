'use strict'
const {spawnSync}=require('node:child_process')
const rl=require('node:readline').createInterface({input:process.stdin,output:process.stdout})
console.log('家具自动采集　所有结果单独保存，不修改总库。')
console.log('1  离线分析和汇总　不联网')
console.log('2  从公开图鉴继续采集 200 张后汇总')
console.log('3  从公开图鉴继续采集所有待下载的单图后汇总　可能需要数小时')
console.log('4  读取「边界试验/放入游戏回导」内的对照文件　不联网')
console.log('5  离线导入家具模型并生成三视图、水平截面与待取清单')
console.log('6  同步编辑器已提取的家具，生成实测补充表与剩余批次　不联网')
console.log('0  退出')
console.log('联网时只请求总库列出的公开图鉴图片，串行限速，不上传文件。中断后再次运行会复用已保存的图片。')
rl.question('输入编号后按回车，默认 1　',s=>{
  rl.close()
  const args={'1':['collect.cjs','--offline'],'2':['collect.cjs','--next'],'3':['collect.cjs','--all'],'4':['bounds.cjs'],'5':['模型导入/import.cjs'],'6':['模型导入/sync-ugc.cjs']}
  const k=s.trim()||'1'
  if(!Object.hasOwn(args,k))return
  const result=spawnSync(process.execPath,args[k],{cwd:__dirname,stdio:'inherit'})
  if(result.status!==0){process.exitCode=1;return}
  console.log(k==='6'?'请看「家具总库/编辑器实测」和「模型导入/结果/三视图」。':k==='5'?'请看「模型导入/结果」中的候选尺寸、三视图与导入日志。':k==='4'?'请看「边界试验/回导检查.txt」。':'请看「结果」目录中的全库索引、门墙对照图与候选库。')
})
