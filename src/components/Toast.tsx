import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

export type ToastItem = {
  id: string
  message: string
  kind: 'info' | 'success' | 'error'
}

export default function Toasts({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: string) => void }) {
  if (!items.length) return null
  return (
    <div className="toasts">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.kind}`}>
          <span className="ico">
            {item.kind === 'error' ? (
              <AlertCircle size={15} color="#f87171" />
            ) : item.kind === 'success' ? (
              <CheckCircle2 size={15} color="#4ade80" />
            ) : (
              <Info size={15} color="#a78bfa" />
            )}
          </span>
          <div style={{ flex: 1 }}>{item.message}</div>
          <button
            onClick={() => onDismiss(item.id)}
            style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', padding: 0 }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
