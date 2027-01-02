import {
  LIST_ROLES,
  addProductEmoji,
  buildCustomEmojiMap,
  buildHaushaltTaskPayload,
  buildMealTaskPayload,
  buildShoppingDueUpdatePayload,
  calculateShoppingTotal,
  categorizeItem,
  chipLabel,
  computeQuickDateString,
  estimateItemPrice,
  extractDueEditorValues,
  extractMealDescriptionParts,
  filterCandidates,
  filterEssensplanTasks,
  filterHaushaltTasks,
  findBestCandidateForRole,
  formatDueDateLabel,
  formatEuro,
  formatItemForList,
  getAutocompleteSuggestions,
  getEssensplanFilterCounts,
  getHaushaltFilterCounts,
  getPriorityMeta,
  getTaskDueInfo,
  getUpcomingDays,
  groupEssensplanTasks,
  groupHaushaltTasks,
  hasEmoji,
  incrementItemQuantity,
  mergeConfigIntoDescription,
  normalizeCategoryOrder,
  normalizeCompletedTasks,
  normalizeCustomPrices,
  normalizeItemName,
  normalizePriceKey,
  normalizeQuickAddItems,
  parseBoolPref,
  parseConfigFromDescription,
  parseEuroInput,
  parseTextWithLinks,
  partitionTasksByParent,
  planShoppingAddAction,
  prepareCatalog,
  sanitizeSyncedConfig,
  shouldTriggerAutoRefresh,
  sortCandidatesForRole,
  sortHaushaltTasks,
  sortTasks,
} from "./logic.js?v=12";
import {
  closeTask,
  createTask,
  deleteTask as apiDeleteTask,
  fetchAllCompletedSubtaskIds,
  fetchAllTasks,
  fetchProjects,
  fetchRecentCompletedByParents,
  fetchTask,
  randomUuid,
  reopenTask,
  syncCommands,
  updateTask,
} from "./todoist-api.js?v=12";

const STORAGE_KEYS = {
  token: "einkaufsliste.todoist_api_token",
  shoppingTaskId: "einkaufsliste.shopping_task_id",
  haushaltTaskId: "einkaufsliste.haushalt_task_id",
  essensplanTaskId: "einkaufsliste.essensplan_task_id",
  categoryOrder: "einkaufsliste.category_order",
  quickAddItems: "einkaufsliste.quick_add_items",
  customPrices: "einkaufsliste.custom_prices",
  showPrices: "einkaufsliste.show_prices",
  autoSort: "einkaufsliste.auto_sort",
  autoRefresh: "einkaufsliste.auto_refresh",
  configUpdatedAt: "einkaufsliste.config_updated_at",
  activeTab: "einkaufsliste.active_tab",
};

const TAB_ORDER = ["shopping", "haushalt", "essensplan"];

const state = {
  catalog: null,
  token: "",
  activeTab: "shopping",
  listIds: {
    shopping: "",
    haushalt: "",
    essensplan: "",
  },
  allTasks: [],
  parentTasks: {
    shopping: null,
    haushalt: null,
    essensplan: null,
  },
  tasksByTab: {
    shopping: [],
    haushalt: [],
    essensplan: [],
  },
  completedByTab: {
    shopping: [],
    haushalt: [],
    essensplan: [],
  },
  categoryOrder: [],
  quickAddItems: [],
  customPrices: {},
  showPrices: false,
  autoSort: false,
  autoRefresh: false,
  configUpdatedAt: "",
  lastSyncAt: 0,
  isAutoRefreshing: false,
  isDeletingCompleted: false,
  isSyncingConfig: false,
  swRegistration: null,
  toastTimer: null,

  // Dialog working state
  projects: [],
  candidates: [],
  draftListIds: {
    shopping: "",
    haushalt: "",
    essensplan: "",
  },
  pendingRemoteConfig: null,
  pickerRole: null,
  createFormRole: null,
  workingFavorites: [],
  editingFavoriteIndex: null,
  workingCategories: [],
  editingTask: null,
  editingTaskRole: "shopping",
  haushaltFilter: "all",
  expandedDescIds: new Set(),
  reschedulingTask: null,
  haushaltDialogMode: "create",
  haushaltEditingTask: null,
  haushaltInitialDueSig: "",
  haushaltPriority: 1,
  essensplanFilter: "all",
  planningMealTask: null,
  mealDialogMode: "create",
  mealEditingTask: null,
  mealInitialDueSig: "",
};

const el = {
  listTitle: document.getElementById("listTitle"),
  listSubtitle: document.getElementById("listSubtitle"),
  shoppingDateBtn: document.getElementById("shoppingDateBtn"),
  refreshBtn: document.getElementById("refreshBtn"),
  priceToggleBtn: document.getElementById("priceToggleBtn"),
  sortBtn: document.getElementById("sortBtn"),
  settingsMenuBtn: document.getElementById("settingsMenuBtn"),
  settingsMenu: document.getElementById("settingsMenu"),
  menuConnectionBtn: document.getElementById("menuConnectionBtn"),
  menuSortBtn: document.getElementById("menuSortBtn"),
  menuFavoritesBtn: document.getElementById("menuFavoritesBtn"),
  menuCategoriesBtn: document.getElementById("menuCategoriesBtn"),
  menuPricesBtn: document.getElementById("menuPricesBtn"),
  menuCleanupBtn: document.getElementById("menuCleanupBtn"),
  menuShoppingDivider: document.getElementById("menuShoppingDivider"),
  menuAutoSortBtn: document.getElementById("menuAutoSortBtn"),
  menuShowPricesBtn: document.getElementById("menuShowPricesBtn"),
  menuAutoRefreshBtn: document.getElementById("menuAutoRefreshBtn"),
  menuAboutBtn: document.getElementById("menuAboutBtn"),
  addForm: document.getElementById("addForm"),
  taskInput: document.getElementById("taskInput"),
  addWithDetailsBtn: document.getElementById("addWithDetailsBtn"),
  addSubmitBtn: document.getElementById("addSubmitBtn"),
  suggestionsRow: document.getElementById("suggestionsRow"),
  quickAddRow: document.getElementById("quickAddRow"),
  haushaltFilterRow: document.getElementById("haushaltFilterRow"),
  essensplanFilterRow: document.getElementById("essensplanFilterRow"),
  emptyState: document.getElementById("emptyState"),
  emptyIcon: document.getElementById("emptyIcon"),
  emptyTitle: document.getElementById("emptyTitle"),
  emptyDesc: document.getElementById("emptyDesc"),
  emptySetupBtn: document.getElementById("emptySetupBtn"),
  shoppingPriceSummary: document.getElementById("shoppingPriceSummary"),
  shoppingPriceTotal: document.getElementById("shoppingPriceTotal"),
  shoppingPriceMeta: document.getElementById("shoppingPriceMeta"),
  openPricesFromSummaryBtn: document.getElementById("openPricesFromSummaryBtn"),
  taskList: document.getElementById("taskList"),
  completedSection: document.getElementById("completedSection"),
  completedSummary: document.getElementById("completedSummary"),
  completedList: document.getElementById("completedList"),
  toast: document.getElementById("toast"),

  tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
  badges: {
    shopping: document.getElementById("badgeShopping"),
    haushalt: document.getElementById("badgeHaushalt"),
    essensplan: document.getElementById("badgeEssensplan"),
  },

  connectionDialog: document.getElementById("connectionDialog"),
  tokenInput: document.getElementById("tokenInput"),
  toggleTokenBtn: document.getElementById("toggleTokenBtn"),
  loadCandidatesBtn: document.getElementById("loadCandidatesBtn"),
  connectionStatus: document.getElementById("connectionStatus"),
  listSlotsContainer: document.getElementById("listSlotsContainer"),
  pickerPanel: document.getElementById("pickerPanel"),
  pickerTitle: document.getElementById("pickerTitle"),
  pickerCloseBtn: document.getElementById("pickerCloseBtn"),
  candidateFilterInput: document.getElementById("candidateFilterInput"),
  candidatesList: document.getElementById("candidatesList"),
  taskIdInput: document.getElementById("taskIdInput"),
  haushaltTaskIdInput: document.getElementById("haushaltTaskIdInput"),
  essensplanTaskIdInput: document.getElementById("essensplanTaskIdInput"),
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
  forceUpdateBtn: document.getElementById("forceUpdateBtn"),
  aboutGithubLink: document.getElementById("aboutGithubLink"),

  shoppingDateDialog: document.getElementById("shoppingDateDialog"),
  shoppingDateForm: document.getElementById("shoppingDateForm"),
  shoppingDateInput: document.getElementById("shoppingDateInput"),
  shoppingTimeInput: document.getElementById("shoppingTimeInput"),
  clearShoppingTimeBtn: document.getElementById("clearShoppingTimeBtn"),
  shoppingRecurrenceSelect: document.getElementById("shoppingRecurrenceSelect"),
  shoppingDateHint: document.getElementById("shoppingDateHint"),
  clearShoppingDateBtn: document.getElementById("clearShoppingDateBtn"),
  saveShoppingDateBtn: document.getElementById("saveShoppingDateBtn"),
  quickDateButtons: Array.from(document.querySelectorAll("[data-quick-date]")),

  rescheduleDialog: document.getElementById("rescheduleDialog"),
  rescheduleForm: document.getElementById("rescheduleForm"),
  rescheduleTaskTitle: document.getElementById("rescheduleTaskTitle"),
  rescheduleInstantButtons: Array.from(document.querySelectorAll("[data-instant-due]")),
  rescheduleDateInput: document.getElementById("rescheduleDateInput"),
  rescheduleTimeInput: document.getElementById("rescheduleTimeInput"),
  clearRescheduleTimeBtn: document.getElementById("clearRescheduleTimeBtn"),
  rescheduleRecurrenceSelect: document.getElementById("rescheduleRecurrenceSelect"),
  rescheduleHint: document.getElementById("rescheduleHint"),
  saveRescheduleBtn: document.getElementById("saveRescheduleBtn"),

  haushaltTaskDialog: document.getElementById("haushaltTaskDialog"),
  haushaltTaskDialogTitle: document.getElementById("haushaltTaskDialogTitle"),
  haushaltTaskForm: document.getElementById("haushaltTaskForm"),
  haushaltTitleInput: document.getElementById("haushaltTitleInput"),
  haushaltDescInput: document.getElementById("haushaltDescInput"),
  haushaltPriorityButtons: Array.from(document.querySelectorAll("[data-prio]")),
  haushaltDueButtons: Array.from(document.querySelectorAll("[data-haushalt-due]")),
  haushaltDateInput: document.getElementById("haushaltDateInput"),
  haushaltTimeInput: document.getElementById("haushaltTimeInput"),
  clearHaushaltTimeBtn: document.getElementById("clearHaushaltTimeBtn"),
  haushaltRecurrenceSelect: document.getElementById("haushaltRecurrenceSelect"),
  haushaltDueHint: document.getElementById("haushaltDueHint"),
  haushaltFormError: document.getElementById("haushaltFormError"),
  saveHaushaltTaskBtn: document.getElementById("saveHaushaltTaskBtn"),

  mealPlanDialog: document.getElementById("mealPlanDialog"),
  mealPlanForm: document.getElementById("mealPlanForm"),
  mealPlanTaskTitle: document.getElementById("mealPlanTaskTitle"),
  mealPlanDaysRow: document.getElementById("mealPlanDaysRow"),
  mealPlanDateInput: document.getElementById("mealPlanDateInput"),
  mealPlanTimeInput: document.getElementById("mealPlanTimeInput"),
  clearMealPlanTimeBtn: document.getElementById("clearMealPlanTimeBtn"),
  saveMealPlanBtn: document.getElementById("saveMealPlanBtn"),

  mealTaskDialog: document.getElementById("mealTaskDialog"),
  mealTaskDialogTitle: document.getElementById("mealTaskDialogTitle"),
  mealTaskForm: document.getElementById("mealTaskForm"),
  mealTitleInput: document.getElementById("mealTitleInput"),
  mealDialogDaysRow: document.getElementById("mealDialogDaysRow"),
  mealDateInput: document.getElementById("mealDateInput"),
  mealTimeInput: document.getElementById("mealTimeInput"),
  clearMealTimeBtn: document.getElementById("clearMealTimeBtn"),
  mealDescInput: document.getElementById("mealDescInput"),
  mealFormError: document.getElementById("mealFormError"),
  saveMealTaskBtn: document.getElementById("saveMealTaskBtn"),

  editTaskDialog: document.getElementById("editTaskDialog"),
  editTaskDialogTitle: document.getElementById("editTaskDialogTitle"),
  editTaskLabel: document.getElementById("editTaskLabel"),
  editTaskForm: document.getElementById("editTaskForm"),
  editTaskInput: document.getElementById("editTaskInput"),
  editTaskPriceWrap: document.getElementById("editTaskPriceWrap"),
  editTaskPriceInput: document.getElementById("editTaskPriceInput"),
  clearEditTaskPriceBtn: document.getElementById("clearEditTaskPriceBtn"),
  editTaskPriceHint: document.getElementById("editTaskPriceHint"),
  editTaskError: document.getElementById("editTaskError"),
  saveEditTaskBtn: document.getElementById("saveEditTaskBtn"),

  pricesDialog: document.getElementById("pricesDialog"),
  pricesForm: document.getElementById("pricesForm"),
  priceNameInput: document.getElementById("priceNameInput"),
  priceAmountInput: document.getElementById("priceAmountInput"),
  priceSubmitBtn: document.getElementById("priceSubmitBtn"),
  priceFormError: document.getElementById("priceFormError"),
  pricesCurrentList: document.getElementById("pricesCurrentList"),
  pricesCustomList: document.getElementById("pricesCustomList"),
  resetCustomPricesBtn: document.getElementById("resetCustomPricesBtn"),
};

function isConfigured() {
  return Boolean(state.token.trim() && state.listIds.shopping.trim());
}

function isTabLinked(tab = state.activeTab) {
  return Boolean(state.token.trim() && state.listIds[tab]?.trim());
}

function getActiveListId() {
  return state.listIds[state.activeTab] || "";
}

function getActiveTasks() {
  return state.tasksByTab[state.activeTab] || [];
}

