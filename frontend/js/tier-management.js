const user = JSON.parse(localStorage.getItem("user") || "null");

if (!user || user.role !== "admin") {
  alert("Admin access only");
  window.location.href = "/dashboard.html";
}

const tierNames = ["Tier 1", "Tier 2", "Tier 3", "Tier 4", "Stopped Models"];
let banks = [];
let selectedBank = null;
let selectedTier = tierNames[0];
let tierEntries = [];
let tierEntriesBankId = null;

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, timeout = 3500) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), timeout);
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      "x-admin-id": user.id
    }
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }
  return data;
}

async function loadBanks() {
  const list = document.getElementById("tierBankList");
  try {
    banks = await fetchJson("/api/banks");
    renderBankList();
  } catch (error) {
    console.error("Failed to load banks:", error);
    list.innerHTML = `<li class="tier-error">Failed to load banks. ${escapeHtml(error.message)}</li>`;
  }
}

function renderBankList() {
  const list = document.getElementById("tierBankList");
  const term = document.getElementById("tierBankSearch").value.trim().toLowerCase();
  const filtered = banks.filter(bank => bank.bank_name.toLowerCase().includes(term));

  if (!filtered.length) {
    list.innerHTML = `<li class="tier-empty">No banks found</li>`;
    return;
  }

  list.innerHTML = filtered.map(bank => `
    <li class="tier-bank-item ${selectedBank?.id === bank.id ? "active" : ""}" data-bank-id="${bank.id}">
      <span>🏦</span><span>${escapeHtml(bank.bank_name)}</span>
    </li>
  `).join("");

  list.querySelectorAll(".tier-bank-item").forEach(item => {
    item.addEventListener("click", () => {
      selectedBank = banks.find(bank => bank.id === Number(item.dataset.bankId));
      selectedTier = tierNames[0];
      tierEntries = [];
      tierEntriesBankId = null;
      renderBankList();
      renderTierPanel();
    });
  });
}

function renderTierPanel() {
  const panel = document.getElementById("tierRight");
  panel.innerHTML = `
    <div class="tier-header">
      <h2>${escapeHtml(selectedBank.bank_name)}</h2>
      <span class="status-pill status-active">Bank vehicle tiers</span>
    </div>
    <div class="tier-tabs" role="tablist" aria-label="Vehicle tiers">
      ${tierNames.map((name, index) => `
        <button type="button" class="tier-tab ${selectedTier === name ? "active" : ""}"
          role="tab" aria-selected="${selectedTier === name}" data-tier="${escapeHtml(name)}">
          ${index === 4 ? "Stopped Models" : escapeHtml(name)}
        </button>
      `).join("")}
    </div>
    <div class="tier-content-header">
      <div>
        <h3>${escapeHtml(selectedTier)}</h3>
        <p class="admin-subtitle">Vehicles assigned to this bank tier</p>
      </div>
      <button type="button" class="btn-primary" id="addTierButton">+ Add Tier</button>
    </div>
    <form class="tier-form" id="tierForm" hidden>
      <div class="tier-field">
        <label for="tierYear">MFG YEAR *</label>
        <select id="tierYear" required>
          <option value="">Select year</option>
          ${Array.from({ length: 21 }, (_, index) => 2010 + index)
            .map(year => `<option value="${year}">${year}</option>`).join("")}
        </select>
      </div>
      <div class="tier-field">
        <label for="tierMonth">MFG MONTH *</label>
        <select id="tierMonth" required>
          <option value="">Select month</option>
          ${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
            .map((month, index) => `<option value="${index + 1}">${String(index + 1).padStart(2, "0")} - ${month}</option>`).join("")}
        </select>
      </div>
      <div class="tier-field">
        <label for="tierMake">MAKE *</label>
        <select id="tierMake" required disabled><option value="">Select year and month first</option></select>
      </div>
      <div class="tier-field">
        <label for="tierModel">MODEL *</label>
        <select id="tierModel" required disabled><option value="">Select make first</option></select>
      </div>
      <div class="tier-field">
        <label for="tierVariant">VARIANT *</label>
        <select id="tierVariant" required disabled><option value="">Select model first</option></select>
      </div>
      <div class="tier-status" id="tierFormStatus" aria-live="polite"></div>
      <div class="tier-form-actions">
        <button type="button" class="action-btn" id="cancelTierButton">Cancel</button>
        <button type="submit" class="btn-primary" id="saveTierButton">Save Tier</button>
      </div>
    </form>
    <div id="tierEntries"><div class="tier-empty">Loading vehicles...</div></div>
  `;

  panel.querySelectorAll(".tier-tab").forEach(button => {
    button.addEventListener("click", () => {
      selectedTier = button.dataset.tier;
      renderTierPanel();
    });
  });
  document.getElementById("addTierButton").addEventListener("click", openTierForm);
  document.getElementById("cancelTierButton").addEventListener("click", closeTierForm);
  document.getElementById("tierYear").addEventListener("change", loadMakes);
  document.getElementById("tierMonth").addEventListener("change", loadMakes);
  document.getElementById("tierMake").addEventListener("change", loadModels);
  document.getElementById("tierModel").addEventListener("change", loadVariants);
  document.getElementById("tierForm").addEventListener("submit", saveTier);
  loadTierEntries();
}

