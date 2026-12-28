export const reminderKey = "mellon:review-time";
const lastKey = "mellon:last-reminder";

export function reminderDay(
  time: string | null,
  now: Date,
  previous: string | null,
) {
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
  return day !== previous && now.toTimeString().slice(0, 5) >= time
    ? day
    : null;
}

// Hold one origin-wide lock across the fresh queue read and delivery.
export async function remind(
  storage: Storage,
  project: string | undefined,
  enabled: () => boolean,
  send: (count: number) => Promise<boolean>,
  now = () => new Date(),
) {
  const today = () =>
    reminderDay(storage.getItem(reminderKey), now(), storage.getItem(lastKey));
  const day = today();
  if (!day || !enabled()) return;
  const query = project
    ? "?" + new URLSearchParams({ projectId: project })
    : "";
  const response = await fetch("/api/review/triage" + query, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return;
  const count = (await response.json()).triage?.totalDue;
  if (
    !Number.isSafeInteger(count) ||
    count <= 0 ||
    !enabled() ||
    today() !== day
  )
    return;
  storage.setItem(lastKey, day);
  if (!(await send(count))) storage.removeItem(lastKey);
}
