'use strict'
// The coordinates below refer to this one fixed, unmirrored screenshot only.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const {chromium} = require('../.fengdu-preview-build/node_modules/playwright-core')
const dir = path.join(__dirname,'第四轮补库（外形校准）')
const png = path.join(dir,'截图','A排正视原图.png')
const out = path.join(dir,'A排正视测量','A排测量结果.png')
const expected = '72c1eb3e6237cfe61cfcacd05a930c5e64e5a2748fbf1fe170b71ec0956d36c6'
const width=1872, height=1360
const xCentres = [428,568,707,847,986,1123,1262,1402,1540,1676,1813,1949,2086,2222]

async function paint({data,items,span}) {
  const photo = new Image()
  photo.src = 'data:image/png;base64,'+data
  await photo.decode()
  await document.fonts.ready
  const canvas = document.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  const W=canvas.width,H=canvas.height
  const ink='#103f39',green='#156958',muted='#536d64',rust='#a63c1d',paper='#fffef8',gold='#ffdc8c'
  const sans='"Noto Sans SC","Microsoft YaHei",sans-serif'
  const serif='"Noto Serif SC","SimSun",serif'
  const mono='Consolas,"Noto Sans SC",monospace'
  function text(s,x,y,size,color=ink,weight=500,align='left',face=sans) {
    ctx.fillStyle=color
    ctx.textAlign=align
    ctx.font=weight+' '+size+'px '+face
    ctx.fillText(s,x,y)
  }
  function line(x1,y1,x2,y2,color,width=2) {
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath()
    ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()
  }
  function rect(x,y,w,h,c) {ctx.fillStyle=c;ctx.fillRect(x,y,w,h)}
  function dot(x,y,r,c){ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()}
  rect(0,0,W,H,paper)
  rect(54,42,8,68,green)
  text('A 排墙体正视测量',86,96,53,ink,700,'left',serif)
  text('1 倍预排建议',785,90,28,muted,500,'right')
  text('宽约 2 米 × 高约 5 米',816,94,42,green,700)
  line(1370,43,1370,109,'#c9d7cc')
  text('14 / 14',1605,94,51,rust,700,'right',mono)
  text('面墙可见',1815,91,35,ink,600,'right')

  // One uninterrupted photograph in its original orientation. Reference marks
  // are located on the ground beside the wall faces, leaving the walls intact.
  const sx=212,sy=421,sw=2226,sh=345,l=54,t=145
  const k=(W-2*l)/sw
  const X=x=>l+(x-sx)*k,Y=y=>t+(y-sy)*k
  ctx.imageSmoothingEnabled=true
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(photo,sx,sy,sw,sh,l,t,k*sw,k*sh)
  const shade=ctx.createLinearGradient(0,Y(636),0,Y(764))
  shade.addColorStop(0,'rgba(5,28,25,0)')
  shade.addColorStop(.72,'rgba(5,28,25,.89)')
  shade.addColorStop(1,'rgba(5,28,25,.97)')
  rect(l,Y(636),k*sw,Y(766)-Y(636),shade)
  for (const {x,code} of items) {
    line(X(x),Y(653),X(x),Y(694),'#f8f3e5',2)
    dot(X(x),Y(653),4,'#ffe6a3')
    text(code,X(x),Y(738),31,'#fffef6',700,'center',mono)
  }
  for (const [x,y] of [[303,694],[2340,691]]) {
    const h=X(x)
    dot(h,Y(y),9,gold);dot(h,Y(y),4,ink)
    line(h-20,Y(y),h+20,Y(y),gold,2)
    text('标尺',h,Y(739),24,gold,600,'center')
  }
  const a=X(303),b=X(2340)
  const mid=(a+b)/2
  line(a,454,b,454,'#b99e68',2)
  line(a,444,a,464,'#b99e68',3)
  line(b,444,b,464,'#b99e68',3)
  rect(mid-261,431,522,44,paper)
  text('两端柱底中心距 '+span+' 米　·　柱高 4 米',mid,463,26,'#89561a',600,'center')

  text('逐件核对',54,535,37,ink,700,'left',serif)
  text('按原图从左到右，先上排再下排',255,533,27,muted)
  text('点位编号  /  模型号',1816,533,25,muted,500,'right')
  const gap=18, cw=(W-108-6*gap)/7, ch=272
  // Each crop uses exactly the same pixel scale. Gamma correction is only
  // applied to the detail views, never used to calculate a measurement.
  const sourceHeight=156,sourceWidth=sourceHeight*cw/ch
  const lookup=Uint8Array.from({length:256},(_,i)=>Math.round(255*(i/255)**0.57))
  for (let i=0;i<items.length;i++) {
    const {x,code,model}=items[i]
    const u=Math.round(54+(i%7)*(cw+gap)), v=562+Math.floor(i/7)*348
    const rw=Math.round(cw)
    ctx.drawImage(photo,x-sourceWidth/2,492,sourceWidth,sourceHeight,u,v,rw,ch)
    const crop=ctx.getImageData(u,v,rw,ch)
    for (let j=0;j<crop.data.length;j+=4) {
      for(let channel=0;channel<3;channel++)crop.data[j+channel]=lookup[crop.data[j+channel]]
    }
    ctx.putImageData(crop,u,v)
    rect(u,v+ch,rw,59,'#edf3ee')
    text(code,u+18,v+314,34,green,700,'left',mono)
    line(u+rw*.42,v+289,u+rw*.42,v+315,'#ccd7ce',2)
    text(String(model),u+rw-18,v+314,32,ink,600,'right',mono)
  }
  line(54,1258,W-54,1258,'#b7cec1',2)
  text('图鉴文件名中的规格与截图推算不一致。建议尺寸仅用于预排，厚度和碰撞范围仍未知。',54,1314,26,ink,500)
  text('局部等比放大并提亮',1818,1314,23,muted,500,'right')
}

async function build() {
  const source=fs.readFileSync(png)
  assert.equal(crypto.createHash('sha256').update(source).digest('hex'),expected,'原图改变，须重新核对取景位置。')
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,'校准点位.json'),'utf8').replace(/^\uFEFF/,''))
  const row=manifest.rows.find(r=>r.row==='A')
  const items=manifest.targets.filter(t=>t.row==='A').sort((a,b)=>b.pos[0]-a.pos[0])
    .map(({code,model,scale},i)=>({code,model,scale,x:xCentres[i]}))
  assert.equal(row.spanM,82)
  assert.equal(items.length,14)
  assert(items.every((r,i)=>r.code==='A'+String(14-i).padStart(2,'0')&&r.scale.every(s=>s===1)))
  const executablePath=[process.env.JX_CHROME,'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(t=>t&&fs.existsSync(t))
  const browser=await chromium.launch({headless:true,executablePath})
  try {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,offline:true})
    await page.setContent('<!doctype html><meta charset="utf-8"><style>body{margin:0}canvas{display:block}</style><canvas width="'+width+'" height="'+height+'"></canvas>')
    await page.evaluate(paint,{data:source.toString('base64'),items,span:row.spanM})
    const bytes=await page.screenshot({type:'png'})
    assert.equal(bytes.readUInt32BE(16),width)
    assert.equal(bytes.readUInt32BE(20),height)
    fs.mkdirSync(path.dirname(out),{recursive:true})
    fs.writeFileSync(out,bytes)
    console.log(out,bytes.length,items.map(t=>t.code+'='+t.model).join(' '))
  } finally { await browser.close() }
}
if(require.main===module) build().catch(e=>{console.error(e);process.exitCode=1})
module.exports={build}
