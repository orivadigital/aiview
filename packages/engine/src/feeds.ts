/** New lines appended to one file an agent writes as it works. */
export interface LineBatch {
  file: string;
  lines: string[];
  /** These lines begin at the first line of the file. */
  start?: boolean;
}

/**
 * Whatever delivers the lines agents append to their own logs: the desktop
 * app's native watcher, a Node watcher, or a test.
 */
export interface LineFeed {
  subscribe(listener: (batch: LineBatch) => void): () => void | Promise<void>;
}

/** The whole of a file an agent rewrites in place, each time it changes. */
export interface FileSnapshot {
  file: string;
  text: string;
}

/** Whatever delivers such files. */
export interface FileFeed {
  subscribe(listener: (snapshot: FileSnapshot) => void): () => void | Promise<void>;
}
