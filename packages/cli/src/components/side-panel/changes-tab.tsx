import { TextAttributes } from "@opentui/core";
import type { FileChange } from "@easycode/shared";
import { useExpanded } from "../../providers/expanded";
import { useTheme } from "../../providers/theme";
import { plural } from "../../lib/format";
import { countLines, groupByFile, type ChangedFile } from "../../lib/parts";
import { cleanOutput } from "../../lib/visible-text";
import { Clickable } from "../clickable";
import { FileDiff } from "../file-diff";
import { LineCounter } from "../line-counter";
import { Text } from "../text";

// Folders give way before the file name does
function shortenPath(path: string, width: number): string {
  return path.length <= width ? path : `…${path.slice(-(Math.max(2, width) - 1))}`;
};

type RowProps = {
  file: ChangedFile;
  width: number;
  // Tells rows for the same file in different places apart
  scope: string;
};

function FileRow({ file, width, scope }: RowProps) {
  const { colors } = useTheme();
  const [expanded, toggle] = useExpanded(`${scope}:${file.path}`);
  const counterWidth = `+${file.added} −${file.removed} ■■■■■`.length;

  return (
    <box width="100%">
      <Clickable fill onClick={toggle}>
        {(hovered) => (
          <>
            <Text selectable={false} flexShrink={0} fg={hovered ? colors.selection : colors.dimSeparator}>
              {expanded ? "▾" : "▸"}
            </Text>
            <box flexGrow={1} flexShrink={1} height={1} overflow="hidden">
              <Text selectable={false} wrapMode="none" attributes={hovered ? TextAttributes.UNDERLINE : 0}>
                {shortenPath(cleanOutput(file.path), width - counterWidth - 4)}
              </Text>
            </box>
            <LineCounter added={file.added} removed={file.removed} bar />
          </>
        )}
      </Clickable>
      {expanded ? (
        <box width="100%" paddingY={1} gap={1}>
          {file.changes.map((change, index) => <FileDiff key={index} change={change} />)}
        </box>
      ) : null}
    </box>
  );
};

type ListProps = {
  changes: FileChange[];
  width: number;
  scope: string;
};

export function ChangedFiles({ changes, width, scope }: ListProps) {
  return groupByFile(changes).map((file) => (
    <FileRow key={file.path} file={file} width={width} scope={scope} />
  ));
};

type Props = {
  changes: FileChange[];
  width: number;
};

export function ChangesTab({ changes, width }: Props) {
  if (changes.length === 0) {
    return (
      <Text quiet wrapMode="word">
        No files changed in this conversation yet. Changes made by shell commands aren't counted.
      </Text>
    );
  }

  return (
    <box width="100%" gap={1}>
      <box flexDirection="row" gap={1}>
        <Text>{plural(groupByFile(changes).length, "file")}</Text>
        <LineCounter {...countLines(changes)} />
      </box>
      <box width="100%">
        <ChangedFiles changes={changes} width={width} scope="conversation" />
      </box>
    </box>
  );
};
