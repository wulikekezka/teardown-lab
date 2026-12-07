/* 五阶段实时 CAD 几何与功能合理性多层审查管线：
 * - Pass 1：品类功能解剖完整性审查（检查扫地机是否缺轮子/滚刷/边刷/防撞条/尘盒/雷达、路由器是否缺天线、音箱是否缺喇叭、风扇是否缺扇叶等，缺则按真实比例自动补全）
 * - Pass 2：编译前拓扑与装配约束预检（0% 外壳接缝闭合、附属件贴合、零件朝向纠偏、内件防穿壳与同层防重叠、爆炸层序防穿插）
 * - Pass 3：单件编译期网格有效性校验（防 NaN、防布尔切空、防轴向坍缩或异常膨胀，异常自动回退重算）
 * - Pass 4：整机编译后真实几何终检（实测三角面主壳闭合度 + 基于真实 85% 爆炸包络校准 viewDist）
 * - Pass 5：科普完整性与装配密度终审（补全缺失的四维科普词条，输出完整 5 轮审查报告） */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function axisIndexOf(axis) {
  return axis === 'x' ? 0 : (axis === 'z' ? 2 : 1);
}

function partVolume(p) {
  const s = p.size || [1, 1, 1];
  return Math.max(1e-3, Math.abs(s[0] * s[1] * s[2]));
}

function partSpan(p, ax) {
  const c = p.pos[ax];
  const h = p.size[ax] * 0.5;
  return [c - h, c + h];
}

function isExternalAppendage(part) {
  if (!part) return false;
  if (part.opts && part.opts.externalFeature) return true;
  return /轮|脚轮|滚刷|边刷|防撞|缓冲|天线|把手|提手|支架|脚垫|雷达|机翼|主翼|尾翼|安定面|螺旋桨|桨叶|起落架|云台|机臂|旋翼/.test(String(part.name || ''));
}

function isMainEnclosurePart(part) {
  return !!(part && typeof part.kind === 'string' && part.kind.startsWith('shell_') && !isExternalAppendage(part));
}

function syncPrimaryCadOpSize(part, ax, newSizeVal) {
  if (!Array.isArray(part.cadOps) || !part.cadOps.length) return;
  const firstAdd = part.cadOps.find((op) => !op.op || op.op === 'add');
  if (firstAdd && Array.isArray(firstAdd.size) && firstAdd.size.length === 3) {
    firstAdd.size[ax] = +newSizeVal.toFixed(2);
  }
}

