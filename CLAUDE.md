# Flowstate

Personal workflow app for the SoundMoney YouTube channel and life admin. Next.js 14 (app router), React client pages with inline styles, Supabase (auth, Postgres, Storage), deployed on Vercel from `main`.

## Conventions

- Pages are `'use client'` files under `app/<route>/page.tsx`; data helpers live in `lib/` and return `{ data, error }`-style results with friendly messages when a table is missing.
- Database changes are numbered SQL files in `supabase/migrations/` (run by hand in the Supabase SQL editor, written to be safe to re-run). New tables use the owner-only policy: `using (public.is_app_owner()) with check (public.is_app_owner())`.
- Server-side Claude calls go through `app/api/content/consult/route.ts` (the API key never reaches the browser).
- Windows checkout with `core.autocrlf=true`.

## Motion graphics (animations)

Anything to do with animations, Remotion, Shorts templates, shot cards or the Reference Bank: **read `motion/style/SKILL.md` first** and follow it. Rules in `motion/style/`, reusable moves in `motion/style/MOVES.md`, 16:9 code in `motion/kit/`, vertical template in `motion/templates/kinetic-short/`, compositions registered in `motion/remotion/Root.tsx`.

- Preview: `npm run motion:studio` · Render: `npm run motion:render -- <CompId> out/<name>.mp4 --crf=18`
- Flowstate pages: Animation Plans `/motion/plans`, Motion Studio `/motion`, Reference Bank `/references`.
