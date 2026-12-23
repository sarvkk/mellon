export type DesktopUpdaterStatus =
  | "unsupported"
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "downloaded"
  | "not-available"
  | "error";

export interface DesktopUpdaterState {
  supported: boolean;
  status: DesktopUpdaterStatus;
  currentVersion: string;
  version: string | null;
  percent: number | null;
  message: string | null;
  checkedAt: string | null;
}

export interface MellonDesktopBridge {
  isDesktop: boolean;
  platform: string;
  notify: (payload: { title: string; body: string }) => Promise<boolean>;
  getVersion: () => Promise<string>;
  updaterStatus?: () => Promise<DesktopUpdaterState>;
  checkForUpdater?: () => Promise<DesktopUpdaterState>;
  installUpdater?: () => Promise<DesktopUpdaterState>;
  onUpdaterState?: (handler: (state: DesktopUpdaterState) => void) => () => void;
}

declare global {
  interface Window {
    mellonDesktop?: MellonDesktopBridge;
  }
}
