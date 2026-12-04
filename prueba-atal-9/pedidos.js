// Archivo descartable: solo sirve para probar la publicación de revisiones. No fusionar.

export async function guardarPedidos(pedidos, guardar) {
  pedidos.forEach(async (pedido) => {
    await guardar(pedido);
  });
  return 'guardados';
}

export function ordenarPorFecha(pedidos) {
  return pedidos.sort((a, b) => a.fecha > b.fecha);
}
