// Older packs use three uint16 components. Bit 31 marks normalized float32 positions.
export function unpack(bytes,triangles){
  const [tag,length]=new Uint32Array(bytes,0,2)
  const count=tag&0x7fffffff,precise=tag>=0x80000000
  const offset=8+(precise?12:6)*count,wide=count>=65536
  if(!count||length!==triangles*3||bytes.byteLength!==offset+length*(wide?4:2))throw Error('网格面数不符')
  const pos=precise?new Float32Array(bytes,8,3*count):new Uint16Array(bytes,8,3*count)
  if(precise)for(const n of pos)if(!Number.isFinite(n)||Math.abs(n)>.5)throw Error('网格坐标越界')
  // An odd vertex count leaves 32-bit indices on a 2-byte boundary.
  const idx=!wide?new Uint16Array(bytes,offset):offset%4?new Uint32Array(bytes.slice(offset)):new Uint32Array(bytes,offset)
  return {pos,idx}
}
export function normalized(pos){
  if(pos instanceof Float32Array)return pos
  const xyz=new Float32Array(pos.length)
  for(let i=0;i<xyz.length;i++)xyz[i]=pos[i]/65535-.5
  return xyz
}
