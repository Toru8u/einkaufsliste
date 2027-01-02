const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B50\u2B55]/u;
const EMOJI_STRIP_RE = /[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B50\u2B55\uFE0F\u200D]/gu;
const WHITESPACE_RE = /\s+/g;

const LEADING_QTY_RE =
  /^\s*\d+(?:[.,]\d+)?\s*(?:x|mal|st\.?|stück|pkg\.?|packung(?:en)?|pck\.?|becher|glas|gläser|dose(?:n)?|flasche(?:n)?|netz(?:e)?|bund|kg|g|mg|l|ml)?\b[\s:-]*/i;

const LEADING_MULTIPLIER_RE =
  /^((?:[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u2B50\u2B55][\uFE0F\u200D]*\s+)*)(\d+)\s*[xX×]\s+(.+)$/u;

const SHOPPING_KEYWORDS = ["einkauf", "shopping", "supermarkt", "🛒"];

/**
 * Convert Python Unicode `\b` boundaries to JS Unicode-property boundaries.
 */
export function compileWordPattern(pattern) {
  let converted = "";
  for (let i = 0; i < pattern.length; i += 1) {
    if (pattern[i] === "\\" && pattern[i + 1] === "b") {
      const prev = i > 0 ? pattern[i - 1] : "";
      const isAfterWord = /[A-Za-z0-9_äöüÄÖÜß\])]/.test(prev);
      converted += isAfterWord ? "(?![\\p{L}\\p{N}_])" : "(?<![\\p{L}\\p{N}_])";
      i += 1;
    } else {
      converted += pattern[i];
    }
  }
  return new RegExp(converted, "iu");
}

function compileRuleGroup(rules, isCategory) {
  return (rules || []).map((rule) => ({
    value: isCategory ? rule.category_id : rule.emoji,
    substrings: rule.substrings || [],
    regexes: (rule.word_patterns || []).map(compileWordPattern),
  }));
}

function compilePriceRuleGroup(rules) {
  return (rules || []).map((rule) => ({
    unitPrice: Number(rule.unit_price),
    label: String(rule.label || ""),
    substrings: rule.substrings || [],
    regexes: (rule.word_patterns || []).map(compileWordPattern),
  }));
}

export function prepareCatalog(rawCatalog) {
  return {
    ...rawCatalog,
    _compiledCategoryOverrides: compileRuleGroup(
      rawCatalog.category_override_rules,
      true
    ),
    _compiledCategoryRules: compileRuleGroup(rawCatalog.category_rules, true),
    _compiledEmojiOverrides: compileRuleGroup(
      rawCatalog.emoji_override_rules,
      false
    ),
    _compiledProductEmojis: compileRuleGroup(
      rawCatalog.product_emoji_rules,
      false
    ),
    _compiledPriceOverrides: compilePriceRuleGroup(
      rawCatalog.price_override_rules
    ),
    _compiledProductPrices: compilePriceRuleGroup(
      rawCatalog.product_price_rules
    ),
  };
}

function ensurePrepared(catalog) {
  if (catalog._compiledCategoryOverrides) {
    return catalog;
  }
  return prepareCatalog(catalog);
}

function matchesRule(text, rule) {
  if (rule.substrings.some((sub) => text.includes(sub))) {
    return true;
  }
  return rule.regexes.some((rx) => rx.test(text));
}

export function hasEmoji(text) {
  return EMOJI_RE.test(String(text || ""));
}

export function stripEmojis(text) {
  return String(text || "")
    .replace(EMOJI_STRIP_RE, "")
    .replace(WHITESPACE_RE, " ")
    .trim();
}

export function normalizeItemName(name) {
  const cleaned = stripEmojis(name).toLowerCase();
  let text = cleaned;
  while (true) {
    const stripped = text.replace(LEADING_QTY_RE, "").trim();
    if (stripped === text) {
      break;
    }
    text = stripped;
  }
  return text || cleaned;
}

export function normalizeCategoryOrder(order, catalog) {
  const categories = catalog.categories || {};
  const defaults = catalog.default_category_order || Object.keys(categories);
  const result = [];
  const seen = new Set();

  if (Array.isArray(order)) {
    for (const catId of order) {
      if (Object.hasOwn(categories, catId) && !seen.has(catId)) {
        result.push(catId);
        seen.add(catId);
      }
    }
  }
  for (const catId of defaults) {
    if (!seen.has(catId)) {
      result.push(catId);
      seen.add(catId);
    }
  }
  return result;
}

export function categorizeItem(name, rawCatalog) {
  const catalog = ensurePrepared(rawCatalog);
  const rawLower = stripEmojis(name).toLowerCase();
  const normalized = normalizeItemName(name);

  for (const candidate of [normalized, rawLower]) {
    for (const rule of catalog._compiledCategoryOverrides) {
      if (matchesRule(candidate, rule)) {
        return catalog.categories[rule.value];
      }
    }
  }

  for (const candidate of [normalized, rawLower]) {
    for (const rule of catalog._compiledCategoryRules) {
      if (matchesRule(candidate, rule)) {
        return catalog.categories[rule.value];
      }
    }
  }

  return catalog.categories.sonstiges;
}

export function sortTasks(tasks, rawCatalog, categoryOrder = null) {
  const catalog = ensurePrepared(rawCatalog);
  const order = normalizeCategoryOrder(categoryOrder, catalog);
  const rankMap = new Map(order.map((catId, index) => [catId, index]));

  return [...tasks].sort((a, b) => {
    const aText = String(a.content || "");
    const bText = String(b.content || "");
    const aRank = rankMap.get(categorizeItem(aText, catalog).id) ?? 999;
    const bRank = rankMap.get(categorizeItem(bText, catalog).id) ?? 999;
    if (aRank !== bRank) {
      return aRank - bRank;
    }
    const aNorm = normalizeItemName(aText);
    const bNorm = normalizeItemName(bText);
    if (aNorm !== bNorm) {
      return aNorm < bNorm ? -1 : 1;
    }
    const aRaw = stripEmojis(aText).toLowerCase();
    const bRaw = stripEmojis(bText).toLowerCase();
    if (aRaw === bRaw) {
      return 0;
    }
    return aRaw < bRaw ? -1 : 1;
  });
}

function normalizeForLookup(name) {
  const rawLower = stripEmojis(name).toLowerCase();
  const normalized = rawLower.replace(LEADING_QTY_RE, "").trim() || rawLower;
  return [normalized, rawLower];
}

