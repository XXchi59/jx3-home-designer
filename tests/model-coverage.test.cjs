'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {catalogue,readModels}=require('../scripts/data.cjs'),D=require('../lib/design.js'),P=require('../lib/preview.js')
const data=readModels(),specs=require('../models/basement.json')
const lib=catalogue(),geometry=D.combine({},data)
const entries=Object.entries(data)
const missing=[2062,2080,3424,12556,12558,12559,12561,12568,12571,12572,12576,12577,19417]
const particle=[2250,2375,2473,3194,15913,15914]
test('按单件静态几何口径计算家具覆盖，六种地下室另列',()=>{
  const material=entries.filter(([id,m])=>m.brush&&!specs[id])
  const effects=entries.filter(([id,m])=>m.method==='特效或灯光辅助框'||particle.includes(+id))
  const solid=entries.filter(([id,m])=>!m.brush&&m.method!=='特效或灯光辅助框'&&!particle.includes(+id))
  assert.equal(material.length,133)
  assert.equal(effects.length,209)
  assert.equal(entries.filter(([id,m])=>m.brush&&specs[id]).length,6)
  assert.equal(solid.length,8938)
  assert.equal(entries.length,solid.length+effects.length+material.length+6)
  assert.deepEqual(solid.filter(([id,m])=>!m.mesh).map(([id])=>+id),missing)
  const preview=solid.filter(([id,m])=>m.mesh)
  assert.equal(preview.length,8925)
  assert.equal(preview.filter(([id,m])=>!m.confirmed).length,11)
  for(const [id,m] of preview){
    const row={model:+id,kind:'furniture',group:lib.models[id][1],scale:[1,1,1]}
    assert.equal(P.proxy(row,geometry[id]).shape,m.confirmed?'mesh':'point',m.name)
  }
})
