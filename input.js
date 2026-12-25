// 键盘、鼠标、手柄、触屏。读到之后都交给游戏里原来的操作脚本，规则和 Unity 里一样。
import { turn } from './turn.js?v=138a2cf4';
const KEYS = { KeyA: 'a', KeyD: 'd', KeyS: 's', KeyW: 'w', KeyE: 'e', KeyR: 'r', Space: 'space', ShiftLeft: 'lshift', ShiftRight: 'rshift', Enter: 'enter', NumpadEnter: 'enter', Numpad0: 'num0', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Escape: 'esc', KeyP: 'esc' };

export class Input {
  constructor(game, canvas, sound) {
    this.game = game; this.canvas = canvas; this.sound = sound; this.typing = false; this.want = false; this.playing = false; this.locked = false; this.lostAt = this.escAt = this.askedAt = this.lockedAt = this.asking = -1e9; this.fingerAt = -1e9; this.ever = false; this.tries = 0; this.at = null; this.push = null; this.then = 0; this.padsOff = false; this.padCount = 0; this.touch = null; this.refused = 0; this.used = 'keys'; this.held = new Set();
    addEventListener('keydown', e => this.key(e, true)); addEventListener('keyup', e => this.key(e, false)); addEventListener('blur', () => this.release()); document.addEventListener('visibilitychange', () => document.hidden && this.release());
    canvas.addEventListener('contextmenu', e => e.preventDefault()); addEventListener('contextmenu', e => { if (this.playing) e.preventDefault(); });
    // 按一下鼠标或键盘，浏览器才肯把鼠标交给游戏，所以每次都顺便要一次
    for (const n of ['pointerdown', 'pointerup', 'click']) addEventListener(n, e => { if (e.pointerType === 'touch' || e.pointerType === 'pen') this.fingerAt = performance.now(); else this.ask(); }, { capture: true });
    addEventListener('mousedown', e => { if (this.playing && (this.locked || e.target === canvas)) this.game.MouseButton(e.button, true); }); addEventListener('mouseup', e => this.game.MouseButton(e.button, false));
    // 滑动鼠标就转镜头，不用按住。浏览器不肯锁住鼠标时，就看指针走了多远
    addEventListener('mousemove', e => { if (this.locked) { if (performance.now() - this.lockedAt < 180) return; /* 刚锁住时浏览器会报一串假的大位移，不能让镜头被甩歪 */ this.game.MouseMove(limit(e.movementX), -limit(e.movementY)); return; } if (performance.now() - this.fingerAt < 1200) return; const was = this.at; this.at = { x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY }; if (!this.free()) return; if (was) this.game.MouseMove(limit(e.screenX - was.sx), -limit(e.screenY - was.sy)); this.push = edge(e.clientX, e.clientY); });
    document.documentElement.addEventListener('mouseleave', () => { this.at = this.push = null; });
    document.addEventListener('pointerlockchange', () => { this.lockedAt = performance.now(); this.asking = -1e9; const now = document.pointerLockElement === canvas; if (now === this.locked) return; this.locked = now; if (now) { this.refused = 0; this.ever = true; this.at = this.push = null; } else { this.release(); if (this.want) this.lost(); } });
    document.addEventListener('pointerlockerror', () => { this.refused++; this.asking = -1e9; }); document.addEventListener('fullscreenchange', () => this.game.SetFullscreen(!!document.fullscreenElement));
    for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, () => this.sound.wake(), { capture: true });
  }
  key(e, down) {
    if (this.typing && e.code !== 'Escape' && e.code !== 'Enter') return; if (this.typing && down) document.activeElement?.blur?.(); const name = KEYS[e.code]; if (!name || e.ctrlKey || e.metaKey || e.altKey) { if (!down && name) this.game.Key(name, false); return; }
    e.preventDefault(); if (down && e.repeat) return; this.used = 'keys'; const t = performance.now(); if (name === 'esc' && down) { if (t - this.lostAt < 350) return; this.escAt = t; } this.game.Key(name, down); if (down && name !== 'esc') this.ask();
  }
  release() { this.push = null; this.game.ReleaseAll(); if (this.touch) this.touch.reset(); }
  /// 玩的时候按 Esc，浏览器会先收回鼠标，按键不一定传得到游戏，所以鼠标被收回就当作按了 Esc
  lost() { const t = performance.now(); if (t - this.escAt < 350) return; this.lostAt = t; this.game.Key('esc', true); this.game.Key('esc', false); }
  /// 锁不住鼠标，但人在用鼠标玩：靠指针的位置来转镜头
  free() { return this.want && this.playing && !this.locked && this.used !== 'touch' && performance.now() - this.asking > 1200; }
  /// 趁着刚按了一下，再要一次。从来没成功过、又被拒绝了很多次的浏览器就不烦它了
  ask() { if (performance.now() - this.askedAt > 250 && (this.ever || this.refused < 40)) this.lock(); }
  lock() {
    if (!this.want || this.locked || this.used === 'touch' || !this.canvas.requestPointerLock) return; this.askedAt = performance.now(); clearTimeout(this.again);
    if (this.asking < 0) this.asking = this.askedAt; // 等浏览器答复的这一下，指针会被它挪来挪去，不能算成滑鼠标；一直不答复就不等了
    // 刚按过 Esc，浏览器要等一秒多才肯再锁一次，所以多试几秒
    const failed = () => { this.asking = -1e9; clearTimeout(this.again); if (this.tries++ < 9) this.again = setTimeout(() => this.lock(), 450); };
    try { const p = this.canvas.requestPointerLock(); if (p?.catch) p.catch(failed); } catch { failed(); }
  }
  /// 每一帧：want 是游戏想不想锁住鼠标
  frame(want, playing) {
    const before = this.want; this.want = want; this.playing = playing; if (want && !before) { this.tries = 0; this.push = null; this.lock(); } if (!want && this.locked) { this.locked = false; document.exitPointerLock?.(); } this.canvas.style.cursor = want && (this.locked || this.free()) ? 'none' : '';
    // 指针顶到屏幕边上就走不动了，这时接着往那边转
    const now = performance.now(), dt = Math.min(.05, (now - this.then) / 1000); this.then = now; if (this.push && this.free()) this.game.MouseMove(this.push[0] * dt * 1700, -this.push[1] * dt * 700); this.pads();
  }
  pads() {
    let list = []; if (!this.padsOff) try { list = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected && p.axes.length >= 2); } catch { this.padsOff = true; }
    const t = this.touch?.on ? this.touch : null, n = list.length + (t ? 1 : 0); if (n !== this.padCount) { this.padCount = n; this.game.Pads(n); } let i = 0;
    if (t) this.game.Pad(i++, t.x, t.y, 0, 0, 0, 0, (t.jump ? 1 : 0) | (t.pull ? 2 : 0) | (t.back ? 4 : 0), 0);
    for (const p of list) { const b = k => !!p.buttons[k]?.pressed, [lx, ly] = dead(p.axes[0], p.axes[1]), [rx, ry] = dead(p.axes[2] || 0, p.axes[3] || 0), bits = (b(0) ? 1 : 0) | (b(2) ? 2 : 0) | (b(8) ? 4 : 0) | (b(9) ? 8 : 0); if (bits || lx || ly) { this.used = 'pad'; if (bits) this.sound.wake(); } this.game.Pad(i++, lx, -ly, rx, -ry, (b(15) ? 1 : 0) - (b(14) ? 1 : 0), (b(12) ? 1 : 0) - (b(13) ? 1 : 0), bits, p.buttons[7]?.value || 0); }
  }
}
/// 指针离窗口边上多近：里面是 0，顶到边上是 ±1
const edge = (x, y) => { const one = (v, all) => { const zone = Math.max(16, all * .025), a = 1 - v / zone, b = 1 - (all - 1 - v) / zone; return a > 0 ? -Math.min(1, a) : b > 0 ? Math.min(1, b) : 0; }, p = [one(x, innerWidth), one(y, innerHeight)]; return p[0] || p[1] ? p : null; };
const limit = v => Math.max(-260, Math.min(260, v || 0)); // 有的浏览器偶尔会冒出一个特别大的数
const dead = (x, y) => { const m = Math.hypot(x, y); if (m < .125) return [0, 0]; const k = Math.min(1, (m - .125) / .8) / m; return [x * k, y * k]; };

