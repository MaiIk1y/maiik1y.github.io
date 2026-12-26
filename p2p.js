// 网址版的联机，不用登录。朋友的电脑和房主的电脑直接相连（WebRTC）；只有刚开始互相找的时候，要借用 PeerJS 的公共“接线员”。
//   朋友发：{v 版本}（敲门）、{i 操作, t 发出的时间, r 来回一趟多久}、{b} 报到、{x} 再见
//   房主发：{a 1 或拒绝的原因}、{s 状态, e 对方的时间, w 压了多久}、{b} 报到、{x} 再见
//   每一份都可能丢：操作和状态丢了有下一份；敲门没人应就再敲；拒绝和再见多说几遍
const now = () => performance.now(), ROOM = 'chainclimb-room-', BEAT = 400, SILENT = 10000; // 没事也每 0.4 秒报一次到；10 秒没动静就当断开了
// 帮两台电脑查到自己在外面的地址，好直接相连。谷歌的在中国大陆连不上，所以也放了大陆能用的：小米的和哔哩哔哩的。有一台回应就够
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.miwifi.com:3478', 'stun:stun.chat.bilibili.com:3478'] }];
const DOWN = '没能连上房间服务，等几秒再试一次。', BLOCKED = '找到房间了，但你们两边的网络连不通。换个网络再试一次，比如其中一个人改用手机热点。';
const LANES = 3, DIALS = 4; // 两台电脑之间开几条路：网络爱丢包时，浏览器会把一条路压得很慢，几条路轮着送就不会卡；进房间最多拨几次
let library; const load = () => library ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('./lib/peerjs.min.js', import.meta.url).href; s.onload = () => { fresh(); ok(window.Peer); }; s.onerror = () => { library = null; no({ type: 'network' }); }; document.head.append(s); });

/// PeerJS 的 reliable: false 只是“不用按顺序”，丢了的还是会一直重发。网络爱丢包时，旧数据堵在前面，画面能晚好几秒。这里改成丢了就算了，反正马上有新的
function fresh() { const make = RTCPeerConnection.prototype.createDataChannel; RTCPeerConnection.prototype.createDataChannel = function (name, how) { return make.call(this, name, how?.ordered === false ? { ...how, maxRetransmits: 0 } : how); }; }

export class Net {
  /// invited 是网址里带着的加入码；server 是测试时用的本机接线员
  constructor(game, { invited = '', server = '' } = {}) { this.game = game; this.invited = invited; this.server = server; this.state = ''; this.turn = 0; this.friends = new Map(); this.inbox = []; addEventListener('pagehide', () => this.bye()); }
  api() { return Promise.resolve(null); } // Claude 页面里才有的功能，这里没有
  tell() { }
  found() { return this.invited; }

