import {
  addProductEmoji,
  buildCustomEmojiMap,
  categorizeItem,
  chipLabel,
  filterCandidates,
  formatItemForList,
  getAutocompleteSuggestions,
  hasEmoji,
  incrementItemQuantity,
  normalizeCategoryOrder,
  normalizeItemName,
  normalizeQuickAddItems,
  parseBoolPref,
  prepareCatalog,
  shouldTriggerAutoRefresh,
  sortShoppingListCandidates,
  sortTasks,
} from "./logic.js";

const TODOIST_API_BASE_URL = "https://api.todoist.com/api/v1";
const TODOIST_SYNC_URL = `${TODOIST_API_BASE_URL}/sync`;
const TODOIST_COMPLETED_URL = `${TODOIST_API_BASE_URL}/tasks/completed/by_completion_date`;

const STORAGE_KEYS = {
  token: "einkaufsliste.todoist_api_token",
  taskId: "einkaufsliste.shopping_task_id",
  categoryOrder: "einkaufsliste.category_order",
  quickAddItems: "einkaufsliste.quick_add_items",
  autoSort: "einkaufsliste.auto_sort",
  autoRefresh: "einkaufsliste.auto_refresh",
};

const MAX_SYNC_COMMANDS = 100;
const MAX_WINDOW_DAYS = 89;

const state = {
  catalog: null,
  token: "",
  shoppingTaskId: "",
  categoryOrder: [],
  quickAddItems: [],
  tasks: [],
  candidates: [],
  selectedCandidateId: "",
  workingFavorites: [],
  editingFavoriteIndex: null,
  workingCategories: [],
  editingTask: null,
  autoSort: false,
  autoRefresh: false,
  lastSyncAt: 0,
  isAutoRefreshing: false,
  isDeletingCompleted: false,
  toastTimer: null,
};

const el = {
  listTitle: document.getElementById("listTitle"),
  listSubtitle: document.getElementById("listSubtitle"),
  refreshBtn: document.getElementById("refreshBtn"),
  sortBtn: document.getElementById("sortBtn"),
  settingsMenuBtn: document.getElementById("settingsMenuBtn"),
  settingsMenu: document.getElementById("settingsMenu"),
  menuConnectionBtn: document.getElementById("menuConnectionBtn"),
  menuSortBtn: document.getElementById("menuSortBtn"),
  menuFavoritesBtn: document.getElementById("menuFavoritesBtn"),
  menuCategoriesBtn: document.getElementById("menuCategoriesBtn"),
  menuCleanupBtn: document.getElementById("menuCleanupBtn"),
  menuAutoSortBtn: document.getElementById("menuAutoSortBtn"),
  menuAutoRefreshBtn: document.getElementById("menuAutoRefreshBtn"),
  menuAboutBtn: document.getElementById("menuAboutBtn"),
  addForm: document.getElementById("addForm"),
  taskInput: document.getElementById("taskInput"),
  suggestionsRow: document.getElementById("suggestionsRow"),
  quickAddRow: document.getElementById("quickAddRow"),
  emptyState: document.getElementById("emptyState"),
  emptySetupBtn: document.getElementById("emptySetupBtn"),
  taskList: document.getElementById("taskList"),
  toast: document.getElementById("toast"),

  connectionDialog: document.getElementById("connectionDialog"),
  tokenInput: document.getElementById("tokenInput"),
  toggleTokenBtn: document.getElementById("toggleTokenBtn"),
  loadCandidatesBtn: document.getElementById("loadCandidatesBtn"),
  connectionStatus: document.getElementById("connectionStatus"),
  candidateFilterInput: document.getElementById("candidateFilterInput"),
  candidatesList: document.getElementById("candidatesList"),
  taskIdInput: document.getElementById("taskIdInput"),
  saveConnectionBtn: document.getElementById("saveConnectionBtn"),

  favoritesDialog: document.getElementById("favoritesDialog"),
  favNameInput: document.getElementById("favNameInput"),
  favEmojiInput: document.getElementById("favEmojiInput"),
  favEmojiOnlyInput: document.getElementById("favEmojiOnlyInput"),
  favSubmitBtn: document.getElementById("favSubmitBtn"),
  favCancelEditBtn: document.getElementById("favCancelEditBtn"),
  favoritesManageList: document.getElementById("favoritesManageList"),
  resetFavoritesBtn: document.getElementById("resetFavoritesBtn"),
  saveFavoritesBtn: document.getElementById("saveFavoritesBtn"),

  categoriesDialog: document.getElementById("categoriesDialog"),
  categoriesManageList: document.getElementById("categoriesManageList"),
  resetCategoriesBtn: document.getElementById("resetCategoriesBtn"),
  saveCategoriesBtn: document.getElementById("saveCategoriesBtn"),

  cleanupDialog: document.getElementById("cleanupDialog"),
  cleanupMessage: document.getElementById("cleanupMessage"),
  cleanupCancelBtn: document.getElementById("cleanupCancelBtn"),
  cleanupConfirmBtn: document.getElementById("cleanupConfirmBtn"),

  aboutDialog: document.getElementById("aboutDialog"),
  aboutVersionText: document.getElementById("aboutVersionText"),
  aboutGithubLink: document.getElementById("aboutGithubLink"),

  editTaskDialog: document.getElementById("editTaskDialog"),
  editTaskForm: document.getElementById("editTaskForm"),
  editTaskInput: document.getElementById("editTaskInput"),
  editTaskError: document.getElementById("editTaskError"),
  saveEditTaskBtn: document.getElementById("saveEditTaskBtn"),
};

