export function Segmented<T extends string>({ label, value, options, onChange, id }: {
  label: string; value: T; options: { id: T; name: string; disabled?: boolean }[]; onChange: (value: T) => void; id: string;
}) {
  return (
    <div className="seg" role="group" aria-label={label} id={id}>
      {options.map((o) => (
        <button key={o.id} type="button" id={`${id}-${o.id}`} aria-pressed={o.id === value} disabled={o.disabled} onClick={() => { onChange(o.id); }}>{o.name}</button>
      ))}
    </div>
  );
}
