// How a package too big for one file is divided. Pure, so the rule can be tested without a batch.

/**
 * Fills parts in order, none over `limit`. A group (one person's files) stays together in one part
 * whenever it fits in one; `reserved` is room already taken in the FIRST part.
 *
 * Nothing is ever left out here: a single item over the limit gets a part of its own, and the
 * caller decides beforehand what to do about such a file.
 */
export const packBySize = <T extends { size: number }>(
  groups: readonly (readonly T[])[],
  limit: number,
  reserved = 0,
): T[][] => {
  const parts: T[][] = [[]];
  let used = reserved;
  const open = (): void => {
    parts.push([]);
    used = 0;
  };
  const current = (): T[] => parts[parts.length - 1] as T[];
  for (const group of groups) {
    const total = group.reduce((sum, item) => sum + item.size, 0);
    if (total <= limit && used + total > limit && current().length > 0) open();
    for (const item of group) {
      if (used + item.size > limit && current().length > 0) open();
      current().push(item);
      used += item.size;
    }
  }
  return parts;
};

/**
 * A file name safe to write inside a ZIP folder, and not yet used there. Two files both called
 * `image.jpg` used to share one path, and unpacking kept only the last of them.
 */
export const uniqueEntryName = (taken: Set<string>, originalName: string): string => {
  const name = originalName.replace(/[\\/]/g, '-');
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let candidate = name;
  // Compared without case: Windows treats `Card.jpg` and `card.jpg` as the same file.
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${stem} (${n})${extension}`;
  taken.add(candidate.toLowerCase());
  return candidate;
};
