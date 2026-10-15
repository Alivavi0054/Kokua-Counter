import { formatFeeRate } from "@/lib/fees";
import { formatUsdFromCents, mealsFromCents } from "@/lib/utils";

export type ReceiptInput = {
  contributionId: string;
  donationCents: number;
  feeCents: number;
  feeRateBps: number;
  /** Optional tip for eatery staff; omitted or 0 when the donor chose none. */
  tipCents?: number;
  totalCents: number;
  paidAt: Date;
  operatingOrganization?: string | null;
  contactEmail?: string | null;
};

/** Plain-text donation receipt. Amounts are the stored snapshot, identical to what checkout showed. */
export function buildReceiptEmail(input: ReceiptInput): { subject: string; text: string } {
  const meals = mealsFromCents(input.donationCents);
  const tipCents = input.tipCents ?? 0;
  const date = new Intl.DateTimeFormat("en-US", { timeZone: "Pacific/Honolulu", dateStyle: "long", timeStyle: "short" }).format(input.paidAt);
  const lines = [
    "Mahalo for your gift to Kōkua Counter!",
    "",
    `Receipt for donation ${input.contributionId.slice(0, 8).toUpperCase()}`,
    `Date: ${date} (Hawaiʻi time)`,
    "",
    `Your donation to the shared meal pool: ${formatUsdFromCents(input.donationCents)}${meals > 0 ? ` (${meals} meal${meals === 1 ? "" : "s"})` : ""}`,
    ...(tipCents > 0 ? [`Tip for eatery staff: ${formatUsdFromCents(tipCents)}`] : []),
    ...(input.feeCents > 0 ? [`Operational fee (${formatFeeRate(input.feeRateBps)}, on the donation only): ${formatUsdFromCents(input.feeCents)}`] : []),
    `Total charged: ${formatUsdFromCents(input.totalCents)}`,
    "",
    `The meal pool receives your full ${formatUsdFromCents(input.donationCents)} donation.`,
    ...(tipCents > 0
      ? [`Your full ${formatUsdFromCents(tipCents)} tip goes to the staff tip pool and is paid to service staff at participating eateries. No fee is taken from it.`]
      : []),
    ...(input.feeCents > 0
      ? ["The operational fee was added on top of your donation to help cover platform operating costs such as software, hosting and staff. It is not part of your donation and it is not a tip."]
      : []),
    "",
    `Donations fund the shared pool and are not tax-deductible unless the operating organization is a registered nonprofit.${
      input.operatingOrganization ? ` Operating organization: ${input.operatingOrganization}.` : ""
    }`,
    input.contactEmail ? `Questions or refund requests: ${input.contactEmail}` : "Questions or refund requests: reply to the program administrator.",
    "",
    "Stripe may also send you its own payment receipt.",
  ];
  return { subject: `Your Kōkua Counter donation receipt (${formatUsdFromCents(input.totalCents)})`, text: lines.join("\n") };
}
