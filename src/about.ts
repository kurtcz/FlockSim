// The About dialog: what the page is, how it works, and the keys; FlockSim's, and Falcon 3D's.

import { version } from '../package.json';

const REPO = 'https://github.com/kurtcz/FlockSim';

// A recording's credit: its title and author linked to Freesound, and its licence.
function credit(id: string, author: string, title: string, of: string, licence = 'CC0'): string {
  const page = `https://freesound.org/people/${encodeURIComponent(author)}/sounds/${id}/`;
  const terms = licence === 'CC0' ? 'CC0' : `<a href="https://creativecommons.org/licenses/by/${licence.split(' ').pop()}/" target="_blank" rel="noopener">${licence}</a>`;
  return `<li>The ${of}: <a href="${page}" target="_blank" rel="noopener">${title}</a> by ${author} (${terms})</li>`;
}

// The recordings' credits, on both pages: both play them.
const SOUNDS = `  <ul class="about-sounds">
    ${credit('523896', 'steffcaffrey', 'One Thousand Birds', 'starlings')}
    ${credit('855714', 'Shuhmi', 'AmbBird_Rookery Breeding Season Urban Background', 'rooks', 'CC BY 4.0')}
    ${credit('612814', 'GeniusKevin', 'Group of jackdaw', 'jackdaws')}
    ${credit('706495', 'SEF7', 'House Sparrows chirping - large flock', 'sparrows')}
    ${credit('478455', 'Kinoton', 'Isolated Swift Calls', 'swifts')}
    ${credit('554806', 'Tom Corax', 'Colony Blackheaded Gulls Zwillbrock', 'gulls')}
    ${credit('616623', 'TRP', 'Pigeon flock fly away, wing flaps', 'pigeons')}
    ${credit('875513', 'loganzsound', 'Red Tailed Hawk Cries', 'hawk')}
    <li>The falcon: <a href="https://commons.wikimedia.org/wiki/File:%EB%A7%A4(Falco_peregrinus_Tunstall).ogg" target="_blank" rel="noopener">매 (Falco peregrinus Tunstall)</a>
      by the National Institute of Biological Resources, Korea (국립생물자원관), from Wikimedia Commons (<a href="https://www.mcst.go.kr/site/s_open/kogl/koglType.jsp" target="_blank" rel="noopener">KOGL Type 1</a>)</li>
    ${credit('866204', 'MichiJung', 'Birds of Prey: Eurasian Goshawk, medium loud alert calls', 'goshawk', 'CC BY 4.0')}
    <li>The hobby: <a href="https://commons.wikimedia.org/wiki/File:Falco_subbuteo_-_Eurasian_Hobby_XC469763.mp3" target="_blank" rel="noopener">Falco subbuteo - Eurasian Hobby XC469763</a>
      by Rafael Suleimanov, from <a href="https://www.xeno-canto.org/469763" target="_blank" rel="noopener">xeno-canto</a> by way of Wikimedia Commons (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>);
      <a href="/sounds/hobby.mp3">our version</a>, trimmed, filtered and levelled, is under the same licence</li>
    <li>The merlin: <a href="https://commons.wikimedia.org/wiki/File:Falco_columbarius_-_Merlin_XC77877.mp3" target="_blank" rel="noopener">Falco columbarius - Merlin XC77877</a>
      by Jonathon Jongsma, from <a href="https://www.xeno-canto.org/77877" target="_blank" rel="noopener">xeno-canto</a> by way of Wikimedia Commons (<a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener">CC BY-SA 3.0</a>);
      <a href="/sounds/merlin.mp3">our version</a>, trimmed, filtered and levelled, is under the same licence</li>
    <li>The sparrowhawk: <a href="https://commons.wikimedia.org/wiki/File:Accipiter_nisus_-_Eurasian_Sparrowhawk_XC467097.mp3" target="_blank" rel="noopener">Accipiter nisus - Eurasian Sparrowhawk XC467097</a>
      by Alvaro Ortiz Troncoso, from <a href="https://www.xeno-canto.org/467097" target="_blank" rel="noopener">xeno-canto</a> by way of Wikimedia Commons (<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a>);
      <a href="/sounds/sparrowhawk.mp3">our version</a>, trimmed, filtered and levelled, is under the same licence</li>
    <li>The golden eagle: <a href="https://commons.wikimedia.org/wiki/File:Golden_eagle.ogg" target="_blank" rel="noopener">Golden eagle</a>
      by Bubulcus, from Wikimedia Commons (<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>)</li>
    <li>The gyrfalcon: <a href="https://commons.wikimedia.org/wiki/File:Falco_rusticolus.ogg" target="_blank" rel="noopener">Falco rusticolus</a>
      by Bubulcus, from Wikimedia Commons (<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener">CC BY 3.0</a>)</li>
    ${credit('454146', 'kyles', 'rain porch light medium heavy', 'rain')}
    <li>The splash: <a href="https://bigsoundbank.com/splash-big-1-s1519.html" target="_blank" rel="noopener">Splash, Big #1</a> by Joseph SARDIN, from BigSoundBank (CC0)</li>
  </ul>
`;

