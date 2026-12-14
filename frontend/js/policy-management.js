// ==================== Policy Management JS ====================
let user = JSON.parse(localStorage.getItem("user") || "null");

// ---- State ----
let allBanks = [];
let selectedBankId = null;
let selectedBankName = "";
let currentProductType = "";
let customFieldDefs = []; // field definitions for current bank+product
let loadedPolicies = [];
let policiesLoading = false;
let policyLoadError = false;
let editingPolicyId = null;

// ---- Toast ----
function showToast(msg, timeout = 3500) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), timeout);
}

// ---- Escape HTML ----
function esc(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ==================== Fetch Banks ====================
async function fetchBanks() {
  try {
    const res = await fetch("/api/banks", { headers: { "x-admin-id": user.id } });
    if (!res.ok) throw new Error("Failed to load banks");
    allBanks = await res.json();
    renderBankList();
  } catch (err) {
    document.getElementById("pmBankList").innerHTML =
      `<li style="color:var(--error);padding:16px;font-size:13px;">Failed to load banks</li>`;
  }
}

// ==================== Render Bank List ====================
function renderBankList(filter = "") {
  const list = document.getElementById("pmBankList");
  const term = filter.trim().toLowerCase();
  const filtered = allBanks.filter(b => b.bank_name.toLowerCase().includes(term));

  if (filtered.length === 0) {
    list.innerHTML = `<li style="color:var(--muted);padding:16px;font-size:13px;text-align:center;">No banks found</li>`;
    return;
  }

  list.innerHTML = filtered.map(b => `
    <li class="pm-bank-item ${selectedBankId === b.id ? 'active' : ''}" data-id="${b.id}" data-name="${esc(b.bank_name)}">
      <span class="bank-icon">🏦</span>
      <span>${esc(b.bank_name)}</span>
    </li>
  `).join("");

  list.querySelectorAll(".pm-bank-item").forEach(li => {
    li.addEventListener("click", () => {
      selectedBankId = parseInt(li.dataset.id);
      selectedBankName = li.dataset.name;
      currentProductType = "";
      loadedPolicies = [];
      customFieldDefs = [];
      renderBankList(document.getElementById("pmBankSearch").value);
      renderRightPanel();
    });
  });
}

// ==================== Render Right Panel ====================
function renderRightPanel() {
  const right = document.getElementById("pmRight");
  right.innerHTML = `
    <div class="pm-right-header">
      <h2>${esc(selectedBankName)}</h2>
      <span class="bank-badge">🏦 ${esc(selectedBankName)}</span>
    </div>

    <div class="pm-product-row">
      <label for="pmProductType">Product Type <span style="color:var(--error)">*</span></label>
      <select id="pmProductType">
        <option value="">-- Select Product Type --</option>
        <option value="Repurchase">Repurchase</option>
        <option value="Refinance">Refinance</option>
        <option value="BT Topup">BT Topup</option>
      </select>
    </div>

    <div id="pmFormArea"></div>
    <div id="pmSavedSection"></div>
  `;

  document.getElementById("pmProductType").addEventListener("change", onProductTypeChange);
  loadSavedPolicies();
}

// ==================== Product Type Change ====================
function onProductTypeChange(e) {
  const type = e.target.value;
  currentProductType = type;
  editingPolicyId = null;
  const formArea = document.getElementById("pmFormArea");
  renderSavedPolicies(loadedPolicies);
  if (!type) { formArea.innerHTML = ""; return; }
  renderPolicyForm(type);
}

// ==================== Render Policy Form ====================
async function renderPolicyForm(productType) {
  const formArea = document.getElementById("pmFormArea");
  formArea.innerHTML = `<div class="pm-loading"><div class="spinner"></div> Loading form...</div>`;

  // Load custom field definitions for this bank+product type
  try {
    const res = await fetch(`/api/policy-fields?bankId=${selectedBankId}&productType=${encodeURIComponent(productType)}`, {
      headers: { "x-admin-id": user.id }
    });
    customFieldDefs = res.ok ? await res.json() : [];
  } catch { customFieldDefs = []; }

  formArea.innerHTML = `
    <div class="pm-form-area" id="policyForm">
      <div class="pm-form-section-title">📝 Standard Fields — ${esc(productType)}</div>

      <div class="pm-field">
        <label>1. Scheme Name <span class="req">*</span></label>
        <input type="text" id="fSchemeName" placeholder="e.g. Premium Scheme A" />
      </div>
      <div class="pm-field">
        <label>2. Loan Amount (Maximum Amt) <span class="req">*</span></label>
        <input type="number" id="fLoanAmt" placeholder="e.g. 5000000" min="0" />
      </div>
      <div class="pm-field">
        <label>3. Tenure (months) <span class="req">*</span></label>
        <input type="number" id="fTenure" placeholder="e.g. 60" min="1" max="360" />
      </div>
      <div class="pm-field">
        <label>4. Vehicle Age (in months)</label>
        <input type="number" id="fVehicleAgeMonths" placeholder="e.g. 48" min="0" step="1" />
      </div>
      <div class="pm-field">
        <label>5. OHP <span class="req">*</span></label>
        <input type="hidden" id="fOHP" />
        <div class="pm-multiselect-container" id="fOHP-container">
          <div class="pm-multiselect-selected">
            <span class="pm-multiselect-placeholder">-- Select --</span>
            <div class="pm-multiselect-chips"></div>
            <span class="pm-multiselect-arrow">▼</span>
          </div>
          <div class="pm-multiselect-dropdown">
            <div class="pm-multiselect-option" data-value="Applicant">
              <input type="checkbox" />
              <span>Applicant</span>
            </div>
            <div class="pm-multiselect-option" data-value="Co-Applicant">
              <input type="checkbox" />
              <span>Co-Applicant</span>
            </div>
            <div class="pm-multiselect-option" data-value="Guarantor">
              <input type="checkbox" />
              <span>Guarantor</span>
            </div>
            <div class="pm-multiselect-option" data-value="Rental">
              <input type="checkbox" />
              <span>Rental</span>
            </div>
            <div class="pm-multiselect-option" data-value="No Need">
              <input type="checkbox" />
              <span>No Need</span>
            </div>
          </div>
        </div>
      </div>
      <div class="pm-field">
        <label>6. O. S NO <span class="req">*</span></label>
        <select id="fOsNo">
          <option value="">-- Select O. S NO --</option>
          <option value="None">None</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
          <option value="4">4</option>
          <option value="5">5</option>
          <option value="6+">6+</option>
        </select>
      </div>
      <div class="pm-field">
        <label>7. Income Profile <span class="req">*</span></label>
        <select id="fIncomeProfile">
          <option value="">-- Select Income Profile --</option>
          <option value="Agri">Agri</option>
          <option value="ITR">ITR</option>
          <option value="Self-Employed">Self-Employed</option>
          <option value="Salaried">Salaried</option>
          <option value="NIP">NIP</option>
          <option value="Pension">Pension</option>
        </select>
      </div>
      <div class="pm-income-extra-item" id="extra-Agri">
        <label>🌾 ACRE (Agri)</label>
        <input type="text" id="fAcre" placeholder="Enter Acre value" />
      </div>
      <div class="pm-income-extra-item" id="extra-ITR">
        <label>📊 ITR Income</label>
        <input type="text" id="fItrIncome" placeholder="Enter ITR Income" />
      </div>
      <div class="pm-income-extra-item" id="extra-Salaried">
        <label for="fSalaryMethod">💼 Salary Method <span class="req">*</span></label>
        <p class="pm-income-extra-hint" id="salaryMethodHint">Choose how the lender assesses salaried income.</p>
        <select id="fSalaryMethod" aria-describedby="salaryMethodHint" disabled>
          <option value="">-- Select Salary Method --</option>
          <option value="Cash Salary">Cash Salary</option>
          <option value="Account Salary">Account Salary</option>
          <option value="FOIR">FOIR (Fixed Obligation to Income Ratio)</option>
        </select>
      </div>
      <div class="pm-field">
        <label>8. Pan Aadhaar Linked <span class="req">*</span></label>
        <select id="fPanAadhar">
          <option value="">-- Select --</option>
          <option value="Yes">Yes</option>
          <option value="No">No</option>
        </select>
      </div>
      <div class="pm-field">
        <label>9. Minimum Age <span class="req">*</span></label>
        <input type="number" id="fMinAge" placeholder="e.g. 21" min="18" max="100" />
      </div>
      <div class="pm-field">
        <label>10. Maximum Age <span class="req">*</span></label>
        <input type="number" id="fMaxAge" placeholder="e.g. 65" min="18" max="100" />
      </div>
      <div class="pm-field">
        <label>11. Applicant Type <span class="req">*</span></label>
        <input type="hidden" id="fApplicant" />
        <div class="pm-multiselect-container" id="fApplicant-container">
          <div class="pm-multiselect-selected">
            <span class="pm-multiselect-placeholder">-- Select --</span>
            <div class="pm-multiselect-chips"></div>
            <span class="pm-multiselect-arrow">▼</span>
          </div>
          <div class="pm-multiselect-dropdown">
            <div class="pm-multiselect-option" data-value="Female">
              <input type="checkbox" />
              <span>Female</span>
            </div>
            <div class="pm-multiselect-option" data-value="Male">
              <input type="checkbox" />
              <span>Male</span>
            </div>
            <div class="pm-multiselect-option" data-value="Co-Applicant">
              <input type="checkbox" />
              <span>Co-Applicant</span>
            </div>
            <div class="pm-multiselect-option" data-value="Guarantor">
              <input type="checkbox" />
              <span>Guarantor</span>
            </div>
          </div>
        </div>
      </div>
      <div class="pm-field" id="btTenurePolicyField" style="${productType === "BT Topup" ? "" : "display:none"}">
        <label for="fBTTenure">BT TENURE <span class="req">*</span></label>
        <select id="fBTTenure" ${productType === "BT Topup" ? "required" : "disabled"}>
          <option value="">-- Select BT Tenure --</option>
        </select>
      </div>
      <div class="pm-field">
        <label>12. LTV (%) <span class="req">*</span></label>
        <input type="number" id="fLTV" placeholder="e.g. 80" min="0" max="100" step="0.01" />
      </div>
      <div class="pm-cibil-section">
        <div class="pm-cibil-header">
          <h3>CIBIL DETAILS</h3>
          <button type="button" class="pm-cibil-toggle" id="pmCibilToggle" aria-expanded="false" aria-controls="pmCibilDetails">+</button>
        </div>
        <div class="pm-cibil-details" id="pmCibilDetails" hidden>
          <div class="pm-field">
            <label for="fCibil">CIBIL SCORE <span class="req">*</span></label>
            <input type="number" id="fCibil" placeholder="Enter CIBIL score" min="300" max="900" step="1" required />
          </div>
          <div class="pm-field">
            <label for="fRecent3MonthsBounces">RECENT 3 MONTHS BOUNCES</label>
            <select id="fRecent3MonthsBounces" class="pm-bounce-count"><option value="">Select</option></select>
          </div>
          <div class="pm-field">
            <label for="fRecent6MonthsBounces">RECENT 6 MONTHS BOUNCES</label>
            <select id="fRecent6MonthsBounces" class="pm-bounce-count"><option value="">Select</option></select>
          </div>
          <div class="pm-field">
            <label for="fRecent12MonthsBounces">RECENT 12 MONTHS BOUNCES</label>
            <select id="fRecent12MonthsBounces" class="pm-bounce-count"><option value="">Select</option></select>
          </div>
          <div class="pm-field">
            <label for="fWrittenOff">WRITTEN OFF</label>
            <select id="fWrittenOff">
              <option value="">Select</option>
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </select>
          </div>
          <div class="pm-field">
            <label for="fOd">OD</label>
            <select id="fOd">
              <option value="">Select</option>
              <option value="Yes">Yes</option>
              <option value="No">No</option>
            </select>
          </div>
        </div>
      </div>

      <!-- ====== CUSTOM FIELDS SECTION ====== -->
      <div class="cf-section">
        <div class="cf-section-header">
          <div class="cf-section-title">
            <span>🛠️ Custom Fields</span>
            <span class="cf-count-badge" id="cfCountBadge">${customFieldDefs.length}</span>
          </div>
          <button class="cf-add-btn" id="cfAddBtn" type="button">+ Add Field</button>
        </div>

        <!-- Custom field inputs (for filling values) -->
        <div id="cfInputsArea">
          ${renderCustomFieldInputs()}
        </div>

        <!-- Inline Field Builder (hidden by default) -->
        <div class="cf-builder" id="cfBuilder" style="display:none;">
          <div class="cf-builder-title">✏️ New Custom Field</div>
          <div class="cf-builder-grid">
            <div class="pm-field">
              <label>Field Label <span class="req">*</span></label>
              <input type="text" id="cfLabel" placeholder="e.g. Vehicle Year" maxlength="60" />
            </div>
            <div class="pm-field">
              <label>Field Type <span class="req">*</span></label>
              <select id="cfType">
                <option value="text">Text</option>
                <option value="number">Number</option>
                <option value="dropdown">Dropdown</option>
                <option value="date">Date</option>
                <option value="yesno">Yes / No</option>
              </select>
            </div>
            <div class="pm-field">
              <label>Required?</label>
              <select id="cfRequired">
                <option value="false">Optional</option>
                <option value="true">Required</option>
              </select>
            </div>
          </div>
          <!-- Dropdown options (shown only if type=dropdown) -->
          <div class="pm-field" id="cfOptionsRow" style="display:none;">
            <label>Dropdown Options <span style="color:var(--muted);font-weight:400;">(comma separated)</span></label>
            <input type="text" id="cfOptions" placeholder="e.g. Option A, Option B, Option C" />
          </div>
          <div class="cf-builder-actions">
            <button class="pm-btn-reset" id="cfCancelBtn" type="button">Cancel</button>
            <button class="cf-save-field-btn" id="cfSaveFieldBtn" type="button">✅ Add Field</button>
          </div>
        </div>
      </div>

      <hr class="pm-divider" />
      <div class="pm-save-row">
        <button class="pm-btn-reset" id="pmResetBtn" type="button">Reset</button>
        <button class="pm-btn-save" id="pmSaveBtn" type="button">💾 Save Policy</button>
      </div>
    </div>
  `;

  formArea.querySelectorAll(".pm-bounce-count").forEach(select => {
    for (let count = 0; count <= 99; count++) {
      const option = document.createElement("option");
      option.value = String(count);
      option.textContent = String(count);
      select.appendChild(option);
    }
  });

  const btTenureSelect = document.getElementById("fBTTenure");
  for (let month = 1; month <= 96; month++) {
    const option = document.createElement("option");
    option.value = String(month);
    option.textContent = String(month).padStart(2, "0");
    btTenureSelect.appendChild(option);
  }

  const cibilToggle = document.getElementById("pmCibilToggle");
  const cibilDetails = document.getElementById("pmCibilDetails");
  cibilToggle.addEventListener("click", () => {
    cibilDetails.hidden = !cibilDetails.hidden;
    cibilToggle.setAttribute("aria-expanded", String(!cibilDetails.hidden));
    cibilToggle.textContent = cibilDetails.hidden ? "+" : "−";
  });

  // Income Profile sub-field toggle
  const salaryMethodSelect = document.getElementById("fSalaryMethod");
  document.getElementById("fIncomeProfile").addEventListener("change", function () {
    const val = this.value;
    ["Agri", "ITR", "Salaried"].forEach(p => {
      const el = document.getElementById(`extra-${p}`);
      if (el) el.classList.toggle("show", val === p);
    });
    const isSalaried = val === "Salaried";
    salaryMethodSelect.disabled = !isSalaried;
    salaryMethodSelect.required = isSalaried;
  });

  // Add Field button
  document.getElementById("cfAddBtn").addEventListener("click", () => {
    document.getElementById("cfBuilder").style.display = "block";
    document.getElementById("cfAddBtn").style.display = "none";
    document.getElementById("cfLabel").focus();
  });

  // Field type → show/hide options row
  document.getElementById("cfType").addEventListener("change", function () {
    document.getElementById("cfOptionsRow").style.display = this.value === "dropdown" ? "block" : "none";
  });

  // Cancel builder
  document.getElementById("cfCancelBtn").addEventListener("click", () => {
    document.getElementById("cfBuilder").style.display = "none";
    document.getElementById("cfAddBtn").style.display = "inline-flex";
    document.getElementById("cfLabel").value = "";
    document.getElementById("cfOptions").value = "";
    document.getElementById("cfType").value = "text";
    document.getElementById("cfRequired").value = "false";
    document.getElementById("cfOptionsRow").style.display = "none";
  });

  // Save custom field definition
  document.getElementById("cfSaveFieldBtn").addEventListener("click", () => saveCustomFieldDef(productType));

  // Save policy
  document.getElementById("pmSaveBtn").addEventListener("click", () => savePolicy(productType));

  // Reset
  document.getElementById("pmResetBtn").addEventListener("click", () => renderPolicyForm(productType));

  // Initialize multi-select fields
  setupMultiSelect("fOHP");
  setupMultiSelect("fApplicant");
}

// ==================== Render Custom Field Inputs ====================
function renderCustomFieldInputs() {
  if (customFieldDefs.length === 0) {
    return `<div class="cf-empty">No custom fields yet. Click <strong>+ Add Field</strong> to create one.</div>`;
  }
  return customFieldDefs.map(f => {
    const reqStar = f.is_required ? `<span class="req">*</span>` : `<span style="color:var(--muted);font-size:11px;"> (optional)</span>`;
    let input = "";
    if (f.field_type === "text") {
      input = `<input type="text" class="cf-value-input" data-field-id="${f.id}" data-required="${f.is_required}" placeholder="Enter ${esc(f.field_label)}" />`;
    } else if (f.field_type === "number") {
      input = `<input type="number" class="cf-value-input" data-field-id="${f.id}" data-required="${f.is_required}" placeholder="Enter ${esc(f.field_label)}" />`;
    } else if (f.field_type === "date") {
      input = `<input type="date" class="cf-value-input" data-field-id="${f.id}" data-required="${f.is_required}" />`;
    } else if (f.field_type === "yesno") {
      input = `<select class="cf-value-input" data-field-id="${f.id}" data-required="${f.is_required}">
        <option value="">-- Select --</option>
        <option value="Yes">Yes</option>
        <option value="No">No</option>
      </select>`;
    } else if (f.field_type === "dropdown") {
      const opts = Array.isArray(f.field_options) ? f.field_options : [];
      input = `<select class="cf-value-input" data-field-id="${f.id}" data-required="${f.is_required}">
        <option value="">-- Select --</option>
        ${opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join("")}
      </select>`;
    }
    return `
      <div class="cf-field-row">
        <div class="pm-field" style="flex:1;">
          <label>${esc(f.field_label)} ${reqStar}</label>
          ${input}
        </div>
        <button class="cf-del-field-btn" data-id="${f.id}" title="Remove this field">🗑</button>
      </div>
    `;
  }).join("");
}

// ==================== Refresh Custom Field Inputs in DOM ====================
function refreshCustomFieldInputs() {
  const area = document.getElementById("cfInputsArea");
  const badge = document.getElementById("cfCountBadge");
  if (area) area.innerHTML = renderCustomFieldInputs();
  if (badge) badge.textContent = customFieldDefs.length;

  // Re-attach delete listeners
  area?.querySelectorAll(".cf-del-field-btn").forEach(btn => {
    btn.addEventListener("click", () => deleteCustomFieldDef(btn.dataset.id));
  });
}

// ==================== Save Custom Field Definition ====================
async function saveCustomFieldDef(productType) {
  const label = document.getElementById("cfLabel").value.trim();
  const type  = document.getElementById("cfType").value;
  const req   = document.getElementById("cfRequired").value === "true";
  const optsRaw = document.getElementById("cfOptions").value.trim();

  if (!label) { showToast("❌ Field label is required"); return; }
  if (type === "dropdown" && !optsRaw) { showToast("❌ Please enter at least one dropdown option"); return; }

  const options = type === "dropdown"
    ? optsRaw.split(",").map(s => s.trim()).filter(Boolean)
    : [];

  const btn = document.getElementById("cfSaveFieldBtn");
  btn.textContent = "Adding...";
  btn.disabled = true;

  try {
    const res = await fetch("/api/policy-fields", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-admin-id": user.id },
      body: JSON.stringify({
        bankId: selectedBankId,
        productType,
        fieldLabel: label,
        fieldType: type,
        fieldOptions: options,
        isRequired: req,
        sortOrder: customFieldDefs.length
      })
    });
    if (!res.ok) throw new Error((await res.json()).error || "Failed");
    const newField = await res.json();
    customFieldDefs.push(newField);

    // Hide builder, reset inputs
    document.getElementById("cfBuilder").style.display = "none";
    document.getElementById("cfAddBtn").style.display = "inline-flex";
    document.getElementById("cfLabel").value = "";
    document.getElementById("cfOptions").value = "";
    document.getElementById("cfType").value = "text";
    document.getElementById("cfRequired").value = "false";
    document.getElementById("cfOptionsRow").style.display = "none";

    refreshCustomFieldInputs();
    showToast(`✅ Field "${label}" added!`);
  } catch (err) {
    showToast("❌ " + err.message);
  } finally {
    btn.textContent = "✅ Add Field";
    btn.disabled = false;
  }
}

