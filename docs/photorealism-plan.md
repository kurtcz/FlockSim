# More photorealism at the same frame rate: Gemini's assessment, checked

Gemini was asked what FlockSim needs to look more real without losing frames. This compares its
answer with the code as of 8ca66c8 (24 December 2026) and turns what holds up into a plan.

**How far to trust this.** The code, the older timings in `docs/` and five screenshots of the game
were looked at. Nothing was timed or compiled for this document. Gains and efforts below are
estimates unless a timing is quoted, and the scores are one judgement by eye. Line numbers are left
out, as the shader changes daily: names in code are in `src/shaders/birds.wgsl` unless another file
is named.

## Where it stands (25 December 2026)

Done on the branch `land-photorealism`: step 0 in part, and steps 1 to 5, with what is left in the
table below. The rest of this document is the plan as
it was written before; where the two differ, this section holds.

| Step | Done | Left |
|---|---|---|
| 0. Measure | GPU time per part in ten views, at High and Medium | Auto's level, 2560×1280, floating trunks, the 20-minute run |
| 1. Trees in the woods | The Hills' woods are the baked trees, over a low, dark floor; the Mountains' pictures stand further out, with treetops and shade in the painted forest beyond | Bare far crowns in winter are flat grey |
| 1b. Larch | A twelfth kind of tree, from photographs in all four seasons; gold patches in the ranges' forests in autumn | |
| 2. Blurry patches | Finer layers and tufts in `rough_grass`, ragged edges in the Mountains, the notches gone. In the Hills, hedges and scrub of separate bushes, and wheel tracks, swaths and furrows in the fields. Then grass, corn, shrubs and dwarf pine in detail (below) | |
| 3. Colours | Fields, woods and lakes set after photographs, blossom, a roll-off for highlights | |
| 4. Shadows | Darker shade beside woods and hedges, the hills' long shadows (`hill_sun`), dark spots at trees' feet at Medium, dappled shade under an orchard's trees | The ranges' own evening shadow over the valley |
| 5. Smaller gains | Heaped clouds, birds' backs, ripples and glints on lakes, bluer sea in wave groups, treetops on the ranges, more haze over the Hills | |
| The savings | Earlier frames reused, and a smaller picture enlarged (step 7 of the later list, below) | No step between Medium and High |

### Where the milliseconds went before

GPU time of a frame without birds, 1280×800, in Chrome on a MacBook Air M4 on battery with other
programs open: the whole, then what switching one part off changes. 16 frames each, so at High a
difference under 1 to 3 ms means nothing. The views: `h` Hills, `m` Mountains, `home` the landing page.

| View | High | relief | woods | tree pictures | `relief_sun` | Medium | relief | woods | tree pictures | `relief_sun` |
|---|---|---|---|---|---|---|---|---|---|---|
| home | 28.3 | -19.6 | -5.1 | +1.4 | -1.4 | 8.3 | -4.8 | -2.0 | -0.3 | +0.4 |
| h1, spring from above | 35.0 | -19.2 | -0.8 | -4.0 | -2.8 | 8.0 | -2.9 | -0.2 | -0.2 | -0.9 |
| h2, over a wood, winter | 49.2 | -33.3 | -7.9 | +2.1 | -6.0 | 21.1 | -12.8 | -4.2 | 0 | -1.7 |
| h3, over a wood, autumn | 43.9 | -29.3 | -8.7 | +0.1 | -6.2 | 10.7 | -5.6 | -1.8 | -0.4 | -1.2 |
| h4, low in a wood | 47.1 | -35.1 | -5.1 | -1.1 | -3.7 | 11.3 | -6.9 | -1.6 | -0.1 | -1.1 |
| h5, at a wood's edge | 27.1 | -13.3 | -2.4 | -0.7 | -1.4 | 7.4 | -3.2 | -0.9 | -0.4 | -0.5 |
| m1 | 36.2 | -17.4 | +2.8 | -1.9 | -5.5 | 10.8 | -4.5 | -0.1 | -0.1 | -1.5 |
| m2, low | 22.1 | -6.3 | -0.1 | +0.9 | -1.8 | 6.7 | -1.7 | +0.2 | -0.3 | -0.5 |
| m3, autumn | 27.5 | -11.2 | +0.6 | -3.2 | -3.3 | 7.4 | -2.1 | +0.1 | -0.2 | -0.9 |
| sea | 2.9 | 0 | 0 | +0.1 | 0 | 2.3 | 0 | +0.1 | +0.1 | 0 |

