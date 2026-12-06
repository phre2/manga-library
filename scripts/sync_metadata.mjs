#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const COVERS_DIR = path.join(ROOT_DIR, "covers");
const DATA_DIR = path.join(ROOT_DIR, "data");
const REPORTS_DIR = path.join(ROOT_DIR, "reports");
const META_PATH = path.join(DATA_DIR, "manga_meta.json");
const WRAPPED_PATH = path.join(DATA_DIR, "wrapped_log.json");
const CONFIG_PATH = path.join(ROOT_DIR, "config.json");
const MISSING_COVERS_REPORT = path.join(REPORTS_DIR, "missing_covers.txt");
const TITLE_AUDIT_REPORT = path.join(REPORTS_DIR, "title_audit.txt");

const EXPECTED_COLUMNS = [
  "Original_creator",
  "Story_author",
  "Art_author",
  "Title",
  "Title_en",
  "Title_jp",
  "Title_ja",
  "Publisher",
  "Volumes_total",
  "Volumes_owned",
  "Status",
  "Genre",
  "Subgenre",
  "Series_universe",
  "Notes",
  "Collection",
];

const COVER_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];

// ---------------------------------------------------------------------------
// CLI Flags & Helpers
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const flags = new Set(argv.slice(2));
  return {
    refreshMeta: flags.has("--refresh-meta"),
    forceCovers: flags.has("--force-covers"),
    help: flags.has("--help") || flags.has("-h"),
  };
}

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafe(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw new Error(`Failed to parse JSON at ${filePath}: ${err.message}`);
  }
}