  open(host, code, version) {
    this.close(); const turn = this.turn; Object.assign(this, { host, version, code: code.toUpperCase().replace(/[^A-Z0-9]/g, ''), state: 'wait', count: 0, out: null, agreed: false, trip: 0, fresh: 0, sentAt: 0, conn: null, ways: [] });
    this.enter(turn).catch(e => { if (turn !== this.turn) return; const why = e?.type || String(e?.message || e); console.warn('联机：' + why, e); this.state = why === 'missing' || why === 'peer-unavailable' ? 'missing' : why === 'blocked' ? BLOCKED : why === 'browser-incompatible' ? '这个浏览器太旧了，不能联机。请换新一点的 Chrome、Edge、Firefox 或 Safari。' : DOWN; this.hangUp(); });
  }
  async enter(turn) {
    if (this.code.length < 4) throw { type: 'missing' }; const Peer = await load(); if (turn !== this.turn) return;
    const [h, p] = this.server.split(':'), local = this.server ? { host: h, port: +p, path: '/', secure: false } : {}, peer = this.peer = new Peer(this.host ? ROOM + this.code : undefined, { debug: 0, config: { iceServers: this.server ? [] : ICE }, ...local });
    await new Promise((ok, no) => { peer.on('open', ok); peer.on('error', no); setTimeout(() => no({ type: 'network' }), 15000); }); if (turn !== this.turn) return;
    peer.on('disconnected', () => setTimeout(() => { if (turn === this.turn && !peer.destroyed && peer.disconnected) try { peer.reconnect(); } catch { } }, 1500)); // 和接线员断了线：已经连上的朋友不受影响，重连是为了让新朋友还能进来
    if (this.host) { peer.on('connection', c => c.metadata?.of ? this.widen(c, turn) : this.listen(c, turn)); this.state = 'ok'; return; }
    this.token = Math.random().toString(36).slice(2) + Date.now().toString(36); const lines = new Set(), dead = new Set();
    const c = await new Promise((ok, no) => { // 过几秒还没通就再拨一次，先通的那条算数
      const dial = () => { const l = peer.connect(ROOM + this.code, { reliable: false, serialization: 'json', metadata: { me: this.token } }), bad = () => { dead.add(l); if (dead.size >= DIALS) no({ type: 'blocked' }); }; if (l) { lines.add(l); l.on('open', () => ok(l)); l.on('error', bad); l.on('close', bad); } };
      dial(); const again = setInterval(() => { if (turn !== this.turn || lines.size >= DIALS || this.conn) clearInterval(again); else dial(); }, 5000); peer.on('error', no); setTimeout(() => no({ type: 'blocked' }), 24000);
    }); if (turn !== this.turn) return; this.conn = c; this.ways = [c]; this.listen(c, turn); for (const l of lines) if (l !== c) l.close();
    this.fresh = now(); this.post(c, { v: this.version }); this.state = 'ok';
  }
  /// （朋友）再开几条路。老版本的房主不认得，不会在上面说话，那就一直不用
  more(turn) { for (let i = 1; i < LANES; i++) { const c = this.peer?.connect(ROOM + this.code, { reliable: false, serialization: 'json', metadata: { of: this.token } }); if (!c) return; this.listen(c, turn, this.conn); c.on('data', () => { if (!this.ways.includes(c) && !c.gone) this.ways.push(c); }); } }
  /// （房主）已经进来的朋友又开了一条路
  widen(c, turn) { c.on('open', () => { const [main, f] = [...this.friends].find(([m]) => m.metadata?.me === c.metadata.of) || []; if (turn !== this.turn || !f || f.ways.length >= LANES) return c.close(); this.listen(c, turn, main); f.ways.push(c); this.sure(c, { b: 1 }, 2); }); }
  /// 挑一条空着的路，轮着用。都堵着就先不送，等一下直接送更新的，不让旧的排队
  way(who) { for (let i = 0; i < who.ways.length; i++) { const c = who.ways[who.next = ((who.next || 0) + 1) % who.ways.length]; if (c.open && !(c.dataChannel?.bufferedAmount > 0)) return c; } return null; }
  /// as 是这条路属于谁：同一个人的几条路，都算在他的第一条上
  listen(c, turn, as = c) { c.on('data', m => { if (turn === this.turn && m && typeof m === 'object' && this.inbox.length < 500) this.inbox.push([as, m]); }); c.on('close', () => { c.gone = true; const who = this.host ? this.friends.get(as) : this; if (who?.ways) who.ways = who.ways.filter(w => w !== c); }); c.on('error', e => console.warn('联机：和对方的连接出错', e?.type || e)); }
  post(c, m) { try { if (c.open) c.send(m); } catch { } }
  /// 会丢的线路上，重要的话多说几遍
  sure(c, m, more = 0) { this.post(c, m); this.post(c, m); if (more) setTimeout(() => this.sure(c, m, more - 1), 250); }
  bye() { for (const f of this.friends.values()) for (const c of f.ways) this.sure(c, { x: 1 }); if (this.conn) for (const c of this.ways) this.sure(c, { x: 1 }); }
  hangUp() { const p = this.peer; this.peer = this.conn = null; this.friends.clear(); this.inbox = []; if (p) setTimeout(() => p.destroy(), 400); } // 等“再见”发出去再挂断
  close() { this.turn++; this.bye(); this.hangUp(); this.state = ''; }

