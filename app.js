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
let selectedFilterId = 'ALL';
let collapsedIds = {};
let editingComboId = null;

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
    if (parsed.expiresAt && Date.now() > parsed.expiresAt - 60_000) return null;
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
  showBanner._t = setTimeout(() => el.classList.add('hidden'), 5000);
}

function formatTimeNow() {
  return new Date().toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function splitList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v || '').trim()).filter(Boolean);
  return String(value || '')
    .split(/[,;\n]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function getComboPlacas(c) {
  return c.placas && c.placas.length ? c.placas : splitList(c.placa);
}

const TRANSIT_ENTITIES = [
  { code: 'ANT', name: 'Agencia Nacional de Tránsito', area: 'Nacional', url: 'https://consultaweb.ant.gob.ec/PortalWEB/paginas/clientes/clp_criterio_consulta.jsp', pagoUrl: 'https://sites.placetopay.ec/ant/login', mode: 'auto', modeLabel: 'Automática + Pago' },
  { code: 'CTE', name: 'Comisión de Tránsito del Ecuador', area: 'Red vial estatal (vía ANT)', url: 'https://www.gob.ec/ant/tramites/consulta-citaciones-multas-transito', pagoUrl: 'https://sites.placetopay.ec/ant/login', mode: 'auto', modeLabel: 'Integrada ANT' },
  { code: 'ATM', name: 'Autoridad de Tránsito Municipal', area: 'Guayaquil', url: 'https://consultas.atm.gob.ec/PortalWEB/paginas/clientes/clp_criterio_consulta.jsp', pagoUrl: 'https://www.atm.gob.ec/', mode: 'auto', modeLabel: 'Automática + Portal' },
  { code: 'ATD', name: 'Autoridad de Tránsito de Durán', area: 'Durán', url: 'https://www.consultamultas.atd.gob.ec/', pagoUrl: 'https://atd.gob.ec/', mode: 'official', modeLabel: 'Consulta + Pago' },
  { code: 'ATM D', name: 'Autoridad de Tránsito Municipal de Daule', area: 'Daule', url: 'https://www.atmdaule.gob.ec/', pagoUrl: 'https://www.atmdaule.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'ATV', name: 'Empresa Pública de Tránsito y Vigilancia', area: 'Samborondón', url: 'https://www.atv.gob.ec/', pagoUrl: 'https://www.atv.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'AMT', name: 'Agencia Metropolitana de Tránsito', area: 'Quito', url: 'https://www.quito.gob.ec/', pagoUrl: 'https://amt.gob.ec/', mode: 'official', modeLabel: 'Consulta + Pago' },
  { code: 'EMOV EP', name: 'Empresa Pública de Movilidad', area: 'Cuenca', url: 'https://www.emov.gob.ec/', pagoUrl: 'https://www.emov.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'MOVIDELNOR', name: 'Mancomunidad de Tránsito del Norte', area: 'Imbabura, Carchi, Esmeraldas, Sucumbíos', url: 'https://movidelnor.gob.ec/', pagoUrl: 'https://movidelnor.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'PORTOVIAL', name: 'Portovial EP', area: 'Portoviejo', url: 'https://servicios.portovial.gob.ec/', pagoUrl: 'https://servicios.portovial.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'GAD Ambato', name: 'Dirección de Movilidad Ambato', area: 'Ambato', url: 'https://ambato.gob.ec/', pagoUrl: 'https://ambato.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'Rio Servicios', name: 'Gestión de Movilidad Riobamba', area: 'Riobamba', url: 'https://rioservicios.gadmriobamba.gob.ec/', pagoUrl: 'https://rioservicios.gadmriobamba.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'UCOT / Loja', name: 'Municipio de Loja', area: 'Loja', url: 'https://www.loja.gob.ec/', pagoUrl: 'https://www.loja.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'Machala EP', name: 'Movilidad Machala EP', area: 'Machala', url: 'https://www.movilidadmachala.gob.ec/', pagoUrl: 'https://www.movilidadmachala.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'EPMT-SD', name: 'Empresa Pública Municipal de Transporte', area: 'Santo Domingo', url: 'https://www.epmtsd.gob.ec/', pagoUrl: 'https://www.epmtsd.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' },
  { code: 'Manta EP', name: 'Movilidad Manta EP', area: 'Manta', url: 'https://movilidadmanta.gob.ec/', pagoUrl: 'https://portalciudadano.manta.gob.ec/', mode: 'official', modeLabel: 'Consulta + Pago' },
  { code: 'ACT / EMOVIM', name: 'Autoridad de Control de Tránsito', area: 'Milagro', url: 'https://movilidad.act.gob.ec/portal-servicios', pagoUrl: 'https://www.act.gob.ec/', mode: 'official', modeLabel: 'Consulta + Pago' },
  { code: 'Transvial EP', name: 'Tránsito y Seguridad Vial', area: 'Babahoyo', url: 'https://transvialep.gob.ec/', pagoUrl: 'https://transvialep.gob.ec/', mode: 'official', modeLabel: 'Portal oficial' }
];

function getComboCedulas(c) {
  if (c.cedulas && c.cedulas.length) return c.cedulas;
  if (c.cedula) return splitList(c.cedula);
  if (c.cedulasEnmascaradas && c.cedulasEnmascaradas.length) return c.cedulasEnmascaradas;
  return splitList(c.cedulaEnmascarada);
}

function getComboCorreos(c) {
  return c.correos && c.correos.length ? c.correos : splitList(c.correo);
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
      statusEl.textContent = 'Conectado y operativo';
      dotEl.className = 'dot ok';
    } else {
      statusEl.textContent = 'Respuesta inesperada del servicio';
      dotEl.className = 'dot err';
    }
  } catch {
    statusEl.textContent = 'Sin conexión en este momento';
    dotEl.className = 'dot err';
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

/* ==================== Popovers & Modals ==================== */
function closeAllPopovers() {
  $('overflow-popover')?.classList.add('hidden');
}

function renderProfile() {
  // Sin inicio de sesión: la app abre directamente.
}

function createMultiInputRow(containerId, kind, value = '', allowRemove = true) {
  const container = $(containerId);
  const row = document.createElement('div');
  row.className = 'multi-row';

  const input = document.createElement('input');
  const idx = container.children.length;

  if (kind === 'placa') {
    input.id = idx === 0 ? 'placa-input-0' : '';
    input.type = 'text';
    input.placeholder = 'Ej: ABC1234';
    input.maxLength = 8;
    input.value = value;
  } else if (kind === 'cedula') {
    input.id = idx === 0 ? 'cedula-input-0' : '';
    input.type = 'tel';
    input.inputMode = 'numeric';
    input.placeholder = '0912345678';
    input.maxLength = 10;
    input.value = value;
  } else {
    input.id = idx === 0 ? 'correo-input-0' : '';
    input.type = 'email';
    input.placeholder = 'alertas@correo.com';
    input.value = value;
  }

  row.appendChild(input);

  if (allowRemove) {
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'btn-remove-row';
    rm.textContent = '×';
    rm.title = 'Quitar';
    rm.addEventListener('click', () => {
      if (container.children.length > 1) row.remove();
      else input.value = '';
    });
    row.appendChild(rm);
  }

  container.appendChild(row);
  return input;
}

function resetMultiInputs(containerId, kind, values = []) {
  const container = $(containerId);
  container.innerHTML = '';
  const list = values.length ? values : [''];
  list.forEach((v, i) => createMultiInputRow(containerId, kind, v, i > 0));
}

function collectMultiInputs(containerId) {
  return Array.from($(containerId).querySelectorAll('input'))
    .map((el) => el.value.trim())
    .filter(Boolean);
}

function openComboModal(combo = null) {
  closeAllPopovers();
  editingComboId = combo ? combo.id : null;
  $('combo-modal-title').textContent = combo ? 'Editar combinación' : 'Nueva combinación';

  if (combo) {
    resetMultiInputs('placas-inputs', 'placa', getComboPlacas(combo));
    const cedulasActuales = (combo.cedulas && combo.cedulas.length)
      ? combo.cedulas
      : splitList(combo.cedula);
    resetMultiInputs('cedulas-inputs', 'cedula', cedulasActuales.length ? cedulasActuales : ['']);
    if (!cedulasActuales.length && combo.cedulaEnmascarada) {
      $('cedulas-inputs').querySelector('input').placeholder =
        `Actual: ${combo.cedulaEnmascarada} (deja vacío para conservar)`;
    }
    resetMultiInputs('correos-inputs', 'correo', getComboCorreos(combo));
  } else {
    resetMultiInputs('placas-inputs', 'placa', ['']);
    resetMultiInputs('cedulas-inputs', 'cedula', ['']);
    resetMultiInputs('correos-inputs', 'correo', [session?.email || '']);
  }

  $('combo-modal').classList.remove('hidden');
  setTimeout(() => $('placas-inputs').querySelector('input')?.focus(), 60);
}

function closeComboModal() {
  $('combo-modal').classList.add('hidden');
  editingComboId = null;
}

function openSelectorModal() {
  closeAllPopovers();
  const list = $('selector-list');
  const items = [
    {
      id: 'ALL',
      title: 'Todas las combinaciones',
      meta: `${combinations.length} registrada(s)`
    },
    ...combinations.map((c) => ({
      id: c.id,
      title: getComboPlacas(c).join(', ') || 'Sin placa',
      meta: `${Number(c.ultimoTotalPendientes || 0)} pendiente(s)`
    }))
  ];

  list.innerHTML = items
    .map(
      (it) => `
      <button class="selector-item ${selectedFilterId === it.id ? 'active' : ''}" data-select-id="${escapeHtml(it.id)}" type="button">
        <strong>${escapeHtml(it.title)}</strong>
        <span>${escapeHtml(it.meta)}${selectedFilterId === it.id ? ' ✓' : ''}</span>
      </button>
    `
    )
    .join('');

  $('selector-modal').classList.remove('hidden');
}

/* ==================== Rendering ==================== */
function renderFilterPills() {
  const totalPending = combinations.reduce((acc, c) => acc + Number(c.ultimoTotalPendientes || 0), 0);
  const pills = [
    {
      id: 'ALL',
      title: 'Todas',
      value: `${totalPending} multa(s)`
    },
    ...combinations.map((c) => ({
      id: c.id,
      title: getComboPlacas(c).join(', ') || 'Grupo',
      value:
        c.ultimoEstado === 'ERROR'
          ? 'Error'
          : `${Number(c.ultimoTotalPendientes || 0)} pend.`
    }))
  ];

  $('filter-pills').innerHTML = pills
    .map(
      (p) => `
      <button class="pill-tab ${selectedFilterId === p.id ? 'active' : ''}" data-filter-id="${escapeHtml(p.id)}" type="button">
        <span class="pill-title">${escapeHtml(p.title)}</span>
        <span class="pill-value">${escapeHtml(p.value)}</span>
      </button>
    `
    )
    .join('');
}

function renderEntityReportHtml(result) {
  const entidades = result && Array.isArray(result.entidades) ? result.entidades : [];
  if (!entidades.length) return '';

  const r = result.resumenEntidades || {};
  const badgeFor = (estado) => {
    if (estado === 'CON_MULTAS') return { cls: 'ent-warn', label: 'Con multas' };
    if (estado === 'SIN_MULTAS') return { cls: 'ent-ok', label: 'Sin multas' };
    if (estado === 'EN_LINEA' || estado === 'EN_LINEA_MANUAL') return { cls: 'ent-online', label: 'En línea' };
    if (estado === 'CAPTCHA') return { cls: 'ent-warn', label: 'CAPTCHA' };
    return { cls: 'ent-down', label: 'Caída' };
  };

  const rows = entidades
    .map((e) => {
      const b = badgeFor(e.estado);
      const showPago = e.pagoUrl && e.pagoUrl !== e.url;
      return `
        <div class="report-row">
          <div class="report-main">
            <div class="report-top">
              <strong>${escapeHtml(e.code)}</strong>
              <span class="ent-pill ${b.cls}">${escapeHtml(b.label)}</span>
            </div>
            <div class="report-msg">${escapeHtml(e.mensaje || '')}</div>
          </div>
          <div class="report-links">
            <a class="report-link" href="${escapeHtml(e.url)}" target="_blank" rel="noopener noreferrer">Consultar ↗</a>
            ${showPago ? `<a class="report-link pay" href="${escapeHtml(e.pagoUrl)}" target="_blank" rel="noopener noreferrer">Pagar ↗</a>` : ''}
          </div>
        </div>`;
    })
    .join('');

  return `
    <div class="entity-report">
      <div class="report-summary">
        <span class="ent-pill ent-ok">${Number(r.sinMultas || 0)} sin multas</span>
        <span class="ent-pill ent-warn">${Number(r.conMultas || 0)} con multas</span>
        <span class="ent-pill ent-online">${Number(r.enLinea || r.enLineaManual || 0)} en línea</span>
        <span class="ent-pill ent-down">${Number(r.caidas || 0)} caída(s)</span>
      </div>
      <div class="report-list">${rows}</div>
    </div>`;
}

function renderCombinations() {
  if (selectedFilterId !== 'ALL' && !combinations.some((c) => c.id === selectedFilterId)) {
    selectedFilterId = 'ALL';
  }
  renderFilterPills();

  const list = $('combo-list');
  const visible =
    selectedFilterId === 'ALL'
      ? combinations
      : combinations.filter((c) => c.id === selectedFilterId);

  if (!combinations.length) {
    list.innerHTML = `
      <div class="empty-state">
        <h3>Aún no tienes combinaciones</h3>
        <p>Pulsa <strong>+ Combinación</strong> para registrar una o varias placas, cédulas y correos.</p>
        <button class="btn-outline-pill" data-action="new-combo" type="button">+ Agregar combinación</button>
      </div>
    `;
    return;
  }

  list.innerHTML = visible
    .map((c) => {
      const placas = getComboPlacas(c);
      const cedulas = getComboCedulas(c);
      const correos = getComboCorreos(c);
      const isCollapsed = Boolean(collapsedIds[c.id]);
      const pendingCount = Number(c.ultimoTotalPendientes || 0);

      const badgeClass =
        c.ultimoEstado === 'ERROR'
          ? 'badge-err'
          : c.ultimoEstado === 'OK'
            ? pendingCount > 0
              ? 'badge-warn'
              : 'badge-ok'
            : 'badge-idle';
      const badgeLabel =
        c.ultimoEstado === 'ERROR'
          ? 'Error'
          : c.ultimoEstado === 'OK'
            ? pendingCount > 0
              ? `${pendingCount} pendiente(s)`
              : 'Sin multas'
            : 'Sin revisar';

      const result = checkResults[c.id];
      let feedbackHtml = '';
      if (result) {
        if (!result.ok) {
          feedbackHtml = `<div class="alert-box err">${escapeHtml(result.error || result.detalle)}</div>${renderEntityReportHtml(result)}`;
        } else {
          const items = (result.citaciones || [])
            .map(
              (m) => `
              <div class="citation-item">
                <div><strong>${escapeHtml(m.entidad || 'Citación')}</strong>${m.citacion ? ` • ${escapeHtml(m.citacion)}` : ''}</div>
                <div style="font-size:0.8rem;opacity:0.85;">${escapeHtml(m.fechaEmision || '')}${m.total ? ` • Total: ${escapeHtml(m.total)}` : ''}${m.puntos ? ` • Puntos: ${escapeHtml(m.puntos)}` : ''}</div>
                ${m.articulo ? `<div style="font-size:0.82rem;margin-top:2px;">${escapeHtml(m.articulo)}</div>` : ''}
              </div>`
            )
            .join('');
          feedbackHtml = `
            <div class="alert-box ok">
              <strong>${escapeHtml(result.detalle)}</strong>
              <div style="font-size:0.8rem;margin-top:2px;">Correo enviado: ${result.emailEnviado ? 'Sí' : 'No'}</div>
              ${items}
            </div>${renderEntityReportHtml(result)}`;
        }
      } else if (c.ultimoEstado === 'ERROR' && c.ultimoDetalle) {
        feedbackHtml = `<div class="alert-box err">${escapeHtml(c.ultimoDetalle)}</div>`;
      }

      const bodyHtml = isCollapsed
        ? ''
        : `
          <div class="group-body">
            <div class="data-row">
              <div class="data-label">Placa(s)</div>
              <div class="chip-wrap">
                ${placas.length ? placas.map((p) => `<span class="value-chip plate">${escapeHtml(p)}</span>`).join('') : '<span class="last-check-text">—</span>'}
              </div>
            </div>
            <div class="data-row">
              <div class="data-label">Cédula(s)</div>
              <div class="chip-wrap">
                ${cedulas.length ? cedulas.map((d) => `<span class="value-chip">${escapeHtml(d)}</span>`).join('') : '<span class="last-check-text">—</span>'}
              </div>
            </div>
            <div class="data-row">
              <div class="data-label">Correo(s)</div>
              <div class="chip-wrap">
                ${correos.length ? correos.map((m) => `<span class="value-chip">${escapeHtml(m)}</span>`).join('') : '<span class="last-check-text">—</span>'}
              </div>
            </div>
            ${feedbackHtml}
            <div class="card-footer-bar">
              <span class="last-check-text">Última revisión: ${escapeHtml(c.ultimaRevision || 'Aún no revisada')}</span>
              <div style="display:flex;gap:8px;align-items:center;">
                <button class="btn-secondary-sm" data-action="entities" data-id="${escapeHtml(c.id)}" type="button">Entidades ↗</button>
                <button class="btn-verify" data-action="check" data-id="${escapeHtml(c.id)}" type="button">Verificar ahora</button>
              </div>
            </div>
          </div>
        `;

      return `
        <article class="group-card" data-id="${escapeHtml(c.id)}">
          <div class="group-head">
            <div class="group-head-left">
              <button class="collapse-btn" data-action="toggle-collapse" data-id="${escapeHtml(c.id)}" type="button" aria-label="Mostrar u ocultar">${isCollapsed ? '+' : '−'}</button>
              <h3 class="group-title">${escapeHtml(placas.join(', ') || 'Combinación')}</h3>
              <span class="group-badge ${badgeClass}">${escapeHtml(badgeLabel)}</span>
            </div>
            <div class="group-actions">
              <button class="row-icon-btn" data-action="edit" data-id="${escapeHtml(c.id)}" type="button" title="Editar" aria-label="Editar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
              <button class="row-icon-btn del" data-action="delete" data-id="${escapeHtml(c.id)}" type="button" title="Eliminar" aria-label="Eliminar">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
              </button>
              <button class="square-add-btn" data-action="edit" data-id="${escapeHtml(c.id)}" type="button" title="Agregar placa, cédula o correo">+</button>
            </div>
          </div>
          ${bodyHtml}
        </article>
      `;
    })
    .join('');
}

async function loadCombinations() {
  const data = await callApi('list_combinations');
  combinations = data.combinaciones || [];
  $('last-sync-label').textContent = `Última: ${formatTimeNow()}`;
  renderCombinations();
}

function showDashboard() {
  $('auth-view').classList.add('hidden');
  $('dashboard-view').classList.remove('hidden');
  renderProfile();
}

function showAuth() {
  $('dashboard-view').classList.add('hidden');
  $('auth-view').classList.remove('hidden');
}

/* ==================== Handlers ==================== */
async function handleComboSubmit(e) {
  e.preventDefault();
  const placas = collectMultiInputs('placas-inputs').map((p) => p.toUpperCase());
  const cedulas = collectMultiInputs('cedulas-inputs').map((d) => d.replace(/\D/g, '')).filter(Boolean);
  const correos = collectMultiInputs('correos-inputs').map((m) => m.toLowerCase());

  if (!placas.length && !cedulas.length) {
    showBanner('Ingresa al menos una placa o cédula.', 'err');
    return;
  }
  if (!correos.length) {
    showBanner('Ingresa al menos un correo.', 'err');
    return;
  }

  const btn = $('btn-save-combo');
  btn.disabled = true;
  btn.textContent = 'Guardando…';
  try {
    if (editingComboId) {
      await callApi('update_combination', {
        combinationId: editingComboId,
        placas,
        cedulas,
        correos
      });
      showBanner('Combinación actualizada.', 'ok');
    } else {
      await callApi('add_combination', { placas, cedulas, correos });
      showBanner('Combinación guardada.', 'ok');
    }
    closeComboModal();
    await loadCombinations();
  } catch (err) {
    showBanner(err.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar combinación';
  }
}

async function checkSingleCombo(id, btnEl = null) {
  const original = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Verificando…';
  }
  try {
    const data = await callApi('check_combination', { combinationId: id });
    checkResults[id] = data.resultado;
    await loadCombinations();
    showBanner(
      data.resultado.ok
        ? `Verificación completada para ${data.resultado.placa}.`
        : data.resultado.error || data.resultado.detalle,
      data.resultado.ok ? 'ok' : 'err'
    );
  } catch (err) {
    showBanner(`Error al verificar: ${err.message}`, 'err');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = original;
    }
  }
}

function renderEntitiesList(filterText = '') {
  const q = filterText.trim().toLowerCase();
  const filtered = q
    ? TRANSIT_ENTITIES.filter(
        (e) =>
          e.code.toLowerCase().includes(q) ||
          e.name.toLowerCase().includes(q) ||
          e.area.toLowerCase().includes(q)
      )
    : TRANSIT_ENTITIES;

  $('entities-list').innerHTML = filtered.length
    ? filtered
        .map(
          (e) => {
            const showPago = e.pagoUrl && e.pagoUrl !== e.url;
            return `
        <div class="entity-row">
          <div class="entity-info">
            <div class="entity-top">
              <span class="entity-code">${escapeHtml(e.code)}</span>
              <span class="entity-badge ${e.mode}">${escapeHtml(e.modeLabel)}</span>
            </div>
            <p class="entity-desc">${escapeHtml(e.name)} • ${escapeHtml(e.area)}</p>
          </div>
          <div class="report-links">
            <a class="entity-link" href="${escapeHtml(e.url)}" target="_blank" rel="noopener noreferrer">Consultar ↗</a>
            ${showPago ? `<a class="entity-link pay" href="${escapeHtml(e.pagoUrl)}" target="_blank" rel="noopener noreferrer">Pagar ↗</a>` : ''}
          </div>
        </div>`;
          }
        )
        .join('')
    : '<p class="hint-text" style="text-align:center;padding:18px;">No se encontraron entidades con ese filtro.</p>';
}

function openEntitiesModal(combo = null) {
  closeAllPopovers();
  const bar = $('entities-quick-copy');
  if (combo) {
    const chips = [
      ...getComboPlacas(combo).map((p) => ({ label: `Placa: ${p}`, val: p })),
      ...getComboCedulas(combo).map((d) => ({ label: `Cédula: ${d}`, val: d }))
    ];
    if (chips.length) {
      bar.innerHTML = `<span class="quick-copy-label">Copiar rápido:</span>` + chips
        .map((ch) => `<button class="copy-chip" data-copy="${escapeHtml(ch.val)}" type="button">${escapeHtml(ch.label)}</button>`)
        .join('');
      bar.classList.remove('hidden');
    } else {
      bar.classList.add('hidden');
    }
  } else {
    bar.classList.add('hidden');
  }
  $('entities-search').value = '';
  renderEntitiesList('');
  $('entities-modal').classList.remove('hidden');
}

async function handleListClick(e) {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;

  if (action === 'entities') {
    const combo = combinations.find((c) => c.id === id) || null;
    openEntitiesModal(combo);
    return;
  }

  if (action === 'new-combo') {
    openComboModal(null);
    return;
  }
  if (action === 'toggle-collapse') {
    collapsedIds[id] = !collapsedIds[id];
    renderCombinations();
    return;
  }
  if (action === 'edit') {
    const combo = combinations.find((c) => c.id === id);
    if (combo) openComboModal(combo);
    return;
  }
  if (action === 'check') {
    await checkSingleCombo(id, btn);
    return;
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

async function handleCheckAll() {
  closeAllPopovers();
  if (!combinations.length) {
    showBanner('No hay combinaciones para verificar.', 'err');
    return;
  }
  showBanner(`Verificando ${combinations.length} combinación(es)…`, 'ok');
  for (const c of combinations) {
    await checkSingleCombo(c.id);
  }
}

async function init() {
  const cfg = getConfig();
  $('cfg-api-url').value = cfg.apiUrl;
  $('cfg-client-id').value = cfg.clientId;
  pingBackend();

  $('btn-save-cfg').addEventListener('click', () => {
    saveConfig($('cfg-api-url').value || DEFAULT_API_URL, $('cfg-client-id').value || DEFAULT_GOOGLE_CLIENT_ID);
    showBanner('Configuración guardada.', 'ok');
    pingBackend();
    $('advanced-modal').classList.add('hidden');
  });

  // Topbar popovers
  $('btn-overflow-menu').addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = $('overflow-popover').classList.contains('hidden');
    closeAllPopovers();
    if (wasHidden) $('overflow-popover').classList.remove('hidden');
  });
  $('btn-top-icon')?.addEventListener('click', () => {
    const active = selectedFilterId !== 'ALL' ? combinations.find((c) => c.id === selectedFilterId) : combinations[0];
    openEntitiesModal(active || null);
  });
  document.addEventListener('click', () => closeAllPopovers());

  // Overflow menu actions
  $('menu-add-combo').addEventListener('click', () => openComboModal(null));
  $('menu-check-all').addEventListener('click', handleCheckAll);
  $('menu-entities').addEventListener('click', () => {
    const active = selectedFilterId !== 'ALL' ? combinations.find((c) => c.id === selectedFilterId) : combinations[0];
    openEntitiesModal(active || null);
  });
  $('menu-advanced').addEventListener('click', () => {
    closeAllPopovers();
    pingBackend();
    $('advanced-modal').classList.remove('hidden');
  });
  $('menu-refresh').addEventListener('click', () => {
    closeAllPopovers();
    loadCombinations().then(() => showBanner('Sincronizado.', 'ok')).catch((e) => showBanner(e.message, 'err'));
  });
  $('menu-install').addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    $('menu-install').classList.add('hidden');
  });

  // Buttons
  $('btn-open-entities').addEventListener('click', () => {
    const active = selectedFilterId !== 'ALL' ? combinations.find((c) => c.id === selectedFilterId) : combinations[0];
    openEntitiesModal(active || null);
  });
  $('btn-close-entities').addEventListener('click', () => $('entities-modal').classList.add('hidden'));
  $('entities-modal').addEventListener('click', (e) => {
    if (e.target === $('entities-modal')) $('entities-modal').classList.add('hidden');
  });
  $('entities-search').addEventListener('input', (e) => renderEntitiesList(e.target.value));
  $('entities-quick-copy').addEventListener('click', async (e) => {
    const chip = e.target.closest('button[data-copy]');
    if (!chip) return;
    try {
      await navigator.clipboard.writeText(chip.dataset.copy);
      showBanner(`Copiado: ${chip.dataset.copy}`, 'ok');
    } catch {
      showBanner(`Valor: ${chip.dataset.copy}`, 'ok');
    }
  });
  $('btn-top-add').addEventListener('click', () => openComboModal(null));
  $('btn-pill-add').addEventListener('click', () => openComboModal(null));
  $('btn-top-refresh').addEventListener('click', () => {
    loadCombinations().then(() => showBanner('Sincronizado.', 'ok')).catch((e) => showBanner(e.message, 'err'));
  });
  $('btn-selector-modal').addEventListener('click', openSelectorModal);
  $('btn-close-selector').addEventListener('click', () => $('selector-modal').classList.add('hidden'));
  $('btn-selector-create').addEventListener('click', () => {
    $('selector-modal').classList.add('hidden');
    openComboModal(null);
  });
  $('selector-list').addEventListener('click', (e) => {
    const item = e.target.closest('button[data-select-id]');
    if (!item) return;
    selectedFilterId = item.dataset.selectId;
    $('selector-modal').classList.add('hidden');
    renderCombinations();
  });
  $('filter-pills').addEventListener('click', (e) => {
    const tab = e.target.closest('button[data-filter-id]');
    if (!tab) return;
    selectedFilterId = tab.dataset.filterId;
    renderCombinations();
  });

  // Combo modal + "+" multi inputs
  $('btn-close-combo').addEventListener('click', closeComboModal);
  $('btn-close-advanced').addEventListener('click', () => $('advanced-modal').classList.add('hidden'));
  $('combo-modal').addEventListener('click', (e) => {
    if (e.target === $('combo-modal')) closeComboModal();
  });
  $('selector-modal').addEventListener('click', (e) => {
    if (e.target === $('selector-modal')) $('selector-modal').classList.add('hidden');
  });
  $('advanced-modal').addEventListener('click', (e) => {
    if (e.target === $('advanced-modal')) $('advanced-modal').classList.add('hidden');
  });
  $('btn-add-placa').addEventListener('click', () => createMultiInputRow('placas-inputs', 'placa', '', true).focus());
  $('btn-add-cedula').addEventListener('click', () => createMultiInputRow('cedulas-inputs', 'cedula', '', true).focus());
  $('btn-add-correo').addEventListener('click', () => createMultiInputRow('correos-inputs', 'correo', '', true).focus());
  $('combo-form').addEventListener('submit', handleComboSubmit);
  $('combo-list').addEventListener('click', handleListClick);

  window.addEventListener('scroll', () => {
    $('btn-scroll-top').classList.toggle('hidden', window.scrollY < 260);
  });
  $('btn-scroll-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    $('menu-install').classList.remove('hidden');
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Abrir directamente la aplicación sin exigir inicio de sesión
  loadCombinations().catch((err) => {
    showBanner(`No se pudieron cargar las combinaciones: ${err.message}`, 'err');
    renderCombinations();
  });
}

init();
