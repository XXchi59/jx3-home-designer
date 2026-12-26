'use strict'
const {trace}=require('../../lib/silhouette.js')
const {opening}=require('../profiles.cjs')
const round=x=>Math.round(x*1e6)/1e6
// 保守光栅化。每一行取三角形与整条像素带相交的最左、最右界，避免漏掉细框。
function raster({xyz,indices,sizeM,minM,maxM},a,b,res){
  const W=sizeM[a],H=sizeM[b]
  if(Math.min(W,H)<=1e-6)return null
  const scale=res/Math.max(W,H)
  const w=Math.max(32,Math.round(W*scale)),h=Math.max(32,Math.round(H*scale))
  const bits=new Uint8Array(w*h)
  const u=new Float64Array(xyz.length/3),v=new Float64Array(u.length)
  for(let i=0;i<u.length;i++){
    u[i]=(xyz[i*3+a]-minM[a])/W*w
    v[i]=(b===1?maxM[b]-xyz[i*3+b]:xyz[i*3+b]-minM[b])/H*h
  }
  const left=new Float64Array(h),right=new Float64Array(h)
  function edge(i,j,top,end){
    if(v[i]>v[j])[i,j]=[j,i]
    const dy=v[j]-v[i],dx=u[j]-u[i]
    if(!dy)return // 横边的两个端点已由相邻边覆盖
    const lo=Math.max(top,Math.floor(v[i])),hi=Math.min(end,Math.ceil(v[j]))
    for(let y=lo;y<hi;y++){
      const s=u[i]+dx*Math.max(0,(y-v[i])/dy)
      const t=u[i]+dx*Math.min(1,(y+1-v[i])/dy)
      left[y]=Math.min(left[y],s,t)
      right[y]=Math.max(right[y],s,t)
    }
  }
  let cost=0
  for(let k=0;k<indices.length;k+=3){
    const i=indices[k],j=indices[k+1],l=indices[k+2]
    const top=Math.max(0,Math.floor(Math.min(v[i],v[j],v[l])))
    const end=Math.min(h,Math.ceil(Math.max(v[i],v[j],v[l])))
    if(top>=end)continue
    cost+=end-top
    if(cost>20000000)throw Error('三角形投影过密，需单独复核')
    left.fill(Infinity,top,end);right.fill(-Infinity,top,end)
    edge(i,j,top,end);edge(j,l,top,end);edge(l,i,top,end)
    for(let y=top;y<end;y++)if(right[y]>=left[y]){
      const x=Math.min(w-1,Math.max(0,Math.floor(left[y])))
      bits.fill(1,y*w+x,y*w+Math.min(w,Math.max(x+1,Math.ceil(right[y]))))
    }
  }
  return {bits,w,h,W,H}
}
function projection(g,plane,door){
  const [a,b]=[...plane].map(s=>'XYZ'.indexOf(s))
  const mask=raster(g,a,b,door?800:256)
  if(!mask)return {skip:'投影退化为线或点，保留原始厚度'}
  const {bits,w,h,W,H}=mask
  const rgba=new Uint8Array((w+4)*(h+4)*4)
  let pixels=0
  for(let i=0;i<bits.length;i++)if(bits[i]){
    rgba[((Math.floor(i/w)+2)*(w+4)+i%w+2)*4+3]=255
    pixels++
  }
  if(!pixels)return {skip:'无可用投影'}
  const r={grid:[w,h],sizeM:[W,H].map(round),cellM:[W/w,H/h].map(round),
    coverage:round(pixels/(w*h)),contours:[]}
  try{
    const t=trace({width:w+4,height:h+4,data:rgba},{background:'alpha',minArea:1,simplify:.55})
    r.contours=t.contours.map(({kind,points})=>({kind,points:points.map(([x,y])=>[x-2,y-2])}))
    r.discarded=t.discarded
  }catch{r.skip='轮廓过于零碎，保留外框和覆盖率'}
  if(door){
    const rect=opening(bits,w,h,W,H)
    if(rect){
      const [x0,y0,x1,y1]=rect.rectPx
      rect.localRectM=[g.minM[a]+x0*W/w,g.maxM[b]-y1*H/h,g.minM[a]+x1*W/w,g.maxM[b]-y0*H/h].map(round)
      r.opening=rect
    }
  }
  return r
}
// 水平面与渲染三角形的实际交线。保持为线段，不强行闭合，也不视为碰撞区域。
function section(g,aboveMin){
  const {xyz,indices,minM}=g,y=minM[1]+aboveMin,segments=[]
  const row={aboveMinM:aboveMin,yM:round(y),segments}
  function cut(i,j){
    const t=(y-xyz[i+1])/(xyz[j+1]-xyz[i+1])
    return [0,2].map(k=>round(xyz[i+k]*(1-t)+xyz[j+k]*t))
  }
  for(let k=0;k<indices.length;k+=3){
    const a=3*indices[k],b=3*indices[k+1],c=3*indices[k+2]
    const A=xyz[a+1]>y,B=xyz[b+1]>y,C=xyz[c+1]>y
    if(A===B&&B===C)continue
    const p=A!==B?cut(a,b):cut(c,a),q=B!==C?cut(b,c):cut(c,a)
    if(p[0]===q[0]&&p[1]===q[1])continue
    if(segments.length>=15000)return {aboveMinM:aboveMin,yM:round(y),skip:'截面过密，未保存'}
    segments.push([...p,...q])
  }
  return row
}
function analyze(g,isDoor=false){
  const {xyz,indices,...metrics}=g
  const views={},front=g.sizeM[0]>=g.sizeM[2]?'XY':'ZY'
  for(const plane of ['XY','ZY','XZ']){
    try{views[plane]=projection(g,plane,isDoor&&plane===front)}
    catch(e){views[plane]={skip:e.message}}
  }
  const sections=[.25,1,1.8].filter(h=>h<g.sizeM[1]-1e-6).map(h=>section(g,h))
  const flat='XYZ'.split('').filter((d,i)=>g.sizeM[i]<=1e-6)
  return {...metrics,flatAxes:flat,views,sections,openingPlane:views[front].opening?front:null}
}
module.exports={analyze,section,projection,round}
