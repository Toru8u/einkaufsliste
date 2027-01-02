import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CONFIG_END_MARKER,
  CONFIG_START_MARKER,
  buildHaushaltTaskPayload,
  buildMealTaskPayload,
  buildShoppingDueUpdatePayload,
  calculateShoppingTotal,
  computeQuickDateString,
  estimateItemPrice,
  extractDueEditorValues,
  extractMealDescriptionParts,
  filterEssensplanTasks,
  filterHaushaltTasks,
  findBestCandidateForRole,
  formatDueDateLabel,
  formatEuro,
  getEssensplanFilterCounts,
  getHaushaltFilterCounts,
  getPriorityMeta,
  getTaskDueInfo,
  getUpcomingDays,
  groupEssensplanTasks,
  groupHaushaltTasks,
  hasExplicitQuantity,
  mergeConfigIntoDescription,
  normalizeCompletedTasks,
  normalizeCustomPrices,
  normalizePriceKey,
  parseConfigFromDescription,
  parseEuroInput,
  parseItemQuantity,
  parseTextWithLinks,
  partitionTasksByParent,
  planShoppingAddAction,
  prepareCatalog,
  sanitizeSyncedConfig,
  sortCandidatesForRole,
  sortHaushaltTasks,
} from "../../web/logic.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = path.resolve(__dirname, "../../web/catalog.json");
const catalog = prepareCatalog(JSON.parse(fs.readFileSync(catalogPath, "utf8")));

describe("config sync description helpers", () => {
  it("preserves existing user warning text when adding and updating config", () => {
    const warning = "⚠️🚨 Nicht dauerhaft erledigen 🚨⚠️";
    const firstMerged = mergeConfigIntoDescription(warning, {
      v: 1,
      updatedAt: "2026-12-29T08:00:00.000Z",
      lists: { haushalt: "100", essensplan: "200" },
      autoSort: true,
    });

    assert.ok(firstMerged.startsWith(warning));
    assert.ok(firstMerged.includes(`\n\n---\n${CONFIG_START_MARKER}\n`));
    assert.ok(firstMerged.endsWith(CONFIG_END_MARKER));

    const parsedFirst = parseConfigFromDescription(firstMerged);
    assert.equal(parsedFirst.lists.haushalt, "100");
    assert.equal(parsedFirst.lists.essensplan, "200");
    assert.equal(parsedFirst.autoSort, true);

    const secondMerged = mergeConfigIntoDescription(firstMerged, {
      v: 1,
      updatedAt: "2026-12-29T09:00:00.000Z",
      lists: { haushalt: "101", essensplan: "202" },
      autoSort: false,
    });

    assert.ok(secondMerged.startsWith(warning));
    assert.equal(
      secondMerged.split(CONFIG_START_MARKER).length - 1,
      1,
      "Config block must appear exactly once after update"
    );
    const parsedSecond = parseConfigFromDescription(secondMerged);
    assert.equal(parsedSecond.lists.haushalt, "101");
    assert.equal(parsedSecond.lists.essensplan, "202");
    assert.equal(parsedSecond.autoSort, false);
  });

  it("writes a clean block without separator when description is empty", () => {
    const merged = mergeConfigIntoDescription("", { v: 1, lists: { haushalt: "42" } });
    assert.ok(merged.startsWith(CONFIG_START_MARKER));
    assert.ok(!merged.includes("---"));
    assert.deepEqual(parseConfigFromDescription(merged), {
      v: 1,
      lists: { haushalt: "42" },
    });
  });

  it("never serializes or parses sensitive token fields", () => {
    const merged = mergeConfigIntoDescription("Hinweis", {
      v: 1,
      token: "secret-1",
      apiToken: "secret-2",
      api_token: "secret-3",
      lists: { haushalt: "10", essensplan: "20" },
    });

    assert.ok(!merged.includes("secret-1"));
    assert.ok(!merged.includes("secret-2"));
    assert.ok(!merged.includes("secret-3"));

    const rawWithToken = `${CONFIG_START_MARKER}\n{"v":1,"token":"leaked","lists":{"haushalt":"1"}}\n${CONFIG_END_MARKER}`;
    const parsed = parseConfigFromDescription(rawWithToken);
    assert.equal("token" in parsed, false);

    const sanitized = sanitizeSyncedConfig(
      { token: "leaked", apiToken: "leaked2", lists: { haushalt: "1" } },
      catalog
    );
    assert.equal("token" in sanitized, false);
    assert.equal("apiToken" in sanitized, false);
    assert.equal(sanitized.lists.haushalt, "1");
    assert.equal(sanitized.lists.essensplan, "");
  });

  it("returns null defensively on missing or malformed config blocks", () => {
    assert.equal(parseConfigFromDescription(""), null);
    assert.equal(parseConfigFromDescription("Nur Text"), null);
    assert.equal(
      parseConfigFromDescription(`${CONFIG_START_MARKER}\n{kaputt\n${CONFIG_END_MARKER}`),
      null
    );
    assert.equal(parseConfigFromDescription(`${CONFIG_START_MARKER}\n{"v":1}`), null);
  });
});

