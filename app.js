const STORAGE_KEY = 'mindflow_data_v1';
const SETTINGS_KEY = 'mindflow_settings_v1';
const DEFAULT_SB_URL = 'https://pmctgzytlhubltqfnvju.supabase.co';
const DEFAULT_SB_KEY = 'sb_publishable_5INgJW8rc0LQHFdewKmyMA_w9yq2I9k';
const GOOGLE_CLIENT_ID = '1049074417684-81asb02vhf90ah5om73ohnt5c8i5h7af.apps.googleusercontent.com';

const state = {
  boards: [],
  activeBoardId: null,
  selectedNodeId: null,
  selectedNodeIds: new Set(),
  selectedLinkId: null,
  pendingLinkFromId: null,
  aiChatScope: 'board',
  newlyCreatedNodeIds: new Set(),
  toolMode: 'pan',
  hideDone: false,
  clipboard: [],
  isInteracting: false,
  view: { x: 120, y: 120, scale: 1 },
  settings: {
    theme: 'dark',
    lang: 'en',
    style: 'stitch',
    aiProvider: 'gemini',
    aiKey: '',
    sbUrl: DEFAULT_SB_URL,
    sbKey: DEFAULT_SB_KEY,
  },
  supabase: null,
  user: null,
  syncTimer: null,
  realtimeChannel: null,
  activeMode: 'personal',
  sharedRooms: [],
  activeRoomId: null,
  roomRealtimeChannel: null,
  roomSyncTimer: null,
  r2Available: null,
  roomKeys: {},
  undoStack: [],
  viewMode: 'canvas',
  nextActionMode: false,
  zenMode: false,
};

const els = {
  viewport: document.getElementById('canvas-viewport'),
  world: document.getElementById('canvas-world'),
  edgesLayer: document.getElementById('edges-layer'),
  nodesLayer: document.getElementById('nodes-layer'),
  boardTitle: document.getElementById('board-title-input'),
  zoomLabel: document.getElementById('zoom-label'),
  syncPill: document.getElementById('sync-pill'),
  boardsDrawer: document.getElementById('boards-drawer'),
  boardsList: document.getElementById('boards-list'),
  cardDrawer: document.getElementById('card-drawer'),
  detailTitle: document.getElementById('detail-title'),
  detailNote: document.getElementById('detail-note'),
  detailColors: document.getElementById('detail-colors'),
  aiModal: document.getElementById('ai-modal'),
  settingsModal: document.getElementById('settings-modal'),
  authModal: document.getElementById('auth-modal'),
  authBtnLabel: document.getElementById('auth-btn-label'),
  selectionBox: document.getElementById('selection-box'),
  selectionBar: document.getElementById('selection-bar'),
  selectionCount: document.getElementById('selection-count'),
  btnToolMode: document.getElementById('btn-tool-mode'),
  btnHideDone: document.getElementById('btn-hide-done'),
  contextMenu: document.getElementById('context-menu'),
  toast: document.getElementById('toast'),
  detailAttachments: document.getElementById('detail-attachments'),
  detailFileInput: document.getElementById('detail-file-input'),
  detailLinkInput: document.getElementById('detail-link-input'),
  dropOverlay: document.getElementById('drop-overlay'),
  imageLightbox: document.getElementById('image-lightbox'),
  lightboxImg: document.getElementById('lightbox-img'),
  lightboxVideo: document.getElementById('lightbox-video'),
  lightboxIframe: document.getElementById('lightbox-iframe'),
  lightboxTitle: document.getElementById('lightbox-title'),
  lightboxOpen: document.getElementById('lightbox-open'),
  roomBadgeBar: document.getElementById('room-badge-bar'),
  roomCodeText: document.getElementById('room-code-text'),
  btnCopyRoomCode: document.getElementById('btn-copy-room-code'),
  btnRotateRoomCode: document.getElementById('btn-rotate-room-code'),
  btnLeaveRoom: document.getElementById('btn-leave-room'),
  sharedRoomsList: document.getElementById('shared-rooms-list'),
  joinRoomCode: document.getElementById('join-room-code'),
  sharedAuthHint: document.getElementById('shared-auth-hint'),
  outlinerView: document.getElementById('outliner-view'),
  outlinerContent: document.getElementById('outliner-content'),
  btnNextAction: document.getElementById('btn-next-action'),
  btnVoiceDock: document.getElementById('btn-voice-dock'),
  btnVoiceAi: document.getElementById('btn-voice-ai'),
  nodeAiBar: document.getElementById('node-ai-bar'),
  nodeAiAskRow: document.getElementById('node-ai-ask-row'),
  nodeAiAskInput: document.getElementById('node-ai-ask-input'),
  btnAiAskMode: document.getElementById('btn-ai-ask-mode'),
  cursorsLayer: document.getElementById('cursors-layer'),
  btnExitZen: document.getElementById('btn-exit-zen'),
  trashModal: document.getElementById('trash-modal'),
  trashList: document.getElementById('trash-list'),
  trashCountBadge: document.getElementById('trash-count-badge'),
  aiChatDrawer: document.getElementById('ai-chat-drawer'),
  aiChatMessages: document.getElementById('ai-chat-messages'),
  aiChatInput: document.getElementById('ai-chat-input'),
  aiChatContext: document.getElementById('ai-chat-context'),
  aiChatChips: document.getElementById('ai-chat-chips'),
};

const STORAGE_BUCKET = 'mindflow-files';
const LOCAL_MAX_FILE_BYTES = 1.5 * 1024 * 1024;
const CLOUD_MAX_FILE_BYTES = 50 * 1024 * 1024;
const R2_MAX_FILE_BYTES = 500 * 1024 * 1024;
let pendingFileTarget = {};
const decryptedBlobUrls = new Map();
const roomKeyCache = new Map();

// --- WebCrypto AES-256-GCM E2EE Engine ---
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function sha256Hex(str) {
  const hash = await crypto.subtle.digest('SHA-256', textEncoder.encode(str));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generatePlainRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = crypto.getRandomValues(new Uint8Array(8));
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[rand[i] % chars.length];
    if (i === 3) code += '-';
  }
  return code;
}

function normalizePlainRoomCode(raw) {
  const clean = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  const bare = clean.replace(/-/g, '');
  if (bare.length === 8) return `${bare.slice(0, 4)}-${bare.slice(4, 8)}`;
  return clean;
}

function generateRandomMediaKey() {
  return bytesToBase64(crypto.getRandomValues(new Uint8Array(32)));
}

async function deriveUserCryptoKey(userId) {
  const hash = await crypto.subtle.digest('SHA-256', textEncoder.encode(`mindflow-user-v1:${userId}`));
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function deriveRoomCryptoKey(plainCode) {
  if (roomKeyCache.has(plainCode)) return roomKeyCache.get(plainCode);
  const baseKey = await crypto.subtle.importKey('raw', textEncoder.encode(plainCode), 'PBKDF2', false, ['deriveKey']);
  const derived = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: textEncoder.encode('mindflow-room-e2ee-v1'),
      iterations: 60000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  roomKeyCache.set(plainCode, derived);
  return derived;
}

async function importMediaCryptoKey(mediaKeyB64) {
  return crypto.subtle.importKey('raw', base64ToBytes(mediaKeyB64), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptJson(obj, cryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, textEncoder.encode(JSON.stringify(obj)));
  return { _e2ee: 1, iv: bytesToBase64(iv), ct: bytesToBase64(new Uint8Array(ct)) };
}

async function decryptJson(encObj, cryptoKey) {
  const iv = base64ToBytes(encObj.iv);
  const ct = base64ToBytes(encObj.ct);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cryptoKey, ct);
  return JSON.parse(textDecoder.decode(plainBuf));
}

async function encryptBytes(arrayBuffer, cryptoKey) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, arrayBuffer));
  const combined = new Uint8Array(12 + ct.length);
  combined.set(iv, 0);
  combined.set(ct, 12);
  return combined;
}

async function decryptBytes(combinedArrayBuffer, cryptoKey) {
  const bytes = new Uint8Array(combinedArrayBuffer);
  const iv = bytes.subarray(0, 12);
  const ct = bytes.subarray(12);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cryptoKey, ct);
}

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

const CLIENT_ID = uid();

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

function getActiveBoard() {
  if (state.activeMode === 'shared' && state.activeRoomId) {
    const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
    if (room) return room;
  }
  return state.boards.find((b) => b.id === state.activeBoardId) || state.boards[0];
}

function createDefaultData() {
  const rootId = uid();
  return {
    activeBoardId: 'default-board',
    boards: [
      {
        id: 'default-board',
        title: 'Новая схема',
        updatedAt: Date.now(),
        nodes: [
          { id: rootId, parentId: null, title: 'Главная идея', note: 'Нажмите ✎ для заметки или «+ Ветка» для нового шага', done: false, color: 'default', x: 120, y: 180 },
        ],
      },
    ],
  };
}

function loadLocal() {
  try {
    const rawSettings = localStorage.getItem(SETTINGS_KEY);
    if (rawSettings) Object.assign(state.settings, JSON.parse(rawSettings));
    if (!localStorage.getItem('mindflow_stitch_v21_applied')) {
      state.settings.style = 'stitch';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      localStorage.setItem('mindflow_stitch_v21_applied', '1');
    }
    const rawData = localStorage.getItem(STORAGE_KEY);
    if (rawData) {
      const parsed = JSON.parse(rawData);
      if (parsed?.roomKeys && typeof parsed.roomKeys === 'object') {
        state.roomKeys = parsed.roomKeys;
      }
      if (parsed?.boards?.length) {
        state.boards = parsed.boards;
        state.activeBoardId = parsed.activeBoardId || parsed.boards[0].id;
        return;
      }
    }
  } catch (e) {
    console.warn('Local load error:', e);
  }
  const def = createDefaultData();
  state.boards = def.boards;
  state.activeBoardId = def.activeBoardId;
}

function saveLocal(skipCloud = false) {
  if (state.activeMode === 'shared' && state.activeRoomId) {
    if (!skipCloud && state.supabase && state.user) {
      scheduleRoomPush();
    }
    return;
  }
  const payload = { boards: state.boards, activeBoardId: state.activeBoardId, roomKeys: state.roomKeys };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  if (!skipCloud && state.supabase && state.user) {
    scheduleCloudPush();
  }
}

function pushUndo() {
  state.undoStack.push(JSON.stringify({
    boards: state.boards,
    activeBoardId: state.activeBoardId,
    sharedRooms: state.sharedRooms,
    activeRoomId: state.activeRoomId,
    activeMode: state.activeMode,
  }));
  if (state.undoStack.length > 30) state.undoStack.shift();
}

function undo() {
  if (!state.undoStack.length) {
    showToast('Nothing to undo');
    return;
  }
  const prev = JSON.parse(state.undoStack.pop());
  if (prev.boards) state.boards = prev.boards;
  if (prev.activeBoardId) state.activeBoardId = prev.activeBoardId;
  if (prev.sharedRooms) state.sharedRooms = prev.sharedRooms;
  if (prev.activeRoomId !== undefined) state.activeRoomId = prev.activeRoomId;
  if (prev.activeMode) state.activeMode = prev.activeMode;
  state.selectedNodeId = null;
  state.selectedNodeIds.clear();
  els.cardDrawer.classList.add('hidden');
  saveLocal();
  renderAll();
  showToast('Undone');
}

function autoLayoutBoard(silent = false) {
  const board = getActiveBoard();
  if (!board || !board.nodes.length) return;
  if (!silent) pushUndo();

  const childrenMap = new Map();
  const nodeIds = new Set(board.nodes.map((n) => n.id));
  for (const n of board.nodes) {
    if (n.parentId && nodeIds.has(n.parentId)) {
      if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
      childrenMap.get(n.parentId).push(n);
    }
  }

  const roots = board.nodes.filter((n) => !n.parentId || !nodeIds.has(n.parentId));
  const dx = 330;
  const gapY = 26;

  function getNodeHeight(node) {
    const dom = els.nodesLayer.querySelector(`[data-id="${node.id}"]`);
    return Math.max(96, dom ? dom.offsetHeight : (node.h || 110));
  }

  function getSubtreeHeight(node) {
    const kids = childrenMap.get(node.id) || [];
    const selfH = getNodeHeight(node);
    if (!kids.length) return selfH;
    const kidsSum = kids.reduce((acc, k) => acc + getSubtreeHeight(k), 0) + gapY * (kids.length - 1);
    return Math.max(selfH, kidsSum);
  }

  function layoutTree(node, x, yStart) {
    const kids = childrenMap.get(node.id) || [];
    const selfH = getNodeHeight(node);
    const totalH = getSubtreeHeight(node);
    node.x = x;
    node.y = Math.round(yStart + totalH / 2 - selfH / 2);

    let curY = yStart;
    for (const k of kids) {
      const kh = getSubtreeHeight(k);
      layoutTree(k, x + dx, curY);
      curY += kh + gapY;
    }
    return totalH;
  }

  let startY = 80;
  for (const r of roots) {
    const h = layoutTree(r, 80, startY);
    startY += h + 64;
  }

  board.updatedAt = Date.now();
  state.view = { x: 40, y: 70, scale: 1 };
  saveLocal();
  renderAll();
  if (!silent) showToast('Схема выровнена');
}

const I18N = {
  en: {
    signIn: 'Sign in',
    signUp: 'Sign up',
    syncNow: 'Sync now',
    signOut: 'Sign out',
    local: 'Local',
    synced: 'Synced',
    connecting: 'Connecting...',
    saving: 'Saving...',
    boards: 'Boards',
    searchBoards: 'Search boards...',
    personal: 'Personal',
    sharedRooms: 'Shared Rooms',
    allBoards: 'All Boards',
    activeRooms: 'Active Rooms',
    join: 'Join',
    createRoom: '+ Create Shared Room',
    sharedHint: 'Sign in with Google to create encrypted shared rooms and join by code.',
    cardDetails: 'Card Details',
    title: 'Title',
    notes: 'Notes',
    accentTag: 'Accent Tag',
    attachments: 'Attachments',
    add: 'Add',
    duplicate: 'Duplicate',
    delete: 'Delete',
    aiAssistant: 'AI Assistant',
    aiPromptPlaceholder: 'Describe a task or question...',
    generateMap: 'Generate map',
    chatWithAi: 'Chat with AI',
    aiChatTitle: 'AI Chat',
    aiChatPlaceholder: 'Ask about your board or discuss ideas...',
    aiChatWelcome: 'Ask anything about your board, cards, or ideas.<br/><br/>I see your entire board and can suggest what to add, update, remove, or improve.',
    addToMap: '+ Add to board',
    toNote: 'Save to note',
    aiThinking: 'AI is thinking...',
    generate: 'Generate',
    back: '← Back',
    skip: 'Skip',
    buildBranches: 'Build branches',
    appearance: 'Appearance',
    language: 'Language',
    theme: 'Theme',
    dark: 'Dark',
    light: 'Light',
    connectors: 'Connectors',
    smooth: 'Smooth',
    elbow: 'Elbow',
    coloredBranches: 'Colored branches',
    on: 'On',
    off: 'Off',
    export: 'Export',
    downloadPng: 'Download PNG',
    downloadMd: 'Download Markdown',
    accountSync: 'Account & Sync',
    accountSub: 'Sign in to sync your encrypted boards and tasks across Desktop and Android.',
    orWithEmail: 'or with email',
    cards: 'cards',
    card: 'card',
    owner: 'Owner',
    returnToCards: 'Return',
    ctxEditCard: 'Notes & Color',
    ctxAttachFile: 'Attach file',
    ctxAiSteps: 'Break into subtasks (AI)',
    ctxCheckRisks: 'Discuss in AI Chat',
    ctxLinkCard: 'Link to card...',
    ctxCopy: 'Copy',
    ctxPaste: 'Paste',
    ctxDelete: 'Delete',
    ctxInsertFile: 'Attach file here',
    ctxAddSticky: 'Add sticky note',
    ctxAiPlan: 'Create plan with AI',
    ctxSelectAll: 'Select all',
    ctxShowDone: 'Show completed',
    ctxHideDone: 'Hide completed',
    ctxAutoLayout: 'Auto-layout board',
    ctxCenter: 'Center all cards',
    toastDoneHidden: 'Completed cards hidden',
    toastDoneShown: 'Showing all cards',
    tipAddCard: 'Add Card',
    tipSelect: 'Select (V)',
    tipPan: 'Pan (H)',
    tipUndo: 'Undo (Ctrl+Z)',
    tipAi: 'AI Assist (K)',
  },
  ru: {
    signIn: 'Войти',
    signUp: 'Регистрация',
    syncNow: 'Синхронизировать',
    signOut: 'Выйти',
    local: 'Локально',
    synced: 'Синхронизировано',
    connecting: 'Подключение...',
    saving: 'Сохранение...',
    boards: 'Доски',
    searchBoards: 'Поиск досок...',
    personal: 'Личные',
    sharedRooms: 'Общие комнаты',
    allBoards: 'Все доски',
    activeRooms: 'Активные комнаты',
    join: 'Войти',
    createRoom: '+ Создать общую комнату',
    sharedHint: 'Войдите через Google, чтобы создавать общие комнаты и заходить по коду.',
    cardDetails: 'Детали карточки',
    title: 'Название',
    notes: 'Заметки',
    accentTag: 'Цветовой тег',
    attachments: 'Вложения',
    add: 'Добавить',
    duplicate: 'Дублировать',
    delete: 'Удалить',
    aiAssistant: 'ИИ-ассистент',
    aiPromptPlaceholder: 'Опишите задачу или вопрос...',
    generateMap: 'Создать карту',
    chatWithAi: 'Чат с ИИ',
    aiChatTitle: 'Чат с ИИ',
    aiChatPlaceholder: 'Обсудите доску или спросите совет...',
    aiChatWelcome: 'Спросите что угодно по доске, задачам или идеям.<br/><br/>Я вижу всю вашу схему и могу предложить, что добавить, обновить, убрать или улучшить.',
    addToMap: '+ На доску',
    toNote: 'В заметку',
    aiThinking: 'ИИ думает...',
    generate: 'Создать',
    back: '← Назад',
    skip: 'Пропустить',
    buildBranches: 'Построить ветки',
    appearance: 'Внешний вид',
    language: 'Язык',
    theme: 'Тема',
    dark: 'Тёмная',
    light: 'Светлая',
    connectors: 'Линии связей',
    smooth: 'Плавные',
    elbow: 'Угловые',
    coloredBranches: 'Цветные ветки',
    on: 'Вкл',
    off: 'Выкл',
    export: 'Экспорт',
    downloadPng: 'Скачать PNG',
    downloadMd: 'Скачать Markdown',
    accountSync: 'Аккаунт и синхронизация',
    accountSub: 'Войдите, чтобы синхронизировать зашифрованные доски между ПК и телефоном.',
    orWithEmail: 'или по почте',
    cards: 'карт.',
    card: 'карт.',
    owner: 'Владелец',
    returnToCards: 'Вернуться',
    ctxEditCard: 'Заметка и цвет',
    ctxAttachFile: 'Прикрепить файл',
    ctxAiSteps: 'Разбить на подзадачи (AI)',
    ctxCheckRisks: 'Обсудить в чате с AI',
    ctxLinkCard: 'Связать с карточкой...',
    ctxCopy: 'Копировать',
    ctxPaste: 'Вставить',
    ctxDelete: 'Удалить',
    ctxInsertFile: 'Прикрепить файл сюда',
    ctxAddSticky: 'Добавить стикер',
    ctxAiPlan: 'Создать план с AI',
    ctxSelectAll: 'Выделить все',
    ctxShowDone: 'Показать выполненные',
    ctxHideDone: 'Скрыть выполненные',
    ctxAutoLayout: 'Выровнять схему',
    ctxCenter: 'К карточкам',
    toastDoneHidden: 'Выполненные скрыты',
    toastDoneShown: 'Показаны все карточки',
    tipAddCard: 'Новая карточка',
    tipSelect: 'Выделение (V)',
    tipPan: 'Рука (H)',
    tipUndo: 'Отмена (Ctrl+Z)',
    tipAi: 'ИИ-ассистент (K)',
  },
};

function getLang() {
  return state.settings.lang === 'ru' ? 'ru' : 'en';
}

function t(key) {
  const dict = I18N[getLang()] || I18N.en;
  return dict[key] ?? I18N.en[key] ?? key;
}

const AI_PROVIDER_GUIDES = {
  gemini: {
    placeholder: 'AIza...',
    en: [
      'Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">Google AI Studio</a> → <b>Create API key</b> (free tier available).',
      'Copy the key (<code class="text-[10.5px]">AIza...</code>).',
      'Paste it below and click <b>Save</b>.',
    ],
    ru: [
      'Откройте <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">Google AI Studio</a> → <b>Create API key</b> (есть бесплатный тариф).',
      'Скопируйте ключ (<code class="text-[10.5px]">AIza...</code>).',
      'Вставьте его ниже и нажмите <b>Сохранить</b>.',
    ],
  },
  openai: {
    placeholder: 'sk-...',
    en: [
      'Open <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">OpenAI API Keys</a> → <b>Create new secret key</b> (requires API balance).',
      'Copy the key (<code class="text-[10.5px]">sk-...</code>).',
      'Paste it below and click <b>Save</b>.',
    ],
    ru: [
      'Откройте <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">OpenAI API Keys</a> → <b>Create new secret key</b> (нужен баланс API).',
      'Скопируйте ключ (<code class="text-[10.5px]">sk-...</code>).',
      'Вставьте его ниже и нажмите <b>Сохранить</b>.',
    ],
  },
  deepseek: {
    placeholder: 'sk-...',
    en: [
      'Open <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">DeepSeek Platform</a> → <b>Create new API key</b>.',
      'Copy the key (<code class="text-[10.5px]">sk-...</code>).',
      'Paste it below and click <b>Save</b>.',
    ],
    ru: [
      'Откройте <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">DeepSeek Platform</a> → <b>Create new API key</b>.',
      'Скопируйте ключ (<code class="text-[10.5px]">sk-...</code>).',
      'Вставьте его ниже и нажмите <b>Сохранить</b>.',
    ],
  },
  groq: {
    placeholder: 'gsk_...',
    en: [
      'Open <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">Groq Console</a> → <b>Create API Key</b> (fast &amp; free tier available).',
      'Copy the key (<code class="text-[10.5px]">gsk_...</code>).',
      'Paste it below and click <b>Save</b>.',
    ],
    ru: [
      'Откройте <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">Groq Console</a> → <b>Create API Key</b> (быстрый бесплатный тариф).',
      'Скопируйте ключ (<code class="text-[10.5px]">gsk_...</code>).',
      'Вставьте его ниже и нажмите <b>Сохранить</b>.',
    ],
  },
  openrouter: {
    placeholder: 'sk-or-...',
    en: [
      'Open <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">OpenRouter Keys</a> → <b>Create Key</b> (free <code class="text-[10.5px]">:free</code> models supported).',
      'Copy the key (<code class="text-[10.5px]">sk-or-...</code>).',
      'Paste it below and click <b>Save</b>.',
    ],
    ru: [
      'Откройте <a href="https://openrouter.ai/keys" target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">OpenRouter Keys</a> → <b>Create Key</b> (есть бесплатные модели <code class="text-[10.5px]">:free</code>).',
      'Скопируйте ключ (<code class="text-[10.5px]">sk-or-...</code>).',
      'Вставьте его ниже и нажмите <b>Сохранить</b>.',
    ],
  },
};

function renderSettingsAiProviderGuide() {
  const provider = AI_PROVIDER_GUIDES[state.settings.aiProvider] ? state.settings.aiProvider : 'gemini';
  const guide = AI_PROVIDER_GUIDES[provider];
  const isRuLang = getLang() === 'ru';

  document.querySelectorAll('.settings-ai-provider-btn').forEach((btn) => {
    const active = btn.dataset.aiProvider === provider;
    btn.classList.toggle('bg-primary', active);
    btn.classList.toggle('text-on-primary', active);
    btn.classList.toggle('border-primary', active);
    btn.classList.toggle('bg-surface', !active);
    btn.classList.toggle('text-on-surface-variant', !active);
    btn.classList.toggle('border-outline-variant/70', !active);
  });

  const stepsEl = document.getElementById('lbl-ai-api-steps');
  if (stepsEl) {
    const items = isRuLang ? guide.ru : guide.en;
    stepsEl.innerHTML = items.map((li) => `<li>${li}</li>`).join('');
  }
  const keyInput = document.getElementById('ai-api-key-input');
  if (keyInput) {
    keyInput.placeholder = guide.placeholder;
    if (!keyInput.value && state.settings.aiKey) keyInput.value = state.settings.aiKey;
  }
}

function applyLanguage() {
  const lang = getLang();
  document.documentElement.lang = lang;
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.langPick === lang);
  });

  const setText = (sel, val) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (el) el.textContent = val;
  };
  const setPlaceholder = (sel, val) => {
    const el = document.querySelector(sel);
    if (el) el.setAttribute('placeholder', val);
  };

  setText('#settings-title', t('appearance'));
  setText('#lbl-language', t('language'));
  setText('#lbl-theme', t('theme'));
  setText('#btn-theme-dark', t('dark'));
  setText('#btn-theme-light', t('light'));
  setText('#lbl-connectors', t('connectors'));
  setText('#btn-edge-bezier', t('smooth'));
  setText('#btn-edge-ortho', t('elbow'));
  setText('#lbl-colored-branches', t('coloredBranches'));
  setText('#btn-edge-color-on', t('on'));
  setText('#btn-edge-color-off', t('off'));
  setText('#lbl-export', t('export'));
  setText('#btn-export-png', t('downloadPng'));
  setText('#btn-export-md', t('downloadMd'));
  const isRuLang = getLang() === 'ru';
  setText('#lbl-ai-api-key', isRuLang ? 'Свой API-ключ ИИ (необязательно)' : 'AI API Key (optional)');
  setText('#lbl-ai-api-hint', isRuLang
    ? 'Встроенный ИИ уже работает. Выберите нейросеть для инструкции:'
    : 'Built-in AI is active by default. Pick a provider for instructions:');
  renderSettingsAiProviderGuide();
  setText('#ai-tab-chat', isRuLang ? 'Чат' : 'Chat');
  setText('#ai-tab-map', isRuLang ? 'Создать карту' : 'Create map');
  setPlaceholder('#ai-popover-input', isRuLang ? 'Опишите задачу или вставьте текст для создания веток...' : 'Describe a task or paste text to generate branches...');
  setText('#ai-popover-gen-label', isRuLang ? 'Создать' : 'Generate');
  setText('#ai-clarify-skip-btn', isRuLang ? 'Пропустить' : 'Skip');
  setText('#btn-sel-copy', t('ctxCopy'));
  setText('#btn-sel-paste', t('ctxPaste'));
  setText('#btn-sel-delete', t('ctxDelete'));
  setText('#ai-api-save-btn', isRuLang ? 'Сохранить' : 'Save');

  if (!state.user) setText('#auth-btn-label', t('signIn'));
  const syncMode = els.syncPill?.classList.contains('synced') ? 'synced' : (els.syncPill?.classList.contains('syncing') ? 'connecting' : 'local');
  if (els.syncPill) setText(els.syncPill.querySelector('.sync-text'), t(syncMode));

  setText('#boards-drawer .text-title-md', t('boards'));
  setPlaceholder('#boards-search-input', t('searchBoards'));
  setText('.drawer-tab[data-drawer-tab="personal"]', t('personal'));
  setText('.drawer-tab[data-drawer-tab="shared"] span:last-child', t('sharedRooms'));
  setText('#drawer-pane-personal > div:first-child', t('allBoards'));
  setText('#drawer-pane-shared > div:first-child', t('activeRooms'));
  setText('#shared-auth-hint', t('sharedHint'));
  setText('#btn-join-room', t('join'));
  setText('#btn-new-shared-room', t('createRoom'));

  setText('#card-drawer h2', t('cardDetails'));
  setText('label[for="detail-title"]', t('title'));
  setText('label[for="detail-note"]', t('notes'));
  setText('#card-drawer .drawer-body > div:nth-child(3) > span', t('accentTag'));
  setText('#card-drawer .drawer-body > div:nth-child(4) > div:first-child > span', t('attachments'));
  setText('#btn-detail-attach-file span:last-child', t('add'));
  setText('#btn-detail-duplicate span:last-child', t('duplicate'));
  setText('#btn-detail-delete span:last-child', t('delete'));

  setText('#ai-assist-popover .text-label-lg', t('aiAssistant'));
  setPlaceholder('#ai-popover-input', t('aiPromptPlaceholder'));
  setText('#ai-assist-popover .ai-chip-btn[data-ai-mode="map"]', t('generateMap'));
  setText('#ai-assist-popover .ai-chip-btn[data-ai-mode="chat"]', t('chatWithAi'));
  setText('#ai-popover-gen-label', t('generate'));
  setText('#ai-chat-title', t('aiChatTitle'));
  setPlaceholder('#ai-chat-input', t('aiChatPlaceholder'));
  setText('#ai-clarify-back-btn', t('back'));
  setText('#ai-clarify-skip-btn', t('skip'));
  setText('#ai-clarify-build-btn span:last-child', t('buildBranches'));

  setText('#btn-add-root span:last-child', t('tipAddCard'));
  setText('#mode-select span:last-child', t('tipSelect'));
  setText('#mode-pan span:last-child', t('tipPan'));
  setText('#btn-undo span:last-child', t('tipUndo'));
  setText('#btn-ai span:last-child', t('tipAi'));

  setText('#auth-modal h2', t('accountSync'));
  setText('#auth-logged-out > p', t('accountSub'));
  setText('#btn-login', t('signIn'));
  setText('#btn-signup', t('signUp'));
  setText('#btn-sync-now', t('syncNow'));
  setText('#btn-logout', t('signOut'));

  updateOffscreenRadarFlag();
}

function applyTheme() {
  const isDark = state.settings.theme === 'dark';
  document.documentElement.setAttribute('data-theme', state.settings.theme);
  document.documentElement.classList.toggle('dark', isDark);
  const themeIcon = document.getElementById('theme-icon');
  if (themeIcon) {
    themeIcon.textContent = isDark ? 'light_mode' : 'dark_mode';
  }
  applyLanguage();
  const style = state.settings.style || 'linear';
  document.documentElement.setAttribute('data-style', style);
  const edgeStyle = state.settings.edgeStyle || 'bezier';
  const coloredEdges = state.settings.coloredEdges !== false;
  document.querySelectorAll('.style-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.style === style);
  });
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.lang = btn.dataset.langPick || 'en';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      applyLanguage();
      renderBoardsList();
      renderSharedRoomsList();
    });
  });

  document.querySelectorAll('.theme-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themePick === state.settings.theme);
  });
  document.querySelectorAll('.edge-style-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.edgeStyle === edgeStyle);
  });
  document.querySelectorAll('.edge-color-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.edgeColor === (coloredEdges ? 'on' : 'off'));
  });
}

// --- Zen Mode ---
function toggleZenMode(force = null) {
  state.zenMode = force === null ? !state.zenMode : Boolean(force);
  document.body.classList.toggle('zen-mode', state.zenMode);
  els.btnExitZen?.classList.toggle('hidden', !state.zenMode);
  if (state.zenMode) {
    els.boardsDrawer?.classList.add('hidden');
    els.cardDrawer?.classList.add('hidden');
    showToast('Zen-режим: нажмите Esc для выхода');
  }
}

// --- 24h Trash ---
const TRASH_KEY = 'mindflow_trash_v1';
const TRASH_TTL_MS = 24 * 60 * 60 * 1000;

