# 09 Sound and VO sync

All animation is timed to the **voiceover timestamps** (word-level, e.g. from Whisper). These offsets were measured from the references.

| Event | Visual relative to audio | Src |
|---|---|---|
| Scene change / composition hand-off | Lands **in a VO breath** (< −60 dB) and leads the next phrase by **3–6 f (100–200 ms)** | v56 (8/8 cuts) |
| Element arrival / settle on an SFX hit | **The settle frame** sits on the hit: 0 to +1 f (0–20 ms). Not the start frame | v57 |
| Count-up end | On the audio hit, 0 f | v57 |
| LEDGER word reveal | Starts on the spoken word, ±1 f | v59 |
| Physical hit (stamp, bar landing) | 4–5 f after the stressed syllable | v59 |
| DOCUMENT accent draws (pen circle, underline) | 0 to +1 f after the onset | v58 |
| LEDGER page tear | Leads the next sentence by ~6 f | v59 |

## SFX map (added in Premiere or by `<Audio>` in Remotion)

| Visual | SFX | Placement |
|---|---|---|
| Stagger items (grid, icons) | Soft tick, −24 dB | One per item at the item's start frame (4 f grid → 7.5/s) |
| Card lands in slot (accelerating build) | Short pop, pitch +1 semitone per item | Settle frame |
| `OPEN-ZOOM`, T4, T7, `TRAVEL` pull | Low whoosh / air swell | Peak at the move's mid-point |
| Cursor press | Click | Press frame |
| T11 scan flip | Tick per item | Flip frame (~13–17 f apart) |
| TX-TYPE / TX-RECEIPT | Typewriter ticks | Granular bed at 50 chars/s; single ticks at 18–23 chars/s |
| Stamp / glitch slam | Thud + digital crunch | Impact frame (f 4–5 of STAMP) |
| Torn wipe | Paper rip, 280 ms | Peak mid-wipe |
| Highlighter / marker | Marker squeak | Over the 9–10 f draw |
| Split-flap / odometer | Flap click per step | ~2 f apart |
| Ledger rule (T13) | Soft metallic shimmer | Line start |
| Live counter | Low tick bed, −30 dB | Continuous |

Levels: the music bed sits −18 dB under VO. In DOCUMENT segments the bed drops to −24 dB (quiet, narration-led).

## Music for Shorts (YouTube)

| Rule | Value |
|---|---|
| Where the music goes on | In the YouTube app (Shorts sound library, "Use this sound" / "Add sound"), or a royalty-free track from the YouTube Audio Library. Render the MP4 **silent**. |
| Never | Bake a label's song into the file. A Short over 60 s with any Content ID claim is blocked worldwide. |
| Length | Most library songs cover up to 90 s in a 3-minute Short; some only 60 or 30 s (the app shows the coverage). Keep Shorts at ≤ 60 s when the chosen song is short. |
| Sync | Frames per beat = 1800 / BPM at 30 fps. Land settles and count-up ends on beats; the end card on a downbeat. |

## Reading a reference clip's audio (Claude)

Each recorded reference clip can carry an **audio sheet** (Flowstate → Reference Bank → Record for Claude / Make frames): the waveform on a grid every 15 frames, gold lines at detected hits labelled `f<number>` (30 fps from the clip's in point), and an estimated BPM. Match visual hits to those frames, using the same offsets as the table above (settle on the hit, 0 to +1 f). The tempo estimate can be off by double/half — check it against the hit spacing.