describe("candidate matching and sorting by role", () => {
  const candidates = [
    {
      taskId: "1",
      content: "Steuererklärung",
      projectId: "proj-haushalt",
      projectName: "Haushalt",
      subtaskCount: 5,
    },
    {
      taskId: "2",
      content: "🛍️ Einkaufen",
      projectId: "proj-haushalt",
      projectName: "Haushalt",
      subtaskCount: 2,
    },
    {
      taskId: "3",
      content: "🧼 Haushalt",
      projectId: "proj-other",
      projectName: "Sonstiges",
      subtaskCount: 1,
    },
    {
      taskId: "4",
      content: "🧼 Haushalt",
      projectId: "proj-haushalt",
      projectName: "Haushalt",
      subtaskCount: 2,
    },
    {
      taskId: "5",
      content: "👩‍🍳 Essensplan",
      projectId: "proj-haushalt",
      projectName: "Haushalt",
      subtaskCount: 3,
    },
  ];

  it("prefers keyword match in the preferred project", () => {
    const sorted = sortCandidatesForRole(candidates, "haushalt", "proj-haushalt");
    assert.equal(sorted[0].taskId, "4");
    assert.equal(sorted[1].taskId, "3");

    const bestShop = findBestCandidateForRole(candidates, "shopping");
    assert.equal(bestShop.taskId, "2");

    const bestMeal = findBestCandidateForRole(
      candidates,
      "essensplan",
      ["2", "4"],
      "proj-haushalt"
    );
    assert.equal(bestMeal.taskId, "5");
  });

  it("returns null when no candidate matches the role keywords", () => {
    const unrelated = [
      { taskId: "9", content: "Steuer", projectId: "p1", projectName: "Privat", subtaskCount: 0 },
      { taskId: "10", content: "Urlaub", projectId: "p1", projectName: "Privat", subtaskCount: 4 },
    ];
    assert.equal(findBestCandidateForRole(unrelated, "essensplan", [], "p1"), null);
    assert.equal(findBestCandidateForRole(unrelated, "haushalt", [], "p1"), null);
  });
});

describe("partitioning and completed tasks helpers", () => {
  it("partitions parent tasks and sorted subtasks by tab", () => {
    const allTasks = [
      { id: "p-shop", content: "Einkaufen", parent_id: null },
      { id: "p-haus", content: "Haushalt", parent_id: null },
      { id: "s2", content: "Brot", parent_id: "p-shop", child_order: 2 },
      { id: "s1", content: "Milch", parent_id: "p-shop", child_order: 1 },
      { id: "h1", content: "Müll rausbringen", parent_id: "p-haus", order: 1 },
    ];

    const { parents, tasksByTab } = partitionTasksByParent(allTasks, {
      shopping: "p-shop",
      haushalt: "p-haus",
      essensplan: "",
    });

    assert.equal(parents.shopping.id, "p-shop");
    assert.equal(parents.haushalt.id, "p-haus");
    assert.equal(parents.essensplan, null);
    assert.deepEqual(
      tasksByTab.shopping.map((t) => t.id),
      ["s1", "s2"]
    );
    assert.deepEqual(
      tasksByTab.haushalt.map((t) => t.id),
      ["h1"]
    );
    assert.deepEqual(tasksByTab.essensplan, []);
  });

  it("normalizes, deduplicates, filters, and sorts completed tasks descending", () => {
    const raw = [
      { id: "c1", parent_id: "p-shop", content: "Milch", completed_at: "2026-12-27T10:00:00Z" },
      { id: "c2", parent_id: "p-shop", content: "Pilze", completed_at: "2026-12-28T10:00:00Z" },
      { id: "c2", parent_id: "p-shop", content: "Pilze", completed_at: "2026-12-28T10:00:00Z" },
      { id: "p-shop", parent_id: "p-shop", content: "Self", completed_at: "2026-12-29T10:00:00Z" },
      { id: "other", parent_id: "p-other", content: "Fremd", completed_at: "2026-12-29T10:00:00Z" },
      { id: "no-date", parent_id: "p-shop", content: "Offen", completed_at: "" },
    ];

    const normalized = normalizeCompletedTasks(raw, "p-shop");
    assert.deepEqual(
      normalized.map((item) => item.id),
      ["c2", "c1"]
    );
  });
});

