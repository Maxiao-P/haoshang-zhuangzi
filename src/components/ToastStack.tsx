import { useToastStore } from '../stores/useToastStore';
export function ToastStack() {
  const { items, dismiss } = useToastStore();
  return (
    <div className="toast-stack" role="status">
      {items.map((t) => (
        <div key={t.id} className="toast-item row">
          <button onClick={() => dismiss(t.id)}>{t.message}</button>
          {t.action && (
            <button
              onClick={() => {
                dismiss(t.id);
                t.action?.onClick();
              }}
            >
              <u>{t.action.label}</u>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
