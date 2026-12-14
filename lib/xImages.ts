import { createSupabaseServiceClient } from '@/lib/supabaseServer'
import { claudeText, loadAccount } from '@/lib/xGrowth'

// Server-only: AI image generation (OpenAI) for tweet images. Needs OPENAI_API_KEY in Vercel.
// OPENAI_IMAGE_MODEL overrides the model (default gpt-image-2.5-flare, OpenAI's fast everyday image model).
export const imagesConfigured = () => !!process.env.OPENAI_API_KEY?.trim()
export type ImageStyle = 'photo' | 'meme' | 'chart' | 'notes'
export const IMAGE_STYLES: ImageStyle[] = ['photo', 'meme', 'chart', 'notes']

const STYLE_GUIDE: Record<ImageStyle, string> = {
  photo: 'A candid, authentic photo that looks like a real person took it on a phone: natural light, slightly imperfect framing, real-world clutter, normal colours. NOT glossy stock, NOT a polished digital painting, no HDR look, no text overlays. Prefer hands, desks, screens seen from behind, objects and settings over faces; if people appear they are generic and unidentifiable.',
  meme: 'A meme-style image with bold white caption text with a black outline (classic meme look) placed top and/or bottom. Write the exact caption words (max 14 words total, punchy and funny) and describe an original, generic scene or reaction that makes the joke land. No copyrighted characters, no famous meme templates featuring real people.',
  chart: 'A clean, simple, flat chart or diagram that makes the tweet\'s point at a glance: minimal, high contrast, a few clearly spelled labels (state the exact label text). It is ILLUSTRATIVE: do not present made-up numbers as real data; only use figures that appear in the tweet itself.',
  notes: 'A casual phone screenshot of a generic notes app or chat conversation showing the exact text from the tweet (state the exact text to render). Slightly imperfect, looks native to a social feed. Generic UI only: no real app logos or names, no real people\'s names.',
}

export async function buildImagePrompt(accountKey: string, tweet: string, style: ImageStyle, direction?: string | null) {
  const acct = await loadAccount(accountKey)
  const out = await claudeText(
    `You write prompts for an AI image generator. Output ONLY the finished prompt (under 120 words), no preamble.
Hard rules: never depict real people, public figures or celebrities; no real brand names or logos; no fake screenshots, quotes or news attributed to real people or outlets; no violence, nothing sexual or offensive. Make it look authentic and native to X, not like obvious AI art. If text appears in the image, spell it exactly as given.`,
    `Account: ${acct.name}. Niche: ${acct.pillars}.
Tweet the image will go with:
"${tweet}"

Style required: ${STYLE_GUIDE[style]}
${direction?.trim() ? 'The owner wants the image to show: ' + direction.trim() : 'Choose the scene that best supports or sharpens the tweet.'}
Landscape 3:2 composition.`, 500)
  const p = out.trim().replace(/^"|"$/g, '')
  if (p.length < 20) throw new Error('Could not write an image prompt. Try again.')
  return p
}

type ImgResp = { data?: { b64_json?: string; url?: string }[]; error?: { message?: string } }
export async function generateImage(prompt: string): Promise<{ bytes: Buffer; mime: string }> {
  if (!imagesConfigured()) throw new Error('Add OPENAI_API_KEY in Vercel (Settings, Environment Variables) and redeploy to turn on image generation.')
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2.5-flare'
  const attempts: Record<string, unknown>[] = [
    { size: '1536x1024', quality: 'medium', output_format: 'jpeg' },
    { size: '1536x1024', quality: 'medium' },
    {},
  ]
  let lastErr = ''
  for (const extra of attempts) {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY!.trim() },
      body: JSON.stringify({ model, prompt, ...extra }),
    })
    const j = await res.json().catch(() => ({})) as ImgResp
    if (res.ok) {
      const item = j.data?.[0]
      let bytes: Buffer | null = null
      if (item?.b64_json) bytes = Buffer.from(item.b64_json, 'base64')
      else if (item?.url) bytes = Buffer.from(await (await fetch(item.url)).arrayBuffer())
      if (!bytes) throw new Error('The image service returned no image')
      const mime = bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : 'image/png'
      return { bytes, mime }
    }
    lastErr = `OpenAI ${res.status}: ${j.error?.message ?? 'failed'}`
    if (res.status !== 400) break          // only retry with simpler options on "bad parameter" errors
  }
  throw new Error(lastErr)
}

/** Writes an image prompt for a draft, generates the image, stores it and attaches it to the draft. */
export async function createDraftImage(draftId: string, style: ImageStyle, direction?: string | null) {
  const d = createSupabaseServiceClient()
  const { data: dr } = await d.from('x_drafts').select('account_key,text').eq('id', draftId).maybeSingle()
  if (!dr) throw new Error('Draft not found')
  const prompt = await buildImagePrompt(dr.account_key as string, dr.text as string, style, direction)
  const { bytes, mime } = await generateImage(prompt)
  if (bytes.length > 5 * 1024 * 1024) throw new Error('Generated image is over X\'s 5 MB limit. Try again.')
  const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${mime === 'image/jpeg' ? 'jpg' : 'png'}`
  const { error } = await d.storage.from('x-media').upload(path, bytes, { contentType: mime, upsert: false })
  if (error) throw new Error(/bucket not found/i.test(error.message) ? 'Run migration 078_x_images.sql in Supabase first.' : error.message)
  const url = d.storage.from('x-media').getPublicUrl(path).data.publicUrl
  await d.from('x_drafts').update({ image_url: url }).eq('id', draftId)
  return { url, prompt }
}