/* ---------------- Pass 1：品类功能解剖完整性审查（补齐缺失的关键机械/功能特征件） ---------------- */
export function auditFunctionalAnatomy(bp) {
  const fixes = [];
  if (!bp || !Array.isArray(bp.layers) || !bp.layers.length) return { passes: 1, fixes };
  const allParts = () => bp.layers.flatMap((l) => l.parts || []);
  const hasMatch = (re, kinds = []) => allParts().some(
    (p) => re.test(String(p.name || '')) || (kinds.length && kinds.includes(p.kind))
  );
  const dims = bp.dimensions || { w: 120, h: 60, d: 120 };
  const nameAll = `${bp.name || ''} ${bp.subtitle || ''}`;

  const findOuterLayer = (pickHigh = false) => {
    const outers = bp.layers.filter((l) => l.outer && l.visibleAtRest);
    if (!outers.length) return bp.layers[pickHigh ? bp.layers.length - 1 : 0];
    return outers[pickHigh ? outers.length - 1 : 0];
  };
  const findInnerLayer = (idx = 0) => {
    const inners = bp.layers.filter((l) => !l.outer);
    if (inners.length) return inners[Math.min(idx, inners.length - 1)];
    return bp.layers[Math.floor(bp.layers.length / 2)];
  };

  /* 1. 扫地机器人 / 吸尘机器人：必须具备左右驱动轮、万向轮、滚刷、防撞缓冲条、激光雷达与尘盒 */
  if (/扫地机器人|扫地机|吸尘机器人/i.test(nameAll)) {
    const R = Math.min(dims.w, dims.d) * 0.5;
    const botLayer = findOuterLayer(false);
    const topLayer = findOuterLayer(true);
    const midLayer = findInnerLayer(0);
    const botY = -(dims.h * 0.34);

    if (!hasMatch(/驱动轮|主轮|轮子/)) {
      const wheelD = clamp(dims.h * 0.86, 30, 46);
      const wheelW = clamp(R * 0.22, 14, 20);
      const xOff = +(R * 0.74).toFixed(1);
      for (const [side, sx] of [['左侧越野驱动轮', -1], ['右侧越野驱动轮', 1]]) {
        botLayer.parts.push({
          name: side,
          kind: 'module_box',
          pos: [sx * xOff, +(botY + 2).toFixed(1), 4],
          size: [wheelW, wheelD, wheelD],
          color: '#1f252e',
          mat: 0,
          opts: { externalFeature: true },
          cadOps: [
            { op: 'add', shape: 'cylinder', axis: 'x', size: [wheelW, wheelD, wheelD] },
            { op: 'cut', shape: 'cylinder', axis: 'x', pos: [sx * (wheelW * 0.34), 0, 0], size: [wheelW * 0.42, wheelD * 0.62, wheelD * 0.62] },
            { op: 'add', shape: 'cylinder', axis: 'x', pos: [sx * (wheelW * 0.22), 0, 0], size: [wheelW * 0.55, wheelD * 0.32, wheelD * 0.32] },
          ],
          edu: {
            tag: '行走驱动',
            role: '提供左右差速转向与高达 20mm 门槛越障驱动力',
            principle: '内置减速齿轮箱与弹性悬挂弹簧，通过左右轮速差实现原地 360° 灵活转向',
            material: '高摩擦防滑橡胶胎面 + POM 齿轮箱',
            tip: '悬挂行程让扫地机跨越推拉门滑轨或地毯边缘时保持贴地抓地力',
          },
        });
      }
      fixes.push('anatomy_inject:drive_wheels(L+R)');
    }

    if (!hasMatch(/万向轮|导向轮|脚轮/)) {
      botLayer.parts.push({
        name: '前部万向导向轮',
        kind: 'module_box',
        pos: [0, +(botY - 6).toFixed(1), +(R * 0.74).toFixed(1)],
        size: [20, 18, 20],
        color: '#2d3642',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [
          { op: 'add', shape: 'cylinder', axis: 'x', size: [10, 16, 16] },
          { op: 'add', shape: 'cylinder', axis: 'y', pos: [0, 7, 0], size: [20, 8, 20] },
        ],
        edu: {
          tag: '转向支撑',
          role: '与左右驱动轮构成三点稳固支撑并实现全向顺滑导向',
          principle: '黑白双色滚轮配合红外光电码盘，还能实时检测机身是否被卡困打滑',
          material: '耐磨尼龙轮体 + 不锈钢轮轴',
          tip: '万向轮轴心最易缠绕长发，可向上拔出定期清理',
        },
      });
      fixes.push('anatomy_inject:front_caster');
    }

    if (!hasMatch(/滚刷|主刷/)) {
      botLayer.parts.push({
        name: 'V 型胶毛主滚刷',
        kind: 'module_box',
        pos: [0, +(botY - 1).toFixed(1), +(R * 0.22).toFixed(1)],
        size: [+(R * 1.04).toFixed(1), 20, 20],
        color: '#c96238',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [
          { op: 'add', shape: 'cylinder', axis: 'x', size: [+(R * 1.04).toFixed(1), 19, 19] },
          { op: 'add', shape: 'cylinder', axis: 'x', size: [+(R * 1.12).toFixed(1), 9, 9] },
        ],
        edu: {
          tag: '核心清扫',
          role: '高速逆向旋转拍打地面与地毯缝隙，将颗粒垃圾扫入吸口',
          principle: '独立直流减速电机通过皮带驱动 V 型胶条与尼龙刷毛向中心聚拢灰尘',
          material: '软质硅胶刮条 + 耐磨尼龙刷丝',
          tip: '胶毛一体刷兼顾地板静默清扫与地毯深层拍打除灰',
        },
      });
      fixes.push('anatomy_inject:main_roller_brush');
    }

    if (!hasMatch(/边刷/)) {
      const bx = +(R * 0.68).toFixed(1);
      const bz = +(R * 0.62).toFixed(1);
      for (const [side, sx] of [['左侧旋转边刷', -1], ['右侧旋转边刷', 1]]) {
        botLayer.parts.push({
          name: side,
          kind: 'module_box',
          pos: [sx * bx, +(botY - 6).toFixed(1), bz],
          size: [48, 8, 48],
          color: '#334155',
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
            role: '伸出圆盘机身边缘，把墙角与踢脚线处的灰尘拨向底部主刷',
            principle: '低转速电机恒速内旋扫入，避免转速过高将大颗粒垃圾击飞',
            material: '弹性 TPE 刷臂 + 尼龙细刷毛',
            tip: '沿墙清扫时右侧沿边传感器配合边刷可将墙缝清理干净',
          },
        });
      }
      fixes.push('anatomy_inject:side_brushes');
    }

    if (!hasMatch(/防撞|缓冲/)) {
      topLayer.parts.push({
        name: '180° 前部防撞缓冲条',
        kind: 'module_box',
        pos: [0, -1, 0],
        size: [+(dims.w + 5).toFixed(1), +(dims.h * 0.56).toFixed(1), +(dims.d + 5).toFixed(1)],
        color: '#475569',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [
          { op: 'add', shape: 'tube', axis: 'y', size: [+(dims.w + 5).toFixed(1), +(dims.h * 0.56).toFixed(1), +(dims.d + 5).toFixed(1)], wall: 4.5, openSide: 'both', bevel: 1.4 },
          { op: 'cut', shape: 'box', pos: [0, 0, -(R * 0.56)], size: [dims.w + 20, dims.h, R * 1.15] },
        ],
        edu: {
          tag: '碰撞保护',
          role: '包裹机身前半圈，缓和触碰家具冲击并触发内部碰撞微动开关',
          principle: '防撞条内侧装有回位弹簧与红外沿墙减速传感器，先减速轻触再优雅转向',
          material: '高韧性 PC 壳体 + 前端软胶防刮缓冲条',
          tip: '防撞条卡入异物时会导致机器反复后退原地打转',
        },
      });
      fixes.push('anatomy_inject:front_bumper');
    }

    if (!hasMatch(/尘盒|滤网|集尘/)) {
      midLayer.parts.push({
        name: '可拆式尘盒与 HEPA 滤网',
        kind: 'module_box',
        pos: [0, 0, -(R * 0.34)],
        size: [+(R * 1.05).toFixed(1), +(dims.h * 0.44).toFixed(1), +(R * 0.52).toFixed(1)],
        color: '#64748b',
        mat: 0,
        cadOps: [
          { op: 'add', shape: 'hollow_box', size: [+(R * 1.05).toFixed(1), +(dims.h * 0.44).toFixed(1), +(R * 0.52).toFixed(1)], wall: 2.4, openSide: 'top', r: 7, bevel: 1.0 },
          { op: 'cut', shape: 'cut_grid', axis: 'z', pos: [0, 0, -(R * 0.24)], size: [R * 0.65, dims.h * 0.24, 10], cols: 5, rows: 2, holeR: 2.0 },
        ],
        edu: {
          tag: '集尘过滤',
          role: '收集吸入的灰尘毛发并通过折叠 HEPA 滤纸拦截微米级粉尘',
          principle: '尘气分离风道将重颗粒留在盒内，细微粉尘被 E11 级滤网拦截防止二次扬尘',
          material: '半透明 AS 树脂盒体 + 聚丙烯熔喷 HEPA 滤芯',
          tip: '水洗滤网后必须完全晾干再装回，否则会发霉并损伤风机',
        },
      });
      fixes.push('anatomy_inject:dustbin_hepa');
    }

    if (!hasMatch(/雷达|激光|LDS/, ['optical_lens'])) {
      topLayer.parts.push({
        name: 'LDS 激光雷达测距塔',
        kind: 'optical_lens',
        pos: [0, +(dims.h * 0.52).toFixed(1), -(R * 0.16)],
        size: [46, 14, 46],
        color: '#334155',
        mat: 1,
        opts: { axis: 'y', style: 'sensor', externalFeature: true },
        edu: {
          tag: '激光导航',
          role: '360° 连续扫描周围墙面与家具距离，生成高精度室内平面地图',
          principle: '无刷电机带动红外激光发射与接收器高速旋转，实时输出每秒数千个测距点',
          material: '透红外光学护罩 + 精密旋转轴承 + 红外激光二极管',
          tip: '切勿按压激光雷达顶罩，以免触发防卡死保护停机',
        },
      });
      fixes.push('anatomy_inject:lidar_turret');
    }
  }

  /* 2. 无线路由器：确保具备外置天线 */
  if (/路由器|光猫|网关/i.test(nameAll) && !hasMatch(/天线/)) {
    const topLayer = findOuterLayer(true);
    const axX = +(dims.w * 0.4).toFixed(1);
    const axZ = -(dims.d * 0.38);
    for (const [label, sx] of [['左侧全向天线', -1], ['右侧全向天线', 1]]) {
      topLayer.parts.push({
        name: label,
        kind: 'module_box',
        pos: [sx * axX, +(dims.h * 1.1).toFixed(1), +axZ.toFixed(1)],
        size: [12, 86, 12],
        color: '#334155',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [{ op: 'add', shape: 'cylinder', axis: 'y', size: [11, 86, 11] }],
        edu: {
          tag: '射频收发',
          role: '将射频电路产生的高频无线电波均匀辐射至室内空间',
          principle: '内部半波偶极子振子配合同轴馈线，在 2.4GHz / 5GHz 双频段提供全向信号覆盖',
          material: '低损耗 ABS 护套 + 内部铜箔印刷振子',
          tip: '天线垂直地面摆放时，水平方向覆盖范围最均衡',
        },
      });
    }
    fixes.push('anatomy_inject:router_antennas');
  }

  /* 3. 蓝牙音箱：确保具备扬声器换能单元 */
  if (/音箱|音响/i.test(nameAll) && !hasMatch(/扬声器|喇叭|发声/, ['speaker'])) {
    const midLayer = findInnerLayer(0);
    const d = clamp(Math.min(dims.w, dims.d) * 0.72, 30, 66);
    midLayer.parts.push({
      name: '全频钕磁扬声器单元',
      kind: 'speaker',
      pos: [0, +(dims.h * 0.22).toFixed(1), 0],
      size: [d, 24, d],
      color: '#39424f',
      mat: 1,
      opts: { axis: 'y' },
      edu: {
        tag: '声学换能',
        role: '将音频电信号转化为清晰响亮的空气声波振动',
        principle: '交变电流流过音圈在钕铁硼强磁场中受力往复运动，带动纸盆振膜发声',
        material: '钕磁体 + 漆包铜音圈 + 复合振膜',
        tip: '大磁路与长冲程折环是便携音箱低频有力的关键',
      },
    });
    fixes.push('anatomy_inject:speaker_driver');
  }

  /* 4. 桌面风扇 / 电风扇：确保具备扇叶电机与支撑底座 */
  if (/风扇|电扇|循环扇/i.test(nameAll)) {
    const midLayer = findInnerLayer(0);
    const botLayer = findOuterLayer(false);
    if (!hasMatch(/扇叶|风机|叶轮/, ['motor_fan'])) {
      const fd = clamp(Math.min(dims.w, dims.h) * 0.72, 42, 110);
      midLayer.parts.push({
        name: '无刷扇叶电机总成',
        kind: 'motor_fan',
        pos: [0, +(dims.h * 0.14).toFixed(1), 0],
        size: [fd, fd, Math.min(dims.d * 0.65, 28)],
        color: '#475569',
        mat: 1,
        opts: { axis: 'z' },
        edu: {
          tag: '空气动力',
          role: '驱动多叶斜角叶轮高速旋转，形成定向稳定气流',
          principle: '无刷直流电机经霍尔换相实现低噪无级调速，弧面扇叶切割空气产生轴向推力',
          material: '无刷铜线圈电机 + 轻质 ABS 平衡叶轮',
          tip: '定期擦拭扇叶前缘积灰可明显降低风噪并提升风量',
        },
      });
      fixes.push('anatomy_inject:fan_impeller');
    }
    if (!hasMatch(/底座|支架|立柱/)) {
      botLayer.parts.push({
        name: '配重防倾倒底座',
        kind: 'module_box',
        pos: [0, -(dims.h * 0.44).toFixed(1), 0],
        size: [+(dims.w * 0.72).toFixed(1), 14, +(dims.w * 0.72).toFixed(1)],
        color: '#334155',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [{ op: 'add', shape: 'cylinder', axis: 'y', size: [+(dims.w * 0.72).toFixed(1), 14, +(dims.w * 0.72).toFixed(1)] }],
        edu: {
          tag: '稳固支撑',
          role: '降低整机重心并吸收电机运转微振，防止高档风速倾倒',
          principle: '内部嵌装金属配重块与硅胶防滑底垫，提升桌面摩擦系数',
          material: 'ABS 外壳 + 内部镀锌铁配重块',
          tip: '底盘内常同时收纳供电主控板与 Type-C 充电口',
        },
      });
      fixes.push('anatomy_inject:fan_base');
    }
  }

  /* 5. 投影仪：确保具备正面投影光学镜头与散热风机 */
  if (/投影仪|投影机/i.test(nameAll)) {
    const frontLayer = findOuterLayer(true);
    const midLayer = findInnerLayer(0);
    if (!hasMatch(/镜头|光学/, ['optical_lens'])) {
      const ld = clamp(Math.min(dims.w, dims.h) * 0.46, 26, 52);
      frontLayer.parts.push({
        name: '多组投影光学镜头',
        kind: 'optical_lens',
        pos: [-(dims.w * 0.16).toFixed(1), 0, +(dims.d * 0.44).toFixed(1)],
        size: [ld, ld, 26],
        color: '#2b323c',
        mat: 1,
        opts: { axis: 'z', style: 'sensor', externalFeature: true },
        edu: {
          tag: '光学投射',
          role: '将内部光机成像芯片上的微型画面放大投射至墙面或幕布',
          principle: '多片非球面高透光学镜片组合矫正色差与畸变，并配合步进马达实现自动对焦',
          material: '多层镀膜光学玻璃镜片 + 铝合金镜筒',
          tip: '投影镜头工作时前端亮度极高，切勿近距离直视光束',
        },
      });
      fixes.push('anatomy_inject:projector_lens');
    }
    if (!hasMatch(/散热|风扇|风机/, ['motor_fan'])) {
      midLayer.parts.push({
        name: '光机涡轮散热风扇',
        kind: 'motor_fan',
        pos: [+(dims.w * 0.22).toFixed(1), 0, 0],
        size: [46, 46, 18],
        color: '#475569',
        mat: 1,
        opts: { axis: 'z' },
        edu: {
          tag: '主动散热',
          role: '持续排出高亮度 LED / 激光光源产生的集中热量，防止光机过热降亮',
          principle: '涡轮扇叶强制抽风掠过铜管散热鳍片，形成前后贯通对流风道',
          material: '铝合金散热风道 + 静音液压轴承风机',
          tip: '投影仪四周进出风口应保留至少 15cm 散热空间',
        },
      });
      fixes.push('anatomy_inject:projector_fan');
    }
  }

  /* 6. 电动牙刷 / 剃须刀：确保具备顶部执行刷头/刀头与高频振动马达 */
  if (/电动牙刷|声波牙刷|剃须刀/i.test(nameAll)) {
    const topLayer = findOuterLayer(true);
    const midLayer = findInnerLayer(0);
    const isBrush = /牙刷/.test(nameAll);
    if (!hasMatch(/刷头|刀头|执行头/)) {
      topLayer.parts.push({
        name: isBrush ? '高频声波刷头' : '浮动精钢刀头',
        kind: 'module_box',
        pos: [0, +(dims.h * 0.56).toFixed(1), 0],
        size: isBrush ? [14, 48, 16] : [48, 22, 26],
        color: isBrush ? '#f1f5f9' : '#94a3b8',
        mat: isBrush ? 0 : 1,
        opts: { externalFeature: true },
        cadOps: isBrush
          ? [
            { op: 'add', shape: 'cylinder', axis: 'y', size: [10, 44, 10] },
            { op: 'add', shape: 'rounded_box', pos: [0, 14, 4], size: [12, 18, 8], r: 3 },
          ]
          : [{ op: 'add', shape: 'rounded_box', size: [48, 22, 26], r: 8, axis: 'y' }],
        edu: {
          tag: '清洁执行',
          role: isBrush ? '将高频机械微振传导至刷毛末端，深入齿缝洁净牙菌斑' : '贴合面部轮廓高速往复/旋转切剃须发',
          principle: isBrush ? '不锈钢金属传动轴直接耦合磁悬浮马达，每分钟震动可达 30000 次以上' : '双环薄壁精钢刀网配合自研磨内刀头，兼顾顺滑与防刮伤',
          material: isBrush ? '食品级 PP + 磨圆杜邦刷丝' : '精钢电铸刀网 + 高硬度合金内刀',
          tip: isBrush ? '建议每 3 个月更换一次刷头，避免刷毛倒伏损伤牙龈' : '干湿两用机型每次使用后可直接水洗刀头仓',
        },
      });
      fixes.push('anatomy_inject:personal_care_head');
    }
    if (!hasMatch(/马达|电机|振子/, ['motor_rumble', 'motor_fan'])) {
      midLayer.parts.push({
        name: '磁悬浮高频声波马达',
        kind: 'motor_rumble',
        pos: [0, +(dims.h * 0.16).toFixed(1), 0],
        size: [18, 34, 18],
        color: '#94a3b8',
        mat: 1,
        opts: { style: 'linear' },
        edu: {
          tag: '高频动力',
          role: '产生稳定高频往复微振并输出至顶部金属传动轴',
          principle: '交变驱动电流激励线圈磁场与永磁转子高速摆动，无机械碳刷磨损更静音',
          material: '漆包铜线圈 + 钕磁转子 + 不锈钢主轴',
          tip: '防水密封胶圈套在马达主轴根部，防止进水腐蚀主板',
        },
      });
      fixes.push('anatomy_inject:personal_care_motor');
    }
  }

  /* 7. 无人机 / 四轴飞行器：确保具备四轴旋翼电机 */
  if (/无人机|四轴|航拍机/i.test(nameAll) && !hasMatch(/旋翼|螺旋桨|桨叶|机臂/, ['motor_fan'])) {
    const topLayer = findOuterLayer(true);
    const rx = +(dims.w * 0.44).toFixed(1);
    const rz = +(dims.d * 0.44).toFixed(1);
    for (const [label, sx, sz] of [['左前旋翼电机', -1, 1], ['右前旋翼电机', 1, 1], ['左后旋翼电机', -1, -1], ['右后旋翼电机', 1, -1]]) {
      topLayer.parts.push({
        name: label,
        kind: 'motor_fan',
        pos: [sx * rx, +(dims.h * 0.25).toFixed(1), sz * rz],
        size: [42, 14, 42],
        color: '#334155',
        mat: 1,
        opts: { axis: 'y', externalFeature: true },
        edu: {
          tag: '升力推进',
          role: '四组正反桨无刷电机协同产生升力并控制机身俯仰、横滚与偏航',
          principle: '对角线电机同向旋转抵消反扭矩，通过电调毫秒级调速实现悬停与机动',
          material: '航空铝合金外转子电机 + 碳纤复合桨叶',
          tip: '起飞前需确认正反桨叶安装方向与电机转向标识一致',
        },
      });
    }
    fixes.push('anatomy_inject:drone_rotors(4)');
  }

  /* 8. 固定翼遥控飞机 / 航模：严禁光秃机身，确保具备左右主翼、尾翼、螺旋桨与起落架 */
  if (/遥控飞机|航模|滑翔机|战斗机|固定翼|模型飞机/i.test(nameAll) && !/无人机|四轴|多旋翼/i.test(nameAll)) {
    const topLayer = findOuterLayer(true);
    const botLayer = findOuterLayer(false);
    const bodySpan = Math.max(dims.w, dims.d);
    if (!hasMatch(/机翼|主翼/)) {
      const wingHalf = clamp(bodySpan * 0.45, 52, 98);
      for (const [label, sx] of [['左侧主翼', -1], ['右侧主翼', 1]]) {
        topLayer.parts.push({
          name: label,
          kind: 'module_box',
          pos: [+(sx * wingHalf * 0.56).toFixed(1), 2, +(dims.d * 0.08).toFixed(1)],
          size: [+wingHalf.toFixed(1), 7, 36],
          useAccent: true,
          color: bp.accent || '#e2eaf5',
          mat: 0,
          opts: { externalFeature: true },
          cadOps: [{ op: 'add', shape: 'rounded_box', size: [+wingHalf.toFixed(1), 7, 36], r: 2.8 }],
          edu: {
            tag: '核心升力',
            role: '利用气动翼型产生升力托举整机滑翔，并通过后缘副翼控制滚转',
            principle: '翼面上方气流流速更快压强更低，形成持续向上的压差升力',
            material: '轻质 EPO 发泡翼面 + 碳纤维加强梁',
            tip: '左右主翼内嵌碳纤主梁防止高速拉升时弯折',
          },
        });
      }
      fixes.push('anatomy_inject:aircraft_wings');
    }
    if (!hasMatch(/尾翼|安定面/)) {
      topLayer.parts.push({
        name: '水平与垂直尾翼',
        kind: 'module_box',
        pos: [0, 10, -(dims.d * 0.42).toFixed(1)],
        size: [74, 28, 22],
        useAccent: true,
        color: bp.accent || '#d4dfee',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [
          { op: 'add', shape: 'rounded_box', pos: [0, -7, 0], size: [74, 4.8, 18], r: 1.8 },
          { op: 'add', shape: 'rounded_box', pos: [0, 4, -2], size: [4.8, 26, 20], r: 1.8 },
        ],
        edu: {
          tag: '俯仰航向',
          role: '维持纵向俯仰与横向航向稳定，控制爬升、俯冲与转向',
          principle: '舵机驱动升降舵与方向舵偏转改变尾部气动力矩',
          material: '轻质聚合物尾翼 + 柔性合页',
          tip: '尾翼距重心力臂长，微小舵量即可灵敏修正姿态',
        },
      });
      fixes.push('anatomy_inject:aircraft_tail');
    }
    if (!hasMatch(/螺旋桨|桨叶/)) {
      topLayer.parts.push({
        name: '机头无刷拉力螺旋桨',
        kind: 'module_box',
        pos: [0, 0, +(dims.d * 0.46).toFixed(1)],
        size: [62, 14, 18],
        color: '#1e242c',
        mat: 1,
        opts: { externalFeature: true },
        cadOps: [
          { op: 'add', shape: 'cylinder', axis: 'z', pos: [0, 0, -2], size: [16, 16, 12] },
          { op: 'add', shape: 'rounded_box', pos: [0, 0, 3], size: [62, 6.8, 3], r: 1.4, rot: [0, 0, 18] },
        ],
        edu: {
          tag: '推进动力',
          role: '由外转子无刷电机驱动高速旋转，向后推气产生前进推力',
          principle: '扭转桨叶高速切割空气加速向后排出，反作用力推动飞机滑跑起飞',
          material: '铝合金电机罩 + 玻纤增强尼龙桨叶',
          tip: '通电测试电机与电调前请先拆下螺旋桨确保安全',
        },
      });
      fixes.push('anatomy_inject:aircraft_propeller');
    }
    if (!hasMatch(/起落架|机轮/)) {
      botLayer.parts.push({
        name: '前三点起落架轮组',
        kind: 'module_box',
        pos: [0, -(dims.h * 0.36).toFixed(1), +(dims.d * 0.1).toFixed(1)],
        size: [52, 18, 42],
        color: '#1e242c',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [
          { op: 'add', shape: 'cylinder', axis: 'x', pos: [-22, -4, -6], size: [7, 14, 14] },
          { op: 'add', shape: 'cylinder', axis: 'x', pos: [22, -4, -6], size: [7, 14, 14] },
          { op: 'add', shape: 'cylinder', axis: 'x', pos: [0, -4, 18], size: [7, 12, 12] },
        ],
        edu: {
          tag: '着陆减震',
          role: '支撑滑跑起飞并缓冲降落着陆冲击',
          principle: '前三点式几何分布抑制地面滑行偏摆',
          material: '弹性金属撑杆 + 轻质 EVA 减震机轮',
          tip: '主轮位于重心略后方有助于起飞拉杆抬轮',
        },
      });
      fixes.push('anatomy_inject:aircraft_landing_gear');
    }
  }

  /* 9. 遥控车 / 四轮小车 / 平衡车（wheeled_vehicle）：确保具备四轮行驶机构 */
  if ((bp.archetype === 'wheeled_vehicle' || /遥控车|赛车|小车|四驱车|平衡车/i.test(nameAll)) && !hasMatch(/轮/)) {
    const botLayer = findOuterLayer(false);
    const wx = +(dims.w * 0.44).toFixed(1);
    const wz = +(dims.d * 0.34).toFixed(1);
    const wy = -(dims.h * 0.32).toFixed(1);
    for (const [label, sx, sz] of [['左前驱动轮', -1, 1], ['右前驱动轮', 1, 1], ['左后驱动轮', -1, -1], ['右后驱动轮', 1, -1]]) {
      botLayer.parts.push({
        name: label,
        kind: 'module_box',
        pos: [sx * wx, Number(wy), sz * wz],
        size: [16, 34, 34],
        color: '#1e242c',
        mat: 0,
        opts: { externalFeature: true },
        cadOps: [{ op: 'add', shape: 'cylinder', axis: 'x', size: [16, 34, 34] }],
        edu: {
          tag: '行驶驱动',
          role: '传递驱动电机扭矩并与地面产生摩擦力，实现加速、制动与转向',
          principle: '橡胶轮胎花纹增大抓地力，前轮配转向舵机连杆控制行进方向',
          material: '高抓地软质橡胶胎面 + ABS 轮毂',
          tip: '高速遥控车通常配备独立避震弹簧吸收路面颠簸',
        },
      });
    }
    fixes.push('anatomy_inject:vehicle_wheels(4)');
  }

  /* 10. 翻盖笔记本 / 折叠终端（clamshell）：确保具备上盖显示屏与键盘操控区 */
  if ((bp.archetype === 'clamshell' || /笔记本|笔电|翻盖电脑/i.test(nameAll))) {
    const topLayer = findOuterLayer(true);
    const midLayer = findInnerLayer(0);
    if (!hasMatch(/屏|显示/, ['screen'])) {
      topLayer.parts.push({
        name: '高清防眩光显示屏模组',
        kind: 'screen',
        pos: [0, +(dims.h * 0.2).toFixed(1), 0],
        size: [+(dims.w * 0.86).toFixed(1), 4.5, +(dims.d * 0.82).toFixed(1)],
        color: '#18202c',
        mat: 3,
        edu: {
          tag: '显示交互',
          role: '高分辨率呈现图形界面与文字内容',
          principle: 'LED 背光或 OLED 像素矩阵由主板 eDP 高速排线经转轴驱动显示',
          material: '防眩光玻璃盖板 + 液晶/OLED 面板',
          tip: '屏幕排线穿过金属阻尼转轴，开合角度通常经过数万次疲劳测试',
        },
      });
      fixes.push('anatomy_inject:clamshell_screen');
    }
    if (!hasMatch(/键盘|按键|触控/, ['controls'])) {
      midLayer.parts.push({
        name: '剪刀脚键盘与触控板总成',
        kind: 'controls',
        pos: [0, +(dims.h * 0.05).toFixed(1), 0],
        size: [+(dims.w * 0.84).toFixed(1), 5, +(dims.d * 0.62).toFixed(1)],
        color: '#2b323c',
        mat: 0,
        edu: {
          tag: '操控输入',
          role: '将敲击按键与多点触控手势转化为系统输入信号',
          principle: '薄膜矩阵开关扫描键位导通状态，电容触控板感应手指微弱电场变化',
          material: '剪刀脚 X 支架键帽 + 玻璃表面触控板',
          tip: '键盘下方常覆有防泼溅导流膜保护核心主板',
        },
      });
      fixes.push('anatomy_inject:clamshell_keyboard');
    }
  }

  /* 11. 通用机电完整性检查：任意设备至少应有主板（pcb） */
  if (!hasMatch(/主板|电路板|PCB/i, ['pcb'])) {
    const midLayer = findInnerLayer(0);
    midLayer.parts.push({
      name: '核心主控电路板',
      kind: 'pcb',
      pos: [0, 0, 0],
      size: [+(dims.w * 0.56).toFixed(1), 5, +(dims.d * 0.52).toFixed(1)],
      color: '#1f6f50',
      mat: 2,
      edu: {
        tag: '核心主控',
        role: '统筹整机逻辑运算、传感器采集与电源分配控制',
        principle: '多层 FR-4 电路板将主控芯片、供电 IC 与外围阻容元件高密度互联',
        material: 'FR-4 玻纤基板 + 阻焊绿油 + 沉金焊盘',
        tip: '电路板上的屏蔽罩用于防止高频射频信号互相干扰',
      },
    });
    fixes.push('anatomy_inject:core_pcb');
  }

  return { passes: 1, fixes };
}

