'use strict';
const byId = id => document.getElementById(id);
const artwork = byId('artwork'), track = byId('track'), image = byId('image');
const player = byId('player'), projection = byId('projection'), motion = byId('motion');
const media = file => './media/' + encodeURIComponent(file);
const status = byId('status');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let still = reduceMotion.matches;
const secondsPerArtwork = 8;
const soundProfiles = {
  Rothko: {rate:.86, cutoff:1300, pan:-.2},
  Pollock: {rate:1.12, cutoff:4200, pan:.15},
  Krasner: {rate:1.01, cutoff:2700, pan:0},
};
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
  let trackDeck = [], artworkDeck = [], pendingArtwork, segmentStart;
  let showRunning = false, audioContext, analyser, samples, tone, panner;
  let rateVariation = 0;
  const colorSample = document.createElement('canvas');
  colorSample.width = colorSample.height = 16;
  const colors = colorSample.getContext('2d', {willReadFrequently:true});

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

  function applyArtworkSound(sampleImage = false) {
    const work = works[pendingArtwork ?? artwork.value];
    const {rate, cutoff, pan} = soundProfiles[work.group];
    player.defaultPlaybackRate = player.playbackRate = rate + rateVariation;
    if (!tone) return;
    let brightness = .5, warmth = 0;
    if (sampleImage && colors && image.naturalWidth) {
      colors.drawImage(image,0,0,16,16);
      const pixels = colors.getImageData(0,0,16,16).data;
      let light = 0, temperature = 0;
      for (let i=0;i<pixels.length;i+=4) {
        const [red,green,blue] = [pixels[i],pixels[i+1],pixels[i+2]];
        light += .2126*red+.7152*green+.0722*blue;
        temperature += red-blue;
      }
      brightness = light/(256*255);
      warmth = temperature/(256*255);
    }
    const now = audioContext.currentTime;
    tone.frequency.setTargetAtTime(cutoff*(.65+brightness*.9),now,.12);
    panner?.pan.setTargetAtTime(pan+warmth*.45,now,.12);
  }

  function advanceWithAudio() {
    if (showRunning && !player.paused && segmentStart !== undefined &&
        player.currentTime-segmentStart >= secondsPerArtwork) {
      startRandomPair();
    }
  }

  function reactToAudio() {
    if (!analyser) return;
    requestAnimationFrame(reactToAudio);
    if (!showRunning || player.paused || player.ended || reduceMotion.matches) {
      image.style.removeProperty('--audio-scale');
      brush?.clearRect(0,0,cloud.width,cloud.height);
      return;
    }
    advanceWithAudio();
    analyser.getFloatTimeDomainData(samples);
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0);
    const rms = Math.sqrt(power / samples.length);
    image.style.setProperty('--audio-scale', String(1 + Math.min(.055,rms*.16)));
    paintParticles(Math.min(1,rms*6),player.currentTime);
  }

  async function startRandomPair() {
    if (!trackDeck.length) trackDeck = shuffled(trackIds, track.value);
    const nextArtwork = randomArtwork(pendingArtwork ?? artwork.value);
    pendingArtwork = nextArtwork;
    segmentStart = undefined;
    track.value = trackDeck.shift();
    player.src = media(tracks[track.value].file) + '#t=' + Math.floor(Math.random()*45);
    showRunning = true;
    rateVariation = (Math.random()-.5)*.08;
    applyArtworkSound();
    const work = works[nextArtwork];
    new Image().src = media(work.animated && still ? work.poster : work.file);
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
      tone = audioContext.createBiquadFilter();
      tone.type = 'lowpass';
      panner = audioContext.createStereoPanner?.();
      audioContext.createMediaElementSource(player).connect(tone);
      if (panner) tone.connect(panner).connect(analyser);
      else tone.connect(analyser);
      analyser.connect(audioContext.destination);
      requestAnimationFrame(reactToAudio);
    }
    audioContext?.resume().catch(() => {});
    startRandomPair();
  };
  player.addEventListener('playing', () => {
    status.textContent = '';
    if (showRunning && pendingArtwork) {
      segmentStart = player.currentTime;
      artwork.value = pendingArtwork;
      pendingArtwork = undefined;
      display();
    }
  });
  player.addEventListener('timeupdate', advanceWithAudio);
  player.addEventListener('seeked', () => {
    if (showRunning && !pendingArtwork) segmentStart = player.currentTime;
  });
  player.addEventListener('ended', () => { if (showRunning) startRandomPair(); });
  player.addEventListener('error', () => {
    if (track.value) status.textContent = 'The selected recording could not load.';
  });

  artwork.onchange = display;
  motion.onclick = () => { still = !still; display(); };
  track.onchange = () => {
    showRunning = false;
    pendingArtwork = undefined;
    segmentStart = undefined;
    shuffle.textContent = 'Start random show';
    status.textContent = '';
    player.pause();
    const selected = tracks[track.value];
    if (selected) player.src = media(selected.file);
    else player.removeAttribute('src');
    player.defaultPlaybackRate = player.playbackRate = 1;
    if (tone) tone.frequency.setTargetAtTime(20000,audioContext.currentTime,.12);
    panner?.pan.setTargetAtTime(0,audioContext.currentTime,.12);
    player.load();
  };
  image.onerror = () => { status.textContent = 'The selected artwork could not load.'; };
  image.onload = () => {
    if (showRunning && !pendingArtwork) applyArtworkSound(true);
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
