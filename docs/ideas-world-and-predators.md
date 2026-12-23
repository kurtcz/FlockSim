# Ideas: landscapes, seasons, predators and the game

Written in December 2026. Nothing here is decided; it is a list to pick from,
as [ideas.md](ideas.md) is. Each part ends with a recommendation. How rival
games fare, and what that says about our chances, is in
[competition.md](competition.md).

**How far to trust the facts.** Those with a number like [1] come from the
sources at the end, read as search summaries and abstracts, not whole papers.
Everything else about nature is general field-guide knowledge and should be
checked before it is shown to players. It is written from a Central European
point of view.

**Effort**: S is a contained change, M touches several files, L is a new system.

## In short

| Question | Answer |
| --- | --- |
| More vegetation in the Mountains? | Yes, in belts by height. Good value |
| Four seasons? | Yes. The strongest idea here: it changes every landscape and decides which birds are about |
| More predators? | Yes, but first make room in the code for more than two |
| More landscapes? | Yes: coast first, then lakes and river; dense forest and desert later |
| The city? | Keep it and rebuild its street plan. It is a real hunting ground |
| Do our predators match their landscapes? | The falcon mostly. The hawk is the wrong kind of hawk for hunting flocks |
| Ground animals? | Not yet. First a flock feeding on the ground, flushed by the hunter |
| Lock the landing page behind the game? | No. Make the game more visible instead |
| Unlock predators one by one? | Yes for new ones; today's two stay open |

## 1. What is real

### Where falcons and hawks live

- **Peregrine**: open country and coasts with cliffs, and cities, where towers
  and chimneys stand in for cliffs. Czech pairs number roughly 130 to 140, some
  of them on power station chimneys [1]. In winter it follows its prey to
  coasts, wetlands and starling roosts. Our Sea, Mountains, Hills and City all
  suit it, though far out at sea it is only a passing migrant.
- **Our hawk** has broad wings, a brown back and rufous shoulders, and calls
  like a red-tailed hawk. It is in effect a buzzard or red-tail. Those live
  over farmland and wooded hills, so Hills is right for it and lower Mountains
  is fine. But they live mainly on voles and other small mammals [2], and are
  rarely a danger to a flock. Over open sea they do not hunt at all.
- **The hawk that does hunt flying birds** is the goshawk, or its small
  relative the sparrowhawk. Both live in woods and hedged farmland, and hunt
  from cover in a short burst. The goshawk also lives in cities: Berlin has
  an estimated 70 to 90 pairs [3].

**Done:** the goshawk is in, as a third bird beside the hawk and the falcon:
grey above, finely barred below, with rounded wings and a longer tail, and a
call of its own. The hawk stays as it was. The advice had been to turn it
into the goshawk; it could still be called a buzzard and left to soar, not hunt.

### Do predators hunt birds in cities?

Yes. Pigeons made up 32 % of the prey of urban peregrines studied in Warsaw
[4]; a study in Maribor gives about 65 % [5]. Goshawks in Berlin also eat many
pigeons [3], and sparrowhawks take sparrows and other small birds in gardens
and parks. Peregrines even hunt at night by city light: at the Empire State
Building 111 attempts were seen, with 37 catches, more of them in autumn when
migrants pass [6].

### Which of our birds belong in which landscape

| Bird | Hills | Sea | Mountains | City |
| --- | --- | --- | --- | --- |
| Starling | yes | near the coast, or on migration | low valleys | yes |
| Rook | yes | no | no | winter roosts |
| Jackdaw | yes | sea cliffs only | rare; the alpine chough lives here | yes |
| Swift | summer | on migration | summer | summer |
| House sparrow | near villages | no | no | yes |
| Feral pigeon | yes | cliffs only | rare | yes, the typical one |
| Herring gull | sometimes | yes, the typical one | no | cities on a coast or river |

The Sea is the weakest match, because only the gull is truly at home on open
water. A coast would mend it for starlings, jackdaws and pigeons at once.

### Which predators hunt in our landscapes

"Real" means it regularly hunts flying birds there, "rare" that it can happen.

