# More photorealism at the same frame rate: Gemini's assessment, checked

Gemini was asked what FlockSim needs to look more real without losing frames. This compares its
answer with the code as of 8ca66c8 (24 December 2026) and turns what holds up into a plan.

**How far to trust this.** The code, the older timings in `docs/` and five screenshots of the game
were looked at. Nothing was timed or compiled for this document. Gains and efforts below are
estimates unless a timing is quoted, and the scores are one judgement by eye. Line numbers are left
out, as the shader changes daily: names in code are in `src/shaders/birds.wgsl` unless another file
is named.

## In short

- **Gemini is right about the symptom and wrong about the cause.** The screenshots show 31 and
  38 fps over land. But there are no tree meshes to cull. The land is one full-screen shader that
  marches a ray for each pixel, so the cost is pixels × steps × lookups.
- **So culling and indirect draws should not be built for the land.** The birds already have both.
- **It is partly right about the trees.** Lone trees, orchards, groves by the lakes and the
  Mountains' trees close by are pictures of grown trees (impostors). The Hills' woods are not: they
  are smooth domes raised from the ground, and they are the weakest thing on the screen.
- **Much of the rest exists already**: Fresnel and shallows on the lakes, bumps on the ground,
  haze, bluish and sparkling snow, a cap on the land's pixels.
- **Recommendation:** measure first, then real trees in the woods, the blurry patches, the colours
  and the shadows, in that order.

## What the screenshots show

Scored against a real aerial photograph at 100.

| Picture | Score | What gives it away |
|---|---|---|
| Sea at sunset, 54 fps | 68 | Repeating ripples, an artificial lens flare |
| Hills from below, 60 fps | 52 | Smeared clouds, fields like smooth, bright paint |
| Spring hills from above, 60 fps | 32 | Woods like green pebbles, lone trees like balls, grey blossom |
| Autumn hills from above, 31 fps | 30 | Crowns like coloured gravel, hedges like brickwork, blurry blobs |
| Mountains, 38 fps | 27 | Ranges like crumpled paper, a hard forest band with blocky white notches, no visible trees |

The weakest points, worst first:

1. **Woods.** Closed, rounded crowns of similar size, without leaves, gaps or a ragged outline.
2. **Blurry patches beside sharp detail**, on the Hills' field borders and all over the Mountains' valley.
3. **No sense of scale** in the Mountains, for want of trees one can recognise.
4. **Weak shadows.** Woods and hedges hardly darken the fields beside them.
5. **Colours too pure and too even**: the greens, the yellow, the turquoise.
6. **Clouds** smeared into streaks, without body.
7. **Birds** almost pure black, even from above in sunshine.

## Gemini's claims, one by one

### Speed

| Claim | Verdict | What the code says |
|---|---|---|
| 60 fps falls to 31–38 over forests | Right | The screenshots show 31 and 38 fps, or 32 and 26 ms, with 7,200 birds. Our own timings at High have 23.6 ms low in the woods and 28.9 ms at the third lake (Chrome, 2560×1280). |
| Because thousands of 3D tree meshes are drawn | Wrong | The land is one triangle (`draw(3)`). Trees are found by the ray (`stand_hit`, `lone_tree_hit`). |
| No distance LOD or impostors | Partly right | Lone trees, orchards, groves by the lakes and the Mountains' trees close by are pictures: 11 kinds, 6×6 directions, 5 mip levels (`tree_seen`). The Mountains' trees turn into cones, then paint. **The Hills' woods are domes raised from the ground (`M_WOOD` in `ground_at`), then paint, with no pictures at any distance.** |
| Add GPU frustum culling and `drawIndexedIndirect` | Nothing to act on | Rays exist only for pixels on the screen. The birds already have both (`cullPipeline`, `lodDraws` in `src/flock.ts`). |
| Cap devicePixelRatio at 1.0–1.25 | Mostly done, better | The land has its own pixel cap (`HOME_PIXELS`, `SKY_PIXELS`), apart from the birds. A cap on the whole canvas would blur the birds and save little. |
| Fanless MacBook Air throttles | Fair, unmeasured | Auto detail reacts when frames stay over 18 ms. Nobody has timed a 20-minute run. |

### Trees

| Claim | Verdict | What the code says |
|---|---|---|
| Trees stand in a grid | Mostly mended | The woods' rows were bent and staggered in 97c3a51, and no lattice shows in the screenshots. The orchards stand in rows on purpose. |
| Add random turn, size and place | Done for the pictures only | Their place, size, kind, turn, width and mirroring vary. The domes of the woods vary in place, size and colour, but all have one shape. |
| Trunks float on steep snowy slopes | Possible | The foot is set at the ground's height under the trunk's middle, so the downhill side of a thick trunk can hang free. Sinking it by slope × trunk radius is a tiny fix, if a look confirms it. |
| No contact shadows | Partly | Trees cast shadows near the eye, and High also darkens the ground by what stands round it (six samples in `relief_colour`). Medium and Low lack that darkening. |

