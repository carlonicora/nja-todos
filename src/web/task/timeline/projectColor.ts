/**
 * One colour per project record, on the 17 families of the nja-integrations calendar at the 500 shade.
 * `span` is the tint of the real days, `bar` the lighter tint of the rest of the bar and of the row's chip.
 */
export const PROJECT_COLOR_FAMILIES = [
  "red",
  "orange",
  "amber",
  "yellow",
  "lime",
  "green",
  "emerald",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "violet",
  "purple",
  "fuchsia",
  "pink",
  "rose",
] as const;

export type ProjectColorClasses = { span: string; bar: string };

export const MUTED_PROJECT_COLOR: ProjectColorClasses = { span: "bg-muted-foreground/30", bar: "bg-muted" };

/** Every class is written in full: Tailwind only finds literals. */
const PROJECT_COLORS: Record<(typeof PROJECT_COLOR_FAMILIES)[number], ProjectColorClasses> = {
  red: {
    span: "bg-red-500/50 dark:bg-red-500/25",
    bar: "bg-red-500/20 dark:bg-red-500/10",
  },
  orange: {
    span: "bg-orange-500/50 dark:bg-orange-500/25",
    bar: "bg-orange-500/20 dark:bg-orange-500/10",
  },
  amber: {
    span: "bg-amber-500/50 dark:bg-amber-500/25",
    bar: "bg-amber-500/20 dark:bg-amber-500/10",
  },
  yellow: {
    span: "bg-yellow-500/50 dark:bg-yellow-500/25",
    bar: "bg-yellow-500/20 dark:bg-yellow-500/10",
  },
  lime: {
    span: "bg-lime-500/50 dark:bg-lime-500/25",
    bar: "bg-lime-500/20 dark:bg-lime-500/10",
  },
  green: {
    span: "bg-green-500/50 dark:bg-green-500/25",
    bar: "bg-green-500/20 dark:bg-green-500/10",
  },
  emerald: {
    span: "bg-emerald-500/50 dark:bg-emerald-500/25",
    bar: "bg-emerald-500/20 dark:bg-emerald-500/10",
  },
  teal: {
    span: "bg-teal-500/50 dark:bg-teal-500/25",
    bar: "bg-teal-500/20 dark:bg-teal-500/10",
  },
  cyan: {
    span: "bg-cyan-500/50 dark:bg-cyan-500/25",
    bar: "bg-cyan-500/20 dark:bg-cyan-500/10",
  },
  sky: {
    span: "bg-sky-500/50 dark:bg-sky-500/25",
    bar: "bg-sky-500/20 dark:bg-sky-500/10",
  },
  blue: {
    span: "bg-blue-500/50 dark:bg-blue-500/25",
    bar: "bg-blue-500/20 dark:bg-blue-500/10",
  },
  indigo: {
    span: "bg-indigo-500/50 dark:bg-indigo-500/25",
    bar: "bg-indigo-500/20 dark:bg-indigo-500/10",
  },
  violet: {
    span: "bg-violet-500/50 dark:bg-violet-500/25",
    bar: "bg-violet-500/20 dark:bg-violet-500/10",
  },
  purple: {
    span: "bg-purple-500/50 dark:bg-purple-500/25",
    bar: "bg-purple-500/20 dark:bg-purple-500/10",
  },
  fuchsia: {
    span: "bg-fuchsia-500/50 dark:bg-fuchsia-500/25",
    bar: "bg-fuchsia-500/20 dark:bg-fuchsia-500/10",
  },
  pink: {
    span: "bg-pink-500/50 dark:bg-pink-500/25",
    bar: "bg-pink-500/20 dark:bg-pink-500/10",
  },
  rose: {
    span: "bg-rose-500/50 dark:bg-rose-500/25",
    bar: "bg-rose-500/20 dark:bg-rose-500/10",
  },
};

/** A stable hash of the record's id, 0..16: the same colour for every user, with nothing stored. */
export function projectColorIndex(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % PROJECT_COLOR_FAMILIES.length;
}

export function projectColor(id: string | undefined): ProjectColorClasses {
  if (id === undefined) return MUTED_PROJECT_COLOR;
  return PROJECT_COLORS[PROJECT_COLOR_FAMILIES[projectColorIndex(id)]];
}
