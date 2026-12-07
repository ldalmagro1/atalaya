/**
 * `npm run actualizar`: le pide a la tarea de actualización que traiga la rama instalada, compile,
 * reinicie y compruebe, y muestra el resultado. El comando no toca el código.
 *   --local       actualiza en este proceso (`npm run actualizar:local`): primera instalación o
 *                 uso sin tareas.
 *   --tarea       lo pasa la tarea programada, cada minuto: atiende pedidos, la corrida diaria y
 *                 las actualizaciones a medias.
 *   --hora <h>    hora de la corrida diaria (por defecto `UPDATE_TIME` del .env o, si falta, 04:00).
 *   --rama <n>    rama de la instalación (por defecto `main`); solo para probar.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { actualizar, recuperar, type Opciones, type Resultado } from './actualizador.ts';
import { decidir, leerAgenda, leerPedido, type Agenda, type Corrida } from './agenda.ts';
import { leerAjustes } from './ajustes.ts';
import { Emisor, escribirJson, leerSenal } from './coordinacion.ts';
import { esElevado } from './cuenta.ts';
import { guardarEstado, leerEstado } from './estado.ts';
import { Registro } from './registro.ts';
import { sistemaReal } from './sistema.ts';

const { values } = parseArgs({
  options: {
    local: { type: 'boolean', default: false },
    tarea: { type: 'boolean', default: false },
    hora: { type: 'string' },
    rama: { type: 'string', default: 'main' },
  },
});

const ajustes = leerAjustes();
const hora = values.hora ?? ajustes.horaActualizacion;
/** La tarea revisa cada minuto; con este margen se da por detenida. */
const TAREA_ACTIVA_MS = 3 * 60_000;
const exito = (resultado: Resultado) => resultado === 'sin-cambios' || resultado === 'actualizada';

function tareaActiva(agenda: Agenda): boolean {
  return leerSenal(ajustes.senal) !== null || Date.now() - (agenda.revision ?? 0) < TAREA_ACTIVA_MS;
}

async function correr(corrida: Corrida): Promise<Resultado> {
  const registro = new Registro(ajustes.logActualizacion);
  const avisar = (mensaje: string) => {
    registro.linea(mensaje);
    console.log(mensaje);
  };
  if (leerSenal(ajustes.senal)) {
    avisar('Ya hay una actualización en marcha.');
    return 'error';
  }
  const emisor = new Emisor(ajustes.senal);
  emisor.abrir();
  const opciones: Opciones = {
    sistema: sistemaReal(ajustes, registro, emisor, values.tarea),
    leer: () => leerEstado(ajustes.estado),
    guardar: (estado) => guardarEstado(ajustes.estado, estado),
    avisar,
    rama: values.rama,
    automatica: corrida === 'auto',
  };
  try {
    const resultado = await (corrida === 'recuperar' ? recuperar(opciones) : actualizar(opciones));
    avisar(`Resultado: ${resultado}.`);
    return resultado;
  } catch (error) {
    avisar(`Error inesperado: ${error instanceof Error ? error.message : String(error)}`);
    return 'error';
  } finally {
    emisor.cerrar();
  }
}

/** Una revisión de la tarea programada. */
async function atender(): Promise<void> {
  if (esElevado()) {
    new Registro(ajustes.logActualizacion).linea(
      'No se actualiza: la tarea corre como administrador. Reinstala las tareas (ver la guía).',
    );
    process.exitCode = 1;
    return;
  }
  const ahora = Date.now();
  const avisar = (mensaje: string) => new Registro(ajustes.logActualizacion).linea(mensaje);
  const agenda: Agenda = { ...leerAgenda(ajustes.agenda, avisar), revision: ahora };
  const pedido = leerPedido(ajustes.pedido);
  const corrida = decidir({
    estado: leerEstado(ajustes.estado),
    agenda,
    pedido,
    hora,
    ahora,
  });
  if (corrida === 'auto') agenda.automatica = ahora;
  if (corrida === 'recuperar') agenda.recuperacion = ahora;
  if (corrida === 'manual') agenda.pedido = { id: pedido! };
  escribirJson(ajustes.agenda, agenda);
  if (!corrida) return;
  const resultado = await correr(corrida);
  if (corrida === 'manual') agenda.pedido = { id: pedido!, resultado };
  escribirJson(ajustes.agenda, { ...agenda, revision: Date.now() });
  process.exitCode = exito(resultado) ? 0 : 1;
}

/** Deja el pedido y muestra el log de la tarea hasta que haya un resultado. */
async function pedir(): Promise<void> {
  if (!tareaActiva(leerAgenda(ajustes.agenda))) {
    throw new Error(
      'La tarea de actualización no está revisando pedidos: mira «npm run servicio:tareas». ' +
        'Sin tareas instaladas, usa «npm run actualizar:local».',
    );
  }
  const log = ajustes.logActualizacion;
  let leido = existsSync(log) ? statSync(log).size : 0;
  const mostrar = () => {
    if (!existsSync(log)) return;
    const contenido = readFileSync(log);
    if (contenido.length < leido) leido = 0; // El log rotó.
    process.stdout.write(contenido.subarray(leido));
    leido = contenido.length;
  };
  const id = randomUUID();
  if (!escribirJson(ajustes.pedido, { id })) throw new Error('No se pudo dejar el pedido.');
  console.log('Pedido enviado: la tarea lo atiende en un minuto como máximo.');
  const limite = Date.now() + 60 * 60_000;
  while (Date.now() < limite) {
    await new Promise((seguir) => setTimeout(seguir, 1000));
    const agenda = leerAgenda(ajustes.agenda);
    mostrar();
    if (agenda.pedido?.id === id && agenda.pedido.resultado) {
      process.exitCode = exito(agenda.pedido.resultado) ? 0 : 1;
      return;
    }
    if (!tareaActiva(agenda)) {
      throw new Error(`La tarea de actualización dejó de responder (ver ${log}).`);
    }
  }
  throw new Error(`Sin resultado después de una hora (ver ${log}).`);
}

if (values.tarea) {
  await atender();
} else if (values.local) {
  if (tareaActiva(leerAgenda(ajustes.agenda))) {
    throw new Error('Las tareas están instaladas: usa «npm run actualizar».');
  }
  process.exitCode = exito(await correr('manual')) ? 0 : 1;
} else {
  await pedir();
}
