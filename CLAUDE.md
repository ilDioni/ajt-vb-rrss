# Stories AJT — notas para Claude

Responde en castellano, con lenguaje sencillo: el usuario no es programador.

App web (PWA) para hacer stories y stickers de Instagram con la identidad de AJT (Asamblea de la Juventud
Trabajadora) sin Photoshop. Solo AJT: CJS y OES se quitaron a propósito (2026-11-17), no volver a añadirlos.
Repo ilDioni/ajt-vb-rrss, rama main; si GitHub Pages está activado se sirve en
https://ildioni.github.io/ajt-vb-rrss/. Actualizar = commit + `git push` **solo cuando el usuario lo pida**.

- Repo original (multimarca): 00REDES/stories-rrss (antes CJSocialista00, GitHub redirige), remoto `upstream`.
  Sus novedades se traen a mano, adaptándolas (NO merge: allí siguen CJS, OES y Comunidad). Último commit
  revisado: `6390483` (2026-11-30). Traído hasta ahora: sombra, degradados/«Fondos», margen de stickers,
  campaña «Ni un paso atrás», auto-actualización y Comunidad en modo solo consulta (sin nada de subida). Para ver lo nuevo:
  `git fetch upstream && git log --oneline 6390483..upstream/main`.
- Probar en local: `python devserver.py` (puerto 5500, también desde el móvil por la IP de la red).
- Archivos clave: `src/main.js`, `src/engine/stageRenderer.js`, `src/engine/fontSets.js` (tipografías y
  paleta de AJT), `src/templates/` (plantillas, ubicación, logo AJT), `src/ui/` (interfaz).
- Colores (manual de AJT): rojo #ff002c, crema #f3f3e8, negro #000000, blanco #ffffff.
- En los stickers de ubicación NO hay color libre: solo los colores de AJT. La chincheta puede ir del color del
  texto (por defecto) o de uno propio (`pinColor` en la capa del pin; `cmpPinColor` en «Imagen + stickers»).
- Ubicación por defecto en stickers, foto y logo editable: Villalba.
- Plantilla Artículo: logo de Villalba (`assets/logos/villalba`, `src/templates/villalbaLogo.js`) siempre
  abajo y centrado, fijo (sin mover, borrar, ocultar ni quitar del PNG). Versión alargada según el fondo:
  blanco/crema → original negro; rojo → negro o blanco; negro → original blanco o blanco. Los PNG se usan
  tal cual, con su margen transparente a la izquierda: NO recortarlo (lo pidió el usuario).
- Plantilla Diario Socialista (`builtins.js`): foto de fondo fija + cabecera blanca/negra (`choices` en la
  capa) + imagen del titular (slot `dsHeadline`: al subirla toma su proporción y la guía `dsLink` del enlace
  se recoloca debajo, en `main.js`).
- Hueco del enlace en Artículo y Diario Socialista: texto «↗ Enlace de Instagram» que SÍ sale en el PNG
  (en el Diario Socialista, 100 px por debajo del titular: `DS_LINK_GAP`).
- Repost «Título arriba - Post en el medio - Texto abajo»: logo de Villalba compacto (apilado) abajo a la
  izquierda, versión a elegir entre las 4 (`villalbaFree`), capa normal (se mueve y se borra).
- Menú (`src/ui/home.js`): Plantillas → Reposts / Artículos / Imágenes; Textos → Título / Texto;
  Stickers → Ubicación / Fechas / Logo AJT / Temáticos (Huelga General 11N, Ni un paso atrás); Fondos.
  Los stickers de «Ni un paso atrás» van en sus colores de campaña (dos colores, sin recolorear); también
  salen en Temáticos de «Imagen + stickers».
- Pastilla de fondo (capa `pill`, oculta = «Sin fondo»; blanco, negro, rojo o crema) en los stickers de
  título, texto, fechas, ubicación y foto con ubicación. Esquinas a elegir en todas (`roundness` 0–1,
  slider «Esquinas» en %). En título/fecha/ubicación el margen va en proporción a la letra (`PILL_PAD` en
  `locationGenerator.js`) y el lienzo crece con ella (`regenerateQuick` en `main.js`). El sticker de Fechas
  es el de título con `keepCase` (respeta minúsculas).
- Logo editable de AJT: «Sin fondo» por defecto (PNG transparente) o «Pastilla» del color de fondo de la
  combinación elegida (`ajtPill`, `ajtRound` en `ajtLogo.js`).