/* ---------------- Pass 2：编译前蓝图结构与装配合理性检查 & 自动修复 ---------------- */
export function preValidateAndRepairBlueprint(bp, anatomyReport = null) {
  const fixes = [...(anatomyReport?.fixes || [])];
  if (!bp || !Array.isArray(bp.layers) || !bp.layers.length) {
    return { passes: 2, fixes };
  }
  const ax = axisIndexOf(bp.explode?.axis || 'y');
  const dims = bp.dimensions || { w: 100, h: 100, d: 40 };
  const dimArr = [dims.w, dims.h, dims.d];

  /* 2A. 零件朝向合理性检查（避免圆柱形传感器/风机/雷达塔沿错误轴向“躺倒”） */
  const axisKinds = new Set(['optical_lens', 'speaker', 'motor_fan', 'shell_cylinder']);
  for (const layer of bp.layers) {
    for (const part of layer.parts) {
      if (!axisKinds.has(part.kind)) continue;
      const [w, h, d] = part.size;
      part.opts = part.opts || {};
      if (!part.opts.axis) {
        if (h < Math.min(w, d) * 0.72) {
          part.opts.axis = 'y';
          fixes.push(`orientation:${part.name}->y`);
        } else if (w < Math.min(h, d) * 0.72) {
          part.opts.axis = 'x';
          fixes.push(`orientation:${part.name}->x`);
        } else if (d < Math.min(w, h) * 0.72) {
          part.opts.axis = 'z';
          fixes.push(`orientation:${part.name}->z`);
        }
      }
      if (part.kind === 'optical_lens' && bp.archetype !== 'camera_body' && !/相机|镜头/.test(part.name)) {
        part.opts.style = 'sensor';
      }
    }
  }

  /* 2B. 主外壳 0% 装配闭合检查（只对 shell_* 主壳闭合接缝，不误伤轮子/防撞条/天线等合法外伸功能件） */
  const outerShellEntries = [];
  for (const layer of bp.layers) {
    if (!layer.outer || !layer.visibleAtRest || !layer.parts.length) continue;
    const shells = layer.parts.filter(isMainEnclosurePart);
    if (!shells.length) continue;
    let mainPart = shells[0];
    for (const p of shells) {
      if (partVolume(p) > partVolume(mainPart)) mainPart = p;
    }
    outerShellEntries.push({ layer, part: mainPart });
  }
  outerShellEntries.sort((a, b) => a.part.pos[ax] - b.part.pos[ax]);

  for (let i = 0; i < outerShellEntries.length - 1; i++) {
    const prev = outerShellEntries[i].part;
    const curr = outerShellEntries[i + 1].part;
    const [pMin, pMax] = partSpan(prev, ax);
    const [cMin, cMax] = partSpan(curr, ax);
    const gap = cMin - pMax;
    const lat1 = (ax + 1) % 3;
    const lat2 = (ax + 2) % 3;
    const overlap1 = Math.min(prev.pos[lat1] + prev.size[lat1] * 0.5, curr.pos[lat1] + curr.size[lat1] * 0.5)
      - Math.max(prev.pos[lat1] - prev.size[lat1] * 0.5, curr.pos[lat1] - curr.size[lat1] * 0.5);
    const overlap2 = Math.min(prev.pos[lat2] + prev.size[lat2] * 0.5, curr.pos[lat2] + curr.size[lat2] * 0.5)
      - Math.max(prev.pos[lat2] - prev.size[lat2] * 0.5, curr.pos[lat2] - curr.size[lat2] * 0.5);
    if (gap > 0.6 && overlap1 > 8 && overlap2 > 8) {
      const seam = (pMax + cMin) * 0.5;
      const newPMax = seam + 0.25;
      const newCMin = seam - 0.25;
      prev.size[ax] = +Math.max(prev.size[ax], newPMax - pMin).toFixed(2);
      prev.pos[ax] = +((pMin + newPMax) * 0.5).toFixed(2);
      curr.size[ax] = +Math.max(curr.size[ax], cMax - newCMin).toFixed(2);
      curr.pos[ax] = +((newCMin + cMax) * 0.5).toFixed(2);
      syncPrimaryCadOpSize(prev, ax, prev.size[ax]);
      syncPrimaryCadOpSize(curr, ax, curr.size[ax]);
      fixes.push(`close_seam:${prev.name}<->${curr.name}(gap=${gap.toFixed(1)}mm)`);
    }
  }

  /* 2C. 外伸附属件物理连通性检查（无论顶面雷达/天线、底面轮组/边刷还是侧面防撞条，0% 装配态都必须与主外壳物理贴合，绝不悬空） */
  let mainEnvMin = [-dimArr[0] * 0.5, -dimArr[1] * 0.5, -dimArr[2] * 0.5];
  let mainEnvMax = [dimArr[0] * 0.5, dimArr[1] * 0.5, dimArr[2] * 0.5];
  if (outerShellEntries.length) {
    mainEnvMin = [Infinity, Infinity, Infinity];
    mainEnvMax = [-Infinity, -Infinity, -Infinity];
    for (const { part } of outerShellEntries) {
      for (let k = 0; k < 3; k++) {
        mainEnvMin[k] = Math.min(mainEnvMin[k], part.pos[k] - part.size[k] * 0.5);
        mainEnvMax[k] = Math.max(mainEnvMax[k], part.pos[k] + part.size[k] * 0.5);
      }
    }
  }
  for (const layer of bp.layers) {
    if (!layer.outer || !layer.visibleAtRest) continue;
    for (const sub of layer.parts) {
      if (isMainEnclosurePart(sub)) continue;
      let snapped = false;
      for (let k = 0; k < 3; k++) {
        const sMin = sub.pos[k] - sub.size[k] * 0.5;
        const sMax = sub.pos[k] + sub.size[k] * 0.5;
        if (sMin > mainEnvMax[k] + 0.8) {
          const drop = (sMin - mainEnvMax[k]) + 1.2;
          sub.pos[k] = +(sub.pos[k] - drop).toFixed(2);
          snapped = true;
        } else if (sMax < mainEnvMin[k] - 0.8) {
          const lift = (mainEnvMin[k] - sMax) + 1.2;
          sub.pos[k] = +(sub.pos[k] + lift).toFixed(2);
          snapped = true;
        }
      }
      if (snapped) fixes.push(`connect_external:${sub.name}`);
    }
  }

  /* 2D. 内部元件包络约束（确保 0% 装配态内部元件严格收纳在闭合外壳腔体内，不穿模） */
  const envMin = mainEnvMin;
  const envMax = mainEnvMax;
  const cavMin = [0, 1, 2].map((k) => envMin[k] + Math.min(4.0, (envMax[k] - envMin[k]) * 0.12));
  const cavMax = [0, 1, 2].map((k) => envMax[k] - Math.min(4.0, (envMax[k] - envMin[k]) * 0.12));
  const cavSpan = [0, 1, 2].map((k) => Math.max(4, cavMax[k] - cavMin[k]));

  for (const layer of bp.layers) {
    if (layer.outer) continue;
    for (const part of layer.parts) {
      let clamped = false;
      for (let k = 0; k < 3; k++) {
        if (part.size[k] > cavSpan[k]) {
          part.size[k] = +cavSpan[k].toFixed(2);
          syncPrimaryCadOpSize(part, k, part.size[k]);
          clamped = true;
        }
        const lo = cavMin[k] + part.size[k] * 0.5;
        const hi = cavMax[k] - part.size[k] * 0.5;
        const nextC = lo <= hi ? clamp(part.pos[k], lo, hi) : (cavMin[k] + cavMax[k]) * 0.5;
        if (Math.abs(nextC - part.pos[k]) > 0.25) {
          part.pos[k] = +nextC.toFixed(2);
          clamped = true;
        }
      }
      if (clamped) fixes.push(`contain_internal:${part.name}`);
    }

    if (layer.parts.length >= 2) {
      const lat = ax === 0 ? 2 : 0;
      for (let i = 0; i < layer.parts.length; i++) {
        for (let j = i + 1; j < layer.parts.length; j++) {
          const a = layer.parts[i], b = layer.parts[j];
          const ov = [0, 1, 2].map((k) => Math.max(
            0,
            Math.min(a.pos[k] + a.size[k] * 0.5, b.pos[k] + b.size[k] * 0.5)
              - Math.max(a.pos[k] - a.size[k] * 0.5, b.pos[k] - b.size[k] * 0.5)
          ));
          const ivol = ov[0] * ov[1] * ov[2];
          const minVol = Math.min(partVolume(a), partVolume(b));
          if (ivol > minVol * 0.55) {
            const need = (a.size[lat] + b.size[lat]) * 0.5 + 4;
            const avail = cavSpan[lat];
            if (need <= avail) {
              const mid = (cavMin[lat] + cavMax[lat]) * 0.5;
              a.pos[lat] = +clamp(mid - b.size[lat] * 0.28 - a.size[lat] * 0.28, cavMin[lat] + a.size[lat] * 0.5, cavMax[lat] - a.size[lat] * 0.5).toFixed(2);
              b.pos[lat] = +clamp(mid + a.size[lat] * 0.28 + b.size[lat] * 0.28, cavMin[lat] + b.size[lat] * 0.5, cavMax[lat] - b.size[lat] * 0.5).toFixed(2);
              fixes.push(`separate_overlap:${a.name}<->${b.name}`);
            }
          }
        }
      }
    }
  }

  /* 2E. 跨层内部零件防干涉校验（避免相邻内部层的 PCB 与电池在 0% 时重合互穿） */
  const internalLayers = bp.layers.filter((l) => !l.outer && l.parts.length);
  for (let li = 0; li < internalLayers.length; li++) {
    for (let lj = li + 1; lj < internalLayers.length; lj++) {
      const La = internalLayers[li], Lb = internalLayers[lj];
      for (const a of La.parts) {
        for (const b of Lb.parts) {
          const ov = [0, 1, 2].map((k) => Math.max(
            0,
            Math.min(a.pos[k] + a.size[k] * 0.5, b.pos[k] + b.size[k] * 0.5)
              - Math.max(a.pos[k] - a.size[k] * 0.5, b.pos[k] - b.size[k] * 0.5)
          ));
          const ivol = ov[0] * ov[1] * ov[2];
          const minVol = Math.min(partVolume(a), partVolume(b));
          if (ivol > minVol * 0.45 && ov[ax] > 1.0) {
            const dir = (a.pos[ax] <= b.pos[ax]) ? 1 : -1;
            const targetSep = (a.size[ax] + b.size[ax]) * 0.5 + 1.2;
            const curSep = Math.abs(b.pos[ax] - a.pos[ax]);
            const needHalf = (targetSep - curSep) * 0.5;
            if (needHalf > 0.2) {
              const aLo = cavMin[ax] + a.size[ax] * 0.5, aHi = cavMax[ax] - a.size[ax] * 0.5;
              const bLo = cavMin[ax] + b.size[ax] * 0.5, bHi = cavMax[ax] - b.size[ax] * 0.5;
              if (aLo <= aHi) a.pos[ax] = +clamp(a.pos[ax] - dir * needHalf, aLo, aHi).toFixed(2);
              if (bLo <= bHi) b.pos[ax] = +clamp(b.pos[ax] + dir * needHalf, bLo, bHi).toFixed(2);
              fixes.push(`separate_cross_layer:${a.name}<->${b.name}`);
            }
          }
        }
      }
    }
  }

  /* 2F. cadOps 薄壁厚度与 cut_grid 开孔安全区校验（防抽壳坍缩为实心块或开孔啃穿外框） */
  for (const layer of bp.layers) {
    for (const part of layer.parts) {
      if (!Array.isArray(part.cadOps) || !part.cadOps.length) continue;
      let primaryWall = 2.4;
      for (const op of part.cadOps) {
        const sz = Array.isArray(op.size) && op.size.length === 3 ? op.size : part.size;
        if (op.shape === 'hollow_box' || op.shape === 'tube') {
          const minDim = Math.min(Number(sz[0]) || part.size[0], Number(sz[1]) || part.size[1], Number(sz[2]) || part.size[2]);
          const maxWall = Math.max(1.2, minDim * 0.26);
          if (op.wall != null && Number(op.wall) > maxWall) {
            op.wall = +maxWall.toFixed(2);
            fixes.push(`clamp_wall:${part.name}(${op.wall}mm)`);
          }
          primaryWall = Number(op.wall) || primaryWall;
        } else if (op.shape === 'cut_grid' && Array.isArray(op.size)) {
          const cutAx = axisIndexOf(op.axis || 'z');
          let gridClamped = false;
          for (let k = 0; k < 3; k++) {
            if (k === cutAx) continue;
            const maxSpan = Math.max(8, part.size[k] - primaryWall * 2.4);
            if (Number(op.size[k]) > maxSpan) {
              op.size[k] = +maxSpan.toFixed(2);
              gridClamped = true;
            }
          }
          if (gridClamped) fixes.push(`clamp_cut_grid:${part.name}`);
        }
      }
    }
  }

  /* 2G. 爆炸层序防穿插检查（忽略独立侧向/前向展开的防撞环等） */
  const axisLayers = bp.layers.filter((l) => Math.abs(l.explodeDir[ax] || 0) >= 0.5 || !l.explodeTravel);
  const layerOrder = axisLayers.map((layer) => {
    const mainParts = layer.parts.filter((p) => !isExternalAppendage(p));
    const use = mainParts.length ? mainParts : layer.parts;
    let sum = 0;
    for (const p of use) sum += p.pos[ax];
    const restC = use.length ? sum / use.length : 0;
    const expC = restC + (layer.explodeDir[ax] || 0) * (layer.explodeTravel || 0);
    return { layer, restC, expC };
  }).sort((a, b) => a.restC - b.restC);

  for (let i = 1; i < layerOrder.length; i++) {
    const prev = layerOrder[i - 1];
    const curr = layerOrder[i];
    if (curr.expC - prev.expC < 16) {
      const targetExp = prev.expC + 24;
      const delta = targetExp - curr.restC;
      curr.layer.explodeDir = ax === 0 ? [delta >= 0 ? 1 : -1, 0, 0] : (ax === 2 ? [0, 0, delta >= 0 ? 1 : -1] : [0, delta >= 0 ? 1 : -1, 0]);
      curr.layer.explodeTravel = +clamp(Math.abs(delta), 0, 115).toFixed(1);
      curr.expC = curr.restC + curr.layer.explodeDir[ax] * curr.layer.explodeTravel;
      fixes.push(`separate_explode:${curr.layer.id}`);
    }
  }

  /* 2H. 左右对称件自动镜像校准（统一左右成对零件的尺寸、Y/Z 坐标与 ±X 镜像对称） */
  const leftPairRe = /^(左侧?|左前|左后)/;
  const toRightName = (nm) => nm.replace(/^左侧/, '右侧').replace(/^左前/, '右前').replace(/^左后/, '右后').replace(/^左/, '右');
  for (const layer of bp.layers) {
    const parts = layer.parts || [];
    for (const left of parts) {
      const ln = String(left.name || '');
      if (!leftPairRe.test(ln)) continue;
      const expectedRight = toRightName(ln);
      const right = parts.find((p) => p !== left && String(p.name || '') === expectedRight);
      if (!right) continue;
      let changed = false;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(left.size[k] - right.size[k]) > 1.5) {
          const avgS = +((left.size[k] + right.size[k]) * 0.5).toFixed(2);
          left.size[k] = avgS;
          right.size[k] = avgS;
          syncPrimaryCadOpSize(left, k, avgS);
          syncPrimaryCadOpSize(right, k, avgS);
          changed = true;
        }
      }
      for (const k of [1, 2]) {
        if (Math.abs(left.pos[k] - right.pos[k]) > 1.5) {
          const avgP = +((left.pos[k] + right.pos[k]) * 0.5).toFixed(2);
          left.pos[k] = avgP;
          right.pos[k] = avgP;
          changed = true;
        }
      }
      const absX = +((Math.abs(left.pos[0]) + Math.abs(right.pos[0])) * 0.5).toFixed(2);
      if (absX >= 4 && (Math.abs(left.pos[0] + absX) > 1.5 || Math.abs(right.pos[0] - absX) > 1.5)) {
        left.pos[0] = -absX;
        right.pos[0] = absX;
        changed = true;
      }
      if (changed) fixes.push(`symmetrize:${left.name}<->${right.name}`);
    }
  }

  /* 2I. 语义材质与高对比配色自动增强（编译前执行，消除灰白塑料一坨感，不覆盖外壳主色） */
  const isNeutralLight = (hex) => {
    if (!/^#[0-9a-f]{6}$/i.test(String(hex || ''))) return true;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return sat < 26 && (r + g + b) / 3 > 155;
  };
  let matEnriched = 0;
  for (const layer of bp.layers) {
    for (const part of (layer.parts || [])) {
      const nm = String(part.name || '');
      if (part.kind === 'pcb' || /主板|电路板|PCB|飞控板/i.test(nm)) {
        if (part.mat !== 2) { part.mat = 2; matEnriched++; }
        if (!part.useAccent && isNeutralLight(part.color)) { part.color = '#1f6f50'; matEnriched++; }
      } else if (part.kind === 'screen' || /屏幕|显示屏|座舱罩|光学玻璃|视窗/i.test(nm)) {
        if (part.mat !== 3 && !isMainEnclosurePart(part)) { part.mat = 3; matEnriched++; }
        if (!part.useAccent && !isMainEnclosurePart(part) && isNeutralLight(part.color)) { part.color = '#18202c'; matEnriched++; }
      } else if (part.kind === 'coil_wireless' || part.kind === 'heater_coil' || /铜管|铜线圈|无线充|发热丝/.test(nm)) {
        if (part.mat !== 6) { part.mat = 6; matEnriched++; }
        if (!part.useAccent && isNeutralLight(part.color)) { part.color = '#c87d48'; matEnriched++; }
      } else if (/轮胎|机轮|驱动轮|万向轮|防滑垫|橡胶|防撞/.test(nm)) {
        if (!part.useAccent && isNeutralLight(part.color)) { part.color = '#1e242c'; matEnriched++; }
      } else if (part.kind === 'battery_pouch' || part.kind === 'battery_cyl' || /锂电池|电芯|电池包/.test(nm)) {
        if (!part.useAccent && isNeutralLight(part.color)) { part.color = '#3b6ea5'; matEnriched++; }
      } else if (/散热片|散热架|电机|马达|电调|轴承|铝合金|金属/.test(nm) && !isMainEnclosurePart(part)) {
        if (part.mat === 0) { part.mat = 1; matEnriched++; }
        if (!part.useAccent && isNeutralLight(part.color)) { part.color = '#64748b'; matEnriched++; }
      }
    }
  }
  if (matEnriched > 0) fixes.push(`semantic_material:${matEnriched}`);

  return { passes: 2, fixes };
}