// The dialog, under the page's name: the small card, and what "How it works" unfolds.
const page = (name: string, icon: string, details: string) => `
  <form method="dialog" class="about-close-form">
    <button class="about-close" aria-label="Close" title="Close (Esc)">×</button>
  </form>
  <div class="about-head">
    <img class="about-icon" src="${icon}" alt="" width="64" height="64" />
    <div>
      <h2>${name} <span class="about-version">${version}</span></h2>
      <p class="about-credits">
        © 2026 Tomáš Němec<br />
        <a href="${REPO}" target="_blank" rel="noopener">Source on GitHub</a> · MIT license
      </p>
      <button type="button" class="about-more">How it works</button>
    </div>
  </div>
  <div class="about-details" hidden>
${details}  </div>
`;

const FLOCKSIM = `  <p class="about-lead">
    Thousands of birds, each following three simple rules about the birds near it.
    Nobody leads, yet flocks form, turn together, split and merge.
  </p>

  <h3>Falcon 3D</h3>
  <p>
    The game: be the bird of prey just off the coast at sunset. Fly a hawk,
    a falcon, a goshawk, a hobby, a merlin, a sparrowhawk, a golden, white-tailed or bald eagle, a gyrfalcon,
    a saker, a lanner, an osprey or a marsh harrier; the arrows or the mouse steer, and Space dives on a bird below, or
    sprints after one level with you or a little above (the hawk, the eagles, the osprey and the harrier only dive).
    Steer down while you hold it, and it always dives. A short
    tutorial teaches the rest. <kbd>C</kbd> or <kbd>Tab</kbd> changes the camera,
    <kbd>T</kbd> the time of day, <kbd>W</kbd> the clouds and, in free flight,
    <kbd>Y</kbd> the season; drag with the
    right button, or swipe on a trackpad, to look around.
    A caught bird is carried off in the feet of yours.
    <a href="falcon3d.html">Play Falcon 3D</a> (or press <kbd>G</kbd>).
  </p>

  <h3>The rules</h3>
  <dl>
    <dt>Separation</dt>
    <dd>Move away from birds that are closer than your personal space.</dd>
    <dt>Alignment</dt>
    <dd>Fly the same way as the birds you can see.</dd>
    <dt>Cohesion</dt>
    <dd>Steer toward the middle of the birds you can see.</dd>
  </dl>
  <p>
    Near the edges of the screen, birds turn back toward the middle, gently at
    first and harder the closer they get. These are Craig Reynolds’ “boids”
    rules from 1986.
  </p>

  <h3>Birds of prey</h3>
  <p>
    Add up to five in the settings: brown hawks, falcons, grey goshawks,
    small hobbies, smaller merlins, blue-grey sparrowhawks, huge golden, white-tailed and
    bald eagles, pale gyrfalcons, brown sakers, rufous-crowned lanners and marsh harriers, by turns. A hawk, as we call them all here, does not bother with a straggler or a small party: it circles high over the
    flock, gliding, and waits for the birds to crowd together. Then it goes
    for one in the thick of them, flapping hard, or in 3D, more often, climbs
    over it, folds its wings and stoops on it from above, and swings back up.
    Birds near one flee, opening a hole about it, and the alarm passes from
    bird to bird, so a dark wave of panic runs through the flock. In 3D,
    birds that see a hunting hawk below them or level with them climb, as
    larks and pigeons do: flapping, they out-climb it, so a hawk that has not
    got above them first often has to give up its stoop. Nobody gets caught.
  </p>
  <p>
    You can hunt too. Press and hold the mouse button (or a finger) on the
    sky and move the pointer: the birds flee it. In 3D, where a drag turns
    the camera, press and keep still for a moment, until the pointer turns
    into a crosshair, then move it.
  </p>
  <p>
    How close a hawk, or your pointer, can come before the birds flee is the
    Fear radius in the settings: turn it up and they scatter wide, turn it
    down and they dodge only at the last moment. In 3D your pointer’s reach
    is a little shorter than a hawk’s, so the tunnel it opens stays narrow.
  </p>

  <h3>2D and 3D</h3>
  <p>
    In 2D you look up at a flat sky. In 3D the same rules run in a box of air,
    and the camera circles it: drag (or swipe two fingers on a trackpad) to
    look around, scroll or pinch to come closer, double-click or double-tap
    to go back to the first view, or press and keep still a moment to hunt.
    The arrows, + and − do the same from the keyboard. Each mode keeps its own
    settings, and the Controls page of the settings lists every key and
    gesture.
  </p>

  <h3>The sky</h3>
  <p>
    The sky follows your local time: a pale flock under the night sky, dark
    silhouettes against dawn, day, sunset and dusk. Pick a time in the settings
    to stay on one. The flock can also take the colour of a real bird:
    starlings, rooks, pigeons, gulls and others.
  </p>

  <h3>Sound</h3>
  <p>
    Turn it on with the speaker beside the About button, or M, and set how
    loud the birds and the wind are under Sound on the Scene page of the settings. You hear the
    birds whose colour the flock has (starlings for any other colour), louder
    and clearer the nearer the flock, and soft gusts of wind made up as it
    plays. Pigeons take off with a clatter of wings now and then, and when
    the flock takes fright, when the hawk cries too. In the 3D rain you hear it
    fall, harder in a storm. The recordings, here trimmed, filtered,
    levelled and looped, are shared on Freesound, Wikimedia Commons or
    BigSoundBank. Six
    birds have no recording of their own yet: the bald and the white-tailed
    eagle, the osprey and the marsh harrier borrow the hawk’s, the saker and the lanner the gyrfalcon’s:
  </p>
${SOUNDS}
  <h3>Other games</h3>
  <p>
    Tucked under More, beside Settings:
    <a href="herding.html">Herding</a>, in 2D, drives the flock into a ring
    with the pointer as the bird of prey they flee, over five levels;
    <a href="falcon.html">Falcon</a> is the hunt in 2D, flying toward the
    pointer and diving while the button is held. Three prototypes of a
    side-scroller, Migration, steer the flock through gaps between chimneys
    and round balloons, each in its own way:
    <a href="migration-leader.html">Lead bird</a> (tap to flap the leader, hold to call the flock in),
    <a href="migration-swarm.html">Swarm</a> (hold to climb and pack tight, let go to sink and spread) and
    <a href="migration-shape.html">Shape</a> (arrows: up and down, wider or taller).
  </p>

  <h3>Keys</h3>
  <dl class="about-keys">
    <dt><kbd>Space</kbd></dt><dd>Pause or resume</dd>
    <dt><kbd>R</kbd></dt><dd>Start the birds again</dd>
    <dt><kbd>S</kbd></dt><dd>Show or hide the settings</dd>
    <dt><kbd>Tab</kbd></dt><dd>Change the camera (3D): the whole flock, or with each bird of prey</dd>
    <dt><kbd>C</kbd></dt><dd>Change the angle on a bird of prey (3D)</dd>
    <dt><kbd>M</kbd></dt><dd>Sound on or off (mute)</dd>
    <dt><kbd>L</kbd></dt><dd>Change the landscape round the horizon (3D)</dd>
    <dt><kbd>Y</kbd></dt><dd>Change the season (3D): spring, summer, autumn, winter, or today's date</dd>
    <dt><kbd>D</kbd></dt><dd>Change the detail of the ground close by (3D, following a bird of prey over hills or mountains): auto, low, medium or high</dd>
    <dt><kbd>W</kbd></dt><dd>Change the weather: a few clouds, many, overcast, rain (in winter, snow), a windy storm, or clear (3D). The cloudier, the windier, unless the Wind menu says otherwise</dd>
    <dt><kbd>B</kbd></dt><dd>Change the bird: the plain one in the sky's colour, or a starling, rook, jackdaw, swift, sparrow, pigeon, gull, woodpigeon or white-throated swift, each in its own shape, plumage and size</dd>
    <dt><kbd>T</kbd></dt><dd>Change the time of day: your clock, dawn, day, sunset, dusk or night</dd>
    <dt><kbd>G</kbd></dt><dd>Play Falcon 3D</dd>
    <dt><kbd>I</kbd></dt><dd>This page</dd>
  </dl>

  <h3>Under the hood</h3>
  <p>
    Everything runs on the GPU with WebGPU. Each frame the birds are sorted into
    a grid, so each one only checks the birds in the cells around it: twice the
    birds is about twice the work, not four times. In 3D a bird checks the 27 cells around it.
  </p>
`;

