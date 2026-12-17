require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const sql = require('mssql');
const QRCode = require('qrcode');
const nodemailer = require('nodemailer');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);
const PROMO_FILE = path.join(__dirname, 'data', 'promo.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Validación estricta de identificadores SQL configurados en .env
function safeSqlIdentifier(value, fallback) {
  const candidate = (value || fallback || '').trim();
  if (!/^[a-zA-Z0-9_]+$/.test(candidate)) {
    throw new Error(`Identificador SQL inválido en configuración: ${candidate}`);
  }
  return candidate;
}

const SQL_CFG = {
  table: safeSqlIdentifier(process.env.SQL_TABLE, 'SaClientes'),
  colCodigo: safeSqlIdentifier(process.env.SQL_COL_CODIGO, 'campo4'),
  colCantidad: safeSqlIdentifier(process.env.SQL_COL_CANTIDAD, 'campo5'),
  colNombre: safeSqlIdentifier(process.env.SQL_COL_NOMBRE, 'Descrip'),
  colCorreo: safeSqlIdentifier(process.env.SQL_COL_CORREO, 'Email'),
};

const DEMO_MODE = String(process.env.DEMO_MODE || 'false').toLowerCase() === 'true';

const DEMO_CLIENTES = [
  { codigo: 'TIG-1001', nombre: 'Panadería El Sol Oriente C.A.', correo: 'compras@elsoloriente.com', cantidad: 12 },
  { codigo: 'TIG-1002', nombre: 'María Fernanda González', correo: 'mafer.gonzalez@gmail.com', cantidad: 8 },
  { codigo: 'TIG-1003', nombre: 'Restaurante Brasa Azul', correo: 'gerencia@brasaazul.com', cantidad: 10 },
  { codigo: 'TIG-1004', nombre: 'Carlos Eduardo Mendoza', correo: 'cmendoza84@hotmail.com', cantidad: 4 },
  { codigo: 'TIG-1005', nombre: 'Residencias Puerto Mar', correo: 'junta@puertomar.org', cantidad: 15 },
  { codigo: 'TIG-1006', nombre: 'Arepera La Estación', correo: 'contacto@laestacion.ve', cantidad: 6 },
];

// Gestión de sesiones de administrador en memoria
const activeAdminTokens = new Set();

function verifyAdminPassword(inputPassword) {
  const configured = process.env.ADMIN_PASSWORD || '';
  if (!configured || !inputPassword) return false;
  const hashA = crypto.createHash('sha256').update(String(inputPassword)).digest();
  const hashB = crypto.createHash('sha256').update(String(configured)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !activeAdminTokens.has(token)) {
    return res.status(401).json({ error: 'Sesión de administrador requerida.' });
  }
  return next();
}

// Lectura y escritura de la configuración de la promoción (archivo local, sin tocar SQL Server)
function readPromoConfig() {
  try {
    const raw = fs.readFileSync(PROMO_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      titulo: String(parsed.titulo || 'TIGASCO FIDELIDAD'),
      descripcion: String(parsed.descripcion || ''),
      unidad: String(parsed.unidad || 'recargas'),
      cantidadRequerida: Math.max(1, Number(parsed.cantidadRequerida || 5)),
      premio: String(parsed.premio || 'Premio TIGASCO'),
    };
  } catch {
    return {
      titulo: 'TIGASCO FIDELIDAD',
      descripcion: 'Acumula recargas con TIGASCO y disfruta tu beneficio exclusivo.',
      unidad: 'recargas',
      cantidadRequerida: 5,
      premio: '1 recarga gratis de bombona 10 kg',
    };
  }
}

function writePromoConfig(nextConfig) {
  fs.mkdirSync(path.dirname(PROMO_FILE), { recursive: true });
  fs.writeFileSync(PROMO_FILE, JSON.stringify(nextConfig, null, 2), 'utf8');
}

// Pool de conexión SQL Server (solo lectura sobre SaClientes)
let sqlPoolPromise = null;

async function getSqlPool() {
  if (sqlPoolPromise) return sqlPoolPromise;

  const config = {
    server: process.env.DB_SERVER || 'localhost',
    port: Number(process.env.DB_PORT || 1433),
    database: process.env.DB_DATABASE || 'EMP01A',
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    options: {
      encrypt: String(process.env.DB_ENCRYPT || 'false').toLowerCase() === 'true',
      trustServerCertificate: String(process.env.DB_TRUST_SERVER_CERTIFICATE || 'true').toLowerCase() === 'true',
    },
    pool: {
      max: 10,
      min: 0,
      idleTimeoutMillis: 30000,
    },
  };

  sqlPoolPromise = sql.connect(config).catch((err) => {
    sqlPoolPromise = null;
    throw err;
  });

  return sqlPoolPromise;
}

function normalizeCantidad(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  const parsed = Number(String(raw).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function mapClienteRow(row) {
  return {
    codigo: String(row.codigo || '').trim(),
    nombre: String(row.nombre || 'Cliente TIGASCO').trim(),
    correo: String(row.correo || '').trim(),
    cantidad: normalizeCantidad(row.cantidad),
  };
}

async function fetchAllClientes(search = '') {
  if (DEMO_MODE) {
    const q = search.trim().toLowerCase();
    if (!q) return DEMO_CLIENTES;
    return DEMO_CLIENTES.filter(
      (c) =>
        c.codigo.toLowerCase().includes(q) ||
        c.nombre.toLowerCase().includes(q) ||
        c.correo.toLowerCase().includes(q)
    );
  }

  const pool = await getSqlPool();
  const request = pool.request();
  const { table, colCodigo, colCantidad, colNombre, colCorreo } = SQL_CFG;

  let whereClause = `WHERE LTRIM(RTRIM(ISNULL(CAST([${colCodigo}] AS NVARCHAR(100)), ''))) <> ''`;
  if (search.trim()) {
    request.input('search', sql.NVarChar(120), `%${search.trim()}%`);
    whereClause += ` AND (
      CAST([${colCodigo}] AS NVARCHAR(100)) LIKE @search
      OR CAST([${colNombre}] AS NVARCHAR(200)) LIKE @search
      OR CAST([${colCorreo}] AS NVARCHAR(200)) LIKE @search
    )`;
  }

  const query = `
    SELECT TOP 500
      LTRIM(RTRIM(CAST([${colCodigo}] AS NVARCHAR(100)))) AS codigo,
      LTRIM(RTRIM(ISNULL(CAST([${colNombre}] AS NVARCHAR(200)), 'Cliente TIGASCO'))) AS nombre,
      LTRIM(RTRIM(ISNULL(CAST([${colCorreo}] AS NVARCHAR(200)), ''))) AS correo,
      [${colCantidad}] AS cantidad
    FROM [dbo].[${table}] WITH (NOLOCK)
    ${whereClause}
    ORDER BY [${colNombre}] ASC
  `;

  const result = await request.query(query);
  return result.recordset.map(mapClienteRow);
}

async function fetchClienteByCodigo(codigo) {
  const cleanCode = String(codigo || '').trim();
  if (!cleanCode) return null;

  if (DEMO_MODE) {
    return DEMO_CLIENTES.find((c) => c.codigo.toLowerCase() === cleanCode.toLowerCase()) || null;
  }

  const pool = await getSqlPool();
  const request = pool.request();
  request.input('codigo', sql.NVarChar(100), cleanCode);

  const { table, colCodigo, colCantidad, colNombre, colCorreo } = SQL_CFG;
  const query = `
    SELECT TOP 1
      LTRIM(RTRIM(CAST([${colCodigo}] AS NVARCHAR(100)))) AS codigo,
      LTRIM(RTRIM(ISNULL(CAST([${colNombre}] AS NVARCHAR(200)), 'Cliente TIGASCO'))) AS nombre,
      LTRIM(RTRIM(ISNULL(CAST([${colCorreo}] AS NVARCHAR(200)), ''))) AS correo,
      [${colCantidad}] AS cantidad
    FROM [dbo].[${table}] WITH (NOLOCK)
    WHERE LTRIM(RTRIM(CAST([${colCodigo}] AS NVARCHAR(100)))) = @codigo
  `;

  const result = await request.query(query);
  if (!result.recordset.length) return null;
  return mapClienteRow(result.recordset[0]);
}

function getBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) {
    return process.env.PUBLIC_BASE_URL.replace(/\/+$/, '');
  }
  return `${req.protocol}://${req.get('host')}`;
}

function buildClienteQrUrl(req, codigo) {
  return `${getBaseUrl(req)}/c/${encodeURIComponent(codigo)}`;
}

function isSmtpConfigured() {
  const user = process.env.SMTP_USER || '';
  const pass = process.env.SMTP_PASS || '';
  return Boolean(
    process.env.SMTP_HOST &&
      user &&
      pass &&
      !user.includes('tu_correo@') &&
      !pass.includes('tu_clave')
  );
}

function isGmailWebhookConfigured() {
  const url = (process.env.GMAIL_WEBHOOK_URL || '').trim();
  return Boolean(url && url.startsWith('https://script.google.com/'));
}

function parseSenderInfo() {
  const rawFrom = (process.env.SMTP_FROM || process.env.SMTP_USER || '').trim();
  const match = rawFrom.match(/^"?([^"<]+)"?\s*<([^>]+)>$/);
  if (match) {
    return { name: match[1].trim(), email: match[2].trim() };
  }
  return { name: 'TIGASCO Fidelidad', email: rawFrom };
}

