/**
 * Gestion de livraison d'appartements - Multi-projets
 * Application front-end autonome (données persistées dans localStorage)
 */
(() => {
  'use strict';

  const DEFAULT_PROJECT = {
    id: 'jnane-el-manzah',
    name: 'JNANE EL-MANZAH',
    type: 'F3',
    ghs: [
      { code: 'GH 11', buildings: 14, apartments: 329 },
      { code: 'GH 12', buildings: 14, apartments: 329 },
      { code: 'GH 13', buildings: 12, apartments: 289 },
      { code: 'GH 14', buildings: 6, apartments: 129 }
    ]
  };

  const STORE_KEY = 'livraison_appartements_v2';
  const LEGACY_KEY_PREFIX = 'livraison_appartements_v1_';

  const STATUS = { NON_LIVRE: 'non_livre', EN_COURS: 'en_cours', LIVRE: 'livre' };
  const STATUS_LABELS = { [STATUS.NON_LIVRE]: 'Non livré', [STATUS.EN_COURS]: 'En cours', [STATUS.LIVRE]: 'Livré' };

  let store = { version: 2, currentProjectId: DEFAULT_PROJECT.id, projects: [] };
  let apartments = [];
  let buildingConfigs = [];
  let state = { gh: 'all', building: 'all', status: 'all', search: '', page: 1, pageSize: 50 };
  let configState = { gh: '' };

  function pad(n, size) { return String(n).padStart(size, '0'); }
  function slug(str) { return (str || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'projet'; }
  function slugGh(code) { return code.replace(/\s+/g, ''); }
  function normalize(str) { return (str || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }
  function todayISO() { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`; }
  function formatDateFR(iso) { if (!iso) return ''; const p = iso.split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : iso; }
  function formatLongDateFR(date) { try { return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date); } catch (e) { return date.toLocaleDateString('fr-FR'); } }
  function escapeHtml(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function debounce(fn, delay) { let t = null; return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), delay); }; }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function uid() { return 'p_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4); }

  function currentProject() {
    return store.projects.find(p => p.id === store.currentProjectId) || store.projects[0] || null;
  }

  function distribute(total, count) {
    const base = Math.floor(total / count);
    const remainder = total % count;
    const result = [];
    for (let i = 0; i < count; i++) result.push(base + (i < remainder ? 1 : 0));
    return result;
  }

  function defaultBuildingConfigs(project) {
    return (project.ghs || []).map((gh) => {
      const distribution = distribute(Math.max(0, Number(gh.apartments) || 0), Math.max(1, Number(gh.buildings) || 1));
      return {
        gh: gh.code,
        buildings: distribution.map((count, index) => ({
          name: `Immeuble ${pad(index + 1, 2)}`,
          type: project.type || 'F3',
          count: count
        }))
      };
    });
  }

  function sanitizeBuildingConfigs(project, configs) {
    const defaults = defaultBuildingConfigs(project);
    if (!Array.isArray(configs)) return defaults;
    return defaults.map((defGh) => {
      const foundGh = configs.find((c) => c && c.gh === defGh.gh);
      if (!foundGh || !Array.isArray(foundGh.buildings)) return defGh;
      // if building count differs, preserve by index up to max of both, but keep default structure size as baseline
      const maxLen = Math.max(defGh.buildings.length, foundGh.buildings.length);
      const buildings = [];
      for (let index = 0; index < maxLen; index++) {
        const defB = defGh.buildings[index] || { name: `Immeuble ${pad(index + 1, 2)}`, type: project.type || 'F3', count: 0 };
        const b = foundGh.buildings[index] || {};
        const name = (typeof b.name === 'string' && b.name.trim()) ? b.name.trim() : defB.name;
        const type = (typeof b.type === 'string' && b.type.trim()) ? b.type.trim().toUpperCase() : defB.type;
        const countNum = Number(b.count);
        const count = Number.isFinite(countNum) && countNum >= 0 ? Math.floor(countNum) : defB.count;
        buildings.push({ name, type, count });
      }
      // if no buildings, fall back
      return { gh: defGh.gh, buildings: buildings.length ? buildings : defGh.buildings };
    });
  }

  function generateApartmentsFromConfigs(project, configs) {
    const list = [];
    configs.forEach((gh) => {
      gh.buildings.forEach((building, bIndex) => {
        const count = Math.max(0, Number(building.count) || 0);
        for (let a = 1; a <= count; a++) {
          const aptNumber = pad(a, 2);
          const id = `${slugGh(gh.gh)}-IM${pad(bIndex + 1, 2)}-APT${aptNumber}`;
          list.push({
            id,
            gh: gh.gh,
            building: building.name,
            buildingIndex: bIndex + 1,
            aptNumber: aptNumber,
            type: building.type || project.type || 'F3',
            status: STATUS.NON_LIVRE,
            client: '',
            deliveryDate: '',
            note: ''
          });
        }
      });
    });
    return list;
  }

  function isValidStatus(status) { return Object.values(STATUS).includes(status); }

  function mergeApartments(fresh, existing) {
    const byId = new Map((existing || []).map((a) => [a.id, a]));
    const byKey = new Map((existing || []).map((a) => [`${a.gh}__${a.building}__${a.aptNumber}`, a]));
    return fresh.map((a) => {
      const old = byId.get(a.id) || byKey.get(`${a.gh}__${a.building}__${a.aptNumber}`);
      if (!old) return a;
      return {
        ...a,
        status: isValidStatus(old.status) ? old.status : a.status,
        client: old.client || '',
        deliveryDate: old.deliveryDate || '',
        note: old.note || ''
      };
    });
  }

  function normalizeProject(p, fallbackId) {
    const ghs = Array.isArray(p.ghs) && p.ghs.length ? p.ghs.map((g, i) => ({
      code: String(g.code || `GH ${i + 1}`).trim(),
      buildings: Math.max(1, parseInt(g.buildings, 10) || 1),
      apartments: Math.max(0, parseInt(g.apartments, 10) || 0)
    })) : clone(DEFAULT_PROJECT.ghs);
    const project = {
      id: String(p.id || fallbackId || uid()),
      name: String(p.name || 'Projet').trim() || 'Projet',
      type: String(p.type || 'F3').trim().toUpperCase() || 'F3',
      ghs
    };
    const configs = sanitizeBuildingConfigs(project, p.buildingConfigs);
    const fresh = generateApartmentsFromConfigs(project, configs);
    const apartmentsMerged = mergeApartments(fresh, Array.isArray(p.apartments) ? p.apartments : []);
    project.buildingConfigs = configs;
    project.apartments = apartmentsMerged;
    return project;
  }

  function migrateLegacy() {
    // Try v1 key for default project
    const raw = localStorage.getItem(LEGACY_KEY_PREFIX + DEFAULT_PROJECT.id);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.apartments)) return null;
      return normalizeProject({
        ...clone(DEFAULT_PROJECT),
        buildingConfigs: parsed.buildingConfigs,
        apartments: parsed.apartments
      }, DEFAULT_PROJECT.id);
    } catch (e) {
      return null;
    }
  }

  function getHostApp() {
    try {
      if (window.parent && window.parent !== window && window.parent.App && window.parent.App.db) return window.parent.App;
    } catch (e) {}
    return null;
  }

  function loadStore() {
    const host = getHostApp();
    if (host) {
      try {
        const data = host.db.data || {};
        const embedded = data.livraisonProjets;
        if (embedded && Array.isArray(embedded.projects) && embedded.projects.length) {
          const projects = embedded.projects.map((p, i) => normalizeProject(p, p.id || `p${i + 1}`));
          const currentProjectId = projects.some(p => p.id === embedded.currentProjectId) ? embedded.currentProjectId : projects[0].id;
          return { version: 2, currentProjectId, projects };
        }
        // migrate from localStorage into host db if present
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.projects) && parsed.projects.length) {
            const projects = parsed.projects.map((p, i) => normalizeProject(p, p.id || `p${i + 1}`));
            const currentProjectId = projects.some(p => p.id === parsed.currentProjectId) ? parsed.currentProjectId : projects[0].id;
            return { version: 2, currentProjectId, projects };
          }
        }
      } catch (e) { console.warn('Chargement store hôte impossible', e); }
      const legacy = migrateLegacy();
      const first = legacy || normalizeProject(clone(DEFAULT_PROJECT), DEFAULT_PROJECT.id);
      return { version: 2, currentProjectId: first.id, projects: [first] };
    }

    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.projects) && parsed.projects.length) {
          const projects = parsed.projects.map((p, i) => normalizeProject(p, p.id || `p${i + 1}`));
          const currentProjectId = projects.some(p => p.id === parsed.currentProjectId) ? parsed.currentProjectId : projects[0].id;
          return { version: 2, currentProjectId, projects };
        }
      }
    } catch (e) {
      console.warn('Chargement store impossible', e);
    }

    const legacy = migrateLegacy();
    const first = legacy || normalizeProject(clone(DEFAULT_PROJECT), DEFAULT_PROJECT.id);
    return { version: 2, currentProjectId: first.id, projects: [first] };
  }

  function saveStore() {
    const host = getHostApp();
    if (host) {
      try {
        host.db.data = host.db.data || {};
        host.db.data.livraisonProjets = store;
        if (typeof host.db.persist === 'function') host.db.persist();
        else { localStorage.setItem('chantierpro_web_v1', JSON.stringify(host.db.data)); }
        // also keep a local fallback copy
        try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {}
        return;
      } catch (e) {
        console.warn('Sauvegarde hôte impossible, fallback local.', e);
      }
    }
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  }

  function syncCurrentProjectToStore() {
    const p = currentProject();
    if (!p) return;
    p.buildingConfigs = buildingConfigs;
    p.apartments = apartments;
    // also sync project-level totals from GH configs
    p.ghs = p.ghs.map((gh) => {
      const cfg = buildingConfigs.find(c => c.gh === gh.code);
      return {
        ...gh,
        buildings: cfg ? cfg.buildings.length : gh.buildings,
        apartments: cfg ? cfg.buildings.reduce((s, b) => s + (Number(b.count) || 0), 0) : gh.apartments
      };
    });
  }

  function loadCurrentProjectIntoState() {
    const p = currentProject();
    if (!p) return;
    buildingConfigs = clone(p.buildingConfigs || defaultBuildingConfigs(p));
    apartments = clone(p.apartments || generateApartmentsFromConfigs(p, buildingConfigs));
    // Ensure structure matches
    buildingConfigs = sanitizeBuildingConfigs(p, buildingConfigs);
    apartments = mergeApartments(generateApartmentsFromConfigs(p, buildingConfigs), apartments);
    state.gh = 'all';
    state.building = 'all';
    state.status = 'all';
    state.search = '';
    state.page = 1;
    const search = document.getElementById('searchInput');
    if (search) search.value = '';
  }

  // --------------------------------------------------
  // Calculs
  // --------------------------------------------------
  function getScopedApartments() {
    if (state.gh === 'all') return apartments;
    return apartments.filter((a) => a.gh === state.gh);
  }

  function getFilteredApartments() {
    const q = normalize(state.search);
    return apartments.filter((a) => {
      if (state.gh !== 'all' && a.gh !== state.gh) return false;
      if (state.building !== 'all' && a.building !== state.building) return false;
      if (state.status !== 'all' && a.status !== state.status) return false;
      if (q) {
        const hay = [a.gh, a.building, a.aptNumber, a.type, STATUS_LABELS[a.status], a.client, a.note, a.id].map(normalize).join(' ');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function computeStats(list) {
    const total = list.length;
    let delivered = 0; let inProgress = 0; let pending = 0;
    for (const a of list) {
      if (a.status === STATUS.LIVRE) delivered++;
      else if (a.status === STATUS.EN_COURS) inProgress++;
      else pending++;
    }
    return { total, delivered, inProgress, pending };
  }

  function percent(value, total) { if (!total) return 0; return (value / total) * 100; }
  function percentLabel(value, total) {
    if (!total) return '0%';
    const p = (value / total) * 100;
    if (p > 0 && p < 1) return '< 1%';
    if (p > 99 && p < 100) return '> 99%';
    return (Math.round(p * 10) / 10).toString().replace(/\.0$/, '') + '%';
  }

  function getBuildingsForGh(ghCode) {
    const list = ghCode === 'all' ? apartments : apartments.filter((a) => a.gh === ghCode);
    const seen = new Set();
    const buildings = [];
    for (const a of list) { if (!seen.has(a.building)) { seen.add(a.building); buildings.push(a.building); } }
    buildings.sort((a, b) => {
      const na = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const nb = parseInt(b.replace(/\D/g, ''), 10) || 0;
      if (na !== nb) return na - nb;
      return a.localeCompare(b, 'fr');
    });
    return buildings;
  }

  function totalForGhConfig(ghCode) {
    const gh = buildingConfigs.find((g) => g.gh === ghCode);
    if (!gh) return 0;
    return gh.buildings.reduce((sum, b) => sum + (Number(b.count) || 0), 0);
  }
  function totalAllConfigs() {
    return buildingConfigs.reduce((sum, gh) => sum + gh.buildings.reduce((s, b) => s + (Number(b.count) || 0), 0), 0);
  }

  // --------------------------------------------------
  // Rendu
  // --------------------------------------------------
  function renderProjectSelector() {
    const sel = document.getElementById('projectSelect');
    if (!sel) return;
    sel.innerHTML = store.projects.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === store.currentProjectId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
  }

  function renderHeader() {
    const p = currentProject();
    document.getElementById('projectName').textContent = p ? p.name : '-';
    document.getElementById('projectType').textContent = 'Type ' + (p ? p.type : '-');
    document.getElementById('projectTotal').textContent = apartments.length.toLocaleString('fr-FR') + ' appartements';
    document.getElementById('todayDate').textContent = formatLongDateFR(new Date());
    renderProjectSelector();
  }

  function renderGhNav() {
    const container = document.getElementById('ghNav');
    const allCount = apartments.length;
    document.getElementById('count-all').textContent = allCount.toLocaleString('fr-FR');
    const p = currentProject();
    const ghs = p ? p.ghs : [];
    container.innerHTML = ghs.map((gh) => {
      const count = apartments.filter((a) => a.gh === gh.code).length;
      const active = state.gh === gh.code ? ' active' : '';
      return `
        <button class="nav-item${active}" data-filter="${escapeHtml(gh.code)}">
          <span class="nav-dot"></span>
          <span class="nav-label">${escapeHtml(gh.code)}</span>
          <span class="nav-count">${count}</span>
        </button>`;
    }).join('');
  }

  function renderStats() {
    const scope = getScopedApartments();
    const stats = computeStats(scope);
    document.getElementById('statTotal').textContent = stats.total.toLocaleString('fr-FR');
    document.getElementById('statDelivered').textContent = stats.delivered.toLocaleString('fr-FR');
    document.getElementById('statInProgress').textContent = stats.inProgress.toLocaleString('fr-FR');
    document.getElementById('statPending').textContent = stats.pending.toLocaleString('fr-FR');
    document.getElementById('statDeliveredPct').textContent = percentLabel(stats.delivered, stats.total) + ' du total';
    document.getElementById('statInProgressPct').textContent = percentLabel(stats.inProgress, stats.total) + ' du total';
    document.getElementById('statPendingPct').textContent = percentLabel(stats.pending, stats.total) + ' du total';

    const deliveredPct = percent(stats.delivered, stats.total);
    const progressPct = percent(stats.inProgress, stats.total);
    document.getElementById('barDelivered').style.width = deliveredPct + '%';
    document.getElementById('barProgress').style.width = progressPct + '%';
    document.getElementById('progressPercent').textContent = percentLabel(stats.delivered, stats.total);
    document.getElementById('progressSummary').textContent = stats.delivered.toLocaleString('fr-FR') + ' sur ' + stats.total.toLocaleString('fr-FR') + ' appartements livrés';

    const scopeLabel = state.gh === 'all' ? "Vue d'ensemble" : state.gh;
    document.getElementById('pageTitle').textContent = scopeLabel;
    if (state.gh === 'all') {
      document.getElementById('pageSub').textContent = "Suivi de livraison des appartements par groupe d'habitation et par immeuble.";
    } else {
      const count = scope.length;
      const buildings = getBuildingsForGh(state.gh).length;
      document.getElementById('pageSub').textContent = buildings + ' immeubles · ' + count + ' appartements';
    }
  }

  function renderGhOverview() {
    const container = document.getElementById('ghOverview');
    const p = currentProject();
    const ghs = p ? p.ghs : [];
    const visibleGhs = state.gh === 'all' ? ghs : ghs.filter((g) => g.code === state.gh);
    container.innerHTML = visibleGhs.map((gh) => {
      const list = apartments.filter((a) => a.gh === gh.code);
      const stats = computeStats(list);
      const deliveredPct = percent(stats.delivered, stats.total);
      const progressPct = percent(stats.inProgress, stats.total);
      const active = state.gh === gh.code ? ' active' : '';
      const buildingCount = getBuildingsForGh(gh.code).length;
      return `
        <div class="gh-card${active}" data-gh="${escapeHtml(gh.code)}" tabindex="0" role="button" aria-label="Filtrer ${escapeHtml(gh.code)}">
          <div class="gh-card-header">
            <div>
              <p class="gh-card-title">${escapeHtml(gh.code)}</p>
              <p class="gh-card-sub">${buildingCount} immeubles · ${stats.total} appartements</p>
            </div>
            <span class="gh-card-badge">${percentLabel(stats.delivered, stats.total)}</span>
          </div>
          <div class="gh-stats">
            <div class="gh-stat"><p class="gh-stat-label">Livrés</p><p class="gh-stat-value delivered">${stats.delivered}</p></div>
            <div class="gh-stat"><p class="gh-stat-label">En cours</p><p class="gh-stat-value progress">${stats.inProgress}</p></div>
            <div class="gh-stat"><p class="gh-stat-label">Non livrés</p><p class="gh-stat-value pending">${stats.pending}</p></div>
          </div>
          <div class="gh-bar-track" aria-hidden="true">
            <div class="gh-bar-fill delivered" style="width:${deliveredPct}%"></div>
            <div class="gh-bar-fill progress" style="width:${progressPct}%"></div>
          </div>
          <div class="gh-card-footer"><span>${stats.delivered} / ${stats.total} livrés</span><span>${buildingCount} immeubles</span></div>
        </div>`;
    }).join('');

    container.querySelectorAll('.gh-card[data-gh]').forEach((card) => {
      const handler = () => { const gh = card.getAttribute('data-gh'); setGhFilter(gh === state.gh ? 'all' : gh); };
      card.addEventListener('click', handler);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(); } });
    });
  }

  function renderFilters() {
    const p = currentProject();
    const ghs = p ? p.ghs : [];
    const ghSelect = document.getElementById('filterGH');
    const buildingSelect = document.getElementById('filterBuilding');
    ghSelect.innerHTML = ['<option value="all">Tous</option>'].concat(ghs.map((gh) => {
      const sel = state.gh === gh.code ? ' selected' : '';
      return `<option value="${escapeHtml(gh.code)}"${sel}>${escapeHtml(gh.code)}</option>`;
    })).join('');
    const buildings = getBuildingsForGh(state.gh);
    buildingSelect.innerHTML = ['<option value="all">Tous</option>'].concat(buildings.map((b) => {
      const sel = state.building === b ? ' selected' : '';
      return `<option value="${escapeHtml(b)}"${sel}>${escapeHtml(b)}</option>`;
    })).join('');
    document.getElementById('filterStatus').value = state.status;
    document.getElementById('pageSize').value = String(state.pageSize);
  }


  function renderTable() {
    const filtered = getFilteredApartments();
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;
    if (state.page < 1) state.page = 1;
    const start = (state.page - 1) * state.pageSize;
    const pageItems = filtered.slice(start, start + state.pageSize);
    const tbody = document.getElementById('tableBody');
    if (pageItems.length === 0) {
      tbody.innerHTML = `<tr class="empty-row"><td colspan="9">Aucun appartement trouvé pour les filtres sélectionnés.</td></tr>`;
    } else {
      tbody.innerHTML = pageItems.map((a) => `
          <tr data-id="${escapeHtml(a.id)}">
            <td><span class="td-muted">${escapeHtml(a.gh)}</span></td>
            <td>${escapeHtml(a.building)}</td>
            <td class="td-apt">Apt ${escapeHtml(a.aptNumber)}</td>
            <td><span class="td-muted">${escapeHtml(a.type)}</span></td>
            <td>${renderStatusBadge(a.status)}</td>
            <td>${a.client ? escapeHtml(a.client) : '<span class="td-muted">—</span>'}</td>
            <td class="td-num">${a.deliveryDate ? escapeHtml(formatDateFR(a.deliveryDate)) : '<span class="td-muted">—</span>'}</td>
            <td>${a.note ? escapeHtml(truncate(a.note, 40)) : '<span class="td-muted">—</span>'}</td>
            <td class="td-action">
              <button class="btn-icon" data-action="edit" data-id="${escapeHtml(a.id)}" title="Modifier" aria-label="Modifier">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 20h4l10.2-10.2a1 1 0 0 0 0-1.4l-2.6-2.6a1 1 0 0 0-1.4 0L4 16v4Z"/><path d="m12.5 6.5 3 3"/></svg>
              </button>
            </td>
          </tr>`).join('');
    }
    const from = total === 0 ? 0 : start + 1;
    const to = Math.min(start + pageItems.length, total);
    document.getElementById('tableCount').textContent = `Affichage ${from}-${to} sur ${total.toLocaleString('fr-FR')} appartement(s)`;
    const ghLabel = state.gh === 'all' ? 'Tous les appartements du projet' : `Appartements du ${state.gh}`;
    const buildingLabel = state.building !== 'all' ? ` · ${state.building}` : '';
    document.getElementById('tableSub').textContent = ghLabel + buildingLabel;
    renderPagination(totalPages);
  }

  function truncate(str, n) { if (!str) return ''; return str.length > n ? str.slice(0, n - 1) + '…' : str; }
  function renderStatusBadge(status) {
    const label = STATUS_LABELS[status] || STATUS_LABELS[STATUS.NON_LIVRE];
    let cls = 'badge-pending';
    if (status === STATUS.LIVRE) cls = 'badge-delivered';
    else if (status === STATUS.EN_COURS) cls = 'badge-progress';
    return `<span class="badge ${cls}"><span class="badge-dot"></span>${escapeHtml(label)}</span>`;
  }
  function renderPagination(totalPages) {
    const container = document.getElementById('pagination');
    if (totalPages <= 1) { container.innerHTML = ''; return; }
    const current = state.page;
    const pages = buildPageList(current, totalPages);
    let html = '';
    html += `<button class="page-btn" data-page="${current - 1}" ${current === 1 ? 'disabled' : ''} aria-label="Page précédente">‹</button>`;
    for (const p of pages) {
      if (p === '...') html += `<span class="page-ellipsis">…</span>`;
      else html += `<button class="page-btn${p === current ? ' active' : ''}" data-page="${p}">${p}</button>`;
    }
    html += `<button class="page-btn" data-page="${current + 1}" ${current === totalPages ? 'disabled' : ''} aria-label="Page suivante">›</button>`;
    container.innerHTML = html;
  }
  function buildPageList(current, total) {
    const pages = [];
    if (total <= 7) { for (let i = 1; i <= total; i++) pages.push(i); return pages; }
    const add = (p) => { if (pages[pages.length - 1] !== p) pages.push(p); };
    add(1);
    let left = Math.max(2, current - 1);
    let right = Math.min(total - 1, current + 1);
    if (current <= 3) right = 4;
    if (current >= total - 2) left = total - 3;
    if (left > 2) add('...');
    for (let i = left; i <= right; i++) add(i);
    if (right < total - 1) add('...');
    add(total);
    return pages;
  }

  function renderAll() {
    renderHeader();
    renderGhNav();
    renderStats();
    renderGhOverview();
    renderFilters();
    renderTable();
    syncNavActive();
  }
  function syncNavActive() {
    document.querySelectorAll('.nav-item[data-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === state.gh);
    });
  }
  function setGhFilter(gh) { state.gh = gh; state.building = 'all'; state.page = 1; renderAll(); }

  // --------------------------------------------------
  // Modals
  // --------------------------------------------------
  function openModal(aptId) {
    const apt = apartments.find((a) => a.id === aptId);
    if (!apt) return;
    document.getElementById('editId').value = apt.id;
    document.getElementById('modalKicker').textContent = `${apt.gh} · ${apt.building}`;
    document.getElementById('modalTitle').textContent = `Appartement ${apt.aptNumber} (${apt.type})`;
    document.getElementById('editStatus').value = apt.status;
    document.getElementById('editDate').value = apt.deliveryDate || '';
    document.getElementById('editClient').value = apt.client || '';
    document.getElementById('editNote').value = apt.note || '';
    const overlay = document.getElementById('modalOverlay');
    overlay.classList.add('show'); overlay.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('editStatus').focus({ preventScroll: true }), 50);
  }
  function closeModal() {
    const overlay = document.getElementById('modalOverlay');
    overlay.classList.remove('show'); overlay.setAttribute('aria-hidden', 'true'); document.body.style.overflow = '';
  }
  function handleSave(e) {
    e.preventDefault();
    const id = document.getElementById('editId').value;
    const apt = apartments.find((a) => a.id === id);
    if (!apt) { closeModal(); return; }
    const status = document.getElementById('editStatus').value;
    apt.status = STATUS_LABELS[status] ? status : STATUS.NON_LIVRE;
    apt.deliveryDate = document.getElementById('editDate').value;
    apt.client = document.getElementById('editClient').value.trim();
    apt.note = document.getElementById('editNote').value.trim();
    if (apt.status === STATUS.LIVRE && !apt.deliveryDate) apt.deliveryDate = todayISO();
    syncCurrentProjectToStore();
    saveStore();
    closeModal();
    renderAll();
    showToast(`Appartement ${apt.aptNumber} (${apt.gh} - ${apt.building}) mis à jour.`);
  }

  // Config modal
  function openConfigModal() {
    const p = currentProject();
    if (!p) return;
    configState.gh = state.gh !== 'all' ? state.gh : (p.ghs[0] ? p.ghs[0].code : '');
    renderConfigGhSelect();
    renderConfigTable();
    const overlay = document.getElementById('configOverlay');
    overlay.classList.add('show'); overlay.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
  }
  function closeConfigModal() {
    const overlay = document.getElementById('configOverlay');
    overlay.classList.remove('show'); overlay.setAttribute('aria-hidden', 'true'); document.body.style.overflow = '';
  }
  function renderConfigGhSelect() {
    const p = currentProject();
    const select = document.getElementById('configGhSelect');
    select.innerHTML = (p ? p.ghs : []).map((gh) => {
      const selected = configState.gh === gh.code ? ' selected' : '';
      return `<option value="${escapeHtml(gh.code)}"${selected}>${escapeHtml(gh.code)}</option>`;
    }).join('');
  }
  function renderConfigTable() {
    const gh = buildingConfigs.find((g) => g.gh === configState.gh);
    const tbody = document.getElementById('configTableBody');
    if (!gh) { tbody.innerHTML = '<tr class="empty-row"><td colspan="3">Configuration introuvable.</td></tr>'; return; }
    tbody.innerHTML = gh.buildings.map((b, index) => `
        <tr>
          <td class="config-building-name">${escapeHtml(b.name)}</td>
          <td><input type="text" class="config-input" data-config-index="${index}" data-config-field="type" value="${escapeHtml(b.type)}" placeholder="Ex: F3" /></td>
          <td><input type="number" min="0" step="1" class="config-input config-input-num" data-config-index="${index}" data-config-field="count" value="${escapeHtml(String(b.count))}" /></td>
        </tr>`).join('');
    updateConfigSummary();
  }
  function readConfigInputsIntoState() {
    const gh = buildingConfigs.find((g) => g.gh === configState.gh);
    if (!gh) return;
    document.querySelectorAll('#configTableBody [data-config-index][data-config-field]').forEach((input) => {
      const index = parseInt(input.getAttribute('data-config-index'), 10);
      const field = input.getAttribute('data-config-field');
      if (Number.isNaN(index) || !gh.buildings[index]) return;
      if (field === 'type') gh.buildings[index].type = input.value.trim().toUpperCase() || (currentProject()?.type || 'F3');
      else if (field === 'count') { const n = parseInt(input.value, 10); gh.buildings[index].count = Number.isFinite(n) && n >= 0 ? n : 0; }
    });
  }
  function updateConfigSummary() {
    readConfigInputsIntoState();
    const ghTotal = totalForGhConfig(configState.gh);
    const allTotal = totalAllConfigs();
    document.getElementById('configGhTotal').innerHTML = `Total ${escapeHtml(configState.gh)} : <strong>${ghTotal.toLocaleString('fr-FR')}</strong> appartements`;
    document.getElementById('configSummary').innerHTML = `Total projet : <strong>${allTotal.toLocaleString('fr-FR')}</strong> appartements`;
    document.getElementById('configNote').className = 'config-note';
    document.getElementById('configNote').textContent = 'Les totaux sont calculés selon la configuration saisie.';
  }
  function saveConfig() {
    readConfigInputsIntoState();
    for (const gh of buildingConfigs) {
      for (const b of gh.buildings) {
        if (!b.name.trim()) { showToast('Le nom d\'un immeuble est vide.'); return; }
        if (!b.type.trim()) b.type = currentProject()?.type || 'F3';
        if (!Number.isFinite(Number(b.count)) || Number(b.count) < 0) { showToast('Nombre d\'appartements invalide.'); return; }
        b.count = Math.floor(Number(b.count));
      }
    }
    const p = currentProject();
    const fresh = generateApartmentsFromConfigs(p, buildingConfigs);
    apartments = mergeApartments(fresh, apartments);
    if (state.gh !== 'all' && !p.ghs.some((g) => g.code === state.gh)) state.gh = 'all';
    const buildings = getBuildingsForGh(state.gh);
    if (state.building !== 'all' && !buildings.includes(state.building)) state.building = 'all';
    state.page = 1;
    syncCurrentProjectToStore();
    saveStore();
    closeConfigModal();
    renderAll();
    showToast('Configuration des immeubles enregistrée.');
  }


  // Project modal
  function openProjectModal() {
    document.getElementById('projectNameInput').value = '';
    document.getElementById('projectTypeInput').value = 'F3';
    document.getElementById('projectGhsInput').value = '';
    const overlay = document.getElementById('projectOverlay');
    overlay.classList.add('show'); overlay.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
    setTimeout(() => document.getElementById('projectNameInput').focus({ preventScroll: true }), 50);
  }
  function closeProjectModal() {
    const overlay = document.getElementById('projectOverlay');
    overlay.classList.remove('show'); overlay.setAttribute('aria-hidden', 'true'); document.body.style.overflow = '';
  }
  function parseGhsInput(text) {
    const lines = (text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const ghs = [];
    for (const line of lines) {
      const parts = line.split(';').map(p => p.trim());
      if (parts.length < 3) continue;
      const code = parts[0];
      const buildings = Math.max(1, parseInt(parts[1], 10) || 0);
      const apartmentsCount = Math.max(0, parseInt(parts[2], 10) || 0);
      if (!code || !buildings) continue;
      ghs.push({ code, buildings, apartments: apartmentsCount });
    }
    return ghs;
  }
  function handleCreateProject(e) {
    e.preventDefault();
    const name = document.getElementById('projectNameInput').value.trim();
    const type = (document.getElementById('projectTypeInput').value.trim() || 'F3').toUpperCase();
    const ghsText = document.getElementById('projectGhsInput').value;
    if (!name) { showToast('Nom du projet obligatoire.'); return; }
    const ghs = parseGhsInput(ghsText);
    if (!ghs.length) { showToast('Ajoutez au moins un GH (format: GH 11;14;329).'); return; }

    let id = slug(name);
    if (store.projects.some(p => p.id === id)) id = id + '-' + Date.now().toString(36).slice(-4);
    const project = normalizeProject({ id, name, type, ghs }, id);
    store.projects.push(project);
    store.currentProjectId = project.id;
    saveStore();
    loadCurrentProjectIntoState();
    closeProjectModal();
    renderAll();
    showToast('Projet créé : ' + name);
  }

  function switchProject(projectId) {
    if (!projectId || projectId === store.currentProjectId) return;
    syncCurrentProjectToStore();
    saveStore();
    store.currentProjectId = projectId;
    loadCurrentProjectIntoState();
    saveStore();
    renderAll();
  }

  // Export / Reset
  function exportData() {
    const p = currentProject();
    if (!p) return;
    const payload = {
      project: { id: p.id, name: p.name, type: p.type, totalApartments: apartments.length, ghs: p.ghs },
      exportedAt: new Date().toISOString(),
      stats: computeStats(apartments),
      buildingConfigs: buildingConfigs,
      apartments: apartments
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `livraison_${p.id}_${todayISO()}.json`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Export des données effectué.');
  }
  function resetData() {
    const p = currentProject();
    if (!p) return;
    const ok = window.confirm('Réinitialiser toutes les données de livraison pour le projet "' + p.name + '" ?\n\nCette action remettra tous les appartements au statut "Non livré" et effacera les informations saisies (la configuration des immeubles sera conservée).');
    if (!ok) return;
    apartments = generateApartmentsFromConfigs(p, buildingConfigs).map((a) => ({ ...a, status: STATUS.NON_LIVRE, client: '', deliveryDate: '', note: '' }));
    syncCurrentProjectToStore();
    saveStore();
    state.page = 1;
    renderAll();
    showToast('Données de livraison réinitialisées.');
  }

  function showToast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { el.classList.remove('show'); }, 2600);
  }

  function bindEvents() {
    document.getElementById('ghNav').addEventListener('click', (e) => {
      const btn = e.target.closest('.nav-item[data-filter]');
      if (!btn) return;
      setGhFilter(btn.getAttribute('data-filter'));
    });
    document.getElementById('nav-all').addEventListener('click', () => setGhFilter('all'));

    document.getElementById('filterGH').addEventListener('change', (e) => { state.gh = e.target.value; state.building = 'all'; state.page = 1; renderAll(); });
    document.getElementById('filterBuilding').addEventListener('change', (e) => { state.building = e.target.value; state.page = 1; renderTable(); });
    document.getElementById('filterStatus').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; renderTable(); });
    document.getElementById('pageSize').addEventListener('change', (e) => { state.pageSize = parseInt(e.target.value, 10) || 50; state.page = 1; renderTable(); });

    const onSearch = debounce((value) => { state.search = value; state.page = 1; renderTable(); }, 250);
    document.getElementById('searchInput').addEventListener('input', (e) => onSearch(e.target.value));

    document.getElementById('tableBody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="edit"]');
      if (!btn) return;
      const id = btn.getAttribute('data-id');
      if (id) openModal(id);
    });

    document.getElementById('pagination').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn || btn.disabled) return;
      const page = parseInt(btn.getAttribute('data-page'), 10);
      if (Number.isNaN(page)) return;
      state.page = page;
      renderTable();
      const panel = document.querySelector('.table-panel');
      if (panel) { const top = panel.getBoundingClientRect().top + window.scrollY - 16; window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }
    });

    // Delivery modal
    document.getElementById('modalClose').addEventListener('click', closeModal);
    document.getElementById('modalCancel').addEventListener('click', closeModal);
    document.getElementById('modalOverlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeModal(); });
    document.getElementById('editForm').addEventListener('submit', handleSave);

    // Config modal
    document.getElementById('btnConfig').addEventListener('click', openConfigModal);
    document.getElementById('configClose').addEventListener('click', closeConfigModal);
    document.getElementById('configCancel').addEventListener('click', closeConfigModal);
    document.getElementById('configSave').addEventListener('click', saveConfig);
    document.getElementById('configOverlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeConfigModal(); });
    document.getElementById('configGhSelect').addEventListener('change', (e) => { readConfigInputsIntoState(); configState.gh = e.target.value; renderConfigTable(); });
    document.getElementById('configTableBody').addEventListener('input', (e) => { if (!e.target.matches('[data-config-field]')) return; updateConfigSummary(); });

    // Project
    document.getElementById('projectSelect').addEventListener('change', (e) => switchProject(e.target.value));
    document.getElementById('btnAddProject').addEventListener('click', openProjectModal);
    document.getElementById('projectClose').addEventListener('click', closeProjectModal);
    document.getElementById('projectCancel').addEventListener('click', closeProjectModal);
    document.getElementById('projectOverlay').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeProjectModal(); });
    document.getElementById('projectForm').addEventListener('submit', handleCreateProject);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.getElementById('projectOverlay').classList.contains('show')) closeProjectModal();
        else if (document.getElementById('configOverlay').classList.contains('show')) closeConfigModal();
        else if (document.getElementById('modalOverlay').classList.contains('show')) closeModal();
      }
    });

    document.getElementById('btnExport').addEventListener('click', exportData);
    document.getElementById('btnReset').addEventListener('click', resetData);
  }

  function init() {
    store = loadStore();
    // ensure current
    if (!currentProject()) {
      store.projects = [normalizeProject(clone(DEFAULT_PROJECT), DEFAULT_PROJECT.id)];
      store.currentProjectId = store.projects[0].id;
    }
    loadCurrentProjectIntoState();
    syncCurrentProjectToStore();
    saveStore();
    renderHeader();
    bindEvents();
    renderAll();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();