The march through the relief is by far the dearest part. The darkening samples (`ao`) cost 1 to 7 ms
at High, clouds nothing that could be told from noise; both were timed in the first five views only.
The pictures of trees are nearly free, which is why real trees in the woods made them cheaper.

### Old against new

Both versions in one page, frame about; median of the differences over 30 to 60 frames.

| View | High, old | change | Medium, old | change |
|---|---|---|---|---|
| h2, over a wood, winter | 42.8 | -18.6 | 13.9 | -6.0 |
| h4, low in a wood | 51.2 | -18.6 | 12.4 | -3.3 |
| h3, over a wood, autumn | 41.9 | -24.8 | 9.4 | -3.8 |
| home | 23.0 | -10.1 | 6.9 | -0.7 |
| h7, over the hills | 28.5 | -5.8 | 7.3 | -0.5 |
| h5, at a wood's edge | 22.7 | -4.5 | 6.9 | -1.6 |
| h1, spring from above | 27.6 | +0.9 | 6.8 | +0.6 |
| h6, open fields, low | 32.7 | +2.8 | 6.4 | +0.7 |
| m1 | 32.5 | -0.1 | 10.7 | +0.1 |
| m2, low | 17.0 | +0.5 | 6.3 | +0.1 |
| m3, autumn | 22.1 | +0.1 | 6.5 | +0.1 |
| sea | 2.6 | 0 | 2.1 | 0 |

Repeats differ by a few ms at High: in an earlier run h2 fell from 69.5 by 37.5, and m3 rose by 1.6 once and 0.1 the next time.

- **The dearest views got much cheaper**, as the marched domes are gone near the eye.
- **Open fields with no wood close by got dearer**, by about 0.5 ms at Medium. At High the view h6 lost
  1.5 to 3 ms (one run said 5). The search for trees in the woods costs that much in its first few
  rows, even where it finds none; neither a shorter reach nor an earlier stop helped. It is not
  one of the dearest views, so it keeps to the rule below, but it is the first place to save.
- **The first load is as long as before**: 40 to 41 s in Firefox, both versions, with nothing cached.

After steps 1 to 5, in the last runs on the same Mac (slower in most of them than in the table
above, so compare within a row only; ml and the sea were timed before the last change to the haze):

| View | High, old | change | Medium, old | change |
|---|---|---|---|---|
| h2, over a wood, winter | 46.1 | -21.7 | 12.2 | -4.0 |
| h4, low in a wood | 44.4 | -19.3 | 9.7 | -2.3 |
| h3, over a wood, autumn | 48.3 | -28.2 | | |
| h1, spring from above | 36.7 | -0.9 | 6.9 | +0.7 |
| h6, open fields, low | 35.4 | +1.4 | | |
| m1 | 38.1 | -0.9 | 10.2 | +1.0 |
| m1 in winter | 40.9 | +0.8 | | |
| m4, forest and alp | 26.2 | +3.0 | 4.8 | +1.1 |
| mh, the Mountains' landing page | 24.1 | +2.5 | 5.9 | +2.4 |
| m5 | 27.2 | +0.1 | | |
| ml, a lake | 18.8 | +1.7 | 6.1 | +0.8 |
| sea | 6.1 | +0.7 | 3.9 | +0.9 |

