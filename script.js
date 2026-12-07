const tg = window.Telegram?.WebApp;

const API_URL = 'https://test-backend-production-dab2725c.up.railway.app';

// Административная песочница открыток: ?sandbox=1
const sandboxMode =
  new URLSearchParams(window.location.search).get('sandbox') === '1';

// Изолированная проверка настоящей видеооткрытки для администратора.
const testVideoMode =
  new URLSearchParams(window.location.search).get('test_video') === '1';

const musicTracks = [
  'music/record_1.mp3',
  'music/record_2.mp3',
  'music/record_3.mp3',
  'music/record_4.mp3'
];

const wishInput = document.getElementById('wish');
const signatureInput = document.getElementById('signature');

const counter = document.getElementById('char-count');
const sendButton = document.getElementById('send-button');

const wishView = document.getElementById('wish-view');
const wishFormView = document.getElementById('wish-form-view');
const approvedView = document.getElementById('approved-view');
const receivedCardView = document.getElementById('received-card-view');
const receivedWishCard = document.getElementById('received-wish-card');
const receivedVideoCard = document.getElementById('received-video-card');
const postcardWrap = document.getElementById('postcard-wrap');

const savedWish = document.getElementById('saved-wish');
const savedSignature = document.getElementById('saved-signature');

const approvedTitle = document.getElementById('approved-title');
const approvedDescription = document.getElementById('approved-description');
const openCardButton = document.getElementById('open-card-button');

const receivedWishText = document.getElementById('received-wish-text');
const receivedWishSignature = document.getElementById('received-wish-signature');
const receivedVideoCaption = document.getElementById('received-video-caption');
const receivedVideo = document.getElementById('received-video');
const downloadCard = document.getElementById('download-card');

const withdrawButton = document.getElementById('withdraw-button');
const withdrawConfirm = document.getElementById('withdraw-confirm');
const confirmWithdrawButton = document.getElementById('confirm-withdraw-button');
const cancelWithdrawButton = document.getElementById('cancel-withdraw-button');

const newButton = document.getElementById('new-button');
const wishBadge = document.getElementById('wish-badge');
const loading = document.getElementById('loading');

const formNotice = document.getElementById('form-notice');
const status = document.getElementById('status');

const musicToggle = document.getElementById('music-toggle');
const musicMessage = document.getElementById('music-message');
const audio = document.getElementById('background-audio');

const successModal = document.getElementById('success-modal');
const successClose = document.getElementById('success-close');

const rejectedModal = document.getElementById('rejected-modal');

let currentTrack = null;
let musicEnabled = false;
let currentWish = null;

let cardPollingTimer = null;
let cardCheckInProgress = false;
let availableCard = null;

// Данные административной песочницы (только при ?sandbox=1)
let sandboxCards = null;

// Подготавливаем Mini App к работе внутри Telegram
if (tg) {
  tg.ready();
  tg.expand();

  try {
    tg.setHeaderColor('#000433');
    tg.setBackgroundColor('#000433');
  } catch (error) {
    console.warn(error);
  }
}

// Проверяем, что приложение открыто внутри Telegram
function checkTelegram() {
  if (!tg || !tg.initData) {
    status.textContent =
      'Пожалуйста, откройте приложение через Telegram.';
    return false;
  }

  return true;
}

// Сервер отвечает по-английски, пользователю показываем по-русски
const errorMessages = {
  'Telegram authorization required': 'Откройте приложение через Telegram.',
  'Invalid or expired Telegram authorization':
    'Сессия устарела. Закройте приложение и откройте снова.',
  'Wish cannot be empty': 'Сначала напишите пожелание.',
  'Wish is too long': 'Пожелание должно быть не длиннее 300 символов.',
  'Signature is too long': 'Подпись должна быть не длиннее 60 символов.',
  'You already have an active wish': 'У Вас уже есть отправленное пожелание.',
  'No active wish found': 'Активное пожелание не найдено.',
  'No rejected wish found':
    'Не удалось найти отклонённое пожелание. Закройте почту и откройте её снова.',
  'Wish is already included in the distribution':
    'Пожелание уже участвует в распределении, отменить его нельзя.',
  'Forbidden': 'Доступ запрещён.'
};