function isConfigured() {
  return Boolean(state.token.trim() && state.shoppingTaskId.trim());
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.hidden = false;
  if (state.toastTimer) {
    clearTimeout(state.toastTimer);
  }
  state.toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 3000);
}

function readJsonStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

function readStringStorage(key) {
  try {
    return (localStorage.getItem(key) || "").trim();
  } catch {
    return "";
  }
}

function writeStringStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomUuid() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function todoistRequest(
  pathOrUrl,
  { method = "GET", token = state.token, params = null, body = null, maxRetries = 3 } = {}
) {
  const url = new URL(
    pathOrUrl.startsWith("http") ? pathOrUrl : `${TODOIST_API_BASE_URL}${pathOrUrl}`
  );
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const headers = {
    Authorization: `Bearer ${token}`,
  };
  let payload;
  if (body !== null) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const response = await fetch(url.toString(), {
      method,
      headers,
      body: payload,
    });
    if (response.status === 429 && attempt < maxRetries) {
      const retryAfter = Number.parseFloat(response.headers.get("Retry-After") || "");
      const delaySec = Number.isFinite(retryAfter) ? retryAfter : 2 ** (attempt + 1);
      await sleep(delaySec * 1000);
      continue;
    }
    if (!response.ok) {
      let detail = "";
      try {
        detail = await response.text();
      } catch {
        detail = "";
      }
      throw new Error(`Todoist HTTP ${response.status}${detail ? `: ${detail.slice(0, 120)}` : ""}`);
    }
    if (response.status === 204) {
      return null;
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }
  throw new Error("Maximale Anzahl an Todoist-Wiederholungen überschritten.");
}

async function fetchPaginated(path, token) {
  const items = [];
  let cursor = null;
  while (true) {
    const data = await todoistRequest(path, {
      token,
      params: { limit: 200, cursor },
    });
    if (Array.isArray(data)) {
      items.push(...data);
      break;
    }
    if (data && Array.isArray(data.results)) {
      items.push(...data.results);
      cursor = data.next_cursor || null;
      if (!cursor) {
        break;
      }
      continue;
    }
    break;
  }
  return items;
}

async function syncCommands(commands, token = state.token) {
  for (let start = 0; start < commands.length; start += MAX_SYNC_COMMANDS) {
    const batch = commands.slice(start, start + MAX_SYNC_COMMANDS);
    const data = await todoistRequest(TODOIST_SYNC_URL, {
      method: "POST",
      token,
      body: { commands: batch },
    });
    const syncStatus = (data && data.sync_status) || {};
    for (const cmd of batch) {
      const status = syncStatus[cmd.uuid];
      if (status === "ok") {
        continue;
      }
      if (cmd.type === "item_delete" && typeof status === "object" && status?.http_code === 404) {
        continue;
      }
      throw new Error(`Todoist ${cmd.type} fehlgeschlagen: ${JSON.stringify(status)}`);
    }
  }
}

function getCustomEmojis() {
  return buildCustomEmojiMap(state.quickAddItems);
}

function closeSettingsMenu() {
  el.settingsMenu.hidden = true;
  el.settingsMenuBtn.setAttribute("aria-expanded", "false");
}

function openDialog(dialog) {
  closeSettingsMenu();
  if (!dialog.open) {
    dialog.showModal();
  }
}

function setupDialogDismissSupport() {
  const dialogs = document.querySelectorAll("dialog");
  for (const dialog of dialogs) {
    for (const closeBtn of dialog.querySelectorAll("[data-close-dialog]")) {
      closeBtn.addEventListener("click", () => dialog.close());
    }

    // Fallback for browsers without <dialog closedby="any"> support (e.g. Safari).
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) {
          return;
        }
        const rect = dialog.getBoundingClientRect();
        const isInside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!isInside) {
          dialog.close();
        }
      });
    }
  }
}

function renderQuickAddBar() {
  const customEmojis = getCustomEmojis();
  const existingSet = new Set(state.tasks.map((t) => normalizeItemName(t.content)));
  el.quickAddRow.innerHTML = "";

  for (const item of state.quickAddItems) {
    const alreadyOnList = existingSet.has(normalizeItemName(item.name));
    const label = chipLabel(item, state.catalog, customEmojis);
    const fullText = formatItemForList(item, state.catalog, customEmojis);
    const isEmojiChip = item.emoji_only && hasEmoji(label);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `chip${isEmojiChip ? " chip-emoji" : ""}${alreadyOnList ? " chip-on-list" : ""}`;
    btn.textContent = alreadyOnList ? `✓ ${label}` : label;
    btn.title = alreadyOnList ? `${fullText} (schon auf der Liste)` : `${fullText} hinzufügen`;
    btn.addEventListener("click", () => addQuickItem(item));
    el.quickAddRow.appendChild(btn);
  }

  const manageBtn = document.createElement("button");
  manageBtn.type = "button";
  manageBtn.className = "chip";
  manageBtn.textContent = "+ Favoriten";
  manageBtn.title = "Favoriten verwalten";
  manageBtn.addEventListener("click", openFavoritesDialog);
  el.quickAddRow.appendChild(manageBtn);
}

