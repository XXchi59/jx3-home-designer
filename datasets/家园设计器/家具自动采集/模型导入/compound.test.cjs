'use strict'
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm')
const {box,transform,matrix,prefab,group,vegetation,assemble}=require('./compound.cjs')
const {render}=require('./lookup.cjs')
test('MDL 只采用明确的部件文件，保留相对目录，忽略材质和动作',()=>{
  const {mdl}=require('./compound.cjs')
  const m=mdl(Buffer.from('actor.txt\nbody_hd.mesh body.mtl\n\\data\\source\\item\\hat.mesh\n'),'data/source/unit/actor.mdl')
  assert.deepEqual(m.map(x=>x.asset),['data/source/unit/body_hd.mesh','data/source/item/hat.mesh'])
  assert.throws(()=>mdl(Buffer.from('../unknown.mesh'),'data/source/unit/actor.mdl'))
})
const z=[0,0,0],u=[1,1,1],q=[0,0,0,1],mb=(t,s=u)=>matrix(t,s,q)
test('旋转、平移和非均匀缩放按行向量执行，负缩放也合并所有角',()=>{
  const rot=matrix([200,300,400],[2,3,-1],[0,2,0,2])
  const b=transform(z,[100,100,200],rot)
  assert.deepEqual(b.min,[0,3,2]);assert.deepEqual(b.max,[2,6,4])
  assert.throws(()=>matrix(z,u,[0,0,0,0]))
  assert.throws(()=>box([0,0,1],z))
})
test('从预制体声明外框扣除场景根平移，嵌套家园框仅使用局部矩阵',()=>{
  const h={_tableType:'HouseModelBox',comBasic:{actorLocalMatrix:mb([50,0,0],[2,1,3]),actorBoundBoxMin:[1100,1000,1000],actorBoundBoxMax:[1300,1100,1300]},comHouseModelBox:{Min:z,Max:[100,100,100]}}
  const item={_tableType:'Group',comBasic:{actorLocalMatrix:mb([50,0,0])},comGroup:{elements:{count:1,item_0:h}}}
  const r={comGroupBBox:{BBoxMin:[900,900,900],BBoxMax:[1200,1300,1400]},comBasic:{actorLocalMatrix:mb([1000,1000,1000])},comGroup:{elements:{count:1,item_0:item}}}
  const c=prefab(Buffer.from(JSON.stringify({prefab:r})),'a.prefab')
  assert.deepEqual(c.declaredBoundsM.min,[-1,-1,-1]);assert.deepEqual(c.houseBoundsM.sizeM,[2,1,3])
  assert.deepEqual(c.houseBoundsM.min,[1,0,0]);assert.equal(c.houseErrorM,0)
  r.comBasic.actorLocalMatrix[0]=1.1
  assert.throws(()=>prefab(Buffer.from(JSON.stringify({prefab:r})),'a.prefab'),/非平移/)
})
test('组合件的放置范围与渲染子件并框分别保留，无放置框时不臆造',()=>{
  const text='[Model0]\nMeshName=data\\source\\test.mesh\nScaling=2,1,1\nRotation=0,0,0,1\nTranslation=200,0,300\nLocalBBoxvMin=-50,0,-50\nLocalBBoxvMax=50,100,50\n'
  const a=group(Buffer.from(text))
  assert.deepEqual(a.componentBoundsM.sizeM,[2,1,1]);assert.equal(a.placementBoundsM,null)
  const b=group(Buffer.from('[placementBox]\nLocalBBoxvMax=300,300,300\nLocalBBoxvMin=0,0,0\n'+text))
  assert.deepEqual(b.placementBoundsM.sizeM,[3,3,3]);assert.equal(b.placementVsComponentsM,2.5)
})
test('SRT 声明框按 XZ 反转，独立保留引擎结果',()=>{
  const b=Buffer.alloc(60);b.write('SRT 07.0.0')
  ;[-100,-50,-200,400,500,300].forEach((n,i)=>b.writeFloatLE(n,20+4*i))
  const a=vegetation(b,{kind:'srt',assetId:1},new Map([[1,box([-4,0,-3],[1,5,2])]]))
  assert.deepEqual(a.declaredBoundsM.min,[-4,-.5,-3]);assert.equal(a.headerVsEngineM,.5)
  assert.throws(()=>vegetation(Buffer.alloc(0),{kind:'st',assetId:1},new Map()))
})
test('装配取实际三角面，排除未引用的边界极值，重排索引',()=>{
  const g={vertexCount:4,usedVertices:3,triangles:1,xyz:[0,0,0,1,0,0,1,1,0,99,99,99],indices:[0,1,2]}
  const a=assemble([{g,m:mb(z)},{g,m:mb([200,0,0])}],'test')
  assert.deepEqual(a.sizeM,[3,1,0]);assert.deepEqual([...a.indices],[0,1,2,4,5,6]);assert.equal(a.usedVertices,6)
})
test('查询页离线筛选、转向、无结果与重置，可安全显示含特殊符号的家具名',()=>{
  const v={model:19213,name:'A</script><b>',category:'door',state:'mesh',measuredM:[8,5,.1],diagram:'test.svg',review:[],sockets:[]}
  const html=render({byModel:{19213:v}})
  assert(!html.includes(v.name))
  const elements={}
  const get=id=>elements[id]??={value:'',checked:false,appendChild(){}}
  get('models').textContent=html.match(/application\/json">([^<]*)<\/script>/)[1]
  const document={getElementById:get,querySelector:()=>null,createElement:()=>({})}
  vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],{document,location:{hash:''}})
  assert.match(get('detail').innerHTML,/A&lt;\/script&gt;/)
  get('width').value='1';get('width').oninput()
  assert.match(get('count').textContent,/^0 /)
  get('turn').checked=true;get('turn').oninput()
  assert.match(get('count').textContent,/^1 /)
  get('find').value='无';get('find').oninput()
  assert.match(get('detail').innerHTML,/没有符合/)
  get('reset').onclick();assert.match(get('results').innerHTML,/19213/)
})
