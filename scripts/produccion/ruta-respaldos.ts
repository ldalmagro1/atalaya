/** Imprime la carpeta de respaldos (`BACKUP_DIR`), para que `tareas.ps1` use la misma regla. */
import { leerAjustes } from './ajustes.ts';

process.stdout.write(leerAjustes().copias);
