import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  ChevronDown,
  Clock,
  GraduationCap,
  HandHeart,
  Heart,
  MapPin,
  QrCode,
  School,
  ShieldCheck,
  Store,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Shared meals, stronger community",
  description:
    "Help students across Hawaiʻi, from high schools to colleges and universities, access a meal through Kōkua Counter's shared meal pool.",
};

const steps: Array<{ icon: LucideIcon; label: string; title: string; body: string; chip: string }> = [
  {
    icon: HandHeart,
    label: "Give",
    title: "Add a meal credit",
    body: "Choose an amount and check out securely. Every $8 joins one shared meal pool.",
    chip: "bg-accent text-white",
  },
  {
    icon: QrCode,
    label: "Request",
    title: "Students create a pass",
    body: "Students at participating schools sign in with their school email and request a private, single-use QR pass.",
    chip: "bg-primary text-white",
  },
  {
    icon: UtensilsCrossed,
    label: "Enjoy",
    title: "Redeem at the counter",
    body: "A participating eatery scans the pass, serves the meal, and is paid from the pool.",
    chip: "bg-success text-white",
  },
];

const audiences: Array<{ icon: LucideIcon; title: string; body: string; href: string; cta: string; tint: string; chip: string }> = [
  {
    icon: Heart,
    title: "I want to give",
    body: "Fund one meal or many. Your full donation reaches the pool.",
    href: "/donate",
    cta: "Donate a meal",
    tint: "from-accent/12",
    chip: "bg-accent/12 text-accent",
  },
  {
    icon: GraduationCap,
    title: "I'm a student",
    body: "Sign in with your school email and get a pass when you're ready to eat.",
    href: "/auth/login",
    cta: "Sign in",
    tint: "from-primary/12",
    chip: "bg-primary/12 text-primary",
  },
  {
    icon: Store,
    title: "I run an eatery",
    body: "Serve students, get paid for every meal, and pass tips on to your staff.",
    href: "/eatery-terms",
    cta: "See eatery terms",
    tint: "from-success/12",
    chip: "bg-success/12 text-success",
  },
  {
    icon: School,
    title: "I represent a school",
    body: "Bring Kōkua Counter to your students. We'll help you get set up.",
    href: "/school/register",
    cta: "Register a school",
    tint: "from-plum/12",
    chip: "bg-plum/12 text-plum",
  },
];

const eateryTones = [
  "from-primary to-sky",
  "from-accent to-sun",
  "from-success to-primary",
  "from-plum to-accent",
  "from-info to-primary",
];

const faqs = [
  { q: "How much is one meal credit?", a: "Each $8 in the shared pool covers one meal credit. A small operational fee is added on top at checkout, so your full donation goes to meals." },
  { q: "Can I choose which eatery receives my contribution?", a: "Contributions go into one shared pool. Students redeem credits at any participating eatery." },
  { q: "What does an eatery see when scanning a pass?", a: "The scanner confirms whether a pass is valid. It does not show the student’s name or email." },
  { q: "How long does a meal pass last?", a: "A pass is single-use and expires 30 minutes after it is created, so students request one when they are ready to order." },
];

function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
}

