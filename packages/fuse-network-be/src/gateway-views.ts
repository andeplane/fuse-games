import { RoomError, sameAttachment, type RoomRecord } from "./room-store.js";
import { watchExpiry } from "./gateway-expiry.js";
import {
  closeReplaced,
  notifyPeers,
  type Admission,
} from "./gateway-membership.js";
import type { Client, View, GatewayHost } from "./gateway-traffic.js";

type MembershipHost = Pick<
  GatewayHost,
  "clients" | "deps" | "store" | "send" | "release" | "retire"
> & {
  fail(kind: string, error: Error): void;
};
/** Reconcile sockets against each watched room and retire superseded subscriptions. */
export class GatewayViews {
  constructor(
    private readonly host: MembershipHost,
    private readonly views: Map<string, View>,
  ) {}
  checkIncarnation(
    code: string,
    priorIncarnation: string | undefined,
    admission: Admission,
  ) {
    const currentView = this.views.get(code);
    if (
      priorIncarnation &&
      currentView &&
      currentView.room.incarnation !== priorIncarnation &&
      admission.room.incarnation === priorIncarnation
    )
      throw new RoomError(404, "Room ended during admission");
  }

  followRoom(client: Client, room: RoomRecord): void {
    const code = client.room;

    const watched = this.views.get(code);
    if (
      watched &&
      watched.room.incarnation === room.incarnation &&
      watched.room.revision > room.revision
    )
      // The watch ran ahead of this admission: another instance changed the room between this admission's commit and
      // its return, and that notification found no client here to tell. The welcome above is already out of date, so
      // this client is brought up to the watched copy now; nothing later would repeat it.
      this.reconcile(client, room, watched.room);
    else if (watched) this.observe(code, room);
    else {
      const view: View = { room, stop: () => {}, seen: new Map() };
      this.views.set(code, view);
      this.watchView(code, view);
      this.scheduleExpiry(code, view);
    }
  }
  observe(code: string, room: RoomRecord | undefined): void {
    let view = this.views.get(code);
    if (!view) return;
    if (
      room &&
      room.revision <= view.room.revision &&
      room.incarnation === view.room.incarnation
    )
      return;
    const previous = view.room;
    if (room) {
      if (room.incarnation !== previous.incarnation) {
        view.stop();
        view.cancelExpiry?.();
        view = { room, stop: () => {}, seen: new Map() };
        this.views.set(code, view);
        this.watchView(code, view);
      } else view.room = room;
      this.scheduleExpiry(code, view);
    }
    for (const client of this.host.clients.values())
      if (client.room === code) this.reconcile(client, previous, room);
  }
  /** Tell one client what changed between two copies of its room, or close it when the newer one no longer seats it. */
  private reconcile(
    client: Client,
    previous: RoomRecord,
    room: RoomRecord | undefined,
  ): void {
    if (
      !room ||
      room.expiresAt <= this.host.deps.now() ||
      room.incarnation !== client.incarnation ||
      room.members[client.member.id]?.connectionId !==
        client.member.connectionId
    ) {
      closeReplaced(this.host.deps, client, room);
      void this.host.release(client, "leave");
      return;
    }
    if (!sameAttachment(room.members[client.member.id], client.member)) {
      this.host.retire(client);
      return;
    }
    notifyPeers(
      (message) => this.host.send(client, message),
      client,
      previous,
      room,
    );
  }

  private watchView(code: string, view: View): void {
    view.stop = this.host.store.database.watch(
      code,
      (current) => {
        if (this.views.get(code) === view) this.observe(code, current);
      },
      (error) => {
        if (this.views.get(code) === view) this.host.fail("metadata", error);
      },
    );
  }
  private scheduleExpiry(code: string, view: View, notBefore = 0): void {
    view.cancelExpiry?.();
    const incarnation = view.room.incarnation;
    const same = () =>
      this.views.get(code) === view && view.room.incarnation === incarnation;
    const close = (status: number) => {
      if (!same()) return;
      for (const client of this.host.clients.values())
        if (client.room === code && client.incarnation === incarnation) {
          client.socket.close(
            status,
            status === 4004 ? "Room expired" : "Room connection interrupted",
          );
          // An ended room has no seat to keep; an interrupted one is this service's trouble, not the page's.
          void this.host.release(client, status === 4004 ? "leave" : "hold");
        }
    };
    watchExpiry(
      {
        code,
        view,
        store: this.host.store,
        deps: this.host.deps,
        same,
        close,
        observe: (room) => this.observe(code, room),
        reschedule: (delay) => this.scheduleExpiry(code, view, delay),
      },
      incarnation,
      notBefore,
    );
  }
}
