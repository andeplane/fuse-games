import { useContext, useState } from "react";
import { DcppDepsContext } from "./dcppDeps";
import { FileListFrame } from "./FileListFrame";
import { FUSEHUB, findHub } from "./hubs";
import { HubFrame } from "./HubFrame";
import { ListView } from "./ListView";
import { PublicHubsFrame } from "./PublicHubsFrame";
import { FinishedFrame, QueueFrame } from "./QueueFrames";
import { SearchFrame } from "./SearchFrame";
import type { DcppViewModel, Frame } from "./useDcppViewModel";
import { frameTitle } from "./useDcppViewModel";
function FavoritesFrame({
  onConnect,
}: {
  onConnect: (address: string) => void;
}) {
  const [selected, setSelected] = useState<string>();
  const hub = findHub(useContext(DcppDepsContext).hubs, FUSEHUB);
  const rows = hub ? [hub] : [];
  return (
    <div className="dc-frame">
      <ListView
        label="Favorite hubs"
        columns={[
          {
            key: "auto",
            label: "Auto connect / Name",
            width: 260,
            render: (row) => row.name,
          },
          {
            key: "description",
            label: "Description",
            width: 300,
            render: (row) => row.description,
          },
          { key: "nick", label: "Nick", width: 90, render: () => "" },
          { key: "password", label: "Password", width: 80, render: () => "" },
          {
            key: "server",
            label: "Server",
            width: 170,
            render: (row) => row.address,
          },
        ]}
        rows={rows}
        rowKey={(row) => row.address}
        selected={selected}
        onSelect={setSelected}
        onOpen={(row) => onConnect(row.address)}
      />
      <div className="dc-favbuttons">
        <button type="button" disabled>
          New...
        </button>
        <button type="button" disabled>
          Properties
        </button>
        <button type="button" disabled>
          Remove
        </button>
        <button
          type="button"
          disabled={!selected}
          onClick={() => {
            if (selected) onConnect(selected);
          }}
        >
          Connect
        </button>
      </div>
    </div>
  );
}

export function FrameBody({ frame, vm }: { frame: Frame; vm: DcppViewModel }) {
  const { client, state } = vm;
  const { hubs } = useContext(DcppDepsContext);
  switch (frame.kind) {
    case "publicHubs":
      return (
        <PublicHubsFrame
          hubs={hubs}
          onConnect={vm.connect}
          onRefresh={() => client.note("Hub list downloaded")}
        />
      );
    case "favorites":
      return <FavoritesFrame onConnect={vm.connect} />;
    case "hub": {
      const connection = client.connection(frame.address);
      if (!connection) return <div className="dc-frame" />;
      return (
        <HubFrame
          connection={connection}
          self={state.nick}
          onSend={(text) => client.sendChat(frame.address, text)}
          onFileList={(nick) => vm.openFileList(nick, frame.address)}
          onReconnect={() => client.reconnect(frame.address)}
          onFollowRedirect={vm.followRedirect}
        />
      );
    }
    case "search":
      return (
        <SearchFrame
          search={state.search}
          hubs={state.hubs
            .filter((hub) => hub.status === "connected")
            .map((hub) => ({ name: hub.hub.name, address: hub.address }))}
          onSearch={(query) => client.search(query)}
          onDownload={(row) => client.download(row)}
          onFileList={(row) => vm.openFileList(row.nick, row.hubAddress)}
        />
      );
    case "queue":
      return (
        <QueueFrame
          queue={state.queue}
          onRetry={(id) => client.retry(id)}
          onRemove={(id) => client.remove(id)}
        />
      );
    case "finished":
      return (
        <FinishedFrame
          finished={state.finished}
          onOpen={vm.openFinished}
          onClear={() => client.clearFinished()}
        />
      );
    case "notepad":
      return (
        <div className="dc-frame">
          <textarea
            className="dc-notepad"
            aria-label="Notepad"
            value={vm.notepadText}
            onChange={(event) => vm.setNotepadText(event.target.value)}
          />
        </div>
      );
    case "fileList": {
      const view = state.fileLists.find(
        (list) =>
          list.nick === frame.nick && list.hubAddress === frame.hubAddress,
      );
      if (!view) return <div className="dc-frame" />;
      const hubName = frameTitle(
        { kind: "hub", address: frame.hubAddress },
        state,
      );
      return (
        <FileListFrame
          view={view}
          onDownload={(file) =>
            client.download({
              ...file,
              file: file.name,
              nick: frame.nick,
              hub: hubName,
              hubAddress: frame.hubAddress,
            })
          }
        />
      );
    }
  }
}
