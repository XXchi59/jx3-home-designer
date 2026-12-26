'use strict'
// 离线读取单一静态模型。格式依据详见使用说明。只保留有三角形引用的位置和索引。
const LIMIT=64*1024*1024, V=200000, T=400000
function check(ok,msg){if(!ok)throw Error(msg)}
function span(start,len,end,min=0){
  check(Number.isSafeInteger(start)&&start>=min&&Number.isSafeInteger(len)&&len>0&&start+len<=end,'数据范围越界或文件截断')
}
function result(format,xyz,indices,unitsPerM){
  const minM=[Infinity,Infinity,Infinity],maxM=minM.map(n=>-n)
  const used=new Uint8Array(xyz.length/3)
  for(const n of indices){
    check(n<used.length,'顶点索引越界')
    if(used[n])continue
    used[n]=1
    for(let d=0;d<3;d++){
      const x=xyz[3*n+d]
      minM[d]=Math.min(minM[d],x)
      maxM[d]=Math.max(maxM[d],x)
    }
  }
  const sizeM=maxM.map((v,i)=>v-minM[i]),centerM=maxM.map((v,i)=>(v+minM[i])/2)
  check(sizeM.filter(n=>n>1e-6).length>=2,'顶点范围退化为点或线')
  return {format,unitsPerM,xyz,indices,vertexCount:used.length,usedVertices:used.reduce((a,b)=>a+b,0),
    triangles:indices.length/3,minM,maxM,sizeM,centerM}
}
function hsem(b,{positionCheck=false}={}){
  check(b.length>=276&&b.length<=LIMIT&&b.toString('latin1',84,88)==='HSEM','不是支持的普通 HSEM 网格')
  const u=p=>b.readUInt32LE(p)
  check(u(88)===b.length,'Mesh 声明长度不符')
  const tag=u(92), packed=[100000,100001,100002,0xe0000000,0xe4000000,0xec000000].includes(tag)
  // mesh_service._VERSION_BIT_UVNOCOMPRESS preserves float32 UVs even for binary positions.
  const packedUV=packed&&tag!==0xec000000
  // 编辑器 CLI/services/mesh_service.py 中旧版 0、1、2 的位置均为原始 float32。
  // 版本 0 与 1 的区别是子集索引宽度，这里只读取三角形的顶点索引。
  check(packed||[0,1,2,0xa0000000].includes(tag),'未知 Mesh 布局 0x'+tag.toString(16))
  check(u(140)===1,'暂不支持多层网格')
  const nv=u(144),nt=u(148)
  check(nv>=3&&nv<=V&&nt>=1&&nt<=T,'Mesh 顶点或面数异常')
  const spans=[]
  function stream(field,bytes){
    const pos=u(field)
    span(pos,bytes,b.length,276)
    check(spans.every(([a,z])=>a>=pos+bytes||z<=pos),'Mesh 数据流重叠')
    spans.push([pos,pos+bytes])
    return pos
  }
  const pos=stream(156,packed?24+nv*6:nv*12),norm=stream(160,packed?nv*3:nv*12)
  const uv=stream(168,packedUV?12+nv*6:nv*12),ix=stream(180,nt*12)
  // TextureUVW2/3 使用独立的块，不参与局部位置计算。检查原始布局和范围。
  for(const field of [172,176])if(u(field)){
    const extra=stream(field,packedUV?12+nv*6:nv*12)
    if(packedUV)for(let d=0;d<3;d++){
      const scale=b.readFloatLE(extra+d*4)
      check(Number.isFinite(scale)&&scale>=0,'量化附加纹理范围无效')
    }
  }
  if(packed)for(const field of [164,208])if(u(field))stream(field,nv*4)
  const f=p=>{const x=b.readFloatLE(p);check(Number.isFinite(x),'Mesh 数值异常');return x}
  const xyz=new Float64Array(nv*3),indices=new Uint32Array(nt*3)
  if(packed){
    for(let d=0;d<3;d++){
      const lo=f(pos+4*d),hi=f(pos+12+4*d)
      check(hi>=lo&&(!packedUV||f(uv+4*d)>=0),'Mesh 量化范围无效')
      for(let k=d;k<xyz.length;k+=3){
        const q=b.readUInt16LE(pos+24+2*k)
        xyz[k]=(lo+(q%2?-1:1)*q*(hi-lo)/65400)/100
      }
    }
    if(!packedUV)for(let k=0;k<xyz.length;k++)f(uv+k*4)
  }else for(let k=0;k<xyz.length;k++){xyz[k]=f(pos+k*4)/100;f(uv+k*4)}
  const checked=new Uint8Array(nv)
  let shortNormals=0
  for(let i=0;i<indices.length;i++){
    const n=indices[i]=u(ix+4*i)
    check(n<nv,'Mesh 顶点索引越界')
    if(checked[n])continue
    checked[n]=1
    let sum=0
    for(let d=0;d<3;d++){
      const j=n*3+d
      sum+=(packed?(b[norm+j]&127)/127:f(norm+4*j))**2
    }
    if(positionCheck&&sum<.25)shortNormals++
    else check(sum>=.25&&sum<=2.25,'Mesh 法线与预期布局不符')
  }
  const g=result('HSEM/0x'+tag.toString(16),xyz,indices,100)
  if(shortNormals)g.shortNormals=shortNormals
  return g
}
function glb(b){
  const u=p=>b.readUInt32LE(p)
  check(b.length>=28&&b.length<=LIMIT&&u(0)===0x46546c67&&u(4)===2&&u(8)===b.length,'GLB 头或长度异常')
  const end=20+u(12)
  check(end%4===0&&end+8<=b.length&&end<=4*1024*1024&&u(16)===0x4e4f534a,'GLB JSON 块异常')
  const j=JSON.parse(b.toString('utf8',20,end))
  const bin=b.subarray(end+8),nbytes=j.buffers?.[0]?.byteLength
  check(u(end+4)===0x004e4942&&u(end)===bin.length&&j.buffers?.length===1&&!('uri' in j.buffers[0])&&
    Number.isInteger(nbytes)&&nbytes>0&&bin.length>=nbytes&&bin.length-nbytes<4,'只支持内嵌二进制数据')
  const node=j.nodes?.[0],roots=j.scenes?.[j.scene??0]?.nodes,prims=j.meshes?.[0]?.primitives
  check(j.asset?.version==='2.0'&&j.nodes?.length===1&&j.meshes?.length===1&&node.mesh===0&&
    roots?.length===1&&roots[0]===0&&!j.skins?.length&&!j.animations?.length&&
    !['translation','rotation','scale','matrix','skin','children','weights','extensions'].some(k=>k in node),
    '需要单节点、未变换的静态 GLB')
  check(Array.isArray(prims)&&prims.length&&prims.length<=1024,'GLB 图元数量异常')
  function accessor(i,position){
    const a=j.accessors?.[i],v=j.bufferViews?.[a?.bufferView]
    check(Number.isInteger(i)&&Number.isInteger(a?.bufferView)&&v?.buffer===0&&!a.sparse&&!a.normalized&&!v.extensions,
      '不支持稀疏、归一化或压缩数据')
    const width=position?12:({5121:1,5123:2,5125:4})[a.componentType]
    check(position?a.type==='VEC3'&&a.componentType===5126:a.type==='SCALAR'&&width,'GLB 数据类型错误')
    const start=v.byteOffset??0,offset=a.byteOffset??0,step=v.byteStride??width,n=a.count
    check(Number.isInteger(n)&&n>=3&&n<=(position?V:T*3)&&Number.isInteger(step)&&step>=width&&step<=252&&
      (position?step%4===0:step===width),'GLB 数量或步长异常')
    span(start,v.byteLength,nbytes)
    span(offset,(n-1)*step+width,v.byteLength)
    return {n,start:start+offset,step,width}
  }
  // 同一个位置流可被多个材质子集共用，索引流须逐个合并。
  const parts=[],positions=new Map()
  let nv=0,ni=0
  for(const p of prims){
    check((p.mode??4)===4&&!p.targets&&!p.extensions?.KHR_draco_mesh_compression,'暂不支持此 GLB 图元')
    const id=p.attributes?.POSITION
    if(!positions.has(id)){
      const a=accessor(id,true)
      positions.set(id,{...a,base:nv})
      nv+=a.n
    }
    const a=positions.get(id),ix=p.indices===undefined?null:accessor(p.indices,false)
    const n=ix?.n??a.n
    ni+=n
    check(n%3===0&&nv<=V&&ni<=3*T,'GLB 三角形数或顶点总数异常')
    parts.push({a,ix,n})
  }
  const xyz=new Float64Array(nv*3),indices=new Uint32Array(ni)
  for(const a of positions.values())for(let i=0;i<a.n;i++)for(let d=0;d<3;d++){
    const x=bin.readFloatLE(a.start+i*a.step+d*4)
    check(Number.isFinite(x),'GLB 位置含非有限数')
    xyz[(a.base+i)*3+d]=x
  }
  let k=0
  for(const {a,ix,n} of parts)for(let i=0;i<n;i++){
    const v=ix?bin.readUIntLE(ix.start+ix.step*i,ix.width):i
    check(v<a.n,'GLB 顶点索引越界')
    indices[k++]=a.base+v
  }
  return result('GLB 2.0',xyz,indices,1)
}
module.exports={glb,hsem,LIMIT,result}
