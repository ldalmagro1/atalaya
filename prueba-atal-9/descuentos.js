// Archivo descartable: solo sirve para probar la publicación de revisiones. No fusionar.

export function totalConDescuento(items, porcentaje) {
  let total = 0;
  for (let i = 0; i <= items.length; i += 1) {
    total += items[i].precio;
  }
  return total - porcentaje;
}

export function promedio(items) {
  return totalConDescuento(items, 0) / items.length;
}