function loadTrash() {
  try {
    const raw = localStorage.getItem(TRASH_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveTrash(items) {
  localStorage.setItem(TRASH_KEY, JSON.stringify(items));
  updateTrashBadge();
}

function purgeTrashEntryMedia(entry) {
  if (!state.supabase || !state.user) return;
  const atts = entry.kind === 'attachment'
    ? [entry.attachment]
    : (entry.nodes || []).flatMap((n) => n.attachments || []);
  for (const att of atts) {
    if (!att?.storagePath) continue;
    if (att.storageProvider === 'r2') {
      state.supabase.functions.invoke('r2-upload', { body: { action: 'delete', key: att.storagePath } }).catch(() => {});
    } else {
      state.supabase.storage.from(STORAGE_BUCKET).remove([att.storagePath]).catch(() => {});
    }
  }
}

function pruneExpiredTrash() {
  const now = Date.now();
  const items = loadTrash();
  const kept = [];
  for (const item of items) {
    if (item.expiresAt && item.expiresAt <= now) {
      purgeTrashEntryMedia(item);
    } else {
      kept.push(item);
    }
  }
  if (kept.length !== items.length) {
    saveTrash(kept);
  }
  return kept;
}

function updateTrashBadge() {
  if (!els.trashCountBadge) return;
  const items = loadTrash().filter((i) => !i.expiresAt || i.expiresAt > Date.now());
  els.trashCountBadge.textContent = String(items.length);
  els.trashCountBadge.classList.toggle('hidden', items.length === 0);
}

function addToTrash(entry) {
  const items = pruneExpiredTrash();
  items.unshift({
    ...entry,
    trashId: uid(),
    deletedAt: Date.now(),
    expiresAt: Date.now() + TRASH_TTL_MS,
  });
  saveTrash(items.slice(0, 100));
}

function restoreTrashItem(trashId) {
  const items = pruneExpiredTrash();
  const idx = items.findIndex((i) => i.trashId === trashId);
  if (idx < 0) return;
  const [entry] = items.splice(idx, 1);
  saveTrash(items);

  const board = getActiveBoard();
  if (!board) return;
  pushUndo();
  if (entry.kind === 'nodes' && Array.isArray(entry.nodes)) {
    const existingIds = new Set(board.nodes.map((n) => n.id));
    for (const n of entry.nodes) {
      if (!existingIds.has(n.id)) {
        board.nodes.push(n);
      }
    }
    showToast(`Восстановлено карточек: ${entry.nodes.length}`);
  } else if (entry.kind === 'attachment' && entry.attachment) {
    const target = board.nodes.find((n) => n.id === entry.nodeId) || board.nodes[0];
    if (target) {
      if (!target.attachments) target.attachments = [];
      target.attachments.push(entry.attachment);
      if (state.selectedNodeId === target.id) renderDrawerAttachments(target);
      showToast('Файл восстановлен');
    }
  }
  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  renderTrashModal();
}

function renderTrashModal() {
  if (!els.trashList) return;
  const items = pruneExpiredTrash();
  els.trashList.innerHTML = '';
  if (!items.length) {
    els.trashList.innerHTML = '<div class="muted-text" style="padding:12px 0;text-align:center;">Корзина пуста</div>';
    return;
  }
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'trash-item';
    const leftHours = Math.max(1, Math.ceil((item.expiresAt - Date.now()) / (60 * 60 * 1000)));
    const title = item.kind === 'attachment'
      ? (item.attachment?.name || 'Файл')
      : (item.nodes?.[0]?.title || 'Карточка');
    const sub = item.kind === 'attachment'
      ? `Вложение · ещё ${leftHours} ч.`
      : `Карточек: ${item.nodes?.length || 1} · ещё ${leftHours} ч.`;
    row.innerHTML = `
      <div class="trash-item-info">
        <div class="trash-item-title">${escapeHtml(title)}</div>
        <div class="trash-item-meta">${escapeHtml(sub)}</div>
      </div>
      <button class="secondary-btn" type="button">Восстановить</button>
    `;
    row.querySelector('button')?.addEventListener('click', () => restoreTrashItem(item.trashId));
    els.trashList.appendChild(row);
  }
}

function renderSafeMarkdown(raw) {
  if (!raw) return '';
  const codeBlocks = [];
  let text = String(raw).replace(/```([a-zA-Z0-9_-]*)\r?\n?([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${escapeHtml(code.trim())}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  const formatInline = (s) => escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

  const lines = text.split(/\r?\n/);
  const out = [];
  let listType = null;
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const blockMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
    if (blockMatch) {
      closeList();
      out.push(codeBlocks[Number(blockMatch[1])]);
      continue;
    }
    if (!trimmed) {
      closeList();
      continue;
    }
    const hMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (hMatch) {
      closeList();
      out.push(`<h4>${formatInline(hMatch[1])}</h4>`);
      continue;
    }
    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        out.push('<ul>');
      }
      out.push(`<li>${formatInline(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        out.push('<ol>');
      }
      out.push(`<li>${formatInline(olMatch[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${formatInline(trimmed)}</p>`);
  }
  closeList();
  return out.join('');
}

// --- Rendering ---
function getHiddenDescendantIds(board) {
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (!n.parentId) continue;
    if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
    childrenMap.get(n.parentId).push(n.id);
  }
  const hidden = new Set();
  const hideSubtree = (parentId) => {
    const kids = childrenMap.get(parentId) || [];
    for (const kidId of kids) {
      if (!hidden.has(kidId)) {
        hidden.add(kidId);
        hideSubtree(kidId);
      }
    }
  };
  for (const n of board.nodes) {
    if (n.collapsed) hideSubtree(n.id);
  }
  return hidden;
}

function countAllDescendants(board, nodeId) {
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (!n.parentId) continue;
    if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
    childrenMap.get(n.parentId).push(n.id);
  }
  let count = 0;
  const stack = [...(childrenMap.get(nodeId) || [])];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    count++;
    const kids = childrenMap.get(id) || [];
    for (const k of kids) stack.push(k);
  }
  return count;
}

function findNextActionNodeIds(board) {
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (!n.parentId) continue;
    if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
    childrenMap.get(n.parentId).push(n);
  }
  const candidates = board.nodes.filter((n) => {
    if (n.done) return false;
    const kids = childrenMap.get(n.id) || [];
    return kids.every((k) => k.done);
  });
  return new Set(candidates.slice(0, 3).map((n) => n.id));
}

function toggleNextActionMode() {
  const board = getActiveBoard();
  if (!board) return;
  if (state.nextActionMode) {
    state.nextActionMode = false;
    els.btnNextAction?.classList.remove('active-tool');
    renderAll();
    showToast('Режим фокуса выключен');
    return;
  }
  const focusIds = findNextActionNodeIds(board);
  if (!focusIds.size) {
    showToast('Все задачи уже выполнены!');
    return;
  }
  state.nextActionMode = true;
  els.btnNextAction?.classList.add('active-tool');
  const firstId = [...focusIds][0];
  const firstNode = board.nodes.find((n) => n.id === firstId);
  if (firstNode && state.viewMode === 'canvas') {
    const rect = els.viewport.getBoundingClientRect();
    state.view.x = Math.round(rect.width / 2 - (firstNode.x + 125) * state.view.scale);
    state.view.y = Math.round(rect.height / 2 - (firstNode.y + 45) * state.view.scale);
    renderTransform();
  }
  renderAll();
  showToast(`Ближайших задач к выполнению: ${focusIds.size}`);
}

function renderAll() {
  const board = getActiveBoard();
  if (!board) return;
  els.boardTitle.value = board.title;
  renderTransform();
  if (state.viewMode === 'list') {
    renderOutliner(board);
  } else {
    renderNodes(board);
    renderEdges(board);
  }
  state.newlyCreatedNodeIds.clear();
  renderBoardsList();
}

function fitBoardToViewport() {
  const board = getActiveBoard();
  const visible = (board?.nodes || []).filter((n) => {
    const el = els.nodesLayer?.querySelector(`[data-id="${n.id}"]`);
    return el && el.offsetParent !== null;
  });
  const nodes = visible.length ? visible : (board?.nodes || []);
  if (!nodes.length) {
    state.view = { x: 80, y: 100, scale: 1 };
    renderTransform();
    return;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of nodes) {
    const w = n.w || 290;
    const h = 140;
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + w > maxX) maxX = n.x + w;
    if (n.y + h > maxY) maxY = n.y + h;
  }
  const rect = els.viewport.getBoundingClientRect();
  const pad = 110;
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const scale = Math.min(1.05, Math.max(0.35, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  state.view.scale = scale;
  state.view.x = Math.round(rect.width / 2 - cx * scale);
  state.view.y = Math.round(rect.height / 2 - cy * scale);
  renderTransform();
}

function updateOffscreenRadarFlag() {
  const flag = document.getElementById('offscreen-radar-flag');
  if (!flag || !els.viewport) return;
  const board = getActiveBoard();
  const nodes = board?.nodes || [];
  if (!nodes.length || state.viewMode !== 'canvas') {
    flag.classList.remove('is-visible');
    return;
  }
  const rect = els.viewport.getBoundingClientRect();
  const { x: vx, y: vy, scale } = state.view;
  let anyVisible = false;
  let sumX = 0;
  let sumY = 0;
  for (const n of nodes) {
    const sx = vx + n.x * scale;
    const sy = vy + n.y * scale;
    const sw = (n.w || 290) * scale;
    const sh = 120 * scale;
    sumX += sx + sw / 2;
    sumY += sy + sh / 2;
    if (sx + sw > 20 && sx < rect.width - 20 && sy + sh > 60 && sy < rect.height - 20) {
      anyVisible = true;
    }
  }
  if (anyVisible) {
    flag.classList.remove('is-visible');
    return;
  }
  const cx = sumX / nodes.length;
  const cy = sumY / nodes.length;
  const dx = cx - rect.width / 2;
  const dy = cy - rect.height / 2;
  const deg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90);
  const arrow = document.getElementById('offscreen-radar-arrow');
  const label = document.getElementById('offscreen-radar-text');
  if (arrow) arrow.style.transform = `rotate(${deg}deg)`;
  if (label) label.textContent = `${nodes.length} ${nodes.length === 1 ? t('card') : t('cards')} · ${t('returnToCards')}`;
  flag.classList.add('is-visible');
}

function renderTransform() {
  const { x, y, scale } = state.view;
  els.world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  // Compensate subpixel border/ring dropout when zoomed far out (< 85%)
  const ringW = scale < 0.85 ? Math.min(4.2, 1.35 / scale) : 1;
  const colorRingW = scale < 0.85 ? Math.min(4.8, 1.6 / scale) : 1;
  els.world.style.setProperty('--card-ring-w', `${ringW.toFixed(2)}px`);
  els.world.style.setProperty('--card-color-ring-w', `${colorRingW.toFixed(2)}px`);
  els.world.classList.toggle('is-zoomed-out', scale < 0.72);
  els.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
  updateOffscreenRadarFlag();
}

function updateSelectionBar() {
  if (!els.selectionBar) return;
  const count = state.selectedNodeIds.size;
  if (count > 1) {
    els.selectionCount.textContent = `Выбрано: ${count}`;
    els.selectionBar.classList.remove('hidden');
  } else {
    els.selectionBar.classList.add('hidden');
  }
  updateNodeAiBar();
}

function updateNodeAiBar() {
  if (!els.nodeAiBar) return;
  const shouldShow = state.viewMode === 'canvas' && Boolean(state.selectedNodeId) && state.selectedNodeIds.size <= 1;
  els.nodeAiBar.classList.toggle('hidden', !shouldShow);
  if (!shouldShow) {
    els.nodeAiAskRow?.classList.add('hidden');
  }
  if (els.aiChatDrawer && !els.aiChatDrawer.classList.contains('hidden')) {
    updateAiChatContext();
  }
}

function renderNodes(board) {
  els.nodesLayer.innerHTML = '';
  const hiddenIds = getHiddenDescendantIds(board);
  const focusSet = getFocusedBranchNodeIds(board);
  const nextActionIds = state.nextActionMode ? findNextActionNodeIds(board) : null;
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (n.parentId) {
      if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
      childrenMap.get(n.parentId).push(n);
    }
  }

  for (const node of board.nodes) {
    if (hiddenIds.has(node.id)) continue;
    if (state.hideDone && node.done) continue;
    const isSelected = state.selectedNodeIds.has(node.id) || node.id === state.selectedNodeId;
    const isNextFocus = nextActionIds ? nextActionIds.has(node.id) : false;
    const isDimmed = nextActionIds ? !isNextFocus : false;
    const card = document.createElement('div');
    card.className = 'node-card'
      + (node.done ? ' done' : '')
      + (isSelected ? ' selected' : '')
      + (isNextFocus ? ' node-next-focus' : '')
      + (isDimmed ? ' node-dimmed' : '');
    if (state.pendingLinkFromId === node.id) card.classList.add('is-linking-source');
    if (state.newlyCreatedNodeIds.has(node.id)) {
      const enterIdx = [...state.newlyCreatedNodeIds].indexOf(node.id);
      card.classList.add('is-entering');
      card.style.setProperty('--enter-delay', `${Math.min(enterIdx, 8) * 45}ms`);
    }
    if (focusSet && !focusSet.has(node.id)) {
      card.classList.add('is-dimmed');
    }
    card.dataset.id = node.id;
    card.dataset.color = node.color || 'default';
    card.style.left = `${node.x}px`;
    card.style.top = `${node.y}px`;
    if (node.w) card.style.width = `${node.w}px`;

    const kids = childrenMap.get(node.id) || [];
    const doneKids = kids.filter((k) => k.done).length;
    const progressHtml = kids.length ? `<span class="node-progress">${doneKids}/${kids.length}</span>` : '';
    const descCount = kids.length ? countAllDescendants(board, node.id) : 0;
    const collapseBtnHtml = kids.length
      ? `<button type="button" class="node-collapse-btn${node.collapsed ? ' is-collapsed' : ''}" title="${node.collapsed ? 'Expand branch' : 'Collapse branch'}">${node.collapsed ? `+${descCount}` : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12h14"/></svg>'}</button>`
      : '';
    const isSticky = node.kind === 'sticky';
    if (isSticky) {
      card.classList.add('is-sticky');
      const stickyPh = getLang() === 'ru' ? 'Запишите мысль...' : 'Write a note...';
      const dotColors = [
        { k: 'amber', hex: '#f59e0b' },
        { k: 'indigo', hex: '#3b82f6' },
        { k: 'emerald', hex: '#10b981' },
        { k: 'rose', hex: '#f43f5e' },
      ];
      card.innerHTML = `
        <div class="sticky-header">
          <div class="sticky-colors">
            ${dotColors.map((c) => `<button type="button" class="sticky-color-dot" data-sticky-color="${c.k}" style="background:${c.hex};" title="${c.k}"></button>`).join('')}
          </div>
          <button type="button" class="sticky-del-btn" title="${t('ctxDelete')}"><span class="material-symbols-outlined text-[14px]">close</span></button>
        </div>
        <textarea class="sticky-textarea" placeholder="${stickyPh}">${escapeHtml(node.note || '')}</textarea>
        <div class="node-port port-top" data-port="top" title="Drag to link"></div>
        <div class="node-port port-bottom" data-port="bottom" title="Drag to link"></div>
        <div class="node-port port-left" data-port="left" title="Drag to link"></div>
        <div class="node-resize-handle" title="Изменить размер"></div>
      `;
      const ta = card.querySelector('.sticky-textarea');
      const autoResizeSticky = () => {
        if (!ta) return;
        ta.style.height = 'auto';
        ta.style.height = `${Math.max(92, ta.scrollHeight)}px`;
      };
      ta?.addEventListener('pointerdown', (e) => e.stopPropagation());
      ta?.addEventListener('click', (e) => e.stopPropagation());
      ta?.addEventListener('dblclick', (e) => e.stopPropagation());
      ta?.addEventListener('input', () => {
        autoResizeSticky();
        node.note = ta.value;
        node.title = ta.value.trim().split(/\r?\n/)[0]?.slice(0, 42) || 'Sticky';
        board.updatedAt = Date.now();
        saveLocal();
        renderEdges(board);
      });
      requestAnimationFrame(autoResizeSticky);
      card.querySelectorAll('.sticky-color-dot').forEach((dotBtn) => {
        dotBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
        dotBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          pushUndo();
          node.color = dotBtn.dataset.stickyColor || 'amber';
          board.updatedAt = Date.now();
          saveLocal();
          renderNodes(board);
        });
      });
      card.querySelector('.sticky-del-btn')?.addEventListener('pointerdown', (e) => e.stopPropagation());
      card.querySelector('.sticky-del-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteNodeSubtree(node.id);
      });
      card.querySelectorAll('.node-port').forEach((portEl) => {
        portEl.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          startPortDragLink(e, node, portEl.dataset.port, board);
        });
      });
      setupCardDrag(card, node, board);
      setupCardResize(card, node, board);
      els.nodesLayer.appendChild(card);
      continue;
    }

    const attachmentsHtml = renderNodeAttachmentsHtml(node);
    const coverHtml = renderNodeCoverHtml(node);

    card.innerHTML = `
      ${coverHtml}
      <div class="node-main">
        <button class="node-check" title="Отметить выполненным">
          ${node.done ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
        </button>
        <div class="node-content">
          <div class="node-title">${escapeHtml(node.title || 'Без названия')}</div>
          ${node.note ? `<div class="node-note-preview md-preview">${renderSafeMarkdown(node.note)}</div>` : ''}
        </div>
        ${progressHtml}
      </div>
      ${attachmentsHtml}
      <button class="node-btn edit-node" title="Открыть заметку и настройки">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
      </button>
      <button class="node-branch-btn add-child" title="Создать связанную карточку">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M6 2.5V9.5M2.5 6H9.5"/></svg>
      </button>
      ${collapseBtnHtml}
      <div class="node-port port-top" data-port="top" title="Drag to link"></div>
      <div class="node-port port-bottom" data-port="bottom" title="Drag to link"></div>
      <div class="node-port port-left" data-port="left" title="Drag to link"></div>
      <div class="node-resize-handle" title="Изменить размер"></div>
    `;

    card.querySelectorAll('.node-att-img, .node-att-chip, .node-yt-thumb, .node-link-card').forEach((el) => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
    });
    card.querySelectorAll('.node-yt-thumb[data-yt-att-id]').forEach((ytEl) => {
      ytEl.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const att = (node.attachments || []).find((a) => a.id === ytEl.dataset.ytAttId);
        if (att?.url) window.open(att.url, '_blank', 'noopener');
      });
    });
    card.querySelectorAll('.node-att-img').forEach((imgEl) => {
      const att = (node.attachments || []).find((a) => a.id === imgEl.dataset.attId);
      if (att?.encrypted) {
        resolveEncryptedAttachmentUrl(att).then((blobUrl) => {
          if (blobUrl) imgEl.src = blobUrl;
        }).catch(() => {});
      }
      imgEl.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!att) return;
        const resolved = await resolveEncryptedAttachmentUrl(att);
        openImageLightbox(resolved, att.name);
      });
      imgEl.addEventListener('load', () => renderEdges(board));
    });
    card.querySelectorAll('.node-att-chip[data-video-att-id]').forEach((chipEl) => {
      chipEl.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const att = (node.attachments || []).find((a) => a.id === chipEl.dataset.videoAttId);
        if (!att) return;
        try {
          const resolved = await resolveEncryptedAttachmentUrl(att);
          const videoEl = document.createElement('video');
          videoEl.className = 'node-inline-video';
          videoEl.controls = true;
          videoEl.autoplay = true;
          videoEl.playsInline = true;
          videoEl.src = resolved;
          videoEl.addEventListener('pointerdown', (ev) => ev.stopPropagation());
          videoEl.addEventListener('click', (ev) => ev.stopPropagation());
          chipEl.replaceWith(videoEl);
          renderEdges(board);
        } catch {
          showToast('Не удалось открыть видео');
        }
      });
    });
    card.querySelectorAll('.node-att-chip[data-enc-att-id]').forEach((chipEl) => {
      chipEl.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const att = (node.attachments || []).find((a) => a.id === chipEl.dataset.encAttId);
        if (!att) return;
        try {
          const blobUrl = await resolveEncryptedAttachmentUrl(att);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = att.name || 'file';
          a.target = '_blank';
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch {
          showToast('Не удалось расшифровать файл');
        }
      });
    });

    // 1-click checkbox
    card.querySelector('.node-check')?.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.node-check')?.addEventListener('click', (e) => {
      e.stopPropagation();
      pushUndo();
      node.done = !node.done;
      board.updatedAt = Date.now();
      saveLocal();
      renderNodes(board);
      renderEdges(board);
    });

    // Add child branch
    card.querySelector('.add-child')?.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.add-child')?.addEventListener('click', (e) => {
      e.stopPropagation();
      addChildNode(node.id);
    });

    // Collapse / Expand branch
    card.querySelector('.node-collapse-btn')?.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.node-collapse-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      node.collapsed = !node.collapsed;
      board.updatedAt = Date.now();
      saveLocal();
      renderAll();
    });

    // Open details drawer
    card.querySelector('.edit-node')?.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.edit-node')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openCardDrawer(node.id);
    });

    // Hover ports -> drag to create cross-link
    card.querySelectorAll('.node-port').forEach((portEl) => {
      portEl.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        startPortDragLink(e, node, portEl.dataset.port, board);
      });
    });

    // Click-to-link completion when "Link to card..." mode is active (capture phase prevents drag/Card Details)
    card.addEventListener('pointerdown', (e) => {
      if (state.pendingLinkFromId) {
        e.preventDefault();
        e.stopPropagation();
        const fromId = state.pendingLinkFromId;
        state.pendingLinkFromId = null;
        document.body.classList.remove('is-linking');
        if (fromId !== node.id) {
          addCrossLink(fromId, node.id);
        } else {
          renderNodes(board);
        }
      }
    }, { capture: true });

    // Drag & Resize card (mouse + touch)
    setupCardDrag(card, node, board);
    setupCardResize(card, node, board);
    els.nodesLayer.appendChild(card);
  }
  updateSelectionBar();
}

function getFocusedBranchNodeIds(board) {
  if (!board || state.isInteracting || state.selectedNodeIds.size !== 1 || !state.selectedNodeId || (board.nodes || []).length < 4) {
    return null;
  }
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const selNode = nodeMap.get(state.selectedNodeId);
  if (!selNode || selNode.kind === 'sticky') return null;
  const set = new Set([state.selectedNodeId]);
  let cur = selNode;
  while (cur?.parentId && !set.has(cur.parentId)) {
    set.add(cur.parentId);
    cur = nodeMap.get(cur.parentId);
  }
  let added = true;
  while (added) {
    added = false;
    for (const n of board.nodes) {
      if (n.parentId && set.has(n.parentId) && !set.has(n.id)) {
        set.add(n.id);
        added = true;
      }
    }
  }
  for (const l of (board.links || [])) {
    if (l.from === state.selectedNodeId && l.to) set.add(l.to);
    if (l.to === state.selectedNodeId && l.from) set.add(l.from);
  }
  return set.size > 1 ? set : null;
}

function renderEdges(board) {
  const hiddenIds = getHiddenDescendantIds(board);
  const focusSet = getFocusedBranchNodeIds(board);
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const paths = [];
  const offset = 5000;

  for (const node of board.nodes) {
    if (!node.parentId) continue;
    if (hiddenIds.has(node.id) || hiddenIds.has(node.parentId)) continue;
    if (state.hideDone && node.done) continue;
    const parent = nodeMap.get(node.parentId);
    if (!parent) continue;
    if (state.hideDone && parent.done) continue;

    const pEl = els.nodesLayer.querySelector(`[data-id="${parent.id}"]`);
    const cEl = els.nodesLayer.querySelector(`[data-id="${node.id}"]`);
    const pw = pEl ? pEl.offsetWidth : 230;
    const ph = pEl ? pEl.offsetHeight : 90;
    const cw = cEl ? cEl.offsetWidth : 230;
    const ch = cEl ? cEl.offsetHeight : 90;

    const pcx = parent.x + pw / 2;
    const pcy = parent.y + ph / 2;
    const ccx = node.x + cw / 2;
    const ccy = node.y + ch / 2;
    const diffX = ccx - pcx;
    const diffY = ccy - pcy;

    let x1, y1, x2, y2, cx1, cy1, cx2, cy2;

    if (Math.abs(diffX) >= Math.abs(diffY)) {
      if (diffX >= 0) {
        x1 = parent.x + pw;
        y1 = pcy;
        x2 = node.x;
        y2 = ccy;
        const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
        cx1 = x1 + dx; cy1 = y1;
        cx2 = x2 - dx; cy2 = y2;
      } else {
        x1 = parent.x;
        y1 = pcy;
        x2 = node.x + cw;
        y2 = ccy;
        const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
        cx1 = x1 - dx; cy1 = y1;
        cx2 = x2 + dx; cy2 = y2;
      }
    } else {
      if (diffY >= 0) {
        x1 = pcx;
        y1 = parent.y + ph;
        x2 = ccx;
        y2 = node.y;
        const dy = Math.max(40, Math.abs(y2 - y1) * 0.5);
        cx1 = x1; cy1 = y1 + dy;
        cx2 = x2; cy2 = y2 - dy;
      } else {
        x1 = pcx;
        y1 = parent.y;
        x2 = ccx;
        y2 = node.y + ch;
        const dy = Math.max(40, Math.abs(y2 - y1) * 0.5);
        cx1 = x1; cy1 = y1 - dy;
        cx2 = x2; cy2 = y2 + dy;
      }
    }

    const edgeStyle = state.settings.edgeStyle || 'bezier';
    const coloredEdges = state.settings.coloredEdges !== false;
    const edgeColor = coloredEdges
      ? (node.color && node.color !== 'default' ? node.color : (parent.color && parent.color !== 'default' ? parent.color : ''))
      : '';

    let d;
    if (edgeStyle === 'ortho') {
      const sx = x1 + offset;
      const sy = y1 + offset;
      const ex = x2 + offset;
      const ey = y2 + offset;
      if (Math.abs(diffX) >= Math.abs(diffY)) {
        const mx = (sx + ex) / 2;
        const r = Math.min(12, Math.abs(mx - sx), Math.abs(ey - sy) / 2);
        if (r < 2) {
          d = `M ${sx} ${sy} L ${mx} ${sy} L ${mx} ${ey} L ${ex} ${ey}`;
        } else {
          const dirX = ex >= sx ? 1 : -1;
          const dirY = ey >= sy ? 1 : -1;
          d = `M ${sx} ${sy} L ${mx - r * dirX} ${sy} Q ${mx} ${sy} ${mx} ${sy + r * dirY} L ${mx} ${ey - r * dirY} Q ${mx} ${ey} ${mx + r * dirX} ${ey} L ${ex} ${ey}`;
        }
      } else {
        const my = (sy + ey) / 2;
        const r = Math.min(12, Math.abs(my - sy), Math.abs(ex - sx) / 2);
        if (r < 2) {
          d = `M ${sx} ${sy} L ${sx} ${my} L ${ex} ${my} L ${ex} ${ey}`;
        } else {
          const dirX = ex >= sx ? 1 : -1;
          const dirY = ey >= sy ? 1 : -1;
          d = `M ${sx} ${sy} L ${sx} ${my - r * dirY} Q ${sx} ${my} ${sx + r * dirX} ${my} L ${ex - r * dirX} ${my} Q ${ex} ${my} ${ex} ${my + r * dirY} L ${ex} ${ey}`;
        }
      }
    } else {
      d = `M ${x1 + offset} ${y1 + offset} C ${cx1 + offset} ${cy1 + offset}, ${cx2 + offset} ${cy2 + offset}, ${x2 + offset} ${y2 + offset}`;
    }
    const colorAttr = edgeColor ? ` data-color="${escapeHtml(edgeColor)}"` : '';
    const enterIdx = state.newlyCreatedNodeIds.has(node.id) ? [...state.newlyCreatedNodeIds].indexOf(node.id) : -1;
    const enterAttr = enterIdx >= 0 ? ` pathLength="1" style="--enter-delay:${Math.min(enterIdx, 8) * 45}ms"` : '';
    const dimCls = (focusSet && (!focusSet.has(node.id) || !focusSet.has(parent.id))) ? ' is-dimmed' : '';
    paths.push(`<path class="edge-path ${node.done ? 'done' : ''}${enterIdx >= 0 ? ' is-entering' : ''}${dimCls}"${colorAttr}${enterAttr} d="${d}" />`);
  }

  // Render manual cross-links (dotted blue curves with arrow + midpoint delete on select)
  const crossPaths = [];
  for (const link of (board.links || [])) {
    if (!link?.from || !link?.to) continue;
    if (hiddenIds.has(link.from) || hiddenIds.has(link.to)) continue;
    const fromNode = nodeMap.get(link.from);
    const toNode = nodeMap.get(link.to);
    if (!fromNode || !toNode) continue;
    if (state.hideDone && (fromNode.done || toNode.done)) continue;

    const fEl = els.nodesLayer.querySelector(`[data-id="${fromNode.id}"]`);
    const tEl = els.nodesLayer.querySelector(`[data-id="${toNode.id}"]`);
    const fw = fEl ? fEl.offsetWidth : 230;
    const fh = fEl ? fEl.offsetHeight : 90;
    const tw = tEl ? tEl.offsetWidth : 230;
    const th = tEl ? tEl.offsetHeight : 90;
    const fcx = fromNode.x + fw / 2;
    const fcy = fromNode.y + fh / 2;
    const tcx = toNode.x + tw / 2;
    const tcy = toNode.y + th / 2;
    const dx = tcx - fcx;
    const dy = tcy - fcy;

    let sx, sy, ex, ey, cx1, cy1, cx2, cy2;
    if (Math.abs(dx) >= Math.abs(dy)) {
      sx = dx >= 0 ? fromNode.x + fw : fromNode.x;
      sy = fcy;
      ex = dx >= 0 ? toNode.x : toNode.x + tw;
      ey = tcy;
      const curve = Math.max(48, Math.abs(ex - sx) * 0.45);
      cx1 = sx + (dx >= 0 ? curve : -curve); cy1 = sy;
      cx2 = ex + (dx >= 0 ? -curve : curve); cy2 = ey;
    } else {
      sx = fcx;
      sy = dy >= 0 ? fromNode.y + fh : fromNode.y;
      ex = tcx;
      ey = dy >= 0 ? toNode.y : toNode.y + th;
      const curve = Math.max(48, Math.abs(ey - sy) * 0.45);
      cx1 = sx; cy1 = sy + (dy >= 0 ? curve : -curve);
      cx2 = ex; cy2 = ey + (dy >= 0 ? -curve : curve);
    }

    const d = `M ${sx + offset} ${sy + offset} C ${cx1 + offset} ${cy1 + offset}, ${cx2 + offset} ${cy2 + offset}, ${ex + offset} ${ey + offset}`;
    const isSel = state.selectedLinkId === link.id;
    const marker = isSel ? 'url(#cross-arrow-selected)' : 'url(#cross-arrow)';
    const linkDimCls = (focusSet && (!focusSet.has(fromNode.id) || !focusSet.has(toNode.id))) ? ' is-dimmed' : '';
    crossPaths.push(`<path class="cross-edge-path${isSel ? ' is-selected' : ''}${linkDimCls}" data-link-id="${escapeHtml(link.id)}" d="${d}" marker-end="${marker}" />`);
    crossPaths.push(`<path class="cross-edge-hit" data-link-id="${escapeHtml(link.id)}" d="${d}" />`);

    if (isSel) {
      const mx = 0.125 * sx + 0.375 * cx1 + 0.375 * cx2 + 0.125 * ex + offset;
      const my = 0.125 * sy + 0.375 * cy1 + 0.375 * cy2 + 0.125 * ey + offset;
      crossPaths.push(`<g class="cross-edge-del" data-link-id="${escapeHtml(link.id)}" transform="translate(${mx}, ${my})"><circle r="10" /><path d="M -3.2 -3.2 L 3.2 3.2 M 3.2 -3.2 L -3.2 3.2" /></g>`);
    }
  }

  const defs = `<defs>
    <marker id="cross-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#3b82f6" />
    </marker>
    <marker id="cross-arrow-selected" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#60a5fa" />
    </marker>
  </defs>`;
  els.edgesLayer.innerHTML = defs + paths.join('') + crossPaths.join('');
}

function addCrossLink(fromId, toId) {
  const board = getActiveBoard();
  if (!board || !fromId || !toId || fromId === toId) return;
  if (!Array.isArray(board.links)) board.links = [];
  const exists = board.links.some((l) => (l.from === fromId && l.to === toId) || (l.from === toId && l.to === fromId));
  if (exists) {
    showToast(getLang() === 'ru' ? 'Связь уже существует' : 'Link already exists');
    return;
  }
  pushUndo();
  const link = { id: uid(), from: fromId, to: toId };
  board.links.push(link);
  state.selectedLinkId = null;
  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  showToast(getLang() === 'ru' ? 'Связь добавлена' : 'Link created');
}

