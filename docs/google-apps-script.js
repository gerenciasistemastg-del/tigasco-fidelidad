/**
 * Código para pegar en Google Apps Script (https://script.google.com)
 * con tu cuenta de Gmail (ej. gerenciasistemastg@gmail.com).
 *
 * Pasos:
 * 1. Crea un proyecto nuevo en https://script.google.com
 * 2. Pega este código en Código.gs y guarda.
 * 3. Ve a Configuración del proyecto -> Propiedades de la secuencia de comandos
 *    y agrega la propiedad:
 *      WEBHOOK_SECRET = una_frase_secreta_larga
 * 4. Haz clic en Implementar -> Nueva implementación -> Tipo: Aplicación web.
 *    - Ejecutar como: Yo
 *    - Quién tiene acceso: Cualquier persona
 * 5. Copia la URL de la aplicación web y pégala en Render como GMAIL_WEBHOOK_URL,
 *    y pega tu misma clave secreta en GMAIL_WEBHOOK_SECRET.
 */
function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var expectedSecret = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');

    if (!expectedSecret || payload.secret !== expectedSecret) {
      return jsonResponse({ ok: false, error: 'Clave secreta inválida.' });
    }

    var qrBytes = Utilities.base64Decode(payload.qrBase64);
    var qrBlob = Utilities.newBlob(qrBytes, 'image/png', payload.qrFilename || 'tigasco-qr.png');

    GmailApp.sendEmail(payload.to, payload.subject, 'Tu cliente de correo no soporta HTML.', {
      name: payload.senderName || 'TIGASCO Fidelidad',
      htmlBody: payload.htmlBody,
      inlineImages: { 'tigasco-qr': qrBlob },
      attachments: [qrBlob],
    });

    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
