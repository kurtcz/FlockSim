# Our landscapes against RDR2 and UE5

25 December 2026, at commit 77e63ce. Nine reference pictures were set beside nine views of ours chosen to
match them, at High, 1280×800. **The scores are judged by eye**, not measured. A real photograph is 100.

## Scores

| Landscape | Score | What holds it back most |
|---|---|---|
| Red Dead Redemption 2, these pictures | about 85 | |
| Unreal Engine 5, these pictures | about 80–88 | |
| Sea, sunset | 68 | repeating ripples; by day, scattered white dabs |
| Hills, autumn woods | 60 | crowns alike in size, dark between them |
| Hills, summer, from the air | 52 | flat field colours, blocky hedges, weak haze |
| Lakes | 50 | hard shoreline, no shingle, colour too even |
| Winter | 46 | red-brown hedges, flat grey crowns |
| Mountains | 45 | smooth conifers, rock like creased paper |
| Low over a field | 40 | grass is a pattern, not blades |
| Just above the ground | 20 | the ground breaks into flat ovals |
| **Ours overall** | **about 50** | |

The older scores in [photorealism-plan.md](photorealism-plan.md) (27 to 68) used the same scale but other views,
so the difference is only a rough sign of progress.

## Have we achieved it?

No. Ours reads as a good painted landscape, theirs nearly as photographs. The differences that show most:

- **Light.** Theirs has bright highlights, haze that lightens with distance, and shafts of light. Ours is mostly
  duller in the highlights: the brightest 5% of the picture starts at 105–227 of 255, against 175–243 in theirs.
  Our greens are also generally stronger.
- **Things standing on the ground.** Grass, stones, fallen branches and flowers overlap one another in theirs.
- **Irregularity.** Their trees, banks and rocks differ in size, age and shape. Ours repeat.
- **What people leave behind.** Tracks, fences, houses and bales give scale. We have hardly any.
- **Rock and shores.** Theirs have ledges, boulders, shingle and shallows.

## Can we, without losing frames?

| Seen from | Now | Reachable at the same frame time | What it takes |
|---|---|---|---|
| The air, where the birds mostly are | 45–60 | about 65–70 | the present renderer, items 1–6 below |
| The air, with frame reuse | | about 75 | item 7 as well |
| The ground, like most of the references | 20–40 | about 45–50 | not RDR2's level with the present renderer |

These are estimates. Equalling RDR2 at the ground would need a second renderer: real grass, trees and rocks as
meshes near the eye, shadow maps, and scanned textures. Browsers can draw much grass: one developer claims
[over a million blades at 60 frames a second](https://discourse.threejs.org/t/high-performance-grass-rendering-in-three-js-webgpu/94175)
(their own claim, not checked). The labour and the assets are the larger obstacle.

**There is no spare frame time at High.** 60 frames a second allow 16.7 ms. On a MacBook Air M4, without birds,
the nine views took 17.9, 23.4, 22.8, 22.6, 37.3, 27.2, 22.5, 13.5 and 17.6 ms of GPU time: eight of nine are over.
Medium took about 6–10 ms in earlier timings of other views. So anything dear must be paid for by a saving first.

## What to do, in order

Costs are guesses until timed. The list that is kept up to date, with the state of each step, is in
[photorealism-plan.md](photorealism-plan.md).

| | Step | Guessed cost | Gain |
|---|---|---|---|
| 1 | Needles and separate branches for spruce and pine, baked like the broadleaf crowns | 0–0.7 ms | large in the Mountains |
| 2 | Brighter highlights, calmer greens, haze and a glow towards the sun | under 0.3 ms | large everywhere |
| 3 | Lighter forest floors and crowns of more varied size | about 0 | middling |
| 4 | Shores with shingle, shallows and a wet edge | under 0.3 ms | large at the lakes |
| 5 | Rock with ledges, cracks and loose stones, baked into a texture | 0.3–1 ms | large in the Mountains |
| 6 | Clouds with lit, heaped tops; tracks, fences and bales | 0.3–1 ms | middling |
| 7 | Reuse of the previous frame, or drawing at a lower resolution and enlarging | saves perhaps 30–50% | pays for the rest |
| 8 | Grass as real blades close to the eye | 1–3 ms | large low down; only after 7 |

## Constraints

1. **Frame time**: 16.7 ms, on laptops and phones, not on a console or a large graphics card.
2. **One shader draws all the land** by stepping along a ray for every pixel. The cost grows with pixels times steps,
   and there are no meshes to add detail to.
3. **The browser**: WebGPU has no standard ray tracing or mesh shaders, so nothing like UE5's Nanite comes ready made.
4. **Compiling**: the first load in Firefox already takes about 47 s, Firefox limits what a shader may hold,
   and every change must work in ten versions of the shader.
5. **Graphics memory**: trees alone take about 300 MB at Medium and High; phones cannot have that.
6. **Download**: the whole site is 8.4 MB. Scanned textures would add tens or hundreds.
7. **No scanned assets**: everything is made by formulas. Free ones exist, but each licence must be checked.
8. **Four seasons** multiply the work and often the memory for every plant.
9. **A fast, free camera and hundreds of small birds** make reuse of the previous frame harder: birds would smear
   unless drawn separately at full sharpness.
10. **Labour**: large studios with artists, against one developer.

RDR2 has limits too. It [spreads work over several frames](https://imgeself.github.io/posts/2020-06-19-graphics-study-rdr2)
and relies on temporal anti-aliasing; the author of that study got 25 frames a second at medium settings on a laptop's
GTX 1050 Ti. UE5's lighting is [drawn at 1080p and enlarged to 4K](https://dev.epicgames.com/documentation/en-us/unreal-engine/lumen-performance-guide-for-unreal-engine),
with 30 frames a second as the default aim on consoles. Both therefore use what item 7 proposes.

## The reference pictures

They are in `docs/reference-images/`, on Kurt's computer only: they belong to others and this repository is public.
`compare-2026-12-25.jpg` there sets six of them beside ours. References are chosen shots, mostly from the ground,
which favours them.

| File | Said to be | Notes |
|---|---|---|
| `1-rdr2-river-and-snowy-range.webp` | RDR2 | |
| `2-rdr2-lupin-meadow.webp` | RDR2 | |
| `3-rdr2-farm-and-corn.png` | RDR2 | |
| `4-rdr2-river-gorge-from-above.webp` | RDR2 | closest to a bird's view |
| `5-dreamstime-307845105-grass-plain.webp` | RDR2 | carries a Dreamstime watermark, so not evidently from the game; not counted in the score |
| `6-rdr2-dry-hills-pines.webp` | RDR2 | |
| `7-ue5-moorland.webp` | UE5 | |
| `8-ue5-easybiomes-forest-valley.webp` | UE5 | EasyBiomes; closest to our forests |
| `9-ue5-bales-and-path.png` | UE5 | |
