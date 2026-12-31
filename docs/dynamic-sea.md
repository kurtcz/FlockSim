# A stormy sea with real waves

As of 26 December 2026. **Built**: waves and foam, driven by the wind (step 1), breaking crests, spray and blown haze (most of
step 3), and waves that break at the coast (step 5). The question before was whether FlockSim
can have a rough, stormy sea like the four photographs below, something like *Three.js Water Pro*, without losing its
frame rate, and what the later coast needs so that waves break at the shore. The next section is what was built; the
rest is the evaluation it rests on, as written the day before.

## What is built (step 1)

| Part | Where |
| --- | --- |
| The waves: spectrum, Fourier transform, foam | `src/shaders/waves.wgsl`, `waves-smaller.wgsl` (the same, coarser, for far off) |
| The mesh, the water's look, the small mirrored sky | `src/shaders/sea.wgsl` |
| Setting it up, wind to waves, detail levels | `src/sea.ts` |

- **The wind setting drives it.** Height is that of the highest third of the waves, trough to crest:

  | Wind | Calm | Breeze | Windy | Gale |
  | --- | --- | --- | --- | --- |
  | Wind over the sea | 2.5 m/s | 5 m/s | 11.5 m/s | 22 m/s |
  | Waves | 0.6 m | 0.9 m | 3.6 m | 6.4 m |

  Foam starts at Windy; in a gale it also lies in streaks along the wind. The sea follows a new wind within some 15 seconds.
- **Three sizes of waves** laid over one another, in squares of 700, 113 and 17.3 m, which do not divide evenly, so the
  repeat is hard to see.
- **The waves' middle lies at the level of the old flat sea.** The falcon and every camera keep at least 14 m over it
  (`OVER_SEA` in `camera.ts`), the flock over 100 m, and the highest crests of a gale reach about 7 m. So no wave drowns
  them, and the CPU need not know the height of the water. Anything that is to fly lower would have to.
- **The flat sea is only a fallback at Low** (`Flock.judgeSea`). Two poor judgements in a row, of 2 seconds each (over 18 ms
  of GPU time a frame, or under 45 frames a second where that cannot be timed), and Auto goes down one detail level; at Low,
  chosen or come to, the flat sea takes over. If that is not at least a tenth faster, the waves come back for good, as something
  else is slow. Another detail setting or window size starts afresh. Medium and High, when chosen, always have waves.
- It also stays for a device without all of WebGPU, should the waves' shaders fail, and for a moment after switching to the
  Sea, until they are compiled. The loading screen waits for them (`awaitsLand` in `flock.ts`), up to 45 seconds.
- **The clouds mirrored** are the volumetric ones, as in the sky.

### Breaking crests, spray and haze

In the Sea landscape and at the coast alike. The waves' tables cannot curl a crest over, so it is suggested:

- **Steep fronts.** From about 7 m/s of wind a high crest leans over downwind, so that its front stands steeper than its back.
- **Thick, fresh foam** where a crest folds over: white, lumpy, in tongues down the front, gone in a few seconds. The old
  foam's web comes after it. `moved` holds both in one number: up to 1 old foam, from 1 to 2 how fresh it is.
- **Spray**, from 8 m/s of wind: up to 16,000 puffs at High, 6,000 at Medium and 2,000 at Low (`spray` in `src/sea.ts`). They keep no
  memory: each has its place on the water and shows while the foam there is fresh, whose age tells how far it has blown.
- **In a gale**, low sheets of blown spray and a haze that lies on the water.

### Waves breaking at the coast

`surf_at` in `sea.wgsl`, all from the time and the map of the shore, so nothing is kept from frame to frame:

- **Rows of breakers**, one every 8 seconds, from 420 m out. They turn to lie along the shore, crowd together, rise, and break where
  they are about as high as the water is deep. Each stretch of a crest has its own height, so one breaks here and holds there.
- **A ragged white front** that rolls in, lace behind it, and plumes of spray over the high ones in a strong wind.
- **The run-up**: a thin sheet with a white edge goes up the shingle, clears, and slides back. The stones it reaches are dark.
- **At a cliff's foot** the water stays white, and high waves throw spray up the rock.
- They follow the wind too: low and few in a calm, some 3 m high in a gale. Spray comes from
  force 5 on (8 m/s) and is heavy from force 8 (17 m/s); a light wind throws up none.
- **Nothing in even waves.** Crests bend and vary in height along their length, and the run-up goes up in lobes of different reach.
- **The front is never steeper than the mesh can carry.** Where it was, each crest at a cliff's foot showed the mesh's
  corners as a row of even scallops, like a sine wave.

### What it costs

(Measured for step 1. What breaking crests, spray and breakers add has not been measured.)


