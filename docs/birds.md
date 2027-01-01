# The real birds of the Kind menu

Each bird in the Kind menu has its own model (`src/species-mesh.ts`) and plumage
(`src/shaders/species.wgsl`). *Plain, sky colour* and the user's own colours keep
the generic bird.

What is **sourced** comes from the references below. The rest, marked **field
guide**, is general field-guide description: the RSPB, BTO, Cornell's All About
Birds, Wikipedia and BirdForum Opus agree on it, but it has no single citable
measurement. In flight legs are tucked away and too small to see; they are drawn
only on birds that stand on the ground (below). The swift has none: it never lands.

## Shape

Each is drawn at its real size beside the starling (the Bird size slider on the Flock tab sets
the starling's): by sqrt(length × span), the rook is 2.3 times a starling,
the jackdaw 1.7, the swift 0.9, the sparrow 0.67, the pigeon 1.7 and the gull
3.3 (the woodpigeon and white-throated swift by the same rule). Its personal space grows or shrinks with it.

Aspect ratio is span² / wing area for both wings. In the mesh it is measured by
integrating each wing's chord along the span. The values below are what the
meshes produce.

| Bird | Length / span (cm) | Aspect ratio: model | Aspect ratio: source |
|---|---|---|---|
| Starling | 21 / 37 | 6.4 | 6.4: chord 6 cm, span 38.2 cm (arXiv 1503.00166) |
| Rook | 46 / 90 | 6.9 | no measurement found; set near the jackdaw's and other corvids' |
| Jackdaw | 35 / 68 | 6.2 | 6.07: area 0.055 m² (PeerJ 2495) |
| Swift | 16.5 / 40 | 10.3 | 10.3: area 0.014 m², mean chord 3.7 cm (Henningsson & Hedenström, PMC3104350) |
| House sparrow | 15 / 23 | 4.5 | about 4 (Wikipedia, *Lift-to-drag ratio*) |
| Feral pigeon | 33 / 66 | 7.0 | about 7.0: area 0.062 m², semispan 0.33 m (PMC4058082) |
| Herring gull | 60 / 140 | 9.0 | 8–10 (Canadian Encyclopedia, *Bird flight*; Wikipedia, *Lift-to-drag ratio*) |
| Woodpigeon | 41 / 75 | not measured | no measurement found; the feral pigeon's build, scaled |
| White-throated swift | 16.5 / 35.5 | not measured | no measurement found; the common swift's wing, shortened |

Lengths and spans: **sourced** from the RSPB species pages, with Wikipedia as a
check.

The woodpigeon's length and span are Wikipedia's (*Common wood pigeon*: 38 to
44.5 cm, 68 to 80 cm); the white-throated swift's too (*White-throated swift*:
15 to 18 cm, 35.5 cm, a tail notched about 1 cm). Their shapes and plumage are
after photographs on Commons: *Woodpigeon (Columba palumbus) in flight
Rowant.jpg*, *Anflug einer Ringeltaube.jpg*, *Columba palumbus EM1B2020
(48009490303).jpg*; *White-throated Swift (Aeronautes saxatalis) in flight.jpg*,
*Aeronautes saxatalis, Patagonia Lake, Arizona 1.jpg* and *2.jpg*, *White-throated
Swift (Aeronaut saxatalis) (6814242340).jpg*. The woodpigeon's wingbeat rate is
an estimate, a little slower than the pigeon's. It has no voice of its own (the
pigeon's take-off), nor has the white-throated swift (the common swift's calls).

Field-guide shape:

- **Starling:** short, triangular, sharply pointed wings; a short square tail;
  a pointed head and a long slender bill.
- **Rook:** five splayed fingers; wings pinched in at the body; a rounded,
  wedge-ended tail; a peaked crown; a bare, pale base to the bill. The BTO and
  RSPB corvid guides describe these.
- **Jackdaw:** four shorter fingers; a round head on a short neck; a stout
  bill; a squarish tail.
- **Swift:** sickle wings longer than the body, swept back; a short forked
  tail; a tiny bill with a wide gape.
