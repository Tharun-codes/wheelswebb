let user = JSON.parse(localStorage.getItem("user") || "null");

const tierNames = ["Tier 1", "Tier 2", "Tier 3", "Tier 4", "Stopped Models"];
let banks = [];
let selectedBank = null;
let selectedTier = tierNames[0];
let tierEntries = [];
let tierEntriesBankId = null;
let variantsRequestId = 0;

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
        <span class="tier-multi-label">MODEL *</span>
        <div class="tier-multi-select" id="tierModelMulti">
          <input class="tier-multi-search" type="search" placeholder="Search models..." aria-label="Search models">
          <div class="tier-multi-actions">
            <button type="button" data-multi-action="select-visible">Select visible</button>
            <button type="button" data-multi-action="clear">Clear</button>
          </div>
          <div class="tier-multi-options" role="group" aria-label="Models"></div>
          <div class="tier-multi-selected" aria-live="polite"></div>
        </div>
        <select id="tierModel" multiple disabled hidden></select>
      </div>
      <select id="tierVariant" multiple disabled hidden></select>
      <div class="tier-status" id="tierFormStatus" role="status" aria-live="polite">
        Choose a year, month, make, and model. Available variants are included automatically.
      </div>
      <div class="tier-form-actions">
        <button type="button" class="action-btn" id="cancelTierButton">Cancel</button>
        <button type="submit" class="btn-primary" id="saveTierButton" disabled>Save Tier</button>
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
  const modelControl = document.getElementById("tierModelMulti");
  modelControl.addEventListener("input", filterMultiOptions);
  modelControl.addEventListener("change", handleMultiSelectChange);
  modelControl.addEventListener("click", handleMultiSelectClick);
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
  resetVariants();
  document.getElementById("tierFormStatus").textContent = "";
}

function resetVariants() {
  variantsRequestId += 1;
  resetSelect("tierVariant", "Select model first");
  const saveButton = document.getElementById("saveTierButton");
  if (saveButton) saveButton.disabled = true;
}

function resetSelect(id, placeholder) {
  const select = document.getElementById(id);
  select.innerHTML = select.multiple ? "" : `<option value="">${placeholder}</option>`;
  select.disabled = true;
  if (select.multiple) updateMultiSelect(id);
}

