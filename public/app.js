"use strict";

const landingView = document.getElementById("landingView");
const poolView = document.getElementById("poolView");
const statusView = document.getElementById("statusView");
const statusText = document.getElementById("statusText");
const statusBack = document.getElementById("statusBack");

const createForm = document.getElementById("createForm");
const createError = document.getElementById("createError");
const createBtn = document.getElementById("createBtn");

const pledgeForm = document.getElementById("pledgeForm");
const pledgeError = document.getElementById("pledgeError");
const pledgeBtn = document.getElementById("pledgeBtn");

let currentPool = null;
let pollTimer = null;

function money(n) {
  return "$" + Number(n).toLocaleString("en-US");
}

function showOnly(view) {
  landingView.hidden = view !== landingView;
  poolView.hidden = view !== poolView;
  statusView.hidden = view !== statusView;
}

function showStatus(message, withBack) {
  statusText.textContent = message;
  statusBack.hidden = !withBack;
  showOnly(statusView);
}

function showError(el, message) {
  el.textContent = message;
  el.hidden = !message;
}

async function api(path, options) {
  const res = await fetch(path, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = data && data.error ? data.error : "Something went wrong. Please try again.";
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }
  return data;
}

function renderPool(pool) {
  currentPool = pool;
  document.getElementById("organizerName").textContent = pool.organizer;
  document.getElementById("recipientName").textContent = pool.recipient;
  document.getElementById("giftName").textContent = pool.gift;

  const total = pool.total || 0;
  const remaining = pool.remaining != null ? pool.remaining : Math.max(0, pool.goal - total);
  const funded = !!pool.funded || total >= pool.goal;
  const pct = pool.goal > 0 ? Math.min(100, Math.round((total / pool.goal) * 100)) : 0;

  const fill = document.getElementById("progressFill");
  fill.style.width = pct + "%";
  fill.classList.toggle("funded", funded);
  const bar = document.getElementById("progressBar");
  bar.setAttribute("aria-valuenow", String(pct));
  bar.setAttribute("aria-valuemax", String(pool.goal));
  bar.setAttribute("aria-valuetext", money(total) + " of " + money(pool.goal));

  document.getElementById("totalText").textContent = money(total);
  document.getElementById("percentText").textContent = pct + "%";
  document.getElementById("remainingText").textContent = money(remaining);
  document.getElementById("goalText").textContent = money(pool.goal);

  document.getElementById("fundedBanner").hidden = !funded;
  pledgeForm.hidden = funded;

  const shareUrl = new URL(window.location.href);
  shareUrl.search = "?p=" + pool.id;
  document.getElementById("shareLink").value = shareUrl.toString();

  const list = document.getElementById("pledgeList");
  list.innerHTML = "";
  const pledges = Array.isArray(pool.pledges) ? pool.pledges : [];
  document.getElementById("noPledges").hidden = pledges.length > 0;
  for (const pledge of pledges) {
    const li = document.createElement("li");
    const left = document.createElement("span");
    const who = document.createElement("span");
    who.className = "pledge-who";
    who.textContent = pledge.name;
    left.appendChild(who);
    if (pledge.note) {
      const note = document.createElement("span");
      note.className = "pledge-note";
      note.textContent = pledge.note;
      left.appendChild(note);
    }
    const amount = document.createElement("span");
    amount.className = "pledge-amount";
    amount.textContent = money(pledge.amount);
    li.appendChild(left);
    li.appendChild(amount);
    list.appendChild(li);
  }

  showOnly(poolView);
}

async function loadPool(id, silent) {
  try {
    const pool = await api("/api/pools/" + encodeURIComponent(id));
    renderPool(pool);
    return pool;
  } catch (err) {
    if (err.status === 404) {
      stopPolling();
      showStatus("Sorry, we could not find that gift pool. It may have been removed, or the link might be incomplete.", true);
    } else if (!silent) {
      showStatus("We had trouble loading this pool. Please check your connection and refresh the page.", true);
    }
    return null;
  }
}

function startPolling(id) {
  stopPolling();
  pollTimer = window.setInterval(() => {
    if (!poolView.hidden) loadPool(id, true);
  }, 15000);
}

function stopPolling() {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError(createError, "");
  const payload = {
    recipient: document.getElementById("recipientInput").value,
    gift: document.getElementById("giftInput").value,
    goal: Number(document.getElementById("goalInput").value),
    organizer: document.getElementById("organizerInput").value,
  };
  createBtn.disabled = true;
  createBtn.textContent = "Creating...";
  try {
    const pool = await api("/api/pools", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const url = new URL(window.location.href);
    url.search = "?p=" + pool.id;
    window.history.replaceState({}, "", url.toString());
    renderPool(pool);
    startPolling(pool.id);
  } catch (err) {
    showError(createError, err.message);
  } finally {
    createBtn.disabled = false;
    createBtn.textContent = "Create the pool";
  }
});

pledgeForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentPool) return;
  showError(pledgeError, "");
  const payload = {
    name: document.getElementById("pledgeName").value,
    amount: Number(document.getElementById("pledgeAmount").value),
    note: document.getElementById("pledgeNote").value,
  };
  pledgeBtn.disabled = true;
  pledgeBtn.textContent = "Pledging...";
  try {
    const pool = await api("/api/pools/" + encodeURIComponent(currentPool.id) + "/pledges", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    pledgeForm.reset();
    renderPool(pool);
  } catch (err) {
    showError(pledgeError, err.message);
  } finally {
    pledgeBtn.disabled = false;
    pledgeBtn.textContent = "Pledge";
  }
});

document.getElementById("copyBtn").addEventListener("click", async () => {
  const input = document.getElementById("shareLink");
  const note = document.getElementById("copiedNote");
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand("copy");
  }
  note.hidden = false;
  window.setTimeout(() => { note.hidden = true; }, 2500);
});

function resetToLanding(event) {
  if (event) event.preventDefault();
  stopPolling();
  currentPool = null;
  const url = new URL(window.location.href);
  url.search = "";
  window.history.replaceState({}, "", url.toString());
  showOnly(landingView);
}
document.getElementById("newPoolLink").addEventListener("click", resetToLanding);
document.getElementById("brandLink").addEventListener("click", resetToLanding);

(function init() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("p");
  if (id) {
    showStatus("Loading your gift pool...", false);
    loadPool(id, false).then((pool) => {
      if (pool) startPolling(id);
    });
  } else {
    showOnly(landingView);
  }
})();
