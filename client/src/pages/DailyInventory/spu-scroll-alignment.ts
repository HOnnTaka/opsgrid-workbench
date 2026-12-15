type ScrollGeometry = { current: number; target: number };

interface ScrollAlignmentOptions {
  read: () => ScrollGeometry | null;
  write: (top: number) => void;
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (id: number) => void;
  onStop?: () => void;
}

/** 动态虚拟行只能按当帧坐标定位，不能把变化前的坐标交给原生 smooth。 */
export function createSpuScrollAlignment(options: ScrollAlignmentOptions) {
  let frame: number | null = null;
  let generation = 0;
  let running = false;
  const stop = () => {
    if (!running) return;
    running = false;
    options.onStop?.();
  };

  const cancel = () => {
    generation += 1;
    if (frame !== null) options.cancelFrame(frame);
    frame = null;
    stop();
  };

  const start = (behavior: ScrollBehavior) => {
    cancel();
    running = true;
    const token = generation;
    let startedAt: number | null = null;
    let initial: number | null = null;
    let previousTarget: number | null = null;
    let stableFrames = 0;
    let attempts = 0;
    const tick: FrameRequestCallback = (now) => {
      frame = null;
      if (token !== generation) return;
      const geometry = options.read();
      if (token !== generation) return;
      // 目标行可能尚未被虚拟列表挂载，给测量与提交留下有限重试窗口。
      if (!geometry) {
        if (++attempts < 30) frame = options.requestFrame(tick);
        else stop();
        return;
      }
      startedAt ??= now;
      initial ??= geometry.current;
      const progress = behavior === 'smooth' ? Math.min(1, (now - startedAt) / 180) : 1;
      const eased = 1 - (1 - progress) ** 3;
      const top = initial + (geometry.target - initial) * eased;
      stableFrames = progress === 1 && previousTarget !== null &&
        Math.abs(previousTarget - geometry.target) <= 1 &&
        Math.abs(geometry.current - geometry.target) <= 1 ? stableFrames + 1 : 0;
      previousTarget = geometry.target;
      options.write(top);
      if (token === generation && stableFrames < 2 && ++attempts < 60) {
        frame = options.requestFrame(tick);
      } else if (token === generation) {
        stop();
      }
    };
    frame = options.requestFrame(tick);
  };

  return { start, cancel };
}
