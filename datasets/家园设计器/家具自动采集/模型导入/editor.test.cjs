'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {reconcile,read,dir,indexFile,norm}=require('./editor-index.cjs')
const {runLive,decode,calibrate,disk,preview}=require('./editor-measure.cjs')
const plan=read(path.join(dir,'待测路径.json'))
const master=read(indexFile).byModel
const ref=master[19213].glb
const [door]=plan.tasks
function temp(t){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'jx3-editor-test-'))
  t.after(()=>{
    if(path.dirname(d)===os.tmpdir()&&path.basename(d).startsWith('jx3-editor-test-'))fs.rmSync(d,{recursive:true,force:true})
  })
  return d
}
function bounds(factor=100){return {min:ref.minM.map(x=>x*factor),max:ref.maxM.map(x=>x*factor)}}
function fileSample(task){
  return {geometry_stats:{path:{exists:true,client_relative_path:task.asset},has_position:true,has_faces_index:true,file_size:task.bytes,vertex_count:248,face_count:192},
    validation:{valid:true},local_bbox:{bbox:bounds()}}
}
function previewSample(task){
  return {asset:{canonical_path:task.asset},preview_available:true,preview:{added_to_preview_layer:true,removed_from_preview_layer:true},local_bbox:bounds(1)}
}
test('按完整路径去重，所有关联编号回查原表，首批四件顺序正确',()=>{
  const ids=new Set(),paths=new Set()
  for(const t of plan.tasks){
    assert.ok(!paths.has(norm(t.asset)));paths.add(norm(t.asset))
    for(const id of t.models){
      assert.ok(!ids.has(id));ids.add(id)
      assert.equal(norm(master[id].resourcePath),norm(t.asset))
      assert.equal(master[id].confirmed,true)
    }
  }
  assert.equal(paths.size,plan.stats.distinctPaths)
  assert.equal(ids.size,plan.stats.verifiedPathsByModel)
  assert.equal(ids.size+plan.stats.other,plan.stats.total)
  assert.deepEqual(plan.tasks.slice(0,4).map(t=>t.model),[19213,19212,11580,15094])
})
test('不把编辑器索引中的文件存在标记当成本地文件，不用同名近似资源',t=>{
  const root=temp(t),m=master[19213],map=new Map()
  const a={relative_path:door.asset,kind:'mesh',file_exists:1,size:door.bytes}
  map.set(norm(a.relative_path),[a])
  const row=reconcile(m,map,root)
  assert.ok(row.verifiedPath);assert.ok(!row.onDisk)
  assert.ok(!reconcile({...m,resourcePath:'data/source/home/other/'+path.basename(door.asset)},map,root).verifiedPath)
  map.get(norm(a.relative_path)).push(a)
  assert.ok(!reconcile(m,map,root).verifiedPath)
})
test('模拟两种接口的单位、轴顺序、计数和预览清理校验',()=>{
  const f=fileSample(door),p=previewSample(door)
  assert.equal(calibrate(decode(door,disk,f),ref),100)
  assert.equal(calibrate(decode(door,preview,p),ref),1)
  const r=decode(door,disk,f)
  assert.throws(()=>calibrate({...r,faces:191},ref),/计数/)
  assert.throws(()=>calibrate({...r,vertices:246},ref),/计数/)
  p.local_bbox.min[0]+=.01
  assert.throws(()=>calibrate(decode(door,preview,p),ref),/毫米/)
  p.preview.removed_from_preview_layer=false
  assert.throws(()=>decode(door,preview,p),/清理/)
  f.geometry_stats.path.client_relative_path=plan.tasks[1].asset
  assert.throws(()=>decode(door,disk,f),/校验/)
})
test('模拟无本地 Mesh 时走临时预览，结果保留未知碰撞和顶点',async t=>{
  const output=temp(t),calls=[]
  const send=async (cmd,params)=>{
    calls.push(cmd)
    if(cmd==='system.ping')return {message:'pong'}
    if(cmd===disk)throw Object.assign(Error('mock missing'),{code:'mesh_file_not_found'})
    return previewSample(plan.tasks.find(x=>x.asset===params.asset))
  }
  const {report}=await runLive(plan.tasks,{send,withPreview:true,limit:4,output})
  assert.equal(report.samples.length,4)
  assert.equal(report.samples[3].model,15094)
  assert.equal(calls.filter(c=>c===disk).length,1)
  for(const item of report.samples){assert.equal(item.vertices,null);assert.equal(item.collision,null);assert.equal(item.passable,null)}
})
test('模拟对照件不通过时停止，禁止继续查询其他型号',async t=>{
  const output=temp(t),calls=[]
  const send=async (cmd,params)=>{
    if(cmd==='system.ping')return {message:'pong'}
    calls.push(params.asset)
    const f=fileSample(door);f.geometry_stats.vertex_count=1
    return f
  }
  await assert.rejects(runLive(plan.tasks,{send,withPreview:true,output}),/计数/)
  assert.deepEqual(calls,[door.asset])
})
