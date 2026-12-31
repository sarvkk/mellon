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
  customTitlebar?: boolean;
  notify: (payload: { title: string; body: string; drill?: boolean }) => Promise<boolean>;
  getVersion: () => Promise<string>;
  updaterStatus?: () => Promise<DesktopUpdaterState>;
  checkForUpdater?: () => Promise<DesktopUpdaterState>;
  installUpdater?: () => Promise<DesktopUpdaterState>;
  onUpdaterState?: (handler: (state: DesktopUpdaterState) => void) => () => void;
  minimizeWindow?: () => Promise<void>;
  toggleMaximizeWindow?: () => Promise<boolean>;
  closeWindow?: () => Promise<void>;
  isWindowMaximized?: () => Promise<boolean>;
  onWindowMaximizedChange?: (handler: (maximized: boolean) => void) => () => void;
  isWindowFullScreen?: () => Promise<boolean>;
  onWindowFullScreenChange?: (handler: (fullScreen: boolean) => void) => () => void;
  setWindowTheme?: (payload: { backgroundColor: string; dark: boolean }) => Promise<void>;
  saveFile?: (payload: {
    filename: string;
    data: string;
    encoding: "utf8" | "base64";
  }) => Promise<
    | { status: "saved"; filePath: string }
    | { status: "canceled" }
    | { status: "error"; error: string }
  >;
}

declare global {
  interface Window {
    mellonDesktop?: MellonDesktopBridge;
  }
}
