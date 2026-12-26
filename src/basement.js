function openBasement(scene,lib,selection,apply){
  'use strict'
  const B=JXBasement,specs=lib.basement,initial=B.open(scene)
  let state=initial,past=[],future=[],section=null,view3=false,zoom=1,ox=0,oz=0,unit=1,origin=[0,0],drag=null
  const first=(selection?.type===9&&state.map.get(B.key(...selection.pos)))||
    [...state.map.values()].find(c=>c.entry)||state.map.values().next().value
  let id=first?.id??84,w=specs[id].size,y=first?.y??0,
    x=first?.x??0,z=first?.z??0,mode='dig',hover=null
  const dlg=document.createElement('dialog')
  dlg.id='bStudio';dlg.setAttribute('aria-label','地下室施工')
  dlg.innerHTML=`
  <div class="bs-head"><div><h2>地下室施工</h2><small></small></div><div class="bs-history"><button id="bsUndo">撤销</button><button id="bsRedo">重做</button></div><button id="bsExit" aria-label="关闭地下室">×</button></div>
  <div class="bs-grid">
   <div class="bs-left">
    <div class="bs-toolbar"><div class="bs-seg"><button id="bsPlan" class="now">分层平面</button><button id="bsThree">3D 剖面</button></div>
    <div class="bs-floors"><button id="bsUp" title="向上一层">↑</button><select id="bsLevel" aria-label="施工层"></select><button id="bsDown" title="向下一层">↓</button></div>
    <button id="bsFit">全景</button><button id="bsFocus">聚焦</button></div>
    <div class="bs-stage">
       <canvas id="bsMap" aria-label="地下室格点"></canvas><canvas id="bsSpace" aria-label="地下室三维剖面" hidden></canvas>
       <span class="bs-guide"></span><span id="bsPos"></span>
    </div>
    <div class="bs-legend" id="bsLegend"><span><i></i>已挖掘</span><span><i></i>地表入口</span><span><i></i>选中格</span><span>↑↓ 上下相通</span><span id="bsStats"></span></div>
    <div class="bs-legend" id="bsCut" hidden><label><input type="checkbox" id="bsRoof">显示顶板</label><label><input type="checkbox" id="bsAll">显示全部层</label><label title="按本层高度裁切已确认的地下家具灰模，不含基座和灯光点位"><input type="checkbox" id="bsFurniture">显示地下家具</label><span id="bsLoaded" role="status">剖面设置只影响预览</span></div>
   </div>
   <div class="bs-side">
    <h3>施工设置</h3>
    <label>组件与规格<select id="bsKind"></select></label>
    <div class="bs-seg bs-modes"><button data-act="dig" class="now">挖掘</button><button data-act="fill">回填</button><button data-act="shaft">开入口</button><button data-act="seal">封入口</button></div>
    <div class="bs-coords"><label>起点 X（米）<input type="number" id="bsX"></label><label>起点 Z（米）<input type="number" id="bsZ"></label>
    <label>沿 +X 格数<input type="number" id="bsWidth" min="1" step="1" value="1"></label><label>沿 +Z 格数<input type="number" id="bsDepth" min="1" step="1" value="1"></label></div>
    <label class="bs-check"><input type="checkbox" id="bsEntry" checked>首层挖掘时在起点留入口</label>
    <button class="bs-primary" id="bsRun">挖掘此格</button>
    <div id="bsNotice" role="status"></div>
    <div class="bs-inspect"><h3>单元检查</h3><div id="bsDetail"></div></div>
    <p>回填会保留独立家具。涉及已有挂件时停止改动挂面。格间连通仅表示结构相通，仍需在游戏中验证。</p>
   </div>
  </div>
  <div class="bs-foot"><span id="bsDiff"></span><button id="bsCancel">取消</button><button class="bs-primary" id="bsApply">应用到工作副本</button></div>`
  const $=id=>dlg.querySelector('#'+id)
  const canvas=$('bsMap'),ctx=canvas.getContext('2d'),num=n=>n.toLocaleString('zh-CN')
  const names={dig:'挖掘',fill:'回填',shaft:'开入口',seal:'封入口'}
  const key=()=>B.key(x,y,z),cell=()=>state.map.get(key())
  const entryCount=()=>[...state.map.values()].filter(c=>c.entry).length
  function message(text,err=false){
    $('bsNotice').classList.toggle('bad',err);$('bsNotice').textContent=text
  }
  function limits(){return B.gridFor(state,w)}
  function snap(v,g){return +(g.min+Math.round((v-g.min)/w)*w).toFixed(3)}
  function select(a,b){
    if(!Number.isFinite(a)||!Number.isFinite(b))return false
    const [gx,gz]=limits(),u=snap(a,gx),v=snap(b,gz)
    if(u<gx.min||u>gx.max||v<gz.min||v>gz.max)return false
    x=u;z=v;return true
  }
  function area(){
    const nx=$('bsWidth').valueAsNumber,nz=$('bsDepth').valueAsNumber
    if(!Number.isInteger(nx)||!Number.isInteger(nz)||nx<1||nz<1||nx*nz>65535)return null
    return [nx,nz]
  }
  function button(){
    const dim=area(),count=dim?dim[0]*dim[1]:0
    $('bsRun').textContent=names[mode]+(count>1?' '+count+' 格':mode==='dig'||mode==='fill'?'此格':'')
    $('bsRun').disabled=!dim||!!state.problems.length||(mode==='shaft'||mode==='seal')&&y!==0
  }
  function fields(){
    $('bsX').value=x;$('bsZ').value=z
    for(const [i,b] of limits().entries()){
      const e=$(i?'bsZ':'bsX');e.min=b.min;e.max=b.max;e.step=w
    }
    const c=cell()
    $('bsPos').textContent='X '+x+'　Z '+z+'　顶面 Y '+y+' m'
    const line=(k,v)=>'<div><span>'+k+'</span><strong>'+v+'</strong></div>'
    let html=''
    if(c){
      const a=B.surfaces(specs[c.id],c.mask,c.turn)
      const open=B.names.filter((_,j)=>c.mask&(1<<j))
      if(c.entry)open.push('地表入口')
      html=line('组件',specs[c.id].name.replace('地下室·',''))+line('形态 / 转角',a.letter+' / '+a.turn*90+'°')+
        line('连接值',c.mask)+line('通向',open.join('、')||'封闭')+
        line('地板 / 顶板',(a.floor?'有':'无')+' / '+(a.roof?'有':'无'))+
        line('地板挂面',a.floor?'编号 '+a.slots[4]:'无地板')+
        line('地表连通',state.isolated.has(key())?'孤立':'可连通')
    }else{
      const adjacent=B.dirs.map((_,i)=>state.map.has(B.neighbor({x,y,z,size:w},i))?B.names[i]:'').filter(Boolean)
      html=line('当前格','未挖掘')+line('相邻单元',adjacent.join('、')||'无')+line('地板高度',y-w+' m')
    }
    $('bsDetail').innerHTML=html
  }
  function layout(){
    const box=canvas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio||1)
    if(!box.width||!box.height)return false
    const W=box.width,H=box.height
    if(canvas.width!==Math.round(W*dpr)||canvas.height!==Math.round(H*dpr)){
      canvas.width=Math.round(W*dpr);canvas.height=Math.round(H*dpr)
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H)
    unit=Math.min((W-54)/state.dims[0],(H-58)/state.dims[1])*zoom
    origin=[W/2-ox*unit,H/2-oz*unit]
    return true
  }
  function draw(){
    if(view3||!layout())return
    const p=(v,i)=>origin[i]+v*unit,[gx,gz]=limits(),d=w*unit
    ctx.fillStyle='#fffefa';ctx.fillRect(p(gx.min-w/2,0),p(gz.min-w/2,1),(gx.max-gx.min+w)*unit,(gz.max-gz.min+w)*unit)
    ctx.font='11px Segoe UI, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
    for(const [i,g] of [gx,gz].entries()){
      const h=i?gx:gz
      for(let v=g.min,j=0;v<=g.max+w;v+=w,j++){
        const a=p(v-w/2,i),u=p(h.min-w/2,1-i),b=p(h.max+w/2,1-i)
        ctx.strokeStyle=j%5?'#dce6df':'#b6cfc6';ctx.lineWidth=j%5?.65:1
        ctx.beginPath();ctx.moveTo(...(i?[u,a]:[a,u]));ctx.lineTo(...(i?[b,a]:[a,b]));ctx.stroke()
        if(!(j%Math.max(1,Math.ceil(41/d)))&&v<=g.max){
          ctx.fillStyle='#597a72';ctx.fillText(v,...(i?[u-19,a+d/2]:[a+d/2,b+14]))
        }
      }
    }
    function square(c,color,border){
      const s=c.size*unit,a=p(c.x-c.size/2,0),b=p(c.z-c.size/2,1)
      ctx.fillStyle=color;ctx.fillRect(a+.35,b+.35,s-.7,s-.7)
      if(border){
        ctx.beginPath()
        for(const [i,edge] of [[0,[0,s,s,s]],[1,[s,0,s,s]],[2,[0,0,s,0]],[3,[0,0,0,s]]]){
          if(c.mask&(1<<i))continue
          ctx.moveTo(a+edge[0],b+edge[1]);ctx.lineTo(a+edge[2],b+edge[3])
        }
        ctx.strokeStyle=border;ctx.lineWidth=d>12?2:1.2;ctx.stroke()
      }
      if(s>=13&&c.mask&48){
        ctx.fillStyle='#effffb'
        ctx.fillText((c.mask&32?'↑':'')+(c.mask&16?'↓':''),a+s/2,b+s/2)
      }
    }
    for(const c of state.map.values()){
      if(c.y!==y)continue
      square(c,state.isolated.has(B.at(c))?'#b15453':c.entry?'#d6a246':c.size!==w?'#939ba2':'#5a9d91','#164e47')
    }
    if(hover)square({x:hover[0],z:hover[1],size:w},'#e9792936')
    const [nx,nz]=area()||[1,1]
    ctx.fillStyle='#e578242b';ctx.fillRect(p(x,0)-d/2,p(z,1)-d/2,d*nx,d*nz)
    ctx.lineWidth=2;ctx.strokeStyle='#de5d20';ctx.strokeRect(p(x,0)-d/2,p(z,1)-d/2,d*nx,d*nz)
    if(d<22){ctx.beginPath();ctx.arc(p(x,0),p(z,1),11,0,Math.PI*2);ctx.stroke()}
  }
  function show(fit=false,focus=false){
    fields()
    if(!view3){draw();return}
    if(!section){
      try{
        const items=[]
        for(const row of scene.rows){
          if(row.category!=='furniture'||row.level!=='地下')continue
          const model=lib.design[row.model]
          if(!model?.mesh||!model.confirmed)continue
          const box=JXDesign.bounds(row,{size:model.size,localCenter:model.center})
          if(box)items.push({model,box,quat:row.quat})
        }
        section=JXView3D.sectionView($('bsSpace'),specs,(u,v)=>{if(select(u,v))show()},items,
          text=>{$('bsLoaded').textContent=text})
      }catch{
        view3=false;switchView(false);message('无法启用 WebGL 2，仍可在平面上施工。',true);return
      }
    }
    const cells=[]
    for(const [k,c] of state.map){
      if(!$('bsAll').checked&&c.y!==y)continue
      cells.push({...c,tint:k===key()?0xe48042:state.isolated.has(k)?0xc14b47:c.entry?0xe4b153:undefined})
    }
    const [gx,gz]=limits(),ext=Math.ceil(Math.max(...state.dims)/(2*w))*2*w
    section.update(cells,{x,y,z,size:w,area:area()||[1,1],roof:$('bsRoof').checked,fit,focus,extent:ext,
      all:$('bsAll').checked,furniture:$('bsFurniture').checked,
      origin:[gx.min,gz.min].map(v=>v-w/2-Math.round((v-w/2)/w)*w)})
  }
  function switchView(active){
    view3=active;$('bsPlan').classList.toggle('now',!view3);$('bsThree').classList.toggle('now',view3)
    $('bsMap').hidden=$('bsLegend').hidden=view3
    $('bsSpace').hidden=$('bsCut').hidden=!view3
    dlg.querySelector('.bs-guide').textContent=view3?'左键旋转 · 右键平移 · 滚轮缩放':'点格选中 · 拖动平移 · 滚轮缩放'
    show(true)
  }
  function refresh(fit=false){
    const items=[...state.map.values()]
    const depth=items.reduce((n,c)=>Math.max(n,-c.y),-y)
    const count=Math.max(8,Math.ceil(depth/w)+2)
    const existing=new Map()
    for(const c of items)existing.set(c.y,(existing.get(c.y)||0)+1)
    $('bsLevel').replaceChildren(...Array.from({length:count},(_,i)=>new Option('地下 '+(i+1)+' 层 · '+(-i*w)+' m'+(existing.has(-i*w)?' · '+existing.get(-i*w)+' 格':''),-i*w)))
    $('bsLevel').value=String(y);$('bsUp').disabled=y===0
    $('bsEntry').disabled=y!==0||mode!=='dig'
    button()
    $('bsUndo').disabled=!past.length;$('bsRedo').disabled=!future.length
    $('bsStats').textContent='本层 '+num(existing.get(y)||0)+' 格'
    let added=0,deleted=0,changed=0
    for(const [k,c] of state.map){
      const p=initial.map.get(k)
      if(!p)added++
      else if(c.mask!==p.mask||c.id!==p.id||c.node!==p.node)changed++
    }
    for(const k of initial.map.keys())if(!state.map.has(k))deleted++
    $('bsApply').disabled=!(added+deleted+changed)||!!state.problems.length
    dlg.querySelector('.bs-head small').textContent=num(items.length)+' 个单元　'+entryCount()+' 个地表入口　'+state.isolated.size+' 个孤立单元'
    $('bsDiff').textContent=added+deleted+changed?'待应用　新增 '+added+' 格　回填 '+deleted+' 格　调整 '+changed+' 格':'在副本中预排，应用后请另存蓝图。'
    if(state.problems.length)message('只读 · '+state.problems[0],true)
    show(fit)
  }
  function run(){
    try{
      const a=$('bsX').valueAsNumber,b=$('bsZ').valueAsNumber
      const [nx,nz]=area()
      const points=Array.from({length:nx*nz},(_,i)=>[a+(i%nx)*w,b+Math.floor(i/nx)*w])
      const next=B.modify(state,{mode,id,y,entry:$('bsEntry').checked,points})
      x=a;z=b
      past.push({state,id,x,y,z})
      if(past.length>60)past.shift()
      state=next;future=[]
      message('已'+names[mode]+'，相邻单元已更新。');refresh()
    }catch(e){message(e.message,true)}
  }
  function history(from,to,label){
    if(!from.length)return
    to.push({state,id,x,y,z})
    const v=from.pop();id=v.id;w=specs[id].size;state=v.state;x=v.x;y=v.y;z=v.z
    $('bsKind').value=String(id);message(label);refresh(true)
  }
  function level(n){
    y=Math.min(0,n)
    const c=cell()
    if(!c&&mode==='dig'&&y<0)message('向下挖掘需连接到上层或相邻通道。')
    else message('')
    refresh(true)
  }
  function coords(e){
    const r=canvas.getBoundingClientRect()
    return [(e.clientX-r.left-origin[0])/unit,(e.clientY-r.top-origin[1])/unit]
  }
  function cancel(){
    if(!$('bsApply').disabled&&!confirm('放弃本次尚未应用的地下室修改？'))return
    dlg.close()
  }
  $('bsPlan').onclick=()=>switchView(false);$('bsThree').onclick=()=>switchView(true)
  $('bsRoof').onchange=$('bsAll').onchange=$('bsFurniture').onchange=()=>show()
  $('bsUp').onclick=()=>level(y+w);$('bsDown').onclick=()=>level(y-w)
  $('bsLevel').onchange=e=>level(+e.target.value)
  for(const n of [84,74,82,83,114,113])$('bsKind').add(new Option(specs[n].name.replace('地下室·','').split('·')[0]+' · '+specs[n].size+' 米',n))
  $('bsKind').value=String(id)
  $('bsKind').onchange=e=>{
    id=+e.target.value;w=specs[id].size;y=-Math.floor(-y/w)*w
    if(!select(x,z))select(0,0)
    refresh(true)
  }
  for(const btn of dlg.querySelectorAll('[data-act]'))btn.onclick=()=>{
    mode=btn.dataset.act
    for(const o of dlg.querySelectorAll('[data-act]'))o.classList.toggle('now',o===btn)
    message((mode==='shaft'||mode==='seal')&&y!==0?'请先切换到地下 1 层。':'');refresh()
  }
  for(const n of ['bsX','bsZ'])$(n).onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();run()}}
  $('bsFit').onclick=()=>{zoom=1;ox=oz=0;show(true)}
  $('bsFocus').onclick=()=>{
    const a=$('bsX').valueAsNumber,b=$('bsZ').valueAsNumber
    if(!select(a,b)){message('请填写地界内的坐标。',true);return}
    zoom=Math.max(zoom,Math.max(...state.dims)/(w*12));ox=x;oz=z;show(true,true)
  }
  canvas.onpointerdown=e=>{
    if(e.button)return
    canvas.setPointerCapture(e.pointerId)
    drag={x:e.clientX,z:e.clientY,ox,oz}
  }
  canvas.onpointermove=e=>{
    if(drag){
      ox=drag.ox-(e.clientX-drag.x)/unit;oz=drag.oz-(e.clientY-drag.z)/unit
      hover=null
    }else{
      const [u,v]=coords(e),[a,b]=limits()
      hover=[snap(u,a),snap(v,b)]
      if(hover[0]<a.min||hover[0]>a.max||hover[1]<b.min||hover[1]>b.max)hover=null
    }
    draw()
  }
  canvas.onpointerleave=()=>{hover=null;draw()}
  canvas.onpointercancel=()=>{drag=null}
  canvas.onpointerup=e=>{
    if(!drag)return
    if(Math.hypot(drag.x-e.clientX,drag.z-e.clientY)<4&&select(...coords(e)))show()
    drag=null
  }
  canvas.onwheel=e=>{
    e.preventDefault()
    const [a,b]=coords(e),v=Math.max(1,Math.min(30,zoom*Math.exp(-e.deltaY*.0015)))
    ox=a+(ox-a)*zoom/v;oz=b+(oz-b)*zoom/v;zoom=v;draw()
  }
  $('bsUndo').onclick=()=>history(past,future,'已撤销。')
  $('bsRedo').onclick=()=>history(future,past,'已重做。')
  $('bsExit').onclick=$('bsCancel').onclick=cancel
  dlg.oncancel=e=>{e.preventDefault();cancel()}
  $('bsRun').onclick=run
  for(const n of ['bsWidth','bsDepth'])$(n).oninput=()=>{button();if(view3)show();else draw()}
  for(const n of ['bsX','bsZ'])$(n).oninput=()=>{
    const a=$('bsX').valueAsNumber,b=$('bsZ').valueAsNumber
    const [u,v]=limits()
    if(a>=u.min&&a<=u.max&&b>=v.min&&b<=v.max&&snap(a,u)===a&&snap(b,v)===b){x=a;z=b;show()}
  }
  $('bsApply').onclick=()=>{
    try{
      const result=B.commit(scene,state,lib)
      apply(result);dlg.close()
    }catch(e){message(e.message,true)}
  }
  const observer=new ResizeObserver(()=>draw())
  dlg.onclose=()=>{observer.disconnect();section?.close();dlg.remove()}
  document.body.append(dlg);dlg.showModal()
  if(!first)select(0,0)
  observer.observe(canvas);refresh();switchView(false)
}
