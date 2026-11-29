# La vista previa del dictado ya no se encima con el texto del composer (`zotz-dictado-encimado`)

2026-11-29

- **Problema:** con texto en el composer del chat y el cursor en una línea vacía (después de Enter, o justo después de un chip), el texto gris del dictado se dibujaba desde la esquina de arriba del campo, encima de las líneas que ya estaban, desfasado y sin poderse leer.
- **Causa:** en una línea vacía el cursor de Tiptap cae entre elementos (`<p>` con su `<br>`) y un rango colapsado ahí no tiene caja; `editableCaret` caía entonces al respaldo "arriba a la izquierda del campo", que solo es correcto con el campo vacío.
- **Arreglo (`zotz-dictation-preview-geometry.ts`):** sin caja en el cursor se mide la hoja de al lado (el `<br>` de la línea vacía, el chip de antes) y la vista previa empieza ahí. El espacio inicial se decide con el texto del mismo párrafo, como la inserción real, así que una línea nueva no empieza con espacio.
- Verificado: fixture nueva `ZotzDictationLivePreview:composerWithText` con el editor real del chat (dos líneas y el cursor en la tercera, vacía), claro y oscuro, antes y después en [`capturas/dictado-encimado/`](../capturas/dictado-encimado/); las fixtures `textarea`, `editable` y `emptyComposer` siguen igual. **Sin probar:** la terminal (su ruta no cambió y no tiene fixture) y el flujo con micrófono real.