function deleteCrossLink(linkId) {
  const board = getActiveBoard();
  if (!board || !Array.isArray(board.links)) return;
  if (!board.links.some((l) => l.id === linkId)) return;
  pushUndo();
  board.links = board.links.filter((l) => l.id !== linkId);
  if (state.selectedLinkId === linkId) state.selectedLinkId = null;
  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  showToast(getLang() === 'ru' ? 'Связь удалена' : 'Link removed');
}

function startClickLinkMode(fromId) {
  state.pendingLinkFromId = fromId;
  state.selectedLinkId = null;
  document.body.classList.add('is-linking');
  const board = getActiveBoard();
  if (board) renderNodes(board);
  showToast(getLang() === 'ru' ? 'Кликните по целевой карточке для связи (Esc — отмена)' : 'Click target card to link (Esc to cancel)');
}

function startPortDragLink(e, fromNode, portDir, board) {
  e.preventDefault();
  document.body.classList.add('is-linking');
  const offset = 5000;
  const fEl = els.nodesLayer.querySelector(`[data-id="${fromNode.id}"]`);
  const fw = fEl ? fEl.offsetWidth : 230;
  const fh = fEl ? fEl.offsetHeight : 90;
  let sx = fromNode.x + fw / 2;
  let sy = fromNode.y + fh / 2;
  if (portDir === 'left') sx = fromNode.x;
  else if (portDir === 'right') sx = fromNode.x + fw;
  else if (portDir === 'top') sy = fromNode.y;
  else if (portDir === 'bottom') sy = fromNode.y + fh;

  const tempPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  tempPath.id = 'temp-link-path';
  els.edgesLayer.appendChild(tempPath);

  let hoveredTargetId = null;
  const updateHover = (clientX, clientY) => {
    const vpRect = els.viewport.getBoundingClientRect();
    const cx = (clientX - vpRect.left - state.view.x) / state.view.scale;
    const cy = (clientY - vpRect.top - state.view.y) / state.view.scale;
    const curve = Math.max(40, Math.abs(cx - sx) * 0.4);
    const d = `M ${sx + offset} ${sy + offset} C ${sx + (cx >= sx ? curve : -curve) + offset} ${sy + offset}, ${cx + (cx >= sx ? -curve : curve) + offset} ${cy + offset}, ${cx + offset} ${cy + offset}`;
    tempPath.setAttribute('d', d);

    const el = document.elementFromPoint(clientX, clientY)?.closest?.('.node-card');
    const tid = el?.dataset?.id && el.dataset.id !== fromNode.id ? el.dataset.id : null;
    if (hoveredTargetId && hoveredTargetId !== tid) {
      els.nodesLayer.querySelector(`[data-id="${hoveredTargetId}"]`)?.classList.remove('link-target-hover');
    }
    hoveredTargetId = tid;
    if (hoveredTargetId) {
      els.nodesLayer.querySelector(`[data-id="${hoveredTargetId}"]`)?.classList.add('link-target-hover');
    }
  };

  updateHover(e.clientX, e.clientY);

  const onMove = (ev) => updateHover(ev.clientX, ev.clientY);
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    document.body.classList.remove('is-linking');
    if (hoveredTargetId) {
      els.nodesLayer.querySelector(`[data-id="${hoveredTargetId}"]`)?.classList.remove('link-target-hover');
      addCrossLink(fromNode.id, hoveredTargetId);
    }
    tempPath.remove();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// --- Attachments, Files & Links ---
function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function isValidHttpUrl(text) {
  const trimmed = String(text || '').trim();
  if (!/^https?:\/\/\S+$/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {}
  return null;
}

function getLinkLabel(url) {
  try {
    const u = new URL(url);
    const path = u.pathname && u.pathname !== '/' ? u.pathname : '';
    const full = u.hostname.replace(/^www\./, '') + path;
    return full.length > 42 ? `${full.slice(0, 39)}...` : full;
  } catch {
    return url;
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

async function compressImageToWebP(file) {
  const mime = String(file?.type || '');
  if (!mime.startsWith('image/') || mime === 'image/svg+xml' || mime === 'image/gif') {
    return { file, compressedFrom: null };
  }
  try {
    let bitmap = null;
    let width = 0;
    let height = 0;
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      const url = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
      URL.revokeObjectURL(url);
      bitmap = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
    }
    if (!width || !height) return { file, compressedFrom: null };

    const maxSide = 1920;
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { file, compressedFrom: null };
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    if (typeof bitmap.close === 'function') bitmap.close();

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (!blob || (blob.size >= file.size && scale === 1)) {
      return { file, compressedFrom: null };
    }
    const baseName = (file.name || 'image').replace(/\.[^.]+$/, '');
    const webpFile = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
    return { file: webpFile, compressedFrom: file.size };
  } catch (err) {
    console.warn('WebP compression skipped:', err);
    return { file, compressedFrom: null };
  }
}

async function uploadFileAttachment(rawFile) {
  if (!rawFile) return null;
  const origName = rawFile.name || '';
  const { file, compressedFrom } = await compressImageToWebP(rawFile);
  const isImg = String(file.type || '').startsWith('image/');
  const type = isImg ? 'image' : 'file';
  const displayName = file.name || origName || (isImg ? 'Изображение.webp' : 'Файл');

  if (compressedFrom && compressedFrom - file.size > 10240) {
    showToast(`Фото сжато в WebP: ${formatBytes(compressedFrom)} → ${formatBytes(file.size)}`);
  }

  const origFile = file;
  let uploadTargetFile = file;
  let ext = (displayName.split('.').pop() || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
  let contentType = file.type || 'application/octet-stream';
  let isEncrypted = false;
  const origMime = contentType;

  if (state.supabase && state.user && state.activeMode === 'shared' && state.activeRoomId) {
    const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
    if (room) {
      if (!room.mediaKey) room.mediaKey = generateRandomMediaKey();
      const mediaKey = await importMediaCryptoKey(room.mediaKey);
      const encBytes = await encryptBytes(await file.arrayBuffer(), mediaKey);
      uploadTargetFile = new File([encBytes], 'encrypted.enc', { type: 'application/octet-stream' });
      ext = 'enc';
      contentType = 'application/octet-stream';
      isEncrypted = true;
    }
  }

  if (state.supabase && state.user) {
    // 1. Try Cloudflare R2 first if configured
    if (state.r2Available !== false) {
      try {
        const { data: r2Data, error: r2Err } = await state.supabase.functions.invoke('r2-upload', {
          body: { action: 'presign', ext, contentType, size: uploadTargetFile.size || 0 },
        });
        if (!r2Err && r2Data?.configured === true && r2Data?.full !== true && r2Data.uploadUrl) {
          state.r2Available = true;
          if (uploadTargetFile.size > R2_MAX_FILE_BYTES) {
            showToast(`Файл «${displayName}» больше 500 МБ`);
            return null;
          }
          const putRes = await fetch(r2Data.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body: uploadTargetFile,
          });
          if (!putRes.ok) throw new Error(`R2 PUT ${putRes.status}`);
          if (isEncrypted) {
            decryptedBlobUrls.set(r2Data.publicUrl, URL.createObjectURL(origFile));
          }
          return {
            id: uid(),
            type,
            name: displayName,
            url: r2Data.publicUrl,
            size: origFile.size || 0,
            storagePath: r2Data.key,
            storageProvider: 'r2',
            ...(isEncrypted ? { encrypted: true, mime: origMime } : {}),
          };
        } else if (!r2Err && r2Data?.configured === false) {
          state.r2Available = false;
        }
      } catch (err) {
        console.warn('R2 upload fallback to Supabase Storage:', err);
      }
    }

    // 2. Fallback to Supabase Storage (up to 50 MB)
    if (uploadTargetFile.size > CLOUD_MAX_FILE_BYTES) {
      showToast(`Файл «${displayName}» больше 50 МБ`);
      return null;
    }
    const safeKey = `${state.user.id}/${uid()}${ext ? `.${ext}` : ''}`;
    const { error } = await state.supabase.storage.from(STORAGE_BUCKET).upload(safeKey, uploadTargetFile, {
      contentType,
      upsert: false,
    });
    if (error) {
      console.error('Storage upload error:', error);
      showToast(`Ошибка загрузки «${displayName}»`);
      return null;
    }
    const { data } = state.supabase.storage.from(STORAGE_BUCKET).getPublicUrl(safeKey);
    if (isEncrypted) {
      decryptedBlobUrls.set(data.publicUrl, URL.createObjectURL(origFile));
    }
    return {
      id: uid(),
      type,
      name: displayName,
      url: data.publicUrl,
      size: origFile.size || 0,
      storagePath: safeKey,
      storageProvider: 'supabase',
      ...(isEncrypted ? { encrypted: true, mime: origMime } : {}),
    };
  }

  if (file.size > LOCAL_MAX_FILE_BYTES) {
    showToast('Без входа в аккаунт можно прикреплять файлы до 1.5 МБ. Войдите через Google для файлов до 50 МБ.');
    return null;
  }

  const dataUrl = await fileToDataUrl(file);
  return { id: uid(), type, name: displayName, url: dataUrl, size: file.size || 0 };
}

function attachItemsToTarget(attachments, { targetNodeId = null, clientX = null, clientY = null } = {}) {
  const valid = (attachments || []).filter(Boolean);
  if (!valid.length) return;

  pushUndo();
  const board = getActiveBoard();
  let targetNode = targetNodeId ? board.nodes.find((n) => n.id === targetNodeId) : null;

  if (targetNode) {
    targetNode.attachments = [...(targetNode.attachments || []), ...valid];
  } else {
    const rect = els.viewport.getBoundingClientRect();
    const cx = clientX ?? rect.left + rect.width / 2;
    const cy = clientY ?? rect.top + rect.height / 2;
    const x = Math.round((cx - rect.left - state.view.x) / state.view.scale - 110);
    const y = Math.round((cy - rect.top - state.view.y) / state.view.scale - 45);
    const first = valid[0];
    targetNode = {
      id: uid(),
      parentId: null,
      title: first.name || 'Вложение',
      note: '',
      done: false,
      color: 'default',
      x,
      y,
      attachments: valid,
    };
    board.nodes.push(targetNode);
    state.selectedNodeId = targetNode.id;
    state.selectedNodeIds = new Set([targetNode.id]);
  }

  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  if (!els.cardDrawer.classList.contains('hidden') && state.selectedNodeId === targetNode.id) {
    renderDrawerAttachments(targetNode);
  }
  showToast(valid.length > 1 ? `Добавлено вложений: ${valid.length}` : `Прикреплено: ${valid[0].name}`);
}

async function handleIncomingFiles(fileList, targetOpts = {}) {
  const files = Array.from(fileList || []).filter(Boolean);
  if (!files.length) return;
  if (state.supabase && state.user) {
    showToast(files.length > 1 ? 'Загрузка файлов...' : 'Загрузка файла...');
  }
  const results = await Promise.all(files.map((f) => uploadFileAttachment(f)));
  attachItemsToTarget(results, targetOpts);
}

function handleIncomingUrl(rawUrl, targetOpts = {}) {
  const url = isValidHttpUrl(rawUrl);
  if (!url) return false;
  attachItemsToTarget([{ id: uid(), type: 'link', name: getLinkLabel(url), url, size: 0 }], targetOpts);
  return true;
}

async function resolveEncryptedAttachmentUrl(att) {
  if (!att?.encrypted) return att?.url || '';
  if (decryptedBlobUrls.has(att.url)) return decryptedBlobUrls.get(att.url);
  const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
  if (!room?.mediaKey) return att.url;
  const res = await fetch(att.url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const encBuf = await res.arrayBuffer();
  const key = await importMediaCryptoKey(room.mediaKey);
  const plainBuf = await decryptBytes(encBuf, key);
  const blob = new Blob([plainBuf], { type: att.mime || 'application/octet-stream' });
  const blobUrl = URL.createObjectURL(blob);
  decryptedBlobUrls.set(att.url, blobUrl);
  return blobUrl;
}

function openYouTubeMiniPlayer(url) {
  if (!url) return;
  if (window.innerWidth > 768) {
    const w = 860;
    const h = 520;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - h) / 2));
    const win = window.open(
      url,
      'mindflow_yt_player',
      `width=${w},height=${h},left=${left},top=${top},resizable=yes,scrollbars=yes`,
    );
    if (win) {
      win.focus();
      return;
    }
  }
  window.open(url, '_blank', 'noopener');
}

function extractYouTubeId(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v');
        return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null;
      }
      const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
      if (m) return m[1];
    }
  } catch {}
  return null;
}

function isVideoAttachment(att) {
  if (!att) return false;
  if (att.type === 'video') return true;
  if ((att.mime || '').startsWith('video/')) return true;
  return /\.(mp4|webm|mov|m4v|ogv)(\?|$)/i.test(att.name || att.url || '');
}

function detectCoverTheme(text) {
  const s = ` ${String(text || '').toLowerCase()} `;
  if (/(?:^|[^а-яёa-z])(vpn|сервер|протокол|vless|xtls|dpi|код|api|сайт|техн|архитект|хостинг|бэкенд|backend|server|code|deploy|dev|infra)/.test(s)) return 'tech';
  if (/(?:^|[^а-яёa-z])(маркет|реклам|seo|трафик|продвиж|пост|чат|соцсет|аудитор|marketing|traffic|growth|outreach)/.test(s)) return 'marketing';
  if (/(?:^|[^а-яёa-z])(цен[ауыео]|прайс|оплат|монетиз|продаж|бюджет|подписк|деньг|платеж|тариф|price|money|sales|payment|revenue)/.test(s)) return 'money';
  if (/(?:^|[^а-яёa-z])(дизайн|ui|ux|макет|прототип|интерфейс|стиль|бренд|цвет|обложк|design|brand|visual|figma)/.test(s)) return 'design';
  if (/(?:^|[^а-яёa-z])(метрик|kpi|аналит|фидбек|опрос|тест|исследован|отзыв|analytics|feedback|metric|test|research)/.test(s)) return 'analytics';
  if (/(?:^|[^а-яёa-z])(запуск|старт|релиз|цель|mvp|план|этап|launch|goal|roadmap|release)/.test(s)) return 'launch';
  if (/(?:^|[^а-яёa-z])(контент|стать|блог|faq|текст|оффер|видео|подкаст|content|copy|offer|article|video)/.test(s)) return 'content';
  if (/(?:^|[^а-яёa-z])(команд|люд|пользов|сообществ|поддерж|набор|team|user|community|support|people)/.test(s)) return 'team';
  return 'launch';
}

const NODE_COVER_THEMES = {
  tech: {
    grad: ['#0f172a', '#1e3a8a'],
    lightGrad: ['#eff6ff', '#dbeafe'],
    accent: '#60a5fa',
    labelRu: 'Техника',
    labelEn: 'Tech',
    icon: 'terminal',
    art: '<circle cx="242" cy="24" r="28" fill="currentColor" opacity="0.12"/><path d="M210 42 L232 22 L252 34 L276 14" stroke="currentColor" stroke-width="2" fill="none" opacity="0.55"/><circle cx="232" cy="22" r="3.5" fill="currentColor" opacity="0.8"/><circle cx="252" cy="34" r="3.5" fill="currentColor" opacity="0.8"/><circle cx="276" cy="14" r="3.5" fill="currentColor" opacity="0.8"/>',
  },
  marketing: {
    grad: ['#17153b', '#312e81'],
    lightGrad: ['#eef2ff', '#e0e7ff'],
    accent: '#818cf8',
    labelRu: 'Продвижение',
    labelEn: 'Growth',
    icon: 'campaign',
    art: '<circle cx="248" cy="31" r="30" fill="currentColor" opacity="0.12"/><path d="M218 46 Q240 12 274 20" stroke="currentColor" stroke-width="2" fill="none" opacity="0.5"/><path d="M226 52 Q248 22 278 30" stroke="currentColor" stroke-width="1.6" fill="none" opacity="0.35"/><circle cx="274" cy="20" r="4" fill="currentColor" opacity="0.75"/>',
  },
  money: {
    grad: ['#06281e', '#065f46'],
    lightGrad: ['#ecfdf5', '#d1fae5'],
    accent: '#34d399',
    labelRu: 'Финансы',
    labelEn: 'Revenue',
    icon: 'payments',
    art: '<rect x="216" y="34" width="10" height="18" rx="3" fill="currentColor" opacity="0.35"/><rect x="232" y="24" width="10" height="28" rx="3" fill="currentColor" opacity="0.55"/><rect x="248" y="14" width="10" height="38" rx="3" fill="currentColor" opacity="0.8"/><circle cx="268" cy="18" r="14" fill="currentColor" opacity="0.12"/>',
  },
  design: {
    grad: ['#2e1065', '#4c1d95'],
    lightGrad: ['#f5f3ff', '#ede9fe'],
    accent: '#a78bfa',
    labelRu: 'Дизайн',
    labelEn: 'Design',
    icon: 'palette',
    art: '<rect x="220" y="12" width="38" height="28" rx="6" stroke="currentColor" stroke-width="1.8" fill="currentColor" fill-opacity="0.12" opacity="0.7"/><circle cx="260" cy="40" r="14" fill="currentColor" opacity="0.28"/>',
  },
  analytics: {
    grad: ['#2a1805', '#78350f'],
    lightGrad: ['#fffbeb', '#fef3c7'],
    accent: '#fbbf24',
    labelRu: 'Аналитика',
    labelEn: 'Insights',
    icon: 'insights',
    art: '<circle cx="248" cy="31" r="24" stroke="currentColor" stroke-width="1.5" fill="none" opacity="0.28"/><circle cx="248" cy="31" r="13" stroke="currentColor" stroke-width="1.5" fill="none" opacity="0.45"/><circle cx="248" cy="31" r="4" fill="currentColor" opacity="0.85"/>',
  },
  launch: {
    grad: ['#0c1e35', '#1d4ed8'],
    lightGrad: ['#eff6ff', '#dbeafe'],
    accent: '#38bdf8',
    labelRu: 'Запуск',
    labelEn: 'Launch',
    icon: 'rocket_launch',
    art: '<ellipse cx="246" cy="32" rx="36" ry="14" transform="rotate(-18 246 32)" stroke="currentColor" stroke-width="1.5" fill="none" opacity="0.4"/><circle cx="256" cy="24" r="10" fill="currentColor" opacity="0.22"/><circle cx="222" cy="40" r="3" fill="currentColor" opacity="0.7"/>',
  },
  content: {
    grad: ['#3b0d1e', '#881337'],
    lightGrad: ['#fff1f2', '#ffe4e6'],
    accent: '#fb7185',
    labelRu: 'Контент',
    labelEn: 'Content',
    icon: 'edit_note',
    art: '<rect x="218" y="12" width="52" height="38" rx="6" fill="currentColor" opacity="0.14"/><path d="M226 24h36M226 32h28M226 40h20" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.6"/>',
  },
  team: {
    grad: ['#082f49', '#0f766e'],
    lightGrad: ['#f0fdfa', '#ccfbf1'],
    accent: '#2dd4bf',
    labelRu: 'Люди',
    labelEn: 'Audience',
    icon: 'groups',
    art: '<circle cx="232" cy="28" r="9" fill="currentColor" opacity="0.3"/><circle cx="254" cy="24" r="11" fill="currentColor" opacity="0.45"/><circle cx="268" cy="38" r="7" fill="currentColor" opacity="0.25"/>',
  },
};

const NODE_COVER_PHOTOS = {
  tech: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?auto=format&fit=crop&w=600&q=75',
  marketing: 'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=600&q=75',
  money: 'https://images.unsplash.com/photo-1554224155-6726b3ff858f?auto=format&fit=crop&w=600&q=75',
  design: 'https://images.unsplash.com/photo-1561070791-2526d30994b5?auto=format&fit=crop&w=600&q=75',
  analytics: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=600&q=75',
  launch: 'https://images.unsplash.com/photo-1517976487492-5750f3195933?auto=format&fit=crop&w=600&q=75',
  content: 'https://images.unsplash.com/photo-1455390582262-044cdead277a?auto=format&fit=crop&w=600&q=75',
  team: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=600&q=75',
};

function renderNodeCoverHtml(node) {
  if (!node?.cover) return '';
  const themeKey = NODE_COVER_THEMES[node.cover] ? node.cover : detectCoverTheme(node.title);
  const th = NODE_COVER_THEMES[themeKey] || NODE_COVER_THEMES.launch;
  const isDark = state.settings.theme !== 'light';
  const [c1, c2] = isDark ? th.grad : th.lightGrad;
  const lbl = getLang() === 'ru' ? th.labelRu : th.labelEn;
  const photoUrl = node.coverUrl || NODE_COVER_PHOTOS[themeKey] || '';
  const photoHtml = photoUrl
    ? `<img class="node-cover-photo" src="${escapeHtml(photoUrl)}" alt="" loading="lazy" draggable="false" onerror="this.remove()" /><div class="node-cover-scrim"></div>`
    : '';
  return `<div class="node-cover" style="background:linear-gradient(135deg,${c1},${c2});color:${th.accent};">
    <svg viewBox="0 0 290 62" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${th.art}</svg>
    ${photoHtml}
    <span class="node-cover-badge"><span class="material-symbols-outlined text-[12px]">${th.icon}</span><span>${lbl}</span></span>
  </div>`;
}

function renderNodeAttachmentsHtml(node) {
  const list = node.attachments;
  if (!list || !list.length) return '';
  const itemsHtml = list.map((att) => {
    if (att.type === 'image') {
      if (att.encrypted) {
        return `<img class="node-att-img" alt="${escapeHtml(att.name)}" loading="lazy" draggable="false" data-att-id="${escapeHtml(att.id)}" />`;
      }
      return `<img class="node-att-img" src="${escapeHtml(att.url)}" alt="${escapeHtml(att.name)}" loading="lazy" draggable="false" data-att-id="${escapeHtml(att.id)}" />`;
    }
    if (att.type === 'link') {
      const ytId = extractYouTubeId(att.url);
      if (ytId) {
        return `<div class="node-yt-thumb" data-yt-att-id="${escapeHtml(att.id)}" title="${escapeHtml(att.name)}"><img src="https://i.ytimg.com/vi/${escapeHtml(ytId)}/hqdefault.jpg" alt="${escapeHtml(att.name)}" loading="lazy" draggable="false" /><span class="node-yt-play"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg></span></div>`;
      }
      let domain = 'link';
      try { domain = new URL(att.url).hostname.replace(/^www\./, ''); } catch {}
      const favUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`;
      return `<a class="node-link-card" href="${escapeHtml(att.url)}" target="_blank" rel="noopener" title="${escapeHtml(att.url)}">
        <img class="node-link-fav" src="${favUrl}" alt="" loading="lazy" onerror="this.style.display='none'" />
        <span class="node-link-meta">
          <span class="node-link-title">${escapeHtml(att.name || domain)}</span>
          <span class="node-link-domain">${escapeHtml(domain)}</span>
        </span>
        <span class="material-symbols-outlined text-[14px] opacity-60 flex-shrink-0">open_in_new</span>
      </a>`;
    }
    const isVideo = isVideoAttachment(att);
    const icon = att.type === 'link' ? '🔗' : (isVideo ? '🎬' : '📄');
    if (isVideo) {
      return `<a class="node-att-chip" href="#" data-video-att-id="${escapeHtml(att.id)}" title="${escapeHtml(att.name)}"><span>${att.encrypted ? '🔒 ' : ''}${icon}</span><span class="node-att-name">${escapeHtml(att.name)}</span></a>`;
    }
    if (att.encrypted) {
      return `<a class="node-att-chip" href="#" data-enc-att-id="${escapeHtml(att.id)}" title="${escapeHtml(att.name)}"><span>🔒 ${icon}</span><span class="node-att-name">${escapeHtml(att.name)}</span></a>`;
    }
    const dlAttr = att.type === 'file' ? ` download="${escapeHtml(att.name)}"` : '';
    return `<a class="node-att-chip" href="${escapeHtml(att.url)}" target="_blank" rel="noopener"${dlAttr} title="${escapeHtml(att.name)}"><span>${icon}</span><span class="node-att-name">${escapeHtml(att.name)}</span></a>`;
  }).join('');
  return `<div class="node-attachments">${itemsHtml}</div>`;
}

function openImageLightbox(url, title, mediaType = 'image') {
  if (!els.imageLightbox || !els.lightboxImg) return;
  const mode = mediaType === true ? 'video' : (mediaType || 'image');
  els.lightboxTitle.textContent = title || (mode === 'video' ? 'Видео' : (mode === 'youtube' ? 'YouTube' : 'Изображение'));
  els.lightboxOpen.href = url;

  if (mode !== 'image') {
    els.lightboxImg.src = '';
    els.lightboxImg.classList.add('hidden');
  }
  if (mode !== 'video' && els.lightboxVideo) {
    els.lightboxVideo.pause();
    els.lightboxVideo.removeAttribute('src');
    els.lightboxVideo.load();
    els.lightboxVideo.classList.add('hidden');
  }
  if (mode !== 'youtube' && els.lightboxIframe) {
    els.lightboxIframe.src = '';
    els.lightboxIframe.classList.add('hidden');
  }

  if (mode === 'youtube' && els.lightboxIframe) {
    const ytId = extractYouTubeId(url);
    if (ytId) {
      els.lightboxIframe.src = `https://www.youtube.com/embed/${ytId}?autoplay=1`;
      els.lightboxIframe.classList.remove('hidden');
    }
  } else if (mode === 'video' && els.lightboxVideo) {
    els.lightboxVideo.src = url;
    els.lightboxVideo.classList.remove('hidden');
  } else {
    els.lightboxImg.src = url;
    els.lightboxImg.classList.remove('hidden');
  }
  els.imageLightbox.classList.remove('hidden');
}

function closeImageLightbox() {
  if (!els.imageLightbox) return;
  els.imageLightbox.classList.add('hidden');
  if (els.lightboxImg) els.lightboxImg.src = '';
  if (els.lightboxVideo) {
    els.lightboxVideo.pause();
    els.lightboxVideo.removeAttribute('src');
    els.lightboxVideo.load();
    els.lightboxVideo.classList.add('hidden');
  }
  if (els.lightboxIframe) {
    els.lightboxIframe.src = '';
    els.lightboxIframe.classList.add('hidden');
  }
}

function renderDrawerAttachments(node) {
  if (!els.detailAttachments) return;
  els.detailAttachments.innerHTML = '';
  const list = node?.attachments || [];
  if (!list.length) return;

  for (const att of list) {
    const row = document.createElement('div');
    row.className = 'detail-att-item';

    if (att.type === 'image') {
      const img = document.createElement('img');
      img.className = 'detail-att-thumb';
      img.alt = att.name;
      if (att.encrypted) {
        resolveEncryptedAttachmentUrl(att).then((u) => { img.src = u; }).catch(() => {});
      } else {
        img.src = att.url;
      }
      img.addEventListener('click', async () => {
        const u = await resolveEncryptedAttachmentUrl(att);
        openImageLightbox(u, att.name);
      });
      row.appendChild(img);
    } else {
      const iconBox = document.createElement('div');
      iconBox.className = 'detail-att-icon';
      iconBox.textContent = att.type === 'link' ? '🔗' : '📄';
      row.appendChild(iconBox);
    }

    const info = document.createElement('div');
    info.className = 'detail-att-info';
    const link = document.createElement('a');
    link.className = 'detail-att-link';
    link.href = att.encrypted ? '#' : att.url;
    link.target = '_blank';
    link.rel = 'noopener';
    if (att.type === 'file' && !att.encrypted) link.download = att.name;
    link.textContent = (att.encrypted ? '🔒 ' : '') + att.name;
    if (att.type === 'image') {
      link.addEventListener('click', async (e) => {
        e.preventDefault();
        const u = await resolveEncryptedAttachmentUrl(att);
        openImageLightbox(u, att.name);
      });
    } else if (att.type === 'link' && extractYouTubeId(att.url)) {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        window.open(att.url, '_blank', 'noopener');
      });
    } else if (isVideoAttachment(att)) {
      link.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          const u = await resolveEncryptedAttachmentUrl(att);
          openImageLightbox(u, att.name, true);
        } catch {
          showToast('Не удалось открыть видео');
        }
      });
    } else if (att.encrypted) {
      link.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          const u = await resolveEncryptedAttachmentUrl(att);
          const a = document.createElement('a');
          a.href = u;
          a.download = att.name || 'file';
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch {
          showToast('Не удалось расшифровать файл');
        }
      });
    }
    info.appendChild(link);

    const meta = document.createElement('span');
    meta.className = 'detail-att-meta';
    meta.textContent = att.type === 'link' ? att.url : (formatBytes(att.size) || 'Файл');
    info.appendChild(meta);
    row.appendChild(info);

    const delBtn = document.createElement('button');
    delBtn.className = 'detail-att-remove';
    delBtn.type = 'button';
    delBtn.title = 'Удалить вложение';
    delBtn.textContent = '✕';
    delBtn.addEventListener('click', async () => {
      pushUndo();
      const board = getActiveBoard();
      node.attachments = (node.attachments || []).filter((a) => a.id !== att.id);
      addToTrash({ kind: 'attachment', nodeId: node.id, attachment: att });
      board.updatedAt = Date.now();
      saveLocal();
      renderDrawerAttachments(node);
      renderNodes(board);
      renderEdges(board);
      showToast('Файл перемещён в корзину (24 ч)');
    });
    row.appendChild(delBtn);

    els.detailAttachments.appendChild(row);
  }
}

// --- Card Drag & Canvas Pan/Zoom/Marquee ---
function setupCardDrag(card, node, board) {
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let moved = false;
  let origPositions = new Map();

  card.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();

    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      if (state.selectedNodeIds.has(node.id)) {
        state.selectedNodeIds.delete(node.id);
        if (state.selectedNodeId === node.id) {
          state.selectedNodeId = state.selectedNodeIds.values().next().value || null;
        }
        renderNodes(board);
        return;
      } else {
        state.selectedNodeIds.add(node.id);
        state.selectedNodeId = node.id;
      }
    } else if (!state.selectedNodeIds.has(node.id)) {
      state.selectedNodeIds = new Set([node.id]);
      state.selectedNodeId = node.id;
    } else {
      state.selectedNodeId = node.id;
    }

    origPositions = new Map();
    for (const id of state.selectedNodeIds) {
      const n = board.nodes.find((item) => item.id === id);
      if (n) origPositions.set(id, { x: n.x, y: n.y });
    }

    dragging = true;
    state.isInteracting = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    card.setPointerCapture(e.pointerId);
  });

  card.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = (e.clientX - startX) / state.view.scale;
    const dy = (e.clientY - startY) / state.view.scale;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    for (const [id, orig] of origPositions.entries()) {
      const n = board.nodes.find((item) => item.id === id);
      if (!n) continue;
      n.x = Math.round(orig.x + dx);
      n.y = Math.round(orig.y + dy);
      const el = els.nodesLayer.querySelector(`[data-id="${id}"]`);
      if (el) {
        el.style.left = `${n.x}px`;
        el.style.top = `${n.y}px`;
      }
    }
    renderEdges(board);
  });

  function finishCardDrag(e) {
    if (!dragging) return;
    dragging = false;
    state.isInteracting = false;
    try { card.releasePointerCapture(e.pointerId); } catch {}
    if (moved) {
      const movedPositions = new Map();
      for (const [id, orig] of origPositions.entries()) {
        const n = board.nodes.find((item) => item.id === id);
        if (n) {
          movedPositions.set(id, { x: n.x, y: n.y });
          n.x = orig.x;
          n.y = orig.y;
        }
      }
      pushUndo();
      for (const [id, pos] of movedPositions.entries()) {
        const n = board.nodes.find((item) => item.id === id);
        if (n) {
          n.x = pos.x;
          n.y = pos.y;
        }
      }
      board.updatedAt = Date.now();
      saveLocal();
    } else {
      renderNodes(board);
      const chatOpen = els.aiChatDrawer && !els.aiChatDrawer.classList.contains('hidden');
      if (chatOpen) {
        state.aiChatScope = 'node';
        updateAiChatContext();
      } else if (node.kind !== 'sticky' && state.selectedNodeIds.size === 1 && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.target.closest('button, a, input, textarea, video')) {
        openCardDrawer(node.id);
      }
    }
  }

  card.addEventListener('pointerup', finishCardDrag);
  card.addEventListener('pointercancel', finishCardDrag);

  card.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    openCardDrawer(node.id);
  });
}

