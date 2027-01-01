# Making a new landscape

What went wrong while Hills and Mountains were made, from their first horizon to
their hills, valleys and lake shores (December 2026), and what to do instead. Read
it before starting a new land or reshaping an old one. What each land has now, and
what it costs, is in [ideas-world-and-predators.md](ideas-world-and-predators.md),
section 4.

Lengths in the shader are in eye heights. Unless another file is named, the code
is in `src/shaders/birds.wgsl`.

## The ten that matter most

1. **Shape the ground first**, then lay fields, woods and roads on it. Ours was
   flat, and everything on it had to be laid out again.
2. **Water goes in the lowest ground, and the banks of every river and lake are always lined with
   continuous vegetation**, from the start, on both sides, in every land, deserts too (there most of
   all: the river is where the green is).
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
- Where the trees stand is baked as well: `bake_trees`, with `stand_made`,
  `lone_fir_made` and `lone_tree_made`, read back by `stand_tree` and `lone_plot`.
  A new land's trees need rows of their own in that table (`TREE_ROWS`).
- `hilly` in `src/flock.ts` names the lands that the landing page's camera draws
  smaller than the screen. A land with relief that is missing there is several times
  slower.
- `judgeDetail` goes by `hilly` too: Auto never makes a land cheaper that is missing
  there.
- **A land can have a shader of its own**, as the coast has (`src/coast.ts`,
  `src/shaders/coast.wgsl`): it is added after `birds.wgsl`, whose sky, light and noise
  it uses, and compiled only when the land is first shown. The other lands then pay
  nothing for it, and the points above about `farm` and the baked tables fall away. Its
  height comes from a map worked out once in a worker, which cameras ask too.
- Falcon 3D has lists of its own: `FREE_LANDSCAPES` and `FREE_PREY`. The first is
  saved by number as well, so add at the end.
- **Birds must find somewhere to rest there.** `src/rests.ts` looks for places in each land, and a new one needs
  a rule of its own. To put feet on rock that the shader draws, work the relief out from the very noise table the
  graphics card has (`noiseTable`, read back in `src/flock.ts`): one worked out on the page differs, and birds float.
- **Falcon 3D's floor is a height, and a height alone is no wall.** Over the coast it would
  have lifted the falcon and the camera up a cliff in one frame. `src/cliffs.ts` holds them off the face instead.
- **See that the falcon can get there.** It may go 2.8 units from the flock, about 800 m;
  the coast's cliffs lay at the very end of that, so it roams along them too (`haunt`).

## The ground

- **Decide the lie of the land from a map**, seen from above, not from one view.
  The first try put the birds on a plateau in the middle, and it looked nearly
  flat. A valley with hills around it is what shows as hills.
- **Then check the opening camera.** The Mountains opened onto a bare hump
  until their layout was chosen by what that camera sees.
- **Lay a coastline beside photographs from the air.** The coast's first line had short,
  deep swings and looked like the teeth of a saw. Real chalk coasts run in long, shallow,
  uneven waves, round at the headlands as in the bays. Rounding the corners was not
  enough: the swings had to be longer and shallower.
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
- **Few and large fields, and a road or two.** The first Hills were a patchwork of
  tiny fields. A few country roads and farm tracks are enough.
- **Roads wind.** Old country roads go between fields and round hills, near the height
  lines, so that they climb gently. Let a script find the way over the finished ground
  (`scripts/roads.mjs`), and run it again when the ground, the lakes or the fields
  change.
- **Rows in a field are straight, parallel and evenly apart**, and run the way that
  climbs least. Drawn along the height lines they widen and narrow with the slope, and
  look like a moiré pattern from above. Take one direction for the whole field
  (`field_rows`). Do not take it from the mean slope alone: over a ridge or a hollow the
  two sides cancel, and 13 fields of 88 were worked downhill.
- **Lakes wind.** Real ones have bays, arms and woods along the shore; a smooth round
  pond looks drawn. Make the lakes of one land differ in shape and banks, but not in
  colour if they lie in one valley: the same water feeds them. Turquoise means glaciers
  above.