- Marcas dentro del texto (`src/engine/richText.js`, `parseRich`): `**negrita**`, color `[rojo]…[/rojo]`
  (blanco, negro, rojo, crema) y letra `[thunder]…[/thunder]` (roman, bold, thunder, black, playground; el
  `tag` de cada corte en `fontSets.js`). Se combinan y anidan; sin distinguir mayúsculas (el título las pasa
  a mayúsculas). Valen en textos, títulos, fechas, ubicación y títulos de plantillas: con marcas se dibujan
  por "runs" (cada trozo con su familia, peso y color, alineados por la línea base). En el panel (textos y
  también ubicación/foto con ubicación, `appendSelectionTools` en `propsPanel.js`): botones «Color de la
  selección», «Letra de la selección» y «Quitar formato (selección)». Si la familia no tiene
  un corte más grueso (Thunder, Black Condensed, PP Playground o ya en Bold) la negrita se simula con un
  trazo fino del mismo color.
- Logo de la pantalla de inicio: AJT Villalba compacto, original blanco.
- Foto de fondo del Diario Socialista: «Brillo» (campo `darken` de la capa = capa negra encima con
  opacidad); el control sale en las capas de imagen que traen `darken`. Encuadre movible (`pannable`): la caja
  queda fija y al arrastrar se mueve la foto dentro (`panX`/`panY` 0–1, `bindPan` en `stageRenderer.js`), con
  «Zoom» (`zoom` ≥ 1) y «Centrar foto» en el panel. Ojo al probar: los eventos de ratón simulados dentro de la
  página no arrastran en Konva; hay que usar eventos reales (Input.dispatchMouseEvent de Chrome DevTools).
- La medida de la tinta de los rótulos (`measureInkRatios`) y de la pastilla (`inkBounds`) lee píxeles del
  lienzo. Algunos navegadores/extensiones contra el rastreo alteran esa lectura (ruido o todo opaco): por
  eso hay umbral alto y plan B con métricas de texto. Síntoma si falla: ubicación/título con la letra 2,6
  veces más pequeña y desplazada hacia abajo.
- Comunidad SOLO CONSULTA (2026-12-02): la app usa lo que suben los comités desde la app original, pero aquí
  NO se puede subir nada (ni stickers, ni fondos, ni textos): no añadir formularios ni funciones de subida (lo
  pidió el usuario). `src/lib/community.js` (solo lectura del Supabase compartido APP STORIES, clave `anon`
  pública) y `src/ui/communityPanel.js`. Stickers: por defecto los de AJT y los sin marca (`brand` null), botón
  «Mostrar todos» para los de otros comités; filtros por campaña (etiqueta `campana:<clave>`, `CAMPAIGNS`) y
  etiqueta. Cada campaña de Temáticos tiene «Stickers de la comunidad» (todas las marcas). Fondos (`type`
  fondo): se descargan tal cual (`noPad`, sin recolorear). Textos guardados: se abren como sticker de cuerpo.
  Se abren con `openCommunitySticker`/`openCommunityText` en `main.js` (galería `community` en `gallery.js`).
- Calidad de exportación (revisado 2026-12-02): con el mismo navegador y la misma marca, este repo exporta
  igual que el original (texto idéntico píxel a píxel; título, story y ubicación iguales en tamaño y nitidez).
  Si se ve peor calidad, sospechar del navegador: `src/lib/canvasCheck.js` detecta cuándo altera los píxeles
  (protección contra el rastreo) y el inicio muestra un aviso (`.home-warning`).
- Sombra difusa opcional (textos, logos y stickers): `src/engine/shadow.js` y `src/ui/shadowControls.js`. En los
  stickers rápidos el lienzo crece para que no se corte (`applyShadowMargin` en `main.js`). La pastilla existe
  siempre (oculta = sin fondo): la sombra se guarda en pastilla, texto y pin a la vez y se dibuja en la pastilla
  si se ve, o en el texto/pin si no (`coveredByPill` en `stageRenderer.js`).
- Pantalla «Fondos» → «Degradado de legibilidad» (negro → transparente, PNG 1080×1920): `src/engine/gradient.js`,
  `src/templates/gradient.js`, `src/ui/gradientPanel.js`.
- Todos los stickers se descargan con un 6 % de margen transparente y centrados en un cuadrado (`src/lib/pad.js`;
  Instagram pintaba de blanco la transparencia en algunos móviles). El fondo vertical opaco lleva `noPad`.
  **Regla fija:** todo sticker nuevo (galería, campaña o logo) se descarga con ese margen: en `GALLERIES` NO se
  pone `noPad` (solo para piezas opacas) y los PNG se guardan recortados al dibujo en `assets/stickers/<galería>/`.
- Actualización automática: GitHub Pages pone 10 min de caché; `sw.js` pide siempre con `cache:'no-cache'`, se
  registra con `updateViaCache:'none'` (`index.html`), busca versión nueva al volver a primer plano y recarga
  las pestañas al activarse una versión nueva. Para forzar que todos se actualicen: subir el número de
  `CACHE_NAME` en `sw.js` (ahora `stories-ajt-v2`).
- Interfaz sencilla: paneles únicos, sin controles redundantes, sin emojis ni degradados («plana de taller»).
- Si dice que va lento: comprobar primero que se reinició el servidor y se recargó la página.
