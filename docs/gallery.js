'use strict';
const byId = id => document.getElementById(id);
const artwork = byId('artwork'), track = byId('track'), image = byId('image');
const player = byId('player'), projection = byId('projection'), motion = byId('motion');
const media = file => './media/' + encodeURIComponent(file);
const status = byId('status');
let still = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function load() {
  const response = await fetch('./media/catalog.json');
  if (!response.ok) throw new Error('The gallery catalog could not load.');
  const {artwork: works, tracks} = await response.json();
  const groups = new Map();
  for (const [id, work] of Object.entries(works)) {
    if (!groups.has(work.group)) {
      const group = document.createElement('optgroup');
      group.label = work.group;
      groups.set(work.group, group);
      artwork.append(group);
    }
    groups.get(work.group).append(new Option(work.label, id));
  }
  track.add(new Option('Choose a recording', ''));
  for (const [id, item] of Object.entries(tracks)) track.add(new Option(item.label, id));

  function display() {
    const work = works[artwork.value];
    image.alt = work.label;
    image.src = media(work.animated && still ? work.poster : work.file);
    motion.hidden = !work.animated;
    motion.textContent = still ? 'Play animation' : 'Show still frame';
    byId('caption').textContent = work.label;
    byId('download').href = media(work.file);
    projection.hidden = false;
    status.textContent = '';
  }

  artwork.onchange = display;
  motion.onclick = () => { still = !still; display(); };
  track.onchange = () => {
    player.pause();
    const selected = tracks[track.value];
    if (selected) player.src = media(selected.file);
    else player.removeAttribute('src');
    player.load();
  };
  image.onerror = () => { status.textContent = 'The selected artwork could not load.'; };
  byId('fullscreen').onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (projection.requestFullscreen) await projection.requestFullscreen();
  };
  display();
}
load().catch(error => { status.textContent = error.message; });
