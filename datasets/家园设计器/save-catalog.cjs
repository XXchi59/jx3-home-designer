// Node.js 20+，只访问魔盒的公开 std 家具图鉴和分类。绝不写入游戏目录。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {setTimeout: pause} = require('node:timers/promises');
const root = path.join(__dirname, '数据存档');
const fallbackDir = path.join(__dirname, '..', '.fengdu-preview-build');
const api = 'https://node.jx3box.com/house/furniture?client=std&per=50&page=';
const categories = 'https://data.jx3box.com/pvx/homeland/output/homeland_category.json';
const origin = 'https://www.jx3box.com/furniture/';
const date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Hong_Kong'}).format(new Date());
const now = () => new Date().toISOString();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = bytes => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
const put = (dir, file, bytes) => fs.writeFileSync(path.join(dir, file), bytes, {flag:'wx'});
const read = (dir, file) => fs.readFileSync(path.join(dir, file));
const padded = n => String(n).padStart(3, '0');
function openOutput() {
  fs.mkdirSync(path.join(root, date), {recursive:true});
  for (let i=1; ;i++) {
    const dir = path.join(root, date, i===1 ? '魔盒图鉴' : '魔盒图鉴-'+i);
    try { fs.mkdirSync(dir); return dir; }
    catch(e) { if(e.code!=='EEXIST') throw e; }
  }
}

function checkPage(p, n, first = p) {
  assert(Number.isSafeInteger(p.total) && p.total>0 && p.total===first.total);
  assert.equal(p.per,50);
  assert.equal(p.page,n);
  assert.equal(p.pages,Math.ceil(p.total/p.per));
  assert(Array.isArray(p.list) && p.list.length===Math.min(p.per,p.total-(n-1)*p.per));
}

async function collect() {
  const started = now();
  const dir = openOutput();
  fs.mkdirSync(path.join(dir, '原始分卷'));
  console.log('Saving to',dir);
  let stopped = '';
  async function get(url, fallback, file, validate) {
    let bytes, source;
    try {
      if (stopped) throw new Error(stopped);
      const res = await fetch(url, {signal: AbortSignal.timeout(12000), redirect: 'error'});
      if (!res.ok) throw new Error('HTTP '+res.status);
      bytes = Buffer.from(await res.arrayBuffer());
      validate(json(bytes));
      source = {type:'web', retrievedAt:now(), lastModified:res.headers.get('last-modified')};
    } catch (e) {
      // 不重试失效或受限的接口。其余页只采用已保存且页码与总数一致的历史数据。
      if (!stopped) {
        stopped='Stopped web requests at '+url+' ('+e.message+')';
        console.warn(stopped);
      }
      bytes = read(fallbackDir, fallback);
      validate(json(bytes));
      source = {type:'local', retrievedOn:'2026-12-03', file:fallback, reason:stopped};
    }
    put(dir,file,bytes);
    return {file, url, source, bytes:bytes.length, sha256:sha(bytes)};
  }
  const page = (n, first) => get(api+n,'catalog-full-'+padded(n)+'.json',
      '原始分卷/'+padded(n)+'.json', d=>checkPage(d,n,first));
  const pages=[await page(1)];
  const first=json(read(dir,pages[0].file));
  let next=2;
  const worker = async () => {
    while(next<=first.pages) {
      const n=next++;
      if (!stopped) await pause(180);
      pages[n-1]=await page(n,first);
      if(n%30===0||n===first.pages) console.log(n,'/',first.pages);
    }
  };
  await Promise.all([worker(),worker()]);
  const category=await get(categories,'catalog-categories.json','家具分类.json',
      v=>assert(Object.values(v).length>0 && Object.values(v).every(g=>g.name&&Array.isArray(g.children))));
  const manifest={version:1, title:'剑网3魔盒 · 庐园广记', client:'std', website:origin, started, finished:now(),
    total:first.total, per:first.per, category, pages};
  put(dir,'来源记录.json', JSON.stringify(manifest,null,2));
  return dir;
}

