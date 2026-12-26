import type { Metadata } from "next";

import { SignInForm } from "@/components/sign-in-form";
import { SignedOutOnly } from "@/components/signed-in";
import { Cover, SiteShell } from "@/components/site/site-shell";
import { readContact } from "@/lib/offers-api";
import { sendOnSignedIn } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

/** Signing in. Someone with no account yet has Start free, in the header. */
export default async function SignInPage() {
  await sendOnSignedIn("owner", "/app");
  return (
    <SiteShell contact={await readContact()}>
      <Cover title="My account" />
      <section className="site-wrap pt-12 lg:pt-20">
        <div className="site-box mx-auto max-w-2xl px-5 py-10 sm:px-10 lg:px-15 lg:py-12.5">
          <h2 className="border-b border-black/5 pb-5 font-display text-[1.375rem] leading-[1.4] font-bold">
            Login
          </h2>
          <div className="pt-8">
            <SignedOutOnly>
              <SignInForm />
            </SignedOutOnly>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
