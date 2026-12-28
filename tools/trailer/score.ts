/**
 * =============================================================================
 * Presentation Film: the music
 * =============================================================================
 *
 * Computed from oscillators and noise, so that it belongs to the project. Two
 * beats per second, in D: it holds its breath on the title cards and lands on
 * the cuts listed in `shots.ts`.
 */

import { LENGTH, SHOTS, shotOf } from "./shots";

const SOUND_RATE = 48_000;
const BEAT = 0.5;
const hertz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** One chord per bar of two seconds: D minor, B flat, F, C, as notes from low to high */
const CHORDS = [[50, 57, 62, 65, 69], [46, 53, 62, 65, 70], [53, 60, 65, 69, 72], [48, 55, 64, 67, 72]];
const LAST = [50, 57, 62, 66, 69, 74];
/** Over the fast part, in half beats. 0 is a rest */
const MELODY = [74, 0, 77, 0, 81, 0, 0, 79, 77, 0, 74, 0, 70, 0, 72, 0, 72, 0, 77, 0, 81, 0, 0, 84, 79, 0, 76, 0, 72, 0, 76, 0];

export async function score(): Promise<ArrayBuffer> {
  const context = new OfflineAudioContext(2, Math.ceil((LENGTH + 0.05) * SOUND_RATE), SOUND_RATE);
  // Repeatable noise: the film sounds the same each time it is made
  let seed = 7;
  const chance = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const noise = context.createBuffer(1, SOUND_RATE * 4, SOUND_RATE);
  noise.getChannelData(0).forEach((_, i, data) => { data[i] = chance(); });

  const master = context.createDynamicsCompressor();
  master.threshold.value = -14;
  master.ratio.value = 3;
  master.attack.value = 0.006;
  master.release.value = 0.2;
  master.connect(context.destination);
  const room = context.createConvolver();
  const tail = context.createBuffer(2, SOUND_RATE * 3, SOUND_RATE);
  for (let side = 0; side < 2; side++) tail.getChannelData(side).forEach((_, i, data) => { data[i] = chance() * (1 - i / data.length) ** 3.2; });
  room.buffer = tail;
  const wet = context.createGain();
  wet.gain.value = 0.3;
  room.connect(wet).connect(master);

  /** What the kick pushes down for an instant */
  const music = context.createGain();
  music.connect(master);
  music.connect(room);

  function envelope(at: number, attack: number, hold: number, release: number, level: number) {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + attack);
    gain.gain.setValueAtTime(level, at + attack + hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    return gain;
  }
  function tone(type: OscillatorType, note: number, at: number, length: number, target: AudioNode, detune = 0) {
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = hertz(note);
    oscillator.detune.value = detune;
    oscillator.connect(target);
    oscillator.start(at);
    oscillator.stop(at + length);
    return oscillator;
  }
  function hiss(at: number, length: number, target: AudioNode) {
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(target);
    source.start(at, (at * 0.37) % 3);
    source.stop(at + length);
  }
  function filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const node = context.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  }

  function pad(notes: number[], at: number, length: number, level: number, bright: number) {
    const tone1 = filter("lowpass", bright);
    tone1.frequency.setValueAtTime(bright * 0.5, at);
    tone1.frequency.linearRampToValueAtTime(bright, at + length * 0.7);
    const gain = envelope(at, 0.25, Math.max(0.05, length - 0.35), 0.7, level / notes.length);
    tone1.connect(gain).connect(music);
    for (const note of notes) for (const detune of [-9, 0, 8]) tone("sawtooth", note, at, length + 0.9, tone1, detune);
  }
  function pluck(note: number, at: number, level: number, side: number) {
    const body = filter("lowpass", 5200, 2);
    body.frequency.setValueAtTime(5200, at);
    body.frequency.exponentialRampToValueAtTime(700, at + 0.22);
    const gain = envelope(at, 0.004, 0.01, 0.34, level);
    const pan = context.createStereoPanner();
    pan.pan.value = side;
    body.connect(gain).connect(pan).connect(music);
    tone("triangle", note, at, 0.4, body);
    tone("square", note + 12, at, 0.4, body, 6);
  }
  function bell(note: number, at: number, level: number) {
    for (const [step, share, length] of [[0, 1, 1.6], [12, 0.45, 1.1], [19, 0.22, 0.7], [28, 0.1, 0.4]]) {
      const gain = envelope(at, 0.003, 0.01, length, level * share);
      gain.connect(music);
      tone("sine", note + step, at, length + 0.1, gain);
    }
  }
  function bass(note: number, at: number, level: number) {
    const body = filter("lowpass", 420, 3);
    const gain = envelope(at, 0.008, 0.1, 0.14, level);
    body.connect(gain).connect(music);
    tone("sawtooth", note, at, 0.3, body);
    tone("sine", note, at, 0.3, gain);
  }
  function kick(at: number, level: number) {
    const gain = envelope(at, 0.002, 0.03, 0.26, level);
    gain.connect(master);
    const oscillator = tone("sine", 60, at, 0.4, gain);
    oscillator.frequency.setValueAtTime(150, at);
    oscillator.frequency.exponentialRampToValueAtTime(46, at + 0.11);
    music.gain.setValueAtTime(0.45, at);
    music.gain.linearRampToValueAtTime(1, at + 0.24);
  }
  function snap(at: number, level: number, pitch: number, length: number) {
    const body = filter("highpass", pitch);
    const gain = envelope(at, 0.001, 0.004, length, level);
    body.connect(gain);
    gain.connect(master);
    gain.connect(room);
    hiss(at, length + 0.05, body);
  }
  function impact(at: number, level: number) {
    const low = envelope(at, 0.003, 0.12, 1.7, level);
    low.connect(master);
    const boom = tone("sine", 38, at, 2, low);
    boom.frequency.setValueAtTime(120, at);
    boom.frequency.exponentialRampToValueAtTime(36, at + 0.35);
    const air = filter("lowpass", 7000);
    air.frequency.setValueAtTime(7000, at);
    air.frequency.exponentialRampToValueAtTime(300, at + 1.3);
    const wash = envelope(at, 0.002, 0.04, 1.5, level * 0.32);
    air.connect(wash);
    wash.connect(master);
    wash.connect(room);
    hiss(at, 1.8, air);
  }
  /** Air that rises until a cut, and stops there */
  function riser(from: number, to: number, level: number) {
    const body = filter("bandpass", 300, 1.6);
    body.frequency.setValueAtTime(300, from);
    body.frequency.exponentialRampToValueAtTime(7500, to);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, from);
    gain.gain.exponentialRampToValueAtTime(level, to - 0.02);
    gain.gain.linearRampToValueAtTime(0, to);
    body.connect(gain);
    gain.connect(master);
    gain.connect(room);
    hiss(from, to - from, body);
  }

  const at = (id: string) => shotOf(id).from;
  const [quiet, raise, cuts, breath, big, free, end] = ["open", "idea", "sketch", "bigger", "cathedral", "free", "end"].map(at);

  // A held note, then the first chord when the idea rises
  pad([38, 50, 57], quiet, raise - quiet, 0.34, 900);
  bell(81, quiet + 0.4, 0.09);
  bell(77, quiet + 1.4, 0.07);
  riser(quiet + 1, raise, 0.3);

  let bar = 0;
  for (let start = raise; start < end; start += 4 * BEAT, bar++) {
    const chord = CHORDS[bar % CHORDS.length];
    const still = (start >= breath && start < big) || (start >= free && start < end);
    if (still) {
      pad(chord.map((note) => note - 0), start, 4 * BEAT, 0.3, 1100);
      riser(start + 0.4, start + 4 * BEAT, 0.42);
      // Closer and closer
      for (let i = 0, when = 1; when < 2; i++, when += i < 4 ? 0.125 : 0.0625) snap(start + when, 0.03 + 0.1 * (when - 1), 1800, 0.07);
      continue;
    }
    const full = start >= big;
    pad(chord, start, 4 * BEAT, full ? 0.44 : 0.34, full ? 2600 : 1500);
    for (let i = 0; i < 16; i++) {
      const when = start + (i * BEAT) / 4;
      if (when >= end) break;
      if (start < cuts && i % 2) continue;
      pluck(chord[1 + ((i * 3) % (chord.length - 1))] + 12, when, full ? 0.07 : 0.085, i % 2 ? 0.45 : -0.45);
    }
    if (start >= cuts) for (let i = 0; i < 4; i++) {
      kick(start + i * BEAT, full ? 0.85 : 0.6);
      if (full) {
        snap(start + (i + 0.5) * BEAT, 0.1, 8000, 0.09);
        if (i % 2) snap(start + i * BEAT, 0.2, 1700, 0.17);
        for (const half of [0.5, 0.75]) bass(chord[0] - 12, start + (i + half) * BEAT, 0.3);
      }
    }
  }
  // The melody comes in when the shape can be made of anything
  const sung = at("materials");
  for (let i = 0; sung + (i * BEAT) / 2 < free; i++) {
    const note = MELODY[i % MELODY.length];
    if (note) bell(note, sung + (i * BEAT) / 2, 0.12);
  }

  for (const { from, hit } of SHOTS) {
    if (hit === 2) impact(from, 0.85);
    else if (hit === 1) snap(from, 0.16, 900, 0.3);
  }
  // Two words that break, two beats that break them
  impact(at("mosaic") + 0.5, 0.4);
  impact(at("mosaic") + 2.5, 0.4);

  // It ends in major
  pad(LAST, end, 4.2, 0.55, 2400);
  LAST.slice(2).forEach((note, i) => bell(note + 12, end + 0.5 + i * 0.25, 0.11));
  bell(86, end + 2.25, 0.12);

  const sound = await context.startRendering();
  return wav(sound);
}