describe("smart reopen shopping add planner", () => {
  it("detects explicit quantities", () => {
    assert.equal(hasExplicitQuantity("4x Bio Olivenöl 🫒"), true);
    assert.equal(hasExplicitQuantity("500g Mehl"), true);
    assert.equal(hasExplicitQuantity("Bio Olivenöl 🫒"), false);
  });

  it("plans create when no completed match exists", () => {
    const action = planShoppingAddAction("Pilze", [], catalog);
    assert.equal(action.type, "create");
    assert.equal(action.content, "Pilze 🍄");
  });

  it("reopens exact completed match without unnecessary update", () => {
    const completed = [
      { id: "10", content: "Pilze 🍄", completed_at: "2026-12-28T12:00:00Z" },
    ];
    const action = planShoppingAddAction("Pilze", completed, catalog);
    assert.equal(action.type, "reopen");
    assert.equal(action.task.id, "10");
    assert.equal(action.updatedContent, null);
  });

  it("reopens and updates content when previous completed item had a quantity", () => {
    const completed = [
      { id: "20", content: "4x Bio Olivenöl 🫒", completed_at: "2026-12-28T12:00:00Z" },
    ];
    const action = planShoppingAddAction("Bio Olivenöl", completed, catalog);
    assert.equal(action.type, "reopen");
    assert.equal(action.task.id, "20");
    assert.equal(action.updatedContent, "Bio Olivenöl 🫒");
  });
});

describe("due date formatting and shopping due payloads", () => {
  it("shows next concrete date and time for recurring shopping task instead of due.string", () => {
    const now = new Date(2026, 11, 28, 9, 0, 0); // Mon 28.12.2026
    const due = {
      string: "jeden Tag um 7",
      date: "2026-12-30T07:00:00",
      is_recurring: true,
    };

    const label = formatDueDateLabel(due, { now, longWeekday: true });
    assert.equal(label, "Mittwoch, 30.12. um 07:00 🔁");
    assert.ok(!label.includes("jeden Tag"));
  });

  it("formats Heute, Morgen, Gestern, and date-only strings without UTC shift", () => {
    const now = new Date(2026, 11, 29, 9, 0, 0); // Tue 29.12.2026
    assert.equal(
      formatDueDateLabel({ date: "2026-12-29T07:00:00", is_recurring: true }, { now }),
      "Heute um 07:00 🔁"
    );
    assert.equal(
      formatDueDateLabel({ date: "2026-12-30T07:00:00", is_recurring: true }, { now }),
      "Morgen um 07:00 🔁"
    );
    assert.equal(
      formatDueDateLabel({ date: "2026-12-28", is_recurring: false }, { now }),
      "Gestern"
    );
    assert.equal(
      formatDueDateLabel({ date: "2027-01-05", is_recurring: false }, { now, longWeekday: true }),
      "Dienstag, 05.01."
    );
  });

  it("extracts editor values and builds update payloads cleanly", () => {
    const extracted = extractDueEditorValues({
      string: "jeden Tag um 7",
      date: "2026-12-30T07:00:00",
      is_recurring: true,
    });
    assert.deepEqual(extracted, {
      date: "2026-12-30",
      time: "07:00",
      recurrence: "daily",
    });

    assert.deepEqual(buildShoppingDueUpdatePayload({ date: "" }), {
      due_string: "no date",
    });
    assert.deepEqual(
      buildShoppingDueUpdatePayload({ date: "2026-12-30", time: "", recurrence: "none" }),
      { due_date: "2026-12-30" }
    );
    assert.deepEqual(
      buildShoppingDueUpdatePayload({ date: "2026-12-30", time: "07:00", recurrence: "daily" }),
      { due_string: "every day starting 2026-12-30 at 07:00", due_lang: "en" }
    );
    assert.deepEqual(
      buildShoppingDueUpdatePayload({ date: "2027-01-02", time: "", recurrence: "weekly" }),
      { due_string: "every week starting 2027-01-02", due_lang: "en" }
    );

    const timedPayload = buildShoppingDueUpdatePayload({
      date: "2026-12-30",
      time: "07:30",
      recurrence: "none",
    });
    assert.ok(typeof timedPayload.due_datetime === "string");
    const parsedTimed = new Date(timedPayload.due_datetime);
    assert.equal(parsedTimed.getFullYear(), 2026);
    assert.equal(parsedTimed.getMonth(), 11);
    assert.equal(parsedTimed.getDate(), 30);
    assert.equal(parsedTimed.getHours(), 7);
    assert.equal(parsedTimed.getMinutes(), 30);
  });
});