function openTierForm() {
  if (!selectedBank || tierEntriesBankId !== selectedBank.id) {
    showToast("Please wait for this bank's saved vehicles to load.");
    return;
  }
  const form = document.getElementById("tierForm");
  form.hidden = false;
  document.getElementById("tierYear").focus();
}

function closeTierForm() {
  document.getElementById("tierForm").reset();
  document.getElementById("tierForm").hidden = true;
  resetSelect("tierMake", "Select year and month first");
  resetSelect("tierModel", "Select make first");
  resetSelect("tierVariant", "Select model first");
  document.getElementById("tierFormStatus").textContent = "";
}

function resetSelect(id, placeholder) {
  const select = document.getElementById(id);
  select.innerHTML = `<option value="">${placeholder}</option>`;
  select.disabled = true;
}

function setSelectOptions(id, placeholder, options) {
  const select = document.getElementById(id);
  select.innerHTML = `<option value="">${placeholder}</option>` +
    options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join("");
  select.disabled = false;
}

async function loadMakes() {
  const year = document.getElementById("tierYear").value;
  const month = document.getElementById("tierMonth").value;
  resetSelect("tierMake", "Select year and month first");
  resetSelect("tierModel", "Select make first");
  resetSelect("tierVariant", "Select model first");
  if (!year || !month) return;

  const status = document.getElementById("tierFormStatus");
  status.textContent = "Loading makes...";
  try {
    const data = await fetchJson(`/api/ibb/makes?year=${year}&month=${month}`);
    setSelectOptions("tierMake", data.makes.length ? "Select make" : "No makes available", data.makes);
    status.textContent = data.makes.length ? "" : "No makes found for this year and month.";
  } catch (error) {
    status.textContent = `Unable to load makes: ${error.message}`;
  }
}

async function loadModels() {
  const year = document.getElementById("tierYear").value;
  const month = document.getElementById("tierMonth").value;
  const make = document.getElementById("tierMake").value;
  resetSelect("tierModel", "Select make first");
  resetSelect("tierVariant", "Select model first");
  if (!year || !month || !make) return;

  const status = document.getElementById("tierFormStatus");
  status.textContent = "Loading models...";
  try {
    const data = await fetchJson(`/api/ibb/models?year=${year}&month=${month}&make=${encodeURIComponent(make)}`);
    const assignedToOtherTier = tierEntries
      .filter(entry => entry.make.toLowerCase() === make.toLowerCase() &&
        entry.tier_name !== selectedTier)
      .map(entry => entry.model.toLowerCase());
    const availableModels = data.models.filter(model =>
      !assignedToOtherTier.includes(model.toLowerCase())
    );
    setSelectOptions("tierModel", availableModels.length ? "Select model" : "No models available", availableModels);
    status.textContent = availableModels.length
      ? ""
      : data.models.length
        ? "These models are already assigned to another tier."
        : "No models found for this make.";
  } catch (error) {
    status.textContent = `Unable to load models: ${error.message}`;
  }
}

