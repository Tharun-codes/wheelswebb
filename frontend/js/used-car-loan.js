
const urlParams = new URLSearchParams(window.location.search);
const loanId = urlParams.get("loanId");
const isEditMode = !!loanId;

// let user = null;

// try {
//   const raw = localStorage.getItem("user");
//   if (raw) user = JSON.parse(raw);
// } catch {
//   localStorage.removeItem("user");
// }

// if (!user) {
//   window.location.href = "/index.html";
//   throw new Error("Unauthenticated");
// }

// console.log("Used Car Loan JS loaded");

/* =========================
   INPUT VALIDATION & UPPERCASE
========================= */

// Calculate age from DOB
function calculateAge() {
  const dobInput = document.getElementById('applicantDob');
  const ageDisplay = document.getElementById('currentAge');

  if (!dobInput || !ageDisplay) return;

  const dob = new Date(dobInput.value);
  const today = new Date();

  if (isNaN(dob.getTime())) {
    ageDisplay.textContent = '';
    return;
  }

  let years = today.getFullYear() - dob.getFullYear();
  let months = today.getMonth() - dob.getMonth();
  let days = today.getDate() - dob.getDate();

  // Adjust for negative months or days
  if (days < 0) {
    months--;
    const lastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
    days += lastMonth.getDate();
  }

  if (months < 0) {
    years--;
    months += 12;
  }

  // Format the age display
  let ageText = 'Current Age: ';
  if (years > 0) {
    ageText += `${years} year${years !== 1 ? 's' : ''}`;
  }
  if (months > 0) {
    if (years > 0) ageText += ' ';
    ageText += `${months} month${months !== 1 ? 's' : ''}`;
  }
  if (years === 0 && months === 0) {
    ageText += 'Less than 1 month';
  }

  ageDisplay.textContent = ageText;
}

// Enforce uppercase for inputs with data-uppercase attribute
function enforceUppercase() {
  const uppercaseInputs = document.querySelectorAll("[data-uppercase]");
  uppercaseInputs.forEach((input) => {
    const toUpper = () => {
      input.value = input.value.toUpperCase();
    };
    input.addEventListener("input", toUpper);
    input.addEventListener("blur", toUpper);
    toUpper();
  });
}

// Restrict to alphabets only (with spaces) for name fields
function enforceAlphabetsOnly() {
  const alphabetInputs = document.querySelectorAll("[data-alphabets]");
  alphabetInputs.forEach((input) => {
    input.addEventListener("input", (e) => {
      // Allow only letters, spaces, and common name characters
      e.target.value = e.target.value.replace(/[^A-Za-z\s\.\-]/g, "");
    });
    input.addEventListener("keypress", (e) => {
      // Prevent non-alphabetic characters (except space, period, hyphen)
      const char = String.fromCharCode(e.which);
      if (!/[A-Za-z\s\.\-]/.test(char)) {
        e.preventDefault();
      }
    });
  });
}

// Restrict to numbers only for numeric fields
function enforceNumbersOnly() {
  const numberInputs = document.querySelectorAll("[data-numbers]");
  numberInputs.forEach((input) => {
    input.addEventListener("input", (e) => {
      // Remove any non-numeric characters
      e.target.value = e.target.value.replace(/[^0-9]/g, "");
    });
    input.addEventListener("keypress", (e) => {
      // Allow only digits
      const char = String.fromCharCode(e.which);
      if (!/[0-9]/.test(char)) {
        e.preventDefault();
      }
    });
  });
}

// Initialize all validations
enforceUppercase();
enforceAlphabetsOnly();
// Filter Current & Permanent Address OHP Owner Relation based on Gender (Hide Mother In Law and Father In Law if Male)
function updateOhpRelationOptions() {
  const genderSelect = document.getElementById('gender');
  if (!genderSelect) return;

  const genderVal = (genderSelect.value || '').trim().toUpperCase();
  const isMale = (genderVal === 'MALE');

  const targetSelectIds = ['currentOhpRelation', 'permanentOhpRelation'];

  targetSelectIds.forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;

    Array.from(select.options).forEach(opt => {
      const val = (opt.value || opt.text || '').trim().toLowerCase().replace(/\s+/g, '');
      if (val === 'motherinlaw' || val === 'fatherinlaw') {
        if (isMale) {
          opt.hidden = true;
          opt.disabled = true;
          opt.style.display = 'none';
          if ((select.value || '').trim().toLowerCase().replace(/\s+/g, '') === val) {
            select.value = '';
          }
        } else {
          opt.hidden = false;
          opt.disabled = false;
          opt.style.display = '';
        }
      }
    });
  });
}

/* =========================
   RC NO DEDUPE CHECK
========================= */
(function initRcDedupe() {
  const rcInput = document.getElementById('rcNo');
  const alertBox = document.getElementById('dedupeAlert');
  const matchList = document.getElementById('dedupeMatchList');

  if (!rcInput || !alertBox || !matchList) return;

  let debounceTimer = null;

  rcInput.addEventListener('input', function () {
    clearTimeout(debounceTimer);
    const val = this.value.trim().toUpperCase();

    // Hide alert immediately when user clears or types short value
    if (val.length < 4) {
      alertBox.style.display = 'none';
      matchList.innerHTML = '';
      return;
    }

    debounceTimer = setTimeout(() => checkRcDedupe(val), 600);
  });

  rcInput.addEventListener('blur', function () {
    const val = this.value.trim().toUpperCase();
    if (val.length >= 4) checkRcDedupe(val);
  });

  function checkRcDedupe(rcNo) {
    fetch('/api/dedupe/rc?rcNo=' + encodeURIComponent(rcNo))
      .then(r => r.json())
      .then(data => {
        if (!data.matched) {
          alertBox.style.display = 'none';
          matchList.innerHTML = '';
          return;
        }

        const escHtml = window.escapeHtml || (v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c])));
        // Build match cards
        matchList.innerHTML = data.leads.map((lead, i) => {
          const loginDate = lead.loginDate
            ? new Date(lead.loginDate).toLocaleDateString('en-IN', {
                day: '2-digit', month: 'short', year: 'numeric',
                hour: '2-digit', minute: '2-digit'
              })
            : '-';

          return `<div style="background:#fffbeb; border:1px solid #fcd34d; border-radius:8px; padding:0.65rem 1rem; display:grid; grid-template-columns: repeat(auto-fit,minmax(160px,1fr)); gap:0.4rem 1rem; font-size:0.82rem;">
            <div><span style="color:#78350f; font-weight:600;">LOAN ID</span><br><span style="color:#1e293b;">${escHtml(lead.loanId)}</span></div>
            <div><span style="color:#78350f; font-weight:600;">LOGIN DATE</span><br><span style="color:#1e293b;">${escHtml(loginDate)}</span></div>
            <div><span style="color:#78350f; font-weight:600;">APPLICANT NAME</span><br><span style="color:#1e293b;">${escHtml(lead.applicantName)}</span></div>
            <div><span style="color:#78350f; font-weight:600;">LOGIN EXECUTIVE</span><br><span style="color:#1e293b;">${escHtml(lead.loginExecutive)}</span></div>
            <div><span style="color:#78350f; font-weight:600;">DEALER NAME</span><br><span style="color:#1e293b;">${escHtml(lead.dealerName)}</span></div>
          </div>`;
        }).join('');

        alertBox.style.display = 'block';
      })
      .catch(err => {
        console.error('Dedupe check failed:', err);
      });
  }
})();

// Toggle Basic 'Case Dealer' and 'Ref Name / Mob No' visibility based on Source
function toggleBasicFieldsBySource() {
  const source = document.getElementById('source');
  if (!source) return;

  const caseDealer = document.getElementById('basicCaseDealer');
  const ref = document.getElementById('basicRefNameMobile');
  const dealerSelect = document.getElementById('basicCaseDealerSelect');
  const dealerMobile = document.getElementById('basicCaseDealerMobile');
  const dealerNameInput = document.getElementById('basicDealerName');

  const wrapperCase = document.getElementById('basicCaseDealerWrapper') || (caseDealer && (caseDealer.closest('div') || caseDealer.parentElement));
  const wrapperRef = document.getElementById('basicRefWrapper') || (ref && (ref.closest('div') || ref.parentElement));
  const wrapperSelect = document.getElementById('basicCaseDealerSelectWrapper') || (dealerSelect && (dealerSelect.closest('div') || dealerSelect.parentElement));
  const wrapperDealerMobile = document.getElementById('basicCaseDealerMobileWrapper') || (dealerMobile && (dealerMobile.closest('div') || dealerMobile.parentElement));
  const wrapperDealerName = document.getElementById('basicDealerNameWrapper') || (dealerNameInput && (dealerNameInput.closest('div') || dealerNameInput.parentElement));

  function applyVisibility() {
    const val = (source.value || '').toLowerCase().trim();

    // 🎯 Auto-populate dealer name when dealer selects "Dealer" source
    if (val === 'dealer') {
      const user = getUserFromStorage();
      if (user && user.role === 'dealer' && dealerNameInput) {
        dealerNameInput.value = user.username;
        dealerNameInput.style.backgroundColor = '#f8fafc';
        dealerNameInput.style.color = '#6b7280';
        console.log(`🏷️ Auto-populated dealer name: ${user.username}`);
      }
    }

    if (val === 'others') {
      if (wrapperCase) wrapperCase.classList.remove('hidden');
      if (wrapperRef) wrapperRef.classList.remove('hidden');
      if (wrapperSelect) wrapperSelect.classList.add('hidden');
      if (wrapperDealerMobile) wrapperDealerMobile.classList.add('hidden');
      if (wrapperDealerName) wrapperDealerName.classList.add('hidden');
      if (caseDealer) caseDealer.required = true;
      if (ref) ref.required = true;
      if (dealerSelect) dealerSelect.required = false;
      if (dealerNameInput) dealerNameInput.required = false;
    } else if (val === 'dealer') {
      const user = getUserFromStorage();
      if (user && user.role === 'dealer') {
        // Dealer logged in - show dealer name field (auto-populated)
        if (wrapperDealerName) wrapperDealerName.classList.remove('hidden');
        if (wrapperSelect) wrapperSelect.classList.add('hidden');
        if (wrapperDealerMobile) wrapperDealerMobile.classList.add('hidden');
        if (wrapperCase) wrapperCase.classList.add('hidden');
        if (dealerNameInput) dealerNameInput.required = true;
        if (dealerSelect) dealerSelect.required = false;
        if (caseDealer) caseDealer.required = false;
      } else {
        // Non-dealer user - show dealer dropdown
        if (wrapperSelect) wrapperSelect.classList.remove('hidden');
        if (wrapperDealerMobile) wrapperDealerMobile.classList.remove('hidden');
        if (wrapperDealerName) wrapperDealerName.classList.add('hidden');
        if (wrapperCase) wrapperCase.classList.add('hidden');
        if (dealerSelect) dealerSelect.required = true;
        if (dealerNameInput) dealerNameInput.required = false;
        if (caseDealer) caseDealer.required = false;

        // Ensure dealer list is loaded/refreshed when switching Source to Dealer
        if (dealerSelect && dealerSelect.options.length <= 1) loadDealerOptions();
      }
      // Show Ref Name / Mob No for manual editing when dealer selected
      if (wrapperRef) wrapperRef.classList.remove('hidden');
      if (ref) ref.required = false;
    } else {
      if (wrapperCase) wrapperCase.classList.add('hidden');
      if (wrapperRef) wrapperRef.classList.add('hidden');
      if (wrapperSelect) wrapperSelect.classList.add('hidden');
      if (wrapperDealerMobile) wrapperDealerMobile.classList.add('hidden');
      if (wrapperDealerName) wrapperDealerName.classList.add('hidden');
      if (caseDealer) caseDealer.required = false;
      if (ref) ref.required = false;
      if (dealerSelect) dealerSelect.required = false;
      if (dealerNameInput) dealerNameInput.required = false;
    }
  }

  source.addEventListener('change', applyVisibility);
  // ensure initial state
  applyVisibility();
}

/* =========================
   ROLE-BASED FIELD VISIBILITY (DEALER ONLY)
========================= */

// Initialize role-based field visibility for dealers only
function initializeRoleBasedVisibility() {
  const user = getUserFromStorage();
  if (!user) return;

  // Only apply restrictions for dealers
  if (user.role === 'dealer') {
    // Add dealer mode class to body
    document.body.classList.add('dealer-mode');

    // Hide all dealer-hidden sections
    const hiddenSections = document.querySelectorAll('.dealer-hidden');
    hiddenSections.forEach(section => {
      section.style.display = 'none';
    });

    // Show only dealer-visible sections (they're already visible by default)
    const visibleSections = document.querySelectorAll('.dealer-visible');
    visibleSections.forEach(section => {
      section.style.display = 'block';
    });

    // Remove required attribute from hidden fields to prevent validation issues
    const hiddenFields = document.querySelectorAll('.dealer-hidden input[required], .dealer-hidden select[required], .dealer-hidden textarea[required]');
    hiddenFields.forEach(field => {
      field.removeAttribute('required');
      field.dataset.wasRequired = 'true'; // Mark as was required for later
    });

    // 🎯 Hide Source dropdown for dealers and auto-set to "Dealer"
    const sourceWrapper = document.getElementById('sourceWrapper');
    const source = document.getElementById('source');
    if (sourceWrapper && source) {
      sourceWrapper.style.display = 'none';
      source.value = 'Dealer'; // Auto-set source to "Dealer"
    }

    // 🎯 Show Dealer Name field and auto-populate
    const dealerNameWrapper = document.getElementById('basicDealerNameWrapper');
    const dealerNameInput = document.getElementById('basicDealerName');
    if (dealerNameWrapper && dealerNameInput) {
      dealerNameWrapper.classList.remove('hidden');
      dealerNameInput.value = user.username;
      dealerNameInput.style.backgroundColor = '#f8fafc';
      dealerNameInput.style.color = '#6b7280';
      dealerNameInput.required = true;
      console.log(`🏷️ Auto-populated dealer name for dealer: ${user.username}`);
    }

    // 🎯 Show Ref Name / Mob No field for dealers
    const refWrapper = document.getElementById('basicRefWrapper');
    const refInput = document.getElementById('basicRefNameMobile');
    if (refWrapper && refInput) {
      refWrapper.classList.remove('hidden');
      refInput.required = true;
    }

    // Hide all other dealer-related fields
    const caseDealerWrapper = document.getElementById('basicCaseDealerWrapper');
    const dealerSelectWrapper = document.getElementById('basicCaseDealerSelectWrapper');
    if (caseDealerWrapper) caseDealerWrapper.classList.add('hidden');
    if (dealerSelectWrapper) dealerSelectWrapper.classList.add('hidden');

    // Update form header for dealer
    updateFormHeaderForDealer();

    // Add submit button for dealer
    addDealerSubmitButton();
  }
  // For admin, manager, and employee - do nothing, show full form
}

// Get user from localStorage
function getUserFromStorage() {
  try {
    const rawUser = localStorage.getItem('user');
    return rawUser ? JSON.parse(rawUser) : null;
  } catch (error) {
    console.error('Error getting user from storage:', error);
    return null;
  }
}

// Update form header for dealer
function updateFormHeaderForDealer() {
  const headerTitle = document.querySelector('.form-header h1');
  const headerDescription = document.querySelector('.form-header p');

  if (headerTitle) {
    headerTitle.textContent = 'Used Car Loan Application - Dealer Portal';
  }

  if (headerDescription) {
    headerDescription.textContent = 'Fill in the basic information below. Our team will complete the remaining details.';
  }
}

// Add submit button for dealer
function addDealerSubmitButton() {
  const form = document.getElementById('leadForm');
  if (!form) return;

  // Check if dealer submit button already exists
  if (document.getElementById('dealerSubmitBtn')) return;

  const submitSection = document.createElement('div');
  submitSection.style.cssText = 'text-align: center; margin: 2rem 0; padding: 2rem; background: #f8fafc; border-radius: 12px; border: 2px dashed #d1d5db;';

  submitSection.innerHTML = `
    <p style="margin: 0 0 1rem 0; color: #6b7280; font-weight: 500;">
      📋 Once you submit this form, our team will review and complete the remaining information.
    </p>
    <button type="button" id="dealerSubmitBtn" class="btn btn-primary" style="background: #10b981; color: white; padding: 1rem 2rem; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
      Submit Application for Review
    </button>
  `;

  form.appendChild(submitSection);

  // Add click handler for dealer submit
  document.getElementById('dealerSubmitBtn').addEventListener('click', handleDealerSubmit);
}

// Handle dealer form submission
function handleDealerSubmit() {
  const form = document.getElementById('leadForm');
  if (!form) return;

  // Validate only visible fields
  const visibleRequiredFields = form.querySelectorAll('.dealer-visible [required], .dealer-visible input[required], .dealer-visible select[required], .dealer-visible textarea[required]');
  let isValid = true;
  let firstInvalidField = null;

  // Clear previous validation states
  visibleRequiredFields.forEach(field => {
    field.style.borderColor = '';
  });

  // Validate visible required fields
  visibleRequiredFields.forEach(field => {
    if (!field.value.trim()) {
      field.style.borderColor = '#ef4444';
      if (!firstInvalidField) firstInvalidField = field;
      isValid = false;
    }
  });

  if (!isValid) {
    alert('Please fill in all required fields before submitting.');
    if (firstInvalidField) {
      firstInvalidField.focus();
      firstInvalidField.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return;
  }

  // Show confirmation
  if (confirm('Are you sure you want to submit this application? Our team will review and complete the remaining details.')) {
    // Mark as dealer submitted
    markAsDealerSubmitted();

    // Submit to server with dealer assignment logic
    submitDealerForm();

    // Show success message
    showDealerSuccessMessage();
  }
}

// Submit dealer form to server
function submitDealerForm() {
  const form = document.getElementById('leadForm');
  if (!form) return;

  const user = getUserFromStorage();
  if (!user) {
    alert('User session not found. Please login again.');
    return;
  }

  // Collect all form data
  const formData = new FormData(form);
  const data = {};

  // Add all form fields
  for (let [key, value] of formData.entries()) {
    data[key] = value;
  }

  document.querySelectorAll("#vehicleInfoSection input, #vehicleInfoSection select, #vehicleInfoSection textarea")
    .forEach(field => {
      if (field.id) data[field.id] = field.value;
    });

  // 🎯 Ensure source is set to "Dealer" for dealer submissions
  data.source = 'Dealer';

  // Add user information
  data.userId = user.id;
  data.role = user.role;
  data.loanType = data.loanType || 'used-car-loan';
  data.loanStage = 'Lead';

  // Mark as dealer submitted
  data.dealerSubmitted = 'true';
  data.dealerSubmittedTime = new Date().toISOString();

  console.log('Submitting dealer lead:', data);

  // Submit to server
  fetch('/api/leads', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(data)
  })
    .then(response => response.json())
    .then(result => {
      if (result.success) {
        console.log('Dealer lead submitted successfully:', result.loanId);
        // Update loan ID if server generated a new one
        if (result.loanId && data.loanId !== result.loanId) {
          document.getElementById('loanId').value = result.loanId;
        }
      } else {
        console.error('Failed to submit dealer lead:', result.error);
        alert('Failed to submit application. Please try again.');
      }
    })
    .catch(error => {
      console.error('Error submitting dealer lead:', error);
      alert('Error submitting application. Please try again.');
    });
}

