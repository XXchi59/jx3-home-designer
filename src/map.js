function makePlan(canvas,lib,pick) {
  const g=canvas.getContext('2d'), $=id=>document.getElementById(id)
  let w=0,h=0,scale=1,dx=0,dy=0,plane='xz',points=[],visible=[],settings={},chosen=null,drag=null
  const project=p=>plane==='xz'?[p[0],p[2]]:plane==='xy'?[p[0],-p[1]]:[p[2],-p[1]]
  const screen=([x,y])=>[w*.5+dx+x*scale,h*.5+dy+y*scale]
  let hits=new Set()
  function fit(){
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
    for(const {xy:[x,y],frame} of points){
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
      if(frame){
        const [u,v]=frame.center,[a,c]=frame.span
        l=Math.min(l,u-a/2);r=Math.max(r,u+a/2);t=Math.min(t,v-c/2);b=Math.max(b,v+c/2)
      }
    }
    if(!points.length){l=t=-5;r=b=5}
    scale=Math.max(.00001,Math.min((w-78)/Math.max(3,r-l),(h-55)/Math.max(3,b-t),110))
    dx=-(l+r)/2*scale;dy=-(t+b)/2*scale
    draw()
  }
  function paint(x1,y1,x2,y2,c,width=1){
    g.strokeStyle=c;g.lineWidth=width;g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke()
  }
  function draw(){
    if(!w||!h)return
    g.clearRect(0,0,w,h)
    const [cx,cy]=screen([0,0]),unit=10**Math.floor(Math.log10(55/scale))
    const grid=[1,2,5,10].find(n=>unit*scale*n>=32)||10,step=unit*grid*scale
    if(step>0&&Number.isFinite(step)){
      for(let x=(cx%step+step)%step;x<w;x+=step)paint(x,0,x,h,'#9cae971f')
      for(let y=(cy%step+step)%step;y<h;y+=step)paint(0,y,w,y,'#9cae971f')
      paint(cx,0,cx,h,'#a3b19f60');paint(0,cy,w,cy,'#a3b19f60')
      g.font='11px Consolas,monospace';g.fillStyle='#607d70'
      const len=step>54?step:step*2
      paint(17,h-24,17+len,h-24,'#658071',1.5);paint(17,h-28,17,h-21,'#658071');paint(17+len,h-28,17+len,h-21,'#658071')
      g.fillText(+(len/scale).toPrecision(3)+' m',17,h-31)
    }
    const annotated=settings.known&&plane==='xz'&&settings.routes&&!settings.focused
    if(annotated&&settings.level!=='地下'){
      g.lineJoin='round';g.lineCap='round'
      for(const p of lib.paths){
        g.beginPath()
        p.line.forEach((v,i)=>{const xy=screen(v);if(i)g.lineTo(...xy);else g.moveTo(...xy)})
        g.lineWidth=Math.min(28,Math.max(2,p.width*scale));g.strokeStyle='#d7bf8d61';g.stroke()
        g.strokeStyle='#ad8742ba';g.lineWidth=1;g.setLineDash([4,4]);g.stroke();g.setLineDash([])
      }
    }
    visible=[]
    let selected=null
    function footprint(p,active){
      const f=p.frame
      if(!f)return
      const [x,y]=screen(f.center),[a,b]=f.span
      if(x+a*scale/2<0||y+b*scale/2<0||x-a*scale/2>w||y-b*scale/2>h)return
      const path=new Path2D()
      for(const loop of f.paths){
        if(!loop.length)continue
        path.moveTo(...screen(loop[0]))
        for(let i=1;i<loop.length;i++)path.lineTo(...screen(loop[i]))
        path.closePath()
      }
      p.path=path
      const hot=hits.has(p.item.before?.id)
      g.fillStyle=g.strokeStyle=active?'#b84c17':hot?'#a92963':p.color
      g.globalAlpha=active?.54:hot?.32:f.outline?.20:.07
      g.fill(path,'evenodd')
      g.globalAlpha=active||hot?1:.58;g.lineWidth=active?2:hot?1.6:.8
      if(!f.outline)g.setLineDash([4,3])
      g.stroke(path);g.setLineDash([]);g.globalAlpha=1
    }
    for(const p of points){
      p.path=null
      if(p.item!==chosen)footprint(p,false)
    }
    if(chosen){const p=points.find(p=>p.item===chosen);if(p)footprint(p,true)}
    const size=Math.min(5,Math.max(1.7,scale*.39))
    for(const p of points){
      const [x,y]=screen(p.xy)
      if(x<0||y<0||x>w||y>h)continue
      const {item}=p, row=item.before||item.after, color=p.color
      visible.push({item,x,y})
      if(chosen===item){selected=[x,y]}
      if(item.before&&item.after&&item.flags.includes('moved')){
        const [x2,y2]=screen(project(item.after.pos))
        paint(x,y,x2,y2,'#c5492b',1.4)
        g.beginPath();g.arc(x2,y2,4,0,7);g.strokeStyle='#c5492b';g.stroke()
      }
      g.fillStyle=color;g.globalAlpha=p.changed?1:0.8
      const radius=p.changed?Math.max(3,size):size
      if(p.box)g.fillRect(x-radius,y-radius,radius*2,radius*2)
      else {g.beginPath();g.arc(x,y,radius,0,Math.PI*2);g.fill()}
    }
    g.globalAlpha=1
    if(annotated&&points.length) {
      const placed=[]
      for(const m of lib.marks){
        if(settings.level!=='全部楼层'&&settings.level!==(m.y<0?'地下':'地表'))continue
        const [x,y]=screen([m.x,m.z])
        if(x<0||x>w||y<0||y>h)continue
        const text=m.code+'  '+m.name
        g.font='12px "Microsoft YaHei",sans-serif'
        const len=Math.ceil(g.measureText(text).width)+16
        const choices=[ [12,-21],[-len-12,-21],[12,8],[-len-12,8],[17,21],[-len-17,-47],[28,-52],[27,36] ]
        for(const [a,b] of choices) {
          const u=Math.round(x+a),v=Math.round(y+b)
          if(u<5||u+len>w-4||v<4||v+23>h-3||placed.some(([i,j,k])=>u<i+k+3&&u+len>i-3&&v<j+26&&v+26>j))continue
          placed.push([u,v,len])
          paint(x,y,u+(a<0?len:0),v+11,'#806134',1.1)
          g.fillStyle='#99502b';g.beginPath();g.arc(x,y,3.5,0,7);g.fill()
          g.fillStyle='#fffdf4f5';g.strokeStyle='#cbb995'
          g.beginPath();g.roundRect(u,v,len,22,4);g.fill();g.stroke()
          g.fillStyle='#6a4d2a';g.fillText(text,u+8,v+15)
          break
        }
      }
    }
    if(selected) {
      const [x,y]=selected
      g.beginPath();g.arc(x,y,10,0,Math.PI*2);g.strokeStyle='#fff';g.lineWidth=5;g.stroke();g.strokeStyle='#ba4220';g.lineWidth=2.5;g.stroke()
    }
    if(!points.length){g.font='14px Microsoft YaHei';g.fillStyle='#627368';g.textAlign='center';g.fillText('当前筛选下没有点位',w/2,h/2);g.textAlign='left'}
  }
  const loc=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]}
  function nearest([a,b]){
    let best=null,dist=144
    for(const {item,x,y} of visible){
      const d=(x-a)**2+(y-b)**2
      if(d<dist){dist=d;best=item}
    }
    if(best)return best
    const d=window.devicePixelRatio||1
    let area=Infinity
    for(const p of points){
      if(!p.path)continue
      const [x,y]=screen(p.frame.center),[u,v]=p.frame.span
      if(u*v>=area||Math.abs(a-x)>scale*u/2+1||Math.abs(b-y)>scale*v/2+1)continue
      if(g.isPointInPath(p.path,a*d,b*d,'evenodd')){best=p.item;area=u*v}
    }
    return best
  }
  function zoom(f,x=w/2,y=h/2){
    const k=Math.min(450,Math.max(.00001,scale*f))/scale
    dx=(dx-x+w/2)*k+x-w/2;dy=(dy-y+h/2)*k+y-h/2;scale*=k;draw()
  }
  canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(-Math.sign(e.deltaY)*.22),...loc(e))}
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[...loc(e),dx,dy];$('hover').hidden=true}
  canvas.onpointermove=e=>{
    const [x,y]=loc(e)
    if(drag){dx=drag[2]+x-drag[0];dy=drag[3]+y-drag[1];draw();return}
    const item=nearest([x,y]), tip=$('hover')
    tip.hidden=!item
    if(item){
      const r=item.before||item.after
      tip.textContent=r.name+' · #'+r.id+' · '+r.pos.map(n=>+n.toFixed(2)).join(' / ')+' m'
      tip.style.left=Math.max(3,Math.min(x+15,w-tip.offsetWidth-6))+'px'
      tip.style.top=Math.max(3,Math.min(y+15,h-tip.offsetHeight-6))+'px'
    }
  }
  canvas.onpointerup=e=>{
    const [x,y]=loc(e)
    if(drag&&Math.hypot(x-drag[0],y-drag[1])<5){const it=nearest([x,y]);if(it)pick(it)}
    drag=null
  }
  canvas.onpointercancel=()=>drag=null
  canvas.onpointerleave=()=>$('hover').hidden=true
  new ResizeObserver(()=>{
    if(canvas.hidden)return
    const d=window.devicePixelRatio||1
    w=canvas.clientWidth;h=canvas.clientHeight;canvas.width=w*d;canvas.height=h*d;g.setTransform(d,0,0,d,0,0)
    fit()
  }).observe(canvas)
  return {
    fit,zoom,
    focus(){if(chosen)this.select(chosen,true,hits)},
    ensureVisible(){
      const p=points.find(p=>p.item===chosen)
      if(!p||!w||!h)return
      const [x,y]=p.xy,[u,v]=p.frame?.center||p.xy,[a,b]=p.frame?.span||[0,0]
      const l=Math.min(x,u-a/2),r=Math.max(x,u+a/2),t=Math.min(y,v-b/2),bottom=Math.max(y,v+b/2)
      const [x1,y1]=screen([l,t]),[x2,y2]=screen([r,bottom])
      const mx=Math.min(64,w*.125),my=Math.min(60,h*.15)
      if(x1>=mx&&y1>=my&&x2<=w-mx&&y2<=h-my)return
      scale=Math.min(scale,.75*w/Math.max(.01,r-l),.7*h/Math.max(.01,bottom-t))
      dx=-(l+r)*scale/2;dy=-(t+bottom)*scale/2
      draw()
    },
    update(items,opts) {
      settings=opts;plane=opts.plane;chosen=null;hits.clear()
      points=items.map(item=>{
        const row=item.before||item.after
        const changed=item.flags.some(f=>f!=='renumbered')
        const light=/雾|光源|灯|烛|特效/.test(row.name)||row.kind==='light'
        const box=!light&&(/建筑|构件|建材/.test(row.group)||row.category==='base'||row.kind==='structure')
        const step=row.type===9&&JXBasement.sizeOf(row.model)
        const frame=opts.geometry?JXDesign.project(row,step?{size:[step,step,step],localCenter:[0,-step/2,0]}:opts.geometry[row.model],plane):null
        return {item,frame,xy:project(row.pos),changed,box,color:changed?'#ca5033':light?'#c78b34':box?'#425575':'#31796b'}
      }).sort((a,b)=>Number(a.changed)-Number(b.changed))
      $('axes').textContent={xz:'X →   Z ↓',xy:'X →   Y ↑',zy:'Z →   Y ↑'}[plane]
      $('mapcount').textContent=items.length.toLocaleString('en-US')+' 个点 · '+points.filter(p=>p.frame?.outline).length+' 个轮廓 · 虚线为外框'
      if(!opts.retain)fit()
      else draw()
    },
    select(item,recenter=false,related=[]){
      chosen=item;hits=new Set(related)
      if(item&&recenter){
        const f=points.find(p=>p.item===item)?.frame
        const [a,b]=f?.center||project((item.before||item.after).pos)
        if(f&&w&&h)scale=Math.min(450,.75*w/Math.max(.01,f.span[0]),.7*h/Math.max(.01,f.span[1]))
        else scale=Math.min(450,Math.max(scale,40))
        dx=-a*scale;dy=-b*scale
      }
      draw()
    }
  }
}
