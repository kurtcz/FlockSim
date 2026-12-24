# Making a new landscape

What went wrong while Hills and Mountains got their hills, valleys and lake
shores (December 2026), and what to do instead. Read it before starting a
new land or reshaping an old one. What each land has now, and what it costs, is
in [ideas-world-and-predators.md](ideas-world-and-predators.md), section 4.

Lengths in the shader are in eye heights. Unless another file is named, the code
is in `src/shaders/birds.wgsl`.

## The ten that matter most

1. **Shape the ground first**, then lay fields, woods and roads on it. Ours was
   flat, and everything on it had to be laid out again.
2. **Water goes in the lowest ground**, and its shore is planted from the start.
3. **Look at the middle, not the horizon.** That is where the birds fly.
4. **One function says how high the ground is.** Everything else asks it.
5. **What grows where is decided once**, for the painting and the relief alike.
6. **Do it for every land that has the thing**, not only the one you look at.
7. **Set a frame budget first, and time low, level views**, not only views from above.
8. **When a picture is wrong, colour the cause.** Do not guess at it.
9. **Time old and new in turn, several times**, before you believe a difference.
10. **Take pictures from the game's own opening view**, in every land and season drawn.

## Wiring it in

- Add the land **at the end** of `LANDSCAPES` in `src/flock.ts`: the saved setting
  and the shader both go by its number. `LANDSCAPE_ORDER` sets the menu's order.
- **`farm` is a yes or no**: Hills, or else Mountains. It is all over the shader,
  and `src/falcon3d.ts` passes `=== 'Hills'` to the updraught code. A third land
  with ground of its own would silently get the Mountains' heights. Turn `farm`
  into the land's number, or a record of its settings, before anything else.
- The baked heights are laid out for two lands too: `bake_lie` and `LIE_LANDS`
  (for lift and for staying above the ground), and `near_baked` with `land_near`
  (for speed). Each needs a layer for the new land.
- `judgeDetail` in `src/flock.ts` names the lands whose detail Auto may lower.
  A land that is missing there is never made cheaper.
- Falcon 3D has lists of its own: `FREE_LANDSCAPES` and `FREE_PREY`. The first is
  saved by number as well, so add at the end.

## The ground

- **Decide the lie of the land from a map**, seen from above, not from one view.
  The first try put the birds on a plateau in the middle, and it looked nearly
  flat. A valley with hills around it is what shows as hills.
- **Then check the opening camera.** The Mountains opened onto a bare hump
  until their layout was chosen by what that camera sees.
- **The same hills on every device.** Hashes that take the sine of large numbers
  round differently on each graphics chip. Anything that shapes the ground must
  come from whole numbers (`laid`).
- **Join it to the painted ranges.** They stand on level ground, so the hills
  level out before them (`HILLS_END`).
- **Nothing may assume height 0**: plants, shadows, mist, thermals, the falcon and
  its cameras. Ask `land_height`, or `groundAt` in the game.
- **Measure how steep and how high the ground gets**, and set `land_steep`,
  `land_top`, `RELIEF_LOW` and `LAND_OFF` from that. The marching trusts them: too
  low and rays pass through the ground, too high and each frame costs more.
  Measure again after every change of shape.

## Fields, shores and plants

- **Fields follow the slope.** Straight borders belong on level ground only.
- **Every shore needs its bank**: rough grass, reeds, thickets, a few trees, and
  gaps where the water shows. A lake in the Mountains stood bare because its bank
  had been written for Hills only. Use `lake_bank`, `rough_grass` and
  `bank_plants` and give them the land's own widths.
- **Bushes grow in thickets**, along borders, woods and water. Spread evenly
  they look like dots.
- **No rows and no squares.** Let each tree stand nearly anywhere in its plot, and
  turn small noise against the large, so that no grid shows.
- **Work from photographs** of such a place, for shapes and colours both.
- **Plan for the seasons.** Give grass, leaves and crops their colours in shared
  functions, so that `autumn()` and `spring()` reach them in one place.

## Drawing it without faults

- **Spikes and bands at a brink** came from rays that gave up on their last step:
  it jumped past the end of the range. Stop the last step at the end and test
  there. Shorter steps, more steps and a steeper limit were all tried first, and
  none was the cause.
- **Find such a fault with a debug build** that colours each pixel by why its
  ray stopped. That took one try, after several wrong theories.
- **Take out the fixes that did not help.** They cost time and hide the real one.
- **All four versions of the shader must compile**: whole, and without the parts
  marked `relief`, `land` and `clouds` (`LIGHTER` in `src/flock.ts`). Weak devices
  get those.

## Speed

- **Budget: 16.7 ms a frame** for 60 a second, at the size people really play.
  1280 by 800 flatters: at 2560 by 1280 the finished lands miss it at the highest
  detail.
- **The dear views are low and level**, where rays run on over the ground and past
  many trees. Views from above hid this.
- **Auto is a safety net, not a budget.** It lowers the detail only above 18 ms, and
  takes about four seconds for each step down. Until December 2026 it did not judge
  views that were more than half sky, so a falcon climbing gently over the
  Mountains stayed at High at about 43 ms a frame, 2560 by 1280. Such views can now
  lower the detail, but not raise it: they can also be cheap, and prove nothing.
  A lowered detail is tried again after about 20 seconds of easy views, and after
  twice as long each time it soon proves too slow, up to about five minutes.
- **What helped:** skip what the ray is sure to clear, using the steepness of the
  ground (`stand_hit`), and look the rough height up instead of working it out
  (`land_near`).
- **What did not:** ending the search for trees where the ray meets the bare
  ground.
- **Find the cost before you cut it.** One build with switches set from the page
  can turn off a part at a time, and compiles only once.
- **The first visit counts too.** The hills and shores took compiling from 9 to 11
  seconds up to 12 to 16. Compare it with a shader changed by a hair, or the
  browser hands you its stored copy.

## Measuring and looking

- **Take pictures and times of the old build first**, and keep that build.
- **Run timings one at a time**, with nothing else running, the versions in turn
  (old, new, new, old), and compare all readings, not one of each. A single
  reading of the same build gave 16 ms once and 25 the next.
- **Near 16.7 ms the numbers jump**: once a frame is missed the rate halves and the
  time reads higher. Look at the number of frames as well.
- **Do not lift the browser's frame limit** to time it: the readings were useless.
- **A plain, flat land in the preview** often means that the shader did not compile
  and a lighter version was drawn. Read the shader's messages before judging the
  picture. The page may also have reloaded between two edits.
- **Look at each land** from the opening view in four directions, low over the
  ground, close to every kind of shore, and in every season drawn.

## Before calling it done

- [ ] `npm run build` passes, and all four versions of the shader compile
- [ ] Pictures looked at: every land touched, every season, shores close up
- [ ] Test dives: the falcon and its cameras stay above the ground
- [ ] Slope lift is about as strong as before, or changed on purpose
- [ ] Times of old and new, at 1280 by 800 and at 2560 by 1280, low views included
- [ ] First compile, old and new
- [ ] Tried on a phone. **This has not been done for any of this work yet**
- [ ] The ideas file says what is done, what it costs and what is left
