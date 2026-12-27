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

## Falcon 3D: other ways to aim (December 2026)

Eight ways to show the aim. **Built: 1, 5, 7 and 8**, under *Aim* on the settings'
Controls tab. Left out: 2, 3, 4 and 6. The verdicts below were reached before
anything was built, from the code and by working out where things fall on the
screen; they are opinions to test.

**So far:** Kurt finds today's ring, with its dotted line, intuitive and easy to
catch prey with. So **1 stays the default**. The others have been run and look right,
but no player has judged them yet.

### What method 1 shows

- A **gold ring** on the bird the game has picked: near the line of flight, alone
  enough and within reach. The dive's homing helps toward this bird only.
- With the mouse, a **faint mark at the middle of the screen**, and a dotted line
  from it to a dot at the pointer. They show how hard the player steers, not
  where the bird flies. With the keys or a finger they are not drawn.
- **Nothing shows where the falcon is flying.** Yet that decides the catch: a bird
  must be within 0.11 of the falcon, and within 0.05 of its line of flight
  (`REACH`, `CATCH_SIDE`; steering after the bird stretches the first to 0.15).
- **Nothing shows the distance.** The ring is 26 px near and far, 18 in an attack.

### The middle of the screen is not where it flies

Worked out for a peregrine and a window 800 px high:

- **Behind the falcon**, the camera sits above it and looks a little down. Flying
  straight, the line of flight crosses the middle only 0.6 ahead. For a bird 0.2
  ahead it is some 45 px lower, or 30 in a dive.
- **Turning**, that camera trails the falcon. At its hardest glide turn (1.7
  radians a second) it is 28 degrees behind, and a point 0.65 ahead on the line
  of flight is some 200 px off the middle.
- **Through its eyes** the camera trails by only 10 degrees in the same turn,
  about 100 px.

So a mark at the middle is wrong just when aiming is hard. A mark drawn at the
line of flight moves off the middle by itself, further the sharper the turn, which
is what method 3 asks for. It needs no invented movement.

### The eight, judged

In all of them the game still picks the bird and homes as now; only what is drawn
changes. Marks are 1 (poor) to 5 (good), by judgement. Cost: S is hours, M is days.

| Method | Which bird | Where it flies | Depth | Calm screen | Cost | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| 1. Today: ring on the bird | 5 | 1 | 1 | 4 | none | Keep, as the default for now |
| 2. Circle fixed at the middle | 1 | 2 | 1 | 5 | S | No |
| 3. Circle at the line of flight | 1 | 5 | 1 | 5 | S | No, but its idea is right: see 5 |
| 4. 1 and a dot at the middle | 5 | 2 | 1 | 3 | S | No |
| 5. 1 and a dot at the line of flight | 5 | 5 | 1 | 3 | S | **Yes, first** |
| 6. Shrinking square, no ring | 2 | 4 | 3 | 4 | S | No |
| 7. 1 and the shrinking square | 5 | 4 | 4 | 2 | S | Try it |
| 8. Strike circle | 5 | 5 | 5 | 3 | S to M | **Yes, the best** |

- **2, circle at the middle.** Familiar from shooting games, where the shot goes to
  the middle. Here it does not. Through its eyes, flying straight, it is right.
- **3, circle at the line of flight.** Honest, and as pilots have it. But without
  the gold ring the player can't tell which bird can be caught, or is being homed
  on, and the ring also teaches which birds are alone enough.
- **4, ring and middle dot.** Nearly what the mouse has today, with its faint mark
  at the middle. It adds the error of 2 and little else.
- **5, ring and flight dot.** The task becomes plain: bring the dot onto the ring.
  It works the same for mouse, keys, finger and tilt. It says nothing of depth.
- **6, shrinking square.** A shrinking frame reads as "closing in", a good
  countdown. But things that come nearer grow, so as depth it pulls against the
  bird, which grows meanwhile. With no bird picked it has no distance to show, and
  among several birds it doesn't say which one it measures.
