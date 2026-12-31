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

  const SOCIAL_RATIO_CONFIG = {
    "16:9": {
      label: "16:9",
      fileTag: "16x9",
      W: 1920,
      H: 1080,
      padX: 68,
      titlePx: 40,
      statsPx: 21,
      titleY: 76,
      statsY: 114,
      dividerY: 138,
      gridTop: 160,
      footerPad: 56,
      footerYOffset: 28,
      footerPx: 18,
      noTitles: { cols: 8, rows: 3, gapX: 20, gapY: 20 },
      withTitles: { cols: 7, rows: 2, gapX: 24, gapY: 22 },
    },
    "4:5": {
      label: "4:5",
      fileTag: "4x5",
      W: 1440,
      H: 1800,
      padX: 60,
      titlePx: 38,
      statsPx: 20,
      titleY: 76,
      statsY: 114,
      dividerY: 140,
      gridTop: 166,
      footerPad: 62,
      footerYOffset: 30,
      footerPx: 18,
      noTitles: { cols: 5, rows: 4, gapX: 22, gapY: 22 },
      withTitles: { cols: 4, rows: 4, gapX: 24, gapY: 20 },
    },
    "1:1": {
      label: "1:1",
      fileTag: "1x1",
      W: 1600,
      H: 1600,
      padX: 64,
      titlePx: 38,
      statsPx: 20,
      titleY: 76,
      statsY: 114,
      dividerY: 140,
      gridTop: 164,
      footerPad: 58,
      footerYOffset: 28,
      footerPx: 18,
      noTitles: { cols: 5, rows: 4, gapX: 22, gapY: 20 },
      withTitles: { cols: 5, rows: 3, gapX: 24, gapY: 22 },
    },
    "9:16": {
      label: "9:16",
      fileTag: "9x16",
      W: 1080,
      H: 1920,
      padX: 52,
      titlePx: 34,
      statsPx: 18,
      titleY: 76,
      statsY: 112,
      dividerY: 136,
      gridTop: 160,
      footerPad: 62,
      footerYOffset: 30,
      footerPx: 16,
      noTitles: { cols: 4, rows: 5, gapX: 18, gapY: 18 },
      withTitles: { cols: 3, rows: 4, gapX: 22, gapY: 20 },
    },
  };

  const SERIES_RATIO_CONFIG = {
    "16:9": { label: "16:9", fileTag: "16x9", W: 1600, H: 900 },
    "4:5": { label: "4:5", fileTag: "4x5", W: 1200, H: 1500 },
  };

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
    shareTarget: "shelf", // shelf | series
    shareSeriesItem: null,
    shareLayout: "social", // social | full
    shareAspectRatio: "16:9", // 16:9 | 4:5 | 1:1 | 9:16
    shareSeriesRatio: "16:9", // 16:9 | 4:5
    shareSeriesTitles: {
      en: true,
      romaji: false,
      it: false,
      ja: true,
    },
    shareSeriesTitlesCustomized: false,
    shareSeriesFields: {
      credits: true,
      status: true,
      meta: true,
      synopsis: true,
    },
    shareShowTitles: null, // null (auto) | true | false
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
    dom.detailExportBtn = document.getElementById("detail-export-btn");
    dom.copyDirectLinkBtn = document.getElementById("copy-direct-link-btn");

    // Share Modal
    dom.shareModal = document.getElementById("share-modal");
    dom.shareModalTitle = document.getElementById("share-modal-title");
    dom.shareModalClose = document.getElementById("share-modal-close");
    dom.exportControlsBar = document.getElementById("export-controls-bar");
    dom.shareTitleField = document.getElementById("share-title-field");
    dom.shareTitleInput = document.getElementById("share-title-input");
    dom.shareLayoutField = document.getElementById("share-layout-field");
    dom.shareLayoutSwitcher = document.getElementById("share-layout-switcher");
    dom.exportOptionsRow = document.getElementById("export-options-row");
    dom.exportRatioField = document.getElementById("export-ratio-field");
    dom.exportRatioSwitcher = document.getElementById("export-ratio-switcher");
    dom.exportSeriesRatioField = document.getElementById("export-series-ratio-field");
    dom.exportSeriesRatioSwitcher = document.getElementById("export-series-ratio-switcher");
    dom.exportSeriesTitles = document.getElementById("export-series-titles");
    dom.exportSeriesTitlesGroup = document.getElementById("export-series-titles-group");
    dom.exportSeriesFields = document.getElementById("export-series-fields");
    dom.exportSeriesFieldsGroup = document.getElementById("export-series-fields-group");
    dom.exportToggleWrap = document.getElementById("export-toggle-wrap");
    dom.shareShowTitles = document.getElementById("share-show-titles");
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
  // Share Shelf & Single-Series Image Generator (Canvas PNG Export)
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

  function resolveShowTitles(itemCount = state.filteredItems.length, layout = state.shareLayout) {
    if (state.shareShowTitles !== null) {
      return Boolean(state.shareShowTitles);
    }
    if (layout === "full") {
      return itemCount <= 18;
    }
    return itemCount <= 24;
  }

  function getSocialRatioConfig(ratio = state.shareAspectRatio) {
    return SOCIAL_RATIO_CONFIG[ratio] || SOCIAL_RATIO_CONFIG["16:9"];
  }

  function getSeriesRatioConfig(ratio = state.shareSeriesRatio) {
    return SERIES_RATIO_CONFIG[ratio] || SERIES_RATIO_CONFIG["16:9"];
  }

  function getSocialPagination(
    itemCount,
    ratio = state.shareAspectRatio,
    showTitles = resolveShowTitles(itemCount, "social")
  ) {
    const count = Math.max(0, itemCount);
    const cfg = getSocialRatioConfig(ratio);
    const preset = showTitles ? cfg.withTitles : cfg.noTitles;
    const cols = preset.cols;
    const rows = preset.rows;
    const perSlide = cols * rows;
    const totalSlides = Math.max(1, Math.ceil(count / perSlide));
    return { cols, rows, perSlide, totalSlides, showTitles, cfg, preset };
  }

  function computeFullShelfLayout(itemCount, showTitles = resolveShowTitles(itemCount, "full")) {
    const count = Math.max(0, itemCount);
    const isWall = count > 18;
    const cols = isWall
      ? Math.min(16, Math.max(8, Math.round(Math.sqrt(count * 1.5))))
      : count > 0
      ? Math.min(6, Math.max(3, count))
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
        ? Math.max(4, Math.round((showTitles ? 14 : 16) * scale))
        : Math.max(6, Math.round(18 * scale));
      const headerH = isWall
        ? Math.max(80, Math.round(190 * scale))
        : Math.max(80, Math.round(160 * scale));
      const footerH = isWall
        ? Math.max(32, Math.round(70 * scale))
        : Math.max(32, Math.round(64 * scale));

      const availW = W - padX * 2 - gapX * (cols - 1);
      const coverW = Math.max(12, Math.floor(availW / cols));
      const coverH = Math.max(18, Math.round(coverW * 1.5));

      let captionTitlePx = 0;
      let captionLineStep = 0;
      let captionTopOffset = 0;
      let captionStatusPx = 0;
      let showStatusLine = false;
      let captionH = 0;

      if (showTitles) {
        captionTitlePx = Math.max(8, Math.min(18, Math.round(coverW * 0.088)));
        captionLineStep = Math.max(10, Math.round(captionTitlePx * 1.24));
        captionTopOffset = Math.max(10, Math.round(captionTitlePx * 1.15));
        showStatusLine = !isWall && coverW >= 140;
        captionStatusPx = showStatusLine ? Math.max(9, Math.round(captionTitlePx * 0.88)) : 0;
        captionH = showStatusLine
          ? captionTopOffset +
            2 * captionLineStep +
            Math.round(captionStatusPx * 1.2) +
            Math.max(2, Math.round(4 * scale))
          : captionTopOffset + captionLineStep + Math.round(captionTitlePx * 0.55);
      }

      const gridW = cols * coverW + (cols - 1) * gapX;
      const gridOffsetX = Math.floor((W - gridW) / 2);
      const rowStride = coverH + captionH + gapY;
      const gridH = rows * (coverH + captionH) + Math.max(0, rows - 1) * gapY;
      const H = headerH + gridH + footerH;

      return {
        isWall,
        showTitles,
        showStatusLine,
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
        captionTitlePx,
        captionLineStep,
        captionTopOffset,
        captionStatusPx,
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
    const isShelfSocial = state.shareTarget === "shelf" && state.shareLayout === "social";
    const { totalSlides } = getSocialPagination(itemCount);
    state.shareSlideIndex = Math.min(Math.max(0, state.shareSlideIndex), totalSlides - 1);
    const showCarousel = isShelfSocial && totalSlides > 1;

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

  function initDefaultSeriesTitles() {
    const activeLang = ["en", "romaji", "it", "ja"].includes(state.lang) ? state.lang : "en";
    state.shareSeriesTitles = {
      en: activeLang === "en",
      romaji: activeLang === "romaji",
      it: activeLang === "it",
      ja: true,
    };
  }

  function syncShareModalUi() {
    const isSeries = state.shareTarget === "series";

    dom.shareModalTitle.textContent = isSeries ? "Share Series Card" : "Share Shelf Image";
    dom.exportControlsBar.classList.toggle("hidden", isSeries);
    dom.shareTitleField.classList.toggle("hidden", isSeries);
    dom.shareLayoutField.classList.toggle("hidden", isSeries);
    dom.exportRatioField.classList.toggle("hidden", isSeries || state.shareLayout !== "social");
    dom.exportSeriesRatioField.classList.toggle("hidden", !isSeries);
    dom.exportSeriesTitles.classList.toggle("hidden", !isSeries);
    dom.exportSeriesFields.classList.toggle("hidden", !isSeries);
    dom.exportToggleWrap.classList.toggle("hidden", isSeries);

    dom.shareLayoutSwitcher.querySelectorAll(".seg-btn").forEach((b) => {
      const active = b.dataset.layout === state.shareLayout;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });

    dom.exportRatioSwitcher.querySelectorAll(".export-ratio-btn").forEach((b) => {
      const active = b.dataset.ratio === state.shareAspectRatio;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });

    dom.exportSeriesRatioSwitcher.querySelectorAll(".export-ratio-btn").forEach((b) => {
      const active = b.dataset.seriesRatio === state.shareSeriesRatio;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });

    if (isSeries) {
      dom.exportSeriesTitlesGroup.querySelectorAll("[data-series-title]").forEach((input) => {
        const langKey = input.dataset.seriesTitle;
        const checked = Boolean(state.shareSeriesTitles[langKey]);
        input.checked = checked;
        const chip = input.closest(".export-field-chip");
        if (chip) chip.classList.toggle("is-checked", checked);
      });
      dom.exportSeriesFieldsGroup.querySelectorAll("[data-series-field]").forEach((input) => {
        const key = input.dataset.seriesField;
        const checked = Boolean(state.shareSeriesFields[key]);
        input.checked = checked;
        const chip = input.closest(".export-field-chip");
        if (chip) chip.classList.toggle("is-checked", checked);
      });
    } else {
      dom.shareShowTitles.checked = resolveShowTitles();
    }

    syncShareCarouselUi(state.filteredItems.length);
  }

  function openShareModal() {
    captureFocusBeforeModal();
    state.shareTarget = "shelf";
    state.shareSeriesItem = null;
    state.shareTitleDirty = false;
    state.shareSlideIndex = 0;
    dom.shareTitleInput.value = buildDefaultShareTitle();
    dom.shareNativeBtn.classList.toggle("hidden", !canUseNativeFileShare());
    syncShareModalUi();
    dom.shareModal.classList.remove("hidden");
    updateBodyScrollLock();
    dom.shareModalClose.focus();
    renderShareCanvas();
  }

  function openSeriesShareModal(item) {
    if (!item) return;
    captureFocusBeforeModal();
    state.shareTarget = "series";
    state.shareSeriesItem = item;
    state.shareSlideIndex = 0;
    if (!state.shareSeriesTitlesCustomized) {
      initDefaultSeriesTitles();
    }
    dom.shareNativeBtn.classList.toggle("hidden", !canUseNativeFileShare());
    syncShareModalUi();
    dom.shareModal.classList.remove("hidden");
    updateBodyScrollLock();
    dom.shareModalClose.focus();
    renderShareCanvas();
  }

  function closeShareModal() {
    if (dom.shareModal.classList.contains("hidden")) return;
    clearTimeout(shareTitleDebounceTimer);
    dom.shareModal.classList.add("hidden");
    state.shareSeriesItem = null;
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

  function drawSocialSlideToCanvas(
    canvas,
    allItems,
    slideIndex,
    palette,
    titleText,
    images,
    ratio = state.shareAspectRatio,
    showTitles = resolveShowTitles(allItems.length, "social")
  ) {
    const { cols, rows, perSlide, totalSlides, cfg, preset } = getSocialPagination(
      allItems.length,
      ratio,
      showTitles
    );
    const W = cfg.W;
    const H = cfg.H;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const safeSlide = Math.min(Math.max(0, slideIndex), totalSlides - 1);
    const sliceStart = safeSlide * perSlide;
    const slideItems = allItems.slice(sliceStart, sliceStart + perSlide);

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    // Header
    const padX = cfg.padX;
    ctx.fillStyle = palette.text;
    ctx.font = `800 ${cfg.titlePx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    ctx.fillText(truncateCanvasText(ctx, titleText, W - padX * 2), padX, cfg.titleY);

    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${cfg.statsPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    const statsLine = buildShareStatsLine(allItems);
    ctx.fillText(truncateCanvasText(ctx, statsLine, W - padX * 2), padX, cfg.statsY);

    // Divider
    ctx.fillStyle = palette.border;
    ctx.fillRect(padX, cfg.dividerY, W - padX * 2, 2);

    // Cover Grid strictly bounded by both available width and available height
    const gridTop = cfg.gridTop;
    const gridBottom = H - cfg.footerPad;
    const availW = W - padX * 2;
    const availH = gridBottom - gridTop;
    const gapX = preset.gapX;
    const gapY = preset.gapY;

    const measureGrid = (c, r) => {
      const maxWByWidth = Math.floor((availW - gapX * (c - 1)) / c);
      const maxRowH = Math.floor((availH - gapY * (r - 1)) / r);
      if (!showTitles) {
        const coverW = Math.max(16, Math.min(maxWByWidth, Math.floor(maxRowH / 1.5)));
        const coverH = Math.round(coverW * 1.5);
        return {
          coverW,
          coverH,
          captionH: 0,
          captionFontPx: 0,
          captionLineStep: 0,
          captionTopOffset: 0,
        };
      }
      const estCoverW = Math.max(16, Math.min(maxWByWidth, Math.floor((maxRowH - 56) / 1.5)));
      const captionFontPx = Math.max(12, Math.min(22, Math.round(estCoverW * 0.08)));
      const captionLineStep = Math.round(captionFontPx * 1.25);
      const captionTopOffset = Math.round(captionFontPx * 1.12);
      const captionH = captionTopOffset + captionLineStep + Math.round(captionFontPx * 0.48);

      let coverW = Math.max(16, Math.min(maxWByWidth, Math.floor((maxRowH - captionH) / 1.5)));
      let coverH = Math.round(coverW * 1.5);
      if (coverH + captionH > maxRowH) {
        coverH = Math.max(24, maxRowH - captionH);
        coverW = Math.max(16, Math.floor(coverH / 1.5));
      }
      return {
        coverW,
        coverH,
        captionH,
        captionFontPx,
        captionLineStep,
        captionTopOffset,
      };
    };

    // For small shelves (items.length < cols * rows), reduce cols/rows cleanly for balanced covers
    let activeCols = cols;
    let activeRows = rows;
    if (allItems.length > 0 && allItems.length < cols * rows) {
      let bestCoverW = -1;
      let bestWaste = Infinity;
      for (let c = 1; c <= Math.min(cols, allItems.length); c++) {
        const r = Math.ceil(allItems.length / c);
        if (r > rows) continue;
        const candidate = measureGrid(c, r);
        const waste = c * r - allItems.length;
        if (
          candidate.coverW > bestCoverW ||
          (candidate.coverW === bestCoverW && waste < bestWaste)
        ) {
          bestCoverW = candidate.coverW;
          bestWaste = waste;
          activeCols = c;
          activeRows = r;
        }
      }
    }

    const {
      coverW,
      coverH,
      captionH,
      captionFontPx,
      captionLineStep,
      captionTopOffset,
    } = measureGrid(activeCols, activeRows);

    const usedCols = Math.min(activeCols, Math.max(1, slideItems.length));
    const usedRows = Math.max(1, Math.ceil(slideItems.length / activeCols));
    const cellH = coverH + captionH;
    const gridW = usedCols * coverW + (usedCols - 1) * gapX;
    const gridH = usedRows * cellH + (usedRows - 1) * gapY;
    const startX = Math.floor((W - gridW) / 2);
    const startY = gridTop + Math.floor((availH - gridH) / 2);

    slideItems.forEach((item, i) => {
      const col = i % activeCols;
      const row = Math.floor(i / activeCols);
      const x = startX + col * (coverW + gapX);
      const y = startY + row * (cellH + gapY);
      drawCanvasCoverTile(ctx, palette, item, images[i], x, y, coverW, coverH);

      if (showTitles) {
        ctx.fillStyle = palette.text;
        ctx.font = `600 ${captionFontPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        const titleLines = wrapCanvasText(ctx, getDisplayTitle(item), coverW, 2);
        titleLines.forEach((line, lineIdx) => {
          ctx.fillText(line, x, y + coverH + captionTopOffset + lineIdx * captionLineStep);
        });
      }
    });

    // Footer
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${cfg.footerPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    const startNum = sliceStart + 1;
    const endNum = sliceStart + slideItems.length;
    const footerText =
      totalSlides > 1
        ? `Part ${safeSlide + 1} of ${totalSlides}  ·  Series ${startNum}–${endNum} of ${allItems.length}  ·  Personal Manga Library`
        : "Personal Manga Library";
    ctx.fillText(truncateCanvasText(ctx, footerText, W - padX * 2), padX, H - cfg.footerYOffset);

    return {
      W,
      H,
      ratio: cfg.label,
      cols: activeCols,
      rows: activeRows,
      coverW,
      coverH,
      showTitles,
      slideIndex: safeSlide,
      totalSlides,
      startNum,
      endNum,
      slideCount: slideItems.length,
    };
  }

  function drawFullShelfToCanvas(
    canvas,
    items,
    palette,
    titleText,
    images,
    showTitles = resolveShowTitles(items.length, "full")
  ) {
    const layout = computeFullShelfLayout(items.length, showTitles);
    const {
      isWall,
      showStatusLine,
      cols,
      baseW,
      scale: sf,
      W,
      H,
      gapX,
      headerH,
      coverW,
      coverH,
      captionTitlePx,
      captionLineStep,
      captionTopOffset,
      captionStatusPx,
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
    items.forEach((item, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = alignX + col * (coverW + gapX);
      const y = headerH + row * rowStride;

      drawCanvasCoverTile(ctx, palette, item, images[i], x, y, coverW, coverH);

      if (layout.showTitles) {
        ctx.fillStyle = palette.text;
        ctx.font = `600 ${captionTitlePx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        const titleLines = wrapCanvasText(ctx, getDisplayTitle(item), coverW, 2);
        titleLines.forEach((line, lineIdx) => {
          ctx.fillText(line, x, y + coverH + captionTopOffset + lineIdx * captionLineStep);
        });

        if (showStatusLine) {
          const statusY =
            y + coverH + captionTopOffset + Math.max(1, titleLines.length) * captionLineStep;
          ctx.fillStyle = palette.muted;
          ctx.font = `500 ${captionStatusPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
          ctx.fillText(truncateCanvasText(ctx, getStatusMeta(item).pillText, coverW), x, statusY);
        }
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

  function extractCoverAccentColor(img, isDark) {
    const fallback = isDark ? { r: 59, g: 130, b: 246 } : { r: 37, g: 99, b: 235 };
    if (!img || !img.width || !img.height) return fallback;
    try {
      const sample = document.createElement("canvas");
      sample.width = 16;
      sample.height = 16;
      const sctx = sample.getContext("2d", { willReadFrequently: true });
      if (!sctx) return fallback;
      sctx.drawImage(img, 0, 0, 16, 16);
      const data = sctx.getImageData(0, 0, 16, 16).data;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let weightSum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 128) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (lum < 0.08 || lum > 0.94) continue;
        const weight = 0.25 + sat * 2.2;
        rSum += r * weight;
        gSum += g * weight;
        bSum += b * weight;
        weightSum += weight;
      }
      if (weightSum <= 0) return fallback;
      return {
        r: Math.round(rSum / weightSum),
        g: Math.round(gSum / weightSum),
        b: Math.round(bSum / weightSum),
      };
    } catch {
      return fallback;
    }
  }

  function formatSeriesCardCredits(item) {
    const orig = (item.Original_creator || "").trim();
    const story = (item.Story_author || "").trim();
    const art = (item.Art_author || "").trim();
    const nonEmpty = [orig, story, art].filter(Boolean);
    if (nonEmpty.length === 0) return "";

    const uniqueLower = new Set(nonEmpty.map((n) => n.toLowerCase()));
    if (uniqueLower.size === 1) return nonEmpty[0];

    const same = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

    if (orig && story && art) {
      if (same(story, art)) {
        return `Original: ${orig} · Story & Art: ${story}`;
      }
      if (same(orig, story)) {
        return `Original & Story: ${orig} · Art: ${art}`;
      }
      if (same(orig, art)) {
        return `Original & Art: ${orig} · Story: ${story}`;
      }
      return `Original: ${orig} · Story: ${story} · Art: ${art}`;
    }

    const parts = [];
    if (orig) parts.push(`Original: ${orig}`);
    if (story) parts.push(`Story: ${story}`);
    if (art) parts.push(`Art: ${art}`);
    return parts.join(" · ");
  }

  function buildSeriesMetadataPills(item, meta, isDark, fields = state.shareSeriesFields) {
    const pills = [];
    const showStatus = fields?.status !== false;
    const showMeta = fields?.meta !== false;

    if (showStatus) {
      const statusMeta = getStatusMeta(item);
      const owned = item.Volumes_owned;
      const total = item.Volumes_total;

      let collectionLabel;
      if (item.Status === "Complete") {
        const denom = total || owned;
        collectionLabel = `${owned}/${denom} · Complete`;
      } else if (item.Status === "Ongoing up to date") {
        const denom = total > 0 ? `/${total}` : "";
        collectionLabel = `${owned}${denom} · Up to date`;
      } else {
        const missingPart = statusMeta.missing > 0 ? ` (-${statusMeta.missing})` : "";
        collectionLabel = `${owned}/${total} · Incomplete${missingPart}`;
      }

      const statusStyle =
        statusMeta.key === "complete"
          ? {
              bg: isDark ? "rgba(16, 185, 129, 0.16)" : "rgba(16, 185, 129, 0.12)",
              border: "rgba(16, 185, 129, 0.35)",
              fg: isDark ? "#34d399" : "#047857",
            }
          : statusMeta.key === "ongoing"
          ? {
              bg: isDark ? "rgba(14, 165, 233, 0.16)" : "rgba(2, 132, 199, 0.11)",
              border: "rgba(14, 165, 233, 0.35)",
              fg: isDark ? "#38bdf8" : "#0369a1",
            }
          : {
              bg: isDark ? "rgba(245, 158, 11, 0.16)" : "rgba(217, 119, 6, 0.12)",
              border: "rgba(245, 158, 11, 0.35)",
              fg: isDark ? "#fbbf24" : "#b45309",
            };

      pills.push({ label: collectionLabel, ...statusStyle });
    }

    if (showMeta) {
      const neutralStyle = {
        bg: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(15, 23, 42, 0.05)",
        border: isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.12)",
        fg: isDark ? "#cbd5e1" : "#334155",
      };

      if (meta) {
        const start = meta.jp_start_year;
        const end = meta.jp_end_year;
        let yearRange = "";
        if (start != null && end != null) {
          yearRange = start === end ? `${start}` : `${start}–${end}`;
        } else if (start != null) {
          yearRange = `${start}–Ongoing`;
        } else if (end != null) {
          yearRange = `?–${end}`;
        }
        if (yearRange) {
          pills.push({ label: yearRange, ...neutralStyle });
        }
      }

      // Optional Genre / Subgenre pills if present
      const rawGenres = [];
      if (item.Genre) rawGenres.push(item.Genre);
      if (item.Subgenre) rawGenres.push(item.Subgenre);
      if (meta?.genre) rawGenres.push(meta.genre);
      if (meta?.subgenre) rawGenres.push(meta.subgenre);
      if (Array.isArray(meta?.genres)) rawGenres.push(...meta.genres);

      const seenGenres = new Set();
      const cleanGenres = [];
      for (const g of rawGenres) {
        const trimmed = String(g || "").trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        if (seenGenres.has(key)) continue;
        seenGenres.add(key);
        cleanGenres.push(trimmed);
      }
      if (cleanGenres.length > 0) {
        pills.push({ label: cleanGenres.slice(0, 2).join(" / "), ...neutralStyle });
      }
    }

    return pills;
  }

  function measureCanvasPillRows(
    ctx,
    pills,
    maxWidth,
    { fontPx = 18, pillH = 38, padX = 16, gapX = 10, gapY = 10 } = {}
  ) {
    if (!Array.isArray(pills) || pills.length === 0) {
      return { rows: [], height: 0 };
    }

    ctx.font = `700 ${fontPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;

    const measured = [];
    for (const pill of pills) {
      const rawLabel = String(pill?.label ?? "").trim();
      if (!rawLabel || /^#[0-9a-f]{3,8}$/i.test(rawLabel)) continue;
      const displayLabel = truncateCanvasText(ctx, rawLabel, maxWidth - padX * 2);
      const width = Math.min(maxWidth, Math.ceil(ctx.measureText(displayLabel).width) + padX * 2);
      measured.push({
        displayLabel,
        bg: pill.bg,
        border: pill.border,
        fg: pill.fg,
        width,
      });
    }

    if (measured.length === 0) {
      return { rows: [], height: 0 };
    }

    const rows = [];
    let currentRow = [];
    let currentWidth = 0;
    for (const entry of measured) {
      const needed = currentRow.length === 0 ? entry.width : currentWidth + gapX + entry.width;
      if (currentRow.length > 0 && needed > maxWidth) {
        rows.push({ items: currentRow, totalW: currentWidth });
        currentRow = [entry];
        currentWidth = entry.width;
      } else {
        currentRow.push(entry);
        currentWidth = needed;
      }
    }
    if (currentRow.length > 0) {
      rows.push({ items: currentRow, totalW: currentWidth });
    }

    const height = rows.length * pillH + Math.max(0, rows.length - 1) * gapY;
    return { rows, height };
  }

  function drawMeasuredPillRows(
    ctx,
    measuredLayout,
    x,
    y,
    maxWidth,
    { centered = false, fontPx = 18, pillH = 38, padX = 16, gapX = 10, gapY = 10 } = {}
  ) {
    if (!measuredLayout || measuredLayout.rows.length === 0) return y;

    ctx.save();
    ctx.font = `700 ${fontPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    let curY = y;
    for (const row of measuredLayout.rows) {
      let curX = centered ? x + Math.floor((maxWidth - row.totalW) / 2) : x;
      for (const pill of row.items) {
        drawRoundedRect(ctx, curX, curY, pill.width, pillH, pillH / 2);
        ctx.fillStyle = pill.bg;
        ctx.fill();
        ctx.strokeStyle = pill.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = pill.fg;
        ctx.fillText(pill.displayLabel, curX + padX, curY + pillH / 2 + 1);
        curX += pill.width + gapX;
      }
      curY += pillH + gapY;
    }

    ctx.restore();
    return curY - gapY;
  }

  function drawSeriesCoverWithShadow(ctx, palette, item, img, x, y, w, h, isDark) {
    const radius = 16;
    ctx.save();
    ctx.shadowColor = isDark ? "rgba(0, 0, 0, 0.72)" : "rgba(15, 23, 42, 0.22)";
    ctx.shadowBlur = 40;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = palette.surface;
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();
    if (img) {
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = palette.fallbackBg;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = palette.spine;
      ctx.fillRect(x + 22, y, 4, h);

      ctx.fillStyle = palette.text;
      ctx.font = "700 32px Inter, 'Noto Sans JP', system-ui, sans-serif";
      const fallbackLines = wrapCanvasText(ctx, getDisplayTitle(item), w - 68, 5);
      fallbackLines.forEach((line, idx) => {
        ctx.fillText(line, x + 44, y + 84 + idx * 42);
      });

      ctx.fillStyle = palette.muted;
      ctx.font = "600 20px Inter, 'Noto Sans JP', system-ui, sans-serif";
      ctx.fillText(truncateCanvasText(ctx, item.Art_author || "", w - 68), x + 44, y + h - 40);
    }
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.14)" : "rgba(15, 23, 42, 0.12)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function drawSeriesCardBackdrop(ctx, palette, img, cardX, cardY, cardW, cardH, glowX, glowY, glowR, isDark) {
    const accent = extractCoverAccentColor(img, isDark);

    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.clip();

    // Soft blurred cover wash (gracefully skipped if browser lacks ctx.filter)
    if (img) {
      ctx.save();
      try {
        ctx.filter = "blur(48px)";
      } catch {
        // ignore if unsupported
      }
      ctx.globalAlpha = isDark ? 0.14 : 0.08;
      const scale = Math.max(cardW / img.width, cardH / img.height) * 1.15;
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, cardX + (cardW - dw) / 2, cardY + (cardH - dh) / 2, dw, dh);
      ctx.restore();
    }

    // Layered radial accent glow derived from the cover (or theme accent fallback)
    const grad = ctx.createRadialGradient(glowX, glowY, 20, glowX, glowY, glowR);
    grad.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${isDark ? 0.24 : 0.15})`);
    grad.addColorStop(0.55, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${isDark ? 0.08 : 0.05})`);
    grad.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
    ctx.fillStyle = grad;
    ctx.fillRect(cardX, cardY, cardW, cardH);

    // Subtle surface scrim for crisp text legibility
    const scrim = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + cardH);
    if (isDark) {
      scrim.addColorStop(0, "rgba(10, 10, 10, 0.25)");
      scrim.addColorStop(1, "rgba(10, 10, 10, 0.65)");
    } else {
      scrim.addColorStop(0, "rgba(255, 255, 255, 0.25)");
      scrim.addColorStop(1, "rgba(255, 255, 255, 0.72)");
    }
    ctx.fillStyle = scrim;
    ctx.fillRect(cardX, cardY, cardW, cardH);

    ctx.restore();

    // Framed card border
    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function resolveSeriesCardTitles(item, titlesSelection = state.shareSeriesTitles) {
    const baseOrder = ["en", "it", "romaji", "ja"];
    const activeLang = baseOrder.includes(state.lang) ? state.lang : "en";
    const orderedLangs = [activeLang, ...baseOrder.filter((l) => l !== activeLang)];
    const seen = new Set();
    const resolved = [];

    for (const lang of orderedLangs) {
      if (!titlesSelection?.[lang]) continue;
      const raw = String(getDisplayTitle(item, lang) || "").trim();
      if (!raw) continue;
      const norm = raw.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      resolved.push(raw);
    }

    return {
      primaryTitle: resolved[0] || "",
      secondaryTitles: resolved.slice(1),
    };
  }

  function drawSeriesCardToCanvas(
    canvas,
    item,
    palette,
    img,
    ratio = state.shareSeriesRatio,
    fields = state.shareSeriesFields,
    titlesSelection = state.shareSeriesTitles
  ) {
    const cfg = getSeriesRatioConfig(ratio);
    const W = cfg.W;
    const H = cfg.H;
    const isDark = state.theme === "dark";
    const meta = state.metaMap[item.slug] || null;
    const activeFields = {
      credits: fields?.credits !== false,
      status: fields?.status !== false,
      meta: fields?.meta !== false,
      synopsis: fields?.synopsis !== false,
    };

    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, W, H);

    const { primaryTitle, secondaryTitles } = resolveSeriesCardTitles(item, titlesSelection);
    const creditsText = activeFields.credits ? formatSeriesCardCredits(item) : "";
    const pills = buildSeriesMetadataPills(item, meta, isDark, activeFields);
    const synopsisText = activeFields.synopsis
      ? (meta?.synopsis_en || "").replace(/\s+/g, " ").trim()
      : "";
    const creditColor = isDark ? "#e2e8f0" : "#1e293b";
    const bodyColor = isDark ? "#b4b8c2" : "#475569";

    const hasAnyContent = Boolean(
      primaryTitle ||
        secondaryTitles.length > 0 ||
        creditsText ||
        pills.length > 0 ||
        synopsisText
    );
    const hasSynopsis = Boolean(synopsisText);

    const computeStackHeight = (blocks) =>
      blocks.reduce((sum, blk, idx) => sum + blk.height + (idx > 0 ? blk.gapBefore : 0), 0);

    const drawBlocks = (blocks, startY, anchorX, maxW, centered) => {
      let curY = startY;
      for (let i = 0; i < blocks.length; i++) {
        const blk = blocks[i];
        if (i > 0) curY += blk.gapBefore;
        if (blk.type === "pills") {
          drawMeasuredPillRows(ctx, blk.pillsLayout, anchorX, curY, maxW, {
            ...blk.pillOpts,
            centered,
          });
        } else {
          ctx.save();
          ctx.textAlign = centered ? "center" : "left";
          ctx.textBaseline = "alphabetic";
          ctx.fillStyle = blk.color;
          ctx.font = blk.font;
          const drawX = centered ? anchorX + maxW / 2 : anchorX;
          blk.lines.forEach((line, lineIdx) => {
            ctx.fillText(line, drawX, curY + blk.ascent + lineIdx * blk.step);
          });
          ctx.restore();
        }
        curY += blk.height;
      }
      return curY;
    };

    if (cfg.label === "4:5") {
      // 4:5 (1200×1500) Editorial Portrait Card (no footer watermark)
      const cardMargin = 40;
      const cardX = cardMargin;
      const cardY = cardMargin;
      const cardW = W - cardMargin * 2; // 1120
      const cardH = H - cardMargin * 2; // 1420
      const innerPadX = 60;
      const innerPadY = 60;
      const innerContentX = cardX + innerPadX; // 100
      const innerContentW = cardW - innerPadX * 2; // 1000
      const innerContentTop = cardY + innerPadY; // 100
      const innerContentH = cardH - innerPadY * 2; // 1300
      const centerX = W / 2;

      if (!hasAnyContent) {
        // Cover-Only Poster Composition
        const coverH = 1120;
        const coverW = Math.round(coverH / 1.5); // 747
        const coverX = Math.round((W - coverW) / 2);
        const coverY = Math.round((H - coverH) / 2);

        drawSeriesCardBackdrop(
          ctx,
          palette,
          img,
          cardX,
          cardY,
          cardW,
          cardH,
          centerX,
          H / 2,
          700,
          isDark
        );
        drawSeriesCoverWithShadow(ctx, palette, item, img, coverX, coverY, coverW, coverH, isDark);
        return { W, H, ratio: cfg.label, mode: "cover_only", coverW, coverH };
      }

      const buildPortraitBlocks = (maxSynLines, scale = 1) => {
        const s = (v) => Math.max(12, Math.round(v * scale));
        const blocks = [];
        const dense = hasSynopsis;

        const baseTitlePx = dense
          ? primaryTitle.length > 38
            ? 36
            : primaryTitle.length > 24
            ? 40
            : 44
          : primaryTitle.length > 38
          ? 42
          : primaryTitle.length > 24
          ? 46
          : 52;
        const titlePx = s(baseTitlePx);
        const subPx = s(dense ? 22 : 25);
        const creditPx = s(dense ? 21 : 24);
        const synPx = s(20);
        const pillOpts = dense
          ? {
              fontPx: s(17),
              pillH: Math.max(28, Math.round(36 * scale)),
              padX: Math.max(12, Math.round(15 * scale)),
              gapX: 10,
              gapY: 10,
            }
          : {
              fontPx: s(19),
              pillH: Math.max(32, Math.round(42 * scale)),
              padX: Math.max(14, Math.round(18 * scale)),
              gapX: 12,
              gapY: 12,
            };

        if (primaryTitle) {
          const titleFont = `800 ${titlePx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
          const titleAscent = Math.round(titlePx * 0.82);
          const titleDescent = Math.round(titlePx * 0.22);
          const titleStep = Math.round(titlePx * 1.18);
          ctx.font = titleFont;
          const titleLines = wrapCanvasText(ctx, primaryTitle, innerContentW, 2);
          blocks.push({
            type: "text",
            gapBefore: 0,
            font: titleFont,
            color: palette.text,
            lines: titleLines,
            ascent: titleAscent,
            step: titleStep,
            height: titleAscent + (titleLines.length - 1) * titleStep + titleDescent,
          });
        }

        if (secondaryTitles.length > 0) {
          const subFont = `500 ${subPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
          const subAscent = Math.round(subPx * 0.82);
          const subDescent = Math.round(subPx * 0.22);
          const subStep = Math.round(subPx * 1.24);
          ctx.font = subFont;
          secondaryTitles.forEach((sub, idx) => {
            const subLines =
              secondaryTitles.length === 1
                ? wrapCanvasText(ctx, sub, innerContentW, 2)
                : [truncateCanvasText(ctx, sub, innerContentW)];
            blocks.push({
              type: "text",
              gapBefore: idx === 0 ? Math.round((dense ? 10 : 12) * scale) : Math.round(6 * scale),
              font: subFont,
              color: palette.muted,
              lines: subLines,
              ascent: subAscent,
              step: subStep,
              height: subAscent + (subLines.length - 1) * subStep + subDescent,
            });
          });
        }

        if (creditsText) {
          const creditFont = `600 ${creditPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
          const creditAscent = Math.round(creditPx * 0.82);
          const creditDescent = Math.round(creditPx * 0.24);
          const creditStep = Math.round(creditPx * 1.32);
          ctx.font = creditFont;
          const creditLines = wrapCanvasText(ctx, creditsText, innerContentW, 3);
          blocks.push({
            type: "text",
            gapBefore: Math.round((dense ? 16 : 20) * scale),
            font: creditFont,
            color: creditColor,
            lines: creditLines,
            ascent: creditAscent,
            step: creditStep,
            height: creditAscent + (creditLines.length - 1) * creditStep + creditDescent,
          });
        }

        if (pills.length > 0) {
          const pillsLayout = measureCanvasPillRows(ctx, pills, innerContentW, pillOpts);
          if (pillsLayout.height > 0) {
            blocks.push({
              type: "pills",
              gapBefore: Math.round((dense ? 22 : 26) * scale),
              pillsLayout,
              pillOpts,
              height: pillsLayout.height,
            });
          }
        }

        if (synopsisText && maxSynLines > 0) {
          const synFont = `400 ${synPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
          const synAscent = Math.round(synPx * 0.8);
          const synDescent = Math.round(synPx * 0.24);
          const synStep = Math.round(synPx * 1.48);
          ctx.font = synFont;
          const synLines = wrapCanvasText(ctx, synopsisText, innerContentW - 28, maxSynLines);
          if (synLines.length > 0) {
            blocks.push({
              type: "text",
              gapBefore: Math.round(24 * scale),
              font: synFont,
              color: bodyColor,
              lines: synLines,
              ascent: synAscent,
              step: synStep,
              height: synAscent + (synLines.length - 1) * synStep + synDescent,
            });
          }
        }

        return blocks;
      };

      let blocks;
      let textStackH;
      let coverToTextGap;
      let coverH;

      if (hasSynopsis) {
        // Synopsis ON: editorial typography, cover dynamically sized around 680–820px, width <= 70% innerContentW
        const maxCoverHByW = Math.floor(innerContentW * 0.7 * 1.5);
        coverToTextGap = 38;
        let synCap = 4;
        blocks = buildPortraitBlocks(synCap, 1);
        textStackH = computeStackHeight(blocks);

        while (innerContentH - textStackH - coverToTextGap < 680 && synCap > 2) {
          synCap--;
          blocks = buildPortraitBlocks(synCap, 1);
          textStackH = computeStackHeight(blocks);
        }

        const availCoverH = innerContentH - textStackH - coverToTextGap;
        coverH = Math.min(820, maxCoverHByW, Math.max(680, availCoverH));
        if (coverH + coverToTextGap + textStackH > innerContentH) {
          coverH = Math.max(540, innerContentH - textStackH - coverToTextGap);
        }
      } else {
        // Synopsis OFF: stepped-up typography & pills, cover dynamically expanded in 760–1020px, width <= 72% innerContentW
        const maxCoverHByW = Math.floor(innerContentW * 0.72 * 1.5);
        coverToTextGap = 46;
        let scale = 1;
        blocks = buildPortraitBlocks(0, scale);
        textStackH = computeStackHeight(blocks);

        while (innerContentH - textStackH - coverToTextGap < 760 && scale > 0.8) {
          scale = Number((scale - 0.06).toFixed(2));
          blocks = buildPortraitBlocks(0, scale);
          textStackH = computeStackHeight(blocks);
        }

        const availCoverH = innerContentH - textStackH - coverToTextGap;
        coverH = Math.min(1020, maxCoverHByW, Math.max(760, availCoverH));
        if (coverH + coverToTextGap + textStackH > innerContentH) {
          coverH = Math.max(600, innerContentH - textStackH - coverToTextGap);
        }
      }

      const coverW = Math.round(coverH / 1.5);
      const coverX = Math.round((W - coverW) / 2);
      const totalCompH = coverH + coverToTextGap + textStackH;
      const coverY = innerContentTop + Math.max(0, Math.round((innerContentH - totalCompH) * 0.48));

      drawSeriesCardBackdrop(
        ctx,
        palette,
        img,
        cardX,
        cardY,
        cardW,
        cardH,
        centerX,
        coverY + coverH * 0.46,
        640,
        isDark
      );
      drawSeriesCoverWithShadow(ctx, palette, item, img, coverX, coverY, coverW, coverH, isDark);

      drawBlocks(blocks, coverY + coverH + coverToTextGap, innerContentX, innerContentW, true);

      return {
        W,
        H,
        ratio: cfg.label,
        mode: hasSynopsis ? "synopsis_on" : "synopsis_off",
        coverW,
        coverH,
      };
    }

    // 16:9 (1600×900) Editorial Landscape Card (no footer watermark)
    const cardMargin = 38;
    const cardX = cardMargin;
    const cardY = cardMargin;
    const cardW = W - cardMargin * 2; // 1524
    const cardH = H - cardMargin * 2; // 824

    if (!hasAnyContent) {
      // Cover-Only Centered Composition
      const coverH = 710;
      const coverW = Math.round(coverH / 1.5); // 473
      const coverX = Math.round((W - coverW) / 2);
      const coverY = Math.round((H - coverH) / 2);

      drawSeriesCardBackdrop(
        ctx,
        palette,
        img,
        cardX,
        cardY,
        cardW,
        cardH,
        W / 2,
        H / 2,
        640,
        isDark
      );
      drawSeriesCoverWithShadow(ctx, palette, item, img, coverX, coverY, coverW, coverH, isDark);
      return { W, H, ratio: cfg.label, mode: "cover_only", coverW, coverH };
    }

    const coverH = 708;
    const coverW = Math.round(coverH / 1.5); // 472
    const innerPadX = 58;
    const colGap = 58;
    const coverX = cardX + innerPadX; // 96
    const coverY = Math.round((H - coverH) / 2); // 96

    drawSeriesCardBackdrop(
      ctx,
      palette,
      img,
      cardX,
      cardY,
      cardW,
      cardH,
      coverX + coverW * 0.55,
      H / 2,
      660,
      isDark
    );
    drawSeriesCoverWithShadow(ctx, palette, item, img, coverX, coverY, coverW, coverH, isDark);

    const textX = coverX + coverW + colGap; // 626
    const textW = cardX + cardW - innerPadX - textX; // 878
    const zoneTop = coverY;
    const zoneH = coverH;

    const buildLandscapeBlocks = (scale = 1) => {
      const s = (v) => Math.max(12, Math.round(v * scale));
      const blocks = [];
      const dense = hasSynopsis;

      const baseTitlePx = dense
        ? primaryTitle.length > 46
          ? 40
          : primaryTitle.length > 28
          ? 44
          : 48
        : primaryTitle.length > 44
        ? 48
        : primaryTitle.length > 24
        ? 54
        : 58;
      const titlePx = s(baseTitlePx);
      const subPx = s(dense ? 23 : secondaryTitles.length >= 3 ? 26 : 28);
      const creditPx = s(dense ? 22 : 25);
      const synPx = s(23);
      const pillOpts = dense
        ? {
            fontPx: s(18),
            pillH: Math.max(30, Math.round(38 * scale)),
            padX: Math.max(12, Math.round(16 * scale)),
            gapX: 12,
            gapY: 10,
          }
        : {
            fontPx: s(20),
            pillH: Math.max(34, Math.round(44 * scale)),
            padX: Math.max(14, Math.round(18 * scale)),
            gapX: 12,
            gapY: 12,
          };

      if (primaryTitle) {
        const titleFont = `800 ${titlePx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        const titleAscent = Math.round(titlePx * 0.82);
        const titleDescent = Math.round(titlePx * 0.22);
        const titleStep = Math.round(titlePx * 1.18);
        ctx.font = titleFont;
        const titleLines = wrapCanvasText(ctx, primaryTitle, textW, 3);
        blocks.push({
          type: "text",
          gapBefore: 0,
          font: titleFont,
          color: palette.text,
          lines: titleLines,
          ascent: titleAscent,
          step: titleStep,
          height: titleAscent + (titleLines.length - 1) * titleStep + titleDescent,
        });
      }

      if (secondaryTitles.length > 0) {
        const subFont = `500 ${subPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        const subAscent = Math.round(subPx * 0.82);
        const subDescent = Math.round(subPx * 0.22);
        const subStep = Math.round(subPx * 1.24);
        ctx.font = subFont;
        secondaryTitles.forEach((sub, idx) => {
          const subLines =
            secondaryTitles.length === 1
              ? wrapCanvasText(ctx, sub, textW, 2)
              : [truncateCanvasText(ctx, sub, textW)];
          blocks.push({
            type: "text",
            gapBefore: idx === 0 ? Math.round((dense ? 10 : 14) * scale) : Math.round(8 * scale),
            font: subFont,
            color: palette.muted,
            lines: subLines,
            ascent: subAscent,
            step: subStep,
            height: subAscent + (subLines.length - 1) * subStep + subDescent,
          });
        });
      }

      if (creditsText) {
        const creditFont = `600 ${creditPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
        const creditAscent = Math.round(creditPx * 0.82);
        const creditDescent = Math.round(creditPx * 0.24);
        const creditStep = Math.round(creditPx * 1.34);
        ctx.font = creditFont;
        const creditLines = wrapCanvasText(ctx, creditsText, textW, 3);
        blocks.push({
          type: "text",
          gapBefore: Math.round((dense ? 18 : 24) * scale),
          font: creditFont,
          color: creditColor,
          lines: creditLines,
          ascent: creditAscent,
          step: creditStep,
          height: creditAscent + (creditLines.length - 1) * creditStep + creditDescent,
        });
      }

      if (pills.length > 0) {
        const pillsLayout = measureCanvasPillRows(ctx, pills, textW, pillOpts);
        if (pillsLayout.height > 0) {
          blocks.push({
            type: "pills",
            gapBefore: Math.round((dense ? 24 : 30) * scale),
            pillsLayout,
            pillOpts,
            height: pillsLayout.height,
          });
        }
      }

      if (synopsisText) {
        const synGap = Math.round(26 * scale);
        const synAscent = Math.round(synPx * 0.8);
        const synDescent = Math.round(synPx * 0.24);
        const synStep = Math.round(synPx * 1.48);
        const usedBeforeSyn = blocks.length > 0 ? computeStackHeight(blocks) + synGap : 0;
        const remH = zoneH - usedBeforeSyn;
        if (remH >= synAscent + synDescent) {
          const maxBySpace = 1 + Math.floor((remH - synAscent - synDescent) / synStep);
          const maxSynLines = Math.min(6, Math.max(0, maxBySpace));
          if (maxSynLines > 0) {
            const synFont = `400 ${synPx}px Inter, 'Noto Sans JP', system-ui, sans-serif`;
            ctx.font = synFont;
            const synLines = wrapCanvasText(ctx, synopsisText, textW, maxSynLines);
            if (synLines.length > 0) {
              blocks.push({
                type: "text",
                gapBefore: synGap,
                font: synFont,
                color: bodyColor,
                lines: synLines,
                ascent: synAscent,
                step: synStep,
                height: synAscent + (synLines.length - 1) * synStep + synDescent,
              });
            }
          }
        }
      }

      return blocks;
    };

    let scale = 1;
    let blocks = buildLandscapeBlocks(scale);
    let totalStackH = computeStackHeight(blocks);
    while (totalStackH > zoneH && scale > 0.76) {
      scale = Number((scale - 0.06).toFixed(2));
      blocks = buildLandscapeBlocks(scale);
      totalStackH = computeStackHeight(blocks);
    }

    const stackStartY = zoneTop + Math.max(0, Math.round((zoneH - totalStackH) / 2));
    drawBlocks(blocks, stackStartY, textX, textW, false);

    return {
      W,
      H,
      ratio: cfg.label,
      mode: hasSynopsis ? "synopsis_on" : "synopsis_off",
      coverW,
      coverH,
    };
  }

  async function renderShareCanvas() {
    const token = ++shareRenderToken;
    syncShareModalUi();

    const canvas = dom.shareCanvas;
    const palette = getCanvasPalette();

    if (state.shareTarget === "series") {
      const item = state.shareSeriesItem;
      if (!item) return;

      const isCached = state.coverImageCache.has(item.slug);
      if (!isCached) {
        dom.shareRenderingIndicator.classList.remove("hidden");
      }

      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      if (token !== shareRenderToken) return;

      const img = isCached
        ? state.coverImageCache.get(item.slug)
        : (await resolveCoversInBatches([item], 1))[0];
      if (token !== shareRenderToken) return;

      const info = drawSeriesCardToCanvas(
        canvas,
        item,
        palette,
        img,
        state.shareSeriesRatio,
        state.shareSeriesFields,
        state.shareSeriesTitles
      );
      dom.shareHint.textContent = `${info.W}×${info.H} PNG (${info.ratio}) · Single-Series Card`;
      dom.shareRenderingIndicator.classList.add("hidden");
      return;
    }

    const items = state.filteredItems;
    const isSocial = state.shareLayout === "social";
    const showTitles = resolveShowTitles(items.length, state.shareLayout);
    let targetItems = items;
    if (isSocial) {
      const { perSlide } = getSocialPagination(items.length, state.shareAspectRatio, showTitles);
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

    const titleText = dom.shareTitleInput.value.trim() || buildDefaultShareTitle();
    const images = await resolveCoversInBatches(targetItems, 12);
    if (token !== shareRenderToken) return;

    const titlesLabel = showTitles ? "Titles on" : "Titles off";

    if (isSocial) {
      const info = drawSocialSlideToCanvas(
        canvas,
        items,
        state.shareSlideIndex,
        palette,
        titleText,
        images,
        state.shareAspectRatio,
        showTitles
      );
      dom.shareHint.textContent =
        info.totalSlides > 1
          ? `${info.W}×${info.H} PNG (${info.ratio}) · Slide ${info.slideIndex + 1} of ${info.totalSlides} (Series ${info.startNum}–${info.endNum} of ${items.length}) · ${titlesLabel}`
          : `${info.W}×${info.H} PNG (${info.ratio}) · ${items.length} filtered series · ${titlesLabel}`;
    } else {
      const layout = drawFullShelfToCanvas(canvas, items, palette, titleText, images, showTitles);
      dom.shareHint.textContent = layout.isWall
        ? `${layout.W}×${layout.H} PNG · All ${items.length} filtered series (${layout.cols}×${layout.rows}) · ${titlesLabel}`
        : `${layout.W}×${layout.H} PNG · All ${items.length} filtered series · ${titlesLabel}`;
    }

    dom.shareRenderingIndicator.classList.add("hidden");
  }

  function buildShareTrackPayload(method) {
    const isSeries = state.shareTarget === "series";
    const activeRatio = isSeries
      ? state.shareSeriesRatio
      : state.shareLayout === "social"
      ? state.shareAspectRatio
      : "full";
    const enabledTitles = isSeries
      ? ["en", "romaji", "it", "ja"].filter((lang) => Boolean(state.shareSeriesTitles[lang]))
      : [];
    const titlesShown = isSeries ? enabledTitles.length > 0 : resolveShowTitles();
    const payload = {
      target: state.shareTarget,
      method,
      layout: isSeries ? "series_card" : state.shareLayout,
      ratio: activeRatio,
      titles: Boolean(titlesShown),
    };
    if (isSeries) {
      const enabledFields = Object.entries(state.shareSeriesFields)
        .filter(([, enabled]) => Boolean(enabled))
        .map(([key]) => key);
      payload.title_langs = enabledTitles.join(",") || "none";
      payload.fields = enabledFields.join(",") || "none";
    }
    return payload;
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
      trackEvent("library_share_export", buildShareTrackPayload("copy"));
      showToast(
        state.shareTarget === "series"
          ? "Series card copied to clipboard"
          : "Shelf image copied to clipboard"
      );
    } catch {
      showToast("Could not copy image to clipboard — try Download PNG.");
    }
  }

  function delayMs(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function getActiveSlideFilename() {
    if (state.shareTarget === "series") {
      const ratioTag = getSeriesRatioConfig().fileTag;
      const slug = state.shareSeriesItem?.slug || "series";
      return `manga-card-${slug}-${ratioTag}.png`;
    }
    if (state.shareLayout === "social") {
      const { totalSlides, cfg } = getSocialPagination(state.filteredItems.length);
      if (totalSlides > 1) {
        const idx = Math.min(Math.max(0, state.shareSlideIndex), totalSlides - 1);
        return `manga-shelf-${cfg.fileTag}-${idx + 1}of${totalSlides}.png`;
      }
      return `manga-shelf-${cfg.fileTag}.png`;
    }
    return `manga-shelf-${state.shareLayout}.png`;
  }

  async function renderAllSocialSlideBlobs(items, onSlideProgress) {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const showTitles = resolveShowTitles(items.length, "social");
    const { perSlide, totalSlides, cfg } = getSocialPagination(
      items.length,
      state.shareAspectRatio,
      showTitles
    );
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
      drawSocialSlideToCanvas(
        offscreen,
        items,
        i,
        palette,
        titleText,
        images,
        state.shareAspectRatio,
        showTitles
      );
      const blob = await canvasToPngBlob(offscreen);
      slides.push({
        blob,
        filename: `manga-shelf-${cfg.fileTag}-${i + 1}of${totalSlides}.png`,
      });
    }
    return slides;
  }

  async function handleDownloadShareImage() {
    try {
      const blob = await canvasToPngBlob(dom.shareCanvas);
      triggerBlobDownload(blob, getActiveSlideFilename());
      trackEvent("library_share_export", buildShareTrackPayload("download"));
      showToast("PNG downloaded");
    } catch {
      showToast("Failed to export PNG.");
    }
  }

  async function handleDownloadAllShareImages() {
    if (state.shareExportBusy || state.shareTarget !== "shelf" || state.shareLayout !== "social") {
      return;
    }
    const items = state.filteredItems;
    const showTitles = resolveShowTitles(items.length, "social");
    const { perSlide, totalSlides, cfg } = getSocialPagination(
      items.length,
      state.shareAspectRatio,
      showTitles
    );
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
        drawSocialSlideToCanvas(
          offscreen,
          items,
          i,
          palette,
          titleText,
          images,
          state.shareAspectRatio,
          showTitles
        );
        const blob = await canvasToPngBlob(offscreen);
        if (i > 0) await delayMs(250);
        triggerBlobDownload(blob, `manga-shelf-${cfg.fileTag}-${i + 1}of${totalSlides}.png`);
      }

      trackEvent("library_share_export", buildShareTrackPayload("download_all"));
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
    const isSeries = state.shareTarget === "series";
    const title = isSeries
      ? getDisplayTitle(state.shareSeriesItem)
      : dom.shareTitleInput.value.trim() || "Manga Library Shelf";
    const items = state.filteredItems;
    const { totalSlides } = getSocialPagination(items.length);

    if (!isSeries && state.shareLayout === "social" && totalSlides > 1) {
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
        trackEvent("library_share_export", buildShareTrackPayload("native"));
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
      trackEvent("library_share_export", buildShareTrackPayload("native"));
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
    dom.detailExportBtn.addEventListener("click", () => {
      const item = state.items.find((x) => x.slug === state.activeModalSlug);
      if (!item) return;
      closeDetailModal();
      openSeriesShareModal(item);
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
      if (!btn || btn.dataset.layout === state.shareLayout) return;
      state.shareLayout = btn.dataset.layout;
      state.shareSlideIndex = 0;
      renderShareCanvas();
    });
    dom.exportRatioSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ratio]");
      if (!btn || btn.dataset.ratio === state.shareAspectRatio) return;
      state.shareAspectRatio = btn.dataset.ratio;
      state.shareSlideIndex = 0;
      renderShareCanvas();
    });
    dom.exportSeriesRatioSwitcher.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-series-ratio]");
      if (!btn || btn.dataset.seriesRatio === state.shareSeriesRatio) return;
      state.shareSeriesRatio = btn.dataset.seriesRatio;
      renderShareCanvas();
    });
    dom.exportSeriesTitlesGroup.addEventListener("change", (e) => {
      const input = e.target.closest("[data-series-title]");
      if (!input) return;
      const langKey = input.dataset.seriesTitle;
      if (!(langKey in state.shareSeriesTitles)) return;
      state.shareSeriesTitlesCustomized = true;
      state.shareSeriesTitles[langKey] = Boolean(input.checked);
      const chip = input.closest(".export-field-chip");
      if (chip) chip.classList.toggle("is-checked", state.shareSeriesTitles[langKey]);
      renderShareCanvas();
    });
    dom.exportSeriesFieldsGroup.addEventListener("change", (e) => {
      const input = e.target.closest("[data-series-field]");
      if (!input) return;
      const key = input.dataset.seriesField;
      if (!(key in state.shareSeriesFields)) return;
      state.shareSeriesFields[key] = Boolean(input.checked);
      const chip = input.closest(".export-field-chip");
      if (chip) chip.classList.toggle("is-checked", state.shareSeriesFields[key]);
      renderShareCanvas();
    });
    dom.shareShowTitles.addEventListener("change", () => {
      state.shareShowTitles = Boolean(dom.shareShowTitles.checked);
      state.shareSlideIndex = 0;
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
