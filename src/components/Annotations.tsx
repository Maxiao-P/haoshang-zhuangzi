import { Fragment } from 'react';
import type { BuiltinAnnotation } from '../types/contracts';

export function renderEmphasis(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={idx} style={{ fontWeight: 600 }}>
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

export function Annotations({ items }: { items: BuiltinAnnotation[] }) {
  return (
    !!items?.length && (
      <div className="terms">
        <h3>逐字精注</h3>
        {items.map((item, i) => (
          <div key={i}>
            <strong>{item.term}</strong>
            <span>{renderEmphasis(item.text)}</span>
          </div>
        ))}
      </div>
    )
  );
}
