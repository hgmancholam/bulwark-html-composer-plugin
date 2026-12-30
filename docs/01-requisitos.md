# Requisitos

Versión 0.1 · 30-dic-2026

## 1. Objetivo

Que el usuario vea el correo que va a enviar y que se envíe exactamente ese correo.

## 2. Usuario y casos de uso

El usuario escribe correos comerciales con diseño: logo, tablas, botones y colores. Los borradores pueden venir de un programa externo por IMAP o crearse en el plugin.

| Caso | Descripción |
|---|---|
| CU-1 | Revisar un borrador con diseño que dejó otro programa y enviarlo sin cambios |
| CU-2 | Enviarse una prueba antes de mandarlo al destinatario |
| CU-3 | Corregir un texto o un enlace del HTML y ver el resultado al instante |
| CU-4 | Crear un correo nuevo a partir de un archivo `.html` |
| CU-5 | Seguir escribiendo correos normales en el editor de Bulwark, sin interrupciones |

## 3. Fuera de alcance

- Editor visual de arrastrar y soltar.
- Envíos masivos, listas de contactos y campañas.
- Estadísticas de apertura o de clics.
- Simular con exactitud Outlook, Gmail u otros programas.
- Generar contenido con IA.
- Firmar o cifrar mensajes (S/MIME, PGP).

## 4. Flujos

### 4.1 Abrir un borrador con diseño

1. El usuario abre un borrador.
2. El plugin decide si tiene diseño (RF-02). Si no lo tiene, se abre el editor de Bulwark como siempre.
3. Si lo tiene, aparece la vista previa en lugar del editor.
4. El usuario elige una acción:
   - **Enviar tal cual**
   - **Enviarme una prueba**
   - **Editar HTML**
   - **Abrir en el editor normal**, con el aviso de que el diseño se puede dañar
   - **Cerrar**, sin cambiar nada

### 4.2 Enviar tal cual

1. El usuario pulsa **Enviar tal cual**.
2. El plugin vuelve a leer el borrador. Si cambió desde que se mostró, actualiza la vista previa y no envía.
3. Muestra una confirmación con remitente, destinatarios (Para, Cc y Cco) y asunto.
4. El usuario confirma y el mensaje se envía.
5. El mensaje queda en Enviados y el borrador pasa a la papelera.

### 4.3 Crear o editar

1. El usuario abre la página **HTML Composer** o pulsa **Editar HTML**.
2. Completa remitente, destinatarios y asunto. Escribe, pega o importa el HTML.
3. La vista previa se actualiza mientras escribe.
4. Guarda el borrador, se envía una prueba o lo envía.

## 5. Requisitos funcionales

Prioridad: **P1** primera entrega, **P2** segunda, **P3** después.

### Vista previa

| ID | Requisito | Prioridad |
|---|---|---|
| RF-01 | Mostrar el HTML guardado, sin pasarlo por el editor de Bulwark | P1 |
| RF-02 | Detectar los borradores con diseño: tablas de maquetación, bloque `<style>`, imágenes `cid:` o fondos de color. La regla debe poder probarse por separado | P1 |
| RF-03 | Mostrar las imágenes incrustadas (`cid:`) en su lugar | P1 |
| RF-04 | Alternar entre ancho de computador y de celular (360 px) | P1 |
| RF-05 | Mostrar remitente, destinatarios, asunto y adjuntos | P1 |
| RF-06 | Abrir la vista previa también desde el menú del mensaje en la lista | P1 |
| RF-07 | Avisar si hay imágenes `cid:` sin su archivo, imágenes remotas que la vista previa no puede cargar o variables sin reemplazar, como `{{nombre}}` | P1 |
| RF-08 | Mostrar la versión en texto plano del mensaje | P2 |

### Envío

