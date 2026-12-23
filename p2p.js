// 网址版的联机，不用登录。朋友的电脑和房主的电脑直接相连（WebRTC）；只有刚开始互相找的时候，要借用 PeerJS 的公共“接线员”。
//   朋友发：{v 版本}（敲门）、{i 操作, t 发出的时间}、{b} 报到、{x} 再见
//   房主发：{a 1 或拒绝的原因}、{s 状态, e 对方的时间, w 压了多久}、{b} 报到、{x} 再见
const now = () => performance.now(), ROOM = 'chainclimb-room-', BEAT = 400, SILENT = 10000; // 没事也每 0.4 秒报一次到；10 秒没动静就当断开了
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478', 'turn:eu-0.turn.peerjs.com:3478?transport=tcp', 'turn:us-0.turn.peerjs.com:3478?transport=tcp'], username: 'peerjs', credential: 'peerjsp' }];
const DOWN = '没能连上房间服务，等几秒再试一次。', BLOCKED = '找到房间了，但你们两边的网络连不通。换个网络再试一次，比如其中一个人改用手机热点。';
let library; const load = () => library ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('./lib/peerjs.min.js', import.meta.url).href; s.onload = () => ok(window.Peer); s.onerror = () => { library = null; no({ type: 'network' }); }; document.head.append(s); });

export class Net {
  /// invited 是网址里带着的加入码；server 是测试时用的本机接线员
  constructor(game, { invited = '', server = '' } = {}) { this.game = game; this.invited = invited; this.server = server; this.state = ''; this.turn = 0; this.friends = new Map(); this.inbox = []; addEventListener('pagehide', () => this.bye()); }
  api() { return Promise.resolve(null); } // Claude 页面里才有的功能，这里没有
  tell() { }
  found() { return this.invited; }

