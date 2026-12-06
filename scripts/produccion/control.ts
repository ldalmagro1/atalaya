/** `npm run servicio:detener | servicio:iniciar | servicio:estado`. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { leerAjustes } from './ajustes.ts';
import { consultarServicio } from './coordinacion.ts';
import { resumenDeCopias } from './respaldo.ts';
import { alertasDeAcceso, problemaDeSalud } from './salud.ts';

const ajustes = leerAjustes();
const orden = process.argv[2];

const AYUDA = 'Con la tarea instalada arranca en un minuto como máximo; sin ella, usa «npm start».';

if (orden === 'detener') {
  mkdirSync(dirname(ajustes.marcaDetenido), { recursive: true });
  writeFileSync(ajustes.marcaDetenido, 'Detenido con «npm run servicio:detener».\n');
  const limite = Date.now() + 30_000;
  let consulta = consultarServicio(ajustes.informe);
  while (consulta.informe?.estado === 'corriendo') {
    if (Date.now() > limite) throw new Error('El servicio no se detuvo en 30 segundos.');
    await new Promise((seguir) => setTimeout(seguir, 250));
    consulta = consultarServicio(ajustes.informe);
  }
  console.log('Servicio detenido hasta «npm run servicio:iniciar» (también tras reiniciar).');
  // Sin informe no se puede confirmar que no quede nada corriendo.
  if (consulta.motivo) console.log(`Sin confirmación: ${consulta.motivo}.`);
} else if (orden === 'iniciar') {
  rmSync(ajustes.marcaDetenido, { force: true });
  const { motivo } = consultarServicio(ajustes.informe);
  console.log(motivo ? `Marca quitada, pero ${motivo}. ${AYUDA}` : 'Servicio reanudado.');
} else if (orden === 'estado') {
  console.log(resumenDeCopias(ajustes.copias));
  const { informe, motivo } = consultarServicio(ajustes.informe);
  if (!informe) {
    console.log(`Sin estado del servicio: ${motivo}. ${AYUDA}`);
    process.exitCode = 1;
  } else {
    console.log(`Servicio: ${informe.estado}${informe.detenidoPorUsuario ? ' (a pedido)' : ''}`);
    if (informe.bloqueo) {
      console.log(
        `BLOQUEADO: la recuperación de una actualización cortada falló ${informe.bloqueo.fallos} veces ` +
          `(${informe.bloqueo.error}). La plataforma no arranca hasta resolverlo: revisa ` +
          `${ajustes.logActualizacion}.`,
      );
    }
    for (const { nombre, pid, reinicios } of informe.servicios) {
      console.log(`  ${nombre}: ${pid ? `pid ${pid}` : 'sin proceso'}, reinicios: ${reinicios}`);
    }
    const problema = await problemaDeSalud(ajustes.puertoGateway);
    console.log(
      problema ? `Salud: ${problema}` : `Salud: bien, en http://127.0.0.1:${ajustes.puertoGateway}`,
    );
    const alertas = await alertasDeAcceso(ajustes.puertoGateway);
    for (const alerta of alertas) console.log(alerta);
    if (alertas.length > 0) console.log('Revísalas y descártalas desde la web.');
    process.exitCode = problema ? 1 : 0;
  }
} else {
  console.error('Uso: node scripts/produccion/control.ts <detener|iniciar|estado>');
  process.exitCode = 2;
}
