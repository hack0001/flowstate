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