  open(host, code, version) {
    this.close(); const turn = this.turn; Object.assign(this, { host, version, code: code.toUpperCase().replace(/[^A-Z0-9]/g, ''), state: 'wait', count: 0, out: null, agreed: false, trip: 0, fresh: 0, sentAt: 0, conn: null });
    this.enter(turn).catch(e => { if (turn !== this.turn) return; const why = e?.type || String(e?.message || e); console.warn('联机：' + why, e); this.state = why === 'missing' || why === 'peer-unavailable' ? 'missing' : why === 'blocked' ? BLOCKED : why === 'browser-incompatible' ? '这个浏览器太旧了，不能联机。请换新一点的 Chrome、Edge、Firefox 或 Safari。' : DOWN; this.hangUp(); });
  }
  async enter(turn) {
    if (this.code.length < 4) throw { type: 'missing' }; const Peer = await load(); if (turn !== this.turn) return;
    const [h, p] = this.server.split(':'), local = this.server ? { host: h, port: +p, path: '/', secure: false } : {}, peer = this.peer = new Peer(this.host ? ROOM + this.code : undefined, { debug: 0, config: { iceServers: this.server ? [] : ICE }, ...local });
    await new Promise((ok, no) => { peer.on('open', ok); peer.on('error', no); setTimeout(() => no({ type: 'network' }), 15000); }); if (turn !== this.turn) return;
    peer.on('disconnected', () => setTimeout(() => { if (turn === this.turn && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch { } }, 1500)); // 和接线员断了线：已经连上的朋友不受影响，重连是为了让新朋友还能进来
    if (this.host) { peer.on('connection', c => this.listen(c, turn)); this.state = 'ok'; return; }
    const c = this.conn = peer.connect(ROOM + this.code, { reliable: false, serialization: 'json' }); this.listen(c, turn);
    await new Promise((ok, no) => { c.on('open', ok); c.on('error', () => no({ type: 'blocked' })); c.on('close', () => no({ type: 'blocked' })); peer.on('error', no); setTimeout(() => no({ type: 'blocked' }), 20000); }); if (turn !== this.turn) return; this.fresh = now(); this.post(c, { v: this.version }); this.state = 'ok';
  }
  listen(c, turn) { c.on('data', m => { if (turn === this.turn && m && typeof m === 'object' && this.inbox.length < 500) this.inbox.push([c, m]); }); c.on('close', () => { c.gone = true; }); c.on('error', e => console.warn('联机：和对方的连接出错', e?.type || e)); }
  post(c, m) { try { if (c.open && !(c.dataChannel?.bufferedAmount > 60000)) c.send(m); } catch { } }
  bye() { for (const c of this.friends.keys()) this.post(c, { x: 1 }); if (this.conn) this.post(this.conn, { x: 1 }); }
  hangUp() { const p = this.peer; this.peer = this.conn = null; this.friends.clear(); this.inbox = []; if (p) setTimeout(() => p.destroy(), 400); } // 等“再见”发出去再挂断
  close() { this.turn++; this.bye(); this.hangUp(); this.state = ''; }

  /// 游戏要发数据：to 是朋友的编号，0 是发给房主。这一帧结束时一起发
  send(to, data) { if (this.state !== 'ok') return; if (!this.host) { this.out = data; return; } for (const f of this.friends.values()) if (f.id === to) f.out = data; }
  flush() {
    if (this.state !== 'ok') return; const t = now(), beat = t - this.sentAt > BEAT; let any = false;
    if (this.host) { for (const [c, f] of this.friends) if (f.out) { this.post(c, { s: f.out, e: f.t || 0, w: f.t ? Math.round(t - f.at) : 0 }); f.out = null; any = true; } else if (beat) this.post(c, { b: 1 }); }
    else if (this.out && this.agreed) { this.post(this.conn, { i: this.out, t: Math.round(t) }); this.out = null; any = true; } else if (beat) this.post(this.conn, this.agreed ? { b: 1 } : { v: this.version });
    if (any || beat) this.sentAt = t;
  }

  /// 每一帧开始时：看看谁来了、谁走了、发来了什么
  poll() { if (this.state !== 'ok') return; const got = this.inbox; this.inbox = []; if (this.host) this.lead(got, now()); else this.follow(got, now()); }

  lead(got, t) {
    for (const [c, m] of got) {
      let f = this.friends.get(c); if (m.x) { if (f) this.drop(c, f); continue; } if (!f) { if (typeof m.v !== 'string' || c.gone || c.refused) continue; this.friends.set(c, f = { id: 0, v: m.v.slice(0, 40), out: null, data: '' }); }
      f.last = t; if (m.t > 0) { f.t = m.t; f.at = t; } if (f.id && typeof m.i === 'string' && m.i.length < 1400 && m.i !== f.data) { f.data = m.i; this.game.NetData(f.id, m.i); }
    }
    for (const [c, f] of this.friends) {
      if (c.gone || t - f.last > SILENT) { this.drop(c, f); continue; } if (f.id) continue;
      const why = this.game.PeerConnects(this.count + 1, f.v); if (why === 'wait') continue; this.post(c, { a: why || 1 }); if (why) { c.refused = true; this.friends.delete(c); setTimeout(() => c.close(), 1500); } else f.id = ++this.count;
    }
  }
  drop(c, f) { this.friends.delete(c); if (f.id) this.game.PeerLeaves(f.id); setTimeout(() => c.close(), 400); }

  end(reason) { this.state = 'left'; this.hangUp(); this.game.HostGone(reason); }
  follow(got, t) {
    for (const [c, m] of got) {
      if (c !== this.conn) continue; this.fresh = t; if (m.x) return this.end('房主离开了，房间已经关闭。'); if (typeof m.a === 'string') return this.end(m.a.slice(0, 80)); if (m.a === 1 && !this.agreed) { this.agreed = true; this.game.Accepted(); }
      if (typeof m.s !== 'string' || m.s.length > 1400) continue; if (m.e > 0) { const trip = Math.max(0, Math.min(3000, t - m.e - (m.w || 0))); this.trip = this.trip ? this.trip * .9 + trip * .1 : trip; this.game.RoundTrip(this.trip / 1000); } this.game.NetData(0, m.s);
    }
    if (this.conn?.gone) return this.end('和房主断开了连接。'); if (t - this.fresh > SILENT) this.end('房主那边没有动静了，连接已经断开。');
  }
}
