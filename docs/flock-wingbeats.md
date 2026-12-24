# How the flock birds beat their wings

How far up and down the wings of each bird of the Kind menu go, and how often. The
games take these from `beat` in `src/species-mesh.ts`. The birds of prey have their
own page, [raptor-wingbeats.md](raptor-wingbeats.md); the rules and the way of
counting are the same.

Angles are in degrees from level, on a line from the shoulder to the wing tip.
**Level** is steady flapping on the level. **Hard** is fleeing or a steep climb. How
far a figure can be trusted:

- **m** measured, in a published study
- **r** by a rule from other birds (see *Rules* on the birds of prey's page)
- **e** an estimate, by judgement

No angle here was read from photographs.

| Bird | Level: up / down | Level: beats a second | Hard: up / down | Hard: beats a second |
|---|---|---|---|---|
| Starling | 38 / 58, total m [2], split e | 9.9 m [1], 5 birds | 46 / 70 e | 11.4 e |
| Rook | 27 / 41 r | 3.7 m [1][3] | 43 / 66 e | 4.3 e |
| Jackdaw | 29 / 44 r | 4.6 m [1][3] | 46 / 70 e | 5.3 e |
| Swift | 46 / 65 m [4] | 7.2 m [1], 34 birds | 51 / 72 e | 8.3 e |
| House sparrow | 38 / 57 r | 13 m [5] | 46 / 68 e | 15 e |
| Feral pigeon | 30 / 44 r | 6.8 m [6] | 48 / 70 e | 7.8 e |
| Herring gull | 25 / 37 r | 2.8 m [1], 1 bird | 40 / 59 e | 3.2 e |

- *Starling*: in a wind tunnel at 12 m/s the tips moved 28 cm up and down at a span
  of 38.2 cm [2], which makes about 96 degrees in all; that 40% of it is above level
  is judged. That bird beat 13.3 times a second. Other tunnels gave 10.2 to 11.4, and
  11.5 to 16.3, both seen only in a search summary. The rate here is from wild birds,
  by radar; film gave 10.3 [1].
- *Rook, jackdaw*: between two studies. Radar gave 4.0 and 4.7 to 5.0 [1]; cameras at
  the roost gave 3.4 and 4.2, jackdaws in flocks 4.0 to 4.7 [3].
- *Swift*: the angles are from a wind tunnel, about 43 up and 67 down at 8.0 m/s, 46
  and 65 at 8.4, 54 and 64 at 9.2 [4]. There it beat 8.3 to 9.1 times a second, more
  slowly the faster it flew; wild ones by radar 7.2, others 8.1 to 8.8 [1]. The
  downstroke takes 52 to 53% of the beat, and on the upstroke the span shrinks to
  about 0.75.
- *House sparrow*: about 13, seen only in a search summary [5].
- *Feral pigeon*: 6.6 to 7.0 in flocks, 6.1 to 9.6 climbing and coming down, both as
  quoted in [6]. Alone it beats more slowly: 4.9 by radar [1], 4.9 to 5.2 in [6], 5.2
  wild and 6.7 in a tunnel [7]. The games show flocks, so the flock's figure is used.
- *Herring gull*: older counts gave 2.5 to 3.0, up to 4.0 landing (Condor, 1948). Yellow-
  legged and Caspian gulls: 2.7 and 3.2 [1].

No study was found that gives the angles of the rook, jackdaw, sparrow, pigeon or gull
in level flight. A pigeon in slow flight raises its wings about 86 degrees [8], and its
beat is greatest at take-off [9].

**Hard**: the four larger birds are taken to beat 1.6 times as far, about as the birds of
prey do. The starling and sparrow are given 1.2 and the swift 1.1, since they beat far
already and would otherwise go past straight down; the swift's largest measured beat is
little more than its usual one. All beat 1.15 times as often. All of this is judged.

## Pauses, not shown yet

Few of these birds beat without a break, and each pauses in its own way:

- Starlings and swifts flap for a while and then glide; starlings also fold their wings
  for a moment (a bound).
- House sparrows bound: a burst of beats, then the wings shut.
- Rooks, jackdaws and pigeons beat steadily, and glide now and then.
- Gulls glide much of the time where the air rises.

This is general knowledge, not from the studies below. In the games all kinds still share
one pattern of beating with a glide now and then.

## In the games

- Between level and hard they go by how hard the bird works: its alarm, or in 3D its
  climb, from about 3° to 30° (`flock_work` in `common.wgsl`).
- The wing bends and lags as a bird of prey's does (`wing_raised` in `birds.wgsl`,
  `species_vertex` in `species.wgsl`), and the hand is drawn in and back on the way up.
  These amounts are judged. They leave more span on the upstroke than a real swift has.
- In 2D, seen from below, only the span shows, so the wings go 1.4 times as far
  (`WING_BEAT_2D` in `flock.ts`), but never past 83 degrees.
- Each bird beats up to 8% faster or slower than its kind.
- A sparrow beats up to 16 times a second, so at 30 frames a second a beat has only about
  two frames and looks like flicker; at 60 it has about four.
- The plain bird, and the user's own colours, beat as far as a starling but keep their
  old rate, 2.5 to 6 a second by speed. They stand for no real bird.

## References

1. Bruderer B., Peter D., Boldt A. & Liechti F. (2010), *Wing-beat characteristics of
   birds recorded with tracking radar and cine camera*, Ibis 152: 272–291, Table 1.
2. A starling in a wind tunnel: arXiv:1503.00166.
3. Ling H. et al. (2018), *Simultaneous measurements of three-dimensional trajectories
   and wingbeat frequencies of birds in the field*, J. R. Soc. Interface 15,
   10.1098/rsif.2018.0653. Seen only in a search summary.
4. Henningsson P., Spedding G. R. & Hedenström A. (2008), *Vortex wake and flight
   kinematics of a swift in cruising flight in a wind tunnel*, J Exp Biol 211: 717. The
   angles were read off its Figure 3.
5. Birds of the World, *House Sparrow*. Seen only in a search summary.
6. Taylor L. A. et al. (2017), on the wingbeats of homing pigeons; it quotes Usherwood et
   al. (2011) for flocks and Berg & Biewener (2008) for climbing.
7. Krishnan et al. (2022), J. R. Soc. Interface, 10.1098/rsif.2022.0168, Table 2.
8. Usherwood J. R. et al. (2005), on pigeons in slow flight.
9. Berg A. M. & Biewener A. A. (2010), *Wing and body kinematics of takeoff and landing
   flight in the pigeon*, J Exp Biol 213: 1651.
