// =========================================================================
// CONFIGURATION & STATE (ZERO SAMPLE DATA)
// =========================================================================
const STORAGE_KEY = 'eves_residences_job_orders_v1';
const GAS_URL_STORAGE_KEY = 'eves_residences_maintenance_gas_url';
const TARGET_DRIVE_FOLDER_ID = '16qV9J2Nz6cYNXs4cri3_pBj4V0g6lT3N';

const DEFAULT_GAS_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbxY__gPX3sApRVniQhWRbyJBT230PkI7z0K5JWqTJsbTUkz0L-_GmBDXPIrYM1vZdSvwA/exec';

const PROPERTIES = [
  'PARKING', 'ADI', 'ECO 1', 'ECO 2', 'GREEN',
  'HOMEY', 'KALAYAAN', 'PLEASANT', 'B&B', 'DREAM', 'PENTHAUZ'
];

const VALID_STATUSES = ['Pending', 'In Progress', 'Sent', 'Completed', 'Cancelled'];

let jobOrders = [];
let activePropertyTab = 'ECO 1';
let activeMainView = 'table'; // 'table' | 'calendar'
let calendarCursorDate = new Date();

// =========================================================================
// INITIALIZATION
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  loadFromStorage();
  loadGasEndpointUrl();
  initPropertyControls();
  setDefaultFormDates();
  updateNextJoPreview();
  renderPropertyTabs();
  refreshActiveView();
  updateKnownUnitsDatalist();
  startClock();

  await syncFromCloudOnLoad();
});

function sanitizeStatus(rawStatus) {
  const s = String(rawStatus || '').trim();
  const found = VALID_STATUSES.find(v => v.toLowerCase() === s.toLowerCase());
  return found || 'Pending';
}

function normalizePropertyName(rawProp) {
  const p = String(rawProp || 'ECO 1').trim().toUpperCase();
  if (p === 'BNB' || p === 'B&B' || p === 'BED AND BATH') return 'B&B';
  return p;
}