async function sendViaGmailWebhook({ toEmail, subject, htmlBody, qrFilename, qrBuffer }) {
  const sender = parseSenderInfo();
  const response = await fetch(process.env.GMAIL_WEBHOOK_URL.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: (process.env.GMAIL_WEBHOOK_SECRET || '').trim(),
      to: toEmail,
      subject,
      htmlBody,
      senderName: sender.name,
      qrFilename,
      qrBase64: qrBuffer.toString('base64'),
    }),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Gmail Webhook (${response.status}): ${text}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Respuesta inesperada de Google Apps Script. Verifica que esté publicado como "Cualquier persona".');
  }
  if (!parsed.ok) {
    throw new Error(parsed.error || 'Google Apps Script rechazó el envío.');
  }
}

// --- Rutas API ---

app.get('/api/health', async (req, res) => {
  let dbStatus = DEMO_MODE ? 'demo' : 'disconnected';
  let dbError = null;

  if (!DEMO_MODE) {
    try {
      const pool = await getSqlPool();
      await pool.request().query('SELECT 1 AS ok');
      dbStatus = 'connected';
    } catch (err) {
      dbError = err.message;
    }
  }

  res.json({
    ok: true,
    demoMode: DEMO_MODE,
    database: {
      status: dbStatus,
      name: process.env.DB_DATABASE || 'EMP01A',
      table: SQL_CFG.table,
      error: dbError,
    },
    smtpConfigured: isSmtpConfigured() || isGmailWebhookConfigured(),
    emailProvider: isGmailWebhookConfigured() ? 'gmail-webhook' : isSmtpConfigured() ? 'smtp' : 'none',
  });
});

