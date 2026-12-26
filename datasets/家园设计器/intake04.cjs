'use strict'
// 只重现第四轮。以归档的入库前总库与两份蓝图为准，遇到其他版本不覆盖。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex')
const S=require('./lib/scene.js'),C=require('./lib/collect.js'),L=require('./lib/library.js')
const {catalogue}=require('./build.cjs')
const archive='数据存档/2026-12-17/第四轮回导'
const dir=path.join(__dirname,archive)
const reports=path.join(__dirname,'第四轮补库（外形校准）','回导核对')
const main=path.join(__dirname,'家具总库','家具总库.json'),mirror=path.join(__dirname,'..','家具数据','剑网3家具数据.json')
const read=file=>fs.readFileSync(file)
const prior='d33215373d72cf32d657b2811d152477cc13d961b445364640b9a2f7e2400dec'
const returned='8fb700d70273ffa18b586c3a0995bf6371b43d98a5df0d967bf34e794b9db293'

function prepare(){
  const bytes=read(path.join(dir,'入库前',path.basename(main)))
  assert.equal(sha(bytes),prior)
  const old=JSON.parse(bytes),db=old.base,lib=catalogue(db)
  assert.deepEqual(db,JSON.parse(read(path.join(dir,'入库前',path.basename(mirror)))))
  const plan=JSON.parse(read(path.join(dir,'校准点位.json')))
  assert.deepEqual(plan,db.measurement.calibration)
  function scene(name,digest){
    const data=read(path.join(dir,name))
    assert.equal(sha(data),digest,name)
    return S.read(data,name,lib)
  }
  const a=scene(plan.name,plan.sha256),b=scene('第四轮导出.blueprintx16',returned)
  assert.deepEqual(S.summary(a),plan.readback)
  assert.equal(a.token,plan.token)
  assert(!old.sources.some(s=>s.token===a.token||s.token===b.token))
  const ref=old.sources.find(s=>s.token===plan.source.token)
  assert.equal(ref.sha256,plan.source.sha256)
  const {raw,stats,warnings}=S.compare(a,b)
  assert(!warnings.length && raw.sameLayout && !raw.header && !raw.root && !raw.other)
  assert.equal(raw.paired,a.tree.nodeCount)
  assert.equal(raw.rawTransforms+stats.changed+stats.removed+stats.added,0)
  assert.equal(raw.renumbered,b.rows.length)
  assert.equal(b.rows.length,529)
  assert.equal(raw.opaqueLights,6)
  assert.equal(raw.offset,null)
  // 同构、逐节点变换一致后按树路径对应；回导实例号不是原编号加固定偏移。
  const idMap={},lights=[],socketTypes={}
  function match(n,m){
    if(n.id!=null){
      assert(m.id!=null&&idMap[n.id]==null)
      idMap[n.id]=m.id
    }
    if(n!==a.tree.root&&n.index!=null&&[5,6,7].includes(n.type)){
      assert.equal(m.children.length,0)
      socketTypes[n.type]=(socketTypes[n.type]||0)+1
    }
    if(n.type===4){
      const offsets=[]
      for(let i=0;i<n.headerLength;i++){
        if(n.start+i>=n.idOffset&&n.start+i<n.idOffset+4)continue
        if(a.bytes[n.start+i]!==b.bytes[m.start+i])offsets.push(i)
      }
      assert(offsets.length&&offsets.every(i=>(119<=i&&i<=123)||(139<=i&&i<=143)))
      lights.push({inputId:n.id,returnedId:m.id,owner:b.byId.get(m.id).top,offsets})
    }
    n.children.forEach((child,i)=>match(child,m.children[i]))
  }
  match(a.tree.root,b.tree.root)
  assert.equal(new Set(Object.values(idMap)).size,b.rows.length)
  // 和第二轮已落盘的 JSON 统一有符号零。原始浮点字节仍保存在模板的 base64 内。
  const scan=L.validate(JSON.parse(JSON.stringify(C.scan(b,lib))))
  const sockets=Object.values(socketTypes).reduce((sum,n)=>sum+n,0)
  assert.equal(sockets,872)
  assert.equal(scan.pairs.length,0)
  assert.equal(scan.furnitureCount,248)
  const listed=plan.targets.concat(plan.rulers)
  assert.equal(new Set(listed.map(t=>t.code)).size,248)
  assert.deepEqual(new Set(listed.map(t=>t.instance)),new Set(a.tree.root.children.map(n=>n.id)))
  const points=listed.map(t=>{
    const r=b.byId.get(idMap[t.instance])
    assert.equal(r.kind,'furniture')
    assert.equal(r.parentId,null)
    assert.equal(r.model,t.model)
    assert.deepEqual(r.pos,t.pos)
    assert.deepEqual(r.scale,t.scale)
    assert.deepEqual(r.quat,[0,0,0,1])
    const prev=db.byModel[r.model].batch02
    assert.equal(t.sourceInstance,prev.instance)
    assert.equal(t.sourceStatus,prev.status)
    return {code:t.code,row:t.row,role:t.role,ruler:!!t.rulerType,model:r.model,name:t.name,
      inputId:t.instance,returnedId:r.id,posM:r.pos,quat:r.quat,scale:r.scale,
      sockets:scan.models[r.model].socketCount,evidence:prev.status,conflict:t.conflict,
      lightFieldsChanged:lights.some(l=>l.owner===r.id)}
  })
  for(const l of lights)l.code=points.find(p=>p.returnedId===l.owner).code
  const byModel=Object.groupBy(points,t=>t.model)
  const reference='家园设计器/'+archive+'/'+b.name
  const quick={native:[],sockets:[]}
  for(const detail of Object.values(scan.models)){
    const {model,count,scales,socketCount,template:t}=detail,items=byModel[model]
    const m=db.byModel[model],status=m.batch02.status,original=ref.models[model].template
    assert.equal(count,items.length)
    assert.equal(socketCount,m.batch02.socketCount)
    assert.equal(status,db.templates[model]?'native':'sockets')
    assert(!t.suspect)
    for(const k of ['byteLength','type','idOffsets','builtInParts','sockets','lights','scale','rotationXYZW'])
      assert.deepEqual(t[k],original[k],model+' '+k)
    t.sha256=sha(Buffer.from(t.base64,'base64'))
    t.evidence=status
    if(status==='sockets')t.issues=original.issues.slice()
    quick[status].push(model)
    m.batch04={status,count,socketCount,sourceToken:b.token,verifiedFrom:ref.token,
      codes:items.map(p=>p.code),instances:items.map(p=>p.returnedId)}
    const children=[...new Set(b.tree.root.children.filter(n=>n.representation===model).map(n=>n.children.length))]
    db.observations[model].push({source:reference,count,scalesXYZ:scales,children,evidence:status,repeatOf:ref.token})
  }
  assert.deepEqual([quick.native.length,quick.sockets.length],[140,14])
  assert.equal(points.filter(t=>t.ruler).length,96)
  assert.equal(points.reduce((n,p)=>n+p.sockets,0),sockets)
  const intake={batch:'第四轮 · 外形校准回导',input:a.name,output:b.name,sha256:returned,inputSha256:plan.sha256,
    date:'2026-12-17',sourceToken:b.token,inputToken:a.token,priorToken:ref.token,
    inputModelCount:a.models,outputModelCount:b.models,unchangedModels:b.models,
    targets:plan.targets.length,rulers:plan.rulers.length,furnitureCount:scan.furnitureCount,
    renumbered:raw.renumbered,idDelta:raw.offset,missing:stats.removed,extra:stats.added,poseChanges:raw.rawTransforms,
    existingTemplates:quick.native.length,repeatSocketCandidates:quick.sockets.length,repeatIdOnly:0,
    sockets,socketTypes,addedSocketCount:0,addedTemplates:0,newModels:0,addedBuiltInParts:0,
    opaqueLights:raw.opaqueLights,measurementsAdded:0,
    note:'每件家具的模型、位置、旋转、倍率与挂点结构保持不变。整宅范围已更新，6 处灯光节点另有含义未明的字段变化。回导无法确认外形、可见性或碰撞。'}
  const batch={intake,input:S.summary(a),output:S.summary(b),raw,stats,points,idMap,lights}
  Object.assign(scan,{origin:'手动导入',sha256:returned,reference,intake})
  db.sources[reference]={sha256:returned,bytes:scan.bytes,kind:intake.batch,whole:b.tree.global,
    plotXZ_M:b.tree.dimensions,sourceToken:b.token,acceptedModels:quick.native.length,
    repeatSocketCandidates:quick.sockets.length,repeatIdOnly:0,unverifiedModelIds:quick.sockets,basementCells:0}
  db.batch04=batch
  db.quick.batch04=quick
  db.stats.returnFiles++
  db.guide.thirdIntake=db.guide.lastIntake
  db.guide.lastIntake=intake
  db.guide.batch04='batch04.points 按校准点位保存 248 件家具的输入、回导编号及姿态。idMap 含内建件与灯光，lights.offsets 是灯光节点内字段变化的字节偏移。byModel[模型号].batch04 的 codes 与 instances 按序对应。'
  const result=L.pack(db,lib,[...old.sources,L.validate(scan)],old.measurements,old.groups)
  result.intake=intake
  assert.deepEqual(result.index.coverage,{...old.index.coverage,sources:14})
  assert.equal(result.sources.length,db.stats.returnFiles)
  return result
}
module.exports={prepare}

