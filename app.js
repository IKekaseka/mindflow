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
  toolMode: 'pan',
  hideDone: false,
  clipboard: [],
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
  selectionBox: document.getElementById('selection-box'),
  selectionBar: document.getElementById('selection-bar'),
  selectionCount: document.getElementById('selection-count'),
  btnToolMode: document.getElementById('btn-tool-mode'),
  btnHideDone: document.getElementById('btn-hide-done'),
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

function updateSelectionBar() {
  if (!els.selectionBar) return;
  const count = state.selectedNodeIds.size;
  if (count > 0) {
    els.selectionCount.textContent = `Выбрано: ${count}`;
    els.selectionBar.classList.remove('hidden');
  } else {
    els.selectionBar.classList.add('hidden');
  }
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
    if (state.hideDone && node.done) continue;
    const isSelected = state.selectedNodeIds.has(node.id) || node.id === state.selectedNodeId;
    const card = document.createElement('div');
    card.className = 'node-card' + (node.done ? ' done' : '') + (isSelected ? ' selected' : '');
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

    // Open details drawer
    card.querySelector('.edit-node')?.addEventListener('pointerdown', (e) => e.stopPropagation());
    card.querySelector('.edit-node')?.addEventListener('click', (e) => {
      e.stopPropagation();
      openCardDrawer(node.id);
    });

    // Drag card (mouse + touch)
    setupCardDrag(card, node, board);
    els.nodesLayer.appendChild(card);
  }
  updateSelectionBar();
}

