import type { ReactNode } from "react";
import { AssistantToolsProvider } from "../assistant/assistantToolsContext";
import { BsodProvider } from "../bsod/BsodProvider";
import { DesktopBridgeProvider } from "../fusegames/DesktopBridgeProvider";
import { SystemSoundTriggers } from "../sounds/SystemSoundTriggers";
import { RunAgentProvider } from "../run/RunAgentProvider";
import { System32BsodProvider } from "../system32/System32BsodProvider";
/** Services that require a window manager and share the lifetime of the desktop. */
export function DesktopServices({ children }: { children: ReactNode }) {
  return (
    <>
      <SystemSoundTriggers />
      <BsodProvider>
        <AssistantToolsProvider>
          <System32BsodProvider>
            <RunAgentProvider>
              <DesktopBridgeProvider>{children}</DesktopBridgeProvider>
            </RunAgentProvider>
          </System32BsodProvider>
        </AssistantToolsProvider>
      </BsodProvider>
    </>
  );
}