function setupCardResize(card, node, board) {
  const handle = card.querySelector('.node-resize-handle');
  if (!handle) return;

  let resizing = false;
  let startX = 0;
  let startY = 0;
  let origW = 0;
  let origH = 0;
  let prevW = undefined;
  let prevH = undefined;
  let changed = false;

  handle.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    resizing = true;
    state.isInteracting = true;
    changed = false;
    startX = e.clientX;
    startY = e.clientY;
    origW = card.offsetWidth;
    origH = card.offsetHeight;
    prevW = node.w;
    prevH = node.h;
    handle.setPointerCapture(e.pointerId);
  });

  handle.addEventListener('pointermove', (e) => {
    if (!resizing) return;
    const dx = (e.clientX - startX) / state.view.scale;
    const dy = (e.clientY - startY) / state.view.scale;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) changed = true;
    const newW = Math.round(Math.min(680, Math.max(190, origW + dx)));
    const newH = Math.round(Math.min(600, Math.max(96, origH + dy)));
    node.w = newW;
    node.h = newH;
    card.style.width = `${newW}px`;
    card.style.minHeight = `${newH}px`;
    renderEdges(board);
  });

  function finishResize(e) {
    if (!resizing) return;
    resizing = false;
    state.isInteracting = false;
    try { handle.releasePointerCapture(e.pointerId); } catch {}
    if (changed) {
      const finalW = node.w;
      const finalH = node.h;
      node.w = prevW;
      node.h = prevH;
      pushUndo();
      node.w = finalW;
      node.h = finalH;
      board.updatedAt = Date.now();
      saveLocal();
    }
  }

  handle.addEventListener('pointerup', finishResize);
  handle.addEventListener('pointercancel', finishResize);
}

function setupViewportPanZoom() {
  const activePointers = new Map();
  let mode = null; // 'pan' | 'select' | 'pinch'
  let startX = 0;
  let startY = 0;
  let origX = 0;
  let origY = 0;
  let lastPinchDist = 0;
  let rightDragged = false;

  els.viewport.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (rightDragged) {
      rightDragged = false;
      return;
    }

    const cardEl = e.target.closest('.node-card');
    const board = getActiveBoard();
    if (cardEl && board) {
      const nodeId = cardEl.dataset.id;
      const node = board.nodes.find((n) => n.id === nodeId);
      if (!node) return;
      if (!state.selectedNodeIds.has(nodeId)) {
        state.selectedNodeIds = new Set([nodeId]);
        state.selectedNodeId = nodeId;
        renderNodes(board);
      }
      showContextMenu(e.clientX, e.clientY, [
        {
          label: t('ctxAttachFile'),
          onClick: () => {
            pendingFileTarget = { targetNodeId: nodeId };
            els.detailFileInput?.click();
          },
        },
        {
          label: t('ctxAiSteps'),
          onClick: () => runAIDeepenNode(nodeId),
        },
        {
          label: t('ctxCheckRisks'),
          onClick: () => {
            state.selectedNodeId = nodeId;
            state.aiChatScope = 'node';
            openAiChatDrawer();
            document.getElementById('ai-tab-chat')?.click();
          },
        },
        { type: 'sep' },
        { label: t('ctxCopy'), kbd: 'Ctrl+C', onClick: copySelectedNodes },
        { label: t('ctxPaste'), kbd: 'Ctrl+V', disabled: !state.clipboard.length, onClick: pasteClipboardNodes },
        { type: 'sep' },
        { label: t('ctxDelete'), kbd: 'Del', danger: true, onClick: deleteSelectedNodes },
      ]);
    } else {
      const canvasMenuItems = [
        {
          label: t('ctxAddSticky'),
          onClick: () => addStickyNoteAt(e.clientX, e.clientY),
        },
        {
          label: t('ctxInsertFile'),
          onClick: () => {
            pendingFileTarget = { clientX: e.clientX, clientY: e.clientY };
            els.detailFileInput?.click();
          },
        },
      ];
      if (state.clipboard.length) {
        canvasMenuItems.push({ label: t('ctxPaste'), kbd: 'Ctrl+V', onClick: pasteClipboardNodes });
      }
      canvasMenuItems.push(
        {
          label: t('ctxAiPlan'),
          onClick: () => toggleAiPopover(true),
        },
        { type: 'sep' },
        { label: t('ctxSelectAll'), kbd: 'Ctrl+A', onClick: selectAllNodes },
        {
          label: state.hideDone ? t('ctxShowDone') : t('ctxHideDone'),
          onClick: () => {
            state.hideDone = !state.hideDone;
            renderAll();
            showToast(state.hideDone ? t('toastDoneHidden') : t('toastDoneShown'));
          },
        },
        { label: t('ctxAutoLayout'), onClick: autoLayoutBoard },
      );
      showContextMenu(e.clientX, e.clientY, canvasMenuItems);
    }
  });

  els.viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.node-card') || e.target.closest('#card-drawer') || e.target.closest('#ai-chat-drawer') || e.target.closest('#offscreen-radar-flag') || e.target.closest('.bottom-controls') || e.target.closest('#bottom-dock-wrapper') || e.target.closest('#zoom-controls-pill') || e.target.closest('.zoom-corner-controls') || e.target.closest('#ai-assist-popover') || e.target.closest('.selection-bar') || e.target.closest('.node-ai-bar')) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      mode = 'pinch';
      els.selectionBox?.classList.add('hidden');
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      return;
    }

    const useSelect = ((state.toolMode === 'select' && e.button === 0) || (e.shiftKey && e.button === 0)) && e.button !== 2 && e.button !== 1;
    mode = useSelect ? 'select' : 'pan';
    startX = e.clientX;
    startY = e.clientY;
    origX = state.view.x;
    origY = state.view.y;
    rightDragged = false;

    if (mode === 'pan') {
      els.viewport.classList.add('panning');
    } else if (els.selectionBox) {
      els.selectionBox.style.left = `${startX}px`;
      els.selectionBox.style.top = `${startY}px`;
      els.selectionBox.style.width = '0px';
      els.selectionBox.style.height = '0px';
      els.selectionBox.classList.remove('hidden');
    }
    els.viewport.setPointerCapture(e.pointerId);
  });

  els.viewport.addEventListener('pointermove', (e) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (mode === 'pinch' && activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (lastPinchDist > 0 && dist > 0) {
        const factor = dist / lastPinchDist;
        const newScale = Math.min(2.2, Math.max(0.35, state.view.scale * factor));
        const rect = els.viewport.getBoundingClientRect();
        const mx = (pts[0].x + pts[1].x) / 2 - rect.left;
        const my = (pts[0].y + pts[1].y) / 2 - rect.top;
        state.view.x = mx - ((mx - state.view.x) * newScale) / state.view.scale;
        state.view.y = my - ((my - state.view.y) * newScale) / state.view.scale;
        state.view.scale = newScale;
        renderTransform();
      }
      lastPinchDist = dist;
      return;
    }

    if (mode === 'pan') {
      if (e.buttons === 2 && (Math.abs(e.clientX - startX) > 4 || Math.abs(e.clientY - startY) > 4)) {
        rightDragged = true;
      }
      state.view.x = origX + (e.clientX - startX);
      state.view.y = origY + (e.clientY - startY);
      renderTransform();
    } else if (mode === 'select' && els.selectionBox) {
      const left = Math.min(startX, e.clientX);
      const top = Math.min(startY, e.clientY);
      const width = Math.abs(e.clientX - startX);
      const height = Math.abs(e.clientY - startY);
      els.selectionBox.style.left = `${left}px`;
      els.selectionBox.style.top = `${top}px`;
      els.selectionBox.style.width = `${width}px`;
      els.selectionBox.style.height = `${height}px`;
    }
  });

  function endPointer(e) {
    activePointers.delete(e.pointerId);
    if (mode === 'pinch') {
      if (activePointers.size < 2) mode = null;
      return;
    }
    if (!mode) return;

    const dx = Math.abs(e.clientX - startX);
    const dy = Math.abs(e.clientY - startY);

    if (mode === 'pan') {
      els.viewport.classList.remove('panning');
      if (dx < 4 && dy < 4 && !e.shiftKey) {
        state.selectedNodeIds.clear();
        state.selectedNodeId = null;
        els.cardDrawer?.classList.add('hidden');
        renderNodes(getActiveBoard());
      }
    } else if (mode === 'select') {
      els.selectionBox?.classList.add('hidden');
      if (dx < 4 && dy < 4) {
        if (!e.shiftKey) {
          state.selectedNodeIds.clear();
          state.selectedNodeId = null;
          els.cardDrawer?.classList.add('hidden');
        }
      } else {
        const box = {
          left: Math.min(startX, e.clientX),
          top: Math.min(startY, e.clientY),
          right: Math.max(startX, e.clientX),
          bottom: Math.max(startY, e.clientY),
        };
        if (!e.shiftKey) state.selectedNodeIds.clear();
        els.nodesLayer.querySelectorAll('.node-card').forEach((cardEl) => {
          const r = cardEl.getBoundingClientRect();
          const hits = !(r.right < box.left || r.left > box.right || r.bottom < box.top || r.top > box.bottom);
          if (hits) {
            state.selectedNodeIds.add(cardEl.dataset.id);
            state.selectedNodeId = cardEl.dataset.id;
          }
        });
      }
      renderNodes(getActiveBoard());
    }

    mode = null;
    try { els.viewport.releasePointerCapture(e.pointerId); } catch {}
  }

  els.viewport.addEventListener('pointerup', endPointer);
  els.viewport.addEventListener('pointercancel', endPointer);

  els.viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    hideContextMenu();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    const newScale = Math.min(2.2, Math.max(0.35, state.view.scale * factor));
    const rect = els.viewport.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    state.view.x = mx - ((mx - state.view.x) * newScale) / state.view.scale;
    state.view.y = my - ((my - state.view.y) * newScale) / state.view.scale;
    state.view.scale = newScale;
    renderTransform();
  }, { passive: false });
}

// --- Context Menu ---
function hideContextMenu() {
  els.contextMenu?.classList.add('hidden');
}

function showContextMenu(clientX, clientY, items) {
  const menu = els.contextMenu;
  if (!menu) return;
  menu.innerHTML = '';

  for (const item of items) {
    if (item.type === 'sep') {
      const sep = document.createElement('div');
      sep.className = 'context-sep';
      menu.appendChild(sep);
      continue;
    }
    const btn = document.createElement('button');
    btn.className = 'context-item' + (item.danger ? ' danger' : '') + (item.disabled ? ' is-disabled' : '');
    if (item.disabled) btn.setAttribute('aria-disabled', 'true');
    btn.innerHTML = `<span>${escapeHtml(item.label)}</span>${item.kbd ? `<span class="context-kbd">${escapeHtml(item.kbd)}</span>` : ''}`;
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (item.disabled) return;
      hideContextMenu();
      item.onClick?.();
    });
    menu.appendChild(btn);
  }

  menu.classList.remove('hidden');
  const rect = menu.getBoundingClientRect();
  const x = Math.min(clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(clientY, window.innerHeight - rect.height - 8);
  menu.style.left = `${Math.max(8, x)}px`;
  menu.style.top = `${Math.max(8, y)}px`;
}

// --- Node & Board CRUD ---
function addStickyNoteAt(clientX, clientY, initialNote = '', color = 'amber') {
  pushUndo();
  const board = getActiveBoard();
  const rect = els.viewport.getBoundingClientRect();
  const x = Math.round((clientX - rect.left - state.view.x) / state.view.scale - 112);
  const y = Math.round((clientY - rect.top - state.view.y) / state.view.scale - 76);
  const node = {
    id: uid(),
    parentId: null,
    kind: 'sticky',
    title: initialNote ? initialNote.trim().slice(0, 42) : 'Sticky',
    note: initialNote,
    done: false,
    color,
    x,
    y,
  };
  board.nodes.push(node);
  board.updatedAt = Date.now();
  state.selectedNodeId = node.id;
  state.selectedNodeIds = new Set([node.id]);
  state.newlyCreatedNodeIds.add(node.id);
  saveLocal();
  renderAll();
  setTimeout(() => {
    const ta = els.nodesLayer?.querySelector(`[data-id="${node.id}"] .sticky-textarea`);
    ta?.focus();
  }, 30);
  return node;
}

function addRootNode() {
  const rect = els.viewport.getBoundingClientRect();
  addRootNodeAt(rect.left + rect.width / 2, rect.top + rect.height / 2);
}

function addRootNodeAt(clientX, clientY) {
  pushUndo();
  const board = getActiveBoard();
  const rect = els.viewport.getBoundingClientRect();
  const x = Math.round((clientX - rect.left - state.view.x) / state.view.scale - 110);
  const y = Math.round((clientY - rect.top - state.view.y) / state.view.scale - 45);
  const node = { id: uid(), parentId: null, title: 'New card', note: '', done: false, color: 'default', x, y };
  board.nodes.push(node);
  board.updatedAt = Date.now();
  state.selectedNodeId = node.id;
  state.selectedNodeIds = new Set([node.id]);
  saveLocal();
  renderAll();
  openCardDrawer(node.id);
}

function addChildNode(parentId, title = 'Следующий шаг', skipDrawer = false) {
  if (!skipDrawer) pushUndo();
  const board = getActiveBoard();
  const parent = board.nodes.find((n) => n.id === parentId);
  if (!parent) return null;
  const siblings = board.nodes.filter((n) => n.parentId === parentId);
  const grandParent = parent.parentId ? board.nodes.find((n) => n.id === parent.parentId) : null;
  let dirX = 330;
  if (siblings.length) {
    const avgSibX = siblings.reduce((s, n) => s + (n.x || 0), 0) / siblings.length;
    dirX = avgSibX < (parent.x || 0) ? -330 : 330;
  } else if (grandParent && (parent.x || 0) < (grandParent.x || 0)) {
    dirX = -330;
  }
  const targetX = (parent.x || 0) + dirX;
  const existingH = (n) => {
    const el = els.nodesLayer?.querySelector(`[data-id="${n.id}"]`);
    if (el?.offsetHeight) return el.offsetHeight;
    return Math.max(96, (n.cover ? 74 : 0) + 84 + (n.note?.trim() ? Math.min(120, Math.ceil(n.note.trim().length / 26) * 20) : 0));
  };
  const lastSib = siblings[siblings.length - 1];
  const prevSibH = lastSib ? existingH(lastSib) : 0;
  let nextY = lastSib ? (lastSib.y + prevSibH + 26) : parent.y;

  const overlapsExisting = (tx, ty) => board.nodes.some((n) => {
    const nw = n.w || 290;
    const nh = existingH(n);
    return !(tx + 290 + 20 < n.x || tx > n.x + nw + 20 || ty + 140 < n.y || ty > n.y + nh + 22);
  });
  for (let i = 0; i < 25 && overlapsExisting(targetX, nextY); i++) {
    nextY += 130;
  }

  const node = {
    id: uid(),
    parentId,
    title,
    note: '',
    done: false,
    color: 'default',
    x: targetX,
    y: nextY,
  };
  board.nodes.push(node);
  board.updatedAt = Date.now();
  state.selectedNodeId = node.id;
  state.newlyCreatedNodeIds.add(node.id);
  saveLocal();
  if (!skipDrawer) {
    openCardDrawer(node.id);
    renderEdges(board);
    state.newlyCreatedNodeIds.clear();
  }
  return node;
}

function deleteNodeSubtree(nodeId) {
  pushUndo();
  const board = getActiveBoard();
  const toDelete = new Set([nodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of board.nodes) {
      if (n.parentId && toDelete.has(n.parentId) && !toDelete.has(n.id)) {
        toDelete.add(n.id);
        changed = true;
      }
    }
  }
  const removedNodes = board.nodes.filter((n) => toDelete.has(n.id));
  if (removedNodes.length) {
    addToTrash({ kind: 'nodes', nodes: removedNodes });
  }
  board.nodes = board.nodes.filter((n) => !toDelete.has(n.id));
  if (Array.isArray(board.links)) {
    board.links = board.links.filter((l) => !toDelete.has(l.from) && !toDelete.has(l.to));
  }
  board.updatedAt = Date.now();
  for (const id of toDelete) state.selectedNodeIds.delete(id);
  if (toDelete.has(state.selectedNodeId)) {
    state.selectedNodeId = null;
    els.cardDrawer.classList.add('hidden');
  }
  saveLocal();
  renderAll();
  showToast('Перемещено в корзину (24 ч)');
}

function selectAllNodes() {
  const board = getActiveBoard();
  if (!board) return;
  const visible = board.nodes.filter((n) => !(state.hideDone && n.done));
  state.selectedNodeIds = new Set(visible.map((n) => n.id));
  state.selectedNodeId = visible[visible.length - 1]?.id || null;
  renderNodes(board);
  showToast(`Выбрано карточек: ${state.selectedNodeIds.size}`);
}

function deleteSelectedNodes() {
  if (!state.selectedNodeIds.size) return;
  pushUndo();
  const board = getActiveBoard();
  const toDelete = new Set(state.selectedNodeIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of board.nodes) {
      if (n.parentId && toDelete.has(n.parentId) && !toDelete.has(n.id)) {
        toDelete.add(n.id);
        changed = true;
      }
    }
  }
  const removedNodes = board.nodes.filter((n) => toDelete.has(n.id));
  if (removedNodes.length) {
    addToTrash({ kind: 'nodes', nodes: removedNodes });
  }
  const count = toDelete.size;
  board.nodes = board.nodes.filter((n) => !toDelete.has(n.id));
  if (Array.isArray(board.links)) {
    board.links = board.links.filter((l) => !toDelete.has(l.from) && !toDelete.has(l.to));
  }
  board.updatedAt = Date.now();
  state.selectedNodeIds.clear();
  state.selectedNodeId = null;
  els.cardDrawer.classList.add('hidden');
  saveLocal();
  renderAll();
  showToast(`Удалено карточек: ${count}`);
}

function copySelectedNodes() {
  if (!state.selectedNodeIds.size) return;
  const board = getActiveBoard();
  state.clipboard = board.nodes
    .filter((n) => state.selectedNodeIds.has(n.id))
    .map((n) => ({
      ...n,
      attachments: n.attachments ? n.attachments.map((a) => ({ ...a, id: uid() })) : undefined,
    }));
  showToast(`Скопировано: ${state.clipboard.length}`);
}

function pasteClipboardNodes() {
  if (!state.clipboard.length) {
    showToast('Буфер пуст — сначала скопируйте карточки');
    return;
  }
  pushUndo();
  const board = getActiveBoard();
  const idMap = new Map();
  for (const item of state.clipboard) {
    idMap.set(item.id, uid());
  }
  const newIds = new Set();
  for (const item of state.clipboard) {
    const newId = idMap.get(item.id);
    const newParent = item.parentId && idMap.has(item.parentId) ? idMap.get(item.parentId) : null;
    board.nodes.push({
      ...item,
      id: newId,
      parentId: newParent,
      x: item.x + 40,
      y: item.y + 40,
      attachments: item.attachments ? item.attachments.map((a) => ({ ...a, id: uid() })) : undefined,
    });
    newIds.add(newId);
  }
  state.selectedNodeIds = newIds;
  state.selectedNodeId = Array.from(newIds).pop() || null;
  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  showToast(`Вставлено: ${newIds.size}`);
}

function openCardDrawer(nodeId) {
  const board = getActiveBoard();
  const node = board.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  els.aiChatDrawer?.classList.add('hidden');
  state.selectedNodeId = nodeId;
  els.detailTitle.value = node.title;
  els.detailNote.value = node.note || '';
  els.detailColors.querySelectorAll('.color-swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.color === (node.color || 'default'));
  });
  renderDrawerAttachments(node);
  els.cardDrawer.classList.remove('hidden');
  renderNodes(board);
}

function renderBoardsList() {
  els.boardsList.innerHTML = '';
  const query = (document.getElementById('boards-search-input')?.value || '').trim().toLowerCase();
  for (const b of state.boards) {
    if (query && !(b.title || '').toLowerCase().includes(query)) continue;
    const doneCnt = (b.nodes || []).filter((n) => n.done).length;
    const totalCnt = (b.nodes || []).length;
    const isActive = state.activeMode === 'personal' && b.id === state.activeBoardId;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = isActive
      ? 'board-item group active w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-body-sm font-medium bg-primary/10 text-primary border border-primary/25 transition-colors'
      : 'board-item group w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-body-sm text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors';
    item.innerHTML = `<div class="min-w-0 flex-1"><div class="truncate font-medium ${isActive ? 'text-primary' : 'text-on-surface'}">${escapeHtml(b.title)}</div><div class="mt-0.5 flex items-center gap-1.5 text-[11px] ${isActive ? 'text-primary/80' : 'text-on-surface-variant'}"><span>${doneCnt}/${totalCnt} cards</span></div></div><span role="button" tabindex="0" class="board-del-btn w-6 h-6 rounded-md flex items-center justify-center text-on-surface-variant hover:bg-error/15 hover:text-error opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity flex-shrink-0" title="Delete board"><span class="material-symbols-outlined text-[15px]">delete</span></span>${isActive ? '<span class="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0"></span>' : ''}`;
    item.querySelector('.board-del-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!confirm(`Delete board "${b.title}"?`)) return;
      pushUndo();
      state.boards = state.boards.filter((x) => x.id !== b.id);
      if (!state.boards.length) {
        const fresh = { id: uid(), title: 'My Tasks', nodes: [], updatedAt: Date.now() };
        state.boards.push(fresh);
      }
      if (state.activeBoardId === b.id || !state.boards.some((x) => x.id === state.activeBoardId)) {
        state.activeBoardId = state.boards[0].id;
      }
      state.selectedNodeId = null;
      state.selectedNodeIds.clear();
      els.cardDrawer.classList.add('hidden');
      saveLocal();
      renderAll();
      showToast('Board deleted');
    });
    item.addEventListener('click', () => {
      switchToPersonalBoard(b.id);
      els.boardsDrawer.classList.add('hidden');
    });
    els.boardsList.appendChild(item);
  }
  updateRoomHeaderUI();
  renderSharedRoomsList();
}

function updateRoomHeaderUI() {
  if (!els.roomBadgeBar) return;
  if (state.activeMode === 'shared' && state.activeRoomId) {
    const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
    if (room) {
      els.roomBadgeBar.classList.remove('hidden');
      els.roomCodeText.textContent = room.roomCode;
      const isOwner = room.ownerId === state.user?.id;
      els.btnRotateRoomCode?.classList.toggle('hidden', !isOwner);
      if (els.btnLeaveRoom) {
        els.btnLeaveRoom.title = isOwner ? 'Удалить комнату' : 'Выйти из комнаты';
      }
      return;
    }
  }
  els.roomBadgeBar.classList.add('hidden');
}

function renderSharedRoomsList() {
  if (!els.sharedRoomsList) return;
  els.sharedRoomsList.innerHTML = '';
  if (els.sharedAuthHint) {
    els.sharedAuthHint.classList.toggle('hidden', Boolean(state.user));
  }
  if (!state.user) return;
  const query = (document.getElementById('boards-search-input')?.value || '').trim().toLowerCase();
  const filtered = state.sharedRooms.filter((r) => !query || (r.title || '').toLowerCase().includes(query) || (r.roomCode || '').toLowerCase().includes(query));
  if (!filtered.length) {
    els.sharedRoomsList.innerHTML = '<p class="text-[11px] text-on-surface-variant px-2.5 py-2">No shared rooms yet. Create one or join by code below.</p>';
    return;
  }
  for (const r of filtered) {
    const isActive = state.activeMode === 'shared' && r.id === state.activeRoomId;
    const isOwner = r.ownerId === state.user?.id;
    const count = (r.nodes || []).length;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = isActive
      ? 'room-item group w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-body-sm font-medium bg-primary/10 text-primary border border-primary/25 transition-colors'
      : 'room-item group w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-body-sm text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors';
    item.innerHTML = `
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full ${isActive ? 'bg-emerald-500 animate-pulse' : 'bg-primary'} flex-shrink-0"></span>
          <span class="truncate font-medium ${isActive ? 'text-primary' : 'text-on-surface'}">${escapeHtml(r.title)}</span>
        </div>
        <div class="mt-0.5 flex items-center gap-1.5 text-[11px] ${isActive ? 'text-primary/80' : 'text-on-surface-variant'}">
          <span class="font-mono">${escapeHtml(r.roomCode)}</span>
          <span>·</span>
          <span>${count} ${count === 1 ? 'card' : 'cards'}</span>
          ${isOwner ? '<span>·</span><span>Owner</span>' : ''}
        </div>
      </div>
      <span role="button" tabindex="0" class="room-del-btn w-6 h-6 rounded-md flex items-center justify-center text-on-surface-variant hover:bg-error/15 hover:text-error opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity flex-shrink-0" title="${isOwner ? 'Delete room' : 'Leave room'}">
        <span class="material-symbols-outlined text-[15px]">${isOwner ? 'delete' : 'logout'}</span>
      </span>
    `;
    item.querySelector('.room-del-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      leaveOrDeleteRoomById(r.id);
    });
    item.addEventListener('click', () => {
      switchToSharedRoom(r.id);
      els.boardsDrawer.classList.add('hidden');
    });
    els.sharedRoomsList.appendChild(item);
  }
}

async function decryptRoomRow(r) {
  const updatedAt = new Date(r.updated_at).getTime();
  if (r.nodes && !Array.isArray(r.nodes) && r.nodes._e2ee === 1) {
    const plainCode = state.roomKeys[r.id];
    if (!plainCode) {
      return {
        id: r.id,
        ownerId: r.owner_id,
        roomCode: '🔒 Нужен код',
        locked: true,
        title: '🔒 Нужен код комнаты',
        nodes: [],
        mediaKey: null,
        updatedAt,
      };
    }
    try {
      const key = await deriveRoomCryptoKey(plainCode);
      const dec = await decryptJson(r.nodes, key);
      return {
        id: r.id,
        ownerId: r.owner_id,
        roomCode: plainCode,
        locked: false,
        title: dec.title || 'Общая комната',
        nodes: Array.isArray(dec.nodes) ? dec.nodes : [],
        mediaKey: dec.mediaKey || generateRandomMediaKey(),
        updatedAt,
      };
    } catch (err) {
      console.warn('Room decrypt error:', err);
      return {
        id: r.id,
        ownerId: r.owner_id,
        roomCode: '🔒 Ошибка ключа',
        locked: true,
        title: '🔒 Неверный код комнаты',
        nodes: [],
        mediaKey: null,
        updatedAt,
      };
    }
  }
  return {
    id: r.id,
    ownerId: r.owner_id,
    roomCode: r.room_code,
    locked: false,
    title: r.title || 'Общая комната',
    nodes: Array.isArray(r.nodes) ? r.nodes : [],
    mediaKey: null,
    updatedAt,
  };
}

async function switchToPersonalBoard(boardId) {
  state.activeMode = 'personal';
  state.activeRoomId = null;
  state.selectedNodeId = null;
  state.selectedNodeIds.clear();
  state.undoStack = [];
  remoteCursors.clear();
  renderRemoteCursors();
  if (boardId) state.activeBoardId = boardId;
  if (state.roomRealtimeChannel && state.supabase) {
    await state.supabase.removeChannel(state.roomRealtimeChannel);
    state.roomRealtimeChannel = null;
  }
  els.cardDrawer.classList.add('hidden');
  saveLocal();
  renderAll();
}

async function switchToSharedRoom(roomId) {
  const room = state.sharedRooms.find((r) => r.id === roomId);
  if (!room) return;
  state.activeMode = 'shared';
  state.activeRoomId = room.id;
  state.selectedNodeId = null;
  state.selectedNodeIds.clear();
  state.undoStack = [];
  els.cardDrawer.classList.add('hidden');
  renderAll();
  await subscribeRoomRealtime(room.id);
}

async function loadSharedRooms() {
  if (!state.supabase || !state.user) return;
  try {
    const { data, error } = await state.supabase
      .from('mindflow_shared_rooms')
      .select('id, owner_id, room_code, title, nodes, updated_at')
      .order('updated_at', { ascending: false });
    if (error) throw error;
    state.sharedRooms = await Promise.all((data || []).map(decryptRoomRow));
    renderSharedRoomsList();

    const urlCode = new URLSearchParams(window.location.search).get('room');
    if (urlCode) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('room');
      window.history.replaceState({}, '', cleanUrl.toString());
      await joinSharedRoomByCode(urlCode);
    }
  } catch (err) {
    console.warn('Load shared rooms error:', err);
  }
}

async function createSharedRoom() {
  if (!state.supabase || !state.user) {
    showToast('Войдите через Google, чтобы создать общую комнату');
    els.authModal.classList.remove('hidden');
    renderGoogleSignInButton();
    return;
  }
  const plainCode = generatePlainRoomCode();
  const codeHash = await sha256Hex(plainCode);
  const mediaKey = generateRandomMediaKey();
  const roomTitle = `Комната ${state.sharedRooms.length + 1}`;
  const starter = [
    { id: uid(), parentId: null, title: 'Общая идея', note: 'Поделитесь кодом комнаты с командой', done: false, color: 'indigo', x: 120, y: 180 },
  ];
  const key = await deriveRoomCryptoKey(plainCode);
  const encPayload = await encryptJson({ title: roomTitle, nodes: starter, mediaKey }, key);

  const { data, error } = await state.supabase.rpc('create_shared_room', {
    p_title: '🔒 Зашифровано',
    p_nodes: encPayload,
    p_code_hash: codeHash,
  });
  if (error || !data) {
    showToast(error?.message || 'Не удалось создать комнату');
    return;
  }
  state.roomKeys[data.id] = plainCode;
  const payload = { boards: state.boards, activeBoardId: state.activeBoardId, roomKeys: state.roomKeys };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  scheduleCloudPush();

  const room = await decryptRoomRow(data);
  state.sharedRooms.unshift(room);
  els.boardsDrawer.classList.add('hidden');
  await switchToSharedRoom(room.id);
  try { await navigator.clipboard.writeText(plainCode); } catch {}
  showToast(`🔒 Комната создана! Код: ${plainCode}`);
}

async function joinSharedRoomByCode(rawCode) {
  const plainCode = normalizePlainRoomCode(rawCode);
  if (!plainCode) {
    showToast('Введите код комнаты');
    return;
  }
  if (!state.supabase || !state.user) {
    showToast('Войдите через Google, чтобы войти в общую комнату');
    els.authModal.classList.remove('hidden');
    renderGoogleSignInButton();
    return;
  }
  const codeHash = await sha256Hex(plainCode);
  let { data, error } = await state.supabase.rpc('join_shared_room', { p_code: codeHash });
  if (error || !data) {
    const legacyRes = await state.supabase.rpc('join_shared_room', { p_code: plainCode });
    data = legacyRes.data;
    error = legacyRes.error;
  }
  if (error || !data) {
    showToast(error?.message || 'Комната с таким кодом не найдена');
    return;
  }
  state.roomKeys[data.id] = plainCode;
  const payload = { boards: state.boards, activeBoardId: state.activeBoardId, roomKeys: state.roomKeys };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  scheduleCloudPush();

  const room = await decryptRoomRow(data);
  const idx = state.sharedRooms.findIndex((r) => r.id === room.id);
  if (idx >= 0) state.sharedRooms[idx] = room;
  else state.sharedRooms.unshift(room);

  if (els.joinRoomCode) els.joinRoomCode.value = '';
  els.boardsDrawer.classList.add('hidden');
  await switchToSharedRoom(room.id);
  showToast(`🔒 Вы вошли в «${room.title}»`);
}

async function rotateActiveRoomCode() {
  if (state.activeMode !== 'shared' || !state.activeRoomId || !state.supabase || !state.user) return;
  const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
  if (!room) return;
  const newPlainCode = generatePlainRoomCode();
  const newCodeHash = await sha256Hex(newPlainCode);
  const mediaKey = room.mediaKey || generateRandomMediaKey();
  room.mediaKey = mediaKey;
  const key = await deriveRoomCryptoKey(newPlainCode);
  const encPayload = await encryptJson({ title: room.title, nodes: room.nodes, mediaKey }, key);

  const { data, error } = await state.supabase.rpc('rotate_shared_room_code', {
    p_room_id: room.id,
    p_new_code_hash: newCodeHash,
    p_new_nodes: encPayload,
  });
  if (error || !data) {
    showToast(error?.message || 'Не удалось сменить код');
    return;
  }
  state.roomKeys[room.id] = newPlainCode;
  room.roomCode = newPlainCode;
  const payload = { boards: state.boards, activeBoardId: state.activeBoardId, roomKeys: state.roomKeys };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  scheduleCloudPush();

  updateRoomHeaderUI();
  renderSharedRoomsList();
  try { await navigator.clipboard.writeText(newPlainCode); } catch {}
  showToast(`🔒 Новый код: ${newPlainCode} (передайте участникам)`);
}

