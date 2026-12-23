// Procedural Web Audio API Synthesizer for HelioAcoustica Workshop

class AcousticWorkshopAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.masterGain = null;
    this.collectorVoices = new Map(); // collectorId -> { osc, gain }
    this.lastTickTime = 0;
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.enabled ? 0.35 : 0;
    this.masterGain.connect(this.ctx.destination);
  }

  resume() {
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.35 : 0, this.ctx.currentTime, 0.05);
    }
  }

  playTick() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastTickTime < 0.045) return;
    this.lastTickTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.025);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  updateCollectorVoice(id, freq, isLit, chargeRatio) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    let voice = this.collectorVoices.get(id);
    if (!voice) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0, now);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      voice = { osc, gain };
      this.collectorVoices.set(id, voice);
    }

    const targetGain = isLit && this.enabled ? 0.12 + chargeRatio * 0.14 : 0;
    voice.gain.gain.setTargetAtTime(targetGain, now, 0.06);
  }

  stopAllVoices() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [, voice] of this.collectorVoices) {
      voice.gain.gain.setTargetAtTime(0, now, 0.04);
      setTimeout(() => {
        try {
          voice.osc.stop();
          voice.osc.disconnect();
        } catch (_) {}
      }, 150);
    }
    this.collectorVoices.clear();
  }

  playLevelCompleteChord() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freqs = [261.63, 329.63, 392.0, 523.25]; // C major resonant chord
    freqs.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.06);

      gain.gain.setValueAtTime(0.001, now + i * 0.06);
      gain.gain.linearRampToValueAtTime(0.16, now + i * 0.06 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 1.4);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 1.5);
    });
  }
}

window.workshopAudio = new AcousticWorkshopAudio();
