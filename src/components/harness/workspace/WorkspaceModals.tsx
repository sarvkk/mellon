"use client";

import * as React from "react";
import { getDueConcepts } from "@/lib/knowledge-graph";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import { AcpInspectorDrawer } from "@/components/harness/AcpInspectorDrawer";
import { CheckpointRevertDialog } from "@/components/harness/CheckpointRevertDialog";
import { CommandPalette } from "@/components/harness/CommandPalette";
import { HandoffDialog } from "@/components/harness/HandoffDialog";
import { KnowledgeGraphDialog } from "@/components/harness/KnowledgeGraphDialog";
import { NotesDrawer } from "@/components/harness/NotesDrawer";
import { OnboardingModal } from "@/components/harness/OnboardingModal";
import { SettingsSheet } from "@/components/harness/SettingsSheet";
import { SetupModal } from "@/components/harness/SetupModal";
import { SnoozedDialog } from "@/components/harness/SnoozedDialog";
import { UsageDialog } from "@/components/harness/UsageDialog";
import { toast } from "sonner";
import type { WorkspaceModalContext } from "./workspace-types";

export function WorkspaceModals({ ctx }: { ctx: WorkspaceModalContext }) {
  const { activeEffort, activeEfforts, activeModel, activeModels, activeProject, activeSessionId, agentId, agentSessions, agentStatuses, allWireEvents, cmdOpen, copyCommand, effectiveCwd, exportActiveTrackMarkdown, graphOpen, graphScope, handleAgentChange, handleForkAndRevert, handleHandoffConfirm, handleHttpProviderChange, handleKeybindsChange, handleLearnerProfileChange, handleRecheck, handleRevertOnly, handleSelectSession, handleUpdateKnowledgeGraph, handoffOpen, httpProviders, inspectorOpen, keybinds, knowledgeGraph, learnerProfile, notesOpen, onDeleteSession, onRestoreSession, onSnoozeSession, onboardingOpen, openNewDraft, probeErrors, probeHttpProvider, rechecking, revertTarget, revertingCheckpoint, runPrompt, scrollToTurn, selectedEfforts, selectedModels, sessions, setCmdOpen, setGraphOpen, setGraphScope, setHandoffOpen, setInspectorOpen, setLearningMode, setNotesOpen, setOnboardingOpen, setRevertTarget, setSelectedEfforts, setSelectedModels, setSettingsOpen, setSetupOpen, setShowCalibration, setSnoozedOpen, setUsageOpen, settingsOpen, initialSettingsSection, onSettingsOpenChange, setupOpen, snoozedOpen, turns, turnsByTrack, usageOpen } = ctx;

  return (
    <>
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
        onOpenKnowledgeGraph={() => {
          setGraphScope(turns.length > 0 && activeSessionId ? "track" : "all");
          setGraphOpen(true);
        }}
        onSelectAgent={handleAgentChange}
        dueReviewConcepts={cmdOpen
          ? getDueConcepts(knowledgeGraph)
            .filter((node) => !activeProject || node.projectIds.includes(activeProject.id))
            .map(({ label }) => label)
          : []}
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
        snoozedCount={
          sessions.filter(
            (s) =>
              s.snoozedUntil &&
              Date.parse(s.snoozedUntil) > Date.now() &&
              !s.archived &&
              !s.settled,
          ).length
        }
        onNewTrack={openNewDraft}
      />

      <SnoozedDialog
        open={snoozedOpen}
        onOpenChange={setSnoozedOpen}
        sessions={sessions.filter(
          (s) =>
            s.snoozedUntil &&
            Date.parse(s.snoozedUntil) > Date.now() &&
            !s.archived &&
            !s.settled,
        )}
        onWakeSession={onRestoreSession}
        onRescheduleSession={onSnoozeSession}
        onDeleteSession={onDeleteSession}
      />

      <NotesDrawer
        open={notesOpen}
        onOpenChange={setNotesOpen}
        projectPath={activeProject?.path}
      />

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

      <HandoffDialog
        open={handoffOpen}
        onOpenChange={setHandoffOpen}
        fromAgentId={agentId}
        agentStatuses={agentStatuses}
        turnCount={turns.length}
        onConfirm={handleHandoffConfirm}
      />

      <CheckpointRevertDialog
        open={Boolean(revertTarget)}
        onOpenChange={(open) => {
          if (!open && !revertingCheckpoint) setRevertTarget(null);
        }}
        agentLabel={
          revertTarget ? ACP_AGENTS[revertTarget.turn.agentId].shortLabel : "This agent"
        }
        canRollback={
          revertTarget ? ACP_AGENTS[revertTarget.turn.agentId].capabilities.supportsRollback : false
        }
        reverting={revertingCheckpoint}
        onRevertOnly={() => void handleRevertOnly()}
        onForkAndRevert={() => void handleForkAndRevert()}
      />

      <AcpInspectorDrawer
        open={inspectorOpen}
        onOpenChange={setInspectorOpen}
        wireEvents={allWireEvents}
        agentStatuses={agentStatuses}
        cwd={effectiveCwd}
      />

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

      <UsageDialog
        open={usageOpen}
        onOpenChange={setUsageOpen}
        turnsByTrack={turnsByTrack}
        activeTrackId={activeSessionId}
        agentStatuses={agentStatuses}
        onRefresh={handleRecheck}
      />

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
    </>
  );
}
