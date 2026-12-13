(() => {
  const app = document.getElementById("starfield-app");
  const canvas = document.getElementById("starfield-canvas");
  if (!app || !canvas) return;

  const ctx = canvas.getContext("2d");

  // HUD & UI elements
  const coordXEl = document.getElementById("coord-x");
  const coordYEl = document.getElementById("coord-y");
  const coordZEl = document.getElementById("coord-z");
  const starCountEl = document.getElementById("star-count");

  const brandReset = document.getElementById("brand-reset");
  const constellationsToggle = document.getElementById("constellations-toggle");
  const constellationsDrawer = document.getElementById("constellations-drawer");
  const drawerCloseBtn = document.getElementById("drawer-close-btn");
  const randomStarBtn = document.getElementById("random-star-btn");
  const zoomInBtn = document.getElementById("zoom-in-btn");
  const zoomOutBtn = document.getElementById("zoom-out-btn");

  const constellationBanner = document.getElementById("constellation-banner");
  const constellationTitleEl = document.getElementById("constellation-title");
  const constellationCountEl = document.getElementById("constellation-count");
  const constellationShareBtn = document.getElementById("constellation-share-btn");
  const constellationClearBtn = document.getElementById("constellation-clear-btn");

  const searchInput = document.getElementById("star-search-input");
  const searchResultsEl = document.getElementById("star-search-results");
  const genreFilterList = document.getElementById("genre-filter-list");
  const venueFilterSearch = document.getElementById("venue-filter-search");
  const venueFilterList = document.getElementById("venue-filter-list");
  const authorFilterList = document.getElementById("author-filter-list");

  // Story Overlay elements
  const overlay = document.getElementById("story-overlay");
  const overlayScroll = document.getElementById("story-modal-scroll");
  const overlayProgress = document.getElementById("story-progress-fill");
  const overlayStarId = document.getElementById("overlay-star-id");
  const overlayTitle = document.getElementById("overlay-story-title");
  const overlayMeta = document.getElementById("overlay-story-meta");
  const overlayGenres = document.getElementById("overlay-story-genres");
  const overlayRejections = document.getElementById("overlay-story-rejections");
  const overlayContent = document.getElementById("overlay-story-content");
  const overlayFooter = document.getElementById("overlay-story-footer");
  const overlayCloseBtn = document.getElementById("overlay-close-btn");
  const overlayShareBtn = document.getElementById("overlay-share-btn");
  const overlayNextBtn = document.getElementById("overlay-next-btn");

  // =========================================================================
  // 3D WORLD CONFIGURATION
  // =========================================================================
  const SECTOR_SIZE = 1400;
  const FOCAL_LENGTH = 560;
  const MIN_Z = 35;
  const MAX_Z = 1950;
  const SLOTS_PER_SECTOR = 28; // Guarantees lush sky even with small catalog; repeats seamlessly

  let width = window.innerWidth;
  let height = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Camera state (3D coordinates + smooth velocity for Asteroids inertia)
  const camera = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    target: null, // Optional { x, y, z } glide target
  };

  // Pointer & interaction state
  let isDragging = false;
  let dragDistance = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let pointerX = -9999;
  let pointerY = -9999;
  let hoveredStar = null;
  let lastRenderedStars = [];
  let activePinchDist = null;
  const pressedKeys = new Set();

  // Catalog & filter state
  let stories = [];
  let sectorSlots = []; // Base star definitions inside [0, SECTOR_SIZE)^3
  let dustParticles = []; // Faint non-interactive deep-space dust
  let activeStorySlug = app.dataset.initialStory || "";
  const filter = {
    genre: app.dataset.initialGenre || "",
    venue: app.dataset.initialVenue || "",
    author: app.dataset.initialAuthor || "",
  };

  // =========================================================================
  // DETERMINISTIC HASHING & SEEDED PRNG
  // =========================================================================
  function hashString(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function wrapCoord(value, size) {
    return ((value % size) + size) % size;
  }

  function formatCoord(n) {
    const val = Math.round(n / 10);
    const sign = val < 0 ? "-" : "+";
    return sign + String(Math.abs(val) % 1000).padStart(3, "0");
  }

  // =========================================================================
  // BUILD SECTOR STARS & DEEP-SPACE DUST
  // =========================================================================
  function buildStarPalette(seedRand) {
    // Red-dwarf spectral M-class hues (crimson -> burnt orange -> warm amber)
    const palettes = [
      { core: "#fff2e6", glow: "#ff5538", ring: "rgba(255, 94, 66, 0.55)" },
      { core: "#ffe8d6", glow: "#ff6d42", ring: "rgba(255, 126, 78, 0.52)" },
      { core: "#fff5ea", glow: "#ff884d", ring: "rgba(255, 154, 98, 0.50)" },
      { core: "#ffe0d6", glow: "#e84135", ring: "rgba(232, 65, 53, 0.55)" },
      { core: "#fff0db", glow: "#ffa259", ring: "rgba(255, 178, 112, 0.48)" },
    ];
    return palettes[Math.floor(seedRand() * palettes.length)];
  }

  function buildSectorSlots() {
    sectorSlots = [];
    if (!stories.length) return;

    const totalSlots = Math.max(stories.length, SLOTS_PER_SECTOR);
    const rand = mulberry32(hashString("class-m-sector-v1"));

    // Stratified 3D grid with jitter so stars spread organically without clumping
    const gridSide = Math.ceil(Math.cbrt(totalSlots));
    const cellSize = SECTOR_SIZE / gridSide;

    let slotIdx = 0;
    for (let gx = 0; gx < gridSide && slotIdx < totalSlots; gx++) {
      for (let gy = 0; gy < gridSide && slotIdx < totalSlots; gy++) {
        for (let gz = 0; gz < gridSide && slotIdx < totalSlots; gz++) {
          const story = stories[slotIdx % stories.length];
          const storyRand = mulberry32(hashString(`${story.slug}:${slotIdx}`));

          const x = (gx + 0.15 + rand() * 0.7) * cellSize;
          const y = (gy + 0.15 + rand() * 0.7) * cellSize;
          const z = (gz + 0.15 + rand() * 0.7) * cellSize;

          // Visual encoding: size scales with word count (100..1000+)
          const clampedWords = Math.max(80, Math.min(1200, story.wordCount || 250));
          const wordRatio = (clampedWords - 80) / (1200 - 80);
          const baseRadius = 3.2 + wordRatio * 5.2;

          // Subtle vector rings scale with rejection count (3 -> 0..1 ring, 5+ -> 2 rings)
          const rejectionCount = Array.isArray(story.rejectedBy) ? story.rejectedBy.length : 3;
          const ringCount = rejectionCount >= 6 ? 2 : rejectionCount >= 4 ? 1 : 0;

          sectorSlots.push({
            slotId: slotIdx,
            story,
            x,
            y,
            z,
            baseRadius,
            ringCount,
            palette: buildStarPalette(storyRand),
            phase: storyRand() * Math.PI * 2,
          });
          slotIdx++;
        }
      }
    }

    // Deep-space ambient vector dust
    dustParticles = [];
    const dustRand = mulberry32(hashString("class-m-dust-v1"));
    for (let i = 0; i < 140; i++) {
      dustParticles.push({
        x: dustRand() * SECTOR_SIZE,
        y: dustRand() * SECTOR_SIZE,
        z: dustRand() * SECTOR_SIZE,
        alpha: 0.12 + dustRand() * 0.25,
        size: 0.8 + dustRand() * 1.1,
      });
    }
  }

  // =========================================================================
  // FILTERING & CONSTELLATIONS
  // =========================================================================
  function hasActiveFilter() {
    return Boolean(filter.genre || filter.venue || filter.author);
  }

  function storyMatchesFilter(story) {
    if (!hasActiveFilter()) return true;
    if (filter.genre && !(story.genreSlugs || []).includes(filter.genre)) return false;
    if (filter.venue && !(story.rejectedBySlugs || []).includes(filter.venue)) return false;
    if (filter.author && story.authorId !== filter.author) return false;
    return true;
  }

  function getMatchingStories() {
    return stories.filter(storyMatchesFilter);
  }

  function buildFilterUrl() {
    const activeKeys = ["genre", "venue", "author"].filter((k) => Boolean(filter[k]));
    if (activeKeys.length === 0) return "/";
    if (activeKeys.length === 1) {
      if (filter.genre) return `/constellation/genre/${encodeURIComponent(filter.genre)}/`;
      if (filter.venue) return `/constellation/rejected-by/${encodeURIComponent(filter.venue)}/`;
      if (filter.author) return `/constellation/author/${encodeURIComponent(filter.author)}/`;
    }
    const params = new URLSearchParams();
    if (filter.genre) params.set("genre", filter.genre);
    if (filter.venue) params.set("rejected-by", filter.venue);
    if (filter.author) params.set("author", filter.author);
    return `/?${params.toString()}`;
  }

  function parseQueryParamsIntoFilter() {
    const params = new URLSearchParams(window.location.search);
    if (params.has("genre")) filter.genre = params.get("genre") || "";
    if (params.has("rejected-by")) filter.venue = params.get("rejected-by") || "";
    if (params.has("author")) filter.author = params.get("author") || "";
  }

  function resolveFilterLabel() {
    const parts = [];
    if (filter.genre) {
      const match = stories.find((s) => (s.genreSlugs || []).includes(filter.genre));
      const idx = match ? match.genreSlugs.indexOf(filter.genre) : -1;
      parts.push(idx >= 0 ? match.genres[idx] : filter.genre);
    }
    if (filter.venue) {
      const match = stories.find((s) => (s.rejectedBySlugs || []).includes(filter.venue));
      const idx = match ? match.rejectedBySlugs.indexOf(filter.venue) : -1;
      parts.push(`Rejected by ${idx >= 0 ? match.rejectedBy[idx] : filter.venue}`);
    }
    if (filter.author) {
      const match = stories.find((s) => s.authorId === filter.author);
      parts.push(match ? match.authorName : filter.author);
    }
    return parts.join(" · ");
  }

  function updateConstellationUI() {
    if (!hasActiveFilter()) {
      constellationBanner.hidden = true;
      constellationsToggle.classList.remove("is-active");
    } else {
      const matches = getMatchingStories();
      constellationTitleEl.textContent = resolveFilterLabel();
      constellationCountEl.textContent = `${matches.length} ${matches.length === 1 ? "STAR" : "STARS"}`;
      constellationBanner.hidden = false;
      constellationsToggle.classList.add("is-active");
    }

    // Highlight active filter chips in drawer
    document.querySelectorAll("[data-chip-genre]").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.chipGenre === filter.genre);
    });
    document.querySelectorAll("[data-chip-venue]").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.chipVenue === filter.venue);
    });
    document.querySelectorAll("[data-chip-author]").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.chipAuthor === filter.author);
    });
  }

  function focusNearestMatchingStar() {
    if (!sectorSlots.length) return;
    const candidates = sectorSlots.filter((slot) => storyMatchesFilter(slot.story));
    if (!candidates.length) return;

    // Pick closest slot in the current sector to camera
    const baseSX = Math.floor(camera.x / SECTOR_SIZE);
    const baseSY = Math.floor(camera.y / SECTOR_SIZE);
    const baseSZ = Math.floor(camera.z / SECTOR_SIZE);

    let best = null;
    let bestDist = Infinity;

    for (const slot of candidates) {
      const wx = baseSX * SECTOR_SIZE + slot.x;
      const wy = baseSY * SECTOR_SIZE + slot.y;
      const wz = baseSZ * SECTOR_SIZE + slot.z;
      const dx = wx - camera.x;
      const dy = wy - camera.y;
      const dz = wz - (camera.z + 450);
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestDist) {
        bestDist = d;
        best = { x: wx, y: wy, z: wz - 420 };
      }
    }

    if (best) {
      camera.target = best;
    }
  }

  function applyFilter(nextFilter, { pushHistory = true, autoFocus = true } = {}) {
    filter.genre = nextFilter.genre || "";
    filter.venue = nextFilter.venue || "";
    filter.author = nextFilter.author || "";

    updateConstellationUI();

    if (pushHistory && !activeStorySlug) {
      const url = buildFilterUrl();
      if (window.location.pathname + window.location.search !== url) {
        window.history.pushState({ filter: { ...filter }, storySlug: "" }, "", url);
      }
    }

    if (autoFocus && hasActiveFilter()) {
      focusNearestMatchingStar();
    }
  }

  // =========================================================================
  // POPULATE CONSTELLATIONS DRAWER
  // =========================================================================
  function populateDrawerFilters() {
    const genreMap = new Map();
    const venueMap = new Map();
    const authorMap = new Map();

    for (const s of stories) {
      (s.genres || []).forEach((name, i) => {
        const slug = s.genreSlugs[i];
        if (!genreMap.has(slug)) genreMap.set(slug, { name, slug, count: 0 });
        genreMap.get(slug).count++;
      });
      (s.rejectedBy || []).forEach((name, i) => {
        const slug = s.rejectedBySlugs[i];
        if (!venueMap.has(slug)) venueMap.set(slug, { name, slug, count: 0 });
        venueMap.get(slug).count++;
      });
      if (s.authorId) {
        if (!authorMap.has(s.authorId)) {
          authorMap.set(s.authorId, { name: s.authorName, id: s.authorId, count: 0 });
        }
        authorMap.get(s.authorId).count++;
      }
    }

    // Genres
    genreFilterList.replaceChildren();
    Array.from(genreMap.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tag-chip tag-chip--genre";
        btn.dataset.chipGenre = item.slug;
        btn.innerHTML = `${escapeHtml(item.name)} <span class="chip-count">${item.count}</span>`;
        btn.addEventListener("click", () => {
          const nextGenre = filter.genre === item.slug ? "" : item.slug;
          applyFilter({ ...filter, genre: nextGenre });
        });
        genreFilterList.appendChild(btn);
      });

    // Venues (with live filter)
    const allVenues = Array.from(venueMap.values()).sort((a, b) =>
      b.count - a.count || a.name.localeCompare(b.name)
    );

    function renderVenues(query = "") {
      const q = query.trim().toLowerCase();
      venueFilterList.replaceChildren();
      allVenues
        .filter((v) => !q || v.name.toLowerCase().includes(q))
        .forEach((item) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "tag-chip tag-chip--venue";
          if (filter.venue === item.slug) btn.classList.add("is-active");
          btn.dataset.chipVenue = item.slug;
          btn.innerHTML = `${escapeHtml(item.name)} <span class="chip-count">${item.count}</span>`;
          btn.addEventListener("click", () => {
            const nextVenue = filter.venue === item.slug ? "" : item.slug;
            applyFilter({ ...filter, venue: nextVenue });
          });
          venueFilterList.appendChild(btn);
        });
    }

    renderVenues();
    venueFilterSearch.addEventListener("input", () => renderVenues(venueFilterSearch.value));

    // Authors
    authorFilterList.replaceChildren();
    Array.from(authorMap.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tag-chip";
        btn.dataset.chipAuthor = item.id;
        btn.innerHTML = `${escapeHtml(item.name)} <span class="chip-count">${item.count}</span>`;
        btn.addEventListener("click", () => {
          const nextAuthor = filter.author === item.id ? "" : item.id;
          applyFilter({ ...filter, author: nextAuthor });
        });
        authorFilterList.appendChild(btn);
      });

    updateConstellationUI();
  }

  // =========================================================================
  // STORY OVERLAY
  // =========================================================================
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function openStoryOverlay(story, { pushHistory = true } = {}) {
    if (!story) return;
    activeStorySlug = story.slug;

    overlayStarId.textContent = `CLASS-M // ${story.slug.toUpperCase()}`;
    overlayTitle.textContent = story.title;

    overlayMeta.replaceChildren();
    const authorBtn = document.createElement("button");
    authorBtn.type = "button";
    authorBtn.className = "meta-author-link";
    authorBtn.textContent = story.authorName;
    authorBtn.addEventListener("click", () => {
      closeStoryOverlay({ pushHistory: false });
      applyFilter({ genre: "", venue: "", author: story.authorId });
    });
    overlayMeta.appendChild(authorBtn);

    if (story.dateFormatted) {
      overlayMeta.appendChild(document.createTextNode(" · "));
      const time = document.createElement("time");
      time.dateTime = story.dateIso || "";
      time.textContent = story.dateFormatted;
      overlayMeta.appendChild(time);
    }

    overlayMeta.appendChild(
      document.createTextNode(` · ${story.wordCount} words (${story.readMinutes} min)`)
    );

    // Genre badges
    overlayGenres.replaceChildren();
    (story.genres || []).forEach((genre, i) => {
      const slug = story.genreSlugs[i];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-chip tag-chip--genre";
      btn.textContent = genre;
      btn.addEventListener("click", () => {
        closeStoryOverlay({ pushHistory: false });
        applyFilter({ genre: slug, venue: "", author: "" });
      });
      overlayGenres.appendChild(btn);
    });

    // Rejection venue badges
    overlayRejections.replaceChildren();
    const label = document.createElement("span");
    label.className = "rejections-label";
    label.textContent = "REJECTED BY:";
    overlayRejections.appendChild(label);

    (story.rejectedBy || []).forEach((venue, i) => {
      const slug = story.rejectedBySlugs[i];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-chip tag-chip--venue";
      btn.textContent = venue;
      btn.addEventListener("click", () => {
        closeStoryOverlay({ pushHistory: false });
        applyFilter({ genre: "", venue: slug, author: "" });
      });
      overlayRejections.appendChild(btn);
    });

    // Rendered story HTML
    overlayContent.innerHTML = story.html || "";

    // Author bio footer
    overlayFooter.replaceChildren();
    if (story.authorBioHtml) {
      const bioWrap = document.createElement("div");
      bioWrap.className = "story-author-bio";

      const bioLabel = document.createElement("div");
      bioLabel.className = "author-bio-label";
      bioLabel.textContent = "ABOUT THE AUTHOR";
      bioWrap.appendChild(bioLabel);

      const bioContent = document.createElement("div");
      bioContent.innerHTML = story.authorBioHtml;
      bioWrap.appendChild(bioContent);

      const bioBtn = document.createElement("button");
      bioBtn.type = "button";
      bioBtn.className = "hud-btn hud-btn--small";
      bioBtn.style.alignSelf = "flex-start";
      bioBtn.textContent = "VIEW AUTHOR CONSTELLATION ✦";
      bioBtn.addEventListener("click", () => {
        closeStoryOverlay({ pushHistory: false });
        applyFilter({ genre: "", venue: "", author: story.authorId });
      });
      bioWrap.appendChild(bioBtn);

      overlayFooter.appendChild(bioWrap);
    }

    overlayScroll.scrollTop = 0;
    overlayProgress.style.width = "0%";
    overlay.hidden = false;

    if (pushHistory && window.location.pathname !== story.url) {
      window.history.pushState({ storySlug: story.slug, filter: { ...filter } }, "", story.url);
    }
  }

  function closeStoryOverlay({ pushHistory = true } = {}) {
    activeStorySlug = "";
    overlay.hidden = true;
    if (pushHistory) {
      const returnUrl = buildFilterUrl();
      if (window.location.pathname + window.location.search !== returnUrl) {
        window.history.pushState({ storySlug: "", filter: { ...filter } }, "", returnUrl);
      }
    }
  }

  // Wire up any server-rendered buttons inside initial story overlay
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      closeStoryOverlay();
      return;
    }
    const genreBtn = event.target.closest("[data-filter-genre]");
    if (genreBtn) {
      closeStoryOverlay({ pushHistory: false });
      applyFilter({ genre: genreBtn.dataset.filterGenre, venue: "", author: "" });
      return;
    }
    const venueBtn = event.target.closest("[data-filter-venue]");
    if (venueBtn) {
      closeStoryOverlay({ pushHistory: false });
      applyFilter({ genre: "", venue: venueBtn.dataset.filterVenue, author: "" });
      return;
    }
    const authorBtn = event.target.closest("[data-filter-author]");
    if (authorBtn) {
      closeStoryOverlay({ pushHistory: false });
      applyFilter({ genre: "", venue: "", author: authorBtn.dataset.filterAuthor });
    }
  });

  overlayCloseBtn.addEventListener("click", () => closeStoryOverlay());

  overlayScroll.addEventListener("scroll", () => {
    const maxScroll = overlayScroll.scrollHeight - overlayScroll.clientHeight;
    const pct = maxScroll > 0 ? Math.min(100, (overlayScroll.scrollTop / maxScroll) * 100) : 100;
    overlayProgress.style.width = `${pct}%`;
  });

  async function copyUrlWithFeedback(btn) {
    const original = btn.textContent;
    try {
      await navigator.clipboard.writeText(window.location.href);
      btn.textContent = "COPIED ✓";
    } catch {
      btn.textContent = "LINK READY";
    }
    window.setTimeout(() => {
      btn.textContent = original;
    }, 1600);
  }

  overlayShareBtn.addEventListener("click", () => copyUrlWithFeedback(overlayShareBtn));
  constellationShareBtn.addEventListener("click", () => copyUrlWithFeedback(constellationShareBtn));

  overlayNextBtn.addEventListener("click", () => {
    const pool = getMatchingStories();
    const list = pool.length ? pool : stories;
    if (!list.length) return;
    const idx = list.findIndex((s) => s.slug === activeStorySlug);
    const next = list[(idx + 1) % list.length];
    openStoryOverlay(next);
  });

  // =========================================================================
  // CANVAS RESIZE & 3D RENDER LOOP
  // =========================================================================
  function resizeCanvas() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawConstellationLines(matchingProjected) {
    if (matchingProjected.length < 2) return;

    // Limit to closest 36 visible matching stars for clean Asteroids constellation webs
    const nodes = matchingProjected
      .slice()
      .sort((a, b) => a.dz - b.dz)
      .slice(0, 36);

    // Prim's Minimum Spanning Tree in 3D space -> iconic clean constellation skeleton
    const visited = new Set([0]);
    const edges = [];

    while (visited.size < nodes.length) {
      let bestU = -1;
      let bestV = -1;
      let bestDist = Infinity;

      for (const u of visited) {
        for (let v = 0; v < nodes.length; v++) {
          if (visited.has(v)) continue;
          const dx = nodes[u].wx - nodes[v].wx;
          const dy = nodes[u].wy - nodes[v].wy;
          const dz = nodes[u].wz - nodes[v].wz;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < bestDist) {
            bestDist = d;
            bestU = u;
            bestV = v;
          }
        }
      }

      if (bestV === -1) break;
      visited.add(bestV);
      if (Math.sqrt(bestDist) < SECTOR_SIZE * 0.9) {
        edges.push([nodes[bestU], nodes[bestV]]);
      }
    }

    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 5]);
    for (const [a, b] of edges) {
      const alpha = Math.min(a.depthAlpha, b.depthAlpha) * 0.62;
      if (alpha <= 0.04) continue;
      ctx.strokeStyle = `rgba(255, 138, 92, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStar(star, time, isHovered, isFilteredActive) {
    const { sx, sy, radius, depthAlpha, slot, matched } = star;
    const dimFactor = isFilteredActive && !matched ? 0.16 : 1;
    const alpha = depthAlpha * dimFactor;
    if (alpha < 0.02) return;

    const pulse = 1 + Math.sin(time * 0.002 + slot.phase) * 0.08;
    const r = radius * pulse * (isHovered ? 1.25 : 1);

    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);

    // Subtle red-dwarf radial halo
    if (r > 1.3 && (!isFilteredActive || matched)) {
      const glowR = r * (matched && isFilteredActive ? 4.4 : 3.2);
      const grad = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
      grad.addColorStop(0, slot.palette.glow);
      grad.addColorStop(1, "rgba(255, 94, 66, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle vector orbital rings (rejection count indicator)
    if (slot.ringCount > 0 && r > 2.2 && (!isFilteredActive || matched)) {
      ctx.strokeStyle = slot.palette.ring;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 1.9, 0, Math.PI * 2);
      ctx.stroke();

      if (slot.ringCount >= 2 && r > 3.2) {
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.arc(sx, sy, r * 2.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Crisp Asteroids-style vector cross spikes on closer/bright stars
    if (r > 2.4 && (!isFilteredActive || matched)) {
      const spike = r * 2.1;
      ctx.strokeStyle = slot.palette.core;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(sx - spike, sy);
      ctx.lineTo(sx + spike, sy);
      ctx.moveTo(sx, sy - spike);
      ctx.lineTo(sx, sy + spike);
      ctx.stroke();
    }

    // Star core
    ctx.fillStyle = isFilteredActive && !matched ? "#9aa0ab" : slot.palette.core;
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(1.1, r * 0.72), 0, Math.PI * 2);
    ctx.fill();

    // Hover / Close-proximity Asteroids target reticle + label
    if (isHovered) {
      const box = Math.max(15, r * 3.1);
      const corner = 5;
      ctx.strokeStyle = "#ff9a62";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      // Top-left
      ctx.moveTo(sx - box, sy - box + corner);
      ctx.lineTo(sx - box, sy - box);
      ctx.lineTo(sx - box + corner, sy - box);
      // Top-right
      ctx.moveTo(sx + box - corner, sy - box);
      ctx.lineTo(sx + box, sy - box);
      ctx.lineTo(sx + box, sy - box + corner);
      // Bottom-right
      ctx.moveTo(sx + box, sy + box - corner);
      ctx.lineTo(sx + box, sy + box);
      ctx.lineTo(sx + box - corner, sy + box);
      // Bottom-left
      ctx.moveTo(sx - box + corner, sy + box);
      ctx.lineTo(sx - box, sy + box);
      ctx.lineTo(sx - box, sy + box - corner);
      ctx.stroke();

      // Callout label
      const titleText = slot.story.title.toUpperCase();
      const subText = `${slot.story.authorName} · ${slot.story.wordCount}W · ${(slot.story.rejectedBy || []).length} REJ`;

      ctx.font = '700 11px "Space Mono", monospace';
      const titleW = ctx.measureText(titleText).width;
      ctx.font = '400 10px "Space Mono", monospace';
      const subW = ctx.measureText(subText).width;

      const labelW = Math.max(titleW, subW) + 18;
      const labelH = 38;
      let lx = sx + box + 10;
      let ly = sy - labelH / 2;
      if (lx + labelW > width - 16) lx = sx - box - labelW - 10;
      if (ly < 68) ly = 68;
      if (ly + labelH > height - 60) ly = height - 60 - labelH;

      ctx.fillStyle = "rgba(9, 11, 16, 0.94)";
      ctx.strokeStyle = "rgba(255, 154, 98, 0.85)";
      ctx.lineWidth = 1;
      ctx.fillRect(lx, ly, labelW, labelH);
      ctx.strokeRect(lx, ly, labelW, labelH);

      ctx.fillStyle = "#f4f2eb";
      ctx.font = '700 11px "Space Mono", monospace';
      ctx.fillText(titleText, lx + 9, ly + 15);

      ctx.fillStyle = "#ff9a62";
      ctx.font = '400 10px "Space Mono", monospace';
      ctx.fillText(subText, lx + 9, ly + 30);
    }

    ctx.restore();
  }

  function stepPhysics() {
    // Keyboard flight controls (only when overlay and inputs aren't focused)
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    const typing = activeTag === "INPUT" || activeTag === "TEXTAREA" || !overlay.hidden;

    if (!typing) {
      const panAccel = 2.6;
      const zoomAccel = 4.2;
      if (pressedKeys.has("ArrowLeft") || pressedKeys.has("KeyA")) {
        camera.vx -= panAccel;
        camera.target = null;
      }
      if (pressedKeys.has("ArrowRight") || pressedKeys.has("KeyD")) {
        camera.vx += panAccel;
        camera.target = null;
      }
      if (pressedKeys.has("ArrowUp") || pressedKeys.has("KeyW")) {
        camera.vy -= panAccel;
        camera.target = null;
      }
      if (pressedKeys.has("ArrowDown") || pressedKeys.has("KeyS")) {
        camera.vy += panAccel;
        camera.target = null;
      }
      if (pressedKeys.has("Equal") || pressedKeys.has("NumpadAdd") || pressedKeys.has("KeyE")) {
        camera.vz += zoomAccel;
        camera.target = null;
      }
      if (pressedKeys.has("Minus") || pressedKeys.has("NumpadSubtract") || pressedKeys.has("KeyQ")) {
        camera.vz -= zoomAccel;
        camera.target = null;
      }
    }

    if (camera.target) {
      camera.x += (camera.target.x - camera.x) * 0.08;
      camera.y += (camera.target.y - camera.y) * 0.08;
      camera.z += (camera.target.z - camera.z) * 0.08;
      if (
        Math.abs(camera.target.x - camera.x) < 2 &&
        Math.abs(camera.target.y - camera.y) < 2 &&
        Math.abs(camera.target.z - camera.z) < 2
      ) {
        camera.target = null;
      }
    } else {
      // Very gentle ambient drift when overlay is open or idle
      const idleDrift = overlay.hidden ? 0.14 : 0.25;
      camera.x += camera.vx;
      camera.y += camera.vy;
      camera.z += camera.vz + idleDrift;
      camera.vx *= 0.91;
      camera.vy *= 0.91;
      camera.vz *= 0.90;
    }
  }

  function render(time) {
    stepPhysics();

    ctx.clearRect(0, 0, width, height);

    const cx = width * 0.5;
    const cy = height * 0.5;

    // 1. Ambient deep-space dust (wrapped infinitely in 3D)
    ctx.fillStyle = "rgba(234, 231, 223, 0.35)";
    for (const p of dustParticles) {
      const dz = wrapCoord(p.z - camera.z, SECTOR_SIZE);
      if (dz < MIN_Z || dz > MAX_Z) continue;
      let dx = wrapCoord(p.x - camera.x, SECTOR_SIZE);
      let dy = wrapCoord(p.y - camera.y, SECTOR_SIZE);
      if (dx > SECTOR_SIZE * 0.5) dx -= SECTOR_SIZE;
      if (dy > SECTOR_SIZE * 0.5) dy -= SECTOR_SIZE;

      const scale = FOCAL_LENGTH / dz;
      const sx = cx + dx * scale;
      const sy = cy + dy * scale;
      if (sx < -10 || sx > width + 10 || sy < -10 || sy > height + 10) continue;

      const depthAlpha = (1 - dz / SECTOR_SIZE) * p.alpha;
      ctx.globalAlpha = Math.max(0, depthAlpha);
      ctx.fillRect(sx, sy, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // 2. Project tiled 3D sectors of story stars around the camera
    const baseSX = Math.floor(camera.x / SECTOR_SIZE);
    const baseSY = Math.floor(camera.y / SECTOR_SIZE);
    const baseSZ = Math.floor(camera.z / SECTOR_SIZE);

    const projected = [];
    const matchingProjected = [];
    const filterActive = hasActiveFilter();

    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        for (let oz = 0; oz <= 2; oz++) {
          const sxIdx = baseSX + ox;
          const syIdx = baseSY + oy;
          const szIdx = baseSZ + oz;

          for (const slot of sectorSlots) {
            const wx = sxIdx * SECTOR_SIZE + slot.x;
            const wy = syIdx * SECTOR_SIZE + slot.y;
            const wz = szIdx * SECTOR_SIZE + slot.z;

            const dz = wz - camera.z;
            if (dz < MIN_Z || dz > MAX_Z) continue;

            const dx = wx - camera.x;
            const dy = wy - camera.y;
            const scale = FOCAL_LENGTH / dz;
            const sx = cx + dx * scale;
            const sy = cy + dy * scale;

            if (sx < -80 || sx > width + 80 || sy < -80 || sy > height + 80) continue;

            const radius = Math.max(1.2, slot.baseRadius * scale);
            // Smooth fade-in near far plane & near camera plane
            const farFade = Math.max(0, Math.min(1, (MAX_Z - dz) / 550));
            const nearFade = Math.max(0, Math.min(1, (dz - MIN_Z) / 90));
            const depthAlpha = farFade * nearFade;
            const matched = storyMatchesFilter(slot.story);

            const item = {
              sx,
              sy,
              dz,
              wx,
              wy,
              wz,
              radius,
              depthAlpha,
              slot,
              matched,
            };
            projected.push(item);
            if (filterActive && matched) {
              matchingProjected.push(item);
            }
          }
        }
      }
    }

    // Draw far-to-near (painter's algorithm)
    projected.sort((a, b) => b.dz - a.dz);

    // Constellation vector lines behind matching stars
    if (filterActive && matchingProjected.length >= 2) {
      drawConstellationLines(matchingProjected);
    }

    // Hit-test hovered star (prefer closest star under cursor)
    hoveredStar = null;
    if (overlay.hidden && !isDragging) {
      let bestHitDist = Infinity;
      for (let i = projected.length - 1; i >= 0; i--) {
        const star = projected[i];
        const hitR = Math.max(16, star.radius * 2.6);
        const dist = Math.hypot(star.sx - pointerX, star.sy - pointerY);
        if (dist <= hitR && dist < bestHitDist) {
          bestHitDist = dist;
          hoveredStar = star;
        }
      }
    }

    canvas.classList.toggle("is-hovering-star", Boolean(hoveredStar));

    for (const star of projected) {
      if (star === hoveredStar) continue;
      drawStar(star, time, false, filterActive);
    }
    if (hoveredStar) {
      drawStar(hoveredStar, time, true, filterActive);
    }

    lastRenderedStars = projected;

    // Update HUD telemetry coordinates
    if (coordXEl) coordXEl.textContent = formatCoord(camera.x);
    if (coordYEl) coordYEl.textContent = formatCoord(camera.y);
    if (coordZEl) coordZEl.textContent = formatCoord(camera.z);

    window.requestAnimationFrame(render);
  }

  // =========================================================================
  // POINTER, WHEEL, TOUCH & KEYBOARD CONTROLS
  // =========================================================================
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    isDragging = true;
    dragDistance = 0;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    camera.target = null;
    canvas.classList.add("is-dragging");
  });

  window.addEventListener("pointermove", (event) => {
    pointerX = event.clientX;
    pointerY = event.clientY;

    if (!isDragging) return;
    const dx = event.clientX - lastPointerX;
    const dy = event.clientY - lastPointerY;
    dragDistance += Math.hypot(dx, dy);

    camera.x -= dx * 1.45;
    camera.y -= dy * 1.45;
    camera.vx = -dx * 0.45;
    camera.vy = -dy * 0.45;

    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
  });

  function stopDrag(event) {
    if (!isDragging) return;
    isDragging = false;
    canvas.classList.remove("is-dragging");

    // Treat short tap/click as star selection
    if (dragDistance < 7 && event && event.target === canvas && overlay.hidden) {
      const clickX = event.clientX;
      const clickY = event.clientY;
      let clicked = null;
      let bestDist = Infinity;

      for (let i = lastRenderedStars.length - 1; i >= 0; i--) {
        const star = lastRenderedStars[i];
        const hitR = Math.max(20, star.radius * 2.8);
        const dist = Math.hypot(star.sx - clickX, star.sy - clickY);
        if (dist <= hitR && dist < bestDist) {
          bestDist = dist;
          clicked = star;
        }
      }

      if (clicked) {
        openStoryOverlay(clicked.slot.story);
      }
    }
  }

  window.addEventListener("pointerup", stopDrag);
  window.addEventListener("pointercancel", () => {
    isDragging = false;
    canvas.classList.remove("is-dragging");
  });

  // Wheel / trackpad: scroll flies in/out along Z; horizontal trackpad pans X
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!overlay.hidden) return;
      event.preventDefault();
      camera.target = null;

      if (event.ctrlKey || Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
        // Scroll down = zoom in (fly forward through Z), scroll up = pull back
        camera.vz += event.deltaY * 0.16;
      }
      if (Math.abs(event.deltaX) > 0) {
        camera.vx += event.deltaX * 0.12;
      }
    },
    { passive: false }
  );

  // Two-finger pinch zoom on mobile
  canvas.addEventListener(
    "touchmove",
    (event) => {
      if (event.touches.length === 2) {
        event.preventDefault();
        const t0 = event.touches[0];
        const t1 = event.touches[1];
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        if (activePinchDist !== null) {
          camera.vz += (dist - activePinchDist) * 1.4;
        }
        activePinchDist = dist;
      }
    },
    { passive: false }
  );

  canvas.addEventListener("touchend", () => {
    activePinchDist = null;
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!overlay.hidden) {
        closeStoryOverlay();
      } else if (!constellationsDrawer.hidden) {
        constellationsDrawer.hidden = true;
        constellationsToggle.setAttribute("aria-expanded", "false");
      }
      return;
    }
    pressedKeys.add(event.code);
  });

  window.addEventListener("keyup", (event) => {
    pressedKeys.delete(event.code);
  });

  // HUD Button actions
  constellationsToggle.addEventListener("click", () => {
    const opening = constellationsDrawer.hidden;
    constellationsDrawer.hidden = !opening;
    constellationsToggle.setAttribute("aria-expanded", String(opening));
    if (opening) searchInput.focus();
  });

  drawerCloseBtn.addEventListener("click", () => {
    constellationsDrawer.hidden = true;
    constellationsToggle.setAttribute("aria-expanded", "false");
  });

  constellationClearBtn.addEventListener("click", () => {
    applyFilter({ genre: "", venue: "", author: "" }, { autoFocus: false });
  });

  brandReset.addEventListener("click", (event) => {
    event.preventDefault();
    closeStoryOverlay({ pushHistory: false });
    applyFilter({ genre: "", venue: "", author: "" }, { autoFocus: false });
  });

  randomStarBtn.addEventListener("click", () => {
    const pool = getMatchingStories();
    const list = pool.length ? pool : stories;
    if (!list.length) return;
    const pick = list[Math.floor(Math.random() * list.length)];
    openStoryOverlay(pick);
  });

  zoomInBtn.addEventListener("click", () => {
    camera.target = null;
    camera.vz += 26;
  });

  zoomOutBtn.addEventListener("click", () => {
    camera.target = null;
    camera.vz -= 26;
  });

  // Live Sky Search
  searchInput.addEventListener("input", () => {
    const q = searchInput.value.trim().toLowerCase();
    searchResultsEl.replaceChildren();
    if (!q) {
      searchResultsEl.hidden = true;
      return;
    }

    const matches = stories
      .filter((s) => {
        return (
          s.title.toLowerCase().includes(q) ||
          s.authorName.toLowerCase().includes(q) ||
          (s.rejectedBy || []).some((v) => v.toLowerCase().includes(q)) ||
          (s.genres || []).some((g) => g.toLowerCase().includes(q))
        );
      })
      .slice(0, 8);

    searchResultsEl.hidden = false;

    if (!matches.length) {
      const li = document.createElement("li");
      li.innerHTML = `<button type="button" disabled>No matching stars found.</button>`;
      searchResultsEl.appendChild(li);
      return;
    }

    matches.forEach((story) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.innerHTML = `
        <span>${escapeHtml(story.title)}</span>
        <span class="search-result-sub">${escapeHtml(story.authorName)} · ${(story.rejectedBy || []).length} rejections</span>
      `;
      btn.addEventListener("click", () => {
        constellationsDrawer.hidden = true;
        constellationsToggle.setAttribute("aria-expanded", "false");
        openStoryOverlay(story);
      });
      li.appendChild(btn);
      searchResultsEl.appendChild(li);
    });
  });

  // Browser Back / Forward sync
  window.addEventListener("popstate", () => {
    const path = window.location.pathname;
    const storyMatch = path.match(/^\/story\/([^/]+)\/?$/);
    if (storyMatch) {
      const found = stories.find((s) => s.slug === storyMatch[1]);
      if (found) {
        openStoryOverlay(found, { pushHistory: false });
        return;
      }
    }

    closeStoryOverlay({ pushHistory: false });

    const genreMatch = path.match(/^\/constellation\/genre\/([^/]+)\/?$/);
    const venueMatch = path.match(/^\/constellation\/rejected-by\/([^/]+)\/?$/);
    const authorMatch = path.match(/^\/constellation\/author\/([^/]+)\/?$/);

    if (genreMatch) {
      applyFilter({ genre: decodeURIComponent(genreMatch[1]), venue: "", author: "" }, { pushHistory: false });
    } else if (venueMatch) {
      applyFilter({ genre: "", venue: decodeURIComponent(venueMatch[1]), author: "" }, { pushHistory: false });
    } else if (authorMatch) {
      applyFilter({ genre: "", venue: "", author: decodeURIComponent(authorMatch[1]) }, { pushHistory: false });
    } else {
      filter.genre = "";
      filter.venue = "";
      filter.author = "";
      parseQueryParamsIntoFilter();
      updateConstellationUI();
    }
  });

  // =========================================================================
  // BOOTSTRAP
  // =========================================================================
  async function init() {
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    parseQueryParamsIntoFilter();

    try {
      const res = await fetch("/stories.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      stories = await res.json();
    } catch (err) {
      console.error("Failed to load /stories.json:", err);
      stories = [];
    }

    if (starCountEl) starCountEl.textContent = String(stories.length);
    buildSectorSlots();
    populateDrawerFilters();

    if (activeStorySlug) {
      const initial = stories.find((s) => s.slug === activeStorySlug);
      if (initial) {
        openStoryOverlay(initial, { pushHistory: false });
      }
    } else if (hasActiveFilter()) {
      focusNearestMatchingStar();
    }

    window.requestAnimationFrame(render);
  }

  init();
})();