- **The Mountains and the sea got dearer**, by 1 to 3 ms in the middling views. m1 in winter, m4, mh,
  ml and h6 are over the 0.5 ms allowed at High, and at Medium m1 is dearer too. Only the Hills' woods
  paid for it. First places to save: how far the Mountains' tree pictures reach at Medium
  (`trees_reach`), and the clouds' steps (`CLOUD_STEPS`).
- **The first load** in Firefox with nothing cached: Falcon 3D 43 s, the old version 40 s, one run each.

### Hedges, scrub and fields close up

Added after the steps above, for the Hills only. The old version here is the one after steps 1 to 5.
Change in ms, frame about; `k` are new views, low beside hedges and scrub.

| View | High | Medium |
|---|---|---|
| home | -0.2 | |
| h1, spring from above | +0.5 | +0.3 |
| h2, over a wood, winter | | +0.4 |
| h4, low in a wood | | +0.2 |
| h6, open fields, low | +1.2 | +0.3 |
| k2 | +2.5 | +0.6 |
| k3 | +1.7 | |
| k5 | +2.9 | +1.4 |
| k6 | +3.2 | +0.6 |
| k8 | +1.4 | |

The old frames took 19 ms (home) and 36 to 49 ms (the rest) at High, and 8.5 to 13.4 ms at Medium.
**This is over the 0.5 ms allowed at High wherever hedges are near.** Reading the height of the
bushes from a table took away most of the work; what is left is mostly the uneven shape itself, which
rays need more steps to pass. The Mountains were timed too: differences changed sign when the order was
swapped, so they are noise, and pictures of eight levels were the same but for 14 to 133 pixels of a million.

### Leaves, grass, shrubs and dappled shade

Added last, as the meadows were flat, the shrubs had no detail and the trees were lumps that let no light
through. Done in this order, each timed before the next:

- **Broadleaf trees** (spruce, pine and larch came later, as step 1 below): crowns of separate sprays of leaves with gaps, light through them, and a finer atlas near the eye
  (`TREE_FINE`, about 226 MB, at Medium and High, in leaf, not on phones; the other takes about 77 MB).
- **Grass and corn:** blades, tufts, flowers and ears in relief.
- **Shrubs:** hedges, scrub, lone bushes and dwarf pine are baked pictures too, four new kinds. Where each stands
  comes from a table that travels with the eye (`bake_shrubs`).
- **Shade:** an orchard's tree shades the ground by its own picture as the sun sees it (`orchard_sun`), soft and with
  gaps. The shade of hedges is flecked near the eye, and bare ones let more light through.

Change in ms for all four together, against the version before them; in brackets the old version against itself.

| View | High, old | change | Medium, old | change |
|---|---|---|---|---|
| k1, in an orchard | 26.2 | +0.2 (+0.2) | 7.3 | 0.0 (0.0) |
| k7, over an orchard | 34.8 | +0.6 (0.0) | 10.4 | +0.5 (0.0) |
| k2, hedges | 28.6 | -1.8 (0.0) | 7.9 | -0.3 (0.0) |
| m4, forest and alp | | +0.7 (+0.3) | 5.8 | +0.5 (+0.1) |

m4 at High was timed before the shade. k7, and m4 at both levels, are at or a little over the 0.5 ms allowed; the hedges are cheaper
than they were, which pays back part of the table above. In Firefox, 60 frames a second in the Hills and the
Mountains, no frame over 18 ms while the seasons changed or riding a bird. The first load with nothing cached:
47 s, the old version 45 s, one run each.

### What turned out

- **The blurry patches** were `rough_grass` on the verges, as guessed.
- **The white notches** came from a snowline with a nearly hard edge, moved in steps by the gullies.
- **"Stop if it costs more than 2 ms"** in step 1 never came up: the low woods view at High fell by about 20 ms.
- **Skipping is what makes it affordable.** For each place without a tree, the bake also stores how
  far off the nearest wood is, and the walk jumps that far.

### Colours measured

sRGB means over patches of aerial photographs from Wikimedia Commons, mostly drone pictures of
Westphalia and the Tauber valley in Germany. Few pictures, and each with its own light and camera.

