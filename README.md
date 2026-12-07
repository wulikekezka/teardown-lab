# Teardown Lab

> 一句话：拍一张照片或说出一句话，把日常数码与机电硬件在浏览器里 3D 拆开，逐层看清内部堆叠与工作原理。

纯浏览器 WebGL（Three.js r160 本地化，无前端构建、零公共 CDN 依赖）驱动的 **3D 硬件科普拆解互动实验室**，内置 **13 款高精度拆解设备（11 款 OpenCASCADE 参数化 CAD 精模 + 2 款键盘）**，并支持通过 **浏览器端原生 OpenCASCADE.js WASM + Manifold-3D WASM 双实时 CAD 内核**，对任意模板外消费电子/小家电（如蓝牙音箱、无线路由器、桌面风扇等）进行实时布尔 CAD 建模与拆解科普。

---

## 核心特性

- **双轨高精度 CAD 建模**：
  - **7 款旗舰外设精模**：机械键盘（TKL 87 键 / 60% 61 键）、鼠标（对称型 / 人体工学 CAD GLB）、耳机（头戴式 / 真无线入耳 / 有线入耳 CAD GLB）。
  - **6 款科普蓝图 CAD 精模**：智能手机、双色流线游戏手柄、快充充电宝、智能手表、T 型高速电吹风、可换镜头微单相机（均由 OpenCASCADE / `build123d` 参数化建模导出）。
  - **陌生设备浏览器实时 CAD**：上传任意未收录电子产品照片或输入一句话，AI 生成结构蓝图与布尔造型指令，浏览器懒加载 **OpenCASCADE.js WASM**（真 NURBS B-Rep 圆角、抽壳、批量布尔打孔与解析曲面法线）实时建模；首次加载提供自动进度提示与一键切换 **Manifold-3D WASM（0.5 MB 轻量极速版）**，异常时自动降级，零白屏。
- **实体 ↔ 曲面点云平滑爆炸 & 四级聚焦**：默认 `0%` 整机态，支持一键展开/拖动滑块无级拆解，点击左侧层级或 3D 实体进入「总览 → 层 → 零件 → 子零件」逐级聚焦，`Esc` 或点空白逐级返回。
- **硬件科普知识库 & 追问微调**：左侧与 3D 标注均直观展示零件数量，点击任意零件展开「作用 / 原理 / 材质 / 科普贴士」四维科普卡；右侧支持自然语言追问改色与结构微调（纯改色自动保留 CAD 精模）。
- **直出单卡确认与拒识**：视觉/语义识别后直接呈现单卡确认，非机电物品（如宠物、食物）礼貌拒识。
- **一键工程导出**：支持透明底高清 **PNG**、带可信度/溯源统计的结构清单 **JSON**、以及按当前拆解状态导出的二进制 **STL** 3D 模型。

---

## 30 秒本地跑起来

```bash
cd teardown-handoff
npm run dev
# 或仅启动静态预览（无需代理）：
python -m http.server 8010 --bind 127.0.0.1 --directory prototype
```

浏览器打开 **http://127.0.0.1:8010/**（自动进入 `solid.html`）：

- **拖动空白**：360° 环绕旋转；**右键拖动**：平移；**滚轮**：缩放
- **底部控制坞**：`▶` 一键展开/合拢、`0%–100%` 拆解滑块、`PNG` / `JSON` / `STL` 导出
- **顶部命令条**：输入自然语言、点「试试看」示例胶囊、点相机按钮传图或直接把产品照片拖进画面
- **右侧结构与科普栏**：点击任意零件查看原理科普卡，科普蓝图设备支持底部「结构追问 / 微调」

> **注意**：请通过 HTTP 服务访问，勿直接双击 HTML 用 `file://` 打开（ES Module 与 WASM 会被浏览器 CORS 拦截）。

---

## 目录结构

```
teardown-handoff/
├── prototype/                  # 唯一前端源码目录（所有修改只在此处进行）
│   ├── solid.html              # 主页面（浅色展厅全屏悬浮 HUD）
│   ├── solid.js                # 入口与主循环
│   ├── core/                   # 场景状态、GLB 解析器、几何基元、装配构建器
│   ├── cad/                    # 可插拔实时 CAD 内核层（kernel / opencascade / manifold）
│   ├── blueprint/              # AI 结构蓝图 Schema 校验、6 款基准蓝图与几何编译
│   ├── data/                   # 零件硬件科普词典（作用/原理/材质/贴士）
│   ├── templates/              # 旗舰外设模板、品类注册表与共享 Prompt
│   ├── render/                 # 7 类材质实体着色器、曲面点云采样与辉光材质
│   ├── interaction/            # 轨道相机、自动爆炸排布、射线拾取与四级聚焦
│   ├── ui/                     # 面板科普卡、3D 标注、单卡确认向导、PNG/JSON/STL 导出与引导
│   ├── assets/                 # 11 组 OpenCASCADE CAD GLB + Manifest 资产
│   └── vendor/                 # 本地化 Three.js r160、Manifold-3D WASM、OpenCASCADE.js WASM
├── server/vision-proxy.mjs     # 本地识别/蓝图代理（读取 .env，支持 VISION_MOCK=1）
├── site/                       # Qoder Sites 部署目录（含 site/functions/index.ts Deno 云函数）
├── tools/                      # dev-server.mjs 与 sync-site.mjs（一键同步 prototype -> site）
└── tests/scripts/              # 自动化端到端测试脚本（importtest.mjs 等）
```

---

## 视觉识别与线上部署

- **本地联调**：复制 `.env.example` 为 `.env` 并配置 `VISION_API_KEY`，运行 `npm run dev`（或 `npm run proxy:mock` 离线演示）。
- **同步与部署 Qoder Sites**：
  ```bash
  npm run check        # 校验全部 JS/MJS 语法
  npm run sync:site    # 同步 prototype/ -> site/、site/web/ 与 site/functions/catalog.js
  ```
  云函数 `site/functions/index.ts` 已对接智谱视觉与文本多模型兜底，在 Qoder Sites 环境变量中配置 `API_KEY` 即可生效。

---

## 调试 URL 参数

- `?template=smartphone`：直达任意内置精模（`tkl`/`60`/`sym`/`ergo`/`over`/`tws`/`in`）或科普蓝图（`smartphone`/`gamepad`/`powerbank`/`smartwatch`/`hairdryer`/`camera`）
- `?cad=opencascade|manifold|procedural`：手动指定实时 CAD 内核
- `?noglb=1`：强制绕过预制 GLB，用浏览器实时 CAD 内核编译当前科普蓝图
- `?e=0.85` / `?az=-30&el=20&dist=460` / `?focus=pcb` / `?perf=1`：爆炸进度、固定机位、直入聚焦与 FPS 监控