- **House sparrow:** short rounded wings; a stout conical bill; a big round
  head; a slightly notched tail.
- **Feral pigeon:** broad-based, pointed wings, held in a V when gliding; a
  broad square tail; a small head.
- **Herring gull:** a long arm and a pointed hand; a heavy bill, with an angle
  under it and a hooked tip; a square tail.

How far and how often each beats its wings is in
[flock-wingbeats.md](flock-wingbeats.md), with what is measured and what is not.

## The ptarmigan

Hunted in Falcon 3D's chapter White on white, and not in the Kind menu. A winter
bird, about 35 cm long with a span of 54 to 60 cm, drawn to the same scale as
the gyrfalcon: white, with a black outer tail, a dark bill and, in the male, a
black stripe through the eye. So that it can be seen on snow it is shaded
blue-grey, casts a shadow and leaves a trail of footprints. The shape was taken
from photographs.

## The eider

Winter storm's prey, afloat, and in the Sea free hunt: the common eider. 50 to 71 cm long
with an 80 to 110 cm span; a drake weighs about 2.2 kg, a female 1.9 kg; it dives 3 to
20 m (Wikipedia, Animal Diversity Web, BTO). The long sloping head and wedge bill, the
drake's white back, black flanks and cap, pale green nape and pink breast, and the
female's barred brown were taken from photographs. A raft holds drakes and females in the
share the level sets. The folded wing is laid over the body, and the colours are shaded
in `eider_plumage` (`src/shaders/species.wgsl`).

## The coot

36 to 38 cm long with a 70 to 80 cm span; slaty black with a
glossy black head, a white bill and frontal shield, and it escapes by short dives
(figures from Wikipedia).

Reedbed hunts it too, and the **young coot**, half grown and 20 cm long, after photographs.

## On the ground

Birds that have flown for long come down to rest (`src/rests.ts`), and the
flocks of Falcon 3D's chapter Unseen feed on the ground. The landing page's usual view
circles a painted backdrop with no ground to stand on, so there they stay up.

**Size.** A resting bird is drawn at a fifth of its size in the air
(`GROUND_SIZE`). True to the land it would be about 1/28, too small to see: flying
birds are drawn far larger than life. It grows and shrinks as it takes off and lands.

**Legs.** Length of the tarsus, and colour:

| Bird | Tarsus (mm) | Legs | Source |
|---|---|---|---|
| Starling | 28 to 30 | pinkish brown | Witherby, *Practical Handbook of British Birds* |
| Rook | 52 to 58 | black | Witherby |
| Jackdaw | 42 to 47 | black | Witherby |
| Feral pigeon | 31.6 | red | a study in Madrid; rock dove 26 to 35 (Wikipedia) |
| House sparrow | 16 to 25 | brown | Wikipedia |
| Herring gull | 53 to 75 | pink | Wikipedia; its feet are drawn without webs |

Stance after photographs on iNaturalist (rook 55326797, 232509869, 222678950, 8613621;
jackdaw 121937015, 18692335; pigeon 5114248; gull 270381676) and Commons (*Passer
domesticus male (8).jpg*, *House Sparrow Male Ground Ooty Sep26 OM3 0927.jpg*).

**Cliffs and canyons** (`src/perches.ts`). Most birds sit along the brink or on
ledges in the wall. Photographs show them following the rock's layers in rows, at every
height, on ledges hardly deeper than themselves: *A Curvy Line of Gannet Nests
(53109971058).jpg*, *Nests on a Rock Ledge, Bempton Cliffs.jpg*, *Guillemots at Berry
Head.jpg* (Commons); kittiwakes and murres, iNaturalist 37931070 and 389881304; a
jackdaw at a cliff's edge, 124384496. So the drawn rock is searched for every ledge
that a bird fits on, with room over its head. Jackdaws and pigeons stand in for the
seabirds of those photographs; none was found of pigeons on natural cliffs.
There they sit, as on a nest: the body all but level, the belly on the rock, the legs
out of sight, the head up. After a kittiwake on its nest, iNaturalist 173831300, and a
pigeon resting on gravel, *Columba livia - Zürichhorn 2010-11-04 16-28-10.JPG* (Commons);
the angle is judged by eye. The other kinds take the same pose; no photograph was found
of them sitting. No nests are drawn. Parties stay twice as long there as in a field.

