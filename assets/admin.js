(() => {
  const queueList = document.getElementById("admin-queue-list");
  const statusBox = document.getElementById("admin-status");
  const emptyMsg = document.getElementById("admin-empty-msg");
  const editForm = document.getElementById("admin-edit-form");

  const authGate = document.getElementById("admin-auth-gate");
  const authForm = document.getElementById("admin-auth-form");
  const passphraseInput = document.getElementById("admin-passphrase-input");
  const unlockBtn = document.getElementById("admin-unlock-btn");
  const lockBtn = document.getElementById("admin-lock-btn");
  const workspace = document.getElementById("admin-workspace");

  const editId = document.getElementById("edit-id");
  const editMetaPills = document.getElementById("edit-meta-pills");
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
  const tabs = document.querySelectorAll("[data-status-tab]");

  if (!queueList || !editForm) return;

  const TOKEN_KEY = "classm_admin_token";
  let currentStatus = "paid";
  let submissions = [];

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

  function showAuthGate(errorMessage = "") {
    if (workspace) workspace.hidden = true;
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

  function showWorkspace() {
    if (authGate) authGate.hidden = true;
    if (workspace) workspace.hidden = false;
    if (lockBtn) lockBtn.hidden = !getStoredToken();
  }

  function loadSubmissionIntoEditor(item) {
    clearStatus();
    emptyMsg.hidden = true;
    editForm.hidden = false;

    editId.value = item.id;
    if (editMetaPills) {
      editMetaPills.replaceChildren();
      const paymentPill = document.createElement("span");
      paymentPill.className = "tag-chip tag-chip--genre";
      if (item.status === "pending_payment") {
        paymentPill.textContent = "PENDING PAYMENT";
      } else {
        paymentPill.textContent = item.promo_code ? `PROMO: ${item.promo_code}` : "PAID $3";
      }
      editMetaPills.appendChild(paymentPill);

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
  }

  async function fetchQueue(status, { fromLogin = false } = {}) {
    currentStatus = status;
    queueList.replaceChildren();
    const loadingEl = document.createElement("p");
    loadingEl.className = "form-hint";
    loadingEl.textContent = "Loading...";
    queueList.appendChild(loadingEl);

    try {
      const res = await fetch(`/api/admin/submissions?status=${encodeURIComponent(status)}`, {
        headers: buildAuthHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        const hadToken = Boolean(getStoredToken());
        setStoredToken("");
        showAuthGate(
          fromLogin || hadToken ? "Invalid admin passphrase. Please try again." : ""
        );
        return false;
      }
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      showWorkspace();
      if (fromLogin) clearStatus();
      submissions = data.submissions || [];
      renderQueue();
      return true;
    } catch (err) {
      showWorkspace();
      queueList.replaceChildren();
      const errEl = document.createElement("p");
      errEl.className = "form-hint";
      errEl.textContent = `Admin API unavailable (${err.message}). Run via Cloudflare Workers with D1 + ADMIN_SECRET or Cloudflare Access.`;
      queueList.appendChild(errEl);
      return false;
    }
  }

  function renderQueue() {
    queueList.replaceChildren();
    if (!submissions.length) {
      const emptyEl = document.createElement("p");
      emptyEl.className = "form-hint";
      emptyEl.textContent = `No submissions in "${currentStatus}".`;
      queueList.appendChild(emptyEl);
      return;
    }

    submissions.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "hud-btn";
      btn.style.width = "100%";
      btn.style.flexDirection = "column";
      btn.style.alignItems = "flex-start";
      btn.style.textTransform = "none";
      btn.style.padding = "10px";

      const titleEl = document.createElement("strong");
      titleEl.textContent = item.title || "(Untitled)";

      const metaEl = document.createElement("span");
      metaEl.className = "form-hint";
      const badge = item.promo_code ? ` · PROMO:${item.promo_code}` : "";
      const ref = item.referral_source ? ` · via ${item.referral_source}` : "";
      metaEl.textContent = `${item.author_name} · ${item.word_count}w · ${(item.rejectedBy || []).length} rej${badge}${ref}`;

      btn.appendChild(titleEl);
      btn.appendChild(metaEl);
      btn.addEventListener("click", () => loadSubmissionIntoEditor(item));
      queueList.appendChild(btn);
    });
  }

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
      await fetchQueue(currentStatus, { fromLogin: true });
      if (unlockBtn) {
        unlockBtn.disabled = false;
        unlockBtn.textContent = "UNLOCK CONSOLE ✦";
      }
    });
  }

  if (lockBtn) {
    lockBtn.addEventListener("click", () => {
      setStoredToken("");
      editForm.hidden = true;
      emptyMsg.hidden = false;
      submissions = [];
      showAuthGate();
    });
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      tabs.forEach((t) => t.classList.remove("is-active"));
      tab.classList.add("is-active");
      fetchQueue(tab.dataset.statusTab);
    });
  });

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

      const emailNote =
        data.emailResult && data.emailResult.skipped
          ? "Author email skipped (Resend not configured yet)."
          : data.emailResult && data.emailResult.error
          ? `Author email error: ${data.emailResult.error}.`
          : "Author notified by email.";

      showStatus(`Published! Committed to GitHub. ${emailNote} Live URL: ${data.storyUrl}`, "success");
      editForm.hidden = true;
      emptyMsg.hidden = false;
      fetchQueue(currentStatus);
    } catch (err) {
      showStatus(err.message, "error");
    } finally {
      publishBtn.disabled = false;
      publishBtn.textContent = "PUBLISH TO SITE & EMAIL AUTHOR ✦";
    }
  });

  declineBtn.addEventListener("click", async () => {
    if (!editId.value) return;
    clearStatus();

    try {
      const res = await fetch("/api/admin/decline", {
        method: "POST",
        headers: buildAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ id: editId.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setStoredToken("");
        showAuthGate("Session expired or invalid passphrase. Please unlock again.");
        return;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      showStatus("Submission moved to Declined.", "success");
      editForm.hidden = true;
      emptyMsg.hidden = false;
      fetchQueue(currentStatus);
    } catch (err) {
      showStatus(err.message, "error");
    }
  });

  fetchQueue("paid");
})();