// Mark form as dealer submitted
function markAsDealerSubmitted() {
  const loanId = document.getElementById('loanId')?.value;
  if (loanId) {
    localStorage.setItem(`dealer_submitted_${loanId}`, 'true');
    localStorage.setItem(`dealer_submitted_time_${loanId}`, new Date().toISOString());
  }
}

// Show success message for dealer
function showDealerSuccessMessage() {
  const submitSection = document.getElementById('dealerSubmitBtn')?.parentElement;
  if (submitSection) {
    submitSection.innerHTML = `
      <div style="text-align: center; padding: 2rem;">
        <div style="font-size: 3rem; margin-bottom: 1rem;">✅</div>
        <h3 style="color: #10b981; margin: 0 0 0.5rem 0;">Application Submitted Successfully!</h3>
        <p style="color: #6b7280; margin: 0;">
          Your application has been submitted for review. Our team will complete the remaining details and contact you if needed.
        </p>
        <button type="button" onclick="window.location.href='/dashboard.html'" style="margin-top: 1rem; padding: 0.75rem 1.5rem; background: #3b82f6; color: white; border: none; border-radius: 6px; cursor: pointer;">
          Back to Dashboard
        </button>
      </div>
    `;
  }
}

/* =========================
   AUTOMATIC LOAN ID GENERATION
========================= */
function generateLoanId() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');

  // Get current counter from localStorage or start with 0
  const storageKey = `loanCounter_${year}${month}`;
  let counter = parseInt(localStorage.getItem(storageKey) || '0');

  // Generate loan ID: YYYYMM0001 format (don't increment yet)
  const loanId = `${year}${month}${String(counter + 1).padStart(4, '0')}`;

  return { loanId, storageKey, counter };
}

function incrementLoanCounter(storageKey, currentCounter) {
  // Only increment when form is actually submitted
  const newCounter = currentCounter + 1;
  localStorage.setItem(storageKey, newCounter.toString());
}

