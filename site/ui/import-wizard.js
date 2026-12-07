/* 文字/图片导入向导、L1 精模与 L2 AI 结构蓝图拆解、本地像素分析与快速模板切换 */
import { S, stage } from '../core/state.js';
import { CATEGORIES, findCategory, findVariant, matchTemplateText, extractTextColor } from '../templates/catalog.js';
import { TEMPLATES, templateSpec } from '../templates/specs.js';
import { BLUEPRINT_PRESET_LIST, findPresetBlueprint, matchPresetBlueprintText } from '../blueprint/presets.js';
import { ensureTemplateReady, hasGlbAsset, forceProcedural } from '../core/glb-assets.js';
import { ensureCadKernelReady, preferredCadKernelId, isCadKernelLoaded, setSessionCadKernel } from '../cad/kernel.js';
import { imageToDataURL, visionHealth, recognizeImage, parseTextIntent, generateBlueprint } from './vision.js';
import { buildAll } from '../core/builder.js';
import { buildLabels } from './labels.js';
import { applyExplode } from '../interaction/explode.js';
import { syncExplodeUI } from '../interaction/pick.js';
import { resetFocusState } from '../interaction/focus.js';
import { select, setAnalysisThumb } from './panels.js';
import { showToast } from './export.js';

const analysisEl = document.getElementById('analysis');
const NON_DEVICE_RE = /^(?:一只|一条|一个|一杯|一盆|一张)?(?:猫|小猫|狗|小狗|宠物|苹果|香蕉|西瓜|水果|食物|奶茶|咖啡杯|汉堡|披萨|蛋糕|鲜花|植物|大树|风景|人物|自拍|衣服|T恤|鞋子|裤子|沙发|桌子|椅子|书本|枕头)$/i;

