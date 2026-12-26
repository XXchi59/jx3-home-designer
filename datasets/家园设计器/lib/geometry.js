// 仅生成预排参考。XYZ 均为家具本地坐标，单位米，倍率为 1。
// offset 为摆放点指向外框中心的向量。没有位置依据时，不能用半高或零代替。
;(function (scope, factory) {
  'use strict'
  if (typeof module==='object' && module.exports) module.exports=factory()
  else scope.JXGeometry=factory()
})(globalThis, function () {
  'use strict'
  const axes=['X','Y','Z']
  const blank=()=>[null,null,null]
  const positive=n=>Number.isFinite(n) && n>0
  const sizes=a=>axes.map((_,i)=>positive(a?.[i])?a[i]:null)
  const offsets=a=>axes.map((_,i)=>Number.isFinite(a?.[i])?a[i]:null)
  const apart=(a,b,factor=1.25)=>positive(a)&&positive(b)&&Math.max(a,b)>factor*Math.min(a,b)
  const close=(a,b,factor)=>a.every((x,i)=>positive(x)&&positive(b?.[i])&&!apart(x,b[i],factor))
  const grade=(s,l)=>s.every(positive)?l:s.some(positive)?'partial':'unknown'
  const tierInfo={
    measured:['measured','库内实测外框'], nominal:['spec','品名规格'],
    socketEstimate:['estimate','品名与已占用挂点推算'],
    designReference:['approx','旧设计参考外框'], modelReference:['approx','比例示意模型外框']
  }
  function center(d) {
    const out=offsets(d?.centerOffsetXYZ_M)
    if (d?.centerOffsetXZ_M) {
      const [x,,z]=offsets([d.centerOffsetXZ_M[0],null,d.centerOffsetXZ_M[1]])
      out[0]??=x
      out[2]??=z
    }
    return out
  }
  function record(model,size,source,level,extra={}) {
    return {model,size,offset:blank(),source,level:grade(size,level),conflict:false,...extra}
  }
  function existing(item) {
    const d=item.dimensions
    if (!d) return null
    const tier=d.measured?.sizeXYZ_M?.every(positive)?'measured':d.tier
    if (!Object.hasOwn(tierInfo,tier)) return null
    const reference=d[tier],size=sizes(reference?.sizeXYZ_M)
    if (!size.some(positive)) return null
    const [level,label]=tierInfo[tier]
    const conflict=!!d.review
    const offset=center(reference)
    // 同型号的旧设计只记录 XZ 偏心。只有三边都相符时才借用示意外框的缺轴中心。
    let supplement=false
    if (!conflict && ['designReference','socketEstimate'].includes(tier) &&
        close(size,d.modelReference?.sizeXYZ_M,1.02)) {
      const alt=center(d.modelReference)
      for (let i=0;i<3;i++) {
        if (offset[i]==null && alt[i]!=null) {
          offset[i]=alt[i]
          supplement=true
        }
      }
    }
    const source=tier==='nominal' ? reference.basis||label : label
    return record(item.model,size,source,level,{offset,conflict,tier,
      ...(supplement?{offsetSource:'同型号相近外框的示意中心补充'}:{}),
      ...(reference.purpose?{purpose:reference.purpose}:{})})
  }

  function filename(item) {
    try {
      const file=(item.preview||'').split(/[?#]/)[0].split('/').pop()
      return decodeURIComponent(file).toLowerCase()
    } catch { return '' }
  }
  const plain=name=>name.replace(/·(优|改)$/,'')
  const metre=name=>Number(name.match(/(\d+(?:\.\d+)?)米/)?.[1])||null
  // 只接受明确的构件族、变体号和三段规格。排除房屋分组末尾的楼层号、图鉴流水号等。
  function block(item,file) {
    const m=file.match(/^[a-z]+_(blocks|hblocks|rblocks\d+)_[mi]_[a-z0-9_]+_\d\d_(\d+)_(\d+)_(\d+)_hd(?:\.mesh)?\.png$/)
    if (!m) return null
    const category=item.category||''
    if (!(m[1]==='blocks'?category==='建筑-积木':m[1]==='hblocks'?category.startsWith('模块-'):category==='建筑-岩层')) return null
    const codes=m.slice(2).map(Number)
    if (!codes.every(Number.isSafeInteger) || codes.filter(positive).length<2) return null
    return {family:m[1],codes}
  }
  function swatch(item,file) {
    if (item.category!=='功能') return null
    const m=file.match(/^wallpaper1_3_(200|400)[a-z]\d+_hd\.mesh\.png$/)
    return m && Number(m[1])/100===metre(item.name)?m[1]:null
  }
  function add(map,key,value) {
    if (!map.has(key)) map.set(key,[])
    map.get(key).push(value)
  }

  // 枚举六种轴序，要求来自不同品名、具有实际挂点参照的积木共同确定唯一映射。
  // 当前库的横梁 25_1000_25、柱子 25_25_400、平板 100_100_25 等共同支持 ZXY 厘米。
  // 仅供同体系的 blocks、hblocks、rblocks 预排，不推广到院墙、房屋、道路等其他体系。
  function calibration(items,variants) {
    let orders=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]]
    const anchors=new Set()
    for (const item of items) {
      if (item.category!=='建筑-积木'||item.dimensions?.tier!=='socketEstimate') continue
      const name=plain(item.name), candidates=variants.get(name)
      if (!candidates?.length || !candidates.every(v=>v.codes.join()===candidates[0].codes.join())) continue
      const known=item.dimensions.socketEstimate?.sizeXYZ_M
      if (!known?.every(positive)) continue
      // 有些文件名仅保留整厘米，如 0.125 米写作 12。保留原数，不反向修约。
      const cm=candidates[0].codes
      orders=orders.filter(order=>order.every((j,i)=>Math.abs(cm[j]-known[i]*100)<=0.51))
      anchors.add(name)
    }
    return orders.length===1 && anchors.size>=2 ? orders[0] : null
  }

  function make(db) {
    const items=Object.values(db.byModel)
    const variants=new Map(), blocks=new Map(), colors=new Map(), sheets=new Map()
    for (const item of items) {
      const file=filename(item), info=block(item,file)
      if (info) {
        blocks.set(item.model,info)
        if (info.family==='blocks') add(variants,plain(item.name),info)
      }
      const color=swatch(item,file)
      if (color) {
        sheets.set(item.model,color)
        if (item.dimensions?.tier==='modelReference') add(colors,color,item)
      }
    }
    const order=calibration(items,variants)
    function infer(item) {
      const {model,name,category}=item
      const prev=existing(item)
      if (prev) return prev
      const extra=db.measurement?.specs?.[model]
      if(extra)return {...extra,size:extra.size.slice(),offset:extra.offset.slice()}
      const base=name.match(/^(?:悬·)?(\d+(?:\.\d+)?)[×xX](\d+(?:\.\d+)?)米$/)
      if (base && category==='功能-基座' && +base[1]>0 && +base[2]>0)
        return record(model,[+base[1],null,+base[2]],'基座品名的平面承载范围','partial')
      const cube=name.match(/(?:^|·)(?:正方体|方体)(\d+(?:\.\d+)?)米(?:·|$)/)
      if (cube && ['建筑-积木','建筑-岩层'].includes(category) && +cube[1]>0)
        return record(model,Array(3).fill(+cube[1]),'品名明确的正方体边长','spec')

      const target=blocks.get(model)
      const siblings=category==='建筑-积木'?variants.get(plain(name)):null
      const equivalent=siblings?.length>=2 && siblings.every(v=>v.codes.join()===siblings[0].codes.join())
      const preview=target || (equivalent?siblings[0]:null)
      const length=metre(name)
      if (preview && order) {
        // 如栏杆 0_200_100，只保留有依据的两轴，未知厚度不能作 0 处理。
        const size=order.map(i=>preview.codes[i]>0?preview.codes[i]/100:null)
        const extra={previewCm:preview.codes.slice(),previewOrder:[0,1,2].map(i=>'XYZ'[order.indexOf(i)]).join('')}
        // 名称与资源文件有时相互矛盾，例如“墙2米”却对应 10_400_500。
        if (length && !size.includes(length)) {
          return record(model,blank(),'品名与图鉴构件规格冲突，待测','unknown',
            {...extra,conflict:true,nominalM:length})
        }
        const source=target?'图鉴构件文件名三段规格推算':'同名积木多款一致的图鉴规格推算'
        return record(model,size,source,'approx',extra)
      }

      // 色布只借用同文件族、同边长、多个色号一致且有挂点佐证的参考外框。
      // 普通墙纸、传送距离、灯光范围不属于这个系列。
      const same=colors.get(sheets.get(model))
      if (same?.length>=3) {
        const size=sizes(same[0].dimensions.modelReference.sizeXYZ_M)
        if (size[0]===length && size[2]===length && positive(size[1]) &&
            same.every(t=>close(size,t.dimensions.modelReference.sizeXYZ_M,1.001)) &&
            same.some(t=>t.dimensions.observedTopSockets?.some(h=>Math.abs(h-size[1])<0.0001))) {
          return record(model,size,'同规格色布的示意外框与挂点参考','approx')
        }
      }
      if (length && category==='建筑-积木') {
        if (/柱子|圆柱|方柱/.test(name))
          return record(model,[null,length,null],'柱件品名高度','partial')
        if (/横梁/.test(name))
          return record(model,[length,null,null],'横梁品名跨度','partial')
      }
      if (preview) return record(model,blank(),'构件规格轴序待核','unknown',{previewCm:preview.codes.slice()})
      if (length && !['功能-机关','景观-特效'].includes(category))
        return record(model,blank(),'仅有品名规格，未确定方向','unknown',{nominalM:length})
      return record(model,blank(),'暂无尺寸依据','unknown')
    }
    return Object.fromEntries(items.map(item=>[item.model,infer(item)]))
  }

  function median(values) {
    const n=values.length
    if (!n) return null
    values.sort((a,b)=>a-b)
    const mid=Math.floor(n/2)
    return n%2?values[mid]:values[mid-1]/2+values[mid]/2
  }

  // JXMeasure.records() 提供的 unitLengthM 和 sizeM 已折算至 1 倍，切勿再除一次倍率。
  function resolve(base,measurements=[]) {
    const size=base.size.slice(),offset=base.offset.slice(),values=[[],[],[]]
    const offsetsByAxis=[[],[],[]]
    const images=[new Set(),new Set(),new Set()]
    for (const row of measurements) {
      if (row?.model!==base.model) continue
      const axis=axes.indexOf(row.axis),v=row.unitLengthM??row.sizeM
      if (axis<0 || !positive(v)) continue
      values[axis].push(v)
      if(row.calibration&&Number.isFinite(row.offsetM))offsetsByAxis[axis].push(row.offsetM)
      if (row.image?.name) images[axis].add(row.image.name)
    }
    const samples=values.map(v=>v.length),measured=values.map(median)
    const axisSources=size.map(x=>positive(x)?base.source:null)
    let conflict=base.conflict
    for (let i=0;i<3;i++) {
      const v=measured[i]
      if (!positive(v)) {
        if (base.level==='measured') measured[i]=size[i]
        continue
      }
      if (apart(values[i][0],values[i].at(-1)) || apart(v,size[i])) conflict=true
      size[i]=v
      axisSources[i]='截图测量中位数'
      const centers=offsetsByAxis[i],mid=median(centers)
      if(mid!=null){
        const margin=Math.max(.05,v*.1)
        if(centers.at(-1)-centers[0]>margin || (offset[i]!=null&&Math.abs(offset[i]-mid)>margin))conflict=true
        offset[i]=mid
      }
    }
    const count=measured.filter(positive).length
    const level=count===3?'measured':grade(size,base.level==='unknown'||base.level==='partial'?'approx':base.level)
    let source=base.source
    if (samples.some(Boolean)) {
      source=samples.every(Boolean)?'截图测量三轴中位数':
        '截图测量 '+axes.filter((_,i)=>samples[i]).join('、')+' 轴'+(base.size.some(positive)?'，其余沿用'+base.source:'')
    }
    const offsetSamples=offsetsByAxis.map(a=>a.length)
    const offsetSource=offsetSamples.some(Boolean)?'按校准排截图估测 '+axes.filter((_,i)=>offsetSamples[i]).join('、')+' 轴偏移':base.offsetSource
    return {...base,size,offset,offsetSamples,offsetSource,level,source,conflict,measured,samples,axisSources,
      measurementImages:images.map(set=>[...set])}
  }
  return Object.freeze({make,resolve})
})
