// 键盘、鼠标、手柄、触屏。读到之后都交给游戏里原来的操作脚本，规则和 Unity 里一样。
import { turn } from './turn.js?v=5f1ffb95';
const KEYS = { KeyA: 'a', KeyD: 'd', KeyS: 's', KeyW: 'w', KeyE: 'e', KeyR: 'r', Space: 'space', ShiftLeft: 'lshift', ShiftRight: 'rshift', Enter: 'enter', NumpadEnter: 'enter', Numpad0: 'num0', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Escape: 'esc', KeyP: 'esc' };

export class Input {
  constructor(game, canvas, sound) {
    this.game = game; this.canvas = canvas; this.sound = sound; this.typing = false; this.want = false; this.playing = false; this.locked = false; this.lostAt = this.escAt = this.askedAt = this.lockedAt = this.asking = -1e9; this.fingerAt = -1e9; this.ever = false; this.tries = 0; this.at = null; this.nos = 0; this.padsOff = false; this.padCount = 0; this.touch = null; this.refused = 0; this.used = 'keys'; this.grips = [new Grip(), new Grip()]; this.denied = 0; this.toldAt = -1e9; this.told = 0;
    addEventListener('keydown', e => this.key(e, true)); addEventListener('keyup', e => this.key(e, false)); addEventListener('blur', () => { this.at = null; this.release(); }); addEventListener('resize', () => { this.at = null; }); document.addEventListener('visibilitychange', () => document.hidden && this.release());
    canvas.addEventListener('contextmenu', e => e.preventDefault()); addEventListener('contextmenu', e => { if (this.playing) e.preventDefault(); });
    // 按一下鼠标或键盘，浏览器才肯把鼠标交给游戏，所以每次都顺便要一次
    for (const n of ['pointerdown', 'pointerup', 'click']) addEventListener(n, e => { if (e.pointerType === 'touch' || e.pointerType === 'pen') this.fingerAt = performance.now(); else { if (n === 'pointerdown') this.askedAt = -1e9; this.ask(n !== 'pointerdown' ? false : true); } }, { capture: true });
    addEventListener('mousedown', e => { if (this.playing && (this.locked || e.target === canvas)) this.game.MouseButton(e.button, true); }); addEventListener('mouseup', e => this.game.MouseButton(e.button, false));
    // 滑动鼠标就转镜头，不用按住；鼠标停，镜头就停。浏览器不肯锁住鼠标时，就看指针走到了哪里
    addEventListener('mousemove', e => { if (this.locked) { if (performance.now() - this.lockedAt < 180) return; /* 刚锁住时浏览器会报一串假的大位移，不能让镜头被甩歪 */ this.game.MouseMove(limit(e.movementX), -limit(e.movementY)); return; } if (performance.now() - this.fingerAt >= 1200) this.slide(e.clientX, e.clientY); });
    document.documentElement.addEventListener('mouseleave', e => { if (this.at) this.grips.forEach((g, i) => g.edge([e.clientX, e.clientY][i], [innerWidth, innerHeight][i])); this.at = null; });
    document.addEventListener('pointerlockchange', () => { this.lockedAt = performance.now(); this.asking = -1e9; const now = document.pointerLockElement === canvas; if (now === this.locked) return; this.locked = now; if (now) { document.getElementById('grab').classList.remove('on'); this.refused = this.nos = this.denied = 0; this.ever = true; this.at = null; } else { this.release(); if (this.want) this.lost(); } });
    document.addEventListener('pointerlockerror', () => { this.refused++; this.asking = -1e9; }); document.addEventListener('fullscreenchange', () => { this.game.SetFullscreen(!!document.fullscreenElement); this.tries = 0; this.lock(); }); // 有的浏览器全屏以后才肯锁鼠标
    for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, () => this.sound.wake(), { capture: true });
  }
  key(e, down) {
    if (this.typing && e.code !== 'Escape' && e.code !== 'Enter') return; if (this.typing && down) document.activeElement?.blur?.(); const name = KEYS[e.code]; if (!name || e.ctrlKey || e.metaKey || e.altKey) { if (!down && name) this.game.Key(name, false); return; }
    e.preventDefault(); if (down && e.repeat) return; this.used = 'keys'; const t = performance.now(); if (name === 'esc' && down) { if (t - this.lostAt < 350) return; this.escAt = t; } this.game.Key(name, down); if (down && name !== 'esc') this.ask();
  }
  release() { this.game.ReleaseAll(); if (this.touch) this.touch.reset(); }
  /// 玩的时候按 Esc，浏览器会先收回鼠标，按键不一定传得到游戏，所以鼠标被收回就当作按了 Esc
  lost() { const t = performance.now(); if (t - this.escAt < 350) return; this.lostAt = t; this.game.Key('esc', true); this.game.Key('esc', false); }
  /// 锁不住鼠标，但人在用鼠标玩：靠指针的位置来转镜头
  free() { return this.want && this.playing && !this.locked && this.used !== 'touch' && performance.now() - this.asking > 1200; }
  /// 趁着刚按了一下，再要一次。从来没成功过、又被拒绝了很多次的浏览器就不烦它了
  ask(clicked) { if (performance.now() - this.askedAt > 250 && (this.ever || this.refused < 40 || clicked)) this.lock(clicked); }
  lock(clicked) {
    if (!this.want || this.locked || this.used === 'touch' || !this.canvas.requestPointerLock) return; this.askedAt = performance.now(); clearTimeout(this.again);
    if (this.asking < 0 && this.nos < 3) this.asking = this.askedAt; // 等浏览器答复的这一下，指针会被它挪来挪去，不能算成滑鼠标；一直不答复就不等了
    // 刚按过 Esc，浏览器要等一秒多才肯再锁一次，所以多试几秒
    const failed = () => { this.nos++; if (clicked) this.denied++; this.asking = -1e9; clearTimeout(this.again); if (this.tries++ < 9) this.again = setTimeout(() => this.lock(), 450); };
    try { const p = this.canvas.requestPointerLock(); if (p?.catch) p.catch(failed); } catch { failed(); }
  }
  /// 没锁住鼠标时，指针挪了多少，镜头就转多少
  slide(x, y) {
    const was = this.at; this.at = [x, y]; if (!was || !this.free()) return; const [gx, gy] = this.grips, k = Math.min(.25, Math.max(.09, 300 / innerWidth)) / .09;
    this.game.MouseMove(gx.go(x - was[0], x, innerWidth) * k, -gy.go(y - was[1], y, innerHeight) * k); if (gx.side) this.tell();
  }
  /// 指针顶到边上了：告诉玩的人怎么办
  tell() {
    const t = performance.now(); if (t - this.toldAt < 15000 || this.told > 5) return; this.toldAt = t; this.told++; const el = document.getElementById('grab'); el.textContent = this.denied > 1 || !this.canvas.requestPointerLock ? '这个浏览器锁不住鼠标：转到边上时，往回拉一点再推，就能接着转。用 Chrome 或 Edge 打开会更顺' : '点一下鼠标左键，镜头就能一直转';
    el.classList.add('on'); clearTimeout(this.hush); this.hush = setTimeout(() => el.classList.remove('on'), 6000);
  }
  /// 每一帧：want 是游戏想不想锁住鼠标
  frame(want, playing) {
    const before = this.want; this.want = want; this.playing = playing; if (want && !before) { this.tries = 0; this.lock(); } if (!want && this.locked) { this.locked = false; document.exitPointerLock?.(); } this.canvas.style.cursor = want && (this.locked || this.free()) ? 'none' : '';
    this.pads();
  }
  pads() {
    let list = []; if (!this.padsOff) try { list = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected && p.axes.length >= 2); } catch { this.padsOff = true; }
    const t = this.touch?.on ? this.touch : null, n = list.length + (t ? 1 : 0); if (n !== this.padCount) { this.padCount = n; this.game.Pads(n); } let i = 0;
    if (t) this.game.Pad(i++, t.x, t.y, 0, 0, 0, 0, (t.jump ? 1 : 0) | (t.pull ? 2 : 0) | (t.back ? 4 : 0), 0);
    for (const p of list) { const b = k => !!p.buttons[k]?.pressed, [lx, ly] = dead(p.axes[0], p.axes[1]), [rx, ry] = dead(p.axes[2] || 0, p.axes[3] || 0), bits = (b(0) ? 1 : 0) | (b(2) ? 2 : 0) | (b(8) ? 4 : 0) | (b(9) ? 8 : 0); if (bits || lx || ly) { this.used = 'pad'; if (bits) this.sound.wake(); } this.game.Pad(i++, lx, -ly, rx, -ry, (b(15) ? 1 : 0) - (b(14) ? 1 : 0), (b(12) ? 1 : 0) - (b(13) ? 1 : 0), bits, p.buttons[7]?.value || 0); }
  }
}
/// 锁不住鼠标时，指针顶到窗口边上就没有位移了。这时往回拉的那一小段不算数，像把鼠标拿起来放回中间一样，
/// 再往外推就能接着转，所以往哪边都能一直转下去。镜头只跟着鼠标动，鼠标停它就停
class Grip {
  side = 0; back = 0; out = 0;
  edge(v, all) { if (v <= 1) this.side = -1; else if (v >= all - 2) this.side = 1; else return false; this.back = this.out = 0; return true; }
  go(d, v, all) {
    if (this.side && d) {
      if (Math.sign(d) === this.side) { this.out += Math.abs(d); if (this.out > 5) { d = this.out * this.side; this.side = 0; } else d = 0; }
      else { this.out = 0; this.back += Math.abs(d); if (this.back > all * .32) this.side = 0; else d = 0; } // 拉回来这么远还没停，就是真的想往回转
    }
    this.edge(v, all); return d;
  }
}
const limit = v => Math.max(-260, Math.min(260, v || 0)); // 有的浏览器偶尔会冒出一个特别大的数
const dead = (x, y) => { const m = Math.hypot(x, y); if (m < .125) return [0, 0]; const k = Math.min(1, (m - .125) / .8) / m; return [x * k, y * k]; };

