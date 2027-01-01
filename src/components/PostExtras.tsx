import React, { useState } from 'react';
import { ArrowUpRight, Check, Copy, Link as LinkIcon } from 'lucide-react';
import { codeLanguage } from '@sinc/shared';
import CodeText from './code/CodeText';
import { showToastError } from '../context/ToastContext';

/** The link and the code a post carries besides its text and pictures. */
export default function PostExtras({ post }: { post: { link_url?: string | null; code_snippet?: string | null; code_language?: string | null } }) {
  return (
    <>
      {post.link_url && <LinkCard url={post.link_url} />}
      {post.code_snippet && <CodeBlock code={post.code_snippet} language={post.code_language || 'text'} />}
    </>
  );
}

function LinkCard({ url }: { url: string }) {
  const [, host, path] = url.match(/^https?:\/\/(?:www\.)?([^/?#]+)(.*)$/i) ?? [null, url, ''];
  return (
    <a className="post-link-card" href={url} target="_blank" rel="noopener noreferrer nofollow ugc">
      <span className="post-link-icon" aria-hidden="true"><LinkIcon size={18} /></span>
      <span className="post-link-text">
        <strong>{host}</strong>
        {path.length > 1 && <span>{path}</span>}
      </span>
      <ArrowUpRight size={18} aria-hidden="true" />
    </a>
  );
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const name = codeLanguage(language)?.name ?? language;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToastError('Could not copy the code. Select it and copy it by hand.');
    }
  };
  return (
    <div className="post-code">
      <div className="post-code-bar">
        <span>{name}</span>
        <button type="button" onClick={copy}>{copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre tabIndex={0} aria-label={`${name} sample`}><CodeText code={code} language={language} /></pre>
    </div>
  );
}