async function leaveOrDeleteRoomById(roomId) {
  if (!roomId || !state.supabase || !state.user) return;
  const room = state.sharedRooms.find((r) => r.id === roomId);
  if (!room) return;
  const isOwner = room.ownerId === state.user.id;
  if (isOwner) {
    if (!confirm(`Delete shared room "${room.title}" for all members?`)) return;
    const { error } = await state.supabase.from('mindflow_shared_rooms').delete().eq('id', room.id);
    if (error) {
      showToast(error.message);
      return;
    }
    showToast('Room deleted');
  } else {
    if (!confirm(`Leave shared room "${room.title}"?`)) return;
    const { error } = await state.supabase
      .from('mindflow_room_members')
      .delete()
      .eq('room_id', room.id)
      .eq('user_id', state.user.id);
    if (error) {
      showToast(error.message);
      return;
    }
    showToast('Left room');
  }
  const wasActive = state.activeMode === 'shared' && state.activeRoomId === room.id;
  state.sharedRooms = state.sharedRooms.filter((r) => r.id !== room.id);
  if (wasActive) {
    await switchToPersonalBoard(state.activeBoardId);
  } else {
    renderSharedRoomsList();
  }
}

async function leaveOrDeleteActiveRoom() {
  if (state.activeMode !== 'shared' || !state.activeRoomId) return;
  await leaveOrDeleteRoomById(state.activeRoomId);
}

// --- Live Cursors in Shared Rooms ---
const remoteCursors = new Map();
const CURSOR_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#06b6d4'];

function getCursorColorForId(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
}

function renderRemoteCursors() {
  if (!els.cursorsLayer) return;
  const now = Date.now();
  els.cursorsLayer.innerHTML = '';
  for (const [cid, cur] of remoteCursors.entries()) {
    if (now - cur.ts > 8000) {
      remoteCursors.delete(cid);
      continue;
    }
    const el = document.createElement('div');
    el.className = 'remote-cursor';
    el.style.transform = `translate(${cur.x}px, ${cur.y}px)`;
    el.innerHTML = `
      <svg class="remote-cursor-arrow" width="16" height="16" viewBox="0 0 24 24" fill="${escapeHtml(cur.color)}" stroke="#ffffff" stroke-width="1.5"><path d="M4 2l16 9-7 2-3 8z"/></svg>
      <div class="remote-cursor-label" style="background:${escapeHtml(cur.color)}">${escapeHtml(cur.name || 'Участник')}</div>
    `;
    els.cursorsLayer.appendChild(el);
  }
}

async function subscribeRoomRealtime(roomId) {
  if (!state.supabase || !state.user) return;
  remoteCursors.clear();
  renderRemoteCursors();
  if (state.roomRealtimeChannel) {
    await state.supabase.removeChannel(state.roomRealtimeChannel);
  }
  state.roomRealtimeChannel = state.supabase
    .channel(`room-${roomId}`)
    .on('broadcast', { event: 'cursor' }, ({ payload }) => {
      if (!payload || payload.clientId === CLIENT_ID) return;
      remoteCursors.set(payload.clientId, {
        x: payload.x,
        y: payload.y,
        name: payload.name,
        color: payload.color || getCursorColorForId(payload.clientId),
        ts: Date.now(),
      });
      renderRemoteCursors();
    })
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'mindflow_shared_rooms',
      filter: `id=eq.${roomId}`,
    }, async (payload) => {
      if (payload.eventType === 'DELETE') {
        state.sharedRooms = state.sharedRooms.filter((r) => r.id !== roomId);
        if (state.activeMode === 'shared' && state.activeRoomId === roomId) {
          showToast('Комната удалена владельцем');
          await switchToPersonalBoard(state.activeBoardId);
        }
        return;
      }
      const row = payload.new;
      if (!row) return;
      if (row.last_client_id === CLIENT_ID) return;
      if (state.isInteracting) return;

      const updated = await decryptRoomRow(row);
      const idx = state.sharedRooms.findIndex((r) => r.id === updated.id);
      if (idx >= 0) state.sharedRooms[idx] = updated;
      if (state.activeMode === 'shared' && state.activeRoomId === updated.id) {
        renderAll();
      } else {
        renderSharedRoomsList();
      }
    })
    .subscribe();
}

function scheduleRoomPush() {
  setSyncStatus('syncing', 'Saving...');
  clearTimeout(state.roomSyncTimer);
  state.roomSyncTimer = setTimeout(pushRoomToCloud, 500);
}

async function pushRoomToCloud() {
  if (!state.supabase || !state.user || state.activeMode !== 'shared' || !state.activeRoomId) return;
  const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
  if (!room || room.locked) return;
  try {
    const plainCode = state.roomKeys[room.id];
    let dbTitle = room.title;
    let dbNodes = room.nodes;
    if (plainCode) {
      if (!room.mediaKey) room.mediaKey = generateRandomMediaKey();
      const key = await deriveRoomCryptoKey(plainCode);
      dbTitle = '🔒 Зашифровано';
      dbNodes = await encryptJson({ title: room.title, nodes: room.nodes, mediaKey: room.mediaKey }, key);
    }
    const { error } = await state.supabase
      .from('mindflow_shared_rooms')
      .update({
        title: dbTitle,
        nodes: dbNodes,
        last_client_id: CLIENT_ID,
        updated_at: new Date().toISOString(),
      })
      .eq('id', room.id);
    if (error) throw error;
    setSyncStatus('synced', 'Synced');
  } catch (err) {
    console.error('Room push error:', err);
    setSyncStatus('error', 'Ошибка сети');
  }
}

// --- AI Integration (Gemini Key Pool / OpenRouter / Supabase Proxy / ChatGPT+Gemini Bridge) ---
function parseAiKeys(raw) {
  return String(raw || '')
    .split(/[\n,;]+/)
    .map((k) => k.replace(/[^\x21-\x7E]/g, '').trim())
    .filter(Boolean);
}

function updateAiModeBadge() {
  const textEl = document.getElementById('ai-mode-text');
  if (!textEl) return;
  const keys = parseAiKeys(state.settings.aiKey);
  if (keys.length) {
    const providerName = state.settings.aiProvider === 'gemini'
      ? 'Gemini'
      : state.settings.aiProvider === 'openai'
        ? 'ChatGPT'
        : 'OpenRouter';
    textEl.textContent = `Активен: Ваш ключ ${providerName}` + (keys.length > 1 ? ` (пул: ${keys.length} шт.)` : '');
  } else if (state.supabase) {
    textEl.textContent = 'Активен: Общий бесплатный Gemini (сервер)';
  } else {
    textEl.textContent = 'Ключ не задан — добавьте ключ или используйте вкладку подписки';
  }
}

async function callAIForBreakdown(promptText, customSysPrompt = null, opts = {}) {
  const { aiProvider, aiKey } = state.settings;
  const keys = parseAiKeys(aiKey);
  const youtubeUrl = opts?.youtubeUrl || null;

  const sysPrompt = customSysPrompt || 'Ты практичный эксперт-планировщик и наставник. Разбей задачу пользователя на 4–5 конкретных этапов и по 2–3 прикладных подшага. ЗАПРЕЩЕНО писать общие пустые фразы без конкретики. Для каждого пункта пиши короткий заголовок и после :: практичное объяснение/подсказку в 1–2 предложения (инструменты, шаги, критерий готовности). Формат каждой строки: Заголовок :: Объяснение. Ответь ТОЛЬКО списком с отступами (2 пробела на уровень) без вводных слов и нумерации.';

  if (keys.length) {
    let lastError = null;
    for (const key of keys) {
      try {
        if (aiProvider === 'gemini') {
          const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
          const parts = [];
          if (youtubeUrl) parts.push({ file_data: { file_uri: youtubeUrl } });
          parts.push({ text: `${sysPrompt}\n\nЗадача: ${promptText}` });
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key,
            },
            body: JSON.stringify({
              contents: [{ parts }],
            }),
          });
          if (res.status === 429 || res.status === 403) {
            lastError = new Error(`Лимит на ключе (${res.status}), пробую следующий...`);
            continue;
          }
          if (!res.ok) throw new Error(`Ошибка Gemini (${res.status}). Проверьте ключ.`);
          const data = await res.json();
          return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        } else {
          const openaiCompat = {
            openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini', label: 'ChatGPT' },
            deepseek: { url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat', label: 'DeepSeek' },
            groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', label: 'Groq' },
            openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'meta-llama/llama-3.3-70b-instruct:free', label: 'OpenRouter' },
          };
          const cfg = openaiCompat[aiProvider] || openaiCompat.openrouter;
          const res = await fetch(cfg.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
            },
            body: JSON.stringify({
              model: cfg.model,
              messages: [
                { role: 'system', content: sysPrompt },
                { role: 'user', content: promptText },
              ],
            }),
          });
          if (res.status === 429 || res.status === 402) {
            lastError = new Error(`Лимит на ключе ${cfg.label} (${res.status})`);
            continue;
          }
          if (!res.ok) throw new Error(`Ошибка ${cfg.label} (${res.status}). Проверьте ключ.`);
          const data = await res.json();
          return data.choices?.[0]?.message?.content || '';
        }
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('Все указанные ключи исчерпали лимит.');
  }

  // Fallback: shared Supabase Edge Function ("Общий бесплатный Gemini")
  if (state.supabase) {
    const body = { prompt: promptText, systemPrompt: sysPrompt };
    if (youtubeUrl) body.youtubeUrl = youtubeUrl;
    const { data, error } = await state.supabase.functions.invoke('gemini-proxy', { body });
    if (error) {
      throw new Error('Общий ИИ пока не настроен на сервере Supabase. Вставьте свой ключ в ⚙ Настройки или используйте вкладку «Через вашу подписку».');
    }
    if (data?.text) return data.text;
  }

  throw new Error('Добавьте бесплатный ключ Gemini в ⚙ Настройки или перейдите на вкладку «Через вашу подписку».');
}

const AUTO_BRANCH_COLORS = ['indigo', 'emerald', 'amber', 'violet', 'rose'];

function findFreeCanvasSpot(board, desiredX, desiredY, blockW = 620, blockH = 380) {
  const existing = board.nodes || [];
  const overlaps = (tx, ty) => existing.some((n) => {
    const nw = n.w || 290;
    const nh = 130;
    return !(tx + blockW < n.x - 40 || tx > n.x + nw + 40 || ty + blockH < n.y - 30 || ty > n.y + nh + 30);
  });
  if (!overlaps(desiredX, desiredY)) return { x: desiredX, y: desiredY };
  let maxBottom = desiredY;
  for (const n of existing) maxBottom = Math.max(maxBottom, (n.y || 0) + 180);
  return { x: desiredX, y: Math.round(maxBottom + 60) };
}

function layoutNewSubtreeOnly(board, rootId, createdIds) {
  renderNodes(board);
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (createdIds.has(n.id) && n.parentId) {
      if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
      childrenMap.get(n.parentId).push(n);
    }
  }
  const STEP_X = 350;
  const GAP_Y = 28;
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const getActualH = (id) => {
    const el = els.nodesLayer?.querySelector(`[data-id="${id}"]`);
    if (el?.offsetHeight) return el.offsetHeight;
    const n = nodeMap.get(id);
    if (!n) return 116;
    const titleLines = Math.max(1, Math.ceil((n.title || '').length / 22));
    const noteLen = (n.note || '').trim().length;
    const noteLines = noteLen ? Math.ceil(noteLen / 24) : 0;
    const coverH = n.cover ? 74 : 0;
    return 66 + coverH + titleLines * 22 + (noteLines ? noteLines * 20 + 12 : 0);
  };
  const existingOther = board.nodes.filter((n) => !createdIds.has(n.id) && n.id !== rootId);
  const root = board.nodes.find((n) => n.id === rootId);
  if (!root) return;

  function calcHeight(id) {
    const kids = childrenMap.get(id) || [];
    const selfSlot = getActualH(id) + GAP_Y;
    if (!kids.length) return selfSlot;
    return Math.max(selfSlot, kids.reduce((sum, k) => sum + calcHeight(k.id), 0));
  }

  function placeChildren(parentNode, centerY) {
    const kids = childrenMap.get(parentNode.id) || [];
    if (!kids.length) return;
    const totalH = kids.reduce((sum, k) => sum + calcHeight(k.id), 0);
    let cursorY = centerY - totalH / 2;
    for (const k of kids) {
      const kh = calcHeight(k.id);
      const selfH = getActualH(k.id);
      k.x = Math.round((parentNode.x || 0) + STEP_X);
      k.y = Math.round(cursorY + kh / 2 - selfH / 2);
      cursorY += kh;
      placeChildren(k, k.y + selfH / 2);
    }
  }

  const rootH = getActualH(root.id);
  placeChildren(root, (root.y || 0) + rootH / 2);

  // If any newly placed child overlaps an existing card, shift the whole new subtree cleanly downward
  const newNodes = board.nodes.filter((n) => createdIds.has(n.id));
  for (let attempt = 0; attempt < 16; attempt++) {
    const hitsExisting = newNodes.some((nn) => existingOther.some((en) => {
      const nw = nn.w || 290;
      const ew = en.w || 290;
      const nh = getActualH(nn.id);
      const eh = getActualH(en.id);
      return !(nn.x + nw + 24 < en.x || nn.x > en.x + ew + 24 || nn.y + nh + 20 < en.y || nn.y > en.y + eh + 20);
    }));
    if (!hitsExisting) break;
    for (const nn of newNodes) nn.y += 140;
  }
}

function insertIndentedListAsBranches(rawText, anchorNodeId = null, defaultColor = null, topicTitle = null) {
  const board = getActiveBoard();
  const lines = rawText.split(/\r?\n/).map((l) => l.replace(/\t/g, '  ')).filter((l) => l.trim().length > 0);
  if (!lines.length) return 0;

  let parentNode = anchorNodeId ? board.nodes.find((n) => n.id === anchorNodeId) : null;
  if (!parentNode) {
    const cleanTopic = (topicTitle || '').trim();
    const shortTopic = cleanTopic ? (cleanTopic.length > 56 ? `${cleanTopic.slice(0, 53)}...` : cleanTopic) : 'План от ИИ';
    if (board.nodes.length === 1 && board.nodes[0].title === 'Главная идея') {
      parentNode = board.nodes[0];
      parentNode.title = shortTopic;
      parentNode.note = '';
      parentNode.color = 'indigo';
    } else {
      const rect = els.viewport.getBoundingClientRect();
      const desiredX = Math.round((rect.width / 2 - state.view.x) / state.view.scale - 220);
      const desiredY = Math.round((rect.height / 2 - state.view.y) / state.view.scale - 40);
      const spot = findFreeCanvasSpot(board, desiredX, desiredY);
      parentNode = {
        id: uid(),
        parentId: null,
        title: shortTopic,
        note: '',
        done: false,
        color: 'indigo',
        x: spot.x,
        y: spot.y,
      };
      board.nodes.push(parentNode);
    }
  }

  const parsed = [];
  for (const line of lines) {
    const match = line.match(/^(\s*)(?:[-*•]|\d+[.)]|\[[ xX]?\])?\s*(.+)$/);
    if (!match) continue;
    const indent = match[1].length;
    const rawItem = match[2].trim();
    const parts = rawItem.split('::');
    const title = (parts[0] || '').trim();
    const note = parts.slice(1).join('::').trim();
    if (title) parsed.push({ indent, title, note });
  }
  if (!parsed.length) return 0;

  const minIndent = Math.min(...parsed.map((p) => p.indent));
  const stack = [{ indent: -1, id: parentNode.id, color: parentNode.color || 'indigo' }];
  const createdIds = new Set();
  let created = 0;
  let topColorIdx = 0;

  for (const item of parsed) {
    while (stack.length > 1 && stack[stack.length - 1].indent >= item.indent) {
      stack.pop();
    }
    const curParent = stack[stack.length - 1];
    let branchColor = defaultColor;
    if (!branchColor) {
      if (item.indent === minIndent) {
        branchColor = AUTO_BRANCH_COLORS[topColorIdx % AUTO_BRANCH_COLORS.length];
        topColorIdx++;
      } else {
        branchColor = curParent.color || 'default';
      }
    }
    const createdNode = addChildNode(curParent.id, item.title, true);
    if (createdNode) {
      if (item.note) createdNode.note = item.note;
      if (item.indent === minIndent) {
        createdNode.cover = detectCoverTheme(`${item.title} ${item.note || ''}`);
      }
      createdNode.color = branchColor;
      createdIds.add(createdNode.id);
      stack.push({ indent: item.indent, id: createdNode.id, color: branchColor });
      created++;
    }
  }
  layoutNewSubtreeOnly(board, parentNode.id, createdIds);
  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  return created;
}

// --- Side AI Chat Drawer (with clickable next-step options & + To Map) ---
let aiChatPending = false;

function updateAiChatContext() {
  if (!els.aiChatContext) return;
  const board = getActiveBoard();
  if (!board) return;
  const node = state.selectedNodeId ? board.nodes.find((n) => n.id === state.selectedNodeId) : null;
  if (!node && state.aiChatScope === 'node') state.aiChatScope = 'board';

  const isRu = getLang() === 'ru';
  const boardLabel = isRu ? 'Вся доска' : 'Whole board';
  const isBoard = state.aiChatScope !== 'node' || !node;

  const pillCls = (active) => active
    ? 'px-2 py-0.5 rounded-md bg-primary/15 text-primary border border-primary/35 font-semibold text-[11px] transition-colors cursor-pointer'
    : 'px-2 py-0.5 rounded-md bg-transparent text-on-surface-variant hover:text-on-surface border border-transparent text-[11px] transition-colors cursor-pointer';

  let html = `<div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">`;
  html += `<button type="button" data-chat-scope="board" class="${pillCls(isBoard)}">${boardLabel} (${board.nodes.length})</button>`;
  if (node) {
    const yt = getNodeYouTubeUrl(node);
    const shortTitle = escapeHtml((node.title || 'Card').slice(0, 28));
    const branchLabel = isRu ? 'Ветка' : 'Branch';
    html += `<button type="button" data-chat-scope="node" class="${pillCls(!isBoard)} truncate max-w-[210px]">${branchLabel}: «${shortTitle}»${yt ? ' · YT' : ''}</button>`;
  }
  html += `</div>`;
  els.aiChatContext.innerHTML = html;
  els.aiChatContext.querySelectorAll('[data-chat-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.aiChatScope = btn.dataset.chatScope || 'board';
      updateAiChatContext();
      els.aiChatInput?.focus();
    });
  });
}

function openAiChatDrawer() {
  if (!els.aiChatDrawer) return;
  els.cardDrawer?.classList.add('hidden');
  els.aiChatDrawer.classList.remove('hidden');
  updateAiChatContext();
  renderAiChatMessages();
  setTimeout(() => els.aiChatInput?.focus(), 60);
}

function parseChatOptions(raw) {
  const text = String(raw || '');
  const markerRe = /\n?\s*---(OPTIONS|ACTIONS|QUESTIONS)---\s*\n?/gi;
  const matches = [];
  let m;
  while ((m = markerRe.exec(text)) !== null) {
    matches.push({ key: m[1].toUpperCase(), start: m.index, end: m.index + m[0].length });
  }

  const body = (matches.length ? text.slice(0, matches[0].start) : text).trim();
  let options = [];
  let actions = [];
  let questions = [];

  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : text.length;
    const chunk = text.slice(cur.end, nextStart).trim();
    if (cur.key === 'OPTIONS') {
      options = chunk
        .split(/\r?\n/)
        .map((l) => l.replace(/^(?:[-*•]|\d+[.)])\s*/, '').trim())
        .filter((l) => l.length > 0 && l.length <= 80)
        .slice(0, 4);
    } else if (cur.key === 'ACTIONS') {
      const rawJson = chunk.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
      const arrMatch = rawJson.match(/\[[\s\S]*\]/);
      if (arrMatch) {
        try {
          const parsed = JSON.parse(arrMatch[0]);
          if (Array.isArray(parsed)) actions = parsed.slice(0, 8);
        } catch {}
      }
    } else if (cur.key === 'QUESTIONS') {
      const rawJson = chunk.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
      const arrMatch = rawJson.match(/\[[\s\S]*\]/);
      if (arrMatch) {
        try {
          const parsed = JSON.parse(arrMatch[0]);
          if (Array.isArray(parsed)) {
            questions = parsed
              .filter((q) => q && (q.question || q.q) && Array.isArray(q.options) && q.options.length)
              .slice(0, 5)
              .map((q) => ({
                question: String(q.question || q.q).trim(),
                options: q.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 5),
              }));
          }
        } catch {}
      }
    }
  }

  return { text: body, options, actions, questions };
}

function applyAiProposedActions(actions) {
  const board = getActiveBoard();
  if (!board || !Array.isArray(actions) || !actions.length) return 0;
  pushUndo();
  let applied = 0;
  const findByTitle = (title) => {
    const q = String(title || '').trim().toLowerCase();
    if (!q) return null;
    return board.nodes.find((n) => (n.title || '').trim().toLowerCase() === q)
      || board.nodes.find((n) => (n.title || '').trim().toLowerCase().includes(q));
  };

  const getNodeDepth = (nid) => {
    let d = 0;
    let cur = board.nodes.find((x) => x.id === nid);
    const seen = new Set();
    while (cur?.parentId && !seen.has(cur.id)) {
      seen.add(cur.id);
      d++;
      cur = board.nodes.find((x) => x.id === cur.parentId);
    }
    return d;
  };

  for (const act of actions) {
    const type = String(act?.type || '').toLowerCase();
    if (type === 'add' && act.title) {
      let parent = act.parentTitle ? findByTitle(act.parentTitle) : null;
      if (parent && getNodeDepth(parent.id) >= 3 && parent.parentId) {
        parent = board.nodes.find((x) => x.id === parent.parentId) || parent;
      }
      if (parent) {
        const created = addChildNode(parent.id, act.title.trim(), true);
        if (created) {
          if (act.note) created.note = String(act.note);
          if (act.cover && !parent.parentId) {
            created.cover = NODE_COVER_THEMES[act.cover] ? act.cover : detectCoverTheme(`${act.title} ${act.note || ''}`);
          }
          applied++;
        }
      } else {
        const rect = els.viewport.getBoundingClientRect();
        const spot = findFreeCanvasSpot(
          board,
          Math.round((rect.width / 2 - state.view.x) / state.view.scale - 140),
          Math.round((rect.height / 2 - state.view.y) / state.view.scale - 40),
        );
        const isStickyAct = act.kind === 'sticky';
        const newRoot = {
          id: uid(),
          parentId: null,
          kind: isStickyAct ? 'sticky' : undefined,
          title: act.title.trim(),
          note: act.note ? String(act.note) : '',
          done: false,
          color: isStickyAct ? (act.color || 'amber') : 'indigo',
          cover: (!isStickyAct && act.cover) ? (NODE_COVER_THEMES[act.cover] ? act.cover : detectCoverTheme(`${act.title} ${act.note || ''}`)) : undefined,
          x: spot.x,
          y: spot.y,
        };
        board.nodes.push(newRoot);
        state.newlyCreatedNodeIds.add(newRoot.id);
        applied++;
      }
    } else if (type === 'update') {
      const target = findByTitle(act.targetTitle || act.title);
      if (target) {
        if (act.title && act.targetTitle) target.title = String(act.title).trim();
        if (act.note !== undefined) target.note = String(act.note);
        if (typeof act.done === 'boolean') target.done = act.done;
        applied++;
      }
    } else if (type === 'move') {
      const target = findByTitle(act.targetTitle);
      const newParent = act.parentTitle ? findByTitle(act.parentTitle) : null;
      if (target && newParent && target.id !== newParent.id) {
        target.parentId = newParent.id;
        applied++;
      }
    } else if (type === 'link') {
      const fromNode = findByTitle(act.fromTitle || act.title);
      const toNode = findByTitle(act.toTitle || act.targetTitle || act.parentTitle);
      if (fromNode && toNode && fromNode.id !== toNode.id) {
        if (!Array.isArray(board.links)) board.links = [];
        const exists = board.links.some((l) => (l.from === fromNode.id && l.to === toNode.id) || (l.from === toNode.id && l.to === fromNode.id));
        if (!exists) {
          board.links.push({ id: uid(), from: fromNode.id, to: toNode.id });
          applied++;
        }
      }
    } else if (type === 'delete') {
      const target = findByTitle(act.targetTitle || act.title);
      if (target) {
        board.nodes = board.nodes.filter((n) => n.id !== target.id && n.parentId !== target.id);
        applied++;
      }
    }
  }
  if (applied) {
    board.updatedAt = Date.now();
    saveLocal();
    renderAll();
  }
  return applied;
}