function getActiveCompleted() {
  return state.completedByTab[state.activeTab] || [];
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

function formatDueBadge(due) {
  return formatDueDateLabel(due, { longWeekday: false });
}

function getHeaderTitleForTab(tab) {
  const parent = state.parentTasks[tab];
  if (parent?.content) {
    return parent.content;
  }
  return LIST_ROLES[tab]?.defaultTitle || "Einkaufsliste";
}

function getHeaderSubtitleForTab(tab) {
  if (!isConfigured()) {
    return "Nicht verbunden";
  }
  if (!isTabLinked(tab)) {
    return "Noch nicht verknüpft";
  }
  const openCount = (state.tasksByTab[tab] || []).length;
  const completedCount = (state.completedByTab[tab] || []).length;
  if (tab === "haushalt") {
    const overdueCount = getHaushaltFilterCounts(state.tasksByTab.haushalt).overdue;
    if (openCount === 0 && completedCount === 0) {
      return "Todoist Haushalt";
    }
    const parts = [`${openCount} offen`];
    if (overdueCount > 0) {
      parts.push(`${overdueCount} überfällig`);
    } else if (completedCount > 0) {
      parts.push(`${completedCount} erledigt`);
    }
    return parts.join(" · ");
  }
  if (tab === "essensplan") {
    const meals = state.tasksByTab.essensplan || [];
    if (!meals.length && !completedCount) {
      return "Todoist Essensplan";
    }
    const todayMeals = meals.filter((m) => getTaskDueInfo(m.due).dayDiff === 0);
    if (todayMeals.length) {
      const extra = todayMeals.length > 1 ? ` (+${todayMeals.length - 1})` : "";
      return `Heute: ${todayMeals[0].content}${extra}`;
    }
    const counts = getEssensplanFilterCounts(meals);
    const plannedCount = counts.all - counts.ideas;
    const parts = [];
    if (plannedCount > 0) {
      parts.push(`${plannedCount} geplant`);
    }
    if (counts.ideas > 0) {
      parts.push(counts.ideas === 1 ? "1 Idee" : `${counts.ideas} Ideen`);
    }
    return parts.join(" · ") || "Todoist Essensplan";
  }
  if (openCount === 0 && completedCount === 0) {
    return `Todoist ${LIST_ROLES[tab].label}`;
  }
  return `${openCount} offen${completedCount ? ` · ${completedCount} erledigt` : ""}`;
}

function updateHeaderAndChrome() {
  const tab = state.activeTab;
  const isShopping = tab === "shopping";
  const isHaushalt = tab === "haushalt";
  const isEssensplan = tab === "essensplan";
  const linked = isTabLinked(tab);

  el.listTitle.textContent = getHeaderTitleForTab(tab);

  if (isShopping && linked) {
    const dueLabel = formatDueDateLabel(state.parentTasks.shopping?.due, {
      longWeekday: true,
    });
    el.listSubtitle.hidden = true;
    el.shoppingDateBtn.hidden = false;
    el.shoppingDateBtn.textContent = dueLabel
      ? `📅 ${dueLabel}`
      : "📅 Einkaufsdatum setzen";
  } else {
    el.listSubtitle.textContent = getHeaderSubtitleForTab(tab);
    el.listSubtitle.hidden = false;
    el.shoppingDateBtn.hidden = true;
  }

  el.priceToggleBtn.hidden = !(isShopping && linked);
  el.sortBtn.hidden = !isShopping;
  el.menuSortBtn.hidden = !isShopping;
  el.menuFavoritesBtn.hidden = !isShopping;
  el.menuCategoriesBtn.hidden = !isShopping;
  el.menuPricesBtn.hidden = !isShopping;
  el.menuAutoSortBtn.hidden = !isShopping;
  el.menuShowPricesBtn.hidden = !isShopping;
  el.menuShoppingDivider.hidden = false;

  const listLabel = LIST_ROLES[tab]?.label || "Liste";
  el.menuCleanupBtn.textContent = `🧹 Erledigte löschen (${listLabel})`;

  if (isShopping) {
    el.taskInput.placeholder = "Artikel hinzufügen (z. B. Milch)...";
    el.taskInput.setAttribute("aria-label", "Artikel hinzufügen");
  } else if (tab === "haushalt") {
    el.taskInput.placeholder = "Haushalts-Aufgabe hinzufügen...";
    el.taskInput.setAttribute("aria-label", "Haushalts-Aufgabe hinzufügen");
  } else {
    el.taskInput.placeholder = "Gericht / Idee hinzufügen...";
    el.taskInput.setAttribute("aria-label", "Gericht hinzufügen");
  }

  el.addForm.hidden = !linked;
  el.addWithDetailsBtn.hidden = !((isHaushalt || isEssensplan) && linked);
  el.addWithDetailsBtn.title = isEssensplan
    ? "Gericht mit Tag, Zutaten & Rezept-Link anlegen"
    : "Mit Datum, Priorität & Notiz anlegen";
  el.quickAddRow.hidden = !(isShopping && linked);
  el.haushaltFilterRow.hidden = !(isHaushalt && linked);
  el.essensplanFilterRow.hidden = !(isEssensplan && linked);
  if (!isShopping || !linked) {
    el.suggestionsRow.hidden = true;
  }

  for (const btn of el.tabButtons) {
    const btnTab = btn.dataset.tab;
    if (btnTab === tab) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  }

  for (const role of TAB_ORDER) {
    const badge = el.badges[role];
    const count = isTabLinked(role) ? (state.tasksByTab[role] || []).length : 0;
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }
}

function renderSettingsToggles() {
  el.menuAutoSortBtn.setAttribute("aria-checked", String(state.autoSort));
  el.menuShowPricesBtn.setAttribute("aria-checked", String(state.showPrices));
  el.menuAutoRefreshBtn.setAttribute("aria-checked", String(state.autoRefresh));
  el.priceToggleBtn.setAttribute("aria-pressed", String(state.showPrices));
  const priceToggleLabel = state.showPrices
    ? "Preise ausblenden"
    : "Preise anzeigen";
  el.priceToggleBtn.title = priceToggleLabel;
  el.priceToggleBtn.setAttribute("aria-label", priceToggleLabel);
}

function renderQuickAddBar() {
  if (state.activeTab !== "shopping" || !isTabLinked("shopping")) {
    el.quickAddRow.innerHTML = "";
    return;
  }
  const customEmojis = getCustomEmojis();
  const shoppingTasks = state.tasksByTab.shopping || [];
  const existingSet = new Set(shoppingTasks.map((t) => normalizeItemName(t.content)));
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
  if (state.activeTab !== "shopping" || !isTabLinked("shopping")) {
    el.suggestionsRow.innerHTML = "";
    el.suggestionsRow.hidden = true;
    return;
  }
  const query = el.taskInput.value || "";
  const suggestions = getAutocompleteSuggestions(
    query,
    state.quickAddItems,
    state.catalog,
    (state.tasksByTab.shopping || []).map((t) => t.content),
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
      await addShoppingItemText(suggestion, { enrich: false });
      el.taskInput.value = "";
      renderSuggestions();
      el.taskInput.focus();
    });
    el.suggestionsRow.appendChild(btn);
  }
  el.suggestionsRow.hidden = false;
}

function renderEmptyState() {
  if (!isConfigured()) {
    el.emptyIcon.textContent = "🛒";
    el.emptyTitle.textContent = "Todoist ist noch nicht eingerichtet";
    el.emptyDesc.textContent =
      "Hinterlege deinen Todoist API-Token lokal im Browser und verknüpfe deine Einkaufsliste (sowie optional Haushalt und Essensplan).";
    el.emptySetupBtn.textContent = "Todoist jetzt einrichten";
    el.emptyState.hidden = false;
    return true;
  }

  if (!isTabLinked(state.activeTab)) {
    const role = LIST_ROLES[state.activeTab];
    el.emptyIcon.textContent = role.icon;
    el.emptyTitle.textContent = `${role.label} ist noch nicht verknüpft`;
    el.emptyDesc.textContent = `Wähle eine bestehende Todoist-Aufgabe für „${role.label}“ aus oder lege sie direkt neu in Todoist an.`;
    el.emptySetupBtn.textContent = "Jetzt verknüpfen oder anlegen";
    el.emptyState.hidden = false;
    return true;
  }

  el.emptyState.hidden = true;
  return false;
}

function buildOpenTaskCard(task, tab, priceEstimate = null) {
  const li = document.createElement("li");
  li.className = "task-card";

  const checkBtn = document.createElement("button");
  checkBtn.type = "button";
  checkBtn.className = "check-btn";
  checkBtn.title = "Abhaken";
  checkBtn.setAttribute("aria-label", `Abhaken: ${task.content}`);
  checkBtn.textContent = "✓";
  checkBtn.addEventListener("click", () => handleCompleteTask(task, tab));

  const main = document.createElement("div");
  main.className = "task-main";

  const title = document.createElement("div");
  title.className = "task-title";
  title.textContent = task.content;
  main.appendChild(title);

  if (tab === "shopping") {
    const category = categorizeItem(task.content, state.catalog);
    const meta = document.createElement("div");
    meta.className = "task-meta";

    const cat = document.createElement("span");
    cat.className = "task-category";
    cat.textContent = `${category.emoji} ${category.label}`;
    meta.appendChild(cat);

    if (state.showPrices) {
      const priceBtn = document.createElement("button");
      priceBtn.type = "button";
      if (priceEstimate) {
        const prefix = priceEstimate.source === "custom" ? "" : "~";
        priceBtn.className = `task-price-btn${priceEstimate.source === "custom" ? " is-custom" : ""}`;
        if (priceEstimate.quantity > 1) {
          priceBtn.textContent = `${priceEstimate.quantity}× ${formatEuro(priceEstimate.unitPrice)} = ${prefix}${formatEuro(priceEstimate.totalPrice)}`;
        } else {
          priceBtn.textContent = `${prefix}${formatEuro(priceEstimate.unitPrice)}`;
        }
        const sourceText =
          priceEstimate.source === "custom"
            ? "Eigener Preis"
            : `Katalog: ${priceEstimate.label}`;
        priceBtn.title = `${sourceText} — tippen zum Anpassen`;
        priceBtn.setAttribute("aria-label", `Preis ändern für ${task.content}: ${priceBtn.textContent}`);
      } else {
        priceBtn.className = "task-price-btn is-missing";
        priceBtn.textContent = "+ Preis";
        priceBtn.title = "Stückpreis hinterlegen";
        priceBtn.setAttribute("aria-label", `Preis hinterlegen für ${task.content}`);
      }
      priceBtn.addEventListener("click", () =>
        openEditTaskDialog(task, "shopping", { focusPrice: true })
      );
      meta.appendChild(priceBtn);
    }

    main.appendChild(meta);
  } else {
    const dueLabel = formatDueBadge(task.due);
    const desc = String(task.description || "").trim();
    if (dueLabel) {
      const meta = document.createElement("div");
      meta.className = "task-meta";
      const dueBadge = document.createElement("span");
      dueBadge.className = "task-due-badge";
      dueBadge.textContent = dueLabel;
      meta.appendChild(dueBadge);
      main.appendChild(meta);
    }
    if (desc) {
      const preview = document.createElement("div");
      preview.className = "task-desc-preview";
      preview.textContent = desc.replace(/\s+/g, " ");
      main.appendChild(preview);
    }
  }

  const actions = document.createElement("div");
  actions.className = "task-actions";

  if (tab === "shopping") {
    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.className = "icon-btn";
    incBtn.title = "Menge erhöhen";
    incBtn.setAttribute("aria-label", `Menge erhöhen: ${task.content}`);
    incBtn.textContent = "+";
    incBtn.addEventListener("click", () => incrementTaskQuantity(task));
    actions.appendChild(incBtn);
  }

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "icon-btn";
  editBtn.title = "Bearbeiten";
  editBtn.setAttribute("aria-label", `Bearbeiten: ${task.content}`);
  editBtn.textContent = "✎";
  editBtn.addEventListener("click", () => openEditTaskDialog(task, tab));

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon-btn";
  delBtn.title = "Endgültig entfernen";
  delBtn.setAttribute("aria-label", `Entfernen: ${task.content}`);
  delBtn.textContent = "🗑";
  delBtn.addEventListener("click", () => handleDeleteTask(task, tab));

  actions.append(editBtn, delBtn);
  li.append(checkBtn, main, actions);
  return li;
}

function buildCompletedTaskCard(item, tab) {
  const li = document.createElement("li");
  li.className = "task-card is-completed";

  const checkBtn = document.createElement("button");
  checkBtn.type = "button";
  checkBtn.className = "check-btn is-checked";
  checkBtn.title = "Wieder aktivieren";
  checkBtn.setAttribute("aria-label", `Wieder aktivieren: ${item.content}`);
  checkBtn.textContent = "✓";
  checkBtn.addEventListener("click", () => handleReopenTask(item, tab));

  const main = document.createElement("div");
  main.className = "task-main";
  main.title = "Tippen zum Wieder-Aktivieren";
  main.addEventListener("click", () => handleReopenTask(item, tab));

  const title = document.createElement("div");
  title.className = "task-title";
  title.textContent = item.content;
  main.appendChild(title);

  const actions = document.createElement("div");
  actions.className = "task-actions";

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon-btn icon-btn-subtle";
  delBtn.title = "Endgültig löschen";
  delBtn.setAttribute("aria-label", `Endgültig löschen: ${item.content}`);
  delBtn.textContent = "🗑";
  delBtn.addEventListener("click", () => handleDeleteCompletedTask(item, tab));

  actions.appendChild(delBtn);
  li.append(checkBtn, main, actions);
  return li;
}

function renderCompletedSection(tab) {
  const completed = state.completedByTab[tab] || [];
  el.completedList.innerHTML = "";
  if (!isTabLinked(tab) || !completed.length) {
    el.completedSection.hidden = true;
    return;
  }
  el.completedSummary.textContent = `Erledigt (${completed.length})`;
  for (const item of completed) {
    el.completedList.appendChild(buildCompletedTaskCard(item, tab));
  }
  el.completedSection.hidden = false;
}

