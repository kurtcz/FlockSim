# Falcon 3D: the chapters

One chapter teaches one thing. This file has two parts:

- **[Target](#target)**: the campaign to build toward. It merges the earlier
  plans here with Gemini's six biome ideas (December 2026).
- **[Current](#current)**: what is in the game today, and where each chapter goes.

Levels are in `LEVELS` and `CHAPTERS` in `src/falcon3d.ts`. Which predator really
hunts which bird is in [ideas-world-and-predators.md](ideas-world-and-predators.md),
section 1. Nothing in the target is decided or built unless it says so.

## Target

### Rules of the design

1. **One bird, one technique, one place.** No technique is the main lesson twice.
   The peregrine leads five chapters, because it really does live in all five
   places, but it hunts differently in each, and never twice running.
2. **Neighbours differ** in predator, land, season and time of day.
3. **Only real hunts.** The predator, prey, land, season and method must belong
   together in nature. What is doubtful is marked, and is checked before it is built.
4. **Hours say where the sun stands**, not a clock time: the game's sunrise and
   sunset do not move with the season.
5. **Three to five levels a chapter.** The first shows the technique, the middle
   ones change one thing (wind, prey, goal), the last tests it. A chapter with fewer
   ideas gets fewer levels.

### The campaign at a glance

**Needs**: *ready* = today's birds, lands and rules, with levels to retune;
*mechanic* = a new kind of prey or hunt; *land* = a new landscape too.

| # | Chapter | Predator | Prey | Land | Season | Time | Technique | Needs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Sunset at sea | peregrine | starlings | sea, just off the coast | winter | sunset | split one off, stoop | ready |
| 2 | Unseen | goshawk | woodpigeons, rooks, starlings, feeding | farmland | autumn | early morning | approach behind cover | built |
| 3 | White cliffs | peregrine | jackdaws, pigeons | chalk coast | spring | late morning | climb on the sea wind | ready |
| 4 | Summer evening | hobby | swifts, martins | hills | summer | late afternoon to dusk | follow every turn | ready |
| 5 | Red walls | peregrine | swifts, pigeons | red canyons | spring | midday | thermals, then a very long stoop | ready |
| 6 | Winter fields | merlin | starlings, later larks | snowy farmland | winter | afternoon | long level chase | ready |
| 7 | Over the ridge | golden eagle | marmots; hares | mountains | summer | morning | hide behind the land | mechanic |
| 8 | Hedges in blossom | sparrowhawk | house sparrows, starlings | hedges, orchards, gardens | spring | afternoon | hedge-hop, two-second burst | ready |
| 9 | White on white | gyrfalcon | ptarmigan | snowy mountains | late winter | midday, low sun | flush it, then outlast it | mechanic |
| 10 | The plunge | osprey | fish | lake or sheltered bay | early autumn | calm morning | hover, aim, feet first | mechanic |
| 11 | Reedbed | marsh harrier | voles, frogs, young coots | reeds and pools | summer | evening | slow quartering, sudden drop | land |
| 12 | The tide | peregrine | dunlin | estuary | winter | grey day, by the tide | surprise from the shore | land |
| 13 | The hover | kestrel | voles | rough meadow on a slope | autumn | windy afternoon | hold still in the wind | mechanic |
| 14 | The waterhole | lanner, a pair | doves, sandgrouse | dry country | summer | early morning | wait, then hunt as two | land |
| 15 | Winter storm | white-tailed eagle | coots, sea ducks, gulls | rough sheltered coast | winter | midday to dusk | wear it down in gusts | mechanic |
| 16 | Clear the runway | falconer's bird | starlings, rooks, gulls: moved, not caught | big airport | late summer | dawn to sunset | herd a whole flock | land |
| 17 | City lights | peregrine | night migrants, pigeons | lit city | autumn | night | strike up out of the dark | land |
| 18 | The great roost | the player's choice | starlings | reedbed, or the hills | winter | sunset to dark | everything | ready, in a first form |

### The chapters

#### 1. Sunset at sea

- **The hunt:** starlings gather over a coastal roost on winter evenings, and
  peregrines come for them [1].
- **To master:** choose a bird at the flock's edge, split it off, stoop.
- **Levels:** no rivals; a larger flock; few misses; a rival falcon; two rivals
  as the light goes.
- **State:** retuned (see Current, 1).

#### 2. Unseen

- **The hunt:** a goshawk comes in low behind hedges at birds feeding on stubble.
  It depends on surprise, and does worse against big flocks, which see it sooner.
- **To master:** the approach. Use hedges, trees, dips in the ground and the low
  sun; do not drop fast in the open.
- **Levels:** starlings and one long hedge; rooks with lookouts; the sun as cover;
  woodpigeons, a larger flock; two fields, choose one.
- **Later, elsewhere:** the same approach at birds feeding on cliff tops and ledges, on
  the coast and in the canyons, as single levels in chapters 3 and 5.
- **State:** built, all five levels (see Current, 2). Feral pigeons stand in for
  woodpigeons.
- **Doubt:** no study was found showing that rooks post sentries. The game's lookouts
  are birds at the edge of the flock with their heads up, and players are told no more
  than that. Big flocks see a goshawk sooner: its surprise of woodpigeons fell as the
  flock grew [17].

#### 3. White cliffs

- **The hunt:** peregrines nest on the same cliffs as jackdaws and pigeons, and
  take them as they fly out.
- **To master:** ride the sea wind up the face, wait above, dive on birds crossing
  below.
- **Levels:** ride the wind; high dives on pigeons; a wind that shifts; points
  with a rival; stamina only from rising air.
- **State:** retuned, but the wind does not shift yet. The gull level is gone: a herring
  gull is a rare and dangerous prey for a peregrine.

#### 4. Summer evening

- **The hunt:** the hobby is one of the few birds that catch swifts and martins in
  the air [2]. It hunts mostly by day, so the chapter starts in the afternoon and
  only ends at dusk.
- **To master:** stay behind a bird that turns hard.
- **Levels:** as today. A calm opening level catching **dragonflies** would be true
  to life and an easy way in (small new prey).

#### 5. Red walls

- **The hunt:** on the Colorado Plateau, swifts are the peregrine's commonest prey:
  26 % of the remains in one study, with series of stoops through up to a kilometre
  of height [3].
- **To master:** find a thermal over the hot plain, circle up for free, then spend
  all that height in one long stoop beside the wall.
- **Levels:** climb; pigeons over the plain; swifts along the rim; high dives only;
  stamina only from rising air.
- **From Gemini:** the peregrine and the canyon. **Not** threading slots at full
  speed: peregrines stoop past walls through open air, they do not slalom between them.
- **Replaces** Warm air as the thermal lesson. Warm air stays for devices that
  cannot draw the canyons. The swift here should be the white-throated one: a repaint.

#### 6. Winter fields

- **The hunt:** merlins winter on open lowland and run small birds down.
- **To master:** come up level behind a bird with full stamina, and hold on
  through its turns.
- **Levels:** as today, moved to the afternoon, ending as the starlings go to roost.
  Later, larks that climb as they flee, so the chase goes upward (new bird; check
  the behaviour first).

#### 7. Over the ridge

- **The hunt:** the golden eagle's commonest method is a low flight along the
  slope, some 5 to 15 m up, below the skyline, ending in a short glide [4]. Marmots
  are its staple in the Alps [5]; surprise decides, before they reach a burrow.
- **To master:** keep a ridge between you and the colony, and cross it before the
  whistle.
- **Levels:** one marmot, one ridge; a colony with a sentry; a slope with several
  ways in; a **winter coda** after mountain hares, which run and double back (hares
  are real prey; how eagles hunt them in winter was not confirmed).
- **Until it is built** today's High snows stays in this place. Its flocks of
  jackdaws are the least true hunt in the game, and go when marmots come.

#### 8. Hedges in blossom

- **The hunt:** in the nesting season the male sparrowhawk hunts for the whole
  family [6]. He takes mostly small birds, the larger female starlings.
- **To master:** fly below the hedge top, hop over, and strike within two seconds.
- **Levels:** one hedge; along the orchard rows; few misses; a combo; young
  starlings, noisy and careless, in late May.
- **State:** retuned to spring, with sparrows as the main prey; the jackdaw level is gone:
  too big. Unlike chapter 2, the prey is flying or in the hedge, and the approach takes
  seconds, not minutes.

#### 9. White on white

- **The hunt:** gyrfalcons fly low over the ground and surprise ptarmigan; when the
  first strike misses, a long tail-chase follows [7].
- **To master:** follow the ground to flush a white bird from white snow, then
  outlast it, often downhill.
- **Levels:** find and flush; the long chase; a bird that drops into the snow and
  sits still; drifting snow.
- **Not a second merlin chapter:** the prey is hidden and alone, and finding it is
  half the hunt. The mountains should look like northern fells, not the Alps, where
  there are no gyrfalcons.

#### 10. The plunge

- **The hunt:** the osprey flies slowly over water, hovers, then plunges feet first
  [8]. Wind-roughened water makes it harder.
- **To master:** read shadows under the glare, wait for a fish near the surface,
  correct on the way down, and lift off heavy.
- **Levels:** calm lake; moving fish; glare; ruffled water; carry the fish home past
  a thief (a white-tailed eagle: likely, to be checked).
- **From Gemini:** the osprey and wind as the hazard. **Not** skimming the waves:
  that is nearer to how sea eagles fish.

#### 11. Reedbed

- **The hunt:** the marsh harrier flies low and slow, wings in a V, and drops into
  the reeds on voles, frogs and young water birds [9].
- **To master:** go slowly without stalling, look straight down, turn and drop in an
  instant.
- **Levels:** voles at the edge; frogs in the pools; coots that bunch together and
  dive; the food pass, dropping prey to the mate in the air.
- **From Gemini**, nearly as it was. The same land serves chapter 18.

#### 12. The tide

- **The hunt:** peregrines on winter dunlin. In one bay, surprise attacks succeeded
  24 % of the time and open attacks 9 %; near the shore 44 %, over the flats 11 % [10].
- **To master:** time and place. The tide pushes the flock toward the shore; come
  from behind the saltmarsh when they are close to it.
- **Levels:** rising tide; high tide, flock in the air; the ebb, when they settle
  and grow careless; a merlin as rival.
- **Why it matters:** wader flocks turn dark and flash white together. It is the
  nearest thing to a murmuration, and a new look for the flock.

#### 13. The hover

- **The hunt:** the kestrel hangs in the wind, often in the lift of a slope, with its
  head still, and drops on voles.
- **To master:** balance against gusts; the steadier you hold, the clearer the grass
  shows movement; go down in steps.
- **Levels:** steady wind; gusts; almost no wind, when hovering costs far more;
  hunting from a post to save strength.
- **From Gemini**, where it came first. As a short, calm prototype it can be built at
  any time; if it proves easy and fun, move it to place 2.
- **Finding the vole** is the biggest risk: from 10 m it is about a dozen pixels on a
  desktop screen. Ideas to test first: worn runs that show where to hover; a view that
  narrows and drains of still colour as you hold steady; a rustle; a vole that runs in
  bursts and leaves a fading trail. These are game aids, not claims about kestrel sight.

#### 14. The waterhole

- **The hunt:** doves and sandgrouse fly in to drink in the morning. Pairs of lanners
  have been seen to wait on perches until the crowd was largest [11]. Paired attacks
  did better than single ones in the Negev [12].
- **To master:** patience, then teamwork: your mate flushes, you catch.
- **Levels:** doves, alone; doves, with the mate; sandgrouse, fast and wary; the
  mate dives first and you read where they break.
- **Care:** this is Africa or the Middle East, not the red canyons, whose junipers and
  cottonwoods are American. It needs its own dry land, perhaps on the canyon's code.

#### 15. Winter storm

- **The hunt:** a white-tailed eagle harries water birds until they are exhausted
  [13]. A pair may do it together.
- **To master:** hold your line in gusts, pass again as the bird comes up, and know
  when to give up.
- **Levels:** one coot; a tight raft of birds; a gull taken by surprise; the gale.
- **Replaces** The storm, whose gusts it keeps. Starlings murmuring in a gale at sea
  were not convincing. Needs birds that dive.

#### 16. Clear the runway

- **The work:** airports do fly trained falcons and hawks to move flocks. The rules,
  levels and landscape are in section 12 of the ideas.
- **To master:** press a flock one way, whole, in time for the planes.
- **From Gemini:** the airfield, and a gyrfalcon as one choice: Toronto has used them,
  as a falconer's bird, not a wild one. **Not** the barn owl, which hunts voles at
  night and moves no flocks, nor flying through jet blast: falconers keep clear.

#### 17. City lights

- **The hunt:** peregrines hunt by city light at night: 111 attempts and 37 catches
  were seen at the Empire State Building, more in autumn when migrants pass.
- **To master:** wait in the dark on a tower, pick a bird lit from below, strike.
- **Levels:** pigeons at dusk; migrants in the beams; mist, when birds circle the
  lights; before dawn.

#### 18. The great roost

- **The hunt:** peregrines, sparrowhawks and marsh harriers all come to one winter
  starling roost [1].
- **To master:** pick the right bird for the moment: above the flock, below it, or
  over the reeds as it pours down.
- **Levels:** three, each hunted by a different bird; then one long last hunt from
  sunset into the night, with the others as rivals.
- **Until the reedbed is built** Last light stands in, over the winter hills.

### Bonus flights

One level each, opened at the end, for birds whose hunt would repeat a chapter.

| Bird | Prey | Land and season | Time | Why not a chapter |
| --- | --- | --- | --- | --- |
| Saker | starlings; ground squirrels later | spring steppe | dawn | low level chase, near the merlin's. Starlings are a large part of its food for some weeks in early spring [14] |
| Bald eagle | coots | half-frozen lake, winter | morning | near the white-tailed eagle. One was seen to give up after four passes at most [15]: a natural limit |
| Hawk (red-tailed) | ground squirrels | red canyons, summer | afternoon | soars and drops; its true home, and an honest job for it |
| Eleonora's falcon (new bird) | migrating songbirds | Mediterranean cliffs, early autumn | dawn | many falcons hunt together over the sea, and raise their young on the autumn migration [16]. Worth a chapter if the bird is ever made |

### What happened to Gemini's ideas

| Its chapter | Verdict | Where |
| --- | --- | --- |
| Uplands, kestrel hovering | taken | 13 |
| Sea cliffs, osprey | taken, moved to calm water, plunging instead of skimming | 10 |
| Marshlands, marsh harrier | taken | 11 |
| High peaks, golden eagle | taken, but low behind ridges, not high stoops, as its main method | 7 |
| Red canyons, peregrine | taken, with open stoops and thermals instead of threading slots | 5 |
| Airfield, gyrfalcon or barn owl | taken for any falconer's bird; no owl, no jet blast | 16 |
| One signature bird to each biome | taken as a rule of thumb, not strictly: farmland has several real hunters | all |

### New mechanics, and what each opens

| Mechanic | Opens | Effort |
| --- | --- | --- |
| Birds feeding on the ground (begun) | 2, 12, 14, part of 16 | M to L |
| Ground animals: small, in grass, with a drop to the ground | 13, 11, hawk and saker bonus | M |
| Ground animals that run, watch and have burrows | 7 | L |
| A lone bird that hides, flushes and flees | 9 | M |
| Fish: seen through water, plunge, heavy take-off | 10 | M |
| Birds that sit on water and dive | 15, 11, bald eagle bonus | M |
| A partner that hunts with you, not against you | 14 | S to M: rivals exist |
| Moving a flock instead of catching | 16 | M |
| Hovering | 13, 10 | M |

New birds of prey: kestrel, osprey, marsh harrier. New prey: woodpigeon, lark,
dunlin, ptarmigan, dove, sandgrouse, coot, vole, marmot, hare, fish. Each has to come
from photographs and measurements. The efforts are estimates.

### In which order to build

1. **Retune what exists** (done, December 2026): 1, 3, 4, 5, 6 and 8, plus 18 in its
   first form. Mostly seasons, hours, prey and level lists. This alone ends most of the repetition.
2. **Finish Unseen** (2) (done, December 2026).
3. **The eagle and hare test** (7): one slope, one ridge. It decides whether hunting
   ground animals from behind the land is fun. See *Next step* below.
4. **Gyrfalcon** (9), then **osprey** (10): lands that exist, one new prey each. Before
   the osprey, a small hover test (13), whose hover and drop it reuses.
5. **Reedbed** (11), which also gives chapter 18 its true home.
6. **Marmots** (7), the largest of the ground hunts.
7. **Estuary** (12), **storm** (15), **waterhole** (14).
8. **Airport** (16), after its rough test, and **city** (17), after its new plan.

Until a chapter is ready its place is simply skipped. Birds still open with about
half a chapter's stars.

### Next step: the eagle and hare test

**Built, in development only, and not yet played by hand** (30 December 2026). Step 3
of the order above. The menu has a "Hare test (dev)" button. The plan below it is the
one first proposed, kept for the ridge check's numbers; where the two differ, this is
what was built.

**Decided on the way:** 1 to 3 m is too low to fly; woods count as cover; the eagle
flies about 10 m over the land; and the hunt is **high, then drop**, as more fun than
a low approach alone. Golden eagles are told to spot a hare from high up, then drop
behind a ridge and come in low ([account](https://icarusfalconry.co.uk/golden-eagle/),
not checked).

**The play**

| Step | The player does | The game does |
| --- | --- | --- |
| Soar | nothing, or steers | wheels the eagle some 100 m up, too high for the hare to see |
| Look | flies about over the land | tips the view down while the eagle is up high; no mark yet |
| Find | comes within about 60 m of the hare over the ground, with it on screen | blinks a small dot on it three times, then puts the mark over it, as over a flock on the ground, and keeps it |
| Drop | steers down, well off, behind a rise or a wood | keeps about 10 m over the land once neither up nor down is held |
| Strike | dives on it and grabs | seen from far, the hare runs and gets away |

**No zoom (tried, not fun).** An eagle eye that magnified the middle of a downward look
was built and taken out again (30 December 2026). The normal view and the mark do the
finding now. The eagle starts heading inland, out of reach of being picked out.

**The hare:** a brown sitting gull stands in for it. It sits, sits up, and now and then
walks a little, keeping out of the woods. It sees an eagle 40 m off, and a fast drop does not
catch its eye (with 70 m, doubled while dropping, every descent was seen and lost); seen from within
30 m the chase lasts, seen from farther it is soon gone. It waits in one of five
clearings, each with some cover on some sides.

**Checked, by script in the browser:** no mark at the start; three blinks and
then the mark once near, with the hare not seeing the eagle up high. A catch and both end cards were checked before the zoom was taken out. The
clearings were picked from the ground's and the woods' heights.

**Not checked:** how it feels to fly; a controller; touch; Firefox; a whole hunt in one
go from the soar to the catch, unseen.

**Open questions**

- **Is the way in right now, or too easy?** By script, twelve descents from 40 to 120 m
  off: none was seen from farther than 24 m. Land and woods hardly matter to it.
- **Is 60 m the right reach for picking it out?** Shorter makes a longer search.
- Once dropped there is no way back up to 100 m in this hunt.

**What:** one slope, one ridge, one hare, a golden eagle, in development only. Come at
the hare unseen behind the land, then take it as it runs. A first taste of chapter 7,
with a hare because it needs no burrows, colony or sentry.

**The question it answers:** is it fun to use the mountain itself as cover? It says
nothing about hovering, which waits for its own test before the osprey.

**Two approaches.** The main one, which the test is built round, is the contour
flight: low along the ground, some 5 to 15 m up, hidden by the ridge until a short
last drop [4]. A second to try afterwards is a high soar, then a long, shallow glide
at a hare in the open. It is told of from 50 m up or more, which is not checked; the
game's ceiling is only about 30 m over low ground, so here it would be a lower glide.

**The play** (the contour flight)

| Step | The player does | The game does |
| --- | --- | --- |
| Find | follows the mark | shows where the hare sits and how far |
| Approach | flies low, with a ridge between | the Seen bar stays still while the land hides the eagle |
| Cross | tops the ridge close to the hare | the bar fills; the nearer and higher, the faster |
| Strike | drops on it | if seen from far, the hare runs, jinks and doubles back |

**How to build it**, each step tried before the next. Numbers are first guesses, in
world units (1 is about 10 m).

1. **A way in**, as the feeding flock's test had (commit 82c4e8a): a `HARE` level
   beside `PRACTICE` in `src/falcon3d.ts`, and a menu button under
   `import.meta.env.DEV`. Mountains, summer, morning, calm, `bird: 'eagle'`, with
   `flush` set so that the Seen bar and the approach work as in Unseen.
2. **Does a ridge hide?** `landAt` asks for the hills' ground
   (`groundAt(x, z, true, …)`); it must ask for the mountains' there, and `coverAt`
   must not use the hills' hedges. Then pick a slope with a ridge 3 to 6 from the
   hare, and check what `inSight` says from both sides. **If no place on the mountains
   hides an eagle well, stop and settle that first.**

   **Checked (30 December 2026), on the winter mountains: a ridge does hide, if the
   eagle keeps very low.** Worked out from the ground's heights, for hares all over
   the middle of the land and an eagle on every side. The share of those places where
   the land alone hides it:

   | Eagle over the ground | 20 m off | 30 m | 40 m | 60 m |
   | --- | --- | --- | --- | --- |
   | 1 m | 33 % | 48 % | 58 % | 69 % |
   | 3 m | 13 % | 27 % | 36 % | 48 % |
   | 5 m | 4 % | 13 % | 21 % | 33 % |
   | 10 m | 0 % | 2 % | 5 % | 13 % |

   - The land round the middle rises and falls only some 5 m. **The contour flight's
     5 to 15 m is too high here**; the test needs 1 to 3 m.
   - Still there are good places. At 3 m, the best way in stays hidden to within 20 m
     for one hare in two, and to within 30 m for four in five. One to build on:
     the hare at x 0.5, z 2.5, come at from the +x side, hidden to about 8 m.
   - The woods would hide much more, but the eagle flies through the mountains' trees
     as if they were not there.
   - A hare now sees 26 m at most (`SEES`), less than where the ridge starts to matter.
     It has to see some 60 to 100 m.
   - Not checked: summer's ground and water (the test is set in summer), and whether
     it can be flown that low without fighting the controls. Some of the places counted
     may be on a lake.

   **1 to 3 m is too low to fly (decided). What would work higher:** measured again
   over all the ground the eagle may fly over, lakes left out. The share of hares with
   a way in that stays hidden from 60 m off to within 30 m (in brackets, to within 20 m):

   | Eagle over the ground | As the land is | Woods hide too | Ground twice as tall | Three times |
   | --- | --- | --- | --- | --- |
   | 5 m | 70 % (38 %) | 94 % (75 %) | 96 % (79 %) | 99 % (89 %) |
   | 10 m | 21 % (3 %) | 51 % (17 %) | 75 % (45 %) | 92 % (69 %) |
   | 15 m | 5 % (0 %) | 16 % (1 %) | 51 % (18 %) | 77 % (47 %) |

   - **Woods hide too:** no change to the land. At 10 m the eagle is over the trees, so
     they need not be solid. But they are scattered trees, and this counts each wood as
     a solid bank: the hare may seem blind to an eagle in plain view through a gap.
   - **Taller ground** works best, but changes how every winter mountain level looks
     and flies, unless only this level gets it.
3. **The still hare:** one animal written to the flock each frame on the ground, as
   the feeding birds are (`settle` and `feed`), so that the ring and the catch may work
   unchanged. A plain stand-in shape at first. It sits, and now and then moves a little
   or sits up.
4. **The running hare:** seen, it bolts across the slope, faster than the eagle can
   turn with it, with a sharp turn every second or two. It never leaves the ground, so
   its path is worked out here, not by the flock's rules. A miss leaves it running and
   the eagle low: one more pass, then it gets away.
5. **The card** says from how far it saw you, and whether you caught it.

**It passes if**, after several goes:

- you choose your way in, and different ways give different results;
- the eagle can fly low along the slope without fighting the controls;
- you can tell when you are hidden without watching only the Seen bar;
- the chase after a running hare is catchable but not sure.

**If it passes:** the hare from photographs and measurements, then marmots with their
burrows and sentry, and chapter 7. **If it fails:** High snows stays, and the
gyrfalcon (9) is next.

### Sources and doubts

Read as search summaries, not whole papers. Facts without a number are from
[ideas-world-and-predators.md](ideas-world-and-predators.md) and its sources, or are
general field-guide knowledge; check them before they are shown to players.

1. [RSPB Minsmere](https://community.rspb.org.uk/placestovisit/minsmere/b/minsmere-blog/posts/whoops-and-murmurs) and [Newport Wetlands](https://community.rspb.org.uk/placestovisit/newportwetlands/b/newportwetlands-blog/posts/recent-sightings-16-10-23---15-11-23-starlings-in-their-thousands), hunters at starling roosts; piers as roosts: [Woodland Trust](https://www.woodlandtrust.org.uk/blog/2018/11/starling-murmurations/)
2. [Woodland Trust, hobby](https://www.woodlandtrust.org.uk/trees-woods-and-wildlife/animals/birds/hobby/); mostly active by day: [Afrotropical Bird Biology, 2022](https://journals.uct.ac.za/index.php/ABB/article/download/v2_1/v2_1)
3. [Peregrines along the Colorado, Southwestern Naturalist 54(3)](https://bioone.org/journals/the-southwestern-naturalist/volume-54/issue-3/MH-19.1/Foraging-Ecology-of-Peregrine-Falcons-Falco-peregrinus-Along-the-Colorado/10.1894/MH-19.1.full) and [Western Birds 37(3)](https://sora-dev.unm.edu/sites/default/files/journals/wb/v37n03/p0149-p0155.pdf); which figure is from which was not checked
4. [Dietary biology of the golden eagle, Wikipedia](https://en.wikipedia.org/wiki/Dietary_biology_of_the_golden_eagle)
5. [Alpenzoo Innsbruck](https://alpenzoo.at/en/?p=7707): marmots almost half of its prey
6. [BTO, sparrowhawk](https://bto.org/understanding-birds/birdfacts/sparrowhawk) and [Birdfact](https://birdfact.com/articles/sparrowhawk-hunting)
7. [Gyrfalcon attacks, bioRxiv 2020](https://www.biorxiv.org/content/10.1101/2020.10.06.328260v2.full.pdf); ptarmigan: [Condor 68(5)](https://sora.unm.edu/sites/default/files/journals/condor/v068n05/p0517-p0519.pdf)
8. [VIMS, osprey feeding](https://www.vims.edu/bayinfo/ospreycam/about/feeding/); wind: [Avian Report](https://avianreport.com/osprey-feeding/)
9. [WWT, UK raptors](https://www.wwt.org.uk/discover-wetlands/wetland-wildlife/uk-raptors) and [Country Life](https://www.countrylife.co.uk/out-and-about/dogs/the-marsh-harrier-britains-wetland-loving-bird-of-prey-that-used-to-only-visit-our-skies-seasonally)
10. [Dekker 2003, Journal of Raptor Research 37(2)](https://sora.unm.edu/sites/default/files/journals/jrr/v037n02/p00091-p00097.pdf) and [Dekker and Ydenberg 2004, Condor](https://www.sfu.ca/biology/wildberg/NewCWEPage/papers/DekkerYdenbergCondor04.pdf), Boundary Bay, Canada
11. [University of Cape Town, waterholes in Namibia](https://science.uct.ac.za/media/197660): seen with doves; the same with sandgrouse is our inference
12. [Lanners in Israel](https://cris.bgu.ac.il/en/publications/foraging-habits-hunting-and-breeding-success-of-lanner-falcons-fa-2/)
13. [Peregrine Fund, white-tailed eagle](https://peregrinefund.org/explore-raptors-species/eagles/white-tailed-eagle) and [oiseaux.net](https://oiseaux.net/birds/white-tailed.eagle.html), with coots as an example
14. [Saker LIFE, Hungary](https://sakerlife3.mme.hu/en/node/31)
15. [Wilson Bulletin 101(3), Lake Mattamuskeet](https://sora.unm.edu/sites/default/files/journals/wilson/v101n03/p0494-p0496.pdf)
16. [Diet of Eleonora's falcon in the Aegean, Diversity 2024](https://www.mdpi.com/1424-2818/16/9/538). Dawn is our choice, not confirmed
17. [Kenward 1978, hawks and doves: goshawk attacks on woodpigeons](https://scilit.com/publications/4ba93b84963a794a55c245fe5dffbc8d)

## Current

What is in the game now, after the December 2026 retune (step 1 of the build order).
It used today's birds, lands and rules only. A **Now** line says where the game still
differs from the target.

### Where each goes

| Today | Levels | Opens after | In the target |
| --- | --- | --- | --- |
| Sunset at sea | 1 to 5 | open | 1 |
| Unseen | 6 to 10 | level 2 | 2 |
| White cliffs | 11 to 15 | open | 3 |
| Summer evening | 16 to 20 | level 11 | 4 |
| Red walls | 21 to 25 | open | 5 |
| Winter fields | 26 to 30 | level 21 | 6 |
| The high snows | 31 to 35 | level 15 | 7, once there are marmots |
| Hedges in blossom | 36 to 40 | level 23 | 8 |
| The ridge | 41 to 45 | level 13 | dropped: 3 teaches slope wind and 5 has the swifts. Kept until there is something to put in its place |
| The storm | 46 to 50 | level 43 | 15, with an eagle and water birds |
| The great roost | 51 to 55 | level 48 | 18 |
| Bonus flights | 56 to 60 | level 55 | white-tailed eagle to 15, gyrfalcon to 9, lanner to 14; saker and bald eagle stay |

Warm air is a stand-in for Red walls, on devices that cannot draw the canyons
(`STAND_IN` in `src/falcon3d.ts`). Last light and Hedges and gardens are gone.

### In every chapter: birds that rest

Birds that have been on the wing for about two minutes come down in parties, rest, and
take off again; a hunter that comes near sends the party up at once. Where they rest
suits the kind: open field or snow away from cover, the ground beside a hedge
(sparrows), the edge and ledges of cliffs and canyon walls, a skerry at sea. Swifts
never land. A resting party can be hunted, but no goal asks for it outside Unseen.
How it looks and what it is taken from is in [birds.md](birds.md), *On the ground*.

### Built

#### 1. Sunset at sea (levels 1 to 5)

- **Predator and prey:** peregrine, starlings
- **Land, season, hours:** open sea, winter, 19:06 to 20:00 (sunset is at 19:36)
- **To master:** split one bird off the flock and take it in a dive. Then with few
  misses, then with one and two other falcons after the same flock.
- **Now:** the player may fly any opened bird.

#### 2. Unseen (levels 6 to 10)

- **Predator and prey:** goshawk, and sparrowhawk in the last level, lent for the
  level; starlings, rooks and pigeons feeding on the ground
- **Land, season, hours:** hills with fields and hedges; autumn, 07:30 to 11:00, and
  winter, 15:00 in the last level
- **To master:** the approach. Come behind hedges and trees, or out of the low sun;
  be within a few metres when they see you. Each catch comes from a new flock.
- **Levels:**

| Level | Birds | What is new |
| --- | --- | --- |
| 6 | 260 starlings | hedges hide you; the birds are less watchful |
| 7 | 100 rooks | seven lookouts stand round the edge, heads up, and see farther |
| 8 | starlings | the low sun as cover |
| 9 | 420 pigeons, a wider flock | many eyes: they see you sooner |
| 10 | 260 starlings in two fields | sparrowhawk. A hedge between; the big flock sees farther, the small one is harder to pick from |

- **Finding them:** a mark over each flock gives its distance, at the screen's edge
  when the flock is out of view, and a few birds at a time flutter up and settle.
- **Removed for now:** the cliff-top and canyon-rim levels, until chapters 3 and 5
  take them. The game can still feed birds at an edge; the two levels are in git
  (commit 409c435).
- **Now:** woodpigeons are drawn as feral pigeons. Stars are saved by level number,
  so stars won on the old levels 7 to 10 show on the new ones.

#### 3. White cliffs (levels 11 to 15)

- **Predator and prey:** peregrine; jackdaws and pigeons
- **Land, season, hours:** chalk coast, spring, 09:30 to 13:30
- **To master:** climb beside the cliffs on the sea wind, then attack from above.
- **Levels:** ride the wind; pigeons in a row; high dives; points with a rival;
  stamina only from rising air, with two rivals.
- **Now:** the wind does not shift.

#### 4. Summer evening (levels 16 to 20)

- **Predator and prey:** hobby, swifts
- **Land, season, hours:** hills, summer, 16:00 to 20:24
- **To master:** stay behind a bird that turns hard, and keep steering after it.
- **Now:** no dragonflies or martins.

#### 5. Red walls (levels 21 to 25)

- **Predator and prey:** peregrine; pigeons and swifts by turns
- **Land, season, hours:** red canyons, spring, 10:30 to 15:18
- **To master:** circle up for free in the hot air over the plain, then spend that
  height in one long dive.
- **Now:** the swift is drawn as the common one, not the white-throated, though
  level 22's briefing names the white-throated.

#### 6. Winter fields (levels 26 to 30)

- **Predator and prey:** merlin, starlings
- **Land, season, hours:** snowy hills, winter, 13:00 to 20:00
- **To master:** the long level chase: come up behind, start with full stamina,
  and run the bird down.
- **Now:** no larks.

#### 7. The high snows (levels 31 to 35)

- **Predator and prey:** golden eagle, jackdaws (rarely taken by real eagles,
  whose usual prey is on the ground: see target chapter 7)
- **Land, season, hours:** mountains, winter, 10:00 to 19:00
- **To master:** patience and weight: soar, line up from far off, dive long and
  shallow.

#### 8. Hedges in blossom (levels 36 to 40)

- **Predator and prey:** sparrowhawk; house sparrows, and starlings in the last level
- **Land, season, hours:** hills with hedges, spring, 13:00 to 18:00
- **To master:** stay low where the flock does not look, then dart up at the
  last moment. The burst is short.
- **Now:** sparrows have no voice of their own and chatter as starlings do. No
  gardens. They fly in six separate flocks, but not from hedge to hedge.

#### 9. The ridge (levels 41 to 45)

- **Predator and prey:** peregrine, swifts
- **Land, season, hours:** mountains, summer, 07:00 to about 13:00
- **To master:** ride the wind where it rises against a slope.

#### 10. The storm (levels 46 to 50)

- **Predator and prey:** peregrine, starlings
- **Land, season, hours:** rough sea, summer, 14:00 to 19:00, under darkening cloud
- **To master:** hold your line in gusts.

#### 11. The great roost (levels 51 to 55)

- **Predator and prey:** starlings; a sparrowhawk, a merlin and a peregrine lent for
  one level each, then the player's own bird for two
- **Land, season, hours:** hills, winter, 18:36 to 22:00
- **To master:** all of it: from below, on the level, from above, then for points,
  then twelve birds from sunset into the night.
- **Now:** hills, not a reedbed.

#### 12. Bonus flights (levels 56 to 60)

Five birds, each on a hunt of its own.

| Bird | Prey | Land | Season | Hours | To master |
| --- | --- | --- | --- | --- | --- |
| White-tailed eagle | gulls | sea (a coast would suit it better) | summer (winter is ideal) | 07:30 to 08:30 | one well-lined drop |
| Gyrfalcon | jackdaws (grouse and seabirds in life) | mountains | winter | 11:00 | outflying on the level |
| Saker | starlings (ground squirrels and pigeons in life) | hills | autumn | 09:00 | the low fast run |
| Lanner | pigeons | hills (dry country is ideal) | summer | 15:00 to 16:00 | hunting as a pair |
| Bald eagle | gulls | rough sea (lakes are ideal) | summer (winter is ideal) | 16:30 to 18:30 | keeping height in gusts |
