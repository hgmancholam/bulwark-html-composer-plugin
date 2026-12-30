# HTML Composer para Bulwark

Plugin para [Bulwark Webmail](https://github.com/bulwarkmail/webmail) que permite crear, previsualizar y enviar correos HTML con diseño sin que el editor del webmail los altere.

**Estado:** especificación. Todavía no hay código.

## El problema

El editor de Bulwark es de texto enriquecido (Tiptap). Funciona para correos normales, pero al abrir un borrador con diseño rehace el HTML: centra textos, convierte botones en barras, agrega bordes a las tablas y muestra el logo incrustado como adjunto. Si el usuario pulsa **Enviar** desde ahí, puede salir la versión deformada.

El mismo mensaje se ve bien en modo lectura. El problema está en el editor, no en el correo.

## La solución

1. **Vista previa fiel** del borrador, en ancho de computador y de celular.
2. **Enviar tal cual:** sale el mensaje guardado, sin pasar por el editor.
3. **Editor con dos modos** sobre el mismo correo: **Visual** (WYSIWYG), para escribir y dar formato sin ver código, y **HTML**, con el código a un lado y el resultado al otro.

## Documentación

| Documento | Contenido |
|---|---|
| [Requisitos](docs/01-requisitos.md) | Alcance, flujos, requisitos y criterios de aceptación |
| [Diseño técnico](docs/02-diseno-tecnico.md) | API de Bulwark, permisos, envío, seguridad y riesgos |
| [Análisis de herramientas](docs/04-analisis-de-herramientas.md) | Editores existentes, prueba comparativa y selección |
| [Plan y pruebas](docs/03-plan-y-pruebas.md) | Fases, pruebas, instalación y decisiones pendientes |
| [Entorno y referencias](docs/05-entorno-y-referencias.md) | Cómo montar las pruebas, límites de la API y por dónde empezar |
