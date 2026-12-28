# Photorealism of the land: what is outstanding

As of 28 December 2026. What is finished is only summed up here; the plan as it was first written, Gemini's
assessments and the older timings are in this file's git history (up to commit 44c6205). How we compare with RDR2 and
UE5 is in [realism-comparison.md](realism-comparison.md), how the land is built in [new-landscape.md](new-landscape.md).

## Outstanding

Everything still open is in these lists, worst first within each part; the sections further down only give the details.
A new idea gets its line here too, at the place it deserves. Names like `k1` are the test views, explained at the end.

### Visibly wrong

1. **Birds** have no spots and no gloss. Every detail must come from photographs of the species.
2. **Between the vines** the ground is nearly plain green (Hills; h1). See "Ground still without fine detail" below, step 3.
3. **Stubble in autumn** has a grain that stands up, but no single stubs to be made out close by (Hills).
   Look at pictures first. Ground, step 4.
4. **The forest floor from the air** is soft between the trees (Mountains; m1). Ground, step 5.
5. **Falcon 3D's thermals** keep their own small painted clouds under the volumetric ones.
6. **The nearer of the far fields** could keep a little more grain. Ground, step 6.
7. **The edge of a field of rape** is a plain dark green strip with a slightly wavy lip, not single stems. See "Rape in flower
    and ripe wheat" below.
8. **Dark rings round the hilltops** in the Hills at Medium, seen straight down from 18 eye heights (about 1.7 km), like contour
    lines. Not at High, nor at Medium from 9 or lower. They were there before the volumetric clouds. Most likely nobody gets so high.

Done on 28 December 2026, and off the list:

- Water and sky go through the land's tone curve, and the sea fades into its haze as the land does: first its colour, then its light
  and dark. That holds for the lakes, the Sea, the Coast and the flat sea that stands in for the waves. Snow on a frozen lake keeps
  its shapes where it was plain white (w3w), the sun's path no longer burns out to flat yellow, cloud tops are no longer cut off at
  white, and the open sea is lighter. The land itself did not change. See "One curve for water and sky" below.

Done on 26 December 2026, and off the list:

- Grass and crops stand up against what is behind them, vines and the flowers near the eye have leaves and petals (k4).
  The green band in k4 was a row of vines.
- Green fields, meadows, orchard grass and the Mountains' clearings keep a fine grain at middle distance, where they were soft blots
  and sideways streaks (r3, k2, k7, m1); stubble and seedbeds have it too. At High it costs about
  0.1 ms, over an orchard 0.5 (k7); at Medium and Low about 0.1.
- Ploughed and sown fields have clods, furrows and drill rows, close by and from the air, where they were blurred brown blots and
  stripes (h1, p1, p4, k2 in autumn). At High it costs at most about 0.3 ms.
- Rape in flower has flower heads on green stems, dark gaps and dark green wheel tracks, stands taller and is a warmer yellow; ripe
  wheat is finer and more golden (e1 to e3, q3).
- Leaves right before the eye are sharp (k1), and a bush close by has no cut edge (n1).
- Hedges from above are closed (r3).
- The furthest hills are lighter; spruce slopes match the photographs.
- The ranges of the Mountains stand clear and bright across from the sun, with deep, dark gullies even at noon in summer; their
  sunlit snow there is white and glitters, in every season, and takes the sun's colour in the evening. Toward the sun they stay hazy. In summer the snow keeps to the summits and gullies, in winter rock shows through it. The
  lines like bedding are gone. The furthest and highest range looked like a great lump behind the peaks and is no longer drawn
  (op13, op9, op16, opw). In summer High is about 0.7 ms faster for it
  and Medium 0.1 to 0.6; in winter High is as fast as before. Under many clouds the ranges stay softer.
- Clouds have real volume in every weather and at every hour, at Medium and High: an overcast sky, rain and storm hang in lumps
  with paler gaps, the moon gives clouds silver rims, and the evening lights them from the side.