function renderSuggestions() {
  const query = el.taskInput.value || "";
  const suggestions = getAutocompleteSuggestions(
    query,
    state.quickAddItems,
    state.catalog,
    state.tasks.map((t) => t.content),
    getCustomEmojis()
  );
  el.suggestionsRow.innerHTML = "";
  if (!suggestions.length) {
    el.suggestionsRow.hidden = true;
    return;
  }
  for (const suggestion of suggestions) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = suggestion;
    btn.addEventListener("click", async () => {
      if (!ensureConfigured()) {
        return;
      }
      await addTaskText(suggestion);
      el.taskInput.value = "";
      renderSuggestions();
      el.taskInput.focus();
    });
    el.suggestionsRow.appendChild(btn);
  }
  el.suggestionsRow.hidden = false;
}

function renderTasks() {
  el.taskList.innerHTML = "";
  if (!isConfigured()) {
    el.emptyState.hidden = false;
    renderQuickAddBar();
    return;
  }
  el.emptyState.hidden = true;

  if (!state.tasks.length) {
    const emptyHint = document.createElement("li");
    emptyHint.className = "hint";
    emptyHint.style.textAlign = "center";
    emptyHint.style.padding = "18px 8px";
    emptyHint.textContent = "Keine offenen Artikel auf dieser Einkaufsliste.";
    el.taskList.appendChild(emptyHint);
    renderQuickAddBar();
    return;
  }

  for (const task of state.tasks) {
    const category = categorizeItem(task.content, state.catalog);

    const li = document.createElement("li");
    li.className = "task-card";

    const main = document.createElement("div");
    main.className = "task-main";

    const title = document.createElement("div");
    title.className = "task-title";
    title.textContent = task.content;

    const cat = document.createElement("div");
    cat.className = "task-category";
    cat.textContent = `${category.emoji} ${category.label}`;

    main.append(title, cat);

    const actions = document.createElement("div");
    actions.className = "task-actions";

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.className = "icon-btn";
    incBtn.title = "Menge erhöhen";
    incBtn.setAttribute("aria-label", `Menge erhöhen: ${task.content}`);
    incBtn.textContent = "+";
    incBtn.addEventListener("click", () => incrementTaskQuantity(task));

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "icon-btn";
    editBtn.title = "Bearbeiten";
    editBtn.setAttribute("aria-label", `Bearbeiten: ${task.content}`);
    editBtn.textContent = "✎";
    editBtn.addEventListener("click", () => openEditTaskDialog(task));

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn";
    delBtn.title = "Entfernen";
    delBtn.setAttribute("aria-label", `Entfernen: ${task.content}`);
    delBtn.textContent = "🗑";
    delBtn.addEventListener("click", () => deleteTask(task));

    actions.append(incBtn, editBtn, delBtn);
    li.append(main, actions);
    el.taskList.appendChild(li);
  }

  renderQuickAddBar();
}

async function loadShoppingTaskMeta() {
  if (!isConfigured()) {
    el.listTitle.textContent = "Einkaufsliste";
    el.listSubtitle.textContent = "Nicht verbunden";
    return;
  }
  try {
    const task = await todoistRequest(`/tasks/${encodeURIComponent(state.shoppingTaskId)}`);
    el.listTitle.textContent = task?.content || "Einkaufsliste";
    if (task?.due?.date) {
      const parsed = new Date(task.due.date);
      el.listSubtitle.textContent = Number.isNaN(parsed.getTime())
        ? String(task.due.date)
        : parsed.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit" });
    } else {
      el.listSubtitle.textContent = "Todoist Einkaufsliste";
    }
  } catch {
    el.listTitle.textContent = "Einkaufsliste";
    el.listSubtitle.textContent = "Todoist Einkaufsliste";
  }
}

function renderSettingsToggles() {
  el.menuAutoSortBtn.setAttribute("aria-checked", String(state.autoSort));
  el.menuAutoRefreshBtn.setAttribute("aria-checked", String(state.autoRefresh));
}

async function refreshTasks({ showMessage = false, silentErrors = false } = {}) {
  if (!isConfigured()) {
    state.tasks = [];
    renderTasks();
    return true;
  }
  try {
    const allTasks = await fetchPaginated("/tasks", state.token);
    state.tasks = allTasks
      .filter((t) => String(t.parent_id || "") === state.shoppingTaskId)
      .sort((a, b) => (a.order ?? a.child_order ?? 0) - (b.order ?? b.child_order ?? 0));
    state.lastSyncAt = Date.now();
    renderTasks();
    if (showMessage) {
      showToast("Einkaufsliste aktualisiert.");
    }
    return true;
  } catch (error) {
    if (!silentErrors) {
      showToast(`Fehler beim Laden: ${error.message}`);
    }
    return false;
  }
}

function ensureConfigured() {
  if (isConfigured()) {
    return true;
  }
  showToast("Bitte zuerst Todoist-Token und Einkaufsliste einrichten.");
  openConnectionDialog();
  return false;
}

