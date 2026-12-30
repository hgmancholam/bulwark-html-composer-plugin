# Diseño técnico

Versión 0.2 · 30-dic-2026

Basado en la [guía de plugins](https://github.com/bulwarkmail/plugins/blob/main/WRITING_PLUGINS.md) y en el código de Bulwark (commit `ba85e49`), leídos el 30-dic-2026. **Nada de esto se ha probado todavía en ejecución.** Lo marcado como *por validar* se resuelve en la fase 0.

## 1. Cómo funciona un plugin de Bulwark

- Es un ZIP con `manifest.json` e `index.js`.
- Corre en un iframe aislado y se comunica con el webmail por medio de `api`. Todas las llamadas son asíncronas.
- No tiene acceso directo a la red. Las imágenes solo pueden venir de `data:` o `blob:`.
- La interfaz se hace con React y los controles de `@plugin-host/ui`.
- Tres fallas en 60 segundos desactivan el plugin.

## 2. Componentes

| Componente | Lugar en Bulwark | Función |
|---|---|---|
| Interceptor | hooks `onBeforeEditDraft` y `onBeforeCompose` | Cambia el editor por la vista previa |
| Vista previa | `plugin-dialog` | Muestra el correo y las acciones |
| Acción en la lista | `message-row-actions` | Abre la vista previa a mano |
| Editor | `app-page` | Modos Visual y HTML en página completa |
| Núcleo MIME | `src/lib/`, sin interfaz | Lee el mensaje, resuelve `cid:` y prepara el envío |

El diálogo mide como máximo 640 px de alto. Por eso el editor va en una página propia.

## 3. Interceptar la apertura de un borrador

`onBeforeEditDraft` recibe el borrador, pero solo puede transformarlo: **no puede impedir que se abra el editor** y tiene 5 segundos. En el código de Bulwark (`components/mail/use-compose-entries.ts`), después de ese hook se ejecuta `onBeforeCompose`, que sí puede detener la apertura si devuelve `false`.

1. `onBeforeEditDraft` revisa si el borrador tiene diseño, anota su `id` y devuelve `undefined`.
2. `onBeforeCompose`, si hay un `id` anotado reciente y coinciden asunto y destinatarios, borra la anotación, abre la vista previa y devuelve `false`.
3. En cualquier otro caso, deja abrir el editor.

**Límites**

- El orden de los dos hooks sale del código, no de un contrato documentado. Una actualización podría cambiarlo.
- `hooks/use-saved-draft.ts`, que restaura un borrador después de recargar, ejecuta el primer hook, pero en ese archivo no aparece el segundo. Ahí se abriría el editor normal.
- **Alternativa si deja de funcionar:** la acción **Vista previa** en la lista de mensajes (RF-06), que no depende de estos hooks.

## 4. Leer y mostrar el mensaje

1. `api.email.getRaw(emailId)` entrega el mensaje original completo.
2. Un analizador MIME separa HTML, texto plano, imágenes y adjuntos. Se usa una biblioteca probada; no se escribe uno propio.
3. Las referencias `cid:` se cambian por `data:` **solo en la copia que se muestra**.
4. La copia se muestra en un iframe interno con `sandbox=""` y `srcdoc`, sin `allow-scripts` ni `allow-same-origin`, y con una CSP propia:
   `default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:`

Las imágenes remotas no cargan en la vista previa. RF-07 obliga a avisarlo, para que nadie crea que el correo está dañado.

*Por validar:* que la CSP del marco del plugin permita el iframe interno con `srcdoc`.

## 5. Enviar sin alterar

| | A. `api.jmap.sendRaw` | B. `onTransformOutgoingEmail` |
|---|---|---|
| Cómo funciona | Envía los bytes del mensaje original | Bulwark envía desde su editor y el plugin repone el HTML original |
| Fidelidad | Alta: conserva estructura y encabezados | Incierta: Bulwark reconstruye el mensaje |
| Nivel | **Privilegiado:** acceso completo al webmail | Normal, aislado |
| Instalación | Solo un administrador | Administrador o usuario |
| Abre el editor de Bulwark | No | Sí |

**Decisión: opción A.** Es la que cumple los criterios de aceptación 2 y 3. A cambio, el plugin corre en el mismo origen del webmail. La guía de Bulwark pide instalar así solo código auditado y reserva ese nivel para plugins de cifrado. Se aceptó con dos condiciones (ver [decisión D-1](03-plan-y-pruebas.md#5-decisiones)).

**Pasos de la opción A**

1. Leer de nuevo el original y comparar su huella con la que se mostró.
2. Tomar los destinatarios de Para, Cc y Cco, y pasarlos en `envelopeRecipients`.
3. Cambiar solo los encabezados: quitar `Bcc`, actualizar `Date` y asignar `Message-ID` si falta. El cuerpo no se toca, byte por byte.
4. Llamar a `sendRaw`, que también guarda la copia en Enviados.
5. Con el envío confirmado, mover el borrador a la papelera con `api.email.move`.

**Prueba (RF-17):** es el mismo proceso con el asunto y los destinatarios cambiados en la copia que se envía. `envelopeRecipients` lleva solo la dirección del usuario.

*Por validar:*
- Que `sendRaw` no modifique el cuerpo.
- Que respete los controles de envío del administrador. Si los omite, hay que documentarlo.
- Qué devuelve cuando no se sabe si el mensaje salió.
- Cómo obtener la identidad que corresponde al remitente del borrador.

## 6. Guardar borradores

`api.drafts.create` recibe HTML, pero la guía indica que Bulwark limpia el HTML que entregan los plugins. Eso puede alterar el diseño. La alternativa es `api.jmap.importRaw`, también del nivel privilegiado. Se decide en la fase 0 comparando ambos resultados.

Al guardar cambios se crea el borrador nuevo primero y solo después se retira el anterior.

## 7. Editor de dos modos

**El código HTML es la única fuente.** Los dos modos leen y modifican el mismo texto; no hay una segunda copia que sincronizar. Así se evita el problema que originó este proyecto: un editor que convierte el correo a su propio formato y lo devuelve distinto. Por eso no sirve un editor de texto enriquecido común, como Tiptap, que descarta lo que no reconoce.

**Modo HTML.** Un editor de código, por ejemplo CodeMirror 6, y la vista previa de la sección 4.

**Modo Visual**

1. Un analizador que conserva posiciones, por ejemplo parse5, relaciona cada elemento visible con su lugar en el código.
2. El correo se muestra en un iframe interno donde se puede escribir.
3. Cada edición se convierte en un cambio sobre ese fragmento del código. Lo demás no se toca (RF-45).
4. Los bloques nuevos salen de fragmentos probados, con tablas y estilos en línea.
5. El historial de deshacer guarda cambios del código, así que sirve para los dos modos.

**Seguridad del modo Visual.** A diferencia de la vista previa, este iframe necesita ejecutar el código de edición del plugin:

- Usa `sandbox="allow-scripts"`, sin `allow-same-origin`: queda aislado del plugin y del webmail.
- Una CSP con `nonce` permite solo el script del editor. Los del correo no se ejecutan.
- Se comunica por `postMessage`. El plugin valida cada mensaje y su origen.

*Por validar:* que Bulwark permita este iframe y que la edición por fragmentos funcione bien con tablas anidadas.

## 8. Permisos

| Permiso | Para qué | Entrega |
|---|---|---|
| `email:read` | Leer el borrador | P1 |
| `email:blob-read` | Leer el mensaje original y sus imágenes | P1 |
| `email:send` | Usar los hooks de apertura | P1 |
| `email:write` | Mover el borrador enviado a la papelera | P1 |
| `email:raw-send` | Enviar el original sin cambios | P1, opción A |
| `crypto:full` | Lo exige el nivel privilegiado. El plugin no usa sus funciones de cifrado | P1, opción A |
| `identity:read` | Elegir el remitente | P1 |
| `ui:message-list` | Acción **Vista previa** en la lista | P1 |
| `ui:app-page` | Página del editor | P2 |

No se piden `http:fetch`, `http:proxy` ni `httpOrigins`: el plugin no necesita la red. En el nivel privilegiado esto es una regla de nuestro código, no una barrera técnica.

## 9. Seguridad

- El HTML del correo se trata como contenido no confiable, incluso en borradores propios.
- Nunca se inserta en el documento del plugin. Solo se muestra en los iframes internos.
- Los enlaces de la vista previa no navegan. Su dirección se muestra como texto.
- No se guarda contenido de correos en `api.storage`, que queda sin cifrar en el navegador. Solo se guardan preferencias y las plantillas que el usuario cree, con un aviso de que no deben llevar datos sensibles.
- Ningún envío ocurre sin un clic y una confirmación del usuario.
- Dependencias mínimas, con versiones fijas en el lockfile.

## 10. Manifiesto inicial

```json
{
  "id": "html-composer",
  "name": "HTML Composer",
  "version": "0.1.0",
  "author": "Por definir",
  "type": "ui-extension",
  "tier": "privileged",
  "entrypoint": "index.js",
  "minAppVersion": "1.26.3",
  "permissions": [
    "email:read", "email:blob-read", "email:send", "email:write",
    "email:raw-send", "crypto:full", "identity:read", "ui:message-list"
  ],
  "settingsSchema": {
    "autoPreview": { "type": "boolean", "label": "settings.autoPreview", "default": true }
  }
}
```

## 11. Riesgos

| Riesgo | Respuesta |
|---|---|
| Una actualización de Bulwark cambia los hooks | Pruebas de extremo a extremo antes de actualizar y acción manual en la lista |
| El nivel privilegiado da acceso completo al webmail | Código pequeño, revisión antes de instalar y ninguna conexión externa |
| Doble envío o pérdida del borrador | Bloqueo del botón, borrador intacto hasta confirmar y mensaje claro en caso de duda |
| El modo visual altera partes del diseño | Código como única fuente, cambios por fragmento y pruebas de ida y vuelta |
| La vista previa difiere de Outlook o Gmail | Envío de prueba y aviso en la interfaz |
