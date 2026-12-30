(() => {
  const adminLayout = document.querySelector(".admin-layout");
  const editorPanel = document.getElementById("admin-editor-panel");
  const editorCloseBtn = document.getElementById("admin-editor-close-btn");
  const queueList = document.getElementById("admin-queue-list");
  const queueHeading = document.getElementById("admin-queue-heading");
  const queueCount = document.getElementById("admin-queue-count");
  const statusBox = document.getElementById("admin-status");
  const emptyMsg = document.getElementById("admin-empty-msg");
  const editForm = document.getElementById("admin-edit-form");

  const authGate = document.getElementById("admin-auth-gate");
  const authForm = document.getElementById("admin-auth-form");
  const passphraseInput = document.getElementById("admin-passphrase-input");
  const unlockBtn = document.getElementById("admin-unlock-btn");
  const lockBtn = document.getElementById("admin-lock-btn");
  const workspace = document.getElementById("admin-workspace");
  const publicationsPanel = document.getElementById("admin-publications-panel");
  const insightsPanel = document.getElementById("admin-insights-panel");

  const searchInput = document.getElementById("admin-search-input");
  const searchClearBtn = document.getElementById("admin-search-clear");

  const editId = document.getElementById("edit-id");
  const editMetaPills = document.getElementById("edit-meta-pills");
  const editReasonBox = document.getElementById("edit-reason-box");
  const editTitle = document.getElementById("edit-title");
  const editSlug = document.getElementById("edit-slug");
  const editAuthorName = document.getElementById("edit-author-name");
  const editAuthorId = document.getElementById("edit-author-id");
  const editAuthorBio = document.getElementById("edit-author-bio");
  const editAuthorWebsite = document.getElementById("edit-author-website");
  const editGenresPicker = document.getElementById("edit-genres-picker");
  const editGenresExtra = document.getElementById("edit-genres-extra");
  const editRejectedByPills = document.getElementById("edit-rejected-by-pills");
  const editRejectedByEmpty = document.getElementById("edit-rejected-by-empty");
  const editRejectedByInput = document.getElementById("edit-rejected-by-input");
  const editRejectedByAddBtn = document.getElementById("edit-rejected-by-add");
  const editRejectedBySuggestions = document.getElementById("edit-rejected-by-suggestions");
  const editMarkdown = document.getElementById("edit-markdown");
  const suggestedWrap = document.getElementById("suggested-pubs-wrap");
  const suggestedList = document.getElementById("suggested-pubs-list");

  const paginationWrap = document.getElementById("admin-pagination");
  const pagePrevBtn = document.getElementById("admin-page-prev");
  const pageNextBtn = document.getElementById("admin-page-next");
  const pageInfoEl = document.getElementById("admin-page-info");

  const publishBtn = document.getElementById("admin-publish-btn");
  const declineBtn = document.getElementById("admin-decline-btn");
  const delistBtn = document.getElementById("admin-delist-btn");
  const deleteBtn = document.getElementById("admin-delete-btn");

  const statusTabs = document.querySelectorAll("[data-status-tab]");
  const publicationsTab = document.querySelector('[data-view-tab="publications"]');
  const insightsTab = document.querySelector('[data-view-tab="insights"]');

  // Modals
  const declineModal = document.getElementById("decline-modal");
  const declineModalSummary = document.getElementById("decline-modal-summary");
  const declineModalForm = document.getElementById("decline-modal-form");
  const declineReasonInput = document.getElementById("decline-reason-input");
  const declineSendEmail = document.getElementById("decline-send-email");
  const declineConfirmBtn = document.getElementById("decline-confirm-btn");

  const delistModal = document.getElementById("delist-modal");
  const delistModalSummary = document.getElementById("delist-modal-summary");
  const delistModalForm = document.getElementById("delist-modal-form");
  const delistReasonInput = document.getElementById("delist-reason-input");
  const delistSendEmail = document.getElementById("delist-send-email");
  const delistConfirmBtn = document.getElementById("delist-confirm-btn");

  const deleteModal = document.getElementById("delete-modal");
  const deleteModalSummary = document.getElementById("delete-modal-summary");
  const deletePublishedWarning = document.getElementById("delete-published-warning");
  const deleteConfirmBtn = document.getElementById("delete-confirm-btn");

  // Publications Management elements
  const pubFilterBtns = document.querySelectorAll("[data-pub-filter]");
  const pubCountActive = document.getElementById("pub-count-active");
  const pubCountRetired = document.getElementById("pub-count-retired");
  const pubCountAll = document.getElementById("pub-count-all");
  const pubSearchInput = document.getElementById("pub-search-input");
  const pubAddForm = document.getElementById("pub-add-form");
  const pubAddInput = document.getElementById("pub-add-input");
  const pubAddBtn = document.getElementById("pub-add-btn");
  const pubListMeta = document.getElementById("pub-list-meta");
  const pubListEl = document.getElementById("pub-list");

  const pubRenameModal = document.getElementById("pub-rename-modal");
  const pubRenameSummary = document.getElementById("pub-rename-summary");
  const pubRenameWarning = document.getElementById("pub-rename-warning");
  const pubRenameForm = document.getElementById("pub-rename-form");
  const pubRenameInput = document.getElementById("pub-rename-input");
  const pubRenameNoteWrap = document.getElementById("pub-rename-note-wrap");
  const pubRenameNote = document.getElementById("pub-rename-note");
  const pubRenameConfirmBtn = document.getElementById("pub-rename-confirm-btn");

  const pubRemoveModal = document.getElementById("pub-remove-modal");
  const pubRemoveSummary = document.getElementById("pub-remove-summary");
  const pubRemoveWarning = document.getElementById("pub-remove-warning");
  const pubRemoveForm = document.getElementById("pub-remove-form");
  const pubRemoveScopeWrap = document.getElementById("pub-remove-scope-wrap");
  const pubRemoveNoteWrap = document.getElementById("pub-remove-note-wrap");
  const pubRemoveNote = document.getElementById("pub-remove-note");
  const pubRemoveConfirmBtn = document.getElementById("pub-remove-confirm-btn");

  const pubConsolidateModal = document.getElementById("pub-consolidate-modal");
  const pubConsolidateSummary = document.getElementById("pub-consolidate-summary");
  const pubConsolidateForm = document.getElementById("pub-consolidate-form");
  const pubConsolidateFilter = document.getElementById("pub-consolidate-filter");
  const pubConsolidateTarget = document.getElementById("pub-consolidate-target");
  const pubConsolidateConfirmBtn = document.getElementById("pub-consolidate-confirm-btn");

  const pubNoteModal = document.getElementById("pub-note-modal");
  const pubNoteSummary = document.getElementById("pub-note-summary");
  const pubNoteForm = document.getElementById("pub-note-form");
  const pubNoteInput = document.getElementById("pub-note-input");
  const pubNoteRestore = document.getElementById("pub-note-restore");
  const pubNoteConfirmBtn = document.getElementById("pub-note-confirm-btn");

  // Insights elements
  const rangePresetBtns = document.querySelectorAll("[data-range-preset]");
  const insightsDateForm = document.getElementById("insights-date-form");
  const insightsFromInput = document.getElementById("insights-from");
  const insightsToInput = document.getElementById("insights-to");
  const kpiOpen = document.getElementById("kpi-open");
  const kpiOverdue = document.getElementById("kpi-overdue");
  const kpiOverdueCard = document.getElementById("kpi-overdue-card");
  const kpiTotal = document.getElementById("kpi-total");
  const kpiPendingSub = document.getElementById("kpi-pending-sub");
  const kpiAcceptance = document.getElementById("kpi-acceptance");
  const kpiDecidedSub = document.getElementById("kpi-decided-sub");
  const chartAcceptanceEl = document.getElementById("chart-acceptance");
  const chartAcceptanceStat = document.getElementById("chart-acceptance-stat");
  const chartReferralEl = document.getElementById("chart-referral");
  const chartReferralStat = document.getElementById("chart-referral-stat");
  const chartPaymentEl = document.getElementById("chart-payment");
  const chartPaymentStat = document.getElementById("chart-payment-stat");
  const chartOverTimeEl = document.getElementById("chart-over-time");

  // Insights Traffic & D1 elements
  const trafficRangeNote = document.getElementById("traffic-range-note");
  const trafficSetupNotice = document.getElementById("traffic-setup-notice");
  const trafficContent = document.getElementById("traffic-content");
  const kpiTrafficUniques = document.getElementById("kpi-traffic-uniques");
  const kpiTrafficPageviews = document.getElementById("kpi-traffic-pageviews");
  const kpiTrafficCountries = document.getElementById("kpi-traffic-countries");
  const chartTrafficOverTimeEl = document.getElementById("chart-traffic-over-time");
  const chartTrafficHourlyEl = document.getElementById("chart-traffic-hourly");
  const chartHourlyStat = document.getElementById("chart-hourly-stat");
  const chartTrafficCountriesEl = document.getElementById("chart-traffic-countries");
  const chartCountriesStat = document.getElementById("chart-countries-stat");
  const chartTrafficPagesEl = document.getElementById("chart-traffic-pages");
  const chartPagesStat = document.getElementById("chart-pages-stat");

  const d1SetupNotice = document.getElementById("d1-setup-notice");
  const d1Content = document.getElementById("d1-content");
  const d1ReadsCard = document.getElementById("d1-reads-card");
  const d1ReadsPct = document.getElementById("d1-reads-pct");
  const d1ReadsVal = document.getElementById("d1-reads-val");
  const d1ReadsBar = document.getElementById("d1-reads-bar");
  const d1ReadsSub = document.getElementById("d1-reads-sub");
  const d1WritesCard = document.getElementById("d1-writes-card");
  const d1WritesPct = document.getElementById("d1-writes-pct");
  const d1WritesVal = document.getElementById("d1-writes-val");
  const d1WritesBar = document.getElementById("d1-writes-bar");
  const d1WritesSub = document.getElementById("d1-writes-sub");
  const d1PeriodReadQ = document.getElementById("d1-period-read-q");
  const d1PeriodReadRows = document.getElementById("d1-period-read-rows");
  const d1PeriodWriteQ = document.getElementById("d1-period-write-q");
  const d1PeriodWriteRows = document.getElementById("d1-period-write-rows");
  const d1TodayReadQ = document.getElementById("d1-today-read-q");
  const d1TodayReadRows = document.getElementById("d1-today-read-rows");
  const d1TodayWriteQ = document.getElementById("d1-today-write-q");
  const d1TodayWriteRows = document.getElementById("d1-today-write-rows");

  if (!queueList || !editForm) return;

  const TOKEN_KEY = "classm_admin_token";
  const PIE_COLORS = [
    "#ff5e42",
    "#ff9a62",
    "#5eead4",
    "#a78bfa",
    "#facc15",
    "#60a5fa",
    "#f472b6",
    "#989ba3",
  ];
  const STATUS_LABELS = {
    paid: "READY",
    pending_payment: "NOT SUBMITTED",
    published: "PUBLISHED",
    delisted: "DELISTED",
    declined: "DECLINED",
  };
  const HEADING_LABELS = {
    paid: "READY TO REVIEW (OLDEST FIRST)",
    pending_payment: "NOT SUBMITTED (AUTO-REMINDER AT 2D · DELETED AT 9D)",
    published: "PUBLISHED (NEWEST FIRST)",
    delisted: "DELISTED (NEWEST FIRST)",
    declined: "DECLINED (NEWEST FIRST)",
  };

  const PAGE_SIZE = 25;
  let activeView = "queue"; // "queue" | "publications" | "insights"
  let currentStatus = "paid";
  let currentSearch = "";
  let currentPage = 1;
  let totalSubmissions = 0;
  let totalPages = 1;
  let submissions = [];
  let selectedItem = null;
  let searchDebounceTimer = null;

  let editRejectedByList = [];
  let editExtraGenres = [];
  let knownPublicationNames = [];
  let publicationsAutocompleteLoaded = false;

  let allPublications = [];
  let currentPubFilter = "active"; // "active" | "retired" | "all"
  let activePubActionItem = null;

  const TAB_BASE_LABELS = {
    paid: "READY TO REVIEW",
    pending_payment: "NOT SUBMITTED",
    published: "PUBLISHED",
    delisted: "DELISTED",
    declined: "DECLINED",
  };

  // =========================================================================
  // AUTH & HELPERS
  // =========================================================================
  function getStoredToken() {
    try {
      return window.sessionStorage.getItem(TOKEN_KEY) || "";
    } catch {
      return "";
    }
  }

  function setStoredToken(token) {
    try {
      if (token) {
        window.sessionStorage.setItem(TOKEN_KEY, token);
      } else {
        window.sessionStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // Ignore storage restrictions
    }
  }

  function buildAuthHeaders(extra = {}) {
    const headers = { ...extra };
    const token = getStoredToken();
    if (token) {
      headers["X-Admin-Passphrase"] = token;
    }
    return headers;
  }

  function showStatus(message, type = "error") {
    statusBox.textContent = message;
    statusBox.className = `form-status form-status--${type}`;
    statusBox.hidden = false;
  }

  function clearStatus() {
    statusBox.hidden = true;
  }

  function parseDbDate(ts) {
    if (!ts) return null;
    const iso = String(ts).includes("T") ? String(ts) : String(ts).replace(" ", "T") + "Z";
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function formatDateTime(ts) {
    const d = parseDbDate(ts);
    if (!d) return String(ts || "");
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function isOlderThanWeek(ts) {
    const d = parseDbDate(ts);
    if (!d) return false;
    return Date.now() - d.getTime() > 7 * 24 * 60 * 60 * 1000;
  }

  function formatEmailNote(emailResult) {
    if (!emailResult) return "";
    if (emailResult.skipped) {
      return emailResult.reason
        ? `Author email skipped (${emailResult.reason}).`
        : "Author email skipped.";
    }
    if (emailResult.error) return `Author email failed: ${emailResult.error}.`;
    return "Author notified by email.";
  }

  function showAuthGate(errorMessage = "") {
    if (workspace) workspace.hidden = true;
    if (publicationsPanel) publicationsPanel.hidden = true;
    if (insightsPanel) insightsPanel.hidden = true;
    if (authGate) authGate.hidden = false;
    if (lockBtn) lockBtn.hidden = true;
    if (errorMessage) {
      showStatus(errorMessage, "error");
    } else {
      clearStatus();
    }
    if (passphraseInput) {
      passphraseInput.value = "";
      passphraseInput.focus();
    }
  }

  function showActiveView() {
    if (authGate) authGate.hidden = true;
    if (lockBtn) lockBtn.hidden = !getStoredToken();
    if (workspace) workspace.hidden = activeView !== "queue";
    if (publicationsPanel) publicationsPanel.hidden = activeView !== "publications";
    if (insightsPanel) insightsPanel.hidden = activeView !== "insights";
  }

  function setActiveNavButton(el) {
    statusTabs.forEach((t) => t.classList.remove("is-active"));
    if (publicationsTab) publicationsTab.classList.remove("is-active");
    if (insightsTab) insightsTab.classList.remove("is-active");
    if (el) el.classList.add("is-active");
  }

  // =========================================================================
  // MODALS
  // =========================================================================
  function openModal(modalEl) {
    if (modalEl) modalEl.hidden = false;
  }

  function closeModal(modalEl) {
    if (modalEl) modalEl.hidden = true;
  }

  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.closeModal);
      closeModal(target);
    });
  });

  [
    declineModal,
    delistModal,
    deleteModal,
    pubRenameModal,
    pubRemoveModal,
    pubConsolidateModal,
    pubNoteModal,
  ].forEach((overlay) => {
    if (!overlay) return;
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeModal(overlay);
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeModal(declineModal);
      closeModal(delistModal);
      closeModal(deleteModal);
      closeModal(pubRenameModal);
      closeModal(pubRemoveModal);
      closeModal(pubConsolidateModal);
      closeModal(pubNoteModal);
    }
  });

  document.querySelectorAll(".reason-chips").forEach((group) => {
    const targetInput = document.getElementById(group.dataset.reasonTarget);
    if (!targetInput) return;
    group.querySelectorAll("[data-reason-text]").forEach((chip) => {
      chip.addEventListener("click", () => {
        targetInput.value = chip.dataset.reasonText;
        targetInput.focus();
      });
    });
  });

  // =========================================================================
  // QUEUE & EDITORIAL CONSOLE
  // =========================================================================
  const mobileEditorQuery =
    typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 720px)") : null;

  function isMobileEditorLayout() {
    return Boolean(mobileEditorQuery && mobileEditorQuery.matches);
  }

  function dockEditorPanelToLayout() {
    if (!editorPanel || !adminLayout) return;
    editorPanel.classList.remove("is-inline-mobile");
    if (editorPanel.parentElement !== adminLayout) {
      adminLayout.appendChild(editorPanel);
    }
  }

  function syncEditorPanelPlacement({ scrollIntoView = false } = {}) {
    if (!editorPanel || !adminLayout) return;

    const queueButtons = Array.from(queueList.querySelectorAll(".admin-queue-item"));
    queueButtons.forEach((el) => {
      const isSelected = Boolean(selectedItem && el.dataset.submissionId === selectedItem.id);
      el.classList.toggle("is-selected", isSelected);
      el.setAttribute("aria-expanded", String(isSelected));
    });

    if (isMobileEditorLayout() && selectedItem) {
      const activeBtn = queueButtons.find((el) => el.dataset.submissionId === selectedItem.id);
      if (activeBtn) {
        editorPanel.classList.add("is-inline-mobile");
        editorPanel.classList.remove("is-empty-mobile");
        activeBtn.insertAdjacentElement("afterend", editorPanel);
        if (scrollIntoView) {
          activeBtn.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        return;
      }
    }

    dockEditorPanelToLayout();
    editorPanel.classList.toggle("is-empty-mobile", isMobileEditorLayout() && !selectedItem);
  }

  if (editorCloseBtn) {
    editorCloseBtn.addEventListener("click", () => {
      resetEditor();
    });
  }

  if (mobileEditorQuery) {
    const handleViewportChange = () => syncEditorPanelPlacement();
    if (typeof mobileEditorQuery.addEventListener === "function") {
      mobileEditorQuery.addEventListener("change", handleViewportChange);
    } else if (typeof mobileEditorQuery.addListener === "function") {
      mobileEditorQuery.addListener(handleViewportChange);
    }
  }

  function resetEditor() {
    selectedItem = null;
    editForm.hidden = true;
    emptyMsg.hidden = false;
    syncEditorPanelPlacement();
  }

  function renderEditGenres(genres) {
    const clean = Array.from(new Set((genres || []).map((g) => String(g || "").trim()).filter(Boolean)));
    const selectedSet = new Set(clean);
    const knownSet = new Set();

    if (editGenresPicker) {
      editGenresPicker.querySelectorAll(".genre-option").forEach((label) => {
        const input = label.querySelector('input[type="checkbox"]');
        if (!input) return;
        knownSet.add(input.value);
        input.checked = selectedSet.has(input.value);
        label.classList.toggle("is-selected", input.checked);
      });
    }

    editExtraGenres = clean.filter((g) => !knownSet.has(g));
    renderEditExtraGenres();
  }

  function renderEditExtraGenres() {
    if (!editGenresExtra) return;
    editGenresExtra.replaceChildren();
    if (!editExtraGenres.length) {
      editGenresExtra.hidden = true;
      return;
    }
    editGenresExtra.hidden = false;
    editExtraGenres.forEach((genre, idx) => {
      const pill = document.createElement("span");
      pill.className = "selected-venue-pill";
      const label = document.createElement("span");
      label.textContent = genre;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.setAttribute("aria-label", `Remove genre ${genre}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        editExtraGenres.splice(idx, 1);
        renderEditExtraGenres();
      });
      pill.appendChild(label);
      pill.appendChild(removeBtn);
      editGenresExtra.appendChild(pill);
    });
  }

  function getSelectedEditGenres() {
    const picked = editGenresPicker
      ? Array.from(editGenresPicker.querySelectorAll('input[type="checkbox"]:checked')).map(
          (cb) => cb.value
        )
      : [];
    return Array.from(new Set([...picked, ...editExtraGenres]));
  }

  if (editGenresPicker) {
    editGenresPicker.addEventListener("change", (event) => {
      const cb = event.target;
      if (!cb || cb.tagName !== "INPUT") return;
      const label = cb.closest(".genre-option");
      if (label) label.classList.toggle("is-selected", cb.checked);
    });
  }

  function normalizeVenueNameForEdit(name) {
    const clean = String(name || "").trim().replace(/\s+/g, " ");
    if (!clean) return "";
    const match = clean.match(/^(.+),\s*the$/i);
    if (match && match[1] && match[1].trim()) {
      return `The ${match[1].trim()}`;
    }
    return clean;
  }

  function renderEditRejectedByPills() {
    if (!editRejectedByPills) return;
    editRejectedByPills.replaceChildren();
    if (!editRejectedByList.length) {
      if (editRejectedByEmpty) {
        editRejectedByEmpty.hidden = false;
        editRejectedByPills.appendChild(editRejectedByEmpty);
      }
      return;
    }

    editRejectedByList.forEach((venue, index) => {
      const pill = document.createElement("span");
      pill.className = "selected-venue-pill";
      const text = document.createElement("span");
      text.textContent = venue;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.setAttribute("aria-label", `Remove ${venue}`);
      removeBtn.textContent = "×";
      removeBtn.addEventListener("click", () => {
        editRejectedByList.splice(index, 1);
        renderEditRejectedByPills();
        if (editRejectedByInput && editRejectedByInput.value.trim()) {
          renderEditRejectedBySuggestions(editRejectedByInput.value);
        }
      });
      pill.appendChild(text);
      pill.appendChild(removeBtn);
      editRejectedByPills.appendChild(pill);
    });
  }

  function addEditRejectedByVenue(rawName) {
    const clean = normalizeVenueNameForEdit(rawName);
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (editRejectedByList.some((v) => v.toLowerCase() === norm)) return;
    const canonical = knownPublicationNames.find((p) => p.toLowerCase() === norm);
    editRejectedByList.push(canonical || clean);
    renderEditRejectedByPills();
  }

  function renderEditRejectedBySuggestions(query) {
    if (!editRejectedBySuggestions) return;
    const q = String(query || "").trim().toLowerCase();
    if (!q || !knownPublicationNames.length) {
      editRejectedBySuggestions.hidden = true;
      editRejectedBySuggestions.replaceChildren();
      return;
    }
    const existingSet = new Set(editRejectedByList.map((v) => v.toLowerCase()));
    const matches = knownPublicationNames
      .filter((pub) => !existingSet.has(pub.toLowerCase()) && pub.toLowerCase().includes(q))
      .slice(0, 12);

    editRejectedBySuggestions.replaceChildren();
    if (!matches.length) {
      editRejectedBySuggestions.hidden = true;
      return;
    }
    matches.forEach((pub) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "venue-suggestion-btn";
      btn.textContent = pub;
      btn.addEventListener("click", () => {
        addEditRejectedByVenue(pub);
        if (editRejectedByInput) {
          editRejectedByInput.value = "";
          editRejectedByInput.focus();
        }
        editRejectedBySuggestions.hidden = true;
      });
      editRejectedBySuggestions.appendChild(btn);
    });
    editRejectedBySuggestions.hidden = false;
  }

  function ensurePublicationAutocomplete() {
    if (publicationsAutocompleteLoaded) return;
    publicationsAutocompleteLoaded = true;
    fetch("/api/publications")
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        knownPublicationNames = Array.isArray(list) ? list : [];
      })
      .catch(() => {
        knownPublicationNames = [];
      });
  }

  if (editRejectedByInput) {
    editRejectedByInput.addEventListener("input", () => {
      ensurePublicationAutocomplete();
      renderEditRejectedBySuggestions(editRejectedByInput.value);
    });
    editRejectedByInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addEditRejectedByVenue(editRejectedByInput.value);
        editRejectedByInput.value = "";
        if (editRejectedBySuggestions) editRejectedBySuggestions.hidden = true;
      }
    });
  }

  if (editRejectedByAddBtn) {
    editRejectedByAddBtn.addEventListener("click", () => {
      if (!editRejectedByInput) return;
      addEditRejectedByVenue(editRejectedByInput.value);
      editRejectedByInput.value = "";
      if (editRejectedBySuggestions) editRejectedBySuggestions.hidden = true;
      editRejectedByInput.focus();
    });
  }

  function updateStatusTabCounts(statusCounts) {
    if (!statusCounts || typeof statusCounts !== "object") return;
    statusTabs.forEach((tab) => {
      const key = tab.dataset.statusTab;
      const base = TAB_BASE_LABELS[key];
      if (!base) return;
      const cnt = Number(statusCounts[key]);
      tab.textContent = Number.isFinite(cnt) ? `${base} (${cnt})` : base;
    });
  }

  function renderPaginationControls() {
    if (!paginationWrap) return;
    if (totalSubmissions <= PAGE_SIZE && currentPage <= 1) {
      paginationWrap.hidden = true;
      return;
    }
    paginationWrap.hidden = false;
    if (pageInfoEl) {
      pageInfoEl.textContent = `PAGE ${currentPage} / ${totalPages}`;
    }
    if (pagePrevBtn) pagePrevBtn.disabled = currentPage <= 1;
    if (pageNextBtn) pageNextBtn.disabled = currentPage >= totalPages;
  }

  if (pagePrevBtn) {
    pagePrevBtn.addEventListener("click", () => {
      if (currentPage <= 1) return;
      resetEditor();
      fetchQueue(currentStatus, { page: currentPage - 1 });
    });
  }

  if (pageNextBtn) {
    pageNextBtn.addEventListener("click", () => {
      if (currentPage >= totalPages) return;
      resetEditor();
      fetchQueue(currentStatus, { page: currentPage + 1 });
    });
  }

  function populateEditorFields(item) {
    editId.value = item.id;
    if (editMetaPills) {
      editMetaPills.replaceChildren();

      const statusPill = document.createElement("span");
      statusPill.className = "tag-chip";
      statusPill.textContent = `STATUS: ${STATUS_LABELS[item.status] || item.status.toUpperCase()}`;
      editMetaPills.appendChild(statusPill);

      const paymentPill = document.createElement("span");
      paymentPill.className = "tag-chip tag-chip--genre";
      if (item.status === "pending_payment") {
        paymentPill.textContent = "PAYMENT NOT COMPLETED";
      } else {
        paymentPill.textContent = item.promo_code ? `PROMO: ${item.promo_code}` : "PAID $3";
      }
      editMetaPills.appendChild(paymentPill);

      if (item.payment_status_detail === "refunded" || item.payment_status_detail === "disputed") {
        const alertPill = document.createElement("span");
        alertPill.className = "admin-queue-age-badge";
        alertPill.textContent = `STRIPE: ${item.payment_status_detail.toUpperCase()}`;
        editMetaPills.appendChild(alertPill);
      }

      if (item.status === "pending_payment") {
        const remPill = document.createElement("span");
        remPill.className = "tag-chip";
        const remVal = String(item.reminder_sent_at || "");
        if (remVal.startsWith("plan_restricted:")) {
          remPill.textContent = "REMINDER SKIPPED (FREE PLAN)";
        } else if (remVal.startsWith("bounced:")) {
          remPill.textContent = "REMINDER BOUNCED";
        } else if (remVal) {
          remPill.textContent = `REMINDER SENT: ${formatDateTime(remVal)}`;
        } else {
          remPill.textContent = "REMINDER SCHEDULED (2D) · AUTO-DELETE (9D)";
        }
        editMetaPills.appendChild(remPill);
      }

      if (item.created_at) {
        const datePill = document.createElement("span");
        datePill.className = "tag-chip";
        datePill.textContent = `SUBMITTED: ${formatDateTime(item.created_at)}`;
        editMetaPills.appendChild(datePill);
      }

      if (item.email) {
        const emailPill = document.createElement("span");
        emailPill.className = "tag-chip";
        emailPill.textContent = item.email;
        editMetaPills.appendChild(emailPill);
      }

      if (item.referral_source || item.referral_detail) {
        const refPill = document.createElement("span");
        refPill.className = "tag-chip tag-chip--venue";
        const refParts = [item.referral_source, item.referral_detail].filter(Boolean);
        refPill.textContent = `HEARD VIA: ${refParts.join(" — ")}`;
        editMetaPills.appendChild(refPill);
      }
    }

    if (editReasonBox) {
      if (item.status_reason && (item.status === "declined" || item.status === "delisted")) {
        editReasonBox.replaceChildren();
        const heading = document.createElement("strong");
        heading.textContent =
          item.status === "delisted" ? "Recorded Delist Reason" : "Recorded Decline Reason";
        const body = document.createElement("span");
        body.textContent = item.status_reason;
        editReasonBox.appendChild(heading);
        editReasonBox.appendChild(body);
        editReasonBox.hidden = false;
      } else {
        editReasonBox.hidden = true;
      }
    }

    editTitle.value = item.title || "";
    editSlug.value = item.slug || "";
    editAuthorName.value = item.author_name || "";
    editAuthorId.value = item.author_id || "";
    editAuthorBio.value = item.author_bio || "";
    editAuthorWebsite.value = item.author_website || "";
    renderEditGenres(item.genres || []);
    editRejectedByList = Array.isArray(item.rejectedBy) ? [...item.rejectedBy] : [];
    renderEditRejectedByPills();
    if (editRejectedByInput) editRejectedByInput.value = "";
    if (editRejectedBySuggestions) editRejectedBySuggestions.hidden = true;
    editMarkdown.value = item.markdown || "";

    suggestedList.replaceChildren();
    const suggested = item.suggestedPublications || [];
    if (suggested.length) {
      suggestedWrap.hidden = false;
      suggested.forEach((pub) => {
        const label = document.createElement("label");
        label.className = "genre-option is-selected";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = true;
        cb.value = pub;
        label.appendChild(cb);
        label.appendChild(document.createTextNode(pub));
        suggestedList.appendChild(label);
      });
    } else {
      suggestedWrap.hidden = true;
    }

    // Context-aware action buttons
    if (item.status === "published") {
      publishBtn.hidden = false;
      publishBtn.textContent = "UPDATE LIVE STORY ✦";
      declineBtn.hidden = true;
      delistBtn.hidden = false;
      deleteBtn.textContent = "DELETE FROM SITE & DB...";
    } else if (item.status === "delisted") {
      publishBtn.hidden = false;
      publishBtn.textContent = "RE-PUBLISH TO SITE ✦";
      declineBtn.hidden = true;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE FROM SITE & DB...";
    } else if (item.status === "declined") {
      publishBtn.hidden = false;
      publishBtn.textContent = "PUBLISH TO SITE ✦";
      declineBtn.hidden = true;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE...";
    } else if (item.status === "pending_payment") {
      // Not Submitted: Delete only (no Decline)
      publishBtn.hidden = true;
      declineBtn.hidden = true;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE...";
    } else {
      publishBtn.hidden = false;
      publishBtn.textContent = "PUBLISH TO SITE ✦";
      declineBtn.hidden = false;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE...";
    }
  }

  async function loadSubmissionIntoEditor(item) {
    selectedItem = item;
    clearStatus();
    emptyMsg.hidden = true;
    editForm.hidden = false;
    ensurePublicationAutocomplete();

    // Highlight active item in list
    queueList.querySelectorAll(".admin-queue-item").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.submissionId === item.id);
    });

    populateEditorFields(item);
    syncEditorPanelPlacement({ scrollIntoView: true });

    // List rows omit full markdown/bio to keep D1 queries lightweight; fetch full detail on click
    if (item.markdown === undefined) {
      editMarkdown.value = "Loading full story...";
      editMarkdown.disabled = true;
      publishBtn.disabled = true;
      try {
        const res = await fetch(`/api/admin/submissions/${encodeURIComponent(item.id)}`, {
          headers: buildAuthHeaders(),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          if (res.status === 401) setStoredToken("");
          showAuthGate(data.error || "Session expired. Please unlock again.");
          return;
        }
        if (!res.ok || !data.submission) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        if (!selectedItem || selectedItem.id !== item.id) return;
        selectedItem = data.submission;
        // Cache full detail onto the list entry so clicking back is instant
        const idx = submissions.findIndex((s) => s.id === item.id);
        if (idx >= 0) submissions[idx] = data.submission;
        populateEditorFields(data.submission);
      } catch (err) {
        if (!selectedItem || selectedItem.id !== item.id) return;
        showStatus(`Could not load full submission: ${err.message}`, "error");
        editMarkdown.value = "";
      } finally {
        editMarkdown.disabled = false;
        publishBtn.disabled = false;
      }
    }
  }

  async function fetchQueue(status, { fromLogin = false, page = 1 } = {}) {
    currentStatus = status;
    currentPage = Math.max(1, Number(page) || 1);
    if (queueHeading) {
      queueHeading.textContent = currentSearch
        ? `SEARCH RESULTS`
        : HEADING_LABELS[status] || "INCOMING TRANSMISSIONS";
    }
    if (queueCount) queueCount.textContent = "";
    if (paginationWrap) paginationWrap.hidden = true;

    dockEditorPanelToLayout();
    queueList.replaceChildren();
    const loadingEl = document.createElement("p");
    loadingEl.className = "form-hint";
    loadingEl.textContent = "Loading...";
    queueList.appendChild(loadingEl);

    const params = new URLSearchParams();
    params.set("page", String(currentPage));
    params.set("limit", String(PAGE_SIZE));
    if (currentSearch) {
      params.set("q", currentSearch);
    } else {
      params.set("status", status);
    }

    try {
      const res = await fetch(`/api/admin/submissions?${params.toString()}`, {
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        const hadToken = Boolean(getStoredToken());
        if (res.status === 401) setStoredToken("");
        const fallbackMsg =
          res.status === 401
            ? fromLogin || hadToken
              ? "Invalid admin passphrase. Please try again."
              : ""
            : data.error || `Access denied (HTTP ${res.status}).`;
        showAuthGate(data.error && (fromLogin || hadToken || res.status !== 401) ? data.error : fallbackMsg);
        return false;
      }
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      showActiveView();
      if (fromLogin) clearStatus();
      submissions = data.submissions || [];
      currentPage = Number(data.page) || 1;
      totalSubmissions = Number(data.total ?? submissions.length) || 0;
      totalPages = Math.max(1, Number(data.totalPages) || 1);
      if (data.statusCounts) updateStatusTabCounts(data.statusCounts);
      renderQueue();
      return true;
    } catch (err) {
      showActiveView();
      dockEditorPanelToLayout();
      queueList.replaceChildren();
      const errEl = document.createElement("p");
      errEl.className = "form-hint";
      errEl.textContent = `Admin API unavailable (${err.message}).`;
      queueList.appendChild(errEl);
      return false;
    }
  }

  function renderQueue() {
    dockEditorPanelToLayout();
    queueList.replaceChildren();
    if (queueCount) {
      if (totalSubmissions === 0) {
        queueCount.textContent = "0 entries";
      } else {
        const startIdx = (currentPage - 1) * PAGE_SIZE + 1;
        const endIdx = Math.min(totalSubmissions, startIdx + submissions.length - 1);
        queueCount.textContent = `${startIdx}–${endIdx} of ${totalSubmissions}`;
      }
    }
    renderPaginationControls();

    if (!submissions.length) {
      const emptyEl = document.createElement("p");
      emptyEl.className = "form-hint";
      emptyEl.textContent = currentSearch
        ? `No submissions matching "${currentSearch}".`
        : `No submissions in "${currentStatus}".`;
      queueList.appendChild(emptyEl);
      syncEditorPanelPlacement();
      return;
    }

    submissions.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hud-btn admin-queue-item";
      btn.dataset.submissionId = item.id;
      if (selectedItem && selectedItem.id === item.id) {
        btn.classList.add("is-selected");
      }

      const topRow = document.createElement("div");
      topRow.className = "admin-queue-top";

      const titleEl = document.createElement("strong");
      titleEl.textContent = item.title || "(Untitled)";
      topRow.appendChild(titleEl);

      if (currentSearch) {
        const statusBadge = document.createElement("span");
        statusBadge.className = "admin-status-badge";
        statusBadge.textContent = STATUS_LABELS[item.status] || item.status;
        topRow.appendChild(statusBadge);
      } else if (item.status === "paid" && isOlderThanWeek(item.created_at)) {
        const ageBadge = document.createElement("span");
        ageBadge.className = "admin-queue-age-badge";
        ageBadge.textContent = ">7D";
        topRow.appendChild(ageBadge);
      }

      const dateEl = document.createElement("span");
      dateEl.className = "admin-queue-date";
      dateEl.textContent = formatDateTime(item.created_at);

      const metaEl = document.createElement("span");
      metaEl.className = "form-hint";
      const badge = item.promo_code
        ? ` · PROMO:${item.promo_code}`
        : item.status === "pending_payment"
        ? " · UNPAID"
        : " · $3";
      const ref = item.referral_source ? ` · ${item.referral_source}` : "";
      metaEl.textContent = `${item.author_name} · ${item.word_count}w · ${(item.rejectedBy || []).length} rej${badge}${ref}`;

      btn.appendChild(topRow);
      btn.appendChild(dateEl);
      btn.appendChild(metaEl);
      btn.addEventListener("click", () => {
        if (isMobileEditorLayout() && selectedItem && selectedItem.id === item.id) {
          resetEditor();
          return;
        }
        loadSubmissionIntoEditor(item);
      });
      queueList.appendChild(btn);
    });

    syncEditorPanelPlacement();
  }

  // =========================================================================
  // SEARCH BAR
  // =========================================================================
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      currentSearch = searchInput.value.trim();
      if (searchClearBtn) searchClearBtn.hidden = !currentSearch;
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        fetchQueue(currentStatus);
      }, 220);
    });
  }

  if (searchClearBtn) {
    searchClearBtn.addEventListener("click", () => {
      searchInput.value = "";
      currentSearch = "";
      searchClearBtn.hidden = true;
      fetchQueue(currentStatus);
      searchInput.focus();
    });
  }

  // =========================================================================
  // AUTH EVENTS & TABS
  // =========================================================================
  if (authForm) {
    authForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const token = (passphraseInput && passphraseInput.value.trim()) || "";
      if (!token) return;

      if (unlockBtn) {
        unlockBtn.disabled = true;
        unlockBtn.textContent = "VERIFYING...";
      }
      setStoredToken(token);
      if (activeView === "insights") {
        await fetchInsights({ fromLogin: true });
      } else if (activeView === "publications") {
        await fetchPublications({ fromLogin: true });
      } else {
        await fetchQueue(currentStatus, { fromLogin: true });
      }
      if (unlockBtn) {
        unlockBtn.disabled = false;
        unlockBtn.textContent = "UNLOCK CONSOLE ✦";
      }
    });
  }

  if (lockBtn) {
    lockBtn.addEventListener("click", () => {
      setStoredToken("");
      resetEditor();
      submissions = [];
      showAuthGate();
    });
  }

  statusTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      activeView = "queue";
      setActiveNavButton(tab);
      showActiveView();
      if (searchInput && currentSearch) {
        searchInput.value = "";
        currentSearch = "";
        if (searchClearBtn) searchClearBtn.hidden = true;
      }
      resetEditor();
      fetchQueue(tab.dataset.statusTab);
    });
  });

  if (publicationsTab) {
    publicationsTab.addEventListener("click", () => {
      activeView = "publications";
      setActiveNavButton(publicationsTab);
      showActiveView();
      clearStatus();
      fetchPublications();
    });
  }

  if (insightsTab) {
    insightsTab.addEventListener("click", () => {
      activeView = "insights";
      setActiveNavButton(insightsTab);
      showActiveView();
      clearStatus();
      fetchInsights();
    });
  }

  // =========================================================================
  // PUBLISH, DECLINE, DELIST, DELETE ACTIONS
  // =========================================================================
  editForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearStatus();

    const approveSuggestedPublications = Array.from(
      suggestedList.querySelectorAll('input[type="checkbox"]:checked')
    ).map((cb) => cb.value);

    const payload = {
      id: editId.value,
      title: editTitle.value.trim(),
      slug: editSlug.value.trim(),
      authorName: editAuthorName.value.trim(),
      authorId: editAuthorId.value.trim(),
      authorBio: editAuthorBio.value.trim(),
      authorWebsite: editAuthorWebsite.value.trim(),
      genres: getSelectedEditGenres(),
      rejectedBy: [...editRejectedByList],
      approveSuggestedPublications,
      markdown: editMarkdown.value.trim(),
    };

    const originalLabel = publishBtn.textContent;
    publishBtn.disabled = true;
    publishBtn.textContent = "PUBLISHING...";

    try {
      const res = await fetch("/api/admin/publish", {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setStoredToken("");
        showAuthGate("Session expired or invalid passphrase. Please unlock again.");
        return;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const pubNote =
        data.approvedPublicationsCount > 0
          ? `Added ${data.approvedPublicationsCount} publication${data.approvedPublicationsCount === 1 ? "" : "s"} to directory.`
          : "";
      const emailNote = formatEmailNote(data.emailResult);
      const lead = data.updatedExisting ? "Live story updated!" : "Published live!";
      const summary = [lead, pubNote, emailNote, `Live URL: ${data.storyUrl}`]
        .filter(Boolean)
        .join(" ");
      showStatus(summary, "success");
      resetEditor();
      fetchQueue(currentStatus, { page: currentPage });
    } catch (err) {
      showStatus(err.message, "error");
    } finally {
      publishBtn.disabled = false;
      publishBtn.textContent = originalLabel;
    }
  });

  // Open Decline Modal
  function syncDeclineBtnLabel() {
    if (!declineConfirmBtn) return;
    const send = !declineSendEmail || declineSendEmail.checked;
    declineConfirmBtn.textContent = send ? "CONFIRM DECLINE & EMAIL" : "CONFIRM DECLINE (NO EMAIL)";
  }

  if (declineSendEmail) {
    declineSendEmail.addEventListener("change", syncDeclineBtnLabel);
  }

  declineBtn.addEventListener("click", () => {
    if (!selectedItem) return;
    declineReasonInput.value = "";
    if (declineSendEmail) declineSendEmail.checked = true;
    syncDeclineBtnLabel();
    declineModalSummary.textContent = `Story: "${selectedItem.title}" by ${selectedItem.author_name} (${selectedItem.email})`;
    openModal(declineModal);
    declineReasonInput.focus();
  });

  if (declineModalForm) {
    declineModalForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!selectedItem) return;
      const reason = declineReasonInput.value.trim();
      if (!reason) return;
      const sendEmail = !declineSendEmail || declineSendEmail.checked;

      declineConfirmBtn.disabled = true;
      declineConfirmBtn.textContent = "DECLINING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/decline", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ id: selectedItem.id, reason, sendEmail }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(declineModal);
          setStoredToken("");
          showAuthGate("Session expired or invalid passphrase. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(declineModal);
        showStatus(`Submission declined. ${formatEmailNote(data.emailResult)}`.trim(), "success");
        resetEditor();
        fetchQueue(currentStatus);
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        declineConfirmBtn.disabled = false;
        syncDeclineBtnLabel();
      }
    });
  }

  // Open Delist Modal
  function syncDelistBtnLabel() {
    if (!delistConfirmBtn) return;
    const send = !delistSendEmail || delistSendEmail.checked;
    delistConfirmBtn.textContent = send ? "CONFIRM DELIST & EMAIL" : "CONFIRM DELIST (NO EMAIL)";
  }

  if (delistSendEmail) {
    delistSendEmail.addEventListener("change", syncDelistBtnLabel);
  }

  if (delistBtn) {
    delistBtn.addEventListener("click", () => {
      if (!selectedItem) return;
      delistReasonInput.value = "";
      if (delistSendEmail) delistSendEmail.checked = true;
      syncDelistBtnLabel();
      delistModalSummary.textContent = `Story: "${selectedItem.title}" by ${selectedItem.author_name} (${selectedItem.email}) · /story/${selectedItem.slug}/`;
      openModal(delistModal);
      delistReasonInput.focus();
    });
  }

  if (delistModalForm) {
    delistModalForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!selectedItem) return;
      const reason = delistReasonInput.value.trim();
      if (!reason) return;
      const sendEmail = !delistSendEmail || delistSendEmail.checked;

      delistConfirmBtn.disabled = true;
      delistConfirmBtn.textContent = "DELISTING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/delist", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ id: selectedItem.id, reason, sendEmail }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(delistModal);
          setStoredToken("");
          showAuthGate("Session expired or invalid passphrase. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(delistModal);
        const emailNote = formatEmailNote(data.emailResult);
        showStatus(`Story delisted immediately from the starfield. ${emailNote}`.trim(), "success");
        resetEditor();
        fetchQueue(currentStatus);
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        delistConfirmBtn.disabled = false;
        syncDelistBtnLabel();
      }
    });
  }

  // Open Delete Confirmation Modal
  if (deleteBtn) {
    deleteBtn.addEventListener("click", () => {
      if (!selectedItem) return;
      const isLive = selectedItem.status === "published" || selectedItem.status === "delisted";
      deleteModalSummary.textContent = `Entry: "${selectedItem.title}" by ${selectedItem.author_name} (${STATUS_LABELS[selectedItem.status] || selectedItem.status})`;
      if (deletePublishedWarning) {
        deletePublishedWarning.hidden = !isLive;
      }
      openModal(deleteModal);
    });
  }

  if (deleteConfirmBtn) {
    deleteConfirmBtn.addEventListener("click", async () => {
      if (!selectedItem) return;
      deleteConfirmBtn.disabled = true;
      deleteConfirmBtn.textContent = "DELETING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/delete", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ id: selectedItem.id }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(deleteModal);
          setStoredToken("");
          showAuthGate("Session expired or invalid passphrase. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(deleteModal);
        showStatus(
          data.wasOnSite
            ? "Entry permanently deleted from the live site and D1."
            : "Entry permanently deleted from D1.",
          "success"
        );
        resetEditor();
        fetchQueue(currentStatus);
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        deleteConfirmBtn.disabled = false;
        deleteConfirmBtn.textContent = "PERMANENTLY DELETE";
      }
    });
  }

  // =========================================================================
  // INSIGHTS DASHBOARD & PURE-SVG CHARTS
  // =========================================================================
  function isoDateOffset(daysAgo) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - daysAgo);
    return d.toISOString().slice(0, 10);
  }

  function applyDatePreset(preset) {
    rangePresetBtns.forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.rangePreset === String(preset));
    });
    if (preset === "all") {
      insightsFromInput.value = "";
      insightsToInput.value = "";
    } else {
      const days = Number(preset) || 30;
      insightsFromInput.value = isoDateOffset(days - 1);
      insightsToInput.value = isoDateOffset(0);
    }
  }

  rangePresetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      applyDatePreset(btn.dataset.rangePreset);
      fetchInsights();
    });
  });

  if (insightsDateForm) {
    insightsDateForm.addEventListener("submit", (event) => {
      event.preventDefault();
      rangePresetBtns.forEach((btn) => btn.classList.remove("is-active"));
      fetchInsights();
    });
  }

  function createSvgEl(tag, attrs = {}) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    return el;
  }

  function renderPieChart(container, statEl, slices, headlineStat = "") {
    container.replaceChildren();
    const total = slices.reduce((sum, s) => sum + s.value, 0);
    if (statEl) statEl.textContent = headlineStat || `${total} total`;

    if (total === 0) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.style.margin = "24px 0";
      empty.textContent = "No data in selected period.";
      container.appendChild(empty);
      return;
    }

    const svg = createSvgEl("svg", {
      viewBox: "0 0 160 160",
      class: "pie-svg",
      role: "img",
    });

    const cx = 80;
    const cy = 80;
    const r = 68;
    const innerR = 36;

    if (slices.length === 1) {
      svg.appendChild(
        createSvgEl("circle", {
          cx,
          cy,
          r,
          fill: PIE_COLORS[0],
        })
      );
      svg.appendChild(
        createSvgEl("circle", {
          cx,
          cy,
          r: innerR,
          fill: "#090b10",
        })
      );
    } else {
      let startAngle = -Math.PI / 2;
      slices.forEach((slice, idx) => {
        const angle = (slice.value / total) * Math.PI * 2;
        const endAngle = startAngle + angle;
        const largeArc = angle > Math.PI ? 1 : 0;

        const x1 = cx + r * Math.cos(startAngle);
        const y1 = cy + r * Math.sin(startAngle);
        const x2 = cx + r * Math.cos(endAngle);
        const y2 = cy + r * Math.sin(endAngle);

        const ix1 = cx + innerR * Math.cos(endAngle);
        const iy1 = cy + innerR * Math.sin(endAngle);
        const ix2 = cx + innerR * Math.cos(startAngle);
        const iy2 = cy + innerR * Math.sin(startAngle);

        const d = [
          `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
          `A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
          `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
          `A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
          "Z",
        ].join(" ");

        const path = createSvgEl("path", {
          d,
          fill: PIE_COLORS[idx % PIE_COLORS.length],
          stroke: "#090b10",
          "stroke-width": "1.5",
        });
        const pct = Math.round((slice.value / total) * 100);
        const title = createSvgEl("title");
        title.textContent = `${slice.label}: ${slice.value} (${pct}%)`;
        path.appendChild(title);
        svg.appendChild(path);

        startAngle = endAngle;
      });
    }

    // Center total count
    const centerText = createSvgEl("text", {
      x: cx,
      y: cy + 5,
      "text-anchor": "middle",
      fill: "#eae7df",
      "font-size": "16",
      "font-weight": "700",
      "font-family": "Space Mono, monospace",
    });
    centerText.textContent = String(total);
    svg.appendChild(centerText);

    container.appendChild(svg);

    const legend = document.createElement("ul");
    legend.className = "pie-legend";
    slices.forEach((slice, idx) => {
      const li = document.createElement("li");
      const left = document.createElement("span");
      left.className = "pie-legend-left";

      const swatch = document.createElement("span");
      swatch.className = "pie-swatch";
      swatch.style.backgroundColor = PIE_COLORS[idx % PIE_COLORS.length];

      const name = document.createElement("span");
      name.className = "pie-legend-name";
      name.textContent = slice.label;
      name.title = slice.label;

      left.appendChild(swatch);
      left.appendChild(name);

      const val = document.createElement("span");
      val.className = "pie-legend-val";
      const pct = Math.round((slice.value / total) * 100);
      val.textContent = `${slice.value} (${pct}%)`;

      li.appendChild(left);
      li.appendChild(val);
      legend.appendChild(li);
    });
    container.appendChild(legend);
  }

  function renderLineChart(container, overTime) {
    container.replaceChildren();
    const points = (overTime && overTime.points) || [];
    if (!points.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.style.margin = "20px 0";
      empty.textContent = "No submissions in selected period.";
      container.appendChild(empty);
      return;
    }

    const width = 920;
    const height = 270;
    const pad = { top: 20, right: 24, bottom: 38, left: 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxVal = Math.max(1, ...points.map((p) => Math.max(p.all, p.paid)));
    const yTicksCount = Math.min(5, maxVal);

    const svg = createSvgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "line-chart-svg",
      role: "img",
    });

    // Horizontal grid lines & Y axis labels
    for (let i = 0; i <= yTicksCount; i++) {
      const val = Math.round((maxVal * i) / yTicksCount);
      const y = pad.top + plotH - (val / maxVal) * plotH;

      svg.appendChild(
        createSvgEl("line", {
          x1: pad.left,
          y1: y,
          x2: pad.left + plotW,
          y2: y,
          stroke: "rgba(234, 231, 223, 0.12)",
          "stroke-dasharray": i === 0 ? "none" : "3 4",
        })
      );

      const label = createSvgEl("text", {
        x: pad.left - 8,
        y: y + 4,
        "text-anchor": "end",
        fill: "#989ba3",
        "font-size": "11",
        "font-family": "Space Mono, monospace",
      });
      label.textContent = String(val);
      svg.appendChild(label);
    }

    const xForIndex = (idx) =>
      points.length === 1
        ? pad.left + plotW / 2
        : pad.left + (idx / (points.length - 1)) * plotW;
    const yForVal = (val) => pad.top + plotH - (val / maxVal) * plotH;

    // X-axis date ticks (up to 7 evenly spaced labels)
    const tickStep = Math.max(1, Math.ceil(points.length / 7));
    points.forEach((pt, idx) => {
      if (idx % tickStep !== 0 && idx !== points.length - 1) return;
      const x = xForIndex(idx);
      const lbl = createSvgEl("text", {
        x,
        y: height - 10,
        "text-anchor": idx === 0 ? "start" : idx === points.length - 1 ? "end" : "middle",
        fill: "#989ba3",
        "font-size": "10",
        "font-family": "Space Mono, monospace",
      });
      lbl.textContent = pt.date.length === 10 ? pt.date.slice(5) : pt.date;
      svg.appendChild(lbl);
    });

    // Soft area fill under "All Submissions"
    const allCoords = points.map((p, idx) => [xForIndex(idx), yForVal(p.all)]);
    const paidCoords = points.map((p, idx) => [xForIndex(idx), yForVal(p.paid)]);

    if (allCoords.length > 1) {
      const areaD = [
        `M ${allCoords[0][0].toFixed(2)} ${(pad.top + plotH).toFixed(2)}`,
        ...allCoords.map(([x, y]) => `L ${x.toFixed(2)} ${y.toFixed(2)}`),
        `L ${allCoords[allCoords.length - 1][0].toFixed(2)} ${(pad.top + plotH).toFixed(2)}`,
        "Z",
      ].join(" ");
      svg.appendChild(
        createSvgEl("path", {
          d: areaD,
          fill: "rgba(255, 154, 98, 0.11)",
        })
      );
    }

    const buildLinePath = (coords) =>
      coords.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");

    // All Submissions line (amber)
    svg.appendChild(
      createSvgEl("path", {
        d: buildLinePath(allCoords),
        fill: "none",
        stroke: "#ff9a62",
        "stroke-width": "2.4",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      })
    );

    // Paid ($3) Submissions line (dwarf red)
    svg.appendChild(
      createSvgEl("path", {
        d: buildLinePath(paidCoords),
        fill: "none",
        stroke: "#ff5e42",
        "stroke-width": "2.4",
        "stroke-dasharray": "5 3",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      })
    );

    const tooltip = document.createElement("div");
    tooltip.className = "line-chart-tooltip";
    tooltip.hidden = true;

    // Interactive points
    points.forEach((pt, idx) => {
      const x = xForIndex(idx);
      const yAll = yForVal(pt.all);
      const yPaid = yForVal(pt.paid);

      if (points.length <= 45 || pt.all > 0) {
        svg.appendChild(
          createSvgEl("circle", {
            cx: x,
            cy: yAll,
            r: pt.all > 0 ? "3.5" : "2",
            fill: "#ff9a62",
          })
        );
      }
      if (points.length <= 45 || pt.paid > 0) {
        svg.appendChild(
          createSvgEl("circle", {
            cx: x,
            cy: yPaid,
            r: pt.paid > 0 ? "3.5" : "2",
            fill: "#ff5e42",
          })
        );
      }

      const hit = createSvgEl("rect", {
        x: x - Math.max(8, plotW / Math.max(points.length, 1) / 2),
        y: pad.top,
        width: Math.max(16, plotW / Math.max(points.length, 1)),
        height: plotH,
        fill: "transparent",
        style: "cursor: crosshair;",
      });

      hit.addEventListener("mouseenter", () => {
        const prefix = overTime.granularity === "week" ? "Week of " : "";
        tooltip.textContent = `${prefix}${pt.date} · All: ${pt.all} · Paid ($3): ${pt.paid}`;
        tooltip.style.left = `${(x / width) * 100}%`;
        tooltip.style.top = `${(Math.min(yAll, yPaid) / height) * 100}%`;
        tooltip.hidden = false;
      });
      hit.addEventListener("mouseleave", () => {
        tooltip.hidden = true;
      });

      svg.appendChild(hit);
    });

    container.appendChild(svg);
    container.appendChild(tooltip);
  }

  async function fetchInsights({ fromLogin = false } = {}) {
    const params = new URLSearchParams();
    if (insightsFromInput && insightsFromInput.value) params.set("from", insightsFromInput.value);
    if (insightsToInput && insightsToInput.value) params.set("to", insightsToInput.value);

    try {
      const res = await fetch(`/api/admin/insights?${params.toString()}`, {
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        const hadToken = Boolean(getStoredToken());
        if (res.status === 401) setStoredToken("");
        const fallbackMsg =
          res.status === 401
            ? fromLogin || hadToken
              ? "Invalid admin passphrase. Please try again."
              : ""
            : data.error || `Access denied (HTTP ${res.status}).`;
        showAuthGate(data.error && (fromLogin || hadToken || res.status !== 401) ? data.error : fallbackMsg);
        return false;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      showActiveView();
      if (fromLogin) clearStatus();

      const kpis = data.kpis || {};
      const charts = data.charts || {};

      kpiOpen.textContent = String(kpis.openSubmissions ?? 0);
      kpiOverdue.textContent = String(kpis.openOlderThanWeek ?? 0);
      if (kpiOverdueCard) {
        kpiOverdueCard.classList.toggle("kpi-card--alert", (kpis.openOlderThanWeek || 0) > 0);
      }
      kpiTotal.textContent = String(kpis.totalCompleted ?? 0);
      if (kpiPendingSub) {
        kpiPendingSub.textContent = `${kpis.pendingPaymentCount || 0} incomplete checkout(s) excluded`;
      }
      kpiAcceptance.textContent =
        kpis.acceptanceRatePct === null || kpis.acceptanceRatePct === undefined
          ? "—"
          : `${kpis.acceptanceRatePct}%`;
      if (kpiDecidedSub) {
        kpiDecidedSub.textContent = `${kpis.acceptedCount || 0} accepted / ${kpis.decidedCount || 0} reviewed`;
      }

      const accStat =
        kpis.acceptanceRatePct === null || kpis.acceptanceRatePct === undefined
          ? "No decisions yet"
          : `${kpis.acceptanceRatePct}% accepted`;

      renderPieChart(chartAcceptanceEl, chartAcceptanceStat, charts.acceptancePie || [], accStat);
      renderPieChart(chartReferralEl, chartReferralStat, charts.referralPie || []);
      renderPieChart(chartPaymentEl, chartPaymentStat, charts.paymentTypePie || []);
      renderLineChart(chartOverTimeEl, charts.overTime || { points: [] });
      renderTrafficInsights(data.traffic);
      renderD1UsageInsights(data.d1Usage);
      return true;
    } catch (err) {
      showStatus(`Could not load insights: ${err.message}`, "error");
      return false;
    }
  }

  // =========================================================================
  // WEBSITE TRAFFIC & D1 USAGE RENDERERS
  // =========================================================================
  function formatCompactNumber(num) {
    return Number(num || 0).toLocaleString();
  }

  function renderTrafficLineChart(container, dailyPoints) {
    if (!container) return;
    container.replaceChildren();
    if (!dailyPoints || !dailyPoints.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.style.margin = "16px 0";
      empty.textContent = "No traffic data recorded in this period yet.";
      container.appendChild(empty);
      return;
    }

    const width = 920;
    const height = 250;
    const pad = { top: 20, right: 24, bottom: 38, left: 52 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxVal = Math.max(1, ...dailyPoints.map((p) => Math.max(p.pageViews || 0, p.visits || 0)));
    const yTicksCount = Math.min(5, maxVal);

    const svg = createSvgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "line-chart-svg",
      role: "img",
    });

    for (let i = 0; i <= yTicksCount; i++) {
      const val = Math.round((maxVal * i) / yTicksCount);
      const y = pad.top + plotH - (val / maxVal) * plotH;
      svg.appendChild(
        createSvgEl("line", {
          x1: pad.left,
          y1: y,
          x2: pad.left + plotW,
          y2: y,
          stroke: "rgba(234, 231, 223, 0.12)",
          "stroke-dasharray": i === 0 ? "none" : "3 4",
        })
      );
      const lbl = createSvgEl("text", {
        x: pad.left - 8,
        y: y + 4,
        "text-anchor": "end",
        fill: "#989ba3",
        "font-size": "11",
        "font-family": "Space Mono, monospace",
      });
      lbl.textContent = formatCompactNumber(val);
      svg.appendChild(lbl);
    }

    const xForIndex = (idx) =>
      dailyPoints.length === 1
        ? pad.left + plotW / 2
        : pad.left + (idx / (dailyPoints.length - 1)) * plotW;
    const yForVal = (val) => pad.top + plotH - (val / maxVal) * plotH;

    const tickStep = Math.max(1, Math.ceil(dailyPoints.length / 7));
    dailyPoints.forEach((pt, idx) => {
      if (idx % tickStep !== 0 && idx !== dailyPoints.length - 1) return;
      const x = xForIndex(idx);
      const lbl = createSvgEl("text", {
        x,
        y: height - 10,
        "text-anchor": idx === 0 ? "start" : idx === dailyPoints.length - 1 ? "end" : "middle",
        fill: "#989ba3",
        "font-size": "10",
        "font-family": "Space Mono, monospace",
      });
      lbl.textContent = pt.date.length === 10 ? pt.date.slice(5) : pt.date;
      svg.appendChild(lbl);
    });

    const pvCoords = dailyPoints.map((p, idx) => [xForIndex(idx), yForVal(p.pageViews || 0)]);
    const uqCoords = dailyPoints.map((p, idx) => [xForIndex(idx), yForVal(p.visits || 0)]);

    const buildPath = (coords) =>
      coords.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");

    if (pvCoords.length > 1) {
      const areaD = [
        `M ${pvCoords[0][0].toFixed(2)} ${(pad.top + plotH).toFixed(2)}`,
        ...pvCoords.map(([x, y]) => `L ${x.toFixed(2)} ${y.toFixed(2)}`),
        `L ${pvCoords[pvCoords.length - 1][0].toFixed(2)} ${(pad.top + plotH).toFixed(2)}`,
        "Z",
      ].join(" ");
      svg.appendChild(createSvgEl("path", { d: areaD, fill: "rgba(94, 234, 212, 0.1)" }));
    }

    svg.appendChild(
      createSvgEl("path", {
        d: buildPath(pvCoords),
        fill: "none",
        stroke: "#5eead4",
        "stroke-width": "2.2",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      })
    );
    svg.appendChild(
      createSvgEl("path", {
        d: buildPath(uqCoords),
        fill: "none",
        stroke: "#ff9a62",
        "stroke-width": "2.2",
        "stroke-linejoin": "round",
        "stroke-linecap": "round",
      })
    );

    const tooltip = document.createElement("div");
    tooltip.className = "line-chart-tooltip";
    tooltip.hidden = true;

    dailyPoints.forEach((pt, idx) => {
      const x = xForIndex(idx);
      const yPv = yForVal(pt.pageViews || 0);
      const yUq = yForVal(pt.visits || 0);
      const hit = createSvgEl("rect", {
        x: x - Math.max(8, plotW / Math.max(dailyPoints.length, 1) / 2),
        y: pad.top,
        width: Math.max(16, plotW / Math.max(dailyPoints.length, 1)),
        height: plotH,
        fill: "transparent",
        style: "cursor: crosshair;",
      });
      hit.addEventListener("mouseenter", () => {
        tooltip.textContent = `${pt.date} · Visits: ${formatCompactNumber(pt.visits)} · Page views: ${formatCompactNumber(pt.pageViews)}`;
        tooltip.style.left = `${(x / width) * 100}%`;
        tooltip.style.top = `${(Math.min(yPv, yUq) / height) * 100}%`;
        tooltip.hidden = false;
      });
      hit.addEventListener("mouseleave", () => {
        tooltip.hidden = true;
      });
      svg.appendChild(hit);
    });

    container.appendChild(svg);
    container.appendChild(tooltip);
  }

  function renderHourlyBarChart(container, byHourUtc, hourlyError) {
    if (!container) return;
    container.replaceChildren();
    if (hourlyError) {
      const msg = document.createElement("p");
      msg.className = "form-hint";
      msg.textContent = `Hourly breakdown unavailable: ${hourlyError}`;
      container.appendChild(msg);
      return;
    }

    const hours = Array.isArray(byHourUtc) ? byHourUtc : [];
    const metricKey = hours.some((h) => (h.visits || 0) > 0) ? "visits" : "pageViews";
    const maxVal = Math.max(1, ...hours.map((h) => h[metricKey] || 0));
    if (!hours.length || hours.every((h) => (h[metricKey] || 0) === 0)) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.style.margin = "16px 0";
      empty.textContent = "No human visits recorded in this period yet.";
      container.appendChild(empty);
      return;
    }

    const width = 520;
    const height = 210;
    const pad = { top: 14, right: 10, bottom: 32, left: 36 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const svg = createSvgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      class: "line-chart-svg",
      role: "img",
    });

    for (let i = 0; i <= 3; i++) {
      const val = Math.round((maxVal * i) / 3);
      const y = pad.top + plotH - (val / maxVal) * plotH;
      svg.appendChild(
        createSvgEl("line", {
          x1: pad.left,
          y1: y,
          x2: pad.left + plotW,
          y2: y,
          stroke: "rgba(234, 231, 223, 0.12)",
          "stroke-dasharray": i === 0 ? "none" : "2 4",
        })
      );
      const lbl = createSvgEl("text", {
        x: pad.left - 6,
        y: y + 3,
        "text-anchor": "end",
        fill: "#989ba3",
        "font-size": "10",
        "font-family": "Space Mono, monospace",
      });
      lbl.textContent = String(val);
      svg.appendChild(lbl);
    }

    const slotW = plotW / 24;
    const barW = Math.max(6, slotW - 4);
    const tooltip = document.createElement("div");
    tooltip.className = "line-chart-tooltip";
    tooltip.hidden = true;

    hours.forEach((entry, idx) => {
      const val = entry[metricKey] || 0;
      const barH = (val / maxVal) * plotH;
      const x = pad.left + idx * slotW + (slotW - barW) / 2;
      const y = pad.top + plotH - barH;

      const bar = createSvgEl("rect", {
        x,
        y,
        width: barW,
        height: Math.max(1, barH),
        fill: val === maxVal ? "#ff5e42" : "#ff9a62",
        rx: "1",
        style: "cursor: pointer;",
      });
      bar.addEventListener("mouseenter", () => {
        tooltip.textContent = `${entry.label} UTC · Visits: ${formatCompactNumber(entry.visits)} · Page views: ${formatCompactNumber(entry.pageViews)}`;
        tooltip.style.left = `${((x + barW / 2) / width) * 100}%`;
        tooltip.style.top = `${(y / height) * 100}%`;
        tooltip.hidden = false;
      });
      bar.addEventListener("mouseleave", () => {
        tooltip.hidden = true;
      });
      svg.appendChild(bar);

      if (idx % 4 === 0 || idx === 23) {
        const lbl = createSvgEl("text", {
          x: x + barW / 2,
          y: height - 10,
          "text-anchor": "middle",
          fill: "#989ba3",
          "font-size": "9",
          "font-family": "Space Mono, monospace",
        });
        lbl.textContent = `${String(idx).padStart(2, "0")}h`;
        svg.appendChild(lbl);
      }
    });

    container.appendChild(svg);
    container.appendChild(tooltip);
  }

  function renderCountryBars(container, statEl, countries) {
    if (!container) return;
    container.replaceChildren();
    const list = Array.isArray(countries) ? countries : [];
    const total = list.reduce((sum, c) => sum + (c.visits || c.pageViews || 0), 0);
    if (statEl) statEl.textContent = list.length ? `Top ${list.length}` : "No data";

    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.textContent = "No country data recorded in this period yet.";
      container.appendChild(empty);
      return;
    }

    const maxVal = Math.max(1, list[0].visits || list[0].pageViews || 1);
    list.forEach((c) => {
      const primary = c.visits || c.pageViews || 0;
      const row = document.createElement("div");
      row.className = "country-bar-row";

      const head = document.createElement("div");
      head.className = "country-bar-head";
      const nameEl = document.createElement("span");
      nameEl.textContent = c.label || c.code;
      const valEl = document.createElement("span");
      valEl.className = "country-bar-val";
      const pct = total > 0 ? Math.round((primary / total) * 100) : 0;
      valEl.textContent = `${formatCompactNumber(c.visits)} visits · ${formatCompactNumber(c.pageViews)} views (${pct}%)`;
      head.appendChild(nameEl);
      head.appendChild(valEl);

      const track = document.createElement("div");
      track.className = "country-bar-track";
      const fill = document.createElement("div");
      fill.className = "country-bar-fill";
      fill.style.width = `${Math.max(2, Math.round((primary / maxVal) * 100))}%`;
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      container.appendChild(row);
    });
  }

  function renderTopPages(container, statEl, pages) {
    if (!container) return;
    container.replaceChildren();
    const list = Array.isArray(pages) ? pages : [];
    if (statEl) statEl.textContent = list.length ? `Top ${list.length} paths` : "No data";

    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.textContent = "No page views recorded in this period yet.";
      container.appendChild(empty);
      return;
    }

    const maxViews = Math.max(1, list[0].pageViews || 1);
    list.forEach((p) => {
      const row = document.createElement("div");
      row.className = "country-bar-row";

      const head = document.createElement("div");
      head.className = "country-bar-head";
      const pathEl = document.createElement("span");
      pathEl.textContent = p.path;
      const valEl = document.createElement("span");
      valEl.className = "country-bar-val";
      valEl.textContent = `${formatCompactNumber(p.pageViews)} views · ${formatCompactNumber(p.visits)} visits`;
      head.appendChild(pathEl);
      head.appendChild(valEl);

      const track = document.createElement("div");
      track.className = "country-bar-track";
      const fill = document.createElement("div");
      fill.className = "country-bar-fill";
      fill.style.width = `${Math.max(2, Math.round((p.pageViews / maxViews) * 100))}%`;
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      container.appendChild(row);
    });
  }

  function renderTrafficInsights(traffic) {
    if (!trafficSetupNotice || !trafficContent) return;
    if (!traffic || !traffic.configured || traffic.error) {
      trafficContent.hidden = true;
      trafficSetupNotice.hidden = false;
      trafficSetupNotice.replaceChildren();
      const p = document.createElement("p");
      p.style.margin = "0";
      p.textContent =
        (traffic && (traffic.error || traffic.reason)) ||
        "Cloudflare Web Analytics is not configured yet.";
      trafficSetupNotice.appendChild(p);
      if (trafficRangeNote) trafficRangeNote.textContent = "";
      return;
    }

    trafficSetupNotice.hidden = true;
    trafficContent.hidden = false;

    const totals = traffic.totals || {};
    if (kpiTrafficUniques) kpiTrafficUniques.textContent = formatCompactNumber(totals.visits);
    if (kpiTrafficPageviews) kpiTrafficPageviews.textContent = formatCompactNumber(totals.pageViews);
    if (kpiTrafficCountries) kpiTrafficCountries.textContent = formatCompactNumber(totals.countriesCount);

    if (trafficRangeNote && traffic.range) {
      trafficRangeNote.textContent = traffic.range.clamped
        ? `Showing ${traffic.range.from} to ${traffic.range.to} (Cloudflare retains up to 30 days)`
        : `Showing ${traffic.range.from} to ${traffic.range.to}`;
    }

    if (chartHourlyStat) {
      chartHourlyStat.textContent = "All visits in period (UTC)";
    }

    renderTrafficLineChart(chartTrafficOverTimeEl, traffic.dailyPoints || []);
    renderHourlyBarChart(chartTrafficHourlyEl, traffic.byHourUtc || [], null);
    renderCountryBars(chartTrafficCountriesEl, chartCountriesStat, traffic.topCountries || []);
    renderTopPages(chartTrafficPagesEl, chartPagesStat, traffic.topPages || []);
  }

  function applyQuotaBarStyle(cardEl, pctEl, barEl, pct, rawCount = 0) {
    const level = pct >= 85 ? "danger" : pct >= 60 ? "warn" : "ok";
    if (cardEl) cardEl.classList.toggle("kpi-card--alert", level === "danger");
    if (pctEl) {
      pctEl.textContent = rawCount > 0 && pct === 0 ? "<0.01%" : `${pct}%`;
      pctEl.className = `quota-pct${level === "ok" ? "" : ` quota-pct--${level}`}`;
    }
    if (barEl) {
      barEl.style.width = `${Math.min(100, Math.max(rawCount > 0 ? 1 : 0, pct))}%`;
      barEl.className = `quota-bar-fill${level === "ok" ? "" : ` quota-bar-fill--${level}`}`;
    }
  }

  function renderD1UsageInsights(d1Usage) {
    if (!d1SetupNotice || !d1Content) return;
    if (!d1Usage || !d1Usage.configured || d1Usage.error) {
      d1Content.hidden = true;
      d1SetupNotice.hidden = false;
      d1SetupNotice.replaceChildren();
      const p = document.createElement("p");
      p.style.margin = "0";
      p.textContent =
        (d1Usage && (d1Usage.error || d1Usage.reason)) ||
        "Cloudflare D1 analytics is not configured yet.";
      d1SetupNotice.appendChild(p);
      return;
    }

    d1SetupNotice.hidden = true;
    d1Content.hidden = false;

    const limits = d1Usage.limits || {
      plan: "paid",
      rowsReadPerMonth: 25_000_000_000,
      rowsWrittenPerMonth: 50_000_000,
    };
    const monthly = d1Usage.monthly || d1Usage.period || {};
    const today = d1Usage.today || {};
    const period = d1Usage.period || {};

    const readLimit = Number(limits.rowsReadPerMonth) || 25_000_000_000;
    const writeLimit = Number(limits.rowsWrittenPerMonth) || 50_000_000;

    if (d1ReadsVal) d1ReadsVal.textContent = formatCompactNumber(monthly.rowsRead);
    if (d1ReadsSub) {
      d1ReadsSub.textContent = `of ${formatCompactNumber(readLimit)} monthly included (Workers Paid)`;
    }
    applyQuotaBarStyle(
      d1ReadsCard,
      d1ReadsPct,
      d1ReadsBar,
      Number(monthly.rowsReadPct) || 0,
      Number(monthly.rowsRead) || 0
    );

    if (d1WritesVal) d1WritesVal.textContent = formatCompactNumber(monthly.rowsWritten);
    if (d1WritesSub) {
      d1WritesSub.textContent = `of ${formatCompactNumber(writeLimit)} monthly included (Workers Paid)`;
    }
    applyQuotaBarStyle(
      d1WritesCard,
      d1WritesPct,
      d1WritesBar,
      Number(monthly.rowsWrittenPct) || 0,
      Number(monthly.rowsWritten) || 0
    );

    if (d1PeriodReadQ) d1PeriodReadQ.textContent = formatCompactNumber(period.readQueries);
    if (d1PeriodReadRows) {
      d1PeriodReadRows.textContent = `${formatCompactNumber(period.rowsRead)} rows read (${period.from || ""} → ${period.to || ""})`;
    }
    if (d1PeriodWriteQ) d1PeriodWriteQ.textContent = formatCompactNumber(period.writeQueries);
    if (d1PeriodWriteRows) {
      d1PeriodWriteRows.textContent = `${formatCompactNumber(period.rowsWritten)} rows written`;
    }
    if (d1TodayReadQ) d1TodayReadQ.textContent = formatCompactNumber(today.readQueries);
    if (d1TodayReadRows) {
      d1TodayReadRows.textContent = `${formatCompactNumber(today.rowsRead)} rows read today (UTC)`;
    }
    if (d1TodayWriteQ) d1TodayWriteQ.textContent = formatCompactNumber(today.writeQueries);
    if (d1TodayWriteRows) {
      d1TodayWriteRows.textContent = `${formatCompactNumber(today.rowsWritten)} rows written today (UTC)`;
    }
  }

  // =========================================================================
  // PUBLICATIONS DIRECTORY MANAGEMENT
  // =========================================================================
  function buildLiveWarningText(pub, actionVerb) {
    if (!pub || !pub.liveCount) return "";
    const previewTitles = (pub.liveStories || [])
      .slice(0, 5)
      .map((s) => `"${s.title}"`)
      .join(", ");
    const extra = pub.liveCount > 5 ? ` and ${pub.liveCount - 5} more` : "";
    return `WARNING — USED BY ${pub.liveCount} LIVE ${pub.liveCount === 1 ? "STORY" : "STORIES"}: ${previewTitles}${extra}. Choose below whether to ${actionVerb} on those live stories or only from now on.`;
  }

  function renderPublicationsList() {
    if (!pubListEl) return;
    const query = (pubSearchInput ? pubSearchInput.value : "").trim().toLowerCase();

    const activeItems = allPublications.filter((p) => p.active);
    const retiredItems = allPublications.filter((p) => !p.active);
    if (pubCountActive) pubCountActive.textContent = String(activeItems.length);
    if (pubCountRetired) pubCountRetired.textContent = String(retiredItems.length);
    if (pubCountAll) pubCountAll.textContent = String(allPublications.length);

    let filtered = allPublications;
    if (currentPubFilter === "active") filtered = activeItems;
    if (currentPubFilter === "retired") filtered = retiredItems;

    if (query) {
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          (p.note && p.note.toLowerCase().includes(query))
      );
    }

    if (pubListMeta) {
      pubListMeta.textContent = `Showing ${filtered.length} publication${filtered.length === 1 ? "" : "s"}. Changes immediately update the /submit/ dropdown and edge cache.`;
    }

    pubListEl.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.textContent = query
        ? `No publications match "${pubSearchInput.value.trim()}".`
        : "No publications in this view.";
      pubListEl.appendChild(empty);
      return;
    }

    filtered.forEach((pub) => {
      const row = document.createElement("div");
      row.className = `pub-row${pub.active ? "" : " pub-row--retired"}`;

      const main = document.createElement("div");
      main.className = "pub-row-main";

      const titleLine = document.createElement("div");
      titleLine.className = "pub-row-title-line";

      const nameEl = document.createElement("span");
      nameEl.className = "pub-row-name";
      nameEl.textContent = pub.name;
      titleLine.appendChild(nameEl);

      if (!pub.active) {
        const statusBadge = document.createElement("span");
        statusBadge.className = "pub-usage-badge pub-usage-badge--retired";
        statusBadge.textContent = pub.inDirectory ? "RETIRED" : "LIVE STORIES ONLY";
        titleLine.appendChild(statusBadge);
      }

      const usageBadge = document.createElement("span");
      usageBadge.className = `pub-usage-badge${pub.liveCount > 0 ? " pub-usage-badge--live" : ""}`;
      usageBadge.textContent =
        pub.liveCount > 0
          ? `${pub.liveCount} LIVE ${pub.liveCount === 1 ? "STORY" : "STORIES"}`
          : pub.totalCount > 0
          ? `${pub.totalCount} submission${pub.totalCount === 1 ? "" : "s"} (0 live)`
          : "0 stories";
      titleLine.appendChild(usageBadge);
      main.appendChild(titleLine);

      if (pub.note) {
        const noteEl = document.createElement("div");
        noteEl.className = "pub-row-note";
        noteEl.textContent = `Explainer: ${pub.note}`;
        main.appendChild(noteEl);
      }

      const actions = document.createElement("div");
      actions.className = "pub-row-actions";

      if (pub.active) {
        const renameBtn = document.createElement("button");
        renameBtn.type = "button";
        renameBtn.className = "hud-btn hud-btn--small";
        renameBtn.textContent = "RENAME";
        renameBtn.addEventListener("click", () => openPubRenameModal(pub));
        actions.appendChild(renameBtn);
      } else {
        const noteBtn = document.createElement("button");
        noteBtn.type = "button";
        noteBtn.className = "hud-btn hud-btn--small";
        noteBtn.textContent = "NOTE / RESTORE";
        noteBtn.addEventListener("click", () => openPubNoteModal(pub));
        actions.appendChild(noteBtn);
      }

      const consolidateBtn = document.createElement("button");
      consolidateBtn.type = "button";
      consolidateBtn.className = "hud-btn hud-btn--small";
      consolidateBtn.textContent = "CONSOLIDATE";
      consolidateBtn.addEventListener("click", () => openPubConsolidateModal(pub));
      actions.appendChild(consolidateBtn);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "hud-btn hud-btn--small hud-btn--danger";
      removeBtn.textContent = "REMOVE";
      removeBtn.addEventListener("click", () => openPubRemoveModal(pub));
      actions.appendChild(removeBtn);

      row.appendChild(main);
      row.appendChild(actions);
      pubListEl.appendChild(row);
    });
  }

  async function fetchPublications({ fromLogin = false } = {}) {
    if (pubListEl) {
      pubListEl.replaceChildren();
      const loading = document.createElement("p");
      loading.className = "form-hint";
      loading.textContent = "Loading publications...";
      pubListEl.appendChild(loading);
    }

    try {
      const res = await fetch("/api/admin/publications", {
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        const hadToken = Boolean(getStoredToken());
        if (res.status === 401) setStoredToken("");
        const fallbackMsg =
          res.status === 401
            ? fromLogin || hadToken
              ? "Invalid admin passphrase. Please try again."
              : ""
            : data.error || `Access denied (HTTP ${res.status}).`;
        showAuthGate(data.error && (fromLogin || hadToken || res.status !== 401) ? data.error : fallbackMsg);
        return false;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      showActiveView();
      if (fromLogin) clearStatus();
      allPublications = Array.isArray(data.publications) ? data.publications : [];
      renderPublicationsList();
      return true;
    } catch (err) {
      showStatus(`Could not load publications: ${err.message}`, "error");
      return false;
    }
  }

  pubFilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      currentPubFilter = btn.dataset.pubFilter || "active";
      pubFilterBtns.forEach((b) => b.classList.toggle("is-active", b === btn));
      renderPublicationsList();
    });
  });

  if (pubSearchInput) {
    pubSearchInput.addEventListener("input", () => renderPublicationsList());
  }

  if (pubAddForm) {
    pubAddForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = (pubAddInput && pubAddInput.value.trim()) || "";
      if (!name) return;

      pubAddBtn.disabled = true;
      pubAddBtn.textContent = "ADDING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/publications/add", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ name }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          setStoredToken("");
          showAuthGate("Session expired. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        pubAddInput.value = "";
        showStatus(
          data.restored
            ? `Restored "${data.name}" to the active standard publication list.`
            : `Added "${data.name}" to the standard publication list.`,
          "success"
        );
        await fetchPublications();
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        pubAddBtn.disabled = false;
        pubAddBtn.textContent = "+ ADD";
      }
    });
  }

  // Rename Modal
  function syncRenameScopeUI() {
    if (!pubRenameForm || !pubRenameNoteWrap) return;
    const scope = pubRenameForm.querySelector('input[name="pub-rename-scope"]:checked');
    pubRenameNoteWrap.hidden = !scope || scope.value !== "future";
  }

  if (pubRenameForm) {
    pubRenameForm.querySelectorAll('input[name="pub-rename-scope"]').forEach((radio) => {
      radio.addEventListener("change", syncRenameScopeUI);
    });
  }

  function openPubRenameModal(pub) {
    activePubActionItem = pub;
    pubRenameSummary.textContent = `Current name: "${pub.name}"`;
    pubRenameInput.value = pub.name;
    pubRenameNote.value = "";
    const allRadio = pubRenameForm.querySelector('input[name="pub-rename-scope"][value="all"]');
    if (allRadio) allRadio.checked = true;
    syncRenameScopeUI();

    const warn = buildLiveWarningText(pub, "rename it");
    pubRenameWarning.textContent = warn;
    pubRenameWarning.hidden = !warn;

    openModal(pubRenameModal);
    pubRenameInput.focus();
    pubRenameInput.select();
  }

  if (pubRenameForm) {
    pubRenameForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!activePubActionItem) return;
      const newName = pubRenameInput.value.trim();
      const scopeEl = pubRenameForm.querySelector('input[name="pub-rename-scope"]:checked');
      const scope = scopeEl ? scopeEl.value : "all";
      const note = pubRenameNote.value.trim();

      pubRenameConfirmBtn.disabled = true;
      pubRenameConfirmBtn.textContent = "SAVING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/publications/rename", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            oldName: activePubActionItem.name,
            newName,
            scope,
            note,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(pubRenameModal);
          setStoredToken("");
          showAuthGate("Session expired. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(pubRenameModal);
        showStatus(
          data.scope === "all"
            ? `Renamed "${data.oldName}" → "${data.newName}" (updated ${data.updatedSubmissionsCount} story record${data.updatedSubmissionsCount === 1 ? "" : "s"}).`
            : `Added "${data.newName}" for future submissions and retired "${data.oldName}".`,
          "success"
        );
        await fetchPublications();
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        pubRenameConfirmBtn.disabled = false;
        pubRenameConfirmBtn.textContent = "SAVE RENAME";
      }
    });
  }

  // Remove Modal
  function syncRemoveScopeUI() {
    if (!pubRemoveForm || !pubRemoveNoteWrap) return;
    const scope = pubRemoveForm.querySelector('input[name="pub-remove-scope"]:checked');
    pubRemoveNoteWrap.hidden = !scope || scope.value !== "future";
  }

  if (pubRemoveForm) {
    pubRemoveForm.querySelectorAll('input[name="pub-remove-scope"]').forEach((radio) => {
      radio.addEventListener("change", syncRemoveScopeUI);
    });
  }

  function openPubRemoveModal(pub) {
    activePubActionItem = pub;
    pubRemoveSummary.textContent = `Publication: "${pub.name}"`;
    pubRemoveNote.value = pub.note || "";

    const hasUsage = pub.totalCount > 0;
    if (pubRemoveScopeWrap) pubRemoveScopeWrap.hidden = !hasUsage;

    const futureRadio = pubRemoveForm.querySelector('input[name="pub-remove-scope"][value="future"]');
    const allRadio = pubRemoveForm.querySelector('input[name="pub-remove-scope"][value="all"]');
    if (hasUsage && futureRadio) {
      futureRadio.checked = true;
    } else if (!hasUsage && allRadio) {
      allRadio.checked = true;
    }
    syncRemoveScopeUI();
    if (!hasUsage && pubRemoveNoteWrap) pubRemoveNoteWrap.hidden = true;

    const warn = buildLiveWarningText(pub, "remove it");
    pubRemoveWarning.textContent = warn;
    pubRemoveWarning.hidden = !warn;

    openModal(pubRemoveModal);
  }

  if (pubRemoveForm) {
    pubRemoveForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!activePubActionItem) return;
      const scopeEl = pubRemoveForm.querySelector('input[name="pub-remove-scope"]:checked');
      const scope = activePubActionItem.totalCount > 0 && scopeEl ? scopeEl.value : "all";
      const note = pubRemoveNote.value.trim();

      pubRemoveConfirmBtn.disabled = true;
      pubRemoveConfirmBtn.textContent = "REMOVING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/publications/remove", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            name: activePubActionItem.name,
            scope,
            note,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(pubRemoveModal);
          setStoredToken("");
          showAuthGate("Session expired. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(pubRemoveModal);
        showStatus(
          data.scope === "all"
            ? `Removed "${data.name}" from the directory${data.updatedSubmissionsCount ? ` and ${data.updatedSubmissionsCount} story record(s)` : ""}.`
            : `Retired "${data.name}" from future submissions while keeping it on existing stories.`,
          "success"
        );
        await fetchPublications();
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        pubRemoveConfirmBtn.disabled = false;
        pubRemoveConfirmBtn.textContent = "CONFIRM REMOVE";
      }
    });
  }

  // Consolidate Modal
  function populateConsolidateTargets(sourceName, filterText = "") {
    if (!pubConsolidateTarget) return;
    const q = filterText.trim().toLowerCase();
    const candidates = allPublications.filter(
      (p) =>
        p.name.toLowerCase() !== sourceName.toLowerCase() &&
        (!q || p.name.toLowerCase().includes(q))
    );
    pubConsolidateTarget.replaceChildren();
    candidates.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.name;
      opt.textContent = p.active ? p.name : `${p.name} (retired — will re-activate)`;
      pubConsolidateTarget.appendChild(opt);
    });
  }

  if (pubConsolidateFilter) {
    pubConsolidateFilter.addEventListener("input", () => {
      if (!activePubActionItem) return;
      populateConsolidateTargets(activePubActionItem.name, pubConsolidateFilter.value);
    });
  }

  function openPubConsolidateModal(pub) {
    activePubActionItem = pub;
    pubConsolidateSummary.textContent = `Duplicate entry to merge & remove: "${pub.name}" (${pub.liveCount} live, ${pub.totalCount} total story record${pub.totalCount === 1 ? "" : "s"}).`;
    if (pubConsolidateFilter) pubConsolidateFilter.value = "";
    populateConsolidateTargets(pub.name, "");
    openModal(pubConsolidateModal);
    if (pubConsolidateFilter) pubConsolidateFilter.focus();
  }

  if (pubConsolidateForm) {
    pubConsolidateForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!activePubActionItem) return;
      const targetName = pubConsolidateTarget.value;
      if (!targetName) return;

      pubConsolidateConfirmBtn.disabled = true;
      pubConsolidateConfirmBtn.textContent = "CONSOLIDATING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/publications/consolidate", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            sourceName: activePubActionItem.name,
            targetName,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(pubConsolidateModal);
          setStoredToken("");
          showAuthGate("Session expired. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(pubConsolidateModal);
        showStatus(
          `Consolidated "${data.sourceName}" into "${data.targetName}" (updated ${data.updatedSubmissionsCount} story record${data.updatedSubmissionsCount === 1 ? "" : "s"}).`,
          "success"
        );
        await fetchPublications();
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        pubConsolidateConfirmBtn.disabled = false;
        pubConsolidateConfirmBtn.textContent = "CONSOLIDATE & MERGE";
      }
    });
  }

  // Edit Note / Restore Modal
  function openPubNoteModal(pub) {
    activePubActionItem = pub;
    pubNoteSummary.textContent = `Entry: "${pub.name}" (${pub.liveCount} live ${pub.liveCount === 1 ? "story" : "stories"})`;
    pubNoteInput.value = pub.note || "";
    pubNoteRestore.checked = false;
    openModal(pubNoteModal);
    pubNoteInput.focus();
  }

  if (pubNoteForm) {
    pubNoteForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!activePubActionItem) return;

      pubNoteConfirmBtn.disabled = true;
      pubNoteConfirmBtn.textContent = "SAVING...";
      clearStatus();

      try {
        const res = await fetch("/api/admin/publications/note", {
          method: "POST",
          headers: buildAuthHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            name: activePubActionItem.name,
            note: pubNoteInput.value.trim(),
            active: pubNoteRestore.checked ? true : false,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) {
          closeModal(pubNoteModal);
          setStoredToken("");
          showAuthGate("Session expired. Please unlock again.");
          return;
        }
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        closeModal(pubNoteModal);
        showStatus(
          data.active
            ? `Restored "${data.name}" to the active dropdown list.`
            : `Updated explainer note for "${data.name}".`,
          "success"
        );
        await fetchPublications();
      } catch (err) {
        showStatus(err.message, "error");
      } finally {
        pubNoteConfirmBtn.disabled = false;
        pubNoteConfirmBtn.textContent = "SAVE CHANGES";
      }
    });
  }

  // Initialize default Insights period (30 days) and load Ready to Review queue
  syncEditorPanelPlacement();
  applyDatePreset("30");
  fetchQueue("paid");
})();
