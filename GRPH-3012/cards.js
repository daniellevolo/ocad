// Resolve card assets relative to this module, regardless of the page URL.
const assetBase = new URL('.', import.meta.url);
// Holds the current card's cleanup function so a new sequence can replace it.
let activeCard;

/** Show a randomly selected meme and its matching line from messages.txt.
 * onPlayAgain is called after the card closes, allowing the game to restart.
 * Returns a function that closes the card.
 */
async function showMemeCard({ onPlayAgain = () => {}, onShow = () => {}, container = document.body } = {}, errorsBackdrop = null) {
  // Each nonempty message line corresponds to the image with the same number.
  const response = await fetch(new URL('messages.txt', assetBase));
  if (!response.ok) throw new Error(`Could not load game over messages (${response.status})`);
  const messages = (await response.text()).split(/\r?\n/).filter(line => line.trim());
  if (!messages.length) throw new Error('No game over messages found');
  const index = Math.floor(Math.random() * messages.length);
  const imageName = `${String(index + 1).padStart(2, '0')}.png`;

  activeCard?.();
  const previousFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'game-over-backdrop';
  if (errorsBackdrop) backdrop.classList.add('game-over-backdrop--overlay');
  backdrop.innerHTML = `<section class="game-over-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="game-over-title" aria-describedby="game-over-message">
    <header class="game-over-titlebar"><h1 id="game-over-title">You Lost ://</h1><button class="game-over-close" type="button" aria-label="Close">×</button></header>
    <div class="game-over-content"><p class="game-over-message" id="game-over-message"></p><img class="game-over-image" alt="" /><button class="game-over-play" type="button">PLAY AGAIN? »</button></div>
  </section>`;
  backdrop.querySelector('.game-over-message').textContent = messages[index].trim();
  backdrop.querySelector('.game-over-image').src = new URL(`images/memes/${imageName}`, assetBase).href;
  const message = backdrop.querySelector('.game-over-message');
  // Measure the message at its normal size and shrink long lines to fit.
  const fitMessage = () => {
    message.style.fontSize = '';
    const style = getComputedStyle(message);
    const size = parseFloat(style.fontSize);
    const context = document.createElement('canvas').getContext('2d');
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const textWidth = context.measureText(message.textContent).width;
    const availableWidth = Math.max(0, message.clientWidth * 0.9);
    if (textWidth > availableWidth) {
      message.style.fontSize = `${size * availableWidth / textWidth}px`;
    }
  };
  // Refit after resizing and remove observers and overlays when the card closes.
  const resizeObserver = new ResizeObserver(fitMessage);
  const close = () => {
    resizeObserver.disconnect();
    backdrop.remove();
    errorsBackdrop?.remove();
    document.removeEventListener('keydown', onKeydown);
    if (activeCard === close) activeCard = undefined;
    previousFocus?.focus();
  };
  // Space restarts; Escape dismisses; Tab stays within the dialog.
  const onKeydown = event => {
    if (event.code === 'Space' && !event.repeat) { event.preventDefault(); close(); onPlayAgain(); return; }
    if (event.key === 'Escape') close();
    if (event.key === 'Tab') {
      const buttons = [...backdrop.querySelectorAll('button')];
      if (document.activeElement === backdrop.querySelector('.game-over-card')) { event.preventDefault(); (event.shiftKey ? buttons.at(-1) : buttons[0]).focus(); }
      else if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1).focus(); }
      else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0].focus(); }
    }
  };
  backdrop.querySelector('.game-over-close').addEventListener('click', () => { close(); onPlayAgain(); });
  backdrop.querySelector('.game-over-play').addEventListener('click', () => { close(); onPlayAgain(); });
  document.addEventListener('keydown', onKeydown);
  container.append(backdrop);
  onShow();
  resizeObserver.observe(message);
  // Font metrics can change after web fonts finish loading.
  document.fonts.ready.then(() => { if (backdrop.isConnected) fitMessage(); });
  fitMessage();
  activeCard = close;
  backdrop.querySelector('.game-over-card').focus();
  return close;
}

/** Show four crash windows in random order and positions, then the meme card. */
export async function showGameOverCard(options = {}) {
  activeCard?.();
  // Fisher–Yates shuffle gives every popup ordering an equal chance.
  const variants = ['large', 'upside-down', 'wide', 'small'];
  for (let i = variants.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [variants[i], variants[j]] = [variants[j], variants[i]];
  }
  const errorsBackdrop = await showCrashCards(variants, options.container ?? document.body);
  if (errorsBackdrop) return showMemeCard(options, errorsBackdrop);
}

