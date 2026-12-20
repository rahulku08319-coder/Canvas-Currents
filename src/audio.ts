export type SfxName =
  | 'ink_draw'
  | 'ink_expire'
  | 'harbor_chime'
  | 'convoy_split'
  | 'tide_horn'
  | 'splash'
  | 'rock_crash'
  | 'whirlpool_sink'
  | 'tentacle_slap'
  | 'tentacle_emerge'
  | 'lotus_arm'
  | 'lotus_boom'
  | 'level_complete'
  | 'ui_click'
  | 'kraken_boom'
  | 'kraken_sweep_splash';

const SFX_FILES: Record<SfxName, string> = {
  ink_draw: 'assets/audio/ink_draw.wav',
  ink_expire: 'assets/audio/ink_expire.wav',
  harbor_chime: 'assets/audio/harbor_chime.wav',
  convoy_split: 'assets/audio/convoy_split.wav',
  tide_horn: 'assets/audio/tide_horn.wav',
  splash: 'assets/audio/splash.wav',
  rock_crash: 'assets/audio/rock_crash.wav',
  whirlpool_sink: 'assets/audio/whirlpool_sink.wav',
  tentacle_slap: 'assets/audio/tentacle_slap.wav',
  tentacle_emerge: 'assets/audio/tentacle_emerge.wav',
  lotus_arm: 'assets/audio/lotus_arm.wav',
  lotus_boom: 'assets/audio/lotus_boom.wav',
  level_complete: 'assets/audio/level_complete.wav',
  ui_click: 'assets/audio/ui_click.wav',
  kraken_boom: 'assets/audio/kraken_boom.wav',
  kraken_sweep_splash: 'assets/audio/kraken_sweep_splash.wav',
};

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmStarted = false;
  private loading = false;
  private muted = false;
  private userMuted = false;
  private systemAudioEnabled = true;
  private pausedBySystem = false;
  private lastDrawSoundTime = 0;

  private updateEffectiveMute(): void {
    this.muted = this.userMuted || !this.systemAudioEnabled || this.pausedBySystem;
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, now, 0.03);
      if (this.muted) {
        if (this.tempestAmbienceGain) {
          this.tempestAmbienceGain.gain.setTargetAtTime(0, now, 0.03);
        }
        if (this.whirlpoolMasterGain) {
          this.whirlpoolMasterGain.gain.setTargetAtTime(0, now, 0.03);
        }
      }
    }
  }

  setMuted(muted: boolean): void {
    this.userMuted = muted;
    this.updateEffectiveMute();
    if (!this.muted && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setSystemAudioEnabled(enabled: boolean): void {
    this.systemAudioEnabled = enabled;
    this.updateEffectiveMute();
    if (!this.muted && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  isSystemAudioEnabled(): boolean {
    return this.systemAudioEnabled;
  }

  isUserMuted(): boolean {
    return this.userMuted;
  }

  isMuted(): boolean {
    return this.userMuted || !this.systemAudioEnabled;
  }

  suspendForPause(): void {
    this.pausedBySystem = true;
    this.updateEffectiveMute();
    this.stopWhirlpoolLoop(true);
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  resumeFromPause(): void {
    this.pausedBySystem = false;
    this.updateEffectiveMute();
    if (!this.muted && this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.28;
      this.bgmGain.connect(this.masterGain);
    }
    if (!this.pausedBySystem && this.systemAudioEnabled && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (!this.loading && this.buffers.size === 0) {
      void this.preloadAll();
    } else if (!this.bgmStarted && this.buffers.has('bgm')) {
      this.startBgm();
    }
  }

  private async preloadAll(): Promise<void> {
    if (!this.ctx) return;
    this.loading = true;
    const entries: Array<[string, string]> = [
      ['bgm', 'assets/audio/bgm.mp3'],
      ...Object.entries(SFX_FILES),
    ];
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const resp = await fetch(url);
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          if (this.ctx) {
            const decoded = await this.ctx.decodeAudioData(arr);
            this.buffers.set(key, decoded);
          }
        } catch {
          // Graceful fallback if audio decode fails in headless mode
        }
      }),
    );
    this.loading = false;
    if (!this.bgmStarted && this.buffers.has('bgm')) {
      this.startBgm();
    }
  }

  private startBgm(): void {
    if (!this.ctx || !this.bgmGain || this.bgmStarted) return;
    const buf = this.buffers.get('bgm');
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.bgmGain);
    src.start(0);
    this.bgmSource = src;
    this.bgmStarted = true;
  }

  play(name: SfxName, volume = 0.7, pitchJitter = 0.08): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (name === 'ink_draw') {
      const now = this.ctx.currentTime;
      if (now - this.lastDrawSoundTime < 0.14) return;
      this.lastDrawSoundTime = now;
    }
    const buf = this.buffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(0);
  }

  /**
   * Resonant, atmospheric tide horn cue triggered 2 seconds before each tidal shift.
   */
  playTideHorn(volume = 0.62): void {
    if (this.muted || !this.ctx || !this.masterGain) return;

    if (this.buffers.has('tide_horn')) {
      this.play('tide_horn', volume * 0.72, 0.02);
    }

    const now = this.ctx.currentTime;
    const duration = 2.05;

    const hornBus = this.ctx.createGain();
    hornBus.gain.setValueAtTime(0.0001, now);
    hornBus.gain.linearRampToValueAtTime(volume * 0.34, now + 0.28);
    hornBus.gain.setValueAtTime(volume * 0.3, now + 1.15);
    hornBus.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    filter.frequency.linearRampToValueAtTime(640, now + 0.45);
    filter.frequency.exponentialRampToValueAtTime(260, now + duration);
    filter.Q.value = 2.4;

    filter.connect(hornBus);
    hornBus.connect(this.masterGain);

    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 3.8;
    lfoGain.gain.value = 2.2;
    lfo.connect(lfoGain);
    lfo.start(now);
    lfo.stop(now + duration + 0.05);

    const freqs = [
      { f: 110.0, type: 'sawtooth' as OscillatorType, g: 0.48 },
      { f: 164.81, type: 'triangle' as OscillatorType, g: 0.34 },
      { f: 220.0, type: 'sine' as OscillatorType, g: 0.26 },
    ];

    for (const voice of freqs) {
      const osc = this.ctx.createOscillator();
      const vg = this.ctx.createGain();
      osc.type = voice.type;
      osc.frequency.setValueAtTime(voice.f * 0.96, now);
      osc.frequency.linearRampToValueAtTime(voice.f, now + 0.22);
      osc.frequency.linearRampToValueAtTime(voice.f * 0.985, now + duration);
      lfoGain.connect(osc.frequency);
      vg.gain.value = voice.g;
      osc.connect(vg);
      vg.connect(filter);
      osc.start(now);
      osc.stop(now + duration + 0.05);
    }
  }

  /**
   * Cached white-noise AudioBuffer for procedural squelches, splashes, and paper-fold rustles.
   */
  private noiseBuffer: AudioBuffer | null = null;

  private getNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.2);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /**
   * Procedural Web Audio cue when a sea-monster tentacle emerges from the riverbed:
   * deep underwater rumble + wet resonant squelch sweep + staggered rising bubble pops.
   */
  playTentacleEmerge(volume = 0.65): void {
    if (this.muted || !this.ctx || !this.masterGain) return;

    if (this.buffers.has('tentacle_emerge')) {
      this.play('tentacle_emerge', volume * 0.48, 0.06);
    }

    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(this.masterGain);

    // 1. Deep underwater rumble swell
    const rumbleOsc = this.ctx.createOscillator();
    const rumbleGain = this.ctx.createGain();
    rumbleOsc.type = 'triangle';
    rumbleOsc.frequency.setValueAtTime(52, now);
    rumbleOsc.frequency.exponentialRampToValueAtTime(92, now + 0.24);
    rumbleOsc.frequency.exponentialRampToValueAtTime(44, now + 0.72);
    rumbleGain.gain.setValueAtTime(0.0001, now);
    rumbleGain.gain.linearRampToValueAtTime(0.36, now + 0.14);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.76);
    rumbleOsc.connect(rumbleGain);
    rumbleGain.connect(bus);
    rumbleOsc.start(now);
    rumbleOsc.stop(now + 0.8);

    // 2. Wet suction squelch (resonant bandpass noise sweeping formant frequencies)
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const sqSrc = this.ctx.createBufferSource();
      sqSrc.buffer = noiseBuf;
      const sqFilter = this.ctx.createBiquadFilter();
      sqFilter.type = 'bandpass';
      sqFilter.Q.value = 6.5;
      sqFilter.frequency.setValueAtTime(240, now);
      sqFilter.frequency.exponentialRampToValueAtTime(980, now + 0.19);
      sqFilter.frequency.exponentialRampToValueAtTime(310, now + 0.42);
      sqFilter.frequency.exponentialRampToValueAtTime(760, now + 0.58);

      const sqGain = this.ctx.createGain();
      sqGain.gain.setValueAtTime(0.0001, now);
      sqGain.gain.linearRampToValueAtTime(0.42, now + 0.09);
      sqGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.66);

      sqSrc.connect(sqFilter);
      sqFilter.connect(sqGain);
      sqGain.connect(bus);
      sqSrc.start(now);
      sqSrc.stop(now + 0.7);
    }

    // 3. Staggered rising water-bubble pops
    const bubbleOffsets = [0.05, 0.14, 0.23, 0.34, 0.46];
    for (let i = 0; i < bubbleOffsets.length; i++) {
      const t0 = now + bubbleOffsets[i] + Math.random() * 0.03;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const baseF = 190 + i * 55 + Math.random() * 45;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseF, t0);
      osc.frequency.exponentialRampToValueAtTime(baseF * 2.45, t0 + 0.085);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.22, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.11);
    }
  }

  /**
   * Procedural Web Audio cue when a sea-monster tentacle slaps the river (or strikes a boat):
   * crisp wet whip-slap transient + heavy water-surface thump + cascading splash spray.
   */
  playTentacleSlap(volume = 0.72, impact = false): void {
    if (this.muted || !this.ctx || !this.masterGain) return;

    if (this.buffers.has('tentacle_slap')) {
      this.play('tentacle_slap', volume * 0.46, 0.08);
    }

    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(this.masterGain);

    // 1. Heavy wet slap thump (fast pitch-drop sine/triangle)
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = impact ? 'triangle' : 'sine';
    thump.frequency.setValueAtTime(impact ? 260 : 210, now);
    thump.frequency.exponentialRampToValueAtTime(46, now + 0.13);
    thumpGain.gain.setValueAtTime(0.0001, now);
    thumpGain.gain.linearRampToValueAtTime(impact ? 0.65 : 0.46, now + 0.008);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    thump.connect(thumpGain);
    thumpGain.connect(bus);
    thump.start(now);
    thump.stop(now + 0.24);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // 2. Crisp wet crack / slap transient
      const slapSrc = this.ctx.createBufferSource();
      slapSrc.buffer = noiseBuf;
      const slapFilter = this.ctx.createBiquadFilter();
      slapFilter.type = 'bandpass';
      slapFilter.Q.value = 1.9;
      slapFilter.frequency.setValueAtTime(1850, now);
      slapFilter.frequency.exponentialRampToValueAtTime(520, now + 0.09);

      const slapGain = this.ctx.createGain();
      slapGain.gain.setValueAtTime(0.0001, now);
      slapGain.gain.linearRampToValueAtTime(impact ? 0.62 : 0.52, now + 0.006);
      slapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

      slapSrc.connect(slapFilter);
      slapFilter.connect(slapGain);
      slapGain.connect(bus);
      slapSrc.start(now);
      slapSrc.stop(now + 0.14);

      // 3. Cascading water splash tail
      const splashSrc = this.ctx.createBufferSource();
      splashSrc.buffer = noiseBuf;
      const splashFilter = this.ctx.createBiquadFilter();
      splashFilter.type = 'lowpass';
      splashFilter.Q.value = 1.4;
      splashFilter.frequency.setValueAtTime(2800, now + 0.02);
      splashFilter.frequency.exponentialRampToValueAtTime(540, now + 0.52);

      const splashGain = this.ctx.createGain();
      splashGain.gain.setValueAtTime(0.0001, now + 0.015);
      splashGain.gain.linearRampToValueAtTime(0.38, now + 0.055);
      splashGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);

      splashSrc.connect(splashFilter);
      splashFilter.connect(splashGain);
      splashGain.connect(bus);
      splashSrc.start(now + 0.015);
      splashSrc.stop(now + 0.6);
    }

    // 4. Sparkling water droplet plinks after the slap
    for (let i = 0; i < 3; i++) {
      const t0 = now + 0.11 + i * 0.065 + Math.random() * 0.025;
      const drop = this.ctx.createOscillator();
      const dg = this.ctx.createGain();
      const f = 540 + Math.random() * 480;
      drop.type = 'sine';
      drop.frequency.setValueAtTime(f, t0);
      drop.frequency.exponentialRampToValueAtTime(f * 1.45, t0 + 0.045);
      dg.gain.setValueAtTime(0.0001, t0);
      dg.gain.linearRampToValueAtTime(0.11, t0 + 0.008);
      dg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
      drop.connect(dg);
      dg.connect(bus);
      drop.start(t0);
      drop.stop(t0 + 0.065);
    }
  }

  /**
   * Shimmering golden bell arpeggio when a rare Golden Paper Boat spawns or reaches harbor.
   */
  playGoldenChime(isHarbor = false): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = isHarbor ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [659.25, 783.99, 1046.5];
    const spacing = isHarbor ? 0.075 : 0.085;

    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * spacing;
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t0);
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(notes[i] * 2.0, t0);

      const otGain = this.ctx.createGain();
      otGain.gain.value = 0.18;

      const dur = isHarbor ? 0.65 : 0.42;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(isHarbor ? 0.24 : 0.16, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(gain);
      overtone.connect(otGain);
      otGain.connect(gain);
      gain.connect(this.masterGain);

      osc.start(t0);
      overtone.start(t0);
      osc.stop(t0 + dur + 0.04);
      overtone.stop(t0 + dur + 0.04);
    }
  }

  /**
   * Crystalline ascending ink-drop chime when collecting a floating Ink Token.
   */
  playTokenPickup(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [587.33, 880.0, 1174.66];
    for (let i = 0; i < freqs.length; i++) {
      const t0 = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqs[i], t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.2, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    }
  }

  /**
   * Crisp paper-crease rustle + airy whoosh (Paper Plane) or harmonic ward chime (Shielded Vessel).
   */
  playOrigamiFold(mode: 'plane' | 'shield'): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // Crisp double paper-crease rustle
      for (let i = 0; i < 2; i++) {
        const t0 = now + i * 0.095;
        const src = this.ctx.createBufferSource();
        src.buffer = noiseBuf;
        const hp = this.ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.Q.value = 2.6;
        hp.frequency.setValueAtTime(mode === 'plane' ? 2400 + i * 700 : 1800 + i * 500, t0);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.28, t0 + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
        src.connect(hp);
        hp.connect(g);
        g.connect(this.masterGain);
        src.start(t0);
        src.stop(t0 + 0.11);
      }
    }

    if (mode === 'plane') {
      // Airy upward glide whoosh
      if (noiseBuf) {
        const wSrc = this.ctx.createBufferSource();
        wSrc.buffer = noiseBuf;
        const wf = this.ctx.createBiquadFilter();
        wf.type = 'bandpass';
        wf.Q.value = 3.2;
        wf.frequency.setValueAtTime(520, now + 0.08);
        wf.frequency.exponentialRampToValueAtTime(2200, now + 0.34);
        const wg = this.ctx.createGain();
        wg.gain.setValueAtTime(0.0001, now + 0.08);
        wg.gain.linearRampToValueAtTime(0.24, now + 0.18);
        wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.44);
        wSrc.connect(wf);
        wf.connect(wg);
        wg.connect(this.masterGain);
        wSrc.start(now + 0.08);
        wSrc.stop(now + 0.46);
      }
    } else {
      // Resonant ink-ward harmonic chord
      const notes = [329.63, 493.88, 659.25];
      for (const f of notes) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + 0.08);
        g.gain.setValueAtTime(0.0001, now + 0.08);
        g.gain.linearRampToValueAtTime(0.14, now + 0.14);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + 0.08);
        osc.stop(now + 0.6);
      }
    }
  }

  /**
   * Crisp protective ward deflection ping when a Shielded Vessel absorbs a hazard hit.
   */
  playShieldBlock(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(740, now);
    osc.frequency.exponentialRampToValueAtTime(390, now + 0.24);
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(1110, now);
    osc2.frequency.exponentialRampToValueAtTime(1480, now + 0.18);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    osc.connect(g);
    osc2.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.36);
    osc2.stop(now + 0.36);
  }

  /**
   * Procedural tempest storm onset: distant rolling thunder + surging wind whoosh + paper-rain curtain.
   */
  playTempestOnset(volume = 0.62): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(this.masterGain);

    // 1. Distant low thunder roll
    const thunder = this.ctx.createOscillator();
    const thunderGain = this.ctx.createGain();
    thunder.type = 'triangle';
    thunder.frequency.setValueAtTime(76, now);
    thunder.frequency.exponentialRampToValueAtTime(38, now + 1.35);
    thunderGain.gain.setValueAtTime(0.0001, now);
    thunderGain.gain.linearRampToValueAtTime(0.36, now + 0.18);
    thunderGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
    thunder.connect(thunderGain);
    thunderGain.connect(bus);
    thunder.start(now);
    thunder.stop(now + 1.5);

    // 2. Sweeping tempest wind howl
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.Q.value = 3.2;
      windFilter.frequency.setValueAtTime(280, now);
      windFilter.frequency.exponentialRampToValueAtTime(1120, now + 0.65);
      windFilter.frequency.exponentialRampToValueAtTime(420, now + 1.65);

      const windGain = this.ctx.createGain();
      windGain.gain.setValueAtTime(0.0001, now);
      windGain.gain.linearRampToValueAtTime(0.42, now + 0.35);
      windGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.75);

      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(bus);
      windSrc.start(now);
      windSrc.stop(now + 1.8);
    }
  }

  /**
   * Sudden paper-rain gust cue when a tempest squall accelerates boats or scrambles the tide timer.
   */
  playTempestGust(volume = 0.44): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const noiseBuf = this.getNoiseBuffer();
    if (!noiseBuf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.4;
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(1850, now + 0.24);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.85);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(volume * 0.52, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.96);
  }

  private tempestNoiseSrc: AudioBufferSourceNode | null = null;
  private tempestAmbienceGain: GainNode | null = null;
  private tempestAmbienceFilter: BiquadFilterNode | null = null;

  /**
   * Smoothly modulates a continuous synthesized paper-rain & wind ambience bed while a tempest is active.
   */
  setTempestAmbience(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const clamped = Math.max(0, Math.min(1, intensity));
    const now = this.ctx.currentTime;

    if (clamped > 0.02 && !this.tempestNoiseSrc) {
      const noiseBuf = this.getNoiseBuffer();
      if (!noiseBuf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1280;
      filter.Q.value = 0.85;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      src.start(now);

      this.tempestNoiseSrc = src;
      this.tempestAmbienceFilter = filter;
      this.tempestAmbienceGain = gain;
    }

    if (this.tempestAmbienceGain && this.tempestAmbienceFilter) {
      const targetGain = this.muted ? 0 : clamped * 0.14;
      this.tempestAmbienceGain.gain.setTargetAtTime(targetGain, now, 0.14);
      this.tempestAmbienceFilter.frequency.setTargetAtTime(980 + clamped * 920, now, 0.18);
    }

    if (clamped <= 0.005 && this.tempestNoiseSrc && this.tempestAmbienceGain) {
      try {
        this.tempestNoiseSrc.stop(now + 0.25);
      } catch {
        // ignore
      }
      this.tempestNoiseSrc = null;
      this.tempestAmbienceGain = null;
      this.tempestAmbienceFilter = null;
    }
  }

  private whirlpoolRunning = false;
  private whirlpoolMasterGain: GainNode | null = null;
  private whirlpoolPanner: StereoPannerNode | null = null;
  private whirlpoolSuctionSrc: AudioBufferSourceNode | null = null;
  private whirlpoolSuctionFilter: BiquadFilterNode | null = null;
  private whirlpoolGurgleSrc: AudioBufferSourceNode | null = null;
  private whirlpoolGurgleFilter: BiquadFilterNode | null = null;
  private whirlpoolSubOsc: OscillatorNode | null = null;
  private whirlpoolLfo1: OscillatorNode | null = null;
  private whirlpoolLfo2: OscillatorNode | null = null;
  private whirlpoolSwirlLfo: OscillatorNode | null = null;
  private whirlpoolStopTimer: number | null = null;
  private lastWhirlpoolGulpTime = 0;
  private lastWhirlpoolPullTime = 0;
  private lastWhirlpoolDeflectTime = 0;

  private createPanner(pan: number): AudioNode {
    if (!this.ctx || !this.masterGain) {
      throw new Error('AudioContext not initialized');
    }
    const clampedPan = Math.max(-0.88, Math.min(0.88, pan));
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clampedPan;
      panner.connect(this.masterGain);
      return panner;
    }
    return this.masterGain;
  }

  /**
   * Continuous, spatial & proximity-modulated gurgling suction loop for swirling paper whirlpools.
   * Swells volume, bandpass filter resonance, gurgle cadence, and wet bubble-gulp pops as boats approach.
   */
  setWhirlpoolSuction(intensity: number, proximity: number, pan = 0): void {
    if (!this.ctx || !this.masterGain) return;
    const clampedInt = Math.max(0, Math.min(1, intensity));
    const clampedProx = Math.max(0, Math.min(1, proximity));
    const clampedPan = Math.max(-0.88, Math.min(0.88, pan));
    const now = this.ctx.currentTime;

    if (clampedInt <= 0.005) {
      if (this.whirlpoolRunning) {
        this.stopWhirlpoolLoop(false);
      }
      return;
    }

    if (this.whirlpoolStopTimer !== null) {
      window.clearTimeout(this.whirlpoolStopTimer);
      this.whirlpoolStopTimer = null;
    }

    if (!this.whirlpoolRunning) {
      const noiseBuf = this.getNoiseBuffer();
      if (!noiseBuf) return;

      const master = this.ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.connect(this.masterGain);

      let busInput: AudioNode = master;
      let panner: StereoPannerNode | null = null;
      if (typeof this.ctx.createStereoPanner === 'function') {
        panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(clampedPan, now);
        panner.connect(master);
        busInput = panner;
      }

      // Layer 1: Hollow resonant vortex suction drone
      const suctionSrc = this.ctx.createBufferSource();
      suctionSrc.buffer = noiseBuf;
      suctionSrc.loop = true;

      const suctionFilter = this.ctx.createBiquadFilter();
      suctionFilter.type = 'bandpass';
      suctionFilter.frequency.setValueAtTime(195, now);
      suctionFilter.Q.setValueAtTime(2.6, now);

      const suctionGain = this.ctx.createGain();
      suctionGain.gain.value = 0.58;

      const swirlLfo = this.ctx.createOscillator();
      swirlLfo.type = 'sine';
      swirlLfo.frequency.setValueAtTime(0.65, now);
      const swirlDepth = this.ctx.createGain();
      swirlDepth.gain.value = 52;
      swirlLfo.connect(swirlDepth);
      swirlDepth.connect(suctionFilter.frequency);

      suctionSrc.connect(suctionFilter);
      suctionFilter.connect(suctionGain);
      suctionGain.connect(busInput);

      // Layer 2: Organic liquid gurgling / drain-chug formant noise modulated by dual asynchronous LFOs
      const gurgleSrc = this.ctx.createBufferSource();
      gurgleSrc.buffer = noiseBuf;
      gurgleSrc.loop = true;

      const gurgleFilter = this.ctx.createBiquadFilter();
      gurgleFilter.type = 'bandpass';
      gurgleFilter.frequency.setValueAtTime(460, now);
      gurgleFilter.Q.setValueAtTime(5.4, now);

      const gurgleGain = this.ctx.createGain();
      gurgleGain.gain.value = 0.46;

      const lfo1 = this.ctx.createOscillator();
      lfo1.type = 'sine';
      lfo1.frequency.setValueAtTime(3.3, now);
      const lfo1Depth = this.ctx.createGain();
      lfo1Depth.gain.value = 185;
      lfo1.connect(lfo1Depth);
      lfo1Depth.connect(gurgleFilter.frequency);

      const lfo2 = this.ctx.createOscillator();
      lfo2.type = 'triangle';
      lfo2.frequency.setValueAtTime(5.7, now);
      const lfo2Depth = this.ctx.createGain();
      lfo2Depth.gain.value = 120;
      lfo2.connect(lfo2Depth);
      lfo2Depth.connect(gurgleFilter.frequency);

      gurgleSrc.connect(gurgleFilter);
      gurgleFilter.connect(gurgleGain);
      gurgleGain.connect(busInput);

      // Layer 3: Subtle deep undertow rumble
      const subOsc = this.ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(60, now);
      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.16;
      subOsc.connect(subGain);
      subGain.connect(busInput);

      suctionSrc.start(now, 0);
      gurgleSrc.start(now, 0.41);
      subOsc.start(now);
      swirlLfo.start(now);
      lfo1.start(now);
      lfo2.start(now);

      this.whirlpoolRunning = true;
      this.whirlpoolMasterGain = master;
      this.whirlpoolPanner = panner;
      this.whirlpoolSuctionSrc = suctionSrc;
      this.whirlpoolSuctionFilter = suctionFilter;
      this.whirlpoolGurgleSrc = gurgleSrc;
      this.whirlpoolGurgleFilter = gurgleFilter;
      this.whirlpoolSubOsc = subOsc;
      this.whirlpoolLfo1 = lfo1;
      this.whirlpoolLfo2 = lfo2;
      this.whirlpoolSwirlLfo = swirlLfo;
    }

    if (
      this.whirlpoolMasterGain &&
      this.whirlpoolSuctionFilter &&
      this.whirlpoolGurgleFilter &&
      this.whirlpoolSubOsc &&
      this.whirlpoolLfo1 &&
      this.whirlpoolLfo2 &&
      this.whirlpoolSwirlLfo
    ) {
      const targetGain = this.muted
        ? 0
        : clampedInt * (0.042 + Math.pow(clampedProx, 0.85) * 0.25);
      this.whirlpoolMasterGain.gain.setTargetAtTime(targetGain, now, 0.08);
      if (this.whirlpoolPanner) {
        this.whirlpoolPanner.pan.setTargetAtTime(clampedPan, now, 0.09);
      }

      // Swell filter cutoff, resonance (Q), and swirl cadence as boats draw closer
      this.whirlpoolSuctionFilter.frequency.setTargetAtTime(190 + clampedProx * 380, now, 0.1);
      this.whirlpoolSuctionFilter.Q.setTargetAtTime(2.5 + clampedProx * 5.4, now, 0.1);
      this.whirlpoolGurgleFilter.frequency.setTargetAtTime(430 + clampedProx * 590, now, 0.1);
      this.whirlpoolGurgleFilter.Q.setTargetAtTime(5.2 + clampedProx * 5.2, now, 0.1);
      this.whirlpoolLfo1.frequency.setTargetAtTime(3.2 + clampedProx * 2.9, now, 0.12);
      this.whirlpoolLfo2.frequency.setTargetAtTime(5.5 + clampedProx * 3.8, now, 0.12);
      this.whirlpoolSwirlLfo.frequency.setTargetAtTime(0.6 + clampedProx * 1.2, now, 0.12);
      this.whirlpoolSubOsc.frequency.setTargetAtTime(58 + clampedProx * 28, now, 0.12);

      // Periodic wet bubble-gulp accents when a boat is within strong suction proximity
      const gulpInterval = 0.52 - clampedProx * 0.28;
      if (!this.muted && clampedProx > 0.3 && now - this.lastWhirlpoolGulpTime >= gulpInterval) {
        this.lastWhirlpoolGulpTime = now;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const baseF = 165 + Math.random() * 175 + clampedProx * 90;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseF, now);
        osc.frequency.exponentialRampToValueAtTime(baseF * 2.15, now + 0.075);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.065 + clampedProx * 0.11, now + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.088);
        osc.connect(g);
        g.connect(this.whirlpoolPanner ?? this.whirlpoolMasterGain);
        osc.start(now);
        osc.stop(now + 0.1);
      }
    }
  }

  /**
   * Smoothly fades out and tears down all continuous whirlpool suction loop nodes.
   */
  stopWhirlpoolLoop(immediate = false): void {
    if (this.whirlpoolStopTimer !== null) {
      window.clearTimeout(this.whirlpoolStopTimer);
      this.whirlpoolStopTimer = null;
    }
    if (!this.whirlpoolRunning) return;

    const nodes = {
      master: this.whirlpoolMasterGain,
      panner: this.whirlpoolPanner,
      suctionSrc: this.whirlpoolSuctionSrc,
      gurgleSrc: this.whirlpoolGurgleSrc,
      subOsc: this.whirlpoolSubOsc,
      lfo1: this.whirlpoolLfo1,
      lfo2: this.whirlpoolLfo2,
      swirlLfo: this.whirlpoolSwirlLfo,
    };

    this.whirlpoolRunning = false;
    this.whirlpoolMasterGain = null;
    this.whirlpoolPanner = null;
    this.whirlpoolSuctionSrc = null;
    this.whirlpoolSuctionFilter = null;
    this.whirlpoolGurgleSrc = null;
    this.whirlpoolGurgleFilter = null;
    this.whirlpoolSubOsc = null;
    this.whirlpoolLfo1 = null;
    this.whirlpoolLfo2 = null;
    this.whirlpoolSwirlLfo = null;

    const teardown = () => {
      for (const node of [
        nodes.suctionSrc,
        nodes.gurgleSrc,
        nodes.subOsc,
        nodes.lfo1,
        nodes.lfo2,
        nodes.swirlLfo,
      ]) {
        if (node) {
          try {
            node.stop();
            node.disconnect();
          } catch {
            // ignore already stopped
          }
        }
      }
      try {
        nodes.panner?.disconnect();
        nodes.master?.disconnect();
      } catch {
        // ignore
      }
    };

    if (immediate || !this.ctx || !nodes.master) {
      teardown();
      return;
    }

    const now = this.ctx.currentTime;
    nodes.master.gain.setTargetAtTime(0.0001, now, 0.05);
    this.whirlpoolStopTimer = window.setTimeout(() => {
      this.whirlpoolStopTimer = null;
      teardown();
    }, 220);
  }

  /**
   * Spiraling suction whoosh cue when a boat gets snagged by a whirlpool's outer tug.
   */
  playWhirlpoolPullWhoosh(pan = 0, volume = 0.44): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhirlpoolPullTime < 0.42) return;
    this.lastWhirlpoolPullTime = now;

    const out = this.createPanner(pan);
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 4.2;
      filter.frequency.setValueAtTime(1020, now);
      filter.frequency.exponentialRampToValueAtTime(280, now + 0.24);
      filter.frequency.exponentialRampToValueAtTime(590, now + 0.42);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(volume * 0.48, now + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

      src.connect(filter);
      filter.connect(g);
      g.connect(out);
      src.start(now);
      src.stop(now + 0.5);
    }

    const gulp = this.ctx.createOscillator();
    const gg = this.ctx.createGain();
    gulp.type = 'sine';
    gulp.frequency.setValueAtTime(240, now);
    gulp.frequency.exponentialRampToValueAtTime(115, now + 0.22);
    gg.gain.setValueAtTime(0.0001, now);
    gg.gain.linearRampToValueAtTime(volume * 0.24, now + 0.025);
    gg.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
    gulp.connect(gg);
    gg.connect(out);
    gulp.start(now);
    gulp.stop(now + 0.28);
  }

  /**
   * Dramatic spiraling vortex-pull whoosh, splash spray, and hollow suction gulp when a boat is caught in a whirlpool.
   */
  playWhirlpoolCatch(pan = 0, volume = 0.76): void {
    if (this.muted || !this.ctx || !this.masterGain) return;

    if (this.buffers.has('whirlpool_sink')) {
      this.play('whirlpool_sink', volume * 0.46, 0.06);
    }

    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // 1. Downward-spiraling vortex whoosh
      const vortexSrc = this.ctx.createBufferSource();
      vortexSrc.buffer = noiseBuf;
      const vortexFilter = this.ctx.createBiquadFilter();
      vortexFilter.type = 'bandpass';
      vortexFilter.Q.value = 4.6;
      vortexFilter.frequency.setValueAtTime(1620, now);
      vortexFilter.frequency.exponentialRampToValueAtTime(195, now + 0.58);

      const vortexGain = this.ctx.createGain();
      vortexGain.gain.setValueAtTime(0.0001, now);
      vortexGain.gain.linearRampToValueAtTime(0.56, now + 0.045);
      vortexGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.64);

      vortexSrc.connect(vortexFilter);
      vortexFilter.connect(vortexGain);
      vortexGain.connect(bus);
      vortexSrc.start(now);
      vortexSrc.stop(now + 0.68);

      // 2. Wet splash spray crest
      const splashSrc = this.ctx.createBufferSource();
      splashSrc.buffer = noiseBuf;
      const splashFilter = this.ctx.createBiquadFilter();
      splashFilter.type = 'lowpass';
      splashFilter.Q.value = 1.6;
      splashFilter.frequency.setValueAtTime(2600, now);
      splashFilter.frequency.exponentialRampToValueAtTime(420, now + 0.42);

      const splashGain = this.ctx.createGain();
      splashGain.gain.setValueAtTime(0.0001, now);
      splashGain.gain.linearRampToValueAtTime(0.42, now + 0.02);
      splashGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

      splashSrc.connect(splashFilter);
      splashFilter.connect(splashGain);
      splashGain.connect(bus);
      splashSrc.start(now, 0.22);
      splashSrc.stop(now + 0.5);
    }

    // 3. Hollow downward suction gulp
    const gulpOsc = this.ctx.createOscillator();
    const gulpGain = this.ctx.createGain();
    gulpOsc.type = 'triangle';
    gulpOsc.frequency.setValueAtTime(295, now);
    gulpOsc.frequency.exponentialRampToValueAtTime(62, now + 0.48);
    gulpGain.gain.setValueAtTime(0.0001, now);
    gulpGain.gain.linearRampToValueAtTime(0.44, now + 0.03);
    gulpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.54);
    gulpOsc.connect(gulpGain);
    gulpGain.connect(bus);
    gulpOsc.start(now);
    gulpOsc.stop(now + 0.58);

    // 4. Staggered trailing bubble pops as the paper boat disappears
    const offsets = [0.16, 0.28, 0.41];
    for (let i = 0; i < offsets.length; i++) {
      const t0 = now + offsets[i];
      const bOsc = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      const baseF = 210 + i * 75 + Math.random() * 40;
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(baseF, t0);
      bOsc.frequency.exponentialRampToValueAtTime(baseF * 2.35, t0 + 0.075);
      bg.gain.setValueAtTime(0.0001, t0);
      bg.gain.linearRampToValueAtTime(0.22, t0 + 0.012);
      bg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.088);
      bOsc.connect(bg);
      bg.connect(bus);
      bOsc.start(t0);
      bOsc.stop(t0 + 0.1);
    }
  }

  /**
   * Crisp water-shearing whoosh & ink-wall splash cue when an active ink wall deflects whirlpool suction.
   */
  playWhirlpoolWallDeflect(pan = 0, volume = 0.5): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastWhirlpoolDeflectTime < 0.34) return;
    this.lastWhirlpoolDeflectTime = now;

    const out = this.createPanner(pan);
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // Shearing upward water deflection whoosh
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 3.0;
      filter.frequency.setValueAtTime(480, now);
      filter.frequency.exponentialRampToValueAtTime(1780, now + 0.12);
      filter.frequency.exponentialRampToValueAtTime(760, now + 0.29);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(volume * 0.56, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

      src.connect(filter);
      filter.connect(g);
      g.connect(out);
      src.start(now, 0.12);
      src.stop(now + 0.35);
    }

    // Crisp hydro-deflect shimmer ping off the ink barrier
    const ping = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(510, now);
    ping.frequency.exponentialRampToValueAtTime(840, now + 0.14);
    pg.gain.setValueAtTime(0.0001, now);
    pg.gain.linearRampToValueAtTime(volume * 0.22, now + 0.012);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
    ping.connect(pg);
    pg.connect(out);
    ping.start(now);
    ping.stop(now + 0.2);
  }

  /**
   * Deep ominous abyssal war-horn + sub-bass rumble + bubbling water churn for Kraken Phase 1 warning.
   */
  playKrakenWarning(pan = 0, volume = 0.78): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const dur = 2.45;
    // 1. Deep abyssal brass-like Kraken horn (detuned low sawtooth + sub triangle through resonant lowpass)
    const hornFilter = this.ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.Q.value = 3.2;
    hornFilter.frequency.setValueAtTime(160, now);
    hornFilter.frequency.linearRampToValueAtTime(420, now + 0.65);
    hornFilter.frequency.exponentialRampToValueAtTime(135, now + dur);

    const hornGain = this.ctx.createGain();
    hornGain.gain.setValueAtTime(0.0001, now);
    hornGain.gain.linearRampToValueAtTime(0.42, now + 0.38);
    hornGain.gain.setValueAtTime(0.38, now + 1.45);
    hornGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    hornFilter.connect(hornGain);
    hornGain.connect(bus);

    const voices: Array<{ f0: number; f1: number; type: OscillatorType; g: number }> = [
      { f0: 55.0, f1: 49.0, type: 'sawtooth', g: 0.45 },
      { f0: 82.41, f1: 77.78, type: 'sawtooth', g: 0.3 },
      { f0: 41.2, f1: 36.7, type: 'triangle', g: 0.55 },
    ];
    for (const v of voices) {
      const osc = this.ctx.createOscillator();
      const vg = this.ctx.createGain();
      osc.type = v.type;
      osc.frequency.setValueAtTime(v.f0, now);
      osc.frequency.exponentialRampToValueAtTime(v.f1, now + dur);
      vg.gain.value = v.g;
      osc.connect(vg);
      vg.connect(hornFilter);
      osc.start(now);
      osc.stop(now + dur + 0.08);
    }

    // 2. Low churning riverbed tremor noise
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = noiseBuf;
      nSrc.loop = true;
      const nf = this.ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.Q.value = 2.8;
      nf.frequency.setValueAtTime(140, now);
      nf.frequency.linearRampToValueAtTime(340, now + 1.2);
      nf.frequency.exponentialRampToValueAtTime(120, now + dur);

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.32, now + 0.5);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      nSrc.connect(nf);
      nf.connect(ng);
      ng.connect(bus);
      nSrc.start(now);
      nSrc.stop(now + dur + 0.06);
    }
  }

  private lastKrakenSweepAudioTime = 0;

  /**
   * Booming origami-fold emergence: layered kraken_boom sample + low-frequency sub-boom +
   * resonant deep paper-creak/rumble + heavy water-wall eruption when the Colossal Origami Kraken rises.
   */
  playKrakenEmerge(pan = 0, volume = 0.88): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    // 0. Layered pre-synthesized booming origami sample (spatialized through panner)
    const boomBuf = this.buffers.get('kraken_boom');
    if (boomBuf) {
      const sampleSrc = this.ctx.createBufferSource();
      sampleSrc.buffer = boomBuf;
      sampleSrc.playbackRate.value = 0.96 + Math.random() * 0.08;
      const sg = this.ctx.createGain();
      sg.gain.value = 0.88;
      sampleSrc.connect(sg);
      sg.connect(bus);
      sampleSrc.start(now);
    }

    // 1. Colossal low-frequency boom + taiko sub-impact
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(76, now);
    sub.frequency.exponentialRampToValueAtTime(34, now + 0.55);
    sub.frequency.exponentialRampToValueAtTime(28, now + 1.55);
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.linearRampToValueAtTime(0.72, now + 0.035);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + 1.62);
    sub.connect(subG);
    subG.connect(bus);
    sub.start(now);
    sub.stop(now + 1.68);

    // 2. Deep origami paper-creak / heavy cardstock fold-groan (FM-modulated sawtooth through resonant bandpass)
    const creakCarrier = this.ctx.createOscillator();
    const creakMod = this.ctx.createOscillator();
    const creakModGain = this.ctx.createGain();
    const creakFilter = this.ctx.createBiquadFilter();
    const creakGain = this.ctx.createGain();
    creakCarrier.type = 'sawtooth';
    creakCarrier.frequency.setValueAtTime(125, now + 0.08);
    creakCarrier.frequency.exponentialRampToValueAtTime(188, now + 0.34);
    creakCarrier.frequency.exponentialRampToValueAtTime(84, now + 0.88);
    creakMod.type = 'sine';
    creakMod.frequency.setValueAtTime(14, now + 0.08);
    creakModGain.gain.value = 38;
    creakMod.connect(creakModGain);
    creakModGain.connect(creakCarrier.frequency);
    creakFilter.type = 'bandpass';
    creakFilter.Q.value = 4.2;
    creakFilter.frequency.setValueAtTime(420, now + 0.08);
    creakFilter.frequency.exponentialRampToValueAtTime(980, now + 0.42);
    creakFilter.frequency.exponentialRampToValueAtTime(310, now + 0.92);
    creakGain.gain.setValueAtTime(0.0001, now + 0.08);
    creakGain.gain.linearRampToValueAtTime(0.36, now + 0.22);
    creakGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.96);
    creakCarrier.connect(creakFilter);
    creakFilter.connect(creakGain);
    creakGain.connect(bus);
    creakCarrier.start(now + 0.08);
    creakMod.start(now + 0.08);
    creakCarrier.stop(now + 1.0);
    creakMod.stop(now + 1.0);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // 3. Heavy roaring deep-water eruption
      const waterSrc = this.ctx.createBufferSource();
      waterSrc.buffer = noiseBuf;
      waterSrc.loop = true;
      const wf = this.ctx.createBiquadFilter();
      wf.type = 'lowpass';
      wf.Q.value = 1.8;
      wf.frequency.setValueAtTime(360, now);
      wf.frequency.exponentialRampToValueAtTime(2200, now + 0.26);
      wf.frequency.exponentialRampToValueAtTime(380, now + 1.55);

      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.0001, now);
      wg.gain.linearRampToValueAtTime(0.66, now + 0.14);
      wg.gain.exponentialRampToValueAtTime(0.0001, now + 1.62);

      waterSrc.connect(wf);
      wf.connect(wg);
      wg.connect(bus);
      waterSrc.start(now);
      waterSrc.stop(now + 1.68);

      // 4. Staggered giant origami crease-snaps as colossal head & limbs unfurl
      const snapOffsets = [0.02, 0.16, 0.34, 0.54];
      for (let i = 0; i < snapOffsets.length; i++) {
        const t0 = now + snapOffsets[i];
        const pSrc = this.ctx.createBufferSource();
        pSrc.buffer = noiseBuf;
        const pf = this.ctx.createBiquadFilter();
        pf.type = 'bandpass';
        pf.Q.value = 3.6;
        pf.frequency.setValueAtTime(1180 + i * 420, t0);
        pf.frequency.exponentialRampToValueAtTime(480 + i * 150, t0 + 0.16);
        const pg = this.ctx.createGain();
        pg.gain.setValueAtTime(0.0001, t0);
        pg.gain.linearRampToValueAtTime(i === 0 ? 0.46 : 0.38, t0 + 0.015);
        pg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
        pSrc.connect(pf);
        pf.connect(pg);
        pg.connect(bus);
        pSrc.start(t0);
        pSrc.stop(t0 + 0.22);
      }
    }
  }

  /**
   * Heavy deep-water splash & booming origami-sweep whoosh when colossal Kraken tentacles sweep across river lanes.
   */
  playKrakenSweepSplash(pan = 0, volume = 0.72, force = false): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (!force && now - this.lastKrakenSweepAudioTime < 0.48) return;
    this.lastKrakenSweepAudioTime = now;

    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const sweepBuf = this.buffers.get('kraken_sweep_splash');
    if (sweepBuf) {
      const sSrc = this.ctx.createBufferSource();
      sSrc.buffer = sweepBuf;
      sSrc.playbackRate.value = 0.9 + Math.random() * 0.2;
      const sg = this.ctx.createGain();
      sg.gain.value = 0.76;
      sSrc.connect(sg);
      sg.connect(bus);
      sSrc.start(now);
    }

    // Deep water displacement thump
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(108, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + 0.28);
    subG.gain.setValueAtTime(0.0001, now);
    subG.gain.linearRampToValueAtTime(0.5, now + 0.025);
    subG.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    sub.connect(subG);
    subG.connect(bus);
    sub.start(now);
    sub.stop(now + 0.4);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // Sweeping deep-water whoosh + cascading splash spray
      const wSrc = this.ctx.createBufferSource();
      wSrc.buffer = noiseBuf;
      wSrc.loop = true;
      const wf = this.ctx.createBiquadFilter();
      wf.type = 'bandpass';
      wf.Q.value = 1.9;
      wf.frequency.setValueAtTime(260, now);
      wf.frequency.exponentialRampToValueAtTime(1480, now + 0.16);
      wf.frequency.exponentialRampToValueAtTime(340, now + 0.68);

      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.0001, now);
      wg.gain.linearRampToValueAtTime(0.56, now + 0.07);
      wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.74);

      wSrc.connect(wf);
      wf.connect(wg);
      wg.connect(bus);
      wSrc.start(now);
      wSrc.stop(now + 0.78);

      // Deep low-pass water surge crest + crisp folded-paper whip accent
      const surgeSrc = this.ctx.createBufferSource();
      surgeSrc.buffer = noiseBuf;
      const surgeF = this.ctx.createBiquadFilter();
      surgeF.type = 'lowpass';
      surgeF.Q.value = 1.5;
      surgeF.frequency.setValueAtTime(1850, now + 0.03);
      surgeF.frequency.exponentialRampToValueAtTime(260, now + 0.64);
      const surgeG = this.ctx.createGain();
      surgeG.gain.setValueAtTime(0.0001, now + 0.02);
      surgeG.gain.linearRampToValueAtTime(0.36, now + 0.08);
      surgeG.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
      surgeSrc.connect(surgeF);
      surgeF.connect(surgeG);
      surgeG.connect(bus);
      surgeSrc.start(now + 0.02, 0.15);
      surgeSrc.stop(now + 0.72);

      const creaseSrc = this.ctx.createBufferSource();
      creaseSrc.buffer = noiseBuf;
      const creaseF = this.ctx.createBiquadFilter();
      creaseF.type = 'bandpass';
      creaseF.Q.value = 3.4;
      creaseF.frequency.setValueAtTime(1750, now);
      creaseF.frequency.exponentialRampToValueAtTime(780, now + 0.14);
      const creaseG = this.ctx.createGain();
      creaseG.gain.setValueAtTime(0.0001, now);
      creaseG.gain.linearRampToValueAtTime(0.28, now + 0.014);
      creaseG.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      creaseSrc.connect(creaseF);
      creaseF.connect(creaseG);
      creaseG.connect(bus);
      creaseSrc.start(now);
      creaseSrc.stop(now + 0.18);
    }
  }

  /**
   * Graceful paper-wing rustle + airy pentatonic chime swell when the Majestic Origami Dragon arrives.
   */
  playDragonArrival(pan = 0, volume = 0.62): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const notes = [392.0, 440.0, 587.33, 659.25, 880.0];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * 0.09;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(notes[i], t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.76);
    }

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 2.8;
      f.frequency.setValueAtTime(680, now);
      f.frequency.exponentialRampToValueAtTime(2100, now + 0.35);
      f.frequency.exponentialRampToValueAtTime(920, now + 0.78);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.82);
      src.connect(f);
      f.connect(g);
      g.connect(bus);
      src.start(now);
      src.stop(now + 0.86);
    }
  }

  /**
   * Shimmering paper-fold blessing arpeggio when a boat gracefully passes the Origami Dragon and earns a token drop.
   */
  playDragonBlessing(pan = 0, volume = 0.68): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const notes = [587.33, 783.99, 987.77, 1174.66, 1567.98];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.22, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.48);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.52);
    }
  }

  /**
   * Crisp paper-wing buffeting knockback cue when a boat collides directly with the Origami Dragon.
   */
  playDragonImpact(pan = 0, volume = 0.66): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(210, now);
    thump.frequency.exponentialRampToValueAtTime(64, now + 0.18);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(0.45, now + 0.01);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    thump.connect(tg);
    tg.connect(bus);
    thump.start(now);
    thump.stop(now + 0.28);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 2.2;
      f.frequency.setValueAtTime(1950, now);
      f.frequency.exponentialRampToValueAtTime(620, now + 0.16);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.42, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      src.connect(f);
      f.connect(g);
      g.connect(bus);
      src.start(now);
      src.stop(now + 0.24);
    }
  }

  /**
   * Dramatic splash/slam when a sweeping Kraken tentacle strikes a player Ink Wall (crisp paper-slam + deflection ring)
   * or slams across open river water / an unprotected boat.
   */
  playKrakenSlam(blockedByWall: boolean, pan = 0, volume = 0.82): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    // 1. Heavy impact thump
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = blockedByWall ? 'triangle' : 'sine';
    thump.frequency.setValueAtTime(blockedByWall ? 290 : 185, now);
    thump.frequency.exponentialRampToValueAtTime(blockedByWall ? 68 : 42, now + 0.22);
    tg.gain.setValueAtTime(0.0001, now);
    tg.gain.linearRampToValueAtTime(0.68, now + 0.01);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
    thump.connect(tg);
    tg.connect(bus);
    thump.start(now);
    thump.stop(now + 0.38);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // 2. Crisp paper-slam crack or heavy water slap
      const crackSrc = this.ctx.createBufferSource();
      crackSrc.buffer = noiseBuf;
      const cf = this.ctx.createBiquadFilter();
      cf.type = 'bandpass';
      cf.Q.value = blockedByWall ? 2.8 : 1.5;
      cf.frequency.setValueAtTime(blockedByWall ? 2450 : 1450, now);
      cf.frequency.exponentialRampToValueAtTime(blockedByWall ? 680 : 380, now + 0.18);

      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.0001, now);
      cg.gain.linearRampToValueAtTime(0.62, now + 0.008);
      cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

      crackSrc.connect(cf);
      cf.connect(cg);
      cg.connect(bus);
      crackSrc.start(now);
      crackSrc.stop(now + 0.25);

      // 3. Broad water splash spray
      const spSrc = this.ctx.createBufferSource();
      spSrc.buffer = noiseBuf;
      const sf = this.ctx.createBiquadFilter();
      sf.type = 'lowpass';
      sf.Q.value = 1.4;
      sf.frequency.setValueAtTime(2800, now + 0.02);
      sf.frequency.exponentialRampToValueAtTime(420, now + 0.62);

      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now + 0.015);
      sg.gain.linearRampToValueAtTime(0.42, now + 0.055);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.66);

      spSrc.connect(sf);
      sf.connect(sg);
      sg.connect(bus);
      spSrc.start(now + 0.015);
      spSrc.stop(now + 0.7);
    }

    // 4. Resonant ink-barrier deflection chime when an ink wall blocks the Kraken
    if (blockedByWall) {
      const notes = [440, 659.25];
      for (let i = 0; i < notes.length; i++) {
        const osc = this.ctx.createOscillator();
        const og = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(notes[i], now + i * 0.045);
        osc.frequency.exponentialRampToValueAtTime(notes[i] * 1.18, now + i * 0.045 + 0.22);
        og.gain.setValueAtTime(0.0001, now + i * 0.045);
        og.gain.linearRampToValueAtTime(0.22, now + i * 0.045 + 0.015);
        og.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.045 + 0.28);
        osc.connect(og);
        og.connect(bus);
        osc.start(now + i * 0.045);
        osc.stop(now + i * 0.045 + 0.32);
      }
    }
  }

  /**
   * Deep descending rumble, watery vortex splash, and rising bubble pops as the Kraken submerges back into the river.
   */
  playKrakenSubmerge(pan = 0, volume = 0.72): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 1.15);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.22);
    osc.connect(g);
    g.connect(bus);
    osc.start(now);
    osc.stop(now + 1.28);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1600, now);
      f.frequency.exponentialRampToValueAtTime(220, now + 1.15);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.38, now + 0.14);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
      src.connect(f);
      f.connect(ng);
      ng.connect(bus);
      src.start(now);
      src.stop(now + 1.25);
    }

    const bubbleOffsets = [0.22, 0.42, 0.65, 0.88];
    for (let i = 0; i < bubbleOffsets.length; i++) {
      const t0 = now + bubbleOffsets[i];
      const bOsc = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      const baseF = 160 + i * 50 + Math.random() * 35;
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(baseF, t0);
      bOsc.frequency.exponentialRampToValueAtTime(baseF * 2.1, t0 + 0.08);
      bg.gain.setValueAtTime(0.0001, t0);
      bg.gain.linearRampToValueAtTime(0.16, t0 + 0.015);
      bg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);
      bOsc.connect(bg);
      bg.connect(bus);
      bOsc.start(t0);
      bOsc.stop(t0 + 0.11);
    }
  }

  /**
   * Gentle paper-wing flutter and warm pentatonic harp chime when the Origami Swan guides a lost boat back to the current.
   */
  playSwanGuide(pan = 0, volume = 0.52): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    // Soft paper wing flutter
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(2400, now + 0.16);
      bp.Q.value = 1.8;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.16, now + 0.04);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(bus);
      src.start(now);
      src.stop(now + 0.24);
    }

    // Gentle ivory-gold two-note pentatonic chime
    const notes = [587.33, 880.0];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.46);
    }
  }

  /**
   * Warm resonant temple bell and shimmering paper chime when a riverbank Paper Shrine is inked & lit.
   */
  playShrineActivate(pan = 0, kind: 'reinforced' | 'speed', volume = 0.65): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const freqs = kind === 'reinforced' ? [392.0, 587.33, 783.99] : [440.0, 659.25, 987.77];
    for (let i = 0; i < freqs.length; i++) {
      const t0 = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freqs[i], t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.28 : 0.18, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.72);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.76);
    }
  }

  /**
   * Crisp uplifting chord when a boat passes through an activated Paper Shrine aura and upgrades.
   */
  playShrineUpgrade(pan = 0, kind: 'reinforced' | 'speed', volume = 0.62): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const notes = kind === 'reinforced' ? [329.63, 493.88, 659.25, 987.77] : [523.25, 659.25, 783.99, 1174.66];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * 0.048;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = kind === 'reinforced' && i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(notes[i], t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.19, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    }
  }

  private lastInkStrokeAudioTime = 0;

  /**
   * Gentle, tactile paper crinkling (filtered noise bursts & crisp origami-fold transients)
   * layered with responsive water ripple tones and soft liquid swish while drawing an ink wall.
   */
  playInkWallStroke(pan = 0, speedFactor = 0.5, volume = 0.52): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastInkStrokeAudioTime < 0.095) return;
    this.lastInkStrokeAudioTime = now;

    const spd = Math.max(0.15, Math.min(1.6, speedFactor));
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // 1. Tactile kozo paper crinkle burst (high bandpass noise + crisp origami micro-transient)
      const crinkleSrc = this.ctx.createBufferSource();
      crinkleSrc.buffer = noiseBuf;
      const offset = Math.random() * 0.45;

      const crinkleBp = this.ctx.createBiquadFilter();
      crinkleBp.type = 'bandpass';
      crinkleBp.Q.value = 3.2;
      const baseCrinkleHz = 2750 + spd * 950 + (Math.random() - 0.5) * 420;
      crinkleBp.frequency.setValueAtTime(baseCrinkleHz, now);
      crinkleBp.frequency.exponentialRampToValueAtTime(baseCrinkleHz * 1.28, now + 0.055);

      const crinkleGain = this.ctx.createGain();
      crinkleGain.gain.setValueAtTime(0.0001, now);
      crinkleGain.gain.linearRampToValueAtTime(0.24, now + 0.008);
      crinkleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.078);

      crinkleSrc.connect(crinkleBp);
      crinkleBp.connect(crinkleGain);
      crinkleGain.connect(bus);
      crinkleSrc.start(now, offset, 0.09);

      // Crisp secondary origami fold micro-crinkle
      const foldSrc = this.ctx.createBufferSource();
      foldSrc.buffer = noiseBuf;
      const foldBp = this.ctx.createBiquadFilter();
      foldBp.type = 'highpass';
      foldBp.frequency.setValueAtTime(3600 + Math.random() * 900, now + 0.024);
      const foldGain = this.ctx.createGain();
      foldGain.gain.setValueAtTime(0.0001, now + 0.024);
      foldGain.gain.linearRampToValueAtTime(0.12, now + 0.03);
      foldGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);
      foldSrc.connect(foldBp);
      foldBp.connect(foldGain);
      foldGain.connect(bus);
      foldSrc.start(now + 0.024, (offset + 0.2) % 0.7, 0.06);

      // 2. Soft water surface swish under the brush stroke
      const swishSrc = this.ctx.createBufferSource();
      swishSrc.buffer = noiseBuf;
      const swishBp = this.ctx.createBiquadFilter();
      swishBp.type = 'bandpass';
      swishBp.Q.value = 2.1;
      swishBp.frequency.setValueAtTime(620 + spd * 180, now);
      swishBp.frequency.exponentialRampToValueAtTime(1280 + spd * 240, now + 0.11);
      const swishGain = this.ctx.createGain();
      swishGain.gain.setValueAtTime(0.0001, now);
      swishGain.gain.linearRampToValueAtTime(0.14, now + 0.022);
      swishGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
      swishSrc.connect(swishBp);
      swishBp.connect(swishGain);
      swishGain.connect(bus);
      swishSrc.start(now, (offset + 0.45) % 0.7, 0.15);
    }

    // 3. Responsive pitch-modulated water droplet / ripple tone
    const dropOsc = this.ctx.createOscillator();
    const dropGain = this.ctx.createGain();
    const baseDropHz = 410 + spd * 195 + Math.random() * 110;
    dropOsc.type = 'sine';
    dropOsc.frequency.setValueAtTime(baseDropHz, now);
    dropOsc.frequency.exponentialRampToValueAtTime(baseDropHz * 1.42, now + 0.065);
    dropGain.gain.setValueAtTime(0.0001, now);
    dropGain.gain.linearRampToValueAtTime(0.13, now + 0.01);
    dropGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    dropOsc.connect(dropGain);
    dropGain.connect(bus);
    dropOsc.start(now);
    dropOsc.stop(now + 0.11);
  }

  /**
   * Satisfying soft paper-set origami fold + resonant water-ripple chord when an ink wall is committed.
   */
  playInkWallCommit(pan = 0, wallLength = 3.0, volume = 0.62): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    const lenFactor = Math.max(0.65, Math.min(1.35, wallLength / 4.2));
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      // 1. Crisp double paper-crease settle transient
      const freqs = [2150, 3400];
      for (let i = 0; i < freqs.length; i++) {
        const t0 = now + i * 0.036;
        const src = this.ctx.createBufferSource();
        src.buffer = noiseBuf;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.value = 2.8;
        bp.frequency.setValueAtTime(freqs[i], t0);
        bp.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, t0 + 0.075);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(i === 0 ? 0.24 : 0.18, t0 + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
        src.connect(bp);
        bp.connect(g);
        g.connect(bus);
        src.start(t0, Math.random() * 0.5, 0.1);
      }

      // 2. Smooth liquid settle swish
      const wSrc = this.ctx.createBufferSource();
      wSrc.buffer = noiseBuf;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.Q.value = 1.6;
      lp.frequency.setValueAtTime(1150, now + 0.015);
      lp.frequency.exponentialRampToValueAtTime(420, now + 0.24);
      const wg = this.ctx.createGain();
      wg.gain.setValueAtTime(0.0001, now + 0.015);
      wg.gain.linearRampToValueAtTime(0.16 * lenFactor, now + 0.045);
      wg.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      wSrc.connect(lp);
      lp.connect(wg);
      wg.connect(bus);
      wSrc.start(now + 0.015, Math.random() * 0.4, 0.28);
    }

    // 3. Soft resonant water-ripple chord (pentatonic droplets settling across the current)
    const chord = [392.0, 523.25, 659.25];
    for (let i = 0; i < chord.length; i++) {
      const t0 = now + 0.012 + i * 0.042;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(chord[i] * 0.94, t0);
      osc.frequency.exponentialRampToValueAtTime(chord[i] * 1.03, t0 + 0.08);
      osc.frequency.exponentialRampToValueAtTime(chord[i], t0 + 0.26);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime((i === 0 ? 0.15 : 0.12) * lenFactor, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.35);
    }
  }

  /**
   * Warm amber bell chime + delicate paper lantern flutter + water plink when a boat collects a drifting lantern float.
   */
  playLanternCollect(pan = 0, volume = 0.7): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(out);

    // 1. Warm pentatonic paper-lantern bell arpeggio
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i++) {
      const t0 = now + i * 0.052;
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const og = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t0);
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(notes[i] * 2.0, t0);
      og.gain.value = 0.14;

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.21, t0 + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.56);

      osc.connect(g);
      overtone.connect(og);
      og.connect(g);
      g.connect(bus);

      osc.start(t0);
      overtone.start(t0);
      osc.stop(t0 + 0.6);
      overtone.stop(t0 + 0.6);
    }

    // 2. Delicate paper-lantern crinkle flutter
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.6;
      bp.frequency.setValueAtTime(2600, now);
      bp.frequency.exponentialRampToValueAtTime(3800, now + 0.12);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.linearRampToValueAtTime(0.16, now + 0.018);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(bus);
      src.start(now, Math.random() * 0.4, 0.18);
    }
  }

  private lastInkSplashAudioTime = 0;

  /**
   * Soft wet watercolor splash + delicate ink droplet plink when an ink wall deflects a boat or mine.
   */
  playInkWallSplash(pan = 0, strength = 0.7, volume = 0.48): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (now - this.lastInkSplashAudioTime < 0.14) return;
    this.lastInkSplashAudioTime = now;

    const str = Math.max(0.35, Math.min(1.4, strength));
    const out = this.createPanner(pan);
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume * str, now);
    bus.connect(out);

    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.65;
      bp.frequency.setValueAtTime(1450 * str, now);
      bp.frequency.exponentialRampToValueAtTime(480, now + 0.24);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.26, now + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);

      src.connect(bp);
      bp.connect(g);
      g.connect(bus);
      src.start(now, Math.random() * 0.4, 0.28);
    }

    // Two gentle liquid droplet plinks
    const baseHz = 460 + Math.random() * 140;
    for (let i = 0; i < 2; i++) {
      const t0 = now + i * 0.048;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseHz * (1 + i * 0.36), t0);
      osc.frequency.exponentialRampToValueAtTime(baseHz * (1.42 + i * 0.42), t0 + 0.065);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.11, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.095);
    }
  }

  /**
   * Gentle cherry blossom petal gale onset: airy furin glass wind-chime shimmer + soft silky rustling breeze.
   */
  playPetalGaleOnset(volume = 0.52): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(this.masterGain);

    // 1. Silky rustling spring breeze sweep across the valley
    const noiseBuf = this.getNoiseBuffer();
    if (noiseBuf) {
      const breezeSrc = this.ctx.createBufferSource();
      breezeSrc.buffer = noiseBuf;
      breezeSrc.loop = true;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.9;
      bp.frequency.setValueAtTime(620, now);
      bp.frequency.exponentialRampToValueAtTime(1750, now + 0.72);
      bp.frequency.exponentialRampToValueAtTime(840, now + 1.85);

      const bg = this.ctx.createGain();
      bg.gain.setValueAtTime(0.0001, now);
      bg.gain.linearRampToValueAtTime(0.22, now + 0.48);
      bg.gain.exponentialRampToValueAtTime(0.0001, now + 1.95);

      breezeSrc.connect(bp);
      bp.connect(bg);
      bg.connect(bus);
      breezeSrc.start(now);
      breezeSrc.stop(now + 2.0);
    }

    // 2. Delicate crystalline furin wind-chime pentatonic shimmer
    const chimes = [
      { freq: 1174.66, t: 0.08, dur: 0.95, amp: 0.14 },
      { freq: 1567.98, t: 0.22, dur: 1.05, amp: 0.12 },
      { freq: 1760.0, t: 0.38, dur: 0.9, amp: 0.11 },
      { freq: 2349.32, t: 0.56, dur: 1.15, amp: 0.09 },
      { freq: 1975.53, t: 0.78, dur: 0.85, amp: 0.08 },
    ];
    for (const c of chimes) {
      const t0 = now + c.t;
      const osc = this.ctx.createOscillator();
      const shimmer = this.ctx.createOscillator();
      const g = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(c.freq, t0);
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(c.freq * 2.004, t0);

      const sg = this.ctx.createGain();
      sg.gain.value = 0.16;

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(c.amp, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + c.dur);

      osc.connect(g);
      shimmer.connect(sg);
      sg.connect(g);
      g.connect(bus);

      osc.start(t0);
      shimmer.start(t0);
      osc.stop(t0 + c.dur + 0.04);
      shimmer.stop(t0 + c.dur + 0.04);
    }
  }

  /**
   * Traditional sumi-e calligraphy stamp press: tactile wooden hanko seal thump,
   * soft wet-ink dispersion, and a resonant harmonic note tailored to Wind / Tortoise / Lotus.
   */
  playStampPress(kind: 'wind' | 'tortoise' | 'lotus', pan = 0, volume = 0.62): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      bus.connect(p);
      p.connect(this.masterGain);
    } else {
      bus.connect(this.masterGain);
    }

    // 1. Wooden hanko seal thump
    const thump = this.ctx.createOscillator();
    const thumpG = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(165, now);
    thump.frequency.exponentialRampToValueAtTime(58, now + 0.14);
    thumpG.gain.setValueAtTime(0.001, now);
    thumpG.gain.linearRampToValueAtTime(0.36, now + 0.01);
    thumpG.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    thump.connect(thumpG);
    thumpG.connect(bus);
    thump.start(now);
    thump.stop(now + 0.24);

    // 2. Signature harmonic resonance per crest
    const freqs =
      kind === 'wind'
        ? [587.33, 880.0, 1174.66]
        : kind === 'tortoise'
          ? [293.66, 440.0, 587.33]
          : [523.25, 659.25, 1046.5];
    freqs.forEach((f, idx) => {
      if (!this.ctx) return;
      const t0 = now + 0.02 + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = kind === 'tortoise' ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.14 - idx * 0.025, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.68);
    });
  }

  /** Short shimmering chime when a paper boat crosses a stamped sumi-e crest */
  playStampBuff(kind: 'wind' | 'tortoise' | 'lotus', pan = 0, volume = 0.48): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      bus.connect(p);
      p.connect(this.masterGain);
    } else {
      bus.connect(this.masterGain);
    }

    const base = kind === 'wind' ? 784 : kind === 'tortoise' ? 493.88 : 659.25;
    [base, base * 1.5].forEach((f, i) => {
      if (!this.ctx) return;
      const t0 = now + i * 0.05;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(g);
      g.connect(bus);
      osc.start(t0);
      osc.stop(t0 + 0.45);
    });
  }

  /** Celebratory ascending koto/harp arpeggio when a floating water lily reaches a harbor */
  playWaterLilyHarbor(volume = 0.66): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.gain.setValueAtTime(volume, now);
    bus.connect(this.masterGain);

    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const t0 = now + idx * 0.065;
      const osc = this.ctx.createOscillator();
      const over = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      over.type = 'sine';
      over.frequency.setValueAtTime(freq * 2, t0);

      const og = this.ctx.createGain();
      og.gain.value = 0.22;

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.18, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);

      osc.connect(g);
      over.connect(og);
      og.connect(g);
      g.connect(bus);
      osc.start(t0);
      over.start(t0);
      osc.stop(t0 + 0.98);
      over.stop(t0 + 0.98);
    });
  }

  dispose(): void {
    this.stopWhirlpoolLoop(true);
    if (this.tempestNoiseSrc) {
      try {
        this.tempestNoiseSrc.stop();
      } catch {
        // ignore
      }
      this.tempestNoiseSrc = null;
      this.tempestAmbienceGain = null;
      this.tempestAmbienceFilter = null;
    }
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
      } catch {
        // ignore
      }
      this.bgmSource = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
