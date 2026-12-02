// Cliente ligero, SOLO DE LECTURA (fetch directo a la API REST/Storage de
// Supabase), para la sección «Comunidad»: stickers, fondos y textos que suben
// los comités desde la app original (00REDES/stories-rrss). Esta app solo los
// consulta y los usa: aquí no hay forma de subir nada. La clave de abajo es
// pública por diseño (va protegida por las políticas RLS del proyecto, no por
// secreto).

const SUPABASE_URL = 'https://rxppxgfbziqfqeowrppj.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJ4cHB4Z2ZiemlxZnFlb3dycHBqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTM0NzcyNzYsImV4cCI6MjEwOTA1MzI3Nn0.0XXYg-Robm6IpKa6rs5rnqBn-snnKm5CxM00Q2vxSUc';
const REST = `${SUPABASE_URL}/rest/v1`;
const STORAGE = `${SUPABASE_URL}/storage/v1`;
const HEADERS = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };

// La base es compartida con otras marcas: cada sticker guarda la suya
// (columna brand). Por defecto se ven los de AJT y los que valen para todas
// (brand = null); con «Mostrar todos», también los de otros comités.
const BRAND = 'ajt';

const CACHE_KEY = 'rrss_community_cache_v1';

function readCache() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); } catch { return {}; }
}
function writeCache(patch) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ...readCache(), ...patch, updatedAt: Date.now() })); } catch { /* sin espacio: se sigue solo en memoria */ }
}

async function getJSON(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Campañas con carpeta propia en Stickers → Temáticos. Un sticker de la
// comunidad pertenece a una campaña si lleva la etiqueta especial
// «campana:<clave>» (la ponen al subirlo en la app original). Para una campaña
// nueva: añadirla aquí y su carpeta en ui/home.js.
export const CAMPAIGNS = [
  { key: 'huelga11n', name: 'Huelga General 11N' },
  { key: 'niUnPasoAtras', name: 'Ni un paso atrás' },
];
const CAMPAIGN_PREFIX = 'campana:';
export const campaignTag = (key) => `${CAMPAIGN_PREFIX}${key}`;
const isCampaignTag = (t) => typeof t === 'string' && t.startsWith(CAMPAIGN_PREFIX);

export function publicImageUrl(path) {
  return `${STORAGE}/object/public/community/${path}`;
}

// Stickers visibles, más recientes primero; si se pide una etiqueta, filtra
// por ella. Sin allBrands, solo los de AJT y los que valen para cualquier
// marca. Sin red, devuelve la última lista conocida (caché local).
export async function fetchCommunityStickers(tag, allBrands) {
  const tagFilter = tag ? `&tags=cs.${encodeURIComponent(`{"${tag}"}`)}` : '';
  const brandFilter = allBrands ? '' : `&or=(brand.eq.${BRAND},brand.is.null)`;
  try {
    const rows = await getJSON(`${REST}/community_items?type=eq.sticker&status=eq.visible&order=created_at.desc${tagFilter}${brandFilter}`);
    if (!tag && allBrands) writeCache({ stickers: rows });
    return rows;
  } catch {
    return (readCache().stickers || []).filter((r) => (!tag || (r.tags || []).includes(tag)) && (allBrands || !r.brand || r.brand === BRAND));
  }
}

export async function fetchCommunityTexts() {
  try {
    const rows = await getJSON(`${REST}/community_items?type=eq.texto&status=eq.visible&order=created_at.desc`);
    writeCache({ texts: rows });
    return rows;
  } catch {
    return readCache().texts || [];
  }
}

// Fondos subidos por los comités (type = 'fondo'): imágenes que se descargan tal cual
export async function fetchCommunityBackgrounds() {
  try {
    const rows = await getJSON(`${REST}/community_items?type=eq.fondo&status=eq.visible&order=created_at.desc`);
    writeCache({ backgrounds: rows });
    return rows;
  } catch {
    return readCache().backgrounds || [];
  }
}

export async function fetchTags() {
  try {
    const rows = await getJSON(`${REST}/community_tags?select=name&order=name.asc`);
    const names = rows.map((r) => r.name).filter((n) => !isCampaignTag(n));
    writeCache({ tags: names });
    return names;
  } catch {
    return readCache().tags || [];
  }
}
