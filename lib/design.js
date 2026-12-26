// 预排层的坐标原点是假设，不回写家具资料或蓝图。
;(function(scope){
  'use strict'
  const finite=a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)
  const drawable=m=>!!(m?.confirmed&&!m.brush&&m.method!=='特效或灯光辅助框'&&finite(m.size)&&finite(m.center)&&m.size.every(v=>v>=0))
  function combine(prior,data){
    const result={...prior}
    for(const [id,m] of Object.entries(data)){
      if(!drawable(m)){
        if(m.brush||!m.confirmed||m.method==='特效或灯光辅助框')result[id]={...prior[id],skipModel:true}
        continue
      }
      result[id]={model:+id,modelData:m,source:m.method,level:m.mesh?'mesh':'envelope',size:m.size,
        offset:[null,null,null],localCenter:m.center,conflict:false,prior:prior[id]}
    }
    return result
  }
  function basis(q){
    const n=Math.hypot(...q)
    if(!Number.isFinite(n)||n<1e-10)return null
    const [x,y,z,w]=q.map(a=>a/n)
    return [[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)],
      [2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)],[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]]
  }
  function bounds(row,g){
    if(!['furniture','structure'].includes(row.kind)||!finite(row.scale)||row.scale.some(n=>n<=0)||!finite(row.pos)||!finite(g?.size)||!finite(g.localCenter||g.offset)||g.skipModel)return null
    const axes=basis(row.quat)
    if(!axes)return null
    const local=(g.localCenter||g.offset).map((n,i)=>n*row.scale[i]),size=g.size.map((n,i)=>n*row.scale[i])
    const frame=axes.map((a,i)=>a.map(x=>x*size[i]))
    const center=row.pos.map((p,k)=>p+axes.reduce((s,a,i)=>s+a[k]*local[i],0))
    const span=center.map((_,k)=>frame.reduce((s,a)=>s+Math.abs(a[k]),0))
    const min=center.map((n,i)=>n-span[i]/2),max=center.map((n,i)=>n+span[i]/2)
    return {center,span,min,max,size,frame,axes}
  }
  function hull(points){
    const pts=points.sort((a,b)=>a[0]-b[0]||a[1]-b[1])
    function chain(p){
      const out=[]
      for(const c of p){
        while(out.length>1){
          const a=out.at(-2),b=out.at(-1)
          if((b[0]-a[0])*(c[1]-a[1])>(b[1]-a[1])*(c[0]-a[0]))break
          out.pop()
        }
        out.push(c)
      }
      out.pop();return out
    }
    return chain(pts).concat(chain(pts.reverse()))
  }
  const views={xy:[0,1,2,-1],zy:[2,1,0,-1],xz:[0,2,1,1]}
  const decoded=new WeakMap()
  function loops(v){
    if(!v)return []
    if(decoded.has(v))return decoded.get(v)
    const raw=Uint8Array.from(atob(v[2]),ch=>ch.charCodeAt(0))
    const nums=new Int16Array(raw.buffer),out=[]
    for(let i=0;i<nums.length;){
      const count=nums[i++],loop=[]
      if(count<1||i+count*2>nums.length)throw Error('轮廓长度异常')
      for(let j=0;j<count;j++)loop.push([nums[i++],nums[i++]])
      out.push(loop)
    }
    decoded.set(v,out)
    return out
  }
  // 当视线与某一局部轴重合时，另一对轴张成完整投影面，含俯视平面内任意转角。
  function project(row,g,plane){
    const b=bounds(row,g)
    if(!b)return null
    const [x,y,d,sign]=views[plane]
    const center=[b.center[x],sign*b.center[y]],span=[b.span[x],b.span[y]]
    const hidden=b.axes.findIndex(a=>Math.abs(a[x])<1e-6&&Math.abs(a[y])<1e-6)
    const source=['zy','xz','xy'][hidden]
    const v=source&&g.modelData?.mesh?.views[source.toUpperCase()]
    if(v){
      const [i,j,,orientation]=views[source],u=b.frame[i],w=b.frame[j]
      const paths=loops(v).map(loop=>loop.map(([a,c])=>{
        const s=a/v[0]-.5,t=orientation*(c/v[1]-.5)
        return [center[0]+s*u[x]+t*w[x],center[1]+sign*(s*u[y]+t*w[y])]
      }))
      return {center,span,paths,outline:true}
    }
    const corners=Array.from({length:8},(_,i)=>[x,y].map((k,j)=>center[j]+(j?sign:1)*b.frame.reduce((v,a,n)=>v+(i&(1<<n)?.5:-.5)*a[k],0)))
    return {center,span,paths:[hull(corners)],outline:false}
  }
  function limits(row,g,dimensions){
    const b=bounds(row,g)
    if(!b)return null
    const excess=dimensions?[0,2].map((k,i)=>Math.max(0,b.max[k]-dimensions[i]/2,-b.min[k]-dimensions[i]/2)):null
    return {...b,excess}
  }
  const api={combine,drawable,bounds,project,limits,loops,views,basis}
  if(typeof module==='object'&&module.exports)module.exports=api
  else scope.JXDesign=api
})(globalThis)
