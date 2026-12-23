/** Renders the Markdown in docs/. It knows the few constructs those files use, and nothing else. */
import type { ReactNode } from 'react';

import { REPO } from './config.ts';
import { Copy } from './ui.tsx';

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const link = (href: string) => {
  const m = href.match(/^(?:\.\/|docs\/)?(GUIDE|PRIVACY|CONTRACTS)\.md$/);
  if (m) return `#/docs/${m[1]!.toLowerCase()}`;
  if (/^(https?:|#)/.test(href)) return href;
  return `${REPO}/blob/main/${href.replace(/^\.\.\//, '')}`;
};

function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/).map((s, i) => {
    if (s.startsWith('`')) return <code key={i}>{s.slice(1, -1)}</code>;
    if (s.startsWith('**')) return <strong key={i}>{s.slice(2, -2)}</strong>;
    const m = s.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (!m) return s;
    const href = link(m[2]!);
    return (
      <a key={i} className="link" href={href} {...(href[0] === '#' ? {} : { target: '_blank', rel: 'noreferrer' })}>
        {inline(m[1]!)}
      </a>
    );
  });
}

const cells = (row: string) =>
  row
    .replace(/^\||\|\s*$/g, '')
    .split('|')
    .map((c) => c.trim());

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i]!;
    const take = (go: (s: string) => boolean) => {
      const from = i;
      while (i < lines.length && go(lines[i]!)) i++;
      return lines.slice(from, i);
    };
    const key = i;
    const h = l.match(/^(#{1,3}) (.*)/);
    if (!l.trim()) i++;
    else if (l.startsWith('```')) {
      i++;
      const code = take((s) => !s.startsWith('```'));
      i++;
      out.push(
        <div key={key} className="code">
          <pre tabIndex={0}>
            <code>{code.join('\n')}</code>
          </pre>
          <Copy text={code.join('\n')}>Copy</Copy>
        </div>,
      );
    } else if (h) {
      i++;
      const T = `h${h[1]!.length}` as 'h1';
      out.push(
        <T key={key} id={slug(h[2]!)} className={T === 'h1' ? 'h1' : undefined}>
          {inline(h[2]!)}
        </T>,
      );
    } else if (l.startsWith('|')) {
      const [head, , ...body] = take((s) => s.startsWith('|'));
      out.push(
        <div key={key} className="table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {cells(head!).map((c, j) => (
                  <th key={j}>{inline(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>
                  {cells(r).map((c, j) => (
                    <td key={j}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (/^(- |\d+\. )/.test(l)) {
      const T = l.startsWith('-') ? 'ul' : 'ol';
      const items: string[] = [];
      for (const s of take((s) => /^(- |\d+\. |\s{2,}\S)/.test(s)))
        if (/^\s/.test(s)) items[items.length - 1] += ` ${s.trim()}`;
        else items.push(s.replace(/^(- |\d+\. )/, ''));
      out.push(
        <T key={key}>
          {items.map((s, k) => (
            <li key={k}>{inline(s)}</li>
          ))}
        </T>,
      );
    } else out.push(<p key={key}>{inline(take((s) => !!s.trim() && !/^(#|\||```|- |\d+\. )/.test(s)).join(' '))}</p>);
  }
  return <>{out}</>;
}

export const headings = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .flatMap((l) => l.match(/^## (.*)/)?.[1] ?? []);