describe("PWA cache-busting consistency", () => {
  it("uses ?v=<build_number> consistently in index.html, app.js, and sw.js", () => {
    const versionTag = `?v=${catalog.build_number}`;
    const indexHtml = fs.readFileSync(path.resolve(__dirname, "../../web/index.html"), "utf8");
    const appJs = fs.readFileSync(path.resolve(__dirname, "../../web/app.js"), "utf8");
    const swJs = fs.readFileSync(path.resolve(__dirname, "../../web/sw.js"), "utf8");

    assert.ok(indexHtml.includes(`./styles.css${versionTag}`));
    assert.ok(indexHtml.includes(`./app.js${versionTag}`));
    assert.ok(appJs.includes(`./logic.js${versionTag}`));
    assert.ok(appJs.includes(`./todoist-api.js${versionTag}`));
    assert.ok(appJs.includes(`./catalog.json${versionTag}`));
    assert.ok(swJs.includes(`./styles.css${versionTag}`));
    assert.ok(swJs.includes(`./logic.js${versionTag}`));
    assert.ok(swJs.includes(`./todoist-api.js${versionTag}`));
    assert.ok(swJs.includes(`./app.js${versionTag}`));
    assert.ok(swJs.includes(`./catalog.json${versionTag}`));
  });
});

describe("haushalt priority, sorting, filtering, and grouping", () => {
  it("maps inverted Todoist API priority values to P1-P4", () => {
    assert.equal(getPriorityMeta(4).shortLabel, "P1");
    assert.equal(getPriorityMeta(3).shortLabel, "P2");
    assert.equal(getPriorityMeta(2).shortLabel, "P3");
    assert.equal(getPriorityMeta(1).shortLabel, "P4");
    assert.equal(getPriorityMeta(undefined).shortLabel, "P4");
    assert.equal(getPriorityMeta(99).apiValue, 1);
  });

  it("computes local quick date strings accurately", () => {
    const now = new Date(2026, 11, 29, 10, 0, 0); // Tue 29.12.2026
    assert.equal(computeQuickDateString("today", now), "2026-12-29");
    assert.equal(computeQuickDateString("tomorrow", now), "2026-12-30");
    assert.equal(computeQuickDateString("dayAfter", now), "2026-12-31");
    assert.equal(computeQuickDateString("saturday", now), "2027-01-02");
    assert.equal(computeQuickDateString("monday", now), "2027-01-04");
  });

  it("classifies overdue (including past time today), today, upcoming, and no-date", () => {
    const now = new Date(2026, 11, 29, 10, 0, 0); // Tue 29.12.2026 10:00
    assert.equal(getTaskDueInfo(null, now).bucket, "none");
    assert.equal(getTaskDueInfo({ date: "2026-12-28" }, now).isOverdue, true);
    assert.equal(getTaskDueInfo({ date: "2026-12-29T08:00:00" }, now).isOverdue, true);
    assert.equal(getTaskDueInfo({ date: "2026-12-29T08:00:00" }, now).isToday, true);
    assert.equal(getTaskDueInfo({ date: "2026-12-29T18:00:00" }, now).bucket, "today");
    assert.equal(getTaskDueInfo({ date: "2026-12-29" }, now).bucket, "today");
    assert.equal(getTaskDueInfo({ date: "2026-12-30T08:00:00" }, now).bucket, "upcoming");
  });

  it("filters, counts, sorts, and groups haushalt tasks properly", () => {
    const now = new Date(2026, 11, 29, 10, 0, 0);
    const tasks = [
      { id: "n2", content: "Keller aufräumen", priority: 1, due: null },
      { id: "n1", content: "Steuer abgeben", priority: 4, due: null },
      { id: "u1", content: "Teppich Wertstoffhof", priority: 2, due: { date: "2026-12-30T08:00:00" } },
      { id: "t2", content: "Blumen gießen", priority: 1, due: { date: "2026-12-29" } },
      { id: "t1", content: "Türe Tiefgarage", priority: 3, due: { date: "2026-12-29" } },
      { id: "o1", content: "Rechnung zahlen", priority: 4, due: { date: "2026-12-28" } },
    ];

    assert.deepEqual(getHaushaltFilterCounts(tasks, now), {
      all: 6,
      overdue: 1,
      today: 2,
      important: 3,
      noDate: 2,
    });

    assert.deepEqual(
      filterHaushaltTasks(tasks, "overdue", now).map((t) => t.id),
      ["o1"]
    );
    assert.deepEqual(
      filterHaushaltTasks(tasks, "important", now).map((t) => t.id),
      ["n1", "t1", "o1"]
    );
    assert.deepEqual(
      sortHaushaltTasks(tasks, now).map((t) => t.id),
      ["o1", "t1", "t2", "u1", "n1", "n2"]
    );

    const groups = groupHaushaltTasks(tasks, now);
    assert.deepEqual(
      groups.map((g) => g.id),
      ["overdue", "today", "upcoming", "none"]
    );
    assert.deepEqual(
      groups[1].tasks.map((t) => t.id),
      ["t1", "t2"]
    );
  });
});

