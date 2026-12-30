# Plan y pruebas

Versión 0.2 · 30-dic-2026

## 1. Fases

### Fase 0. Validación técnica

Un plugin mínimo, en un entorno local, responde estas preguntas antes de construir:

- [ ] ¿`onBeforeCompose` detiene la apertura de un borrador después de `onBeforeEditDraft`?
- [ ] ¿El iframe interno muestra el HTML con imágenes `data:` y bloquea scripts?
- [ ] ¿`sendRaw` conserva el cuerpo byte por byte?
- [ ] ¿`sendRaw` respeta los controles de envío del administrador?
- [ ] ¿`drafts.create` altera el HTML? ¿`importRaw` lo conserva?
- [ ] ¿El iframe del modo visual permite escribir y bloquea los scripts del correo?
- [ ] ¿Jodit funciona dentro de Bulwark y conserva los correos de ejemplo?
- [ ] ¿Cuál es la identidad correcta para el remitente del borrador?

**Resultado:** diseño técnico corregido con lo observado y decisión sobre el envío.

### Fase 1. Ver y enviar

Requisitos P1. Termina cuando se cumplen los nueve [criterios de aceptación](01-requisitos.md#7-criterios-de-aceptación-de-la-primera-entrega).

### Fase 2. Editor de dos modos

Requisitos P2, en este orden:

1. **2a. Modo HTML:** código con vista previa, importar, imágenes, guardar, probar y enviar.
2. **2b. Modo Visual:** escribir, dar formato, bloques y paneles de edición.

Termina cuando se cumplen los siete [criterios de aceptación del editor](01-requisitos.md#8-criterios-de-aceptación-del-editor).

### Fase 3. Mejoras

Requisitos P3: revisión de compatibilidad y ubicación en el código del elemento seleccionado.

## 2. Estructura del repositorio

```
manifest.json
package.json
src/
  index.js        hooks, acciones y activación
  lib/            detección, MIME y envío; sin interfaz
  ui/             vista previa y editor
test/
  fixtures/       correos de ejemplo, con datos ficticios
e2e/
docs/
```

La compilación usa esbuild, igual que `plugin-template` de Bulwark.

## 3. Pruebas

**Unitarias (Vitest)**

- Detección de diseño, con ejemplos positivos y negativos.
- Resolución de `cid:`, incluidos los que no tienen archivo.
- Cambio de encabezados: el cuerpo no varía, `Bcc` desaparece y los demás encabezados se conservan.
- Doble clic y fallas de envío.
- Ida y vuelta entre modos: sin ediciones, el código queda idéntico con todos los correos de ejemplo.
- Edición visual: solo cambia el texto editado y la imagen resultante coincide.

**De extremo a extremo (Playwright)**, contra Bulwark y Stalwart en Docker:

- Los nueve criterios de la primera entrega y los siete del editor.
- Comparación de huellas entre el borrador y el mensaje recibido.

**Correos de ejemplo**

| Archivo | Contenido |
|---|---|
| `design-cid.eml` | Tablas, botones, logo `cid:` y texto plano |
| `plain-text.eml` | Solo texto |
| `simple-html.eml` | Negritas y enlaces, sin diseño |
| `missing-cid.eml` | Una imagen `cid:` sin archivo |
| `bcc-unsubscribe.eml` | Cco y `List-Unsubscribe` |
| `nested-tables.eml` | Tablas anidadas, comentarios condicionales de Outlook y `<style>` |
| `hostile.eml` | Scripts, `onerror`, formulario e iframe |
| `utf8.eml` | Tildes, eñes y emojis en asunto y cuerpo |

Las pruebas usan solo cuentas locales y direcciones `example.com`. Nunca envían a direcciones reales.

**Revisión manual:** enviar la prueba a cuentas propias y verla en Gmail, Outlook y un celular.

## 4. Instalación

1. Probar el ZIP en un entorno local.
2. Respaldar los datos de Bulwark.
3. Activar los plugins en la consola de administración, donde vienen apagados.
4. Subir el ZIP y revisar los permisos.
5. Activarlo para un solo usuario y enviarse una prueba.

**Para volver atrás:** desactivar el plugin en la consola. Los borradores y los mensajes no dependen de él.

**Actualizaciones de Bulwark:** si el servidor se actualiza de forma automática, hay que ejecutar antes las pruebas de extremo a extremo o fijar la versión de Bulwark.

## 5. Decisiones

### Tomadas

| # | Decisión | Fecha |
|---|---|---|
| D-8 | Editor: Jodit (MIT), con DOMPurify como limpieza obligatoria | 30-dic-2026 |
| D-9 | Solo componentes de código abierto, que se puedan personalizar | 30-dic-2026 |
| D-7 | Sin plantillas: basta con poder armar un correo HTML | 30-dic-2026 |
| D-6 | El editor tiene dos modos, Visual (WYSIWYG) y HTML, sobre el mismo correo | 30-dic-2026 |
| D-1 | Se acepta el nivel privilegiado para enviar el original sin cambios, con dos condiciones: que la fase 0 confirme que el correo sale idéntico y que se revise el código antes de instalarlo | 30-dic-2026 |

### Pendientes

| # | Decisión | Propuesta |
|---|---|---|
| D-2 | ¿La vista previa se abre sola o solo desde el menú? | Sola, con opción para desactivarla |
| D-3 | Licencia del repositorio | AGPL-3.0 si se reutiliza código de `bulwarkmail/plugins`, que usa esa licencia |
| D-4 | ¿Se publica en el directorio de extensiones de Bulwark? | Decidir después de la fase 1 |
| D-5 | Autor que aparece en el manifiesto | Por definir |
