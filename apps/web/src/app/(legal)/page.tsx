import Link from "next/link";

export default function Landing() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-4 py-16">
      <h1 className="type-amount text-primary">Omari</h1>
      <p className="mt-3 text-base">
        Sales, stock and mobile money payments for small businesses in Ghana.
      </p>
      <p className="type-help mt-8 flex gap-4">
        <Link href="/terms" className="underline underline-offset-4">
          Terms
        </Link>
        <Link href="/privacy" className="underline underline-offset-4">
          Privacy notice
        </Link>
      </p>
    </main>
  );
}