describe("description link parsing and haushalt payloads", () => {
  it("parses markdown links and raw URLs safely while rejecting unsafe schemes", () => {
    const tokens = parseTextWithLinks(
      "Siehe [Bosch Rezept](https://www.bosch-home.com/rezept) oder https://example.com/a."
    );
    assert.deepEqual(tokens, [
      { type: "text", value: "Siehe " },
      { type: "link", label: "Bosch Rezept", href: "https://www.bosch-home.com/rezept" },
      { type: "text", value: " oder " },
      { type: "link", label: "https://example.com/a", href: "https://example.com/a" },
      { type: "text", value: "." },
    ]);

    const unsafe = parseTextWithLinks("[Klick](javascript:alert(1))");
    assert.ok(unsafe.every((t) => t.type === "text"));
  });

  it("omits due fields on edit when dueChanged is false to preserve custom recurrences", () => {
    assert.deepEqual(
      buildHaushaltTaskPayload({
        content: "Müll rausbringen",
        description: "Gelbe Tonne",
        priority: 3,
        date: "2026-12-30",
        time: "07:00",
        recurrence: "weekly",
        dueChanged: false,
        isCreate: false,
      }),
      {
        content: "Müll rausbringen",
        description: "Gelbe Tonne",
        priority: 3,
      }
    );

    assert.deepEqual(
      buildHaushaltTaskPayload({
        content: "Müll rausbringen",
        description: "",
        priority: 4,
        date: "2026-12-30",
        time: "",
        recurrence: "none",
        dueChanged: true,
        isCreate: false,
      }),
      {
        content: "Müll rausbringen",
        description: "",
        priority: 4,
        due_date: "2026-12-30",
      }
    );

    assert.deepEqual(
      buildHaushaltTaskPayload({
        content: "Neu ohne Datum",
        priority: 1,
        date: "",
        isCreate: true,
      }),
      {
        content: "Neu ohne Datum",
        description: "",
        priority: 1,
      }
    );
  });
});

