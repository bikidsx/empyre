import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex h-dvh flex-col items-start justify-end gap-5 bg-paper p-6 text-ink sm:p-12">
      <h1 className="poster text-[clamp(2.75rem,11vw,7rem)]">There’s no planet here</h1>
      <p className="max-w-md text-lg text-ink-soft">The link may have a typo. Planet codes have 12 letters and numbers.</p>
      <Link href="/" className="rounded-full bg-ink px-7 py-4 text-lg font-semibold text-paper">Go to Empyre</Link>
    </main>
  );
}