- **No tree in the water.** Every function that plants anything must ask the height of
  the water first, the far painting too.
- **Mountains stand in forest**, up the slopes and round their feet, with open meadows
  between.
- **RIVER AND LAKE BANKS ARE ALWAYS LINED WITH CONTINUOUS VEGETATION.** No bare bank, in no
  land and no season: an unbroken belt of thickets, reeds and rough grass along the whole water's
  edge, with trees in it. Vary its width, height and kinds, never whether it is there. At most a
  narrow rim of mud or sand shows between it and the water. A lake in the Mountains stood bare because its bank
  had been written for Hills only. Use `lake_bank`, `rough_grass` and
  `bank_plants` and give them the land's own widths.
- **Shape that is looked up at every step of a ray belongs in a table.** Separate bushes worked out
  from noise in the march cost 2.5 to 2.9 ms at High; their height is now read from rows baked into the
  noise texture (`bake_near`, `BUSH_ROW`), and only the final look works them out in full. To tell
  the cost of the work from that of the shape, time it once with all the work but a flat top.
- **Bushes grow in thickets**, along borders, woods and water. Spread evenly
  they look like dots.
- **Mind what a bush or tree stands on.** Thickets have rough grass at their foot, and
  a bush alone stands only in a field of grass (`take_bush`). Dots in the yellow
  wheat were the first thing noticed.
- **None must mean none.** `thicket` still grows a few bushes where it is asked for a
  thickness of 0, which put specks all over the wheat. Go through `scrub`, which
  stops at 0.
- **No rows and no squares.** Let each tree stand nearly anywhere in its plot, and
  turn small noise against the large, so that no grid shows. Random places in square plots
  are not enough: from above the crowns still stood in rows and columns. Bend and stagger
  the rows of plots too, and look straight down, from low and from high. Bend them gently,
  or the crowns are squashed as well.
- **The ground between crowns must not take a crown's colour**: gold and rust patches lay
  under the autumn oaks. Give the undergrowth a colour of its own.
- **Work from photographs** of such a place, for shapes and colours both.
- **A crown is not a ball or a cone.** Trees came out as marshmallows, stacked
  cones and smooth domes, each time from a plain shape with a little noise on it. Use
  the baked pictures of grown trees (`tree_seen`), with uneven outlines, gaps and
  boughs. Look at crowns near, on a far crest and against the sky: each is drawn by
  other code, and mending one leaves the others.
- **The tree atlas is full** with sixteen kinds, four of them shrubs (`TREE_KINDS` in `src/trees.ts`).
  A land with plants of its own lends them the places of kinds it does not use, as the coast does for hawthorn and
  gorse (`COAST_KINDS`, `swapTrees` in `src/flock.ts`). Go by the atlas that is in place, not the one still being
  baked, or the wrong trees stand in the next land. Every kind must also stand in `ORDER` in `src/tree-baking.ts`, or it
  is never baked, and the pictures of a new season come a while after it is set: wait
  before judging them. Colour a kind we have before baking another: the first willows and
  alders were maples and limes in other colours.
- **Plan for the seasons.** Give grass, leaves and crops their colours in shared
  functions, so that `autumn()` and `spring()` reach them in one place.
  In autumn the fields are harvested, green, brown and yellow; broadleaved trees
  turn yellow, red or brown; most plants fade, but pine and spruce stay green. In
  spring there are greener fields, blossom in several colours and meadows in flower.
  In winter the broad-leaved trees are bare, but for the oaks that keep dead brown
  leaves, snow lies on the land and the lakes are frozen. New ground needs snow in
  its painting and in its relief: `lay_snow()` lays it on both.
- **Snow lights everything on it.** Without the light it throws up (`snow_light()`), trees
  and trunks turned from the sun are black against it. Its glare (`snow_glare()`) needs
  direct sun: none in shadow or under cloud. Snow in shade is about as pale as the sky.
  The ranges on the horizon shine too, through their haze (`far_glare()`), but only
  across from the sun, where they are fully lit; those toward it are in shade and matt.
