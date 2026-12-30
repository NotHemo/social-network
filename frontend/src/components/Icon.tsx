// Website Icons goes here..

import type { GroupCategory } from "@/types/social";

export type IconName =
  | "voteUp"
  | "voteDown"
  | "navHome"
  | "navGroups"
  | "navMessages"
  | "tabPosts"
  | "tabFollowers"
  | "tabFollowing"
  | "followAdd"
  | "followPending"
  | "followDone"
  | "followBack"
  | "followRemove"
  | "privPublic"
  | "privFollowers"
  | "privFriends"
  | "privPrivate"
  | "profSealed"
  | "groupPosts"
  | "groupEvents"
  | "groupMembers"
  | "catAll"
  | "catGeneral"
  | "catGaming"
  | "catStudy"
  | "catSports"
  | "catMusic"
  | "catArt"
  | "catTech"
  | "comment"
  | "close"
  | "open"
  | "empty"
  // The app shell (ui-v2): sidebar sections, the top bar and settings.
  | "navProfile"
  | "navNotifications"
  | "navSettings"
  | "menu"
  | "search"
  | "logout"
  | "themeSystem"
  | "themeDark"
  | "themeLight";

type Glyph = {
  // Outlined paths, drawn with the shared stroke.
  stroke?: string[];
  // Filled paths, for the parts that read as solid at 16px.
  solid?: string[];
};

// Shared fragments, so a reused shape is defined once.
const PERSON = [
  "M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  "M1.75 13.5c.4-2.4 2.1-3.75 4.25-3.75s3.85 1.35 4.25 3.75",
];
const BUBBLE = ["M2 3h12v8H7l-3 2.5V11H2Z"];
const PLATE = ["M5.5 2.5h8v8", "M2.5 5h8.5v8.5H2.5Z", "M4.9 8h4.3", "M4.9 10.6h2.8"];
const DIAMOND = "M8 2.4 13.6 8 8 13.6 2.4 8Z";
const CALENDAR = ["M2.5 3.5h11v10h-11Z", "M2.5 6.5h11", "M5.5 2v3M10.5 2v3"];

