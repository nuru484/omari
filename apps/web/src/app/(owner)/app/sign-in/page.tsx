import type { Metadata } from "next";

import { SignInForm } from "@/components/sign-in-form";
import { SignedOutOnly } from "@/components/signed-in";
import { Cover, SiteShell } from "@/components/site/site-shell";
import { site } from "@/lib/site";

export const metadata: Metadata = { title: "Sign in" };

/** Signing in, and beside it the way in for someone with no account yet. */
export default function SignInPage() {
  return (
    <SiteShell>
      <Cover title="My account" />
      <section className="site-wrap pt-12 lg:pt-20">
        <div className="site-box grid gap-x-12 gap-y-14 px-5 py-10 sm:px-10 lg:grid-cols-2 lg:px-15 lg:pt-12.5 lg:pb-22">
          <div>
            <h2 className="border-b border-black/5 pb-5 font-display text-[1.375rem] leading-[1.4] font-bold">
              Login
            </h2>
            <div className="pt-8">
              <SignedOutOnly>
                <SignInForm />
              </SignedOutOnly>
            </div>
          </div>
          <div>
            <h2 className="border-b border-black/5 pb-5 font-display text-[1.375rem] leading-[1.4] font-bold">
              Register
            </h2>
            <form
              action={site.start}
              method="get"
              className="grid justify-items-start gap-6 pt-8"
            >
              <label className="site-label w-full gap-2 text-[0.9rem]">
                Phone number
                <input
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="024 123 4567"
                />
              </label>
              <p>
                We text a code to this number to make sure it is yours. Use the
                one you take mobile money on.
              </p>
              <button type="submit" className="site-btn">
                Register
              </button>
            </form>
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