- Clouds by day are no longer blue.
- The ranges cast an evening shadow over the valley.
- The long loose shadows on snow at Low (k2w) are gone. They were a painted copy of the hedges' shadow that had come away
  from its hedge. Short bits are left beside some.
- The furthest orchard trees stand whole at Medium (k1).
- Mown meadows have no upright lines (r3).
- Spring in the Mountains is less pastel. It was the flowers seen from afar, not the snow.
- After a change to winter the land waits for the bare trees, 1.9 s in Firefox on a MacBook Air M4, and turns together
  with them, so thickets are not dotted in between.

What this cost, against commit 7205bcd at 1280×800: at High 0.1 to 0.7 ms (k4 +0.7, k2 and n1 +0.5, k1 +0.4, r3 and w3
+0.3, m1 +0.1), nearly all of it for the standing grass, so k4 is a little over the 0.5 allowed; at Medium up to 0.2
(r3), at Low nothing. Rape and wheat came later and are not in these figures; their cost is in their own section. The land's shader takes 31.3 s to build in Chrome with nothing cached, against 29.7.

### Too slow

1. **Low views at High miss 60 frames a second:** about 14 to 22 ms of GPU time, where 16.7 are allowed.
2. **The first load** in Firefox with nothing cached takes 29 to 33 s. Most of it is the land's shader (27 s of it in Chrome).
3. **Orchards and near leaves** cost more than the 0.5 ms allowed. Against commit 44c6205, at 1280×800: at High
   about 1.7 to 2.7 ms low in an orchard (k1), 0.9 at fly30 and 0.2 over an orchard (k7); at Medium about 0.5 in k1 and
   r3 and nothing in k7. Low got some 0.4 ms cheaper. Nearly all of what is left at High goes into the treetops that
   reach over the hedges. Not worth trying again, because they saved nothing reliable: surer borders and longer steps
   among the treetops.
4. **Low got dearer** in the Hills by 1.2 to 2.8 ms when trees and hedges were made to stand up. It takes some 4 to 7 ms.
5. **There is no step between Medium and High**, so a computer that just misses High falls far.
6. **The volumetric clouds cost 6 to 7 ms in one run** at 2560×1600, High, while the graphics chip ran at about half its speed.
   Not explained. Normally they add 0.3 to 0.8 ms there over land, and up to 1.8 in a sky full of clouds.
7. **They make Medium about 0.2 ms dearer** in its dearest views, which were to get no dearer at all.

### Not checked

- No phone and no weak computer was tried. Phones should get dear new parts, the volumetric clouds among them, only after a test.
- No whole game was played, nor one of Falcon 3D under the volumetric clouds.
- In flight: whether near leaves shimmer, and whether the clouds' shade moves with the clouds.
- Which level Auto settles on in each view, 2560×1280 at High, and a 20-minute run on the fanless MacBook Air.
- Ranges high enough to reach into the volumetric clouds, which now always lie behind the land.
- Meadows in the Mountains close by at Medium: there was no picture.
- Whether trunks float on steep snow.
- One of some 30 screenshots in Firefox, in winter, was all black. It did not come again in 137 more, nor in 3,951 frames
  checked one by one. Most likely the screenshot failed; that is not proved.

### If there is time to spare

A faint bloom round the sun and its glitter. It needs further full-screen passes.

## One curve for water and sky

Built on 28 December 2026 (`film_curve`, `on_film`, `eased`, `as_filmed`, `sea_in_air` in `src/shaders/birds.wgsl`, also used by
`sea.wgsl` and `coast.wgsl`).

- Water gets the land's exposure and curve (`as_filmed`). The sky gets the curve alone (`eased`): with the exposure too it would only
  be paler. What water mirrors is the sky before the curve, or it would go through it twice.
- Two simpler ways failed. A curve that keeps the hue made the sun's path at sunset red-orange and its glow flat. One for red, green
  and blue apart turned the blue sky teal. So the sky mixes the two, and what is far too bright pales altogether (`on_film`).
