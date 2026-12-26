import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {geometry as loadModel} from './mesh-store.mjs'
const colors={74:0xb59773,82:0x8fa6a4,83:0xadb2be,84:0x869697,113:0xb59773,114:0x869697}
const up=new T.Vector3(0,1,0)
// 按编辑器原始单元的有墙面选择 A–X，再将该面的方向对齐世界连接。
export function placeCells(group,lib,cells,cut=false){
  const batches=new Map(),m=new T.Matrix4(),color=new T.Color()
  for(const c of cells){
    const t=JXBasement.form(c.mask,c.turn),v=lib[c.id].forms[t.index]
    if(!t.index)continue
    const k=c.id+'/'+v.letter
    if(!batches.has(k))batches.set(k,{v,list:[]})
    batches.get(k).list.push([c,t.turn])
  }
  for(const {v,list} of batches.values()){
    const idx=cut?v.indices.filter((_,j)=>v.faces[Math.floor(j/3)]!==5):v.indices
    if(!idx.length)continue
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(v.xyz,3))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    const mat=new T.MeshStandardMaterial({side:T.DoubleSide,flatShading:true,roughness:.96})
    const mesh=new T.InstancedMesh(geo,mat,list.length)
    mesh.userData={detail:true,entries:list.map(([c])=>c.entry3)}
    list.forEach(([c,k],i)=>{
      m.makeRotationY(k*Math.PI/2).setPosition(c.x,c.y,c.z)
      mesh.setMatrixAt(i,m)
      mesh.setColorAt(i,color.setHex(c.tint??colors[c.id]))
    })
    group.add(mesh)
  }
}
export function sectionView(canvas,lib,onPick,items,onStatus){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
  renderer.localClippingEnabled=true
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,2))
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.05,4500)
  const controls=new OrbitControls(camera,canvas),sun=new T.DirectionalLight(0xfff5de,2.4)
  controls.minDistance=2;controls.maxPolarAngle=Math.PI*.495;controls.zoomToCursor=true
  sun.position.set(5,10,7)
  const group=new T.Group(),furniture=new T.Group()
  scene.add(group,furniture,sun,new T.HemisphereLight(0xf2ffff,0xe2d5c5,1.85))
  let level=0,down=null,ready=false
  function draw(){renderer.render(scene,camera)}
  function resize(){
    if(!canvas.clientWidth)return
    camera.aspect=canvas.clientWidth/canvas.clientHeight;camera.updateProjectionMatrix()
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);draw()
  }
  const ro=new ResizeObserver(resize);ro.observe(canvas)
  controls.addEventListener('change',draw)
  function clear(target=group){
    for(const o of target.children){
      if(o.isInstancedMesh)o.dispose()
      o.geometry.dispose();o.material.dispose()
    }
    target.clear()
  }
  let revision=0,lastSlice=null
  function showItems(opts){
    const key=opts.furniture?(opts.all?'all':[opts.y,opts.size].join('/')):'off'
    if(lastSlice===key)return
    lastSlice=key
    const version=++revision
    clear(furniture)
    if(!opts.furniture){onStatus('剖面设置只影响预览');return}
    const top=opts.y,bottom=top-opts.size
    const planes=opts.all?[]:[new T.Plane(new T.Vector3(0,-1,0),top+.001),new T.Plane(up,-bottom+.001)]
    const byModel=new Map()
    let total=0,loaded=0,failed=0
    for(const item of items){
      if(!opts.all&&(item.box.min[1]>top||item.box.max[1]<bottom))continue
      if(!byModel.has(item.model))byModel.set(item.model,[])
      byModel.get(item.model).push(item)
      total++
    }
    const queue=[...byModel.entries()]
    function status(){
      onStatus(!total?'该高度无地下家具灰模':failed?'已显示 '+loaded+' 件，未载入 '+failed+' 件':
        loaded===total?'已载入 '+total+' 件家具灰模':'加载家具 '+loaded+' / '+total)
    }
    async function worker(){
      while(version===revision&&queue.length){
        const [model,rows]=queue.shift()
        try{
          const source=await loadModel(model)
          if(version!==revision)return
          // 与主画布共享解码缓存，独立持有剖面几何，切层时不释放主画布资源。
          const mat=new T.MeshStandardMaterial({color:0x996e42,side:T.DoubleSide,flatShading:true,roughness:.86,clippingPlanes:planes})
          const inst=new T.InstancedMesh(source.clone(),mat,rows.length)
          const m=new T.Matrix4(),p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
          rows.forEach(({box,quat},i)=>{
            m.compose(p.fromArray(box.center),q.fromArray(quat).normalize(),s.fromArray(box.size.map(v=>v||.00001)))
            inst.setMatrixAt(i,m)
          })
          furniture.add(inst);loaded+=rows.length
        }catch(e){if(version!==revision)return;failed+=rows.length}
        status()
        if(loaded+failed===total)draw()
      }
    }
    status()
    for(let i=0;i<4;i++)worker()
  }
  function update(cells,opts){
    clear()
    level=opts.y-opts.size
    showItems(opts)
    placeCells(group,lib,cells,!opts.roof)
    const grid=new T.GridHelper(opts.extent,Math.round(opts.extent/opts.size),0x71988e,0xbad1ca)
    grid.position.set(opts.origin[0],level-.08,opts.origin[1])
    group.add(grid)
    const [nx,nz]=opts.area
    const v=new T.BoxGeometry(opts.size*nx,opts.size,opts.size*nz)
    const box=new T.LineSegments(new T.EdgesGeometry(v),new T.LineBasicMaterial({color:0xe36622,depthTest:false,transparent:true}))
    v.dispose()
    box.position.set(opts.x+(nx-1)*opts.size/2,opts.y-opts.size/2,opts.z+(nz-1)*opts.size/2);box.renderOrder=8;group.add(box)
    if(!ready||opts.fit){
      const r=opts.focus?opts.size*4:Math.max(opts.size*4,opts.extent*.78)
      controls.target.set(opts.focus?opts.x:0,level,opts.focus?opts.z:0)
      camera.position.copy(controls.target).add(new T.Vector3(.78,1.3,1).multiplyScalar(r))
      controls.update();ready=true
    }
    resize()
  }
  canvas.onpointerdown=e=>{if(!e.button)down=[e.clientX,e.clientY]}
  canvas.onpointerup=e=>{
    if(!down||e.button||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return
    down=null
    const r=canvas.getBoundingClientRect(),ray=new T.Raycaster()
    ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera)
    const v=ray.ray.intersectPlane(new T.Plane(up,-level),new T.Vector3())
    if(v)onPick(v.x,v.z)
  }
  return {update,close(){revision++;ro.disconnect();controls.dispose();clear();clear(furniture);renderer.dispose();renderer.forceContextLoss()}}
}
