import { showGameOverCard, setupWelcomeCards } from './cards.js?v=welcome-play-2';

// The canvas uses a fixed logical coordinate system and scales with the frame.
const screen = document.querySelector('#game-screen');
const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
// Preload effects so short actions can replay their sound immediately.
const sounds = Object.fromEntries(['start', 'start_running', 'jumping', 'dead', 'game_over'].map(name => {
  const audio = new Audio(new URL(`sounds/${name}.wav`, import.meta.url));
  audio.preload = 'auto';
  return [name, audio];
}));
// Audio can be blocked by the browser; gameplay continues if playback fails.
function playSound(name) {
  const audio = sounds[name];
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
// Character images are swapped between idle, running, and collision states.
const sprites = {};
for (const name of ['idle', 'run_1', 'run_2', 'dead']) {
  const image = new Image();
  image.src = `images/state/${name}.svg`;
  image.onload = () => { if (!running) draw(); };
  sprites[name] = image;
}
// Obstacles retain their artwork proportions; falling types enter from above.
const obstacleTypes = [
  { name: 'mouse', width: 32, height: 48, falling: true },
  { name: 'monitor', width: 49, height: 49 },
  { name: 'floppy_disk', width: 44, height: 48 },
  { name: 'cd', width: 48, height: 48, falling: true },
].map(type => {
  const image = new Image();
  image.src = `images/obstacles/${type.name}.svg`;
  return { ...type, image };
});
// Positions, sizes, velocity, and speed are expressed in canvas units.
const ground = 405;
const player = { x: 160, y: ground - 52, velocity: 0, width: 48, height: 52 };
let obstacles = [];
let running = false;
let paused = false;
let dead = false;
let score = 0;
// The high score lives in memory, so it survives restarts but not page reloads.
let highScore = 0;
let elapsed = 0;
let spawnIn = 1.5;
let lastTime = 0;
let frameId;

// Testing cycle: 15 seconds to night, then 15 seconds back to day.
// Each change includes a three-second color transition.
function nightAmount() {
  const cycle = elapsed % 30;
  if (cycle < 12) return 0;
  if (cycle < 15) return (cycle - 12) / 3;
  if (cycle < 27) return 1;
  return (30 - cycle) / 3;
}
// Interpolate RGB colors for the background, ground, and score.
function blend(from, to, amount) {
  return `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * amount)).join(',')})`;
}
// Cache white silhouettes for the night transition. Compositing instead of
// canvas filters keeps the sprites compatible with Safari.
const whiteSprites = new WeakMap();
function whiteSprite(image) {
  if (!whiteSprites.has(image)) {
    const mask = document.createElement('canvas');
    mask.width = Math.ceil(image.naturalWidth * 2);
    mask.height = Math.ceil(image.naturalHeight * 2);
    const maskContext = mask.getContext('2d');
    maskContext.drawImage(image, 0, 0, mask.width, mask.height);
    maskContext.globalCompositeOperation = 'source-in';
    maskContext.fillStyle = '#fff';
    maskContext.fillRect(0, 0, mask.width, mask.height);
    whiteSprites.set(image, mask);
  }
  return whiteSprites.get(image);
}
// Adjacent SVG rectangles can leave translucent seams when Safari rasterizes
// the rotating CD. Make nontransparent pixels solid before rotating the image.
let solidCd;
function solidCdSprite(image) {
  if (!solidCd) {
    const raster = document.createElement('canvas');
    raster.width = Math.ceil(image.naturalWidth * 4);
    raster.height = Math.ceil(image.naturalHeight * 4);
    const context = raster.getContext('2d');
    context.drawImage(image, 0, 0, raster.width, raster.height);
    const pixels = context.getImageData(0, 0, raster.width, raster.height);
    for (let i = 3; i < pixels.data.length; i += 4) {
      if (pixels.data[i] > 16) pixels.data[i] = 255;
      else pixels.data[i] = 0;
    }
    context.putImageData(pixels, 0, 0);
    solidCd = raster;
  }
  return solidCd;
}
// Render the current state without advancing the simulation.
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  // Keep pixel-art edges crisp when sprites rotate or the canvas scales.
  ctx.imageSmoothingEnabled = false;
  const night = nightAmount();
  ctx.fillStyle = blend([233, 233, 233], [44, 96, 108], night);
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = blend([26, 159, 217], [255, 255, 255], night);
  ctx.fillRect(0, ground, canvas.width, 3);
  ctx.font = '32px "Pixelify Sans", monospace';
  ctx.textAlign = 'right';
  const currentScore = String(Math.floor(score)).padStart(4, '0');
  const highScoreLabel = highScore ? `HI ${String(highScore).padStart(4, '0')} ` : '';
  ctx.fillText(highScoreLabel + currentScore, 925, 72);
  // Alternate running frames only while the player is on the ground.
  const sprite = sprites[dead ? 'dead' : running && player.y >= ground - player.height ? (Math.floor(elapsed * 8) % 2 ? 'run_1' : 'run_2') : 'idle'];
  if (sprite?.complete && sprite.naturalWidth) {
    ctx.drawImage(sprite, player.x, player.y, player.width, player.height);
    if (night > 0) {
      ctx.save();
      ctx.globalAlpha = night;
      ctx.drawImage(whiteSprite(sprite), player.x, player.y, player.width, player.height);
      ctx.restore();
    }
  }
  // Rotate around the center before drawing the image and its night overlay.
  for (const obstacle of obstacles) {
    if (!obstacle.image.complete || !obstacle.image.naturalWidth) continue;
    ctx.save();
    ctx.translate(obstacle.x + obstacle.width / 2, obstacle.y + obstacle.height / 2);
    if (obstacle.name === 'cd') ctx.rotate(obstacle.rotation);
    if (obstacle.name === 'mouse') ctx.rotate(Math.PI / 4);
    const image = obstacle.name === 'cd' ? solidCdSprite(obstacle.image) : obstacle.image;
    ctx.drawImage(image, -obstacle.width / 2, -obstacle.height / 2, obstacle.width, obstacle.height);
    if (night > 0) {
      ctx.save();
      ctx.globalAlpha = night;
      ctx.drawImage(whiteSprite(obstacle.image), -obstacle.width / 2, -obstacle.height / 2, obstacle.width, obstacle.height);
      ctx.restore();
    }
    ctx.restore();
  }
}
// Advance movement, spawning, scoring, and collisions once per animation frame.
function tick(time) {
  if (!running || paused) return;
  // Limit large time steps after tab changes to avoid sudden jumps in movement.
  const dt = Math.min((time - (lastTime || time)) / 1000, 0.04);
  lastTime = time;
  elapsed += dt;
  score += dt * 10;
  player.velocity += 1550 * dt;
  player.y = Math.min(ground - player.height, player.y + player.velocity * dt);
  if (player.y === ground - player.height) player.velocity = 0;
  // Increase the scrolling speed over time, with a cap.
  const speed = Math.min(350 + elapsed * 3, 600);
  spawnIn -= dt;
  // Falling obstacles enter closer to the player so they reach the ground in time.
  if (spawnIn <= 0) {
    const type = obstacleTypes[Math.floor(Math.random() * obstacleTypes.length)];
    obstacles.push({
      ...type,
      x: type.falling ? player.x + speed * 1.5 : canvas.width + 30,
      y: type.falling ? -type.height : ground - type.height,
      rotation: 0,
    });
    spawnIn = 1.3 + Math.random() * 1.1;
  }
  for (const obstacle of obstacles) {
    obstacle.x -= speed * dt;
    if (obstacle.falling && obstacle.y < ground - obstacle.height) {
      obstacle.y = Math.min(ground - obstacle.height, obstacle.y + 300 * dt);
      if (obstacle.name === 'cd') obstacle.rotation += 6 * dt;
    }
  }
  obstacles = obstacles.filter(obstacle => obstacle.x + obstacle.width > -20);
  // Use slightly inset player bounds to make collisions less abrupt.
  const hit = obstacles.some(o => player.x + player.width - 8 > o.x && player.x + 8 < o.x + o.width && player.y + player.height - 4 > o.y && player.y + 4 < o.y + o.height);
  if (hit) {
    running = false;
    highScore = Math.max(highScore, Math.floor(score));
    dead = true;
    playSound('dead');
    draw();
    showGameOverCard({ container: screen, onPlayAgain: start, onShow: () => playSound('game_over') });
    return;
  }
  draw();
  frameId = requestAnimationFrame(tick);
}
// Reset one run while retaining the page's high score and reminder state.
function start() {
  cancelAnimationFrame(frameId);
  obstacles = [];
  player.y = ground - player.height;
  player.velocity = 0;
  score = 0;
  elapsed = 0;
  spawnIn = 1.5;
  lastTime = 0;
  dead = false;
  paused = false;
  running = true;
  playSound('start_running');
  frameId = requestAnimationFrame(tick);
}
// A jump is only available while the character is standing on the ground.
function jump() {
  if (running && !paused && player.y >= ground - player.height) {
    player.velocity = -630;
    playSound('jumping');
  }
}
// The reminder pauses the loop; resetting lastTime prevents a jump on resume.
const welcome = setupWelcomeCards({
  container: screen,
  onPlay: () => { playSound('start'); start(); },
  onReminder: () => { paused = true; },
  onContinue: () => { paused = false; lastTime = 0; frameId = requestAnimationFrame(tick); },
});
// Space and touch/click share the same jump action.
document.addEventListener('keydown', event => {
  if (event.code === 'Space' && running && !event.repeat) { event.preventDefault(); jump(); }
});
canvas.addEventListener('pointerdown', jump);
draw();
