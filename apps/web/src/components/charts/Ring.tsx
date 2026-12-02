/** Allocation ring with gaps between segments (design.md "Charts"); the list beside it has the numbers. */
export function Ring(props: {
  label: string;
  segments: readonly { key: string; share: number; color: string }[];
  size?: number;
}) {
  const size = props.size ?? 180;
  const r = size / 2 - 12;
  const length = 2 * Math.PI * r;
  const gap = props.segments.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={props.label}
    >
      {props.segments.map((s) => {
        const arc = s.share * length;
        const at = offset;
        offset += arc;
        return (
          <circle
            key={s.key}
            r={r}
            cx={size / 2}
            cy={size / 2}
            fill="none"
            stroke={s.color}
            strokeWidth="14"
            strokeDasharray={`${Math.max(0.5, arc - gap)} ${length}`}
            strokeDashoffset={-at}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        );
      })}
    </svg>
  );
}
