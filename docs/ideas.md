# Ideas and future plans

Notes from an outside review (Gemini, December 2026), checked against the code as
of 738ef0c, plus ideas of our own. Nothing here is decided; it is a list to pick from.

Landscapes, seasons, predators and the shape of the game are in
[ideas-world-and-predators.md](ideas-world-and-predators.md). Other bird games,
how they were received, and a SWOT analysis of ours are in
[competition.md](competition.md).

## The review's main claim: "a screensaver, not a game"

True as a description: there is no goal, no loss, no score. But being a
screensaver is not the defect the review makes it. Watching a murmuration is the
point of FlockSim, the same way it is for Snowflakes, and a lot of the recent work
(sky following the clock, clouds, landscapes, camera spin, nothing running in a
hidden tab) serves exactly that. So:

- **Keep the simulation as it is** as the default experience.
- **Add play as a separate mode** (a "Play" entry next to 2D/3D, or a game
  menu), with its own clean screen, instead of turning the whole app into a game.

Also, "3 200 birds at 60 fps" undersells it: 3 200 is only the 3D default; the
slider goes to 200 000.

## What every game idea needs first

1. **Reading results back from the GPU.** Today nothing comes back to the CPU:
   no `mapAsync` anywhere. Any score (birds in a zone, birds lost, birds near the
   camera) needs a small compute pass that counts with atomics into a buffer,
   copied to a mappable buffer and read asynchronously. A frame or two of
   latency is fine for a score. The same stats feed sound (below).
2. **Birds that can leave the flock.** Birds are never caught (by design, see
   `flock.wgsl` and About: "Nobody gets caught"). Losing birds needs a per-bird
   state: active / lost (and maybe a respawn). We can keep the gentle tone by
   making a "lost" bird one that has strayed and flies off the screen, not one
   that is killed.
3. **Obstacles the birds avoid.** The landscapes are only backdrop round the
   horizon; the birds fly in a box of air and never meet them. "Use the
   mountains as walls" needs real obstacle avoidance in the shader (a few
   spheres/capsules or a coarse signed distance field), which is new work.

## The three game concepts

### 1. Herding ("Honák"): drive the flock into a target zone. **Do this first.**

The best fit: the pointer already scares birds (hold and move), the fear radius
exists, hawks already break the flock up. Goal: get X % of the flock into a zone
before time runs out; pushing too hard splits the flock and costs time.

- Start in **2D**: a zone on a flat sky is easy to read and to aim at. In 3D the
  zone has depth, and the pointer hunts only after a press-and-hold, which is
  awkward for a game. 3D can come later with a camera that follows the flock.
- Hawks as the disrupting element, at a level-chosen count, are free.
- Levels: zone size and position, time, hawks, wind, then obstacles (needs
  item 3 above), a moving zone, two zones to split the flock between.
- Needs: zone counting (item 1), a timer and a result screen. No lost birds
  required.

### 2. Migration: escort the flock through a journey. **Later, borrow parts.**

Emotionally the strongest, but the most work: a world that scrolls or a camera
that travels, losing birds (item 2), obstacles (item 3), level design.

- Worth keeping: **the falling bird count as the score**, and **gathering a lost
  party back** into the flock — a good moment, and it also fits Herding.
- Questionable: the night "flashlight cone" fights the night sky we already have
  (a pale flock under the stars). If night is a hazard, rather make the birds
  scatter more and the hawks see better at dusk.
- The sea → hills → mountains order as stages is a nice frame once the rest
  exists.

### 3. Falcon: play the hawk. **Done: falcon.html, see the suggested order.**

We are half-way: the pointer already acts as a hawk, and the AI hawk already
has a stoop (climb, fold, dive, swing up). A playable hawk with inertia that
cannot turn on the spot, scoring by isolating birds, could be fun and is the
best showcase of the flock splitting.

- Rather than killing birds, a "touched" bird could be marked (flash, change
  colour) and drop out of the count, keeping the tone.
- Controls: steer with the pointer as a target the hawk turns toward, a key or
  long press to stoop. Keyboard/gamepad later.

## The review's critique

1. **The panel takes too much attention.** Partly valid. The controls already
   start folded and C hides them; for the sandbox that is right. For a game mode,
   yes: no panel at all, only a minimal HUD.
2. **No sound.** Valid, and the **cheapest big win**, also for the screensaver.
   A wing/wind rush (filtered noise) whose loudness and brightness follow the
   flock: how many birds are near the camera, how fast they fly, how sharply
   they turn; a swell when a panic wave passes. Needs the stats readback (item
   1). Off by default or behind a Sound toggle, like Snowflakes.
