'use strict'
// 仅处理原图透明、外缘近矩形、已知规格的薄门墙。按外框四角校正，不把摆放点当几何中心。
const {matrix,apply}=require('../lib/wall-photo.js')
const {trace}=require('../lib/silhouette.js')
const round=x=>Math.round(x*1000)/1000
const unit=[[0,0],[1,0],[1,1],[0,1]]
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function sample(im,cut,x,y){
  const u=Math.floor(x),v=Math.floor(y)
  return u>=0&&v>=0&&u<im.width&&v<im.height&&im.data[(v*im.width+u)*4+3]>=cut
}
function quad(im,cut,aspect){
  const best=[Infinity,Infinity,Infinity,Infinity],corners=[]
  for(let y=0;y<im.height;y++)for(let x=0;x<im.width;x++){
    if(!sample(im,cut,x,y))continue
    const score=[x+y,y-x,-x-y,x-y]
    for(let i=0;i<4;i++)if(score[i]<best[i]){
      best[i]=score[i];corners[i]=[x+.5,y+.5]
    }
  }
  if(corners.length!==4)throw Error('四角不全')
  const lengths=corners.map((p,i)=>dist(p,corners[(i+1)%4]))
  const [a,b,c,d]=lengths
  if(Math.min(...lengths)<65||Math.abs(Math.log((a+c)/(b+d)/aspect))>.32||
     Math.max(a/c,c/a,b/d,d/b)>1.45)throw Error('不符合正面薄板比例')
  for(let i=0;i<4;i++){
    const p=corners[i],q=corners[(i+1)%4],r=corners[(i+2)%4]
    if(((q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0]))<.68*lengths[i]*lengths[(i+1)%4])throw Error('四角方向或形状异常')
  }
  return corners
}
// 仅寻找接近底边的大块净空矩形。每行维持连续空白区，遇到横杆、台阶就截断。
function opening(bits,w,h,widthM,heightM){
  const free=new Uint16Array(w)
  let best=null,score=0
  for(let y=0;y<h;y++){
    for(let x=0;x<w;x++)free[x]=bits[y*w+x]?0:free[x]+1
    if(y<h*.85-1)continue
    const stack=[]
    for(let x=0;x<=w;x++){
      let left=x
      const height=x<w?free[x]:0
      while(stack.length&&stack.at(-1)[1]>height){
        const [start,hh]=stack.pop()
        left=start
        const top=y+1-hh,ww=x-start,area=ww*hh
        if(hh<h*.36||ww<w*.12||top<2||start<2||x>w-2||area<=score)continue
        if(ww*widthM/w<.4||hh*heightM/h<1)continue
        // 确认左右有框、顶上有横楣，排除缺边和外部背景。
        let sides=0,head=0
        for(let j=top;j<=y;j++){
          const line=bits.subarray(j*w,(j+1)*w)
          if(line.subarray(0,start).includes(1)&&line.subarray(x).includes(1))sides++
        }
        for(let i=start;i<x;i++)for(let j=0;j<top;j++)if(bits[j*w+i]){head++;break}
        if(sides<.88*hh||head<.85*ww)continue
        best={rectPx:[start,top,x,y+1],xFromLeftM:round(widthM*start/w),
          bottomFromFrameM:round(heightM*(h-1-y)/h),widthM:round(widthM*ww/w),heightM:round(heightM*hh/h)}
        score=area
      }
      if(height&&(!stack.length||stack.at(-1)[1]<height))stack.push([left,height])
    }
  }
  return best
}
function frontal(im,size,cut){
  const [W,H]=size,corners=quad(im,cut,W/H),M=matrix(unit,corners)
  const h=144,w=Math.round(W/H*h)
  const bits=new Uint8Array(w*h)
  const rgba=new Uint8Array((w+4)*(h+4)*4)
  let sideA=0,sideB=0,lintel=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const [u,v]=apply(M,(x+.5)/w,(y+.5)/h)
    if(!sample(im,cut,u,v))continue
    bits[y*w+x]=1
    rgba[((y+2)*(w+4)+x+2)*4+3]=255
    if(x===Math.floor(.03*w))sideA++
    if(x===Math.floor(.97*w))sideB++
    if(y===Math.floor(.04*h))lintel++
  }
  if(sideA<.88*h||sideB<.88*h||lintel<.8*w)throw Error('外框边缘不连续')
  const data=trace({data:rgba,width:w+4,height:h+4},{background:'alpha',simplify:.9,minArea:5})
  const contours=data.contours.map(({kind,points})=>({kind,points:points.map(([x,y])=>[x-2,y-2])}))
  return {corners,grid:[w,h],contours,opening:opening(bits,w,h,W,H)}
}
function profile(im,m,g,shape){
  if(!['模块-门','模块-墙'].includes(m.category)||!g?.size?.every(n=>Number.isFinite(n)&&n>0)||
    g.conflict||g.size[2]>.3||g.size[0]/g.size[1]>2.5||g.size[0]/g.size[1]<.5||
    !/_hblocks_m_(door|wall)\d+_normal_/i.test(m.preview))return null
  if(shape.clipped||shape.mode!=='alpha'||shape.warnings.length)return {issue:'透明背景或边缘不符合要求'}
  try{
    const a=frontal(im,g.size,40),b=frontal(im,g.size,150)
    if(a.corners.some((p,i)=>dist(p,b.corners[i])>6))return {issue:'改变透明度阈值后四角不稳定'}
    if(!!a.opening!==!!b.opening||a.opening&&['widthM','heightM','xFromLeftM','bottomFromFrameM'].some(k=>Math.abs(a.opening[k]-b.opening[k])>.25))
      return {...a,opening:null,issue:'双阈值净空差异较大'}
    return {...a,referenceM:g.size.slice(),kind:'spec-scaled-silhouette',verifiedCollision:false}
  }catch(e){return {issue:e.message}}
}
module.exports={profile,frontal,opening}