/* 离线/AI 繁忙时的示例实时 CAD 兜底蓝图（仅在 AI 未连接或请求失败时触发，不影响在线 AI 实时生成） */
const OFFLINE_REALTIME_BLUEPRINTS = [
  {
    re: /蓝牙音箱|便携音箱|智能音箱|音箱/i,
    blueprint: {
      version: 1,
      id: 'rt_speaker',
      name: '蓝牙音箱',
      subtitle: '声学圆柱腔体 · 实时 CAD',
      archetype: 'cylinder',
      disassemblable: true,
      dimensions: { w: 84, h: 128, d: 84 },
      accent: '#dce4ef',
      explode: { axis: 'y', gap: 36, viewDist: 560 },
      defaultGroup: 'outer_shell',
      overview: '便携蓝牙音箱采用中空声学筒体与顶部全频扬声器堆叠，底部集成双 18650 电池与数字功放主板，兼顾低频共鸣与便携续航。',
      layers: [
        {
          id: 'base_cap',
          name: '防滑减震底座',
          color: '#2b323c',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, -1, 0],
          explodeTravel: 64,
          summary: '防滑减震底座与声学密封底盖',
          parts: [
            {
              name: '减震声学底座',
              kind: 'shell_cylinder',
              pos: [0, -56, 0],
              size: [82, 16, 82],
              color: '#2b323c',
              mat: 0,
              edu: {
                tag: '结构外壳',
                role: '提供稳固支撑并吸收低频共振，防止桌面共振杂音',
                principle: '底部配重与硅胶阻尼垫降低箱体向桌面传递的机械振动',
                material: '高密度 ABS 骨架 + 硅胶防滑垫',
                tip: '音箱播放重低音时底部震动最明显，平整桌面可减少杂音',
              },
            },
          ],
        },
        {
          id: 'power_pcb',
          name: '功放主板与电池',
          color: '#256f50',
          outer: false,
          visibleAtRest: false,
          baseMat: 2,
          explodeDir: [0, -1, 0],
          explodeTravel: 22,
          summary: 'D 类数字功放主板与双串 18650 锂电池组',
          parts: [
            {
              name: '蓝牙功放主板',
              kind: 'pcb',
              pos: [0, -30, 0],
              size: [56, 6, 56],
              color: '#226b4d',
              mat: 2,
              edu: {
                tag: '核心主控',
                role: '集成蓝牙无线解码、DSP 音效处理与 D 类高效率数字功放',
                principle: '接收无线音频流后经数模转换与脉宽调制放大，直接驱动扬声器音圈',
                material: 'FR-4 多层玻纤基板 + 沉金焊盘',
                tip: 'D 类功放效率可达 85% 以上，显著延长便携音箱续航',
              },
            },
            {
              name: '双串 18650 锂电芯',
              kind: 'battery_cyl',
              pos: [0, 6, 0],
              size: [42, 62, 22],
              color: '#3375a6',
              mat: 0,
              opts: { count: 2 },
              edu: {
                tag: '能源供电',
                role: '为功放与蓝牙芯片提供大电流放电与长续航供电',
                principle: '两节标准圆柱锂离子电芯配合保护板输出稳定直流电压',
                material: '钢壳圆柱锂电芯 + 镍带点焊连接',
                tip: '高音量播放时瞬间电流大，需要低内阻动力电芯支撑',
              },
            },
          ],
        },
        {
          id: 'driver',
          name: '全频扬声器单元',
          color: '#39424f',
          outer: false,
          visibleAtRest: false,
          baseMat: 1,
          explodeDir: [0, 1, 0],
          explodeTravel: 34,
          summary: '全频钕磁扬声器单元与弹性折环',
          parts: [
            {
              name: '全频钕磁扬声器',
              kind: 'speaker',
              pos: [0, 38, 0],
              size: [66, 26, 66],
              color: '#39424f',
              mat: 1,
              opts: { axis: 'y' },
              edu: {
                tag: '声学换能',
                role: '将功放输出的音频电流转换为空气声波振动',
                principle: '交变电流流过音圈在钕铁硼强磁场中受安培力往复运动，带动振膜发声',
                material: '钕磁铁 + 漆包铜音圈 + 复合纤维振膜',
                tip: '强磁体与长冲程折环决定便携音箱的低频下潜与响度',
              },
            },
          ],
        },
        {
          id: 'outer_shell',
          name: '透声网孔外壳',
          color: '#dce4ef',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, 1, 0],
          explodeTravel: 74,
          summary: '中空圆柱声学腔体与阵列透声网孔',
          parts: [
            {
              name: '中空圆柱声学外壳',
              kind: 'shell_cylinder',
              pos: [0, 4, 0],
              size: [84, 112, 84],
              useAccent: true,
              color: '#dce4ef',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'tube', axis: 'y', size: [84, 112, 84], wall: 4.5, openSide: 'bottom', bevel: 2.2 },
                { op: 'cut', shape: 'cut_grid', axis: 'z', pos: [0, 14, 38], size: [44, 48, 22], cols: 5, rows: 4, holeR: 2.6 },
              ],
              edu: {
                tag: '结构外壳',
                role: '构成密闭声学共鸣腔，并通过正面透声网孔释放清晰声波',
                principle: '中空筒体隔离前后声波防止声短路，阵列开孔兼顾高透声率与结构刚性',
                material: '加厚工程聚合物一体成型外壳',
                tip: '正面开孔率直接影响高频细节通透度',
              },
            },
          ],
        },
      ],
    },
  },
  {
    re: /扫地机器人|扫地机|吸尘机器人|洗地机/i,
    blueprint: {
      version: 1,
      id: 'rt_robovac',
      name: '扫地机器人',
      subtitle: '激光雷达导航 · 双驱越障与吸尘滚刷架构',
      archetype: 'cylinder',
      disassemblable: true,
      dimensions: { w: 170, h: 46, d: 170 },
      accent: '#e2e8f0',
      explode: { axis: 'y', gap: 38, viewDist: 560 },
      defaultGroup: 'top_cover',
      overview: '扫地机器人将 360° 激光雷达导航塔、前部弧形防撞缓冲条、SLAM 主控电路板、尘盒 HEPA 滤网、无刷吸尘风机、动力锂电池、左右越障驱动轮与 V 型主滚刷/双边刷精密集成在扁平圆盘机身内。',
      layers: [
        {
          id: 'bottom_chassis',
          name: '底盘、轮组与滚刷',
          color: '#2b323c',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, -1, 0],
          explodeTravel: 72,
          summary: '开槽圆盘底壳、左右越野驱动轮、前部万向轮、V 型主滚刷与双侧三爪边刷',
          parts: [
            {
              name: '圆盘清扫底盘',
              kind: 'shell_cylinder',
              pos: [0, -10, 0],
              size: [166, 20, 166],
              color: '#2b323c',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'tube', axis: 'y', size: [166, 20, 166], wall: 4.2, openSide: 'top', bevel: 2.0 },
                { op: 'cut', shape: 'box', pos: [-62, -4, 4], size: [22, 18, 48] },
                { op: 'cut', shape: 'box', pos: [62, -4, 4], size: [22, 18, 48] },
                { op: 'cut', shape: 'box', pos: [0, -8, 18], size: [86, 12, 22] },
              ],
              edu: {
                tag: '结构底盘',
                role: '集成左右驱动轮舱、底部主刷吸尘槽与下视防跌落红外传感器窗口',
                principle: '底盘前缘多组悬崖红外传感器实时测距，遇台阶边缘立即制动转向防跌落',
                material: '高强度抗冲击 ABS 工程塑料',
                tip: '定期擦拭底部悬崖传感器窗口可避免机器在深色地毯上误判悬崖',
              },
            },
            {
              name: '左侧越野驱动轮',
              kind: 'module_box',
              pos: [-62, -14, 4],
              size: [18, 42, 42],
              color: '#1e242c',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'x', size: [18, 42, 42] },
                { op: 'cut', shape: 'cylinder', axis: 'x', pos: [-6, 0, 0], size: [7, 26, 26] },
                { op: 'add', shape: 'cylinder', axis: 'x', pos: [-4, 0, 0], size: [10, 13, 13] },
              ],
              edu: {
                tag: '行走驱动',
                role: '提供强劲前进动力、20mm 门槛越障能力与差速转向控制',
                principle: '内置直流减速齿轮箱与弹性悬挂弹簧，抬起机身时轮组自动向下伸出保持贴地',
                material: '高摩擦防滑橡胶胎面 + POM 齿轮箱',
                tip: '左右轮内置霍尔里程计，为 SLAM 导航提供精准位移反馈',
              },
            },
            {
              name: '右侧越野驱动轮',
              kind: 'module_box',
              pos: [62, -14, 4],
              size: [18, 42, 42],
              color: '#1e242c',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'x', size: [18, 42, 42] },
                { op: 'cut', shape: 'cylinder', axis: 'x', pos: [6, 0, 0], size: [7, 26, 26] },
                { op: 'add', shape: 'cylinder', axis: 'x', pos: [4, 0, 0], size: [10, 13, 13] },
              ],
              edu: {
                tag: '行走驱动',
                role: '与左驱动轮协同实现直线巡航与原地 360° 零半径转向',
                principle: '左右电机反转差速时，圆盘机身可在狭窄椅脚间原地旋转脱困',
                material: '高摩擦防滑橡胶胎面 + POM 齿轮箱',
                tip: '轮轴若缠绕头发会导致两轮阻力不均，引发走偏告警',
              },
            },
            {
              name: '前部万向导向轮',
              kind: 'module_box',
              pos: [0, -23, 62],
              size: [20, 18, 20],
              color: '#334155',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'x', size: [10, 16, 16] },
                { op: 'add', shape: 'cylinder', axis: 'y', pos: [0, 7, 0], size: [20, 8, 20] },
              ],
              edu: {
                tag: '转向支撑',
                role: '与左右驱动轮构成三点稳定支撑，实现 360° 顺滑转向',
                principle: '低阻力双色滚轮配光电传感器，可同步判断机身是否被电线卡死打滑',
                material: '耐磨尼龙轮体 + 不锈钢中心轴',
                tip: '大多数扫地机的万向轮可直接拔出清理缠绕毛发',
              },
            },
            {
              name: 'V 型胶毛主滚刷',
              kind: 'module_box',
              pos: [0, -18, 18],
              size: [86, 20, 20],
              color: '#c96238',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'x', size: [86, 19, 19] },
                { op: 'add', shape: 'cylinder', axis: 'x', size: [94, 9, 9] },
              ],
              edu: {
                tag: '核心清扫',
                role: '高速逆向旋转拍打地面与地毯缝隙，将颗粒灰尘扫入吸口风道',
                principle: '独立减速电机驱动 V 型胶条与尼龙刷丝向中心聚拢碎屑，配合浮动罩贴合地面',
                material: '软质硅胶刮条 + 耐磨尼龙刷毛',
                tip: '定期清理主刷两端轴承处的缠绕毛发可延长主刷电机寿命',
              },
            },
            {
              name: '左侧三爪旋转边刷',
              kind: 'module_box',
              pos: [-56, -22, 52],
              size: [48, 8, 48],
              color: '#384454',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'y', size: [14, 7, 14] },
                { op: 'add', shape: 'box', size: [46, 3.2, 3.2], rot: [0, 0, 0] },
                { op: 'add', shape: 'box', size: [46, 3.2, 3.2], rot: [0, 60, 0] },
                { op: 'add', shape: 'box', size: [46, 3.2, 3.2], rot: [0, 120, 0] },
              ],
              edu: {
                tag: '沿边清扫',
                role: '伸出机身圆盘边缘，将墙角、桌腿与踢脚线灰尘拨向主滚刷',
                principle: '低速减速电机向内匀速聚拢垃圾，遇到地毯自动调速防止打飞颗粒',
                material: '高弹 TPE 刷臂 + 尼龙细刷毛',
                tip: '边刷刷毛变形后用热水浸泡几秒即可恢复笔直形态',
              },
            },
            {
              name: '右侧三爪旋转边刷',
              kind: 'module_box',
              pos: [56, -22, 52],
              size: [48, 8, 48],
              color: '#384454',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'y', size: [14, 7, 14] },
                { op: 'add', shape: 'box', size: [46, 3.2, 3.2], rot: [0, 0, 0] },
                { op: 'add', shape: 'box', size: [46, 3.2, 3.2], rot: [0, 60, 0] },
                { op: 'add', shape: 'box', size: [46, 3.2, 3.2], rot: [0, 120, 0] },
              ],
              edu: {
                tag: '沿边清扫',
                role: '配合机身右侧红外沿墙传感器，贴墙 10mm 精准清扫边角灰尘',
                principle: '双侧对称边刷大幅扩展单次清扫覆盖宽度，提升沿边清扫效率',
                material: '高弹 TPE 刷臂 + 尼龙细刷毛',
                tip: '边刷属于易损耗材，建议每 3~6 个月检查磨损并更换',
              },
            },
          ],
        },
        {
          id: 'dust_and_fan',
          name: '尘盒滤网与无刷风机',
          color: '#475569',
          outer: false,
          visibleAtRest: false,
          baseMat: 1,
          explodeDir: [0, -1, 0],
          explodeTravel: 22,
          summary: '可拆式尘盒 HEPA 滤网与高静压无刷离心吸尘风机',
          parts: [
            {
              name: '可拆式尘盒与 HEPA 滤网',
              kind: 'module_box',
              pos: [0, -2, -32],
              size: [92, 22, 46],
              color: '#64748b',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'hollow_box', size: [92, 22, 46], wall: 2.6, openSide: 'top', r: 7, bevel: 1.0 },
                { op: 'cut', shape: 'cut_grid', axis: 'z', pos: [0, 0, -22], size: [60, 12, 10], cols: 5, rows: 2, holeR: 2.0 },
              ],
              edu: {
                tag: '集尘过滤',
                role: '收集吸入的灰尘毛发并通过折叠 HEPA 滤芯拦截微米级粉尘',
                principle: '单向防漏挡板锁住垃圾，后端 E11 级 HEPA 滤网过滤排气防止二次污染',
                material: '半透明 AS 树脂盒体 + 聚丙烯熔喷滤纸',
                tip: '滤网积灰堵塞会导致风机吸力骤降，建议定期敲灰或更换',
              },
            },
            {
              name: '无刷离心吸尘风机',
              kind: 'motor_fan',
              pos: [-34, -2, 22],
              size: [52, 22, 52],
              color: '#475569',
              mat: 1,
              opts: { axis: 'y' },
              edu: {
                tag: '吸力核心',
                role: '高速旋转产生强劲负压气流，将主刷扬起的灰尘抽入尘盒',
                principle: '三相无刷直流电机驱动 7 叶离心叶轮，转速可达数万转/分钟且静音高效',
                material: '铝合金风道壳 + 高强度复合叶轮',
                tip: '现代扫地机通过调节风机 PWM 占空比实现静音/标准/强力多档吸力',
              },
            },
          ],
        },
        {
          id: 'power_and_pcb',
          name: 'SLAM 主板与动力电池',
          color: '#1f6f50',
          outer: false,
          visibleAtRest: false,
          baseMat: 2,
          explodeDir: [0, 1, 0],
          explodeTravel: 22,
          summary: '多核 SLAM 导航主控板与 4 串 18650 动力锂电池组',
          parts: [
            {
              name: 'SLAM 导航主控电路板',
              kind: 'pcb',
              pos: [0, 6, 4],
              size: [108, 5, 86],
              color: '#1f6f50',
              mat: 2,
              edu: {
                tag: '智能大脑',
                role: '融合激光雷达、陀螺仪与里程计数据，实时构建户型地图并规划清扫路径',
                principle: '嵌入式 SoC 运行同步定位与建图（SLAM）算法，同时通过多路驱动芯片控制电机',
                material: 'FR-4 多层阻燃玻纤板 + 贴片主控芯片',
                tip: '主板上集成了 Wi-Fi 模组，可向手机 App 实时同步建图与清扫轨迹',
              },
            },
            {
              name: '4 串 18650 动力锂电池包',
              kind: 'battery_cyl',
              pos: [34, -2, 22],
              size: [48, 20, 44],
              color: '#3375a6',
              mat: 0,
              opts: { count: 4 },
              edu: {
                tag: '能源供电',
                role: '为驱动轮、吸尘风机与激光导航提供 90~180 分钟持续大电流供电',
                principle: '4 节动力 18650 锂电芯串联输出 14.4V 电压，配 BMS 保护板均衡充放电',
                material: '高倍率圆柱锂电芯 + 蓝膜阻燃绝缘热缩套',
                tip: '低电量时主板自动规划最优路径返回充电座对接电极片回充',
              },
            },
          ],
        },
        {
          id: 'bumper_ring',
          name: '前部防撞缓冲围栏',
          color: '#475569',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, 0, 1],
          explodeTravel: 48,
          summary: '180° 前部弧形弹性防撞条与红外减速避障窗口',
          parts: [
            {
              name: '180° 前部防撞缓冲条',
              kind: 'module_box',
              pos: [0, -1, 0],
              size: [174, 28, 174],
              color: '#475569',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'tube', axis: 'y', size: [174, 28, 174], wall: 4.5, openSide: 'both', bevel: 1.5 },
                { op: 'cut', shape: 'box', pos: [0, 0, -48], size: [192, 42, 98] },
              ],
              edu: {
                tag: '碰撞保护',
                role: '环绕机身前半圈，缓和触碰家具冲击并触发内部碰撞微动开关',
                principle: '防撞条内侧装有回位弹簧与红外近场避障传感器，靠近障碍物先减速再轻触转向',
                material: '高韧性 PC 围栏 + 前端软胶防刮缓冲条',
                tip: '防撞条与主壳之间预留约 3mm 浮动行程，不可用胶水封死',
              },
            },
          ],
        },
        {
          id: 'top_cover',
          name: '圆盘顶盖与激光雷达塔',
          color: '#e2e8f0',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, 1, 0],
          explodeTravel: 70,
          summary: '流线圆盘面盖与顶部 360° 旋转 LDS 激光雷达测距模组',
          parts: [
            {
              name: '圆盘流线面盖',
              kind: 'shell_cylinder',
              pos: [0, 10, 0],
              size: [168, 20, 168],
              useAccent: true,
              color: '#e2e8f0',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'tube', axis: 'y', size: [168, 20, 168], wall: 4.0, openSide: 'bottom', bevel: 2.4 },
                { op: 'cut', shape: 'cylinder', axis: 'y', pos: [0, 8, -14], size: [46, 16, 46] },
              ],
              edu: {
                tag: '结构外壳',
                role: '保护内部精密电子与尘盒，顶部预留激光雷达扫描窗口与物理启停按键',
                principle: '低矮圆盘流线造型便于钻入沙发与床底清洁，掀开顶盖即可快速取出尘盒',
                material: '哑光抗刮 ABS+PC 复合注塑壳体',
                tip: '日常清洁只需用干布擦拭顶盖与雷达视窗即可',
              },
            },
            {
              name: 'LDS 激光雷达测距塔',
              kind: 'optical_lens',
              pos: [0, 25, -14],
              size: [46, 14, 46],
              color: '#334155',
              mat: 1,
              opts: { axis: 'y', style: 'sensor', externalFeature: true },
              edu: {
                tag: '激光导航',
                role: '360° 连续扫描周围墙面与家具距离，生成高精度室内平面地图',
                principle: '无刷电机带动红外激光发射与接收器高速旋转，利用三角测距或 dToF 每秒采样数千点',
                material: '透红外光学视窗 + 精密旋转轴承 + 红外激光二极管',
                tip: '切勿按压雷达顶盖，以免触发防卡死微动开关停机报警',
              },
            },
          ],
        },
      ],
    },
  },
  {
    re: /遥控飞机|航模|滑翔机|战斗机|固定翼|模型飞机/i,
    blueprint: {
      version: 1,
      id: 'rt_rc_plane',
      name: '固定翼遥控飞机',
      subtitle: '流线机身 · 高升力双翼、十字尾翼与机头螺旋桨',
      archetype: 'slab',
      disassemblable: true,
      dimensions: { w: 226, h: 68, d: 188 },
      accent: '#e2eaf5',
      explode: { axis: 'y', gap: 30, viewDist: 560 },
      defaultGroup: 'fuselage_prop',
      overview: '固定翼遥控飞机通过流线机身收纳航模锂电池、无刷电调、2.4GHz 飞控接收机与舵机，并由机头无刷拉力螺旋桨提供推力、左右主翼产生升力、十字尾翼与前三点起落架实现稳定起降。',
      layers: [
        {
          id: 'undercarriage',
          name: '机腹下壳与起落架',
          color: '#2b3440',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, -1, 0],
          explodeTravel: 96,
          summary: '流线机腹下舱体、前转向起落架与左右主起落架减震机轮',
          parts: [
            {
              name: '流线机腹下壳',
              kind: 'shell_box',
              pos: [0, -7, -2],
              size: [34, 15, 148],
              color: '#334155',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'hollow_box', size: [34, 15, 148], wall: 2.6, openSide: 'top', r: 7, bevel: 1.2 },
                { op: 'add', shape: 'rounded_box', pos: [0, 1, -76], size: [14, 10, 32], r: 3.5 },
              ],
              edu: {
                tag: '机身结构',
                role: '承载起落架着陆冲击并保护内部电池与电调免受地面刮擦',
                principle: '高密度 EPO 泡沫与玻璃纤维加强筋结合，在轻量化与抗摔韧性间取得平衡',
                material: '轻质高韧 EPO 发泡聚合物 + 玻纤加强梁',
                tip: '机身底部留有电池快拆舱门，便于快速更换满电航模锂电',
              },
            },
            {
              name: '前起落架转向轮',
              kind: 'module_box',
              pos: [0, -23, 46],
              size: [14, 22, 18],
              color: '#1e242c',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'box', pos: [0, 5, 0], size: [4.2, 14, 4.2] },
                { op: 'add', shape: 'cylinder', axis: 'x', pos: [0, -4, 0], size: [8, 15, 15] },
              ],
              edu: {
                tag: '地面转向',
                role: '支撑机头并与方向舵联动，实现跑道滑行精准转向',
                principle: '弹簧钢丝撑杆吸收降落瞬间的垂直冲击能量，降低机身磕损',
                material: '弹簧钢支架 + 轻质高弹 EVA 机轮',
                tip: '滑跑偏航时可通过遥控器微调前轮与方向舵中立点',
              },
            },
            {
              name: '左侧主起落架机轮',
              kind: 'module_box',
              pos: [-24, -22, 8],
              size: [28, 22, 18],
              color: '#1e242c',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'box', pos: [7, 5, 0], size: [24, 4, 5], rot: [0, 0, 28] },
                { op: 'add', shape: 'cylinder', axis: 'x', pos: [-6, -4, 0], size: [8, 17, 17] },
              ],
              edu: {
                tag: '着陆减震',
                role: '承担降落接地瞬间的主要机身载荷并维持左右水平稳定',
                principle: '斜置弹性撑杆受压微弯缓冲冲击，宽轮距设计避免侧风侧翻',
                material: '铝合金弹性起落架 + 耐磨 EVA 实心轮',
                tip: '主轮通常略位于整机重心后方，保证起飞抬轮动作顺畅',
              },
            },
            {
              name: '右侧主起落架机轮',
              kind: 'module_box',
              pos: [24, -22, 8],
              size: [28, 22, 18],
              color: '#1e242c',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'box', pos: [-7, 5, 0], size: [24, 4, 5], rot: [0, 0, -28] },
                { op: 'add', shape: 'cylinder', axis: 'x', pos: [6, -4, 0], size: [8, 17, 17] },
              ],
              edu: {
                tag: '着陆减震',
                role: '与左主轮及前轮组成前三点式起落架，提升起降滑跑稳定性',
                principle: '三点稳定几何布局可有效抑制高速滑行时的机头摆动',
                material: '铝合金弹性起落架 + 耐磨 EVA 实心轮',
                tip: '草地起降时可适当增大机轮外径以减小滚动阻力',
              },
            },
          ],
        },
        {
          id: 'power_esc',
          name: '航模锂电池与无刷电调',
          color: '#3b6ea5',
          outer: false,
          visibleAtRest: false,
          baseMat: 1,
          explodeDir: [0, -1, 0],
          explodeTravel: 46,
          summary: '高倍率 3S 航模锂电池与 30A 无刷电子调速器（ESC）',
          parts: [
            {
              name: '3S 航模高倍率锂电池',
              kind: 'battery_pouch',
              pos: [0, -2, 14],
              size: [22, 11, 52],
              color: '#3b6ea5',
              mat: 0,
              edu: {
                tag: '高倍动力',
                role: '为无刷电机提供持续大电流放电，同时通过稳压给飞控舵机供电',
                principle: '3 节锂聚合物电芯串联输出 11.1V 电压，支持 25C 以上高倍率瞬时拉升',
                material: '软包锂聚合物电芯 + XT60 大电流插头',
                tip: '电池前后摆放位置直接决定飞机重心（CG），影响飞行稳定性',
              },
            },
            {
              name: '30A 无刷电子调速器 (ESC)',
              kind: 'module_box',
              pos: [0, -2, 54],
              size: [18, 7, 22],
              color: '#475569',
              mat: 1,
              cadOps: [
                { op: 'add', shape: 'rounded_box', size: [18, 7, 22], r: 1.5 },
              ],
              edu: {
                tag: '动力调速',
                role: '将油门 PWM 控制信号转换为三相变频电流，精准控制螺旋桨转速',
                principle: '内置 MOSFET 三相逆变桥与 BEC 降压电路，同时输出 5V 给接收机供电',
                material: '铝合金散热片 + 大电流功率 MOS 管模块',
                tip: '电调通常紧邻机头进风道布置，利用高速气流辅助散热',
              },
            },
          ],
        },
        {
          id: 'avionics',
          name: '飞控接收机与舵机总成',
          color: '#1f6f50',
          outer: false,
          visibleAtRest: false,
          baseMat: 2,
          explodeDir: [0, 0, 0],
          explodeTravel: 0,
          summary: '2.4GHz 飞控接收机主板、陀螺仪自稳模块与微型舵机',
          parts: [
            {
              name: '2.4GHz 飞控与接收机主板',
              kind: 'pcb',
              pos: [0, 5, -6],
              size: [22, 4.5, 42],
              color: '#1f6f50',
              mat: 2,
              edu: {
                tag: '飞行大脑',
                role: '实时接收地面遥控器指令，融合六轴陀螺仪姿态数据进行自动增稳',
                principle: '跳频 2.4GHz 射频芯片解码多通道操控量，经 PID 控制算法分配至各舵机与电调',
                material: 'FR-4 多层电路板 + 六轴 MEMS 陀螺仪芯片',
                tip: '开启一键自稳模式后，松开摇杆飞机即可自动恢复水平飞行姿态',
              },
            },
            {
              name: '微型舵机驱动组',
              kind: 'motor_rumble',
              pos: [0, 4, -44],
              size: [18, 9, 20],
              color: '#334155',
              mat: 1,
              edu: {
                tag: '舵面操纵',
                role: '通过推拉钢丝连杆驱动副翼、升降舵与方向舵偏转，控制滚转俯仰',
                principle: '内部微型直流电机配减速齿轮与电位器闭环反馈，精确转至目标角度',
                material: '高强度尼龙/金属齿轮组 + 闭环伺服电路',
                tip: '每次起飞前务必检查左右副翼与升降舵偏转方向是否正确',
              },
            },
          ],
        },
        {
          id: 'wings_tail',
          name: '主翼面与十字尾翼总成',
          color: '#dce5f2',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, 1, 0],
          explodeTravel: 48,
          summary: '左右高升力主翼（含翼梢小翼）与后部水平/垂直尾翼安定面',
          parts: [
            {
              name: '左侧高升力主翼',
              kind: 'module_box',
              pos: [-60, 4, 14],
              size: [104, 8, 42],
              useAccent: true,
              color: '#e2eaf5',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'rounded_box', size: [100, 7.2, 38], r: 3.0 },
                { op: 'add', shape: 'rounded_box', pos: [-49, 4, -2], size: [10, 12, 26], r: 2.2, rot: [0, 0, -24] },
              ],
              edu: {
                tag: '核心升力',
                role: '利用上凸下平翼型产生气动压差升力，托举整机在空中持续滑翔',
                principle: '空气流经翼面上方流速更快、压强更低，依据伯努利原理产生向上升力',
                material: '轻质 EPO 翼面 + 内部碳纤维主梁管',
                tip: '主翼内嵌碳纤加强杆，防止高速大过载拉升时机翼折弯',
              },
            },
            {
              name: '右侧高升力主翼',
              kind: 'module_box',
              pos: [60, 4, 14],
              size: [104, 8, 42],
              useAccent: true,
              color: '#e2eaf5',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'rounded_box', size: [100, 7.2, 38], r: 3.0 },
                { op: 'add', shape: 'rounded_box', pos: [49, 4, -2], size: [10, 12, 26], r: 2.2, rot: [0, 0, 24] },
              ],
              edu: {
                tag: '滚转控制',
                role: '与左翼对称产生升力，并通过后缘副翼差动偏转实现横滚转弯',
                principle: '翼梢上翘小翼可削弱翼尖涡流诱导阻力，显著延长续航时间',
                material: '轻质 EPO 翼面 + 内部碳纤维主梁管',
                tip: '两翼略带微小上反角（Dihedral）可赋予飞机天然横向自稳能力',
              },
            },
            {
              name: '水平与垂直尾翼安定面',
              kind: 'module_box',
              pos: [0, 12, -74],
              size: [84, 34, 28],
              useAccent: true,
              color: '#d4dfee',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'rounded_box', pos: [0, -8, 0], size: [82, 5.2, 22], r: 2.0 },
                { op: 'add', shape: 'rounded_box', pos: [0, 5, -2], size: [5.2, 32, 24], r: 2.0 },
              ],
              edu: {
                tag: '俯仰航向',
                role: '提供纵向俯仰与横向航向气动稳定，控制爬升、俯冲与偏航',
                principle: '升降舵上下偏转改变尾部配平力矩，垂直方向舵左右偏转修正机头航向',
                material: '高刚度轻质聚合物尾翼 + 柔性合页舵面',
                tip: '尾翼距重心力臂较长，微小舵量即可带来灵敏的姿态响应',
              },
            },
          ],
        },
        {
          id: 'fuselage_prop',
          name: '流线上机身与机头螺旋桨',
          color: '#e2eaf5',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, 1, 0],
          explodeTravel: 100,
          summary: '气动流线上机身、座舱盖罩与机头无刷拉力螺旋桨总成',
          parts: [
            {
              name: '流线上机身与座舱罩',
              kind: 'shell_box',
              pos: [0, 8, -2],
              size: [34, 16, 148],
              useAccent: true,
              color: '#e2eaf5',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'hollow_box', size: [34, 16, 148], wall: 2.6, openSide: 'bottom', r: 7, bevel: 1.2 },
                { op: 'add', shape: 'rounded_box', pos: [0, 9, 18], size: [24, 12, 46], r: 5.5 },
                { op: 'add', shape: 'cylinder', axis: 'z', pos: [0, -1, 76], size: [26, 26, 16] },
              ],
              edu: {
                tag: '气动整流',
                role: '将机翼、尾翼与动力系统连成流线整体，大幅降低迎风气动阻力',
                principle: '前端圆润进气罩与流线座舱罩引导气流平滑贴附机身表面流向尾翼',
                material: '轻量流线 EPO 壳体 + 磁吸快拆座舱盖',
                tip: '多数入门航模采用磁吸座舱盖，无需拧螺丝即可检修飞控与电池',
              },
            },
            {
              name: '机头无刷拉力电机与螺旋桨',
              kind: 'module_box',
              pos: [0, 2, 82],
              size: [68, 16, 22],
              color: '#1e242c',
              mat: 1,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'z', pos: [0, 0, -4], size: [20, 20, 14] },
                { op: 'add', shape: 'cylinder', axis: 'z', pos: [0, 0, 5], size: [13, 13, 12] },
                { op: 'add', shape: 'rounded_box', pos: [0, 0, 3], size: [68, 7.5, 3.2], r: 1.5, rot: [0, 0, 16] },
              ],
              edu: {
                tag: '推进动力',
                role: '高速旋转向后推送气流，为固定翼机身提供持续前进拉力',
                principle: '外转子无刷直流电机直接驱动扭转桨叶，依据牛顿第三定律产生轴向推力',
                material: 'CNC 铝合金电机罩 + 玻纤增强尼龙螺旋桨',
                tip: '调试电调或通电测试前务必拆下螺旋桨，确保操作绝对安全',
              },
            },
          ],
        },
      ],
    },
  },
  {
    re: /四轴|无人机|多旋翼|航拍机|穿越机/i,
    blueprint: {
      version: 1,
      id: 'rt_drone',
      name: '四轴航拍无人机',
      subtitle: 'X 型机臂 · 四角无刷旋翼与前置三轴云台相机',
      archetype: 'slab',
      disassemblable: true,
      dimensions: { w: 178, h: 52, d: 178 },
      accent: '#dce4ef',
      explode: { axis: 'y', gap: 30, viewDist: 520 },
      defaultGroup: 'drone_arms_rotors',
      overview: '四轴无人机通过 X 型轻质机臂将四个对称无刷旋翼电机与飞控主板、智能电池和前置三轴增稳云台整合在一起，靠四路转速差动精准实现悬停、爬升与高速机动。',
      layers: [
        {
          id: 'drone_chassis',
          name: '底壳与起落支架',
          color: '#2b323c',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, -1, 0],
          explodeTravel: 64,
          summary: '底盘承重壳体、双侧起落架与下视光流超声定高传感器',
          parts: [
            {
              name: '机身底部承重壳体',
              kind: 'shell_box',
              pos: [0, -10, 0],
              size: [72, 14, 108],
              color: '#2b323c',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'hollow_box', size: [72, 14, 108], wall: 2.6, openSide: 'top', r: 12, bevel: 1.4 },
                { op: 'cut', shape: 'cut_grid', axis: 'y', pos: [0, -6, 0], size: [36, 10, 48], cols: 4, rows: 4, holeR: 1.8 },
              ],
              edu: {
                tag: '底部防护',
                role: '集成散热进风孔与下视视觉定高传感器，保护电池舱底部',
                principle: '下视光流镜头与红外 ToF 测距协同，可在室内无 GPS 环境下实现精准悬停',
                material: '高强度玻纤增强尼龙复合壳体',
                tip: '起降时尽量避开扬尘沙地，避免细沙进入底壳散热风道',
              },
            },
            {
              name: '左右折叠起落架',
              kind: 'module_box',
              pos: [0, -21, 0],
              size: [68, 12, 86],
              color: '#334155',
              mat: 0,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'rounded_box', pos: [-30, 0, 0], size: [7, 12, 82], r: 2 },
                { op: 'add', shape: 'rounded_box', pos: [30, 0, 0], size: [7, 12, 82], r: 2 },
              ],
              edu: {
                tag: '着陆支撑',
                role: '抬高机身与云台相机离地间隙，防止降落时镜头擦碰地面',
                principle: '底部橡胶防滑垫吸收落地冲击，保护精密三轴云台减震球',
                material: '轻质工程塑料 + 硅胶防滑脚垫',
                tip: '部分机型的无线图传天线也巧妙隐藏在起落架内部',
              },
            },
          ],
        },
        {
          id: 'drone_power',
          name: '智能飞行电池与电调',
          color: '#3b6ea5',
          outer: false,
          visibleAtRest: false,
          baseMat: 1,
          explodeDir: [0, -1, 0],
          explodeTravel: 24,
          summary: '高能量密度智能锂电池组与四合一无刷电子调速板',
          parts: [
            {
              name: '高能量密度智能飞行电池',
              kind: 'battery_pouch',
              pos: [0, -2, -10],
              size: [48, 14, 68],
              color: '#3b6ea5',
              mat: 0,
              edu: {
                tag: '智能能源',
                role: '提供 30 分钟级滞空续航，并实时上报电芯温度、循环次数与剩余电量',
                principle: '内置 BMS 电量管理芯片支持长期闲置自动放电至安全存储电压，防鼓包',
                material: '高电压锂聚合物电芯 + 阻燃外壳',
                tip: '低温飞行前预热电池可防止电压骤降触发自动返航',
              },
            },
          ],
        },
        {
          id: 'drone_fc_gimbal',
          name: '飞控主板与三轴云台',
          color: '#1f6f50',
          outer: false,
          visibleAtRest: false,
          baseMat: 2,
          explodeDir: [0, 1, 0],
          explodeTravel: 24,
          summary: '多核飞控图传主板与前置三轴机械增稳航拍云台镜头',
          parts: [
            {
              name: '飞控与图传主控板',
              kind: 'pcb',
              pos: [0, 6, -4],
              size: [54, 4.5, 76],
              color: '#1f6f50',
              mat: 2,
              edu: {
                tag: '飞行中枢',
                role: '融合 GNSS 卫星定位、双 IMU 惯导与避障视觉，毫秒级修正机身姿态',
                principle: '高频姿态解算芯片实时驱动四路电调差速，同时压缩编码高清实时图传信号',
                material: '高密度多层沉金 PCB + 屏蔽罩',
                tip: '消费级无人机通常配备双冗余陀螺仪与气压计提升飞行可靠性',
              },
            },
            {
              name: '前置三轴增稳云台相机',
              kind: 'optical_lens',
              pos: [0, -4, 54],
              size: [28, 24, 24],
              color: '#1e242c',
              mat: 1,
              opts: { axis: 'z', style: 'sensor', externalFeature: true },
              edu: {
                tag: '光学航拍',
                role: '隔离机身飞行抖动与倾斜，拍摄稳定如脚架般的高清航拍画面',
                principle: '俯仰/横滚/偏航三轴微型无刷电机配合霍尔编码器实现亚度级反向补偿',
                material: 'CNC 镁铝合金云台臂 + 大底 CMOS 光学镜头',
                tip: '存放运输时务必扣好云台保护罩，避免外力撞伤细软同轴排线',
              },
            },
          ],
        },
        {
          id: 'drone_arms_rotors',
          name: 'X 型机臂与四角旋翼',
          color: '#dce4ef',
          outer: true,
          visibleAtRest: true,
          baseMat: 0,
          explodeDir: [0, 1, 0],
          explodeTravel: 68,
          summary: '流线上盖、对角 X 型碳纤机臂与四角无刷旋翼电机及桨叶',
          parts: [
            {
              name: '流线机身顶盖与 X 型机臂',
              kind: 'shell_box',
              pos: [0, 8, 0],
              size: [72, 15, 108],
              useAccent: true,
              color: '#dce4ef',
              mat: 0,
              cadOps: [
                { op: 'add', shape: 'hollow_box', size: [72, 15, 108], wall: 2.6, openSide: 'bottom', r: 12, bevel: 1.5 },
                { op: 'add', shape: 'rounded_box', pos: [0, -2, 0], size: [176, 8, 12], r: 3, rot: [0, 45, 0] },
                { op: 'add', shape: 'rounded_box', pos: [0, -2, 0], size: [176, 8, 12], r: 3, rot: [0, -45, 0] },
              ],
              edu: {
                tag: '气动机架',
                role: '连接四个对称旋翼电机并导流散热，兼顾高刚性与低风阻',
                principle: '对角 X 型构型使四个螺旋桨相互远离，避免相邻桨叶下洗气流干扰',
                material: '轻质工程塑料顶盖 + 碳纤维增强机臂',
                tip: '飞行前应确认所有折叠机臂已完全展开并锁定到位',
              },
            },
            ...[['左前', -62, 62], ['右前', 62, 62], ['左后', -62, -62], ['右后', 62, -62]].map(([label, rx, rz]) => ({
              name: `${label}无刷旋翼与桨叶`,
              kind: 'module_box',
              pos: [rx, 11, rz],
              size: [54, 14, 54],
              color: '#334155',
              mat: 1,
              opts: { externalFeature: true },
              cadOps: [
                { op: 'add', shape: 'cylinder', axis: 'y', pos: [0, -2, 0], size: [18, 11, 18] },
                { op: 'add', shape: 'rounded_box', pos: [0, 4, 0], size: [54, 2.6, 6.5], r: 1.2, rot: [0, 28, 0] },
              ],
              edu: {
                tag: '旋翼动力',
                role: '高速旋转产生垂直升力，相邻两桨正反旋向抵消机身自转反扭矩',
                principle: '对角两只螺旋桨同向旋转，通过微调四路转速差完成悬停、平移与偏航',
                material: '外转子无刷铜线电机 + 静音翼尖折叠桨叶',
                tip: '更换螺旋桨时务必区分正桨（CW）与反桨（CCW）标记，装反无法起飞',
              },
            })),
          ],
        },
      ],
    },
  },
];