app.get('/api/promo', (req, res) => {
  res.json(readPromoConfig());
});

app.put('/api/promo', requireAdmin, (req, res) => {
  const current = readPromoConfig();
  const next = {
    titulo: String(req.body.titulo || current.titulo).trim() || 'TIGASCO FIDELIDAD',
    descripcion: String(req.body.descripcion ?? current.descripcion).trim(),
    unidad: String(req.body.unidad || current.unidad).trim() || 'recargas',
    cantidadRequerida: Math.max(1, Number(req.body.cantidadRequerida || current.cantidadRequerida)),
    premio: String(req.body.premio || current.premio).trim() || 'Premio TIGASCO',
  };
  writePromoConfig(next);
  res.json(next);
});

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body || {};
  if (!process.env.ADMIN_PASSWORD) {
    return res.status(500).json({ error: 'Falta configurar ADMIN_PASSWORD en el archivo .env.' });
  }
  if (!verifyAdminPassword(password)) {
    return res.status(401).json({ error: 'Contraseña incorrecta.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  activeAdminTokens.add(token);
  return res.json({ token });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = (req.headers.authorization || '').slice(7).trim();
  activeAdminTokens.delete(token);
  res.json({ ok: true });
});

// Lista de clientes para administración (incluye estado frente a la cantidad requerida)
app.get('/api/clientes', requireAdmin, async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const clientes = await fetchAllClientes(search);
    const promo = readPromoConfig();

    const enriched = clientes.map((c) => {
      const porcentaje = Math.min(100, Math.round((c.cantidad / promo.cantidadRequerida) * 100));
      const faltante = Math.max(0, Number((promo.cantidadRequerida - c.cantidad).toFixed(2)));
      return {
        ...c,
        cantidadRequerida: promo.cantidadRequerida,
        cumpleMeta: c.cantidad >= promo.cantidadRequerida,
        faltante,
        porcentaje,
      };
    });

    res.json({ promo, clientes: enriched, demoMode: DEMO_MODE });
  } catch (err) {
    res.status(500).json({
      error: 'No se pudo consultar SQL Server (SaClientes). Revisa la configuración en .env.',
      detail: err.message,
    });
  }
});