function sanitizeRecord(item, idx = 0) {
  const repairIso =
    normalizeToIsoDate(item.repairDate || item.scheduledDate) ||
    toIsoDateString(new Date());
  const assessmentIso = normalizeToIsoDate(item.assessmentDate);
  const dateSentIso = normalizeToIsoDate(item.dateSent);
  const completedIso = normalizeToIsoDate(item.completedDate);

  let technician = String(item.technician || 'Unassigned').trim();
  let fixLog = String(item.fixLog || '').trim();

  // Guard against legacy shifted rows where JAY DE GUZMAN was stored in fixLog
  if ((!technician || technician.toLowerCase() === 'unassigned') && fixLog && /jay de guzman/i.test(fixLog)) {
    technician = fixLog;
    fixLog = '';
  }

  return {
    id: String(item.id || `jo_${Date.now()}_${idx}`),
    joNumber: String(item.joNumber || `JO-${String(idx + 1).padStart(4, '0')}`).trim(),
    property: normalizePropertyName(item.property),
    unit: String(item.unit || '').trim().toUpperCase(),
    tenantName: String(item.tenantName || '').trim(),
    contactNumber: String(item.contactNumber || '').replace(/^'/, '').trim(),
    taskType: String(item.taskType || 'Other').trim(),
    priority: String(item.priority || 'Normal').trim(),
    assessmentDate: assessmentIso,
    repairDate: repairIso,
    scheduledDate: repairIso,
    description: String(item.description || '').trim(),
    fixLog: fixLog,
    cost: Number(item.cost) || 0,
    requestedBy: String(item.requestedBy || 'Admin').trim(),
    technician: technician || 'Unassigned',
    status: sanitizeStatus(item.status),
    dateSent: dateSentIso,
    completedDate: completedIso,
    createdAt: String(item.createdAt || new Date().toISOString()),
    history: Array.isArray(item.history) ? item.history : []
  };
}

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    jobOrders = Array.isArray(parsed) ? parsed.map((r, i) => sanitizeRecord(r, i)) : [];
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
    <span class="w-2 h-2 rounded-full ${isWarning ? 'bg-amber-300' : 'bg-emerald-300 animate-pulse'}"></span>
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
        jobOrders = data.records.map((r, i) => sanitizeRecord(r, i));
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
  if (!el) return;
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

function setDefaultFormDates() {
  const today = toIsoDateString(new Date());
  document.getElementById('formAssessmentDate').value = today;
  document.getElementById('formRepairDate').value = today;
}

function initPropertyControls() {
  const quickProp = document.getElementById('quickHistoryProp');
  const modalProp = document.getElementById('modalHistoryProp');
  PROPERTIES.forEach(prop => {
    quickProp.add(new Option(prop, prop));
    modalProp.add(new Option(prop, prop));
  });
}

function getNextJoNumber() {
  let maxNum = 0;
  jobOrders.forEach(j => {
    const match = String(j.joNumber || '').match(/JO-(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  });
  const nextNum = Math.max(maxNum + 1, jobOrders.length + 1);
  return 'JO-' + String(nextNum).padStart(4, '0');
}

function updateNextJoPreview() {
  document.getElementById('joNumberPreview').textContent = getNextJoNumber();
}

function updateKnownUnitsDatalist() {
  const datalist = document.getElementById('knownUnitsList');
  datalist.innerHTML = '';
  const propVal = normalizePropertyName(document.getElementById('formProperty').value);
  const uniqueUnits = [
    ...new Set(
      jobOrders
        .filter(j => normalizePropertyName(j.property) === propVal && j.unit)
        .map(j => String(j.unit).trim().toUpperCase())
    )
  ];
  uniqueUnits.forEach(u => {
    const opt = document.createElement('option');
    opt.value = u;
    datalist.appendChild(opt);
  });
}

// =========================================================================
// RIBBON & VIEW SWITCHING (ALWAYS KEEPING PROPERTY TABS VISIBLE)
// =========================================================================
function switchRibbonTab(tabName) {
  ['home', 'calendar', 'history', 'cloud'].forEach(name => {
    const btn = document.getElementById(`ribTab-${name}`);
    const panel = document.getElementById(`ribbonPanel-${name}`);
    if (!btn || !panel) return;
    if (name === tabName) {
      btn.classList.add('border-[#0284c7]', 'text-[#0284c7]', 'font-semibold');
      btn.classList.remove('border-transparent');
      panel.classList.remove('hidden');
    } else {
      btn.classList.remove('border-[#0284c7]', 'text-[#0284c7]', 'font-semibold');
      btn.classList.add('border-transparent');
      panel.classList.add('hidden');
    }
  });

  renderPropertyTabs();
  if (tabName === 'calendar') {
    setMainView('calendar', false);
  } else if (tabName === 'home') {
    setMainView('table', false);
  }
}

function setMainView(viewName, syncRibbon = true) {
  activeMainView = viewName;

  const tableContainer = document.getElementById('printArea');
  const calendarContainer = document.getElementById('customCalendarView');
  const tableBtn = document.getElementById('viewBtn-table');
  const calBtn = document.getElementById('viewBtn-calendar');

  renderPropertyTabs();

  if (viewName === 'calendar') {
    tableContainer.classList.add('hidden');
    calendarContainer.classList.remove('hidden');

    calBtn.classList.add('bg-white', 'text-[#0284c7]', 'font-bold', 'shadow-2xs');
    calBtn.classList.remove('text-slate-600', 'font-semibold');
    tableBtn.classList.remove('bg-white', 'text-slate-900', 'font-bold', 'shadow-2xs');
    tableBtn.classList.add('text-slate-600', 'font-semibold');

    if (syncRibbon) {
      switchRibbonTab('calendar');
    }
    renderCalendar();
  } else {
    calendarContainer.classList.add('hidden');
    tableContainer.classList.remove('hidden');

    tableBtn.classList.add('bg-white', 'text-slate-900', 'font-bold', 'shadow-2xs');
    tableBtn.classList.remove('text-slate-600', 'font-semibold');
    calBtn.classList.remove('bg-white', 'text-[#0284c7]', 'font-bold', 'shadow-2xs');
    calBtn.classList.add('text-slate-600', 'font-semibold');

    renderTable();
  }
}

function refreshActiveView() {
  renderPropertyTabs();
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
  const repairInput = document.getElementById('formRepairDate');
  const unitInput = document.getElementById('formUnit');
  if (repairInput) repairInput.value = isoDate;
  if (unitInput) unitInput.focus();
  showToast(`Scheduled date set to ${formatShortDate(isoDate)}`);
}

function normalizeToIsoDate(dateStr) {
  if (!dateStr) return '';
  const s = String(dateStr).trim();
  if (!s || s === '—' || s.includes('1899')) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    const [dd, mm, yyyy] = s.split('/');
    return `${yyyy}-${mm}-${dd}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime()) && d.getFullYear() > 1900) {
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
      : jobOrders.filter(j => normalizePropertyName(j.property) === activePropertyTab);

  updateCounters(baseOrders);

  const filteredOrders = baseOrders.filter(item => {
    const matchesTask = taskFilter === 'ALL' || item.taskType === taskFilter;
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const matchesSearch =
      !search ||
      String(item.joNumber || '').toLowerCase().includes(search) ||
      String(item.unit || '').toLowerCase().includes(search) ||
      (item.tenantName && item.tenantName.toLowerCase().includes(search)) ||
      (item.contactNumber && item.contactNumber.toLowerCase().includes(search)) ||
      String(item.taskType || '').toLowerCase().includes(search) ||
      String(item.description || '').toLowerCase().includes(search) ||
      (item.fixLog && item.fixLog.toLowerCase().includes(search)) ||
      String(item.technician || '').toLowerCase().includes(search);
    return matchesTask && matchesStatus && matchesSearch;
  });

  const ordersByDate = {};
  filteredOrders.forEach(item => {
    const iso = normalizeToIsoDate(item.repairDate || item.scheduledDate);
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
      <div class="min-h-[116px] p-1.5 flex flex-col justify-between group transition ${cellBg}">
        <div>
          <div class="flex items-center justify-between mb-1 px-0.5">
            <span class="text-xs ${dayBadgeClass}">${cellDate.getDate()}</span>
            <button type="button" onclick="selectDateForNewJobOrder('${iso}')" title="Set Scheduled Date on ${formatShortDate(iso)}" class="opacity-0 group-hover:opacity-100 text-[11px] font-semibold text-[#156534] hover:bg-emerald-100 px-1.5 py-0.5 rounded transition cursor-pointer">
              + Add
            </button>
          </div>
          <div class="space-y-1 max-h-[100px] overflow-y-auto pr-0.5">
            ${dayJobs.map(job => renderCalendarEventChip(job, scope === 'ALL')).join('')}
          </div>
        </div>
      </div>
    `;
  }

  grid.innerHTML = html;

  const scopeText = scope === 'ALL' ? 'All Properties' : activePropertyTab;
  document.getElementById('footerRecordSummary').textContent =
    `${monthLabel}: ${monthJobCount} repair job order${monthJobCount === 1 ? '' : 's'} (${scopeText})`;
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
  const tenantPart = job.tenantName ? ` (${escapeHtml(job.tenantName)})` : '';

  return `
    <button type="button" onclick="openUpdateModal('${escapeAttr(job.id)}')" title="${escapeAttr(`${job.joNumber} | ${job.property} Unit ${job.unit} | Tenant: ${job.tenantName || '—'} | ${job.taskType} (${job.status})`)}" class="w-full text-left px-2 py-1 rounded border text-xs leading-snug transition cursor-pointer block ${cls}">
      <div class="font-bold truncate">
        ${prefix}Unit ${escapeHtml(job.unit)}${tenantPart}
      </div>
      <div class="truncate opacity-85">
        ${escapeHtml(job.joNumber)} • ${escapeHtml(job.taskType)}: ${escapeHtml(job.description)}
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
    <svg class="w-4 h-4 text-indigo-600 animate-spin mb-0.5" fill="none" viewBox="0 0 24 24">
      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
    </svg>
    <span class="text-xs font-semibold leading-tight">Exporting...</span>
    <span class="text-[11px] text-slate-500 leading-tight">Cloud</span>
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
  activePropertyTab = normalizePropertyName(prop);
  renderPropertyTabs();
  refreshActiveView();
  updateKnownUnitsDatalist();
  updateUnitHistoryBadge();
}

function updateUnitHistoryBadge() {
  const prop = normalizePropertyName(document.getElementById('formProperty').value);
  const unit = document.getElementById('formUnit').value.trim().toUpperCase();
  const banner = document.getElementById('unitHistoryBanner');
  const text = document.getElementById('unitHistoryBannerText');

  if (!unit) {
    banner.classList.add('hidden');
    banner.classList.remove('flex');
    return;
  }

  const matches = jobOrders.filter(
    j => normalizePropertyName(j.property) === prop && String(j.unit || '').trim().toUpperCase() === unit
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

  const property = normalizePropertyName(document.getElementById('formProperty').value);
  const unit = document.getElementById('formUnit').value.trim().toUpperCase();
  const tenantName = document.getElementById('formTenantName').value.trim();
  const contactNumber = document.getElementById('formContactNumber').value.trim();
  const taskType = document.getElementById('formTaskType').value;
  const priority = document.getElementById('formPriority').value;
  const assessmentDate = document.getElementById('formAssessmentDate').value;
  const repairDate = document.getElementById('formRepairDate').value;
  const description = document.getElementById('formDescription').value.trim();
  const fixLog = document.getElementById('formFixLog').value.trim();
  const requestedBy = document.getElementById('formRequestedBy').value.trim() || tenantName || 'Admin';
  const technician = document.getElementById('formTechnician').value.trim() || 'Unassigned';
  const cost = parseFloat(document.getElementById('formCost').value) || 0;

  const status = 'Pending';
  const joNumber = getNextJoNumber();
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

  const newOrder = sanitizeRecord({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    joNumber,
    property,
    unit,
    tenantName,
    contactNumber,
    taskType,
    priority,
    assessmentDate,
    repairDate,
    scheduledDate: repairDate,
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
  });

  jobOrders.unshift(newOrder);
  saveToStorage();

  const parsedRepair = normalizeToIsoDate(repairDate);
  if (parsedRepair) {
    const [y, m] = parsedRepair.split('-').map(Number);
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
  const currentProp = normalizePropertyName(keepProperty || document.getElementById('formProperty').value);
  document.getElementById('jobOrderForm').reset();
  document.getElementById('formProperty').value = currentProp;
  document.getElementById('formPriority').value = 'Normal';
  document.getElementById('formCost').value = 0;
  setDefaultFormDates();
  updateUnitHistoryBadge();
}

// =========================================================================
// PROPERTY TABS & TABLE RENDERING
// =========================================================================
function renderPropertyTabs() {
  const container = document.getElementById('propertyTabsContainer');
  if (!container) return;
  container.innerHTML = '';

  PROPERTIES.forEach(prop => {
    const count = jobOrders.filter(j => normalizePropertyName(j.property) === prop).length;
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
      ? 'px-3 py-1.5 rounded-md text-xs font-bold bg-[#e0f2fe] text-[#0369a1] border border-sky-200 transition shrink-0 flex items-center gap-1.5 cursor-pointer'
      : 'px-3 py-1.5 rounded-md text-xs font-semibold bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 transition shrink-0 flex items-center gap-1.5 cursor-pointer';

    btn.innerHTML = `
      <span>${escapeHtml(prop)}</span>
      ${count > 0 ? `<span class="text-[11px] px-1.5 py-0.5 rounded-full ${isActive ? 'bg-sky-600 text-white' : 'bg-slate-200 text-slate-700'}">${count}</span>` : ''}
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

  const propertyOrders = jobOrders.filter(j => normalizePropertyName(j.property) === activePropertyTab);
  updateCounters(propertyOrders);

  const filtered = propertyOrders.filter(item => {
    const matchesTask = taskFilter === 'ALL' || item.taskType === taskFilter;
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const matchesSearch =
      !search ||
      String(item.joNumber || '').toLowerCase().includes(search) ||
      String(item.unit || '').toLowerCase().includes(search) ||
      (item.tenantName && item.tenantName.toLowerCase().includes(search)) ||
      (item.contactNumber && item.contactNumber.toLowerCase().includes(search)) ||
      String(item.taskType || '').toLowerCase().includes(search) ||
      String(item.description || '').toLowerCase().includes(search) ||
      (item.fixLog && item.fixLog.toLowerCase().includes(search)) ||
      String(item.technician || '').toLowerCase().includes(search);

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

    const repairVal = item.repairDate || item.scheduledDate;
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-50/90 transition align-top';

    tr.innerHTML = `
      <td class="py-3 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
        ${escapeHtml(item.joNumber)}
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap">
        <button onclick="openUnitHistoryModal('${escapeAttr(item.unit)}', '${escapeAttr(item.property)}')" title="View Unit Fix History" class="inline-flex items-center gap-1 font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-md transition cursor-pointer">
          <span>${escapeHtml(item.unit)}</span>
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </button>
      </td>
      <td class="py-3 px-3 whitespace-nowrap">
        <div class="font-semibold text-slate-800">${escapeHtml(item.tenantName || '—')}</div>
        <div class="text-xs text-slate-500 font-mono">${escapeHtml(item.contactNumber || '—')}</div>
      </td>
      <td class="py-3 px-3 font-medium text-slate-800 whitespace-nowrap">
        ${escapeHtml(item.taskType)}
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap">
        ${renderPriorityBadge(item.priority)}
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap text-slate-600 font-mono text-xs">
        ${formatShortDate(item.assessmentDate)}
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap text-slate-700 font-medium font-mono text-xs">
        ${formatShortDate(repairVal)}
      </td>
      <td class="py-3 px-3 min-w-[220px] max-w-[280px]">
        <div class="text-slate-800 font-medium leading-snug">${escapeHtml(item.description || '—')}</div>
        ${
          item.fixLog
            ? `<div class="mt-1.5 text-xs bg-emerald-50 border border-emerald-200/80 text-emerald-900 rounded-md px-2.5 py-1 leading-snug">
                <span class="font-bold text-xs text-emerald-700 mr-1">Fix Log:</span>${escapeHtml(item.fixLog)}
               </div>`
            : `<div class="mt-1 text-xs text-slate-400 italic">No fix log recorded yet</div>`
        }
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap font-semibold text-slate-800">
        ₱${Number(item.cost).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap text-slate-700">
        <div class="font-medium">${escapeHtml(item.technician)}</div>
        <div class="text-xs text-slate-500">Req: ${escapeHtml(item.requestedBy)}</div>
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap">
        ${renderStatusBadge(item.status)}
      </td>
      <td class="py-3 px-2.5 whitespace-nowrap text-slate-600 font-mono text-xs">
        ${item.dateSent ? escapeHtml(formatShortDate(item.dateSent)) : '—'}
      </td>
      <td class="py-3 px-3 whitespace-nowrap text-right no-print">
        <div class="inline-flex items-center gap-1">
          <button onclick="regenerateJobOrderSlip('${escapeAttr(item.id)}')" title="Regenerate Job Order Form" class="px-2.5 py-1 rounded bg-[#64748b] hover:bg-[#475569] text-white font-semibold text-xs transition cursor-pointer">
            Regenerate
          </button>
          <button onclick="downloadJobOrderImage('${escapeAttr(item.id)}')" title="Download Job Order as PNG Image" class="px-2.5 py-1 rounded bg-[#047857] hover:bg-[#065f46] text-white font-semibold text-xs transition cursor-pointer">
            Img
          </button>
          <button onclick="markJobOrderSent('${escapeAttr(item.id)}')" title="Mark Job Order as Sent" class="px-2.5 py-1 rounded bg-[#16a34a] hover:bg-[#15803d] text-white font-semibold text-xs transition cursor-pointer">
            Sent
          </button>
          <button onclick="openUpdateModal('${escapeAttr(item.id)}')" title="Edit Job Order & Log Fix" class="px-2.5 py-1 rounded bg-[#0284c7] hover:bg-[#0369a1] text-white font-semibold text-xs transition cursor-pointer">
            Edit
          </button>
          <button onclick="deleteJobOrder('${escapeAttr(item.id)}')" title="Delete Record" class="px-2.5 py-1 rounded bg-[#dc2626] hover:bg-[#b91c1c] text-white font-semibold text-xs transition cursor-pointer">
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
  const pending = orders.filter(j => sanitizeStatus(j.status) === 'Pending').length;
  const inProgress = orders.filter(j => sanitizeStatus(j.status) === 'In Progress').length;
  const sent = orders.filter(j => sanitizeStatus(j.status) === 'Sent').length;
  const completed = orders.filter(j => sanitizeStatus(j.status) === 'Completed').length;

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
  return `<span class="px-2.5 py-0.5 rounded-full text-xs font-medium ${map[priority] || map.Normal}">${escapeHtml(priority)}</span>`;
}

function renderStatusBadge(status) {
  const normalized = sanitizeStatus(status);
  const map = {
    'Pending': 'bg-amber-100 text-amber-800',
    'In Progress': 'bg-sky-100 text-sky-800',
    'Sent': 'bg-indigo-100 text-indigo-800',
    'Completed': 'bg-emerald-100 text-emerald-800',
    'Cancelled': 'bg-slate-200 text-slate-600'
  };
  return `<span class="px-2.5 py-1 rounded-full text-xs font-semibold ${map[normalized] || 'bg-slate-100 text-slate-700'}">${escapeHtml(normalized)}</span>`;
}

// =========================================================================
// ROW ACTION 1: REGENERATE JOB ORDER SLIP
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

  const repairVal = item.repairDate || item.scheduledDate;

  document.getElementById('slipModalTitle').textContent =
    `${item.joNumber} — ${item.property} Unit ${item.unit}`;

  const container = document.getElementById('joSlipPrintableContent');
  container.innerHTML = `
    <div class="border border-slate-300 p-6 bg-white max-w-xl mx-auto">
      <div class="mb-4 text-center">
        <img src="img/1.png" alt="Eve's Residences Header" onerror="this.style.display='none'" class="mx-auto max-h-20 object-contain mb-2" />
        <div class="text-base font-bold tracking-wide text-slate-900">EVE'S RESIDENCES — ${escapeHtml(item.property)}</div>
        <div class="text-xs font-semibold text-slate-600">MAINTENANCE JOB ORDER &amp; UNIT SERVICE LOG</div>
      </div>

      <div class="grid grid-cols-2 gap-y-2 gap-x-6 py-3 border-y border-slate-300 text-[13px] mb-4">
        <div>Control No.: <strong>${escapeHtml(item.joNumber)}</strong></div>
        <div>Current Status: <strong>${escapeHtml(item.status)}</strong></div>
        <div>Property / Branch: <strong>${escapeHtml(item.property)}</strong></div>
        <div>Unit No.: <strong>${escapeHtml(item.unit)}</strong></div>
        <div>Tenant's Name: <strong>${escapeHtml(item.tenantName || '—')}</strong></div>
        <div>Contact Number: <strong>${escapeHtml(item.contactNumber || '—')}</strong></div>
        <div>Assessment Date: <strong>${escapeHtml(formatShortDate(item.assessmentDate))}</strong></div>
        <div>Scheduled Date: <strong>${escapeHtml(formatShortDate(repairVal))}</strong></div>
        <div>Task Category: <strong>${escapeHtml(item.taskType)}</strong></div>
        <div>Priority Level: <strong>${escapeHtml(item.priority)}</strong></div>
        <div>Estimated Cost: <strong>₱${Number(item.cost).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</strong></div>
        <div>Technician: <strong>${escapeHtml(item.technician)}</strong></div>
      </div>

      <div class="mb-4">
        <div class="text-xs font-semibold text-slate-500 uppercase mb-1">Reported Issue / Scope of Work</div>
        <div class="p-3 bg-slate-50 border border-slate-200 rounded text-[13px] text-slate-900">
          <strong>${escapeHtml(item.description)}</strong>
        </div>
      </div>

      <div class="mb-6">
        <div class="text-xs font-semibold text-slate-500 uppercase mb-1">Unit Fix / Parts Replaced Log</div>
        <div class="p-3 bg-emerald-50/50 border border-emerald-200 rounded text-[13px] text-slate-900 min-h-[64px]">
          ${item.fixLog ? `<strong>${escapeHtml(item.fixLog)}</strong>` : 'Pending technician fix entry'}
        </div>
      </div>

      <div class="grid grid-cols-3 gap-4 pt-6 text-center text-xs">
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
  const H = 1340;
  canvas.width = W;
  canvas.height = H;

  const repairVal = item.repairDate || item.scheduledDate;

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

  let y = 190;
  const drawField = (label, value, xPos, yPos) => {
    ctx.fillStyle = '#64748b';
    ctx.font = '600 14px Inter, Arial, sans-serif';
    ctx.fillText(label.toUpperCase(), xPos, yPos);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px Inter, Arial, sans-serif';
    ctx.fillText(String(value || '—'), xPos, yPos + 25);
  };

  drawField('Property', item.property, 72, y);
  drawField('Unit Number', item.unit, 520, y);
  y += 68;
  drawField("Tenant's Name", item.tenantName || '—', 72, y);
  drawField('Contact Number', item.contactNumber || '—', 520, y);
  y += 68;
  drawField('Assessment Date', formatShortDate(item.assessmentDate), 72, y);
  drawField('Scheduled Date', formatShortDate(repairVal), 520, y);
  y += 68;
  drawField('Task Type', item.taskType, 72, y);
  drawField('Priority', item.priority, 520, y);
  y += 68;
  drawField(
    'Estimated Cost',
    `PHP ${Number(item.cost).toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
    72,
    y
  );
  drawField('Status', item.status, 520, y);

  y += 52;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, y);
  ctx.lineTo(W - 72, y);
  ctx.stroke();

  y += 34;
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 16px Inter, Arial, sans-serif';
  ctx.fillText('REPORTED ISSUE / SCOPE OF WORK', 72, y);
  y += 14;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(72, y, W - 144, 160);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(72, y, W - 144, 160);
  ctx.fillStyle = '#0f172a';
  ctx.font = '500 19px Inter, Arial, sans-serif';
  wrapCanvasText(ctx, item.description || '—', 94, y + 34, W - 188, 28, 5);

  y += 196;
  ctx.fillStyle = '#156534';
  ctx.font = 'bold 16px Inter, Arial, sans-serif';
  ctx.fillText('WHAT WAS CHANGED / FIXED IN UNIT (UNIT HISTORY LOG)', 72, y);
  y += 14;
  ctx.fillStyle = '#ecfdf5';
  ctx.fillRect(72, y, W - 144, 185);
  ctx.strokeStyle = '#a7f3d0';
  ctx.strokeRect(72, y, W - 144, 185);
  ctx.fillStyle = '#064e3b';
  ctx.font = '600 19px Inter, Arial, sans-serif';
  wrapCanvasText(
    ctx,
    item.fixLog || 'Pending technician fix entry',
    94,
    y + 34,
    W - 188,
    28,
    6
  );

  y += 250;
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px Inter, Arial, sans-serif';
  ctx.fillText(item.requestedBy || 'Admin', 72, y);
  ctx.fillText(item.technician || 'Unassigned', 410, y);
  ctx.fillText('Operations', 710, y);

  ctx.fillStyle = '#64748b';
  ctx.font = '500 15px Inter, Arial, sans-serif';
  ctx.fillText('Requested By', 72, y + 25);
  ctx.fillText('Assigned Technician', 410, y + 25);
  ctx.fillText('Approved By', 710, y + 25);

  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${item.joNumber}_${item.property.replace(/[^A-Za-z0-9]+/g, '_')}_Unit_${item.unit}.png`;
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
// ROW ACTION 3: SENT
// =========================================================================
async function markJobOrderSent(id) {
  const idx = jobOrders.findIndex(j => j.id === id);
  if (idx === -1) return;

  const item = jobOrders[idx];
  const todayIsoDate = toIsoDateString(new Date());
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
// ROW ACTION 4: EDIT
// =========================================================================
function openUpdateModal(id) {
  const item = jobOrders.find(j => j.id === id);
  if (!item) return;

  const repairVal = item.repairDate || item.scheduledDate;

  document.getElementById('editJoId').value = item.id;
  document.getElementById('modalUpdateTitle').textContent =
    `${item.joNumber} — ${item.property} Unit ${item.unit}`;
  document.getElementById('modalUpdateSubtitle').textContent =
    `${item.taskType} • Scheduled Date: ${formatShortDate(repairVal)}`;

  document.getElementById('editUnit').value = item.unit;
  document.getElementById('editTaskType').value = item.taskType;
  document.getElementById('editTenantName').value = item.tenantName || '';
  document.getElementById('editContactNumber').value = item.contactNumber || '';
  document.getElementById('editAssessmentDate').value =
    normalizeToIsoDate(item.assessmentDate) || '';
  document.getElementById('editRepairDate').value =
    normalizeToIsoDate(repairVal) || toIsoDateString(new Date());
  document.getElementById('editStatus').value = sanitizeStatus(item.status);
  document.getElementById('editCost').value = item.cost;
  document.getElementById('editTechnician').value = item.technician;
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
  const newTenantName = document.getElementById('editTenantName').value.trim();
  const newContactNumber = document.getElementById('editContactNumber').value.trim();
  const newAssessmentDate = document.getElementById('editAssessmentDate').value;
  const newRepairDate = document.getElementById('editRepairDate').value || item.repairDate;
  const newStatus = sanitizeStatus(document.getElementById('editStatus').value);
  const newCost = parseFloat(document.getElementById('editCost').value) || 0;
  const newTech = document.getElementById('editTechnician').value.trim() || 'Unassigned';
  const newDescription = document.getElementById('editDescription').value.trim();
  const newFixLog = document.getElementById('editFixLog').value.trim();

  const nowIso = new Date().toISOString();
  if (!Array.isArray(item.history)) item.history = [];

  item.history.push({
    timestamp: nowIso,
    action: `Edited / Status: ${newStatus}`,
    note: newFixLog || `Updated scheduled date (${formatShortDate(newRepairDate)}) & details`,
    by: newTech
  });

  item.unit = newUnit;
  item.taskType = newTaskType;
  item.tenantName = newTenantName;
  item.contactNumber = newContactNumber;
  item.assessmentDate = newAssessmentDate;
  item.repairDate = newRepairDate;
  item.scheduledDate = newRepairDate;
  item.status = newStatus;
  item.cost = newCost;
  item.technician = newTech;
  item.description = newDescription;
  item.fixLog = newFixLog;
  if (newStatus === 'Completed' && !item.completedDate) {
    item.completedDate = newRepairDate;
  }
  if (newStatus === 'Sent' && !item.dateSent) {
    item.dateSent = toIsoDateString(new Date());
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
// ROW ACTION 5: DEL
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
  document.getElementById('modalHistoryProp').value = prop ? normalizePropertyName(prop) : 'ALL';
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
    const propMatch = prop === 'ALL' || normalizePropertyName(item.property) === prop;
    const unitMatch = !unitQuery || String(item.unit || '').toUpperCase().includes(unitQuery);
    return propMatch && unitMatch;
  });

  const totalSpend = matchingOrders.reduce((sum, j) => sum + (Number(j.cost) || 0), 0);
  document.getElementById('historyTotalJobs').textContent =
    `${matchingOrders.length} Job Order${matchingOrders.length === 1 ? '' : 's'}`;
  document.getElementById('historyTotalSpend').textContent =
    `Total Unit Spend: ₱${totalSpend.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (matchingOrders.length === 0) {
    container.innerHTML = `
      <div class="text-center py-12 text-slate-400 text-[13px]">
        No maintenance history or fix logs match the selected filter.
      </div>
    `;
    return;
  }

  container.innerHTML = matchingOrders.map(order => {
    const repairVal = order.repairDate || order.scheduledDate;
    return `
    <div class="border border-slate-200 rounded-xl p-4 bg-slate-50/60">
      <div class="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-mono font-bold text-xs bg-slate-800 text-white px-2.5 py-0.5 rounded">${escapeHtml(order.joNumber)}</span>
          <span class="font-bold text-xs text-indigo-800 bg-indigo-100 px-2.5 py-0.5 rounded">${escapeHtml(order.property)} • Unit ${escapeHtml(order.unit)}</span>
          <span class="font-semibold text-[13px] text-slate-700">${escapeHtml(order.taskType)}</span>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-[13px] font-bold text-slate-800">₱${Number(order.cost).toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
          ${renderStatusBadge(order.status)}
        </div>
      </div>

      <div class="mt-2.5 text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
        <span>Tenant: <strong>${escapeHtml(order.tenantName || '—')}</strong></span>
        <span>Contact: <strong>${escapeHtml(order.contactNumber || '—')}</strong></span>
        <span>Assessment: <strong>${formatShortDate(order.assessmentDate)}</strong></span>
        <span>Scheduled: <strong>${formatShortDate(repairVal)}</strong></span>
      </div>

      <div class="mt-2.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-[13px]">
        <div class="bg-white p-3 rounded-lg border border-slate-200/70">
          <span class="text-xs font-bold uppercase tracking-wider text-slate-400 block mb-1">Reported Issue</span>
          <p class="text-slate-700">${escapeHtml(order.description)}</p>
          <div class="mt-2 text-xs text-slate-500">
            Req by: ${escapeHtml(order.requestedBy)}
          </div>
        </div>

        <div class="bg-emerald-50/70 p-3 rounded-lg border border-emerald-200">
          <span class="text-xs font-bold uppercase tracking-wider text-emerald-700 block mb-1">What Was Changed / Fixed</span>
          <p class="text-emerald-950 font-medium">
            ${order.fixLog ? escapeHtml(order.fixLog) : '<span class="italic text-emerald-700/70">Pending technician fix entry</span>'}
          </p>
          <div class="mt-2 text-xs text-emerald-800/80">
            Tech: ${escapeHtml(order.technician)} ${order.completedDate ? '• Logged: ' + formatShortDate(order.completedDate) : ''}
          </div>
        </div>
      </div>

      ${
        Array.isArray(order.history) && order.history.length > 0
          ? `<div class="mt-3 pt-2.5 border-t border-slate-200/70">
              <span class="text-xs font-bold uppercase tracking-wider text-slate-400 block mb-1.5">Audit Trail</span>
              <div class="space-y-1.5">
                ${order.history.map(h => `
                  <div class="text-xs flex items-start gap-2 text-slate-600">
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
  `;
  }).join('');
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
    'ID', 'JO Number', 'Property', 'Unit', "Tenant's Name", 'Contact Number',
    'Task Type', 'Priority', 'Assessment Date', 'Repair Date', 'Issue Description',
    'Fix / Change Log', 'Cost Estimate (PHP)', 'Requested By', 'Technician',
    'Status', 'Date Sent', 'Completed Date', 'Created At'
  ];

  const rows = jobOrders.map(j => [
    j.id, j.joNumber, j.property, j.unit, j.tenantName || '', j.contactNumber || '',
    j.taskType, j.priority, formatShortDate(j.assessmentDate),
    formatShortDate(j.repairDate || j.scheduledDate),
    j.description, j.fixLog || '', j.cost, j.requestedBy, j.technician, j.status,
    j.dateSent ? formatShortDate(j.dateSent) : '',
    j.completedDate ? formatShortDate(j.completedDate) : '',
    j.createdAt || ''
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
      jobOrders = parsed.map((r, i) => sanitizeRecord(r, i));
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
  if (!s || s === '—' || s.includes('1899')) return '—';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime()) && d.getFullYear() > 1900) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  return '—';
}

function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso);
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