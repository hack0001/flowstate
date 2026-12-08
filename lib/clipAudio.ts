// Audio for reference clips, in a form Claude can read: an "audio sheet" image — the waveform with a frame grid
// (30 fps, from the clip's in point), detected hits/beats marked by frame number, and an estimated tempo.

export type AudioAnalysis = { bpm: number | null; onsets: number[]; peakDb: number; silent: boolean }

/** Decode audio from a Blob (e.g. a WebM recording) or a URL (e.g. an uploaded video), optionally cut to [start, end] seconds. */
export async function decodeAudio(src: Blob | string, start = 0, end?: number): Promise<AudioBuffer | null> {
  try {
    const buf = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer()
    const ctx = new OfflineAudioContext(1, 1, 44100)
    const full = await ctx.decodeAudioData(buf)
    const s = Math.max(0, Math.floor(start * full.sampleRate))
    const e = Math.min(full.length, end ? Math.ceil(end * full.sampleRate) : full.length)
    if (e - s < full.sampleRate * 0.2) return null
    const out = new OfflineAudioContext(1, e - s, full.sampleRate).createBuffer(1, e - s, full.sampleRate)
    const mono = out.getChannelData(0)
    for (let ch = 0; ch < full.numberOfChannels; ch++) {
      const d = full.getChannelData(ch)
      for (let i = 0; i < e - s; i++) mono[i] += d[s + i] / full.numberOfChannels
    }
    return out
  } catch { return null }
}

/** Energy envelope (10 ms hops), onsets (as frame numbers at 30 fps) and tempo estimate. */
export function analyse(buf: AudioBuffer): AudioAnalysis & { env: Float32Array; hop: number } {
  const d = buf.getChannelData(0), sr = buf.sampleRate
  const hop = Math.round(sr / 100), n = Math.floor(d.length / hop)
  const env = new Float32Array(n)
  let peak = 0
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let j = 0; j < hop; j++) { const v = d[i * hop + j]; sum += v * v; const a = Math.abs(v); if (a > peak) peak = a }
    env[i] = Math.sqrt(sum / hop)
  }
  const peakDb = 20 * Math.log10(peak || 1e-9)
  if (peakDb < -50) return { env, hop, bpm: null, onsets: [], peakDb, silent: true }
  // Onset strength: rise in log energy.
  const lg = Array.from(env, v => Math.log10(v + 1e-6))
  const flux = lg.map((v, i) => Math.max(0, v - (lg[i - 1] ?? v)))
  const mean = flux.reduce((a, b) => a + b, 0) / n
  const sd = Math.sqrt(flux.reduce((a, b) => a + (b - mean) ** 2, 0) / n)
  const thr = mean + 1.5 * sd
  const onsets: number[] = []
  let last = -999
  for (let i = 1; i < n - 1; i++) {
    if (flux[i] > thr && flux[i] >= flux[i - 1] && flux[i] >= flux[i + 1] && i - last >= 12) { onsets.push(Math.round((i / 100) * 30)); last = i }
  }
  // Tempo: autocorrelation of the onset strength over 60–180 BPM (needs ~3 s of audio).
  let bpm: number | null = null
  if (n > 300) {
    let best = 0, bestLag = 0
    for (let lag = Math.round(6000 / 180); lag <= Math.round(6000 / 60); lag++) {
      let s = 0
      for (let i = lag; i < n; i++) s += flux[i] * flux[i - lag]
      if (s > best) { best = s; bestLag = lag }
    }
    if (bestLag) bpm = Math.round(6000 / bestLag)
  }
  return { env, hop, bpm, onsets, peakDb, silent: false }
}

/** Draw the audio sheet: waveform, frame grid every 15 f, hits marked with frame numbers. Returns a JPEG. */
export async function audioSheet(buf: AudioBuffer, a: ReturnType<typeof analyse>, title: string): Promise<Blob> {
  const W = 1600, H = 440, top = 54, wh = 300, mid = top + wh / 2
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H
  const g = cv.getContext('2d')!
  g.fillStyle = '#101114'; g.fillRect(0, 0, W, H)
  const dur = buf.duration, frames = dur * 30
  g.fillStyle = '#F0ECE2'; g.font = '600 16px Inter, system-ui, sans-serif'
  g.fillText(`AUDIO — ${title} — ${dur.toFixed(2)} s · ${a.silent ? 'no sound recorded' : `${a.onsets.length} hits${a.bpm ? ` · est. ${a.bpm} BPM` : ''} · peak ${a.peakDb.toFixed(0)} dB`} · frame numbers at 30 fps from the in point`, 10, 24)
  // grid
  g.font = '12px ui-monospace, Menlo, Consolas, monospace'
  for (let f = 0; f <= frames; f += 15) {
    const x = (f / frames) * W
    g.strokeStyle = f % 30 === 0 ? 'rgba(240,236,226,0.25)' : 'rgba(240,236,226,0.10)'
    g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + wh); g.stroke()
    if (f % 30 === 0) { g.fillStyle = 'rgba(240,236,226,0.6)'; g.fillText(`f${f}`, x + 3, top + wh + 16) }
  }
  // waveform (min/max per pixel column)
  const d = buf.getChannelData(0), per = Math.max(1, Math.floor(d.length / W))
  g.fillStyle = '#2FB8AC'
  for (let x = 0; x < W; x++) {
    let lo = 0, hi = 0
    for (let j = 0; j < per; j++) { const v = d[x * per + j] ?? 0; if (v < lo) lo = v; if (v > hi) hi = v }
    g.fillRect(x, mid - hi * (wh / 2), 1, Math.max(1, (hi - lo) * (wh / 2)))
  }
  // hits
  g.font = '600 12px ui-monospace, Menlo, Consolas, monospace'
  a.onsets.forEach((f, i) => {
    const x = (f / frames) * W
    g.strokeStyle = '#B8935A'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, top); g.lineTo(x, top + wh); g.stroke(); g.lineWidth = 1
    g.fillStyle = '#B8935A'; g.fillText(`f${f}`, x + 3, top + 14 + (i % 3) * 14)
  })
  g.fillStyle = 'rgba(240,236,226,0.5)'; g.font = '13px Inter, system-ui, sans-serif'
  g.fillText('teal = waveform · gold lines = detected hits/beats (land settles on these) · grid every 15 frames', 10, H - 14)
  return new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('Could not encode audio sheet')), 'image/jpeg', 0.85))
}
