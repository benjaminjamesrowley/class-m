(() => {
  const app = document.getElementById("starfield-app");
  const canvas = document.getElementById("starfield-canvas");
  if (!app || !canvas) return;

  const ctx = canvas.getContext("2d");

  // HUD & UI elements
  const starCountEl = document.getElementById("star-count");

  const brandReset = document.getElementById("brand-reset");
  const constellationsToggle = document.getElementById("constellations-toggle");
  const constellationsDrawer = document.getElementById("constellations-drawer");
  const drawerCloseBtn = document.getElementById("drawer-close-btn");
  const latestStoriesToggle = document.getElementById("latest-stories-toggle");
  const latestStoriesDrawer = document.getElementById("latest-stories-drawer");
  const latestStoriesCloseBtn = document.getElementById("latest-stories-close-btn");
  const latestStoriesList = document.getElementById("latest-stories-list");
  const latestStoriesPagination = document.getElementById("latest-stories-pagination");
  const latestStoriesPrev = document.getElementById("latest-stories-prev");
  const latestStoriesNext = document.getElementById("latest-stories-next");
  const latestStoriesPageInfo = document.getElementById("latest-stories-page-info");
  const zoomInBtn = document.getElementById("zoom-in-btn");
  const zoomOutBtn = document.getElementById("zoom-out-btn");
  const welcomeOpenBtn = document.getElementById("welcome-open-btn");

  const constellationBanner = document.getElementById("constellation-banner");
  const constellationTitleEl = document.getElementById("constellation-title");
  const constellationCountEl = document.getElementById("constellation-count");
  const constellationNoteEl = document.getElementById("constellation-note");
  const constellationRecenterBtn = document.getElementById("constellation-recenter-btn");
  const constellationShareBtn = document.getElementById("constellation-share-btn");
  const constellationClearBtn = document.getElementById("constellation-clear-btn");

  const searchInput = document.getElementById("star-search-input");
  const searchResultsEl = document.getElementById("star-search-results");
  const genreFilterList = document.getElementById("genre-filter-list");
  const venueFilterSearch = document.getElementById("venue-filter-search");
  const venueFilterList = document.getElementById("venue-filter-list");
  const venueMatchModeBtn = document.getElementById("venue-match-mode-btn");
  const authorFilterSearch = document.getElementById("author-filter-search");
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

  // Welcome Modal elements
  const welcomeOverlay = document.getElementById("welcome-overlay");
  const welcomeCloseBtn = document.getElementById("welcome-close-btn");
  const welcomeEnterBtn = document.getElementById("welcome-enter-btn");
  const WELCOME_STORAGE_KEY = "class-m-welcome-seen-v1";

  // Configurable Starfield Notice elements
  const starfieldNotice = document.getElementById("starfield-notice");
  const starfieldNoticeCloseBtn = document.getElementById("starfield-notice-close-btn");
  const NOTICE_STORAGE_PREFIX = "class-m-starfield-notice-dismissed-v1:";

  // =========================================================================
  // 3D WORLD CONFIGURATION
  // =========================================================================
  const SECTOR_SIZE = 1400;
  const FOCAL_LENGTH = 560;
  const MIN_Z = 35;
  const MAX_Z = 1950;
  const SLOTS_PER_SECTOR = 27; // 3x3x3 complete cube; evenly fills every sector without gaps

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

  // Pointer & multi-touch interaction state
  const activePointers = new Map(); // pointerId -> { x, y }
  let isDragging = false;
  let wasPinching = false;
  let dragDistance = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let pointerX = -9999;
  let pointerY = -9999;
  let hoveredStar = null;
  let lastRenderedStars = [];
  let activePinchDist = null;
  let lastPinchMid = null;
  const pressedKeys = new Set();

  // Catalog & filter state
  const MAX_SLOTS_PER_SECTOR = 64; // Keeps 3D rendering at 60 FPS even with 10,000+ stories
  const VIEWPORT_PREFETCH_BATCH_SIZE = 15; // Deterministic initial-view batch (edge-cache friendly)
  const MAX_DRAWER_CHIPS = 60; // Prevents DOM bloat when catalog grows to thousands of venues/authors
  let stories = [];
  let catalogLoaded = false;
  let catalogLoadPromise = null;
  let cachedMatchingStories = [];
  let drawerDirty = true;
  let drawerListenersWired = false;
  let latestStoriesDirty = true;
  let latestStoriesPage = 1;
  const LATEST_STORIES_PAGE_SIZE = 25;
  let renderLoopActive = false;
  let initialBatchPrefetched = false;
  let publicationNotes = {};
  let starPropsBySlug = new Map(); // Deterministic visual star properties per story
  let sectorSlots = []; // Repeating sector star slots inside [0, SECTOR_SIZE)^3
  let primarySlotBySlug = new Map(); // Single canonical 3D star per unique story (used for finite constellations)
  let dustParticles = []; // Faint non-interactive deep-space dust
  const storyDetailCache = new Map(); // slug -> full story object with html + authorBioHtml
  const inFlightStoryPromises = new Map(); // slug -> Promise<detail> (dedupes batch, hover & click)
  let lastHoveredSlug = "";
  let viewportPrefetchTimer = null;
  let activeStorySlug = app.dataset.initialStory || "";

  const filter = {
    genres: app.dataset.initialGenre ? [app.dataset.initialGenre] : [],
    venues: app.dataset.initialVenue ? [app.dataset.initialVenue] : [],
    venueMode: "all", // "all" (AND) | "any" (OR)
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

  function isAnyModalOpen() {
    return !overlay.hidden || (welcomeOverlay && !welcomeOverlay.hidden);
  }

  // =========================================================================
  // BUILD SECTOR STARS & DEEP-SPACE DUST
  // =========================================================================
  function buildStarPalette(seedRand) {
    const palettes = [
      { core: "#fff2e6", glow: "#ff5538", ring: "rgba(255, 94, 66, 0.55)" },
      { core: "#ffe8d6", glow: "#ff6d42", ring: "rgba(255, 126, 78, 0.52)" },
      { core: "#fff5ea", glow: "#ff884d", ring: "rgba(255, 154, 98, 0.50)" },
      { core: "#ffe0d6", glow: "#e84135", ring: "rgba(232, 65, 53, 0.55)" },
      { core: "#fff0db", glow: "#ffa259", ring: "rgba(255, 178, 112, 0.48)" },
    ];
    return palettes[Math.floor(seedRand() * palettes.length)];
  }

  function createStarProps(story, seedKey) {
    const storyRand = mulberry32(hashString(seedKey));
    const clampedWords = Math.max(80, Math.min(1200, story.wordCount || 250));
    const wordRatio = (clampedWords - 80) / (1200 - 80);
    const baseRadius = 3.2 + wordRatio * 5.2;

    const rejectionCount = Array.isArray(story.rejectedBy) ? story.rejectedBy.length : 3;
    const ringCount = rejectionCount >= 6 ? 2 : rejectionCount >= 4 ? 1 : 0;

    return {
      baseRadius,
      ringCount,
      palette: buildStarPalette(storyRand),
      phase: storyRand() * Math.PI * 2,
    };
  }

  function hashSectorSlot(sx, sy, sz, slotIdx) {
    let h = 2166136261 >>> 0;
    h = Math.imul(h ^ (sx | 0), 16777619);
    h = Math.imul(h ^ (sy | 0), 16777619);
    h = Math.imul(h ^ (sz | 0), 16777619);
    h = Math.imul(h ^ (slotIdx | 0), 16777619);
    return h >>> 0;
  }

  function buildSectorSlots() {
    sectorSlots = [];
    starPropsBySlug = new Map();
    primarySlotBySlug = new Map();
    if (!stories.length) return;

    for (const story of stories) {
      starPropsBySlug.set(story.slug, createStarProps(story, story.slug));
    }

    const rand = mulberry32(hashString("class-m-sector-v2"));

    // Fill a complete gridSide^3 cube capped at MAX_SLOTS_PER_SECTOR (4x4x4 = 64)
    // so frame time stays flat whether the archive has 6 stories or 50,000.
    const desiredSlots = Math.min(MAX_SLOTS_PER_SECTOR, Math.max(stories.length, SLOTS_PER_SECTOR));
    const gridSide = Math.max(3, Math.ceil(Math.cbrt(desiredSlots)));
    const cellSize = SECTOR_SIZE / gridSide;

    const cells = [];
    for (let gx = 0; gx < gridSide; gx++) {
      for (let gy = 0; gy < gridSide; gy++) {
        for (let gz = 0; gz < gridSide; gz++) {
          cells.push({ gx, gy, gz });
        }
      }
    }

    // Deterministic Fisher-Yates shuffle so unique stories (and constellations)
    // spread evenly across the full 3D volume instead of clustering in one slab.
    for (let i = cells.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = cells[i];
      cells[i] = cells[j];
      cells[j] = tmp;
    }

    cells.forEach((cell, slotIdx) => {
      const story = stories[slotIdx % stories.length];
      const props = starPropsBySlug.get(story.slug) || createStarProps(story, `${story.slug}:${slotIdx}`);

      const x = (cell.gx + 0.14 + rand() * 0.72) * cellSize;
      const y = (cell.gy + 0.14 + rand() * 0.72) * cellSize;
      const z = (cell.gz + 0.14 + rand() * 0.72) * cellSize;

      const slot = {
        slotId: slotIdx,
        story,
        x,
        y,
        z,
        ...props,
      };
      sectorSlots.push(slot);

      // Record one single canonical 3D star per unique story for finite constellations
      if (!primarySlotBySlug.has(story.slug)) {
        primarySlotBySlug.set(story.slug, slot);
      }
    });

    // When catalog exceeds per-sector slot cap, give remaining stories deterministic
    // canonical coordinates inside [0, SECTOR_SIZE)^3 so every story appears in constellations.
    for (const story of stories) {
      if (primarySlotBySlug.has(story.slug)) continue;
      const sRand = mulberry32(hashString(`primary:${story.slug}`));
      const props = starPropsBySlug.get(story.slug) || createStarProps(story, story.slug);
      primarySlotBySlug.set(story.slug, {
        slotId: -1,
        story,
        x: (0.06 + sRand() * 0.88) * SECTOR_SIZE,
        y: (0.06 + sRand() * 0.88) * SECTOR_SIZE,
        z: (0.06 + sRand() * 0.88) * SECTOR_SIZE,
        ...props,
      });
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
  // FILTERING & FINITE CONSTELLATIONS
  // =========================================================================
  function hasActiveFilter() {
    return Boolean(filter.genres.length > 0 || filter.venues.length > 0 || filter.author);
  }

  function storyMatchesFilterSpec(story, spec) {
    const specGenres = Array.isArray(spec.genres)
      ? spec.genres
      : spec.genre
        ? [spec.genre]
        : [];
    const specVenues = Array.isArray(spec.venues) ? spec.venues : [];
    const hasSpec = Boolean(specGenres.length > 0 || specVenues.length > 0 || spec.author);
    if (!hasSpec) return true;

    if (specGenres.length > 0) {
      const storyGenres = story.genreSlugs || [];
      const matchedAllGenres = specGenres.every((g) => storyGenres.includes(g));
      if (!matchedAllGenres) return false;
    }

    if (specVenues.length > 0) {
      const storyVenues = story.rejectedBySlugs || [];
      if (spec.venueMode === "any") {
        const matchedAny = specVenues.some((v) => storyVenues.includes(v));
        if (!matchedAny) return false;
      } else {
        const matchedAll = specVenues.every((v) => storyVenues.includes(v));
        if (!matchedAll) return false;
      }
    }

    if (spec.author && story.authorId !== spec.author) return false;
    return true;
  }

  function storyMatchesFilter(story) {
    return storyMatchesFilterSpec(story, filter);
  }

  function formatDisplayDateClient(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const day = d.getUTCDate();
    const suffix =
      day % 10 === 1 && day !== 11
        ? "st"
        : day % 10 === 2 && day !== 12
          ? "nd"
          : day % 10 === 3 && day !== 13
            ? "rd"
            : "th";
    const month = d.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
    return `${day}${suffix} ${month}, ${d.getUTCFullYear()}`;
  }

  function decodeCatalogPayload(payload) {
    if (!payload) return { stories: [], publicationNotes: {} };
    if (Array.isArray(payload)) return { stories: payload, publicationNotes: {} };

    if (payload.v === 2 && Array.isArray(payload.stories)) {
      const genresDict = Array.isArray(payload.genres) ? payload.genres : [];
      const venuesDict = Array.isArray(payload.venues) ? payload.venues : [];
      const authorsDict = Array.isArray(payload.authors) ? payload.authors : [];

      const decoded = payload.stories.map((tuple) => {
        const [slug, title, authorIdx, dateIso, wordCount, gIdxs, vIdxs] = tuple;
        const authorEntry = authorsDict[authorIdx] || ["", ""];
        const genres = [];
        const genreSlugs = [];
        for (const idx of gIdxs || []) {
          const entry = genresDict[idx];
          if (!entry) continue;
          genres.push(entry[0]);
          genreSlugs.push(entry[1]);
        }
        const rejectedBy = [];
        const rejectedBySlugs = [];
        for (const idx of vIdxs || []) {
          const entry = venuesDict[idx];
          if (!entry) continue;
          rejectedBy.push(entry[0]);
          rejectedBySlugs.push(entry[1]);
        }
        const wc = Number(wordCount) || 0;
        return {
          slug,
          url: `/story/${slug}/`,
          title,
          authorId: authorEntry[0] || "",
          authorName: authorEntry[1] || "",
          dateIso: dateIso || "",
          dateFormatted: "", // Computed lazily only when opening a story
          wordCount: wc,
          readMinutes: Math.max(1, Math.ceil(wc / 200)),
          genres,
          genreSlugs,
          rejectedBy,
          rejectedBySlugs,
        };
      });

      return {
        stories: decoded,
        publicationNotes: payload.publicationNotes || {},
      };
    }

    return {
      stories: payload.stories || [],
      publicationNotes: payload.publicationNotes || {},
    };
  }

  function refreshMatchingStoriesCache() {
    cachedMatchingStories = hasActiveFilter() ? stories.filter(storyMatchesFilter) : stories;
  }

  function getMatchingStories() {
    return cachedMatchingStories;
  }

  function buildFilterUrl() {
    const genreCount = filter.genres.length;
    const hasAuthor = Boolean(filter.author);
    const venueCount = filter.venues.length;

    if (genreCount === 0 && !hasAuthor && venueCount === 0) return "/";

    // Clean dedicated static constellation URLs for single-filter states
    if (genreCount === 1 && !hasAuthor && venueCount === 0) {
      return `/constellation/genre/${encodeURIComponent(filter.genres[0])}/`;
    }
    if (genreCount === 0 && !hasAuthor && venueCount === 1) {
      return `/constellation/rejected-by/${encodeURIComponent(filter.venues[0])}/`;
    }
    if (genreCount === 0 && hasAuthor && venueCount === 0) {
      return `/constellation/author/${encodeURIComponent(filter.author)}/`;
    }

    // Combined or multi-filter shareable URL
    const params = new URLSearchParams();
    if (genreCount > 0) params.set("genre", filter.genres.join(","));
    if (venueCount > 0) params.set("rejected-by", filter.venues.join(","));
    if (venueCount > 1 && filter.venueMode === "any") params.set("venue-mode", "any");
    if (hasAuthor) params.set("author", filter.author);
    return `/?${params.toString()}`;
  }

  function parseQueryParamsIntoFilter() {
    const params = new URLSearchParams(window.location.search);
    if (params.has("genre")) {
      const rawGenres = params.getAll("genre");
      const parsedGenres = rawGenres
        .flatMap((val) => val.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
      filter.genres = Array.from(new Set(parsedGenres));
    }
    if (params.has("rejected-by")) {
      const rawValues = params.getAll("rejected-by");
      const parsed = rawValues
        .flatMap((val) => val.split(","))
        .map((s) => s.trim())
        .filter(Boolean);
      filter.venues = Array.from(new Set(parsed));
    }
    if (params.get("venue-mode") === "any" && filter.venues.length > 1) {
      filter.venueMode = "any";
    } else if (params.get("venue-mode") === "all" || filter.venues.length < 2) {
      filter.venueMode = "all";
    }
    if (params.has("author")) filter.author = params.get("author") || "";
  }

  function resolveGenreDisplayName(slug) {
    const match = stories.find((s) => (s.genreSlugs || []).includes(slug));
    const idx = match ? match.genreSlugs.indexOf(slug) : -1;
    return idx >= 0 ? match.genres[idx] : slug;
  }

  function resolveVenueDisplayName(slug) {
    const match = stories.find((s) => (s.rejectedBySlugs || []).includes(slug));
    const idx = match ? match.rejectedBySlugs.indexOf(slug) : -1;
    return idx >= 0 ? match.rejectedBy[idx] : slug;
  }

  function resolveFilterLabel() {
    const parts = [];
    if (filter.genres.length > 0) {
      const names = filter.genres.map(resolveGenreDisplayName);
      parts.push(names.join(" + "));
    }
    if (filter.venues.length > 0) {
      const names = filter.venues.map(resolveVenueDisplayName);
      const joiner = filter.venueMode === "any" ? " OR " : " + ";
      parts.push(`Rejected by ${names.join(joiner)}`);
    }
    if (filter.author) {
      const match = stories.find((s) => s.authorId === filter.author);
      parts.push(match ? match.authorName : filter.author);
    }
    return parts.join(" · ");
  }

  function updateConstellationUI() {
    refreshMatchingStoriesCache();
    drawerDirty = true;

    if (!hasActiveFilter()) {
      constellationBanner.hidden = true;
      constellationsToggle.classList.remove("is-active");
    } else {
      const matches = getMatchingStories();
      constellationTitleEl.textContent = resolveFilterLabel();
      let countText = `${matches.length} ${matches.length === 1 ? "STAR" : "STARS"}`;
      if (matches.length === 0 && filter.venues.length > 1 && filter.venueMode === "all") {
        countText += " (TRY MATCH: ANY)";
      }
      constellationCountEl.textContent = countText;
      if (constellationNoteEl) {
        const venueNotes = filter.venues
          .map((slug) => publicationNotes[slug])
          .filter((entry) => entry && entry.note);
        if (venueNotes.length) {
          constellationNoteEl.textContent = venueNotes
            .map((entry) => (venueNotes.length > 1 ? `${entry.name}: ${entry.note}` : entry.note))
            .join(" · ");
          constellationNoteEl.hidden = false;
        } else {
          constellationNoteEl.textContent = "";
          constellationNoteEl.hidden = true;
        }
      }
      constellationBanner.hidden = false;
      constellationsToggle.classList.add("is-active");
    }

    if (venueMatchModeBtn) {
      venueMatchModeBtn.hidden = filter.venues.length < 2;
      venueMatchModeBtn.textContent = filter.venueMode === "any" ? "MATCH: ANY" : "MATCH: ALL";
      venueMatchModeBtn.classList.toggle("is-active", filter.venueMode === "any");
    }

    // Only render Constellation Scanner DOM chips when the drawer is actually open (saves CPU on page load!)
    if (!constellationsDrawer.hidden) {
      renderDrawerFilters();
    }
  }

  // Smoothly frame the finite constellation (all unique matching stars live once in sector 0,0,0)
  function focusConstellation() {
    const matching = getMatchingStories();
    if (!matching.length) return;

    let sumX = 0;
    let sumY = 0;
    let minZ = Infinity;
    let maxSpan = 0;

    const slots = matching
      .map((s) => primarySlotBySlug.get(s.slug))
      .filter(Boolean);
    if (!slots.length) return;

    for (const slot of slots) {
      sumX += slot.x;
      sumY += slot.y;
      if (slot.z < minZ) minZ = slot.z;
    }

    const avgX = sumX / slots.length;
    const avgY = sumY / slots.length;

    for (const slot of slots) {
      const dist = Math.hypot(slot.x - avgX, slot.y - avgY);
      if (dist > maxSpan) maxSpan = dist;
    }

    // Position camera behind the nearest matching star with enough pullback to see the constellation
    const pullback = Math.min(920, Math.max(420, maxSpan * 1.15 + 320));
    camera.target = {
      x: avgX,
      y: avgY,
      z: minZ - pullback,
    };
  }

  function applyFilter(nextFilter, { pushHistory = true, autoFocus = true } = {}) {
    filter.genres = Array.isArray(nextFilter.genres)
      ? Array.from(new Set(nextFilter.genres.filter(Boolean)))
      : nextFilter.genre
        ? [nextFilter.genre]
        : [];
    filter.venues = Array.isArray(nextFilter.venues)
      ? Array.from(new Set(nextFilter.venues.filter(Boolean)))
      : nextFilter.venue
        ? [nextFilter.venue]
        : [];
    if (filter.venues.length < 2) {
      filter.venueMode = "all";
    } else if (nextFilter.venueMode) {
      filter.venueMode = nextFilter.venueMode;
    }
    filter.author = nextFilter.author || "";

    updateConstellationUI();

    if (pushHistory && !activeStorySlug) {
      const url = buildFilterUrl();
      if (window.location.pathname + window.location.search !== url) {
        window.history.pushState(
          {
            filter: { ...filter, genres: [...filter.genres], venues: [...filter.venues] },
            storySlug: "",
          },
          "",
          url
        );
      }
    }

    if (autoFocus && hasActiveFilter()) {
      focusConstellation();
    }
  }

  // =========================================================================
  // POPULATE DYNAMIC FACETED CONSTELLATIONS DRAWER — O(N) SINGLE-PASS TALLYING
  // =========================================================================
  let catalogGenres = [];
  let catalogVenues = [];
  let catalogAuthors = [];
  let cachedVenueCounts = new Map();
  let cachedAuthorCounts = new Map();

  function buildFilterCatalogs() {
    const genreMap = new Map();
    const venueMap = new Map();
    const authorMap = new Map();

    for (const s of stories) {
      (s.genres || []).forEach((name, i) => {
        const slug = s.genreSlugs[i];
        if (slug && !genreMap.has(slug)) genreMap.set(slug, { name, slug });
      });
      (s.rejectedBy || []).forEach((name, i) => {
        const slug = s.rejectedBySlugs[i];
        if (slug && !venueMap.has(slug)) venueMap.set(slug, { name, slug });
      });
      if (s.authorId && !authorMap.has(s.authorId)) {
        authorMap.set(s.authorId, { name: s.authorName, id: s.authorId });
      }
    }

    catalogGenres = Array.from(genreMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    catalogVenues = Array.from(venueMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    catalogAuthors = Array.from(authorMap.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  function computeFacetCountsLinear() {
    const genreCounts = new Map();
    const venueCounts = new Map();
    const authorCounts = new Map();

    // 1. Current full-filter matches drive Genre counts and ALL-mode Venue counts in O(N)
    const matching = getMatchingStories();
    const matchingLen = matching.length;
    for (const s of matching) {
      for (const gSlug of s.genreSlugs || []) {
        genreCounts.set(gSlug, (genreCounts.get(gSlug) || 0) + 1);
      }
      if (!(filter.venueMode === "any" && filter.venues.length > 1)) {
        for (const vSlug of s.rejectedBySlugs || []) {
          venueCounts.set(vSlug, (venueCounts.get(vSlug) || 0) + 1);
        }
      }
    }

    // In ANY venue mode with 2+ venues, count venues compatible with active genres/author in one O(N) pass
    if (filter.venueMode === "any" && filter.venues.length > 1) {
      for (const s of stories) {
        if (
          !storyMatchesFilterSpec(s, {
            genres: filter.genres,
            venues: [],
            venueMode: "all",
            author: filter.author,
          })
        ) {
          continue;
        }
        for (const vSlug of s.rejectedBySlugs || []) {
          venueCounts.set(vSlug, (venueCounts.get(vSlug) || 0) + 1);
        }
      }
    }

    // 2. Author counts: tally over stories matching active genres + venues in one O(N) pass
    const authorPool =
      filter.author
        ? matching
        : filter.genres.length > 0 || filter.venues.length > 0
          ? stories.filter((s) =>
              storyMatchesFilterSpec(s, {
                genres: filter.genres,
                venues: filter.venues,
                venueMode: filter.venueMode,
                author: "",
              })
            )
          : stories;

    for (const s of authorPool) {
      if (s.authorId) {
        authorCounts.set(s.authorId, (authorCounts.get(s.authorId) || 0) + 1);
      }
    }

    return { genreCounts, venueCounts, authorCounts, matchingLen };
  }

  function renderDrawerVenues() {
    if (!venueFilterList) return;
    const q = venueFilterSearch ? venueFilterSearch.value.trim().toLowerCase() : "";
    const activeSet = new Set(filter.venues);

    const compatible = [];
    for (const item of catalogVenues) {
      if (q && !item.name.toLowerCase().includes(q)) continue;
      const isSelected = activeSet.has(item.slug);
      const count = cachedVenueCounts.get(item.slug) || 0;
      if (count > 0 || isSelected) {
        compatible.push({ ...item, count, isSelected });
      }
    }

    compatible.sort(
      (a, b) =>
        Number(b.isSelected) - Number(a.isSelected) ||
        b.count - a.count ||
        a.name.localeCompare(b.name)
    );

    venueFilterList.replaceChildren();
    if (!compatible.length) {
      const empty = document.createElement("span");
      empty.className = "form-hint";
      empty.textContent = "No matching publications.";
      venueFilterList.appendChild(empty);
      return;
    }

    const visible = compatible.slice(0, MAX_DRAWER_CHIPS);
    visible.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-chip tag-chip--venue";
      if (item.isSelected) btn.classList.add("is-active");
      btn.dataset.chipVenue = item.slug;
      btn.innerHTML = `${escapeHtml(item.name)} <span class="chip-count">${item.count}</span>`;
      btn.addEventListener("click", () => {
        const exists = filter.venues.includes(item.slug);
        const nextVenues = exists
          ? filter.venues.filter((v) => v !== item.slug)
          : [...filter.venues, item.slug];
        applyFilter({ ...filter, venues: nextVenues });
      });
      venueFilterList.appendChild(btn);
    });

    if (compatible.length > MAX_DRAWER_CHIPS) {
      const hint = document.createElement("span");
      hint.className = "form-hint";
      hint.textContent = `Showing top ${MAX_DRAWER_CHIPS} of ${compatible.length} journals — type above to filter.`;
      venueFilterList.appendChild(hint);
    }
  }

  function renderDrawerAuthors() {
    if (!authorFilterList) return;
    const q = authorFilterSearch ? authorFilterSearch.value.trim().toLowerCase() : "";

    const compatible = [];
    for (const item of catalogAuthors) {
      const isSelected = filter.author === item.id;
      if (filter.author && !isSelected) continue;
      if (q && !isSelected && !item.name.toLowerCase().includes(q)) continue;
      const count = cachedAuthorCounts.get(item.id) || 0;
      if (count > 0 || isSelected) {
        compatible.push({ ...item, count, isSelected });
      }
    }

    compatible.sort(
      (a, b) =>
        Number(b.isSelected) - Number(a.isSelected) ||
        b.count - a.count ||
        a.name.localeCompare(b.name)
    );

    authorFilterList.replaceChildren();
    if (!compatible.length) {
      const empty = document.createElement("span");
      empty.className = "form-hint";
      empty.textContent = "No matching authors.";
      authorFilterList.appendChild(empty);
      return;
    }

    const visible = compatible.slice(0, MAX_DRAWER_CHIPS);
    visible.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-chip";
      if (item.isSelected) btn.classList.add("is-active");
      btn.dataset.chipAuthor = item.id;
      btn.innerHTML = `${escapeHtml(item.name)} <span class="chip-count">${item.count}</span>`;
      btn.addEventListener("click", () => {
        const nextAuthor = filter.author === item.id ? "" : item.id;
        applyFilter({ ...filter, author: nextAuthor });
      });
      authorFilterList.appendChild(btn);
    });

    if (compatible.length > MAX_DRAWER_CHIPS) {
      const hint = document.createElement("span");
      hint.className = "form-hint";
      hint.textContent = `Showing top ${MAX_DRAWER_CHIPS} of ${compatible.length} authors — type above to filter.`;
      authorFilterList.appendChild(hint);
    }
  }

  function renderDrawerFilters() {
    if (!genreFilterList || !authorFilterList) return;
    drawerDirty = false;

    const { genreCounts, venueCounts, authorCounts } = computeFacetCountsLinear();
    cachedVenueCounts = venueCounts;
    cachedAuthorCounts = authorCounts;

    // 1. Compatible Genres (O(N) via genreCounts map)
    genreFilterList.replaceChildren();
    const activeGenreSet = new Set(filter.genres);
    const compatibleGenres = [];
    for (const item of catalogGenres) {
      const isSelected = activeGenreSet.has(item.slug);
      const count = genreCounts.get(item.slug) || 0;
      if (count > 0 || isSelected) {
        compatibleGenres.push({ ...item, count, isSelected });
      }
    }

    if (!compatibleGenres.length) {
      const empty = document.createElement("span");
      empty.className = "form-hint";
      empty.textContent = "No matching genres.";
      genreFilterList.appendChild(empty);
    } else {
      compatibleGenres.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "tag-chip tag-chip--genre";
        if (item.isSelected) btn.classList.add("is-active");
        btn.dataset.chipGenre = item.slug;
        btn.innerHTML = `${escapeHtml(item.name)} <span class="chip-count">${item.count}</span>`;
        btn.addEventListener("click", () => {
          const exists = filter.genres.includes(item.slug);
          const nextGenres = exists
            ? filter.genres.filter((g) => g !== item.slug)
            : [...filter.genres, item.slug];
          applyFilter({ ...filter, genres: nextGenres });
        });
        genreFilterList.appendChild(btn);
      });
    }

    // 2. Compatible Venues & Authors
    renderDrawerVenues();
    renderDrawerAuthors();
  }

  function populateDrawerFilters() {
    buildFilterCatalogs();
    if (!drawerListenersWired) {
      drawerListenersWired = true;
      if (venueFilterSearch) {
        venueFilterSearch.addEventListener("input", () => renderDrawerVenues());
      }
      if (authorFilterSearch) {
        authorFilterSearch.addEventListener("input", () => renderDrawerAuthors());
      }
      if (venueMatchModeBtn) {
        venueMatchModeBtn.addEventListener("click", () => {
          const nextMode = filter.venueMode === "all" ? "any" : "all";
          applyFilter({ ...filter, venueMode: nextMode });
        });
      }
    }
    updateConstellationUI();
  }

  // =========================================================================
  // LATEST STORIES SIDE DRAWER
  // =========================================================================
  function closeConstellationsDrawer() {
    if (!constellationsDrawer) return;
    constellationsDrawer.hidden = true;
    if (constellationsToggle) constellationsToggle.setAttribute("aria-expanded", "false");
  }

  function closeLatestStoriesDrawer() {
    if (!latestStoriesDrawer) return;
    latestStoriesDrawer.hidden = true;
    if (latestStoriesToggle) {
      latestStoriesToggle.setAttribute("aria-expanded", "false");
      latestStoriesToggle.classList.remove("is-active");
    }
  }

  function trimSingleRowPublications(container) {
    if (!container) return;
    container.querySelectorAll(".archive-card-rejections").forEach((row) => {
      const chips = Array.from(row.querySelectorAll(".tag-chip--venue"));
      if (!chips.length) return;
      const oldMore = row.querySelector(".rejections-more");
      if (oldMore) oldMore.remove();
      chips.forEach((c) => {
        c.hidden = false;
        c.classList.remove("is-truncated");
      });

      const maxW = row.clientWidth;
      if (maxW <= 0) return;

      const last = chips[chips.length - 1];
      if (last.offsetLeft + last.offsetWidth <= maxW) return;

      const more = document.createElement("span");
      more.className = "rejections-more";
      more.textContent = `+${chips.length}`;
      row.appendChild(more);
      const moreReserve = more.offsetWidth + 6;

      let fitCount = 0;
      for (let i = 0; i < chips.length; i++) {
        if (chips[i].offsetLeft + chips[i].offsetWidth + moreReserve <= maxW) {
          fitCount = i + 1;
        } else {
          break;
        }
      }

      if (fitCount === 0) {
        fitCount = 1;
        chips[0].classList.add("is-truncated");
      }

      const hiddenNames = [];
      for (let j = fitCount; j < chips.length; j++) {
        chips[j].hidden = true;
        hiddenNames.push(chips[j].textContent || "");
      }

      if (hiddenNames.length > 0) {
        more.textContent = `+${hiddenNames.length}`;
        more.title = hiddenNames.join(", ");
      } else {
        more.remove();
      }
    });
  }

  function renderLatestStoriesDrawer() {
    if (!latestStoriesList) return;
    latestStoriesDirty = false;
    latestStoriesList.replaceChildren();

    const total = stories.length;
    if (!total) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.textContent = "No stories have been published yet.";
      latestStoriesList.appendChild(empty);
      if (latestStoriesPagination) latestStoriesPagination.hidden = true;
      return;
    }

    const totalPages = Math.max(1, Math.ceil(total / LATEST_STORIES_PAGE_SIZE));
    latestStoriesPage = Math.max(1, Math.min(latestStoriesPage, totalPages));
    const startIdx = (latestStoriesPage - 1) * LATEST_STORIES_PAGE_SIZE;
    const pageStories = stories.slice(startIdx, startIdx + LATEST_STORIES_PAGE_SIZE);

    const frag = document.createDocumentFragment();
    for (const story of pageStories) {
      const card = document.createElement("article");
      card.className = "archive-card";

      const titleEl = document.createElement("h3");
      titleEl.className = "archive-card-title";
      const titleLink = document.createElement("a");
      titleLink.href = story.url;
      titleLink.textContent = story.title;
      titleLink.addEventListener("pointerenter", () => prefetchSingleStory(story.slug));
      titleLink.addEventListener("pointerdown", () => prefetchSingleStory(story.slug));
      titleLink.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        closeLatestStoriesDrawer();
        openStoryOverlay(story);
      });
      titleEl.appendChild(titleLink);
      card.appendChild(titleEl);

      const metaEl = document.createElement("div");
      metaEl.className = "archive-card-meta";
      const authorBtn = document.createElement("button");
      authorBtn.type = "button";
      authorBtn.className = "meta-author-link";
      authorBtn.textContent = story.authorName;
      authorBtn.addEventListener("click", () => {
        closeLatestStoriesDrawer();
        applyFilter({ genres: [], venues: [], author: story.authorId });
      });
      metaEl.appendChild(authorBtn);

      const dateFormatted = story.dateFormatted || formatDisplayDateClient(story.dateIso);
      if (dateFormatted) {
        story.dateFormatted = dateFormatted;
        const dot1 = document.createElement("span");
        dot1.textContent = "·";
        const timeEl = document.createElement("time");
        timeEl.dateTime = story.dateIso || "";
        timeEl.textContent = dateFormatted;
        metaEl.appendChild(dot1);
        metaEl.appendChild(timeEl);
      }

      const dot2 = document.createElement("span");
      dot2.textContent = "·";
      const wordsEl = document.createElement("span");
      wordsEl.textContent = `${story.wordCount} words (${story.readMinutes}-min read)`;
      metaEl.appendChild(dot2);
      metaEl.appendChild(wordsEl);
      card.appendChild(metaEl);

      if (story.genres && story.genres.length) {
        const tagsEl = document.createElement("div");
        tagsEl.className = "archive-card-tags";
        story.genres.forEach((genre, i) => {
          const gSlug = story.genreSlugs[i];
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "tag-chip tag-chip--genre";
          btn.textContent = genre;
          btn.addEventListener("click", () => {
            closeLatestStoriesDrawer();
            applyFilter({ genres: [gSlug], venues: [], author: "" });
          });
          tagsEl.appendChild(btn);
        });
        card.appendChild(tagsEl);
      }

      if (story.rejectedBy && story.rejectedBy.length) {
        const rejEl = document.createElement("div");
        rejEl.className = "archive-card-rejections";
        const label = document.createElement("span");
        label.className = "rejections-label";
        label.textContent = "REJECTED BY:";
        rejEl.appendChild(label);

        story.rejectedBy.forEach((venue, i) => {
          const vSlug = story.rejectedBySlugs[i];
          const noteEntry = publicationNotes[vSlug];
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "tag-chip tag-chip--venue";
          if (noteEntry && noteEntry.note) {
            btn.title = noteEntry.note;
            btn.textContent = `${venue} ⓘ`;
          } else {
            btn.textContent = venue;
          }
          btn.addEventListener("click", () => {
            closeLatestStoriesDrawer();
            applyFilter({ genres: [], venues: [vSlug], author: "" });
          });
          rejEl.appendChild(btn);
        });
        card.appendChild(rejEl);
      }

      frag.appendChild(card);
    }

    latestStoriesList.appendChild(frag);

    if (latestStoriesPagination) {
      if (totalPages > 1) {
        latestStoriesPagination.hidden = false;
        if (latestStoriesPageInfo) {
          latestStoriesPageInfo.textContent = `PAGE ${latestStoriesPage} OF ${totalPages}`;
        }
        if (latestStoriesPrev) latestStoriesPrev.disabled = latestStoriesPage <= 1;
        if (latestStoriesNext) latestStoriesNext.disabled = latestStoriesPage >= totalPages;
      } else {
        latestStoriesPagination.hidden = true;
      }
    }

    trimSingleRowPublications(latestStoriesList);
    window.requestAnimationFrame(() => trimSingleRowPublications(latestStoriesList));
  }

  // =========================================================================
  // CONFIGURABLE STARFIELD NOTICE
  // =========================================================================
  function getNoticeStorageKey() {
    const hash = starfieldNotice && starfieldNotice.dataset.noticeHash;
    return hash ? `${NOTICE_STORAGE_PREFIX}${hash}` : "";
  }

  function isStarfieldNoticeDismissed() {
    const key = getNoticeStorageKey();
    if (!key) return true;
    try {
      return window.localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }

  function dismissStarfieldNotice() {
    if (!starfieldNotice) return;
    starfieldNotice.hidden = true;
    const key = getNoticeStorageKey();
    if (!key) return;
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // Ignore storage errors in private browsing
    }
  }

  function syncStarfieldNoticeVisibility() {
    if (!starfieldNotice) return;
    starfieldNotice.hidden = isStarfieldNoticeDismissed() || isAnyModalOpen();
  }

  if (starfieldNoticeCloseBtn) {
    starfieldNoticeCloseBtn.addEventListener("click", dismissStarfieldNotice);
  }

  // Dismiss notice when navigating away from the starfield to the submissions portal
  app.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (!link) return;
    try {
      const dest = new URL(link.getAttribute("href"), window.location.origin);
      if (dest.origin === window.location.origin && /^\/submit(?:\/|$)/.test(dest.pathname)) {
        dismissStarfieldNotice();
      }
    } catch {
      // Ignore malformed href
    }
  });

  window.addEventListener("pageshow", () => {
    syncStarfieldNoticeVisibility();
  });

  // =========================================================================
  // WELCOME MODAL
  // =========================================================================
  function openWelcomeModal() {
    if (!welcomeOverlay) return;
    welcomeOverlay.hidden = false;
    syncStarfieldNoticeVisibility();
  }

  function closeWelcomeModal() {
    if (!welcomeOverlay) return;
    welcomeOverlay.hidden = true;
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, "1");
    } catch {
      // Ignore storage errors in private browsing
    }
    syncStarfieldNoticeVisibility();
    ensureRenderLoopRunning({ paintOnce: true });
  }

  if (welcomeOverlay) {
    welcomeOverlay.addEventListener("click", (event) => {
      if (event.target === welcomeOverlay) closeWelcomeModal();
    });
  }
  if (welcomeCloseBtn) welcomeCloseBtn.addEventListener("click", closeWelcomeModal);
  if (welcomeEnterBtn) welcomeEnterBtn.addEventListener("click", closeWelcomeModal);
  if (welcomeOpenBtn) welcomeOpenBtn.addEventListener("click", openWelcomeModal);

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

  function resetOverlayScroll() {
    overlayScroll.scrollTop = 0;
    overlayProgress.style.width = "0%";
    window.requestAnimationFrame(() => {
      overlayScroll.scrollTop = 0;
      overlayProgress.style.width = "0%";
    });
  }

  function renderAuthorBioFooter(story) {
    overlayFooter.replaceChildren();
    const safeWebsite =
      story.authorWebsite && /^https?:\/\//i.test(story.authorWebsite) ? story.authorWebsite : "";

    if (!story.authorBioHtml && !safeWebsite) return;

    const bioWrap = document.createElement("div");
    bioWrap.className = "story-author-bio";

    const bioLabel = document.createElement("div");
    bioLabel.className = "author-bio-label";
    bioLabel.textContent = "ABOUT THE AUTHOR";
    bioWrap.appendChild(bioLabel);

    if (story.authorBioHtml) {
      const bioContent = document.createElement("div");
      bioContent.innerHTML = story.authorBioHtml;
      bioWrap.appendChild(bioContent);
    }

    const actionRow = document.createElement("div");
    actionRow.style.display = "flex";
    actionRow.style.flexWrap = "wrap";
    actionRow.style.gap = "8px";
    actionRow.style.alignItems = "center";

    const bioBtn = document.createElement("button");
    bioBtn.type = "button";
    bioBtn.className = "hud-btn hud-btn--small";
    bioBtn.textContent = "VIEW AUTHOR CONSTELLATION ✦";
    bioBtn.addEventListener("click", () => {
      closeStoryOverlay({ pushHistory: false });
      applyFilter({ genres: [], venues: [], author: story.authorId });
    });
    actionRow.appendChild(bioBtn);

    if (safeWebsite) {
      const siteLink = document.createElement("a");
      siteLink.href = safeWebsite;
      siteLink.className = "hud-btn hud-btn--small";
      siteLink.target = "_blank";
      siteLink.rel = "noopener noreferrer";
      siteLink.textContent = "AUTHOR SITE ↗";
      actionRow.appendChild(siteLink);
    }

    bioWrap.appendChild(actionRow);
    overlayFooter.appendChild(bioWrap);
  }

  function isSaveDataEnabled() {
    try {
      return Boolean(navigator.connection && navigator.connection.saveData);
    } catch {
      return false;
    }
  }

  function loadStoryDetail(slug) {
    if (storyDetailCache.has(slug)) {
      return Promise.resolve(storyDetailCache.get(slug));
    }
    if (inFlightStoryPromises.has(slug)) {
      return inFlightStoryPromises.get(slug);
    }

    const promise = fetch(`/api/stories/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (res.status === 410) {
          throw new Error("This story has been delisted from the Class-M archive.");
        }
        if (!res.ok) {
          throw new Error(`Could not load story (HTTP ${res.status}).`);
        }
        const detail = await res.json();
        storyDetailCache.set(slug, detail);
        return detail;
      })
      .finally(() => {
        if (inFlightStoryPromises.get(slug) === promise) {
          inFlightStoryPromises.delete(slug);
        }
      });

    inFlightStoryPromises.set(slug, promise);
    return promise;
  }

  function prefetchSingleStory(slug) {
    if (!slug || storyDetailCache.has(slug) || inFlightStoryPromises.has(slug)) return;
    loadStoryDetail(slug).catch(() => {});
  }

  function prefetchStoryBatch(slugs) {
    const needed = slugs.filter(
      (slug) => slug && !storyDetailCache.has(slug) && !inFlightStoryPromises.has(slug)
    );
    if (!needed.length) return;

    const sorted = needed.slice(0, VIEWPORT_PREFETCH_BATCH_SIZE).sort();

    const batchPromise = fetch(
      `/api/stories/batch?slugs=${sorted.map(encodeURIComponent).join(",")}`
    )
      .then((res) => (res.ok ? res.json() : { stories: {} }))
      .then((payload) => {
        const map = (payload && payload.stories) || {};
        for (const [slug, detail] of Object.entries(map)) {
          storyDetailCache.set(slug, detail);
        }
        return map;
      })
      .catch(() => ({}));

    for (const slug of sorted) {
      const slugPromise = batchPromise
        .then((map) => {
          if (map[slug]) return map[slug];
          // Fall back to single fetch if batch missed it (e.g. transient error)
          return fetch(`/api/stories/${encodeURIComponent(slug)}`).then(async (res) => {
            if (res.status === 410) {
              throw new Error("This story has been delisted from the Class-M archive.");
            }
            if (!res.ok) throw new Error(`Could not load story (HTTP ${res.status}).`);
            const detail = await res.json();
            storyDetailCache.set(slug, detail);
            return detail;
          });
        })
        .finally(() => {
          if (inFlightStoryPromises.get(slug) === slugPromise) {
            inFlightStoryPromises.delete(slug);
          }
        });

      inFlightStoryPromises.set(slug, slugPromise);
    }
  }

  function runViewportPrefetch() {
    if (isSaveDataEnabled() || initialBatchPrefetched) return;
    if (!lastRenderedStars.length) return;
    initialBatchPrefetched = true;

    // Prefetch ONLY the deterministic initial landing stars once so every visitor
    // requests the exact same sorted `?slugs=...` URL and hits Cloudflare Edge Cache.
    const nearest = lastRenderedStars.slice().sort((a, b) => a.dz - b.dz);
    const toFetch = [];
    const seen = new Set();

    for (const star of nearest) {
      const slug = star.slot && star.slot.story && star.slot.story.slug;
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      if (storyDetailCache.has(slug) || inFlightStoryPromises.has(slug)) continue;
      toFetch.push(slug);
      if (toFetch.length >= VIEWPORT_PREFETCH_BATCH_SIZE) break;
    }

    if (toFetch.length) {
      prefetchStoryBatch(toFetch);
    }
  }

  function scheduleViewportPrefetch(delayMs = 250) {
    if (isSaveDataEnabled() || initialBatchPrefetched) return;
    if (viewportPrefetchTimer) window.clearTimeout(viewportPrefetchTimer);
    viewportPrefetchTimer = window.setTimeout(() => {
      viewportPrefetchTimer = null;
      runViewportPrefetch();
    }, delayMs);
  }

  function getNextStoryFor(slug) {
    const pool = getMatchingStories();
    const list = pool.length ? pool : stories;
    if (list.length < 2) return null;
    const idx = list.findIndex((s) => s.slug === slug);
    return list[(idx + 1) % list.length] || null;
  }

  function openStoryOverlay(story, { pushHistory = true, dismissNotice = true } = {}) {
    if (!story) return;
    activeStorySlug = story.slug;

    if (dismissNotice) {
      dismissStarfieldNotice();
    } else if (starfieldNotice) {
      starfieldNotice.hidden = true;
    }

    overlayStarId.textContent = `CLASS-M // ${(story.title || "SIGNAL").toUpperCase()}`;
    overlayTitle.textContent = story.title;

    overlayMeta.replaceChildren();
    const authorBtn = document.createElement("button");
    authorBtn.type = "button";
    authorBtn.className = "meta-author-link";
    authorBtn.textContent = story.authorName;
    authorBtn.addEventListener("click", () => {
      closeStoryOverlay({ pushHistory: false });
      applyFilter({ genres: [], venues: [], author: story.authorId });
    });
    overlayMeta.appendChild(authorBtn);

    const dateFormatted = story.dateFormatted || formatDisplayDateClient(story.dateIso);
    if (dateFormatted) {
      story.dateFormatted = dateFormatted;
      overlayMeta.appendChild(document.createTextNode(" · "));
      const time = document.createElement("time");
      time.dateTime = story.dateIso || "";
      time.textContent = dateFormatted;
      overlayMeta.appendChild(time);
    }

    overlayMeta.appendChild(
      document.createTextNode(` · ${story.wordCount} words (${story.readMinutes}-min read)`)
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
        applyFilter({ genres: [slug], venues: [], author: "" });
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
      const noteEntry = publicationNotes[slug];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tag-chip tag-chip--venue";
      if (noteEntry && noteEntry.note) {
        btn.title = noteEntry.note;
        btn.textContent = `${venue} ⓘ`;
      } else {
        btn.textContent = venue;
      }
      btn.addEventListener("click", () => {
        closeStoryOverlay({ pushHistory: false });
        applyFilter({ genres: [], venues: [slug], author: "" });
      });
      overlayRejections.appendChild(btn);
    });

    // Render cached or SSR story body immediately; otherwise lazy-load from /api/stories/:slug
    const cached = storyDetailCache.get(story.slug);
    const alreadyServerRendered =
      overlayContent.dataset.renderedSlug === story.slug && overlayContent.innerHTML.trim().length > 0;

    if (cached) {
      overlayContent.dataset.renderedSlug = story.slug;
      overlayContent.innerHTML = cached.html || "";
      renderAuthorBioFooter(cached);
    } else if (alreadyServerRendered) {
      // Preserve server-rendered HTML on direct /story/<slug>/ load without flicker,
      // and warm the cache in the background for later navigation.
      loadStoryDetail(story.slug).catch(() => {});
    } else {
      overlayContent.dataset.renderedSlug = "";
      overlayContent.innerHTML = `<p class="form-hint" style="padding: 16px 0;">Receiving transmission…</p>`;
      overlayFooter.replaceChildren();

      const targetSlug = story.slug;
      loadStoryDetail(targetSlug)
        .then((detail) => {
          if (activeStorySlug !== targetSlug || overlay.hidden) return;
          overlayContent.dataset.renderedSlug = targetSlug;
          overlayContent.innerHTML = detail.html || "";
          renderAuthorBioFooter(detail);
        })
        .catch((err) => {
          if (activeStorySlug !== targetSlug || overlay.hidden) return;
          overlayContent.innerHTML = `<p class="form-hint">${escapeHtml(err.message || "Could not load story.")}</p>`;
        });
    }

    const wasHidden = overlay.hidden;
    if (wasHidden) {
      overlayProgress.style.transition = "none";
      overlayProgress.style.width = "0%";
    }

    // Unhide BEFORE resetting scrollTop so layout exists and browser honors scrollTop = 0
    overlay.hidden = false;
    if (wasHidden) {
      void overlayProgress.offsetWidth;
      overlayProgress.style.transition = "";
    }
    resetOverlayScroll();

    if (pushHistory && window.location.pathname !== story.url) {
      window.history.pushState(
        {
          storySlug: story.slug,
          filter: { ...filter, genres: [...filter.genres], venues: [...filter.venues] },
        },
        "",
        story.url
      );
    }

    // Quietly prefetch the next star so "ANOTHER STORY →" opens instantaneously
    const nextStory = getNextStoryFor(story.slug);
    if (nextStory && nextStory.slug !== story.slug) {
      prefetchSingleStory(nextStory.slug);
    }
  }

  function closeStoryOverlay({ pushHistory = true } = {}) {
    activeStorySlug = "";
    overlay.hidden = true;
    overlayScroll.scrollTop = 0;
    overlayProgress.style.width = "0%";
    syncStarfieldNoticeVisibility();
    if (pushHistory) {
      const returnUrl = buildFilterUrl();
      if (window.location.pathname + window.location.search !== returnUrl) {
        window.history.pushState(
          {
            storySlug: "",
            filter: { ...filter, genres: [...filter.genres], venues: [...filter.venues] },
          },
          "",
          returnUrl
        );
      }
    }
    ensureCatalogLoaded().then(() => ensureRenderLoopRunning());
  }

  // Wire up any server-rendered buttons inside initial story overlay
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      closeStoryOverlay();
      return;
    }
    const genreBtn = event.target.closest("[data-filter-genre]");
    if (genreBtn) {
      const slug = genreBtn.dataset.filterGenre;
      closeStoryOverlay({ pushHistory: false });
      ensureCatalogLoaded().then(() => applyFilter({ genres: [slug], venues: [], author: "" }));
      return;
    }
    const venueBtn = event.target.closest("[data-filter-venue]");
    if (venueBtn) {
      const slug = venueBtn.dataset.filterVenue;
      closeStoryOverlay({ pushHistory: false });
      ensureCatalogLoaded().then(() => applyFilter({ genres: [], venues: [slug], author: "" }));
      return;
    }
    const authorBtn = event.target.closest("[data-filter-author]");
    if (authorBtn) {
      const authorId = authorBtn.dataset.filterAuthor;
      closeStoryOverlay({ pushHistory: false });
      ensureCatalogLoaded().then(() => applyFilter({ genres: [], venues: [], author: authorId }));
    }
  });

  overlayCloseBtn.addEventListener("click", () => closeStoryOverlay());

  overlayScroll.addEventListener("scroll", () => {
    if (overlay.hidden) return;
    const maxScroll = overlayScroll.scrollHeight - overlayScroll.clientHeight;
    const pct = maxScroll > 0 ? Math.min(100, (overlayScroll.scrollTop / maxScroll) * 100) : 0;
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
  if (constellationRecenterBtn) {
    constellationRecenterBtn.addEventListener("click", () => focusConstellation());
  }

  overlayNextBtn.addEventListener("click", async () => {
    await ensureCatalogLoaded();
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

    // Cap MST lines to the 80 nearest visible stars so huge constellations stay at 60 FPS
    const nodes = matchingProjected.slice().sort((a, b) => a.dz - b.dz).slice(0, 80);

    // Prim's Minimum Spanning Tree in 3D space -> clean finite constellation skeleton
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
      edges.push([nodes[bestU], nodes[bestV]]);
    }

    ctx.save();
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 5]);
    for (const [a, b] of edges) {
      const alpha = Math.min(a.depthAlpha, b.depthAlpha) * 0.68;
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
    const dimFactor = isFilteredActive && !matched ? 0.14 : 1;
    const alpha = depthAlpha * dimFactor;
    if (alpha < 0.02) return;

    const pulse = 1 + Math.sin(time * 0.002 + slot.phase) * 0.08;
    const r = radius * pulse * (isHovered ? 1.25 : 1);

    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);

    // Subtle red-dwarf radial halo
    if (r > 1.3 && (!isFilteredActive || matched)) {
      const glowR = r * (matched && isFilteredActive ? 4.6 : 3.2);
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

    // Hover Asteroids target reticle + callout label
    if (isHovered) {
      const box = Math.max(15, r * 3.1);
      const corner = 5;
      ctx.strokeStyle = "#ff9a62";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(sx - box, sy - box + corner);
      ctx.lineTo(sx - box, sy - box);
      ctx.lineTo(sx - box + corner, sy - box);
      ctx.moveTo(sx + box - corner, sy - box);
      ctx.lineTo(sx + box, sy - box);
      ctx.lineTo(sx + box, sy - box + corner);
      ctx.moveTo(sx + box, sy + box - corner);
      ctx.lineTo(sx + box, sy + box);
      ctx.lineTo(sx + box - corner, sy + box);
      ctx.moveTo(sx - box + corner, sy + box);
      ctx.lineTo(sx - box, sy + box);
      ctx.lineTo(sx - box, sy + box - corner);
      ctx.stroke();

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
    const activeTag = document.activeElement ? document.activeElement.tagName : "";
    const typing = activeTag === "INPUT" || activeTag === "TEXTAREA" || isAnyModalOpen();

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
      camera.x += (camera.target.x - camera.x) * 0.085;
      camera.y += (camera.target.y - camera.y) * 0.085;
      camera.z += (camera.target.z - camera.z) * 0.085;
      if (
        Math.abs(camera.target.x - camera.x) < 2 &&
        Math.abs(camera.target.y - camera.y) < 2 &&
        Math.abs(camera.target.z - camera.z) < 2
      ) {
        camera.target = null;
      }
    } else {
      // Hold camera steady when viewing a finite constellation so it doesn't drift past you
      const idleDrift = hasActiveFilter() ? 0 : isAnyModalOpen() ? 0.25 : 0.14;
      camera.x += camera.vx;
      camera.y += camera.vy;
      camera.z += camera.vz + idleDrift;
      camera.vx *= 0.91;
      camera.vy *= 0.91;
      camera.vz *= 0.90;
    }
  }

  function projectStarInstance(slot, wx, wy, wz, matched, cx, cy, maxZLimit) {
    const dz = wz - camera.z;
    if (dz < MIN_Z || dz > maxZLimit) return null;

    const dx = wx - camera.x;
    const dy = wy - camera.y;
    const scale = FOCAL_LENGTH / dz;
    const sx = cx + dx * scale;
    const sy = cy + dy * scale;

    if (sx < -80 || sx > width + 80 || sy < -80 || sy > height + 80) return null;

    const radius = Math.max(1.2, slot.baseRadius * scale);
    const farFade = Math.max(0, Math.min(1, (maxZLimit - dz) / 550));
    const nearFade = Math.max(0, Math.min(1, (dz - MIN_Z) / 90));
    const depthAlpha = farFade * nearFade;

    return {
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

    // 2. Project stars
    const baseSX = Math.floor(camera.x / SECTOR_SIZE);
    const baseSY = Math.floor(camera.y / SECTOR_SIZE);
    const baseSZ = Math.floor(camera.z / SECTOR_SIZE);

    const projected = [];
    const matchingProjected = [];
    const filterActive = hasActiveFilter();

    const useHashedCatalog = stories.length > sectorSlots.length;

    if (!filterActive) {
      // Unfiltered mode: infinite repeating 3D starfield
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let oz = 0; oz <= 2; oz++) {
            const sxIdx = baseSX + ox;
            const syIdx = baseSY + oy;
            const szIdx = baseSZ + oz;

            for (const slot of sectorSlots) {
              let effectiveSlot = slot;
              if (useHashedCatalog) {
                const story = stories[hashSectorSlot(sxIdx, syIdx, szIdx, slot.slotId) % stories.length];
                const props = starPropsBySlug.get(story.slug) || slot;
                effectiveSlot = { ...slot, ...props, story };
              }
              const wx = sxIdx * SECTOR_SIZE + slot.x;
              const wy = syIdx * SECTOR_SIZE + slot.y;
              const wz = szIdx * SECTOR_SIZE + slot.z;
              const item = projectStarInstance(effectiveSlot, wx, wy, wz, true, cx, cy, MAX_Z);
              if (item) projected.push(item);
            }
          }
        }
      }
    } else {
      // Filtered Constellation mode:
      // A) Non-matching stars stay dimmed in the infinite background sky
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let oz = 0; oz <= 2; oz++) {
            const sxIdx = baseSX + ox;
            const syIdx = baseSY + oy;
            const szIdx = baseSZ + oz;

            for (const slot of sectorSlots) {
              let effectiveSlot = slot;
              if (useHashedCatalog) {
                const story = stories[hashSectorSlot(sxIdx, syIdx, szIdx, slot.slotId) % stories.length];
                const props = starPropsBySlug.get(story.slug) || slot;
                effectiveSlot = { ...slot, ...props, story };
              }
              if (storyMatchesFilter(effectiveSlot.story)) continue; // Never duplicate matching stars!
              const wx = sxIdx * SECTOR_SIZE + slot.x;
              const wy = syIdx * SECTOR_SIZE + slot.y;
              const wz = szIdx * SECTOR_SIZE + slot.z;
              const item = projectStarInstance(effectiveSlot, wx, wy, wz, false, cx, cy, MAX_Z);
              if (item) projected.push(item);
            }
          }
        }
      }

      // B) Matching stories appear EXACTLY ONCE at their single canonical 3D star coordinates
      const matchingStories = getMatchingStories();
      const constellationMaxZ = MAX_Z * 1.65;
      for (const story of matchingStories) {
        const slot = primarySlotBySlug.get(story.slug);
        if (!slot) continue;
        const item = projectStarInstance(
          slot,
          slot.x,
          slot.y,
          slot.z,
          true,
          cx,
          cy,
          constellationMaxZ
        );
        if (item) {
          projected.push(item);
          matchingProjected.push(item);
        }
      }
    }

    // Draw far-to-near (painter's algorithm)
    projected.sort((a, b) => b.dz - a.dz);

    // Constellation vector lines behind matching stars
    if (filterActive && matchingProjected.length >= 2) {
      drawConstellationLines(matchingProjected);
    }

    // Hit-test hovered star (prefer matching stars in constellation mode, then closest)
    hoveredStar = null;
    if (!isAnyModalOpen() && !isDragging) {
      const candidates = filterActive ? matchingProjected : projected;
      let bestHitDist = Infinity;
      for (let i = candidates.length - 1; i >= 0; i--) {
        const star = candidates[i];
        const hitR = Math.max(16, star.radius * 2.6);
        const dist = Math.hypot(star.sx - pointerX, star.sy - pointerY);
        if (dist <= hitR && dist < bestHitDist) {
          bestHitDist = dist;
          hoveredStar = star;
        }
      }
    }

    canvas.classList.toggle("is-hovering-star", Boolean(hoveredStar));

    // Prefetch hovered star while user reads the target reticle title card
    const nextHoverSlug = hoveredStar ? hoveredStar.slot.story.slug : "";
    if (nextHoverSlug && nextHoverSlug !== lastHoveredSlug) {
      prefetchSingleStory(nextHoverSlug);
    }
    lastHoveredSlug = nextHoverSlug;

    for (const star of projected) {
      if (star === hoveredStar) continue;
      drawStar(star, time, false, filterActive);
    }
    if (hoveredStar) {
      drawStar(hoveredStar, time, true, filterActive);
    }

    lastRenderedStars = filterActive ? matchingProjected : projected;

    // Trigger one deterministic landing-view batch prefetch once the initial sky renders
    if (!initialBatchPrefetched && !isAnyModalOpen() && lastRenderedStars.length) {
      scheduleViewportPrefetch(150);
    }

    // Pause animation loop while reading a story or welcome modal (saves mobile battery & CPU)
    if (isAnyModalOpen()) {
      renderLoopActive = false;
      return;
    }

    window.requestAnimationFrame(render);
  }

  function ensureRenderLoopRunning({ paintOnce = false } = {}) {
    if (renderLoopActive) return;
    if (isAnyModalOpen() && !paintOnce) return;
    renderLoopActive = true;
    window.requestAnimationFrame(render);
  }

  // =========================================================================
  // POINTER, MULTI-TOUCH PINCH, WHEEL & KEYBOARD CONTROLS
  // =========================================================================
  function getPinchMetrics() {
    const pts = Array.from(activePointers.values());
    const p0 = pts[0];
    const p1 = pts[1];
    return {
      dist: Math.hypot(p1.x - p0.x, p1.y - p0.y),
      midX: (p0.x + p1.x) * 0.5,
      midY: (p0.y + p1.y) * 0.5,
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  canvas.addEventListener("pointerdown", (event) => {
    if ((event.pointerType === "mouse" && event.button !== 0) || isAnyModalOpen()) return;

    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    camera.target = null;

    if (activePointers.size === 1) {
      isDragging = true;
      wasPinching = false;
      dragDistance = 0;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      activePinchDist = null;
      lastPinchMid = null;
      canvas.classList.add("is-dragging");

      // Speculative pointerdown prefetch gives touch/mobile taps an ~80-150ms head start
      let touchedStar = null;
      let bestTouchDist = Infinity;
      for (let i = lastRenderedStars.length - 1; i >= 0; i--) {
        const star = lastRenderedStars[i];
        const hitR = Math.max(20, star.radius * 2.8);
        const dist = Math.hypot(star.sx - event.clientX, star.sy - event.clientY);
        if (dist <= hitR && dist < bestTouchDist) {
          bestTouchDist = dist;
          touchedStar = star;
        }
      }
      if (touchedStar) {
        prefetchSingleStory(touchedStar.slot.story.slug);
      }
    } else if (activePointers.size === 2) {
      // Enter clean 2-finger pinch mode: stop single-finger pan momentum
      isDragging = false;
      wasPinching = true;
      camera.vx = 0;
      camera.vy = 0;
      const metrics = getPinchMetrics();
      activePinchDist = metrics.dist;
      lastPinchMid = { x: metrics.midX, y: metrics.midY };
    }
  });

  window.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse") {
      pointerX = event.clientX;
      pointerY = event.clientY;
    }

    if (!activePointers.has(event.pointerId)) return;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    // Two-finger pinch zoom + stable midpoint pan (no finger-fighting jitter)
    if (activePointers.size === 2) {
      const metrics = getPinchMetrics();
      if (activePinchDist !== null && lastPinchMid !== null) {
        const deltaDist = clamp(metrics.dist - activePinchDist, -60, 60);
        const dMidX = clamp(metrics.midX - lastPinchMid.x, -60, 60);
        const dMidY = clamp(metrics.midY - lastPinchMid.y, -60, 60);

        // Spread fingers apart -> fly forward (+Z); pinch together -> pull back (-Z)
        camera.z += deltaDist * 2.2;
        camera.vz = clamp(deltaDist * 0.22, -18, 18);

        // Keep midpoint gently anchored as you pinch
        camera.x -= dMidX * 1.15;
        camera.y -= dMidY * 1.15;
        camera.vx = 0;
        camera.vy = 0;
      }
      activePinchDist = metrics.dist;
      lastPinchMid = { x: metrics.midX, y: metrics.midY };
      return;
    }

    // Single-finger / mouse pan
    if (!isDragging || activePointers.size !== 1) return;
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

  function handlePointerRelease(event, isCancel = false) {
    if (!activePointers.has(event.pointerId)) return;
    activePointers.delete(event.pointerId);

    // Dropping from 2 fingers back to 1 finger: re-anchor cleanly with zero jump
    if (activePointers.size === 1) {
      const remaining = Array.from(activePointers.values())[0];
      activePinchDist = null;
      lastPinchMid = null;
      lastPointerX = remaining.x;
      lastPointerY = remaining.y;
      camera.vx = 0;
      camera.vy = 0;
      isDragging = true;
      return;
    }

    if (activePointers.size >= 2) {
      const metrics = getPinchMetrics();
      activePinchDist = metrics.dist;
      lastPinchMid = { x: metrics.midX, y: metrics.midY };
      return;
    }

    // All fingers / mouse button released
    const shouldCheckTap = !isCancel && !wasPinching && isDragging && dragDistance < 8;
    isDragging = false;
    wasPinching = false;
    activePinchDist = null;
    lastPinchMid = null;
    canvas.classList.remove("is-dragging");

    if (shouldCheckTap && event.target === canvas && !isAnyModalOpen()) {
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

  window.addEventListener("pointerup", (event) => handlePointerRelease(event, false));
  window.addEventListener("pointercancel", (event) => handlePointerRelease(event, true));

  // Prevent native iOS Safari gesture zoom / bounce on the starfield canvas
  canvas.addEventListener(
    "touchmove",
    (event) => {
      if (!isAnyModalOpen()) event.preventDefault();
    },
    { passive: false }
  );

  canvas.addEventListener(
    "wheel",
    (event) => {
      if (isAnyModalOpen()) return;
      event.preventDefault();
      camera.target = null;

      if (event.ctrlKey || Math.abs(event.deltaY) >= Math.abs(event.deltaX)) {
        camera.vz += event.deltaY * 0.16;
      }
      if (Math.abs(event.deltaX) > 0) {
        camera.vx += event.deltaX * 0.12;
      }
    },
    { passive: false }
  );

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (welcomeOverlay && !welcomeOverlay.hidden) {
        closeWelcomeModal();
      } else if (!overlay.hidden) {
        closeStoryOverlay();
      } else if (latestStoriesDrawer && !latestStoriesDrawer.hidden) {
        closeLatestStoriesDrawer();
      } else if (!constellationsDrawer.hidden) {
        closeConstellationsDrawer();
      }
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) {
      // Ignore OS/browser shortcuts (e.g. Cmd+S on macOS suppresses keyup and steals focus)
      pressedKeys.clear();
      return;
    }
    pressedKeys.add(event.code);
  });

  window.addEventListener("keyup", (event) => {
    if (event.key === "Meta" || event.key === "Control" || event.key === "Alt") {
      pressedKeys.clear();
      return;
    }
    pressedKeys.delete(event.code);
  });

  window.addEventListener("blur", () => {
    pressedKeys.clear();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pressedKeys.clear();
  });

  // HUD Button actions
  constellationsToggle.addEventListener("click", async () => {
    const opening = constellationsDrawer.hidden;
    if (opening) closeLatestStoriesDrawer();
    constellationsDrawer.hidden = !opening;
    constellationsToggle.setAttribute("aria-expanded", String(opening));
    if (opening) {
      await ensureCatalogLoaded();
      if (drawerDirty) renderDrawerFilters();
      // Only auto-focus search on fine-pointer desktops (prevents iOS Safari auto-zoom & keyboard popup on mobile)
      if (window.matchMedia && window.matchMedia("(pointer: fine)").matches) {
        searchInput.focus();
      }
    }
  });

  drawerCloseBtn.addEventListener("click", () => {
    closeConstellationsDrawer();
  });

  if (latestStoriesToggle && latestStoriesDrawer) {
    latestStoriesToggle.addEventListener("click", async () => {
      const opening = latestStoriesDrawer.hidden;
      if (opening) closeConstellationsDrawer();
      latestStoriesDrawer.hidden = !opening;
      latestStoriesToggle.setAttribute("aria-expanded", String(opening));
      latestStoriesToggle.classList.toggle("is-active", opening);
      if (opening) {
        await ensureCatalogLoaded();
        if (latestStoriesDirty) {
          renderLatestStoriesDrawer();
        } else {
          trimSingleRowPublications(latestStoriesList);
        }
      }
    });
  }

  if (latestStoriesCloseBtn) {
    latestStoriesCloseBtn.addEventListener("click", () => {
      closeLatestStoriesDrawer();
    });
  }

  if (latestStoriesPrev) {
    latestStoriesPrev.addEventListener("click", () => {
      if (latestStoriesPage <= 1) return;
      latestStoriesPage -= 1;
      renderLatestStoriesDrawer();
      if (latestStoriesDrawer) latestStoriesDrawer.scrollTop = 0;
    });
  }

  if (latestStoriesNext) {
    latestStoriesNext.addEventListener("click", () => {
      const totalPages = Math.max(1, Math.ceil(stories.length / LATEST_STORIES_PAGE_SIZE));
      if (latestStoriesPage >= totalPages) return;
      latestStoriesPage += 1;
      renderLatestStoriesDrawer();
      if (latestStoriesDrawer) latestStoriesDrawer.scrollTop = 0;
    });
  }

  constellationClearBtn.addEventListener("click", () => {
    applyFilter({ genres: [], venues: [], venueMode: "all", author: "" }, { autoFocus: false });
  });

  brandReset.addEventListener("click", (event) => {
    event.preventDefault();
    closeConstellationsDrawer();
    closeLatestStoriesDrawer();
    closeStoryOverlay({ pushHistory: false });
    applyFilter({ genres: [], venues: [], venueMode: "all", author: "" }, { autoFocus: false });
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
  window.addEventListener("popstate", async () => {
    await ensureCatalogLoaded();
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
      applyFilter(
        { genres: [decodeURIComponent(genreMatch[1])], venues: [], author: "" },
        { pushHistory: false }
      );
    } else if (venueMatch) {
      applyFilter(
        { genres: [], venues: [decodeURIComponent(venueMatch[1])], author: "" },
        { pushHistory: false }
      );
    } else if (authorMatch) {
      applyFilter(
        { genres: [], venues: [], author: decodeURIComponent(authorMatch[1]) },
        { pushHistory: false }
      );
    } else {
      filter.genres = [];
      filter.venues = [];
      filter.venueMode = "all";
      filter.author = "";
      parseQueryParamsIntoFilter();
      updateConstellationUI();
      if (hasActiveFilter()) focusConstellation();
    }
  });

  // =========================================================================
  // BOOTSTRAP & LAZY CATALOG LOADER
  // =========================================================================
  function ensureCatalogLoaded() {
    if (catalogLoaded) return Promise.resolve(stories);
    if (catalogLoadPromise) return catalogLoadPromise;

    catalogLoadPromise = fetch("/api/stories?v=2")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((payload) => {
        const decoded = decodeCatalogPayload(payload);
        stories = decoded.stories;
        publicationNotes = decoded.publicationNotes;
        catalogLoaded = true;
        latestStoriesDirty = true;
        if (starCountEl) starCountEl.textContent = String(stories.length);
        buildSectorSlots();
        populateDrawerFilters();
        if (latestStoriesDrawer && !latestStoriesDrawer.hidden) {
          renderLatestStoriesDrawer();
        }
        return stories;
      })
      .catch((err) => {
        console.error("Failed to load /api/stories:", err);
        catalogLoadPromise = null;
        return [];
      });

    return catalogLoadPromise;
  }

  async function init() {
    resizeCanvas();
    window.addEventListener("resize", () => {
      resizeCanvas();
      if (latestStoriesDrawer && !latestStoriesDrawer.hidden) {
        trimSingleRowPublications(latestStoriesList);
      }
    });

    parseQueryParamsIntoFilter();

    // Direct /story/<slug>/ page loads are already server-rendered via HTMLRewriter!
    // Defer fetching the full starfield catalog until the reader closes the story,
    // clicks "Another Story", or opens Constellations.
    const alreadyServerRenderedInitialStory =
      Boolean(activeStorySlug) &&
      overlayContent.dataset.renderedSlug === activeStorySlug &&
      overlayContent.innerHTML.trim().length > 0;

    if (alreadyServerRenderedInitialStory) {
      return;
    }

    await ensureCatalogLoaded();

    if (activeStorySlug) {
      const initial = stories.find((s) => s.slug === activeStorySlug);
      if (initial) {
        openStoryOverlay(initial, { pushHistory: false, dismissNotice: false });
      }
    } else if (hasActiveFilter()) {
      focusConstellation();
    } else {
      // Show landing welcome pop-up on first visit to `/`
      let alreadySeen = false;
      try {
        alreadySeen = window.localStorage.getItem(WELCOME_STORAGE_KEY) === "1";
      } catch {
        alreadySeen = false;
      }
      if (!alreadySeen) {
        openWelcomeModal();
      }
    }

    syncStarfieldNoticeVisibility();
    ensureRenderLoopRunning({ paintOnce: true });
  }

  init();
})();