async function addTaskText(content) {
  if (!ensureConfigured()) {
    return;
  }
  try {
    await todoistRequest("/tasks", {
      method: "POST",
      body: {
        content,
        parent_id: state.shoppingTaskId,
        priority: 3,
      },
    });
    const loaded = await refreshTasks();
    if (loaded && state.autoSort) {
      await sortAndSyncTasks({ tasks: state.tasks, silent: true, enrichEmojis: false });
    }
  } catch (error) {
    showToast(`Fehler beim Hinzufügen: ${error.message}`);
  }
}

async function addQuickItem(fav) {
  if (!ensureConfigured()) {
    return;
  }
  const existingSet = new Set(state.tasks.map((t) => normalizeItemName(t.content)));
  if (existingSet.has(normalizeItemName(fav.name))) {
    showToast(`${fav.name} steht schon auf der Liste.`);
    return;
  }
  const text = formatItemForList(fav, state.catalog, getCustomEmojis());
  await addTaskText(text);
  showToast(`${text} hinzugefügt.`);
}

async function incrementTaskQuantity(task) {
  if (!ensureConfigured()) {
    return;
  }
  const updatedContent = incrementItemQuantity(task.content);
  if (!updatedContent || updatedContent === task.content) {
    return;
  }
  try {
    await todoistRequest(`/tasks/${encodeURIComponent(task.id)}`, {
      method: "POST",
      body: { content: updatedContent },
    });
    task.content = updatedContent;
    renderTasks();
  } catch (error) {
    showToast(`Fehler beim Erhöhen der Menge: ${error.message}`);
  }
}

function openEditTaskDialog(task) {
  if (!ensureConfigured()) {
    return;
  }
  state.editingTask = task;
  el.editTaskInput.value = task.content;
  el.editTaskError.hidden = true;
  el.editTaskError.textContent = "";
  openDialog(el.editTaskDialog);
  el.editTaskInput.focus();
  el.editTaskInput.select();
}

async function saveEditedTask(event) {
  event.preventDefault();
  const task = state.editingTask;
  if (!task || !ensureConfigured()) {
    return;
  }
  const newContent = el.editTaskInput.value.trim();
  if (!newContent) {
    el.editTaskError.textContent = "Bitte einen Artikelnamen eingeben.";
    el.editTaskError.hidden = false;
    el.editTaskInput.focus();
    return;
  }
  if (newContent === task.content) {
    el.editTaskDialog.close();
    return;
  }
  el.saveEditTaskBtn.disabled = true;
  try {
    await todoistRequest(`/tasks/${encodeURIComponent(task.id)}`, {
      method: "POST",
      body: { content: newContent },
    });
    task.content = newContent;
    el.editTaskDialog.close();
    if (state.autoSort) {
      await sortAndSyncTasks({ tasks: state.tasks, silent: true, enrichEmojis: false });
    } else {
      renderTasks();
    }
    showToast("Artikel aktualisiert.");
  } catch (error) {
    showToast(`Fehler beim Umbenennen: ${error.message}`);
  } finally {
    el.saveEditTaskBtn.disabled = false;
  }
}

async function deleteTask(task) {
  if (!ensureConfigured()) {
    return;
  }
  try {
    await todoistRequest(`/tasks/${encodeURIComponent(task.id)}`, {
      method: "DELETE",
    });
    state.tasks = state.tasks.filter((t) => String(t.id) !== String(task.id));
    renderTasks();
  } catch (error) {
    showToast(`Fehler beim Löschen: ${error.message}`);
  }
}

async function sortAndSyncTasks({ tasks = null, silent = false, enrichEmojis = true } = {}) {
  try {
    if (tasks === null) {
      const loaded = await refreshTasks({ silentErrors: silent });
      if (!loaded) {
        return;
      }
    }
    const sourceTasks = tasks !== null ? tasks : state.tasks;
    if (!sourceTasks.length) {
      if (!silent) {
        showToast("Keine Artikel zum Sortieren vorhanden.");
      }
      return;
    }

    const ordered = sortTasks(sourceTasks, state.catalog, state.categoryOrder);
    const commands = [];
    const contentUpdates = new Map();

    if (enrichEmojis) {
      const customEmojis = getCustomEmojis();
      for (const task of ordered) {
        const enriched = addProductEmoji(task.content, state.catalog, customEmojis);
        if (enriched !== task.content) {
          const id = String(task.id);
          contentUpdates.set(id, enriched);
          commands.push({
            type: "item_update",
            uuid: randomUuid(),
            args: { id, content: enriched },
          });
        }
      }
    }

    commands.push({
      type: "item_reorder",
      uuid: randomUuid(),
      args: {
        items: ordered.map((task, idx) => ({
          id: String(task.id),
          child_order: idx + 1,
        })),
      },
    });

    await syncCommands(commands);

    state.tasks = ordered.map((task) => ({
      ...task,
      content: contentUpdates.get(String(task.id)) || task.content,
    }));
    renderTasks();

    if (!silent) {
      const msg = contentUpdates.size
        ? `${ordered.length} Artikel sortiert (${contentUpdates.size} Emojis ergänzt).`
        : `${ordered.length} Artikel in Todoist sortiert.`;
      showToast(msg);
    }
  } catch (error) {
    showToast(`Fehler beim Sortieren: ${error.message}`);
    renderTasks();
  }
}

async function sortItems() {
  if (!ensureConfigured()) {
    return;
  }
  closeSettingsMenu();
  await sortAndSyncTasks({ tasks: null, silent: false, enrichEmojis: true });
}

