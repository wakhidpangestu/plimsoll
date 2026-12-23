import { useEffect, useState } from 'react';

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

/** Which section the reader is in: the last heading that has passed the top of the page. */
function useHere(page: string) {
  const [here, setHere] = useState('');
  useEffect(() => {
    const all = [...document.querySelectorAll<HTMLElement>('.prose h2[id]')];
    const on = () => setHere(all.filter((h) => h.getBoundingClientRect().top < 140).at(-1)?.id ?? '');
    let raf = 0;
    const ask = () => (raf ||= requestAnimationFrame(() => ((raf = 0), on())));
    on();
    addEventListener('scroll', ask, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('scroll', ask);
    };
  }, [page]);
  return here;
}

/** The same files a reader finds in the repository, so the two cannot disagree. */
export default function Docs({ name, at }: { name: string; at: string }) {
  const page = name in PAGES ? (name as keyof typeof PAGES) : 'guide';
  const text = PAGES[page][1];
  const here = useHere(page);
  const order = Object.keys(PAGES) as (keyof typeof PAGES)[];
  const next = order[order.indexOf(page) + 1];
  useEffect(() => {
    if (at) document.getElementById(at)?.scrollIntoView();
  }, [page, at]);
  return (
    <>
      <div className="read-bar fixed inset-x-0 top-16 z-30 h-[2px] origin-left bg-limit" aria-hidden />
      <div className="grid gap-x-16 gap-y-10 pt-14 md:pt-20 lg:grid-cols-[15rem_minmax(0,46rem)]">
        <nav
          aria-label="Documentation"
          className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-8rem)] lg:self-start lg:overflow-y-auto"
        >
          <ul className="flex flex-wrap gap-x-6 gap-y-1 border-b border-line pb-3 lg:block lg:border-0 lg:pb-0">
            {order.map((k) => (
              <li key={k}>
                <a
                  href={`#/docs/${k}`}
                  aria-current={page === k ? 'page' : undefined}
                  className={`block py-2 text-lg ${page === k ? 'text-ink' : 'text-dim hover:text-ink'}`}
                >
                  {PAGES[k][0]}
                </a>
                {page === k && (
                  <ul className="mb-4 hidden border-l border-line lg:block">
                    {headings(PAGES[k][1]).map((h) => {
                      const on = here === slug(h);
                      return (
                        <li key={h}>
                          <a
                            href={`#/docs/${k}/${slug(h)}`}
                            aria-current={on ? 'location' : undefined}
                            className={`-ml-px block border-l py-1.5 pl-4 text-[0.95rem] transition-colors ${on ? 'border-ink text-ink' : 'border-transparent text-dim hover:text-ink'}`}
                          >
                            {h}
                          </a>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <label className="mt-4 block lg:hidden">
            <span className="mb-1.5 block text-[0.95rem] text-dim">On this page</span>
            <select
              className="field"
              value={here}
              onChange={(e) => (window.location.hash = `#/docs/${page}/${e.target.value}`)}
            >
              <option value="">Start</option>
              {headings(text).map((h) => (
                <option key={h} value={slug(h)}>
                  {h}
                </option>
              ))}
            </select>
          </label>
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
                    <a className="link num break-all" href={addrUrl(c.address)} target="_blank" rel="noreferrer">
                      {c.address}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
          {next && (
            <a href={`#/docs/${next}`} className="plate plate-link mt-14 flex items-center justify-between p-5">
              <span>
                <span className="block text-[0.95rem] text-dim">Next</span>
                <span className="text-xl font-medium">{PAGES[next][0]}</span>
              </span>
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="plate-arrow"
                aria-hidden
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </a>
          )}
        </article>
      </div>
    </>
  );
}