- **Wind decides where the furrows show.** It sweeps open fields, so thin snow with soft
  furrows belongs on the slopes and tops, and deep, smooth snow in the hollows. Even lines
  over a whole field look like corduroy: break them up, and keep them faint, since next to
  snow the ground is so dark that a small gap in the cover shows.
- **Conifers are nearly black in winter**, in every land and in the flat painting too
  (`winter_needles()`). What makes bare twigs paler must leave them out, or they glow green.
- **Judge a colour in low sun as well as at noon.** Afternoon light is warm and snow
  shows up every tint: twigs that were a fair ochre at noon turned gold at 15 h, birches
  salmon pink and reeds olive. Choose winter colours greyer than seems right by themselves,
  and look at them among their neighbours, at noon, 15 h and 16 h.
- **A bare tree does not cast a solid crown's shadow.** Orchards once left hard-edged
  dark patches on the snow. Twigs, clumps of snow and other patterns are fixed to the
  land or the tree, not to the eye, or they swim as it moves.
- **A far wood must not blur to one grey.** Dark trees and white ground average to a
  flat patch that nobody takes for a forest. Keep a grain a few pixels wide that grows
  with the distance but is fixed to the land (`wood_grain()`), let it make the edges
  ragged, and colour far conifers a cold, dark blue-green (`FAR_NEEDLES`).
- **Trees on snow must stay trees far out.** Crowns pressed flat with distance look like
  pebbles on white ground, so in winter the tree pictures stand to 2.5 times the relief's
  reach (`trees_reach()`), with their shadows on the snow (`stand_shade()`). Far off, bare
  crowns need a grey, not only a paler brown, or they are caps. Low has no relief, but these trees stand there too (`LOW_TREES`), and so they do
  in the shader without the relief (`plain_tree()`). Only a device that cannot compile that
  one either paints discs. The Hills had the same pebbles until their lone trees stood on
  too (`stands_on()`). Bushes also look like stones on snow: leave them under it.
- **Let a tree shade the ground by its own picture.** One look at the picture from the sun's side
  (`orchard_sun`) gives the crown's outline and gaps, for about what marching through a dome cost.
  Don't make a shadow's edge ragged by shifting where the ground is looked up: on a slope that
  draws dark spots in the sun and thin bright lines in the shade.
- **What is found from the square of a grid it stands in must not reach past the squares searched**,
  or it is cut off along straight lines (`shrubs_hit`).
- **A hedge is a row of grown shrubs, not a raised lump.** Relief gives round, solid blobs; the baked pictures let
  light through. Plant them from a map that is walked square by square and holds the distance to the
  nearest hedge, so that open fields are skipped. Leave out a leaning crown by its middle, not its foot.
- **Say where grass and stubble grow** (`grassy`). Blades were drawn only where the ground was green, so dry autumn
  grass and stubble were smooth smears close by.
- **Chalk is not snow.** It throws back less light. Drawn at pure white it loses its beds and ribs: ease the bright end off
  (`chalk_filmed`), and measure it in good light, since at noon the sun only grazes some cliffs.
- **Don't read the frame rate in a hidden browser pane.** It is held to between 1 and 36 frames a second there.
- **Time one thing at a time.** Two timing runs at once made the old version differ from itself by
  over 1 ms; alone, by under 0.2. Always time the old version twice, to know the noise.
- **Real trees in a wood are cheaper than domes.** Domes raised from the ground are marched
  step by step; the baked pictures are met by walking the rows (`wood_hit`). It needs the
  distance to the nearest wood baked in (`wood_made`), so that open land is skipped, and a
  low, dark floor under the crowns that thins out in tufts at the edge, or it ends in a wall.
- **Let the twigs make the gaps in a bare crown.** Gaps cut by a pattern looked ragged close
  by. Bake thin twigs instead (`FINER_BARE`), and take nearly all of the picture from the
  nearest view (`tree_seen`): mixed, the views of bare twigs blur into a clump.
- **Fuller crowns are darker.** More clumps of leaves shade one another, which turned white
  blossom grey. Petals pass the light on: brighten the light inside the crown (`petals` in
  `relief_colour()`), not the colour, which is already near white.
