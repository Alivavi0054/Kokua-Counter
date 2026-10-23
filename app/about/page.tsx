import Link from "next/link";
import type { Metadata } from "next";
import Image from "next/image";
import { CircleQuestionMark, HandHeart, Heart, QrCode, UtensilsCrossed } from "lucide-react";
import { PageHeader, SectionHeading } from "@/components/page-header";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "About",
  description: "How Kōkua Counter shares meal credits across Hawaiʻi eateries.",
};

const steps = [
  {
    icon: HandHeart,
    chip: "bg-accent text-white",
    title: "Donors fund the pool",
    body: "Every $8 is one meal credit. Contributions go into one shared pool, not to a specific restaurant or student.",
  },
  {
    icon: QrCode,
    chip: "bg-primary text-white",
    title: "Students create a pass",
    body: "A student at a participating school, from high schools to colleges and universities, signs in with a confirmed school email and requests a private, single-use QR pass.",
  },
  {
    icon: UtensilsCrossed,
    chip: "bg-success text-white",
    title: "Eateries scan and serve",
    body: "A participating eatery scans the pass. The meal is drawn from the pool, and the eatery is paid out for the meals it served.",
  },
];

const faqs = [
  {
    q: "Is a student’s identity shared with the eatery?",
    a: "No. The scanner only confirms whether a pass is valid. It does not show a name or email.",
  },
  {
    q: "Which schools can take part?",
    a: "Any school in Hawaiʻi: high schools, community colleges, colleges and universities. A school joins by registering with the program team; once it is set up, its students can sign in with their school email.",
  },
  {
    q: "Are there limits on use?",
    a: "By default a student can redeem one meal per day and generate up to three passes per day, so the pool reaches more people.",
  },
  {
    q: "Who can become a participating eatery?",
    a: "Local food businesses are added by the program team. Eatery staff and administrators use accounts that the team creates for them.",
  },
];

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-16">
      <div className="grid items-center gap-10 md:grid-cols-[1.2fr_1fr]">
        <PageHeader
          eyebrow="About the program"
          title="A suspended-meal program for Hawaiʻi"
          description="Kōkua Counter connects neighbors, students, and local eateries through a shared pool of meal credits, with privacy built into every step."
        />
        <div className="relative">
          <div className="absolute -inset-3 -rotate-2 rounded-[2rem] bg-linear-to-br from-primary/25 via-sun/30 to-accent/20" aria-hidden="true" />
          <div className="relative aspect-[4/3] overflow-hidden rounded-[1.75rem] shadow-lift">
            <Image src="/images/community-team.jpg" alt="Community members sharing food and supporting one another" fill priority sizes="(max-width: 768px) 100vw, 40vw" className="object-cover" />
          </div>
        </div>
      </div>

      <section aria-labelledby="how" className="space-y-6">
        <SectionHeading id="how" title="How it works" />
        <ol className="grid gap-5 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="rounded-3xl border bg-card p-6 shadow-soft">
              <div className="flex items-center justify-between">
                <span className={`flex size-12 items-center justify-center rounded-2xl shadow-md ${step.chip}`} aria-hidden="true">
                  <step.icon className="size-6" />
                </span>
                <span className="font-display text-3xl font-extrabold text-muted-foreground/90" aria-hidden="true">0{index + 1}</span>
              </div>
              <h3 className="mt-5 font-display text-lg font-bold">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="faq" className="grid gap-8 md:grid-cols-[0.8fr_1.2fr]">
        <SectionHeading id="faq" title="Good to know" description="The questions students, donors and eateries ask most." />
        <dl className="space-y-3">
          {faqs.map((item) => (
            <div key={item.q} className="rounded-2xl border bg-card px-5 py-4 shadow-soft">
              <dt className="flex gap-2.5 font-semibold text-foreground">
                <CircleQuestionMark className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
                {item.q}
              </dt>
              <dd className="mt-1.5 pl-[1.875rem] text-sm leading-relaxed text-muted-foreground">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="maker" className="flex flex-col gap-5 rounded-3xl border bg-lagoon-wash bg-card p-6 shadow-soft sm:flex-row sm:items-center sm:p-8">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-primary to-ocean font-display text-xl font-extrabold text-white shadow-glow" aria-hidden="true">
          AA
        </span>
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-accent">Made with love and aloha</p>
          <h2 id="maker" className="font-display text-2xl font-extrabold">Created by Ali Abdulla</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Kōkua Counter was built so no student in Hawaiʻi has to choose between learning and eating. Every detail, from the private
            single-use pass to the shared meal pool, was designed with care for the students, schools and local eateries it serves.
          </p>
        </div>
      </section>

      <section className="relative flex flex-col items-start gap-5 overflow-hidden rounded-3xl bg-ocean-gradient px-6 py-10 text-white sm:flex-row sm:items-center sm:justify-between sm:px-10">
        <div>
          <h2 className="font-display text-2xl font-extrabold sm:text-3xl">Make room for one more at the table.</h2>
          <p className="mt-1 text-white/85">Add a meal credit, or bring Kōkua Counter to your school.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="accent" size="lg"><Link href="/donate"><Heart aria-hidden="true" />Donate a meal</Link></Button>
          <Button asChild variant="outline" size="lg" className="border-white/30 bg-white/10 text-white shadow-none hover:border-white/60 hover:bg-white/20 hover:text-white">
            <Link href="/school/register">Register a school</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