GPU time a frame, whole frames of the app with 100 birds, on a MacBook Air M4, the eye tilted 7° down. New and old sea by turns
in one page, middle value of 8 rounds, most of which lay within 10% of one another. 1280×800, Low at 0.7 of that:

| View | Low, flat → waves | Medium | High |
| --- | --- | --- | --- |
| Windy, few clouds, 12 m up | 0.4 → 0.8 ms | 0.6 → 1.3 ms | 1.7 → 2.2 ms |
| Storm, 12 m up | 0.5 → 1.1 ms | 0.8 → 1.8 ms | 2.0 → 2.9 ms |
| Windy, few clouds, 95 m up | 1.1 → 0.9 ms | 2.7 → 1.5 ms | 3.3 → 2.5 ms |
| Storm, 95 m up | 1.4 → 1.2 ms | 3.3 → 2.0 ms | 4.0 → 3.2 ms |

At 2560×1600, High, in a gale with few clouds: 2.3 → 3.1 ms from 12 m, and 12.7 → 3.4 ms from 95 m (6 rounds). The old sea is drawn
at full size from 95 m and small low down (see "The picture's size"); the new one never at more than 1.6 million pixels.

So **the dearest view is cheaper than before at every level**, and flying low is up to 1 ms dearer. That breaks the rule of
at most 0.5 ms more at High, by 0.4 ms in a storm low down, in a view that was among the cheapest.

The first load in Firefox, with nothing kept from before, took 34 and 42 s with the waves and 40 and 81 s without, by turns
on a machine that was also busy with other things: no slowdown that shows. An earlier load, with a second browser drawing
at the same time, had not finished after 104 s.

**Looked at:** Chromium, all three levels, all four winds, by day, at sunset and by moonlight; Firefox, High, in a gale; Falcon 3D's
level 1 over the sea with a gale and a storm, down to the lowest the falcon can fly, from all three cameras. The mountains and the 2D
falcon game are as before.

**Not looked at:** phones, other graphics chips, the sun's glitter from low down facing the sun, each level of Falcon 3D over
the sea. While FlockSim is paused the waves should go on moving, as the clouds do; that is from the code, not tried.

### How like the photographs is it?

In a gale under a grey sky it comes near `sea-2`: dark grey-green swell, crests breaking here and there, threads of foam.
With spray, blown haze and white crests it now comes near `sea-4` too, and nearer
`sea-1`. What still lacks: the darker sky of `sea-1`, a crest that truly curls over, and the full steepness of `sea-3`. In the app's own Storm
the rain and haze hide much of the waves from 95 m up.

# The evaluation

As of 25 December 2026, before anything was built.

## In short

- **Yes, it can be done.** A test page of our own draws a storm with waves about 8 m high in **1.6 ms** of GPU time for
  the whole picture at 1280×800 on a MacBook Air M4, waves and a simple sky together. 60 frames a second allow 16.7 ms.
- **It would probably cost about what today's flat sea costs, for the same number of pixels.** In a storm today's sky and
  sea take 4 ms at High when the sea fills much of the view. The new one is put at 3 to 4.5 ms: about 2.2 rests on
  measurements, the rest is a guess for what the test page leaves out. The catch is the number of pixels, see "The picture's
  size" below.
- **Water Pro itself cannot be used**, but its method is public knowledge and we can write it ourselves.
- **Waves breaking at the shore are a second piece of work.** The open-sea method does not make them. A first, crude
  version cost about 0.9 ms more at 1280×800, in a view full of breakers.
- **It needs one exception to a rule:** the sea would be drawn as a mesh, a second renderer, where the photorealism plan
  says that everything stays one ray-marched shader.
- **From the landing page little of it would be seen.** The eye is about 95 m up there and the sea is a strip at the bottom.
  The storm shows when flying low: behind a bird of prey, and in Falcon 3D's chapter "The storm".

## What it should look like