| What | Photographs | Before |
|---|---|---|
| Rape | 214,198,6 · 234,207,30 · 169,177,71 in haze | 242,245,66 |
| Ploughed soil | 138,118,96 · 120,109,86 · 111,95,83 | 153,139,111 |
| Stubble, ripe corn | 192,163,117 · 220,189,134 | 153,155,80 |
| Grass | 116,144,66 · 98,134,99 · 115,127,49 | 140,195,107 |
| Wheat, green | 114,133,71 | 111,156,85 |
| Autumn-sown corn | 124,159,10 · 125,143,35 | 65,106,52 |
| Summer woods | 55,76,41 · 46,66,36 · 42,47,39 · 72,72,63 | 34,61,23 |
| Autumn wood | 130,85,29 | not measured |
| Hedge | 38,72,23 | not measured |

A tree's shade on soil had about 28 % of the brightness beside it, in one photograph.

More, from the later steps (tenth, middle and brightest values where there are three):

| What | Photographs | Ours now |
|---|---|---|
| Open sea by day | 17,104,168 near; 104,129,151 from the air | 31,82,124 |
| Clouds, shaded base to sunlit top | 85,92,98 · 124,141,157 · 197,197,197 and paler | 129,178,227 · 183,220,251 · 207,244,254, blue sky in the gaps included: too pale and too blue |
| Furthest hills | 153,165,190 · 155,171,180 | 85,125,136, a strip that takes in nearer hills too: still too dark |
| Turquoise lakes | 78,140,161 (Oeschinen) · 16,130,171 (Moiry) | 59,146,149 |
| Larch wood in autumn | 141,122,45 | set after it |
| Spruce slope | 47,67,46 | 22,34,19 in m1, at the foot of the picture: too dark |

### Against photographs, by eye

- **Closest:** the lakes, the sea at noon, autumn larches, clouds at sunset.
- **Clouds:** separate heaps with grey bases and pale edges, as in the photographs, but softer, and
  without their crisp cauliflower tops. A first try with flat dark bases looked like melted wax.
- **Birds:** dark against the sky, as starlings are in photographs, and brown-grey from above. They
  have no spots and no gloss.
- **Hills, close up:** hedges are now rows of separate round bushes of uneven height, as in "Fields and
  hedgerows near Kensworth" (Geograph, on Wikimedia Commons); before, they were smooth walls. Fields have pairs of wheel tracks, swaths and furrows with
  clods, after aerial and ground pictures there of tramlines, stubble and ploughed land. Hedges are now rows
  of separate leafy crowns, whitish in spring, and tree shadows are soft with their shape kept, as in the same pictures.
  This was judged by eye; no colour was measured again.
- **Mountains:** forest in m1 is darker than in the photographs, spring snow patches look pastel.
- **The hills' long shadows** are right but small, as the hills are gentle.

### What still needs fixing

Found by looking at some twenty views at High, 1280×800. Worst first.

Items 1–16 are the first list, kept in their order; what is left of each stands under "Left".

1. Mended in step 1 below: spruces, pines and larches have separate boughs and needles, and the nearest have single needles
   where the picture runs out. At Low they are the same trees now. Left: leaves and crowns right before the eye are blurred
   (r8, k1), and a bush close by can end in a hard edge (n1).
2. Mostly mended below: just above the ground there are stalks and blades instead of flat ovals. Left: a crop seen edge-on
   in the middle distance is a streaky green band (k4), and flowers there are plain discs.
3. Mostly mended below: grass has blades near the eye, which bend and overlap. Left: they are drawn on the ground, so they do
   not stand up against what is behind them, nor move in the wind.
4. Mostly mended below: hedges go up and down, and the step at a square of the grid is gone. Left: from the side they are
   rows of rounded bushes, like stacked plates at Medium and Low (r3).
5. Mended below: the see-through discs beside bushes, the dark rounds at the feet of the Mountains' trees in winter, and
   the sharp edge where a mountain wood's floor met the grass (r7, m5).