function renderLinkedDescription(container, text, taskId, extraClass = "") {
  const clean = String(text || "").trim();
  if (!clean) {
    return;
  }
  const elDesc = document.createElement("div");
  const isExpanded = state.expandedDescIds.has(String(taskId));
  const shouldClamp = !isExpanded && (clean.length > 100 || clean.includes("\n"));
  elDesc.className = `task-desc${extraClass ? ` ${extraClass}` : ""}${shouldClamp ? " is-clamped" : ""}`;
  elDesc.title = isExpanded ? "Tippen zum Einklappen" : "Tippen zum Anzeigen";

  const tokens = parseTextWithLinks(clean);
  for (const token of tokens) {
    if (token.type === "link") {
      const a = document.createElement("a");
      a.href = token.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = token.label;
      a.addEventListener("click", (event) => event.stopPropagation());
      elDesc.appendChild(a);
    } else {
      elDesc.appendChild(document.createTextNode(token.value));
    }
  }

  elDesc.addEventListener("click", () => {
    const id = String(taskId);
    if (state.expandedDescIds.has(id)) {
      state.expandedDescIds.delete(id);
    } else {
      state.expandedDescIds.add(id);
    }
    renderActiveView();
  });

  container.appendChild(elDesc);
}

const HAUSHALT_FILTER_DEFS = [
  { id: "all", label: "Alle" },
  { id: "overdue", label: "Überfällig", dangerWhenNonZero: true },
  { id: "today", label: "Heute" },
  { id: "important", label: "Wichtig" },
  { id: "noDate", label: "Ohne Datum" },
];

function renderHaushaltFilterBar() {
  if (state.activeTab !== "haushalt" || !isTabLinked("haushalt")) {
    el.haushaltFilterRow.innerHTML = "";
    return;
  }
  const counts = getHaushaltFilterCounts(state.tasksByTab.haushalt);
  el.haushaltFilterRow.innerHTML = "";

  for (const def of HAUSHALT_FILTER_DEFS) {
    const count = counts[def.id] || 0;
    const btn = document.createElement("button");
    btn.type = "button";
    const isDanger = def.dangerWhenNonZero && count > 0;
    btn.className = `chip${isDanger ? " chip-danger" : ""}`;
    btn.setAttribute("aria-pressed", String(state.haushaltFilter === def.id));
    btn.textContent = `${def.label} (${count})`;
    btn.addEventListener("click", () => {
      state.haushaltFilter = def.id;
      renderActiveView();
    });
    el.haushaltFilterRow.appendChild(btn);
  }
}

function buildHaushaltTaskCard(task) {
  const prio = getPriorityMeta(task.priority);
  const dueInfo = getTaskDueInfo(task.due);

  const li = document.createElement("li");
  li.className = "task-card";

  const checkBtn = document.createElement("button");
  checkBtn.type = "button";
  checkBtn.className = `check-btn prio-${prio.colorKey}`;
  checkBtn.title = `Abhaken (${prio.shortLabel})`;
  checkBtn.setAttribute("aria-label", `Abhaken: ${task.content}`);
  checkBtn.textContent = "✓";
  checkBtn.addEventListener("click", () => handleCompleteTask(task, "haushalt"));

  const main = document.createElement("div");
  main.className = "task-main";

  const title = document.createElement("div");
  title.className = "task-title";
  title.textContent = task.content;
  main.appendChild(title);

  const dueLabel = formatDueBadge(task.due);
  const showPrioBadge = prio.apiValue >= 2;
  if (dueLabel || showPrioBadge) {
    const meta = document.createElement("div");
    meta.className = "task-meta";
    if (dueLabel) {
      const dueBadge = document.createElement("span");
      const toneClass = dueInfo.isOverdue
        ? "is-overdue"
        : dueInfo.isToday
          ? "is-today"
          : "is-upcoming";
      dueBadge.className = `task-due-badge ${toneClass}`;
      dueBadge.textContent = dueLabel;
      meta.appendChild(dueBadge);
    }
    if (showPrioBadge) {
      const prioBadge = document.createElement("span");
      prioBadge.className = `prio-badge prio-${prio.colorKey}`;
      prioBadge.textContent = prio.shortLabel;
      meta.appendChild(prioBadge);
    }
    main.appendChild(meta);
  }

  renderLinkedDescription(main, task.description, task.id);

  const actions = document.createElement("div");
  actions.className = "task-actions";

  const planBtn = document.createElement("button");
  planBtn.type = "button";
  planBtn.className = "icon-btn";
  planBtn.title = "Planen / umplanen";
  planBtn.setAttribute("aria-label", `Planen: ${task.content}`);
  planBtn.textContent = "📅";
  planBtn.addEventListener("click", () => openRescheduleDialog(task));

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "icon-btn";
  editBtn.title = "Bearbeiten";
  editBtn.setAttribute("aria-label", `Bearbeiten: ${task.content}`);
  editBtn.textContent = "✎";
  editBtn.addEventListener("click", () => openHaushaltTaskDialog(task));

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon-btn";
  delBtn.title = "Endgültig entfernen";
  delBtn.setAttribute("aria-label", `Entfernen: ${task.content}`);
  delBtn.textContent = "🗑";
  delBtn.addEventListener("click", () => handleDeleteTask(task, "haushalt"));

  actions.append(planBtn, editBtn, delBtn);
  li.append(checkBtn, main, actions);
  return li;
}

function renderHaushaltTasks(allHaushaltTasks) {
  const filtered = filterHaushaltTasks(allHaushaltTasks, state.haushaltFilter);
  if (!filtered.length) {
    const emptyHint = document.createElement("li");
    emptyHint.className = "hint";
    emptyHint.style.textAlign = "center";
    emptyHint.style.padding = "18px 8px";
    emptyHint.textContent =
      state.haushaltFilter === "all"
        ? "Keine offenen Haushalts-Aufgaben."
        : "Keine Aufgaben in diesem Filter.";
    el.taskList.appendChild(emptyHint);
    return;
  }

  if (state.haushaltFilter === "all") {
    const groups = groupHaushaltTasks(filtered);
    for (const group of groups) {
      const header = document.createElement("li");
      header.className = `task-group-header is-${group.tone}`;
      const labelSpan = document.createElement("span");
      labelSpan.textContent = group.label;
      const countSpan = document.createElement("span");
      countSpan.className = "task-group-count";
      countSpan.textContent = String(group.tasks.length);
      header.append(labelSpan, countSpan);
      el.taskList.appendChild(header);

      for (const task of group.tasks) {
        el.taskList.appendChild(buildHaushaltTaskCard(task));
      }
    }
    return;
  }

  const sorted = sortHaushaltTasks(filtered);
  for (const task of sorted) {
    el.taskList.appendChild(buildHaushaltTaskCard(task));
  }
}

const ESSENSPLAN_FILTER_DEFS = [
  { id: "all", label: "Alle" },
  { id: "week", label: "Diese Woche" },
  { id: "ideas", label: "Ideen" },
  { id: "recipes", label: "Mit Link" },
];

function renderEssensplanFilterBar() {
  if (state.activeTab !== "essensplan" || !isTabLinked("essensplan")) {
    el.essensplanFilterRow.innerHTML = "";
    return;
  }
  const counts = getEssensplanFilterCounts(state.tasksByTab.essensplan);
  el.essensplanFilterRow.innerHTML = "";

  for (const def of ESSENSPLAN_FILTER_DEFS) {
    const count = counts[def.id] || 0;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.setAttribute("aria-pressed", String(state.essensplanFilter === def.id));
    btn.textContent = `${def.label} (${count})`;
    btn.addEventListener("click", () => {
      state.essensplanFilter = def.id;
      renderActiveView();
    });
    el.essensplanFilterRow.appendChild(btn);
  }
}

function buildEssensplanTaskCard(task, groupId) {
  const { links, textWithoutBareLinks } = extractMealDescriptionParts(task.description);
  const dueInfo = getTaskDueInfo(task.due);

  const li = document.createElement("li");
  li.className = "task-card";

  const checkBtn = document.createElement("button");
  checkBtn.type = "button";
  checkBtn.className = "check-btn";
  checkBtn.title = "Abhaken";
  checkBtn.setAttribute("aria-label", `Abhaken: ${task.content}`);
  checkBtn.textContent = "✓";
  checkBtn.addEventListener("click", () => handleCompleteTask(task, "essensplan"));

  const main = document.createElement("div");
  main.className = "task-main";

  const title = document.createElement("div");
  title.className = "task-title";
  title.textContent = task.content;
  main.appendChild(title);

  if (groupId === "overdue") {
    const meta = document.createElement("div");
    meta.className = "task-meta";
    const dueBadge = document.createElement("span");
    dueBadge.className = "task-due-badge is-overdue";
    dueBadge.textContent = formatDueBadge(task.due);
    meta.appendChild(dueBadge);
    main.appendChild(meta);
  } else if (dueInfo.hasTime && dueInfo.dateObj) {
    const hh = String(dueInfo.dateObj.getHours()).padStart(2, "0");
    const mm = String(dueInfo.dateObj.getMinutes()).padStart(2, "0");
    const meta = document.createElement("div");
    meta.className = "task-meta";
    const timeBadge = document.createElement("span");
    timeBadge.className = `task-due-badge${dueInfo.dayDiff === 0 ? " is-today" : " is-upcoming"}`;
    timeBadge.textContent = `🕐 ${hh}:${mm}`;
    meta.appendChild(timeBadge);
    main.appendChild(meta);
  }

  if (textWithoutBareLinks) {
    renderLinkedDescription(main, textWithoutBareLinks, task.id, "meal-desc");
  }

  if (links.length) {
    const linksWrap = document.createElement("div");
    linksWrap.className = "recipe-links";
    for (const link of links) {
      const a = document.createElement("a");
      a.className = "recipe-link-btn";
      a.href = link.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = `🔗 ${link.label} ↗`;
      a.addEventListener("click", (event) => event.stopPropagation());
      linksWrap.appendChild(a);
    }
    main.appendChild(linksWrap);
  }

  const actions = document.createElement("div");
  actions.className = "task-actions";

  const planBtn = document.createElement("button");
  planBtn.type = "button";
  planBtn.className = "icon-btn";
  planBtn.title = "Tag einplanen";
  planBtn.setAttribute("aria-label", `Einplanen: ${task.content}`);
  planBtn.textContent = "📅";
  planBtn.addEventListener("click", () => openMealPlanDialog(task));

  const editBtn = document.createElement("button");
  editBtn.type = "button";
  editBtn.className = "icon-btn";
  editBtn.title = "Bearbeiten";
  editBtn.setAttribute("aria-label", `Bearbeiten: ${task.content}`);
  editBtn.textContent = "✎";
  editBtn.addEventListener("click", () => openMealTaskDialog(task));

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon-btn";
  delBtn.title = "Endgültig entfernen";
  delBtn.setAttribute("aria-label", `Entfernen: ${task.content}`);
  delBtn.textContent = "🗑";
  delBtn.addEventListener("click", () => handleDeleteTask(task, "essensplan"));

  actions.append(planBtn, editBtn, delBtn);
  li.append(checkBtn, main, actions);
  return li;
}

function renderEssensplanTasks(allMeals) {
  const filtered = filterEssensplanTasks(allMeals, state.essensplanFilter);
  if (!filtered.length) {
    const emptyHint = document.createElement("li");
    emptyHint.className = "hint";
    emptyHint.style.textAlign = "center";
    emptyHint.style.padding = "18px 8px";
    emptyHint.textContent =
      state.essensplanFilter === "all"
        ? "Noch keine Gerichte im Essensplan."
        : "Keine Gerichte in diesem Filter.";
    el.taskList.appendChild(emptyHint);
    return;
  }

  const groups = groupEssensplanTasks(filtered);
  for (const group of groups) {
    const header = document.createElement("li");
    header.className = `task-group-header is-${group.tone}`;
    const labelSpan = document.createElement("span");
    labelSpan.textContent = group.label;
    const countSpan = document.createElement("span");
    countSpan.className = "task-group-count";
    countSpan.textContent = String(group.tasks.length);
    header.append(labelSpan, countSpan);
    el.taskList.appendChild(header);

    for (const task of group.tasks) {
      el.taskList.appendChild(buildEssensplanTaskCard(task, group.id));
    }
  }
}

function renderShoppingPriceSummary(summary) {
  if (!summary || summary.totalCount === 0) {
    el.shoppingPriceSummary.hidden = true;
    return;
  }
  el.shoppingPriceTotal.textContent =
    summary.pricedCount > 0 ? `~${formatEuro(summary.total)}` : "—";

  const parts = [];
  if (summary.unpricedCount > 0) {
    parts.push(`${summary.pricedCount}/${summary.totalCount} Artikel`);
    parts.push(`${summary.unpricedCount} ohne Preis`);
  } else {
    parts.push(
      summary.totalCount === 1 ? "1 Artikel" : `${summary.totalCount} Artikel`
    );
  }
  if (summary.totalUnits > summary.totalCount) {
    parts.push(`${summary.totalUnits} Stk.`);
  }
  el.shoppingPriceMeta.textContent = parts.join(" · ");
  el.shoppingPriceSummary.hidden = false;
}

function renderActiveView() {
  updateHeaderAndChrome();
  el.taskList.innerHTML = "";

  const tab = state.activeTab;
  const showingEmpty = renderEmptyState();
  renderQuickAddBar();
  renderHaushaltFilterBar();
  renderEssensplanFilterBar();

  if (showingEmpty) {
    el.shoppingPriceSummary.hidden = true;
    el.completedSection.hidden = true;
    return;
  }

  const tasks = getActiveTasks();
  if (tab === "haushalt") {
    el.shoppingPriceSummary.hidden = true;
    renderHaushaltTasks(tasks);
  } else if (tab === "essensplan") {
    el.shoppingPriceSummary.hidden = true;
    renderEssensplanTasks(tasks);
  } else if (!tasks.length) {
    el.shoppingPriceSummary.hidden = true;
    const emptyHint = document.createElement("li");
    emptyHint.className = "hint";
    emptyHint.style.textAlign = "center";
    emptyHint.style.padding = "18px 8px";
    emptyHint.textContent = "Keine offenen Artikel auf dieser Einkaufsliste.";
    el.taskList.appendChild(emptyHint);
  } else if (state.showPrices) {
    const summary = calculateShoppingTotal(
      tasks,
      state.catalog,
      state.customPrices
    );
    renderShoppingPriceSummary(summary);
    for (const task of tasks) {
      el.taskList.appendChild(
        buildOpenTaskCard(task, tab, summary.byTaskId[String(task.id)] || null)
      );
    }
  } else {
    el.shoppingPriceSummary.hidden = true;
    for (const task of tasks) {
      el.taskList.appendChild(buildOpenTaskCard(task, tab, null));
    }
  }

  renderCompletedSection(tab);
}

