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
const stage = cloud.parentElement;
const raster = document.createElement('canvas');
const pixels = raster.getContext('2d', {willReadFrequently:true});
let particleArtwork;

function sampleArtwork() {
  if (!pixels || !image.naturalWidth) return;
  const aspect = image.naturalWidth/image.naturalHeight;
  const columns = raster.width = Math.round(128*Math.min(1,aspect));
  const rows = raster.height = Math.round(128*Math.min(1,1/aspect));
  pixels.drawImage(image,0,0,columns,rows);
  const data = pixels.getImageData(0,0,columns,rows).data;
  const dots = [];
  for (let row=0;row<rows;row++) {
    for (let column=0;column<columns;column++) {
      const offset = 4*(row*columns+column);
      const [r,g,b,a] = data.subarray(offset,offset+4);
      const light = Math.max(r,g,b)/255;
      if (a<32 || light<.045) continue;
      dots.push({
        x:(column+.2+Math.random()*.6)/columns-.5,
        y:(row+.2+Math.random()*.6)/rows-.5,
        color:`rgb(${r},${g},${b})`,
        light,
        phase:Math.random()*Math.PI*2,
      });
    }
  }
  particleArtwork = {aspect, columns, rows, dots};
}

function paintParticles({bass,mid,high,energy}, time) {
  if (!brush || !particleArtwork) return;
  const width = cloud.clientWidth, height = cloud.clientHeight;
  if (cloud.width !== width || cloud.height !== height) {
    cloud.width = width;
    cloud.height = height;
  }
  brush.clearRect(0,0,width,height);
  const {aspect,columns,rows,dots} = particleArtwork;
  const imageWidth = Math.min(width,height*aspect), imageHeight = imageWidth/aspect;
  const size = Math.max(1,Math.min(imageWidth/columns,imageHeight/rows)*.69);
  for (const {x,y,color,light,phase} of dots) {
    const radius = size*(.55+light*.6+high*.45);
    const bend = Math.sin(x*9+y*5-time*2.2)*mid*.16;
    const twist = Math.cos(y*10-time*1.4+x*5)*mid*.11;
    const scatter = (.003+high*.055)*Math.sin(phase+time*5);
    const px = width/2 + imageWidth*(x*(1+bass*.27)+twist+scatter);
    const py = height/2 + imageHeight*(y*(1+bass*.24)+bend+scatter);
    brush.globalAlpha = Math.min(1,.38+light*.4+energy*.32);
    brush.fillStyle = color;
    brush.fillRect(px,py,radius,radius);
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
  let showRunning = false, audioContext, analyser, samples, spectrum, tone, panner;
  let lastPaint = 0;
  const sound = {bass:0,mid:0,high:0,energy:0};
  let rateVariation = 0;
  const colorSample = document.createElement('canvas');
  colorSample.width = colorSample.height = 16;
  const colors = colorSample.getContext('2d', {willReadFrequently:true});

  function display() {
    const work = works[artwork.value];
    const next = media(work.animated && still ? work.poster : work.file);
    if (image.getAttribute('src') !== next) {
      particleArtwork = undefined;
      stage.classList.remove('audio-reactive');
      brush?.clearRect(0,0,cloud.width,cloud.height);
      image.src = next;
    }
    image.alt = work.label;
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

  function reactToAudio(now) {
    if (!analyser) return;
    requestAnimationFrame(reactToAudio);
    if (player.paused || player.ended || reduceMotion.matches) {
      stage.classList.remove('audio-reactive');
      brush?.clearRect(0,0,cloud.width,cloud.height);
      return;
    }
    advanceWithAudio();
    if (now-lastPaint < 30 || !particleArtwork) return;
    lastPaint = now;
    stage.classList.add('audio-reactive');
    analyser.getFloatTimeDomainData(samples);
    analyser.getByteFrequencyData(spectrum);
    const power = samples.reduce((sum, sample) => sum + sample * sample, 0);
    const rms = Math.sqrt(power / samples.length);
    const band = (low,high) => {
      const scale = analyser.fftSize/audioContext.sampleRate;
      const start = Math.max(1,Math.floor(low*scale));
      const end = Math.max(start+1,Math.ceil(high*scale));
      let sum = 0;
      for (let i=start;i<end;i++) sum += spectrum[i];
      return sum/((end-start)*255);
    };
    const levels = {bass:band(50,300),mid:band(300,1800),high:band(1800,6500),energy:Math.min(1,rms*6)};
    for (const key of Object.keys(sound)) sound[key] += .18*(levels[key]-sound[key]);
    paintParticles(sound,player.currentTime);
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

  function prepareAudio() {
    if (!audioContext && window.AudioContext) {
      audioContext = new AudioContext();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      samples = new Float32Array(analyser.fftSize);
      spectrum = new Uint8Array(analyser.frequencyBinCount);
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
  }
  shuffle.onclick = () => {
    prepareAudio();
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
    if (selected) {
      prepareAudio();
      player.src = media(selected.file);
    }
    else player.removeAttribute('src');
    player.defaultPlaybackRate = player.playbackRate = 1;
    if (tone) tone.frequency.setTargetAtTime(20000,audioContext.currentTime,.12);
    panner?.pan.setTargetAtTime(0,audioContext.currentTime,.12);
    player.load();
  };
  image.onerror = () => { status.textContent = 'The selected artwork could not load.'; };
  image.onload = () => {
    sampleArtwork();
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
