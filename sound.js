// 声音
import { SOUNDS } from './assets.js?v=9486b117';

export class Sound {
  constructor() { this.clips = {}; this.voices = new Map(); this.master = 1; this.ctx = null; const A = window.AudioContext || window.webkitAudioContext; if (!A) return; try { this.ctx = new A({ latencyHint: 'interactive' }); } catch { return; } this.out = this.ctx.createGain(); this.out.connect(this.ctx.destination); }
  async decode(name, bytes) { if (!this.ctx) return; try { this.clips[name] = await this.ctx.decodeAudioData(bytes); } catch (e) { console.warn('声音打不开：' + name, e); } const wait = [...this.voices].filter(([, v]) => v.want && !v.node && v.clip === name); for (const [id, v] of wait) this.play(id, v.clip, v.volume, v.pitch, v.loop); }
  /// 浏览器规定：要先点一下或按一下键，才能出声
  wake() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }
  setMaster(v) { if (this.ctx && Math.abs(v - this.master) > .001) { this.master = v; this.out.gain.setTargetAtTime(v, this.ctx.currentTime, .02); } }
  play(id, clip, volume, pitch, loop) {
    this.stop(id); if (!this.ctx) return; const buffer = this.clips[clip]; if (!buffer) { if (loop) this.voices.set(id, { want: true, clip, volume, pitch, loop }); return; } if (!loop && this.ctx.state !== 'running') return;
    const node = this.ctx.createBufferSource(), gain = this.ctx.createGain(); node.buffer = buffer; node.playbackRate.value = pitch; gain.gain.value = volume; node.connect(gain).connect(this.out); const range = SOUNDS[clip]; let from = 0; if (loop) { node.loop = true; if (range[2] != null) { node.loopStart = from = range[2]; node.loopEnd = range[3]; } }
    node.start(0, from); const v = { node, gain, clip, volume, pitch, loop }; node.onended = () => { if (this.voices.get(id) === v) this.voices.delete(id); }; this.voices.set(id, v);
  }
  stop(id) { const v = this.voices.get(id); if (!v) return; this.voices.delete(id); if (v.node) { v.node.onended = null; const t = this.ctx.currentTime; v.gain.gain.setTargetAtTime(0, t, .012); try { v.node.stop(t + .08); } catch { } } }
  volume(id, volume) { const v = this.voices.get(id); if (!v) return; v.volume = volume; v.gain?.gain.setTargetAtTime(volume, this.ctx.currentTime, .03); }
}
