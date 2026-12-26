import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {geometry as loadModel} from './mesh-store.mjs'
import {placeCells,sectionView} from './basement-view.mjs'

// 图元均为本工具绘制的示意形体。归一化轮廓位于局部参考框中，不作为引擎网格或碰撞体。
function components(shape,add){
  const wood=0x956b4b,leaf=0x618875,stone=0x87958e,slate=0x587481
  const box=(color,x,y,z,w,h,d,angle=0)=>add('box',color,x,y,z,w,h,d,angle)
  const cylinder=(color,x,y,z,w,h,d,angle=0)=>add('column',color,x,y,z,w,h,d,angle)
  const ball=(color,x,y,z,w,h,d)=>add('pebble',color,x,y,z,w,h,d)
  switch(shape){
    case 'house':
    case 'pavilion':
      if(shape==='house')box(0xc7ab81,0,-.16,0,.85,.68,.81)
      for(const x of [-.41,.41])for(const z of [-.41,.41])box(0x815943,x,-.16,z,.05,.68,.05)
      box(0x4d5a56,0,.19,0,1,.06,1)
      add('roof',0x596b6c,0,.36,0,1,.28,1)
      box(0x3d5153,0,.48,0,.35,.04,.058)
      break
    case 'pot':cylinder(0xb57953,0,0,0,1,.95,1);break
    case 'mound':ball(0xb59970,0,0,0,1,1,1);break
    case 'carpet':
    case 'cloth':box(0xae4636,0,0,0,1,1,1);break
    case 'branch':
      cylinder(0x725849,0,-.16,0,.092,.68,.09,.06)
      cylinder(wood,.16,.14,.03,.059,.68,.056,-.53)
      cylinder(wood,-.18,.05,-.01,.055,.55,.055,.84)
      cylinder(wood,-.33,.25,0,.036,.36,.031,-.14)
      cylinder(wood,.36,.27,0,.035,.25,.03,-1.13)
      add('twig',wood,0,.08,.18,.05,.47,.046)
      break
    case 'tree':
      cylinder(wood,0,-.23,0,.095,.54,.1)
      ball(0x4e7c6a,-.16,.04,.1,.68,.51,.72)
      ball(leaf,.19,.1,-.09,.62,.55,.78)
      ball(0x789576,-.05,.27,0,.74,.46,.68)
      break
    case 'rock':ball(stone,0,0,0,1,1,1);break
    case 'bush':ball(leaf,0,0,0,1,1,1);break
    case 'patch':cylinder(0xb9a773,0,0,0,1,1,1);break
    case 'fence':
      for(const x of [-.45,-.15,.15,.45])box(wood,x,0,0,.055,1,.62)
      for(const y of [-.17,.23])box(0xb78b5e,0,y,.23,1,.13,.54)
      break
    case 'post':cylinder(wood,0,0,0,1,1,1);break
    case 'table':
      box(wood,0,.42,0,1,.16,1)
      for(const x of [-.4,.4])for(const z of [-.4,.4])box(wood,x,-.08,z,.09,.84,.1)
      break
    case 'gate':
      for(const x of [-.423,.423])box(0x9e7155,x,-.08,0,.154,.84,.76)
      box(slate,0,.42,0,1,.16,1)
      break
    case 'roof':add('roof',slate,0,0,0,1,1,1);break
    case 'lamp':
      cylinder(wood,0,0,0,.17,1,.17)
      ball(0xd67940,0,.12,0,1,.62,1)
      break
    case 'cell':add('cell',slate,0,0,0,1,1,1);break
    case 'plane':add('plane',0x588895,0,0,0,1,1,1);break
    default:box(0x809fa5,0,0,0,1,1,1)
  }
}
const rank={mesh:0x168d74,envelope:0x3f759a,measured:0x168d74,spec:0x3f759a,estimate:0xb98848,approx:0xc7a768,partial:0xa5a8aa,unknown:0x88989f}
const tint=r=>/树木|花草|植物|花卉|灌木/.test(r.group)?0x54836a:/灯|烛|火/.test(r.name)?0xc38b49:
  /岩层|桥|地板|地面|石/.test(r.name+r.group)?0x85978e:/门|楼|亭|柱|木|桌|椅|柜/.test(r.name+r.group)?0x9e7352:
  /墙|建筑|屋顶/.test(r.group)?0x68818c:0x589688
