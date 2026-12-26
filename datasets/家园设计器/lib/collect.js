// 输入为 JXScene.read 的原始结果。每份输出只对应一个来源，所有字节偏移以 0 起算。
(function (scope, factory) {
  'use strict'
  if (typeof module === 'object' && module.exports) module.exports = factory()
  else scope.JXCollect = factory()
})(globalThis, function () {
  'use strict'
  const valid = n => Number.isInteger(n) && n > 0 && n < 0xffffffff
  const ascending = (a,b) => a-b
  const socketNode = n => n.type===5 || n.type===6 || n.type===7
  const normalized = v => v.map(x=>Number(x.toFixed(6)))

  function encode(bytes) {
    if (typeof Buffer !== 'undefined' && Buffer.from)
      return Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength).toString('base64')
    // 每块为 3 的倍数，中间块不出现填充，也不向函数一次传递整棵树。
    const chunks=[]
    for (let i=0;i<bytes.length;i+=12288) {
      chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+12288))))
    }
    return chunks.join('')
  }

  // 仅对最终选中的、互不包含的子树做一次原文复制。永不剥除挂件或拼装空挂点。
  function materialize(scene, choice) {
    const {node,issues,score}=choice
    const {start,end,scaleCount}=node
    const bytes=scene.tree.payload.subarray(start,end)
    const idOffsets=[], builtInParts=[], sockets=[], lights=[]
    function visit(n,path) {
      if (n.idOffset!=null) idOffsets.push(n.idOffset-start)
      if (socketNode(n)) {
        sockets.push({path,offset:n.start-start,type:n.type,index:n.index,count:n.children.length})
      } else if (n.type===4) {
        lights.push({path,offset:n.start-start,byteLength:n.headerLength,idOffset:n.idOffset-start})
      } else if (n!==node) {
        builtInParts.push([path,n.type,n.representation,n.transform.slice()])
      }
      n.children.forEach((c,i)=>visit(c,path?path+'.'+i:String(i)))
    }
    visit(node,'')
    const scaleOffset=node.transformOffset-start
    const rotationOffset=scaleOffset+4*scaleCount
    const pose={path:'root',model:node.representation,type:node.type,idOffset:node.idOffset-start,
      scaleOffset,rotationOffset,positionOffset:rotationOffset+16,scale:node.transform.slice(0,scaleCount),
      rotationXYZW:node.transform.slice(-7,-3),positionCm:node.transform.slice(-3)}
    return {...pose,instance:node.id,source:scene.name,token:scene.token,start,
      byteLength:bytes.length,base64:encode(bytes),idOffsets,nodes:[pose],builtInParts,sockets,lights,
      status:issues.length?'suspect':'candidate',suspect:!!issues.length,issues,score}
  }

  function scan(scene,lib) {
    const {tree,byId}=scene
    const models={}, structures={}, pairs=new Map(), choices=new Map()
    let furnitureCount=0, structureCount=0
    function describe(r) {
      const label=lib.models[r.model]?.[0] || r.name
      if (r.kind==='structure') {
        structureCount++
        const e=structures[r.model]??={model:r.model,name:label,type:r.type,count:0,connections:new Set()}
        e.count++
        e.connections.add(r.connections)
        return e
      }
      furnitureCount++
      const e=models[r.model]??={model:r.model,name:label,base:r.category==='base',count:0,
        scales:new Map(),parents:new Set(),children:new Set(),socketCount:0,template:null}
      e.count++
      const v=normalized(r.scale)
      e.scales.set(v.join(','),v)
      return e
    }

    // 主件是最近一件可摆家具或结构。途中可能隔着多级内建件、分组和挂点。
    function link(host,r,entry,slot) {
      const owner=host.row
      entry.parents.add(owner.model)
      host.entry.children?.add(r.model)
      const socket=slot?slot.path+'@'+slot.node.type+'.'+slot.node.index:'direct'
      const key=[owner.kind,owner.model,r.model,socket].join('/')
      let p=pairs.get(key)
      if (!p) {
        p={parent:owner.model,parentKind:owner.kind,child:r.model,socket,count:0,
          parentInstance:owner.id,childInstance:r.id,parentScale:normalized(owner.scale),
          path:slot?.path??null,type:slot?.node.type??null,index:slot?.node.index??null,
          rawTransform:slot?.node.transform.slice()??null}
        pairs.set(key,p)
      }
      p.count++
    }

    function propose(host) {
      const {entry,node,row,parts,lights,sockets}=host
      entry.socketCount=Math.max(entry.socketCount,sockets)
      if (host.attached) return
      const issues=[]
      if (node.type===3 && !parts && !lights)
        issues.push(node.children.length?'类型 3 只有挂点，未发现内建件':'类型 3 空子树，可能缺少内建件')
      // 空旷原野中的“黄泉·四”“烟波·八”只留一个类型 0 节点，
      // 同型号的手摆回导却各有 2 个内建件。普通单节点花草不能据此判为异常。
      if (node.type===0 && !node.children.length && lib.models[row.model]?.[1]==='景观-特效')
        issues.push('特效仅有单个空节点，请与完整手摆样件核对')
      const known=lib.templates?.[row.model]
      if (known && (known.type!==node.type || known.idOffsets?.length>1+parts+lights+host.groups))
        issues.push('与已有同型号样件的节点类型或内建件数量不符')
      if (lib.models[row.model]?.[3]==='incomplete' && !lights && !parts)
        issues.push('图鉴有不完整试摆记录，本例也未见内建件')
      if (!lib.models[row.model]) issues.push('模型号未收录于当前图鉴')
      // 先过滤结构异常，再优先选取内建信息更完整、接近原始比例的实例。
      const score=(issues.length?0:1000)+Math.min(400,parts+lights)*2+Math.min(100,sockets)
        +(row.scale.every(x=>Math.abs(x-1)<1e-6)?0.5:0)+(row.parentId==null?0.25:0)
      const current=choices.get(row.model)
      if (!current || score>current.score) choices.set(row.model,{node,score,issues})
    }

    function walk(n,host,path,slot) {
      const r=n.id==null?null:byId.get(n.id)
      const userNode=r?.kind==='furniture' || r?.kind==='structure'
      // 未知编号的玩家节点同样阻止其父件成为可独立抽取的候选。
      if (userNode || (n.p1===0 && n.id!=null)) {
        if (host) host.attached=true
        if (userNode && valid(r.model)) {
          const entry=describe(r)
          if (host && r.kind==='furniture') link(host,r,entry,slot)
          host={node:n,row:r,entry,attached:false,parts:0,groups:0,lights:0,sockets:0}
        } else host=null
        path=''
        slot=null
      } else if (host) {
        if (socketNode(n)) {
          host.sockets++
          slot={node:n,path}
        } else if (n.type===4) host.lights++
        else if (n.type===2) host.groups++
        else host.parts++
      }
      for (let i=0;i<n.children.length;i++) {
        walk(n.children[i],host,path?path+'.'+i:String(i),slot)
      }
      if (host?.node===n && r.kind==='furniture') propose(host)
    }
    walk(tree.root,null,'',null)
    for (const e of Object.values(models)) {
      e.scales=[...e.scales.values()]
      e.parents=[...e.parents].sort(ascending)
      e.children=[...e.children].sort(ascending)
      const pick=choices.get(e.model)
      if (pick) e.template=materialize(scene,pick)
    }
    for (const e of Object.values(structures)) e.connections=[...e.connections].sort(ascending)
    return {token:scene.token,name:scene.name,version:tree.version,global:tree.global,
      dimensions:tree.dimensions?.slice()??null,bytes:scene.bytes.length,models,structures,
      furnitureCount,structureCount,pairs:[...pairs.values()]}
  }
  return Object.freeze({scan})
})
