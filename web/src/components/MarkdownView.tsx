import { createContext, useContext } from 'react';
import Markdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';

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
}: {
  children: string;
  /** Para texto de un tercero o de un modelo: no se descarga ninguna imagen. */
  imagesAsLinks?: boolean;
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
        remarkPlugins={[remarkGfm]}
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
          ul: (props) => <ul {...withoutNode(props)} className="list-disc space-y-1 pl-6" />,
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
