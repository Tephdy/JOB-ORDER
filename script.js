// =========================================================================
// CONFIGURATION & STATE (ZERO SAMPLE DATA)
// =========================================================================
const STORAGE_KEY = 'eves_residences_job_orders_v1';
const GAS_URL_STORAGE_KEY = 'eves_residences_maintenance_gas_url';
const TARGET_DRIVE_FOLDER_ID = '16qV9J2Nz6cYNXs4cri3_pBj4V0g6lT3N';

const DEFAULT_GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbzUaHldM6Iyp35H91I9HSdHgilZIkVE90ZAYvLmf9tP2Z0eHChWJAzRNpYVZW0IgJ5-2w/exec';

const PROPERTIES = [
  'ECO 1', 'ECO 2', 'GREEN', 'HOMEY', 'ADI',
  'KALAYAAN', 'PLEASANT', 'DREAM', 'PENTHAUZ'
];

let jobOrders = [];
let activePropertyTab = 'ECO 1';
let activeMainView = 'table'; // 'table' | 'calendar'
let calendarCursorDate = new Date(); // Tracks displayed year & month

// =========================================================================
// INITIALIZATION
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  loadFromStorage();
  loadGasEndpointUrl();
  initPropertyControls();
  setDefaultScheduledDate();
  updateNextJoPreview();
  renderPropertyTabs();
  refreshActiveView();
  updateKnownUnitsDatalist();
  startClock();

  await syncFromCloudOnLoad();
});

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    jobOrders = raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.error('Storage load error:', err);
    jobOrders = [];
  }
}

function saveToStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(jobOrders));
  updateNextJoPreview();
  updateKnownUnitsDatalist();
}

function getGasEndpointUrl() {
  const saved = (localStorage.getItem(GAS_URL_STORAGE_KEY) || '').trim();
  return saved || DEFAULT_GAS_WEB_APP_URL;
}

function loadGasEndpointUrl() {
  const input = document.getElementById('gasWebAppUrlInput');
  if (input) {
    input.value = getGasEndpointUrl();
  }
}

function saveGasEndpointUrl() {
  const input = document.getElementById('gasWebAppUrlInput');
  const url = (input.value || '').trim() || DEFAULT_GAS_WEB_APP_URL;
  input.value = url;
  localStorage.setItem(GAS_URL_STORAGE_KEY, url);
  showToast('Apps Script Web App URL saved');
}

function setSyncBadge(text, isWarning = false) {
  const badge = document.getElementById('syncStatusBadge');
  if (!badge) return;
  badge.innerHTML = `
    <span class="w-2 h-2 rounded-full ${isWarning ? 'bg-amber-300' : 'bg-emerald-400 animate-pulse'}"></span>
    ${escapeHtml(text)}
  `;
}

async function syncFromCloudOnLoad() {
  const gasUrl = getGasEndpointUrl();
  if (!gasUrl) return;

  try {
    setSyncBadge('Syncing with Sheets...');
    const res = await fetch(`${gasUrl}?action=load&property=ALL`);
    const data = await res.json();

    if (data && data.status === 'success' && Array.isArray(data.records)) {
      if (data.records.length > 0) {
        jobOrders = data.records;
        saveToStorage();
        renderPropertyTabs();
        refreshActiveView();
      }
      setSyncBadge('Drive & Sheets Synced');
    } else {
      setSyncBadge('Local Cache Active', true);
    }
  } catch (err) {
    console.warn('Cloud load fallback to local cache:', err);
    setSyncBadge('Local Cache Active', true);
  }
}

async function postToGas(payload) {
  const gasUrl = getGasEndpointUrl();
  if (!gasUrl) return { status: 'skipped' };

  const response = await fetch(gasUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify(payload)
  });
  return response.json();
}

function startClock() {
  const el = document.getElementById('clockDisplay');
  const tick = () => {
    const now = new Date();
    el.textContent =
      now.toLocaleDateString('en-PH', {
        month: 'short',
        day: '2-digit',
        year: 'numeric'
      }) +
      ' • ' +
      now.toLocaleTimeString('en-PH', {
        hour: '2-digit',
        minute: '2-digit'
      });
  };
  tick();
  setInterval(tick, 15000);
}

function setDefaultScheduledDate() {
  const today = toIsoDateString(new Date());
  document.getElementById('formScheduledDate').value = today;
}

function initPropertyControls() {
  const quickProp = document.getElementById('quickHistoryProp');
  const modalProp = document.getElementById('modalHistoryProp');
  PROPERTIES.forEach(prop => {
    quickProp.add(new Option(prop, prop));
    modalProp.add(new Option(prop, prop));
  });
}

function updateNextJoPreview() {
  const nextNum = jobOrders.length + 1;
  document.getElementById('joNumberPreview').textContent =
    'JO-' + String(nextNum).padStart(4, '0');
}

function updateKnownUnitsDatalist() {
  const datalist = document.getElementById('knownUnitsList');
  datalist.innerHTML = '';
  const uniqueUnits = [
    ...new Set(
      jobOrders
        .filter(j => j.property === document.getElementById('formProperty').value)
        .map(j => j.unit.trim().toUpperCase())
    )
  ];
  uniqueUnits.forEach(u => {
    const opt = document.createElement('option');
    opt.value = u;
    datalist.appendChild(opt);
  });
}

// =========================================================================
// RIBBON & VIEW SWITCHING (TABLE vs CUSTOM CALENDAR)
// =========================================================================
function switchRibbonTab(tabName) {
  ['home', 'calendar', 'history', 'cloud'].forEach(name => {
    const btn = document.getElementById(`ribTab-${name}`);
    const panel = document.getElementById(`ribbonPanel-${name}`);
    if (name === tabName) {
      btn.classList.add('border-[#156534]', 'text-[#156534]', 'font-semibold');
      btn.classList.remove('border-transparent');
      panel.classList.remove('hidden');
    } else {
      btn.classList.remove('border-[#156534]', 'text-[#156534]', 'font-semibold');
      btn.classList.add('border-transparent');
      panel.classList.add('hidden');
    }
  });

  if (tabName === 'calendar') {
    setMainView('calendar', false);
  }
}