export function buildCustomEmojiMap(items) {
  const custom = {};
  for (const item of items || []) {
    const emoji = String(item.emoji || "").trim();
    if (!emoji) {
      continue;
    }
    const key = normalizeItemName(item.name || "");
    if (key) {
      custom[key] = emoji;
    }
  }
  return custom;
}

function matchCustomEmoji(normalized, rawLower, customEmojis) {
  if (!customEmojis) {
    return null;
  }
  const cleanedMap = new Map();
  for (const [key, value] of Object.entries(customEmojis)) {
    const cleanKey = stripEmojis(key).toLowerCase().trim();
    const cleanVal = String(value || "").trim();
    if (cleanKey && cleanVal) {
      cleanedMap.set(cleanKey, cleanVal);
    }
  }

  for (const candidate of [normalized, rawLower]) {
    if (cleanedMap.has(candidate)) {
      return cleanedMap.get(candidate);
    }
  }

  const keysByLength = [...cleanedMap.keys()].sort((a, b) => b.length - a.length);
  for (const key of keysByLength) {
    if (key.length >= 3 && normalized.includes(key)) {
      return cleanedMap.get(key);
    }
  }
  return null;
}

export function getProductEmoji(name, rawCatalog, customEmojis = null) {
  const catalog = ensurePrepared(rawCatalog);
  const [normalized, rawLower] = normalizeForLookup(name);
  if (!rawLower) {
    return null;
  }

  const customMatch = matchCustomEmoji(normalized, rawLower, customEmojis);
  if (customMatch !== null) {
    return customMatch;
  }

  for (const candidate of [normalized, rawLower]) {
    for (const rule of catalog._compiledEmojiOverrides) {
      if (matchesRule(candidate, rule)) {
        return rule.value;
      }
    }
  }

  for (const candidate of [normalized, rawLower]) {
    for (const rule of catalog._compiledProductEmojis) {
      if (matchesRule(candidate, rule)) {
        return rule.value;
      }
    }
  }

  return null;
}

export function addProductEmoji(name, rawCatalog, customEmojis = null) {
  const stripped = String(name || "").trim();
  if (!stripped || hasEmoji(stripped)) {
    return stripped;
  }
  const emoji = getProductEmoji(stripped, rawCatalog, customEmojis);
  return emoji ? `${stripped} ${emoji}` : stripped;
}

export function incrementItemQuantity(content) {
  const stripped = String(content || "").trim();
  if (!stripped) {
    return "";
  }
  const match = LEADING_MULTIPLIER_RE.exec(stripped);
  if (match) {
    const [, prefix, countStr, rest] = match;
    const nextCount = Math.max(Number.parseInt(countStr, 10) + 1, 2);
    return `${prefix}${nextCount}x ${rest.trim()}`;
  }
  return `2x ${stripped}`;
}

export function normalizeQuickAddItems(rawItems, catalog) {
  const defaults = catalog.default_quick_add_items || [];
  if (!Array.isArray(rawItems)) {
    return defaults.map((item) => ({ ...item }));
  }

  const result = [];
  const seen = new Set();
  for (const entry of rawItems) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!name) {
      continue;
    }
    const emoji = typeof entry.emoji === "string" ? entry.emoji.trim() : "";
    const emojiOnly = Boolean(entry.emoji_only);
    const key = normalizeItemName(name);
    if (!seen.has(key)) {
      result.push({ name, emoji, emoji_only: emojiOnly });
      seen.add(key);
    }
  }
  return result;
}

function resolveItemEmoji(item, catalog, customEmojis) {
  const explicit = String(item.emoji || "").trim();
  if (explicit) {
    return explicit;
  }
  return getProductEmoji(item.name, catalog, customEmojis);
}

export function chipLabel(item, catalog, customEmojis = null) {
  if (item.emoji_only) {
    const emoji = resolveItemEmoji(item, catalog, customEmojis);
    if (emoji) {
      return emoji;
    }
  }
  return item.name;
}

export function formatItemForList(item, catalog, customEmojis = null) {
  const name = String(item.name || "").trim();
  if (!name || hasEmoji(name)) {
    return name;
  }
  const emoji = resolveItemEmoji(item, catalog, customEmojis);
  return emoji ? `${name} ${emoji}` : name;
}

export function getAutocompleteSuggestions(
  query,
  quickAddItems,
  catalog,
  existingTaskContents = [],
  customEmojis = null,
  limit = 6
) {
  const cleanedQuery = String(query || "").trim().toLowerCase();
  if (!cleanedQuery || limit <= 0) {
    return [];
  }

  const existingNormalized = new Set(
    existingTaskContents.map((c) => normalizeItemName(c))
  );
  const candidates = [];
  const seen = new Set();

  for (const fav of quickAddItems || []) {
    const norm = normalizeItemName(fav.name);
    if (norm && !seen.has(norm)) {
      candidates.push({ name: fav.name, fav });
      seen.add(norm);
    }
  }

  for (const product of catalog.common_autocomplete_products || []) {
    const norm = normalizeItemName(product);
    if (norm && !seen.has(norm)) {
      candidates.push({ name: product, fav: null });
      seen.add(norm);
    }
  }

  const scored = [];
  for (const { name, fav } of candidates) {
    const nameLower = name.toLowerCase();
    if (!nameLower.includes(cleanedQuery)) {
      continue;
    }
    const norm = normalizeItemName(name);
    const alreadyOnList = existingNormalized.has(norm) ? 1 : 0;
    const notPrefix = nameLower.startsWith(cleanedQuery) ? 0 : 1;
    const notFavorite = fav !== null ? 0 : 1;
    const formatted =
      fav !== null
        ? formatItemForList(fav, catalog, customEmojis)
        : addProductEmoji(name, catalog, customEmojis);
    scored.push({
      alreadyOnList,
      notPrefix,
      notFavorite,
      nameLower,
      formatted,
    });
  }

  scored.sort((a, b) => {
    if (a.alreadyOnList !== b.alreadyOnList) {
      return a.alreadyOnList - b.alreadyOnList;
    }
    if (a.notPrefix !== b.notPrefix) {
      return a.notPrefix - b.notPrefix;
    }
    if (a.notFavorite !== b.notFavorite) {
      return a.notFavorite - b.notFavorite;
    }
    return a.nameLower.localeCompare(b.nameLower, "de");
  });

  return scored.slice(0, limit).map((entry) => entry.formatted);
}

