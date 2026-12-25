# Photorealism of the land: what is outstanding

As of 26 December 2026. What is finished is only summed up here; the plan as it was first written, Gemini's
assessments and the older timings are in this file's git history (up to commit 44c6205). How we compare with RDR2 and
UE5 is in [realism-comparison.md](realism-comparison.md), how the land is built in [new-landscape.md](new-landscape.md).

## Outstanding

Worst first within each part. Names like `k1` are the test views, explained at the end.

### Visibly wrong

1. **Water and sky** keep their own light; the common tone curve and haze are for the land only.
2. **Birds** have no spots and no gloss. Every detail must come from photographs of the species.
3. **The ranges of the Mountains** are still a little bluer and darker than in photographs (values below), and the nearer
   grey one keeps faint lines like bedding (m1).
4. **The clouds' shade on the land** fits the nearest row of clouds, the row behind less well.

Done on 26 December 2026, and off the list:

- Grass and crops stand up against what is behind them, vines and the flowers near the eye have leaves and petals (k4).
  The green band in k4 was a row of vines.
- Leaves right before the eye are sharp (k1), and a bush close by has no cut edge (n1).
- Hedges from above are closed (r3).
- The furthest hills and ranges are lighter; spruce slopes match the photographs.
- Clouds by day are grey in their shade and white in the sun, no longer blue.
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
(r3), at Low nothing. The land's shader takes 31.3 s to build in Chrome with nothing cached, against 29.7.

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

### Not checked

- No phone and no weak computer was tried, and no whole game played. Phones should get dear new parts only after a test.
- In flight: whether near leaves shimmer, and whether the clouds' shade moves with the clouds.
- Which level Auto settles on in each view, 2560×1280 at High, and a 20-minute run on the fanless MacBook Air.
- Whether trunks float on steep snow.
- One of some 30 screenshots in Firefox, in winter, was all black. It did not come again in 137 more, nor in 3,951 frames
  checked one by one. Most likely the screenshot failed; that is not proved.

### If there is time to spare

A faint bloom round the sun and its glitter. It needs further full-screen passes.

## Rules for every step

- The land stays one ray-marched shader; no second renderer is built.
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
| Light and air | One tone curve and one haze for the land, long shadows of the hills, eyes that get used to a wood's shade | `as_filmed`, `through_air`, `hill_sun`, `eye_in_wood` |
| Clouds | Separate lit heaps, whose shade falls on the land | `cloud_heaps`, `cloud_mass` |
| Speed | At Medium and High the Hills and Mountains are drawn smaller and joined to the frame before; birds are drawn over them at full size | `steady.wgsl` |

## Colours still to be reached

sRGB means over patches of photographs from Wikimedia Commons. Few pictures, each with its own light and camera.

| What | Photographs | Ours |
|---|---|---|
| Furthest hills | 153,165,190 · 155,171,180 | 125,160,185 (r3) |
| Ranges | the same | 118,141,164 the far one, 108,134,158 the grey one (m1) |
| Clouds, shaded base · middle · sunlit top | 85,92,98 · 124,141,157 · 197,197,197 and paler | 135,148,158 · 197,205,208 · 245,251,252 (r3) |
| Open sea by day | 17,104,168 near; 104,129,151 from the air | 31,82,124 |
| Turquoise lakes | 78,140,161 (Oeschinen) · 16,130,171 (Moiry) | 59,146,149 |

Hills, ranges and clouds were measured on 26 December 2026, sea and lakes before the last changes to light and haze, so
measure those again before setting anything. Spruce slopes (50,67,51 for 47,67,46), fields, woods in leaf and autumn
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

## The test views

All at 1280×800, one o'clock, without birds. Lengths are in eye heights of the start (1 is about 95 m).

| View | Land, season | Place (east, north, height) | Compass | Pitch | Shows |
|---|---|---|---|---|---|
| k1 | Hills, summer | 0, 0, 0.45 | 90 | −22 | in an orchard |
| k2 | Hills, summer | 12, 10, 0.5 | 250 | −22 | the same place as k2w, in leaf |
| k2w | Hills, winter | 12, 10, 0.5 | 250 | −22 | hedges and thickets on snow |
| k4 | Hills, summer | 6, 4, 0.4 | 200 | −22 | low over crops |
| r3 | Hills, summer | 12, 10, 0.35 | 250 | −5 | meadows and hedges |
| n1 | Mountains, summer | 6, −8, 0.4 | 200 | −4 | bushes close by |
| w3 | Mountains, summer | −6.8, −14.5, 0.25 | −27 | −14 | low over the Mountains |
| m1 | Mountains, summer | 0, 0, 1.2 | 0 | −12 | over the forest |
