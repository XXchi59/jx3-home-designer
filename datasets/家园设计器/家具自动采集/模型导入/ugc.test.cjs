'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const os=require('node:os'),path=require('node:path'),fs=require('node:fs')
const {discover,flags,register}=require('./ugc.cjs')
const {reconcile,norm,read}=require('./editor-index.cjs')
const {classify,split}=require('./queue.cjs')
const {commit}=require('./sync-ugc.cjs')
function temp(t){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'jx3-ugc-test-'))
  t.after(()=>{if(path.dirname(folder)===os.tmpdir()&&path.basename(folder).startsWith('jx3-ugc-test-'))fs.rmSync(folder,{recursive:true,force:true})})
  return folder
}
function put(file,s=''){
  fs.mkdirSync(path.dirname(file),{recursive:true})
  fs.writeFileSync(file,s)
}
test('核验本地 UGC 独立路径，排除 LOD、同名异目录和非网格文件',t=>{
  const root=temp(t),dir=path.join(root,'data/UGC/IDE/source/Home')
  const file=path.join(dir,'furniture','Door.Mesh')
  put(file,'test');put(file+'.ini','[Display]\nbAutoProduceObstacle=1\n[Other]\nbLogicObstacle=1\n[DisplaySub-Lod0-Sub0]\nbLogicObstacle=0')
  put(path.join(dir,'furniture','Door_LOD2.mesh'))
  put(path.join(dir,'other','Door.Mesh'))
  const found=discover(dir)
  assert.equal(found.primary,2)
  assert.equal(found.lod,1)
  assert.equal(found.files.get('data/source/home/furniture/door.mesh').file,file)
  assert.deepEqual(flags(file),{Display:{bAutoProduceObstacle:1},'DisplaySub-Lod0-Sub0':{bLogicObstacle:0}})
  const k='data/source/home/furniture/Door.Mesh'
  const a={relative_path:k,kind:'mesh',file_exists:1,size:4}
  const m={resourcePath:k,kind:'mesh',confirmed:true,table:'resources'}
  const row=reconcile(m,new Map([[norm(k),[a]]]),root)
  assert.ok(row.onDisk);assert.equal(row.issue,null);assert.equal(row.localPath,'data/UGC/IDE/source/Home/furniture/Door.Mesh')
  const log=[]
  const r=register(dir,{ids:new Map(),groups:new Map()},'',(...e)=>log.push(e))
  assert.equal(r.unmapped,2);assert.equal(r.calibration,null)
  assert.equal(log.length,2);assert.ok(log.every(e=>e[1]==='未关联'))
})
test('小批次按文件夹去重，已测和待核对项不再请求，不混入预制体',()=>{
  const tasks=Array.from({length:54},(_,i)=>({asset:'data/source/home/'+(i===53?'b':'a')+'/'+i+'.Mesh',kind:'mesh',models:[i]}))
  tasks[0].models.push(88);tasks[1].kind='prefab'
  const byModel={0:{resourcePath:tasks[0].asset,ugc:{controlPassed:true}},3:{resourcePath:tasks[3].asset,ugc:{controlPassed:true}}}
  const c=classify(tasks,byModel,new Set([norm(tasks[2].asset)]))
  assert.deepEqual(c.done,[tasks[3]]);assert.deepEqual(c.review,[tasks[0],tasks[2]])
  assert.deepEqual(c.compound,[tasks[1]])
  const groups=split(c.pending)
  assert.deepEqual(groups.map(g=>g.items.length),[45,4,1])
  assert.deepEqual(groups.flatMap(g=>g.items),c.pending)
  assert.throws(()=>split(c.pending,51))
  assert.throws(()=>classify([...tasks,tasks[1]],{},new Set()))
})
test('缺失校准时不写库，历史记录和版本冲突保留，重复扫描无新增',t=>{
  const folder=temp(t),opts={folder,resultDir:folder}
  assert.throws(()=>commit({},opts),/校准/)
  assert.deepEqual(fs.readdirSync(folder),[])
  const testRow={model:900,sha256:'a'.repeat(64),name:'样例',resourcePath:'example.mesh',category:'模块-门',
    ugc:{controlPassed:true},detail:'test.json',diagram:'test.svg',review:[],priorSizeM:[1,2,null],sizeM:[1,2,1],
    deltaM:[0,0,null],usedVertices:3,triangles:1}
  const data={exportsFound:{calibration:{model:19213}},byModel:{900:testRow}}
  function files(){
    put(path.join(folder,'test.json'),JSON.stringify({...testRow,flatAxes:[],minM:[0,0,0],maxM:[1,2,1]}))
    put(path.join(folder,'test.svg'),'<svg/>')
  }
  files()
  assert.equal(commit(data,opts).added,1)
  assert.equal(commit(data,opts).added,0)
  testRow.sha256='b'.repeat(64)
  assert.throws(()=>commit(data,opts),/明细/)
  files()
  assert.equal(commit(data,opts).changed,1)
  assert.equal(commit({...data,byModel:{}},opts).retained,1)
  assert.equal(read(path.join(folder,'模型实测候选.json')).byModel[900].sha256,'a'.repeat(64))
})
test('本地监听在主网格稳定后同步，低精度文件不会再次触发',async t=>{
  const {watch}=require('./watch-ugc.cjs')
  const {setTimeout:wait}=require('node:timers/promises')
  const dir=temp(t)
  let count=0
  const monitor=watch({dir,delay:120,run:()=>count++})
  t.after(()=>monitor.close())
  async function until(n){
    for(let i=0;i<40&&count<n;i++)await wait(50)
    assert.equal(count,n)
  }
  await until(1)
  put(path.join(dir,'A_lod1.mesh'),'LOD')
  await wait(300)
  assert.equal(count,1)
  put(path.join(dir,'A.mesh'),'1')
  put(path.join(dir,'A.mesh.ini'),'[Display]')
  await until(2)
  monitor.close()
  put(path.join(dir,'B.mesh'),'2')
  await wait(200)
  assert.equal(count,2)
})
