export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'github';

// El texto del primario es oscuro y fijo en ambos temas (contraste >= 6:1). El hover aclara
// el fondo (400 en claro, 600 en oscuro, donde la escala está invertida) para no perder contraste.
const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-primary-500 hover:bg-primary-400 dark:hover:bg-primary-600 text-[rgb(12,13,13)] font-bold',
  secondary: 'bg-background-200 hover:bg-background-300 text-text-900',
  // Tinta sólida (negro en claro, blanco en oscuro): la acción más seria, sin color de estado.
  danger: 'bg-text-900 hover:bg-text-700 text-background-50 font-bold',
  ghost: 'hover:bg-background-200 text-text-800',
  // Para las acciones que se refieren a GitHub: sin borde ni relleno, para que no compitan con el
  // contenido.
  github: 'hover:bg-github-hover text-github-text font-github',
};

const DEFAULT_SIZE = 'px-4 py-2 text-base';
const sizes: Partial<Record<ButtonVariant, string>> = { github: 'px-3 py-1 text-base' };

const COMPACT_SIZES = { small: 'px-3 py-1 text-sm', medium: 'px-3 py-1.5 text-base' };

/** Clases de un botón; sirve también para los enlaces que se ven como uno. */
export function buttonClass(
  variant: ButtonVariant = 'primary',
  className = '',
  size: 'default' | keyof typeof COMPACT_SIZES = 'default',
): string {
  const sizing = size === 'default' ? (sizes[variant] ?? DEFAULT_SIZE) : COMPACT_SIZES[size];
  return `inline-flex items-center justify-center gap-2 rounded-xl ${sizing} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${className}`;
}
