// 键盘、鼠标、手柄、触屏。读到之后都交给游戏里原来的操作脚本，规则和 Unity 里一样。
import { turn } from './turn.js?v=08a30792';
const KEYS = { KeyA: 'a', KeyD: 'd', KeyS: 's', KeyW: 'w', KeyE: 'e', KeyR: 'r', Space: 'space', ShiftLeft: 'lshift', ShiftRight: 'rshift', Enter: 'enter', NumpadEnter: 'enter', Numpad0: 'num0', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', Escape: 'esc', KeyP: 'esc' };

export class Input {
  constructor(game, canvas, sound) {
    this.game = game; this.canvas = canvas; this.sound = sound; this.typing = false; this.want = false; this.playing = false; this.locked = false; this.lostAt = this.escAt = -1e9; this.padsOff = false; this.padCount = 0; this.touch = null; this.refused = 0; this.used = 'keys'; this.held = new Set();
    addEventListener('keydown', e => this.key(e, true)); addEventListener('keyup', e => this.key(e, false)); addEventListener('blur', () => this.release()); document.addEventListener('visibilitychange', () => document.hidden && this.release());
    canvas.addEventListener('contextmenu', e => e.preventDefault()); addEventListener('contextmenu', e => { if (this.playing) e.preventDefault(); });
    canvas.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; this.sound.wake(); if (!this.locked) { this.lock(); this.drag = true; try { canvas.setPointerCapture(e.pointerId); } catch { } } }); addEventListener('pointerup', () => this.drag = false);
    addEventListener('mousedown', e => { if (this.playing && (this.locked || e.target === canvas)) this.game.MouseButton(e.button, true); }); addEventListener('mouseup', e => this.game.MouseButton(e.button, false));
    addEventListener('mousemove', e => { if (this.locked || this.drag && this.playing) this.game.MouseMove(limit(e.movementX), -limit(e.movementY)); });
    document.addEventListener('pointerlockchange', () => { const now = document.pointerLockElement === canvas; if (now === this.locked) return; this.locked = now; if (now) { this.refused = 0; this.drag = false; } else { this.release(); if (this.want) this.lost(); } });
    document.addEventListener('pointerlockerror', () => this.refused++); document.addEventListener('fullscreenchange', () => this.game.SetFullscreen(!!document.fullscreenElement));
    for (const n of ['pointerdown', 'keydown', 'touchend']) addEventListener(n, () => this.sound.wake(), { capture: true });
  }
  key(e, down) {
    if (this.typing && e.code !== 'Escape' && e.code !== 'Enter') return; if (this.typing && down) document.activeElement?.blur?.(); const name = KEYS[e.code]; if (!name || e.ctrlKey || e.metaKey || e.altKey) { if (!down && name) this.game.Key(name, false); return; }
    e.preventDefault(); if (down && e.repeat) return; this.used = 'keys'; const t = performance.now(); if (name === 'esc' && down) { if (t - this.lostAt < 350) return; this.escAt = t; } this.game.Key(name, down);
  }
  release() { this.drag = false; this.game.ReleaseAll(); if (this.touch) this.touch.reset(); }
  /// 玩的时候按 Esc，浏览器会先收回鼠标，按键不一定传得到游戏，所以鼠标被收回就当作按了 Esc
  lost() { const t = performance.now(); if (t - this.escAt < 350) return; this.lostAt = t; this.game.Key('esc', true); this.game.Key('esc', false); }
  lock() {
    if (!this.want || this.locked || this.refused > 6 || this.used === 'touch' || !this.canvas.requestPointerLock) return; const failed = () => { this.refused++; clearTimeout(this.again); if (this.refused < 5) this.again = setTimeout(() => this.lock(), 450); };
    try { const p = this.canvas.requestPointerLock(); if (p?.catch) p.catch(failed); } catch { failed(); }
  }
  /// 每一帧：want 是游戏想不想锁住鼠标
  frame(want, playing) {
    const before = this.want; this.want = want; this.playing = playing; if (want && !before) { this.refused = 0; this.lock(); } if (!want && this.locked) { this.locked = false; document.exitPointerLock?.(); } this.canvas.style.cursor = want && this.locked ? 'none' : ''; this.pads();
  }
  pads() {
    let list = []; if (!this.padsOff) try { list = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected && p.axes.length >= 2); } catch { this.padsOff = true; }
    const t = this.touch?.on ? this.touch : null, n = list.length + (t ? 1 : 0); if (n !== this.padCount) { this.padCount = n; this.game.Pads(n); } let i = 0;
    if (t) this.game.Pad(i++, t.x, t.y, 0, 0, 0, 0, (t.jump ? 1 : 0) | (t.pull ? 2 : 0) | (t.back ? 4 : 0), 0);
    for (const p of list) { const b = k => !!p.buttons[k]?.pressed, [lx, ly] = dead(p.axes[0], p.axes[1]), [rx, ry] = dead(p.axes[2] || 0, p.axes[3] || 0), bits = (b(0) ? 1 : 0) | (b(2) ? 2 : 0) | (b(8) ? 4 : 0) | (b(9) ? 8 : 0); if (bits || lx || ly) { this.used = 'pad'; if (bits) this.sound.wake(); } this.game.Pad(i++, lx, -ly, rx, -ry, (b(15) ? 1 : 0) - (b(14) ? 1 : 0), (b(12) ? 1 : 0) - (b(13) ? 1 : 0), bits, p.buttons[7]?.value || 0); }
  }
}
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
