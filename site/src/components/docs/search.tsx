'use client';
import MiniSearch from 'minisearch';
import { useEffect, useRef, useState } from 'react';
import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { guides, url } from './guides';

const engine = new MiniSearch({
  fields: ['title', 'topic', 'body'],
  storeFields: ['title', 'topic'],
});
engine.addAll(
  guides.flatMap((g) =>
    g.topics.map((t, i) => ({
      id: url(g.slug) + '#step-' + i,
      title: g.title,
      topic: t.title,
      body: t.body + ' ' + (t.code ?? ''),
    }))
  )
);
export function Search() {
  const ref = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(''),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(0);
  const results = engine
    .search(query.trim(), { prefix: true, fuzzy: 0.2, boost: { topic: 3, title: 2 } })
    .slice(0, 7);
  const show = open && !!query.trim();
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    };
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, []);
  return (
    <div
      className="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <MagnifyingGlassIcon size={18} />
      <input
        ref={ref}
        aria-label="Search documentation"
        placeholder="Search documentation…"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setQuery('');
            ref.current?.blur();
          }
          if (!show || !results.length) return;
          if (e.key === 'Enter') {
            setOpen(false);
            location.assign(results[active].id);
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next =
              (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
            setActive(next);
            document.getElementById('hit-' + next)?.scrollIntoView({ block: 'nearest' });
          }
        }}
      />
      <kbd>⌘ K</kbd>
      {show && (
        <div className="hits" aria-live="polite">
          {results.length ? (
            results.map((r, i) => (
              <a
                key={r.id}
                id={'hit-' + i}
                className={i === active ? 'selected' : ''}
                href={r.id}
                onClick={() => {
                  setOpen(false);
                  ref.current?.blur();
                }}
              >
                <span>{r.topic}</span>
                <small>{r.title}</small>
              </a>
            ))
          ) : (
            <p>No matches. Try “clock”, “Verilator” or “GDSII”.</p>
          )}
        </div>
      )}
    </div>
  );
}