Four photographs, in `docs/reference-images/` on this computer only (they are other people's, and the repository is public):

| Picture | What to take from it |
| --- | --- |
| `sea-1-breaking-crest-dark-sky.png` | one big crest breaking, blue-white foam, nearly black clouds with a bright gap |
| `sea-2-dark-swell-flecks-of-foam.webp` | dark grey-green swell, flecks and threads of foam everywhere |
| `sea-3-steep-crests-at-eye-level.png` | steep crests that hide what is behind them, the eye close to the water |
| `sea-4-gale-with-spindrift.png` | spray blown off the crests, pale haze, hardly a horizon |

All four look as if taken from some 2 to 10 m above the water.

## What we have

The sea in `birds.wgsl` (`sea()`) is a flat plane. Up to 39 sine waves tilt only its reflection, so no wave stands up,
hides anything or has an outline. From 12 m up it looks like a flat sheet with soft white dabs. There is no way to
tune this into the photographs: it lacks the shape.

## Water Pro

| | |
| --- | --- |
| Method | waves worked out on the GPU by a Fourier transform (FFT) from a measured sea spectrum (JONSWAP), in up to three sizes laid over one another; a mesh that follows the camera; foam that stays behind on broken crests; spray |
| Its presets | from one table of 256×256 (Low) to three of 512×512 (Max) |
| Its cost | no frame times with the hardware named were found |
| Why not use it | it needs three.js, which we do not have; and its licence forbids putting its source in a public repository or an open-source project, which FlockSim is |

Two free examples of the same method in plain WebGPU: *web-ocean* (MIT; its author gives 6 to 8 ms at 2560×1440 on an
RTX 5070 Ti, with six tables and post-processing) and *WebTide* (MIT, no timings). They can be read for ideas.

## What was measured

A test page written for this: FFT waves in three sizes (patches of 500, 97 and 17 m), foam where the crests fold over,
which then fades slowly, a mesh of about 246,000 points in view, reflection of a simple cloudy sky, haze and blown spray.
Wind 19 m/s, waves 8.4 m high (significant height), 12 s apart. GPU time a frame, the middle value of about 100 frames,
the same in two runs in opposite order; a plain clock over 150 frames agreed within 6%.

| What | 1280×800 | 2560×1600 |
| --- | --- | --- |
| Working out the waves alone, 3 tables of 256² | 0.46 ms | 0.46 ms |
| Waves and simple sky, no sea drawn | 0.7 ms | 1.6 ms |
| **Whole picture, sea as a mesh, eye at 12 m** | **1.6 ms** | **3.7 ms** |
| The same from 95 m | 1.8 ms | |
| The same waves ray-marched in a full-screen shader | 2.9 ms (4.4 from 95 m) | 8.0 ms |
| With breakers at a beach | 2.6 ms | 6.4 ms |
| That same view without breakers | 1.6 ms | 3.8 ms |

Cheaper and dearer, whole picture at 1280×800:

| Change | Whole picture |
| --- | --- |
| 1 or 2 tables instead of 3 | 1.3 or 1.4 ms |
| Tables of 128² instead of 256² (waves alone: 0.07 ms) | 1.3 ms |
| 2 tables of 128² and a quarter of the mesh | 0.9 ms |
| Tables of 512² (waves alone: 2.2 ms) | 3.5 ms |

So the mesh beats ray-marching, 256² is the size to take, and Low has somewhere to go. The page's shaders compiled in
about a quarter of a second.

### Today's sea on the same computer

Sky and sea of the app itself, all 1280×800 pixels, the eye tilted 7° down so that sea fills about 60% of the picture. Middle
value of 16 rounds, the second of two runs; the first gave the same to within 5%.

| View | Low | Medium | High |
| --- | --- | --- | --- |
| Few clouds, 12 m up | 2.0 ms | 2.7 ms | 3.5 ms |
| Storm, 12 m up | 2.4 ms | 3.2 ms | 4.0 ms |
| Few clouds, 95 m up | 2.2 ms | 2.9 ms | 3.6 ms |
| Storm, 95 m up | 2.5 ms | 3.3 ms | 4.1 ms |
| Only sky, few clouds / storm | 0.5 / 0.8 ms | 0.5 / 0.8 ms | 0.5 / 0.8 ms |

So the flat sea is not cheap: up to 36 sines with noise for every pixel. The new sea reads tables instead. The test
page's waves and sea come to about 1.4 ms without its sky; with the app's stormy sky that makes about 2.2.

### How like the photographs is the test page?

With the eye at 12 m and the haze up, it is plainly a storm at sea: hills of water one behind another, crests hiding what is
behind, threads of foam. It comes near `sea-2` and `sea-4`. Not there yet: crests that curl over and break as in
`sea-1`, thick foam and spray thrown up from them, and steep enough crests for `sea-3`. A curling crest cannot come from
this method, on whose tables Water Pro also rests; it has to be suggested with foam and spray. The page and two
pictures of it are kept beside the photographs (`sea-prototype*`), also on this computer only.

## What it would cost in the app

The test page does less than the app has to. Still to come on top, **guessed, not measured**:

| Addition | Guess at High, 1280×800 |
| --- | --- |
| Real clouds in the reflection, cloud shadows, sun and moon glints, rain rings | 0.5 to 1.5 ms |
| Spray thrown from crests, as particles | 0.3 to 0.8 ms |
| Birds hidden by crests | about nothing: the depth buffer does it |

### Detail levels

| Level | Waves | Mesh |
| --- | --- | --- |
| High | 3 tables of 256² | full, spray |
| Medium | 2 of 256² | half |
| Low, phones | 2 of 128² | a quarter, no spray |

Phones were not tried. Tables are read as textures, not storage buffers, in the vertex shader, because many phones
offer no storage buffers there.

## How it would fit in

1. **The sea leaves the big shader.** It gets its own small one, drawn after the sky with the depth buffer, before the birds.
   That is the second renderer. It stays at sea: Hills and Mountains keep theirs.
2. **Wind sets the waves.** The weather and wind settings we have choose the sea state: calm, breeze, gale. A calm sea uses
   the same method with little wind, so there is one sea, not two. Changing the wind means new tables, faded over.
3. **Birds and cameras must keep clear of the waves.** They do as they are: 14 m up at the lowest (this once said 2 m,
   which was wrong), over crests of 7 m.
4. **The picture's size.** In low flight the app draws sky and sea smaller, never more than 650,000 pixels, and enlarges
   them. On a 2560×1600 screen that is a sixth of the pixels, so today's sea is cheaper there than the table says. Crests
   have sharp outlines and would like full size, but at 2560×1600 that could take 6 to 12 ms (a guess; 3.7 measured on
   the bare page). So the sea needs a limit too, perhaps a higher one, and how soft the crests then look must be tried.
5. **Auto detail** did not judge the sea then. It would have to. (It does now.)

## Waves breaking at the shore

Open-sea waves know nothing of the bottom, so for the coast they are not enough. What goes on top:

1. **A map of the distance to the shore and the depth**, worked out once per landscape.
2. **The open sea dies down** toward the land, by depth.
3. **Rows of breakers of their own**, which follow the shoreline: they rise and steepen as it gets shallow, tip
   forward, collapse into a rolling white front, and run up the beach as a thin sheet that slides back.
4. **Foam lace** left behind, wet sand, and spray where waves hit rock.

The test page has a crude form of 1 to 3 with a made-up shoreline: about 0.9 ms at 1280×800 and 2.6 ms at 2560×1600 more than
the same view without. It works that shoreline out for every pixel several times, which a ready-made map would save. It looks like
bands of foam rolling in, not yet like surf: too even, and no wave tips over.

This is why the mesh is the right choice for the open sea too: breakers need water whose shape can be pushed about, and
rocks and beach standing in it. The beach and cliffs would come from the hills' ray-marched land, which must then write its
depth so that sea and land meet cleanly. The chalk coast's land now does (`fs_coast` in `src/shaders/coast.wgsl`), and the
waves stand before and behind it as they should.

**Built so far for the coast** (its first step, see [ideas-world-and-predators.md](ideas-world-and-predators.md), section 4):
the map of the shore (1), which `sea.wgsl` reads; waves that are smaller in the shallows, by the distance to the shore, not
by depth (2); milky, paler water near the chalk; breakers, the run-up, lace, wet shingle and spray at the rock (3, 4), see
"Waves breaking at the coast" above.
At the coast the sea lies 1.5 m low in every wind, for there the tide must not fall as the wind rises. So in a gale crests
do rise above the level that birds and cameras know, until step 2 is done.

## Steps, if we build it

| Step | Size | Done when |
| --- | --- | --- |
| 1. Waves, mesh, foam, in the app's light; the wind setting drives them (**built**) | L | it stands beside `sea-2` and passes the frame times |
| 2. Birds and cameras clear of the crests, in FlockSim and Falcon 3D (**done**: they keep 14 m up, and crests reach 7) | S | no bird or camera goes through a crest |
| 3. Storm: spray, blown haze (**built**), darker sky | M | it stands beside `sea-1` and `sea-4` |
| 4. Low, Medium, Auto, phones, Firefox | M | all levels keep their frame rate |
| 5. Coast: shore map and breakers (**built**) | L, with the coast | it stands beside photographs of surf, still to be found |

After step 1 one can stop: it already is a better sea in every weather.

## Not checked

- Firefox, Safari, phones, a weak computer, or any graphics chip other than the M4's.
- The new sea within the app: birds over the waves, the games, Auto detail.
- What a second sea shader adds to the first load; on the page it was a quarter of a second in Chromium.
- Whether the waves' repeat, every 500 m, shows from 95 m up.

## Sources

- Water Pro: [method and versions](https://docs.threejswaterpro.com/changelog.html),
  [quality levels](https://docs.threejswaterpro.com/guide/quality-levels.html),
  [licence, 3.2.1 and 3.2.2](https://docs.threejswaterpro.com/license.html)
- [web-ocean](https://github.com/Noniv/web-ocean), [WebTide](https://barthpaleologue.github.io/Blog/posts/ocean-simulation-webgpu)