export function sortShoppingListCandidates(candidates) {
  return [...candidates].sort((a, b) => {
    const aLower = String(a.content || "").toLowerCase();
    const bLower = String(b.content || "").toLowerCase();
    const aHint = SHOPPING_KEYWORDS.some((kw) => aLower.includes(kw)) ? 0 : 1;
    const bHint = SHOPPING_KEYWORDS.some((kw) => bLower.includes(kw)) ? 0 : 1;
    if (aHint !== bHint) {
      return aHint - bHint;
    }
    if (a.subtaskCount !== b.subtaskCount) {
      return b.subtaskCount - a.subtaskCount;
    }
    const projCmp = String(a.projectName || "")
      .toLowerCase()
      .localeCompare(String(b.projectName || "").toLowerCase(), "de");
    if (projCmp !== 0) {
      return projCmp;
    }
    return aLower.localeCompare(bLower, "de");
  });
}

export function filterCandidates(candidates, query) {
  const needle = String(query || "").trim().toLowerCase();
  if (!needle) {
    return [...candidates];
  }
  return candidates.filter(
    (c) =>
      String(c.content || "").toLowerCase().includes(needle) ||
      String(c.projectName || "").toLowerCase().includes(needle) ||
      String(c.taskId || "").toLowerCase().includes(needle)
  );
}

export function parseBoolPref(value, defaultValue = false) {
  if (value === null || value === undefined) {
    return defaultValue;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0 && !Number.isNaN(value);
  }
  if (typeof value === "string") {
    const cleaned = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(cleaned)) {
      return true;
    }
    if (["false", "0", "no", "off"].includes(cleaned)) {
      return false;
    }
  }
  return defaultValue;
}

export function shouldTriggerAutoRefresh({
  enabled,
  configured,
  busy,
  dialogOpen,
  nowMs,
  lastSyncMs,
  cooldownMs = 3000,
}) {
  if (!enabled || !configured || busy || dialogOpen) {
    return false;
  }
  return nowMs - lastSyncMs >= cooldownMs;
}

export const LIST_ROLES = {
  shopping: {
    id: "shopping",
    label: "Einkaufen",
    icon: "🛍️",
    defaultTitle: "🛍️ Einkaufen",
    keywords: SHOPPING_KEYWORDS.concat(["🛍"]),
    defaultDescription: "⚠️ Nicht dauerhaft erledigen",
    required: true,
  },
  haushalt: {
    id: "haushalt",
    label: "Haushalt",
    icon: "🧼",
    defaultTitle: "🧼 Haushalt",
    keywords: ["haushalt", "todo", "aufgaben", "🧼", "✅", "🏠"],
    defaultDescription: "",
    required: false,
  },
  essensplan: {
    id: "essensplan",
    label: "Essensplan",
    icon: "👩‍🍳",
    defaultTitle: "👩‍🍳 Essensplan",
    keywords: ["essen", "wochenplan", "rezept", "kochen", "meal", "👩‍🍳", "🍽"],
    defaultDescription: "",
    required: false,
  },
};

export const CONFIG_START_MARKER = "[einkaufsliste-config:v1]";
export const CONFIG_END_MARKER = "[/einkaufsliste-config]";

const FORBIDDEN_CONFIG_KEYS = new Set(["token", "apiToken", "api_token"]);
const CONFIG_BLOCK_RE = new RegExp(
  `(?:\\r?\\n)*---\\r?\\n\\s*\\[einkaufsliste-config:v1\\][\\s\\S]*?\\[/einkaufsliste-config\\]|\\s*\\[einkaufsliste-config:v1\\][\\s\\S]*?\\[/einkaufsliste-config\\]`,
  "g"
);

function candidateMatchesRole(candidate, roleDef) {
  const lowered = String(candidate?.content || "").toLowerCase();
  return roleDef.keywords.some((kw) => lowered.includes(kw.toLowerCase()));
}

function getCandidateRoleBucket(candidate, roleDef, preferredProjId) {
  const hasKeyword = candidateMatchesRole(candidate, roleDef);
  const sameProject =
    Boolean(preferredProjId) &&
    String(candidate?.projectId || "") === preferredProjId;
  if (hasKeyword && sameProject) {
    return 0;
  }
  if (hasKeyword) {
    return 1;
  }
  if (sameProject) {
    return 2;
  }
  return 3;
}

export function sortCandidatesForRole(candidates, role, preferredProjectId = "") {
  const roleDef = LIST_ROLES[role] || LIST_ROLES.shopping;
  const preferredProjId = String(preferredProjectId || "").trim();

  return [...(candidates || [])].sort((a, b) => {
    const aBucket = getCandidateRoleBucket(a, roleDef, preferredProjId);
    const bBucket = getCandidateRoleBucket(b, roleDef, preferredProjId);
    if (aBucket !== bBucket) {
      return aBucket - bBucket;
    }
    const aCount = a.subtaskCount || 0;
    const bCount = b.subtaskCount || 0;
    if (aCount !== bCount) {
      return bCount - aCount;
    }
    const projCmp = String(a.projectName || "")
      .toLowerCase()
      .localeCompare(String(b.projectName || "").toLowerCase(), "de");
    if (projCmp !== 0) {
      return projCmp;
    }
    return String(a.content || "")
      .toLowerCase()
      .localeCompare(String(b.content || "").toLowerCase(), "de");
  });
}

export function findBestCandidateForRole(
  candidates,
  role,
  excludeIds = [],
  preferredProjectId = ""
) {
  const roleDef = LIST_ROLES[role];
  if (!roleDef) {
    return null;
  }
  const excluded = new Set((excludeIds || []).map((id) => String(id)));
  const sorted = sortCandidatesForRole(candidates, role, preferredProjectId);
  for (const candidate of sorted) {
    if (excluded.has(String(candidate.taskId || ""))) {
      continue;
    }
    if (candidateMatchesRole(candidate, roleDef)) {
      return candidate;
    }
  }
  return null;
}

export function sanitizeSyncedConfig(rawConfig, catalog) {
  const source = rawConfig && typeof rawConfig === "object" ? rawConfig : {};
  const lists = source.lists && typeof source.lists === "object" ? source.lists : {};
  return {
    v: 1,
    updatedAt: typeof source.updatedAt === "string" ? source.updatedAt : "",
    lists: {
      haushalt: String(lists.haushalt || "").trim(),
      essensplan: String(lists.essensplan || "").trim(),
    },
    categoryOrder: normalizeCategoryOrder(source.categoryOrder, catalog),
    favorites: normalizeQuickAddItems(source.favorites, catalog),
    autoSort: parseBoolPref(source.autoSort, false),
    showPrices: parseBoolPref(source.showPrices, false),
    customPrices: normalizeCustomPrices(source.customPrices),
  };
}

function stripForbiddenKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripForbiddenKeys);
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_CONFIG_KEYS.has(k)) {
      continue;
    }
    clean[k] = stripForbiddenKeys(v);
  }
  return clean;
}

export function parseConfigFromDescription(description) {
  if (typeof description !== "string" || !description) {
    return null;
  }
  const startIdx = description.indexOf(CONFIG_START_MARKER);
  if (startIdx === -1) {
    return null;
  }
  const contentStart = startIdx + CONFIG_START_MARKER.length;
  const endIdx = description.indexOf(CONFIG_END_MARKER, contentStart);
  if (endIdx === -1) {
    return null;
  }
  const jsonText = description.slice(contentStart, endIdx).trim();
  if (!jsonText) {
    return null;
  }
  try {
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? stripForbiddenKeys(parsed)
      : null;
  } catch {
    return null;
  }
}

export function mergeConfigIntoDescription(existingDescription, configObj) {
  const safeConfig = stripForbiddenKeys(configObj || {});
  const json = JSON.stringify(safeConfig);
  const block = `${CONFIG_START_MARKER}\n${json}\n${CONFIG_END_MARKER}`;

  const raw = typeof existingDescription === "string" ? existingDescription : "";
  const cleaned = raw.replace(CONFIG_BLOCK_RE, "").trimEnd();
  if (!cleaned.trim()) {
    return block;
  }
  return `${cleaned}\n\n---\n${block}`;
}

export function partitionTasksByParent(allTasks, listIds) {
  const ids = {
    shopping: String(listIds?.shopping || "").trim(),
    haushalt: String(listIds?.haushalt || "").trim(),
    essensplan: String(listIds?.essensplan || "").trim(),
  };

  const parents = {
    shopping: null,
    haushalt: null,
    essensplan: null,
  };
  const tasksByTab = {
    shopping: [],
    haushalt: [],
    essensplan: [],
  };

  const roles = ["shopping", "haushalt", "essensplan"];
  for (const task of allTasks || []) {
    const taskId = String(task?.id || "");
    const parentId = String(task?.parent_id || "");
    for (const role of roles) {
      if (!ids[role]) {
        continue;
      }
      if (taskId === ids[role]) {
        parents[role] = task;
      } else if (parentId === ids[role]) {
        tasksByTab[role].push(task);
      }
    }
  }

  for (const role of roles) {
    tasksByTab[role].sort(
      (a, b) => (a.order ?? a.child_order ?? 0) - (b.order ?? b.child_order ?? 0)
    );
  }

  return { parents, tasksByTab };
}

export function normalizeCompletedTasks(rawItems, parentTaskId) {
  const targetParent = String(parentTaskId || "").trim();
  if (!targetParent) {
    return [];
  }

  const seen = new Set();
  const result = [];
  for (const item of rawItems || []) {
    const itemId = item?.id !== undefined && item?.id !== null ? String(item.id) : "";
    if (!itemId) {
      continue;
    }
    if (String(item.parent_id || "") !== targetParent) {
      continue;
    }
    if (itemId === targetParent || !item.completed_at) {
      continue;
    }
    if (seen.has(itemId)) {
      continue;
    }
    seen.add(itemId);
    result.push({
      id: itemId,
      content: String(item.content || ""),
      parent_id: String(item.parent_id || ""),
      completed_at: String(item.completed_at || ""),
      description: String(item.description || ""),
      due: item.due || null,
      priority: item.priority,
    });
  }

  result.sort((a, b) => {
    const ta = Date.parse(a.completed_at);
    const tb = Date.parse(b.completed_at);
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) {
      return tb - ta;
    }
    if (a.completed_at === b.completed_at) {
      return 0;
    }
    return a.completed_at < b.completed_at ? 1 : -1;
  });

  return result;
}

export function hasExplicitQuantity(text) {
  const cleaned = stripEmojis(text);
  return Boolean(cleaned) && LEADING_QTY_RE.test(cleaned);
}

export function planShoppingAddAction(
  inputText,
  completedTasks,
  catalog,
  customEmojis = null
) {
  const targetContent = addProductEmoji(inputText, catalog, customEmojis);
  const targetNorm = normalizeItemName(inputText);
  if (!targetNorm) {
    return { type: "create", content: targetContent };
  }

  const match = (completedTasks || []).find(
    (task) => normalizeItemName(task?.content || "") === targetNorm
  );
  if (match) {
    return {
      type: "reopen",
      task: match,
      updatedContent: match.content === targetContent ? null : targetContent,
    };
  }
  return { type: "create", content: targetContent };
}

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(num) {
  return String(num).padStart(2, "0");
}

function toLocalDateInputValue(dateObj) {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
}

