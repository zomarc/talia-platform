import React, { useMemo } from 'react';
import { parseMarkdown } from '../../lib/markdownLite.js';

const Inline = ({ tokens }) => (
  <>
    {(tokens || []).map((token, index) => {
      if (token.type === 'text') return <React.Fragment key={index}>{token.text}</React.Fragment>;
      if (token.type === 'strong') return <strong key={index}>{token.text}</strong>;
      if (token.type === 'em') return <em key={index}>{token.text}</em>;
      if (token.type === 'code') return <code key={index}>{token.text}</code>;
      if (token.type === 'link') {
        return (
          <a key={index} href={token.href} target="_blank" rel="noreferrer">
            {token.text}
          </a>
        );
      }
      return <React.Fragment key={index}>{token.text || ''}</React.Fragment>;
    })}
  </>
);

const ListItems = ({ items, ordered }) => {
  const Tag = ordered ? 'ol' : 'ul';
  return (
    <Tag>
      {(items || []).map((item, index) => {
        const nested = item?.children;
        const nestedList = nested && (nested.type === 'ul' || nested.type === 'ol')
          ? nested
          : null;
        return (
          <li key={index}>
            <Inline tokens={item.inlines || item} />
            {nestedList
              ? <ListItems items={nestedList.items} ordered={nestedList.type === 'ol'} />
              : null}
          </li>
        );
      })}
    </Tag>
  );
};

const MarkdownBlock = ({ block }) => {
  if (!block) return null;
  if (block.type === 'hr') return <hr />;
  if (block.type === 'code') {
    return (
      <pre>
        <code>{block.text}</code>
      </pre>
    );
  }
  if (block.type === 'ul' || block.type === 'ol') {
    return <ListItems items={block.items} ordered={block.type === 'ol'} />;
  }
  if (block.type === 'table') {
    return (
      <table>
        <thead>
          <tr>
            {(block.header || []).map((cell, index) => (
              <th key={index}><Inline tokens={cell} /></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(block.rows || []).map((row, rowIndex) => (
            <tr key={rowIndex}>
              {(row || []).map((cell, cellIndex) => (
                <td key={cellIndex}><Inline tokens={cell} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (block.type === 'quote') {
    return (
      <blockquote>
        <Inline tokens={block.inlines || []} />
      </blockquote>
    );
  }
  const Tag = /^h[1-4]$/.test(block.type) ? block.type : 'p';
  return (
    <Tag>
      <Inline tokens={block.inlines || []} />
    </Tag>
  );
};

/**
 * Plain-language user guide for a report.
 * Gate with `useReportShellOptions` → `showUserGuide` (`VIEW_USER_GUIDE`, default off).
 * Keep mounted when hidden so the Views toggle does not remount.
 */
export default function ReportUserGuide({
  visible,
  markdown = '',
  title = 'User guide',
  as: Tag = 'section',
  className = '',
  ...rest
}) {
  const blocks = useMemo(() => parseMarkdown(markdown), [markdown]);
  const combined = ['talia-report-user-guide', className].filter(Boolean).join(' ');
  return (
    <Tag
      className={combined}
      hidden={!visible}
      aria-hidden={!visible}
      aria-label="User guide"
      {...rest}
    >
      {title ? <h3 className="talia-report-user-guide__title">{title}</h3> : null}
      <div className="talia-report-user-guide__body">
        {blocks.length ? (
          blocks.map((block, index) => (
            <MarkdownBlock key={`${block.type}-${index}`} block={block} />
          ))
        ) : (
          <p>No guide is available for this report yet.</p>
        )}
      </div>
    </Tag>
  );
}
