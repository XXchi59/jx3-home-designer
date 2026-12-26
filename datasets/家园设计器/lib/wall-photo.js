// 同一竖直平面上的四个已知控制点。输入、输出坐标均以像素左上角为原点。
// 校正只适用标尺所在平面，不能用于推导前后方向的厚度。
'use strict'
const assert=require('node:assert/strict')
function matrix(from,to) {
  const a=[]
  for(let i=0;i<4;i++){
    const [x,y]=from[i],[u,v]=to[i]
    a.push([x,y,1,0,0,0,-x*u,-y*u,u],[0,0,0,x,y,1,-x*v,-y*v,v])
  }
  for(let k=0;k<8;k++){
    let p=k
    for(let j=k+1;j<8;j++)if(Math.abs(a[j][k])>Math.abs(a[p][k]))p=j
    const v=a[p][k]
    assert(Math.abs(v)>1e-8,'标尺控制点不足以校正透视')
    const prev=a[k];a[k]=a[p].map(x=>x/v);if(p!==k)a[p]=prev
    for(let j=0;j<8;j++)if(j!==k){
      const s=a[j][k]
      for(let t=k;t<=8;t++)a[j][t]-=s*a[k][t]
    }
  }
  return [...a.map(r=>r[8]),1]
}
function apply(m,x,y){
  const w=m[6]*x+m[7]*y+m[8]
  return [(m[0]*x+m[1]*y+m[2])/w,(m[3]*x+m[4]*y+m[5])/w]
}
function warp(image,width,height,m){
  const data=Buffer.alloc(width*height*4)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const [u,v]=apply(m,x+.5,y+.5)
    const i=Math.floor(u-.5),j=Math.floor(v-.5),dx=u-i-.5,dy=v-j-.5
    assert(i>=0&&j>=0&&i+1<image.width&&j+1<image.height,'校正区域超出原图')
    const p=(j*image.width+i)*4,q=p+image.width*4,o=(y*width+x)*4,d=image.data
    for(let c=0;c<3;c++)data[o+c]=Math.round((1-dy)*((1-dx)*d[p+c]+dx*d[p+4+c])+dy*((1-dx)*d[q+c]+dx*d[q+4+c]))
    data[o+3]=255
  }
  return {data,width,height}
}
function median(v){
  const s=v.slice().sort((x,y)=>x-y),k=Math.floor(s.length/2)
  return k*2===s.length?(s[k-1]+s[k])/2:s[k]
}
// 在各格独立寻找足够长的明暗边界，不预设墙宽或高度。先沿中心带寻找上下沿，
// 再在去掉两端的多条扫描线上取横向明暗跃变。用中位数降低花纹和邻排干扰。
function measure(image,cell,{topRange,clearRight}={}){
  const [cx,cy]=cell.origin
  const value=(x,y)=>image.data[(y*image.width+x)*4+1]
  function peak(min,max,score){
    const scores=[]
    for(let i=Math.ceil(min);i<=Math.floor(max);i++)scores.push({i,s:score(i)})
    const best=scores.reduce((a,b)=>a.s>b.s?a:b)
    const near=scores.filter(a=>Math.abs(a.i-best.i)<=2&&a.s>0)
    const sum=near.reduce((s,v)=>s+v.s,0)
    assert(sum>0,'缺少边界对比度 '+cell.code)
    return {at:Number((near.reduce((s,v)=>s+v.s*v.i,0)/sum).toFixed(2)),contrast:best.s}
  }
  const diff=(y,dir)=>median(Array.from({length:33},(_,i)=>{
    const x=Math.round(cx)-16+i
    return dir*(value(x,y-2)-value(x,y+1))
  }))
  const top=peak(...(topRange||[4,cy-24]),y=>diff(y,1)),bottom=peak(cy-24,image.height-4,y=>diff(y,-1))
  const range=Array.from({length:Math.floor(bottom.at-top.at)-12},(_,i)=>Math.floor(top.at)+6+i)
  assert(range.length>8,'上下沿间距过小')
  const strip=clearRight?range.filter(y=>y<top.at+clearRight):range
  const side=(x,dir)=>median(range.map(y=>dir*(value(x-2,y)-value(x+1,y))))
  const left=peak(cell.left+3,cx-3,x=>side(x,1))
  const right=peak(cx+3,cell.right-3,x=>median(strip.map(y=>value(x+1,y)-value(x-2,y))))
  const sides=[left,top,right,bottom]
  return {bounds:sides.map(v=>v.at),contrast:sides.map(v=>v.contrast)}
}
module.exports={matrix,apply,warp,measure,median}
