const STORAGE_KEY = 'mindflow_data_v1';
const SETTINGS_KEY = 'mindflow_settings_v1';
const DEFAULT_SB_URL = 'https://pmctgzytlhubltqfnvju.supabase.co';
const DEFAULT_SB_KEY = 'sb_publishable_5INgJW8rc0LQHFdewKmyMA_w9yq2I9k';

const state = {
  boards: [],
  activeBoardId: null,
  selectedNodeId: null,
  view: { x: 120, y: 120, scale: 1 },
  settings: {
    theme: 'dark',
    aiProvider: 'gemini',
    aiKey: '',
    sbUrl: DEFAULT_SB_URL,
    sbKey: DEFAULT_SB_KEY,
  },
  supabase: null,
  user: null,
  syncTimer: null,
  realtimeChannel: null,
  undoStack: [],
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
  toast: document.getElementById('toast'),
};

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => els.toast.classList.add('hidden'), 2600);
}

function getActiveBoard() {
  return state.boards.find((b) => b.id === state.activeBoardId) || state.boards[0];
}

function createDefaultData() {
  const rootId = uid();
  const c1 = uid();
  const c2 = uid();
  return {
    activeBoardId: 'default-board',
    boards: [
      {
        id: 'default-board',
        title: 'Сделать карточки для Яндекса',
        updatedAt: Date.now(),
        nodes: [
          { id: rootId, parentId: null, title: 'Сделать карточки для Яндекса', note: 'Главная цель — нажми + на карточке, чтобы добавить ветку', done: false, color: 'indigo', x: 80, y: 180 },
          { id: c1, parentId: rootId, title: 'Подготовить фото товара', note: 'Светлый фон и 3 ракурса', done: true, color: 'emerald', x: 400, y: 90 },
          { id: c2, parentId: rootId, title: 'Написать продающее описание', note: 'Короткие буллиты с пользой', done: false, color: 'default', x: 400, y: 270 },
        ],
      },
    ],
  };
}

