// 网页试玩版的主程序：下载 → 启动游戏 → 每一帧让 C# 算、让网页画。
// 玩法、手感、关卡、界面都来自 Unity 工程里的同一批 C# 脚本（编译在 engine/ 里），这里只负责“显示器、键盘和音箱”。
import { ART, SOUNDS, FILES, FONT, ENGINE, THINGS } from './assets.js?v=7dd4bba6';
import { turn, steady } from './turn.js?v=7dd4bba6';

const SITE = !window.claude && !/claude/.test(location.hostname); // 是放在普通网址上的版本（不用登录），还是 Claude 里的页面
const DESK = location.protocol === 'game:'; // 装在电脑上的版本（Mac、Windows）
const LINK = DESK ? document.querySelector('meta[property="og:url"]')?.content || '' : SITE ? location.origin + location.pathname : 'https://claude.ai/artifact/2chdsaQ1paUGK1MYTUtYMD'; // 这个页面自己的地址，复制加入码时一起带上
const $ = id => document.getElementById(id), store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { } } };
const test = new URLSearchParams(location.hash.slice(1).replace(/^\w+$/, '')); // 测试时用
const invited = (/^#([A-Za-z0-9]{6})$/.exec(location.hash)?.[1] || test.get('room') || '').toUpperCase(); // 朋友发来的网址，后面带着加入码

turn.fit(); addEventListener('resize', turn.fit); let refit = () => turn.fit(), input = null; steady(() => !!input?.typing, () => refit()); if (matchMedia('(pointer: coarse)').matches) $('how').textContent = '手机横过来拿。左边拖动走路，右边拖动转镜头，右下角是跳和收链';

// ───────── 进度条：按真实下载的字节数走 ─────────
const total = Object.values(ART).reduce((a, b) => a + b[1], 0) + Object.entries(SOUNDS).reduce((a, [name, b]) => name.startsWith('song_') ? a : a + b[1], 0) + FONT + THINGS + Object.values(ENGINE).reduce((a, b) => a + b, 0); let got = 0, shown = -1;
function progress(more) { got += more; const p = Math.min(99, Math.floor(got / total * 100)); if (p === shown) return; shown = p; $('bar').style.width = p + '%'; $('state').textContent = DESK ? `正在打开 ${p}%` : `正在下载 ${p}%（共 ${(total / 1048576).toFixed(0)} MB）`; }
async function download(url, tries = 3) {
  for (let i = 1; ; i++) { let mine = 0; try { const r = await fetch(url + '?v=7dd4bba6'); if (!r.ok) throw new Error(url + ' ' + r.status); if (!r.body) { const b = await r.arrayBuffer(); progress(b.byteLength); return b; } const read = r.body.getReader(), parts = []; for (;;) { const { done, value } = await read.read(); if (done) break; parts.push(value); mine += value.length; progress(value.length); } const out = new Uint8Array(mine); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out.buffer; } catch (e) { progress(-mine); if (i >= tries) throw e; await new Promise(k => setTimeout(k, 600 * i)); } }
}
async function image(file) { const bytes = await download('art/' + file), type = /webp$/.test(file) ? 'image/webp' : /png$/.test(file) ? 'image/png' : 'image/jpeg', i = new Image(); i.src = URL.createObjectURL(new Blob([bytes], { type })); await i.decode(); return i; }

$('hide').addEventListener('click', () => { $('trouble').hidden = true; });
function trouble(text) { console.error(text); const box = $('trouble'); $('why').textContent = String(text).slice(0, 700); box.hidden = false; }
addEventListener('error', e => trouble(e.message + (e.filename ? `（${e.filename.split('/').pop()}:${e.lineno}）` : ''))); addEventListener('unhandledrejection', e => { const t = String(e.reason?.stack || e.reason); if (!/pointer|fullscreen|NotAllowed|user gesture/i.test(t)) trouble(t); });

async function start(kept) {
  if (typeof WebAssembly !== 'object') throw new Error('这个浏览器太旧了，请换新一点的 Chrome、Edge、Firefox 或 Safari。');
  progress(0); const { Sound } = await import('./sound.js?v=7dd4bba6'), sound = new Sound(), pictures = {}, wait = [];
  const engine = (async () => { const { dotnet } = await import('./engine/dotnet.js?v=7dd4bba6'); return dotnet.withResourceLoader((type, name, url) => type === 'dotnetjs' ? url : download(url).then(b => new Response(b, { headers: { 'Content-Type': /wasm$/.test(name) ? 'application/wasm' : 'application/octet-stream' } }))).create(); })();
  const lib = import('./render.js?v=7dd4bba6'); for (const [name, [file]] of Object.entries(ART)) if (file !== 'logo.webp') wait.push(image(file).then(i => pictures[name] = i)); else wait.push(image(file)); // logo 由界面自己显示，先放进缓存
  wait.push(download('art/font.woff2').then(async b => { const f = new FontFace('Game', b); document.fonts.add(await f.load()); })); for (const [name, [file]] of Object.entries(SOUNDS)) if (!name.startsWith('song_')) /* 音乐方块的曲子快走到时才下载 */ wait.push(download('audio/' + file).then(b => { sound.decode(name, b); }));
  const things = Promise.all([lib, download('art/things.wasm')]).then(([{ unpack }, b]) => unpack(b)); const [runtime, { View, texture }, models] = await Promise.all([engine, lib, things, ...wait]); $('bar').style.width = '100%'; $('state').textContent = '正在搭关卡……'; await new Promise(r => setTimeout(r, 40));

  const { Panel } = await import('./ui.js?v=7dd4bba6'), { Input, Touch } = await import('./input.js?v=7dd4bba6'), { Net } = await import(SITE ? './p2p.js?v=7dd4bba6' : './net.js'), { Talk } = await import('./talk.js?v=7dd4bba6'), canvas = $('view'), view = new View(canvas, Object.fromEntries(Object.entries(pictures).map(([k, i]) => [k, texture(i)])), models); let input = null;
  const bytes = m => m.slice().buffer, exports = await runtime.getAssemblyExports(runtime.getConfig().mainAssemblyName), game = exports.Web;
  const net = new Net(game, { invited, server: test.get('peer') || '' }); net.api();
  const panel = new Panel($('ui'), { send: (id, what, x, y) => game.UiEvent(id, what, x, y), typed: (id, v) => { const m = v.length > 12 && /(?:加入码[：:\s]*|#)([A-Za-z0-9]{6})(?![A-Za-z0-9])/.exec(v); return game.UiText(id, m ? m[1].toUpperCase() : v.slice(0, 12)); }, typing: on => { game.SetTyping(on); input.typing = on; if (on) input.release(); }, clicked: () => { input.used = input.last; } });
  runtime.setModuleImports('web', {
    mesh: (id, name, v, n, t, index, subs) => view.mesh(id, new Float32Array(bytes(v)), new Float32Array(bytes(n)), new Float32Array(bytes(t)), new Int32Array(bytes(index)), new Int32Array(bytes(subs))),
    thing: (id, name) => view.thing(id, name), material: (id, text) => view.material(id, JSON.parse(text)), setup: text => view.setup(JSON.parse(text)), nodes: text => view.change(JSON.parse(text)), ui: text => panel.receive(text),
    play: (id, clip, volume, pitch, loop) => sound.play(id, clip, volume, pitch, loop), stop: id => sound.stop(id), volume: (id, v) => sound.volume(id, v), need: (clip, wanted) => sound.need(clip, wanted), time: id => sound.time(id),
    netOpen: (host, code, version) => net.open(host, code, version), netState: () => net.state, netSend: (to, data) => net.send(to, data), netClose: () => net.close(), netFound: () => net.found(),
    quit: () => window.close(),
    copy: text => { const code = /^[A-Z0-9]{6}$/.test(text); navigator.clipboard?.writeText(!code ? text : SITE ? `来玩《锁链攀登》！加入码：${text}（装了电脑版就点“和朋友联机”填进去）。没装的话，点开就能一起玩：${LINK}#${text}` : `来玩《锁链攀登》！打开 ${LINK} ，点“和朋友联机”，加入码：${text}`).catch(() => {}); }, save: text => store.set('chainclimb', text), log: (text, bad) => bad ? trouble(text) : console.log(text),
  });
  game.SetSite(SITE); game.SetDesk(DESK); game.Start(FILES, store.get('chainclimb') || '', test.get('seed') ? +test.get('seed') : Math.random() * 1e9 | 0); const base = game.Memory() / 4;
  input = new Input(game, canvas, sound); const touch = new Touch($('touch'), input, game), hand = e => { /* 带触摸屏的电脑：用手指就显示触屏按钮，用鼠标就收起来，不然会挡住鼠标 */ const finger = e.pointerType !== 'mouse'; if (!finger && touch.on) input.last = input.used = 'mouse'; if (touch.on !== finger) { touch.on = finger; game.SetTouch(finger); } }; addEventListener('pointerdown', e => { input.last = input.used = e.pointerType === 'mouse' ? 'mouse' : 'touch'; hand(e); }, { capture: true }); addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && touch.on && (e.movementX || e.movementY)) hand(e); }, { capture: true }); if (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches) { touch.on = true; game.SetTouch(true); input.used = input.last = 'touch'; }
  removeEventListener('resize', turn.fit); const fit = () => { if (input.typing) return; const [w, h] = turn.fit(); game.Resize(w, h); view.resize(w, h, Math.min(2, devicePixelRatio || 1)); }; addEventListener('resize', fit); addEventListener('focusout', () => setTimeout(fit, 300)); fit(); refit = fit; /* 打字时弹出的键盘会改变页面大小，等打完再量 */ 
  if (test.get('q')) view.setQuality(+test.get('q')); else { view.setQuality(Math.min(4, Math.max(0, (parseInt(store.get('chainclimb-quality')) || 0) - 1))); store.set('chainclimb-quality', view.level); } // 从上次的画质往好里抬一档开始，偶尔卡一次就不会一直糊着

  /// 发反馈时附上：在哪里、什么难度、快不快
  const place = () => { const s = JSON.parse(game.Probe()); return { stage: s.stage, mode: ['轻松', '硬核', '岩浆上涨'][s.mode] || '', players: (s.players || []).map(p => p.pos.map(v => +v.toFixed(1)).join(',')), checkpoint: s.checkpoint ?? -1, yaw: Math.round(s.yaw), online: game.Online(), fps: stats.each ? Math.round(1000 / stats.each) : 0, quality: view.level, screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`, gpu: view.gpu.slice(0, 120), save: game.Snapshot() }; };
  const talk = new Talk(net, input, place); setInterval(() => { if (document.hidden || stats.hold) return; const s = JSON.parse(game.Probe()), p = s.players?.[0]; net.tell(s.stage === 'Playing' && p ? { mode: ['轻松', '硬核', '岩浆上涨'][s.mode], height: Math.round(p.pos[1]), x: Math.round(p.pos[0]), z: Math.round(p.pos[2]), checkpoint: s.checkpoint } : { menu: 'title' }); }, 3000);

  // ───────── 每一帧 ─────────
  const stats = window.trial = { game, view, input, sound, panel, net, talk, frames: 0, logic: 0, draw: 0, hold: false, step }; let last = performance.now(), full = false, slow = 0, count = 0, since = last, changedAt = last + 3000;
  function step(dt, unseen) {
    const a = performance.now(); net.poll(); game.Frame(dt); net.flush(); const F = runtime.localHeapViewF32(), o = base; view.read(F, o); const b = performance.now(); if (!unseen) view.render(); const c = performance.now(); stats.logic += b - a; stats.draw += c - b; stats.frames++;
    sound.setMaster(F[o + 40]); const lock = F[o + 38] > .5; input.frame(lock, F[o + 41] > .5 && F[o + 42] < .5); touch.show(touch.on && lock); talk.show(F[o + 42] > .5); const wish = F[o + 39] > .5; if (wish !== full) { full = wish; if (wish && !document.fullscreenElement) (document.documentElement.requestFullscreen?.() || Promise.reject()).catch(() => { full = false; game.SetFullscreen(false); }); else if (!wish && document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); }
  }
  // 画面跟不上就自动降一档画质（刚打开的头 4 秒不算，那时本来就忙）。降到最低也没变快，说明慢的不是显卡（比如省电模式只给 30 帧），就恢复原来的画质，不再动它
  let tuned = null; function tune(each) { tuned ||= { level: view.level, each }; if (view.level < 4) view.setQuality(view.level + 1); else { tuned.done = true; if (each > tuned.each * .9) view.setQuality(tuned.level); } store.set('chainclimb-quality', view.level); }
  function loop(now) {
    requestAnimationFrame(loop); drawnAt = performance.now(); if (stats.hold) { last = now; return; } const dt = Math.min(.25, Math.max(0, (now - last) / 1000)); last = now; step(dt); count++;
    if (now - since > 1000) { const each = (now - since) / count, logic = stats.logic / stats.frames; stats.each = each; stats.each1 = logic; since = now; count = 0; stats.logic = stats.draw = stats.frames = 0; if (document.hidden || now - changedAt < 1200 || test.get('q')) return; slow = each > 21 && logic < each * .6 ? slow + 1 : 0; if (slow >= 2 && !tuned?.done) { slow = 0; changedAt = now; tune(each); } }
  }
  // 切到别的窗口时，浏览器会停掉画面，或者一秒只画一两次（有时还不告诉网页）。联机时不能停，否则房间里的朋友会跟着卡住。所以画面停了 0.1 秒以上，就由后台计时器推着走
  let drawnAt = performance.now();
  try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),33)'], { type: 'text/javascript' }))); w.onmessage = () => { const t = performance.now(); if (stats.hold || !document.hidden && t - drawnAt < 100 || !game.Online() && net.state !== 'wait') return; const dt = Math.min(.25, (t - last) / 1000); if (dt < .025) return; last = t; step(dt, true); }; } catch { }
  step(0); step(.016); if (SITE && invited) { game.OpenOnline(); step(.016); } if (kept?.play) game.Restore(kept.play); window.claude?.hot?.snapshot?.(() => ({ play: game.Snapshot() })); requestAnimationFrame(t => { last = t; since = t; loop(t); }); $('load').classList.add('done'); setTimeout(() => $('load').remove(), 700); document.title = document.title; window.ready = true;
}
const go = kept => start(kept || {}).catch(e => { const no3d = /WebGL/i.test(e?.message || ''); $('state').textContent = no3d ? '这个浏览器现在画不了 3D 画面。请在浏览器设置里搜“图形加速”（或“硬件加速”），打开后重启浏览器；还不行就换最新版的 Chrome 或 Edge。' : '没能启动'; if (no3d) console.error(e); else trouble(e?.stack || e); }); if (window.claude?.hot?.ready) window.claude.hot.ready(go); else go(window.claude?.hot?.data);
