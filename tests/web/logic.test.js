import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CONFIG_END_MARKER,
  CONFIG_START_MARKER,
  findBestCandidateForRole,
  hasExplicitQuantity,
  mergeConfigIntoDescription,
  normalizeCompletedTasks,
  parseConfigFromDescription,
  partitionTasksByParent,
  planShoppingAddAction,
  prepareCatalog,
  sanitizeSyncedConfig,
  sortCandidatesForRole,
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
