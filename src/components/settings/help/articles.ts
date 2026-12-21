// Help Center content for ChessManager. Plain data: no CMS, no network.

export interface HelpSection {
  heading: string;
  body?: string;
  steps?: string[];
}

export interface HelpArticle {
  id: string;
  title: string;
  description: string;
  sections: HelpSection[];
}

export interface HelpCategory {
  id: string;
  title: string;
  articles: HelpArticle[];
}

export const HELP_CATEGORIES: readonly HelpCategory[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    articles: [
      {
        id: "first-tournament",
        title: "Create your first tournament",
        description: "Set up a standalone tournament from scratch in a few minutes.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Tournaments and click New tournament.",
              "Under General Info, enter the Tournament name and Tournament dates, and choose Create as: Standalone tournament or Event section.",
              "Under Tournament Structure, set the number of Rounds, the Pairing system (Dutch Swiss, Round Robin or Manual) and the Tiebreak order.",
              "Under Venue Details, add the Venue name, Venue address and Google Maps URL if needed.",
              "Turn on Registration enabled if players should register online.",
              "Click Create.",
            ],
          },
          {
            heading: "Next",
            body: "Add players, then manage rounds from the tournament page. The tournament status (Published, Running, Closed, Offline or Archived) shows where it is in its lifecycle.",
          },
        ],
      },
      {
        id: "create-event",
        title: "Create an event",
        description: "Group several tournaments (Open, U-1600, Women…) under one event.",
        sections: [
          {
            heading: "When to use an event",
            body: "An event is a grouping container for tournaments. Each tournament inside it stays a complete tournament of its own, with its own players, rounds and results.",
          },
          {
            heading: "Steps",
            steps: [
              "Open Tournaments.",
              "Click New event.",
              "Create the event.",
              "Add or attach tournaments to the event as required — for example by choosing Create as: Event section when creating a tournament.",
            ],
          },
        ],
      },
      {
        id: "add-players",
        title: "Add players",
        description: "Enroll players manually, from your club, or by import.",
        sections: [
          {
            heading: "Add player menu",
            body: "Open the tournament's Players tab and open the Add player menu. It offers:",
            steps: [
              "Add player — enter a single player's details.",
              "Add from club — pick players from an existing club.",
              "Import players — add several players at once from a file.",
            ],
          },
          {
            heading: "Tip",
            body: "Approved registrations are added to the tournament automatically. Ratings and FIDE IDs can be edited later from the player row.",
          },
        ],
      },
      {
        id: "manage-registrations",
        title: "Manage registrations",
        description: "Collect entries online and approve them before the tournament.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Registrations from the navigation.",
              "Create a registration form for your event or tournament.",
              "Share the registration link with players.",
              "Review incoming registrations and approve or reject each one.",
              "Approved players appear in the tournament's Players list with a registration number.",
            ],
          },
        ],
      },
    ],
  },
  {
    id: "tournaments",
    title: "Tournaments",
    articles: [
      {
        id: "lifecycle",
        title: "Tournament lifecycle",
        description: "What each tournament status means.",
        sections: [
          {
            heading: "Statuses",
            steps: [
              "Published — the tournament is published and available according to its configured public state.",
              "Running — the tournament is currently in progress.",
              "Closed — the tournament has finished or been closed.",
              "Offline — the tournament's public page has been turned off.",
              "Archived — the tournament has been archived and is removed from the active working list.",
            ],
          },
          {
            heading: "Note",
            body: "Some settings, such as the pairing system, cannot change once the first round has been generated.",
          },
        ],
      },
      {
        id: "players-checkin",
        title: "Players and check-in",
        description: "Mark who is absent before generating a round.",
        sections: [
          {
            heading: "How attendance works",
            body: "Players are checked in by default. Check-in is managed inside Players. A player must be checked in to be eligible for the next generated round.",
          },
          {
            heading: "Steps",
            steps: [
              "Open the tournament's Players tab.",
              "If a player does not attend, use the player row action Mark not checked in. The player then shows Not checked in.",
              "If the player later needs to participate again, use Mark checked in.",
              "Do this before generating the next round.",
            ],
          },
        ],
      },
      {
        id: "generate-rounds",
        title: "Generate rounds",
        description: "Create, publish and start the next round.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Confirm attendance in Players.",
              "Open the tournament's Rounds tab and click Generate round N.",
              "Review the pairings, then click Publish so players can see them.",
              "Click Start round when play begins.",
              "Enter every result to complete the round.",
            ],
          },
          {
            heading: "Before the next round",
            body: "The current round must be completed before the next round can be generated.",
          },
        ],
      },
      {
        id: "standings-results",
        title: "Standings and results",
        description: "Enter results and share live standings.",
        sections: [
          {
            heading: "Entering results",
            steps: [
              "Open the current round in the Rounds tab.",
              "Select a result for each board.",
              "Standings update automatically with the configured tiebreaks.",
            ],
          },
          {
            heading: "Results tab",
            body: "The tournament's Results tab contains the standings and results. The public results page shows only published rounds. Results can also be printed or exported.",
          },
        ],
      },
      {
        id: "archive-restore",
        title: "Archive and restore",
        description: "Keep your tournament list tidy without losing data.",
        sections: [
          {
            heading: "Archive",
            body: "Archive moves a tournament out of the active working list while keeping all its data, so it can be restored later.",
          },
          {
            heading: "Restore",
            body: "The tournament list has Active, Archived and All filters. Open Archived to find the tournament, then restore it.",
          },
          {
            heading: "Delete is different",
            body: "Delete permanently removes the tournament and all its associated data. It cannot be undone, and you must type DELETE to confirm. Use Archive if you might need the tournament again.",
          },
        ],
      },
    ],
  },
  {
    id: "registrations",
    title: "Registrations",
    articles: [
      {
        id: "create-form",
        title: "Create a registration form",
        description: "Build the form players fill in to enter.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Registrations and click New registration.",
              "Tournament or event — choose One tournament (a single standalone tournament with its own sign-up form) or A whole event (one form where players choose their tournaments while registering), then pick it.",
              "Details — enter the Registration name.",
              "Registration form — choose what players should fill in, or start from a template.",
              "Entry fee & rules — leave it free or enter an Entry fee and choose a Payment method. For an event, choose Same fee for all tournaments or Different fee per tournament. Set a Capacity if needed.",
              "Publish — check the summary and click Publish registration, then share its link.",
            ],
          },
        ],
      },
      {
        id: "event-vs-tournament",
        title: "Event vs tournament registration",
        description: "Choose the right registration type.",
        sections: [
          {
            heading: "Tournament registration",
            body: "Players enter one specific tournament.",
          },
          {
            heading: "Event registration",
            body: "Players register once for the event and choose a section. Approved entries are synced to the chosen section.",
          },
        ],
      },
      {
        id: "entry-fees",
        title: "Entry fees and payments",
        description: "Charge an entry fee during registration.",
        sections: [
          {
            heading: "Setup",
            steps: [
              "Open Payments and set up how you collect money: UPI, QR code or a payment provider.",
              "Open the registration form and set the fee.",
              "Players pay as the last step of registering.",
            ],
          },
        ],
      },
      {
        id: "review-registrations",
        title: "Review registrations",
        description: "Approve, reject or follow up on entries.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Registrations, open the registration and go to its Entries tab.",
              "Search or filter the list, then open an entry to review it.",
              "Check the Player details, the answers and the Payment section.",
              "Choose an action: Approve, Move to waitlist or Reject. Rejecting needs a reason.",
            ],
          },
          {
            heading: "Statuses",
            body: "Entries show Pending, Approved, Waitlist or Rejected. A registration number is generated when an entry is approved.",
          },
          {
            heading: "Payments",
            body: "For a paid entry, a payment proof shows Awaiting verification. Use Approve payment, Reject payment or Request re-upload.",
          },
        ],
      },
      {
        id: "closing-rules",
        title: "Registration closing rules",
        description: "When registration stops accepting entries.",
        sections: [
          {
            heading: "Rules",
            steps: [
              "A registration form closes when its configured closing time has passed.",
              "It also closes when its tournament or event has ended or is otherwise closed.",
            ],
          },
          {
            heading: "What players see",
            body: "When registration is no longer available, the public registration page shows “Registrations are closed”.",
          },
        ],
      },
    ],
  },
  {
    id: "payments",
    title: "Payments",
    articles: [
      {
        id: "payment-collection",
        title: "Payments",
        description: "Set up how your organization receives entry fees.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Payments from the navigation.",
              "Set up the collection methods you want: UPI, QR code or a payment provider.",
              "Manage payment activity for your paid registrations from the same Payments area.",
            ],
          },
        ],
      },
      {
        id: "payment-status",
        title: "Payment status",
        description: "What each payment status means.",
        sections: [
          {
            heading: "Statuses",
            steps: [
              "Unpaid — the player has not completed payment yet.",
              "Awaiting verification — a payment proof is waiting for you to check.",
              "Reupload requested — you asked the player to upload a new proof.",
              "Paid/Verified — payment confirmed.",
              "Failed — the payment did not go through; the player needs to pay again.",
              "Refunded — the payment was returned to the player.",
            ],
          },
        ],
      },
      {
        id: "pending-payments",
        title: "Pending payments",
        description: "Follow up on players who have not paid.",
        sections: [
          {
            heading: "What to do",
            body: "Filter the entries list by Unpaid. Players can reopen their status link to finish paying.",
          },
        ],
      },
      {
        id: "payment-review",
        title: "Payment review",
        description: "Verify manual payment proofs.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open the entry marked Awaiting verification.",
              "Compare the uploaded proof with your bank statement.",
              "Verify the payment, or request a reupload — the entry then shows Reupload requested until the player uploads a new proof.",
            ],
          },
        ],
      },
    ],
  },
  {
    id: "online",
    title: "Online Tournaments",
    articles: [
      {
        id: "lichess",
        title: "Lichess connection",
        description: "Link your Lichess account to run online games.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Settings → Profile.",
              "Choose Connect Lichess and approve access on Lichess.",
              "You return to Settings with a confirmation.",
            ],
          },
        ],
      },
      {
        id: "online-tournament",
        title: "Creating an online tournament",
        description: "Run a tournament that is played on Lichess.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "When creating the tournament, select Tournament type: Online.",
              "Open the tournament page.",
              "In the Lichess section, click Authorize and complete the authorization if required.",
              "Click Create on Lichess.",
              "Once it is created, use Open Lichess Tournament.",
            ],
          },
          {
            heading: "Results",
            body: "Results come back from Lichess into the ChessManager tournament workflow.",
          },
        ],
      },
      {
        id: "player-participation",
        title: "Player participation",
        description: "How players join and play their games.",
        sections: [
          {
            heading: "For players",
            steps: [
              "Each player connects their own Lichess account.",
              "Open the tournament lobby — it shows whether you are ready to play.",
              "Join the online tournament from the lobby.",
            ],
          },
        ],
      },
    ],
  },
  {
    id: "staff",
    title: "Staff & Arbiters",
    articles: [
      {
        id: "roles",
        title: "Roles and permissions",
        description: "Who can do what in your organization.",
        sections: [
          {
            heading: "Owner and Admin",
            body: "Owner and Admin can do everything, including Staff & Arbiters and organization settings.",
          },
          {
            heading: "Arbiter",
            body: "Arbiters can only open the events and tournaments assigned to them. Their access can be limited to permissions such as Overview, Players, Check-in, Rounds, Standings, Playoff / Final and Results, and can have an expiry date.",
          },
          {
            heading: "Arbiters cannot",
            steps: [
              "Change settings",
              "Archive tournaments or events",
              "Delete tournaments or events",
              "Manage registrations",
              "Manage payments",
            ],
          },
        ],
      },
      {
        id: "organizer-access",
        title: "Organizer access",
        description: "Create Arbiters to help run your tournaments.",
        sections: [
          {
            heading: "Steps",
            steps: [
              "Open Staff & Arbiters.",
              "Click Create Arbiter.",
              "Enter the Arbiter's name and email.",
              "Choose the event or tournament access.",
              "Configure the permissions.",
            ],
          },
          {
            heading: "Managing an Arbiter",
            body: "Each Arbiter has these actions: Manage access, Generate temporary password, Remove Arbiter, Restore access and Delete Arbiter permanently.",
          },
        ],
      },
      {
        id: "checkin-permissions",
        title: "Check-in permissions",
        description: "Let staff mark attendance at the venue.",
        sections: [
          {
            heading: "How it works",
            body: "Check-in is part of Players, not a separate module. Depending on their configured permissions, Arbiters get check-in access through the Players or Check-in permission for the tournaments assigned to them.",
          },
        ],
      },
    ],
  },
];

function articleText(article: HelpArticle): string {
  return [
    article.title,
    article.description,
    ...article.sections.flatMap((s) => [s.heading, s.body ?? "", ...(s.steps ?? [])]),
  ]
    .join(" ")
    .toLowerCase();
}

/** Filters categories by article title and content. Empty categories are dropped. */
export function searchHelp(query: string): HelpCategory[] {
  const term = query.trim().toLowerCase();
  if (!term) return [...HELP_CATEGORIES];
  return HELP_CATEGORIES.map((c) => ({
    ...c,
    articles: c.articles.filter((a) => articleText(a).includes(term)),
  })).filter((c) => c.articles.length > 0);
}

export function findArticle(id: string): HelpArticle | undefined {
  for (const c of HELP_CATEGORIES) {
    const a = c.articles.find((x) => x.id === id);
    if (a) return a;
  }
  return undefined;
}