function findOfflineRealtimeBlueprint(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const hit = OFFLINE_REALTIME_BLUEPRINTS.find((item) => item.re.test(s));
  return hit ? JSON.parse(JSON.stringify(hit.blueprint)) : null;
}

/* ---------------- 9. 图片分析 ---------------- */

export function loadImage(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = (err) => { URL.revokeObjectURL(url); rej(err); };
    img.src = url;
  });
}

export async function analyze(file) {
  const img = await loadImage(file);
  const W = 280, H = Math.max(40, Math.round((W * img.height) / img.width));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;

  const lum = new Float32Array(W * H);
  let sum = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const L = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    lum[p] = L;
    sum += L;
  }
  const mean = sum / (W * H);
  let v = 0;
  for (let p = 0; p < lum.length; p++) v += (lum[p] - mean) ** 2;
  const std = Math.sqrt(v / lum.length);
  const th = Math.max(28, mean + std * 0.15);

  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (lum[y * W + x] > th) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 <= x0 || y1 <= y0) { x0 = 0; y0 = 0; x1 = W - 1; y1 = H - 1; }
  const aspect = (x1 - x0 + 1) / (y1 - y0 + 1);

  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (lum[p] > th * 1.05) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
  }
  if (!n) { r = 200; gg = 210; b = 225; n = 1; }
  r = Math.round(r / n); gg = Math.round(gg / n); b = Math.round(b / n);
  const mx = Math.max(r, gg, b) || 1;
  const k = Math.min(1, 210 / mx);
  const hex = '#' + [r, gg, b].map((c) => Math.max(70, Math.round(c * k)).toString(16).padStart(2, '0')).join('');

  return { aspect, color: hex, w: img.width, h: img.height };
}

