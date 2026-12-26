function makeVault(kit,save){
  const store=new Map(kit.sources.map(s=>[s.token,s])),L=JXLibrary,lib=kit.lib
  const inputSample=token=>lib.inputTokens.includes(token)
  const {targets,rulers}=lib.calibration
  const returned=[...targets,...rulers].filter(t=>lib.evidence[t.model]?.batch04?.codes.includes(t.code))
  const planned=targets.length+rulers.length,complete=returned.length===planned
  const dlg=document.createElement('dialog')
  dlg.className='vault'
  dlg.innerHTML='<div class="vrow"><h2>家具总库</h2><button class="vclose">关闭</button></div>'+
    '<p>原始样件、回导观察和截图估测各自保留。加入新文件不会覆盖原始档案。</p>'+
    '<div class="metrics"></div><div class="vrow vbuttons"><button class="primary" data-v="add">批量采集蓝图</button><button data-v="backup">导出总库</button><button data-v="restore">合并总库</button><button data-v="missing">导出待补清单</button></div>'+
    '<input hidden type="file" multiple data-v="files" accept=".blueprintx16,.blueprintx"><input hidden type="file" data-v="json" accept=".json">'+
    '<p class="state" role="status"></p><p class="counts"></p><p data-v="batch04"></p><p class="next"></p><div class="vtable"><table><thead><tr><th>蓝图来源 · 按新增覆盖量排序</th><th>型号</th><th>新覆盖</th><th>累计</th></tr></thead><tbody></tbody></table></div>'+
    '<div class="note">型号按模型号去重，含基座。来源出现记录不等于可复用样件。内置样件另有历史来源，缺独立样件的清单含部分特殊类别，不一定都能单独摆放。导出总库可在其他设备合并新采集、截图标注及组合笔记。</div>'
  document.body.appendChild(dlg)
  const $=q=>dlg.querySelector(q),v=key=>$('[data-v="'+key+'"]')
  let db=null,warning='',busy=false,base=null
  const note=s=>$('.state').textContent=s+(warning?'\n'+warning:'')
  const ready=new Promise(resolve=>{
    try{
      const req=indexedDB.open('jx3-home-sources-v1',1)
      req.onupgradeneeded=()=>req.result.createObjectStore('saved',{keyPath:'token'})
      req.onerror=req.onblocked=()=>{warning='无法使用浏览器存储，请导出总库另存。';resolve()}
      req.onsuccess=()=>{
        db=req.result
        const read=db.transaction('saved').objectStore('saved').getAll()
        read.onsuccess=()=>{try{for(const s of read.result){L.validate(s);if(!store.has(s.token)&&!inputSample(s.token))store.set(s.token,s)}}catch{warning='存储中有来源无法读取，请用备份恢复。'}resolve()}
        read.onerror=req.onerror
      }
    }catch{warning='浏览器未启用本地存储，请导出总库另存。';resolve()}
  })
  async function append(rows){
    const add=[]
    for(const s of rows)if(!store.has(s.token)){store.set(s.token,s);add.push(s)}
    if(db&&add.length)await new Promise(resolve=>{
      try{
        const tx=db.transaction('saved','readwrite'),bucket=tx.objectStore('saved')
        for(const s of add)bucket.put(s)
        tx.oncomplete=()=>resolve()
        tx.onerror=tx.onabort=()=>{warning='无法持久保存来源，请导出总库另存。';resolve()}
      }catch{warning='本次仅在页面内保留，请导出总库另存。';resolve()}
    })
    return add.length
  }
  const index=()=>L.index(lib,[...store.values()],JXMeasure.records())
  function render(){
    const i=index(),c=i.coverage
    $('.metrics').replaceChildren()
    for(const [n,text] of [[c.catalog,'图鉴款数'],[c.standalone,'原始独立样件'],[c.observedFurniture,'来源覆盖型号']]){
      const d=document.createElement('div'),b=document.createElement('b'),s=document.createElement('small')
      b.textContent=n.toLocaleString('zh-CN');s.textContent=text;d.append(b,s);$('.metrics').append(d)
    }
    $('.counts').textContent=c.sources+' 份来源　·　新候选 '+c.newCandidates.length+' 款　·　可疑待核 '+c.review.length+' 款　·　已截图测量 '+c.screenshotModels+' 款　·　组合 '+JXGroups.records().length+' 组'
    const returns=[...store.values()].filter(s=>s.origin==='游戏目录存档'||s.origin==='手动导入')
    const seen=new Set(returns.flatMap(s=>Object.keys(s.models)))
    const pending=kit.packPlan.filter(p=>!seen.has(String(p.model)))
    const axes=targets.map(t=>i.byModel[t.model]?.axes||'')
    const count=key=>axes.filter(a=>a===key).length
    v('batch04').textContent=(complete?'已收录四轮回导。':'')+'第四轮 '+returned.length+' / '+planned+' 件 · '+
      new Set(returned.map(t=>t.model)).size+' 种型号。'+(complete?targets.length+' 款目标和 '+rulers.length+' 件标尺的摆放、挂接一致。':'')+
      '截图估测涵盖 '+(targets.length-count(''))+' 款，三轴 '+count('XYZ')+' 款，宽高 '+count('XY')+' 款，宽深 '+count('XZ')+
      ' 款，高深 '+count('YZ')+' 款，单轴 '+axes.filter(a=>a.length===1).length+' 款。还有 '+count('')+' 款缺少截图尺寸。'
    const geometries=Object.values(JXPreview.resolveAll(lib.geometry,JXMeasure.records()))
    const n=geometries.filter(g=>g.size.every(x=>x>0)).length, conflicts=geometries.filter(g=>g.conflict).length
    $('.next').textContent='本地预览资料　·　'+n.toLocaleString('zh-CN')+' 款有三轴参考，其中含估算。共 '+conflicts+' 款有冲突，'+c.xyzMeasured+' 款有三轴截图记录。'+
      (pending.length?'首轮还有 '+pending.length+' 款待核。':'')+'另有 '+lib.measureStats.outlined+' 款图鉴投影轮廓、'+lib.measureStats.verifiedSockets+' 处挂接坐标。请只采集真实游戏导出。'
    $('tbody').replaceChildren()
    for(const t of i.queryOrder){
      const row=document.createElement('tr')
      for(const s of [t.name,t.distinct,'+'+t.gain,t.cumulative]){
        const cell=document.createElement('td');cell.textContent=s;row.append(cell)
      }
      $('tbody').append(row)
    }
  }
  async function work(fn){
    if(busy)return
    busy=true
    for(const b of dlg.querySelectorAll('button'))b.disabled=true
    try{await ready;note('正在核对…');await fn();render()}catch(e){note('处理失败。'+e.message)}
    finally{busy=false;for(const b of dlg.querySelectorAll('button'))b.disabled=false}
  }
  async function collect(files){
    const log=[],scans=[]
    for(const [i,f] of files.entries()){
      note('读取 '+(i+1)+' / '+files.length+'　'+f.name)
      try{
        if(f.size>JXCodec.MAX_BYTES)throw Error('超过当前支持的 32 MB 上限。')
        const scene=JXScene.read(new Uint8Array(await f.arrayBuffer()),f.name,lib)
        if(inputSample(scene.token)){log.push(f.name+' 为输入样本，不能作回导。');continue}
        if(store.has(scene.token))continue
        const scan=JXCollect.scan(scene,lib)
        scan.origin='手动导入'
        scans.push(L.validate(scan))
      }catch(e){log.push(f.name+'　'+e.message)}
    }
    const n=await append(scans)
    note('新增 '+n+' 份，跳过重复 '+(files.length-n-log.length)+' 份。'+(n?'建议立即导出总库备份。':'')+'\n'+log.join('\n'))
  }
  async function backup(){
    if(!base){
      const gzip=Uint8Array.from(atob(kit.db),c=>c.charCodeAt(0))
      base=await new Response(new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))).json()
    }
    const pack=L.pack(base,lib,[...store.values()],JXMeasure.records(),JXGroups.records())
    pack.intake=kit.intake
    save('家具总库-'+new Date().toISOString().replace(/[^\d]/g,'').slice(0,14)+'.json',new Blob([JSON.stringify(pack)],{type:'application/json'}))
    note('已生成包含全部内置样件、新增来源、截图标注与组合记录的总库。截图原图请另外保管。')
  }
  async function restore(file){
    const value=JSON.parse(await file.text())
    if(value.schema!==L.schema||!Array.isArray(value.sources))throw Error('请选择导出的家具总库 JSON。')
    const sources=value.sources.map(L.validate).filter(s=>!inputSample(s.token))
    JXGroups.validate(value.groups)
    const m=JXMeasure.merge(value.measurements),g=JXGroups.merge(value.groups),n=await append(sources)
    note('已合并 '+n+' 份来源、'+m+' 条测量和 '+g+' 组搭配。原始家具库使用本机内置版本。')
  }
  $('.vclose').onclick=()=>dlg.close()
  v('add').onclick=()=>v('files').click();v('restore').onclick=()=>v('json').click()
  v('files').onchange=e=>{const files=[...e.target.files];e.target.value='';if(files.length)work(()=>collect(files))}
  v('json').onchange=e=>{const file=e.target.files[0];e.target.value='';if(file)work(()=>restore(file))}
  v('backup').onclick=()=>work(backup)
  v('missing').onclick=()=>{
    const idx=index(),geo=JXPreview.resolveAll(lib.geometry,JXMeasure.records())
    const rows=[['建议','模型号','家具','图鉴号','类别','当前资料','已有截图轴','参考宽X','参考高Y','参考深Z','尺寸来源','冲突','候选单件','本轮点位','已核挂点数','二维轮廓','待核规格']]
    for(const [n,t] of Object.entries(idx.byModel)){
      const g=geo[n],single=lib.evidence[n]?.single
      if(!single&&!g.conflict&&g.size.every(x=>x>0)&&['独立样件','结构模板'].includes(t.current))continue
      rows.push([single?'优先查关联单件':g.conflict?'复核尺寸':g.size.some(x=>x==null)?'缺少尺寸':'缺完整样件',n,t.name,t.catalogId,t.group,t.current,t.axes,...g.size,g.source,g.conflict?'是':'',single??'',lib.targetCodes[n]||'',lib.anchors[n]?.filter(a=>a.verified).length||0,lib.images[n]?.contours?'有':'',lib.clues[n]?.summary||''])
    }
    save('待补家具清单.csv',new Blob(['\uFEFF'+rows.map(r=>r.map(t=>'"'+String(t??'').replaceAll('"','""')+'"').join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  }
  return {open:async()=>{await ready;render();note('新采集仅保存在当前浏览器。移动页面、清理缓存前请先导出总库。');if(!dlg.open)dlg.showModal()}}
}