function setActiveTab(tab) {
  if (!TAB_ORDER.includes(tab)) {
    return;
  }
  state.activeTab = tab;
  writeStringStorage(STORAGE_KEYS.activeTab, tab);
  renderActiveView();
  if (tab === "shopping") {
    renderSuggestions();
  }
}

function applyPartition() {
  const { parents, tasksByTab } = partitionTasksByParent(state.allTasks, state.listIds);
  state.parentTasks = parents;
  state.tasksByTab = tasksByTab;
}

function persistLocalConfig() {
  writeStringStorage(STORAGE_KEYS.shoppingTaskId, state.listIds.shopping);
  writeStringStorage(STORAGE_KEYS.haushaltTaskId, state.listIds.haushalt);
  writeStringStorage(STORAGE_KEYS.essensplanTaskId, state.listIds.essensplan);
  writeJsonStorage(STORAGE_KEYS.categoryOrder, state.categoryOrder);
  writeJsonStorage(STORAGE_KEYS.quickAddItems, state.quickAddItems);
  writeJsonStorage(STORAGE_KEYS.customPrices, state.customPrices);
  writeJsonStorage(STORAGE_KEYS.showPrices, state.showPrices);
  writeJsonStorage(STORAGE_KEYS.autoSort, state.autoSort);
  writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
}

function buildSyncedConfigPayload() {
  return sanitizeSyncedConfig(
    {
      v: 1,
      updatedAt: state.configUpdatedAt,
      lists: {
        haushalt: state.listIds.haushalt,
        essensplan: state.listIds.essensplan,
      },
      categoryOrder: state.categoryOrder,
      favorites: state.quickAddItems,
      customPrices: state.customPrices,
      showPrices: state.showPrices,
      autoSort: state.autoSort,
    },
    state.catalog
  );
}

function shouldAdoptRemoteConfig(remoteCfg, localUpdatedAt) {
  if (!remoteCfg || typeof remoteCfg !== "object") {
    return false;
  }
  const remoteTs = Date.parse(remoteCfg.updatedAt || "");
  const localTs = Date.parse(localUpdatedAt || "");
  if (!localUpdatedAt) {
    return true;
  }
  if (!Number.isNaN(remoteTs) && Number.isNaN(localTs)) {
    return true;
  }
  if (!Number.isNaN(remoteTs) && !Number.isNaN(localTs)) {
    return remoteTs > localTs;
  }
  return false;
}

function adoptRemoteConfig(rawRemote) {
  const normalized = sanitizeSyncedConfig(rawRemote, state.catalog);
  state.listIds.haushalt = normalized.lists.haushalt;
  state.listIds.essensplan = normalized.lists.essensplan;
  state.categoryOrder = normalized.categoryOrder;
  state.quickAddItems = normalized.favorites;
  state.customPrices = normalized.customPrices;
  state.showPrices = normalized.showPrices;
  state.autoSort = normalized.autoSort;
  state.configUpdatedAt = normalized.updatedAt || new Date().toISOString();
  persistLocalConfig();
  renderSettingsToggles();
}

async function syncConfigToShoppingTask({ silent = true } = {}) {
  if (!isConfigured() || state.isSyncingConfig) {
    return false;
  }
  state.isSyncingConfig = true;
  try {
    const shoppingId = state.listIds.shopping;
    const freshTask = await fetchTask(shoppingId, state.token);
    const mergedDescription = mergeConfigIntoDescription(
      freshTask?.description || "",
      buildSyncedConfigPayload()
    );
    if (mergedDescription === (freshTask?.description || "")) {
      return true;
    }
    await updateTask(shoppingId, { description: mergedDescription }, state.token);
    if (state.parentTasks.shopping && String(state.parentTasks.shopping.id) === shoppingId) {
      state.parentTasks.shopping = {
        ...state.parentTasks.shopping,
        description: mergedDescription,
      };
    }
    return true;
  } catch (error) {
    if (!silent) {
      showToast(`Sync-Fehler: ${error.message}`);
    }
    return false;
  } finally {
    state.isSyncingConfig = false;
  }
}

async function refreshRecentCompleted({ silentErrors = true } = {}) {
  if (!isConfigured()) {
    state.completedByTab = { shopping: [], haushalt: [], essensplan: [] };
    return;
  }
  const activeParentIds = TAB_ORDER.map((role) => state.listIds[role]).filter(Boolean);
  if (!activeParentIds.length) {
    return;
  }
  try {
    const grouped = await fetchRecentCompletedByParents(activeParentIds, state.token, {
      days: 89,
    });
    for (const role of TAB_ORDER) {
      const pid = state.listIds[role];
      state.completedByTab[role] = pid
        ? normalizeCompletedTasks(grouped.get(pid) || [], pid)
        : [];
    }
    renderActiveView();
  } catch (error) {
    if (!silentErrors) {
      showToast(`Erledigte konnten nicht geladen werden: ${error.message}`);
    }
  }
}

async function refreshAllData({
  showMessage = false,
  silentErrors = false,
  includeCompleted = true,
} = {}) {
  if (!isConfigured()) {
    state.allTasks = [];
    applyPartition();
    state.completedByTab = { shopping: [], haushalt: [], essensplan: [] };
    renderActiveView();
    return true;
  }

  try {
    state.allTasks = await fetchAllTasks(state.token);
    applyPartition();

    const remoteConfig = parseConfigFromDescription(
      state.parentTasks.shopping?.description || ""
    );
    if (remoteConfig && shouldAdoptRemoteConfig(remoteConfig, state.configUpdatedAt)) {
      adoptRemoteConfig(remoteConfig);
      applyPartition();
    }

    state.lastSyncAt = Date.now();
    renderActiveView();

    if (includeCompleted) {
      // Non-blocking fetch so open tasks render immediately.
      refreshRecentCompleted({ silentErrors: true });
    }

    if (showMessage) {
      showToast("Listen aktualisiert.");
    }
    return true;
  } catch (error) {
    if (!silentErrors) {
      showToast(`Fehler beim Laden: ${error.message}`);
    }
    return false;
  }
}

function ensureConfigured(tab = state.activeTab) {
  if (!isConfigured()) {
    showToast("Bitte zuerst Todoist-Token und Einkaufsliste einrichten.");
    openConnectionDialog();
    return false;
  }
  if (!isTabLinked(tab)) {
    const role = LIST_ROLES[tab];
    showToast(`Bitte zuerst eine Aufgabe für „${role.label}“ verknüpfen.`);
    openConnectionDialog();
    return false;
  }
  return true;
}

async function handleCompleteTask(task, tab) {
  if (!ensureConfigured(tab)) {
    return;
  }
  const taskId = String(task.id);
  const prevOpen = [...(state.tasksByTab[tab] || [])];
  const prevCompleted = [...(state.completedByTab[tab] || [])];

  const completedItem = {
    id: taskId,
    content: task.content,
    parent_id: String(task.parent_id || state.listIds[tab]),
    completed_at: new Date().toISOString(),
    description: task.description || "",
    due: task.due || null,
    priority: task.priority,
  };

  state.tasksByTab[tab] = prevOpen.filter((t) => String(t.id) !== taskId);
  state.completedByTab[tab] = [
    completedItem,
    ...prevCompleted.filter((t) => String(t.id) !== taskId),
  ];
  renderActiveView();

  try {
    await closeTask(taskId, state.token);
    showToast(`„${task.content}“ abgehakt.`);
  } catch (error) {
    state.tasksByTab[tab] = prevOpen;
    state.completedByTab[tab] = prevCompleted;
    renderActiveView();
    showToast(`Fehler beim Abhaken: ${error.message}`);
  }
}

async function handleReopenTask(item, tab) {
  if (!ensureConfigured(tab)) {
    return;
  }
  const itemId = String(item.id);
  const prevOpen = [...(state.tasksByTab[tab] || [])];
  const prevCompleted = [...(state.completedByTab[tab] || [])];

  const reopenedTask = {
    id: itemId,
    content: item.content,
    parent_id: String(item.parent_id || state.listIds[tab]),
    description: item.description || "",
    due: item.due || null,
    priority: item.priority,
  };

  state.completedByTab[tab] = prevCompleted.filter((t) => String(t.id) !== itemId);
  state.tasksByTab[tab] = [...prevOpen, reopenedTask];
  renderActiveView();

  try {
    await reopenTask(itemId, state.token);
    if (tab === "shopping" && state.autoSort) {
      await sortAndSyncTasks({ tasks: state.tasksByTab.shopping, silent: true, enrichEmojis: false });
    }
    showToast(`„${item.content}“ wieder aktiviert.`);
  } catch (error) {
    state.tasksByTab[tab] = prevOpen;
    state.completedByTab[tab] = prevCompleted;
    renderActiveView();
    showToast(`Fehler beim Wieder-Aktivieren: ${error.message}`);
  }
}

async function handleDeleteCompletedTask(item, tab) {
  if (!ensureConfigured(tab)) {
    return;
  }
  const itemId = String(item.id);
  const prevCompleted = [...(state.completedByTab[tab] || [])];
  state.completedByTab[tab] = prevCompleted.filter((t) => String(t.id) !== itemId);
  renderActiveView();

  try {
    await apiDeleteTask(itemId, state.token);
    showToast(`„${item.content}“ endgültig gelöscht.`);
  } catch (error) {
    state.completedByTab[tab] = prevCompleted;
    renderActiveView();
    showToast(`Fehler beim Löschen: ${error.message}`);
  }
}

async function addShoppingItemText(rawText, { enrich = true } = {}) {
  if (!ensureConfigured("shopping")) {
    return false;
  }
  const customEmojis = getCustomEmojis();
  const action = planShoppingAddAction(
    rawText,
    state.completedByTab.shopping,
    state.catalog,
    customEmojis
  );

  try {
    if (action.type === "reopen") {
      const task = action.task;
      await reopenTask(task.id, state.token);
      if (action.updatedContent) {
        await updateTask(task.id, { content: action.updatedContent }, state.token);
      }
      const finalContent = action.updatedContent || task.content;
      state.completedByTab.shopping = state.completedByTab.shopping.filter(
        (t) => String(t.id) !== String(task.id)
      );
      const loaded = await refreshAllData({ includeCompleted: false });
      if (loaded && state.autoSort) {
        await sortAndSyncTasks({
          tasks: state.tasksByTab.shopping,
          silent: true,
          enrichEmojis: false,
        });
      }
      showToast(`„${finalContent}“ wieder aktiviert.`);
      return true;
    }

    await createTask(
      {
        content: action.content,
        parentId: state.listIds.shopping,
        priority: 3,
      },
      state.token
    );
    const loaded = await refreshAllData({ includeCompleted: false });
    if (loaded && state.autoSort) {
      await sortAndSyncTasks({
        tasks: state.tasksByTab.shopping,
        silent: true,
        enrichEmojis: false,
      });
    }
    return true;
  } catch (error) {
    showToast(`Fehler beim Hinzufügen: ${error.message}`);
    return false;
  }
}

async function addGenericTaskText(content, tab) {
  if (!ensureConfigured(tab)) {
    return false;
  }
  try {
    await createTask(
      {
        content,
        parentId: state.listIds[tab],
        priority: 1,
      },
      state.token
    );
    await refreshAllData({ includeCompleted: false });
    return true;
  } catch (error) {
    showToast(`Fehler beim Hinzufügen: ${error.message}`);
    return false;
  }
}

async function addQuickItem(fav) {
  if (!ensureConfigured("shopping")) {
    return;
  }
  const existingSet = new Set(
    (state.tasksByTab.shopping || []).map((t) => normalizeItemName(t.content))
  );
  if (existingSet.has(normalizeItemName(fav.name))) {
    showToast(`${fav.name} steht schon auf der Liste.`);
    return;
  }
  const text = formatItemForList(fav, state.catalog, getCustomEmojis());
  const ok = await addShoppingItemText(text, { enrich: false });
  if (ok) {
    showToast(`${text} hinzugefügt.`);
  }
}

async function incrementTaskQuantity(task) {
  if (!ensureConfigured("shopping")) {
    return;
  }
  const updatedContent = incrementItemQuantity(task.content);
  if (!updatedContent || updatedContent === task.content) {
    return;
  }
  try {
    await updateTask(task.id, { content: updatedContent }, state.token);
    task.content = updatedContent;
    renderActiveView();
  } catch (error) {
    showToast(`Fehler beim Erhöhen der Menge: ${error.message}`);
  }
}

function updateEditTaskPriceHint(content) {
  const catalogEstimate = estimateItemPrice(content, state.catalog, null);
  if (catalogEstimate) {
    el.editTaskPriceHint.textContent = `Katalogpreis: ${formatEuro(catalogEstimate.unitPrice)} (${catalogEstimate.label}) — leer lassen für Standard`;
  } else {
    el.editTaskPriceHint.textContent =
      "Kein Standardpreis hinterlegt — eigenen Stückpreis eingeben.";
  }
}

function openEditTaskDialog(task, tab, { focusPrice = false } = {}) {
  if (!ensureConfigured(tab)) {
    return;
  }
  state.editingTask = task;
  state.editingTaskRole = tab;
  el.editTaskDialogTitle.textContent =
    tab === "shopping" ? "Artikel bearbeiten" : "Aufgabe bearbeiten";
  el.editTaskLabel.textContent = tab === "shopping" ? "Artikel" : "Titel";
  el.editTaskInput.value = task.content;
  el.editTaskError.hidden = true;
  el.editTaskError.textContent = "";

  if (tab === "shopping" && (state.showPrices || focusPrice)) {
    el.editTaskPriceWrap.hidden = false;
    const key = normalizePriceKey(task.content);
    const customAmount = key ? state.customPrices[key] : undefined;
    el.editTaskPriceInput.value =
      typeof customAmount === "number" && customAmount > 0
        ? customAmount.toFixed(2).replace(".", ",")
        : "";
    updateEditTaskPriceHint(task.content);
  } else {
    el.editTaskPriceWrap.hidden = true;
    el.editTaskPriceInput.value = "";
    el.editTaskPriceHint.textContent = "";
  }

  openDialog(el.editTaskDialog);
  if (tab === "shopping" && focusPrice) {
    el.editTaskPriceInput.focus();
    el.editTaskPriceInput.select();
  } else {
    el.editTaskInput.focus();
    el.editTaskInput.select();
  }
}

