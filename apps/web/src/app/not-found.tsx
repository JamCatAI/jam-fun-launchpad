import Link from "next/link";

export default function NotFound() {
  return (
    <div className="text-center py-24">
      <p className="text-6xl mb-4">🎵</p>
      <h1 className="text-2xl font-bold mb-2">404 — Not Found</h1>
      <p className="text-jam-muted mb-6">This token or page doesn't exist.</p>
      <Link href="/" className="btn-primary">
        Back to Explore
      </Link>
    </div>
  );
}