const PATHS: Record<IconName, Glyph> = {
  // --- navigation ---
  // The feed: a system window with log rows.
  navHome: { stroke: ["M2.5 2.75h11v10.5h-11Z", "M2.5 6h11", "M5 9h6", "M5 11.25h4.25"] },
  // Groups: three figures, the one in front leading the other two.
  navGroups: {
    stroke: [
      "M8 7.45a1.85 1.85 0 1 0 0-3.7 1.85 1.85 0 0 0 0 3.7Z",
      "M4.9 12.8c.3-1.9 1.6-3 3.1-3s2.8 1.1 3.1 3",
      "M3.15 8.05a1.35 1.35 0 1 0 0-2.7 1.35 1.35 0 0 0 0 2.7Z",
      "M1.3 12.2c.2-1.45.85-2.3 1.85-2.55",
      "M12.85 8.05a1.35 1.35 0 1 0 0-2.7 1.35 1.35 0 0 0 0 2.7Z",
      "M14.7 12.2c-.2-1.45-.85-2.3-1.85-2.55",
    ],
  },
  navMessages: { stroke: BUBBLE },

  // --- profile tabs ---
  tabPosts: { stroke: PLATE },
  // Followers are figures arriving; following is a reticle you are tracking.
  // Deliberately not mirror images of each other.
  tabFollowers: {
    stroke: [
      "M11.2 6.75a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5Z",
      "M11.2 8.6c1.85 0 3.1 1.15 3.45 3.1",
      "M6.3 8.1a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z",
      "M2.1 13.3c.4-2.25 1.95-3.5 4.2-3.5s3.8 1.25 4.2 3.5",
    ],
  },
  tabFollowing: {
    stroke: [
      "M8 12.9a4.9 4.9 0 1 0 0-9.8 4.9 4.9 0 0 0 0 9.8Z",
      "M8 1.6v2.1M8 12.3v2.1M1.6 8h2.1M12.3 8h2.1",
    ],
    solid: ["M8 6.5 9.5 8 8 9.5 6.5 8Z"],
  },

  // --- follow states ---
  followAdd: { stroke: [...PERSON, "M12.5 5v4M10.5 7h4"] },
  // A clock, not a person: the wait is the subject.
  followPending: {
    stroke: ["M8 13.2a5.2 5.2 0 1 0 0-10.4 5.2 5.2 0 0 0 0 10.4Z", "M8 5.2V8l2.3 1.6"],
  },
  followDone: { stroke: ["M3 8.5 6.5 12 13 4.5"] },
  // Exchange arrows: the follow goes both ways.
  followBack: {
    stroke: [
      "M2.6 5.9h9.8",
      "M10.2 3.7 12.5 5.9l-2.3 2.2",
      "M13.4 10.1H3.6",
      "M5.8 7.9 3.5 10.1l2.3 2.2",
    ],
  },
  // Person-minus. Shared by unfollow and remove-follower: the direction is
  // carried by the label and the danger ink, not by a second drawing.
  followRemove: { stroke: [...PERSON, "M10.5 7h4"] },

  // --- privacy, one diamond ramp: the more sealed, the more solid ---
  privPublic: { stroke: [DIAMOND] },
  privFollowers: { stroke: [DIAMOND], solid: ["M2.4 8 8 13.6 13.6 8Z"] },
  privFriends: { stroke: [DIAMOND], solid: ["M8 5.6 10.4 8 8 10.4 5.6 8Z"] },
  privPrivate: { solid: [DIAMOND] },
  // Barred diamond: access restricted.
  profSealed: { stroke: [DIAMOND], solid: ["M4.1 7.25h7.8v1.5H4.1Z"] },

  // --- group sections ---
  // Posts are posts, on a profile or in a group: one glyph, two mount points.
  groupPosts: { stroke: PLATE },
  groupEvents: { stroke: CALENDAR },
  // A figure against a name list.
  groupMembers: {
    stroke: [
      "M4.4 7.4a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
      "M1.6 12.4c.3-1.85 1.45-2.9 2.8-2.9s2.5 1.05 2.8 2.9",
      "M9.6 5.4h4.8M9.6 8.6h4.8M9.6 11.8h3.1",
    ],
  },

  // --- group categories ---
  // Every category at once: the four panes of the registry.
  catAll: {
    stroke: ["M2.8 2.8h4.2v4.2H2.8Z", "M9 2.8h4.2v4.2H9Z", "M2.8 9h4.2v4.2H2.8Z", "M9 9h4.2v4.2H9Z"],
  },
  // A hash, the way a general channel is marked. (It used to be a cross with
  // ticks, which at 14px read as a broken image.)
  catGeneral: {
    stroke: ["M6.4 2.6 5 13.4", "M11.4 2.6 10 13.4", "M2.6 6.2h11", "M2.4 9.8h11"],
  },
  catGaming: {
    stroke: [
      "M5.4 4.9h5.2a3.6 3.6 0 0 1 3.6 3.6c0 1.6-1.1 2.7-2.6 2.7-1 0-1.7-.5-2.3-1.1H6.7c-.6.6-1.3 1.1-2.3 1.1-1.5 0-2.6-1.1-2.6-2.7a3.6 3.6 0 0 1 3.6-3.6Z",
      "M4.6 8.1h1.7M5.45 7.25v1.7",
    ],
    solid: [
      "M10.6 7.5a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7Z",
      "M11.9 9.1a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7Z",
    ],
  },
  catStudy: {
    stroke: [
      "M8 4.4v8.7",
      "M8 4.4C6.6 3.2 4.6 2.9 2.6 3.3v7.9c2-.4 4-.1 5.4 1.1",
      "M8 4.4c1.4-1.2 3.4-1.5 5.4-1.1v7.9c-2-.4-4-.1-5.4 1.1",
    ],
  },
  catSports: {
    stroke: [
      "M8 13.4a5.4 5.4 0 1 0 0-10.8 5.4 5.4 0 0 0 0 10.8Z",
      "M4.2 4.2c3.1 2.2 5.2 5.4 5.7 9",
      "M13.3 5.6c-3.7.6-6.7 3.2-7.9 7",
    ],
  },
  catMusic: {
    stroke: ["M9.4 11.6V3.6", "M9.4 3.6c1.4.5 2.7 1.1 3.4 2.5"],
    solid: ["M7.4 9.6 9.4 11.6 7.4 13.6 5.4 11.6Z"],
  },
  catArt: {
    stroke: [
      "M8 2.5c3.1 0 5.5 2.2 5.5 5 0 1.4-1.1 2.1-2.3 2.1h-1c-.9 0-1.6.7-1.6 1.6 0 .3 0 .6.1.9.1.7-.5 1.4-1.3 1.4-3 0-5.4-2.7-5.4-5.7 0-3 2.9-5.3 6-5.3Z",
    ],
    solid: [
      "M5.3 7.1a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7Z",
      "M8 5.9a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7Z",
      "M10.7 7.1a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7Z",
    ],
  },
  catTech: {
    stroke: [
      "M4.4 4.4h7.2v7.2H4.4Z",
      "M6.4 4.4V2M9.6 4.4V2M6.4 11.6V14M9.6 11.6V14M4.4 6.4H2M4.4 9.6H2M11.6 6.4H14M11.6 9.6H14",
    ],
    solid: ["M6.8 6.8h2.4v2.4H6.8Z"],
  },

  // --- utility ---
  // A thread, not a single message.
  comment: { stroke: ["M5.4 2.6h8.4v5.2", "M2.2 5h8.6v5.4H6.1L3.5 12.6V10.4H2.2Z"] },
  // Vote arrows. Drawn as one closed outline each so the "voted" state can
  // simply fill the same shape instead of swapping in a second icon.
  voteUp: { stroke: ["M8 3.1 13.2 8.8H10.3V12.9H5.7V8.8H2.8Z"] },
  voteDown: { stroke: ["M8 12.9 2.8 7.2H5.7V3.1H10.3V7.2H13.2Z"] },
  close: { stroke: ["M3.8 3.8l8.4 8.4", "M12.2 3.8l-8.4 8.4"] },
  open: { stroke: ["M6.2 3.4 10.8 8l-4.6 4.6"] },
  // Panel brackets around an empty slot.
  empty: {
    stroke: ["M2.5 5.5V2.5h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3"],
    solid: ["M8 6.2 9.8 8 8 9.8 6.2 8Z"],
  },

  // --- app shell (ui-v2) ---
  // Your file: a portrait in a frame.
  navProfile: {
    stroke: [
      "M2.5 2.5h11v11h-11Z",
      "M8 8.4a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
      "M4.6 12.6c.5-1.8 1.8-2.8 3.4-2.8s2.9 1 3.4 2.8",
    ],
  },
  navNotifications: {
    stroke: ["M8 1.75V3", "M4 11.5V7a4 4 0 0 1 8 0v4.5L13.25 13H2.75Z", "M6.5 13.5a1.5 1.5 0 0 0 3 0"],
  },
  // A cog: eight teeth around a solid hub.
  navSettings: {
    stroke: [
      "M8 1.8l1.1 1.6 1.9-.5.6 1.9 1.9.6-.5 1.9L14.2 8l-1.6 1.1.5 1.9-1.9.6-.6 1.9-1.9-.5L8 14.2l-1.1-1.6-1.9.5-.6-1.9-1.9-.6.5-1.9L1.8 8l1.6-1.1-.5-1.9 1.9-.6.6-1.9 1.9.5Z",
    ],
    solid: ["M8 10.1a2.1 2.1 0 1 0 0-4.2 2.1 2.1 0 0 0 0 4.2Z"],
  },
  menu: { stroke: ["M2.5 4.2h11", "M2.5 8h11", "M2.5 11.8h11"] },
  search: { stroke: ["M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z", "M10.4 10.4 13.5 13.5"] },
  // Out through the door.
  logout: { stroke: ["M6.5 2.5H2.5v11h4", "M8.5 8h5", "M11.3 5.7 13.5 8l-2.2 2.3"] },
  themeSystem: { stroke: ["M2.5 3h11v8h-11Z", "M6 13.5h4", "M8 11v2.5"] },
  themeDark: { stroke: ["M13 9.6A5.5 5.5 0 0 1 6.4 3a5.5 5.5 0 1 0 6.6 6.6Z"] },
  themeLight: {
    stroke: [
      "M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
      "M8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M3.4 12.6l1.3-1.3M11.3 4.7l1.3-1.3",
    ],
  },
};

// Shared, because posts and groups both carry a GroupCategory.
export const CATEGORY_ICON: Record<GroupCategory, IconName> = {
  general: "catGeneral",
  gaming: "catGaming",
  study: "catStudy",
  sports: "catSports",
  music: "catMusic",
  art: "catArt",
  tech: "catTech",
};

export function Icon({ name, className = "" }: { name: IconName; className?: string }) {
  const { stroke = [], solid = [] } = PATHS[name];
  return (
    <svg
      className={`sys-icon ${className}`.trim()}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.45}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {stroke.map((d) => (
        <path key={d} d={d} />
      ))}
      {solid.map((d) => (
        <path key={d} d={d} fill="currentColor" stroke="none" />
      ))}
    </svg>
  );
}
