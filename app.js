const DEFAULT_API_URL =
  'https://script.google.com/macros/s/AKfycby5N3NW2NX52OC39r0LRrO8l1c-jgE7zGwyim-7yo58UOwsLtL_LICovIfwF042WT3V/exec';

const DEFAULT_GOOGLE_CLIENT_ID =
  '938805880043-ojng7hm3l678kp4nb6n4m3baps5q5kg3.apps.googleusercontent.com';

const STORAGE_KEYS = {
  apiUrl: 'alerta_multas_api_url',
  clientId: 'alerta_multas_google_client_id',
  session: 'alerta_multas_google_session'
};

let deferredInstallPrompt = null;
let session = null;
let combinations = [];
let checkResults = {};
let activeTab = 'home';

const $ = (id) => document.getElementById(id);

function getConfig() {
  return {
    apiUrl: localStorage.getItem(STORAGE_KEYS.apiUrl) || DEFAULT_API_URL,
    clientId: localStorage.getItem(STORAGE_KEYS.clientId) || DEFAULT_GOOGLE_CLIENT_ID
  };
}

function saveConfig(apiUrl, clientId) {
  localStorage.setItem(STORAGE_KEYS.apiUrl, apiUrl.trim());
  localStorage.setItem(STORAGE_KEYS.clientId, clientId.trim());
}

function saveSession(next) {
  session = next;
  if (next) {
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify(next));
  } else {
    localStorage.removeItem(STORAGE_KEYS.session);
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed.expiresAt && Date.now() > parsed.expiresAt - 60_000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getRedirectUri() {
  return `${window.location.origin}${window.location.pathname}`;
}

function showBanner(text, type = 'ok') {
  const el = $('banner');
  el.textContent = text;
  el.className = `toast ${type}`;
  el.classList.remove('hidden');
  clearTimeout(showBanner._t);
  showBanner._t = setTimeout(() => el.classList.add('hidden'), 4500);
}

async function pingBackend() {
  const { apiUrl } = getConfig();
  const statusEl = $('api-status');
  const dotEl = $('api-dot');
  if (!statusEl || !dotEl) return;
  try {
    const res = await fetch(apiUrl);
    const data = await res.json();
    if (data && data.ok) {
      statusEl.textContent = 'Conectado y listo para monitorear';
      dotEl.className = 'status-dot ok';
    } else {
      statusEl.textContent = 'Respuesta inesperada del servicio';
      dotEl.className = 'status-dot err';
    }
  } catch {
    statusEl.textContent = 'Sin conexión en este momento';
    dotEl.className = 'status-dot err';
  }
}

function startGoogleLogin() {
  const clientId = ($('cfg-client-id')?.value || '').trim() || DEFAULT_GOOGLE_CLIENT_ID;
  const apiUrl = ($('cfg-api-url')?.value || '').trim() || DEFAULT_API_URL;
  saveConfig(apiUrl, clientId);

  const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', getRedirectUri());
  authUrl.searchParams.set('response_type', 'token');
  authUrl.searchParams.set('scope', 'openid email profile');
  authUrl.searchParams.set('prompt', 'select_account');

  window.location.assign(authUrl.toString());
}

async function consumeOAuthCallback() {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length < 2) return null;

  const params = new URLSearchParams(rawHash.slice(1));
  const accessToken = params.get('access_token');
  const error = params.get('error');
  if (!accessToken && !error) return null;

  window.history.replaceState(null, '', window.location.pathname + window.location.search);

  if (error) {
    throw new Error(`No se pudo iniciar sesión: ${params.get('error_description') || error}`);
  }

  const expiresIn = Number(params.get('expires_in') || '3600');
  const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!profileRes.ok) {
    throw new Error('No se pudo obtener tu perfil de Google.');
  }
  const profile = await profileRes.json();

  const next = {
    accessToken,
    email: String(profile.email || '').toLowerCase(),
    name: String(profile.name || profile.email || ''),
    picture: String(profile.picture || ''),
    expiresAt: Date.now() + expiresIn * 1000
  };
  saveSession(next);
  return next;
}

async function callApi(action, payload = {}) {
  const { apiUrl } = getConfig();
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action,
      accessToken: session?.accessToken || '',
      ...payload
    })
  });

  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'ERROR_API');
  }
  return data;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function updateStats() {
  const total = combinations.length;
  const pending = combinations.reduce((acc, c) => acc + Number(c.ultimoTotalPendientes || 0), 0);
  const ok = combinations.filter(
    (c) => c.ultimoEstado === 'OK' && Number(c.ultimoTotalPendientes || 0) === 0
  ).length;

  $('stat-total').textContent = String(total);
  $('stat-pending').textContent = String(pending);
  $('stat-ok').textContent = String(ok);
}

