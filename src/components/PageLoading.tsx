// Shown at once when you open a page, while the server fetches its data (Next.js loading.tsx).
export default function PageLoading({ role }: { role: 'officer' | 'importer' }) {
  return (
    <div className={`page ${role}`}>
      <div className="frame">
        <div className="bar"><b>EODC Portal <span>· {role === 'officer' ? 'Officer' : 'Importer'}</span></b></div>
        <div className="loading-line" aria-hidden />
        <main aria-busy="true" aria-live="polite">
          <p className="note">Loading…</p>
          <div className="skeleton" style={{ width: '40%' }} />
          <div className="skeleton" style={{ width: '90%' }} />
          <div className="skeleton" style={{ width: '75%' }} />
          <div className="skeleton" style={{ width: '82%' }} />
        </main>
      </div>
    </div>
  );
}
