/** `npm run servicio:detener | servicio:iniciar | servicio:estado`. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { leerAjustes } from './ajustes.ts';
import { consultarEstado, direccion } from './canal.ts';
import { problemaDeSalud } from './salud.ts';

const ajustes = leerAjustes();
const canal = direccion(ajustes.raiz, 'servicio');
const orden = process.argv[2];

const SIN_SERVICIO =
  'El servicio no está corriendo. Con la tarea instalada arranca en un minuto como máximo; ' +
  'sin ella, usa «npm start».';

if (orden === 'detener') {
  mkdirSync(dirname(ajustes.marcaDetenido), { recursive: true });
  writeFileSync(ajustes.marcaDetenido, 'Detenido con «npm run servicio:detener».\n');
  const limite = Date.now() + 30_000;
  while ((await consultarEstado(canal))?.estado === 'corriendo') {
    if (Date.now() > limite) throw new Error('El servicio no se detuvo en 30 segundos.');
    await new Promise((seguir) => setTimeout(seguir, 250));
  }
  console.log('Servicio detenido hasta «npm run servicio:iniciar» (también tras reiniciar).');
} else if (orden === 'iniciar') {
  rmSync(ajustes.marcaDetenido, { force: true });
  console.log((await consultarEstado(canal)) ? 'Servicio reanudado.' : SIN_SERVICIO);
} else if (orden === 'estado') {
  const estado = await consultarEstado(canal);
  if (!estado) {
    console.log(SIN_SERVICIO);
    process.exitCode = 1;
  } else {
    console.log(`Servicio: ${estado.estado}${estado.detenidoPorUsuario ? ' (a pedido)' : ''}`);
    for (const { nombre, pid, reinicios } of estado.servicios) {
      console.log(`  ${nombre}: ${pid ? `pid ${pid}` : 'sin proceso'}, reinicios: ${reinicios}`);
    }
    const problema = await problemaDeSalud(ajustes.puertoGateway);
    console.log(
      problema ? `Salud: ${problema}` : `Salud: bien, en http://127.0.0.1:${ajustes.puertoGateway}`,
    );
    process.exitCode = problema ? 1 : 0;
  }
} else {
  console.error('Uso: node scripts/produccion/control.ts <detener|iniciar|estado>');
  process.exitCode = 2;
}
