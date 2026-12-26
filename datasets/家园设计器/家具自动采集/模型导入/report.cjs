'use strict'
const {round}=require('./projection.cjs')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const fmt=x=>x==null?'—':Number(x.toFixed(4))
function csv(rows){
  return '\uFEFF'+rows.map(row=>row.map(val=>{
    let s=String(val??'')
    if(typeof val==='string'&&/^\s*[=+@-]/.test(s))s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }).join(',')).join('\r\n')+'\r\n'
}
function diagram(item,m){
  const ink='#122e39',gray='#506778',sea='#007a75',orange='#be4b16'
  const parts=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1320 850" width="1320" height="850" font-family="Microsoft YaHei, sans-serif">',
    '<title>'+esc(item.model+' '+item.name)+' · 本地模型核对</title>',
    '<rect width="1320" height="850" fill="#edf3f5"/>']
  const text=(x,y,s,size=16,color=ink,bold=false)=>parts.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" font-weight="'+(bold?700:400)+'">'+esc(s)+'</text>')
  const box=(x,y,w,h,fill,r=12)=>parts.push('<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+fill+'"/>')
  function view(n,title,axes,w,h,y,height,draw){
    const x=40+n*420
    box(x,y,400,height,'white')
    text(x+20,y+32,title,18,ink,true)
    text(x+20,y+57,axes,14,gray)
    const scale=Math.min(346/(w||1),(height-96)/(h||1))
    const ox=x+200-w*scale/2,oy=y+height/2+28-h*scale/2
    if(!w||!h||!draw)return text(x+20,y+height/2+25,'该方向无有效面域',15,gray)
    parts.push('<rect x="'+ox+'" y="'+oy+'" width="'+w*scale+'" height="'+h*scale+'" fill="#edf5f6" stroke="#c4d6dc" stroke-dasharray="4 4"/>')
    draw(ox,oy,scale)
  }
  text(40,48,item.name+'   /   '+item.model,28,ink,true)
  text(40,82,'外框宽 × 高 × 深    '+item.sizeM.map(fmt).join(' × ')+' 米      ·      '+m.usedVertices+' 个参与绘制的顶点      ·      '+m.triangles+' 个三角形',17,gray)
  text(1010,48,'局部坐标   /   '+m.format,17,sea,true)
  for(const [i,plane] of ['XY','ZY','XZ'].entries()){
    const v=m.views[plane],[w,h]=v.sizeM||[0,0]
    view(i,['正面   XY','侧面   ZY','俯视   XZ'][i],v.skip||[fmt(w)+' × '+fmt(h)+' 米','投影覆盖 '+(100*v.coverage).toFixed(1)+'%'].join('     '),w,h,110,326,
      v.contours?.length?(x,y,s)=>{
        const sx=w*s/v.grid[0],sy=h*s/v.grid[1]
        const d=v.contours.map(c=>'M'+c.points.map(([u,t])=>round(u*sx)+','+round(t*sy)).join('L')+'Z').join('')
        parts.push('<g transform="translate('+x+' '+y+')"><path d="'+d+'" fill="#147872" fill-rule="evenodd"/>')
        if(v.opening){
          const [a,b,c,e]=v.opening.rectPx
          parts.push('<rect x="'+a*sx+'" y="'+b*sy+'" width="'+(c-a)*sx+'" height="'+(e-b)*sy+'" fill="#fff0d9" stroke="'+orange+'" stroke-width="2" stroke-dasharray="6 4"/>')
        }
        parts.push('</g>')
      }:null)
  }
  const op=item.opening
  if(op){
    text(40,475,'虚线框内空白约 '+op.widthM+' × '+op.heightM+' 米，底边距模型最低点 '+op.bottomFromFrameM+' 米。',18,orange,true)
    if(item.iconOpening)text(790,475,'图鉴估算约 '+item.iconOpening.widthM+' × '+item.iconOpening.heightM+' 米，供比对。',16,gray)
  }else text(40,475,'三视图按各自比例缩放。色块表示三角面投影，包括透明材质所在的面。',17,gray)
  for(const [i,alt] of [.25,1,1.8].entries()){
    const a=m.sections.find(r=>r.aboveMinM===alt)
    const x=40+i*420,title='距模型底部 '+alt+' 米'
    if(!a?.segments?.length){
      box(x,506,400,208,'white')
      text(x+20,538,title,18,ink,true)
      text(x+20,620,a?.skip||(a?'此高度没有交线':'超过模型高度或恰好在顶部'),15,gray)
      continue
    }
    view(i,title,'水平截面   XZ    ·    '+a.segments.length+' 条交线',m.sizeM[0],m.sizeM[2],506,208,(x,y,s)=>{
      const pt=(u,v)=>round((u-m.minM[0])*s)+','+round((v-m.minM[2])*s)
      const d=a.segments.map(([u,v,r,t])=>'M'+pt(u,v)+'L'+pt(r,t)).join('')
      parts.push('<path transform="translate('+x+' '+y+')" d="'+d+'" stroke="#215b82" stroke-width="1.5" fill="none"/>')
    })
  }
  text(40,754,'相对模型原点的外框中心    ('+item.centerM.map(fmt).join(', ')+') 米      ·      游戏摆放锚点待核',16,gray)
  text(40,789,item.review.length?'需复核    '+item.review.join('、').slice(0,58):'已提取网格外形，等待实际摆放核对。',16,item.review.length?orange:sea,true)
  text(40,820,'截面只画模型与水平面的交线。底部是模型的最低点，游戏中的地面、碰撞和可通行范围仍需另行验证。',15,gray)
  return parts.join('\n')+'\n</svg>\n'
}
module.exports={diagram,csv}