function renderProfile() {
  const name = session?.name || 'Usuario';
  const email = session?.email || '—';
  $('user-name-label').textContent = name;
  $('user-email-label').textContent = email;

  const avatar = $('user-avatar');
  if (session?.picture) {
    avatar.innerHTML = `<img src="${escapeHtml(session.picture)}" alt="${escapeHtml(name)}" referrerpolicy="no-referrer" />`;
  } else {
    avatar.textContent = (name[0] || 'A').toUpperCase();
  }
}

function switchTab(tab) {
  activeTab = tab;
  $('tab-home').classList.toggle('hidden', tab !== 'home');
  $('tab-settings').classList.toggle('hidden', tab !== 'settings');
  $('fab-add').classList.toggle('hidden', tab !== 'home');

  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });

  $('header-subtitle').textContent =
    tab === 'home' ? 'Revisión automática cada hora' : 'Cuenta y preferencias';
}

function openAddModal() {
  $('add-correo').value = session?.email || '';
  $('add-modal').classList.remove('hidden');
  setTimeout(() => $('add-placa').focus(), 60);
}

function closeAddModal() {
  $('add-modal').classList.add('hidden');
}

function renderCombinations() {
  updateStats();
  const list = $('combo-list');

  if (!combinations.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🚗</div>
        <p style="margin:0;font-weight:700;color:#0f172a;">Aún no tienes combinaciones</p>
        <p class="small muted" style="margin-top:6px;">
          Agrega una placa, cédula y correo para recibir alertas automáticas.
        </p>
        <button class="btn btn-primary btn-sm" style="margin-top:16px;" data-action="open-add" type="button">
          + Agregar primera combinación
        </button>
      </div>
    `;
    return;
  }

  list.innerHTML = combinations
    .map((c) => {
      const hasPending = Number(c.ultimoTotalPendientes || 0) > 0;
      const pillClass =
        c.ultimoEstado === 'ERROR'
          ? 'pill-err'
          : c.ultimoEstado === 'OK'
            ? hasPending
              ? 'pill-warn'
              : 'pill-ok'
            : 'pill-idle';
      const pillLabel =
        c.ultimoEstado === 'ERROR'
          ? 'Error'
          : c.ultimoEstado === 'OK'
            ? hasPending
              ? `${c.ultimoTotalPendientes} pendiente(s)`
              : 'Sin multas'
            : 'Sin revisar';

      const result = checkResults[c.id];
      let resultHtml = '';
      if (result) {
        if (!result.ok) {
          resultHtml = `<div class="result-box err"><strong>No se pudo consultar:</strong> ${escapeHtml(result.error || result.detalle)}</div>`;
        } else {
          const items = (result.citaciones || [])
            .map(
              (m) => `
              <div class="citation-item">
                <div><strong>${escapeHtml(m.entidad || 'Citación')}</strong>${m.citacion ? ` • ${escapeHtml(m.citacion)}` : ''}</div>
                <div class="small muted">${escapeHtml(m.fechaEmision || '')}${m.total ? ` • Total: ${escapeHtml(m.total)}` : ''}${m.puntos ? ` • Puntos: ${escapeHtml(m.puntos)}` : ''}</div>
                ${m.articulo ? `<div class="small" style="margin-top:2px;">${escapeHtml(m.articulo)}</div>` : ''}
              </div>`
            )
            .join('');

          resultHtml = `
            <div class="result-box">
              <div><strong>${escapeHtml(result.detalle)}</strong></div>
              <div class="small muted" style="margin-top:2px;">Correo enviado a ${escapeHtml(result.correo)}: ${result.emailEnviado ? 'Sí' : 'No'}</div>
              ${items}
            </div>
          `;
        }
      }

      return `
        <article class="combo-card" data-id="${escapeHtml(c.id)}">
          <div class="combo-top">
            <div>
              <div class="plate-box">${escapeHtml(c.placa)}</div>
              <div class="combo-sub">Cédula: ${escapeHtml(c.cedulaEnmascarada)}</div>
            </div>
            <span class="status-pill ${pillClass}">${escapeHtml(pillLabel)}</span>
          </div>
          <div class="combo-meta">
            <div><strong>Correo:</strong> ${escapeHtml(c.correo)}</div>
            <div><strong>Última revisión:</strong> ${escapeHtml(c.ultimaRevision || 'Aún no revisada')}</div>
          </div>
          ${resultHtml}
          <div class="combo-actions">
            <button class="btn btn-primary btn-sm btn-flex" data-action="check" data-id="${escapeHtml(c.id)}" type="button">
              Verificar ahora
            </button>
            <button class="btn btn-danger-soft btn-sm" data-action="delete" data-id="${escapeHtml(c.id)}" type="button">
              Eliminar
            </button>
          </div>
        </article>
      `;
    })
    .join('');
}

async function loadCombinations() {
  const data = await callApi('list_combinations');
  combinations = data.combinaciones || [];
  renderCombinations();
}

function showDashboard() {
  $('auth-view').classList.add('hidden');
  $('dashboard-view').classList.remove('hidden');
  renderProfile();
  switchTab(activeTab);
}

function showAuth() {
  $('dashboard-view').classList.add('hidden');
  $('auth-view').classList.remove('hidden');
}

async function handleAddCombo(e) {
  e.preventDefault();
  const placa = $('add-placa').value.trim().toUpperCase();
  const cedula = $('add-cedula').value.replace(/\D/g, '');
  const correo = $('add-correo').value.trim().toLowerCase();

  const btn = $('btn-save-combo');
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  try {
    await callApi('add_combination', { placa, cedula, correo });
    $('add-form').reset();
    closeAddModal();
    await loadCombinations();
    showBanner(`Combinación ${placa} guardada.`, 'ok');
  } catch (err) {
    showBanner(`No se pudo guardar: ${err.message}`, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar';
  }
}

async function handleListClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;

  const action = btn.dataset.action;
  if (action === 'open-add') {
    openAddModal();
    return;
  }

  const id = btn.dataset.id;

  if (action === 'check') {
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Verificando…';
    try {
      const data = await callApi('check_combination', { combinationId: id });
      checkResults[id] = data.resultado;
      await loadCombinations();
      showBanner(
        data.resultado.ok
          ? `Verificación completada para ${data.resultado.placa}.`
          : `Error verificando ${data.resultado.placa}: ${data.resultado.error}`,
        data.resultado.ok ? 'ok' : 'err'
      );
    } catch (err) {
      showBanner(`Error al verificar: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  if (action === 'delete') {
    if (!confirm('¿Eliminar esta combinación de tus alertas?')) return;
    btn.disabled = true;
    try {
      await callApi('delete_combination', { combinationId: id });
      delete checkResults[id];
      await loadCombinations();
      showBanner('Combinación eliminada.', 'ok');
    } catch (err) {
      showBanner(`No se pudo eliminar: ${err.message}`, 'err');
    } finally {
      btn.disabled = false;
    }
  }
}

async function triggerInstall() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $('install-card').classList.add('hidden');
  $('btn-install-auth').classList.add('hidden');
}