| Predator | Hills | Sea | Mountains | City |
| --- | --- | --- | --- | --- |
| Peregrine | real | real near coasts | real | real |
| Hawk as it is now (buzzard, red-tail) | rare | not real | rare | rare |
| Goshawk | real | not real | real in forest | real |
| Sparrowhawk | real | not real, passes over | real in forest | real |
| Merlin | real in winter | near coasts in winter | rare | rare |
| Hobby | real in summer | not real | rare | rare, edges |
| Common kestrel | rare; voles instead | not real | rare | real, small birds |
| Golden eagle | rare | not real | real, but not our birds | not real |
| White-tailed eagle | rare, at lakes | real near coasts | not real | not real |
| Harriers | real, low over fields | not real | rare | not real |

### Which predators hunt which of our birds

| Predator | Starling | Rook | Jackdaw | Swift | Sparrow | Pigeon | Gull |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Peregrine | real | rare | real | real | rare | real | rare, small gulls more |
| Goshawk | real | real | real | not real | rare | real | rare |
| Sparrowhawk | real | not real | rare | not real | real | rare, females | not real |
| Merlin | real | not real | not real | not real | real | not real | not real |
| Hobby | rare | not real | not real | real | rare | not real | not real |
| Common kestrel | rare | not real | not real | not real | real | not real | not real |
| Golden eagle | not real | rare | rare | not real | not real | rare | rare |
| White-tailed eagle | not real | rare | rare | not real | not real | rare | real |
| Harriers | real | not real | rare | not real | real | rare | rare |
| Hawk as it is now | rare | rare | rare | not real | rare | rare | not real |

### The combinations, sorted

Read these together with both tables above.

**Real, good for the game**

- Peregrine, pigeon, City: the classic one
- Peregrine, starling, Hills or City: at winter roosts
- Peregrine, jackdaw or pigeon, a rocky coast
- Peregrine, swift, Mountains or City, in summer
- Goshawk, pigeon, City or Hills
- Goshawk, rook or jackdaw, Hills
- Sparrowhawk, sparrow or starling, Hills or City
- Hobby, swift, Hills, on summer evenings
- Merlin, starling or sparrow, Hills, in winter
- White-tailed eagle, gull, coast

**Possible but rare**

- Peregrine, herring gull, Sea: a big, dangerous bird for a peregrine
- Peregrine, rook, Hills
- Hawk as it is now, any flock, Hills
- Golden eagle, jackdaw or pigeon, Mountains

**Not real**

- Hawk as it is now, any bird, Sea
- Any predator with rooks or sparrows, open Sea or high Mountains
- Goshawk or sparrowhawk, swift, anywhere: too fast and too high
- Hobby or merlin, rook, pigeon or gull: far too big for them
- Golden eagle, starling, sparrow or swift, anywhere

**Done:** every level of Falcon 3D has its own bird: starlings at sea and in
the storm, starlings, rooks, jackdaws and pigeons over the hills, swifts in
the mountains. Free flight offers only the birds that fit the land. Before,
the prey was whichever bird was last chosen in FlockSim's settings, so rooks
at sea did turn up. FlockSim itself keeps allowing everything.

**Still to do:** a "Realistic" mark in FlockSim's picker. (S)

**The first chapter stays at sea**, though it is the weakest landscape: it is
now "just off the coast", where peregrines do hunt starlings, and rivals over
the sea are falcons, not hawks. The player may still fly the hawk there; the
briefing says that a falcon is more at home. The coast (step 7) can take the
chapter over when it is built.

### What the game already has right

- Splitting one bird off pays. Peregrines at two roosts near Rome caught
  something in 23 % of 328 hunts, and did better against single birds than
  flocks [7]. Goshawks too did worse against flocks of more than ten
  pigeons, and lived by surprise [8].
- Attack from above works: modelled high, fast dives catch agile prey more
  often [9].
- Raptors were present at about 30 % of more than 3,000 recorded starling
  murmurations, and those were bigger and longer when they were [10].
- Waves, blackening, splits and flash expansions are described responses to a
  hunting peregrine [11].

## 2. More vegetation in the Mountains

**Before:** only single firs, stands of firs, conifers on the crests, meadows
and boulders. A tree in the mountains was a simple cone, while the Hills used
the baked tree pictures, and the bushes too belonged to the Hills alone.

