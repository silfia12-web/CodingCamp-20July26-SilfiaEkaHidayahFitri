/* ============================================================
   EXPENSE & BUDGET VISUALIZER — app.js
   Vanilla JS, LocalStorage, Chart.js
   ============================================================ */

'use strict';

// ─── Constants ───────────────────────────────────────────────
const LS_KEYS = {
  transactions: 'ebv_transactions',
  categories:   'ebv_categories',
  theme:        'ebv_theme',
  budget:       'ebv_budget',
  sortOrder:    'ebv_sort',
};

const DEFAULT_CATEGORIES = [
  { id: 'food',      name: 'Food',      color: '#f97316', icon: '🍔' },
  { id: 'transport', name: 'Transport', color: '#3b82f6', icon: '🚌' },
  { id: 'fun',       name: 'Fun',       color: '#a855f7', icon: '🎉' },
];

const CATEGORY_PALETTE = [
  '#f97316','#3b82f6','#a855f7','#22c55e','#ef4444',
  '#f59e0b','#06b6d4','#ec4899','#84cc16','#8b5cf6',
];

// Threshold: if single transaction > N% of budget, highlight
const OVER_LIMIT_RATIO = 0.3;

// ─── State ───────────────────────────────────────────────────
let transactions = [];
let categories   = [];
let budget       = 0;
let sortOrder    = 'date-desc';
let viewYear     = new Date().getFullYear();
let viewMonth    = new Date().getMonth(); // 0-indexed
let pieChart     = null;
let toastTimer   = null;

// ─── LocalStorage helpers ────────────────────────────────────
function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw !== null ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
}

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// ─── Init ────────────────────────────────────────────────────
function init() {
  transactions = load(LS_KEYS.transactions, []);
  categories   = load(LS_KEYS.categories, DEFAULT_CATEGORIES);
  budget       = load(LS_KEYS.budget, 0);
  sortOrder    = load(LS_KEYS.sortOrder, 'date-desc');

  // Ensure default categories always present
  DEFAULT_CATEGORIES.forEach(def => {
    if (!categories.find(c => c.id === def.id)) {
      categories.unshift(def);
    }
  });

  applyTheme(load(LS_KEYS.theme, 'light'));
  setDefaultDate();
  populateCategorySelect();
  document.getElementById('sortSelect').value = sortOrder;
  render();
  bindEvents();
}

// ─── Theme ───────────────────────────────────────────────────
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  document.getElementById('themeToggle').textContent = theme === 'dark' ? '☀️' : '🌙';
  save(LS_KEYS.theme, theme);
  if (pieChart) updateChart();
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
}

// ─── Date default ─────────────────────────────────────────────
function setDefaultDate() {
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('txDate').value = today;
}

// ─── Category select ─────────────────────────────────────────
function populateCategorySelect() {
  const sel = document.getElementById('category');
  const prev = sel.value;
  sel.innerHTML = categories
    .map(c => `<option value="${c.id}">${c.icon || '🏷️'} ${c.name}</option>`)
    .join('');
  if (prev && categories.find(c => c.id === prev)) sel.value = prev;
}

// ─── Category helpers ─────────────────────────────────────────
function getCategoryById(id) {
  return categories.find(c => c.id === id) || {
    id, name: id, color: '#6b7280', icon: '🏷️'
  };
}

function categoryClass(id) {
  if (id === 'food')      return 'cat-food';
  if (id === 'transport') return 'cat-transport';
  if (id === 'fun')       return 'cat-fun';
  return 'cat-custom';
}

// ─── Currency format ──────────────────────────────────────────
function formatRp(amount) {
  return 'Rp ' + Number(amount).toLocaleString('id-ID');
}

// ─── Add Transaction ──────────────────────────────────────────
function addTransaction(name, amount, categoryId, date) {
  const tx = {
    id:         Date.now().toString(),
    name:       name.trim(),
    amount:     parseFloat(amount),
    categoryId,
    date,
    createdAt:  Date.now(),
  };
  transactions.unshift(tx);
  save(LS_KEYS.transactions, transactions);
  render();
  showToast(`Added "${tx.name}"`, 'success');
}

// ─── Delete Transaction ───────────────────────────────────────
function deleteTransaction(id) {
  transactions = transactions.filter(t => t.id !== id);
  save(LS_KEYS.transactions, transactions);
  render();
  showToast('Transaction removed', 'error');
}

