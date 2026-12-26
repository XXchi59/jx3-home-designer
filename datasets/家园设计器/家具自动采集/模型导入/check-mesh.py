# -*- coding: utf-8 -*-
"""Run with the scene editor's bundled Python 3.7 (-B). Read-only local verification."""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys

here = Path(__file__).resolve().parent
install = here.parents[2] / '编辑器' / 'mydata'
tool = install / 'EditorTool' / 'QSceneEditor' / 'ScriptPython'
sys.path.insert(0, str(tool))
from CLI.services import mesh_service

root = install / 'client' / 'data' / 'UGC' / 'IDE' / 'source' / 'Home'
target = here / '编辑器核验' / '文件头交叉核对.json'
archive = here / '编辑器核验' / '模型编辑器导出'
plan = json.loads((here / '编辑器核验' / '待测路径.json').read_text('utf-8-sig'))
extra = here / '编辑器核验' / '补充路径.json'
if extra.is_file():
    plan['tasks'].extend(t for t in json.loads(extra.read_text('utf-8-sig'))['tasks'] if t['kind']=='mesh')
# Some prefabs refer to meshes that were already exported from the resource browser and
# therefore do not have a separate model-editor staging record or a standalone model id.
seen = {t['asset'].lower() for t in plan['tasks']}
for name in ('部件引用.json', '嵌套引用.json'):
    parts = here / '编辑器核验' / name
    if not parts.is_file():
        continue
    for r in json.loads(parts.read_text('utf-8-sig'))['parts']:
        k = r['asset'].lower()
        if k in seen or not k.endswith('.mesh') or not r.get('editorId'):
            continue
        plan['tasks'].append(dict(asset=r['asset'],kind='mesh',assetId=r['editorId'],bytes=r['bytes'],
                                  basis='部件引用',models=r['parents']+r.get('brushes', [])))
        seen.add(k)
written = {}
logs = install / 'EditorTool' / 'QSeasunEditor' / '_editorLog' / 'SeasunEditor'
prefix = root.as_posix().lower() + '/'
for log in sorted(logs.glob('*/*.log')):
    if log.is_symlink():
        continue
    with log.open('r', encoding='gb18030', errors='replace') as f:
        for line in f:
            if 'WriteFile: ' not in line:
                continue
            for p in re.findall(r'WriteFile: (.*?\.mesh)(?=20\d\d-\d\d-\d\d |$)', line.strip(), flags=re.I):
                p = p.replace('\\', '/').lower()
                if p.startswith(prefix) and not re.search(r'_lod[0-9]+\.mesh$', p):
                    written[p] = log.relative_to(logs).as_posix()
verified = {}
errors = []
for t in plan['tasks']:
    k = t['asset'].lower()
    if t['kind'] != 'mesh' or not k.startswith('data/source/') or '..' in k or '\\' in k or ':' in k:
        continue
    file = root / t['asset'][len('data/source/home/'):] if k.startswith('data/source/home/') else archive / t['asset']
    if not file.is_file():
        file = archive / t['asset']
    if not file.is_file():
        continue
    try:
        if file.is_symlink() or not any(r.resolve() in file.resolve().parents for r in [root, archive]):
            raise ValueError('unexpected path')
        stat = file.stat()
        part = t.get('basis', '').startswith('部件')
        if (t['bytes'] and stat.st_size != t['bytes'] and not part) or stat.st_size > 64 * 1024 * 1024:
            raise ValueError('indexed size mismatch')
        check = mesh_service.validate_file(str(file))
        if not check['valid']:
            raise ValueError(check['errors'])
        header = check['details']['header']
        if not (0 < header['vertex_count'] <= 200000 and 0 < header['face_count'] <= 400000):
            raise ValueError('count outside limits')
        box = mesh_service.get_local_bbox(str(file))
        extent = box['bbox']
        if not all(math.isfinite(v) for v in extent['min'] + extent['max']):
            raise ValueError('non-finite bbox')
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        if stat.st_mtime_ns != file.stat().st_mtime_ns:
            raise ValueError('changed during check')
        verified[k] = dict(sha256=digest, bytes=stat.st_size, assetId=t['assetId'], editorId=t.get('editorId', t['assetId'] if t['assetId'] < 900000000 else None), ids=t['models'],
                           positionSource=box['source'], vertexCount=header['vertex_count'], triangles=header['face_count'],
                           minM=[v/100 for v in extent['min']], maxM=[v/100 for v in extent['max']],
                           log=('模型编辑器导出/归档记录.json' if archive in file.parents else written.get(file.as_posix().lower())), warnings=check['warnings'])
    except Exception as exc:
        errors.append([k, str(exc)])
control = next(v for v in verified.values() if 19213 in v['ids'])
if (control['sha256'] != '07788b4a773c82c236bb3868ac3cd3e38dd6b581af0a3ec9d6f2b41fe9126367'
        or (control['vertexCount'], control['triangles']) != (248, 192)
        or any(abs(a-b) > 0.001 for a, b in zip(control['minM'] + control['maxM'], [-4, 0, -.05, 4, 5, .05]))):
    raise RuntimeError('19213: calibration failed')
tmp = target.with_suffix('.%d.tmp' % os.getpid())
tmp.write_text(json.dumps(dict(source='QSceneEditor/CLI/services/mesh_service.py', byPath=verified, errors=errors),
                          allow_nan=False, ensure_ascii=False), 'utf-8')
os.replace(str(tmp), str(target))
print('checked', len(verified), 'logged', sum(bool(v['log']) for v in verified.values()), 'issues', len(errors), errors[:4])
