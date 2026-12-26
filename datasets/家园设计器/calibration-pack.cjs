'use strict'
// 只读取已归档的第二轮真实回导，不从图鉴编号拼装游戏节点，不改游戏目录和家具总库。
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const sha = data => require('node:crypto').createHash('sha256').update(data).digest('hex')
const codec = require('./lib/codec.js')
const Scene = require('./lib/scene.js')
const G = require('./lib/geometry.js')
const specs = require('./lib/specs.js')
const out = path.join(__dirname,'第四轮补库（外形校准）')
const main = '第四轮·152款外形校准·45792整宅.blueprintx16'
const sourceName = '第二轮导出（有上限）.blueprintx16'
const sourcePath = path.join(__dirname,'数据存档','2026-12-16','第二轮回导',sourceName)
const sourceSha = '151ac59674b37d1c559bb3b5fd465006379e69d8fc5bd2efbd73c9be10ea19f2'
const number = x => String(x).padStart(2,'0')
const rulerModels = [8976,8975]

function layout(db, geometry) {
  const selected = Object.values(db.byModel).filter(t=>{
    const g=geometry[t.model], status=t.batch02?.status
    if (t.forTest || t.linkedSingleModel || /特效|机关|瀑布|笔刷/.test(t.category) || /·连$|[大小]笔刷$/.test(t.name)) return false
    return status==='native' ? g.level==='unknown' || g.conflict : status==='sockets' && g.conflict
  })
  assert.equal(selected.length,152,'当前待核清单已变化，请重新规划排距。')
  const category = name=>selected.filter(t=>t.category===name && !geometry[t.model].conflict)
    .map(t=>t.model).sort((a,b)=>a-b)
  const walls=selected.filter(t=>t.category==='模块-墙').map(t=>t.model).sort((a,b)=>a-b)
  const shrubs=category('景观-灌木'), gardens=category('景观-造景'), stones=category('景观-假山')
  // 大型组合景观与较矮的灌木交错，中间留出取景通道。
  const landscaped=shrubs.flatMap((id,i)=>i<gardens.length ? [id,gardens[i]] : [id])
  const config=[
    ['A','墙体规格复核',69,5.5,walls],
    ['B','外形差异复核',52,24,[17224,15100,7130,17145,20913,7971,16483,15099]],
    ['C','画卷与悬挂',34,14,[...category('家具-挂墙'),6386,20914]],
    ['D','陈设与文具',25,12,[...category('家具-文艺'),13431,11804,11809,7273,...category('收藏-宠物窝'),...category('景观-雕像')]],
    ['E','日用器具',17,7.5,[...category('家具-用具'),7208]],
    ['F','道路与地面',9,10,[...category('建筑-路'),...category('建筑-地面'),8954]],
    ['G','围栏与庭灯',-1,16,[...category('建筑-摆边'),...category('景观-庭灯'),20952,12359]],
    ['H','灌木与组合景观',-15,14,landscaped],
    ['I','山石与石笋',-32,16,stones.slice(0,11)],
    ['J','山石与石塔',-49,16,stones.slice(11)],
    ['K','树木',-68,18,[...category('景观-树木'),11507]],
    ['L','军帐与建筑',-91,26,[17115,17116,17117,17122,12088,16552,20920]]
  ]
  assert.deepEqual(config.map(c=>c[4].length),[14,8,12,14,23,18,11,13,11,11,10,7])
  assert.deepEqual(config.flatMap(c=>c[4]).sort((a,b)=>a-b),selected.map(t=>t.model).sort((a,b)=>a-b))
  const rows=[],targets=[],rulers=[]
  for (const [row,group,z,pitch,models] of config) {
    const spanM=row==='A'?82:190, pillarX=[-spanM/2,spanM/2]
    rows.push({row,group,z,count:models.length,pitch,pillarX,spanM})
    const add=(model,code,x,y,role,rulerType=null)=>{
      const t=db.byModel[model], conflict=!!geometry[model].conflict
      assert(y>=t.heightLimitM[0] && y<=t.heightLimitM[1])
      assert(Math.abs(x)<=100 && Math.abs(z)<=100)
      const record={code,row,group,model,name:t.name,category:t.category,catalogId:t.catalogId,
        role,instance:null,pos:[x,y,z],scale:[1,1,1],conflict,sourceStatus:t.batch02.status,
        sourceInstance:t.batch02.instance}
      if (rulerType) rulers.push({...record,rulerType,side:x<0?'-X':'+X'})
      else {
        assert.equal(conflict,row==='A'||row==='B')
        targets.push(record)
      }
    }
    models.forEach((model,i)=>{
      // 墙按上次游戏回导中的高度摆放。画轴、幔带等悬挂件留出下垂距离。
      const hanging = [20913,20914].includes(model)
      const y=row==='A'?2.5:hanging?7:row==='C'||model===17145?3.5:[6776,6777].includes(model)?1.5:0
      add(model,row+number(i+1),(i-(models.length-1)/2)*pitch,y,
        row==='A'?'墙体跨度与高度':row==='B'?'复核冲突外形':'记录未知尺寸')
    })
    // 三根相邻的 25 厘米柱组成正视宽约 0.75 米的标尺。平板在外侧，不垫高柱底。
    pillarX.forEach((x,i)=>{
      const seq=k=>'R'+row+number(4*i+k)
      add(8976,seq(1),x,0,'4 米柱心','pillar')
      add(8976,seq(2),x-0.25,0,'4 米侧柱','flank')
      add(8976,seq(3),x+0.25,0,'4 米侧柱','flank')
      add(8975,seq(4),x+Math.sign(x)*1.5,0,'1 米平板','plate')
    })
  }
  return {rows,targets,rulers}
}

