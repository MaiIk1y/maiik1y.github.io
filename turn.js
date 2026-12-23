// 手机竖着拿时，把整个画面转 90 度，这样锁住了屏幕旋转也能横过来玩。
export const turn = {
  on: false,
  /// 手指点的位置（按转过之后的画面算）
  at: e => turn.on ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY],
  size: () => turn.on ? [innerHeight, innerWidth] : [innerWidth, innerHeight],
  /// 看看现在该不该转，返回画面的宽和高
  fit() {
    turn.on = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches && innerHeight > innerWidth * 1.1; const [w, h] = turn.size(), all = document.getElementById('all').style, root = document.documentElement.style;
    all.width = w + 'px'; all.height = h + 'px'; all.transform = turn.on ? `translateX(${innerWidth}px) rotate(90deg)` : ''; root.setProperty('--vh', h / 100 + 'px'); root.setProperty('--vw', w / 100 + 'px'); return [w, h];
  },
};
