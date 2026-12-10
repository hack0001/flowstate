// Turn a reference clip into frames Claude can read: contact sheets of frames in order,
// each labelled with its frame number at 30 fps, plus (for YouTube) a recording of the clip.
//
// - Uploaded videos: frames are read straight from the <video> element.
// - YouTube: the player is cross-origin, so its pixels can't be read directly. Instead the tab is
//   captured (Chrome asks once to share it), cropped to the player, recorded with MediaRecorder,
//   and frames are sampled from that capture while the clip plays.

export type Frame = { t: number; canvas: HTMLCanvasElement }
export const FRAME_W = 360          // width of each frame in a sheet
export const SHEET_COLS = 4
export const SHEET_ROWS = 6         // 24 frames per sheet
export const MAX_FRAMES = 168       // 7 sheets

/** Sample rate that keeps a clip within MAX_FRAMES: every 2nd frame for short clips. */
export function pickFps(durationS: number): number {
  for (const fps of [15, 10, 7.5, 6, 5, 3]) if (durationS * fps <= MAX_FRAMES) return fps
  return 2
}

function grab(src: CanvasImageSource, sw: number, sh: number, crop?: { x: number; y: number; w: number; h: number }): HTMLCanvasElement | null {
  const c = crop ?? { x: 0, y: 0, w: sw, h: sh }
  if (!(sw > 0 && sh > 0 && c.w > 0 && c.h > 0)) return null // video has no picture yet (not decoded / not loaded)
  const w = FRAME_W, h = Math.max(1, Math.round(FRAME_W * (c.h / c.w)))
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h
  cv.getContext('2d')!.drawImage(src, c.x, c.y, c.w, c.h, 0, 0, w, h)
  return cv
}

/** Wait until the video has a decoded picture (videoWidth > 0), or give up after `ms`. */
async function ready(v: HTMLVideoElement, ms = 10000) {
  if (v.videoWidth > 0 && v.readyState >= 2) return true
  if (v.preload === 'none') v.preload = 'auto'
  if (v.readyState === 0) v.load()
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (v.videoWidth > 0 && v.readyState >= 2) return true
    await new Promise(r => setTimeout(r, 100))
  }
  return v.videoWidth > 0
}

const NO_PICTURE = "The video hasn't loaded a picture yet, so no frames could be taken. Press play on the clip for a second, then try Make frames again. If it still fails, the file's video format can't be decoded by this browser: re-save it as an H.264 MP4 (e.g. Clipchamp → Export) and upload that."

const seek = (v: HTMLVideoElement, t: number) => new Promise<void>(res => {
  const done = () => { v.removeEventListener('seeked', done); res() }
  v.addEventListener('seeked', done)
  v.currentTime = t
  setTimeout(done, 1500) // never hang on a seek that doesn't fire
})

/** Frames from an uploaded video between start and end (seconds). The video must be loaded with crossOrigin="anonymous". */
export async function framesFromVideo(video: HTMLVideoElement, start: number, end: number, onProgress?: (p: number) => void) {
  const fps = pickFps(end - start)
  const wasPaused = video.paused, back = video.currentTime
  video.pause()
  if (!(await ready(video))) throw new Error(NO_PICTURE)
  const frames: Frame[] = []
  const n = Math.max(1, Math.floor((end - start) * fps) + 1)
  for (let i = 0; i < n; i++) {
    const t = Math.min(end, start + i / fps)
    await seek(video, Math.min(end, t + 0.5 / 30)) // aim at the middle of the frame so the decoder doesn't land on the previous one
    const cv = grab(video, video.videoWidth, video.videoHeight)
    if (cv) frames.push({ t, canvas: cv })
    onProgress?.((i + 1) / n)
  }
  await seek(video, back)
  if (!wasPaused) video.play().catch(() => {})
  if (!frames.length) throw new Error(NO_PICTURE)
  return { frames, fps }
}

type Controls = { seek: (s: number) => void; play: () => void; pause: () => void; getTime: () => number }

/**
 * Record the clip from the screen: captures this tab, crops to `target` (the player), plays from start to end,
 * and returns a WebM recording plus frames sampled during playback. Chrome/Edge desktop only.
 */