function addChatReplyToMap(replyText) {
  const board = getActiveBoard();
  if (!board || !replyText) return;
  const lines = String(replyText)
    .split(/\r?\n/)
    .map((l) => l.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#{1,3}\s+/, '').trimEnd())
    .filter((l) => l.trim().length > 0 && !l.trim().startsWith('```'));
  if (!lines.length) {
    showToast('Нет строк для добавления на карту');
    return;
  }
  pushUndo();
  const count = insertIndentedListAsBranches(lines.join('\n'), state.selectedNodeId, null, 'Идеи из AI-чата');
  showToast(count ? `Добавлено на карту: ${count}` : 'Не удалось добавить на карту');
}

function renderAiChatMessages() {
  if (!els.aiChatMessages) return;
  const board = getActiveBoard();
  if (!board) return;
  if (!Array.isArray(board.aiChat)) board.aiChat = [];
  const msgs = board.aiChat;

  els.aiChatMessages.innerHTML = '';
  if (!msgs.length && !aiChatPending) {
    const isRuEmpty = getLang() === 'ru';
    const starters = isRuEmpty
      ? [
          { label: 'Найти пробелы в плане', prompt: 'Посмотри на всю мою доску и найди слабые места или недостающие шаги.' },
          { label: 'План на неделю', prompt: 'Составь конкретный план действий на эту неделю по текущим карточкам.' },
          { label: 'Связать похожие идеи', prompt: 'Какие карточки на доске логично связать между собой или упорядочить? Предложи связи через ---ACTIONS---.' },
        ]
      : [
          { label: 'Find gaps in plan', prompt: 'Review my whole board and point out weak spots or missing steps.' },
          { label: '1-week action plan', prompt: 'Create a practical 1-week action plan based on my current cards.' },
          { label: 'Connect related ideas', prompt: 'Which cards on this board should be cross-linked or organized? Propose links via ---ACTIONS---.' },
        ];
    els.aiChatMessages.innerHTML = `<div class="ai-chat-welcome">${t('aiChatWelcome')}</div><div class="ai-chat-starters">${starters.map((s) => `<button type="button" class="ai-starter-btn" data-starter-prompt="${escapeHtml(s.prompt)}">${escapeHtml(s.label)}</button>`).join('')}</div>`;
    els.aiChatMessages.querySelectorAll('.ai-starter-btn').forEach((btn) => {
      btn.addEventListener('click', () => sendAiChatMessage(btn.dataset.starterPrompt || btn.textContent));
    });
    return;
  }

  msgs.forEach((msg, idx) => {
    const wrap = document.createElement('div');
    wrap.className = `ai-msg ${msg.role === 'user' ? 'user' : 'assistant'}`;

    if (msg.silentLabel) {
      wrap.className = 'ai-msg system-note';
      const note = document.createElement('div');
      note.className = 'text-[11px] text-on-surface-variant opacity-80 px-1 py-0.5';
      note.textContent = msg.silentLabel;
      wrap.appendChild(note);
      els.aiChatMessages.appendChild(wrap);
      return;
    }

    const bubble = document.createElement('div');
    bubble.className = 'ai-msg-bubble md-preview';
    if (msg.streaming) {
      bubble.dataset.streamingId = msg.id;
      bubble.innerHTML = renderSafeMarkdown(msg.shownText || '');
    } else {
      bubble.innerHTML = msg.role === 'user' ? escapeHtml(msg.text) : renderSafeMarkdown(msg.text);
    }
    wrap.appendChild(bubble);

    if (msg.role === 'assistant' && !msg.streaming) {
      const isRu = getLang() === 'ru';
      const isLatest = idx === msgs.length - 1 && !aiChatPending;
      const hasActions = Array.isArray(msg.actions) && msg.actions.length > 0 && (isLatest || msg.actionsApplied);
      if (hasActions) {
        const card = document.createElement('div');
        card.className = 'ai-actions-card';
        const header = document.createElement('div');
        header.className = 'ai-actions-card-title';
        header.textContent = isRu ? 'Предложенные изменения' : 'Proposed board changes';
        card.appendChild(header);

        const checks = [];
        msg.actions.forEach((act) => {
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'ai-action-check-row is-checked text-left';
          const stateObj = { checked: true, act };
          checks.push(stateObj);

          const box = document.createElement('span');
          box.className = 'ai-action-box';
          box.innerHTML = '<span class="material-symbols-outlined">check</span>';

          const txt = document.createElement('span');
          const type = String(act.type || 'add').toLowerCase();
          if (type === 'add') {
            txt.textContent = isRu
              ? `Добавить «${act.title}»${act.parentTitle ? ` → ${act.parentTitle}` : ''}`
              : `Add "${act.title}"${act.parentTitle ? ` → ${act.parentTitle}` : ''}`;
          } else if (type === 'move') {
            txt.textContent = isRu
              ? `Перенести «${act.targetTitle}» → ${act.parentTitle}`
              : `Move "${act.targetTitle}" → ${act.parentTitle}`;
          } else if (type === 'link') {
            txt.textContent = isRu
              ? `Связать «${act.fromTitle || act.title}» ↔ «${act.toTitle || act.targetTitle}»`
              : `Link "${act.fromTitle || act.title}" ↔ "${act.toTitle || act.targetTitle}"`;
          } else if (type === 'delete') {
            txt.textContent = isRu ? `Удалить «${act.targetTitle || act.title}»` : `Delete "${act.targetTitle || act.title}"`;
          } else {
            txt.textContent = isRu ? `Обновить «${act.targetTitle || act.title}»` : `Update "${act.targetTitle || act.title}"`;
          }
          row.appendChild(box);
          row.appendChild(txt);
          row.addEventListener('click', () => {
            if (msg.actionsApplied) return;
            stateObj.checked = !stateObj.checked;
            row.classList.toggle('is-checked', stateObj.checked);
          });
          card.appendChild(row);
        });

        const applyBtn = document.createElement('button');
        applyBtn.type = 'button';
        applyBtn.className = 'ai-apply-actions-btn';
        applyBtn.disabled = Boolean(msg.actionsApplied);
        applyBtn.textContent = msg.actionsApplied
          ? (isRu ? 'Применено ✓' : 'Applied ✓')
          : (isRu ? 'Применить выбранные' : 'Apply selected');
        applyBtn.addEventListener('click', () => {
          const picked = checks.filter((c) => c.checked).map((c) => c.act);
          if (!picked.length) return;
          const cnt = applyAiProposedActions(picked);
          msg.actionsApplied = true;
          saveLocal();
          renderAiChatMessages();
          showToast(isRu ? `Применено изменений: ${cnt}` : `Applied ${cnt} changes`);
          if (cnt > 0) {
            const describeAct = (a) => {
              const tp = String(a?.type || 'add').toLowerCase();
              const nm = a?.targetTitle || a?.title || '';
              if (tp === 'delete') return isRu ? `Удалена «${nm}»` : `Deleted "${nm}"`;
              if (tp === 'move') return isRu ? `Перенесена «${nm}»` : `Moved "${nm}"`;
              if (tp === 'link') return isRu ? `Связаны «${a?.fromTitle || nm}» ↔ «${a?.toTitle || a?.targetTitle || ''}»` : `Linked "${a?.fromTitle || nm}" ↔ "${a?.toTitle || a?.targetTitle || ''}"`;
              if (tp === 'update') return isRu ? `Обновлена «${nm}»` : `Updated "${nm}"`;
              return isRu ? `Добавлена «${nm}»` : `Added "${nm}"`;
            };
            const summary = picked.map(describeAct).filter(Boolean).slice(0, 4).join(', ');
            const followUp = isRu
              ? `[Системное событие: пользователь применил изменения на доске: ${summary}. НЕ предлагай сразу добавлять ещё карточки (без ---ACTIONS---), если тебя об этом прямо не просили. Помоги выполнить уже добавленный шаг по сути (дай готовый текст/совет/цифры) или задай 1 уточняющий вопрос через ---QUESTIONS---.]`
              : `[System event: user applied board changes: ${summary}. Do NOT immediately propose adding more cards (skip ---ACTIONS---) unless asked. Instead, help execute the current step with concrete advice/drafts or ask 1 clarifying question via ---QUESTIONS---.]`;
            const silentLabel = isRu ? `Применено: ${summary} ✓` : `Applied: ${summary} ✓`;
            sendAiChatMessage(followUp, { silentLabel });
          }
        });
        card.appendChild(applyBtn);
        wrap.appendChild(card);
      }

      const hasQuestions = Array.isArray(msg.questions) && msg.questions.length > 0;
      const hasOptions = Array.isArray(msg.options) && msg.options.length > 0;
      if (!hasActions && !hasQuestions && !(isLatest && hasOptions) && state.selectedNodeId) {
        const actions = document.createElement('div');
        actions.className = 'ai-msg-actions';

        const toNoteBtn = document.createElement('button');
        toNoteBtn.className = 'ai-msg-action-btn';
        toNoteBtn.type = 'button';
        toNoteBtn.textContent = t('toNote');
        toNoteBtn.addEventListener('click', () => {
          const curBoard = getActiveBoard();
          const target = curBoard?.nodes.find((n) => n.id === state.selectedNodeId);
          if (!target) return;
          pushUndo();
          target.note = target.note && target.note.trim() ? `${target.note.trim()}\n\n${msg.text}` : msg.text;
          curBoard.updatedAt = Date.now();
          saveLocal();
          renderAll();
          showToast(getLang() === 'ru' ? 'Добавлено в заметку карточки' : 'Saved to card note');
        });
        actions.appendChild(toNoteBtn);
        wrap.appendChild(actions);
      }

      if (isLatest && hasQuestions && !hasActions && !msg.questionsSubmitted && !msg.questionsDismissed) {
        if (typeof msg._wizardStep !== 'number' || msg._wizardStep < 0 || msg._wizardStep >= msg.questions.length) {
          msg._wizardStep = 0;
        }
        if (!msg._wizardAnswers || typeof msg._wizardAnswers !== 'object') {
          msg._wizardAnswers = {};
        }

        const total = msg.questions.length;
        const step = msg._wizardStep;
        const curQ = msg.questions[step];

        const wiz = document.createElement('div');
        wiz.className = 'ai-wizard-card';

        const head = document.createElement('div');
        head.className = 'ai-wizard-head';
        const stepLabel = document.createElement('span');
        stepLabel.className = 'ai-wizard-step-label';
        stepLabel.textContent = isRu ? `Вопрос ${step + 1} из ${total}` : `Question ${step + 1} of ${total}`;
        head.appendChild(stepLabel);

        const dots = document.createElement('div');
        dots.className = 'ai-wizard-dots';
        for (let d = 0; d < total; d++) {
          const dot = document.createElement('span');
          dot.className = `ai-wizard-dot${d === step ? ' is-active' : d < step ? ' is-done' : ''}`;
          dots.appendChild(dot);
        }
        head.appendChild(dots);
        wiz.appendChild(head);

        const qTitle = document.createElement('div');
        qTitle.className = 'ai-wizard-q';
        qTitle.textContent = curQ.question;
        wiz.appendChild(qTitle);

        const optsBox = document.createElement('div');
        optsBox.className = 'ai-wizard-opts';
        const currentAns = msg._wizardAnswers[step] || '';

        curQ.options.forEach((optRaw, optIdx) => {
          const isRec = /\((?:recommended|рекомендуется)\)/i.test(optRaw);
          const optClean = optRaw.replace(/\s*\((?:recommended|рекомендуется)\)/gi, '').trim();
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `ai-wizard-opt${currentAns === optClean ? ' is-selected' : ''}`;
          btn.innerHTML = `
            <span class="flex items-center gap-2 min-w-0">
              <span class="ai-wizard-num">${optIdx + 1}</span>
              <span class="break-words">${escapeHtml(optClean)}</span>
            </span>
            ${isRec ? `<span class="ai-wizard-rec">${isRu ? 'Рекомендуется' : 'Recommended'}</span>` : ''}
          `;
          btn.addEventListener('click', () => {
            msg._wizardAnswers[step] = optClean;
            renderAiChatMessages();
          });
          optsBox.appendChild(btn);
        });

        const isPresetMatch = curQ.options.some(
          (o) => o.replace(/\s*\((?:recommended|рекомендуется)\)/gi, '').trim() === currentAns
        );
        const otherInput = document.createElement('input');
        otherInput.type = 'text';
        otherInput.className = 'ai-wizard-other';
        otherInput.placeholder = isRu ? 'Свой вариант...' : 'Other (type your answer)...';
        otherInput.value = !isPresetMatch ? currentAns : '';
        otherInput.addEventListener('input', () => {
          const v = otherInput.value.trim();
          if (v) {
            msg._wizardAnswers[step] = v;
            optsBox.querySelectorAll('.ai-wizard-opt').forEach((el) => el.classList.remove('is-selected'));
          } else if (!isPresetMatch) {
            delete msg._wizardAnswers[step];
          }
        });
        otherInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            nextBtn.click();
          }
        });
        optsBox.appendChild(otherInput);
        wiz.appendChild(optsBox);

        const foot = document.createElement('div');
        foot.className = 'ai-wizard-foot';

        const leftGroup = document.createElement('div');
        leftGroup.className = 'flex items-center gap-1';
        if (step > 0) {
          const backBtn = document.createElement('button');
          backBtn.type = 'button';
          backBtn.className = 'ai-wizard-btn-ghost';
          backBtn.textContent = isRu ? '← Назад' : '← Back';
          backBtn.addEventListener('click', () => {
            msg._wizardStep = Math.max(0, step - 1);
            renderAiChatMessages();
          });
          leftGroup.appendChild(backBtn);
        }
        foot.appendChild(leftGroup);

        const rightGroup = document.createElement('div');
        rightGroup.className = 'flex items-center gap-1.5';

        const submitWizard = () => {
          msg.questionsSubmitted = true;
          const lines = msg.questions
            .map((qItem, qIdx) => {
              const ans = (msg._wizardAnswers[qIdx] || '').trim();
              return ans ? `${qItem.question}: ${ans}` : null;
            })
            .filter(Boolean);
          const payload = lines.length
            ? lines.join('\n')
            : (isRu ? 'Предложи оптимальный вариант сам.' : 'Go ahead with the best approach.');
          sendAiChatMessage(payload);
        };

        const skipBtn = document.createElement('button');
        skipBtn.type = 'button';
        skipBtn.className = 'ai-wizard-btn-ghost';
        skipBtn.textContent = isRu ? 'Пропустить' : 'Skip';
        skipBtn.addEventListener('click', () => {
          delete msg._wizardAnswers[step];
          if (step + 1 < total) {
            msg._wizardStep = step + 1;
            renderAiChatMessages();
            return;
          }
          const hasAnyAnswer = Object.values(msg._wizardAnswers || {}).some((v) => String(v || '').trim().length > 0);
          if (hasAnyAnswer) {
            submitWizard();
          } else {
            msg.questionsDismissed = true;
            saveLocal();
            renderAiChatMessages();
          }
        });
        rightGroup.appendChild(skipBtn);

        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'ai-wizard-btn-next';
        const isLastStep = step + 1 >= total;
        nextBtn.textContent = isLastStep
          ? (isRu ? 'Готово ✓' : 'Submit ✓')
          : (isRu ? 'Далее →' : 'Next →');
        nextBtn.addEventListener('click', () => {
          if (!isLastStep) {
            msg._wizardStep = step + 1;
            renderAiChatMessages();
          } else {
            submitWizard();
          }
        });
        rightGroup.appendChild(nextBtn);
        foot.appendChild(rightGroup);
        wiz.appendChild(foot);
        wrap.appendChild(wiz);
      } else if (hasQuestions && !hasActions && msg.questionsSubmitted) {
        const donePill = document.createElement('div');
        donePill.className = 'text-[11px] text-on-surface-variant opacity-75 px-1';
        donePill.textContent = isRu ? 'Ответы отправлены ✓' : 'Answers submitted ✓';
        wrap.appendChild(donePill);
      } else if (isLatest && !hasActions && Array.isArray(msg.options) && msg.options.length) {
        const sugBox = document.createElement('div');
        sugBox.className = 'ai-msg-suggestions';
        for (const opt of msg.options.slice(0, 4)) {
          const optBtn = document.createElement('button');
          optBtn.className = 'ai-suggest-btn';
          optBtn.type = 'button';
          optBtn.textContent = opt;
          optBtn.addEventListener('click', () => sendAiChatMessage(opt));
          sugBox.appendChild(optBtn);
        }
        wrap.appendChild(sugBox);
      }
    }

    els.aiChatMessages.appendChild(wrap);
  });

  if (aiChatPending) {
    const typing = document.createElement('div');
    typing.className = 'ai-msg assistant';
    typing.innerHTML = `<div class="ai-msg-bubble" style="color:var(--text-muted);">${t('aiThinking')}</div>`;
    els.aiChatMessages.appendChild(typing);
  }

  els.aiChatMessages.scrollTop = els.aiChatMessages.scrollHeight;
}

async function sendAiChatMessage(overrideText = null, opts = {}) {
  if (aiChatPending) return;
  const board = getActiveBoard();
  if (!board) return;
  if (!Array.isArray(board.aiChat)) board.aiChat = [];

  const rawText = (overrideText !== null ? String(overrideText) : (els.aiChatInput?.value || '')).trim();
  if (!rawText) return;
  if (overrideText === null && els.aiChatInput) {
    els.aiChatInput.value = '';
  }

  const urlMatch = rawText.match(/https?:\/\/\S+/);
  const msgYtId = urlMatch ? extractYouTubeId(urlMatch[0]) : null;
  const selectedNode = (state.aiChatScope === 'node' && state.selectedNodeId)
    ? board.nodes.find((n) => n.id === state.selectedNodeId)
    : null;
  const youtubeUrl = msgYtId
    ? `https://www.youtube.com/watch?v=${msgYtId}`
    : getNodeYouTubeUrl(selectedNode);

  const userEntry = { id: uid(), role: 'user', text: rawText, ts: Date.now() };
  if (opts?.silentLabel) userEntry.silentLabel = opts.silentLabel;
  board.aiChat.push(userEntry);
  if (board.aiChat.length > 20) board.aiChat = board.aiChat.slice(-20);
  board.updatedAt = Date.now();
  saveLocal();

  aiChatPending = true;
  renderAiChatMessages();

  const nodeMap = new Map(board.nodes.map((n) => [n.id, n.title || 'Untitled']));
  const fullBoardSummary = board.nodes
    .slice(0, 60)
    .map((n) => {
      const p = n.kind === 'sticky' ? ' (sticky note)' : (n.parentId ? ` (parent: ${nodeMap.get(n.parentId) || '?'})` : ' (root)');
      const st = n.done ? ' [done]' : '';
      const nt = n.note ? ` — Описание: ${n.note.trim().slice(0, 320)}` : '';
      return `- ${n.title || 'Untitled'}${p}${st}${nt}`;
    })
    .join('\n');
  const crossLinksText = (board.links || []).length
    ? `\nManual cross-links:\n${board.links.slice(0, 30).map((l) => `- ${nodeMap.get(l.from) || '?'} -> ${nodeMap.get(l.to) || '?'}`).join('\n')}`
    : '';
  const boardOutline = selectedNode
    ? `${buildNodeContextForAI(board, selectedNode.id)}\n\nFull board "${board.title || 'Mindflow'}":\n${fullBoardSummary}${crossLinksText}`
    : `Board: "${board.title || 'Mindflow'}"\nAll cards (${board.nodes.length}):\n${fullBoardSummary}${crossLinksText}`;
  const historyText = board.aiChat
    .slice(-12, -1)
    .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.text}`)
    .join('\n');

  const focusDirective = selectedNode
    ? `CURRENT FOCUS BRANCH: "${selectedNode.title || 'Untitled'}". Focus STRICTLY on THIS selected card/branch and its children, ignoring unrelated earlier topics in chat history unless the user asks about them.`
    : `CURRENT SCOPE: Whole board "${board.title || 'Mindflow'}". Answer about the whole board or any general topic the user brings up.`;

  const fullPrompt = `${boardOutline}\n${historyText ? `\nChat history:\n${historyText}\n` : ''}\n${focusDirective}\nUser message: ${rawText}`;
  const langRule = getLang() === 'ru' ? 'Отвечай на русском языке.' : 'Reply in English.';
  const chatSysPrompt = `You are a genuinely smart, practical AI partner inside the Mindflow mind-map app. ${langRule} Keep replies concise (2–4 short sentences, never trail off).
- You see every card's FULL description ("Описание"), hierarchy, and cross-links above. ALWAYS read and use those card descriptions in your reasoning—reference specific details from them, spot gaps, and never give generic advice when details exist.
- Note: adding cards to the board means they are planned items, NOT completed yet.
- Keep the map compact and practical (max 2–3 levels deep; NEVER chain cards 4+ levels horizontally and NEVER invent enterprise bloat for small projects). Do NOT emit ---ACTIONS--- on every turn—if the board already has relevant cards, help execute them with real advice/drafts and use ---QUESTIONS--- instead.
- Whenever you propose concrete board edits (adding, updating, moving, linking, or deleting cards), propose only what is genuinely needed (1–5 cards), and ALWAYS include a practical 1–2 sentence explanation/how-to inside "note" for new or updated cards. Use {"type":"link","fromTitle":"...","toTitle":"..."} SPARINGLY (at most 1–2 per reply, only between DIFFERENT branches, never to a child's own parent).
- NEVER include both ---ACTIONS--- and ---QUESTIONS--- in the same reply: output EITHER ---ACTIONS--- OR ---QUESTIONS--- (not both). Put "cover" (tech|marketing|money|design|analytics|launch|content|team) ONLY on top-level 1st-level branch cards, never on subtasks:\n---ACTIONS---\n[{"type":"add","title":"...","parentTitle":"...","note":"Short practical explanation or how-to","cover":"marketing"},{"type":"link","fromTitle":"...","toTitle":"..."},{"type":"update","targetTitle":"...","note":"Enriched explanation to save in card"},{"type":"move","targetTitle":"...","parentTitle":"..."},{"type":"delete","targetTitle":"..."}]
- CRITICAL RULE: EVERY reply MUST end with AT LEAST ONE of ---ACTIONS---, ---QUESTIONS---, or ---OPTIONS---. NEVER return plain text alone, and NEVER say "Давай добавим..." / "Let's add..." without actually outputting the ---ACTIONS--- JSON block right below it.
- Whenever your reply asks the user ANY question or invites them to choose (and you did not emit ---ACTIONS---), you MUST ALWAYS include a ---QUESTIONS--- block with 1–3 questions and 2–4 concrete options each so the user gets clickable choices instead of an empty question:\n---QUESTIONS---\n[{"question":"...","options":["... (Recommended)","...","..."]}]\nDo NOT write numbered questions or option lists in plain text when using ---QUESTIONS---.
- Only if you neither ask a question nor emit ---ACTIONS---, end with:\n---OPTIONS---\nand 2–3 short clickable follow-ups (max 6 words each, one per line).`;

  try {
    let rawReply = await callAIForBreakdown(fullPrompt, chatSysPrompt, { youtubeUrl });
    let parsed = parseChatOptions(rawReply);
    let fullText = parsed.text || rawReply.trim();
    const looksTruncated = (txt, p) => {
      if (p.actions.length || p.questions.length || p.options.length) return false;
      if (txt.length < 12) return true;
      return !/[.!?…»"')]$/.test(txt);
    };
    if (looksTruncated(fullText, parsed) || (!parsed.actions.length && !parsed.questions.length && !parsed.options.length)) {
      const retryPrompt = `${fullPrompt}\n[System reminder: your previous reply was missing the required ---ACTIONS--- or ---QUESTIONS--- JSON block (or was cut off). Output a complete reply ending with ---ACTIONS--- JSON or ---QUESTIONS--- JSON.]`;
      rawReply = await callAIForBreakdown(retryPrompt, chatSysPrompt, { youtubeUrl });
      parsed = parseChatOptions(rawReply);
      fullText = parsed.text || rawReply.trim();
    }
    if (fullText.length < 12 && !parsed.actions.length && !parsed.questions.length) {
      throw new Error(getLang() === 'ru'
        ? 'ИИ вернул неполный ответ. Нажмите отправить ещё раз.'
        : 'AI returned an incomplete reply. Please try sending again.');
    }
    if (!parsed.actions.length && !parsed.questions.length && !parsed.options.length) {
      const isRuChat = getLang() === 'ru';
      parsed.questions = [{
        question: isRuChat ? 'Что делаем дальше?' : 'What should we do next?',
        options: isRuChat
          ? ['Добавить это на доску (Рекомендуется)', 'Разобрать подробнее', 'Предложи другой вариант']
          : ['Add this to board (Recommended)', 'Explore in more detail', 'Suggest another approach'],
      }];
    }
    const msgObj = {
      id: uid(),
      role: 'assistant',
      text: fullText,
      shownText: '',
      streaming: true,
      actions: parsed.actions,
      questions: parsed.questions,
      options: parsed.options,
      ts: Date.now(),
    };
    board.aiChat.push(msgObj);
    if (board.aiChat.length > 20) board.aiChat = board.aiChat.slice(-20);
    aiChatPending = false;
    renderAiChatMessages();

    // Smooth visual typewriter streaming
    await new Promise((resolve) => {
      let pos = 0;
      const step = Math.max(3, Math.ceil(fullText.length / 85));
      const timer = setInterval(() => {
        pos = Math.min(fullText.length, pos + step);
        msgObj.shownText = fullText.slice(0, pos);
        const liveBubble = els.aiChatMessages?.querySelector(`[data-streaming-id="${msgObj.id}"]`);
        if (liveBubble) {
          liveBubble.innerHTML = renderSafeMarkdown(msgObj.shownText);
          els.aiChatMessages.scrollTop = els.aiChatMessages.scrollHeight;
        }
        if (pos >= fullText.length) {
          clearInterval(timer);
          resolve();
        }
      }, 16);
    });

    delete msgObj.streaming;
    delete msgObj.shownText;
    board.updatedAt = Date.now();
    saveLocal();
    renderAiChatMessages();
  } catch (err) {
    board.aiChat.push({
      id: uid(),
      role: 'assistant',
      text: `Ошибка: ${err.message || 'Не удалось получить ответ AI'}`,
      options: [],
      ts: Date.now(),
    });
  } finally {
    aiChatPending = false;
    renderAiChatMessages();
  }
}

// --- Contextual Node AI (Breadcrumbs, Deepen, Explain, Critic, Ask) ---
function buildNodeContextForAI(board, nodeId) {
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const chain = [];
  const seen = new Set();
  let cur = nodeMap.get(nodeId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur.title || 'Без названия');
    cur = cur.parentId ? nodeMap.get(cur.parentId) : null;
  }
  const target = nodeMap.get(nodeId);
  const existingKids = board.nodes
    .filter((n) => n.parentId === nodeId)
    .map((n) => {
      const nt = n.note && n.note.trim() ? ` (${n.note.trim().slice(0, 180)})` : '';
      return `${n.title || 'Без названия'}${nt}`;
    });

  const lines = [`Доска: «${board.title || 'Mindflow'}»`, `Путь к карточке: ${chain.join(' → ')}`];
  if (target?.note && target.note.trim()) {
    lines.push(`Полное описание карточки: ${target.note.trim().slice(0, 1200)}`);
  }
  if (existingKids.length) {
    lines.push(`Уже существующие ветки (не дублируй их): ${existingKids.join(', ')}`);
  }
  return lines.join('\n');
}

function setNodeAiBtnLoading(btnId, on) {
  const btn = document.getElementById(btnId);
  if (btn) btn.classList.toggle('loading', on);
}

function getNodeYouTubeUrl(node) {
  for (const att of (node?.attachments || [])) {
    if (att?.type === 'link' && att.url) {
      const ytId = extractYouTubeId(att.url);
      if (ytId) return `https://www.youtube.com/watch?v=${ytId}`;
    }
  }
  return null;
}

async function runAIDeepenNode(nodeId) {
  const board = getActiveBoard();
  if (!board) return;
  const node = board.nodes.find((n) => n.id === nodeId);
  if (!node) return;

  const ctx = buildNodeContextForAI(board, nodeId);
  const youtubeUrl = getNodeYouTubeUrl(node);
  const sysPrompt = 'Ты помощник по майндкартам. На основе контекста придумай 3–4 логические дочерние карточки для раскрытия темы. Ответь ТОЛЬКО строками в формате:\nЗаголовок :: Короткое пояснение в 1 предложение\nБез нумерации, без маркеров списка и без вводных слов.';
  setNodeAiBtnLoading('btn-ai-bar-deepen', true);
  showToast(youtubeUrl ? 'AI изучает видео и углубляет ветку...' : 'AI углубляет ветку...');
  try {
    const reply = await callAIForBreakdown(ctx, sysPrompt, { youtubeUrl });
    const lines = reply.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) {
      showToast('AI не вернул веток');
      return;
    }
    pushUndo();
    node.collapsed = false;
    let created = 0;
    const createdIds = new Set();
    for (const rawLine of lines) {
      const cleaned = rawLine.replace(/^(?:[-*•]|\d+[.)])\s*/, '');
      const parts = cleaned.split('::');
      const title = (parts[0] || '').trim();
      const note = parts.slice(1).join('::').trim();
      if (!title) continue;
      const child = addChildNode(nodeId, title, true);
      if (child) {
        if (note) child.note = note;
        createdIds.add(child.id);
        created++;
      }
    }
    if (createdIds.size) {
      layoutNewSubtreeOnly(board, nodeId, createdIds);
      createdIds.forEach((id) => state.newlyCreatedNodeIds.add(id));
    }
    board.updatedAt = Date.now();
    saveLocal();
    renderAll();
    showToast(created ? `Добавлено веток: ${created}` : 'AI не вернул веток');
  } catch (err) {
    showToast(err.message || 'Ошибка при углублении ветки');
  } finally {
    setNodeAiBtnLoading('btn-ai-bar-deepen', false);
  }
}

async function runAIExpandNote(nodeId) {
  const board = getActiveBoard();
  if (!board) return;
  const node = board.nodes.find((n) => n.id === nodeId);
  if (!node) return;

  const ctx = buildNodeContextForAI(board, nodeId);
  const youtubeUrl = getNodeYouTubeUrl(node);
  const sysPrompt = 'Ты лаконичный практичный эксперт. Объясни эту карточку максимально конкретно и без воды (4–6 строк на русском). Можно использовать короткий список (`- пункт`), **жирный** для акцентов и компактный блок кода (```...```), если речь про настройку/код. Без вводных фраз.';
  setNodeAiBtnLoading('btn-ai-bar-explain', true);
  showToast(youtubeUrl ? 'AI анализирует видео...' : 'AI готовит пояснение...');
  try {
    const reply = (await callAIForBreakdown(ctx, sysPrompt, { youtubeUrl })).trim();
    if (!reply) {
      showToast('AI вернул пустой ответ');
      return;
    }
    pushUndo();
    node.note = node.note && node.note.trim() ? `${node.note.trim()}\n\n${reply}` : reply;
    if (state.selectedNodeId === nodeId && els.detailNote) {
      els.detailNote.value = node.note;
    }
    board.updatedAt = Date.now();
    saveLocal();
    renderAll();
    showToast('Пояснение добавлено в заметку');
  } catch (err) {
    showToast(err.message || 'Ошибка при создании пояснения');
  } finally {
    setNodeAiBtnLoading('btn-ai-bar-explain', false);
  }
}

async function runAIAskOnNode(nodeId, question, mode = 'branches') {
  const board = getActiveBoard();
  if (!board) return;
  const node = board.nodes.find((n) => n.id === nodeId);
  if (!node || !question.trim()) return;

  const ctx = buildNodeContextForAI(board, nodeId);
  const youtubeUrl = getNodeYouTubeUrl(node);
  const userPrompt = `${ctx}\n\nВопрос пользователя: ${question.trim()}`;
  setNodeAiBtnLoading('btn-ai-bar-ask-toggle', true);
  showToast(youtubeUrl ? 'AI смотрит видео и отвечает...' : 'AI отвечает...');
  try {
    if (mode === 'note') {
      const sysPrompt = 'Ответь на вопрос пользователя по этой карточке кратко и по делу (2–4 предложения на русском, без markdown и воды).';
      const reply = (await callAIForBreakdown(userPrompt, sysPrompt, { youtubeUrl })).trim();
      if (!reply) return;
      pushUndo();
      node.note = node.note && node.note.trim() ? `${node.note.trim()}\n\n${reply}` : reply;
      if (state.selectedNodeId === nodeId && els.detailNote) {
        els.detailNote.value = node.note;
      }
      board.updatedAt = Date.now();
      saveLocal();
      renderAll();
      showToast('Ответ добавлен в заметку');
    } else {
      const reply = await callAIForBreakdown(userPrompt, null, { youtubeUrl });
      pushUndo();
      node.collapsed = false;
      const count = insertIndentedListAsBranches(reply, nodeId);
      showToast(count ? `Добавлено веток: ${count}` : 'AI не вернул веток');
    }
  } catch (err) {
    showToast(err.message || 'Ошибка AI');
  } finally {
    setNodeAiBtnLoading('btn-ai-bar-ask-toggle', false);
  }
}

// --- AI Critic ("Адвокат дьявола") ---
function serializeBranchForAI(board, rootNodeId) {
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (!n.parentId) continue;
    if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
    childrenMap.get(n.parentId).push(n);
  }
  const lines = [];
  const walk = (id, depth) => {
    const node = board.nodes.find((n) => n.id === id);
    if (!node) return;
    const pad = '  '.repeat(depth);
    const status = node.done ? '[выполнено] ' : '';
    const note = node.note ? ` (${node.note.replace(/\s+/g, ' ').slice(0, 120)})` : '';
    lines.push(`${pad}${status}${node.title || 'Без названия'}${note}`);
    const kids = childrenMap.get(id) || [];
    for (const k of kids) walk(k.id, depth + 1);
  };
  walk(rootNodeId, 0);
  return lines.join('\n');
}

async function runAICriticOnNode(nodeId) {
  const board = getActiveBoard();
  if (!board) return;
  const node = board.nodes.find((n) => n.id === nodeId);
  if (!node) return;

  const ctx = buildNodeContextForAI(board, nodeId);
  const branchOutline = serializeBranchForAI(board, nodeId);
  const criticSysPrompt = 'Ты строгий, практичный «адвокат дьявола». Не хвали и не лей воду. Проанализируй ветку плана пользователя и найди 3–5 конкретных слабых мест, скрытых рисков, противоречий или забытых шагов. Ответь ТОЛЬКО коротким списком (каждая строка — одна конкретная проблема/риск до 10 слов, без вводных слов и нумерации).';
  const userPrompt = `${ctx}\n\nПроверь эту ветку на риски и уязвимости:\n${branchOutline}`;

  setNodeAiBtnLoading('btn-ai-bar-critic', true);
  showToast('AI-критик анализирует ветку...');
  try {
    const reply = await callAIForBreakdown(userPrompt, criticSysPrompt);
    pushUndo();
    node.collapsed = false;
    const count = insertIndentedListAsBranches(reply, nodeId, 'rose');
    if (count > 0) {
      showToast(`Найдено рисков и замечаний: ${count}`);
    } else {
      showToast('AI не вернул замечаний');
    }
  } catch (err) {
    showToast(err.message || 'Не удалось запустить AI-критика');
  } finally {
    setNodeAiBtnLoading('btn-ai-bar-critic', false);
  }
}

// --- Voice -> AI Branch ---
let activeSpeechRec = null;
function toggleVoiceInput({ autoGenerate = false } = {}) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    showToast('Голосовой ввод поддерживается в Chrome, Edge и Android');
    return;
  }

  if (activeSpeechRec) {
    try { activeSpeechRec.stop(); } catch {}
    return;
  }

  const promptInput = document.getElementById('ai-prompt-input');
  if (autoGenerate) {
    updateAiModeBadge();
    switchAiTab('ai-direct');
    els.aiModal.classList.remove('hidden');
    if (promptInput) promptInput.value = '';
  }

  const rec = new SpeechRec();
  rec.lang = 'ru-RU';
  rec.interimResults = true;
  rec.continuous = false;
  activeSpeechRec = rec;

  const setListeningUI = (on) => {
    els.btnVoiceAi?.classList.toggle('listening', on);
    els.btnVoiceDock?.classList.toggle('listening', on);
  };
  setListeningUI(true);
  showToast('Говорите... Нажмите ещё раз, чтобы остановить');

  let finalTranscript = '';
  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const t = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += (finalTranscript ? ' ' : '') + t;
      } else {
        interim += t;
      }
    }
    if (promptInput) {
      promptInput.value = `${finalTranscript}${interim ? (finalTranscript ? ' ' : '') + interim : ''}`.trim();
    }
  };

  rec.onerror = (event) => {
    setListeningUI(false);
    activeSpeechRec = null;
    if (event.error === 'not-allowed') {
      showToast('Нет доступа к микрофону. Разрешите в браузере.');
    } else if (event.error !== 'aborted') {
      showToast(`Ошибка распознавания: ${event.error}`);
    }
  };

  rec.onend = () => {
    setListeningUI(false);
    activeSpeechRec = null;
    const text = promptInput?.value.trim() || '';
    if (autoGenerate && text) {
      document.getElementById('btn-ai-generate')?.click();
    }
  };

  try {
    rec.start();
  } catch {
    setListeningUI(false);
    activeSpeechRec = null;
    showToast('Не удалось запустить микрофон');
  }
}

// --- View Mode: Canvas <-> Outliner ---
function setViewMode(mode) {
  state.viewMode = mode === 'list' ? 'list' : 'canvas';
  const canvasBtn = document.getElementById('btn-view-canvas');
  const listBtn = document.getElementById('btn-view-list');
  const activeCls = ['active', 'bg-surface-container-lowest', 'text-primary', 'shadow-sm'];
  const idleCls = ['text-on-surface-variant', 'hover:text-on-surface'];
  if (canvasBtn) {
    canvasBtn.classList.toggle('active', state.viewMode === 'canvas');
    activeCls.forEach((c) => canvasBtn.classList.toggle(c, state.viewMode === 'canvas'));
    idleCls.forEach((c) => canvasBtn.classList.toggle(c, state.viewMode !== 'canvas'));
  }
  if (listBtn) {
    listBtn.classList.toggle('active', state.viewMode === 'list');
    activeCls.forEach((c) => listBtn.classList.toggle(c, state.viewMode === 'list'));
    idleCls.forEach((c) => listBtn.classList.toggle(c, state.viewMode !== 'list'));
  }
  if (state.viewMode === 'list') {
    els.viewport.classList.add('hidden');
    els.outlinerView?.classList.remove('hidden');
  } else {
    els.outlinerView?.classList.add('hidden');
    els.viewport.classList.remove('hidden');
  }
  updateNodeAiBar();
  renderAll();
}

