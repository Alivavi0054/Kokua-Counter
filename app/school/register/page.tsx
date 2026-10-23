import type { Metadata } from "next";
import { HeartHandshake, MessagesSquare, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SchoolRegistrationForm } from "@/components/school-registration-form";

export const metadata: Metadata = {
  title: "School registration",
  description: "Register your school or organization for Kōkua Counter.",
};

const next = [
  { icon: MessagesSquare, chip: "bg-primary/10 text-primary", title: "We get in touch", body: "The team reviews your request and follows up by email." },
  { icon: HeartHandshake, chip: "bg-accent/10 text-accent", title: "We plan together", body: "Onboarding, coordination with nearby eateries, and how meal support fits your students." },
  { icon: ShieldCheck, chip: "bg-success/10 text-success", title: "Students sign in", body: "Once set up, students use their school email to request private meal passes." },
];

export default function SchoolRegisterPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader
        eyebrow="School partnership"
        title="Register your school"
        description="Bring Kōkua Counter to students at your institution. Share a few details and the team will follow up about onboarding, coordination, and meal support."
      />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <SchoolRegistrationForm />
        <aside className="rounded-3xl bg-ocean-gradient p-6 text-white lg:sticky lg:top-24" aria-labelledby="what-next">
          <h2 id="what-next" className="font-display text-lg font-bold">What happens next</h2>
          <ol className="mt-5 space-y-5">
            {next.map((step, index) => (
              <li key={step.title} className="flex gap-3.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sun font-bold text-foreground" aria-hidden="true">{index + 1}</span>
                <div>
                  <p className="flex items-center gap-2 text-sm font-semibold"><step.icon className="size-4 text-sun" aria-hidden="true" />{step.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-white/80">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </div>
  );
}