// ─── Sort ─────────────────────────────────────────────────────
function getSorted(list) {
  const copy = [...list];
  switch (sortOrder) {
    case 'date-desc':    return copy.sort((a, b) => b.createdAt - a.createdAt);
    case 'date-asc':     return copy.sort((a, b) => a.createdAt - b.createdAt);
    case 'amount-desc':  return copy.sort((a, b) => b.amount - a.amount);
    case 'amount-asc':   return copy.sort((a, b) => a.amount - b.amount);
    case 'category':     return copy.sort((a, b) => {
      const na = getCategoryById(a.categoryId).name;
      const nb = getCategoryById(b.categoryId).name;
      return na.localeCompare(nb);
    });
    default: return copy;
  }
}

// ─── Render (master) ──────────────────────────────────────────
function render() {
  renderBalanceCards();
  renderTransactionList();
  renderMonthlySummary();
  updateChart();
}

// ─── Balance Cards ────────────────────────────────────────────
function renderBalanceCards() {
  const total = transactions.reduce((s, t) => s + t.amount, 0);

  document.getElementById('totalBalance').textContent = formatRp(total);
  document.getElementById('txCount').textContent = transactions.length;
  document.getElementById('budgetDisplay').textContent = formatRp(budget);

  const progress = document.getElementById('budgetProgress');
  const fill     = document.getElementById('budgetBarFill');
  const percent  = document.getElementById('budgetPercent');

  if (budget > 0) {
    progress.style.display = '';
    const pct = Math.min((total / budget) * 100, 100);
    fill.style.width = pct + '%';
    fill.className = 'budget-bar-fill' +
      (pct >= 100 ? ' over' : pct >= 75 ? ' warn' : '');
    percent.textContent = `${Math.round((total / budget) * 100)}% of budget used`;

    if (total > budget) {
      showToast('Over budget!', 'warning');
    }
  } else {
    progress.style.display = 'none';
  }
}

// ─── Transaction List ─────────────────────────────────────────
function renderTransactionList() {
  const list    = document.getElementById('txList');
  const empty   = document.getElementById('txEmpty');
  const sorted  = getSorted(transactions);
  const total   = transactions.reduce((s, t) => s + t.amount, 0);

  if (sorted.length === 0) {
    list.innerHTML = '';
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  list.innerHTML = sorted.map(tx => {
    const cat     = getCategoryById(tx.categoryId);
    const isOver  = budget > 0 && tx.amount > budget * OVER_LIMIT_RATIO;
    const pct     = total > 0 ? ((tx.amount / total) * 100).toFixed(1) : 0;

    return `
      <div class="tx-item${isOver ? ' over-limit' : ''}" data-id="${tx.id}">
        <div class="tx-icon" style="background:${cat.color}22; color:${cat.color}">
          ${cat.icon || '🏷️'}
        </div>
        <div class="tx-info">
          <p class="tx-name">${escHtml(tx.name)}</p>
          <p class="tx-meta">
            ${tx.date || ''}
            <span class="tx-badge ${categoryClass(tx.categoryId)}"
                  style="background:${cat.color}22; color:${cat.color}">
              ${escHtml(cat.name)}
            </span>
            · ${pct}% of total
          </p>
        </div>
        <div class="tx-amount-col">
          <span class="tx-amount">${formatRp(tx.amount)}</span>
          ${isOver ? '<span class="over-limit-badge">⚠ Over limit</span>' : ''}
        </div>
        <button class="btn btn-danger btn-sm delete-btn" data-id="${tx.id}"
                title="Delete transaction" aria-label="Delete ${escHtml(tx.name)}">
          ✕
        </button>
      </div>`;
  }).join('');
}

// ─── Monthly Summary ─────────────────────────────────────────
function renderMonthlySummary() {
  const label = document.getElementById('currentMonthLabel');
  const box   = document.getElementById('monthlySummary');

  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun',
                      'Jul','Aug','Sep','Oct','Nov','Dec'];
  label.textContent = `${monthNames[viewMonth]} ${viewYear}`;

  const monthTx = transactions.filter(tx => {
    if (!tx.date) return false;
    const d = new Date(tx.date);
    return d.getFullYear() === viewYear && d.getMonth() === viewMonth;
  });

  if (monthTx.length === 0) {
    box.innerHTML = '<p class="summary-empty">No transactions this month.</p>';
    return;
  }

  // Group by category
  const grouped = {};
  monthTx.forEach(tx => {
    grouped[tx.categoryId] = (grouped[tx.categoryId] || 0) + tx.amount;
  });

  const total = monthTx.reduce((s, t) => s + t.amount, 0);

  const rows = Object.entries(grouped)
    .sort((a, b) => b[1] - a[1])
    .map(([catId, amount]) => {
      const cat = getCategoryById(catId);
      return `
        <div class="summary-row">
          <span class="summary-cat">
            <span class="cat-dot" style="background:${cat.color}"></span>
            ${cat.icon || '🏷️'} ${escHtml(cat.name)}
          </span>
          <span class="summary-amount">${formatRp(amount)}</span>
        </div>`;
    }).join('');

  box.innerHTML = rows + `
    <div class="summary-total">
      <span>Total (${monthTx.length} items)</span>
      <span>${formatRp(total)}</span>
    </div>`;
}