/// 触屏：左边拖动走路，右边拖动转镜头，右下角是跳和收链。
/// 手指离开时，手机不一定会告诉网页（截屏、下拉通知、来电话的时候），所以每次有动静都对一遍还有哪些手指真的在屏幕上
export class Touch {
  constructor(root, input, game) {
    Object.assign(this, { root, input, game, on: false, shown: false, x: 0, y: 0, jump: false, pull: false, back: false, penAt: -1e9 }); input.touch = this; const make = (c, text) => { const d = document.createElement('div'); d.className = c; if (text) d.textContent = text; root.append(d); return d; };
    this.fingers = new Map(); this.area = make('area'); this.base = make('stick'); this.knob = document.createElement('i'); this.base.append(this.knob);
    this.keys = { jump: make('b jump', '跳'), pull: make('b pull', '收链'), back: make('b back', '回存档点'), menu: make('b menu', '菜单') }; const what = el => Object.keys(this.keys).find(k => this.keys[k] === el) || 'area', firm = { passive: false };
    root.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); if (performance.now() - this.penAt < 60) return; for (const t of e.changedTouches) this.down(t.identifier, t, what(t.target)); }, firm);
    root.addEventListener('touchmove', e => { if (e.cancelable) e.preventDefault(); for (const t of e.changedTouches) this.move(t.identifier, t, what(t.target)); }, firm);
    for (const n of ['touchend', 'touchcancel']) root.addEventListener(n, e => { if (e.cancelable) e.preventDefault(); for (const t of e.changedTouches) this.up(t.identifier, n === 'touchend'); }, firm);
    for (const n of ['touchstart', 'touchend', 'touchcancel']) addEventListener(n, e => this.sync([...e.touches, ...e.changedTouches]), { capture: true, passive: true });
    // 手写笔，还有不发触摸事件的浏览器
    const pen = e => e.pointerType === 'pen' || e.pointerType === 'touch' && !('ontouchstart' in window), id = e => 'p' + e.pointerId;
    root.addEventListener('pointerdown', e => { if (!pen(e)) return; e.preventDefault(); this.penAt = performance.now(); e.target.setPointerCapture?.(e.pointerId); this.down(id(e), e, what(e.target)); }); root.addEventListener('pointermove', e => { if (pen(e) && this.fingers.has(id(e))) this.move(id(e), e, 'area'); }); for (const n of ['pointerup', 'pointercancel']) addEventListener(n, e => this.up(id(e), n === 'pointerup'));
  }
  /// 已经不在屏幕上的手指，都当作抬起来了
  sync(touches) { const there = new Set([...touches].map(t => t.identifier)); for (const id of [...this.fingers.keys()]) if (typeof id === 'number' && !there.has(id)) this.up(id, false); }
  down(id, e, part) {
    if (!this.shown) return; this.up(id, false); const [x, y] = turn.at(e), now = performance.now(), f = { part, x, y, ox: x, oy: y, at: now };
    if (part === 'area') {
      const [wide, tall] = turn.size(), old = [...this.fingers.values()].find(f => f.part === 'walk'); f.part = 'look';
      // 左边已经有一根手指：它好一会儿没动，或者新手指就按在轮盘上，那轮盘归新手指，旧的多半早就抬起来了
      if (x < wide * .42 && (!old || now - old.at > 400 || Math.hypot(x - old.ox, y - old.oy) < tall * .22)) { if (old) old.part = 'gone'; this.stop(); f.part = 'walk'; this.base.style.left = x + 'px'; this.base.style.top = y + 'px'; this.base.classList.add('on'); }
    } else this.press(part, true);
    this.fingers.set(id, f);
  }
  move(id, e, part) {
    if (!this.shown) return; let f = this.fingers.get(id); if (!f) { if (part === 'area') this.down(id, e, part); return; } // 手指一直没离开，只是中间被打断过：接着用
    const [x, y] = turn.at(e), tall = turn.size()[1]; f.at = performance.now();
    if (f.part === 'walk') { const r = Math.min(70, tall * .17), dx = (x - f.ox) / r, dy = (y - f.oy) / r, m = Math.max(1, Math.hypot(dx, dy)); this.x = dx / m; this.y = -dy / m; this.knob.style.transform = `translate(${dx / m * r}px,${dy / m * r}px)`; }
    else if (f.part === 'look') { const k = 5.2 * 400 / Math.max(300, tall); this.game.MouseMove((x - f.x) * k, -(y - f.y) * k); }
    f.x = x; f.y = y;
  }
  up(id, lifted) {
    const f = this.fingers.get(id); if (!f) return; this.fingers.delete(id); if (f.part === 'walk') this.stop(); else if (f.part in this.keys && ![...this.fingers.values()].some(o => o.part === f.part)) this.press(f.part, false);
    if (f.part === 'menu' && lifted) { this.game.Key('esc', true); this.game.Key('esc', false); }
  }
  press(part, yes) { if (part !== 'menu') this[part] = yes; this.keys[part].classList.toggle('on', yes); }
  stop() { this.x = this.y = 0; this.knob.style.transform = ''; this.base.classList.remove('on'); }
  reset() { this.fingers.clear(); this.stop(); for (const k in this.keys) this.press(k, false); }
  show(yes) { if (yes === this.shown) return; this.shown = yes; this.root.classList.toggle('show', yes); if (!yes) this.reset(); }
}
