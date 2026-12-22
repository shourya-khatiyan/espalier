/** Undo and redo for adding and removing cards and groups. A step remembers the nodes it took off
 * the board, with where they sat, so undoing a removal and redoing an add are the same "put back". */
import { absolute, isCardNode, isGroupNode, type BoardNode } from "./nodes";

type Point = { x: number; y: number };
/** Nodes taken off the board, each with its place on the board (not relative to its group). */
export type Taken = { node: BoardNode; at: Point }[];
/** `removed`: the step took `ids` off (undo puts them back); otherwise it added them. A `swap` step (turning a
 * group into a repo group) holds the whole board as it was before; undo and redo trade it for the board on screen. */
export type Step = { removed: boolean; ids: string[]; taken: Taken } | { swap: BoardNode[] };

/** Undoes or redoes swap step `step`: returns the board to show and keeps `now` for the way back. */
export function swapBack(step: { swap: BoardNode[] }, now: BoardNode[]): BoardNode[] {
  const show = step.swap;
  step.swap = now;
  return show;
}

const LIMIT = 30;

/** Removes `ids` from the board, with the cards of a removed group and the diffs a removed card
 * opened. Returns the board without them and what was taken. */
export function takeOut(list: BoardNode[], ids: string[]): { list: BoardNode[]; taken: Taken } {
  const gone = new Set(ids);
  for (const n of list) if (n.parentId && gone.has(n.parentId)) gone.add(n.id);
  for (const n of list) if (isCardNode(n) && n.data.card.source && gone.has(n.data.card.source)) gone.add(n.id);
  const taken = list.filter((n) => gone.has(n.id)).map((node) => ({ node, at: absolute(node, list) }));
  return { list: list.filter((n) => !gone.has(n.id)), taken };
}

/** Puts taken nodes back. A card whose group no longer exists comes back loose at its old place. */
export function putBack(list: BoardNode[], taken: Taken): BoardNode[] {
  const there = new Set([...list, ...taken.map((t) => t.node)].map((n) => n.id));
  const back = taken.map(({ node, at }) => (node.parentId && !there.has(node.parentId) && isCardNode(node)
    ? { ...node, parentId: undefined, hidden: false, className: undefined, position: at, data: { card: { ...node.data.card, groupId: undefined, order: undefined } } }
    : node));
  // groups first: a card's group must come before it
  return [...back.filter(isGroupNode), ...list, ...back.filter((n) => !isGroupNode(n))];
}

/** Undo and redo stacks per board, for this session only. */
export class History {
  private boards = new Map<string, { undo: Step[]; redo: Step[] }>();

  private of(board: string) {
    let h = this.boards.get(board);
    if (!h) this.boards.set(board, (h = { undo: [], redo: [] }));
    return h;
  }

  /** Records a new step; it clears what could be redone. */
  push(board: string, step: Step) {
    const h = this.of(board);
    h.undo = [...h.undo, step].slice(-LIMIT);
    h.redo = [];
  }

  /** The step to undo, now redoable; undefined when there is none. */
  undo(board: string): Step | undefined {
    const h = this.of(board);
    const step = h.undo.pop();
    if (step) h.redo.push(step);
    return step;
  }

  /** The step to redo, now undoable again; undefined when there is none. */
  redo(board: string): Step | undefined {
    const h = this.of(board);
    const step = h.redo.pop();
    if (step) h.undo.push(step);
    return step;
  }
}
