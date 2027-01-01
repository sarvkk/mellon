"use client";

import { WorkspaceTour } from "./WorkspaceTour";
import { analyticsNoticeKey } from "../AnalyticsConsent";
import * as React from "react";
import dynamic from "next/dynamic";
import { mergeConceptsIntoGraph } from "@/lib/knowledge-graph";
import { ACP_AGENTS } from "@/lib/acp/protocol";
import {
  subscribeImageAnnotatorOpen,
  type ImageAnnotatorRequest,
} from "@/lib/image-annotator-bus";
import { subscribeStudyNoteOpen } from "@/lib/note-link-bus";
import { toast } from "sonner";
import type { WorkspaceModalContext } from "./workspace-types";

const WeeklyReview = dynamic(() => import("../WeeklyReview").then(m => m.WeeklyReview), { ssr: false });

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
const OfflineExercise = dynamic(() => import("./OfflineExercise").then(m => m.OfflineExercise), { ssr: false });
const KnowledgeGraphDialog = dynamic(
  () => import("@/components/harness/KnowledgeGraphDialog").then((m) => m.KnowledgeGraphDialog),
  { ssr: false },
);
const StudyPacksDialog = dynamic(
  () => import("@/components/harness/StudyPacksDialog").then((m) => m.StudyPacksDialog),
  { ssr: false },
);
const ScarTissueCardDialog = dynamic(
  () => import("@/components/harness/ScarTissueCardDialog").then((m) => m.ScarTissueCardDialog),
  { ssr: false },
);
const MicroDrillDialog = dynamic(
  () => import("@/components/harness/MicroDrillDialog").then((m) => m.MicroDrillDialog),
  { ssr: false },
);
const ForgotAuditDialog = dynamic(
  () => import("@/components/harness/ForgotAuditDialog").then((m) => m.ForgotAuditDialog),
  { ssr: false },
);
const LiveLabDialog = dynamic(
  () => import("@/components/harness/LiveLabDialog").then((m) => m.LiveLabDialog),
  { ssr: false },
);
const FlightSimDialog = dynamic(
  () => import("@/components/harness/FlightSimDialog").then((m) => m.FlightSimDialog),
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
  const { activeLiveLab, setActiveLiveLab, openLab } = ctx;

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
    graphConceptId,
    packsOpen,
    scarCardOpen,
    auditOpen,
    microDrillOpen,
    flightSimOpen,
    setPacksOpen,
    setScarCardOpen,
    setReaderOpen,
    setAuditOpen,
    setMicroDrillOpen,
    setFlightSimOpen,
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
    learningMode,
    notesOpen,
    onDeleteSession,
    onRestoreSession,
    onSnoozeSession,
    onboarding,
    openNewDraft,
    probeErrors,
    probeHttpProvider,
    projects,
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
    setGraphConceptId,
    setHandoffOpen,
    setInspectorOpen,
    setLearningMode,
    setNotesOpen,
    setOnboarding,
    setRevertTarget,
    setSelectedEfforts,
    setSelectedModels,
    setSettingsOpen,
    setSetupOpen,
    setShowCalibration,
    setSnoozedOpen,
    setUsageOpen,
    settingsOpen,
    setupOpen,
    snoozedOpen,
    turns,
    turnsByTrack,
    usageOpen,
  } = ctx;

  const [requestedNoteName, setRequestedNoteName] = React.useState<string | null>(null);
  React.useEffect(() => {
    return subscribeStudyNoteOpen((filename) => {
      setRequestedNoteName(filename);
      setNotesOpen(true);
    });
  }, [setNotesOpen]);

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

  const closeOnboarding = () => {
    setOnboarding(null);
    ctx.focusPrompt();
  };
  return (
    <>
      {onboarding === "exercise" && <OfflineExercise onClose={closeOnboarding} />}
      {onboarding === "tour" && (
        <WorkspaceTour
          paused={ctx.modelPickerOpen || settingsOpen || cmdOpen || packsOpen || microDrillOpen || ctx.weeklyOpen}
          mode={learningMode}
          sidebarCollapsed={ctx.sidebarCollapsed}
          onUseExample={ctx.onUseTourExample}
          onOpenSettings={ctx.openConnectionSettings}
          onClose={closeOnboarding}
        />
      )}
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
          onOpenKnowledgeGraph={(conceptId) => {
            setGraphConceptId(conceptId ?? null);
            setGraphScope("all");
            setGraphOpen(true);
          }}
          onOpenPacks={() => setPacksOpen(true)}
          onOpenScarCard={() => setScarCardOpen(true)}
          onOpenReader={() => setReaderOpen((prev: boolean) => !prev)}
          onOpenAudit={() => setAuditOpen(true)}
          onOpenMicroDrill={() => setMicroDrillOpen(true)}
          onOpenFlightSim={() => setFlightSimOpen(true)}
          onSelectAgent={handleAgentChange}
          dueReviewConcepts={ctx.triagePlan.targets.map(t => t.label)}
          totalDue={ctx.triagePlan.totalDue}
          onRunTemplate={(mode, prompt) => {
            setLearningMode(mode);
            runPrompt(prompt, mode);
          }}
          onRecheckRuntimes={handleRecheck}
          onOpenInspector={() => setInspectorOpen(true)}
          onOpenSetup={() => setSetupOpen(true)}
          onOpenWalkthrough={() => setOnboarding("welcome")}
          onOpenUsage={() => setUsageOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenLabs={ctx.onOpenLabs}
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
          onOpenChange={(open) => {
            setNotesOpen(open);
            if (!open) setRequestedNoteName(null);
          }}
          projectPath={activeProject?.path}
          initialNoteName={requestedNoteName}
        />
      )}

      {onboarding === "welcome" && (
        <OnboardingModal
          defaultMode={learnerProfile.defaultMode}
          agentId={agentId}
          statuses={agentStatuses}
          checking={!ctx.statusLoaded || rechecking}
          statusError={ctx.statusError}
          settingsOpen={settingsOpen}
          onOpenSettings={ctx.openConnectionSettings}
          onFinish={(destination, mode, agent) => {
            if (mode) {
              try { localStorage.setItem(analyticsNoticeKey, "seen"); } catch { /* Storage unavailable */ }
              setLearningMode(mode);
            }
            if (agent) {
              try { localStorage.setItem("mellon:default-agent", agent); } catch { /* Session only */ }
              if (agent !== agentId) handleAgentChange(agent);
            }
            const defaultMode = mode ?? learnerProfile.defaultMode;
            if (!learnerProfile.onboardingCompleted || defaultMode !== learnerProfile.defaultMode) {
              handleLearnerProfileChange({ ...learnerProfile, defaultMode, onboardingCompleted: true });
            }
            if (destination) setOnboarding(destination);
            else closeOnboarding();
          }}
        />
      )}

      {ctx.weeklyOpen && <WeeklyReview ctx={ctx} />}

      {graphOpen && (
        <KnowledgeGraphDialog
          open={graphOpen}
          onOpenChange={(nextOpen) => {
            setGraphOpen(nextOpen);
            if (!nextOpen) setGraphConceptId(null);
          }}
          graph={knowledgeGraph}
          projectId={activeProject?.id}
          onReview={() => { setGraphOpen(false); setMicroDrillOpen(true); }}
          initialScope={graphScope}
          initialConceptId={graphConceptId}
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

      {packsOpen && (
        <StudyPacksDialog
          recipient={ctx.recipient}
          open={packsOpen}
          onOpenChange={setPacksOpen}
          onOpenLiveLab={openLab}
          onLaunchPack={(pack, prompt) => {
            // Respect Blind Crucible quarantine: do not leak canonical concept names
            // into the Knowledge Graph until the learner unmasks them in Phase 3.
            if (pack.quarantineMode !== "blind" && (pack.concepts.length > 0 || pack.edges.length > 0)) {
              const seeded = mergeConceptsIntoGraph(
                knowledgeGraph,
                {
                  concepts: pack.concepts.map((c) => ({
                    label: c.label,
                    summary: c.summary,
                    mastery: "introduced",
                    prompt: c.prompt,
                  })),
                  edges: pack.edges.map((e) => ({
                    from: e.from,
                    to: e.to,
                    relation: e.relation,
                  })),
                },
                {
                  trackId: activeSessionId || `pack-${pack.id}`,
                  turnId: `pack-seed-${Date.now()}`,
                  mode: pack.mode,
                  projectId: activeProject?.id,
                },
              );
              handleUpdateKnowledgeGraph(seeded);
            }
            setLearningMode(pack.mode);
            void runPrompt(prompt, pack.mode);
          }}
        />
      )}

      {activeLiveLab && (
        <LiveLabDialog
          recipient={ctx.recipient}
          open={Boolean(activeLiveLab)}
          onOpenChange={(open) => {
            if (!open) setActiveLiveLab(null);
          }}
          spec={activeLiveLab}
          labId={activeLiveLab.packId}
          projectPath={activeProject?.path}
          projects={projects}
          activeProjectName={activeProject?.name}
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSendToTutor={(prompt, destination) => {
            setLearningMode("crucible");
            if (destination.kind === "new") {
              void runPrompt(prompt, "crucible", undefined, undefined, {
                createNewTrackTitle: destination.title,
                agentId,
                sessionMode: "plan",
                learningMode: "crucible",
                cwd: activeProject?.path,
                projectId: activeProject?.id,
              });
            } else {
              const target = sessions.find((s) => s.id === destination.trackId);
              const targetProject = target?.projectId
                ? projects.find((p) => p.id === target.projectId)
                : undefined;
              handleSelectSession(destination.trackId);
              void runPrompt(prompt, "crucible", undefined, undefined, {
                trackId: destination.trackId,
                agentId: target?.agentId ?? agentId,
                sessionMode: "plan",
                learningMode: "crucible",
                cwd: targetProject?.path,
                projectId: target?.projectId,
              });
            }
          }}
        />
      )}

      {scarCardOpen && (
        <ScarTissueCardDialog
          open={scarCardOpen}
          onOpenChange={setScarCardOpen}
          trackTitle={
            sessions.find((s) => s.id === activeSessionId)?.title || "Crucible Lineage"
          }
          turns={turns}
          trackConcepts={knowledgeGraph.nodes.filter(
            (n) => !activeSessionId || n.trackIds.includes(activeSessionId),
          )}
        />
      )}

      {microDrillOpen && (
        <MicroDrillDialog
          projectId={activeProject?.id}
          open={microDrillOpen}
          onOpenChange={setMicroDrillOpen}
          onStartPrompt={(prompt) => {
            if (ctx.activeTrackBusy) return false;
            void runPrompt(prompt);
            return true;
          }}
        />
      )}

      {flightSimOpen && (
        <FlightSimDialog
          open={flightSimOpen}
          onOpenChange={setFlightSimOpen}
          activeProject={activeProject}
          onGraphSynced={(synced) => handleUpdateKnowledgeGraph(synced)}
          onDebriefInChat={(prompt) => {
            setLearningMode("crucible");
            void runPrompt(prompt, "crucible");
          }}
        />
      )}

      {auditOpen && (
        <ForgotAuditDialog
          open={auditOpen}
          onOpenChange={setAuditOpen}
          onSeedTopics={(clusters) => {
            const merged = mergeConceptsIntoGraph(
              knowledgeGraph,
              {
                concepts: clusters.map((c) => ({
                  label: c.topic,
                  summary: c.sampleQuestions[0] || `Asked across ${c.threadCount} prior AI chats`,
                  mastery: "gap",
                  prompt: c.suggestedPrompt,
                })),
                edges: [],
              },
              {
                trackId: activeSessionId || "ai-history-audit",
                turnId: `audit-${Date.now()}`,
                mode: "quiz",
                projectId: activeProject?.id,
              },
            );
            handleUpdateKnowledgeGraph(merged);
          }}
          onLaunchTriage={(clusters) => {
            setLearningMode("quiz");
            const topics = clusters.slice(0, 5).map((c) => c.topic);
            void runPrompt(
              `/quiz I audited my old AI chat history and realized I repeatedly asked about these topics: ${JSON.stringify(topics)}. Test whether I actually retained them — ask one falsifiable prediction question at a time without giving away the answer.`,
              "quiz",
            );
          }}
        />
      )}

      {handoffOpen && (
        <HandoffDialog
          open={handoffOpen}
          onOpenChange={setHandoffOpen}
          fromAgentId={agentId}
          agentStatuses={agentStatuses}
          learningMode={learningMode}
          turns={turns}
          concepts={knowledgeGraph.nodes.filter((node) =>
            activeSessionId ? node.trackIds.includes(activeSessionId) : false,
          )}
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
            revertTarget
              ? (ACP_AGENTS[revertTarget.turn.agentId]?.shortLabel ?? revertTarget.turn.agentId)
              : "This agent"
          }
          canRollback={
            revertTarget
              ? Boolean(ACP_AGENTS[revertTarget.turn.agentId]?.capabilities.supportsRollback)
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
          onRefresh={handleRecheck}
        />
      )}

      {settingsOpen && (
        <SettingsSheet
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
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
          onReplayWalkthrough={() => setOnboarding("welcome")}
          onOpenUsage={() => setUsageOpen(true)}
          onOpenInspector={() => setInspectorOpen(true)}
          initialSection={ctx.settingsSection}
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
