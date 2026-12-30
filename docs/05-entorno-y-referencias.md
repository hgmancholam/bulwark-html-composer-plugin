# Entorno de pruebas y referencias

30-dic-2026. Lo aprendido al revisar los repositorios oficiales. **La fase 0 no se ha hecho:** no hay código ni pruebas del plugin dentro de Bulwark.

## Fuentes

| Fuente | Para qué |
|---|---|
| [`bulwarkmail/plugins`](https://github.com/bulwarkmail/plugins), `WRITING_PLUGINS.md` | Guía de la API: permisos, hooks, slots y límites |
| `bulwarkmail/plugins`, `plugin-template/` | Punto de partida de un plugin |
| `bulwarkmail/plugins`, `smime/` | Ejemplo de plugin privilegiado que pide `email:raw-send` |
| `bulwarkmail/plugins`, `test-utils/fake-api.mjs` | API simulada para pruebas unitarias |
| `bulwarkmail/plugins`, `e2e/helpers.mjs` | Instalar el plugin, iniciar sesión y esperar su carga, con Playwright |
| [`bulwarkmail/webmail`](https://github.com/bulwarkmail/webmail), etiqueta `1.26.3` | Código del webmail |
| [Jodit](https://github.com/xdan/jodit) y [DOMPurify](https://github.com/cure53/DOMPurify) | Componentes obligatorios (RNF-11 y RNF-12) |

Archivos del webmail que conviene leer: `components/mail/use-compose-entries.ts`, `hooks/use-saved-draft.ts`, `lib/plugin-sandbox/` y `proxy.ts`, que define la CSP de los marcos.

`bulwarkmail/plugins` usa AGPL-3.0. Copiar su código influye en la licencia de este repositorio (decisión D-3). Usarlo como herramienta de pruebas, sin copiarlo aquí, evita esa duda.

## Montar el entorno local

Requiere Docker con Compose v2, Node y Python 3. Las copias de esos repositorios van fuera de este, o en una carpeta ignorada por git.

**Servidor de correo.** `bulwarkmail/plugins/test-env` trae Stalwart con las cuentas ficticias `alice`, `bob` y `carol`, del dominio `example.org`. Su `README.md` indica la contraseña de prueba.

- Basta el servicio `stalwart`. `up.sh` levanta también Nextcloud, Paperless y otros que aquí no se usan.
- Usa Stalwart 1.3.0. Para probar con 1.4.0, define `STALWART_IMAGE=stalwartlabs/stalwart:v1.4.0` y `STALWART_TAG=1.4.0`.
- Publica los puertos en todas las interfaces. Este archivo los limita al equipo local:

```yaml
# local.override.yml
services:
  stalwart:
    ports: !override
      - "127.0.0.1:18025:8080"
      - "127.0.0.1:11587:587"
```

```bash
cd test-env
bash stalwart/prepare-stalwart-cli.sh
STALWART_IMAGE=stalwartlabs/stalwart:v1.4.0 STALWART_TAG=1.4.0 \
  docker compose -f docker-compose.yml -f local.override.yml up -d --build --wait stalwart
```

*Estado:* la imagen con 1.4.0 se construyó. No se comprobó que el servidor arranque ni que cree las cuentas.

**Webmail.** Imagen `ghcr.io/bulwarkmail/webmail:1.26.3`. Se configura con `JMAP_SERVER_URL`, que debe funcionar desde el contenedor y desde el navegador. Las pruebas oficiales lo buscan en `http://localhost:3100` y usan `BULWARK_URL` y `BULWARK_ADMIN_PASSWORD`. *Estado:* sin probar.

El inicio de sesión del administrador admite 5 intentos cada 15 minutos, incluidos los correctos. Las pruebas deben reutilizar la sesión.

## Límites de la API

| Elemento | Límite |
|---|---|
| ZIP del plugin | 5 MB y 200 archivos |
| `api.email.getRaw` | 25 MB |
| `api.drafts.create` | 512 KB de cuerpo, con HTML limpiado por Bulwark; 10 por minuto |
| `api.ui.setPages` | 3 páginas por plugin |
| Nivel privilegiado | Solo si lo instala un administrador |

- `api.ui.openPage` abre la página del editor. Cerrarla desde el plugin no es posible todavía: `closePage` es una [petición abierta](https://github.com/bulwarkmail/webmail/issues/2641).
- Solo en el nivel privilegiado funcionan `sendRaw`, `submitRaw`, `importRaw` y `fetchBlob`.

## Repetir la prueba de Jodit

1. Tomar un correo ficticio con tablas anidadas, estilos en línea, `@media` y un logo `cid:`.
2. Separar la cabecera y entregar a Jodit solo el contenido de `<body>`, con las imágenes `cid:` cambiadas por `data:`.
3. Cambiar a modo HTML y volver a Visual.
4. Unir la cabecera, restaurar las referencias `cid:` y comparar una captura con la del original. Hay que esperar fuentes e imágenes antes de cada captura; si no, aparecen diferencias falsas.

Opciones usadas:

```js
Jodit.make('#editor', {
  iframe: false,
  beautifyHTML: false,
  sourceEditor: 'area',
  enter: 'p',
  disablePlugins: ['clean-html', 'add-new-line', 'wrap-nodes'],
  cleanHTML: false,
});
```

Con `clean-html` desactivado, Jodit no limpia nada: DOMPurify es indispensable. La combinación de los dos todavía no se ha probado.

## Por dónde empezar

1. Leer `CLAUDE.md` y los documentos en orden.
2. Montar el entorno y confirmar que arranca.
3. Responder las preguntas de la [fase 0](03-plan-y-pruebas.md#fase-0-validación-técnica) con un plugin mínimo.
4. Corregir el diseño técnico con lo observado, antes de la fase 1.
