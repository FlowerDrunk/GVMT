import { useCallback, useState } from "react";

export const CARD_IDS = ["repo-summary", "file-browser", "status", "operation"] as const;
export type CardId = (typeof CARD_IDS)[number];

export function useCardCollapse() {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const setCollapsedFor = useCallback((id: string, value: boolean) => {
    setCollapsed((prev) => ({ ...prev, [id]: value }));
  }, []);

  return { collapsed, toggle, setCollapsedFor };
}