async function saveEditedTask(event) {
  event.preventDefault();
  const task = state.editingTask;
  const tab = state.editingTaskRole;
  if (!task || !ensureConfigured(tab)) {
    return;
  }
  const newContent = el.editTaskInput.value.trim();
  if (!newContent) {
    el.editTaskError.textContent = "Bitte einen Namen eingeben.";
    el.editTaskError.hidden = false;
    el.editTaskInput.focus();
    return;
  }

  let priceChanged = false;
  let newPriceKey = "";
  let parsedPrice = null;
  if (tab === "shopping" && !el.editTaskPriceWrap.hidden) {
    const rawPrice = el.editTaskPriceInput.value.trim();
    if (rawPrice) {
      parsedPrice = parseEuroInput(rawPrice);
      if (parsedPrice === null) {
        el.editTaskError.textContent =
          "Bitte einen gültigen Preis eingeben (z. B. 1,35).";
        el.editTaskError.hidden = false;
        el.editTaskPriceInput.focus();
        return;
      }
    }
    newPriceKey = normalizePriceKey(newContent);
    const oldCustom = newPriceKey ? state.customPrices[newPriceKey] ?? null : null;
    priceChanged = Boolean(newPriceKey) && oldCustom !== parsedPrice;
  }

  const contentChanged = newContent !== task.content;
  if (!contentChanged && !priceChanged) {
    el.editTaskDialog.close();
    return;
  }

  el.saveEditTaskBtn.disabled = true;
  try {
    if (contentChanged) {
      await updateTask(task.id, { content: newContent }, state.token);
      task.content = newContent;
    }

    if (priceChanged && newPriceKey) {
      const nextPrices = { ...state.customPrices };
      if (parsedPrice === null) {
        delete nextPrices[newPriceKey];
      } else {
        nextPrices[newPriceKey] = parsedPrice;
      }
      state.customPrices = normalizeCustomPrices(nextPrices);
      state.configUpdatedAt = new Date().toISOString();
      writeJsonStorage(STORAGE_KEYS.customPrices, state.customPrices);
      writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
    }

    el.editTaskDialog.close();
    if (contentChanged && tab === "shopping" && state.autoSort) {
      await sortAndSyncTasks({
        tasks: state.tasksByTab.shopping,
        silent: true,
        enrichEmojis: false,
      });
    } else {
      renderActiveView();
    }
    if (priceChanged) {
      await syncConfigToShoppingTask({ silent: true });
    }
    showToast(
      tab === "shopping"
        ? priceChanged && !contentChanged
          ? "Preis gespeichert."
          : "Artikel aktualisiert."
        : "Aufgabe aktualisiert."
    );
  } catch (error) {
    showToast(`Fehler beim Speichern: ${error.message}`);
  } finally {
    el.saveEditTaskBtn.disabled = false;
  }
}

async function handleDeleteTask(task, tab) {
  if (!ensureConfigured(tab)) {
    return;
  }
  try {
    await apiDeleteTask(task.id, state.token);
    const id = String(task.id);
    state.allTasks = state.allTasks.filter((t) => String(t.id) !== id);
    state.tasksByTab[tab] = (state.tasksByTab[tab] || []).filter(
      (t) => String(t.id) !== id
    );
    renderActiveView();
  } catch (error) {
    showToast(`Fehler beim Löschen: ${error.message}`);
  }
}

async function sortAndSyncTasks({ tasks = null, silent = false, enrichEmojis = true } = {}) {
  try {
    if (tasks === null) {
      const loaded = await refreshAllData({ silentErrors: silent, includeCompleted: false });
      if (!loaded) {
        return;
      }
    }
    const sourceTasks = tasks !== null ? tasks : state.tasksByTab.shopping;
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

    await syncCommands(commands, state.token);

    state.tasksByTab.shopping = ordered.map((task) => ({
      ...task,
      content: contentUpdates.get(String(task.id)) || task.content,
    }));
    renderActiveView();

    if (!silent) {
      const msg = contentUpdates.size
        ? `${ordered.length} Artikel sortiert (${contentUpdates.size} Emojis ergänzt).`
        : `${ordered.length} Artikel in Todoist sortiert.`;
      showToast(msg);
    }
  } catch (error) {
    showToast(`Fehler beim Sortieren: ${error.message}`);
    renderActiveView();
  }
}

async function sortItems() {
  if (!ensureConfigured("shopping")) {
    return;
  }
  closeSettingsMenu();
  await sortAndSyncTasks({ tasks: null, silent: false, enrichEmojis: true });
}

async function handleFocusRefresh() {
  const shouldRefresh = shouldTriggerAutoRefresh({
    enabled: state.autoRefresh,
    configured: isConfigured(),
    busy: state.isDeletingCompleted || state.isAutoRefreshing || state.isSyncingConfig,
    dialogOpen: Boolean(document.querySelector("dialog[open]")),
    nowMs: Date.now(),
    lastSyncMs: state.lastSyncAt,
  });
  if (!shouldRefresh) {
    return;
  }
  state.isAutoRefreshing = true;
  try {
    await refreshAllData({ silentErrors: true, includeCompleted: true });
  } finally {
    state.isAutoRefreshing = false;
  }
}

function setConnectionStatus(text, tone = "") {
  el.connectionStatus.textContent = text;
  el.connectionStatus.className = `status-line${tone ? ` ${tone}` : ""}`;
}

function findCandidateById(taskId) {
  const id = String(taskId || "").trim();
  if (!id) {
    return null;
  }
  return state.candidates.find((c) => c.taskId === id) || null;
}

function getPreferredProjectId() {
  const shoppingCand = findCandidateById(state.draftListIds.shopping);
  if (shoppingCand?.projectId) {
    return shoppingCand.projectId;
  }
  const shoppingParent = state.parentTasks.shopping;
  if (shoppingParent?.project_id) {
    return String(shoppingParent.project_id);
  }
  const inbox = state.projects.find((p) => p.is_inbox_project);
  if (inbox?.id) {
    return String(inbox.id);
  }
  return state.projects[0]?.id ? String(state.projects[0].id) : "";
}

function syncAdvancedIdInputs() {
  el.taskIdInput.value = state.draftListIds.shopping;
  el.haushaltTaskIdInput.value = state.draftListIds.haushalt;
  el.essensplanTaskIdInput.value = state.draftListIds.essensplan;
}

function handleShoppingCandidateSelected(candidate) {
  if (!candidate) {
    return;
  }
  const parsed = parseConfigFromDescription(candidate.description || "");
  if (parsed) {
    const normalized = sanitizeSyncedConfig(parsed, state.catalog);
    state.pendingRemoteConfig = normalized;
    if (normalized.lists.haushalt) {
      state.draftListIds.haushalt = normalized.lists.haushalt;
    }
    if (normalized.lists.essensplan) {
      state.draftListIds.essensplan = normalized.lists.essensplan;
    }
    setConnectionStatus(
      `Konfiguration aus „${candidate.content}“ erkannt (Listen, Favoriten & Kategorien werden beim Speichern übernommen).`,
      "is-success"
    );
    return;
  }

  state.pendingRemoteConfig = null;
  const preferredProj = candidate.projectId || "";
  const usedIds = [candidate.taskId];
  const autoNotes = [];

  for (const role of ["haushalt", "essensplan"]) {
    if (!state.draftListIds[role]) {
      const match = findBestCandidateForRole(
        state.candidates,
        role,
        usedIds,
        preferredProj
      );
      if (match) {
        state.draftListIds[role] = match.taskId;
        usedIds.push(match.taskId);
        autoNotes.push(`${LIST_ROLES[role].label}: ${match.content}`);
      }
    } else {
      usedIds.push(state.draftListIds[role]);
    }
  }

  if (autoNotes.length) {
    setConnectionStatus(
      `Ausgewählt: ${candidate.content} (Vorschläge übernommen: ${autoNotes.join(" · ")})`,
      "is-success"
    );
  } else {
    setConnectionStatus(`Ausgewählt: ${candidate.content}`, "is-success");
  }
}

function renderPickerPanel() {
  if (!state.pickerRole) {
    el.pickerPanel.hidden = true;
    return;
  }
  const roleDef = LIST_ROLES[state.pickerRole];
  el.pickerTitle.textContent = `${roleDef.icon} ${roleDef.label} auswählen`;
  el.pickerPanel.hidden = false;

  const preferredProj = state.pickerRole === "shopping" ? "" : getPreferredProjectId();
  const sorted = sortCandidatesForRole(state.candidates, state.pickerRole, preferredProj);
  const filtered = filterCandidates(sorted, el.candidateFilterInput.value);
  const selectedId = state.draftListIds[state.pickerRole] || "";

  el.candidatesList.innerHTML = "";
  if (!filtered.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = state.candidates.length
      ? "Keine passenden Aufgaben gefunden."
      : "Bitte zuerst oben auf „Aufgaben & Projekte laden“ klicken.";
    el.candidatesList.appendChild(empty);
    return;
  }

  for (const candidate of filtered) {
    const isSelected = candidate.taskId === selectedId;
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
      const activeRole = state.pickerRole;
      state.draftListIds[activeRole] = candidate.taskId;
      if (activeRole === "shopping") {
        handleShoppingCandidateSelected(candidate);
      } else {
        setConnectionStatus(
          `${LIST_ROLES[activeRole].label}: „${candidate.content}“ ausgewählt.`,
          "is-success"
        );
      }
      state.pickerRole = null;
      syncAdvancedIdInputs();
      renderListSlots();
      renderPickerPanel();
    });
    el.candidatesList.appendChild(btn);
  }
}

async function createParentTaskForRole(role, nameInput, projectSelect, submitBtn) {
  const token = el.tokenInput.value.trim();
  if (!token) {
    setConnectionStatus("Bitte zuerst einen Todoist API-Token eingeben.", "is-error");
    return;
  }
  const content = nameInput.value.trim();
  if (!content) {
    setConnectionStatus("Bitte einen Aufgabennamen eingeben.", "is-error");
    nameInput.focus();
    return;
  }
  const projectId = projectSelect.value || "";
  const roleDef = LIST_ROLES[role];

  submitBtn.disabled = true;
  setConnectionStatus(`Lege „${content}“ in Todoist an...`);
  try {
    const created = await createTask(
      {
        content,
        projectId: projectId || undefined,
        description: roleDef.defaultDescription || undefined,
      },
      token
    );
    const createdId = String(created.id);
    const createdProjId = String(created.project_id || projectId || "");
    const projObj = state.projects.find((p) => String(p.id) === createdProjId);
    const candidate = {
      taskId: createdId,
      content: String(created.content || content),
      projectId: createdProjId,
      projectName: projObj ? String(projObj.name || "") : "",
      subtaskCount: 0,
      description: String(created.description || roleDef.defaultDescription || ""),
    };
    state.candidates.push(candidate);
    state.draftListIds[role] = createdId;
    if (role === "shopping") {
      state.pendingRemoteConfig = null;
    }
    state.createFormRole = null;
    syncAdvancedIdInputs();
    renderListSlots();
    setConnectionStatus(
      `Neue Aufgabe „${candidate.content}“ in Todoist angelegt und verknüpft.`,
      "is-success"
    );
  } catch (error) {
    setConnectionStatus(`Fehler beim Anlegen: ${error.message}`, "is-error");
  } finally {
    submitBtn.disabled = false;
  }
}