function setSelectOptions(id, placeholder, options, getLabel = option => option) {
  const select = document.getElementById(id);
  select.innerHTML = select.multiple
    ? options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(getLabel(option))}</option>`).join("")
    : `<option value="">${placeholder}</option>` +
      options.map(option => `<option value="${escapeHtml(option)}">${escapeHtml(option)}</option>`).join("");
  select.disabled = select.multiple ? !options.length : false;
  if (select.multiple) updateMultiSelect(id);
}

function updateMultiSelect(id) {
  const control = document.getElementById(`${id}Multi`);
  const select = document.getElementById(id);
  if (!control || !select) return;

  const options = Array.from(select.options);
  const optionList = control.querySelector(".tier-multi-options");
  optionList.innerHTML = options.length
    ? options.map(option => `
      <label class="tier-multi-option">
        <input type="checkbox" value="${escapeHtml(option.value)}" ${option.selected ? "checked" : ""} ${select.disabled ? "disabled" : ""}>
        <span>${escapeHtml(option.textContent)}</span>
      </label>
    `).join("")
    : `<div class="tier-multi-empty">${select.disabled ? "Choose a make or model first." : "No options available."}</div>`;

  const selected = options.filter(option => option.selected);
  control.querySelector(".tier-multi-selected").innerHTML = selected.length
    ? `<div class="tier-multi-count">${selected.length} selected</div><div class="tier-multi-chips">${selected.map(option => `
      <span class="tier-multi-chip">
        ${escapeHtml(option.textContent)}
        <button type="button" data-remove-value="${escapeHtml(option.value)}" aria-label="Remove ${escapeHtml(option.textContent)}">&times;</button>
      </span>
    `).join("")}</div>`
    : `<div class="tier-multi-count">No selections</div>`;

  control.querySelectorAll(".tier-multi-actions button").forEach(button => {
    button.disabled = select.disabled || !options.length;
  });
  filterMultiOptions({ currentTarget: control });
}

function filterMultiOptions(event) {
  const control = event.currentTarget;
  const search = control.querySelector(".tier-multi-search").value.trim().toLowerCase();
  control.querySelectorAll(".tier-multi-option").forEach(option => {
    option.hidden = !option.textContent.toLowerCase().includes(search);
  });
}

function handleMultiSelectChange(event) {
  if (event.target.type !== "checkbox") return;
  const control = event.currentTarget;
  const select = document.getElementById(control.id.replace("Multi", ""));
  const option = Array.from(select.options).find(item => item.value === event.target.value);
  if (!option) return;
  option.selected = event.target.checked;
  updateMultiSelect(select.id);
  if (select.id === "tierModel") loadVariants();
}

function handleMultiSelectClick(event) {
  const control = event.currentTarget;
  const select = document.getElementById(control.id.replace("Multi", ""));
  const removeButton = event.target.closest("[data-remove-value]");
  if (removeButton) {
    const option = Array.from(select.options).find(item => item.value === removeButton.dataset.removeValue);
    if (option) option.selected = false;
    updateMultiSelect(select.id);
    if (select.id === "tierModel") loadVariants();
    return;
  }

  const actionButton = event.target.closest("[data-multi-action]");
  if (!actionButton || actionButton.disabled) return;
  if (actionButton.dataset.multiAction === "clear") {
    Array.from(select.options).forEach(option => { option.selected = false; });
  } else {
    control.querySelectorAll(".tier-multi-option:not([hidden]) input[type=checkbox]").forEach(checkbox => {
      const option = Array.from(select.options).find(item => item.value === checkbox.value);
      if (option) option.selected = true;
    });
  }
  updateMultiSelect(select.id);
  if (select.id === "tierModel") loadVariants();
}

async function loadMakes() {
  const year = document.getElementById("tierYear").value;
  const month = document.getElementById("tierMonth").value;
  const status = document.getElementById("tierFormStatus");
  resetSelect("tierMake", "Select year and month first");
  resetSelect("tierModel", "Select make first");
  resetVariants();
  if (!year || !month) {
    status.textContent = "Select a manufacturing year and month to load makes.";
    return;
  }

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
  const status = document.getElementById("tierFormStatus");
  resetSelect("tierModel", "Select make first");
  resetVariants();
  if (!year || !month || !make) {
    status.textContent = "Select a make to load available models.";
    return;
  }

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
      ? "Select one or more models. Their available variants will be added automatically."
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
  const models = Array.from(document.getElementById("tierModel").selectedOptions)
    .map(option => option.value);
  const requestId = ++variantsRequestId;
  resetSelect("tierVariant", "Select model first");
  const saveButton = document.getElementById("saveTierButton");
  const status = document.getElementById("tierFormStatus");
  if (!year || !month || !make || !models.length) {
    saveButton.disabled = true;
    status.textContent = "Select one or more models to load their variants.";
    return;
  }

  status.textContent = `Loading variants for ${models.length} selected model${models.length === 1 ? "" : "s"}...`;
  saveButton.disabled = true;
  try {
    const responses = await Promise.all(models.map(model =>
      fetchJson(`/api/ibb/variants?year=${year}&month=${month}&make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}`)
        .then(data => ({ model, variants: data.variants || [] }))
    ));
    if (requestId !== variantsRequestId) return;
    const availableVariants = [];
    responses.forEach(({ model, variants }) => {
      variants.forEach(variant => {
        const alreadyAssigned = tierEntries.some(entry =>
          entry.make.toLowerCase() === make.toLowerCase() &&
          entry.model.toLowerCase() === model.toLowerCase() &&
          entry.variant.toLowerCase() === variant.toLowerCase()
        );
        if (!alreadyAssigned) {
          availableVariants.push(JSON.stringify([model, variant]));
        }
      });
    });

    setSelectOptions("tierVariant", "", availableVariants, value => {
      const [model, variant] = JSON.parse(value);
      return models.length === 1 ? variant : `${model} - ${variant}`;
    });
    Array.from(document.getElementById("tierVariant").options)
      .forEach(option => { option.selected = true; });
    status.textContent = availableVariants.length
      ? `${availableVariants.length} variant${availableVariants.length === 1 ? "" : "s"} ready to add to ${selectedTier}.`
      : "These variants are already assigned or unavailable.";
    saveButton.disabled = !availableVariants.length;
  } catch (error) {
    if (requestId !== variantsRequestId) return;
    status.textContent = `Unable to load variants: ${error.message}`;
    saveButton.disabled = true;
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
      <div class="tier-bulk">
        <label>
          <span>LTV (%)</span>
          <input type="number" id="tierBulkLtv" min="0" max="100" step="0.01" placeholder="0-100">
        </label>
        <label>
          <span>Tenure</span>
          <input type="number" id="tierBulkTenure" min="1" step="1" placeholder="Enter tenure">
        </label>
        <button type="button" class="btn-primary" id="applyTierValues">Apply to all</button>
      </div>
      <div class="tier-table-wrap">
        <table class="tier-table">
          <thead><tr><th>MFG YEAR</th><th>MFG MONTH</th><th>MAKE</th><th>MODEL</th><th>VARIANT</th><th>LTV (%)</th><th>TENURE</th><th>Action</th></tr></thead>
          <tbody>
            ${filtered.map(entry => `
              <tr>
                <td>${escapeHtml(entry.mfg_year)}</td>
                <td>${escapeHtml(String(entry.mfg_month).padStart(2, "0"))}</td>
                <td>${escapeHtml(entry.make)}</td>
                <td>${escapeHtml(entry.model)}</td>
                <td>${escapeHtml(entry.variant)}</td>
                <td><input class="tier-value-input" type="number" min="0" max="100" step="0.01" placeholder="0-100" aria-label="LTV percentage for ${escapeHtml(entry.make)} ${escapeHtml(entry.model)} ${escapeHtml(entry.variant)}" data-ltv value="${escapeHtml(entry.ltv_amount ?? "")}"></td>
                <td><input class="tier-value-input" type="number" min="1" step="1" aria-label="Tenure for ${escapeHtml(entry.make)} ${escapeHtml(entry.model)} ${escapeHtml(entry.variant)}" data-tenure value="${escapeHtml(entry.tenure ?? "")}"></td>
                <td class="tier-row-actions">
                  <button type="button" class="action-btn tier-save-values" data-entry-id="${entry.id}">Save</button>
                  <button type="button" class="tier-remove" data-entry-id="${entry.id}">Remove</button>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll(".tier-remove").forEach(button => {
      button.addEventListener("click", () => removeTier(button.dataset.entryId));
    });
    container.querySelectorAll(".tier-save-values").forEach(button => {
      button.addEventListener("click", () => saveTierValues(button));
    });
    document.getElementById("applyTierValues").addEventListener("click", applyTierValues);
  } catch (error) {
    console.error("Failed to load tier entries:", error);
    container.innerHTML = `<div class="tier-error">Failed to load saved vehicles. ${escapeHtml(error.message)}</div>`;
  }
}

