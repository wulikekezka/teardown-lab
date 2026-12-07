# 拆解台 · Teardown — 技术交接文档（v3.0）

> 更新日期：2026-11-20 ｜ 状态：**多品类 + 实体/点云混合渲染 + GLB 资产管线 + 模块化重构完成**

---

## 0. 项目现状速览

**这是什么**：输入一句自然语言或上传一张产品照片，设备在屏幕上实时拆开成多层三维结构，可 360° 旋转、连续爆炸、逐层/逐件/逐子件聚焦查看。

**当前已落地**：
- **3 大品类 × 6 个变体**：键盘（TKL 87 键 / 60% 61 键）、鼠标（对称型 / 人体工学）、耳机（入耳式 / 头戴式）。
- **实体 + 曲面点云 + 特征线框混合渲染**：装配态为 7 类物理材质实体着色 + 特征棱边线框（键盘含 4096×1344 键帽字符图集）；爆炸态平滑过渡为面积加权 + 棱边加密采样的双通道辉光点云。
- **GLB + Manifest 资产管线**：头戴耳机已通过自研零依赖 `core/glb.js` + `assets/over-hp.manifest.json` 装载（支持 `?noglb` 回退程序化生成）。
- **四级渐进式交互**：总览爆炸 → 选层聚焦（粒子转实体）→ 零件聚焦（含悬停斥力推开 `uHoverPush`）→ 子零件热点标注与聚焦。
- **双入口与视觉代理**：文字关键词匹配 + 图片上传（本地像素分析 + 本地 Node 代理 `server/vision-proxy.mjs` / 云端 Deno 函数 `site/functions/index.ts`）。
- **工程化治理**：`solid.js` 已从 4,302 行拆分为 `core/`、`templates/`、`render/`、`interaction/`、`ui/` 模块；`prototype/` 作为唯一源码目录，通过 `tools/sync-site.mjs` 一键同步至 `site/` 与 `site/web/`。

---

## 1. 核心架构与模块划分

### 1.1 前端模块依赖（`prototype/`）

| 目录/文件 | 职责 |
|---|---|
| `solid.js` | 薄入口（~148 行）：初始化交互、运行 `requestAnimationFrame` 主循环、处理 URL 调试参数 |
| `core/state.js` | 共享常量、零件/子零件注册表（`PARTS`/`PART_BY_ID`/`partState`）、Three.js 场景/相机与全局状态 `S` |
| `core/geom.js` | 三维图元（Box/Frustum/Cap/Cyl/Plate/RoundedBevel）与旋转体/管线/弧形头梁构建工具 |
| `core/glb.js` | 109 行零依赖未压缩 GLB 解析器（解析节点矩阵、三角面、顶点色、法线与材质名） |
| `core/builder.js` | 场景构建与销毁（`buildAll` / `disposeAll`），串联模板、采样、材质、线框与爆炸规划 |
| `templates/catalog.js` | 品类/变体注册表、文本关键词匹配、视觉识别共享 `VISION_PROMPT` 与 `normalizeVisionResult` |
| `templates/specs.js` | 6 个模板的层定义、爆开间距、点云总量、默认机位与默认选中层 |
| `templates/keyboard.js` + `layers.js` | 键盘参数化建模（含卫星轴/螺柱/脚垫/PCB/定位板）与 4096×1344 键帽字符图集 |
| `templates/mouse.js` | 对称/人体工学鼠标曲面外壳、滚轮、微动与主板建模 |
| `templates/headphone.js` | 入耳式参数化建模 + 头戴式 GLB/Manifest 异步加载与装配 |
| `render/glow.js` | 双通道辉光粒子材质（`halo` 柔光叠加 + `core` 亮核写深度 + 粒子微漂浮 + 悬停斥力） |
| `render/solid-mat.js` | 7 类材质实体 Shader（塑料/金属/PCB 阻焊/黑胶/陶瓷/丝印/铜金）+ ≥20° 特征棱边提取 |
| `render/sampler.js` | 表面积加权采样 + 20% 特征棱边加密采样 + 法线朗伯着色 |
| `interaction/camera.js` | 球面轨道机位计算与相机缓动（`tweenCamera`） |
| `interaction/explode.js` | 自动拆解方向规划（镜像侧向层沿 ±X/±Z，中轴层沿 Y）与弹簧过渡动画 |
| `interaction/focus.js` | 层/零件/子零件三级聚焦、子件标注（`submarks`）、鼠标悬停斥力与返回控制 |
| `interaction/pick.js` | 画布拖拽旋转/平移/滚轮缩放、射线拾取、点击分发与爆炸滑块绑定 |
| `ui/labels.js` | 3D 锚点投影到屏幕右侧列、防重叠避让与 SVG 折线引线 |
| `ui/panels.js` | 左侧层列表、右侧零件搜索与折叠分组树、顶部状态栏 |
| `ui/import-wizard.js` + `vision.js` | 文字/照片导入向导、本地像素分析（长宽比/主色）与视觉识别接口适配 |