/* ---------------- 11. 导入与确认向导 ---------------- */

const fileInput = document.getElementById('file');
const drop = document.getElementById('drop');
const textForm = document.getElementById('textImport');
const textPrompt = document.getElementById('textPrompt');
const tplToggle = document.getElementById('tplToggle');
const tplClose = document.getElementById('tplClose');
const wizClose = document.getElementById('wizClose');

drop.onclick = () => fileInput.click();
if (tplToggle) {
  tplToggle.onclick = () => {
    const tf = document.getElementById('templateField');
    if (!tf) return;
    const open = tf.hidden;
    tf.hidden = !open;
    tplToggle.classList.toggle('on', open);
    if (open) {
      const wf = document.getElementById('wizardField');
      if (wf) wf.hidden = true;
    }
  };
}
if (tplClose) {
  tplClose.onclick = () => {
    const tf = document.getElementById('templateField');
    if (tf) tf.hidden = true;
    if (tplToggle) tplToggle.classList.remove('on');
  };
}
if (wizClose) {
  wizClose.onclick = () => {
    ++importRevision;
    importCtx = null;
    hideBusy();
    renderWizard();
  };
}
document.addEventListener('pointerdown', (e) => {
  const tf = document.getElementById('templateField');
  if (tf && !tf.hidden && !e.target.closest('.cmd-wrap')) {
    tf.hidden = true;
    if (tplToggle) tplToggle.classList.remove('on');
  }
});
textForm.onsubmit = (e) => {
  e.preventDefault();
  const text = textPrompt.value.trim();
  if (text) startTextImport(text);
};

fileInput.onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) await handleFile(f);
  fileInput.value = '';
};

const appEl = document.getElementById('app') || document.body;
let dragDepth = 0;
appEl.addEventListener('dragenter', (e) => {
  if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
    e.preventDefault();
    dragDepth++;
    stage.classList.add('drag');
  }
});
appEl.addEventListener('dragover', (e) => {
  if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
    e.preventDefault();
    stage.classList.add('drag');
  }
});
appEl.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) stage.classList.remove('drag');
});
appEl.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  stage.classList.remove('drag');
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) await handleFile(f);
});

let importCtx = null;
let importRevision = 0;

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);
}

export function visionLabel(vis) {
  if (!vis || vis.error) return null;
  if (vis.category === 'custom') {
    const pct = Math.round((vis.confidence || 0) * 100);
    return `${vis.objectName || '未知电子设备'} · 置信 ${pct}%`;
  }
  const rc = findCategory(vis.category);
  const rv = rc ? findVariant(rc.id, vis.variant) : null;
  const pct = Math.round((vis.confidence || 0) * 100);
  return `${rc ? rc.name : '未识别'}${rv ? ' / ' + rv.name : ''} · 置信 ${pct}%`;
}

