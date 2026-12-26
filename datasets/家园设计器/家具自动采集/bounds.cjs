'use strict'
// 量出回导整宅范围减去复制件的摆放跨度。只检验外框假设，无碰撞判定。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const C=require('./catalog.cjs'),S=require('../lib/scene.js'),codec=require('../lib/codec.js')
const home=path.resolve(__dirname,'..'),dir=path.join(__dirname,'边界试验'),inbox=path.join(dir,'放入游戏回导')
const dest=path.join(dir,'测试蓝图')
const tests=[['A',8975,0],['B',8977,0],['C',15094,0],['D',15094,90]]
const pos=[[-20,0,-20],[20,0,20]]
const near=(a,b,t=.01)=>Math.abs(a-b)<=t
const match=(a,b,t)=>a.length===b.length&&a.every((v,i)=>near(v,b[i],t))
const format=n=>Math.round(n*1e4)/1e4
function setup(){
  const db=C.read(path.join(home,'家具总库/家具总库.json')).base
  const lib={models:Object.fromEntries(Object.values(db.byModel).map(m=>[m.model,[m.name,m.category]])),
    xyz:Object.values(db.byModel).filter(m=>m.scale?.mode==='xyz').map(m=>m.model)}
  const file='第二轮导出（有上限）.blueprintx16',input=fs.readFileSync(path.join(home,'数据存档/2026-12-16/第二轮回导',file))
  assert.equal(C.sha(input),'151ac59674b37d1c559bb3b5fd465006379e69d8fc5bd2efbd73c9be10ea19f2')
  const original=S.read(input,file,lib)
  const tree=original.tree
  assert.deepEqual(tree.dimensions,[212,216])
  const catalog=tests.map(([key,model,yaw])=>{
    const m=db.byModel[model],name=key+'-'+m.name+'-'+yaw+'度-45792整宅.blueprintx16'
    assert(m.batch02.status==='native'&&m.maxPerLand>=2&&m.heightLimitM[0]<=0&&m.heightLimitM[1]>=0)
    const source=tree.root.children.find(n=>n.id===m.batch02.instance)
    assert(source&&source.p1===0&&source.representation===model&&source.scaleCount===1)
    assert.deepEqual(source.transform.slice(0,5),[1,0,0,0,1])
    const q=yaw?[0,Math.SQRT1_2,0,Math.SQRT1_2]:[0,0,0,1]
    let next=tree.nextId
    const clone=n=>({...n,id:n.id===undefined?undefined:next++,children:n.children.map(clone)})
    const children=pos.map(x=>({...clone(source),transform:[1,...q,...x.map(y=>y*100)]}))
    const bytes=Buffer.from(codec.serialize({...tree,nextId:next,bounds:[-10600,-4000,-10800,10600,10000,10800],root:{...tree.root,children}}))
    const scene=S.read(bytes,name,lib)
    assert.equal(scene.tree.root.children.length,2)
    const plan={key,model,yaw,name,q,bytes,scene}
    assert(isPlan(scene,plan))
    return plan
  })
  return {catalog,lib}
}
function isPlan(a,p){
  if(!a.tree.global||!match(a.tree.dimensions,[212,216])||a.tree.root.children.length!==2)return false
  const roots=a.tree.root.children.map(n=>a.byId.get(n.id))
  if(!roots.every(r=>r&&r.kind==='furniture'&&r.model===p.model&&match(r.scale,[1,1,1],.0001)&&
      (match(r.quat,p.q,.0001)||match(r.quat,p.q.map(v=>-v),.0001))))return false
  return pos.every(pt=>roots.some(r=>match(r.pos,pt,.001)))
}
function inspect(a,plans){
  const p=plans.find(p=>isPlan(a,p))
  if(!p)throw Error('地块、数量、姿态或点位与对照不一致')
  if(a.token===p.scene.token||match(a.tree.bounds,p.scene.tree.bounds,.01))throw Error('输入原图或整宅范围未经重算')
  const bounds=a.tree.bounds.map(x=>x/100)
  const min=bounds.slice(0,3).map((x,i)=>format(x-pos[0][i]))
  const max=bounds.slice(3).map((x,i)=>format(x-pos[1][i]))
  const spans=max.map((x,i)=>format(x-min[i]))
  if(spans.some(x=>x<=0))throw Error('扣除点位跨度后边界无效')
  return {key:p.key,model:p.model,token:a.token,boundsM:bounds.map(format),min,max,spans}
}
function verdict(r){
  if(!r.A||!r.B)return '等待 A、B 两份有效的游戏整宅回导。'
  const matchXZ=(o,s)=>match([o.min[0],o.min[2],o.max[0],o.max[2]],[-s[0]/2,-s[1]/2,s[0]/2,s[1]/2],.03)
  if(!matchXZ(r.A,[1,1])||!matchXZ(r.B,[10,.25]))return '标尺未通过。可能有范围下限、附加边距或锚点偏移，不建议批量外推。'
  if(!r.C||!r.D)return 'A、B 水平四边与标称尺寸吻合（每边容差 3 厘米）。树形旋转待核。'
  const c=r.C,d=r.D
  const spin=match([c.min[0],c.max[0],c.min[2],c.max[2]],[-d.max[2],-d.min[2],d.min[0],d.max[0]],.05)
  return spin?'标尺与树形旋转对照吻合。仅支持这批样本的水平外框假设，不能推出实心范围。':'标尺吻合，但树形旋转结果不一致。请保留为待核，不外推至其他家具。'
}
function deliver(){
  for(const d of [dest,inbox])fs.mkdirSync(d,{recursive:true})
  const {catalog,lib}=setup()
  for(const p of catalog){
    const file=path.join(dest,p.name)
    if(!fs.existsSync(file))fs.writeFileSync(file,p.bytes,{flag:'wx'})
    assert(fs.readFileSync(file).equals(p.bytes),'保留已有同名文件，请核实 '+file)
  }
  const grouped={},bad=[],r={}
  for(const f of fs.readdirSync(inbox,{withFileTypes:true})){
    if(!f.isFile()||!/[.]blueprintx(16)?$/i.test(f.name))continue
    try{
      const file=path.join(inbox,f.name)
      if(fs.statSync(file).size>codec.MAX_BYTES)throw Error('文件过大')
      const v=inspect(S.read(fs.readFileSync(file),f.name,lib),catalog)
      ;(grouped[v.key]??=[]).push({...v,file:f.name})
    }catch(e){bad.push(f.name+'　'+e.message)}
  }
  for(const [k,values] of Object.entries(grouped)){
    if(values.some(v=>!match(v.boundsM,values[0].boundsM,.001)))bad.push(k+' 组回导有分歧，本次不采用')
    else r[k]=values[0]
  }
  const result=verdict(r)
  const lines=['整宅外框试验',result,'本工具只读游戏另存的整宅文件。每份只有两件同款同朝向家具，X、Z 摆放跨度均为 40 米。','计算时分别扣除摆放跨度。Y 可能受到系统最低范围影响，不作为家具高度。下列结果不写入总库。','']
  for(const p of catalog){
    const v=r[p.key]
    lines.push(p.key+'　'+p.name+'　'+(v?'水平候选宽深（世界 X、Z） '+v.spans[0]+' × '+v.spans[2]+' 米，未认定为碰撞尺寸。':'未取得有效回导'))
  }
  C.atomic(path.join(dir,'回导检查.txt'),'\ufeff'+lines.concat('',bad).join('\r\n'))
  C.atomic(path.join(dir,'回导检查.json'),JSON.stringify({result,samples:r,excluded:bad},null,2))
  console.log('本地生成并复读通过',catalog.map(p=>p.key+' '+p.bytes.length+'B').join(' / '),result)
}
module.exports={setup,inspect,isPlan,verdict,deliver}
if(require.main===module)deliver()

