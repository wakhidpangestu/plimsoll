import { useEffect } from 'react';

import contracts from '../../../docs/CONTRACTS.md?raw';
import guide from '../../../docs/GUIDE.md?raw';
import privacy from '../../../docs/PRIVACY.md?raw';
import { addrUrl, deployment } from '../config.ts';
import { Markdown, headings, slug } from '../md.tsx';

const PAGES = {
  guide: ['Guide', guide],
  privacy: ['Privacy and threats', privacy],
  contracts: ['Contracts', contracts],
} as const;

/** The same files a reader finds in the repository, so the two cannot disagree. */
export default function Docs({ name, at }: { name: string; at: string }) {
  const page = name in PAGES ? (name as keyof typeof PAGES) : 'guide';
  const text = PAGES[page][1];
  useEffect(() => {
    if (at) document.getElementById(at)?.scrollIntoView();
  }, [page, at]);
  return (
    <div className="grid gap-x-16 gap-y-10 pt-14 lg:grid-cols-[15rem_minmax(0,46rem)]">
      <nav
        aria-label="Documentation"
        className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-8rem)] lg:self-start lg:overflow-y-auto"
      >
        <ul className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line pb-4 lg:block lg:border-0 lg:pb-0">
          {Object.entries(PAGES).map(([k, [title, body]]) => (
            <li key={k}>
              <a
                href={`#/docs/${k}`}
                aria-current={page === k ? 'page' : undefined}
                className={`block py-2 text-lg ${page === k ? 'text-ink' : 'text-dim hover:text-ink'}`}
              >
                {title}
              </a>
              {page === k && (
                <ul className="mb-4 hidden border-l border-line lg:block">
                  {headings(body).map((h) => (
                    <li key={h}>
                      <a
                        href={`#/docs/${k}/${slug(h)}`}
                        aria-current={at === slug(h) ? 'location' : undefined}
                        className={`-ml-px block border-l py-1.5 pl-4 text-[0.95rem] ${at === slug(h) ? 'border-ink text-ink' : 'border-transparent text-dim hover:text-ink'}`}
                      >
                        {h}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </nav>
      <article className="prose min-w-0">
        <Markdown text={text} />
        {page === 'contracts' && deployment && (
          <>
            <h2 id="addresses">Addresses</h2>
            <ul>
              {Object.entries(deployment.contracts).map(([n, c]) => (
                <li key={n}>
                  {n}:{' '}
                  <a className="link num" href={addrUrl(c.address)} target="_blank" rel="noreferrer">
                    {c.address}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </article>
    </div>
  );
}
