/**
 * Draws a Mermaid block the way Cursor's Markdown preview does.
 * The source stays in the document; this only renders it.
 *
 * Mermaid’s native click-tooltip (`div.mermaidTooltip`, pale #ffffde) is
 * appended to document.body and often sticks after zoom/scroll/re-render
 * because mouseout never fires on the old node. Suppress it here for every
 * Mermaid host (Documents, Data Lineage, Architecture, …).
 */

import React, { useEffect, useId, useRef, useState } from 'react';

const configure = async (securityLevel = 'strict') => {
  const mermaid = (await import('mermaid')).default;
  // Always re-initialize: PDF export and Document Repository share the singleton
  // and may flip securityLevel / themeVariables between renders.
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel,
    fontFamily: 'inherit',
    suppressErrorRendering: true,
  });
  return mermaid;
};

/** Hide / empty Mermaid’s body-level tooltip portal. */
export function clearMermaidNativeTooltips() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.mermaidTooltip').forEach((el) => {
    el.style.opacity = '0';
    el.style.display = 'none';
    el.textContent = '';
  });
}

/**
 * Mermaid `click id cb "tip"` stamps title= on nodes; setupToolTips reads that
 * on mouseover. Strip titles after bind so the pale body tooltip never opens.
 */
function disarmMermaidNodeTooltips(host) {
  if (!host) return;
  host.querySelectorAll('g.node[title]').forEach((el) => {
    el.removeAttribute('title');
  });
}

/**
 * @param {string} source
 * @param {'strict'|'loose'|'antiscript'} [securityLevel='strict']
 *   Use `loose` when the diagram includes Mermaid `click` callbacks.
 */
const MermaidDiagram = ({ source, securityLevel = 'strict' }) => {
  const reactId = useId().replace(/:/g, '');
  const hostRef = useRef(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState('');
  const bindFunctionsRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setSvg('');
    setError('');
    bindFunctionsRef.current = null;
    clearMermaidNativeTooltips();
    configure(securityLevel)
      .then((mermaid) => mermaid.render(`pd-mermaid-${reactId}`, String(source || '')))
      .then((result) => {
        if (cancelled) return;
        bindFunctionsRef.current = result?.bindFunctions || null;
        setSvg(result?.svg || '');
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'This diagram could not be drawn');
      });
    return () => {
      cancelled = true;
      clearMermaidNativeTooltips();
    };
  }, [source, reactId, securityLevel]);

  useEffect(() => {
    if (!svg || !hostRef.current) return undefined;
    if (bindFunctionsRef.current) {
      try {
        bindFunctionsRef.current(hostRef.current);
      } catch {
        // Ignore bind failures; DOM click fallback may still work for lineage.
      }
    }
    disarmMermaidNodeTooltips(hostRef.current);
    clearMermaidNativeTooltips();

    const host = hostRef.current;
    const dismiss = () => clearMermaidNativeTooltips();
    host.addEventListener('pointerleave', dismiss);
    host.addEventListener('wheel', dismiss, { passive: true });
    window.addEventListener('scroll', dismiss, true);
    return () => {
      host.removeEventListener('pointerleave', dismiss);
      host.removeEventListener('wheel', dismiss);
      window.removeEventListener('scroll', dismiss, true);
      clearMermaidNativeTooltips();
    };
  }, [svg]);

  if (error) {
    return (
      <pre className="lang-mermaid">
        <span className="pd-code-lang">Diagram</span>
        <code>{source}</code>
      </pre>
    );
  }
  if (!svg) return <p className="pd-mermaid pd-mermaid--pending">Drawing diagram…</p>;
  return (
    <div
      ref={hostRef}
      className="pd-mermaid"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
};

export default MermaidDiagram;
