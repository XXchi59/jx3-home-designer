(function () {
  'use strict'
  const availability = {returned:'回导样件', original:'原始样件', structure:'结构模板', incomplete:'样件不完整', catalogOnly:'仅图鉴'}
  const tiers = {nominal:'标称规格', socketEstimate:'挂点推算', designReference:'设计参考', modelReference:'示意模型', measured:'已实测'}
  const statuses = {native:'有样件', sockets:'空挂点候选', id:'仅编号', missing:'未返回', structure:'结构模板', catalogOnly:'仅图鉴'}
  const levels = {mesh:'编辑器网格',envelope:'编辑器外框',measured:'已实测',spec:'规格尺寸',estimate:'推算尺寸',approx:'近似尺寸',partial:'部分尺寸',unknown:'尺寸未知'}
  const views = {XY:'正视',XZ:'俯视',ZY:'侧视'}
  const evidenceNotes = {
    native:'已有独立蓝图样件。外观、可见性和碰撞仍需实景确认。',
    sockets:'回导中有空挂点，尚未确认为独立样件。挂点数无法推断家具形状或尺寸。',
    id:'仅有编号等记录，不能据此确认样件完整或在游戏内可见。',
    missing:'第二轮导出文件中未找到该模型，原因待核实。',
    structure:'使用专门的结构模板，连接与外观需要单独核实。',
    catalogOnly:'目前仅收录图鉴资料，尚无独立蓝图样件。'
  }
  const count = n => n.toLocaleString('zh-CN')
  const normalize = s => String(s).normalize('NFKC').toLowerCase().replace(/[·•-]/g,'')
  const standalone = r => r.status === 'native'
  const fullBox = r => r.box?.length === 3 && r.box.every(x => x > 0 || x===0&&r.level==='mesh')
  const fmt = v => v.map(n => Number.isFinite(n) ? Number(n.toFixed(4)) : '—')
  const range = v => v?.length === 2 ? v.join(' ～ ') : '未收录'
  function scaling(scale) {
    if (scale?.mode === 'uniform') return '等比 ' + range(scale.range) + ' 倍'
    if (scale?.mode === 'xyz') return scale.axesXYZ.map((v,i) => 'XYZ'[i] + '  ' + range(v) + ' 倍').join('\n')
    return scale?.mode === 'preserve' ? '保留原倍率' : '未收录'
  }
  function node(tag, text, className) {
    const el = document.createElement(tag)
    el.textContent = text
    if (className) el.className = className
    return el
  }
  let current
  function open(lib, modelNumberOrNull = null) {
    if (current?.open) current.close()
    const estimates = new Map()
    for (const entry of globalThis.JXMeasure?.records?.() || []) {
      if (!['X','Y','Z'].includes(entry.axis) || !(entry.sizeM > 0) || !Number.isFinite(entry.sizeM)) continue
      const id = String(entry.model)
      if (!estimates.has(id)) estimates.set(id,[])
      estimates.get(id).push(entry)
    }
    const hasEvidence = !!lib.evidence && Object.keys(lib.evidence).length > 0
    const canFind = lib.activeModels instanceof Set
    const rows = Object.entries(lib.models).map(([model, fields]) => {
      const [name, category, catalogId, state, tier, conflict, box, height, scale, max, source] = fields
      const evidence = lib.evidence?.[model] || {}
      const status = evidence.status==='catalog' ? 'catalogOnly' : evidence.status || (['returned','original'].includes(state) ? 'native' : state)
      const measurements = estimates.get(model) || []
      const basis = lib.geometry?.[model]
      const original = measurements.length && basis && globalThis.JXGeometry?.resolve ? globalThis.JXGeometry.resolve(basis,measurements) : basis
      const geometry=original
      const photoAxes = ['X','Y','Z'].filter(axis=>measurements.some(r=>r.axis===axis)).join('')
      const level = photoAxes.length===3 ? 'image' : geometry?.level || (tier === 'measured' ? 'measured' : '')
      return {model, name, category, catalogId, state, tier, height, scale, max, source, evidence, status, level, geometry,
        box: geometry?.size ? (geometry.size.some(n=>n>0) ? geometry.size : null) : box, conflict: !!(geometry?.conflict || conflict),
        active: canFind && lib.activeModels.has(Number(model)),
        measurements,photoAxes,
        search: normalize([name,category,model,catalogId,...(evidence.batch04?.codes||[])].join(' '))}
    })
    const byId = new Map(rows.map(r=>[r.model,r]))
    const filters = [
      ['全部条件', () => true], ['有独立样件', standalone],
      ...Object.entries(availability).filter(([k]) => !hasEvidence || ['returned','original'].includes(k))
        .map(([code,label]) => [label, r => r.state === code]),
      ...(hasEvidence ? [['关联单件或连排', r => !!(r.evidence.single || r.evidence.brush)]] : []),
      ...(canFind ? [['当前蓝图中有', r => r.active]] : []),
      ['已提取二维轮廓',r=>!!lib.images?.[r.model]?.contours?.length],
      ...(lib.design?[['模型三视图',r=>!!lib.design[r.model]?.mesh],['模型关联待核',r=>lib.design[r.model]?.confirmed===false],['笔刷单元',r=>!!lib.design[r.model]?.brush?.units.length]]:[]),
      ...(lib.design?['待补齐','可选补齐'].map(label=>[label,r=>JXModelCard.priority(lib.design[r.model],r.model)===label]):[]),
      ['有局部挂点坐标',r=>lib.anchors?.[r.model]?.some(s=>s.verified)],
      ['有待核规格线索',r=>!!lib.clues?.[r.model]],
      ['第四轮校准目标',r=>!!lib.targetCodes?.[r.model]],
      ['第四轮回导',r=>!!r.evidence.batch04],
      ['第四轮尚无截图尺寸',r=>!!lib.targetCodes?.[r.model]&&!r.photoAxes],
      ['尺寸冲突', r => r.conflict], ['有三轴参考尺寸', r => fullBox(r) && r.level !== 'measured'],
      ['有测量记录', r => r.measurements.length > 0],
      ['有三轴截图估测', r => r.level === 'image'],
      ...Object.entries(levels).filter(([k]) => !['mesh','envelope'].includes(k)&&(lib.geometry || k === 'measured')).map(([k,label])=>[label,r=>r.level===k]),
      ['原库尺寸缺失或不全', r => !fullBox(r)]
    ]
    const dlg = current = node('dialog','','jx-catalog')
    dlg.setAttribute('aria-labelledby','jx-cat-title')
    dlg.innerHTML = `
      <div class="jc-title"><h2 id="jx-cat-title">家具图鉴</h2><small></small><button type="button">关闭</button></div>
      <div class="jc-evidence" role="group" aria-label="总库收录状态" hidden></div>
      <div class="jc-tools">
        <input type="search" aria-label="搜索家具" placeholder="家具名、分类、模型号、图鉴号或校准点位" autofocus>
        <select class="jc-kind" aria-label="家具分类"></select>
        <select class="jc-state" aria-label="样件与尺寸状态"></select>
        <button type="button">重置</button>
      </div>
      <div class="jc-body">
        <div class="jc-results">
          <div class="jc-head"><span>家具 / 分类</span><span>模型号</span><span>收录状态</span><span>尺寸</span></div>
          <div class="jc-items" aria-label="家具列表"></div>
          <div class="jc-pager">
            <small aria-live="polite"></small>
            <button type="button" class="jc-prev">上一页</button>
            <input type="number" aria-label="跳至页码" min="1" step="1"><span></span>
            <button type="button" class="jc-next">下一页</button>
          </div>
        </div>
        <div class="jc-detail" aria-label="家具详情" aria-live="polite"></div>
      </div>`
    const $ = q => dlg.querySelector(q)
    const search = $('.jc-tools input'), category = $('.jc-kind'), state = $('.jc-state')
    const list = $('.jc-items'), detail = $('.jc-detail'), pageInput = $('.jc-pager input')
    const sheets=new Map()
    function photoCrop(r,box){
      const code=r.evidence.photoReview?.code||r.evidence.photoXY?.code
      const record=r.measurements.find(t=>t.calibration?.code===code&&lib.photoSheets?.[t.image.name])
      if(!record)return
      const {name}=record.image
      if(!sheets.has(name)){
        const im=new Image()
        im.src='data:image/png;base64,'+lib.photoSheets[name]
        sheets.set(name,im)
      }
      const im=sheets.get(name),canvas=node('canvas','','jc-photo')
      const [a,b,c,d]=record.calibration.bounds
      const view=views[record.projection], multi=!!r.evidence.photoReview
      canvas.width=94;canvas.height=multi?94:176
      canvas.setAttribute('aria-label',code+' 游戏'+view+'校正图，已提亮')
      im.decode().then(()=>{
        const ctx=canvas.getContext('2d')
        // 工作图的 +X 向右，展示时还原为实拍方向。
        ctx.setTransform(-1,0,0,1,94,0)
        if(multi){
          const factor=Math.min(94/im.width,94/im.height),w=im.width*factor,h=im.height*factor
          ctx.drawImage(im,(94-w)/2,(94-h)/2,w,h)
        }else ctx.drawImage(im,(a+c)/2-47,(b+d)/2-88,94,176,0,0,94,176)
        canvas.dataset.ready='true'
      }).catch(()=>canvas.remove())
      box.prepend(canvas)
      box.lastChild.textContent='实景'+view+'校正图，已提亮。'+(box.querySelector('svg')?'右图为图鉴轮廓，两图比例不同。':'图鉴暂无轮廓。')
    }
    const pageSize = 30
    let matched = rows, page = 1, selectedStatus = '', recheckedOnly = false
    $('.jc-title small').textContent = '本地图鉴 ' + count(rows.length) + ' 款'
    category.add(new Option('全部分类',''))
    for (const name of [...new Set(rows.map(r => r.category).filter(Boolean))].sort((a,b) => a.localeCompare(b,'zh-CN'))) {
      category.add(new Option(name, name))
    }
    filters.forEach(([label, predicate], i) => state.add(new Option(label + ' · ' + count(rows.filter(predicate).length), String(i))))
    const evidenceBar = $('.jc-evidence')
    function syncBar() {
      for (const b of evidenceBar.children) {
        const key = b.dataset.status
        b.setAttribute('aria-pressed',String(key==='rechecked' ? recheckedOnly : key===selectedStatus && (key!=='' || !recheckedOnly)))
      }
    }
    if (hasEvidence) {
      evidenceBar.hidden = false
      for (const [key,label] of [['','全部'],...Object.entries(statuses),['rechecked','第三轮复测']]) {
        const n = rows.filter(r=>key==='rechecked' ? r.evidence.rechecked : !key || r.status===key).length
        const b = node('button','')
        b.type = 'button'
        b.dataset.status = key
        b.append(node('span',label),node('b',count(n)))
        if (key==='rechecked') b.title = '第三轮复测是上述分类的子集，可叠加筛选'
        b.onclick = () => {
          if (key === 'rechecked') recheckedOnly = !recheckedOnly
          else {
            selectedStatus = selectedStatus === key ? '' : key
            if (!key) recheckedOnly = false
          }
          refresh()
        }
        evidenceBar.append(b)
      }
      syncBar()
    }
    function resetFilters() {
      selectedStatus = ''
      recheckedOnly = false
      search.value = ''
      category.selectedIndex = state.selectedIndex = 0
      syncBar()
    }
    function jumpTo(r) {
      resetFilters()
      matched = rows
      show(1+Math.floor(rows.indexOf(r)/pageSize),r)
    }
    function inspect(r) {
      for (const el of list.children) if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed',String(el.dataset.model === r?.model))
      detail.replaceChildren()
      detail.scrollTop = 0
      if (!r) {
        detail.append(node('p','选中一件家具后，在这里查看尺寸与摆放限制。'))
        return
      }
      detail.append(node('small',r.category || '未分类'), node('h3',r.name))
      if(lib.design?.[r.model]){
        const wrap=node('div','')
        wrap.innerHTML=JXModelCard.strip(lib.design[r.model],r.model)
        wrap.firstElementChild.onclick=()=>JXModelCard.open(lib,r.model)
        detail.append(wrap)
      }
      const image=lib.images?.[r.model],anchors=lib.anchors?.[r.model],clue=lib.clues?.[r.model]
      const hasPhoto=r.evidence.photoReview?.axes||r.evidence.photoXY?.visible
      if(image?.contours?.length||hasPhoto){
        const box=node('div','','jc-silhouette')
        if(image?.contours?.length){
          const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path')
          svg.setAttribute('viewBox','0 0 256 256')
          svg.setAttribute('class','jc-outline')
          path.setAttribute('fill-rule','evenodd')
          path.setAttribute('d',image.contours.map(c=>'M'+c.points.map(p=>p.join(' ')).join('L')+'Z').join(''))
          svg.append(path)
          box.append(svg,node('small','图鉴投影轮廓 · 无比例尺'+(image.warnings.length?' · 待复核':'')))
          box.title=image.warnings.join(' ')
        }else box.append(node('small',''))
        if(hasPhoto)photoCrop(r,box)
        detail.append(box)
      }
      function fields(entries) {
        const dl = node('dl','')
        for (const [label,value] of entries) dl.append(node('dt',label),node('dd',value))
        detail.append(dl)
      }
      if (r.active) {
        const find = node('button','在蓝图中查找','jc-find')
        find.type = 'button'
        find.onclick = () => {
          dlg.close()
          window.dispatchEvent(new CustomEvent('jxfindmodel',{detail:{model:Number(r.model)}}))
        }
        detail.append(find)
      }
      const evidence = r.evidence
      const status = standalone(r) ? availability[r.state] || statuses.native : statuses[r.status] || availability[r.state] || '未知'
      const info = [['模型号',r.model], ['图鉴号',r.catalogId ?? '未收录'], ['收录状态',status]]
      const returned=evidence.batch04
      if(returned)info.push(['第四轮回导',returned.count===1?returned.codes[0]+' · 1 件':count(returned.count)+' 件标尺'])
      else if(lib.targetCodes?.[r.model])info.push(['第四轮点位',lib.targetCodes[r.model]])
      if (evidence.rechecked) info.push(['第三轮复测','单件已回导'])
      if (Number.isInteger(evidence.socketCount)) info.push(['挂点数量',count(evidence.socketCount)+' 个'])
      info.push(['获取方式',r.source || '未收录'])
      if(evidence.acquisitionHint)info.push(['历史获取线索',evidence.acquisitionHint.method+'（'+evidence.acquisitionHint.source+'）'])
      fields(info)
      if(returned?.count>1){
        const log=node('details','','jc-anchors')
        log.append(node('summary','查看标尺点位'),node('p',returned.codes.join('、')))
        detail.append(log)
      }
      if (evidenceNotes[r.status]&&!(r.status==='native'&&evidence.photoReview?.visible)) {
        const reminder = evidence.socketCount > 0 && r.status !== 'sockets' ? ' 挂点数量不能推断家具尺寸。' : ''
        detail.append(node('p',evidenceNotes[r.status]+reminder,'jc-info'))
      }
      const related = node('div','','jc-related')
      for (const [key,label] of [['single','关联单件'],['brush','关联连排 / 笔刷']]) {
        const peer = byId.get(String(evidence[key]))
        if (!peer || peer === r) continue
        const btn = node('button',label+' · '+peer.name+'  #'+peer.model+'  →')
        btn.type = 'button'
        btn.dataset.related = peer.model
        btn.onclick = () => jumpTo(peer)
        related.append(btn)
      }
      if (related.children.length) {
        related.append(node('small','按图鉴分组和预览图关联。单件回导结果不代表连排或笔刷模式已验证。'))
        detail.append(related)
      }
      const size = node('div','','jc-size' + (r.conflict ? ' jc-conflict' : ''))
      const values = r.box && fmt(r.box).join(' × ')
      size.append(node('small','原库与截图 · 宽 × 高 × 深（米，1 倍）'),node('strong',values || '暂无原规格'))
      if (r.measurements.length) {
        const photos=[...new Set(r.measurements.map(m=>[views[m.projection],m.image?.name].filter(Boolean).join(' · ')).filter(Boolean))]
        if (photos.length) size.append(node('p','截图来源 · '+photos[0]+(photos.length>1?' 等 '+photos.length+' 张':''),'jc-shot'))
      }
      let note = (r.geometry?.source || '未收录家具外框')+'。摆放高度限制不能用于估算家具高度。'
      if (r.box) {
        if (Array.isArray(r.geometry?.offset) && r.geometry.offset.length === 3 && r.geometry.offset.some(Number.isFinite)) {
          size.append(node('small','中心偏移 XYZ（米） '+fmt(r.geometry.offset).join(' / ')))
          if (r.geometry.offsetSource) size.append(node('p',r.geometry.offsetSource))
        }
        const basis = r.geometry?.source || tiers[r.tier] || '参考外框'
        note = r.measurements.length ? basis+'。截图估测受视角影响。' : r.level === 'measured' ? '已实测家具外框。' : basis+'。未经游戏实测。'
        const missing=['宽 X','高 Y','深 Z'].filter((_,i)=>!Number.isFinite(r.box[i]))
        if (missing.length) note += ' '+missing.join('、')+' 未知。'
        if (r.photoAxes==='XY' && !fullBox(r)) note += '可补俯视或侧视截图。'
      }
      if(evidence.photoReview){
        const p=evidence.photoReview
        const title=p.view?'图'+p.view:'归档斜俯图'
        size.append(node('p',p.code+' · '+title+' · '+p.status,'jc-shot'))
        if(r.conflict)note+=' 原始尺寸有分歧，未测方向可能沿用旧参考。'
        note+=' '+p.note+'。'
        if(p.axes&&p.axes!=='XY')note+=' 仅 '+[...p.axes].join('、')+' 轴有本次估测。'
      }else if(evidence.photoXY?.visible){
        const [x,y]=evidence.photoXY.planningM
        size.append(node('p','A 排实景可见。1 倍预排建议宽约 '+x+' 米、高约 '+y+' 米。摆放点接近底边中心。','jc-shot'))
        note += ' 原始尺寸冲突已保留，图鉴文件名推算宽 4 米，正视截图支持品名的 2 米。'
        if(evidence.photoXY.note)note+=' '+evidence.photoXY.note+'。'
      }else if (r.conflict) note += ' 尺寸冲突，拼接前请复核不同来源的尺寸。'
      if(clue)size.append(node('small',clue.summary))
      size.append(node('p',note))
      detail.append(size)
      if(anchors?.length){
        const log=node('details','','jc-anchors')
        log.append(node('summary','已有挂接坐标 · '+anchors.filter(t=>t.verified).length+' 处'))
        log.append(node('p','主件 1 倍局部 XYZ（米），以家具摆放原点为基准。'))
        for(const a of anchors){
          const label=a.verified?fmt(a.posM).join(' / '):'需复核'
          log.append(node('b','路径 '+a.path+'　'+label))
          log.append(node('p','曾挂接 '+a.childModels.map(id=>lib.models[id]?.[0]||'#'+id).join('、')))
        }
        detail.append(log)
      }
      if (globalThis.JXMeasure?.open || r.measurements.length) {
        const est = node('div','','jc-est')
        est.append(node('b','截图估测 · ' + r.measurements.length + ' 条'))
        if (r.measurements.length) {
          for (const [axis,label] of [['X','宽'],['Y','高'],['Z','深']]) {
            const values = r.measurements.filter(m => m.axis === axis).map(m => m.sizeM).sort((a,b) => a-b)
            if (!values.length) continue
            const i = Math.floor(values.length / 2)
            const median = values.length % 2 ? values[i] : (values[i-1]+values[i])/2
            est.append(node('p',label+' '+axis+' · '+values.length+' 条 · 中位数 '+Number(median.toPrecision(4))+' 米'))
          }
          est.append(node('p','已折算至 1 倍，受截图视角影响，不计入游戏实测。'))
          const log = node('details','')
          log.append(node('summary','查看测量记录'))
          for (const m of r.measurements.slice().reverse()) {
            log.append(node('p',[m.axis,Number(m.sizeM.toPrecision(4))+' 米',m.calibration?.code,views[m.projection],m.image?.name].filter(Boolean).join(' · ')))
          }
          est.append(log)
        }
        if (globalThis.JXMeasure?.open) {
          const measure = node('button','截图测量')
          measure.type = 'button'
          measure.onclick = () => {
            dlg.close()
            globalThis.JXMeasure.open(lib,{model:Number(r.model),scale:[1,1,1]})
          }
          est.append(measure)
        }
        detail.append(est)
      }
      fields([['摆放高度',r.height ? range(r.height) + ' 米' : '未收录'], ['缩放',scaling(r.scale)], ['每地块上限',r.max == null ? '未收录' : count(r.max) + ' 件']])
      if(evidence.catalogExtra){
        const extra=evidence.catalogExtra,log=node('details','','jc-anchors jc-extra')
        log.append(node('summary','图鉴补充资料'))
        const fields=[['可交互',evidence.interactive],['可连排',evidence.chainPlace],['测试项',evidence.forTest],
          ['可染色',extra.__canDye],['商店标记',extra.bShop],['制造编号',extra.__manufactureID],
          ['品质等级',extra.QualityLevel],['图鉴原字段 Architecture',extra.Architecture]]
        for(const [label,v] of fields)if(v!=null)log.append(node('p',label+'　'+(typeof v==='boolean'?v?'是':'否':v)))
        if(extra.Attribute1!=null)log.append(node('p','属性 1 至 5　'+[1,2,3,4,5].map(i=>extra['Attribute'+i]??'—').join(' / ')))
        for(const k of ['Gold','Coin','Record','ReBuyCost'])if(extra[k]!=null)log.append(node('p',k+'　'+extra[k]))
        if(extra.szTip)log.append(node('p',extra.szTip))
        log.append(node('p','来自本地魔盒图鉴快照。省略的标记为未知。'))
        detail.append(log)
      }
      if (/^\d+$/.test(String(r.catalogId))) {
        const link = node('a','在剑网3魔盒查看详情 ↗')
        link.href = 'https://www.jx3box.com/furniture/' + r.catalogId
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        detail.append(link)
      }
    }
    function show(n, target) {
      const max = Math.max(1, Math.ceil(matched.length / pageSize))
      page = Math.max(1,Math.min(max,Math.trunc(Number(n)) || 1))
      const slice = matched.slice((page-1)*pageSize,page*pageSize)
      list.replaceChildren()
      list.scrollTop = 0
      if (!slice.length) list.append(node('p','未找到匹配的家具。请更换关键词或重置筛选。'))
      for (const r of slice) {
        const item = node('button','','jc-item')
        item.type = 'button'
        item.dataset.model = r.model
        const title = node('span','')
        title.append(node('b',r.name),node('small',r.category || '未分类'))
        const label = standalone(r) ? availability[r.state] || statuses.native : statuses[r.status] || availability[r.state] || '未知'
        const status = node('span',label,standalone(r) ? 'jc-available' : r.status === 'missing' ? 'jc-warning' : '')
        if (r.evidence.rechecked) status.append(node('small','第三轮复测','jc-verified'))
        if (r.evidence.batch04) status.append(node('small','第四轮回导','jc-verified'))
        const model=lib.design?.[r.model]
        const dimension=node('span',r.photoAxes ? '截图 '+r.photoAxes : model&&!model.confirmed?'关联待核':model?.mesh?'网格':model?.size?'外框':model?.brush?'笔刷':r.conflict ? '尺寸冲突' : levels[r.level] || tiers[r.tier] || '未收录',
          !r.photoAxes&&r.conflict?'jc-warning':'')
        if(r.photoAxes&&r.conflict)dimension.append(node('small','尺寸冲突','jc-warning'))
        const priority=globalThis.JXModelCard?.priority(model,r.model)
        if(priority)dimension.append(node('small',priority,'jc-warning'))
        item.append(title,node('span',r.model),status,dimension)
        item.onclick = () => inspect(r)
        list.append(item)
      }
      $('.jc-pager small').textContent = count(matched.length) + ' 款'
      $('.jc-prev').disabled = page <= 1
      $('.jc-next').disabled = page >= max
      pageInput.max = max
      pageInput.value = page
      pageInput.disabled = !slice.length
      $('.jc-pager span').textContent = '/ ' + max
      inspect(target || slice[0])
      if (target) {
        const active = list.querySelector('[aria-pressed="true"]')
        if (active) list.scrollTop = active.offsetTop - (list.clientHeight-active.offsetHeight)/2
      }
    }
    function refresh() {
      syncBar()
      const words = normalize(search.value.trim()).split(/\s+/)
      const accepts = filters[state.selectedIndex][1]
      matched = rows.filter(r => (!selectedStatus || selectedStatus === r.status) && (!recheckedOnly || r.evidence.rechecked) &&
        (!category.value || r.category === category.value) && accepts(r) && words.every(w => r.search.includes(w)))
      const key = search.value.trim()
      const exact = matched.find(r => r.model === key || String(r.catalogId) === key || r.name === key ||
        r.evidence.batch04?.codes.includes(key.toUpperCase()))
      if (exact) matched = [exact,...matched.filter(r => r !== exact)]
      show(1)
    }
    search.oninput = category.onchange = state.onchange = refresh
    $('.jc-tools button').onclick = () => { resetFilters(); refresh(); search.focus() }
    $('.jc-prev').onclick = () => show(page-1)
    $('.jc-next').onclick = () => show(page+1)
    pageInput.onchange = () => show(pageInput.value)
    pageInput.onkeydown = e => { if (e.key === 'Enter') pageInput.blur() }
    $('.jc-title button').onclick = () => dlg.close()
    dlg.addEventListener('close', () => { dlg.remove(); if (current === dlg) current = null }, {once:true})
    document.body.append(dlg)
    dlg.showModal()
    const i = rows.findIndex(r => r.model === String(modelNumberOrNull))
    if (i >= 0) show(1+Math.floor(i/pageSize),rows[i])
    else if (modelNumberOrNull != null) { search.value = String(modelNumberOrNull); matched = []; show(1) }
    else show(1)
    return dlg
  }
  globalThis.JXCatalog = Object.freeze({ open })
})()