// ==================== Delete Custom Field Definition ====================
async function deleteCustomFieldDef(fieldId) {
  if (!confirm("Remove this custom field? It will also be removed from future policy forms.")) return;
  try {
    const res = await fetch(`/api/policy-fields/${fieldId}`, {
      method: "DELETE",
      headers: { "x-admin-id": user.id }
    });
    if (!res.ok) throw new Error("Failed");
    customFieldDefs = customFieldDefs.filter(f => String(f.id) !== String(fieldId));
    refreshCustomFieldInputs();
    showToast("✅ Field removed");
  } catch (err) {
    showToast("❌ Failed to remove field");
  }
}

// ==================== Save Policy ====================
async function savePolicy(productType) {
  const v = (id) => document.getElementById(id)?.value?.trim() || "";

  const schemeName = v("fSchemeName");
  const loanAmt    = v("fLoanAmt");
  const tenure     = v("fTenure");
  const btTenure   = v("fBTTenure");
  const vehicleAgeMonths = v("fVehicleAgeMonths");
  const ohp        = v("fOHP");
  const osNo       = v("fOsNo");
  const panAadhar  = v("fPanAadhar");
  const minAge     = v("fMinAge");
  const maxAge     = v("fMaxAge");
  const applicant  = v("fApplicant");
  const ltv        = v("fLTV");
  const cibil      = v("fCibil");
  const cibilDetails = {
    score: Number(cibil),
    recent3MonthsBounces: v("fRecent3MonthsBounces"),
    recent6MonthsBounces: v("fRecent6MonthsBounces"),
    recent12MonthsBounces: v("fRecent12MonthsBounces"),
    writtenOff: v("fWrittenOff"),
    od: v("fOd")
  };

  const incomeProfileType = v("fIncomeProfile");
  const incomeProfiles = [];
  if (incomeProfileType) {
    const entry = { type: incomeProfileType };
    if (incomeProfileType === "Agri")     entry.acre      = v("fAcre");
    if (incomeProfileType === "ITR")      entry.itrIncome = v("fItrIncome");
    if (incomeProfileType === "Salaried") entry.salaryMethod = v("fSalaryMethod");
    incomeProfiles.push(entry);
  }

  // Collect custom field values
  const customFieldValues = {};
  const cfInputs = document.querySelectorAll(".cf-value-input");
  for (const inp of cfInputs) {
    const fieldId  = inp.dataset.fieldId;
    const required = inp.dataset.required === "true";
    const val      = inp.value?.trim() || "";
    const def      = customFieldDefs.find(f => String(f.id) === String(fieldId));
    if (required && !val) {
      showToast(`❌ "${def?.field_label || "Custom field"}" is required`);
      inp.focus();
      return;
    }
    customFieldValues[fieldId] = val;
  }

  // Standard validation
  if (!schemeName)                            return showToast("❌ Scheme Name is required");
  if (!loanAmt || isNaN(Number(loanAmt)))     return showToast("❌ Loan Amount is required");
  if (!tenure  || isNaN(Number(tenure)))      return showToast("❌ Tenure is required");
  if (productType === "BT Topup" && !btTenure) return showToast("❌ Please select BT Tenure");
  if (vehicleAgeMonths && (!Number.isInteger(Number(vehicleAgeMonths)) || Number(vehicleAgeMonths) < 0))
                                               return showToast("❌ Vehicle Age must be a whole number of months");
  if (!ohp)                                   return showToast("❌ Please select OHP");
  if (!osNo)                                  return showToast("❌ Please select O. S NO");
  if (!incomeProfileType)                     return showToast("❌ Please select an Income Profile");
  if (incomeProfileType === "Agri"     && !v("fAcre"))      return showToast("❌ ACRE value is required");
  if (incomeProfileType === "ITR"      && !v("fItrIncome")) return showToast("❌ ITR Income is required");
  if (incomeProfileType === "Salaried" && !v("fSalaryMethod")) {
    showToast("❌ Please select a Salary Method");
    document.getElementById("fSalaryMethod").focus();
    return;
  }
  if (!panAadhar)                             return showToast("❌ Pan Aadhaar Linked is required");
  if (!minAge)                                return showToast("❌ Minimum Age is required");
  if (!maxAge)                                return showToast("❌ Maximum Age is required");
  if (Number(minAge) >= Number(maxAge))       return showToast("❌ Max Age must be greater than Min Age");
  if (!applicant)                             return showToast("❌ Please select Applicant Type");
  if (!ltv)                                   return showToast("❌ LTV is required");
  if (!cibil || !Number.isFinite(Number(cibil)) || Number(cibil) < 300 || Number(cibil) > 900)
                                               return showToast("❌ CIBIL Score must be between 300 and 900");

  const payload = {
    bankId: selectedBankId, bankName: selectedBankName, productType,
    schemeName, loanAmt: Number(loanAmt), tenure: Number(tenure),
    btTenure: productType === "BT Topup" ? Number(btTenure) : null,
    vehicleAgeMonths: vehicleAgeMonths ? Number(vehicleAgeMonths) : null,
    ohp, osNo,
    incomeProfiles, panAadhar,
    minAge: Number(minAge), maxAge: Number(maxAge),
    applicant, ltv: Number(ltv), cibil: Number(cibil), cibilDetails,
    customFieldValues
  };

  try {
    const btn = document.getElementById("pmSaveBtn");
    btn.textContent = editingPolicyId ? "Updating..." : "Saving...";
    btn.disabled = true;

    const url = editingPolicyId ? `/api/policies/${editingPolicyId}` : "/api/policies";
    const method = editingPolicyId ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", "x-admin-id": user.id },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error((await res.json()).error || "Failed to save policy");

    showToast(editingPolicyId ? "✅ Policy updated successfully!" : "✅ Policy saved successfully!");
    document.getElementById("pmProductType").value = "";
    document.getElementById("pmFormArea").innerHTML = "";
    currentProductType = "";
    customFieldDefs = [];
    editingPolicyId = null;
    loadSavedPolicies();
  } catch (err) {
    showToast("❌ " + (err.message || "Failed to save policy"));
    const btn = document.getElementById("pmSaveBtn");
    if (btn) {
      btn.textContent = editingPolicyId ? "💾 Update Policy" : "💾 Save Policy";
      btn.disabled = false;
    }
  }
}

