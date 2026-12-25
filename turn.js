// 手机竖着拿时，把整个画面转 90 度，这样锁住了屏幕旋转也能横过来玩。
// 还管着页面的大小：不让浏览器把整页放大；万一还是被放大了，就把画面反过来缩回去，始终刚好铺满屏幕。
const lens = () => window.visualViewport, near = (a, b) => Math.abs(a - b) <= 3;
export const turn = {
  on: false, zoom: 1, left: 0, top: 0, w: innerWidth, h: innerHeight,
  /// 手指点的位置（按转过之后的画面算）
  at: e => { const x = (e.clientX - turn.left) * turn.zoom, y = (e.clientY - turn.top) * turn.zoom; return turn.on ? [y, turn.w - x] : [x, y]; },
  size: () => turn.on ? [turn.h, turn.w] : [turn.w, turn.h],
  /// 看看页面被放大了多少，没放大时有多大。返回大小变了没有
  look() {
    const v = lens(), z = v && Math.abs(v.scale - 1) > .02 ? v.scale : 1, w = z === 1 ? innerWidth : Math.round(v.width * z), h = z === 1 ? innerHeight : Math.round(v.height * z), changed = z === 1 ? w !== turn.w || h !== turn.h : !near(w, turn.w) || !near(h, turn.h);
    turn.zoom = z; turn.left = z === 1 ? 0 : v.offsetLeft; turn.top = z === 1 ? 0 : v.offsetTop; if (changed) { turn.w = w; turn.h = h; } return changed;
  },
  /// 把画面摆到看得见的那一块上
  place() {
    const t = []; if (turn.zoom !== 1) t.push(`translate(${turn.left}px,${turn.top}px)`, `scale(${1 / turn.zoom})`); if (turn.on) t.push(`translateX(${turn.w}px)`, 'rotate(90deg)'); document.getElementById('all').style.transform = t.join(' ');
  },
  /// 看看现在该不该转，返回画面的宽和高
  fit() {
    turn.look(); turn.on = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches && turn.h > turn.w * 1.1; const [w, h] = turn.size(), all = document.getElementById('all').style, root = document.documentElement.style;
    all.width = w + 'px'; all.height = h + 'px'; turn.place(); root.setProperty('--vh', h / 100 + 'px'); root.setProperty('--vw', w / 100 + 'px'); return [w, h];
  },
};

/// 不让浏览器放大页面。苹果手机不理会网页里“禁止缩放”的设置，两指一捏、连点两下都会放大，只能一个个拦。
/// typing() 是不是在打字（那时要让浏览器自己把输入框挪到键盘上面），fit() 重新量一遍大小
export function steady(typing, fit) {
  const own = t => !!t?.closest?.('input,textarea,#trouble'), stop = e => { if (e.cancelable) e.preventDefault(); }, firm = { passive: false }; let from = null, last = -1e9;
  for (const n of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(n, e => { if (n !== 'dblclick' || !own(e.target)) stop(e); }, firm);
  addEventListener('wheel', e => { if (e.ctrlKey) stop(e); }, firm); // 电脑触控板两指捏
  document.addEventListener('touchstart', e => { const t = e.touches[0]; from = e.touches.length === 1 ? [t.clientX, t.clientY] : null; if (e.touches.length > 1) stop(e); }, firm);
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || !own(e.target)) stop(e); }, firm);
  // 很快地点第二下，浏览器会当成“连点放大”：拦下来，再自己补一次点击，按钮照样有反应
  document.addEventListener('touchend', e => {
    const again = e.timeStamp - last < 500, t = e.changedTouches[0]; last = e.timeStamp; if (e.defaultPrevented || !again || own(e.target)) return; stop(e);
    if (from && !e.touches.length && Math.hypot(t.clientX - from[0], t.clientY - from[1]) < 14) e.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY }));
  }, firm);
  const check = () => { if (typing()) return; if (turn.look()) fit(); else turn.place(); }; for (const n of ['resize', 'scroll']) lens()?.addEventListener(n, check); return check;
}