function setMainView(viewName, syncRibbon = true) {
  activeMainView = viewName;

  const tableContainer = document.getElementById('printArea');
  const calendarContainer = document.getElementById('customCalendarView');
  const tableBtn = document.getElementById('viewBtn-table');
  const calBtn = document.getElementById('viewBtn-calendar');

  if (viewName === 'calendar') {
    tableContainer.classList.add('hidden');
    calendarContainer.classList.remove('hidden');

    calBtn.classList.add('bg-white', 'text-[#156534]', 'font-bold', 'shadow-2xs');
    calBtn.classList.remove('text-slate-600', 'font-semibold');
    tableBtn.classList.remove('bg-white', 'text-slate-800', 'font-bold', 'shadow-2xs');
    tableBtn.classList.add('text-slate-600', 'font-semibold');

    if (syncRibbon) {
      switchRibbonTab('calendar');
    }
    renderCalendar();
  } else {
    calendarContainer.classList.add('hidden');
    tableContainer.classList.remove('hidden');

    tableBtn.classList.add('bg-white', 'text-slate-800', 'font-bold', 'shadow-2xs');
    tableBtn.classList.remove('text-slate-600', 'font-semibold');
    calBtn.classList.remove('bg-white', 'text-[#156534]', 'font-bold', 'shadow-2xs');
    calBtn.classList.add('text-slate-600', 'font-semibold');

    renderTable();
  }
}

function refreshActiveView() {
  if (activeMainView === 'calendar') {
    renderCalendar();
  } else {
    renderTable();
  }
}

// =========================================================================
// CUSTOM INTERACTIVE CALENDAR LOGIC
// =========================================================================
function changeCalendarMonth(delta) {
  calendarCursorDate = new Date(
    calendarCursorDate.getFullYear(),
    calendarCursorDate.getMonth() + delta,
    1
  );
  renderCalendar();
}

function goToCurrentMonth() {
  calendarCursorDate = new Date();
  renderCalendar();
}

function syncCalendarScope(val) {
  const ribSelect = document.getElementById('calendarScopeSelect');
  const inlineSelect = document.getElementById('calendarScopeInline');
  if (ribSelect) ribSelect.value = val;
  if (inlineSelect) inlineSelect.value = val;
  renderCalendar();
}

function selectDateForNewJobOrder(isoDate) {
  const dateInput = document.getElementById('formScheduledDate');
  const unitInput = document.getElementById('formUnit');
  if (dateInput) {
    dateInput.value = isoDate;
  }
  if (unitInput) {
    unitInput.focus();
  }
  showToast(`Scheduled date set to ${formatShortDate(isoDate)}`);
}

