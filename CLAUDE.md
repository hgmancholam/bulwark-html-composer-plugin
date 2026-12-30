# CLAUDE.md

Plugin de Bulwark Webmail para ver, redactar y enviar correos HTML sin que se altere su diseño. Lee `docs/` antes de escribir código: ahí están los requisitos, el diseño y el plan. Empieza por `docs/05-entorno-y-referencias.md` para montar el entorno.

**Estado:** solo documentación. Sigue la fase 0 (`docs/03-plan-y-pruebas.md`).

## Componentes obligatorios

- **Jodit** (`jodit`, MIT) es el editor, para los modos Visual y HTML. No uses otro editor, no construyas uno propio y no uses Jodit PRO.
  - No actives `iframe: true`: falla en el marco aislado de los plugins.
  - Entrégale solo el contenido de `<body>`. Guarda aparte `<!doctype>`, `<head>` y la etiqueta `<body>`, y únelos al guardar o enviar.
  - Si no hubo ediciones, guarda o envía el HTML original.
- **DOMPurify** (`dompurify`) limpia todo HTML antes de que llegue a Jodit en modo Visual: borradores, archivos importados, contenido pegado y cambios hechos en modo HTML. Sin excepciones: en las pruebas, Jodit ejecutó un `onerror` incluido en un correo.
  - Si quita algo, avisa al usuario.
  - Debe conservar los estilos, las tablas y las imágenes `cid:`.

## Reglas

- Solo dependencias de código abierto con licencia aprobada por la OSI que permita uso comercial y modificación. Revisa también las dependencias indirectas.
- Personaliza Jodit con sus opciones y extensiones. No modifiques su código sin autorización.
- Sin plantillas (decisión D-7).
- El repositorio es público: no incluyas datos reales de clientes, correos, dominios, servidores ni credenciales. Las pruebas usan datos ficticios.
- No instales el plugin en un servidor real sin autorización.
- Todo cambio en la limpieza, el editor o el envío lleva su prueba.