async function handleFocusRefresh() {
  const shouldRefresh = shouldTriggerAutoRefresh({
    enabled: state.autoRefresh,
    configured: isConfigured(),
    busy: state.isDeletingCompleted || state.isAutoRefreshing,
    dialogOpen: Boolean(document.querySelector("dialog[open]")),
    nowMs: Date.now(),
    lastSyncMs: state.lastSyncAt,
  });
  if (!shouldRefresh) {
    return;
  }
  state.isAutoRefreshing = true;
  try {
    await Promise.all([
      loadShoppingTaskMeta(),
      refreshTasks({ silentErrors: true }),
    ]);
  } finally {
    state.isAutoRefreshing = false;
  }
}

function setConnectionStatus(text, tone = "") {
  el.connectionStatus.textContent = text;
  el.connectionStatus.className = `status-line${tone ? ` ${tone}` : ""}`;
}

function renderCandidates() {
  const filtered = filterCandidates(state.candidates, el.candidateFilterInput.value);
  el.candidatesList.innerHTML = "";
  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "Keine passenden Aufgaben gefunden.";
    el.candidatesList.appendChild(empty);
    return;
  }

  for (const candidate of filtered) {
    const isSelected = candidate.taskId === state.selectedCandidateId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "candidate-btn";
    btn.setAttribute("aria-pressed", String(isSelected));

    const title = document.createElement("span");
    title.className = "candidate-title";
    title.textContent = `${isSelected ? "● " : "○ "}${candidate.content}`;

    const parts = [];
    if (candidate.projectName) {
      parts.push(candidate.projectName);
    }
    if (candidate.subtaskCount > 0) {
      parts.push(`${candidate.subtaskCount} Unteraufgaben`);
    }
    if (parts.length) {
      const meta = document.createElement("span");
      meta.className = "candidate-meta";
      meta.textContent = parts.join(" • ");
      btn.append(title, meta);
    } else {
      btn.append(title);
    }

    btn.addEventListener("click", () => {
      state.selectedCandidateId = candidate.taskId;
      el.taskIdInput.value = candidate.taskId;
      setConnectionStatus(`Ausgewählt: ${candidate.content}`, "is-success");
      renderCandidates();
    });
    el.candidatesList.appendChild(btn);
  }
}

function openConnectionDialog() {
  el.tokenInput.value = state.token;
  el.tokenInput.type = "password";
  el.taskIdInput.value = state.shoppingTaskId;
  state.selectedCandidateId = state.shoppingTaskId;
  el.candidateFilterInput.value = "";
  el.candidateFilterInput.hidden = state.candidates.length === 0;
  el.candidatesList.hidden = state.candidates.length === 0;
  setConnectionStatus("Gib deinen API-Token ein und lade deine Aufgaben.");
  if (state.candidates.length) {
    renderCandidates();
  }
  openDialog(el.connectionDialog);
}

async function loadShoppingCandidates() {
  const token = el.tokenInput.value.trim();
  if (!token) {
    setConnectionStatus("Bitte zuerst einen Todoist API-Token eingeben.", "is-error");
    return;
  }

  el.loadCandidatesBtn.disabled = true;
  setConnectionStatus("Lade Todoist-Aufgaben...");
  try {
    const [tasks, projects] = await Promise.all([
      fetchPaginated("/tasks", token),
      fetchPaginated("/projects", token).catch(() => []),
    ]);

    const projectNames = new Map(
      projects.map((p) => [String(p.id), String(p.name || "")])
    );
    const subtaskCounts = new Map();
    for (const task of tasks) {
      if (task.parent_id) {
        const pid = String(task.parent_id);
        subtaskCounts.set(pid, (subtaskCounts.get(pid) || 0) + 1);
      }
    }

    const topLevel = tasks.filter((t) => !t.parent_id);
    const source = topLevel.length ? topLevel : tasks;
    state.candidates = sortShoppingListCandidates(
      source.map((task) => {
        const taskId = String(task.id);
        return {
          taskId,
          content: String(task.content || ""),
          projectName: projectNames.get(String(task.project_id || "")) || "",
          subtaskCount: subtaskCounts.get(taskId) || 0,
        };
      })
    );

    if (state.candidates.length) {
      el.candidateFilterInput.hidden = false;
      el.candidatesList.hidden = false;
      renderCandidates();
      setConnectionStatus(
        `${state.candidates.length} Aufgaben geladen. Wähle deine Einkaufsliste:`,
        "is-success"
      );
    } else {
      el.candidateFilterInput.hidden = true;
      el.candidatesList.hidden = true;
      setConnectionStatus("Keine offenen Aufgaben in Todoist gefunden.", "is-error");
    }
  } catch (error) {
    el.candidateFilterInput.hidden = true;
    el.candidatesList.hidden = true;
    setConnectionStatus(`Fehler beim Laden: ${error.message}`, "is-error");
  } finally {
    el.loadCandidatesBtn.disabled = false;
  }
}