/* ---------------- Pass 3：单件编译期三角网格有效性检查（联合 cadOps 包络防误杀异形斜件） ---------------- */
export function verifyCompiledPartGeometry(arr, startIdx, part) {
  const count = arr.length - startIdx;
  if (count <= 0) return { ok: false, reason: 'empty_mesh' };
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = startIdx; i < arr.length; i++) {
    const t = arr[i];
    for (const v of [t.a, t.b, t.c]) {
      if (!Number.isFinite(v[0]) || !Number.isFinite(v[1]) || !Number.isFinite(v[2])) {
        return { ok: false, reason: 'nan_vertex' };
      }
      if (v[0] < minX) minX = v[0]; if (v[0] > maxX) maxX = v[0];
      if (v[1] < minY) minY = v[1]; if (v[1] > maxY) maxY = v[1];
      if (v[2] < minZ) minZ = v[2]; if (v[2] > maxZ) maxZ = v[2];
    }
  }
  const actual = [maxX - minX, maxY - minY, maxZ - minZ];
  const target = part.size || [10, 10, 10];
  // 计算 part.size 与 cadOps 局部 add 操作的联合包络，避免把合法旋转斜臂/翼梢/天线误判为 oversized
  const uMin = [-target[0] * 0.5, -target[1] * 0.5, -target[2] * 0.5];
  const uMax = [target[0] * 0.5, target[1] * 0.5, target[2] * 0.5];
  if (Array.isArray(part.cadOps)) {
    for (const op of part.cadOps) {
      if (!op || op.op === 'cut' || op.op === 'intersect') continue;
      const sz = Array.isArray(op.size) && op.size.length >= 3 ? op.size : target;
      const p = Array.isArray(op.pos) && op.pos.length >= 3 ? op.pos : [0, 0, 0];
      const hasRot = Array.isArray(op.rot) && (Math.abs(op.rot[0] || 0) > 1 || Math.abs(op.rot[1] || 0) > 1 || Math.abs(op.rot[2] || 0) > 1);
      const diag = hasRot ? Math.hypot(sz[0], sz[1], sz[2]) : 0;
      for (let k = 0; k < 3; k++) {
        const half = hasRot ? diag * 0.5 : (Number(sz[k]) || target[k]) * 0.5;
        const c = Number(p[k]) || 0;
        if (c - half < uMin[k]) uMin[k] = c - half;
        if (c + half > uMax[k]) uMax[k] = c + half;
      }
    }
  }
  const unionSpan = [uMax[0] - uMin[0], uMax[1] - uMin[1], uMax[2] - uMin[2]];
  for (let k = 0; k < 3; k++) {
    if (target[k] >= 3 && actual[k] < target[k] * 0.12) {
      return { ok: false, reason: `collapsed_axis_${k}` };
    }
    const maxAllowed = Math.max(unionSpan[k] * 1.45, target[k] * 2.8, target[k] + 48);
    if (actual[k] > maxAllowed) {
      return { ok: false, reason: `oversized_axis_${k}` };
    }
  }
  return { ok: true, count, actual };
}

