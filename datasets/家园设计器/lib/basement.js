/* 地下室单元定位点为顶面中心。长度为米，内部坐标保留到毫米。 */
;(function(scope,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./codec.js'),require('./scene.js'))
  else scope.JXBasement=factory(scope.JXCodec,scope.JXScene)
})(globalThis,function(C,S){
  'use strict'
  const dirs=[[0,0,1],[1,0,0],[0,0,-1],[-1,0,0],[0,-1,0],[0,1,0]]
  const names=['南 +Z','东 +X','北 −Z','西 −X','下层','上层']
  // 石质 4 米在游戏回导里的单向连接转角与 TY 网格局部方向差一个直角。
  // 写入延用蓝图的旋转约定，显示时按实际有墙的面求网格方向。
  const stoneYaw=[2,2,3,2,0,3,3,3,1,1,0,2,0,1,0,2]
  const yaw=[0,1,2,2,3,3,3,3,0,1,0,2,0,1,0,2]
  function ensure(ok,msg){if(!ok)throw Error(msg)}
  const f=v=>Math.round(v*1000)/1000,key=(x,y,z)=>[f(x),f(y),f(z)].join('/')
  const at=c=>key(c.x,c.y,c.z)
  const neighbor=(c,i)=>{const [x,y,z]=dirs[i];return key(c.x+x*c.size,c.y+y*c.size,c.z+z*c.size)}
  const rotate=(m,k)=>((m<<k)|(m>>(4-k)))&15
  const sizeOf=id=>[74,82,83,84].includes(id)?4:[113,114].includes(id)?8:null
  const angle=q=>(Math.round(Math.atan2(q[1],q[3])*4/Math.PI)%4+4)%4
  function form(mask,prefer){
    ensure(Number.isInteger(mask)&&mask>=0&&mask<=127,'无法识别地下室连接值')
    const open=mask&15,walls=15^open
    const floor=!(mask&16),roof=!(mask&96)
    const patterns=[0,1,3,5,7,15]
    const k=prefer!=null&&patterns.includes(rotate(walls,(4-prefer)%4))?prefer:yaw[open]
    const i=patterns.indexOf(rotate(walls,(4-k)%4))
    ensure(i>=0,'未匹配到朝向')
    const index=i+(floor?6:0)+(roof?12:0)
    return {index,letter:String.fromCharCode(65+index),turn:k,roof,floor,walls}
  }
  // 形态表中的挂面编号不等于世界方向。空面和反向辅助面不参与挂接。
  function surfaces(spec,mask,prefer){
    const a=form(mask,prefer),v=spec.forms[a.index]
    const solid=rotate(v.solid&15,a.turn)|(v.solid&48)
    ensure(solid===(a.walls|(a.floor?16:0)|(a.roof?32:0)),'地下室网格与连接方向不符')
    const slots=Array(6).fill(null)
    v.sockets.forEach((local,index)=>{
      if(local<6&&(v.solid&(1<<local)))slots[local<4?(local+a.turn)%4:local]=index
    })
    return {...a,solid,slots}
  }
  function maskAt(c,map){
    let m=c.entry?64:0
    for(let i=0;i<6;i++)if(map.get(neighbor(c,i))?.size===c.size)m|=1<<i
    return m
  }
  function connectivity(map){
    const reachable=new Set(),queue=[]
    for(const [k,c] of map)if(c.entry&&c.y===0){reachable.add(k);queue.push(c)}
    for(let j=0;j<queue.length;j++){
      const c=queue[j]
      for(let i=0;i<6;i++){
        const k=neighbor(c,i),o=map.get(k)
        if(o?.size===c.size&&!reachable.has(k)){reachable.add(k);queue.push(o)}
      }
    }
    return new Set([...map.keys()].filter(k=>!reachable.has(k)))
  }
  function open(scene){
    const t=scene.tree
    ensure(t.global,'请先载入整宅蓝图。局部家具蓝图不含地下室地块。')
    const map=new Map(),grid={},dims=t.dimensions,problems=[]
    for(const node of t.root.children){
      if(node.type!==9)continue
      const {representation:id,connections:mask}=node.construction
      const size=sizeOf(id)
      ensure(size,'未知地下室组件 #'+id)
      const [s,qx,qy,qz,qw,xx,yy,zz]=node.transform
      const [x,y,z]=[xx,yy,zz].map(n=>f(n/100)),turn=angle([qx,qy,qz,qw])
      const c={id,x,y,z,size,mask,entry:!!(mask&64),node,turn}
      ensure(!map.has(at(c)),'原图有重合地下室单元 '+at(c))
      const a=form(mask,turn)
      if(Math.abs(s-1)>1e-5||Math.hypot(qx,qz)>1e-5||Math.abs(Math.sin(2*Math.atan2(qy,qw)-turn*Math.PI/2))>.0001||
        t.payload[node.start+9]!==1||node.children.length!==(a.roof?7:6)||node.children.some((p,i)=>p.type!==5||p.index!==i)||
        y>0||c.entry&&y!==0)problems.push(at(c)+' 单元格式待核对')
      map.set(at(c),c)
      grid[size]??=[x,z]
    }
    ensure(scene.rows.filter(r=>r.type===9).length===map.size,'有嵌套地下室，暂不改写')
    for(const c of map.values())if(maskAt(c,map)!==c.mask)problems.push(at(c)+' 相邻连接与原图不符')
    for(const w of [4,8])grid[w]??=dims.map(v=>-v/2+w/2)
    return {map,grid,dims,problems,nextId:t.nextId,isolated:connectivity(map)}
  }
  function gridFor(state,w){
    const [ox,oz]=state.grid[w]
    return state.dims.map((d,i)=>{
      const o=i?oz:ox
      return {min:f(o+Math.ceil(((-d+w)/2-o)/w-1e-7)*w),max:f(o+Math.floor(((d-w)/2-o)/w+1e-7)*w)}
    })
  }
  function modify(state,op){
    const {map,dims}=state
    ensure(!state.problems.length,'原图连接异常，暂时只读。'+state.problems[0])
    const w=sizeOf(op.id)
    ensure(w&&['dig','fill','shaft','seal'].includes(op.mode),'未选择有效的组件或操作')
    const [gx,gz]=gridFor(state,w),y=op.y
    ensure(Number.isFinite(y)&&y<=0&&Number.isInteger(y/w)&&Math.abs(y)+w<=100000,'施工深度必须与单元高度对齐')
    ensure(op.mode==='dig'||op.mode==='fill'||y===0,'只能在第一层开设或封闭地表洞口')
    ensure(op.points.length&&op.points.length<=65535,'请选择施工格')
    const next=new Map(map),touched=new Set()
    let serial=state.nextId
    const fresh=[]
    for(const [x,z] of op.points){
      ensure(Number.isFinite(x)&&Number.isFinite(z)&&x>=gx.min&&x<=gx.max&&z>=gz.min&&z<=gz.max,'超出地块范围')
      for(const [v,g] of [[x,gx],[z,gz]])ensure(Math.abs((v-g.min)/w-Math.round((v-g.min)/w))<1e-6,'坐标未对齐当前网格，请点选格心')
      const k=key(x,y,z),cur=next.get(k)
      ensure(!cur||cur.size===w,'施工格与另一种规格重叠')
      if(op.mode==='dig'){
        if(cur)continue
        const c={id:op.id,x,y,z,size:w,entry:y===0&&!!op.entry&&x===op.points[0][0]&&z===op.points[0][1],newId:serial++}
        fresh.push(c);next.set(k,c)
      }else if(op.mode==='fill'){
        if(!cur)continue
        ensure(!cur.node?.children.some(n=>n.children.length),'此格挂有家具，请保留该格')
        next.delete(k)
      }else{
        ensure(cur,'请先挖掘，再设置洞口')
        if(cur.entry===(op.mode==='shaft'))continue
        next.set(k,{...cur,entry:op.mode==='shaft'})
      }
      touched.add(k)
      for(let i=0;i<6;i++)touched.add(neighbor(cur||next.get(k),i))
    }
    ensure(touched.size,'所选格没有可改变的内容')
    ensure(serial<=0xffffffff&&next.size<=65535,'单元或编号数量超出蓝图格式上限')
    const offGrid=[...map.values()].filter(c=>c.size!==w||Math.abs((c.x-gx.min)/w-Math.round((c.x-gx.min)/w))>1e-6||
      Math.abs((c.z-gz.min)/w-Math.round((c.z-gz.min)/w))>1e-6||c.y%w)
    for(const a of fresh)for(const b of offGrid){
      const s=(a.size+b.size)/2-.0001
      ensure(!(Math.abs(a.x-b.x)<s&&Math.abs(a.z-b.z)<s&&Math.abs(a.y-a.size/2-b.y+b.size/2)<s),'与其他规格或错位的单元相交，请另选格子')
    }
    for(const k of touched){
      const c=next.get(k)
      if(!c)continue
      const mask=maskAt(c,next)
      if(c.mask===mask)continue
      ensure(!c.node?.children.some(s=>s.children.length),'相邻格 '+k+' 的挂面有家具，已保留原结构。')
      const turn=c.node?.construction.connections===mask?angle(c.node.transform.slice(1,5)):
        mask===64?0:c.id===84?stoneYaw[mask&15]:form(mask).turn
      next.set(k,{...c,mask,turn})
    }
    const isolated=connectivity(next)
    for(const k of isolated)ensure(state.isolated.has(k),'操作会使 '+k+' 无法连到地表洞口。请先留入口或从相邻格挖通。')
    return {...state,map:next,isolated,nextId:serial}
  }
  // 复制既有节点原文。新单元使用与本地 11.blueprintx16 的六种样件一致的 v7 结构。
  function commit(scene,state,lib){
    const t=scene.tree
    const original=open(scene)
    ensure(!original.problems.length&&!state.problems.length,'原始结构待核对')
    const index=new Map([...state.map.values()].filter(c=>c.node).map(c=>[c.node.id,c]))
    const payload=new Uint8Array(t.payload.length+6*12+7*5)
    payload.set(t.payload)
    const header=new DataView(payload.buffer),templates={}
    let pos=t.payload.length
    for(const id of [74,82,83,84,113,114]){
      templates[id]=pos
      payload[pos]=9;header.setUint16(pos+5,id,true);payload[pos+9]=1;pos+=12
    }
    const slots=Array.from({length:7},(_,index)=>{
      const start=pos;pos+=5
      payload[start]=5;header.setUint16(start+1,index,true)
      return {type:5,index,start,headerLength:5,transformOffset:start+5,scaleCount:0,transform:[],children:[]}
    })
    const children=[],bounds=t.bounds.slice(),protectedNodes=[]
    let changed=0
    function append(c){
      const old=c.node
      ensure(c.mask===maskAt(c,state.map),'施工后邻接不一致')
      if(old&&old.construction.connections===c.mask){
        children.push(old);protectedNodes.push(old);return
      }
      ensure(!old?.children.some(n=>n.children.length),'此格仍有挂件')
      const a=form(c.mask,c.turn),start=old?.start??templates[c.id],id=old?.id??c.newId
      const turns=[ [0,1],[Math.SQRT1_2,Math.SQRT1_2],[1,0],[-Math.SQRT1_2,Math.SQRT1_2] ]
      const [s,w]=turns[c.turn]
      children.push({type:9,start,id,idOffset:start+1,headerLength:12,transformOffset:start+12,
        scaleCount:1,transform:[1,0,s,0,w,c.x*100,c.y*100,c.z*100],
        construction:{representation:c.id,connections:c.mask},children:slots.slice(0,a.roof?7:6)})
      if(!old){
        const d=c.size/2
        const lo=[c.x-d,c.y-c.size,c.z-d],hi=[c.x+d,c.y,c.z+d]
        lo.forEach((v,j)=>{bounds[j]=Math.min(bounds[j],100*v);bounds[3+j]=Math.max(bounds[3+j],100*hi[j])})
      }
      changed++
    }
    for(const n of t.root.children){
      if(n.type!==9){children.push(n);protectedNodes.push(n);continue}
      const c=index.get(n.id)
      if(c)append(c)
      else {ensure(n.children.every(s=>!s.children.length),'不能删除有挂件的单元');changed++}
    }
    for(const c of state.map.values())if(!c.node)append(c)
    ensure(changed,'地下室与原图一致，无需应用')
    ensure(children.length<=65535,'超出整宅顶层节点数量限制')
    const orphan=connectivity(state.map)
    ensure([...orphan].every(k=>original.isolated.has(k)),'存在新增孤立单元')
    const bytes=C.serialize({...t,payload,bounds,nextId:state.nextId,root:{...t.root,children}})
    const token=S.fingerprint(bytes)
    const result=S.read(bytes,scene.name,scene.tag?{...lib,tags:{...lib.tags,[token]:scene.tag}}:lib)
    const check=open(result)
    ensure(check.map.size===state.map.size&&!check.problems.length&&check.nextId===state.nextId,'回读单元不一致')
    for(const [k,c] of state.map){
      const v=check.map.get(k)
      ensure(v&&v.mask===c.mask&&v.id===c.id&&v.node.id===(c.node?.id??c.newId)&&v.turn===c.turn,'回读连接或朝向错误 '+k)
    }
    const byId=new Map(result.tree.root.children.map(n=>[n.id,n]))
    for(const n of protectedNodes){
      const newer=byId.get(n.id)
      ensure(newer&&S.eq(t.payload.subarray(n.start,n.end),result.tree.payload.subarray(newer.start,newer.end)),'非施工节点出现改动 '+n.id)
    }
    return {scene:result,changed}
  }
  return {open,modify,commit,gridFor,form,surfaces,rotate,maskAt,connectivity,neighbor,key,at,dirs,names,sizeOf,angle}
})
