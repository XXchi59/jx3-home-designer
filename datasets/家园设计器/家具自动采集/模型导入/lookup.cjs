'use strict'
// A local, self-contained lookup. Associated SVGs and JSON stay in the project.
const fs=require('node:fs'),path=require('node:path')
function render(db){
  const priority=new Map([19213,19212,11580,15094].map((id,i)=>[id,i]))
  const compact=Object.values(db.byModel).sort((a,b)=>(priority.get(a.model)??4)-(priority.get(b.model)??4)||a.model-b.model).map(p=>({
    id:p.model,n:p.name,c:p.category,t:p.state,k:p.kind,b:p.method,v:p.measuredM,o:p.centerM,a:p.priorM,
    f:p.houseBoundsM?.sizeM,p:p.placementBoundsM?.sizeM,d:p.declaredBoundsM?.sizeM,
    m:p.componentBoundsM?.sizeM,r:p.review,g:p.diagram,j:p.detail,h:p.opening,u:p.resourcePath,s:p.scale,
    w:p.sockets.length,z:p.brush?.units.map(x=>[x.asset,x.boundsM.sizeM]),l:p.brush?.linkedModel
  }))
  return fs.readFileSync(path.join(__dirname,'lookup.html'),'utf8').replace('<!-- RECORDS -->',()=>JSON.stringify(compact).replaceAll('<','\\u003c'))
}
module.exports={render}