function renderOutliner(board) {
  if (!els.outlinerContent) return;
  const childrenMap = new Map();
  const nodeIds = new Set(board.nodes.map((n) => n.id));
  for (const n of board.nodes) {
    const pid = n.parentId && nodeIds.has(n.parentId) ? n.parentId : '__root__';
    if (!childrenMap.has(pid)) childrenMap.set(pid, []);
    childrenMap.get(pid).push(n);
  }
  const nextActionIds = state.nextActionMode ? findNextActionNodeIds(board) : null;
  const totalCount = board.nodes.length;
  const doneCount = board.nodes.filter((n) => n.done).length;

  els.outlinerContent.innerHTML = '';
  const toolbar = document.createElement('div');
  toolbar.className = 'outliner-toolbar';
  toolbar.innerHTML = `
    <span class="outliner-stats">Всего задач: ${totalCount} · Выполнено: ${doneCount}</span>
    <button id="btn-outliner-add-root" class="secondary-btn" type="button">+ Новая карточка</button>
  `;
  toolbar.querySelector('#btn-outliner-add-root')?.addEventListener('click', addRootNode);
  els.outlinerContent.appendChild(toolbar);

  const buildBranch = (node) => {
    if (state.hideDone && node.done) return null;
    const kids = childrenMap.get(node.id) || [];
    const branch = document.createElement('div');
    branch.className = 'outliner-branch';

    const row = document.createElement('div');
    row.className = 'outliner-row'
      + (node.done ? ' done' : '')
      + (nextActionIds && nextActionIds.has(node.id) ? ' next-focus' : '');

    if (kids.length) {
      const colBtn = document.createElement('button');
      colBtn.className = 'outliner-collapse-btn';
      colBtn.type = 'button';
      colBtn.title = node.collapsed ? 'Развернуть' : 'Свернуть';
      colBtn.textContent = node.collapsed ? `+${countAllDescendants(board, node.id)}` : '▾';
      colBtn.addEventListener('click', () => {
        node.collapsed = !node.collapsed;
        board.updatedAt = Date.now();
        saveLocal();
        renderAll();
      });
      row.appendChild(colBtn);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'outliner-collapse-spacer';
      row.appendChild(spacer);
    }

    const checkBtn = document.createElement('button');
    checkBtn.className = 'outliner-check';
    checkBtn.type = 'button';
    checkBtn.title = 'Отметить выполненным';
    checkBtn.innerHTML = node.done
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>'
      : '';
    checkBtn.addEventListener('click', () => {
      pushUndo();
      node.done = !node.done;
      board.updatedAt = Date.now();
      saveLocal();
      renderAll();
    });
    row.appendChild(checkBtn);

    const main = document.createElement('div');
    main.className = 'outliner-main';
    const titleInput = document.createElement('input');
    titleInput.className = 'outliner-title-input';
    titleInput.type = 'text';
    titleInput.value = node.title || '';
    titleInput.placeholder = 'Название задачи...';
    titleInput.addEventListener('input', () => {
      node.title = titleInput.value;
      board.updatedAt = Date.now();
      saveLocal();
    });
    main.appendChild(titleInput);

    if (node.note) {
      const noteLine = document.createElement('div');
      noteLine.className = 'outliner-note-line';
      noteLine.textContent = node.note;
      main.appendChild(noteLine);
    }
    row.appendChild(main);

    const actions = document.createElement('div');
    actions.className = 'outliner-actions';

    const addKidBtn = document.createElement('button');
    addKidBtn.className = 'icon-btn small';
    addKidBtn.type = 'button';
    addKidBtn.title = 'Добавить подзадачу';
    addKidBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    addKidBtn.addEventListener('click', () => {
      node.collapsed = false;
      addChildNode(node.id, 'Новый шаг', true);
    });

    const editBtn = document.createElement('button');
    editBtn.className = 'icon-btn small';
    editBtn.type = 'button';
    editBtn.title = 'Детали и заметка';
    editBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    editBtn.addEventListener('click', () => openCardDrawer(node.id));

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn small';
    delBtn.type = 'button';
    delBtn.title = 'Удалить';
    delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>';
    delBtn.addEventListener('click', () => deleteNodeSubtree(node.id));

    actions.append(addKidBtn, editBtn, delBtn);
    row.appendChild(actions);
    branch.appendChild(row);

    if (kids.length && !node.collapsed) {
      const kidsWrap = document.createElement('div');
      kidsWrap.className = 'outliner-children';
      for (const k of kids) {
        const kidEl = buildBranch(k);
        if (kidEl) kidsWrap.appendChild(kidEl);
      }
      if (kidsWrap.children.length) branch.appendChild(kidsWrap);
    }
    return branch;
  };

  const roots = childrenMap.get('__root__') || [];
  for (const r of roots) {
    const el = buildBranch(r);
    if (el) els.outlinerContent.appendChild(el);
  }
}

// --- Export: Markdown & PNG ---
function sanitizeExportFilename(name) {
  return (name || 'mindflow').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'mindflow';
}

function triggerDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportBoardToMarkdown(board) {
  if (!board) return;
  const nodeIds = new Set(board.nodes.map((n) => n.id));
  const childrenMap = new Map();
  for (const n of board.nodes) {
    const pid = n.parentId && nodeIds.has(n.parentId) ? n.parentId : '__root__';
    if (!childrenMap.has(pid)) childrenMap.set(pid, []);
    childrenMap.get(pid).push(n);
  }

  const lines = [`# ${board.title || 'Mindflow'}`, ''];
  const walk = (id, depth) => {
    const node = board.nodes.find((n) => n.id === id);
    if (!node) return;
    const pad = '  '.repeat(depth);
    const mark = node.done ? '[x]' : '[ ]';
    lines.push(`${pad}- ${mark} ${node.title || 'Без названия'}`);
    if (node.note && node.note.trim()) {
      for (const noteLine of node.note.trim().split(/\r?\n/)) {
        lines.push(`${pad}  > ${noteLine}`);
      }
    }
    for (const kid of (childrenMap.get(id) || [])) walk(kid.id, depth + 1);
  };
  for (const root of (childrenMap.get('__root__') || [])) walk(root.id, 0);

  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/markdown;charset=utf-8' });
  triggerDownloadBlob(blob, `${sanitizeExportFilename(board.title)}.md`);
  showToast('Markdown скачан');
}

function exportBoardToPng(board) {
  if (!board || !board.nodes.length) {
    showToast('На схеме пока нет карточек');
    return;
  }
  const hiddenIds = getHiddenDescendantIds(board);
  const visibleNodes = board.nodes.filter((n) => !hiddenIds.has(n.id) && !(state.hideDone && n.done));
  if (!visibleNodes.length) {
    showToast('Нет видимых карточек для экспорта');
    return;
  }

  const nodeSizes = new Map();
  for (const n of visibleNodes) {
    const dom = els.nodesLayer.querySelector(`[data-id="${n.id}"]`);
    nodeSizes.set(n.id, {
      w: dom ? dom.offsetWidth : (n.w || 250),
      h: dom ? dom.offsetHeight : (n.h || 96),
    });
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const n of visibleNodes) {
    const sz = nodeSizes.get(n.id);
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + sz.w > maxX) maxX = n.x + sz.w;
    if (n.y + sz.h > maxY) maxY = n.y + sz.h;
  }

  const pad = 64;
  const width = Math.max(400, Math.round(maxX - minX + pad * 2));
  const height = Math.max(300, Math.round(maxY - minY + pad * 2));
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  const canvas = document.createElement('canvas');
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const cs = getComputedStyle(document.documentElement);
  const bg = cs.getPropertyValue('--bg').trim() || '#0f1117';
  const surface = cs.getPropertyValue('--surface').trim() || '#181c26';
  const border = cs.getPropertyValue('--border').trim() || '#2c3344';
  const text = cs.getPropertyValue('--text').trim() || '#eef2ff';
  const muted = cs.getPropertyValue('--text-muted').trim() || '#9aa4b8';
  const emerald = cs.getPropertyValue('--emerald').trim() || '#10b981';
  const accent = cs.getPropertyValue('--accent').trim() || '#3b82f6';
  const colorMap = {
    indigo: accent,
    emerald,
    amber: cs.getPropertyValue('--amber').trim() || '#f59e0b',
    rose: cs.getPropertyValue('--rose').trim() || '#f43f5e',
    violet: cs.getPropertyValue('--violet').trim() || '#8b5cf6',
  };

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const ox = pad - minX;
  const oy = pad - minY;
  const visibleMap = new Map(visibleNodes.map((n) => [n.id, n]));

  // Draw edges
  for (const n of visibleNodes) {
    if (!n.parentId) continue;
    const p = visibleMap.get(n.parentId);
    if (!p) continue;
    const ps = nodeSizes.get(p.id);
    const ns = nodeSizes.get(n.id);
    const x1 = p.x + ox + ps.w;
    const y1 = p.y + oy + ps.h / 2;
    const x2 = n.x + ox;
    const y2 = n.y + oy + ns.h / 2;
    const dx = Math.max(40, Math.abs(x2 - x1) * 0.5);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.bezierCurveTo(x1 + dx, y1, x2 - dx, y2, x2, y2);
    ctx.strokeStyle = n.done ? emerald : border;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const drawRoundRect = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };

  const wrapLines = (str, maxW) => {
    const words = (str || '').split(/\s+/);
    const out = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxW && cur) {
        out.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) out.push(cur);
    return out;
  };

  // Draw cards
  for (const n of visibleNodes) {
    const sz = nodeSizes.get(n.id);
    const x = n.x + ox;
    const y = n.y + oy;
    drawRoundRect(x, y, sz.w, sz.h, 14);
    ctx.fillStyle = surface;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = n.done ? emerald : (colorMap[n.color] || border);
    ctx.stroke();

    // Checkbox
    drawRoundRect(x + 14, y + 14, 20, 20, 6);
    if (n.done) {
      ctx.fillStyle = emerald;
      ctx.fill();
    } else {
      ctx.strokeStyle = muted;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    // Title
    ctx.fillStyle = n.done ? muted : text;
    ctx.font = '600 14px Inter, sans-serif';
    const titleLines = wrapLines(n.title || 'Без названия', sz.w - 60).slice(0, 3);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, x + 44, y + 29 + idx * 19);
    });

    if (n.note) {
      ctx.fillStyle = muted;
      ctx.font = '400 12px Inter, sans-serif';
      const noteY = y + 32 + titleLines.length * 19;
      const noteLines = wrapLines(n.note, sz.w - 60).slice(0, 2);
      noteLines.forEach((line, idx) => {
        ctx.fillText(line, x + 44, noteY + idx * 16);
      });
    }
  }

  canvas.toBlob((blob) => {
    if (blob) {
      triggerDownloadBlob(blob, `${sanitizeExportFilename(board.title)}.png`);
      showToast('PNG скачан');
    }
  }, 'image/png');
}

async function generateNoncePair() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const rawNonce = btoa(String.fromCharCode(...bytes));
  const hashBuffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
  const hashedNonce = Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return { rawNonce, hashedNonce };
}

async function renderGoogleSignInButton(attempt = 0) {
  const container = document.getElementById('google-gsi-btn');
  if (!container) return;

  if (!window.google?.accounts?.id) {
    if (attempt < 5) {
      setTimeout(() => renderGoogleSignInButton(attempt + 1), 400);
    } else {
      container.innerHTML = '<span class="muted-text">Не удалось загрузить кнопку Google.</span>';
    }
    return;
  }

  const { rawNonce, hashedNonce } = await generateNoncePair();
  window.google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: hashedNonce,
    callback: async (response) => {
      const statusEl = document.getElementById('auth-status');
      if (!state.supabase) {
        statusEl.textContent = 'Облако ещё подключается, попробуйте через секунду.';
        statusEl.classList.remove('hidden');
        return;
      }
      statusEl.textContent = 'Входим через Google...';
      statusEl.classList.remove('hidden');
      const { error } = await state.supabase.auth.signInWithIdToken({
        provider: 'google',
        token: response.credential,
        nonce: rawNonce,
      });
      if (error) {
        statusEl.textContent = error.message;
      } else {
        statusEl.classList.add('hidden');
        els.authModal.classList.add('hidden');
        showToast('Вы вошли через Google!');
      }
    },
  });

  container.innerHTML = '';
  window.google.accounts.id.renderButton(container, {
    theme: state.settings.theme === 'dark' ? 'filled_black' : 'outline',
    size: 'large',
    width: 372,
    text: 'continue_with',
    shape: 'pill',
    locale: 'en',
  });
}

// --- Supabase Cloud Sync & Auth ---
function setSyncStatus(mode, label) {
  els.syncPill.classList.remove('local', 'synced', 'syncing', 'error');
  els.syncPill.classList.add(mode);
  els.syncPill.querySelector('.sync-text').textContent = label;
}

function updateAuthUI() {
  const loggedOutEl = document.getElementById('auth-logged-out');
  const loggedInEl = document.getElementById('auth-logged-in');
  const emailEl = document.getElementById('auth-user-email');
  const authBtn = document.getElementById('btn-auth');
  const avatarEl = document.getElementById('auth-avatar');
  const chevronEl = document.getElementById('auth-chevron');

  if (state.user) {
    const avatarUrl = state.user.user_metadata?.avatar_url || state.user.user_metadata?.picture;
    const displayName = state.user.user_metadata?.full_name?.split(' ')[0] || state.user.email.split('@')[0];
    els.authBtnLabel.textContent = displayName;
    if (avatarEl && authBtn && avatarUrl) {
      avatarEl.onerror = () => {
        avatarEl.classList.add('hidden');
        authBtn.classList.remove('has-avatar');
        chevronEl?.classList.add('hidden');
      };
      avatarEl.src = avatarUrl;
      avatarEl.classList.remove('hidden');
      authBtn.classList.add('has-avatar');
      chevronEl?.classList.remove('hidden');
    } else if (avatarEl && authBtn) {
      avatarEl.classList.add('hidden');
      authBtn.classList.remove('has-avatar');
      chevronEl?.classList.add('hidden');
    }
    loggedOutEl.classList.add('hidden');
    loggedInEl.classList.remove('hidden');
    emailEl.textContent = state.user.email;
  } else {
    els.authBtnLabel.textContent = 'Sign in';
    if (avatarEl && authBtn) {
      avatarEl.src = '';
      avatarEl.classList.add('hidden');
      authBtn.classList.remove('has-avatar');
      chevronEl?.classList.add('hidden');
    }
    loggedOutEl.classList.remove('hidden');
    loggedInEl.classList.add('hidden');
  }
}

async function initSupabase() {
  const sbUrl = state.settings.sbUrl || DEFAULT_SB_URL;
  const sbKey = state.settings.sbKey || DEFAULT_SB_KEY;
  if (!sbUrl || !sbKey) {
    state.supabase = null;
    state.user = null;
    updateAuthUI();
    setSyncStatus('local', 'Local');
    return;
  }

  try {
    setSyncStatus('syncing', 'Connecting...');
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    state.supabase = createClient(sbUrl.trim(), sbKey.trim());

    const { data: sessionData } = await state.supabase.auth.getSession();
    state.user = sessionData?.session?.user || null;
    updateAuthUI();

    state.supabase.auth.onAuthStateChange(async (_event, session) => {
      state.user = session?.user || null;
      updateAuthUI();
      if (state.user) {
        await pullFromCloud();
        subscribeRealtime();
        loadSharedRooms();
      } else {
        setSyncStatus('local', 'Local');
      }
    });

    if (state.user) {
      await pullFromCloud();
      subscribeRealtime();
      loadSharedRooms();
    } else {
      setSyncStatus('local', 'Войдите в аккаунт');
    }
  } catch (err) {
    console.error('Supabase init error:', err);
    setSyncStatus('error', 'Ошибка облака');
  }
}

async function decodePersonalPayload(remote) {
  if (!remote) return null;
  if (remote._e2ee === 1 && remote.iv && remote.ct && state.user) {
    const key = await deriveUserCryptoKey(state.user.id);
    return decryptJson(remote, key);
  }
  return remote;
}

async function pullFromCloud() {
  if (!state.supabase || !state.user) return;
  try {
    setSyncStatus('syncing', 'Загрузка...');
    const { data, error } = await state.supabase
      .from('mindflow_user_spaces')
      .select('payload, updated_at')
      .eq('user_id', state.user.id)
      .maybeSingle();

    if (error) throw error;

    const decoded = await decodePersonalPayload(data?.payload);
    if (decoded?.boards?.length) {
      state.boards = decoded.boards;
      state.activeBoardId = decoded.activeBoardId || state.boards[0].id;
      if (decoded.roomKeys && typeof decoded.roomKeys === 'object') {
        state.roomKeys = { ...state.roomKeys, ...decoded.roomKeys };
      }
      if (decoded.prefs && typeof decoded.prefs === 'object') {
        if (decoded.prefs.aiProvider) state.settings.aiProvider = decoded.prefs.aiProvider;
        if (typeof decoded.prefs.aiKey === 'string') state.settings.aiKey = decoded.prefs.aiKey;
        if (decoded.prefs.style) state.settings.style = decoded.prefs.style;
        if (decoded.prefs.theme) state.settings.theme = decoded.prefs.theme;
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
        applyTheme();
        updateAiModeBadge();
      }
      saveLocal(true);
      renderAll();
    } else {
      await pushToCloud();
    }
    setSyncStatus('synced', 'Synced');
  } catch (err) {
    console.error('Cloud pull error:', err);
    setSyncStatus('error', 'Ошибка облака');
  }
}

