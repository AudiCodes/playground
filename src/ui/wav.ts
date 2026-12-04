// A MediaRecorder take (webm/opus or mp4) to 16 kHz mono 16-bit WAV, the one format every transcriber accepts.
export const WAV_RATE = 16_000;

export type Wav = {base64: string; seconds: number; peak: number};

export async function toWav(take: Blob): Promise<Wav> {
  // decodeAudioData resamples to the context's rate, so a 16 kHz offline context does the downsampling
  const audio = await new OfflineAudioContext(1, 1, WAV_RATE).decodeAudioData(await take.arrayBuffer());
  const n = audio.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += ch[i] / audio.numberOfChannels;
  }
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, WAV_RATE, true); out.setUint32(28, WAV_RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, mono[i])) * 0x7fff, true);
  return {base64: await base64(new Blob([out.buffer], {type: 'audio/wav'})), seconds: n / WAV_RATE, peak: loudest(mono)};
}

// The loudest 50 ms window's RMS: near zero means the take is silence, which transcribers answer with made-up text.
function loudest(x: Float32Array) {
  const w = WAV_RATE / 20;
  let best = 0;
  for (let s = 0; s < x.length; s += w) {
    let sum = 0;
    const e = Math.min(x.length, s + w);
    for (let i = s; i < e; i++) sum += x[i] * x[i];
    best = Math.max(best, Math.sqrt(sum / Math.max(1, e - s)));
  }
  return best;
}

const base64 = (b: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).slice(String(r.result).indexOf(',') + 1));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});
