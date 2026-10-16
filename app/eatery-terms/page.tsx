import type { Metadata } from "next";
import { EateryAgreementText } from "@/components/eatery-agreement-text";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Eatery terms",
  description: "What participating eateries agree to, including that staff tips belong to service staff.",
};

export default function EateryTermsPage() {
  return (
    <LegalPage
      eyebrow="For eateries"
      title="Eatery terms"
      intro="What a participating eatery agrees to. The eatery's manager accepts these terms when signing in for the first time, before payouts are set up. This is a plain-language summary and is being reviewed by the operating organization."
    >
      <EateryAgreementText />
    </LegalPage>
  );
}