function files(batch){
  const {points,intake:i,lights}=batch
  const rows=[['点位','排','用途','模型号','名称','输入实例号','回导实例号','X米','Y米','Z米','倍率X','倍率Y','倍率Z','空挂点数','既有资料','位置、旋转、倍率及挂点','尺寸冲突待核','备注']]
  for(const p of points){
    rows.push([p.code,p.row,p.role,p.model,p.name,p.inputId,p.returnedId,...p.posM,...p.scale,p.sockets,
      p.evidence==='native'?'已有独立样件':'仅空挂点候选','一致',p.conflict?'是':'',p.lightFieldsChanged?'灯光节点另有字段变化，含义不明':''])
  }
  const quote=x=>'"'+String(x).replace(/"/g,'""')+'"'
  const csv='\uFEFF'+rows.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n'
  const note=[
    '第四轮外形校准回导核对　2026-12-17','',
    i.output+' 中的 '+i.furnitureCount+' 件家具均已对应到原点位，包括 '+i.targets+' 款目标和 '+i.rulers+' 件标尺。没有缺件、多件或姿态变化。',
    '共 '+i.outputModelCount+' 个型号。目标中 138 款已有独立样件，A 排 14 款墙仍只有空挂点记录。标尺另有 2 个型号，分别是 72 根柱子和 24 块平板。',
    '共 '+i.sockets+' 个空挂点，未增加实际挂接、独立样件或单件尺寸。22 款尺寸分歧仍保留。','',
    '游戏重新分配了 '+i.renumbered+' 个实例编号。逐件核对.csv 可按点位查新旧编号。回导核对.json 保留完整编号对应、整宅范围和逐项结果。',
    '整宅范围和下一个可用编号有更新。'+lights.map(l=>l.code).join('、')+' 的灯光节点各有额外字段变化，不能据此推断光效变化。','',
    '下一步只需 A 排正面原图。尽量把 14 个墙位和两端两组柱子的底部拍全，放在上一级的“截图”文件夹。若有墙未显示，照现状拍即可。无需重摆或再导出。'
  ].join('\r\n')+'\r\n'
  return {'核对摘要.txt':note,'逐件核对.csv':csv,'回导核对.json':JSON.stringify(batch,null,2)}
}

function save(){
  const result=prepare()
  const updates=[[main,result],[mirror,result.base]].map(([file,data])=>{
    const orig=path.join(dir,'入库前',path.basename(file)),before=sha(read(orig))
    const next=JSON.stringify(data),after=sha(next),current=sha(read(file))
    assert(current===before||current===after,'当前版本与存档不一致，停止写入 '+file)
    return {file,next,after,before,current,tmp:file+'.'+process.pid+'.tmp'}
  }).filter(f=>f.before===f.current)
  fs.mkdirSync(reports,{recursive:true})
  for(const [name,value] of Object.entries(files(result.base.batch04))){
    const file=path.join(reports,name)
    if(!fs.existsSync(file))fs.writeFileSync(file,value,{flag:'wx'})
    assert.equal(sha(read(file)),sha(value),file)
  }
  // 每份先落临时文件，全部验证通过后才替换。若在两次替换之间中断，重跑只补缺少的一份。
  for(const f of updates){
    fs.writeFileSync(f.tmp,f.next,{flag:'wx'})
    assert.equal(sha(JSON.stringify(JSON.parse(read(f.tmp)))),f.after)
  }
  for(const f of updates){
    assert.equal(sha(read(f.file)),f.before)
    fs.renameSync(f.tmp,f.file)
    assert.equal(sha(read(f.file)),f.after)
  }
  const stored=JSON.parse(read(main))
  assert.deepEqual(stored.base,JSON.parse(read(mirror)))
  assert.deepEqual(stored,result)
  console.log('写入文件数',updates.length,'来源',stored.sources.length,'回导件数',stored.intake.furnitureCount,'核对目录',reports)
}
if(require.main===module)save()
