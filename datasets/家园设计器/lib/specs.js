'use strict'

// 仅在构建资料时运行。所有规则都从原始图鉴与样件复算，不以先前派生的尺寸为依据。
// make 只提供可按方向解释的局部参考。clues 中的数字仅作检索提示，不进入预览尺寸。
function fileOf(item) {
  try {
    return decodeURIComponent((item.preview||'').split(/[?#]/)[0].split('/').pop()).toLowerCase()
  } catch { return '' }
}
const near=(a,b,tol=0.0001)=>Number.isFinite(a)&&Math.abs(a-b)<tol
const toMetres=cm=>cm/100
const ids=rows=>rows.map(r=>r.model).sort((a,b)=>a-b)
const tool=t=>!!t.linkedSingleModel ||
  (/^(建筑-|景观-花草刷)/.test(t.category) && /·连$|[大小]笔刷$/.test(t.name))
const available=t=>!t.forTest && !tool(t) && !t.dimensions?.tier &&
  !t.dimensions?.measured?.sizeXYZ_M && !t.dimensions?.review
function entry(item,size,rule,source,evidence) {
  return {model:item.model,size,offset:[null,null,null],level:size.includes(null)?'partial':'approx',
    conflict:false,source,rule,evidence}
}

// 图鉴号以外的数字未经校验不能作尺寸。这里比对同名梁、柱、板的三段编码和独立挂点依据。
function blockOrder(db) {
  const pairs=[[8977,9226],[8976,9241],[8975,9234]]
  for (const [socket,code] of pairs) {
    const ref=db.byModel[socket], variant=db.byModel[code]
    if (!ref || !variant || ref.name.replace(/·优$/,'')!==variant.name) return null
    const size=ref.dimensions?.socketEstimate?.sizeXYZ_M
    const match=fileOf(variant).match(/_blocks_m_\w+_\d\d_(\d+)_(\d+)_(\d+)_hd(?:\.mesh)?\.png$/)
    if (!match || ![2,3,1].every((index,i)=>near(size?.[i],toMetres(Number(match[index]))))) return null
  }
  return pairs
}
function lightModules(db,items,result) {
  const anchors=blockOrder(db)
  if (!anchors) return
  const shapes={beam:'带',cone:'扇',floor:'栅格',pillar:'圆柱',semicircle:'半球'}
  const groups=new Map()
  for (const item of items) {
    if (item.category!=='模块-灯带' || item.scale?.mode!=='xyz' || item.forTest) continue
    const match=fileOf(item).match(/^(dd|mt)_blocks_m_(beam|cone|floor|pillar|semicircle)(\d\d)_normal_\d\d_(\d+)_(\d+)_(\d+)s_hd\.mesh\.png$/)
    if (!match || !item.name.endsWith('·'+shapes[match[2]])) continue
    const cm=match.slice(4).map(Number)
    if (!cm.every(n=>Number.isSafeInteger(n)&&n>0)) continue
    if (!groups.has(match[2])) groups.set(match[2],[])
    groups.get(match[2]).push({item,variant:match[1]+match[3],cm})
  }
  for (const [shape,group] of groups) {
    // 仅同形体跨恒光、炫光、素木三个版本一致，且能由梁、柱、板校准时才应用。
    const variants=new Set(group.map(x=>x.variant))
    if (!['dd01','dd02','mt06'].every(v=>variants.has(v)) ||
        !group.every(x=>x.cm.join()===group[0].cm.join())) continue
    const [z,x,y]=group[0].cm
    const peers=ids(group.map(x=>x.item))
    for (const {item,cm} of group) {
      if (!available(item)) continue
      result[item.model]=entry(item,[x,y,z].map(toMetres),'blocks-light',
        '灯带同形三系列编码一致，按积木 ZXY 规格推算',
        {shape,previewCm:cm,previewOrder:'ZXY',peers,anchors})
    }
  }
}

// 只覆盖有原生向上挂点的地墁系列。AB 段和 special 两种预览名必须在本系列相互印证。
function paving(db,items,result) {
  const refs=[9443,9445,9446]
  if (!refs.every(id=>{
    const r=db.byModel[id], size=r?.dimensions?.modelReference?.sizeXYZ_M
    return r && /^roadsystem7_ab200_[cef]_hd\.mesh\.png$/.test(fileOf(r)) &&
      near(size?.[0],2,0.02) && near(size?.[2],2,0.02) && near(size?.[1],0.1) &&
      r.dimensions.observedTopSockets?.some(v=>near(v,0.1))
  })) return
  for (const [family,cm] of [[7,200],[9,200],[12,400]]) {
    const prefix='roadsystem'+family+'_'
    const rows=items.filter(t=>!t.forTest && !tool(t) && t.category==='建筑-地面' && fileOf(t).startsWith(prefix))
    const normal=rows.filter(t=>new RegExp('^'+prefix+'ab'+cm+'_[a-f]_hd\\.mesh\\.png$').test(fileOf(t)))
    const special=rows.filter(t=>new RegExp('^'+prefix+'special_0[1-4]_'+cm+'_'+cm+'_10_0_hd\\.mesh\\.png$').test(fileOf(t)))
    if (new Set(special.map(fileOf)).size!==4 || new Set(normal.map(fileOf)).size!==6) continue
    const top=normal.filter(t=>t.dimensions?.observedTopSockets?.length)
    if (!top.length || top.some(t=>t.dimensions.observedTopSockets.some(v=>!near(v,0.1)))) continue
    const edge=toMetres(cm)
    for (const item of [...normal,...special]) {
      if (!available(item)) continue
      result[item.model]=entry(item,[edge,0.1,edge],'paving-grid',
        '同系地墁拼接规格与上挂点高度推算，按网格预排',
        {family,edgeCm:cm,topSocketModels:ids(top),specialModels:ids(special),referenceModels:refs})
    }
  }
}

function houseCode(t) {
  const m=fileOf(t).match(/^[a-z]+_house_[hlm]_(house\d+|kiosk\d+|pavilion)_[a-z]+_\d\d_(\d{1,2})_(\d{1,2})_(0[123])_hd(?:\.group|_p\.prefab)\.png$/)
  return m && Number(m[2])>0 && Number(m[3])>0 ?
    {family:m[1],depth:Number(m[2]),width:Number(m[3]),suffix:m[4]} : null
}
function buildings(db,items,result) {
  const ref=db.byModel[187], parts=db.templates?.[187]?.builtInParts
  if (!ref || !Array.isArray(parts) || !parts.every(p=>Array.isArray(p) &&
      typeof p[0]==='string' && Array.isArray(p[3]))) return
  const key=houseCode(ref)
  if (!key || key.depth===key.width) return
  // 江南西厢的分组均为单位变换，内建件局部中心的跨度可直接比较。
  // 如有嵌套变换或坐标缺失，不套用这套简化的复核方法。
  const groups=new Set([''])
  for (const [path,type,,raw] of parts) {
    if (type!==2) continue
    if (raw.length!==8 || ![1,0,0,0,1,0,0,0].every((v,i)=>near(raw[i],v))) return
    groups.add(path)
  }
  const points=[]
  for (const [path,type,,raw] of parts) {
    if (type===2) continue
    if (!groups.has(path.split('.').slice(0,-1).join('.')) || raw.length<8 || !raw.every(Number.isFinite)) return
    points.push(raw.slice(-3))
  }
  if (points.length<3) return
  const span=k=>{
    const v=points.map(t=>t[k])
    return toMetres(Math.max(...v)-Math.min(...v))
  }
  if (!near(span(0),key.width,0.01) || !near(span(2),key.depth,0.01)) return
  for (const item of items) {
    if (!available(item) || !['建筑-主屋','建筑-厢房','建筑-亭台'].includes(item.category)) continue
    const code=houseCode(item)
    if (!code || (code.family!==key.family && code.depth!==code.width)) continue
    result[item.model]=entry(item,[code.width,null,code.depth],'building-grid',
      '房屋平面模数，按江南西厢内建件中心跨度对照，未计屋檐',
      {referenceModel:187,referencePoints:points.length,referenceSpanXZ:[span(0),span(2)],code})
  }
}

function make(db) {
  const rows=Object.values(db.byModel),result={}
  lightModules(db,rows,result)
  paving(db,rows,result)
  buildings(db,rows,result)
  return result
}

function nameLength(name) {
  const m=name.match(/(\d+(?:\.\d+)?|廿四|十六|十二|八)米/)
  if (!m) return null
  return ({廿四:24,十六:16,十二:12,八:8})[m[1]]||Number(m[1])||null
}
function clues(db) {
  const specs=make(db),out={}
  for (const t of Object.values(db.byModel)) {
    if (specs[t.model] || t.forTest || t.dimensions?.tier || t.dimensions?.measured?.sizeXYZ_M) continue
    const f=fileOf(t), n=nameLength(t.name), label=t.category
    const info=(summary,fields)=>{out[t.model]={summary,...fields}}
    if (tool(t)) {
      info('连排或笔刷入口，先核对实际落地单件',{family:'brush',single:t.linkedSingleModel??null})
      continue
    }
    if (n && ['家具-墙纸','景观-树木','景观-灌木','模块-屋顶','建筑-水池','景观-特效','功能-机关'].includes(label)
      && (label!=='模块-屋顶'||t.name.includes('圆顶'))) {
      const reason={'家具-墙纸':'墙纸形状各异，轴向及厚度待核','景观-树木':'未核实树高或冠幅',
        '景观-灌木':'待区分直径、边长与高度','模块-屋顶':'圆顶跨度与高度待核',
        '建筑-水池':'地下室水平规格与开挖深度待核','景观-特效':'仅作效果范围参考','功能-机关':'仅作机关距离参考'}[label]
      info('品名标称 '+n+' 米，'+reason,{family:'name',nominalM:n})
      continue
    }
    const triplet=f.match(/^[a-z]+_(wall|path|corridor|swall|base)_m_[a-z0-9_]+_\d\d_(\d+)_(\d+)_(\d+)_hd(?:\.mesh|_p\.prefab)\.png$/)
    const road=f.match(/^(roadsystem\d+|railing\d+)_[a-z]+_\d\d_(\d+)_(\d+)_(\d+)_(\d+)_hd\.mesh\.png$/)
    const conflict=f.match(/^[a-z]+_hblocks_[mi]_wall\d+_\w+_\d\d_(\d+)_(\d+)_(\d+)_hd\.mesh\.png$/)
    const ab=f.match(/^(?:roadsystem\d+|railing\d+|[a-z]+_(?:wall|base|path|corridor)_m_\w+)_ab(\d+)_[a-z]_hd(?:\.mesh|_p\.prefab)\.png$/)
    if (triplet||road) {
      const [family,...codes]=(triplet||road).slice(1)
      info('图鉴编码 '+codes.join('_')+'，单位或轴向尚未核实',{family,codes})
    } else if (conflict && n && !conflict.slice(1).some(v=>Number(v)===n*100)) {
      info('品名 '+n+' 米与图鉴编码 '+conflict.slice(1).join('_')+' 有分歧',{family:'wall-conflict',nominalM:n,codes:conflict.slice(1)})
    } else if (ab) {
      info('图鉴编码 AB'+ab[1]+'，未确定对应边长、厚度或铺设间距',{family:'AB',codes:[ab[1]]})
    }
  }
  return out
}

module.exports={make,clues}