/** As loud as can be without clipping, faded out on the last second */
function wav(sound: AudioBuffer): ArrayBuffer {
  const sides = [sound.getChannelData(0), sound.getChannelData(1)];
  let peak = 0;
  for (const side of sides) for (const value of side) peak = Math.max(peak, Math.abs(value));
  const { length } = sound;
  const file = new DataView(new ArrayBuffer(44 + length * 4));
  const word = (offset: number, text: string) => [...text].forEach((letter, i) => file.setUint8(offset + i, letter.charCodeAt(0)));
  word(0, "RIFF"); file.setUint32(4, 36 + length * 4, true); word(8, "WAVEfmt "); file.setUint32(16, 16, true);
  file.setUint16(20, 1, true); file.setUint16(22, 2, true); file.setUint32(24, SOUND_RATE, true); file.setUint32(28, SOUND_RATE * 4, true);
  file.setUint16(32, 4, true); file.setUint16(34, 16, true); word(36, "data"); file.setUint32(40, length * 4, true);
  const fade = SOUND_RATE * 1.4;
  for (let i = 0; i < length; i++) {
    const level = (0.89 / peak) * Math.min(1, (length - i) / fade);
    sides.forEach((side, s) => file.setInt16(44 + i * 4 + s * 2, Math.round(side[i] * level * 32767), true));
  }
  return file.buffer;
}
