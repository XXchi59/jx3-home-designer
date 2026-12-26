'use strict'
// Read-only source, single printable PNG. No remote fonts, images, or HTML files.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {chromium} = require('../.fengdu-preview-build/node_modules/playwright-core')
const folder = path.join(__dirname, '第四轮补库（外形校准）')
const source = path.join(folder, '校准点位.json')
const output = path.join(folder, '场地导览.png')
const width = 2280, height = 1612

function draw({rows, targets, rulers, readback}) {
  const [w,d] = readback?.dimensionsM || [212,216]
  const front = rows.find(t=>t.row==='A')
  const byX = (a,b)=>a.pos[0]-b.pos[0]
  const members = key=>targets.filter(t=>t.row===key).sort(byX)
  const walls = members('A')
  const guides = (row,type)=>rulers.filter(t=>t.row===row && t.rulerType===type).sort(byX)
  const pillars = guides('A','pillar')
  assert.equal(rows.length,12)
  assert.equal(walls.length,14)
  assert.equal(targets.length,rows.reduce((a,b)=>a+b.count,0))
  assert(walls.every((t,i)=>t.conflict&&t.code==='A'+String(i+1).padStart(2,'0')))
  for (const r of rows) {
    assert.equal(r.count,members(r.row).length)
    assert.deepEqual(guides(r.row,'pillar').map(t=>t.pos[0]),r.pillarX)
    assert.equal(r.pillarX[1]-r.pillarX[0],r.spanM)
    assert.equal(guides(r.row,'flank').length,4)
    assert.equal(guides(r.row,'plate').length,2)
    assert([...members(r.row),...rulers.filter(t=>t.row===r.row)].every(t=>t.pos[2]===r.z))
  }
  const ink='#123e38', teal='#267064', pale='#e9f2ed', muted='#536b65'
  const rust='#a43e21', red='#c75329', sand='#fcf0e4', brass='#925d20'
  const paper='#fffef9', faint='#d5dfd6', serif='serif', mono='mono'
  const out=[]
  const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const push=s=>out.push(s)
  const text=(x,y,value,size=24,color=ink,weight=400,anchor='start',family='sans')=>
    push(`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" class="${family}">${esc(value)}</text>`)
  const line=(x,y,u,v,c=faint,sw=2,dash='')=>push(`<path d="M${x} ${y} L${u} ${v}" stroke="${c}" stroke-width="${sw}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`)
  const rect=(x,y,w,h,c,round=0,stroke='none',sw=1)=>push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}" rx="${round}" stroke="${stroke}" stroke-width="${sw}"/>`)
  const dot=(x,y,r,c,stroke='none',sw=1)=>push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${stroke}" stroke-width="${sw}"/>`)
  const signed=n=>n>0?'+'+n:String(n).replace('-','−')
  const arrow=(x1,y1,x2,y2,c,sw=3)=>{
    line(x1,y1,x2,y2,c,sw)
    const a=Math.atan2(y2-y1,x2-x1)*180/Math.PI
    push(`<path transform="translate(${x2} ${y2}) rotate(${a})" d="M0 0 L-17 -8 L-17 8Z" fill="${c}"/>`)
  }
  const section=(x,y,seq,title)=>{
    text(x,y,seq,29,teal,700,'start',mono)
    line(x+56,y-28,x+56,y+3,'#a0b8ad',2)
    text(x+78,y,title,34,ink,700,'start',serif)
  }
  const marker=(x,y,c)=>rect(x-7,y-7,14,14,c,2,paper,1.5)
  const cross=(x,y,r,c)=>{
    dot(x,y,r,paper,c,3)
    line(x-r-6,y,x+r+6,y,c,3)
    line(x,y-r-6,x,y+r+6,c,3)
    dot(x,y,3.5,c)
  }

  rect(0,0,width,height,paper)
  rect(70,49,8,74,teal)
  text(102,103,'外形校准场',58,ink,700,'start',serif)
  text(433,101,'第四轮 · 点位导览',34,teal,500)
  text(2209,98,`${w} × ${d} 米私宅　 /　 ${rows.length} 排　 /　 ${targets.length} 款目标家具`,29,muted,500,'end')
  line(70,149,2210,149,ink,3)

  // Field drawing uses identical X and Z scales. Positive Z is lower on paper.
  section(70,212,'01','全场俯视')
  dot(429,203,7,teal)
  text(446,211,'目标家具',23,muted)
  dot(603,203,8,red)
  text(621,211,'首拍墙体',23,muted)
  marker(763,203,brass)
  text(781,211,'标尺中心',23,muted)
  const cx=506,cy=682,s=3.94,X=x=>cx+s*x,Z=z=>cy+s*z
  rect(X(-w/2),Z(-d/2),w*s,d*s,'#f5f8f3',0,'#a5b8ac',2)
  for (let i=-100;i<=100;i+=20) {
    line(X(i),Z(-d/2),X(i),Z(d/2),i?'#dfe7de':'#adc3b7',i?1:1.8,i?'':'8 6')
    line(X(-w/2),Z(i),X(w/2),Z(i),'#e3eae2',1)
  }
  const col=[984,1032,1270,1384]
  text(col[0],275,'排',21,muted,500,'middle')
  text(col[1],275,'目标分组',21,muted,500)
  text(col[2],275,'件数',21,muted,500,'end')
  text(col[3],275,'Z（米）',21,muted,500,'end')
  line(959,292,1392,292)
  const ordered=rows.slice().sort((a,b)=>a.z-b.z)
  for(const row of ordered){
    const y=Z(row.z), a=row===front, color=a?red:teal
    const [left,right]=row.pillarX.map(X)
    if(a) rect(X(-w/2)+1,y-24,X(w/2)-X(-w/2)-2,48,'#fae3d1')
    line(left,y,right,y,a?'#e29b77':'#9cbfb2',2)
    for(const t of members(row.row)) dot(X(t.pos[0]),y,a?7.6:6,color,paper,1.3)
    marker(left,y,brass);marker(right,y,brass)
    line(right+10,y,966,y,a?'#d77b51':'#afc2b7',1.4,'5 5')
    if(a) rect(959,y-23,432,46,sand,4)
    text(col[0],y+9,row.row,27,a?rust:ink,700,'middle',mono)
    text(col[1],y+8,row.group,22,a?rust:ink,a?700:500)
    text(col[2],y+8,row.count,23,a?rust:ink,500,'end',mono)
    text(col[3],y+8,signed(row.z),23,a?rust:muted,500,'end',mono)
  }
  const ay=Z(front.z)
  arrow(cx,ay+85,cx,ay+31,rust,4)
  rect(cx-25,ay+94,50,32,rust,6)
  rect(cx-12,ay+87,24,11,rust,2)
  dot(cx,ay+110,10,sand)
  dot(cx,ay+110,6,rust)
  text(cx-50,ay+118,'+Z 侧',26,rust,700,'end')
  text(cx+47,ay+117,'朝 −Z 拍摄',25,rust,700)
  text(X(-w/2)+14,ay+118,'−X',23,muted,500,'start',mono)
  text(X(w/2)-14,ay+118,'+X',23,muted,500,'end',mono)
  text(960,1032,'每排左右各一组标尺',24,ink,600)
  text(960,1074,`A 排柱距 ${front.spanM} 米，其余各排 ${ordered[0].spanM} 米`,22,muted)

  // Front elevation of one ruler, enlarged. All three pillars share a baseline.
  line(1434,185,1434,1108)
  section(1480,212,'02','拍好第一张')
  rect(1480,254,728,392,pale,9)
  const px=1678,py=563
  line(1519,py,1873,py,'#719486',2)
  for(let j=-1;j<=1;j++) {
    rect(px-8+16*j,py-256,16,256,j===0?'#a06a2c':'#ce9b5c',0,paper,1.4)
  }
  rect(px-128,py-16,64,16,'#caa978',0,'#92632f',1.5)
  line(px+49,py-256,px+49,py,teal,2)
  for(let i=0;i<=4;i++)line(px+38,py-64*i,px+60,py-64*i,teal,2)
  text(px+73,py-121,'4 米',26,ink,600)
  cross(px,py,10,rust)
  text(px-96,py+41,'1 米板',20,muted,500,'middle')
  text(px,py+41,'柱底中心',21,rust,700)
  text(1882,323,'认准两端标尺',29,ink,700,'start',serif)
  text(1882,376,'每端三根柱并排',23,ink)
  text(1882,415,'合宽约 0.75 米',23,ink)
  text(1882,454,'外侧另放一块平板',23,ink)
  line(1882,488,2171,488,'#bfd2c7',2)
  text(1882,535,'取中间柱的底部中心',23,rust,600)
  text(1882,574,'平板不用作端点',23,muted)
  const steps=[
    ['站在 A 排正前方','从 +Z 侧朝 −Z 看，镜头对准整排中间。'],
    ['退到两端都入镜','14 面墙和两组标尺拍全，柱底清晰可见。'],
    ['保持水平，四周留白','尽量平视，避免斜拍或裁边，保存原图。']
  ]
  steps.forEach(([title,caption],i)=>{
    const y=716+121*i
    dot(1502,y-8,21,teal)
    text(1502,y,String(i+1),22,paper,700,'middle',mono)
    text(1543,y,title,28,ink,600)
    text(1543,y+43,caption,24,muted)
  })
  line(1480,1051,2208,1051)
  text(1480,1094,'先拍 A 排即可，无需重新导出蓝图。',25,rust,600)

  // A-row identifiers are centred on the actual X coordinates, with no
  // inferred wall dimensions. Linear marks indicate location only.
  line(70,1158,2210,1158,ink,2.5)
  section(70,1222,'03','A 排墙体编号')
  text(463,1220,'14 面墙的规格有冲突，请从左向右核对模型号。短线仅表示摆放位置。',25,muted)
  text(2208,1220,`Z = ${signed(front.z)} 米　 /　墙体摆放点间距 ${front.pitch} 米`,24,teal,600,'end')
  const x2=x=>1140+x*22.25
  const [lo,hi]=front.pillarX.map(x2), base=1387
  line(lo,1280,hi,1280,brass,2)
  for(const x of [lo,hi]) line(x,1269,x,1290,brass,3)
  rect(910,1253,460,46,paper)
  text(1140,1289,`两端柱底中心相距 ${front.spanM} 米`,26,brass,600,'middle')
  line(x2(-45),base,x2(45),base,'#b8bfaf',2)
  for (const p of [...pillars,...guides('A','flank'),...guides('A','plate')]) {
    const plate=p.rulerType==='plate',h=plate?5.56:89
    rect(x2(p.pos[0])-(plate?11.125:2.78),base-h,plate?22.25:5.56,h,plate?'#cea771':brass,0,paper,.7)
  }
  for(const [i,x] of [lo,hi].entries()){
    cross(x,base,9,rust)
    text(x,1440,i?'右标尺':'左标尺',23,brass,600,'middle')
    text(x,1483,'X '+signed(front.pillarX[i]),23,muted,500,'middle',mono)
  }
  for(const [i,item] of walls.entries()){
    const x=x2(item.pos[0])
    if(i>0)line(x-front.pitch*22.25/2,1413,x-front.pitch*22.25/2,1492,faint,1.6)
    rect(x-19,1326,38,7,red,2)
    line(x,1333,x,base,'#c06c4c',2,'4 5')
    dot(x,base,6,red)
    text(x,1443,item.code,35,rust,700,'middle',mono)
    text(x,1485,item.model,28,ink,500,'middle',mono)
  }
  line(70,1528,2210,1528)
  text(70,1573,'编号对应《校准点位》清单。图示采用蓝图坐标，实际外形以游戏画面为准。',22,muted)
  text(2208,1573,'左侧 −X　 ⟶　 右侧 +X',23,teal,600,'end')
  return `<!doctype html><meta charset="utf-8"><style>
  html,body,svg{margin:0;padding:0;display:block;background:${paper}}
  .sans{font-family:"Noto Sans SC","Microsoft YaHei",sans-serif}
  .serif{font-family:"Noto Serif SC","SimSun",serif}
  .mono{font-family:"Cascadia Mono",Consolas,"Microsoft YaHei",monospace}
  </style><svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${out.join('\n')}</svg>`
}

