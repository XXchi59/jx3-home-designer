'use strict'
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const {createHash} = require('node:crypto')
const {gzipSync} = require('node:zlib')
const scene = require('../lib/scene.js')
const library = require('../lib/library.js')
const root = path.resolve(__dirname,'..')
const read = name => fs.readFileSync(path.join(root,name))
const json = name => JSON.parse(read(name).toString('utf8').replace(/^\uFEFF/,''))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const manifest = json('models/manifest.json')
function readModels() {
  const models = json('models/index.json')
  for (const batch of manifest.views) {
    assert.match(batch,/^\d+$/)
    const views = json('models/views/'+batch+'.json')
    for (const [id,value] of Object.entries(views)) {
      assert.equal(Math.floor(Number(id)/1000)*1000,Number(batch))
      models[id].mesh.views = value
    }
  }
  const meshes = Object.values(models).filter(m=>m.mesh)
  assert.equal(meshes.length,manifest.stats.diagrams)
  assert(meshes.every(m=>m.mesh.views && Number.isInteger(m.mesh.slot)))
  assert.deepEqual([...new Set(meshes.map(m=>m.mesh.pack))].sort(),manifest.packs)
  return models
}
function readPack(id) {
  assert.match(id,/^[a-f0-9]{24}$/)
  const script = read('models/packs/'+id+'.js').toString('utf8').trim()
  const head = 'globalThis.JXMeshReceive("'+id+'",'
  assert(script.startsWith(head) && script.endsWith(')'),id)
  const body = script.slice(head.length,-1)
  assert.equal(digest(body).slice(0,24),id,'网格包校验失败 '+id)
  const items = JSON.parse(body)
  assert(Array.isArray(items) && items.every(v=>typeof v==='string' && /^[a-zA-Z0-9+/]+=*$/.test(v)))
  return items
}
function catalogue() {
  return {models:json('data/catalog.json'),...json('data/reference.json'),tags:{},meta:{},marks:[],paths:[]}
}
function examples(lib) {
  const {samples,packPlan,missing} = json('data/samples/plan.json')
  const cal = lib.calibration = json('data/samples/calibration.json')
  lib.calibrationMeta = Object.fromEntries([...cal.targets,...cal.rulers].map(t=>
    [t.instance,[t.row+' 排',t.code+' · '+t.role,'地表']]))
  lib.packMeta = Object.fromEntries(packPlan.map(t=>[t.instance,[t.code[0]+' 排',t.code,'地表']]))
  const names = {collection:'家具采集样例.blueprintx16',calibration:cal.name,returned:'家具校准回导.blueprintx16'}
  const example = {}
  lib.inputTokens = []
  for (const [key,name] of Object.entries(names)) {
    const bytes = read('data/samples/'+key+'.blueprintx16')
    assert.equal(digest(bytes),samples[key].sha256)
    const token = scene.fingerprint(bytes)
    lib.tags[token] = samples[key].tag
    if (key!=='returned') lib.inputTokens.push(token)
    if (key==='calibration') assert.equal(token,cal.token)
    scene.read(bytes,name,lib)
    example[key] = {name,b64:bytes.toString('base64')}
  }
  const name = '雾隐渡·万棺树·百米内.blueprintx16'
  const tree = read('examples/'+name)
  lib.tags[scene.fingerprint(tree)] = {demo:true,shift:0}
  example.tree = {name,b64:tree.toString('base64')}
  return {example,packPlan,missing}
}
function photoSheets(base) {
  const sheets = {}
  for (const {image,rows,source,sheetsDir} of Object.values(base.photoCalibrations)) {
    for (const row of rows) {
      const sheet = row.image || image
      if (!sheet || sheets[sheet.name]) continue
      const file = path.resolve(root,'datasets',sheetsDir||path.dirname(source),sheet.name)
      assert(file.startsWith(path.join(root,'datasets','家园设计器')+path.sep))
      const buffer = fs.readFileSync(file)
      assert.equal(digest(buffer),sheet.sha256,sheet.name)
      sheets[sheet.name] = buffer.toString('base64')
    }
  }
  return sheets
}
function kit() {
  const master = json('datasets/家园设计器/家具总库/家具总库.json')
  assert.equal(master.schema,library.schema)
  const lib = catalogue()
  const sample = examples(lib)
  Object.assign(lib,{
    design:readModels(),designStats:manifest.stats,basement:json('models/basement.json'),
    images:json('data/outlines.json'),evidence:json('data/evidence.json'),
    geometry:json('data/geometry.json'),photoSheets:photoSheets(master.base)
  })
  assert.equal(Object.keys(lib.models).length,manifest.stats.total)
  assert.equal(Object.keys(lib.design).length,manifest.stats.total)
  for (const [id,model] of Object.entries(lib.design)) {
    assert.equal(model.name,lib.models[id][0],id)
    assert.equal(model.catalogId,lib.models[id][2],id)
    assert.equal(model.name,master.base.byModel[id].name,id)
    assert.deepEqual(lib.geometry[id],master.base.byModel[id].geometry,id)
  }
  const sources = master.sources.map(library.validate)
  assert.equal(new Set(sources.map(s=>s.token)).size,sources.length)
  return {lib,...sample,sources,intake:master.intake,measurements:master.measurements,groups:[],
    db:gzipSync(JSON.stringify(master.base)).toString('base64')}
}
module.exports = {kit,examples,readModels,readPack,manifest,catalogue,read,digest,root,json}
