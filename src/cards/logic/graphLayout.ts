/** Lane layout for the commit graph: which column each commit sits in and which lines join the rows. */

/** How many lane colours the graph uses (the `--ref-N` tokens); colour indexes stay below this. */
export const LANE_COLORS = 7;

export type GraphCommit = { oid: string; parents: string[] };
/** A line from lane `from` in one row to lane `to` in the next row. */
export type Edge = { from: number; to: number; color: number };
export type Row = { lane: number; color: number; edges: Edge[] };

/** Lays out commits given newest first. Pure: the same list always gives the same rows. */
export function layoutGraph(commits: GraphCommit[]): Row[] {
  const lanes: (string | null)[] = [];
  const colors: number[] = [];
  let turn = 0;
  // a new lane takes the first colour no open lane uses; when all are in use, they are taken in turn
  const freeColor = () => {
    const used = new Set(lanes.flatMap((l, i) => (l === null ? [] : [colors[i]])));
    for (let k = 0; k < LANE_COLORS; k++) if (!used.has(k)) return k;
    return turn++ % LANE_COLORS;
  };
  const open = (oid: string, avoid = -1) => {
    let k = lanes.findIndex((l, i) => l === null && i !== avoid);
    if (k < 0) k = lanes.length;
    colors[k] = freeColor();
    lanes[k] = oid;
    return k;
  };

  const rows: Row[] = [];
  commits.forEach((commit, i) => {
    let lane = lanes.indexOf(commit.oid);
    if (lane < 0) lane = open(commit.oid);
    const before = [...lanes];
    const color = colors[lane];

    // other lanes waiting for this commit end here
    lanes.forEach((l, j) => {
      if (l === commit.oid && j !== lane) lanes[j] = null;
    });
    const [first, ...rest] = commit.parents;
    lanes[lane] = first ?? null;
    for (const p of rest) if (!lanes.includes(p)) open(p, lane);
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();

    const next = commits[i + 1];
    const nextLane = next ? lanes.indexOf(next.oid) : -1;
    const edges: Edge[] = [];
    lanes.forEach((oid, j) => {
      if (oid === null) return;
      const to = next && oid === next.oid ? nextLane : j;
      const passing = j !== lane && before[j] === oid;
      if (passing) edges.push({ from: j, to, color: colors[j] });
      if (commit.parents.includes(oid) && lanes.indexOf(oid) === j) edges.push({ from: lane, to, color: colors[j] });
    });
    rows.push({ lane, color, edges });
  });
  return rows;
}