6. Mended below: low inside a wood (h4) it is light and green, its floor has detail, trunks are no longer ribbed, and large
   blurred leaves no longer hang before an eye inside a crown.
7. Mostly mended in step 5 and below: rock has ledges, joints and loose stones, and the furthest ranges have relief.
   Left: the nearer grey range shows lines like bedding.
8. Mended in step 6: clouds are lit heaps with crisp tops. The shadows on the ground now come from the same clouds (below).
9. Mended below: ploughed land close by is clods, and the patches in a field no longer look like camouflage at sunset (r5).
10. Mended below: reeds are stalks.
11. Mended below: haze in the Hills takes away contrast from the middle distance on.
12. Mended below: winter hedges are grey-brown, bare far crowns are no longer flat grey.
13. Mended below: orchard trees shade one another, and at Low trees, orchards and hedges stand up from the pictures.
14. Improved below: the first load in Firefox with nothing cached takes 33 s instead of 45 to 47. Left: most of that is the
    land's own shader, 27 s of it in Chrome.
15. Mended below: spring flowers were large coloured dots. At Low they are finer now; in the Mountains they are small strokes.
16. Mended below: hedges and some orchard trees were cut off straight at the edge of their strip or plot (k8).
17. New: behind a rise, the furthest trees of an orchard end flat, top and bottom, like slabs (k1). They did before as well.
18. New: thickets of shrubs in winter look sharply dotted (k2w), and mown meadows have faint upright lines (r3).

### What comes next: the present renderer, improved in steps

Decided on 25 December 2026: the land stays one ray-marched shader, and no second renderer is built.
Costs are guesses until timed. The reasons and the limits are in [realism-comparison.md](realism-comparison.md);
the numbers in brackets are the faults above that a step mends.

| | Step | Guessed cost | State |
|---|---|---|---|
| 1 | Needles and separate branches for spruce, pine and larch, baked like the broadleaf crowns (1) | 0–0.7 ms | done |
| 2 | Light and air: one tone curve for land, water and sky, with brighter highlights; calmer greens; haze that takes colour and contrast away with distance, bluish away from the sun and warm towards it (11) | under 0.3 ms | done for the land; water and sky keep their own light |
| 3 | Shade where things touch the ground, and inside crowns; lighter forest floors; crowns of more varied size; patches of other colour in fields and meadows (5, 6, 9) | 0–0.5 ms | done |
| 4 | Shores with shingle, reeds and a wet edge; water that darkens with its depth (10) | under 0.3 ms | done |
| 5 | Rock with ledges, cracks and loose stones, baked into a texture (7) | 0.3–1 ms | done |
| 6 | Clouds with lit, heaped tops (8); tracks, fences and bales | 0.3–1 ms | done |
| 7 | Reuse of the previous frame, or drawing at a lower resolution and enlarging | saves perhaps 30–50% | done: both at once, for Hills and Mountains at Medium and High; saves 30–41% at High, 7–15% at Medium |
| 8 | Grass as real blades close to the eye (2, 3); a faint bloom round the sun and its glitter, if there is time to spare | 1–3 ms | only after 7 |

Rule for every step: at High no view more than 0.5 ms dearer, or the step pays for itself elsewhere.

**Steps 1 and 2 as built.** The curve is `as_filmed`, the haze `through_air`, both in `birds.wgsl`; the conifers are
`whorled` and `pined` in `trees.ts`. Timed together against the version before them, GPU time at 1280×800 without birds,
each version once first and once second, as the second one reads up to 0.4 ms too dear (a version timed against
itself does, and more, up to 0.9, on a hot chip). Averages of the two orders, good to some 0.3 ms:

| View | High | Medium |
|---|---|---|
| Mountains, over the forest (m1) | +0.2 | +0.1 |
| Mountains, meadow and dwarf pine (r7) | +0.5 | +0.4 |
| Hills, lake and wood (h5) | +0.5 | +0.1 |
| Hills, orchard and field (h1) | +0.4 | +0.1 |