export function parseTodoistDueDate(due) {
  if (!due || typeof due !== "object") {
    return null;
  }
  const raw = typeof due.datetime === "string" && due.datetime.trim()
    ? due.datetime.trim()
    : typeof due.date === "string" && due.date.trim()
      ? due.date.trim()
      : "";
  if (!raw) {
    return null;
  }

  const dateOnlyMatch = DATE_ONLY_RE.exec(raw);
  if (dateOnlyMatch) {
    const year = Number.parseInt(dateOnlyMatch[1], 10);
    const month = Number.parseInt(dateOnlyMatch[2], 10);
    const day = Number.parseInt(dateOnlyMatch[3], 10);
    const dateObj = new Date(year, month - 1, day);
    if (
      dateObj.getFullYear() !== year ||
      dateObj.getMonth() !== month - 1 ||
      dateObj.getDate() !== day
    ) {
      return null;
    }
    return { dateObj, hasTime: false };
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return { dateObj: parsed, hasTime: raw.includes("T") };
}

function calendarDayDiff(targetDate, nowDate) {
  const targetUtc = Date.UTC(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate()
  );
  const nowUtc = Date.UTC(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate()
  );
  return Math.round((targetUtc - nowUtc) / 86400000);
}

export function formatDueDateLabel(due, { now = new Date(), longWeekday = false } = {}) {
  if (!due || typeof due !== "object") {
    return "";
  }
  const parsed = parseTodoistDueDate(due);
  if (!parsed) {
    const fallback = typeof due.string === "string" ? due.string.trim() : "";
    if (!fallback) {
      return "";
    }
    return due.is_recurring ? `${fallback} 🔁` : fallback;
  }

  const { dateObj, hasTime } = parsed;
  const dayDiff = calendarDayDiff(dateObj, now);
  let dateLabel = "";
  if (dayDiff === 0) {
    dateLabel = "Heute";
  } else if (dayDiff === 1) {
    dateLabel = "Morgen";
  } else if (dayDiff === -1) {
    dateLabel = "Gestern";
  } else {
    dateLabel = dateObj.toLocaleDateString("de-DE", {
      weekday: longWeekday ? "long" : "short",
      day: "2-digit",
      month: "2-digit",
    });
  }

  if (hasTime) {
    const timeLabel = `${pad2(dateObj.getHours())}:${pad2(dateObj.getMinutes())}`;
    dateLabel = `${dateLabel} um ${timeLabel}`;
  }

  if (due.is_recurring) {
    return `${dateLabel} 🔁`;
  }
  return dateLabel;
}

export function extractDueEditorValues(due) {
  const parsed = parseTodoistDueDate(due);
  if (!parsed) {
    return { date: "", time: "", recurrence: "none" };
  }
  const { dateObj, hasTime } = parsed;
  let recurrence = "none";
  if (due?.is_recurring) {
    const s = String(due.string || "").toLowerCase();
    if (s.includes("tag") || s.includes("day") || s.includes("täglich") || s.includes("daily")) {
      recurrence = "daily";
    } else if (s.includes("woche") || s.includes("week")) {
      recurrence = "weekly";
    }
  }
  return {
    date: toLocalDateInputValue(dateObj),
    time: hasTime ? `${pad2(dateObj.getHours())}:${pad2(dateObj.getMinutes())}` : "",
    recurrence,
  };
}

export function buildShoppingDueUpdatePayload({ date, time = "", recurrence = "none" } = {}) {
  const cleanDate = String(date || "").trim();
  const cleanTime = String(time || "").trim();
  const cleanRecurrence = recurrence === "daily" || recurrence === "weekly" ? recurrence : "none";

  if (!cleanDate) {
    return { due_string: "no date" };
  }

  if (cleanRecurrence === "daily" || cleanRecurrence === "weekly") {
    const freq = cleanRecurrence === "daily" ? "every day" : "every week";
    const dueString = cleanTime
      ? `${freq} starting ${cleanDate} at ${cleanTime}`
      : `${freq} starting ${cleanDate}`;
    return { due_string: dueString, due_lang: "en" };
  }

  if (cleanTime) {
    const dateMatch = DATE_ONLY_RE.exec(cleanDate);
    const timeMatch = /^(\d{2}):(\d{2})$/.exec(cleanTime);
    if (dateMatch && timeMatch) {
      const localDate = new Date(
        Number.parseInt(dateMatch[1], 10),
        Number.parseInt(dateMatch[2], 10) - 1,
        Number.parseInt(dateMatch[3], 10),
        Number.parseInt(timeMatch[1], 10),
        Number.parseInt(timeMatch[2], 10),
        0,
        0
      );
      return { due_datetime: localDate.toISOString() };
    }
  }

  return { due_date: cleanDate };
}

export const TODOIST_PRIORITIES = [
  { apiValue: 4, level: 1, label: "P1 · Sehr hoch", shortLabel: "P1", colorKey: "p1" },
  { apiValue: 3, level: 2, label: "P2 · Hoch", shortLabel: "P2", colorKey: "p2" },
  { apiValue: 2, level: 3, label: "P3 · Mittel", shortLabel: "P3", colorKey: "p3" },
  { apiValue: 1, level: 4, label: "P4 · Normal", shortLabel: "P4", colorKey: "p4" },
];

export function getPriorityMeta(apiPriority) {
  const num = Number.parseInt(apiPriority, 10);
  return (
    TODOIST_PRIORITIES.find((p) => p.apiValue === num) || TODOIST_PRIORITIES[3]
  );
}

export function computeQuickDateString(kind, now = new Date()) {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (kind === "tomorrow") {
    target.setDate(target.getDate() + 1);
  } else if (kind === "dayAfter") {
    target.setDate(target.getDate() + 2);
  } else if (kind === "saturday") {
    const daysUntilSaturday = (6 - target.getDay() + 7) % 7 || 7;
    target.setDate(target.getDate() + daysUntilSaturday);
  } else if (kind === "monday" || kind === "nextWeek") {
    const daysUntilMonday = (1 - target.getDay() + 7) % 7 || 7;
    target.setDate(target.getDate() + daysUntilMonday);
  }
  return toLocalDateInputValue(target);
}

export function getTaskDueInfo(due, now = new Date()) {
  const parsed = parseTodoistDueDate(due);
  if (!parsed) {
    return {
      bucket: "none",
      isOverdue: false,
      isToday: false,
      dayDiff: null,
      hasTime: false,
      dateObj: null,
    };
  }
  const { dateObj, hasTime } = parsed;
  const dayDiff = calendarDayDiff(dateObj, now);
  const isToday = dayDiff === 0;
  const isOverdue =
    dayDiff < 0 || (dayDiff === 0 && hasTime && dateObj.getTime() < now.getTime());
  const bucket = isOverdue ? "overdue" : isToday ? "today" : "upcoming";
  return { bucket, isOverdue, isToday, dayDiff, hasTime, dateObj };
}

export function filterHaushaltTasks(tasks, filter = "all", now = new Date()) {
  const list = tasks || [];
  if (filter === "all") {
    return [...list];
  }
  return list.filter((task) => {
    const info = getTaskDueInfo(task?.due, now);
    if (filter === "overdue") {
      return info.isOverdue;
    }
    if (filter === "today") {
      return info.isToday;
    }
    if (filter === "important") {
      return getPriorityMeta(task?.priority).apiValue >= 3;
    }
    if (filter === "noDate") {
      return info.bucket === "none";
    }
    return true;
  });
}

export function getHaushaltFilterCounts(tasks, now = new Date()) {
  const counts = { all: 0, overdue: 0, today: 0, important: 0, noDate: 0 };
  for (const task of tasks || []) {
    counts.all += 1;
    const info = getTaskDueInfo(task?.due, now);
    if (info.isOverdue) {
      counts.overdue += 1;
    }
    if (info.isToday) {
      counts.today += 1;
    }
    if (getPriorityMeta(task?.priority).apiValue >= 3) {
      counts.important += 1;
    }
    if (info.bucket === "none") {
      counts.noDate += 1;
    }
  }
  return counts;
}

const BUCKET_RANK = {
  overdue: 0,
  today: 1,
  upcoming: 2,
  none: 3,
};

export function sortHaushaltTasks(tasks, now = new Date()) {
  const decorated = (tasks || []).map((task) => ({
    task,
    info: getTaskDueInfo(task?.due, now),
    prio: getPriorityMeta(task?.priority).apiValue,
    order: task?.order ?? task?.child_order ?? 0,
    title: String(task?.content || "").toLowerCase(),
  }));

  decorated.sort((a, b) => {
    const bucketDiff = BUCKET_RANK[a.info.bucket] - BUCKET_RANK[b.info.bucket];
    if (bucketDiff !== 0) {
      return bucketDiff;
    }

    if (a.info.bucket !== "none") {
      if (a.info.dayDiff !== b.info.dayDiff) {
        return a.info.dayDiff - b.info.dayDiff;
      }
      if (a.prio !== b.prio) {
        return b.prio - a.prio;
      }
      if (a.info.hasTime && b.info.hasTime) {
        const timeDiff = a.info.dateObj.getTime() - b.info.dateObj.getTime();
        if (timeDiff !== 0) {
          return timeDiff;
        }
      } else if (a.info.hasTime !== b.info.hasTime) {
        return a.info.hasTime ? -1 : 1;
      }
    } else if (a.prio !== b.prio) {
      return b.prio - a.prio;
    }

    if (a.order !== b.order) {
      return a.order - b.order;
    }
    return a.title.localeCompare(b.title, "de");
  });

  return decorated.map((entry) => entry.task);
}

const HAUSHALT_GROUPS = [
  { id: "overdue", label: "Überfällig", tone: "danger" },
  { id: "today", label: "Heute", tone: "success" },
  { id: "upcoming", label: "Geplant", tone: "brand" },
  { id: "none", label: "Ohne Datum", tone: "muted" },
];

export function groupHaushaltTasks(tasks, now = new Date()) {
  const sorted = sortHaushaltTasks(tasks, now);
  const buckets = { overdue: [], today: [], upcoming: [], none: [] };
  for (const task of sorted) {
    const info = getTaskDueInfo(task?.due, now);
    buckets[info.bucket].push(task);
  }
  return HAUSHALT_GROUPS.filter((g) => buckets[g.id].length > 0).map((g) => ({
    ...g,
    tasks: buckets[g.id],
  }));
}

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const LINK_TOKEN_RE = /\[([^\]\r\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>]+)/gi;
const TRAILING_PUNCT_RE = /[.,;:!?)]+$/;