const FALCON = `
  <p class="about-lead">
    Be the bird of prey just off the coast at sunset: split a bird off from the flock,
    dive on it and catch it before time runs out.
  </p>

  <h3>The game</h3>
  <p>
    The tutorial teaches you to fly and hunt, a lesson at a time. The levels give you
    a clock and up to three stars each, over chapters that open one after another, and
    the stars open more birds of prey. Free flight has no clock and no goal. It offers the lands,
    prey and birds of prey the levels have opened; a hare, a ptarmigan, coots, eiders and fish
    are each hunted by their own bird.
    A caught bird is carried off in the feet of yours.
  </p>

  <h3>Flying</h3>
  <p>
    The arrows or the mouse steer, and Space dives on a bird below, or sprints after
    one level with you or a little above (the hawk, the eagles, the osprey and the harrier only dive).
    Steer down while you hold it, and it always dives. Drag with the right button, or
    swipe on a trackpad, to look around. A finger or a controller works too; Settings
    lists what each does.
  </p>

  <h3>Keys</h3>
  <dl class="about-keys">
    <dt><kbd>Space</kbd></dt><dd>Attack: dive or sprint</dd>
    <dt><kbd>X</kbd></dt><dd>Snatch at a bird close by, where a level calls for it</dd>
    <dt><kbd>C</kbd></dt><dd>Change the camera (also <kbd>Tab</kbd>)</dd>
    <dt><kbd>T</kbd></dt><dd>Change the time of day</dd>
    <dt><kbd>W</kbd></dt><dd>Change the weather</dd>
    <dt><kbd>Y</kbd></dt><dd>Change the season, in free flight</dd>
    <dt><kbd>M</kbd></dt><dd>Sound on or off (mute)</dd>
    <dt><kbd>S</kbd></dt><dd>Show or hide the settings</dd>
    <dt><kbd>Esc</kbd></dt><dd>Pause</dd>
    <dt><kbd>I</kbd></dt><dd>This page</dd>
  </dl>

  <h3>Sound</h3>
  <p>
    Turn it on with M, or under Sound in the settings. The recordings, here trimmed,
    filtered, levelled and looped, are shared on Freesound, Wikimedia Commons or
    BigSoundBank. Six birds have no recording of their own yet: the bald and the
    white-tailed eagle, the osprey and the marsh harrier borrow the hawk’s, the saker and the lanner the gyrfalcon’s:
  </p>
${SOUNDS}`;

export interface About {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
}

export function createAbout(of: 'FlockSim' | 'Falcon 3D' = 'FlockSim'): About {
  const dialog = document.createElement('dialog');
  dialog.id = 'about';
  dialog.setAttribute('aria-label', `About ${of}`);
  dialog.innerHTML = of === 'FlockSim' ? page(of, '/icon.svg', FLOCKSIM) : page(of, '/falcon3d.svg', FALCON);
  document.body.append(dialog);

  const details = dialog.querySelector<HTMLElement>('.about-details')!;
  const more = dialog.querySelector<HTMLButtonElement>('.about-more')!;
  more.addEventListener('click', () => {
    details.hidden = false;
    more.hidden = true;
    dialog.classList.add('expanded');
  });
  // Each time it opens it starts small again.
  dialog.addEventListener('close', () => {
    details.hidden = true;
    more.hidden = false;
    dialog.classList.remove('expanded');
  });

  // A click on the backdrop (outside the dialog's box) closes it.
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) dialog.close();
  });

  return {
    open() {
      if (!dialog.open) dialog.showModal();
    },
    close() {
      dialog.close();
    },
    get isOpen() {
      return dialog.open;
    },
  };
}
