// Compare world-space blueprint rows, leaving the input rows and their order intact.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JXDiff = api;
})(globalThis, function () {
  'use strict';

  const labels = Object.freeze({
    added: '新增', removed: '缺失', moved: '位置变化', rotated: '朝向变化',
    scaled: '缩放变化', attachment: '挂接变化', connections: '结构连接变化', renumbered: '实例重编号'
  });
  const defaults = Object.freeze({ position: 0.01, angle: 0.1, scale: 0.001, matchRadius: 1 });
  const EPS = 1e-10;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const scaleDelta = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

  // Arc length of the shorter chord of unit quaternions. Stable near zero and for q == -q.
  function angle(a, b) {
    const sign = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3] < 0 ? -1 : 1;
    const chord = Math.hypot(a[0]-sign*b[0], a[1]-sign*b[1], a[2]-sign*b[2], a[3]-sign*b[3]);
    return 4 * Math.asin(Math.min(Math.SQRT1_2, chord / 2)) * 180 / Math.PI;
  }

  function index(rows) {
    const byId = new Map();
    for (const row of rows) {
      const {id, kind, model, pos, quat, scale} = row;
      if (!Number.isSafeInteger(id) || byId.has(id)) throw Error('实例号无效或重复：' + id);
      for (const [v, n] of [[pos, 3], [quat, 4], [scale, 3]]) {
        if (v?.length !== n || !v.every(Number.isFinite)) throw Error('变换数据无效，实例号 ' + id);
      }
      const norm = Math.hypot(...quat);
      if (!norm || !Number.isFinite(norm)) throw Error('旋转四元数无效，实例号 ' + id);
      const q = Array.from(quat, v => v / norm);
      byId.set(id, { row, id, type: kind + ':' + model, pos, q, scale, pair: null, parent: null });
    }
    for (const node of byId.values()) node.parent = byId.get(node.row.parentId) || null;
    return byId;
  }

  function sameAttachment(a, b) {
    const expected = a.parent?.pair?.id ?? a.row.parentId ?? null;
    return expected === (b.row.parentId ?? null) && (a.row.socket ?? '') === (b.row.socket ?? '');
  }

  // Estimate where a child should be after a rigid transform of the parent. This
  // only guides matching; report the actual world-space deltas in the result.
  function rotate([a,b,c], [x,y,z,w]) {
    const u = y*c-z*b, v = z*a-x*c, t = x*b-y*a;
    return [a+2*(w*u+y*t-z*v), b+2*(w*v+z*u-x*t), c+2*(w*t+x*v-y*u)];
  }
  function projected(a) {
    const p = a.parent, target = p.pair;
    const [x, y, z, w] = p.q;
    const offset = rotate(a.pos.map((v, i) => v - p.pos[i]), [-x,-y,-z,w]);
    return rotate(offset, target.q).map((v, i) => v + target.pos[i]);
  }

  function link(a, b, method) {
    a.pair = b;
    b.pair = a;
    a.method = a.id === b.id ? 'id' : method;
  }

  // Min-cost one-to-one assignment for a small set of competing matches.
  // Extra columns allow a source to remain unmatched. A gap costs more than
  // the sum of all allowed pair costs, so a close pair cannot orphan a neighbour.
  function assign(left, right, method) {
    const n = left.length, m = right.length + n;
    const slot = new Map(right.map((r, i) => [r, i + 1]));
    const cost = left.map(a => {
      const row = new Float64Array(m+1).fill(1e7);
      row.fill(1e4, right.length + 1);
      for (const {b, score} of a.edges) row[slot.get(b)] = score;
      return row;
    });
    const u = new Float64Array(n+1), v = new Float64Array(m+1);
    const p = new Int32Array(m+1), prev = new Int32Array(m+1);
    for (let i = 1; i <= n; i++) {
      const best = new Float64Array(m+1).fill(Infinity), used = new Uint8Array(m+1);
      p[0] = i;
      let j = 0;
      do {
        used[j] = 1;
        const k = p[j];
        let delta = Infinity, next = 0;
        for (let s = 1; s <= m; s++) if (!used[s]) {
          const reduced = cost[k-1][s] - u[k] - v[s];
          if (reduced < best[s]) { best[s] = reduced; prev[s] = j; }
          if (best[s] < delta) { delta = best[s]; next = s; }
        }
        for (let s = 0; s <= m; s++) {
          if (used[s]) { u[p[s]] += delta; v[s] -= delta; }
          else best[s] -= delta;
        }
        j = next;
      } while (p[j]);
      while (j) { const s = prev[j]; p[j] = p[s]; j = s; }
    }
    for (let j = 1; j <= right.length; j++) if (p[j]) link(left[p[j]-1], right[j-1], method);
  }

  // Build connected components in a local bipartite graph. Isolated matches
  // are constant-time; avoid an estate-sized matrix on long grids of floors.
  function resolve(nodes, method) {
    const seen = new Set();
    for (const seed of nodes) {
      if (seen.has(seed) || !seed.edges.length) continue;
      const left = [seed], right = [];
      seen.add(seed);
      for (const a of left) for (const {b} of a.edges) {
        if (seen.has(b)) continue;
        seen.add(b);
        right.push(b);
        for (const next of b.sources) if (!seen.has(next)) { seen.add(next); left.push(next); }
      }
      if (left.length === 1 && right.length === 1) link(seed, right[0], method);
      else if (Math.max(left.length, right.length) <= 64) assign(left, right, method);
      else {
        const edges = left.flatMap(a => a.edges);
        edges.sort((a,b) => a.score - b.score || a.a.id - b.a.id || a.b.id - b.b.id);
        for (const {a,b} of edges) if (!a.pair && !b.pair) link(a, b, method);
      }
    }
  }

  function nearby(before, after, radius, method) {
    const attached = method === 'attachment';
    const cell = radius + EPS;
    const grid = new Map();
    const prefix = (node, parent) => node.type + '/' + (attached ? parent.id + '/' + (node.row.socket ?? '') : '') + '/';
    for (const b of after) {
      if (b.pair || (attached && !b.parent?.pair)) continue;
      b.sources = [];
      const key = prefix(b, b.parent) + b.pos.map(v => Math.floor(v/cell)).join(',');
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(b);
    }
    if (!grid.size) return;
    const left = [];
    for (const a of before) {
      if (a.pair || (attached && !a.parent?.pair)) continue;
      const pos = attached ? projected(a) : a.pos;
      const [x,y,z] = pos.map(v => Math.floor(v/cell));
      const pre = prefix(a, a.parent?.pair);
      const candidates = [];
      for (let i=-1; i<=1; i++) for (let j=-1; j<=1; j++) for (let k=-1; k<=1; k++) {
        const bucket = grid.get(pre + (x+i) + ',' + (y+j) + ',' + (z+k));
        if (!bucket) continue;
        for (const b of bucket) {
          const d = distance(pos, b.pos);
          if (d > cell) continue;
          const score = d/cell + 0.25 * angle(a.q,b.q)/180 + 0.25 * Math.min(1,scaleDelta(a.scale,b.scale))
            + (sameAttachment(a,b) ? 0 : 0.25) + (a.row.connections === b.row.connections ? 0 : 0.05)
            + (a.id === b.id ? 0 : 0.02);
          candidates.push({a,b,score});
        }
      }
      if (!candidates.length) continue;
      if (candidates.length > 64) {
        candidates.sort((x,y) => x.score - y.score || x.b.id - y.b.id);
        candidates.length = 64;
      }
      a.edges = candidates;
      left.push(a);
      for (const {b} of candidates) b.sources.push(a);
    }
    resolve(left, method);
  }

  function compare(rowsA, rowsB, options = {}) {
    const t = { ...defaults, ...options };
    for (const key of Object.keys(defaults)) {
      if (!Number.isFinite(t[key]) || t[key] < 0) throw Error('对比容差必须为非负数：' + key);
    }
    const A = index(rowsA), B = index(rowsB);
    const before = Array.from(A.values()), after = Array.from(B.values());
    // Some exports only apply a constant shift to every ID. Verify the entire
    // correspondence, including parent links and transforms, before taking
    // this path. It is deterministic even for coincident lights and parts.
    const delta = before.length && after.length ? after[0].id - before[0].id : 0;
    const aligned = before.length === after.length && before.every(a => {
      const b = B.get(a.id + delta);
      const parent = a.row.parentId == null ? null : a.row.parentId + delta;
      return b?.type === a.type && parent === (b.row.parentId ?? null)
        && a.row.socket === b.row.socket && a.row.connections === b.row.connections
        && distance(a.pos,b.pos) <= EPS && angle(a.q,b.q) <= EPS && scaleDelta(a.scale,b.scale) <= EPS;
    });
    if (aligned) for (const a of before) link(a, B.get(a.id + delta), 'spatial');
    else match(before, after, B, t);
    return report(before, after, t);
  }

  function match(before, after, B, t) {
    // The client may recycle instance numbers. First lock identical poses,
    // including changed numbers, before considering long-range matches by ID.
    const poseKey = n => {
      const sign = n.q.find(x => x !== 0) < 0 ? -1 : 1;
      return [n.type, ...n.pos, ...n.q.map(v => sign*v), ...n.scale, n.row.connections, n.row.socket].join('|');
    };
    for (const a of before) {
      const b = B.get(a.id);
      if (b?.type === a.type && distance(a.pos,b.pos) <= EPS && angle(a.q,b.q) <= EPS
        && scaleDelta(a.scale,b.scale) <= EPS && sameAttachment(a,b) && a.row.connections === b.row.connections) {
        link(a,b,'id');
      }
    }
    const buckets = new Map();
    for (const b of after) if (!b.pair) {
      const key = poseKey(b);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(b);
    }
    for (const a of before) if (!a.pair) {
      const list = buckets.get(poseKey(a));
      if (list?.length) {
        const j = a.parent?.pair ? list.findIndex(b => b.parent === a.parent.pair) : -1;
        if (j >= 0) [list[j],list[list.length-1]] = [list[list.length-1],list[j]];
        link(a, list.pop(), 'spatial');
      }
    }
    nearby(before, after, t.position, 'spatial');
    let stable = 0, conflicts = 0;
    for (const a of before) {
      const b = B.get(a.id);
      if (!b) continue;
      if (a.pair === b) stable++;
      else if (a.pair || b.pair || b.type !== a.type) conflicts++;
    }
    const idsReliable = conflicts === 0 || stable > 2 * conflicts;
    if (idsReliable) for (const a of before) {
      const b = B.get(a.id);
      if (!a.pair && b?.type === a.type && !b.pair) link(a, b, 'id');
    }
    const radius = Math.max(t.matchRadius, t.position);
    nearby(before, after, radius, 'spatial');
    // Matching a parent can reveal children even when a whole group moved
    // beyond the normal search radius.
    while (true) {
      const eligible = before.filter(a => !a.pair && a.parent?.pair);
      if (!eligible.length) break;
      nearby(eligible, after, radius, 'attachment');
      if (!eligible.some(a => a.pair)) break;
    }
  }

  function report(before, after, t) {
    const stats = { same: 0, changed: 0, added: 0, removed: 0, renumbered: 0, renumberedOnly: 0,
      moved: 0, rotated: 0, scaled: 0, attachment: 0, connections: 0 };
    const changes = [];
    function unmatched(flag, before, after) {
      stats[flag]++;
      changes.push({ before, after, flags:[flag], distance:null, angle:null, scaleDelta:null, method:null });
    }
    for (const a of before) {
      const b = a.pair;
      if (!b) { unmatched('removed',a.row,null); continue; }
      const d = distance(a.pos,b.pos), r = angle(a.q,b.q), s = scaleDelta(a.scale,b.scale);
      const flags = [];
      if (d > t.position + EPS) flags.push('moved');
      if (r > t.angle + EPS) flags.push('rotated');
      if (s > t.scale + EPS) flags.push('scaled');
      if (!sameAttachment(a,b)) flags.push('attachment');
      if ((a.row.connections ?? null) !== (b.row.connections ?? null)) flags.push('connections');
      if (flags.length) stats.changed++;
      else if (a.id !== b.id) stats.renumberedOnly++;
      else { stats.same++; continue; }
      if (a.id !== b.id) flags.push('renumbered');
      for (const flag of flags) stats[flag]++;
      changes.push({ before:a.row, after:b.row, flags, distance:d, angle:r, scaleDelta:s, method:a.method });
    }
    for (const b of after) if (!b.pair) unmatched('added',null,b.row);
    return { changes, stats };
  }
  return Object.freeze({ compare, labels, defaults });
});
