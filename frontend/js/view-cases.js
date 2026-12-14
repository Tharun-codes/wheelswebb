const filterRole = document.getElementById("filterRole");
if (filterRole) filterRole.addEventListener("change", applyFilters);
const filterUser = document.getElementById("filterUser");
if (filterUser) filterUser.addEventListener("change", applyFilters);

// Date range filter variables
let startDateFilter = null;
let endDateFilter = null;

// Date range filter event listeners
const startDateInput = document.getElementById("startDate");
const endDateInput = document.getElementById("endDate");

if (startDateInput) {
  startDateInput.addEventListener("change", () => {
    startDateFilter = startDateInput.value;
    applyFilters();
  });
}

if (endDateInput) {
  endDateInput.addEventListener("change", () => {
    endDateFilter = endDateInput.value;
    applyFilters();
  });
}

let allUsers = [];

const user = JSON.parse(localStorage.getItem("user"));

/* 🟢 ADMIN ONLY: load users for filter dropdown */
if (user.role === "admin") {
  fetch("/api/all-users")
    .then(res => res.json())
    .then(users => {
      const roleSelect = document.getElementById("filterRole");
      const userSelect = document.getElementById("filterUser");

      roleSelect.addEventListener("change", () => {
        const role = roleSelect.value;
        const userSelect = document.getElementById("filterUser");
        
        // Show/hide user dropdown based on role selection
        if (role) {
          userSelect.style.display = "block";
        } else {
          userSelect.style.display = "none";
        }
        
        userSelect.innerHTML = '<option value="">Select User</option>';

        users
          .filter(u => !role || u.role === role)
          .forEach(u => {
            const opt = document.createElement("option");
            opt.value = u.id;
            opt.textContent = `${u.username} (${u.role})`;
            userSelect.appendChild(opt);
          });
      });
    });
}

const adminFilters = document.getElementById("adminFilters");

if (user.role === "admin") {
  if (adminFilters) adminFilters.style.display = "flex";
} else {
  if (adminFilters) adminFilters.style.display = "none";
}

// Check if admin is viewing another user's leads via query params
const urlParams = new URLSearchParams(window.location.search);
const targetUserId = urlParams.get('userId');
const targetUsername = urlParams.get('username');
const targetRole = urlParams.get('role');
const dealerView = urlParams.get("dealerView");

let fetchUrl;

if (user.role === "admin" && targetUserId) {
  // Admin ALWAYS stays admin
  fetchUrl = `/api/leads?userId=${user.id}&role=admin&viewUser=${targetUserId}`;
} else {
  fetchUrl = `/api/leads?userId=${user.id}&role=${user.role}`;
}

fetch(fetchUrl)

  .then(res => res.json())
  .then(leads => {
    allLeads = leads;
    filteredLeads = leads.slice();
    populateStageFilter();
    renderTable();
    
    // Update heading if admin is viewing employee leads
    if (user.role === "admin" && targetUserId && targetRole === "employee") {
      const heading = document.getElementById("pageHeading");
      if (heading) {
        heading.textContent = `Leads created by: ${targetUsername}`;
      }
    }
  })
  .catch(err => console.error(err));


// const user = JSON.parse(localStorage.getItem("user"));

// const url =
//   user.role === "admin"
//     ? "/api/leads"
//     : `/api/leads?userId=${user.id}&role=${user.role}`;

// const res = await fetch(url);

// if (user.role !== "admin") {
//   alert("Access denied");
//   window.location.href = "/dashboard.html";
// }

console.log("View Cases JS loaded");

let allLeads = [];
let filteredLeads = [];
let currentPage = 1;
let dealerMap = {}; // Map dealer IDs to dealer names

// Check if any field is empty for red/green highlighting
function hasEmptyFields(data) {
  if (!data) return true;
  
  const importantFields = ['name', 'mobile', 'loanAmount', 'applicantDob', 'email', 'employmentCustomerProfile'];
  
  console.log('🔍 Checking lead data:', data);
  
  const emptyFields = importantFields.filter(field => {
    const value = data[field];
    const isEmpty = !value || value.toString().trim() === '';
    console.log(`📝 Field ${field}: "${value}" -> Empty: ${isEmpty}`);
    return isEmpty;
  });
  
  console.log('❌ Empty fields found:', emptyFields);
  console.log('🔢 Total empty fields:', emptyFields.length);
  return emptyFields.length > 0;
}

