import { format, formatDistanceToNow } from "date-fns";

// "5 minutes ago" or "in 3 minutes".
const formatRelativeTime = (date: Date | string) => {
  return formatDistanceToNow(new Date(date), { addSuffix: true });
};
const formatDate = (date: Date | string) => format(new Date(date), "MMM d, yyyy");
const formatDateTime = (date: Date | string) => format(new Date(date), "MMM d, yyyy HH:mm:ss");
const formatDuration = (durationMs: number | null): string | null => {
  if (durationMs === null) return null;

  return durationMs < 1000 ? `${durationMs} ms` : `${(durationMs / 1000).toFixed(1)} s`;
};

export { formatRelativeTime, formatDate, formatDateTime, formatDuration };
