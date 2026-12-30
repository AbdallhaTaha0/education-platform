import type { ExamCodeSnippet } from '../types';
import { IconCode } from './ExamIcons';

const LANG_LABEL: Record<ExamCodeSnippet['language'], string> = {
  javascript: 'JavaScript',
  python: 'Python',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  pseudocode: 'Pseudocode',
  text: 'Code',
};

const KEYWORD_LIST = [
  'let', 'const', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do',
  'switch', 'case', 'break', 'continue', 'true', 'false', 'null', 'undefined',
  'new', 'class', 'def', 'elif', 'import', 'from', 'print', 'console',
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'UPDATE', 'DELETE', 'AND', 'OR', 'NOT',
  'BEGIN', 'END', 'THEN',
] as const;

const KEYWORD_SET = new Set<string>(KEYWORD_LIST);
const KEYWORDS_SPLIT_RE = new RegExp(`\\b(${KEYWORD_LIST.join('|')})\\b`, 'g');

function highlightLine(line: string): JSX.Element[] {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('--')) {
    return [
      <span key="c" className="italic text-player-muted">
        {line}
      </span>,
    ];
  }

  const tokens = line.split(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b)/g);
  return tokens.map((tok, i) => {
    if (!tok) return <span key={i} />;
    if (
      (tok.startsWith('"') && tok.endsWith('"')) ||
      (tok.startsWith("'") && tok.endsWith("'")) ||
      (tok.startsWith('`') && tok.endsWith('`'))
    ) {
      return (
        <span key={i} className="text-[#6ee7b7]">
          {tok}
        </span>
      );
    }
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      return (
        <span key={i} className="text-[#fcd34d]">
          {tok}
        </span>
      );
    }
    const parts = tok.split(KEYWORDS_SPLIT_RE);
    return (
      <span key={i}>
        {parts.map((part, j) =>
          KEYWORD_SET.has(part) ? (
            <span key={j} className="font-semibold text-[#5eead4]">
              {part}
            </span>
          ) : (
            <span key={j}>{part}</span>
          ),
        )}
      </span>
    );
  });
}

export function CodeBlockView({ snippet }: { snippet: ExamCodeSnippet }): JSX.Element {
  const lines = snippet.code.replace(/\r\n/g, '\n').split('\n');
  const langName = LANG_LABEL[snippet.language] ?? snippet.language;

  return (
    <figure
      dir="ltr"
      aria-label={`${langName} code snippet`}
      className="my-4 overflow-hidden rounded-xl border border-player-border bg-player text-left shadow-rest"
    >
      <figcaption className="flex items-center justify-between gap-3 border-b border-player-border bg-player-surface px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-player-border" />
            <span className="h-2.5 w-2.5 rounded-full bg-player-border" />
            <span className="h-2.5 w-2.5 rounded-full bg-cyan-brand/60" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-player-border bg-player-elevated px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-player-text">
            <IconCode size={12} className="text-cyan-brand" />
            <span>{langName}</span>
          </span>
        </div>
        <span className="font-mono text-[11px] font-medium tabular-nums text-player-muted">
          {lines.length} {lines.length === 1 ? 'line' : 'lines'}
        </span>
      </figcaption>
      <div className="overflow-x-auto py-3 font-mono text-[13px] leading-6 text-player-text sm:text-sm">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx} className="transition-colors duration-100 hover:bg-white/[0.04]">
                <td
                  aria-hidden="true"
                  className="w-10 select-none border-e border-player-border/60 pe-3 ps-3 text-right align-top text-xs tabular-nums text-player-muted/70"
                >
                  {idx + 1}
                </td>
                <td className="whitespace-pre pe-4 ps-4 align-top">
                  {line ? highlightLine(line) : ' '}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