// Check if all fields are filled for green highlighting
function hasAllFieldsFilled(data) {
  if (!data) return false;
  
  const importantFields = ['name', 'mobile', 'loanAmount', 'applicantDob', 'email', 'employmentCustomerProfile'];
  
  const filledFields = importantFields.filter(field => {
    const value = data[field];
    const isFilled = value && value.toString().trim() !== '';
    console.log(`Field ${field}: "${value}" -> Filled: ${isFilled}`);
    return isFilled;
  });
  
  console.log('Filled fields found:', filledFields);
  console.log('All fields filled?', filledFields.length === importantFields.length);
  return filledFields.length === importantFields.length;
}

// Check if lead was marked as completed by employee submission
function isLeadMarkedCompleted(loanId) {
  console.log('🔍 Checking lead for completion:', loanId);
  
  // Check if employee just submitted this lead in current session
  const submittedLead = sessionStorage.getItem('employee_submitted_lead');
  console.log('📝 Session storage value:', submittedLead);
  console.log('🆔 Comparing:', { submittedLead, currentLeadId: loanId });
  
  if (submittedLead === loanId || submittedLead === 'new_lead') {
    console.log('✅ Lead marked as completed via session flag');
    // Clear the flag after checking to prevent false positives
    sessionStorage.removeItem('employee_submitted_lead');
    console.log('🗑️ Session flag cleared');
    return true;
  }
  
  const localStorageResult = localStorage.getItem(`lead_${loanId}_completed`) === 'true';
  console.log('💾 LocalStorage result:', localStorageResult);
  return localStorageResult;
}

// Load dealer data for ID to name mapping
async function loadDealerMap() {
  try {
    const res = await fetch('/api/all-users');
    if (res.ok) {
      const allUsers = await res.json();
      const dealers = allUsers.filter(user => user.role === 'dealer');
      
      // Create ID to name mapping
      dealers.forEach(dealer => {
        dealerMap[dealer.id] = dealer.username;
      });
      
      console.log('Dealer map created:', dealerMap);
    }
  } catch (err) {
    console.error('Failed to load dealer map:', err);
  }
}
const paginationEl = document.getElementById("pagination");
const tbody = document.querySelector("#leadsTable tbody");
const searchInput = document.getElementById("searchInput");
const filterStage = document.getElementById("filterStage");
const rowsPerPageSelect = document.getElementById("rowsPerPage");
const refreshBtn = document.getElementById("refreshBtn");
const emptyState = document.getElementById("emptyState");

async function loadUsers(){
  const res = await fetch("/api/all-users");
  allUsers = await res.json();
}
loadUsers();
if(filterRole){
filterRole.addEventListener("change", () => {

  const role = filterRole.value;

  filterUser.innerHTML = `<option value="">Select User</option>`;

  if(!role) return;

  const users = allUsers.filter(u => u.role === role);

  users.forEach(u=>{
    const opt = document.createElement("option");
    opt.value = u.id;
    opt.textContent = u.username;
    filterUser.appendChild(opt);
  });

  applyFilters();
});
}



async function fetchLeads() {
  try {
    let fetchUrl;
    
    // Check if admin is viewing another user's leads via query params
    const urlParams = new URLSearchParams(window.location.search);
    const targetUserId = urlParams.get('userId');
    const targetUsername = urlParams.get('username');
    const targetRole = urlParams.get('role');

    if (user.role === "admin" && targetUserId) {
      fetchUrl = `/api/leads?userId=${user.id}&role=admin&viewUser=${targetUserId}`;
    } else {
      fetchUrl = `/api/leads?userId=${user.id}&role=${user.role}`;
    }


    const res = await fetch(fetchUrl);

    const leads = await res.json();
    allLeads = Array.isArray(leads) ? leads : [];

    // 🟣 If employee clicked "Dealer Leads"
    if (user.role === "employee" && dealerView === "1") {
      filteredLeads = allLeads.filter(l => l.created_by != user.id);
    } else {
      filteredLeads = allLeads.slice();
    }

        if(user.role==="employee" && dealerView==="1"){
      const heading = document.getElementById("pageHeading");
      if(heading){
        heading.textContent = "Dealer Leads (Your Dealers)";
      }
    }


    populateStageFilter();
    renderTable();
    
    // Update heading if admin is viewing employee leads
    if (user.role === "admin" && targetUserId && targetRole === "employee") {
      const heading = document.getElementById("pageHeading");
      if (heading) {
        heading.textContent = `Leads created by: ${targetUsername}`;
      }
    }
  } catch (err) {
    console.error("Error loading leads:", err);
  }
}

