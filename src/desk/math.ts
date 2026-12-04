// Ported from Ari (github.com/nichochar/ari, src/Markdown.tsx at d6362e8, MIT): astryx's Markdown reads $...$ and $$...$$ only,
// so \(...\) and \[...\] from the model would show as raw text. Code spans and fences pass through untouched.
// One change: inline math is trimmed, since astryx reads `$ x $` with inner spaces as text.
function isEscaped(source: string, position: number) {
  let slashes = 0;
  while (position > 0 && source[--position] === '\\') slashes++;
  return slashes % 2 === 1;
}

function closingRun(source: string, from: number, marker: string, length: number) {
  for (let position = from; position < source.length; position++) {
    if (source[position] !== marker || (marker === '$' && isEscaped(source, position))) continue;
    let end = position + 1;
    while (source[end] === marker) end++;
    if (end - position === length) return end;
    position = end - 1;
  }
  return -1;
}

function displayMath(source: string, position: number, math: string) {
  const line = source.slice(source.lastIndexOf('\n', position - 1) + 1, position);
  // Continue the current list/quote rather than ending it when inserting a block.
  const prefix = /^(?:[ \t]*>[ \t]?)*[ \t]*(?:(?:[-+*]|\d+[.)])[ \t]+)?/.exec(line)![0]
    .replace(/[^\s>]/g, ' ');
  const body = math.split('\n').map(line => prefix && line.startsWith(prefix) ? line.slice(prefix.length) : line)
    .join('\n').trim().split('\n').map(line => prefix + line).join('\n');
  return `\n${prefix}\n${prefix}$$\n${body}\n${prefix}$$\n${prefix}\n${prefix}`;
}

export function normalizeMathDelimiters(source: string): string {
  let result = '';
  for (let position = 0; position < source.length;) {
    // Consume whole fenced blocks, including an unfinished final block.
    if (position === 0 || source[position - 1] === '\n') {
      const indentedCode = /^(?: {4}|\t)[^\n]*(?:\n|$)/.exec(source.slice(position));
      if (indentedCode) {
        result += indentedCode[0];
        position += indentedCode[0].length;
        continue;
      }
      const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*(?:\n|$)/.exec(source.slice(position));
      if (fence) {
        const start = position + fence[0].length;
        const closing = new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}[ \\t]*(?:\\r?\\n|$)`, 'gm');
        closing.lastIndex = start;
        const match = closing.exec(source);
        const end = match ? match.index + match[0].length : source.length;
        result += source.slice(position, end);
        position = end;
        continue;
      }
    }

    const marker = source[position];
    if (marker === '`' || marker === '$') {
      let end = position + 1;
      while (source[end] === marker) end++;
      const closing = closingRun(source, end, marker, end - position);
      if (marker === '$' && end - position === 2 && closing !== -1) {
        const math = source.slice(end, closing - 2);
        const line = source.slice(source.lastIndexOf('\n', position - 1) + 1, position);
        const standalone = /^[\t >]*$/.test(line) && /^[\t ]*\r?\n/.test(math)
          && /\r?\n[\t >]*$/.test(math) && /^[\t ]*(?:\r?\n|$)/.test(source.slice(closing));
        if (math.includes('\n') && !standalone) {
          result += displayMath(source, position, math);
          position = closing;
          continue;
        }
      }
      // Unmatched punctuation is ordinary Markdown, not a protected span.
      if (closing !== -1) end = closing;
      result += source.slice(position, end);
      position = end;
      continue;
    }

    if (marker === '\\') {
      const delimiter = source[position + 1];
      if (delimiter === '(' || delimiter === '[') {
        const closing = delimiter === '(' ? '\\)' : '\\]';
        let end = source.indexOf(closing, position + 2);
        while (end !== -1 && isEscaped(source, end)) end = source.indexOf(closing, end + 2);
        if (end !== -1) {
          const math = source.slice(position + 2, end);
          // Display delimiters need their own Markdown block, even in prose.
          result += delimiter === '(' ? `$${math.trim()}$` : displayMath(source, position, math);
          position = end + 2;
          continue;
        }
      }
      // Preserve escaped punctuation and paired backslashes verbatim.
      result += source.slice(position, position + 2);
      position += 2;
      continue;
    }

    result += marker;
    position++;
  }
  return result;
}
