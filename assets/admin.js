(() => {
  const queueList = document.getElementById("admin-queue-list");
  const statusBox = document.getElementById("admin-status");
  const emptyMsg = document.getElementById("admin-empty-msg");
  const editForm = document.getElementById("admin-edit-form");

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

  let currentStatus = "paid";
  let submissions = [];

  function showStatus(message, type = "error") {
    statusBox.textContent = message;
    statusBox.className = `form-status form-status--${type}`;
    statusBox.hidden = false;
  }

  function clearStatus() {
    statusBox.hidden = true;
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
      paymentPill.textContent = item.promo_code ? `PROMO: ${item.promo_code}` : "PAID $3";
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

  async function fetchQueue(status) {
    currentStatus = status;
    queueList.innerHTML = `<p class="form-hint">Loading...</p>`;

    try {
      const res = await fetch(`/api/admin/submissions?status=${encodeURIComponent(status)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      submissions = data.submissions || [];
      renderQueue();
    } catch (err) {
      queueList.innerHTML = `<p class="form-hint">Admin API unavailable (${err.message}). Run via Cloudflare Workers with D1 + Cloudflare Access.</p>`;
    }
  }

  function renderQueue() {
    queueList.replaceChildren();
    if (!submissions.length) {
      queueList.innerHTML = `<p class="form-hint">No submissions in "${currentStatus}".</p>`;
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
      const badge = item.promo_code ? ` · PROMO:${item.promo_code}` : "";
      const ref = item.referral_source ? ` · via ${item.referral_source}` : "";
      btn.innerHTML = `
        <strong>${item.title}</strong>
        <span class="form-hint">${item.author_name} · ${item.word_count}w · ${(item.rejectedBy || []).length} rej${badge}${ref}</span>
      `;
      btn.addEventListener("click", () => loadSubmissionIntoEditor(item));
      queueList.appendChild(btn);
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      showStatus(`Published! Committed to GitHub and notified author. Live URL: ${data.storyUrl}`, "success");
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
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: editId.value }),
      });
      const data = await res.json().catch(() => ({}));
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
