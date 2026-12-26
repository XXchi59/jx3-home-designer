/* 历史只留独立蓝图字节，切换时重新校验。即使多次移动也不就地改动用户原件。 */
function makeEditor(lib,esc,showScene,run,preview){
  const $=id=>document.getElementById(id)
  let source=null,now=null,past=[],future=[],lastExport=null,notes=[],description=''
  const changed=()=>source?.token!==now?.token
  const unsaved=()=>changed()&&lastExport!==now?.token
  const draft=()=>Array.from(document.querySelectorAll('#editor input')).some(input=>input.valueAsNumber!==Number(input.defaultValue))
  function update(){
    $('history').hidden=!past.length&&!future.length&&!changed()
    $('undo').disabled=!past.length;$('redo').disabled=!future.length;$('revert').disabled=!changed()
    $('edcount').textContent=changed()?(unsaved()?'修改待另存':'已生成副本'):'原始状态'
    $('stateA').classList.toggle('dirty',changed())
    $('stateA').textContent=changed()?'编辑副本 · '+$('edcount').textContent:'原始蓝图'
    $('save').classList.toggle('primary',changed())
    $('report').classList.toggle('primary',!changed())
    $('save').textContent=changed()?'另存修改副本':'另存 A 蓝图'
  }
  function reset(scene){
    source=now=scene;lastExport=null;past=[];future=[];notes=[];description=''
    update()
  }
  const snapshot=id=>({bytes:now.bytes,id,notes})
  function limit(){
    const cap=Math.min(30,Math.max(1,Math.floor(48e6/now.bytes.byteLength)))
    if(past.length>cap)past.splice(0,past.length-cap)
  }
  function restore(from,to,msg){
    if(!from.length)return
    const state=from.at(-1),token=JXScene.fingerprint(state.bytes)
    const scene=token===source.token?source:JXScene.read(state.bytes,source.name,source.tag?
      {...lib,tags:{...lib.tags,[token]:source.tag}}:lib)
    from.pop();to.push(snapshot(state.id));now=scene;notes=state.notes;description=msg
    limit();update();showScene(now,state.id)
  }
  $('undo').onclick=()=>run(()=>restore(past,future,'已撤销上一步。'))
  $('redo').onclick=()=>run(()=>restore(future,past,'已恢复上一步。'))
  $('revert').onclick=()=>run(()=>{
    const id=past.at(-1)?.id
    past.push(snapshot(id));now=source;future=[];notes=[];description='已还原原始蓝图，可撤销。'
    limit();update();showScene(now,id)
  })
  window.addEventListener('beforeunload',e=>{if(unsaved()){e.preventDefault();e.returnValue=''}})
  const round=v=>+v.toFixed(6)
  function fields(name,values,labels){
    return '<div class="row">'+values.map((v,i)=>'<label class="'+(values.length===1?'full':'')+'">'+labels[i]+
      '<input required type="number" aria-label="'+name+' '+labels[i]+'" name="'+name+i+'" step="any" value="'+round(v)+'"></label>').join('')+'</div>'
  }
  function panel(item){
    const row=item?.before
    if(!row||row.kind!=='furniture')return '<h3>选择 A 中的家具或基座</h3><p>在视图或清单中选一件，修改位置、角度与可调整的倍率。B 独有的点位、结构、灯光和内建件只能查看。</p>'
    const info=lib.models[row.model],rule=info?.[8],xyz=rule?.mode==='xyz',uniform=rule?.mode==='uniform'
    const span=a=>a?.join('–')||'未知'
    const rotate=JXView3D.angles(row.quat),scales=uniform?[row.scale[0]]:row.scale
    const scale=(uniform||xyz)?'<div class="section">缩放倍率<small>'+(xyz?rule.axesXYZ.map(span).join(' / '):'等比 '+span(rule.range))+'</small></div>'+
      fields('scale',scales,xyz?'XYZ':['倍']):'<p>固定或未知倍率，保留 '+row.scale.map(round).join(' / ')+'。</p>'
    return '<div class="edit-panel"><h3>'+esc(row.name)+' <small>#'+row.id+'</small></h3>'+
      '<p>'+(row.parentId!=null?'已挂接至 #'+row.parentId+'，按场景坐标换算局部变换。':'移动和转动会带动挂接的子件。')+'</p>'+
      '<form id="editor"><div class="section">位置（米）<small>'+(now.tree.global?'宅地坐标':'局部蓝图坐标')+(row.parentId==null&&info?.[7]?' · Y '+span(info[7]):'')+'</small></div>'+
      fields('pos',row.pos,'XYZ')+'<div class="section">旋转（度）<small>Y 朝向 · YXZ 顺序</small></div>'+
      fields('rot',rotate,'XYZ')+'<div class="turns"><button type="button" data-turn="-90">朝向 −90°</button><button type="button" data-turn="90">朝向 +90°</button><button type="button" id="trial">预览试摆</button></div>'+scale+
      '<div class="cmd"><button type="submit" class="primary" id="applyEdit">应用修改</button><button type="reset">重填</button><button type="button" data-inspect>检查点位</button></div>'+
      '<p class="err" role="alert" hidden></p>'+
      '<div id="placement" aria-live="polite"></div>'+
      '<p class="out" role="status">'+esc(description)+'</p></form></div>'+
      (notes.length?'<div class="note">'+notes.map(esc).join('<br>')+'</div>':'<div class="fine">修改只影响内存中的 A 副本。保留原整宅头，不重算实际外框，请另存后在游戏核对。</div>')
  }
  function bind(item){
    const form=$('editor')
    if(!form)return
    form.onreset=()=>{form.querySelector('.err').hidden=true;preview(now,item,false)}
    const calculate=()=>{
      const row=item.before,change={id:row.id}
      const read=(name,arr)=>arr.map((v,i)=>{
        const input=form.elements[name+i]
        return input.valueAsNumber===Number(input.defaultValue)?v:input.valueAsNumber
      })
      const angles=JXView3D.angles(row.quat)
      const position=read('pos',row.pos),rotation=read('rot',angles)
      if(!JXScene.eq(row.pos,position))change.position=position
      if(!JXScene.eq(angles,rotation))change.quat=JXView3D.quaternion(rotation)
      if(form.elements.scale0){
        const scale=form.elements.scale1?read('scale',row.scale):Array(3).fill(read('scale',[row.scale[0]])[0])
        if(!JXScene.eq(row.scale,scale))change.scale=scale
      }
      return {row,change}
    }
    function trial(){
      const error=form.querySelector('.err')
      error.hidden=true
      try{
        if(!form.reportValidity())return
        const {change}=calculate()
        const next=Object.keys(change).length===1?now:JXEdit.edit(now,[change],lib).scene
        preview(next,item,next!==now)
      }catch(err){preview(now,item,false);error.textContent=err.message;error.hidden=false}
    }
    form.querySelector('#trial').onclick=trial
    for(const button of form.querySelectorAll('[data-turn]'))button.onclick=()=>{
      const field=form.elements.rot1
      field.value=round((field.valueAsNumber||0)+Number(button.dataset.turn))
      trial()
    }
    form.oninput=()=>{
      if(form.querySelector('#placement').dataset.trial)preview(now,item,false)
    }
    form.onsubmit=e=>{
      e.preventDefault()
      const {row,change}=calculate()
      run(()=>{
        if(item.before!==now.byId.get(row.id))return
        const error=form.querySelector('.err')
        error.hidden=true
        let result
        try{
          if(Object.keys(change).length===1)throw Error('当前各项均与原值一致。')
          result=JXEdit.edit(now,[change],lib)
          if(!result.changed.length)throw Error('改动小于文件能保留的精度。')
        }catch(err){error.textContent=err.message;error.hidden=false;error.scrollIntoView({block:'nearest'});return}
        past.push(snapshot(row.id));future=[];now=result.scene;notes=result.warnings
        description='已更新 #'+row.id+'，文件校验通过。'
        limit();update();showScene(now,row.id)
      })
    }
  }
  return {reset,changed,panel,bind,exported(){lastExport=now.token;update()},
    basement(current,result){
      if(current!==now)throw Error('原图已经切换，请重新打开地下室。')
      past.push(snapshot(null));future=[];now=result.scene
      notes=['已回读验证结构，导入游戏后仍需核对挂点和地表洞口。']
      description='地下室已更新 '+result.changed+' 个单元。'
      limit();update();showScene(now,null)
    },
    replace:()=>!(unsaved()||draft())||confirm('A 有尚未应用或另存的修改。放弃这些修改并打开其他蓝图？')}
}