// Show the errors in sequence, leaving them behind the final meme card.
function showCrashCards(variants, container) {
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    const backdrop = document.createElement('div');
    backdrop.className = 'game-over-backdrop crash-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', 'Game errors');
    const timers = [];
    let remaining = variants.length;
    let appeared = 0;
    let closed = false;
    // Cancellation clears pending timers; completion keeps the backdrop visible.
    const finish = completed => {
      if (closed) return;
      closed = true;
      timers.forEach(clearTimeout);
      if (!completed) backdrop.remove();
      document.removeEventListener('keydown', onKeydown);
      if (activeCard === cancel) activeCard = undefined;
      previousFocus?.focus();
      resolve(completed ? backdrop : null);
    };
    const cancel = () => finish(false);
    const dismiss = card => {
      card.remove();
      remaining--;
      if (!remaining && appeared === variants.length) finish(true);
      else backdrop.querySelector('.crash-card:last-child button')?.focus();
    };
    const onKeydown = event => {
      const buttons = [...backdrop.querySelectorAll('button')];
      if (event.key === 'Escape' && buttons.length) buttons.at(-1).click();
      if (event.key === 'Tab' && buttons.length) {
        const index = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    };
    document.addEventListener('keydown', onKeydown);
    container.append(backdrop);
    activeCard = cancel;
    // Stagger the popups and choose positions within the available screen.
    variants.forEach((variant, index) => {
      timers.push(setTimeout(() => {
        const card = document.createElement('section');
        card.className = `crash-card crash-card--${variant}`;
        card.innerHTML = `<header class="crash-titlebar"><span>&lt;&lt;ERROR!</span><button class="game-over-close" type="button" aria-label="Close error">×</button></header><p class="crash-message">&lt;&lt;You crashed.&gt;&gt;</p>`;
        backdrop.append(card);
        const maxLeft = Math.max(0, backdrop.clientWidth - card.offsetWidth);
        const maxTop = Math.max(0, backdrop.clientHeight - card.offsetHeight);
        card.style.left = `${Math.random() * maxLeft}px`;
        card.style.top = `${Math.random() * maxTop}px`;
        card.querySelector('button').addEventListener('click', () => dismiss(card));
        appeared++;
        if (appeared === variants.length) timers.push(setTimeout(() => finish(true), 500));
      }, index * 120));
    });
  });
}

/** Display the welcome card and show the reminder on the first space press per page load. */
export function setupWelcomeCards({ container = document.body, onPlay = () => {}, onReminder = () => {}, onContinue = () => {} } = {}) {
  let welcomeOpen = false;
  let closeWelcome;
  let reminderOpen = false;
  let closeReminder;
  // This state is intentionally in memory: it resets on page refresh.
  let reminderShown = false;

  // Both introductory dialogs share the same frame and dismissal behavior.
  function showIntroCard({ title, body, action, onDismiss }) {
    const backdrop = document.createElement('div');
    backdrop.className = 'game-over-backdrop intro-backdrop';
    backdrop.innerHTML = `<section class="intro-card" role="dialog" aria-modal="true" aria-label="${title}" tabindex="-1">
      <header class="game-over-titlebar"><h1>${title}</h1><button class="game-over-close" type="button" aria-label="Close">×</button></header>
      <div class="intro-content">${body}<button class="game-over-play" type="button">${action} »</button></div>
    </section>`;
    const close = () => { backdrop.remove(); onDismiss(); };
    backdrop.querySelector('.game-over-close').addEventListener('click', close);
    backdrop.querySelector('.game-over-play').addEventListener('click', close);
    container.append(backdrop);
    backdrop.querySelector('.intro-card').focus();
    return close;
  }

  const showWelcome = () => {
    if (welcomeOpen) return;
    welcomeOpen = true;
    closeWelcome = showIntroCard({ title: 'Obsolete.exe', body: '<h2>READY TO PLAY?</h2><p>Avoid obstacles. Don’t crash.</p><p>&lt;&lt;Spacebar to jump&gt;&gt;</p>', action: 'PLAY', onDismiss: () => { welcomeOpen = false; onPlay(); showReminder(); } });
  };
  // Pause the game while the one-time instruction card is visible.
  const showReminder = () => {
    if (reminderShown) return;
    reminderShown = true;
    reminderOpen = true;
    onReminder();
    closeReminder = showIntroCard({ title: 'Remember:', body: '<p>Run for as long as possible<br>without becoming obsolete.</p>', action: 'CONTINUE', onDismiss: () => { reminderOpen = false; onContinue(); } });
  };
  showWelcome();
  // Capture Space before the game's jump handler when a dialog needs it.
  const onSpace = event => {
    if (event.code !== 'Space' || event.repeat || activeCard) return;
    if (reminderOpen) { event.preventDefault(); event.stopImmediatePropagation(); closeReminder(); return; }
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (reminderShown && !welcomeOpen) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (welcomeOpen) closeWelcome();
    else showReminder();
  };
  document.addEventListener('keydown', onSpace, true);
  // Call destroy when removing the game to detach the document listener.
  return { showWelcome, destroy: () => document.removeEventListener('keydown', onSpace, true) };
}