async function subscribeRealtime() {
  if (!state.supabase || !state.user) return;
  if (state.realtimeChannel) {
    await state.supabase.removeChannel(state.realtimeChannel);
  }
  state.realtimeChannel = state.supabase
    .channel(`user-${state.user.id}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'mindflow_user_spaces',
      filter: `user_id=eq.${state.user.id}`,
    }, async (payload) => {
      const remote = payload.new?.payload;
      if (!remote || remote.clientId === CLIENT_ID) return;
      if (state.isInteracting) return;
      try {
        const decoded = await decodePersonalPayload(remote);
        if (!decoded?.boards?.length) return;
        state.boards = decoded.boards;
        if (!state.boards.find((b) => b.id === state.activeBoardId)) {
          state.activeBoardId = state.boards[0].id;
        }
        if (decoded.roomKeys && typeof decoded.roomKeys === 'object') {
          state.roomKeys = { ...state.roomKeys, ...decoded.roomKeys };
        }
        if (decoded.prefs && typeof decoded.prefs === 'object') {
          if (decoded.prefs.aiProvider) state.settings.aiProvider = decoded.prefs.aiProvider;
          if (typeof decoded.prefs.aiKey === 'string') state.settings.aiKey = decoded.prefs.aiKey;
          if (decoded.prefs.style) state.settings.style = decoded.prefs.style;
          if (decoded.prefs.theme) state.settings.theme = decoded.prefs.theme;
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
          applyTheme();
          updateAiModeBadge();
        }
        saveLocal(true);
        renderAll();
      } catch (err) {
        console.warn('Realtime personal decrypt error:', err);
      }
    })
    .subscribe();
}

function scheduleCloudPush() {
  setSyncStatus('syncing', 'Saving...');
  clearTimeout(state.syncTimer);
  state.syncTimer = setTimeout(pushToCloud, 1200);
}

async function pushToCloud() {
  if (!state.supabase || !state.user) return;
  try {
    const key = await deriveUserCryptoKey(state.user.id);
    const enc = await encryptJson(
      {
        boards: state.boards,
        activeBoardId: state.activeBoardId,
        roomKeys: state.roomKeys,
        prefs: {
          aiProvider: state.settings.aiProvider,
          aiKey: state.settings.aiKey,
          style: state.settings.style,
          theme: state.settings.theme,
        },
      },
      key
    );
    const { error } = await state.supabase.from('mindflow_user_spaces').upsert({
      user_id: state.user.id,
      payload: { ...enc, clientId: CLIENT_ID },
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    setSyncStatus('synced', 'Synced');
  } catch (err) {
    console.error('Cloud push error:', err);
    setSyncStatus('error', 'Ошибка сети');
  }
}

// --- Event Wiring ---
function bindEvents() {
  setupViewportPanZoom();

  els.boardTitle.addEventListener('input', () => {
    const board = getActiveBoard();
    board.title = els.boardTitle.value;
    board.updatedAt = Date.now();
    saveLocal();
    renderBoardsList();
  });

  document.getElementById('btn-zen-mode')?.addEventListener('click', () => toggleZenMode(true));
  els.btnExitZen?.addEventListener('click', () => toggleZenMode(false));

  document.getElementById('btn-open-trash')?.addEventListener('click', () => {
    renderTrashModal();
    els.trashModal?.classList.remove('hidden');
  });
  document.getElementById('btn-empty-trash')?.addEventListener('click', () => {
    const items = loadTrash();
    for (const item of items) purgeTrashEntryMedia(item);
    saveTrash([]);
    renderTrashModal();
    showToast('Корзина очищена');
  });

  document.querySelectorAll('.edge-style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.edgeStyle = btn.dataset.edgeStyle || 'bezier';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      applyTheme();
      renderEdges(getActiveBoard());
    });
  });
  document.querySelectorAll('.edge-color-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.coloredEdges = btn.dataset.edgeColor !== 'off';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      applyTheme();
      renderEdges(getActiveBoard());
    });
  });

  let lastCursorSentAt = 0;
  els.viewport?.addEventListener('pointermove', (e) => {
    if (state.activeMode !== 'shared' || !state.roomRealtimeChannel || state.viewMode !== 'canvas') return;
    const now = Date.now();
    if (now - lastCursorSentAt < 60) return;
    lastCursorSentAt = now;
    const rect = els.viewport.getBoundingClientRect();
    const worldX = Math.round((e.clientX - rect.left - state.view.x) / state.view.scale);
    const worldY = Math.round((e.clientY - rect.top - state.view.y) / state.view.scale);
    const userName = state.user?.user_metadata?.full_name || state.user?.email?.split('@')[0] || 'Участник';
    state.roomRealtimeChannel.send({
      type: 'broadcast',
      event: 'cursor',
      payload: {
        clientId: CLIENT_ID,
        name: userName,
        color: getCursorColorForId(CLIENT_ID),
        x: worldX,
        y: worldY,
      },
    }).catch(() => {});
  });

  document.getElementById('btn-ai-summary-generate')?.addEventListener('click', async () => {
    const inputEl = document.getElementById('ai-summary-input');
    const statusEl = document.getElementById('ai-summary-status');
    const rawText = inputEl?.value.trim() || '';
    if (!rawText) return;

    const urlMatch = rawText.match(/https?:\/\/\S+/);
    const ytId = urlMatch ? extractYouTubeId(urlMatch[0]) : null;
    const youtubeUrl = ytId ? `https://www.youtube.com/watch?v=${ytId}` : null;
    const customQuestion = youtubeUrl ? rawText.replace(urlMatch[0], '').trim() : '';

    const clipped = rawText.slice(0, 12000);
    statusEl.textContent = youtubeUrl
      ? 'AI смотрит YouTube-видео и строит схему...'
      : 'AI читает текст и строит конспект...';
    statusEl.classList.remove('hidden');
    try {
      const sumPrompt = 'Ты редактор-структуризатор. Выдели главные тезисы и действия из материала пользователя и построй логическую карту-конспект (2–3 уровня). Ответь ТОЛЬКО списком с отступами (2 пробела на уровень), короткие ёмкие формулировки до 8 слов, без вводных слов.';
      const promptToSend = youtubeUrl
        ? (customQuestion || 'Проанализируй это YouTube-видео и построй конкретный структурированный план-конспект (4–5 главных тем и по 2–3 прикладных подпункта, без воды).')
        : clipped;
      const reply = await callAIForBreakdown(promptToSend, sumPrompt, { youtubeUrl });
      const count = insertIndentedListAsBranches(
        reply,
        state.selectedNodeId,
        null,
        youtubeUrl ? (customQuestion || 'План по YouTube-видео') : null,
      );
      statusEl.classList.add('hidden');
      els.aiModal.classList.add('hidden');
      if (inputEl) inputEl.value = '';
      showToast(`Создано карточек: ${count}`);
    } catch (err) {
      statusEl.textContent = err.message;
    }
  });

  document.getElementById('btn-add-root')?.addEventListener('click', addRootNode);
  document.getElementById('btn-undo')?.addEventListener('click', undo);
  document.getElementById('btn-next-action')?.addEventListener('click', toggleNextActionMode);
  document.getElementById('btn-voice-dock')?.addEventListener('click', () => toggleVoiceInput({ autoGenerate: true }));
  document.getElementById('btn-voice-ai')?.addEventListener('click', () => toggleVoiceInput({ autoGenerate: false }));
  document.getElementById('btn-view-canvas')?.addEventListener('click', () => setViewMode('canvas'));
  document.getElementById('btn-view-list')?.addEventListener('click', () => setViewMode('list'));
  document.getElementById('btn-export-png')?.addEventListener('click', () => exportBoardToPng(getActiveBoard()));
  document.getElementById('btn-export-md')?.addEventListener('click', () => exportBoardToMarkdown(getActiveBoard()));
  document.getElementById('btn-auto-layout')?.addEventListener('click', autoLayoutBoard);

  function setToolMode(mode) {
    state.toolMode = mode === 'select' ? 'select' : 'pan';
    const isSelect = state.toolMode === 'select';
    const modeSelectBtn = document.getElementById('mode-select');
    const modePanBtn = document.getElementById('mode-pan');
    const modeSlider = document.getElementById('mode-slider-pill');
    modeSelectBtn?.classList.toggle('active', isSelect);
    modePanBtn?.classList.toggle('active', !isSelect);
    if (modeSlider) modeSlider.style.transform = isSelect ? 'translateX(0px)' : 'translateX(32px)';
    els.viewport.classList.toggle('select-mode', isSelect);
  }

  document.getElementById('mode-select')?.addEventListener('click', () => {
    setToolMode('select');
    showToast('Select mode (V)');
  });
  document.getElementById('mode-pan')?.addEventListener('click', () => {
    setToolMode('pan');
    showToast('Pan mode (H)');
  });
  setToolMode(state.toolMode);

  els.btnToolMode?.addEventListener('click', () => {
    setToolMode(state.toolMode === 'pan' ? 'select' : 'pan');
  });

  els.btnHideDone?.addEventListener('click', () => {
    state.hideDone = !state.hideDone;
    els.btnHideDone.classList.toggle('active-tool', state.hideDone);
    renderAll();
    showToast(state.hideDone ? 'Выполненные скрыты' : 'Показаны все карточки');
  });

  els.edgesLayer?.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('.cross-edge-del, .cross-edge-hit')) {
      e.stopPropagation();
    }
  });
  els.edgesLayer?.addEventListener('click', (e) => {
    const delBtn = e.target.closest?.('.cross-edge-del');
    if (delBtn?.dataset?.linkId) {
      e.stopPropagation();
      deleteCrossLink(delBtn.dataset.linkId);
      return;
    }
    const hit = e.target.closest?.('.cross-edge-hit');
    if (hit?.dataset?.linkId) {
      e.stopPropagation();
      state.selectedLinkId = hit.dataset.linkId;
      const b = getActiveBoard();
      if (b) renderEdges(b);
    }
  });

  document.getElementById('btn-sel-copy')?.addEventListener('click', copySelectedNodes);
  document.getElementById('btn-sel-paste')?.addEventListener('click', pasteClipboardNodes);
  document.getElementById('btn-sel-delete')?.addEventListener('click', deleteSelectedNodes);
  document.getElementById('btn-sel-clear')?.addEventListener('click', () => {
    state.selectedNodeIds.clear();
    state.selectedNodeId = null;
    renderNodes(getActiveBoard());
  });

  window.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  }, { capture: true });

  els.contextMenu?.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  document.addEventListener('pointerdown', (e) => {
    if (state.selectedLinkId && !e.target.closest?.('.cross-edge-del, .cross-edge-hit')) {
      state.selectedLinkId = null;
      const b = getActiveBoard();
      if (b) renderEdges(b);
    }
    if (!e.target.closest('#context-menu')) hideContextMenu();
  });

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const ctrl = e.ctrlKey || e.metaKey;
    const code = e.code;

    if (ctrl && code === 'KeyZ') {
      e.preventDefault();
      undo();
    } else if (ctrl && code === 'KeyA') {
      e.preventDefault();
      selectAllNodes();
    } else if (ctrl && code === 'KeyC') {
      const hasTextSel = (window.getSelection?.()?.toString() || '').length > 0;
      if (!hasTextSel && state.selectedNodeIds.size) {
        e.preventDefault();
        copySelectedNodes();
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.selectedLinkId) {
        e.preventDefault();
        deleteCrossLink(state.selectedLinkId);
      } else if (state.selectedNodeIds.size) {
        e.preventDefault();
        deleteSelectedNodes();
      }
    } else if (!ctrl && code === 'KeyV') {
      e.preventDefault();
      setToolMode('select');
    } else if (!ctrl && code === 'KeyH') {
      e.preventDefault();
      setToolMode('pan');
    } else if (!ctrl && code === 'KeyK') {
      e.preventDefault();
      toggleAiPopover();
    } else if (e.key === 'Escape') {
      if (state.pendingLinkFromId) {
        state.pendingLinkFromId = null;
        document.body.classList.remove('is-linking');
        const b = getActiveBoard();
        if (b) renderNodes(b);
        return;
      }
      if (state.selectedLinkId) {
        state.selectedLinkId = null;
        const b = getActiveBoard();
        if (b) renderEdges(b);
        return;
      }
      const aiPop = document.getElementById('ai-assist-popover');
      if (aiPop && !aiPop.classList.contains('hidden')) {
        aiPop.classList.add('hidden');
        return;
      }
      if (state.zenMode) {
        toggleZenMode(false);
        return;
      }
      if (els.imageLightbox && !els.imageLightbox.classList.contains('hidden')) {
        closeImageLightbox();
        return;
      }
      hideContextMenu();
      state.selectedNodeIds.clear();
      state.selectedNodeId = null;
      if (state.nextActionMode) {
        state.nextActionMode = false;
        els.btnNextAction?.classList.remove('active-tool');
      }
      els.cardDrawer.classList.add('hidden');
      renderAll();
    }
  });

  // --- Drag & Drop (files, images, links) ---
  let dragCounter = 0;
  let currentDropCard = null;

  function hasDroppableData(dt) {
    if (!dt || !dt.types) return false;
    return dt.types.includes('Files') || dt.types.includes('text/uri-list') || dt.types.includes('text/plain');
  }

  function clearDropVisuals() {
    els.dropOverlay?.classList.add('hidden');
    if (currentDropCard) {
      currentDropCard.classList.remove('drop-target');
      currentDropCard = null;
    }
  }

  window.addEventListener('dragenter', (e) => {
    if (!hasDroppableData(e.dataTransfer)) return;
    e.preventDefault();
    dragCounter++;
    els.dropOverlay?.classList.remove('hidden');
  });

  window.addEventListener('dragover', (e) => {
    if (!hasDroppableData(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const cardEl = e.target.closest?.('.node-card') || null;
    if (currentDropCard !== cardEl) {
      currentDropCard?.classList.remove('drop-target');
      currentDropCard = cardEl;
      currentDropCard?.classList.add('drop-target');
    }
  });

  window.addEventListener('dragleave', (e) => {
    if (!hasDroppableData(e.dataTransfer)) return;
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) clearDropVisuals();
  });

  window.addEventListener('drop', async (e) => {
    if (!hasDroppableData(e.dataTransfer)) return;
    e.preventDefault();
    dragCounter = 0;
    const targetCard = e.target.closest?.('.node-card') || null;
    const targetNodeId = targetCard?.dataset.id || null;
    clearDropVisuals();

    if (e.dataTransfer.files?.length) {
      await handleIncomingFiles(e.dataTransfer.files, { targetNodeId, clientX: e.clientX, clientY: e.clientY });
      return;
    }

    const uriList = e.dataTransfer.getData('text/uri-list') || '';
    const plain = e.dataTransfer.getData('text/plain') || '';
    const candidate = (uriList.split(/\r?\n/).find((l) => l.trim() && !l.trim().startsWith('#')) || plain).trim();
    if (!handleIncomingUrl(candidate, { targetNodeId, clientX: e.clientX, clientY: e.clientY })) {
      showToast('Перетащите файл, картинку или ссылку https://...');
    }
  });

  // --- Ctrl+V / Paste (images, files, links, or internal card clipboard) ---
  window.addEventListener('paste', async (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const targetNodeId = state.selectedNodeIds.size === 1 ? state.selectedNodeId : null;
    const cd = e.clipboardData;

    if (cd?.files?.length) {
      e.preventDefault();
      await handleIncomingFiles(cd.files, { targetNodeId });
      return;
    }

    const itemFiles = [];
    if (cd?.items) {
      for (const item of cd.items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) itemFiles.push(f);
        }
      }
    }
    if (itemFiles.length) {
      e.preventDefault();
      await handleIncomingFiles(itemFiles, { targetNodeId });
      return;
    }

    const text = (cd?.getData('text/plain') || '').trim();
    if (isValidHttpUrl(text)) {
      e.preventDefault();
      handleIncomingUrl(text, { targetNodeId });
      return;
    }

    if (state.clipboard.length) {
      e.preventDefault();
      pasteClipboardNodes();
    }
  });
  document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
    state.view.scale = Math.min(2.2, state.view.scale * 1.15);
    renderTransform();
  });
  document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
    state.view.scale = Math.max(0.35, state.view.scale * 0.85);
    renderTransform();
  });
  document.getElementById('btn-center')?.addEventListener('click', () => {
    state.view = { x: 80, y: 100, scale: 1 };
    renderTransform();
  });

  document.getElementById('btn-theme')?.addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    applyTheme();
  });

  document.querySelectorAll('.style-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.style = btn.dataset.style || 'linear';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      applyTheme();
    });
  });

  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.lang = btn.dataset.langPick || 'en';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      applyLanguage();
      renderBoardsList();
      renderSharedRoomsList();
    });
  });

  document.querySelectorAll('.theme-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.theme = btn.dataset.themePick || 'dark';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      applyTheme();
    });
  });

  document.getElementById('btn-boards')?.addEventListener('click', () => {
    els.boardsDrawer.classList.toggle('hidden');
  });
  document.getElementById('boards-search-input')?.addEventListener('input', renderBoardsList);

  const dotHighlight = document.getElementById('canvas-dot-highlight');
  if (dotHighlight && els.viewport) {
    els.viewport.addEventListener('pointermove', (e) => {
      dotHighlight.style.setProperty('--mouse-x', `${e.clientX}px`);
      dotHighlight.style.setProperty('--mouse-y', `${e.clientY}px`);
    });
    els.viewport.addEventListener('pointerleave', () => {
      dotHighlight.style.setProperty('--mouse-x', '-999px');
      dotHighlight.style.setProperty('--mouse-y', '-999px');
    });
  }

  document.getElementById('btn-new-board')?.addEventListener('click', () => {
    const rootId = uid();
    const newBoard = {
      id: uid(),
      title: `Схема ${state.boards.length + 1}`,
      updatedAt: Date.now(),
      nodes: [{ id: rootId, parentId: null, title: 'Главная идея', note: '', done: false, color: 'indigo', x: 100, y: 180 }],
    };
    state.boards.push(newBoard);
    state.activeMode = 'personal';
    state.activeRoomId = null;
    state.activeBoardId = newBoard.id;
    els.boardsDrawer.classList.add('hidden');
    saveLocal();
    renderAll();
  });

  document.querySelectorAll('.drawer-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const activeCls = ['active', 'bg-surface-container-lowest', 'text-primary', 'shadow-sm'];
      const idleCls = ['text-on-surface-variant', 'hover:text-on-surface'];
      document.querySelectorAll('.drawer-tab').forEach((t) => {
        activeCls.forEach((c) => t.classList.remove(c));
        idleCls.forEach((c) => t.classList.add(c));
      });
      activeCls.forEach((c) => tab.classList.add(c));
      idleCls.forEach((c) => tab.classList.remove(c));

      document.querySelectorAll('.drawer-pane').forEach((p) => {
        p.classList.remove('active');
        p.classList.add('hidden');
      });
      const targetPane = document.getElementById(`drawer-pane-${tab.dataset.drawerTab}`);
      targetPane?.classList.add('active');
      targetPane?.classList.remove('hidden');
    });
  });

  document.getElementById('btn-new-shared-room')?.addEventListener('click', createSharedRoom);
  document.getElementById('btn-join-room')?.addEventListener('click', () => {
    joinSharedRoomByCode(els.joinRoomCode?.value);
  });
  els.joinRoomCode?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      joinSharedRoomByCode(els.joinRoomCode.value);
    }
  });

  els.btnCopyRoomCode?.addEventListener('click', async () => {
    const room = state.sharedRooms.find((r) => r.id === state.activeRoomId);
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.roomCode);
      showToast(`Код ${room.roomCode} скопирован!`);
    } catch {
      showToast(`Код комнаты: ${room.roomCode}`);
    }
  });
  els.btnRotateRoomCode?.addEventListener('click', rotateActiveRoomCode);
  els.btnLeaveRoom?.addEventListener('click', leaveOrDeleteActiveRoom);

  document.querySelectorAll('.close-drawer').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.target).classList.add('hidden'));
  });

  // Card details drawer
  let detailTitleUndoSaved = false;
  let detailNoteUndoSaved = false;
  els.detailTitle.addEventListener('focus', () => { detailTitleUndoSaved = false; });
  els.detailNote.addEventListener('focus', () => { detailNoteUndoSaved = false; });

  els.detailTitle.addEventListener('input', () => {
    const board = getActiveBoard();
    const node = board.nodes.find((n) => n.id === state.selectedNodeId);
    if (!node) return;
    if (!detailTitleUndoSaved) {
      pushUndo();
      detailTitleUndoSaved = true;
    }
    node.title = els.detailTitle.value;
    board.updatedAt = Date.now();
    saveLocal();
    renderNodes(board);
    renderEdges(board);
  });

  els.detailNote.addEventListener('input', () => {
    const board = getActiveBoard();
    const node = board.nodes.find((n) => n.id === state.selectedNodeId);
    if (!node) return;
    if (!detailNoteUndoSaved) {
      pushUndo();
      detailNoteUndoSaved = true;
    }
    node.note = els.detailNote.value;
    board.updatedAt = Date.now();
    saveLocal();
    renderNodes(board);
    renderEdges(board);
  });

  els.detailColors.querySelectorAll('.color-swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      const board = getActiveBoard();
      const node = board.nodes.find((n) => n.id === state.selectedNodeId);
      if (!node) return;
      pushUndo();
      node.color = btn.dataset.color;
      board.updatedAt = Date.now();
      saveLocal();
      openCardDrawer(node.id);
    });
  });

  document.getElementById('btn-detail-add-child')?.addEventListener('click', () => {
    if (state.selectedNodeId) addChildNode(state.selectedNodeId);
  });

  document.getElementById('btn-detail-duplicate')?.addEventListener('click', () => {
    const board = getActiveBoard();
    const src = board?.nodes.find((n) => n.id === state.selectedNodeId);
    if (!board || !src) return;
    pushUndo(board);
    const copy = {
      ...JSON.parse(JSON.stringify(src)),
      id: uid(),
      x: (src.x || 0) + 32,
      y: (src.y || 0) + 32,
    };
    board.nodes.push(copy);
    state.selectedNodeIds = new Set([copy.id]);
    state.selectedNodeId = copy.id;
    saveLocal();
    renderAll();
    openCardDrawer(copy.id);
    showToast('Card duplicated');
  });

  document.getElementById('btn-detail-delete')?.addEventListener('click', () => {
    if (state.selectedNodeId) deleteNodeSubtree(state.selectedNodeId);
  });

  document.getElementById('btn-detail-attach-file')?.addEventListener('click', () => {
    pendingFileTarget = { targetNodeId: state.selectedNodeId };
    els.detailFileInput?.click();
  });

  els.detailFileInput?.addEventListener('change', async () => {
    if (els.detailFileInput.files?.length) {
      const target = pendingFileTarget || { targetNodeId: state.selectedNodeId };
      pendingFileTarget = {};
      await handleIncomingFiles(els.detailFileInput.files, target);
      els.detailFileInput.value = '';
    }
  });

  function submitDetailLink() {
    const raw = els.detailLinkInput?.value || '';
    if (!handleIncomingUrl(raw, { targetNodeId: state.selectedNodeId })) {
      showToast('Введите ссылку с http:// или https://');
      return;
    }
    els.detailLinkInput.value = '';
  }

  document.getElementById('btn-detail-add-link')?.addEventListener('click', submitDetailLink);
  els.detailLinkInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitDetailLink();
    }
  });

  document.getElementById('btn-detail-ai-split')?.addEventListener('click', () => {
    const board = getActiveBoard();
    const node = board.nodes.find((n) => n.id === state.selectedNodeId);
    if (node) {
      document.getElementById('ai-prompt-input').value = node.title;
      updateAiModeBadge();
      els.aiModal.classList.remove('hidden');
    }
  });
  document.getElementById('btn-detail-ai-deepen')?.addEventListener('click', () => {
    if (state.selectedNodeId) runAIDeepenNode(state.selectedNodeId);
  });
  document.getElementById('btn-detail-ai-explain')?.addEventListener('click', () => {
    if (state.selectedNodeId) runAIExpandNote(state.selectedNodeId);
  });
  document.getElementById('btn-detail-ai-critic')?.addEventListener('click', () => {
    if (state.selectedNodeId) runAICriticOnNode(state.selectedNodeId);
  });

  // Contextual 1-Click Node AI Bar
  els.nodeAiBar?.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.getElementById('btn-ai-bar-deepen')?.addEventListener('click', () => {
    if (state.selectedNodeId) runAIDeepenNode(state.selectedNodeId);
  });
  document.getElementById('btn-ai-bar-explain')?.addEventListener('click', () => {
    if (state.selectedNodeId) runAIExpandNote(state.selectedNodeId);
  });
  document.getElementById('btn-ai-bar-critic')?.addEventListener('click', () => {
    if (state.selectedNodeId) runAICriticOnNode(state.selectedNodeId);
  });
  document.getElementById('btn-ai-bar-ask-toggle')?.addEventListener('click', openAiChatDrawer);
  els.btnAiAskMode?.addEventListener('click', () => {
    const next = els.btnAiAskMode.dataset.mode === 'branches' ? 'note' : 'branches';
    els.btnAiAskMode.dataset.mode = next;
    els.btnAiAskMode.textContent = next === 'branches' ? 'Ветками' : 'В заметку';
  });
  const submitNodeAsk = () => {
    const q = els.nodeAiAskInput?.value.trim() || '';
    if (!q || !state.selectedNodeId) return;
    const mode = els.btnAiAskMode?.dataset.mode || 'branches';
    els.nodeAiAskInput.value = '';
    els.nodeAiAskRow?.classList.add('hidden');
    runAIAskOnNode(state.selectedNodeId, q, mode);
  };
  document.getElementById('btn-ai-ask-send')?.addEventListener('click', submitNodeAsk);
  els.nodeAiAskInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitNodeAsk();
    } else if (!ctrl && code === 'KeyV') {
      e.preventDefault();
      setToolMode('select');
    } else if (!ctrl && code === 'KeyH') {
      e.preventDefault();
      setToolMode('pan');
    } else if (!ctrl && code === 'KeyK') {
      e.preventDefault();
      toggleAiPopover();
    } else if (e.key === 'Escape') {
      const aiPop = document.getElementById('ai-assist-popover');
      if (aiPop && !aiPop.classList.contains('hidden')) {
        aiPop.classList.add('hidden');
        return;
      }
      els.nodeAiAskRow?.classList.add('hidden');
    }
  });

  // Modals
  document.getElementById('btn-auth')?.addEventListener('click', () => {
    updateAuthUI();
    els.authModal.classList.remove('hidden');
    if (!state.user) renderGoogleSignInButton();
  });
  document.getElementById('btn-login')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const statusEl = document.getElementById('auth-status');
    if (!state.supabase) {
      statusEl.textContent = 'Сначала укажите Supabase URL и Anon Key в Настройках (⚙).';
      statusEl.classList.remove('hidden');
      return;
    }
    statusEl.textContent = 'Входим...';
    statusEl.classList.remove('hidden');
    const { error } = await state.supabase.auth.signInWithPassword({ email, password });
    if (error) {
      statusEl.textContent = error.message;
    } else {
      statusEl.classList.add('hidden');
      els.authModal.classList.add('hidden');
      showToast('Вы вошли в аккаунт');
    }
  });
  document.getElementById('btn-signup')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const statusEl = document.getElementById('auth-status');
    if (!state.supabase) {
      statusEl.textContent = 'Сначала укажите Supabase URL и Anon Key в Настройках (⚙).';
      statusEl.classList.remove('hidden');
      return;
    }
    statusEl.textContent = 'Регистрация...';
    statusEl.classList.remove('hidden');
    const { data, error } = await state.supabase.auth.signUp({ email, password });
    if (error) {
      statusEl.textContent = error.message;
    } else if (data.user && !data.session) {
      statusEl.textContent = 'Проверьте почту для подтверждения (или отключите Confirm Email в Supabase).';
    } else {
      statusEl.classList.add('hidden');
      els.authModal.classList.add('hidden');
      showToast('Аккаунт создан!');
    }
  });
  document.getElementById('btn-sync-now')?.addEventListener('click', async () => {
    await pushToCloud();
    showToast('Синхронизировано');
  });
  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    clearTimeout(state.syncTimer);
    clearTimeout(state.roomSyncTimer);
    if (state.realtimeChannel && state.supabase) {
      await state.supabase.removeChannel(state.realtimeChannel);
      state.realtimeChannel = null;
    }
    if (state.roomRealtimeChannel && state.supabase) {
      await state.supabase.removeChannel(state.roomRealtimeChannel);
      state.roomRealtimeChannel = null;
    }
    if (state.supabase) await state.supabase.auth.signOut();
    localStorage.removeItem(STORAGE_KEY);
    const def = createDefaultData();
    state.boards = def.boards;
    state.activeBoardId = def.activeBoardId;
    state.activeMode = 'personal';
    state.activeRoomId = null;
    state.sharedRooms = [];
    state.roomKeys = {};
    state.settings.aiKey = '';
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    updateAiModeBadge();
    for (const blobUrl of decryptedBlobUrls.values()) {
      try { URL.revokeObjectURL(blobUrl); } catch {}
    }
    decryptedBlobUrls.clear();
    state.selectedNodeId = null;
    state.selectedNodeIds.clear();
    state.undoStack = [];
    state.clipboard = [];
    els.cardDrawer.classList.add('hidden');
    els.boardsDrawer.classList.add('hidden');
    els.authModal.classList.add('hidden');
    renderAll();
    showToast('Вы вышли из аккаунта');
  });

  document.getElementById('offscreen-radar-flag')?.addEventListener('click', fitBoardToViewport);

  let aiPopoverMode = 'map';
  let aiClarifyPendingTopic = '';
  let aiClarifyAnswers = {};

  function showAiPopoverStep(step) {
    document.getElementById('ai-prompt-step')?.classList.toggle('hidden', step !== 'prompt');
    document.getElementById('ai-clarify-step')?.classList.toggle('hidden', step !== 'clarify');
  }

  function switchAiDrawerTab(tab = 'chat') {
    const isMap = tab === 'map';
    document.getElementById('ai-chat-pane')?.classList.toggle('hidden', isMap);
    document.getElementById('ai-map-pane')?.classList.toggle('hidden', !isMap);
    document.getElementById('btn-ai-chat-clear')?.classList.toggle('hidden', isMap);
    document.querySelectorAll('.ai-drawer-tab').forEach((b) => {
      const active = b.dataset.aiTab === tab;
      b.classList.toggle('bg-primary', active);
      b.classList.toggle('text-on-primary', active);
      b.classList.toggle('font-semibold', active);
      b.classList.toggle('text-on-surface-variant', !active);
      b.classList.toggle('font-medium', !active);
    });
    if (isMap) {
      showAiPopoverStep('prompt');
      setTimeout(() => document.getElementById('ai-popover-input')?.focus(), 40);
    } else {
      setTimeout(() => els.aiChatInput?.focus(), 40);
    }
  }

  document.querySelectorAll('.ai-drawer-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchAiDrawerTab(btn.dataset.aiTab || 'chat'));
  });

  function toggleAiPopover(force = null) {
    if (!els.aiChatDrawer) return;
    const willOpen = force === null ? els.aiChatDrawer.classList.contains('hidden') : Boolean(force);
    if (willOpen) {
      state.aiChatScope = 'board';
      openAiChatDrawer();
      switchAiDrawerTab('chat');
    } else {
      els.aiChatDrawer.classList.add('hidden');
    }
  }

  document.getElementById('btn-ai')?.addEventListener('click', () => toggleAiPopover());
  document.getElementById('ai-close-btn')?.addEventListener('click', () => toggleAiPopover(false));
  document.getElementById('ai-api-toggle')?.addEventListener('click', () => {
    document.getElementById('ai-api-settings')?.classList.toggle('hidden');
  });
  document.querySelectorAll('.settings-ai-provider-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.aiProvider = btn.dataset.aiProvider || 'gemini';
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
      renderSettingsAiProviderGuide();
    });
  });

  document.getElementById('ai-api-save-btn')?.addEventListener('click', () => {
    const val = (document.getElementById('ai-api-key-input')?.value || '').trim();
    state.settings.aiKey = val;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    updateAiModeBadge?.();
    document.getElementById('ai-api-settings')?.classList.add('hidden');
    showToast(val ? 'API key saved' : 'API key cleared');
  });
  // Universal voice input for all text inputs/textareas with [data-voice-target]
  let activeVoiceRec = null;
  let activeVoiceBtn = null;
  document.querySelectorAll('.voice-mic-btn[data-voice-target]').forEach((micBtn) => {
    micBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetEl = document.getElementById(micBtn.dataset.voiceTarget);
      if (!targetEl) return;
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        showToast(getLang() === 'ru' ? 'Голосовой ввод не поддерживается в этом браузере' : 'Voice input is not supported in this browser');
        return;
      }
      if (activeVoiceRec && activeVoiceBtn === micBtn) {
        activeVoiceRec.stop();
        return;
      }
      if (activeVoiceRec) {
        try { activeVoiceRec.stop(); } catch {}
      }
      const rec = new SR();
      rec.lang = getLang() === 'ru' ? 'ru-RU' : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeVoiceRec = rec;
      activeVoiceBtn = micBtn;
      micBtn.classList.add('is-listening');
      rec.onresult = (ev) => {
        const transcript = (ev.results?.[0]?.[0]?.transcript || '').trim();
        if (!transcript) return;
        const cur = targetEl.value || '';
        targetEl.value = cur ? `${cur.trimEnd()} ${transcript}` : transcript;
        targetEl.dispatchEvent(new Event('input', { bubbles: true }));
        targetEl.focus();
      };
      rec.onerror = () => {
        micBtn.classList.remove('is-listening');
        activeVoiceRec = null;
        activeVoiceBtn = null;
      };
      rec.onend = () => {
        micBtn.classList.remove('is-listening');
        if (activeVoiceBtn === micBtn) {
          activeVoiceRec = null;
          activeVoiceBtn = null;
        }
      };
      rec.start();
    });
  });

  document.querySelectorAll('#ai-assist-popover .ai-chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#ai-assist-popover .ai-chip-btn').forEach((c) => {
        c.classList.remove('active', 'bg-primary/10', 'text-primary', 'border-primary/30');
        c.classList.add('bg-surface-container-low', 'text-on-surface-variant', 'border-outline-variant/60');
      });
      chip.classList.add('active', 'bg-primary/10', 'text-primary', 'border-primary/30');
      chip.classList.remove('bg-surface-container-low', 'text-on-surface-variant', 'border-outline-variant/60');
      aiPopoverMode = chip.dataset.aiMode || 'map';
      if (aiPopoverMode === 'chat') {
        const txt = (document.getElementById('ai-popover-input')?.value || '').trim();
        toggleAiPopover(false);
        openAiChatDrawer();
        if (txt) {
          document.getElementById('ai-popover-input').value = '';
          sendAiChatMessage(txt);
        }
      }
    });
  });

  let aiClarifyList = [];
  let aiClarifyStepIdx = 0;

  function renderClarifyQuestions(questions = aiClarifyList) {
    const container = document.getElementById('ai-clarify-questions');
    if (!container) return;
    if (questions !== aiClarifyList) {
      aiClarifyList = questions.slice(0, 4);
      aiClarifyStepIdx = 0;
      aiClarifyAnswers = {};
    }
    container.innerHTML = '';
    const isRu = getLang() === 'ru';
    const total = aiClarifyList.length;
    if (!total) return;
    if (aiClarifyStepIdx >= total) aiClarifyStepIdx = total - 1;
    if (aiClarifyStepIdx < 0) aiClarifyStepIdx = 0;

    const q = aiClarifyList[aiClarifyStepIdx];
    const qKey = q.q || q.question || `Question ${aiClarifyStepIdx + 1}`;
    const wrap = document.createElement('div');
    wrap.className = 'ai-wizard-card';

    const head = document.createElement('div');
    head.className = 'ai-wizard-head';
    const stepLbl = document.createElement('span');
    stepLbl.className = 'ai-wizard-step-label';
    stepLbl.textContent = isRu ? `Вопрос ${aiClarifyStepIdx + 1} из ${total}` : `Question ${aiClarifyStepIdx + 1} of ${total}`;
    head.appendChild(stepLbl);

    const dots = document.createElement('div');
    dots.className = 'ai-wizard-dots';
    for (let d = 0; d < total; d++) {
      const dot = document.createElement('span');
      dot.className = `ai-wizard-dot${d === aiClarifyStepIdx ? ' is-active' : d < aiClarifyStepIdx ? ' is-done' : ''}`;
      dots.appendChild(dot);
    }
    head.appendChild(dots);
    wrap.appendChild(head);

    const title = document.createElement('div');
    title.className = 'ai-wizard-q';
    title.textContent = qKey;
    wrap.appendChild(title);

    const list = document.createElement('div');
    list.className = 'ai-wizard-opts';
    const opts = (q.options || []).slice(0, 4);
    const curAns = aiClarifyAnswers[qKey] || '';

    opts.forEach((opt, optIdx) => {
      const rowBtn = document.createElement('button');
      rowBtn.type = 'button';
      rowBtn.className = `ai-wizard-opt${curAns === opt ? ' is-selected' : ''}`;
      rowBtn.innerHTML = `
        <span class="flex items-center gap-2 min-w-0">
          <span class="ai-wizard-num">${optIdx + 1}</span>
          <span class="break-words">${escapeHtml(opt)}</span>
        </span>
        ${optIdx === 0 ? `<span class="ai-wizard-rec">${isRu ? 'Рекомендуется' : 'Recommended'}</span>` : ''}
      `;
      rowBtn.addEventListener('click', () => {
        aiClarifyAnswers[qKey] = opt;
        renderClarifyQuestions();
      });
      list.appendChild(rowBtn);
    });

    const isPreset = opts.includes(curAns);
    const otherInput = document.createElement('input');
    otherInput.type = 'text';
    otherInput.className = 'ai-wizard-other';
    otherInput.placeholder = isRu ? 'Свой вариант...' : 'Other...';
    otherInput.value = !isPreset ? curAns : '';
    otherInput.addEventListener('input', () => {
      const val = otherInput.value.trim();
      if (val) {
        aiClarifyAnswers[qKey] = val;
        list.querySelectorAll('.ai-wizard-opt').forEach((el) => el.classList.remove('is-selected'));
      } else if (!isPreset) {
        delete aiClarifyAnswers[qKey];
      }
    });
    list.appendChild(otherInput);
    wrap.appendChild(list);
    container.appendChild(wrap);

    const backBtn = document.getElementById('ai-clarify-back-btn');
    const buildBtnSpan = document.querySelector('#ai-clarify-build-btn span:last-child');
    if (backBtn) backBtn.textContent = isRu ? '← Назад' : '← Back';
    if (buildBtnSpan) {
      const isLast = aiClarifyStepIdx + 1 >= total;
      buildBtnSpan.textContent = isLast
        ? (isRu ? 'Создать ветки' : 'Build branches')
        : (isRu ? 'Далее →' : 'Next →');
    }
  }

  async function executeMapBuild(finalTopic, answersObj = null) {
    const btn = document.getElementById('ai-clarify-build-btn') || document.getElementById('ai-popover-generate-btn');
    const origHtml = btn?.innerHTML;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Building...';
    }
    try {
      let fullPrompt = finalTopic;
      if (answersObj && Object.keys(answersObj).length) {
        const details = Object.entries(answersObj).map(([k, v]) => `${k}: ${v}`).join('; ');
        fullPrompt = `${finalTopic}\nУточнения пользователя: ${details}`;
      }
      const reply = await callAIForBreakdown(fullPrompt);
      pushUndo();
      const count = insertIndentedListAsBranches(reply, state.selectedNodeId, null, finalTopic);
      toggleAiPopover(false);
      showToast(count ? `Added ${count} cards` : 'Could not build branches');
    } catch (err) {
      showToast(err.message || 'AI error');
    } finally {
      if (btn && origHtml) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  }

  async function runAiPopoverGenerate() {
    const input = document.getElementById('ai-popover-input');
    const text = (input?.value || '').trim();
    if (!text) {
      showToast(getLang() === 'ru' ? 'Опишите задачу или вставьте текст' : 'Describe a task or paste text');
      input?.focus();
      return;
    }
    aiClarifyPendingTopic = text;
    const genBtn = document.getElementById('ai-popover-generate-btn');
    const genLabel = document.getElementById('ai-popover-gen-label');
    if (genBtn) genBtn.disabled = true;
    if (genLabel) genLabel.textContent = 'Thinking...';
    try {
      const clarifyPrompt = 'Задай 2 коротких уточняющих вопроса (до 8 слов каждый) перед тем как составить mind-map по задаче. Для каждого вопроса предложи 2–3 коротких варианта ответа (1–3 слова). Ответь СТРОГО валидным JSON массивом без markdown: [{"q":"...","options":["...","..."]}] на языке запроса пользователя.';
      const raw = await callAIForBreakdown(text, clarifyPrompt);
      const cleaned = raw.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
      const match = cleaned.match(/\[[\s\S]*\]/);
      const questions = match ? JSON.parse(match[0]) : null;
      if (Array.isArray(questions) && questions.length) {
        renderClarifyQuestions(questions);
        showAiPopoverStep('clarify');
        return;
      }
    } catch {
      // Fallback to direct build if clarifying parse fails
    } finally {
      if (genBtn) genBtn.disabled = false;
      if (genLabel) genLabel.textContent = 'Generate';
    }
    await executeMapBuild(text, null);
  }

  document.getElementById('ai-clarify-back-btn')?.addEventListener('click', () => {
    if (aiClarifyStepIdx > 0) {
      aiClarifyStepIdx--;
      renderClarifyQuestions();
    } else {
      showAiPopoverStep('prompt');
    }
  });
  document.getElementById('ai-clarify-skip-btn')?.addEventListener('click', () => executeMapBuild(aiClarifyPendingTopic, null));
  document.getElementById('ai-clarify-build-btn')?.addEventListener('click', () => {
    if (aiClarifyStepIdx + 1 < aiClarifyList.length) {
      aiClarifyStepIdx++;
      renderClarifyQuestions();
    } else {
      executeMapBuild(aiClarifyPendingTopic, aiClarifyAnswers);
    }
  });

  document.getElementById('ai-popover-generate-btn')?.addEventListener('click', runAiPopoverGenerate);
  document.getElementById('ai-popover-input')?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runAiPopoverGenerate();
    }
  });
  document.getElementById('btn-ai-chat-expand')?.addEventListener('click', () => {
    const expanded = els.aiChatDrawer?.classList.toggle('is-expanded');
    const icon = document.getElementById('ai-chat-expand-icon');
    if (icon) icon.textContent = expanded ? 'close_fullscreen' : 'open_in_full';
  });
  document.getElementById('btn-ai-chat-clear')?.addEventListener('click', () => {
    const board = getActiveBoard();
    if (!board) return;
    board.aiChat = [];
    board.updatedAt = Date.now();
    saveLocal();
    renderAiChatMessages();
    showToast('История чата очищена');
  });
  document.getElementById('btn-ai-chat-send')?.addEventListener('click', () => sendAiChatMessage());
  els.aiChatInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendAiChatMessage();
    }
  });
  document.getElementById('btn-ai-chat-voice')?.addEventListener('click', () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Голосовой ввод поддерживается в Chrome, Edge и Android');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'ru-RU';
    rec.interimResults = true;
    const btn = document.getElementById('btn-ai-chat-voice');
    btn?.classList.add('listening');
    rec.onresult = (ev) => {
      let txt = '';
      for (let i = 0; i < ev.results.length; i++) txt += ev.results[i][0].transcript;
      if (els.aiChatInput) els.aiChatInput.value = txt.trim();
    };
    rec.onend = () => btn?.classList.remove('listening');
    rec.onerror = () => btn?.classList.remove('listening');
    try { rec.start(); } catch { btn?.classList.remove('listening'); }
  });
  els.aiChatChips?.querySelectorAll('.ai-chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      const kind = chip.dataset.chip;
      if (kind === 'plan') {
        sendAiChatMessage('Предложи пошаговый план по текущей теме без воды');
      } else if (kind === 'summary') {
        if (els.aiChatInput) {
          els.aiChatInput.value = 'Сделай краткий конспект и выдели главное: ';
          els.aiChatInput.focus();
        }
      } else if (kind === 'risks') {
        sendAiChatMessage('Найди 3–5 главных рисков и слабых мест в текущей схеме');
      }
    });
  });
  document.getElementById('btn-settings')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-open-settings-from-ai')?.addEventListener('click', () => {
    syncAiKeyForm();
    switchAiTab('ai-keys');
  });

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => document.getElementById(el.dataset.close).classList.add('hidden'));
  });

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  document.getElementById('btn-ai-generate')?.addEventListener('click', async () => {
    const prompt = document.getElementById('ai-prompt-input').value.trim();
    const statusEl = document.getElementById('ai-direct-status');
    if (!prompt) return;
    statusEl.textContent = 'ИИ думает...';
    statusEl.classList.remove('hidden');
    try {
      const reply = await callAIForBreakdown(prompt);
      const count = insertIndentedListAsBranches(reply, state.selectedNodeId, null, prompt);
      statusEl.classList.add('hidden');
      els.aiModal.classList.add('hidden');
      showToast(`Добавлено карточек: ${count}`);
    } catch (err) {
      statusEl.textContent = err.message;
    }
  });

  document.getElementById('btn-copy-gemini-open')?.addEventListener('click', async () => {
    const board = getActiveBoard();
    const selected = board.nodes.find((n) => n.id === state.selectedNodeId);
    const topic = selected ? selected.title : board.title;
    const cmd = `Разбей задачу «${topic}» на логическую цепочку шагов. Ответь ТОЛЬКО списком с отступами (2 пробела на уровень) без лишних объяснений.`;
    await navigator.clipboard.writeText(cmd);
    showToast('Команда скопирована! Открываю Gemini...');
    window.open('https://gemini.google.com/app', '_blank', 'noopener');
  });

  document.getElementById('btn-copy-chatgpt-prompt')?.addEventListener('click', async () => {
    const board = getActiveBoard();
    const selected = board.nodes.find((n) => n.id === state.selectedNodeId);
    const topic = selected ? selected.title : board.title;
    const cmd = `Разбей задачу «${topic}» на логическую цепочку шагов. Ответь ТОЛЬКО списком с отступами (2 пробела на уровень) без лишних объяснений.`;
    await navigator.clipboard.writeText(cmd);
    showToast('Команда скопирована! Открываю ChatGPT...');
    window.open('https://chatgpt.com/', '_blank', 'noopener');
  });

  document.getElementById('btn-parse-chatgpt')?.addEventListener('click', () => {
    const txt = document.getElementById('chatgpt-paste-input').value.trim();
    if (!txt) return;
    const count = insertIndentedListAsBranches(txt, state.selectedNodeId);
    els.aiModal.classList.add('hidden');
    document.getElementById('chatgpt-paste-input').value = '';
    showToast(`Создано веток: ${count}`);
  });

  document.querySelectorAll('.provider-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.aiProvider = btn.dataset.provider || 'gemini';
      document.querySelectorAll('.provider-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.provider === state.settings.aiProvider);
      });
    });
  });

  document.getElementById('btn-save-settings')?.addEventListener('click', () => {
    state.settings.aiKey = document.getElementById('setting-ai-key').value.trim();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    if (state.supabase && state.user) {
      scheduleCloudPush();
    }
    updateAiModeBadge();
    switchAiTab('ai-direct');
    showToast('Ключ AI сохранён');
  });
}

function switchAiTab(tabName) {
  document.querySelectorAll('#ai-modal .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('#ai-modal .tab-pane').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
}

function syncAiKeyForm() {
  document.querySelectorAll('.provider-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.provider === (state.settings.aiProvider || 'gemini'));
  });
  const keyEl = document.getElementById('setting-ai-key');
  if (keyEl) keyEl.value = state.settings.aiKey || '';
}

function openSettingsModal() {
  applyTheme();
  els.settingsModal.classList.remove('hidden');
}

// --- Init ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
loadLocal();
pruneExpiredTrash();
updateTrashBadge();
applyTheme();
bindEvents();
renderAll();
initSupabase();
