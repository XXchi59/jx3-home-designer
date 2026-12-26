// 第四轮校准排。所有图像坐标均为原图像素，标尺是左右柱底中心。
// const plan=JXRowPhoto.project(row,targets,[80,520],[1720,520],image,'XY')
// const pair=JXRowPhoto.records(plan,plan.cells[0],[155,420,220,515],[])
// JXMeasure.merge(pair)
;(function (scope) {
  'use strict'
  function check(ok,message) { if (!ok) throw Error(message) }
  const positive=n=>Number.isFinite(n) && n>0
  const close=(x,y)=>Math.abs(x-y)<1e-6
  const vector=(v,n)=>Array.isArray(v) && v.length===n && Array.from(v).every(Number.isFinite)
  const inside=(p,image)=>vector(p,2) && p[0]>=0 && p[0]<=image.width && p[1]>=0 && p[1]<=image.height
  const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1])

  function project(row,targets,p1,p2,image,projection) {
    check(projection==='XY' || projection==='XZ','请选择正视 XY 或俯视 XZ。')
    check(typeof image?.name==='string' && Number.isSafeInteger(image.width) && image.width>0 &&
      Number.isSafeInteger(image.height) && image.height>0,'截图名称或原图宽高无效。')
    check(inside(p1,image) && inside(p2,image),'两端柱底中心应位于原图内。')
    const dx=p2[0]-p1[0],dy=p2[1]-p1[1]
    check(dx>0,'请按从左至右的顺序点选两端柱底中心，不能重合。')
    const angleDeg=Math.atan2(dy,dx)*180/Math.PI
    check(Math.abs(angleDeg)<=2,'两柱连线倾斜 '+Math.abs(angleDeg).toFixed(2)+'°，超过 2°。请摆正镜头后重拍。')
    const {row:id,z,count,pitch,pillarX,spanM}=row||{}
    check(typeof id==='string' && /^[A-Z]$/.test(id) && Number.isFinite(z) &&
      Number.isSafeInteger(count) && count>0 && positive(pitch) && positive(spanM) &&
      vector(pillarX,2) && pillarX[1]>pillarX[0] && close(pillarX[1]-pillarX[0],spanM),
      '校准排编号、间距或两端柱底跨度无效。')
    check(Array.isArray(targets) && targets.length===count,'请选择本排全部目标，不含两端标尺。')
    const pxPerM=Math.hypot(dx,dy)/spanM
    check(positive(pxPerM) && positive(1/pxPerM),'标尺比例超出可用范围。')
    // X 沿两端连线，正视 +Y 沿连线法向向上。俯视目标与柱底同 Z，忽略高度。
    const cells=Array.from(targets,t=>{
      check(t?.row===id && !t.rulerType && vector(t.pos,3) && close(t.pos[2],z),
        '混入标尺、其他排或不同 Z 的目标。')
      check(Number.isInteger(t.model) && t.model>0 && t.model<=0xffffffff && typeof t.name==='string' &&
        vector(t.scale,3) && t.scale.every(positive),'目标型号、名称或倍率无效。')
      const [x,y]=t.pos
      check(x>pillarX[0] && x<pillarX[1],'目标应在两端标尺之间。')
      const u=(x-pillarX[0])/spanM, h=projection==='XY'?y/spanM:0
      const origin=[p1[0]+u*dx+h*dy,p1[1]+u*dy-h*dx]
      check(inside(origin,image),t.code+' 的摆放锚点在原图外，请重新取景。')
      return {code:t.code,target:{...t,pos:t.pos.slice(),scale:t.scale.slice()},origin}
    }).sort((a,b)=>a.target.pos[0]-b.target.pos[0])
    // 每端三根 25 厘米宽、4 米高的柱子。外侧单元至少让出整组柱的投影。
    const edge=.375*dx/spanM, top=4*dy/spanM
    const leftLimit=Math.ceil(p1[0]+edge+(projection==='XY'?Math.max(0,top):.125*Math.abs(dy)/spanM))
    const rightLimit=Math.floor(p2[0]-edge+(projection==='XY'?Math.min(0,top):-.125*Math.abs(dy)/spanM))
    const mid=(a,b)=>Math.round((a+b)/2)
    let left=Math.max(leftLimit,mid(p1[0],cells[0].origin[0]))
    cells.forEach((cell,i)=>{
      const prev=cells[i-1],next=cells[i+1],x=cell.origin[0]
      check(cell.code===id+String(i+1).padStart(2,'0') &&
        (!prev || close(cell.target.pos[0]-prev.target.pos[0],pitch)),
        '目标编号或间距与本排点位不符，请使用原始点位表。')
      const right=next?mid(x,next.origin[0]):Math.min(rightLimit,mid(x,p2[0]))
      check(left<x && x<right && right-left>=3,'目标与标尺过近或截图过小，无法分隔各件，请重新取景。')
      cell.left=left
      cell.right=right
      left=right
    })
    const warnings=[
      '原图 1 像素约 '+Number((1/pxPerM).toPrecision(3))+' 米。请核对编号、锚点与轮廓，避免串排、遮挡和阴影。',
      '仅按正交投影估测外形，两点无法校正透视或判断镜头俯仰。'+
        (projection==='XY'?'请正对本排平拍，画面上方为 +Y。':'请垂直俯拍，画面下方为 +Z。')
    ]
    if (dy) warnings.push('标尺倾斜 '+Math.abs(angleDeg).toFixed(2)+'°，外框按原图横纵轴量取，倾斜可能放大宽度或高度。')
    return {row:id,image:{name:image.name,width:image.width,height:image.height},projection,angleDeg,
      pxPerM,referenceM:spanM,reference:[p1.slice(),p2.slice()],cells,warnings}
  }

  function polygons(contours,bounds) {
    check(Array.isArray(contours),'轮廓应为原图多边形列表。')
    if (!contours.length) return []
    const [x0,y0,x1,y1]=bounds, box=[Infinity,Infinity,-Infinity,-Infinity]
    const rings=Array.from(contours,(c,i)=>{
      const {kind,label='',points}=Array.isArray(c)?{kind:'solid',points:c}:c||{}
      check((kind==='solid' || kind==='void') && typeof label==='string' && label.length<=60 &&
        Array.isArray(points),'轮廓类型、名称或顶点无效。')
      const pts=Array.from(points,p=>{
        check(vector(p,2) && p[0]>=x0 && p[0]<=x1 && p[1]>=y0 && p[1]<=y1,
          '轮廓超出外框，请确认已换算到原图坐标。')
        return p.slice()
      })
      if (pts.length>1 && distance(pts[0],pts.at(-1))<.01) pts.pop()
      check(pts.length>=3,'轮廓至少需要三个不同的顶点。')
      let prev=pts.at(-1),area=0
      for (const p of pts) {
        check(distance(p,prev)>=.01,'轮廓相邻顶点不能重合。')
        area+=prev[0]*p[1]-prev[1]*p[0]
        if (kind==='solid') {
          box[0]=Math.min(box[0],p[0]);box[1]=Math.min(box[1],p[1])
          box[2]=Math.max(box[2],p[0]);box[3]=Math.max(box[3],p[1])
        }
        prev=p
      }
      check(Math.abs(area)>=1e-6,'轮廓面积无效。')
      return {kind,label:label.trim() || (kind==='solid'?'外形 ':'留空 ')+(i+1),points:pts}
    })
    check(bounds.every((v,i)=>close(v,box[i])),'外框应与实物轮廓的最外沿一致。')
    return rings
  }

  function records(plan,cell,bounds,contours=[],measuredAt=new Date().toISOString()) {
    check(Array.isArray(plan?.cells) && plan.cells.includes(cell) && cell?.target?.row===plan.row &&
      cell.code===cell.target.code,'单元与当前截图校准排不符，请重新选择。')
    check(typeof measuredAt==='string' && Number.isFinite(Date.parse(measuredAt)),'测量时间无效。')
    check(vector(bounds,4) && bounds[2]>bounds[0] && bounds[3]>bounds[1],'请按左上至右下提供有效的原图外框。')
    const [x0,y0,x1,y1]=bounds, {image,projection,reference,referenceM}=plan
    check(x0>0 && y0>0 && x1<image.width && y1<image.height,'外框碰到原图边缘，物体可能被截断，请重新取景。')
    check(x0>cell.left && x1<cell.right,'外框碰到或越过本格边界，可能截断物体或混入相邻家具。')
    const rings=polygons(contours,bounds), {model,name,scale}=cell.target
    const x=(x0+x1)/2, y=(y0+y1)/2
    const segments=[[[x0,y],[x1,y]],projection==='XY'?[[x,y1],[x,y0]]:[[x,y0],[x,y1]]]
    return segments.map((segment,i)=>{
      const axis=projection[i], factor=scale['XYZ'.indexOf(axis)]
      const length=distance(...segment)/distance(...reference)*referenceM
      check(positive(factor) && positive(length/factor),'倍率或测量结果超出可用范围。')
      return {model,name,measuredAt,image:{...image},axis,scale:factor,referenceM,projection,
        points:[...reference.map(p=>p.slice()),...segment],origin:cell.origin.slice(),contours:i?[]:rings,
        calibration:{row:plan.row,code:cell.code,method:rings.length?'silhouette':'box',bounds:bounds.slice()}}
    })
  }

  const api={project,records}
  if (typeof module==='object' && module.exports) module.exports=api
  else scope.JXRowPhoto=api
})(globalThis)