function loadLocal() {
  try {
    const rawSettings = localStorage.getItem(SETTINGS_KEY);
    if (rawSettings) Object.assign(state.settings, JSON.parse(rawSettings));
    const rawData = localStorage.getItem(STORAGE_KEY);
    if (rawData) {
      const parsed = JSON.parse(rawData);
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
  const payload = { boards: state.boards, activeBoardId: state.activeBoardId };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  if (!skipCloud && state.supabase && state.user) {
    scheduleCloudPush();
  }
}

function pushUndo() {
  state.undoStack.push(JSON.stringify({ boards: state.boards, activeBoardId: state.activeBoardId }));
  if (state.undoStack.length > 30) state.undoStack.shift();
}

function undo() {
  if (!state.undoStack.length) {
    showToast('Нечего отменять');
    return;
  }
  const prev = JSON.parse(state.undoStack.pop());
  state.boards = prev.boards;
  state.activeBoardId = prev.activeBoardId;
  state.selectedNodeId = null;
  els.cardDrawer.classList.add('hidden');
  saveLocal();
  renderAll();
  showToast('Действие отменено');
}

function autoLayoutBoard() {
  const board = getActiveBoard();
  if (!board || !board.nodes.length) return;
  pushUndo();

  const childrenMap = new Map();
  const nodeIds = new Set(board.nodes.map((n) => n.id));
  for (const n of board.nodes) {
    if (n.parentId && nodeIds.has(n.parentId)) {
      if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
      childrenMap.get(n.parentId).push(n);
    }
  }

  const roots = board.nodes.filter((n) => !n.parentId || !nodeIds.has(n.parentId));
  const dx = 310;
  const dy = 125;

  function countLeaves(node) {
    const kids = childrenMap.get(node.id) || [];
    if (!kids.length) return 1;
    return kids.reduce((acc, k) => acc + countLeaves(k), 0);
  }

  function layoutTree(node, x, yStart) {
    const kids = childrenMap.get(node.id) || [];
    const totalLeaves = countLeaves(node);
    const height = totalLeaves * dy;
    node.x = x;
    node.y = Math.round(yStart + height / 2 - 45);

    let curY = yStart;
    for (const k of kids) {
      const kLeaves = countLeaves(k);
      layoutTree(k, x + dx, curY);
      curY += kLeaves * dy;
    }
    return height;
  }

  let startY = 80;
  for (const r of roots) {
    const h = layoutTree(r, 80, startY);
    startY += h + 60;
  }

  board.updatedAt = Date.now();
  state.view = { x: 40, y: 70, scale: 1 };
  saveLocal();
  renderAll();
  showToast('Схема выровнена');
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme);
}

// --- Rendering ---
function renderAll() {
  const board = getActiveBoard();
  if (!board) return;
  els.boardTitle.value = board.title;
  renderTransform();
  renderNodes(board);
  renderEdges(board);
  renderBoardsList();
}

function renderTransform() {
  const { x, y, scale } = state.view;
  els.world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  els.zoomLabel.textContent = `${Math.round(scale * 100)}%`;
}

function renderNodes(board) {
  els.nodesLayer.innerHTML = '';
  const childrenMap = new Map();
  for (const n of board.nodes) {
    if (n.parentId) {
      if (!childrenMap.has(n.parentId)) childrenMap.set(n.parentId, []);
      childrenMap.get(n.parentId).push(n);
    }
  }

  for (const node of board.nodes) {
    const card = document.createElement('div');
    card.className = 'node-card' + (node.done ? ' done' : '') + (node.id === state.selectedNodeId ? ' selected' : '');
    card.dataset.id = node.id;
    card.dataset.color = node.color || 'default';
    card.style.left = `${node.x}px`;
    card.style.top = `${node.y}px`;

    const kids = childrenMap.get(node.id) || [];
    const doneKids = kids.filter((k) => k.done).length;
    const progressHtml = kids.length ? `<span class="node-progress">${doneKids}/${kids.length}</span>` : '';

    card.innerHTML = `
      <div class="node-main">
        <button class="node-check" title="Отметить выполненным">
          ${node.done ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
        </button>
        <div class="node-content">
          <div class="node-title">${escapeHtml(node.title || 'Без названия')}</div>
          ${node.note ? `<div class="node-note-preview">${escapeHtml(node.note)}</div>` : ''}
        </div>
      </div>
      <div class="node-footer">
        ${progressHtml}
        <div class="node-actions">
          <button class="node-btn edit-node" title="Открыть заметку и настройки">✎</button>
          <button class="node-btn add-child" title="Добавить ветку линией">+ Ветка</button>
        </div>
      </div>
    `;

    // 1-click checkbox
    card.querySelector('.node-check').addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.node-check').addEventListener('click', (e) => {
      e.stopPropagation();
      pushUndo();
      node.done = !node.done;
      board.updatedAt = Date.now();
      saveLocal();
      renderNodes(board);
      renderEdges(board);
    });

    // Add child branch
    card.querySelector('.add-child').addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.add-child').addEventListener('click', (e) => {
      e.stopPropagation();
      addChildNode(node.id);
    });

    // Open details drawer
    card.querySelector('.edit-node').addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.edit-node').addEventListener('click', (e) => {
      e.stopPropagation();
      openCardDrawer(node.id);
    });

    // Drag card (mouse + touch)
    setupCardDrag(card, node, board);
    els.nodesLayer.appendChild(card);
  }
}

function renderEdges(board) {
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const paths = [];
  const offset = 5000;

  for (const node of board.nodes) {
    if (!node.parentId) continue;
    const parent = nodeMap.get(node.parentId);
    if (!parent) continue;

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

    const d = `M ${x1 + offset} ${y1 + offset} C ${cx1 + offset} ${cy1 + offset}, ${cx2 + offset} ${cy2 + offset}, ${x2 + offset} ${y2 + offset}`;
    paths.push(`<path class="edge-path ${node.done ? 'done' : ''}" d="${d}" />`);
  }
  els.edgesLayer.innerHTML = paths.join('');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// --- Card Drag & Canvas Pan/Zoom ---
function setupCardDrag(card, node, board) {
  let startX = 0;
  let startY = 0;
  let origX = 0;
  let origY = 0;
  let dragging = false;
  let moved = false;

  card.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    dragging = true;
    moved = false;
    startX = e.clientX;
    startY = e.clientY;
    origX = node.x;
    origY = node.y;
    card.setPointerCapture(e.pointerId);
    state.selectedNodeId = node.id;
  });

  card.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = (e.clientX - startX) / state.view.scale;
    const dy = (e.clientY - startY) / state.view.scale;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    node.x = Math.round(origX + dx);
    node.y = Math.round(origY + dy);
    card.style.left = `${node.x}px`;
    card.style.top = `${node.y}px`;
    renderEdges(board);
  });

  card.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    card.releasePointerCapture(e.pointerId);
    if (moved) {
      const movedX = node.x;
      const movedY = node.y;
      node.x = origX;
      node.y = origY;
      pushUndo();
      node.x = movedX;
      node.y = movedY;
      board.updatedAt = Date.now();
      saveLocal();
    } else {
      renderNodes(board);
    }
  });

  card.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    openCardDrawer(node.id);
  });
}