export async function recordRegion(target: HTMLElement, start: number, end: number, ctl: Controls, onProgress?: (p: number) => void) {
  const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia: (o: unknown) => Promise<MediaStream> }
  if (!md?.getDisplayMedia) throw new Error('This browser can\'t record the screen. Use Chrome or Edge on a computer.')
  const stream = await md.getDisplayMedia({
    video: { frameRate: 30, displaySurface: 'browser' }, audio: { suppressLocalAudioPlayback: false }, // tab audio: keep "Also share tab audio" ticked
    preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude',
  })
  const track = stream.getVideoTracks()[0]
  // Region Capture (Chrome 104+) crops the stream to the player itself.
  let cropped = false
  try {
    const CT = (window as unknown as { CropTarget?: { fromElement: (e: Element) => Promise<unknown> } }).CropTarget
    if (CT && 'cropTo' in track) { await (track as unknown as { cropTo: (t: unknown) => Promise<void> }).cropTo(await CT.fromElement(target)); cropped = true }
  } catch { /* fall back to cropping each frame by the element's position */ }

  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.srcObject = stream
  await v.play()
  await new Promise(r => setTimeout(r, 250)) // let the first captured frames arrive
  if (!(await ready(v, 5000))) { stream.getTracks().forEach(tr => tr.stop()); throw new Error('The screen recording started but no picture arrived. Try again and pick "This tab" in the share dialog.') }

  const cropFor = (): { x: number; y: number; w: number; h: number } | undefined => {
    if (cropped) return undefined
    const r = target.getBoundingClientRect()
    const sx = v.videoWidth / window.innerWidth, sy = v.videoHeight / window.innerHeight
    return { x: r.left * sx, y: r.top * sy, w: r.width * sx, h: r.height * sy }
  }

  const hasAudio = stream.getAudioTracks().length > 0
  const mime = (hasAudio ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'] : []).concat(['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']).find(m => MediaRecorder.isTypeSupported(m)) ?? ''
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 2_500_000 })
  const chunks: Blob[] = []
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }

  const fps = pickFps(end - start)
  const frames: Frame[] = []
  ctl.pause(); ctl.seek(start)
  await new Promise(r => setTimeout(r, 700)) // give the player time to land on the in point
  rec.start(250)
  ctl.play()

  await new Promise<void>(resolve => {
    let next = start
    const tick = () => {
      const t = ctl.getTime()
      if (t >= next - 0.02 && t <= end + 0.05) {
        const cv = grab(v, v.videoWidth, v.videoHeight, cropFor())
        if (cv) { frames.push({ t, canvas: cv }); next = t + 1 / fps }
      }
      onProgress?.(Math.min(1, Math.max(0, (t - start) / (end - start))))
      if (t >= end || frames.length >= MAX_FRAMES) { resolve(); return }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    setTimeout(resolve, (end - start) * 1000 + 8000) // safety stop
  })
  ctl.pause()
  await new Promise<void>(res => { rec.onstop = () => res(); rec.stop() })
  stream.getTracks().forEach(tr => tr.stop())
  return { frames, fps, hasAudio, recording: new Blob(chunks, { type: 'video/webm' }) }
}

/** Lay frames out in labelled contact sheets (4 × 6). Returns JPEG blobs in order. */
export async function makeSheets(allFrames: Frame[], start: number, title: string): Promise<Blob[]> {
  const frames = allFrames.filter(f => f.canvas.width > 0 && f.canvas.height > 0)
  if (!frames.length) throw new Error(NO_PICTURE)
  const per = SHEET_COLS * SHEET_ROWS
  const out: Blob[] = []
  const fh = frames[0]?.canvas.height ?? Math.round(FRAME_W * 9 / 16)
  const pad = 6, labelH = 22, headH = 34
  for (let s = 0; s * per < frames.length; s++) {
    const chunk = frames.slice(s * per, (s + 1) * per)
    const rows = Math.ceil(chunk.length / SHEET_COLS)
    const W = SHEET_COLS * (FRAME_W + pad) + pad
    const H = headH + rows * (fh + labelH + pad) + pad
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H
    const g = cv.getContext('2d')!
    g.fillStyle = '#101114'; g.fillRect(0, 0, W, H)
    g.fillStyle = '#F0ECE2'; g.font = '600 16px Inter, system-ui, sans-serif'
    g.fillText(`${title} — sheet ${s + 1}/${Math.ceil(frames.length / per)} · frame numbers at 30 fps from the clip's in point`, pad + 2, 22)
    chunk.forEach((f, i) => {
      const x = pad + (i % SHEET_COLS) * (FRAME_W + pad)
      const y = headH + Math.floor(i / SHEET_COLS) * (fh + labelH + pad)
      g.drawImage(f.canvas, x, y + labelH)
      g.fillStyle = '#2FB8AC'; g.font = '600 13px ui-monospace, Menlo, Consolas, monospace'
      g.fillText(`f${Math.max(0, Math.round((f.t - start) * 30))}  ·  ${Math.max(0, f.t - start).toFixed(2)}s`, x + 2, y + 15)
    })
    out.push(await new Promise<Blob>((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('Could not encode sheet')), 'image/jpeg', 0.82)))
  }
  return out
}