**Done, the first step:** plants now change with height, from what we already
had. Beech, birch and spruce with green bushes low down; then spruce and pine;
smaller, sparser and some dead trees toward the tree line; above it dark
thickets of dwarf pine with alpenrose in flower; then flowers in the grass,
scree, rock, lichen and patches of snow. The thickets are one shape cut from
bent noise, so neighbours merge and no grid shows. Near trees use the baked
pictures, far ones stay cones. The shape of the land is unchanged, so the
rising air is too.

**Left, the second step:** larch and dwarf pine as baked trees of their own.
Also not done: the avalanche paths, fallen trunks, reeds and the hut below.

**In nature** plants change with height. That gives variety with a reason:

| Belt | What grows | How |
| --- | --- | --- |
| Valley | beech, birch, spruce, bushes by streams | existing tree pictures and bushes |
| Forest | dense spruce, some pine and larch | existing spruce and pine; larch is new |
| Tree line | small, crooked, scattered trees | same trees, smaller and sparser |
| Above it | dwarf pine (kosodřevina), alpenrose | low dark lumps, like the bushes |
| High meadow | grass, flower patches, scree | ground colour |
| Top | rock, lichen, snow patches | ground colour |

Also: avalanche paths, bare strips down through the forest with young birches;
fallen trunks and dead grey spruces; reeds around lakes; a clearing with a hut.

**Watch out for:** the tree atlas has room for only two more kinds: use them
for larch and dwarf pine. Baked trees cost more than cones, so keep cones far
away and use pictures near. Measure frame time before and after.

**Recommendation:** do it in two steps. First belts, bushes and colours from
what exists (M, done), then larch and dwarf pine (M).

## 3. Four seasons

There is no season now, only a few crowns that have already turned. A season
setting, with "Today's date" as one choice, would change the look of all lands.

| | Look | Birds and hunters |
| --- | --- | --- |
| **Spring** | fresh pale green, blossom, snow on the tops, full streams | swifts arrive around May; birds in pairs and small groups |
| **Summer** | deep green, ripe crops, haze, strong thermals | swifts and hobbies; young starlings in flocks |
| **Autumn** | turned leaves, ploughed fields, mist, low sun | migration; flocks grow |
| **Winter** | snow, bare trees, frozen lakes, short days, weak thermals | great starling and rook roosts; merlins; no swifts or hobbies |

Two details worth having: conifers stay green except larch, which turns gold
and drops its needles; and snow lies by height and on the shaded side, not as
one white sheet.

**Where it goes in the code:** colours for `canopy`, `TREE_LEAVES`, `CROPS`,
`farmland`, `floor_colour`, `MEADOW` and `FOREST`; the snow line for `SNOW`; and
the sun's path and the thermal strength. Bare trees are the hard part: they
need a second baked atlas without leaves, made only when winter is chosen. Snow
and frost on the city can wait.

**In the game** seasons are chapters that feel different: summer has lift and
swifts, autumn a stream of migrants, winter weak lift but huge flocks.

**Recommendation:** autumn first, as mostly colour (M). Then winter, with snow
and bare trees (L). Spring and summer follow cheaply from these.

## 4. More landscapes

| Land | Why | Birds and hunters | Effort |
| --- | --- | --- | --- |
| **Coast** | joins the sea and hill renderers we have; cliffs give lift; mends the odd birds at sea | gulls, jackdaws, pigeons, starlings; peregrine, merlin, white-tailed eagle | L, best value |
| **Big lakes** | the mountains and hills already have small ones; reed beds are real starling roosts | starlings, gulls, later ducks; marsh harrier, hobby, white-tailed eagle | M |
| **Rivers** | a line to follow through any land; a flight path for levels | as the land around | M, as part of Hills, not a land of its own |
| **Dense forest** | a new way to fly: gaps, clearings, ambush | pigeons; goshawk, sparrowhawk | L; needs collisions with trees |
| **Desert** | very different look, great thermals, dunes, rock towers | sandgrouse, pigeons; lanner, saker | M to L; none of our birds but the pigeon is typical |
| **Wetland, tidal flats** | the true home of wader flocks, which twist and flash | dunlin or knot (new birds); peregrine, merlin | M |

The last one is an addition to the list. It is flat, so it is cheap to
draw, and wader flocks are nearly as famous as starlings.

New lands must go at the end of `LANDSCAPES` in `src/flock.ts`, because the
saved setting is an index. For Falcon 3D a land also needs its height known to
the updraught code, as Hills and Mountains have.

