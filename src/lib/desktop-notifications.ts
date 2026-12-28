export const DESKTOP_NOTIFICATIONS_KEY = "mellon:desktop-notifications";
export const DESKTOP_NOTIFICATIONS_EVENT = "mellon:desktop-notifications-change";

export function areDesktopNotificationsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DESKTOP_NOTIFICATIONS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setDesktopNotificationsEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DESKTOP_NOTIFICATIONS_KEY, enabled ? "on" : "off");
  } catch {
    // ignore storage errors
  }
  if (enabled && !window.mellonDesktop && "Notification" in window) {
    if (Notification.permission === "default") {
      void Notification.requestPermission();
    }
  }
  window.dispatchEvent(
    new CustomEvent(DESKTOP_NOTIFICATIONS_EVENT, { detail: { enabled } }),
  );
}

export async function sendDesktopNotification(title: string, body: string, drill = false): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (!areDesktopNotificationsEnabled()) return false;
  if (window.mellonDesktop) {
    try {
      return await window.mellonDesktop.notify({ title, body, drill });
    } catch {
      return false;
    }
  }
  if ("Notification" in window && Notification.permission === "granted") {
    try {
      const notification = new Notification(title, { body, icon: "/brand/app-icon.png" });
      if (drill) notification.onclick = () => {
        window.focus();
        window.dispatchEvent(new Event("mellon:open-review"));
        notification.close();
      };
      return Boolean(notification);
    } catch {
      return false;
    }
  }
  return false;
}
