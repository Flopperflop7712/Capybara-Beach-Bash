// Procedural Web Audio API sound engine (zero external audio files / zero 404s)

class CappyAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private oceanNode: AudioBufferSourceNode | null = null;
  private oceanGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;

  private musicVolume = 0.35;
  private sfxVolume = 0.7;
  private muted = false;
  private unlocked = false;

  public unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);
      this.unlocked = true;
      this.startOceanAmbience();
    } catch {
      // Audio unsupported
    }
  }

  public applySettings(musicVol: number, sfxVol: number, muted: boolean) {
    this.musicVolume = musicVol;
    this.sfxVolume = sfxVol;
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
    }
    if (this.oceanGain && this.ctx) {
      this.oceanGain.gain.setTargetAtTime(muted ? 0 : sfxVol * 0.08, this.ctx.currentTime, 0.1);
    }
  }

  private startOceanAmbience() {
    if (!this.ctx || !this.masterGain || this.oceanNode) return;
    const len = this.ctx.sampleRate * 3;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 1.8 * (0.6 + 0.4 * Math.sin((i / len) * Math.PI * 2));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : this.sfxVolume * 0.08;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
    this.oceanNode = src;
    this.oceanGain = gain;
  }

  public startMusic() {
    this.unlock();
    if (this.musicTimer !== null) return;
    // Cheerful tropical marimba/ukulele chord loop (C - G - Am - F pentatonic vibes)
    const notes = [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 783.99, 880.0, 523.25, 698.46, 880.0, 783.99, 659.25, 587.33, 523.25, 392.0];
    const bass = [130.81, 130.81, 196.0, 196.0, 220.0, 220.0, 174.61, 174.61];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.muted || this.musicVolume <= 0.01) return;
      if (this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const n = notes[this.musicStep % notes.length];
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(this.musicVolume * 0.14, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.24);

      if (this.musicStep % 2 === 0) {
        const b = bass[(this.musicStep / 2) % bass.length];
        const bOsc = this.ctx.createOscillator();
        const bGain = this.ctx.createGain();
        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(b, now);
        bGain.gain.setValueAtTime(0.0001, now);
        bGain.gain.linearRampToValueAtTime(this.musicVolume * 0.12, now + 0.02);
        bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
        bOsc.connect(bGain);
        bGain.connect(this.masterGain);
        bOsc.start(now);
        bOsc.stop(now + 0.38);
      }
      this.musicStep++;
    }, 240);
  }

  public stopMusic() {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  public updateEngine(speedNorm: number, isBoosting: boolean, active: boolean) {
    if (!this.ctx || !this.masterGain) return;
    if (!active || this.muted) {
      if (this.engineGain) {
        this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.08);
      }
      return;
    }
    if (!this.engineOsc) {
      this.engineOsc = this.ctx.createOscillator();
      this.engineGain = this.ctx.createGain();
      this.engineOsc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 280;
      this.engineGain.gain.value = 0.0001;
      this.engineOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);
      this.engineOsc.start();
    }
    const freq = 62 + speedNorm * 105 + (isBoosting ? 55 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.06);
    this.engineGain?.gain.setTargetAtTime(
      this.sfxVolume * (0.015 + speedNorm * 0.04 + (isBoosting ? 0.025 : 0)),
      this.ctx.currentTime,
      0.06
    );
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, vol = 0.25) {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(this.sfxVolume * vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  public playClick() {
    this.unlock();
    this.tone(680, 920, 0.07, 'sine', 0.14);
  }

  public playOrb() {
    this.tone(660, 1180, 0.16, 'triangle', 0.2);
  }

  public playBoost() {
    this.tone(180, 520, 0.28, 'sawtooth', 0.14);
  }

  public playSplash() {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.22);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    const gain = this.ctx.createGain();
    gain.gain.value = this.sfxVolume * 0.18;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  public playBump() {
    this.tone(190, 75, 0.16, 'triangle', 0.26);
  }

  public playTrick() {
    this.tone(523.25, 783.99, 0.14, 'triangle', 0.22);
    setTimeout(() => this.tone(783.99, 1046.5, 0.18, 'triangle', 0.22), 80);
  }

  public playCountdown(isGo: boolean) {
    if (isGo) {
      this.tone(880, 1320, 0.32, 'triangle', 0.28);
    } else {
      this.tone(440, 440, 0.16, 'sine', 0.22);
    }
  }

  public playLap() {
    this.tone(523.25, 659.25, 0.12, 'triangle', 0.22);
    setTimeout(() => this.tone(659.25, 1046.5, 0.22, 'triangle', 0.22), 110);
  }

  public playVictory() {
    const seq = [523.25, 659.25, 783.99, 1046.5];
    seq.forEach((f, i) => {
      setTimeout(() => this.tone(f, f * 1.02, 0.24, 'triangle', 0.24), i * 115);
    });
  }
}

export const cappyAudio = new CappyAudio();
