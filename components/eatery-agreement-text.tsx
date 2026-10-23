import { EATERY_AGREEMENT_CLAUSES } from "@/lib/eatery-agreement";

/** The agreement clauses, numbered. Used on the public terms page and on the page where it is accepted. */
export function EateryAgreementText() {
  return (
    <div className="space-y-6">
      {EATERY_AGREEMENT_CLAUSES.map((clause, index) => (
        <section key={clause.id} id={clause.id} className="space-y-2">
          <h2 className="flex items-center gap-3 font-display text-lg font-bold text-foreground">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-sm text-secondary-foreground" aria-hidden="true">{index + 1}</span>
            <span><span className="sr-only">{index + 1}. </span>{clause.title}</span>
          </h2>
          {clause.paragraphs.map((paragraph) => (
            <p key={paragraph} className={clause.id === "tips" && paragraph.startsWith("Tip amounts") ? "rounded-xl border-l-4 border-sun bg-sun/15 px-4 py-3 font-semibold text-foreground" : undefined}>
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
