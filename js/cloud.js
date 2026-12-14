/* =========================================================
   ChantierPro — SOSMAJED — Supabase (auth + données partagées)
   ========================================================= */
(function () {
  'use strict';
  const App = window.App;
  const { el, esc } = App;

  const CFG = {
    url: 'https://nrhpqljtgwtxhriuqtkc.supabase.co',
    anonKey: 'sb_publishable_S8Uk99pA-kj6uUARJ__9_g_-qNjk3PI',
    adminEmail: 'bjawad3003@gmail.com'
  };

  const state = {
    client: null,
    session: null,
    user: null,
    profile: null,
    ready: false,
    saveTimer: null,
    saving: false,
    lastError: null
  };

  function hasConfig() {
    return !!(CFG.url && CFG.anonKey && window.supabase && window.supabase.createClient);
  }

  function client() {
    if (!state.client) state.client = window.supabase.createClient(CFG.url, CFG.anonKey);
    return state.client;
  }

  function isReady() { return state.ready && !!state.session; }
  function currentUser() { return state.user; }
  function profile() { return state.profile; }
  function role() { return (state.profile && state.profile.role) || 'user'; }
  function isAdmin() { return isReady() && role() === 'admin'; }
  function isReadOnly() { return isReady() && !isAdmin(); }
  function canWrite() { return !isReady() || isAdmin(); }

  function labelUser() {
    if (!state.user) return '';
    const nom = state.profile && state.profile.nom;
    return nom || state.user.email || '';
  }

  async function fetchProfile() {
    if (!state.user) { state.profile = null; return null; }
    const { data, error } = await client()
      .from('profiles')
      .select('id, email, nom, role, actif')
      .eq('id', state.user.id)
      .maybeSingle();
    if (error) {
      console.warn('Profil Supabase:', error.message);
      // fallback : premier admin par e-mail
      const admin = (state.user.email || '').toLowerCase() === CFG.adminEmail.toLowerCase();
      state.profile = { id: state.user.id, email: state.user.email, nom: '', role: admin ? 'admin' : 'user', actif: true };
      return state.profile;
    }
    state.profile = data || { id: state.user.id, email: state.user.email, nom: '', role: 'user', actif: true };
    return state.profile;
  }

  async function loadWorkspace() {
    const { data, error } = await client()
      .from('workspace_data')
      .select('data, updated_at')
      .eq('id', 'main')
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function saveWorkspace(data) {
    if (!canWrite()) return { skipped: true };
    const payload = {
      id: 'main',
      data: data,
      updated_at: new Date().toISOString(),
      updated_by: state.user ? state.user.id : null
    };
    const { error } = await client().from('workspace_data').upsert(payload, { onConflict: 'id' });
    if (error) throw error;
    return { ok: true };
  }

  function scheduleSave() {
    if (!isReady() || !canWrite()) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(async function () {
      state.saveTimer = null;
      try {
        state.saving = true;
        await saveWorkspace(App.db.data);
        state.lastError = null;
      } catch (e) {
        console.error('Sauvegarde Supabase:', e);
        state.lastError = e;
        App.toast('Sauvegarde serveur impossible : ' + (e.message || 'erreur'), 'err', 5000);
      } finally {
        state.saving = false;
        updateStatus();
      }
    }, 700);
  }

  async function signIn(email, password) {
    const { data, error } = await client().auth.signInWithPassword({ email: email, password: password });
    if (error) throw error;
    state.session = data.session;
    state.user = data.user;
    await fetchProfile();
    return data;
  }

  async function signOut() {
    clearTimeout(state.saveTimer);
    await client().auth.signOut();
    state.session = null;
    state.user = null;
    state.profile = null;
  }

  async function restoreSession() {
    const { data } = await client().auth.getSession();
    state.session = data && data.session ? data.session : null;
    state.user = state.session ? state.session.user : null;
    if (state.user) await fetchProfile();
    return state.session;
  }

  // ---------- Admin utilisateurs ----------
  async function listUsers() {
    const { data, error } = await client().from('profiles').select('id, email, nom, role, actif, created_at').order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function createUser(payload) {
    const { data, error } = await client().functions.invoke('admin-create-user', { body: payload });
    if (error) throw error;
    if (data && data.error) throw new Error(data.error);
    return data;
  }

  async function updateProfile(id, patch) {
    const { error } = await client().from('profiles').update(Object.assign({}, patch, { updated_at: new Date().toISOString() })).eq('id', id);
    if (error) throw error;
  }

  // ---------- UI login ----------
  function showLogin(onDone) {
    const existing = document.querySelector('.lock-screen[data-cloud="1"]');
    if (existing) return;

    const screen = el('div', 'lock-screen');
    screen.dataset.cloud = '1';
    screen.innerHTML =
      '<form class="lock-card" autocomplete="off">' +
        '<div class="lock-logo">' + App.icon('lock', 24) + '</div>' +
        '<h1>SOSMAJED</h1>' +
        '<p class="lock-sub">Connexion sécurisée. Saisissez votre e-mail et votre mot de passe.</p>' +
        '<div class="lock-field"><label for="cloudEmail">E-mail</label>' +
          '<input id="cloudEmail" class="input" type="email" autocomplete="username" required></div>' +
        '<div class="lock-field"><label for="cloudPassword">Mot de passe</label>' +
          '<input id="cloudPassword" class="input" type="password" autocomplete="current-password" required></div>' +
        '<p class="lock-error" hidden></p>' +
        '<button type="submit" class="btn primary">Se connecter</button>' +
        '<small class="lock-note">Accès réservé aux utilisateurs autorisés par l\'administrateur.</small>' +
      '</form>';

    document.body.appendChild(screen);
    document.body.classList.add('modal-open');

    const form = screen.querySelector('form');
    const email = screen.querySelector('#cloudEmail');
    const pass = screen.querySelector('#cloudPassword');
    const err = screen.querySelector('.lock-error');
    const submit = screen.querySelector('button[type="submit"]');
    setTimeout(function () { email.focus(); }, 60);

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      err.hidden = true;
      submit.disabled = true;
      submit.textContent = 'Connexion…';
      try {
        await signIn(email.value.trim(), pass.value);
        if (state.profile && state.profile.actif === false) {
          await signOut();
          throw new Error('Ce compte est désactivé. Contactez l\'administrateur.');
        }
        screen.remove();
        if (!document.querySelector('.overlay')) document.body.classList.remove('modal-open');
        if (typeof onDone === 'function') onDone();
      } catch (error) {
        err.hidden = false;
        err.textContent = error && error.message ? error.message : 'Connexion impossible.';
        pass.value = '';
        pass.focus();
        submit.disabled = false;
        submit.textContent = 'Se connecter';
      }
    });
  }

  function ensureWrite(actionLabel) {
    if (canWrite()) return true;
    App.toast((actionLabel || 'Cette action') + ' est réservé à l\'administrateur.', 'err', 3500);
    return false;
  }

  function updateStatus() {
    const foot = document.getElementById('storageFoot');
    if (!foot) return;
    const info = App.storageInfo ? App.storageInfo() : { texte: '' };
    const who = labelUser();
    const mode = isReady() ? (isAdmin() ? 'admin' : 'lecture seule') : 'local';
    foot.textContent = (who ? who + ' · ' : '') + mode + ' · v' + App.version;
  }

  // Remplace confirmWrite : en mode cloud, on bloque les non-admins; admin n'a pas de mot de passe local.
  function patchSecurity() {
    if (!App.security) App.security = {};
    const original = App.security.confirmWrite;
    App.security.confirmWrite = async function (label) {
      if (isReady()) {
        if (!canWrite()) {
          App.toast('Action non autorisée : compte en lecture seule.', 'err', 3500);
          return false;
        }
        return true;
      }
      return original ? original(label) : true;
    };
  }

  function patchDb() {
    if (!App.db) return;
    const originalPersist = App.db.persist.bind(App.db);
    App.db.persist = function () {
      originalPersist();
      if (isReady()) scheduleSave();
    };
  }

  async function bootCloud(onReady) {
    if (!hasConfig()) { if (onReady) onReady(); return; }
    patchSecurity();
    patchDb();
    try {
      await restoreSession();
    } catch (e) {
      console.warn('Session Supabase:', e);
    }
    if (!state.session) {
      showLogin(async function () {
        await afterLogin(onReady);
      });
      return;
    }
    await afterLogin(onReady);
  }

  async function afterLogin(onReady) {
    try {
      if (state.profile && state.profile.actif === false) {
        await signOut();
        showLogin(async function () { await afterLogin(onReady); });
        return;
      }
      state.ready = true;
      const remote = await loadWorkspace();
      const hasRemote = remote && remote.data && typeof remote.data === 'object' && Object.keys(remote.data).length > 0;
      const remoteHasContent = hasRemote && (
        (Array.isArray(remote.data.chantiers) && remote.data.chantiers.length) ||
        (Array.isArray(remote.data.devis) && remote.data.devis.length) ||
        (Array.isArray(remote.data.documents) && remote.data.documents.length) ||
        (remote.data.settings && remote.data.settings.entreprise && remote.data.settings.entreprise.nom)
      );
      const localHasContent = App.db.data && Array.isArray(App.db.data.chantiers) && App.db.data.chantiers.length;
      if (hasRemote && (remoteHasContent || !localHasContent || !canWrite())) {
        App.db.data = remote.data;
        if (App.db.normalize) App.db.normalize(); else {
          const COLLECTIONS = ['chantiers','taches','avancements','fournisseurs','articles','mouvements','devis','commandes','sousTraitants','situations','decomptes','documents','personnel','essaisBeton','rapportsQuotidien','engins'];
          if (!App.db.data.settings) App.db.data.settings = {};
          COLLECTIONS.forEach(function (c) { if (!Array.isArray(App.db.data[c])) App.db.data[c] = []; });
          if (!App.db.data.version) App.db.data.version = 9;
        }
        try { localStorage.setItem('chantierpro_web_v1', JSON.stringify(App.db.data)); } catch (e) {}
      } else if (canWrite() && App.db.data) {
        // Première migration : on pousse les données locales vers Supabase
        if (App.db.normalize) App.db.normalize();
        await saveWorkspace(App.db.data);
      }
      App.cloud.syncStatus = 'connecté';
    } catch (e) {
      console.error('Chargement Supabase:', e);
      App.cloud.syncStatus = 'erreur';
      App.toast('Connexion Supabase impossible : ' + (e.message || 'erreur') + '. Affichage des données locales.', 'err', 5000);
    }
    updateStatus();
    if (onReady) onReady();
  }

  App.cloud = {
    cfg: CFG,
    state: state,
    hasConfig: hasConfig,
    isReady: isReady,
    isAdmin: isAdmin,
    isReadOnly: isReadOnly,
    canWrite: canWrite,
    currentUser: currentUser,
    profile: profile,
    labelUser: labelUser,
    signIn: signIn,
    signOut: async function () { await signOut(); location.reload(); },
    listUsers: listUsers,
    createUser: createUser,
    updateProfile: updateProfile,
    loadWorkspace: loadWorkspace,
    saveWorkspace: saveWorkspace,
    boot: bootCloud,
    ensureWrite: ensureWrite,
    updateStatus: updateStatus,
    syncStatus: 'local'
  };
})();
