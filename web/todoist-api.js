export const TODOIST_API_BASE_URL = "https://api.todoist.com/api/v1";
const TODOIST_SYNC_URL = `${TODOIST_API_BASE_URL}/sync`;
const TODOIST_COMPLETED_URL = `${TODOIST_API_BASE_URL}/tasks/completed/by_completion_date`;

const MAX_SYNC_COMMANDS = 100;
const MAX_WINDOW_DAYS = 89;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function randomUuid() {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export async function todoistRequest(
  pathOrUrl,
  { method = "GET", token = "", params = null, body = null, maxRetries = 3 } = {}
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
      throw new Error(
        `Todoist HTTP ${response.status}${detail ? `: ${detail.slice(0, 120)}` : ""}`
      );
    }
    if (response.status === 204) {
      return null;
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }
  throw new Error("Maximale Anzahl an Todoist-Wiederholungen überschritten.");
}

export async function fetchPaginated(path, token, extraParams = null) {
  const items = [];
  let cursor = null;
  while (true) {
    const data = await todoistRequest(path, {
      token,
      params: { ...(extraParams || {}), limit: 200, cursor },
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

export async function syncCommands(commands, token) {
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
      if (
        cmd.type === "item_delete" &&
        typeof status === "object" &&
        status?.http_code === 404
      ) {
        continue;
      }
      throw new Error(`Todoist ${cmd.type} fehlgeschlagen: ${JSON.stringify(status)}`);
    }
  }
}

export function fetchAllTasks(token) {
  return fetchPaginated("/tasks", token);
}

export function fetchProjects(token) {
  return fetchPaginated("/projects", token);
}

export function fetchTask(taskId, token) {
  return todoistRequest(`/tasks/${encodeURIComponent(taskId)}`, { token });
}

export function createTask(
  {
    content,
    parentId,
    projectId,
    description,
    priority,
    dueString,
    dueLang,
    dueDate,
    dueDatetime,
  },
  token
) {
  const body = { content };
  if (parentId) {
    body.parent_id = String(parentId);
  }
  if (projectId) {
    body.project_id = String(projectId);
  }
  if (description !== undefined && description !== null && description !== "") {
    body.description = String(description);
  }
  if (priority !== undefined && priority !== null) {
    body.priority = priority;
  }
  if (dueString) {
    body.due_string = dueString;
  }
  if (dueLang) {
    body.due_lang = dueLang;
  }
  if (dueDate) {
    body.due_date = dueDate;
  }
  if (dueDatetime) {
    body.due_datetime = dueDatetime;
  }
  return todoistRequest("/tasks", {
    method: "POST",
    token,
    body,
  });
}

export function updateTask(taskId, body, token) {
  return todoistRequest(`/tasks/${encodeURIComponent(taskId)}`, {
    method: "POST",
    token,
    body,
  });
}

export function closeTask(taskId, token) {
  return todoistRequest(`/tasks/${encodeURIComponent(taskId)}/close`, {
    method: "POST",
    token,
  });
}

export function reopenTask(taskId, token) {
  return todoistRequest(`/tasks/${encodeURIComponent(taskId)}/reopen`, {
    method: "POST",
    token,
  });
}

export function deleteTask(taskId, token) {
  return todoistRequest(`/tasks/${encodeURIComponent(taskId)}`, {
    method: "DELETE",
    token,
  });
}

export async function fetchRecentCompletedByParents(parentIds, token, { days = 89 } = {}) {
  const grouped = new Map();
  const targetIds = new Set(
    (parentIds || []).map((id) => String(id || "").trim()).filter(Boolean)
  );
  for (const id of targetIds) {
    grouped.set(id, []);
  }
  if (!targetIds.size) {
    return grouped;
  }

  const now = new Date();
  const clampedDays = Math.min(Math.max(days, 1), MAX_WINDOW_DAYS);
  const since = new Date(now.getTime() - clampedDays * 24 * 60 * 60 * 1000);
  const until = new Date(now.getTime() + 5 * 60 * 1000);
  const sinceStr = since.toISOString().replace(/\.\d{3}Z$/, "Z");
  const untilStr = until.toISOString().replace(/\.\d{3}Z$/, "Z");

  let cursor = null;
  while (true) {
    const data = await todoistRequest(TODOIST_COMPLETED_URL, {
      token,
      params: {
        since: sinceStr,
        until: untilStr,
        limit: 200,
        cursor,
      },
    });
    for (const item of data?.items || []) {
      const pid = String(item?.parent_id || "");
      if (targetIds.has(pid) && String(item?.id || "") !== pid && item?.completed_at) {
        grouped.get(pid).push(item);
      }
    }
    cursor = data?.next_cursor || null;
    if (!cursor) {
      break;
    }
  }
  return grouped;
}

export async function fetchAllCompletedSubtaskIds(parentTaskId, token) {
  const parentData = await fetchTask(parentTaskId, token);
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
        token,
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