| ID | Requisito | Prioridad |
|---|---|---|
| RF-10 | Enviar el mensaje original completo: HTML, texto plano, imágenes, adjuntos y encabezados como `List-Unsubscribe` | P1 |
| RF-11 | Pedir confirmación con remitente, destinatarios y asunto antes de cada envío | P1 |
| RF-12 | Entregar a los destinatarios en Cco sin revelar sus direcciones en el mensaje | P1 |
| RF-13 | Actualizar la fecha del mensaje al momento del envío | P1 |
| RF-14 | Bloquear el doble envío: un clic repetido no manda dos correos | P1 |
| RF-15 | Si el envío falla, conservar el borrador y explicar la causa. Si no se sabe si salió, decirlo y pedir que se revise Enviados antes de reintentar | P1 |
| RF-16 | Guardar copia en Enviados y mover el borrador a la papelera, solo después de un envío confirmado | P1 |
| RF-17 | Enviar una prueba solo a la dirección del propio usuario, con `[PRUEBA]` en el asunto y sin Cc ni Cco. El borrador no cambia | P1 |

### Editor HTML

| ID | Requisito | Prioridad |
|---|---|---|
| RF-20 | Editar el código con resaltado de sintaxis y vista previa al lado. En celular, en dos pestañas | P2 |
| RF-21 | Importar un archivo `.html` o pegar el código | P2 |
| RF-22 | Insertar imágenes desde el computador como `cid:` | P2 |
| RF-23 | Guardar el borrador sin alterar el HTML escrito | P2 |
| RF-24 | Generar la versión en texto plano y permitir corregirla | P2 |
| RF-25 | Avisar antes de cerrar con cambios sin guardar | P2 |
| RF-26 | Guardar plantillas propias y crear correos a partir de ellas | P3 |
| RF-27 | Revisar compatibilidad: CSS poco admitido, imágenes sin texto alternativo y mensajes de más de 100 KB de HTML, que Gmail puede recortar | P3 |

### Configuración

| ID | Requisito | Prioridad |
|---|---|---|
| RF-30 | Activar o desactivar la apertura automática de la vista previa | P1 |
| RF-31 | Interfaz en español y en inglés, según el idioma del webmail | P1 |

## 6. Requisitos no funcionales

| ID | Requisito |
|---|---|
| RNF-01 | **Privacidad:** ningún contenido sale hacia servicios externos. Sin telemetría |
| RNF-02 | **Seguridad:** el HTML del correo nunca ejecuta scripts, envía formularios ni accede al webmail |
| RNF-03 | **Permisos:** solo los necesarios, cada uno justificado en el diseño técnico |
| RNF-04 | **Tolerancia a fallas:** si el plugin falla, el webmail sigue funcionando. Nunca se envía por error |
| RNF-05 | **Rapidez:** la vista previa de un mensaje de 1 MB aparece en menos de 2 segundos con buena conexión |
| RNF-06 | **Tamaño:** admite mensajes de hasta 25 MB, el límite de lectura de la API |
| RNF-07 | **Accesibilidad:** uso completo con teclado, foco visible y textos para lectores de pantalla |
| RNF-08 | **Apariencia:** usa los controles de Bulwark y respeta sus temas claro y oscuro. El correo se muestra siempre con sus propios colores |
| RNF-09 | **Compatibilidad:** Bulwark 1.26.3 o posterior, en las versiones actuales de Chrome, Firefox y Safari |

## 7. Criterios de aceptación de la primera entrega

1. Un borrador con logo `cid:`, tablas y botones abre en la vista previa y se ve igual que en modo lectura.
2. **Enviar tal cual** entrega el mismo HTML, el mismo texto plano y las mismas imágenes: sus huellas SHA-256 coinciden con las del borrador.
3. `List-Unsubscribe` llega sin cambios y las direcciones en Cco no aparecen en el mensaje recibido.
4. Dos clics seguidos en **Enviar tal cual** producen un solo correo.
5. Al cortar la conexión durante el envío, el borrador se conserva y el mensaje de error no afirma que el correo salió.
6. La prueba llega solo al usuario y el borrador queda idéntico.
7. Un borrador de texto simple abre en el editor de Bulwark, sin pasos adicionales.
8. Un correo con `<script>`, `onerror` y un formulario no ejecuta ni envía nada en la vista previa.
9. Con el plugin desactivado, Bulwark se comporta como antes.
