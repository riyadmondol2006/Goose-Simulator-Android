import { readStored, writeStored } from "../utils/storage";
import { settings } from "./Settings";

const MASTER_VOLUME = 0.6;

// Music settings
const MUSIC_VOLUME = 0.35; // relative to the sound effects
const TEMPO = 116; // beats per minute
const EIGHTH_NOTE = 60 / TEMPO / 2;
const BARS = 4;
const C3 = 130.81; // frequencies of the notes that the semitone numbers below count from
const C4 = 261.63;
// Bass root of each bar, in semitones above C3: C, A, F, G
const BASS_ROOTS = [0, -3, -7, -5];
// Melody: eight eighth-notes per bar, in semitones above C4 (null = rest)
const MELODY: (number | null)[][] = [
  [7, null, 4, 7, 12, null, 7, 4],
  [9, null, 12, 9, 16, null, 12, 9],
  [9, null, 5, 9, 12, null, 9, 5],
  [11, null, 7, 11, 14, null, 11, 7],
];

// The honk voices. The player unlocks them by playing (see Cosmetics.ts).
export type HonkVoice = "classic" | "squeaky" | "deep" | "kazoo";
const LONG_HONK_STRETCH = 2.6; // a long honk lasts this many times longer
interface VoiceSettings {
  wave1: OscillatorType;
  wave2: OscillatorType;
  pitch: number; // base frequency in Hz
  detune: number; // cents between the two oscillators
  filterHz: number; // the band the honk is squeezed into (gives the nasal quality)
  filterQ: number;
  wobbleHz: number;
  wobbleDepth: number; // Hz of pitch wobble
  length: number; // seconds
  volume: number;
}
const VOICES: Record<HonkVoice, VoiceSettings> = {
  classic: { wave1: "sawtooth", wave2: "square", pitch: 420, detune: 15, filterHz: 1100, filterQ: 1.2, wobbleHz: 32, wobbleDepth: 25, length: 0.35, volume: 0.45 },
  squeaky: { wave1: "triangle", wave2: "sine", pitch: 900, detune: 8, filterHz: 2200, filterQ: 2, wobbleHz: 45, wobbleDepth: 30, length: 0.22, volume: 0.4 },
  deep: { wave1: "sawtooth", wave2: "sawtooth", pitch: 190, detune: 20, filterHz: 520, filterQ: 1.5, wobbleHz: 22, wobbleDepth: 14, length: 0.5, volume: 0.55 },
  kazoo: { wave1: "sawtooth", wave2: "sawtooth", pitch: 520, detune: 35, filterHz: 1700, filterQ: 3, wobbleHz: 6, wobbleDepth: 18, length: 0.4, volume: 0.35 },
};