// Set loan ID and initialize form when page loads
document.addEventListener('DOMContentLoaded', function () {
  // Initialize role-based field visibility for dealers only
  initializeRoleBasedVisibility();

  // Initialize progress tracking
  updateProgress();

  // Initialize loan ID
  const loanIdField = document.getElementById('loanId');
  if (loanIdField && !loanId) {   // 👈 do NOT generate when editing
    const { loanId } = generateLoanId();
    loanIdField.value = loanId;

    loanIdField.readOnly = true;

    // Add visual indicator that it's auto-generated
    loanIdField.style.backgroundColor = '#f8fafc';
    loanIdField.style.color = '#6b7280';
    loanIdField.title = 'Auto-generated Loan ID - will be finalized on submission';
  }

  // Initialize date/time
  const dateTimeField = document.getElementById("dateTime");
  if (dateTimeField) {
    dateTimeField.value = new Date().toLocaleString();
  }

  // Add input event listeners for progress tracking
  const allInputs = document.querySelectorAll('input, select, textarea');
  allInputs.forEach(input => {
    input.addEventListener('input', updateProgress);
    input.addEventListener('change', updateProgress);
  });

  // Populate BT dropdowns
  populateBtDropdowns();

  // Initialize Bank / Finance dropdown and autocomplete
  initializeBankDropdown();

  // Add form validation
  const form = document.getElementById('leadForm');
  if (form) {
    form.addEventListener('submit', handleFormSubmit);
  }

  // Initialize basic field visibility based on Source selection
  try { toggleBasicFieldsBySource(); } catch (e) { /* ignore if elements missing */ }

  const dealerSelect = document.getElementById('basicCaseDealerSelect');
  const dealerMobile = document.getElementById('basicCaseDealerMobile');
  if (dealerSelect) {
    dealerSelect.addEventListener('change', syncDealerMobileFromSelection);
  }
  if (dealerMobile) {
    dealerMobile.addEventListener('input', () => {
      dealerMobile.value = dealerMobile.value.replace(/\D/g, '').slice(0, 10);
      syncDealerSelectionFromMobile();
    });
  }

  // Initialize Gender -> OHP Owner Relation filtering
  const genderSelect = document.getElementById('gender');
  if (genderSelect) {
    genderSelect.addEventListener('change', updateOhpRelationOptions);
  }
  try { updateOhpRelationOptions(); } catch (e) { /* ignore if elements missing */ }

  // 🎯 Load dealer options only if not in edit mode (edit mode loads them separately)
  if (!loanId) {
    const user = getUserFromStorage();
    const dealerOptionsLoaded = user?.role === 'dealer' ? Promise.resolve() : loadDealerOptions();
    dealerOptionsLoaded.then(() => {
      // Auto-populate dealer name on page load if dealer is logged in and source is "Dealer"
      const user = getUserFromStorage();
      const source = document.getElementById('source');
      const dealerNameInput = document.getElementById('basicDealerName');

      if (user && user.role === 'dealer' && source && source.value.toLowerCase() === 'dealer' && dealerNameInput) {
        dealerNameInput.value = user.username;
        dealerNameInput.style.backgroundColor = '#f8fafc';
        dealerNameInput.style.color = '#6b7280';
        console.log(`🏷️ Auto-populated dealer name: ${user.username}`);
      }
    }).catch(e => { /* ignore */ });
  }

  // Initialize EMI / IRR calculation display
  try { initEmiCalculator(); } catch (e) { /* ignore */ }

  // Datalist population helpers
  function initDatalistHelper(elem, listId) {
    if (!elem) return;
    const list = document.getElementById(listId);
    if (!list) return;

    elem.clearOptions = (placeholder) => {
      list.innerHTML = "";
      if (placeholder) {
        elem.placeholder = placeholder;
      }
    };
    
    elem.addOption = (val, text) => {
      const opt = document.createElement("option");
      opt.value = val;
      if (text) {
        opt.textContent = text;
      }
      list.appendChild(opt);
    };
  }

  // Initialize MFG dropdowns
  const mfgMonth = document.getElementById("mfgMonth");
  const mfgYear = document.getElementById("mfgYear");
  const vehicleAgeInput = document.getElementById("vehicleAge");

  initDatalistHelper(mfgMonth, "mfgMonthList");
  initDatalistHelper(mfgYear, "mfgYearList");
  initDatalistHelper(document.getElementById("osNo"), "osNoList");

  if (mfgMonth && mfgMonth.clearOptions) {
    mfgMonth.clearOptions("Select or type MFG Month");
    const monthNames = [
      "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
      "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
    ];
    monthNames.forEach((name, index) => {
      const monthNumber = String(index + 1).padStart(2, "0");
      mfgMonth.addOption(monthNumber, `${monthNumber} - ${name}`);
    });
  }

  if (mfgYear && mfgYear.clearOptions) {
    mfgYear.clearOptions("Select or type MFG Year");
    for (let y = 2010; y <= 2030; y++) {
      mfgYear.addOption(y, y);
    }
  }

  function updateVehicleAge() {
    if (!mfgMonth || !mfgYear || !vehicleAgeInput) return;
    const monthVal = Number(mfgMonth.value);
    const yearVal = Number(mfgYear.value);

    if (!monthVal || !yearVal) {
      vehicleAgeInput.value = "";
      return;
    }

    const currentDate = new Date();
    const currentYear = currentDate.getFullYear();
    const currentMonth = currentDate.getMonth() + 1;

    let years = currentYear - yearVal;
    let months = currentMonth - monthVal;

    if (months < 0) {
      years--;
      months += 12;
    }

    const totalMonths = (years * 12) + months;
    vehicleAgeInput.value = totalMonths + " months";
  }

  // Add event listeners for vehicle age calculation
  if (mfgMonth && mfgYear) {
    mfgMonth.addEventListener("change", updateVehicleAge);
    mfgYear.addEventListener("change", updateVehicleAge);
  }

  // ----------------- Make & Model Dynamic Options -----------------
  const VEHICLE_MAKE_BY_YEAR = {
    2012: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "DATSUN",
      "DC",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "SSANGYONG",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2013: [
      "ASHOK LEYLAND",
      "ASTON MARTIN",
      "AUDI",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "CHEVROLET",
      "DATSUN",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HINDUSTAN MOTORS",
      "HONDA",
      "HYUNDAI",
      "ICML",
      "JAGUAR",
      "KOENIGSEGG",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "PREMIER",
      "RENAULT",
      "ROLLS ROYCE",
      "SAN",
      "SKODA",
      "SSANGYONG",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2014: [
      "ASHOK LEYLAND",
      "ASTON MARTIN",
      "AUDI",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "CHEVROLET",
      "DATSUN",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HINDUSTAN MOTORS",
      "HONDA",
      "HYUNDAI",
      "ICML",
      "ISUZU",
      "JAGUAR",
      "KOENIGSEGG",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SAN",
      "SKODA",
      "SSANGYONG",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2015: [
      "ASHOK LEYLAND",
      "ASTON MARTIN",
      "AUDI",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "CHEVROLET",
      "DATSUN",
      "EICHER POLARIS",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HINDUSTAN MOTORS",
      "HONDA",
      "HYUNDAI",
      "ICML",
      "ISUZU",
      "JAGUAR",
      "KOENIGSEGG",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "POST",
      "PREMIER",
      "RENAULT",
      "ROLLS ROYCE",
      "SAN",
      "SKODA",
      "SSANGYONG",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2016: [
      "ASTON MARTIN",
      "AUDI",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "CHEVROLET",
      "DATSUN",
      "DC",
      "EICHER POLARIS",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "SSANGYONG",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2017: [
      "ASTON MARTIN",
      "AUDI",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "CHEVROLET",
      "DATSUN",
      "DC",
      "EICHER POLARIS",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "SSANGYONG",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2018: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "DATSUN",
      "DC",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2019: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "DATSUN",
      "DC",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2020: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BUGATTI",
      "DATSUN",
      "FERRARI",
      "FIAT",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2021: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "DATSUN",
      "FERRARI",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "MITSUBISHI",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2022: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BYD",
      "CITROEN",
      "DATSUN",
      "FERRARI",
      "FORCE MOTORS",
      "FORD",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MCLAREN",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "NISSAN",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2023: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BYD",
      "CITROEN",
      "DATSUN",
      "FERRARI",
      "FORCE MOTORS",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "LOTUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MCLAREN",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "NISSAN",
      "PMV",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2024: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BYD",
      "CITROEN",
      "FERRARI",
      "FORCE MOTORS",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "LOTUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MCLAREN",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "NISSAN",
      "PMV",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2025: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BYD",
      "CITROEN",
      "FERRARI",
      "FORCE MOTORS",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "LOTUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MCLAREN",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "NISSAN",
      "PMV",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TOYOTA",
      "VAYVE",
      "VOLKSWAGEN",
      "VOLVO"
    ],
    2026: [
      "ASTON MARTIN",
      "AUDI",
      "BAJAJ",
      "BENTLEY",
      "BMW",
      "BYD",
      "CITROEN",
      "FERRARI",
      "FORCE MOTORS",
      "HONDA",
      "HYUNDAI",
      "ISUZU",
      "JAGUAR",
      "JEEP",
      "KIA",
      "LAMBORGHINI",
      "LAND ROVER",
      "LEXUS",
      "LOTUS",
      "MAHINDRA",
      "MARUTI SUZUKI",
      "MASERATI",
      "MCLAREN",
      "MERCEDES BENZ",
      "MG",
      "MINI COOPER",
      "NISSAN",
      "PMV",
      "PORSCHE",
      "RENAULT",
      "ROLLS ROYCE",
      "SKODA",
      "TATA",
      "TESLA",
      "TOYOTA",
      "VAYVE",
      "VINFAST",
      "VOLKSWAGEN",
      "VOLVO"
    ]
  };

  const VEHICLE_CATALOG = {
    "ASTON MARTIN": [
      { name: "DB 11", startYear: 2021, endYear: 2030 },
      { name: "DB11", startYear: 2017, endYear: 2020, label: "DB11(2017-2020)" },
      { name: "DB12", startYear: 2023, endYear: 2030 },
      { name: "DBX", startYear: 2020, endYear: 2030 },
      { name: "V8 VANTAGE", startYear: 2020, endYear: 2030 },
      { name: "V8 VANTAGE", startYear: 2015, endYear: 2018, label: "V8 VANTAGE(2015-2018)" },
      { name: "VANQUISH", startYear: 2020, endYear: 2030 },
      { name: "VANQUISH", startYear: 2012, endYear: 2019, label: "VANQUISH(2012-2019)" },
      { name: "RAPIDE", startYear: 2017, endYear: 2020, label: "RAPIDE(2017-2020)" },
      { name: "V12 VANTAGE", startYear: 2015, endYear: 2019, label: "V12 VANTAGE(2015-2019)" }
    ],
    "AUDI": [
      { name: "A3", startYear: 2010, endYear: 2030 },
      { name: "A4", startYear: 2010, endYear: 2030 },
      { name: "A6", startYear: 2010, endYear: 2030 },
      { name: "Q3", startYear: 2012, endYear: 2030 },
      { name: "Q5", startYear: 2010, endYear: 2030 },
      { name: "Q7", startYear: 2010, endYear: 2030 }
    ],
    "BAJAJ": [
      { name: "RE", startYear: 2010, endYear: 2030 },
      { name: "QUTE", startYear: 2018, endYear: 2030 }
    ],
    "BENTLEY": [
      { name: "CONTINENTAL", startYear: 2010, endYear: 2030 },
      { name: "BENTAYGA", startYear: 2016, endYear: 2030 },
      { name: "FLYING SPUR", startYear: 2010, endYear: 2030 }
    ],
    "BMW": [
      { name: "3 SERIES", startYear: 2010, endYear: 2030 },
      { name: "5 SERIES", startYear: 2010, endYear: 2030 },
      { name: "7 SERIES", startYear: 2010, endYear: 2030 },
      { name: "X1", startYear: 2010, endYear: 2030 },
      { name: "X3", startYear: 2010, endYear: 2030 },
      { name: "X5", startYear: 2010, endYear: 2030 }
    ],
    "BUGATTI": [
      { name: "VEYRON", startYear: 2010, endYear: 2016 },
      { name: "CHIRON", startYear: 2016, endYear: 2030 }
    ],
    "DATSUN": [
      { name: "GO", startYear: 2014, endYear: 2022 },
      { name: "GO+", startYear: 2015, endYear: 2022 },
      { name: "REDI-GO", startYear: 2016, endYear: 2022 }
    ],
    "DC": [
      { name: "AVANTI", startYear: 2015, endYear: 2022 }
    ],
    "FERRARI": [
      { name: "488", startYear: 2015, endYear: 2020 },
      { name: "ROMA", startYear: 2020, endYear: 2030 },
      { name: "PORTOFINO", startYear: 2017, endYear: 2030 },
      { name: "SF90", startYear: 2019, endYear: 2030 }
    ],
    "FIAT": [
      { name: "PUNTO", startYear: 2010, endYear: 2020 },
      { name: "LINEA", startYear: 2010, endYear: 2020 },
      { name: "500", startYear: 2010, endYear: 2020 }
    ],
    "FORCE MOTORS": [
      { name: "GURKHA", startYear: 2013, endYear: 2030 },
      { name: "TRAX", startYear: 2010, endYear: 2030 }
    ],
    "FORD": [
      { name: "ECOSPORT", startYear: 2013, endYear: 2021 },
      { name: "FIGO", startYear: 2010, endYear: 2021 },
      { name: "ENDEAVOUR", startYear: 2010, endYear: 2021 }
    ],
    "HONDA": [
      { name: "CITY", startYear: 2010, endYear: 2030 },
      { name: "AMAZE", startYear: 2013, endYear: 2030 },
      { name: "CIVIC", startYear: 2010, endYear: 2030 },
      { name: "CR-V", startYear: 2010, endYear: 2030 }
    ],
    "HYUNDAI": [
      { name: "I10", startYear: 2010, endYear: 2030 },
      { name: "I20", startYear: 2010, endYear: 2030 },
      { name: "VERNA", startYear: 2010, endYear: 2030 },
      { name: "CRETA", startYear: 2015, endYear: 2030 },
      { name: "VENUE", startYear: 2019, endYear: 2030 },
      { name: "TUCSON", startYear: 2010, endYear: 2030 }
    ],
    "ISUZU": [
      { name: "D-MAX", startYear: 2012, endYear: 2030 },
      { name: "MU-X", startYear: 2013, endYear: 2030 }
    ],
    "JAGUAR": [
      { name: "XE", startYear: 2015, endYear: 2030 },
      { name: "XF", startYear: 2010, endYear: 2030 },
      { name: "F-PACE", startYear: 2016, endYear: 2030 },
      { name: "F-TYPE", startYear: 2013, endYear: 2030 }
    ],
    "JEEP": [
      { name: "COMPASS", startYear: 2017, endYear: 2030 },
      { name: "MERIDIAN", startYear: 2022, endYear: 2030 },
      { name: "WRANGLER", startYear: 2010, endYear: 2030 },
      { name: "CHEROKEE", startYear: 2010, endYear: 2030 }
    ],
    "LAMBORGHINI": [
      { name: "HURACAN", startYear: 2014, endYear: 2030 },
      { name: "AVENTADOR", startYear: 2011, endYear: 2022 },
      { name: "URUS", startYear: 2018, endYear: 2030 }
    ],
    "LAND ROVER": [
      { name: "DEFENDER", startYear: 2010, endYear: 2030 },
      { name: "DISCOVERY", startYear: 2010, endYear: 2030 },
      { name: "RANGE ROVER", startYear: 2010, endYear: 2030 },
      { name: "RANGE ROVER SPORT", startYear: 2010, endYear: 2030 },
      { name: "RANGE ROVER EVOQUE", startYear: 2011, endYear: 2030 }
    ],
    "LEXUS": [
      { name: "ES", startYear: 2010, endYear: 2030 },
      { name: "NX", startYear: 2014, endYear: 2030 },
      { name: "RX", startYear: 2010, endYear: 2030 },
      { name: "LX", startYear: 2010, endYear: 2030 }
    ],
    "MAHINDRA": [
      { name: "THAR", startYear: 2010, endYear: 2030 },
      { name: "SCORPIO", startYear: 2010, endYear: 2030 },
      { name: "XUV500", startYear: 2011, endYear: 2021 },
      { name: "XUV700", startYear: 2021, endYear: 2030 },
      { name: "BOLERO", startYear: 2010, endYear: 2030 }
    ],
    "MARUTI SUZUKI": [
      { name: "ALTO", startYear: 2010, endYear: 2030 },
      { name: "SWIFT", startYear: 2010, endYear: 2030 },
      { name: "DZIRE", startYear: 2010, endYear: 2030 },
      { name: "BALENO", startYear: 2015, endYear: 2030 },
      { name: "BREZZA", startYear: 2016, endYear: 2030 },
      { name: "ERTIGA", startYear: 2012, endYear: 2030 },
      { name: "WAGON R", startYear: 2010, endYear: 2030 }
    ],
    "MASERATI": [
      { name: "GHIBLI", startYear: 2013, endYear: 2030 },
      { name: "QUATTROPORTE", startYear: 2010, endYear: 2030 },
      { name: "LEVANTE", startYear: 2016, endYear: 2030 }
    ],
    "MERCEDES BENZ": [
      { name: "C-CLASS", startYear: 2010, endYear: 2030 },
      { name: "E-CLASS", startYear: 2010, endYear: 2030 },
      { name: "S-CLASS", startYear: 2010, endYear: 2030 },
      { name: "GLA", startYear: 2014, endYear: 2030 },
      { name: "GLC", startYear: 2015, endYear: 2030 },
      { name: "GLE", startYear: 2015, endYear: 2030 },
      { name: "GLS", startYear: 2016, endYear: 2030 }
    ],
    "MINI COOPER": [
      { name: "3-DOOR", startYear: 2010, endYear: 2030 },
      { name: "COUNTRYMAN", startYear: 2010, endYear: 2030 },
      { name: "CLUBMAN", startYear: 2015, endYear: 2030 }
    ],
    "MITSUBISHI": [
      { name: "LANCER", startYear: 2010, endYear: 2015 },
      { name: "PAJERO", startYear: 2010, endYear: 2021 },
      { name: "OUTLANDER", startYear: 2010, endYear: 2021 }
    ],
    "NISSAN": [
      { name: "MICRA", startYear: 2010, endYear: 2020 },
      { name: "SUNNY", startYear: 2011, endYear: 2020 },
      { name: "TERRANO", startYear: 2013, endYear: 2020 },
      { name: "MAGNITE", startYear: 2020, endYear: 2030 }
    ],
    "PORSCHE": [
      { name: "MACAN", startYear: 2014, endYear: 2030 },
      { name: "CAYENNE", startYear: 2010, endYear: 2030 },
      { name: "PANAMERA", startYear: 2010, endYear: 2030 },
      { name: "911", startYear: 2010, endYear: 2030 }
    ],
    "RENAULT": [
      { name: "KWID", startYear: 2015, endYear: 2030 },
      { name: "DUSTER", startYear: 2012, endYear: 2022 },
      { name: "TRIBER", startYear: 2019, endYear: 2030 }
    ],
    "ROLLS ROYCE": [
      { name: "GHOST", startYear: 2010, endYear: 2030 },
      { name: "WRAITH", startYear: 2013, endYear: 2030 },
      { name: "PHANTOM", startYear: 2010, endYear: 2030 },
      { name: "CULLINAN", startYear: 2018, endYear: 2030 }
    ],
    "SKODA": [
      { name: "OCTAVIA", startYear: 2010, endYear: 2030 },
      { name: "SUPERB", startYear: 2010, endYear: 2030 },
      { name: "RAPID", startYear: 2011, endYear: 2021 },
      { name: "SLAVIA", startYear: 2022, endYear: 2030 },
      { name: "KUSHAQ", startYear: 2021, endYear: 2030 }
    ],
    "SSANGYONG": [
      { name: "REXTON", startYear: 2012, endYear: 2018 }
    ],
    "TATA": [
      { name: "NANO", startYear: 2010, endYear: 2020 },
      { name: "TIAGO", startYear: 2016, endYear: 2030 },
      { name: "ALTROZ", startYear: 2020, endYear: 2030 },
      { name: "NEXON", startYear: 2017, endYear: 2030 },
      { name: "HARRIER", startYear: 2019, endYear: 2030 },
      { name: "SAFARI", startYear: 2010, endYear: 2030 }
    ],
    "TOYOTA": [
      { name: "FORTUNER", startYear: 2010, endYear: 2030 },
      { name: "INNOVA", startYear: 2010, endYear: 2030 },
      { name: "INNOVA CRYSTA", startYear: 2016, endYear: 2030 },
      { name: "CAMRY", startYear: 2010, endYear: 2030 },
      { name: "GLANZA", startYear: 2019, endYear: 2030 }
    ],
    "VOLKSWAGEN": [
      { name: "POLO", startYear: 2010, endYear: 2022 },
      { name: "VENTO", startYear: 2010, endYear: 2022 },
      { name: "VIRTUS", startYear: 2022, endYear: 2030 },
      { name: "TAIGUN", startYear: 2021, endYear: 2030 }
    ],
    "VOLVO": [
      { name: "S60", startYear: 2010, endYear: 2030 },
      { name: "S90", startYear: 2016, endYear: 2030 },
      { name: "XC40", startYear: 2017, endYear: 2030 },
      { name: "XC60", startYear: 2010, endYear: 2030 },
      { name: "XC90", startYear: 2010, endYear: 2030 }
    ]
  };

  const vehicleMake = document.getElementById("vehicleMake");
  const vehicleModel = document.getElementById("vehicleModel");
  const vehicleVariant = document.getElementById("vehicleVariant");

  initDatalistHelper(vehicleMake, "vehicleMakeList");
  initDatalistHelper(vehicleModel, "vehicleModelList");
  initDatalistHelper(vehicleVariant, "vehicleVariantList");

  async function populateVehicleMakes(selectedMake = "", selectedModel = "", selectedVariant = "") {
    if (!vehicleMake) return;

    const yearValue = mfgYear?.value;
    const monthValue = mfgMonth?.value ? Number(mfgMonth.value) : "";

    if (!yearValue || !monthValue) {
      if (vehicleMake.clearOptions) vehicleMake.clearOptions("Select Make");
      vehicleMake.disabled = true;
      if (vehicleModel && vehicleModel.clearOptions) {
        vehicleModel.clearOptions("Select Model");
        vehicleModel.disabled = true;
      }
      if (vehicleVariant && vehicleVariant.clearOptions) {
        vehicleVariant.clearOptions("Select Variant");
        vehicleVariant.disabled = true;
      }
      return;
    }

    vehicleMake.disabled = true;
    if (vehicleMake.clearOptions) vehicleMake.clearOptions("Loading Makes...");

    try {
      const res = await fetch(`/api/ibb/makes?year=${yearValue}&month=${monthValue}`);
      const data = await res.json();

      if (vehicleMake.clearOptions) vehicleMake.clearOptions("Select Make");
      if (data.success && data.makes) {
        data.makes.forEach((make) => {
          if (vehicleMake.addOption) vehicleMake.addOption(make);
        });
        vehicleMake.disabled = false;

        if (selectedMake && data.makes.includes(selectedMake)) {
          vehicleMake.value = selectedMake;
          await window.updateModelOptions(selectedModel, selectedVariant);
        } else {
          vehicleMake.value = "";
          if (vehicleModel && vehicleModel.clearOptions) {
            vehicleModel.clearOptions("Select Model");
            vehicleModel.disabled = true;
          }
          if (vehicleVariant && vehicleVariant.clearOptions) {
            vehicleVariant.clearOptions("Select Variant");
            vehicleVariant.disabled = true;
          }
        }
      } else {
        if (vehicleMake.clearOptions) vehicleMake.clearOptions("Failed to load makes");
      }
    } catch (e) {
      console.error("Error loading makes:", e);
      if (vehicleMake.clearOptions) vehicleMake.clearOptions("Error loading makes");
    }
  }

  window.updateModelOptions = async function (selectedModel = "", selectedVariant = "") {
    if (!vehicleMake || !vehicleModel || !mfgYear || !mfgMonth) return;

    const makeVal = vehicleMake.value;
    const yearVal = mfgYear.value;
    const monthVal = mfgMonth.value ? Number(mfgMonth.value) : "";

    if (vehicleModel.clearOptions) vehicleModel.clearOptions("Select Model");
    vehicleModel.disabled = true;
    if (vehicleVariant && vehicleVariant.clearOptions) {
      vehicleVariant.clearOptions("Select Variant");
      vehicleVariant.disabled = true;
    }

    if (!makeVal || !yearVal || !monthVal) {
      return;
    }

    if (vehicleModel.clearOptions) vehicleModel.clearOptions("Loading Models...");

    try {
      const res = await fetch(`/api/ibb/models?year=${yearVal}&month=${monthVal}&make=${encodeURIComponent(makeVal)}`);
      const data = await res.json();

      if (vehicleModel.clearOptions) vehicleModel.clearOptions("Select Model");
      if (data.success && data.models) {
        data.models.forEach(model => {
          if (vehicleModel.addOption) vehicleModel.addOption(model);
        });
        vehicleModel.disabled = false;

        if (selectedModel && data.models.includes(selectedModel)) {
          vehicleModel.value = selectedModel;
          await window.updateVariantOptions(selectedVariant);
        } else {
          vehicleModel.value = "";
          if (vehicleVariant && vehicleVariant.clearOptions) {
            vehicleVariant.clearOptions("Select Variant");
            vehicleVariant.disabled = true;
          }
        }
      } else {
        if (vehicleModel.clearOptions) vehicleModel.clearOptions("Failed to load models");
      }
    } catch (e) {
      console.error("Error loading models:", e);
      if (vehicleModel.clearOptions) vehicleModel.clearOptions("Error loading models");
    }
  };

  window.updateVariantOptions = async function (selectedVariant = "") {
    if (!vehicleMake || !vehicleModel || !vehicleVariant || !mfgYear || !mfgMonth) return;

    const makeVal = vehicleMake.value;
    const modelVal = vehicleModel.value;
    const yearVal = mfgYear.value;
    const monthVal = mfgMonth.value ? Number(mfgMonth.value) : "";

    if (vehicleVariant.clearOptions) vehicleVariant.clearOptions("Select Variant");
    vehicleVariant.disabled = true;

    if (!makeVal || !modelVal || !yearVal || !monthVal) {
      return;
    }

    if (vehicleVariant.clearOptions) vehicleVariant.clearOptions("Loading Variants...");

    try {
      const res = await fetch(`/api/ibb/variants?year=${yearVal}&month=${monthVal}&make=${encodeURIComponent(makeVal)}&model=${encodeURIComponent(modelVal)}`);
      const data = await res.json();

      if (vehicleVariant.clearOptions) vehicleVariant.clearOptions("Select Variant");
      if (data.success && data.variants) {
        data.variants.forEach(variant => {
          if (vehicleVariant.addOption) vehicleVariant.addOption(variant);
        });
        vehicleVariant.disabled = false;

        if (selectedVariant && data.variants.includes(selectedVariant)) {
          vehicleVariant.value = selectedVariant;
        } else {
          vehicleVariant.value = "";
        }
      } else {
        if (vehicleVariant.clearOptions) vehicleVariant.clearOptions("Failed to load variants");
      }
    } catch (e) {
      console.error("Error loading variants:", e);
      if (vehicleVariant.clearOptions) vehicleVariant.clearOptions("Error loading variants");
    }
  };

  const vehicleColor = document.getElementById("vehicleColor");
  initDatalistHelper(vehicleColor, "vehicleColorList");

  async function populateVehicleColors(selectedColor = "") {
    if (!vehicleColor) return;
    if (vehicleColor.clearOptions) vehicleColor.clearOptions("Loading Colors...");
    try {
      const res = await fetch("/api/ibb/colors");
      const data = await res.json();
      if (vehicleColor.clearOptions) vehicleColor.clearOptions("Select Color");
      if (data.success && data.colors) {
        data.colors.forEach(col => {
          if (vehicleColor.addOption) vehicleColor.addOption(col);
        });
        if (selectedColor && data.colors.includes(selectedColor)) {
          vehicleColor.value = selectedColor;
        }
      } else {
        if (vehicleColor.clearOptions) vehicleColor.clearOptions("Failed to load colors");
      }
    } catch (e) {
      console.error("Error loading colors:", e);
      if (vehicleColor.clearOptions) vehicleColor.clearOptions("Error loading colors");
    }
  }

  const vehicleLocation = document.getElementById("vehicleLocation");
  initDatalistHelper(vehicleLocation, "vehicleLocationList");

  async function populateVehicleLocations(selectedLocation = "") {
    if (!vehicleLocation) return;
    if (vehicleLocation.clearOptions) vehicleLocation.clearOptions("Loading Locations...");
    try {
      const res = await fetch("/api/ibb/cities");
      const data = await res.json();
      if (vehicleLocation.clearOptions) vehicleLocation.clearOptions("Select Location");
      if (data.success && data.cities) {
        data.cities.forEach(loc => {
          if (vehicleLocation.addOption) vehicleLocation.addOption(loc);
        });
        if (selectedLocation && data.cities.includes(selectedLocation)) {
          vehicleLocation.value = selectedLocation;
        }
      } else {
        if (vehicleLocation.clearOptions) vehicleLocation.clearOptions("Failed to load locations");
      }
    } catch (e) {
      console.error("Error loading locations:", e);
      if (vehicleLocation.clearOptions) vehicleLocation.clearOptions("Error loading locations");
    }
  }

  const vehicleInfoSection = document.getElementById("vehicleInfoSection");
  const vehicleInfoLockButton = document.getElementById("vehicleInfoLockButton");
  const vehicleInfoLockStatus = document.getElementById("vehicleInfoLockStatus");

  if (vehicleInfoSection && vehicleInfoLockButton) {
    const controls = Array.from(
      vehicleInfoSection.querySelectorAll("input, select, textarea, button")
    ).filter(control => control !== vehicleInfoLockButton && control.type !== "hidden");
    const originalDisabledState = new Map();

    vehicleInfoLockButton.addEventListener("click", () => {
      const isLocked = vehicleInfoLockButton.getAttribute("aria-pressed") === "true";
      if (!isLocked) {
        const incompleteField = Array.from(vehicleInfoSection.querySelectorAll("[required]"))
          .find(field => !field.disabled && !field.closest(".hidden") && !field.checkValidity());
        if (incompleteField) {
          incompleteField.reportValidity();
          return;
        }

        controls.forEach(control => {
          originalDisabledState.set(control, control.disabled);
          control.disabled = true;
        });
        vehicleInfoLockButton.textContent = "✏️ Edit";
        vehicleInfoLockButton.title = "Edit vehicle information";
        vehicleInfoLockButton.setAttribute("aria-pressed", "true");
        if (vehicleInfoLockStatus) vehicleInfoLockStatus.style.display = "block";
      } else {
        controls.forEach(control => {
          if (originalDisabledState.has(control)) {
            control.disabled = originalDisabledState.get(control);
          }
        });
        originalDisabledState.clear();
        vehicleInfoLockButton.textContent = "🔒 Lock";
        vehicleInfoLockButton.title = "Lock vehicle information";
        vehicleInfoLockButton.setAttribute("aria-pressed", "false");
        if (vehicleInfoLockStatus) vehicleInfoLockStatus.style.display = "none";
      }
    });
  }

  const btnCheckIbbPrice = document.getElementById("btnCheckIbbPrice");
  const ibbValuationModal = document.getElementById("ibbValuationModal");
  const btnCloseValuation = document.getElementById("btnCloseValuation");

  if (btnCheckIbbPrice && ibbValuationModal) {
    btnCheckIbbPrice.addEventListener("click", async () => {
      const year = mfgYear?.value;
      const month = mfgMonth?.value ? Number(mfgMonth.value) : "";
      const make = vehicleMake?.value;
      const model = vehicleModel?.value;
      const variant = vehicleVariant?.value;
      const color = vehicleColor?.value;
      const kms = document.getElementById("kilometreReading")?.value;
      const ownerSelect = document.getElementById("osNo");
      const location = document.getElementById("vehicleLocation")?.value;

      let ownerVal = "";
      if (ownerSelect) {
        const rawOwner = ownerSelect.value;
        if (rawOwner && rawOwner !== "None") {
          ownerVal = rawOwner;
        }
      }

      if (!year || !month || !make || !model || !variant || !color || !kms || !ownerVal || !location) {
        alert("Please fill all required fields before checking price: Year, Month, Make, Model, Variant, Color, Odometer (KMS), Owner Serial Number, and Vehicle Location.");
        return;
      }

      const originalText = btnCheckIbbPrice.innerHTML;
      btnCheckIbbPrice.disabled = true;
      btnCheckIbbPrice.innerHTML = "⏳ Calculating Valuation...";

      try {
        const url = `/api/ibb/price?year=${year}&month=${month}&make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&variant=${encodeURIComponent(variant)}&color=${encodeURIComponent(color)}&kms=${kms}&owner=${ownerVal}&location=${encodeURIComponent(location)}`;
        const res = await fetch(url);
        const data = await res.json();

        if (data.success && data.valuation) {
          const val = data.valuation;
          const cats = ["tradeIn", "private", "retail", "cpo"];
          const conditions = ["fair", "market", "best"];

          cats.forEach(cat => {
            conditions.forEach(cond => {
              const elId = `price-${cat}-${cond}`;
              const el = document.getElementById(elId);
              if (el) {
                const price = val[cat] ? val[cat][cond] : null;
                el.textContent = price ? `₹ ${price.toLocaleString("en-IN")}` : "N/A";
              }
            });
          });

          ibbValuationModal.classList.remove("hidden");
        } else {
          alert("Failed to calculate price: " + (data.error || "Unknown error"));
        }
      } catch (err) {
        console.error("Valuation pricing error:", err);
        alert("Error checking IBB price. Please try again.");
      } finally {
        btnCheckIbbPrice.disabled = false;
        btnCheckIbbPrice.innerHTML = originalText;
      }
    });
  }

  if (btnCloseValuation && ibbValuationModal) {
    btnCloseValuation.addEventListener("click", () => {
      ibbValuationModal.classList.add("hidden");
    });

    ibbValuationModal.addEventListener("click", (e) => {
      if (e.target === ibbValuationModal) {
        ibbValuationModal.classList.add("hidden");
      }
    });
  }

  const tabBtns = document.querySelectorAll(".ibb-tab-btn");
  tabBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      tabBtns.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");

      const tabName = btn.getAttribute("data-tab");
      const contents = document.querySelectorAll(".ibb-tab-content");
      contents.forEach(c => c.classList.remove("active"));

      const targetPane = document.getElementById(`pane-${tabName}`);
      if (targetPane) {
        targetPane.classList.add("active");
      }
    });
  });

  // ── Click a price card → auto-fill Valuation Price field ──
  const priceCards = document.querySelectorAll(".ibb-price-card");
  priceCards.forEach(card => {
    card.style.cursor = "pointer";
    card.title = "Click to use this price as Valuation Price";

    card.addEventListener("click", () => {
      const priceEl = card.querySelector(".price-value");
      if (!priceEl) return;

      // Strip ₹, commas, spaces → get raw number
      const rawText = priceEl.textContent.replace(/[₹,\s]/g, "").trim();
      const numericValue = parseInt(rawText, 10);

      if (!rawText || isNaN(numericValue) || numericValue === 0) {
        alert("No valid price available to fill.");
        return;
      }

      // Fill the Valuation Price field
      const valuationPriceInput = document.getElementById("valuationPrice");
      if (valuationPriceInput) {
        valuationPriceInput.value = numericValue;

        // Close the modal
        if (ibbValuationModal) ibbValuationModal.classList.add("hidden");

        // Flash green highlight on the field for feedback
        valuationPriceInput.style.transition = "box-shadow 0.3s, background 0.3s";
        valuationPriceInput.style.background = "#d1fae5";
        valuationPriceInput.style.boxShadow = "0 0 0 3px #10b981";
        setTimeout(() => {
          valuationPriceInput.style.background = "";
          valuationPriceInput.style.boxShadow = "";
        }, 1800);

        // Scroll smoothly to the field
        valuationPriceInput.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  });

  if (vehicleMake && vehicleModel && vehicleVariant && mfgYear && mfgMonth) {
    vehicleMake.addEventListener("change", () => window.updateModelOptions());
    vehicleModel.addEventListener("change", () => window.updateVariantOptions());

    mfgYear.addEventListener("change", () => {
      populateVehicleMakes(vehicleMake.value, vehicleModel.value, vehicleVariant.value);
    });
    mfgMonth.addEventListener("change", () => {
      populateVehicleMakes(vehicleMake.value, vehicleModel.value, vehicleVariant.value);
    });

    populateVehicleMakes();
    populateVehicleColors();
    populateVehicleLocations();
  }

  // Initialize input validations
  enforceUppercase();
  enforceAlphabetsOnly();
  enforceNumbersOnly();

  // ── CHECK POLICY FEATURE ────────────────────────────────────────
  const btnCheckPolicy = document.getElementById("btnCheckPolicy");
  const policyMatchResults = document.getElementById("policyMatchResults");

  if (btnCheckPolicy && policyMatchResults) {
    btnCheckPolicy.addEventListener("click", async () => {
      // --- 1. Gather form data ---
      const loanAmount = parseFloat(document.getElementById("loanAmount")?.value) || 0;
      const loanTenure = parseInt(document.getElementById("loanTenure")?.value) || 0;
      const btTenure = parseInt(document.getElementById("btTenure")?.value) || 0;
      const cibilScore = parseInt(document.getElementById("cibilScore")?.value) || 0;
      const loanNature = (document.getElementById("loanNature")?.value || "").toLowerCase();
      const osNoRaw = (document.getElementById("osNo")?.value || "").trim();
      const osNoNum = osNoRaw === "" || osNoRaw.toLowerCase() === "none" ? 0 : parseInt(osNoRaw) || 0;
      const vehicleAgeRaw = (document.getElementById("vehicleAge")?.value || "").trim();
      const vehicleAgeMonths = vehicleAgeRaw ? parseInt(vehicleAgeRaw, 10) : null;

      // Age from DOB
      let applicantAge = 0;
      const dobInput = document.getElementById("applicantDob");
      if (dobInput && dobInput.value) {
        const dob = new Date(dobInput.value);
        const today = new Date();
        applicantAge = today.getFullYear() - dob.getFullYear();
        const m = today.getMonth() - dob.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) applicantAge--;
      }

      // Product type mapping
      const productTypeMap = {
        "sale & purchase": "repurchase",
        "repurchase": "repurchase",
        "refinance": "refinance",
        "bt topup": "bt topup",
        "internal topup": "bt topup",
        "refinance hp": "refinance",
        "refinance without hp": "refinance",
        "int bt": "bt topup"
      };
      const applicantProductType = productTypeMap[loanNature] || "used car loan";

      // --- 2. UI feedback while loading ---
      btnCheckPolicy.disabled = true;
      btnCheckPolicy.innerHTML = "⏳ Checking...";
      policyMatchResults.style.display = "block";
      policyMatchResults.innerHTML = `<div style="text-align:center;padding:1.5rem;color:#6b7280;font-size:0.9rem;">⏳ Fetching and matching policies...</div>`;

      try {
        const res = await fetch("/api/policies/all");
        const data = await res.json();

        if (!data.success || !data.policies || data.policies.length === 0) {
          policyMatchResults.innerHTML = `<div style="text-align:center;padding:2rem;color:#9ca3af;border:1.5px dashed #e5e7eb;border-radius:12px;">
            <div style="font-size:2rem;margin-bottom:0.5rem;">📭</div>
            <p style="font-weight:600;color:#374151;">No policies found</p>
            <p style="font-size:0.82rem;">Please add policies in 📋 Policy Management first.</p>
          </div>`;
          return;
        }

        // --- 3. Score each policy ---
        const WEIGHTS = {
          loanAmt: 20,
          tenure: 15,
          vehicleAge: 5,
          cibil: 20,
          age: 15,
          productType: 10,
          osNo: 5
        };
        const maxScore = Object.values(WEIGHTS).reduce((total, weight) => total + weight, 0);

        const scored = data.policies.map(policy => {
          const scores = {};
          const reasons = [];
          const isBtTopup = loanNature === "bt topup";
          const requestedTenure = isBtTopup ? btTenure : loanTenure;
          const maxTenure = isBtTopup && policy.bt_tenure != null
            ? Number(policy.bt_tenure)
            : Number(policy.tenure);
          const tenureLabel = isBtTopup ? "BT Tenure" : "Tenure";

          // Loan Amount: applicant asks for loanAmount, policy allows up to loan_amt
          if (loanAmount > 0 && policy.loan_amt > 0) {
            if (loanAmount <= policy.loan_amt) {
              scores.loanAmt = WEIGHTS.loanAmt;
              reasons.push(`✅ Loan ₹${(loanAmount/100000).toFixed(1)}L within limit ₹${(policy.loan_amt/100000).toFixed(1)}L`);
            } else {
              scores.loanAmt = 0;
              reasons.push(`❌ Loan ₹${(loanAmount/100000).toFixed(1)}L exceeds limit ₹${(policy.loan_amt/100000).toFixed(1)}L`);
            }
          } else {
            scores.loanAmt = WEIGHTS.loanAmt * 0.5; // partial if not filled
          }

          // Compare the BT-specific tenure for top-up policies, otherwise the standard tenure.
          if (requestedTenure > 0 && maxTenure > 0) {
            if (requestedTenure <= maxTenure) {
              scores.tenure = WEIGHTS.tenure;
              reasons.push(`✅ ${tenureLabel} ${requestedTenure}m within ${maxTenure}m`);
            } else {
              scores.tenure = 0;
              reasons.push(`❌ ${tenureLabel} ${requestedTenure}m exceeds ${maxTenure}m`);
            }
          } else {
            scores.tenure = WEIGHTS.tenure * 0.5;
          }

          // Vehicle age in months must not exceed the policy limit when one is set.
          if (policy.vehicle_age_months == null || policy.vehicle_age_months === "") {
            scores.vehicleAge = WEIGHTS.vehicleAge;
          } else if (vehicleAgeMonths !== null && Number.isFinite(vehicleAgeMonths)) {
            if (vehicleAgeMonths <= Number(policy.vehicle_age_months)) {
              scores.vehicleAge = WEIGHTS.vehicleAge;
              reasons.push(`✅ Vehicle age ${vehicleAgeMonths} months within ${policy.vehicle_age_months} months`);
            } else {
              scores.vehicleAge = 0;
              reasons.push(`❌ Vehicle age ${vehicleAgeMonths} months exceeds ${policy.vehicle_age_months} months`);
            }
          } else {
            scores.vehicleAge = WEIGHTS.vehicleAge * 0.5;
          }

          // CIBIL: applicant score >= policy minimum
          if (cibilScore > 0 && policy.cibil > 0) {
            if (cibilScore >= policy.cibil) {
              scores.cibil = WEIGHTS.cibil;
              reasons.push(`✅ CIBIL ${cibilScore} ≥ min ${policy.cibil}`);
            } else {
              scores.cibil = 0;
              reasons.push(`❌ CIBIL ${cibilScore} < min ${policy.cibil}`);
            }
          } else {
            scores.cibil = WEIGHTS.cibil * 0.5;
          }

          // Age: within min_age and max_age
          if (applicantAge > 0 && policy.min_age > 0 && policy.max_age > 0) {
            if (applicantAge >= policy.min_age && applicantAge <= policy.max_age) {
              scores.age = WEIGHTS.age;
              reasons.push(`✅ Age ${applicantAge} within ${policy.min_age}–${policy.max_age}`);
            } else {
              scores.age = 0;
              reasons.push(`❌ Age ${applicantAge} outside ${policy.min_age}–${policy.max_age}`);
            }
          } else {
            scores.age = WEIGHTS.age * 0.5;
          }

          // Product type: broad match
          const policyType = (policy.product_type || "").toLowerCase();
          if (policyType.includes(applicantProductType) || applicantProductType.includes(policyType) || policyType.includes("used car")) {
            scores.productType = WEIGHTS.productType;
          } else {
            scores.productType = 0;
            reasons.push(`❌ Product type mismatch: "${policy.product_type}"`);
          }

          // Use the explicit policy owner-count limit; fall back to legacy OHP limits.
          const policyOsNo = String(policy.os_no || "").trim();
          if (policyOsNo) {
            const policyOsNoNum = policyOsNo.toLowerCase() === "none"
              ? 0
              : parseInt(policyOsNo, 10);
            if (osNoRaw === "" || osNoNum <= policyOsNoNum) {
              scores.osNo = WEIGHTS.osNo;
            } else {
              scores.osNo = 0;
              reasons.push(`❌ O.S. No ${osNoRaw} exceeds policy limit ${policyOsNo}`);
            }
          } else {
            const policyOhp = (policy.ohp || "").replace(/[^0-9]/g, "");
            const policyOhpNum = policyOhp ? parseInt(policyOhp) : 99;
            if (osNoNum === 0 || policyOhpNum === 0 || osNoNum <= policyOhpNum) {
              scores.osNo = WEIGHTS.osNo;
            } else {
              scores.osNo = 0;
              reasons.push(`❌ O.S. No ${osNoNum} exceeds policy OHP ${policy.ohp}`);
            }
          }

          const totalScore = Math.round(
            Object.values(scores).reduce((a, b) => a + b, 0) * 100 / maxScore
          );

          return { policy, totalScore, reasons };
        });

        // Sort by match % descending, filter out 0%
        const sorted = scored
          .filter(s => s.totalScore > 0)
          .sort((a, b) => b.totalScore - a.totalScore);

        if (sorted.length === 0) {
          policyMatchResults.innerHTML = `<div style="text-align:center;padding:2rem;color:#9ca3af;border:1.5px dashed #e5e7eb;border-radius:12px;">
            <div style="font-size:2rem;margin-bottom:0.5rem;">😞</div>
            <p style="font-weight:600;color:#374151;">No matching policies found</p>
            <p style="font-size:0.82rem;">Try filling in more details like Loan Amount, CIBIL score, and Date of Birth.</p>
          </div>`;
          return;
        }

        // --- 4. Render result cards ---
        const getScoreColor = (pct) => {
          if (pct >= 70) return { bg: "linear-gradient(135deg,#d1fae5,#a7f3d0)", text: "#065f46", border: "#10b981" };
          if (pct >= 40) return { bg: "linear-gradient(135deg,#fef3c7,#fde68a)", text: "#92400e", border: "#f59e0b" };
          return { bg: "linear-gradient(135deg,#fee2e2,#fecaca)", text: "#991b1b", border: "#ef4444" };
        };

        const topScore = sorted[0].totalScore;

        const escHtml = window.escapeHtml || (v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c])));
        const html = `
          <div style="margin-bottom:0.75rem;display:flex;align-items:center;justify-content:space-between;">
            <p style="font-weight:600;color:#374151;font-size:0.95rem;">Found ${sorted.length} matching polic${sorted.length === 1 ? "y" : "ies"}</p>
            <span style="font-size:0.78rem;color:#6b7280;">Click a card to highlight it as your selection</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:0.85rem;" id="policyCardList">
            ${sorted.map((s, idx) => {
              const p = s.policy;
              const pct = s.totalScore;
              const colors = getScoreColor(pct);
              const isTop = idx === 0;
              return `
                <div class="policy-match-card" data-bank-name="${escHtml(p.bank_name)}" data-idx="${idx}"
                  style="border:1.5px solid ${colors.border}; border-radius:12px; padding:1rem 1.2rem; background:#fff; cursor:pointer; transition:all 0.2s; position:relative; box-shadow: ${isTop ? "0 4px 16px rgba(0,0,0,0.1)" : "0 1px 4px rgba(0,0,0,0.06)"};"
                  onmouseenter="this.style.transform='translateY(-2px)';this.style.boxShadow='0 8px 24px rgba(0,0,0,0.12)'"
                  onmouseleave="this.style.transform='';this.style.boxShadow='${isTop ? "0 4px 16px rgba(0,0,0,0.1)" : "0 1px 4px rgba(0,0,0,0.06)"}'">

                  ${isTop ? `<div style="position:absolute;top:-10px;right:14px;background:#7c3aed;color:white;font-size:0.7rem;font-weight:700;padding:2px 10px;border-radius:20px;">🏆 Best Match</div>` : ""}

                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;flex-wrap:wrap;">
                    <div style="flex:1;min-width:160px;">
                      <p style="font-size:0.95rem;font-weight:700;color:#1e293b;margin:0;">${escHtml(p.bank_name)}</p>
                      <p style="font-size:0.82rem;color:#475569;margin:2px 0 0;">${escHtml(p.scheme_name)} <span style="color:#94a3b8;">•</span> ${escHtml(p.product_type)}</p>
                    </div>
                    <div style="background:${colors.bg};border:1px solid ${colors.border};border-radius:50px;padding:4px 14px;display:flex;align-items:center;gap:4px;white-space:nowrap;">
                      <span style="font-size:1.1rem;font-weight:800;color:${colors.text};">${pct}%</span>
                      <span style="font-size:0.72rem;font-weight:600;color:${colors.text};">match</span>
                    </div>
                  </div>

                  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:0.5rem;margin-top:0.75rem;">
                    ${p.loan_amt ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">MAX LOAN</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">₹${(Number(p.loan_amt)/100000).toFixed(1)}L</div></div>` : ""}
                    ${p.tenure ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">MAX TENURE</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">${escHtml(p.tenure)} months</div></div>` : ""}
                    ${p.cibil ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">MIN CIBIL</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">${escHtml(p.cibil)}</div></div>` : ""}
                    ${p.min_age && p.max_age ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">AGE RANGE</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">${escHtml(p.min_age)}–${escHtml(p.max_age)} yrs</div></div>` : ""}
                    ${p.ltv ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">LTV</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">${escHtml(p.ltv)}%</div></div>` : ""}
                    ${p.applicant ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">APPLICANT</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">${escHtml(p.applicant)}</div></div>` : ""}
                    ${p.ohp ? `<div style="background:#f8fafc;border-radius:8px;padding:6px 10px;"><div style="font-size:0.68rem;color:#94a3b8;font-weight:600;">OHP</div><div style="font-size:0.85rem;font-weight:700;color:#1e293b;">${escHtml(p.ohp)}</div></div>` : ""}
                  </div>

                  <details style="margin-top:0.65rem;">
                    <summary style="font-size:0.78rem;color:#7c3aed;cursor:pointer;font-weight:600;">View match details</summary>
                    <ul style="margin:0.5rem 0 0;padding-left:1.1rem;display:flex;flex-direction:column;gap:3px;">
                      ${s.reasons.map(r => `<li style="font-size:0.78rem;color:#374151;">${escHtml(r)}</li>`).join("")}
                    </ul>
                  </details>
                </div>`;
            }).join("")}
          </div>`;

        policyMatchResults.innerHTML = html;

        // --- 5. Card click = highlight as selected ---
        policyMatchResults.querySelectorAll(".policy-match-card").forEach(card => {
          card.addEventListener("click", () => {
            // Deselect all
            policyMatchResults.querySelectorAll(".policy-match-card").forEach(c => {
              c.style.outline = "";
              c.style.background = "#fff";
            });
            // Highlight selected
            card.style.outline = "3px solid #7c3aed";
            card.style.background = "#faf5ff";

            // Flash a note
            const bankName = card.dataset.bankName;
            let note = policyMatchResults.querySelector("#policySelectedNote");
            if (!note) {
              note = document.createElement("div");
              note.id = "policySelectedNote";
              note.style.cssText = "margin-top:0.75rem;padding:0.6rem 1rem;background:#f5f3ff;border:1.5px solid #7c3aed;border-radius:8px;font-size:0.85rem;color:#5b21b6;font-weight:600;text-align:center;";
              policyMatchResults.appendChild(note);
            }
            note.textContent = `✅ Selected: ${bankName}`;
          });
        });

      } catch (err) {
        console.error("Check Policy error:", err);
        policyMatchResults.innerHTML = `<div style="text-align:center;padding:1.5rem;color:#ef4444;font-size:0.9rem;">❌ Failed to load policies. Make sure the server is running.</div>`;
      } finally {
        btnCheckPolicy.disabled = false;
        btnCheckPolicy.innerHTML = "📋 Check Policy";
      }
    });
  }
  // ── END CHECK POLICY ────────────────────────────────────────────
});


