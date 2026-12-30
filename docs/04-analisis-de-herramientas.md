# Análisis de herramientas

30-dic-2026

## Conclusión

Usar **Jodit** como editor: ya trae los modos Visual y HTML con un botón para cambiar. Evita construir un editor propio.

No se encontró un plugin de Bulwark para redactar HTML en el [directorio de extensiones](https://extensions.bulwarkmail.org/plugins) (41 plugins).

## Prueba

Se pasó un correo real con 8 tablas, 73 estilos en línea, un logo `cid:` y una regla `@media` por cada editor, sin modificarlo. Después se comparó el código y la imagen resultante a 800 px de ancho, en Chrome.

| Editor | Licencia | Tamaño (gzip) | Imagen resultante | Qué pasó con el código |
|---|---|---|---|---|
| **Jodit 4.22.5** | MIT | 261 KB | **Idéntica** (*) | Solo agregó `<tbody>` a las tablas |
| GrapesJS 0.23.9 | BSD-3 | 295 KB | Idéntica | Pasó los estilos en línea a un bloque `<style>`; 56 % más de código |
| TinyMCE 8.12.0 | Propia o GPL | 174 KB | Cambia | Quitó la cabecera y el `@media` |
| SunEditor 3.4.3 | MIT | 224 KB | Se daña | Perdió el logo, los fondos y parte de los estilos |
| Tiptap | MIT | 144 KB | Se daña | Perdió el logo, los fondos y 53 de 73 estilos |
| Quill | BSD-3 | 59 KB | Se daña | Perdió el logo y los fondos |

(*) Entregándole solo el contenido de `<body>` y conservando aparte la cabecera. Con el documento completo, Jodit también lo altera. TinyMCE no se probó de esa forma.

Otras pruebas con Jodit, dentro de un iframe `sandbox="allow-scripts"`:

- Cambiar una palabra en modo visual modificó solo esa palabra.
- Cambiar de modo no alteró el código.
- Escribir desde cero produjo HTML limpio: `<p>Hola equipo</p>`.
- Su opción `iframe: true` falla en el marco aislado. Hay que usarlo sin ella.
- **Ejecutó un `onerror` del correo.** Hay que limpiar el HTML antes de abrirlo en modo visual.

## Constructores por bloques, descartados

| Herramienta | Licencia | Motivo |
|---|---|---|
| EmailBuilder.js | MIT | Guarda en su propio JSON. La importación de HTML es una petición abierta |
| Easy Email | MIT | Se basa en MJML y exige React 18 y varias dependencias |
| Templatical | MIT | Importa HTML, pero lo convierte a su formato. Usa Vue y pesa 15,7 MB sin comprimir |
| Mosaico | GPL-3.0 | Trabaja sobre plantillas propias |
| Unlayer | Componente MIT | El editor se carga desde los servidores del proveedor |

Esta tabla sale de su documentación y sus paquetes; no se ejecutaron.

## Piezas propuestas

| Pieza | Función | Licencia |
|---|---|---|
| Jodit | Modos Visual y HTML | MIT |
| DOMPurify | Quitar scripts antes de mostrar el correo | Apache-2.0 o MPL-2.0 |
| postal-mime | Leer borradores: HTML, texto e imágenes | MIT-0 |
| html-to-text | Generar la versión en texto plano | MIT |
| CodeMirror 6 (opcional) | Resaltado de sintaxis en el modo HTML | MIT |
| Mailpit | Recibir los correos de prueba en local | MIT |

Jodit y CodeMirror suman unos 540 KB comprimidos. El límite del ZIP de un plugin es 5 MB.

## Licencias

Requisito: código abierto en todos los componentes (RNF-10). Se revisó la licencia declarada por los 40 paquetes que se instalan con los propuestos:

| Licencia | Paquetes |
|---|---|
| MIT | 32 |
| BSD-2-Clause | 5 |
| BSD-3-Clause | 1 |
| MIT-0 | 1 |
| Apache-2.0 o MPL-2.0, a elección (DOMPurify) | 1 |

- Todas permiten uso comercial y modificación. Hay que conservar los avisos de copyright en el plugin.
- El código fuente de Jodit está publicado completo en TypeScript, así que se puede adaptar. Existe una edición comercial, Jodit PRO, que no se usa.
- Para personalizar, primero se usan sus opciones y extensiones. Modificar su código obliga a mantener una copia propia.
- TinyMCE se descarta también por licencia: GPL o comercial.

## Por validar en la fase 0

- Jodit dentro de Bulwark, con su CSP real.
- Botones y columnas: Jodit edita los existentes, pero no trae bloques aptos para correo. Se agregan como botones propios de su barra.
- Pegado desde Word y Google Docs.
- Publicar en el directorio exige código sin minificar.
