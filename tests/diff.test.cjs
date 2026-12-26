'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { compare, defaults, labels } = require('../lib/diff.js');

function row(id, x = 0, other = {}) {
  return { key: String(id), id, kind:'furniture', model:17145, name:'喜相逢', pos:[x,0,0],
    quat:[0,0,0,1], scale:[1,1,1], parentId:null, socket:'', connections:null, area:'半堂残喜',
    role:'正堂喜饰', ...other };
}
function yaw(deg) {
  const h = deg * Math.PI / 360;
  return [0,Math.sin(h),0,Math.cos(h)];
}

test('可直接在浏览器使用，空列表与输入不变性', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../lib/diff.js'), 'utf8'), context);
  assert.equal(context.JXDiff.labels.moved, labels.moved);
  const a = [Object.freeze(row(1)), Object.freeze(row(2,1))];
  Object.freeze(a);
  assert.equal(context.JXDiff.compare(a, [...a].reverse()).stats.same, 2);
  assert.equal(context.JXDiff.compare([], []).changes.length, 0);
  assert.equal(context.JXDiff.compare(a, []).stats.removed, 2);
  assert.equal(context.JXDiff.compare([], a).stats.added, 2);
});

test('位置为米、旋转为最短夹角、缩放取三轴最大差值；容差边界和反号四元数', () => {
  const a = row(1,0,{quat:yaw(72)});
  const b = row(1,0,{quat:yaw(72).map(v => -2*v)});
  assert.equal(compare([a],[b],{angle:0}).stats.same, 1);
  const c = row(1,0.01,{quat:yaw(72.1),scale:[1,1,1.001]});
  assert.equal(compare([a],[c]).stats.same, 1);
  const {changes:[change],stats} = compare([a],[c],{position:0,angle:0,scale:0});
  assert.deepEqual(change.flags, ['moved','rotated','scaled']);
  assert.equal(change.distance,0.01);
  assert.ok(Math.abs(change.angle - 0.1) < 1e-9);
  assert.ok(Math.abs(change.scaleDelta - 0.001) < 1e-9);
  assert.equal(stats.changed,1);
  assert.equal(stats.moved,1);
  assert.equal(change.before,a);
  assert.equal(change.after,c);
  assert.ok(Math.abs(compare([row(1)],[row(1,0,{quat:yaw(270)})]).changes[0].angle - 90) < 1e-9);
});

test('同实例远移、挂点变化、结构连接变化', () => {
  const a = [row(1),row(2,0,{kind:'structure',model:84,connections:12}),row(3,0,{parentId:1,socket:'1.2'})];
  const b = [row(1,32), {...a[1],connections:32}, {...a[2],socket:'1.3'}];
  const result = compare(a,b);
  assert.deepEqual(result.changes.map(c => c.flags), [['moved'],['connections'],['attachment']]);
  assert.equal(result.stats.changed,3);
  assert.equal(result.stats.attachment,1);
  assert.equal(result.stats.connections,1);
});

test('回导重排并重用实例号，以同种模型和空间对应；不同模型不强配', () => {
  const a = [row(1,0), row(2,4), row(3,8), row(4,12)];
  const b = [row(2,0.001), row(3,4.003), row(4,8.09), row(1,12,{model:888})].reverse();
  const {stats,changes} = compare(a,b);
  assert.equal(stats.changed,1);
  assert.equal(stats.renumberedOnly,2);
  assert.equal(stats.renumbered,3);
  assert.equal(stats.added,1);
  assert.equal(stats.removed,1);
  assert.deepEqual(changes.map(c => [c.before?.id,c.after?.id]), [[1,2],[2,3],[3,4],[4,undefined],[undefined,1]]);
  assert.deepEqual(changes[2].flags, ['moved','renumbered']);
  assert.equal(changes[3].method,null);
});

test('大幅重编号后匹配父节点，子件不会被标为挂接变化；真正换父依然单列', () => {
  const a = [row(1),row(2,2),row(3,0,{kind:'light',model:null,parentId:1}),row(4,2,{parentId:2})];
  const b = [row(18),row(24,2),row(31,0,{kind:'light',model:null,parentId:18}),row(45,2,{parentId:18})].reverse();
  const {changes,stats} = compare(a,b);
  assert.equal(stats.renumbered,4);
  assert.equal(stats.renumberedOnly,3);
  assert.equal(stats.attachment,1);
  assert.deepEqual(changes[3].flags,['attachment','renumbered']);
});

test('父件远移、旋转后，利用局部相对位置匹配已改号子件，保留世界坐标差异', () => {
  const a = [row(1), row(2,3,{parentId:1,model:123})];
  const b = [row(1,30,{quat:yaw(90)}), row(88,30,{parentId:1,model:123,pos:[30,0,-3],quat:yaw(90)})];
  const {changes,stats} = compare(a,b);
  assert.equal(stats.attachment,0);
  assert.equal(stats.changed,2);
  assert.equal(changes[1].method,'attachment');
  assert.deepEqual(changes[1].flags,['moved','rotated','renumbered']);
});

test('同模型重复，最近点贪心会孤立一件时仍一一匹配', () => {
  const a = [row(1,0),row(2,0.5)];
  const b = [row(3,0.3),row(4,1.4)];
  const {changes,stats} = compare(a,b);
  assert.equal(stats.changed,2);
  assert.equal(stats.added,0);
  assert.equal(stats.removed,0);
  assert.deepEqual(changes.map(c => c.after.id),[3,4]);
});

test('匹配半径独立于位置容差，负坐标跨栅格，模型和类别隔离', () => {
  const a = [row(1,-0.003), row(2,3), row(3,9)];
  const b = [row(4,0.006),row(5,4.2),row(6,9,{kind:'part'})];
  assert.equal(compare(a,b).stats.removed,2);
  const {stats} = compare(a,b,{matchRadius:1.3});
  assert.equal(stats.renumberedOnly,1);
  assert.equal(stats.renumbered,2);
  assert.equal(stats.removed,1);
  assert.equal(stats.added,1);
  assert.equal(stats.moved,1);
});

test('模拟全宅 18,227 个实例统一改号，成组灯光与同坐标装饰完整对应', t => {
  const a = [], b = [];
  for (let i = 1; i <= 18227; i++) {
    const group = Math.floor((i-1)/4);
    const parent = i%4 === 1 ? null : group*4+1;
    const fields = {kind:parent ? 'light' : 'furniture', model:parent ? null : 17145};
    a.push(row(i+21095,group,{...fields,parentId:parent && parent + 21095}));
    b.push(row(i,group,{...fields,parentId:parent}));
  }
  const start = performance.now();
  const {stats,changes} = compare(a,b);
  t.diagnostic('整宅实例重编号耗时 ' + (performance.now() - start).toFixed(1) + ' 毫秒');
  assert.equal(stats.renumberedOnly,18227);
  assert.equal(stats.changed+stats.added+stats.removed,0);
  assert.ok(changes.every(c => c.before.id-c.after.id === 21095));
});

test('无效输入明确报错', () => {
  for (const key of Object.keys(defaults)) assert.throws(() => compare([],[],{[key]:-1}),/容差/);
  assert.throws(() => compare([row(1),row(1)],[]),/实例号/);
  assert.throws(() => compare([row(1,Infinity)],[]),/变换/);
  assert.throws(() => compare([row(1,0,{quat:[0,0,0,0]})],[]),/四元数/);
});
