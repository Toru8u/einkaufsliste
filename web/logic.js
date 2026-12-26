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
