(function(scope){
  'use strict'
  const schema='jx3.home.library.v1'
  const sorted=a=>[...a].sort((a,b)=>a-b)
  function rank(sources){
    const rest=sources.map(s=>({s,items:Object.keys(s.models).map(Number)}))
    const seen=new Set(),order=[]
    while(rest.length){
      for(const t of rest)t.gain=t.items.filter(x=>!seen.has(x)).length
      rest.sort((a,b)=>b.gain-a.gain||b.items.length-a.items.length||a.s.name.localeCompare(b.s.name))
      const {s,items,gain}=rest.shift()
      for(const x of items)seen.add(x)
      order.push({name:s.name,token:s.token,distinct:items.length,gain,cumulative:seen.size})
    }
    return order
  }
  function index(lib,sources,measurements=[]){
    const registered=new Set(),structured=new Set(),observed=new Set(),unknown=new Set(),candidate=new Set(),suspect=new Set(),seenBy={}
    for (const [m,v] of Object.entries(lib.models)){
      if(['original','returned'].includes(v[3]))registered.add(+m)
      if(v[3]==='structure')structured.add(+m)
    }
    for (const s of sources) {
      for(const [id,detail] of Object.entries(s.models)){
        const model=+id
        observed.add(model)
        if(!lib.models[model])unknown.add(model)
        if(detail.template){
          if(detail.template.suspect) suspect.add(model)
          else candidate.add(model)
        }
        ;(seenBy[id]??=[]).push({token:s.token,count:detail.count,status:detail.template?.status||'observed'})
      }
    }
    const measured=new Map()
    for(const m of measurements){
      if(!measured.has(m.model))measured.set(m.model,new Set())
      measured.get(m.model).add(m.axis)
    }
    const status={},queue=[]
    for(const [id,v] of Object.entries(lib.models)){
      const n=+id
      const current=registered.has(n)?'独立样件':structured.has(n)?'结构模板':candidate.has(n)?'候选待复核':suspect.has(n)?'疑似不完整':observed.has(n)?'仅观察到':v[3]==='incomplete'?'样件不完整':'未收样件'
      const axes=Array.from(measured.get(n)||[]).sort().join('')
      status[id]={name:v[0],catalogId:v[2],group:v[1],current,axes,observations:seenBy[id]||[]}
      if(!registered.has(n)&&!structured.has(n))queue.push(n)
    }
    const coverage={catalog:Object.keys(lib.models).length,standalone:registered.size,structures:structured.size,
      sources:sources.length,observedFurniture:observed.size,unknown:sorted(unknown),
      newCandidates:sorted([...candidate].filter(x=>!registered.has(x))),
      review:sorted([...suspect].filter(x=>!registered.has(x)&&!candidate.has(x))),
      screenshotModels:measured.size,xyzMeasured:[...measured.values()].filter(t=>t.size===3).length,
      lackingStandaloneOrStructure:queue.length}
    return {coverage,byModel:status,queryOrder:rank(sources),queue}
  }
  function pack(base,lib,sources,measurements=[],groups=[]){
    const info=index(lib,sources,measurements)
    if(measurements.length){
      const G=typeof module==='object'&&module.exports?require('./geometry.js'):scope.JXGeometry
      const byModel=new Map()
      for(const m of measurements){
        if(!byModel.has(m.model))byModel.set(m.model,[])
        byModel.get(m.model).push(m)
      }
      for(const [id,rows] of byModel){
        const original=base.byModel[id]?.geometry
        if(original&&info.byModel[id])info.byModel[id].withMeasurements=G.resolve(original,rows)
      }
    }
    return {schema,baseVersion:base.guide.assembled,about:'按模型号查 base.byModel、base.templates、index.byModel。sources 按蓝图文件尾校验值去重。候选节点、截图轮廓和组合笔记单独保存，不能证明游戏可见性或碰撞。',index:info,base,sources,measurements,groups}
  }
  function validate(s){
    if(!s||typeof s.name!=='string'||!/^[0-9a-f]{32}$/.test(s.token)||s.version!==7||
       !s.models||typeof s.models!=='object'||!Array.isArray(s.pairs))throw Error('来源记录格式不完整。')
    for(const [k,m] of Object.entries(s.models)){
      if(!/^\d+$/.test(k)||+k!==m.model||!Number.isSafeInteger(m.count)||m.count<=0)throw Error('来源型号或数量错误。')
      if(m.template&&(!Number.isSafeInteger(m.template.byteLength)||m.template.byteLength<=0||
        typeof m.template.base64!=='string'||Math.ceil(m.template.byteLength/3)*4!==m.template.base64.length||
        !/^[a-zA-Z0-9+/]+={0,2}$/.test(m.template.base64)))throw Error('样件记录不完整。')
    }
    return s
  }
  const api={schema,index,pack,validate,rank}
  if(typeof module==='object'&&module.exports)module.exports=api
  else scope.JXLibrary=api
})(globalThis)
