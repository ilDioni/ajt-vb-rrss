import { fetchCommunityStickers, fetchCommunityTexts, fetchCommunityBackgrounds, fetchTags, publicImageUrl, CAMPAIGNS, campaignTag } from '../lib/community.js';
import { recolorThumb } from '../lib/recolor.js';
import { brandColors } from '../engine/fontSets.js';

// Sección «Comunidad», solo para consultar y usar lo que suben los comités
// desde la app original: aquí no hay formularios de subida.

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function menuRow({ title, hint }, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'menu-row leaf';
  b.innerHTML = '<span class="menu-ic"></span><span class="menu-text"><strong></strong><small></small></span><span class="menu-go"></span>';
  b.querySelector('strong').textContent = title;
  b.querySelector('small').textContent = hint;
  b.addEventListener('click', onClick);
  return b;
}

function formatDate(iso) {
  try { return new Date(iso).toLocaleDateString('es-ES'); } catch { return ''; }
}

function loading(container) {
  container.innerHTML = '';
  container.appendChild(el('p', 'hint', 'Cargando…'));
}
function loadError(container) {
  container.innerHTML = '';
  container.appendChild(el('p', 'hint', 'No se ha podido cargar la lista. Comprueba tu conexión.'));
}

// Rejilla de miniaturas (stickers o fondos); recolor: la miniatura se ve en
// el blanco de la marca, como saldrá al recolorearla
function grid(items, { onPick, recolor, fallbackName }) {
  const g = el('div', 'gallery-grid');
  items.forEach((item) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gallery-item';
    const img = document.createElement('img');
    const src = publicImageUrl(item.image_path);
    img.src = src;
    img.alt = item.name || fallbackName;
    if (recolor && item.brand_recolor !== false) {
      recolorThumb(src, brandColors()[0].hex, 300).then((url) => { img.src = url; }).catch(() => {});
    }
    const label = document.createElement('span');
    label.textContent = item.name || formatDate(item.created_at);
    b.appendChild(img);
    b.appendChild(label);
    b.addEventListener('click', () => onPick(item));
    g.appendChild(b);
  });
  return g;
}

function renderTexts(container, { onPick }) {
  loading(container);
  fetchCommunityTexts().then((items) => {
    container.innerHTML = '';
    const wrap = el('div', 'menu-list');
    if (!items.length) wrap.appendChild(el('p', 'hint', 'Todavía no hay textos guardados.'));
    items.forEach((item) => wrap.appendChild(menuRow({ title: item.text_content, hint: formatDate(item.created_at) }, () => onPick(item.text_content))));
    container.appendChild(wrap);
  }).catch(() => loadError(container));
}

// campaign (clave, opcional): solo los stickers de esa campaña, de todas las marcas
function renderStickers(container, { onPick, campaign = null }) {
  let activeTag = campaign ? campaignTag(campaign) : null;
  let showAll = !!campaign;
  let stickers = [];
  let tags = [];

  async function load() {
    [stickers, tags] = await Promise.all([fetchCommunityStickers(activeTag, showAll), fetchTags()]);
    paint();
  }

  function paint() {
    container.innerHTML = '';
    if (!campaign) {
      const allToggle = document.createElement('button');
      allToggle.type = 'button';
      allToggle.className = 'btn small' + (showAll ? ' active' : '');
      allToggle.style.cssText = 'width:100%;margin-bottom:10px';
      allToggle.textContent = showAll ? 'Mostrando los de todos los comités' : 'Mostrar todos (otros comités también)';
      allToggle.addEventListener('click', () => { showAll = !showAll; load().catch(() => loadError(container)); });
      container.appendChild(allToggle);

      // filtros: primero las campañas (etiqueta interna campana:<clave>, se ve su nombre) y luego las etiquetas
      const chips = el('div', 'toggle-row wrap');
      const filters = [{ value: null, label: 'Todas' }, ...CAMPAIGNS.map((c) => ({ value: campaignTag(c.key), label: c.name })), ...tags.map((t) => ({ value: t, label: t }))];
      filters.forEach(({ value, label }) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        if (activeTag === value) b.classList.add('active');
        b.addEventListener('click', () => { activeTag = value; load().catch(() => loadError(container)); });
        chips.appendChild(b);
      });
      container.appendChild(chips);
    }

    if (!stickers.length) {
      let msg = 'Todavía no hay stickers con este filtro.';
      if (campaign) msg = 'Todavía no hay stickers de la comunidad en esta campaña.';
      else if (!showAll) msg = 'Todavía no hay stickers de AJT con este filtro. Toca «Mostrar todos» para ver los de otros comités.';
      container.appendChild(el('p', 'hint', msg));
      return;
    }
    container.appendChild(el('p', 'hint', 'Se descargan en los colores de AJT que elijas (o en sus colores originales).'));
    container.appendChild(grid(stickers, { onPick, recolor: true, fallbackName: 'Sticker de la comunidad' }));
  }

  loading(container);
  load().catch(() => loadError(container));
}

function renderBackgrounds(container, { onPick }) {
  loading(container);
  fetchCommunityBackgrounds().then((items) => {
    container.innerHTML = '';
    if (!items.length) { container.appendChild(el('p', 'hint', 'Todavía no hay fondos de la comunidad.')); return; }
    container.appendChild(grid(items, { onPick, recolor: false, fallbackName: 'Fondo de la comunidad' }));
  }).catch(() => loadError(container));
}

// kind: 'stickers' | 'texts' | 'backgrounds'
export function renderCommunitySection(container, { kind, onPickSticker, onPickText, campaign }) {
  if (kind === 'texts') renderTexts(container, { onPick: onPickText });
  else if (kind === 'backgrounds') renderBackgrounds(container, { onPick: onPickSticker });
  else renderStickers(container, { onPick: onPickSticker, campaign });
}