**Recommendation:** coast first, then a lake with reeds and a river in Hills.

## 5. The city

**Why it looks too regular:** streets lie on a square grid (`BLOCK`), hardly
bent; every fourth is an avenue; every house is equally wide; each cell gets
its own church, park or square; and tower blocks stand in the middle of their
cells. It is drawn as decoration under the flock and has no real relief, no
updraughts and no place in Falcon 3D. It is offered only in development builds.

**What would make it look grown, not stamped:**

1. **Streets first.** Irregular blocks with unequal sizes (a Voronoi pattern
   with moved points), and a few long main roads cutting across them.
2. **An order from the middle out:** old town with a square and crooked lanes,
   then closed blocks with courtyards, then villas with gardens, then towers,
   warehouses and railway at the edge.
3. **Houses joined into rows**, 0.5 to 2 times today's width, with varied
   heights and roofs, sometimes a gap.
4. **Rare things stay rare:** one cathedral and a few churches in the whole
   city, one big park, not one of each per cell.
5. **Streets follow the river**, with quays and few bridges.
6. **Trees** in streets, courtyards and parks, from the existing pictures.

**To fly in it**, buildings must also be known to the CPU for collisions and
lift: air rises along a wall facing the wind, and over warm roofs. High flight
above the roofs is the simpler start; flying between towers comes later.

**Why bother:** it is the most truthful setting for a falcon and pigeons. A
"City lights" chapter, a night hunt over a lit city in autumn, would be real
[6] and unlike anything else in the game.

**Recommendation:** keep it hidden until the street plan is rebuilt (L), then
use it above the roofs with the peregrine and pigeons. Do not patch the grid
with more noise.

## 6. More predators

### What each would add

A new predator is worth it only if it **flies differently**.

| Predator | Czech | What is different in play | Verdict |
| --- | --- | --- | --- |
| Peregrine | sokol stěhovavý | highest, fastest dive; wide turns | have it |
| Eurasian goshawk | jestřáb lesní | ambush and short burst, strong, tires soon | **done**, beside the hawk |
| Eurasian hobby | ostříž lesní | light and agile; chases swifts, swallows and dragonflies [12] | **yes, first new one** |
| Eurasian sparrowhawk | krahujec obecný | small, low, hedge-hopping, surprise | **yes** |
| Merlin | dřemlík tundrový | long low chase, follows every turn | **yes** |
| Golden eagle | orel skalní | huge, soars for free, slow to turn; long slanting attack | yes, for its feel; needs prey such as ptarmigan |
| White-tailed eagle | orel mořský | flying barn door over water; gulls and fish | with the coast |
| Common kestrel | poštolka obecná | hovers | with ground hunting |
| Gyrfalcon | raroh lovecký | biggest falcon, fast in level flight, snow | bonus, winter |
| Saker | raroh velký | steppe; low and fast; mostly ground squirrels | bonus |
| Lanner | raroh jižní | desert and dry hills; hunts in pairs | with the desert |
| Marsh harrier | moták pochop | slow, low, over reeds | later, as an AI hunter at the lake |
| Hen / northern harrier | moták pilich | slow, low, over fields; common at starling roosts [10] | later, as an AI hunter |
| Bald eagle | orel bělohlavý | near to the white-tailed eagle | a repaint at most |
| Wedge-tailed eagle | orel klínoocasý | near to the golden eagle; Australia | a repaint at most |
| Cooper's hawk | jestřáb cooperův | near to goshawk and sparrowhawk; America | skip |
| Sharp-shinned hawk | | near to the sparrowhawk; America | skip |
| Red-tailed hawk | káně rudoocasá | what our hawk resembles; mostly mammals | keep only as a soaring extra |
| American kestrel | poštolka pestrá | near to the common kestrel | skip |

The list gave *raroh obecný* for the gyrfalcon; the usual Czech name should be
*raroh lovecký*. Check before it goes in the game.

### What it costs in the code

The room for more kinds is made (M, done): each has one record in `raptors.ts`,
with its shape, size, flight, hunting figures, name and picture, and the shaders
get the figures as a table. A kind's size counts in how it is drawn, how it
hunts and how it carries its prey. The hawk and the falcon are as they were.

