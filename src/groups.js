;(function (scope) {
  'use strict'
  const schema = 'jx3.groups.v1'
  const techniques = ['借形','穿插','嵌套','承托','拼接','遮挡','叠放','其他']
  const passage = ['待验证','可通行','局部可通行','不可通行','无需通行']
  const kinds = {furniture:'家具',base:'基座',structure:'结构',light:'灯光节点',part:'内建件'}
  const identity = [0,0,0,1]
  const has = (obj,k) => Object.prototype.hasOwnProperty.call(obj,k)
  function check(ok, msg) { if (!ok) throw Error(msg) }
  function text(s, label, max = 256, required = false) {
    if (s == null && !required) return ''
    check(typeof s === 'string' && s.length <= max && (!required || s.trim()) && !s.includes('\0'), label + '无效或过长。')
    return s
  }
  function id(n, optional = false) {
    if (optional && n == null) return null
    check(Number.isInteger(n) && n >= 0 && n <= 0xffffffff, '实例号、模型号或挂点编号无效。')
    return n
  }
  function vec(v, length = 3) {
    check(Array.isArray(v) && v.length === length && v.every(Number.isFinite), '坐标或朝向数据无效。')
    if (length === 4) check(Math.abs(1-Math.hypot(...v)) < .01, '旋转四元数无效。')
    return v.slice()
  }
  function scale(v) {
    const a = vec(typeof v === 'number' ? [v,v,v] : v)
    check(a.every(x => x > 0), '缩放倍率须大于零。')
    return a
  }
  function socket(s) {
    return {type:id(s.type), index:id(s.index,true), posM:vec(s.posM), quat:vec(s.quat,4), scale:scale(s.scale)}
  }
  function entry(r) {
    check(r && has(kinds,r.kind) && has(kinds,r.category ?? r.kind), '组合中含未知节点。')
    check(Array.isArray(r.socketChain) && r.socketChain.length <= 2048, '挂接路径无效。')
    check(typeof r.picked === 'boolean' && Number.isInteger(r.depth) && r.depth >= 0 && r.depth <= 2048,'层级或勾选信息无效。')
    return {
      id:id(r.id), key:text(r.key,'键'), model:id(r.model,true), name:text(r.name,'家具名称',512,true),
      kind:r.kind, category:r.category ?? r.kind, group:text(r.group,'分类'), area:text(r.area,'场景'), role:text(r.role,'用途'),
      level:text(r.level,'楼层'), type:id(r.type,true), top:id(r.top,true), connections:id(r.connections,true),
      parentId:id(r.parentId,true), parentFurnitureId:id(r.parentFurnitureId,true), socket:text(r.socket,'挂点',16384),
      socketChain:r.socketChain.map(socket), picked:r.picked, depth:r.depth,
      pos:vec(r.pos), quat:vec(r.quat,4), scale:scale(r.scale), local:vec(r.local),
      localQuat:vec(r.localQuat ?? identity,4), localScale:scale(r.localScale ?? r.scale)
    }
  }
  function entries(rows) {
    check(Array.isArray(rows) && rows.length && rows.length <= 100000,'请选取要记录的家具。')
    const out = rows.map(entry), byId = new Map(out.map(r => [r.id,r]))
    check(byId.size === out.length,'组合里出现重复实例。')
    check(out.some(r => r.picked), '请至少勾选一件家具。')
    // Some parents may legitimately be outside the selected group.
    for (const key of ['parentId','parentFurnitureId']) {
      const done = new Set()
      for (const r of out) {
        const chain = new Set()
        for (let p=r; p && !done.has(p.id); p=byId.get(p[key])) {
          check(!chain.has(p.id), '挂接关系形成循环。')
          chain.add(p.id)
        }
        for (const k of chain) done.add(k)
      }
    }
    return out
  }
  function unit(q) {
    const n = Math.hypot(...q)
    return q.map(x => x/n)
  }
  function mul([x,y,z,w],[a,b,c,d]) {
    return unit([w*a+x*d+y*c-z*b, w*b+y*d+z*a-x*c, w*c+z*d+x*b-y*a, w*d-x*a-y*b-z*c])
  }
  function rotate([a,b,c],[x,y,z,w]) {
    const u=y*c-z*b,v=z*a-x*c,t=x*b-y*a
    return [a+2*(w*u+y*t-z*v), b+2*(w*v+z*u-x*t), c+2*(w*t+x*v-y*u)]
  }
  // Rigid frame only. Scaling the origin furniture does not redefine a metre.
  function relative(r, origin) {
    if (r.id === origin.id) return {posM:[0,0,0],quat:identity.slice(),scale:r.scale.slice()}
    const [x,y,z,w] = unit(origin.quat), inverse = [-x,-y,-z,w]
    return {posM:vec(rotate(r.pos.map((v,i) => v-origin.pos[i]),inverse)),quat:mul(inverse,r.quat),scale:r.scale.slice()}
  }
  function source(info) {
    check(typeof info?.token === 'string' && /^[a-f0-9]{32}$/i.test(info.token), '蓝图来源校验值无效。')
    return {name:text(info.name,'蓝图名',1024,true), token:info.token}
  }
  function record(r) {
    check(typeof r?.id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(r.id), '组合编号无效。')
    check(typeof r.updatedAt === 'string' && r.updatedAt.length < 64 && Number.isFinite(Date.parse(r.updatedAt)), '保存时间无效。')
    check(Array.isArray(r.techniques) && r.techniques.length <= techniques.length && r.techniques.every(t=>techniques.includes(t)), '搭配手法无效。')
    check(passage.includes(r.passability), '通行信息无效。')
    const clean = entries(r.entries)
    const origin = clean.find(it => it.id === r.originId)
    check(origin, '组合原点不在成员中。')
    for (const e of clean) e.relative = relative(e,origin)
    return {id:r.id, updatedAt:r.updatedAt, source:source(r.source),
      name:text(r.name,'组合名称',80,true).trim(), purpose:text(r.purpose,'实际用途',160,true).trim(),
      techniques:[...new Set(r.techniques)], notes:text(r.notes,'适用说明',3000), passability:r.passability,
      originId:origin.id, entries:clean}
  }
  function validate(rows) {
    check(Array.isArray(rows), '组合记录不是数组。')
    return rows.map(record)
  }
  function decode(json) {
    check(typeof json === 'string' && json.length <= 64*1024*1024,'组合文件过大。')
    let content
    try { content = JSON.parse(json.replace(/^\uFEFF/,'')) } catch { throw Error('无法解析 JSON，已有记录未改动。') }
    check(content?.schema === schema,'请选择此工具导出的家具组合 JSON。')
    return validate(content.records)
  }
  function encode(rows) {
    return JSON.stringify({schema, axes:'XYZ，Y 向上，单位米。四元数 XYZW。relative 为以原点家具朝向记录的相对姿态，保留原倍率。',records:rows})
  }
  const uid = () => scope.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
  let stored = [], warning = '', storageBlocked = false, dialog
  if (scope.document) {
    try {
      const json = scope.localStorage.getItem(schema)
      if (json) stored = decode(json)
    } catch {
      storageBlocked = true
      warning = '浏览器存储不可读，原存档不会被覆盖。新增内容仅在本页保留，请导出 JSON。'
    }
  }
  function persist(next) {
    const json = encode(next)
    if (!storageBlocked && scope.document) {
      try { scope.localStorage.setItem(schema,json); warning = '' }
      catch { warning = '浏览器未能写入存储。本次改动仅在本页保留，关闭前请导出 JSON。' }
    }
    stored = next
    if (scope.document) scope.dispatchEvent(new Event('jxgroupschange'))
  }
  function merge(rows) {
    const incoming = validate(rows), all = stored.slice()
    const fingerprint = r => JSON.stringify({...r,id:''})
    const existing = new Set(all.map(fingerprint)), ids = new Set(all.map(r=>r.id))
    for (const r of incoming) {
      const key = fingerprint(r)
      if (existing.has(key)) continue
      existing.add(key)
      if (ids.has(r.id)) r.id = uid()
      ids.add(r.id)
      all.push(r)
    }
    const added = all.length - stored.length
    if (added) persist(all)
    return added
  }
  const api = {open, records:()=>validate(stored), merge, validate, relative, schema, get warning(){return warning}}
  if (typeof module === 'object' && module.exports) module.exports = api
  else scope.JXGroups = api

  function el(tag, value, className) {
    const n = document.createElement(tag)
    if (value != null) n.textContent = value
    if (className) n.className = className
    return n
  }
  const fmt = v => v.map(n=>Number(n.toFixed(4))).join(' / ')
  function open(rows = [], sourceInfo) {
    if (dialog?.open) dialog.close()
    const dlg = dialog = el('dialog',null,'jx-groups')
    dlg.setAttribute('aria-labelledby','jg-title')
    dlg.innerHTML = `
      <div class="jg-title">
        <h2 id="jg-title">家具组合</h2>
        <button data-jg="export">导出 JSON</button>
        <button data-jg="import">恢复 JSON</button>
        <input data-jg="file" type="file" accept=".json,application/json" hidden>
        <button data-jg="close">关闭</button>
      </div>
      <div class="jg-choose">
        <label>查看组合 <select data-jg="choose"></select></label>
        <small data-jg="count"></small>
        <button data-jg="delete">删除</button>
      </div>
      <div data-jg="notice" hidden role="status"></div>
      <div data-jg="warning" hidden></div>
      <div data-jg="empty">
        <h3>从家具清单开始</h3>
        <p>关闭此窗口，在下方清单勾选组合用到的家具，再打开家具组合。还可以从 JSON 恢复以前保存的组合。</p>
      </div>
      <div class="jg-content" data-jg="content" hidden>
        <form data-jg="form">
          <label>组合名称<input data-jg="name" required maxlength="80" placeholder="例如，双层花案"></label>
          <label>实际用途<input data-jg="purpose" required maxlength="160" placeholder="组合后能做什么"></label>
          <fieldset><legend>搭配手法 · 可多选</legend><div data-jg="techniques"></div></fieldset>
          <label>人物通行<select data-jg="passability"></select></label>
          <label>适用说明<textarea data-jg="notes" maxlength="3000" rows="3" placeholder="适用位置、拼接顺序、实景测试结果"></textarea></label>
          <div class="jg-save"><button type="submit" class="primary" data-jg="save">保存组合</button><button type="button" data-jg="copy">另存一份</button></div>
          <p>只保存组合笔记和姿态数据，不改写蓝图。导出 JSON 可备份所有已保存的组合。</p>
        </form>
        <div class="jg-members">
          <label>组合原点<select data-jg="origin"></select></label>
          <p data-jg="summary"></p>
          <small>坐标以原点家具的朝向为准，XYZ 单位米，Y 向上，倍率保持不变。展开可查看原始姿态。</small>
          <div data-jg="rows"></div>
          <div class="jg-pages">
            <input data-jg="search" type="search" aria-label="搜索组合成员" placeholder="名称、模型号或实例号">
            <button data-jg="prev">上一页</button><small data-jg="page"></small><button data-jg="next">下一页</button>
          </div>
        </div>
      </div>`
    const $ = k => dlg.querySelector('[data-jg="'+k+'"]')
    function notify(message='',error=false) {
      $('notice').textContent = message
      $('notice').hidden = !message
      $('notice').classList.toggle('jg-error',error)
      $('warning').textContent = warning
      $('warning').hidden = !warning
    }
    const guard = fn => async e => { try { await fn(e) } catch (err) { notify(err.message,true) } }
    const checks = techniques.map(t=>{
      const label = el('label'), check = el('input')
      check.type = 'checkbox'; check.value = t
      label.append(check,t); $('techniques').append(label)
      return check
    })
    for (const value of passage) $('passability').add(new Option(value,value))
    let draft = null, value = null, page = 0, askDelete = false, dirty = false
    const pageSize = 25
    function cancelDelete() { askDelete = false; $('delete').textContent = '删除' }
    function refreshList(key) {
      const pick = $('choose')
      pick.replaceChildren()
      if (draft) pick.add(new Option('本次勾选 · '+draft.entries.length+' 个实例',''))
      for (const g of stored) pick.add(new Option(g.name+' · '+g.purpose+'（'+g.entries.length+'）',g.id))
      if (!pick.options.length) pick.add(new Option('暂无组合',''))
      pick.value = key
      pick.disabled = !stored.length
      $('count').textContent = '已保存 '+stored.length+' 组'
      $('export').disabled = !stored.length
    }
    function choose(key) {
      value = stored.find(r=>r.id === key) || draft || stored[0]
      dirty = false
      refreshList(value?.id || '')
      cancelDelete()
      $('delete').hidden = $('copy').hidden = !value?.id
      $('content').hidden = !value
      $('empty').hidden = !!value
      if (!value) return
      for (const prop of ['name','purpose','notes','passability']) $(prop).value = value[prop]
      for (const c of checks) c.checked = value.techniques.includes(c.value)
      $('origin').replaceChildren()
      const options = document.createDocumentFragment()
      for (const r of value.entries) options.append(new Option(r.name+'  #'+r.id+(r.picked ? ' · 已勾选' : ''),String(r.id)))
      $('origin').append(options)
      $('origin').value = String(value.originId)
      $('search').value = ''
      $('save').textContent = value.id ? '保存修改' : '保存组合'
      $('summary').textContent = value.source.name+' · 勾选 '+value.entries.filter(r=>r.picked).length+' / 共 '+value.entries.length+' 个实例'
      $('summary').title = value.source.token
      page = 0
      renderRows()
    }
    function renderRows() {
      const origin = value.entries.find(r=>r.id === Number($('origin').value))
      const q = $('search').value.trim().toLowerCase()
      const subset = value.entries.filter(r=>!q || [r.name,r.model,r.id,r.area,r.role].join(' ').toLowerCase().includes(q))
      const count = Math.max(1,Math.ceil(subset.length/pageSize))
      page = Math.max(0,Math.min(page,count-1))
      $('page').textContent = (page+1)+' / '+count
      $('prev').disabled = !page
      $('next').disabled = page + 1 >= count
      const list = $('rows')
      list.replaceChildren()
      list.scrollTop = 0
      if (!subset.length) list.append(el('p','未找到匹配的成员。'))
      for (const r of subset.slice(page*pageSize,(page+1)*pageSize)) {
        const rel = relative(r,origin)
        const block = el('details'), title = el('summary')
        title.style.paddingLeft = 11+Math.min(6,r.depth)*11+'px'
        title.append(el('b',r.name),el('small','#'+r.id+' · '+(r.picked ? '勾选' : '随附')+(origin.id===r.id?' · 原点':'')),
          el('span',fmt(rel.posM)+' m'))
        block.append(title)
        const dl = el('dl')
        const line = (label,v) => dl.append(el('dt',label),el('dd',v))
        line('类型 / 模型',kinds[r.category]+' / '+(r.model ?? '—'))
        if (r.area || r.role) line('场景及用途',[r.area,r.role].filter(Boolean).join(' · '))
        line('上级实例',r.parentId ?? '无')
        if (r.parentFurnitureId != null) line('上级家具',r.parentFurnitureId)
        if (r.socket) line('挂点路径',r.socket)
        line('相对旋转',fmt(rel.quat))
        line('原始倍率',fmt(r.scale))
        line('原图坐标',fmt(r.pos))
        line('原图旋转',fmt(r.quat))
        line('局部坐标',fmt(r.local))
        line('局部旋转',fmt(r.localQuat))
        line('局部倍率',fmt(r.localScale))
        for (const s of r.socketChain) {
          const layer = s.index == null ? '中间层' : '挂点'
          line(layer+' '+s.type+(s.index == null ? '' : '.'+s.index),fmt(s.posM)+' m')
          line(layer+'旋转',fmt(s.quat))
          line(layer+'倍率',fmt(s.scale))
        }
        line('旋转分量','X / Y / Z / W')
        block.append(dl)
        list.append(block)
      }
    }
    function save(copy) {
      if (!$('form').reportValidity()) return
      const r = record({...value,id:copy ? uid() : value.id || uid(), updatedAt:new Date().toISOString(),
        originId:Number($('origin').value),name:$('name').value,purpose:$('purpose').value,notes:$('notes').value,
        passability:$('passability').value,techniques:checks.filter(c=>c.checked).map(c=>c.value)})
      persist([r,...stored.filter(item=>item.id !== r.id)])
      choose(r.id)
      notify('已记录「'+r.name+'」，共 '+r.entries.length+' 个实例。')
    }
    $('form').onsubmit = guard(e => {e.preventDefault();save(false)})
    $('copy').onclick = guard(()=>save(true))
    $('form').oninput = () => {dirty = true;cancelDelete();notify()}
    $('origin').onchange = () => {dirty = true;cancelDelete();renderRows()}
    $('search').oninput = () => {page=0;renderRows()}
    $('prev').onclick = () => {page--;renderRows()}
    $('next').onclick = () => {page++;renderRows()}
    $('choose').onchange = () => {
      if (dirty && !scope.confirm('当前修改尚未保存，切换组合会放弃修改。继续吗？')) {
        $('choose').value = value.id || ''
        return
      }
      choose($('choose').value)
      notify()
    }
    $('delete').onclick = guard(() => {
      if (!askDelete) { askDelete=true; $('delete').textContent='确认删除'; notify('再点一次以删除「'+value.name+'」。'); return }
      persist(stored.filter(r=>r.id!==value.id))
      choose('')
      notify('已移除这一组记录。')
    })
    $('export').onclick = guard(() => {
      const url = URL.createObjectURL(new Blob([encode(stored)], {type:'application/json'}))
      const a = el('a')
      a.download = '家具组合.json'; a.href = url
      dlg.append(a); a.click(); a.remove()
      setTimeout(()=>URL.revokeObjectURL(url),30000)
    })
    $('import').onclick = () => {cancelDelete();$('file').click()}
    $('file').onchange = guard(async e => {
      const file = e.target.files[0]
      e.target.value = ''
      if (!file) return
      check(file.size <= 64*1024*1024,'组合文件超过 64 MB，请分批恢复。')
      const restored = decode(await file.text())
      const added = merge(restored)
      if (!dirty && added) choose(stored[stored.length-added].id)
      else refreshList(value?.id || '')
      notify('新增 '+added+' 组，跳过重复记录 '+(restored.length-added)+' 组。')
    })
    $('close').onclick = () => dlg.close()
    dlg.addEventListener('close',()=>{dlg.remove();if(dialog===dlg)dialog=null},{once:true})
    document.body.append(dlg)
    try {
      if (rows.length) {
        const items = entries(rows)
        draft = {id:'',entries:items,originId:items.find(r=>r.picked).id,source:source(sourceInfo),
          name:'',purpose:'',notes:'',techniques:[],passability:passage[0]}
      }
      choose('')
      notify()
    } catch (err) {choose('');notify(err.message,true)}
    dlg.showModal()
    return dlg
  }
})(globalThis)