- The lakes' own colour was darkened to make up for the exposure they now get.

Timed against commit b6a8471 in both orders, at 1280×800, on a MacBook Air M4: nothing measurable over land and lakes (r3, m1, w3), at
High or Medium. Over the sea about 0.1 to 0.35 ms at High and 0.15 to 0.25 at Medium, whose dearest views are those of the land. The
chip kept changing between two speeds over the sea, so only times at the same speed were compared.

All ten shader versions compile in Chrome and Firefox. In Firefox the Sea, the Coast, the Hills, rain, and the Mountains in summer and
winter look as in Chrome, and FlockSim and Falcon 3D's start page show no errors. Not checked: a phone, a whole game, and Low by eye.

## Volumetric clouds

Asked for on 26 December 2026, and in the app since that day, in every weather and at every hour, in the 3D views and
Falcon 3D, at Medium and High (`src/clouds.ts`, `src/shaders/clouds.wgsl`). A test page draws them alone: `npm run dev`,
then `/clouds-test.html` (`src/clouds-test.ts`, `src/shaders/clouds-test.wgsl`; not in the published site).

**What to reach**, after the [Sky Pro demo](https://threejsskypro.com/), "Partly Cloudy": clouds with ragged, thin edges
the sky shows through, broad and flat below, lit through rather than on a surface, bright at the rim before the sun.
Photographs decide the colours (values below).

**Sky Pro itself cannot be used.** It needs three.js, which we do not have, and its
[licence](https://docs.threejsskypro.com/license.html) (3.2.1 and 3.2.2) forbids putting its source in a public repository
or an open-source project. The method is public knowledge and we write it ourselves.

**How**

1. Two small repeating 3D noise textures, worked out once at the start: a coarse one for the billows, a fine one that eats
   away the edges.
2. A layer of cloud with a base and a top. Where clouds stand still comes from `cloud_mass`, so each keeps its shadow on the land.
3. A pass of its own steps along the ray through that layer, and from each step a few more toward the sun: light fades with
   the cloud it has passed, scatters forward toward the eye, and several times over inside.
4. That pass is drawn small and joined to the frames before, as `steady.wgsl` does for the land, then laid behind the land
   and the birds. Sky Pro at High [sends rays](https://docs.threejsskypro.com/guide/tuning-performance.html) for only an
   eighth of the width and height each frame when the eye moves slowly, a quarter when it moves fast. Falcon 3D needs the second.
   Water mirrors a coarser version.
5. The shadow on the land is taken from the same clouds.
6. Low keeps cheap flat clouds, with softer edges.

**What the test page showed** (Chrome, MacBook Air M4, GPU time). Pictures at 1280×800 unless said.

| | Half covered | Many clouds | Among the clouds |
|---|---|---|---|
| New clouds, High (rays for a quarter of the width and height, joined at half size) | 0.9–1.3 ms | 0.9–1.9 ms | 0.8–1.4 ms |
| New clouds, Medium (rays for a sixth) | 0.7–1.6 ms | 1.2–1.5 ms | 0.7–0.8 ms |
| New clouds, High, 2560×1600 | 1.7 ms | 2.4 ms | – |

Today's clouds, found by leaving them out of the app, cost 0.1–0.85 ms at High and 0–0.5 at Medium. So the new ones are about
0.5 to 1.3 ms dearer in most views, over the 0.5 ms allowed: something has to be saved. The same view's time swings by up to
half from run to run; only a trial inside the app can tell for sure. Not yet tried: skipping rays the land hides (the page
skips only those that meet the ground before the clouds), working out the shade less often.

Tried:

- **Joining at full size**: no sharper than at half. Crispness comes from how steeply the cloud thickens.
- **Blue noise for the starts of the rays** (`?blue=1`): no nearer to a picture with very fine steps than plain noise, and about
  twice the flicker, whether the noise is moved about or stepped by the golden section. It is meant for pictures that smooth
  over neighbouring pixels; here frames are joined instead. Plain noise stays.
- **Steps 1.6 times as long** (`?stride=1.6`): about 13% off the time over three runs, within their swing, and grain on near cloud.
- **A regular pattern of starts, or long steps far off**: dots and hatching.
- **The sky baked for water to mirror** (`?bake=0` leaves it out): works. The whole sky with its clouds in a map of 384 by 128, a
  sixteenth renewed each frame, mirrored in the page's lakes. Its cost is too small to tell from the swing.
- **Firefox** on the same Mac: works and looks the same; 2.7 ms at 2560×1454, High.
- Turning and flying left no smears. Leaving today's clouds out does not make the land's shader compile sooner.

**In the app** (Chrome, MacBook Air M4, GPU time against commit b93a8d7, whose painted clouds they replace):

| | Sky, a few | Sky, many | h1 | m1 | sea | k4 |
|---|---|---|---|---|---|---|
| High, 1280×800 | +0.5 to 0.7 ms | +0.4 | +0.2 | −0.1 to +0.2 | +0.2 | +0.2 to 0.3 |
| Medium, 1280×800 | +0.1 to 0.3 | +0.6 to 0.7 | +0.2 to 0.3 | +0.2 | +0.1 | +0.2 to 0.3 |
| High, 2560×1600 | – | +1.5 to 1.8 | – | +0.2 | – | +0.3 to 0.8 |

So the dear views, those of the land, keep to the 0.5 ms allowed at 1280×800; the sky by itself goes over it, but is cheap to
draw. Medium was to get no dearer in its dearest views, and gets about 0.2 ms dearer. In one run at 2560×1600 the graphics
chip ran at about half its speed, and the clouds then cost 6 to 7 ms: not explained.

- They are drawn before the land, which lays them over its sky. Rays for sky that the land hid a frame ago are left out,
  which saves up to 0.2 ms. Sky that comes out from behind a tree takes its clouds from the water's map for a frame.
- The shade on the land comes from the same clouds, worked out every eighth frame.
- They compile after everything else and fade in over 1.5 s; the painted ones stand in until then.
- "Many" is drawn less full than the setting says, to keep blue between the clouds.
- Firefox: no errors, and the same look, in the 3D view and on Falcon 3D's start page.

**Overcast, rain, storm, night and dusk** (Chrome, MacBook Air M4, GPU time at 1280×800 against the painted clouds of commit
e01a0c3, all in the Hills but the last):

| | Overcast | Storm | Rain | Night, a few | Night, a few, toward the moon | Night, many, toward the moon | Dusk, a few | Rain at sea |
|---|---|---|---|---|---|---|---|---|
| High | +0.1 ms | +0.2 | +0.1 to 0.5 | +0.4 | +0.3 | +0.9 | +0.2 | −0.1 |
| Medium | +0.2 | +0.3 | +0.2 | +0.6 | +0.3 | +0.3 | 0 | −0.2 |

Many clouds round the moon go over the 0.5 ms allowed at High, and a few by night at Medium, on frames of 10 and 5 ms where the
dearest view, h1 by day, takes 18 and 8. h1 itself did not change.

- A closed sky is a different kind of cloud from the heaps: one deck without gaps, whose underside hangs low where there is much
  cloud over the place. Light comes down through it instead of from the sun, less where it is thick, so there are no rays toward the
  sun to pay for. In a storm it is darker and more ragged, with a bright strip left at the horizon.
- Under it the land has no cloud shadows, only slightly paler and darker places.
- By night the moon takes the sun's place, with fewer steps. Once the sun is down, the glow over the horizon lights the clouds.
- Compared with photographs from Wikimedia Commons of stratocumulus, nimbostratus, storms at sea and moonlit clouds, by eye; no
  values were measured.
- Firefox: no errors in rain, storm and moonlight, and no smears while turning; so too on Falcon 3D's start page. All six lands
  drew without errors at Low, Medium and High in Chrome.
- When timing, wait until both versions have faded in: until then both kinds of cloud are drawn, which reads up to 1 ms too dear.

**Open:** phones; a whole game of Falcon 3D, and its thermals' own small painted clouds under the new ones; ranges high enough to
reach into the clouds, which now always lie behind the land; the 6 to 7 ms above.

### Thin clouds, for Low and phones

Done: Low and phones draw the thin, flat clouds from before commit `f6e08c7` again, in every weather, with their shade on the
land. The heaped painted clouds are gone. Not done: the ragged edges, the hint of shade underneath, and heaped shapes in
heavier weather.

## Rules for every step

- The land stays one ray-marched shader; no second renderer is built. (A pass for the clouds is allowed: it draws no land.)
  The one exception is the open sea, a mesh of its own drawn over the sky (see [dynamic-sea.md](dynamic-sea.md)).
- At High no view gets more than 0.5 ms dearer, and at Medium the dearest views not at all, or the step pays for itself elsewhere.
- Time old against new in one page, in both orders: the second one reads up to 0.4 ms too dear, more on a hot chip.
  Other programs using the graphics chip make the figures useless.
- All ten shader versions must compile. Open the pages in real Firefox, not only in Chrome.
- Compare with photographs, not from memory.

## What is built

| Part | Now | In the code |
|---|---|---|
| Woods and trees | Baked pictures of twelve kinds of tree in four seasons, with separate leaves, boughs and needles, and leaves of their own close by; at Low too | `trees.ts`, `leaves_near` |
| Hedges, scrub, dwarf pine | Baked pictures, placed by a table that travels with the eye | `bake_shrubs`, `HEDGE_SUNK` |
| Orchards | Each tree stands and shades by its own picture | `fields_hit`, `orchard_sun`, `orchard_known` |
| Ground close up | Grass and crops that stand up near the eye; blades, clods, reeds, litter and moss, each faded out where finer than a pixel; wind in the grass | `grass_before`, `blades`, `gusts` |
| Fields | Patches of other colour, wheel tracks, balks, bales, fences, cattle paths | `patchwork` |
| Rock and shores | Ledges, joints and stones from two baked textures; shingle, reeds, a lake bed that fades with depth | `rock.ts`, `shingle`, `bed_shows` |
| Light and air | One tone curve for land, water and sky, a haze that takes the colour first, long shadows of the hills, eyes that get used to a wood's shade | `as_filmed`, `eased`, `through_air`, `sea_in_air`, `hill_sun`, `eye_in_wood` |
| Clouds | At Medium and High layers with real volume, whose shade falls on the land; at Low and on phones thin flat clouds | `clouds.ts`, `clouds.wgsl`; `clouds_in`, `painted_shade` |
| Speed | At Medium and High the Hills and Mountains are drawn smaller and joined to the frame before; birds are drawn over them at full size | `steady.wgsl` |

## Colours still to be reached

sRGB means over patches of photographs from Wikimedia Commons. Few pictures, each with its own light and camera.

| What | Photographs | Ours |
|---|---|---|
| Furthest hills | 153,165,190 · 155,171,180 | 128,160,180 (r3) |
| Ranges, toward the sun | 115,145,186 | 102,127,152 with some sky (m1) |
| Clouds, shaded base · middle · sunlit top | 85,92,98 · 124,141,157 · 197,197,197 and paler | 143,163,181 · 179,189,200 · 190,198,206 (r3) |
| Open sea by day | 17,104,168 near; 104,129,151 from the air | 33,77,113 near, 68,109,147 far off; 41,83,118 from the air |
| Turquoise lakes | 78,140,161 (Oeschinen) · 16,130,171 (Moiry) | 84,145,166 (w3) · 80,141,163 (op13) |

Measured on 28 December 2026, the ranges two days before. The clouds' tops and the lakes now fit; the clouds' bases and middles are
still too light, and the open sea is too dark. Spruce slopes (50,67,51 for 47,67,46), fields, woods in leaf and autumn
larches fit their photographs and are not listed.

## What not to do

- **Tree meshes, culling or indirect draws for the land.** It has no meshes; the cost is pixels times steps along the ray.
- **A lower resolution for everything.** It blurs the birds. The land alone is drawn smaller already.
- **A rough first pass in blocks of 8×8 pixels.** Tried: it gained 3–4 % in some views and cost 10–16 % low over the Mountains.
- **Bare twigs drawn like the near leaves.** Tried: loose bits and hatching.
- **SSAO, GTAO or screen-space reflections.** They need a depth picture; the ray already knows what stands near and what is mirrored.
- **ACES tone mapping.** It darkens shadows that are too dark already.
- **Triplanar textures.** Nothing tiles: the ground is worked out from noise.
- **Foam on small lakes.** They have next to none.

## Rape in flower and ripe wheat

Built on 26 December 2026 (`crop_tint`, `crop_heads`, `crop_plants`, `field_work` in `src/shaders/birds.wgsl`), after photographs from
Wikimedia Commons:

1. **From the air:** a fine speckle of light heads and dark gaps, drawn out along the line of sight so that it stays round on the
   screen. Wheel tracks are kept further off, dark green in rape, brown in wheat.
2. **Close by:** rows of plants with ragged flower heads on green stems, dark between; from straight above, round heads.
3. **Height:** rape stands some 1.3 m tall (`RAPE_TALL`; [1 to 1.6 m](https://ahdb.org.uk/knowledge-library/stem-elongation-and-flowering-in-oilseed-rape-gs3-gs6) in truth), with a green side at the field's edge.
4. **Colour:** a redder yellow, and a more golden wheat (`CROPS`, `SPRING_CROPS`).

| | Before | Now | Photographs |
|---|---|---|---|
| Rape, red over green | 0.95–1.01 | 1.06–1.09 | 1.06–1.18 |
| Wheat, red over green | 1.04 | 1.14 | 1.17–1.4 |
| Fine contrast, rape near, e1 | 0.029 | 0.053 | 0.15 |
| Fine contrast, rape near, e3 | 0.038 | 0.051 | 0.15 |
| Fine contrast, rape further off, e3 | 0.009 | 0.012 | 0.06–0.10 |
| Fine contrast, wheat, q3 | 0.042 | 0.061 | not measured |

Fine contrast is how much brightness changes within one or two pixels, as a share of the mean; the photographs are from a drone.
Cameras sharpen, and height and lens differ, so it shows the direction, not a target. Measured just before the last small changes to the grain.

**Cost** at 1280×800, against the same tree without it, on a busy computer where single runs differ by up to 0.7 ms: at High about
0.2 ms at e1 and e2, nothing measurable at e3 and q3; at Medium under 0.1; at Low under 0.1 (e1 and q3 only).

**Still open:** far off, the fields stay softer than in photographs, and a neighbouring field of rape is plain yellow; the field's edge is a
plain dark strip. Wheat beside a road looks right; rape beside a road was not looked at. In summer rape flowers here for the look of it; in
truth it does so in April and May.

Photographs, by page number on Commons. Rape: 190988028, 169038693, 89570400 (from the air), 32245042, 157371985, 175809735, 83032803
(close by), 93453045 (the edge). Ripe wheat: 119578793, 119578799, 13589388, 57518268.

## Ground still without fine detail

Looked over on 26 December 2026 in the shader and in pictures already saved at High, some of them older than the change to the crops.
Steps 1 and 2 are done and compared with photographs. The Sea has no fields.

**To do**, worth most first:

1. **Green fields, meadows and clearings at middle distance: done** (26 December 2026), see below.
2. **Bare soil from the air: done** (26 December 2026), see below.
3. **Between the vines:** the strips are nearly plain green (h1). `field_work` leaves vineyards out, and `grown_tall` lets nothing stand there.
4. **Stubble in autumn:** swaths, straw and, from step 1, a grain that stands up further off; but close by no
   single stubs. Look at pictures first.
5. **The forest floor in the Mountains from the air:** soft between the trees (m1). Needles, moss and twigs show only close by.
6. **The nearer of the far fields** could keep a little more grain. Far off, photographs lose it too, so this comes last.

Before each step, compare with photographs of that kind of ground, and time it at r3, k2, k7, k4 and m1, at High and Medium.

**How step 1 was done.** The grain of rape and ripe wheat, drawn out along the line of sight so that it stays round on the screen
(`stood_grain`), now also tints grass and young corn (`turf_tint`), and more faintly stubble and seedbeds (`stubbly`). It takes over
gradually where the grain that lies flat on the ground would turn into streaks (`past_sward`), and `sward` ends a little sooner, which
pays for part of it. Low has it too (`close_ground`). Winter is unchanged.

Fine contrast, in % of the brightness, and streaks (1 is round, 2 twice as wide as high), at High:

| Where | Before | Now |
|---|---|---|
| r3, the meadow's far end | 2.1, streaks 2.5 | 4.4, streaks 1.35 |
| r3, its middle | 2.5, streaks 1.6 | 5.0, streaks 1.25 |
| r3, the hill behind | 1.3, streaks 2.1 | 4.6, streaks 1.5 |
| k2, the meadow's far end | 1.8, streaks 1.5 | 4.6, streaks 1.2 |

Photographs of meadows have 5 to 13, with streaks of 0.9 to 1.5 (a rough mountain pasture up to 36), so ours is still at the soft end:
[Port Meadow](https://commons.wikimedia.org/w/index.php?search=geograph+3845653),
[Saxlingham Green](https://commons.wikimedia.org/w/index.php?search=geograph+3077997),
[Schönwald](https://commons.wikimedia.org/wiki/File:Sch%C3%B6nwald_im_Schwarzwald,_Escheckstra%C3%9Fe_--_2025_--_0150.jpg).
More of it looked like dark speckles in the clearings, and showed where the near grass ends.

Timed against commit b537423 in both orders, at 1280×800: at High some 0.5 ms dearer over an orchard (k7), 0.3 low over crops (k4) and
0.1 or less elsewhere; at Medium about 0.1, in k7 0.15, though its dearest views were to get no dearer; at Low about 0.1. What is left: the nearest band of a meadow is still a little softer than its middle (r3), and whether the grain is calm in
flight was judged only from pictures of a slow turn in Firefox.

**How step 2 was done.** Close by, ploughed and sown soil has clods in several sizes, each with a side to the sun (`field_work`). Further
off they give way (`past_soil`) to the standing grain of step 1, with furrows or drill rows and the passes of the machine laid over it
(`soil_tint`). Each kind of line fades by the pixel's width measured across the rows, so rows are seen further along than across.
At Low, which draws fewer pixels, they fade sooner (`drawn_coarser`); without that the drill rows beat into false rings. Grass and blades no longer
stand on bare soil, and wheel tracks there are brown, not blue. Under snow nothing changed. On the way a crease went that ran dead straight over
the ground in every land with noise from the table: its last cell did not join its first (`bake_noise`).

Fine contrast at High, over 5 and 13 pixels, in % of the brightness:

| Where | Before | Now |
|---|---|---|
| p1, ploughed, near | 4 and 8 | 6 and 15 |
| p1, ploughed, the hill's top | 9 and 10, streaks 4.8 | 12 and 18, streaks 2.1 |
| p1 in spring, just sown, near | 4 and 6 | 5 and 10 |
| p1 in spring, just sown, the hill's top | 3 and 5 | 7 and 12 |
| h1, just sown, from the air | 3 and 5 | 5 and 8 |
| h1 in summer, ploughed, from the air | 4 and 6 | 8 and 12 |

Photographs from Wikimedia Commons: ploughed 16 to 20 and 20 to 26
([Millroad](https://commons.wikimedia.org/wiki/File:Ploughed_furrowed_field_near_Millroad_-_geograph.org.uk_-_1239495.jpg),
[Kate's Cross Roads](https://commons.wikimedia.org/wiki/File:Furrowed_ploughed_field_by_Kate%27s_Cross_Roads_-_geograph.org.uk_-_1239322.jpg)),
with deep furrows or from straight above 30 to 41 and 32 to 45
([deep furrows](https://commons.wikimedia.org/wiki/File:Ploughed_field_with_deep_furrows_-_geograph.org.uk_-_8413535.jpg),
[Zadobrova](https://commons.wikimedia.org/wiki/File:Tractor_New_Holland_T6.165_plowing_(Zadobrova,_Ljubljana).jpg));
harrowed or drilled 9 to 35 and 9 to 41
([989551](https://commons.wikimedia.org/wiki/File:Harrowed_field_-_geograph.org.uk_-_989551.jpg),
[549883](https://commons.wikimedia.org/wiki/File:Harrowed_field_-_geograph.org.uk_-_549883.jpg),
[1474310](https://commons.wikimedia.org/wiki/File:Large_drilled_field_-_geograph.org.uk_-_1474310.jpg)); from high up only 2 to 5
([Surfleet Fen](https://commons.wikimedia.org/wiki/File:Envelope_pattern_ploughed_field_on_Surfleet_Fen,_aerial_2020_(2)_-_geograph.org.uk_-_6427413.jpg)).
So ours is still softer than photographs taken from the ground.

Timed against commit 5383c4b in both orders, at 1280×800: at High up to 0.3 ms dearer (k2 in autumn; h1 and k7 0.2 or less) and some 0.3
cheaper over ploughed land (p1, p4); at Medium about 0.1 in k7, which was to get no dearer, and nothing measurable elsewhere; at Low up to 0.2.
What is left: in p4 a band of finer clods shows where the ground turns away from the eye, and whether the soil is calm
in flight was judged only from pictures of a slow turn in Firefox.

## The test views

All at 1280×800, one o'clock, without birds. Lengths are in eye heights of the start (1 is about 95 m).

| View | Land, season | Place (east, north, height) | Compass | Pitch | Shows |
|---|---|---|---|---|---|
| k1 | Hills, summer | 0, 0, 0.45 | 90 | −22 | in an orchard |
| k2 | Hills, summer | 12, 10, 0.5 | 250 | −22 | the same place as k2w, in leaf |
| k2w | Hills, winter | 12, 10, 0.5 | 250 | −22 | hedges and thickets on snow |
| k4 | Hills, summer | 6, 4, 0.4 | 200 | −22 | low over crops |
| e1 | Hills, summer | 13.8, −2.6, 0.62 | 0 | −18 | right over a field of rape |
| e2 | Hills, summer | 13.8, −2.6, 0.7 | 0 | −18 | the same from higher up |
| e3 | Hills, summer | 13.8, −2.6, 0.85 | 0 | −18 | the same, further off |
| q3 | Hills, summer | 18, −5, 0.3 | 0 | −15 | low over ripe wheat |
| k7 | Hills, summer | 0, 0, 0.8 | 60 | −30 | over an orchard |
| h1 | Hills, spring | 0, 0, 1.6 | 90 | −25 | over a vineyard and a field just sown |
| r3 | Hills, summer | 12, 10, 0.35 | 250 | −5 | meadows and hedges |
| n1 | Mountains, summer | 6, −8, 0.4 | 200 | −4 | bushes close by |
| w3 | Mountains, summer | −6.8, −14.5, 0.25 | −27 | −14 | low over the Mountains |
| m1 | Mountains, summer | 0, 0, 1.2 | 0 | −12 | over the forest |
| op13, op9, op16 | Mountains, summer, across from the sun at 13, 9 and 16:30 | 0, 0, 1.2 | 233, 286, 187 | 4 | the ranges |
| opw | Mountains, winter, 13 h | 0, 0, 1.2 | 233 | 4 | the ranges |
| p1 | Hills, summer | 2.5, 0, 0.5 | 90 | −18 | low over ploughed land; in spring just sown |
| p4 | Hills, summer | 2.5, 0, 0.5 | 180 | −18 | the same, along the furrows |