// Populate BT dropdowns
function populateBtDropdowns() {
  // Populate BT Bank/Finance dropdown (same as Bank/Finance Information)
  const btBankFinanceSelect = document.getElementById('btBankFinance');
  if (btBankFinanceSelect) {
    // Copy options from the main bankFinance dropdown
    const bankFinanceSelect = document.getElementById('bankFinance');
    if (bankFinanceSelect) {
      btBankFinanceSelect.innerHTML = ''; // Clear first to avoid duplicates
      Array.from(bankFinanceSelect.options).forEach(option => {
        const newOption = document.createElement('option');
        newOption.value = option.value;
        newOption.textContent = option.textContent;
        btBankFinanceSelect.appendChild(newOption);
      });
    }
  }

  // Populate BT Tenure dropdown (01-96)
  const btTenureSelect = document.getElementById('btTenure');
  if (btTenureSelect) {
    for (let i = 1; i <= 96; i++) {
      const option = document.createElement('option');
      option.value = i;
      option.textContent = String(i).padStart(2, '0');
      btTenureSelect.appendChild(option);
    }
  }

  // Populate BT Paid Tenure dropdown (01-96)
  const btPaidTenureSelect = document.getElementById('btPaidTenure');
  if (btPaidTenureSelect) {
    for (let i = 1; i <= 96; i++) {
      const option = document.createElement('option');
      option.value = i;
      option.textContent = String(i).padStart(2, '0');
      btPaidTenureSelect.appendChild(option);
    }
  }

  // Initialize BT EMI calculator after populating dropdowns
  initBtEmiCalculator();
}