async function init() {
  const cfg = getConfig();
  $('cfg-api-url').value = cfg.apiUrl;
  $('cfg-client-id').value = cfg.clientId;

  pingBackend();

  $('btn-google-login').addEventListener('click', startGoogleLogin);
  $('btn-save-cfg').addEventListener('click', () => {
    saveConfig($('cfg-api-url').value || DEFAULT_API_URL, $('cfg-client-id').value || DEFAULT_GOOGLE_CLIENT_ID);
    showBanner('Configuración guardada.', 'ok');
    pingBackend();
  });
  $('btn-logout').addEventListener('click', () => {
    const token = session?.accessToken;
    if (token) {
      fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
    }
    saveSession(null);
    combinations = [];
    checkResults = {};
    activeTab = 'home';
    showAuth();
  });
  $('btn-refresh').addEventListener('click', () => {
    loadCombinations()
      .then(() => showBanner('Lista actualizada.', 'ok'))
      .catch((e) => showBanner(e.message, 'err'));
  });

  $('fab-add').addEventListener('click', openAddModal);
  $('nav-add').addEventListener('click', openAddModal);
  $('btn-open-add-inline').addEventListener('click', openAddModal);
  $('btn-close-add').addEventListener('click', closeAddModal);
  $('btn-cancel-add').addEventListener('click', closeAddModal);
  $('add-modal').addEventListener('click', (e) => {
    if (e.target === $('add-modal')) closeAddModal();
  });
  $('add-form').addEventListener('submit', handleAddCombo);
  $('combo-list').addEventListener('click', handleListClick);

  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('install-card').classList.remove('hidden');
    $('btn-install-auth').classList.remove('hidden');
  });
  $('btn-install').addEventListener('click', triggerInstall);
  $('btn-install-auth').addEventListener('click', triggerInstall);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  try {
    const oauthSession = await consumeOAuthCallback();
    if (oauthSession) {
      await callApi('sync_user');
      showDashboard();
      await loadCombinations();
      showBanner('Sesión iniciada con Google.', 'ok');
      return;
    }
  } catch (err) {
    showBanner(err.message, 'err');
  }

  const saved = loadSession();
  if (saved?.accessToken) {
    session = saved;
    showDashboard();
    loadCombinations().catch(() => {
      saveSession(null);
      showAuth();
    });
  } else {
    showAuth();
  }
}

init();
