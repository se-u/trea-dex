import React from "react";

const INLINE_MD_REGEX =
  /(\*\*[^*\n]+?\*\*|`[^`\n]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*\s\n][^*\n]*?\*|https?:\/\/[^\s<>()]+[^\s<>().,;!?])/g;

function renderInlineMarkdown(text: string): React.ReactNode {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let keyIdx = 0;

  for (const match of text.matchAll(INLINE_MD_REGEX)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`md-${keyIdx++}`} className="font-semibold text-ink">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`md-${keyIdx++}`}
          className="px-1.5 py-0.5 rounded bg-surface border border-border text-mint font-mono text-[11px]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("[")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (linkMatch) {
        nodes.push(
          <a
            key={`md-${keyIdx++}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
            className="text-mint hover:underline font-mono text-[11px]"
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={`md-${keyIdx++}`} className="italic text-ink/90">
          {token.slice(1, -1)}
        </em>
      );
    } else if (/^https?:\/\//.test(token)) {
      nodes.push(
        <a
          key={`md-${keyIdx++}`}
          href={token}
          target="_blank"
          rel="noreferrer"
          className="text-mint hover:underline font-mono text-[11px] break-all"
        >
          {token}
        </a>
      );
    } else {
      nodes.push(token);
    }
    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : text;
}

function isPipeRow(line: string): boolean {
  const t = line.trim();
  return t.startsWith("|") && t.includes("|", 1);
}

function isTableSeparator(line: string): boolean {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = t.split("|").map((c) => c.trim());
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitPipeCells(line: string): string[] {
  const t = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return t.split("|").map((c) => c.trim());
}

export function formatMessageContent(content: string): React.ReactNode[] {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmedLine = line.trim();

    const fenceMatch = trimmedLine.match(/^(`{3,}|~{3,})\s*([a-zA-Z0-9_-]*)\s*$/);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1];
      const fenceChar = fenceMarker[0];
      const lang = fenceMatch[2] || "";
      const codeLines: string[] = [];
      let cursor = i + 1;
      while (cursor < lines.length) {
        const closeTrimmed = lines[cursor].trim();
        if (
          closeTrimmed.startsWith(fenceChar.repeat(fenceMarker.length)) &&
          new RegExp(`^${fenceChar}{${fenceMarker.length},}\\s*$`).test(closeTrimmed)
        ) {
          cursor++;
          break;
        }
        codeLines.push(lines[cursor]);
        cursor++;
      }
      nodes.push(
        <div
          key={`code-${i}`}
          className="my-1.5 rounded-lg bg-surface border border-border overflow-hidden"
        >
          {lang && (
            <div className="px-2.5 py-1 border-b border-border text-[10px] uppercase tracking-wider text-muted font-mono">
              {lang}
            </div>
          )}
          <pre className="p-2.5 overflow-x-auto text-[11px] leading-relaxed font-mono text-ink">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>
      );
      i = cursor;
      continue;
    }

    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmedLine)) {
      nodes.push(<hr key={`hr-${i}`} className="my-2 border-border" />);
      i++;
      continue;
    }

    const headingMatch = trimmedLine.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingSize =
        level === 1
          ? "text-sm font-bold text-ink mt-2 mb-1"
          : level === 2
            ? "text-[13px] font-semibold text-ink mt-2 mb-1"
            : "text-xs font-semibold text-mint mt-1.5 mb-0.5";
      nodes.push(
        <div key={`hd-${i}`} className={headingSize} role="heading" aria-level={level}>
          {renderInlineMarkdown(headingMatch[2])}
        </div>
      );
      i++;
      continue;
    }

    if (trimmedLine.startsWith("> ") || trimmedLine === ">") {
      const quoteLines: string[] = [];
      let cursor = i;
      while (cursor < lines.length) {
        const qTrim = lines[cursor].trim();
        if (!qTrim.startsWith(">")) break;
        quoteLines.push(qTrim.replace(/^>\s?/, ""));
        cursor++;
      }
      nodes.push(
        <blockquote
          key={`bq-${i}`}
          className="my-1.5 pl-2.5 border-l-2 border-mint/50 text-muted space-y-1"
        >
          {quoteLines.map((qLine, qIdx) =>
            qLine ? (
              <p key={qIdx} className="leading-relaxed">
                {renderInlineMarkdown(qLine)}
              </p>
            ) : (
              <div key={qIdx} className="h-1.5" />
            )
          )}
        </blockquote>
      );
      i = cursor;
      continue;
    }

    if (isPipeRow(line)) {
      let sepIdx = i + 1;
      while (sepIdx < lines.length && !lines[sepIdx].trim()) sepIdx++;

      if (sepIdx < lines.length && isPipeRow(lines[sepIdx]) && isTableSeparator(lines[sepIdx])) {
        const headers = splitPipeCells(line);
        const rows: string[][] = [];
        let cursor = sepIdx + 1;

        while (cursor < lines.length) {
          if (!lines[cursor].trim()) {
            let lookAhead = cursor + 1;
            while (lookAhead < lines.length && !lines[lookAhead].trim()) lookAhead++;
            if (lookAhead < lines.length && isPipeRow(lines[lookAhead])) {
              cursor = lookAhead;
              continue;
            }
            break;
          }
          if (!isPipeRow(lines[cursor])) break;
          if (!isTableSeparator(lines[cursor])) {
            rows.push(splitPipeCells(lines[cursor]));
          }
          cursor++;
        }

        nodes.push(
          <div key={`tbl-${i}`} className="my-2 overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-surface text-muted">
                <tr>
                  {headers.map((h, hIdx) => (
                    <th key={hIdx} className="px-2 py-1.5 font-semibold border-b border-border">
                      {renderInlineMarkdown(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-hover/50">
                    {headers.map((_, cIdx) => (
                      <td key={cIdx} className="px-2 py-1.5 text-ink">
                        {renderInlineMarkdown(row[cIdx] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

        i = cursor;
        continue;
      }
    }

    const orderedMatch = trimmedLine.match(/^(\d+)\.\s+(.+)$/);
    if (orderedMatch) {
      nodes.push(
        <div key={`ol-${i}`} className="flex items-start gap-1.5 leading-relaxed">
          <span className="text-mint font-mono text-[11px] shrink-0 mt-0.5">{orderedMatch[1]}.</span>
          <div className="min-w-0 flex-1">{renderInlineMarkdown(orderedMatch[2])}</div>
        </div>
      );
      i++;
      continue;
    }

    const isBullet =
      trimmedLine.startsWith("- ") ||
      trimmedLine.startsWith("* ") ||
      trimmedLine.startsWith("• ");

    if (isBullet) {
      nodes.push(
        <div key={`ul-${i}`} className="flex items-start gap-1.5 leading-relaxed">
          <span className="text-mint shrink-0">•</span>
          <div className="min-w-0 flex-1">{renderInlineMarkdown(trimmedLine.slice(2))}</div>
        </div>
      );
    } else if (!trimmedLine) {
      nodes.push(<div key={`sp-${i}`} className="h-1.5" />);
    } else {
      nodes.push(
        <p key={`p-${i}`} className="leading-relaxed">
          {renderInlineMarkdown(line)}
        </p>
      );
    }

    i++;
  }

  return nodes;
}

export function MessageMarkdown({ content }: { content: string }) {
  return <>{formatMessageContent(content)}</>;
}
