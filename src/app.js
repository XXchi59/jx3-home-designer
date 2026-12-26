(function(){
'use strict'
const $=id=>document.getElementById(id), S=JXScene, lib=KIT.lib
const esc=s=>String(s??'').replace(/[<>&"']/g,ch=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[ch]))
const fmt=n=>n.toLocaleString('en-US'), dec=n=>+n.toFixed(4), xyz=v=>v.map(dec).join(' / ')
const line=(label,value)=>'<div class="line"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>'
const note=message=>'<div class="note">'+esc(message)+'</div>'
const status=item=>item.flags.length?item.flags.map(k=>JXDiff.labels[k]).join('、'):B?'一致':'原始'
const main=item=>item.before||item.after
const options=arr=>arr.map(([key,text])=>'<option value="'+esc(key)+'">'+esc(text)+'</option>').join('')
const plan=makePlan($('plan'),lib,choose)
const vault=makeVault(KIT,save),picks=new Set()
JXMeasure.loadBuiltins(KIT.measurements??[])
if(KIT.groups?.length)JXGroups.merge(KIT.groups)
const editor=makeEditor(lib,esc,(scene,id)=>set(scene,B,{id}),run,trialPlacement)
lib.targetCodes=Object.fromEntries(lib.calibration.targets.map(t=>[t.model,t.code]))
const rowPanel=makeRowPanel(KIT,save,(n,row,compare)=>run(()=>{
  if(set(sample(n),compare==null?null:sample(compare))){
    if(row){$('area').value=row+' 排';$('level').value='全部楼层';$('kind').value='batchItems';filter()}
    else selectFilter('batchItems')
  }
}))
const modeling=()=>$('dimensions').value==='model'
function resolveGeometry(){
  const prior=JXPreview.resolveAll(lib.geometry,records)
  return modeling()?JXDesign.combine(prior,lib.design):prior
}
let records=JXMeasure.records(),geometry=resolveGeometry(),space=null
let trialScene=null,trialItem=null
const per=18
let A=null,B=null,D=null,tab='diff',plane='3d',selection=null,items=[],shown=[],page=0,target='A',busy=false
function save(name,blob){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
const filename=()=>A.name.replace(/\.blueprintx(16)?$/i,'').slice(0,70)
function openDialog(content){
  $('content').innerHTML=content
  $('modal').showModal()
}
function showHelp(){
  openDialog('<h2>使用蓝图工坊</h2>'+
    '<p>制作者　唯我独尊-月深</p>'+
    '<p><b>从《雾隐渡·万棺树·百米内》开始</b><br>点「万棺树示例」打开原图。在点位清单搜 #6338，可单看 58 口「一统志」。清空搜索回到全景，切到「地下」查看渊底。要体验两份文件的核对，可用「校准样例」。</p>'+
    '<p><b>1　核对原图与回导</b><br>点 A 或拖入一份 .blueprintx / .blueprintx16，B 选同一地块重新导出的文件。更换 A 会清空 B。支持当前已验证的 v7 布局，未知节点将提示错误，原文件不变。</p>'+
    '<p><b>2　定位问题</b><br>用楼层、场景、清单筛选点位，滚轮缩放，拖动平移。点击圆点或表格行查看坐标和挂接关系。图上采用 A 的位置，新增显示在 B 的位置。内置样例按校准排号标注，导入的普通蓝图按高度近似分层。</p>'+
    '<p><b>3　核对精度</b><br>默认位置容差 1 厘米，朝向 0.1°，倍率 0.001。实例重编号单列。重复家具、远距离移动或更换地块可能造成误配，需复核。整宅坐标相对宅地根节点，原始字节审计与坐标比对分开。</p>'+
    '<p><b>4　测量家具</b><br>选一个家具点位后点“截图测量”，标出已知长度与目标物的两个端点。图鉴汇总你的截图测量记录。请导出 JSON 备份，尤其在换电脑、换浏览器或移动本页面前。</p>'+
    '<p><b>5　积累资料</b><br>在“批量校准”里点“核对第四轮回导”可对照校准蓝图与游戏导出。外形尺寸仍需截图，按两端标尺可一次估测一排。勾选原图家具后点“记录组合”可保留嵌套、旋转和用途。“家具总库”可一起备份截图标注和组合。</p>'+
    '<p><b>6　模型与轮廓</b><br>默认按编辑器模型预排。请保留同级「models/packs」文件夹。三维图按需加载无贴图的静态网格，大场景先画半透明外框，选中可载入细节。拖动旋转，右键平移，滚轮缩放。点击选件，双击聚焦。二维图显示正交投影，遇到倾斜或缺轮廓的物件用虚线标出旋转外框。切换「原库参考」可对照旧几何与截图。</p>'+
    '<p><b>7　编辑副本</b><br>选中 A 的家具后切到“编辑”，修改位置、旋转和可用倍率，点“应用修改”。挂件保持原父级，子件随父级移动和旋转。支持撤销、重做、还原。另存后请在游戏空白设计场验证，原始文件保持不变。未另存的修改会在关闭时丢失。</p>'+
    '<p><b>8　尺寸与重叠</b><br>编辑器模型暂将局部原点对齐摆放点。编辑时点「预览试摆」检查旋转、占地与外框相交，粉色为当前视图中的候选，橙色为选中件。只有「应用修改」才会写入工作副本。点位检查会列出相交家具。门洞、拼接或树冠重叠均需结合实景判断，不能据此确定碰撞或通行。</p>'+
    '<p><b>9　地下室施工</b><br>载入整宅，点「地下室施工」。选择规格和施工层，点格或填写起点坐标。首层保留入口，向下或沿相邻格扩建。回填会检查是否切断通路，有挂件的挂面暂不改动。用「3D 剖面」查看当前层，勾选「显示地下家具」可按高度查看现有家具灰模。剖面只改变预览。应用到工作副本后另存，洞口、挂接和通行需进游戏核验。</p>'+
    '<p><b>10　数据范围</b><br>JSON 为当前全量报告，CSV 导出当前筛选。图鉴来自剑网3魔盒。页面不会上传文件，进入外部图鉴详情时才会访问网站。</p>')
}
function failure(e){$('error').hidden=false;$('error').textContent='未能载入，当前内容保持不变。'+e.message}
async function run(fn){
  if(busy)return
  busy=true;$('busy').hidden=false;$('error').hidden=true
  try{await new Promise(resolve=>setTimeout(resolve,30));await fn()}catch(e){console.warn(e);failure(e)}
  finally{busy=false;$('busy').hidden=true}
}
function sample(n){
  const f=KIT.example[n]
  return S.read(Uint8Array.from(atob(f.b64),c=>c.charCodeAt(0)),f.name,lib)
}
function set(a,b,editing=null){
  const replace=a!==A&&!editing
  if(replace&&A&&!editor.replace())return
  const result=b?S.compare(a,b):null
  const beforeMap=new Map(),extra=[]
  if(result)for(const x of result.changes){if(x.before)beforeMap.set(x.before.id,x);else extra.push(x)}
  const list=a.rows.map(before=>beforeMap.get(before.id)||{before,after:b?.byId.get(before.id)||null,flags:[]}).concat(extra)
  A=a;B=b;D=result;items=list;selection=null
  if(replace){editor.reset(A);picks.clear();refreshPicks()}
  lib.activeModels=new Set(A.rows.filter(r=>['furniture','structure'].includes(r.kind)).map(r=>r.model))
  if(editing){
    const id=editing.id
    tab=id==null?'info':'edit'
    filter(true)
    if(id!=null&&!shown.some(it=>it.before?.id===id))selectFilter('batchItems')
    const edited=id==null?null:shown.find(it=>it.before?.id===id)
    if(edited){choose(edited,false,'edit');view().ensureVisible()}
    return
  }
  $('nameA').textContent=A.name;$('nameB').textContent=B?.name||'拖入另一份蓝图进行核对'
  $('nameA').title=A.name;$('nameB').title=B?.name||''
  $('clearB').hidden=!B
  $('area').hidden=true;$('level').value=A.tag?.region||A.tag?.demo?'地表':'全部楼层'
  const scenes=[...new Set(A.rows.map(r=>r.area).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'zh-Hans-CN'))
  $('area').innerHTML=options([['','全部场景'],...scenes.map(name=>[name,name])])
  $('area').hidden=!scenes.length
  const filters=[['furniture','家具点位'],['base','基座'],['structure','结构'],['light','灯光节点'],['part','内建件'],['all','所有实例']]
  filters.push(['batchItems','家具与基座'])
  if(B)filters.push(['issues','摆放差异及增减'],...Object.entries(JXDiff.labels))
  $('kind').innerHTML=options(filters)
  $('search').value='';active('plane',plane)
  if(D&&(D.stats.changed+D.stats.added+D.stats.removed)>0){$('level').value='全部楼层';$('kind').value='issues'}
  $('land').textContent=A.tree.global?A.tree.dimensions.map(dec).join(' × ')+' m':'局部蓝图'
  $('report').textContent=B?'导出核对报告':'导出明细 JSON'
  $('maptitle').textContent=A.tree.global?'宅地布点':'局部布点'
  tab=B?'diff':'info';filter()
  return true
}
function active(id,val){for(const el of $(id).querySelectorAll('button'))el.classList.toggle('on',el.dataset.value===val)}
function filter(retain=false){
  trialScene=trialItem=null
  const level=$('level').value,scene=$('area').value,kind=$('kind').value,q=$('search').value.toLowerCase().trim()
  shown=items.filter(it=>{
    const r=main(it)
    if(scene&&r.area!==scene)return false
    if(level!=='全部楼层'&&r.level!==level)return false
    if(kind==='batchItems'){if(r.kind!=='furniture')return false}
    else if(kind==='issues'){if(!it.flags.some(k=>k!=='renumbered'))return false}
    else if(kind!=='all'&&r.category!==kind&&!it.flags.includes(kind))return false
    if(/^#\d+$/.test(q))return r.model===Number(q.slice(1))
    return !q||[r.name,r.model,r.role,r.area,r.group,it.before?.id,it.after?.id].join(' ').toLowerCase().includes(q)
  })
  selection=null;page=0
  $('focus').hidden=true;$('zoomSelection').disabled=true
  drawMap(retain===true)
  renderTable();renderPanel()
}
function unavailable(message){
  plane='xz';$('fallback').textContent=message;$('fallback').hidden=false
  $('plane').querySelector('[data-value="3d"]').disabled=true
  drawMap(false)
}
function drawMap(retain=false){
  const three=plane==='3d',area=$('area').value
  const display=trialScene?shown.map(it=>it.before?{...it,original:it,before:trialScene.byId.get(it.before.id)}:it):shown
  trialItem=trialScene?display.find(it=>it.original===selection):null
  active('plane',plane)
  $('plan').hidden=$('legend2').hidden=three
  $('space').hidden=$('legend3').hidden=$('compass').hidden=!three
  $('modelhint').hidden=!three||!!selection
  $('hover').hidden=$('ring').hidden=$('empty3').hidden=true
  $('palette').hidden=!$('quality').checked
  $('pathlabel').hidden=!A.tag?.region||plane!=='xz'||!!area
  if(three){
    try{
      space??=JXView3D.make($('space'),choose,unavailable)
      space.update(display,lib,geometry,records,retain)
    }catch(e){console.warn(e);unavailable('当前浏览器无法显示 WebGL 2，已切换俯视。仍可编辑和另存。');return}
  }else plan.update(display,{plane,geometry:modeling()?geometry:null,level:$('level').value,known:!!A.tag?.region,routes:$('routes').checked,focused:!!area||!!$('search').value,retain})
  if(selection)highlight(false)
}
const view=()=>plane==='3d'?space:plan
function highlight(center){
  const item=trialItem||selection,scene=trialScene||A
  const hits=item?.before&&$('showOverlap').checked?JXReview.nearby(scene,item.before.id,geometry,modeling()).hits:[]
  view().select(item,center,hits)
}
function occupancy(scene,row,trial){
  const b=JXDesign.limits(row,geometry[row.model],scene.tree.global?scene.tree.dimensions:null)
  const title=trial?'<strong>试摆中 · 尚未应用</strong>':''
  if(!b)return title+'<span>缺少可靠的预排外框</span>'
  const check=JXReview.nearby(scene,row.id,geometry,modeling())
  const overflow=b.excess?.some(n=>n>.001)
  const {f,dim}=JXModelCard
  const plant=geometry[row.model]?.modelData?.plant
  return title+'<span>缩放后　'+dim(b.size)+'</span><span>占地宽 × 深　'+f(b.span[0])+' × '+f(b.span[2])+' m</span>'+
    (plant?'<small>'+(plant.check?'边界待复核。':'')+'占地含枝叶面片，允许有意重叠。</small>':'')+
    '<span>高度范围　'+f(b.min[1])+' 至 '+f(b.max[1])+' m</span>'+
    (overflow?'<b>外框超出地界　X '+f(b.excess[0])+' / Z '+f(b.excess[1])+' m</b>':'')+
    '<span>旋转外框重叠　'+(check.tested?check.hits.length+' 处':'资料不足')+'</span>'+
    (check.hits.length?'<small>'+check.hits.slice(0,4).map(id=>esc(scene.byId.get(id).name)+' #'+id).join('、')+(check.hits.length>4?' 等':'')+'</small>':'')+
    '<small>'+(modeling()?'按模型原点对齐，':'')+'仅供预排，未验证碰撞。</small>'
}
function trialPlacement(scene,item,trial){
  if(!item?.before||item!==selection||!$('placement'))return
  const previous=trialScene
  trialScene=trial?scene:null
  const row=scene.byId.get(item.before.id)
  $('placement').innerHTML=occupancy(scene,row,trial)
  $('placement').dataset.trial=trial?'yes':''
  $('focus').textContent=(trial?'试摆 · ':'')+row.name+'　'+xyz(row.pos)+' m'
  if(previous||trial){drawMap(true);view().ensureVisible()}
}
function selectFilter(key){
  $('level').value='全部楼层';$('area').value='';$('search').value='';$('kind').value=key;filter()
}
function choose(it,center=false,destination='inspect'){
  it=it.original||it
  if(trialScene){trialScene=trialItem=null;drawMap(true)}
  selection=it;tab=destination;page=Math.max(0,Math.floor(shown.indexOf(it)/per));renderTable();renderPanel()
  highlight(center)
  const r=main(it)
  $('zoomSelection').disabled=false;$('modelhint').hidden=true
  $('focus').hidden=false;$('focus').textContent=r.name+'　'+xyz(r.pos)+' m'
}
function renderTable(){
  const start=page*per
  $('total').textContent=fmt(shown.length)+' 条'
  $('body').innerHTML=shown.slice(start,start+per).map((it,i)=>{
    const r=main(it),ids=B?(it.before?.id??'—')+' → '+(it.after?.id??'—'):r.id
    const tick=it.before?.kind==='furniture'?'<input aria-label="勾选 '+r.id+'" type="checkbox" data-pick="'+r.id+'" '+(picks.has(r.id)?'checked':'')+'> ':''
    return '<tr tabindex="0" data-i="'+(start+i)+'" class="'+(selection===it?'chosen':'')+'"><td>'+tick+esc(r.name)+'</td><td>'+esc([r.area,r.role].filter(Boolean).join(' · ')||r.group||S.kinds[r.category])+
     '</td><td>'+(r.model??'—')+'</td><td>'+ids+'</td><td>'+xyz(r.pos)+'</td><td>'+(new Set(r.scale).size===1?dec(r.scale[0]):xyz(r.scale))+
     '</td><td class="'+(it.flags.some(k=>k!=='renumbered')?'warn':'')+'">'+esc(status(it))+'</td></tr>'
  }).join('')||'<tr><td colspan="7">没有符合条件的记录。可切换楼层或清除筛选。</td></tr>'
  $('prev').disabled=page<=0;$('next').disabled=start+per>=shown.length;$('page').textContent=(page+1)+' / '+Math.max(1,Math.ceil(shown.length/per))
  $('export').disabled=!shown.length
}
function metric(label,n,key){
  return '<button data-filter="'+key+'"><b>'+fmt(n)+'</b><small>'+esc(label)+'</small></button>'
}
function previewInfo(it,r){
  if(modeling()&&r.type===9&&lib.basement[r.model]&&r.connections<=127){
    const spec=lib.basement[r.model],a=JXBasement.surfaces(spec,r.connections,JXBasement.angle(r.quat))
    const faces=JXBasement.names.filter((_,i)=>r.connections&(1<<i))
    const openings=faces.concat(r.connections&64?['地表入口']:[])
    return line('单元规格',spec.size+' m')+line('形态 / 网格转角',a.letter+' / '+a.turn*90+'°')+
      line('相通方向',openings.join('、')||'无')+line('地板 / 顶板',(a.floor?'有':'无')+' / '+(a.roof?'有':'无'))+
      line('地板挂面',a.floor?'编号 '+a.slots[4]:'无地板')+
      note(a.index?'点「地下室施工」可查看这一层的剖面。':'该格六面相通，不绘制封闭外框。')
  }
  const g=geometry[r.model],form=JXPreview.proxy(r,g)
  if(!g||!['structure','furniture'].includes(r.kind))return ''
  const refs=g.size.map((v,i)=>Number.isFinite(v)?dec(v*r.scale[i]):'—').join(' × ')
  let out=line('参考宽 × 高 × 深',refs+' m')+line('尺寸依据',g.source)
  if(g.conflict)out+=note('尺寸来源有冲突，建议复核。此件不参与外框重叠初筛。')
  if(form.shape==='point')out+='<p class="fine">当前只显示点位。笔刷、特效及关联待核的部件不作为实体预排。</p>'
  else if(form.provisional)out+='<p class="fine">暂按模型原点对齐，游戏锚点待核。</p>'
  else if(form.fallback)out+='<p class="fine">部分中心偏移未知，预览时缺失的水平轴暂取中心，高度轴暂按底面放置。</p>'
  const paths=JXPreview.traces(r,records,lib.models[r.model]?.[8])
  if(paths.paths.length)out+='<p class="fine">3D 标注 '+paths.paths.length+' 处　紫色截图外框 · 绿色外形 · 蓝色开口 · 橙色拼接。线条按截图视角投影在锚点平面。</p>'
  if(paths.omitted)out+='<p class="fine">'+paths.omitted+' 处轮廓缺视角、锚点或统一倍率，已保留但未投影。</p>'
  const model=lib.design[r.model]
  if(model)out+=JXModelCard.strip(model,r.model,r.scale)
  if(!it.before||r.kind!=='furniture'||r.category==='base')return out
  const check=JXReview.nearby(A,r.id,geometry,modeling())
  const box=JXDesign.limits(r,g,A.tree.global?A.tree.dimensions:null)
  if(box)out+=line('占地宽 × 深',dec(box.span[0])+' × '+dec(box.span[2])+' m')+line('高度范围',dec(box.min[1])+' 至 '+dec(box.max[1])+' m')+
    (box.excess?.some(n=>n>.001)?note('参考外框越过宅地边界，请复核。'):'')
  return out+'<details id="review"><summary>外框重叠参考　'+(check.tested?fmt(check.hits.length)+' 处':'资料不足')+'</summary>'+
    '<p>全图比较 '+fmt(check.tested)+' 件，跳过 '+fmt(check.skipped)+' 个实例。跳过父子挂接、基座、特效、零厚度和无可用外框的物件。相切与 1 毫米内误差忽略。粉色表示当前视图中的重叠候选。</p>'+
    '<p>门洞、拼接、嵌套可能有意重叠。此处仅比较旋转外框，未判断碰撞或可通行性。</p>'+
    '<div class="related">'+check.hits.map(id=>'<button data-related-id="'+id+'">'+esc(A.byId.get(id).name)+' #'+id+'</button>').join('')+'</div></details>'
}
function renderPanel(){
  if(trialScene){trialScene=trialItem=null;drawMap(true);if(selection){view().ensureVisible();const row=main(selection);$('focus').textContent=row.name+'　'+xyz(row.pos)+' m'}}
  active('tabs',tab)
  let body=''
  if(tab==='diff'){
    if(!D)body=A.tag?.pack?'<h3>首轮采集样例</h3><p>136 款家具、9 款基座均已回导入库。这里保留当时的采集布局，供浏览、编辑和对照。</p>':'<h3>等待对照蓝图</h3><p>将另一份蓝图拖到上方 B 区域。核对结果会把模型增减、摆放变化与实例重编号分开。</p>'
    else {
      const s=D.stats,r=D.raw,total=s.changed+s.removed+s.added
      const title=D.warnings.length?'需核对对照范围':r.exact?'两份文件逐字节一致':total?'发现 '+fmt(total)+' 条摆放差异或增减':'未发现摆放差异'
      body='<h3>'+title+'</h3><p>共核对 '+fmt(A.rows.length)+' 个原始实例。含基座、结构、内建件及灯光。点击数字筛选全宅。</p>'+
        '<div class="metrics">'+metric('摆放变化',s.changed,'issues')+metric('缺失',s.removed,'removed')+metric('新增',s.added,'added')+'</div>'+
        '<div class="line"><span>实例重编号</span><button data-filter="renumbered">'+fmt(s.renumbered)+' 个　›</button></div>'+
        line('位置 / 朝向 / 缩放',[s.moved,s.rotated,s.scaled].map(fmt).join(' / '))+
        line('挂接 / 结构连接',fmt(s.attachment)+' / '+fmt(s.connections))+
        line('原始节点',r.sameLayout?fmt(r.paired)+' 个逐项对应':'布局不同，未按序比对')+
        (r.sameLayout?line('变换原值不同',fmt(r.rawTransforms)+' 个节点'):'')+
        line('整宅头字段',[r.bounds?'范围':'',r.nextId?'下一编号':'',r.header?'其他字段':'',r.root?'根变换':''].filter(Boolean).join('、')||'一致')+
        D.warnings.map(note).join('')+
        (r.opaqueLights?note(fmt(r.opaqueLights)+' 个灯光节点除编号外仍有字段变化，含义待核实。不能由此判断实景亮度。'):'')+
        (r.other?note(fmt(r.other)+' 个其他节点的原始头字段不同。'):'')+
        (!total&&!r.opaqueLights&&!r.other?note('本次仅检查蓝图数据。画面可见性、穿插和人物通行需要游戏实测。'):'')
    }
  }else if(tab==='info'){
    const t=A.tree,c=A.counts
    body='<h3>'+(A.tag?.demo?'雾隐渡 · 万棺树':'A · '+(t.global?'整宅蓝图':'局部蓝图')+'　v'+t.version)+'</h3>'+
      (A.tag?.demo?'<p>枯枝悬棺，树根入渊。点位清单搜索 #6338 可单看「一统志」，切换到地下可看渊底。</p>':'')+
      '<p>'+(editor.changed()?'编辑副本已重新编码并通过校验。':'文件尾校验通过，重新编码与原文件逐字节一致。')+'</p>'+
      '<div class="metrics">'+metric('家具',c.furniture,'furniture')+metric('基座',c.base,'base')+metric('结构',c.structure,'structure')+'</div>'+
      line('家具种类',fmt(A.models))+line('内建件 / 灯光',fmt(c.part)+' / '+fmt(c.light))+line('节点 / 实例',fmt(t.nodeCount)+' / '+fmt(A.rows.length))+
      line('文件大小',fmt(A.bytes.length)+' 字节')+line('已命名场景',$('area').options.length>1?$('area').options.length-1:'未关联场景记录')+
      line('编辑器模型资料',fmt(lib.designStats.total)+' 个编号')+line('含三视图',fmt(lib.designStats.diagrams)+' 款')+
      note('家具、基座和结构分别计数。编辑器外框按模型原点预排，锚点与通行需在游戏内核对。')
  }else if(tab==='edit'){
    body=editor.panel(selection)
  }else if(!selection){
    body='<h3>选择一个点位</h3><p>点击左侧布点图或下方清单，查看家具信息、挂接关系和两份蓝图中的位置。支持把对应模型号和倍率带入截图测量。</p>'+note('缩放布点图可分开相邻的点。完全重合的点位可以在清单中分别选中。')
  }else{
    const it=selection,r=main(it),j=lib.models[r.model]
    const valid=j&&!['part','light'].includes(r.category)
    const m=JXMeasure.records().filter(t=>t.model===r.model)
    body='<div class="lead"><h3>'+esc(r.name)+'</h3>'+(it.before?.kind==='furniture'?'<button data-edit class="primary">编辑此件</button>':'')+'</div><p>'+esc([r.area,r.role].filter(Boolean).join(' · ')||S.kinds[r.category])+'　'+esc(status(it))+'</p><hr>'+
      line('模型 / 实例',String(r.model??'—')+' / '+(it.before?.id??'—')+(B?' → '+(it.after?.id??'—'):''))+
      (it.before?line('A 坐标（米）',xyz(it.before.pos)):'')+(it.after?line('B 坐标（米）',xyz(it.after.pos)):'')+
      line('当前倍率',xyz(r.scale))+line('上级 / 挂点',r.parentId==null?'无':r.parentId+' '+r.socket)+
      (r.parentId!=null?line('局部位移（米）',xyz(r.local)):'')+
      (it.distance!=null?line('位移 / 转角',dec(it.distance)+' m / '+dec(it.angle)+'°'):'')+
      (r.connections!=null?line('连接值',r.connections):'')+
      (valid?line('截图测量',m.length+' 次')+'<div class="fast"><button data-detail>查图鉴</button> <button data-measure>测量此件</button><button data-near>聚焦此件</button></div><hr>':'')+
      previewInfo(it,r)+
      (r.kind==='light'?note('灯光位置取父件参考点，未独立解读光效参数。'):'')
  }
  if(A.tag?.pack&&B&&tab==='diff'){
    const ids=new Set(B.rows.filter(r=>r.kind==='furniture').map(r=>r.model))
    const missing=KIT.packPlan.filter(r=>!ids.has(r.model)),plus=KIT.missing.filter(r=>ids.has(r.model))
    body=note(A.token===B.token?'B 和输入文件完全一样，无法区分是否由游戏重新导出。':'本批在 B 中出现 '+(145-missing.length)+' / 145 款，手补 '+plus.length+' / 6 款。'+(KIT.sources.some(s=>s.token===B.token)?'该来源已在总库中。':'新回导可在家具总库中采集。'))+body
  }
  if(tab==='diff'&&A.token===lib.calibration.token&&B?.tag?.calibration&&A.token!==B.token){
    const {targets,rulers}=lib.calibration
    body=note('第四轮校准 · '+targets.length+' 款目标、'+rulers.length+' 件标尺。A 排 14 款墙在截图中可见，预排宽约 2 米、高约 5 米。其余外形尺寸仍需截图估测。')+body
  }
  $('panel').innerHTML=body;$('panel').scrollTop=0
  if(tab==='edit'){editor.bind(selection);trialPlacement(A,selection,false)}
}
function measure(){const r=selection&&main(selection);JXMeasure.open(lib,r?.kind==='furniture'?r:null)}
$('panel').onclick=e=>{
  const b=e.target.closest('button')
  if(!b)return
  if(b.dataset.modelCard)JXModelCard.open(lib,+b.dataset.modelCard,main(selection).scale)
  if(b.dataset.filter)selectFilter(b.dataset.filter)
  if(b.hasAttribute('data-edit')){tab='edit';renderPanel()}
  if(b.hasAttribute('data-inspect')){tab='inspect';renderPanel()}
  if(b.hasAttribute('data-near'))view().focus()
  if(b.dataset.relatedId){
    const id=Number(b.dataset.relatedId)
    if(!shown.some(it=>it.before?.id===id))selectFilter('batchItems')
    const hit=shown.find(it=>it.before?.id===id)
    if(hit)choose(hit,true)
  }
  if(b.hasAttribute('data-detail'))JXCatalog.open(lib,main(selection).model)
  if(b.hasAttribute('data-measure'))JXMeasure.open(lib,main(selection))
}
function load(side,file){
  if(!file)return
  run(async()=>{
    if(file.size>JXCodec.MAX_BYTES)throw Error('目前最多读取 32 MB。')
    const input=S.read(new Uint8Array(await file.arrayBuffer()),file.name,lib)
    if(side==='A')set(input,null);else set(A,input)
  })
}
for(const side of ['A','B']){
  $('load'+side).onclick=()=>{target=side;$('picker').click()}
  const slot=$('slot'+side)
  slot.ondragover=e=>{e.preventDefault();slot.classList.add('drag')}
  slot.ondragleave=()=>slot.classList.remove('drag')
  slot.ondrop=e=>{e.preventDefault();slot.classList.remove('drag');load(side,e.dataTransfer.files[0])}
}
$('picker').onchange=e=>{load(target,e.target.files[0]);e.target.value=''}
$('clearB').onclick=()=>run(()=>set(A,null))
$('reset').onclick=()=>run(()=>set(sample('calibration'),sample('returned')))
$('treeDemo').onclick=()=>run(()=>set(sample('tree'),null))
$('rowPhoto').onclick=()=>rowPanel.open()
$('vault').onclick=()=>vault.open()
function refreshPicks(){
  $('bundle').textContent='记录组合'+(picks.size?' ('+picks.size+')':'')
  $('unpick').hidden=!picks.size
}
$('groups').onclick=$('bundle').onclick=()=>JXGroups.open(picks.size?S.members(A,picks):[],{name:A.name,token:A.token})
$('unpick').onclick=()=>{picks.clear();refreshPicks();renderTable()}
$('measure').onclick=measure;$('catalog').onclick=()=>JXCatalog.open(lib,null)
window.addEventListener('jxmeasurechange',()=>{
  records=JXMeasure.records();geometry=resolveGeometry()
  if(A){drawMap(true);renderPanel()}
})
window.addEventListener('jxfindmodel',e=>{
  $('level').value='全部楼层';$('area').value='';$('kind').value='all';$('search').value='#'+e.detail.model;filter()
  const first=shown.find(it=>it.before?.model===e.detail.model)
  if(first)choose(first,shown.length===1)
  document.querySelector('.workspace').scrollIntoView({block:'nearest'})
})
$('tabs').onclick=e=>{if(e.target.dataset.value){tab=e.target.dataset.value;renderPanel()}}
$('plane').onclick=e=>{if(e.target.dataset.value&&A){plane=e.target.dataset.value;drawMap()}}
$('fullMeshes').onchange=$('quality').onchange=$('markers').onchange=()=>drawMap(true)
$('dimensions').onchange=()=>{
  geometry=resolveGeometry();drawMap(true)
  if(tab==='edit'&&selection&&$('placement')){
    const scene=trialScene||A
    $('placement').innerHTML=occupancy(scene,scene.byId.get(selection.before.id),!!trialScene)
  }else renderPanel()
}
$('showOverlap').onchange=()=>{if(selection)highlight(false)}
$('fit').onclick=()=>view()?.fit();$('plus').onclick=()=>view()?.zoom(1.4);$('minus').onclick=()=>view()?.zoom(1/1.4)
$('zoomSelection').onclick=()=>view()?.focus()
$('level').onchange=()=>{$('area').value='';filter()}
$('area').onchange=()=>{$('level').value='全部楼层';filter()}
$('kind').onchange=filter;$('search').oninput=filter;$('routes').onchange=filter
$('body').onclick=e=>{
  if(e.target.dataset.pick){const id=+e.target.dataset.pick;if(e.target.checked)picks.add(id);else picks.delete(id);refreshPicks();return}
  const tr=e.target.closest('tr[data-i]');if(tr){choose(shown[+tr.dataset.i],true);document.querySelector('.workspace').scrollIntoView({block:'nearest'})}
}
$('body').onkeydown=e=>{if(e.key==='Enter')e.target.click()}
$('prev').onclick=()=>{page--;renderTable()};$('next').onclick=()=>{page++;renderTable()}
$('save').onclick=()=>run(()=>{
  const encoded=JXCodec.serialize(A.tree)
  if(!S.eq(encoded,A.bytes))throw Error('复核失败，已取消下载。')
  save(filename()+(editor.changed()?'-修改副本.':'-无损副本.')+(/\.blueprintx$/i.test(A.name)?'blueprintx':'blueprintx16'),new Blob([encoded],{type:'application/octet-stream'}))
  editor.exported()
})
$('report').onclick=()=>run(()=>save(filename()+'-核对.json',new Blob([JSON.stringify(S.report(A,B,D))],{type:'application/json'})))
$('export').onclick=()=>run(()=>save(filename()+'-筛选点位.csv',new Blob([S.csv(shown)],{type:'text/csv;charset=utf-8'})))
$('help').onclick=showHelp;$('cancel').onclick=()=>$('modal').close()
$('basementOpen').onclick=()=>{
  if(!A||busy)return
  const src=A
  try{
    openBasement(src,lib,selection?.before,result=>{
      $('level').value='地下';$('kind').value='structure';$('search').value='';$('area').value=''
      $('dimensions').value='model';geometry=resolveGeometry()
      editor.basement(src,result)
      tab='info';filter()
    })
  }catch(e){failure(e)}
}
$('treeDemo').click()
})()
