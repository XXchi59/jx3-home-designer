'use strict'
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const {gzipSync} = require('node:zlib')
const {kit,manifest,read,root,readPack} = require('./data.cjs')
const source = file => read(file).toString('utf8').replace(/\r\n/g,'\n')
function bundle() {
  const js = esbuild.buildSync({absWorkingDir:root,entryPoints:['src/view3d.mjs'],
    bundle:true,minify:true,legalComments:'inline',format:'iife',target:'es2022',write:false})
  const license = source('node_modules/three/LICENSE')
  return '/* Three.js + OrbitControls\n'+license+'*/\n'+js.outputFiles[0].text
}
const files = (dir,ext,names) => names.split(' ').map(n=>source(dir+'/'+n+'.'+ext))
const scripts = [
  bundle(), ...files('lib','js','codec diff scene basement'),source('src/basement.js'),
  ...files('lib','js','edit geometry review preview design collect library silhouette row-photo'),
  ...files('src','js','model-card map measure row-panel groups catalog vault editor app')
]
const css = files('src','css','style measure catalog groups studio row-panel design basement')
const data = kit()
for (const id of manifest.packs) readPack(id)
const compressed = gzipSync(JSON.stringify(data),{level:6}).toString('base64')
const page = source('src/index.html')
  .replace('/* CSS */',()=>css.join('\n'))
  .replace('/* DATA */',()=>JSON.stringify(compressed))
  .replace('/* JS */',()=>scripts.join('\n;\n').replace(/<\/script/gi,'<\\/script'))
const output = path.join(root,'打开蓝图工坊.html')
const tmp = output+'.'+process.pid+'.tmp'
fs.writeFileSync(tmp,page,{flag:'wx'})
fs.renameSync(tmp,output)
console.log('已生成',output,manifest.stats.total,'款图鉴，',manifest.packs.length,'个网格包')