function renderEdges(board) {
  const nodeMap = new Map(board.nodes.map((n) => [n.id, n]));
  const paths = [];
  const offset = 5000;

  for (const node of board.nodes) {
    if (!node.parentId) continue;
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

    const d = `M ${x1 + offset} ${y1 + offset} C ${cx1 + offset} ${cy1 + offset}, ${cx2 + offset} ${cy2 + offset}, ${x2 + offset} ${y2 + offset}`;
    paths.push(`<path class="edge-path ${node.done ? 'done' : ''}" d="${d}" />`);
  }
  els.edgesLayer.innerHTML = paths.join('');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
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

  card.addEventListener('pointerup', (e) => {
    if (!dragging) return;
    dragging = false;
    card.releasePointerCapture(e.pointerId);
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
    }
  });

  card.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    openCardDrawer(node.id);
  });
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
    if (rightDragged) {
      e.preventDefault();
      rightDragged = false;
    }
  });

  els.viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.node-card') || e.target.closest('.bottom-controls') || e.target.closest('.selection-bar')) return;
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
        renderNodes(getActiveBoard());
      }
    } else if (mode === 'select') {
      els.selectionBox?.classList.add('hidden');
      if (dx < 4 && dy < 4) {
        if (!e.shiftKey) {
          state.selectedNodeIds.clear();
          state.selectedNodeId = null;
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
  for (const id of toDelete) state.selectedNodeIds.delete(id);
  if (toDelete.has(state.selectedNodeId)) {
    state.selectedNodeId = null;
    els.cardDrawer.classList.add('hidden');
  }
  saveLocal();
  renderAll();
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
  const count = toDelete.size;
  board.nodes = board.nodes.filter((n) => !toDelete.has(n.id));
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
    .map((n) => ({ ...n }));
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
    .map((k) => k.replace(/[^\x21-\x7E]/g, '').trim())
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
          const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
          const res = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key,
            },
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
    width: Math.min(340, container.offsetWidth || 320),
    text: 'signin_with',
    shape: 'rectangular',
    locale: 'ru',
  });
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
  const authBtn = document.getElementById('btn-auth');
  const avatarEl = document.getElementById('auth-avatar');

  if (state.user) {
    const avatarUrl = state.user.user_metadata?.avatar_url || state.user.user_metadata?.picture;
    const displayName = state.user.user_metadata?.full_name?.split(' ')[0] || state.user.email.split('@')[0];
    els.authBtnLabel.textContent = displayName;
    if (avatarEl && authBtn && avatarUrl) {
      avatarEl.src = avatarUrl;
      avatarEl.classList.remove('hidden');
      authBtn.classList.add('has-avatar');
    } else if (avatarEl && authBtn) {
      avatarEl.classList.add('hidden');
      authBtn.classList.remove('has-avatar');
    }
    loggedOutEl.classList.add('hidden');
    loggedInEl.classList.remove('hidden');
    emailEl.textContent = state.user.email;
  } else {
    els.authBtnLabel.textContent = 'Войти';
    if (avatarEl && authBtn) {
      avatarEl.src = '';
      avatarEl.classList.add('hidden');
      authBtn.classList.remove('has-avatar');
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

  document.getElementById('btn-add-root')?.addEventListener('click', addRootNode);
  document.getElementById('btn-undo')?.addEventListener('click', undo);
  document.getElementById('btn-auto-layout')?.addEventListener('click', autoLayoutBoard);

  els.btnToolMode?.addEventListener('click', () => {
    state.toolMode = state.toolMode === 'pan' ? 'select' : 'pan';
    els.btnToolMode.textContent = state.toolMode === 'pan' ? '✋' : '⬚';
    els.btnToolMode.classList.toggle('active-tool', state.toolMode === 'select');
    els.viewport.classList.toggle('select-mode', state.toolMode === 'select');
    showToast(state.toolMode === 'select' ? 'Режим выделения рамкой' : 'Режим перемещения (рука)');
  });

  els.btnHideDone?.addEventListener('click', () => {
    state.hideDone = !state.hideDone;
    els.btnHideDone.classList.toggle('active-tool', state.hideDone);
    renderAll();
    showToast(state.hideDone ? 'Выполненные скрыты' : 'Показаны все карточки');
  });

  document.getElementById('btn-sel-copy')?.addEventListener('click', copySelectedNodes);
  document.getElementById('btn-sel-paste')?.addEventListener('click', pasteClipboardNodes);
  document.getElementById('btn-sel-delete')?.addEventListener('click', deleteSelectedNodes);
  document.getElementById('btn-sel-clear')?.addEventListener('click', () => {
    state.selectedNodeIds.clear();
    state.selectedNodeId = null;
    renderNodes(getActiveBoard());
  });

  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (ctrl && key === 'z') {
      e.preventDefault();
      undo();
    } else if (ctrl && key === 'a') {
      e.preventDefault();
      selectAllNodes();
    } else if (ctrl && key === 'c') {
      if (state.selectedNodeIds.size) {
        e.preventDefault();
        copySelectedNodes();
      }
    } else if (ctrl && key === 'v') {
      if (state.clipboard.length) {
        e.preventDefault();
        pasteClipboardNodes();
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (state.selectedNodeIds.size) {
        e.preventDefault();
        deleteSelectedNodes();
      }
    } else if (e.key === 'Escape') {
      state.selectedNodeIds.clear();
      state.selectedNodeId = null;
      els.cardDrawer.classList.add('hidden');
      renderNodes(getActiveBoard());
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

  document.getElementById('btn-boards')?.addEventListener('click', () => {
    els.boardsDrawer.classList.toggle('hidden');
  });

  document.getElementById('btn-new-board')?.addEventListener('click', () => {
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

  document.getElementById('btn-detail-add-child')?.addEventListener('click', () => {
    if (state.selectedNodeId) addChildNode(state.selectedNodeId);
  });

  document.getElementById('btn-detail-delete')?.addEventListener('click', () => {
    if (state.selectedNodeId) deleteNodeSubtree(state.selectedNodeId);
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
    if (state.supabase) await state.supabase.auth.signOut();
    els.authModal.classList.add('hidden');
    showToast('Вы вышли из аккаунта');
  });

  document.getElementById('btn-ai')?.addEventListener('click', () => {
    updateAiModeBadge();
    els.aiModal.classList.remove('hidden');
  });
  document.getElementById('btn-settings')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-open-settings-from-ai')?.addEventListener('click', () => {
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

  document.getElementById('btn-ai-generate')?.addEventListener('click', async () => {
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

  document.getElementById('btn-save-settings')?.addEventListener('click', () => {
    state.settings.aiProvider = document.getElementById('setting-ai-provider').value;
    state.settings.aiKey = document.getElementById('setting-ai-key').value.trim();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
    els.settingsModal.classList.add('hidden');
    showToast('Настройки сохранены');
  });
}

function openSettingsModal() {
  document.getElementById('setting-ai-provider').value = state.settings.aiProvider;
  document.getElementById('setting-ai-key').value = state.settings.aiKey;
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
