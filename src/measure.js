/* 游戏截图比例尺。坐标统一保存为原图像素，避免窗口缩放改变测量。 */
;(function(scope) {
  'use strict'
  const schema = 'jx3.photo-measure.v1'
  const axes = ['X', 'Y', 'Z']
  const labels = ['宽 X', '高 Y', '深 Z']
  const projections = {XZ:'俯视', XY:'正视', ZY:'侧视'}
  const regions = {
    solid: {title:'实物外形', color:'#008869'},
    void: {title:'开口 / 留空', color:'#2366bc'},
    join: {title:'允许拼接', color:'#b95809'}
  }
  const positive = x => Number.isFinite(x) && x > 0
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const fixed = x => Number(x.toPrecision(4)).toString()

  function calculate(points, referenceM, scale) {
    if (!positive(referenceM) || !positive(scale)) throw Error('参照长度与倍率都应大于零。')
    if (!Array.isArray(points) || points.length !== 4 || points.some(p =>
      !Array.isArray(p) || p.length !== 2 || p.some(v => !Number.isFinite(v)))) throw Error('请依次标记四个端点。')
    const [a, b, c, d] = points
    const referencePx = distance(a, b), furniturePx = distance(c, d)
    if (!positive(referencePx) || !positive(furniturePx)) throw Error('线段的两个端点不能重合。')
    const lengthM = furniturePx / referencePx * referenceM
    const unitLengthM = lengthM / scale
    if (!positive(lengthM) || !positive(unitLengthM)) throw Error('测量值超出范围，请检查倍率与长度。')
    const cosine = ((a[0]-b[0])*(c[0]-d[0]) + (a[1]-b[1])*(c[1]-d[1])) / referencePx / furniturePx
    const angleDeg = Math.acos(Math.min(1, Math.abs(cosine))) * 180 / Math.PI
    return {referencePx, furniturePx, lengthM, unitLengthM, sizeM:unitLengthM, angleDeg}
  }

  function pixel(p, image) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) ||
        p[0] < 0 || p[1] < 0 || p[0] > image.width || p[1] > image.height) {
      throw Error('标记点无效或超出截图边界。')
    }
    return p.slice()
  }
  function polygon(value, image) {
    if (!value || !Object.keys(regions).includes(value.kind) || !Array.isArray(value.points) ||
        typeof value.label !== 'string' || value.label.length > 60) throw Error('轮廓类型、名称或顶点无效。')
    const pts = value.points.map(p => pixel(p, image))
    if (pts.length > 1 && distance(pts[0],pts[pts.length-1]) < 0.01) pts.pop()
    let area = 0
    for (let i=0; i<pts.length; i++) {
      const a = pts[i], b = pts[(i+1)%pts.length]
      if (distance(a,b) < 0.01) throw Error('相邻顶点不能重合。')
      area += a[0]*b[1] - a[1]*b[0]
    }
    if (pts.length < 3 || Math.abs(area) < 1e-6) throw Error('请沿轮廓依次标出至少三个不共线顶点。')
    return {kind:value.kind, label:value.label.trim(), points:pts}
  }
  function validate(r) {
    const {model, name, image, points, axis, scale, referenceM, measuredAt} = r || {}
    if (!Number.isInteger(model) || model < 1 || model > 0xffffffff ||
        typeof name !== 'string' || !axes.includes(axis) ||
        typeof measuredAt !== 'string' || !Number.isFinite(Date.parse(measuredAt))) {
      throw Error('记录缺少有效的模型号、名称、测量方向或时间。')
    }
    if (typeof image?.name !== 'string' || !Number.isSafeInteger(image.width) || image.width < 1 ||
        !Number.isSafeInteger(image.height) || image.height < 1) throw Error('截图的名称或宽高缺失。')
    const result = calculate(points, referenceM, scale)
    // 兼容仅含四个端点的历史 v1 记录，未标视角时保持未知。
    const projection = r.projection ?? null
    if (projection !== null && !Object.keys(projections).includes(projection)) throw Error('未识别的截图视角。')
    const origin = r.origin == null ? null : pixel(r.origin, image)
    if (r.contours !== undefined && !Array.isArray(r.contours)) throw Error('轮廓列表无效。')
    const contours = (r.contours || []).map(v => polygon(v, image))
    if (!projection && (origin || contours.length)) throw Error('包含轮廓或锚点时需要标明截图视角。')
    const extra={}
    if(r.calibration!=null){
      const {row,code,method,bounds}=r.calibration
      if(!origin||!['XY','XZ'].includes(projection)||!projection.includes(axis)||
         !/^[A-Z]$/.test(row)||!new RegExp('^'+row+'[0-9]{2}$').test(code)||
         !['box','silhouette'].includes(method)||!Array.isArray(bounds)||bounds.length!==4||
         !bounds.every(Number.isFinite))throw Error('校准排或视角无效。')
      const [x0,y0,x1,y1]=bounds, [a,b,c,d]=points
      const x=(x0+x1)/2,y=(y0+y1)/2
      if(!(x0>0&&x0<x1&&x1<image.width&&y0>0&&y0<y1&&y1<image.height)||
         Math.abs(Math.atan2(b[1]-a[1],b[0]-a[0]))>Math.PI/90 ||
         (axis==='X'?c[0]!==x0||d[0]!==x1||c[1]!==y||d[1]!==y:
           c[0]!==x||d[0]!==x||c[1]!== (axis==='Y'?y1:y0)||d[1]!== (axis==='Y'?y0:y1)))
        throw Error('校准外框与标线不一致或被截断。')
      extra.calibration={row,code,method,bounds:bounds.slice()}
      extra.offsetM=(axis==='X'?x-origin[0]:axis==='Y'?origin[1]-y:y-origin[1])*referenceM/result.referencePx/scale
      if(!Number.isFinite(extra.offsetM))throw Error('校准偏移超出范围。')
    }
    return {model, name, measuredAt,...extra, image: {name:image.name, width:image.width, height:image.height},
      points: points.map(p => pixel(p,image)), axis, scale, referenceM, projection, origin, contours, ...result}
  }

  const key = r => JSON.stringify([r.model,r.image,r.points,r.axis,r.scale,r.referenceM,
    r.projection ?? null,r.origin ?? null,r.contours ?? [],r.calibration??null])

  function restore(text) {
    const data = JSON.parse(text)
    if (data?.schema !== schema || !Array.isArray(data.records)) throw Error('请使用本工具导出的截图测量 JSON。')
    return data.records.map(validate)
  }

  const html = `
    <div class="jm-row jm-head">
      <h2>截图测量</h2><small>新增记录保存在当前浏览器 · 导出总库时一并备份</small>
      <button data-m="close" aria-label="关闭截图测量">关闭</button>
    </div>
    <div class="jm-grid">
      <div class="jm-work">
        <div class="jm-row jm-tools">
          <button data-m="choose" class="jm-main">选择截图</button>
          <input type="file" accept="image/png,image/jpeg,image/webp,image/bmp" hidden data-m="file">
          <small data-m="fileName">PNG、JPG、WebP、BMP</small>
          <select data-m="zoom" aria-label="截图缩放" disabled>
            <option value="1">适应窗口</option><option value="2">放大 2 倍</option><option value="4">放大 4 倍</option>
          </select>
        </div>
        <div class="jm-stage" data-m="stage">
          <div class="jm-drawing" data-m="drawing" hidden>
            <img data-m="img" alt="待测截图" draggable="false">
            <canvas data-m="canvas" aria-label="依次点选参照物两端和家具两端"></canvas>
          </div>
          <button class="jm-empty" data-m="empty">
            <svg viewBox="0 0 112 56" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <path d="M6 45h100M14 45V26h16v19m18 0V9h48v36M61 45V20h22v25"/>
              <path d="M6 26v19M3 26h6M3 45h6" stroke="#29795a"/>
              <path d="M104 9v36M101 9h6M101 45h6" stroke="#b76825"/>
            </svg>
            <strong>打开一张游戏截图</strong>
            <span>画面中需有一段已知长度的参照物</span>
          </button>
        </div>
        <div class="jm-row jm-toolbar">
          <b data-m="step" aria-live="polite"></b>
          <button data-m="undo">撤销</button><button data-m="retry">重标家具</button><button data-m="reset">全部重标</button>
        </div>
        <section class="jm-annotations" data-m="annotations" hidden>
          <div class="jm-row">
            <select data-m="projection" aria-label="截图视角">
              <option value="">截图视角</option><option value="XZ">俯视 XZ</option><option value="XY">正视 XY</option><option value="ZY">侧视 ZY</option>
            </select>
            <select data-m="kind" aria-label="轮廓类型">
              <option value="solid">实物外形</option><option value="void">开口 / 留空</option><option value="join">允许拼接</option>
            </select>
            <input data-m="tag" aria-label="轮廓标签" placeholder="标签，如拱门内沿" maxlength="60">
            <button data-m="trace">标轮廓</button><button data-m="anchor">标锚点</button>
            <button data-m="finish" class="jm-main" hidden>闭合轮廓</button>
            <button data-m="cancelTrace" hidden>取消</button>
          </div>
          <div data-m="chips" class="jm-row"></div>
          <small data-m="guide" role="status"></small>
        </section>
        <p>参照物与家具应离镜头一样远，沿同方向量取，尽量正对测量面。量高度用平视，量深度用侧视。透视和遮挡会产生误差，外观尺寸不能推断碰撞范围。</p>
      </div>
      <section class="jm-form">
        <label>模型号或家具名<input data-m="model" list="jm-catalog" autocomplete="off" placeholder="输入名称搜索或直接填写模型号"></label>
        <datalist id="jm-catalog" data-m="options"></datalist>
        <small data-m="name"></small>
        <div class="jm-pair">
          <label>测量方向<select data-m="axis"><option value="X">宽 X</option><option value="Y">高 Y</option><option value="Z">深 Z</option></select></label>
          <label>该轴当前倍率<input data-m="scale" type="number" step="any" min="0" value="1"></label>
        </div>
        <label>参照物实际长度（米）<input data-m="ref" type="number" step="any" min="0" placeholder="输入已知长度"></label>
        <div class="jm-result" aria-live="polite">
          <div class="jm-row"><span>①–② 参照物</span><b data-m="refPx">—</b></div>
          <div class="jm-row"><span>③–④ 家具</span><b data-m="objPx">—</b></div>
          <div class="jm-row"><span>画面中估算长度</span><b data-m="actual">—</b></div>
          <div class="jm-row"><span data-m="unitLabel">折算 1 倍</span><b data-m="unit">—</b></div>
        </div>
        <small data-m="warning"></small>
        <small data-m="summary"></small>
        <button class="jm-main" data-m="save" disabled>保存测量记录</button>
      </section>
    </div>
    <div class="jm-row jm-head jm-foot">
      <h3 data-m="count"></h3><small data-m="memory"></small>
      <button data-m="load">导入记录</button><input data-m="json" type="file" accept=".json,application/json" hidden>
      <button data-m="download">导出 JSON</button>
    </div>
    <div data-m="message" role="status" class="jm-msg"></div>
    <div class="jm-log" data-m="log"></div>`

  let dialog, el, library, imgInfo, observer, scales = [1,1,1], points = [], records = []
  let mode = '', contours = [], origin = null, draft = [], reviewed = null
  let memoryWarning = '', skipStorage = false, builtinCount = 0
  if (typeof document !== 'undefined') {
    try {
      const saved = scope.localStorage.getItem(schema)
      if (saved) records = restore(saved)
    } catch {
      memoryWarning = '无法读取本地记录。本次仅在页面内保留，请及时导出 JSON。'
      skipStorage = true
    }
  }
  function persist() {
    if (!skipStorage) {
      try {
        scope.localStorage.setItem(schema, JSON.stringify({schema, records:records.slice(builtinCount)}))
        memoryWarning = ''
      } catch {
        memoryWarning = '浏览器未能保存本次更改，请及时导出 JSON。'
      }
    }
    scope.dispatchEvent(new Event('jxmeasurechange'))
  }
  function summary() {
    const model = currentModel(), axis = el.axis.value
    const estimates = records.filter(r => r.model === model && r.axis === axis).map(r => r.sizeM).sort((a,b) => a-b)
    const n = estimates.length, k = Math.floor(n/2)
    const median = n % 2 ? estimates[k] : (estimates[k-1] + estimates[k]) / 2
    el.summary.textContent = !n ? '' : n === 1 ? '同轴已有 1 次记录，1 倍约 ' + fixed(median) + ' 米。' :
      '同轴 ' + n + ' 次，1 倍中位数 ' + fixed(median) + ' 米，范围 ' + fixed(estimates[0]) + '–' + fixed(estimates[n-1]) + ' 米。'
  }
  let request = 0
  function message(text = '', bad = false) {
    el.message.textContent = text
    el.message.classList.toggle('jm-error', bad)
  }
  function currentModel() {
    const value = el.model.value.trim()
    if (!/^\d+$/.test(value)) return null
    const model = Number(value)
    return model >= 1 && model <= 0xffffffff ? model : null
  }
  function updateModel() {
    const model = currentModel(), entry = library.models[model]
    el.name.textContent = entry ? entry.slice(0,2).join(' · ') : model ? '自填模型号，家具库中暂无名称' : '可从图鉴匹配同名家具的模型号'
    el.options.replaceChildren()
    const term = el.model.value.trim().toLowerCase()
    if (term && !entry) {
      const options = []
      for (const [id, item] of Object.entries(library.models)) {
        if (id.startsWith(term) || item[0].toLowerCase().includes(term)) {
          const option = document.createElement('option')
          option.value = id
          option.label = item[0] + ' · ' + item[1]
          options.push(option)
          if (options.length === 30) break
        }
      }
      el.options.replaceChildren(...options)
    }
    update()
  }
  function loadAnnotations(record = {}) {
    reviewed=record.calibration?record:null
    mode = ''
    draft = []
    origin = record.origin ? record.origin.slice() : null
    contours = (record.contours || []).map(c => polygon(c, imgInfo))
    el.projection.value = record.projection || ''
    el.kind.value = 'solid'
    el.tag.value = ''
  }
  function annotate(next = '', error = '') {
    if (next !== mode) draft = []
    mode = next
    message()
    draw()
    update()
    if (error) {
      el.guide.classList.add('jm-error')
      el.guide.textContent = error
    }
  }
  function startAnnotation(next) {
    if (!el.projection.value) {
      annotate('', '请先选择这张截图的视角，再标记轮廓或蓝图锚点。')
      return el.projection.focus()
    }
    annotate(next)
  }
  function finishAnnotation() {
    try {
      contours.push(polygon({kind:el.kind.value,label:el.tag.value,points:draft},imgInfo))
      el.tag.value = ''
      annotate()
    } catch (err) { annotate(mode, err.message) }
  }
  function updateAnnotations() {
    el.annotations.hidden = points.length !== 4
    el.undo.textContent = mode === 'trace' ? '撤销顶点' : '撤销'
    el.reset.disabled = !points.length || !!mode
    el.retry.disabled = points.length <= 2 || !!mode
    el.undo.disabled = mode ? !draft.length : !points.length
    el.trace.hidden = el.anchor.hidden = !!mode
    el.anchor.textContent = origin ? '重标锚点' : '标锚点'
    el.finish.hidden = mode !== 'trace'
    el.finish.disabled = draft.length < 3
    el.cancelTrace.hidden = !mode
    el.projection.disabled = !!mode
    el.projection.options[0].disabled = !!origin || !!contours.length
    el.kind.disabled = el.tag.disabled = mode === 'anchor'
    el.guide.classList.remove('jm-error')
    if (mode === 'trace') {
      el.step.textContent = '已标 ' + draft.length + ' 个顶点'
      el.guide.textContent = '依次点选边缘，至少标三点。点击起点或“闭合轮廓”结束。'
    } else if (mode === 'anchor') {
      el.step.textContent = '点选蓝图锚点'
      el.guide.textContent = '在截图上标出家具的摆放原点。无法确定时可以不标。'
    } else {
      el.guide.textContent = '可选标注 · 同一张图可分多块描边。二维轮廓和拼接意图不代表游戏碰撞。'
    }
    const fragment = document.createDocumentFragment()
    function chip(caption,color,remove) {
      const btn = document.createElement('button')
      btn.textContent = caption + ' ×'
      btn.title = '移除' + caption
      btn.setAttribute('aria-label',btn.title)
      btn.style.borderLeftColor = color
      btn.disabled = !!mode
      btn.onclick = () => { remove(); annotate() }
      fragment.append(btn)
    }
    contours.forEach((c,i) => chip((i+1) + ' ' + regions[c.kind].title + (c.label ? ' · ' + c.label : ''),
      regions[c.kind].color, () => contours.splice(i,1)))
    if (origin) chip('蓝图锚点','#773b93',() => { origin = null })
    el.chips.replaceChildren(fragment)
  }
  function update() {
    summary()
    const i = axes.indexOf(el.axis.value), scale = el.scale.valueAsNumber, ref = el.ref.valueAsNumber
    el.step.textContent = !imgInfo ? '先打开截图' : ['① 点参照物起点','② 点参照物终点','③ 点家具起点','④ 点家具终点','四点已标记'][points.length]
    el.step.classList.toggle('jm-orange', points.length >= 2 && points.length < 4)
    el.zoom.disabled = !imgInfo
    updateAnnotations()
    el.refPx.textContent = points.length >= 2 ? fixed(distance(points[0], points[1])) + ' px' : '—'
    el.objPx.textContent = points.length >= 4 ? fixed(distance(points[2], points[3])) + ' px' : '—'
    el.actual.textContent = el.unit.textContent = '—'
    el.unitLabel.textContent = '折算 1 倍 · ' + labels[i]
    el.save.disabled = true
    el.warning.textContent = ''
    if (points.length !== 4) return
    try {
      const result = calculate(points, ref, scale)
      el.actual.textContent = fixed(result.lengthM) + ' 米'
      el.unit.textContent = fixed(result.unitLengthM) + ' 米'
      if (!currentModel()) el.warning.textContent = '请输入模型号，或搜索家具名后从列表选择。'
      else {
        if (result.angleDeg > 5) el.warning.textContent = '两段标线夹角约 ' + result.angleDeg.toFixed(1) + '°，建议选取同向参照。'
        else if (Math.min(result.referencePx,result.furniturePx) < 30) el.warning.textContent = '标线较短，建议改用更清晰的截图。'
        el.save.disabled = !!mode
      }
    } catch (err) { el.warning.textContent = err.message }
  }
  function draw() {
    if (!imgInfo || !dialog.open) return
    const {width, height} = imgInfo
    const ratio = Math.min(el.stage.clientWidth / width, el.stage.clientHeight / height) * Number(el.zoom.value)
    const w = Math.max(1, Math.floor(width * ratio)), h = Math.max(1, Math.floor(height * ratio))
    el.drawing.style.width = w + 'px'
    el.drawing.style.height = h + 'px'
    const canvas = el.canvas, ctx = canvas.getContext('2d')
    const density = Math.min(window.devicePixelRatio || 1, 2, 8192 / Math.max(w,h))
    canvas.width = Math.ceil(w * density)
    canvas.height = Math.ceil(h * density)
    ctx.scale(density,density)
    const project = ([x,y]) => [x*w/width,y*h/height]
    const mapped = points.map(project)
    ctx.font = 'bold 12px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    function region(c, number) {
      if (!c.points.length) return
      const color = regions[c.kind].color, path = c.points.map(project)
      ctx.save()
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(...path[0])
      for (let i=1;i<path.length;i++) ctx.lineTo(...path[i])
      if (number) {
        ctx.closePath()
        ctx.fillStyle = color + '45'
        ctx.fill()
      }
      ctx.strokeStyle = '#ffffffd0'; ctx.lineWidth = 4; ctx.stroke()
      if (!number || c.kind !== 'solid') ctx.setLineDash(c.kind === 'join' ? [3,3] : [9,4])
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = color
      ctx.lineWidth = 1.5
      ctx.strokeStyle = 'white'
      for (let i=0;i<path.length;i++) {
        ctx.beginPath()
        ctx.arc(...path[i], i ? 3 : (number ? 10 : 6), 0, 2*Math.PI)
        ctx.fill(); ctx.stroke()
      }
      if (number) {
        ctx.fillStyle = 'white'
        ctx.fillText(String(number), ...path[0])
      }
      ctx.restore()
    }
    contours.forEach((c,i) => region(c,i+1))
    if (mode === 'trace') region({points:draft,kind:el.kind.value})
    if (origin) {
      const [x,y] = project(origin)
      ctx.save()
      ctx.beginPath()
      ctx.arc(x,y,8,0,2*Math.PI)
      ctx.moveTo(x-15,y); ctx.lineTo(x+15,y)
      ctx.moveTo(x,y-15); ctx.lineTo(x,y+15)
      ctx.strokeStyle = 'white'; ctx.lineWidth = 5; ctx.stroke()
      ctx.strokeStyle = '#773b93'; ctx.lineWidth = 2.5; ctx.stroke()
      ctx.restore()
    }
    mapped.forEach(([x,y],i) => {
      const color = i < 2 ? '#007662' : '#b6501c'
      if (i % 2) {
        ctx.beginPath()
        ctx.moveTo(...mapped[i-1])
        ctx.lineTo(x,y)
        ctx.lineWidth = 4; ctx.strokeStyle = 'white'; ctx.stroke()
        ctx.lineWidth = 2; ctx.strokeStyle = color; ctx.stroke()
      }
      function mark(cx,cy,r) {
        ctx.beginPath(); ctx.arc(cx,cy,r,0,2*Math.PI)
        ctx.fillStyle = color; ctx.fill()
        ctx.strokeStyle = 'white'; ctx.lineWidth = 1.5; ctx.stroke()
      }
      mark(x,y,4)
      const lx = x + (x > w - 29 ? -16 : 16), ly = y + (y < 29 ? 16 : -16)
      mark(lx,ly,10)
      ctx.fillStyle = 'white'
      ctx.fillText(String(i+1),lx,ly)
    })
  }
  function changePoints(next) {
    points = next
    message()
    draw()
    update()
  }
  function resetScale() {
    scales = [1,1,1]
    el.scale.value = 1
  }
  async function imageFile(file,archived=false) {
    if (!file) return
    const token = ++request
    try {
      if (!/^image\/(png|jpeg|webp|bmp)$/.test(file.type)) throw Error('请使用 PNG、JPG、WebP 或 BMP 截图。')
      const source = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result)
        reader.onerror = () => reject(Error('无法读取图片。'))
        reader.readAsDataURL(file)
      })
      const image = new Image()
      image.src = source
      await image.decode()
      if (token !== request) return
      imgInfo = {name:file.name, width:image.naturalWidth, height:image.naturalHeight,archived}
      el.fileName.textContent = file.name + ' · ' + imgInfo.width + ' × ' + imgInfo.height
      el.fileName.title = el.fileName.textContent
      el.img.src = source
      el.zoom.value = '1'
      el.empty.hidden = true
      el.drawing.hidden = false
      loadAnnotations()
      changePoints([])
      return true
    } catch (err) { if (token === request) message(err.name === 'EncodingError' ? '截图无法解码，请重新选择图片。' : err.message, true) }
  }

  function renderLog() {
    summary()
    el.memory.textContent = memoryWarning || '新增记录保存在本机浏览器内，备份包含内置和新增记录，不含原图。'
    el.memory.classList.toggle('jm-error', !!memoryWarning)
    el.count.textContent = '测量记录 · ' + records.length + (builtinCount?'（内置 '+builtinCount+'）':'')
    el.download.disabled = !records.length
    const fragment = document.createDocumentFragment()
    for (let i=records.length-1;i>=0;i--) {
      const r=records[i], builtin=i<builtinCount
      const row = document.createElement('div')
      row.className = 'jm-row'
      const name = document.createElement('b'), file = document.createElement('small')
      name.textContent = (r.name ? r.name + ' · ' : '') + r.model
      file.textContent = (r.calibration?r.calibration.code+' · ':'')+r.image.name + (r.projection ? ' · ' + projections[r.projection] : '') +
        (r.contours.length ? ' · ' + r.contours.length + ' 处轮廓' : '') + (r.origin ? ' · 已标锚点' : '')
      file.title = r.image.name
      const label = labels[axes.indexOf(r.axis)]
      const result = document.createElement('span')
      result.textContent = label + '　' + fixed(r.lengthM) + ' 米 ÷ ' + r.scale + ' ≈ ' + fixed(r.unitLengthM) + ' 米'
      const check = document.createElement('button'), remove = document.createElement('button')
      check.textContent = '复查'
      remove.textContent = builtin?'内置':'移除'
      remove.disabled=builtin
      if (builtin) remove.title='来自工坊内置总库，可另行复测。'
      check.onclick = async () => {
        const archived=builtin&&library.photoSheets?.[r.image.name]
        if(archived&&(!imgInfo?.archived||imgInfo.name!==r.image.name)){
          const bytes=Uint8Array.from(atob(archived),c=>c.charCodeAt(0))
          if(!await imageFile(new File([bytes],r.image.name,{type:'image/png'}),true))return
        }
        if (!imgInfo || imgInfo.name !== r.image.name || imgInfo.width !== r.image.width || imgInfo.height !== r.image.height) {
          return message('请先打开原截图「' + r.image.name + '」再复查。', true)
        }
        el.model.value = r.model
        el.axis.value = r.axis
        resetScale()
        el.scale.value = scales[axes.indexOf(r.axis)] = r.scale
        el.ref.value = r.referenceM
        el.zoom.value = '1'
        loadAnnotations(r)
        changePoints(r.points.slice())
        updateModel()
        dialog.scrollTop = 0
      }
      if (!builtin) remove.onclick = () => { records.splice(i, 1); persist(); renderLog(); message('已移除该条记录。') }
      row.append(name,file,result,check,remove)
      fragment.append(row)
    }
    el.log.replaceChildren(fragment)
  }
  function appendUnique(incoming) {
    const known = new Set(records.map(key))
    let count = 0
    for (const r of incoming) {
      const code = key(r)
      if (known.has(code)) continue
      records.push(r)
      known.add(code)
      count++
    }
    return count
  }
  // 工坊启动时先恢复归档顺序，再加入本地独有的记录。旧版浏览器可能已缓存过内置项。
  // 加载期间不重写用户存储。导出时使用完整记录，浏览器仅保存用户新增的部分。
  function loadBuiltins(incoming) {
    if (!Array.isArray(incoming)) throw Error('内置截图测量记录应为数组。')
    const archived=Array.from(incoming,validate), local=records.slice(builtinCount)
    records=[]
    builtinCount=appendUnique(archived)
    appendUnique(local)
  }
  function addRecords(incoming) {
    const count=appendUnique(incoming)
    if (count) persist()
    if (dialog) renderLog()
    return count
  }
  function merge(incoming) {
    if (!Array.isArray(incoming)) throw Error('截图测量记录应为数组。')
    return addRecords(Array.from(incoming, validate))
  }
  function save() {
    const model = currentModel()
    try {
      const r = validate({model,name:library.models[model]?.[0] || '', measuredAt:new Date().toISOString(),
        image:imgInfo,points,axis:el.axis.value,scale:el.scale.valueAsNumber,referenceM:el.ref.valueAsNumber,
        projection:el.projection.value || null, contours, origin})
      // 复查校准排时若四点和标注未变，沿用原校准信息，避免同一测量被另计为手标记录。
      const unchanged=reviewed && key({...reviewed,calibration:null})===key(r)
      const added = addRecords([unchanged?reviewed:r])
      message(added ? '已保存为新记录，可重标家具继续使用同一参照。' : '相同测量已保存。')
    } catch (err) { message(err.message,true) }
  }
  function download() {
    const json = JSON.stringify({schema, source:'截图比例估算，非碰撞数据', pointOrder:['参照起点','参照终点','家具起点','家具终点'],
      pixelCoordinates:'原图左上角为零点，横轴向右、纵轴向下。轮廓首尾自动相连，origin 为手标或按校准排推算的蓝图锚点。',
      projections, contourKinds:Object.fromEntries(Object.entries(regions).map(([k,r])=>[k,r.title])), records}, null, 2)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([json], {type:'application/json'}))
    link.download = '家具截图测量-' + new Date().toISOString().slice(0,10) + '.json'
    dialog.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  function init() {
    dialog = document.createElement('dialog')
    dialog.className = 'jm-modal'
    dialog.setAttribute('aria-label','截图测量')
    dialog.innerHTML = html
    document.body.appendChild(dialog)
    el = Object.fromEntries([...dialog.querySelectorAll('[data-m]')].map(n => [n.dataset.m, n]))
    el.close.onclick = () => dialog.close()
    el.choose.onclick = el.empty.onclick = () => el.file.click()
    el.file.onchange = () => { imageFile(el.file.files[0]); el.file.value = '' }
    el.load.onclick = () => el.json.click()
    el.json.onchange = async () => {
      const file = el.json.files[0]
      el.json.value = ''
      if (!file) return
      try {
        const items = restore(await file.text())
        const count = addRecords(items)
        message('已合并 ' + count + ' 条记录，跳过 ' + (items.length-count) + ' 条重复项。')
      } catch (err) { message(err instanceof SyntaxError ? '无法读取 JSON，请检查文件内容。' : err.message, true) }
    }
    el.model.oninput = () => { resetScale(); updateModel() }
    el.axis.onchange = () => { el.scale.value = scales[axes.indexOf(el.axis.value)]; update() }
    el.scale.oninput = () => { scales[axes.indexOf(el.axis.value)] = el.scale.value; update() }
    el.ref.oninput = update
    el.canvas.onclick = event => {
      if (!imgInfo || (!mode && points.length >= 4)) return
      const box = el.canvas.getBoundingClientRect()
      const px = (v, max) => Math.min(max, Math.max(0, v * max))
      const p = [px((event.clientX-box.left)/box.width,imgInfo.width), px((event.clientY-box.top)/box.height,imgInfo.height)]
      if (mode === 'anchor') { origin = p; return annotate() }
      if (mode === 'trace') {
        if (draft.length >= 3 && distance(draft[0],p)*box.width/imgInfo.width <= 5) return finishAnnotation()
        if (draft.length && distance(draft[draft.length-1],p) < 0.01) return
        draft.push(p)
        return annotate('trace')
      }
      if (points.length%2 && distance(points[points.length-1],p) < 0.01) return message('请在另一端点选取。',true)
      changePoints([...points,p])
    }
    el.trace.onclick = () => startAnnotation('trace')
    el.anchor.onclick = () => startAnnotation('anchor')
    el.finish.onclick = finishAnnotation
    el.cancelTrace.onclick = () => annotate()
    el.kind.onchange = draw
    el.projection.onchange = update
    el.undo.onclick = () => {
      if (mode === 'trace') { draft.pop(); annotate('trace') }
      else changePoints(points.slice(0,-1))
    }
    el.retry.onclick = () => { loadAnnotations({projection:el.projection.value}); changePoints(points.slice(0,2)) }
    el.reset.onclick = () => { loadAnnotations(); changePoints([]) }
    el.zoom.onchange = draw
    el.save.onclick = save
    el.download.onclick = download
    observer = new ResizeObserver(draw)
    observer.observe(el.stage)
  }
  function open(lib, row = null) {
    if (!dialog) init()
    library = lib
    if (row?.model != null) {
      if (String(row.model) !== el.model.value) { points = points.slice(0,2); loadAnnotations() }
      el.model.value = row.model
      scales = axes.map((_,i) => positive(row.scale?.[i]) ? Number(row.scale[i].toPrecision(7)) : 1)
      el.scale.value = scales[axes.indexOf(el.axis.value)]
    }
    updateModel()
    renderLog()
    message()
    if (!dialog.open) dialog.showModal()
    draw()
  }
  scope.JXMeasure = {open, records: () => records.map(validate), loadBuiltins, merge, validate, storageWarning:()=>memoryWarning}
  if (typeof module === 'object' && module.exports) module.exports = {calculate, validate, restore, schema, key}
})(globalThis)
