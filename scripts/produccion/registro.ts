import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

export interface OpcionesRegistro {
  /** Tamaño a partir del cual se rota. */
  maxBytes?: number;
  /** Archivos anteriores que se conservan (`.1` es el más reciente). */
  copias?: number;
}

/** Archivo de log con rotación por tamaño. */
export class Registro {
  readonly ruta: string;
  readonly #maxBytes: number;
  readonly #copias: number;

  constructor(ruta: string, { maxBytes = 5 * 1024 * 1024, copias = 5 }: OpcionesRegistro = {}) {
    this.ruta = ruta;
    this.#maxBytes = maxBytes;
    this.#copias = copias;
    mkdirSync(dirname(ruta), { recursive: true });
  }

  escribir(texto: string | Uint8Array): void {
    try {
      this.#rotar();
      appendFileSync(this.ruta, texto);
    } catch (error) {
      // Un log que no se puede escribir (disco lleno, archivo abierto) no tumba el servicio.
      console.error(`No se pudo escribir ${this.ruta}: ${(error as Error).message}`);
    }
  }

  /** Una línea propia, con la hora. */
  linea(mensaje: string): void {
    this.escribir(`${new Date().toISOString()} ${mensaje}\n`);
  }

  #rotar(): void {
    if (!existsSync(this.ruta) || statSync(this.ruta).size < this.#maxBytes) return;
    for (let n = this.#copias - 1; n >= 1; n--) {
      if (existsSync(`${this.ruta}.${n}`)) renameSync(`${this.ruta}.${n}`, `${this.ruta}.${n + 1}`);
    }
    renameSync(this.ruta, `${this.ruta}.1`);
  }
}