- **Hoarfrost is silver, not white.** As white as the snow, sunlit crowns vanished before it
  and left their trunks standing (`RIMED_CROWN`). A thin white over russet leaves is pink, and
  warm morning sun adds to it, so the frost is bluer than it looks. Bare crowns are drawn as
  bark, not leaves: what changes twigs must reach both (`frosted()`).
  Crowns painted flat need it lighter still (`frosted_flat()`): they have no bright side to the sun.
  Woods by a lake are painted apart from the others (`lake_belt`, `grove_tree`), as is the scrub
  on the bank: change all of them.
- **Scrub painted flat needs crowns**, or a bank of bushes is one smooth patch, worst in the
  phone version, which paints them close by too. Lighting the folds of the noise that says where
  scrub grows made embossed, wormy blobs; separate small crowns on dark ground (`bush_crowns`)
  read as bushes. Bare, they let the snow through; under hoarfrost the gaps are hardly darker.
- **Limbs leave the trunk at different heights**, thinner upward, and the trunk goes on
  through the crown; all from one fork, a tree looks like a broom. Both the bare and the
  leafy pictures come from the same growth (`src/trees.ts`), so look at summer too. The tree
  is fitted into a sphere, so wide low limbs make all of it smaller: raise the bare trunk.
- **Measure a colour in photographs and in our own picture the same way.** Bare fruit trees
  in sunlit snow measured about (84, 75, 66) in photographs and (191, 153, 134) in ours: the
  hue was nearly right, but each of several steps had made them paler or warmer. Look for
  what is added later before changing the colour itself. White bark is only on what is
  thick; the twigs of a birch are dark.
- **What a lighter shader gains can cost a phone the land.** If it no longer compiles there,
  the next lighter one is used, so give anything large a step of its own (`LIGHTER`).
- **A frozen picture never reaches another detail.** The detail eases in over 2 seconds
  of the flock's time, so let time run after changing it, and check `detailLevel`.
- **Compare a new look with photographs**, side by side, before calling it done.

## Near and far, horizon and light

- **The land is drawn twice**, in relief near the eye and painted flat further off,
  and `relief_fade` goes from one to the other. When they disagreed there was a ring
  on the ground, and trees popped in and out. Fly toward a thing and watch it change
  over. What stands in relief must not be painted there as well.
- **Turn all the way round.** Noise that does not close on itself leaves a seam on the
  horizon; ours had one in the mountains and one in the sun's path on the sea.
- **Climb high as well.** From high over the hills the fields ran into a wall of
  streaks at the horizon. They now end in haze.
- **Fade detail smaller than a pixel** to its average (`fine`), or it glitters far off.
- **A lake is where the ground is low, and nowhere else.** Lakes have lain on rises and
  up their sides, had straight shores, and let the fields show through.
- **Water is not black.** By day it takes its colour from the sky and the sun, and shows
  the bottom near the shore.
- **Shade is not black either.** The blue sky lights what the sun does not reach. Look
  at dawn, noon, dusk, night and in a storm: a colour right at noon was wrong at
  others.
- **Greens come out too vivid.** Young wheat, pasture and forest clearings all had to be
  toned down.
- **Mist lies level in the valleys.** Tied to each range, it drew a grey line along every
  ridge.
- **Mountains need a build**: peaks of different kinds, spurs, gullies and scree. The first
  were dark grey with pale upright stripes.

## Drawing it without faults

- **Spikes and bands at a brink** came from rays that gave up on their last step:
  it jumped past the end of the range. Stop the last step at the end and test
  there. Shorter steps, more steps and a steeper limit were all tried first, and
  none was the cause.
- **Find such a fault with a debug build** that colours each pixel by why its
  ray stopped. That took one try, after several wrong theories.
- **Take out the fixes that did not help.** They cost time and hide the real one.
- **All ten versions of the shader must compile**: whole, and without the parts
  marked `relief`, `trees`, `land` and `clouds` (`LIGHTER` in `src/flock.ts`), each also for
  WebGPU's compatibility level. Weak devices get those. `npm run build` does not
  read the shader at all: its errors show only in the browser.
