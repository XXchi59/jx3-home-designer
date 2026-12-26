# -*- coding: utf-8 -*-
"""Verify the offline library and local cross-file references. Does not launch the editor."""
from pathlib import Path
import json, csv, math, xml.etree.ElementTree as ET, hashlib
from collections import Counter

here = Path(__file__).resolve().parent
base = here.parents[1] / '家具总库'
dest = base / '编辑器实测'
read = lambda f: json.loads(f.read_text('utf-8-sig'))
db = read(dest / '蓝图模型索引.json')
items = db['byModel']
stats = db['stats']
master = read(base / '家具总库.json')['base']['byModel']
assert len(items)==stats['total']==len(master) and items.keys()==master.keys()
counts = Counter()
def local(rel):
    p=(dest/rel).resolve()
    assert here.parents[1] in p.parents and p.is_file(), rel
    return p
def check_bounds(b):
    for lo,hi,size,center in zip(b['min'],b['max'],b['sizeM'],b['centerM']):
        assert math.isfinite(lo) and math.isfinite(hi) and lo<=hi and size>=0
        assert abs(hi-lo-size)<.00001 and abs((hi+lo)*.5-center)<.00001
    assert all(len(b[k])==3 for k in ('min','max','sizeM','centerM'))
for id, row in items.items():
    assert row['model']==int(id) and row['catalogId']==master[id]['catalogId'] and row['name']==master[id]['name']
    assert row['collision'] is None and row['anchorM'] is None and row['passable'] is None
    if row.get('brush'):
        b=row['brush']
        assert row['measuredM'] is None and b['unitCount']==len(b['units'])
        assert b['units'] or b['mode']=='地表材质', id
        for unit in b['units']:
            check_bounds(unit['boundsM'])
            counts['brushUnits']+=1
        counts['brushes']+=1
        continue
    assert row['confirmed'] or row.get('candidate'),id
    assert len(row['sha256'])==64 and row['resourcePath'] and len(row['measuredM'])==3,id
    for k,v in row.items():
        if k.endswith('BoundsM') and v: check_bounds(v)
    counts['withBounds']+=1
    assert max(abs(a-b) for a,b in zip(row['measuredM'],row['localBoundsM']['sizeM']))<.00001
    v=read(local(row['detail']))
    assert v['sha256']==row['sha256']
    if row.get('diagram'):
        doc=ET.parse(local(row['diagram'])).getroot()
        assert doc.tag.endswith('svg') and doc[0].text.startswith(id+' '),id
        geom=v.get('geometry') or v
        assert geom['triangles']==row['triangles'] and geom['usedVertices']==row['vertices']
        assert set(geom['views'])=={'XY','ZY','XZ'}
        assert max(abs(a-b) for a,b in zip(geom['sizeM'],row['measuredM']))<.00001
        counts['diagrams']+=1
    if row['kind']=='mesh' and row['confirmed']:
        assert row['editorCheck']['maxErrorM']<=.001,id
        counts['checked']+=1
    if row['kind']=='group':
        counts['houseComponents']+=len(v['parts'])
    if row['kind'] in ('srt','st'):
        assert row['engineBoundsM']
        counts['trees']+=1
    if row.get('candidate'):counts['candidates']+=1
for k in ['withBounds','brushes','brushUnits','diagrams','trees','candidates','checked']:
    assert counts[k]==stats[k],(k,counts[k],stats[k])
for name,count in [('全库模型进度',stats['total']),('整件与放置框',sum(x['kind'] in ('prefab','group') for x in items.values())),
                   ('笔刷与单件',stats['brushes']),('笔刷部件',stats['brushUnits']),('实测交叉核对',stats['checked']),
                   ('全库原缺轴参考',stats['newAxes']),('图鉴路径候选',stats['candidates']),('植被引擎核对',stats['trees'])]:
    with (dest/(name+'.csv')).open('r',encoding='utf-8-sig',newline='') as f:
        data=list(csv.reader(f))
        assert len(data)==count+1 and all(len(row)==len(data[0]) for row in data),name
        if name=='全库模型进度':assert {row[0] for row in data[1:]}==set(master)
html=(dest/'家具模型查询.html').read_text('utf-8')
rows=json.loads(html.split('type="application/json">')[1].split('</script>')[0])
assert len(rows)==len(items) and {str(r['id']) for r in rows}==set(items)
assert all(x['v']==items[str(x['id'])]['measuredM'] for x in rows)
archive=here/'编辑器核验'/'模型编辑器导出'
index=read(archive/'归档记录.json')
assert not index['errors'],index['errors'][:3]
for key,r in index['byPath'].items():
    p=archive/r['asset']
    assert p.stat().st_size==r['bytes'] and hashlib.sha256(p.read_bytes()).hexdigest()==r['sha256'],key
print('OK',len(items),dict(counts),'archive',len(index['byPath']),'part reviews',stats['partErrors'])