Each record also lists the prey and the lands of the real bird, after the tables
above. The prey is not used yet: every kind still hunts whatever flies. The
lands give only the briefing's word that a falcon is more at home over the sea.
Rivals in Falcon 3D are still falcons over the sea and hawks elsewhere, so hawks
hunt swifts in the mountains, which real ones don't.

Each new kind needs its record, a `Shape` in `raptor-mesh.ts`, plumage in
`birds.wgsl`, a call that we may legally use, and tuning (M each). The falcon's
outline was measured from a lanner photo, so a saker, lanner or gyrfalcon would
be cheap.

## 7. Hunting animals on the ground

**In favour:** it is what most raptors do, and it would give the kestrel,
eagles and buzzard an honest job. **Against:** FlockSim is about flocks. Ground
hunting needs animals, their movement, places to hide, and close ground that
holds up to a look from two metres. It is nearly a second game.
The goshawk (done) is the first kind added this way. It hunts in FlockSim by
turns with the other two, and can be chosen in Falcon 3D. Its outline, wing,
tail, beak and legs were measured from photographs on Wikimedia Commons and
checked against published sizes, and its colours and barring were painted beside
the same photographs. No bird is to be made from memory. How it flies is our
judgement of what is written about it: the tightest turns, the slowest dive, and
soon tired. Its call is a recording of a real one. Left: goshawks among the
rivals.


**What makes it realistic**

- Finding is most of the hunt, not catching. A kestrel hovering finds 6 to 7
  voles an hour, from a perch 0.3 [13].
- Surprise decides. Shadow, height and approach from behind cover matter.
- Prey freezes, runs for its hole, or zigzags. Hares double back.
- Most attacks fail, and the prey must fit the hunter: voles for a kestrel or
  buzzard, hares and marmots for a golden eagle.

**What makes it fun**

- **Hover** as a skill: hold still against the wind by balancing, and the
  longer it is held, the more clearly the grass shows movement.
- **Reading signs:** moving grass, a marmot's whistle, tracks in snow.
- **A decision:** drop now, or go lower and risk being seen.
- **Pulling out** in time, close to the ground.
- Short rounds. Realistic waiting is dull; show an hour as a minute.

**The better first step: a flock on the ground.** Starlings, rooks and pigeons
feed on fields and squares. The goshawk comes in low behind a hedge; the later
they see it, the closer it gets; then the whole flock bursts up. It uses the
birds we have, shows a flock taking off, which we never see now, and is how
goshawks really hunt.

**Recommendation:** landed flock (M to L) first. Then a kestrel and voles as a
small separate prototype, one field and one minute long. Go on only if the
hover is fun. Leave out blood and suffering, as now.

## 8. Should it all become a game?

The proposal: visitors get Falcon 3D, and today's landing page opens only once
the game is finished.

**Against locking it**

- Watching the flock is the heart of FlockSim, and what people share. Most
  visitors stay a few minutes and few would finish 25 levels, so nearly all
  would never see it.
- Old links and mentions would lead to something else.
- The watching page needs no skill, so it is open to people who cannot or do
  not want to play.
- Progress lives in the browser. Clearing it would lock people out again.

**In favour of the idea behind it:** a goal and a reward make people stay, and
Falcon 3D is now easy to miss as a small link.

**Recommendation:** two equal doors on the first page, **Watch** and **Play**,
with the flock moving behind them (S). Let the game add things to the
watching page, never take them away: a new predator met in the game becomes
selectable there, or a finished chapter gives a scene, such as the night city.
On itch.io, where people come to play, the game can open first.

**What the competition adds** (see [competition.md](competition.md)): pages for
watching a murmuration are now many, while no full game about hunting a living
flock was found. That speaks for making **Play** more prominent, and still not
for locking **Watch**.

## 9. Unlocking predators

Yes: a new bird is a better reward than a star, because it changes how the
game plays. Hawk and falcon are free today and players have them, so they
stay free. Each new bird opens with a chapter made for it. Reviews of Ultimate
Bird Simulator agree: players love unlocking birds, and complain when it takes
long.

| Order | Bird | Chapter | What it teaches |
| --- | --- | --- | --- |
| open | Peregrine | Sunset at sea, later the coast | height, dive, choosing one bird |
| open | Goshawk, and today's hawk | Warm air, Hills | tight turns, surprise |
| 1 | Hobby | Summer evening, swifts | following a fast, agile bird |
| 2 | Sparrowhawk | Hedges and gardens, autumn | cover and ambush |
| 3 | Merlin | Winter fields, starlings | long low chase, stamina |
| 4 | Golden eagle | Mountains in winter | soaring, patience, weight |
| end | White-tailed eagle, gyrfalcon | bonus flights | reward for finishing |
| apart | Kestrel | the ground game | hovering |

