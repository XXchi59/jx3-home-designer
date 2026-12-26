'use strict'
// 只使用已留存的完整单件。候选按原始来源去重，生成结果绝不作为游戏回导登记。
const {catalogue,load,game}=require('./build.cjs')
const S=require('./lib/scene.js'),C=require('./lib/collect.js'),codec=require('./lib/codec.js')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const db=load('剑网3家具数据.json'),lib=catalogue(db)
const out=path.join(__dirname,'第一轮补库'), main='家具采集01·145款·整宅.blueprintx16'
const save=(name,b)=>{const file=path.join(out,name);if(fs.existsSync(file)&&fs.readFileSync(file).equals(Buffer.from(b)))return
  fs.writeFileSync(file,b,{flag:'wx'})}
const sha=b=>crypto.createHash('sha256').update(b).digest('hex')
const csv=rows=>'\ufeff'+rows.map(r=>r.map(x=>'"'+String(x??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
function prepare(){
  const recorded=new Map()
  for(const file of fs.readdirSync(game).filter(x=>/\.blueprintx(16)?$/i.test(x))){
    const b=fs.readFileSync(path.join(game,file))
    const s=C.scan(S.read(b,file,lib),lib)
    for(const m of Object.values(s.models)){
      if(!recorded.has(m.model))recorded.set(m.model,[])
      recorded.get(m.model).push({file,count:m.count,template:m.template?.status||'attached'})
    }
  }
  const items=Object.values(db.byModel)
  const fresh=items.filter(t=>t.availability==='original'&&!recorded.has(t.model))
  const skip=items.filter(t=>t.availability==='original'&&recorded.has(t.model))
  const incomplete=items.filter(t=>t.availability==='incomplete')
  assert.deepEqual([fresh.length,skip.length,incomplete.length],[145,34,6])
  const requests=[],baseItems=fresh.filter(t=>t.category==='功能-基座')
  const colors=fresh.filter(t=>t.category==='功能')
  const others=fresh.filter(t=>!baseItems.includes(t)&&!colors.includes(t))
  const rank=['建筑-连廊','建筑-桥梁','景观-造景','模块-屋顶','功能-瀑布','景观-树木','收藏-许愿树','景观-假山','景观-灌木','景观-其他','建筑-地面','建筑-路','模块-阳台','模块-屋檐','模块-柱子','模块-地板']
  const priority=t=>rank.includes(t.category)?rank.indexOf(t.category):100
  others.sort((a,b)=>priority(a)-priority(b)||a.category.localeCompare(b.category,'zh-CN')||a.model-b.model)
  baseItems.sort((a,b)=>parseInt(b.name)-parseInt(a.name)||a.model-b.model)
  const add=(t,code,x,z,y=0)=>requests.push({t,code,pos:[x,y,z]})
  const baseOrder=[7094,9554,7093,7092,7091,7090,18231,12542,18230]
  baseOrder.forEach((model,i)=>add(baseItems.find(t=>t.model===model),'T'+(i+1),-77,[-77,-45,-24,-7,9,24,38,52,66][i]))
  others.forEach((t,i)=>{
    const y=t.category==='家具-挂墙'?2:t.category==='功能-瀑布'?4:t.category==='家具-文艺'?1:0
    const j=i<42?i:i-42,cols=i<42?7:11,row=Math.floor(j/cols),col=j%cols
    add(t,String.fromCharCode((i<42?65:71)+row)+String(col+1).padStart(2,'0'),
      (i<42?-45:-48)+(i<42?21:13)*col,(i<42?-85:32)+(i<42?20:10)*row,y)
  })
  colors.forEach((t,i)=>add(t,(i<15?'M':'N')+String(i%15+1).padStart(2,'0'),-49+9.5*(i%15),i<15?90:96,0.1))
  assert.equal(requests.length,145)
  const prefix=db.estatePrefix,head=Buffer.from(prefix.base64,'base64')
  assert.equal(sha(head),prefix.sha256)
  let next=3
  const chunks=[], rows=[]
  for(const {t,code,pos} of requests){
    const tmp=db.templates[t.templateKey],d=Buffer.from(tmp.base64,'base64')
    assert.equal(sha(d),tmp.sha256)
    assert(!tmp.returned&&tmp.model===t.model&&tmp.nodes.length===1&&tmp.byteLength===d.length)
    const pose=tmp.nodes[0],id=next
    assert.equal(pose.idOffset,tmp.idOffsets[0])
    for(const offset of tmp.idOffsets)d.writeUInt32LE(next++,offset)
    const [x,y,z]=pos
    assert(Math.abs(x)<106&&Math.abs(z)<108&&y>=t.heightLimitM[0]&&y<=t.heightLimitM[1])
    assert(!t.maxPerLand||t.maxPerLand>=1)
    // 使全部外层变换采用统一正向。缩放没有明确可调区间时保持样件原倍率。
    let scale=pose.scale
    if(t.scale.mode==='uniform'&&t.scale.range[0]<=1&&t.scale.range[1]>=1)scale=[1]
    scale.forEach((v,k)=>d.writeFloatLE(v,pose.scaleOffset+k*4))
    ;[0,0,0,1].forEach((v,k)=>d.writeFloatLE(v,pose.rotationOffset+k*4))
    pos.forEach((v,k)=>d.writeFloatLE(v*100,pose.positionOffset+k*4))
    rows.push({code,name:t.name,model:t.model,catalogId:t.catalogId,category:t.category,instance:id,pos,scale,source:tmp.source})
    chunks.push(d)
  }
  head.writeUInt32LE(next,prefix.nextIdOffset);head.writeUInt16LE(rows.length,prefix.rootChildCountOffset)
  // 地块范围取原样本的完整平面，纵向仅为预留范围，回导后以游戏重算为准。
  ;[-10600,-4000,-10800,10600,10000,10800].forEach((n,i)=>head.writeFloatLE(n,prefix.boundsCmOffset+i*4))
  const body=Buffer.concat([head,...chunks]),bytes=Buffer.concat([body,codec.checksum(body)])
  const read=S.read(bytes,main,lib), scan=C.scan(read,lib)
  assert.equal(read.tree.root.children.length,145)
  assert.equal(read.counts.furniture+read.counts.base,145)
  assert.equal(Object.keys(scan.models).length,145)
  assert.equal(read.tree.ids.size,next-3)
  assert.equal(new Set(rows.map(r=>r.pos.join(','))).size,145)
  for(const r of rows){
    const node=read.byId.get(r.instance)
    assert.equal(node.model,r.model);assert.deepEqual(r.pos,node.pos)
    assert.deepEqual(r.scale.length===1?Array(3).fill(r.scale[0]):r.scale,node.scale)
    assert.deepEqual(node.quat,[0,0,0,1])
    assert.equal(scan.models[r.model].count,1)
    assert.equal(scan.models[r.model].template.status,'candidate')
  }
  return {rows,read,bytes,skip,incomplete,recorded,items}
}
function build(){
  const {rows,read,bytes,skip,incomplete,recorded,items}=prepare()
  fs.mkdirSync(out,{recursive:true})
  save(main,bytes)
  save('01-采集点位.csv',csv([['点位','家具','模型号','图鉴号','分类','实例号','X米','高度Y米','Z米','缩放','样件来源'],...rows.map(r=>[r.code,r.name,r.model,r.catalogId,r.category,r.instance,...r.pos,r.scale.join('/'),r.source])]))
  save('02-建议手动补放的6款.csv',csv([['家具名','模型号','图鉴号','类别','原因','建议操作'],...incomplete.map(t=>[t.name,t.model,t.catalogId,t.category,recorded.has(t.model)?'旧记录缺少内建件':'历史试摆记录不完整','能找到时请从游戏家具栏手放一件，可与145款一起导出'])]))
  const catalog=items.filter(t=>t.availability==='catalogOnly').sort((a,b)=>a.category.localeCompare(b.category,'zh-CN')||a.model-b.model)
  save('03-仅图鉴待收集.csv',csv([['分类','名称','模型号','图鉴号','获取途径','测试标记','详情链接'],...catalog.map(t=>[t.category,t.name,t.model,t.catalogId,t.acquisition,t.forTest?'是':'','https://www.jx3box.com/furniture/'+t.catalogId])]))
  const proof={name:main,sha256:sha(bytes),localOnly:true,readback:S.summary(read),
    skipExisting:db.stats.returnedStandalone,skipFound:skip.map(t=>({model:t.model,name:t.name,seen:recorded.get(t.model)})),
    expected:rows,incomplete:incomplete.map(t=>({model:t.model,name:t.name})),catalogOnly:catalog.length}
  save('核对依据.json',JSON.stringify(proof,null,2))
  console.log(proof.sha256,read.counts,read.tree.dimensions,read.tree.nodeCount,read.tree.ids.size,catalog.length)
}
if(require.main===module)build()
module.exports={prepare,main,out}