// Consulta pública de un cliente por código (cuando escanea su QR o consulta su código)
app.get('/api/clientes/:codigo', async (req, res) => {
  try {
    const cliente = await fetchClienteByCodigo(req.params.codigo);
    if (!cliente) {
      return res.status(404).json({ error: 'No encontramos un cliente con ese código.' });
    }

    const promo = readPromoConfig();
    const porcentaje = Math.min(100, Math.round((cliente.cantidad / promo.cantidadRequerida) * 100));
    const faltante = Math.max(0, Number((promo.cantidadRequerida - cliente.cantidad).toFixed(2)));

    return res.json({
      cliente: {
        codigo: cliente.codigo,
        nombre: cliente.nombre,
        cantidad: cliente.cantidad,
        cumpleMeta: cliente.cantidad >= promo.cantidadRequerida,
        faltante,
        porcentaje,
      },
      promo,
    });
  } catch (err) {
    return res.status(500).json({
      error: 'Error al consultar la base de datos de clientes.',
      detail: err.message,
    });
  }
});

// Genera la imagen PNG del código QR para un cliente
app.get('/api/qr/:codigo', async (req, res) => {
  try {
    const codigo = String(req.params.codigo || '').trim();
    if (!codigo) return res.status(400).send('Código requerido.');

    const qrUrl = buildClienteQrUrl(req, codigo);
    const pngBuffer = await QRCode.toBuffer(qrUrl, {
      type: 'png',
      width: 480,
      margin: 2,
      color: {
        dark: '#003B7A',
        light: '#FFFFFF',
      },
    });

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `inline; filename="tigasco-qr-${codigo}.png"`);
    return res.send(pngBuffer);
  } catch (err) {
    return res.status(500).json({ error: 'No se pudo generar el código QR.', detail: err.message });
  }
});