function populateStageFilter() {
  if (!filterStage) return;
  const stages = new Set(allLeads.map(l => l.data?.loanStage).filter(Boolean));
  // clear except first option
  filterStage.querySelectorAll('option:not(:first-child)').forEach(n => n.remove());
  Array.from(stages).sort().forEach(s => {
    const opt = document.createElement('option');
    opt.value = s; opt.textContent = s;
    filterStage.appendChild(opt);
  });
}

function formatDate(ts) {
  if (!ts) return "-";
  const d = new Date(ts);
  if (isNaN(d)) return String(ts);
  return d.toLocaleString();
}

function escHtml(value) {
  return window.escapeHtml
    ? window.escapeHtml(value)
    : String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    }[ch]));
}

function highlightText(text, searchTerm) {
  const safeText = escHtml(text);
  if (!searchTerm) return safeText;
  const escapedTerm = escHtml(searchTerm).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escapedTerm})`, 'gi');
  return safeText.replace(regex, '<mark>$1</mark>');
}

function renderTable() {
  if (!tbody) return;
  const rowsPerPage = Number(rowsPerPageSelect.value) || 10;
  const start = (currentPage - 1) * rowsPerPage;
  const paged = filteredLeads.slice(start, start + rowsPerPage);
  const searchTerm = (searchInput.value || '').trim();

  tbody.innerHTML = "";
  if (paged.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  paged.forEach(lead => {
    const tr = document.createElement('tr');
    
    // Check if lead has empty fields for employee dealer view
    const hasEmpty = (user.role === "employee" && dealerView === "1") 
      ? hasEmptyFields(lead.data || {}) 
      : false;
    
    // Check if lead was marked as completed by employee submission (store result to avoid double call)
    const isMarkedCompleted = isLeadMarkedCompleted(lead.loan_id);
    
    // Check if lead has all fields filled for green highlighting (use stored result)
    const isComplete = (user.role === "employee" && dealerView === "1") 
      ? (hasAllFieldsFilled(lead.data || {}) || isMarkedCompleted)
      : false;
    
    console.log(`🎨 Lead ${lead.loan_id} color logic:`, {
      userRole: user.role,
      dealerView: dealerView,
      hasEmpty,
      isMarkedCompleted,
      isComplete,
      loanId: lead.loan_id
    });
    
    // 🎯 PRIORITY: If marked as completed, show green regardless of empty fields
    if (isMarkedCompleted) {
      console.log(`🟢 Applying GREEN color (marked completed) to lead ${lead.loan_id}`);
      tr.style.backgroundColor = '#f0fdf4';
      tr.style.color = '#16a34a';
      tr.style.fontWeight = '600';
      tr.style.border = '1px solid #bbf7d0';
    }
    // Apply red row styling if has empty fields and not marked as completed
    else if (hasEmpty) {
      console.log(`🔴 Applying RED color to lead ${lead.loan_id}`);
      tr.style.backgroundColor = '#fef2f2';
      tr.style.color = '#dc2626';
      tr.style.fontWeight = '600';
      tr.style.border = '1px solid #fecaca';
    }
    // Apply green row styling if all fields are filled
    else if (isComplete) {
      console.log(`🟢 Applying GREEN color (all fields filled) to lead ${lead.loan_id}`);
      tr.style.backgroundColor = '#f0fdf4';
      tr.style.color = '#16a34a';
      tr.style.fontWeight = '600';
      tr.style.border = '1px solid #bbf7d0';
    } else {
      console.log(`⚪ Applying NORMAL color to lead ${lead.loan_id}`);
    }
    
    // Apply highlighting to key fields
    const loanId = highlightText(lead.loan_id || '-', searchTerm);
    const name = highlightText(lead.data?.name || '-', searchTerm);
    const mobile = highlightText(lead.data?.mobile || '-', searchTerm);
    const loanAmount = highlightText(lead.data?.loanAmount || '-', searchTerm);
    const bankFinance = highlightText(lead.data?.bankFinance || lead.data?.loanDsa || '-', searchTerm);
    const loanStage = highlightText(lead.data?.loanStage || '-', searchTerm);
    
    // Get Select Dealer and Ref Name / Mob No fields
    let selectDealer = lead.data?.basicCaseDealerSelect || lead.data?.caseDealer || '-';
    
    // Convert dealer ID to dealer name using the dealer map
    if (selectDealer && selectDealer !== '-' && !isNaN(selectDealer)) {
      // This is a dealer ID, convert it to dealer name
      selectDealer = dealerMap[selectDealer] || `Unknown Dealer (${selectDealer})`;
    }
    
    const finalDealerName = highlightText(selectDealer, searchTerm);
    const refNameMobile = highlightText(lead.data?.basicRefNameMobile || '-', searchTerm);
    
    // Get UTR payment information
    const payments = lead.data?.payments || [];
    let utrInfo = '-';
    if (payments.length > 0) {
      const firstPayment = payments[0];
      utrInfo = highlightText(
        `${firstPayment.amount || ''} | ${firstPayment.utrNo || ''} | ${firstPayment.date || ''}`.replace(' |  | ', '').trim() || '-', 
        searchTerm
      );
    }
    
    tr.innerHTML = `
      <td>${loanId}</td>
      <td>${name}</td>
      <td>${mobile}</td>
      <td>${loanAmount}</td>
      <td>${bankFinance}</td>
      <td>${finalDealerName}</td>
      <td>${refNameMobile}</td>
      <td>${utrInfo}</td>
      <td>${loanStage}</td>
      <td>${escHtml(formatDate(lead.updatedAt || lead.createdAt))}</td>
      <td class="actions">
        <a href="/used-car-loan.html?loanId=${encodeURIComponent(lead.loan_id || '')}&view=1" class="viewBtn">View</a>
        <a href="/used-car-loan.html?loanId=${encodeURIComponent(lead.loan_id || '')}">Edit</a>
        <button data-id="${escHtml(lead.loan_id || '')}" class="deleteBtn">Delete</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  renderPagination(rowsPerPage);
  attachRowHandlers();

  // clicking a table row (outside actions) should open edit form
  tbody.querySelectorAll('tr').forEach(row => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('.actions')) return; // ignore clicks inside actions cell
      const id = row.querySelector('td')?.textContent?.trim();
      if (id) window.location.href = `/used-car-loan.html?loanId=${id}`;
    });
  });
}