async function saveConnection() {
  const token = el.tokenInput.value.trim();
  const taskId = el.taskIdInput.value.trim();
  if (!token) {
    setConnectionStatus("Bitte einen gültigen API-Token eingeben.", "is-error");
    return;
  }
  if (!taskId) {
    setConnectionStatus(
      "Bitte eine Einkaufslisten-Aufgabe auswählen oder eine Aufgaben-ID eingeben.",
      "is-error"
    );
    return;
  }

  state.token = token;
  state.shoppingTaskId = taskId;
  writeStringStorage(STORAGE_KEYS.token, token);
  writeStringStorage(STORAGE_KEYS.taskId, taskId);

  el.connectionDialog.close();
  await Promise.all([loadShoppingTaskMeta(), refreshTasks()]);
  showToast("Todoist-Verbindung gespeichert.");
}

function resetFavoriteForm() {
  state.editingFavoriteIndex = null;
  el.favNameInput.value = "";
  el.favEmojiInput.value = "";
  el.favEmojiOnlyInput.checked = false;
  el.favSubmitBtn.textContent = "Hinzufügen";
  el.favCancelEditBtn.hidden = true;
}

function renderFavoritesManageList() {
  const previewMap = buildCustomEmojiMap(state.workingFavorites);
  el.favoritesManageList.innerHTML = "";

  state.workingFavorites.forEach((item, idx) => {
    const preview = chipLabel(item, state.catalog, previewMap);
    const full = formatItemForList(item, state.catalog, previewMap);
    const labelText = preview !== full ? `${preview} → ${full}` : full;

    const row = document.createElement("div");
    row.className = "manage-row";

    const label = document.createElement("span");
    label.className = "manage-row-label";
    label.textContent = labelText;

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "icon-btn";
    upBtn.textContent = "↑";
    upBtn.title = "Nach oben";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      [state.workingFavorites[idx], state.workingFavorites[idx - 1]] = [
        state.workingFavorites[idx - 1],
        state.workingFavorites[idx],
      ];
      renderFavoritesManageList();
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "icon-btn";
    downBtn.textContent = "↓";
    downBtn.title = "Nach unten";
    downBtn.disabled = idx === state.workingFavorites.length - 1;
    downBtn.addEventListener("click", () => {
      [state.workingFavorites[idx], state.workingFavorites[idx + 1]] = [
        state.workingFavorites[idx + 1],
        state.workingFavorites[idx],
      ];
      renderFavoritesManageList();
    });

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "icon-btn";
    editBtn.textContent = "✎";
    editBtn.title = "Bearbeiten";
    editBtn.addEventListener("click", () => {
      state.editingFavoriteIndex = idx;
      el.favNameInput.value = item.name;
      el.favEmojiInput.value = item.emoji;
      el.favEmojiOnlyInput.checked = Boolean(item.emoji_only);
      el.favSubmitBtn.textContent = "Übernehmen";
      el.favCancelEditBtn.hidden = false;
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-btn";
    delBtn.textContent = "🗑";
    delBtn.title = "Entfernen";
    delBtn.addEventListener("click", () => {
      state.workingFavorites.splice(idx, 1);
      if (state.editingFavoriteIndex === idx) {
        resetFavoriteForm();
      } else if (state.editingFavoriteIndex !== null && state.editingFavoriteIndex > idx) {
        state.editingFavoriteIndex -= 1;
      }
      renderFavoritesManageList();
    });

    row.append(label, upBtn, downBtn, editBtn, delBtn);
    el.favoritesManageList.appendChild(row);
  });
}

function openFavoritesDialog() {
  state.workingFavorites = state.quickAddItems.map((item) => ({ ...item }));
  resetFavoriteForm();
  renderFavoritesManageList();
  openDialog(el.favoritesDialog);
}

function submitFavoriteForm() {
  const name = el.favNameInput.value.trim();
  if (!name) {
    return;
  }
  const newItem = {
    name,
    emoji: el.favEmojiInput.value.trim(),
    emoji_only: el.favEmojiOnlyInput.checked,
  };
  const normNew = normalizeItemName(name);

  if (
    state.editingFavoriteIndex !== null &&
    state.editingFavoriteIndex >= 0 &&
    state.editingFavoriteIndex < state.workingFavorites.length
  ) {
    const editIdx = state.editingFavoriteIndex;
    state.workingFavorites[editIdx] = newItem;
    state.workingFavorites = state.workingFavorites.filter(
      (item, idx) => idx === editIdx || normalizeItemName(item.name) !== normNew
    );
  } else {
    const existingIdx = state.workingFavorites.findIndex(
      (item) => normalizeItemName(item.name) === normNew
    );
    if (existingIdx !== -1) {
      state.workingFavorites[existingIdx] = newItem;
    } else {
      state.workingFavorites.push(newItem);
    }
  }
  resetFavoriteForm();
  renderFavoritesManageList();
}

function renderCategoriesManageList() {
  el.categoriesManageList.innerHTML = "";
  state.workingCategories.forEach((catId, idx) => {
    const cat = state.catalog.categories[catId];
    const row = document.createElement("div");
    row.className = "manage-row";

    const label = document.createElement("span");
    label.className = "manage-row-label";
    label.textContent = `${idx + 1}. ${cat.emoji} ${cat.label}`;

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "icon-btn";
    upBtn.textContent = "↑";
    upBtn.title = "Nach oben";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      [state.workingCategories[idx], state.workingCategories[idx - 1]] = [
        state.workingCategories[idx - 1],
        state.workingCategories[idx],
      ];
      renderCategoriesManageList();
    });

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "icon-btn";
    downBtn.textContent = "↓";
    downBtn.title = "Nach unten";
    downBtn.disabled = idx === state.workingCategories.length - 1;
    downBtn.addEventListener("click", () => {
      [state.workingCategories[idx], state.workingCategories[idx + 1]] = [
        state.workingCategories[idx + 1],
        state.workingCategories[idx],
      ];
      renderCategoriesManageList();
    });

    row.append(label, upBtn, downBtn);
    el.categoriesManageList.appendChild(row);
  });
}

