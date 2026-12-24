"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { getDueConcepts } from "@/lib/knowledge-graph";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import {
  subscribeImageAnnotatorOpen,
  type ImageAnnotatorRequest,
} from "@/lib/image-annotator-bus";
import { toast } from "sonner";
import type { WorkspaceModalContext } from "./workspace-types";

const ImageAnnotatorDialog = dynamic(
  () => import("@/components/harness/ImageAnnotatorDialog").then((m) => m.ImageAnnotatorDialog),
  { ssr: false },
);

const CommandPalette = dynamic(
  () => import("@/components/harness/CommandPalette").then((m) => m.CommandPalette),
  { ssr: false },
);
const SnoozedDialog = dynamic(
  () => import("@/components/harness/SnoozedDialog").then((m) => m.SnoozedDialog),
  { ssr: false },
);
const NotesDrawer = dynamic(
  () => import("@/components/harness/NotesDrawer").then((m) => m.NotesDrawer),
  { ssr: false },
);
const OnboardingModal = dynamic(
  () => import("@/components/harness/OnboardingModal").then((m) => m.OnboardingModal),
  { ssr: false },
);
const KnowledgeGraphDialog = dynamic(
  () => import("@/components/harness/KnowledgeGraphDialog").then((m) => m.KnowledgeGraphDialog),
  { ssr: false },
);
const HandoffDialog = dynamic(
  () => import("@/components/harness/HandoffDialog").then((m) => m.HandoffDialog),
  { ssr: false },
);
const CheckpointRevertDialog = dynamic(
  () => import("@/components/harness/CheckpointRevertDialog").then((m) => m.CheckpointRevertDialog),
  { ssr: false },
);
const AcpInspectorDrawer = dynamic(
  () => import("@/components/harness/AcpInspectorDrawer").then((m) => m.AcpInspectorDrawer),
  { ssr: false },
);
const SetupModal = dynamic(
  () => import("@/components/harness/SetupModal").then((m) => m.SetupModal),
  { ssr: false },
);
const UsageDialog = dynamic(
  () => import("@/components/harness/UsageDialog").then((m) => m.UsageDialog),
  { ssr: false },
);
const SettingsSheet = dynamic(
  () => import("@/components/harness/SettingsSheet").then((m) => m.SettingsSheet),
  { ssr: false },
);

