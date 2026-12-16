import { useEffect, useRef, useState } from "react";
import { isPublicId, type PlayerCard } from "./presenceService";
import type { FriendsViewModel } from "./useFriendsViewModel";
function SearchResult({
  vm,
  card,
  add,
}: {
  vm: FriendsViewModel;
  card: PlayerCard;
  add: (id: string) => Promise<void>;
}) {
  const friend = vm.snapshot.buddies.some((b) => b.publicId === card.publicId);
  const pending = vm.snapshot.outgoing.some(
    (b) => b.publicId === card.publicId,
  );
  const incoming = vm.snapshot.incoming.some(
    (b) => b.publicId === card.publicId,
  );
  return (
    <li>
      <span>
        <strong>{card.name}</strong>
        <small>{card.publicId}</small>
      </span>
      <button
        type="button"
        disabled={vm.busy || friend || pending}
        onClick={() => void add(card.publicId)}
        aria-label={`${incoming ? "Accept" : "Add"} ${card.name} (${card.publicId})`}
      >
        {friend
          ? "Already friends"
          : pending
            ? "Request sent"
            : incoming
              ? "Accept"
              : "Add"}
      </button>
    </li>
  );
}

function searchFailure(cause: unknown) {
  return cause instanceof Error
    ? cause.message
    : "Could not search. Try Search again.";
}

function useAddContact(vm: FriendsViewModel, onDone: () => void) {
  const [value, setValue] = useState("");
  const [results, setResults] = useState<PlayerCard[]>();
  const [error, setError] = useState<string>();
  const [searching, setSearching] = useState(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const add = async (id: string) => {
    const mine = ++generation.current;
    if ((await vm.addFriend(id)) && mine === generation.current) onDone();
  };
  const search = async () => {
    const mine = ++generation.current;
    setSearching(true);
    setResults(undefined);
    setError(undefined);
    try {
      const found = await vm.searchFriends(value.trim());
      if (mine === generation.current) setResults(found);
    } catch (cause) {
      if (mine === generation.current) setError(searchFailure(cause));
    } finally {
      if (mine === generation.current) setSearching(false);
    }
  };
  const change = (value: string) => {
    generation.current++;
    setValue(value);
    setResults(undefined);
    setError(undefined);
    setSearching(false);
  };
  return { value, change, results, error, searching, add, search };
}

export function AddFriendForm({
  vm,
  onDone,
}: {
  vm: FriendsViewModel;
  onDone: () => void;
}) {
  const { value, change, results, error, searching, add, search } =
    useAddContact(vm, onDone);
  return (
    <form
      className="msn-add"
      aria-label="Add a Contact"
      onSubmit={(event) => {
        event.preventDefault();
        if (isPublicId(value.trim().toLowerCase())) void add(value);
        else if (value.trim().length >= 2 && value.length <= 64) void search();
      }}
    >
      <label htmlFor="friends-add-id">Find a friend by name:</label>
      <div className="msn-add-row">
        <input
          id="friends-add-id"
          type="text"
          placeholder="Name or player id"
          value={value}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          maxLength={64}
          onChange={(event) => {
            change(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              onDone();
            }
          }}
        />
        <button
          type="submit"
          disabled={vm.busy || searching || value.trim().length < 2}
        >
          {isPublicId(value.trim().toLowerCase()) ? "Add" : "Search"}
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
      <p className="msn-search-hint">
        Enter at least 2 characters from the start of their name.
      </p>
      <div role="status">
        {searching
          ? "Searching..."
          : results?.length === 0
            ? "No players found. Try another name."
            : null}
        {results?.length === 20
          ? "Showing the first 20 matches. Type more of the name to narrow your search."
          : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {results && results.length > 0 ? (
        <ul className="msn-search-results" aria-label="Player search results">
          {results.map((card) => (
            <SearchResult key={card.publicId} vm={vm} card={card} add={add} />
          ))}
        </ul>
      ) : null}
    </form>
  );
}