// ==================== Load Saved Policies ====================
async function loadSavedPolicies() {
  const section = document.getElementById("pmSavedSection");
  if (!section) return;
  const bankId = selectedBankId;
  policiesLoading = true;
  policyLoadError = false;
  if (currentProductType) {
    renderSavedPolicies(loadedPolicies);
  } else {
    section.innerHTML = "";
  }

  try {
    const res = await fetch(`/api/policies?bankId=${bankId}`, {
      headers: { "x-admin-id": user.id }
    });
    if (!res.ok) throw new Error("Failed");
    const policies = await res.json();
    if (bankId !== selectedBankId) return;
    policiesLoading = false;
    loadedPolicies = policies;
    renderSavedPolicies(policies);
  } catch {
    if (bankId === selectedBankId) {
      policiesLoading = false;
      policyLoadError = true;
      renderSavedPolicies(loadedPolicies);
    }
  }
}

// ==================== Render Saved Policies ====================
function renderSavedPolicies(policies) {
  const section = document.getElementById("pmSavedSection");
  if (!section) return;

  if (!currentProductType) {
    section.innerHTML = "";
    return;
  }

  if (policiesLoading) {
    section.innerHTML = `<div class="pm-loading"><div class="spinner"></div> Loading policies...</div>`;
    return;
  }

  if (policyLoadError) {
    section.innerHTML = `<div style="color:var(--error);font-size:13px;padding:12px;">Failed to load policies</div>`;
    return;
  }

  const matchingPolicies = policies.filter(p => p.product_type === currentProductType);
  if (matchingPolicies.length === 0) {
    section.innerHTML = `
      <div class="pm-saved-section">
        <div class="pm-saved-header">
          <span class="pm-saved-title">Saved Policies</span>
          <span class="pm-saved-count">0</span>
        </div>
        <div style="color:var(--muted);font-size:13px;padding:16px;text-align:center;border:1px dashed var(--border);border-radius:10px;">
          No policies created yet for this product type
        </div>
      </div>`;
    return;
  }

  const cards = matchingPolicies.map(p => {
    const incomeStr = Array.isArray(p.income_profiles)
      ? p.income_profiles.map(ip => ip.type === "Salaried" && ip.salaryMethod
        ? `${ip.type} (${ip.salaryMethod})`
        : ip.type).join(", ")
      : (p.income_profiles || "—");

    const cibilDetails = p.cibil_details && typeof p.cibil_details === "object"
      ? p.cibil_details
      : {};
    const cibilRows = [
      ["Recent 3 Months Bounces", cibilDetails.recent3MonthsBounces],
      ["Recent 6 Months Bounces", cibilDetails.recent6MonthsBounces],
      ["Recent 12 Months Bounces", cibilDetails.recent12MonthsBounces],
      ["Written Off", cibilDetails.writtenOff],
      ["OD", cibilDetails.od]
    ].filter(([, value]) => value !== null && value !== undefined && String(value) !== "")
      .map(([label, value]) => `<span>${label}</span><span class="dv">${esc(value)}</span>`)
      .join("");

    // Custom fields display
    let customRows = "";
    if (p.custom_field_values && typeof p.custom_field_values === "object") {
      const cfEntries = Object.entries(p.custom_field_values).filter(([, v]) => v);
      if (cfEntries.length > 0) {
        customRows = cfEntries.map(([fid, val]) => {
          // Try to find the label
          const def = customFieldDefs.find(f => String(f.id) === String(fid));
          const label = def ? def.field_label : `Field #${fid}`;
          return `<span>${esc(label)}</span><span class="dv">${esc(val)}</span>`;
        }).join("");
      }
    }

    return `
      <div class="pm-policy-card">
        <div class="pm-policy-card-header">
          <div class="pm-policy-name">${esc(p.scheme_name)}</div>
          <span class="pm-policy-type-badge">${esc(p.product_type)}</span>
        </div>
        <div class="pm-policy-details">
          <span>Max Loan</span><span class="dv">₹${Number(p.loan_amt || 0).toLocaleString("en-IN")}</span>
          <span>Tenure</span><span class="dv">${esc(p.tenure)} months</span>
          ${p.bt_tenure != null ? `<span>BT Tenure</span><span class="dv">${esc(p.bt_tenure)} months</span>` : ""}
          <span>Vehicle Age</span><span class="dv">${p.vehicle_age_months != null ? `${esc(p.vehicle_age_months)} months` : "—"}</span>
          <span>OHP</span><span class="dv">${esc(p.ohp)}</span>
          <span>O. S NO</span><span class="dv">${esc(p.os_no)}</span>
          <span>Income</span><span class="dv">${esc(incomeStr)}</span>
          <span>CIBIL Score</span><span class="dv">${esc(p.cibil)}</span>
          ${cibilRows}
          <span>LTV</span><span class="dv">${esc(p.ltv)}%</span>
          <span>Age</span><span class="dv">${esc(p.min_age)}–${esc(p.max_age)} yrs</span>
          <span>Applicant</span><span class="dv">${esc(p.applicant)}</span>
          <span>PAN-Aadhar</span><span class="dv">${esc(p.pan_aadhar)}</span>
          ${customRows}
        </div>
        <div class="pm-policy-actions">
          <button class="pm-edit-btn" data-id="${p.id}">✏️ Edit</button>
          <button class="pm-del-btn" data-id="${p.id}">🗑 Delete</button>
        </div>
      </div>`;
  }).join("");

  section.innerHTML = `
    <div class="pm-saved-section">
      <div class="pm-saved-header">
        <span class="pm-saved-title">Saved Policies</span>
        <span class="pm-saved-count">${matchingPolicies.length}</span>
      </div>
      <div class="pm-policy-cards">${cards}</div>
    </div>`;

  section.querySelectorAll(".pm-edit-btn").forEach(btn => {
    btn.addEventListener("click", () => startEditPolicy(btn.dataset.id));
  });

  section.querySelectorAll(".pm-del-btn").forEach(btn => {
    btn.addEventListener("click", () => deletePolicy(btn.dataset.id));
  });
}

