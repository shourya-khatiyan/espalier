/** Grey placeholder rows with a line saying what is loading, shown while GitHub answers. */

/** `rows` placeholder lines under `text`. */
export function Skeleton({ rows, text }: { rows: number; text: string }) {
  return (
    <div className="skel" role="status" aria-live="polite">
      <p>{text}</p>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row" aria-hidden>
          <i style={{ width: `${70 - (i % 3) * 14}%` }} />
          <i style={{ width: `${40 + (i % 2) * 18}%` }} />
        </div>
      ))}
    </div>
  );
}