// Function to make sections read-only for employees
function makeSectionsReadOnlyForEmployees() {
  const user = getUserFromStorage();
  const isEmployee = user && user.role === 'employee';
  const loanStage = document.getElementById('loanStage');
  const isDisbursed = loanStage && loanStage.value === 'Disbursed';

  if (!isEmployee || !isDisbursed) return;

  // Make UTR Information section read-only
  const utrFields = document.getElementById('utrFields');
  if (utrFields) {
    utrFields.style.opacity = '0.6';
    utrFields.title = 'Employees cannot edit UTR Information';

    // Disable all inputs in UTR section
    utrFields.querySelectorAll('input, select, textarea, button').forEach(el => {
      if (el.type !== 'hidden') {
        el.disabled = true;
        el.style.cursor = 'not-allowed';
      }
    });
  }

  // Make Motor Insurance section read-only
  const motorInsuranceFields = document.getElementById('motorInsuranceFields');
  if (motorInsuranceFields) {
    motorInsuranceFields.style.opacity = '0.6';
    motorInsuranceFields.title = 'Employees cannot edit Motor Insurance';

    // Disable all inputs in Motor Insurance section
    motorInsuranceFields.querySelectorAll('input, select, textarea, button').forEach(el => {
      if (el.type !== 'hidden') {
        el.disabled = true;
        el.style.cursor = 'not-allowed';
      }
    });
  }

  // Also disable RTO CHARGES and CHALLAN/FINE CHARGES for employees
  const rtoCharges = document.getElementById('disbursedRtoCharges');
  const challanCharges = document.getElementById('disbursedChallanFineCharges');

  if (rtoCharges) {
    rtoCharges.disabled = true;
    rtoCharges.style.opacity = '0.6';
    rtoCharges.style.cursor = 'not-allowed';
    rtoCharges.title = 'Employees cannot edit RTO Charges';
  }

  if (challanCharges) {
    challanCharges.disabled = true;
    challanCharges.style.opacity = '0.6';
    challanCharges.style.cursor = 'not-allowed';
    challanCharges.title = 'Employees cannot edit Challan/Fine Charges';
  }

  // Also disable disbursed Motor Insurance input field EXCEPT for employees
  const disbursedMotorInsurance = document.getElementById('disbursedMotorInsurance');
  if (disbursedMotorInsurance) {
    // Allow access for employees
    if (isEmployee) {
      disbursedMotorInsurance.disabled = false;
      disbursedMotorInsurance.style.opacity = '1';
      disbursedMotorInsurance.style.cursor = 'text';
      disbursedMotorInsurance.title = '';
    } else {
      disbursedMotorInsurance.disabled = true;
      disbursedMotorInsurance.style.opacity = '0.6';
      disbursedMotorInsurance.style.cursor = 'not-allowed';
      disbursedMotorInsurance.title = 'Employees cannot edit Motor Insurance';
    }
  }
}

// Progress tracking function
function updateProgress() {
  const requiredFields = document.querySelectorAll('[required]');
  const filledRequiredFields = Array.from(requiredFields).filter(field => {
    if (field.type === 'checkbox') return field.checked;
    return field.value.trim() !== '';
  });

  const progress = Math.round((filledRequiredFields.length / requiredFields.length) * 100);
  const progressBar = document.getElementById('progressBar');
  if (progressBar) {
    progressBar.style.width = progress + '%';
  }

  return progress;
}

// EMI & IRR helpers
function formatCurrency(v) {
  if (v === null || v === undefined || isNaN(v)) return '-';
  return '₹' + Number(v).toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
}

function formatPercent(v) {
  if (v === null || v === undefined || isNaN(v)) return '-';
  return Number(v).toFixed(2) + '%';
}

function computeAndShowEmi() {
  const loanAmountEl = document.getElementById('loanAmount');
  const tenureEl = document.getElementById('loanTenure');
  const irrEl = document.getElementById('irr');
  const emiDisplay = document.getElementById('emiDisplay');

  if (!loanAmountEl || !tenureEl || !irrEl || !emiDisplay) return;

  const loanAmount = Number(loanAmountEl.value);
  const tenure = Number(tenureEl.value);
  const annualRate = Number(irrEl.value);

  if (loanAmount && tenure && annualRate) {
    const monthlyRate = annualRate / 100 / 12;
    const emi = loanAmount * monthlyRate * Math.pow(1 + monthlyRate, tenure) / (Math.pow(1 + monthlyRate, tenure) - 1);
    emiDisplay.textContent = `EMI: ${formatCurrency(emi)}`;
  } else {
    emiDisplay.textContent = '';
  }
}

function computeAndShowBtEmi() {
  const loanAmountEl = document.getElementById('btLoanAmount');
  const tenureEl = document.getElementById('btTenure');
  const irrEl = document.getElementById('btIrr');
  const emiDisplay = document.getElementById('btEmiDisplay');

  if (!loanAmountEl || !tenureEl || !irrEl || !emiDisplay) return;

  const loanAmount = Number(loanAmountEl.value);
  const tenure = Number(tenureEl.value);
  const annualRate = Number(irrEl.value);

  if (loanAmount && tenure && annualRate) {
    const monthlyRate = annualRate / 100 / 12;
    const emi = loanAmount * monthlyRate * Math.pow(1 + monthlyRate, tenure) / (Math.pow(1 + monthlyRate, tenure) - 1);
    emiDisplay.textContent = `EMI: ${formatCurrency(emi)}`;
  } else {
    emiDisplay.textContent = '';
  }
}

function computeAndShowBtPrincipal() {
  const loanAmountEl = document.getElementById('btLoanAmount');
  const tenureEl = document.getElementById('btTenure');
  const irrEl = document.getElementById('btIrr');
  const paidTenureEl = document.getElementById('btPaidTenure');
  const principalDisplay = document.getElementById('btPrincipalDisplay');

  if (!loanAmountEl || !tenureEl || !irrEl || !paidTenureEl || !principalDisplay) return;

  const L = Number(loanAmountEl.value); // Loan Amount
  const N = Number(tenureEl.value); // Total Tenure
  const n = Number(paidTenureEl.value); // Paid Tenure
  const annualRate = Number(irrEl.value);

  if (!L || !N || !n || annualRate === null || isNaN(annualRate) || n > N) {
    principalDisplay.textContent = '';
    return;
  }

  // Calculate remaining principal using the formula
  const r = annualRate / 100 / 12; // Monthly rate
  const emi = L * r * Math.pow(1 + r, N) / (Math.pow(1 + r, N) - 1);
  const remainingPrincipal = L * Math.pow(1 + r, n) - (emi * (Math.pow(1 + r, n) - 1) / r);

  const paidPrincipal = L - remainingPrincipal;

  principalDisplay.innerHTML = `
    Principal Out Standing: ${formatCurrency(remainingPrincipal)}<br>
    Paid Principal: ${formatCurrency(paidPrincipal)}
  `;
}

function initEmiCalculator() {
  const loanAmountEl = document.getElementById('loanAmount');
  const tenureEl = document.getElementById('loanTenure');
  const irrEl = document.getElementById('irr');
  if (loanAmountEl) loanAmountEl.addEventListener('input', computeAndShowEmi);
  if (tenureEl) tenureEl.addEventListener('change', computeAndShowEmi);
  if (irrEl) irrEl.addEventListener('input', computeAndShowEmi);
  // initial compute
  computeAndShowEmi();
}

function initBtEmiCalculator() {
  const loanAmountEl = document.getElementById('btLoanAmount');
  const tenureEl = document.getElementById('btTenure');
  const irrEl = document.getElementById('btIrr');
  const paidTenureEl = document.getElementById('btPaidTenure');
  if (loanAmountEl) loanAmountEl.addEventListener('input', computeAndShowBtEmi);
  if (tenureEl) tenureEl.addEventListener('change', computeAndShowBtEmi);
  if (irrEl) irrEl.addEventListener('input', computeAndShowBtEmi);
  if (paidTenureEl) paidTenureEl.addEventListener('change', computeAndShowBtPrincipal);
  // initial compute
  computeAndShowBtEmi();
  computeAndShowBtPrincipal();
}

// Fetch dealers and populate the dealer select.
async function loadDealerOptions(selectedDealerId = null) {
  const dealerSelect = document.getElementById('basicCaseDealerSelect');
  if (!dealerSelect) {
    console.error('Dealer select element not found');
    return;
  }

  const selectedId = selectedDealerId ?? dealerSelect.value;
  const user = getUserFromStorage();
  dealerSelect.innerHTML = '<option value="">Loading dealers...</option>';
  try {
    let dealers;
    let dealerListResponse;
    if (user?.id) {
      dealerListResponse = await fetch('/api/users/dealers', {
        headers: { 'x-user-id': String(user.id) }
      });
    }

    if (dealerListResponse?.ok) {
      dealers = await dealerListResponse.json();
    } else {
      console.warn('Authorized dealer list unavailable; using the users list endpoint.');
      const usersResponse = await fetch('/api/all-users');
      if (!usersResponse.ok) {
        throw new Error(`Failed to load users (${usersResponse.status})`);
      }
      const users = await usersResponse.json();
      dealers = users.filter(candidate => candidate.role === 'dealer');
    }

    dealerSelect.innerHTML = '<option value="">Select Dealer</option>';

    if (dealers.length === 0) {
      dealerSelect.innerHTML = '<option value="">No dealers available</option>';
      return;
    }

    dealers.forEach(dealer => {
      const option = document.createElement('option');
      option.value = dealer.id;
      option.textContent = dealer.display_name || dealer.username || 'Dealer';
      option.dataset.mobile = dealer.mobile_no || '';
      dealerSelect.appendChild(option);
    });

    if (selectedId) {
      dealerSelect.value = String(selectedId);
      syncDealerMobileFromSelection();
    } else if (document.getElementById('basicCaseDealerMobile')?.value) {
      syncDealerSelectionFromMobile();
    } else {
      syncDealerMobileFromSelection();
    }
  } catch (error) {
    console.error('Failed to load dealers:', error);
    dealerSelect.innerHTML = '<option value="">Error loading dealers</option>';
  }
}

// Form validation and submission
function handleFormSubmit(e) {
  e.preventDefault();

  const form = e.target;
  const requiredFields = form.querySelectorAll('[required]');
  let isValid = true;
  let firstInvalidField = null;

  // Clear previous validation states
  requiredFields.forEach(field => {
    field.style.borderColor = '';
  });

  // Validate required fields
  requiredFields.forEach(field => {
    if (!field.value.trim()) {
      isValid = false;
      field.style.borderColor = 'var(--error-color)';
      if (!firstInvalidField) firstInvalidField = field;
    }
  });

  if (!isValid) {
    // Show error message
    showError('Please fill in all required fields');
    // Scroll to first invalid field
    if (firstInvalidField) {
      firstInvalidField.scrollIntoView({ behavior: 'smooth', block: 'center' });
      firstInvalidField.focus();
    }
    return;
  }

  // Show loading state
  showLoading();

  // Simulate form submission (replace with actual submission logic)
  setTimeout(() => {
    hideLoading();
    showSuccess('Application submitted successfully!');
    // Reset form or redirect as needed
    setTimeout(() => {
      if (confirm('Would you like to submit another application?')) {
        form.reset();
        updateProgress();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 2000);
  }, 2000);
}

// UI Helper functions
function showError(message) {
  showNotification(message, 'error');
}

function showSuccess(message) {
  showNotification(message, 'success');
}

function showNotification(message, type = 'info') {
  // Remove existing notifications
  const existing = document.querySelector('.notification');
  if (existing) existing.remove();

  const notification = document.createElement('div');
  notification.className = `notification ${type}`;
  notification.textContent = message;

  // Style the notification
  Object.assign(notification.style, {
    position: 'fixed',
    top: '20px',
    right: '20px',
    padding: '1rem 1.5rem',
    borderRadius: 'var(--border-radius)',
    color: 'white',
    fontWeight: '600',
    zIndex: '1000',
    animation: 'slideIn 0.3s ease-out',
    maxWidth: '400px'
  });

  if (type === 'error') {
    notification.style.background = 'var(--error-color)';
  } else if (type === 'success') {
    notification.style.background = 'var(--success-color)';
  } else {
    notification.style.background = 'var(--primary-color)';
  }

  document.body.appendChild(notification);

  // Auto remove after 5 seconds
  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease-out';
    setTimeout(() => notification.remove(), 300);
  }, 5000);
}

function showLoading() {
  const submitBtn = document.querySelector('button[type="submit"]');
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = '⏳ Submitting...';
    submitBtn.classList.add('loading');
  }

  // Add loading overlay
  const overlay = document.createElement('div');
  overlay.className = 'loading-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 9999;
    color: white;
    font-size: 1.2rem;
    font-weight: 600;
  `;
  overlay.innerHTML = '🚗 Processing your application...';
  document.body.appendChild(overlay);
}

function hideLoading() {
  const submitBtn = document.querySelector('button[type="submit"]');
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.textContent = '🚀 Submit Application';
    submitBtn.classList.remove('loading');
  }

  // Remove loading overlay
  const overlay = document.querySelector('.loading-overlay');
  if (overlay) overlay.remove();
}

// Add CSS animations
const style = document.createElement('style');
style.textContent = `
  @keyframes slideIn {
    from {
      transform: translateX(100%);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }
  
  @keyframes slideOut {
    from {
      transform: translateX(0);
      opacity: 1;
    }
    to {
      transform: translateX(100%);
      opacity: 0;
    }
  }
  
  .notification {
    box-shadow: var(--shadow-lg);
  }
  
  .loading {
    opacity: 0.7;
    cursor: not-allowed;
  }
`;
document.head.appendChild(style);

// Loan tenure dropdown (01 to 96 months)
const loanTenure = document.getElementById("loanTenure");
const emiPaid = document.getElementById("emiPaid");
for (let t = 1; t <= 96; t++) {
  const padded = String(t).padStart(2, "0");
  if (loanTenure) {
    const opt = document.createElement("option");
    opt.value = padded;
    opt.textContent = padded;
    loanTenure.appendChild(opt);
  }
  if (emiPaid) {
    const opt2 = document.createElement("option");
    opt2.value = padded;
    opt2.textContent = padded;
    emiPaid.appendChild(opt2);
  }
}

// Show BT-specific fields for BT Topup and Internal Topup.
const loanNatureSelect = document.getElementById("loanNature");
const btFields = document.getElementById("btFields");
const btInputs = document.querySelectorAll("[data-bt-required='true']");
const dsaSelect = document.getElementById("loanDsa");
const dsaCodeField = document.getElementById("dsaCodeField");
const dsaCodeInput = document.getElementById("loanDsaCode");
const maritalStatus = document.getElementById("MaritalStatus");
const spouseNameField = document.getElementById("spouseNameField");
const spouseNameInput = document.getElementById("spouseName");
const employmentCustomerProfile = document.getElementById("employmentCustomerProfile");
const proprietorshipInfoField = document.getElementById("proprietorshipInfoField");
const proprietorshipInfo = document.getElementById("proprietorshipInfo");
const agriAcreField = document.getElementById("agriAcreField");
const agriAcreInput = document.getElementById("agriAcre");
const addAltNoBtn = document.getElementById("addAltNoBtn");
const extraAltMobileContainer = document.getElementById("extraAltMobileContainer");
const extraAltMobileInput = document.getElementById("extraAltMobile");
const cibilToggleBtn = document.getElementById("cibilToggleBtn");
const cibilDetailsSection = document.getElementById("cibilDetails");
const motorInsuranceFields = document.getElementById("motorInsuranceFields");
const addAdditionalApplicantBtn = document.getElementById("addAdditionalApplicantBtn");
const additionalApplicantsContainer = document.getElementById("additionalApplicantsContainer");
let additionalApplicantCount = 0;
const MAX_ADDITIONAL_APPLICANTS = 2;

document.querySelectorAll("select[data-bounce-count]").forEach(select => {
  for (let count = 0; count <= 99; count++) {
    const option = document.createElement("option");
    option.value = String(count);
    option.textContent = String(count);
    select.appendChild(option);
  }
});

if (cibilToggleBtn && cibilDetailsSection) {
  const updateToggleUi = () => {
    const isOpen = !cibilDetailsSection.classList.contains("hidden");
    cibilToggleBtn.setAttribute("aria-expanded", isOpen);
    cibilToggleBtn.textContent = isOpen ? "−" : "+";
    cibilToggleBtn.classList.toggle("plus-state", !isOpen);
    cibilToggleBtn.classList.toggle("minus-state", isOpen);
  };

  cibilToggleBtn.addEventListener("click", () => {
    cibilDetailsSection.classList.toggle("hidden");
    updateToggleUi();
  });

  updateToggleUi();
}

function toggleBtFields() {
  const isBt =
    loanNatureSelect &&
    (loanNatureSelect.value === "BT Topup" || loanNatureSelect.value === "Internal Topup");
  if (btFields) {
    btFields.classList.toggle("hidden", !isBt);
  }
  btInputs.forEach((input) => {
    input.required = !!isBt;
    if (!isBt) input.value = "";
  });
}

if (loanNatureSelect) {
  loanNatureSelect.addEventListener("change", toggleBtFields);
  toggleBtFields();
}

function toggleDsaCode() {
  const showCode = dsaSelect && dsaSelect.value === "Others";
  if (dsaCodeField) {
    dsaCodeField.classList.toggle("hidden", !showCode);
  }
  if (dsaCodeInput) {
    dsaCodeInput.required = !!showCode;
    if (!showCode) dsaCodeInput.value = "";
  }
}

if (dsaSelect) {
  dsaSelect.addEventListener("change", toggleDsaCode);
  toggleDsaCode();
}

function toggleSpouseField() {
  const needsSpouse = maritalStatus && (maritalStatus.value === "Married" || maritalStatus.value === "Divorced" || maritalStatus.value === "Widow");
  if (spouseNameField) {
    spouseNameField.classList.toggle("hidden", !needsSpouse);
  }
  if (spouseNameInput) {
    spouseNameInput.required = needsSpouse;
    if (!needsSpouse) spouseNameInput.value = "";
  }
}

function toggleProprietorshipInfoField() {
  const needsProprietorshipInfo = employmentCustomerProfile && (
    employmentCustomerProfile.value === "Self-Employed" ||
    employmentCustomerProfile.value === "ITR" ||
    employmentCustomerProfile.value === "Agriculture"
  );
  if (proprietorshipInfoField) {
    proprietorshipInfoField.classList.toggle("hidden", !needsProprietorshipInfo);
  }
  if (proprietorshipInfo) {
    proprietorshipInfo.required = needsProprietorshipInfo;
    if (!needsProprietorshipInfo) proprietorshipInfo.value = "";
  }
}

function toggleAgriAcreField() {
  const isAgriculture = employmentCustomerProfile?.value === "Agriculture";
  if (agriAcreField) {
    agriAcreField.classList.toggle("hidden", !isAgriculture);
  }
  if (agriAcreInput) {
    agriAcreInput.required = isAgriculture;
    if (!isAgriculture) agriAcreInput.value = "";
  }
}

if (maritalStatus) {
  maritalStatus.addEventListener("change", toggleSpouseField);
  toggleSpouseField();
}

if (employmentCustomerProfile) {
  employmentCustomerProfile.addEventListener("change", toggleProprietorshipInfoField);
  employmentCustomerProfile.addEventListener("change", toggleAgriAcreField);
  toggleProprietorshipInfoField();
  toggleAgriAcreField();
}

if (addAltNoBtn && extraAltMobileContainer && extraAltMobileInput) {
  addAltNoBtn.addEventListener("click", () => {
    const isHidden = extraAltMobileContainer.classList.contains("hidden");
    extraAltMobileContainer.classList.toggle("hidden", !isHidden);
    const nowHidden = extraAltMobileContainer.classList.contains("hidden");
    addAltNoBtn.textContent = nowHidden ? "+" : "−";
    addAltNoBtn.classList.toggle("plus-state", nowHidden);
    addAltNoBtn.classList.toggle("minus-state", !nowHidden);
    addAltNoBtn.setAttribute(
      "aria-label",
      nowHidden ? "Add alternate number" : "Remove alternate number"
    );
    if (isHidden) {
      extraAltMobileInput.focus();
    } else {
      extraAltMobileInput.value = "";
    }
  });
}

function createAdditionalApplicantBlock(index) {
  const block = document.createElement("div");
  block.className = "additional-applicant-block";
  block.id = `additionalApplicant${index}`;
  block.innerHTML = `
    <div class="additional-applicant-header">
      <h4>Applicant ${index}</h4>
      <button type="button" class="icon-btn minus-state compact remove-additional-applicant" data-target="${index}" aria-label="Remove applicant ${index}">− Remove</button>
    </div>
     <div class="sub-section">
      <h5>Applicant Profile</h5>

      <div class="grid">

        <div class="form-field">
          <label for="additionalApplicant${index}Type">APPLICANT TYPE *</label>
          <select id="additionalApplicant${index}Type">
            <option value="">APPLICANT TYPE *</option>
            ${index === 3
      ? '<option value="Guarantor">Guarantor</option>'
      : '<option value="Co-Applicant">Co-Applicant</option><option value="Guarantor">Guarantor</option>'}
          </select>
        </div>

        <div class="form-field" id="additionalApplicant${index}RelationField">
          <label for="additionalApplicant${index}Relation">APPLICANT RELATION</label>
          <select id="additionalApplicant${index}Relation">
            <option value="">APPLICANT RELATION</option>
            <option>Spouse</option><option>Father</option><option>Mother</option>
            <option>Brother</option><option>Sister</option>
            <option>Son</option><option>Daughter</option>
            <option>Grand Father</option><option>Grand Mother</option>
            <option>Friend</option><option>Relative</option>
          </select>
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}Name">NAME *</label>
          <input id="additionalApplicant${index}Name" data-uppercase data-alphabets />
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}Gender">GENDER *</label>
          <select id="additionalApplicant${index}Gender">
            <option value="">GENDER *</option>
            <option>Male</option>
            <option>Female</option>
            <option>Rather Not To Say</option>
          </select>
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}Pan">PAN NO</label>
          <input id="additionalApplicant${index}Pan" data-uppercase maxlength="10" />
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}Mobile">MOBILE NO</label>
          <input id="additionalApplicant${index}Mobile" data-numbers maxlength="10" />
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}Email">EMAIL ID</label>
          <input id="additionalApplicant${index}Email" type="email" />
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}MaritalStatus">MARITAL STATUS</label>
          <select id="additionalApplicant${index}MaritalStatus">
            <option value="">MARITAL STATUS</option>
            <option>Single</option>
            <option>Married</option>
            <option>Divorced</option>
            <option>Widow</option>
          </select>
        </div>

        <div class="form-field additional-applicant-spouse-field" id="additionalApplicant${index}SpouseField" style="display: none;">
          <label for="additionalApplicant${index}SpouseName">SPOUSE NAME *</label>
          <input id="additionalApplicant${index}SpouseName" data-uppercase data-alphabets />
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}FatherName">FATHER NAME</label>
          <input id="additionalApplicant${index}FatherName" data-uppercase data-alphabets />
        </div>

        <div class="form-field">
          <label for="additionalApplicant${index}MotherName">MOTHER NAME</label>
          <input id="additionalApplicant${index}MotherName" data-uppercase data-alphabets />
        </div>

      </div>
    </div>

    <div class="sub-section">
  <h5>Current Address</h5>

  <div class="grid">

    <div class="form-field">
      <label for="additionalApplicant${index}CurrentProof">ADDRESS PROOF *</label>
      <select id="additionalApplicant${index}CurrentProof" required>
        <option value="">ADDRESS PROOF *</option>
        <option>Aadhaar</option>
        <option>Voter ID</option>
        <option>Gas Bill</option>
        <option>Ration Card</option>
        <option>Passport</option>
        <option>Rent Agreements</option>
        <option>Purchase Deeds</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}CurrentLandmark">LAND MARK</label>
      <input
        id="additionalApplicant${index}CurrentLandmark"
        data-uppercase
      />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}CurrentPincode">PIN CODE</label>
      <input
        id="additionalApplicant${index}CurrentPincode"
        data-numbers
        maxlength="6"
      />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}CurrentDistrict">DISTRICT</label>
      <input
        id="additionalApplicant${index}CurrentDistrict"
        data-uppercase
        data-alphabets
      />
    </div>

    <div class="form-field hidden" style="grid-column: span 2;">
      <label for="additionalApplicant${index}CurrentPinDropdown">SELECT PIN</label>
      <select id="additionalApplicant${index}CurrentPinDropdown">
        <option value="">Select PIN</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}CurrentOhpProof">OHP PROOF *</label>
      <select id="additionalApplicant${index}CurrentOhpProof" required>
        <option value="">OHP PROOF *</option>
        <option>EB Bill</option>
        <option>Property Tax Receipt</option>
        <option>Water Bill</option>
        <option>Hakku Patra</option>
        <option>Purchase Deeds</option>
        <option>Utility Bill</option>
        <option>LandLord EB Bill</option>
        <option>Others</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}CurrentRelation">OHP OWNER RELATION *</label>
      <select id="additionalApplicant${index}CurrentRelation" required>
        <option value="">OHP OWNER RELATION *</option>
        <option>Self Owned</option>
        <option>Spouse</option>
        <option>Parental</option>
        <option>Mother In Law</option>
        <option>Father In Law</option>
        <option>Grand Parental</option>
        <option>Rental</option>
        <option>GOVT Quarters</option>
        <option>Others</option>
      </select>
    </div>

  </div>
