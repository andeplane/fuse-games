import { useEffect, useRef, useState } from "react";
import { formatCount } from "./fakeNetwork";
import { userFacts } from "./chat";
import { CHAT_ROOMS } from "./napsterCatalog";
import type { NapsterState, NapsterSession } from "./napsterSession";
type PaneProps = { state: NapsterState; session: NapsterSession };
type Room = NapsterState["rooms"][number];
function ChannelUsers({
  state,
  room,
}: {
  state: NapsterState;
  room: Room | undefined;
}) {
  return (
    <div className="napster-chat-side">
      <div
        className="napster-list napster-chat-users"
        role="grid"
        aria-label="Users in channel"
      >
        <div className="napster-list-head" role="row">
          <span
            className="napster-list-header"
            role="columnheader"
            style={{ width: 86 }}
          >
            User
          </span>
          <span
            className="napster-list-header"
            role="columnheader"
            style={{ width: 44 }}
          >
            Songs
          </span>
          <span
            className="napster-list-header"
            role="columnheader"
            style={{ width: 52 }}
          >
            Speed
          </span>
        </div>
        {room?.users.map((user) => {
          const facts = userFacts(user);
          const speedClassName =
            facts.speed === "56K" || facts.speed.startsWith("ISDN")
              ? "medium"
              : facts.speed === "33.6"
                ? "slow"
                : "fast";
          return (
            <div key={user} className="napster-list-row" role="row">
              <span
                className="napster-list-cell"
                role="gridcell"
                style={{ width: 86 }}
              >
                <span className={`napster-dot ${speedClassName}`} aria-hidden />
                {user}
              </span>
              <span
                className="napster-list-cell"
                role="gridcell"
                style={{ width: 44, textAlign: "right" }}
              >
                {user === state.username
                  ? state.library.filter((file) => file.shared).length
                  : formatCount(facts.songs)}
              </span>
              <span
                className="napster-list-cell"
                role="gridcell"
                style={{ width: 52 }}
              >
                {facts.speed}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function ChatPane({ state, session }: PaneProps) {
  const [draft, setDraft] = useState("");
  const [joining, setJoining] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const room = state.rooms.find((item) => item.name === state.activeRoom);
  const lines = room?.lines;
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [lines]);
  const online = state.connection === "online";
  return (
    <div className="napster-pane napster-chat">
      <div className="napster-topic" role="heading" aria-level={2}>
        {room ? (
          <>
            <span className="napster-topic-name">{room.name}:</span>{" "}
            <span className="napster-topic-text">{room.topic}</span>
          </>
        ) : (
          <span className="napster-topic-text">
            {online ? "Join a channel to chat." : "Not connected."}
          </span>
        )}
      </div>
      <div className="napster-chat-main">
        <div
          className="napster-chat-log"
          ref={logRef}
          role="log"
          aria-label="Chat"
        >
          {room?.lines.map((line) =>
            line.kind === "system" ? (
              <div
                key={line.id}
                className={`napster-chat-system${line.text.includes("has left") ? " left" : ""}`}
              >
                * {line.text}
              </div>
            ) : (
              <div key={line.id} className="napster-chat-line">
                <span
                  className={line.own ? "napster-chat-me" : "napster-chat-user"}
                >
                  &lt;{line.user}&gt;
                </span>{" "}
                {line.text}
              </div>
            ),
          )}
        </div>
        <ChannelUsers state={state} room={room} />
      </div>
      <div className="napster-chat-input-row">
        <form
          className="napster-chat-input"
          onSubmit={(event) => {
            event.preventDefault();
            session.say(draft);
            setDraft("");
          }}
        >
          <input
            type="text"
            aria-label="Message"
            value={draft}
            maxLength={300}
            disabled={!room}
            onChange={(event) => setDraft(event.target.value)}
          />
        </form>
        <div className="napster-blackbox">
          {room ? `${room.users.length} users in channel.` : ""}
        </div>
      </div>
      <div className="napster-chat-bar">
        <div className="napster-channel-buttons">
          {state.rooms.map((item) => (
            <button
              type="button"
              key={item.name}
              className={item.name === state.activeRoom ? "active" : undefined}
              aria-pressed={item.name === state.activeRoom}
              onClick={() => session.setActiveRoom(item.name)}
            >
              {item.name.replace(/^#/, "")}
            </button>
          ))}
        </div>
        <button
          type="button"
          disabled={!online}
          onClick={() => setJoining(!joining)}
        >
          Join
        </button>
        <button
          type="button"
          disabled={!room}
          onClick={() => room && session.leaveRoom(room.name)}
        >
          Leave
        </button>
      </div>
      {joining ? (
        <div
          className="napster-join window"
          role="dialog"
          aria-label="Join Channel"
        >
          <div className="title-bar">
            <div className="title-bar-text">Channel List</div>
          </div>
          <div className="window-body">
            <ul className="napster-userlist">
              {CHAT_ROOMS.map((item) => (
                <li
                  key={item.name}
                  onDoubleClick={() => {
                    session.joinRoom(item.name);
                    setJoining(false);
                  }}
                >
                  <button
                    type="button"
                    className="napster-link"
                    onClick={() => {
                      session.joinRoom(item.name);
                      setJoining(false);
                    }}
                  >
                    {item.name}
                  </button>{" "}
                  <span className="napster-muted">{item.topic}</span>
                </li>
              ))}
            </ul>
            <div className="napster-bottom even">
              <button type="button" onClick={() => setJoining(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