function openCategoriesDialog() {
  state.workingCategories = [...state.categoryOrder];
  renderCategoriesManageList();
  openDialog(el.categoriesDialog);
}

async function getCompletedSubtaskIds(parentTaskId) {
  const parentData = await todoistRequest(`/tasks/${encodeURIComponent(parentTaskId)}`);
  const parentTs = parentData?.added_at || parentData?.created_at;
  const now = new Date();
  const startLimit = parentTs
    ? new Date(new Date(parentTs).getTime() - 24 * 60 * 60 * 1000)
    : new Date(now.getTime() - 5 * 365 * 24 * 60 * 60 * 1000);

  let until = new Date(now.getTime() + 5 * 60 * 1000);
  const seen = new Set();
  const ids = [];

  while (until > startLimit) {
    const since = new Date(
      Math.max(startLimit.getTime(), until.getTime() - MAX_WINDOW_DAYS * 24 * 60 * 60 * 1000)
    );
    let cursor = null;
    while (true) {
      const data = await todoistRequest(TODOIST_COMPLETED_URL, {
        params: {
          since: since.toISOString().replace(/\.\d{3}Z$/, "Z"),
          until: until.toISOString().replace(/\.\d{3}Z$/, "Z"),
          limit: 200,
          cursor,
        },
      });
      for (const item of data?.items || []) {
        const itemId = item?.id ? String(item.id) : "";
        if (
          itemId &&
          String(item.parent_id || "") === String(parentTaskId) &&
          itemId !== String(parentTaskId) &&
          item.completed_at &&
          !seen.has(itemId)
        ) {
          seen.add(itemId);
          ids.push(itemId);
        }
      }
      cursor = data?.next_cursor || null;
      if (!cursor) {
        break;
      }
    }
    until = since;
  }
  return ids;
}

function openCleanupDialog() {
  if (!ensureConfigured() || state.isDeletingCompleted) {
    return;
  }
  el.cleanupMessage.textContent =
    "Alle abgeschlossenen Unteraufgaben deiner Einkaufsliste werden unwiderruflich aus Todoist gelöscht.";
  el.cleanupConfirmBtn.disabled = false;
  el.cleanupCancelBtn.disabled = false;
  openDialog(el.cleanupDialog);
}

async function runDeleteCompleted() {
  if (state.isDeletingCompleted) {
    return;
  }
  state.isDeletingCompleted = true;
  el.cleanupConfirmBtn.disabled = true;
  el.cleanupCancelBtn.disabled = true;
  el.cleanupMessage.textContent = "Suche erledigte Aufgaben...";

  try {
    const ids = await getCompletedSubtaskIds(state.shoppingTaskId);
    if (!ids.length) {
      el.cleanupDialog.close();
      showToast("Keine erledigten Aufgaben vorhanden.");
      return;
    }

    el.cleanupMessage.textContent = `Lösche ${ids.length} erledigte Aufgaben...`;
    const commands = ids.map((id) => ({
      type: "item_delete",
      uuid: randomUuid(),
      args: { id },
    }));
    await syncCommands(commands);

    el.cleanupDialog.close();
    await refreshTasks();
    showToast(
      ids.length === 1
        ? "1 erledigte Aufgabe endgültig gelöscht."
        : `${ids.length} erledigte Aufgaben endgültig gelöscht.`
    );
  } catch (error) {
    el.cleanupDialog.close();
    showToast(`Fehler beim Löschen erledigter Aufgaben: ${error.message}`);
  } finally {
    state.isDeletingCompleted = false;
    el.cleanupConfirmBtn.disabled = false;
    el.cleanupCancelBtn.disabled = false;
  }
}