The middle brightness of the pictures rose from 30–99 to 48–130 of 255 (m1, m2, r1, r2, r7, h1, h5), and the colour in
their lower halves fell from .43–.60 to .38–.57. The brightest 5% now begin at 130–220, in the references at 175–243:
the dark forest views still fall short. The furthest ranges are paler but still darker than in photographs.

**Steps 3 to 7 as built.** Each was timed against the version before it, in the same way; new minus old, in ms:

| Step | High | Medium |
|---|---|---|
| 3 Shade, floors, crowns, patches | m1 −2.6, m2 −1.1, m5 −1.5, r7 −0.6, h1 0, h5 +0.2 | −0.05 to +0.2 |
| 4 Shores and water | −0.3 to −0.5 (four views) | −0.1 |
| 5 Rock | m1 −0.1, r1 −0.1, g8 +0.06 | −0.05 to +0.1 |
| 6 Clouds and farm things | s1 −0.27, h1 −0.1, s3 (sea) +0.26, k8 +0.3 | +0.12 to +0.13; s3 +0.44, a cheap view |
| 7 Smaller picture, earlier frames | h1 −10.1, m1 −9.6, r7 −8.2, k8 −10.4, landing page −5.5 | h1 −1.0, m1 −1.3, r7 −1.3, k8 −0.5, landing page −0.9 |

After step 7 the low views at High take about 17 to 22 ms where they took 25 to 32, and the landing page's 8
where it took 13: at High the dearest are still over the 16.7 ms that 60 frames a second allow.
In step 3 the views r7, m5, h1 and h5 were not timed again after its last changes. The saving of step 3 comes from
leaving off early under trees.

- **Step 3**: a tree darkens the ground at its foot and its own crown low down; a fifth of the trees are young; fields and
  meadows have `patchwork`, ploughed strips and moss, litter and herbs under trees.
- **Step 4**: `shingle` and `strand` on the shore, reeds, and a lake bed that shows less the deeper the water (`bed_shows`).
- **Step 5**: `rock.ts` bakes two pictures of 512 by 512, cliff and loose stones, in a worker, in about 0.16 s.
- **Step 6**: fair-weather clouds are heaps of their own (`cloud_heaps`); the old deck is kept for overcast skies. Round bales
  in summer and autumn, post-and-rail fences round pastures, cattle paths, and vines in closer rows.
- **Step 7**: `steady.wgsl`. The land is drawn at 36% of the picture's width and height at Medium and 55% at High (60 and 70% on
  the landing page), each frame looking a little to one side, and joined to the frame before, moved to where it is seen now by how
  far off it is. Birds, glare and rain are drawn over it at full size and leave no trails. Low, the Sea, the City and devices
  of the compatibility level keep the old way.

How near step 7 comes to a picture drawn at full size and averaged over 16 looks, as the root of the mean square error, of 255,
flying and turning (old → new). At High: h1 13.2 → 12.4 and 11.7 → 10.5, m1 8.2 → 7.9 and 7.5 → 7.1, k8 4.9 → 5.6 and 6.2 → 5.7.
At Medium: h1 10.1 → 8.3 and 9.8 → 7.7, r7 11.7 → 12.6 and 11.7 → 11.6. So it is as near as before or nearer, but for k8 at High and
r7 at Medium in flight. With the eye still it shimmers a little more (0.6 to 0.8 of 255 instead of 0.4).

**Four faults mended after step 7** (5, 6, 8 and 15 above):

- **Woods**: the eye gets used to the shade there (`eye_in_wood`): leaves and floor are up to 45% lighter, and leaves let more light
  through. How much is judged by eye. It is worked out once a picture, in `vs_seen`; for every pixel it cost up to 1.3 ms.
- **Discs**: they were the shade of plain domes and cones that stand for the shrubs and trees but were not drawn. Shrubs now shade the
  ground by the table they are drawn from (`shrubs_shade`), and the mountains' trees by theirs, with uneven edges.
