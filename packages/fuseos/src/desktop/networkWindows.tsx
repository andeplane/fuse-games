import { DcppWindow } from "../dcpp/DcppWindow";
import { FriendsWindow } from "../friends/FriendsWindow";
import { InstantMessageWindow } from "../friends/InstantMessageWindow";
import { MircWindow } from "../mirc/MircWindow";
import { NapsterWindow } from "../napster/NapsterWindow";
import { NetworkWindow } from "../network/NetworkWindow";
import { DialUpWindow } from "../sounds/dialup/DialUpWindow";
import type { WindowState } from "../state/appState";
type Content = Extract<
  WindowState,
  {
    kind: "network" | "napster" | "dialup" | "friends" | "im" | "mirc" | "dcpp";
  }
>;
export function networkWindow(window: Content) {
  switch (window.kind) {
    case "network":
      return <NetworkWindow windowId={window.id} />;
    case "napster":
      return <NapsterWindow windowId={window.id} />;
    case "dialup":
      return <DialUpWindow windowId={window.id} then={window.then} />;
    case "friends":
      return <FriendsWindow windowId={window.id} />;
    case "im":
      return (
        <InstantMessageWindow
          windowId={window.id}
          accountId={window.accountId}
          visible={!window.minimized}
          buddyId={window.buddyId}
          name={window.name}
        />
      );
    case "mirc":
      return <MircWindow windowId={window.id} />;
    case "dcpp":
      return <DcppWindow windowId={window.id} />;
  }
}