function renderListSlots() {
  el.listSlotsContainer.innerHTML = "";
  const hasLoaded = state.candidates.length > 0 || state.projects.length > 0;

  for (const role of TAB_ORDER) {
    const roleDef = LIST_ROLES[role];
    const selectedId = state.draftListIds[role] || "";
    const candidate = findCandidateById(selectedId);
    const cachedParent =
      state.parentTasks[role] && String(state.parentTasks[role].id) === selectedId
        ? state.parentTasks[role]
        : null;

    const card = document.createElement("div");
    card.className = `slot-card${selectedId ? " is-linked" : ""}`;

    const header = document.createElement("div");
    header.className = "slot-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "slot-title-wrap";

    const title = document.createElement("div");
    title.className = "slot-title";
    title.textContent = `${roleDef.icon} ${roleDef.label}`;

    const meta = document.createElement("div");
    meta.className = "slot-meta";
    meta.textContent = roleDef.required
      ? "Pflicht · speichert Sync-Config"
      : "Optional";

    titleWrap.append(title, meta);
    header.appendChild(titleWrap);

    const selected = document.createElement("div");
    selected.className = `slot-selected${selectedId ? "" : " is-empty"}`;
    if (candidate) {
      selected.textContent = candidate.projectName
        ? `${candidate.content} (${candidate.projectName})`
        : candidate.content;
    } else if (cachedParent?.content) {
      selected.textContent = cachedParent.content;
    } else if (selectedId) {
      selected.textContent = `Verknüpfte ID: ${selectedId}`;
    } else {
      selected.textContent = "Nicht verknüpft";
    }

    const actions = document.createElement("div");
    actions.className = "slot-actions";

    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.className = "btn btn-sm";
    pickBtn.textContent = selectedId ? "Ändern" : "Auswählen";
    pickBtn.disabled = !hasLoaded;
    pickBtn.addEventListener("click", () => {
      state.createFormRole = null;
      state.pickerRole = role;
      el.candidateFilterInput.value = "";
      renderListSlots();
      renderPickerPanel();
      el.candidateFilterInput.focus();
    });
    actions.appendChild(pickBtn);

    const createBtn = document.createElement("button");
    createBtn.type = "button";
    createBtn.className = "btn btn-sm";
    createBtn.textContent = "+ Neu anlegen";
    createBtn.addEventListener("click", () => {
      if (!el.tokenInput.value.trim()) {
        setConnectionStatus("Bitte zuerst einen Todoist API-Token eingeben.", "is-error");
        return;
      }
      state.pickerRole = null;
      state.createFormRole = state.createFormRole === role ? null : role;
      renderPickerPanel();
      renderListSlots();
    });
    actions.appendChild(createBtn);

    if (!roleDef.required && selectedId) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "btn btn-sm";
      clearBtn.textContent = "Trennen";
      clearBtn.addEventListener("click", () => {
        state.draftListIds[role] = "";
        if (state.pickerRole === role) {
          state.pickerRole = null;
          renderPickerPanel();
        }
        syncAdvancedIdInputs();
        renderListSlots();
      });
      actions.appendChild(clearBtn);
    }

    card.append(header, selected, actions);

    if (state.createFormRole === role) {
      const form = document.createElement("div");
      form.className = "slot-create-form";

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.className = "input";
      nameInput.value = roleDef.defaultTitle;
      nameInput.placeholder = "Name der Todoist-Aufgabe";
      nameInput.setAttribute("aria-label", `Name für ${roleDef.label}`);

      const projectSelect = document.createElement("select");
      projectSelect.className = "input";
      projectSelect.setAttribute("aria-label", `Projekt für ${roleDef.label}`);
      const preferredProj = getPreferredProjectId();

      if (state.projects.length) {
        for (const project of state.projects) {
          const opt = document.createElement("option");
          opt.value = String(project.id);
          opt.textContent = project.is_inbox_project
            ? `${project.name} (Eingang)`
            : String(project.name || project.id);
          if (String(project.id) === preferredProj) {
            opt.selected = true;
          }
          projectSelect.appendChild(opt);
        }
      } else {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Standard (Eingang)";
        projectSelect.appendChild(opt);
      }

      const btnRow = document.createElement("div");
      btnRow.className = "field-row";

      const submitBtn = document.createElement("button");
      submitBtn.type = "button";
      submitBtn.className = "btn btn-primary btn-sm";
      submitBtn.textContent = "In Todoist anlegen";
      submitBtn.addEventListener("click", () =>
        createParentTaskForRole(role, nameInput, projectSelect, submitBtn)
      );

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-sm";
      cancelBtn.textContent = "Abbrechen";
      cancelBtn.addEventListener("click", () => {
        state.createFormRole = null;
        renderListSlots();
      });

      btnRow.append(submitBtn, cancelBtn);
      form.append(nameInput, projectSelect, btnRow);
      card.appendChild(form);
    }

    el.listSlotsContainer.appendChild(card);
  }
}

function openConnectionDialog() {
  el.tokenInput.value = state.token;
  el.tokenInput.type = "password";
  state.draftListIds = {
    shopping: state.listIds.shopping,
    haushalt: state.listIds.haushalt,
    essensplan: state.listIds.essensplan,
  };
  state.pendingRemoteConfig = null;
  state.pickerRole = null;
  state.createFormRole = null;
  syncAdvancedIdInputs();
  renderListSlots();
  renderPickerPanel();
  setConnectionStatus(
    state.candidates.length
      ? `${state.candidates.length} Aufgaben geladen. Weise deine Listen zu:`
      : "Gib deinen Token ein und lade deine Aufgaben & Projekte."
  );
  openDialog(el.connectionDialog);
}

async function loadShoppingCandidates() {
  const token = el.tokenInput.value.trim();
  if (!token) {
    setConnectionStatus("Bitte zuerst einen Todoist API-Token eingeben.", "is-error");
    return;
  }

  el.loadCandidatesBtn.disabled = true;
  setConnectionStatus("Lade Todoist-Aufgaben & Projekte...");
  try {
    const [tasks, projects] = await Promise.all([
      fetchAllTasks(token),
      fetchProjects(token).catch(() => []),
    ]);

    state.projects = projects;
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
    state.candidates = sortCandidatesForRole(
      source.map((task) => {
        const taskId = String(task.id);
        const projectId = String(task.project_id || "");
        return {
          taskId,
          content: String(task.content || ""),
          projectId,
          projectName: projectNames.get(projectId) || "",
          subtaskCount: subtaskCounts.get(taskId) || 0,
          description: String(task.description || ""),
        };
      }),
      "shopping"
    );

    if (!state.draftListIds.shopping) {
      const shopMatch = findBestCandidateForRole(state.candidates, "shopping");
      if (shopMatch) {
        state.draftListIds.shopping = shopMatch.taskId;
        handleShoppingCandidateSelected(shopMatch);
      }
    } else {
      const existingShop = findCandidateById(state.draftListIds.shopping);
      if (existingShop) {
        handleShoppingCandidateSelected(existingShop);
      }
    }

    syncAdvancedIdInputs();
    renderListSlots();
    if (!state.candidates.length) {
      setConnectionStatus(
        "Keine offenen Aufgaben gefunden. Du kannst sie unten direkt neu anlegen.",
        ""
      );
    } else if (!el.connectionStatus.classList.contains("is-success")) {
      setConnectionStatus(
        `${state.candidates.length} Aufgaben & ${state.projects.length} Projekte geladen.`,
        "is-success"
      );
    }
  } catch (error) {
    setConnectionStatus(`Fehler beim Laden: ${error.message}`, "is-error");
  } finally {
    el.loadCandidatesBtn.disabled = false;
  }
}

async function saveConnection() {
  const token = el.tokenInput.value.trim();
  const shoppingId = el.taskIdInput.value.trim();
  const haushaltId = el.haushaltTaskIdInput.value.trim();
  const essensplanId = el.essensplanTaskIdInput.value.trim();

  if (!token) {
    setConnectionStatus("Bitte einen gültigen API-Token eingeben.", "is-error");
    return;
  }
  if (!shoppingId) {
    setConnectionStatus(
      "Bitte eine Aufgabe für „Einkaufen“ auswählen oder anlegen.",
      "is-error"
    );
    return;
  }

  state.token = token;
  writeStringStorage(STORAGE_KEYS.token, token);

  state.listIds = {
    shopping: shoppingId,
    haushalt: haushaltId,
    essensplan: essensplanId,
  };

  let shouldPushConfig = true;
  if (state.pendingRemoteConfig) {
    const remoteMatchesSelection =
      haushaltId === state.pendingRemoteConfig.lists.haushalt &&
      essensplanId === state.pendingRemoteConfig.lists.essensplan;
    adoptRemoteConfig({
      ...state.pendingRemoteConfig,
      lists: { haushalt: haushaltId, essensplan: essensplanId },
      updatedAt: remoteMatchesSelection
        ? state.pendingRemoteConfig.updatedAt
        : new Date().toISOString(),
    });
    shouldPushConfig = !remoteMatchesSelection;
    state.pendingRemoteConfig = null;
  } else {
    state.configUpdatedAt = new Date().toISOString();
    persistLocalConfig();
  }

  el.connectionDialog.close();
  await refreshAllData({ includeCompleted: true });

  if (shouldPushConfig) {
    await syncConfigToShoppingTask({ silent: true });
  }
  showToast("Todoist-Verbindung & Listen gespeichert.");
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

function fillPriceForm(name, amount = null) {
  el.priceNameInput.value = String(name || "");
  el.priceAmountInput.value =
    typeof amount === "number" && amount > 0
      ? amount.toFixed(2).replace(".", ",")
      : "";
  el.priceFormError.hidden = true;
  el.priceFormError.textContent = "";
  el.priceAmountInput.focus();
  el.priceAmountInput.select();
}

function renderPricesDialog() {
  const tasks = state.tasksByTab.shopping || [];
  el.pricesCurrentList.innerHTML = "";

  const seenKeys = new Set();
  const entries = [];
  for (const task of tasks) {
    const key = normalizePriceKey(task.content);
    if (!key || seenKeys.has(key)) {
      continue;
    }
    seenKeys.add(key);
    const estimate = estimateItemPrice(task.content, state.catalog, state.customPrices);
    entries.push({ key, name: key, display: task.content, estimate });
  }
  entries.sort((a, b) => {
    const aMissing = a.estimate ? 1 : 0;
    const bMissing = b.estimate ? 1 : 0;
    if (aMissing !== bMissing) {
      return aMissing - bMissing;
    }
    return a.key.localeCompare(b.key, "de");
  });

  if (!entries.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "Keine offenen Artikel auf der Einkaufsliste.";
    el.pricesCurrentList.appendChild(empty);
  } else {
    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "price-list-row";

      const info = document.createElement("div");
      info.className = "price-list-info";
      const nameEl = document.createElement("div");
      nameEl.className = "price-list-name";
      nameEl.textContent = entry.display;
      const subEl = document.createElement("div");
      subEl.className = "price-list-sub";
      subEl.textContent = entry.estimate
        ? entry.estimate.source === "custom"
          ? "Eigener Preis"
          : `Standard: ${entry.estimate.label}`
        : "Noch kein Preis hinterlegt";
      info.append(nameEl, subEl);

      const valueEl = document.createElement("span");
      valueEl.className = "price-list-value";
      valueEl.textContent = entry.estimate
        ? formatEuro(entry.estimate.unitPrice)
        : "—";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "icon-btn";
      editBtn.title = "Preis bearbeiten";
      editBtn.textContent = "✎";
      editBtn.addEventListener("click", () =>
        fillPriceForm(entry.key, entry.estimate?.unitPrice ?? null)
      );

      row.append(info, valueEl, editBtn);
      el.pricesCurrentList.appendChild(row);
    }
  }

  el.pricesCustomList.innerHTML = "";
  const customKeys = Object.keys(state.customPrices).sort((a, b) =>
    a.localeCompare(b, "de")
  );
  el.resetCustomPricesBtn.disabled = customKeys.length === 0;

  if (!customKeys.length) {
    const empty = document.createElement("p");
    empty.className = "hint";
    empty.textContent = "Noch keine eigenen Preise gespeichert.";
    el.pricesCustomList.appendChild(empty);
  } else {
    for (const key of customKeys) {
      const amount = state.customPrices[key];
      const row = document.createElement("div");
      row.className = "price-list-row";

      const info = document.createElement("div");
      info.className = "price-list-info";
      const nameEl = document.createElement("div");
      nameEl.className = "price-list-name";
      nameEl.textContent = key;
      info.appendChild(nameEl);

      const valueEl = document.createElement("span");
      valueEl.className = "price-list-value";
      valueEl.textContent = formatEuro(amount);

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "icon-btn";
      editBtn.title = "Bearbeiten";
      editBtn.textContent = "✎";
      editBtn.addEventListener("click", () => fillPriceForm(key, amount));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-btn";
      delBtn.title = "Entfernen";
      delBtn.textContent = "🗑";
      delBtn.addEventListener("click", async () => {
        const next = { ...state.customPrices };
        delete next[key];
        await persistAndSyncCustomPrices(next, `Preis für „${key}“ entfernt.`);
      });

      row.append(info, valueEl, editBtn, delBtn);
      el.pricesCustomList.appendChild(row);
    }
  }
}

async function persistAndSyncCustomPrices(nextPrices, toastMessage) {
  state.customPrices = normalizeCustomPrices(nextPrices);
  state.configUpdatedAt = new Date().toISOString();
  writeJsonStorage(STORAGE_KEYS.customPrices, state.customPrices);
  writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
  renderActiveView();
  if (el.pricesDialog.open) {
    renderPricesDialog();
  }
  showToast(toastMessage);
  await syncConfigToShoppingTask({ silent: true });
}

function openPricesDialog() {
  el.priceNameInput.value = "";
  el.priceAmountInput.value = "";
  el.priceFormError.hidden = true;
  el.priceFormError.textContent = "";
  renderPricesDialog();
  openDialog(el.pricesDialog);
}

async function submitPriceForm(event) {
  event.preventDefault();
  const rawName = el.priceNameInput.value.trim();
  const key = normalizePriceKey(rawName);
  if (!key) {
    el.priceFormError.textContent = "Bitte einen Produktnamen eingeben.";
    el.priceFormError.hidden = false;
    el.priceNameInput.focus();
    return;
  }
  const amount = parseEuroInput(el.priceAmountInput.value);
  if (amount === null) {
    el.priceFormError.textContent =
      "Bitte einen gültigen Preis eingeben (z. B. 1,35).";
    el.priceFormError.hidden = false;
    el.priceAmountInput.focus();
    return;
  }
  el.priceFormError.hidden = true;
  el.priceFormError.textContent = "";
  el.priceNameInput.value = "";
  el.priceAmountInput.value = "";
  await persistAndSyncCustomPrices(
    { ...state.customPrices, [key]: amount },
    `Preis gespeichert: ${formatEuro(amount)}.`
  );
}

function openCleanupDialog() {
  const tab = state.activeTab;
  if (!ensureConfigured(tab) || state.isDeletingCompleted) {
    return;
  }
  const roleLabel = LIST_ROLES[tab]?.label || "Liste";
  el.cleanupMessage.textContent = `Alle abgeschlossenen Unteraufgaben deiner Liste „${roleLabel}“ werden unwiderruflich aus Todoist gelöscht.`;
  el.cleanupConfirmBtn.disabled = false;
  el.cleanupCancelBtn.disabled = false;
  openDialog(el.cleanupDialog);
}