const ink={solid:0x087f61,void:0x226ddb,join:0xd37708,box:0x7d43ae}
const v3=(a)=>new T.Vector3(...a)
const rowOf=item=>item.before||item.after
const zAxis=new T.Vector3(0,0,1)
const $=id=>document.getElementById(id)
function dispose(group){
  for(const obj of group.children){
    if(obj.isInstancedMesh){obj.dispose();if(obj.userData.detail)obj.geometry.dispose()}
    else obj.geometry?.dispose()
    obj.material?.dispose()
  }
  group.clear()
}
function makeView3D(canvas,onPick,unavailable){
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:false})
  if(!gl)throw Error('此浏览器未启用 WebGL 2')
  const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1))
  renderer.setClearColor(0x000000,0)
  const camera=new T.PerspectiveCamera(37,1,.01,3000)
  const world=new T.Scene(),models=new T.Group(),floor=new T.Group(),overlay=new T.Group()
  const sun=new T.DirectionalLight(0xfff2d6,2.35)
  sun.position.set(4,10,4)
  world.add(models,floor,overlay,sun,new T.HemisphereLight(0xebf5fa,0xc3cbb6,1.8))
  const controls=new OrbitControls(camera,canvas)
  controls.minDistance=.08;controls.maxDistance=250000
  controls.maxPolarAngle=Math.PI-.02
  controls.zoomToCursor=true
  controls.screenSpacePanning=true
  const stock={
    box:new T.BoxGeometry(),column:new T.CylinderGeometry(.5,.5,1,10),
    twig:new T.CylinderGeometry(.23,.5,1,6).rotateX(.9),
    pebble:new T.DodecahedronGeometry(.5,0),
    roof:new T.CylinderGeometry(.16,.707,1,4).rotateY(Math.PI/4),
    cell:new T.BoxGeometry(),plane:new T.PlaneGeometry().rotateX(-Math.PI/2)
  }
  const ray=new T.Raycaster(),v=new T.Vector3(),dir=new T.Vector3(.77,.86,1).normalize()
  let width=0,height=0,frame=0,selection=null,rows=new Map(),points=[],hitPoints=[],drag=null,extent=10,step=1,gridCenter=''
  const center=new T.Vector3()
  let revision=0,batches=new Map(),loaded=0,forms=0,failed=0,requested=0
  const zero=new T.Matrix4().makeScale(0,0,0)
  function counts(){
    const label=$('mapcount3')
    label.textContent=forms.toLocaleString('zh-CN')+' 个形体 · '+points.length.toLocaleString('zh-CN')+' 个锚点'
    const stamp=$('meshStatus')
    stamp.textContent=failed?'网格包未读到，已用外框代替':requested?'网格 '+loaded+' / '+requested:forms?'外框预排':''
    if(loaded&&loaded===requested&&loaded<forms)stamp.textContent=loaded+' 件网格 · 其余为示意'
  }
  async function upgrade(batch){
    if(!batch||batch.started)return
    batch.started=true
    const version=revision,parts=batch.instances
    requested+=parts.length;counts()
    try{
      const source=await loadModel(batch.model)
      if(version!==revision)return
      const mat=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.86,flatShading:true})
      const mesh=new T.InstancedMesh(source,mat,parts.length)
      mesh.userData={detail:true,entries:parts.map(p=>p.entry)}
      parts.forEach((p,i)=>{
        mesh.setMatrixAt(i,p.matrix);mesh.setColorAt(i,new T.Color(p.color))
        p.placeholder.setMatrixAt(p.index,zero)
        p.placeholder.instanceMatrix.needsUpdate=true
      })
      models.add(mesh);loaded+=parts.length
    }catch(e){if(version===revision)failed+=parts.length}
    if(version===revision){counts();request()}
  }
  function resize(){
    width=canvas.clientWidth;height=canvas.clientHeight
    if(!width||!height)return
    camera.aspect=width/height;camera.updateProjectionMatrix()
    renderer.setSize(width,height,false);request()
  }
  function request(){if(!frame&&!canvas.hidden)frame=requestAnimationFrame(draw)}
  new ResizeObserver(resize).observe(canvas)
  controls.addEventListener('change',request)
  canvas.addEventListener('webglcontextlost',()=>unavailable('3D 显示中断，已切换俯视。请另存修改后刷新页面再试。'))
  function grid(distance){
    const pitch=distance*Math.tan(camera.fov*Math.PI/360)*2*43/height
    const order=Math.pow(10,Math.floor(Math.log10(Math.max(.01,pitch))))
    step=order*[1,2,5,10].find(x=>x*order>=pitch-1e-8)
    const x=Math.round(controls.target.x/step),z=Math.round(controls.target.z/step)
    const id=[x,z,step].join()
    if(id===gridCenter)return
    gridCenter=id;dispose(floor)
    const n=36,lines=[],colors=[]
    const c=new T.Color()
    function segment(a,b,color){
      c.setHex(color);lines.push(...a,...b);colors.push(c.r,c.g,c.b,c.r,c.g,c.b)
    }
    for(let i=-n;i<=n;i++){
      segment([(x+i)*step,0,(z-n)*step],[(x+i)*step,0,(z+n)*step],x+i===0?0x5a8bb3:(x+i)%5===0?0x9fb5a9:0xc5d2c8)
      segment([(x-n)*step,0,(z+i)*step],[(x+n)*step,0,(z+i)*step],z+i===0?0xb67553:(z+i)%5===0?0x9fb5a9:0xc5d2c8)
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(lines,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    floor.add(new T.LineSegments(g,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.53,depthWrite:false})))
    $('axes').textContent='Y ↑  ·  网格 '+Number(step.toPrecision(4))+' m'
  }
  function draw(){
    frame=0
    if(canvas.hidden||!width||!height)return
    const d=controls.getDistance()
    camera.near=Math.max(.002,d*.00035);camera.far=Math.max(500,d*20,extent*5)
    camera.updateProjectionMatrix()
    grid(d)
    renderer.render(world,camera)
    const selected=rows.get(selection)
    if(selected){
      v.copy(selected.anchor).project(camera)
      const ring=$('ring')
      ring.hidden=!(v.z>=-1&&v.z<=1)
      ring.style.transform='translate('+((v.x+1)*width/2)+'px,'+((1-v.y)*height/2)+'px)'
    }
    hitPoints=[]
    for(const entry of points){
      v.copy(entry.anchor).project(camera)
      if(v.z>=-1&&v.z<=1&&Math.abs(v.x)<=1&&Math.abs(v.y)<=1)hitPoints.push([(v.x+1)*width/2,(1-v.y)*height/2,entry,v.z])
    }
    const inv=camera.quaternion.clone().invert()
    for(const [index,axis] of [...$('compass').children].entries()){
      v.set(0,0,0).setComponent(index,1).applyQuaternion(inv)
      axis.style.transform='rotate('+Math.atan2(-v.y,v.x)+'rad)'
      axis.style.width=Math.hypot(v.x,v.y)*24+'px'
      axis.firstChild.style.transform='rotate('+(-Math.atan2(-v.y,v.x))+'rad)'
    }
  }
  function frameAt(target,radius,reset){
    if(!width||!height)resize()
    const distance=Math.max(.46,1.12*radius/Math.sin(Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(camera.aspect,1))))
    const orientation=reset?dir:camera.position.clone().sub(controls.target).normalize()
    controls.target.copy(target)
    camera.position.copy(orientation).multiplyScalar(distance).add(target)
    controls.update();request()
  }
  // 据相机轴投影各参考球。纵深导致近端放大，按四个视锥侧面分别求距。
  function fit(){
    if(!width||!height)resize()
    if(!rows.size||!height||!width)return frameAt(center,extent,true)
    const right=new T.Vector3().crossVectors(camera.up,dir).normalize()
    const up=new T.Vector3().crossVectors(dir,right)
    const ty=Math.tan(camera.fov*Math.PI/360)*.82,tx=ty*camera.aspect,markers=$('markers').checked
    let l=-Infinity,r=-Infinity,t=-Infinity,b=-Infinity
    function include(point,radius){
      v.copy(point).sub(center)
      const x=v.dot(right),y=v.dot(up),z=v.dot(dir)
      const sx=z*tx+radius*Math.hypot(1,tx),sy=z*ty+radius*Math.hypot(1,ty)
      r=Math.max(r,x+sx);l=Math.max(l,-x+sx);t=Math.max(t,y+sy);b=Math.max(b,-y+sy)
    }
    for(const entry of rows.values()){
      if(!markers&&entry.proxy.shape==='point')continue
      include(entry.anchor,0);include(entry.center,entry.radius)
    }
    if(!Number.isFinite(l))return frameAt(center,extent,true)
    const distance=Math.max(2.6,(r+l)/(2*tx),(t+b)/(2*ty))
    controls.target.copy(center).addScaledVector(right,(r-l)/2).addScaledVector(up,(t-b)/2)
    camera.position.copy(dir).multiplyScalar(distance).add(controls.target)
    controls.update();request()
  }
  function zoom(f){
    camera.position.sub(controls.target).multiplyScalar(1/f).add(controls.target)
    controls.update();request()
  }
  function focus(){
    const r=rows.get(selection)
    if(r)frameAt(r.center,Math.max(.5,r.radius*1.25),false)
  }
  function ensureVisible(){
    const r=rows.get(selection)
    if(!r||!width||!height)return
    camera.updateMatrixWorld()
    function outside(){
      v.project(camera)
      return v.z< -1||v.z>1||Math.abs(v.x)>.9||Math.abs(v.y)>.82
    }
    v.copy(r.anchor)
    let clipped=outside()
    const s=r.proxy.size
    for(let i=0;s&&i<8&&!clipped;i++){
      v.set((i&1?.5:-.5)*s[0],(i&2?.5:-.5)*s[1],(i&4?.5:-.5)*s[2]).applyQuaternion(r.q).add(r.center)
      clipped=outside()
    }
    if(!clipped)return
    const angle=Math.atan(Math.tan(camera.fov*Math.PI/360)*Math.min(camera.aspect,1))
    const radius=Math.max(r.radius,r.anchor.distanceTo(r.center))
    frameAt(r.center,Math.max(radius*1.25,controls.getDistance()*Math.sin(angle)/1.12),false)
  }
  function update(items,lib,geometry,records,retain=false){
    resize()
    dispose(models);dispose(overlay);rows.clear();points=[];hitPoints=[]
    selection=null;$('ring').hidden=true;$('hover').hidden=true
    const grouped=new Map(),bounds=new T.Box3(),positions=[],colors=[],basements=[]
    revision++;batches=new Map();loaded=forms=failed=requested=0
    const quality=$('quality').checked,markers=$('markers').checked,full=$('fullMeshes').checked
    $('fullMeshesLabel').hidden=$('dimensions').value!=='model'
    for(const item of items){
      const row=rowOf(item),g=geometry[row.model]
      const cell=row.type===9&&lib.basement?.[row.model]&&row.connections<=127&&$('dimensions').value==='model'?lib.basement[row.model]:null
      const proxy=cell?{shape:'basement',offset:[0,-cell.size/2,0],size:Array(3).fill(cell.size)}:JXPreview.proxy(row,g)
      const {size,offset}=proxy,anchor=v3(row.pos),q=new T.Quaternion(...row.quat).normalize()
      let shape=proxy.shape
      if(shape==='envelope'){
        if(/树木|许愿树/.test(row.group))shape=/枯|槁/.test(row.name)?'branch':'tree'
        else if(/落叶|地幔|地墁|花草刷/.test(row.name+row.group))shape='patch'
        else if(/灌木|花卉/.test(row.group))shape='bush'
      }
      const mid=v3(offset).applyQuaternion(q).add(anchor)
      const radius=size?Math.hypot(...size)*.5:0
      const entry={item,anchor,center:mid,radius,q,proxy,g,records,rule:lib.models[row.model]?.[8]}
      rows.set(item,entry)
      if(shape==='point'&&!markers)continue
      bounds.expandByPoint(anchor)
      bounds.expandByPoint(mid.clone().addScalar(radius))
      bounds.expandByPoint(mid.clone().subScalar(radius))
      const edited=item.flags.some(k=>k!=='renumbered')
      if(shape==='point'){
        points.push(entry);positions.push(...row.pos)
        const color=new T.Color(edited?0xd5512f:g?.conflict?0xb55283:0x617886)
        colors.push(color.r,color.g,color.b)
        continue
      }
      forms++
      if(cell){
        const [x,y,z]=row.pos
        basements.push({x,y,z,id:row.model,turn:JXBasement.angle(row.quat),mask:row.connections,entry3:entry,tint:edited?0xd05130:undefined})
        continue
      }
      if(shape==='mesh'||shape==='envelope'){
        const type='bounds'
        if(!grouped.has(type))grouped.set(type,[])
        const part={entry,color:edited?0xd05130:quality?rank[g.level]:full?0x899596:tint(row),
          matrix:new T.Matrix4().compose(mid,q,v3(size.map(n=>n||.00001)))}
        grouped.get(type).push(part)
        if(shape==='mesh'){
          if(!batches.has(row.model))batches.set(row.model,{model:g.modelData,instances:[]})
          batches.get(row.model).instances.push(part)
        }
        continue
      }
      const local=new T.Matrix4().compose(mid,q,v3(size.map(x=>x||1)))
      components(shape,(type,color,x,y,z,w,h,d,angle=0)=>{
        if(!grouped.has(type))grouped.set(type,[])
        const part=new T.Matrix4().compose(new T.Vector3(x,y,z),new T.Quaternion().setFromAxisAngle(zAxis,angle),new T.Vector3(w,h,d))
        if(shape==='patch'&&row.group==='建筑-路')color=0x98988a
        if(shape==='bush'&&row.group==='景观-花卉')color=0x87a586
        grouped.get(type).push({entry,matrix:part.premultiply(local),
          color:edited?0xd05130:quality?g.conflict?0xb55283:rank[g.level]:g.level==='measured'?rank.measured:color})
      })
    }
    if(basements.length){placeCells(models,lib.basement,basements);loaded=requested=basements.length}
    for(const [type,parts] of grouped){
      const flat=type==='plane'||type==='cell'
      const mat=flat?new T.MeshBasicMaterial({wireframe:type==='cell',side:T.DoubleSide,transparent:true,opacity:type==='cell'?.27:.33,depthWrite:false}):
        new T.MeshStandardMaterial({roughness:.89,flatShading:true})
      if(type==='bounds'){mat.transparent=true;mat.opacity=.45;mat.depthWrite=false}
      const mesh=new T.InstancedMesh(type==='bounds'?stock.box:stock[type],mat,parts.length)
      mesh.userData.entries=parts.map(p=>p.entry)
      const color=new T.Color()
      parts.forEach((p,i)=>{mesh.setMatrixAt(i,p.matrix);mesh.setColorAt(i,color.setHex(p.color));p.placeholder=mesh;p.index=i})
      models.add(mesh)
    }
    if(points.length){
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
      g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
      models.add(new T.Points(g,new T.PointsMaterial({size:points.length>2000?4:6,sizeAttenuation:false,vertexColors:true,transparent:true,opacity:.86})))
    }
    bounds.getCenter(center)
    extent=bounds.isEmpty()?6:1
    if(!bounds.isEmpty())for(const entry of rows.values()){
      if(!markers&&entry.proxy.shape==='point')continue
      extent=Math.max(extent,center.distanceTo(entry.center)+entry.radius,center.distanceTo(entry.anchor))
    }
    counts()
    // Limit full-scene draw calls and triangle count. Selecting a model always requests it.
    const budget=full?Infinity:batches.size>300?0:2200000
    let used=0
    const queue=[...batches.values()].sort((a,b)=>a.model.triangles-b.model.triangles||b.instances.length-a.instances.length).filter(b=>{
      const cost=b.model.triangles*b.instances.length
      if(cost+used>budget)return false
      used+=cost;return true
    })
    const start=revision
    async function worker(){while(queue.length&&start===revision)await upgrade(queue.shift())}
    for(let n=0;n<5;n++)worker()
    $('empty3').hidden=!!(forms+points.length)
    $('empty3').textContent=items.length?'这批点位只有锚点，请勾选「显示未知」':'当前筛选下没有点位'
    if(!retain)fit()
    request()
  }
  function select(item,recenter=false,hits=[]){
    dispose(overlay);selection=item
    const entry=rows.get(item)
    $('ring').hidden=true
    if(!entry){request();return}
    const {anchor,center:mid,q,proxy,records,rule}=entry
    upgrade(batches.get(rowOf(item).model))
    const line=(geometry,color,position,rotation,loop=false)=>{
      const mat=new T.LineBasicMaterial({color,transparent:true,depthTest:false,depthWrite:false})
      const l=loop?new T.LineLoop(geometry,mat):new T.LineSegments(geometry,mat)
      l.position.copy(position);l.quaternion.copy(rotation);l.renderOrder=10;overlay.add(l)
    }
    if(proxy.size){
      const box=new T.BoxGeometry(...proxy.size.map(n=>n||.008))
      line(new T.EdgesGeometry(box),0xd34515,mid,q)
      box.dispose()
    }
    const ids=new Set(hits)
    for(const [other,e] of rows)if(e.proxy.size&&ids.has(other.before?.id)){
      const box=new T.BoxGeometry(...e.proxy.size)
      line(new T.EdgesGeometry(box),0xb83969,e.center,e.q)
      box.dispose()
    }
    const t=JXPreview.traces(rowOf(item),records,rule)
    for(const contour of t.paths)line(new T.BufferGeometry().setFromPoints(contour.points.map(v3)),ink[contour.kind],anchor,q,true)
    if(recenter)focus()
    request()
  }
  function locate(e){
    const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top
    let best=null,dist=49
    for(const [a,b,entry,z] of hitPoints){
      const d=(x-a)**2+(y-b)**2
      if(d<dist){best=entry;dist=d}
    }
    if(best&&dist<10)return best
    ray.setFromCamera(new T.Vector2(x/width*2-1,1-y/height*2),camera)
    const hit=ray.intersectObjects(models.children.filter(o=>o.isInstancedMesh),false)[0]
    return hit?hit.object.userData.entries[hit.instanceId]:best
  }
  canvas.addEventListener('pointerdown',e=>{drag=e.button===0?[e.clientX,e.clientY]:null})
  canvas.addEventListener('pointercancel',()=>drag=null)
  canvas.addEventListener('pointerup',e=>{
    const start=drag;drag=null
    if(!start||Math.hypot(start[0]-e.clientX,start[1]-e.clientY)>4)return
    const entry=locate(e)
    if(entry)onPick(entry.item)
  })
  canvas.addEventListener('dblclick',focus)
  resize()
  return {update,select,fit,zoom,focus,ensureVisible}
}
// A separate scene for the catalog, even if the chosen model is absent from the open blueprint.
async function inspectModel(canvas,m,scale){
  const geo=await loadModel(m)
  if(!canvas.isConnected)return
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true})
  if(!gl)throw Error('此浏览器未启用 WebGL 2')
  const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(35,1,.001,10000)
  const controls=new OrbitControls(camera,canvas)
  const size=m.size.map((v,i)=>v*scale[i]),radius=Math.max(.001,Math.hypot(...size)/2)
  const key=new T.DirectionalLight(0xfff1d8,2.3)
  key.position.set(3,6,4)
  const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({color:0x899596,side:T.DoubleSide,flatShading:true,roughness:.85}))
  mesh.scale.set(...size.map(v=>v||.00001))
  scene.add(mesh,key,new T.HemisphereLight(0xe3faff,0xd4c9b4,1.7))
  const grid=new T.GridHelper(radius*3.3,20,0x6d998f,0xc6d4cc)
  grid.position.y=-size[1]/2-.001;scene.add(grid)
  const draw=()=>renderer.render(scene,camera)
  const fit=()=>{
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false)
    camera.aspect=w/h;camera.near=radius*.0002;camera.far=radius*150
    camera.updateProjectionMatrix()
    controls.minDistance=radius*.1;controls.maxDistance=radius*40;controls.target.set(0,0,0)
    camera.position.set(.65,.48,1).normalize().multiplyScalar(3.75*radius/Math.min(1,w/h))
    controls.update();draw()
  }
  controls.addEventListener('change',draw)
  const resize=new ResizeObserver(fit)
  resize.observe(canvas);canvas.ondblclick=fit;fit()
  return ()=>{resize.disconnect();controls.dispose();mesh.material.dispose();grid.dispose();renderer.dispose();renderer.forceContextLoss()}
}
globalThis.JXView3D={make:makeView3D,inspectModel,sectionView,
  angles:q=>new T.Euler().setFromQuaternion(new T.Quaternion(...q),'YXZ').toArray().slice(0,3).map(a=>a*180/Math.PI),
  quaternion:a=>new T.Quaternion().setFromEuler(new T.Euler(...a.map(d=>d*Math.PI/180),'YXZ')).toArray()
}
