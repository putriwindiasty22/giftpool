import { getStore } from "@netlify/blobs";

const STORE_NAME = "giftpool";
const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function sanitize(value) {
  if (typeof value !== "string") return value;
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function errorResponse(status, message) {
  return jsonResponse({ error: message }, status);
}

function makePoolId() {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  let id = "";
  for (const b of bytes) {
    id += ID_ALPHABET[b % ID_ALPHABET.length];
  }
  return id;
}

function withComputed(pool) {
  const total = pool.pledges.reduce((sum, p) => sum + p.amount, 0);
  const remaining = Math.max(0, pool.goal - total);
  return { ...pool, total, remaining, funded: total >= pool.goal };
}

function validateText(value, field, min, max) {
  if (typeof value !== "string") return `${field} must be a string`;
  const cleaned = sanitize(value);
  if (cleaned.length < min || cleaned.length > max) {
    return `${field} must be between ${min} and ${max} characters`;
  }
  return null;
}

export function createHandler(injectedStore) {
  let store = injectedStore || null;

  function getActiveStore() {
    if (!store) {
      store = getStore({ name: STORE_NAME, consistency: "strong" });
    }
    return store;
  }

  async function readJsonBody(req) {
    try {
      const body = await req.json();
      return { ok: true, body };
    } catch {
      return { ok: false, body: null };
    }
  }

  async function loadPool(id) {
    const active = getActiveStore();
    const pool = await active.get("pool:" + id, { type: "json" });
    return pool || null;
  }

  async function savePool(pool) {
    const active = getActiveStore();
    await active.setJSON("pool:" + pool.id, pool);
  }

  async function handleCreatePool(req) {
    const { ok, body } = await readJsonBody(req);
    if (!ok || !isPlainObject(body)) {
      return errorResponse(400, "Request body must be valid JSON");
    }
    const recipient = typeof body.recipient === "string" ? sanitize(body.recipient) : body.recipient;
    const gift = typeof body.gift === "string" ? sanitize(body.gift) : body.gift;
    const organizer = typeof body.organizer === "string" ? sanitize(body.organizer) : body.organizer;
    const goal = body.goal;

    let err = validateText(recipient, "recipient", 1, 60);
    if (err) return errorResponse(400, err);
    err = validateText(gift, "gift", 1, 60);
    if (err) return errorResponse(400, err);
    err = validateText(organizer, "organizer", 1, 40);
    if (err) return errorResponse(400, err);
    if (typeof goal !== "number" || !Number.isInteger(goal) || goal < 1 || goal > 10000) {
      return errorResponse(400, "goal must be an integer number of dollars between 1 and 10000");
    }

    const pool = {
      id: makePoolId(),
      recipient,
      gift,
      organizer,
      goal,
      pledges: [],
      createdAt: new Date().toISOString(),
    };
    await savePool(pool);
    return jsonResponse(withComputed(pool), 201);
  }

  async function handleGetPool(id) {
    const pool = await loadPool(id);
    if (!pool) return errorResponse(404, "Pool not found");
    return jsonResponse(withComputed(pool), 200);
  }

  async function handleCreatePledge(req, id) {
    const pool = await loadPool(id);
    if (!pool) return errorResponse(404, "Pool not found");

    const current = withComputed(pool);
    if (current.funded) {
      return errorResponse(409, "This pool is already fully funded");
    }

    const { ok, body } = await readJsonBody(req);
    if (!ok || !isPlainObject(body)) {
      return errorResponse(400, "Request body must be valid JSON");
    }

    const name = typeof body.name === "string" ? sanitize(body.name) : body.name;
    const amount = body.amount;
    let note = "";
    if (body.note !== undefined && body.note !== null) {
      if (typeof body.note !== "string") {
        return errorResponse(400, "note must be a string");
      }
      note = sanitize(body.note);
      if (note.length > 120) {
        return errorResponse(400, "note must be at most 120 characters");
      }
    }

    const err = validateText(name, "name", 1, 40);
    if (err) return errorResponse(400, err);
    if (typeof amount !== "number" || !Number.isInteger(amount) || amount < 1 || amount > 100000) {
      return errorResponse(400, "amount must be an integer number of dollars between 1 and 100000");
    }
    if (amount > current.remaining) {
      return errorResponse(
        400,
        `Amount exceeds the remaining goal: only $${current.remaining} is still needed`
      );
    }

    pool.pledges.push({ name, amount, note, at: new Date().toISOString() });
    await savePool(pool);
    return jsonResponse(withComputed(pool), 201);
  }

  return async function handler(req, context) {
    let url;
    try {
      url = new URL(req.url);
    } catch {
      return errorResponse(400, "Invalid request URL");
    }
    const path = url.pathname;
    const method = req.method.toUpperCase();

    try {
      if (method === "POST" && path === "/api/pools") {
        return await handleCreatePool(req);
      }
      const poolMatch = path.match(/^\/api\/pools\/([^/]+)$/);
      if (method === "GET" && poolMatch) {
        return await handleGetPool(decodeURIComponent(poolMatch[1]));
      }
      const pledgeMatch = path.match(/^\/api\/pools\/([^/]+)\/pledges$/);
      if (method === "POST" && pledgeMatch) {
        return await handleCreatePledge(req, decodeURIComponent(pledgeMatch[1]));
      }
      return errorResponse(404, "Not found");
    } catch (err) {
      return errorResponse(500, "Internal server error");
    }
  };
}

export default createHandler(null);

export const config = { path: "/api/*" };