// ─── Pie Chart ───────────────────────────────────────────────
function updateChart() {
  const canvas    = document.getElementById('pieChart');
  const emptyMsg  = document.getElementById('chartEmpty');
  const isDark    = document.documentElement.getAttribute('data-theme') === 'dark';

  if (transactions.length === 0) {
    emptyMsg.style.display = '';
    canvas.style.display   = 'none';
    if (pieChart) { pieChart.destroy(); pieChart = null; }
    return;
  }

  emptyMsg.style.display = 'none';
  canvas.style.display   = '';

  // Group by category
  const grouped = {};
  transactions.forEach(tx => {
    grouped[tx.categoryId] = (grouped[tx.categoryId] || 0) + tx.amount;
  });

  const labels  = [];
  const data    = [];
  const colors  = [];

  Object.entries(grouped).forEach(([catId, amount]) => {
    const cat = getCategoryById(catId);
    labels.push(`${cat.icon || ''} ${cat.name}`);
    data.push(amount);
    colors.push(cat.color);
  });

  const chartData = {
    labels,
    datasets: [{
      data,
      backgroundColor: colors.map(c => c + 'cc'),
      borderColor:     colors,
      borderWidth: 2,
      hoverOffset: 10,
    }]
  };

  const textColor = isDark ? '#e8eaf6' : '#1a1d2e';

  if (pieChart) {
    pieChart.data = chartData;
    pieChart.options.plugins.legend.labels.color = textColor;
    pieChart.update();
  } else {
    pieChart = new Chart(canvas, {
      type: 'doughnut',
      data: chartData,
      options: {
        responsive: true,
        animation: { animateRotate: true, duration: 500 },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: textColor,
              padding: 14,
              font: { size: 12, family: 'Segoe UI, system-ui, sans-serif' },
              boxWidth: 12,
              boxHeight: 12,
            }
          },
          tooltip: {
            callbacks: {
              label(ctx) {
                const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                const pct   = ((ctx.parsed / total) * 100).toFixed(1);
                return ` ${formatRp(ctx.parsed)} (${pct}%)`;
              }
            }
          }
        },
        cutout: '55%',
      }
    });
  }
}

// ─── Budget Modal ─────────────────────────────────────────────
function openBudgetModal() {
  document.getElementById('budgetInput').value = budget || '';
  document.getElementById('budgetModal').style.display = 'flex';
  document.getElementById('budgetInput').focus();
}

function closeBudgetModal() {
  document.getElementById('budgetModal').style.display = 'none';
}

function saveBudget() {
  const val = parseFloat(document.getElementById('budgetInput').value);
  if (isNaN(val) || val < 0) {
    showToast('Enter valid budget amount', 'error');
    return;
  }
  budget = val;
  save(LS_KEYS.budget, budget);
  closeBudgetModal();
  renderBalanceCards();
  renderTransactionList(); // re-check over-limit highlights
  showToast('Budget updated', 'success');
}

// ─── Category Modal ───────────────────────────────────────────
function openCategoryModal() {
  document.getElementById('newCategoryInput').value = '';
  document.getElementById('categoryModal').style.display = 'flex';
  document.getElementById('newCategoryInput').focus();
}