export const WorkspaceModals = React.memo(function WorkspaceModals({
  ctx,
}: {
  ctx: WorkspaceModalContext;
}) {
  const [annotatorTarget, setAnnotatorTarget] = React.useState<ImageAnnotatorRequest | null>(null);

  React.useEffect(() => {
    return subscribeImageAnnotatorOpen((req) => setAnnotatorTarget(req));
  }, []);

  const {
    activeEffort,
    activeEfforts,
    activeModel,
    activeModels,
    activeProject,
    activeSessionId,
    agentId,
    agentSessions,
    agentStatuses,
    allWireEvents,
    cmdOpen,
    copyCommand,
    effectiveCwd,
    exportActiveTrackMarkdown,
    graphOpen,
    graphScope,
    handleAgentChange,
    handleForkAndRevert,
    handleHandoffConfirm,
    handleHttpProviderChange,
    handleKeybindsChange,
    handleLearnerProfileChange,
    handleRecheck,
    handleRevertOnly,
    handleSelectSession,
    handleUpdateKnowledgeGraph,
    handoffOpen,
    httpProviders,
    inspectorOpen,
    keybinds,
    knowledgeGraph,
    learnerProfile,
    notesOpen,
    onDeleteSession,
    onRestoreSession,
    onSnoozeSession,
    onboardingOpen,
    openNewDraft,
    probeErrors,
    probeHttpProvider,
    rechecking,
    revertTarget,
    revertingCheckpoint,
    runPrompt,
    scrollToTurn,
    selectedEfforts,
    selectedModels,
    sessions,
    setCmdOpen,
    setGraphOpen,
    setGraphScope,
    setHandoffOpen,
    setInspectorOpen,
    setLearningMode,
    setNotesOpen,
    setOnboardingOpen,
    setRevertTarget,
    setSelectedEfforts,
    setSelectedModels,
    setSettingsOpen,
    setSetupOpen,
    setShowCalibration,
    setSnoozedOpen,
    setUsageOpen,
    settingsOpen,
    initialSettingsSection,
    onSettingsOpenChange,
    setupOpen,
    snoozedOpen,
    turns,
    turnsByTrack,
    usageOpen,
  } = ctx;

  const snoozedSessions =
    cmdOpen || snoozedOpen
      ? sessions.filter(
          (s) =>
            s.snoozedUntil &&
            Date.parse(s.snoozedUntil) > Date.now() &&
            !s.archived &&
            !s.settled,
        )
      : [];

  return (
    <>
      {cmdOpen && (
        <CommandPalette
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          sessions={sessions}
          turnsByTrack={turnsByTrack}
          hasActiveTurns={turns.length > 0}
          onSelectSession={(trackId, turnId) => {
            handleSelectSession(trackId);
            if (turnId) {
              window.setTimeout(() => scrollToTurn(turnId), 120);
            }
          }}
          onExportTrack={exportActiveTrackMarkdown}
          onOpenNotes={() => setNotesOpen(true)}
          onOpenHandoff={() => setHandoffOpen(true)}
          onOpenKnowledgeGraph={() => {
            setGraphScope(turns.length > 0 && activeSessionId ? "track" : "all");
            setGraphOpen(true);
          }}
          onSelectAgent={handleAgentChange}
          dueReviewConcepts={getDueConcepts(knowledgeGraph)
            .filter((node) => !activeProject || node.projectIds.includes(activeProject.id))
            .map(({ label }) => label)}
          onRunTemplate={(mode, prompt) => {
            setLearningMode(mode);
            runPrompt(prompt, mode);
          }}
          onRecheckRuntimes={handleRecheck}
          onOpenInspector={() => setInspectorOpen(true)}
          onOpenSetup={() => setSetupOpen(true)}
          onOpenUsage={() => setUsageOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenSnoozed={() => setSnoozedOpen(true)}
          snoozedCount={snoozedSessions.length}
          onNewTrack={openNewDraft}
        />
      )}

      {snoozedOpen && (
        <SnoozedDialog
          open={snoozedOpen}
          onOpenChange={setSnoozedOpen}
          sessions={snoozedSessions}
          onWakeSession={onRestoreSession}
          onRescheduleSession={onSnoozeSession}
          onDeleteSession={onDeleteSession}
        />
      )}

      {notesOpen && (
        <NotesDrawer
          open={notesOpen}
          onOpenChange={setNotesOpen}
          projectPath={activeProject?.path}
        />
      )}

      {onboardingOpen && (
        <OnboardingModal
          open={onboardingOpen}
          onOpenChange={setOnboardingOpen}
          profile={learnerProfile}
          agentId={agentId}
          agentStatuses={agentStatuses}
          onComplete={(nextProfile) => {
            setShowCalibration(false);
            handleLearnerProfileChange(nextProfile);
            toast.success("Learner profile & tutoring prompt saved.");
          }}
          onOpenRuntimeSettings={() => setSettingsOpen(true)}
        />
      )}

      {graphOpen && (
        <KnowledgeGraphDialog
          open={graphOpen}
          onOpenChange={setGraphOpen}
          graph={knowledgeGraph}
          initialScope={graphScope}
          activeTrackId={activeSessionId}
          sessions={sessions}
          onUpdateGraph={handleUpdateKnowledgeGraph}
          onJumpToTurn={(trackId, turnId) => {
            handleSelectSession(trackId);
            if (turnId) {
              window.setTimeout(() => scrollToTurn(turnId), 120);
            }
          }}
          onStudyConcept={(mode, prompt) => {
            setLearningMode(mode);
            void runPrompt(prompt, mode);
          }}
        />
      )}

      {handoffOpen && (
        <HandoffDialog
          open={handoffOpen}
          onOpenChange={setHandoffOpen}
          fromAgentId={agentId}
          agentStatuses={agentStatuses}
          turnCount={turns.length}
          onConfirm={handleHandoffConfirm}
        />
      )}

      {Boolean(revertTarget) && (
        <CheckpointRevertDialog
          open={Boolean(revertTarget)}
          onOpenChange={(open) => {
            if (!open && !revertingCheckpoint) setRevertTarget(null);
          }}
          agentLabel={
            revertTarget ? ACP_AGENTS[revertTarget.turn.agentId].shortLabel : "This agent"
          }
          canRollback={
            revertTarget
              ? ACP_AGENTS[revertTarget.turn.agentId].capabilities.supportsRollback
              : false
          }
          reverting={revertingCheckpoint}
          onRevertOnly={() => void handleRevertOnly()}
          onForkAndRevert={() => void handleForkAndRevert()}
        />
      )}

      {inspectorOpen && (
        <AcpInspectorDrawer
          open={inspectorOpen}
          onOpenChange={setInspectorOpen}
          wireEvents={allWireEvents}
          agentStatuses={agentStatuses}
          cwd={effectiveCwd}
        />
      )}

      {setupOpen && (
        <SetupModal
          open={setupOpen}
          onOpenChange={(nextOpen) => {
            setSetupOpen(nextOpen);
            if (!nextOpen) setShowCalibration(false);
          }}
          agentId={agentId}
          onAgentChange={handleAgentChange}
          agentStatuses={agentStatuses}
          models={activeModels}
          model={activeModel || ""}
          onModelChange={(model) =>
            setSelectedModels((current) => ({ ...current, [agentId]: model }))
          }
          effort={activeEffort || ""}
          efforts={activeEfforts}
          onEffortChange={(effort) =>
            setSelectedEfforts((current) => ({ ...current, [agentId]: effort }))
          }
          rechecking={rechecking}
          onRecheck={handleRecheck}
          onCopyCommand={copyCommand}
          onComplete={(answers) => {
            setShowCalibration(false);
            if (answers.recall === "Quick quiz") setLearningMode("quiz");
            else if (answers.recall === "Teach-back") setLearningMode("feynman");
            else if (answers.recall === "Mini build") setLearningMode("code");
            else if (answers.depth === "Build with me") setLearningMode("code");
            toast.success(
              `Study setup saved${answers.depth ? ` · ${answers.depth}` : ""}${answers.recall ? ` · ${answers.recall}` : ""}`,
            );
          }}
        />
      )}

      {usageOpen && (
        <UsageDialog
          open={usageOpen}
          onOpenChange={setUsageOpen}
          turnsByTrack={turnsByTrack}
          activeTrackId={activeSessionId}
          agentStatuses={agentStatuses}
          onRefresh={handleRecheck}
        />
      )}

      {settingsOpen && (
        <SettingsSheet
          open={settingsOpen}
          onOpenChange={onSettingsOpenChange}
          initialSection={initialSettingsSection}
          agentStatuses={agentStatuses}
          probeErrors={probeErrors}
          handleRecheck={handleRecheck}
          copyCommand={copyCommand}
          agentSessions={agentSessions}
          selectedModels={selectedModels}
          selectedEfforts={selectedEfforts}
          onSelectedModelsChange={(m) => setSelectedModels(m)}
          onSelectedEffortsChange={(e) => setSelectedEfforts(e)}
          httpProviders={httpProviders}
          onHttpProviderChange={handleHttpProviderChange}
          onProbeHttpProvider={probeHttpProvider}
          keybinds={keybinds}
          onKeybindsChange={handleKeybindsChange}
          learnerProfile={learnerProfile}
          onLearnerProfileChange={handleLearnerProfileChange}
          onReplayWalkthrough={() => setOnboardingOpen(true)}
          onOpenUsage={() => setUsageOpen(true)}
          onOpenInspector={() => setInspectorOpen(true)}
        />
      )}

      {annotatorTarget && (
        <ImageAnnotatorDialog
          key={annotatorTarget.src}
          open
          onOpenChange={(nextOpen) => {
            if (!nextOpen) setAnnotatorTarget(null);
          }}
          src={annotatorTarget.src}
          alt={annotatorTarget.alt}
          filename={annotatorTarget.filename}
          replaceAttachmentIndex={annotatorTarget.replaceAttachmentIndex}
        />
      )}
    </>
  );
});