export default async function HomePage() {
  const supabase = await createClient();
  const { data: eateries } = await supabase
    .from("public_eateries")
    .select("name, slug, island, address")
    .order("name");

  return (
    <div className="relative left-1/2 -ml-[50vw] -mt-10 -mb-10 w-screen overflow-hidden">
      {/* Hero */}
      <section className="relative bg-ocean-gradient text-white">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-24 pt-14 sm:px-6 sm:pb-32 sm:pt-20 lg:grid-cols-12 lg:gap-10">
          <div className="space-y-7 lg:col-span-7">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white">
              <span className="size-2 rounded-full bg-sun" aria-hidden="true" />
              Shared meal credits for students across Hawaiʻi
            </p>
            <h1 className="max-w-3xl font-display text-4xl font-extrabold leading-[1.05] sm:text-5xl lg:text-6xl">
              A good meal can change the <span className="text-sun">shape of a day.</span>
            </h1>
            <p className="max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
              Kōkua Counter brings neighbors, students, and local eateries together through a shared pool of meal credits. Students use a private, single-use pass at participating counters.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Button asChild variant="accent" size="lg">
                <Link href="/donate"><Heart aria-hidden="true" />Contribute to the meal pool</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-white/30 bg-white/10 text-white shadow-none hover:border-white/60 hover:bg-white/20 hover:text-white">
                <Link href="/school/register">Register a school</Link>
              </Button>
            </div>
            <p className="text-sm text-white/80">
              Student or eatery team?{" "}
              <Link href="/auth/login" className="font-semibold text-white underline decoration-sun decoration-2 underline-offset-4 hover:decoration-white">
                Sign in here
              </Link>
            </p>
            <dl className="grid max-w-xl grid-cols-3 gap-3 pt-2">
              {[
                ["$8", "per meal credit"],
                ["30 min", "private, single-use pass"],
                ["100%", "of your donation to meals"],
              ].map(([value, label]) => (
                <div key={label} className="rounded-2xl border border-white/15 bg-white/[0.07] p-3.5 sm:p-4">
                  <dt className="sr-only">{label}</dt>
                  <dd>
                    <span className="block font-display text-xl font-extrabold text-sun sm:text-2xl">{value}</span>
                    <span className="mt-1 block text-xs leading-snug text-white/80">{label}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="relative lg:col-span-5">
            <div className="absolute -inset-3 rotate-2 rounded-[2rem] bg-linear-to-br from-sun/40 via-accent/25 to-transparent" aria-hidden="true" />
            <div className="relative aspect-[4/5] overflow-hidden rounded-[1.75rem] border-4 border-white/20 shadow-2xl sm:aspect-[4/3] lg:aspect-[4/5]">
              <Image
                src="/images/community-meals.jpg"
                alt="University students sharing a meal together outdoors"
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 42vw"
                className="object-cover"
              />
            </div>
            <div className="absolute -left-2 top-6 flex items-center gap-3 rounded-2xl bg-card p-3 pr-4 text-foreground shadow-lift sm:-left-6">
              <span className="flex size-10 items-center justify-center rounded-xl bg-success/12 text-success" aria-hidden="true">
                <ShieldCheck className="size-5" />
              </span>
              <p className="text-xs font-semibold leading-snug">Private pass<span className="block font-normal text-muted-foreground">No names shown at the counter</span></p>
            </div>
            <div className="absolute -bottom-5 right-3 flex items-center gap-3 rounded-2xl bg-card p-3 pr-4 text-foreground shadow-lift sm:-right-4">
              <span className="flex size-10 items-center justify-center rounded-xl bg-sun text-foreground" aria-hidden="true">
                <UtensilsCrossed className="size-5" />
              </span>
              <p className="text-xs font-semibold leading-snug">$8 = 1 meal<span className="block font-normal text-muted-foreground">Shared across every eatery</span></p>
            </div>
          </div>
        </div>
        <svg viewBox="0 0 1440 64" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 block h-10 w-full text-background sm:h-16" aria-hidden="true">
          <path fill="currentColor" d="M0 64h1440V26c-140 22-300 34-470 22S640 6 470 6 160 34 0 22Z" />
        </svg>
      </section>

      {/* How it works */}
      <section className="px-4 py-16 sm:px-6 sm:py-20" aria-labelledby="how-it-works">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-bold uppercase tracking-wider text-primary">How it works</p>
            <h2 id="how-it-works" className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">From your gift to a student’s plate in three steps</h2>
          </div>
          <ol className="relative mt-12 grid gap-6 md:grid-cols-3">
            <span className="absolute left-[16%] right-[16%] top-8 hidden border-t-2 border-dashed border-input md:block" aria-hidden="true" />
            {steps.map((step, index) => (
              <li key={step.title} className="relative rounded-3xl border bg-card p-6 text-center shadow-soft transition-shadow hover:shadow-lift">
                <span className={cn("mx-auto flex size-16 items-center justify-center rounded-2xl shadow-lg ring-8 ring-background", step.chip)} aria-hidden="true">
                  <step.icon className="size-7" />
                </span>
                <p className="mt-5 text-xs font-bold uppercase tracking-wider text-muted-foreground">Step {index + 1} · {step.label}</p>
                <h3 className="mt-2 font-display text-xl font-bold">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Find your way in */}
      <section className="bg-card px-4 py-16 sm:px-6 sm:py-20" aria-labelledby="get-started">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-accent">Get started</p>
              <h2 id="get-started" className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">Find your way in</h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">Everyone has a part at the table. Pick the one that fits you.</p>
          </div>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {audiences.map((item) => (
              <Link
                key={item.title}
                href={item.href}
                className={cn("group flex flex-col rounded-3xl border bg-linear-to-b to-card p-6 transition-all hover:-translate-y-1 hover:shadow-lift", item.tint)}
              >
                <span className={cn("flex size-12 items-center justify-center rounded-2xl", item.chip)} aria-hidden="true">
                  <item.icon className="size-6" />
                </span>
                <h3 className="mt-5 font-display text-lg font-bold">{item.title}</h3>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                  {item.cta}
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Eateries */}
      <section id="eateries-section" className="scroll-mt-24 px-4 py-16 sm:px-6 sm:py-20" aria-labelledby="eateries">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-success">Community partners</p>
              <h2 id="eateries" className="mt-2 font-display text-3xl font-extrabold sm:text-4xl">Find a participating eatery</h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">Show your pass at any of these counters. More local kitchens are joining across the islands.</p>
          </div>
          {!eateries || eateries.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-input bg-card p-8 text-center text-sm text-muted-foreground">
              No participating eateries are listed yet. Check back soon.
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {eateries.map((eatery, index) => (
                <article key={eatery.slug} className="group overflow-hidden rounded-3xl border bg-card shadow-soft transition-all hover:-translate-y-1 hover:shadow-lift">
                  <div className={cn("relative flex h-28 items-end bg-linear-to-br p-5", eateryTones[index % eateryTones.length])}>
                    <span className="absolute inset-0 bg-dots opacity-40" aria-hidden="true" />
                    <span className="relative flex size-14 items-center justify-center rounded-2xl bg-card font-display text-lg font-extrabold text-foreground shadow-md" aria-hidden="true">
                      {initialsOf(eatery.name)}
                    </span>
                  </div>
                  <div className="p-5">
                    <h3 className="font-display text-xl font-bold">{eatery.name}</h3>
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                      <MapPin className="size-3.5" aria-hidden="true" />
                      {eatery.island}
                    </p>
                    {eatery.address ? <p className="mt-3 text-sm text-muted-foreground">{eatery.address}</p> : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Students band */}
      <section className="px-4 pb-16 sm:px-6 sm:pb-20">
        <div className="mx-auto grid max-w-6xl items-center gap-10 overflow-hidden rounded-[2rem] bg-ocean-gradient text-white md:grid-cols-2">
          <div className="relative aspect-[4/3] md:aspect-auto md:h-full md:min-h-[26rem]">
            <Image
              src="/images/student.jpg"
              alt="A smiling student on a palm-lined campus walkway"
              fill
              sizes="(max-width: 768px) 100vw, 50vw"
              className="object-cover"
            />
          </div>
          <div className="space-y-5 p-8 pt-0 sm:p-10 md:pl-0">
            <p className="text-sm font-bold uppercase tracking-wider text-sun">A community effort</p>
            <h2 className="font-display text-3xl font-extrabold leading-tight sm:text-4xl">Food is part of feeling at home.</h2>
            <p className="max-w-xl leading-relaxed text-white/85">
              Kōkua Counter connects contributions with students through participating local kitchens. A pass shows only that it is valid, so students can eat with dignity.
            </p>
            <ul className="space-y-3 text-sm text-white/90">
              <li className="flex items-center gap-3"><ShieldCheck className="size-5 text-sun" aria-hidden="true" />No names or emails shown at the counter</li>
              <li className="flex items-center gap-3"><Clock className="size-5 text-sun" aria-hidden="true" />A fresh pass for every meal, valid 30 minutes</li>
              <li className="flex items-center gap-3"><MapPin className="size-5 text-sun" aria-hidden="true" />Use it at any participating eatery</li>
            </ul>
            <Link href="/about" className="inline-flex items-center gap-2 text-sm font-semibold text-white underline decoration-sun decoration-2 underline-offset-4 hover:decoration-white">
              Learn about the program <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-4 pb-16 sm:px-6 sm:pb-20" aria-labelledby="faq">
        <div className="mx-auto grid max-w-5xl gap-10 md:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="text-sm font-bold uppercase tracking-wider text-plum">Good to know</p>
            <h2 id="faq" className="mt-2 font-display text-3xl font-extrabold">Questions, answered.</h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Still curious? Read more <Link href="/about" className="font-semibold text-primary underline underline-offset-4">about the program</Link>.
            </p>
          </div>
          <div className="space-y-3">
            {faqs.map((item) => (
              <details key={item.q} className="group rounded-2xl border bg-card px-5 shadow-soft open:shadow-lift">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-primary transition-transform group-open:rotate-180" aria-hidden="true">
                    <ChevronDown className="size-4" />
                  </span>
                </summary>
                <p className="pb-5 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing call to action */}
      <section className="px-4 pb-4 sm:px-6">
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-sunset-gradient px-6 py-12 text-center sm:px-12 sm:py-16">
          <span className="absolute inset-0 bg-dots opacity-50" aria-hidden="true" />
          <div className="relative mx-auto max-w-2xl space-y-5">
            <h2 className="font-display text-3xl font-extrabold text-foreground sm:text-4xl">Make room for one more at the table.</h2>
            <p className="text-foreground/80">A contribution helps keep meal credits available to students across Hawaiʻi at participating eateries.</p>
            <Button asChild variant="accent" size="lg">
              <Link href="/donate"><Heart aria-hidden="true" />Donate to the shared pool</Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
