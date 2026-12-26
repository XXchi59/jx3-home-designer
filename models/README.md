# 三维灰模

本目录用于离线预览。模型号是家具图鉴与预览网格之间的关联键。一些型号共用网格，一个预制体也可能包含多个原始部件。

## 按编号定位

以「九幽·石坊」为例，在 [index.json](index.json) 查找 `17126`。条目包含图鉴号、名称、资源路径、外框尺寸 `size`、局部中心 `center`、三角形数量和网格引用。坐标单位为米，Y 轴向上。

- [manifest.json](manifest.json) 记录数据统计、投影分组和去重后的 682 个网格包。
- `mesh.pack` 指向 `packs/<包号>.js`，`mesh.slot` 是从零开始的数组位置。预览包由工坊按需加载。请用 [读取脚本](../scripts/data.cjs) 中的 `readPack` 读取本地数据，无需执行包内脚本。
- `views/` 按模型号的千位分组。例如 [17000.json](views/17000.json) 包含 17126 的 XY、ZY、XZ 投影。薄片在个别方向可能没有可用轮廓。
- [basement.json](basement.json) 单独保存地下室组件的顶点、索引、开口和挂面。
- [原始模型档案](../datasets/家园设计器/家具自动采集/模型导入/编辑器核验/模型编辑器导出/) 包含编辑器导出的网格、预制体、组合件和植被等。原始资源与模型号的关系见归档记录。

## 读取网格

在仓库根目录用 Node.js 运行以下代码。无需额外安装依赖。

```js
const { gunzipSync } = require('node:zlib')
const { readPack } = require('./scripts/data.cjs')
const model = require('./models/index.json')['17126']
const encoded = readPack(model.mesh.pack)[model.mesh.slot]
const raw = gunzipSync(Buffer.from(encoded, 'base64'))
const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
import('./src/mesh-decode.mjs').then(({ unpack, normalized }) => {
  const { pos, idx } = unpack(buffer, model.triangles)
  const xyz = normalized(pos)
  for (let i = 0; i < xyz.length; i++) {
    xyz[i] = xyz[i] * model.size[i % 3] + model.center[i % 3]
  }
  console.log(model.name, xyz.length / 3, '个顶点', idx.length / 3, '个三角形')
})
```

网格采用静态姿势，未还原透明贴图、动态植被、特效或碰撞体。带有待核标记的 11 款仅供图鉴查看。预排会保留其点位。
