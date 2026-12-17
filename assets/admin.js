(() => {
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
  const editGenres = document.getElementById("edit-genres");
  const editRejectedBy = document.getElementById("edit-rejected-by");
  const editMarkdown = document.getElementById("edit-markdown");
  const suggestedWrap = document.getElementById("suggested-pubs-wrap");
  const suggestedList = document.getElementById("suggested-pubs-list");

  const publishBtn = document.getElementById("admin-publish-btn");
  const declineBtn = document.getElementById("admin-decline-btn");
  const delistBtn = document.getElementById("admin-delist-btn");
  const deleteBtn = document.getElementById("admin-delete-btn");

  const statusTabs = document.querySelectorAll("[data-status-tab]");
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
    pending_payment: "PENDING",
    published: "PUBLISHED",
    delisted: "DELISTED",
    declined: "DECLINED",
  };
  const HEADING_LABELS = {
    paid: "READY TO REVIEW (OLDEST FIRST)",
    pending_payment: "PENDING PAYMENT (NEWEST FIRST)",
    published: "PUBLISHED (NEWEST FIRST)",
    delisted: "DELISTED (NEWEST FIRST)",
    declined: "DECLINED (NEWEST FIRST)",
  };

  let activeView = "queue"; // "queue" | "insights"
  let currentStatus = "paid";
  let currentSearch = "";
  let submissions = [];
  let selectedItem = null;
  let searchDebounceTimer = null;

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
      headers.Authorization = `Bearer ${token}`;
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
    if (insightsPanel) insightsPanel.hidden = activeView !== "insights";
  }

  function setActiveNavButton(el) {
    statusTabs.forEach((t) => t.classList.remove("is-active"));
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

  [declineModal, delistModal, deleteModal].forEach((overlay) => {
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
  function resetEditor() {
    selectedItem = null;
    editForm.hidden = true;
    emptyMsg.hidden = false;
  }

  function loadSubmissionIntoEditor(item) {
    selectedItem = item;
    clearStatus();
    emptyMsg.hidden = true;
    editForm.hidden = false;

    // Highlight active item in list
    queueList.querySelectorAll(".admin-queue-item").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.submissionId === item.id);
    });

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
        paymentPill.textContent = "PENDING PAYMENT";
      } else {
        paymentPill.textContent = item.promo_code ? `PROMO: ${item.promo_code}` : "PAID $3";
      }
      editMetaPills.appendChild(paymentPill);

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
    editGenres.value = (item.genres || []).join(", ");
    editRejectedBy.value = (item.rejectedBy || []).join(", ");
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
      publishBtn.textContent = "UPDATE LIVE STORY ✦";
      declineBtn.hidden = true;
      delistBtn.hidden = false;
      deleteBtn.textContent = "DELETE FROM SITE & DB...";
    } else if (item.status === "delisted") {
      publishBtn.textContent = "RE-PUBLISH TO SITE ✦";
      declineBtn.hidden = true;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE FROM SITE & DB...";
    } else if (item.status === "declined") {
      publishBtn.textContent = "PUBLISH TO SITE ✦";
      declineBtn.hidden = true;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE...";
    } else {
      publishBtn.textContent = "PUBLISH TO SITE ✦";
      declineBtn.hidden = false;
      delistBtn.hidden = true;
      deleteBtn.textContent = "DELETE...";
    }
  }

  async function fetchQueue(status, { fromLogin = false } = {}) {
    currentStatus = status;
    if (queueHeading) {
      queueHeading.textContent = currentSearch
        ? `SEARCH RESULTS`
        : HEADING_LABELS[status] || "INCOMING TRANSMISSIONS";
    }
    if (queueCount) queueCount.textContent = "";

    queueList.replaceChildren();
    const loadingEl = document.createElement("p");
    loadingEl.className = "form-hint";
    loadingEl.textContent = "Loading...";
    queueList.appendChild(loadingEl);

    const params = new URLSearchParams();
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
      if (res.status === 401) {
        const hadToken = Boolean(getStoredToken());
        setStoredToken("");
        showAuthGate(fromLogin || hadToken ? "Invalid admin passphrase. Please try again." : "");
        return false;
      }
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      showActiveView();
      if (fromLogin) clearStatus();
      submissions = data.submissions || [];
      renderQueue();
      return true;
    } catch (err) {
      showActiveView();
      queueList.replaceChildren();
      const errEl = document.createElement("p");
      errEl.className = "form-hint";
      errEl.textContent = `Admin API unavailable (${err.message}).`;
      queueList.appendChild(errEl);
      return false;
    }
  }

  function renderQueue() {
    queueList.replaceChildren();
    if (queueCount) {
      queueCount.textContent = `${submissions.length} ${submissions.length === 1 ? "entry" : "entries"}`;
    }

    if (!submissions.length) {
      const emptyEl = document.createElement("p");
      emptyEl.className = "form-hint";
      emptyEl.textContent = currentSearch
        ? `No submissions matching "${currentSearch}".`
        : `No submissions in "${currentStatus}".`;
      queueList.appendChild(emptyEl);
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
      btn.addEventListener("click", () => loadSubmissionIntoEditor(item));
      queueList.appendChild(btn);
    });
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
      genres: editGenres.value.split(",").map((s) => s.trim()).filter(Boolean),
      rejectedBy: editRejectedBy.value.split(",").map((s) => s.trim()).filter(Boolean),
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
      fetchQueue(currentStatus);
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
      if (res.status === 401) {
        const hadToken = Boolean(getStoredToken());
        setStoredToken("");
        showAuthGate(fromLogin || hadToken ? "Invalid admin passphrase. Please try again." : "");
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
      return true;
    } catch (err) {
      showStatus(`Could not load insights: ${err.message}`, "error");
      return false;
    }
  }

  // Initialize default Insights period (30 days) and load Ready to Review queue
  applyDatePreset("30");
  fetchQueue("paid");
})();