// Общая функция запросов к API
async function apiRequest(path, method = 'GET', body = null) {
  if (!checkTelegram()) {
    throw new Error('Откройте приложение через Telegram.');
  }

  const options = {
    method,
    headers: {
      'Authorization': `tma ${tg.initData}`,
      'Content-Type': 'application/json'
    }
  };

  if (body !== null) {
    options.body = JSON.stringify(body);
  }

  const response = await fetch(`${API_URL}${path}`, options);

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error('Сервер вернул некорректный ответ.');
  }

  if (!response.ok) {
    throw new Error(
      errorMessages[data.detail] ||
      'Не удалось выполнить запрос. Попробуйте позже.'
    );
  }

  return data;
}


// -------------------------
// СКАЧИВАНИЕ ОБЫЧНОЙ ОТКРЫТКИ
// -------------------------

async function setWishDownload(blob) {
  if (!(blob instanceof Blob) || blob.size === 0) {
    throw new Error('Не удалось подготовить файл открытки для скачивания.');
  }

  if (!checkTelegram()) {
    throw new Error('Откройте приложение через Telegram.');
  }

  // Telegram не скачивает blob:-ссылки. Передаём готовый PNG backend,
  // который вернёт временную HTTPS-ссылку для Telegram downloadFile().
  downloadCard.hidden = true;

  const response = await fetch(`${API_URL}/api/wish-card/download`, {
    method: 'POST',
    headers: {
      'Authorization': `tma ${tg.initData}`,
      'Content-Type': 'image/png'
    },
    body: blob
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error('Сервер вернул некорректный ответ при подготовке открытки.');
  }

  if (!response.ok || !data.download_url) {
    throw new Error(
      errorMessages[data.detail] ||
      'Не удалось подготовить файл открытки для скачивания.'
    );
  }

  downloadCard.href = `${API_URL}${data.download_url}`;
  downloadCard.download = 'novogodnyaya-otkrytka.png';
  downloadCard.dataset.fileName = 'novogodnyaya-otkrytka.png';
  downloadCard.hidden = false;
}

// Рендерер возвращает готовый PNG только после полной отрисовки.
async function prepareWishDownload() {
  if (typeof window.renderWishCard !== 'function') {
    throw new Error(
      'Не удалось запустить создание открытки. Проверьте подключение wish-card-renderer.js.'
    );
  }

  const blob = await window.renderWishCard();

  await setWishDownload(blob);
}
// -------------------------
// АДМИНИСТРАТИВНАЯ ПЕСОЧНИЦА
// -------------------------

async function loadSandboxCards() {
  if (sandboxCards) {
    return true;
  }

  if (!checkTelegram()) {
    return false;
  }

  try {
    const data = await apiRequest('/api/sandbox-cards');

    if (!Array.isArray(data.cards) || data.cards.length !== 4) {
      throw new Error('Сервер вернул некорректный набор открыток.');
    }

    sandboxCards = data.cards;
    return true;
  } catch (error) {
    console.error('Не удалось загрузить открытки песочницы:', error);
    status.textContent =
      error.message || 'Не удалось загрузить открытки.';
    return false;
  }
}

function showSandboxEnvelope() {
  resetScreen();

  postcardWrap.hidden = true;
  approvedView.hidden = false;

  approvedTitle.textContent = 'Вам пришло письмо!';
  approvedDescription.textContent =
    'Новогодняя почта доставила Вам открытку. Она уже ждёт Вас внутри конверта!';

  openCardButton.hidden = false;
  withdrawButton.hidden = true;
}

async function openSandboxCard() {
  if (!checkTelegram()) {
    return;
  }

  openCardButton.disabled = true;
  approvedView.classList.add('is-waiting');
  status.textContent = WAITING_TEXT;

  try {
    if (!(await loadSandboxCards())) {
      approvedView.classList.remove('is-waiting');
      status.textContent = '';
      return;
    }

    stopCardPolling();

    // Первая открытка показывается сразу. Дальше администратор
    // переключает варианты через #sandbox-switcher.
    window.setSandboxCardIndex?.(0);

    await presentCard(sandboxCards[0], { markOpened: false });

  } catch (error) {
    console.error('Не удалось открыть открытку песочницы:', error);

    approvedView.classList.remove('is-waiting');
    status.textContent =
      error.message || 'Не удалось открыть открытку.';

  } finally {
    openCardButton.disabled = false;
  }
}

// Переключение варианта. Рендерер уже выставил свой индекс фона,
// здесь подменяем текст и подпись — MutationObserver в renderer
// сам перерисует PNG.
window.addEventListener('sandbox-card-change', (event) => {
  if (!sandboxMode || !sandboxCards) {
    return;
  }

  const card = sandboxCards[event.detail.index];

  if (!card) {
    return;
  }

  receivedWishText.textContent = card.wish?.text || '';

  receivedWishSignature.textContent =
    card.wish?.signature ||
    'От анонимного участника Клуба классической музыки МГУ';

  receivedWishSignature.classList.toggle(
    'is-signed',
    Boolean(card.wish?.signature)
  );

  // Если открытка уже показана, обновляем и файл для скачивания.
  if (!receivedCardView.hidden && !receivedWishCard.hidden) {
    prepareWishDownload().catch((error) => {
      console.error('Не удалось обновить файл открытки:', error);
      status.textContent = error.message;
    });
  }
});


// -------------------------
// Получение и открытие открытки
// -------------------------

function stopCardPolling() {
  if (cardPollingTimer !== null) {
    clearInterval(cardPollingTimer);
    cardPollingTimer = null;
  }
}

function startCardPolling() {
  stopCardPolling();

  checkMyCardAvailability();

  cardPollingTimer = setInterval(() => {
    checkMyCardAvailability();
  }, 15000);
}

function showDeliveredEnvelope() {
  approvedTitle.textContent = 'Вам пришло письмо!';
  approvedDescription.textContent =
    'Новогодняя почта доставила Вам открытку. Она уже ждёт Вас внутри конверта!';

  openCardButton.hidden = false;
  withdrawButton.hidden = true;

  formNotice.textContent = '';
}

async function checkMyCardAvailability() {
  if (cardCheckInProgress || !approvedView || approvedView.hidden) {
    return;
  }

  if (!checkTelegram()) {
    return;
  }

  cardCheckInProgress = true;

  try {
    const data = await apiRequest('/api/my-card');

    if (data.available) {
      availableCard = data;
      stopCardPolling();
      showDeliveredEnvelope();
    }
  } catch (error) {
    console.error('Не удалось проверить доступность открытки:', error);
  } finally {
    cardCheckInProgress = false;
  }
}

function releaseVideoUrl() {
  receivedVideo.pause();
  receivedVideo.removeAttribute('src');
  receivedVideo.load();

  downloadCard.removeAttribute('href');
  delete downloadCard.dataset.fileName;
}

// Видео не скачивается целиком: плеер стримит его напрямую по
// подписанной ссылке, которую backend выдал в /api/my-card.
// Открытка показывается только когда видео готово к показу, чтобы
// пользователь не видел пустой плеер: пока идёт загрузка, на экране
// остаётся конверт.
const VIDEO_CAPTION_ROLE = 'Член Клуба классической музыки МГУ';
const VIDEO_LOAD_TIMEOUT_MS = 30000;
const VIDEO_METADATA_GRACE_MS = 2500;

function makeVideoCaption(name) {
  const cleanName = (name || '').trim();

  return cleanName
    ? `${cleanName}, ${VIDEO_CAPTION_ROLE}`
    : VIDEO_CAPTION_ROLE;
}

function loadVideoCard(card) {
  return new Promise((resolve, reject) => {
    receivedVideo.hidden = false;
    receivedVideoCaption.hidden = false;
    downloadCard.hidden = false;

    receivedVideoCaption.textContent = makeVideoCaption(card.title);

    releaseVideoUrl();

    const videoUrl = `${API_URL}${card.media_url}`;
    const separator = videoUrl.includes('?') ? '&' : '?';

    downloadCard.href = `${videoUrl}${separator}download=1`;
    downloadCard.dataset.fileName = 'novogodnyaya-otkrytka.mp4';

    let graceTimer = null;
    let hardTimer = null;

    const cleanup = () => {
      clearTimeout(graceTimer);
      clearTimeout(hardTimer);

      receivedVideo.removeEventListener('loadeddata', onReady);
      receivedVideo.removeEventListener('loadedmetadata', onMetadata);
      receivedVideo.removeEventListener('error', onError);
    };

    const fail = (message) => {
      cleanup();
      releaseVideoUrl();
      reject(new Error(message));
    };

    // Первый кадр готов — можно показывать открытку.
    function onReady() {
      cleanup();
      resolve();
    }

    // Размеры уже известны. Если первый кадр не придёт (так бывает
    // на некоторых устройствах), всё равно не держим пользователя.
    function onMetadata() {
      graceTimer = setTimeout(onReady, VIDEO_METADATA_GRACE_MS);
    }

    function onError() {
      console.error('Ошибка загрузки видео:', receivedVideo.error);
      fail('Не удалось открыть открытку. Попробуйте позже.');
    }

    hardTimer = setTimeout(() => {
      fail(
        'Открытка загружается слишком долго. Проверьте интернет и попробуйте ещё раз.'
      );
    }, VIDEO_LOAD_TIMEOUT_MS);

    receivedVideo.addEventListener('loadeddata', onReady);
    receivedVideo.addEventListener('loadedmetadata', onMetadata);
    receivedVideo.addEventListener('error', onError);

    receivedVideo.preload = 'auto';

    // #t=0.001 помогает iOS показать первый кадр до нажатия на play
    receivedVideo.src = `${videoUrl}#t=0.001`;
    receivedVideo.load();
  });
}

// Ошибки уже после показа открытки (обрыв сети во время просмотра).
receivedVideo.addEventListener('error', () => {
  if (!receivedVideo.getAttribute('src') || receivedCardView.hidden) {
    return;
  }

  console.error('Ошибка воспроизведения видео:', receivedVideo.error);

  status.textContent =
    'Не удалось воспроизвести видео. Закройте приложение и откройте снова.';
});
// В Telegram 8.0+ скачивание лучше отдать самому Telegram:
// обычная ссылка в Mini App может не сохранить файл.
downloadCard.addEventListener('click', (event) => {
  const url = downloadCard.href;

  if (!url) {
    return;
  }

  if (
    !tg ||
    typeof tg.downloadFile !== 'function' ||
    !tg.isVersionAtLeast?.('8.0')
  ) {
    return;
  }

  event.preventDefault();

  try {
    tg.downloadFile({
      url,
      file_name: downloadCard.dataset.fileName || 'novogodnyaya-otkrytka'
    });
  } catch (error) {
    console.warn(error);
    tg.openLink(url);
  }
});

// -------------------------
// Открытие конверта и показ открытки
// -------------------------

const WAITING_TEXT = 'Волшебство вот-вот случится…';
const ENVELOPE_OPENING_MS = 1350;
const CARD_REVEAL_MS = 800;

function prefersReducedMotion() {
  return Boolean(
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Печать вспыхивает, конверт наклоняется и уходит вниз.
async function playEnvelopeOpening() {
  if (prefersReducedMotion() || approvedView.hidden) {
    return;
  }

  approvedView.classList.remove('is-waiting');
  approvedView.classList.add('is-opening');

  await wait(ENVELOPE_OPENING_MS);
}

// Лёгкое появление открытки без тяжёлого облака размытия и частиц.
// Анимируются только opacity и transform — это заметно легче для WebView.
function playCardReveal() {
  if (prefersReducedMotion()) {
    return;
  }

  receivedCardView.classList.add('is-revealing');

  setTimeout(() => {
    receivedCardView.classList.remove('is-revealing');
  }, CARD_REVEAL_MS);
}

// Показывает открытку любого типа. Пока видео готовится,
// на экране остаётся конверт.
async function presentCard(card, { animate = true, markOpened = true } = {}) {
  if (card.type === 'video') {
    await loadVideoCard(card);
  } else if (card.type === 'wish') {
    releaseVideoUrl();

    receivedWishText.textContent = card.wish?.text || '';

    receivedWishSignature.textContent =
      card.wish?.signature ||
      'От анонимного участника Клуба классической музыки МГУ';

    receivedWishSignature.classList.toggle(
      'is-signed',
      Boolean(card.wish?.signature)
    );

    // Дожидаемся готового PNG. До этого момента конверт остаётся на экране.
    await prepareWishDownload();

  } else {
    throw new Error('Сервер вернул неизвестный тип открытки.');
  }

  if (animate) {
    await playEnvelopeOpening();
  }

  resetScreen();

  postcardWrap.hidden = true;
  receivedCardView.hidden = false;
  receivedWishCard.hidden = card.type !== 'wish';
  receivedVideoCard.hidden = card.type !== 'video';
  downloadCard.hidden = !downloadCard.getAttribute('href');

  if (animate) {
    playCardReveal();
  }

  receivedCardView.scrollIntoView({
    behavior: animate ? 'smooth' : 'auto',
    block: 'start'
  });

  // Запоминаем первое открытие, чтобы при следующем входе
  // сразу показывать открытку, а не конверт.
  if (markOpened && !card.opened) {
    apiRequest('/api/my-card/opened', 'POST').catch((error) => {
      console.warn('Не удалось сохранить отметку об открытии:', error);
    });
  }
}

// При повторном входе уже открытая открытка показывается сразу.
async function tryShowOpenedCard() {
  try {
    const card = await apiRequest('/api/my-card');

    if (!card.available || !card.opened) {
      return false;
    }

    availableCard = card;

    await presentCard(card, { animate: false });

    return true;
  } catch (error) {
    console.warn('Не удалось сразу показать открытку:', error);
    return false;
  }
}

async function openTestVideoCard() {
  if (!checkTelegram()) {
    return;
  }

  openCardButton.disabled = true;
  approvedView.classList.add('is-waiting');
  status.textContent = WAITING_TEXT;

  try {
    const card = await apiRequest('/api/test-card');

    if (!card.available || card.type !== 'video' || !card.media_url) {
      approvedView.classList.remove('is-waiting');
      status.textContent =
        'Открытка пока недоступна. Попробуйте немного позже.';
      return;
    }

    stopCardPolling();

    await presentCard(card, { markOpened: false });

  } catch (error) {
    console.error('Не удалось открыть тестовую открытку:', error);

    approvedView.classList.remove('is-waiting');
    status.textContent =
      error.message || 'Не удалось открыть открытку.';

  } finally {
    openCardButton.disabled = false;
  }
}

async function openReceivedCard() {
  // Отдельный административный режим проверки настоящего видео.
  if (testVideoMode) {
    await openTestVideoCard();
    return;
  }

  // Административная песочница бумажных открыток.
  if (sandboxMode) {
    await openSandboxCard();
    return;
  }

  if (!checkTelegram()) {
    return;
  }

  openCardButton.disabled = true;
  approvedView.classList.add('is-waiting');
  status.textContent = WAITING_TEXT;

  try {
    const card = await apiRequest('/api/my-card');

    if (!card.available) {
      approvedView.classList.remove('is-waiting');
      status.textContent =
        'Открытка пока недоступна. Попробуйте немного позже.';
      return;
    }

    availableCard = card;

    stopCardPolling();

    await presentCard(card);

  } catch (error) {
    console.error(error);

    approvedView.classList.remove('is-waiting');
    status.textContent =
      error.message || 'Не удалось открыть открытку. Попробуйте позже.';

  } finally {
    openCardButton.disabled = false;
  }
}

function returnToEnvelope() {
  releaseVideoUrl();
  receivedVideo.hidden = false;
  downloadCard.hidden = false;

  receivedCardView.hidden = true;
  approvedView.hidden = false;

  status.textContent = '';

  approvedView.scrollIntoView({
    behavior: 'smooth',
    block: 'start'
  });
}

openCardButton.addEventListener('click', openReceivedCard);

document.addEventListener('visibilitychange', () => {
  if (
    document.visibilityState === 'visible' &&
    !approvedView.hidden &&
    !sandboxMode &&
    !testVideoMode
  ) {
    checkMyCardAvailability();
  }
});

window.addEventListener('focus', () => {
  if (!approvedView.hidden && !sandboxMode && !testVideoMode) {
    checkMyCardAvailability();
  }
});

// -------------------------
// Фоновая музыка
// -------------------------

audio.preload = 'auto';

let musicMessageTimer = null;
let triedTracks = new Set();

function updateMusicButton() {
  const label = musicEnabled ? 'Выключить музыку' : 'Включить музыку';

  musicToggle.setAttribute('aria-pressed', String(musicEnabled));
  musicToggle.setAttribute('aria-label', label);
  musicToggle.classList.toggle('is-playing', musicEnabled);
}

function showMusicMessage(message) {
  clearTimeout(musicMessageTimer);
  musicMessage.textContent = message;

  musicMessageTimer = setTimeout(() => {
    musicMessage.textContent = '';
  }, 4000);
}

function chooseRandomTrack() {
  if (musicTracks.length === 0) {
    return null;
  }

  const availableTracks = musicTracks.length > 1
    ? musicTracks.filter(track => track !== currentTrack)
    : musicTracks;

  return availableTracks[
    Math.floor(Math.random() * availableTracks.length)
  ];
}

function prepareTrack(track) {
  if (!track) {
    return;
  }

  currentTrack = track;
  audio.src = track;
  audio.load();
}

function preloadFirstTrack() {
  const firstTrack = chooseRandomTrack();

  if (!firstTrack) {
    return;
  }

  prepareTrack(firstTrack);
}

async function resumeCurrentTrack() {
  if (!musicEnabled || !currentTrack) {
    return;
  }

  try {
    await audio.play();
    musicMessage.textContent = '';
  } catch (error) {
    if (error.name === 'AbortError' || !musicEnabled) {
      return;
    }

    console.warn('Не удалось запустить музыку:', error);

    showMusicMessage(
      'Не удалось запустить музыку. Попробуйте ещё раз.'
    );

    musicEnabled = false;
    audio.pause();
    updateMusicButton();
  }
}

async function playNextTrack() {
  if (!musicEnabled || musicTracks.length === 0) {
    return;
  }

  if (triedTracks.size >= musicTracks.length) {
    triedTracks.clear();
  }

  let nextTrack = null;

  const availableTracks = musicTracks.filter(
    track => track !== currentTrack && !triedTracks.has(track)
  );

  if (availableTracks.length > 0) {
    nextTrack = availableTracks[
      Math.floor(Math.random() * availableTracks.length)
    ];
  } else {
    triedTracks.clear();
    nextTrack = chooseRandomTrack();
  }

  if (!nextTrack) {
    return;
  }

  triedTracks.add(nextTrack);
  prepareTrack(nextTrack);

  await resumeCurrentTrack();
}

function stopMusic() {
  musicEnabled = false;
  audio.pause();

  updateMusicButton();
  musicMessage.textContent = '';
}

// Когда начинается видеооткрытка, музыка приложения выключается сама.
receivedVideo.addEventListener('play', () => {
  if (musicEnabled) {
    stopMusic();
  }
});

musicToggle.addEventListener('click', () => {
  if (musicEnabled) {
    stopMusic();
    return;
  }

  if (musicTracks.length === 0) {
    showMusicMessage('Музыкальные композиции пока не добавлены.');
    return;
  }

  musicEnabled = true;
  updateMusicButton();

  if (!currentTrack || !audio.src) {
    prepareTrack(chooseRandomTrack());
  }

  resumeCurrentTrack();
});

audio.addEventListener('ended', () => {
  if (musicEnabled) {
    playNextTrack();
  }
});

audio.addEventListener('error', () => {
  if (!currentTrack) {
    return;
  }

  console.warn(
    'Не удалось загрузить композицию:',
    currentTrack
  );

  triedTracks.add(currentTrack);

  if (musicEnabled) {
    playNextTrack();
    return;
  }

  const availableTracks = musicTracks.filter(
    track => track !== currentTrack
  );

  if (availableTracks.length > 0) {
    const alternativeTrack = availableTracks[
      Math.floor(Math.random() * availableTracks.length)
    ];

    prepareTrack(alternativeTrack);
  } else {
    showMusicMessage('Не удалось загрузить музыкальные композиции.');
  }
});

updateMusicButton();
preloadFirstTrack();


// -------------------------
// Модальные окна
// -------------------------

function showSuccessModal() {
  successModal.hidden = false;

  try {
    tg?.HapticFeedback?.notificationOccurred('success');
  } catch (error) {
    console.warn(error);
  }

  successClose.focus();
}

function hideSuccessModal() {
  successModal.hidden = true;
}

function showRejectedModal() {
  rejectedModal.hidden = false;
  newButton.focus();
}

function hideRejectedModal() {
  rejectedModal.hidden = true;
}

successClose.addEventListener('click', hideSuccessModal);

successModal.addEventListener('click', (event) => {
  if (event.target === successModal) {
    hideSuccessModal();
  }
});

rejectedModal.addEventListener('click', (event) => {
  if (event.target === rejectedModal) {
    hideRejectedModal();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!successModal.hidden) {
      hideSuccessModal();
    }

    if (!rejectedModal.hidden) {
      hideRejectedModal();
    }
  }
});


// -------------------------
// Пожелания
// -------------------------

function resizeWishInput() {
  const style = getComputedStyle(wishInput);
  const row = parseFloat(style.lineHeight);
  const padding =
    parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);

  wishInput.style.height = '';
  const rows = Math.ceil((wishInput.scrollHeight - padding - 1) / row);
  wishInput.style.height = `${Math.max(7, rows) * row + padding}px`;
}

wishInput.addEventListener('input', () => {
  counter.textContent = wishInput.value.length;
  resizeWishInput();
});

function resetScreen() {
  stopCardPolling();

  loading.hidden = true;
  wishView.hidden = true;
  wishFormView.hidden = true;
  approvedView.hidden = true;
  receivedCardView.hidden = true;
  receivedWishCard.hidden = true;
  receivedVideoCard.hidden = true;
  postcardWrap.hidden = false;

  wishBadge.hidden = true;
  sendButton.hidden = true;
  withdrawButton.hidden = true;
  openCardButton.hidden = true;
  newButton.disabled = false;
  withdrawConfirm.hidden = true;

  approvedView.classList.remove('is-waiting', 'is-opening');
  receivedCardView.classList.remove('is-revealing');

  formNotice.textContent = '';
  status.textContent = '';

  approvedTitle.textContent = 'Ждёт отправления';
  approvedDescription.textContent =
    'Письмо запечатано и ждёт своего новогоднего адресата. 31 декабря Новогодняя почта доставит его!';
}

function showForm(message = '') {
  resetScreen();

  postcardWrap.hidden = false;
  wishFormView.hidden = false;
  sendButton.hidden = false;

  formNotice.textContent = message;

  resizeWishInput();
}

function showWish(wish) {
  currentWish = wish;
  resetScreen();

  if (wish.status === 'approved') {
    postcardWrap.hidden = true;
    approvedView.hidden = false;

    if (wish.can_withdraw) {
      withdrawButton.hidden = false;
    } else {
      formNotice.textContent =
        'Распределение уже зафиксировано, поэтому отменить его нельзя.';
    }

    startCardPolling();

    return;
  }

  postcardWrap.hidden = false;
  wishView.hidden = false;

  savedWish.textContent = wish.text || '';

  savedSignature.textContent = wish.signature ||
    'От анонимного участника Клуба классической музыки МГУ';

  savedSignature.classList.toggle(
    'is-signed',
    Boolean(wish.signature)
  );

  if (wish.status === 'pending') {
    wishBadge.textContent = 'Письмо проходит почтовую сортировку';
    wishBadge.className = 'badge pending';
    wishBadge.hidden = false;

    if (wish.can_withdraw) {
      withdrawButton.hidden = false;
    } else {
      formNotice.textContent =
        'Распределение уже зафиксировано, поэтому отменить его нельзя.';
    }
  }

  if (wish.status === 'rejected') {
    wishBadge.hidden = true;
  }
}

async function loadMyWish() {
  // Административный тестовый режим не загружает пожелание участника.
  if (testVideoMode) {
    resetScreen();

    postcardWrap.hidden = true;
    approvedView.hidden = false;

    approvedTitle.textContent = 'Вам пришло письмо!';
    approvedDescription.textContent =
      'Новогодняя почта доставила Вам открытку. Она уже ждёт Вас внутри конверта!';

    openCardButton.hidden = false;
    withdrawButton.hidden = true;
    return;
  }

  // Административная песочница открыток.
  if (sandboxMode) {
    if (!(await loadSandboxCards())) {
      return;
    }

    showSandboxEnvelope();
    return;
  }

  if (!tg || !tg.initData) {
    showForm();
    checkTelegram();
    return;
  }

  try {
    const data = await apiRequest('/api/my-wish');
    const wish = data.wish;

    if (!wish) {
      showForm();
    } else if (['pending', 'approved', 'rejected'].includes(wish.status)) {
      // Если открытка уже открывалась, показываем её сразу, без конверта.
      if (wish.status === 'approved' && await tryShowOpenedCard()) {
        return;
      }

      showWish(wish);

      if (wish.status === 'rejected') {
        showRejectedModal();
      }
    } else if (wish.status === 'withdrawn') {
      showForm();
    } else {
      showForm();
    }

  } catch (error) {
    console.error(error);
    loading.hidden = true;
    status.textContent =
      error.message || 'Не удалось загрузить пожелание. Попробуйте позже.';
  }
}


// -------------------------
// Отправка нового пожелания
// -------------------------

sendButton.addEventListener('click', async () => {
  const text = wishInput.value.trim();
  const signature = signatureInput.value.trim();

  if (!text) {
    status.textContent = 'Сначала напишите пожелание.';
    return;
  }

  if (text.length > 300) {
    status.textContent =
      'Пожелание должно быть не длиннее 300 символов.';
    return;
  }

  if (signature.length > 60) {
    status.textContent =
      'Подпись должна быть не длиннее 60 символов.';
    return;
  }

  if (!checkTelegram()) {
    return;
  }

  sendButton.disabled = true;
  status.textContent = 'Отправляем пожелание…';

  try {
    await apiRequest('/api/wishes', 'POST', {
      text,
      signature: signature || null
    });

    wishInput.value = '';
    signatureInput.value = '';
    counter.textContent = '0';

    await loadMyWish();

    showSuccessModal();

  } catch (error) {
    console.error(error);
    status.textContent =
      error.message || 'Не удалось отправить пожелание.';
  } finally {
    sendButton.disabled = false;
  }
});


// -------------------------
// Новое пожелание после отклонения
// -------------------------

newButton.addEventListener('click', async () => {
  if (!checkTelegram()) {
    return;
  }

  newButton.disabled = true;
  status.textContent = 'Загружаем почту…';

  try {
    await apiRequest('/api/replacement-started', 'POST');

    hideRejectedModal();

    wishInput.value = '';
    signatureInput.value = '';
    counter.textContent = '0';

    showForm();

  } catch (error) {
    console.error(error);
    status.textContent =
      error.message || 'Не удалось открыть новую форму. Попробуйте ещё раз.';
  } finally {
    newButton.disabled = false;
  }
});


// -------------------------
// Отмена отправки
// -------------------------

withdrawButton.addEventListener('click', () => {
  withdrawButton.hidden = true;
  withdrawConfirm.hidden = false;
  withdrawConfirm.scrollIntoView({
    behavior: 'smooth',
    block: 'nearest'
  });
});

cancelWithdrawButton.addEventListener('click', () => {
  withdrawConfirm.hidden = true;
  withdrawButton.hidden = false;
});

confirmWithdrawButton.addEventListener('click', async () => {
  if (!checkTelegram()) {
    return;
  }

  confirmWithdrawButton.disabled = true;
  status.textContent = 'Отзываем пожелание…';

  try {
    await apiRequest('/api/withdraw', 'POST');

    wishInput.value = '';
    signatureInput.value = '';
    counter.textContent = '0';

    showForm();

  } catch (error) {
    console.error(error);
    status.textContent =
      error.message || 'Не удалось отозвать пожелание.';
  } finally {
    confirmWithdrawButton.disabled = false;
  }
});


// -------------------------
// Первоначальная загрузка
// -------------------------

loadMyWish();

document.fonts?.ready.then(() => {
  if (!wishFormView.hidden) {
    resizeWishInput();
  }
});
