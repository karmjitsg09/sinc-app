'use client';

import React from 'react';
import CodeText from './CodeText';

interface Props {
  value: string;
  onChange: (value: string) => void;
  language: string;
  disabled?: boolean;
}

/** A plain text field with see-through letters over the same code in colour. Both wrap alike, so they line up. */
export default function CodeEditor({ value, onChange, language, disabled }: Props) {
  return (
    <div className="code-editor">
      <div className="code-editor-layers">
        <pre aria-hidden="true"><CodeText code={value} language={language} />{'\n'}</pre>
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          placeholder="Paste or type your code"
          aria-label="Code"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoFocus
        />
      </div>
    </div>
  );
}