function wireEvents() {
  el.refreshBtn.addEventListener("click", async () => {
    if (!ensureConfigured()) {
      return;
    }
    await Promise.all([loadShoppingTaskMeta(), refreshTasks({ showMessage: true })]);
  });

  el.sortBtn.addEventListener("click", sortItems);
  el.menuSortBtn.addEventListener("click", sortItems);

  el.settingsMenuBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    const willOpen = el.settingsMenu.hidden;
    el.settingsMenu.hidden = !willOpen;
    el.settingsMenuBtn.setAttribute("aria-expanded", String(willOpen));
  });

  document.addEventListener("click", (event) => {
    if (
      !el.settingsMenu.hidden &&
      !el.settingsMenu.contains(event.target) &&
      event.target !== el.settingsMenuBtn
    ) {
      closeSettingsMenu();
    }
  });

  el.menuConnectionBtn.addEventListener("click", openConnectionDialog);
  el.emptySetupBtn.addEventListener("click", openConnectionDialog);
  el.menuFavoritesBtn.addEventListener("click", openFavoritesDialog);
  el.menuCategoriesBtn.addEventListener("click", openCategoriesDialog);
  el.menuCleanupBtn.addEventListener("click", openCleanupDialog);
  el.menuAutoSortBtn.addEventListener("click", () => {
    state.autoSort = !state.autoSort;
    writeJsonStorage(STORAGE_KEYS.autoSort, state.autoSort);
    renderSettingsToggles();
    showToast(
      `Automatisch sortieren ${state.autoSort ? "aktiviert" : "deaktiviert"}.`
    );
  });
  el.menuAutoRefreshBtn.addEventListener("click", () => {
    state.autoRefresh = !state.autoRefresh;
    writeJsonStorage(STORAGE_KEYS.autoRefresh, state.autoRefresh);
    renderSettingsToggles();
    showToast(
      `Automatisch aktualisieren ${state.autoRefresh ? "aktiviert" : "deaktiviert"}.`
    );
  });
  el.menuAboutBtn.addEventListener("click", () => openDialog(el.aboutDialog));

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      handleFocusRefresh();
    }
  });
  window.addEventListener("focus", handleFocusRefresh);

  el.addForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const raw = el.taskInput.value.trim();
    if (!raw) {
      el.taskInput.focus();
      return;
    }
    if (!ensureConfigured()) {
      return;
    }
    const enriched = addProductEmoji(raw, state.catalog, getCustomEmojis());
    await addTaskText(enriched);
    el.taskInput.value = "";
    renderSuggestions();
    el.taskInput.focus();
  });

  el.taskInput.addEventListener("input", renderSuggestions);

  el.toggleTokenBtn.addEventListener("click", () => {
    el.tokenInput.type = el.tokenInput.type === "password" ? "text" : "password";
  });
  el.loadCandidatesBtn.addEventListener("click", loadShoppingCandidates);
  el.candidateFilterInput.addEventListener("input", renderCandidates);
  el.taskIdInput.addEventListener("input", () => {
    state.selectedCandidateId = el.taskIdInput.value.trim();
    if (state.candidates.length) {
      renderCandidates();
    }
  });
  el.saveConnectionBtn.addEventListener("click", saveConnection);

  el.favSubmitBtn.addEventListener("click", submitFavoriteForm);
  el.favCancelEditBtn.addEventListener("click", resetFavoriteForm);
  el.resetFavoritesBtn.addEventListener("click", () => {
    state.workingFavorites = (state.catalog.default_quick_add_items || []).map((i) => ({
      ...i,
    }));
    resetFavoriteForm();
    renderFavoritesManageList();
  });
  el.saveFavoritesBtn.addEventListener("click", () => {
    state.quickAddItems = state.workingFavorites.map((i) => ({ ...i }));
    writeJsonStorage(STORAGE_KEYS.quickAddItems, state.quickAddItems);
    renderQuickAddBar();
    el.favoritesDialog.close();
    showToast("Favoriten gespeichert.");
  });

  el.resetCategoriesBtn.addEventListener("click", () => {
    state.workingCategories = [...state.catalog.default_category_order];
    renderCategoriesManageList();
  });
  el.saveCategoriesBtn.addEventListener("click", () => {
    state.categoryOrder = normalizeCategoryOrder(state.workingCategories, state.catalog);
    writeJsonStorage(STORAGE_KEYS.categoryOrder, state.categoryOrder);
    el.categoriesDialog.close();
    showToast("Kategorien-Reihenfolge gespeichert.");
  });

  el.cleanupConfirmBtn.addEventListener("click", runDeleteCompleted);

  el.editTaskForm.addEventListener("submit", saveEditedTask);
  el.editTaskInput.addEventListener("input", () => {
    if (!el.editTaskError.hidden) {
      el.editTaskError.hidden = true;
      el.editTaskError.textContent = "";
    }
  });
  el.editTaskDialog.addEventListener("close", () => {
    state.editingTask = null;
  });
}

async function init() {
  setupDialogDismissSupport();
  wireEvents();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const response = await fetch("./catalog.json");
  if (!response.ok) {
    throw new Error("Katalog konnte nicht geladen werden.");
  }
  state.catalog = prepareCatalog(await response.json());

  el.aboutVersionText.textContent = `Version ${state.catalog.version} (Build ${state.catalog.build_number})`;
  if (state.catalog.github_repo_url) {
    el.aboutGithubLink.href = state.catalog.github_repo_url;
  }

  state.token = readStringStorage(STORAGE_KEYS.token);
  state.shoppingTaskId = readStringStorage(STORAGE_KEYS.taskId);
  state.categoryOrder = normalizeCategoryOrder(
    readJsonStorage(STORAGE_KEYS.categoryOrder),
    state.catalog
  );
  state.quickAddItems = normalizeQuickAddItems(
    readJsonStorage(STORAGE_KEYS.quickAddItems),
    state.catalog
  );
  state.autoSort = parseBoolPref(readJsonStorage(STORAGE_KEYS.autoSort), false);
  state.autoRefresh = parseBoolPref(readJsonStorage(STORAGE_KEYS.autoRefresh), false);
  renderSettingsToggles();

  renderTasks();
  await loadShoppingTaskMeta();

  if (isConfigured()) {
    await refreshTasks();
  } else {
    openConnectionDialog();
  }
}

init().catch((error) => {
  showToast(`Initialisierungsfehler: ${error.message}`);
});
