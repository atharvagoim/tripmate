// Legal documents shown at /terms, /privacy and /guidelines, and agreed to at sign-up.
// Fill in LEGAL below (who runs TripMate and how to reach them). When the documents change in a way users
// must agree to again, bump LEGAL_VERSION here AND in server/lib/legal.js: everyone is asked to accept on
// their next visit.
// These are drafts written for an app run from India; have a lawyer review them before a large launch.

export const LEGAL_VERSION = '2026-12-01';

export const LEGAL = {
  app: 'TripMate',
  operator: 'Atharva Goim', // who runs TripMate
  email: 'atharvagoim7@gmail.com', // where users write to you
  grievanceOfficer: 'Atharva Goim', // required for apps hosting user content in India
  city: 'Mumbai, Maharashtra', // for the courts clause
  updated: '1 December 2026',
  minAge: 18,
};

const L = LEGAL;

// Each document: { title, intro, sections: [{ h, p: [paragraphs] | items: [bullets] }] }
export const DOCS = {
  terms: {
    title: 'Terms of Service',
    intro: `These Terms are a contract between you and ${L.operator} ("we", "us"), who runs ${L.app}. By creating an account or using ${L.app}, you agree to them. If you don't agree, please don't use ${L.app}.`,
    sections: [
      {
        h: '1. Who can use TripMate',
        p: [
          `You must be at least ${L.minAge} years old. We ask for your date of birth when you sign up; it can't be changed later. If we learn an account belongs to someone under ${L.minAge}, we will close it.`,
          'You must give true information about yourself, keep your password private, and use only one personal account. You are responsible for what happens under your account.',
        ],
      },
      {
        h: '2. What TripMate does',
        p: [
          `${L.app} helps groups plan trips: stays, travel, itineraries, budgets, saved places, group chat and direct messages. The host of a trip decides what goes into the plan; other members can suggest changes for the host to approve.`,
          `${L.app} is a planning tool. We are not a travel agent, hotel, airline or payment service, and we are not a party to any booking you make.`,
        ],
      },
      {
        h: '3. Bookings, prices and suggestions',
        items: [
          'Hotel results, prices, travel times, fares and place suggestions come from third parties and automated (AI) tools. They are estimates, can be wrong or out of date, and are not offers or guarantees.',
          'Always check details, prices, opening hours and safety with the provider before you book or travel. Any booking you make is a contract between you and that provider, on their terms.',
          'Budget splits and "who owes whom" are calculations to help your group. We do not hold, send or collect money, and we are not responsible for payments between members.',
        ],
      },
      {
        h: '4. Your content',
        p: [
          'You own what you add: trip details, messages, photos, polls and suggestions ("your content"). You give us a limited, worldwide, royalty-free permission to store, process, copy and show your content only to run and improve TripMate for you and the people you share it with (for example, members of your trip).',
          'You confirm you have the right to share your content and that it does not break the law or anyone else\'s rights. Content you share in a trip is visible to everyone on that trip, including people who join later.',
        ],
      },
      {
        h: '5. Rules you agree to',
        p: ['You agree to follow our Community Guidelines. In particular, you will not:'],
        items: [
          'harass, threaten, bully, stalk or impersonate anyone, or share someone\'s private information without permission;',
          'post content that is illegal, sexually explicit, hateful, violent, misleading or that infringes someone\'s rights;',
          'send spam, scams, malware or unsolicited advertising;',
          'try to access accounts, trips or data that aren\'t yours, or scrape, overload, reverse-engineer or disrupt TripMate;',
          'use TripMate for any unlawful purpose.',
        ],
      },
      {
        h: '6. Suspension and closing accounts',
        p: [
          'You can delete your account at any time in Settings. This deletes your account, the trips you host and your messages in trip chats.',
          'We may remove content or suspend or close an account that breaks these Terms or the law, puts others at risk, or if required by law. Where reasonable, we will tell you why.',
        ],
      },
      {
        h: '7. Third-party services',
        p: ['TripMate relies on other services (for example hosting, maps, hotel data, AI and email). Links to and content from third parties are provided for convenience; their own terms and policies apply, and we are not responsible for them.'],
      },
      {
        h: '8. No warranty',
        p: [`${L.app} is provided "as is" and "as available". To the extent the law allows, we make no promises that it will be uninterrupted, error-free or fit for a particular purpose, or that information in it is accurate or complete.`],
      },
      {
        h: '9. Limitation of liability',
        p: [
          'To the extent the law allows, we are not liable for indirect or consequential losses, lost profits, missed trips, cancelled bookings, or losses caused by third parties, other users or events outside our reasonable control.',
          'Our total liability to you for any claim about TripMate is limited to the amount you paid us in the 12 months before the claim (TripMate is currently free, so this is zero), or ₹1,000, whichever is higher. Nothing in these Terms limits liability that cannot be limited by law.',
        ],
      },
      {
        h: '10. Indemnity',
        p: ['You agree to cover our reasonable losses and costs if a claim is brought against us because of your content, your bookings, or your breach of these Terms or the law.'],
      },
      {
        h: '11. Changes',
        p: ['We may update these Terms. If a change is significant, we will ask you to accept the new version before you continue using TripMate. The date at the top shows the latest version.'],
      },
      {
        h: '12. Law and disputes',
        p: [`These Terms are governed by the laws of India. Courts in ${L.city} have exclusive jurisdiction, subject to any rights you have under consumer protection law. Please contact us first so we can try to resolve any issue.`],
      },
      {
        h: '13. Contact',
        p: [`Questions about these Terms: ${L.email}.`],
      },
    ],
  },

  privacy: {
    title: 'Privacy Policy',
    intro: `This policy explains what personal data ${L.app} collects, why, and the choices and rights you have. ${L.operator} is responsible for your data (the "Data Fiduciary" under India's Digital Personal Data Protection Act, 2023).`,
    sections: [
      {
        h: '1. What we collect',
        items: [
          'Account: name, email address, password (stored only as a one-way hash), @username, optional profile photo and home city.',
          `Date of birth: to confirm you are ${L.minAge} or older. It is stored encrypted and cannot be changed.`,
          'Trip content: trips, stays, travel, budgets and expenses, saved places, itineraries, polls, suggestions, and messages in trip chats and direct messages.',
          'Social: who you follow, who follows you, and who is on your trips.',
          'Technical: basic logs needed to run and secure the service (for example time of requests and errors). Your browser stores a login token on your device so you stay signed in.',
        ],
      },
      {
        h: '2. How we use it',
        items: [
          'to create and run your account and the features you use (planning, chat, sharing with trip members);',
          'to find stays, travel options and places, and to suggest trip covers and ideas;',
          'to keep TripMate safe: preventing abuse, fraud and unauthorised access;',
          'to send service emails, such as password reset links (we do not send marketing emails);',
          'to meet legal obligations.',
        ],
        p: ['We do not sell your personal data and we do not show you third-party ads.'],
      },
      {
        h: '3. Who can see what',
        items: [
          'Other users can see your name, @username and photo. Your email address and date of birth are never shown to other users.',
          'Members of a trip can see that trip\'s plan, members, chat and polls. Direct messages are visible only to the two people in them.',
        ],
      },
      {
        h: '4. Services that process data for us',
        p: ['We use trusted providers to run TripMate. They process data only on our instructions:'],
        items: [
          'Hosting and database (Vercel, MongoDB Atlas): store and serve the app and your data.',
          'AI (Groq): reads trip details and your questions to suggest places, travel options and covers. We do not send your email address or date of birth to it.',
          'Maps and places (OpenStreetMap, Google Places): place names and locations of your stays, to find nearby places.',
          'Hotel data (LiteAPI): your search (place, dates, guests) to show stays.',
          'Email (Resend): your email address and the message, to send password reset emails.',
        ],
      },
      {
        h: '5. Security',
        p: ['Messages, email addresses, date of birth, booking details and other private fields are encrypted at rest with AES-256-GCM. Passwords are hashed. Data is sent over HTTPS. No system is perfectly secure, but we work to protect your data and will notify affected users and authorities of a breach as the law requires.'],
      },
      {
        h: '6. How long we keep it',
        p: ['We keep your data while your account is active. When you delete your account, we delete your account, the trips you host and your trip-chat messages straight away, and remove remaining copies from backups within 30 days, unless we must keep something longer by law.'],
      },
      {
        h: '7. Your rights',
        p: ['Under the DPDP Act, 2023 you can:'],
        items: [
          'access a summary of your personal data and how it is processed;',
          'correct or update it (most of it directly in Settings; date of birth can be corrected only by contacting us with proof);',
          'erase it by deleting your account in Settings, or by contacting us;',
          'withdraw consent at any time (this means closing your account, as we need the data to run it);',
          'nominate someone to exercise these rights if you die or become unable to;',
          'raise a grievance with us, and then with the Data Protection Board of India.',
        ],
      },
      {
        h: '8. Age',
        p: [`TripMate is only for people aged ${L.minAge} and over. We do not knowingly collect data from children. If you believe a child is using TripMate, contact us and we will delete the account.`],
      },
      {
        h: '9. Where data is processed',
        p: ['Our providers may store or process data outside India. We only use providers that protect it to standards consistent with this policy and Indian law.'],
      },
      {
        h: '10. Changes',
        p: ['We will update this policy when our practices change and ask you to accept significant changes. The date at the top shows the latest version.'],
      },
      {
        h: '11. Contact and grievances',
        p: [`Grievance Officer: ${L.grievanceOfficer}, ${L.email}. We acknowledge complaints within 24 hours and aim to resolve them within 15 days.`],
      },
    ],
  },

  guidelines: {
    title: 'Community Guidelines',
    intro: `${L.app} works because trips are shared with people you trust. These guidelines keep it safe and friendly. Breaking them can lead to content removal or account closure.`,
    sections: [
      { h: 'Be respectful', items: ['No harassment, bullying, threats, or hate based on religion, caste, race, gender, sexuality, disability or nationality.', 'Respect "no". Don\'t keep messaging someone who doesn\'t want to hear from you.'] },
      { h: 'Keep it real', items: ['Use your real name or a name your mates know. Don\'t impersonate anyone.', 'Don\'t post fake reviews, scams, spam or misleading information.'] },
      { h: 'Protect privacy', items: ['Don\'t share other people\'s phone numbers, addresses, IDs, tickets or photos without their permission.', 'What\'s shared in a trip stays with the trip. Don\'t screenshot and spread private chats.'] },
      { h: 'Keep it legal and safe', items: ['No illegal goods or activities, sexual content, graphic violence, or content that encourages self-harm.', 'No content involving minors in any harmful way. TripMate is for adults only.'] },
      { h: 'Hosts', items: ['Hosts can approve or reject suggestions and remove members. Use these fairly and keep the group informed.'] },
      { h: 'Reporting', p: [`If someone breaks these guidelines, contact ${L.email} with their @username and what happened. In an emergency, contact local authorities (in India dial 112).`] },
    ],
  },
};
