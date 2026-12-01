'use strict';
const byId = id => document.getElementById(id);
const artwork = byId('artwork'), track = byId('track'), image = byId('image');
const player = byId('player'), projection = byId('projection'), motion = byId('motion');
const media = file => './media/' + encodeURIComponent(file);
const status = byId('status');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let still = reduceMotion.matches;
const secondsPerArtwork = 8;
const cloud = byId('particles'), brush = cloud.getContext('2d');
const particles = Array.from({length:1100}, () => ({
  x: Math.random(), y: (Math.random() + Math.random() - 1),
  phase: Math.random() * Math.PI * 2, size: .5 + Math.random() * 1.8,
}));

function paintParticles(energy, time) {
  if (!brush) return;
  const width = cloud.clientWidth, height = cloud.clientHeight;
  if (cloud.width !== width || cloud.height !== height) {
    cloud.width = width;
    cloud.height = height;
  }
  brush.clearRect(0,0,width,height);
  for (const {x,y,phase,size} of particles) {
    const wave = Math.sin(x*8 - time*1.7 + y) + .4*Math.sin(x*17 + time*2);
    const radius = size*(1 + energy);
    const center = .5 + wave*(.055+energy*.06);
    const spread = (.065+energy*.11)*(.45+Math.sin(Math.PI*x));
    brush.globalAlpha = (.13+.62*energy)*Math.sin(Math.PI*x)*(1-Math.abs(y));
    brush.fillStyle = y < -.1 ? '#ff4424' : (y > .28 ? '#ffc047' : '#fff29b');
    brush.fillRect(width*(.07+x*.86)+Math.sin(phase+time)*4,height*(center+y*spread),radius,radius);
  }
  brush.globalAlpha = 1;
}

function shuffled(source, previous) {
  const cards = [...source];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  if (cards.length > 1 && cards[0] === previous) {
    const alternate = 1 + Math.floor(Math.random() * (cards.length - 1));
    [cards[0], cards[alternate]] = [cards[alternate], cards[0]];
  }
  return cards;
}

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

  const artworkIds = Object.keys(works), trackIds = Object.keys(tracks);
  const shuffle = byId('shuffle');
  let trackDeck = [], artworkDeck = [], cues = [], currentCue = -1;
  let showRunning = false, audioContext, analyser, samples;

  function display() {
    const work = works[artwork.value];
    image.alt = work.label;
    image.src = media(work.animated && still ? work.poster : work.file);
    motion.hidden = !work.animated;
    motion.textContent = still ? 'Play animation' : 'Show still frame';
    byId('caption').textContent = work.label;
    byId('download').href = media(work.file);
    projection.hidden = false;
  }

  function randomArtwork(previous) {
    if (!artworkDeck.length) artworkDeck = shuffled(artworkIds, previous);
    return artworkDeck.shift();
  }

  function showArtworkAtAudioTime() {
    if (!showRunning || player.paused) return;
    const cue = Math.floor(player.currentTime / secondsPerArtwork);
    if (cue === currentCue) return;
    while (cues.length <= cue + 1) cues.push(randomArtwork(cues.at(-1) ?? artwork.value));
    currentCue = cue;
    artwork.value = cues[cue];
    display();
    const next = works[cues[cue + 1]];
    new Image().src = media(next.animated && still ? next.poster : next.file);
  }

  function reactToAudio() {
    if (!analyser) return;
    requestAnimationFrame(reactToAudio);
    if (!showRunning || player.paused || player.ended || reduceMotion.matches) {
      image.style.removeProperty('--audio-scale');
      brush?.clearRect(0,0,cloud.width,cloud.height);
      return;
    }
    showArtworkAtAudioTime();
    analyser.getFloatTimeDomainData(samples);
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0);
    const rms = Math.sqrt(power / samples.length);
    image.style.setProperty('--audio-scale', String(1 + Math.min(.055,rms*.16)));
    paintParticles(Math.min(1,rms*6),player.currentTime);
  }

  async function startRandomPair() {
    if (!trackDeck.length) trackDeck = shuffled(trackIds, track.value);
    track.value = trackDeck.shift();
    player.src = media(tracks[track.value].file);
    cues = [];
    currentCue = -1;
    showRunning = true;
    shuffle.textContent = 'Shuffle again';
    status.textContent = '';
    try {
      await player.play();
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = 'Press Play to start the selected recording.';
    }
  }

  shuffle.onclick = () => {
    if (!audioContext && window.AudioContext) {
      audioContext = new AudioContext();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      samples = new Float32Array(analyser.fftSize);
      audioContext.createMediaElementSource(player).connect(analyser).connect(audioContext.destination);
      requestAnimationFrame(reactToAudio);
    }
    audioContext?.resume().catch(() => {});
    startRandomPair();
  };
  player.addEventListener('playing', () => {
    status.textContent = '';
    showArtworkAtAudioTime();
  });
  player.addEventListener('timeupdate', showArtworkAtAudioTime);
  player.addEventListener('seeked', showArtworkAtAudioTime);
  player.addEventListener('ended', () => { if (showRunning) startRandomPair(); });
  player.addEventListener('error', () => {
    if (track.value) status.textContent = 'The selected recording could not load.';
  });

  artwork.onchange = display;
  motion.onclick = () => { still = !still; display(); };
  track.onchange = () => {
    showRunning = false;
    shuffle.textContent = 'Start random show';
    status.textContent = '';
    player.pause();
    const selected = tracks[track.value];
    if (selected) player.src = media(selected.file);
    else player.removeAttribute('src');
    player.load();
  };
  image.onerror = () => { status.textContent = 'The selected artwork could not load.'; };
  image.onload = () => {
    if (showRunning && !reduceMotion.matches) {
      image.animate([{opacity:.35},{opacity:1}],{duration:550,easing:'ease-out'});
    }
  };
  byId('fullscreen').onclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (projection.requestFullscreen) await projection.requestFullscreen();
  };
  artwork.value = randomArtwork('');
  display();
  shuffle.disabled = false;
  status.textContent = '';
}
load().catch(error => { status.textContent = error.message; });