// ==================== Delete Policy ====================
async function deletePolicy(id) {
  if (!confirm("Delete this policy? This cannot be undone.")) return;
  try {
    const res = await fetch(`/api/policies/${id}`, {
      method: "DELETE", headers: { "x-admin-id": user.id }
    });
    if (!res.ok) throw new Error("Failed");
    showToast("✅ Policy deleted");
    loadSavedPolicies();
  } catch { showToast("❌ Failed to delete"); }
}

// ==================== Init ====================
document.addEventListener("DOMContentLoaded", async () => {
  const verifiedUser = window.authReady ? await window.authReady : user;
  if (!verifiedUser || verifiedUser.role !== "admin") return;
  user = verifiedUser;

  fetchBanks();
  document.getElementById("pmBankSearch").addEventListener("input", e => renderBankList(e.target.value));
});

// ==================== Multi-Select Dropdown Helper ====================
function setupMultiSelect(inputId) {
  const container = document.getElementById(`${inputId}-container`);
  if (!container) return;

  const hiddenInput = document.getElementById(inputId);
  const selectedBox = container.querySelector(".pm-multiselect-selected");
  const dropdown = container.querySelector(".pm-multiselect-dropdown");
  const options = container.querySelectorAll(".pm-multiselect-option");
  const chipsContainer = container.querySelector(".pm-multiselect-chips");
  const placeholder = container.querySelector(".pm-multiselect-placeholder");

  if (container._setMultiSelectValues) {
    container._setMultiSelectValues(hiddenInput ? hiddenInput.value : "");
    return;
  }

  // Initial selected values
  let selectedValues = [];

  // Parse any pre-existing value in the hidden input
  if (hiddenInput && hiddenInput.value) {
    selectedValues = hiddenInput.value.split(",").map(v => v.trim()).filter(v => v);
  }

  // Function to update visual state (checkboxes, chips, placeholder, hidden input value)
  function updateState() {
    // Clear chips
    chipsContainer.innerHTML = "";

    if (selectedValues.length === 0) {
      placeholder.style.display = "block";
    } else {
      placeholder.style.display = "none";
      selectedValues.forEach(val => {
        const chip = document.createElement("span");
        chip.className = "pm-multiselect-chip";
        chip.textContent = val;

        const removeBtn = document.createElement("span");
        removeBtn.className = "pm-multiselect-chip-remove";
        removeBtn.innerHTML = "&times;";
        removeBtn.addEventListener("click", (event) => {
          event.stopPropagation(); // Don't open the dropdown
          selectedValues = selectedValues.filter(v => v !== val);
          updateState();
        });

        chip.appendChild(removeBtn);
        chipsContainer.appendChild(chip);
      });
    }

    // Sync checkboxes
    options.forEach(opt => {
      const val = opt.getAttribute("data-value");
      const checkbox = opt.querySelector("input[type='checkbox']");
      if (selectedValues.includes(val)) {
        opt.classList.add("selected");
        if (checkbox) checkbox.checked = true;
      } else {
        opt.classList.remove("selected");
        if (checkbox) checkbox.checked = false;
      }
    });

    // Update hidden input
    if (hiddenInput) {
      hiddenInput.value = selectedValues.join(", ");
    }
  }

  container._setMultiSelectValues = (value) => {
    selectedValues = String(value || "").split(",").map(v => v.trim()).filter(v => v);
    updateState();
  };

  // Toggle dropdown on select box click
  selectedBox.addEventListener("click", (event) => {
    event.stopPropagation();
    // Close other multiselects first
    document.querySelectorAll(".pm-multiselect-container").forEach(c => {
      if (c !== container) c.classList.remove("open");
    });
    container.classList.toggle("open");
  });

  // Handle option click
  options.forEach(opt => {
    opt.addEventListener("click", (event) => {
      event.stopPropagation();
      const val = opt.getAttribute("data-value");
      const checkbox = opt.querySelector("input[type='checkbox']");
      
      if (event.target !== checkbox) {
        if (checkbox) checkbox.checked = !checkbox.checked;
      }

      if (checkbox && checkbox.checked) {
        if (!selectedValues.includes(val)) {
          selectedValues.push(val);
        }
      } else {
        selectedValues = selectedValues.filter(v => v !== val);
      }
      updateState();
    });
  });

  // Close dropdown on click outside
  document.addEventListener("click", () => {
    container.classList.remove("open");
  });

  // Run initial state setup
  updateState();
}

