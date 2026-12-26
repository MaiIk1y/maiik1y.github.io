// 声音
import { SOUNDS } from './assets.js?v=ed3c1534';

export class Sound {
  constructor() { this.clips = {}; this.raw = {}; this.tapes = {}; this.wanted = new Set(); this.voices = new Map(); this.master = 1; this.ctx = null; const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { this.ctx = new A({ latencyHint: 'interactive' }); } catch { return; } this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination); }
  /// 每一层的环境声先原样收着，走到那一层才解开，离开就扔掉，省内存（手机上要紧）
  async decode(name, bytes) { if (!this.ctx) return; if (name.startsWith('around_')) { this.raw[name] = bytes; if (this.waiting(name).length) await this.open(name, bytes.slice(0)); } else await this.open(name, bytes); }
  /// 音乐方块的曲子：快走到时才下载，打开网页时不用等；走远了把解开的扔掉，下载好的留着
  async need(name, wanted) {
    if (!this.ctx) return; if (!wanted) { this.wanted.delete(name); if (![...this.voices.values()].some(v => v.clip === name)) delete this.clips[name]; return; } if (this.wanted.has(name)) return; this.wanted.add(name);
    for (let i = 1; !this.tapes[name] && this.wanted.has(name) && i < 9; i++) try { const r = await fetch('audio/' + SOUNDS[name][0]); if (!r.ok) throw new Error(r.status); this.tapes[name] = await r.arrayBuffer(); } catch (e) { console.warn('曲子没下载好，过一会儿再试：' + name, e); await new Promise(f => setTimeout(f, i * 2000)); }
    if (this.tapes[name] && this.wanted.has(name) && !this.clips[name]) await this.open(name, this.tapes[name].slice(0));
  }
  /// 放到第几秒了。还没响起来（没下载好，或者浏览器还不让出声）是 -1
  time(id) { const v = this.voices.get(id); if (!v?.node || this.ctx.state !== 'running') return -1; const [, , a, b] = SOUNDS[v.clip], t = (this.ctx.currentTime - v.began - (this.ctx.outputLatency || this.ctx.baseLatency || 0)) * v.pitch; return Math.max(0, a != null ? t % (b - a) : t); }
  waiting(name) { return [...this.voices].filter(([, v]) => v.want && !v.node && v.clip === name); }
  async open(name, bytes) {
    const loop = SOUNDS[name][2] != null; let how = this.ctx; if (loop) try { how = new OfflineAudioContext(1, 1, 32000); } catch { } // 长的循环声解成 32 kHz，少占三分之一内存
    try { this.clips[name] = await how.decodeAudioData(bytes); } catch (e) { console.warn('声音打不开：' + name, e); } const wait = this.waiting(name); for (const [id, v] of wait) this.play(id, v.clip, v.volume, v.pitch, v.loop); if (this.raw[name] && !wait.length) delete this.clips[name];
  }
  /// 浏览器规定：要先点一下或按一下键，才能出声
  wake() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }
  setMaster(v) { if (this.ctx && Math.abs(v - this.master) > .001) { this.master = v; this.out.gain.setTargetAtTime(v, this.ctx.currentTime, .02); } }
  play(id, clip, volume, pitch, loop) {
    if (!this.ctx) return; const buffer = this.clips[clip]; this.stop(id); if (buffer) this.clips[clip] = buffer; else { if (loop) { this.voices.set(id, { want: true, clip, volume, pitch, loop }); if (this.raw[clip]) this.open(clip, this.raw[clip].slice(0)); else if (clip.startsWith('song_')) this.need(clip, true); } return; } if (!loop && this.ctx.state !== 'running') return;
    const node = this.ctx.createBufferSource(), gain = this.ctx.createGain(); node.buffer = buffer; node.playbackRate.value = pitch; gain.gain.value = volume; node.connect(gain).connect(this.out); const range = SOUNDS[clip]; let from = 0; if (loop) { node.loop = true; if (range[2] != null) { node.loopStart = from = range[2]; node.loopEnd = range[3]; } }
    node.start(0, from); const v = { node, gain, clip, volume, pitch, loop, began: this.ctx.currentTime }; node.onended = () => { if (this.voices.get(id) === v) this.voices.delete(id); }; this.voices.set(id, v);
  }
  stop(id) { const v = this.voices.get(id); if (!v) return; this.voices.delete(id); if (this.raw[v.clip] && ![...this.voices.values()].some(o => o.clip === v.clip)) delete this.clips[v.clip]; if (v.node) { v.node.onended = null; const t = this.ctx.currentTime; v.gain.gain.setTargetAtTime(0, t, .012); try { v.node.stop(t + .08); } catch { } } }
  volume(id, volume) { const v = this.voices.get(id); if (!v) return; v.volume = volume; v.gain?.gain.setTargetAtTime(volume, this.ctx.currentTime, .03); }
}