describe("essensplan description links, upcoming days, grouping, filtering, and payloads", () => {
  it("extracts bare recipe URLs and markdown links without duplicating link lines", () => {
    const bareUrl = extractMealDescriptionParts(
      "https://www.bosch-home.com/de/rezepte/pizza"
    );
    assert.equal(bareUrl.textWithoutBareLinks, "");
    assert.deepEqual(bareUrl.links, [
      {
        label: "Rezept (bosch-home.com)",
        href: "https://www.bosch-home.com/de/rezepte/pizza",
        shortHost: "bosch-home.com",
      },
    ]);

    const raclette = extractMealDescriptionParts("🥩 600g 🐔 🐮 🐷\nKäse & Kartoffeln");
    assert.deepEqual(raclette.links, []);
    assert.equal(raclette.textWithoutBareLinks, "🥩 600g 🐔 🐮 🐷\nKäse & Kartoffeln");

    const mixed = extractMealDescriptionParts(
      "Zutaten: Vollkornmehl\n\n[Cookit Pizza](https://www.bosch-home.com/pizza)\n\nExtra Basilikum"
    );
    assert.equal(mixed.textWithoutBareLinks, "Zutaten: Vollkornmehl\n\nExtra Basilikum");
    assert.deepEqual(mixed.links, [
      {
        label: "Cookit Pizza",
        href: "https://www.bosch-home.com/pizza",
        shortHost: "bosch-home.com",
      },
    ]);
  });

  it("generates 7 consecutive upcoming day descriptors", () => {
    const now = new Date(2026, 11, 29, 10, 0, 0); // Tue 29.12.2026
    const days = getUpcomingDays(7, now);
    assert.equal(days.length, 7);
    assert.equal(days[0].date, "2026-12-29");
    assert.equal(days[0].chipLabel, "Heute");
    assert.equal(days[1].date, "2026-12-30");
    assert.equal(days[1].chipLabel, "Morgen");
    assert.equal(days[2].date, "2026-12-31");
    assert.ok(days[2].chipLabel.includes("31.12."));
    assert.equal(days[6].date, "2027-01-04");
  });

  it("groups, filters, and counts essensplan meals accurately", () => {
    const now = new Date(2026, 11, 29, 10, 0, 0);
    const meals = [
      { id: "idea1", content: "Birchermüsli", description: "Bircher Müsli mit Birne", due: null },
      { id: "old1", content: "Suppe", description: "", due: { date: "2026-12-28" } },
      {
        id: "today1",
        content: "🍕 Pizza mit Vollkornmehl",
        description: "https://www.bosch-home.com/pizza",
        due: { date: "2026-12-29" },
      },
      {
        id: "thu1",
        content: "🎆 Raclette",
        description: "🥩 600g 🐔 🐮 🐷",
        due: { date: "2026-12-31" },
      },
      {
        id: "later1",
        content: "Lasagne",
        description: "[Rezept](https://example.com/lasagne)",
        due: { date: "2027-01-10" },
      },
    ];

    assert.deepEqual(getEssensplanFilterCounts(meals, now), {
      all: 5,
      week: 2,
      ideas: 1,
      recipes: 2,
    });

    assert.deepEqual(
      filterEssensplanTasks(meals, "week", now).map((t) => t.id),
      ["today1", "thu1"]
    );
    assert.deepEqual(
      filterEssensplanTasks(meals, "ideas", now).map((t) => t.id),
      ["idea1"]
    );
    assert.deepEqual(
      filterEssensplanTasks(meals, "recipes", now).map((t) => t.id),
      ["today1", "later1"]
    );

    const groups = groupEssensplanTasks(meals, now);
    assert.deepEqual(
      groups.map((g) => g.id),
      ["overdue", "day-2026-12-29", "day-2026-12-31", "day-2027-01-10", "ideas"]
    );
    assert.equal(groups[0].label, "Vergangen");
    assert.ok(groups[1].label.startsWith("Heute · "));
    assert.equal(groups[4].label, "💡 Ideen & Ungeplant");
  });

  it("builds meal payloads cleanly for create and edit", () => {
    assert.deepEqual(
      buildMealTaskPayload({
        content: "Pasta",
        description: "Mit Pesto",
        date: "",
        isCreate: true,
      }),
      {
        content: "Pasta",
        description: "Mit Pesto",
        priority: 1,
      }
    );

    assert.deepEqual(
      buildMealTaskPayload({
        content: "Pasta",
        description: "Mit Pesto",
        date: "2026-12-31",
        dueChanged: false,
        isCreate: false,
      }),
      {
        content: "Pasta",
        description: "Mit Pesto",
      }
    );

    assert.deepEqual(
      buildMealTaskPayload({
        content: "Pasta",
        description: "Mit Pesto",
        date: "2026-12-31",
        dueChanged: true,
        isCreate: false,
      }),
      {
        content: "Pasta",
        description: "Mit Pesto",
        due_date: "2026-12-31",
      }
    );
  });
});

