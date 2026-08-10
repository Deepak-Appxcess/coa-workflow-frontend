/**
 * One description of what each agenda status and audit action looks like.
 *
 * Previously every screen kept its own colour map, and two of the five statuses
 * shared a colour: "Approved" (signed off, waiting to be published) and
 * "Published" both read as green, so a queue of items needing a final publish was
 * visually identical to a queue of finished ones. Worse, "Under Review" and
 * "Approved" sat next to each other as bare words with no icon and no hint of what
 * separates them.
 *
 * Each status here gets a distinct hue, an icon name, a short label and a plain
 * sentence saying what it means and who acts next.
 */

export type AgendaStatusName =
  | "Draft"
  | "Under Review"
  | "Approved"
  | "Rejected"
  | "Published";

export interface StatusDescriptor {
  /** Text on the chip. */
  label: string;
  /** Longer form used in tiles and tooltips, where the distinction must be obvious. */
  longLabel: string;
  /** What this state means and whose turn it is. */
  meaning: string;
  /** Base hue. Backgrounds are derived by appending an alpha suffix. */
  color: string;
  /** antd Tag colour name, for places already using <Tag color=…>. */
  tagColor: string;
}

export const STATUS: Record<AgendaStatusName, StatusDescriptor> = {
  Draft: {
    label: "Draft",
    longLabel: "Draft",
    meaning: "Being written. Not yet submitted to a workflow.",
    color: "#64748b",
    tagColor: "default",
  },
  "Under Review": {
    label: "Pending Review",
    longLabel: "Pending Review",
    meaning: "Sitting with a reviewer. Waiting on someone's approve or reject.",
    color: "#f59e0b",
    tagColor: "orange",
  },
  Approved: {
    // Deliberately not just "Approved": the whole confusion was that this state
    // and "Published" both looked finished. It is not finished — it needs a publish.
    label: "Approved",
    longLabel: "Approved — awaiting publish",
    meaning: "Cleared every review stage. Still needs to be published to the record.",
    color: "#0ea5e9",
    tagColor: "cyan",
  },
  Rejected: {
    label: "Rejected",
    longLabel: "Rejected — sent back",
    meaning: "Sent back for changes. The creator or stage owner must revise and resubmit.",
    color: "#ef4444",
    tagColor: "red",
  },
  Published: {
    label: "Published",
    longLabel: "Published",
    meaning: "Live on the public record. No further action.",
    color: "#10b981",
    tagColor: "green",
  },
};

export const statusOf = (name: string | undefined): StatusDescriptor =>
  STATUS[(name || "Draft") as AgendaStatusName] || STATUS.Draft;

/** Hex colour for a status, with an alpha suffix for tinted backgrounds. */
export const statusColor = (name: string | undefined, alpha = ""): string =>
  statusOf(name).color + alpha;

/** Colours for audit-log actions. Kept adjacent so the two vocabularies agree. */
export const ACTION_COLOR: Record<string, string> = {
  Created: "#94a3b8",
  Updated: "#8b5cf6",
  Submitted: "#06b6d4",
  Approved: "#0ea5e9",
  Rejected: "#ef4444",
  "Changes Requested": "#f59e0b",
  Advanced: "#3b82f6",
  Published: "#10b981",
  Commented: "#a78bfa",
};

/** Past-tense phrasing for "<user> <phrase> <agenda>" sentences in History. */
export const actionPhrase = (action: string): string => {
  switch (action) {
    case "Created": return "created";
    case "Updated": return "edited";
    case "Submitted": return "submitted";
    case "Approved": return "approved";
    case "Rejected": return "rejected";
    case "Changes Requested": return "requested changes on";
    case "Advanced": return "advanced";
    case "Published": return "published";
    case "Commented": return "commented on";
    default: return action.toLowerCase();
  }
};