- **Clouds**: `cloud_mass` says how much cloud stands over each place of the land, for the clouds in the sky and their shade alike;
  the wind carries both. In one still view the gaps in the shade were compared with those in the sky: they fitted for the
  nearest clouds, less well for the row behind.
- **Flowers**: tufts about 40 cm apart instead of 1.3 to 1.5 m, softer, and a tint instead of dots from nearer on.

New minus old, in ms, averages of the two orders: at High h1 +0.2, m1 +0.15, r7 +0.3, k8 +0.25, h4 +0.25, landing page 0;
at Medium +0.05 to +0.2, so there the dearest view, m1, is 0.2 dearer.

**Five more faults mended** (the rest of 5 and 6, and 16):

- **Hedges and orchards** (k8): a ray now asks the shrub table itself how high the shrubs reach, instead of the strip the hedge
  stands in, and an orchard's tree takes its size from the field it stands in, not from the one the ray is over.
- **Edge of a mountain wood** (m5, r7): blades of grass and the wood's floor meet in ragged tufts.
- **Winter rounds**: on snow the shade at a tree's foot is narrower and its rim frayed.
- **Forest floor and trunks** (h4, i1, i3): dead leaves, moss, needles and twigs, each faded out where it is smaller than a pixel;
  bark in the shader, and the ribs baked into trunks and branches are gone.
- **Inside a crown**: leaves right before the eye are left out, bark is kept.

New minus old, in ms, averages of the two orders, which differ by up to about 0.5 from run to run. At High: h4 +0.3, m1 +0.1,
m1 in winter +0.6, m5 +0.5, r7 +0.15, k8 +0.15 to +0.6. So the dearest are at or just over the 0.5 allowed. At Medium: h4 +0.5,
k8 +0.4, r7 +0.3, the others up to +0.15. i1 (+0.45 at High), h1 and the landing page were timed at High only before the last savings.

### Gemini's second assessment, checked

Gemini was shown our pictures again on 25 December. It praises the composition, the fields with their hedges,
orchards and lakes, and the long views. Its criticism was held against the shader. Mostly it sees the right
symptom and names a remedy made for another kind of renderer.

| It says | Verdict | What the code says, and what we take from it |
|---|---|---|
| Light is flat, no contact shadows, foliage looks pasted on | Right about the look | Shade in the crowns is baked, and High looks at three points round about for what hides the sky, but both are too weak to see. Taken into step 3 |
| Use SSAO or GTAO | Not as such | They need a depth picture of the scene, which we do not keep. The ray and the ground's height already say what stands near |
| Distant mountains keep the contrast and colour of the foreground | Right, most of all in the Hills | Haze is there, but it is a fixed share for each ridge plus a little with distance. Taken into step 2 |
| Rayleigh and Mie scattering, exponential height fog | The effect, not the full physics | A formula by distance, height and the angle to the sun gives most of it almost free |
| Terrain textures tile visibly; use triplanar mapping | Wrong | There are no ground textures to tile: it is all computed from noise, in the world's own coordinates. The *uniform patches* it sees are real; variation over larger distances goes into step 3 |
| 3D grass and rocks | Right, but dear | Steps 5 and 8; blades only after frames are reused |
| Water has no Fresnel nor depth | Wrong, with a point | Fresnel, a lake bed in the shallows and mirrored sky and banks are there. But only the outermost rim shows depth; the rest is one colour. Taken into step 4 |
| No foam on the shore | Not for lakes | Small lakes have next to none. The sea has foam |
| Screen-space reflections | Not needed | The sky and the banks are already mirrored along the ray |
| The sky is a flat picture; use volumetric clouds | Wrong about the cause | The clouds are already marched through as a volume. They do look smeared: step 6 |
| Greens too strong, shadows murky | Right | Measured: the brightest 5% of our pictures begin at 105–227 of 255, the references' at 175–243. Step 2 |
| ACES tone mapping | A curve yes, ACES no | Done in step 2, for the land. ACES also adds contrast and shifts hues, and would darken shadows that are too dark already; a mild curve of our own suits better |
| A subtle bloom | Later | It needs further full-screen passes. Step 8, if there is time to spare |