async function writeJsonPretty(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function stripHtml(text) {
  if (!text) return "";
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Slugification & Name Normalization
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

function normalizeNameTokens(name) {
  if (!name) return [];
  return String(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function splitSheetAuthors(raw) {
  if (!raw) return [];
  return String(raw)
    .split(/[,&]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function collapseRomajiLongVowels(token) {
  return token.replace(/uu/g, "u").replace(/ou/g, "o").replace(/oo/g, "o");
}

function areNamesMatching(nameA, nameB) {
  const tokensA = normalizeNameTokens(nameA).map(collapseRomajiLongVowels);
  const tokensB = normalizeNameTokens(nameB).map(collapseRomajiLongVowels);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const strA = tokensA.join(" ");
  const strB = tokensB.join(" ");
  if (strA === strB) return true;

  // Handle reversed Japanese name order (e.g. "Go Nagai" vs "Nagai Go")
  const sortedA = [...tokensA].sort().join(" ");
  const sortedB = [...tokensB].sort().join(" ");
  if (sortedA === sortedB) return true;

  return false;
}

function matchesAnyArtAuthor(sheetArtAuthor, candidateNames) {
  const sheetAuthors = splitSheetAuthors(sheetArtAuthor);
  if (sheetAuthors.length === 0 || candidateNames.length === 0) return false;

  for (const sAuthor of sheetAuthors) {
    for (const cName of candidateNames) {
      if (areNamesMatching(sAuthor, cName)) {
        return true;
      }
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// CSV / TSV Parser (Zero-Dependency)
// ---------------------------------------------------------------------------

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

function parseSheetRows(rawText, contentType, url) {
  const delimiter = detectDelimiter(rawText, contentType, url);
  const matrix = parseDelimitedText(rawText, delimiter);
  if (matrix.length === 0) return [];

  const headers = matrix[0].map((h) => h.trim());
  const missingCols = EXPECTED_COLUMNS.filter((c) => !headers.includes(c));
  if (missingCols.length > 0) {
    console.warn(
      `Warning: Sheet is missing expected columns: ${missingCols.join(", ")}`
    );
  }

  const records = [];
  for (let i = 1; i < matrix.length; i++) {
    const cells = matrix[i];
    if (cells.every((cell) => cell.trim() === "")) continue;

    const record = {};
    for (let j = 0; j < headers.length; j++) {
      const key = headers[j];
      if (key) {
        record[key] = (cells[j] ?? "").trim();
      }
    }
    if (!record.Title) continue;
    records.push(record);
  }

  return records;
}

// ---------------------------------------------------------------------------
// HTTP Fetch with Rate-Limit / Retry Support
// ---------------------------------------------------------------------------

async function fetchWithRetry(url, options = {}, retries = 3) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(url, options);
    if (res.status === 429 && attempt < retries) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : 1500 * (attempt + 1);
      await sleep(waitMs);
      continue;
    }
    return res;
  }
}

// ---------------------------------------------------------------------------
// Tier 1: AniList GraphQL API
// ---------------------------------------------------------------------------

const ANILIST_QUERY = `
query ($search: String) {
  Page(page: 1, perPage: 25) {
    media(search: $search, type: MANGA) {
      id
      title {
        romaji
        english
        native
      }
      startDate {
        year
      }
      endDate {
        year
      }
      volumes
      description(asHtml: false)
      coverImage {
        extraLarge
        large
      }
      staff(perPage: 25) {
        edges {
          role
          node {
            name {
              full
              native
              alternative
            }
          }
        }
      }
    }
  }
}
`;

function normalizeQueryText(str) {
  return String(str || "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

function addSplitTitleVariants(list, title) {
  if (!title) return;
  list.push(title);

  // Split on ":" or "-" (with optional spaces) and add both before and after parts
  const colonIdx = title.indexOf(":");
  if (colonIdx !== -1) {
    const before = title.slice(0, colonIdx).trim();
    const after = title.slice(colonIdx + 1).trim();
    if (after) list.push(after);
    if (before && !/collection|edition/i.test(before)) list.push(before);
  }

  const dashMatch = title.match(/^(.+?)\s+-\s+(.+)$/);
  if (dashMatch) {
    const before = dashMatch[1].trim();
    const after = dashMatch[2].trim();
    if (before) list.push(before);
    if (after) list.push(after);
  }
}

function buildSearchTerms(row) {
  const titleJa = normalizeQueryText(row.Title_ja);
  const titleJp = normalizeQueryText(row.Title_jp);
  const titleEn = normalizeQueryText(row.Title_en);
  const titleMain = normalizeQueryText(row.Title);

  const candidates = [];
  if (titleJa) candidates.push(titleJa);
  addSplitTitleVariants(candidates, titleJp);
  addSplitTitleVariants(candidates, titleEn);
  if (titleJa) {
    // Strip subtitles from Japanese title (after :, -, or space)
    const jaBase = titleJa.split(/[:\-]/)[0].trim();
    if (jaBase && jaBase !== titleJa) candidates.push(jaBase);
    const jaFirstWord = titleJa.split(" ")[0].trim();
    if (jaFirstWord && jaFirstWord.length >= 3 && jaFirstWord !== titleJa) {
      candidates.push(jaFirstWord);
    }
  }
  addSplitTitleVariants(candidates, titleMain);

  return candidates.filter((t, idx, arr) => t && arr.indexOf(t) === idx);
}

function scoreAniListCandidate(media, artAuthor) {
  const edges = media?.staff?.edges ?? [];
  let bestScore = 0;

  for (const edge of edges) {
    const names = [
      edge?.node?.name?.full,
      edge?.node?.name?.native,
      ...(edge?.node?.name?.alternative ?? []),
    ].filter(Boolean);

    if (matchesAnyArtAuthor(artAuthor, names)) {
      const role = (edge.role || "").toLowerCase();
      if (role.includes("art") || role.includes("illustration")) {
        bestScore = Math.max(bestScore, 3);
      } else if (
        role.includes("story") ||
        role.includes("original creator") ||
        role.includes("creator")
      ) {
        bestScore = Math.max(bestScore, 2);
      } else {
        bestScore = Math.max(bestScore, 1);
      }
    }
  }
  return bestScore;
}

async function fetchFromAniList(row) {
  const searchTerms = buildSearchTerms(row);

  const authorFallbacks = [row.Art_author, row.Story_author, row.Original_creator]
    .map((a) => (a || "").trim())
    .filter((a, idx, arr) => a && arr.indexOf(a) === idx);

  for (const term of searchTerms) {
    await sleep(700); // Respect AniList 90 req/min limit
    try {
      const res = await fetchWithRetry("https://graphql.anilist.co", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          query: ANILIST_QUERY,
          variables: { search: term },
        }),
      });

      if (!res.ok) continue;
      const json = await res.json();
      const candidates = json?.data?.Page?.media ?? [];
      if (candidates.length === 0) continue;

      let bestMatch = null;
      for (const authorToMatch of authorFallbacks) {
        let bestScore = 0;
        for (const media of candidates) {
          const score = scoreAniListCandidate(media, authorToMatch);
          if (score > bestScore) {
            bestScore = score;
            bestMatch = media;
          }
        }
        if (bestMatch) break;
      }

      if (bestMatch) {
        return {
          source: "anilist",
          anilist_id: bestMatch.id ?? null,
          anilist_title_en: bestMatch.title?.english ?? null,
          anilist_title_romaji: bestMatch.title?.romaji ?? null,
          jp_start_year: bestMatch.startDate?.year ?? null,
          jp_end_year: bestMatch.endDate?.year ?? null,
          jp_volumes: bestMatch.volumes ?? null,
          synopsis_en: stripHtml(bestMatch.description),
          cover_url:
            bestMatch.coverImage?.extraLarge ||
            bestMatch.coverImage?.large ||
            null,
        };
      }
    } catch {
      // Continue to next search term or fallback tier
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Tier 2: Jikan API v4
// ---------------------------------------------------------------------------

async function fetchFromJikan(row) {
  const searchTerms = buildSearchTerms(row);

  const authorFallbacks = [row.Art_author, row.Story_author, row.Original_creator]
    .map((a) => (a || "").trim())
    .filter((a, idx, arr) => a && arr.indexOf(a) === idx);

  for (const term of searchTerms) {
    await sleep(450); // Respect Jikan rate limits (~450ms)
    try {
      const url = `https://api.jikan.moe/v4/manga?q=${encodeURIComponent(
        term
      )}&limit=25`;
      const res = await fetchWithRetry(url, {
        headers: { Accept: "application/json" },
      });

      if (!res.ok) continue;
      const json = await res.json();
      const candidates = json?.data ?? [];

      for (const authorToMatch of authorFallbacks) {
        for (const item of candidates) {
          const authorNames = (item.authors ?? [])
            .map((a) => a.name)
            .filter(Boolean);

          if (matchesAnyArtAuthor(authorToMatch, authorNames)) {
            const coverUrl =
              item.images?.jpg?.large_image_url ||
              item.images?.jpg?.image_url ||
              item.images?.webp?.large_image_url ||
              item.images?.webp?.image_url ||
              null;

            return {
              source: "jikan",
              jp_start_year: item.published?.prop?.from?.year ?? null,
              jp_end_year: item.published?.prop?.to?.year ?? null,
              jp_volumes: item.volumes ?? null,
              synopsis_en: stripHtml(item.synopsis),
              cover_url: coverUrl,
            };
          }
        }
      }
    } catch {
      // Continue to next search term or fallback tier
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// Tier 3: Google Books API
// ---------------------------------------------------------------------------

function upgradeGoogleBooksCoverUrl(rawUrl) {
  if (!rawUrl) return null;
  let url = rawUrl.replace(/^http:\/\//i, "https://");
  url = url.replace(/&edge=curl/gi, "");
  if (/([?&])zoom=\d+/i.test(url)) {
    url = url.replace(/([?&])zoom=\d+/i, "$1zoom=1");
  } else {
    url += (url.includes("?") ? "&" : "?") + "zoom=1";
  }
  return url;
}

function extractGoogleBooksPayload(info) {
  const links = info.imageLinks ?? {};
  const rawCover =
    links.extraLarge ||
    links.large ||
    links.medium ||
    links.thumbnail ||
    links.smallThumbnail ||
    null;

  const yearMatch = (info.publishedDate || "").match(/^(\d{4})/);
  const pubYear = yearMatch ? Number(yearMatch[1]) : null;

  return {
    source: "google_books",
    jp_start_year: pubYear,
    jp_end_year: null,
    jp_volumes: null,
    synopsis_en: stripHtml(info.description),
    cover_url: upgradeGoogleBooksCoverUrl(rawCover),
  };
}

function titlesRoughlyMatch(expectedTitle, candidateTitle) {
  const a = normalizeNameTokens(expectedTitle).join(" ");
  const b = normalizeNameTokens(candidateTitle).join(" ");
  if (!a || !b) return false;
  return a === b || b.includes(a) || a.includes(b);
}

async function fetchFromGoogleBooks(row) {
  const artistRaw = normalizeQueryText(
    row.Art_author || row.Story_author || row.Original_creator
  );
  const firstArtist = splitSheetAuthors(artistRaw)[0] || "";
  const titleEn = normalizeQueryText(row.Title_en);
  const titleMain = normalizeQueryText(row.Title);
  const titleJa = normalizeQueryText(row.Title_ja);

  const freeQueries = [];
  if (titleEn && firstArtist) freeQueries.push(`${titleEn} ${firstArtist}`);
  if (titleMain && firstArtist) freeQueries.push(`${titleMain} ${firstArtist}`);
  if (titleJa) freeQueries.push(titleJa);
  if (titleEn) freeQueries.push(titleEn);
  if (titleMain) freeQueries.push(titleMain);

  const uniqueQueries = freeQueries.filter(
    (q, idx, arr) => q && arr.indexOf(q) === idx
  );

  for (const query of uniqueQueries) {
    await sleep(300);
    try {
      const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(
        query
      )}&maxResults=10`;

      const res = await fetchWithRetry(url, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;

      const json = await res.json();
      const items = json?.items ?? [];

      // Prefer an item that has a cover image and matches title or author
      for (const item of items) {
        const info = item.volumeInfo;
        if (!info || !info.imageLinks) continue;

        const authors = info.authors ?? [];
        const authorOk = artistRaw && matchesAnyArtAuthor(artistRaw, authors);
        const titleOk =
          titlesRoughlyMatch(titleEn, info.title) ||
          titlesRoughlyMatch(titleMain, info.title) ||
          titlesRoughlyMatch(titleJa, info.title);

        if (authorOk || titleOk) {
          return extractGoogleBooksPayload(info);
        }
      }
    } catch {
      // Continue
    }
  }

  return null;
}

const ANILIST_BY_ID_QUERY = `
query ($id: Int) {
  Media(id: $id, type: MANGA) {
    id
    title {
      romaji
      english
      native
    }
    startDate {
      year
    }
    endDate {
      year
    }
    volumes
    description(asHtml: false)
    coverImage {
      extraLarge
      large
    }
  }
}
`;

async function fetchAniListById(id) {
  await sleep(700);
  try {
    const res = await fetchWithRetry("https://graphql.anilist.co", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query: ANILIST_BY_ID_QUERY,
        variables: { id: Number(id) },
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const media = json?.data?.Media;
    if (!media) return null;

    return {
      source: "anilist",
      anilist_id: media.id ?? null,
      anilist_title_en: media.title?.english ?? null,
      anilist_title_romaji: media.title?.romaji ?? null,
      jp_start_year: media.startDate?.year ?? null,
      jp_end_year: media.endDate?.year ?? null,
      jp_volumes: media.volumes ?? null,
      synopsis_en: stripHtml(media.description),
      cover_url: media.coverImage?.extraLarge || media.coverImage?.large || null,
    };
  } catch {
    return null;
  }
}

async function fetchJikanById(malId) {
  await sleep(450);
  try {
    const res = await fetchWithRetry(
      `https://api.jikan.moe/v4/manga/${Number(malId)}`,
      { headers: { Accept: "application/json" } }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const item = json?.data;
    if (!item) return null;

    const coverUrl =
      item.images?.jpg?.large_image_url ||
      item.images?.jpg?.image_url ||
      item.images?.webp?.large_image_url ||
      item.images?.webp?.image_url ||
      null;

    return {
      source: "jikan",
      mal_id: item.mal_id ?? Number(malId),
      jp_start_year: item.published?.prop?.from?.year ?? null,
      jp_end_year: item.published?.prop?.to?.year ?? null,
      jp_volumes: item.volumes ?? null,
      synopsis_en: stripHtml(item.synopsis),
      cover_url: coverUrl,
    };
  } catch {
    return null;
  }
}

async function fetchMetadataThreeTier(row, existing) {
  if (existing?.anilist_id) {
    const byAniListId = await fetchAniListById(existing.anilist_id);
    if (byAniListId) return byAniListId;
  }
  if (existing?.mal_id) {
    const byMalId = await fetchJikanById(existing.mal_id);
    if (byMalId) return byMalId;
  }

  if (!existing?.skip_manga_apis) {
    const tier1 = await fetchFromAniList(row);
    if (tier1) return tier1;

    const tier2 = await fetchFromJikan(row);
    if (tier2) return tier2;
  }

  const tier3 = await fetchFromGoogleBooks(row);
  if (tier3) return tier3;

  return null;
}

// ---------------------------------------------------------------------------
// Cover Storage & Manual Override Protection
// ---------------------------------------------------------------------------

async function findExistingCover(slug) {
  for (const ext of COVER_EXTENSIONS) {
    const candidate = path.join(COVERS_DIR, `${slug}${ext}`);
    if (await fileExists(candidate)) {
      return candidate;
    }
  }
  return null;
}

function extensionFromContentType(contentType, url) {
  const ct = (contentType || "").toLowerCase();
  if (ct.includes("image/png")) return ".png";
  if (ct.includes("image/webp")) return ".webp";
  if (ct.includes("image/jpeg") || ct.includes("image/jpg")) return ".jpg";

  const cleanUrl = (url || "").split("?")[0].toLowerCase();
  if (cleanUrl.endsWith(".png")) return ".png";
  if (cleanUrl.endsWith(".webp")) return ".webp";
  return ".jpg";
}

async function downloadCover(slug, coverUrl, existingCoverPath) {
  if (!coverUrl) return { ok: false };

  try {
    const res = await fetchWithRetry(coverUrl);
    if (!res.ok) return { ok: false };

    const contentType = res.headers.get("content-type") || "";
    if (!contentType.startsWith("image/") && !contentType.includes("octet-stream")) {
      return { ok: false };
    }

    const ext = extensionFromContentType(contentType, coverUrl);
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length === 0) return { ok: false };

    await fs.mkdir(COVERS_DIR, { recursive: true });
    const targetPath = path.join(COVERS_DIR, `${slug}${ext}`);

    if (existingCoverPath && existingCoverPath !== targetPath) {
      await fs.unlink(existingCoverPath).catch(() => {});
    }

    await fs.writeFile(targetPath, buffer);
    return { ok: true, path: targetPath };
  } catch {
    return { ok: false };
  }
}

// ---------------------------------------------------------------------------
// International Title Audit Report
// ---------------------------------------------------------------------------

function normalizeTitleForCompare(title) {
  return (title || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function isAsciiRomaji(text) {
  return /^[\x20-\x7E\u00C0-\u024F\u1E00-\u1EFF]+$/.test((text || "").trim());
}

function buildTitleAuditEntries(rows, metaDb) {
  const discrepancies = [];

  for (const row of rows) {
    const slug = buildRowSlug(row);
    const meta = metaDb[slug];
    if (!meta || meta.anilist_id == null) continue;

    const sheetEn = (row.Title_en || "").trim();
    const sheetJp = (row.Title_jp || "").trim();
    const aniEn = (meta.anilist_title_en || "").trim();
    const aniRomaji = (meta.anilist_title_romaji || "").trim();

    const issues = [];

    if (aniEn) {
      if (normalizeTitleForCompare(sheetEn) !== normalizeTitleForCompare(aniEn)) {
        issues.push(`Title_en mismatch (Sheet: "${sheetEn || "(empty)"}" | AniList: "${aniEn}")`);
      }
    } else if (sheetEn) {
      const romajiRef = aniRomaji || sheetJp;
      if (
        !isAsciiRomaji(sheetEn) ||
        (romajiRef &&
          normalizeTitleForCompare(sheetEn) !== normalizeTitleForCompare(romajiRef))
      ) {
        issues.push(
          `Title_en set despite no official AniList English title (Sheet Title_en: "${sheetEn}" | AniList Romaji: "${aniRomaji || "(none)"}")`
        );
      }
    }

    if (aniRomaji) {
      if (normalizeTitleForCompare(sheetJp) !== normalizeTitleForCompare(aniRomaji)) {
        issues.push(`Title_jp mismatch (Sheet: "${sheetJp || "(empty)"}" | AniList: "${aniRomaji}")`);
      }
    }

    if (issues.length > 0) {
      discrepancies.push({
        slug,
        title: row.Title,
        art_author: row.Art_author,
        sheetEn,
        sheetJp,
        aniEn,
        aniRomaji,
        issues,
      });
    }
  }

  return discrepancies;
}

async function writeTitleAuditReport(discrepancies) {
  await fs.mkdir(REPORTS_DIR, { recursive: true });
  const lines = [
    "INTERNATIONAL TITLE AUDIT REPORT",
    `Generated: ${new Date().toISOString()}`,
    `Discrepancies found: ${discrepancies.length}`,
    "=".repeat(80),
    "",
  ];

  if (discrepancies.length === 0) {
    lines.push("All checked entries match AniList official English and Romaji titles.");
  } else {
    for (const item of discrepancies) {
      lines.push(`[${item.slug}] ${item.title} (${item.art_author})`);
      lines.push(`  Sheet   -> Title_en: ${item.sheetEn || "(empty)"} | Title_jp: ${item.sheetJp || "(empty)"}`);
      lines.push(`  AniList -> English : ${item.aniEn || "(none)"} | Romaji  : ${item.aniRomaji || "(none)"}`);
      for (const issue of item.issues) {
        lines.push(`  * ${issue}`);
      }
      lines.push("");
    }
  }

  await fs.writeFile(TITLE_AUDIT_REPORT, lines.join("\n") + "\n", "utf8");
}

async function writeMissingCoversReport(missingRows) {
  await fs.mkdir(REPORTS_DIR, { recursive: true });
  const lines = [
    "MISSING COVERS REPORT",
    `Generated: ${new Date().toISOString()}`,
    `Missing covers: ${missingRows.length}`,
    "=".repeat(80),
    "",
  ];

  if (missingRows.length === 0) {
    lines.push("All rows have a cover image in /covers/.");
  } else {
    for (const row of missingRows) {
      lines.push(
        `${row.slug} | Title: ${row.Title} | Title_en: ${row.Title_en || "-"} | Title_ja: ${row.Title_ja || "-"} | Art_author: ${row.Art_author || "-"}`
      );
    }
  }

  await fs.writeFile(MISSING_COVERS_REPORT, lines.join("\n") + "\n", "utf8");
}

// ---------------------------------------------------------------------------
// 2027+ Wrapped Tracker & Metadata Persistence
// ---------------------------------------------------------------------------

function parseVolumesCount(raw) {
  const n = Number.parseInt(String(raw ?? "").trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function isCompletedStatus(status) {
  return /^(completed?|finished|finit[oa])$/i.test((status || "").trim());
}

function isMetaComplete(entry) {
  if (!entry) return false;
  return Boolean(entry.meta_source || entry.manual);
}

// ---------------------------------------------------------------------------
// Main Sync Pipeline
// ---------------------------------------------------------------------------

async function loadSheetUrl() {
  if (process.env.SHEET_CSV_URL) {
    return process.env.SHEET_CSV_URL.trim();
  }
  const config = await readJsonSafe(CONFIG_PATH, null);
  if (config?.sheetCsvUrl) {
    return String(config.sheetCsvUrl).trim();
  }
  throw new Error(
    "Missing sheet URL. Set SHEET_CSV_URL environment variable or configure sheetCsvUrl in config.json."
  );
}

async function main() {
  const { refreshMeta, forceCovers, help } = parseArgs(process.argv);
  if (help) {
    console.log(
      "Usage: node scripts/sync_metadata.mjs [--refresh-meta] [--force-covers]"
    );
    return;
  }

  const sheetUrl = await loadSheetUrl();
  console.log(`Fetching sheet data from ${sheetUrl}...`);

  const sheetRes = await fetchWithRetry(sheetUrl);
  if (!sheetRes.ok) {
    throw new Error(
      `Failed to fetch sheet (${sheetRes.status} ${sheetRes.statusText})`
    );
  }
  const contentType = sheetRes.headers.get("content-type") || "";
  const rawSheet = await sheetRes.text();
  const rows = parseSheetRows(rawSheet, contentType, sheetUrl);

  const metaDb = await readJsonSafe(META_PATH, {});
  const wrappedLog = await readJsonSafe(WRAPPED_PATH, {});

  const today = getTodayDateString();
  const currentYear = new Date().getFullYear();
  const yearKey = String(currentYear);

  const stats = {
    totalRows: rows.length,
    coversDownloaded: 0,
    coversSkipped: 0,
    missingCovers: [],
    newEntries: 0,
    updatedEntries: 0,
  };

  for (const row of rows) {
    const slug = buildRowSlug(row);
    const existing = metaDb[slug];
    const isNewSlug = !existing;
    const isManual = Boolean(existing?.manual);

    const currentVolsOwned = parseVolumesCount(row.Volumes_owned);
    const currentStatus = (row.Status || "").trim();
    const prevVolsOwned = existing?.last_volumes_owned ?? 0;
    const prevStatus = existing?.last_status ?? "";

    const existingCoverPath = await findExistingCover(slug);
    const needCover = !existingCoverPath || forceCovers;
    const needMeta = !isManual && (!isMetaComplete(existing) || refreshMeta);

    let fetched = null;
    if (needMeta || (needCover && !existing?.cover_url && !isManual)) {
      fetched = await fetchMetadataThreeTier(row, existing);
    }

    // Cover handling (manual override protection)
    if (existingCoverPath && !forceCovers) {
      stats.coversSkipped++;
    } else {
      const coverUrl = fetched?.cover_url || existing?.cover_url || null;
      const dl = await downloadCover(slug, coverUrl, existingCoverPath);
      if (dl.ok) {
        stats.coversDownloaded++;
      } else if (!existingCoverPath) {
        stats.missingCovers.push({ ...row, slug });
      }
    }

    // Metadata entry assembly (preserve manual edits even with --refresh-meta)
    const entry = existing ? { ...existing } : {};

    if (fetched && !isManual) {
      entry.meta_source = fetched.source;
      if (fetched.anilist_id !== undefined) entry.anilist_id = fetched.anilist_id;
      if (fetched.anilist_title_en !== undefined) {
        entry.anilist_title_en = fetched.anilist_title_en;
      }
      if (fetched.anilist_title_romaji !== undefined) {
        entry.anilist_title_romaji = fetched.anilist_title_romaji;
      }
      if (fetched.cover_url) entry.cover_url = fetched.cover_url;

      if (refreshMeta || entry.jp_start_year == null) {
        entry.jp_start_year = fetched.jp_start_year ?? entry.jp_start_year ?? null;
      }
      if (refreshMeta || entry.jp_end_year == null) {
        entry.jp_end_year = fetched.jp_end_year ?? entry.jp_end_year ?? null;
      }
      if (refreshMeta || entry.jp_volumes == null) {
        entry.jp_volumes = fetched.jp_volumes ?? entry.jp_volumes ?? null;
      }
      if (refreshMeta || !entry.synopsis_en) {
        entry.synopsis_en = fetched.synopsis_en || entry.synopsis_en || "";
      }
    }

    // Automatic Temporary Badge Timestamps
    if (isNewSlug) {
      entry.added_at = today;
      stats.newEntries++;
    } else if (currentVolsOwned > prevVolsOwned) {
      entry.updated_at = today;
      stats.updatedEntries++;
    }

    // 2027+ Annual Wrapped Log
    if (currentYear < 2027) {
      entry.baseline_pre_2027 = true;
    } else {
      if (!wrappedLog[yearKey]) {
        wrappedLog[yearKey] = {
          new_series: [],
          volumes_added: [],
          series_completed: [],
        };
      }
      const yearBucket = wrappedLog[yearKey];
      const baseEvent = {
        date: today,
        slug,
        title_en: row.Title_en || "",
        title_jp: row.Title_jp || "",
        art_author: row.Art_author || "",
        original_creator: row.Original_creator || "",
      };

      if (isNewSlug) {
        yearBucket.new_series.push({
          ...baseEvent,
          volumes_added: currentVolsOwned,
        });
      } else if (currentVolsOwned > prevVolsOwned) {
        yearBucket.volumes_added.push({
          ...baseEvent,
          from_vols: prevVolsOwned,
          to_vols: currentVolsOwned,
          delta: currentVolsOwned - prevVolsOwned,
        });
      }

      if (!isCompletedStatus(prevStatus) && isCompletedStatus(currentStatus)) {
        yearBucket.series_completed.push(baseEvent);
      }
    }

    entry.last_volumes_owned = currentVolsOwned;
    entry.last_status = currentStatus;
    metaDb[slug] = entry;
  }

  await writeJsonPretty(META_PATH, metaDb);
  await writeJsonPretty(WRAPPED_PATH, wrappedLog);

  await writeMissingCoversReport(stats.missingCovers);
  const titleDiscrepancies = buildTitleAuditEntries(rows, metaDb);
  await writeTitleAuditReport(titleDiscrepancies);

  console.log("\n=== Sync Summary ===");
  console.log(`Total rows processed     : ${stats.totalRows}`);
  console.log(`Covers downloaded        : ${stats.coversDownloaded}`);
  console.log(`Skipped existing covers  : ${stats.coversSkipped}`);
  console.log(`Missing covers           : ${stats.missingCovers.length}`);
  console.log(`Title discrepancies      : ${titleDiscrepancies.length}`);
  console.log(`New entries logged       : ${stats.newEntries}`);
  console.log(`Updated entries logged   : ${stats.updatedEntries}`);
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exitCode = 1;
});