function setupViewportPanZoom() {
  let panning = false;
  let startX = 0;
  let startY = 0;
  let origX = 0;
  let origY = 0;

  els.viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.node-card')) return;
    panning = true;
    els.viewport.classList.add('panning');
    startX = e.clientX;
    startY = e.clientY;
    origX = state.view.x;
    origY = state.view.y;
    els.viewport.setPointerCapture(e.pointerId);
  });

  els.viewport.addEventListener('pointermove', (e) => {
    if (!panning) return;
    state.view.x = origX + (e.clientX - startX);
    state.view.y = origY + (e.clientY - startY);
    renderTransform();
  });

  els.viewport.addEventListener('pointerup', (e) => {
    if (!panning) return;
    panning = false;
    els.viewport.classList.remove('panning');
    els.viewport.releasePointerCapture(e.pointerId);
  });

  els.viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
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

// --- Node & Board CRUD ---
function addRootNode() {
  pushUndo();
  const board = getActiveBoard();
  const rect = els.viewport.getBoundingClientRect();
  const x = Math.round((rect.width / 2 - state.view.x) / state.view.scale - 110);
  const y = Math.round((rect.height / 2 - state.view.y) / state.view.scale - 45);
  const node = { id: uid(), parentId: null, title: 'Новая задача', note: '', done: false, color: 'default', x, y };
  board.nodes.push(node);
  board.updatedAt = Date.now();
  state.selectedNodeId = node.id;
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
  const yOffset = (siblings.length % 2 === 0 ? 1 : -1) * Math.ceil(siblings.length / 2) * 120 + (siblings.length === 0 ? 0 : 0);
  const node = {
    id: uid(),
    parentId,
    title,
    note: '',
    done: false,
    color: 'default',
    x: parent.x + 310,
    y: parent.y + (siblings.length * 115) - (siblings.length > 0 ? 40 : 0) + (yOffset * 0),
  };
  board.nodes.push(node);
  board.updatedAt = Date.now();
  state.selectedNodeId = node.id;
  saveLocal();
  renderAll();
  if (!skipDrawer) openCardDrawer(node.id);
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
  board.nodes = board.nodes.filter((n) => !toDelete.has(n.id));
  board.updatedAt = Date.now();
  if (toDelete.has(state.selectedNodeId)) {
    state.selectedNodeId = null;
    els.cardDrawer.classList.add('hidden');
  }
  saveLocal();
  renderAll();
}

function openCardDrawer(nodeId) {
  const board = getActiveBoard();
  const node = board.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  state.selectedNodeId = nodeId;
  els.detailTitle.value = node.title;
  els.detailNote.value = node.note || '';
  els.detailColors.querySelectorAll('.color-swatch').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.color === (node.color || 'default'));
  });
  els.cardDrawer.classList.remove('hidden');
  renderNodes(board);
}

function renderBoardsList() {
  els.boardsList.innerHTML = '';
  for (const b of state.boards) {
    const item = document.createElement('div');
    item.className = 'board-item' + (b.id === state.activeBoardId ? ' active' : '');
    item.innerHTML = `<span>${escapeHtml(b.title)}</span><small style="color:var(--text-muted)">${b.nodes.length}</small>`;
    item.addEventListener('click', () => {
      state.activeBoardId = b.id;
      state.selectedNodeId = null;
      els.cardDrawer.classList.add('hidden');
      els.boardsDrawer.classList.add('hidden');
      saveLocal();
      renderAll();
    });
    els.boardsList.appendChild(item);
  }
}