function attachRowHandlers() {
  // view button removed; row-click opens the edit form now
  tbody.querySelectorAll('.deleteBtn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const id = btn.dataset.id;
      if (!confirm('Delete lead ' + id + '?')) return;
      try {
        const res = await fetch(`/api/leads/${id}`, { method: 'DELETE' });
        if (res.ok) {
          await fetchLeads();
        } else {
          alert('Delete failed');
        }
      } catch (err) { console.error(err); alert('Delete error'); }
    });
  });

  // 'View' now navigates to the edit page (same as Edit link)
}

function renderPagination(rowsPerPage) {
  if (!paginationEl) return;
  const total = filteredLeads.length;
  const pages = Math.max(1, Math.ceil(total / rowsPerPage));
  paginationEl.innerHTML = '';

  const prev = document.createElement('button'); prev.textContent = 'Prev';
  prev.disabled = currentPage <= 1;
  prev.addEventListener('click', () => { currentPage = Math.max(1, currentPage-1); renderTable(); });
  paginationEl.appendChild(prev);

  const info = document.createElement('div'); info.textContent = `Page ${currentPage} of ${pages} — ${total} leads`;
  paginationEl.appendChild(info);

  const next = document.createElement('button'); next.textContent = 'Next';
  next.disabled = currentPage >= pages;
  next.addEventListener('click', () => { currentPage = Math.min(pages, currentPage+1); renderTable(); });
  paginationEl.appendChild(next);
}

