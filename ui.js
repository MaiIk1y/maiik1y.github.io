// 界面。Unity 里的每张图片、每段文字对应一个网页元素，位置和颜色由 C# 那边算好。
import { turn } from './turn.js?v=ed3c1534';
const css = c => `rgba(${c.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255))},${Math.max(0, Math.min(1, c[3])).toFixed(3)})`;
const FADE = 'linear-gradient(90deg,#000 0%,#000000f4 12%,#000000d7 25%,#000000ae 37%,#0000007f 50%,#00000050 62%,#00000027 75%,#0000000a 87%,#0000 100%)';

export class Panel {
  /// send(编号, 动作, x, y) 把点击交给游戏；typed(编号, 文字) 返回游戏接受后的文字；typing(是否在打字)
  constructor(root, { send, typed, typing, clicked }) { this.root = root; this.send = send; this.typed = typed; this.typing = typing; this.clicked = clicked; this.items = new Map(); this.scale = 1; this.touching = false; }

  receive(text) { const m = JSON.parse(text); if (m.make) this.make(m.make); if (m.set) this.update(m.scale, m.set); }

  make(list) {
    this.items.clear(); this.root.textContent = '';
    for (const d of list) {
      const el = document.createElement(d.kind === 'input' ? 'input' : 'div'), it = { d, el, w: 0, h: 0 }; el.className = 'u ' + (d.kind === 'text' ? 't' : d.kind); el.style.display = 'none';
      if (d.kind === 'text') { it.span = document.createElement('span'); it.span.style.textAlign = /Right/.test(d.align) ? 'right' : /^(Center|Top|Midline|Bottom)$/.test(d.align) ? 'center' : 'left'; el.style.alignItems = /^Top/.test(d.align) ? 'flex-start' : /^Bottom/.test(d.align) ? 'flex-end' : 'center'; it.span.style.whiteSpace = d.wrap ? 'pre-wrap' : 'pre'; el.append(it.span); }
      // 输入框：点进来先全选，接着打字就会换掉原来的内容，和 Unity 里一样
      if (d.kind === 'input') { el.type = 'text'; el.placeholder = d.hint || ''; el.autocomplete = 'off'; el.spellcheck = false; el.setAttribute('autocapitalize', 'characters'); el.style.textAlign = 'center'; let fresh = false; el.addEventListener('focus', () => { fresh = true; this.typing(true); }); el.addEventListener('click', () => { if (fresh) el.select(); fresh = false; }); el.addEventListener('blur', () => this.typing(false)); el.addEventListener('input', () => { const v = this.typed(d.field, el.value); if (v !== el.value) el.value = v; }); it.input = el; }
      if (d.sprite === 'logo' || /^who_/.test(d.sprite)) this.photo(it, d.sprite);
      if (d.focus) el.addEventListener('pointerdown', e => { e.preventDefault(); for (const o of this.items.values()) if (o.d.field === d.focus) o.el.focus(); });
      if (d.act) this.wire(el, d); else if (d.block) el.style.pointerEvents = 'auto'; this.items.set(d.id, it); this.root.append(el);
    }
  }
  /// 整张照原样显示的图片：标题图、角色头像
  photo(it, name) { it.el.style.background = `url(art/${name}.webp) center/contain no-repeat`; it.photo = true; }
  wire(el, d) {
    el.style.pointerEvents = 'auto'; el.style.cursor = 'pointer'; const at = e => turn.at(e).map(v => v / this.scale); let drag = false;
    el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') this.send(d.act, 'over', ...at(e)); }); el.addEventListener('pointerleave', () => this.send(d.act, 'out', 0, 0));
    el.addEventListener('pointerdown', e => { if (e.button) return; document.activeElement?.blur?.(); if (d.slide) { drag = true; el.setPointerCapture(e.pointerId); } this.send(d.act, 'down', ...at(e)); });
    el.addEventListener('pointermove', e => { if (drag) this.send(d.act, 'drag', ...at(e)); }); for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { drag = false; this.send(d.act, 'up', 0, 0); });
    el.addEventListener('click', e => { e.preventDefault(); this.send(d.act, 'click', ...at(e)); this.clicked(); });
  }

  update(scale, list) {
    if (scale !== this.scale) { this.scale = scale; this.root.style.transform = `scale(${scale})`; }
    for (const [id, on, box, color, text, fill, picture] of list) {
      const it = this.items.get(id); if (!it) continue; const { el, d } = it, s = el.style; if (!on) { s.display = 'none'; it.on = false; if (it.input && document.activeElement === el) el.blur(); continue; } if (!it.on) { s.display = d.kind === 'text' ? 'flex' : 'block'; it.on = true; }
      if (box) { const [x, y, w, h, k] = box; s.transform = `translate(${x}px,${y}px)` + (k === 1 ? '' : ` scale(${k})`); if (w !== it.w || h !== it.h) { it.w = w; it.h = h; s.width = w + 'px'; s.height = h + 'px'; this.shape(it); if (it.text != null && d.kind === 'text') this.fit(it); } }
      if (color) { if (it.photo) s.opacity = color[3]; else if (d.kind === 'img') { if (d.sprite === 'ui_outline') s.borderColor = css(color); else s.backgroundColor = css(color); } else { s.color = css(color); if (it.input) s.setProperty('--hint', css([color[0], color[1], color[2], color[3] * .45])); } }
      if (text) { it.text = text[0]; it.size = text[1]; if (it.input) { if (document.activeElement !== el) el.value = text[0]; s.fontSize = text[1] + 'px'; } else { it.span.textContent = text[0]; this.fit(it); } }
      if (picture) this.photo(it, picture);
      if (fill >= 0) s.clipPath = fill >= 1 ? '' : `inset(${((1 - fill) * 100).toFixed(2)}% 0 0 0)`;
    }
  }
  /// 圆角、描边、圆形：Unity 里用图片拼，网页里直接画，更清楚
  shape({ d, el, w, h }) {
    const s = el.style; if (d.kind !== 'img') return; if (d.sprite === 'ui_round' || d.sprite === 'ui_outline') { if (d.type === 3) { s.borderRadius = '33.3%'; return; } const b = Math.min(36 / d.mult, w / 2, h / 2); s.borderRadius = b * 32 / 36 + 'px'; if (d.sprite === 'ui_outline') { s.borderStyle = 'solid'; s.borderWidth = b * 5 / 36 + 'px'; } }
    else if (d.sprite === 'ui_circle') s.borderRadius = '50%'; else if (d.sprite === 'ui_fade') s.maskImage = s.webkitMaskImage = FADE;
  }
  /// 会自动缩小的文字：放不下就一点点变小
  fit(it) {
    const { d, span, w, h } = it; let z = d.auto ? d.auto[1] : it.size; span.style.fontSize = z + 'px'; if (!d.auto || !it.text) return; const range = document.createRange(), side = r => turn.on ? [r.height, r.width] : [r.width, r.height], k = () => { range.selectNodeContents(span); const b = side(range.getBoundingClientRect()), r = side(it.el.getBoundingClientRect())[0] / Math.max(1, w); return [b[0] / r, b[1] / r]; };
    let [a, b] = k(); while ((a > w + .5 || b > h + .5) && z > d.auto[0]) { z -= Math.max(.5, z * .02); span.style.fontSize = z + 'px'; [a, b] = k(); }
  }
}
