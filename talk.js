// “告诉 Claude 哪里要改”：把你写的话，连同当前位置、难度、画质一起发到你和 Claude 的对话里。
export class Talk {
  constructor(net, input, place) {
    this.net = net; this.input = input; this.place = place; const $ = id => document.getElementById(id); this.bar = $('corner'); this.open = $('tell'); this.say = $('say'); this.form = $('note'); this.text = $('words'); this.done = $('sent'); this.can = 'off';
    this.open.addEventListener('click', () => { this.form.hidden = false; this.done.textContent = ''; this.check(); this.text.focus(); }); $('never').addEventListener('click', () => this.close()); for (const [n, on] of [['focus', true], ['blur', false]]) this.text.addEventListener(n, () => { input.typing = on; if (on) input.release(); });
    this.form.addEventListener('submit', e => { e.preventDefault(); this.send(); }); this.text.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') this.close(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) this.form.requestSubmit(); });
  }
  async check() { const api = await this.net.api(); this.api = api; try { this.can = api ? await api.canSendToClaudeSession() : 'off'; } catch { this.can = 'off'; } const can = /^available(_if_summoned)?$/.test(this.can); this.open.hidden = !can; this.say.hidden = can; } // 直接发不了的人（比如朋友），给一个留言按钮
  close() { this.form.hidden = true; this.text.blur(); }
  send() {
    const words = this.text.value.replace(/[\p{Cf}\p{Co}\u0000-\u0008\u000b-\u001f]/gu, '').trim().slice(0, 900); if (!words) { this.done.textContent = '先写一句想改什么'; return; }
    let job; try { job = this.api.sendToClaudeSession({ label: '试玩反馈：' + words.slice(0, 40), feedback: words, ...this.place() }, { deliver: 'send', attachPresence: false }); } catch (e) { job = Promise.reject(e); } // 一定要在点击的当下就发，不能先等别的
    this.done.textContent = '正在发……'; job.then(r => { this.text.value = ''; this.done.textContent = r?.to === 'new' ? '已经交给 Claude' : '已经放进对话，看一眼聊天框'; setTimeout(() => this.close(), 1800); }).catch(e => { this.done.textContent = e?.code === 'rate_limited' ? '发得太快了，等一会儿再发' : '没发出去。可以直接在聊天里告诉 Claude'; });
  }
  /// 只在标题和暂停菜单里露出来
  show(yes) { if (yes === this.shown) return; this.shown = yes; this.bar.classList.toggle('show', yes); if (yes) this.check(); else if (!this.form.hidden) this.close(); }
}
