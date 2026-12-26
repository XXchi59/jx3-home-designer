/* 剑网3 v7 蓝图。局部树起点 5，整宅仅识别已验证的 222 字节头布局。
 * 坐标和 bounds 使用原文件的厘米单位，dimensions 为米。节点偏移相对正文起点。
 * 浏览器直接加载，Node 侧也可 require，无需网络和附加依赖。 */
(function (scope) {
  'use strict'

  const MAX_BYTES = 32_000_000
  const MAX_NODES = 350_000
  const MAX_DEPTH = 256
  const GLOBAL_HEADER = 222
  const LOCAL_HEADER = 5
  const TAIL = 16
  const furniture = type => type === 0 || type === 3 || type === 8
  const socket = type => type === 5 || type === 6 || type === 7
  const structure = type => type === 1 || type === 9
  const viewOf = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  function ensure(ok, message, offset) {
    if (!ok) throw new Error(message + (offset == null ? '' : '（字节偏移 ' + offset + '）'))
  }

  function bytesOf(input) {
    if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
    if (Object.prototype.toString.call(input) === '[object ArrayBuffer]') return new Uint8Array(input)
    throw new TypeError('请提供蓝图文件的二进制内容。')
  }

  // RFC 1321 的 64 步 MD5，仅用于复现原文件格式的尾校验。
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
  const sine = Int32Array.from({length: 64}, (_, i) => Math.abs(Math.sin(i + 1)) * 0x100000000)
  function checksum(input) {
    const bytes = bytesOf(input)
    const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64)
    padded.set(bytes)
    padded[bytes.length] = 0x80
    const view = viewOf(padded)
    view.setUint32(padded.length - 8, bytes.length * 8, true)
    view.setUint32(padded.length - 4, Math.floor(bytes.length / 0x20000000), true)
    const state = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476])
    for (let offset = 0; offset < padded.length; offset += 64) {
      let a = state[0], b = state[1], c = state[2], d = state[3]
      for (let i = 0; i < 64; i++) {
        let f, j
        if (i < 16) { f = (b & c) | (~b & d); j = i }
        else if (i < 32) { f = (d & b) | (~d & c); j = (5 * i + 1) & 15 }
        else if (i < 48) { f = b ^ c ^ d; j = (3 * i + 5) & 15 }
        else { f = c ^ (b | ~d); j = (7 * i) & 15 }
        const shift = shifts[(i >>> 4) * 4 + (i & 3)]
        const sum = (a + f + sine[i] + view.getInt32(offset + j * 4, true)) | 0
        const next = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0
        a = d; d = c; c = b; b = next
      }
      state[0] += a; state[1] += b; state[2] += c; state[3] += d
    }
    const digest = new Uint8Array(TAIL)
    const out = viewOf(digest)
    for (let i = 0; i < 4; i++) out.setInt32(i * 4, state[i], true)
    return digest.map((_, i) => digest[(i + 1) & 15] ^ 0x33)
  }

  function checkEstate(dimensions, bounds) {
    ensure(dimensions?.length === 2 && dimensions.every(v => v > 0 && Number.isFinite(Math.fround(v * 50))),
      '整宅地块尺寸无效。')
    ensure(bounds?.length === 6 && bounds.every(v => Number.isFinite(Math.fround(v))) &&
      bounds.slice(0, 3).every((min, i) => min <= bounds[i + 3]), '整宅范围无效。')
  }

  function checkTransform(values, scales, at) {
    ensure(values.length === (scales ? scales + 7 : 0), '变换字段长度异常', at)
    if (!scales) return
    for (let i = 0; i < values.length; i++) {
      const v = Math.fround(values[i])
      ensure(Number.isFinite(v), '坐标、缩放或旋转值无效', at + 4 * i)
      if (i < scales) ensure(v > 0, '缩放必须大于零', at + 4 * i)
    }
    ensure(values.slice(scales, scales + 4).some(v => Math.fround(v) !== 0),
      '旋转四元数不能全为零', at + 4 * scales)
  }

  function parse(input, xyzModels = new Set()) {
    const bytes = bytesOf(input)
    ensure(bytes.length >= LOCAL_HEADER + 5 + TAIL, '蓝图太短或文件不完整。')
    ensure(bytes.length <= MAX_BYTES, '该文件超过当前支持的 32 MB 上限。')
    const payload = bytes.subarray(0, -TAIL)
    const view = viewOf(payload)
    const u16 = offset => view.getUint16(offset, true)
    const u32 = offset => view.getUint32(offset, true)
    const float = offset => view.getFloat32(offset, true)
    const version = u32(1)
    ensure(payload[0] === 0 || payload[0] === 1, '无法识别蓝图类型，请选择游戏导出的整宅或局部蓝图。')
    ensure(version === 7, '蓝图版本为 ' + version + '，当前仅支持 v7。')
    ensure(checksum(payload).every((v, i) => bytes[payload.length + i] === v),
      '文件尾校验不通过，请确认蓝图完整或重新从游戏导出。')
    const global = payload[0] === 1
    let dimensions = null, bounds = null, nextId = null
    let cursor = global ? GLOBAL_HEADER : LOCAL_HEADER
    if (global) {
      ensure(payload.length >= GLOBAL_HEADER + 5, '整宅文件头不完整。')
      ensure(payload[41] === 0 && u32(42) === 0 && payload[cursor] === 5 && u16(cursor + 1) === 0,
        '尚不支持该整宅头布局，当前仅支持已验证的 v7 标准整宅头。')
      dimensions = [float(5) / 50, float(9) / 50]
      bounds = Array.from({length: 6}, (_, i) => float(13 + 4 * i))
      nextId = u32(37)
      checkEstate(dimensions, bounds)
    }
    const ids = new Set()
    let nodeCount = 0, maxDepth = 0, maxId = -1
    function requireBytes(size) {
      ensure(cursor + size <= payload.length, '节点数据不足，请核对文件和三轴缩放模型清单', cursor)
    }
    function readNode(depth) {
      ensure(depth <= MAX_DEPTH && ++nodeCount <= MAX_NODES, '蓝图层级或节点数量超过当前支持范围', cursor)
      maxDepth = Math.max(maxDepth, depth)
      requireBytes(5)
      const start = cursor
      const type = payload[start]
      let headerLength, idOffset, id, representation, flags, p1, p2, index, construction
      let childCount = 0, scaleCount = 0
      if (furniture(type) || type === 2) {
        // G01、G04 的江南西厢都含 5 个内建分组。它们具有独立实例号，
        // 但 0xffffffff 是占位模型号。额外 5 字节随头保留，子数位于 +20。
        headerLength = type === 2 ? 22 : 17
        requireBytes(headerLength)
        flags = u32(start + 1)
        idOffset = start + 5
        representation = u32(start + 9)
        p1 = payload[start + 13]
        p2 = payload[start + 14]
        if (type === 2) ensure(representation === 0xffffffff && p1 === 1, '不支持此内建分组布局', start)
        childCount = u16(start + headerLength - 2)
        scaleCount = type !== 2 && xyzModels.has(representation) ? 3 : 1
      } else if (socket(type)) {
        headerLength = 5
        index = u16(start + 1)
        childCount = u16(start + 3)
        scaleCount = childCount ? 1 : 0
      } else if (structure(type)) {
        headerLength = type === 1 ? 11 : 12
        requireBytes(headerLength)
        idOffset = start + 1
        construction = {representation: u16(start + 5), connections: u16(start + 7)}
        childCount = u16(start + headerLength - 2)
        scaleCount = 1
      } else if (type === 4) {
        headerLength = u32(start + 1)
        ensure(headerLength >= 11, '灯光节点长度异常', start)
        requireBytes(headerLength)
        idOffset = start + 7
      } else {
        throw new Error('尚不支持节点类型 ' + type + '（字节偏移 ' + start + '），请核对蓝图版本和三轴缩放模型清单。')
      }
      if (idOffset !== undefined) {
        id = u32(idOffset)
        ensure(!ids.has(id), '文件中有重复实例号 ' + id, idOffset)
        ids.add(id)
        maxId = Math.max(maxId, id)
      }
      const transformOffset = start + headerLength
      const transformLength = scaleCount ? scaleCount + 7 : 0
      requireBytes(headerLength + transformLength * 4 + childCount * 5)
      const transform = []
      for (let i = 0; i < transformLength; i++) transform.push(float(transformOffset + 4 * i))
      checkTransform(transform, scaleCount, transformOffset)
      cursor = transformOffset + transformLength * 4
      const children = []
      for (let i = 0; i < childCount; i++) children.push(readNode(depth + 1))
      return {type, id, idOffset, representation, flags, p1, p2, index, construction,
        start, end: cursor, headerLength, transformOffset, transform, scaleCount, children}
    }
    const root = readNode(0)
    ensure(cursor === payload.length, '根节点后仍有未识别数据，请核对节点数和三轴缩放模型清单', cursor)
    if (global) ensure(nextId > maxId, '整宅下一实例号必须大于已用最大实例号。')
    return {version, global, dimensions, bounds, nextId, nodeCount, maxId, maxDepth, ids, root, payload}
  }

  // 相对偏移始终指回导入的原文。写出时重新遍历节点树、重算子节点数和文件尾，
  // 对灯光参数、场景环境及其它尚未解释的字节只做原样保留，不推测含义。
  function serialize(parsed) {
    const {global, payload, root, dimensions, bounds, nextId} = parsed
    const prefixLength = global ? GLOBAL_HEADER : LOCAL_HEADER
    ensure(parsed.version === 7 && payload[0] === Number(global) && root.start === prefixLength,
      '只支持重新写出由本工具读取的 v7 蓝图。')
    if (global) checkEstate(dimensions, bounds)
    const nodes = [], ids = new Set()
    let size = prefixLength
    function collect(n, depth) {
      ensure(depth <= MAX_DEPTH && nodes.length < MAX_NODES, '导出树层级或节点数量超过可用范围。')
      ensure(payload[n.start] === n.type && n.start + n.headerLength === n.transformOffset &&
        n.transformOffset <= payload.length, '无法定位节点源数据', n.start)
      ensure(n.children.length <= 65535 && (n.type !== 4 || !n.children.length),
        '该节点不能容纳这些子节点', n.start)
      if (socket(n.type)) {
        ensure(n.scaleCount === (n.children.length ? 1 : 0), '挂点数量和变换字段不匹配', n.start)
      } else {
        ensure(Number.isInteger(n.id) && n.id >= 0 && n.id <= 0xffffffff && !ids.has(n.id),
          '实例号无效或重复', n.start)
        ids.add(n.id)
        if (global) ensure(nextId > n.id, '整宅下一实例号必须大于已用最大实例号。')
      }
      checkTransform(n.transform, n.scaleCount, n.transformOffset)
      size += n.headerLength + n.transform.length * 4
      ensure(size + TAIL <= MAX_BYTES, '导出文件超过 32 MB 上限。')
      nodes.push(n)
      for (const child of n.children) collect(child, depth + 1)
    }
    collect(root, 0)
    const out = new Uint8Array(size + TAIL)
    const view = viewOf(out)
    out.set(payload.subarray(0, prefixLength))
    if (global) {
      ensure(Number.isInteger(nextId) && nextId >= 0 && nextId <= 0xffffffff, '下一实例号无效。')
      dimensions.forEach((v, i) => view.setFloat32(5 + 4 * i, v * 50, true))
      bounds.forEach((v, i) => view.setFloat32(13 + 4 * i, v, true))
      view.setUint32(37, nextId, true)
    }
    let cursor = prefixLength
    for (const n of nodes) {
      out.set(payload.subarray(n.start, n.transformOffset), cursor)
      if (n.idOffset !== undefined) view.setUint32(cursor + n.idOffset - n.start, n.id, true)
      if (n.type !== 4) view.setUint16(cursor + n.headerLength - 2, n.children.length, true)
      if (structure(n.type)) view.setUint16(cursor + 7, n.construction.connections, true)
      cursor += n.headerLength
      for (const v of n.transform) {
        view.setFloat32(cursor, v, true)
        cursor += 4
      }
    }
    out.set(checksum(out.subarray(0, size)), size)
    return out
  }

  // 仅用于小景试摆。保留原整宅头、布局范围和下一实例号，不重算真实几何外框。
  // 保留选中家具的完整子树，不单独抽出挂件，也不拆分依赖邻接关系的地下室和水池。
  function subset(parsed, topLevelIds) {
    ensure(parsed.global, '仅整宅蓝图支持按顶层家具提取试摆。')
    const wanted = new Set(topLevelIds)
    ensure(wanted.size, '请至少选择一个顶层家具。')
    const children = parsed.root.children.filter(n => wanted.has(n.id))
    ensure(children.length === wanted.size, '选择中含有未知实例号或非顶层挂件，请改选其顶层家具。')
    ensure(children.every(n => furniture(n.type) && n.p1 === 0),
      '试摆只能提取完整顶层家具，无法拆分地下室或水池。')
    return serialize({...parsed, root: {...parsed.root, children}})
  }

  const api = Object.freeze({parse, serialize, subset, checksum, MAX_BYTES, MAX_DEPTH, MAX_NODES})
  if (typeof module === 'object' && module.exports) module.exports = api
  else scope.JXCodec = api
})(globalThis)
