/* 相机轨道定位与平滑缓动 */
import { camera, view, S, clamp } from '../core/state.js';

export function updateCamera() {
  const { az, el, target } = view;
  const d = S.focus ? view.dist : view.dist * (1.0 + 0.44 * S.eCur);
  camera.position.set(
    target.x + d * Math.cos(el) * Math.sin(az),
    target.y + d * Math.sin(el),
    target.z + d * Math.cos(el) * Math.cos(az)
  );
  camera.lookAt(target);
}

export function tweenCamera(toTarget, toDist, toAz, toEl, dur = 650, fromOverride = null) {
  const from = fromOverride || {
    target: view.target.clone(), dist: view.dist, az: view.az, el: view.el,
  };
  let dAz = toAz - from.az;
  dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
  S.camTween = {
    t0: performance.now(),
    dur,
    fromTarget: from.target.clone(),
    toTarget: toTarget.clone(),
    fromDist: from.dist,
    toDist,
    fromAz: from.az,
    toAz: from.az + dAz,
    fromEl: from.el,
    toEl,
  };
}

export function stepCamTween(now) {
  const T = S.camTween;
  if (!T) return;
  let u = clamp((now - T.t0) / T.dur, 0, 1);
  u = u * u * (3 - 2 * u);
  view.target.lerpVectors(T.fromTarget, T.toTarget, u);
  view.dist = T.fromDist + (T.toDist - T.fromDist) * u;
  view.az = T.fromAz + (T.toAz - T.fromAz) * u;
  view.el = T.fromEl + (T.toEl - T.fromEl) * u;
  view.az = Math.atan2(Math.sin(view.az), Math.cos(view.az));
  if (u >= 1) S.camTween = null;
}
