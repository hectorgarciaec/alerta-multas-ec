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
  el.className = `banner ${type}`;
  el.classList.remove('hidden');
  clearTimeout(showBanner._t);
  showBanner._t = setTimeout(() => el.classList.add('hidden'), 6000);
}

async function pingBackend() {
  const { apiUrl } = getConfig();
  const statusEl = $('api-status');
  try {
    const res = await fetch(apiUrl);
    const data = await res.json();
    if (data && data.ok) {
      statusEl.textContent = `Backend conectado (${data.servicio} v${data.version || '—'})`;
      statusEl.style.color = '#86efac';
    } else {
      statusEl.textContent = 'Backend respondió con estado inesperado.';
      statusEl.style.color = '#fca5a5';
    }
  } catch {
    statusEl.textContent = 'No se pudo verificar el backend ahora.';
    statusEl.style.color = '#fbbf24';
  }
}

function startGoogleLogin() {
  const clientId = $('cfg-client-id').value.trim() || DEFAULT_GOOGLE_CLIENT_ID;
  const apiUrl = $('cfg-api-url').value.trim() || DEFAULT_API_URL;
  if (!clientId) {
    document.querySelector('.config-details').open = true;
    showBanner('Ingresa tu Google OAuth Client ID (Web) en "Configuración de conexión".', 'err');
    return;
  }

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
    throw new Error(`Google rechazó el inicio de sesión: ${params.get('error_description') || error}`);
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

function renderCombinations() {
  const list = $('combo-list');
  if (!combinations.length) {
    list.innerHTML = `
      <div class="card empty-state">
        <p><strong>Aún no tienes combinaciones registradas.</strong></p>
        <p class="small" style="margin-top:6px;">Pulsa <strong>+ Agregar combinación</strong> para registrar una placa, cédula y correo.</p>
      </div>
    `;
    return;
  }

  list.innerHTML = combinations
    .map((c) => {
      const pillClass =
        c.ultimoEstado === 'OK'
          ? 'pill-ok'
          : c.ultimoEstado === 'ERROR'
            ? 'pill-err'
            : 'pill-idle';
      const pillLabel =
        c.ultimoEstado === 'OK'
          ? `${c.ultimoTotalPendientes} pendiente(s)`
          : c.ultimoEstado === 'ERROR'
            ? 'Error'
            : 'Sin revisar';

      const result = checkResults[c.id];
      let resultHtml = '';
      if (result) {
        if (!result.ok) {
          resultHtml = `<div class="result-box" style="color:#fca5a5;"><strong>Error en la consulta:</strong> ${escapeHtml(result.error || result.detalle)}</div>`;
        } else {
          const items = (result.citaciones || [])
            .map(
              (m) => `
              <div class="citation-item">
                <div><strong>${escapeHtml(m.entidad || 'Citación')}</strong> ${m.citacion ? `• ${escapeHtml(m.citacion)}` : ''}</div>
                <div class="small muted">${escapeHtml(m.fechaEmision || '')} ${m.total ? `• Total: ${escapeHtml(m.total)}` : ''} ${m.puntos ? `• Puntos: ${escapeHtml(m.puntos)}` : ''}</div>
                ${m.articulo ? `<div class="small">${escapeHtml(m.articulo)}</div>` : ''}
              </div>`
            )
            .join('');

          resultHtml = `
            <div class="result-box">
              <div><strong>${escapeHtml(result.detalle)}</strong></div>
              <div class="small muted">Correo enviado a ${escapeHtml(result.correo)}: ${result.emailEnviado ? 'Sí' : 'No'}</div>
              ${items}
            </div>
          `;
        }
      }

      return `
        <article class="card combo-card" data-id="${escapeHtml(c.id)}">
          <div class="combo-top">
            <div>
              <div class="placa-badge">${escapeHtml(c.placa)}</div>
              <div class="small muted">Cédula: ${escapeHtml(c.cedulaEnmascarada)}</div>
            </div>
            <span class="status-pill ${pillClass}">${escapeHtml(pillLabel)}</span>
          </div>
          <div class="meta-grid">
            <div><strong>Correo:</strong> ${escapeHtml(c.correo)}</div>
            <div><strong>Última revisión:</strong> ${escapeHtml(c.ultimaRevision || 'Aún no revisada')}</div>
            ${c.ultimoDetalle ? `<div class="small muted">${escapeHtml(c.ultimoDetalle)}</div>` : ''}
          </div>
          ${resultHtml}
          <div class="btn-row">
            <button class="btn btn-primary btn-sm" data-action="check" data-id="${escapeHtml(c.id)}" type="button">
              Verificar ahora
            </button>
            <button class="btn btn-danger btn-sm" data-action="delete" data-id="${escapeHtml(c.id)}" type="button">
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
  $('user-actions').classList.remove('hidden');
  $('user-email-label').textContent = session?.email || '';
}

function showAuth() {
  $('dashboard-view').classList.add('hidden');
  $('user-actions').classList.add('hidden');
  $('auth-view').classList.remove('hidden');
}

async function handleAddCombo(e) {
  e.preventDefault();
  const placa = $('add-placa').value.trim().toUpperCase();
  const cedula = $('add-cedula').value.replace(/\D/g, '');
  const correo = $('add-correo').value.trim().toLowerCase();

  const btn = $('btn-save-combo');
  btn.disabled = true;
  try {
    await callApi('add_combination', { placa, cedula, correo });
    $('add-form').reset();
    $('add-panel').classList.add('hidden');
    await loadCombinations();
    showBanner(`Combinación ${placa} agregada.`, 'ok');
  } catch (err) {
    showBanner(`No se pudo agregar: ${err.message}`, 'err');
  } finally {
    btn.disabled = false;
  }
}

async function handleListClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;

  const id = btn.dataset.id;
  const action = btn.dataset.action;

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

async function init() {
  const cfg = getConfig();
  $('cfg-api-url').value = cfg.apiUrl;
  $('cfg-client-id').value = cfg.clientId;

  pingBackend();

  $('btn-google-login').addEventListener('click', startGoogleLogin);
  $('btn-save-cfg').addEventListener('click', () => {
    saveConfig($('cfg-api-url').value || DEFAULT_API_URL, $('cfg-client-id').value);
    showBanner('Configuración guardada en este navegador.', 'ok');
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
    showAuth();
  });
  $('btn-refresh').addEventListener('click', () => loadCombinations().catch((e) => showBanner(e.message, 'err')));
  $('btn-toggle-add').addEventListener('click', () => {
    $('add-correo').value = session?.email || '';
    $('add-panel').classList.toggle('hidden');
  });
  $('btn-close-add').addEventListener('click', () => $('add-panel').classList.add('hidden'));
  $('add-form').addEventListener('submit', handleAddCombo);
  $('combo-list').addEventListener('click', handleListClick);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('btn-install').classList.remove('hidden');
  });
  $('btn-install').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('btn-install').classList.add('hidden');
  });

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