</div>

<div class="sub-section">
  <h5>Permanent Address</h5>

  <div style="margin-bottom: 15px;">
    <label style="display:flex;align-items:center;gap:8px;font-weight:500;">
      <input type="checkbox" id="additionalApplicant${index}CopyPermanentFromCurrent" />
      Same as Current Address
    </label>
  </div>

  <div class="grid">

    <div class="form-field">
      <label for="additionalApplicant${index}PermanentProof">ADDRESS PROOF *</label>
      <select id="additionalApplicant${index}PermanentProof" required>
        <option value="">ADDRESS PROOF *</option>
        <option>Aadhaar</option>
        <option>Voter ID</option>
        <option>Gas Bill</option>
        <option>Ration Card</option>
        <option>Passport</option>
        <option>Rent Agreements</option>
        <option>Purchase Deeds</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}PermanentLandmark">LAND MARK</label>
      <input
        id="additionalApplicant${index}PermanentLandmark"
        data-uppercase
      />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}PermanentPincode">PIN CODE</label>
      <input
        id="additionalApplicant${index}PermanentPincode"
        data-numbers
        maxlength="6"
      />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}PermanentDistrict">DISTRICT</label>
      <input
        id="additionalApplicant${index}PermanentDistrict"
        data-uppercase
        data-alphabets
      />
    </div>

    <div class="form-field hidden" style="grid-column: span 2;">
      <label for="additionalApplicant${index}PermanentPinDropdown">SELECT PIN</label>
      <select id="additionalApplicant${index}PermanentPinDropdown">
        <option value="">Select PIN</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}PermanentOhpProof">OHP PROOF *</label>
      <select id="additionalApplicant${index}PermanentOhpProof" required>
        <option value="">OHP PROOF *</option>
        <option>EB Bill</option>
        <option>Property Tax Receipt</option>
        <option>Water Bill</option>
        <option>Hakku Patra</option>
        <option>Purchase Deeds</option>
        <option>Utility Bill</option>
        <option>LandLord EB Bill</option>
        <option>Others</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}PermanentRelation">OHP OWNER RELATION *</label>
      <select id="additionalApplicant${index}PermanentRelation" required>
        <option value="">OHP OWNER RELATION *</option>
        <option>Self Owned</option>
        <option>Spouse</option>
        <option>Parental</option>
        <option>Mother In Law</option>
        <option>Father In Law</option>
        <option>Grand Parental</option>
        <option>Rental</option>
        <option>GOVT Quarters</option>
        <option>Others</option>
      </select>
    </div>

  </div>
</div>


    <div class="sub-section">
  <h5>Employment & Office</h5>

  <div class="grid">

    <div class="form-field">
      <label for="additionalApplicant${index}EmploymentProfile">
        CUSTOMER PROFILE *
      </label>
      <select id="additionalApplicant${index}EmploymentProfile" required>
        <option value="">CUSTOMER PROFILE *</option>
        <option>Self-Employed</option>
        <option>Salaried</option>
        <option>ITR</option>
        <option>Agriculture</option>
        <option>Pension</option>
      </select>
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}BusinessName">
        BUSINESS / OFFICE NAME *
      </label>
      <input
        id="additionalApplicant${index}BusinessName"
        required
        data-uppercase
      />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}RTCOwnerRelation">RTC OWNER RELATION</label>
      <select id="additionalApplicant${index}RTCOwnerRelation">
        <option value="">Select RTC Owner Relation</option>
        <option>Self</option>
        <option>Co-Applicant</option>
        <option>Parents</option>
        <option>Grand Parents</option>
        <option>Guarantor</option>
      </select>
    </div>

    <div id="additionalApplicant${index}ProprietorshipInfoField" class="form-field hidden">
      <label for="additionalApplicant${index}ProprietorshipInfo">PROPRIETORSHIP INFO *</label>
      <select id="additionalApplicant${index}ProprietorshipInfo">
        <option value="">PROPRIETORSHIP INFO *</option>
        <option>Proprietor</option>
        <option>Proprietorship Firm</option>
        <option>Partnership</option>
        <option>Employee</option>
      </select>
    </div>

    <div id="additionalApplicant${index}AgriAcreField" class="form-field hidden">
      <label for="additionalApplicant${index}AgriAcre">ACRE (Agri) *</label>
      <input id="additionalApplicant${index}AgriAcre" type="number" min="0" step="any" />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}MonthlyIncome">
        MONTHLY INCOME *
      </label>
      <input
        id="additionalApplicant${index}MonthlyIncome"
        type="number"
        required
      />
    </div>

    <div class="form-field">
      <label for="additionalApplicant${index}BusinessProof">
        BUSINESS PROOF *
      </label>
      <select id="additionalApplicant${index}BusinessProof" required>
        <option value="">BUSINESS PROOF *</option>
        <option>NIP</option>
        <option>Pay slips</option>
        <option>RTC</option>
        <option>GST</option>
        <option>ITR</option>
        <option>License</option>
        <option>Pension Statements</option>
      </select>
    </div>

    <div class="form-field" style="grid-column: span 3;">
      <label for="additionalApplicant${index}OfficeAddress">
        FULL ADDRESS *
      </label>
      <textarea
        id="additionalApplicant${index}OfficeAddress"
        required
      ></textarea>
    </div>

  </div>
</div>

  `;
  return block;
}

// Ensure remove button is disabled when any field in the block has a value.
function setupRemoveButtonBehavior(block) {
  if (!block) return;
  const removeBtn = block.querySelector('.remove-additional-applicant');
  if (!removeBtn) return;

  function isBlockEmpty() {
    const fields = Array.from(block.querySelectorAll('input, select, textarea'));
    return !fields.some(f => {
      if (f.type === 'checkbox' || f.type === 'radio') return f.checked;
      return String(f.value || '').trim() !== '';
    });
  }

  function updateRemoveState() {
    const empty = isBlockEmpty();
    removeBtn.disabled = !empty ? true : false;
    removeBtn.style.opacity = empty ? '1' : '0.5';
    removeBtn.style.cursor = empty ? 'pointer' : 'not-allowed';
    removeBtn.setAttribute('aria-disabled', (!empty).toString());
  }

  // Attach listeners to all fields in the block
  const fields = Array.from(block.querySelectorAll('input, select, textarea'));
  fields.forEach(f => {
    f.addEventListener('input', updateRemoveState);
    f.addEventListener('change', updateRemoveState);
  });

  // Initialize state
  updateRemoveState();
}

function isApplicantBlockEmpty(block) {
  if (!block) return true;
  const fields = Array.from(block.querySelectorAll('input, select, textarea'));
  return !fields.some(f => {
    if (f.type === 'checkbox' || f.type === 'radio') return f.checked;
    return String(f.value || '').trim() !== '';
  });
}

function initializeAdditionalApplicants() {
  if (!addAdditionalApplicantBtn || !additionalApplicantsContainer) return;

  addAdditionalApplicantBtn.addEventListener("click", () => {
    if (!additionalApplicantsContainer) return;
    const existingCount = additionalApplicantsContainer.querySelectorAll('.additional-applicant-block').length;
    if (existingCount >= MAX_ADDITIONAL_APPLICANTS) return;

    // Visible applicant numbers should be 2 and 3 (primary applicant is 1)
    const visibleIndex = existingCount + 2;
    const block = createAdditionalApplicantBlock(visibleIndex);
    additionalApplicantsContainer.appendChild(block);
    initAdditionalApplicantPin(visibleIndex);
    initAdditionalApplicantSpouseField(visibleIndex);
    initAdditionalApplicantTypeField(visibleIndex);
    initAdditionalApplicantProprietorshipField(visibleIndex);
    initAdditionalApplicantAgriAcreField(visibleIndex);
    initAdditionalApplicantAddressCopy(visibleIndex);

    // Re-apply validation to dynamically created fields
    enforceUppercase();
    enforceAlphabetsOnly();
    enforceNumbersOnly();

    // Setup remove button behavior (enabled only when block is empty)
    if (typeof setupRemoveButtonBehavior === 'function') setupRemoveButtonBehavior(block);

    const nameInput = block.querySelector("[id$='Name']");
    if (nameInput) nameInput.required = false;

    block.scrollIntoView({ behavior: "smooth", block: "center" });

    // Disable add button when max reached
    const newCount = additionalApplicantsContainer.querySelectorAll('.additional-applicant-block').length;
    if (newCount >= MAX_ADDITIONAL_APPLICANTS) {
      addAdditionalApplicantBtn.disabled = true;
      addAdditionalApplicantBtn.style.opacity = '0.5';
      addAdditionalApplicantBtn.style.cursor = 'not-allowed';
    }
  });

  additionalApplicantsContainer.addEventListener("click", (event) => {
    const removeBtn = event.target.closest(".remove-additional-applicant");
    if (!removeBtn) return;
    const block = removeBtn.closest(".additional-applicant-block");
    if (block) {
      // Prevent removal if block contains any entered data
      if (!isApplicantBlockEmpty(block)) {
        alert("Cannot remove applicant: fields contain data. Clear fields to enable removal.");
        return;
      }

      block.remove();

      // Re-enable add button if below max
      const newCount = additionalApplicantsContainer.querySelectorAll('.additional-applicant-block').length;
      if (newCount < MAX_ADDITIONAL_APPLICANTS) {
        addAdditionalApplicantBtn.disabled = false;
        addAdditionalApplicantBtn.style.opacity = '1';
        addAdditionalApplicantBtn.style.cursor = 'pointer';
      }
    }
  });
}

initializeAdditionalApplicants();

// Copy Permanent = Current
const copyPermanentCheckbox = document.getElementById("copyPermanentFromCurrent");
const currentAddressFields = {
  proof: document.getElementById("currentAddressProof"),
  ohpProof: document.getElementById("currentOhpProof"),
  landmark: document.getElementById("currentLandmark"),
  pincode: document.getElementById("currentPincode"),
  district: document.getElementById("currentDistrict"),
  relation: document.getElementById("currentOhpRelation")
};
const permanentAddressFields = {
  proof: document.getElementById("permanentAddressProof"),
  ohpProof: document.getElementById("permanentOhpProof"),
  landmark: document.getElementById("permanentLandmark"),
  pincode: document.getElementById("permanentPincode"),
  district: document.getElementById("permanentDistrict"),
  relation: document.getElementById("permanentOhpRelation")
};

let savedPermanentValues = null;

function copyFromCurrent() {
  permanentAddressFields.proof.value = currentAddressFields.proof.value;
  permanentAddressFields.ohpProof.value = currentAddressFields.ohpProof.value;
  permanentAddressFields.landmark.value = currentAddressFields.landmark.value;
  permanentAddressFields.pincode.value = currentAddressFields.pincode.value;
  if (permanentAddressFields.district && currentAddressFields.district) {
    permanentAddressFields.district.value = currentAddressFields.district.value;
  }
  permanentAddressFields.relation.value = currentAddressFields.relation.value;
}

function clearPermanent() {
  permanentAddressFields.proof.value = "";
  permanentAddressFields.ohpProof.value = "";
  permanentAddressFields.landmark.value = "";
  permanentAddressFields.pincode.value = "";
  if (permanentAddressFields.district) permanentAddressFields.district.value = "";
  permanentAddressFields.relation.value = "";
}

if (copyPermanentCheckbox) {
  copyPermanentCheckbox.addEventListener("change", (e) => {
    if (e.target.checked) {
      savedPermanentValues = {
        proof: permanentAddressFields.proof.value,
        ohpProof: permanentAddressFields.ohpProof.value,
        landmark: permanentAddressFields.landmark.value,
        pincode: permanentAddressFields.pincode.value,
        district: permanentAddressFields.district?.value,
        relation: permanentAddressFields.relation.value
      };
      copyFromCurrent();
    } else {
      if (savedPermanentValues) {
        permanentAddressFields.proof.value = savedPermanentValues.proof;
        permanentAddressFields.ohpProof.value = savedPermanentValues.ohpProof;
        permanentAddressFields.landmark.value = savedPermanentValues.landmark;
        permanentAddressFields.pincode.value = savedPermanentValues.pincode;
        if (permanentAddressFields.district) permanentAddressFields.district.value = savedPermanentValues.district || "";
        permanentAddressFields.relation.value = savedPermanentValues.relation;
      } else {
        clearPermanent();
      }
      savedPermanentValues = null;
    }
  });
}

// Disbursed Logic
const loanStage = document.getElementById("loanStage");
const disbursedFields = document.getElementById("disbursedFields");
const disbursedTenure = document.getElementById("disbursedTenure");
const disbursedEmiDate = document.getElementById("disbursedEmiDate");

// Populate Disbursed Tenure (1-96)
if (disbursedTenure) {
  for (let i = 1; i <= 96; i++) {
    const opt = document.createElement("option");
    opt.value = i;
    opt.textContent = i;
    disbursedTenure.appendChild(opt);
  }
}

// EMI Date is now a date input, no need to populate options

// Toggle Disbursed Fields
const utrFields = document.getElementById("utrFields");
const addPaymentBtn = document.getElementById("addPaymentBtn");
const removePaymentBtn = document.getElementById("removePaymentBtn");
const paymentContainer = document.getElementById("paymentContainer");
let paymentCount = 0;
const MAX_PAYMENTS = 5;

function toggleDisbursedFields() {
  if (loanStage && disbursedFields) {
    const isDisbursed = loanStage.value === "Disbursed";
    disbursedFields.classList.toggle("hidden", !isDisbursed);

    // Apply employee read-only restrictions when disbursed
    if (isDisbursed) {
      makeSectionsReadOnlyForEmployees();
    }

    // Toggle UTR fields
    if (utrFields) {
      utrFields.classList.toggle("hidden", !isDisbursed);

      // Auto-fill UTR Date if Disbursed and empty
      const utrDateInput = document.getElementById("utrDate1");
      if (isDisbursed && utrDateInput && !utrDateInput.value) {
        const today = new Date().toISOString().split('T')[0];
        utrDateInput.value = today;
      }
    }

    if (motorInsuranceFields) {
      motorInsuranceFields.classList.toggle("hidden", !isDisbursed);
    }

    // Toggle required for disbursed fields if necessary
    const requiredInputs = disbursedFields.querySelectorAll("input:not([readonly]), select");
    requiredInputs.forEach(input => {
      input.required = isDisbursed;
    });

    // Auto-fill Date if Disbursed and empty
    const disbursedDateInput = document.getElementById("disbursedDate");
    if (isDisbursed && disbursedDateInput && !disbursedDateInput.value) {
      const today = new Date().toISOString().split('T')[0];
      disbursedDateInput.value = today;
    }
  }
}

// Payment Add/Remove Logic
if (addPaymentBtn && removePaymentBtn && paymentContainer) {
  addPaymentBtn.addEventListener("click", () => {
    if (paymentCount >= MAX_PAYMENTS) return;

    paymentCount++;
    const newBlock = createPaymentBlock(paymentCount);
    paymentContainer.appendChild(newBlock);

    // Re-apply validation to dynamically created fields
    enforceUppercase();
    enforceAlphabetsOnly();
    enforceNumbersOnly();

    updatePaymentButtons();
  });

  removePaymentBtn.addEventListener("click", () => {
    if (paymentCount <= 0) return;

    const blockToRemove = document.getElementById(`paymentBlock${paymentCount}`);
    if (blockToRemove) {
      blockToRemove.remove();
      paymentCount--;
    }

    updatePaymentButtons();
  });
}

function createPaymentBlock(index) {
  const block = document.createElement("div");
  block.className = "payment-block";
  block.id = `paymentBlock${index}`;
  block.style.marginTop = index === 1 ? "0" : "20px";
  block.style.borderTop = index === 1 ? "none" : "1px solid #eee";
  block.style.paddingTop = index === 1 ? "0" : "15px";
  block.innerHTML = `
          <h4 style="margin-bottom: 10px; color: #555;">
      Payment ${index}
    </h4>

    <div class="grid">

      <div class="form-field">
        <label for="utrDate${index}">DATE</label>
        <input id="utrDate${index}" name="utrDate${index}" type="date" />
      </div>

      <div class="form-field">
        <label for="utrAmount${index}">AMOUNT</label>
        <input
          id="utrAmount${index}"
          name="utrAmount${index}"
          type="number"
        />
      </div>

      <div class="form-field">
        <label for="utrNo${index}">UTR NO</label>
        <input
          id="utrNo${index}"
          name="utrNo${index}"
          data-uppercase
        />
      </div>

      <div class="form-field">
        <label for="utrAcHolderName${index}">AC HOLDER NAME</label>
        <input
          id="utrAcHolderName${index}"
          name="utrAcHolderName${index}"
          data-uppercase
          data-alphabets
        />
      </div>

      <div class="form-field">
        <label for="utrBankName${index}">BANK NAME</label>
        <input
          id="utrBankName${index}"
          name="utrBankName${index}"
          data-uppercase
          data-alphabets
        />
      </div>

      <div class="form-field">
        <label for="utrAcNo${index}">AC NO</label>
        <input
          id="utrAcNo${index}"
          name="utrAcNo${index}"
          data-numbers
        />
      </div>

      <div class="form-field">
        <label for="utrIfsc${index}">IFSC</label>
        <input
          id="utrIfsc${index}"
          name="utrIfsc${index}"
          data-uppercase
        />
      </div>

      <div class="form-field">
        <label for="utrRemarks${index}">REMARKS</label>
        <input
          id="utrRemarks${index}"
          name="utrRemarks${index}"
        />
      </div>

    </div>

    `;

  const dateInput = block.querySelector(`#utrDate${index}`);
  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().split("T")[0];
  }

  // Attach listeners to update remove button state when payment fields change
  const inputs = Array.from(block.querySelectorAll('input'));
  inputs.forEach(i => {
    i.addEventListener('input', updatePaymentButtons);
    i.addEventListener('change', updatePaymentButtons);
  });

  return block;
}