async function runDeleteCompleted() {
  const tab = state.activeTab;
  const parentId = getActiveListId();
  if (state.isDeletingCompleted || !parentId) {
    return;
  }
  state.isDeletingCompleted = true;
  el.cleanupConfirmBtn.disabled = true;
  el.cleanupCancelBtn.disabled = true;
  el.cleanupMessage.textContent = "Suche erledigte Aufgaben...";

  try {
    const ids = await fetchAllCompletedSubtaskIds(parentId, state.token);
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
    await syncCommands(commands, state.token);

    const deletedSet = new Set(ids.map(String));
    state.completedByTab[tab] = (state.completedByTab[tab] || []).filter(
      (item) => !deletedSet.has(String(item.id))
    );

    el.cleanupDialog.close();
    renderActiveView();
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

function toLocalDateInputString(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  const d = String(dateObj.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function openShoppingDateDialog() {
  if (!ensureConfigured("shopping")) {
    return;
  }
  const due = state.parentTasks.shopping?.due || null;
  const values = extractDueEditorValues(due);
  el.shoppingDateInput.value = values.date;
  el.shoppingTimeInput.value = values.time;
  el.shoppingRecurrenceSelect.value = values.recurrence;

  if (due?.is_recurring && due?.string) {
    el.shoppingDateHint.textContent = `Aktuelle Serie in Todoist: „${due.string}“`;
    el.shoppingDateHint.hidden = false;
  } else {
    el.shoppingDateHint.textContent = "";
    el.shoppingDateHint.hidden = true;
  }
  el.clearShoppingDateBtn.hidden = !due;
  openDialog(el.shoppingDateDialog);
}

function applyQuickDate(kind) {
  el.shoppingDateInput.value = computeQuickDateString(kind);
}

function replaceTaskInState(updatedTask) {
  if (!updatedTask || typeof updatedTask !== "object" || updatedTask.id === undefined) {
    return;
  }
  const targetId = String(updatedTask.id);
  const idx = state.allTasks.findIndex((t) => String(t.id) === targetId);
  if (idx !== -1) {
    state.allTasks[idx] = { ...state.allTasks[idx], ...updatedTask };
  } else {
    state.allTasks.push(updatedTask);
  }
  applyPartition();
}

function openRescheduleDialog(task) {
  if (!ensureConfigured("haushalt")) {
    return;
  }
  state.reschedulingTask = task;
  el.rescheduleTaskTitle.textContent = task.content;
  const values = extractDueEditorValues(task.due);
  el.rescheduleDateInput.value = values.date;
  el.rescheduleTimeInput.value = values.time;
  el.rescheduleRecurrenceSelect.value = values.recurrence;

  if (task.due?.is_recurring && task.due?.string) {
    el.rescheduleHint.textContent = `Aktuelle Serie in Todoist: „${task.due.string}“`;
    el.rescheduleHint.hidden = false;
  } else {
    el.rescheduleHint.textContent = "";
    el.rescheduleHint.hidden = true;
  }
  openDialog(el.rescheduleDialog);
}

async function applyReschedulePayload(payload, toastText) {
  const task = state.reschedulingTask;
  if (!task || !ensureConfigured("haushalt")) {
    return;
  }
  el.saveRescheduleBtn.disabled = true;
  for (const btn of el.rescheduleInstantButtons) {
    btn.disabled = true;
  }
  try {
    const updated = await updateTask(task.id, payload, state.token);
    if (updated && typeof updated === "object") {
      replaceTaskInState(updated);
    } else {
      await refreshAllData({ includeCompleted: false });
    }
    el.rescheduleDialog.close();
    renderActiveView();
    showToast(toastText);
  } catch (error) {
    showToast(`Fehler beim Umplanen: ${error.message}`);
  } finally {
    el.saveRescheduleBtn.disabled = false;
    for (const btn of el.rescheduleInstantButtons) {
      btn.disabled = false;
    }
  }
}

async function handleInstantReschedule(kind) {
  if (kind === "none") {
    await applyReschedulePayload({ due_string: "no date" }, "Datum entfernt.");
    return;
  }
  const date = computeQuickDateString(kind);
  const time = el.rescheduleTimeInput.value.trim();
  const payload = buildShoppingDueUpdatePayload({ date, time, recurrence: "none" });
  const labelMap = {
    today: "Heute",
    tomorrow: "Morgen",
    saturday: "Samstag",
    monday: "Montag",
  };
  await applyReschedulePayload(
    payload,
    `Geplant für ${labelMap[kind] || date}${time ? ` um ${time}` : ""}.`
  );
}

async function saveRescheduleForm(event) {
  event.preventDefault();
  const date = el.rescheduleDateInput.value.trim();
  const time = el.rescheduleTimeInput.value.trim();
  const recurrence = el.rescheduleRecurrenceSelect.value;
  const payload = buildShoppingDueUpdatePayload({ date, time, recurrence });
  await applyReschedulePayload(
    payload,
    date ? "Aufgabe umgeplant." : "Datum entfernt."
  );
}

function setHaushaltPrioritySelection(apiValue) {
  const cleanPrio = getPriorityMeta(apiValue).apiValue;
  state.haushaltPriority = cleanPrio;
  for (const btn of el.haushaltPriorityButtons) {
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.prio) === cleanPrio));
  }
}

function openHaushaltTaskDialog(task = null, prefillTitle = "") {
  if (!ensureConfigured("haushalt")) {
    return;
  }
  el.haushaltFormError.hidden = true;
  el.haushaltFormError.textContent = "";

  if (task) {
    state.haushaltDialogMode = "edit";
    state.haushaltEditingTask = task;
    el.haushaltTaskDialogTitle.textContent = "Aufgabe bearbeiten";
    el.haushaltTitleInput.value = task.content || "";
    el.haushaltDescInput.value = task.description || "";
    setHaushaltPrioritySelection(task.priority);

    const dueVals = extractDueEditorValues(task.due);
    el.haushaltDateInput.value = dueVals.date;
    el.haushaltTimeInput.value = dueVals.time;
    el.haushaltRecurrenceSelect.value = dueVals.recurrence;
    state.haushaltInitialDueSig = JSON.stringify(dueVals);

    if (task.due?.is_recurring && task.due?.string) {
      el.haushaltDueHint.textContent = `Aktuelle Serie in Todoist: „${task.due.string}“ (bleibt erhalten, solange du Datum/Zeit/Wiederholung nicht änderst).`;
      el.haushaltDueHint.hidden = false;
    } else {
      el.haushaltDueHint.textContent = "";
      el.haushaltDueHint.hidden = true;
    }
  } else {
    state.haushaltDialogMode = "create";
    state.haushaltEditingTask = null;
    el.haushaltTaskDialogTitle.textContent = "Haushalts-Aufgabe anlegen";
    el.haushaltTitleInput.value = prefillTitle;
    el.haushaltDescInput.value = "";
    setHaushaltPrioritySelection(1);
    el.haushaltDateInput.value = "";
    el.haushaltTimeInput.value = "";
    el.haushaltRecurrenceSelect.value = "none";
    state.haushaltInitialDueSig = "";
    el.haushaltDueHint.textContent = "";
    el.haushaltDueHint.hidden = true;
  }

  openDialog(el.haushaltTaskDialog);
  el.haushaltTitleInput.focus();
}

async function saveHaushaltTaskForm(event) {
  event.preventDefault();
  if (!ensureConfigured("haushalt")) {
    return;
  }
  const content = el.haushaltTitleInput.value.trim();
  if (!content) {
    el.haushaltFormError.textContent = "Bitte einen Titel eingeben.";
    el.haushaltFormError.hidden = false;
    el.haushaltTitleInput.focus();
    return;
  }

  const description = el.haushaltDescInput.value;
  const date = el.haushaltDateInput.value.trim();
  const time = el.haushaltTimeInput.value.trim();
  const recurrence = el.haushaltRecurrenceSelect.value;
  const currentDueSig = JSON.stringify({ date, time, recurrence });
  const isCreate = state.haushaltDialogMode === "create";
  const dueChanged = !isCreate && currentDueSig !== state.haushaltInitialDueSig;

  const payload = buildHaushaltTaskPayload({
    content,
    description,
    priority: state.haushaltPriority,
    date,
    time,
    recurrence,
    dueChanged,
    isCreate,
  });

  el.saveHaushaltTaskBtn.disabled = true;
  try {
    if (isCreate) {
      const created = await createTask(
        {
          content: payload.content,
          parentId: state.listIds.haushalt,
          description: payload.description,
          priority: payload.priority,
          dueString: payload.due_string,
          dueLang: payload.due_lang,
          dueDate: payload.due_date,
          dueDatetime: payload.due_datetime,
        },
        state.token
      );
      if (created && typeof created === "object") {
        replaceTaskInState(created);
      } else {
        await refreshAllData({ includeCompleted: false });
      }
      el.taskInput.value = "";
      el.haushaltTaskDialog.close();
      renderActiveView();
      showToast("Aufgabe angelegt.");
    } else {
      const updated = await updateTask(state.haushaltEditingTask.id, payload, state.token);
      if (updated && typeof updated === "object") {
        replaceTaskInState(updated);
      } else {
        await refreshAllData({ includeCompleted: false });
      }
      el.haushaltTaskDialog.close();
      renderActiveView();
      showToast("Aufgabe aktualisiert.");
    }
  } catch (error) {
    el.haushaltFormError.textContent = `Fehler beim Speichern: ${error.message}`;
    el.haushaltFormError.hidden = false;
  } finally {
    el.saveHaushaltTaskBtn.disabled = false;
  }
}

function renderMealDayChips(container, { onSelectDay, onClear, selectedDate = "" }) {
  container.innerHTML = "";
  const days = getUpcomingDays(7);
  for (const day of days) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = day.chipLabel;
    if (selectedDate && selectedDate === day.date) {
      btn.setAttribute("aria-pressed", "true");
    }
    btn.addEventListener("click", () => onSelectDay(day));
    container.appendChild(btn);
  }
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "chip";
  clearBtn.textContent = onClear.label;
  if (!selectedDate) {
    clearBtn.setAttribute("aria-pressed", "true");
  }
  clearBtn.addEventListener("click", onClear.handler);
  container.appendChild(clearBtn);
}

function openMealPlanDialog(task) {
  if (!ensureConfigured("essensplan")) {
    return;
  }
  state.planningMealTask = task;
  el.mealPlanTaskTitle.textContent = task.content;
  const dueVals = extractDueEditorValues(task.due);
  el.mealPlanDateInput.value = dueVals.date;
  el.mealPlanTimeInput.value = dueVals.time;

  renderMealDayChips(el.mealPlanDaysRow, {
    selectedDate: dueVals.date,
    onSelectDay: (day) => {
      const time = el.mealPlanTimeInput.value.trim();
      const payload = buildShoppingDueUpdatePayload({
        date: day.date,
        time,
        recurrence: "none",
      });
      applyMealPlanPayload(
        payload,
        `Geplant für ${day.chipLabel}${time ? ` um ${time}` : ""}.`
      );
    },
    onClear: {
      label: "Als Idee (kein Datum)",
      handler: () => {
        applyMealPlanPayload({ due_string: "no date" }, "Als Idee gespeichert.");
      },
    },
  });

  openDialog(el.mealPlanDialog);
}

async function applyMealPlanPayload(payload, toastText) {
  const task = state.planningMealTask;
  if (!task || !ensureConfigured("essensplan")) {
    return;
  }
  el.saveMealPlanBtn.disabled = true;
  for (const btn of el.mealPlanDaysRow.querySelectorAll("button")) {
    btn.disabled = true;
  }
  try {
    const updated = await updateTask(task.id, payload, state.token);
    if (updated && typeof updated === "object") {
      replaceTaskInState(updated);
    } else {
      await refreshAllData({ includeCompleted: false });
    }
    el.mealPlanDialog.close();
    renderActiveView();
    showToast(toastText);
  } catch (error) {
    showToast(`Fehler beim Einplanen: ${error.message}`);
  } finally {
    el.saveMealPlanBtn.disabled = false;
    for (const btn of el.mealPlanDaysRow.querySelectorAll("button")) {
      btn.disabled = false;
    }
  }
}

async function saveMealPlanForm(event) {
  event.preventDefault();
  const date = el.mealPlanDateInput.value.trim();
  const time = el.mealPlanTimeInput.value.trim();
  const payload = buildShoppingDueUpdatePayload({ date, time, recurrence: "none" });
  await applyMealPlanPayload(
    payload,
    date ? "Gericht eingeplant." : "Als Idee gespeichert."
  );
}

function refreshMealDialogDaySelection() {
  renderMealDayChips(el.mealDialogDaysRow, {
    selectedDate: el.mealDateInput.value.trim(),
    onSelectDay: (day) => {
      el.mealDateInput.value = day.date;
      refreshMealDialogDaySelection();
    },
    onClear: {
      label: "Ungeplant",
      handler: () => {
        el.mealDateInput.value = "";
        el.mealTimeInput.value = "";
        refreshMealDialogDaySelection();
      },
    },
  });
}

function openMealTaskDialog(task = null, prefillTitle = "") {
  if (!ensureConfigured("essensplan")) {
    return;
  }
  el.mealFormError.hidden = true;
  el.mealFormError.textContent = "";

  if (task) {
    state.mealDialogMode = "edit";
    state.mealEditingTask = task;
    el.mealTaskDialogTitle.textContent = "Gericht bearbeiten";
    el.mealTitleInput.value = task.content || "";
    el.mealDescInput.value = task.description || "";
    const dueVals = extractDueEditorValues(task.due);
    el.mealDateInput.value = dueVals.date;
    el.mealTimeInput.value = dueVals.time;
    state.mealInitialDueSig = JSON.stringify({
      date: dueVals.date,
      time: dueVals.time,
    });
  } else {
    state.mealDialogMode = "create";
    state.mealEditingTask = null;
    el.mealTaskDialogTitle.textContent = "Gericht anlegen";
    el.mealTitleInput.value = prefillTitle;
    el.mealDescInput.value = "";
    el.mealDateInput.value = "";
    el.mealTimeInput.value = "";
    state.mealInitialDueSig = "";
  }

  refreshMealDialogDaySelection();
  openDialog(el.mealTaskDialog);
  el.mealTitleInput.focus();
}