function normalizeToIsoDate(dateStr) {
  if (!dateStr) return '';
  const s = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [dd, mm, yyyy] = s.split('/');
    return `${yyyy}-${mm}-${dd}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return toIsoDateString(d);
  }
  return '';
}

function toIsoDateString(d) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function renderCalendar() {
  const grid = document.getElementById('customCalendarGrid');
  const monthTitleEl = document.getElementById('calendarMonthTitle');
  const ribbonMonthLabelEl = document.getElementById('ribbonCalendarMonthLabel');
  if (!grid) return;

  const year = calendarCursorDate.getFullYear();
  const month = calendarCursorDate.getMonth();
  const monthLabel = new Date(year, month, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  });

  if (monthTitleEl) monthTitleEl.textContent = monthLabel;
  if (ribbonMonthLabelEl) ribbonMonthLabelEl.textContent = monthLabel;

  const scope = document.getElementById('calendarScopeInline')?.value || 'ACTIVE';
  const search = document.getElementById('searchInput').value.trim().toLowerCase();
  const taskFilter = document.getElementById('filterTaskType').value;
  const statusFilter = document.getElementById('filterStatus').value;

  const baseOrders =
    scope === 'ALL'
      ? jobOrders
      : jobOrders.filter(j => j.property === activePropertyTab);

  updateCounters(baseOrders);

  const filteredOrders = baseOrders.filter(item => {
    const matchesTask = taskFilter === 'ALL' || item.taskType === taskFilter;
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const matchesSearch =
      !search ||
      item.joNumber.toLowerCase().includes(search) ||
      item.unit.toLowerCase().includes(search) ||
      item.taskType.toLowerCase().includes(search) ||
      item.description.toLowerCase().includes(search) ||
      (item.fixLog && item.fixLog.toLowerCase().includes(search)) ||
      item.technician.toLowerCase().includes(search);
    return matchesTask && matchesStatus && matchesSearch;
  });

  // Group filtered orders by YYYY-MM-DD
  const ordersByDate = {};
  filteredOrders.forEach(item => {
    const iso = normalizeToIsoDate(item.scheduledDate);
    if (!iso) return;
    if (!ordersByDate[iso]) ordersByDate[iso] = [];
    ordersByDate[iso].push(item);
  });

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;
  const todayIso = toIsoDateString(new Date());

  let html = '';
  let monthJobCount = 0;
  let monthTotalCost = 0;

  for (let cellIdx = 0; cellIdx < totalCells; cellIdx++) {
    let cellDate;
    let isCurrentMonth = true;

    if (cellIdx < firstDayOfWeek) {
      const dayNum = prevMonthDays - firstDayOfWeek + cellIdx + 1;
      cellDate = new Date(year, month - 1, dayNum);
      isCurrentMonth = false;
    } else if (cellIdx >= firstDayOfWeek + daysInMonth) {
      const dayNum = cellIdx - (firstDayOfWeek + daysInMonth) + 1;
      cellDate = new Date(year, month + 1, dayNum);
      isCurrentMonth = false;
    } else {
      const dayNum = cellIdx - firstDayOfWeek + 1;
      cellDate = new Date(year, month, dayNum);
    }

    const iso = toIsoDateString(cellDate);
    const isToday = iso === todayIso;
    const dayJobs = ordersByDate[iso] || [];

    if (isCurrentMonth) {
      monthJobCount += dayJobs.length;
      dayJobs.forEach(j => {
        monthTotalCost += Number(j.cost) || 0;
      });
    }

    const cellBg = !isCurrentMonth
      ? 'bg-slate-50/80 text-slate-400'
      : isToday
        ? 'bg-emerald-50/40'
        : 'bg-white hover:bg-slate-50/60';

    const dayBadgeClass = isToday
      ? 'bg-[#156534] text-white font-bold px-2 py-0.5 rounded-full'
      : isCurrentMonth
        ? 'text-slate-700 font-semibold'
        : 'text-slate-400 font-medium';

    html += `
      <div class="min-h-[112px] p-1.5 flex flex-col justify-between group transition ${cellBg}">
        <div>
          <div class="flex items-center justify-between mb-1 px-0.5">
            <span class="text-[11px] ${dayBadgeClass}">${cellDate.getDate()}</span>
            <button type="button" onclick="selectDateForNewJobOrder('${iso}')" title="Schedule Job Order on ${formatShortDate(iso)}" class="opacity-0 group-hover:opacity-100 text-[10px] font-semibold text-[#156534] hover:bg-emerald-100 px-1.5 py-0.5 rounded transition cursor-pointer">
              + Add
            </button>
          </div>
          <div class="space-y-1 max-h-[96px] overflow-y-auto pr-0.5">
            ${dayJobs.map(job => renderCalendarEventChip(job, scope === 'ALL')).join('')}
          </div>
        </div>
      </div>
    `;
  }

  grid.innerHTML = html;

  const scopeText = scope === 'ALL' ? 'All Properties' : activePropertyTab;
  document.getElementById('footerRecordSummary').textContent =
    `${monthLabel}: ${monthJobCount} scheduled job order${monthJobCount === 1 ? '' : 's'} (${scopeText})`;
  document.getElementById('footerTotalCost').textContent =
    `Month Scheduled Cost: ₱${monthTotalCost.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function renderCalendarEventChip(job, showProperty) {
  const statusStyles = {
    'Pending': 'bg-amber-100/90 border-amber-300 text-amber-950 hover:bg-amber-200/80',
    'In Progress': 'bg-sky-100/90 border-sky-300 text-sky-950 hover:bg-sky-200/80',
    'Sent': 'bg-indigo-100/90 border-indigo-300 text-indigo-950 hover:bg-indigo-200/80',
    'Completed': 'bg-emerald-100/90 border-emerald-300 text-emerald-950 hover:bg-emerald-200/80',
    'Cancelled': 'bg-slate-200/90 border-slate-300 text-slate-600 line-through'
  };
  const cls = statusStyles[job.status] || statusStyles['Pending'];
  const prefix = showProperty ? `${escapeHtml(job.property)} • ` : '';

  return `
    <button type="button" onclick="openUpdateModal('${escapeAttr(job.id)}')" title="${escapeAttr(`${job.joNumber} | ${job.property} Unit ${job.unit} | ${job.taskType} (${job.status}) — ${job.description}`)}" class="w-full text-left px-1.5 py-1 rounded border text-[10px] leading-tight transition cursor-pointer block ${cls}">
      <div class="font-bold truncate">
        ${prefix}Unit ${escapeHtml(job.unit)} • ${escapeHtml(job.taskType)}
      </div>
      <div class="truncate opacity-80">
        ${escapeHtml(job.joNumber)}: ${escapeHtml(job.description)}
      </div>
    </button>
  `;
}

// =========================================================================
// EXPORT TO GOOGLE DRIVE (CLOUD)
// =========================================================================
async function exportToDrive() {
  if (jobOrders.length === 0) {
    showToast('No job orders available to export to Drive.');
    return;
  }

  const gasUrl = getGasEndpointUrl();
  if (!gasUrl) {
    switchRibbonTab('cloud');
    showToast('Please configure your Apps Script Web App URL first.');
    return;
  }

  const btn = document.getElementById('exportDriveBtn');
  const originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `
    <svg class="w-5 h-5 text-indigo-600 mb-0.5 animate-spin" fill="none" viewBox="0 0 24 24">
      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
    </svg>
    <span class="text-[11px] font-medium text-indigo-700">Exporting...</span>
    <span class="text-[9px] text-slate-400 leading-none mt-0.5">Cloud</span>
  `;

  try {
    const todayStr = new Date().toISOString().slice(0, 10);
    const payload = {
      action: 'exportMaintenanceToDrive',
      folderId: TARGET_DRIVE_FOLDER_ID,
      fileName: `Eves_Residences_Job_Orders_${todayStr}`,
      exportedAt: new Date().toISOString(),
      activeProperty: activePropertyTab,
      records: jobOrders
    };

    const result = await postToGas(payload);

    if (result.status === 'success') {
      setSyncBadge('Drive Exported');
      showToast(`Exported to Drive: ${result.fileName || 'Job Orders Report'}`);
      if (result.fileUrl && confirm('Exported to Google Drive! Open the exported spreadsheet now?')) {
        window.open(result.fileUrl, '_blank', 'noopener,noreferrer');
      }
    } else {
      throw new Error(result.message || 'Drive export failed');
    }
  } catch (err) {
    console.error('Export to Drive error:', err);
    setSyncBadge('Drive Sync Error', true);
    alert(
      'Could not export to Google Drive.\n\n' +
      'Verify that your Apps Script deployment is set to Execute as: Me and Who has access: Anyone.\n\n' +
      'Details: ' + err.message
    );
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalHtml;
  }
}

// =========================================================================
// FORM LOGIC
// =========================================================================
function syncSidebarPropertyToTab(prop) {
  activePropertyTab = prop;
  renderPropertyTabs();
  refreshActiveView();
  updateKnownUnitsDatalist();
  updateUnitHistoryBadge();
}

function updateUnitHistoryBadge() {
  const prop = document.getElementById('formProperty').value;
  const unit = document.getElementById('formUnit').value.trim().toUpperCase();
  const banner = document.getElementById('unitHistoryBanner');
  const text = document.getElementById('unitHistoryBannerText');

  if (!unit) {
    banner.classList.add('hidden');
    banner.classList.remove('flex');
    return;
  }

  const matches = jobOrders.filter(
    j => j.property === prop && j.unit.trim().toUpperCase() === unit
  );

  if (matches.length > 0) {
    banner.classList.remove('hidden');
    banner.classList.add('flex');
    text.textContent = `${matches.length} previous maintenance log${matches.length > 1 ? 's' : ''} found for ${prop} Unit ${unit}`;
  } else {
    banner.classList.add('hidden');
    banner.classList.remove('flex');
  }
}

async function handleCreateJobOrder(e) {
  e.preventDefault();

  const property = document.getElementById('formProperty').value;
  const unit = document.getElementById('formUnit').value.trim().toUpperCase();
  const taskType = document.getElementById('formTaskType').value;
  const priority = document.getElementById('formPriority').value;
  const scheduledDate = document.getElementById('formScheduledDate').value;
  const description = document.getElementById('formDescription').value.trim();
  const fixLog = document.getElementById('formFixLog').value.trim();
  const requestedBy = document.getElementById('formRequestedBy').value.trim() || 'Admin';
  const technician = document.getElementById('formTechnician').value.trim() || 'Unassigned';
  const cost = parseFloat(document.getElementById('formCost').value) || 0;

  const status = 'Pending';
  const joNumber = 'JO-' + String(jobOrders.length + 1).padStart(4, '0');
  const nowIso = new Date().toISOString();

  const historyEntries = [
    {
      timestamp: nowIso,
      action: 'Job Order Created',
      note: description,
      by: requestedBy
    }
  ];

  if (fixLog) {
    historyEntries.push({
      timestamp: nowIso,
      action: 'Initial Fix / Change Recorded',
      note: fixLog,
      by: technician !== 'Unassigned' ? technician : requestedBy
    });
  }

  const newOrder = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    joNumber,
    property,
    unit,
    taskType,
    priority,
    scheduledDate,
    description,
    fixLog,
    requestedBy,
    technician,
    cost,
    status,
    dateSent: '',
    createdAt: nowIso,
    completedDate: '',
    history: historyEntries
  };

  jobOrders.unshift(newOrder);
  saveToStorage();

  // Focus calendar month to the newly scheduled date if currently on Calendar view
  const parsedSched = normalizeToIsoDate(scheduledDate);
  if (parsedSched) {
    const [y, m] = parsedSched.split('-').map(Number);
    calendarCursorDate = new Date(y, m - 1, 1);
  }

  activePropertyTab = property;
  renderPropertyTabs();
  refreshActiveView();
  resetJobOrderForm(property);
  showToast(`${joNumber} logged for ${property} Unit ${unit}`);

  try {
    await postToGas({ action: 'save', record: newOrder });
    setSyncBadge('Drive & Sheets Synced');
  } catch (err) {
    console.warn('Background save sync failed:', err);
  }
}

function resetJobOrderForm(keepProperty) {
  const currentProp = keepProperty || document.getElementById('formProperty').value;
  document.getElementById('jobOrderForm').reset();
  document.getElementById('formProperty').value = currentProp;
  document.getElementById('formPriority').value = 'Normal';
  document.getElementById('formCost').value = 0;
  setDefaultScheduledDate();
  updateUnitHistoryBadge();
}

// =========================================================================
// PROPERTY TABS & TABLE RENDERING
// =========================================================================
function renderPropertyTabs() {
  const container = document.getElementById('propertyTabsContainer');
  container.innerHTML = '';

  PROPERTIES.forEach(prop => {
    const count = jobOrders.filter(j => j.property === prop).length;
    const isActive = activePropertyTab === prop;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.onclick = () => {
      activePropertyTab = prop;
      document.getElementById('formProperty').value = prop;
      renderPropertyTabs();
      refreshActiveView();
      updateKnownUnitsDatalist();
    };

    btn.className = isActive
      ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-[#e0f2fe] text-[#0369a1] border border-sky-200 transition shrink-0 flex items-center gap-1.5 cursor-pointer'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200/70 transition shrink-0 flex items-center gap-1.5 cursor-pointer';

    btn.innerHTML = `
      <span>${prop}</span>
      ${count > 0 ? `<span class="text-[10px] px-1.5 py-0.2 rounded-full ${isActive ? 'bg-sky-600 text-white' : 'bg-slate-300/70 text-slate-700'}">${count}</span>` : ''}
    `;
    container.appendChild(btn);
  });
}

function renderTable() {
  const tbody = document.getElementById('jobOrdersTableBody');
  const emptyState = document.getElementById('emptyState');
  const emptyStateText = document.getElementById('emptyStateText');

  const search = document.getElementById('searchInput').value.trim().toLowerCase();
  const taskFilter = document.getElementById('filterTaskType').value;
  const statusFilter = document.getElementById('filterStatus').value;

  const propertyOrders = jobOrders.filter(j => j.property === activePropertyTab);
  updateCounters(propertyOrders);

  const filtered = propertyOrders.filter(item => {
    const matchesTask = taskFilter === 'ALL' || item.taskType === taskFilter;
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const matchesSearch =
      !search ||
      item.joNumber.toLowerCase().includes(search) ||
      item.unit.toLowerCase().includes(search) ||
      item.taskType.toLowerCase().includes(search) ||
      item.description.toLowerCase().includes(search) ||
      (item.fixLog && item.fixLog.toLowerCase().includes(search)) ||
      item.technician.toLowerCase().includes(search);

    return matchesTask && matchesStatus && matchesSearch;
  });

  tbody.innerHTML = '';

  if (filtered.length === 0) {
    emptyState.classList.remove('hidden');
    emptyStateText.textContent = `No data in "${activePropertyTab}" tab.`;
  } else {
    emptyState.classList.add('hidden');
  }

  let totalCost = 0;

  filtered.forEach(item => {
    totalCost += Number(item.cost) || 0;

    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50/90 transition align-top';

    tr.innerHTML = `
      <td class="py-3 px-3.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
        ${escapeHtml(item.joNumber)}
      </td>
      <td class="py-3 px-3 whitespace-nowrap">
        <button onclick="openUnitHistoryModal('${escapeAttr(item.unit)}', '${escapeAttr(item.property)}')" title="View Unit Fix History" class="inline-flex items-center gap-1 font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-md transition cursor-pointer">
          <span>${escapeHtml(item.unit)}</span>
          <svg class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </button>
      </td>
      <td class="py-3 px-3 font-medium text-slate-800 whitespace-nowrap">
        ${escapeHtml(item.taskType)}
      </td>
      <td class="py-3 px-3 whitespace-nowrap">
        ${renderPriorityBadge(item.priority)}
      </td>
      <td class="py-3 px-3 whitespace-nowrap text-slate-600">
        ${formatShortDate(item.scheduledDate)}
      </td>
      <td class="py-3 px-3 max-w-xs">
        <div class="text-slate-800 font-medium">${escapeHtml(item.description)}</div>
        ${
          item.fixLog
            ? `<div class="mt-1.5 text-[11px] bg-emerald-50 border border-emerald-200/80 text-emerald-900 rounded-lg px-2.5 py-1.5">
                <span class="font-bold uppercase text-[10px] tracking-wide text-emerald-700 block">Fix / Change Log:</span>
                ${escapeHtml(item.fixLog)}
               </div>`
            : `<div class="mt-1 text-[11px] text-slate-400 italic">No fix log recorded yet</div>`
        }
      </td>
      <td class="py-3 px-3 whitespace-nowrap font-semibold text-slate-800">
        ₱${Number(item.cost).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </td>
      <td class="py-3 px-3 whitespace-nowrap text-slate-600">
        <div>${escapeHtml(item.technician)}</div>
        <div class="text-[10px] text-slate-400">Req: ${escapeHtml(item.requestedBy)}</div>
      </td>
      <td class="py-3 px-3 whitespace-nowrap">
        ${renderStatusBadge(item.status)}
      </td>
      <td class="py-3 px-3 whitespace-nowrap text-slate-600 font-mono text-[11px]">
        ${item.dateSent ? escapeHtml(formatShortDate(item.dateSent)) : '—'}
      </td>
      <td class="py-3 px-3.5 whitespace-nowrap text-right no-print">
        <div class="inline-flex items-center gap-1">
          <button onclick="regenerateJobOrderSlip('${escapeAttr(item.id)}')" title="Regenerate Job Order Form" class="px-2 py-1 rounded bg-[#64748b] hover:bg-[#475569] text-white font-semibold text-[11px] transition cursor-pointer">
            Regenerate
          </button>
          <button onclick="downloadJobOrderImage('${escapeAttr(item.id)}')" title="Download Job Order as PNG Image" class="px-2 py-1 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold text-[11px] transition cursor-pointer">
            Img
          </button>
          <button onclick="markJobOrderSent('${escapeAttr(item.id)}')" title="Mark Job Order as Sent" class="px-2 py-1 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-semibold text-[11px] transition cursor-pointer">
            Sent
          </button>
          <button onclick="openUpdateModal('${escapeAttr(item.id)}')" title="Edit Job Order & Log Fix" class="px-2 py-1 rounded bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-semibold text-[11px] transition cursor-pointer">
            Edit
          </button>
          <button onclick="deleteJobOrder('${escapeAttr(item.id)}')" title="Delete Record" class="px-2 py-1 rounded bg-[#dc2626] hover:bg-[#b91c1c] text-white font-semibold text-[11px] transition cursor-pointer">
            Del
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  document.getElementById('footerRecordSummary').textContent =
    `Showing ${filtered.length} of ${propertyOrders.length} record${propertyOrders.length === 1 ? '' : 's'} in ${activePropertyTab}`;
  document.getElementById('footerTotalCost').textContent =
    `Total Estimated Cost: ₱${totalCost.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function updateCounters(orders) {
  const pending = orders.filter(j => j.status === 'Pending').length;
  const inProgress = orders.filter(j => j.status === 'In Progress').length;
  const sent = orders.filter(j => j.status === 'Sent').length;
  const completed = orders.filter(j => j.status === 'Completed').length;

  document.getElementById('countPending').textContent = `${pending} Pending`;
  document.getElementById('countInProgress').textContent = `${inProgress} In Progress`;
  document.getElementById('countSent').textContent = `${sent} Sent`;
  document.getElementById('countCompleted').textContent = `${completed} Completed`;
}

function renderPriorityBadge(priority) {
  const map = {
    Low: 'bg-slate-100 text-slate-600',
    Normal: 'bg-blue-50 text-blue-700',
    High: 'bg-amber-100 text-amber-800',
    Urgent: 'bg-rose-100 text-rose-700 font-bold'
  };
  return `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium ${map[priority] || map.Normal}">${escapeHtml(priority)}</span>`;
}

function renderStatusBadge(status) {
  const map = {
    'Pending': 'bg-amber-100 text-amber-800',
    'In Progress': 'bg-sky-100 text-sky-800',
    'Sent': 'bg-indigo-100 text-indigo-800',
    'Completed': 'bg-emerald-100 text-emerald-800',
    'Cancelled': 'bg-slate-200 text-slate-600'
  };
  return `<span class="px-2.5 py-1 rounded-full text-[11px] font-semibold ${map[status] || 'bg-slate-100 text-slate-700'}">${escapeHtml(status)}</span>`;
}

// =========================================================================
// ROW ACTION 1: REGENERATE JOB ORDER SLIP (FORM LETTER PREVIEW)
// =========================================================================
function regenerateJobOrderSlip(id) {
  const item = jobOrders.find(j => j.id === id);
  if (!item) return;

  const nowIso = new Date().toISOString();
  if (!Array.isArray(item.history)) item.history = [];
  item.history.push({
    timestamp: nowIso,
    action: 'Job Order Form Regenerated',
    note: `Regenerated printable slip for ${item.joNumber}`,
    by: 'Admin'
  });
  saveToStorage();

  document.getElementById('slipModalTitle').textContent =
    `${item.joNumber} — ${item.property} Unit ${item.unit}`;

  const container = document.getElementById('joSlipPrintableContent');
  container.innerHTML = `
    <div class="border border-slate-300 p-6 bg-white max-w-xl mx-auto">
      <div class="mb-4 text-center">
        <img src="img/1.png" alt="Eve's Residences Header" onerror="this.style.display='none'" class="mx-auto max-h-20 object-contain mb-2" />
        <div class="text-base font-bold tracking-wide text-slate-900">EVE'S RESIDENCES — ${escapeHtml(item.property)}</div>
        <div class="text-xs font-semibold text-slate-600">MAINTENANCE JOB ORDER & UNIT SERVICE LOG</div>
      </div>

      <div class="grid grid-cols-2 gap-y-2 gap-x-6 py-3 border-y border-slate-300 text-xs mb-4">
        <div>Control No.: <strong>${escapeHtml(item.joNumber)}</strong></div>
        <div>Scheduled Date: <strong>${escapeHtml(formatShortDate(item.scheduledDate))}</strong></div>
        <div>Property / Branch: <strong>${escapeHtml(item.property)}</strong></div>
        <div>Unit No.: <strong>${escapeHtml(item.unit)}</strong></div>
        <div>Task Category: <strong>${escapeHtml(item.taskType)}</strong></div>
        <div>Priority Level: <strong>${escapeHtml(item.priority)}</strong></div>
        <div>Estimated Cost: <strong>₱${Number(item.cost).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong></div>
        <div>Current Status: <strong>${escapeHtml(item.status)}</strong></div>
      </div>

      <div class="mb-4">
        <div class="text-[11px] font-semibold text-slate-500 uppercase mb-1">Reported Issue / Scope of Work</div>
        <div class="p-3 bg-slate-50 border border-slate-200 rounded text-slate-900">
          <strong>${escapeHtml(item.description)}</strong>
        </div>
      </div>

      <div class="mb-6">
        <div class="text-[11px] font-semibold text-slate-500 uppercase mb-1">Unit Fix / Parts Replaced Log</div>
        <div class="p-3 bg-emerald-50/50 border border-emerald-200 rounded text-slate-900 min-h-[64px]">
          ${item.fixLog ? `<strong>${escapeHtml(item.fixLog)}</strong>` : 'Pending technician fix entry'}
        </div>
      </div>

      <div class="grid grid-cols-3 gap-4 pt-6 text-center text-[11px]">
        <div>
          <div class="pt-6"><strong>${escapeHtml(item.requestedBy)}</strong></div>
          <div class="text-slate-500 mt-1">Requested By</div>
        </div>
        <div>
          <div class="pt-6"><strong>${escapeHtml(item.technician)}</strong></div>
          <div class="text-slate-500 mt-1">Assigned Technician</div>
        </div>
        <div>
          <div class="pt-6"><strong>Operations</strong></div>
          <div class="text-slate-500 mt-1">Approved By</div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('slipDownloadImgBtn').onclick = () => downloadJobOrderImage(item.id);
  document.getElementById('slipMarkSentBtn').onclick = () => {
    markJobOrderSent(item.id);
    closeJoSlipModal();
  };

  document.getElementById('joSlipModal').classList.remove('hidden');
  showToast(`Regenerated ${item.joNumber}`);
}

function closeJoSlipModal() {
  document.getElementById('joSlipModal').classList.add('hidden');
}

function printJobOrderSlip() {
  const slipHtml = document.getElementById('joSlipPrintableContent').innerHTML;
  const win = window.open('', '_blank', 'width=850,height=950');
  if (!win) {
    window.print();
    return;
  }
  win.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Job Order Slip</title>
      <script src="https://cdn.tailwindcss.com"><\/script>
    </head>
    <body class="p-6 bg-white" onload="window.print();">
      ${slipHtml}
    </body>
    </html>
  `);
  win.document.close();
}

// =========================================================================
// ROW ACTION 2: IMG (EXPORT JOB ORDER SLIP AS PNG IMAGE)
// =========================================================================
function downloadJobOrderImage(id) {
  const item = jobOrders.find(j => j.id === id);
  if (!item) return;

  const canvas = document.getElementById('joExportCanvas');
  const ctx = canvas.getContext('2d');
  const W = 1000;
  const H = 1280;
  canvas.width = W;
  canvas.height = H;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  ctx.fillStyle = '#156534';
  ctx.fillRect(36, 36, W - 72, 110);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px Inter, Arial, sans-serif';
  ctx.fillText(`EVE'S RESIDENCES — ${item.property}`, 72, 86);
  ctx.font = '500 17px Inter, Arial, sans-serif';
  ctx.fillStyle = '#d1fae5';
  ctx.fillText('MAINTENANCE JOB ORDER & UNIT SERVICE RECORD', 72, 118);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px monospace';
  ctx.textAlign = 'right';
  ctx.fillText(item.joNumber, W - 72, 98);
  ctx.textAlign = 'left';

  let y = 195;
  const drawField = (label, value, xPos, yPos) => {
    ctx.fillStyle = '#64748b';
    ctx.font = '600 14px Inter, Arial, sans-serif';
    ctx.fillText(label.toUpperCase(), xPos, yPos);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.fillText(String(value || '—'), xPos, yPos + 26);
  };

  drawField('Property', item.property, 72, y);
  drawField('Unit Number', item.unit, 520, y);
  y += 75;
  drawField('Task Type', item.taskType, 72, y);
  drawField('Priority', item.priority, 520, y);
  y += 75;
  drawField('Scheduled Date', formatShortDate(item.scheduledDate), 72, y);
  drawField(
    'Estimated Cost',
    `PHP ${Number(item.cost).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
    520,
    y
  );
  y += 75;
  drawField('Status', item.status, 72, y);
  drawField('Date Sent', item.dateSent ? formatShortDate(item.dateSent) : 'Not yet sent', 520, y);

  y += 55;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, y);
  ctx.lineTo(W - 72, y);
  ctx.stroke();

  y += 38;
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 15px Inter, Arial, sans-serif';
  ctx.fillText('REPORTED ISSUE / SCOPE OF WORK', 72, y);
  y += 14;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(72, y, W - 144, 175);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(72, y, W - 144, 175);
  ctx.fillStyle = '#0f172a';
  ctx.font = '500 18px Inter, Arial, sans-serif';
  wrapCanvasText(ctx, item.description || '—', 94, y + 36, W - 188, 28, 5);

  y += 215;
  ctx.fillStyle = '#156534';
  ctx.font = 'bold 15px Inter, Arial, sans-serif';
  ctx.fillText('WHAT WAS CHANGED / FIXED IN UNIT (UNIT HISTORY LOG)', 72, y);
  y += 14;
  ctx.fillStyle = '#ecfdf5';
  ctx.fillRect(72, y, W - 144, 210);
  ctx.strokeStyle = '#a7f3d0';
  ctx.strokeRect(72, y, W - 144, 210);
  ctx.fillStyle = '#064e3b';
  ctx.font = '600 18px Inter, Arial, sans-serif';
  wrapCanvasText(
    ctx,
    item.fixLog || 'Pending technician fix entry',
    94,
    y + 36,
    W - 188,
    28,
    6
  );

  y += 285;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px Inter, Arial, sans-serif';
  ctx.fillText(item.requestedBy || 'Admin', 72, y);
  ctx.fillText(item.technician || 'Unassigned', 410, y);
  ctx.fillText('Operations', 710, y);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 14px Inter, Arial, sans-serif';
  ctx.fillText('Requested By', 72, y + 24);
  ctx.fillText('Assigned Technician', 410, y + 24);
  ctx.fillText('Approved By', 710, y + 24);

  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${item.joNumber}_${item.property.replace(/\s+/g, '_')}_Unit_${item.unit}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  showToast(`Downloaded PNG image for ${item.joNumber}`);
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = String(text).split(/\s+/);
  let line = '';
  let lineCount = 0;

  for (let n = 0; n < words.length; n++) {
    const testLine = line + words[n] + ' ';
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && n > 0) {
      ctx.fillText(line.trim(), x, y);
      line = words[n] + ' ';
      y += lineHeight;
      lineCount++;
      if (lineCount >= maxLines - 1) break;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), x, y);
}

// =========================================================================
// ROW ACTION 3: SENT (MARK JOB ORDER AS SENT & RECORD DATE SENT)
// =========================================================================
async function markJobOrderSent(id) {
  const idx = jobOrders.findIndex(j => j.id === id);
  if (idx === -1) return;

  const item = jobOrders[idx];
  const todayIsoDate = new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString();

  item.status = 'Sent';
  item.dateSent = todayIsoDate;
  if (!Array.isArray(item.history)) item.history = [];
  item.history.push({
    timestamp: nowIso,
    action: 'Marked as Sent',
    note: `Job order dispatched/sent on ${formatShortDate(todayIsoDate)}`,
    by: 'Admin'
  });

  saveToStorage();
  renderPropertyTabs();
  refreshActiveView();
  showToast(`${item.joNumber} marked as Sent (${formatShortDate(todayIsoDate)})`);

  try {
    await postToGas({ action: 'update', record: item });
    setSyncBadge('Drive & Sheets Synced');
  } catch (err) {
    console.warn('Background sent status sync failed:', err);
  }
}

// =========================================================================
// ROW ACTION 4: EDIT (UPDATE MODAL — LOG FIXES / STATUS / SCHEDULED DATE)
// =========================================================================
function openUpdateModal(id) {
  const item = jobOrders.find(j => j.id === id);
  if (!item) return;

  document.getElementById('editJoId').value = item.id;
  document.getElementById('modalUpdateTitle').textContent =
    `${item.joNumber} — ${item.property} Unit ${item.unit}`;
  document.getElementById('modalUpdateSubtitle').textContent =
    `${item.taskType} • Scheduled: ${formatShortDate(item.scheduledDate)}`;

  document.getElementById('editUnit').value = item.unit;
  document.getElementById('editTaskType').value = item.taskType;
  document.getElementById('editStatus').value = item.status;
  document.getElementById('editScheduledDate').value =
    normalizeToIsoDate(item.scheduledDate) || toIsoDateString(new Date());
  document.getElementById('editCost').value = item.cost;
  document.getElementById('editTechnician').value = item.technician;
  document.getElementById('editCompletedDate').value =
    normalizeToIsoDate(item.completedDate) || toIsoDateString(new Date());
  document.getElementById('editDescription').value = item.description || '';
  document.getElementById('editFixLog').value = item.fixLog || '';

  document.getElementById('updateLogModal').classList.remove('hidden');
}

function closeUpdateModal() {
  document.getElementById('updateLogModal').classList.add('hidden');
}

async function saveJobOrderUpdate(e) {
  e.preventDefault();
  const id = document.getElementById('editJoId').value;
  const idx = jobOrders.findIndex(j => j.id === id);
  if (idx === -1) return;

  const item = jobOrders[idx];
  const newUnit = document.getElementById('editUnit').value.trim().toUpperCase() || item.unit;
  const newTaskType = document.getElementById('editTaskType').value || item.taskType;
  const newStatus = document.getElementById('editStatus').value;
  const newScheduledDate = document.getElementById('editScheduledDate').value || item.scheduledDate;
  const newCost = parseFloat(document.getElementById('editCost').value) || 0;
  const newTech = document.getElementById('editTechnician').value.trim() || 'Unassigned';
  const newDate = document.getElementById('editCompletedDate').value;
  const newDescription = document.getElementById('editDescription').value.trim();
  const newFixLog = document.getElementById('editFixLog').value.trim();

  const nowIso = new Date().toISOString();
  if (!Array.isArray(item.history)) item.history = [];

  item.history.push({
    timestamp: nowIso,
    action: `Edited / Status: ${newStatus}`,
    note: newFixLog || `Updated schedule (${formatShortDate(newScheduledDate)}) & details`,
    by: newTech
  });

  item.unit = newUnit;
  item.taskType = newTaskType;
  item.status = newStatus;
  item.scheduledDate = newScheduledDate;
  item.cost = newCost;
  item.technician = newTech;
  item.completedDate = newDate;
  item.description = newDescription;
  item.fixLog = newFixLog;
  if (newStatus === 'Sent' && !item.dateSent) {
    item.dateSent = new Date().toISOString().split('T')[0];
  }

  saveToStorage();
  renderPropertyTabs();
  refreshActiveView();
  closeUpdateModal();
  showToast(`Updated ${item.joNumber} & saved to Unit ${item.unit} history`);

  try {
    await postToGas({ action: 'update', record: item });
    setSyncBadge('Drive & Sheets Synced');
  } catch (err) {
    console.warn('Background update sync failed:', err);
  }
}

// =========================================================================
// ROW ACTION 5: DEL (DELETE JOB ORDER)
// =========================================================================
async function deleteJobOrder(id) {
  const item = jobOrders.find(j => j.id === id);
  if (!item) return;
  if (!confirm(`Delete ${item.joNumber} (${item.property} Unit ${item.unit})?`)) return;

  jobOrders = jobOrders.filter(j => j.id !== id);
  saveToStorage();
  renderPropertyTabs();
  refreshActiveView();
  showToast(`Deleted ${item.joNumber}`);

  try {
    await postToGas({ action: 'delete', id: item.id, joNumber: item.joNumber });
    setSyncBadge('Drive & Sheets Synced');
  } catch (err) {
    console.warn('Background delete sync failed:', err);
  }
}

// =========================================================================
// UNIT HISTORY & FIX / CHANGE LOG MODAL
// =========================================================================
function openUnitHistoryModal(unit = '', prop = 'ALL') {
  document.getElementById('modalHistoryProp').value = prop || 'ALL';
  document.getElementById('modalHistoryUnitSearch').value = unit || '';
  renderUnitHistoryTimeline();
  document.getElementById('unitHistoryModal').classList.remove('hidden');
}

function closeUnitHistoryModal() {
  document.getElementById('unitHistoryModal').classList.add('hidden');
}

function renderUnitHistoryTimeline() {
  const prop = document.getElementById('modalHistoryProp').value;
  const unitQuery = document.getElementById('modalHistoryUnitSearch').value.trim().toUpperCase();
  const container = document.getElementById('unitHistoryTimelineContainer');

  const matchingOrders = jobOrders.filter(item => {
    const propMatch = prop === 'ALL' || item.property === prop;
    const unitMatch = !unitQuery || item.unit.toUpperCase().includes(unitQuery);
    return propMatch && unitMatch;
  });

  const totalSpend = matchingOrders.reduce((sum, j) => sum + (Number(j.cost) || 0), 0);
  document.getElementById('historyTotalJobs').textContent =
    `${matchingOrders.length} Job Order${matchingOrders.length === 1 ? '' : 's'}`;
  document.getElementById('historyTotalSpend').textContent =
    `Total Unit Spend: ₱${totalSpend.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (matchingOrders.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 text-slate-400 text-xs">
        No maintenance history or fix logs match the selected filter.
      </div>
    `;
    return;
  }

  container.innerHTML = matchingOrders.map(order => `
    <div class="border border-slate-200 rounded-xl p-4 bg-slate-50/60">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
        <div class="flex items-center gap-2">
          <span class="font-mono font-bold text-xs bg-slate-800 text-white px-2 py-0.5 rounded">${escapeHtml(order.joNumber)}</span>
          <span class="font-bold text-xs text-indigo-800 bg-indigo-100 px-2.5 py-0.5 rounded">${escapeHtml(order.property)} • Unit ${escapeHtml(order.unit)}</span>
          <span class="font-semibold text-xs text-slate-700">${escapeHtml(order.taskType)}</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs font-bold text-slate-800">₱${Number(order.cost).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
          ${renderStatusBadge(order.status)}
        </div>
      </div>

      <div class="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        <div class="bg-white p-3 rounded-lg border border-slate-200/70">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Reported Issue</span>
          <p class="text-slate-700">${escapeHtml(order.description)}</p>
          <div class="mt-2 text-[11px] text-slate-400">
            Scheduled: ${formatShortDate(order.scheduledDate)} • Req by: ${escapeHtml(order.requestedBy)}
          </div>
        </div>

        <div class="bg-emerald-50/70 p-3 rounded-lg border border-emerald-200">
          <span class="text-[10px] font-bold uppercase tracking-wider text-emerald-700 block mb-1">What Was Changed / Fixed</span>
          <p class="text-emerald-950 font-medium">
            ${order.fixLog ? escapeHtml(order.fixLog) : '<span class="italic text-emerald-700/70">Pending technician fix entry</span>'}
          </p>
          <div class="mt-2 text-[11px] text-emerald-800/80">
            Tech: ${escapeHtml(order.technician)} ${order.completedDate ? '• Logged: ' + formatShortDate(order.completedDate) : ''}
          </div>
        </div>
      </div>

      ${
        Array.isArray(order.history) && order.history.length > 0
          ? `<div class="mt-3 pt-2.5 border-t border-slate-200/70">
              <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">Audit Trail</span>
              <div class="space-y-1.5">
                ${order.history.map(h => `
                  <div class="text-[11px] flex items-start gap-2 text-slate-600">
                    <span class="w-1.5 h-1.5 rounded-full bg-indigo-500 mt-1.5 shrink-0"></span>
                    <div>
                      <span class="font-semibold text-slate-800">${escapeHtml(h.action)}</span>
                      <span class="text-slate-400">(${formatDateTime(h.timestamp)} by ${escapeHtml(h.by)})</span>:
                      <span>${escapeHtml(h.note)}</span>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>`
          : ''
      }
    </div>
  `).join('');
}

// =========================================================================
// IMPORT / EXPORT / PRINT / CLEAR
// =========================================================================
function exportCSV() {
  if (jobOrders.length === 0) {
    showToast('No job orders available to export.');
    return;
  }

  const headers = [
    'JO Number', 'Property', 'Unit', 'Task Type', 'Priority',
    'Scheduled Date', 'Description', 'Fix / Change Log',
    'Cost Estimate (PHP)', 'Requested By', 'Technician', 'Status', 'Date Sent', 'Completed Date'
  ];

  const rows = jobOrders.map(j => [
    j.joNumber, j.property, j.unit, j.taskType, j.priority,
    formatShortDate(j.scheduledDate), j.description, j.fixLog || '',
    j.cost, j.requestedBy, j.technician, j.status,
    j.dateSent ? formatShortDate(j.dateSent) : '',
    j.completedDate ? formatShortDate(j.completedDate) : ''
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map(r => r.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
  ].join('\n');

  downloadBlob(
    csvContent,
    `Eves_Residences_Job_Orders_${new Date().toISOString().slice(0, 10)}.csv`,
    'text/csv;charset=utf-8;'
  );
  showToast('Exported Job Orders CSV');
}

function exportJSONBackup() {
  const json = JSON.stringify(jobOrders, null, 2);
  downloadBlob(
    json,
    `Eves_Residences_Maintenance_Backup_${new Date().toISOString().slice(0, 10)}.json`,
    'application/json'
  );
  showToast('Downloaded JSON backup');
}

function importJSONBackup(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed)) throw new Error('Invalid JSON structure');
      jobOrders = parsed;
      saveToStorage();
      renderPropertyTabs();
      refreshActiveView();
      showToast(`Imported ${jobOrders.length} job orders`);
      await postToGas({ action: 'save', records: jobOrders });
    } catch (err) {
      alert('Invalid backup file format.');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

async function clearAllRecords() {
  if (jobOrders.length === 0) {
    showToast('Database is already empty.');
    return;
  }
  if (!confirm('Clear ALL maintenance job orders and unit history logs? This cannot be undone.')) return;
  jobOrders = [];
  saveToStorage();
  renderPropertyTabs();
  refreshActiveView();
  showToast('All records cleared');

  try {
    await postToGas({ action: 'clearTab', tab: 'ALL' });
  } catch (err) {
    console.warn('Cloud clear sync failed:', err);
  }
}

function printActiveView() {
  window.print();
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// =========================================================================
// HELPERS
// =========================================================================
function formatShortDate(dateStr) {
  if (!dateStr) return '—';
  const s = String(dateStr).trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
  const parts = s.split('-');
  if (parts.length !== 3) return s;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return (
    d.toLocaleDateString('en-PH', { month: 'short', day: '2-digit', year: 'numeric' }) +
    ' ' +
    d.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })
  );
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(str) {
  return String(str ?? '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

let toastTimeout;
function showToast(msg) {
  const toast = document.getElementById('toast');
  document.getElementById('toastMessage').textContent = msg;
  toast.classList.remove('translate-y-20', 'opacity-0');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toast.classList.add('translate-y-20', 'opacity-0');
  }, 3000);
}