The order goes from easy to demanding and from high to low flight. Rules
to keep: a bird opens after about half of a chapter's stars, not all; an opened
bird can be used in free flight and in earlier levels; levels made for one bird
say so; and typing "unlock" still opens everything. Merlin needs stamina, so
see the soaring idea already set aside for Falcon 3D.

## 10. Suggested order

1. **Prey that fits each level** (S). Done, see section 1.
2. **Watch and Play on the first page** (S).
3. **Mountain vegetation, first step** (M). Done, see section 2; larch and dwarf
   pine are left.
4. **Room for more predators in the code** (M), then **the goshawk** (M). Done,
   see section 6.
5. **Autumn** (M).
6. **Hobby and the swift chapter** (M): the first unlocked bird.
7. **Coast** (L).
8. **Winter** (L), with the merlin.
9. **Landed flocks** (M to L), with the sparrowhawk.
10. **New city plan** (L), then the night chapter.
11. Golden eagle, lakes, kestrel prototype, desert.

Before the larger steps, the small ones in
[competition.md](competition.md), section 6, are worth more: telling people the
game exists, and watching a few of them play its first two minutes.

Steps 1 to 3 do not depend on each other. Step 4 must come before any new
predator.

## Sources

"Not confirmed" means that the figure came from a search summary and that the
link was not opened to check that it is the same study.

1. [Peregrines at Czech power stations](https://cc.cz/elektrarnu-ma-letos-v-rodnem-liste-33-sokolich-mladat-populace-ohrozenych-dravcu-diky-tomu-sili/)
2. [GWCT, diet of common buzzard chicks](https://gwct.org.uk/research/paper-summaries/comparing-the-methods-used-to-assess-the-diet-of-common-buzzard-chicks/): small mammals 52 % on nest cameras
3. [Goshawks in Berlin](https://www.10000birds.com/eurasian-goshawks-in-berlin.htm); also [Discover Wildlife](https://www.discoverwildlife.com/animal-facts/birds/goshawks-berlijn)
4. [Prey of urban peregrines, Warsaw, Acta Ornithologica 36(2)](https://bioone.org/journals/acta-ornithologica/volume-36/issue-2/068.036.0201/Feeding-Activity-and-Seasonal-Changes-in-Prey-Composition-of-urban/10.3161/068.036.0201.short)
5. [Peregrine diet, Maribor, Acrocephalus 2018](https://reference-global.com/article/10.1515/acro-2018-0004), 64.6 % by number; not confirmed
6. Night hunting at the Empire State Building, Wilson Journal of Ornithology 118(1), 2006. See also [night feeding at UK urban nests](https://research-information.bris.ac.uk/en/publications/night-time-nestling-provisioning-in-urban-peregrine-falcons/)
7. [Zoratto et al., peregrines hunting starlings in Rome, Journal of Avian Biology](https://openpolar.no/Record/crwiley:10.1111%2Fj.1600-048x.2010.04974.x/Details)
8. [Kenward 1978, goshawk attacks on woodpigeons](https://scilit.com/publications/4ba93b84963a794a55c245fe5dffbc8d)
9. [Mills et al. 2018, physics of the stoop](https://doi.org/10.1371/journal.pcbi.1006044)
10. [Goodenough et al. 2017, starling murmurations](https://pmc.ncbi.nlm.nih.gov/articles/PMC5476259)
11. [Storms et al. 2019, escape patterns of starlings](https://pmc.ncbi.nlm.nih.gov/articles/PMC6404399)
12. [Eurasian hobby, Wikipedia](https://en.wikipedia.org/wiki/Eurasian_hobby)
13. [Kestrel hunting methods, Journal of Experimental Biology 155](https://cob.silverchair.com/jeb/article-pdf/2579077/jexbio_155_1_519.pdf)

Not found: how large a share rooks and jackdaws have in the goshawk's diet,
swifts in the hobby's, or gulls in the white-tailed eagle's. Those cells of the
tables are judgement.
