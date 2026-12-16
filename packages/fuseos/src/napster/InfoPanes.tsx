import { CATALOG } from "./napsterCatalog";
import { NapsterLogo } from "./NapsterLogo";
import type { NapsterState } from "./napsterSession";
const NEWS = [
  "Napster v2.0 BETA 7 is here: faster searches, Hot List browsing, and fewer Transfer Errors (we think).",
  "Over 20 million users and counting. Tell your roommate to stop hogging the phone line.",
  "Court update: our lawyers say everything is fine. Probably.",
  "Tip: if a download says Remotely Queued, the other user is busy. Go make a sandwich.",
];

export function HomePane({ state }: { state: NapsterState }) {
  return (
    <div className="napster-pane napster-home">
      <div className="napster-home-logo">
        <NapsterLogo width={96} height={96} />
        <span className="napster-wordmark">napster</span>
      </div>
      <p className="napster-home-status" role="status">
        {state.connection === "online"
          ? "Connected to the Napster network."
          : state.connection === "connecting"
            ? "Connecting to the Napster network..."
            : state.connection === "shutdown"
              ? "Disconnected: the Napster network is not available due to a court order."
              : "Not connected. Choose File, Connect."}
      </p>
      <fieldset className="napster-group">
        <legend>Napster News</legend>
        <ul className="napster-news">
          {NEWS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </fieldset>
    </div>
  );
}

/** Discover: "people who share X also share Y", made up from the catalogue around your downloads. */
export function DiscoverPane({ state }: { state: NapsterState }) {
  const seed = state.downloads.length;
  const picks = [0, 1, 2, 3, 4].map(
    (offset) => CATALOG[(seed * 7 + offset * 13) % CATALOG.length],
  );
  return (
    <div className="napster-pane napster-home">
      <fieldset className="napster-group">
        <legend>Discover</legend>
        <p>People who share songs like yours also share:</p>
        <ul className="napster-news">
          {picks.map((song) =>
            song ? (
              <li key={`${song.artist}-${song.title}`}>
                {song.artist} - {song.title}
              </li>
            ) : null,
          )}
        </ul>
      </fieldset>
    </div>
  );
}

const FAQ: readonly [string, string][] = [
  [
    "What does Remotely Queued mean?",
    "The other user has too many uploads running. You are in their queue. Forever, possibly.",
  ],
  [
    "Why do I get Transfer Error!?",
    "The other user hung up, went offline, or their mom picked up the phone.",
  ],
  ["Why is everything 128 kbps?", "Because it is 2000."],
  ["Is this legal?", "Due to a court order, we cannot answer that question."],
];

export function HelpPane() {
  return (
    <div className="napster-pane napster-home">
      <fieldset className="napster-group">
        <legend>Frequently Asked Questions</legend>
        <dl className="napster-faq">
          {FAQ.map(([question, answer]) => (
            <div key={question}>
              <dt>{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      </fieldset>
    </div>
  );
}