function resolvedColor(ctx) {
  const visColor = ctx.vision && !ctx.vision.error && ctx.vision.color;
  const localColor = ctx.local ? ctx.local.color : ctx.color;
  if (/^#[0-9a-f]{6}$/i.test(visColor || '')) return visColor;
  if (/^#[0-9a-f]{6}$/i.test(localColor || '')) return localColor;
  if (ctx.presetBlueprint && ctx.presetBlueprint.accent) return ctx.presetBlueprint.accent;
  return '#dfe7f2';
}

function isNonDeviceRejected(ctx) {
  return !!(ctx && ctx.status === 'done' && ctx.disassemblable === false);
}

function hasRecognizedMatch(ctx) {
  if (!ctx || ctx.status !== 'done' || ctx.disassemblable === false) return false;
  if (ctx.mode === 'blueprint') {
    return !!(ctx.presetBlueprint || ctx.objectName);
  }
  const cat = findCategory(ctx.catId);
  const v = findVariant(ctx.catId, ctx.varId);
  if (!cat || !cat.ready || !v || !v.ready) return false;
  const vis = ctx.vision;
  if (ctx.source === 'image') {
    return !!(vis && !vis.error && vis.category && vis.category !== 'unknown');
  }
  return !!(
    (vis && !vis.error && vis.category && vis.category !== 'unknown')
    || (ctx.match && ctx.match.matched)
  );
}

export function importSummaryHtml(ctx) {
  const lo = ctx.local;
  const color = resolvedColor(ctx);
  if (ctx.source === 'text') {
    const hasColor = !!((ctx.vision && !ctx.vision.error && ctx.vision.color) || (ctx.match && ctx.match.color));
    return [
      `输入 <em>${escapeHtml(ctx.text)}</em>`,
      hasColor
        ? `识别主色 <span class="swatch" style="background:${color}"></span><em>${color}</em>`
        : '<span style="color:var(--dim2)">文字意图识别</span>',
    ].join('<br/>');
  }
  const stateLabel = ctx.status === 'pending'
    ? '识别中…'
    : (isNonDeviceRejected(ctx)
      ? '非机电物品'
      : (hasRecognizedMatch(ctx) ? '已完成视觉识别' : '未能自动识别'));
  return [
    `产品照片 · <em>${stateLabel}</em>`,
    `原图 ${lo.w}×${lo.h} · 主色 <span class="swatch" style="background:${color}"></span><em>${color}</em>`,
  ].join('<br/>');
}

let busyToken = 0;
function showBusy(text) {
  const token = ++busyToken;
  const bar = document.getElementById('busyBar');
  const el = document.getElementById('busyText');
  if (el) el.textContent = text || '正在处理请求，请稍候…';
  if (bar) bar.hidden = false;
  return token;
}
function hideBusy(token) {
  if (token != null && token !== busyToken) return;
  const bar = document.getElementById('busyBar');
  if (bar) bar.hidden = true;
}
const nextPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/* 首次启动 22 MB OpenCASCADE.js WASM 时弹出自动下载进度框，支持继续等待或一键切换 0.5 MB 轻量 Manifold 极速版 */
async function ensureRealtimeCadWithPrompt() {
  const want = preferredCadKernelId();
  if (want !== 'opencascade' || isCadKernelLoaded('opencascade')) {
    return await ensureCadKernelReady(want);
  }
  const modal = document.getElementById('cadModal');
  const bar = document.getElementById('cadProgBar');
  const statusEl = document.getElementById('cadProgText');
  const waitBtn = document.getElementById('cadWaitBtn');
  const fallbackBtn = document.getElementById('cadFallbackBtn');
  if (!modal) return await ensureCadKernelReady(want);

  const ctrl = new AbortController();
  let switchedToManifold = false;
  modal.hidden = false;
  if (bar) {
    bar.style.width = '4%';
    bar.classList.add('indet');
  }
  if (statusEl) statusEl.textContent = '正在连接并自动下载 OpenCASCADE B-Rep 内核（约 22 MB），请稍候…';
  if (waitBtn) {
    waitBtn.disabled = false;
    waitBtn.textContent = '继续等待（高精度）';
    waitBtn.onclick = () => {
      waitBtn.disabled = true;
      waitBtn.textContent = '正在全力加载中…';
    };
  }
  if (fallbackBtn) {
    fallbackBtn.disabled = false;
    fallbackBtn.onclick = () => {
      switchedToManifold = true;
      setSessionCadKernel('manifold');
      if (bar) bar.classList.add('indet');
      if (statusEl) statusEl.textContent = '正在切换至轻量极速版（Manifold · 0.5 MB），请稍候…';
      if (fallbackBtn) fallbackBtn.disabled = true;
      ctrl.abort();
    };
  }

  try {
    await new Promise((r) => requestAnimationFrame(r));
    const res = await ensureCadKernelReady('opencascade', {
      signal: ctrl.signal,
      onProgress: ({ loaded, total, pct, phase }) => {
        if (switchedToManifold) return;
        if (phase === 'init') {
          if (bar) bar.classList.add('indet');
          if (statusEl) statusEl.textContent = '下载完成，正在初始化 OpenCASCADE B-Rep 几何引擎，请稍候…';
        } else {
          if (bar) {
            bar.classList.remove('indet');
            bar.style.width = `${Math.max(4, pct)}%`;
          }
          if (statusEl) {
            const mb = (loaded / (1024 * 1024)).toFixed(1);
            const totMb = (total / (1024 * 1024)).toFixed(1);
            statusEl.textContent = `已自动下载 ${mb} / ${totMb} MB（${pct}%）· 首次加载后浏览器将缓存`;
          }
        }
      },
    });
    if (switchedToManifold) {
      return await ensureCadKernelReady('manifold');
    }
    return res;
  } finally {
    if (bar) bar.classList.remove('indet');
    modal.hidden = true;
  }
}

async function loadBlueprintIntoScene(bp, accent, prov, isStale = null) {
  const usePrebuiltGlb = !!(bp && bp.id && !bp._refined && !forceProcedural() && hasGlbAsset(bp.id));
  const bt = showBusy(
    usePrebuiltGlb
      ? `正在加载「${bp.name || '设备'}」高精度 CAD 精模，请稍候…`
      : `正在准备「${bp.name || '设备'}」实时 CAD 建模，请稍候…`
  );
  try {
    if (usePrebuiltGlb) {
      await ensureTemplateReady(bp.id);
    } else {
      await nextPaint();
      if (isStale && isStale()) return false;
      await ensureRealtimeCadWithPrompt();
      if (isStale && isStale()) return false;
      const busyText = document.getElementById('busyText');
      if (busyText) busyText.textContent = `正在实时编译「${bp.name || '设备'}」3D CAD 结构，请稍候…`;
      await nextPaint();
    }
    if (isStale && isStale()) return false;
    if (S.focus) resetFocusState();
    buildAll(`bp:${bp.id}`, accent || bp.accent || '#dfe7f2', bp);
    buildLabels();
    applyExplode();
    const sp = S.spec;
    S.confirmed.clear();
    S.provenance = prov;
    select(S.groups.find((g) => g.id === sp.defaultGroup) || S.groups[S.groups.length - 1]);
    renderTemplateChips();
    return true;
  } finally {
    hideBusy(bt);
  }
}

let upgradingCad = false;
export async function upgradeCurrentBlueprintToHighPrecision() {
  if (upgradingCad || !S.blueprint || S.blueprint._cadKernel !== 'manifold') return false;
  upgradingCad = true;
  const revision = ++importRevision;
  const targetBp = JSON.parse(JSON.stringify(S.blueprint));
  delete targetBp._cadKernel;
  delete targetBp._cadStats;
  const accent = S.accent || targetBp.accent || '#dfe7f2';
  const prov = S.provenance;
  const savedE = S.e || 0;
  const savedLayerId = S.selected ? S.selected.id : null;
  const savedConfirmed = new Set(S.confirmed);

  let bt = null;
  try {
    setSessionCadKernel('opencascade');
    const res = await ensureRealtimeCadWithPrompt();
    if (revision !== importRevision) return false;
    if (!res || !res.ready || res.id !== 'opencascade') {
      setSessionCadKernel('manifold');
      const fallbackMsg = res && res.fallbackFrom === 'opencascade'
        ? '高精度内核加载失败，已保持轻量极速版'
        : '已保持轻量极速版';
      showToast(fallbackMsg);
      return false;
    }
    bt = showBusy(`正在使用 OpenCASCADE 高精度引擎重建「${targetBp.name || '设备'}」，请稍候…`);
    await nextPaint();
    if (revision !== importRevision) return false;
    if (S.focus) resetFocusState();
    buildAll(`bp:${targetBp.id}`, accent, targetBp);
    buildLabels();
    S.e = savedE;
    S.eCur = savedE;
    S.layerE = S.groups.map(() => savedE);
    S.layerV = S.groups.map(() => 0);
    syncExplodeUI(savedE);
    applyExplode();
    S.confirmed.clear();
    for (const k of savedConfirmed) S.confirmed.add(k);
    S.provenance = prov;
    const sp = S.spec;
    select(
      S.groups.find((g) => g.id === savedLayerId)
      || S.groups.find((g) => g.id === sp.defaultGroup)
      || S.groups[S.groups.length - 1]
    );
    renderTemplateChips();
    showToast('已切换为 OpenCASCADE 高精度实时模型');
    return true;
  } catch (err) {
    setSessionCadKernel('manifold');
    showToast('切换高精度失败，已保持轻量极速版');
    console.error(err);
    return false;
  } finally {
    hideBusy(bt);
    upgradingCad = false;
    const upgBtn = document.getElementById('upgradeOcct');
    if (upgBtn) upgBtn.disabled = false;
  }
}

window.addEventListener('teardown:upgrade-cad', () => {
  upgradeCurrentBlueprintToHighPrecision();
});

export function renderTemplateChips() {
  const host = document.getElementById('templateList');
  if (!host) return;
  const catShort = { keyboard: '键盘', mouse: '鼠标', headphone: '耳机' };
  const varShort = { tkl: 'TKL', '60': '60%', sym: '对称', ergo: '人体工学', over: '头戴', tws: '真无线', in: '有线入耳' };
  let html = '<div class="tgroup-head">旗舰精模</div>';
  for (const c of CATEGORIES) {
    for (const v of c.variants) {
      const on = S.template === v.id ? ' on' : '';
      const dis = c.ready && v.ready ? '' : ' disabled';
      html += `<button type="button" class="tchip${on}" data-t="${v.id}"${dis}>${catShort[c.id] || c.name} ${varShort[v.id] || v.name}</button>`;
    }
  }
  html += '<div class="tgroup-head">科普蓝图（全品类装配引擎）</div>';
  for (const item of BLUEPRINT_PRESET_LIST) {
    const on = S.template === `bp:${item.id}` ? ' on' : '';
    html += `<button type="button" class="tchip${on}" data-bp="${item.id}">${item.short}</button>`;
  }
  host.innerHTML = html;

  const closePopover = () => {
    const tf = document.getElementById('templateField');
    if (tf) tf.hidden = true;
    if (tplToggle) tplToggle.classList.remove('on');
  };

  host.querySelectorAll('.tchip[data-t]').forEach((b) => {
    b.onclick = async () => {
      const t = b.dataset.t;
      if (!TEMPLATES[t] || b.disabled) return;
      const revision = ++importRevision;
      importCtx = null;
      renderWizard();
      closePopover();
      if (S.focus) resetFocusState();
      const sp0 = templateSpec(t);
      const bt = showBusy(`正在载入「${sp0.categoryName} · ${sp0.variantName}」，请稍候…`);
      try {
        await ensureTemplateReady(t);
        if (revision !== importRevision) return;
        buildAll(t, S.accent || '#dfe7f2');
        buildLabels();
        applyExplode();
        const sp = templateSpec(t);
        S.confirmed.clear();
        S.provenance = { source: 'template', input: `${sp.categoryName} · ${sp.variantName}`, model: '', colorObserved: false };
        select(S.groups.find((g) => g.id === sp.defaultGroup) || S.groups[S.groups.length - 1]);
        setAnalysisThumb(null);
        analysisEl.innerHTML = `已载入精模 <em>${sp.categoryName} · ${sp.variantName}</em><br/><span style="color:var(--dim2)">旗舰精模 · 直接载入</span>`;
        renderTemplateChips();
      } catch (err) {
        if (revision === importRevision) analysisEl.textContent = '模板构建失败：' + err.message;
      } finally {
        hideBusy(bt);
      }
    };
  });

  host.querySelectorAll('.tchip[data-bp]').forEach((b) => {
    b.onclick = async () => {
      const preset = findPresetBlueprint(b.dataset.bp);
      if (!preset) return;
      const revision = ++importRevision;
      importCtx = null;
      renderWizard();
      closePopover();
      const useCad = hasGlbAsset(preset.id);
      const defaultAccent = useCad ? '#dfe7f2' : preset.accent;
      const loaded = await loadBlueprintIntoScene(preset, defaultAccent, {
        source: 'blueprint',
        input: preset.name,
        model: useCad ? 'cad-glb' : 'preset-blueprint',
        colorObserved: false,
      }, () => revision !== importRevision);
      if (!loaded || revision !== importRevision) return;
      setAnalysisThumb(null);
      analysisEl.innerHTML = `已载入科普蓝图 <em>${escapeHtml(preset.name)}</em><br/><span style="color:var(--dim2)">${useCad ? 'OpenCASCADE CAD 精模' : '通用装配引擎'} · ${S.groups.length} 层结构</span>`;
    };
  });
}

export function renderWizard() {
  const field = document.getElementById('wizardField');
  const host = document.getElementById('wizard');
  if (!field || !host) return;
  if (!importCtx || importCtx.built) {
    field.hidden = true;
    host.innerHTML = '';
    return;
  }
  field.hidden = false;
  const cat = findCategory(importCtx.catId);
  const v = findVariant(importCtx.catId, importCtx.varId);
  const vis = importCtx.vision;
  const ready = importCtx.mode === 'blueprint'
    ? !!(importCtx.presetBlueprint || importCtx.objectName)
    : !!(cat && cat.ready && v && v.ready);
  const recognized = hasRecognizedMatch(importCtx);
  const rejected = isNonDeviceRejected(importCtx);
  const color = resolvedColor(importCtx);
  const isCadPreset = !!(importCtx.mode === 'blueprint' && importCtx.presetBlueprint && hasGlbAsset(importCtx.presetBlueprint.id));
  const note = isCadPreset
    ? '内部结构基于 OpenCASCADE CAD 精模与硬件原理科普库构建，供学习参考。'
    : (importCtx.mode === 'blueprint'
      ? '内部结构由 AI 结构蓝图与通用零件引擎推演生成，用于硬件原理科普参考。'
      : (importCtx.source === 'text'
        ? '文字只用于匹配现有模板；内部结构为参数化模板推断，不是真实设备还原。'
        : '照片只用于品类与主色；内部结构为参数化模板推断，不是扫描结果。'));

  const closeWizard = () => {
    ++importRevision;
    importCtx = null;
    hideBusy();
    renderWizard();
  };

  /* 1. 识别中：不展示全量模板列表，显示动态循环进度条告知正在处理 */
  if (importCtx.status === 'pending' && !importCtx.manualPick) {
    const pendingText = importCtx.source === 'image'
      ? '正在视觉识别照片中的设备，请稍候…'
      : '正在解析设备描述，请稍候…';
    host.innerHTML = `
      <div class="wstatus">${pendingText}</div>
      <div class="indet-track" role="progressbar" aria-label="正在识别"><div class="indet-bar"></div></div>
      <div class="wactions">
        <button type="button" class="btn" id="wCancel">取消</button>
      </div>
      <div class="wfoot">
        <button type="button" class="wlink" id="wManual">跳过识别，手动选择模板</button>
      </div>
    `;
    const cancelBtn = document.getElementById('wCancel');
    if (cancelBtn) cancelBtn.onclick = closeWizard;
    const manualBtn = document.getElementById('wManual');
    if (manualBtn) {
      manualBtn.onclick = () => {
        importCtx.manualPick = true;
        importCtx.mode = 'template';
        renderWizard();
      };
    }
    return;
  }

  /* 2. 明确为非机电类物品：友好拒识，不硬拆 */
  if (rejected && !importCtx.manualPick) {
    const reason = (vis && vis.notes) ? escapeHtml(vis.notes) : '该物品不属于消费电子或机电结构设备，暂不支持内部拆解。';
    host.innerHTML = `
      <div class="wconfirm-card">
        <div class="wconfirm-head">
          <span class="wconfirm-tag">暂不支持拆解</span>
        </div>
        <div class="wconfirm-title"><span>${escapeHtml(importCtx.objectName || '非机电类物品')}</span></div>
        <div class="wconfirm-notes">${reason}</div>
      </div>
      <div class="wactions">
        <button type="button" class="btn primary" id="wCancel">知道了</button>
      </div>
      <div class="wfoot">
        <button type="button" class="wlink" id="wManual">想逛逛其他设备？查看示例模板</button>
      </div>
    `;
    const cancelBtn = document.getElementById('wCancel');
    if (cancelBtn) cancelBtn.onclick = closeWizard;
    const manualBtn = document.getElementById('wManual');
    if (manualBtn) {
      manualBtn.onclick = () => {
        importCtx.manualPick = true;
        importCtx.mode = 'template';
        renderWizard();
      };
    }
    return;
  }

  /* 3. 已识别出具体设备（L1 精模 或 L2 模板外蓝图）：直接让用户确认是否拆解 */
  if (recognized && !importCtx.manualPick) {
    const isBlueprint = importCtx.mode === 'blueprint';
    const isVision = importCtx.source === 'image';
    const isLLMText = importCtx.source === 'text' && vis && !vis.error && vis.category !== 'unknown';
    const tag = isBlueprint
      ? (isCadPreset ? '科普蓝图 · CAD 精模' : (importCtx.presetBlueprint ? '科普蓝图 · 通用装配' : 'AI 结构推演拆解'))
      : (isVision ? '视觉识别结果' : (isLLMText ? '语义识别结果' : '识别结果'));
    const conf = (vis && !vis.error && Number.isFinite(vis.confidence) && vis.confidence > 0)
      ? `置信度 ${Math.round(vis.confidence * 100)}%`
      : '';
    const titleText = isBlueprint
      ? `${importCtx.objectName || importCtx.presetBlueprint?.name || '智能设备'}`
      : `${cat.name} · ${v.name}`;
    const defaultNotes = isBlueprint
      ? '模板库外设备：确认后将分析内部层级、核心元器件与科普原理'
      : '';
    const notesText = (vis && !vis.error && vis.notes) ? vis.notes : defaultNotes;
    const notesHtml = notesText ? `<div class="wconfirm-notes">${escapeHtml(notesText)}</div>` : '';
    const confirmingText = importCtx.confirmingText || '正在载入模板…';
    const bpErr = !importCtx.confirming && importCtx.blueprintError ? importCtx.blueprintError : '';
    const qText = importCtx.confirming
      ? confirmingText
      : (bpErr
        ? `云端 AI 蓝图生成失败（${bpErr}）· 为避免用无关占位模型冒充「${titleText}」，已停止替换，可重试或改选内置设备。`
        : (isBlueprint ? '是否确认分析该设备结构并拆解？' : '是否确认按此结果拆解？'));
    const okLabel = bpErr ? '重试生成蓝图' : (isBlueprint ? '确认分析并拆解' : '确认拆解');

    host.innerHTML = `
      <div class="wconfirm-card" data-cat="${isBlueprint ? 'custom' : cat.id}" data-var="${isBlueprint ? 'blueprint' : v.id}">
        <div class="wconfirm-head">
          <span class="wconfirm-tag">${tag}</span>
          ${conf ? `<span class="wconfirm-conf">${conf}</span>` : ''}
        </div>
        <div class="wconfirm-title">
          <span class="swatch" style="background:${color}"></span>
          <span>${escapeHtml(titleText)}</span>
        </div>
        ${notesHtml}
      </div>
      <div class="wconfirm-q"${bpErr ? ' style="color:#b45309;font-weight:600"' : ''}>${escapeHtml(qText)}</div>
      ${importCtx.confirming ? '<div class="indet-track" role="progressbar" aria-label="正在处理请求"><div class="indet-bar"></div></div>' : ''}
      <div class="wactions">
        <button type="button" class="btn" id="wCancel">取消</button>
        <button type="button" class="btn primary" id="wConfirm">${importCtx.confirming ? '处理中…' : okLabel}</button>
      </div>
      <div class="wfoot">
        <button type="button" class="wlink" id="wManual">${bpErr ? '改为手动选择内置精模 / 科普蓝图' : '识别不准？手动选择模板'}</button>
      </div>
      <div class="wnote">${note}</div>
    `;
    if (importCtx.confirming) {
      host.querySelectorAll('button').forEach((b) => { if (b.id !== 'wCancel') b.disabled = true; });
    }
    const cancelBtn = document.getElementById('wCancel');
    if (cancelBtn) cancelBtn.onclick = closeWizard;
    const okBtn = document.getElementById('wConfirm');
    if (okBtn) {
      okBtn.onclick = confirmImport;
      requestAnimationFrame(() => okBtn.scrollIntoView({ block: 'nearest' }));
    }
    const manualBtn = document.getElementById('wManual');
    if (manualBtn) {
      manualBtn.onclick = () => {
        importCtx.manualPick = true;
        renderWizard();
      };
    }
    return;
  }

  /* 4. 手动调整，或识别服务不可用 / 未识别出设备时的降级选择 */
  let status = '请手动选择要拆解的设备';
  if (importCtx.confirming) {
    status = importCtx.confirmingText || '正在载入模板…';
  } else if (importCtx.touched) {
    status = '已手动选择设备 · 请确认';
  } else if (importCtx.manualPick && recognized) {
    status = '手动修改模板 · 请选择精模或科普蓝图';
  } else if (importCtx.source === 'text') {
    const hint = vis && vis.error ? `（${escapeHtml(vis.error)}）` : '';
    status = `未自动匹配到设备${hint} · 可选择内置精模或科普蓝图，或配置视觉模型 Key 解锁任意新品类`;
  } else if (vis && vis.error) {
    status = `视觉识别不可用（${escapeHtml(vis.error)}）· 无法自动识别，请手动选择设备`;
  } else if (vis && !vis.error) {
    status = `未能识别为支持的机电设备（${escapeHtml(visionLabel(vis))}${vis.notes ? ' · ' + escapeHtml(vis.notes) : ''}）· 可手动选择`;
  }

  const catHtml = CATEGORIES.map((c) => {
    const on = importCtx.mode !== 'blueprint' && c.id === importCtx.catId ? ' on' : '';
    return `<button type="button" class="cat${on}" data-cat="${c.id}">${c.name}<small>旗舰精模</small></button>`;
  }).join('');
  const varHtml = (importCtx.mode !== 'blueprint' && cat) ? cat.variants.map((x) => {
    const on = x.id === importCtx.varId ? ' on' : '';
    return `<button type="button" class="var${on}" data-var="${x.id}" ${x.ready ? '' : 'disabled'}>${x.name}</button>`;
  }).join('') : '';
  const bpHtml = BLUEPRINT_PRESET_LIST.map((item) => {
    const on = importCtx.mode === 'blueprint' && importCtx.presetBlueprint?.id === item.id ? ' on' : '';
    return `<button type="button" class="var${on}" data-bpid="${item.id}">${item.short}</button>`;
  }).join('');
  const canBack = recognized && importCtx.manualPick && !importCtx.touched;

  host.innerHTML = `
    <div class="wstatus">${status}</div>
    ${importCtx.confirming ? '<div class="indet-track" role="progressbar" aria-label="正在处理请求"><div class="indet-bar"></div></div>' : ''}
    <div class="catrow">${catHtml}</div>
    ${varHtml ? `<div class="varrow">${varHtml}</div>` : ''}
    <div class="varrow">${bpHtml}</div>
    <div class="wactions">
      <button type="button" class="btn" id="${canBack ? 'wBack' : 'wCancel'}">${canBack ? '返回识别结果' : '取消'}</button>
      <button type="button" class="btn primary" id="wConfirm" ${ready ? '' : 'disabled'}>${ready ? '确认拆解' : '请先选择设备'}</button>
    </div>
    <div class="wnote">${note}</div>
  `;
  host.querySelectorAll('.cat').forEach((b) => {
    b.onclick = () => {
      importCtx.mode = 'template';
      importCtx.presetBlueprint = null;
      importCtx.catId = b.dataset.cat;
      const c = findCategory(importCtx.catId);
      importCtx.varId = c && c.variants[0] ? c.variants[0].id : '';
      importCtx.touched = true;
      renderWizard();
      analysisEl.innerHTML = importSummaryHtml(importCtx);
    };
  });
  host.querySelectorAll('.var[data-var]').forEach((b) => {
    b.onclick = () => {
      importCtx.mode = 'template';
      importCtx.presetBlueprint = null;
      importCtx.varId = b.dataset.var;
      importCtx.touched = true;
      renderWizard();
      analysisEl.innerHTML = importSummaryHtml(importCtx);
    };
  });
  host.querySelectorAll('.var[data-bpid]').forEach((b) => {
    b.onclick = () => {
      const preset = findPresetBlueprint(b.dataset.bpid);
      if (!preset) return;
      importCtx.mode = 'blueprint';
      importCtx.presetBlueprint = preset;
      importCtx.objectName = preset.name;
      importCtx.archetype = preset.archetype;
      importCtx.catId = '';
      importCtx.varId = '';
      importCtx.touched = true;
      renderWizard();
      analysisEl.innerHTML = importSummaryHtml(importCtx);
    };
  });
  if (importCtx.confirming) {
    host.querySelectorAll('button').forEach((b) => { if (b.id !== 'wCancel') b.disabled = true; });
  }
  const backBtn = document.getElementById('wBack');
  if (backBtn) {
    backBtn.onclick = () => {
      importCtx.manualPick = false;
      renderWizard();
    };
  }
  const cancelBtn = document.getElementById('wCancel');
  if (cancelBtn) cancelBtn.onclick = closeWizard;
  const okBtn = document.getElementById('wConfirm');
  if (okBtn) {
    okBtn.onclick = confirmImport;
    requestAnimationFrame(() => okBtn.scrollIntoView({ block: 'nearest' }));
  }
}

export async function confirmImport() {
  const ctx = importCtx;
  if (!ctx || ctx.confirming || ctx.built) return;

  /* 路径 A：L2 模板外科普蓝图拆解（基准蓝图秒开，任意新设备实时调用 AI 蓝图生成） */
  if (ctx.mode === 'blueprint') {
    const color = resolvedColor(ctx);
    ctx.confirming = true;
    ctx.blueprintError = '';
    ctx.confirmingText = ctx.presetBlueprint
      ? `正在装配「${ctx.presetBlueprint.name}」科普拆解模型…`
      : `正在通过 AI 分析「${ctx.objectName || '该设备'}」内部结构并装配…`;
    renderWizard();
    try {
      let bp = ctx.presetBlueprint;
      let modelUsed = 'preset-blueprint';
      if (!bp) {
        const res = await generateBlueprint({
          objectName: ctx.objectName,
          text: ctx.text || '',
          image: ctx.dataUrl || '',
          archetype: ctx.archetype || 'slab',
          color,
        });
        if (importCtx !== ctx) return;
        if (res && !res.error && res.blueprint && Array.isArray(res.blueprint.layers) && res.blueprint.layers.length) {
          bp = res.blueprint;
          modelUsed = res.model || 'ai-blueprint';
        } else {
          const fallbackPreset = matchPresetBlueprintText(ctx.objectName || ctx.text || '');
          const offlineRt = !fallbackPreset ? findOfflineRealtimeBlueprint(ctx.objectName || ctx.text || '') : null;
          if (fallbackPreset) {
            bp = fallbackPreset.blueprint;
          } else if (offlineRt) {
            bp = offlineRt;
            modelUsed = 'offline-realtime-cad';
            showToast(`AI 服务繁忙，已切换本地实时 CAD 装配「${bp.name}」`);
          } else {
            ctx.confirming = false;
            ctx.confirmingText = '';
            ctx.blueprintError = (res && res.error) ? res.error : 'AI 蓝图生成超时';
            renderWizard();
            return;
          }
        }
      }
      if (importCtx !== ctx) return;
      const hasColorInput = ctx.source === 'image'
        || !!(ctx.vision && !ctx.vision.error && ctx.vision.color)
        || !!(ctx.match && ctx.match.color)
        || !!extractTextColor(ctx.text || '');
      const useCad = !forceProcedural() && hasGlbAsset(bp.id);
      const bpAccent = (useCad && !hasColorInput) ? '#dfe7f2' : color;
      if (!useCad) {
        ctx.confirmingText = `正在运行实时布尔 CAD 建模「${bp.name}」…`;
        renderWizard();
      }
      const loaded = await loadBlueprintIntoScene(bp, bpAccent, {
        source: ctx.source,
        input: ctx.source === 'text' ? ctx.text : `${ctx.local.w}×${ctx.local.h} 照片`,
        model: useCad ? 'cad-glb' : modelUsed,
        colorObserved: hasColorInput,
      }, () => importCtx !== ctx);
      if (!loaded || importCtx !== ctx) return;
      const isRtCad = S.blueprint && (S.blueprint._cadKernel === 'manifold' || S.blueprint._cadKernel === 'opencascade');
      const modeText = useCad
        ? '科普蓝图 · OpenCASCADE CAD 精模'
        : (isRtCad
          ? `实时布尔 CAD（${S.blueprint._cadKernel === 'opencascade' ? 'OpenCASCADE.js' : 'Manifold WASM'}）`
          : (modelUsed === 'preset-blueprint' ? '科普蓝图 · 通用装配' : 'AI 实时结构推演'));
      analysisEl.innerHTML = [
        `设备 <em>${escapeHtml(bp.name)}</em>`,
        `模式 <em>${modeText}</em>`,
        `主色 <span class="swatch" style="background:${bpAccent}"></span><em>${bpAccent}</em>`,
        '<span style="color:var(--dim2)">点击任意层或零件查看科普原理</span>',
      ].join('<br/>');
      ctx.built = true;
      renderWizard();
    } catch (err) {
      if (importCtx !== ctx) return;
      ctx.confirming = false;
      ctx.confirmingText = '';
      renderWizard();
      analysisEl.textContent = '结构分析失败：' + err.message;
      console.error(err);
    }
    return;
  }

  /* 路径 B：L1 旗舰精模（键盘 / 鼠标 / 耳机） */
  const cat = findCategory(ctx.catId);
  const v = findVariant(ctx.catId, ctx.varId);
  if (!cat || !cat.ready || !v || !v.ready) return;
  ctx.confirming = true;
  ctx.confirmingText = '正在载入旗舰精模…';
  if (ctx.status === 'pending') {
    ctx.status = 'done';
    ctx.vision = { error: '未等待识别完成' };
  }
  renderWizard();
  if (S.focus) resetFocusState();
  const color = resolvedColor(ctx);
  try {
    if (v.id !== 'tkl' && v.id !== '60') analysisEl.textContent = '加载高精度 CAD 资产…';
    await ensureTemplateReady(v.id);
    if (importCtx !== ctx) return;
    buildAll(v.id, color);
    buildLabels();
    applyExplode();
    S.confirmed.clear();
    S.provenance = {
      source: ctx.source,
      input: ctx.source === 'text' ? ctx.text : `${ctx.local.w}×${ctx.local.h} 照片`,
      model: (ctx.vision && !ctx.vision.error && ctx.vision.model) ? ctx.vision.model : '',
      colorObserved: ctx.source === 'image' || !!(ctx.match && ctx.match.color) || !!(ctx.vision && !ctx.vision.error && ctx.vision.color),
    };
    const spec = templateSpec(v.id);
    select(S.groups.find((g) => g.id === spec.defaultGroup) || S.groups[S.groups.length - 1]);
    const sourceLine = ctx.source === 'text'
      ? (ctx.touched
        ? '语义解析 <em>手动调整</em>'
        : (ctx.vision && !ctx.vision.error && ctx.vision.category !== 'unknown'
          ? `大模型语义 <em>${escapeHtml(visionLabel(ctx.vision))}</em>`
          : `关键词匹配 <em>${escapeHtml(ctx.match.keyword)}</em>`))
      : (ctx.vision && !ctx.vision.error && !ctx.touched
        ? `视觉识别 <em>${escapeHtml(visionLabel(ctx.vision))}</em>`
        : '识别 <em>手动选择</em>');
    const inputLine = ctx.source === 'text'
      ? `输入 <em>${escapeHtml(ctx.text)}</em>`
      : `原图 <em>${ctx.local.w} × ${ctx.local.h}</em> px · 长宽比 ${ctx.local.aspect.toFixed(2)}`;
    analysisEl.innerHTML = [
      `品类 <em>${cat.name} · ${v.name}</em>`,
      sourceLine,
      inputLine,
      `主色 <span class="swatch" style="background:${color}"></span><em>${color}</em>`,
      `<span style="color:var(--dim2)">${(v.id !== 'tkl' && v.id !== '60') ? 'CAD GLB 资产 · ' : '参数化模板 · '}内部结构为模板推断</span>`,
    ].join('<br/>');
    ctx.built = true;
    renderWizard();
  } catch (err) {
    if (importCtx !== ctx) return;
    ctx.confirming = false;
    ctx.confirmingText = '';
    renderWizard();
    analysisEl.textContent = '模板构建失败：' + err.message;
    console.error(err);
  }
}

export async function startTextImport(text) {
  ++importRevision;
  const clean = String(text || '').trim();
  const match = matchTemplateText(clean);
  const presetMatch = !match.matched ? matchPresetBlueprintText(clean) : null;
  const localColor = match.color || extractTextColor(clean);

  // 本地明确识别为非机电物体（如“一只猫”“一杯奶茶”），直接友好拒识
  if (!match.matched && !presetMatch && NON_DEVICE_RE.test(clean.replace(/拆开|拆解|内部结构|看看/g, '').trim())) {
    importCtx = {
      source: 'text', text: clean, match, local: null,
      vision: { category: 'unknown', disassemblable: false, notes: '非机电类物品，暂不支持内部结构拆解' },
      color: '#dfe7f2', status: 'done', built: false, mode: 'template',
      catId: '', varId: '', objectName: clean, disassemblable: false,
      presetBlueprint: null, touched: false, manualPick: false,
    };
    setAnalysisThumb(null);
    renderWizard();
    analysisEl.innerHTML = importSummaryHtml(importCtx);
    return;
  }

  const needLLM = !presetMatch && (!match.matched || !match.explicitVariant);
  importCtx = {
    source: 'text', text: clean, match, local: null, vision: null,
    color: localColor || (presetMatch ? presetMatch.blueprint.accent : (S.accent || '#dfe7f2')),
    status: needLLM ? 'pending' : 'done',
    built: false,
    mode: presetMatch ? 'blueprint' : 'template',
    catId: match.matched ? match.category : '',
    varId: match.matched ? match.variant : '',
    objectName: presetMatch ? presetMatch.name : '',
    archetype: presetMatch ? presetMatch.blueprint.archetype : 'slab',
    presetBlueprint: presetMatch ? presetMatch.blueprint : null,
    disassemblable: true,
    touched: false,
    manualPick: false,
  };
  const ctx = importCtx;
  const templateField = document.getElementById('templateField');
  if (templateField) templateField.hidden = true;
  if (tplToggle) tplToggle.classList.remove('on');
  setAnalysisThumb(null);
  renderWizard();
  analysisEl.innerHTML = importSummaryHtml(ctx);

  if (!needLLM) return;

  const health = await visionHealth(undefined, { fresh: true });
  if (importCtx !== ctx || ctx.confirming || ctx.built) return;
  if (!health || !health.ok || !health.configured) {
    const offlineRt = !ctx.touched ? findOfflineRealtimeBlueprint(clean) : null;
    if (offlineRt) {
      ctx.mode = 'blueprint';
      ctx.objectName = offlineRt.name;
      ctx.archetype = offlineRt.archetype;
      ctx.presetBlueprint = offlineRt;
      ctx.catId = '';
      ctx.varId = '';
      ctx.vision = { category: 'custom', variant: 'blueprint', objectName: offlineRt.name, archetype: offlineRt.archetype, disassemblable: true, confidence: 0.92, notes: '本地实时 CAD 蓝图' };
    } else {
      ctx.vision = { error: health && health.ok ? '未配置模型 Key' : '语义服务未连接' };
    }
    ctx.status = 'done';
    renderWizard();
    analysisEl.innerHTML = importSummaryHtml(ctx);
    return;
  }

  const res = await parseTextIntent(clean);
  if (importCtx !== ctx || ctx.confirming || ctx.built) return;
  ctx.vision = res;
  ctx.status = 'done';
  if (!res.error && !ctx.touched) {
    if (res.disassemblable === false) {
      ctx.disassemblable = false;
      ctx.objectName = res.objectName || clean;
    } else if (res.category === 'custom') {
      ctx.mode = 'blueprint';
      ctx.objectName = res.objectName || clean;
      ctx.archetype = res.archetype || 'slab';
      const pHit = matchPresetBlueprintText(ctx.objectName);
      ctx.presetBlueprint = pHit ? pHit.blueprint : null;
      ctx.catId = '';
      ctx.varId = '';
    } else if (res.category !== 'unknown') {
      const cat = findCategory(res.category);
      if (cat) {
        ctx.mode = 'template';
        ctx.catId = cat.id;
        const vv = findVariant(cat.id, res.variant);
        ctx.varId = vv ? vv.id : (cat.variants[0] ? cat.variants[0].id : '');
      }
    }
    if (res.color && /^#[0-9a-f]{6}$/i.test(res.color)) ctx.color = res.color;
  }
  renderWizard();
  analysisEl.innerHTML = importSummaryHtml(ctx);
}

export async function handleFile(f) {
  if (!f || !f.type || !f.type.startsWith('image/')) {
    ++importRevision;
    importCtx = null;
    renderWizard();
    setAnalysisThumb(null);
    analysisEl.textContent = '请选择图片文件（jpg / png 等）';
    const wf = document.getElementById('wizardField');
    if (wf) wf.hidden = false;
    return;
  }
  const revision = ++importRevision;
  importCtx = null;
  renderWizard();
  setAnalysisThumb(null);
  const templateField = document.getElementById('templateField');
  if (templateField) templateField.hidden = true;
  if (tplToggle) tplToggle.classList.remove('on');
  analysisEl.textContent = '分析中…';
  const decodeBusy = showBusy('正在读取并分析照片，请稍候…');
  let local;
  try {
    local = await analyze(f);
  } catch {
    hideBusy(decodeBusy);
    if (revision !== importRevision) return;
    analysisEl.textContent = '这张图读不出来，换一张试试';
    const wf = document.getElementById('wizardField');
    if (wf) wf.hidden = false;
    return;
  }
  if (revision !== importRevision) { hideBusy(decodeBusy); return; }
  let dataUrl = null;
  try {
    dataUrl = await imageToDataURL(f);
  } catch {}
  hideBusy(decodeBusy);
  if (revision !== importRevision) return;
  importCtx = {
    source: 'image', local, dataUrl, vision: null, status: 'pending', built: false,
    mode: 'template',
    catId: '',
    varId: '',
    objectName: '',
    archetype: 'slab',
    presetBlueprint: null,
    disassemblable: true,
    touched: false,
    manualPick: false,
  };
  const ctx = importCtx;
  setAnalysisThumb(dataUrl);
  renderWizard();
  analysisEl.innerHTML = importSummaryHtml(ctx);

  if (!dataUrl) {
    ctx.vision = { error: '图片解码失败' };
    ctx.status = 'done';
    if (importCtx === ctx) { renderWizard(); analysisEl.innerHTML = importSummaryHtml(ctx); }
    return;
  }
  const health = await visionHealth(undefined, { fresh: true });
  if (importCtx !== ctx || ctx.confirming || ctx.built) return;
  if (!health || !health.ok || !health.configured) {
    ctx.vision = { error: health && health.ok ? '未配置模型 Key' : '识别服务未连接' };
    ctx.status = 'done';
    renderWizard();
    analysisEl.innerHTML = importSummaryHtml(ctx);
    return;
  }
  const v = await recognizeImage(dataUrl);
  if (importCtx !== ctx || ctx.confirming || ctx.built) return;
  ctx.vision = v;
  ctx.status = 'done';
  if (!v.error && !ctx.touched) {
    if (v.disassemblable === false) {
      ctx.disassemblable = false;
      ctx.objectName = v.objectName || '非机电类物品';
    } else if (v.category === 'custom') {
      ctx.mode = 'blueprint';
      ctx.objectName = v.objectName || '电子设备';
      ctx.archetype = v.archetype || 'slab';
      const pHit = matchPresetBlueprintText(ctx.objectName);
      ctx.presetBlueprint = pHit ? pHit.blueprint : null;
      ctx.catId = '';
      ctx.varId = '';
    } else {
      const cat = findCategory(v.category);
      ctx.mode = 'template';
      ctx.catId = cat ? cat.id : '';
      const vv = cat ? findVariant(cat.id, v.variant) : null;
      ctx.varId = vv ? vv.id : (cat && cat.variants[0] ? cat.variants[0].id : '');
    }
  }
  renderWizard();
  analysisEl.innerHTML = importSummaryHtml(ctx);
}

/* ---------------- 12. L2 科普蓝图追问 / 局部微调 ---------------- */

function applyLocalRefinePatch(bp, instruction) {
  const next = JSON.parse(JSON.stringify(bp));
  let changed = false;
  let structural = false;
  const newColor = extractTextColor(instruction);
  if (newColor) {
    next.accent = newColor;
    changed = true;
  }
  if (/三摄|3摄/.test(instruction)) {
    for (const L of next.layers) {
      for (const P of L.parts) {
        if (P.kind === 'camera_island') { P.opts = { ...(P.opts || {}), lenses: 3 }; changed = true; structural = true; }
      }
    }
  } else if (/双摄|2摄/.test(instruction)) {
    for (const L of next.layers) {
      for (const P of L.parts) {
        if (P.kind === 'camera_island') { P.opts = { ...(P.opts || {}), lenses: 2 }; changed = true; structural = true; }
      }
    }
  } else if (/单摄|1摄/.test(instruction)) {
    for (const L of next.layers) {
      for (const P of L.parts) {
        if (P.kind === 'camera_island') { P.opts = { ...(P.opts || {}), lenses: 1 }; changed = true; structural = true; }
      }
    }
  }
  if (/散热|铜管/.test(instruction)) {
    const mid = next.layers[Math.floor(next.layers.length / 2)];
    if (mid && !mid.parts.some((p) => p.kind === 'cooling_frame' && p.opts?.style === 'heatpipe')) {
      mid.parts.push({
        name: '加装铜管散热模块',
        kind: 'cooling_frame',
        pos: [0, 0, 1],
        size: [next.dimensions.w * 0.65, next.dimensions.h * 0.55, 1.5],
        color: '#8894a3',
        mat: 1,
        opts: { style: 'heatpipe' },
        edu: {
          tag: '散热结构',
          role: '根据微调新增的铜管均热模块，增强高负载导热能力',
          principle: '内部相变工质将核心芯片热量快速导流至整机散出',
          material: '紫铜热管 + 铝合金均热底板',
          tip: '高性能电子设备普遍采用铜管或 VC 均热板防止降频',
        },
      });
      changed = true;
      structural = true;
    }
  }
  if (/无线充|线圈/.test(instruction)) {
    const back = next.layers[0];
    if (back && !back.parts.some((p) => p.kind === 'coil_wireless')) {
      back.parts.push({
        name: '新增无线充电线圈',
        kind: 'coil_wireless',
        pos: [0, 0, -Math.max(1.5, next.dimensions.d * 0.2)],
        size: [Math.min(46, next.dimensions.w * 0.62), Math.min(46, next.dimensions.h * 0.42), 1.2],
        color: '#c8763e',
        mat: 6,
        edu: {
          tag: '无线感应',
          role: '新增的电磁感应无线充电铜线圈',
          principle: '通过交变磁场感应产生充电电流，背面铁氧体隔磁片减少能量损耗',
          material: '高纯度漆包铜绕组 + 铁氧体隔磁片',
          tip: '无线充电时需避免在背壳贴金属贴片',
        },
      });
      changed = true;
      structural = true;
    }
  }
  if (!changed) return null;
  if (structural) next._refined = true;
  return { blueprint: next, color: newColor || next.accent };
}

const refineForm = document.getElementById('refineForm');
const refineInput = document.getElementById('refineInput');
const refineBtn = document.getElementById('refineBtn');
const refineMsg = document.getElementById('refineMsg');
const refineProg = document.getElementById('refineProg');

function isColorOnlyInstruction(instruction) {
  const col = extractTextColor(instruction);
  if (!col) return false;
  return !/摄|镜头|散热|铜管|无线充|线圈|增加|加上|加装|新增|去掉|删除|移除|替换|屏幕|电池|主板|马达|键|风扇|滤网|电机|传感器|双|三|单/.test(instruction);
}

function cleanBlueprintForApi(bp) {
  const copy = JSON.parse(JSON.stringify(bp));
  delete copy._refined;
  delete copy._keepRefineMsg;
  delete copy._cadKernel;
  delete copy._cadStats;
  return copy;
}

if (refineForm && refineInput) {
  refineForm.onsubmit = async (e) => {
    e.preventDefault();
    const instruction = refineInput.value.trim();
    if (!instruction || !S.blueprint) return;
    const revision = ++importRevision;
    const baseBp = S.blueprint;
    const baseProv = S.provenance;
    if (refineBtn) refineBtn.disabled = true;
    if (refineInput) refineInput.disabled = true;
    if (refineProg) refineProg.hidden = false;
    if (refineMsg) refineMsg.textContent = '正在更新结构蓝图，请稍候…';
    try {
      const color = extractTextColor(instruction) || S.accent;
      // 纯改色微调在 CAD 精模上直接保留高精度模型即时换色，不降级为参数盒
      if (isColorOnlyInstruction(instruction) && hasGlbAsset(baseBp.id) && !baseBp._refined) {
        const tinted = JSON.parse(JSON.stringify(baseBp));
        tinted.accent = color;
        tinted._keepRefineMsg = true;
        const loaded = await loadBlueprintIntoScene(tinted, color, {
          ...baseProv,
          input: `${baseBp.name}（${instruction}）`,
          colorObserved: true,
        }, () => revision !== importRevision);
        if (!loaded || revision !== importRevision) return;
        refineInput.value = '';
        if (refineMsg) refineMsg.textContent = '已保留 CAD 精模并即时更新配色';
        return;
      }
      const health = await visionHealth(1200);
      if (revision !== importRevision) return;
      if (health && health.ok && health.configured) {
        const res = await generateBlueprint({ refineFrom: cleanBlueprintForApi(baseBp), instruction, color });
        if (revision !== importRevision) return;
        if (res && !res.error && res.blueprint && Array.isArray(res.blueprint.layers) && res.blueprint.layers.length) {
          res.blueprint._refined = true;
          res.blueprint._keepRefineMsg = true;
          const loaded = await loadBlueprintIntoScene(res.blueprint, color, {
            ...baseProv,
            input: `${baseBp.name}（${instruction}）`,
          }, () => revision !== importRevision);
          if (!loaded || revision !== importRevision) return;
          refineInput.value = '';
          if (refineMsg) refineMsg.textContent = '已按要求更新 3D 结构';
          return;
        }
      }
      if (revision !== importRevision) return;
      const patched = applyLocalRefinePatch(baseBp, instruction);
      if (patched) {
        patched.blueprint._keepRefineMsg = true;
        const loaded = await loadBlueprintIntoScene(patched.blueprint, patched.color, {
          ...baseProv,
          input: `${baseBp.name}（${instruction}）`,
        }, () => revision !== importRevision);
        if (!loaded || revision !== importRevision) return;
        refineInput.value = '';
        if (refineMsg) refineMsg.textContent = '已在本地即时更新结构';
      } else if (refineMsg) {
        refineMsg.textContent = '复杂结构改写需连接 AI 服务（离线支持改色、单/双/三摄、加散热铜管、加无线充）';
      }
    } finally {
      if (refineBtn) refineBtn.disabled = false;
      if (refineInput) refineInput.disabled = false;
      if (refineProg) refineProg.hidden = true;
    }
  };
}