**At sea** they rest on a skerry (`src/skerry.ts`), modelled mainly on *Skerry in
shallow water.jpg* (Commons). Birds of the flock's own kind live all over it
(`src/colony.ts`): most sit on nests, others sit on the bare rock or stand. They are not
of the flock and cannot be caught. A bird of prey within some 8 m puts them up; they circle
their island and settle where they were once it has been gone some seconds. The distances
and times are chosen by eye. The nests are herring gulls' scrapes, some 38 cm
across and lined with dry grass (All About Birds, *Herring Gull*, life history), drawn
smaller for smaller birds. That is liberty taken: starlings nest in holes, and no bird
there would be nesting in winter. The flock's own parties come down sooner than over land,
and grounded birds are painted pale from above as the flying ones are.

**Snow** is trodden where birds rest (`src/marks.ts`): lines of single prints that cross
and wind, and patches trampled bare. After, among others, *Bird tracks in the snow.jpg*,
*Bird Tracks - Cambridge, Ontario.jpg*, *American Crow (Corvus brachyrhynchos) Track on
Snow - Guelph, Ontario.jpg* and *Spuren Taubenfußabdrücke Hof 20240117 105102crop.jpg*
(Commons). The tracks belong to the place; no bird leaves its own as it walks.

**Shadows** fall only from birds on the ground, on a flat plane at their feet, so on a
narrow ledge one may reach a little past the lip. No cost could be measured: with 260
birds down, the median frame took 16.0 ms with them and 17.9 ms without, which is noise.

### The starling's poses

In the feeding flock the starlings stand, walk, probe the turf and look up,
then take off. It is the flying model posed by `species_vertex`: the body
tilted tail down when walking and head down when feeding, a little fuller than
in flight, the tail closed, the wings folded along the back with their tips
over the rump, on pinkish-brown legs with dark thighs.

Posed after two photographs on Wikimedia Commons: *European Starling
foraging.jpg* (Harald Nagel, CC BY-SA 4.0), walking, seen from the side, and
*Sturnus vulgaris Luco 20191216 t131554.jpg*, pecking. The angles and leg
proportions are judged by eye from them, not measured.

## Flocking

Each kind also has its own Rules (separation, personal space, alignment,
cohesion, view radius) and speeds, as factors on the plain bird's defaults
(`KIND_RULES` in `src/flock.ts`). Distances and speeds are counted in the
bird's own lengths, since they already grow with its size, so a gull flock
with every factor 1 is a starling flock made bigger. Moving a slider changes
only the kind being shown; the page remembers each kind's settings, and
Defaults puts them all back.

All of this is **field guide** (RSPB, BTO, All About Birds), with the flocking
studies below for starlings, pigeons and jackdaws. The factors are judgement,
checked against what the simulation does:

| Bird | How it flocks | Nearest bird (lengths) | In step* | Speed (lengths/s) |
|---|---|---|---|---|
| Plain | the defaults | 3.7–4.4 | 0.75–0.85 | 6 |
| Starling | a murmuration: close, turning together | 3.4 | 0.8 | 5.4 |
| Pigeon | a tight, wheeling flock, very much in step | 3.1 | 0.93 | 5.2 |
| Jackdaw | looser, tumbling | 3.6 | 0.9 | 4.0 |
| Rook | wide apart, straggling, slow | 6.3 | 0.88 | 2.9 |
| Swift | a screaming party: fast and apart | 8.1 | 0.83 | 5.1 |
| Sparrow | a small, untidy bunch, milling | 3.9 | 0.36 | 4.2 |
| Herring gull | the widest apart, slow and loose | 8.4 | 0.75 | 2.2 |

\* How closely a bird's heading matches its seven nearest neighbours', 0 to 1.
Measured in 3D with 500 birds and no birds of prey, about 7 simulated seconds
after a new flock.

