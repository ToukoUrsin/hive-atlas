# Hive Atlas

**Draw a country from memory. Then see how all of Reddit drew it.**

Hive Atlas is a daily game for Reddit, built on Devvit Web. Every day there is one shape: a country, island, US state or lake (109 in rotation). You get its name and the proportions of its frame, and 30 seconds to draw its outline with your finger. Then the real outline is drawn over yours, you get a match score, and you see *the hive*: every drawing that beat par, stacked into one heat map (a drawing that does not beat par, a plain oval or box, by 6 or more, or that has fewer than 5 corners, is still scored but stays out, so a scribble or a triangle cannot smear the map). A dashed line marks where at least half of them drew: the crowd's own map of the shape. Then you vote for tomorrow's place among three; at midnight the app posts the winner.

- Play it on Reddit (public subreddit r/HiveAtlas, new post every midnight UTC): https://www.reddit.com/r/HiveAtlas/ (today's post: https://www.reddit.com/r/HiveAtlas/comments/1yfim5w/hive_atlas_8_draw_california_from_memory/). Test subreddit used during the build: r/hive_atlas_dev.
- App listing: https://developers.reddit.com/apps/hive-atlas
- Web preview (same game logic, no Reddit login, its own small hive and its own vote, so its daily place can differ from Reddit's): https://hk-redditgameofday2026.fly.dev
- Video (under 1 minute): https://youtu.be/-s8o3gkndiQ. The drawing played in the video is scripted: a crude outline written as points from memory, not traced from the real outline (Italy: `tools/film-drawing.json`), drawn by an automated browser on the real public post at r/HiveAtlas and shown at 1.5x speed. That take scored 56, the same as `npm run measure` gives offline (`numbers.json`, `film_drawing`). The pinned recap of yesterday and the shared comment in the video were captured on the test subreddit r/hive_atlas_dev, where the game ran first.

## How to play

1. Open today's post and tap **Start drawing**.
2. Draw the outline inside the frame. Lift your finger and keep going whenever you want. The prompt says whether islands count for that shape or only the mainland does. The clock (30 s) starts when you first touch and keeps running through Undo, Clear and a reload; the server keeps the start time too, so clearing the browser's storage does not reset it, the time stored with a play is the server's, a drawing sent more than 8 s after the 30 s are up is refused, and a drawing that arrives with no start on record (the start call was lost or skipped) only starts the clock and has to be sent again. When it runs out, whatever is on the pad is scored (an open line is closed with a straight edge); if the pad is empty then, nothing is scored and the clock waits for your next touch. You see the real outline only after your one scored drawing.
3. Tap **Done**. Your drawing and the real outline appear on top of each other with your match % (hover it for the area and outline parts). **Morph yours into ...** turns your line into the real shape and back.
4. Scroll to **The hive** to see everyone's drawings combined and today's top five. Once there are other players you also see your rank, the score spread and their drawings (**Others' drawings**).
5. Optional: **Share in comments** posts a 14-wide emoji picture of your drawing against the real shape (🟩 matched, 🟧 drawn off the map, 🟥 missed) and your score as a comment (only when you tap it). **Show streak as flair** puts your daily streak in your user flair (only when you turn it on).
6. **Pick tomorrow's place**: after your drawing, vote once among three places of tomorrow's difficulty. You see the count after you vote. At 00:00 UTC the place with the most votes becomes the new post (a tie goes to the place listed first; with no votes it is the first one, the fixed schedule's place). A place is not on the ballot again within three weeks.
7. Come back tomorrow for a new shape. Each new daily post gets a pinned comment from the app with yesterday's hive and top three, and how today's place was picked. **Past puzzles** lets you play earlier days; those plays go into that day's hive (they do not count for streaks).

Difficulty follows the week: Monday and Tuesday easy, Wednesday to Friday medium, weekend hard. The tiers are hand-picked by how familiar the shape is, not by par: a round, well-known shape can have a high par.

## The score, and the number to beat

Your drawing and the real shape are both fitted to the frame (so size and position on the screen do not matter), the region your lines enclose is filled, both are rasterised on a 64 x 64 grid, and compared two ways:

- **area**: overlap of the filled shapes (intersection over union);
- **outline**: how much of every line you drew lies within 2 grid cells (about 3% of the frame) of the real edge, and how much of the real edge lies near your drawing's edge (F0.5 of the two: lines in the wrong place weigh more, so filling the frame with scribbles does not buy outline points).

The match score is the mean of the two, 0-100%. Area alone forgives a blob; the outline half rewards getting the coastline, peninsulas and bays in the right place.

Every puzzle shows a **par**: what a lazy drawing scores. Two naive baselines are drawn on every shape through the same path as a player's drawing: a plain oval that fills the frame, and the full frame (a box). Par is the stronger of the two, so a plain oval drawn on the pad scores exactly par. Across the 109 shapes par ranges from 17% (Japan) to 75% (Germany), median 47%. For example Italy: oval 32%, so par 32%; Canada: the oval gets 59% on area but only 23% on outline, so par 41%; Germany, which is nearly round, has par 75%. A scribble, a zigzag or a page of parallel lines does not beat par on 100 of the 109 shapes (see Limits for the rest). A score within 5 points of par shows as "on par" and stays out of the hive; beating par by more than that means your drawing carries real information about the shape, and only then does it join the hive. A drawing also needs at least 5 corners (its lines straightened to within 5% of the frame) to join: a triangle or a box stays out whatever it scores, while a perfect trace of every place in the game has more.

A tracing of the true outline scores 95-100% (holes such as Lesotho inside South Africa are filled in by an outline drawing, and the grid blurs a few cells of coast).

The hive score is a majority vote: the cells that at least half of the players drew, scored against the real shape the same way.

Reproduce every number (writes `numbers.json` and runs the game's self-checks):

```
npm ci
npm run measure      # vite build -c vite.node.config.ts && node web/measure.mjs > numbers.json
```

`numbers.json` in this repo was measured on commit `2e7b92c` (2026-12-07); all 156 checks in it pass.

| Shape | Tier | Oval | Box | Par | Perfect trace |
|---|---|---|---|---|---|
| Florida | Easy | 26% | 32% | 32% (box) | 99% |
| Italy | Easy | 32% | 26% | 32% (oval) | 100% |
| India | Easy | 35% | 28% | 35% (oval) | 99% |
| California | Easy | 29% | 39% | 39% (box) | 99% |
| Lake Michigan * | Easy | 40% | 37% | 40% (oval) | 98% |
| Madagascar | Easy | 36% | 40% | 40% (box) | 100% |
| Jamaica * | Easy | 41% | 40% | 41% (oval) | 100% |
| Saudi Arabia * | Easy | 41% | 37% | 41% (oval) | 100% |
| Taiwan * | Easy | 42% | 38% | 42% (oval) | 100% |
| Greenland * | Easy | 43% | 35% | 43% (oval) | 95% |
| Brazil | Easy | 45% | 33% | 45% (oval) | 100% |
| Michigan * | Easy | 40% | 45% | 45% (box) | 100% |
| Texas | Easy | 46% | 38% | 46% (oval) | 99% |
| New York * | Easy | 42% | 48% | 48% (box) | 100% |
| Cyprus * | Easy | 49% | 42% | 49% (oval) | 100% |
| Australia | Easy | 54% | 47% | 54% (oval) | 99% |
| Iceland | Easy | 56% | 43% | 56% (oval) | 97% |
| South Korea * | Easy | 60% | 45% | 60% (oval) | 99% |
| Sri Lanka | Easy | 63% | 50% | 63% (oval) | 100% |
| Nevada | Easy | 50% | 68% | 68% (box) | 100% |
| Egypt | Easy | 61% | 72% | 72% (box) | 98% |
| Japan | Medium | 16% | 17% | 17% (box) | 98% |
| New Zealand | Medium | 19% | 20% | 20% (box) | 100% |
| Cuba | Medium | 23% | 26% | 26% (box) | 99% |
| Somalia | Medium | 19% | 26% | 26% (box) | 100% |
| Chile | Medium | 29% | 27% | 29% (oval) | 97% |
| Mexico | Medium | 32% | 25% | 32% (oval) | 100% |
| Vietnam | Medium | 32% | 28% | 32% (oval) | 99% |
| Malaysia * | Medium | 33% | 26% | 33% (oval) | 99% |
| Myanmar * | Medium | 34% | 26% | 34% (oval) | 100% |
| Great Salt Lake * | Medium | 35% | 33% | 35% (oval) | 98% |
| Pakistan * | Medium | 35% | 32% | 35% (oval) | 100% |
| Sweden | Medium | 32% | 36% | 36% (box) | 100% |
| Thailand | Medium | 36% | 29% | 36% (oval) | 100% |
| Nepal * | Medium | 30% | 37% | 37% (box) | 100% |
| China | Medium | 38% | 34% | 38% (oval) | 100% |
| Colombia * | Medium | 40% | 33% | 40% (oval) | 100% |
| Great Britain | Medium | 40% | 36% | 40% (oval) | 97% |
| Argentina | Medium | 42% | 36% | 42% (oval) | 100% |
| Virginia * | Medium | 39% | 42% | 42% (box) | 96% |
| Afghanistan * | Medium | 43% | 40% | 43% (oval) | 100% |
| Denmark * | Medium | 44% | 38% | 44% (oval) | 98% |
| Maine * | Medium | 46% | 42% | 46% (oval) | 100% |
| South Africa | Medium | 46% | 40% | 46% (oval) | 98% |
| Venezuela * | Medium | 46% | 35% | 46% (oval) | 99% |
| Belgium * | Medium | 47% | 38% | 47% (oval) | 100% |
| Louisiana | Medium | 47% | 46% | 47% (oval) | 99% |
| Spain | Medium | 47% | 42% | 47% (oval) | 100% |
| Hungary * | Medium | 48% | 40% | 48% (oval) | 100% |
| Kenya * | Medium | 48% | 41% | 48% (oval) | 100% |
| Ireland | Medium | 49% | 45% | 49% (oval) | 97% |
| Minnesota * | Medium | 49% | 47% | 49% (oval) | 100% |
| North Carolina * | Medium | 48% | 49% | 49% (box) | 98% |
| Austria * | Medium | 50% | 40% | 50% (oval) | 100% |
| Finland | Medium | 50% | 41% | 50% (oval) | 100% |
| Portugal | Medium | 50% | 45% | 50% (oval) | 98% |
| Lake Victoria | Medium | 51% | 39% | 51% (oval) | 97% |
| Panama * | Medium | 51% | 44% | 51% (oval) | 98% |
| Bolivia * | Medium | 52% | 44% | 52% (oval) | 100% |
| Tanzania * | Medium | 52% | 50% | 52% (oval) | 100% |
| France | Medium | 54% | 41% | 54% (oval) | 99% |
| Ethiopia * | Medium | 55% | 38% | 55% (oval) | 100% |
| Nigeria * | Medium | 55% | 50% | 55% (oval) | 100% |
| Switzerland * | Medium | 55% | 41% | 55% (oval) | 100% |
| Bulgaria * | Medium | 56% | 52% | 56% (oval) | 100% |
| Ecuador * | Medium | 57% | 39% | 57% (oval) | 99% |
| Cambodia * | Medium | 59% | 50% | 59% (oval) | 100% |
| Czechia * | Medium | 59% | 43% | 59% (oval) | 100% |
| Romania * | Medium | 60% | 46% | 60% (oval) | 100% |
| Wisconsin * | Medium | 60% | 48% | 60% (oval) | 100% |
| Idaho | Medium | 40% | 61% | 61% (box) | 100% |
| Oklahoma | Medium | 45% | 62% | 62% (box) | 100% |
| Oregon * | Medium | 58% | 66% | 66% (box) | 100% |
| Washington * | Medium | 69% | 70% | 70% (box) | 95% |
| Turkey | Medium | 71% | 52% | 71% (oval) | 100% |
| Philippines | Hard | 19% | 21% | 21% (box) | 99% |
| Indonesia | Hard | 21% | 22% | 22% (box) | 100% |
| Norway | Hard | 15% | 23% | 23% (box) | 96% |
| Croatia | Hard | 31% | 23% | 31% (oval) | 100% |
| Greece | Hard | 32% | 28% | 32% (oval) | 98% |
| Lake Titicaca * | Hard | 34% | 28% | 34% (oval) | 100% |
| Georgia * | Hard | 37% | 34% | 37% (oval) | 100% |
| Maryland | Hard | 33% | 37% | 37% (box) | 99% |
| Namibia * | Hard | 39% | 38% | 39% (oval) | 99% |
| Peru | Hard | 40% | 36% | 40% (oval) | 100% |
| Canada | Hard | 41% | 36% | 41% (oval) | 99% |
| Nicaragua * | Hard | 42% | 39% | 42% (oval) | 100% |
| Lake Superior | Hard | 43% | 37% | 43% (oval) | 96% |
| DR Congo * | Hard | 45% | 41% | 45% (oval) | 100% |
| Paraguay * | Hard | 42% | 45% | 45% (box) | 100% |
| Massachusetts | Hard | 46% | 38% | 46% (oval) | 100% |
| Zambia * | Hard | 44% | 46% | 46% (box) | 100% |
| Mongolia | Hard | 48% | 37% | 48% (oval) | 100% |
| New Jersey * | Hard | 49% | 39% | 49% (oval) | 100% |
| Kentucky * | Hard | 51% | 41% | 51% (oval) | 100% |
| Latvia * | Hard | 51% | 43% | 51% (oval) | 100% |
| Slovakia * | Hard | 51% | 44% | 51% (oval) | 100% |
| Guatemala * | Hard | 52% | 45% | 52% (oval) | 100% |
| Lake Ladoga * | Hard | 53% | 37% | 53% (oval) | 100% |
| Angola * | Hard | 55% | 53% | 55% (oval) | 100% |
| Ukraine | Hard | 55% | 41% | 55% (oval) | 98% |
| Honduras * | Hard | 56% | 39% | 56% (oval) | 100% |
| Kazakhstan * | Hard | 56% | 39% | 56% (oval) | 100% |
| Belarus * | Hard | 57% | 44% | 57% (oval) | 100% |
| Estonia * | Hard | 60% | 48% | 60% (oval) | 100% |
| Lithuania * | Hard | 61% | 52% | 61% (oval) | 100% |
| Uruguay * | Hard | 62% | 50% | 62% (oval) | 100% |
| Poland | Hard | 63% | 53% | 63% (oval) | 100% |
| Germany | Hard | 75% | 52% | 75% (oval) | 99% |

\* added on 2026-12-07 (60 places). They are scheduled after the first 49, so days 1-8 keep their shapes. Of 79 candidates, the 19 where a scribble, zigzag or hatching beat par were left out.

## Architecture

- `src/client/splash.tsx`: the inline post in the feed: today's prompt, par, player count, your streak, and yesterday's hive once yesterday had players.
- `src/client/game.tsx`: the expanded game: drawing pad, reveal, hive, histogram, leaderboard, gallery, archive.
- `src/shared/geo.ts`: scoring shared by client and server: stroke cleanup, joining strokes into outlines, scanline fill, area and outline match, baselines, compact stroke encoding, emoji picture.
- `src/shared/days.ts`: day numbering (Day 1 = 2026-12-01 UTC), the deterministic shape schedule and each day's ballot.
- `src/server/core/game.ts`: game logic over a small key-value interface. The server re-scores every drawing; the client never sends a score. `places()` locks each day's place once, from the day before's votes (from day 8, 2026-12-08, on; earlier days follow the fixed schedule).
- `src/server/core/store.ts`: Devvit Redis. Per day: a hash of plays (`hSetNX`, so a double submit keeps the first play), a score histogram, a leaderboard sorted set, and the hive as a Redis bitfield of 4,096 u16 counters updated with `BITFIELD INCRBY`. Votes: a hash per day of who voted (`hSetNX`, one vote each) and a hash of counts; the locked places in one hash.
- `src/server/routes/scheduler.ts`: a cron task posts the new puzzle at 00:00 UTC; `onAppInstall` posts today's puzzle; moderators also get a menu item.
- `tools/shapes/build_shapes.py`: builds `src/shared/shapes.json` from Natural Earth 1:50m: main landmass plus large parts, holes kept, equirectangular projection scaled by cos(latitude), simplified.
- `src/preview/`: the web preview server for the public URL (same game logic, in-memory store, anonymous visitor cookie).

## What is real and what is not

- Shapes are real outlines from Natural Earth 1:50m (public domain), simplified. Small islands are dropped (for example Corsica, Tasmania); the shape list shows what each puzzle contains.
- Every player, drawing, score, streak, vote and hive count comes from real plays; nothing is seeded. The exception to say out loud: the builder's own plays on r/HiveAtlas #7 and #8 (u/ToukoUrsin) were scripted and sent by an automated browser for the video. #7 is a crude Italy written as points from memory (`tools/film-drawing.json`); #8 is the real California outline simplified by code to a handful of corners plus wobble (`tools/film-drawing-california.json`), so its 75% is not a from-memory score. The test subreddit is new (2026-12-06), so its hive is still small.
- The web preview has its own in-memory hive that resets when the server restarts (a deploy); it is labelled as a preview and is not the Reddit game. Its visitors are cookies, not accounts, so each network address adds at most 10 drawings a day to its hive and leaderboard; later drawings are scored but not saved.

## Limits

- Fitting to the bounding box forgives size and position. Proportions are forgiven only up to 1.3x: the drawing's long side fills the frame and its short side is stretched at most 1.3 times as much, so half an outline is not blown up into a whole one (a check in `numbers.json`).
- A 64 x 64 grid cannot see very small features (thin fjords, tiny islands).
- Junk can still edge past par by a few points, mostly on archipelagos and thin countries where par itself is low (a tester's random scribble also beat Canada's par by 2): in `numbers.json` a scribble, zigzag or page of parallel lines beats par on 9 of 109 shapes, by up to 11 points (Indonesia), and gets into the hive (more than 5 over par) on 3: Japan, Indonesia, the Philippines. Other lazy shapes can too: a tester's 4-point diamond beat Canada's par by 6.
- Until the app is approved for user actions, Reddit posts "Share in comments" from the app account for everyone except the app owner (Devvit playtest behaviour).
- Streak flair needs the app to have flair permission in the subreddit.

## Credits

Built by Touko Ursin with AI agents (Claude). Shape data: Natural Earth. Scaffolding: reddit/devvit-template-react (BSD-3-Clause, see TEMPLATE-LICENSE). Code: MIT.
