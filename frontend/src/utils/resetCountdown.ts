import { useEffect, useState } from 'react';

export function formatMsCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    seconds
  ).padStart(2, '0')}`;
}

export function useResetCountdown(nextResetUtcIso: string | null): string | null {
  const [label, setLabel] = useState<string | null>(() => {
    if (!nextResetUtcIso) return null;
    const diff = Date.parse(nextResetUtcIso) - Date.now();
    return Number.isFinite(diff) ? formatMsCountdown(diff) : null;
  });

  useEffect(() => {
    if (!nextResetUtcIso) {
      setLabel(null);
      return;
    }

    const targetMs = Date.parse(nextResetUtcIso);
    if (!Number.isFinite(targetMs)) {
      setLabel(null);
      return;
    }

    const update = () => {
      setLabel(formatMsCountdown(targetMs - Date.now()));
    };

    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [nextResetUtcIso]);

  return label;
}