function closeCategoryModal() {
  document.getElementById('categoryModal').style.display = 'none';
}

function saveCategory() {
  const name = document.getElementById('newCategoryInput').value.trim();
  if (!name) { showToast('Enter category name', 'error'); return; }

  if (categories.find(c => c.name.toLowerCase() === name.toLowerCase())) {
    showToast('Category already exists', 'error');
    return;
  }

  const id    = 'custom_' + Date.now();
  const color = CATEGORY_PALETTE[categories.length % CATEGORY_PALETTE.length];
  categories.push({ id, name, color, icon: '🏷️' });
  save(LS_KEYS.categories, categories);
  populateCategorySelect();
  document.getElementById('category').value = id;
  closeCategoryModal();
  showToast(`Category "${name}" added`, 'success');
}

// ─── Toast ────────────────────────────────────────────────────
function showToast(msg, type = '') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className   = 'toast' + (type ? ` ${type}` : '');
  toast.style.display = '';

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.style.display = 'none'; }, 2800);
}

// ─── XSS escape ──────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── Event Bindings ───────────────────────────────────────────
function bindEvents() {

  // Theme toggle
  document.getElementById('themeToggle').addEventListener('click', toggleTheme);

  // Form submit
  document.getElementById('txForm').addEventListener('submit', e => {
    e.preventDefault();
    const name     = document.getElementById('itemName').value;
    const amount   = document.getElementById('amount').value;
    const catId    = document.getElementById('category').value;
    const date     = document.getElementById('txDate').value;
    const errEl    = document.getElementById('formError');

    // Validation
    if (!name.trim()) {
      showFormError(errEl, 'Item name is required.'); return;
    }
    if (!amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      showFormError(errEl, 'Enter a valid positive amount.'); return;
    }
    if (!catId) {
      showFormError(errEl, 'Select a category.'); return;
    }

    errEl.style.display = 'none';
    addTransaction(name, amount, catId, date);

    // Reset form
    document.getElementById('itemName').value = '';
    document.getElementById('amount').value   = '';
    setDefaultDate();
  });

  // Transaction list: delete via event delegation
  document.getElementById('txList').addEventListener('click', e => {
    const btn = e.target.closest('.delete-btn');
    if (btn) deleteTransaction(btn.dataset.id);
  });

  // Sort
  document.getElementById('sortSelect').addEventListener('change', e => {
    sortOrder = e.target.value;
    save(LS_KEYS.sortOrder, sortOrder);
    renderTransactionList();
  });

  // Monthly nav
  document.getElementById('prevMonth').addEventListener('click', () => {
    viewMonth--;
    if (viewMonth < 0) { viewMonth = 11; viewYear--; }
    renderMonthlySummary();
  });
  document.getElementById('nextMonth').addEventListener('click', () => {
    viewMonth++;
    if (viewMonth > 11) { viewMonth = 0; viewYear++; }
    renderMonthlySummary();
  });

  // Budget modal
  document.getElementById('editBudgetBtn').addEventListener('click', openBudgetModal);
  document.getElementById('saveBudgetBtn').addEventListener('click', saveBudget);
  document.getElementById('cancelBudgetBtn').addEventListener('click', closeBudgetModal);
  document.getElementById('budgetInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') saveBudget();
    if (e.key === 'Escape') closeBudgetModal();
  });

  // Category modal
  document.getElementById('addCategoryBtn').addEventListener('click', openCategoryModal);
  document.getElementById('saveCategoryBtn').addEventListener('click', saveCategory);
  document.getElementById('cancelCategoryBtn').addEventListener('click', closeCategoryModal);
  document.getElementById('newCategoryInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') saveCategory();
    if (e.key === 'Escape') closeCategoryModal();
  });

  // Close modals on overlay click
  document.getElementById('budgetModal').addEventListener('click', e => {
    if (e.target === document.getElementById('budgetModal')) closeBudgetModal();
  });
  document.getElementById('categoryModal').addEventListener('click', e => {
    if (e.target === document.getElementById('categoryModal')) closeCategoryModal();
  });

  // Global Escape key closes any open modal
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    closeBudgetModal();
    closeCategoryModal();
  });
}

function showFormError(el, msg) {
  el.textContent     = msg;
  el.style.display   = '';
}

// ─── Boot ─────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