### Ground and snow

| Claim | Verdict | What the code says |
|---|---|---|
| Terrain looks blurry and painted | Right | The screenshots show it plainly. True beyond the ground in relief, which reaches 7 eye heights at Medium and 11 at High, and everywhere at Low. |
| No bumps | Wrong, but thin | `relief_colour` bends the normals, with a single octave of noise. A finer one close by is worthwhile. |
| Hard seams at the mountains' foot | Fair | The Mountains' screenshot has a hard, dark forest band there, and our docs list a streaky valley floor as a fault. |
| Break up borders with noise | Only in winter | The mountain forests' painted edges are ragged on snow. In the other seasons they are smooth curves, as the screenshot shows. See step 2. |
| Bluish shade, sparkling snow | Done | `snow_light` and `snow_glare`, down to single crystals that flash. |
| Rock on steep slopes | Partly | The ranges on the horizon show rock on steep faces. The near hills are too gentle to need cliffs. |

### Water and air

| Claim | Verdict | What the code says |
|---|---|---|
| Lakes are flat | Partly | They have one weak, moving ripple that tilts the mirrored ray up and down only. |
| No Fresnel, no shallows | Wrong | Both are in `valley_floor`, with mirrored sky, clouds and banks. |
| Add foam at the shore | No | Small, calm lakes have hardly any. It would look less real. The sea already has foam. |
| No fog on distant mountains | Wrong, with a point | Each range has its own fixed haze. But near land, open country and ranges follow different rules, so depth may jump between them. |
| Bake the sun's shadows of the heightmap | Good idea | See step 4. A one-time bake is not enough, as the sun moves. |

## What Gemini missed

- **The blurry patches on the Hills have a likely source.** `farmland` lays rough grass and scrub
  along the borders of fields and round the woods (`verge`, `rough_grass`). It mixes two flat
  colours with noise about as coarse as the tractor lines, and nothing finer. To be confirmed by
  switching it off.
- **Painted shadows are very faint.** In `farmland` the shade of hedges, woods and lone trees takes
  away at most 22 % of the sun.
- **Hills cast no long shadows.** `relief_sun` takes at most 12 steps of at most 0.25 eye heights,
  so it reaches about 3. Further out, slopes are shaded by their tilt, but no hill shades the valley
  behind it. At a low sun, the hour of murmurations, long shadows are among the strongest cues of a
  real landscape.
- **No picture is reused.** Every frame is worked out from nothing.
- **No tone mapping was found.** Bright snow and glare seem simply to be cut off at white.

## Plan

The budget is 16.7 ms a frame, and the views that need the most work are already over it. Rule for
every step: **the dearest views may not get slower at Medium, and at High by no more than 0.5 ms**,
or the step pays for itself elsewhere.

### Step 0. Measure (small, first)

1. Fix the views: the five screenshots, low over the Hills' woods, the Hills' lake, low in the
   Mountains' woods, the third lake, and the landing page. In summer and winter.
2. Time them with parts switched off one at a time: woods, trees, `relief_sun`, the darkening
   samples, lakes, clouds, birds. Nobody knows today exactly where the milliseconds go.
3. Note the detail Auto settles on in each view, as the screenshots do not show it.
4. Look for floating trunks on steep snow, and let it run for 20 minutes on the MacBook Air.

**Done when** there is a table of milliseconds per part and view.

### Step 1. Real trees in the woods (large, the biggest gain, the biggest risk)

**The Hills' woods.** Stand the baked trees in the woods in place of the domes, as `stand_hit` does
in the Mountains. The oaks, limes, maples, ashes and beeches are in the atlas already.

- Start with a prototype of one wood close to the eye, and time it before going on.
- Keep something under the crowns: domes, lower and darker, so that no ray falls through to bare ground.
- Further off, a pixel covers a whole crown. There the painting (`canopy`) needs crowns of mixed
  size, ragged edges and dark gaps, not pictures.
- The places must be baked at the start, as for the Mountains, where that saved 13–22 % in low views.
- **Stop if** the prototype costs more than 2 ms in the low woods view at High and no saving pays
  for it. Then only roughen the domes: more shapes, deeper gaps, leafy edges.

**The Mountains' trees.** Pictures reach 1.8 eye heights at Medium and 3 at High, except in winter,
when they go on much further. Try how far they can go in the other seasons, and give the painted
forest beyond them treetops and shade instead of even green.

**1b. Larch, a new kind for the Mountains** (medium). It grows among the spruce and pine, and is the one
conifer that turns gold in autumn and stands bare in winter, so it breaks up the even dark forest.

