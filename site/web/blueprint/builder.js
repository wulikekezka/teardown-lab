/* 蓝图几何编译器：优先通过可插拔实时 CAD 内核（Manifold WASM / 预留 OpenCASCADE.js）编译真布尔实体，
 * 内核未就绪或单件异常时自动无缝回退至程序化壳体/组件库 */
import { beginPart, endPart, finalizeParts } from '../core/state.js';
import { validateAndNormalizeBlueprint } from './schema.js';
import { auditFunctionalAnatomy, preValidateAndRepairBlueprint, verifyCompiledPartGeometry, postValidateAssembledLayers } from './validator.js';
import { SHELL_BUILDERS } from './shells.js';
import { COMPONENT_BUILDERS } from './components.js';
import { compilePartWithCad, getActiveCadKernel } from '../cad/kernel.js';

export function buildBlueprintParts(rawBlueprint, accentOverride = null) {
  const bp = validateAndNormalizeBlueprint(rawBlueprint, accentOverride);
  // Pass 1：品类功能解剖完整性审查（补齐缺失的轮子/滚刷/天线/扬声器等标志性特征件）
  const anatomyReport = auditFunctionalAnatomy(bp);
  // Pass 2：编译前蓝图拓扑/闭合/朝向/包络/爆炸层序合理性预检与自动修复
  const preReport = preValidateAndRepairBlueprint(bp, anatomyReport);
  const T = {};
  const active = getActiveCadKernel();
  let cadParts = 0;
  let totalParts = 0;
  let cadTris = 0;
  let cadOps = 0;
  let cadMs = 0;

  for (const layer of bp.layers) {
    const arr = [];
    T[layer.id] = arr;
    for (const part of layer.parts) {
      totalParts++;
      beginPart(layer.id, part.name, {
        kind: part.kind,
        edu: part.edu,
      });
      let builtByCad = false;
      if (active) {
        const startIdx = arr.length;
        const res = compilePartWithCad(arr, part, bp.dimensions);
        if (res && res.ok && res.triCount > 0) {
          // Pass 2：单件编译期网格几何校验（防布尔切空、NaN、轴向坍缩）
          const check = verifyCompiledPartGeometry(arr, startIdx, part);
          if (check.ok) {
            builtByCad = true;
            cadParts++;
            cadTris += res.triCount;
            cadOps += res.opCount || 0;
            cadMs += res.ms || 0;
          } else {
            arr.length = startIdx;
            preReport.fixes.push(`retry_base_cad:${part.name}(${check.reason})`);
            // 去掉可能有问题的 cadOps 后再尝试一次内核自动建模
            if (Array.isArray(part.cadOps) && part.cadOps.length) {
              const safePart = { ...part, cadOps: undefined };
              const retryRes = compilePartWithCad(arr, safePart, bp.dimensions);
              const retryCheck = retryRes && retryRes.ok ? verifyCompiledPartGeometry(arr, startIdx, safePart) : { ok: false };
              if (retryCheck.ok) {
                builtByCad = true;
                cadParts++;
                cadTris += retryRes.triCount;
                cadMs += retryRes.ms || 0;
              } else {
                arr.length = startIdx;
              }
            }
          }
        }
      }
      if (!builtByCad) {
        const fn = SHELL_BUILDERS[part.kind] || COMPONENT_BUILDERS[part.kind] || COMPONENT_BUILDERS.module_box;
        fn(arr, part);
      }
      endPart();
    }
  }

  // Pass 3：整机编译后装配体终检（确保 0% 外壳真实闭合 + 85% 爆炸视距精确校准）
  const qaReport = postValidateAssembledLayers(T, bp, preReport);

  finalizeParts();
  const cadKernel = (active && cadParts > 0) ? active.id : 'procedural';
  return {
    T,
    m: { blueprint: bp, cadKernel, qaReport },
    W: bp.dimensions.w,
    D: bp.dimensions.d,
    blueprint: bp,
    cadKernel,
    qaReport,
    cadStats: {
      kernel: cadKernel,
      kernelName: active ? active.name : '程序化几何',
      cadParts,
      totalParts,
      cadTris,
      cadOps,
      ms: +cadMs.toFixed(1),
      qaFixes: qaReport.fixCount,
    },
  };
}
