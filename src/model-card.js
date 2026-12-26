;(function(scope){
  'use strict'
  const labels={XY:'正视',ZY:'侧视',XZ:'俯视'}
  const safe=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]))
  const f=x=>Number.isFinite(x)?(x!==0&&Math.abs(x)<.0001?x.toPrecision(2):+x.toFixed(4)):'—'
  const dim=a=>a?.map(f).join(' × ')+' m'
  function priority(m,id){
    if(!m)return ''
    if(!m.mesh&&Number(id)===19417)return '待补齐'
    return (m.mesh?!m.confirmed:m.review?.includes('部分静态子件待核验'))?'可选补齐':''
  }
  function view(m,plane,scale,shared){
    const [i,j]=JXDesign.views[plane.toLowerCase()],a=m.size[i]*scale[i],b=m.size[j]*scale[j]
    const v=m.mesh?.views[plane]
    const factor=Math.min(212/(shared||a||1),154/(shared||b||1)),w=a*factor,h=b*factor
    const left=(236-w)/2,top=(178-h)/2
    let shape=''
    if(v){
      const [u,z]=v
      const d=JXDesign.loops(v).map(loop=>'M'+loop.map(p=>p.join(',')).join('L')+'Z').join('')
      shape='<svg x="'+left+'" y="'+top+'" width="'+w+'" height="'+h+'" preserveAspectRatio="none" viewBox="0 0 '+u+' '+z+'"><path d="'+d+'" fill="#26776d" fill-rule="evenodd"/></svg>'
      if(m.opening&&m.openingPlane===plane){
        const [x0,y0,x1,y1]=m.opening.rectPx
        shape+='<rect x="'+(left+x0*w/u)+'" y="'+(top+y0*h/z)+'" width="'+((x1-x0)*w/u)+'" height="'+((y1-y0)*h/z)+'" fill="#efb15f44" stroke="#b35e24" stroke-dasharray="4 2"/>'
      }
    }
    return '<figure><figcaption>'+labels[plane]+' <small>'+plane+'</small></figcaption><svg role="img" aria-label="'+labels[plane]+'" viewBox="0 0 236 178">'+
      '<rect x="'+left+'" y="'+top+'" width="'+Math.max(.15,w)+'" height="'+Math.max(.15,h)+'" fill="#e0ede8" stroke="#7c9c8f" stroke-dasharray="4 3"/>'+shape+
      (!v?'<text x="118" y="94" fill="#526c63" font-size="17" text-anchor="middle">'+(a&&b?'外框参考':'侧向无厚度')+'</text>':'')+
      '</svg><small>'+f(a)+' × '+f(b)+' m</small></figure>'
  }
  function strip(m,id,scale=[1,1,1]){
    if(!m)return ''
    const title=m.brush?m.brush.mode+' · '+m.brush.units.length+' 个单元':m.mesh?'模型三视图':'模型外框'
    return '<button type="button" class="model-card" data-model-card="'+id+'"><span><b>'+title+'</b><em>查看详情　↗</em></span>'+
      (m.size?'<strong class="mc-size">'+dim(m.size.map((v,i)=>v*scale[i]))+'</strong>':'')+
      (m.size?'<span class="orthos">'+Object.keys(labels).map(p=>view(m,p,scale)).join('')+'</span>':'')+
      '<small>'+[priority(m,id),safe(m.confirmed?m.method:'关联待核 · '+m.method),m.plant?.check?'边界待复核':''].filter(Boolean).join(' · ')+'</small></button>'
  }
  function open(lib,id,scale=[1,1,1]){
    const m=lib.design[id]
    if(!m)return
    const dlg=document.createElement('dialog')
    dlg.className='model-sheet'
    const active=scale.some(x=>x!==1)
    const row=(label,value)=>value?'<dt>'+label+'</dt><dd>'+safe(value)+'</dd>':''
    dlg.innerHTML='<header><div><small>'+safe(lib.models[id][1])+'　/　'+id+'</small><h2>'+safe(m.name)+'</h2></div><button type="button">关闭</button></header>'+
      '<div class="model-content"><div class="model-line"><b>'+safe(m.method)+'</b>'+(m.mesh?'<button class="orbit" type="button">旋转查看 3D</button>':'')+(m.size?'<label><input type="checkbox" checked> 三图同尺度</label>':'')+'</div>'+
      (!m.confirmed?'<p class="model-warning">编号关联待核，仅供查阅。</p>':'')+
      (m.plant?'<p class="model-warning">'+(m.plant.check?'边界待复核。':'')+'灰模保留叶片所在的整个三角面。枝叶交叠可以是有意的，拼接时请对照树干、石座或建筑边缘。</p>':'')+
      (m.size?'<div class="orthos"></div><p>视图沿模型局部轴投影，保留透明材质所在的三角面。虚线表示外框，橙色表示投影空白区。</p>':'')+
      '<dl>'+row('补齐优先级',priority(m,id))+row(m.plant?'灰模宽高深':'原始宽高深',m.size&&dim(m.size))+row('当前倍率',active&&scale.map(f).join(' / '))+
      row('缩放后宽高深',m.size&&active&&dim(m.size.map((v,i)=>v*scale[i])))+
      row('局部中心',m.center&&m.center.map(f).join(' / ')+' m')+
      (m.plant?row(m.plant.method,dim(m.plant.original))+
        row('原框局部中心',m.plant.originalCenter.map(f).join(' / ')+' m')+
        row('灰模与原框最大差',f(m.plant.deltaM*1000)+' mm')+
        row('子件与缓存最大差',m.plant.partDeltaM!=null&&f(m.plant.partDeltaM*1000)+' mm')+
        row('多层与引擎最大差',m.plant.engineDeltaM!=null&&f(m.plant.engineDeltaM*1000)+' mm'):'')+
      row('原家园模型框',m.house&&dim(m.house))+row('原房屋放置框',m.placement&&dim(m.placement))+
      row('原规格',lib.geometry[id]?.size?.some(Number.isFinite)&&dim(lib.geometry[id].size))+
      row('三角面数',m.triangles?.toLocaleString('zh-CN'))+
      row('原投影开口',m.opening&&f(m.opening.widthM)+' × '+f(m.opening.heightM)+' m，底距 '+f(m.opening.bottomFromFrameM)+' m')+
      row('复核提示',m.review?.join('、'))+row('模型路径',m.resourcePath)+'</dl>'+
      (m.brush?'<h3>'+safe(m.brush.mode)+'</h3><p>笔刷无固定整件尺寸。单元按资源路径或基名关联，布局和连接方式待核。</p>'+
        m.brush.units.map(([name,size])=>'<div class="model-unit"><span>'+safe(name)+'</span><b>'+dim(size)+'</b></div>').join(''):'')+
      '<p class="model-disclaimer">预排时以模型原点对齐蓝图点位。外框、开口和几何中心不代表游戏锚点、碰撞或通行。</p></div>'
    if(m.size){
      const input=dlg.querySelector('input')
      const refresh=()=>{const max=input.checked?Math.max(...m.size.map((v,i)=>v*scale[i])):0
        dlg.querySelector('.orthos').innerHTML=Object.keys(labels).map(p=>view(m,p,scale,max)).join('')}
      input.onchange=refresh;refresh()
    }
    dlg.querySelector('button').onclick=()=>dlg.close()
    let cleanup
    if(m.mesh){
      const toggle=dlg.querySelector('.orbit'),strip=dlg.querySelector('.orthos')
      const stage=document.createElement('div')
      stage.hidden=true;stage.className='model-stage'
      stage.innerHTML='<canvas aria-label="可旋转的独立模型"></canvas><span>加载本地网格…</span>'
      strip.before(stage)
      let started=false
      toggle.onclick=async()=>{
        stage.hidden=!stage.hidden;strip.hidden=!stage.hidden
        dlg.querySelector('.model-line label').hidden=!stage.hidden
        toggle.textContent=stage.hidden?'旋转查看 3D':'返回三视图'
        if(started)return
        started=true
        const status=stage.querySelector('span')
        try{
          cleanup=await JXView3D.inspectModel(stage.querySelector('canvas'),m,scale)
          if(!dlg.isConnected){cleanup?.();return}
          status.textContent='拖动旋转 · 滚轮缩放 · 双击复位'
        }catch(e){status.textContent='无法打开网格，请检查本地 models/packs 文件夹或 WebGL 2。三视图仍可查看。'}
      }
    }
    dlg.onclose=()=>{cleanup?.();dlg.remove()}
    document.body.append(dlg);dlg.showModal()
  }
  scope.JXModelCard={strip,open,dim,f,priority}
})(globalThis)