/* ---------------- Pass 4 & Pass 5：整机装配体几何终检 + 科普完整性终审 ---------------- */
export function postValidateAssembledLayers(T, bp, preReport) {
  const fixes = [...(preReport?.fixes || [])];
  const ax = axisIndexOf(bp.explode?.axis || 'y');
  let totalTris = 0;
  let totalParts = 0;

  const layerBounds = new Map();
  for (const layer of bp.layers) {
    totalParts += (layer.parts || []).length;
    const tris = T[layer.id] || [];
    totalTris += tris.length;
    if (!tris.length) continue;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) {
      for (const v of [t.a, t.b, t.c]) {
        for (let k = 0; k < 3; k++) {
          if (v[k] < min[k]) min[k] = v[k];
          if (v[k] > max[k]) max[k] = v[k];
        }
      }
    }
    layerBounds.set(layer.id, { min, max, c: [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5] });
  }

  /* Pass 4A：仅对包含主外壳（shell_*）的可见外壳层校验 0% 接缝闭合，防止残留空气缝 */
  const outers = bp.layers
    .filter((l) => l.outer && l.visibleAtRest && layerBounds.has(l.id) && (l.parts || []).some(isMainEnclosurePart))
    .sort((a, b) => layerBounds.get(a.id).c[ax] - layerBounds.get(b.id).c[ax]);

  let closedAtRest = true;
  for (let i = 0; i < outers.length - 1; i++) {
    const a = outers[i], b = outers[i + 1];
    const ba = layerBounds.get(a.id), bb = layerBounds.get(b.id);
    const gap = bb.min[ax] - ba.max[ax];
    if (gap > 1.2) {
      const shift = gap * 0.5 + 0.15;
      for (const t of (T[a.id] || [])) { t.a[ax] += shift; t.b[ax] += shift; t.c[ax] += shift; }
      for (const t of (T[b.id] || [])) { t.a[ax] -= shift; t.b[ax] -= shift; t.c[ax] -= shift; }
      ba.min[ax] += shift; ba.max[ax] += shift;
      bb.min[ax] -= shift; bb.max[ax] -= shift;
      fixes.push(`post_snap_seam:${a.id}<->${b.id}(${gap.toFixed(1)}mm)`);
    }
    if (bb.min[ax] - ba.max[ax] > 1.5) closedAtRest = false;
  }

  /* Pass 4B：基于真实编译几何的 85% 爆炸包络校准 viewDist，彻底避免画面裁切 */
  let exMin = [Infinity, Infinity, Infinity];
  let exMax = [-Infinity, -Infinity, -Infinity];
  for (const layer of bp.layers) {
    const b = layerBounds.get(layer.id);
    if (!b) continue;
    for (let k = 0; k < 3; k++) {
      const shift = (layer.explodeDir[k] || 0) * (layer.explodeTravel || 0) * 0.85;
      exMin[k] = Math.min(exMin[k], b.min[k] + shift);
      exMax[k] = Math.max(exMax[k], b.max[k] + shift);
    }
  }
  if (Number.isFinite(exMin[0])) {
    const spanX = exMax[0] - exMin[0];
    const spanY = exMax[1] - exMin[1];
    const spanZ = exMax[2] - exMin[2];
    const safeDist = Math.ceil(Math.max(spanY * 2.08, spanX * 1.55, spanZ * 1.68, 280));
    if (bp.explode && safeDist > (bp.explode.viewDist || 0)) {
      bp.explode.viewDist = clamp(safeDist, 280, 980);
      fixes.push(`post_viewDist:${bp.explode.viewDist}`);
    }
  }

  /* Pass 5：科普完整性终审（确保每个零件均有作用/原理/材质四维词条） */
  let eduFilled = 0;
  for (const layer of bp.layers) {
    for (const part of (layer.parts || [])) {
      if (!part.edu || typeof part.edu !== 'object') part.edu = {};
      if (!part.edu.tag) { part.edu.tag = layer.outer ? '结构外壳' : '内部组件'; eduFilled++; }
      if (!part.edu.role) { part.edu.role = `${part.name}承担本层核心机械支撑或功能执行任务`; eduFilled++; }
      if (!part.edu.principle) { part.edu.principle = `与${layer.name}其他结构协同装配，实现稳定的整机运行`; eduFilled++; }
      if (!part.edu.material) { part.edu.material = part.mat === 1 ? '铝合金 / 不锈钢' : (part.mat === 2 ? 'FR-4 玻纤板' : 'ABS+PC 工程聚合物'); }
    }
  }
  if (eduFilled > 0) fixes.push(`edu_complete:${eduFilled}`);

  bp._qaReport = {
    passes: 5,
    fixes,
    fixCount: fixes.length,
    closedAtRest,
    layerCount: bp.layers.length,
    partCount: totalParts,
    verifiedTris: totalTris,
  };
  return bp._qaReport;
}
