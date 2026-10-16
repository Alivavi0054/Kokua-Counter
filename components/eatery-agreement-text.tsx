import { EATERY_AGREEMENT_CLAUSES } from "@/lib/eatery-agreement";

/** The agreement clauses, numbered. Used on the public terms page and on the page where it is accepted. */
export function EateryAgreementText() {
  return (
    <div className="space-y-6">
      {EATERY_AGREEMENT_CLAUSES.map((clause, index) => (
        <section key={clause.id} id={clause.id} className="space-y-2">
          <h2 className="font-serif text-xl font-semibold text-primary">
            {index + 1}. {clause.title}
          </h2>
          {clause.paragraphs.map((paragraph) => (
            <p key={paragraph} className={clause.id === "tips" && paragraph.startsWith("Tip amounts") ? "rounded-lg border-l-4 border-primary bg-secondary/50 px-4 py-3 font-medium text-foreground" : undefined}>
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