describe("shopping price estimation and quantities", () => {
  it("parses item quantities identically to Python", () => {
    const cases = [
      ["Milch", 1],
      ["2x Milch 🥛", 2],
      ["3x Vollkornbrot", 3],
      ["4x Laugenbrezel 🥨", 4],
      ["3× Apfel", 3],
      ["4 mal Joghurt", 4],
      ["3 Stück Gurke", 3],
      ["2 Becher Quark", 2],
      ["4 Dosen Kidneybohnen", 4],
      ["3 Brezeln", 3],
      ["4 Gurken", 4],
      ["2x 500g Quark", 2],
      ["500g Quark", 1],
      ["1,5 kg Kartoffeln", 1],
      ["5,0 Original Pils", 1],
      ["🥚 3x Eier", 3],
      ["Milch 2x 🥛", 2],
      ["Milch (3x)", 3],
    ];
    for (const [raw, expected] of cases) {
      assert.equal(parseItemQuantity(raw), expected, `Failed for ${raw}`);
    }
    assert.equal(normalizePriceKey("3x Milch 🥛"), "milch");
    assert.equal(normalizePriceKey("Milch 2x 🥛"), "milch");
  });

  it("parses and formats Euro amounts cleanly", () => {
    assert.equal(parseEuroInput("1,35"), 1.35);
    assert.equal(parseEuroInput("1.35"), 1.35);
    assert.equal(parseEuroInput("1,35 €"), 1.35);
    assert.equal(parseEuroInput("2"), 2);
    assert.equal(parseEuroInput("0"), null);
    assert.equal(parseEuroInput("-1,50"), null);
    assert.equal(parseEuroInput(""), null);
    assert.equal(parseEuroInput("abc"), null);
    assert.equal(formatEuro(1.35), "1,35 €");
    assert.equal(formatEuro(12), "12,00 €");
  });

  it("normalizes custom prices and preserves them in synced config", () => {
    const cleaned = normalizeCustomPrices({
      "2x Milch 🥛": "1,19",
      Zahnpasta: 2.5,
      invalid: -3,
      empty: "",
    });
    assert.deepEqual(cleaned, { milch: 1.19, zahnpasta: 2.5 });

    const synced = sanitizeSyncedConfig(
      {
        v: 1,
        lists: { haushalt: "1" },
        showPrices: true,
        customPrices: { "3x Butter": "1,29", bad: 0 },
      },
      catalog
    );
    assert.equal(synced.showPrices, true);
    assert.deepEqual(synced.customPrices, { butter: 1.29 });

    const syncedOff = sanitizeSyncedConfig(
      {
        v: 1,
        showPrices: false,
      },
      catalog
    );
    assert.equal(syncedOff.showPrices, false);

    const legacySynced = sanitizeSyncedConfig({ v: 1 }, catalog);
    assert.equal(legacySynced.showPrices, false);
    assert.deepEqual(legacySynced.customPrices, {});
  });

  it("estimates catalog and custom prices with override precedence and calculates totals", () => {
    const passierte = estimateItemPrice("2x Passierte Tomaten", catalog);
    assert.equal(passierte.unitPrice, 0.65);
    assert.equal(passierte.quantity, 2);
    assert.equal(passierte.totalPrice, 1.3);

    assert.equal(estimateItemPrice("Kokosmilch", catalog).unitPrice, 1.55);
    assert.equal(estimateItemPrice("Milch", catalog).unitPrice, 1.35);
    assert.equal(estimateItemPrice("Zahnpasta", catalog), null);

    const summary = calculateShoppingTotal(
      [
        { id: "1", content: "2x Milch 🥛" },
        { id: "2", content: "4x Laugenbrezel" },
        { id: "3", content: "Zahnpasta" },
        { id: "4", content: "3x Gurke" },
      ],
      catalog
    );
    assert.equal(summary.total, 8.13);
    assert.equal(summary.pricedCount, 3);
    assert.equal(summary.unpricedCount, 1);
    assert.equal(summary.totalCount, 4);
    assert.equal(summary.totalUnits, 10);
    assert.equal(summary.byTaskId["1"].totalPrice, 2.7);
    assert.equal(summary.byTaskId["3"], null);

    const withCustom = calculateShoppingTotal(
      [
        { id: "1", content: "2x Milch 🥛" },
        { id: "3", content: "3x Zahnpasta" },
      ],
      catalog,
      { milch: 1.19, zahnpasta: 2.5 }
    );
    assert.equal(withCustom.total, 9.88);
    assert.equal(withCustom.unpricedCount, 0);
    assert.equal(withCustom.byTaskId["1"].source, "custom");
  });
});