- **7, ring and square.** The ring settles which bird, so the square can be a pure
  countdown. Best if it shrinks to *meet* the ring at the moment of the strike.
  Two shapes round one small bird may be too much, above all on a phone.

### Method 8: the strike circle

One circle, drawn where the falcon will pass, as wide as it can really catch.

- **Where:** at the point on its line of flight as far off as the ringed bird. With
  no bird ringed, at the level's aiming range, and fainter.
- **How big:** the true 0.05 to each side, seen at that distance. So it grows as
  the bird comes nearer, at the same rate as the bird. Behind the falcon its
  radius is some 30 px for a bird 0.65 away and 55 at 0.11.
- **The bird** keeps its gold ring, thinner.
- **The rule to learn:** get the bird into the circle and hold it there. Inside,
  the circle turns gold and thicker; within reach it closes on the bird.

The depth is real, and the picture agrees with the rule that decides the catch.

What to watch:

- **Through its eyes** it grows huge, to a radius of 180 to 270 px at the strike.
  Cap the radius at a fifth of the screen's height (160 px of 800). It is then true
  until the bird is almost within reach; a smaller cap would call birds outside that
  can be caught.
- **"Within reach" is a sign of its own**, a thicker line or one pulse, given at the
  real reach and not at the cap: behind the falcon the cap is never met.
- **Which line:** `falcon.vel`, as the catch is measured along it. Gusts, rising air
  and the swerve move the falcon besides, but the catch ignores them, so the
  circle must too.
- **Many birds cross it.** Keep it thin, under the gold ring, and let only the ringed
  bird turn it gold. (Another bird crossing it within reach is caught as well, if it
  is alone enough.)
- **It is a little strict.** Close by, the falcon swerves over to a bird it is
  steered after, so one just outside the circle may still be caught.
- **The bird moves on.** The circle shows where the bird is, not where it will be.
  Leading it is possible now that the bird's velocity comes back too (see below).
  Leave it for later.

Gemini's comments on this (December 2026) are worked in above: the cap by screen
height, the sign for reach, the clean circle. Not taken: its cap of 35 to 45% of the
height, which as a radius would never be met before the strike; and a circle that
lags behind the nose to show drift, as here the bird flies exactly where its nose
points. That would need another flight model, and the levels tuned again.

### How it is built

- The setting is `aim` in `FalconOptions` (`controls.ts`); the marks are drawn by
  `drawFlight` in `falcon3d.ts`, at the point on the line of flight as far off as the
  ringed bird. They wait at the screen's edge when a hard turn takes them out.
- All four keep the tether: the mark at the middle, and the dotted line from it to the
  pointer's dot. It shows how hard the player steers, for a mouse and for a trackpad's
  pointer alike (a page can't tell the two apart). It goes when the keys or a finger steer.
- All are hidden in the view of the whole flock.
- **Where the ringed bird is** came back every frame before too, but in steps of about
  0.6 degrees. Now its exact place and velocity come, with the time they were true,
  and the game carries it forward by the time since. In play at 60 frames a second a
  report takes about 15 ms (20 at worst 1 in 20), about one frame.

### The grab by hand (an option, off by default)

*Grab by hand* on the Controls tab: attacking no longer catches by itself. The player
must also grab, at the right moment: X, the right mouse button, or a Grab button on a
phone. The talons are out for 0.15 seconds, then rest for 0.8.

The catch is decided on the GPU with the birds' present places, so a press doesn't wait
for a report. A bot that pressed on coming within reach caught with all 4 of its presses,
17 to 51 ms after them. How hard it is for people is not known: the 0.15 is the number
to tune (`SNATCH` in `falcon3d.ts`).

**How to decide:** fly the same three levels with each aim, some with each camera: an
early one, a swift level and a merlin chase. Compare catches per attack and the time to
win. A bot can't judge this, as it doesn't look at the screen.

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

Alongside, as time allows: share links, auto mode, sea glitter, and a choice of
aims in Falcon 3D (the flight dot first, then the strike circle).