- **The sky is compiled for one landscape at a time**, as all of them in one took a
  slow Windows computer most of a minute. `drawCode` in `src/flock.ts` writes the
  landscape's number in place of each `horizon()` in the shader, and the compiler drops
  what the others need. So ask `horizon()`, never `look.ahead.w`, and give a landscape
  with a far horizon of its own a place in `HORIZONS`. Its sky is compiled when it is
  first shown, under the waiting screen. Look at each one: an error in one landscape's
  part may not show in another's.
- **A computer slow to compile gets the Hills without relief, trees standing** (`SLOW` in
  `src/flock.ts`): found by how long the predator takes alone, and kept for later visits.
- **Some numbers are written twice**, in TypeScript and in the shader, such as the tree
  atlas's sizes and `NOISE_SIDE`. Change both; nothing checks that they agree.
- **A step longer than a bank is wide goes through it.** At low detail a far lake in the
  Mountains shows through its shore. This is not mended yet.

## Speed

- **Budget: 16.7 ms a frame** for 60 a second, at the size people really play.
  1280 by 800 flatters: at 2560 by 1280 the finished lands miss it at the highest
  detail.
- **The dear views are low and level**, where rays run on over the ground and past
  many trees. Views from above hid this.
- **Time every camera.** The landing page's own drew the land at every pixel of the
  screen, and took 47 ms in the Mountains while the bird's camera, which draws it
  smaller, kept up. Nobody had timed it until it was seen to run at 25 frames a second.
- **Ask which browser the number comes from.** Our times are Chrome's; the complaint
  came from Firefox, which we could not time.
- **Auto is a safety net, not a budget.** It lowers the detail only above 18 ms, and
  takes about four seconds for each step down. Until December 2026 it did not judge
  views that were more than half sky, so a falcon climbing gently over the
  Mountains stayed at High at about 43 ms a frame, 2560 by 1280. Such views can now
  lower the detail, but not raise it: they can also be cheap, and prove nothing.
  A lowered detail is tried again after about 20 seconds of easy views, and after
  twice as long each time it soon proves too slow, up to about five minutes.
- **What helped most:** fewer pixels. The land is drawn smaller and spread over the
  screen, its edges smoothed, and the birds stay sharp.
- **What also helped:** skip what the ray is sure to clear, using the steepness of the
  ground (`stand_hit`), and look the rough height up instead of working it out
  (`land_near`). Baking the trees' places took 13 to 22 % off low views in the
  Mountains, but nothing measurable from the landing page's camera.
- **Work a thing out as seldom as it changes**: once at the start, once a frame, and only
  then once a pixel. Whether land hides the sun was worked out at every pixel, though it
  is the same all over the screen, and the mountains ran at a third of the speed. Birds
  far off worked out the whole mountain behind them, each one.
- **Look noise up only where it can show.** Test the cheap thing first, such as the distance
  from the water, and leave. Plants cost most in `ground_at`, which runs at every step of
  every ray: the first lake banks took 1.5 to 5 ms a frame, the largest share there.
- **A shortcut must allow for the largest plant**, not the usual one. Skipping trees more
  than 0.16 to the side of a ray would have clipped the biggest; it had to be 0.21.
- **Send large pictures up in pieces.** The tree atlas went to the graphics chip in one go
  and slowed the first seconds; now it goes a piece at a time, one
  or a few each frame.
- **What did not:** ending the search for trees where the ray meets the bare
  ground; and a rough first pass that finds, for each 8 by 8 pixels, where the ground
  begins. That gained 3 to 4 % at most and cost 10 to 16 % low over the Mountains.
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
- **See that the graphics chip is idle first.** Something else running once took the same
  view from 10 to 30 ms.
- **Faster may only mean that something is missing.** The rough pass looked quicker while
  it cut the tops off near trees. Compare pictures of old and new pixel by pixel
  before you believe a time, and time again after every mend.
