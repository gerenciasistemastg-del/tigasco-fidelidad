let adminToken = localStorage.getItem('tigasco_admin_token') || '';
let allClientes = [];
let currentPromo = { cantidadRequerida: 10, unidad: 'recargas', premio: '' };
let selectedCliente = null;

const loginSection = document.getElementById('loginSection');
const adminPanel = document.getElementById('adminPanel');
const logoutBtn = document.getElementById('logoutBtn');
const loginForm = document.getElementById('loginForm');
const loginError = document.getElementById('loginError');
const statusBanner = document.getElementById('statusBanner');

const qrModal = document.getElementById('qrModal');
const modalAlert = document.getElementById('modalAlert');

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${adminToken}`,
  };
}

function showLogin() {
  adminToken = '';
  localStorage.removeItem('tigasco_admin_token');
  loginSection.classList.remove('hidden');
  adminPanel.classList.add('hidden');
  logoutBtn.classList.add('hidden');
}

function showPanel() {
  loginSection.classList.add('hidden');
  adminPanel.classList.remove('hidden');
  logoutBtn.classList.remove('hidden');
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    if (data.demoMode) {
      statusBanner.textContent = 'Modo demostración activo (DEMO_MODE=true). Cambia DEMO_MODE=false en .env para leer tu SQL Server EMP01A.';
      statusBanner.className = 'alert alert-info';
      statusBanner.classList.remove('hidden');
    } else if (data.database.status !== 'connected') {
      statusBanner.textContent = `Sin conexión a SQL Server (${data.database.name} · ${data.database.table}): ${data.database.error || 'revisa .env'}`;
      statusBanner.className = 'alert alert-error';
      statusBanner.classList.remove('hidden');
    } else {
      statusBanner.classList.add('hidden');
    }
  } catch {
    // Silencioso
  }
}

async function loadClientes(search = '') {
  const res = await fetch(`/api/clientes?search=${encodeURIComponent(search)}`, {
    headers: authHeaders(),
  });

  if (res.status === 401) {
    showLogin();
    return;
  }

  const data = await res.json();
  if (!res.ok) {
    statusBanner.textContent = data.error || 'Error cargando clientes.';
    statusBanner.className = 'alert alert-error';
    statusBanner.classList.remove('hidden');
    return;
  }

  allClientes = data.clientes || [];
  currentPromo = data.promo || currentPromo;

  document.getElementById('metaInput').value = currentPromo.cantidadRequerida;
  document.getElementById('unidadInput').value = currentPromo.unidad;
  document.getElementById('premioInput').value = currentPromo.premio;

  renderKpis();
  renderVerificacionTable();
  renderQrTable();
}

function renderKpis() {
  const total = allClientes.length;
  const cumplen = allClientes.filter((c) => c.cumpleMeta).length;
  const progreso = total - cumplen;

  document.getElementById('kpiTotal').textContent = total;
  document.getElementById('kpiCumplen').textContent = cumplen;
  document.getElementById('kpiProgreso').textContent = progreso;
  document.getElementById('kpiMeta').textContent = `${currentPromo.cantidadRequerida} ${currentPromo.unidad}`;
}

function renderVerificacionTable() {
  const tbody = document.getElementById('verifTableBody');
  const q = document.getElementById('searchVerif').value.trim().toLowerCase();
  const filtro = document.getElementById('filterEstado').value;

  const filtrados = allClientes.filter((c) => {
    const matchText =
      !q ||
      c.codigo.toLowerCase().includes(q) ||
      c.nombre.toLowerCase().includes(q);
    if (!matchText) return false;
    if (filtro === 'cumplen') return c.cumpleMeta;
    if (filtro === 'progreso') return !c.cumpleMeta;
    return true;
  });

  if (!filtrados.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:var(--text-muted);">No hay clientes que coincidan con el filtro.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados
    .map(
      (c) => `
      <tr>
        <td><strong>${escapeHtml(c.codigo)}</strong></td>
        <td>${escapeHtml(c.nombre)}</td>
        <td><strong>${c.cantidad}</strong> ${escapeHtml(currentPromo.unidad)}</td>
        <td>${c.cantidadRequerida} ${escapeHtml(currentPromo.unidad)}</td>
        <td>
          <span class="mini-bar"><span class="${c.cumpleMeta ? 'done' : ''}" style="width:${c.porcentaje}%"></span></span>
          <small>${c.porcentaje}%</small>
        </td>
        <td>
          ${
            c.cumpleMeta
              ? '<span class="status-badge ready">Meta cumplida</span>'
              : `<span class="status-badge progress">Faltan ${c.faltante}</span>`
          }
        </td>
      </tr>
    `
    )
    .join('');
}

function renderQrTable() {
  const tbody = document.getElementById('qrTableBody');
  const q = document.getElementById('searchQr').value.trim().toLowerCase();

  const filtrados = allClientes.filter(
    (c) =>
      !q ||
      c.codigo.toLowerCase().includes(q) ||
      c.nombre.toLowerCase().includes(q) ||
      (c.correo || '').toLowerCase().includes(q)
  );

  if (!filtrados.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">No se encontraron clientes.</td></tr>';
    return;
  }

  tbody.innerHTML = filtrados
    .map(
      (c) => `
      <tr>
        <td><span class="client-code" style="margin:0;">${escapeHtml(c.codigo)}</span></td>
        <td>${escapeHtml(c.nombre)}</td>
        <td>${c.correo ? escapeHtml(c.correo) : '<span style="color:#94a3b8;">Sin correo registrado</span>'}</td>
        <td>${c.cantidad} ${escapeHtml(currentPromo.unidad)}</td>
        <td>
          <button class="btn btn-blue btn-sm" type="button" onclick="openQrModal('${escapeAttr(c.codigo)}')">
            Generar QR / Enviar
          </button>
        </td>
      </tr>
    `
    )
    .join('');
}

window.openQrModal = function (codigo) {
  const cliente = allClientes.find((c) => c.codigo === codigo);
  if (!cliente) return;
  selectedCliente = cliente;

  const qrImgUrl = `/api/qr/${encodeURIComponent(cliente.codigo)}`;
  document.getElementById('modalClienteInfo').textContent = `${cliente.nombre} · Acumulado: ${cliente.cantidad} ${currentPromo.unidad}`;
  document.getElementById('modalQrImg').src = qrImgUrl;
  document.getElementById('modalCodigoTexto').textContent = cliente.codigo;
  document.getElementById('downloadQrBtn').href = qrImgUrl;
  document.getElementById('downloadQrBtn').download = `tigasco-qr-${cliente.codigo}.png`;
  document.getElementById('modalEmailInput').value = cliente.correo || '';
  modalAlert.classList.add('hidden');

  qrModal.classList.add('open');
};

document.getElementById('closeModalBtn').addEventListener('click', () => {
  qrModal.classList.remove('open');
});

document.getElementById('copyLinkBtn').addEventListener('click', async () => {
  if (!selectedCliente) return;
  const link = `${window.location.origin}/c/${encodeURIComponent(selectedCliente.codigo)}`;
  try {
    await navigator.clipboard.writeText(link);
    modalAlert.textContent = `Enlace copiado: ${link}`;
    modalAlert.className = 'alert alert-info';
    modalAlert.classList.remove('hidden');
  } catch {
    modalAlert.textContent = `Enlace del cliente: ${link}`;
    modalAlert.className = 'alert alert-info';
    modalAlert.classList.remove('hidden');
  }
});

document.getElementById('sendEmailForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!selectedCliente) return;

  const btn = document.getElementById('sendEmailBtn');
  const correo = document.getElementById('modalEmailInput').value.trim();
  btn.disabled = true;
  btn.textContent = 'Enviando...';

  try {
    const res = await fetch('/api/admin/enviar-qr', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ codigo: selectedCliente.codigo, correo }),
    });
    const data = await res.json();

    if (!res.ok) {
      const detail = data.detail ? ` (${data.detail})` : '';
      modalAlert.textContent = `${data.error || 'No se pudo enviar el correo.'}${detail}`;
      modalAlert.className = 'alert alert-error';
      modalAlert.classList.remove('hidden');
    } else if (data.previewOnly) {
      modalAlert.textContent = data.message;
      modalAlert.className = 'alert alert-info';
      modalAlert.classList.remove('hidden');
    } else {
      modalAlert.textContent = data.message;
      modalAlert.className = 'alert alert-success';
      modalAlert.classList.remove('hidden');
    }
  } catch {
    modalAlert.textContent = 'Error de red al intentar enviar el correo.';
    modalAlert.className = 'alert alert-error';
    modalAlert.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enviar QR por correo';
  }
});

// Tabs
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    document.getElementById('tab-verificacion').classList.toggle('hidden', tab !== 'verificacion');
    document.getElementById('tab-qr').classList.toggle('hidden', tab !== 'qr');
  });
});

// Login y Logout
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.classList.add('hidden');
  const password = document.getElementById('adminPasswordInput').value;

  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await res.json();
    if (!res.ok) {
      loginError.textContent = data.error || 'No se pudo iniciar sesión.';
      loginError.classList.remove('hidden');
      return;
    }
    adminToken = data.token;
    localStorage.setItem('tigasco_admin_token', adminToken);
    showPanel();
    await checkHealth();
    await loadClientes();
  } catch {
    loginError.textContent = 'Error de conexión con el servidor.';
    loginError.classList.remove('hidden');
  }
});

logoutBtn.addEventListener('click', async () => {
  try {
    await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders() });
  } catch {
    // Ignorar
  }
  showLogin();
});

// Guardar meta de promoción
document.getElementById('promoForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const promoMsg = document.getElementById('promoMsg');
  promoMsg.classList.add('hidden');

  const payload = {
    cantidadRequerida: Number(document.getElementById('metaInput').value),
    unidad: document.getElementById('unidadInput').value.trim(),
    premio: document.getElementById('premioInput').value.trim(),
  };

  const res = await fetch('/api/promo', {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    promoMsg.textContent = 'Meta actualizada correctamente.';
    promoMsg.classList.remove('hidden');
    await loadClientes();
  }
});

document.getElementById('searchVerif').addEventListener('input', renderVerificacionTable);
document.getElementById('filterEstado').addEventListener('change', renderVerificacionTable);
document.getElementById('searchQr').addEventListener('input', renderQrTable);
document.getElementById('refreshVerifBtn').addEventListener('click', () => loadClientes());
document.getElementById('refreshQrBtn').addEventListener('click', () => loadClientes());

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return String(str || '').replace(/'/g, "\\'");
}

// Inicio
if (adminToken) {
  showPanel();
  checkHealth();
  loadClientes();
} else {
  showLogin();
}