function preview(file) {
  const normalized = file?.replace(/\\/g,'/').toLowerCase();
  const asset = normalized?.match(/\/homeland\/(.+)\.tga$/)?.[1];
  if(!asset || asset.includes('..') || asset.startsWith('/') || asset.includes(':')) return null;
  const name=asset==='default'?'default/default':asset;
  return new URL(name+'.png','https://img.jx3box.com/homeland/homeland/std/').href;
}
function loadVerified(dir) {
  const record=read(dir,'来源记录.json');
  const m=json(record);
  assert(m.pages.length===Math.ceil(m.total/m.per) && m.per===50);
  const checked = (entry, expected) => {
    assert.equal(entry.file,expected);
    const buf=read(dir,entry.file);
    assert.equal(buf.length,entry.bytes);
    assert.equal(sha(buf),entry.sha256);
    return json(buf);
  };
  const groups=checked(m.category,'家具分类.json');
  const list=m.pages.flatMap((e,i)=>{
    assert.equal(e.url,api+(i+1));
    const p=checked(e,'原始分卷/'+padded(i+1)+'.json');
    checkPage(p,i+1,m);
    return p.list;
  });
  assert.equal(list.length,m.total);
  assert.equal(new Set(list.map(r=>r.dwID)).size,m.total,'重复图鉴号');
  const links=list.map(r=>{
    assert(Number.isSafeInteger(r.dwID) && r.dwID>0 && r.szName);
    const group=groups[r.nCatag1Index];
    const sub=group?.children.find(s=>Number(s.nCatag2Index)===Number(r.nCatag2Index));
    return {dwID:r.dwID,nRepresentID:r.nRepresentID,szName:r.szName,
      category:[group?.name,sub?.szName].filter(Boolean).join(' / ')||null,
      detailUrl:origin+r.dwID,previewUrl:preview(r.Path)};
  });
  const uniqueCount=key=>new Set(list.map(r=>r[key]).filter(v=>v!=null)).size;
  const coverage={
    pageCount:m.pages.length, webPages:m.pages.filter(e=>e.source.type==='web').length,
    fallbackPages:m.pages.filter(e=>e.source.type==='local').map(e=>e.file),
    categorySource:m.category.source.type, categories:Object.keys(groups).length,
    subcategories:Object.values(groups).reduce((s,t)=>s+t.children.length,0),
    total:list.length, uniqueCatalogIds:uniqueCount('dwID'), uniqueModelIds:uniqueCount('nRepresentID'),
    uniqueNames:uniqueCount('szName'), previewLinks:links.filter(x=>x.previewUrl).length,
    uniquePreviewLinks:new Set(links.map(x=>x.previewUrl).filter(Boolean)).size,
    fields:[...new Set(list.flatMap(r=>Object.keys(r)))].sort(),
  };
  return {m, record, coverage, list, links};
}
function summarize(dir) {
  const {m,record,coverage,list,links}=loadVerified(dir);
  const fileMap={'来源记录.json':sha(record),'家具分类.json':m.category.sha256};
  function save(file, text) {
    put(dir,file,text);
    fileMap[file]=sha(text);
  }
  save('家具原始图鉴.json','{"total":'+list.length+',"list":[\n'+list.map(row=>JSON.stringify(row)).join(',\n')+'\n]}\n');
  save('预览与详情链接.json','[\n'+links.map(row=>JSON.stringify(row)).join(',\n')+'\n]\n');
  const report={title:m.title, started:m.started, finished:m.finished, coverage, sha256:fileMap,
    notes:[
      '来源为第三方剑网3魔盒公开 std 图鉴，时间为 UTC。对应数据属于图鉴记录，不能据此断定同版本客户端的实际可用性。',
      '原始分卷保留各页响应正文，来源记录列出逐页请求地址、取得时间和 SHA-256。家具原始图鉴按页序合并 list，未减少任何行内字段。',
      '预览链接按图鉴 Path 和魔盒图片路径规则生成，详情链接以完整图鉴号构造。未请求图片，未验证逐张图片的可用性。',
      'szHeightLimit 表示允许摆放的高度范围，不代表物件高度。此存档不含实测几何、客户端模型或碰撞数据。',
      '执行 node save-catalog.cjs --verify '+path.basename(path.dirname(dir))+'/'+path.basename(dir)+' 可离线复核。'
    ]};
  put(dir,'覆盖核验.json',JSON.stringify(report,null,2)+'\n');
  verify(dir);
}
function verify(dir) {
  const {coverage,list,links}=loadVerified(dir);
  const report=json(read(dir,'覆盖核验.json'));
  assert.deepEqual(report.coverage,coverage);
  for(const file of ['家具分类.json','来源记录.json','家具原始图鉴.json','预览与详情链接.json'])
    assert.equal(sha(read(dir,file)),report.sha256[file],file);
  assert.deepEqual(json(read(dir,'家具原始图鉴.json')),{total:list.length,list});
  assert.deepEqual(json(read(dir,'预览与详情链接.json')),links);
  console.log('已核对分卷、分类、完整字段和链接',dir,{...coverage,fields:coverage.fields.length});
}
async function main() {
  const [cmd, name]=process.argv.slice(2);
  if(!cmd) return summarize(await collect());
  assert(cmd==='--verify' && /^\d{4}-\d{2}-\d{2}[\\/]魔盒图鉴(-\d+)?$/.test(name),
    '用法：node save-catalog.cjs [--verify YYYY-MM-DD/魔盒图鉴]');
  verify(path.join(root,name));
}
if(require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={collect,verify,summarize};