- **Wait until everything has loaded** before you compare. The loading screen now stays
  until the baked trees are in place, but only for so long (`LAND_WAIT` in `loader.ts`), and
  so does a change of land or season (`waiting.ts`). A picture taken early shows other woods than one taken
  late, from the same shader. Start with a few views to throw away, and do not take
  pictures in several browsers at once: one then compared a shore with trees to one without.
- **Compare the old shader with itself too.** Two runs of one shader differ a little, so only
  a larger difference than that is a change.
- **When two pictures differ, neither need be right.** Draw the view once with very fine
  steps and compare both with that: the old picture was the wrong one, once.
- **Near 16.7 ms the numbers jump**: once a frame is missed the rate halves and the
  time reads higher. Look at the number of frames as well.
- **The built-in browser slows a page it does not show** to a frame or two a second, and
  its times then read two or three times too high. Count the frames of each reading, and
  throw away those with only a few. Wait for the picture before starting: after several
  reloads in a row the shaders took four minutes to compile.
- **Do not lift the browser's frame limit** to time it: the readings were useless.
- **What is the same all over a field is worked out once**, into the ground's texture
  (`field_rows`). Found anew at every point, the way the rows run cost the phone version 1.4 ms
  a frame in each of two views (8.4 instead of 7.0 low over the fields), in part even where it was skipped.
  In the full version no gain could be told from the noise.
- **Look at the view you time.** One "low over the fields" was inside a hillside, all brown, and
  gave three times the true cost. If every reading is the same round number, or twice it (12.5 and
  25 ms), Firefox is telling only every 100 ms that the work is done: draw more frames to a reading.
- **A plain, flat land in the preview** often means that the shader did not compile
  and a lighter version was drawn. Read the shader's messages before judging the
  picture. The page may also have reloaded between two edits.
- **Look at each land** from the opening view in four directions, low over the
  ground, close to every kind of shore, and in every season drawn.

## Rock and water, learned at the coast

- **No cells with an edge all round.** Beds cut by joints on a grid looked like a wall of bricks. Broken ledges came from
  stretched, bent and leaning noise, with cracks that open in some places only. Where a crack follows a
  noise's middle value, stretch it to several times its height, or it closes into loops.
- **Let some of the rock be smooth and some craggy.** The same roughness everywhere looks printed on.
- **Vary things along the coast by how far along it they are.** The gullies' reach was laid out by `x - z`, which hardly
  changes along this coast, so all of them opened and closed at one height.
- **Count the noises in the ray march.** Every step pays for them: two more in `ribs` halved the frame rate in Firefox.
- **Keep the water above the bottom at a shore.** Troughs of the waves otherwise bare the stones in jagged strips.
- **Do not turn noise to follow the shore.** `dot(at, direction)` with a direction that changes from place to place tears the
  noise to a weave of tiny blocks, worse the farther from the origin. Smear plain noise along the direction with a few samples instead.
- **Shingle needs stones of several sizes, and grain beyond them.** One size, faded out early, is a dark blur from a few
  metres up. Once the stones are too small to draw, patches of warm and blue grain at several scales still read as pebbles.

## Sheer walls and open desert, learned at the canyon

- **No loop within the march's loop.** Halving down to the exact hit, or a search about a thin tip, holds up all the pixels
  worked out beside it, whether they need it or not. The halving now runs once after the loop, and tips are met by stepping back
  and going on with short steps in the same loop. That and leaving out blocks far overhead took close views from about 130 to 68 ms.
- **Then draw fewer pixels, shifted a little each frame** (`steadies` in `src/flock.ts`). A shader of a land's own can join: it looks
  through `look.aside.xy` and writes its distance with `far_code`. Views went from 36 to 64 ms to 24 to 44, and still pictures became *sharper*.
- **Hold on to workers started by a worker.** In Firefox about one map in eleven never came, without an error: a helper nothing
  pointed to was cleared away at its work. Make the map twenty times over; once proves nothing.
- **Stand inside a tree.** Dense junipers left scraps of leaf and bark hanging in the air. A plant now gives way as the eye comes in (`gives_way`).
- **A changed shader is slow to appear the first time.** Do not take a picture of the plain sky for a fault, nor a fault for that: time
  the shader and the map apart.