function updatePaymentButtons() {
  if (!removePaymentBtn || !addPaymentBtn) return;
  // Show remove button if at least 1 payment
  if (paymentCount <= 0) {
    removePaymentBtn.classList.add('hidden');
  } else {
    removePaymentBtn.classList.remove('hidden');
  }

  // Disable remove button if any payment block has entered data (prevent accidental deletion)
  const anyPaymentHasData = isAnyPaymentHasData();
  removePaymentBtn.disabled = anyPaymentHasData || paymentCount <= 0;
  removePaymentBtn.style.opacity = removePaymentBtn.disabled ? '0.5' : '1';
  removePaymentBtn.style.cursor = removePaymentBtn.disabled ? 'not-allowed' : 'pointer';

  // Disable/Hide add button if max reached (optional, or just disable)
  if (paymentCount >= MAX_PAYMENTS) {
    addPaymentBtn.disabled = true;
    addPaymentBtn.style.opacity = "0.5";
    addPaymentBtn.style.cursor = "not-allowed";
  } else {
    addPaymentBtn.disabled = false;
    addPaymentBtn.style.opacity = "1";
    addPaymentBtn.style.cursor = "pointer";
  }
}

function isAnyPaymentHasData() {
  const blocks = Array.from(document.querySelectorAll('.payment-block'));
  return blocks.some(block => {
    const inputs = Array.from(block.querySelectorAll('input'));
    return inputs.some(i => {
      // Ignore auto-filled date fields (utrDate...) — only consider other inputs as user-entered data
      if (i.type === 'date' || /utrDate/i.test(i.id)) return false;
      return String(i.value || '').trim() !== '';
    });
  });
}

if (loanStage) {
  loanStage.addEventListener("change", toggleDisbursedFields);
  toggleDisbursedFields(); // Run on load
}

// Motor Insurance Validity Calculation
function calculateInsuranceValidity() {
  const expiryDateInput = document.getElementById("motorInsuranceExpiry");
  const validityDaysInput = document.getElementById("motorInsuranceValidity");

  if (!expiryDateInput || !validityDaysInput) return;

  const expiryDate = new Date(expiryDateInput.value);
  const today = new Date();
  today.setHours(0, 0, 0, 0); // Set to start of day for accurate calculation
  expiryDate.setHours(0, 0, 0, 0); // Set to start of day for accurate calculation

  if (expiryDate && !isNaN(expiryDate.getTime())) {
    const timeDiff = expiryDate.getTime() - today.getTime();
    const daysDiff = Math.ceil(timeDiff / (1000 * 60 * 60 * 24));

    if (daysDiff >= 0) {
      validityDaysInput.value = `${daysDiff} days remaining`;
      validityDaysInput.style.color = '#10b981'; // Green
    } else {
      validityDaysInput.value = `${Math.abs(daysDiff)} days expired`;
      validityDaysInput.style.color = '#ef4444'; // Red
    }
  } else {
    validityDaysInput.value = '';
    validityDaysInput.style.color = '#6b7280'; // Gray
  }
}

// Add event listener for insurance expiry date
document.addEventListener('DOMContentLoaded', function () {
  const motorInsuranceExpiryInput = document.getElementById("motorInsuranceExpiry");
  if (motorInsuranceExpiryInput) {
    motorInsuranceExpiryInput.addEventListener('change', calculateInsuranceValidity);
    motorInsuranceExpiryInput.addEventListener('input', calculateInsuranceValidity);
  }
});

// Auto Calculations
const calcFields = {
  sanction: document.getElementById("disbursedSanctionLoanAmount"),
  loanIns: document.getElementById("disbursedLoanInsuranceCharges"),
  motorIns: document.getElementById("disbursedMotorInsurance"),
  pf: document.getElementById("disbursedPfCharges"),
  doc: document.getElementById("disbursedDocumentationCharges"),
  other: document.getElementById("disbursedOtherCharges"),
  rto: document.getElementById("disbursedRtoCharges"),
  challan: document.getElementById("disbursedChallanFineCharges"),
  total: document.getElementById("disbursedTotalLoanAmount"),
  net: document.getElementById("disbursedNetLoanAmount")
};

function calculateDisbursedAmounts() {
  const getVal = (el) => Number(el?.value) || 0;

  const sanction = getVal(calcFields.sanction);
  const loanIns = getVal(calcFields.loanIns);
  const motorIns = getVal(calcFields.motorIns);

  // Total Loan Amount = Sanction + Loan Ins + Motor Ins
  if (calcFields.total) {
    calcFields.total.value = sanction + loanIns + motorIns;
  }

  const pf = getVal(calcFields.pf);
  const doc = getVal(calcFields.doc);
  const other = getVal(calcFields.other);
  const rto = getVal(calcFields.rto);
  const challan = getVal(calcFields.challan);

  // Net Loan Amount = Sanction - PF - Doc - Other - RTO - Challan - Motor Ins
  if (calcFields.net) {
    calcFields.net.value = sanction - pf - doc - other - rto - challan - motorIns;
  }
}

// Attach listeners
Object.values(calcFields).forEach(el => {
  if (el && !el.readOnly) {
    el.addEventListener("input", calculateDisbursedAmounts);
  }
});


// Submit
document.getElementById("leadForm").addEventListener("submit", async (e) => {
  e.preventDefault();

  if (loanStage && loanStage.value === "Disbursed") {
    toggleDisbursedFields();
  }

  const user = JSON.parse(localStorage.getItem("user"));
  if (!user) {
    alert("Session expired");
    window.location.href = "/index.html";
    return;
  }

  const leadData = {};
  leadData.userId = user.id;
  leadData.role = user.role;

  // Collect all fields
  document.querySelectorAll("input, select, textarea").forEach(el => {
    if (el.id) leadData[el.id] = el.value;
  });

  // 🎯 Collect and structure UTR payment data
  const payments = [];
  const paymentBlocks = document.querySelectorAll('.payment-block');

  paymentBlocks.forEach((block, index) => {
    const blockIndex = index + 1;
    const paymentData = {
      date: document.getElementById(`utrDate${blockIndex}`)?.value || '',
      amount: document.getElementById(`utrAmount${blockIndex}`)?.value || '',
      utrNo: document.getElementById(`utrNo${blockIndex}`)?.value || '',
      acHolderName: document.getElementById(`utrAcHolderName${blockIndex}`)?.value || '',
      bankName: document.getElementById(`utrBankName${blockIndex}`)?.value || '',
      acNo: document.getElementById(`utrAcNo${blockIndex}`)?.value || '',
      ifsc: document.getElementById(`utrIfsc${blockIndex}`)?.value || '',
      remarks: document.getElementById(`utrRemarks${blockIndex}`)?.value || ''
    };

    // Only add payment if it has some data
    if (paymentData.date || paymentData.amount || paymentData.utrNo) {
      payments.push(paymentData);
    }
  });

  if (payments.length > 0) {
    leadData.payments = payments;
  }

  // 🚨 decide create or update
  const url = loanId
    ? `/api/leads/${loanId}`    // EDIT
    : `/api/leads`;            // CREATE

  const method = loanId ? "PUT" : "POST";

  console.log("Saving lead", { mode: method, loanId });

  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(leadData)
  });

  const result = await res.json();

  console.log('Submit response:', { ok: res.ok, status: res.status, result });
  console.log('User role:', user.role);
  console.log('Loan ID:', loanId);

  if (!res.ok) {
    alert(`Failed to save: ${result.error || "Unknown error"}`);
    return;
  }

  // 🎯 Mark lead as completed for green color immediately
  if (res.ok && user.role === 'employee') {
    console.log('✅ Employee submitted successfully, marking lead as completed');
    console.log('Setting sessionStorage for lead:', loanId || 'new_lead');
    // Set a session flag that will be checked on view-cases page
    sessionStorage.setItem('employee_submitted_lead', loanId || 'new_lead');
    console.log('Session storage set:', sessionStorage.getItem('employee_submitted_lead'));
  } else {
    console.log('❌ Conditions not met for green color:', { resOk: res.ok, userRole: user.role });
  }

  // redirect after save
  console.log('Redirecting to view-cases.html...');
  window.location.href = "/view-cases.html";
});


// --- RTO Documents Multi-Select Logic ---
const rtoOptions = [
  "RC CARD",
  "INSURANCE",
  "FORM SET 29/30",
  "FORM 34",
  "EMMISION COPY",
  "CC",
  "FORCLOSURE LETTER",
  "LOAN CLOSURE PROOF",
  "B-EXTRACT",
  "NOC",
  "SELLER KYC",
  "PAYMENT (D/A) KYC"
];

const rtoDisplay = document.getElementById("rtoDocsDisplay");
const rtoDropdown = document.getElementById("rtoDocsDropdown");
const rtoHiddenInput = document.getElementById("disbursedRtoDocs");
let selectedRtoDocs = [];

function renderRtoDropdown() {
  if (!rtoDropdown) return;

  const user = getUserFromStorage();
  const isEmployee = user && user.role === 'employee';

  rtoDropdown.innerHTML = "";
  rtoOptions.forEach(opt => {
    const div = document.createElement("div");
    div.className = "multi-select-option";
    if (selectedRtoDocs.includes(opt)) {
      div.classList.add("selected");
    }

    // Make options non-clickable for employee role (read-only)
    if (isEmployee) {
      div.style.opacity = "0.6";
      div.style.cursor = "not-allowed";
      div.title = "Employees can view but not edit RTO Documents";
    }

    div.textContent = opt;
    div.addEventListener("click", (e) => {
      e.stopPropagation();
      // Only allow toggle if not employee
      if (!isEmployee) {
        toggleRtoOption(opt);
      }
    });
    rtoDropdown.appendChild(div);
  });
}

function updateRtoDisplay() {
  if (!rtoDisplay) return;

  const user = getUserFromStorage();
  const isEmployee = user && user.role === 'employee';

  rtoDisplay.innerHTML = "";

  if (isEmployee) {
    rtoDisplay.style.opacity = "0.6";
    rtoDisplay.style.cursor = "not-allowed";
    rtoDisplay.title = "Employees can view but not edit RTO Documents";
  }

  if (selectedRtoDocs.length === 0) {
    rtoDisplay.innerHTML = '<span class="multi-select-placeholder">Select RTO Documents...</span>';
  } else {
    selectedRtoDocs.forEach(opt => {
      const tag = document.createElement("span");
      tag.className = "multi-select-tag";
      tag.textContent = opt;

      if (isEmployee) {
        tag.style.opacity = "0.6";
        tag.title = "Employees can view but not edit RTO Documents";
      }

      rtoDisplay.appendChild(tag);
    });
  }

  if (rtoHiddenInput) {
    rtoHiddenInput.value = selectedRtoDocs.join(", ");
  }
}

function toggleRtoOption(opt) {
  if (selectedRtoDocs.includes(opt)) {
    selectedRtoDocs = selectedRtoDocs.filter(item => item !== opt);
  } else {
    selectedRtoDocs.push(opt);
  }
  renderRtoDropdown();
  updateRtoDisplay();
}

// Initialize
if (rtoDisplay && rtoDropdown) {
  renderRtoDropdown();

  rtoDisplay.addEventListener("click", (e) => {
    e.stopPropagation();
    rtoDropdown.classList.toggle("active");
  });

  document.addEventListener("click", (e) => {
    if (!rtoDisplay.contains(e.target) && !rtoDropdown.contains(e.target)) {
      rtoDropdown.classList.remove("active");
    }
  });
}

// function disableFormForView() {
//   // disable inputs, textareas and selects
//   document.querySelectorAll('input,textarea,select').forEach(el => {
//     // keep hidden inputs enabled (they may be needed)
//     if (el.type === 'hidden') return;
//     try { el.disabled = true; } catch (e) {}
//     try { el.readOnly = true; } catch (e) {}
//   });

//   // disable other buttons (like add/remove) but keep navigation/back buttons enabled if needed
//   document.querySelectorAll('button').forEach(b => {
//     if (b.type === 'submit') return;
//     // allow any button with data-allow-view attribute to remain enabled
//     if (b.hasAttribute('data-allow-view')) return;
//     b.disabled = true;
//   });
// }






















// =========================
// VIEW / EDIT MODE DETECTION
// =========================

