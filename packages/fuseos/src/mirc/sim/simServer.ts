import type {
  IrcConnection,
  IrcTransport,
  TransportHandlers,
} from "../irc/transport";
import { SimServer, type SimDeps, simHost } from "./simSession";
export {
  SimServer,
  type SimDeps,
  simHost,
  TYPING_MS,
  IDLE_MS,
  COOLDOWN_MS,
} from "./simSession";
export { reactionSpeaker } from "./sceneBeats";
/**
 * The transport for the simulated networks: each connection is a fresh `SimServer`. Lines travel through a
 * zero-delay timer in both directions, like a socket, so the client never re-enters itself.
 */
export function createSimTransport(
  deps: SimDeps,
  networkFor: (url: string) => { id: string; name: string },
): IrcTransport {
  return {
    connect(url: string, handlers: TransportHandlers): IrcConnection {
      const network = networkFor(url);
      let open = true;
      const inbox: string[] = [];
      let flushing = false;
      const flush = () => {
        flushing = false;
        while (open && inbox.length > 0)
          handlers.onLine(inbox.shift() as string);
      };
      const deliver = (text: string) => {
        if (!open) return;
        inbox.push(text);
        if (flushing) return;
        flushing = true;
        deps.scheduler.setTimeout(flush, 0);
      };
      const close = (reason: string) => {
        if (!open) return;
        open = false;
        server.stop();
        handlers.onClose(reason);
      };
      const server: SimServer = new SimServer(
        deps,
        network,
        deliver,
        (reason) => deps.scheduler.setTimeout(() => close(reason), 0),
      );
      deps.scheduler.setTimeout(() => {
        if (!open) return;
        handlers.onOpen();
        deliver(
          `:${simHost(network.id)} NOTICE * :*** Looking up your hostname...`,
        );
        deliver(
          `:${simHost(network.id)} NOTICE * :*** Found your hostname (fuseos.browser)`,
        );
      }, 300);
      return {
        send: (text) => {
          if (open) server.receive(text);
        },
        close: () => close("Disconnected"),
      };
    },
  };
}
