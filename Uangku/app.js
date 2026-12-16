(() => {
  "use strict";

  const STORAGE_KEY = "uangku-data-v1";
  const PRIVACY_KEY = "uangku-hidden-amount-groups";
  const LEGACY_PRIVACY_KEY = "uangku-hide-amounts";
  const PRIVACY_GROUPS = ["balance", "cash", "digital", "debt", "receivable", "gold", "income", "expense"];
  const PRIVACY_LABELS = {
    balance: "saldo utama",
    cash: "saldo dompet",
    digital: "saldo digital/rekening",
    debt: "total hutang",
    receivable: "piutang",
    gold: "investasi emas",
    income: "pemasukan",
    expense: "pengeluaran"
  };
  const MONTHS_ID = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  const ENTRY_TYPES = ["income", "expense", "debt-add", "debt-pay", "gold-buy", "gold-sell", "loan-out", "loan-return", "transfer"];
  const CATEGORIES = {
    income: ["Gaji", "Usaha", "Bonus", "Hadiah", "Lainnya"],
    expense: ["Makanan", "Transportasi", "Tagihan", "Belanja", "Kesehatan", "Hiburan", "Pendidikan", "Bayar Hutang", "Lainnya"]
  };
  const numberFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
  const decimalFormat = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dateFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });

  const $ = (selector) => document.querySelector(selector);
  const currentMonth = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  };
  const monthForDate = (date) => date.slice(0, 7);
  const todayISO = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  };
  const formatMoney = (value) => `Rp ${numberFormat.format(Math.round(value))}`;
  const formatMonth = (key) => {
    const [year, month] = key.split("-").map(Number);
    return `${MONTHS_ID[month - 1]} ${year}`;
  };
  function loadHiddenAmountGroups() {
    try {
      const saved = localStorage.getItem(PRIVACY_KEY);
      if (saved !== null) {
        const groups = JSON.parse(saved);
        if (!Array.isArray(groups) || !groups.every((group) => PRIVACY_GROUPS.includes(group))) {
          throw new Error("Preferensi hide nominal tidak valid.");
        }
        return new Set(groups);
      }
      return localStorage.getItem(LEGACY_PRIVACY_KEY) === "true"
        ? new Set(PRIVACY_GROUPS)
        : new Set();
    } catch (error) {
      alert(`Preferensi privasi tidak dapat dibaca: ${error.message}`);
      return new Set();
    }
  }
  const makeEmptyData = () => ({
    schemaVersion: 1,
    openingBalance: 0,
    digitalOpeningBalance: 0,
    activeMonth: currentMonth(),
    months: { [currentMonth()]: [] },
    budgets: {},
    recurringTransactions: []
  });

  function isValidEntry(entry) {
    return entry && typeof entry === "object" &&
      typeof entry.id === "string" &&
      ENTRY_TYPES.includes(entry.type) &&
      typeof entry.description === "string" &&
      Number.isFinite(entry.amount) && entry.amount > 0 &&
      typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
      typeof entry.createdAt === "string" &&
      (entry.type !== "gold-buy" && entry.type !== "gold-sell" ||
        Number.isFinite(entry.grams) && entry.grams > 0) &&
      (entry.category === undefined || typeof entry.category === "string" && entry.category.length <= 80) &&
      (entry.account === undefined || entry.account === "cash" || entry.account === "digital") &&
      (entry.type !== "transfer" ||
        (entry.fromAccount === "cash" || entry.fromAccount === "digital") &&
        (entry.toAccount === "cash" || entry.toAccount === "digital") &&
        entry.fromAccount !== entry.toAccount) &&
      (entry.recurringId === undefined || typeof entry.recurringId === "string") &&
      (entry.deductFromBalance === undefined || typeof entry.deductFromBalance === "boolean") &&
      (entry.addToBalance === undefined || typeof entry.addToBalance === "boolean");
  }

  function isValidRecurringTransaction(item) {
    return item && typeof item === "object" &&
      typeof item.id === "string" &&
      (item.type === "income" || item.type === "expense") &&
      typeof item.description === "string" &&
      Number.isFinite(item.amount) && item.amount > 0 &&
      typeof item.category === "string" &&
      (item.account === "cash" || item.account === "digital") &&
      Number.isInteger(item.day) && item.day >= 1 && item.day <= 28 &&
      typeof item.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.startDate);
  }

  function isValidData(data) {
    if (!data || typeof data !== "object" || data.schemaVersion !== 1 ||
        !Number.isFinite(data.openingBalance) ||
        data.digitalOpeningBalance !== undefined && !Number.isFinite(data.digitalOpeningBalance) ||
        !data.months ||
        typeof data.months !== "object" || Array.isArray(data.months)) return false;
    const validMonths = Object.entries(data.months).every(([month, entries]) =>
      /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && Array.isArray(entries) &&
      entries.every((entry) => isValidEntry(entry) && monthForDate(entry.date) === month));
    const validBudgets = data.budgets === undefined ||
      data.budgets && typeof data.budgets === "object" && !Array.isArray(data.budgets) &&
      Object.entries(data.budgets).every(([month, budgets]) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && budgets && typeof budgets === "object" && !Array.isArray(budgets) &&
        Object.entries(budgets).every(([category, amount]) =>
          typeof category === "string" && Number.isFinite(amount) && amount > 0));
    const validRecurrences = data.recurringTransactions === undefined ||
      Array.isArray(data.recurringTransactions) && data.recurringTransactions.every(isValidRecurringTransaction);
    return validMonths && validBudgets && validRecurrences;
  }

  function loadData() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      alert(`Penyimpanan lokal tidak dapat diakses: ${error.message}`);
      return makeEmptyData();
    }
    if (!raw) return makeEmptyData();
    try {
      const parsed = JSON.parse(raw);
      if (!isValidData(parsed)) throw new Error("Struktur data tidak sesuai.");
      if (!parsed.budgets) parsed.budgets = {};
      if (!parsed.recurringTransactions) parsed.recurringTransactions = [];
      return parsed;
    } catch (error) {
      alert(`Data tersimpan tidak dapat dibaca: ${error.message}\nData baru tidak akan menimpa cadangan yang rusak sampai kamu menyimpan perubahan.`);
      return makeEmptyData();
    }
  }

  let data = loadData();
  let selectedMonth = currentMonth();
  let historyViewMode = "month";
  let selectedDate = todayISO();
  const hiddenAmountGroups = loadHiddenAmountGroups();

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (error) {
      alert(`Data gagal disimpan ke browser: ${error.message}`);
    }
  }

  function applyPrivacyState() {
    document.querySelectorAll("[data-privacy-value]").forEach((element) => {
      element.classList.toggle("privacy-hidden", hiddenAmountGroups.has(element.dataset.privacyValue));
    });
    document.querySelectorAll("[data-privacy-toggle]").forEach((button) => {
      const group = button.dataset.privacyToggle;
      const hidden = hiddenAmountGroups.has(group);
      const action = hidden ? "Tampilkan" : "Sembunyikan";
      button.classList.toggle("is-hidden", hidden);
      button.setAttribute("aria-pressed", String(hidden));
      button.setAttribute("aria-label", `${action} ${PRIVACY_LABELS[group]}`);
      button.title = `${action} ${PRIVACY_LABELS[group]}`;
    });
  }

  function togglePrivacyGroup(group) {
    if (hiddenAmountGroups.has(group)) hiddenAmountGroups.delete(group);
    else hiddenAmountGroups.add(group);
    applyPrivacyState();
    try {
      localStorage.setItem(PRIVACY_KEY, JSON.stringify([...hiddenAmountGroups]));
    } catch (error) {
      alert(`Preferensi privasi tidak dapat disimpan: ${error.message}`);
    }
  }

  function allEntries() {
    return Object.entries(data.months).flatMap(([month, entries]) =>
      entries.map((entry) => ({ ...entry, month })));
  }

  function balanceDelta(entry) {
    if (entry.type === "income") return entry.amount;
    if (entry.type === "expense") return -entry.amount;
    if (entry.type === "debt-add") return entry.amount;
    if (entry.type === "debt-pay" && entry.deductFromBalance) return -entry.amount;
    if (entry.type === "loan-out") return -entry.amount;
    if (entry.type === "loan-return") return entry.amount;
    if (entry.type === "gold-buy" && entry.deductFromBalance) return -entry.amount;
    if (entry.type === "gold-sell" && entry.addToBalance) return entry.amount;
    return 0;
  }

  function calculateTotals() {
    const entries = allEntries();
    let debt = 0;
    let lentTotal = 0;
    let returnedTotal = 0;
    let goldGrams = 0;
    let goldCost = 0;
    let cashChanges = 0;
    let digitalChanges = 0;

    entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const entry of entries) {
      if (entry.type === "transfer") {
        if (entry.fromAccount === "digital") digitalChanges -= entry.amount;
        else cashChanges -= entry.amount;
        if (entry.toAccount === "digital") digitalChanges += entry.amount;
        else cashChanges += entry.amount;
      } else if (entry.account === "digital") {
        digitalChanges += balanceDelta(entry);
      } else {
        cashChanges += balanceDelta(entry);
      }
      if (entry.type === "debt-add") debt += entry.amount;
      if (entry.type === "debt-pay") debt -= entry.amount;
      if (entry.type === "loan-out") lentTotal += entry.amount;
      if (entry.type === "loan-return") returnedTotal += entry.amount;
      if (entry.type === "gold-buy") {
        goldGrams += entry.grams;
        goldCost += entry.amount;
      }
      if (entry.type === "gold-sell") {
        const ownedBeforeSale = goldGrams;
        const costRemoved = ownedBeforeSale > 0
          ? goldCost * Math.min(entry.grams, ownedBeforeSale) / ownedBeforeSale
          : 0;
        goldGrams -= entry.grams;
        goldCost -= costRemoved;
      }
    }
    const cashBalance = data.openingBalance + cashChanges;
    const digitalBalance = (data.digitalOpeningBalance || 0) + digitalChanges;
    return {
      balance: cashBalance + digitalBalance,
      cashBalance,
      digitalBalance,
      debt: Math.max(0, debt),
      lentTotal,
      returnedTotal,
      receivable: Math.max(0, lentTotal - returnedTotal),
      goldGrams: Math.max(0, goldGrams),
      goldCost: Math.max(0, goldCost)
    };
  }

  function monthTotals(month) {
    const entries = data.months[month] || [];
    return entries.reduce((totals, entry) => {
      if (entry.type === "income" || entry.type === "debt-add") totals.income += entry.amount;
      if (entry.type === "expense" || entry.type === "debt-pay") totals.expense += entry.amount;
      return totals;
    }, { income: 0, expense: 0 });
  }

  function entryLabel(entry) {
    const labels = {
      income: "Pemasukan",
      expense: "Pengeluaran",
      "debt-add": "Pemasukan hutang",
      "debt-pay": "Pembayaran hutang",
      "loan-out": "Uang dipinjamkan",
      "loan-return": "Uang dikembalikan",
      "gold-buy": "Pembelian emas",
      "gold-sell": "Penjualan emas",
      transfer: "Transfer antar akun"
    };
    return labels[entry.type];
  }

  function updateSummary() {
    const totals = calculateTotals();
    const monthly = monthTotals(selectedMonth);
    $("#balanceValue").textContent = formatMoney(totals.balance);
    $("#cashBalance").textContent = formatMoney(totals.cashBalance);
    $("#digitalBalance").textContent = formatMoney(totals.digitalBalance);
    $("#debtValue").textContent = formatMoney(totals.debt);
    $("#receivableValue").textContent = formatMoney(totals.receivable);
    $("#receivableTotals").textContent = `Dipinjamkan ${formatMoney(totals.lentTotal)} · Dikembalikan ${formatMoney(totals.returnedTotal)}`;
    $("#goldWeightValue").textContent = `${decimalFormat.format(totals.goldGrams)} gr`;
    $("#goldValue").textContent = `Nilai tercatat ${formatMoney(totals.goldCost)}`;
    $("#incomeValue").textContent = formatMoney(monthly.income);
    $("#expenseValue").textContent = formatMoney(monthly.expense);
    $("#incomeLabel").textContent = selectedMonth === currentMonth() ? "Pemasukan bulan ini" : `Pemasukan · ${formatMonth(selectedMonth)}`;
    $("#expenseLabel").textContent = selectedMonth === currentMonth() ? "Pengeluaran bulan ini" : `Pengeluaran · ${formatMonth(selectedMonth)}`;
    $("#incomeCaption").textContent = selectedMonth === currentMonth() ? "Akumulasi bulan berjalan" : `Rekap ${formatMonth(selectedMonth)}`;
    $("#expenseCaption").textContent = selectedMonth === currentMonth() ? "Akumulasi bulan berjalan" : `Rekap ${formatMonth(selectedMonth)}`;
    $("#currentMonthLabel").textContent = formatMonth(currentMonth());
    $("#todayLabel").textContent = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date()).toUpperCase();
    $("#historyTotals").innerHTML =
      `<span class="in-total">Masuk <strong data-privacy-value="income">${formatMoney(monthly.income)}</strong></span>` +
      `<span class="out-total">Keluar <strong data-privacy-value="expense">${formatMoney(monthly.expense)}</strong></span>`;
    $("#historyTotalsCaption").textContent = historyViewMode === "day"
      ? `Rekap pemasukan/pengeluaran tetap per bulan · ${formatMonth(selectedMonth)}`
      : `Rekap bulanan · ${formatMonth(selectedMonth)}`;
  }

  function updateMonthFilter() {
    const months = [...new Set([...Object.keys(data.months), currentMonth(), selectedMonth])].sort().reverse();
    const filter = $("#monthFilter");
    filter.replaceChildren(...months.map((month) => {
      const option = document.createElement("option");
      option.value = month;
      option.textContent = formatMonth(month);
      return option;
    }));
    if (!months.includes(selectedMonth)) selectedMonth = currentMonth();
    filter.value = selectedMonth;
  }

  function updateCategoryOptions(select, type, preferredCategory) {
    const categories = CATEGORIES[type] || CATEGORIES.expense;
    select.replaceChildren(...categories.map((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      return option;
    }));
    select.value = categories.includes(preferredCategory) ? preferredCategory : categories[0];
  }

  function expenseCategory(entry) {
    if (entry.category) return entry.category;
    return entry.type === "debt-pay" ? "Bayar Hutang" : "Lainnya";
  }

  function renderBudgets() {
    const monthBudgets = data.budgets[selectedMonth] || {};
    const budgetList = $("#budgetList");
    const categories = Object.keys(monthBudgets).sort((a, b) => a.localeCompare(b, "id"));
    budgetList.replaceChildren();
    $("#budgetMonthLabel").textContent = `Anggaran ${formatMonth(selectedMonth)}`;
    $("#budgetEmpty").hidden = categories.length > 0;

    for (const category of categories) {
      const limit = monthBudgets[category];
      const spent = (data.months[selectedMonth] || []).reduce((total, entry) => {
        return entry.type === "expense" || entry.type === "debt-pay"
          ? total + (expenseCategory(entry) === category ? entry.amount : 0)
          : total;
      }, 0);
      const remaining = limit - spent;
      const row = document.createElement("div");
      row.className = "budget-row";
      const heading = document.createElement("div");
      heading.className = "budget-row-heading";
      const categoryName = document.createElement("span");
      categoryName.className = "budget-category";
      categoryName.textContent = category;
      const numbers = document.createElement("span");
      numbers.className = "budget-numbers";
      const spentValue = document.createElement("strong");
      spentValue.dataset.privacyValue = "expense";
      spentValue.textContent = formatMoney(spent);
      const limitValue = document.createElement("strong");
      limitValue.dataset.privacyValue = "expense";
      limitValue.textContent = formatMoney(limit);
      numbers.append(spentValue, document.createTextNode(" / "), limitValue);
      heading.append(categoryName, numbers);

      const track = document.createElement("div");
      track.className = "budget-track";
      const progress = document.createElement("span");
      progress.className = `budget-progress${spent > limit ? " over-budget" : ""}`;
      progress.style.width = `${Math.min(100, limit > 0 ? spent / limit * 100 : 0)}%`;
      track.append(progress);

      const footer = document.createElement("div");
      footer.className = "budget-row-footer";
      const remainingLabel = document.createElement("span");
      remainingLabel.textContent = remaining >= 0 ? "Sisa anggaran" : "Melebihi anggaran";
      const remainingValue = document.createElement("span");
      remainingValue.dataset.privacyValue = "expense";
      remainingValue.textContent = formatMoney(Math.abs(remaining));
      footer.append(remainingLabel, remainingValue);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "budget-remove";
      remove.textContent = "Hapus";
      remove.setAttribute("aria-label", `Hapus anggaran ${category}`);
      remove.addEventListener("click", () => {
        delete data.budgets[selectedMonth][category];
        if (Object.keys(data.budgets[selectedMonth]).length === 0) delete data.budgets[selectedMonth];
        saveData();
        render();
      });
      footer.append(remove);
      row.append(heading, track, footer);
      budgetList.append(row);
    }
  }

  function shiftMonth(monthKey, amount) {
    const [year, month] = monthKey.split("-").map(Number);
    const shifted = new Date(year, month - 1 + amount, 1);
    return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
  }

  function renderMonthlyReport() {
    const months = Array.from({ length: 6 }, (_, index) => shiftMonth(selectedMonth, index - 5));
    const monthlyValues = months.map((month) => ({ month, ...monthTotals(month) }));
    const maxValue = Math.max(0, ...monthlyValues.flatMap((item) => [item.income, item.expense]));
    const chart = $("#monthlyReportChart");
    chart.replaceChildren();
    $("#reportPeriodLabel").textContent = `${formatMonth(months[0])} – ${formatMonth(months[months.length - 1])}`;
    chart.setAttribute("aria-label", `Grafik pemasukan dan pengeluaran ${formatMonth(months[0])} sampai ${formatMonth(months[months.length - 1])}`);

    for (const item of monthlyValues) {
      const column = document.createElement("div");
      column.className = "report-month";
      const bars = document.createElement("div");
      bars.className = "report-bars";
      for (const metric of ["income", "expense"]) {
        const bar = document.createElement("span");
        bar.className = `report-bar ${metric === "income" ? "income-bar" : "expense-bar"}`;
        bar.style.height = maxValue > 0 ? `${item[metric] / maxValue * 100}%` : "0%";
        bar.setAttribute("aria-hidden", "true");
        bars.append(bar);
      }
      const label = document.createElement("span");
      label.className = "report-month-label";
      const monthNumber = Number(item.month.slice(5, 7));
      label.textContent = MONTHS_ID[monthNumber - 1].slice(0, 3);
      label.title = formatMonth(item.month);
      column.append(bars, label);
      chart.append(column);
    }
  }

  function recurringDate(month, day) {
    return `${month}-${String(day).padStart(2, "0")}`;
  }

  function processRecurringTransactions() {
    const today = todayISO();
    const thisMonth = monthForDate(today);
    let changed = false;
    for (const schedule of data.recurringTransactions) {
      let month = monthForDate(schedule.startDate);
      while (month <= thisMonth) {
        const dueDate = recurringDate(month, schedule.day);
        if (dueDate >= schedule.startDate && dueDate <= today) {
          if (!data.months[month]) data.months[month] = [];
          const alreadyCreated = data.months[month].some((entry) =>
            entry.recurringId === schedule.id && entry.date === dueDate);
          if (!alreadyCreated) {
            data.months[month].push({
              id: `${schedule.id}-${dueDate}`,
              recurringId: schedule.id,
              type: schedule.type,
              description: schedule.description,
              amount: schedule.amount,
              category: schedule.category,
              account: schedule.account,
              date: dueDate,
              createdAt: new Date(`${dueDate}T12:00:00`).toISOString()
            });
            changed = true;
          }
        }
        month = shiftMonth(month, 1);
      }
    }
    if (changed) saveData();
  }

  function renderRecurringTransactions() {
    const list = $("#recurringList");
    list.replaceChildren();
    const schedules = data.recurringTransactions;
    $("#recurringEmpty").hidden = schedules.length > 0;
    for (const schedule of schedules) {
      const row = document.createElement("div");
      row.className = "recurring-row";
      const details = document.createElement("div");
      const name = document.createElement("div");
      name.className = "recurring-name";
      name.textContent = schedule.description;
      const meta = document.createElement("div");
      meta.className = "recurring-meta";
      const typeLabel = schedule.type === "income" ? "Pemasukan" : "Pengeluaran";
      const accountLabel = schedule.account === "digital" ? "Dompet digital/Rekening" : "Dompet biasa";
      meta.textContent = `${typeLabel} · ${schedule.category} · ${accountLabel} · tanggal ${schedule.day} tiap bulan`;
      details.append(name, meta);
      const amount = document.createElement("span");
      amount.className = "sensitive-amount";
      amount.dataset.privacyValue = schedule.type;
      amount.textContent = formatMoney(schedule.amount);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "budget-remove";
      remove.textContent = "Hapus";
      remove.setAttribute("aria-label", `Hapus jadwal ${schedule.description}`);
      remove.addEventListener("click", () => {
        if (!confirm(`Hapus jadwal "${schedule.description}"? Catatan yang sudah dibuat tetap tersimpan.`)) return;
        data.recurringTransactions = data.recurringTransactions.filter((item) => item.id !== schedule.id);
        saveData();
        render();
      });
      row.append(details, amount, remove);
      list.append(row);
    }
  }

  function syncHistoryControls() {
    $("#historyViewMode").value = historyViewMode;
    $("#monthFilterWrap").hidden = historyViewMode === "day";
    $("#dayFilterWrap").hidden = historyViewMode !== "day";
    $("#dayFilter").value = selectedDate;
  }

  function renderEntries() {
    const list = $("#transactionList");
    list.replaceChildren();
    const monthlyEntries = data.months[selectedMonth] || [];
    const entries = monthlyEntries
      .filter((entry) => historyViewMode !== "day" || entry.date === selectedDate)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    $("#emptyState").hidden = entries.length > 0;
    list.hidden = entries.length === 0;
    $("#emptyStateMessage").textContent = historyViewMode === "day"
      ? `Belum ada transaksi pada ${dateFormat.format(new Date(`${selectedDate}T00:00:00`))}.`
      : `Belum ada transaksi di ${formatMonth(selectedMonth)}.`;

    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "transaction-row";
      const symbol = document.createElement("span");
      symbol.className = `transaction-symbol ${entry.type}`;
      symbol.textContent = entry.type === "income" ? "↓" : entry.type === "expense" ? "↑" : entry.type.startsWith("gold") ? "✦" : entry.type === "loan-out" ? "↗" : entry.type === "loan-return" ? "↙" : entry.type === "transfer" ? "⇄" : "↔";
      symbol.setAttribute("aria-hidden", "true");

      const details = document.createElement("div");
      const description = document.createElement("div");
      description.className = "transaction-description";
      description.textContent = entry.description || entryLabel(entry);
      const meta = document.createElement("div");
      meta.className = "transaction-meta";
      const accountLabel = entry.account === "digital" ? "Dompet digital/Rekening" : "Dompet biasa";
      const accountDetail = entry.type === "transfer"
        ? `${entry.fromAccount === "digital" ? "Dompet digital/Rekening" : "Dompet biasa"} → ${entry.toAccount === "digital" ? "Dompet digital/Rekening" : "Dompet biasa"}`
        : accountLabel;
      const categoryDetail = entry.category ? ` · ${entry.category}` : "";
      meta.textContent = `${entryLabel(entry)} · ${dateFormat.format(new Date(`${entry.date}T00:00:00`))} · ${accountDetail}${categoryDetail}${entry.grams ? ` · ${decimalFormat.format(entry.grams)} gr` : ""}`;
      details.append(description, meta);

      const amount = document.createElement("span");
      amount.className = `transaction-amount ${entry.type === "income" || entry.type === "debt-add" || entry.type === "gold-sell" || entry.type === "loan-return" ? "positive" : entry.type === "expense" || entry.type === "debt-pay" || entry.type === "gold-buy" || entry.type === "loan-out" ? "negative" : ""}`;
      amount.dataset.privacyValue = entry.type === "income" ? "income" :
        entry.type === "expense" ? "expense" :
          entry.type === "debt-add" || entry.type === "debt-pay" ? "debt" :
            entry.type.startsWith("gold") ? "gold" : entry.type === "transfer" ? "balance" : "receivable";
      const sign = entry.type === "income" || entry.type === "debt-add" || entry.type === "gold-sell" || entry.type === "loan-return" ? "+" : entry.type === "expense" || entry.type === "debt-pay" || entry.type === "gold-buy" || entry.type === "loan-out" ? "−" : "";
      amount.textContent = `${sign}${formatMoney(entry.amount)}`;

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Hapus ${entry.description || entryLabel(entry)}`);
      remove.addEventListener("click", () => deleteEntry(selectedMonth, entry.id));
      row.append(symbol, details, amount, remove);
      list.append(row);
    }
    updateSummary();
    applyPrivacyState();
  }

  function render() {
    updateMonthFilter();
    syncHistoryControls();
    renderEntries();
    renderBudgets();
    renderMonthlyReport();
    renderRecurringTransactions();
    applyPrivacyState();
  }

  function addEntry(entry, month = monthForDate(entry.date)) {
    if (!data.months[month]) data.months[month] = [];
    data.months[month].push(entry);
    selectedMonth = month;
    if (historyViewMode === "day") selectedDate = entry.date;
    saveData();
    render();
  }

  function deleteEntry(month, id) {
    const entry = data.months[month]?.find((item) => item.id === id);
    if (!entry || !confirm(`Hapus catatan "${entry.description || entryLabel(entry)}"? Dampaknya pada saldo dan ringkasan akan dihitung ulang.`)) return;
    data.months[month] = data.months[month].filter((item) => item.id !== id);
    saveData();
    render();
  }

  function newEntry(type, values) {
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      type,
      description: values.description.trim(),
      amount: values.amount,
      date: values.date || todayISO(),
      createdAt: new Date().toISOString(),
      ...values.extra
    };
  }

  function parseMoney(value) {
    const digits = String(value).replace(/\D/g, "");
    return digits ? Number(digits) : 0;
  }

  function formatMoneyInput(input) {
    const value = input.value.replace(/\D/g, "");
    input.value = value ? numberFormat.format(Number(value)) : "";
  }

  function bindMoneyFormatting(root = document) {
    root.querySelectorAll("[data-money]").forEach((input) => {
      input.addEventListener("input", () => formatMoneyInput(input));
      input.addEventListener("blur", () => formatMoneyInput(input));
    });
  }

  const dialog = $("#actionDialog");
  const actionForm = $("#actionForm");
  let activeAction = "";

  function fieldMarkup(label, name, options = {}) {
    const type = options.type || "text";
    const placeholder = options.placeholder || "";
    const step = options.step ? ` step="${options.step}"` : "";
    const min = options.min !== undefined ? ` min="${options.min}"` : "";
    const moneyClass = options.money ? " money-input" : "";
    const moneyAttrs = options.money ? ' inputmode="numeric" data-money autocomplete="off"' : "";
    const prefix = options.money ? '<span class="currency-prefix">Rp</span>' : "";
    const input = `<input class="text-input${moneyClass}" id="dialog-${name}" name="${name}" type="${type}"${moneyAttrs}${step}${min} placeholder="${placeholder}" required>`;
    return `<div class="dialog-field"><label class="field-label" for="dialog-${name}">${label}</label>${options.money ? `<div class="input-with-prefix">${prefix}${input}</div>` : input}</div>`;
  }

  function accountFieldMarkup(name = "account", label = "Akun", defaultAccount = "cash") {
    const cashSelected = defaultAccount === "cash" ? " selected" : "";
    const digitalSelected = defaultAccount === "digital" ? " selected" : "";
    return `<div class="dialog-field"><label class="field-label" for="dialog-${name}">${label}</label><select class="text-input account-select" id="dialog-${name}" name="${name}"><option value="cash"${cashSelected}>Dompet biasa</option><option value="digital"${digitalSelected}>Dompet digital/Rekening</option></select></div>`;
  }

  function checkboxMarkup(name, label, checked) {
    return `<label class="dialog-check"><input type="checkbox" name="${name}"${checked ? " checked" : ""}>${label}</label>`;
  }

  function openAction(action) {
    activeAction = action;
    const fields = $("#dialogFields");
    const titles = {
      "debt-add": ["Tambah hutang", "Simpan hutang"],
      "debt-pay": ["Bayar hutang", "Catat pembayaran"],
      "loan-out": ["Pinjamkan uang", "Catat uang dipinjamkan"],
      "loan-return": ["Catat uang kembali", "Catat pengembalian"],
      transfer: ["Transfer antar akun", "Pindahkan saldo"],
      "gold-buy": ["Beli emas", "Catat pembelian"],
      "gold-sell": ["Jual emas", "Catat penjualan"],
      "balance-adjust": ["Atur saldo utama", "Simpan saldo"]
    };
    $("#dialogTitle").textContent = titles[action][0];
    $("#dialogSubmit").textContent = titles[action][1];
    let markup = "";

    if (action === "transfer") {
      markup = `<p class="dialog-hint">Saldo hanya berpindah antar akun dan tidak dihitung sebagai pemasukan atau pengeluaran.</p>` +
        fieldMarkup("Keterangan", "description", { placeholder: "Contoh: Isi saldo rekening" }) +
        fieldMarkup("Nominal transfer", "amount", { money: true, placeholder: "0" }) +
        accountFieldMarkup("fromAccount", "Dari akun") +
        accountFieldMarkup("toAccount", "Ke akun", "digital");
    } else if (action === "debt-add") {
      markup = `<p class="dialog-hint">Dana hutang akan menambah saldo utama dan dihitung sebagai pemasukan bulan ini.</p>` +
        fieldMarkup("Keterangan", "description", { placeholder: "Contoh: Pinjaman keluarga" }) +
        fieldMarkup("Nominal hutang", "amount", { money: true, placeholder: "0" }) +
        accountFieldMarkup();
    } else if (action === "debt-pay") {
      markup = `<p class="dialog-hint">Sisa hutang: <strong data-privacy-value="debt">${formatMoney(calculateTotals().debt)}</strong>. Pembayaran dihitung sebagai pengeluaran bulan ini.</p>` +
        fieldMarkup("Keterangan", "description", { placeholder: "Contoh: Cicilan bulanan" }) +
        fieldMarkup("Nominal pembayaran", "amount", { money: true, placeholder: "0" }) +
        accountFieldMarkup() +
        checkboxMarkup("deductFromBalance", "Potong dari Saldo Utama", true);
    } else if (action === "loan-out" || action === "loan-return") {
      const isReturn = action === "loan-return";
      markup = `<p class="dialog-hint">${isReturn ? `Piutang belum kembali: <strong data-privacy-value="receivable">${formatMoney(calculateTotals().receivable)}</strong>` : "Saldo utama akan berkurang dan jumlah ini tercatat sebagai piutang."}</p>` +
        fieldMarkup("Peminjam / keterangan", "description", { placeholder: "Contoh: Pinjaman untuk Budi" }) +
        fieldMarkup(isReturn ? "Nominal pengembalian" : "Nominal dipinjamkan", "amount", { money: true, placeholder: "0" }) +
        accountFieldMarkup();
    } else if (action === "gold-buy") {
      markup = fieldMarkup("Berat emas (gram)", "grams", { type: "number", step: "0.01", min: "0.01", placeholder: "0.00" }) +
        fieldMarkup("Nominal pembelian", "amount", { money: true, placeholder: "0" }) +
        accountFieldMarkup() +
        checkboxMarkup("deductFromBalance", "Potong dari Saldo Utama", true);
    } else if (action === "gold-sell") {
      markup = `<p class="dialog-hint">Emas tersedia: <strong>${decimalFormat.format(calculateTotals().goldGrams)} gr</strong></p>` +
        fieldMarkup("Berat emas (gram)", "grams", { type: "number", step: "0.01", min: "0.01", placeholder: "0.00" }) +
        fieldMarkup("Nominal hasil penjualan", "amount", { money: true, placeholder: "0" }) +
        accountFieldMarkup() +
        checkboxMarkup("addToBalance", "Tambahkan ke Saldo Utama", true);
    } else {
      markup = `<p class="dialog-hint">Saldo utama saat ini (total): <strong data-privacy-value="balance">${formatMoney(calculateTotals().balance)}</strong>. Atur saldo akun yang dipilih tanpa mengubah riwayat transaksi.</p>` +
        accountFieldMarkup() +
        fieldMarkup("Saldo akun yang benar", "amount", { money: true, placeholder: "0" });
    }
    fields.innerHTML = markup;
    applyPrivacyState();
    bindMoneyFormatting(fields);
    dialog.showModal();
    const firstInput = fields.querySelector("input:not([type=checkbox])");
    if (firstInput) firstInput.focus();
  }

  function handleActionSubmit(event) {
    event.preventDefault();
    const formData = new FormData(actionForm);
    const amount = parseMoney(formData.get("amount") || "");
    const description = String(formData.get("description") || "").trim();
    const date = todayISO();

    if (activeAction === "balance-adjust") {
      if (amount < 0) return alert("Saldo tidak boleh negatif.");
      const account = formData.get("account") === "digital" ? "digital" : "cash";
      const totals = calculateTotals();
      if (account === "digital") {
        const openingBalance = data.digitalOpeningBalance || 0;
        data.digitalOpeningBalance = amount - (totals.digitalBalance - openingBalance);
      } else {
        data.openingBalance = amount - (totals.cashBalance - data.openingBalance);
      }
      saveData();
      dialog.close();
      render();
      return;
    }
    if (!amount || amount <= 0) return alert("Masukkan nominal lebih besar dari nol.");
    if (activeAction === "transfer") {
      const fromAccount = String(formData.get("fromAccount"));
      const toAccount = String(formData.get("toAccount"));
      if (fromAccount === toAccount) return alert("Pilih dua akun yang berbeda untuk transfer.");
      const totals = calculateTotals();
      const availableBalance = fromAccount === "digital" ? totals.digitalBalance : totals.cashBalance;
      if (amount > availableBalance) return alert("Saldo akun asal tidak mencukupi untuk transfer ini.");
      addEntry(newEntry("transfer", { description, amount, extra: { fromAccount, toAccount } }));
      dialog.close();
      return;
    }
    if (activeAction === "debt-pay" && amount > calculateTotals().debt) return alert("Nominal pembayaran melebihi total hutang.");
    if (activeAction === "loan-return" && amount > calculateTotals().receivable) return alert("Nominal pengembalian melebihi total piutang yang belum kembali.");

    if (activeAction === "debt-add") {
      addEntry(newEntry(activeAction, { description, amount, extra: { account: formData.get("account") } }));
    } else if (activeAction === "debt-pay") {
      addEntry(newEntry(activeAction, { description, amount, extra: { account: formData.get("account"), deductFromBalance: formData.has("deductFromBalance") } }));
    } else if (activeAction === "loan-out" || activeAction === "loan-return") {
      addEntry(newEntry(activeAction, { description, amount, extra: { account: formData.get("account") } }));
    } else if (activeAction === "gold-buy" || activeAction === "gold-sell") {
      const grams = Number(formData.get("grams"));
      if (!Number.isFinite(grams) || grams <= 0) return alert("Masukkan berat emas yang valid.");
      if (activeAction === "gold-sell" && grams > calculateTotals().goldGrams + 0.000001) return alert("Berat emas yang dijual melebihi persediaan.");
      const extra = activeAction === "gold-buy"
        ? { grams, account: formData.get("account"), deductFromBalance: formData.has("deductFromBalance") }
        : { grams, account: formData.get("account"), addToBalance: formData.has("addToBalance") };
      addEntry(newEntry(activeAction, { description: description || entryLabel({ type: activeAction }), amount, extra }));
    }
    dialog.close();
  }

  function setupMonthRollover() {
    const month = currentMonth();
    if (!data.months[month]) data.months[month] = [];
    data.activeMonth = month;
    selectedMonth = month;
    saveData();
  }

  updateCategoryOptions($("#transactionCategory"), "income");
  updateCategoryOptions($("#budgetCategory"), "expense");
  updateCategoryOptions($("#recurringCategory"), $("#recurringType").value);
  $("#transactionDate").value = todayISO();
  $("#dayFilter").value = todayISO();
  document.querySelectorAll("input[name=type]").forEach((radio) => radio.addEventListener("change", () => {
    const type = $("input[name=type]:checked").value;
    $("#incomeOption").classList.toggle("selected", type === "income");
    $("#expenseOption").classList.toggle("selected", type === "expense");
    $("#transactionAccountLabel").textContent = type === "income" ? "Pilih akun tujuan pemasukan" : "Pilih akun sumber pengeluaran";
    updateCategoryOptions($("#transactionCategory"), type);
  }));
  $("#recurringType").addEventListener("change", (event) => {
    updateCategoryOptions($("#recurringCategory"), event.currentTarget.value);
  });
  $("#amount").addEventListener("input", (event) => formatMoneyInput(event.currentTarget));
  $("#budgetAmount").addEventListener("input", (event) => formatMoneyInput(event.currentTarget));
  $("#recurringAmount").addEventListener("input", (event) => formatMoneyInput(event.currentTarget));
  $("#monthFilter").addEventListener("change", (event) => {
    selectedMonth = event.currentTarget.value;
    render();
  });
  $("#historyViewMode").addEventListener("change", (event) => {
    historyViewMode = event.currentTarget.value;
    if (historyViewMode === "day") {
      selectedDate = selectedMonth === currentMonth() ? todayISO() : `${selectedMonth}-01`;
      selectedMonth = monthForDate(selectedDate);
    }
    render();
  });
  $("#dayFilter").addEventListener("change", (event) => {
    if (!event.currentTarget.value) return;
    selectedDate = event.currentTarget.value;
    selectedMonth = monthForDate(selectedDate);
    render();
  });
  $("#transactionForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = parseMoney(formData.get("amount"));
    const description = String(formData.get("description") || "").trim();
    const date = String(formData.get("date") || "");
    if (!description || !amount || !date) return alert("Lengkapi keterangan, nominal, dan tanggal transaksi.");
    addEntry(newEntry(String(formData.get("type")), {
      description,
      amount,
      date,
      extra: { account: formData.get("account") || "cash", category: String(formData.get("category") || "Lainnya") }
    }));
    event.currentTarget.reset();
    $("#transactionDate").value = todayISO();
    $("#amount").value = "";
    $("#incomeOption").classList.add("selected");
    $("#expenseOption").classList.remove("selected");
    $("#transactionAccountLabel").textContent = "Pilih akun tujuan pemasukan";
    updateCategoryOptions($("#transactionCategory"), "income");
  });
  $("#budgetForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = parseMoney(formData.get("amount") || "");
    const category = String(formData.get("category") || "");
    if (!category || amount <= 0) return alert("Pilih kategori dan batas anggaran yang lebih besar dari nol.");
    if (!data.budgets[selectedMonth]) data.budgets[selectedMonth] = {};
    data.budgets[selectedMonth][category] = amount;
    saveData();
    event.currentTarget.reset();
    render();
  });
  $("#recurringForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = parseMoney(formData.get("amount") || "");
    const day = Number(formData.get("day"));
    const type = String(formData.get("type"));
    const category = String(formData.get("category") || "");
    const description = String(formData.get("description") || "").trim();
    if (!description || !category || amount <= 0 || !Number.isInteger(day) || day < 1 || day > 28) {
      return alert("Lengkapi transaksi berulang dengan nominal valid dan tanggal antara 1–28.");
    }
    data.recurringTransactions.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type,
      description,
      category,
      amount,
      account: String(formData.get("account") || "cash"),
      day,
      startDate: todayISO()
    });
    event.currentTarget.reset();
    updateCategoryOptions($("#recurringCategory"), $("#recurringType").value);
    processRecurringTransactions();
    saveData();
    render();
  });
  document.querySelectorAll("[data-action]").forEach((button) => button.addEventListener("click", () => openAction(button.dataset.action)));
  $("#adjustBalanceButton").addEventListener("click", () => openAction("balance-adjust"));
  $("#dialogClose").addEventListener("click", () => dialog.close());
  $("#dialogCancel").addEventListener("click", () => dialog.close());
  actionForm.addEventListener("submit", handleActionSubmit);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  $("#themeToggle").addEventListener("click", () => document.body.classList.toggle("light-theme"));
  document.querySelectorAll("[data-privacy-toggle]").forEach((button) => {
    button.addEventListener("click", () => togglePrivacyGroup(button.dataset.privacyToggle));
  });
  $("#exportButton").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `uangku-backup-${currentMonth()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  $("#importButton").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async (event) => {
    const input = event.currentTarget;
    const file = input.files[0];
    if (!file) return;
    try {
      const imported = JSON.parse(await file.text());
      if (!isValidData(imported)) {
        alert("File JSON tidak valid atau formatnya tidak didukung. Data saat ini tidak berubah.");
        return;
      }
      if (!confirm("Import akan mengganti seluruh data yang tersimpan di perangkat ini. Lanjutkan?")) return;
      data = imported;
      if (!data.budgets) data.budgets = {};
      if (!data.recurringTransactions) data.recurringTransactions = [];
      const month = currentMonth();
      if (!data.months[month]) data.months[month] = [];
      data.activeMonth = month;
      selectedMonth = month;
      selectedDate = todayISO();
      saveData();
      render();
      alert("Data berhasil dipulihkan.");
    } catch (error) {
      alert(`File JSON gagal dibaca: ${error.message}`);
    } finally {
      input.value = "";
    }
  });

  setupMonthRollover();
  processRecurringTransactions();
  render();
})();
