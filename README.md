# Aura Calculator

A multiplayer party game built with Next.js, React, TypeScript and Supabase.

## Requirements
- Node.js 20.9+ (Node.js 22 LTS recommended)
- A Supabase project with the Aura Calculator schema already applied

## Run locally
1. Install dependencies: `npm install`
2. Create `.env.local` in the project root with:

   ```env
   NEXT_PUBLIC_SUPABASE_URL=YOUR_SUPABASE_PROJECT_URL
   NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
   ```

3. Start the app: `npm run dev`
4. Open `http://localhost:3000`.

## Production build
- `npm run build`
- `npm run start`

## Deploy
Import this repository into Vercel and add the two environment variables above to Production, Preview and Development as appropriate. Redeploy after adding or changing variables.

## Supabase
The file `supabase-schema.sql` is the schema reference used by this app. It has already been applied to the project's Supabase database; do not rerun it on the existing project unless intentionally rebuilding the database.

Never commit `.env.local`, API secrets, service-role keys, or database passwords. The `.gitignore` excludes `.env*` while allowing `.env.example`.


## Extra Easter eggs

Two optional audio files can be added under `public/audio/`:
- `do-not-press-warning.mp3` — plays after the two warning confirmations.
- `american-bhopali.mp3` — plays after submitting an answer in “Are You Bhopali?”.

See `public/audio/README.txt`. The features work without the audio files; playback is enabled once you add them.
