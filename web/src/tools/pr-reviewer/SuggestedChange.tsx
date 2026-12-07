import type { Finding } from '@atalaya/contracts';
import { Switch } from '../../components/Switch';

const lines = (text: string) => (text === '' ? [] : text === '\n' ? [''] : text.split('\n'));

/** Cómo están hoy las líneas citadas y cómo quedarían. */
export function ChangeDiff({ change }: { change: NonNullable<Finding['suggestedChange']> }) {
  // Una línea original vacía también es una línea que se quita.
  const removed = change.original.split('\n');
  const added = lines(change.replacement);
  return (
    <pre
      aria-label="Diferencia del cambio sugerido"
      className="overflow-x-auto rounded-xl border border-background-300 bg-background-50 py-2 font-mono"
    >
      {removed.map((line, index) => (
        <del key={`-${index}`} className="block px-3 text-text-600 no-underline">
          - {line}
        </del>
      ))}
      {added.map((line, index) => (
        <ins key={`+${index}`} className="block bg-accent-500/20 px-3 no-underline">
          + {line}
        </ins>
      ))}
    </pre>
  );
}

/** El reemplazo como diff de las líneas citadas, con el interruptor para publicarlo. */
export function SuggestedChange({
  change,
  publish,
  disabled,
  onToggle,
}: {
  change: NonNullable<Finding['suggestedChange']>;
  publish: boolean;
  disabled: boolean;
  onToggle: (publish: boolean) => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border-2 border-accent-500 bg-accent-500/10 p-3">
      <p className="text-xl font-bold">Arreglo propuesto</p>
      <ChangeDiff change={change} />
      <Switch
        label="Publicar como sugerencia aplicable"
        checked={publish}
        disabled={disabled}
        onChange={onToggle}
      />
      <p className="text-text-600">
        Aceptar el hallazgo no cambia el código.{' '}
        {publish
          ? 'Al publicar, el arreglo sube como sugerencia y en GitHub se decide si se aplica.'
          : 'Al publicar, sube el comentario sin el arreglo.'}
      </p>
    </div>
  );
}
