# TIGASCO FIDELIDAD

Portal web de fidelidad para clientes de **TIGASCO**, conectado en solo lectura a tu base de datos SQL Server (`saCliente`).

## Páginas incluidas
1. **Portal del Cliente (`/` y `/c/<codigo>`)**: Los clientes escanean su código QR (o ingresan su código) y ven su acumulado (`campo5`), la meta requerida y su progreso.
2. **Panel de Administradores (`/admin`)**:
   - **Verificar Cantidad Requerida**: Configura la meta y revisa qué clientes ya alcanzaron la cantidad requerida.
   - **Códigos, Generador QR y Envío por Correo**: Verifica el código asignado (`campo4`), genera el código QR en PNG y envíalo por correo al cliente.

## Ejecución local
1. Copia `.env.example` a `.env` y completa tus credenciales (nunca subas `.env` a GitHub).
2. Inicia la aplicación:
   ```powershell
   npm.cmd start
   ```
3. Abre `http://localhost:3000` en tu navegador.

## Publicar gratis en internet (GitHub + Render)
1. **Sube este proyecto a un repositorio en GitHub** (sin incluir `.env` ni `node_modules/`, ya están excluidos en `.gitignore`).
2. Entra a [render.com](https://render.com) con tu cuenta de GitHub.
3. Haz clic en **New +** -> **Blueprint** (o **Web Service**) y selecciona tu repositorio `tigasco-fidelidad`.
4. Render detectará automáticamente `render.yaml` con el plan gratuito (`free`).
5. En el panel de **Environment Variables** de Render, completa tus datos privados:
   - `PUBLIC_BASE_URL`: la URL pública que te asigne Render (ej. `https://tigasco-fidelidad.onrender.com`).
   - `ADMIN_PASSWORD`: tu contraseña para entrar a `/admin`.
   - `DB_SERVER`, `DB_DATABASE`, `DB_USER`, `DB_PASSWORD`: datos de tu SQL Server (debe ser accesible desde internet en el puerto `1433` o el puerto configurado).
   - `SMTP_FROM`: tu correo remitente (ej. `"TIGASCO Fidelidad <tucorreo@gmail.com>"`).
   - `GMAIL_WEBHOOK_URL` y `GMAIL_WEBHOOK_SECRET`: **recomendado para Render** (Render en plan gratuito bloquea puertos SMTP; sigue los pasos de `docs/google-apps-script.js` para enviar usando tu propio Gmail por HTTPS).
   - *(Para ejecución local en tu PC también puedes usar `SMTP_USER` y `SMTP_PASS` de Gmail).*
6. Haz clic en **Apply / Deploy** y espera unos minutos a que quede en línea.
