export default function Loading() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6" role="status" aria-label="Loading">
      <div className="h-6 w-32 animate-pulse rounded-full bg-secondary" />
      <div className="h-10 w-2/3 animate-pulse rounded-xl bg-muted" />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
        <div className="h-28 animate-pulse rounded-2xl bg-muted" />
      </div>
      <div className="h-48 animate-pulse rounded-2xl bg-muted" />
      <span className="sr-only">Loading page content</span>
    </div>
  );
}
