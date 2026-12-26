import * as T from 'three'
import {unpack,normalized} from './mesh-decode.mjs'
// Only local build-generated numeric arrays. Resolve on demand so the full catalog never enters GPU memory.
const packs=new Map(),cache=new Map()
globalThis.JXMeshReceive=(key,items)=>{
  if(packs.has(key)&&Array.isArray(items))packs.get(key).items=items
}
function pack(id){
  if(!/^[a-f0-9]{24}$/.test(id))throw Error('无效的网格包号')
  let p=packs.get(id)
  if(p)return p.promise
  const script=document.createElement('script')
  p={items:null};packs.set(id,p)
  p.promise=new Promise((resolve,reject)=>{
    const close=()=>{
      script.remove()
      if(!p.items){packs.delete(id);reject(Error('未读到本地网格包'));return}
      resolve(p.items)
      p.done=true
      if(packs.size>48)for(const [k,v] of packs){if(v.done){packs.delete(k);break}}
    }
    script.onerror=script.onload=close
    script.src='./models/packs/'+id+'.js'
    document.head.append(script)
  })
  return p.promise
}
async function load(ref,triangles){
  const encoded=(await pack(ref.pack))[ref.slot]
  if(typeof encoded!=='string')throw Error('网格数据不全')
  const chars=atob(encoded),raw=new Uint8Array(chars.length)
  for(let i=0;i<chars.length;i++)raw[i]=chars.charCodeAt(i)
  const bytes=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const {pos,idx}=unpack(bytes,triangles)
  const xyz=normalized(pos)
  const mesh=new T.BufferGeometry()
  mesh.setAttribute('position',new T.BufferAttribute(xyz,3))
  mesh.setIndex(new T.BufferAttribute(idx,1))
  mesh.computeVertexNormals()
  mesh.computeBoundingSphere()
  return mesh
}
export function geometry(model){
  const ref=model.mesh,k=ref.pack+'/'+ref.slot
  if(cache.has(k))return cache.get(k)
  const entry=load(ref,model.triangles).catch(e=>{cache.delete(k);throw e})
  cache.set(k,entry)
  if(cache.size>180)cache.delete(cache.keys().next().value)
  return entry
}
