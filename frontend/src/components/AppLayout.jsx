import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "../components/ui/Sidebar";
import Header from "../components/ui/Header";
import FloatingToolbar from "../components/FloatingToolbar";
import { RecorderProvider, useRecorder } from "../RecorderContext";
import { fmtDuration } from "../constants";

function GlobalRecordingToolbar() {
  const {
    phase,
    elapsed,
    savingSnapshot,
    cameraEnabled,
    cameraConfig,
    companionConnected,
    pipSupported,
    openPip,
    togglePause,
    saveTillThisPoint,
    takeScreenshot,
    toggleCameraVisible,
    stop,
  } = useRecorder();

  if (phase !== "recording" && phase !== "paused") return null;

  return (
    <FloatingToolbar
      phase={phase}
      elapsed={elapsed}
      fmtDuration={fmtDuration}
      savingSnapshot={savingSnapshot}
      cameraEnabled={cameraEnabled}
      cameraVisible={cameraConfig.visible}
      companionConnected={companionConnected}
      pipSupported={pipSupported}
      onOpenPip={openPip}
      onTogglePause={togglePause}
      onSaveTillNow={saveTillThisPoint}
      onScreenshot={takeScreenshot}
      onToggleCameraVisible={toggleCameraVisible}
      onEndRecording={stop}
    />
  );
}

export default function AppLayout() {
  const location = useLocation();
  const editorActive = location.pathname.startsWith("/editor/");
  const [refreshKey, setRefreshKey] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [editorImmersive, setEditorImmersive] = useState(editorActive);
  const bumpRefresh = () => setRefreshKey((k) => k + 1);

  // Reset immersive mode when leaving the editor; default to immersive on entry.
  useEffect(() => {
    setEditorImmersive(editorActive);
  }, [editorActive]);

  return (
    <RecorderProvider onSaved={bumpRefresh}>
      <div
        className="min-h-screen transition-colors duration-200"
        style={{ backgroundColor: "var(--app-background)", color: "var(--primary-text)" }}
      >
        {!editorImmersive && (
          <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} />
        )}
        <div className={`flex min-h-screen w-full flex-col transition-all duration-300 ${editorImmersive ? "pl-0" : collapsed ? "md:pl-16" : "md:pl-64"}`}>
          <Header
            immersive={editorImmersive}
            onMenuToggle={() => setCollapsed((p) => !p)}
            onMobileMenuToggle={() => setMobileOpen((p) => !p)}
            mobileOpen={mobileOpen}
          />
          <main
            className={`relative flex min-h-[calc(100dvh-3rem)] h-[calc(100dvh-3rem)] w-full transition-all duration-300 ${
              editorImmersive
                ? "max-w-none px-0 py-0 overflow-hidden"
                : "mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 overflow-y-auto"
            }`}
          >
            <Outlet context={{ refreshKey, bumpRefresh, editorImmersive, setEditorImmersive }} />
          </main>
        </div>
        <GlobalRecordingToolbar />
      </div>
    </RecorderProvider>
  );
}
