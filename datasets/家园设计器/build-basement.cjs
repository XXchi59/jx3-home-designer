'use strict'
// 仅从本机编辑器的 Home/building/TY 读取。网格决定墙面及方向，独立挂面表用作复核。
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict')
const here='./家具自动采集/模型导入/'
const {library}=require(here+'compound.cjs'),{root}=require(here+'ugc.cjs')
const {norm,read}=require(here+'editor-index.cjs'),{sha}=require(here+'input.cjs')
const ref=require('./家具自动采集/网络模型核验/basement_models.json')
function classify(g,size){
  const area=Array(6).fill(0),faces=[],xyz=g.xyz,t=g.indices
  for(let i=0;i<t.length;i+=3){
    const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3
    const u=[0,1,2].map(j=>xyz[b+j]-xyz[a+j]),v=[0,1,2].map(j=>xyz[c+j]-xyz[a+j])
    const cr=u.map((_,j)=>Math.abs(u[(j+1)%3]*v[(j+2)%3]-u[(j+2)%3]*v[(j+1)%3]))
    const axis=cr.indexOf(Math.max(...cr)),k=(xyz[a+axis]+xyz[b+axis]+xyz[c+axis])/3+(axis===1?size/2:0)
    const dir=axis===1?(k<0?4:5):axis===2?(k<0?2:0):(k<0?3:1)
    area[dir]+=cr[axis]/2
    faces.push(dir)
  }
  const solid=area.reduce((m,s,i)=>s>size*size*.8?m|(1<<i):m,0)
  return {solid,faces}
}
function build(){
  const idx=read(path.join(__dirname,'家具总库/编辑器实测/蓝图模型索引.json')).byModel
  const lib=library(new Map()),out={}
  for(const {brushId:id,name,sizeM:size,variants} of ref.resources){
    const forms=[]
    for(const {asset} of idx[id].brush.units){
      const key=norm(asset),r=lib.getMesh(key)
      assert(key.startsWith('data/source/home/building/ty/')&&r?.info.checked,asset)
      const local=path.resolve(root,asset.slice('data/source/home/'.length))
      if(fs.existsSync(local))assert.equal(sha(fs.readFileSync(local)),r.info.sha256,'本地资源版本待复核 '+asset)
      const letter=/_([A-X])_HD\.mesh$/i.exec(asset)[1].toUpperCase(),i=letter.charCodeAt(0)-65
      const v=variants.find(v=>v.letter===letter),g=r.g
      const {solid,faces}=classify(g,size)
      const expected=[0,1,3,5,7,15][i%6]|(i>=12?32:0)|(i%12>=6?16:0)
      // A 的六面都是反向辅助面，仅用于全连通的空格，不能绘制为实墙。
      assert.equal(solid,i?expected:63,asset)
      assert.equal(v.triangles,g.triangles,asset)
      assert(v.anchors.length===(i>=12?7:6)&&v.anchors.every((a,j)=>a.index===j))
      const sockets=v.anchors.map(a=>{
        const [x,,z]=a.position
        if(a.tags.includes('Reverse'))return 6
        if(Math.max(Math.abs(x),Math.abs(z))<.1)return a.position[1]<-size/2?4:5
        return Math.abs(x)>Math.abs(z)?x>0?1:3:z>0?0:2
      })
      assert.equal(new Set(sockets).size,sockets.length)
      const active=v.anchors.reduce((m,a,j)=>a.tags.includes('BasementAnti')||sockets[j]===6?m:m|(1<<sockets[j]),0)
      assert.equal(active,expected,asset)
      forms[i]={letter,solid:expected,sockets,faces,xyz:Array.from(g.xyz,n=>+n.toFixed(6)),indices:Array.from(g.indices),asset,sha256:r.info.sha256}
    }
    assert.equal(forms.filter(Boolean).length,24)
    out[id]={name,size,forms}
  }
  assert.equal(Object.keys(out).length,6)
  return out
}
module.exports={build,classify}
if(require.main===module)console.log(Object.values(build()).map(r=>r.name+' '+r.forms.length))
