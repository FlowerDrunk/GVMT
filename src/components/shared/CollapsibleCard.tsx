import type { ReactNode } from "react";

export function CollapsibleCard({
  cardId,
  title,
  collapsed,
  onToggle,
  children,
}: {
  cardId: string;
  title: string;
  collapsed: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="collapsible-card" data-card-id={cardId} data-collapsed={collapsed}>
      <h3 className="card-heading">
        <button
          className="card-collapse-toggle"
          type="button"
          onClick={() => onToggle(cardId)}
          aria-expanded={!collapsed}
          aria-label={title}
        >
          <svg
            className={`card-chevron ${collapsed ? "collapsed" : ""}`}
            width="11" height="11" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5" aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
          <span>{title}</span>
        </button>
      </h3>
      {collapsed ? null : <div className="card-body">{children}</div>}
    </div>
  );
}
