// The About dialog: what FlockSim is, how the flocking works, and the keys.

import { version } from '../package.json';

const REPO = 'https://github.com/kurtcz/FlockSim';

// A recording's credit: its title and author linked to Freesound, and its licence.
function credit(id: string, author: string, title: string, of: string, licence = 'CC0'): string {
  const page = `https://freesound.org/people/${encodeURIComponent(author)}/sounds/${id}/`;
  const terms = licence === 'CC0' ? 'CC0' : `<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">${licence}</a>`;
  return `<li>The ${of}: <a href="${page}" target="_blank" rel="noopener">${title}</a> by ${author} (${terms})</li>`;
}

const HTML = `
  <form method="dialog" class="about-close-form">
    <button class="about-close" aria-label="Close" title="Close (Esc)">×</button>
  </form>
  <div class="about-head">
    <img class="about-icon" src="/icon.svg" alt="" width="64" height="64" />
    <div>
      <h2>FlockSim <span class="about-version">${version}</span></h2>
      <p class="about-credits">
        © 2026 Tomáš Němec<br />
        <a href="${REPO}" target="_blank" rel="noopener">Source on GitHub</a> · MIT license
      </p>
      <button type="button" class="about-more">How it works</button>
    </div>
  </div>
  <div class="about-details" hidden>
  <p class="about-lead">
    Thousands of birds, each following three simple rules about the birds near it.
    Nobody leads, yet flocks form, turn together, split and merge.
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
    Add up to five hawks in the controls, the dark brown birds. A hawk does
    not bother with a straggler or a small party: it circles high over the
    flock, gliding, and waits for the birds to crowd together. Then it goes
    for one in the thick of them, flapping hard, or in 3D, more often, climbs
    over it, folds its wings and stoops on it from above, and swings back up.
    Birds near one flee, opening a hole about it, and the alarm passes from
    bird to bird, so a dark wave of panic runs through the flock. Nobody
    gets caught.
  </p>
  <p>
    You can hunt too. Press and hold the mouse button (or a finger) on the
    sky and move the pointer: the birds flee it. In 3D, where a drag turns
    the camera, press and keep still for a moment, until the pointer turns
    into a crosshair, then move it.
  </p>
  <p>
    How close a hawk, or your pointer, can come before the birds flee is the
    Fear radius in the controls: turn it up and they scatter wide, turn it
    down and they dodge only at the last moment. In 3D your pointer’s reach
    is a little shorter than a hawk’s, so the tunnel it opens stays narrow.
  </p>

  <h3>2D and 3D</h3>
  <p>
    In 2D you look up at a flat sky. In 3D the same rules run in a box of air,
    and the camera circles it: drag to look around, scroll or pinch to come
    closer, or press and keep still a moment to hunt. Each mode keeps its own settings.
  </p>

  <h3>The sky</h3>
  <p>
    The sky follows your local time: a pale flock under the night sky, dark
    silhouettes against dawn, day, sunset and dusk. Pick a time in the controls
    to stay on one. The flock can also take the colour of a real bird:
    starlings, rooks, pigeons, gulls and others.
  </p>

  <h3>Sound</h3>
  <p>
    Turn it on with the speaker beside the About button, or M, and set how
    loud the birds and the wind are on the Sound page of the controls. You hear the
    birds whose colour the flock has (starlings for any other colour), louder
    and clearer the nearer the flock, and soft gusts of wind made up as it
    plays. Pigeons take off with a clatter of wings now and then, and when
    the flock takes fright, when the hawk cries too. The recordings, here trimmed, levelled and
    looped, are shared on Freesound:
  </p>
  <ul class="about-sounds">
    ${credit('523896', 'steffcaffrey', 'One Thousand Birds', 'starlings')}
    ${credit('855714', 'Shuhmi', 'AmbBird_Rookery Breeding Season Urban Background', 'rooks', 'CC BY 4.0')}
    ${credit('612814', 'GeniusKevin', 'Group of jackdaw', 'jackdaws')}
    ${credit('478455', 'Kinoton', 'Isolated Swift Calls', 'swifts')}
    ${credit('554806', 'Tom Corax', 'Colony Blackheaded Gulls Zwillbrock', 'gulls')}
    ${credit('616623', 'TRP', 'Pigeon flock fly away, wing flaps', 'pigeons')}
    ${credit('875513', 'loganzsound', 'Red Tailed Hawk Cries', 'hawk')}
  </ul>

  <h3>Herding</h3>
  <p>
    A game on the 2D sky: drive the flock into a ring before time runs out,
    with the pointer as the bird of prey they flee. Five levels, the later
    ones with hawks. <a href="herding.html">Play Herding</a> (or press <kbd>H</kbd>).
  </p>

  <h3>Falcon</h3>
  <p>
    A game in which you are the bird of prey. The falcon flies toward the
    pointer and dives while the button is held, but only for a breath at a
    time. A bird in the thick of the flock is safe, so split one off, then
    dive at it. Nobody gets hurt: a caught bird is only marked in gold.
    <a href="falcon.html">Play Falcon</a> (or press <kbd>F</kbd>).
  </p>
  <p>
    Falcon 3D is the same hunt over the open sea at sunset: the arrows steer,
    climb and sink, Space dives, and <kbd>Tab</kbd> changes the camera, from
    behind the falcon, through its eyes, or the whole flock.
    <a href="falcon3d.html">Play Falcon 3D</a>.
  </p>

  <h3>Migration (prototypes)</h3>
  <p>
    A side-scroller: steer the flock through gaps between chimneys and round
    balloons, picking up strays, and bring enough birds to the end. Three ways
    to steer it, on the same levels:
    <a href="migration-leader.html">Lead bird</a> (tap to flap the leader, hold to call the flock in),
    <a href="migration-swarm.html">Swarm</a> (hold to climb and pack tight, let go to sink and spread) and
    <a href="migration-shape.html">Shape</a> (arrows: up and down, wider or taller).
  </p>

  <h3>Keys</h3>
  <dl class="about-keys">
    <dt><kbd>Space</kbd></dt><dd>Pause or resume</dd>
    <dt><kbd>R</kbd></dt><dd>Scatter the birds and start again</dd>
    <dt><kbd>C</kbd></dt><dd>Show or hide the controls</dd>
    <dt><kbd>Tab</kbd></dt><dd>Change the camera (3D): the whole flock, or behind each bird of prey</dd>
    <dt><kbd>M</kbd></dt><dd>Sound on or off (mute)</dd>
    <dt><kbd>L</kbd></dt><dd>Change the landscape round the horizon (3D)</dd>
    <dt><kbd>W</kbd></dt><dd>Change the weather: a few clouds, overcast or clear (3D)</dd>
    <dt><kbd>T</kbd></dt><dd>Change the time of day: your clock, dawn, day, sunset, dusk or night</dd>
    <dt><kbd>H</kbd></dt><dd>Play Herding</dd>
    <dt><kbd>F</kbd></dt><dd>Play Falcon</dd>
    <dt><kbd>I</kbd></dt><dd>This page</dd>
  </dl>

  <h3>Under the hood</h3>
  <p>
    Everything runs on the GPU with WebGPU. Each frame the birds are sorted into
    a grid, so each one only checks the birds in the cells around it: twice the
    birds is about twice the work, not four times. In 3D a bird checks the 27 cells around it.
  </p>
  </div>
`;

export interface About {
  open(): void;
  readonly isOpen: boolean;
}

export function createAbout(): About {
  const dialog = document.createElement('dialog');
  dialog.id = 'about';
  dialog.setAttribute('aria-label', 'About FlockSim');
  dialog.innerHTML = HTML;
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
    get isOpen() {
      return dialog.open;
    },
  };
}
