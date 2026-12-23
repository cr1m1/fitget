export function Segmented<T extends string>({ label, value, options, onChange, id, className = "seg" }: {
  label: string; value: T; options: { id: T; name: string }[]; onChange: (value: T) => void; id: string; className?: string;
}) {
  return (
    <div className={className} role="group" aria-label={label} id={id}>
      {options.map((o) => <button key={o.id} type="button" id={`${id}-${o.id}`} aria-pressed={o.id === value} onClick={() => { onChange(o.id); }}>{o.name}</button>)}
    </div>
  );
}
