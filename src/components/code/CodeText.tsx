'use client';

import React, { memo, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { ThemedToken } from 'shiki/core';
import type { Highlight } from '../../lib/codeHighlight';

/** Up to this many characters the colours are ready with the letters; longer code may be a moment behind. */
const AT_ONCE = 4000;

const Line = memo(function Line({ text, tokens }: { text: string; tokens?: ThemedToken[] }) {
  return tokens ? <>{tokens.map((t) => <span key={t.offset} style={{ color: t.color }}>{t.content}</span>)}</> : <>{text}</>;
});

/** Code in colour. Plain until the language has arrived, and plain if it cannot be loaded. */
export default function CodeText({ code, language }: { code: string; language: string }) {
  const [loaded, setLoaded] = useState<{ language: string; highlight: Highlight | null } | null>(null);
  useEffect(() => {
    let live = true;
    import('../../lib/codeHighlight')
      .then(({ loadHighlight }) => loadHighlight(language))
      .then((highlight) => live && setLoaded({ language, highlight }), (err) => console.warn(`[CodeText] ${language} could not be loaded:`, err));
    return () => {
      live = false;
    };
  }, [language]);

  const highlight = loaded?.language === language ? loaded.highlight : null;
  const later = useDeferredValue(code);
  const source = code.length <= AT_ONCE ? code : later;
  const colored = useMemo(() => highlight?.(source), [highlight, source]);
  const lines = code.split('\n');
  const from = source === code ? lines : source.split('\n');
  return (
    <code data-language={highlight ? language : undefined}>
      {lines.map((text, i) => (
        <React.Fragment key={i}>
          {i > 0 && '\n'}
          <Line text={text} tokens={from[i] === text ? colored?.[i] : undefined} />
        </React.Fragment>
      ))}
    </code>
  );
}