async function loadVariants() {
  const year = document.getElementById("tierYear").value;
  const month = document.getElementById("tierMonth").value;
  const make = document.getElementById("tierMake").value;
  const model = document.getElementById("tierModel").value;
  resetSelect("tierVariant", "Select model first");
  if (!year || !month || !make || !model) return;

  const status = document.getElementById("tierFormStatus");
  status.textContent = "Loading variants...";
  try {
    const data = await fetchJson(`/api/ibb/variants?year=${year}&month=${month}&make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}`);
    const assignedVariants = tierEntries
      .filter(entry => entry.make.toLowerCase() === make.toLowerCase() &&
        entry.model.toLowerCase() === model.toLowerCase())
      .map(entry => entry.variant.toLowerCase());
    const availableVariants = data.variants.filter(variant =>
      !assignedVariants.includes(variant.toLowerCase())
    );
    setSelectOptions("tierVariant", availableVariants.length ? "Select variant" : "No variants available", availableVariants);
    status.textContent = availableVariants.length
      ? ""
      : data.variants.length
        ? "These variants are already assigned to a tier."
        : "No variants found for this model.";
  } catch (error) {
    status.textContent = `Unable to load variants: ${error.message}`;
  }
}

async function loadTierEntries() {
  const container = document.getElementById("tierEntries");
  try {
    const bankId = selectedBank.id;
    const entries = await fetchJson(`/api/tiers?bankId=${bankId}`);
    if (selectedBank?.id !== bankId) return;
    tierEntries = entries;
    tierEntriesBankId = bankId;
    const filtered = tierEntries.filter(entry => entry.tier_name === selectedTier);
    if (!filtered.length) {
      container.innerHTML = `<div class="tier-empty">No vehicles saved in ${escapeHtml(selectedTier)} yet.</div>`;
      return;
    }

    container.innerHTML = `
      <div class="tier-table-wrap">
        <table class="tier-table">
          <thead><tr><th>MFG YEAR</th><th>MFG MONTH</th><th>MAKE</th><th>MODEL</th><th>VARIANT</th><th>Action</th></tr></thead>
          <tbody>
            ${filtered.map(entry => `
              <tr>
                <td>${escapeHtml(entry.mfg_year)}</td>
                <td>${escapeHtml(String(entry.mfg_month).padStart(2, "0"))}</td>
                <td>${escapeHtml(entry.make)}</td>
                <td>${escapeHtml(entry.model)}</td>
                <td>${escapeHtml(entry.variant)}</td>
                <td><button type="button" class="tier-remove" data-entry-id="${entry.id}">Remove</button></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll(".tier-remove").forEach(button => {
      button.addEventListener("click", () => removeTier(button.dataset.entryId));
    });
  } catch (error) {
    console.error("Failed to load tier entries:", error);
    container.innerHTML = `<div class="tier-error">Failed to load saved vehicles. ${escapeHtml(error.message)}</div>`;
  }
}

async function saveTier(event) {
  event.preventDefault();
  const form = document.getElementById("tierForm");
  if (!form.reportValidity()) return;

  const button = document.getElementById("saveTierButton");
  button.disabled = true;
  try {
    await fetchJson("/api/tiers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bankId: selectedBank.id,
        tierName: selectedTier,
        mfgYear: Number(document.getElementById("tierYear").value),
        mfgMonth: Number(document.getElementById("tierMonth").value),
        make: document.getElementById("tierMake").value,
        model: document.getElementById("tierModel").value,
        variant: document.getElementById("tierVariant").value
      })
    });
    showToast("Vehicle saved to " + selectedTier);
    closeTierForm();
    await loadTierEntries();
  } catch (error) {
    console.error("Failed to save tier vehicle:", error);
    document.getElementById("tierFormStatus").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function removeTier(id) {
  if (!window.confirm("Remove this vehicle from the selected tier?")) return;
  try {
    await fetchJson(`/api/tiers/${id}?bankId=${selectedBank.id}`, { method: "DELETE" });
    showToast("Vehicle removed from " + selectedTier);
    await loadTierEntries();
  } catch (error) {
    console.error("Failed to remove tier vehicle:", error);
    showToast(error.message);
  }
}

document.getElementById("tierBankSearch").addEventListener("input", renderBankList);
loadBanks();
