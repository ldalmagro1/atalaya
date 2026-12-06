import { createInterface } from 'node:readline/promises';

/** Pide un valor sin eco. Exige una consola interactiva: el valor nunca viaja como argumento. */
export function leerOculto(pregunta: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdin.setRawMode) {
    return Promise.reject(new Error('Hace falta una consola interactiva para escribir el valor'));
  }
  stdout.write(pregunta);
  return new Promise((resolver, rechazar) => {
    let valor = '';
    const terminar = (accion: () => void) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', alDato);
      stdout.write('\n');
      accion();
    };
    const alDato = (dato: Buffer) => {
      for (const caracter of dato.toString('utf8')) {
        if (caracter === '\r' || caracter === '\n') return terminar(() => resolver(valor));
        if (caracter === '\u0003') return terminar(() => rechazar(new Error('Cancelado')));
        if (caracter === '\b' || caracter === '\u007f') valor = valor.slice(0, -1);
        else valor += caracter;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', alDato);
  });
}

export async function confirmar(pregunta: string): Promise<boolean> {
  const interfaz = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const respuesta = await interfaz.question(`${pregunta} [s/N] `);
    return /^s(i|í)?$/i.test(respuesta.trim());
  } finally {
    interfaz.close();
  }
}