function applyFilters() {

  const q = (searchInput.value || '').trim().toLowerCase();
  const stage = filterStage.value;
  const roleFilter = filterRole ? filterRole.value : "";
  const userFilter = filterUser ? filterUser.value : "";

  filteredLeads = allLeads.filter(l => {
    const selectedUserId = filterUser?.value;

// If specific user selected
if (selectedUserId) {

  // show only that user's leads
  if (String(l.created_by) !== String(selectedUserId)) {
    
    // also include hierarchy
    if (
      String(l.manager_id) !== String(selectedUserId) &&
      String(l.employee_id) !== String(selectedUserId)
    ) {
      return false;
    }
  }
}


    // 🔵 ROLE DROPDOWN FILTER
    if (roleFilter && !userFilter) {
      if (l.creator_role !== roleFilter) return false;
    }

    // 🔵 SPECIFIC USER FILTER
    if (userFilter) {

      // MANAGER selected
      if (roleFilter === "manager") {
        if (
          l.created_by == userFilter ||   // manager own leads
          l.manager_id == userFilter      // employees under manager
        ) {
          return true;
        }
        return false;
      }

      // EMPLOYEE selected
      if (roleFilter === "employee") {
        if (
          l.created_by == userFilter || 
          l.employee_id == userFilter
        ) {
          return true;
        }
        return false;
      }

      // DEALER selected
      if (roleFilter === "dealer") {
        if (l.created_by == userFilter) return true;
        return false;
      }
    }

    // 🔵 STAGE FILTER
    if (stage && l.data?.loanStage !== stage) return false;

    // 🔵 DATE RANGE FILTER
    if (startDateFilter || endDateFilter) {
      const leadDate = l.data?.dateAndTime || l.created_at;
      if (!leadDate) return false;
      
      const leadDateObj = new Date(leadDate);
      const startDateObj = startDateFilter ? new Date(startDateFilter) : null;
      const endDateObj = endDateFilter ? new Date(endDateFilter) : null;
      
      // Set time to start/end of day for accurate comparison
      if (startDateObj) startDateObj.setHours(0, 0, 0, 0);
      if (endDateObj) endDateObj.setHours(23, 59, 59, 999);
      
      // Check if lead date is within range
      if (startDateObj && leadDateObj < startDateObj) return false;
      if (endDateObj && leadDateObj > endDateObj) return false;
    }

    // 🔵 SEARCH FILTER
    if (q) {
      const searchableText = JSON.stringify(l).toLowerCase();
      if (!searchableText.includes(q)) return false;
    }

    return true;
  });

  currentPage = 1;
  renderTable();
}


// const user = JSON.parse(localStorage.getItem("user"));

// fetch(`/api/leads?userId=${user.id}&role=${user.role}`)
//   .then(res => res.json())
//   .then(data => renderCases(data));

// Modal logic
const modalBackdrop = document.getElementById('leadModalBackdrop');
const modalContent = document.getElementById('modalContent');
const closeModalBtn = document.getElementById('closeModal');
function openModal(lead) {
  if (!lead) return;
  modalContent.textContent = JSON.stringify(lead, null, 2);
  modalBackdrop.style.display = 'flex';
}

// Events
if (searchInput) searchInput.addEventListener('input', () => { applyFilters(); });
if (filterStage) filterStage.addEventListener('change', () => { applyFilters(); });
if (rowsPerPageSelect) rowsPerPageSelect.addEventListener('change', () => { currentPage = 1; renderTable(); });
if (refreshBtn) refreshBtn.addEventListener('click', () => fetchLeads());

if (filterRole) filterRole.addEventListener("change", applyFilters);

// initial load
loadDealerMap().then(() => {
  fetchLeads();
});