export function parseTextWithLinks(text) {
  const raw = typeof text === "string" ? text : "";
  if (!raw) {
    return [];
  }
  const tokens = [];
  let lastIndex = 0;
  LINK_TOKEN_RE.lastIndex = 0;
  let match;
  while ((match = LINK_TOKEN_RE.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", value: raw.slice(lastIndex, match.index) });
    }
    if (match[1] && match[2]) {
      if (isSafeHttpUrl(match[2])) {
        tokens.push({ type: "link", label: match[1], href: match[2] });
      } else {
        tokens.push({ type: "text", value: match[0] });
      }
    } else if (match[3]) {
      let url = match[3];
      let trailing = "";
      const punctMatch = TRAILING_PUNCT_RE.exec(url);
      if (punctMatch) {
        trailing = punctMatch[0];
        url = url.slice(0, -trailing.length);
      }
      if (isSafeHttpUrl(url)) {
        tokens.push({ type: "link", label: url, href: url });
      } else {
        tokens.push({ type: "text", value: match[3] });
        trailing = "";
      }
      if (trailing) {
        tokens.push({ type: "text", value: trailing });
      }
    }
    lastIndex = LINK_TOKEN_RE.lastIndex;
  }
  if (lastIndex < raw.length) {
    tokens.push({ type: "text", value: raw.slice(lastIndex) });
  }
  return tokens;
}

export function buildHaushaltTaskPayload({
  content,
  description = "",
  priority = 1,
  date = "",
  time = "",
  recurrence = "none",
  dueChanged = false,
  isCreate = false,
} = {}) {
  const cleanPrio = getPriorityMeta(priority).apiValue;
  const payload = {
    content: String(content || "").trim(),
    description: String(description ?? ""),
    priority: cleanPrio,
  };

  const cleanDate = String(date || "").trim();
  if (isCreate) {
    if (cleanDate) {
      Object.assign(
        payload,
        buildShoppingDueUpdatePayload({ date: cleanDate, time, recurrence })
      );
    }
  } else if (dueChanged) {
    Object.assign(
      payload,
      buildShoppingDueUpdatePayload({ date: cleanDate, time, recurrence })
    );
  }

  return payload;
}

function getShortHostname(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

export function extractMealDescriptionParts(description) {
  const raw = typeof description === "string" ? description : "";
  if (!raw.trim()) {
    return { links: [], textWithoutBareLinks: "" };
  }

  const allTokens = parseTextWithLinks(raw);
  const links = [];
  const seenHrefs = new Set();

  for (const token of allTokens) {
    if (token.type !== "link") {
      continue;
    }
    if (seenHrefs.has(token.href)) {
      continue;
    }
    seenHrefs.add(token.href);
    const shortHost = getShortHostname(token.href);
    const isCustomLabel = token.label !== token.href;
    const label = isCustomLabel
      ? token.label
      : shortHost
        ? `Rezept (${shortHost})`
        : "Rezept öffnen";
    links.push({ label, href: token.href, shortHost });
  }

  const keptLines = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      keptLines.push("");
      continue;
    }
    const lineTokens = parseTextWithLinks(trimmed);
    const nonWhitespaceTokens = lineTokens.filter(
      (t) => t.type === "link" || t.value.trim() !== ""
    );
    const isBareLinkLine =
      nonWhitespaceTokens.length === 1 && nonWhitespaceTokens[0].type === "link";
    if (!isBareLinkLine) {
      keptLines.push(line.trimEnd());
    }
  }

  const textWithoutBareLinks = keptLines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { links, textWithoutBareLinks };
}

