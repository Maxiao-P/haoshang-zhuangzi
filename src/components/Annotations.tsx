import type { BuiltinAnnotation } from '../types/contracts';
export function Annotations({ items }: { items: BuiltinAnnotation[] }) {
  return (
    !!items?.length && (
      <div className="terms">
        <h3>逐字精注</h3>
        {items.map((item, i) => (
          <div key={i}>
            <strong>{item.term}</strong>
            <span>{item.text}</span>
          </div>
        ))}
      </div>
    )
  );
}
