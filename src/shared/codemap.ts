// What the code map tells the Files tab: the folder, the functions in it, and what ran, was read or went wrong.

export type Side = "server" | "browser";

/** One function, known by its place in the list. `old` means the file has changed since. */
export type MappedFunction = {
  file: string;
  side: Side;
  name: string;
  line: number;
  end: number;
  inside?: string;
  old?: boolean;
};
export type CatchPlace = { file: string; line: number; inside?: string };
export type Place = { file: string; line?: number };

export type Trouble = {
  id: number;
  at: number;
  kind: string;
  message: string;
  /** Where it started, and what caught it. */
  from?: Place;
  by?: CatchPlace;
  /** Nothing caught it. */
  crash?: boolean;
  /** It ended the run before this one. */
  before?: boolean;
};

export type LoadedFile = { at: number; uncounted?: string };
export type ReadFile = { n: number; at: number };
export type OpenedFile = { by: string; at: number };

/** A program the page started, or an address it asked. */
export type Program = {
  name: string;
  kind: "program" | "address";
  starts: number;
  running: number[];
  sent: number;
  got: number;
  failed: number;
  at?: number;
  path?: string;
  /** Folders and files of this page that it was handed. */
  given?: string[];
  listens?: string[];
  failedAt?: number;
  ended?: number;
  end?: string;
};

export type TreeNode = { name: string; path: string; size?: number; children?: TreeNode[] };

export type MapFacts = {
  files: Record<string, LoadedFile>;
  reads: Record<string, ReadFile>;
  opened: Record<string, OpenedFile>;
  fns: MappedFunction[];
  catches: CatchPlace[];
  errors: Trouble[];
  programs: Program[];
};

/** A function that ran: which, how often since the last update, and when first and last. */
export type Ran = [id: number, n: number, first: number, last: number];

export type MapSnapshot = MapFacts & {
  t: "all";
  now: number;
  started: number;
  /** The folder with the browser's code. */
  page: string;
  tree: TreeNode[];
  count: number[];
  last: number[];
};
export type MapUpdate = Partial<MapFacts> & { t: "ran"; now: number; ran?: Ran[] };

/** An error on this device. `catch` is the number of the place that caught it. */
export type BrowserTrouble = {
  at: number;
  kind: string;
  message: string;
  origin?: { url: string; line?: number };
  catch?: number;
  crash?: boolean;
};
/** What the browser's half has seen; `take` hands over what ran since last time. */
export type BrowserMap = {
  errors: BrowserTrouble[];
  loaded: Map<string, number>;
  worklets: Map<string, ReadFile>;
  take: () => Ran[];
};