export function getUpcomingDays(count = 7, now = new Date()) {
  const result = [];
  const total = Math.max(1, count);
  for (let i = 0; i < total; i += 1) {
    const dateObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const date = toLocalDateInputValue(dateObj);
    const dayMonth = dateObj.toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
    });
    const shortWeekday = dateObj
      .toLocaleDateString("de-DE", { weekday: "short" })
      .replace(/\.$/, "");
    const longWeekday = dateObj.toLocaleDateString("de-DE", { weekday: "long" });

    const chipLabel =
      i === 0 ? "Heute" : i === 1 ? "Morgen" : `${shortWeekday} ${dayMonth}`;
    const headerLabel =
      i === 0
        ? `Heute · ${longWeekday}, ${dayMonth}`
        : i === 1
          ? `Morgen · ${longWeekday}, ${dayMonth}`
          : `${longWeekday}, ${dayMonth}`;

    result.push({
      date,
      dayDiff: i,
      chipLabel,
      headerLabel,
    });
  }
  return result;
}

export function filterEssensplanTasks(tasks, filter = "all", now = new Date()) {
  const list = tasks || [];
  if (filter === "all") {
    return [...list];
  }
  return list.filter((task) => {
    const info = getTaskDueInfo(task?.due, now);
    if (filter === "week") {
      return info.dayDiff !== null && info.dayDiff >= 0 && info.dayDiff <= 6;
    }
    if (filter === "ideas") {
      return info.bucket === "none";
    }
    if (filter === "recipes") {
      return extractMealDescriptionParts(task?.description).links.length > 0;
    }
    return true;
  });
}

export function getEssensplanFilterCounts(tasks, now = new Date()) {
  const counts = { all: 0, week: 0, ideas: 0, recipes: 0 };
  for (const task of tasks || []) {
    counts.all += 1;
    const info = getTaskDueInfo(task?.due, now);
    if (info.dayDiff !== null && info.dayDiff >= 0 && info.dayDiff <= 6) {
      counts.week += 1;
    }
    if (info.bucket === "none") {
      counts.ideas += 1;
    }
    if (extractMealDescriptionParts(task?.description).links.length > 0) {
      counts.recipes += 1;
    }
  }
  return counts;
}

function sortMealsWithinDay(entries) {
  return [...entries].sort((a, b) => {
    if (a.info.hasTime && b.info.hasTime) {
      const timeDiff = a.info.dateObj.getTime() - b.info.dateObj.getTime();
      if (timeDiff !== 0) {
        return timeDiff;
      }
    } else if (a.info.hasTime !== b.info.hasTime) {
      return a.info.hasTime ? -1 : 1;
    }
    if (a.order !== b.order) {
      return a.order - b.order;
    }
    return a.title.localeCompare(b.title, "de");
  });
}

export function groupEssensplanTasks(tasks, now = new Date()) {
  const overdue = [];
  const daysMap = new Map();
  const ideas = [];

  for (const task of tasks || []) {
    const info = getTaskDueInfo(task?.due, now);
    const entry = {
      task,
      info,
      order: task?.order ?? task?.child_order ?? 0,
      title: String(task?.content || "").toLowerCase(),
    };

    if (info.bucket === "none") {
      ideas.push(entry);
    } else if (info.dayDiff < 0) {
      overdue.push(entry);
    } else {
      const dateKey = toLocalDateInputValue(info.dateObj);
      if (!daysMap.has(dateKey)) {
        daysMap.set(dateKey, {
          dateKey,
          dayDiff: info.dayDiff,
          dateObj: info.dateObj,
          entries: [],
        });
      }
      daysMap.get(dateKey).entries.push(entry);
    }
  }

  const groups = [];

  if (overdue.length > 0) {
    overdue.sort((a, b) => {
      if (a.info.dayDiff !== b.info.dayDiff) {
        return a.info.dayDiff - b.info.dayDiff;
      }
      return a.title.localeCompare(b.title, "de");
    });
    groups.push({
      id: "overdue",
      label: "Vergangen",
      tone: "danger",
      tasks: overdue.map((e) => e.task),
    });
  }

  const sortedDays = [...daysMap.values()].sort((a, b) => a.dayDiff - b.dayDiff);
  for (const dayGroup of sortedDays) {
    const dayMonth = dayGroup.dateObj.toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
    });
    const longWeekday = dayGroup.dateObj.toLocaleDateString("de-DE", {
      weekday: "long",
    });
    const label =
      dayGroup.dayDiff === 0
        ? `Heute · ${longWeekday}, ${dayMonth}`
        : dayGroup.dayDiff === 1
          ? `Morgen · ${longWeekday}, ${dayMonth}`
          : `${longWeekday}, ${dayMonth}`;

    groups.push({
      id: `day-${dayGroup.dateKey}`,
      label,
      tone: dayGroup.dayDiff === 0 ? "success" : "brand",
      tasks: sortMealsWithinDay(dayGroup.entries).map((e) => e.task),
    });
  }

  if (ideas.length > 0) {
    ideas.sort((a, b) => {
      if (a.order !== b.order) {
        return a.order - b.order;
      }
      return a.title.localeCompare(b.title, "de");
    });
    groups.push({
      id: "ideas",
      label: "💡 Ideen & Ungeplant",
      tone: "muted",
      tasks: ideas.map((e) => e.task),
    });
  }

  return groups;
}

export function buildMealTaskPayload({
  content,
  description = "",
  date = "",
  time = "",
  dueChanged = false,
  isCreate = false,
} = {}) {
  const payload = {
    content: String(content || "").trim(),
    description: String(description ?? ""),
  };

  const cleanDate = String(date || "").trim();
  if (isCreate) {
    payload.priority = 1;
    if (cleanDate) {
      Object.assign(
        payload,
        buildShoppingDueUpdatePayload({ date: cleanDate, time, recurrence: "none" })
      );
    }
  } else if (dueChanged) {
    Object.assign(
      payload,
      buildShoppingDueUpdatePayload({ date: cleanDate, time, recurrence: "none" })
    );
  }

  return payload;
}

const PRICE_LEADING_MULTIPLIER_RE = /^(\d+)\s*[xX×]\s+/;
const PRICE_LEADING_UNIT_QTY_RE =
  /^(\d+)\s*(?:mal|st\.?|stück|stk\.?|pkg\.?|packung(?:en)?|pck\.?|becher|glas|gläser|dose(?:n)?|flasche(?:n)?|netz(?:e)?|bund|kasten|kästen|tafel(?:n)?|tüte(?:n)?|rolle(?:n)?|kugel(?:n)?|scheibe(?:n)?|knolle(?:n)?|kopf|köpfe|stange(?:n)?)\b/i;
