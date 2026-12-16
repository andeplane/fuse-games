import { Timestamp, type Firestore } from "@google-cloud/firestore";
import {
  type FriendEdge,
  type FriendsDatabase,
  type InviteRecord,
  type PresenceRecord,
  storedPresence,
} from "./friends.js";
import { searchPrefixEnd, validPublicId } from "./friends-api.js";
import { parseConversation, type FriendMessage } from "./messages-api.js";
import { validUid } from "./identity.js";
import { plain } from "./result.js";

/**
 * Friends, presence and invites, beside the history collections and never on the settlement path:
 *
 * - `${prefix}-presence`: one document per account that has ever synced (`uid`, `publicId`, `at`, `name`, `avatarId`,
 *   `away`, `status`, `room`). `publicId` and `room.code` are queried by equality alone, which Firestore indexes by itself.
 * - `${prefix}-friends`: one document per pair (`uids`, `requestedBy`, `status`, `at`), found by `uids` array-contains.
 * - `${prefix}-invites`: one document per (inviter, invitee, room) with `cleanupAt` for the TTL policy in
 *   firestore.indexes.json, found by `to`.
 */
export class FirestoreFriendsDatabase implements FriendsDatabase {
  constructor(
    private firestore: Firestore,
    private prefix: string,
  ) {}
  private presenceCollection() {
    return this.firestore.collection(`${this.prefix}-presence`);
  }
  private friends() {
    return this.firestore.collection(`${this.prefix}-friends`);
  }
  private inviteCollection() {
    return this.firestore.collection(`${this.prefix}-invites`);
  }
  private static edgeOf(value: unknown): FriendEdge | undefined {
    if (!plain(value)) return;
    if (
      typeof value.id !== "string" ||
      !Array.isArray(value.uids) ||
      value.uids.length !== 2 ||
      !value.uids.every(validUid) ||
      !validUid(value.requestedBy) ||
      (value.status !== "pending" && value.status !== "accepted") ||
      !Number.isSafeInteger(value.at)
    )
      throw new Error("Stored friendship is incompatible");
    return {
      id: value.id,
      uids: [value.uids[0] as string, value.uids[1] as string],
      requestedBy: value.requestedBy,
      status: value.status,
      at: value.at as number,
      ...(plain(value.lastMessage) &&
      validUid(value.lastMessage.from) &&
      Number.isSafeInteger(value.lastMessage.at)
        ? {
            lastMessage: {
              from: value.lastMessage.from,
              at: value.lastMessage.at as number,
            },
          }
        : {}),
    };
  }
  private static inviteOf(value: unknown): InviteRecord | undefined {
    if (!plain(value)) return;
    if (
      typeof value.id !== "string" ||
      !validUid(value.from) ||
      !validUid(value.to) ||
      typeof value.code !== "string" ||
      typeof value.gameId !== "string" ||
      !Number.isSafeInteger(value.at) ||
      !Number.isSafeInteger(value.expiresAt)
    )
      throw new Error("Stored invite is incompatible");
    return {
      id: value.id,
      from: value.from,
      to: value.to,
      code: value.code,
      gameId: value.gameId,
      at: value.at as number,
      expiresAt: value.expiresAt as number,
    };
  }
  async presence(uid: string): Promise<PresenceRecord | undefined> {
    return storedPresence(
      (await this.presenceCollection().doc(uid).get()).data(),
    );
  }
  /** One unreadable record must not hide the rest of a list; a single read still fails closed. */
  private static readable<T>(
    parse: (value: unknown) => T | undefined,
    value: unknown,
  ): T[] {
    try {
      const record = parse(value);
      return record ? [record] : [];
    } catch {
      return [];
    }
  }
  async presences(uids: readonly string[]): Promise<PresenceRecord[]> {
    if (!uids.length) return [];
    const snapshots = await this.firestore.getAll(
      ...uids.map((uid) => this.presenceCollection().doc(uid)),
    );
    return snapshots.flatMap((snapshot) =>
      FirestoreFriendsDatabase.readable(storedPresence, snapshot.data()),
    );
  }
  async setPresence(record: PresenceRecord): Promise<void> {
    await this.presenceCollection().doc(record.uid).set(record);
  }
  async searchNames(prefix: string, limit: number): Promise<PresenceRecord[]> {
    let query = this.presenceCollection().orderBy("searchName").startAt(prefix);
    const end = searchPrefixEnd(prefix);
    if (end !== undefined) query = query.endBefore(end);
    const result = await query.limit(limit).get();
    return result.docs.flatMap((doc) =>
      FirestoreFriendsDatabase.readable(storedPresence, doc.data()),
    );
  }
  async resolve(publicId: string): Promise<string | undefined> {
    const docs = (
      await this.presenceCollection()
        .where("publicId", "==", publicId)
        .limit(1)
        .get()
    ).docs;
    return docs.length ? storedPresence(docs[0]!.data())?.uid : undefined;
  }
  async roomPresences(code: string, limit: number): Promise<PresenceRecord[]> {
    const docs = (
      await this.presenceCollection()
        .where("room.code", "==", code)
        .limit(limit)
        .get()
    ).docs;
    return docs.flatMap((doc) =>
      FirestoreFriendsDatabase.readable(storedPresence, doc.data()),
    );
  }
  async edges(uid: string, limit: number): Promise<FriendEdge[]> {
    const docs = (
      await this.friends()
        .where("uids", "array-contains", uid)
        .limit(limit)
        .get()
    ).docs;
    return docs.flatMap((doc) =>
      FirestoreFriendsDatabase.readable(
        FirestoreFriendsDatabase.edgeOf,
        doc.data(),
      ),
    );
  }
  async transactEdge<T>(
    id: string,
    operation: (current: FriendEdge | undefined) => {
      edge?: FriendEdge | null;
      result: T;
    },
  ): Promise<T> {
    const ref = this.friends().doc(id);
    return this.firestore.runTransaction(
      async (transaction) => {
        const next = operation(
          FirestoreFriendsDatabase.edgeOf((await transaction.get(ref)).data()),
        );
        if (next.edge === null) {
          transaction.delete(ref);
          transaction.delete(ref.collection("chat").doc("recent"));
        } else if (next.edge) transaction.set(ref, next.edge);
        return next.result;
      },
      { maxAttempts: 5 },
    );
  }
  async transactConversation<T>(
    id: string,
    operation: (
      edge: FriendEdge | undefined,
      messages: FriendMessage[],
    ) => {
      messages?: FriendMessage[];
      edge?: FriendEdge;
      result: T;
    },
  ): Promise<T> {
    const friendship = this.friends().doc(id);
    const conversation = friendship.collection("chat").doc("recent");
    return this.firestore.runTransaction(
      async (transaction) => {
        const [edge, chat] = await transaction.getAll(friendship, conversation);
        const data: unknown = chat!.data();
        const next = operation(
          FirestoreFriendsDatabase.edgeOf(edge!.data()),
          data === undefined ? [] : parseConversation(data).messages,
        );
        if (next.messages)
          transaction.set(conversation, { messages: next.messages });
        if (next.edge && edge!.exists)
          transaction.update(friendship, {
            lastMessage: next.edge.lastMessage,
          });
        return next.result;
      },
      { maxAttempts: 5 },
    );
  }
  async invites(uid: string, limit: number): Promise<InviteRecord[]> {
    const docs = (
      await this.inviteCollection().where("to", "==", uid).limit(limit).get()
    ).docs;
    return docs.flatMap((doc) =>
      FirestoreFriendsDatabase.readable(
        FirestoreFriendsDatabase.inviteOf,
        doc.data(),
      ),
    );
  }
  async invite(id: string): Promise<InviteRecord | undefined> {
    return FirestoreFriendsDatabase.inviteOf(
      (await this.inviteCollection().doc(id).get()).data(),
    );
  }
  async setInvite(record: InviteRecord): Promise<void> {
    await this.inviteCollection()
      .doc(record.id)
      .set({ ...record, cleanupAt: Timestamp.fromMillis(record.expiresAt) });
  }
  async deleteInvite(id: string): Promise<void> {
    await this.inviteCollection().doc(id).delete();
  }
}
