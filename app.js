(() => {
  "use strict";

  // Optional direct override; otherwise loaded from ./config.json -> sheetCsvUrl
  const DEFAULT_SHEET_CSV_URL = "";

  const CACHE_KEYS = {
    csvRows: "manga_library_rows_cache_v2",
    meta: "manga_library_meta_cache_v2",
    wrapped: "manga_library_wrapped_cache_v2",
    theme: "manga_library_theme_v1",
  };

  const COVER_EXTENSIONS = [".jpg", ".png", ".jpeg", ".webp"];
  const RECENT_DAYS_WINDOW = 30;
  const VALID_STATUSES = ["all", "Complete", "Ongoing up to date", "Incomplete"];
  const VALID_SORTS = ["year-asc", "year-desc", "title-asc", "owned-desc", "missing-desc"];

  // Strictly permitted sheet fields (Publisher, Genre, Subgenre, Series_universe, Notes, Collection are excluded)
  const ALLOWED_SHEET_FIELDS = [
    "Original_creator",
    "Story_author",
    "Art_author",
    "Title",
    "Title_en",
    "Title_jp",
    "Title_ja",
    "Volumes_total",
    "Volumes_owned",
    "Status",
  ];

  const state = {
    items: [],
    filteredItems: [],
    metaMap: {},
    metaLoaded: false,
    wrappedLog: {},
    theme: "light",
    lang: "en", // en | romaji | it | ja
    view: "creator", // creator | grid
    creatorSort: "count", // count | alpha
    inProgressOnly: false,
    recentOnly: false,
    status: "all",
    creator: "all",
    artist: "all",
    search: "",
    sort: "year-asc",
    activeModalSlug: null,
    wrappedYear: null,
    shareLayout: "social", // social | full
    shareSlideIndex: 0,
    shareExportBusy: false,
    shareTitleDirty: false,
    coverExtResolved: new Map(), // slug -> resolved url or null
    coverImageCache: new Map(), // slug -> HTMLImageElement or null
  };

  const dom = {};
  let toastTimer = null;
  let shareRenderToken = 0;
  let searchDebounceTimer = null;
  let lastTrackedSearch = "";
  let shareTitleDebounceTimer = null;
  let lastFocusedElement = null;

  function trackEvent(eventName, eventData) {
    try {
      if (typeof window !== "undefined" && window.umami && typeof window.umami.track === "function") {
        if (eventData && typeof eventData === "object") {
          window.umami.track(eventName, eventData);
        } else {
          window.umami.track(eventName);
        }
      }
    } catch {
      // Never break UI or log console errors when blocked by ad blockers
    }
  }

  // ---------------------------------------------------------------------------
  // DOM Cache & Initialization
  // ---------------------------------------------------------------------------

  function cacheDom() {
    dom.themeMeta = document.getElementById("theme-color-meta");
    dom.themeToggleBtn = document.getElementById("theme-toggle-btn");
    dom.langSwitcher = document.getElementById("lang-switcher");
    dom.openShareBtn = document.getElementById("open-share-btn");
    dom.statusBanner = document.getElementById("data-status-banner");

    dom.kpiVolumesOwned = document.getElementById("kpi-volumes-owned");
    dom.kpiVolumesSub = document.getElementById("kpi-volumes-sub");
    dom.kpiSeriesCount = document.getElementById("kpi-series-count");
    dom.kpiSeriesSub = document.getElementById("kpi-series-sub");
    dom.kpiCompletionRate = document.getElementById("kpi-completion-rate");
    dom.kpiCompletionSub = document.getElementById("kpi-completion-sub");
    dom.kpiVolumesRemaining = document.getElementById("kpi-volumes-remaining");
    dom.kpiRemainingSub = document.getElementById("kpi-remaining-sub");

    dom.viewSwitcher = document.getElementById("view-switcher");
    dom.inProgressPill = document.getElementById("in-progress-pill");
    dom.inProgressCount = document.getElementById("in-progress-count");
    dom.copyMissingBtn = document.getElementById("copy-missing-btn");
    dom.mobileFilterToggle = document.getElementById("mobile-filter-toggle");
    dom.mobileFilterBadge = document.getElementById("mobile-filter-badge");
    dom.filterBar = document.getElementById("filter-bar");

    dom.searchInput = document.getElementById("search-input");
    dom.searchClearBtn = document.getElementById("search-clear-btn");
    dom.statusFilter = document.getElementById("status-filter");
    dom.creatorFilter = document.getElementById("creator-filter");
    dom.artistFilter = document.getElementById("artist-filter");
    dom.recentFilter = document.getElementById("recent-filter");
    dom.sortSelect = document.getElementById("sort-select");
    dom.resetFiltersBtn = document.getElementById("reset-filters-btn");

    dom.resultsSummary = document.getElementById("results-summary");
    dom.creatorSortBar = document.getElementById("creator-sort-bar");
    dom.shelfContainer = document.getElementById("shelf-container");
    dom.copyrightYear = document.getElementById("copyright-year");

    // Detail Modal
    dom.detailModal = document.getElementById("detail-modal");
    dom.detailModalClose = document.getElementById("detail-modal-close");
    dom.detailCoverFrame = document.getElementById("detail-cover-frame");
    dom.detailBadgesRow = document.getElementById("detail-badges-row");
    dom.detailTitle = document.getElementById("modal-primary-title");
    dom.detailTitlesTable = document.getElementById("detail-titles-table");
    dom.detailCredits = document.getElementById("detail-credits");
    dom.detailLibraryProgress = document.getElementById("detail-library-progress");
    dom.detailJpBox = document.getElementById("detail-jp-box");
    dom.detailJpSerialization = document.getElementById("detail-jp-serialization");
    dom.detailSynopsis = document.getElementById("detail-synopsis");
    dom.copyDirectLinkBtn = document.getElementById("copy-direct-link-btn");

    // Share Modal
    dom.shareModal = document.getElementById("share-modal");
    dom.shareModalClose = document.getElementById("share-modal-close");
    dom.shareTitleInput = document.getElementById("share-title-input");
    dom.shareLayoutSwitcher = document.getElementById("share-layout-switcher");
    dom.shareCanvas = document.getElementById("share-canvas");
    dom.shareRenderingIndicator = document.getElementById("share-rendering-indicator");
    dom.exportPager = document.getElementById("export-pager");
    dom.exportPrevBtn = document.getElementById("export-prev-btn");
    dom.exportNextBtn = document.getElementById("export-next-btn");
    dom.exportPagerStatus = document.getElementById("export-pager-status");
    dom.shareHint = document.getElementById("share-hint");
    dom.shareCopyBtn = document.getElementById("share-copy-btn");
    dom.shareDownloadBtn = document.getElementById("share-download-btn");
    dom.shareDownloadAllBtn = document.getElementById("share-download-all-btn");
    dom.shareDownloadAllLabel = document.getElementById("share-download-all-label");
    dom.shareNativeBtn = document.getElementById("share-native-btn");

    // Wrapped Modal
    dom.wrappedModal = document.getElementById("wrapped-modal");
    dom.wrappedModalClose = document.getElementById("wrapped-modal-close");
    dom.wrappedTitle = document.getElementById("wrapped-title");
    dom.wrappedYearSelect = document.getElementById("wrapped-year-select");
    dom.wrappedExportBtn = document.getElementById("wrapped-export-btn");
    dom.wrappedBody = document.getElementById("wrapped-body");
    dom.wrappedCanvas = document.getElementById("wrapped-canvas");

    dom.toast = document.getElementById("toast");
  }

  // ---------------------------------------------------------------------------
  // Slugification & CSV/TSV Parsing (Matches scripts/sync_metadata.mjs)
  // ---------------------------------------------------------------------------

  function slugify(value) {
    if (!value) return "";
    return String(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function buildRowSlug(row) {
    const titlePart = slugify(row.Title) || "untitled";
    const artPart = slugify(row.Art_author) || "unknown";
    const pubPart = slugify(row.Publisher) || "unknown";
    return `${titlePart}__${artPart}__${pubPart}`;
  }

  function detectDelimiter(text, contentType = "", url = "") {
    if (
      contentType.includes("tab-separated-values") ||
      /[?&]output=tsv\b/i.test(url)
    ) {
      return "\t";
    }
    const firstLineEnd = text.search(/\r?\n/);
    const firstLine = firstLineEnd === -1 ? text : text.slice(0, firstLineEnd);
    const tabCount = (firstLine.match(/\t/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    return tabCount > commaCount ? "\t" : ",";
  }

  function parseDelimitedText(rawText, delimiter) {
    const text = rawText.replace(/^\uFEFF/, "");
    const rows = [];
    let currentRow = [];
    let currentField = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            currentField += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += ch;
        }
        continue;
      }

      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentField);
        currentField = "";
      } else if (ch === "\r") {
        if (text[i + 1] === "\n") i++;
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else if (ch === "\n") {
        currentRow.push(currentField);
        rows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else {
        currentField += ch;
      }
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      rows.push(currentRow);
    }

    return rows;
  }

  function parseVolumeNumber(raw) {
    const n = Number.parseInt(String(raw ?? "").trim(), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }

  function normalizeStatus(raw) {
    const val = String(raw || "").trim();
    if (/^complete(d)?$/i.test(val)) return "Complete";
    if (/^ongoing\s+up\s+to\s+date$/i.test(val)) return "Ongoing up to date";
    if (/^incomplete$/i.test(val)) return "Incomplete";
    return val || "Incomplete";
  }

  function sanitizeRow(rawRecord, sheetIndex = 0) {
    const slug =
      typeof rawRecord.slug === "string" && rawRecord.slug.trim()
        ? rawRecord.slug.trim()
        : buildRowSlug(rawRecord);
    const clean = {
      slug,
      sheetIndex: Number.isFinite(rawRecord.sheetIndex) ? rawRecord.sheetIndex : sheetIndex,
    };
    for (const field of ALLOWED_SHEET_FIELDS) {
      clean[field] = String(rawRecord[field] ?? "").trim();
    }
    clean.Volumes_total = parseVolumeNumber(clean.Volumes_total);
    clean.Volumes_owned = parseVolumeNumber(clean.Volumes_owned);
    clean.Status = normalizeStatus(clean.Status);
    return clean;
  }

  function parseSheetCsv(rawText, contentType = "", url = "") {
    const delimiter = detectDelimiter(rawText, contentType, url);
    const matrix = parseDelimitedText(rawText, delimiter);
    if (matrix.length === 0) return [];

    const headers = matrix[0].map((h) => h.trim());
    const records = [];

    for (let i = 1; i < matrix.length; i++) {
      const cells = matrix[i];
      if (!cells || cells.every((c) => c.trim() === "")) continue;

      const rawRecord = {};
      for (let j = 0; j < headers.length; j++) {
        const key = headers[j];
        if (key) {
          rawRecord[key] = (cells[j] ?? "").trim();
        }
      }
      if (!rawRecord.Title) continue;
      records.push(sanitizeRow(rawRecord, records.length));
    }

    return records;
  }

  // ---------------------------------------------------------------------------
  // Date / Activity Badges & Metadata Helpers
  // ---------------------------------------------------------------------------

  function daysSinceDateString(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return Infinity;
    const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return Infinity;
    const targetUtc = Date.UTC(
      Number(match[1]),
      Number(match[2]) - 1,
      Number(match[3])
    );
    const now = new Date();
    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return (todayUtc - targetUtc) / 86400000;
  }

  function isWithinRecentWindow(dateStr) {
    const diff = daysSinceDateString(dateStr);
    return diff >= -1 && diff <= RECENT_DAYS_WINDOW;
  }

  function getActivityBadge(item) {
    const meta = state.metaMap[item.slug];
    if (!meta) {
      if (!state.metaLoaded) return null;
      return { type: "new", label: "NEW" };
    }
    if (isWithinRecentWindow(meta.added_at)) {
      return { type: "new", label: "NEW" };
    }
    if (isWithinRecentWindow(meta.updated_at)) {
      return { type: "vol", label: "+VOL" };
    }
    return null;
  }

  function getDisplayTitle(item, lang = state.lang) {
    if (lang === "ja") {
      return item.Title_ja || item.Title_jp || item.Title_en || item.Title || "Untitled";
    }
    if (lang === "romaji") {
      return item.Title_jp || item.Title_en || item.Title || "Untitled";
    }
    if (lang === "it") {
      return item.Title || item.Title_en || item.Title_jp || "Untitled";
    }
    // EN default with automatic fallback to Title_jp Romaji when Title_en is blank
    return item.Title_en || item.Title_jp || item.Title || "Untitled";
  }

  function getAuthorSummary(item) {
    const orig = item.Original_creator;
    const story = item.Story_author;
    const art = item.Art_author;
    const nonEmpty = [orig, story, art].filter(Boolean);
    if (nonEmpty.length === 0) return "Unknown Creator";

    const unique = new Set(nonEmpty.map((n) => n.toLowerCase()));
    if (unique.size === 1) {
      return nonEmpty[0];
    }
    if (orig && art && orig.toLowerCase() !== art.toLowerCase()) {
      return `Creator: ${orig} · Art: ${art}`;
    }
    if (orig && story && orig.toLowerCase() !== story.toLowerCase()) {
      return `Creator: ${orig} · Story: ${story}`;
    }
    if (story && art && story.toLowerCase() !== art.toLowerCase()) {
      return `Story: ${story} · Art: ${art}`;
    }
    return art || orig || story;
  }

  function getStatusMeta(item) {
    const owned = item.Volumes_owned;
    const total = item.Volumes_total;
    if (item.Status === "Complete") {
      const denom = total || owned;
      return {
        key: "complete",
        cls: "status-complete",
        pillText: `${owned}/${denom}`,
        missing: 0,
      };
    }
    if (item.Status === "Ongoing up to date") {
      const denom = total > 0 ? `/${total}` : "";
      return {
        key: "ongoing",
        cls: "status-ongoing",
        pillText: `${owned}${denom} · Up to date`,
        missing: 0,
      };
    }
    const missing = Math.max(0, total - owned);
    const missingPart = missing > 0 ? ` · -${missing}` : "";
    return {
      key: "incomplete",
      cls: "status-incomplete",
      pillText: `${owned}/${total}${missingPart}`,
      missing,
    };
  }

  function getCoverCandidates(slug) {
    if (state.coverExtResolved.has(slug)) {
      const cached = state.coverExtResolved.get(slug);
      return cached ? [cached] : [];
    }

    const meta = state.metaMap[slug];
    // Local covers are standardized to .jpg; probe .jpg first to avoid 404 noise
    const orderedExts = [".jpg"];

    if (meta && meta.cover_url) {
      try {
        const pathname = new URL(meta.cover_url).pathname.toLowerCase();
        const dotIdx = pathname.lastIndexOf(".");
        if (dotIdx !== -1) {
          const ext = pathname.slice(dotIdx);
          if (COVER_EXTENSIONS.includes(ext) && !orderedExts.includes(ext)) {
            orderedExts.push(ext);
          }
        }
      } catch {
        // ignore invalid url
      }
    }

    for (const ext of COVER_EXTENSIONS) {
      if (!orderedExts.includes(ext)) orderedExts.push(ext);
    }

    return orderedExts.map((ext) => `./covers/${slug}${ext}`);
  }

  // ---------------------------------------------------------------------------
  // Local Storage Caching & Live Data Fetching
  // ---------------------------------------------------------------------------

  function readStorageJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function writeStorageJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      try { localStorage.removeItem(key); } catch {}
    }
  }

  function showStatusBanner(message) {
    dom.statusBanner.textContent = message;
    dom.statusBanner.classList.remove("hidden");
  }

  function hideStatusBanner() {
    dom.statusBanner.classList.add("hidden");
    dom.statusBanner.textContent = "";
  }

  async function fetchJsonQuiet(url) {
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.json();
  }

  async function resolveSheetUrl() {
    if (DEFAULT_SHEET_CSV_URL) return DEFAULT_SHEET_CSV_URL;
    const cfg = await fetchJsonQuiet("./config.json");
    if (cfg && cfg.sheetCsvUrl) return String(cfg.sheetCsvUrl).trim();
    throw new Error("No sheetCsvUrl configured.");
  }

  function hydrateFromCache() {
    const cachedMeta = readStorageJson(CACHE_KEYS.meta, null);
    const cachedWrapped = readStorageJson(CACHE_KEYS.wrapped, null);
    const cachedRows = readStorageJson(CACHE_KEYS.csvRows, null);

    if (cachedMeta && typeof cachedMeta === "object" && Object.keys(cachedMeta).length > 0) {
      state.metaMap = cachedMeta;
      state.metaLoaded = true;
    }
    if (cachedWrapped && typeof cachedWrapped === "object") {
      state.wrappedLog = cachedWrapped;
    }
    if (Array.isArray(cachedRows) && cachedRows.length > 0) {
      state.items = cachedRows.map((row, idx) => sanitizeRow(row, idx));
      if (state.metaLoaded) {
        populateFilterDropdowns();
        applyFiltersAndRender();
      }
      return true;
    }
    return false;
  }

  async function loadLiveData(hadCache) {
    const [metaResult, wrappedResult, sheetResult] = await Promise.allSettled([
      fetchJsonQuiet("./data/manga_meta.json"),
      fetchJsonQuiet("./data/wrapped_log.json"),
      (async () => {
        const sheetUrl = await resolveSheetUrl();
        const res = await fetch(sheetUrl);
        if (!res.ok) throw new Error(`Sheet HTTP ${res.status}`);
        const contentType = res.headers.get("content-type") || "";
        const text = await res.text();
        return parseSheetCsv(text, contentType, sheetUrl);
      })(),
    ]);

    if (metaResult.status === "fulfilled" && metaResult.value) {
      state.metaMap = metaResult.value;
      state.metaLoaded = true;
      writeStorageJson(CACHE_KEYS.meta, state.metaMap);
    }

    if (wrappedResult.status === "fulfilled" && wrappedResult.value) {
      state.wrappedLog = wrappedResult.value;
      writeStorageJson(CACHE_KEYS.wrapped, state.wrappedLog);
    }

    if (sheetResult.status === "fulfilled" && Array.isArray(sheetResult.value) && sheetResult.value.length > 0) {
      state.items = sheetResult.value;
      writeStorageJson(CACHE_KEYS.csvRows, state.items);
      hideStatusBanner();
      populateFilterDropdowns();
      applyFiltersAndRender();
    } else if (hadCache) {
      showStatusBanner("Showing cached collection — live Google Sheet is temporarily unreachable.");
      // Still re-render in case fresh manga_meta.json loaded
      populateFilterDropdowns();
      applyFiltersAndRender();
    } else {
      showStatusBanner("Unable to load collection from Google Sheets. Please check your connection or config.json.");
      state.items = [];
      applyFiltersAndRender();
    }

    // Reconcile any deep link (#manga= or #wrapped=) after data loads
    handleDeepLinkAfterLoad();
  }

  // ---------------------------------------------------------------------------
  // Theme & Language Management
  // ---------------------------------------------------------------------------

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(CACHE_KEYS.theme);
    } catch {
      saved = null;
    }
    const theme = saved === "dark" ? "dark" : "light";
    setTheme(theme, false);
  }

  function setTheme(theme, persist = true) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    if (dom.themeMeta) {
      dom.themeMeta.setAttribute("content", state.theme === "dark" ? "#000000" : "#f8fafc");
    }
    if (dom.themeToggleBtn) {
      dom.themeToggleBtn.setAttribute(
        "aria-label",
        state.theme === "dark" ? "Switch to Clean White theme" : "Switch to AMOLED Dark theme"
      );
    }
    if (persist) {
      try {
        localStorage.setItem(CACHE_KEYS.theme, state.theme);
      } catch {
        // ignore
      }
    }
    if (!dom.shareModal.classList.contains("hidden")) {
      renderShareCanvas();
    }
  }

  // ---------------------------------------------------------------------------
  // URL Hash State Synchronization
  // ---------------------------------------------------------------------------

  function parseHashIntoState() {
    const rawHash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(rawHash);

    state.lang = ["en", "romaji", "it", "ja"].includes(params.get("lang")) ? params.get("lang") : "en";
    state.view = params.get("view") === "grid" ? "grid" : "creator";
    state.creator = params.get("creator") || "all";
    state.artist = params.get("artist") || "all";
    const rawStatus = params.get("status") || "all";
    state.status = VALID_STATUSES.includes(rawStatus) ? rawStatus : "all";
    state.search = params.get("q") || "";
    const rawSort = params.get("sort") || "year-asc";
    state.sort = VALID_SORTS.includes(rawSort) ? rawSort : "year-asc";

    const filters = params.getAll("filter").flatMap((f) => f.split(",")).filter(Boolean);
    state.inProgressOnly = filters.includes("in-progress");
    state.recentOnly = filters.includes("recent");

    if (state.inProgressOnly && state.status === "Complete") {
      state.status = "all";
    }

    state.activeModalSlug = params.get("manga") || null;
    state.wrappedYear = params.get("wrapped") || null;
  }

  function syncControlsFromState() {
    dom.langSwitcher.querySelectorAll(".seg-btn").forEach((btn) => {
      const active = btn.dataset.lang === state.lang;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    dom.viewSwitcher.querySelectorAll(".seg-btn").forEach((btn) => {
      const active = btn.dataset.view === state.view;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    dom.creatorSortBar.querySelectorAll(".text-toggle").forEach((btn) => {
      const active = btn.dataset.creatorSort === state.creatorSort;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    dom.inProgressPill.classList.toggle("is-active", state.inProgressOnly);
    dom.inProgressPill.setAttribute("aria-pressed", String(state.inProgressOnly));
    dom.copyMissingBtn.classList.toggle("hidden", !state.inProgressOnly);

    dom.searchInput.value = state.search;
    dom.searchClearBtn.classList.toggle("hidden", !state.search);

    dom.statusFilter.value = state.status;
    dom.recentFilter.value = state.recentOnly ? "recent" : "all";
    dom.sortSelect.value = state.sort;

    if ([...dom.creatorFilter.options].some((o) => o.value === state.creator)) {
      dom.creatorFilter.value = state.creator;
    } else {
      dom.creatorFilter.value = "all";
    }
    if ([...dom.artistFilter.options].some((o) => o.value === state.artist)) {
      dom.artistFilter.value = state.artist;
    } else {
      dom.artistFilter.value = "all";
    }

    dom.creatorSortBar.classList.toggle("hidden", state.view !== "creator");
  }

  function updateHashFromState() {
    const params = new URLSearchParams();
    if (state.lang !== "en") params.set("lang", state.lang);
    if (state.view !== "creator") params.set("view", state.view);
    if (state.creator !== "all") params.set("creator", state.creator);
    if (state.artist !== "all") params.set("artist", state.artist);
    if (state.status !== "all") params.set("status", state.status);

    const filterFlags = [];
    if (state.inProgressOnly) filterFlags.push("in-progress");
    if (state.recentOnly) filterFlags.push("recent");
    if (filterFlags.length > 0) params.set("filter", filterFlags.join(","));

    if (state.search.trim()) params.set("q", state.search.trim());
    if (state.sort !== "year-asc") params.set("sort", state.sort);
    if (state.activeModalSlug) params.set("manga", state.activeModalSlug);
    if (state.wrappedYear) params.set("wrapped", state.wrappedYear);

    const qs = params.toString();
    const targetHash = qs ? `#${qs}` : "";
    if (window.location.hash !== targetHash) {
      history.replaceState(null, "", targetHash || window.location.pathname + window.location.search);
    }
  }

  // ---------------------------------------------------------------------------
  // Dropdown Population, Filtering & Sorting
  // ---------------------------------------------------------------------------

  function populateFilterDropdowns() {
    const creatorCounts = new Map();
    const artistCounts = new Map();

    for (const item of state.items) {
      if (item.Original_creator) {
        creatorCounts.set(
          item.Original_creator,
          (creatorCounts.get(item.Original_creator) || 0) + 1
        );
      }
      if (item.Art_author) {
        artistCounts.set(item.Art_author, (artistCounts.get(item.Art_author) || 0) + 1);
      }
    }

    const sortedCreators = [...creatorCounts.keys()].sort((a, b) => a.localeCompare(b));
    const sortedArtists = [...artistCounts.keys()].sort((a, b) => a.localeCompare(b));

    fillSelectOptions(dom.creatorFilter, "All Creators", sortedCreators, creatorCounts);
    fillSelectOptions(dom.artistFilter, "All Artists", sortedArtists, artistCounts);

    syncControlsFromState();
  }

  function fillSelectOptions(selectEl, allLabel, values, countsMap) {
    const prevVal = selectEl.value;
    const frag = document.createDocumentFragment();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = allLabel;
    frag.appendChild(allOpt);

    for (const val of values) {
      const opt = document.createElement("option");
      opt.value = val;
      opt.textContent = `${val} (${countsMap.get(val)})`;
      frag.appendChild(opt);
    }

    selectEl.replaceChildren(frag);
    if (values.includes(prevVal)) {
      selectEl.value = prevVal;
    }
  }

  function matchesBaseFilters(item, { ignoreStatus = false } = {}) {
    if (state.creator !== "all" && item.Original_creator !== state.creator) {
      return false;
    }
    if (state.artist !== "all" && item.Art_author !== state.artist) {
      return false;
    }
    if (state.recentOnly && !getActivityBadge(item)) {
      return false;
    }

    const q = state.search.trim().toLowerCase();
    if (q) {
      const haystack = [
        item.Title_en,
        item.Title_jp,
        item.Title_ja,
        item.Title,
        item.Original_creator,
        item.Story_author,
        item.Art_author,
      ]
        .join("\n")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    if (!ignoreStatus) {
      if (state.inProgressOnly) {
        if (item.Status !== "Incomplete" && item.Status !== "Ongoing up to date") {
          return false;
        }
      }
      if (state.status !== "all" && item.Status !== state.status) {
        return false;
      }
    }

    return true;
  }

  function sortItems(items) {
    const list = [...items];
    list.sort((a, b) => {
      const metaA = state.metaMap[a.slug];
      const metaB = state.metaMap[b.slug];

      switch (state.sort) {
        case "year-asc": {
          const yA = metaA?.jp_start_year ?? Number.POSITIVE_INFINITY;
          const yB = metaB?.jp_start_year ?? Number.POSITIVE_INFINITY;
          if (yA !== yB) return yA - yB;
          if (a.sheetIndex !== b.sheetIndex) return a.sheetIndex - b.sheetIndex;
          return getDisplayTitle(a).localeCompare(getDisplayTitle(b));
        }
        case "year-desc": {
          const yA = metaA?.jp_start_year ?? Number.NEGATIVE_INFINITY;
          const yB = metaB?.jp_start_year ?? Number.NEGATIVE_INFINITY;
          if (yA !== yB) return yB - yA;
          if (a.sheetIndex !== b.sheetIndex) return a.sheetIndex - b.sheetIndex;
          return getDisplayTitle(a).localeCompare(getDisplayTitle(b));
        }
        case "owned-desc": {
          if (b.Volumes_owned !== a.Volumes_owned) {
            return b.Volumes_owned - a.Volumes_owned;
          }
          return getDisplayTitle(a).localeCompare(getDisplayTitle(b));
        }
        case "missing-desc": {
          const mA = getStatusMeta(a).missing;
          const mB = getStatusMeta(b).missing;
          if (mB !== mA) return mB - mA;
          return getDisplayTitle(a).localeCompare(getDisplayTitle(b));
        }
        case "title-asc":
        default:
          return getDisplayTitle(a).localeCompare(getDisplayTitle(b));
      }
    });
    return list;
  }

  function applyFiltersAndRender() {
    // Live badge count for In Progress & Ongoing pill (matching current non-status filters)
    const activePoolCount = state.items.filter(
      (item) =>
        matchesBaseFilters(item, { ignoreStatus: true }) &&
        (item.Status === "Incomplete" || item.Status === "Ongoing up to date")
    ).length;
    dom.inProgressCount.textContent = String(activePoolCount);

    const matched = state.items.filter((item) => matchesBaseFilters(item));
    state.filteredItems = sortItems(matched);
    state.shareSlideIndex = 0;

    updateKpis(state.filteredItems);
    updateFilterIndicators();
    renderShelf();
    updateHashFromState();
  }

  function updateFilterIndicators() {
    let activeCount = 0;
    if (state.search.trim()) activeCount++;
    if (state.status !== "all") activeCount++;
    if (state.creator !== "all") activeCount++;
    if (state.artist !== "all") activeCount++;
    if (state.recentOnly) activeCount++;
    if (state.sort !== "year-asc") activeCount++;

    dom.mobileFilterBadge.textContent = String(activeCount);
    dom.mobileFilterBadge.classList.toggle("hidden", activeCount === 0);

    const hasAnyResettable = activeCount > 0 || state.inProgressOnly;
    dom.resetFiltersBtn.classList.toggle("hidden", !hasAnyResettable);

    const totalCount = state.items.length;
    const shownCount = state.filteredItems.length;
    dom.resultsSummary.textContent =
      shownCount === totalCount
        ? `Showing all ${totalCount} series`
        : `Showing ${shownCount} of ${totalCount} series`;
  }

  // ---------------------------------------------------------------------------
  // KPI Calculations (Strictly compliant with completion & missing rules)
  // ---------------------------------------------------------------------------

  function updateKpis(items) {
    const seriesCount = items.length;
    let volumesOwned = 0;
    let completeCount = 0;
    let upToDateOrComplete = 0;
    let volumesRemaining = 0;
    let incompleteCount = 0;

    for (const item of items) {
      volumesOwned += item.Volumes_owned;
      if (item.Status === "Complete") {
        completeCount++;
        upToDateOrComplete++;
      } else if (item.Status === "Ongoing up to date") {
        upToDateOrComplete++;
      } else if (item.Status === "Incomplete") {
        incompleteCount++;
        volumesRemaining += Math.max(0, item.Volumes_total - item.Volumes_owned);
      }
    }

    const rate = seriesCount > 0 ? (upToDateOrComplete / seriesCount) * 100 : 0;

    dom.kpiVolumesOwned.textContent = volumesOwned.toLocaleString();
    dom.kpiVolumesSub.textContent = `Across ${seriesCount} series`;

    dom.kpiSeriesCount.textContent = seriesCount.toLocaleString();
    dom.kpiSeriesSub.textContent = `${completeCount} Complete`;

    dom.kpiCompletionRate.textContent = `${rate.toFixed(seriesCount > 0 && rate % 1 !== 0 ? 1 : 0)}%`;
    dom.kpiCompletionSub.textContent = `${upToDateOrComplete} of ${seriesCount} complete or up to date`;

    dom.kpiVolumesRemaining.textContent = volumesRemaining.toLocaleString();
    dom.kpiRemainingSub.textContent =
      incompleteCount > 0
        ? `Across ${incompleteCount} incomplete series`
        : "No incomplete series";
  }

  // ---------------------------------------------------------------------------
  // Card & Shelf Rendering
  // ---------------------------------------------------------------------------

  function createFallbackCoverElement(title, author) {
    const fallback = document.createElement("div");
    fallback.className = "cover-fallback";

    const titleEl = document.createElement("div");
    titleEl.className = "cover-fallback-title";
    titleEl.textContent = title;

    const authorEl = document.createElement("div");
    authorEl.className = "cover-fallback-author";
    authorEl.textContent = author || "Unknown Artist";

    fallback.append(titleEl, authorEl);
    return fallback;
  }

  function createProgressiveCoverImage(item, title, { lazy = true } = {}) {
    const candidates = getCoverCandidates(item.slug);
    if (candidates.length === 0) {
      return createFallbackCoverElement(title, item.Art_author);
    }

    const img = document.createElement("img");
    img.className = "cover-img";
    img.alt = `${title} cover`;
    if (lazy) img.loading = "lazy";
    img.decoding = "async";

    let idx = 0;
    img.src = candidates[idx];

    img.addEventListener("load", () => {
      state.coverExtResolved.set(item.slug, candidates[idx]);
    });

    img.addEventListener("error", () => {
      idx++;
      if (idx < candidates.length) {
        img.src = candidates[idx];
      } else {
        state.coverExtResolved.set(item.slug, null);
        img.replaceWith(createFallbackCoverElement(title, item.Art_author));
      }
    });

    return img;
  }

  function buildMangaCard(item) {
    const displayTitle = getDisplayTitle(item);
    const meta = state.metaMap[item.slug];
    const statusMeta = getStatusMeta(item);
    const activity = getActivityBadge(item);

    const card = document.createElement("button");
    card.type = "button";
    card.className = "manga-card";
    card.dataset.slug = item.slug;

    const coverFrame = document.createElement("div");
    coverFrame.className = "cover-frame";
    coverFrame.appendChild(createProgressiveCoverImage(item, displayTitle, { lazy: true }));

    if (activity) {
      const actBadge = document.createElement("span");
      actBadge.className = `badge-activity ${activity.type === "new" ? "badge-new" : "badge-vol"}`;
      actBadge.textContent = activity.label;
      coverFrame.appendChild(actBadge);
    }

    const progBadge = document.createElement("span");
    progBadge.className = `badge-progress tabular-nums ${statusMeta.cls}`;
    progBadge.textContent = statusMeta.pillText;
    coverFrame.appendChild(progBadge);

    const footer = document.createElement("div");
    footer.className = "card-footer";

    const titleEl = document.createElement("h3");
    titleEl.className = "card-title";
    titleEl.textContent = displayTitle;
    titleEl.title = displayTitle;

    const metaRow = document.createElement("div");
    metaRow.className = "card-meta-row";

    const authorEl = document.createElement("span");
    authorEl.className = "card-author";
    const authorText = getAuthorSummary(item);
    authorEl.textContent = authorText;
    authorEl.title = authorText;

    metaRow.appendChild(authorEl);

    if (meta?.jp_start_year != null) {
      const yearEl = document.createElement("span");
      yearEl.className = "card-year tabular-nums";
      yearEl.textContent = String(meta.jp_start_year);
      metaRow.appendChild(yearEl);
    }

    footer.append(titleEl, metaRow);
    card.append(coverFrame, footer);

    card.addEventListener("click", () => openDetailModal(item.slug));
    return card;
  }

  function renderShelf() {
    const items = state.filteredItems;

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";

      const h3 = document.createElement("h3");
      h3.textContent =
        state.items.length === 0 ? "No manga loaded yet" : "No series match your current filters";

      const p = document.createElement("p");
      p.textContent =
        state.items.length === 0
          ? "Check your sheetCsvUrl configuration or network connection."
          : "Try clearing a filter or adjusting your search terms.";

      empty.append(h3, p);

      if (state.items.length > 0) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-secondary";
        btn.textContent = "Reset All Filters";
        btn.addEventListener("click", resetAllFilters);
        empty.appendChild(btn);
      }

      dom.shelfContainer.replaceChildren(empty);
      return;
    }

    if (state.view === "creator") {
      renderCreatorGroupsView(items);
      return;
    }

    const grid = document.createElement("div");
    grid.className = "shelf-grid";
    const frag = document.createDocumentFragment();
    for (const item of items) {
      frag.appendChild(buildMangaCard(item));
    }
    grid.appendChild(frag);
    dom.shelfContainer.replaceChildren(grid);
  }

  function renderCreatorGroupsView(items) {
    const groupsMap = new Map();
    for (const item of items) {
      const creator = item.Original_creator || "Unknown Creator";
      if (!groupsMap.has(creator)) {
        groupsMap.set(creator, { creator, items: [], volumesOwned: 0 });
      }
      const group = groupsMap.get(creator);
      group.items.push(item);
      group.volumesOwned += item.Volumes_owned;
    }

    const groups = [...groupsMap.values()];
    groups.sort((a, b) => {
      if (state.creatorSort === "alpha") {
        return a.creator.localeCompare(b.creator);
      }
      if (b.items.length !== a.items.length) {
        return b.items.length - a.items.length;
      }
      return a.creator.localeCompare(b.creator);
    });

    const container = document.createElement("div");
    container.className = "creator-groups";

    for (const group of groups) {
      const details = document.createElement("details");
      details.className = "creator-group";
      details.open = true;

      const summary = document.createElement("summary");
      summary.className = "creator-group-header";

      const titleWrap = document.createElement("div");
      titleWrap.className = "creator-group-title-wrap";
      titleWrap.innerHTML = `<svg class="creator-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="9 18 15 12 9 6"></polyline></svg>`;

      const nameEl = document.createElement("h2");
      nameEl.className = "creator-name";
      nameEl.textContent = group.creator;
      titleWrap.appendChild(nameEl);

      const stats = document.createElement("div");
      stats.className = "creator-stats";

      const seriesChip = document.createElement("span");
      seriesChip.className = "stat-chip tabular-nums";
      seriesChip.textContent = `${group.items.length} series`;

      const volsChip = document.createElement("span");
      volsChip.className = "stat-chip tabular-nums";
      volsChip.textContent = `${group.volumesOwned} vols`;

      stats.append(seriesChip, volsChip);
      summary.append(titleWrap, stats);

      const body = document.createElement("div");
      body.className = "creator-group-body";
      const grid = document.createElement("div");
      grid.className = "shelf-grid";
      for (const item of group.items) {
        grid.appendChild(buildMangaCard(item));
      }
      body.appendChild(grid);

      details.append(summary, body);
      container.appendChild(details);
    }

    dom.shelfContainer.replaceChildren(container);
  }

  // ---------------------------------------------------------------------------
  // Series Detail Modal
  // ---------------------------------------------------------------------------

  function openDetailModal(slug) {
    const item = state.items.find((x) => x.slug === slug);
    if (!item) return;

    state.activeModalSlug = slug;
    updateHashFromState();
    trackEvent("library_series_open", { slug, view: state.view });

    const meta = state.metaMap[slug];
    const displayTitle = getDisplayTitle(item);
    const statusMeta = getStatusMeta(item);
    const activity = getActivityBadge(item);

    // Cover
    dom.detailCoverFrame.replaceChildren(
      createProgressiveCoverImage(item, displayTitle, { lazy: false })
    );

    // Badges
    const badgesFrag = document.createDocumentFragment();
    const stBadge = document.createElement("span");
    stBadge.className = `inline-badge ${statusMeta.cls}`;
    stBadge.textContent = item.Status;
    badgesFrag.appendChild(stBadge);

    if (activity) {
      const actBadge = document.createElement("span");
      actBadge.className = `inline-badge ${activity.type === "new" ? "badge-new" : "badge-vol"}`;
      actBadge.textContent = activity.type === "new" ? "NEW (Last 30d)" : "+VOL (Updated 30d)";
      badgesFrag.appendChild(actBadge);
    }
    dom.detailBadgesRow.replaceChildren(badgesFrag);

    // Title & 4 Title Variants
    dom.detailTitle.textContent = displayTitle;
    const titleRows = [
      ["English", item.Title_en || "—"],
      ["Romaji", item.Title_jp || "—"],
      ["Japanese", item.Title_ja || "—"],
      ["Italian Edition", item.Title || "—"],
    ];
    const titlesFrag = document.createDocumentFragment();
    for (const [label, value] of titleRows) {
      const dt = document.createElement("dt");
      dt.textContent = label;
      const dd = document.createElement("dd");
      dd.textContent = value;
      titlesFrag.append(dt, dd);
    }
    dom.detailTitlesTable.replaceChildren(titlesFrag);

    // Clickable Author Chips
    const creditsFrag = document.createDocumentFragment();
    const creditDefs = [
      { role: "Original Creator", value: item.Original_creator, action: "creator" },
      { role: "Story", value: item.Story_author, action: "story" },
      { role: "Art", value: item.Art_author, action: "artist" },
    ];
    for (const c of creditDefs) {
      if (!c.value) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "credit-chip";
      btn.title = `Filter shelf by ${c.value}`;
      btn.innerHTML = `<span>${escapeHtml(c.role)}:</span> <strong>${escapeHtml(c.value)}</strong>`;
      btn.addEventListener("click", () => {
        closeDetailModal();
        if (c.action === "creator") {
          state.creator = c.value;
          state.artist = "all";
          state.search = "";
        } else if (c.action === "artist") {
          state.artist = c.value;
          state.creator = "all";
          state.search = "";
        } else {
          if (c.value === item.Original_creator) {
            state.creator = c.value;
            state.artist = "all";
            state.search = "";
          } else {
            state.creator = "all";
            state.artist = "all";
            state.search = c.value;
          }
        }
        syncControlsFromState();
        applyFiltersAndRender();
      });
      creditsFrag.appendChild(btn);
    }
    dom.detailCredits.replaceChildren(creditsFrag);

    // Progress Line 1: Library Progress
    const libFrag = document.createDocumentFragment();
    const libText = document.createElement("span");
    const denom = item.Volumes_total > 0 ? item.Volumes_total : item.Volumes_owned;
    libText.textContent = `${item.Volumes_owned} / ${denom} vols`;
    const libPill = document.createElement("span");
    libPill.className = `inline-badge ${statusMeta.cls}`;
    libPill.textContent =
      statusMeta.missing > 0 ? `${item.Status} (-${statusMeta.missing})` : item.Status;
    libFrag.append(libText, libPill);
    dom.detailLibraryProgress.replaceChildren(libFrag);

    // Progress Line 2: Original Serialization (Japan)
    const jpText = formatJapaneseSerialization(meta);
    if (jpText) {
      dom.detailJpSerialization.textContent = jpText;
      dom.detailJpBox.classList.remove("hidden");
    } else {
      dom.detailJpBox.classList.add("hidden");
    }

    // Synopsis (safe paragraph text rendering)
    const synopsisText = (meta?.synopsis_en || "").trim();
    const synFrag = document.createDocumentFragment();
    if (synopsisText) {
      for (const para of synopsisText.split(/\n{2,}/)) {
        const cleanPara = para.trim();
        if (!cleanPara) continue;
        const p = document.createElement("p");
        p.textContent = cleanPara;
        synFrag.appendChild(p);
      }
    } else {
      const p = document.createElement("p");
      p.textContent = "No English synopsis available for this entry.";
      synFrag.appendChild(p);
    }
    dom.detailSynopsis.replaceChildren(synFrag);

    captureFocusBeforeModal();
    dom.detailModal.classList.remove("hidden");
    updateBodyScrollLock();
    dom.detailModalClose.focus();
  }

  function formatJapaneseSerialization(meta) {
    if (!meta) return "";
    const start = meta.jp_start_year;
    const end = meta.jp_end_year;
    const vols = meta.jp_volumes;
    if (start == null && end == null && vols == null) return "";

    const parts = [];
    if (start != null && end != null) {
      parts.push(start === end ? `${start}` : `${start}–${end}`);
    } else if (start != null) {
      parts.push(`${start}–Ongoing`);
    } else if (end != null) {
      parts.push(`?–${end}`);
    }

    if (vols != null) {
      parts.push(`${vols} ${vols === 1 ? "vol" : "vols"}`);
    }
    return parts.join(" · ");
  }

  function closeDetailModal() {
    if (dom.detailModal.classList.contains("hidden")) return;
    dom.detailModal.classList.add("hidden");
    state.activeModalSlug = null;
    updateHashFromState();
    updateBodyScrollLock();
    restoreFocusAfterModal();
  }

  // ---------------------------------------------------------------------------
  // Share Shelf Image Generator (Canvas PNG Export)
  // ---------------------------------------------------------------------------

  function buildDefaultShareTitle() {
    const items = state.filteredItems;
    const seriesCount = items.length;
    const volsOwned = items.reduce((acc, x) => acc + x.Volumes_owned, 0);
    const suffix = `${seriesCount} Series · ${volsOwned} Volumes`;

    if (state.creator !== "all") return `${state.creator} Collection — ${suffix}`;
    if (state.artist !== "all") return `${state.artist} Shelf — ${suffix}`;
    if (state.inProgressOnly) return `In Progress & Ongoing — ${suffix}`;
    if (state.status !== "all") return `${state.status} — ${suffix}`;
    if (state.recentOnly) return `Recently Added & Updated — ${suffix}`;
    if (state.search.trim()) return `"${state.search.trim()}" — ${suffix}`;
    return `Manga Library — ${suffix}`;
  }

  function getSocialPagination(itemCount) {
    const count = Math.max(0, itemCount);
    const isMulti = count > 24;
    const cols = isMulti ? 10 : 8;
    const rows = 3;
    const perSlide = cols * rows;
    const totalSlides = Math.max(1, Math.ceil(count / perSlide));
    return { cols, rows, perSlide, totalSlides, isMulti };
  }

  function computeFullShelfLayout(itemCount) {
    const count = Math.max(0, itemCount);
    const isWall = count > 18;
    const cols = isWall
      ? Math.min(16, Math.max(8, Math.round(Math.sqrt(count * 1.5))))
      : 6;
    const baseW = isWall ? (cols <= 9 ? 1920 : 2400) : 1440;
    const rows = Math.max(1, Math.ceil(count / cols));
    const MAX_PIXELS = 15_500_000;
    const MAX_DIM = 4096;

    const measure = (scale) => {
      const W = Math.max(320, Math.round(baseW * scale));
      const padX = isWall
        ? Math.max(20, Math.round(baseW * 0.03 * scale))
        : Math.max(20, Math.round(56 * scale));
      const gapX = isWall
        ? Math.max(4, Math.round(16 * scale))
        : Math.max(6, Math.round(20 * scale));
      const gapY = isWall
        ? Math.max(4, Math.round(16 * scale))
        : Math.max(6, Math.round(18 * scale));
      const captionH = isWall ? 0 : Math.max(28, Math.round(58 * scale));
      const headerH = isWall
        ? Math.max(80, Math.round(190 * scale))
        : Math.max(80, Math.round(160 * scale));
      const footerH = isWall
        ? Math.max(32, Math.round(70 * scale))
        : Math.max(32, Math.round(64 * scale));

      const availW = W - padX * 2 - gapX * (cols - 1);
      const coverW = Math.max(12, Math.floor(availW / cols));
      const coverH = Math.max(18, Math.round(coverW * 1.5));
      const gridW = cols * coverW + (cols - 1) * gapX;
      const gridOffsetX = Math.floor((W - gridW) / 2);
      const rowStride = coverH + captionH + gapY;
      const gridH = rows * (coverH + captionH) + Math.max(0, rows - 1) * gapY;
      const H = headerH + gridH + footerH;

      return {
        isWall,
        cols,
        rows,
        baseW,
        scale,
        W,
        H,
        padX,
        gapX,
        gapY,
        captionH,
        headerH,
        footerH,
        coverW,
        coverH,
        gridW,
        gridOffsetX,
        rowStride,
      };
    };

    let layout = measure(1);
    if (layout.W * layout.H > MAX_PIXELS || Math.max(layout.W, layout.H) > MAX_DIM) {
      const pixelScale =
        layout.W * layout.H > MAX_PIXELS
          ? Math.sqrt(MAX_PIXELS / (layout.W * layout.H))
          : 1;
      const dimScale =
        Math.max(layout.W, layout.H) > MAX_DIM
          ? MAX_DIM / Math.max(layout.W, layout.H)
          : 1;
      let s = Math.min(pixelScale, dimScale);
      layout = measure(s);
      while (
        (layout.W * layout.H > MAX_PIXELS || Math.max(layout.W, layout.H) > MAX_DIM) &&
        s > 0.1
      ) {
        s *= 0.97;
        layout = measure(s);
      }
    }

    return layout;
  }

  function syncShareCarouselUi(itemCount) {
    const { totalSlides } = getSocialPagination(itemCount);
    state.shareSlideIndex = Math.min(Math.max(0, state.shareSlideIndex), totalSlides - 1);
    const showCarousel = state.shareLayout === "social" && totalSlides > 1;

    dom.exportPager.classList.toggle("hidden", !showCarousel);
    dom.shareDownloadAllBtn.classList.toggle("hidden", !showCarousel);

    if (showCarousel) {
      dom.exportPagerStatus.textContent = `Slide ${state.shareSlideIndex + 1} / ${totalSlides}`;
      dom.exportPrevBtn.disabled = state.shareSlideIndex <= 0;
      dom.exportNextBtn.disabled = state.shareSlideIndex >= totalSlides - 1;
      if (!state.shareExportBusy) {
        dom.shareDownloadAllLabel.textContent = `Download All (${totalSlides})`;
      }
    }
  }

  function openShareModal() {
    captureFocusBeforeModal();
    state.shareTitleDirty = false;
    state.shareSlideIndex = 0;
    dom.shareTitleInput.value = buildDefaultShareTitle();
    dom.shareNativeBtn.classList.toggle("hidden", !canUseNativeFileShare());
    syncShareCarouselUi(state.filteredItems.length);
    dom.shareModal.classList.remove("hidden");
    updateBodyScrollLock();
    dom.shareModalClose.focus();
    renderShareCanvas();
  }

  function closeShareModal() {
    if (dom.shareModal.classList.contains("hidden")) return;
    clearTimeout(shareTitleDebounceTimer);
    dom.shareModal.classList.add("hidden");
    updateBodyScrollLock();
    restoreFocusAfterModal();
  }

  function getCanvasPalette() {
    if (state.theme === "dark") {
      return {
        bg: "#000000",
        surface: "#0d0d0d",
        border: "#262626",
        text: "#f1f5f9",
        muted: "#a1a1aa",
        accent: "#3b82f6",
        fallbackBg: "#141414",
        spine: "#2b2b2b",
      };
    }
    return {
      bg: "#f8fafc",
      surface: "#ffffff",
      border: "#e2e8f0",
      text: "#0f172a",
      muted: "#64748b",
      accent: "#2563eb",
      fallbackBg: "#eef2f6",
      spine: "#cbd5e1",
    };
  }

  function loadImageSafe(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function resolveCoverImageForCanvas(item) {
    if (state.coverImageCache.has(item.slug)) {
      return state.coverImageCache.get(item.slug);
    }
    const candidates = getCoverCandidates(item.slug);
    for (const src of candidates) {
      const img = await loadImageSafe(src);
      if (img) {
        state.coverExtResolved.set(item.slug, src);
        state.coverImageCache.set(item.slug, img);
        return img;
      }
    }
    state.coverExtResolved.set(item.slug, null);
    state.coverImageCache.set(item.slug, null);
    return null;
  }

  async function resolveCoversInBatches(items, batchSize = 12) {
    const results = new Array(items.length);
    for (let i = 0; i < items.length; i += batchSize) {
      const slice = items.slice(i, i + batchSize);
      const batch = await Promise.all(slice.map(resolveCoverImageForCanvas));
      for (let j = 0; j < batch.length; j++) {
        results[i + j] = batch[j];
      }
    }
    return results;
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function truncateCanvasText(ctx, text, maxWidth) {
    const str = String(text || "");
    if (!str || ctx.measureText(str).width <= maxWidth) return str;
    const chars = Array.from(str);
    let low = 0;
    let high = chars.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const candidate = chars.slice(0, mid).join("") + "…";
      if (ctx.measureText(candidate).width <= maxWidth) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low > 0 ? chars.slice(0, low).join("") + "…" : "…";
  }

  function wrapCanvasText(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    const lines = [];
    let current = "";
    let truncated = false;

    const pushLine = (line) => {
      if (lines.length < maxLines) {
        lines.push(line);
        return true;
      }
      truncated = true;
      return false;
    };

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
        continue;
      }

      if (current) {
        if (!pushLine(current)) {
          current = "";
          break;
        }
        current = "";
      }

      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        // Character-level fallback for spaceless CJK or very long tokens
        const chars = Array.from(word);
        let chunk = "";
        let stopped = false;
        for (const ch of chars) {
          if (ctx.measureText(chunk + ch).width <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk && !pushLine(chunk)) {
              stopped = true;
              chunk = "";
              break;
            }
            chunk = ch;
          }
        }
        if (stopped) {
          current = "";
          break;
        }
        current = chunk;
      }

      if (lines.length === maxLines) {
        truncated = true;
        current = "";
        break;
      }
    }

    if (current) {
      if (lines.length < maxLines) {
        lines.push(current);
      } else {
        truncated = true;
      }
    }

    if (truncated && lines.length > 0) {
      const last = lines[lines.length - 1];
      lines[lines.length - 1] = truncateCanvasText(ctx, last + "…", maxWidth);
    }
    return lines;
  }

  function drawCanvasCoverTile(ctx, palette, item, img, x, y, w, h) {
    const radius = Math.max(4, Math.min(10, Math.round(w * 0.06)));
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();

    if (img) {
      // object-fit: cover
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    } else {
      const fontScale = Math.min(1, w / 160);
      const spineX = x + Math.max(5, Math.round(10 * fontScale));
      const padLeft = Math.max(10, Math.round(20 * fontScale));
      const padRight = Math.max(6, Math.round(10 * fontScale));
      const titleSize = Math.max(9, Math.round(15 * fontScale));
      const lineStep = Math.max(12, Math.round(20 * fontScale));
      const authorSize = Math.max(8, Math.round(11 * fontScale));
      const textMaxW = Math.max(20, w - padLeft - padRight);

      ctx.fillStyle = palette.fallbackBg;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = palette.spine;
      ctx.fillRect(spineX, y, Math.max(1, Math.round(2 * fontScale)), h);

      ctx.fillStyle = palette.text;
      ctx.font = `700 ${titleSize}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
      const lines = wrapCanvasText(ctx, getDisplayTitle(item), textMaxW, 4);
      lines.forEach((line, idx) => {
        ctx.fillText(line, x + padLeft, y + Math.round(36 * fontScale) + idx * lineStep);
      });

      ctx.fillStyle = palette.muted;
      ctx.font = `600 ${authorSize}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
      ctx.fillText(
        truncateCanvasText(ctx, item.Art_author || "", textMaxW),
        x + padLeft,
        y + h - Math.max(10, Math.round(18 * fontScale))
      );
    }
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = w < 100 ? 1 : 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function buildShareStatsLine(items) {
    const totalOwned = items.reduce((sum, x) => sum + x.Volumes_owned, 0);
    const upToDateCount = items.filter(
      (x) => x.Status === "Complete" || x.Status === "Ongoing up to date"
    ).length;
    const rate = items.length > 0 ? Math.round((upToDateCount / items.length) * 100) : 0;
    return `${items.length} Series  ·  ${totalOwned.toLocaleString()} Volumes Owned  ·  ${rate}% Complete / Up to date`;
  }

  function drawSocialSlideToCanvas(canvas, allItems, slideIndex, palette, titleText, images) {
    const W = 1920;
    const H = 1080;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const { cols, rows, perSlide, totalSlides, isMulti } = getSocialPagination(allItems.length);
    const safeSlide = Math.min(Math.max(0, slideIndex), totalSlides - 1);
    const sliceStart = safeSlide * perSlide;
    const slideItems = allItems.slice(sliceStart, sliceStart + perSlide);

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    // Header
    const padX = 72;
    ctx.fillStyle = palette.text;
    ctx.font = "800 40px Inter, 'Noto Sans JP', system-ui, sans-serif";
    ctx.fillText(truncateCanvasText(ctx, titleText, W - padX * 2), padX, 82);

    ctx.fillStyle = palette.muted;
    ctx.font = "600 22px Inter, 'Noto Sans JP', system-ui, sans-serif";
    const statsLine = buildShareStatsLine(allItems);
    ctx.fillText(truncateCanvasText(ctx, statsLine, W - padX * 2), padX, 122);

    // Divider
    ctx.fillStyle = palette.border;
    ctx.fillRect(padX, 148, W - padX * 2, 2);

    // Cover Grid strictly bounded by both available width and available height
    const gridTop = 172;
    const gridBottom = 1018;
    const availW = W - padX * 2;
    const availH = gridBottom - gridTop;
    const gapX = isMulti ? 19 : 24;
    const gapY = isMulti ? 20 : 22;

    const maxWByWidth = Math.floor((availW - gapX * (cols - 1)) / cols);
    const maxHByHeight = Math.floor((availH - gapY * (rows - 1)) / rows);
    const coverW = Math.min(maxWByWidth, Math.floor(maxHByHeight / 1.5));
    const coverH = Math.round(coverW * 1.5);

    const usedCols =
      totalSlides === 1 ? Math.min(cols, Math.max(1, slideItems.length)) : cols;
    const usedRows =
      totalSlides === 1 ? Math.max(1, Math.ceil(slideItems.length / cols)) : rows;
    const gridW = usedCols * coverW + (usedCols - 1) * gapX;
    const gridH = usedRows * coverH + (usedRows - 1) * gapY;
    const startX = Math.floor((W - gridW) / 2);
    const startY = gridTop + Math.floor((availH - gridH) / 2);

    slideItems.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (coverW + gapX);
      const y = startY + row * (coverH + gapY);
      drawCanvasCoverTile(ctx, palette, item, images[i], x, y, coverW, coverH);
    });

    // Footer
    ctx.fillStyle = palette.muted;
    ctx.font = "600 18px Inter, 'Noto Sans JP', system-ui, sans-serif";
    const startNum = sliceStart + 1;
    const endNum = sliceStart + slideItems.length;
    const footerText =
      totalSlides > 1
        ? `Part ${safeSlide + 1} of ${totalSlides}  ·  Series ${startNum}–${endNum} of ${allItems.length}  ·  Personal Manga Library`
        : "Personal Manga Library";
    ctx.fillText(truncateCanvasText(ctx, footerText, W - padX * 2), padX, H - 28);

    return {
      W,
      H,
      cols,
      rows,
      coverW,
      coverH,
      slideIndex: safeSlide,
      totalSlides,
      startNum,
      endNum,
      slideCount: slideItems.length,
    };
  }

  function drawFullShelfToCanvas(canvas, items, palette, titleText, images) {
    const layout = computeFullShelfLayout(items.length);
    const {
      isWall,
      cols,
      baseW,
      scale: sf,
      W,
      H,
      gapX,
      headerH,
      coverW,
      coverH,
      gridW,
      gridOffsetX,
      rowStride,
    } = layout;

    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    const alignX = gridOffsetX;
    const alignW = gridW;
    const statsLine = buildShareStatsLine(items);

    // Header
    const titleFontPx = Math.max(
      18,
      Math.round((isWall ? (baseW >= 2200 ? 44 : 38) : 34) * sf)
    );
    const statsFontPx = Math.max(
      12,
      Math.round((isWall ? (baseW >= 2200 ? 24 : 21) : 19) * sf)
    );
    const titleY = Math.round((isWall ? 86 : 74) * sf);
    const statsY = Math.round((isWall ? 128 : 110) * sf);
    const dividerY = Math.round((isWall ? 156 : 132) * sf);

    ctx.fillStyle = palette.text;
    ctx.font = `800 ${titleFontPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    ctx.fillText(truncateCanvasText(ctx, titleText, alignW), alignX, titleY);

    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${statsFontPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    ctx.fillText(truncateCanvasText(ctx, statsLine, alignW), alignX, statsY);

    ctx.fillStyle = palette.border;
    ctx.fillRect(alignX, dividerY, alignW, Math.max(1, Math.round(2 * sf)));

    // Cover Grid (last row cleanly left-aligned at gridOffsetX like a real bookshelf)
    const captionTitlePx = Math.max(10, Math.round(13 * sf));
    const captionLineStep = Math.max(12, Math.round(16 * sf));
    const captionStatusPx = Math.max(9, Math.round(12 * sf));
    const captionTopOffset = Math.max(12, Math.round(18 * sf));

    items.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = alignX + col * (coverW + gapX);
      const y = headerH + row * rowStride;

      drawCanvasCoverTile(ctx, palette, item, images[i], x, y, coverW, coverH);

      if (!isWall) {
        ctx.fillStyle = palette.text;
        ctx.font = `600 ${captionTitlePx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        const titleLines = wrapCanvasText(ctx, getDisplayTitle(item), coverW, 2);
        titleLines.forEach((line, lineIdx) => {
          ctx.fillText(line, x, y + coverH + captionTopOffset + lineIdx * captionLineStep);
        });

        const statusY =
          y + coverH + captionTopOffset + Math.max(1, titleLines.length) * captionLineStep;
        ctx.fillStyle = palette.muted;
        ctx.font = `500 ${captionStatusPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        ctx.fillText(truncateCanvasText(ctx, getStatusMeta(item).pillText, coverW), x, statusY);
      }
    });

    // Footer
    const footerFontPx = Math.max(11, Math.round((isWall ? 20 : 16) * sf));
    const footerBottomPad = Math.max(12, Math.round((isWall ? 28 : 24) * sf));
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${footerFontPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    ctx.fillText(
      truncateCanvasText(ctx, "Personal Manga Library", alignW),
      alignX,
      H - footerBottomPad
    );

    return layout;
  }

  async function renderShareCanvas() {
    const token = ++shareRenderToken;
    const items = state.filteredItems;
    syncShareCarouselUi(items.length);

    const isSocial = state.shareLayout === "social";
    let targetItems = items;
    if (isSocial) {
      const { perSlide } = getSocialPagination(items.length);
      const start = state.shareSlideIndex * perSlide;
      targetItems = items.slice(start, start + perSlide);
    }

    const allCached = targetItems.every((item) => state.coverImageCache.has(item.slug));
    if (!allCached) {
      dom.shareRenderingIndicator.classList.remove("hidden");
    }

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    if (token !== shareRenderToken) return;

    const palette = getCanvasPalette();
    const titleText = dom.shareTitleInput.value.trim() || buildDefaultShareTitle();
    const canvas = dom.shareCanvas;

    const images = await resolveCoversInBatches(targetItems, 12);
    if (token !== shareRenderToken) return;

    if (isSocial) {
      const info = drawSocialSlideToCanvas(
        canvas,
        items,
        state.shareSlideIndex,
        palette,
        titleText,
        images
      );
      dom.shareHint.textContent =
        info.totalSlides > 1
          ? `${info.W}×${info.H} PNG · Slide ${info.slideIndex + 1} of ${info.totalSlides} (Series ${info.startNum}–${info.endNum} of ${items.length})`
          : `${info.W}×${info.H} PNG · All ${items.length} filtered series`;
    } else {
      const layout = drawFullShelfToCanvas(canvas, items, palette, titleText, images);
      dom.shareHint.textContent = layout.isWall
        ? `${layout.W}×${layout.H} PNG · All ${items.length} filtered series (${layout.cols}×${layout.rows} wall)`
        : `${layout.W}×${layout.H} PNG · All ${items.length} filtered series`;
    }

    dom.shareRenderingIndicator.classList.add("hidden");
  }

  function canvasToPngBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas export failed"));
      }, "image/png");
    });
  }

  function canUseNativeFileShare() {
    if (typeof navigator.canShare !== "function" || typeof File === "undefined") {
      return false;
    }
    try {
      const dummy = new File([""], "shelf.png", { type: "image/png" });
      return navigator.canShare({ files: [dummy] });
    } catch {
      return false;
    }
  }

  async function handleCopyShareImage() {
    try {
      if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
        showToast("Clipboard image copy is not supported in this browser.");
        return;
      }
      // Pass Promise directly into ClipboardItem to preserve Safari/iOS user gesture
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": canvasToPngBlob(dom.shareCanvas) }),
      ]);
      trackEvent("library_share_export", { method: "copy", layout: state.shareLayout });
      showToast("Shelf image copied to clipboard");
    } catch {
      showToast("Could not copy image to clipboard — try Download PNG.");
    }
  }

  function delayMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getActiveSlideFilename() {
    if (state.shareLayout === "social") {
      const { totalSlides } = getSocialPagination(state.filteredItems.length);
      if (totalSlides > 1) {
        const idx = Math.min(Math.max(0, state.shareSlideIndex), totalSlides - 1);
        return `manga-shelf-social-${idx + 1}of${totalSlides}.png`;
      }
    }
    return `manga-shelf-${state.shareLayout}.png`;
  }

  async function renderAllSocialSlideBlobs(items, onSlideProgress) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const { perSlide, totalSlides } = getSocialPagination(items.length);
    const palette = getCanvasPalette();
    const titleText = dom.shareTitleInput.value.trim() || buildDefaultShareTitle();
    const offscreen = document.createElement("canvas");
    const slides = [];

    for (let i = 0; i < totalSlides; i++) {
      if (typeof onSlideProgress === "function") {
        onSlideProgress(i + 1, totalSlides);
      }
      const slideItems = items.slice(i * perSlide, (i + 1) * perSlide);
      const images = await resolveCoversInBatches(slideItems, 12);
      drawSocialSlideToCanvas(offscreen, items, i, palette, titleText, images);
      const blob = await canvasToPngBlob(offscreen);
      slides.push({
        blob,
        filename: `manga-shelf-social-${i + 1}of${totalSlides}.png`,
      });
    }
    return slides;
  }

  async function handleDownloadShareImage() {
    try {
      const blob = await canvasToPngBlob(dom.shareCanvas);
      triggerBlobDownload(blob, getActiveSlideFilename());
      trackEvent("library_share_export", { method: "download", layout: state.shareLayout });
      showToast("PNG downloaded");
    } catch {
      showToast("Failed to export PNG.");
    }
  }

  async function handleDownloadAllShareImages() {
    if (state.shareExportBusy || state.shareLayout !== "social") return;
    const items = state.filteredItems;
    const { perSlide, totalSlides } = getSocialPagination(items.length);
    if (totalSlides <= 1) return;

    state.shareExportBusy = true;
    dom.shareDownloadAllBtn.disabled = true;
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const palette = getCanvasPalette();
      const titleText = dom.shareTitleInput.value.trim() || buildDefaultShareTitle();
      const offscreen = document.createElement("canvas");

      for (let i = 0; i < totalSlides; i++) {
        dom.shareDownloadAllLabel.textContent = `Exporting ${i + 1}/${totalSlides}…`;
        const slideItems = items.slice(i * perSlide, (i + 1) * perSlide);
        const images = await resolveCoversInBatches(slideItems, 12);
        drawSocialSlideToCanvas(offscreen, items, i, palette, titleText, images);
        const blob = await canvasToPngBlob(offscreen);
        if (i > 0) await delayMs(250);
        triggerBlobDownload(blob, `manga-shelf-social-${i + 1}of${totalSlides}.png`);
      }

      trackEvent("library_share_export", { method: "download_all", layout: state.shareLayout });
      showToast(`Downloaded all ${totalSlides} slides`);
    } catch {
      showToast("Failed to export all slides.");
    } finally {
      state.shareExportBusy = false;
      dom.shareDownloadAllBtn.disabled = false;
      syncShareCarouselUi(state.filteredItems.length);
    }
  }

  async function handleNativeShareImage() {
    if (state.shareExportBusy) return;
    const title = dom.shareTitleInput.value.trim() || "Manga Library Shelf";
    const items = state.filteredItems;
    const { totalSlides } = getSocialPagination(items.length);

    if (state.shareLayout === "social" && totalSlides > 1) {
      state.shareExportBusy = true;
      dom.shareNativeBtn.disabled = true;
      try {
        const slides = await renderAllSocialSlideBlobs(items);
        const files = slides.map(
          (s) => new File([s.blob], s.filename, { type: "image/png" })
        );
        let canShareAll = false;
        try {
          canShareAll =
            typeof navigator.canShare === "function" && navigator.canShare({ files });
        } catch {
          canShareAll = false;
        }

        const activeIndex = Math.min(Math.max(0, state.shareSlideIndex), files.length - 1);
        await navigator.share({
          title,
          files: canShareAll ? files : [files[activeIndex]],
        });
        trackEvent("library_share_export", { method: "native", layout: state.shareLayout });
      } catch (err) {
        if (err?.name !== "AbortError") {
          showToast("Native share unavailable on this device.");
        }
      } finally {
        state.shareExportBusy = false;
        dom.shareNativeBtn.disabled = false;
        syncShareCarouselUi(state.filteredItems.length);
      }
      return;
    }

    try {
      const blob = await canvasToPngBlob(dom.shareCanvas);
      const file = new File([blob], getActiveSlideFilename(), { type: "image/png" });
      await navigator.share({
        title,
        files: [file],
      });
      trackEvent("library_share_export", { method: "native", layout: state.shareLayout });
    } catch (err) {
      if (err?.name !== "AbortError") {
        showToast("Native share unavailable on this device.");
      }
    }
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------------------------------------------------------------------------
  // Hidden Personal "Manga Wrapped" View (#wrapped=YYYY or triple-click year)
  // ---------------------------------------------------------------------------

  function getAvailableWrappedYears() {
    return Object.keys(state.wrappedLog || {})
      .filter((k) => /^\d{4}$/.test(k))
      .sort((a, b) => Number(b) - Number(a));
  }

  function computeWrappedStats(yearKey) {
    const bucket = state.wrappedLog?.[yearKey];
    if (!bucket) return null;

    const newSeries = Array.isArray(bucket.new_series) ? bucket.new_series : [];
    const volumesAdded = Array.isArray(bucket.volumes_added) ? bucket.volumes_added : [];
    const seriesCompleted = Array.isArray(bucket.series_completed) ? bucket.series_completed : [];

    let totalVolumes = 0;
    const artistVols = new Map();
    const creatorVols = new Map();
    const mosaicMap = new Map();

    const recordAuthor = (map, key, vols) => {
      if (!key) return;
      map.set(key, (map.get(key) || 0) + vols);
    };

    for (const ev of newSeries) {
      const vols = Number(ev.volumes_added) || 0;
      totalVolumes += vols;
      recordAuthor(artistVols, ev.art_author, vols);
      recordAuthor(creatorVols, ev.original_creator, vols);
      if (ev.slug) {
        mosaicMap.set(ev.slug, {
          slug: ev.slug,
          title: ev.title_en || ev.title_jp || ev.slug,
          art_author: ev.art_author || "",
          badge: `+${vols} vols`,
        });
      }
    }

    for (const ev of volumesAdded) {
      const delta = Number(ev.delta) || 0;
      totalVolumes += delta;
      recordAuthor(artistVols, ev.art_author, delta);
      recordAuthor(creatorVols, ev.original_creator, delta);
      if (ev.slug) {
        const existing = mosaicMap.get(ev.slug);
        mosaicMap.set(ev.slug, {
          slug: ev.slug,
          title: ev.title_en || ev.title_jp || ev.slug,
          art_author: ev.art_author || "",
          badge: existing ? existing.badge : `+${delta} vols`,
        });
      }
    }

    for (const ev of seriesCompleted) {
      if (ev.slug && !mosaicMap.has(ev.slug)) {
        mosaicMap.set(ev.slug, {
          slug: ev.slug,
          title: ev.title_en || ev.title_jp || ev.slug,
          art_author: ev.art_author || "",
          badge: "Completed",
        });
      }
    }

    const pickTop = (map) => {
      let bestName = "—";
      let bestVols = 0;
      for (const [name, vols] of map.entries()) {
        if (vols > bestVols) {
          bestName = name;
          bestVols = vols;
        }
      }
      return { name: bestName, vols: bestVols };
    };

    return {
      yearKey,
      totalVolumes,
      newSeriesCount: newSeries.length,
      completedCount: seriesCompleted.length,
      topArtist: pickTop(artistVols),
      topCreator: pickTop(creatorVols),
      mosaicItems: [...mosaicMap.values()],
    };
  }

  function openWrappedModal(requestedYear) {
    const years = getAvailableWrappedYears();
    const chosenYear =
      requestedYear && /^\d{4}$/.test(requestedYear)
        ? requestedYear
        : years[0] || String(new Date().getFullYear());

    state.wrappedYear = chosenYear;
    updateHashFromState();

    // Year selector if multiple years exist
    if (years.length > 0) {
      const frag = document.createDocumentFragment();
      const optionYears = years.includes(chosenYear) ? years : [chosenYear, ...years];
      for (const yr of optionYears) {
        const opt = document.createElement("option");
        opt.value = yr;
        opt.textContent = yr;
        frag.appendChild(opt);
      }
      dom.wrappedYearSelect.replaceChildren(frag);
      dom.wrappedYearSelect.value = chosenYear;
      dom.wrappedYearSelect.classList.remove("hidden");
    } else {
      dom.wrappedYearSelect.classList.add("hidden");
    }

    captureFocusBeforeModal();
    renderWrappedBody(chosenYear);
    dom.wrappedModal.classList.remove("hidden");
    updateBodyScrollLock();
    dom.wrappedModalClose.focus();
  }

  function renderWrappedBody(yearKey) {
    dom.wrappedTitle.textContent = `Manga Wrapped · ${yearKey}`;
    const stats = computeWrappedStats(yearKey);

    if (!stats || (stats.totalVolumes === 0 && stats.newSeriesCount === 0 && stats.completedCount === 0)) {
      dom.wrappedExportBtn.classList.add("hidden");
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const h3 = document.createElement("h3");
      h3.textContent = `No Wrapped entries logged for ${yearKey} yet`;
      const p = document.createElement("p");
      p.textContent =
        "Annual tracking records new series, volume additions, and completions in data/wrapped_log.json starting in 2027.";
      empty.append(h3, p);
      dom.wrappedBody.replaceChildren(empty);
      return;
    }

    dom.wrappedExportBtn.classList.remove("hidden");

    const kpiRow = document.createElement("div");
    kpiRow.className = "wrapped-kpi-row";

    const cards = [
      {
        label: "Volumes Acquired",
        value: stats.totalVolumes.toLocaleString(),
        sub: `Added in ${yearKey}`,
      },
      {
        label: "New Series Started",
        value: stats.newSeriesCount.toLocaleString(),
        sub: "First added to shelf",
      },
      {
        label: "Series Completed",
        value: stats.completedCount.toLocaleString(),
        sub: "Finished runs",
      },
      {
        label: "Top Artist Collected",
        value: stats.topArtist.name,
        sub:
          stats.topCreator.name !== "—" && stats.topCreator.name !== stats.topArtist.name
            ? `${stats.topArtist.vols} vols · Top Creator: ${stats.topCreator.name}`
            : `${stats.topArtist.vols} volumes collected`,
      },
    ];

    for (const c of cards) {
      const card = document.createElement("div");
      card.className = "wrapped-stat-card";
      const lbl = document.createElement("div");
      lbl.className = "wrapped-stat-label";
      lbl.textContent = c.label;
      const val = document.createElement("div");
      val.className = "wrapped-stat-value tabular-nums";
      val.textContent = c.value;
      const sub = document.createElement("div");
      sub.className = "wrapped-stat-sub";
      sub.textContent = c.sub;
      card.append(lbl, val, sub);
      kpiRow.appendChild(card);
    }

    const heading = document.createElement("h3");
    heading.className = "section-mini-label";
    heading.textContent = `Series Collected & Updated in ${yearKey} (${stats.mosaicItems.length})`;

    const mosaic = document.createElement("div");
    mosaic.className = "wrapped-mosaic-grid";
    for (const m of stats.mosaicItems) {
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "wrapped-mosaic-item";
      tile.title = m.title;
      tile.setAttribute("aria-label", `${m.title} (${m.badge})`);
      const pseudoItem = { slug: m.slug, Art_author: m.art_author };
      tile.appendChild(createProgressiveCoverImage(pseudoItem, m.title, { lazy: true }));

      const badge = document.createElement("span");
      badge.className = "wrapped-mosaic-badge tabular-nums";
      badge.textContent = m.badge;
      tile.appendChild(badge);

      tile.addEventListener("click", () => {
        if (state.items.some((x) => x.slug === m.slug)) {
          closeWrappedModal();
          openDetailModal(m.slug);
        }
      });
      mosaic.appendChild(tile);
    }

    dom.wrappedBody.replaceChildren(kpiRow, heading, mosaic);
  }

  async function handleExportWrappedPng() {
    const yearKey = state.wrappedYear;
    const stats = computeWrappedStats(yearKey);
    if (!stats) return;

    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }

      const palette = getCanvasPalette();
      const canvas = dom.wrappedCanvas;
      const ctx = canvas.getContext("2d");
      const W = 1200;
      const H = 1500;
      canvas.width = W;
      canvas.height = H;

      const mosaicItems = stats.mosaicItems.slice(0, 18);
      const images = await resolveCoversInBatches(
        mosaicItems.map((m) => ({ slug: m.slug })),
        12
      );

      ctx.fillStyle = palette.bg;
      ctx.fillRect(0, 0, W, H);

      const padX = 64;
      ctx.fillStyle = palette.accent;
      ctx.font = "700 18px Inter, 'Noto Sans JP', system-ui, sans-serif";
      ctx.fillText("ANNUAL COLLECTION RECAP", padX, 74);

      ctx.fillStyle = palette.text;
      ctx.font = "800 52px Inter, 'Noto Sans JP', system-ui, sans-serif";
      ctx.fillText(`Manga Wrapped ${yearKey}`, padX, 134);

      // 4 Stat boxes
      const boxW = Math.floor((W - padX * 2 - 20 * 3) / 4);
      const boxH = 112;
      const boxY = 172;
      const statDefs = [
        ["VOLUMES ACQUIRED", String(stats.totalVolumes)],
        ["NEW SERIES", String(stats.newSeriesCount)],
        ["COMPLETED", String(stats.completedCount)],
        ["TOP ARTIST", stats.topArtist.name],
      ];

      statDefs.forEach(([label, val], i) => {
        const bx = padX + i * (boxW + 20);
        ctx.fillStyle = palette.surface;
        drawRoundedRect(ctx, bx, boxY, boxW, boxH, 12);
        ctx.fill();
        ctx.strokeStyle = palette.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = palette.muted;
        ctx.font = "700 13px Inter, 'Noto Sans JP', system-ui, sans-serif";
        ctx.fillText(label, bx + 18, boxY + 34);

        ctx.fillStyle = palette.text;
        ctx.font = "800 28px Inter, 'Noto Sans JP', system-ui, sans-serif";
        ctx.fillText(truncateCanvasText(ctx, val, boxW - 36), bx + 18, boxY + 80);
      });

      // Cover Mosaic (6x3)
      const cols = 6;
      const gap = 18;
      const coverW = Math.floor((W - padX * 2 - gap * (cols - 1)) / cols);
      const coverH = Math.round(coverW * 1.5);
      const startY = 330;

      mosaicItems.forEach((m, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = padX + col * (coverW + gap);
        const y = startY + row * (coverH + gap);
        drawCanvasCoverTile(
          ctx,
          palette,
          { slug: m.slug, Title_en: m.title, Title: m.title, Art_author: m.art_author },
          images[i],
          x,
          y,
          coverW,
          coverH
        );
      });

      ctx.fillStyle = palette.muted;
      ctx.font = "600 18px Inter, 'Noto Sans JP', system-ui, sans-serif";
      ctx.fillText(`Personal Manga Library · ${yearKey}`, padX, H - 38);

      const blob = await canvasToPngBlob(canvas);
      triggerBlobDownload(blob, `manga-wrapped-${yearKey}.png`);
      showToast(`Exported Manga Wrapped ${yearKey} PNG`);
    } catch {
      showToast("Failed to export Wrapped PNG.");
    }
  }

  function closeWrappedModal() {
    if (dom.wrappedModal.classList.contains("hidden")) return;
    dom.wrappedModal.classList.add("hidden");
    state.wrappedYear = null;
    updateHashFromState();
    updateBodyScrollLock();
    restoreFocusAfterModal();
  }

  // ---------------------------------------------------------------------------
  // Clipboard Helpers, Deep Link Handling & Events
  // ---------------------------------------------------------------------------

  async function copyMissingVolumesList() {
    const missingLines = [];
    for (const item of state.filteredItems) {
      if (item.Status !== "Incomplete") continue;
      const missing = Math.max(0, item.Volumes_total - item.Volumes_owned);
      if (missing <= 0) continue;
      const title = getDisplayTitle(item);
      missingLines.push(`${title} — ${item.Volumes_owned}/${item.Volumes_total} (${missing} missing)`);
    }

    if (missingLines.length === 0) {
      showToast("No missing volumes in the current view.");
      return;
    }

    try {
      await navigator.clipboard.writeText(missingLines.join("\n"));
      showToast(`Copied ${missingLines.length} series with missing volumes`);
    } catch {
      showToast("Could not access clipboard.");
    }
  }

  async function copyDirectSeriesLink() {
    if (!state.activeModalSlug) return;
    const url = `${window.location.origin}${window.location.pathname}#manga=${encodeURIComponent(state.activeModalSlug)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Direct link copied to clipboard");
    } catch {
      showToast("Could not copy link.");
    }
  }

  function resetAllFilters() {
    clearTimeout(searchDebounceTimer);
    lastTrackedSearch = "";
    state.inProgressOnly = false;
    state.recentOnly = false;
    state.status = "all";
    state.creator = "all";
    state.artist = "all";
    state.search = "";
    state.sort = "year-asc";
    syncControlsFromState();
    applyFiltersAndRender();
  }

  function getActiveModal() {
    if (!dom.wrappedModal.classList.contains("hidden")) return dom.wrappedModal;
    if (!dom.shareModal.classList.contains("hidden")) return dom.shareModal;
    if (!dom.detailModal.classList.contains("hidden")) return dom.detailModal;
    return null;
  }

  function captureFocusBeforeModal() {
    if (!getActiveModal() && document.activeElement instanceof HTMLElement) {
      lastFocusedElement = document.activeElement;
    }
  }

  function restoreFocusAfterModal() {
    if (getActiveModal()) return;
    if (lastFocusedElement && lastFocusedElement.isConnected) {
      lastFocusedElement.focus();
    }
    lastFocusedElement = null;
  }

  function trapModalFocus(e) {
    const activeModal = getActiveModal();
    if (!activeModal) return;

    const focusables = [
      ...activeModal.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ),
    ].filter((el) => !el.classList.contains("hidden") && el.offsetParent !== null);

    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (e.shiftKey) {
      if (document.activeElement === first || !activeModal.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !activeModal.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }

  function updateBodyScrollLock() {
    const anyOpen = Boolean(getActiveModal());
    document.body.classList.toggle("modal-open", anyOpen);
  }

  function showToast(message) {
    dom.toast.textContent = message;
    dom.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      dom.toast.classList.add("hidden");
    }, 2600);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function handleDeepLinkAfterLoad() {
    if (state.wrappedYear && dom.wrappedModal.classList.contains("hidden")) {
      openWrappedModal(state.wrappedYear);
    } else if (state.activeModalSlug && dom.detailModal.classList.contains("hidden")) {
      openDetailModal(state.activeModalSlug);
    }
  }

  function bindEvents() {
    dom.themeToggleBtn.addEventListener("click", () => {
      setTheme(state.theme === "dark" ? "light" : "dark", true);
      trackEvent("library_theme_toggle", { theme: state.theme });
    });

    dom.langSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lang]");
      if (!btn) return;
      const changed = btn.dataset.lang !== state.lang;
      state.lang = btn.dataset.lang;
      syncControlsFromState();
      applyFiltersAndRender();
      if (changed) {
        trackEvent("library_view_option", { control: "lang", value: state.lang });
      }
    });

    dom.viewSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-view]");
      if (!btn) return;
      const changed = btn.dataset.view !== state.view;
      state.view = btn.dataset.view;
      syncControlsFromState();
      renderShelf();
      updateHashFromState();
      if (changed) {
        trackEvent("library_view_option", { control: "view", value: state.view });
      }
    });

    dom.creatorSortBar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-creator-sort]");
      if (!btn) return;
      state.creatorSort = btn.dataset.creatorSort;
      dom.creatorSortBar.querySelectorAll(".text-toggle").forEach((b) => {
        const active = b.dataset.creatorSort === state.creatorSort;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      renderShelf();
    });

    dom.inProgressPill.addEventListener("click", () => {
      state.inProgressOnly = !state.inProgressOnly;
      if (state.inProgressOnly && state.status === "Complete") {
        state.status = "all";
      }
      syncControlsFromState();
      applyFiltersAndRender();
      trackEvent("library_filter_change", { filter: "in_progress", value: state.inProgressOnly });
    });

    dom.copyMissingBtn.addEventListener("click", copyMissingVolumesList);

    dom.mobileFilterToggle.addEventListener("click", () => {
      const isOpen = dom.filterBar.classList.toggle("is-open");
      dom.mobileFilterToggle.setAttribute("aria-expanded", String(isOpen));
    });

    dom.searchInput.addEventListener("input", () => {
      state.search = dom.searchInput.value;
      dom.searchClearBtn.classList.toggle("hidden", !state.search);
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(() => {
        applyFiltersAndRender();
        const trimmed = state.search.trim();
        if (trimmed.length >= 2 && trimmed !== lastTrackedSearch) {
          lastTrackedSearch = trimmed;
          trackEvent("library_search", { has_results: state.filteredItems.length > 0 });
        } else if (!trimmed) {
          lastTrackedSearch = "";
        }
      }, 120);
    });

    dom.searchClearBtn.addEventListener("click", () => {
      clearTimeout(searchDebounceTimer);
      lastTrackedSearch = "";
      state.search = "";
      dom.searchInput.value = "";
      dom.searchClearBtn.classList.add("hidden");
      applyFiltersAndRender();
      dom.searchInput.focus();
    });

    dom.statusFilter.addEventListener("change", () => {
      state.status = dom.statusFilter.value;
      if (state.status === "Complete") {
        state.inProgressOnly = false;
      }
      syncControlsFromState();
      applyFiltersAndRender();
      trackEvent("library_filter_change", { filter: "status", value: state.status });
    });

    dom.creatorFilter.addEventListener("change", () => {
      state.creator = dom.creatorFilter.value;
      applyFiltersAndRender();
      trackEvent("library_filter_change", { filter: "creator", value: state.creator });
    });

    dom.artistFilter.addEventListener("change", () => {
      state.artist = dom.artistFilter.value;
      applyFiltersAndRender();
      trackEvent("library_filter_change", { filter: "artist", value: state.artist });
    });

    dom.recentFilter.addEventListener("change", () => {
      state.recentOnly = dom.recentFilter.value === "recent";
      applyFiltersAndRender();
      trackEvent("library_filter_change", { filter: "recent", value: dom.recentFilter.value });
    });

    dom.sortSelect.addEventListener("change", () => {
      state.sort = dom.sortSelect.value;
      applyFiltersAndRender();
      trackEvent("library_view_option", { control: "sort", value: state.sort });
    });

    dom.resetFiltersBtn.addEventListener("click", resetAllFilters);

    // Detail Modal Events
    dom.detailModalClose.addEventListener("click", closeDetailModal);
    dom.detailModal.addEventListener("click", (e) => {
      if (e.target === dom.detailModal) closeDetailModal();
    });
    dom.copyDirectLinkBtn.addEventListener("click", copyDirectSeriesLink);

    // Share Modal Events
    dom.openShareBtn.addEventListener("click", openShareModal);
    dom.shareModalClose.addEventListener("click", closeShareModal);
    dom.shareModal.addEventListener("click", (e) => {
      if (e.target === dom.shareModal) closeShareModal();
    });
    dom.shareTitleInput.addEventListener("input", () => {
      state.shareTitleDirty = true;
      clearTimeout(shareTitleDebounceTimer);
      shareTitleDebounceTimer = setTimeout(() => {
        renderShareCanvas();
      }, 180);
    });
    dom.shareLayoutSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-layout]");
      if (!btn) return;
      state.shareLayout = btn.dataset.layout;
      state.shareSlideIndex = 0;
      dom.shareLayoutSwitcher.querySelectorAll(".seg-btn").forEach((b) => {
        const active = b.dataset.layout === state.shareLayout;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      renderShareCanvas();
    });
    dom.exportPrevBtn.addEventListener("click", () => {
      if (state.shareSlideIndex <= 0) return;
      state.shareSlideIndex--;
      renderShareCanvas();
      if (dom.exportPrevBtn.disabled && document.activeElement === dom.exportPrevBtn) {
        dom.exportNextBtn.focus();
      }
    });
    dom.exportNextBtn.addEventListener("click", () => {
      const { totalSlides } = getSocialPagination(state.filteredItems.length);
      if (state.shareSlideIndex >= totalSlides - 1) return;
      state.shareSlideIndex++;
      renderShareCanvas();
      if (dom.exportNextBtn.disabled && document.activeElement === dom.exportNextBtn) {
        dom.exportPrevBtn.focus();
      }
    });
    dom.shareCopyBtn.addEventListener("click", handleCopyShareImage);
    dom.shareDownloadBtn.addEventListener("click", handleDownloadShareImage);
    dom.shareDownloadAllBtn.addEventListener("click", handleDownloadAllShareImages);
    dom.shareNativeBtn.addEventListener("click", handleNativeShareImage);

    // Wrapped Modal & Secret Triple-Click Trigger
    dom.wrappedModalClose.addEventListener("click", closeWrappedModal);
    dom.wrappedModal.addEventListener("click", (e) => {
      if (e.target === dom.wrappedModal) closeWrappedModal();
    });
    dom.wrappedYearSelect.addEventListener("change", () => {
      state.wrappedYear = dom.wrappedYearSelect.value;
      updateHashFromState();
      renderWrappedBody(state.wrappedYear);
    });
    dom.wrappedExportBtn.addEventListener("click", handleExportWrappedPng);

    let yearClicks = 0;
    let yearClickResetTimer = null;
    dom.copyrightYear.addEventListener("click", () => {
      yearClicks++;
      clearTimeout(yearClickResetTimer);
      yearClickResetTimer = setTimeout(() => {
        yearClicks = 0;
      }, 1200);
      if (yearClicks >= 3) {
        yearClicks = 0;
        openWrappedModal();
      }
    });

    // Global Escape, Focus Trap & Hashchange
    document.addEventListener("keydown", (e) => {
      if (e.key === "Tab") {
        trapModalFocus(e);
        return;
      }
      if (e.key !== "Escape") return;
      if (!dom.wrappedModal.classList.contains("hidden")) {
        closeWrappedModal();
      } else if (!dom.shareModal.classList.contains("hidden")) {
        closeShareModal();
      } else if (!dom.detailModal.classList.contains("hidden")) {
        closeDetailModal();
      }
    });

    window.addEventListener("hashchange", () => {
      parseHashIntoState();
      syncControlsFromState();
      applyFiltersAndRender();
      if (state.wrappedYear) {
        openWrappedModal(state.wrappedYear);
      } else {
        dom.wrappedModal.classList.add("hidden");
        if (state.activeModalSlug) {
          openDetailModal(state.activeModalSlug);
        } else {
          dom.detailModal.classList.add("hidden");
        }
      }
      updateBodyScrollLock();
    });
  }

  // ---------------------------------------------------------------------------
  // Bootstrap
  // ---------------------------------------------------------------------------

  function init() {
    ["manga_library_rows_cache_v1", "manga_library_meta_cache_v1", "manga_library_wrapped_cache_v1"].forEach((k) => {
      try { localStorage.removeItem(k); } catch {}
    });
    cacheDom();
    dom.copyrightYear.textContent = String(new Date().getFullYear());
    initTheme();
    parseHashIntoState();
    syncControlsFromState();
    bindEvents();

    const hadCache = hydrateFromCache();
    if (hadCache) {
      handleDeepLinkAfterLoad();
    }
    loadLiveData(hadCache);
  }

  document.addEventListener("DOMContentLoaded", init);
})();
