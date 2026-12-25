export function renderInlineCode(text: string, blockSnippets: boolean): JSX.Element {
  const rawParts = text.split(/(`[^`]+`)/g);
  const parts: Array<{ kind: 'text' | 'inline' | 'block'; value: string }> = [];
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i];
    if (!part) continue;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const code = part.slice(1, -1);
      const isSnippet = blockSnippets && code.length > 14 && code.includes(' ');
      if (isSnippet) {
        const next = rawParts[i + 1];
        if (next && /^[؟?.!]+$/.test(next.trim()) && parts.length > 0 && parts[parts.length - 1].kind === 'text') {
          parts[parts.length - 1].value = `${parts[parts.length - 1].value.trimEnd()}${next.trim()}`;
          i++;
        }
        parts.push({ kind: 'block', value: code });
      } else {
        parts.push({ kind: 'inline', value: code });
      }
    } else {
      parts.push({ kind: 'text', value: part });
    }
  }
  return (
    <>
      {parts.map((part, i) =>
        part.kind === 'block' ? (
          <code
            key={i}
            dir="ltr"
            className="my-1.5 block w-fit max-w-full overflow-x-auto rounded-control border border-border/70 bg-field px-2.5 py-1 font-mono text-[0.88em] text-primary-strong"
          >
            {part.value}
          </code>
        ) : part.kind === 'inline' ? (
          <bdi
            key={i}
            dir="ltr"
            className="mx-1 inline-block rounded bg-field px-1.5 py-0.5 font-mono text-[0.9em] text-primary-strong"
          >
            <code>{part.value}</code>
          </bdi>
        ) : (
          <span key={i}>{part.value}</span>
        ),
      )}
    </>
  );
}
