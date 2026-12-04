export default function Loading() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Carregando">
      <div className="skeleton h-10 w-72" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-20" />)}
      </div>
      <div className="skeleton h-64" />
      <div className="skeleton h-48" />
    </div>
  );
}
