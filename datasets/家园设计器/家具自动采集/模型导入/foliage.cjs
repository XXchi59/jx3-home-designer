'use strict'
// 只读取本地归档中已核对的两种普通植被文件。所有偏移、段长、顶点属性和索引须自洽。
// 保留最高精度层的全部绘制组。其他层只校验，不重复绘制。
const {result}=require('./readers.cjs')
function check(ok,msg){if(!ok)throw Error('植被网格 '+msg)}
function source(b){
  check(Buffer.isBuffer(b)&&b.length>128&&b.length<=64*1024*1024,'文件大小不符')
  const d=new DataView(b.buffer,b.byteOffset,b.byteLength)
  return {u:p=>d.getUint32(p,true),f:p=>d.getFloat32(p,true),half:p=>d.getFloat16(p,true)}
}
const align=n=>Math.ceil(n/4)*4
function srt(b){
  const {u,f,half}=source(b)
  check(b.toString('ascii',0,10)==='SRT 07.0.0'&&u(16)===768,'不支持的 SRT 版本或字节序')
  const n=u(1440),names=[],decoder=new TextDecoder('gb18030')
  check(n>=1&&n<4096,'材质表长度')
  let p=1444+n*8
  for(let i=0;i<n;i++){
    const len=u(1448+i*8)
    check(len>0&&len%4===0&&p+len<=b.length,'材质名越界')
    names.push(decoder.decode(b.subarray(p,p+len)).split('\0')[0])
    p+=len
  }
  check(!u(p),'暂未校验额外碰撞块')
  const bill=u(p+16)
  check(bill<=256,'远景面片数')
  p+=20+bill*16+align(bill)
  p+=8+8*u(p)+align(2*u(p+4))+104
  const states=u(p),passes=1+u(p+8),base=p+16
  check(states>0&&states<=256&&!u(p+4)&&passes<=2,'材质通道数')
  p=base+720*passes*(states+1)
  const levels=u(p),draws=[],header=p+4
  check(levels>0&&levels<=12,'层数')
  p=header+24*levels
  for(let j=0;j<levels;j++){
    const count=u(header+24*j)
    check(count<=states&&(count||j)&&!u(header+24*j+12),'分组或骨骼数量')
    for(let i=0;i<count;i++,p+=40){
      const material=u(p+8),nv=u(p+12),ni=u(p+24),size=b[p+28]?4:2
      const m=base+720*material,stride=b[m+700]
      check(material<states&&nv>0&&ni>0&&ni%3===0&&b[p+28]<=1&&stride>=12,'绘制组无效')
      function prop(id,components){
        const k=m+453+13*id,type=b[k],bytes=type===0?4:2
        check(type===0||type===1,'坐标通道类型')
        const offsets=[]
        for(let c=0;c<components;c++){
          const slot=b[k+1+c],lane=b[k+5+c],off=b[k+9+c],a=m+229+slot*14
          check(slot<16&&lane<4&&off+bytes<=stride&&b[a+1]===type&&b[a+2+lane]===id&&b[a+6+lane]===c&&b[a+10+lane]===off,'顶点声明不符')
          offsets.push(off)
        }
        return (q,c)=>(type?half:f)(q+offsets[c])
      }
      const pos=prop(0,3),uv=prop(1,2),card=b[m+234]===5?prop(5,3):null
      const refs=Array.from({length:8},(_,i)=>names[u(m+i*8)]||'')
      draws.push({level:j,material,nv,ni,size,stride,pos,uv,card,refs})
    }
  }
  for(const d of draws){
    d.start=p
    d.idx=p+d.nv*d.stride
    p=d.idx+align(d.size*d.ni)
    check(p<=b.length,'数据段越界')
  }
  check(p===b.length,'长度未对齐')
  return {format:'SRT7',levels,draws}
}
function st(b){
  const {u,f}=source(b)
  check(b.toString('ascii',0,12)==='SpeedTree___'&&u(12)===10,'ST 文件头')
  const offset=(k,i)=>k+u(k+4+i*4)
  const ver=u(offset(12,0)),root=offset(12,3),levels=u(root),draws=[]
  check([9,10].includes(ver)&&levels>0&&levels<16,'ST 版本或层数')
  for(let j=0;j<levels;j++){
    const l=offset(root,j),v=offset(l,0),ii=offset(l,1),sub=offset(l,2),end=j+1<levels?offset(root,j+1):offset(12,4)
    const nv=u(v),ni=u(ii),groups=u(sub)
    check(u(l)===3&&nv>0&&ni>0&&ni%3===0&&v+4+nv*140===ii&&ii+4+ni*4===sub&&sub+4+groups*16===end&&end<=b.length,'ST 数据布局')
    const sections=[]
    let first=0
    for(let i=0;i<groups;i++){
      const q=sub+4+16*i,n=u(q+12)
      check(u(q+8)===first&&n>0&&n%3===0,'ST 材质组')
      sections.push({material:u(q),kind:u(q+4),first,count:n})
      first+=n
    }
    check(first===ni,'ST 面数')
    // ST 顶点的局部位置由枝干锚点和当前几何偏移共同决定，忽略下一层的过渡量。
    draws.push({level:j,nv,ni,size:4,stride:140,start:v+4,idx:ii+4,sections,
      pos:(q,c)=>f(q+4*c)+f(q+12+4*c),uv:(q,c)=>f(q+72+4*c)})
  }
  return {format:'ST'+ver,levels,draws}
}
function foliage(b){
  const info=b.toString('ascii',0,3)==='SRT'?srt(b):st(b)
  const primary=info.draws.filter(d=>d.level===0)
  const nv=primary.reduce((s,d)=>s+d.nv,0),ni=primary.reduce((s,d)=>s+d.ni,0)
  check(nv>2&&nv<=1e6&&ni<=6e6,'尺寸限制')
  const xyz=new Float64Array(3*nv),indices=new Uint32Array(ni),tex=new Float32Array(2*nv),groups=[]
  const allMin=[Infinity,Infinity,Infinity],allMax=allMin.map(v=>-v)
  let vi=0,ii=0,cards=0
  for(const d of info.draws){
    for(let j=0;j<d.ni;j++){
      const i=b.readUIntLE(d.idx+d.size*j,d.size)
      check(i<d.nv,'三角形索引越界')
      if(!d.level)indices[ii+j]=vi+i
    }
    // 引擎参考框与所有精度层共同外沿比较。角点展开仅用于静态查看，不参与引擎框。
    for(let i=0;i<d.nv;i++)for(let k=0;k<3;k++){
      const v=d.pos(d.start+i*d.stride,k)*(info.format==='SRT7'&&k!==1?-1:1)/100
      check(Number.isFinite(v)&&Math.abs(v)<1e5,'多层顶点无效')
      allMin[k]=Math.min(allMin[k],v);allMax[k]=Math.max(allMax[k],v)
    }
    if(d.level)continue
    if(d.card)cards+=d.nv
    for(let i=0;i<d.nv;i++){
      const q=d.start+i*d.stride
      for(let k=0;k<3;k++){
        // 面向镜头的叶卡取固定正视方向保留原始角点，单列标记。
        const v=d.pos(q,k)+(d.card?d.card(q,k):0)
        check(Number.isFinite(v)&&Math.abs(v)<1e7,'非有限顶点')
        xyz[3*(vi+i)+k]=v*(info.format==='SRT7'&&k!==1?-1:1)/100
      }
      for(let k=0;k<2;k++){
        const u=d.uv(q,k)
        check(Number.isFinite(u)&&Math.abs(u)<1e6,'无效贴图坐标')
        tex[2*(vi+i)+k]=u
      }
    }
    if(d.sections)groups.push(...d.sections)
    else groups.push({material:d.material,first:ii,count:d.ni,textureRefs:d.refs,card:!!d.card})
    vi+=d.nv;ii+=d.ni
  }
  const g=result(info.format,xyz,indices,100)
  return {g,tex,groups,levels:info.levels,cards,allBoundsM:{min:allMin,max:allMax}}
}
module.exports={foliage}