async function build() {
  const manifest=JSON.parse(fs.readFileSync(source,'utf8').replace(/^\uFEFF/,''))
  const html=draw(manifest)
  const executablePath=[process.env.JX_CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(f=>f&&fs.existsSync(f))
  const browser=await chromium.launch({headless:true,executablePath})
  try {
    const ctx=await browser.newContext({viewport:{width,height},offline:true,deviceScaleFactor:1})
    const p=await ctx.newPage()
    await p.setContent(html)
    const errors=await p.evaluate(async()=>{
      await document.fonts.ready
      const bb=[...document.querySelectorAll('text')].map(n=>({label:n.textContent,r:n.getBoundingClientRect()}))
      const issues=[]
      for (const [i,{label,r}] of bb.entries()) {
        if(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight)issues.push('超出画布 '+label)
        for(const {label:l,r:s} of bb.slice(i+1)) {
          if(Math.min(r.bottom,s.bottom)-Math.max(r.top,s.top)>7 && Math.min(r.right,s.right)-Math.max(r.left,s.left)>2)issues.push(label+' / '+l)
        }
      }
      return issues
    })
    assert.deepEqual(errors,[],'发现文字重叠或越界 '+errors.join('，'))
    const png=await p.screenshot({type:'png'})
    assert.equal(png.readUInt32BE(16),width)
    assert.equal(png.readUInt32BE(20),height)
    fs.writeFileSync(output,png)
    console.log('已生成',output, width, height, manifest.targets.length+' 件')
  } finally {await browser.close()}
}
if(require.main===module)build().catch(err=>{console.error(err);process.exitCode=1})
module.exports={draw,build}