### 1.2 视觉识别后端（统一规范）

- **本地代理**：`server/vision-proxy.mjs` 直接引用 `prototype/templates/catalog.js` 中的 `VISION_PROMPT` 与 `normalizeVisionResult`。
- **线上云函数**：`site/functions/index.ts` 引用同目录 `catalog.js`（由 `npm run sync:site` 自动从 `prototype/templates/catalog.js` 同步），调用智谱 `glm-4.6v-flash` 等多模型兜底并带 IP 限流。

---

## 2. 如何新增一个品类

1. 在 `prototype/templates/catalog.js` 中注册新 `category`、`variants` 及中英文关键词正则（同步更新 `VISION_PROMPT`）。
2. 在 `prototype/templates/specs.js` 中定义对应的 `*_GROUPS` 与 `TEMPLATES[variant]` 参数（`gap`、`viewDist`、`totalPoints`、`defaultGroup`）。
3. 新增 `prototype/templates/<category>.js`（参数化建模或复用 `core/glb.js` 加载 GLB + Manifest），并在 `core/builder.js` 的 `buildAll()` 中接入分发。
4. 运行 `npm run check` 与 `npm run sync:site` 同步至线上部署目录。

---

## 3. 尚未完成的产品能力（下一阶段建议）

| 能力 | 现状 | 建议方向 |
|---|---|---|
| **LLM 语义解析** | 文字入口目前仅支持 `catalog.js` 固定正则 | 正则未命中时走代理调用轻模型，将“罗技 GPW / AirPods Pro”映射到品类变体或弹出澄清按钮 |
| **观测 / 推断可视化标记** | 仅在分析摘要底部有一行静态文字提示 | 为推断层/零件增加虚线标注与角标，区分照片观测属性与模板推断结构 |
| **零件级编辑与导出** | 当前版本移除了旧版 JSON 导出面板 | 补回结构 JSON 与透明底 PNG 截图导出，支持修改零件名称/备注 |

---

## 4. 关键工程约束与历史踩坑

1. **禁止引入公共 CDN**：所有前端依赖（含 Three.js r160）必须本地化在 `prototype/vendor/`。
2. **唯一源码目录**：所有前端修改只在 `prototype/` 进行，严禁手改 `site/` 或 `site/web/`；发布前统一执行 `npm run sync:site`。
3. **取景三参数耦合**：`gap`、`viewDist` 联动系数与 `camera.fov (24°)` 相互耦合，修改任一项需配合截图对比。
4. **点云光晕归一化**：光晕单点大小与透明度按模板总点数自动归一化（`GLOW_BOOST`），避免高点数下加性混合糊成白墙；`core` 通道必须保持 `depthWrite: true`。
5. **保留调试参数**：`?template=`、`?e=`、`?az=&el=&dist=`、`?solo=`、`?focus=`、`?pts=`、`?noglb` 是视觉回归与单层排查的核心工具。
