// Algunos navegadores alteran los píxeles que la app lee y exporta por su
// protección contra el rastreo (Brave con los escudos, Firefox en modo estricto,
// Safari en navegación privada, extensiones «anti-fingerprinting»): las
// descargas salen con ruido o peor calidad y las medidas de la letra fallan.
// Se comprueba una vez dibujando algo conocido y leyéndolo: un lienzo sin
// alterar devuelve exactamente los mismos valores.
let tampered = null;

export function canvasIsTampered() {
  if (tampered !== null) return tampered;
  try {
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 8;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ff002c';
    ctx.fillRect(0, 0, 4, 8); // mitad izquierda roja, mitad derecha transparente
    const d = ctx.getImageData(0, 0, 8, 8).data;
    tampered = false;
    for (let y = 0; y < 8 && !tampered; y++) {
      for (let x = 0; x < 8; x++) {
        const i = (y * 8 + x) * 4;
        const expected = x < 4 ? [255, 0, 44, 255] : [0, 0, 0, 0];
        if (expected.some((v, k) => d[i + k] !== v)) { tampered = true; break; }
      }
    }
  } catch {
    tampered = true;
  }
  return tampered;
}