The rest of its review names four upgrades to do first: height fog, ACES with bloom, darker feet of trees and
denser shade in forests, and Fresnel with soft shores. They are the points above again, and fall into steps 2, 3, 4
and 8. The order stays: fog and tone come directly after the conifers, whose pictures change what the light falls on.

### The ground close up, hedges, haze, loading and Low

Faults 1–4 and 7–15 above. What was built:

- Blades (`blades`), sward, clods and reeds near the eye. Each fades out where it is finer than a pixel.
- Every field has a narrow balk of common grass at its border; before, two fields' verges met in square patches.
- Birds are blended into what is behind them instead of working out the sky once more in their own shader (`fogged`,
  `FADING`). Compile times in Chrome at High, seconds, before the work on Low: glare 41.6 → 1.8, birds of prey 39.1 → 1.2,
  species 38.0 → 0.8, birds 32.6 → 0.5, land 58.6 → 27.5.
- At Low the trees, orchards and hedges come from the pictures up to 7 eye heights away, on painted ground (`fields_hit`,
  `close_ground`). The lighter shader versions without trees, for devices that cannot take the whole one, do not have this.

GPU time at 1280×800 without birds, dearer than the version before by, in ms:

| View | High, before | High | Medium | Low |
|---|---|---|---|---|
| Fields and hedges (r3) | 15–16 | +0.5 | +0.4 | +2.8 |
| Orchard (k1) | 17–18 | +0.4 | +0.4 | +2.0 |
| Mountain meadow (r7) | 15 | +0.6 | +0.3 | +0.5 |
| Hills in winter (k2w) | 21 | +0.45 | +0.2 | not timed |
| Vines and lake (w8) | 18 | +0.55 | not timed | not timed |

High is the average of both orders, good to some 0.3 ms; Medium was timed in one order, so it reads a little too dear.
Low is the average of both orders on battery, after it was made cheaper; two more views of the Hills are dearer by 2.8 (s1,
fields) and 1.2 (k4). Timings at Low swing by a millisecond or more with the chip's clock. The Hills there take some 4 to 7 ms.

Making Low cheaper saved 1.4 ms in the orchard, 0.8 in s1, 0.5 in k4 and nothing in r3, with the same picture; High and
Medium stayed within 0.2 ms. `fields_hit` takes the ground's height from the table (`HILLS_OFF`: at most 0.012 off in the
Hills), remembers the field and its rows, asks for lakes less often and drops trees the ray misses early; `shrubs_hit` does the
same for shrubs. What is left is the trees and hedges themselves: without orchards, hedges and near ground Low would be 0.55 to
1.2 ms cheaper, but flat again.

### What was not checked

- Falcon 3D's birds in flight, and Low on a weak computer. Of the last changes, 2560×1600 was timed at Medium only, before the last
  touches to step 7.
- No phone was tried and no whole game played.
- The clouds' shade was not watched against the moving clouds in flight.
- After steps 3 to 7, and again after the four faults, the five and the last ones (there without the flight behind a bird of prey): all ten shader versions compile, and FlockSim in the Hills and the Mountains, in all four seasons,
  both Falcon games, Herding and the Migration pages opened in Firefox without errors, the games only as far as their menus.
  Behind a bird of prey, with the window resized twice, it ran at 48 to 60 frames a second with 1,600 birds.
- One of some 30 screenshots in Firefox, in winter, was all black. It did not come again in 137 more, nor in
  3,951 frames checked in the page one by one, with the season changed seven times. Most likely the
  screenshot failed, but that is not proved.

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

Newer scores, beside pictures from RDR2 and UE5, are in [realism-comparison.md](realism-comparison.md).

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
- **No tone mapping was found** (since then the land's highlights are rolled off). Bright snow and glare seem simply to be cut off at white.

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