async function saveMealTaskForm(event) {
  event.preventDefault();
  if (!ensureConfigured("essensplan")) {
    return;
  }
  const content = el.mealTitleInput.value.trim();
  if (!content) {
    el.mealFormError.textContent = "Bitte ein Gericht eingeben.";
    el.mealFormError.hidden = false;
    el.mealTitleInput.focus();
    return;
  }

  const description = el.mealDescInput.value;
  const date = el.mealDateInput.value.trim();
  const time = el.mealTimeInput.value.trim();
  const currentDueSig = JSON.stringify({ date, time });
  const isCreate = state.mealDialogMode === "create";
  const dueChanged = !isCreate && currentDueSig !== state.mealInitialDueSig;

  const payload = buildMealTaskPayload({
    content,
    description,
    date,
    time,
    dueChanged,
    isCreate,
  });

  el.saveMealTaskBtn.disabled = true;
  try {
    if (isCreate) {
      const created = await createTask(
        {
          content: payload.content,
          parentId: state.listIds.essensplan,
          description: payload.description,
          priority: payload.priority,
          dueString: payload.due_string,
          dueDate: payload.due_date,
          dueDatetime: payload.due_datetime,
        },
        state.token
      );
      if (created && typeof created === "object") {
        replaceTaskInState(created);
      } else {
        await refreshAllData({ includeCompleted: false });
      }
      el.taskInput.value = "";
      el.mealTaskDialog.close();
      renderActiveView();
      showToast("Gericht hinzugefügt.");
    } else {
      const updated = await updateTask(state.mealEditingTask.id, payload, state.token);
      if (updated && typeof updated === "object") {
        replaceTaskInState(updated);
      } else {
        await refreshAllData({ includeCompleted: false });
      }
      el.mealTaskDialog.close();
      renderActiveView();
      showToast("Gericht aktualisiert.");
    }
  } catch (error) {
    el.mealFormError.textContent = `Fehler beim Speichern: ${error.message}`;
    el.mealFormError.hidden = false;
  } finally {
    el.saveMealTaskBtn.disabled = false;
  }
}

async function applyShoppingDuePayload(payload, successToast) {
  el.saveShoppingDateBtn.disabled = true;
  el.clearShoppingDateBtn.disabled = true;
  try {
    const updatedTask = await updateTask(state.listIds.shopping, payload, state.token);
    if (updatedTask && typeof updatedTask === "object") {
      state.parentTasks.shopping = updatedTask;
    } else if (state.parentTasks.shopping) {
      state.parentTasks.shopping = {
        ...state.parentTasks.shopping,
        due: payload.due_string === "no date" ? null : state.parentTasks.shopping.due,
      };
    }
    el.shoppingDateDialog.close();
    updateHeaderAndChrome();
    showToast(successToast);
  } catch (error) {
    showToast(`Fehler beim Speichern des Datums: ${error.message}`);
  } finally {
    el.saveShoppingDateBtn.disabled = false;
    el.clearShoppingDateBtn.disabled = false;
  }
}

async function saveShoppingDate(event) {
  event.preventDefault();
  if (!ensureConfigured("shopping")) {
    return;
  }
  const date = el.shoppingDateInput.value.trim();
  if (!date) {
    await clearShoppingDate();
    return;
  }
  const payload = buildShoppingDueUpdatePayload({
    date,
    time: el.shoppingTimeInput.value.trim(),
    recurrence: el.shoppingRecurrenceSelect.value,
  });
  await applyShoppingDuePayload(payload, "Einkaufsdatum gespeichert.");
}

async function clearShoppingDate() {
  if (!ensureConfigured("shopping")) {
    return;
  }
  await applyShoppingDuePayload({ due_string: "no date" }, "Einkaufsdatum entfernt.");
}

async function forceAppUpdate() {
  el.forceUpdateBtn.disabled = true;
  el.forceUpdateBtn.textContent = "Aktualisiere...";
  try {
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister()));
    }
  } catch {
    // Still reload even if cache cleanup partially failed.
  }
  window.location.reload();
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  const hadController = Boolean(navigator.serviceWorker.controller);
  let hasReloaded = false;

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController && !hasReloaded) {
      hasReloaded = true;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((registration) => {
      state.swRegistration = registration;
    })
    .catch(() => {});
}

function wireEvents() {
  for (const btn of el.tabButtons) {
    btn.addEventListener("click", () => setActiveTab(btn.dataset.tab));
  }

  el.shoppingDateBtn.addEventListener("click", openShoppingDateDialog);
  el.shoppingDateForm.addEventListener("submit", saveShoppingDate);
  el.clearShoppingDateBtn.addEventListener("click", clearShoppingDate);
  el.clearShoppingTimeBtn.addEventListener("click", () => {
    el.shoppingTimeInput.value = "";
  });
  for (const btn of el.quickDateButtons) {
    btn.addEventListener("click", () => applyQuickDate(btn.dataset.quickDate));
  }

  el.addWithDetailsBtn.addEventListener("click", () => {
    const prefill = el.taskInput.value.trim();
    if (state.activeTab === "essensplan") {
      openMealTaskDialog(null, prefill);
    } else {
      openHaushaltTaskDialog(null, prefill);
    }
  });

  el.rescheduleForm.addEventListener("submit", saveRescheduleForm);
  el.clearRescheduleTimeBtn.addEventListener("click", () => {
    el.rescheduleTimeInput.value = "";
  });
  for (const btn of el.rescheduleInstantButtons) {
    btn.addEventListener("click", () => handleInstantReschedule(btn.dataset.instantDue));
  }
  el.rescheduleDialog.addEventListener("close", () => {
    state.reschedulingTask = null;
  });

  el.haushaltTaskForm.addEventListener("submit", saveHaushaltTaskForm);
  el.haushaltTitleInput.addEventListener("input", () => {
    if (!el.haushaltFormError.hidden) {
      el.haushaltFormError.hidden = true;
      el.haushaltFormError.textContent = "";
    }
  });
  el.clearHaushaltTimeBtn.addEventListener("click", () => {
    el.haushaltTimeInput.value = "";
  });
  for (const btn of el.haushaltPriorityButtons) {
    btn.addEventListener("click", () =>
      setHaushaltPrioritySelection(Number(btn.dataset.prio))
    );
  }
  for (const btn of el.haushaltDueButtons) {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.haushaltDue;
      if (kind === "none") {
        el.haushaltDateInput.value = "";
        el.haushaltTimeInput.value = "";
        el.haushaltRecurrenceSelect.value = "none";
      } else {
        el.haushaltDateInput.value = computeQuickDateString(kind);
      }
    });
  }
  el.haushaltTaskDialog.addEventListener("close", () => {
    state.haushaltEditingTask = null;
  });

  el.mealPlanForm.addEventListener("submit", saveMealPlanForm);
  el.clearMealPlanTimeBtn.addEventListener("click", () => {
    el.mealPlanTimeInput.value = "";
  });
  el.mealPlanDialog.addEventListener("close", () => {
    state.planningMealTask = null;
  });

  el.mealTaskForm.addEventListener("submit", saveMealTaskForm);
  el.mealTitleInput.addEventListener("input", () => {
    if (!el.mealFormError.hidden) {
      el.mealFormError.hidden = true;
      el.mealFormError.textContent = "";
    }
  });
  el.mealDateInput.addEventListener("input", refreshMealDialogDaySelection);
  el.clearMealTimeBtn.addEventListener("click", () => {
    el.mealTimeInput.value = "";
  });
  el.mealTaskDialog.addEventListener("close", () => {
    state.mealEditingTask = null;
  });

  el.forceUpdateBtn.addEventListener("click", forceAppUpdate);

  el.refreshBtn.addEventListener("click", async () => {
    if (!ensureConfigured("shopping")) {
      return;
    }
    await refreshAllData({ showMessage: true, includeCompleted: true });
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
  el.menuPricesBtn.addEventListener("click", openPricesDialog);
  el.openPricesFromSummaryBtn.addEventListener("click", openPricesDialog);
  el.menuCleanupBtn.addEventListener("click", openCleanupDialog);
  el.menuAutoSortBtn.addEventListener("click", async () => {
    state.autoSort = !state.autoSort;
    state.configUpdatedAt = new Date().toISOString();
    writeJsonStorage(STORAGE_KEYS.autoSort, state.autoSort);
    writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
    renderSettingsToggles();
    showToast(`Automatisch sortieren ${state.autoSort ? "aktiviert" : "deaktiviert"}.`);
    await syncConfigToShoppingTask({ silent: true });
  });
  async function toggleShowPrices() {
    closeSettingsMenu();
    state.showPrices = !state.showPrices;
    state.configUpdatedAt = new Date().toISOString();
    writeJsonStorage(STORAGE_KEYS.showPrices, state.showPrices);
    writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
    renderSettingsToggles();
    renderActiveView();
    showToast(`Preisanzeige ${state.showPrices ? "aktiviert" : "deaktiviert"}.`);
    await syncConfigToShoppingTask({ silent: true });
  }
  el.priceToggleBtn.addEventListener("click", toggleShowPrices);
  el.menuShowPricesBtn.addEventListener("click", toggleShowPrices);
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
      if (state.swRegistration) {
        state.swRegistration.update().catch(() => {});
      }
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
    const tab = state.activeTab;
    if (!ensureConfigured(tab)) {
      return;
    }
    let ok = false;
    if (tab === "shopping") {
      ok = await addShoppingItemText(raw, { enrich: true });
    } else {
      ok = await addGenericTaskText(raw, tab);
    }
    if (ok) {
      el.taskInput.value = "";
      renderSuggestions();
    }
    el.taskInput.focus();
  });

  el.taskInput.addEventListener("input", renderSuggestions);

  el.toggleTokenBtn.addEventListener("click", () => {
    el.tokenInput.type = el.tokenInput.type === "password" ? "text" : "password";
  });
  el.loadCandidatesBtn.addEventListener("click", loadShoppingCandidates);
  el.pickerCloseBtn.addEventListener("click", () => {
    state.pickerRole = null;
    renderPickerPanel();
  });
  el.candidateFilterInput.addEventListener("input", renderPickerPanel);

  el.taskIdInput.addEventListener("input", () => {
    state.draftListIds.shopping = el.taskIdInput.value.trim();
    renderListSlots();
  });
  el.haushaltTaskIdInput.addEventListener("input", () => {
    state.draftListIds.haushalt = el.haushaltTaskIdInput.value.trim();
    renderListSlots();
  });
  el.essensplanTaskIdInput.addEventListener("input", () => {
    state.draftListIds.essensplan = el.essensplanTaskIdInput.value.trim();
    renderListSlots();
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
  el.saveFavoritesBtn.addEventListener("click", async () => {
    state.quickAddItems = state.workingFavorites.map((i) => ({ ...i }));
    state.configUpdatedAt = new Date().toISOString();
    writeJsonStorage(STORAGE_KEYS.quickAddItems, state.quickAddItems);
    writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
    renderQuickAddBar();
    el.favoritesDialog.close();
    showToast("Favoriten gespeichert.");
    await syncConfigToShoppingTask({ silent: true });
  });

  el.resetCategoriesBtn.addEventListener("click", () => {
    state.workingCategories = [...state.catalog.default_category_order];
    renderCategoriesManageList();
  });
  el.saveCategoriesBtn.addEventListener("click", async () => {
    state.categoryOrder = normalizeCategoryOrder(state.workingCategories, state.catalog);
    state.configUpdatedAt = new Date().toISOString();
    writeJsonStorage(STORAGE_KEYS.categoryOrder, state.categoryOrder);
    writeStringStorage(STORAGE_KEYS.configUpdatedAt, state.configUpdatedAt);
    el.categoriesDialog.close();
    showToast("Kategorien-Reihenfolge gespeichert.");
    await syncConfigToShoppingTask({ silent: true });
  });

  el.cleanupConfirmBtn.addEventListener("click", runDeleteCompleted);

  el.pricesForm.addEventListener("submit", submitPriceForm);
  el.resetCustomPricesBtn.addEventListener("click", async () => {
    await persistAndSyncCustomPrices({}, "Eigene Preise zurückgesetzt.");
  });

  el.editTaskForm.addEventListener("submit", saveEditedTask);
  el.editTaskInput.addEventListener("input", () => {
    if (!el.editTaskError.hidden) {
      el.editTaskError.hidden = true;
      el.editTaskError.textContent = "";
    }
    if (state.editingTaskRole === "shopping" && !el.editTaskPriceWrap.hidden) {
      updateEditTaskPriceHint(el.editTaskInput.value);
    }
  });
  el.editTaskPriceInput.addEventListener("input", () => {
    if (!el.editTaskError.hidden) {
      el.editTaskError.hidden = true;
      el.editTaskError.textContent = "";
    }
  });
  el.clearEditTaskPriceBtn.addEventListener("click", () => {
    el.editTaskPriceInput.value = "";
    el.editTaskPriceInput.focus();
  });
  el.editTaskDialog.addEventListener("close", () => {
    state.editingTask = null;
  });
}

async function init() {
  setupDialogDismissSupport();
  wireEvents();

  registerServiceWorker();

  const response = await fetch("./catalog.json?v=12", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Katalog konnte nicht geladen werden.");
  }
  state.catalog = prepareCatalog(await response.json());

  el.aboutVersionText.textContent = `Version ${state.catalog.version} (Build ${state.catalog.build_number})`;
  if (state.catalog.github_repo_url) {
    el.aboutGithubLink.href = state.catalog.github_repo_url;
  }

  state.token = readStringStorage(STORAGE_KEYS.token);
  state.listIds = {
    shopping: readStringStorage(STORAGE_KEYS.shoppingTaskId),
    haushalt: readStringStorage(STORAGE_KEYS.haushaltTaskId),
    essensplan: readStringStorage(STORAGE_KEYS.essensplanTaskId),
  };
  const savedTab = readStringStorage(STORAGE_KEYS.activeTab);
  state.activeTab = TAB_ORDER.includes(savedTab) ? savedTab : "shopping";
  state.categoryOrder = normalizeCategoryOrder(
    readJsonStorage(STORAGE_KEYS.categoryOrder),
    state.catalog
  );
  state.quickAddItems = normalizeQuickAddItems(
    readJsonStorage(STORAGE_KEYS.quickAddItems),
    state.catalog
  );
  state.customPrices = normalizeCustomPrices(
    readJsonStorage(STORAGE_KEYS.customPrices)
  );
  state.showPrices = parseBoolPref(readJsonStorage(STORAGE_KEYS.showPrices), false);
  state.autoSort = parseBoolPref(readJsonStorage(STORAGE_KEYS.autoSort), false);
  state.autoRefresh = parseBoolPref(readJsonStorage(STORAGE_KEYS.autoRefresh), false);
  state.configUpdatedAt = readStringStorage(STORAGE_KEYS.configUpdatedAt);
  renderSettingsToggles();

  renderActiveView();

  if (isConfigured()) {
    await refreshAllData({ includeCompleted: true });
  } else {
    openConnectionDialog();
  }
}

init().catch((error) => {
  showToast(`Initialisierungsfehler: ${error.message}`);
});
