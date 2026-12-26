'use strict'
const fs = require('node:fs')
const {gunzipSync} = require('node:zlib')
const path = require('node:path')
const assert = require('node:assert/strict')
const {kit,manifest,readPack,read,json,digest,root} = require('./data.cjs')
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
function verifyDatasets() {
  const entries = new Map()
  for (const line of read('datasets/SHA256SUMS').toString('utf8').trimEnd().split(/\r?\n/)) {
    const hash = line.slice(0,64),name = line.slice(66)
    assert.match(hash,/^[a-f0-9]{64}$/)
    assert(name && !name.includes('\\') && !name.split('/').some(x=>x==='..'||!x))
    const file=path.join(root,'datasets',name)
    assert(file.startsWith(path.join(root,'datasets')+path.sep))
    assert(!entries.has(name))
    assert.equal(digest(fs.readFileSync(file)),hash,name)
    entries.set(name,hash)
  }
  const origin = '家园设计器/家具自动采集/模型导入/编辑器核验/模型编辑器导出/'
  const archive = json('datasets/'+origin+'归档记录.json')
  for (const f of Object.values(archive.byPath)) assert.equal(entries.get(origin+f.asset),f.sha256,f.asset)
  const report = '家园设计器/家具总库/编辑器实测/'
  const index = json('datasets/'+report+'蓝图模型索引.json')
  let links=0
  for (const [id,m] of Object.entries(index.byModel)) {
    for (const f of [m.detail,m.diagram].filter(Boolean)) {
      assert(entries.has(path.posix.join(report,f)),id+' 文件缺失 '+f)
      links++
    }
  }
  assert.equal(Object.keys(index.byModel).length,manifest.stats.total)
  assert.deepEqual(json('datasets/家具数据/剑网3家具数据.json'),json('datasets/家园设计器/家具总库/家具总库.json').base)
  console.log('已验证原始资料',entries.size,'份，编辑器导出',Object.keys(archive.byPath).length,'项，实测文件引用',links,'处')
}
async function main() {
  await verifyModels()
  if(process.argv.includes('--all')) verifyDatasets()
}
main().catch(err=>{console.error(err);process.exitCode=1})