function prepare() {
  const db=JSON.parse(fs.readFileSync(path.join(__dirname,'家具总库','家具总库.json'),'utf8')).base
  const lib={models:Object.fromEntries(Object.values(db.byModel).map(t=>[t.model,[t.name,t.category]])),
    xyz:Object.values(db.byModel).filter(t=>t.scale?.mode==='xyz').map(t=>t.model)}
  const geometry={...G.make(db),...specs.make(db)}
  const {targets,rulers,rows}=layout(db,geometry), plan=[...targets,...rulers]
  const input=fs.readFileSync(sourcePath)
  assert.equal(sha(input),sourceSha)
  const src=Scene.read(input,sourceName,lib), tree=src.tree
  assert.deepEqual(tree.dimensions,[212,216])
  assert.deepEqual(geometry[8976].size,[0.25,4,0.25])
  assert.deepEqual(geometry[8975].size,[1,0.25,1])
  assert(db.byModel[8976].dimensions.observedTopSockets.some(h=>Math.abs(h-4)<0.001))
  const nodes=new Map(tree.root.children.map(n=>[n.id,n]))
  const header=Buffer.from(input.subarray(0,tree.root.children[0].start))
  const parts=[], counts=new Map()
  let next=tree.nextId
  for (const item of plan) {
    const n=nodes.get(item.sourceInstance), info=db.byModel[item.model]
    assert(n && n.p1===0 && n.representation===item.model)
    assert.equal(n.scaleCount,1)
    assert.deepEqual(n.transform.slice(0,5),[1,0,0,0,1])
    const bytes=Buffer.from(input.subarray(n.start,n.end))
    const count=(counts.get(item.model)||0)+1
    counts.set(item.model,count)
    assert(!info.maxPerLand || count<=info.maxPerLand)
    // 首次使用保留整个实例号树。只有重复的标尺需要新号，分配在原文件已用范围之外。
    if(count>1) {
      assert(rulerModels.includes(item.model))
      const renumber=node=>{
        if(node.idOffset!==undefined)bytes.writeUInt32LE(next++,node.idOffset-n.start)
        node.children.forEach(renumber)
      }
      renumber(n)
    }
    item.instance=bytes.readUInt32LE(n.idOffset-n.start)
    const positionOffset=n.transformOffset-n.start+(n.scaleCount+4)*4
    item.pos.forEach((value,i)=>bytes.writeFloatLE(value*100,positionOffset+4*i))
    parts.push(bytes)
  }
  // 复用地块、环境和根变换。平面预留完整地块，纵向沿用来源的预留范围，不声称掌握真实外框。
  const boundsCm=[-10600,tree.bounds[1],-10800,10600,tree.bounds[4],10800]
  boundsCm.forEach((v,i)=>header.writeFloatLE(v,13+4*i))
  header.writeUInt32LE(next,37)
  header.writeUInt16LE(plan.length,tree.root.start+3)
  const payload=Buffer.concat([header,...parts])
  const bytes=Buffer.concat([payload,codec.checksum(payload)])
  const read=Scene.read(bytes,main,lib)
  assert.equal(sha(input),sourceSha)
  assert.deepEqual(read.tree.dimensions,tree.dimensions)
  assert.deepEqual(read.tree.bounds,boundsCm)
  assert.deepEqual(read.tree.root.transform,tree.root.transform)
  assert.equal(read.tree.nextId,next)
  assert.equal(read.tree.root.children.length,plan.length)
  assert.equal(read.counts.furniture,plan.length)
  assert.equal(read.counts.base+read.counts.structure,0)
  assert.equal(new Set(plan.map(r=>r.code)).size,plan.length)
  assert.equal(new Set(plan.map(r=>r.pos.join('/'))).size,plan.length)
  for(const [i,item] of plan.entries()) {
    const n=read.tree.root.children[i], r=read.byId.get(item.instance), orig=nodes.get(item.sourceInstance)
    assert.equal(n.id,item.instance)
    assert.equal(r.model,item.model)
    assert.deepEqual(r.pos,item.pos)
    assert.deepEqual(r.scale,item.scale)
    assert.deepEqual(r.quat,[0,0,0,1])
    // 除实例号与根位移外，逐字节验证子树内容，尤其是灯光、内建件、挂点及未解释的字节。
    const copy=Buffer.from(bytes.subarray(n.start,n.end))
    const at=n.transformOffset-n.start+20
    input.copy(copy,at,orig.start+at,orig.start+at+12)
    if(item.rulerType) {
      assert(!n.children.some(c=>c.id!==undefined || c.children.length))
      copy.writeUInt32LE(item.sourceInstance,n.idOffset-n.start)
    }
    assert(copy.equals(input.subarray(orig.start,orig.end)),item.code+' 子树复验不符')
  }
  const manifest={name:main,sha256:sha(bytes),token:read.token,localOnly:true,
    source:{name:sourceName,token:src.token,sha256:sourceSha},readback:Scene.summary(read),
    axes:'位置单位为米，Y 竖直向上。由入口一侧的正 Z 向负 Z 排列，同排编号按 X 从小到大。',
    note:'所有根件均为 1 倍、默认朝向。同排目标、两端标尺和外侧平板 Z 相同。每端三根柱底部 Y=0，柱高标称 4 米。地块包围范围只作预留，实际朝向、轮廓和画面可见性待游戏验证。',
    rows,targets,rulers}
  return {manifest,bytes,read,rows,targets,rulers}
}
function build() {
  const {manifest,bytes,targets,rulers}=prepare()
  const table=[['编号','分区','名称','模型号','类别','实例号','X米','Y米','Z米','倍率XYZ','用途','原始实例号'],
    ...[...targets,...rulers].map(t=>[t.code,t.group,t.name,t.model,t.category,t.instance,...t.pos,t.scale.join('/'),t.role,t.sourceInstance])]
  const csv='\ufeff'+table.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n')
  fs.mkdirSync(out,{recursive:true})
  const files=[[main,bytes],['校准点位.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n')],['校准点位.csv',Buffer.from(csv)]]
  for (const [name,data] of files) {
    const p=path.join(out,name)
    if(fs.existsSync(p))assert(fs.readFileSync(p).equals(data),'已有不同版本，保留原件 '+name)
  }
  for (const [name,data] of files) {
    const p=path.join(out,name)
    if(!fs.existsSync(p))fs.writeFileSync(p,data,{flag:'wx'})
    assert(fs.readFileSync(p).equals(data))
  }
  console.log(main,targets.length,'个复核目标，',rulers.length,'件标尺，',manifest.token)
}
if(require.main===module)build()
module.exports={out,main,prepare}