3. **Flat, static sea.** Mostly done already: drifting clouds with shadows on
   land and sea, a hazy sea horizon, a sky that changes with the time, camera
   spin. Still open: sun and moon glitter on the water, a little swell. Small.

## Our own ideas

- **Share links**, as in Snowflakes: settings (mode, sky, landscape, colour,
  counts, rules) in the URL fragment, so a nice set-up can be sent.
- **Auto / screensaver mode**: slowly cycle time of day, landscape and clouds;
  a desktop screensaver from the Tauri build (macOS `.saver` / Windows `.scr`
  wrapper) is the natural home for the app as it is now.
- **Daily challenge** for Herding: the same seeded level for everyone that day,
  best time in local storage. Cheap replay value without a server.
- **Zen herding**: no timer, no score; just a zone that softly glows as birds
  fly in it. A bridge between screensaver and game.
- **Photo mode**: freeze, free camera, save a high-resolution PNG (Snowflakes
  already has the code path for this kind of save).
- **Murmuration shapes**: very hard with pure boids, but a weak attraction to a
  target shape for a few seconds (heart, letter) as an Easter egg or a share card.
- **Weather**: wind gusts that push the whole flock, rain that makes the birds
  fly lower and tighter. Wind also makes Herding harder in a readable way.
- ~~**Starling calls**~~: done, as recordings of each bird in the Kind menu.
  Still open: sparrows (every recording found had city noise behind it).

## Suggested order

1. ~~GPU stats readback (counts, mean speed, density near the camera).~~ Done (listen.wgsl).
2. ~~Flock sound driven by those stats.~~ Done (sound.ts): recordings of the
   flock's bird and gusts of wind, tuned by ear, with volumes on the Sound page.
3. ~~Herding prototype in 2D: one zone, a timer, a result screen, no panel.~~
   Done: its own page, herding.html (herding.ts); the flock starts together and
   listen.wgsl counts the birds in the ring. The ring is a roost (birds in it
   turn back from its rim) and a refuge (hawks don't hunt in it or fly in).
   Five levels, one hawk more each (1 to 5), the ring holding 15 % less each
   (85 % down to 25 %); stars for speed, the best kept per level. The pointer
   has a charge (4 s of scaring) that refills, in 4 s, only while the
   button is up. Levels 6-10, the moving ring: it drifts, then jumps
   elsewhere once the flock has held in it (up to three rings); a level-select
   screen with the stars won, levels opening one by one. Scenery along the
   bottom of the sky (scenery.ts, drawn as masks the sky shader colours from
   the time of day): countryside with a church for the first chapter, a town
   with wind turbines for the second; under a ring that stays put, the reed
   bed it stands for. Levels 11-15, chimneys and balloons: obstacles the
   birds steer round and can't pass (Params.obstacles, keep_out in
   common.wgsl), between a flock and a ring that start low. Levels 16-20,
   the wind farm: turbines whose masts are solid and whose turning blades
   (drawn in fs_land, where they strike) fling and alarm the birds they catch
   rather than killing them. Hawks give every obstacle a wide berth
   (hawk_wary) and break off an attack that comes close to one. Levels 21-25,
   the balloon festival: balloons drift across on the wind, bobbing, and
   float round from one side to the other; balloons are drawn in fs_land now,
   where they are, not in the land mask. Levels 26-30, into the wind: a
   headwind from the ring toward the flock, gusting, carries birds and hawks
   along with the air (Params.wind); streaks in the sky move with it, and
   balloons go with it. Typing
   "unlock" on the page opens every level.
4. Herding levels and the daily challenge; lost birds and regathering.
5. ~~Playable hawk.~~ Done: Falcon, its own page, falcon.html (falcon.ts),
   opened with F. Predator 0 is the player's falcon, flown on the CPU and
   written into the predator buffer each frame (Flock.falcon); hunt() leaves
   it alone. It turns toward the pointer (or with the arrow keys) no faster
   than it can, and dives while the button, a finger or Space is held:
   faster, turning wider, for 1.6 s of breath that refills only while not
   diving. Only a dive catches, and only a bird with few neighbours
   (Params.player.z, 4 down to 1): the player must split one off. A caught
   bird is marked, not killed: TAGGED on its wing phase, drawn larger and in
   gold, and it flies on. fly() in flock.wgsl does the catching, one at a
   time (1.2 s apart), and counts the catches in stats 16-19, which last the
   round. Ten levels in two chapters, open sky then chimneys and balloons;
   stars for speed, and the times tuned against a bot that sweeps blindly
   (the dev hook falconGame.advance steps the game at a fixed 60 fps).
6. Obstacles in the box, then Migration if the earlier modes prove fun.

Alongside, as time allows: share links, auto mode, sea glitter.
