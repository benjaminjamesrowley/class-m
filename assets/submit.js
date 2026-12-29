(() => {
  const form = document.getElementById("submission-form");
  if (!form) return;

  const MAX_WORDS = Number(form.dataset.maxWords) || 1000;
  const MAX_CHARS = Number(form.dataset.maxChars) || 10000;
  const MIN_REJECTIONS = Number(form.dataset.minRejections) || 3;
  const MAX_GENRES = Number(form.dataset.maxGenres) || 3;

  const statusBox = document.getElementById("submit-status");
  const titleInput = document.getElementById("story-title");
  const authorNameInput = document.getElementById("author-name");
  const emailInput = document.getElementById("author-email");
  const authorBioInput = document.getElementById("author-bio");
  const authorWebsiteInput = document.getElementById("author-website");

  const genrePicker = document.getElementById("genre-picker");
  const genreCounter = document.getElementById("genre-counter");

  const selectedVenuesEl = document.getElementById("selected-venues");
  const selectedVenuesEmpty = document.getElementById("selected-venues-empty");
  const venueCounter = document.getElementById("venue-counter");
  const venueSearchInput = document.getElementById("venue-search");
  const venueSuggestionsEl = document.getElementById("venue-suggestions");
  const customVenueInput = document.getElementById("custom-venue-input");
  const addCustomVenueBtn = document.getElementById("add-custom-venue-btn");

  const markdownInput = document.getElementById("story-markdown");
  const wordCountHidden = document.getElementById("story-word-count");
  const wordCounterEl = document.getElementById("word-counter");
  const tabWrite = document.getElementById("tab-write");
  const tabPreview = document.getElementById("tab-preview");
  const previewBox = document.getElementById("story-preview");

  const referralSourceInput = document.getElementById("referral-source");
  const promoCodeInput = document.getElementById("promo-code");
  const rightsCheckbox = document.getElementById("rights-confirmed");
  const feeCheckbox = document.getElementById("fee-confirmed");
  const submitBtn = document.getElementById("submit-btn");
  const defaultSubmitLabel =
    (submitBtn && submitBtn.dataset.defaultLabel) || "PROCEED TO PAYMENT →";

  let publications = [];
  const selectedVenues = []; // { name: string, isCustom: boolean }
  const DRAFT_KEY = "classm_submission_draft_v1";

  function generateDraftId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
      }
    } catch {
      // Fallback below
    }
    return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  let clientDraftId = generateDraftId();

  function saveDraft() {
    try {
      const draft = {
        clientDraftId,
        title: titleInput.value,
        authorName: authorNameInput.value,
        email: emailInput.value,
        authorBio: authorBioInput.value,
        authorWebsite: authorWebsiteInput.value,
        genres: getSelectedGenres(),
        selectedVenues: selectedVenues.map((v) => ({ name: v.name, isCustom: Boolean(v.isCustom) })),
        markdown: markdownInput.value,
        referralSource: referralSourceInput ? referralSourceInput.value : "",
        promoCode: promoCodeInput ? promoCodeInput.value : "",
        rightsConfirmed: Boolean(rightsCheckbox.checked),
        feeConfirmed: Boolean(feeCheckbox.checked),
      };
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage restrictions (e.g. strict private browsing)
    }
  }

  function clearDraft() {
    clientDraftId = generateDraftId();
    try {
      window.sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore storage restrictions
    }
  }

  function restoreDraft() {
    let raw = null;
    try {
      raw = window.sessionStorage.getItem(DRAFT_KEY);
    } catch {
      return false;
    }
    if (!raw) return false;

    try {
      const draft = JSON.parse(raw);
      if (!draft || typeof draft !== "object") return false;

      if (typeof draft.clientDraftId === "string" && draft.clientDraftId.trim()) {
        clientDraftId = draft.clientDraftId.trim();
      }
      if (typeof draft.title === "string") titleInput.value = draft.title;
      if (typeof draft.authorName === "string") authorNameInput.value = draft.authorName;
      if (typeof draft.email === "string") emailInput.value = draft.email;
      if (typeof draft.authorBio === "string") authorBioInput.value = draft.authorBio;
      if (typeof draft.authorWebsite === "string") authorWebsiteInput.value = draft.authorWebsite;
      if (typeof draft.markdown === "string") markdownInput.value = draft.markdown;
      if (referralSourceInput && typeof draft.referralSource === "string") {
        referralSourceInput.value = draft.referralSource;
      }
      if (promoCodeInput && typeof draft.promoCode === "string") {
        promoCodeInput.value = draft.promoCode;
        const hasCode = promoCodeInput.value.trim().length > 0;
        submitBtn.textContent = hasCode ? "SUBMIT WITH PROMO CODE →" : defaultSubmitLabel;
      }
      if (typeof draft.rightsConfirmed === "boolean") rightsCheckbox.checked = draft.rightsConfirmed;
      if (typeof draft.feeConfirmed === "boolean") feeCheckbox.checked = draft.feeConfirmed;

      if (Array.isArray(draft.genres)) {
        const genreSet = new Set(draft.genres);
        genrePicker.querySelectorAll(".genre-option").forEach((label) => {
          const input = label.querySelector("input");
          if (!input) return;
          input.checked = genreSet.has(input.value);
          label.classList.toggle("is-selected", input.checked);
        });
        genreCounter.textContent = `${getSelectedGenres().length} / ${MAX_GENRES}`;
      }

      if (Array.isArray(draft.selectedVenues)) {
        selectedVenues.length = 0;
        draft.selectedVenues.forEach((v) => {
          if (v && typeof v.name === "string" && v.name.trim()) {
            selectedVenues.push({ name: v.name.trim(), isCustom: Boolean(v.isCustom) });
          }
        });
        renderSelectedVenues();
      }

      updateWordCount();
      return true;
    } catch {
      return false;
    }
  }

  // =========================================================================
  // STATUS MESSAGES (including Stripe Checkout return URLs)
  // =========================================================================
  function showStatus(message, type = "error") {
    statusBox.textContent = message;
    statusBox.className = `form-status form-status--${type}`;
    statusBox.hidden = false;
    statusBox.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function clearStatus() {
    statusBox.hidden = true;
    statusBox.textContent = "";
  }

  const urlParams = new URLSearchParams(window.location.search);
  const returnStatus = urlParams.get("status");
  if (returnStatus === "success") {
    clearDraft();
    if (urlParams.get("promo") === "1") {
      showStatus(
        "Your story has been submitted and is now in the editorial queue. We'll email you as soon as it has been published, or if we have anything to clarify first. Please note, because we manually check every submission, it may take up to two weeks before you hear from us.",
        "success"
      );
    } else {
      showStatus(
        "Your story has been submitted and is now in the editorial queue. We'll email you as soon as it has been published, or if we have anything to clarify first. Please note, because we manually check every submission, it may take up to two weeks before you hear from us.",
        "success"
      );
    }
  } else if (returnStatus === "cancelled") {
    showStatus(
      "Something went wrong during the payment process. You have not been charged. Your draft has been restored below so you can review and try again.",
      "error"
    );
  }

  if (promoCodeInput) {
    promoCodeInput.addEventListener("input", () => {
      const hasCode = promoCodeInput.value.trim().length > 0;
      submitBtn.textContent = hasCode ? "SUBMIT WITH PROMO CODE →" : defaultSubmitLabel;
    });
  }

  // =========================================================================
  // WORD COUNT & SAFE MARKDOWN PREVIEW
  // =========================================================================
  function countWords(text) {
    const cleaned = String(text || "")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#*_>`~\-\[\]()]/g, " ")
      .trim();
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).filter(Boolean).length;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Lightweight, XSS-safe Markdown renderer for live preview
  function renderSafeMarkdown(md) {
    const escaped = escapeHtml(md).replace(/\r\n/g, "\n");
    const blocks = escaped.split(/\n{2,}/);

    return blocks
      .map((block) => {
        const trimmed = block.trim();
        if (!trimmed) return "";
        if (/^([-*_]){3,}$/.test(trimmed)) return "<hr>";
        if (trimmed.startsWith("### ")) return `<h3>${inlineMd(trimmed.slice(4))}</h3>`;
        if (trimmed.startsWith("## ")) return `<h2>${inlineMd(trimmed.slice(3))}</h2>`;
        if (trimmed.startsWith("# ")) return `<h1>${inlineMd(trimmed.slice(2))}</h1>`;
        if (trimmed.startsWith("&gt; ")) {
          const quoteLines = trimmed
            .split("\n")
            .map((l) => l.replace(/^&gt;\s?/, ""))
            .join("<br>");
          return `<blockquote><p>${inlineMd(quoteLines)}</p></blockquote>`;
        }
        return `<p>${inlineMd(trimmed.replace(/\n/g, "<br>"))}</p>`;
      })
      .join("\n");
  }

  function inlineMd(text) {
    return text
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__(.+?)__/g, "<strong>$1</strong>")
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/_(.+?)_/g, "<em>$1</em>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  function updateWordCount() {
    const count = countWords(markdownInput.value);
    const charCount = markdownInput.value.trim().length;
    wordCountHidden.value = String(count);
    wordCounterEl.textContent = `${count.toLocaleString()} / ${MAX_WORDS.toLocaleString()} words · ${charCount.toLocaleString()} / ${MAX_CHARS.toLocaleString()} chars`;
    wordCounterEl.classList.toggle("is-over", count > MAX_WORDS || charCount > MAX_CHARS);
    return count;
  }

  markdownInput.addEventListener("input", updateWordCount);

  tabWrite.addEventListener("click", () => {
    tabWrite.classList.add("is-active");
    tabPreview.classList.remove("is-active");
    markdownInput.hidden = false;
    previewBox.hidden = true;
  });

  tabPreview.addEventListener("click", () => {
    tabPreview.classList.add("is-active");
    tabWrite.classList.remove("is-active");
    markdownInput.hidden = true;
    previewBox.innerHTML = markdownInput.value.trim()
      ? renderSafeMarkdown(markdownInput.value)
      : "<p style='color: var(--ink-muted);'>Nothing written yet...</p>";
    previewBox.hidden = false;
  });

  // =========================================================================
  // GENRE SELECTOR (1–3)
  // =========================================================================
  function getSelectedGenres() {
    return Array.from(genrePicker.querySelectorAll('input[type="checkbox"]:checked')).map(
      (cb) => cb.value
    );
  }

  genrePicker.addEventListener("change", (event) => {
    const cb = event.target;
    if (cb.tagName !== "INPUT") return;

    const checked = getSelectedGenres();
    if (checked.length > MAX_GENRES) {
      cb.checked = false;
      showStatus(`You can select up to ${MAX_GENRES} genres per story.`, "error");
      return;
    }

    clearStatus();
    genrePicker.querySelectorAll(".genre-option").forEach((label) => {
      const input = label.querySelector("input");
      label.classList.toggle("is-selected", input.checked);
    });
    genreCounter.textContent = `${getSelectedGenres().length} / ${MAX_GENRES}`;
  });

  // =========================================================================
  // REJECTION VENUES MULTI-SELECT + INLINE CUSTOM SUGGESTIONS
  // =========================================================================
  function normalizeName(name) {
    return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function renderSelectedVenues() {
    selectedVenuesEl.replaceChildren();

    if (!selectedVenues.length) {
      selectedVenuesEl.appendChild(selectedVenuesEmpty);
      selectedVenuesEmpty.hidden = false;
    } else {
      selectedVenues.forEach((venue, index) => {
        const pill = document.createElement("span");
        pill.className = venue.isCustom
          ? "selected-venue-pill selected-venue-pill--custom"
          : "selected-venue-pill";
        pill.innerHTML = `
          <span>${escapeHtml(venue.name)}${venue.isCustom ? " (new)" : ""}</span>
          <button type="button" aria-label="Remove ${escapeHtml(venue.name)}">×</button>
        `;
        pill.querySelector("button").addEventListener("click", () => {
          selectedVenues.splice(index, 1);
          renderSelectedVenues();
          renderVenueSuggestions(venueSearchInput.value);
        });
        selectedVenuesEl.appendChild(pill);
      });
    }

    venueCounter.textContent = `${selectedVenues.length} / ${MIN_REJECTIONS} min`;
    venueCounter.classList.toggle("is-over", selectedVenues.length > 0 && selectedVenues.length < MIN_REJECTIONS);
  }

  function addVenue(name, isCustom = false) {
    const clean = String(name || "").trim().replace(/\s+/g, " ");
    if (!clean) return;
    const norm = normalizeName(clean);
    if (selectedVenues.some((v) => normalizeName(v.name) === norm)) return;

    // If user typed a name in custom input that already exists in master list, match canonical name
    const existingCanonical = publications.find((p) => normalizeName(p) === norm);
    selectedVenues.push({
      name: existingCanonical || clean,
      isCustom: !existingCanonical && isCustom,
    });
    renderSelectedVenues();
  }

  function renderVenueSuggestions(query) {
    const q = normalizeName(query);
    if (!q) {
      venueSuggestionsEl.hidden = true;
      venueSuggestionsEl.replaceChildren();
      return;
    }

    const selectedSet = new Set(selectedVenues.map((v) => normalizeName(v.name)));
    const matches = publications
      .filter((pub) => !selectedSet.has(normalizeName(pub)) && pub.toLowerCase().includes(q))
      .slice(0, 14);

    venueSuggestionsEl.replaceChildren();
    if (!matches.length) {
      venueSuggestionsEl.hidden = true;
      return;
    }

    matches.forEach((pub) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "venue-suggestion-btn";
      btn.textContent = pub;
      btn.addEventListener("click", () => {
        addVenue(pub, false);
        venueSearchInput.value = "";
        venueSuggestionsEl.hidden = true;
        venueSearchInput.focus();
      });
      venueSuggestionsEl.appendChild(btn);
    });
    venueSuggestionsEl.hidden = false;
  }

  venueSearchInput.addEventListener("input", () => renderVenueSuggestions(venueSearchInput.value));
  venueSearchInput.addEventListener("focus", () => {
    if (venueSearchInput.value.trim()) renderVenueSuggestions(venueSearchInput.value);
  });

  function handleAddCustomVenue() {
    const val = customVenueInput.value.trim();
    if (!val) return;
    addVenue(val, true);
    customVenueInput.value = "";
    customVenueInput.focus();
  }

  addCustomVenueBtn.addEventListener("click", handleAddCustomVenue);
  customVenueInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleAddCustomVenue();
    }
  });

  // Load 200+ publications seed list
  fetch("/publications.json")
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      publications = Array.isArray(list) ? list : [];
    })
    .catch(() => {
      publications = [];
    });

  // =========================================================================
  // FORM SUBMISSION -> /api/create-checkout
  // =========================================================================
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearStatus();

    const title = titleInput.value.trim();
    const authorName = authorNameInput.value.trim();
    const email = emailInput.value.trim();
    const authorBio = authorBioInput.value.trim();
    const authorWebsite = authorWebsiteInput.value.trim();
    const genres = getSelectedGenres();
    const markdown = markdownInput.value.trim();
    const wordCount = updateWordCount();

    if (!title) return showStatus("Please enter your story's title.");
    if (!authorName) return showStatus("Please enter your name or pen name.");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return showStatus("Please enter a valid email address so we can notify you when your story goes live.");
    }
    if (genres.length < 1 || genres.length > MAX_GENRES) {
      return showStatus(`Please select between 1 and ${MAX_GENRES} genres.`);
    }
    if (selectedVenues.length < MIN_REJECTIONS) {
      return showStatus(
        `Your story must have been rejected by at least ${MIN_REJECTIONS} publications (currently ${selectedVenues.length}).`
      );
    }
    if (!markdown || wordCount < 1) {
      return showStatus("Please paste your story in Markdown format.");
    }
    if (markdown.length > MAX_CHARS) {
      return showStatus(
        `Your story is ${markdown.length.toLocaleString()} characters — our maximum is ${MAX_CHARS.toLocaleString()} characters.`
      );
    }
    if (wordCount > MAX_WORDS) {
      return showStatus(
        `Your story is ${wordCount} words — our current cap is ${MAX_WORDS} words.`
      );
    }
    if (!rightsCheckbox.checked) {
      return showStatus("Please confirm you hold the rights to publish this story.");
    }
    if (!feeCheckbox.checked) {
      return showStatus("Please confirm you understand the $3 submission fee is non-refundable.");
    }

    const referralSource = referralSourceInput ? referralSourceInput.value.trim() : "";
    const promoCode = promoCodeInput ? promoCodeInput.value.trim() : "";

    const payload = {
      clientDraftId,
      title,
      authorName,
      email,
      authorBio,
      authorWebsite,
      genres,
      rejectedBy: selectedVenues.map((v) => v.name),
      suggestedPublications: selectedVenues.filter((v) => v.isCustom).map((v) => v.name),
      wordCount,
      markdown,
      referralSource,
      promoCode,
      rightsConfirmed: true,
      feeConfirmed: true,
    };

    const originalLabel = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = promoCode ? "VERIFYING PROMO CODE..." : "INITIALIZING CHECKOUT...";

    // Persist draft + clientDraftId BEFORE calling the server so even a browser crash or Back tap reuses the same draft ID
    saveDraft();

    try {
      const response = await fetch("/api/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          data.error ||
            "ADMIN ERROR. If you see this message, please email admin@class-m-lit.com. Submission endpoint is not active yet. Deploy to Cloudflare Workers (or run `npm run cf:dev` with env vars) to process submissions."
        );
      }

      if (data.alreadyPaid) {
        clearDraft();
        showStatus(
          data.message ||
            "Payment for this story has already been received and it is in our editorial queue. You have not been charged again.",
          "success"
        );
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
        return;
      }

      if (data.freeSubmission && data.redirectUrl) {
        clearDraft();
        window.location.href = data.redirectUrl;
        return;
      }

      if (!data.checkoutUrl) {
        throw new Error(
          data.error ||
            "ADMIN ERROR. If you see this message, please email admin@class-m-lit.com. Checkout endpoint is not active yet. Deploy to Cloudflare Workers (or run `npm run cf:dev` with Stripe env vars) to process live payments."
        );
      }

      window.location.href = data.checkoutUrl;
    } catch (err) {
      showStatus(err.message, "error");
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  });

  // Restore saved draft if returning from a cancelled checkout or Back navigation
  if (returnStatus !== "success") {
    restoreDraft();
  }
  updateWordCount();
})();
