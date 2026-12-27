const DEFAULT_API_URL =
  'https://script.google.com/macros/s/AKfycby5N3NW2NX52OC39r0LRrO8l1c-jgE7zGwyim-7yo58UOwsLtL_LICovIfwF042WT3V/exec';

const STORAGE_KEYS = {
  apiUrl: 'alerta_multas_api_url',
  firebaseKey: 'alerta_multas_firebase_key',
  session: 'alerta_multas_session'
};

let deferredInstallPrompt = null;
let session = null;
let combinations = [];
let checkResults = {};

const $ = (id) => document.getElementById(id);

function getConfig() {
  return {
    apiUrl: localStorage.getItem(STORAGE_KEYS.apiUrl) || DEFAULT_API_URL,
    firebaseKey: localStorage.getItem(STORAGE_KEYS.firebaseKey) || ''
  };
}

function saveConfig(apiUrl, firebaseKey) {
  localStorage.setItem(STORAGE_KEYS.apiUrl, apiUrl.trim());
  localStorage.setItem(STORAGE_KEYS.firebaseKey, firebaseKey.trim());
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
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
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

async function firebaseAuth(mode, email, password, apiKey) {
  const endpoint =
    mode === 'signup'
      ? 'https://identitytoolkit.googleapis.com/v1/accounts:signUp'
      : 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword';

  const res = await fetch(`${endpoint}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || 'ERROR_AUTENTICACION');
  }

  return {
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    email: data.email,
    localId: data.localId
  };
}

async function refreshTokenIfNeeded() {
  if (!session || !session.refreshToken) return;
  const { firebaseKey } = getConfig();
  if (!firebaseKey) return;

  const res = await fetch(
    `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(firebaseKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(session.refreshToken)}`
    }
  );
  if (!res.ok) return;
  const data = await res.json();
  if (data.id_token) {
    saveSession({
      ...session,
      idToken: data.id_token,
      refreshToken: data.refresh_token || session.refreshToken
    });
  }
}

async function callApi(action, payload = {}, retried = false) {
  const { apiUrl } = getConfig();
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action,
      idToken: session?.idToken || '',
      ...payload
    })
  });

  const data = await res.json();
  if (!data.ok && data.error === 'TOKEN_FIREBASE_INVALIDO' && !retried) {
    await refreshTokenIfNeeded();
    return callApi(action, payload, true);
  }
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

async function handleAuth(mode) {
  const email = $('auth-email').value.trim();
  const password = $('auth-password').value;
  const firebaseKey = $('cfg-firebase-key').value.trim();
  const apiUrl = $('cfg-api-url').value.trim();

  if (!firebaseKey) {
    document.querySelector('.config-details').open = true;
    showBanner('Ingresa tu Firebase Web API Key en "Configuración de conexión".', 'err');
    return;
  }

  saveConfig(apiUrl, firebaseKey);
  const btn = mode === 'signup' ? $('btn-signup') : $('btn-login');
  btn.disabled = true;

  try {
    const auth = await firebaseAuth(mode, email, password, firebaseKey);
    saveSession(auth);
    await callApi('sync_user');
    showDashboard();
    await loadCombinations();
    showBanner('Sesión iniciada correctamente.', 'ok');
  } catch (err) {
    showBanner(`Error: ${err.message}`, 'err');
  } finally {
    btn.disabled = false;
  }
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

function init() {
  const cfg = getConfig();
  $('cfg-api-url').value = cfg.apiUrl;
  $('cfg-firebase-key').value = cfg.firebaseKey;

  pingBackend();

  $('auth-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleAuth('login');
  });
  $('btn-signup').addEventListener('click', () => handleAuth('signup'));
  $('btn-logout').addEventListener('click', () => {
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

  const saved = loadSession();
  if (saved?.idToken) {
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
