// audio.js — every sound is synthesised with WebAudio: no audio files.
//
// The crowd is a looped, filtered noise bed whose volume follows the
// match excitement; whistles, kicks, cheers and the goal horn are small
// oscillator/noise gestures built on top of it. Audio only starts after
// the first user gesture (browsers require that), via unlock().

export function createAudio() {
  let ctx = null;
  let master = null;
  let crowdGain = null;
  let crowdSrc = null;
  let muted = false;
  let excitement = 0.2;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
      startCrowd();
      return true;
    } catch {
      return false;
    }
  }

  function noiseBuffer(seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function startCrowd() {
    crowdSrc = ctx.createBufferSource();
    crowdSrc.buffer = noiseBuffer(2);
    crowdSrc.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.6;
    crowdGain = ctx.createGain();
    crowdGain.gain.value = 0.015;
    crowdSrc.connect(filter);
    filter.connect(crowdGain);
    crowdGain.connect(master);
    crowdSrc.start();
  }

  /** Short filtered noise burst, e.g. a boot striking the ball. */
  function thump(power, freq) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5 * power + 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + 0.13);
  }

  /** A pure tone that slides a little, used for whistle and horn notes. */
  function tone(freq, dur, type, vol, slideTo) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.setValueAtTime(vol, t + dur - 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function cheerBurst(intensity, dur) {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(Math.max(0.3, dur));
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.4;
    const g = ctx.createGain();
    const peak = 0.12 + 0.28 * Math.min(1, intensity);
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.12);
    g.gain.setValueAtTime(peak, t + dur * 0.5);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  return {
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
    },
    isMuted() {
      return muted;
    },
    /** Crowd bed follows the match: louder near goal and after goals.
     *  setTargetAtTime keeps the change smooth instead of jumping. */
    setExcitement(v) {
      excitement = v;
      if (crowdGain && ctx) {
        crowdGain.gain.setTargetAtTime(0.012 + 0.05 * v, ctx.currentTime, 0.4);
      }
    },
    kick(power) {
      thump(0.3 + power * 0.7, 900 + power * 500);
    },
    whistle(long, short) {
      if (!ensure()) return;
      const t = ctx.currentTime;
      // A pea whistle: two close high tones beating against each other.
      const blow = (start, dur) => {
        for (const f of [2350, 2480]) {
          const o = ctx.createOscillator();
          o.type = 'square';
          o.frequency.value = f;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.0001, start);
          g.gain.exponentialRampToValueAtTime(0.05, start + 0.02);
          g.gain.setValueAtTime(0.05, start + dur - 0.03);
          g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
          o.connect(g);
          g.connect(master);
          o.start(start);
          o.stop(start + dur + 0.02);
        }
      };
      if (short) {
        blow(t, 0.16);
        blow(t + 0.22, 0.16);
      } else if (long) {
        blow(t, 0.5);
        blow(t + 0.6, 0.5);
        blow(t + 1.2, 0.9);
      } else {
        blow(t, 0.35);
      }
    },
    horn() {
      tone(220, 0.5, 'sawtooth', 0.12, 233);
      tone(277, 0.5, 'sawtooth', 0.1, 294);
      tone(330, 0.55, 'sawtooth', 0.1, 349);
    },
    cheer(intensity, dur) {
      cheerBurst(intensity, dur);
    },
    clang() {
      // Post struck: a few inharmonic metallic partials.
      tone(1244, 0.5, 'sine', 0.12);
      tone(1866, 0.35, 'sine', 0.07);
      tone(831, 0.6, 'sine', 0.08);
    },
    groan() {
      // Crowd disappointment: a low falling moan.
      if (!ensure()) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(160, t);
      o.frequency.exponentialRampToValueAtTime(90, t + 0.7);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 500;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      o.connect(filter);
      filter.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 0.8);
    },
  };
}
