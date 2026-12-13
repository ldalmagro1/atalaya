import { createContext, useContext, type ComponentPropsWithoutRef } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Checkbox } from './Checkbox';
import { KeyButton, remarkIssueKeys, type KeyLinks } from './issueKeys';

/** react-markdown pasa `node` a cada componente; no debe llegar al DOM como atributo. */
function withoutNode<T extends { node?: unknown }>(props: T): Omit<T, 'node'> {
  const { node, ...rest } = props;
  void node;
  return rest;
}

const linkClass =
  'text-accent-600 hover:text-accent-700 focus-visible:ring-2 focus-visible:ring-accent-500';

const InsideLink = createContext(false);

/** Una imagen de un repositorio, sin descargarla: enlace con su texto, o solo texto si ya lo está. */
function ImageAsLink({ src, alt }: { src?: unknown; alt?: string }) {
  const label = `[${alt || 'imagen'}]`;
  if (useContext(InsideLink)) return <span>{label}</span>;
  return (
    <a
      href={typeof src === 'string' && src !== '' ? src : undefined}
      target="_blank"
      rel="noopener noreferrer"
      className={linkClass}
    >
      {label}
    </a>
  );
}

/**
 * Renderiza Markdown como contenido no confiable: sin complementos que interpreten HTML, el HTML
 * crudo se muestra como texto y nunca se interpreta. Los enlaces se abren sin `opener` ni `referrer`.
 */
export function MarkdownView({
  children,
  repoUrl,
  imagesAsLinks = repoUrl !== undefined,
  italicCode = false,
  taskCheckboxes = false,
  keyLinks,
}: {
  children: string;
  /** Para texto de un tercero o de un modelo: no se descarga ninguna imagen. */
  imagesAsLinks?: boolean;
  /**
   * Las listas de tareas (`- [ ]`) se dibujan con casillas de solo lectura y sin viñetas. Por
   * defecto no: un texto de un PR o de un archivo conserva el aspecto de siempre.
   */
  taskCheckboxes?: boolean;
  /** Las claves de issues conocidas que aparezcan en el texto se vuelven botones. */
  keyLinks?: KeyLinks;
  /** El código en línea en cursiva y con la fuente del texto; los bloques no cambian. */
  italicCode?: boolean;
  /**
   * Para un archivo de un repositorio: sus enlaces relativos apuntan a GitHub, las imágenes quedan
   * como enlaces (no se descarga nada de terceros) y el HTML se omite.
   */
  repoUrl?: string;
}) {
  return (
    <div
      className={`space-y-3 break-words ${
        italicCode ? '[&_:not(pre)>code]:font-body [&_:not(pre)>code]:italic' : ''
      }`}
    >
      <Markdown
        remarkPlugins={keyLinks ? [remarkGfm, remarkIssueKeys(keyLinks.keys)] : [remarkGfm]}
        skipHtml={repoUrl !== undefined}
        urlTransform={(url) => {
          const safe = defaultUrlTransform(url);
          if (!repoUrl || safe === '' || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(safe)) return safe;
          if (safe.startsWith('#')) return `${repoUrl}${safe}`;
          return `${repoUrl}/blob/HEAD/${safe.replace(/^(\.?\/)+/, '')}`;
        }}
        components={{
          ...(imagesAsLinks && { img: ImageAsLink }),
          a: (props) => {
            const { children, ...rest } = withoutNode(props);
            // La marca solo la pone `remarkIssueKeys`: el texto no puede traer atributos.
            const issueKey = (rest as Record<string, unknown>)['data-issue-key'];
            if (keyLinks && typeof issueKey === 'string') {
              return <KeyButton issueKey={issueKey} onKey={keyLinks.onKey} />;
            }
            return (
              <a {...rest} target="_blank" rel="noopener noreferrer" className={linkClass}>
                <InsideLink.Provider value>{children}</InsideLink.Provider>
              </a>
            );
          },
          code: (props) => {
            const { className = '', ...rest } = withoutNode(props);
            return <code className={`font-mono ${className}`} {...rest} />;
          },
          // El preflight de Tailwind quita viñetas, numeración y bordes: se restituyen.
          ul: (props) => {
            const tasks =
              taskCheckboxes && String(props.className ?? '').includes('contains-task-list');
            const { className, ...rest } = withoutNode(props);
            void className;
            return (
              <ul
                {...rest}
                className={tasks ? 'list-none space-y-2 pl-0' : 'list-disc space-y-1 pl-6'}
              />
            );
          },
          ...(taskCheckboxes && {
            li: (props: ComponentPropsWithoutRef<'li'> & { node?: unknown }) => {
              const tasks = String(props.className ?? '').includes('task-list-item');
              const { className, ...rest } = withoutNode(props);
              void className;
              return <li {...rest} className={tasks ? 'flex items-start gap-2' : undefined} />;
            },
            // Las casillas son de solo lectura: este texto no se edita desde aquí.
            input: (props: ComponentPropsWithoutRef<'input'> & { node?: unknown }) =>
              props.type === 'checkbox' ? (
                <span className="mt-1 inline-flex">
                  <Checkbox
                    checked={props.checked === true}
                    disabled
                    readOnly
                    aria-label={props.checked === true ? 'Marcada' : 'Sin marcar'}
                  />
                </span>
              ) : null,
          }),
          ol: (props) => <ol {...withoutNode(props)} className="list-decimal space-y-1 pl-6" />,
          blockquote: (props) => (
            <blockquote
              {...withoutNode(props)}
              className="border-l-4 border-background-300 pl-4 text-text-600"
            />
          ),
          table: (props) => (
            <div className="overflow-x-auto">
              <table {...withoutNode(props)} className="w-full border-collapse text-left" />
            </div>
          ),
          th: (props) => (
            <th
              {...withoutNode(props)}
              className="border border-background-300 bg-background-200 px-3 py-2 font-bold"
            />
          ),
          td: (props) => (
            <td {...withoutNode(props)} className="border border-background-300 px-3 py-2" />
          ),
          pre: (props) => (
            <pre
              {...withoutNode(props)}
              className="overflow-x-auto rounded-xl border border-background-200 bg-background-200 p-3"
            />
          ),
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}
