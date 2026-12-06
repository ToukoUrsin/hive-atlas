# Hive Atlas

**Draw a country from memory. Then see how all of Reddit drew it.**

Hive Atlas is a daily game for Reddit, built on Devvit Web. Every day there is one shape: a country, island, US state or lake (49 in rotation). You get its name and the proportions of its frame, and 30 seconds to draw its outline with your finger. Then the real outline is drawn over yours, you get a match score, and you see *the hive*: every player's drawing of that shape stacked into one heat map. A dashed line marks where at least half of the players drew: the crowd's own map of the shape.

- Reddit game (test subreddit r/hive_atlas_dev, devvit-dev-bot installed): https://www.reddit.com/r/hive_atlas_dev/comments/1yebljd/hive_atlas_6_draw_canada_from_memory/
- App listing: https://developers.reddit.com/apps/hive-atlas
- Web preview (same game logic, no Reddit login, its own small hive): https://hk-redditgameofday2026.fly.dev
- Video (under 1 minute): (link added at submission). The drawing played in the video is scripted: a crude Italy written as points from memory, not traced from the real outline (`tools/film-drawing.json`), drawn through the browser on the real Reddit post. Its score, 55, is in `numbers.json` (`film_drawing`).

## How to play

1. Open today's post and tap **Start drawing**.
2. Draw the outline inside the frame. Lift your finger and keep going whenever you want. The prompt says whether islands count for that shape or only the mainland does. The clock (30 s) starts when you first touch and keeps running through Undo, Clear and a reload. When it runs out, whatever is on the pad is scored (an open line is closed with a straight edge).
3. Tap **Done**. Your drawing and the real outline appear on top of each other with your match %, split into its area and outline parts.
4. Scroll to **The hive** to see everyone's drawings combined and today's top five. Once there are other players you also see your rank, the score spread and their drawings (**Others' drawings**).
5. Optional: **Share in comments** posts a 10-wide emoji picture of your drawing against the real shape (🟩 matched, 🟧 drawn off the map, 🟥 missed) and your score as a comment (only when you tap it). **Show streak as flair** puts your daily streak in your user flair (only when you turn it on).
6. Come back tomorrow for a new shape. Each new daily post gets a pinned comment from the app with yesterday's hive and top three. **Past puzzles** lets you play earlier days; those plays go into that day's hive (they do not count for streaks).

Difficulty follows the week: Monday and Tuesday easy, Wednesday to Friday medium, weekend hard.

## The score, and the number to beat

Your drawing and the real shape are both fitted to their bounding box (so size and position on the screen do not matter), rasterised on a 64 x 64 grid, and compared two ways:

- **area**: overlap of the filled shapes (intersection over union);
- **outline**: how much of your edge lies within 2 grid cells (about 3% of the frame) of the real edge, and how much of the real edge lies near yours (F1 of the two).

The match score is the mean of the two, 0-100%. Area alone forgives a blob; the outline half rewards getting the coastline, peninsulas and bays in the right place.

Every puzzle shows a **par**: what a lazy drawing scores. Two naive baselines are measured on every shape: a plain oval that fills the frame, and the full frame (a box). Par is the stronger of the two. Across the 49 shapes par ranges from 17% to 73% (median 42%). For example Italy: oval 31%, so par 31%; Canada: the oval gets 59% on area but only 22% on outline, so par 41%; Germany, which is nearly round, has par 73%. Beating par means your drawing carries real information about the shape.

A tracing of the true outline scores 95-100% (below 100 only where a shape has holes or touching parts, such as Lesotho inside South Africa or the islands in Lake Victoria, which an outline drawing fills in).

The hive score is a majority vote: the cells that at least half of the players drew, scored against the real shape the same way.

Reproduce every number (writes `numbers.json` and runs the game's self-checks):

```
npm ci
npm run measure      # vite build -c vite.node.config.ts && node web/measure.mjs > numbers.json
```

`numbers.json` in this repo was measured on commit `68a9749` (2026-12-06); all 68 checks pass.

| Shape | Tier | Oval | Box | Par | Perfect trace |
|---|---|---|---|---|---|
| Italy | Easy | 31% | 25% | 31% (oval) | 100% |
| Florida | Easy | 25% | 33% | 33% (box) | 100% |
| India | Easy | 35% | 28% | 35% (oval) | 100% |
| California | Easy | 28% | 40% | 40% (box) | 100% |
| Madagascar | Easy | 36% | 41% | 41% (box) | 100% |
| Brazil | Easy | 44% | 34% | 44% (oval) | 100% |
| Texas | Easy | 48% | 38% | 48% (oval) | 100% |
| Iceland | Easy | 53% | 43% | 53% (oval) | 100% |
| Australia | Easy | 54% | 47% | 54% (oval) | 100% |
| Sri Lanka | Easy | 62% | 51% | 62% (oval) | 100% |
| Nevada | Easy | 49% | 70% | 70% (box) | 100% |
| Egypt | Easy | 59% | 72% | 72% (box) | 100% |
| Japan | Medium | 15% | 17% | 17% (box) | 100% |
| New Zealand | Medium | 19% | 20% | 20% (box) | 100% |
| Cuba | Medium | 23% | 26% | 26% (box) | 100% |
| Chile | Medium | 27% | 26% | 27% (oval) | 100% |
| Somalia | Medium | 19% | 27% | 27% (box) | 100% |
| Mexico | Medium | 30% | 25% | 30% (oval) | 100% |
| Vietnam | Medium | 30% | 28% | 30% (oval) | 100% |
| Sweden | Medium | 32% | 36% | 36% (box) | 100% |
| Great Britain | Medium | 37% | 36% | 37% (oval) | 100% |
| Thailand | Medium | 37% | 29% | 37% (oval) | 100% |
| China | Medium | 40% | 34% | 40% (oval) | 100% |
| Argentina | Medium | 42% | 36% | 42% (oval) | 100% |
| Spain | Medium | 45% | 43% | 45% (oval) | 100% |
| Louisiana | Medium | 45% | 46% | 46% (box) | 100% |
| South Africa | Medium | 46% | 40% | 46% (oval) | 96% |
| Finland | Medium | 48% | 41% | 48% (oval) | 100% |
| Ireland | Medium | 48% | 44% | 48% (oval) | 100% |
| Lake Victoria | Medium | 49% | 38% | 49% (oval) | 95% |
| Portugal | Medium | 50% | 45% | 50% (oval) | 99% |
| France | Medium | 55% | 41% | 55% (oval) | 100% |
| Idaho | Medium | 38% | 61% | 61% (box) | 100% |
| Oklahoma | Medium | 43% | 62% | 62% (box) | 100% |
| Turkey | Medium | 70% | 52% | 70% (oval) | 100% |
| Philippines | Hard | 18% | 20% | 20% (box) | 99% |
| Indonesia | Hard | 20% | 21% | 21% (box) | 100% |
| Norway | Hard | 13% | 23% | 23% (box) | 100% |
| Greece | Hard | 30% | 27% | 30% (oval) | 100% |
| Croatia | Hard | 31% | 23% | 31% (oval) | 100% |
| Maryland | Hard | 28% | 36% | 36% (box) | 100% |
| Peru | Hard | 40% | 36% | 40% (oval) | 100% |
| Canada | Hard | 41% | 36% | 41% (oval) | 100% |
| Lake Superior | Hard | 42% | 37% | 42% (oval) | 95% |
| Massachusetts | Hard | 45% | 38% | 45% (oval) | 100% |
| Mongolia | Hard | 49% | 37% | 49% (oval) | 100% |
| Ukraine | Hard | 57% | 42% | 57% (oval) | 100% |
| Poland | Hard | 61% | 54% | 61% (oval) | 100% |
| Germany | Hard | 73% | 52% | 73% (oval) | 100% |

## Architecture

- `src/client/splash.tsx`: the inline post in the feed: today's prompt, par, player count, your streak, and yesterday's hive once yesterday had players.
- `src/client/game.tsx`: the expanded game: drawing pad, reveal, hive, histogram, leaderboard, gallery, archive.
- `src/shared/geo.ts`: scoring shared by client and server: stroke cleanup, joining strokes into outlines, scanline fill, area and outline match, baselines, compact stroke encoding, emoji picture.
- `src/shared/days.ts`: day numbering (Day 1 = 2026-12-01 UTC) and the deterministic shape schedule.
- `src/server/core/game.ts`: game logic over a small key-value interface. The server re-scores every drawing; the client never sends a score.
- `src/server/core/store.ts`: Devvit Redis. Per day: a hash of plays (`hSetNX`, so a double submit keeps the first play), a score histogram, a leaderboard sorted set, and the hive as a Redis bitfield of 4,096 u16 counters updated with `BITFIELD INCRBY`.
- `src/server/routes/scheduler.ts`: a cron task posts the new puzzle at 00:00 UTC; `onAppInstall` posts today's puzzle; moderators also get a menu item.
- `tools/shapes/build_shapes.py`: builds `src/shared/shapes.json` from Natural Earth 1:50m: main landmass plus large parts, holes kept, equirectangular projection scaled by cos(latitude), simplified.
- `src/preview/`: the web preview server for the public URL (same game logic, in-memory store, anonymous visitor cookie).

## What is real and what is not

- Shapes are real outlines from Natural Earth 1:50m (public domain), simplified. Small islands are dropped (for example Corsica, Tasmania); the shape list shows what each puzzle contains.
- Every player, drawing, score, streak and hive count comes from real plays. Nothing is seeded.
- The web preview has its own in-memory hive that resets when the server sleeps; it is labelled as a preview and is not the Reddit game.

## Limits

- Fitting to the bounding box forgives size and position but also stretches: a drawing with the wrong proportions is stretched to the right ones before scoring.
- A 64 x 64 grid cannot see very small features (thin fjords, tiny islands).
- Until the app is approved for user actions, Reddit posts "Share in comments" from the app account for everyone except the app owner (Devvit playtest behaviour).
- Streak flair needs the app to have flair permission in the subreddit.

## Credits

Built by Touko Ursin with AI agents (Claude). Shape data: Natural Earth. Scaffolding: reddit/devvit-template-react (BSD-3-Clause, see TEMPLATE-LICENSE). Code: MIT.