// ==================== Start Edit Policy ====================
async function startEditPolicy(id) {
  const policy = loadedPolicies.find(p => String(p.id) === String(id));
  if (!policy) return;

  editingPolicyId = policy.id;

  // 1. Select the product type dropdown
  const pmProductType = document.getElementById("pmProductType");
  if (pmProductType) {
    pmProductType.value = policy.product_type;
  }
  currentProductType = policy.product_type;

  // 2. Render form
  await renderPolicyForm(policy.product_type);

  // 3. Pre-fill standard fields
  document.getElementById("fSchemeName").value = policy.scheme_name || "";
  document.getElementById("fLoanAmt").value = policy.loan_amt || "";
  document.getElementById("fTenure").value = policy.tenure || "";
  const btTenureInput = document.getElementById("fBTTenure");
  if (btTenureInput) btTenureInput.value = policy.bt_tenure != null ? policy.bt_tenure : "";
  document.getElementById("fVehicleAgeMonths").value = policy.vehicle_age_months != null ? policy.vehicle_age_months : "";
  document.getElementById("fOsNo").value = policy.os_no || "";
  
  // OHP multi-select:
  document.getElementById("fOHP").value = policy.ohp || "";
  setupMultiSelect("fOHP");

  document.getElementById("fPanAadhar").value = policy.pan_aadhar || "";
  document.getElementById("fMinAge").value = policy.min_age || "";
  document.getElementById("fMaxAge").value = policy.max_age || "";

  // Applicant Type multi-select:
  document.getElementById("fApplicant").value = policy.applicant || "";
  setupMultiSelect("fApplicant");

  document.getElementById("fLTV").value = policy.ltv || "";
  document.getElementById("fCibil").value = policy.cibil || "";
  const cibilDetails = policy.cibil_details && typeof policy.cibil_details === "object"
    ? policy.cibil_details
    : {};
  document.getElementById("fRecent3MonthsBounces").value = cibilDetails.recent3MonthsBounces || "";
  document.getElementById("fRecent6MonthsBounces").value = cibilDetails.recent6MonthsBounces || "";
  document.getElementById("fRecent12MonthsBounces").value = cibilDetails.recent12MonthsBounces || "";
  document.getElementById("fWrittenOff").value = cibilDetails.writtenOff || "";
  document.getElementById("fOd").value = cibilDetails.od || "";
  const cibilDetailsPanel = document.getElementById("pmCibilDetails");
  const cibilToggle = document.getElementById("pmCibilToggle");
  cibilDetailsPanel.hidden = false;
  cibilToggle.setAttribute("aria-expanded", "true");
  cibilToggle.textContent = "−";

  // Income profile:
  const ip = Array.isArray(policy.income_profiles) && policy.income_profiles[0];
  if (ip) {
    document.getElementById("fIncomeProfile").value = ip.type || "";
    // Trigger change event to show options
    const event = new Event("change");
    document.getElementById("fIncomeProfile").dispatchEvent(event);

    if (ip.type === "Agri") document.getElementById("fAcre").value = ip.acre || "";
    if (ip.type === "ITR") document.getElementById("fItrIncome").value = ip.itrIncome || "";
    if (ip.type === "Salaried") document.getElementById("fSalaryMethod").value = ip.salaryMethod || "";
  }

  // Pre-fill custom fields
  if (policy.custom_field_values && typeof policy.custom_field_values === "object") {
    Object.entries(policy.custom_field_values).forEach(([fid, val]) => {
      const inp = document.querySelector(`.cf-value-input[data-field-id="${fid}"]`);
      if (inp) inp.value = val;
    });
  }

  // Update save button text
  const saveBtn = document.getElementById("pmSaveBtn");
  if (saveBtn) {
    saveBtn.innerHTML = "💾 Update Policy";
  }

  // Scroll to form smoothly
  document.getElementById("pmFormArea").scrollIntoView({ behavior: "smooth", block: "start" });
}