if (loanId) {
  // Load dealer options FIRST, then load existing data
  const user = getUserFromStorage();
  const dealerOptionsLoaded = user?.role === 'dealer' ? Promise.resolve() : loadDealerOptions();
  dealerOptionsLoaded.then(() => {
    return fetch(`/api/leads/${loanId}`);
  }).then(res => res.json())
    .then(lead => {
      if (!lead || !lead.data) {
        console.error("Invalid lead response", lead);
        return;
      }
      const data = lead.data;

      // ####
      // =========================
      // ✅ Restore UTR Payments (EDIT)
      // =========================
      if (data && Array.isArray(data.payments)) {
        data.payments.forEach((payment, index) => {
          const block = createPaymentBlock(index + 1);
          paymentContainer.appendChild(block);

          Object.keys(payment).forEach(key => {
            const el = document.getElementById(key);
            if (el) el.value = payment[key];
          });

          paymentCount = index + 1;
        });

        // Re-apply validation to payment blocks
        enforceUppercase();
        enforceAlphabetsOnly();
        enforceNumbersOnly();

        updatePaymentButtons();
      }

      // =========================
      // 1️⃣ Restore normal fields
      // =========================
      Object.keys(data).forEach(key => {
        const el = document.getElementById(key);
        if (el) el.value = data[key];
      });

      employmentCustomerProfile?.dispatchEvent(new Event("change"));
      toggleBtFields();

      if (data.mfgYear && data.mfgMonth) {
        populateVehicleMakes(data.vehicleMake || "", data.vehicleModel || "", data.vehicleVariant || "");
      }
      populateVehicleColors(data.vehicleColor || "");
      populateVehicleLocations(data.vehicleLocation || "");

      // =========================
      // 5️⃣ Apply field visibility based on Source
      // =========================
      toggleBasicFieldsBySource();
      try { updateOhpRelationOptions(); } catch (e) {}
      if (getUserFromStorage()?.role !== 'dealer') {
        loadDealerOptions(data.basicCaseDealerSelect);
      }




















      // =========================
      // 3️⃣ FORCE Disbursed fields to show on edit
      // =========================
      if (loanStage && loanStage.value === "Disbursed") {
        toggleDisbursedFields();
        makeSectionsReadOnlyForEmployees();
      }

      // =========================
      // 4️⃣ Restore RTO Documents
      // =========================
      if (data.disbursedRtoDocs) {
        selectedRtoDocs = data.disbursedRtoDocs
          .split(",")
          .map(v => v.trim())
          .filter(Boolean);

        renderRtoDropdown();
        updateRtoDisplay();
      }

      // =========================
      // 3️⃣ Restore Additional Applicants
      // =========================








      // =========================
      // 🧩 Rebuild Additional Applicants from flat fields
      // =========================
      if (!data.additionalApplicants) {
        const applicants = [];

        [2, 3].forEach(i => {
          const prefix = `additionalApplicant${i}`;

          // detect if applicant exists by checking name
          if (data[`${prefix}Name`]) {
            const obj = {};

            Object.keys(data).forEach(key => {
              if (key.startsWith(prefix)) {
                const cleanKey = key.replace(prefix, "");
                obj[cleanKey] = data[key];
              }
            });

            applicants.push(obj);
          }
        });

        if (applicants.length) {
          data.additionalApplicants = applicants;
        }
      }









      if (Array.isArray(data.additionalApplicants)) {
        data.additionalApplicants.forEach((applicant, idx) => {
          if (idx >= MAX_ADDITIONAL_APPLICANTS) return;

          const visibleIndex = idx + 2;
          const block = createAdditionalApplicantBlock(visibleIndex);
          additionalApplicantsContainer.appendChild(block);
          initAdditionalApplicantPin(visibleIndex);
          initAdditionalApplicantSpouseField(visibleIndex);
          initAdditionalApplicantTypeField(visibleIndex);
          initAdditionalApplicantProprietorshipField(visibleIndex);
          initAdditionalApplicantAgriAcreField(visibleIndex);
          initAdditionalApplicantAddressCopy(visibleIndex);









          Object.keys(applicant).forEach(key => {
            const fieldId = `additionalApplicant${visibleIndex}${key}`;
            const el = document.getElementById(fieldId);
            if (!el) return;

            const savedValue = String(applicant[key] ?? "");
            if (
              key === "BusinessProof" &&
              el instanceof HTMLSelectElement &&
              savedValue &&
              !Array.from(el.options).some(option => option.value === savedValue)
            ) {
              const savedOption = document.createElement("option");
              savedOption.value = savedValue;
              savedOption.textContent = `Previously saved: ${savedValue}`;
              el.appendChild(savedOption);
              el.addEventListener("change", () => {
                if (el.value !== savedValue) savedOption.remove();
              });
            }

            el.value = savedValue;
          });

          document
            .getElementById(`additionalApplicant${visibleIndex}EmploymentProfile`)
            ?.dispatchEvent(new Event("change"));















          // After populating values, update remove button state
          if (typeof setupRemoveButtonBehavior === 'function') setupRemoveButtonBehavior(block);

          // Re-apply validation to additional applicant fields
          enforceUppercase();
          enforceAlphabetsOnly();
          enforceNumbersOnly();
        });

        if (data.additionalApplicants.length >= MAX_ADDITIONAL_APPLICANTS) {
          addAdditionalApplicantBtn.disabled = true;
          addAdditionalApplicantBtn.style.opacity = "0.5";
        }
      }

      // Re-apply validation after all data is restored
      enforceUppercase();
      enforceAlphabetsOnly();
      enforceNumbersOnly();

      // Disable form for view mode
      // disableFormForView();
    })
    .catch(err => {
      console.error("Failed to load lead", err);
    });
}


// ####






// ===== PIN ↔ DISTRICT REUSABLE MODULE =====

const PIN_API = "https://api.postalpincode.in";

// simple loader
function setLoading(input, loading) {
  input.style.background = loading ? "#f3f5f8" : "";
}

// debounce helper
function debounce(fn, delay = 500) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function show(el) { el && el.classList.remove("hidden"); }
function hide(el) { el && el.classList.add("hidden"); }

// PIN → District
async function handlePinToDistrict(pinInput, districtInput, dropdown) {
  const pin = pinInput.value.trim();
  if (!/^\d{6}$/.test(pin)) return;

  setLoading(pinInput, true);

  try {
    const res = await fetch(`${PIN_API}/pincode/${pin}`);
    const data = await res.json();

    if (data[0].Status === "Success") {
      districtInput.value = data[0].PostOffice[0].District;
      hide(dropdown);
    } else {
      districtInput.value = "";
      alert("Invalid PIN code");
    }
  } catch (e) {
    console.error("PIN lookup failed", e);
  } finally {
    setLoading(pinInput, false);
  }
}

// District → PIN dropdown
async function handleDistrictToPin(districtInput, pinInput, dropdown) {
  const district = districtInput.value.trim();
  if (!district) return;

  setLoading(districtInput, true);

  try {
    const res = await fetch(`${PIN_API}/postoffice/${district}`);
    const data = await res.json();

    if (data[0].Status !== "Success") {
      hide(dropdown);
      alert("Invalid District");
      return;
    }

    dropdown.innerHTML = `<option value="">Select PIN</option>`;
    data[0].PostOffice.forEach(po => {
      const opt = document.createElement("option");
      opt.value = po.Pincode;
      opt.textContent = `${po.Pincode} – ${po.Name}`;
      dropdown.appendChild(opt);
    });

    show(dropdown);
  } catch (e) {
    console.error("District lookup failed", e);
  } finally {
    setLoading(districtInput, false);
  }
}

// Attach logic to any address block
function initPinDistrict({ pinId, districtId, dropdownId }) {
  const pin = document.getElementById(pinId);
  const district = document.getElementById(districtId);
  const dropdown = document.getElementById(dropdownId);

  if (!pin || !district || !dropdown) return;

  pin.addEventListener(
    "blur",
    debounce(() => handlePinToDistrict(pin, district, dropdown))
  );

  district.addEventListener(
    "blur",
    debounce(() => handleDistrictToPin(district, pin, dropdown))
  );

  dropdown.addEventListener("change", () => {
    if (dropdown.value) {
      pin.value = dropdown.value;
      hide(dropdown);
    }
  });
}

initPinDistrict({
  pinId: "currentPincode",
  districtId: "currentDistrict",
  dropdownId: "currentPinDropdown"
});

initPinDistrict({
  pinId: "permanentPincode",
  districtId: "permanentDistrict",
  dropdownId: "permanentPinDropdown"
});

function initAdditionalApplicantPin(index) {
  initPinDistrict({
    pinId: `additionalApplicant${index}CurrentPincode`,
    districtId: `additionalApplicant${index}CurrentDistrict`,
    dropdownId: `additionalApplicant${index}CurrentPinDropdown`
  });

  initPinDistrict({
    pinId: `additionalApplicant${index}PermanentPincode`,
    districtId: `additionalApplicant${index}PermanentDistrict`,
    dropdownId: `additionalApplicant${index}PermanentPinDropdown`
  });
}

function initAdditionalApplicantSpouseField(index) {
  const maritalStatusSelect = document.getElementById(`additionalApplicant${index}MaritalStatus`);
  const spouseField = document.getElementById(`additionalApplicant${index}SpouseField`);
  const spouseInput = document.getElementById(`additionalApplicant${index}SpouseName`);

  if (!maritalStatusSelect || !spouseField || !spouseInput) return;

  function toggleSpouseField() {
    const needsSpouse = maritalStatusSelect.value === "Married" || maritalStatusSelect.value === "Divorced";
    spouseField.style.display = needsSpouse ? "block" : "none";
    spouseInput.required = needsSpouse;
    if (!needsSpouse) {
      spouseInput.value = "";
    }
  }

  maritalStatusSelect.addEventListener("change", toggleSpouseField);
  toggleSpouseField(); // Initialize on load
}

function initAdditionalApplicantTypeField(index) {
  const applicantTypeSelect = document.getElementById(`additionalApplicant${index}Type`);
  const relationField = document.getElementById(`additionalApplicant${index}RelationField`);
  const relationSelect = document.getElementById(`additionalApplicant${index}Relation`);

  if (!applicantTypeSelect || !relationField || !relationSelect) return;

  function toggleRelationField() {
    const isCoApplicant = applicantTypeSelect.value === "Co-Applicant";
    relationField.style.display = isCoApplicant ? "block" : "none";
    relationSelect.required = isCoApplicant;
    if (!isCoApplicant) relationSelect.value = "";
  }

  applicantTypeSelect.addEventListener("change", toggleRelationField);
  toggleRelationField();
}

function initAdditionalApplicantProprietorshipField(index) {
  const employmentProfileSelect = document.getElementById(`additionalApplicant${index}EmploymentProfile`);
  const proprietorshipInfoField = document.getElementById(`additionalApplicant${index}ProprietorshipInfoField`);
  const proprietorshipInfoSelect = document.getElementById(`additionalApplicant${index}ProprietorshipInfo`);

  if (!employmentProfileSelect || !proprietorshipInfoField || !proprietorshipInfoSelect) return;

  function toggleProprietorshipInfoField() {
    const needsProprietorshipInfo = ["Self-Employed", "ITR", "Agriculture"]
      .includes(employmentProfileSelect.value);
    proprietorshipInfoField.classList.toggle("hidden", !needsProprietorshipInfo);
    proprietorshipInfoSelect.required = needsProprietorshipInfo;
    if (!needsProprietorshipInfo) proprietorshipInfoSelect.value = "";
  }

  employmentProfileSelect.addEventListener("change", toggleProprietorshipInfoField);
  toggleProprietorshipInfoField();
}

function initAdditionalApplicantAgriAcreField(index) {
  const employmentProfileSelect = document.getElementById(`additionalApplicant${index}EmploymentProfile`);
  const agriAcreField = document.getElementById(`additionalApplicant${index}AgriAcreField`);
  const agriAcreInput = document.getElementById(`additionalApplicant${index}AgriAcre`);

  if (!employmentProfileSelect || !agriAcreField || !agriAcreInput) return;

  function toggleAgriAcreField() {
    const isAgriculture = employmentProfileSelect.value === "Agriculture";
    agriAcreField.classList.toggle("hidden", !isAgriculture);
    agriAcreInput.required = isAgriculture;
    if (!isAgriculture) agriAcreInput.value = "";
  }

  employmentProfileSelect.addEventListener("change", toggleAgriAcreField);
  toggleAgriAcreField();
}

function initAdditionalApplicantAddressCopy(index) {
  const copyCheckbox = document.getElementById(`additionalApplicant${index}CopyPermanentFromCurrent`);
  if (!copyCheckbox) return;

  // Field mappings for copying
  const fieldMappings = [
    ['CurrentProof', 'PermanentProof'],
    ['CurrentLandmark', 'PermanentLandmark'],
    ['CurrentPincode', 'PermanentPincode'],
    ['CurrentDistrict', 'PermanentDistrict'],
    ['CurrentOhpProof', 'PermanentOhpProof'],
    ['CurrentRelation', 'PermanentRelation']
  ];

  function copyPermanentFromCurrent() {
    const isChecked = copyCheckbox.checked;

    fieldMappings.forEach(([source, target]) => {
      const sourceField = document.getElementById(`additionalApplicant${index}${source}`);
      const targetField = document.getElementById(`additionalApplicant${index}${target}`);

      if (sourceField && targetField) {
        if (isChecked) {
          targetField.value = sourceField.value;
          targetField.readOnly = true;
          targetField.style.backgroundColor = '#f8fafc';
          targetField.style.color = '#6b7280';
        } else {
          targetField.readOnly = false;
          targetField.style.backgroundColor = '';
          targetField.style.color = '';
        }
      }
    });
  }

  copyCheckbox.addEventListener('change', copyPermanentFromCurrent);
  copyPermanentFromCurrent(); // Initialize on load
}

let dealerOptionsPromise = null;

function normalizeDealerMobile(value) {
  return String(value || '').replace(/\D/g, '');
}

function syncDealerMobileFromSelection() {
  const dealerSelect = document.getElementById('basicCaseDealerSelect');
  const dealerMobile = document.getElementById('basicCaseDealerMobile');
  if (!dealerSelect || !dealerMobile) return;

  const selectedOption = dealerSelect.selectedOptions[0];
  dealerMobile.value = selectedOption?.dataset.mobile || '';
}

function syncDealerSelectionFromMobile() {
  const dealerSelect = document.getElementById('basicCaseDealerSelect');
  const dealerMobile = document.getElementById('basicCaseDealerMobile');
  if (!dealerSelect || !dealerMobile) return;

  const mobile = normalizeDealerMobile(dealerMobile.value);
  const matchingOption = Array.from(dealerSelect.options).find(option =>
    option.value && normalizeDealerMobile(option.dataset.mobile) === mobile
  );
  dealerSelect.value = mobile && matchingOption ? matchingOption.value : '';
}

// Dynamic Bank dropdown and Branch/Loan auto-population
let fetchedBanksForForm = [];
let selectedBankDetails = null;

async function initializeBankDropdown() {
  const bankSelect = document.getElementById("bankFinance");
  const branchInput = document.getElementById("bankBranch");
  const loanInput = document.getElementById("loginExecutive");

  if (!bankSelect) return;

  function handleLoanAssignedPopulation(loanAssignedStr) {
    let datalist = document.getElementById("loginExecutiveDatalist");
    if (datalist) datalist.remove();
    if (loanInput) loanInput.removeAttribute("list");

    const execNames = loanAssignedStr
      ? loanAssignedStr.split(",").map(name => name.trim()).filter(Boolean)
      : [];

    if (execNames.length > 1) {
      datalist = document.createElement("datalist");
      datalist.id = "loginExecutiveDatalist";
      execNames.forEach(name => {
        const opt = document.createElement("option");
        opt.value = name;
        datalist.appendChild(opt);
      });
      document.body.appendChild(datalist);

      if (loanInput) {
        loanInput.setAttribute("list", "loginExecutiveDatalist");
        loanInput.value = "";
        loanInput.placeholder = "Select Executive...";
        loanInput.dispatchEvent(new Event("change"));
      }
    } else {
      if (loanInput) {
        loanInput.value = execNames[0] || "";
        loanInput.placeholder = "LOGIN ASSIGNED *";
        loanInput.dispatchEvent(new Event("change"));
      }
    }
  }

  function clearLoanAssigned() {
    let datalist = document.getElementById("loginExecutiveDatalist");
    if (datalist) datalist.remove();
    if (loanInput) {
      loanInput.removeAttribute("list");
      loanInput.value = "";
      loanInput.placeholder = "LOGIN ASSIGNED *";
      loanInput.dispatchEvent(new Event("change"));
    }
  }

  // 1. Fetch banks from backend dynamically
  try {
    const user = getUserFromStorage() || {};
    const res = await fetch("/api/banks", {
      headers: {
        "x-user-id": user.id || ""
      }
    });
    if (!res.ok) throw new Error("Failed to fetch banks");
    fetchedBanksForForm = await res.json();

    // 2. Populate options
    bankSelect.innerHTML = `
      <option value="">BANK / FINANCE *</option>
      <option value="NONE">NONE</option>
    `;

    fetchedBanksForForm.forEach(b => {
      const opt = document.createElement("option");
      opt.value = b.bank_name;
      opt.textContent = b.bank_name;
      bankSelect.appendChild(opt);
    });

    // Sync option copy to BT dropdown
    populateBtDropdowns();
  } catch (err) {
    console.error("Error populating banks dropdown:", err);
  }

  // 3. Setup change listener to load branch options
  bankSelect.addEventListener("change", async () => {
    const bankName = bankSelect.value;

    // Clear dynamic datalist and remove list attribute
    let datalist = document.getElementById("bankBranchDatalist");
    if (datalist) datalist.remove();
    if (branchInput) branchInput.removeAttribute("list");

    if (!bankName || bankName === "NONE") {
      if (branchInput) {
        branchInput.value = "";
        branchInput.dispatchEvent(new Event("change"));
      }
      clearLoanAssigned();
      selectedBankDetails = null;
      return;
    }

    const matchedBank = fetchedBanksForForm.find(b => b.bank_name === bankName);
    if (!matchedBank) {
      selectedBankDetails = null;
      return;
    }

    try {
      const user = getUserFromStorage() || {};
      const res = await fetch(`/api/banks/${matchedBank.id}`, {
        headers: {
          "x-user-id": user.id || ""
        }
      });
      if (!res.ok) throw new Error("Failed to fetch bank details");
      selectedBankDetails = await res.json();

      const branches = selectedBankDetails.branches || [];

      if (branches.length === 1) {
        // Auto-fill branch name and loan assigned immediately
        if (branchInput) {
          branchInput.value = branches[0].branch_name;
          branchInput.dispatchEvent(new Event("change"));
        }
        handleLoanAssignedPopulation(branches[0].loan_assigned);
      } else if (branches.length > 1) {
        // Create dynamic datalist for branch selection
        datalist = document.createElement("datalist");
        datalist.id = "bankBranchDatalist";
        branches.forEach(br => {
          const opt = document.createElement("option");
          opt.value = br.branch_name;
          datalist.appendChild(opt);
        });
        document.body.appendChild(datalist);

        if (branchInput) {
          branchInput.setAttribute("list", "bankBranchDatalist");
          branchInput.value = "";
          branchInput.dispatchEvent(new Event("change"));
        }
        clearLoanAssigned();
      } else {
        if (branchInput) {
          branchInput.value = "";
          branchInput.dispatchEvent(new Event("change"));
        }
        clearLoanAssigned();
      }
    } catch (err) {
      console.error("Error fetching branches details:", err);
    }
  });

  // 4. Hook up branch selection/typing to populate Loan Assigned dynamically
  if (branchInput) {
    branchInput.addEventListener("input", () => {
      if (!selectedBankDetails || !loanInput) return;
      const typedBranch = branchInput.value.trim().toLowerCase();
      const branches = selectedBankDetails.branches || [];
      const matched = branches.find(br => br.branch_name.toLowerCase() === typedBranch);
      if (matched) {
        handleLoanAssignedPopulation(matched.loan_assigned);
      } else {
        clearLoanAssigned();
      }
    });

    // Also support focus trigger for edit modes to fetch datalist on demand
    branchInput.addEventListener("focus", async () => {
      if (selectedBankDetails) return;
      const bankName = bankSelect.value;
      if (!bankName || bankName === "NONE") return;

      const matchedBank = fetchedBanksForForm.find(b => b.bank_name === bankName);
      if (!matchedBank) return;

      try {
        const user = getUserFromStorage() || {};
        const res = await fetch(`/api/banks/${matchedBank.id}`, {
          headers: { "x-user-id": user.id || "" }
        });
        if (res.ok) {
          selectedBankDetails = await res.json();
          const branches = selectedBankDetails.branches || [];
          if (branches.length > 1) {
            let datalist = document.getElementById("bankBranchDatalist");
            if (datalist) datalist.remove();

            datalist = document.createElement("datalist");
            datalist.id = "bankBranchDatalist";
            branches.forEach(br => {
              const opt = document.createElement("option");
              opt.value = br.branch_name;
              datalist.appendChild(opt);
            });
            document.body.appendChild(datalist);
            branchInput.setAttribute("list", "bankBranchDatalist");
          }
        }
      } catch (e) {
        console.error(e);
      }
    });
  }
}
