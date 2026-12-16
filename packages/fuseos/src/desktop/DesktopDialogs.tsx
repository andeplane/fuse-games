import { MessageBox } from "../windows/MessageBox";
import { ModalDialogLayer } from "../windows/ModalDialogLayer";
import type { WindowState } from "../state/appState";
import type { useWindowCommands } from "../windows/useWindowCommands";
import { windowMeta } from "./windowMeta";
/** Above the taskbar (40) and the Start menu (50), below the confirm dialog portal (80). */
const MODAL_Z_INDEX = 60;
type Dialog = Extract<WindowState, { kind: "dialog" }>;
type Dialogs = {
  dialogs: Dialog[];
  games: Parameters<typeof windowMeta>[1];
  commands: ReturnType<typeof useWindowCommands>;
  modalId?: string;
};
export function DesktopDialogs({ dialogs, games, commands, modalId }: Dialogs) {
  return (
    <>
      {dialogs.map((dialog, index) => (
        <ModalDialogLayer
          key={dialog.id}
          title={windowMeta(dialog, games).title}
          icon={dialog.icon}
          zIndex={MODAL_Z_INDEX + index}
          active={dialog.id === modalId}
          onClose={() => commands.close(dialog.id)}
        >
          <MessageBox
            message={dialog.message}
            icon={dialog.icon}
            active={dialog.id === modalId}
            onOk={() => commands.close(dialog.id)}
          />
        </ModalDialogLayer>
      ))}
    </>
  );
}