Every bird keeps at least three of its lengths from the next, for its wings
(`WING_CLEAR`). So a personal space under that, which the plain bird's is,
changes little, and a kind that keeps its distance needs one well beyond it.

**Whom a starling follows.** By default every bird lines up with and draws
toward all it sees within its view radius, up to 64. Real starlings follow
their nearest six or seven, however far off. With Kind set to Starling, the
**Follows** setting under Rules offers that: *Nearest seven*. It looks up to
two view radii away for them. Personal space, room for wings and alarm still
come from all within view. It is off by default and the games never use it.
What it changes, measured, and what to try next are in
[competition.md](competition.md#a-closer-look-at-xltpwmurmuration).

**Where starlings stay, and what strays do.** Two more choices under Rules for
starlings, off by default and not in the games. That small flocks gather over
a shared roost before dark, and split and join as they fly, is well known; how
a bird decides to join is not, so the second is our guess.

- **Stays:** *Over the roost* draws a bird gently back when it is further from
  the middle than 0.4 of the way to the side of the box, harder the further
  off, along the ground only. Over the roost itself nothing pulls, so the flock
  does not bunch into a ball.
- **Strays:** with *Join the largest flock* a bird that has few others about it
  (fully below 8, not at all above 24, within two view radii), or has them
  mostly to one side, heads for the largest mass of birds it sees. A mass
  counts by how large it looks: its birds divided by the distance squared, a
  little more ahead than behind. Birds inside a flock ignore this.

Alarm weakens both, so fleeing comes first.

**Near a bird of prey** a frightened bird is never drawn toward it: not by its
neighbours, lining up with them or the roost, only by the edge of the box or the
wings beside it. If it is flying toward the hunter it turns off that way, so
none trails after one. And alarmed, it turns in an arc (up to 9 radians a
second, as *In arcs* below) whether or not that is chosen, except for Falcon
3D's last-moment dodge.

**How a starling turns, its spacing and its height.** Five more choices under Rules for starlings, off by
default and not in the games. No bird leads: each goes only by itself and those
it follows. What they do, measured, is in
[competition.md](competition.md#a-closer-look-at-xltpwmurmuration).

- **Copies:** with *Headings and turns* a bird also turns as those it follows
  are turning, at 0.9 of their mean, besides lining up with them. A bird's turn
  shows over 0.3 s. Real starlings pass turns from bird to bird (Attanasi et
  al. 2014); this simple form of it did not make a wave.
  With *Turns, with momentum* it doesn't line up at all: neighbours heading
  elsewhere change how fast it is turning, and it goes on turning until they,
  or about a second, stop it (Cavagna et al. 2015). Then a turn does travel
  through the flock, and the flock holds together. It works best without *In
  arcs*.
- **Flies:** *Wavering* lets each bird drift to either side in its own time,
  mostly a little, now and then up to 1.5 radians a second.
- **Turns:** *In arcs* lets a bird turn by no more than 3 radians a second, and
  up to 9 in alarm or at the edge of the box. These numbers are our guess.
  Slipping aside from another's wings is not held to it.
- **Spacing** (in 3D only): with *Loose* a bird wants more room on one side than
  on the other, up to 2.4 times what its wings need, and that side drifts about
  every 3 seconds. It slips aside to get it, without turning. With *Even* they
  settle into something like a lattice, which real flocks are not (Cavagna et
  al. 2008). The side and the numbers are our invention, not something seen in
  starlings. It works best with *Turns, with momentum*.
- **Height** (in 3D only): with *Level with others* a bird is drawn to the height
  of those it follows 5 times as hard as toward them sideways, and wants less
  extra room above and below than beside it. In alarm it does neither. The flock
  then spreads into a flat sheet, as real ones do, perhaps because climbing and
  diving cost them more than turning aside (Ballerini et al. 2008, on shape). The
  numbers are ours. Use it with *Turns, with momentum*: without, the flock splits
  into layers.

- Starlings: Ballerini M. et al. (2008), *Interaction ruling animal collective
  behavior depends on topological rather than metric distance*, PNAS 105(4).
- Starlings' turns: Attanasi A. et al. (2014), *Information transfer and
  behavioural inertia in starling flocks*, Nature Physics 10.
- Starlings' turns, the model: Cavagna A. et al. (2015), *Flocking and turning:
  a new model for self-organized collective motion*, J. Stat. Phys. 158.
- Starlings' spacing: Cavagna A. et al. (2008), *New statistical tools for
  analyzing the structure of animal groups*, Mathematical Biosciences (we
  read only its summary).
- Starlings' flock shape: Ballerini M. et al. (2008), *Empirical investigation of
  starling flocks: a benchmark study in collective animal behaviour*, Animal
  Behaviour 76 (we read only a summary).
- Pigeons: Nagy M. et al. (2010), *Hierarchical group dynamics in pigeon
  flocks*, Nature 464.
- Jackdaws: Ling H. et al. (2019), *Collective turns in jackdaw flocks*, Proc.
  R. Soc. B 286.

## Plumage, above and below

All of this is **field guide**: the RSPB, All About Birds, BirdForum Opus and
BirdGuides (for the rock dove's pattern).

- **Starling:** winter adult, as seen in murmurations. Black, glossed purple
  and green, and spotted with pale feather tips, thickest below and on the
  back. Its flight feathers are dark with buff edges. Its underwing is
  grey-brown.
- **Rook:** black with a blue-purple gloss. Its face is bare and greyish-white
  at the base of the bill.
- **Jackdaw:** dark grey-black, with a paler grey nape and sides of the neck
  and a pale eye. Its gloss is weaker than the rook's.
- **Swift:** sooty brown all over, scalloped faintly paler, with a pale chin.
  Its flight feathers are slightly darker than the rest of the wing.
- **House sparrow:** male.
  - Above: grey crown, chestnut behind the eye, back streaked black on
    brown, and one white wing bar on the median coverts.
  - Below: a black bib, pale grey cheeks and a greyish belly.
- **Feral pigeon:** a blue-barred bird, the rock dove's pattern.
  - Above: a pale grey wing with two black bars, a glossed green and purple
    neck, a white rump, and a dark band at the end of the tail.
  - Below: white wing linings.
- **Herring gull:** adult.
  - Above: a silver-grey mantle and wings, with a white trailing edge.
  - Wingtip: black primary tips, with white "mirrors" and white tips.
  - Bill and eye: a yellow bill with a red spot near the tip, and a pale eye
    ringed in orange.

No pattern is a regular grid or a set of parallel lines:

- Spots are scattered over warped cells.
- Rows of feathers are unevenly spaced. They bend, and fan out from the wrist
  across the hand and from the root of the tail.
- Each feather edge has its own width and wears unevenly along its length.
- Band borders waver.
- Each corvid finger has its own spread and bow.

## References

- RSPB species pages: starling, rook, jackdaw, swift, house sparrow, feral
  pigeon, herring gull, and *How to identify the crow family*.
- BTO Bird ID: corvids.
- Cornell Lab, All About Birds: European Starling, Rock Pigeon, Herring Gull.
- BirdForum Opus: Common Starling, Common Swift, House Sparrow, Rock Pigeon,
  European Herring Gull.
- BirdGuides, *ID tips: stock and feral rock doves*.
- Wikipedia: Common starling, Rook, Western jackdaw, Common swift, House
  sparrow, Rock dove, European herring gull, Lift-to-drag ratio.
- Starling wing chord and span: arXiv:1503.00166.
- Jackdaw wing area: PeerJ 4:e2495 (2016).
- Swift wing area and chord: Henningsson P. & Hedenström A. (2011),
  *Aerodynamics of gliding flight in common swifts*, J Exp Biol. PMC3104350.
- Pigeon wing area and semispan: PMC4058082.
- Flight speeds and wing measurements across species: Alerstam T. et al.
  (2007), PLoS Biology 5(8): e197.
- The Canadian Encyclopedia, *Bird flight* (gull aspect ratio).