// Every sound and the music are generated in code with the Web Audio API, so there are no audio files to load.
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null; // everything goes through this (sound on/off)
  private effects: GainNode | null = null; // every sound that is not music (the Effects slider)
  private noiseBuffer: AudioBuffer | null = null;

  private musicGain: GainNode | null = null;
  private musicLevel = 1; // quieter behind the menus (setMusicLevel)
  private musicTimer = 0;
  private musicStep = 0;
  private musicNextTime = 0;

  private alarmStop: (() => void) | null = null;

  // Sound on/off, remembered between visits.
  muted = readStored("goose.muted") === "1";

  setMuted(muted: boolean): void {
    this.muted = muted;
    writeStored("goose.muted", muted ? "1" : "0");
    if (this.master) this.master.gain.value = muted ? 0 : MASTER_VOLUME;
  }

  constructor() {
    settings.onChange.add((s) => {
      if (this.ctx && this.effects) this.effects.gain.setTargetAtTime(s.effects, this.ctx.currentTime, 0.05);
      this.setMusicLevel(this.musicLevel);
    });
    // Browsers only allow sound after the player has interacted with the page,
    // so we create the audio context on the first click or key press.
    // iPhones and iPads only count a finger that is lifted (touchend or click), not one that goes down.
    const unlock = () => this.getContext();
    for (const type of ["pointerdown", "pointerup", "touchend", "click", "keydown"]) window.addEventListener(type, unlock);
    // After a phone call or switching apps, iOS leaves the context suspended or "interrupted".
    // In the background the app is silent.
    document.addEventListener("visibilitychange", () => {
      if (!this.ctx) return;
      if (document.hidden) void this.ctx.suspend().catch(() => {});
      else this.getContext();
    });
  }

  private getContext(): AudioContext | null {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return null;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
      this.effects = this.ctx.createGain();
      this.effects.gain.value = settings.data.effects;
      this.effects.connect(this.master);
    }
    if (this.ctx.state !== "running") void this.ctx.resume().catch(() => {}); // also "interrupted" on iOS
    return this.ctx;
  }

  // A "HONK" in one of the voices (see VOICES). A long honk is the same voice, held for longer and louder.
  // Every honk has a slightly random pitch so it doesn't get repetitive.
  playHonk(voice: HonkVoice = "classic", long = false): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    const v = VOICES[voice] ?? VOICES.classic;
    const now = ctx.currentTime;
    const length = v.length * (long ? LONG_HONK_STRETCH : 1);
    const end = now + length + 0.02;
    const base = v.pitch * (0.9 + Math.random() * 0.25) * (long ? 0.92 : 1);
    const volume = v.volume * (long ? 1.25 : 1);

    const osc1 = ctx.createOscillator();
    osc1.type = v.wave1;
    const osc2 = ctx.createOscillator();
    osc2.type = v.wave2;
    osc2.detune.value = v.detune;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = v.filterHz;
    filter.Q.value = v.filterQ;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.03);
    if (long) gain.gain.setValueAtTime(volume, now + length * 0.6); // hold the loud part
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);

    // Pitch goes up quickly, then slides down.
    for (const osc of [osc1, osc2]) {
      osc.frequency.setValueAtTime(base * 0.9, now);
      osc.frequency.linearRampToValueAtTime(base * 1.15, now + 0.07);
      osc.frequency.linearRampToValueAtTime(base * (long ? 0.7 : 0.8), now + length * 0.95);
      osc.connect(filter);
      osc.start(now);
      osc.stop(end);
    }

    // A wobble gives the honk its rattly (or, for the kazoo, buzzy and wavering) quality.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = v.wobbleHz;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = v.wobbleDepth;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);
    lfo.start(now);
    lfo.stop(end);

    filter.connect(gain);
    gain.connect(this.effects ?? this.master);
  }

  playPickup(): void {
    this.blip("sine", 520, 880, 0.09, 0.35);
  }

  playDrop(): void {
    this.blip("triangle", 320, 110, 0.14, 0.4);
  }

  // A silly "boing" followed by a falling squeak when the goose is caught.
  playCaught(): void {
    this.blip("sine", 180, 620, 0.18, 0.4);
    window.setTimeout(() => this.blip("triangle", 900, 200, 0.5, 0.3), 120);
  }

  // Three quick bursts of filtered noise, like flapping wings.
  playFlap(): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;

    const source = ctx.createBufferSource();
    source.buffer = this.getNoise(ctx);

    // Band-pass around 450 Hz gives a soft "whoosh" instead of a hissy rasp.
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 450;
    filter.Q.value = 0.6;

    // Cut the remaining high frequencies so it sounds muffled, like feathers.
    const softener = ctx.createBiquadFilter();
    softener.type = "lowpass";
    softener.frequency.value = 1200;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.13;
      gain.gain.linearRampToValueAtTime(0.16, t + 0.06);
      gain.gain.linearRampToValueAtTime(0.02, t + 0.12);
    }
    gain.gain.linearRampToValueAtTime(0.0001, now + 0.4);

    source.connect(filter);
    filter.connect(softener);
    softener.connect(gain);
    gain.connect(this.effects ?? this.master);
    source.start(now);
    source.stop(now + 0.4);
  }

  // A soft footstep: a tiny burst of filtered noise. Paved ground sounds sharper than grass.
  // `quiet` is used while sneaking: much softer.
  playStep(running: boolean, paved: boolean, quiet = false): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    const length = running ? 0.07 : 0.09;

    const source = ctx.createBufferSource();
    source.buffer = this.getNoise(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = (paved ? 1500 : 700) * (0.85 + Math.random() * 0.3);

    const gain = ctx.createGain();
    const volume = (running ? 0.16 : 0.1) * (0.8 + Math.random() * 0.4) * (quiet ? 0.2 : 1);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.effects ?? this.master);
    source.start(now, Math.random() * 0.25, length); // a random bit of the noise, so no two steps are identical
  }

  // A dull thud when landing. `impact` goes from 0 (small hop) to 1 (big fall).
  playLand(impact: number): void {
    this.blip("sine", 150, 55, 0.14, 0.15 + impact * 0.25);
  }

  // ---------- Sounds for the districts ----------

  // A splash: a burst of noise that gets duller, plus a few bubbles.
  playSplash(): void {
    this.noiseBurst(0, 0.5, "lowpass", 2400, 0.7, 0.35, 0.25);
    this.noiseBurst(0.05, 0.25, "highpass", 1800, 0.7, 0.12, 1);
    for (let i = 0; i < 4; i++) this.sfxTone("sine", 300 + Math.random() * 300, 0.12 + i * 0.07, 0.09, 0.12, 1.8);
  }

  // Things tipping over (a bin, a stack of crates): a thud, then rattling bits.
  playCrash(): void {
    this.sfxTone("sine", 140, 0, 0.25, 0.5, 0.35);
    this.noiseBurst(0, 0.3, "lowpass", 1500, 0.7, 0.4, 0.35);
    for (let i = 0; i < 6; i++) {
      this.noiseBurst(0.12 + i * 0.07 + Math.random() * 0.05, 0.07, "bandpass", 1800 + Math.random() * 2500, 2.2, 0.22 - i * 0.02, 1);
    }
  }

  // A fire-alarm bell that rings for `seconds` seconds. Call stopAlarmBell() to stop it earlier.
  playAlarmBell(seconds = 4): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    this.stopAlarmBell();
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.03);
    gain.gain.setValueAtTime(0.28, now + Math.max(0.05, seconds - 0.1));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);

    // Two tones, ringing on and off quickly (a square wave switches the volume).
    const ring = ctx.createGain();
    ring.gain.value = 0.5;
    const ringLfo = ctx.createOscillator();
    ringLfo.type = "square";
    ringLfo.frequency.value = 14;
    const ringDepth = ctx.createGain();
    ringDepth.gain.value = 0.5;
    ringLfo.connect(ringDepth);
    ringDepth.connect(ring.gain);

    const oscillators = [ringLfo];
    for (const hz of [1450, 1830]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = hz;
      osc.connect(ring);
      oscillators.push(osc);
    }
    ring.connect(gain);
    gain.connect(this.effects ?? this.master);
    for (const osc of oscillators) {
      osc.start(now);
      osc.stop(now + seconds + 0.05);
    }
    this.alarmStop = () => {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      for (const osc of oscillators) {
        try {
          osc.stop(t + 0.06);
        } catch {
          // Already stopped.
        }
      }
      this.alarmStop = null;
    };
  }

  stopAlarmBell(): void {
    this.alarmStop?.();
  }

  // A crowd gasp: breath in (rising noise), with a low murmur behind it.
  playGasp(): void {
    this.noiseBurst(0, 0.45, "bandpass", 900, 1.5, 0.2, 2.4);
    this.noiseBurst(0.1, 0.7, "bandpass", 420, 2, 0.12, 0.8);
    this.sfxTone("sawtooth", 190, 0.12, 0.5, 0.04, 0.8);
    this.sfxTone("sawtooth", 235, 0.18, 0.45, 0.03, 0.85);
  }

  // Paper tearing: a few quick scratchy bursts.
  playPaperRip(): void {
    for (let i = 0; i < 7; i++) {
      this.noiseBurst(i * 0.045 + Math.random() * 0.02, 0.05, "highpass", 2500 + Math.random() * 2000, 1, 0.18, 1);
    }
  }

  // A car horn: two short beeps, a major third apart.
  playCarHorn(): void {
    for (const start of [0, 0.28]) {
      this.sfxTone("square", 440, start, 0.2, 0.18, 1);
      this.sfxTone("square", 554, start, 0.2, 0.18, 1);
    }
  }

  // A sparkly rising arpeggio when something new is unlocked.
  playUnlock(): void {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((hz, i) => {
      this.sfxTone("triangle", hz, i * 0.07, 0.35, 0.2, 1);
      this.sfxTone("sine", hz * 2, i * 0.07, 0.25, 0.06, 1);
    });
  }

  // A little fanfare when a prank is finished.
  playPrankComplete(): void {
    this.sfxTone("square", 392, 0, 0.1, 0.16, 1);
    this.sfxTone("square", 523.25, 0.1, 0.1, 0.16, 1);
    this.sfxTone("square", 659.25, 0.2, 0.28, 0.16, 1);
    this.sfxTone("triangle", 1046.5, 0.2, 0.3, 0.12, 1);
  }

  // One note straight into the sound effects volume, starting `delay` seconds from now.
  // `endRatio` slides the pitch to hz * endRatio over the note.
  private sfxTone(type: OscillatorType, hz: number, delay: number, duration: number, volume: number, endRatio: number): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    const time = ctx.currentTime + delay;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, time);
    if (endRatio !== 1) osc.frequency.exponentialRampToValueAtTime(hz * endRatio, time + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + Math.min(0.02, duration / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(gain);
    gain.connect(this.effects ?? this.master);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  // A burst of filtered noise starting `delay` seconds from now. The filter slides from `freq`
  // to `freq * endRatio`.
  private noiseBurst(delay: number, duration: number, type: BiquadFilterType, freq: number, q: number, volume: number, endRatio: number): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    const time = ctx.currentTime + delay;
    const length = Math.min(duration, 0.4);

    const source = ctx.createBufferSource();
    source.buffer = this.getNoise(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, time);
    if (endRatio !== 1) filter.frequency.exponentialRampToValueAtTime(Math.max(40, freq * endRatio), time + length);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + Math.min(0.02, length / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + length);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.effects ?? this.master);
    source.start(time, Math.random() * 0.05, length);
  }

  // ---------- Music ----------
  // A cheerful 4-bar loop (C, Am, F, G) made of a bass line and a bouncing melody.
  // A tiny scheduler plays the notes slightly ahead of time, so the tempo stays steady.

  startMusic(): void {
    if (this.musicTimer !== 0) return;
    const ctx = this.getContext();
    if (!ctx || !this.master) return;

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = MUSIC_VOLUME * this.musicLevel * settings.data.music;
    this.musicGain.connect(this.master);

    this.musicStep = 0;
    this.musicNextTime = ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 50);
  }

  // 1 = normal, lower = quieter (used while the game is paused).
  setMusicLevel(level: number): void {
    this.musicLevel = level;
    if (!this.ctx || !this.musicGain) return;
    this.musicGain.gain.setTargetAtTime(MUSIC_VOLUME * level * settings.data.music, this.ctx.currentTime, 0.15);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    // If the page was in the background, the clock ran on: skip ahead instead of playing a burst of old notes.
    if (this.musicNextTime < ctx.currentTime) this.musicNextTime = ctx.currentTime + 0.05;

    while (this.musicNextTime < ctx.currentTime + 0.25) {
      this.playMusicStep(this.musicStep, this.musicNextTime);
      this.musicNextTime += EIGHTH_NOTE;
      this.musicStep = (this.musicStep + 1) % (BARS * 8);
    }
  }

  private playMusicStep(step: number, time: number): void {
    const bar = Math.floor(step / 8);
    const beat = step % 8;

    // Bass: the chord root on beats 1 and 3 (long), and the fifth in between (short).
    if (beat % 2 === 0) {
      const root = BASS_ROOTS[bar];
      const semitones = beat % 4 === 0 ? root : root + 7;
      this.tone("triangle", C3 * 2 ** (semitones / 12), time, beat % 4 === 0 ? 0.4 : 0.2, 0.5);
    }

    // Melody
    const note = MELODY[bar][beat];
    if (note !== null) this.tone("square", C4 * 2 ** (note / 12), time, 0.2, 0.16);
  }

  // One note with a quick attack and fade-out, sent into the music volume.
  private tone(type: OscillatorType, hz: number, time: number, duration: number, volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = hz;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  // A short beep whose pitch slides from one note to another.
  private blip(type: OscillatorType, fromHz: number, toHz: number, duration: number, volume: number): void {
    const ctx = this.getContext();
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(fromHz, now);
    osc.frequency.exponentialRampToValueAtTime(toHz, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.effects ?? this.master);
    osc.start(now);
    osc.stop(now + duration);
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const length = Math.floor(ctx.sampleRate * 0.4);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }
}
