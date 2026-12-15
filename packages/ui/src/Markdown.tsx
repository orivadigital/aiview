import { memo, type ReactNode, useMemo } from 'react';
import { highlight } from './highlight';
import { type Block, type Inline, type ListItem, readMarkdown } from './markdown';
import { linkOpener } from './Scene';

/** What an agent wrote, set as the formatted text it meant. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const tree = useMemo(() => readMarkdown(text), [text]);
  return <div className="av-md">{tree.map(block)}</div>;
});

function block(node: Block, key: number): ReactNode {
  switch (node.type) {
    case 'heading': {
      const Tag = (['h3', 'h4', 'h5'] as const)[node.level - 1] ?? 'h5';
      return <Tag key={key}>{node.content.map(inline)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{node.content.map(inline)}</p>;
    case 'code':
      return (
        <pre key={key} data-language={node.language || undefined}>
          <code>
            {node.text.split('\n').map((line, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional
              <span key={at}>
                {highlight(line, node.language).map((token, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: tokens are positional
                  <span key={index} data-token={token.kind}>
                    {token.text}
                  </span>
                ))}
                {'\n'}
              </span>
            ))}
          </code>
        </pre>
      );
    case 'quote':
      return <blockquote key={key}>{node.children.map(block)}</blockquote>;
    case 'rule':
      return <hr key={key} />;
    case 'list': {
      const items = node.items.map(item);
      return node.ordered ? (
        <ol key={key} start={node.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'table':
      return (
        <div key={key} className="av-md-table">
          <table>
            <thead>
              <tr>
                {node.head.map((cell, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                  <th key={at}>{cell.map(inline)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {node.rows.map((row, at) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                <tr key={at}>
                  {row.map((cell, column) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                    <td key={column}>{cell.map(inline)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function item(node: ListItem, key: number): ReactNode {
  return (
    <li
      key={key}
      data-task={node.checked === undefined ? undefined : node.checked ? 'done' : 'todo'}
    >
      {node.content.map(inline)}
      {node.children.map(block)}
    </li>
  );
}

function inline(node: Inline, key: number): ReactNode {
  switch (node.type) {
    case 'text':
      return node.text;
    case 'strong':
      return <strong key={key}>{node.children.map(inline)}</strong>;
    case 'em':
      return <em key={key}>{node.children.map(inline)}</em>;
    case 'strike':
      return <s key={key}>{node.children.map(inline)}</s>;
    case 'code':
      return <code key={key}>{node.text}</code>;
    case 'link': {
      const open = linkOpener();
      // Where links cannot leave the window, the words stay and the address is on hover.
      if (!open)
        return (
          <span key={key} title={node.url}>
            {node.children.map(inline)}
          </span>
        );
      return (
        <button
          key={key}
          type="button"
          className="av-md-link"
          title={node.url}
          onClick={() => open(node.url)}
        >
          {node.children.map(inline)}
        </button>
      );
    }
  }
}
