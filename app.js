/* ==========================================================================
   Ressources R&T — explorateur Google Drive (API v3, lecture seule)
   Routes (hash) :
     #/                         accueil
     #/s1                       racine du semestre
     #/s1/<id>/<id>             sous-dossiers (chaîne d'IDs depuis la racine)
     #/s1/<id>?open=<fileId>    fichier ouvert dans le lecteur
   ========================================================================== */
(() => {
  "use strict";

  const CFG = window.RT_CONFIG || {};
  const API_KEY = (CFG.apiKey || "").trim();
  const SEMESTERS = CFG.semesters || [];
  const SEM_BY_ID = Object.fromEntries(SEMESTERS.map(s => [s.id, s]));
  const API = "https://www.googleapis.com/drive/v3/";
  const CACHE_TTL = 60 * 1000;
  const SITE_TITLE = "Ressources R&T — Maxence Debailleul";

  const $ = sel => document.querySelector(sel);
  const el = {
    app: $("#app"), home: $("#home"), browser: $("#browser"), error: $("#error"),
    years: $("#years"), crumbs: $("#crumbs"), up: $("#up"),
    title: $("#folder-title"), meta: $("#folder-meta"),
    search: $("#search"), list: $("#list"),
    viewer: $("#viewer"), vIcon: $("#viewer-icon"), vTitle: $("#viewer-title"), vSub: $("#viewer-sub"),
    vFrame: $("#viewer-frame"), vDownload: $("#viewer-download"), vClose: $("#viewer-close"),
    vPrev: $("#viewer-prev"), vNext: $("#viewer-next"), vLoading: $(".viewer-loading")
  };
  $("#year").textContent = new Date().getFullYear();

  /* ---------------------------------------------------------------- utils */
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fold = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  const dateFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });

  function fmtDate(iso) { return iso ? dateFmt.format(new Date(iso)) : ""; }
  function fmtRelative(iso) {
    if (!iso) return "";
    const diff = (new Date(iso) - Date.now()) / 1000;
    const units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
    for (const [u, s] of units) if (Math.abs(diff) >= s) return rtf.format(Math.round(diff / s), u);
    return "à l'instant";
  }
  function fmtSize(bytes) {
    const n = Number(bytes);
    if (!n) return "";
    const u = ["o", "Ko", "Mo", "Go"];
    const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1);
    return (n / 1024 ** i).toLocaleString("fr-FR", { maximumFractionDigits: i ? 1 : 0 }) + " " + u[i];
  }
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

  /* ---------------------------------------------------------- file types */
  const P = {
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  };
  const ICONS = {
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/>',
    pdf: P.file + '<path d="M8.5 13h7M8.5 16.5h4.5"/>',
    doc: P.file + '<path d="M8.5 12h7M8.5 15h7M8.5 18h4"/>',
    slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
    sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-9 9"/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>',
    audio: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    zip: P.file + '<path d="M10 7h1M10 10h1M10 13h1M10 16.5h1"/>',
    code: P.file + '<path d="M9.5 12.5l-2 2 2 2M14.5 12.5l2 2-2 2"/>',
    net: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2h12v2"/>',
    other: P.file
  };
  const KINDS = {
    folder: { label: "Dossier", color: "#ff9a4d" },
    pdf:    { label: "PDF", color: "#f0524f" },
    doc:    { label: "Document", color: "#5b9cf6" },
    slides: { label: "Présentation", color: "#f5b82e" },
    sheet:  { label: "Tableur", color: "#2fbf71" },
    image:  { label: "Image", color: "#b07cf7" },
    video:  { label: "Vidéo", color: "#f06292" },
    audio:  { label: "Audio", color: "#26c6b5" },
    zip:    { label: "Archive", color: "#9aa5b4" },
    code:   { label: "Code / texte", color: "#4fc3f7" },
    net:    { label: "Packet Tracer", color: "#4dd0a8" },
    other:  { label: "Fichier", color: "#8b94a3" }
  };

  function kindOf(mime = "", name = "") {
    const m = mime.toLowerCase();
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || "";
    if (m === "application/vnd.google-apps.folder") return "folder";
    if (m === "application/pdf" || ext === "pdf") return "pdf";
    if (m === "application/vnd.google-apps.document" || /msword|wordprocessingml|opendocument\.text|rtf/.test(m) || ["doc", "docx", "odt", "rtf"].includes(ext)) return "doc";
    if (m === "application/vnd.google-apps.presentation" || /powerpoint|presentationml|opendocument\.presentation/.test(m) || ["ppt", "pptx", "odp"].includes(ext)) return "slides";
    if (m === "application/vnd.google-apps.spreadsheet" || /excel|spreadsheetml|opendocument\.spreadsheet|text\/csv/.test(m) || ["xls", "xlsx", "ods", "csv"].includes(ext)) return "sheet";
    if (m.startsWith("image/") || m === "application/vnd.google-apps.drawing") return "image";
    if (m.startsWith("video/")) return "video";
    if (m.startsWith("audio/")) return "audio";
    if (["pkt", "pka", "pkz", "gns3", "gns3project", "unl"].includes(ext)) return "net";
    if (/zip|rar|7z|tar|gzip|bzip|x-compressed/.test(m) || ["zip", "rar", "7z", "tar", "gz", "tgz", "bz2"].includes(ext)) return "zip";
    if (m.startsWith("text/") || /json|xml|javascript|x-sh|x-python|x-yaml/.test(m) || ["py", "c", "h", "cpp", "js", "sh", "txt", "md", "json", "yml", "yaml", "conf", "cfg", "ini", "log", "html", "css", "java", "sci", "sce", "m", "vhd", "vhdl", "sql"].includes(ext)) return "code";
    return "other";
  }
  function iconHTML(kind) {
    const k = KINDS[kind] || KINDS.other;
    return `<span class="ficon" style="--c:${k.color}"><svg viewBox="0 0 24 24">${ICONS[kind] || ICONS.other}</svg></span>`;
  }

  /* Lien de téléchargement (null = pas téléchargeable) */
  function downloadInfo(item) {
    const id = encodeURIComponent(item.targetId);
    switch (item.mime) {
      case "application/vnd.google-apps.document":     return { url: `https://docs.google.com/document/d/${id}/export?format=pdf`, label: "PDF" };
      case "application/vnd.google-apps.presentation": return { url: `https://docs.google.com/presentation/d/${id}/export/pdf`, label: "PDF" };
      case "application/vnd.google-apps.spreadsheet":  return { url: `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, label: "XLSX" };
      case "application/vnd.google-apps.drawing":      return { url: `https://docs.google.com/drawings/d/${id}/export/png`, label: "PNG" };
    }
    if (item.mime.startsWith("application/vnd.google-apps.")) return null;
    return { url: `https://drive.google.com/uc?export=download&id=${id}`, label: "" };
  }

  /* ----------------------------------------------------------------- API */
  class DriveError extends Error {
    constructor(type, info = {}) { super(info.message || type); this.type = type; Object.assign(this, info); }
  }

  async function api(path, params = {}) {
    if (!API_KEY) throw new DriveError("nokey");
    const qs = new URLSearchParams({ ...params, key: API_KEY });
    let res;
    try {
      res = await fetch(API + path + "?" + qs.toString());
    } catch (e) {
      throw new DriveError(navigator.onLine === false ? "offline" : "network", { message: e.message });
    }
    if (res.ok) return res.json();
    let body = {};
    try { body = await res.json(); } catch (_) { /* ignore */ }
    const e = body.error || {};
    const reasons = [
      ...(e.errors || []).map(x => x.reason),
      ...(e.details || []).map(x => x.reason)
    ].filter(Boolean);
    throw new DriveError("http", { status: res.status, message: e.message || res.statusText, reasons });
  }

  const cache = new Map(); // folderId -> { t, items, pending }

  function normalize(f) {
    const sc = f.shortcutDetails;
    const mime = sc ? (sc.targetMimeType || "") : f.mimeType;
    return {
      id: f.id,
      targetId: sc ? sc.targetId : f.id,
      name: f.name,
      mime,
      kind: kindOf(mime, f.name),
      modified: f.modifiedTime,
      size: f.size
    };
  }

  function sortItems(items) {
    return items.sort((a, b) =>
      (a.kind === "folder" ? 0 : 1) - (b.kind === "folder" ? 0 : 1) || collator.compare(a.name, b.name));
  }

  function listFolder(folderId, { force = false } = {}) {
    const hit = cache.get(folderId);
    if (hit && !force) {
      if (hit.pending) return hit.pending;
      if (Date.now() - hit.t < CACHE_TTL) return Promise.resolve(hit.items);
    }
    const pending = (async () => {
      const files = [];
      let pageToken;
      do {
        const params = {
          q: `'${folderId}' in parents and trashed = false`,
          fields: "nextPageToken, files(id, name, mimeType, modifiedTime, size, shortcutDetails(targetId, targetMimeType))",
          pageSize: "1000",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true"
        };
        if (pageToken) params.pageToken = pageToken;
        const data = await api("files", params);
        files.push(...(data.files || []));
        pageToken = data.nextPageToken;
      } while (pageToken);
      return sortItems(files.map(normalize));
    })();
    cache.set(folderId, { pending });
    return pending.then(
      items => { cache.set(folderId, { t: Date.now(), items }); return items; },
      err => { cache.delete(folderId); throw err; }
    );
  }

  /* --------------------------------------------------------------- errors */
  function describeError(err) {
    const origin = location.origin;
    if (!(err instanceof DriveError)) {
      return { title: "Une erreur inattendue est survenue", text: "Recharge la page. Si le problème persiste, réessaie plus tard.", details: String(err && err.message || err) };
    }
    if (err.type === "nokey") return {
      title: "Clé API Google Drive manquante",
      text: "Le site a besoin d'une clé API pour lire les dossiers Drive. Renseigne-la dans le champ <code>apiKey</code> du fichier <code>config.js</code>."
    };
    if (err.type === "offline") return { title: "Tu es hors ligne", text: "Vérifie ta connexion Internet puis réessaie." };
    if (err.type === "network") return { title: "Impossible de joindre Google Drive", text: "La connexion à l'API Google a échoué (réseau, bloqueur de contenu ou pare-feu). Réessaie dans un instant.", details: err.message };
    if (err.type === "notfound") return { title: "Dossier introuvable", text: "Ce dossier n'existe plus, a été déplacé ou renommé. Reviens au semestre pour retrouver ton chemin." };

    const blob = fold([err.message, ...(err.reasons || [])].join(" "));
    const details = `HTTP ${err.status} · ${err.message}`;
    if (/referer|referrer|permission denied on the service|access_denied/.test(blob)) return {
      title: "Ce site n'est pas autorisé à utiliser la clé API",
      text: `La clé API est restreinte à d'autres adresses. Dans Google Cloud Console, ajoute <code>${esc(origin)}/*</code> aux référents HTTP autorisés de la clé (et vérifie que « Google Drive API » fait partie des API autorisées).`, details
    };
    if (/api key not valid|api_key_invalid|keyinvalid|key expired|api key expired/.test(blob)) return {
      title: "Clé API invalide",
      text: "La clé renseignée dans <code>config.js</code> n'est pas reconnue par Google. Vérifie qu'elle a été copiée en entier et qu'elle n'a pas été supprimée.", details
    };
    if (/accessnotconfigured|service_disabled|has not been used|it is disabled|is disabled/.test(blob)) return {
      title: "L'API Google Drive n'est pas activée",
      text: "Active « Google Drive API » dans la bibliothèque d'API du projet Google Cloud de la clé, puis patiente une ou deux minutes.", details
    };
    if (/api_key_service_blocked|are blocked/.test(blob)) return {
      title: "Cette clé n'a pas accès à l'API Drive",
      text: "Les restrictions d'API de la clé n'incluent pas « Google Drive API ». Ajoute-la dans les restrictions de la clé.", details
    };
    if (err.status === 404) return {
      title: "Dossier introuvable ou non partagé",
      text: "Google Drive ne trouve pas ce dossier avec la clé API. Vérifie qu'il est partagé en « Tous les utilisateurs disposant du lien » (lecteur).", details
    };
    if (err.status === 429 || /ratelimit|quota|userratelimit/.test(blob)) return {
      title: "Trop de requêtes",
      text: "Le quota de l'API Google Drive est temporairement atteint. Réessaie dans une minute.", details
    };
    if (err.status === 403) return {
      title: "Accès refusé par Google Drive",
      text: "Le dossier n'est peut-être pas partagé publiquement, ou la clé API est mal configurée.", details
    };
    return { title: "Erreur Google Drive", text: "Google Drive a renvoyé une erreur. Réessaie dans un instant.", details };
  }

  function errorHTML(err, { retry = true, home = true } = {}) {
    const d = describeError(err);
    return `<div class="alert" role="alert">
      <span class="big"><svg viewBox="0 0 24 24"><path d="M12 8v5M12 16.5v.01"/><path d="M10.3 3.9L2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg></span>
      <h2>${esc(d.title)}</h2>
      <p>${d.text}</p>
      ${d.details ? `<p class="details">${esc(d.details)}</p>` : ""}
      <div class="actions">
        ${retry ? `<button class="btn" type="button" data-action="retry">Réessayer</button>` : ""}
        ${home ? `<a class="btn ghost" href="#/">Retour à l'accueil</a>` : ""}
      </div>
    </div>`;
  }

  /* -------------------------------------------------------------- router */
  function parseHash() {
    const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
    const [pathPart, query = ""] = raw.split("?");
    const parts = pathPart.split("/").filter(Boolean);
    const open = new URLSearchParams(query).get("open");
    return { semId: (parts[0] || "").toLowerCase(), path: parts.slice(1), open };
  }
  const folderHash = (semId, path) => "#/" + [semId, ...path].join("/");

  let routeToken = 0;
  let view = null;           // { semId, path, items, files, crumbs, name }
  let lastRouteKey = null;
  let viewerFromList = false;

  async function route() {
    const r = parseHash();
    const token = ++routeToken;

    if (!r.semId) { closeViewer(); lastRouteKey = null; return showHome(); }
    const sem = SEM_BY_ID[r.semId];
    if (!sem) { location.replace("#/"); return; }

    const key = folderHash(r.semId, r.path);
    const sameFolder = key === lastRouteKey && view && view.key === key;
    if (!sameFolder) {
      viewerFromList = false;
      await showFolder(sem, r.path, key, token);
      if (token !== routeToken) return;
    }
    lastRouteKey = key;

    if (r.open) {
      if (!view || view.key !== key) return;          // dossier en erreur
      const item = view.items.find(i => i.id === r.open && i.kind !== "folder");
      if (!item) { location.replace(key); return; }
      if (sameFolder && el.viewer.hidden) viewerFromList = true;
      openViewer(item);
    } else {
      closeViewer();
    }
  }

  function showOnly(section) {
    for (const s of [el.home, el.browser, el.error]) s.hidden = s !== section;
  }

  /* ---------------------------------------------------------------- home */
  let homeRendered = false;
  function showHome() {
    document.title = SITE_TITLE;
    showOnly(el.home);
    if (homeRendered) { refreshHomeStats(); return; }
    homeRendered = true;

    const years = {};
    SEMESTERS.forEach(s => (years[s.year] = years[s.year] || []).push(s));
    const yearLabel = { RT1: "1re année", RT2: "2e année", RT3: "3e année" };
    let i = 0;
    el.years.innerHTML = Object.entries(years).map(([y, sems]) => `
      <section class="year" aria-labelledby="y-${esc(y)}">
        <div class="year-head"><h2 id="y-${esc(y)}">${esc(y)}</h2><span>${esc(yearLabel[y] || "")}</span></div>
        <div class="cards">
          ${sems.map(s => `
            <a class="card" href="#/${esc(s.id)}" style="animation-delay:${(i++) * 60}ms" data-sem="${esc(s.id)}">
              <div class="card-top">
                <span class="card-num">${esc(s.label)}</span>
                <span class="card-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span>
              </div>
              <div>
                <h3 class="card-title">${esc(s.title)}</h3>
                <p class="card-stats"><span class="sk"></span></p>
              </div>
            </a>`).join("")}
        </div>
      </section>`).join("") + `<div id="home-alert"></div>`;

    el.years.querySelectorAll(".card").forEach(c => c.addEventListener("pointermove", e => {
      const r = c.getBoundingClientRect();
      c.style.setProperty("--mx", `${e.clientX - r.left}px`);
      c.style.setProperty("--my", `${e.clientY - r.top}px`);
    }));
    refreshHomeStats();
  }

  function refreshHomeStats() {
    let shownError = false;
    const alertBox = $("#home-alert");
    alertBox.innerHTML = "";
    SEMESTERS.forEach(s => {
      const stats = el.years.querySelector(`.card[data-sem="${s.id}"] .card-stats`);
      listFolder(s.folderId).then(items => {
        const folders = items.filter(i => i.kind === "folder").length;
        const files = items.length - folders;
        const last = items.reduce((m, i) => (i.modified > m ? i.modified : m), "");
        const parts = [];
        if (folders) parts.push(plural(folders, "dossier", "dossiers"));
        if (files) parts.push(plural(files, "fichier", "fichiers"));
        if (!parts.length) parts.push("Bientôt disponible");
        if (last) parts.push("maj " + fmtRelative(last));
        stats.textContent = parts.join(" · ");
      }, err => {
        stats.textContent = "Indisponible pour le moment";
        if (!shownError) {
          shownError = true;
          alertBox.innerHTML = `<div style="margin-top:8px">${errorHTML(err, { home: false })}</div>`;
        }
      });
    });
  }

  /* -------------------------------------------------------------- folder */
  function skeletonRows(n = 6) {
    return Array.from({ length: n }, (_, i) => `
      <div class="row skel" aria-hidden="true">
        <span class="ficon sk"></span>
        <div class="row-main"><div class="sk sk-line" style="width:${45 + ((i * 37) % 40)}%"></div></div>
        <span class="row-type"><span class="sk sk-line" style="display:block;width:70px"></span></span>
        <span class="row-date"><span class="sk sk-line" style="display:block;width:80px;margin-left:auto"></span></span>
      </div>`).join("");
  }

  function renderCrumbs(crumbs) {
    const sep = `<span class="sep" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></span>`;
    const home = `<a class="crumb-home" href="#/">Accueil</a>`;
    el.crumbs.innerHTML = [home, ...crumbs.map((c, i) =>
      i === crumbs.length - 1
        ? `<span class="cur" aria-current="page" title="${esc(c.name)}">${esc(c.name)}</span>`
        : `<a href="${esc(c.hash)}" title="${esc(c.name)}">${esc(c.name)}</a>`)].join(sep);
    el.crumbs.scrollLeft = el.crumbs.scrollWidth;
  }

  async function showFolder(sem, path, key, token) {
    showOnly(el.browser);
    el.search.value = "";
    const semName = `${sem.label} · ${sem.title}`;

    // Affichage immédiat avec ce qu'on sait déjà
    const prevCrumbs = view && view.crumbs ? view.crumbs : [];
    const guess = [{ name: semName, hash: folderHash(sem.id, []) },
      ...path.map((id, i) => ({ name: (prevCrumbs.find(c => c.hash === folderHash(sem.id, path.slice(0, i + 1))) || {}).name || "…", hash: folderHash(sem.id, path.slice(0, i + 1)) }))];
    renderCrumbs(guess);
    el.title.textContent = guess[guess.length - 1].name;
    el.meta.innerHTML = `<span class="sk" style="display:inline-block;width:180px;height:.8em"></span>`;
    el.up.href = path.length ? folderHash(sem.id, path.slice(0, -1)) : "#/";
    el.up.setAttribute("aria-label", path.length ? "Dossier parent" : "Accueil");
    el.list.innerHTML = skeletonRows();
    el.list.classList.remove("is-error");
    el.search.parentElement.hidden = false;
    view = null;

    try {
      // Résolution du chemin : chaque ID doit être un sous-dossier du précédent.
      let folderId = sem.folderId;
      const crumbs = [{ name: semName, hash: folderHash(sem.id, []) }];
      for (let i = 0; i < path.length; i++) {
        const items = await listFolder(folderId);
        if (token !== routeToken) return;
        const it = items.find(x => x.id === path[i] && x.kind === "folder");
        if (!it) throw new DriveError("notfound");
        folderId = it.targetId;
        crumbs.push({ name: it.name, hash: folderHash(sem.id, path.slice(0, i + 1)) });
      }
      const items = await listFolder(folderId);
      if (token !== routeToken) return;

      const name = crumbs[crumbs.length - 1].name;
      view = { key, semId: sem.id, path, folderId, items, files: items.filter(i => i.kind !== "folder"), crumbs, name };
      document.title = `${name} — Ressources R&T`;
      renderCrumbs(crumbs);
      el.title.textContent = name;
      renderMeta(items);
      renderList();
    } catch (err) {
      if (token !== routeToken) return;
      view = null;
      el.meta.textContent = "";
      el.list.classList.add("is-error");
      el.search.parentElement.hidden = true;
      el.list.innerHTML = errorHTML(err);
    }
  }

  function renderMeta(items) {
    const folders = items.filter(i => i.kind === "folder").length;
    const files = items.length - folders;
    const last = items.reduce((m, i) => (i.modified > m ? i.modified : m), "");
    const parts = [];
    if (folders) parts.push(plural(folders, "dossier", "dossiers"));
    if (files) parts.push(plural(files, "fichier", "fichiers"));
    if (!parts.length) parts.push("Dossier vide");
    if (last) parts.push(`mis à jour ${fmtRelative(last)}`);
    el.meta.textContent = parts.join(" · ");
  }

  function highlight(name, q) {
    if (!q) return esc(name);
    const f = fold(name);
    const idx = f.indexOf(q);
    // fold() conserve la longueur pour les caractères latins usuels (NFD + suppression des diacritiques)
    if (idx < 0 || f.length !== name.length) return esc(name);
    return esc(name.slice(0, idx)) + "<mark>" + esc(name.slice(idx, idx + q.length)) + "</mark>" + esc(name.slice(idx + q.length));
  }

  function renderList() {
    if (!view) return;
    const q = fold(el.search.value.trim());
    const items = q ? view.items.filter(i => fold(i.name).includes(q)) : view.items;
    const base = folderHash(view.semId, view.path);

    if (!view.items.length) {
      el.list.innerHTML = `<div class="empty"><span class="big"><svg viewBox="0 0 24 24">${ICONS.folder}</svg></span>
        <h3>Ce dossier est vide</h3><p>Les documents apparaîtront ici dès qu'ils seront ajoutés.</p></div>`;
      return;
    }
    if (!items.length) {
      el.list.innerHTML = `<div class="empty"><span class="big"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg></span>
        <h3>Aucun résultat</h3><p>Rien ne correspond à « ${esc(el.search.value.trim())} » dans ce dossier.</p>
        <div class="actions"><button class="btn ghost" type="button" data-action="clear-search">Effacer la recherche</button></div></div>`;
      return;
    }

    const head = `<div class="list-head" aria-hidden="true"><span></span><span>Nom</span><span class="h-type">Type</span><span class="h-date">Modifié</span></div>`;
    el.list.innerHTML = head + items.map((it, i) => {
      const isFolder = it.kind === "folder";
      const href = isFolder ? `${base}/${encodeURIComponent(it.id)}` : `${base}?open=${encodeURIComponent(it.id)}`;
      const k = KINDS[it.kind];
      const size = fmtSize(it.size);
      const sub = [k.label, fmtDate(it.modified), size].filter(Boolean).join(" · ");
      return `<a class="row" href="${esc(href)}" style="animation-delay:${Math.min(i, 20) * 18}ms" title="${esc(it.name)}">
        ${iconHTML(it.kind)}
        <span class="row-main"><span class="row-name">${highlight(it.name, q)}</span><span class="row-sub">${esc(sub)}</span></span>
        <span class="row-type">${esc(k.label)}</span>
        <span class="row-date" title="${esc(it.modified ? new Date(it.modified).toLocaleString("fr-FR") : "")}">${esc(fmtDate(it.modified))}</span>
      </a>`;
    }).join("");
  }

  /* -------------------------------------------------------------- viewer */
  let lastFocus = null;
  let currentFile = null;

  function openViewer(item) {
    if (currentFile && currentFile.id === item.id && !el.viewer.hidden) return;
    if (el.viewer.hidden) lastFocus = document.activeElement;
    currentFile = item;

    el.vIcon.innerHTML = iconHTML(item.kind);
    el.vTitle.textContent = item.name;
    el.vSub.textContent = [KINDS[item.kind].label, item.modified && "modifié le " + fmtDate(item.modified), fmtSize(item.size)].filter(Boolean).join(" · ");

    const dl = downloadInfo(item);
    el.vDownload.hidden = !dl;
    if (dl) {
      el.vDownload.href = dl.url;
      el.vDownload.title = dl.label ? `Télécharger (${dl.label})` : "Télécharger";
    }

    const idx = view.files.findIndex(f => f.id === item.id);
    el.vPrev.disabled = idx <= 0;
    el.vNext.disabled = idx < 0 || idx >= view.files.length - 1;
    const multi = view.files.length > 1;
    el.vPrev.hidden = el.vNext.hidden = !multi;

    setFrame(`https://drive.google.com/file/d/${encodeURIComponent(item.targetId)}/preview`);

    if (el.viewer.hidden) {
      el.viewer.hidden = false;
      document.body.classList.add("no-scroll");
      el.vClose.focus({ preventScroll: true });
    }
    document.title = `${item.name} — Ressources R&T`;
  }

  /* Une nouvelle iframe à chaque fichier : modifier le src d'une iframe existante
     ajouterait des entrées dans l'historique et casserait le bouton « retour ». */
  function setFrame(src) {
    const old = el.vFrame;
    const f = document.createElement("iframe");
    f.id = old.id;
    f.title = old.title;
    f.allow = "autoplay; fullscreen";
    f.allowFullscreen = true;
    // Pas de « allow-popups » ni « allow-top-navigation » : le bouton « ouvrir dans
    // Drive » de l'aperçu est neutralisé, on ne quitte jamais le site.
    f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-downloads");
    f.style.opacity = "0";
    el.vLoading.hidden = !src;
    if (src) {
      f.src = src;
      f.addEventListener("load", () => { f.style.opacity = "1"; el.vLoading.hidden = true; });
    }
    old.replaceWith(f);
    el.vFrame = f;
  }

  function closeViewer() {
    if (el.viewer.hidden) return;
    el.viewer.hidden = true;
    setFrame(null);
    currentFile = null;
    document.body.classList.remove("no-scroll");
    if (view) document.title = `${view.name} — Ressources R&T`;
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
  }

  function requestClose() {
    if (el.viewer.hidden) return;
    const { semId, path } = parseHash();
    if (viewerFromList) { viewerFromList = false; history.back(); }
    else location.replace(folderHash(semId, path));
  }

  function step(dir) {
    if (!view || !currentFile) return;
    const idx = view.files.findIndex(f => f.id === currentFile.id);
    const next = view.files[idx + dir];
    if (!next) return;
    location.replace(`${folderHash(view.semId, view.path)}?open=${encodeURIComponent(next.id)}`);
  }

  el.vClose.addEventListener("click", requestClose);
  el.vPrev.addEventListener("click", () => step(-1));
  el.vNext.addEventListener("click", () => step(1));

  /* -------------------------------------------------------------- events */
  window.addEventListener("hashchange", route);

  document.addEventListener("keydown", e => {
    if (!el.viewer.hidden) {
      if (e.key === "Escape") { e.preventDefault(); requestClose(); }
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "Tab") {           // piège de focus simple dans la modale
        const f = [...el.viewer.querySelectorAll("button:not([disabled]):not([hidden]), a[href]:not([hidden]), iframe")];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    if (!el.browser.hidden) {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); el.search.focus(); }
      else if (e.key === "Escape" && document.activeElement === el.search) {
        if (el.search.value) { el.search.value = ""; renderList(); } else el.search.blur();
      }
    }
  });

  el.search.addEventListener("input", renderList);

  document.addEventListener("click", e => {
    const a = e.target.closest("[data-action]");
    if (!a) return;
    if (a.dataset.action === "retry") { cache.clear(); homeRendered = false; lastRouteKey = null; view = null; route(); }
    if (a.dataset.action === "clear-search") { el.search.value = ""; renderList(); el.search.focus(); }
  });

  // Rafraîchit le dossier courant quand on revient sur l'onglet (contenu « en direct »)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !view) return;
    const entry = cache.get(view.folderId);
    if (entry && entry.t && Date.now() - entry.t > CACHE_TTL) {
      const v = view;
      listFolder(v.folderId, { force: true }).then(items => {
        if (view !== v) return;
        v.items = items; v.files = items.filter(i => i.kind !== "folder");
        renderMeta(items); renderList();
      }).catch(() => {});
    }
  });

  route();
})();
