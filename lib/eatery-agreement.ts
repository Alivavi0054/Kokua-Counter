/**
 * The eatery agreement. The text lives here and the database stores which version is current
 * (eatery_agreement_versions) and who accepted it (eatery_agreement_acceptances). Changing any wording
 * that changes what an eatery agrees to means adding a NEW version in a migration and bumping
 * EATERY_AGREEMENT_VERSION: every eatery then has to accept again before tip transfers resume.
 *
 * This text has not had legal review. It must be reviewed before any live money moves.
 */
export const EATERY_AGREEMENT_VERSION = 1;

export type AgreementClause = { id: string; title: string; paragraphs: string[] };

export const EATERY_AGREEMENT_CLAUSES: AgreementClause[] = [
  {
    id: "participation",
    title: "Taking part",
    paragraphs: [
      "The eatery accepts Kōkua Counter meal passes from students at participating schools. Each pass is valid for one meal, and the eatery serves that meal when it accepts the pass.",
      "The eatery's manager (the eatery admin) can set the number of meals accepted each day, up to the limit set by the Kōkua Counter program team, and can pause meals at any time by setting the limit to 0.",
    ],
  },
  {
    id: "payouts",
    title: "Payouts",
    paragraphs: [
      "The program team pays the eatery for accepted meals by transfer to the eatery's Stripe payout account. The eatery gives its bank and identity details directly to Stripe. Kōkua Counter does not see or store them.",
    ],
  },
  {
    id: "tips",
    title: "Staff tips",
    paragraphs: [
      "Donors can choose to add a tip for eatery staff. Those tips go to a separate staff tip pool, and a share of the pool is set aside for each meal the eatery serves.",
      "Tip amounts transferred by Kōkua Counter are the property of the eatery's service staff and must be distributed to them, not retained by the business.",
      "Staff tips are sent as a separate transfer, labeled as staff tips, apart from the money for meals. Kōkua Counter does not send staff tips to an eatery until its eatery admin has accepted this agreement.",
    ],
  },
  {
    id: "records",
    title: "Records",
    paragraphs: [
      "The eatery keeps a record of how staff tips it receives are distributed, and gives that record to the program team if asked.",
    ],
  },
  {
    id: "staff",
    title: "Staff logins",
    paragraphs: [
      "The eatery admin creates and disables the staff logins that scan meal passes, and is responsible for disabling a login when someone leaves.",
    ],
  },
  {
    id: "ending",
    title: "Ending or changing this agreement",
    paragraphs: [
      "Either side may end participation at any time. If this agreement changes in a way that affects the eatery, the eatery admin is asked to accept the new version before staff tips are sent again.",
    ],
  },
];

/** The one sentence the eatery admin sees next to the Accept button. */
export const EATERY_AGREEMENT_ACCEPT_STATEMENT =
  "I speak for this eatery. I have read this agreement, including that staff tips belong to service staff and must be distributed to them, and I accept it for the eatery.";