  /// 游戏要发数据：to 是朋友的编号，0 是发给房主。这一帧结束时一起发
  send(to, data) { if (this.state !== 'ok') return; if (!this.host) { this.out = data; return; } for (const f of this.friends.values()) if (f.id === to) f.out = data; }
  flush() {
    if (this.state !== 'ok') return; const t = now(), beat = t - this.sentAt > BEAT; let any = false;
    if (this.host) { for (const f of this.friends.values()) { if (!f.out && !beat) continue; const c = this.way(f); if (!c) continue; if (f.out) { this.post(c, { s: f.out, e: f.t || 0, w: f.t ? Math.round(t - f.at) : 0 }); f.out = null; any = true; } else this.post(c, { b: 1 }); } }
    else if (!this.agreed) { if (beat) this.post(this.conn, { v: this.version }); }
    else if (this.out || beat) { const c = this.way(this); if (c && this.out) { this.post(c, { i: this.out, t: Math.round(t), r: Math.round(this.trip) }); this.out = null; any = true; } else if (c) this.post(c, { b: 1 }); }
    if (any || beat) this.sentAt = t;
  }

  /// 每一帧开始时：看看谁来了、谁走了、发来了什么
  poll() { if (this.state !== 'ok') return; const got = this.inbox; this.inbox = []; if (this.host) this.lead(got, now()); else this.follow(got, now()); }

  lead(got, t) {
    for (const [c, m] of got) {
      let f = this.friends.get(c); if (m.x) { if (f) this.drop(c, f); continue; } if (!f) { if (typeof m.v !== 'string' || c.gone || c.refused) continue; this.friends.set(c, f = { id: 0, v: m.v.slice(0, 40), out: null, data: '', ways: [c] }); }
      f.last = t; if (m.t > (f.t || 0)) { f.t = m.t; f.at = t; if (m.r > 0) f.r = Math.min(3000, m.r); } if (f.id && m.v) this.post(c, { a: 1 }); if (f.id && typeof m.i === 'string' && m.i.length < 1400 && m.i !== f.data) { f.data = m.i; this.game.NetData(f.id, m.i); }
    }
    let slow = 0; for (const [c, f] of this.friends) {
      if (!f.ways.length || t - f.last > SILENT) { this.drop(c, f); continue; } // 几条路都断了才算走了
      slow = Math.max(slow, f.r || 0); if (f.id) continue;
      const why = this.game.PeerConnects(this.count + 1, f.v); if (why === 'wait') continue; if (why) this.sure(c, { a: why }, 3); else this.post(c, { a: 1 }); if (why) { c.refused = true; this.friends.delete(c); setTimeout(() => c.close(), 1500); } else f.id = ++this.count;
    }
    this.game.RoundTrip(slow / 1000);
  }
  drop(c, f) { this.friends.delete(c); if (f.id) this.game.PeerLeaves(f.id); setTimeout(() => { for (const w of new Set([c, ...f.ways])) w.close(); }, 400); }

  end(reason) { this.state = 'left'; this.hangUp(); this.game.HostGone(reason); }
  follow(got, t) {
    for (const [c, m] of got) {
      if (c !== this.conn) continue; this.fresh = t; if (m.x) return this.end('房主离开了，房间已经关闭。'); if (typeof m.a === 'string') return this.end(m.a.slice(0, 80)); if ((m.a === 1 || typeof m.s === 'string') && !this.agreed) { this.agreed = true; this.game.Accepted(); const turn = this.turn; setTimeout(() => { if (turn === this.turn && this.state === 'ok') this.more(turn); }, 800); }
      if (typeof m.s !== 'string' || m.s.length > 1400) continue; if (m.e > 0) { const trip = Math.max(0, Math.min(3000, t - m.e - (m.w || 0))); this.trip = this.trip ? this.trip * .9 + trip * .1 : trip; this.game.RoundTrip(this.trip / 1000); } this.game.NetData(0, m.s);
    }
    if (this.conn && !this.ways.length) return this.end('和房主断开了连接。'); if (t - this.fresh > SILENT) this.end('房主那边没有动静了，连接已经断开。');
  }
}