// Envía el código QR por correo al cliente
app.post('/api/admin/enviar-qr', requireAdmin, async (req, res) => {
  try {
    const codigo = String(req.body.codigo || '').trim();
    const correoDestinoOverride = String(req.body.correo || '').trim();

    if (!codigo) {
      return res.status(400).json({ error: 'Debes indicar el código del cliente.' });
    }

    const cliente = await fetchClienteByCodigo(codigo);
    if (!cliente) {
      return res.status(404).json({ error: 'Cliente no encontrado en SaClientes.' });
    }

    const destinatario = correoDestinoOverride || cliente.correo;
    if (!destinatario || !destinatario.includes('@')) {
      return res.status(400).json({ error: 'El cliente no tiene un correo electrónico válido.' });
    }

    const promo = readPromoConfig();
    const qrUrl = buildClienteQrUrl(req, cliente.codigo);
    const qrBuffer = await QRCode.toBuffer(qrUrl, {
      type: 'png',
      width: 480,
      margin: 2,
      color: { dark: '#003B7A', light: '#FFFFFF' },
    });

    const qrFilename = `tigasco-qr-${cliente.codigo}.png`;

    const htmlBody = `
      <div style="font-family: Arial, sans-serif; background:#f4f7fb; padding:24px; color:#0f2744;">
        <div style="max-width:540px; margin:0 auto; background:#ffffff; border-radius:16px; overflow:hidden; border:1px solid #dce6f4;">
          <div style="background:linear-gradient(135deg,#003B7A,#0057B8); padding:24px; color:#ffffff;">
            <div style="font-size:12px; letter-spacing:1.5px; text-transform:uppercase; opacity:0.85;">Promoción Oficial</div>
            <h1 style="margin:6px 0 0; font-size:24px;">${promo.titulo}</h1>
          </div>
          <div style="padding:24px;">
            <p style="font-size:16px; margin-top:0;">¡Hola, <strong>${cliente.nombre}</strong>!</p>
            <p style="font-size:15px; line-height:1.5; color:#334e68;">
              Gracias por confiar en <strong>TIGASCO</strong>. Aquí tienes tu código QR personal para consultar en cualquier momento cuántas <strong>${promo.unidad}</strong> llevas acumuladas.
            </p>
            <div style="text-align:center; margin:24px 0; padding:20px; background:#f7faff; border-radius:12px; border:1px dashed #9dc0e8;">
              <img src="cid:tigasco-qr" alt="Código QR TIGASCO Fidelidad" style="width:210px; height:210px; display:block; margin:0 auto 12px;" />
              <div style="font-size:13px; color:#486581;">Tu código de cliente</div>
              <div style="font-size:20px; font-weight:bold; color:#003B7A; letter-spacing:1px;">${cliente.codigo}</div>
            </div>
            <p style="font-size:14px; color:#486581; margin-bottom:20px;">
              Meta actual: <strong>${promo.cantidadRequerida} ${promo.unidad}</strong> — Premio: <strong>${promo.premio}</strong>.
            </p>
            <div style="text-align:center;">
              <a href="${qrUrl}" style="display:inline-block; background:#FF6B00; color:#ffffff; text-decoration:none; font-weight:bold; padding:12px 24px; border-radius:10px;">
                Ver mi acumulado ahora
              </a>
            </div>
          </div>
          <div style="background:#f0f5fb; padding:14px 24px; font-size:12px; color:#627d98; text-align:center;">
            TIGASCO · Energía confiable para tu hogar y negocio · www.tigasco.com
          </div>
        </div>
      </div>
    `;

    const subject = `Tu código QR de ${promo.titulo} (${cliente.codigo})`;

    if (isGmailWebhookConfigured()) {
      await sendViaGmailWebhook({
        toEmail: destinatario,
        subject,
        htmlBody,
        qrFilename,
        qrBuffer,
      });

      return res.json({
        sent: true,
        previewOnly: false,
        message: `Código QR enviado correctamente a ${destinatario}.`,
        destinatario,
        qrUrl,
      });
    }

    if (!isSmtpConfigured()) {
      return res.json({
        sent: false,
        previewOnly: true,
        message: 'Correo aún no configurado (SMTP o GMAIL_WEBHOOK_URL). Se generó la vista previa del QR listo para enviar.',
        destinatario,
        qrUrl,
      });
    }

    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || 'false').toLowerCase() === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });

    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: destinatario,
      subject,
      html: htmlBody,
      attachments: [
        {
          filename: qrFilename,
          content: qrBuffer,
          cid: 'tigasco-qr',
        },
      ],
    });

    return res.json({
      sent: true,
      previewOnly: false,
      message: `Código QR enviado correctamente a ${destinatario}.`,
      destinatario,
      qrUrl,
    });
  } catch (err) {
    return res.status(500).json({
      error: 'No se pudo enviar el correo electrónico.',
      detail: err.message,
    });
  }
});

// Rutas amigables para las páginas HTML
app.get(['/c/:codigo', '/cliente', '/cliente/:codigo'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get(['/admin', '/admin/*'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(PORT, () => {
  console.log(`TIGASCO FIDELIDAD activo en http://localhost:${PORT} (DEMO_MODE=${DEMO_MODE})`);
});
