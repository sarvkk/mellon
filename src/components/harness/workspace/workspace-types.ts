import type { useMellonWorkspace } from "./useMellonWorkspace";

type Workspace = ReturnType<typeof useMellonWorkspace>;

export type WorkspaceModalContext = Workspace["modalContext"];
export type WorkspaceShellContext = Workspace["shellContext"];