/// 触屏：左边拖动走路，右边拖动转镜头，右下角是跳和收链
export class Touch {
  constructor(root, input, game) {
    Object.assign(this, { root, input, game, on: false, x: 0, y: 0, jump: false, pull: false, back: false }); input.touch = this; const make = (c, text) => { const d = document.createElement('div'); d.className = c; if (text) d.textContent = text; root.append(d); return d; };
    this.area = make('area'); this.base = make('stick'); this.knob = document.createElement('i'); this.base.append(this.knob); const fingers = this.fingers = new Map();
    const hold = (el, name) => { const set = v => { this[name] = v; el.classList.toggle('on', v); }; el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); set(true); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, () => set(false)); return el; };
    hold(make('b jump', '跳'), 'jump'); hold(make('b pull', '收链'), 'pull'); hold(make('b back', '回存档点'), 'back'); const menu = make('b menu', '菜单'); menu.addEventListener('click', () => { game.Key('esc', true); game.Key('esc', false); });
    this.area.addEventListener('pointerdown', e => { e.preventDefault(); this.area.setPointerCapture(e.pointerId); const [x, y] = turn.at(e), left = x < turn.size()[0] * .42 && ![...fingers.values()].some(f => f.left); fingers.set(e.pointerId, { left, x, y, ox: x, oy: y }); if (left) { this.base.style.left = x + 'px'; this.base.style.top = y + 'px'; this.base.classList.add('on'); } });
    this.area.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (!f) return; const [x, y] = turn.at(e), tall = turn.size()[1]; if (f.left) { const r = Math.min(70, tall * .17), dx = (x - f.ox) / r, dy = (y - f.oy) / r, m = Math.max(1, Math.hypot(dx, dy)); this.x = dx / m; this.y = -dy / m; this.knob.style.transform = `translate(${dx / m * r}px,${dy / m * r}px)`; } else { const k = 5.2 * 400 / Math.max(300, tall); game.MouseMove((x - f.x) * k, -(y - f.y) * k); } f.x = x; f.y = y; });
    for (const n of ['pointerup', 'pointercancel']) this.area.addEventListener(n, e => { const f = fingers.get(e.pointerId); fingers.delete(e.pointerId); if (f?.left) this.stop(); });
  }
  stop() { this.x = this.y = 0; this.knob.style.transform = ''; this.base.classList.remove('on'); }
  reset() { this.fingers.clear(); this.stop(); this.jump = this.pull = this.back = false; for (const b of this.root.querySelectorAll('.b.on')) b.classList.remove('on'); }
  show(yes) { if (yes === this.shown) return; this.shown = yes; this.root.classList.toggle('show', yes); if (!yes) this.reset(); }
}
