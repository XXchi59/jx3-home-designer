/* 预览几何与原始资料隔离。只有视图使用的临时锚点假设不能写进几何库或相交检查。 */
;(function(scope){
  'use strict'
  const browser=typeof module!=='object'||!module.exports
  const G=browser?scope.JXGeometry:require('./geometry.js')
  function resolveAll(geometry,measurements){
    const groups=new Map(),out={...geometry}
    for(const m of measurements){
      if(!groups.has(m.model))groups.set(m.model,[])
      groups.get(m.model).push(m)
    }
    for(const [id,list] of groups){
      const base=geometry[id]||{model:id,size:[null,null,null],offset:[null,null,null],level:'unknown',source:'无图鉴尺寸',conflict:false}
      out[id]=G.resolve(base,list)
    }
    return out
  }
  function proxy(row,g){
    const marker={shape:'point',size:null,offset:[0,0,0],fallback:false}
    if(!['furniture','structure'].includes(row.kind)||!g||g.skipModel||(!g.modelData?.mesh&&/特效|光源/.test(row.group)))return marker
    if(g.modelData&&row.scale.every(n=>Number.isFinite(n)&&n>0)){
      const size=g.size.map((v,i)=>v*row.scale[i]),offset=g.localCenter.map((v,i)=>v*row.scale[i])
      if([...size,...offset].some(v=>!Number.isFinite(v)||Math.abs(v)>100000))return marker
      return {shape:g.modelData.mesh?'mesh':'envelope',size,offset,fallback:false,provisional:true}
    }
    const plane=row.category==='base'&&g.size[0]>0&&g.size[2]>0
    if((!plane&&!g.size.every(v=>Number.isFinite(v)&&v>0))||!row.scale.every(x=>Number.isFinite(x)&&x>0))return marker
    const size=g.size.map((v,i)=>v==null?0:v*row.scale[i])
    if(size.some(n=>!Number.isFinite(n)||n>100000))return marker
    const offset=g.offset.map((x,i)=>Number.isFinite(x)?x*row.scale[i]:(i===1?size[1]/2:0))
    const name=row.name,group=row.group
    let shape='box'
    if(plane)shape='plane'
    else if(row.kind==='structure')shape='cell'
    else if(/-厢房|-正房|-主屋|-民居/.test(group))shape='house'
    else if(/-亭台|-连廊/.test(group))shape='pavilion'
    else if(/树木|许愿树/.test(group))shape=/枯|槁/.test(name)?'branch':'tree'
    else if(/假山|岩层/.test(group)&&!/方体/.test(name))shape='rock'
    else if(/灯笼|灯具|庭灯/.test(group))shape='lamp'
    else if(/木桶|陶罐|土坛|香炉|枯井|水缸/.test(name))shape='pot'
    else if(/帘幔/.test(group))shape='cloth'
    else if(/地毯/.test(group))shape='carpet'
    else if(/草堆|土堆/.test(name))shape='mound'
    else if(/落叶|花草刷|地幔/.test(name+group)||group==='建筑-路')shape='patch'
    else if(/花卉|灌木/.test(group))shape='bush'
    else if(/篱笆|栅栏/.test(name))shape='fence'
    else if(/门洞|门框|拱门|月门|^门\d|^门·|石坊$|木坊$/.test(name)||group==='模块-门')shape='gate'
    else if(/柱子|圆柱/.test(name)||/柱子/.test(group))shape='post'
    else if(/桌子|桌案/.test(group))shape='table'
    else if(/屋顶/.test(group))shape='roof'
    return {size,offset,shape,fallback:g.offset.some(x=>!Number.isFinite(x))}
  }
  // 截图右向为视角第一轴，向上为 +Y，俯视向下为 +Z。仅在有锚点时投影至穿过该点的平面。
  function traces(row,records,rule){
    const paths=[]
    let omitted=0
    for(const r of records){
      if(row.model!==r.model)continue
      let contours=r.contours||[]
      if(!contours.length&&r.calibration?.method==='box'&&r.axis==='X'){
        // 宽高共用一个外框，只投影一次，不给未测的轴添加厚度。
        const [a,b,c,d]=r.calibration.bounds
        contours=[{kind:'box',points:[[a,b],[c,b],[c,d],[a,d]]}]
      }
      if(!contours.length)continue
      if(!r.projection||!r.origin||rule?.mode==='xyz'||!row.scale.every(x=>x===row.scale[0]&&Number.isFinite(x)&&x>0)){omitted+=contours.length;continue}
      const ratio=r.referenceM/r.referencePx/r.scale
      const [i,j]=[...r.projection].map(a=>'XYZ'.indexOf(a))
      for(const c of contours){
        const points=c.points.map(([u,v])=>{
          const p=[0,0,0]
          p[i]=(u-r.origin[0])*ratio*row.scale[i]
          p[j]=(v-r.origin[1])*ratio*row.scale[j]*(j===1?-1:1)
          return p
        })
        if(points.some(p=>p.some(x=>!Number.isFinite(x)||Math.abs(x)>100000))){omitted++;continue}
        paths.push({kind:c.kind,projection:r.projection,points})
      }
    }
    return {paths,omitted}
  }
  const api={resolveAll,proxy,traces}
  if(browser)scope.JXPreview=api
  else module.exports=api
})(globalThis)
