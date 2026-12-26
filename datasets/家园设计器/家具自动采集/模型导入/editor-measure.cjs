'use strict'
// 只连接本机已经运行的场景编辑器 V2 接口。未提供 --live 时仅生成路径对照。
// 位置与尺寸由 19213 的六个边界值校准，每种测量方法分别校准。
const path=require('node:path'),net=require('node:net'),{randomUUID}=require('node:crypto')
const {build,write,read,dir,indexFile,norm,focus}=require('./editor-index.cjs')
const {csv}=require('./report.cjs')
const {round}=require('./projection.cjs')
const disk='asset.inspect_mesh_file',preview='asset.get_resource_bbox'
function request(command,params={}){
  if(!['system.ping',disk,preview].includes(command))throw Error('不支持的命令')
  const request_id=randomUUID()
  const payload={version:'2.0',request_id,command,params,execution:{mode:'sync'}}
  return new Promise((resolve,reject)=>{
    const socket=net.createConnection({host:'127.0.0.1',port:8766})
    let body=''
    const timer=setTimeout(()=>stop(Error('场景编辑器响应超时')),30000)
    function stop(err,value){
      clearTimeout(timer)
      socket.destroy()
      if(err)reject(err);else resolve(value)
    }
    socket.setEncoding('utf8')
    socket.once('connect',()=>socket.write(JSON.stringify(payload)+'<EOF>'))
    socket.once('error',stop)
    socket.once('end',()=>{if(!body.includes('<EOF>'))stop(Error('场景编辑器返回不完整'))})
    socket.on('data',s=>{
      body+=s
      if(body.length>4194304)return stop(Error('响应超过上限'))
      const end=body.indexOf('<EOF>')
      if(end<0)return
      try{
        const out=JSON.parse(body.slice(0,end))
        if(out.version!=='2.0'||out.command!==command||out.request_id!==request_id)throw Error('命令或请求编号不符')
        if(!out.success){
          const ex=Error(String(out.error?.message||'编辑器报错').slice(0,300))
          ex.code=out.error?.code
          throw ex
        }
        stop(null,out.result)
      }catch(e){stop(e)}
    })
  })
}
function validateBounds(box){
  if(!['min','max'].every(k=>Array.isArray(box?.[k])&&box[k].length===3&&box[k].every(Number.isFinite)))
    throw Error('没有有效外框')
  const size=box.max.map((v,i)=>v-box.min[i])
  if(size.some(n=>n<0)||size.filter(n=>n>1e-6).length<2)throw Error('外框为空、退化或倒置')
  return {min:box.min,max:box.max}
}
function decode(task,kind,result){
  const warnings=[]
  let box,vertices=null,faces=null
  if(kind===disk){
    const g=result.geometry_stats
    if(!result.validation?.valid||!g?.path?.exists||norm(g.path.client_relative_path||g.path.original_path)!==norm(task.asset))
      throw Error('文件未通过编辑器校验或路径不符')
    if(g.file_size!==task.bytes)throw Error('文件长度与编辑器索引不一致')
    if(!g.has_position||!g.has_faces_index||![g.vertex_count,g.face_count].every(x=>Number.isSafeInteger(x)&&x>0))
      throw Error('网格几何字段不完整')
    vertices=g.vertex_count;faces=g.face_count
    box=result.local_bbox?.local_bbox||result.local_bbox?.bbox
    warnings.push(...(result.validation.warnings||[]))
  }else if(kind===preview){
    const p=result.preview
    if(!p||typeof p.added_to_preview_layer!=='boolean'||(p.added_to_preview_layer&&!p.removed_from_preview_layer))
      throw Error('临时预览未确认清理，已停止后续查询')
    if(!result.preview_available||norm(result.asset?.canonical_path)!==norm(task.asset))throw Error('临时预览无可用外框或路径不符')
    box=result.local_bbox
    warnings.push(...(result.warnings||[]))
  }else throw Error('未知测量方式')
  return {model:task.model,models:task.models,asset:task.asset,method:kind,vertices,faces,raw:validateBounds(box),warnings}
}
function measure(record,units){
  const minM=record.raw.min.map(x=>x/units),maxM=record.raw.max.map(x=>x/units)
  return {...record,unitsPerM:units,minM:minM.map(round),maxM:maxM.map(round),sizeM:maxM.map((v,i)=>round(v-minM[i])),
    centerM:maxM.map((v,i)=>round((v+minM[i])/2)),collision:null,passable:null,anchor:null}
}
function calibrate(record,ref){
  if(record.model!==19213)throw Error('校准型号错误')
  if(record.method===disk&&(record.vertices!==ref.vertexCount||record.faces!==ref.triangles))throw Error('门框顶点或三角形计数与参考不一致')
  const ok=[1,100].filter(units=>['min','max'].every(k=>record.raw[k].every((v,i)=>Math.abs(v/units-ref[k+'M'][i])<=.001)))
  if(ok.length!==1)throw Error('门框六个边界未能在 1 毫米内匹配，停止批量测量')
  return ok[0]
}
async function runLive(tasks,{send=request,withPreview=false,limit=4,output=dir}={}){
  if(!Number.isInteger(limit)||limit<1||limit>tasks.length)throw Error('请指定有效路径数量')
  if(tasks[0]?.model!==19213||tasks[0].kind!=='mesh')throw Error('缺少校准网格')
  const catalog=read(indexFile).byModel,ref=catalog[19213].glb
  if(!tasks.every(t=>t.models.every(id=>catalog[id]?.confirmed&&norm(catalog[id]?.resourcePath)===norm(t.asset))))
    throw Error('清单与家具编号不符')
  const folder=path.join(output,'测量记录',new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,6))
  const report={started:new Date().toISOString(),status:'待校准',calibrations:{},samples:[],issues:[]}
  const persist=()=>{
    write('测量记录.json',JSON.stringify(report,null,2),folder)
    write('外框候选.csv',csv([['型号','名称','同路径编号','接口','宽 m','高 m','深 m','顶点总数','三角形','备注','资源路径'],
      ...report.samples.map(s=>[s.model,catalog[s.model].name,s.models.join(' '),s.method,...s.sizeM,s.vertices,s.faces,
        [s.method===preview?'临时预览外框，未读顶点':'文件外框，顶点按文件头总数',s.models.length>1?'共用资源，朝向待核':'',...s.warnings].filter(Boolean).join('、'),s.asset])]),folder)
    write('异常记录.csv',csv([['型号','接口','错误代码','说明'],...report.issues.map(e=>[e.model,e.method,e.code,e.message])]),folder)
  }
  async function query(t,method){
    const params={asset:t.asset}
    if(method===preview)Object.assign(params,{position:[0,0,0],include_preview:true})
    const result=await send(method,params)
    const record=decode(t,method,result)
    if(t.model===19213)report.calibrations[method]=calibrate(record,ref)
    if(!report.calibrations[method])throw Error('测量方式未经校准')
    report.samples.push(measure(record,report.calibrations[method]))
  }
  function issue(t,method,e){report.issues.push({model:t?.model??null,method,code:e.code||'',message:e.message})}
  try{
    const ping=await send('system.ping')
    if(ping?.message!=='pong')throw Error('本机场景编辑器未就绪')
    const selected=tasks.filter(t=>withPreview||t.kind==='mesh').slice(0,limit)
    for(let i=0;i<selected.length;i++){
      const t=selected[i]
      let success=false
      if(t.kind==='mesh'&&(i===0||report.calibrations[disk])){
        try{await query(t,disk);success=true}
        catch(e){
          issue(t,disk,e)
          if(!withPreview||e.code!=='mesh_file_not_found')throw e
        }
      }
      if(withPreview&&(!success||i===0)){
        try{await query(t,preview)}
        catch(e){issue(t,preview,e);throw e}
      }
      if(i===0)report.status='校准已通过'
      if(i<4||i%25===0)persist()
    }
    report.status='本批查询结束'
    return {report,folder}
  }catch(e){
    if(!report.issues.some(r=>r.message===e.message))issue(null,'system.ping',e)
    report.status='已停止，详见异常记录'
    throw e
  }finally{persist()}
}
module.exports={runLive,measure,calibrate,decode,validateBounds,disk,preview}
if(require.main===module){
  const args=process.argv.slice(2)
  const {tasks,stats}=build()
  if(!args.includes('--live'))console.log('仅核对本地清单，未请求编辑器。',stats)
  else{
    const opt=args.find(a=>a.startsWith('--limit='))
    const limit=opt?Number(opt.slice(8)):4
    runLive(tasks,{limit,withPreview:args.includes('--preview')}).then(({report,folder})=>{
      console.log('外框候选记录数',report.samples.length,folder)
    }).catch(e=>{console.error('未完成编辑器测量。',e.message);process.exitCode=1})
  }
}
