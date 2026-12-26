/* 真实蓝图点位和截图标尺相互独立。只保存用户逐项检查过的截图记录。 */
function makeRowPanel(kit,save,openSample){
  const lib=kit.lib,cal=lib.calibration,RP=JXRowPhoto
  const dlg=document.createElement('dialog')
  dlg.className='rp'
  dlg.setAttribute('aria-label','批量校准')
  dlg.innerHTML=`
  <div class="rp-line rp-head"><h2>批量校准</h2><small>第四轮 · ${cal.targets.length} 款目标 · ${cal.rows.length} 排</small>
    <button data-rp="compare" title="在工坊里对照 A 校准蓝图与 B 游戏导出">核对第四轮回导</button>
    <button data-rp="download">另存校准蓝图</button><button data-rp="close">关闭</button></div>
  <div class="rp-line rp-options">
    <select data-rp="row" aria-label="校准排"></select>
    <select data-rp="view" aria-label="视角"><option value="XY">正视 · 宽和高</option><option value="XZ">俯视 · 宽和深</option></select>
    <label class="rp-direction">原图方向
      <select data-rp="direction" aria-label="原图方向"><option value="reverse"></option><option value="forward"></option></select>
    </label>
    <button data-rp="show">查看本排布点</button>
    <button data-rp="choose" class="primary">打开截图</button>
    <input type="file" accept="image/png,image/jpeg,image/webp,image/bmp" data-rp="file" hidden>
    <button data-rp="again">重标两柱</button>
    <select data-rp="zoom" aria-label="校准截图缩放"><option value="1">适应宽度</option><option value="2">放大 2 倍</option><option value="4">放大 4 倍</option></select>
  </div>
  <div class="rp-grid"><div class="rp-left">
    <div class="rp-line rp-note"><strong data-rp="step"></strong><small data-rp="position"></small></div>
    <p data-rp="directionNote" class="rp-direction-note" aria-live="polite"></p>
    <div class="rp-stage" data-rp="stage">
      <div class="rp-intro" data-rp="intro">
        <h3 data-rp="introTitle"></h3>
        <div data-rp="strip" class="rp-strip"></div>
        <small>工作图按蓝图 X 从小到大排列 · 图鉴轮廓仅用于认物，各图比例不同</small>
        <ol><li>已有第四轮校准场景可直接拍摄。首次布置请先保存原设计，再将校准蓝图导入空白的 212 × 216 米设计场。</li>
        <li>正视时从 Z 正侧朝 Z 负侧平拍，俯视时让 +Z 朝下。画面需包含两端整组标尺柱和本排所有目标，尽量避开前后排与界面文字。</li>
        <li>按原图最左侧家具选择方向，确认工作图的编号从左到右递增。先点左柱底中心，再点右柱底中心。核对每格型号与轮廓后勾选保存。</li></ol>
      </div>
      <canvas data-rp="canvas" hidden aria-label="依次点左右两端标尺柱底中心"></canvas>
    </div>
    <div class="rp-line rp-controls">
      <label>容差 <input data-rp="threshold" type="number" min="1" max="180" value="32"></label>
      <button data-rp="band">限定上下沿</button><button data-rp="run">重新分析</button>
      <button data-rp="cancel" hidden>取消取点</button>
      <button data-rp="saveWork" hidden title="不含标记的 PNG，可用于复查测量记录">另存翻转工作图</button>
    </div>
    <p class="rp-status" role="status" data-rp="status"></p>
    <p data-rp="hint"></p>
  </div>
  <div class="rp-right">
    <div class="rp-line"><b data-rp="count"></b><button data-rp="mark">勾选清晰项</button></div>
    <div class="rp-items" data-rp="items"></div>
    <button data-rp="commit" class="primary">保存勾选项</button>
  </div></div>
  <div class="rp-line rp-bottom"><small data-rp="summary"></small>
    <button id="batch">首轮采集样例</button><button data-rp="full">全场布点</button><button data-rp="backup">家具总库</button>
  </div>`
  document.body.append(dlg)
  const el=Object.fromEntries([...dlg.querySelectorAll('[data-rp]')].map(n=>[n.dataset.rp,n]))
  el.compare.hidden=!kit.example.returned
  for(const r of cal.rows)el.row.add(new Option(r.row+' 排 · '+r.group+' ('+r.count+')',r.row))
  const canvas=el.canvas,ctx=canvas.getContext('2d'),src=document.createElement('canvas')
  const raw=src.getContext('2d',{willReadFrequently:true})
  const row=()=>cal.rows.find(r=>r.row===el.row.value)
  const targets=()=>cal.targets.filter(t=>t.row===el.row.value)
  const choices=new Map(),checked=new Set(),saved=new Map()
  function refreshSaved(){
    saved.clear()
    const axes=new Map()
    for(const r of JXMeasure.records()){
      if(!axes.has(r.model))axes.set(r.model,new Set())
      axes.get(r.model).add(r.axis)
    }
    for(const {model} of cal.targets){
      const known=axes.get(model)
      if(known)saved.set(model,['X','Y','Z'].filter(a=>known.has(a)).join(''))
    }
  }
  let img=null,original=null,plan=null,pins=[],band=null,action='',first=null,focus='',serial=0
  const flipped=()=>el.direction.value==='reverse'
  const defaultDirection=()=>el.view.value==='XY'?'reverse':'forward'
  const corrected=()=>original?.name==='A排正视校正.png'||original?.name.endsWith('（水平翻转）.png')
  let preferred=defaultDirection()
  const text=(s,bad=false)=>{el.status.textContent=s;el.status.classList.toggle('rp-error',bad)}
  const fmt=x=>Number(x.toFixed(3))
  const current=()=>plan?.cells.find(c=>c.code===action)
  function sync(){
    el.intro.hidden=!!img;canvas.hidden=!img
    el.again.disabled=!img;el.zoom.disabled=!img
    el.run.disabled=el.band.disabled=!plan||!!action
    el.cancel.hidden=!action
    el.mark.disabled=!!action||![...choices.values()].some(v=>v.pair&&!v.warn)
    el.commit.disabled=!checked.size||!!action
    el.commit.textContent=checked.size?'保存已核对的 '+checked.size+' 款':'保存勾选项'
    el.count.textContent=plan?'已识别 '+[...choices.values()].filter(v=>v.pair).length+' / '+row().count:'本排 '+row().count+' 款'
    el.position.textContent='Z '+row().z+' m　柱距 '+row().spanM+' m'
    el.step.textContent=!img?'选择对应的一排，打开游戏截图':action==='band'?(first?'点本排截图下沿':'点本排截图上沿'):
      action?(action+' · '+(first?'点家具外框右下角':'点家具外框左上角')):plan?'查看绿色轮廓 · 橙色需复核':pins.length?'② 点右端标尺柱底中心':'① 点左端标尺柱底中心'
    el.hint.textContent=plan?plan.warnings.join(' '):'每端三根紧靠的柱子合成一组，请点中间柱的底部中心。俯视时点整组柱的中心，画面下方为 +Z。镜头尽量端正，避开其他排和界面文字。'
    const xy=targets().filter(t=>saved.get(t.model)==='XY').length
    el.summary.textContent='已有截图估测 '+saved.size+' / '+cal.targets.length+' 款 · '+
      (xy?'本排 '+xy+' 款已有宽高参考，可补俯视图估测深度。':'可导出总库备份新增记录。')
  }
  function thumbnails(){
    el.introTitle.textContent=row().row+' 排　'+row().group
    const items=targets(),start=items[0].code,end=items.at(-1).code
    el.direction.options[0].textContent=end+' 在左 · 水平翻转'
    el.direction.options[1].textContent=start+' 在左 · 保留原序'
    el.saveWork.hidden=!img||!flipped()
    const help=row().row==='A'?'A 排正视实拍左为 A14，右为 A01。已校正图请选择「A01 在左」，不要重复翻转。':
      '按原图最左侧的家具选方向，已校正图请选择「'+start+' 在左」。'
    el.directionNote.textContent=help+(img?(flipped()?'工作图已水平翻转':'工作图保留原序')+'，请确认左为 '+start+'，右为 '+end+'。':'只调整工作图，原文件不变。')
    el.strip.replaceChildren()
    for(const target of items){
      const d=document.createElement('span'),c=document.createElement('canvas')
      c.width=c.height=96
      const g=c.getContext('2d')
      g.scale(96/256,96/256);g.fillStyle='#347563';g.beginPath()
      for(const ring of lib.images[target.model]?.contours||[]){
        ring.points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath()
      }
      g.fill('evenodd')
      d.append(c,target.code);d.title=target.name+' #'+target.model;el.strip.append(d)
    }
  }
  function list(){
    const old=el.items.scrollTop
    const fragment=document.createDocumentFragment()
    for(const target of targets()){
      const code=target.code,v=choices.get(code),item=document.createElement('div')
      item.className='rp-item'+(focus===code?' rp-active':'')
      item.dataset.code=code
      const tick=document.createElement('input'),label=document.createElement('label'),small=document.createElement('small')
      tick.type='checkbox';tick.disabled=!v?.pair||!!action;tick.checked=checked.has(code)
      tick.setAttribute('aria-label','核对 '+code)
      tick.onchange=()=>{if(tick.checked)checked.add(code);else checked.delete(code);sync();draw()}
      label.append(tick,code+'　'+target.name)
      const prior=saved.get(target.model)
      small.textContent='#'+target.model+(v?.pair?'　'+v.pair.map(p=>fmt(p.sizeM)).join(' × ')+' m':
        (prior?'　已有截图 '+prior:'')+(target.conflict?'　尺寸冲突':''))
      label.append(small);item.append(label)
      if(plan){
        const change=document.createElement('button')
        change.textContent='手框';change.disabled=!!action
        change.onclick=()=>{action=focus=code;first=null;text('依次点选家具外形的左上角和右下角。请留在本格内，不含阴影。');list();draw();sync()}
        item.append(change)
      }
      if(v?.warn){
        const note=document.createElement('small')
        note.className='rp-flag';note.textContent=v.warn;item.append(note)
      }
      if(v?.pair&&target.row==='A'){
        const width=v.pair[0].sizeM,margin=Math.max(.15,3/plan.pxPerM)
        const hint=document.createElement('small')
        hint.className='rp-comparison'
        hint.textContent=margin>.5?'分辨率不足，暂不比对':Math.abs(width-2)<margin?'宽度接近品名 2 米':Math.abs(width-4)<margin?'宽度接近图鉴编码 4 米':'宽度偏离两组参考，请核对'
        item.append(hint)
      }
      fragment.append(item)
    }
    el.items.replaceChildren(fragment);el.items.scrollTop=old;sync()
  }
  function draw(){
    if(!img||!dlg.open)return
    const zoom=Number(el.zoom.value)
    canvas.style.width=(el.stage.clientWidth-2)*zoom+'px'
    const s=img.width/Math.max(1,canvas.getBoundingClientRect().width)
    ctx.clearRect(0,0,img.width,img.height)
    ctx.drawImage(src,0,0)
    ctx.lineWidth=1.5*s;ctx.font='bold '+(11*s)+'px sans-serif';ctx.textAlign='center'
    const line=(a,b,c,d,color)=>{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.strokeStyle=color;ctx.stroke()}
    const cross=(x,y,color)=>{line(x-6*s,y,x+6*s,y,'white');line(x,y-6*s,x,y+6*s,'white')
      ctx.beginPath();ctx.arc(x,y,5*s,0,Math.PI*2);ctx.strokeStyle=color;ctx.stroke()}
    if(plan){
      const [top,bottom]=band
      ctx.fillStyle='#133f393d';ctx.fillRect(0,0,img.width,top);ctx.fillRect(0,bottom,img.width,img.height-bottom)
      const [l,r]=pins
      line(...l,...r,'#d88139')
      for(const cell of plan.cells){
        const v=choices.get(cell.code),color=checked.has(cell.code)?'#2275ef':v?.pair&&!v.warn?'#07875f':'#c27524'
        if(focus===cell.code){ctx.fillStyle='#fbd66551';ctx.fillRect(cell.left,top,cell.right-cell.left,bottom-top)}
        line(cell.left,top,cell.left,bottom,'#ffffffbd')
        if(v?.pair){
          const [x,y,w,h]=v.box;ctx.strokeStyle=color;ctx.strokeRect(x,y,w-x,h-y)
          for(const contour of v.pair[0].contours){
            ctx.beginPath();contour.points.forEach(([u,v],i)=>i?ctx.lineTo(u,v):ctx.moveTo(u,v));ctx.closePath()
            ctx.strokeStyle=contour.kind==='void'?'#3672d5':color;ctx.stroke()
          }
        }
        const x=cell.origin[0],y=Math.max(0,top-19*s)
        cross(...cell.origin,'#b758a2')
        ctx.fillStyle=color;ctx.fillRect(x-15*s,y,30*s,17*s);ctx.fillStyle='white'
        ctx.fillText(cell.code,x,y+12*s)
      }
      const end=plan.cells.at(-1).right
      line(end,top,end,bottom,'#ffffffbd')
    }
    for(const p of pins)cross(...p,'#de5129')
    if(first)cross(...first,'#c75028')
  }
  function reset(keep=false){
    plan=null;pins=[];first=band=null;action=focus='';choices.clear();checked.clear()
    if(!keep){
      serial++;original?.bitmap.close();original=img=null;src.width=canvas.width=1;el.zoom.value='1'
      el.direction.value=preferred=defaultDirection()
    }
    text(img?'请标出两端标尺。':(kit.example.returned?'第四轮已回导，外形尺寸仍需截图估测。':'')+'截图只在本机分析。')
    thumbnails();list();draw()
  }
  // 工作图、取点、轮廓和导出的坐标始终使用同一方向，切换时从未标注的原始位图重建。
  function orient(){
    const cleared=pins.length>0
    if(original){
      const {bitmap,name}=original,{width,height}=bitmap
      src.width=canvas.width=width;src.height=canvas.height=height
      if(flipped())raw.setTransform(-1,0,0,1,width,0)
      raw.drawImage(bitmap,0,0)
      raw.resetTransform()
      img={width,height,name:flipped()?name.replace(/\.[^.]+$/,'')+'（水平翻转）.png':name}
    }
    reset(true)
    if(cleared)text('已清空取点、外框和勾选。请按工作图重新标出两端柱底。')
  }
  function setBox(c,bounds,contours,warning){
    const pair=RP.records(plan,c,bounds,contours).map(r=>JXMeasure.validate(r))
    const warn=warning|| (pair.some(r=>r.furniturePx<12)?'不足 12 像素，建议近拍':'')
    choices.set(c.code,{pair,box:bounds,warn})
  }
  function analyse(){
    if(!plan)return
    const t=el.threshold.valueAsNumber
    if(!Number.isInteger(t)||t<1||t>180)return text('容差请输入 1 至 180 的整数。',true)
    const [y,b]=band
    checked.clear()
    for(const cell of plan.cells){
      if(choices.get(cell.code)?.pair?.[0].calibration.method==='box')continue
      try{
        const x=cell.left,pixels=raw.getImageData(x,y,cell.right-x,b-y)
        const found=JXSilhouette.fromCell(pixels,{tolerance:t,simplify:1.2})
        if(found.clipped)throw Error('轮廓触边，请手框或调整上下沿')
        const bounds=found.bounds.map((n,i)=>n+(i%2?y:x))
        const rings=found.contours.map(c=>({...c,points:c.points.map(([u,v])=>[u+x,v+y])}))
        setBox(cell,bounds,rings,found.warnings.join(' ')||(found.solids>1?'含多块轮廓，请核对':''))
      }catch(e){choices.set(cell.code,{warn:e.message})}
    }
    const n=[...choices.values()].filter(v=>v.pair).length
    text(n?'已分析 '+n+' 格。先核对型号、锚点和轮廓，再勾选保存。分割不准可限定上下沿或点「手框」。':'背景复杂或轮廓被截。请限定上下沿，或用「手框」标出清晰家具。',!n)
    list();draw()
  }
  function locate(p){
    if(!plan){
      if(!pins.length){pins.push(p);sync();draw();return}
      const next=RP.project(row(),targets(),pins[0],p,img,el.view.value)
      pins.push(p);plan=next
      const margin=el.view.value==='XY'?(row().row==='A'?8:16):10
      const ys=pins.map(p=>p[1]),below=el.view.value==='XY'?3:10
      band=[Math.max(0,Math.floor(Math.min(...ys)-margin*plan.pxPerM)),Math.min(img.height,Math.ceil(Math.max(...ys)+below*plan.pxPerM))]
      analyse();return
    }
    if(!action){
      const cell=plan.cells.find(c=>p[0]>=c.left&&p[0]<c.right)
      if(cell){focus=cell.code;list();draw();el.items.querySelector('[data-code="'+focus+'"]').scrollIntoView({block:'nearest'})}
      return
    }
    if(!first){first=p;sync();draw();return}
    if(action==='band'){
      if(p[1]-first[1]<6)throw Error('第二点应在第一点下方，至少相隔 6 像素。')
      band=[Math.floor(first[1]),Math.ceil(p[1])];action='';first=null;analyse();return
    }
    setBox(current(),[...first,...p],[],'')
    checked.delete(action);action='';first=null;text('外框已更新，请核对显示的尺寸后勾选。')
    list();draw()
  }
  canvas.onclick=e=>{
    const r=canvas.getBoundingClientRect()
    try{locate([(e.clientX-r.left)*img.width/r.width,(e.clientY-r.top)*img.height/r.height])}
    catch(err){first=null;sync();draw();text(err.message,true)}
  }
  el.file.onchange=async()=>{
    const f=el.file.files[0];el.file.value=''
    if(!f)return
    const n=++serial
    try{
      if(!/^image\/(png|jpeg|bmp|webp)$/.test(f.type))throw Error('请用 PNG、JPG、BMP 或 WebP 图片。')
      const bitmap=await createImageBitmap(f)
      if(n!==serial){bitmap.close();return}
      if(bitmap.width*bitmap.height>32000000){bitmap.close();throw Error('截图超过 3200 万像素，请先裁剪。')}
      original?.bitmap.close()
      original={name:f.name,bitmap}
      el.direction.value=corrected()?'forward':preferred
      orient()
    }catch(e){text('无法载入图片。'+e.message,true)}
  }
  el.zoom.onchange=draw
  el.row.onchange=()=>reset(false)
  el.view.onchange=()=>{
    preferred=defaultDirection()
    el.direction.value=corrected()?'forward':preferred
    orient()
  }
  el.direction.onchange=()=>{
    if(!corrected())preferred=el.direction.value
    orient()
  }
  el.again.onclick=()=>reset(true)
  el.saveWork.onclick=()=>{
    if(!img||!flipped())return
    const name=img.name
    src.toBlob(blob=>blob?save(name,blob):text('工作图导出失败，请重试。',true),'image/png')
  }
  el.run.onclick=analyse
  el.band.onclick=()=>{action='band';first=null;text('在画面中点击本排家具的上方与下方，排除远处背景和其他排。');sync();list()}
  el.cancel.onclick=()=>{action='';first=null;focus='';list();draw();text('已取消本次取点。')}
  el.mark.onclick=()=>{for(const [code,v] of choices)if(v.pair&&!v.warn)checked.add(code);list();draw()}
  el.commit.onclick=()=>{
    try{
      const n=JXMeasure.merge([...checked].flatMap(code=>choices.get(code).pair))
      checked.clear();refreshSaved();list();draw()
      text((n?'已保存 '+n+' 条轴向记录。':'所选记录已存在。')+(JXMeasure.storageWarning()||'可在家具总库导出备份。'))
    }catch(err){text(err.message,true)}
  }
  el.download.onclick=()=>{
    const data=Uint8Array.from(atob(kit.example.calibration.b64),c=>c.charCodeAt(0))
    if(JXScene.read(data,cal.name,lib).token!==cal.token)return text('校准文件核验失败。',true)
    save(cal.name,new Blob([data],{type:'application/octet-stream'}))
  }
  el.close.onclick=()=>dlg.close()
  el.compare.onclick=()=>{dlg.close();openSample('calibration',null,'returned')}
  el.show.onclick=()=>{dlg.close();openSample('calibration',el.row.value)}
  el.full.onclick=()=>{dlg.close();openSample('calibration')}
  el.backup.onclick=()=>{dlg.close();document.getElementById('vault').click()}
  dlg.querySelector('#batch').onclick=()=>{dlg.close();openSample('collection')}
  new ResizeObserver(draw).observe(el.stage)
  reset()
  return {open(){if(!dlg.open)dlg.showModal();refreshSaved();list();draw()}}
}
