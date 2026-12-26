'use strict'
const {gunzipSync} = require('node:zlib')
const assert = require('node:assert/strict')
const {kit,manifest,readPack} = require('./data.cjs')
async function verifyModels() {
  const {unpack} = await import('../src/mesh-decode.mjs')
  const {lib} = kit()
  const slots = new Map()
  let count=0, confirmed=0
  for (const model of Object.values(lib.design)) {
    if (!model.mesh) continue
    const {pack,slot} = model.mesh
    const key = pack+'/'+slot
    if (slots.has(key)) assert.equal(slots.get(key),model.triangles)
    slots.set(key,model.triangles)
    count++
    if (model.confirmed) confirmed++
  }
  let checked=0
  for (const id of manifest.packs) {
    const items = readPack(id)
    for (let slot=0;slot<items.length;slot++) {
      const key = id+'/'+slot
      assert(slots.has(key),'未引用的网格 '+key)
      const b = gunzipSync(Buffer.from(items[slot],'base64'))
      const {pos,idx} = unpack(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),slots.get(key))
      const vertices=pos.length/3
      for(let k=0;k<idx.length;k++) if(idx[k]>=vertices) throw Error('索引越界 '+key)
      checked++
    }
  }
  assert.equal(checked,slots.size)
  assert.equal(count,manifest.stats.diagrams)
  console.log('灰模',count,'款，已确认',confirmed,'款，网格包',manifest.packs.length,'个，回读',checked,'个数据槽')
}
async function main() {
  await verifyModels()
}
main().catch(err=>{console.error(err);process.exitCode=1})
