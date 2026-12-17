const form = document.getElementById('consultaForm');
const codigoInput = document.getElementById('codigoInput');
const consultaError = document.getElementById('consultaError');
const resultadoCard = document.getElementById('resultadoCard');

async function cargarPromoGeneral() {
  try {
    const res = await fetch('/api/promo');
    if (!res.ok) return;
    const promo = await res.json();
    document.getElementById('promoTitulo').textContent = promo.titulo;
    if (promo.descripcion) {
      document.getElementById('promoDescripcion').textContent = promo.descripcion;
    }
  } catch {
    // Mantiene textos por defecto si falla la carga inicial
  }
}

function obtenerCodigoDesdeUrl() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('codigo')) return params.get('codigo').trim();

  const match = window.location.pathname.match(/^\/(?:c|cliente)\/([^/]+)$/i);
  if (match && match[1]) return decodeURIComponent(match[1]).trim();
  return '';
}

function mostrarError(mensaje) {
  consultaError.textContent = mensaje;
  consultaError.classList.remove('hidden');
  resultadoCard.classList.add('hidden');
}

function renderCliente(data) {
  const { cliente, promo } = data;
  consultaError.classList.add('hidden');
  resultadoCard.classList.remove('hidden');

  document.getElementById('clienteNombre').textContent = cliente.nombre;
  document.getElementById('clienteCodigo').textContent = `Código: ${cliente.codigo}`;
  document.getElementById('valorAcumulado').textContent = cliente.cantidad;
  document.getElementById('labelAcumulado').textContent = `Acumulado (${promo.unidad})`;
  document.getElementById('valorMeta').textContent = promo.cantidadRequerida;
  document.getElementById('valorFaltante').textContent = cliente.faltante;
  document.getElementById('porcentajeTexto').textContent = `${cliente.porcentaje}%`;
  document.getElementById('premioTexto').textContent = promo.premio;

  const badge = document.getElementById('estadoBadge');
  const barra = document.getElementById('barraProgreso');

  if (cliente.cumpleMeta) {
    badge.textContent = '¡Meta completada!';
    badge.className = 'status-badge ready';
    barra.classList.add('done');
  } else {
    badge.textContent = 'En camino a tu premio';
    badge.className = 'status-badge progress';
    barra.classList.remove('done');
  }

  requestAnimationFrame(() => {
    barra.style.width = `${cliente.porcentaje}%`;
  });
}

async function consultarCodigo(codigo) {
  const clean = codigo.trim();
  if (!clean) return;

  try {
    const res = await fetch(`/api/clientes/${encodeURIComponent(clean)}`);
    const data = await res.json();
    if (!res.ok) {
      mostrarError(data.error || 'No se pudo consultar el código.');
      return;
    }
    renderCliente(data);
    const targetPath = `/c/${encodeURIComponent(clean)}`;
    if (window.location.pathname !== targetPath) {
      window.history.replaceState({}, '', targetPath);
    }
  } catch {
    mostrarError('Error de conexión con el servidor. Intenta nuevamente.');
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  consultarCodigo(codigoInput.value);
});

cargarPromoGeneral();
const codigoInicial = obtenerCodigoDesdeUrl();
if (codigoInicial) {
  codigoInput.value = codigoInicial;
  consultarCodigo(codigoInicial);
}
