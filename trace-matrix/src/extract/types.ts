/** Una referencia a un issue que cumple el patrón de ID, ya normalizada (`ATAL-27`). */
export interface FoundRef {
  issueKey: string;
  /** Dónde está dentro del origen: el campo de un PR o `archivo:línea` de una prueba. */
  location: string;
}

/** Una key que no cumple el patrón pero se parece a la clave del proyecto. */
export interface FoundSimilar {
  /** Como figura en el texto. */
  foundKey: string;
  /** La que probablemente se quiso escribir (`ATAL-27`). */
  suggestedKey: string;
  location: string;
}

export interface Extraction {
  refs: FoundRef[];
  similar: FoundSimilar[];
}