const PRICE_BARE_LEADING_QTY_RE = /^(\d+)\s+(?!(?:kg|g|mg|l|ml|cl|dl)\b|\d|%)/i;
const PRICE_TRAILING_MULTIPLIER_RE = /\s+\(?(\d+)\s*[xX×]\)?$/;

export function parseItemQuantity(text) {
  const cleaned = stripEmojis(text).trim();
  if (!cleaned) {
    return 1;
  }

  let match = PRICE_LEADING_MULTIPLIER_RE.exec(cleaned);
  if (match) {
    return Math.max(Number.parseInt(match[1], 10), 1);
  }

  match = PRICE_LEADING_UNIT_QTY_RE.exec(cleaned);
  if (match) {
    return Math.max(Number.parseInt(match[1], 10), 1);
  }

  match = PRICE_BARE_LEADING_QTY_RE.exec(cleaned);
  if (match) {
    const count = Number.parseInt(match[1], 10);
    if (count >= 1 && count <= 99) {
      return count;
    }
  }

  match = PRICE_TRAILING_MULTIPLIER_RE.exec(cleaned);
  if (match) {
    const count = Number.parseInt(match[1], 10);
    if (count >= 1 && count <= 99) {
      return count;
    }
  }

  return 1;
}

export function normalizePriceKey(name) {
  const cleaned = stripEmojis(name)
    .trim()
    .replace(PRICE_TRAILING_MULTIPLIER_RE, "")
    .trim();
  return normalizeItemName(cleaned);
}

export function parseEuroInput(text) {
  const raw = String(text ?? "")
    .trim()
    .replace(/€/g, "")
    .replace(/eur/gi, "")
    .replace(/\s+/g, "");
  if (!raw) {
    return null;
  }
  const normalized = raw.includes(",")
    ? raw.replace(/\./g, "").replace(",", ".")
    : raw;
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const value = Number.parseFloat(normalized);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

export function formatEuro(amount) {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  return `${safe.toFixed(2).replace(".", ",")} €`;
}

export function normalizeCustomPrices(rawPrices) {
  const result = {};
  if (!rawPrices || typeof rawPrices !== "object" || Array.isArray(rawPrices)) {
    return result;
  }
  for (const [rawKey, rawValue] of Object.entries(rawPrices)) {
    const key = normalizePriceKey(rawKey);
    const num =
      typeof rawValue === "string" ? parseEuroInput(rawValue) : Number(rawValue);
    if (key && Number.isFinite(num) && num > 0) {
      result[key] = Math.round(num * 100) / 100;
    }
  }
  return result;
}

function matchCustomPrice(normalized, rawLower, customPrices) {
  if (!customPrices || typeof customPrices !== "object") {
    return null;
  }
  const cleanedMap = new Map();
  for (const [key, value] of Object.entries(customPrices)) {
    const cleanKey = normalizePriceKey(key);
    const num = Number(value);
    if (cleanKey && Number.isFinite(num) && num > 0) {
      cleanedMap.set(cleanKey, Math.round(num * 100) / 100);
    }
  }

  for (const candidate of [normalized, rawLower]) {
    if (cleanedMap.has(candidate)) {
      return cleanedMap.get(candidate);
    }
  }

  const keysByLength = [...cleanedMap.keys()].sort((a, b) => b.length - a.length);
  for (const key of keysByLength) {
    if (key.length >= 3 && normalized.includes(key)) {
      return cleanedMap.get(key);
    }
  }
  return null;
}

function roundMoney(amount) {
  return Math.round(Number(amount) * 100) / 100;
}

export function estimateItemPrice(name, rawCatalog, customPrices = null) {
  const catalog = ensurePrepared(rawCatalog);
  const rawNoEmoji = stripEmojis(name).trim();
  if (!rawNoEmoji) {
    return null;
  }

  const quantity = parseItemQuantity(name);
  const rawWithoutTrailing = rawNoEmoji
    .replace(PRICE_TRAILING_MULTIPLIER_RE, "")
    .trim();
  const rawLower = rawWithoutTrailing.toLowerCase();
  const lookupNorm = normalizePriceKey(name);

  const customMatch = matchCustomPrice(lookupNorm, rawLower, customPrices);
  if (customMatch !== null) {
    return {
      unitPrice: customMatch,
      quantity,
      totalPrice: roundMoney(customMatch * quantity),
      label: "Eigener Preis",
      source: "custom",
    };
  }

  for (const candidate of [lookupNorm, rawLower]) {
    for (const rule of catalog._compiledPriceOverrides || []) {
      if (matchesRule(candidate, rule)) {
        const unit = roundMoney(rule.unitPrice);
        return {
          unitPrice: unit,
          quantity,
          totalPrice: roundMoney(unit * quantity),
          label: rule.label,
          source: "catalog",
        };
      }
    }
  }

  for (const candidate of [lookupNorm, rawLower]) {
    for (const rule of catalog._compiledProductPrices || []) {
      if (matchesRule(candidate, rule)) {
        const unit = roundMoney(rule.unitPrice);
        return {
          unitPrice: unit,
          quantity,
          totalPrice: roundMoney(unit * quantity),
          label: rule.label,
          source: "catalog",
        };
      }
    }
  }

  return null;
}

export function calculateShoppingTotal(tasks, rawCatalog, customPrices = null) {
  const catalog = ensurePrepared(rawCatalog);
  let total = 0;
  let pricedCount = 0;
  let unpricedCount = 0;
  let totalCount = 0;
  let totalUnits = 0;
  const byTaskId = {};

  for (const task of tasks || []) {
    const content = typeof task === "string" ? task : String(task?.content || "");
    const taskId = typeof task === "object" && task?.id !== undefined ? String(task.id) : "";
    totalCount += 1;
    const qty = parseItemQuantity(content);
    totalUnits += qty;
    const estimate = estimateItemPrice(content, catalog, customPrices);
    if (taskId) {
      byTaskId[taskId] = estimate;
    }
    if (estimate === null) {
      unpricedCount += 1;
    } else {
      pricedCount += 1;
      total += estimate.totalPrice;
    }
  }

  return {
    total: roundMoney(total),
    pricedCount,
    unpricedCount,
    totalCount,
    totalUnits,
    byTaskId,
  };
}
