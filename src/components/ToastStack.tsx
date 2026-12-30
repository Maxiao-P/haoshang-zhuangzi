import { useToastStore } from '../stores/useToastStore';
export function ToastStack() {
  const { items, dismiss } = useToastStore();
  return (
    <div className="toast-stack" role="status">
      {items.map((t) => (
        <button key={t.id} className="toast-item" onClick={() => dismiss(t.id)}>
          {t.message}
        </button>
      ))}
    </div>
  );
}