- Shape and colours from photographs in all four seasons, as for the other trees.
- It takes the last free place in the tree atlas (`TREE_KINDS` in `src/trees.ts`).
- The trees far off and the painted forest must turn gold and bare with it, in the same places, or
  the colour jumps where the pictures end.
- It does not depend on the Hills' woods, and can be done even if their prototype is stopped.

### Step 2. The blurry patches (small to medium)

- Give `rough_grass` two finer layers, down to blades close by, each faded by the pixel's footprint.
- Let its edge break up into tufts instead of fading out softly, and bring its colours nearer to the
  fields beside it.
- Do the same for the Mountains' meadows, rock and snow patches, whose borders are smooth curves.
- Find what makes the white, blocky notches above the Mountains' forest band. The cause is unknown.

### Step 3. Colours (small, almost free)

- Measure greens, rape yellow, ploughed soil and lake turquoise in aerial photographs, as was done
  for the bare trees, and bring the constants to them. Most will get greyer and darker.
- Vary the colour within a field and from crown to crown.
- Mend the grey blossom of orchards seen from above.
- Then a gentle roll-off for highlights, compared with the photographs in every season.

### Step 4. Shadows (medium)

1. **Darker shade beside woods and hedges.** Raise the 22 %, compared with photographs. Almost free.
2. **Shadows that touch their trees.** The lone trees' look detached from above.
3. **Long shadows from the hills.** Bake, for each point of the land, how high the hills' shadow
   reaches there, marching through the rough heights that are already in a texture (`bake_near`).
   Redo it only when the sun has moved a little, spread over several frames. It costs about one
   texture lookup a pixel. The rough heights are off by up to 0.065 eye heights, so it needs a
   margin or the exact heights. Trees and hedges keep `relief_sun`.
4. **Trees' feet.** A cheap dark spot at Medium, and sinking them by the slope if step 0 shows
   floating trunks.

### Step 5. Smaller gains in looks

| What | How | Watch for |
|---|---|---|
| Clouds | Less stretching, puffier edges, a shaded underside | Clouds are mirrored in lakes, so they cost twice |
| Birds | More light on their backs from above in sunshine | Against the sky they must stay dark |
| Lakes | 2 octaves of ripple with slopes both ways, and sun glints as on the sea | Shimmer far off |
| Sea | Break up the repeating ripples | The best view: compare before and after |
| Ranges and their foot | Less crumpled relief, a forest edge that thins out upward | All seasons |
| Haze | The same distance rule for near land, open country and ranges | Ranges were tuned by eye |
| Known faults | Thick reeds, ball-shaped mountain trees at Low, flat far orchards | See `new-landscape.md` |

### Paying for it (when step 0 or 1 shows the need)

**Reuse the previous frame.** Work out half of the land's pixels each frame and carry the others
over from the last one, moved to where the camera now looks. It might save a third or so of the
land's time, but that is a guess.

- In its favour: the land hardly moves, and birds are drawn separately on top, so they leave no trails.
- Against: Falcon 3D turns fast, and glints, rain, water and moving cloud shadows can smear.
- It needs a stored distance for each pixel, and one more render target.
- **Stop if** a prototype saves less than 20 % in the dear views, or smears when turning.

**A detail step between Medium and High.** Smaller and safe. The jump is large now, so a machine
that just misses High falls far.

## What not to do

- **Tree meshes, culling or indirect draws for the land.** Better trees in the woods can come from
  the pictures there are. Meshes would be a second renderer beside the one there is.
- **A lower devicePixelRatio for everything.** It blurs the birds, which are the point.
- **A rough first pass in 8×8 blocks.** Tried before: it gained 3–4 % in some views and cost
  10–16 % low over the Mountains.
- **Foam on the lakes, or a one-time shadow bake.** See above.

## Feasibility

| Step | Effort | Realism | Speed | Confidence |
|---|---|---|---|---|
| 0. Measure | Small | none | shows the way | High |
| 1. Real trees in the woods | Large | Very high | slower, by how much is unknown | Medium |
| 1b. Larch in the Mountains | Medium | Medium, high in autumn | about even | High |
| 2. Blurry patches | Small to medium | High | slightly slower | High |
| 3. Colours | Small | High | about even | High |
| 4. Shadows | Medium | High | about even | High |
| 5. Smaller gains | Medium | Medium | slightly slower | Medium |
| Reuse the previous frame | Large | none by itself | possibly much faster | Low |
| A step between Medium and High | Small to medium | Small | steadier | Medium |

Steps 2 to 4 are feasible at about the same frame rate, and would already change how the land looks.
Step 1 changes it most, but its views run at 31 to 38 fps today, so it may have to wait for the
savings above. If step 0 shows that the woods have no milliseconds to spare, do steps 2 to 4 first.

Every step must also compile in all ten shader versions, be timed old against new in turns, and be
looked at in Chrome and Firefox. None of this has been tried on a real phone yet, so phones should
get the new parts only after such a test.