- **The river went out with bare banks**, only a few cottonwoods along it, and had to be planted afterwards. It has a
  belt of willows and tamarisks now (`bank_grows` in canyon.wgsl), one to a square of 3 m, and trees
  all along it (`canyonPlants`). Far off, the belt is a tone of the ground, so that it does not end
  where the bushes do.
- **A thicket of one bush to a square shows its rows**, like a vineyard, when they are near the
  middles and alike. Let them stand anywhere in the square, sizes from small to three times that
  with the tall ones in clumps, and break up outline and shading. It shows from close above the
  river only: from afar all looked well.
- **Continuous does not mean solid.** Bush against bush, the belt looked like a hedge. Photographs of canyon
  rivers show clumps and single trees with grass and earth between them, closest at the water and thinning
  outward (`thicket_stands`). What never breaks off is the green strip; let it be wide rather than dense, and
  darker than the grass. The far tone must use the same density, or the belt closes up with distance.
- **Good from inside is not good from above.** From high up the canyon was one even orange with flat tops and nothing
  past the map's edge. What helped, in this order: colour over stretches of a kilometre (`country_at`), dry washes that
  branch and run to the river (`washesOf`), pale bare rims, low swells, broken ledges and fins on the tops (`reliefOn`), and a far country.
- **Nothing evenly spaced, seen from above.** The first mesa tops had a round dome to each square of a grid, ridges at an
  even distance, beds of one height (which lay on every dome as rings, like a stepped pyramid) and benches side by
  side. Photographs from the air (Wikimedia Commons, "Canyonlands aerial") show something else: mostly flats dark with
  low scrub, a ragged band of pale rock along the rims, here broad and there next to nothing, and short ledges that
  break off or sink into a slope. Compare with such photographs before showing a new shape.
- **Paint what is far with the same code as what is near.** The first far mesas had a recipe of their own, and looked
  striped, evenly lit and pasted on. Now `far_country` calls `wall_look` and `wall_relief` with a scaled place, so that
  streaks, rims and clefts match in every light.
  They need a foot of rubble, a top seen from above and sides turned from the sun too.
- **Keep the horizon low.** Tall snowy mountains behind the mesas dwarfed them and looked out of place.
- **What the haze has as good as swallowed must go over into the sky behind it**, clouds and all, or in rain pale
  hills stand before dark cloud.
- **Never plant in a lattice, by a river least of all.** The great cottonwoods stood one to a square of 19 m, and since a ray
  looks only into its own square, each crown had to stay within it: the bigger the tree, the nearer the square's middle,
  and the bank was planted like an orchard. Moving the plants about a little in their squares does not cure that.
  Now `canyonPlants` puts a tree anywhere there is room, and every square its crown reaches into has a copy of it, its place told from
  that square's corner. (What adds up over squares, such as shade, must then count only the one its foot is in.) The willows stand
  anywhere in their squares, and a ray looks into the squares beside too (`bushes_ray`), or crowns are cut off straight at the edge.
- **A valley floor slopes to its river.** The first was level. The floor of Professor Valley on the Colorado is, by its survey
  heights, 6 m up at 100 m from the river, 16 at 250, 31 at 500 and 41 at 700. Built just so, it still looked level in every
  picture: a slope of one in ten does not show from the air, with the light on it. It is about twice as steep now (`floorRise`), and climbs in
  river terraces, benches with a soft bank between them (`terraced`), which show it best. Look from low by the water towards the walls.
  What stands on the floor has to rise with it, or the slopes at the walls' feet drown.
- **No stairs on a slope.** Ledges set at every so many metres of height were single and few while the floor was level. Once it
  sloped they lay in rows, a flight of stairs down to the river, and the banks of the terraces were steep enough to be drawn as bare red
  rock, in long parallel strips. Fewer and broken ones were no better: short red squiggles, worst of all in snow. Now
  only the foot of the rock has ledges, the open floor none, and its banks stay under a slope of about 0.65. After any
  change of slope look down on the floor from some 300 m up, in winter too: from low by the water it had looked natural all along.
