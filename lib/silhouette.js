// Pure RGBA to pixel-edge polygons. No canvas, DOM, filesystem or network required.
;(function (scope) {
  'use strict'
  function check(condition,message) { if (!condition) throw Error(message) }
  const fail = '没有识别到清晰的物体，请保留一圈干净背景，调整容差或手动描边。'
  const complex = '前景过于零碎，请缩小选区、改用纯色背景或手动描边。'
  function perimeter(w,h,visit) {
    for (let x=0;x<w;x++) { visit(x*4);visit(((h-1)*w+x)*4) }
    for (let y=1;y<h-1;y++) { visit(y*w*4);visit((y*w+w-1)*4) }
  }
  function backgroundOf(w,h,data,selected) {
    if (selected==='alpha') return null
    if (selected!=='auto') {
      check(Array.isArray(selected) && selected.length===3 && selected.every(n=>Number.isFinite(n)&&n>=0&&n<=255),
        '背景应选择自动、透明或指定 RGB 颜色。')
      return selected.slice()
    }
    const bins = Array.from({length:3},()=>new Uint32Array(256))
    let opaque=0
    perimeter(w,h,i=>{
      if (data[i+3]<=8) return
      opaque++
      for (let c=0;c<3;c++) bins[c][data[i+c]]++
    })
    if (opaque <= (2*w+2*h-4)*0.4) return null
    return bins.map(hist=>{
      let total=0
      for (let j=0;j<256;j++) if ((total+=hist[j]) >= opaque/2) return j
      return 255
    })
  }
  function twiceArea(points) {
    let prev=points[points.length-1], sum=0
    for (const p of points) { sum+=prev[0]*p[1]-p[0]*prev[1];prev=p }
    return sum
  }

  // Iterative Douglas–Peucker on open arcs. Always retain extrema of each ring.
  function simplify(points,epsilon,area2) {
    const n=points.length
    if (epsilon===0 || n<6 || Math.abs(area2)<=32) return points
    const keep=new Uint8Array(n), extremes=[0,0,0,0]
    for (let i=1;i<n;i++) for (let a=0;a<2;a++) {
      if (points[i][a]<points[extremes[a]][a]) extremes[a]=i
      if (points[i][a]>points[extremes[a+2]][a]) extremes[a+2]=i
    }
    const anchors=[...new Set([0,...extremes,n])].sort((a,b)=>a-b)
    const stack=[]
    for (let i=1;i<anchors.length;i++) {
      keep[anchors[i-1]]=1
      stack.push(anchors[i-1],anchors[i])
    }
    // Cap the work for adversarial, long zigzag lines. Exact rings remain valid.
    let work=0
    while (stack.length) {
      const end=stack.pop(), start=stack.pop()
      if (end-start<2) continue
      if ((work+=end-start)>n*64) return points
      const [ax,ay]=points[start], [bx,by]=points[end%n]
      const dx=bx-ax,dy=by-ay,denom=dx*dx+dy*dy
      let max=epsilon*epsilon, farthest=-1
      for (let j=start+1;j<end;j++) {
        const x=points[j][0]-ax,y=points[j][1]-ay
        const t=denom?Math.min(1,Math.max(0,(x*dx+y*dy)/denom)):0
        const dist2=(x-t*dx)**2+(y-t*dy)**2
        if (dist2>max) { max=dist2;farthest=j }
      }
      if (farthest!==-1) {
        keep[farthest]=1
        stack.push(start,farthest,farthest,end)
      }
    }
    const reduced=points.filter((_,i)=>keep[i])
    return reduced.length>=3 && Math.abs(twiceArea(reduced)-area2)<=Math.abs(area2)*.06 ? reduced : points
  }

  function trace(image,options={}) {
    const {width:w,height:h,data}=image||{}
    const {background='auto',tolerance=24,minArea=Math.max(3,Math.min(32,Math.ceil(w*h/10000))),simplify:epsilon=.72}=options
    check(Number.isSafeInteger(w)&&Number.isSafeInteger(h)&&w>=2&&h>=2&&w*h<=32000000,
      '图像应至少为 2 × 2 像素，超过 3200 万像素请先裁剪。')
    check(data?.length===w*h*4 && (data.BYTES_PER_ELEMENT===1 || (Array.isArray(data)&&data.every(n=>Number.isInteger(n)&&n>=0&&n<=255))),
      '需要完整的 8 位 RGBA 像素。')
    check(Number.isFinite(tolerance)&&tolerance>=0&&tolerance<=255,'容差应在 0 到 255 之间。')
    check(Number.isFinite(minArea)&&minArea>=1&&Number.isFinite(epsilon)&&epsilon>=0,'去噪面积或轮廓简化参数无效。')
    const bg=backgroundOf(w,h,data,background)
    const warnings=[], mask=new Uint8Array(w*h)
    let total=0, translucent=0
    for (let k=0,i=0;k<mask.length;k++,i+=4) {
      const a=data[i+3]
      if (a<=tolerance) continue
      if (bg && Math.abs(data[i]-bg[0])<=tolerance && Math.abs(data[i+1]-bg[1])<=tolerance && Math.abs(data[i+2]-bg[2])<=tolerance) continue
      total++
      if (a<128) translucent++
      mask[k]=1
    }
    check(total>0,fail)
    let contact=0
    perimeter(w,h,i=>{contact+=mask[i/4]})
    const fraction=contact/(2*w+2*h-4)
    if (bg && fraction>.32) throw Error('边缘背景不均匀或选区截断了主体，请多留一圈纯色背景。')
    check(total<w*h*.985,'物体几乎占满选区，无法分离背景。请扩大选区。')
    if (translucent>total*.5) warnings.push('前景大部分半透明，可能包含光效或阴影，请核对外缘。')

    // At each grid vertex, mark the directed boundary edges (east, south,
    // west, north), with foreground on the right. Upper bounds are exclusive.
    const stride=w+1, edge=new Uint8Array(stride*(h+1)), step=[1,stride,-1,-stride]
    let length=0
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i=y*w+x
      if (!mask[i]) continue
      const u=i+y
      if (!y||!mask[i-w]) { edge[u]|=1;length++ }
      if (x===w-1||!mask[i+1]) { edge[u+1]|=2;length++ }
      if (y===h-1||!mask[i+w]) { edge[u+stride+1]|=4;length++ }
      if (!x||!mask[i-1]) { edge[u+stride]|=8;length++ }
    }
    check(length<=700000,complex)
    const rings=[]
    let area=0, discarded=0, vertices=0
    const accept = points => {
      const a2=twiceArea(points)
      if (!a2 || Math.abs(a2)<2*minArea) { discarded++;return }
      area+=a2/2
      const clean=simplify(points,epsilon,a2)
      vertices+=clean.length
      check(rings.length<1024 && vertices<=120000,complex)
      rings.push({a2,points:clean})
    }
    // At a diagonal touch, turn right first to avoid joining two separate
    // objects. Split a pinched contour into loops at a repeated corner.
    for (let start=0;start<edge.length;start++) while (edge[start]) {
      let u=start, dir=31-Math.clz32(edge[start]&-edge[start]), last=-1
      const points=[], visits=new Map()
      do {
        if (dir!==last) {
          const index=visits.get(u)
          if (index!==undefined) {
            const loop=points.splice(index)
            accept(loop)
            for (const [x,y] of loop) visits.delete(y*stride+x)
          }
          visits.set(u,points.length)
          points.push([u%stride,Math.floor(u/stride)])
        }
        edge[u]&=~(1<<dir)
        u+=step[dir]
        last=dir
        if (u===start) break
        const turns=edge[u],right=(dir+1)&3
        check(turns,'轮廓未闭合，请改用手动描边。')
        dir=(turns&(1<<right))?right:(turns&(1<<dir))?dir:(dir+3)&3
      } while (u!==start)
      accept(points)
    }
    check(area>0 && rings.some(r=>r.a2>0),fail)
    if (bg && (area<total*.4 || rings.length>220 || discarded>Math.max(60,total*.12))) throw Error(complex)
    rings.sort((a,b)=>Math.abs(b.a2)-Math.abs(a.a2))
    let x0=w,y0=h,x1=0,y1=0, solids=0, holes=0
    const contours=rings.map(({a2,points})=>{
      const solid=a2>0
      if (solid) for (const [x,y] of points) {
        x0=Math.min(x0,x);x1=Math.max(x1,x)
        y0=Math.min(y0,y);y1=Math.max(y1,y)
      }
      return {kind:solid?'solid':'void',label:solid?'外形 '+(++solids):'留空 '+(++holes),points}
    })
    const clipped=!x0||!y0||x1===w||y1===h
    if (clipped) warnings.push('轮廓碰到选区边缘，物体可能被截断。建议扩大选区。')
    if (solids>8 || holes>20 || area<total*.75) warnings.push('包含许多分离部分或细孔，请核对背景杂物与细节。')
    return {bounds:[x0,y0,x1,y1], contours, warnings, mode:bg?'color':'alpha', background:bg,
      area, clipped, solids, holes, discarded, tolerance, minArea}
  }
  // 平视照片常被地平线分成两种背景。只在每条扫描线两侧都能采到近似背景时，
  // 用边缘中值估计这一行的底色。保留结果为待核项，不能据此自动判定墙体宽度。
  function fromCell(image,options={}){
    let problem
    try{
      const original=trace(image,options)
      if(!original.clipped)return original
      problem=Error('轮廓触边，请手框或调整上下沿。')
    }catch(e){problem=e}
    const {width:w,height:h,data}=image
    if(w<24||h<16||w*h>32000000||data?.length!==4*w*h)throw problem
    const tol=options.tolerance??24, count=Math.max(2,Math.min(8,Math.floor(w*.045)))
    const mask=new Uint8ClampedArray(w*h*4)
    for(let y=0;y<h;y++){
      const start=y*w,lo=[],hi=[]
      for(let c=0;c<3;c++){
        const l=[],r=[]
        for(let j=0;j<count;j++){
          l.push(data[4*(start+j)+c]);r.push(data[4*(start+w-j-1)+c])
        }
        lo[c]=l.sort((a,b)=>a-b)[Math.floor(count/2)]
        hi[c]=r.sort((a,b)=>a-b)[Math.floor(count/2)]
        if(Math.abs(lo[c]-hi[c])>tol*1.5)throw problem
      }
      for(let x=0;x<w;x++){
        const i=4*(start+x)
        if(data[i+3]<250)throw problem
        for(let c=0;c<3;c++)if(Math.abs(data[i+c]-(lo[c]+(hi[c]-lo[c])*x/(w-1)))>tol){
          mask[i+3]=255;break
        }
      }
    }
    const result=trace({width:w,height:h,data:mask},{...options,background:'alpha'})
    if(result.clipped||result.solids>6||result.area<.015*w*h)throw problem
    result.warnings.unshift('按两侧背景分离，需核对。')
    return result
  }
  const api={trace,fromCell}
  if (typeof module==='object' && module.exports) module.exports=api
  else scope.JXSilhouette=api
})(globalThis)
