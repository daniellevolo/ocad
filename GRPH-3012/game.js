import { showGameOverCard, setupWelcomeCards } from './cards.js?v=welcome-play-2';

const screen = document.querySelector('#game-screen');
const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d');
const sounds = Object.fromEntries(['start', 'start_running', 'jumping', 'dead', 'game_over'].map(name => {
  const audio = new Audio(new URL(`sounds/${name}.wav`, import.meta.url));
  audio.preload = 'auto';
  return [name, audio];
}));
function playSound(name) {
  const audio = sounds[name];
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
const sprites = {};
for (const name of ['idle', 'run_1', 'run_2', 'dead']) {
  const image = new Image();
  image.src = `images/state/${name}.svg`;
  image.onload = () => { if (!running) draw(); };
  sprites[name] = image;
}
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
const ground = 405;
const player = { x: 160, y: ground - 52, velocity: 0, width: 48, height: 52 };
let obstacles = [];
let running = false;
let paused = false;
let dead = false;
let score = 0;
let highScore = 0;
let elapsed = 0;
let spawnIn = 1.5;
let lastTime = 0;
let frameId;

function nightAmount() {
  const cycle = elapsed % 30;
  if (cycle < 12) return 0;
  if (cycle < 15) return (cycle - 12) / 3;
  if (cycle < 27) return 1;
  return (30 - cycle) / 3;
}
function blend(from, to, amount) {
  return `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * amount)).join(',')})`;
}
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
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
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
  for (const obstacle of obstacles) {
    if (!obstacle.image.complete || !obstacle.image.naturalWidth) continue;
    ctx.save();
    ctx.translate(obstacle.x + obstacle.width / 2, obstacle.y + obstacle.height / 2);
    if (obstacle.name === 'cd') ctx.rotate(obstacle.rotation);
    if (obstacle.name === 'mouse') ctx.rotate(Math.PI / 4);
    ctx.drawImage(obstacle.image, -obstacle.width / 2, -obstacle.height / 2, obstacle.width, obstacle.height);
    if (night > 0) {
      ctx.save();
      ctx.globalAlpha = night;
      ctx.drawImage(whiteSprite(obstacle.image), -obstacle.width / 2, -obstacle.height / 2, obstacle.width, obstacle.height);
      ctx.restore();
    }
    ctx.restore();
  }
}
function tick(time) {
  if (!running || paused) return;
  const dt = Math.min((time - (lastTime || time)) / 1000, 0.04);
  lastTime = time;
  elapsed += dt;
  score += dt * 10;
  player.velocity += 1550 * dt;
  player.y = Math.min(ground - player.height, player.y + player.velocity * dt);
  if (player.y === ground - player.height) player.velocity = 0;
  const speed = Math.min(350 + elapsed * 3, 600);
  spawnIn -= dt;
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
function jump() {
  if (running && !paused && player.y >= ground - player.height) {
    player.velocity = -630;
    playSound('jumping');
  }
}
const welcome = setupWelcomeCards({
  container: screen,
  onPlay: () => { playSound('start'); start(); },
  onReminder: () => { paused = true; },
  onContinue: () => { paused = false; lastTime = 0; frameId = requestAnimationFrame(tick); },
});
document.addEventListener('keydown', event => {
  if (event.code === 'Space' && running && !event.repeat) { event.preventDefault(); jump(); }
});
canvas.addEventListener('pointerdown', jump);
draw();
