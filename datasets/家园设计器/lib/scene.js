(function (scope, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./codec.js'), require('./diff.js'))
  else scope.JXScene = factory(scope.JXCodec, scope.JXDiff)
})(globalThis, function (codec, diff) {
  'use strict'
  const vec0 = [0,0,0], unit = [0,0,0,1]
  const eq = (a,b) => a===b || (!!a && !!b && a.length===b.length && a.every((x,i)=>x===b[i]))
  const hex = buf => Array.from(buf,x=>x.toString(16).padStart(2,'0')).join('')
  const fingerprint = bytes => hex(bytes.subarray(-16))
  function mul([x,y,z,w],[a,b,c,d]) {
    const v=[w*a+x*d+y*c-z*b,w*b+y*d+z*a-x*c,w*c+z*d+x*b-y*a,w*d-x*a-y*b-z*c]
    const n=Math.hypot(...v)
    return v.map(x=>x/n)
  }
  function rotate([a,b,c],[x,y,z,w]) {
    const u=y*c-z*b,v=z*a-x*c,t=x*b-y*a
    return [a+2*(w*u+y*t-z*v),b+2*(w*v+z*u-x*t),c+2*(w*t+x*v-y*u)]
  }
  const kinds={furniture:'家具',structure:'结构',part:'内建件',light:'灯光节点',base:'基座'}
  function read(bytes, name, lib) {
    bytes = new Uint8Array(bytes.buffer||bytes,bytes.byteOffset||0,bytes.byteLength)
    const tree=codec.parse(bytes,new Set(lib.xyz))
    const encoded=codec.serialize(tree)
    if(!eq(bytes,encoded)) throw new Error('重新编码后和原文件不一致，已停止处理。')
    const token=fingerprint(bytes), tag=lib.tags?.[token]
    const marks=tag&&(tag.marks??(tag.calibration?lib.calibrationMeta:tag.pack?lib.packMeta:lib.meta))
    const rows=[], byId=new Map(), counts={furniture:0,base:0,light:0,part:0,structure:0}
    // 位移来自蓝图的局部厘米坐标。当前样本的挂点位移已折算到其父级，
    // 不重复乘父级倍率。忽略整宅根的场景平移，局部蓝图保留自身根变换。
    function visit(n,origin,q,parent,slots,top) {
      const raw=n.transform, skip=tree.global&&n===tree.root
      const local=raw.length&&!skip?raw.slice(-3).map(v=>v/100):vec0
      const pos=rotate(local,q).map((x,i)=>x+origin[i])
      const quat=raw.length&&!skip?mul(q,raw.slice(-7,-3)):q
      let host=parent, path=slots
      if (n.id!=null) {
        const groupRoot=n.type===8&&n.representation===0xffffffff
        const kind=n.type===4?'light':n.construction?'structure':n.p1===0&&!groupRoot?'furniture':'part'
        const model=n.type===2?null:n.construction?.representation??n.representation??null
        const info=lib.models[model]
        const base=kind==='furniture'&&info?.[1]==='功能-基座'
        const category=base?'base':kind
        const mark=marks?.[n.id+tag.shift]||null
        const shortName=groupRoot?'局部分组':kind==='light'?'内建灯光':n.type===2?'内建分组':kind==='part'?'内建件 '+model:info?.[0]||'模型 '+model
        const label=mark?.[0]||parent?.area||''
        const row={key:token+'-'+n.id,id:n.id,kind,category,model,name:shortName,
          pos,quat,scale:n.scaleCount===3?raw.slice(0,3):Array(3).fill(raw[0]??1),
          parentId:parent?.id??null,socket:slots,connections:n.construction?.connections??null,
          area:label,role:mark?.[1]||'',level:mark?.[2]||parent?.level||(n.type===9||pos[1]<-0.75?'地下':'地表'),
          top:top??n.id,type:n.type,local,group:info?.[1]||''}
        rows.push(row); byId.set(n.id,row); counts[category]++
        host=row; path=''; top=row.top
      } else if (!skip) {path+='/'+n.type+'.'+n.index}
      for (const c of n.children) visit(c,pos,quat,host,path,top)
    }
    visit(tree.root,vec0,unit,null,'',null)
    return {bytes,tree,name,token,rows,counts,byId,tag,models:new Set(rows.filter(r=>r.category==='furniture').map(r=>r.model)).size}
  }
  // 除语义匹配外，独立检查文件结构相同的两棵树。不同结构不按行强配。
  function audit(a,b) {
    const A=a.tree,B=b.tree
    const result={exact:eq(a.bytes,b.bytes),sameLayout:true,paired:0,rawTransforms:0,
      renumbered:0,opaqueLights:0,other:0,offset:null,bounds:!eq(A.bounds,B.bounds),
      nextId:A.nextId!==B.nextId,header:false,root:!eq(A.root.transform,B.root.transform)}
    if(A.global===B.global){
      for(let i=0;i<A.root.start;i++) if((i<13||i>=41)&&A.payload[i]!==B.payload[i]) result.header=true
    }else result.header=true
    const offsets=new Set()
    function walk(n,m) {
      if(!result.sameLayout)return
      if(n.type!==m.type||n.headerLength!==m.headerLength||n.scaleCount!==m.scaleCount||
         n.children.length!==m.children.length||n.representation!==m.representation||
         n.construction?.representation!==m.construction?.representation||n.index!==m.index) {
        result.sameLayout=false;return
      }
      result.paired++
      if(n.id!=null) {
        offsets.add(m.id-n.id)
        if(m.id!==n.id)result.renumbered++
      }
      if(!eq(n.transform,m.transform))result.rawTransforms++
      let mismatch=false
      for(let i=0;i<n.headerLength;i++){
        if(n.idOffset!=null&&n.start+i>=n.idOffset&&n.start+i<n.idOffset+4)continue
        if(A.payload[n.start+i]!==B.payload[m.start+i]){mismatch=true;break}
      }
      if(mismatch) result[n.type===4?'opaqueLights':'other']++
      n.children.forEach((c,i)=>walk(c,m.children[i]))
    }
    walk(A.root,B.root)
    if(result.sameLayout)result.offset=offsets.size===1?[...offsets][0]:null
    else for (const k of ['paired','rawTransforms','renumbered','opaqueLights','other']) result[k]=null
    return result
  }
  function compare(a,b,options={}) {
    const raw=audit(a,b), warnings=[]
    if(a.tree.global!==b.tree.global||!eq(a.tree.dimensions,b.tree.dimensions))warnings.push('蓝图类型或地块尺寸不同，请换成同一地块的对应导出。')
    if(raw.root)warnings.push('根变换不同。整宅仅在各自的宅地坐标内比较。')
    if(!raw.sameLayout) warnings.push('原始节点顺序或结构不一致。采用实例和空间关系匹配，重复件可能有歧义。')
    const {changes,stats}=diff.compare(a.rows,b.rows,options)
    return {changes,stats,raw,warnings,options:{...diff.defaults,...options}}
  }
  function summary(s) {
    const t=s.tree
    return {file:s.name,nativeChecksum:s.token,bytes:s.bytes.length,version:t.version,global:t.global,
      dimensionsM:t.dimensions,boundsCm:t.bounds,nextId:t.nextId,nodes:t.nodeCount,instances:s.rows.length,
      counts:s.counts,models:s.models,roundTripByteIdentical:true}
  }
  function report(a,b,comparison,includeRows=true) {
    const out={source:summary(a),returned:b?summary(b):null,comparison:null,
      note:'文件级检查。坐标以米计，Y 轴向上。整宅位置相对宅地根节点。内建灯光位置取父件参考点。外观、可见性、碰撞和通行仍需实景确认。'}
    if(b) {
      const {changes,...info}=comparison
      out.comparison=info
      if(includeRows)out.comparison.changes=changes
    }else if(includeRows)out.rows=a.rows
    return out
  }
  const col=x=>{let s=String(x??'');if(typeof x==='string'&&/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
  function csv(items) {
    const row=r=>r?[r.id,r.model,kinds[r.category],r.name,r.area,r.role,r.parentId,r.socket,r.connections,
      ...r.pos,...r.quat,...r.scale]:Array(19).fill('')
    const head=['实例','模型','类别','名称','场景','用途','上级实例','挂点','连接值','X米','Y米','Z米','旋转X','旋转Y','旋转Z','旋转W','缩放X','缩放Y','缩放Z']
    const lines=[['变化','匹配依据','位移米','转角度','最大倍率差',...head.map(k=>'A'+k),...head.map(k=>'B'+k)].map(col).join(',')]
    for (const item of items) lines.push([(item.flags||[]).map(k=>diff.labels[k]).join('、'),item.method,
      item.distance,item.angle,item.scaleDelta,...row(item.before),...row(item.after)].map(col).join(','))
    return '\uFEFF'+lines.join('\r\n')
  }
  function members(scene,picks) {
    // 原始层级和局部变换独立保留，以便复查嵌套和缩放。采集选中家具及其子件。
    const out=[]
    function visit(node,owner,chain,depth,include){
      const r=scene.byId.get(node.id)
      const a=node.transform
      const pose={type:node.type,index:node.index??null,
        posM:a.length?a.slice(-3).map(n=>n/100):vec0,
        quat:a.length?a.slice(-7,-3):unit,
        scale:node.scaleCount===3?a.slice(0,3):Array(3).fill(a[0]??1)}
      if(r?.kind==='furniture'){
        const picked=picks.has(r.id)
        include=include||picked
        if(include)out.push({...r,localQuat:pose.quat,localScale:pose.scale,
          socketChain:chain,parentFurnitureId:owner,depth,picked})
        owner=r.id;chain=[];depth++
      }else if(node!==scene.tree.root)chain=chain.concat([pose])
      for(const child of node.children)visit(child,owner,chain,depth,include)
    }
    visit(scene.tree.root,null,[],0,false)
    return out
  }
  return {read,compare,summary,report,csv,kinds,fingerprint,eq,rotate,members}
})