// --- AI Integration (Gemini Key Pool / OpenRouter / Supabase Proxy / ChatGPT+Gemini Bridge) ---
function parseAiKeys(raw) {
  return String(raw || '')
    .split(/[\n,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

function updateAiModeBadge() {
  const textEl = document.getElementById('ai-mode-text');
  if (!textEl) return;
  const keys = parseAiKeys(state.settings.aiKey);
  if (keys.length) {
    const providerName = state.settings.aiProvider === 'gemini' ? 'Gemini' : 'OpenRouter';
    textEl.textContent = `Активен: Ваш ключ ${providerName}` + (keys.length > 1 ? ` (пул: ${keys.length} шт.)` : '');
  } else if (state.supabase) {
    textEl.textContent = 'Активен: Общий бесплатный Gemini (сервер)';
  } else {
    textEl.textContent = 'Ключ не задан — добавьте ключ или используйте вкладку подписки';
  }
}

async function callAIForBreakdown(promptText) {
  const { aiProvider, aiKey } = state.settings;
  const keys = parseAiKeys(aiKey);

  const sysPrompt = 'Ты помощник по планированию. Разбей задачу пользователя на логическую иерархию шагов. Ответь ТОЛЬКО списком с отступами (2 пробела на уровень) без лишних вводных слов. Пример:\nГлавный шаг 1\n  Подшаг 1.1\n  Подшаг 1.2\nГлавный шаг 2';

  if (keys.length) {
    let lastError = null;
    for (const key of keys) {
      try {
        if (aiProvider === 'gemini') {
          const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: `${sysPrompt}\n\nЗадача: ${promptText}` }] }],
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
          const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${key}`,
            },
            body: JSON.stringify({
              model: 'meta-llama/llama-3.3-70b-instruct:free',
              messages: [
                { role: 'system', content: sysPrompt },
                { role: 'user', content: promptText },
              ],
            }),
          });
          if (res.status === 429 || res.status === 402) {
            lastError = new Error(`Лимит на ключе OpenRouter (${res.status})`);
            continue;
          }
          if (!res.ok) throw new Error(`Ошибка OpenRouter (${res.status}). Проверьте ключ.`);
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
    const { data, error } = await state.supabase.functions.invoke('gemini-proxy', {
      body: { prompt: promptText, systemPrompt: sysPrompt },
    });
    if (error) {
      throw new Error('Общий ИИ пока не настроен на сервере Supabase. Вставьте свой ключ в ⚙ Настройки или используйте вкладку «Через вашу подписку».');
    }
    if (data?.text) return data.text;
  }

  throw new Error('Добавьте бесплатный ключ Gemini в ⚙ Настройки или перейдите на вкладку «Через вашу подписку».');
}

function insertIndentedListAsBranches(rawText, anchorNodeId = null) {
  const board = getActiveBoard();
  const lines = rawText.split(/\r?\n/).map((l) => l.replace(/\t/g, '  ')).filter((l) => l.trim().length > 0);
  if (!lines.length) return 0;

  let parentNode = anchorNodeId ? board.nodes.find((n) => n.id === anchorNodeId) : null;
  if (!parentNode) {
    const rect = els.viewport.getBoundingClientRect();
    parentNode = {
      id: uid(),
      parentId: null,
      title: 'План от ИИ',
      note: '',
      done: false,
      color: 'indigo',
      x: Math.round((rect.width / 2 - state.view.x) / state.view.scale - 220),
      y: Math.round((rect.height / 2 - state.view.y) / state.view.scale - 40),
    };
    board.nodes.push(parentNode);
  }

  const stack = [{ indent: -1, id: parentNode.id }];
  let created = 0;

  for (const line of lines) {
    const match = line.match(/^(\s*)(?:[-*•]|\d+[.)]|\[[ xX]?\])?\s*(.+)$/);
    if (!match) continue;
    const indent = match[1].length;
    const title = match[2].trim();
    if (!title) continue;

    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const curParentId = stack[stack.length - 1].id;
    const createdNode = addChildNode(curParentId, title, true);
    if (createdNode) {
      stack.push({ indent, id: createdNode.id });
      created++;
    }
  }
  board.updatedAt = Date.now();
  saveLocal();
  renderAll();
  return created;
}

// --- Supabase Cloud Sync & Auth ---
function setSyncStatus(mode, label) {
  els.syncPill.className = `sync-pill ${mode}`;
  els.syncPill.querySelector('.sync-text').textContent = label;
}

function updateAuthUI() {
  const loggedOutEl = document.getElementById('auth-logged-out');
  const loggedInEl = document.getElementById('auth-logged-in');
  const emailEl = document.getElementById('auth-user-email');

  if (state.user) {
    els.authBtnLabel.textContent = state.user.email.split('@')[0];
    loggedOutEl.classList.add('hidden');
    loggedInEl.classList.remove('hidden');
    emailEl.textContent = state.user.email;
  } else {
    els.authBtnLabel.textContent = 'Войти';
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
    setSyncStatus('local', 'Локально');
    return;
  }

  try {
    setSyncStatus('syncing', 'Подключение...');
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
      } else {
        setSyncStatus('local', 'Не в аккаунте');
      }
    });

    if (state.user) {
      await pullFromCloud();
      subscribeRealtime();
    } else {
      setSyncStatus('local', 'Войдите в аккаунт');
    }
  } catch (err) {
    console.error('Supabase init error:', err);
    setSyncStatus('error', 'Ошибка облака');
  }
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

    if (data?.payload?.boards?.length) {
      state.boards = data.payload.boards;
      state.activeBoardId = data.payload.activeBoardId || state.boards[0].id;
      saveLocal(true);
      renderAll();
    } else {
      await pushToCloud();
    }
    setSyncStatus('synced', 'Синхронизировано');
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
    }, (payload) => {
      const remote = payload.new?.payload;
      if (remote?.boards?.length) {
        state.boards = remote.boards;
        if (!state.boards.find((b) => b.id === state.activeBoardId)) {
          state.activeBoardId = state.boards[0].id;
        }
        saveLocal(true);
        renderAll();
      }
    })
    .subscribe();
}

function scheduleCloudPush() {
  setSyncStatus('syncing', 'Сохранение...');
  clearTimeout(state.syncTimer);
  state.syncTimer = setTimeout(pushToCloud, 600);
}

async function pushToCloud() {
  if (!state.supabase || !state.user) return;
  try {
    const { error } = await state.supabase.from('mindflow_user_spaces').upsert({
      user_id: state.user.id,
      payload: { boards: state.boards, activeBoardId: state.activeBoardId },
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    setSyncStatus('synced', 'Синхронизировано');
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

  document.getElementById('btn-add-root').addEventListener('click', addRootNode);
  document.getElementById('btn-undo').addEventListener('click', undo);
  document.getElementById('btn-auto-layout').addEventListener('click', autoLayoutBoard);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      undo();
    }
  });
  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    state.view.scale = Math.min(2.2, state.view.scale * 1.15);
    renderTransform();
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    state.view.scale = Math.max(0.35, state.view.scale * 0.85);
    renderTransform();
  });
  document.getElementById('btn-center').addEventListener('click', () => {
    state.view = { x: 80, y: 100, scale: 1 };
    renderTransform();
  });

  document.getElementById('btn-theme').addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    applyTheme();
  });

  document.getElementById('btn-boards').addEventListener('click', () => {
    els.boardsDrawer.classList.toggle('hidden');
  });

  document.getElementById('btn-new-board').addEventListener('click', () => {
    const rootId = uid();
    const newBoard = {
      id: uid(),
      title: `Схема ${state.boards.length + 1}`,
      updatedAt: Date.now(),
      nodes: [{ id: rootId, parentId: null, title: 'Главная идея', note: '', done: false, color: 'indigo', x: 100, y: 180 }],
    };
    state.boards.push(newBoard);
    state.activeBoardId = newBoard.id;
    els.boardsDrawer.classList.add('hidden');
    saveLocal();
    renderAll();
  });

  document.querySelectorAll('.close-drawer').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.target).classList.add('hidden'));
  });

  // Card details drawer
  els.detailTitle.addEventListener('input', () => {
    const board = getActiveBoard();
    const node = board.nodes.find((n) => n.id === state.selectedNodeId);
    if (!node) return;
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
      node.color = btn.dataset.color;
      board.updatedAt = Date.now();
      saveLocal();
      openCardDrawer(node.id);
    });
  });

  document.getElementById('btn-detail-add-child').addEventListener('click', () => {
    if (state.selectedNodeId) addChildNode(state.selectedNodeId);
  });

  document.getElementById('btn-detail-delete').addEventListener('click', () => {
    if (state.selectedNodeId) deleteNodeSubtree(state.selectedNodeId);
  });

  document.getElementById('btn-detail-ai-split').addEventListener('click', () => {
    const board = getActiveBoard();
    const node = board.nodes.find((n) => n.id === state.selectedNodeId);
    if (node) {
      document.getElementById('ai-prompt-input').value = node.title;
      updateAiModeBadge();
      els.aiModal.classList.remove('hidden');
    }
  });

  // Modals
  document.getElementById('btn-auth').addEventListener('click', () => {
    updateAuthUI();
    els.authModal.classList.remove('hidden');
  });
  document.getElementById('btn-auth-open-settings').addEventListener('click', () => {
    els.authModal.classList.add('hidden');
    openSettingsModal();
  });
  document.getElementById('btn-google-login').addEventListener('click', async () => {
    const statusEl = document.getElementById('auth-status');
    if (!state.supabase) {
      statusEl.textContent = 'Сначала укажите Supabase URL и Anon Key в Настройках (⚙).';
      statusEl.classList.remove('hidden');
      return;
    }
    const { error } = await state.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    });
    if (error) {
      statusEl.textContent = error.message;
      statusEl.classList.remove('hidden');
    }
  });
  document.getElementById('btn-login').addEventListener('click', async () => {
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
  document.getElementById('btn-signup').addEventListener('click', async () => {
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
  document.getElementById('btn-sync-now').addEventListener('click', async () => {
    await pushToCloud();
    showToast('Синхронизировано');
  });
  document.getElementById('btn-logout').addEventListener('click', async () => {
    if (state.supabase) await state.supabase.auth.signOut();
    els.authModal.classList.add('hidden');
    showToast('Вы вышли из аккаунта');
  });

  document.getElementById('btn-ai').addEventListener('click', () => {
    updateAiModeBadge();
    els.aiModal.classList.remove('hidden');
  });
  document.getElementById('btn-settings').addEventListener('click', openSettingsModal);
  document.getElementById('btn-open-settings-from-ai').addEventListener('click', () => {
    els.aiModal.classList.add('hidden');
    openSettingsModal();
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

  document.getElementById('btn-ai-generate').addEventListener('click', async () => {
    const prompt = document.getElementById('ai-prompt-input').value.trim();
    const statusEl = document.getElementById('ai-direct-status');
    if (!prompt) return;
    statusEl.textContent = 'ИИ думает...';
    statusEl.classList.remove('hidden');
    try {
      const reply = await callAIForBreakdown(prompt);
      const count = insertIndentedListAsBranches(reply, state.selectedNodeId);
      statusEl.classList.add('hidden');
      els.aiModal.classList.add('hidden');
      showToast(`Добавлено карточек: ${count}`);
    } catch (err) {
      statusEl.textContent = err.message;
    }
  });

  document.getElementById('btn-copy-gemini-open').addEventListener('click', async () => {
    const board = getActiveBoard();
    const selected = board.nodes.find((n) => n.id === state.selectedNodeId);
    const topic = selected ? selected.title : board.title;
    const cmd = `Разбей задачу «${topic}» на логическую цепочку шагов. Ответь ТОЛЬКО списком с отступами (2 пробела на уровень) без лишних объяснений.`;
    await navigator.clipboard.writeText(cmd);
    showToast('Команда скопирована! Открываю Gemini...');
    window.open('https://gemini.google.com/app', '_blank', 'noopener');
  });

  document.getElementById('btn-copy-chatgpt-prompt').addEventListener('click', async () => {
    const board = getActiveBoard();
    const selected = board.nodes.find((n) => n.id === state.selectedNodeId);
    const topic = selected ? selected.title : board.title;
    const cmd = `Разбей задачу «${topic}» на логическую цепочку шагов. Ответь ТОЛЬКО списком с отступами (2 пробела на уровень) без лишних объяснений.`;
    await navigator.clipboard.writeText(cmd);
    showToast('Команда скопирована! Открываю ChatGPT...');
    window.open('https://chatgpt.com/', '_blank', 'noopener');
  });

  document.getElementById('btn-parse-chatgpt').addEventListener('click', () => {
    const txt = document.getElementById('chatgpt-paste-input').value.trim();
    if (!txt) return;
    const count = insertIndentedListAsBranches(txt, state.selectedNodeId);
    els.aiModal.classList.add('hidden');
    document.getElementById('chatgpt-paste-input').value = '';
    showToast(`Создано веток: ${count}`);
  });

  document.getElementById('btn-save-settings').addEventListener('click', () => {
    state.settings.aiProvider = document.getElementById('setting-ai-provider').value;
    state.settings.aiKey = document.getElementById('setting-ai-key').value.trim();
    state.settings.sbUrl = document.getElementById('setting-sb-url').value.trim();
    state.settings.sbKey = document.getElementById('setting-sb-key').value.trim();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    els.settingsModal.classList.add('hidden');
    showToast('Настройки сохранены');
    initSupabase();
  });
}

function openSettingsModal() {
  document.getElementById('setting-ai-provider').value = state.settings.aiProvider;
  document.getElementById('setting-ai-key').value = state.settings.aiKey;
  document.getElementById('setting-sb-url').value = state.settings.sbUrl;
  document.getElementById('setting-sb-key').value = state.settings.sbKey;
  els.settingsModal.classList.remove('hidden');
}

// --- Init ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
loadLocal();
applyTheme();
bindEvents();
renderAll();
initSupabase();