- **Rock hanging in the air may be a hole in the rock behind it.** Rays that skimmed along a wall ran out of steps and showed the sky, and what
  lay beyond the hole seemed to float. Give the march far more steps first: if the hole closes, no shape is at fault. Rays going up
  now get as many steps again (`last` in `canyon_ray`); the others end on the ground anyway.
- **Measure how the river winds.** The first was a smooth, even wave: its bends all of a length and of a turn. Seven measures tell it
  from a real one, lengths in river widths. Real desert rivers: 1.3 to 2.9 times as long as the straight way, 15 to 37 from bend to bend
  with a spread of 0.5 to 1.0 of the mean, a turn of 65 to 146 degrees with a spread of 0.4 to 0.7, and the tightest bend
  of a radius of 2.5 to 4.2. Ours had a spread of 0.4 and 0.34, and no bend tighter than 7.3; now 0.57, 0.55 and 3.7. So: long
  straight reaches, then a tight bend, then a slack one. Its width varies too, and it lays sand inside its bends and cuts the bank outside.
- **The green belt is not one width.** A ribbon of even width looks drawn with a pen. It is broad on the insides of bends and on low ground, a
  fringe on the outside and where rock comes near: 12 to 120 m here, half of it under 27 (`beltOf`). It narrows, but never breaks off.
- **Test a season only once it is there.** Winter waits for the bare trees to load; a picture taken before shows summer.

## Reeds, pools and a wood all round, learned at the marsh

- **Everything appears at once.** Whatever a new land still waits for (its map, its plants' pictures, its shaders) goes into
  `awaitsLand` in `src/flock.ts`. The loading screen and `src/waiting.ts` then hold until it is there; nothing pops in.
- **Air and light must go through a crown.** Far crowns as solid shapes were called opaque blobs. Use the grown trees'
  pictures (`src/tree-baking.ts`) near and middle, in every season.
- **From high up one step of a ray skips thin reeds altogether.** Draw them from above with a picture of their own there.
- **A wood of trees that do not overlap shows its floor from above.** In summer put a lower surface of leaves between
  them. In winter let the snow show, and blend the floor into the crowns' colour with distance.
- **A bare crown far off whose twigs are finer than a pixel is a black dot.** Fade it to a haze. Bare trees near the
  eye need the finer pictures, and twigs that spring from the crown, not the trunk.
- **Stop the trees at the rim of the painted map**, or they stand on nothing.
- **Look at the landing page's own first view too**, in every season, not only at the game's.
- **Try the compatibility level**, which many phones have. It can be faked in Firefox. Whatever a shader reads, those that
  compute included, must be bound with `seen()` in `flock.ts`: one buffer that was not made the whole picture black.

## Before calling it done

- [ ] `npm run build` passes, and all ten versions of the shader compile, for each horizon
- [ ] Looked at in Firefox too, which reads shaders with other rules than Chrome. If there is
  only a plain grey ground, the browser fell back to the lightest shader: its console says why
- [ ] Every river and lake followed along both banks: the vegetation never breaks off, near or far
- [ ] Seen from straight above, no plants in rows or squares, by the river least of all; belt and river not of one width
- [ ] From low by the water, the ground plainly climbs away from the river
- [ ] Pictures looked at: every land touched, every season, shores close up
- [ ] And at dawn, noon, dusk, night and in a storm, all the way round, low and from high up
- [ ] Flown toward a wood, a hedge and a shore: nothing pops in or changes place
- [ ] Lands not meant to change look as they did
- [ ] Test dives: the falcon and its cameras stay above the ground
- [ ] Slope lift is about as strong as before, or changed on purpose
- [ ] Times of old and new, at 1280 by 800 and at 2560 by 1280, low views included
- [ ] First compile, old and new
- [ ] Tried with the compatibility level of WebGPU, and its stand-in lands looked at
- [ ] Tried on a phone. **This has not been done for any of this work yet**
- [ ] The ideas file says what is done, what it costs and what is left