function readTierValueInputs(ltvInput, tenureInput) {
  const ltv = ltvInput.value.trim() === "" ? null : Number(ltvInput.value);
  const tenure = tenureInput.value.trim() === "" ? null : Number(tenureInput.value);
  if (ltv !== null && (!Number.isFinite(ltv) || ltv < 0 || ltv > 100)) {
    throw new Error("LTV must be between 0 and 100%.");
  }
  if (tenure !== null && (!Number.isInteger(tenure) || tenure <= 0)) {
    throw new Error("Tenure must be a positive whole number.");
  }
  return { ltv, tenure };
}

async function saveTierValues(button) {
  const row = button.closest("tr");
  const ltvInput = row.querySelector("[data-ltv]");
  const tenureInput = row.querySelector("[data-tenure]");
  button.disabled = true;
  try {
    const values = readTierValueInputs(ltvInput, tenureInput);
    await fetchJson(`/api/tiers/${button.dataset.entryId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bankId: selectedBank.id, ...values })
    });
    showToast("Vehicle LTV and tenure saved.");
    await loadTierEntries();
  } catch (error) {
    console.error("Failed to save tier vehicle values:", error);
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

async function applyTierValues() {
  const ltvInput = document.getElementById("tierBulkLtv");
  const tenureInput = document.getElementById("tierBulkTenure");
  const button = document.getElementById("applyTierValues");
  if (!ltvInput.value.trim() && !tenureInput.value.trim()) {
    showToast("Enter an LTV percentage or tenure to apply.");
    return;
  }

  button.disabled = true;
  try {
    const values = readTierValueInputs(ltvInput, tenureInput);
    const updates = {};
    if (ltvInput.value.trim()) updates.ltv = values.ltv;
    if (tenureInput.value.trim()) updates.tenure = values.tenure;
    const result = await fetchJson("/api/tiers", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bankId: selectedBank.id,
        tierName: selectedTier,
        ...updates
      })
    });
    showToast(`Applied values to ${result.updated} vehicle${result.updated === 1 ? "" : "s"}.`);
    await loadTierEntries();
  } catch (error) {
    console.error("Failed to apply values to tier vehicles:", error);
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

async function saveTier(event) {
  event.preventDefault();
  const form = document.getElementById("tierForm");
  if (!form.reportValidity()) return;

  const modelSelect = document.getElementById("tierModel");
  const variantSelect = document.getElementById("tierVariant");
  const selectedModels = Array.from(modelSelect.selectedOptions).map(option => option.value);
  const selectedVariants = Array.from(variantSelect.selectedOptions).map(option => {
    try {
      return JSON.parse(option.value);
    } catch {
      return null;
    }
  }).filter(Boolean);

  if (!selectedModels.length || !selectedVariants.length) {
    document.getElementById("tierFormStatus").textContent =
      "Select a model and wait for its variants to load.";
    return;
  }

  const button = document.getElementById("saveTierButton");
  const status = document.getElementById("tierFormStatus");
  let saved = false;
  button.disabled = true;
  button.textContent = "Saving...";
  button.setAttribute("aria-busy", "true");
  status.textContent = `Saving ${selectedVariants.length} variant${selectedVariants.length === 1 ? "" : "s"} to ${selectedTier}...`;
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
        vehicles: selectedVariants.map(([model, variant]) => ({ model, variant }))
      })
    });
    saved = true;
    showToast(`${selectedVariants.length} vehicle${selectedVariants.length === 1 ? "" : "s"} saved to ` + selectedTier);
    closeTierForm();
    await loadTierEntries();
  } catch (error) {
    console.error("Failed to save tier vehicle:", error);
    status.textContent = error.message;
  } finally {
    button.textContent = "Save Tier";
    button.removeAttribute("aria-busy");
    button.disabled = saved || form.hidden;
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
(async () => {
  const verifiedUser = window.authReady ? await window.authReady : user;
  if (!verifiedUser || verifiedUser.role !== "admin") return;
  user = verifiedUser;
  loadBanks();
})();
